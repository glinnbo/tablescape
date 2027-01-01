// The Toolbox's panels: each one opens as its own small window, with content, and closes again
'use strict';

const PANELS = [['init', 'Initiative'], ['chars', 'Character cards'], ['timer', 'Countdown'], ['dice', 'Dice'], ['moments', 'Screen effects'], ['snaps', 'Snapshots'], ['triggers', 'Triggers'], ['sound', 'Soundboard'],
  ['spotify', 'Spotify'], ['handouts', 'Handouts'], ['atlas', 'Cartographer'], ['notes', 'Session log'], ['break', 'Break'], ['lights', 'Room lights'], ['players', 'Player phones'], ['remote', 'Gamemaster remote']];

module.exports = (area) => {
  area.title('Toolbox panels');
  area.before(async (K) => { await K.openDemo(); await K.send(); });

  area.quick('the Toolbox lists every panel and map tool', async (t) => {
    t.gm().webContents.focus();
    await t.key('Q');
    await t.until(() => t.popTitle(), 3000, 'the Toolbox');
    const tiles = await t.g(`[...document.querySelectorAll('#pop .tb-tile')].map((x) => x.textContent.trim())`);
    const known = await t.g(`Play.TB.PANELS.map((p) => p.id)`);
    t.eq([...known].sort(), [...PANELS.map((p) => p[0]), 'mapnotes'].sort(), 'the panels the app knows (a new one needs a check here)');
    t.ok(tiles.length >= known.length - 1 + 8, 'a tile for every panel and map tool', tiles.length); // (Third Builder (third-marks-tool): 8 map tools; Map notes have no tile, they are in Marks)
  });

  for (const [id, label] of PANELS) {
    area.quick(`${label} opens from the Toolbox and closes again`, async (t) => {
      await t.g(`document.querySelector('.rail-btn[data-id="toolbox"]').click()`);
      await t.until(() => t.popTitle(), 3000, 'the Toolbox');
      const short = await t.g(`(() => { const p = Play.TB.PANELS.find((x) => x.id === ${JSON.stringify(id)}); return p ? [p.label, p.short || p.label] : null; })()`);
      t.ok(short, `the app knows the panel ${id}`);
      t.eq(short[0], label, 'the name of the panel');
      const ok = await t.g(`(() => { const want = ${JSON.stringify(short)}; const b = [...document.querySelectorAll('#pop .tb-tile')].find((x) => want.some((w) => x.textContent.trim() === w || x.textContent.trim().startsWith(w))); if (!b) return false; b.click(); return true; })()`);
      t.ok(ok, `the Toolbox has a ${label} tile`);
      const p = await t.until(async () => (await t.panels()).find((x) => x.id === id), 4000, `the ${label} panel`);
      t.ok(p.title && p.title.length > 1, 'the panel has a title', p);
      await t.sleep(400);
      const chars = await t.g(`document.querySelector('.fp[data-id="${id}"]').textContent.length`);
      t.ok(chars > p.title.length + 8, 'the panel has content', chars);
      const box = await t.rect(`.fp[data-id="${id}"]`);
      t.ok(box.w > 150 && box.h > 60 && box.x >= 0 && box.y >= 0 && box.x + box.w <= (await t.g('innerWidth')) + 1, 'the panel lies inside the window', box);
      const pv = await t.rect('#table-ctl');
      t.ok(!(box.x < pv.x + pv.w && box.x + box.w > pv.x && box.y < pv.y + pv.h && box.y + box.h > pv.y), 'it does not cover the preview of the TV (B2)', { box, pv });
      await t.g(`Play.Floats.hide(${JSON.stringify(id)})`);
      await t.until(async () => !(await t.panels()).some((x) => x.id === id), 3000, 'the panel to close');
    });
  }

  // B2 (open point): a panel left on the preview last time, or reached by a preview made bigger, moves just left of it
  area.quick('a panel never opens on the preview, and moves aside when the preview grows', async (t) => {
    const over = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    const pv = await t.rect('#table-ctl');
    const st = await t.rect('#stage');
    // left on the preview last time (as if dragged there before the preview was made bigger), then closed
    await t.g(`Play.TB.openPanel('dice')`);
    await t.until(async () => (await t.panels()).some((x) => x.id === 'dice'), 4000, 'Dice');
    await t.g(`(() => { const e = document.querySelector('.fp[data-id="dice"]'); e.style.left = '${Math.round(pv.x - st.x + 20)}px'; e.style.top = '${Math.round(pv.y - st.y + 10)}px'; Play.Floats.hide('dice'); })()`);
    await t.g(`Play.TB.openPanel('dice')`);
    await t.until(async () => (await t.panels()).some((x) => x.id === 'dice'), 4000, 'Dice again');
    const d = await t.rect('.fp[data-id="dice"]');
    t.ok(!over(d, pv) && d.x + d.w <= pv.x, 'left last time on the preview: it opens just left of it', { d, pv });
    t.ok(Math.abs(d.y - pv.y - 10) < 2, 'at the height it had', { d, pv });
    // the preview made wider: the panel it reaches moves along
    const w0 = pv.w;
    await t.g(`(() => { document.getElementById('table-ctl').style.width = '${Math.round(w0 + 260)}px'; Play.Floats.avoidPreview(); })()`);
    const pv2 = await t.rect('#table-ctl'); const d2 = await t.rect('.fp[data-id="dice"]');
    t.ok(pv2.w > w0 + 200 && !over(d2, pv2), 'a bigger preview pushes it aside', { d2, pv2 });
    await t.g(`(() => { document.getElementById('table-ctl').style.width = '${Math.round(w0)}px'; Play.Floats.hide('dice'); })()`);
  });

  // H4 (open point): explanations behind "?", not in the panels (Player phones, Character cards, Handouts)
  area.quick('Player phones, Character cards and Handouts: explanations behind "?", not in the panel', async (t) => {
    const gone = { players: ['A player scans the code', 'Sight, darkvision and light', 'Everyone walks their speed once', 'In a fight only the player'], chars: ['Everything here is only for you'], handouts: ['Click a handout to show it'] };
    for (const [id, lines] of Object.entries(gone)) {
      await t.g(`Play.TB.openPanel(${JSON.stringify(id)})`);
      await t.until(async () => (await t.panels()).some((x) => x.id === id), 4000, id);
      await t.sleep(300);
      const p = await t.g(`(() => { const e = document.querySelector('.fp[data-id="${id}"]'); return { text: e.querySelector('.fp-body').textContent, help: !!e.querySelector('.fp-head .help-q') }; })()`);
      t.ok(lines.every((l) => !p.text.includes(l)), `${id}: no explanation in the panel`, lines.filter((l) => p.text.includes(l)));
      t.ok(p.help, `${id}: a "?" in its title bar`);
      await t.g(`Play.Floats.hide(${JSON.stringify(id)})`);
    }
    // H4, part 2: Room lights' tuning lines, the card's own lines, the Handout table's empty line; E4: the log
    // switch in the Session log, not in Handouts. (The card's Extra moves line went with Dash and extra moves in
    // Beta 3.76, so the check no longer asks for "next to Dash".)
    const tipsOf = async (id) => (await t.g(`Play.TB.PANEL_TIPS[${JSON.stringify(id)}]`)).join(' ');
    t.ok(/Brightest and Darkest/.test(await tipsOf('lights')) && /Only you see this/.test(await tipsOf('chars')), 'Room lights and Character cards: their "?" say it now');
    await t.g(`Play.TB.openPanel('handouts')`);
    await t.until(async () => (await t.panels()).some((x) => x.id === 'handouts'), 4000, 'Handouts');
    t.ok(!(await t.g(`document.querySelector('.fp[data-id="handouts"]').textContent`)).includes('Handout shown'), 'Handouts: no log switch');
    await t.g(`Play.Floats.hide('handouts')`);
    await t.g(`Play.TB.openPanel('notes')`);
    await t.until(async () => (await t.panels()).some((x) => x.id === 'notes'), 4000, 'Session log');
    t.ok((await t.g(`document.querySelector('.fp[data-id="notes"]').textContent`)).includes('Write handouts into the log'), 'Session log: the log switch (YK31.2)');
    await t.g(`Play.Floats.hide('notes')`);
    // what left the Player phones panel is behind its "?" (the Guide's Help shows these)
    const tips = (await t.g(`Play.TB.PANEL_TIPS.players`)).join(' ');
    // (the Movement pace went in Beta 3.76, a count instead of limits: the ghost line stands where 'Pace Movement' stood)
    t.ok(['one square per push', 'the stick steers a ghost', 'Sight, darkvision and light', 'only the player whose turn it is moves'].every((s) => tips.includes(s)), 'Player phones: its "?" says it now', tips);
  });

  // bug hunt PA11 (30 Nov 2026): "{ sep: true }" is nothing the menu knows
  area.quick('every menu line is a thing the menu knows: no unknown separators in the screens\' code', async (t) => {
    const fs = require('fs'); const path = require('path');
    const dir = path.join(__dirname, '..', '..', 'renderer');
    const bad = fs.readdirSync(dir).filter((f) => f.endsWith('.js') && /\{\s*sep:\s*true\s*\}/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
    t.eq(bad, [], 'files that still write { sep: true }');
  });

  // bug hunt PA1 (30 Nov 2026): every open panel jumped to the top left corner and stayed there
  area.quick('an open panel is where it was after a visit to the Campaign page', async (t) => {
    await t.g(`Play.TB.openPanel('dice')`);
    await t.until(async () => (await t.panels()).some((p) => p.id === 'dice'), 3000, 'Dice open');
    const head = await t.rect('.fp[data-id="dice"] .fp-head');
    await t.drag({ x: head.x + 40, y: head.cy }, { x: head.x + 40 - 220, y: head.cy + 160 });
    await t.sleep(300);
    const where = () => t.g(`(() => { const p = document.querySelector('.fp[data-id="dice"]'); return p ? [p.style.left, p.style.top] : null; })()`);
    const before = await where();
    t.ok(parseFloat(before[0]) > 50 && parseFloat(before[1]) > 50, 'the panel is somewhere in the middle', before);
    t.handle('campaign.page');
    await t.until(() => t.g(`document.body.dataset.screen === 'campaign'`), 4000, 'the Campaign page');
    await t.sleep(500);
    t.handle('campaign.play');
    await t.until(() => t.state.screen === 'play', 4000, 'back on the maps');
    await t.sleep(500);
    t.eq(await where(), before, 'the panel after the visit');
    await t.g(`Play.Floats.hide('dice')`);
  });

  // bug hunt PA3 (30 Nov 2026): while a snapshot's small picture is taken the panels are hidden; a click then fell through to the map
  area.quick('while a snapshot\'s picture is taken the map takes no clicks', async (t) => {
    const pe = () => t.g(`getComputedStyle(document.getElementById('viewport')).pointerEvents`);
    const was = await pe();
    await t.g(`document.body.classList.add('capturing'); 1`);
    try { t.eq(await pe(), 'none', 'the map while the picture is taken'); } finally { await t.g(`document.body.classList.remove('capturing'); 1`); }
    t.eq(await pe(), was, 'and afterwards as before');
  });

  area.quick('several panels stay open side by side', async (t) => {
    for (const id of ['init', 'timer', 'dice']) await t.g(`Play.TB.openPanel(${JSON.stringify(id)})`);
    await t.sleep(400);
    const ids = (await t.panels()).map((x) => x.id);
    for (const id of ['init', 'timer', 'dice']) t.has(ids, id, 'open panels');
  });

  area.quick('YB9: Initiative can be pinned to the rail; the house button says Home', async (t) => {
    t.eq(await t.g(`Play.pinnable('init')`), true, 'Initiative is pinnable');
    t.eq(await t.g(`document.querySelector('.rail-btn[data-id="home"] .rail-label').textContent`), 'Home', 'the house button');
  });

  area.quick('YB10: the live map\'s tile menu has no Send to table', async (t) => {
    const live = t.state.liveMapId;
    await t.until(() => t.rect(`.map-tile[data-id="${live}"]`), 3000, 'the live tile');
    await t.rightClickSel(`.map-tile[data-id="${live}"]`);
    const menu = await t.until(() => t.menu(), 3000, 'the tile menu');
    t.ok(!menu.includes('Send to table') && menu.includes('Rename'), 'no Send to table on the live map', menu);
    t.gm().webContents.focus(); await t.key('Escape'); await t.sleep(150);
  });

  area.quick('J picks Marks with Only me (a note)', async (t) => { // (Third Builder (third-marks-tool))
    t.gm().webContents.focus();
    await t.key('J');
    await t.sleep(300);
    t.eq(await t.tool(), 'mark', 'the tool after J');
    t.eq(await t.popTitle(), 'Marks', 'its panel');
    t.eq(await t.g(`[Play.ui.mark.mode, Play.ui.mark.me]`), ['label', true], 'a label only you see');
    await t.g(`Play.ui.mark.me = false`);
  });

  // Speed 5 (Open Point WE1): the session log goes to the GM screen when it changed, not with every state
  area.quick('WE1: the session log travels once: later states say it is as it was, the screen keeps its text; a change and a state the screen asks for bring it again', async (t) => {
    const gm = t.gm(); const real = gm.webContents.send.bind(gm.webContents); const seen = [];
    gm.webContents.send = (ch, ...a) => { if (ch === 'gm:state' && a[0] && a[0].campaign) seen.push({ same: !!a[0].campaign.notes.same, len: (a[0].campaign.notes.text || '').length, has: 'text' in a[0].campaign.notes }); return real(ch, ...a); };
    const text0 = (t.store.cur.meta.notes || {}).text || '';
    const mine = 'A line of the session log. '.repeat(400); // (about 11,000 characters)
    const here = () => t.g('Play.state().campaign.notes.text');
    const nudge = async () => { const m = t.E(); t.handle('grid.update', { mapId: m.id, show: !m.grid.show }); await t.settle(); t.handle('grid.update', { mapId: m.id, show: !m.grid.show }); await t.settle(); };
    try {
      t.handle('notes.set', { text: mine }); await t.settle();
      t.eq(await here(), mine, 'the log on the GM screen');
      seen.length = 0;
      await nudge();
      t.ok(seen.length >= 2 && seen.every((x) => x.same && !x.has), 'states after that: each says the log is as it was, none carries it', seen);
      t.eq(await here(), mine, 'and the screen still has every character');
      t.handle('notes.set', { text: mine + 'One more line.' }); await t.settle();
      t.ok(seen.some((x) => !x.same && x.len === mine.length + 14), 'a line added: the log comes once more', seen.slice(-2));
      t.eq(await here(), mine + 'One more line.', 'and the screen has it');
      const pulled = await t.g('window.ts.state().then((s) => [!!s.campaign.notes.same, s.campaign.notes.text.length])');
      t.eq(pulled, [false, mine.length + 14], 'a state the screen asks for itself brings the log whole');
    } finally {
      gm.webContents.send = real;
      t.handle('notes.set', { text: text0 }); await t.settle();
    }
  });
  // YL8: the lamps' room plan is drawn every 0.7 s; a change of colour only recolours the lamps in place (a tooltip stays)
  area.quick('the lamps\' room plan changes colours in place, and is drawn anew only when a lamp moves', async (t) => {
    const r = await t.g(`(() => {
      const P = LightsSetup.create({ state: () => ({}), refresh() {}, ctl: null, openTune() {} }).planWidget({ edit: false });
      const v = { tv: { rgb: '#111111' }, lamps: [{ id: 'a', name: 'A', kind: 'lan', pos: { x: 0.1, y: 0.1 }, online: true, color: '#ff0000' }] };
      P.render(v); const n1 = P.el.querySelector('.lp-lamp');
      v.lamps[0].color = '#00ff00'; v.tv.rgb = '#222222'; P.render(v); const n2 = P.el.querySelector('.lp-lamp');
      const kept = n1 === n2; const col = n2.style.getPropertyValue('--lc'); const tv = P.el.querySelector('.lp-tv').style.getPropertyValue('--tv');
      v.lamps[0].pos = { x: 0.2, y: 0.1 }; P.render(v);
      return { kept, col, tv, moved: P.el.querySelector('.lp-lamp') !== n2 };
    })()`);
    t.ok(r.kept && r.col === '#00ff00' && r.tv === '#222222', 'the same lamp, in its new colour', r);
    t.ok(r.moved, 'a lamp moved: drawn anew', r);
  });
  // YL12: each lamp in "Your lamps" has its lightning and sun to click: lit when it is in that group
  area.quick('a lamp\'s lightning and sun put it into a group with a click', async (t) => {
    const r = await t.g(`(() => {
      const G = LightsSetup.create({ state: () => ({}), refresh() {}, ctl: null, openTune() {} }).groupsEl({ lamps: [{ id: 'a', name: 'A', kind: 'lan', online: true, fx: true, amb: false }] });
      const tg = [...G.querySelectorAll('.rl-pool .rl-tg')];
      return { n: tg.length, on: tg.map((b) => b.classList.contains('on')), pressed: tg.map((b) => b.getAttribute('aria-pressed')) };
    })()`);
    t.eq([r.n, r.on, r.pressed], [2, [true, false], ['true', 'false']], 'two buttons, lit as the lamp\'s groups are', r);
  });

  // YL37: the self-test finds only its own pretend lamps; YL29 a No flashing switch; YL36 the modes on one line; YL39 greyed sliders
  area.deep('Room lights in the self-test: no real lamp; No flashing switch; modes on one line; sliders greyed while Off', async (t) => {
    const rl = t.settings.roomLights; const was = { setupDone: rl.setupDone, mode: rl.mode, noFlash: rl.noFlash };
    rl.setupDone = true;
    await t.g(`Play.TB.openPanel('lights')`);
    const P = '.fp[data-id="lights"]';
    await t.until(() => t.g(`!!document.querySelector('${P} .rl-modes') && document.querySelector('${P} .rl-modes').offsetHeight > 0`), 5000, 'the Room lights panel');
    await t.sleep(2500);
    const lamps = await t.g(`(Play.state().lights.lamps || []).map((x) => x.name)`);
    t.eq(lamps, [], 'the self-test lists no real lamp', lamps);
    const r = await t.g(`(() => { const sp = [...document.querySelectorAll('${P} .rl-mode span')]; const lh = parseFloat(getComputedStyle(sp[0]).lineHeight) || 16; return { n: sp.length, tall: sp.filter((x) => x.getBoundingClientRect().height > lh * 1.5).map((x) => x.textContent), nf: [...document.querySelectorAll('${P} .ctl-toggle')].some((x) => /No flashing/.test(x.textContent)) }; })()`);
    t.eq(r.tall, [], 'each mode label on one line', r);
    t.ok(r.nf, 'a No flashing switch in the panel', r);
    await t.g(`(async () => { const b = [...document.querySelectorAll('${P} .ctl-toggle')].find((x) => /No flashing/.test(x.textContent)).querySelector('input'); b.click(); })()`);
    await t.until(() => t.settings.roomLights.noFlash === !was.noFlash, 3000, 'No flashing switched from the panel');
    await t.g(`ts.lights('mode', { mode: 'off' })`);
    const grey = await t.until(() => t.g(`(() => { const g = [...document.querySelectorAll('${P} .ctl.ctl-grey')]; return g.length === 2 ? g.length : null; })()`), 3000, 'both sliders greyed while Off');
    t.eq(grey, 2, 'Off: Brightness and Effects greyed');
    await t.g(`ts.lights('mode', { mode: 'follow' })`);
    await t.until(() => t.g(`document.querySelectorAll('${P} .ctl.ctl-grey').length === 0`), 3000, 'Table: none greyed');
    rl.setupDone = was.setupDone; rl.noFlash = was.noFlash; if (was.mode) rl.mode = was.mode; else delete rl.mode;
    await t.g(`Play.Floats.hide('lights')`);
  });

  // (1 Jan 2027) Philips Hue, with a pretend bridge: no real one is ever looked for
  area.deep('Hue: button, lamps, colours, one flash, too many commands, a strange bridge, the bridge lost and back, lamps put back', async (t) => {
    const { pretendBridge } = require('../hue-bridge');
    const B = await pretendBridge();
    const cfg = { member: {} }; const log = [];
    const game = { light: { darkness: 0.8, tint: '#0a1634', mood: 'night' }, fight: false, brk: false, blackout: false, lasting: [] };
    const RL = require('../../roomlights')({ cfg: () => cfg, save: () => {}, onChange: () => {}, log: (m) => log.push(m), ports: { scanHost: '127.0.0.1', scan: 45001, listen: 45002, device: 45003 }, hue: { local: false, finder: '', pressMs: 1500, pace: 0.2 }, game: () => game });
    const state = () => RL.view().hue.state;
    let C = null;
    try {
      let r = await RL.action('hue.connect', {});
      t.ok(!r.ok && /No Hue Bridge found/.test(r.error), 'no bridge: said in words', r);
      B.software = '1940000000';
      r = await RL.action('hue.connect', { host: B.host });
      t.ok(!r.ok && /needs an update/.test(r.error), 'an old bridge: said in words', r);
      B.software = '1967054020';
      r = await RL.action('hue.connect', { host: B.host });
      t.ok(!r.ok && /not pressed in time/.test(r.error) && !cfg.hue, 'the button not pressed', r);
      const p = RL.action('hue.connect', { host: B.host });
      await t.until(() => state() === 'press', 3000, 'asked for the button');
      B.pressed = true;
      r = await p;
      t.ok(r.ok && state() === 'ok' && cfg.hue.key === B.key && cfg.hue.certKey, 'the button pressed: connected', r);
      const ls = RL.view().lamps;
      t.eq(ls.map((x) => [x.name, x.room]), [['Ceiling', 'Bedroom'], ['Hue color lamp 1', 'Living room']], 'its lamps with their rooms, the smart plug not among them');
      t.eq(ls.map((x) => [x.fx, x.amb]), [[false, true], [true, true]], 'the colour lamp starts in both groups, the white one in Ambience');
      const [white, col] = ls.map((x) => x.id.slice(3));
      await t.until(() => B.lamp(col).changes && B.lamp(white).changes, 4000, 'both lamps follow the game');
      t.ok(B.lamp(col).color.xy.x < 0.3 && B.lamp(col).dimming.brightness < 50, 'night: blue and dark', B.lamp(col));
      t.ok(B.lamp(white).color_temperature.mirek < 454 && !B.lamp(white).color, 'the white lamp gets a white', B.lamp(white));
      // one flash, then back
      await t.sleep(900);
      B.puts.length = 0;
      RL.event('lightning');
      await t.sleep(1600);
      const f = B.puts.filter((x) => x.id === col);
      t.ok(f[0] && f[0].body.dimming.brightness >= 99 && f[0].body.dynamics.duration === 0, 'lightning: at once, bright', f);
      t.eq([f.filter((x) => x.body.dimming.brightness >= 99).length, f.length <= 3, B.lamp(col).dimming.brightness < 50], [1, true, true], 'one flash and back to the night', f);
      // too many commands: the last wish still arrives, and never more than about ten a second
      B.busy = 3; B.puts.length = 0;
      for (const c of ['#ff0000', '#00ff00', '#0000ff']) { await RL.action('hold', { id: `hu:${col}`, rgb: c, bri: 70 }); await t.sleep(420); }
      await t.until(() => B.lamp(col).color.xy.x < 0.2 && B.lamp(col).dimming.brightness === 70, 6000, 'the last colour after "too many"');
      const at = B.puts.map((x) => x.at); t.ok(at.every((a, i) => i < 10 || a - at[i - 10] > 850), 'about ten changes a second at most', at.map((a) => a - at[0]));
      await RL.action('release', {});
      // the bridge gone, and a strange one in its place: it never gets the key
      const port = B.port; await B.stop();
      C = await pretendBridge({ port });
      game.light = { darkness: 0, tint: '#000000', mood: 'day' };
      await t.until(() => state() === 'error', 8000, 'the loss is noticed');
      await t.sleep(2500);
      t.ok(C.asked && !C.keys.length && state() === 'error' && /another bridge/.test(RL.view().hue.msg), 'a strange bridge at that address gets no key, and it is said', [C.asked, C.keys.length, RL.view().hue]);
      await C.stop(); C = null;
      await B.start(port);
      await t.until(() => state() === 'ok', 25000, 'the bridge is back');
      await t.until(() => B.lamp(col).dimming.brightness > 60, 5000, 'the lamps show the day now');
      // as before
      await RL.action('mode', { mode: 'release' });
      await t.sleep(1200);
      t.eq([B.lamp(white).on.on, B.lamp(col).on.on, B.lamp(col).dimming.brightness, B.lamp(col).color_temperature.mirek], [false, true, 62, 366], 'the lamps are as they were');
      t.ok(!B.puts.some((x) => x.id === B.plug), 'the smart plug was left alone');
      const all = log.join('\n');
      t.ok(!all.includes(B.key) && !all.includes('127.0.0.1') && !all.includes('Ceiling') && !all.includes(B.number), 'no key, address, number or name in the log', log);
    } finally { RL.stop(); await B.stop(); if (C) await C.stop(); }
  }, { ms: 90000 });

  area.deep('Hue in Setup: Connect, the button on the bridge, Connected, Forget', async (t) => {
    const { pretendBridge } = require('../hue-bridge');
    const B = await pretendBridge(); const rl = t.settings.roomLights; const was = { setupDone: rl.setupDone, mode: rl.mode };
    const card = `[...document.querySelectorAll('.ls-setup .ls-brand')].find((x) => /Philips Hue/.test(x.textContent))`;
    const press = (w) => t.g(`[...(${card}).querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(w)}).click()`);
    try {
      await t.g(`Play.TB.openPanel('lights')`);
      await t.until(() => t.g(`!!document.querySelector('.fp[data-id="lights"] .rl-first button')`), 5000, 'the Room lights panel');
      await t.g(`document.querySelector('.fp[data-id="lights"] .rl-first button').click()`);
      await t.until(() => t.g(`document.querySelectorAll('.ls-step').length === 5`), 3000, 'Setup');
      await t.g(`document.querySelectorAll('.ls-step')[1].click()`);
      await t.until(() => t.g(`!!(${card})`), 3000, 'the Philips Hue card');
      await t.g(`(() => { const d = (${card}).querySelector('details'); d.open = true; d.querySelector('input').value = ${JSON.stringify(B.host)}; d.querySelector('button').click(); })()`);
      await t.until(() => t.g(`/press the round button/.test((${card}).textContent)`), 5000, 'it says to press the button');
      B.pressed = true;
      await t.until(() => t.g(`/Connected/.test((${card}).textContent) && /2 lamps/.test((${card}).textContent)`), 5000, 'Connected, 2 lamps');
      await t.g(`document.querySelectorAll('.ls-step')[3].click()`);
      await t.until(() => t.g(`[...document.querySelectorAll('.ls-setup .rl-pool .rl-chip-room')].map((x) => x.textContent).sort().join() === 'Bedroom,Living room'`), 3000, 'each lamp with its room');
      await t.g(`document.querySelectorAll('.ls-step')[1].click()`);
      await press('Forget the bridge');
      await t.until(() => t.g(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Forget it')`), 3000, 'it asks first');
      await t.g(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Forget it').click()`);
      await t.until(() => !rl.hue && t.g(`!!(${card}) && !/Connected/.test((${card}).textContent)`), 4000, 'forgotten');
    } finally {
      await t.g(`ts.lights('hue.forget')`);
      await B.stop(); rl.setupDone = was.setupDone; if (was.mode) rl.mode = was.mode; else delete rl.mode;
      await t.g(`[...document.querySelectorAll('.ls-dlg')].forEach((d) => { const x = d.querySelector('[aria-label="Close"]'); if (x) x.click(); }); Play.Floats.hide('lights'); 1`);
    }
  });

  area.quick('YB16: a starred Toolbox tile fills its star and stays in place until the Toolbox opens again', async (t) => {
    const keep = await t.g(`localStorage.getItem('toolboxFavs')`);
    await t.g(`localStorage.setItem('toolboxFavs', '[]'); Play.closePop(); Play.openPop('toolbox'); 1`); await t.sleep(300);
    const order = () => t.g(`[...document.querySelectorAll('#pop .tb-tile')].map((b) => b.dataset.id)`);
    const o0 = await order();
    const id = o0[4];
    await t.g(`document.querySelectorAll('#pop .tb-tile')[4].querySelector('.tb-star').click()`); await t.sleep(200);
    t.eq(await order(), o0, 'the tiles stay where they were');
    t.ok(await t.g(`document.querySelector('#pop .tb-tile[data-id="${id}"] .tb-star').classList.contains('on')`), 'its star is filled');
    await t.g(`Play.openPop('toolbox'); 1`); await t.sleep(200);
    t.eq(await order(), o0, 'still in place while the Toolbox stays open');
    await t.g(`Play.closePop(); Play.openPop('toolbox'); 1`); await t.sleep(300);
    t.eq((await order())[0], id, 'opened again: on top with the favourites');
    await t.g(`localStorage.setItem('toolboxFavs', ${JSON.stringify(keep || '[]')}); Play.closePop(); 1`);
  });
};
