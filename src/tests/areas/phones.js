// Phones: the DM's remote and the players' phones, asked over the network the way a real phone does
'use strict';
const path = require('path');
const fs = require('fs');
const Geom = require('../../renderer/geom');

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
      const dmOnly = Object.keys(sd.last).filter((k) => !['role', 'campaign', 'party', 'fight', 'handouts', 'ctl', 'msg', 'rules', 'icons'].includes(k));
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

  // (17 Dec 2026, travel maps) once the ground has moved, the phone's steps go by the table: the wall is not there any more
  area.quick('Travel: on a travelling map a player\'s step goes through where a wall was, and Reset brings the token back', async (t) => {
    if (!(await ph.run(A.token, 'pick', { name: 'Mira' })).ok) await ph.run(A.token, 'pick', { name: 'Mira' });
    const p0 = at(t);
    const geo = await t.g('Play.view().travelGeo()');
    t.handle('travel.set', { mapId, sq: 6, dir: 'e', go: true, geo });
    await t.sleep(400);
    t.handle('travel.set', { mapId, go: false, geo });
    await t.sleep(300);
    const r = await ph.run(A.token, 'move', { dir: 'n' });
    t.ok(r.ok, 'the step north is allowed while travelling (no walls)', r);
    if (r.ok) await t.until(() => at(t)[1] === p0[1] - 1, 3000, 'the step north');
    t.handle('travel.reset', { mapId });
    await t.sleep(300);
    t.eq(at(t), p0, 'Reset puts the token back where it stood before the first Go');
    const back = await (async () => { await t.sleep(300); return ph.run(A.token, 'move', { dir: 'n' }); })();
    t.ok(!back.ok, 'after Reset the wall stops it again', back);
  });

  // (audit PHONE-1) while the ground still goes, a step starts from where the token shows, not from where it was set down
  area.quick('Travel: a phone step while the ground goes starts where the token shows (it does not jump forward)', async (t) => {
    if (!(await ph.run(A.token, 'pick', { name: 'Mira' })).ok) await ph.run(A.token, 'pick', { name: 'Mira' });
    const p0 = at(t);
    const geo = await t.g('Play.view().travelGeo()');
    t.handle('travel.set', { mapId, sq: 30, dir: 'e', go: true, geo });
    try {
      await t.sleep(2500); // (the ground has come a few squares: Mira on the ground fell behind, to the west)
      const r = await ph.run(A.token, 'move', { dir: 'n' });
      t.ok(r.ok, 'the step is allowed', r);
      await t.until(() => at(t)[1] === p0[1] - 1, 3000, 'the step north');
      t.ok(at(t)[0] < p0[0] - 2, 'she is set down where she showed, well behind where she stood, not back at her old place', [at(t), p0]);
    } finally { t.handle('travel.reset', { mapId }); await t.sleep(300); }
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
      const turning = () => t.t(`[...document.querySelectorAll('.sv-token[data-id="${tMira}"] *')].some((e) => e.getAnimations().some((a) => a.id === 'sv-turn'))`);
      for (let i = 0; i < 4; i++) {
        const r = await ph.run(A.token, 'turn'); t.ok(r.ok, `turn ${i + 1}`, r); seen.push(rot());
        if (i === 0) t.ok(await t.until(turning, 1500, 'YM29: the turn glides on the TV').catch(() => false), 'YM29: the phone\'s Turn glides on the TV');
        await t.sleep(300);
      }
      t.eq(seen.map((r) => (((r - r0) % 360) + 360) % 360), [90, 180, 270, 0], 'a quarter turn each time, round to where it began');
      t.ok(seen.every((r) => r >= -180 && r <= 180), 'within the GM\'s Turn slider', seen);
      // Thorin's card has no fight picture: no button on his phone
      const pb = await ph.run(B.token, 'pick', { name: 'Thorin' });
      t.ok(pb.ok, 'Thorin picked', pb);
      await t.until(() => sb.last && sb.last.ctl && sb.last.ctl.me && sb.last.ctl.me.name === 'Thorin', 4000, 'the phone to be Thorin');
      t.eq(sb.last.ctl.me.look, null, 'no Fight button for Thorin');
      { // (audit YM30) Thorin given to Mira's phone in Player phones: it says which phone held him, for the Undo toast
        const dA = devOf(t, A); const dB = devOf(t, B);
        const mv = await t.g(`window.ts.players('assign', { id: ${JSON.stringify(dA.id)}, name: 'Thorin' })`);
        t.ok(mv && mv.ok && mv.from && mv.from.id === dB.id, 'YM30: taken from another phone: which one', mv);
        await t.g(`window.ts.players('assign', { id: ${JSON.stringify(dB.id)}, name: 'Thorin' })`);
        await t.g(`window.ts.players('assign', { id: ${JSON.stringify(dA.id)}, name: 'Mira' })`);
      }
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
      t.eq(await js(`document.querySelector('.pl-ho').classList.contains('new')`), true, 'a dot on the bag button for the new thing (audit YM17)');
      t.ok(await js(`parseFloat(getComputedStyle(document.querySelector('.pl-more')).opacity) > 0`), 'YM28: the ⋯ button is faintly there without a touch');
      await js(`document.querySelector('.pl-ho').click()`);
      // (audit YM28) one thing in the bag opens the list too, closed with an X as the ⋯ menu is
      await t.until(() => js(`!!document.querySelector('.ho-list .ho-sheet .sheet-head .ib')`), 4000, 'YM28: one thing: the bag list, with an X');
      await js(`document.querySelector('.ho-list .ho-tile').click()`);
      await t.until(() => js(`!!document.querySelector('.ho-view img, .ho-view video')`), 4000, 'the handout big on the phone');
      t.eq(await js(`document.querySelector('.pl-ho').classList.contains('new')`), false, 'opened: the dot goes');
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
      await js(`document.querySelectorAll('.ho-view, .ho-list').forEach((v) => (v._close ? v._close() : v.remove()))`);
      await t.until(() => js(`!document.querySelector('.ho-view, .ho-list')`), 2000, 'the handout and the bag closed (YM28: one thing opens the bag too)');
      await js(`document.querySelector('.pl-ho').click()`);
      const sheet = await t.until(() => js(`(() => { const s = document.querySelector('.ho-list .ho-sheet'); return s && { title: s.querySelector('h2').textContent, tiles: s.querySelectorAll('.ho-tile').length, mine: [...s.querySelectorAll('.ho-mine')].map((e) => e.textContent), text: s.textContent }; })()`), 4000, 'the bag as a list');
      t.eq([sheet.title, sheet.tiles, sheet.mine], ['Party bag', 2, ['Yours']], 'Party bag: both things, hers marked Yours');
      t.eq(await js(`[...document.querySelectorAll('.ho-list .ho-tile')].filter((x) => x.querySelector('.ho-new')).map((x) => !!x.querySelector('.ho-mine'))`), [true], 'only the one not looked at yet says New (audit YM17)');
      t.ok(!sheet.text.includes(path.parse(HO).name) && !sheet.text.includes('Hers alone'), 'no file name on the phone', sheet.text);
      // YK30: opened from the bag, ✕ goes back to the bag
      await js(`document.querySelector('.ho-list .ho-tile').click()`);
      await t.until(() => js(`!!document.querySelector('.ho-view')`), 3000, 'a handout opened from the bag');
      await js(`document.querySelector('.ho-view .ho-x').click()`);
      await t.until(() => js(`!document.querySelector('.ho-view') && !!document.querySelector('.ho-list .ho-sheet')`), 3000, 'YK30: closed, the bag is there again');
      // (audit YK11) a name the GM gives it for the players shows on the tile; still no file name
      t.handle('handout.bagName', { path: HO2, name: 'The map of the coast' });
      const named = await t.until(() => js(`(() => { const s = document.querySelector('.ho-list .ho-sheet'); const n = s && s.querySelector('.ho-pname'); return n && n.textContent; })()`), 4000, 'the name on the tile');
      t.eq(named, 'The map of the coast', 'the phone shows the GM\'s name for it');
      t.ok(!(await js(`document.querySelector('.ho-list .ho-sheet').textContent`)).includes(path.parse(HO2).name), 'no file name beside it');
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

  // 03-12, 16-14 (Glinn, 25 Dec 2026)
  area.quick('a text handout: its words go only to its phone, when it asks; corrected it keeps its id and says that it changed; taken back it can\'t be fetched', async (t) => {
    const src = path.join(t.dir, 'Zq8 the traitor (test).md'); fs.writeFileSync(src, '# A letter\n\nThe raod is closed.');
    const r = await t.g(`window.ts.library('import', ${JSON.stringify({ files: [src], cat: 'handouts' })})`);
    const it = ((r && r.items) || []).find((x) => x.kind === 'text'); t.ok(it, 'the text in the library', r);
    const as = (id, tok) => ph.get(`${id}?t=${encodeURIComponent(tok)}`);
    await ph.run(A.token, 'pick', { name: 'Mira' }); await ph.run(B.token, 'pick', { name: 'Thorin' });
    const mine = () => (sa.last.handouts || []).find((x) => x.text);
    try {
      t.handle('handout.bag', { path: it.path, to: 'Mira' });
      const h = await t.until(mine, 4000, 'the text on Mira\'s phone');
      const all = JSON.stringify(sa.last);
      t.ok(!all.includes('raod') && !all.includes('Zq8'), 'neither its words nor its file\'s name in what the phone is sent', h);
      const w = await as(h.id, A.token);
      t.ok(w.status === 200 && /raod/.test(w.html) && w.rev === h.rev, 'Mira\'s phone gets the words', w);
      t.eq([(await as(h.id, B.token)).status, (await ph.get(h.id)).status, (await as(h.id.replace('/text/', '/face/'), A.token)).status], [404, 404, 404], 'not Thorin\'s phone, not without a pass, not the file itself');
      fs.writeFileSync(it.path, '# A letter\n\nThe road is closed.');
      const h2 = await t.until(() => { const x = mine(); return x && x.rev !== h.rev && x; }, 5000, 'the correction on the phone');
      t.eq(h2.id, h.id, 'the same handout as before');
      t.ok(/The road/.test((await as(h2.id, A.token)).html), 'the corrected words');
      t.handle('handout.unbag', { path: it.path });
      await t.until(() => !mine(), 4000, 'taken back');
      await t.until(async () => (await as(h.id, A.token)).status === 404, 4000, 'its words can\'t be fetched once taken back');
    } finally { t.handle('handout.unbag', { path: it.path }); await ph.run(A.token, 'unpick', {}); await ph.run(B.token, 'unpick', {}); }
  });

  // 03-13 (Glinn, 25 Dec 2026)
  area.quick('a face goes to a phone small, a moving one as it is', async (t) => {
    const { nativeImage } = require('electron');
    const n = 700; const px = Buffer.alloc(n * n * 4); let sd = 7; const rnd = () => { sd = (Math.imul(sd, 1103515245) + 12345) >>> 0; return sd >>> 24; }; for (let i = 0; i < px.length; i += 4) { const on = (i / 4) % n > n / 2; px[i] = rnd(); px[i + 1] = rnd(); px[i + 2] = 90; px[i + 3] = on ? 255 : 0; if (!on) { px[i] = 0; px[i + 1] = 0; px[i + 2] = 0; } }
    const png = nativeImage.createFromBitmap(px, { width: n, height: n }).toPNG();
    const dir = path.dirname(t.pic('portraits')); const one = path.join(dir, 'Phone face (test).png'); const two = path.join(dir, 'Phone face moving (test).png');
    fs.writeFileSync(one, png);
    fs.writeFileSync(two, Buffer.concat([png.subarray(0, 33), Buffer.from([0, 0, 0, 8]), Buffer.from('acTL'), Buffer.from([0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0]), png.subarray(33)])); // (the mark of a PNG that moves)
    const faceOf = async (f, not) => { t.handle('char.set', { name: 'Thorin', patch: { portrait: f } }); return (await t.until(() => (sb.last.party || []).find((p) => p.name === 'Thorin' && p.face && p.face !== not), 8000, 'Thorin\'s new face named on the phone')).face; };
    try {
      const u0 = ((sb.last.party || []).find((p) => p.name === 'Thorin') || {}).face; const tok = encodeURIComponent(B.token);
      const u = await faceOf(one, u0);
      const small = await ph.get(`${u}?t=${tok}&w=200&face=1`); const whole = await ph.get(`${u}?t=${tok}`);
      t.eq([small.status, /^image\/(png|webp)$/.test(small.type), whole.bytes], [200, true, png.length], 'the small one in a kind that keeps see-through edges, the whole one as before');
      t.ok(small.bytes < whole.bytes / 4, 'far smaller', [small.bytes, whole.bytes]);
      const m = await faceOf(two, u);
      t.eq((await ph.get(`${m}?t=${tok}&w=200&face=1`)).bytes, fs.statSync(two).size, 'one that moves: as it is');
      fs.unlinkSync(two);
      t.ok((await ph.get(`${m}?t=${tok}&w=200&face=1`)).status >= 400, 'one that is gone: nothing (the phone shows the letter)');
    } finally { t.handle('char.set', { name: 'Thorin', patch: { portrait: null } }); for (const f of [one, two]) { try { fs.unlinkSync(f); } catch { /* */ } } }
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
  // YI11: under "Enemy names: hidden until revealed", as the TV; revealing one shows its name on both
  area.quick('the players\' turn order: hidden enemies left out, unshown ones as ?? without a face, nothing while it is hidden', async (t) => {
    const foesWas = t.settings.initFoes;
    t.settings.initFoes = 'enemy';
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
      const gid = t.state.init.entries.find((e) => e.name === 'Goblin').id;
      t.handle('init.set', { id: gid, shown: true });
      await t.until(() => sa.last.fight && sa.last.fight.cards.some((c) => c.name === 'Goblin'), 4000, 'the revealed Goblin by name on the phone');
      await t.until(() => t.t(`(() => { const e = document.querySelector('.tv-init'); return !!e && /Goblin/.test(e.textContent); })()`), 4000, 'the revealed Goblin by name on the TV');
      t.settings.initFoes = 'names';
      t.handle('init.set', { id: gid, shown: false }); // (the change sends the fight again)
      const named = await t.until(() => sa.last.fight && sa.last.fight.cards.find((c) => c.name === 'Goblin' && !c.face), 4000, 'Enemy names shown: the Goblin by name on the phone too, its picture gone again');
      t.ok(!named.face, 'by name, but its picture only once revealed', named);
      t.handle('init.update', { show: false });
      await t.until(() => !sa.last.fight, 4000, 'no turn order on the phone while it is hidden from the table');
    } finally { t.handle('init.end', {}); if (foesWas === undefined) delete t.settings.initFoes; else t.settings.initFoes = foesWas; }
  });

  // O1/O4/O5 (open points): the real phone page as a player holds it sideways: pick a character, the seat set-up survives
  // moving being switched off and on, every button on the screen, still connected after the map changes
  // (Glinn, 26 Dec 2026: "Anything that involves the hex system needs to be looked at") phones on hexes
  const HEXWAYS = { 'hex-pointy': ['ne', 'e', 'se', 'sw', 'w', 'nw'], 'hex-flat': ['n', 'ne', 'se', 's', 'sw', 'nw'] };
  const AWAY = { n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0], nw: [-1, -1] };
  const hexMap = async (t, type, angle = 0) => {
    const id = await t.newMap(`Phones ${type}`, { tv: true }); t.handle('fog.enabled', { mapId: id, enabled: false });
    t.handle('grid.update', { mapId: id, type, angle, show: true }); await t.settle();
    const m = t.store.map(id); const g = m.grid; const c = Geom.snap(g, (g.ox || 0) + 12 * g.size, (g.oy || 0) + 10 * g.size, 1);
    const k = t.handle('layer.add', { mapId: id, path: t.pic('tokens', /Hero/i), role: 'token', x: c.x, y: c.y, size: 1 }).selected;
    await t.until(() => meA().token && meA().token.id === k, 4000, 'her token on this map, on her phone');
    return { id, g, c, k, tok: () => t.store.map(id).layers.find((l) => l.id === k), put: (p, size) => t.handle('layer.update', { mapId: id, id: k, x: p.x, y: p.y, ...(size ? { size } : {}), final: true, noHistory: true }) };
  };
  const hexGone = async (t, H) => { t.handle('init.end', {}); t.handle('edit.open', { id: mapId }); t.handle('table.send', { id: mapId }); t.handle('map.remove', { id: H.id }); await t.settle(); };
  const stepH = async (t, dir) => { await t.sleep(160); return ph.run(A.token, 'move', { dir }); };

  area.quick('on hexes the stick has the grid\'s six ways, in rows, in columns and on a slanted grid; a token of every size goes one hex on and stays on whole hexes', async (t) => {
    await only(t, A, 'Mira');
    for (const [type, angle] of [['hex-pointy', 0], ['hex-flat', 0], ['hex-pointy', 90], ['hex-flat', 10]]) {
      const H = await hexMap(t, type, angle); const g = H.g; const flat = Geom.hexFlat(t.store.map(H.id).grid);
      try {
        await t.until(() => meA().hex === (flat ? 'cols' : 'rows') && meA().can, 3000, `${type} ${angle}: the phone knows the hexes and may move`);
        for (const size of [1, 2, 3, 4]) {
          const at0 = Geom.snap(g, H.c.x, H.c.y, size); H.put(at0, size);
          for (const w of HEXWAYS[flat ? 'hex-flat' : 'hex-pointy']) {
            const a = { x: H.tok().x, y: H.tok().y }; const r = await stepH(t, w); t.ok(r.ok, `${type} ${angle}, size ${size}: ${w}`, r);
            const b = H.tok(); const dx = b.x - a.x; const dy = b.y - a.y; const on = Geom.snap(g, b.x, b.y, size);
            t.ok(Math.abs(Math.hypot(dx, dy) - g.size) < 0.01 * g.size && Math.hypot(on.x - b.x, on.y - b.y) < 0.01 * g.size, `${type} ${angle}, size ${size}, ${w}: one hex on, on whole hexes`, { dx, dy });
            const [wx, wy] = AWAY[w]; t.ok((dx * wx + dy * wy) / (Math.hypot(dx, dy) * Math.hypot(wx, wy)) > 0.85, `${type} ${angle}, size ${size}, ${w}: the way it points`, { dx, dy });
          }
          t.ok(Math.hypot(H.tok().x - at0.x, H.tok().y - at0.y) < 0.02 * g.size, `${type} ${angle}, size ${size}: once round, back at its start`, [H.tok().x - at0.x, H.tok().y - at0.y]);
        }
        // the ways the hexes have not (a phone page's arrow keys): left and right in turn, so straight on
        H.put(H.c, 1); const [there, back] = flat ? ['e', 'w'] : ['n', 's'];
        for (const w of [there, there, back, back]) t.ok((await stepH(t, w)).ok, `${type}: ${w}`);
        t.ok(Math.hypot(H.tok().x - H.c.x, H.tok().y - H.c.y) < 0.02 * g.size, `${type}: two ${there} and two ${back} end where they began`);
      } finally { await hexGone(t, H); }
    }
  }, { ms: 90000 });

  area.quick('on hexes a wall, a closed door and another token stop a step, an open door lets it through; a hex cut by the wall is free while its middle is; a big token needs room for all its hexes', async (t) => {
    await only(t, A, 'Mira'); const H = await hexMap(t, 'hex-pointy'); const g = H.g; const s1 = g.size; const row = s1 * Math.sqrt(3) / 2;
    try {
      const wall = (segs) => t.handle('wall.add', { mapId: H.id, segs });
      // a wall along the rows, just above her; a door in it a hex wide, to the right
      const y = H.c.y - row / 2;
      wall([[H.c.x - 6 * s1, y, H.c.x + 2 * s1, y]]);
      const n0 = t.store.map(H.id).walls.length; wall([[H.c.x + 2 * s1, y, H.c.x + 3 * s1, y]]); const door = t.store.map(H.id).walls[n0]; t.handle('wall.update', { mapId: H.id, id: door.id, door: 1, open: false });
      wall([[H.c.x + 3 * s1, y, H.c.x + 9 * s1, y]]);
      const no = await stepH(t, 'ne'); t.ok(!no.ok && /wall/.test(no.error || ''), 'the wall stops her', no);
      H.put(Geom.snap(g, H.c.x + 2 * s1, H.c.y, 1)); t.ok(!(await stepH(t, 'ne')).ok, 'the closed door too');
      t.handle('wall.update', { mapId: H.id, id: door.id, open: true }); t.ok((await stepH(t, 'ne')).ok, 'the open door lets her through'); t.ok((await stepH(t, 'sw')).ok, 'and back');
      const big = Geom.snap(g, H.c.x + 2.5 * s1, H.c.y + 0.4 * s1, 2); H.put(big, 2);
      let up = 0; for (let i = 0; i < 4; i++) { for (const w of ['ne', 'nw']) if ((await stepH(t, w)).ok) up++; }
      t.ok(Geom.hexesOf(g, H.tok().x, H.tok().y, 2).every((c) => Geom.hexCenter(g, c.q, c.r).y > y), 'a Large token does not fit through a door one hex wide', { up, at: [H.tok().x, H.tok().y] });
      // a wall across the rows, through the edge of her hex: she may stand on the cut hex, not beyond
      H.put(H.c, 1); wall([[H.c.x + 1.3 * s1, H.c.y - 0.2 * s1, H.c.x + 1.3 * s1, H.c.y + 4 * s1]]);
      t.ok((await stepH(t, 'e')).ok, 'onto the hex the wall cuts, its middle inside'); const b = await stepH(t, 'e'); t.ok(!b.ok && /wall/.test(b.error || ''), 'not through the wall', b);
      // another token
      const o = Geom.hexGo(g, H.tok(), 'sw', 1); const ogre = t.handle('layer.add', { mapId: H.id, path: t.pic('tokens', /Ogre/i), role: 'token', x: o.x, y: o.y, size: 1 }).selected;
      const m = await stepH(t, 'sw'); t.ok(!m.ok && /in the way/.test(m.error || ''), 'a monster on the hex stops her', m); t.ok((await stepH(t, 'w')).ok, 'past it she goes');
      t.handle('layer.remove', { mapId: H.id, id: ogre });
    } finally { await hexGone(t, H); }
  }, { ms: 60000 });

  area.quick('a fight on hexes: the cursor finds the way round a wall, every hex counts the same, the TV shows the hexes; a big token keeps to whole hexes; Move walks it', async (t) => {
    await only(t, A, 'Mira'); const H = await hexMap(t, 'hex-flat'); const g = H.g; const s1 = g.size;
    try {
      const wx = H.c.x + 2 * s1 * Math.sqrt(3) / 2 + 0.43 * s1; t.handle('wall.add', { mapId: H.id, segs: [[wx, H.c.y - 2 * s1, wx, H.c.y + 2 * s1]] });
      t.handle('init.start', { mapId: H.id, list: [{ name: 'Mira', init: 18, pc: true }, { name: 'Ogre', init: 9 }] }); await t.until(() => FA().mine, 4000, 'her turn');
      const path = () => t.t(`(() => { const p = document.querySelector('.sv-ghost-path polyline'); return p ? p.getAttribute('points').split(' ').length - 1 : 0; })()`);
      for (const size of [1, 2]) {
        const at0 = Geom.snap(g, H.c.x, H.c.y, size); H.put(at0, size); await t.settle();
        t.ok((await ph.run(A.token, 'cursor', { mode: 'cursor' })).ok, 'Cursor on'); await t.sleep(150);
        t.ok((await ph.run(A.token, 'slide', { dx: 5, dy: 0, end: true })).ok, 'a slide of five to the right');
        const total = await t.until(() => meA().cursor && meA().cursor.ok && FA().ghost && FA().total, 3000, `size ${size}: a way round the wall`).catch(() => t.ok(false, `size ${size}: a way round the wall`, [meA().cursor, FA()]));
        const n = await t.until(path, 3000, 'the way on the TV'); t.eq(total, n * Geom.unit().cell, `size ${size}: every hex counts one`); t.ok(n > 5 && n < 14, `size ${size}: round the wall, by a short way`, n);
        const mark = await t.until(() => t.t(`(() => { const p = document.querySelector('.sv-cur-hex path'); return p ? { sides: p.getAttribute('d').split('L').length - 1, no: p.parentNode.classList.contains('no') } : null; })()`), 3000, 'the cursor on the TV');
        t.eq(mark, { sides: size === 1 ? 6 : 12, no: false }, `size ${size}: the line round its hexes`);
        const go = await ph.run(A.token, 'go', {}); t.ok(go.ok && go.steps === n, `size ${size}: Move walks it`, go);
        await t.until(() => !FA().walking && H.tok().x > wx + 0.5 * s1, 6000, `size ${size}: beyond the wall`);
        const on = Geom.snap(g, H.tok().x, H.tok().y, size); t.ok(Math.hypot(on.x - H.tok().x, on.y - H.tok().y) < 0.02 * s1 && Math.abs(Geom.hexSteps(g, at0, H.tok()) - 5) <= 1, `size ${size}: on whole hexes, about five on`, Geom.hexSteps(g, at0, H.tok()));
        await ph.run(A.token, 'cursor', { mode: null }); t.handle('init.next', {}); t.handle('init.next', {}); await t.until(() => FA().mine && !FA().total, 4000, 'her next turn');
      }
      // free of walls the way is the straight one: no hex of it is farther from the line than a hex
      const T = H.tok(); H.put(Geom.snap(g, H.c.x - 3 * s1, H.c.y + 6 * s1, 1), 1); await t.settle(); void T;
      await ph.run(A.token, 'cursor', { mode: 'cursor' }); await t.sleep(150); await ph.run(A.token, 'slide', { dx: 7, dy: 1.5, end: true });
      const P = await t.until(() => t.t(`(() => { const p = document.querySelector('.sv-ghost-path polyline'); return p && p.getAttribute('points').split(' ').length > 5 ? p.getAttribute('points').split(' ').map((q) => q.split(',').map(Number)) : null; })()`), 3000, 'the free way');
      const [a, b] = [P[0], P[P.length - 1]]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const px = L / Math.hypot(...[0, 1].map((i) => (b[i] - a[i]) / L)) / (P.length - 1);
      t.ok(P.every((q) => Math.abs((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) / L < 0.75 * px), 'it keeps to the straight line', P);
      const no = await stepH(t, 'n'); t.ok(no.ok && no.skipped, 'the stick rests while the pad is out', no);
    } finally { await ph.run(A.token, 'cursor', { mode: null }).catch(() => {}); await hexGone(t, H); }
  }, { ms: 60000 });

  area.quick('a map turned by a quarter: up on the stick is still up on the TV', async (t) => {
    await only(t, A, 'Mira'); const H = await hexMap(t, 'square', 90);
    try {
      for (const [w, x, y] of [['n', 0, -1], ['e', 1, 0], ['se', 1, 1], ['s', 0, 1]]) { const a = { ...H.tok() }; t.ok((await stepH(t, w)).ok, w); t.eq([Math.round((H.tok().x - a.x) / H.g.size), Math.round((H.tok().y - a.y) / H.g.size)], [x, y], `${w}: the way it points`); }
    } finally { await hexGone(t, H); }
  });

  area.deep('the real phone page on hexes: the stick shows six ways and steps the one it is pushed; eight again on squares', async (t) => {
    const { BrowserWindow } = require('electron'); await only(t, A, 'Mira'); const H = await hexMap(t, 'hex-pointy');
    const w = new BrowserWindow({ show: false, width: 390, height: 780, webPreferences: { partition: 'phone-test-hex', offscreen: true } }); const js = (code) => w.webContents.executeJavaScript(code);
    const push = (deg) => js(`(async () => { const e = document.querySelector('.stick:not(.pad)'); const r = e.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; const a = ${deg} * Math.PI / 180; const ev = (k, X, Y) => e.dispatchEvent(new PointerEvent(k, { bubbles: true, pointerId: 1, clientX: X, clientY: Y })); e.setPointerCapture = () => {}; e.hasPointerCapture = () => true; ev('pointerdown', x, y); ev('pointermove', x + Math.sin(a) * r.width * 0.3, y - Math.cos(a) * r.width * 0.3); await new Promise((q) => setTimeout(q, 120)); const on = [...document.querySelectorAll('.stick-tick.on')].map((i) => i.style.getPropertyValue('--a')).join(); ev('pointerup', x, y); return on; })()`);
    try {
      await w.loadURL(`http://127.0.0.1:${ph.port}/#t=${A.token}`);
      await t.until(() => js(`!!document.querySelector('.ctl.calib, .ctl.drive')`), 8000, 'the page'); if (await js(`!!document.querySelector('.ctl.calib')`)) await js(`[...document.querySelectorAll('.ctl.calib .pbtn')].pop().click()`);
      const ticks = () => js(`[...document.querySelectorAll('.stick-tick')].map((i) => i.style.getPropertyValue('--a')).join()`);
      await t.until(async () => (await ticks()) === '30deg,90deg,150deg,210deg,270deg,330deg', 5000, 'six ways').catch(async () => t.ok(false, 'six ways', await ticks()));
      for (const [deg, tick, way] of [[40, '30deg', 'ne'], [100, '90deg', 'e'], [200, '210deg', 'sw']]) {
        await t.sleep(250); const a = { x: H.tok().x, y: H.tok().y }; const want = Geom.hexGo(H.g, a, way, 1); t.eq(await push(deg), tick, `pushed to ${deg}°`);
        await t.until(() => Math.hypot(H.tok().x - want.x, H.tok().y - want.y) < 0.02 * H.g.size, 3000, `${way}`);
      }
      w.webContents.invalidate(); await t.sleep(300); const png = (await w.webContents.capturePage(undefined, { stayHidden: true })).toPNG(); const dir = path.join(__dirname, '..', '..', '..', 'selftest-out', 'look'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'phone-hex.png'), png);
      t.handle('grid.update', { mapId: H.id, type: 'square', angle: 0 }); await t.until(async () => (await ticks()).split(',').length === 8, 4000, 'eight ways on squares');
    } finally { w.destroy(); if (t.settings.players) delete t.settings.players.seats; await hexGone(t, H); } // (no seat kept with Mira: the next page asks for it)
  }, { ms: 60000 });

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
      // (YV14) End behind a second tap; idle again, Prepare the fight
      await js(`document.querySelector('.st-end').click()`);
      await t.sleep(400);
      t.ok(!!(t.state.init && t.state.init.running), 'one tap on End does not end the fight');
      await js(`document.querySelector('.st-end').click()`);
      await t.until(() => !(t.state.init && t.state.init.running), 3000, 'the second tap ends the fight');
    } finally { if (t.state.init && t.state.init.running) t.handle('init.end', {}); w.destroy(); }
  });

  // audit YN26, YN29, YN30, YN31: fog areas of every map in the deck list; the join code lights its key; on the real GM
  // page: "1/2" on the pager that stops at the end, a slim strip without a fight, an empty deck says so
  area.deep('YN26, YN29-31: other maps\' fog areas listed; Join code lit; pager 1/2 stops; slim idle strip; an empty deck says so', async (t) => {
    const other = [...t.store.cur.maps.values()].find((m) => m.id !== t.state.editMapId);
    if (other) {
      t.handle('area.add', { mapId: other.id, name: 'Crypt (YN26)', rings: [[1, 1, 3, 1, 3, 3, 1, 3]] });
      const cat = await t.g(`window.ts.remote('catalog')`);
      const fog = ((cat && cat.groups) || []).find((g) => g.id === 'fog');
      t.ok(fog && fog.items.some((x) => x.label === 'Crypt (YN26)' && x.sub === other.name), 'an area of a map not open is in Fog, with its map', fog && fog.items.map((x) => `${x.label} (${x.sub || ''})`));
    }
    const decks0 = JSON.parse(JSON.stringify(t.settings.remote.decks));
    const set = (which, deck) => t.g(`window.ts.remote('deck.set', { which: '${which}', deck: ${JSON.stringify(deck)} })`);
    const key = (ref, label) => ({ kind: 'do', ref, label, icon: null });
    const two = { preset: 'custom', top: 'turn', info: false, source: 'custom', cols: 3, rows: 2, pages: [[key('join', 'Join code'), null, null, null, null, null], [key('blackout', 'Blackout'), null, null, null, null, null]] };
    const { BrowserWindow } = require('electron');
    const w = new BrowserWindow({ show: false, width: 390, height: 780, webPreferences: { partition: 'phone-test-yn31' } });
    const js = (code) => w.webContents.executeJavaScript(code);
    const sd = ph.stream(D.token);
    if (t.state.init) t.handle('init.end', {});
    try {
      await set('phone', two); await set('tablet', two);
      await t.g(`window.ts.players('join', { on: true })`);
      await t.until(() => sd.last && (sd.last.live || []).includes('do:"join"'), 4000, 'the Join code key lit while the card is on the TV');
      await t.g(`window.ts.players('join', { on: false })`);
      await w.loadURL(`http://127.0.0.1:${ph.port}/#t=${D.token}`);
      await t.until(() => js(`(document.querySelector('.pg-num') || {}).textContent === '1/2'`), 8000, 'the pager says 1/2');
      await js(`document.querySelector('.pg-btn[aria-label="Page down"]').click()`);
      await t.until(() => js(`document.querySelector('.pg-num').textContent === '2/2'`), 3000, 'page 2 of 2');
      t.ok(await js(`document.querySelector('.pg-btn[aria-label="Page down"]').disabled`), 'on the last page the down arrow rests (no wrap to page 1)');
      const hgt = await js(`(() => { const s = document.querySelector('.strip'); return s && !s.hidden ? Math.round(s.getBoundingClientRect().height) : -1; })()`);
      t.ok(hgt > 0 && hgt <= 56, 'no fight: the strip is one slim line', hgt);
      await set('phone', { ...two, pages: [[null, null, null, null, null, null]] }); await set('tablet', { ...two, pages: [[null, null, null, null, null, null]] });
      await t.until(() => js(`(() => { const e = document.querySelector('.deck-empty'); return !!e && !e.hidden && e.textContent; })()`), 4000, 'an empty deck says so');
    } finally { sd.close(); w.destroy(); await set('phone', decks0.phone); await set('tablet', decks0.tablet); if (t.state.join) await t.g(`window.ts.players('join', { on: false })`); }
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

  // YN1, YN3, YN5: a refused key says why; Start the fight asks on the phone; End the fight can be undone there
  area.deep('YN1, YN3, YN5: a refused deck key says why; Start asks about unrolled enemies; End the fight comes back with Undo', async (t) => {
    const sp = await ph.run(D.token, 'run', { item: { kind: 'do', ref: 'sp-next', label: 'Spotify next song', icon: 'player-track-next' } });
    t.ok(sp.ok === false && sp.error && sp.error !== 'That didn\'t work', 'Spotify next without Spotify: the reason comes to the phone', sp);
    if (t.state.init) t.handle('init.end', {});
    try {
      const a = await ph.run(D.token, 'init', { do: 'start' });
      if (a.ask || (a.pcs && a.pcs.length)) { // (YI3: players without a number are asked about as well)
        t.ok(!t.state.init || !t.state.init.running, 'nothing started while the phone asks', a);
        const k = await ph.run(D.token, 'run', { item: { kind: 'do', ref: 'fight-start', label: 'Start the fight', icon: 'swords' } });
        t.ok(k.ok === false && k.ask === a.ask && JSON.stringify(k.pcs || []) === JSON.stringify(a.pcs || []), 'the deck key asks the same', k);
        const go = await ph.run(D.token, 'init', { do: 'start', roll: true });
        t.ok(go.ok && t.state.init && t.state.init.running && t.state.init.entries.filter((e) => !e.pc).every((e) => e.init != null), 'Roll and start: rolled and running', go);
      } else t.ok(a.ok && t.state.init && t.state.init.running, 'started (no enemy without a number here)', a);
      await ph.run(D.token, 'init', { do: 'next' });
      const turn = t.state.init.turn;
      const e = await ph.run(D.token, 'run', { item: { kind: 'do', ref: 'fight-end', label: 'End the fight', icon: 'player-stop' } });
      t.ok(e.ok && e.undo && !t.state.init, 'End the fight from the phone, with an undo', e);
      const u = await ph.run(D.token, e.undo.op, e.undo.arg);
      t.ok(u.ok && t.state.init && t.state.init.running && t.state.init.turn === turn, 'Undo on the phone: the fight back on the same turn', [u, t.state.init && t.state.init.turn, turn]);
    } finally { if (t.state.init) t.handle('init.end', {}); }
  });

  // YN8: a size or a preset keeps each button in its place, and Custom comes back as it was
  area.deep('YN8: a new size keeps places; a preset tried and Custom again loses nothing', async (t) => {
    const deck0 = JSON.parse(JSON.stringify(t.settings.remote.decks.phone));
    const set = (deck) => t.g(`window.ts.remote('deck.set', { which: 'phone', deck: ${JSON.stringify(deck)} })`);
    try {
      const mk = (p, k) => ({ kind: 'moment', ref: 'nat20', label: `P${p}K${k}`, icon: null });
      const pages = [0, 1].map((p) => Array.from({ length: 24 }, (_, k) => mk(p, k)));
      await set({ preset: 'custom', top: 'turn', info: false, source: 'custom', cols: 8, rows: 3, pages });
      const lbl = () => t.settings.remote.decks.phone.pages.map((pg) => pg.map((x) => (x ? x.label : null)));
      const before = JSON.stringify(lbl());
      await t.g(`window.ts.remote('deck.preset', { which: 'phone', id: 'turn12' })`);
      const P = t.settings.remote.decks.phone;
      t.eq([P.cols, P.rows], [6, 2], 'the preset\'s size');
      t.eq(P.pages[0][7] && P.pages[0][7].label, 'P0K9', 'line 2, column 2 stays line 2, column 2');
      t.ok(P.pages.every((pg) => pg.some(Boolean)), 'no empty page in between', P.pages.length);
      t.eq(P.pages.flat().filter(Boolean).length, 48, 'every button still there');
      await t.g(`window.ts.remote('deck.preset', { which: 'phone', id: 'custom' })`);
      t.eq(JSON.stringify(lbl()), before, 'Custom again: the same pages, the same places');
      t.eq([t.settings.remote.decks.phone.cols, t.settings.remote.decks.phone.rows], [8, 3], 'and its size');
    } finally { await set(deck0); }
  });

  // audit YN13, YN14: the deck editor's list has the fight's keys (YN15's regrouping was undone: Glinn's rule); a click in the list on a full page never
  // overwrites a button (it goes to a new page); a key the phone greys "PC" is greyed in the editor too
  area.quick('YN13-14: the deck list has the fight keys; adding to a full page loses nothing; a PC-only key is greyed', async (t) => {
    const deck0 = JSON.parse(JSON.stringify(t.settings.remote.decks.phone));
    const set = (deck) => t.g(`window.ts.remote('deck.set', { which: 'phone', deck: ${JSON.stringify(deck)} })`);
    try {
      const full = Array.from({ length: 12 }, (_, k) => ({ kind: 'moment', ref: 'nat20', label: `K${k}`, icon: null }));
      full[11] = { kind: 'do', ref: 'fit', label: 'Fit', icon: null }; // (only at the PC)
      await set({ preset: 'custom', top: 'turn', info: false, source: 'custom', cols: 6, rows: 2, pages: [full] });
      await t.g(`DeckEditor.open({ state: () => Play.state(), refresh: () => {}, which: 'phone' }); 1`);
      const all = await t.until(() => t.g(`(() => { const d = document.querySelectorAll('.dk-cat .dk-grp .dk-item'); return d.length ? [...d].map((x) => x.textContent.trim()) : null; })()`), 6000, 'the deck list');
      t.ok(all.includes('Next turn') && all.includes('End the fight'), 'the list has Next turn and End the fight (its groups as before the night: Glinn\'s rule)', all.slice(0, 40));
      await t.until(() => t.g(`!!document.querySelector('.dk-key.pc')`), 4000, 'the PC-only key greyed in the editor');
      await t.g(`[...document.querySelectorAll('.dk-cat .dk-item')].find((x) => x.textContent.trim() === 'Blackout').click()`);
      const labels = await t.until(() => { const l = t.settings.remote.decks.phone.pages.flat().filter(Boolean).map((x) => x.label); return l.includes('Blackout') && l; }, 4000, 'Blackout in the deck');
      t.eq(full.map((x) => x.label).filter((x) => !labels.includes(x)), [], 'buttons lost');
      t.ok(t.settings.remote.decks.phone.pages[0].every((x, i) => x && x.label === full[i].label), 'the full page as it was');
    } finally { await t.calm(); await set(deck0); }
  });

  // YV22: a deck from the hotbar leaves out the keys that need the mouse on the map; the rest close up
  area.quick('YV22: a hotbar deck leaves out tokens and map tools, the rest side by side', async (t) => {
    const deck0 = JSON.parse(JSON.stringify(t.settings.remote.decks.phone));
    const hot0 = JSON.parse(JSON.stringify(t.store.cur.meta.hotbar || []));
    const sd = ph.stream(D.token);
    try {
      await t.g(`window.ts.remote('deck.set', { which: 'phone', deck: { preset: 'turnHotbar', top: 'turn', info: false, source: 'hotbar', cols: 5, rows: 2 } })`);
      await t.cmd('hotbar.set', { slots: [{ kind: 'tool', ref: 'fog', label: 'Fog', icon: 'cloud' }, { kind: 'do', ref: 'blackout', label: 'Blackout', icon: null }, { kind: 'tool', ref: 'measure', label: 'Measure', icon: null }, { kind: 'do', ref: 'grid', label: 'Grid on/off', icon: null }, { kind: 'do', ref: 'join', label: 'Join code', icon: null }] });
      const pg = await t.until(() => { const d = sd.last && sd.last.deck; const p = d && d.pages && d.pages[0]; return p && p.some((x) => x && x.label === 'Grid on/off') && p; }, 15000, 'the hotbar deck on the GM phone');
      t.eq(pg.slice(0, 3).map((x) => x && x.label), ['Blackout', 'Grid on/off', 'Join code'], 'three keys side by side, no map tool', pg.map((x) => x && x.label));
      t.ok(!pg.some((x) => x && x.pc), 'no greyed PC key');
    } finally { sd.close(); await t.cmd('hotbar.set', { slots: hot0 }); await t.g(`window.ts.remote('deck.set', { which: 'phone', deck: ${JSON.stringify(deck0)} })`); }
  });

  // audit YN34: two Lightnings with two names; Find with no match says so; Empty it greyed on an empty page; the colour row stands
  area.quick('YN34: Lightning strike apart from Lightning; Nothing found; Empty it greyed on an empty page; the colour row always there', async (t) => {
    const deck0 = JSON.parse(JSON.stringify(t.settings.remote.decks.phone));
    const set = (deck) => t.g(`window.ts.remote('deck.set', { which: 'phone', deck: ${JSON.stringify(deck)} })`);
    try {
      await set({ preset: 'custom', top: 'turn', info: false, source: 'custom', cols: 4, rows: 2, pages: [Array(8).fill(null)] });
      await t.g(`DeckEditor.open({ state: () => Play.state(), refresh: () => {}, which: 'phone' }); 1`);
      await t.until(() => t.g(`!!document.querySelector('.dk-cat .dk-item')`), 6000, 'the list');
      const find = (q) => t.g(`(() => { const i = document.querySelector('.dk-cat input'); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event('input')); return [...document.querySelectorAll('.dk-cat .dk-item')].map((x) => x.textContent.trim()); })()`);
      const light = await find('lightning');
      t.ok(light.includes('Lightning strike') && light.includes('Lightning'), 'two Lightnings, two names', light);
      await find('zzqqxx');
      t.eq(await t.g(`document.querySelector('.dk-cat-list').textContent.trim()`), 'Nothing found', 'Find with no match');
      await find('');
      const st = await t.g(`(() => { const e = [...document.querySelectorAll('.dk-pagebtns button')].find((b) => /Empty it/.test(b.textContent)); const c = document.querySelector('.dk-colors'); return { empty: !!e && e.disabled, colors: !!c && c.classList.contains('off') }; })()`);
      t.eq(st, { empty: true, colors: true }, 'an empty page: Empty it greyed, the colour row there and greyed');
    } finally { await t.calm(); await set(deck0); }
  });

  // audit YN17, YN22: a GM device picks its deck itself (a player's phone can't); the panel knows when the devices' address is gone
  area.quick('YN17, YN22: the GM phone switches to the tablet deck itself; an old address of the devices is noticed', async (t) => {
    const sd = ph.stream(D.token);
    try {
      await t.until(() => sd.last && sd.last.which, 4000, 'the DM phone\'s state');
      const was = sd.last.which;
      t.ok((await ph.run(D.token, 'deck', { deck: 'tablet' })).ok, 'the GM phone asks for the tablet deck');
      await t.until(() => sd.last.which === 'tablet', 4000, 'the tablet deck on the GM phone');
      const no = await ph.run(A.token, 'deck', { deck: 'tablet' });
      t.ok(no.status === 403 || no.ok === false, 'a player\'s phone can\'t', no);
      await ph.run(D.token, 'deck', { deck: was === 'tablet' ? 'tablet' : null });
    } finally { sd.close(); }
    const host0 = t.settings.remote.dmHost;
    try {
      t.settings.remote.dmHost = '10.254.254.254:1';
      await t.g(`window.ts.players('set', {})`);
      await t.until(() => t.g(`!!(Play.state().remote && Play.state().remote.moved)`), 4000, 'the panel\'s state: the address changed');
    } finally { if (host0 === undefined) delete t.settings.remote.dmHost; else t.settings.remote.dmHost = host0; }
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
    await t.until(async () => (await rows()).some((x) => x[0] === 'Mira · Phone A'), 4000, 'Mira · Phone A in the GM\'s list (YM30)');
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
    t.ok(bad.old === true && /10 minutes/.test(require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'remote.js'), 'utf8')), 'an old code is marked as old, so the phone says its own sentence (YN32.3); "wait 10 minutes"', bad);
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
      await tv(`window.__ghost = document.querySelector('.sv-ghost'); window.__ghostAt = window.__ghost.dataset.x + ',' + window.__ghost.dataset.y; return 0;`);
      t.ok((await step('nw')).ok, 'back north-west onto the path\'s square before');
      await t.until(() => F().total === 15, 3000, 'that step comes off: 15 ft');
      // (audit YM13) the ghost glides to its square: the same element, moving with a short animation
      const glide = await t.until(() => tv(`const g = document.querySelector('.sv-ghost'); return g && g.dataset.x + ',' + g.dataset.y !== window.__ghostAt ? { same: g === window.__ghost, glide: g.getAnimations().some((a) => a.id === 'sv-ghost-glide') } : null;`), 3000, 'the ghost one square back on the TV');
      t.eq(glide.same, true, 'the ghost on the TV is the same element after a step (it glides, no jump)');
      t.ok((await ph.run(A.token, 'undo', {})).ok, 'Undo');
      await t.until(() => F().total === 10, 3000, 'one more step off: 10 ft');
      t.eq(at(t), p0, 'and the token has not moved yet');
      // past the speed: a count, never a limit
      for (const dir of ['e', 'e', 'e', 'e', 'e']) t.ok((await step(dir)).ok, `a step ${dir}`);
      await t.until(() => F().total === 35, 3000, '35 ft planned');
      t.ok(await t.until(() => tv(`const tag = document.querySelector('.sv-trail-total'); return tag && tag.classList.contains('past') ? tag.textContent : null;`), 3000, 'amber past the speed'), 'the TV\'s count turns amber past 30 ft');
      // (Glinn, 23 Dec 2026: "the token jumps") followed picture by picture on the TV: one motion, no halt at a square. The app is kept as busy meanwhile as a big map keeps it
      await tv(`const el = document.querySelector('.sv-token[data-id="${mira(t).id}"]'); const V = [...SceneView.alive].find((v) => !v.gm && v.nodes.get('${mira(t).id}') && v.nodes.get('${mira(t).id}').el === el); const W = window.__walk = []; const t0 = performance.now(); const f = () => { const c = getComputedStyle(el); const L = V.fxPos({ attachTo: '${mira(t).id}' }); W.push([performance.now() - t0, parseFloat(c.left), parseFloat(c.top), (L.x * V.ppi - parseFloat(c.left) - parseFloat(c.width) / 2) / V.ppi, (L.y * V.ppi - parseFloat(c.top) - parseFloat(c.height) / 2) / V.ppi]); if (performance.now() - t0 < 2500) requestAnimationFrame(f); }; f(); return 0;`);
      const go = await ph.run(A.token, 'go', {});
      t.ok(go.ok && go.steps === 7, 'Move walks the 7 squares', go);
      const busy = setInterval(() => { const b = Date.now(); while (Date.now() - b < 45); }, 60); setTimeout(() => clearInterval(busy), 1100);
      await t.until(() => JSON.stringify(at(t)) === JSON.stringify([p0[0] + 5, p0[1] + 2]) && !F().walking, 5000, 'the token at the ghost\'s square');
      t.eq([F().used, F().total, F().ghost], [35, 35, false], 'walked 35 ft this turn, no ghost any more');
      await t.sleep(700);
      const way = await tv(`const W = window.__walk; const e = W[W.length - 1]; const s = W[0]; const L = Math.hypot(e[1] - s[1], e[2] - s[2]); let still = 0; let run = 0; let big = 0; let n = 0; for (let i = 1; i < W.length; i++) { const d = Math.hypot(W[i][1] - W[i - 1][1], W[i][2] - W[i - 1][2]); const a = Math.hypot(W[i][1] - s[1], W[i][2] - s[2]) / L; if (a > 0.08 && a < 0.92) { n++; run = d < 0.01 ? run + W[i][0] - W[i - 1][0] : 0; still = Math.max(still, run); big = Math.max(big, d / L); } } return { light: Math.round(100 * Math.max(...W.map((q) => Math.hypot(q[3], q[4])))) / 100, still: Math.round(still), big: Math.round(big * 100) / 100, pictures: n };`);
      t.ok(way.pictures > 8 && way.still < 10, 'the token walks in one motion, it does not halt at a square', way);
      t.ok(way.light < 0.05, 'what it carries (its light, the light\'s reflection) goes with it all the way, never a square ahead', way);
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
      await t.g(`document.querySelectorAll('.toast').forEach((x) => x.remove()); 1`);
      t.handle('init.next', {});
      await t.until(() => F().mine === false, 3000, 'the Ogre\'s turn');
      await t.until(() => t.g(`[...document.querySelectorAll('.toast')].some((e) => /Mira's path was not walked/.test(e.textContent))`), 4000, 'the word on the GM screen (audit YM14)');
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

  // (audit PHONE-2) a path laid, then a monster steps onto it: Move checks the path as it is now
  area.quick('a fight: a monster that steps onto a laid path stops Move ("No way there")', async (t) => {
    await only(t, A, 'Mira');
    const p0 = at(t); const home = { x: mira(t).x, y: mira(t).y };
    const step = async (dir) => { await t.sleep(220); return ph.run(A.token, 'move', { dir }); };
    let ogre = null;
    t.handle('init.start', { mapId, list: [{ name: 'Mira', init: 18, pc: true }, { name: 'Ogre', init: 9 }] });
    try {
      await t.until(() => sa.last.ctl.me.fight && sa.last.ctl.me.fight.mine, 4000, 'Mira\'s turn');
      t.ok((await step('e')).ok && (await step('e')).ok, 'a ghost two squares east');
      ogre = t.handle('layer.add', { mapId, path: t.pic('tokens', /Ogre/i), role: 'token', x: home.x + s, y: home.y, size: 1 }).selected;
      const go = await ph.run(A.token, 'go', {});
      t.ok(!go.ok && /No way there/.test(go.error || ''), 'Move is refused: the ogre stands on the path', go);
      t.eq(at(t), p0, 'the token has not moved');
    } finally {
      t.handle('init.end', {});
      if (ogre) t.handle('layer.remove', { mapId, id: ogre });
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
      t.ok(!JSON.stringify({ ...sa.last, fight: null }).includes('Ogre'), 'the monster\'s name is nowhere on the phone (but the turn order, as on the TV: YI11)');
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

  // (1 Jan 2027) a monster the TV leaves out, because nobody sees it, does not give itself away to a phone
  area.quick('a monster in the dark that nobody sees does not stop a step; in the light it does', async (t) => {
    await only(t, A, 'Mira');
    const home = { x: mira(t).x, y: mira(t).y }; const was = t.store.map(mapId).light.darkness;
    const lamps = t.store.map(mapId).fx.filter((f) => f.preset !== 'party' && f.lit !== false && (f.kind === 'light' || f.bright > 0)).map((f) => f.id); // (the demo map's torches: put out for this)
    const ogre = t.handle('layer.add', { mapId, path: t.pic('tokens', /Ogre/i), role: 'token', x: home.x, y: home.y + s, size: 1 }).selected;
    const step = async (dir) => { await t.sleep(250); return ph.run(A.token, 'move', { dir }); };
    try {
      t.handle('fog.base', { mapId, base: 'cover' }); t.handle('fog.op', { mapId, mode: 'reveal', shape: 'rect', x: home.x - 9 * s, y: home.y - 9 * s, w: 18 * s, h: 18 * s });
      await t.until(() => t.store.map(mapId).fx.some((f) => f.eye && f.attachTo === tMira), 3000, 'Mira\'s eye');
      t.handle('light.update', { mapId, darkness: 0 });
      const no = await step('s'); t.ok(!no.ok && /in the way/.test(no.error || ''), 'bright: the monster blocks', no);
      t.handle('light.update', { mapId, darkness: 0.9 }); t.handle('fx.many', { mapId, cmd: 'fx.update', ids: lamps, patch: { lit: false } }); await t.settle();
      t.handle('char.set', { name: 'Mira', patch: { darkvision: 0 } });
      await t.until(() => !t.store.map(mapId).fx.some((f) => f.eye && f.attachTo === tMira && f.darkvision > 0), 3000, 'Mira without darkvision');
      const V = require('../../renderer/vision'); const M = t.store.map(mapId); const out = V.outOfSight(M, null);
      t.eq([out.has(ogre), out.has(tMira)], [true, false], 'dark, and Mira has no light: the monster is out of sight, she never is');
      const yes = await step('s'); t.ok(yes.ok, 'the step gives nothing away', yes);
    } finally {
      t.handle('char.set', { name: 'Mira', patch: { darkvision: 60 } }); t.handle('layer.remove', { mapId, id: ogre }); t.handle('light.update', { mapId, darkness: was }); t.handle('fx.many', { mapId, cmd: 'fx.update', ids: lamps, patch: { lit: true } });
      t.handle('fog.base', { mapId, base: 'clear' }); t.handle('fog.enabled', { mapId, enabled: false });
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

  // (Glinn 25 Dec 2026) an Aim line goes with its phone, and comes back with it
  area.quick('Aim: the line leaves the TV when its phone is gone, and is back when the phone is back', async (t) => {
    await only(t, A, 'Mira');
    homeSq(t);
    const line = () => t.t(`!!document.querySelector('.sv-cur-line')`); let off = false;
    try {
      t.ok((await ph.run(A.token, 'cursor', { mode: 'aim' })).ok, 'Aim on');
      await slideTo(t, 3, 1);
      await t.until(line, 3000, 'the line on the TV');
      sa.close(); off = true;
      await t.sleep(900);
      t.ok(await line(), 'a moment without the phone: the line stays');
      await t.until(async () => !(await line()), 6000, 'the line to go with the phone');
      sa = ph.stream(A.token); off = false;
      await t.until(line, 4000, 'the line back with the phone');
      await t.until(() => meA().cursor && meA().cursor.mode === 'aim', 3000, 'Aim still on on the phone');
    } finally {
      if (off) { sa = ph.stream(A.token); await t.until(() => sa.last, 5000, 'the phone connected again'); }
      await ph.run(A.token, 'cursor', { mode: null }).catch(() => {});
    }
  });

  // (Glinn 25 Dec 2026) a fight holds the phones only on its own map
  area.quick('a fight holds the phones only on its own map: on another map on the TV they walk freely, back on it the turn counts again', async (t) => {
    await only(t, A, 'Mira');
    homeSq(t);
    t.handle('init.start', { mapId, list: [{ name: 'Thorin', init: 20, pc: true }, { name: 'Mira', init: 18, pc: true }] });
    let other = null;
    try {
      await t.until(() => meA().why === 'turn' && FA().who === 'Thorin', 4000, 'not her turn');
      other = await t.newMap('Elsewhere (test)', { tv: true, blank: true });
      const g = t.store.map(other).grid; const u = g.size || 1; const x = (g.ox || 0) + 5.5 * u; const y = (g.oy || 0) + 5.5 * u;
      const tok = t.handle('layer.add', { mapId: other, path: t.pic('tokens', /Hero/i), role: 'token', x, y, size: 1 }).selected;
      await t.until(() => meA().can && meA().token && meA().token.id === tok, 4000, 'Mira may walk there');
      t.eq([meA().fight, sa.last.fight], [null, null], 'no turn and no turn order on the phone');
      const r = await ph.run(A.token, 'move', { dir: 'e' });
      t.ok(r.ok && !r.ghost, 'a step, at once', r);
      t.near((t.store.map(other).layers.find((l) => l.id === tok).x - x) / u, 1, 0.01, 'one square east');
      t.ok(!(await ph.run(A.token, 'end', {})).ok, 'no turn to end there');
      t.ok(t.state.init && t.state.init.running, 'the fight still runs');
      await t.send(mapId);
      await t.until(() => meA().why === 'turn' && FA().who === 'Thorin' && sa.last.fight, 5000, 'back on its map: not her turn again');
      // (review 25 Dec 2026) a path laid and not walked is kept while another map is on the TV: the phone knows the turn's key, and says nothing of a dropped path
      t.handle('init.next', {}); await t.until(() => FA() && FA().mine, 4000, 'Mira\'s turn');
      t.ok((await ph.run(A.token, 'move', { dir: 'e' })).ok, 'a path'); await t.until(() => FA().ghost, 3000, 'its ghost'); const key = FA().key;
      await t.send(other); await t.until(() => !meA().fight, 4000, 'the other map'); t.eq(meA().fightAway, key, 'the same turn, elsewhere');
      await t.send(mapId); await t.until(() => FA() && FA().ghost, 5000, 'back: the path is there'); t.eq([FA().key, meA().fightAway], [key, null], 'the same turn');
    } finally {
      t.handle('init.end', {});
      if (t.state.liveMapId !== mapId) await t.send(mapId);
      t.handle('edit.open', { id: mapId });
      if (other) t.handle('map.remove', { id: other });
      await t.settle();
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

  // (review 14 Dec 2026, Buffs and Debuffs) every condition of every game has its own icon and colour on the phone (none
  // falls back to the plain circle), each icon one the phone carries; the phone still gets only the names
  area.quick('every condition of every game has its own icon and colour on the phone, each icon one the phone carries', async (t) => {
    const src = (f) => fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8');
    const m = /const COND_LOOK = (\{[\s\S]*?\});\r?\n/.exec(src('remote/app.js'));
    t.ok(!!m, 'the phone\'s table of condition looks');
    const LOOK = new Function(`return ${m[1]};`)();
    const PATHS = new Function(`${src('renderer/icons.js')}; return ICON_PATHS;`)();
    const FX = require(path.join(__dirname, '..', '..', 'renderer', 'fx-data.js'));
    const all = ['dnd2014', 'dnd2024', 'pf2', 'cpred'].flatMap((r) => FX.condsFor(r));
    t.eq([...new Set(all.filter((c) => !LOOK[c]))], [], 'no condition without its icon');
    t.eq(Object.entries(LOOK).filter(([, [icn, col]]) => !PATHS[icn] || !/^#[0-9a-f]{6}$/i.test(col)).map(([k]) => k), [], 'every icon in icons.js, every colour a colour');
    t.eq(['Burning', 'Cursed', 'Hexed', 'Marked', 'Blessed', 'Dodging', 'Enlarged', 'Flying', 'Hasted', 'Heroic', 'Inspired', 'Protected', 'Shielded'].map((c) => LOOK[c][0]),
      ['flame', 'pentagram', 'hexagon', 'target', 'pray', 'arrows-left-right', 'arrows-maximize', 'feather', 'bolt', 'medal', 'music', 'shield-heart', 'shield-check'], 'the new ones as the mock-up');
    t.eq([LOOK.Sleeping[0], LOOK.Unconscious[0]], ['moon', 'user-off'], 'Sleeping takes the moon; Unconscious (knocked out) its own icon (review 14 Dec 2026)');
    await only(t, A, 'Mira');
    t.handle('layer.update', { mapId, id: tMira, cond: ['Blessed', 'Burning'] });
    try {
      await t.until(() => JSON.stringify(meA().conds) === '["Blessed","Burning"]', 3000, 'a buff and a debuff on the phone, by name');
      t.ok(!Object.keys(meA()).some((k) => /buff/i.test(k)), 'nothing more than the names reaches the phone', Object.keys(meA()));
    } finally { t.handle('layer.update', { mapId, id: tMira, cond: [] }); }
  });

  area.quick('Own conditions: on and off from the phone, on the token as the GM sets them, chips in the phone\'s state; refused when the GM switched it off', async (t) => {
    await only(t, A, 'Mira');
    try {
      await t.until(() => Array.isArray(meA().condList) && meA().condList.includes('Prone'), 3000, 'the ruleset\'s conditions on the phone');
      t.ok((await ph.run(A.token, 'cond', { name: 'Prone' })).ok, 'Prone on');
      t.eq(mira(t).cond, ['Prone'], 'on the token');
      await t.until(() => (meA().conds || []).includes('Prone'), 3000, 'the chip on the phone');
      t.ok((await ph.run(A.token, 'cond', { name: 'Rage' })).ok, 'Rage on');
      await t.until(() => (meA().conds || []).length === 2, 3000, 'two chips');
      t.ok((await ph.run(A.token, 'cond', { name: 'Prone' })).ok, 'Prone off');
      t.eq(mira(t).cond, ['Rage'], 'off the token');
      t.handle('layer.update', { mapId, id: tMira, cond: ['Poisoned'], noHistory: true }); // (the GM's)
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
  // (Glinn, 14 Dec 2026: "One size bigger") Enlarged set from the phone makes the token one size bigger, as from the GM
  area.quick('Enlarged from the phone: the token one size bigger while it is on, its own size and square again when it is off', async (t) => {
    await only(t, A, 'Mira');
    const m0 = { ...mira(t) }; const s0 = m0.size || 1;
    try {
      await t.until(() => Array.isArray(meA().condList) && meA().condList.includes('Enlarged'), 3000, 'Enlarged among the phone\'s conditions');
      t.ok((await ph.run(A.token, 'cond', { name: 'Enlarged' })).ok, 'Enlarged on');
      t.eq(mira(t).size, { 0.5: 1, 1: 2, 2: 3, 3: 4, 4: 4 }[s0] || s0, 'one size bigger');
      t.ok((await ph.run(A.token, 'cond', { name: 'Enlarged' })).ok, 'Enlarged off');
      t.eq([mira(t).size, mira(t).x, mira(t).y], [s0, m0.x, m0.y], 'its own size and square again');
    } finally {
      t.handle('layer.update', { mapId, id: tMira, cond: [], size: s0, x: m0.x, y: m0.y, noHistory: true });
    }
  });

  // (14 Dec 2026, Glinn: "only the things the player does himself"; the debuffs the GM sets) per game the phone offers
  // exactly its self list as switches; the PC refuses any other name, on and off, whatever the phone sends
  area.quick('Own conditions: per game only what the player does himself; the GM\'s refused from the phone, on and off', async (t) => {
    const FX = require(path.join(__dirname, '..', '..', 'renderer', 'fx-data.js'));
    const SELF = {
      dnd2014: ['Concentrating', 'Dodging', 'Enlarged', 'Flying', 'Heroic', 'Hidden', 'Invisible', 'Prone', 'Rage', 'Shielded'],
      pf2: ['Hidden', 'Prone', 'Rage'], cpred: ['Prone'],
    };
    SELF.dnd2024 = SELF.dnd2014;
    const rules0 = await t.g(`Play.state().settings.rules || null`);
    await only(t, A, 'Mira');
    try {
      for (const id of ['dnd2014', 'dnd2024', 'pf2', 'cpred']) {
        t.eq(FX.condSelf(id), SELF[id], `${id}: the self list, in the game's order`);
        await t.g(`window.ts.settings({ rules: ${JSON.stringify(id)} })`);
        let n = 0;
        await t.until(() => { t.handle('layer.update', { mapId, id: tMira, cond: n++ % 2 ? [] : ['Prone'], noHistory: true }); return JSON.stringify(meA().condList) === JSON.stringify(SELF[id]); }, 4000, `${id}: exactly these switches on the phone`);
      }
      await t.g(`window.ts.settings({ rules: 'dnd2014' })`);
      t.handle('layer.update', { mapId, id: tMira, cond: ['Poisoned', 'Rage'], noHistory: true });
      await t.until(() => JSON.stringify(meA().conds) === '["Poisoned","Rage"]', 3000, 'the GM\'s Poisoned, her Rage');
      for (const [name, on] of [['Poisoned', false], ['Poisoned', true], ['Paralyzed', true], ['Blessed', true]]) {
        const r = await ph.run(A.token, 'cond', { name, on });
        t.ok(!r.ok, `${name} ${on ? 'on' : 'off'} from the phone: refused`, r);
      }
      t.ok(!(await ph.run(A.token, 'cond', { name: 'Poisoned' })).ok, 'a toggle without on: refused');
      t.eq(mira(t).cond, ['Poisoned', 'Rage'], 'the token as it was');
      t.ok((await ph.run(A.token, 'cond', { name: 'Rage', on: false })).ok, 'her own Rage off still works');
      t.eq(mira(t).cond, ['Poisoned'], 'the GM\'s Poisoned stays');
    } finally {
      await t.g(`window.ts.settings({ rules: ${JSON.stringify(rules0 || 'dnd2014')} })`);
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
    const foesWas = t.settings.initFoes;
    try {
      if (t.settings.players) delete t.settings.players.seats; // (YV7: a seat kept with Mira by an earlier check would skip the set-up)
      await w.loadURL(`http://127.0.0.1:${ph.port}/#t=${Z.token}`);
      await t.until(() => js(`[...document.querySelectorAll('.pick-card')].some((b) => b.textContent.includes('Mira'))`), 8000, 'Who are you? with Mira');
      await js(`[...document.querySelectorAll('.pick-card')].find((b) => b.textContent.includes('Mira')).click()`);
      await t.until(() => js(`!!document.querySelector('.ctl.calib')`), 5000, 'the seat set-up');
      await js(`[...document.querySelectorAll('.ctl.calib .pbtn')].pop().click()`); // (Skip: the TV away from her)
      await t.until(() => js(`!!document.querySelector('.ctl.drive .dr-sq')`), 5000, 'the controller');
      // outside a fight: Aim and Ping, no End turn, no Cursor
      t.eq((await corners()).map((c) => c.k).sort(), ['aim', 'ping'], 'outside a fight: Aim and Ping');
      t.settings.initFoes = 'enemy'; // (YI11: Enemy names hidden until revealed; with them shown the strip names the Ogre, as the TV does)
      t.handle('init.start', { mapId, list: [{ name: 'Mira', init: 18, pc: true }, { name: 'Ogre', init: 9 }] });
      await t.until(async () => (await corners()).length === 4, 4000, 'four corners on her turn');
      // (audit YM1) the turn order under her name: her face first, the unknown Ogre as ??
      const ord = await t.until(async () => { const o = await js(`[...document.querySelectorAll('.ctl-names .ctl-order .ord')].map((e) => [e.classList.contains('cur'), e.textContent.trim()])`); return o.length >= 2 && o; }, 4000, 'the turn order strip under the name');
      t.eq([ord[0][0], ord[1][1]], [true, '??'], 'now first, the Ogre not met as ??');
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
      // (14 Dec 2026) what the GM put on her: plain chips above the switches, with their value; no switch, no button
      t.handle('layer.update', { mapId, id: tMira, cond: ['Prone', 'Poisoned', 'Exhausted 2'], noHistory: true });
      const gm = await t.until(() => js(`(() => { const r = document.querySelector('.dr-panel .cgm'); return r && [...r.children].map((c) => [c.tagName, c.textContent, c.tabIndex, !!c.closest('button')]); })()`), 3000, 'the GM\'s chips in the panel');
      t.eq(gm, [['SPAN', 'Poisoned', -1, false], ['SPAN', 'Exhausted 2', -1, false]], 'the GM\'s two, plain, with the value; not buttons, not focusable');
      t.eq(await js(`[...document.querySelectorAll('.dr-panel .ctog')].map((b) => b.dataset.c).filter((c) => ['Poisoned', 'Exhausted'].includes(c))`), [], 'no switch for them');
      t.ok(await js(`(() => { const a = document.querySelector('.dr-panel .cgm'); const b = document.querySelector('.dr-panel .ctoggles'); return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); })()`), 'the chips above the switches');
      t.handle('layer.update', { mapId, id: tMira, cond: ['Prone'], noHistory: true });
      await t.until(() => js(`!document.querySelector('.dr-panel .cgm')`), 3000, 'nothing of the GM\'s: no row');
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
      await t.until(() => js(`document.querySelector('.dr-tab').getBoundingClientRect().right >= innerWidth - 1`), 3000, 'the tabs on the right edge');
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
      if (foesWas === undefined) delete t.settings.initFoes; else t.settings.initFoes = foesWas;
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
      if (t.settings.players) delete t.settings.players.seats; // (YV7: a fresh seat set-up)
      await w.loadURL(`http://127.0.0.1:${ph.port}/#t=${Q.token}`);
      await t.until(() => js(`[...document.querySelectorAll('.pick-card')].some((b) => b.textContent.includes('Mira'))`), 8000, 'Who are you? with Mira');
      // VE12: the cards stay the same cards while states come in
      await js(`window.__card = document.querySelector('.pick-card'); 0`);
      await t.g(`window.ts.players('set', { pings: false })`); await t.g(`window.ts.players('set', { pings: true })`);
      await t.sleep(1300);
      t.eq(await js(`window.__card === document.querySelector('.pick-card')`), true, 'Who are you? is not built anew with every state');
      t.eq(await js(`(() => { const b = [...document.querySelectorAll('.pick-card')].find((x) => x.textContent.includes('Mira')); b.click(); return b.classList.contains('chosen'); })()`), true, 'YM27: the tapped card rings at once');
      await t.until(() => js(`!!document.querySelector('.ctl.calib')`), 5000, 'the seat set-up');
      t.eq(await js(`[...document.querySelectorAll('.ctl.calib .pbtn')].pop().textContent`), 'Skip', 'no seat yet: Skip');
      // (audit YM15) the picked face with "Not you?"; Back goes back to Who are you? and the TV's edge goes dark
      t.eq(await js(`(() => { const w = document.querySelector('.calib-who'); return w ? [w.querySelector('b').textContent, w.querySelector('.notyou').textContent] : null; })()`), ['Mira', 'Not you?'], 'the seat screen shows who was picked');
      await t.until(() => t.state.calib, 3000, 'the TV\'s edge glowing');
      await js(`history.back(); 0`);
      await t.until(() => js(`!!document.querySelector('.ctl.pick') && !document.querySelector('.ctl.calib')`), 5000, 'Back: Who are you? again');
      await t.until(() => !t.state.calib, 3000, 'the TV\'s edge dark after Back');
      await js(`[...document.querySelectorAll('.pick-card')].find((b) => b.textContent.includes('Mira')).click()`);
      await t.until(() => js(`!!document.querySelector('.ctl.calib')`), 5000, 'the seat set-up again');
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
      t.eq((t.settings.players.seats || {}).Mira, 90, 'the PC keeps the seat with Mira, for a new phone (YV7)');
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
      // (YV18) one more Back on the controller: a word, and the page stays
      await js(`history.back(); 0`);
      await t.until(() => js(`(() => { const x = document.querySelector('.toast'); return !!x && !x.hidden && x.textContent.includes('Back again to leave'); })()`), 3000, 'Back again to leave');
      t.ok(await js(`location.hash.startsWith('#t=') && !!document.querySelector('.ctl.drive')`), 'Back on the controller: still there');
      await t.sleep(2200); // (the guard step is back)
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
      const lost = await js(`({ chip: getComputedStyle(document.querySelector('.conn-chip')).visibility === 'visible' ? 'on' : 'none', text: document.querySelector('.conn-chip').textContent, stick: getComputedStyle(document.querySelector('.stick')).pointerEvents })`);
      t.eq([lost.chip !== 'none', lost.text, lost.stick], [true, 'Reconnecting …', 'none'], 'Reconnecting … shows, the stick takes no touch');
      await t.g(`window.ts.remote('set', { on: true })`);
      await t.until(() => t.g(`Play.state().remote && Play.state().remote.port`), 8000, 'the phones\' server again');
      t.eq(await t.g(`Play.state().remote.port`), port, 'on the same port');
      await t.until(() => js(`document.body.dataset.conn === 'on'`), 15000, 'connected again by itself');
      await t.until(() => js(`getComputedStyle(document.querySelector('.conn-chip')).visibility === 'hidden'`), 2000, 'the chip is gone (it fades out, YV8.7)');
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
  area.deep('YM16, YM18, YM19, YM20, YM25, YM26: the real phone page: Same seat after 6 h; Moving Wolf; a handout leaves with a motion and closes with a swipe down; A+ on a text; Undo of Forget brings the phone back', async (t) => {
    const { BrowserWindow } = require('electron');
    await ph.run(A.token, 'unpick', {}); await ph.run(B.token, 'unpick', {});
    const Y = await ph.pair(t.settings.remote.playerKey, 'st-p', 'Phone P'); // (Phone P again: no more than 8 new devices from one address in 10 minutes)
    const w = new BrowserWindow({ show: false, width: 390, height: 780, webPreferences: { partition: 'phone-test-ym' } });
    const errs = [];
    w.webContents.on('console-message', (e, lvl, msg) => { const level = typeof e.level === 'string' ? e.level : lvl; if (level === 'error' || level === 3) errs.push(e.message || msg); });
    const js = (code) => w.webContents.executeJavaScript(code);
    const md = path.join(t.dir, 'Phones note (test).md');
    let txt = null; let wolf = null;
    const toDrive = async () => {
      await t.until(() => js(`!!document.querySelector('.ctl.calib, .ctl.drive')`), 6000, 'the seat set-up or the controller');
      if (await js(`!!document.querySelector('.ctl.calib')`)) await js(`[...document.querySelectorAll('.ctl.calib .pbtn')].pop().click()`);
      await t.until(() => js(`!!document.querySelector('.ctl.drive')`), 5000, 'the controller');
    };
    try {
      await w.loadURL(`http://127.0.0.1:${ph.port}/#t=${Y.token}`);
      await t.until(() => js(`[...document.querySelectorAll('.pick-card')].some((b) => b.textContent.includes('Mira'))`), 8000, 'Who are you? with Mira');
      await js(`[...document.querySelectorAll('.pick-card')].find((b) => b.textContent.includes('Mira')).click()`);
      await toDrive();
      // YM26: the seat was set 7 h ago: the seat screen once, "Same seat" keeps it
      const seat = await js(`localStorage.getItem('ts.remote.seat')`);
      await js(`localStorage.setItem('ts.remote.seatAt', String(Date.now() - 7 * 3600e3)); location.reload(); 0`);
      await t.until(() => js(`!!document.querySelector('.ctl.calib .same-seat')`), 8000, 'Same seat on a new evening');
      await js(`document.querySelector('.ctl.calib .same-seat').click()`);
      await t.until(() => js(`!!document.querySelector('.ctl.drive')`), 5000, 'the controller after Same seat');
      t.eq(await js(`[localStorage.getItem('ts.remote.seat'), Date.now() - Number(localStorage.getItem('ts.remote.seatAt')) < 60000]`), [seat, true], 'Same seat keeps the seat and stamps it anew');
      // YM16: a token handed to the phone is named under the character
      wolf = t.handle('layer.add', { mapId, path: t.pic('tokens', /Ogre/i), role: 'token', x: cx - 4 * s, y: cy + 4 * s, size: 1 }).selected;
      await t.g(`window.ts.players('hand', { id: ${JSON.stringify(devOf(t, Y).id)}, tokenId: ${JSON.stringify(wolf)} })`);
      const mv = await t.until(() => js(`(() => { const e = document.querySelector('.ctl-handed'); return e && e.textContent; })()`), 4000, 'Moving … under the name');
      t.ok(/^Moving \S/.test(mv), 'the phone says which token it moves', mv);
      t.eq(devOf(t, Y).handed && devOf(t, Y).handed.id, wolf, 'YM30: the handed token is kept on the phone\'s record (it stays handed after a restart)');
      await t.g(`window.ts.players('hand', { id: ${JSON.stringify(devOf(t, Y).id)}, tokenId: null })`);
      await t.until(() => js(`!document.querySelector('.ctl-handed')`), 4000, 'its own token again: the line goes');
      // YM18, YM25: a picture handout leaves with a short motion; at zoom 1 a pull down closes it
      t.handle('handout.bag', { path: HO });
      const openPic = async () => {
        await js(`document.querySelector('.dr-tab[data-k="bag"]').click(); 0`);
        await t.until(() => js(`!!document.querySelector('.dr-panel .ho-tile')`), 3000, 'the bag panel');
        await js(`document.querySelector('.dr-panel .ho-tile').click(); 0`);
        await t.until(() => js(`(() => { const i = document.querySelector('.ho-view:not(.closing) img'); return !!i && i.complete && i.naturalWidth > 0; })()`), 5000, 'the handout big');
      };
      await openPic();
      await js(`document.querySelector('.ho-view .ho-x').click(); 0`);
      t.eq(await js(`(() => { const v = document.querySelector('.ho-view'); return v ? v.classList.contains('closing') : 'gone at once'; })()`), true, 'closed, it stays a moment and fades (YM18)');
      await t.until(() => js(`!document.querySelector('.ho-view')`), 1500, 'and then it is gone');
      await openPic();
      const pull = (type, y) => js(`(() => { const st = document.querySelector('.ho-view:not(.closing) .ho-stage'); const r = st.getBoundingClientRect(); st.dispatchEvent(new PointerEvent(${JSON.stringify(type)}, { pointerId: 3, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 + ${y}, bubbles: true, pointerType: 'touch', isPrimary: true })); return 0; })()`);
      await pull('pointerdown', 0); await pull('pointermove', 30); await pull('pointermove', 60); await pull('pointerup', 60);
      await t.sleep(300);
      t.ok(await js(`!!document.querySelector('.ho-view:not(.closing)')`), 'a short pull springs back: the handout stays');
      await pull('pointerdown', 0); for (const y of [40, 80, 120, 150]) await pull('pointermove', y); await pull('pointerup', 150);
      await t.until(() => js(`!document.querySelector('.ho-view')`), 2000, 'a pull of 150 px down closes it (YM25)');
      t.handle('handout.unbag', { path: HO });
      // YM19: A+ on a text handout makes the letters bigger, kept on the phone
      fs.writeFileSync(md, '# A letter\n\nDear Mira, the road north is closed.');
      const r = await t.g(`window.ts.library('import', ${JSON.stringify({ files: [md], cat: 'handouts' })})`);
      txt = ((r && r.items) || []).find((x) => x.kind === 'text');
      t.ok(txt, 'the text in the library', r);
      t.handle('handout.bag', { path: txt.path });
      await js(`document.querySelector('.dr-tab[data-k="bag"]').click(); 0`);
      await t.until(() => js(`!!document.querySelector('.dr-panel .ho-tile-text')`), 3000, 'the bag panel with the text');
      await js(`document.querySelector('.dr-panel .ho-tile-text').click(); 0`);
      await t.until(() => js(`!!document.querySelector('.ho-textview:not(.closing) .ho-doc')`), 4000, 'the text on the phone');
      const fs0 = await js(`parseFloat(getComputedStyle(document.querySelector('.ho-textview .ho-doc')).fontSize)`);
      await js(`[...document.querySelectorAll('.ho-textview .ho-size')].pop().click(); 0`);
      const fs1 = await js(`parseFloat(getComputedStyle(document.querySelector('.ho-textview .ho-doc')).fontSize)`);
      t.ok(fs1 > fs0, 'A+ makes the letters bigger', [fs0, fs1]);
      t.eq(await js(`localStorage.getItem('ts.remote.textsize')`), String(fs1), 'and the phone keeps the size');
      await js(`document.querySelector('.ho-textview .ho-x').click(); 0`);
      t.handle('handout.unbag', { path: txt.path });
      // YM20: the GM forgets the phone and takes it back with Undo: the phone comes back on Mira by itself
      const f = await t.g(`window.ts.remote('forget', { id: ${JSON.stringify(devOf(t, Y).id)} })`);
      t.ok(f && f.ok && f.back, 'forgotten', f);
      await t.until(() => js(`/disconnected/i.test(document.body.textContent)`), 8000, 'the phone says it was disconnected');
      t.ok(await js(`!!localStorage.getItem('ts.remote.token')`), 'it keeps its pass for a while');
      await t.g(`window.ts.remote('unforget', { id: ${JSON.stringify(f.back)} })`);
      await t.until(() => js(`!!document.querySelector('.ctl.drive') && document.querySelector('.ctl-names b').textContent.startsWith('Mira')`), 12000, 'back on Mira without a new scan');
      t.eq(errs.filter((x) => !/Failed to load resource|ERR_CONNECTION|ERR_EMPTY|net::|401/.test(x)), [], 'errors in the phone app');
    } finally {
      w.destroy();
      if (wolf) t.handle('layer.remove', { mapId, id: wolf });
      t.handle('handout.unbag', { path: HO });
      if (txt) t.handle('handout.unbag', { path: txt.path });
      try { fs.unlinkSync(md); } catch { /* */ }
      await ph.run(Y.token, 'unpick', {}).catch(() => {});
    }
  });

  // 16-13, 16-14, 16-15 (Glinn, 25 Dec 2026)
  area.deep('the real phone page: a text corrected while it is open changes in place and is not New; what was seen stays seen after another character; an old join code on a paired phone goes on', async (t) => {
    const { BrowserWindow } = require('electron');
    await ph.run(A.token, 'unpick', {}); await ph.run(B.token, 'unpick', {});
    const Y = await ph.pair(t.settings.remote.playerKey, 'st-p', 'Phone P'); // (Phone P again: no more than 8 new devices from one address in 10 minutes)
    const w = new BrowserWindow({ show: false, width: 390, height: 780, webPreferences: { partition: 'phone-test-seen' } });
    const js = (code) => w.webContents.executeJavaScript(code);
    const src = path.join(t.dir, 'Zq9 note (test).md'); fs.writeFileSync(src, '# A letter\n\nThe raod is closed.');
    const r = await t.g(`window.ts.library('import', ${JSON.stringify({ files: [src], cat: 'handouts' })})`);
    const it = ((r && r.items) || []).find((x) => x.kind === 'text');
    const key0 = t.settings.remote.playerKey;
    const isNew = () => js(`document.querySelector('.pl-ho').classList.contains('new')`);
    const inBag = (n) => t.until(() => js(`document.querySelector('.pl-ho').hidden === ${!n}`), 5000, n ? 'the letter on the phone' : 'no letter on the phone');
    try {
      t.ok(it, 'the text in the library', r);
      await w.loadURL(`http://127.0.0.1:${ph.port}/#t=${Y.token}`);
      await t.until(() => js(`!!document.querySelector('.pl-ho')`), 8000, 'the player view on the phone');
      await ph.run(Y.token, 'pick', { name: 'Mira' });
      t.handle('handout.bag', { path: it.path, to: 'Mira' });
      await inBag(1); t.eq(await isNew(), true, 'a new letter is New');
      await js(`document.querySelector('.pl-ho').click(); 0`);
      await t.until(() => js(`!!document.querySelector('.ho-list .ho-tile-text')`), 4000, 'the bag as a list');
      await js(`document.querySelector('.ho-list .ho-tile-text').click(); 0`);
      const text = () => js(`(() => { const d = document.querySelector('.ho-textview:not(.closing) .ho-doc'); return d ? d.textContent : ''; })()`);
      await t.until(async () => /raod/.test(await text()), 5000, 'the letter open');
      await js(`window.__open = document.querySelector('.ho-textview'); 0`);
      fs.writeFileSync(it.path, '# A letter\n\nThe road is closed.');
      await t.until(async () => /The road/.test(await text()), 6000, 'the corrected words');
      t.eq([await js(`document.querySelector('.ho-textview:not(.closing)') === window.__open`), await isNew()], [true, false], 'in the same letter, still open; not New');
      await js(`document.querySelectorAll('.ho-view, .ho-list').forEach((v) => v._close()); 0`);
      await ph.run(Y.token, 'unpick', {}); await inBag(0);
      await ph.run(Y.token, 'pick', { name: 'Thorin' }); await t.sleep(300);
      await ph.run(Y.token, 'unpick', {}); await ph.run(Y.token, 'pick', { name: 'Mira' }); await inBag(1);
      t.eq(await isNew(), false, 'Mira again: her letter is not New');
      t.handle('handout.unbag', { path: it.path }); await inBag(0);
      t.handle('handout.bag', { path: it.path, to: 'Mira' }); await inBag(1);
      t.eq(await isNew(), true, 'taken back and given again: New');
      await t.g(`window.ts.remote('newKey', { role: 'player' })`);
      await js(`location.hash = '#k=${key0}'; 0`);
      await t.until(() => js(`location.hash === '#t=${Y.token}' && !!document.querySelector('.players.with-ctl')`).catch(() => false), 9000, 'the old code: the phone goes on with its own pass');
      await js(`localStorage.clear(); location.hash = '#k=${key0}'; 0`);
      await t.until(() => js(`/This code is old/.test(document.body.textContent)`).catch(() => false), 9000, 'without a pass the old code is refused');
    } finally {
      w.destroy(); t.settings.remote.playerKey = key0;
      if (it) t.handle('handout.unbag', { path: it.path });
      await ph.run(Y.token, 'unpick', {}).catch(() => {});
    }
  });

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

  // (audit night, 13 Dec 2026) YM1, YM2, YM3: every phone sees the fight; one that may not move draws nothing on the TV
  area.quick('YM1, YM2, YM3: the fight on every phone (also paused and with moving off); no aim on the TV when it is not her turn', async (t) => {
    await only(t, A, 'Mira');
    const aims = (w) => t[w](`document.querySelectorAll('.sv-aim-cell').length`);
    t.handle('init.start', { mapId, list: [{ name: 'Thorin', init: 20, pc: true }, { name: 'Mira', init: 18, pc: true }, { name: 'Ogre', init: 9 }] });
    try {
      t.handle('init.update', { show: true });
      await t.until(() => FA().who === 'Thorin', 4000, 'Thorin\'s turn on Mira\'s phone');
      t.ok(meA().can === false && FA().next === true, 'she may not move, and she is next', meA());
      t.ok(((sa.last.fight || {}).cards || []).length >= 3, 'now, next and after reach the phone', sa.last.fight);
      await t.sleep(250);
      await ph.run(A.token, 'aim', { dir: 's', n: Date.now() });
      await t.sleep(400);
      t.eq([await aims('g'), await aims('t')], [0, 0], 'aims on the GM map and the TV on Thorin\'s turn');
      t.handle('init.next', {});
      await t.until(() => FA().mine, 3000, 'her turn');
      await t.g(`window.ts.players('set', { pace: 'paused' })`);
      await t.until(() => meA().can === false && meA().why === 'paused', 3000, 'paused');
      t.ok(FA().mine && FA().speed === 30, 'paused: the phone still has her turn', FA());
      await t.g(`window.ts.players('set', { on: false })`);
      await t.until(() => sa.last.ctl.on === false, 3000, 'moving by phone off');
      t.ok(FA().mine, 'moving off: the phone still has her turn', FA());
    } finally {
      await t.g(`window.ts.players('set', { on: true, pace: 'free' })`);
      t.handle('init.end', {});
    }
  });

  // (audit night) YV13: a dark table pauses the phones; lifted, moving works again
  area.quick('YV13: Blackout pauses the phones, saying the table is dark', async (t) => {
    await only(t, A, 'Mira');
    await t.until(() => meA().can === true, 3000, 'she may move');
    t.handle('table.blackout', { on: true });
    try {
      await t.until(() => meA().can === false && meA().why === 'paused', 3000, 'paused by the blackout');
      t.eq(meA().error, 'The table is dark', 'the phone\'s words');
      const r = await ph.run(A.token, 'move', { dir: 's' });
      t.ok(!r.ok, 'a push does nothing', r);
    } finally { t.handle('table.blackout', { on: false }); }
    await t.until(() => meA().can === true, 3000, 'moving again after the blackout');
  });

  // (audit night) YV15: the GM's phone knows what is on the table
  area.quick('YV15: the GM phone\'s table line says Blackout, then the map\'s name', async (t) => {
    const sd = ph.stream(D.token);
    try {
      await t.until(() => sd.last && sd.last.table, 4000, 'the table line in the DM phone\'s state');
      t.handle('table.blackout', { on: true });
      await t.until(() => sd.last.table.text === 'Blackout', 3000, 'Blackout on the GM phone');
      t.handle('table.blackout', { on: false });
      const name = t.store.map(t.state.liveMapId) && t.store.map(t.state.liveMapId).name;
      await t.until(() => sd.last.table.text === name, 3000, 'the map\'s name again');
      t.ok(!('table' in sa.last), 'a player\'s phone does not get it');
    } finally { if (t.state.blackout) t.handle('table.blackout', { on: false }); sd.close(); }
  });

  // (audit night) YV16: a word for the GM reaches the GM's phone, never a player's
  area.quick('YV16: the GM screen\'s toast reaches the GM phone', async (t) => {
    const sd = ph.stream(D.token);
    try {
      await t.until(() => sd.last, 4000, 'the DM phone\'s state');
      t.handle('table.blackout', { on: true });
      t.handle('break.start', { minutes: 5 }); // (lifts the blackout: "Blackout lifted")
      await t.until(() => (sd.last.toasts || []).some((x) => x.text === 'Blackout lifted'), 3000, 'the toast on the GM phone');
      t.ok(!JSON.stringify(sa.last).includes('Blackout lifted'), 'not on a player\'s phone');
    } finally { t.handle('break.end', {}); if (t.state.blackout) t.handle('table.blackout', { on: false }); sd.close(); }
  });

  area.quick('YM5: on a zoomed TV the aim square is as big as the token', async (t) => {
    await only(t, A, 'Mira');
    const v0 = { ...t.store.map(mapId).view };
    t.handle('view.update', { mapId, x: v0.x, y: v0.y, zoom: (v0.zoom || 1) * 2 }); t.handle('table.send', { id: mapId });
    try {
      await t.sleep(600);
      await ph.run(A.token, 'aim', { dir: 's', n: Date.now() });
      const w = await t.until(() => t.t(`(() => { const a = document.querySelector('.sv-aim-cell'); const k = document.querySelector('.sv-token[data-id="${tMira}"]'); return a && k ? [a.getBoundingClientRect().width, k.getBoundingClientRect().width] : null; })()`), 3000, 'the aim on the TV');
      t.ok(Math.abs(w[0] - w[1]) <= w[1] * 0.15, 'the aim square and the token as wide', w);
      await ph.run(A.token, 'aim', { dir: null, n: Date.now() + 5 });
    } finally { t.handle('view.update', { mapId, ...v0 }); t.handle('table.send', { id: mapId }); }
  });

  area.quick('YM6: a hidden token\'s aim shows on the GM screen only; the phone knows it is hidden', async (t) => {
    await only(t, A, 'Mira');
    t.handle('layer.update', { mapId, id: tMira, hidden: true, noHistory: true });
    try {
      await t.until(() => meA().token && meA().token.hidden, 3000, 'hidden on the phone');
      await t.sleep(300);
      await ph.run(A.token, 'aim', { dir: 's', n: Date.now() });
      await t.until(async () => (await t.g(`document.querySelectorAll('#viewport .sv-aim-cell').length`)) === 1, 3000, 'the aim on the GM map');
      t.eq(await t.t(`document.querySelectorAll('.sv-aim-cell').length`), 0, 'aims on the TV');
      await ph.run(A.token, 'aim', { dir: null, n: Date.now() + 5 });
    } finally {
      t.handle('layer.update', { mapId, id: tMira, hidden: false, noHistory: true });
    }
  });

  area.quick('YM7: the join card lists the party, lights who picked, and leaves 3 s after the last one', async (t) => {
    await ph.run(A.token, 'unpick', {}); await ph.run(B.token, 'unpick', {});
    await t.g(`window.ts.players('join', { on: true })`);
    try {
      const J = await t.until(() => t.state.join && t.state.join.party, 6000, 'the join card with the party');
      t.eq(J.map((p) => p.held), J.map(() => false), 'nobody lit yet', J);
      t.ok(J.length === 2, 'the two of the party', J.map((p) => p.name));
      await ph.run(A.token, 'pick', { name: J[0].name });
      await t.until(() => t.state.join && t.state.join.party[0].held, 3000, `${J[0].name} lit`);
      await t.until(async () => (await t.t(`document.querySelectorAll('.tv-join .jn-pc.held').length`)) >= 1, 3000, 'a lit face on the TV');
      t.ok(t.state.join, 'the card stays while one is missing');
      await ph.run(B.token, 'pick', { name: J[1].name });
      await t.until(() => !t.state.join, 4500, 'the card gone 3 s after the last one');
    } finally { if (t.state.join) await t.g(`window.ts.players('join', { on: false })`); }
  });

  area.quick('YM10: a token handed to the phone with its own entry moves on its own turn; on her turn she moves Mira', async (t) => {
    await only(t, A, 'Mira');
    const wolf = t.handle('layer.add', { mapId, path: t.pic('tokens', /Ogre/i), role: 'token', x: cx - 4 * s, y: cy + 4 * s, size: 1 }).selected;
    const dA = devOf(t, A);
    await t.g(`window.ts.players('hand', { id: ${JSON.stringify(dA.id)}, tokenId: ${JSON.stringify(wolf)} })`);
    t.handle('init.start', { mapId, list: [{ name: 'Wolf', init: 20, tokens: [wolf] }, { name: 'Mira', init: 18, pc: true }, { name: 'Ogre', init: 9 }] });
    try {
      await t.until(() => meA().token && meA().token.id === wolf && meA().can === true && FA().mine, 4000, 'the wolf\'s turn: the phone may move it');
      t.eq(meA().token.handed != null, true, 'the phone knows it holds another token');
      t.ok((await ph.run(A.token, 'move', { dir: 'e' })).ok, 'a ghost step for the wolf');
      await t.until(() => FA().total === 5, 3000, 'the wolf\'s own count');
      t.handle('init.next', {});
      await t.until(() => meA().token && meA().token.id === tMira && FA().mine && FA().total === 0, 3000, 'Mira\'s turn: the phone moves Mira, her own count');
      t.handle('init.next', {});
      await t.until(() => meA().can === false && meA().why === 'turn', 3000, 'the Ogre\'s turn: nothing moves');
    } finally {
      t.handle('init.end', {});
      await t.g(`window.ts.players('hand', { id: ${JSON.stringify(dA.id)}, tokenId: null })`);
      t.handle('layer.remove', { mapId, id: wolf });
    }
  });

  // audit 12 Dec 2026 (YP2): a world map on the table: the pad says so and moves nothing
  area.quick('YP2: while a world map is on the table the phone says so and moves nothing; taken off, it moves again', async (t) => {
    const me = () => (sa.last && sa.last.ctl && sa.last.ctl.me) || {};
    if (me().name !== 'Mira') { const pk = await ph.run(A.token, 'pick', { name: 'Mira' }); t.ok(pk.ok, 'Mira picked', pk); }
    await t.until(() => me().name === 'Mira' && me().token, 4000, 'the phone to be Mira with her token');
    const pic = t.lib('maps').find((x) => x.kind === 'image');
    const w = t.handle('atlas.add', { path: pic.path, name: 'The world (phones test)', open: false }).id;
    const x0 = (t.store.map(mapId).layers.find((l) => l.id === tMira) || {}).x;
    try {
      t.handle('atlas.show', { id: w });
      await t.until(() => me().why === 'world', 4000, 'the phone told the world map is on the table');
      const r = await ph.run(A.token, 'move', { dir: 'e' });
      t.ok(!r.ok && r.why === 'world', 'a step is turned away', r);
      t.eq((t.store.map(mapId).layers.find((l) => l.id === tMira) || {}).x, x0, 'the token stayed where it was');
    } finally { t.handle('atlas.hide', {}); t.handle('atlas.remove', { id: w }); }
    await t.until(() => me().name === 'Mira' && me().why !== 'world', 4000, 'off the table: the phone may move again');
  });

  area.quick('YM23: the Player phones panel shows every party character: lit with a phone, dim without', async (t) => {
    await only(t, A, 'Mira'); await fresh(t);
    await t.g(`Play.TB.openPanel('players')`);
    try {
      const f = await t.until(() => t.g(`(() => { const e = document.querySelector('.fp[data-id="players"] .pp-tiles'); return e && [...e.querySelectorAll('.pp-t')].map((b) => [b.querySelector('.om-main').getAttribute('aria-label'), !b.classList.contains('dim'), !!b.querySelector('.pp-dot.on')]).filter((x, i, a) => a.length && a[0][1]); })()`).then((x) => (x && x.length ? x : null)), 4000, 'the party tiles in Player phones, Mira lit');
      const mine = f.filter((x) => !/^Phone [CPQ]$/.test(x[0])); // (the deep checks' own phones stay paired: tiles of their own too)
      t.eq(mine, [['Mira', true, true], ['Thorin', false, false], ['Phone B', true, true]], 'Mira lit with a green dot (on a phone), Thorin dim; Phone B, with no character, a tile of its own');
      // (audit PHONE-4) a tile opens its card beside the panel: what the phone can be given; its X closes it
      await t.g(`document.querySelector('.fp[data-id="players"] .pp-t .om-main').click()`);
      const c = await t.until(() => t.g(`(() => { const s = document.querySelector('.pp-side'); if (!s || s.hidden) return null; const p = document.querySelector('.fp[data-id="players"]').getBoundingClientRect(); const r = s.getBoundingClientRect(); return { who: s.querySelector('.os-fly-head b').textContent, btns: [...s.querySelectorAll('.pp-side-btns .btn')].map((b) => b.textContent), beside: r.right <= p.left + 1 || r.left >= p.right - 1 }; })()`), 4000, 'Mira\'s card');
      t.ok(c.who === 'Mira' && c.btns.some((x) => /Hand a token|Moves /.test(x)) && c.btns.includes('Forget the phone') && c.beside, 'Mira\'s card beside the panel, with her phone\'s actions', c);
      await t.g(`document.querySelector('.pp-side .os-fly-head .icon-btn').click()`);
      await t.until(() => t.g(`(() => { const s = document.querySelector('.pp-side'); return !s || s.hidden; })()`), 3000, 'the card to close');
    } finally { await t.g(`Play.Floats.hide('players')`); }
  });

  // YU7: the Players drawer shows each player's token and a lit dot for a connected phone; the phones' switch at its foot
  area.quick('YU7: the Players drawer shows the tokens, a lit dot for the connected phone and Phones: on', async (t) => {
    await only(t, A, 'Mira');
    t.handle('campaign.page');
    try {
      await t.until(() => t.g(`document.body.dataset.screen === 'campaign'`), 4000, 'the home screen');
      await t.clickSel('.hm-item[data-id="players"]');
      await t.until(() => t.count('.hm-dr .hm-pl-row'), 3000, 'the rows');
      const v = await t.until(() => t.g(`(() => { const r = (n) => document.querySelector('.hm-dr .hm-pl-row[data-name="' + n + '"] .hm-pl-tok'); const m = r('Mira'), th = r('Thorin');
        return m && th && m.classList.contains('ph-on') ? { mImg: !!m.querySelector('img'), tImg: !!th.querySelector('img'), tOn: th.classList.contains('ph-on'), foot: (document.querySelector('.hm-dr .hm-pl-foot') || {}).textContent || '' } : null; })()`), 4000, 'Mira\'s phone dot lit');
      t.ok(v.mImg && v.tImg, 'both tokens shown', v);
      t.ok(!v.tOn, 'Thorin has no connected phone', v);
      t.ok(/Phones: on/.test(v.foot), 'the foot says the phones are on', v);
      await t.key('Escape');
    } finally {
      t.handle('campaign.play'); t.handle('edit.open', { id: mapId });
      await t.until(() => t.g(`document.body.dataset.screen !== 'campaign'`), 5000, 'back to the map');
    }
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
