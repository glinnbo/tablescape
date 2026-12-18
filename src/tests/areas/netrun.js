// Netrunning (6 Dec 2026, Cyberpunk RED): a jack-in point, the NET on the TV floor by floor, Black ICE, the sounds, the
// runner's turn; the GM's menu (7 Dec 2026: Meatspace and Netspace, the lift, several runners, a floor's room). The
// table sees only the look: the DV, the numbers and a file's handout stay with the GM.
'use strict';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = (area) => {
  area.title('Netrunning');
  let own = null; let rules0 = null;
  area.before(async (K) => { rules0 = K.settings.rules || null; await K.openDemo(); own = await K.newMap('Net test', { tv: true }); });
  // (7 Dec 2026) the accents are registered colours (@property): they read as rgb() and fade for 0.7 s, so a check waits for the end colour
  const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
  const red = (t, on) => t.g(`window.ts.settings({ rules: ${JSON.stringify(on ? 'cpred' : rules0 || 'dnd2014')} })`).then(() => sleep(400));
  // a jack-in point two squares beside a token, the token jacked in
  async function jackIn(t, floors) {
    const L0 = t.L(); const k = L0.grid && L0.grid.size ? L0.grid.size : 1;
    let tok = L0.layers.find((l) => l.role === 'token');
    if (!tok) { await t.cmd('layer.add', { mapId: own, path: t.pic('tokens', /Goblin/i), role: 'token', x: 9.5 * k, y: 7.5 * k, size: 1 }); tok = t.L().layers.find((l) => l.role === 'token'); }
    for (const m of t.L().marks.filter((x) => x.kind === 'jack')) await t.cmd('mark.remove', { mapId: own, id: m.id });
    const id = (await t.cmd('mark.add', { mapId: own, kind: 'jack', x: tok.x + 2 * k, y: tok.y })).selected;
    await t.cmd('mark.update', { mapId: own, id, floors: floors || [{ k: 'password' }, { k: 'file' }, { k: 'control', links: [`t:${tok.id}`] }, { k: 'ice', ice: 'hellhound' }, { k: 'empty' }, { k: 'ice', ice: 'asp' }, { k: 'file' }], runner: tok.id });
    return { id, tok, k };
  }
  const net = async (t) => (await t.tvDebug()).net;

  area.quick('every floor has its own look by its number: a bubble on 1-4 growing, the whole map from 5, the colour changing part by part, glitch squares from 7, flowing shapes 10-12, skulls on 12; the sound goes behind a wall', async (t) => {
    const L = await t.g(`Array.from({ length: 12 }, (_, i) => { const x = NETRUN.look(i + 1, 12); const y = NETRUN.look(i + 1, i + 1); return { z: x.zone, red: x.acc.join() === NETRUN.RED.join(), al: x.alarm, sh: x.sh, gl: x.gl, flow: x.flow, sk: x.skulls, fade: x.fade, un: x.uneven, fr: x.freeze, tear: x.tear, drift: x.drift, pulse: x.pulse, err: x.errors, same: x.zone === y.zone && x.acc.join() === y.acc.join() }; })`);
    t.ok(L[0].z === 12 && L[0].z < L[1].z && L[1].z < L[2].z && L[2].z < L[3].z && L.slice(4).every((x) => x.z >= 99), '12 squares on floor 1, growing to 4, the whole map from 5', L.map((x) => x.z));
    t.ok(L[0].sh === 0 && L[1].sh === 0 && L[2].sh > 0 && L[2].sh < L[3].sh && L[3].sh < L[4].sh && L[4].sh === 0.5 && L[5].sh > 0.5 && L[6].sh < L[7].sh && L[7].sh > 0.9 && L[7].sh < 1 && L[8].sh === 1, 'the second colour comes part by part: first on 3, half on 5, a little of the first still on 8, all from 9', L.map((x) => x.sh));
    t.ok(L.every((x) => x.same), 'a short run ends on its own number\'s look (fixed floors)', L);
    t.ok(L[7].red && L.every((x) => !x.al), 'floor 8 red; no alarm pulsing anywhere', L[7]);
    t.ok(L.slice(0, 6).every((x) => !x.gl) && L[6].gl > 0 && L[6].gl < L[7].gl && L[7].gl < L[8].gl && L[8].gl < L[9].gl && L[10].gl > 0 && L[10].gl < L[9].gl && !L[11].gl, 'glitch squares from floor 7, more each floor to 10, some on 11, none on 12', L.map((x) => x.gl));
    t.ok(L[9].un && L[9].fr && L[10].un && L[10].tear > 0 && L.slice(0, 9).every((x) => !x.un && !x.fr && !x.tear), 'floor 10 uneven with a freeze, floor 11 tears', L.map((x) => [x.un, x.fr, x.tear]));
    t.ok(L[9].drift < L[10].drift && L[10].drift < L[11].drift && L.every((x) => Number.isInteger(x.drift)) && L[11].pulse && L[11].err && L.slice(0, 11).every((x) => !x.pulse && !x.err), 'the shapes drift faster each floor (whole turns in 600 s); pulses and error messages on 12', L.map((x) => x.drift));
    const P = await t.t(`(() => { const me = { sv: { tableRectInMap: () => ({ x: 0, y: 0, w: 40, h: 22 }) } }; let cyc = 0; let far = 0; for (let c = 0; c < 60; c++) { let any = false; for (let u = 0.25; u < 6; u += 0.25) { const p = NetView.prototype.pulseOf.call(me, 1, c * 6 + u); if (p) { any = true; far = Math.max(far, p.r); if (!(p.x >= 0 && p.x <= 40 && p.y >= 0 && p.y <= 22 && p.a > 0 && p.a <= 1)) return 'bad'; } } if (any) cyc++; } return [cyc, Math.round(far)]; })()`);
    t.ok(Array.isArray(P) && P[0] >= 42 && P[0] < 60 && P[1] >= 18, 'floor 12: a ring goes out on most 6 s beats, not all, from a spot on the table, to about 24 squares', P);
    t.ok(L.slice(0, 9).every((x) => !x.flow) && L[9].flow > L[10].flow && L[10].flow > L[11].flow && L[11].flow > 0, 'flowing shapes on 10-12, less of them each floor', L.map((x) => x.flow));
    t.ok(L[11].sk > 0 && L.slice(0, 11).every((x) => !x.sk), 'skulls only on floor 12', L.map((x) => x.sk));
    t.ok(L[9].fade < 1 && L[11].fade < L[9].fade && L[8].fade === 1, 'the walls quieter from floor 10', L.map((x) => x.fade));
    const S = await t.g(`Array.from({ length: 12 }, (_, i) => NETRUN.sound(i + 1, 12))`);
    t.ok(S[5].lp <= 200 && S[5].map > 0.3, 'floor 6: only the bass through the wall', S[5]);
    t.ok([6, 7, 8, 9].every((i) => S[i].map <= 0.12 && (S[i].techno > 0 || S[i].technodeep > 0)) && S[6].techno > 0 && S[9].technodeep > 0, '7-10: about 10 % of the music, techno (slower and creepier on 9-10)', S.slice(6, 10));
    t.ok(S.slice(0, 10).every((x) => !x.beeps) && S[10].beeps > 0 && S[10].beeps <= 0.2, 'the beeps only from floor 11, quietly', S.map((x) => x.beeps));
    t.ok(S[11].map === 0 && !S[11].hum && S[11].whisper > 0 && S[11].drone > 0, 'floor 12: whispers and the undertone only', S[11]);
  });

  area.deep('a Security marker (camera, turret, sensor): hidden from the players, turns; in the NET only once a Control Node the runner knows of runs it', async (t) => {
    await red(t, true);
    let sec = null; let jack = null;
    try {
      const { id, k } = await jackIn(t, [{ k: 'empty' }, { k: 'empty' }, { k: 'empty' }]); jack = id;
      sec = (await t.cmd('mark.add', { mapId: own, kind: 'sec', sec: 'camera', x: 12 * k, y: 5 * k })).selected;
      let m = t.L().marks.find((x) => x.id === sec);
      t.eq([m.kind, m.sec, m.hidden, m.a], ['sec', 'camera', true, 90], 'a camera, hidden from the players, looking down');
      await t.cmd('mark.update', { mapId: own, id: sec, a: 405, sec: 'turret' });
      m = t.L().marks.find((x) => x.id === sec);
      t.eq([m.sec, m.a, m.hidden], ['turret', 45, true], 'turned and made a turret, still hidden');
      t.ok(await t.t(`!document.querySelector('.sv-mark.kind-sec')`), 'not on the TV as a marker');
      await t.cmd('mark.update', { mapId: own, id, view: true });
      let d = await t.until(async () => { const x = await net(t); return x && x.hidden && x.rad > 5 && x; }, 5000, 'the NET');
      t.eq([d.sec, d.lines], [0, 0], 'no Control Node runs it: the table does not see it, no lines', d);
      await t.cmd('mark.update', { mapId: own, id, floors: [{ k: 'empty' }, { k: 'control', links: [`m:${sec}`] }, { k: 'empty' }] });
      await sleep(500); d = await net(t);
      t.eq([d.sec, d.lines], [0, 0], 'its Control Node is on a floor the runner has not seen: still nothing', d);
      const fl = t.L().marks.find((x) => x.id === id).floors.map((x) => ({ ...x })); fl[1].seen = true;
      await t.cmd('mark.update', { mapId: own, id, floors: fl });
      d = await t.until(async () => { const x = await net(t); return x && x.sec >= 1 && x; }, 5000, 'the turret in the NET');
      t.eq([d.sec, d.lines], [1, 1], 'the floor revealed (Pathfinder): the turret and a line to it', d);
      await sleep(600); await t.shot(t.tv(), 'net-security');
    } finally {
      if (sec) await t.cmd('mark.remove', { mapId: own, id: sec }).catch(() => {});
      // (its jack-in point goes too: left in Netspace it kept the NET on the TV, and the next check's point found nothing left to make ready, YJ8)
      if (jack) await t.cmd('mark.remove', { mapId: own, id: jack }).catch(() => {});
      await red(t, false);
    }
  });

  // 6 Dec 2026 (Glinn): under Cyberpunk RED the GM screen's accents are the NET's: orange turns cyan, green turns purple
  // (7 Dec 2026, Glinn: "Both as shown": the TV follows too, see the TV area for what the table styles keep)
  area.quick('under Cyberpunk RED the accents of the GM screen and the TV are cyan and purple, and another game brings orange and green back', async (t) => {
    const acc = (w) => w(`(() => { const c = getComputedStyle(document.body); return { rules: document.body.dataset.rules || '', torch: c.getPropertyValue('--torch').trim(), live: c.getPropertyValue('--live').trim(), rgb: c.getPropertyValue('--torch-rgb').trim(), soft: c.getPropertyValue('--torch-soft').split(' ').join('') }; })()`);
    try {
      await red(t, true);
      const g = await t.until(async () => { const x = await acc(t.g); return x.rules === 'cpred' && x.torch === rgb('#4fd6ff') && x.live === rgb('#b57bff') && x; }, 3000, 'the GM screen knows the game, the colours faded');
      t.eq([g.torch, g.live, g.rgb, g.soft], [rgb('#4fd6ff'), rgb('#b57bff'), '79, 214, 255', 'rgba(79,214,255,0.15)'], 'the GM screen: cyan and purple');
      const tv = await t.until(async () => { const x = await acc(t.t); return x.rules === 'cpred' && x.torch === rgb('#4fd6ff') && x; }, 3000, 'the TV knows the game');
      t.eq([tv.torch, tv.live], [rgb('#4fd6ff'), rgb('#b57bff')], 'the TV: cyan and purple');
      await t.shot(t.gm(), 'accents-cpred');
    } finally { await red(t, false); }
    const back = await t.until(async () => { const x = await acc(t.g); return x.rules !== 'cpred' && x.torch === rgb('#e3963e') && x.live === rgb('#5cc382') && x; }, 3000, 'another game, the colours faded back');
    t.eq([back.torch, back.live], [rgb('#e3963e'), rgb('#5cc382')], 'another game: orange and green again');
    const tvBack = await t.until(async () => { const x = await acc(t.t); return x.rules !== 'cpred' && x.torch === rgb('#e3963e') && x; }, 3000, 'the TV in another game');
    t.eq([tvBack.torch, tvBack.live], [rgb('#e3963e'), rgb('#5cc382')], 'the TV in another game: orange and green again');
    const left = await t.g(`(() => { let n = 0; for (const s of document.styleSheets) { let R; try { R = s.cssRules; } catch { continue; } for (const r of R) if ((r.cssText.includes('rgba(227, 150, 62') || r.cssText.includes('rgba(92, 195, 130')) && r.selectorText !== ':root') n++; } return n; })()`);
    t.eq(left, 0, 'no rule writes the accent colours out as numbers: they would not follow the game');
  });

  // 7 Dec 2026 (Glinn): "When switching campaigns with different rulesets, change the theme right away in the menu".
  // The accents were set on the maps only: the menu kept the colours of the campaign opened last.
  area.quick('in the main menu the accents follow the picked campaign at once: a Cyberpunk RED campaign cyan, a click on another one orange again, nothing opened', async (t) => {
    const acc = () => t.g(`(() => { const c = getComputedStyle(document.body); return { rules: document.body.dataset.rules || '', torch: c.getPropertyValue('--torch').trim(), screen: document.body.dataset.screen }; })()`);
    const red0 = t.store.cur.meta.id;
    try {
      t.handle('campaign.create', { name: 'Zz other game (test)' }); // (the open one closes; the new one takes the game played now: D&D)
      await t.sleep(600);
      const other = t.store.cur.meta.id;
      t.handle('campaign.open', { id: red0 }); await t.sleep(800);
      await red(t, true);
      t.handle('campaign.home');
      await t.until(() => t.g(`document.body.dataset.screen === 'home' && !!document.querySelector('.hm-slot[data-id="${red0}"]')`), 6000, 'the main menu, nothing open');
      await t.clickSel(`.hm-slot[data-id="${other}"]`);
      const a = await t.until(async () => { const x = await acc(); return x.rules !== 'cpred' && x.torch === rgb('#e3963e') && x; }, 3000, 'the other campaign picked, the colour faded');
      t.eq(a.torch, rgb('#e3963e'), 'a D&D campaign picked: orange');
      await t.clickSel(`.hm-slot[data-id="${red0}"]`);
      const b = await t.until(async () => { const x = await acc(); return x.rules === 'cpred' && x.torch === rgb('#4fd6ff') && x; }, 3000, 'the Cyberpunk RED campaign picked: its colours (a 0.7 s fade)');
      t.eq([b.torch, b.screen, !!t.store.cur], [rgb('#4fd6ff'), 'home', false], 'cyan in the menu, and nothing was opened for it');
      await t.shot(t.gm(), 'menu-cpred');
      await t.clickSel(`.hm-slot[data-id="${other}"]`);
      await t.until(async () => { const x = await acc(); return x.rules !== 'cpred' && x; }, 3000, 'and back');
      t.handle('campaign.delete', { id: other });
    } finally {
      await t.openDemo(); // (back to the maps of the campaign this area works in)
      await red(t, false);
      t.handle('edit.open', { id: own }); await t.send(own);
    }
  });

  // (audit YJ33) another game: the jack-in points rest, a hotbar spell of another game changes nothing, each game keeps its dice
  area.quick('Switching the game: jack-in points rest outside Cyberpunk RED and come back; each game keeps its own dice in hand', async (t) => {
    await red(t, true);
    const jacks = () => t.g(`document.querySelectorAll('.sv-mark.kind-jack').length`);
    const dice = async () => { await t.g(`Play.TB.openPanel('dice')`); await sleep(250); const p = await t.g(`JSON.stringify(Play.ui.dice.pool)`); await t.g(`Play.Floats.hide('dice')`); return p; };
    try {
      await t.cmd('mark.add', { mapId: own, kind: 'jack', x: 3, y: 3 });
      await t.until(async () => (await jacks()) >= 1, 3000, 'a jack-in point under RED');
      await dice(); await t.g(`Play.ui.dice.pool = { 10: 3 }`);
      await red(t, false);
      await t.until(async () => (await jacks()) === 0, 3000, 'no jack icons under another game');
      await dice(); await t.g(`Play.ui.dice.pool = { 6: 2 }`);
      await red(t, true);
      await t.until(async () => (await jacks()) >= 1, 3000, 'back under RED: they return');
      t.eq(await dice(), '{"10":3}', 'RED: its own 3d10 again');
      await red(t, false);
      t.eq(await dice(), '{"6":2}', 'back in the other game: 2d6 still in hand');
    } finally {
      for (const m of t.L().marks.filter((x) => x.kind === 'jack')) await t.cmd('mark.remove', { mapId: own, id: m.id });
      await red(t, false);
    }
  });

  area.quick('Netrun here… is under Place on the Here wheel only under Cyberpunk RED, and opens the Netrun panel', async (t) => {
    // (9 Dec 2026: the map's wheel holds only what plays on the map; Netrun here… went under Place, beside Security)
    const place = async () => {
      t.gm().webContents.focus(); await t.key('V');
      const vp = await t.viewport();
      await t.click(vp.x + vp.w * 0.45, vp.y + vp.h * 0.5, 'right');
      await t.until(() => t.g(`!!document.querySelector('#radial.on')`), 3000, 'the wheel');
      await t.clickText('.radial-item', 'Place');
      await t.sleep(400);
      const arc = await t.g(`[...document.querySelectorAll('.radial-item.arc > span:not(.radial-thumb)')].map((s) => s.textContent)`);
      if (!arc.includes('More …')) return arc;
      await t.clickText('.radial-item.arc', 'More');
      return [...arc, ...(await t.until(() => t.menu(), 3000, 'More …'))];
    };
    const shut = async () => { await t.key('Escape'); await t.key('Escape'); await t.g(`(() => { const m = document.getElementById('menu'); if (m) m.classList.remove('on'); const c = document.querySelector('#radial .radial-center'); if (c) c.click(); })()`); await t.sleep(200); };
    try {
      await red(t, false);
      t.ok(!(await place()).includes('Netrun here…'), 'not under D&D');
      await shut();
      await red(t, true);
      const got = await place();
      t.has(got, 'Netrun here…', 'under Cyberpunk RED, under Place');
      t.has(got, 'Tactical', 'Tactical beside it'); // (audit YJ27: the rail's name)
      const n0 = t.L().marks.filter((m) => m.kind === 'jack').length;
      if (await t.g(`!!document.querySelector('#menu.on')`)) await t.menuPick('Netrun here…'); else await t.clickText('.radial-item.arc', 'Netrun here…');
      await t.until(() => t.L().marks.filter((m) => m.kind === 'jack').length === n0 + 1, 3000, 'a jack-in point');
      const j = t.L().marks.filter((m) => m.kind === 'jack').pop();
      t.eq([j.hidden, j.runner, j.floor, j.floors.length], [true, null, 1, 6], 'hidden from the table, no runner, six floors rolled');
      t.ok(j.floors.every((f) => ['empty', 'password', 'file', 'control', 'ice'].includes(f.k)) && j.floors.some((f) => f.k === 'ice') && j.floors.some((f) => f.k === 'control'), 'what the floors hold (at least one Black ICE and one Control Node)', j.floors);
      t.has((await t.panels()).map((p) => p.id), 'netrun', 'the Netrun panel');
      t.eq(await t.count('.net-row'), 6, 'a row for each floor');
      // (7 Dec 2026, the menu of mock-up A) the rail waits for a runner; then Meatspace, Netspace and the lift work on it
      const J = () => t.L().marks.find((m) => m.id === j.id);
      t.eq(await t.g(`[...document.querySelectorAll('.net-rail .net-space')].map((b) => b.disabled)`), [true, true], 'no runner yet: Meatspace and Netspace wait');
      const k = t.L().grid && t.L().grid.size ? t.L().grid.size : 1;
      if (!t.L().layers.some((l) => l.role === 'token')) await t.cmd('layer.add', { mapId: own, path: t.pic('tokens', /Goblin/i), role: 'token', x: 9.5 * k, y: 7.5 * k, size: 1 });
      const tok = t.L().layers.find((l) => l.role === 'token');
      await t.cmd('mark.update', { mapId: own, id: j.id, runner: tok.id });
      await t.until(() => t.g(`document.querySelectorAll('.net-runner:not(.add)').length === 1 && document.querySelector('.net-fl').textContent === '1'`), 3000, 'the runner in the panel');
      // (audit YJ8) what the NET needs on the TV is made now, while nothing of it shows, not on the first Netspace frame
      t.ok(await t.until(async () => { const n = await net(t); return n && n.warm >= 1; }, 4000, 'the NET made ready on the TV'), 'the NET is made ready before Netspace', await net(t));
      await t.clickSel('.net-lift .icon-btn[aria-label="Floor down"]');
      await t.until(() => J().floor === 2, 3000, 'the lift');
      t.eq(await t.g(`document.querySelector('.net-fl').textContent`), '2', 'the lift shows the floor');
      await t.clickSel('.net-rail .net-space.net');
      await t.until(() => J().view === true && !J().meat, 3000, 'Netspace');
      t.ok(await t.until(() => t.g(`document.querySelector('.net-rail .net-space.net').classList.contains('on')`), 3000, 'Netspace lit'), 'Netspace: the NET on the table');
      await t.clickSel('.net-rail .net-space:not(.net)');
      await t.until(() => J().meat === true, 3000, 'Meatspace');
      // a floor's room folds out beside the panel
      const ci = j.floors.findIndex((f) => f.k === 'control');
      await t.clickSel(`.net-row[data-i="${ci}"] .net-k`);
      const card = await t.until(() => t.g(`(() => { const c = document.querySelector('.fp[data-id="netrun"] > .net-flywrap > .net-fly'); return c ? { slide: c.classList.contains('slide'), anim: getComputedStyle(c).animationName, runs: (c.querySelector('.net-runs .seg-btn.on') || {}).textContent, dv: (c.querySelector('.net-dv .seg-btn.on') || {}).textContent } : null; })()`), 3000, 'the room');
      t.ok(card.slide && /os-fly-out|net-fly-out-l/.test(card.anim), 'the room slides out from behind the panel, as the cards of Effects and Draw do', card);
      t.eq([card.runs, card.dv], ['Everything', '8'], 'a Control Node: runs everything, DV 8 (Standard)');
      await sleep(500);
      const side = await t.g(`(() => { const p = document.querySelector('.fp[data-id="netrun"]').getBoundingClientRect(); const r = document.querySelector('.net-fly').getBoundingClientRect(); const c = document.querySelector('.net-fly'); const left = c.parentElement.classList.contains('left'); const cs = getComputedStyle(c); return { beside: r.left >= p.right - 1 || r.right <= p.left + 1, inside: r.bottom <= innerHeight + 1 && r.top >= 0, gap: Math.round(Math.min(Math.abs(r.left - p.right), Math.abs(p.left - r.right)) * 10) / 10, edge: left ? cs.borderRightWidth : cs.borderLeftWidth, within: r.top >= p.top && r.bottom <= p.bottom + 1 }; })()`);
      t.ok(side.beside && side.inside, 'it stands beside the panel, on the screen', side);
      t.ok(side.gap <= 1 && side.edge === '0px' && side.within, 'joined to the panel: no gap, no frame on the joining side, within the height of the panel', side);
      await t.clickText('.net-dv .seg-btn', '12');
      await t.until(() => J().floors[ci].dv === 12, 3000, 'DV 12');
      await t.clickSel('.net-fly .ctl-toggle .switch');
      await t.until(() => J().floors[ci].done === true, 3000, 'taken over');
      t.eq(await t.count(`.net-row[data-i="${ci}"] .net-st`), 1, 'taken over: the floor\'s row shows it');
      await t.shot(t.gm(), 'netrun-menu');
      await t.clickSel('.net-types .tile[data-k="ice"]');
      const ice = await t.until(() => t.g(`(() => { const c = document.querySelector('.net-fly'); const o = c && c.querySelector('.net-rez output'); return o ? { rez: o.textContent, stat: c.querySelector('.net-stat').textContent } : null; })()`), 3000, 'Black ICE');
      t.ok(ice.rez === '20' && /PER 6/.test(ice.stat), 'made Black ICE: a Hellhound with its numbers and REZ 20', ice);
      await t.clickSel('.net-rez .icon-btn[aria-label="REZ down"]');
      await t.until(() => J().floors[ci].rez === 19, 3000, 'REZ 19');
      await t.shot(t.gm(), 'netrun-menu-ice');
      await t.clickSel('.net-fly .os-fly-head .icon-btn[aria-label="Close"]');
      await t.until(() => t.g(`!document.querySelector('.fp[data-id="netrun"] > .net-flywrap')`), 3000, 'the room folds back in');
      // folded: Meatspace and Netspace alone, the floor on Netspace
      await t.clickSel('.fp[data-id="netrun"] .fp-fold');
      const mini = await t.g(`(() => { const p = document.querySelector('.fp[data-id="netrun"]'); const m = p.querySelector(':scope > .net-mini'); return { w: p.offsetWidth, shown: getComputedStyle(m).display !== 'none', btns: [...m.querySelectorAll('.net-space')].map((b) => b.textContent.trim()) }; })()`);
      t.ok(mini.shown && mini.w < 110 && mini.btns.length === 2 && mini.btns[0] === 'Meatspace' && mini.btns[1] === 'Netspace2', 'folded: Meatspace and Netspace alone, the floor on Netspace', mini);
      await t.shot(t.gm(), 'netrun-menu-folded');
      await t.clickSel('.fp[data-id="netrun"] .fp-fold');
      // 6 Dec 2026 (Glinn): Jack out is a tile in the rail, as big as Netspace, and takes out the picked runner only
      await t.cmd('layer.add', { mapId: own, path: t.pic('tokens', /Goblin/i), role: 'token', x: tok.x, y: tok.y + 2 * k, size: 1 });
      const b = t.L().layers.filter((l) => l.role === 'token' && l.id !== tok.id).pop();
      await t.cmd('mark.update', { mapId: own, id: j.id, runner: b.id });
      await t.until(() => t.g(`document.querySelectorAll('.net-runner:not(.add)').length === 2`), 3000, 'two runners in the panel');
      const jo = await t.g(`(() => { const a = document.querySelector('.net-rail .net-jackout'); const n = document.querySelector('.net-rail .net-space.net'); return { text: a.textContent.trim(), w: a.offsetWidth, h: a.offsetHeight, nw: n.offsetWidth, nh: n.offsetHeight, old: !!document.querySelector('.net-out'), on: document.querySelector('.net-runner.on').dataset.id }; })()`);
      t.ok(jo.text === 'Jack out' && jo.w === jo.nw && jo.h >= jo.nh && !jo.old && jo.on === b.id, 'Jack out: a tile in the rail with its name, as big as Netspace', jo);
      await t.shot(t.gm(), 'netrun-menu-jackout');
      await t.clickSel('.net-rail .net-jackout');
      await t.until(() => J().runners.length === 1, 3000, 'one runner out');
      t.eq([J().runners.length, J().runners[0].id, J().runner], [1, tok.id, tok.id], 'it takes out the picked runner only: the other stays jacked in');
      await t.cmd('layer.remove', { mapId: own, id: b.id }).catch(() => {});
      await t.cmd('mark.update', { mapId: own, id: j.id, runner: null });
      t.eq(await t.t(`document.querySelectorAll('.sv-mark.kind-jack').length`), 0, 'the TV never shows the jack-in point itself');
    } finally { await red(t, false); }
  });

  area.deep('several runners in one architecture, each on a floor of their own; in Meatspace the table shows the map; a room\'s DV, state, REZ and handout stay with the GM', async (t) => {
    await red(t, true);
    try {
      const { id, tok, k } = await jackIn(t);
      await t.cmd('layer.add', { mapId: own, path: t.pic('tokens', /Goblin/i), role: 'token', x: tok.x, y: tok.y + 2 * k, size: 1 });
      const b = t.L().layers.filter((l) => l.role === 'token' && l.id !== tok.id).pop();
      const J = () => t.L().marks.find((m) => m.id === id);
      await t.cmd('mark.update', { mapId: own, id, floor: 3 });
      await t.cmd('mark.update', { mapId: own, id, runner: b.id });
      t.eq([J().runner, J().floor, J().runners.map((r) => r.floor)], [b.id, 1, [3, 1]], 'a second runner jacks in at the top; the first stays on floor 3');
      await t.cmd('mark.update', { mapId: own, id, who: tok.id, floor: 5 });
      t.eq([J().floor, J().runners.map((r) => r.floor)], [1, [5, 1]], 'the other runner moved by name; the one followed stays');
      await t.cmd('mark.update', { mapId: own, id, runner: tok.id });
      t.eq([J().runner, J().floor, J().runners.length], [tok.id, 5, 2], 'back to the first: on its own floor');
      await t.cmd('mark.update', { mapId: own, id, view: true });
      let d = await t.until(async () => { const x = await net(t); return x && x.active && x; }, 5000, 'the NET');
      await t.cmd('mark.update', { mapId: own, id, meat: true });
      d = await t.until(async () => { const x = await net(t); return x && !x.active && x; }, 5000, 'Meatspace');
      t.ok(d.on && !d.active, 'Meatspace: still jacked in, the table shows the map', d);
      await t.cmd('mark.update', { mapId: own, id, meat: false });
      await t.until(async () => { const x = await net(t); return x && x.active; }, 5000, 'Netspace again');
      await t.cmd('mark.update', { mapId: own, id, diff: 'advanced' });
      t.ok(J().floors.filter((f) => ['password', 'file', 'control'].includes(f.k)).every((f) => f.dv === 12) && J().floors.filter((f) => f.k === 'ice' || f.k === 'empty').every((f) => !('dv' in f)), 'Advanced: DV 12 on every password, file and control node, none on the others', J().floors);
      { // (audit YJ9) a DV set by hand on one floor stays when the difficulty changes; the floors at the old DV follow
        const f2 = J().floors.map((f) => ({ ...f })); const hand = f2.findIndex((f) => ['password', 'file', 'control'].includes(f.k)); f2[hand].dv = 10;
        await t.cmd('mark.update', { mapId: own, id, floors: f2 });
        await t.cmd('mark.update', { mapId: own, id, diff: 'basic' });
        t.ok(J().floors[hand].dv === 10 && J().floors.every((f, i) => i === hand || !['password', 'file', 'control'].includes(f.k) || f.dv === 6), 'Basic: the floor set to DV 10 by hand stays, the others follow to 6', J().floors);
        await t.cmd('mark.update', { mapId: own, id, diff: 'advanced' });
      }
      const fl = J().floors.map((f) => ({ ...f })); fl[0].done = true; fl[1].hand = 'C:/x/Payroll list.png'; fl[1].handName = 'Payroll list'; fl[3].rez = 7;
      await t.cmd('mark.update', { mapId: own, id, floors: fl });
      t.eq([J().floors[0].done, J().floors[1].handName, J().floors[3].rez], [true, 'Payroll list', 7], 'a password cracked, a file with a handout, a Black ICE\'s REZ: kept on the point');
      const sh = await t.g(`JSON.stringify(NETRUN.shown(${JSON.stringify(J())}))`);
      t.ok(!/"dv"|"done"|"hand|"rez"|Payroll/.test(sh) && /"k":"file"/.test(sh), 'what goes to the table and the phones: no DV, no state, no REZ, never a file\'s handout', sh);
      await t.cmd('mark.update', { mapId: own, id, out: tok.id });
      t.eq([J().runner, J().floor, J().runners.length], [b.id, 1, 1], 'one jacks out: the other is followed');
      await t.cmd('mark.update', { mapId: own, id, out: b.id });
      t.eq([J().runner, J().runners.length, J().floor, !!J().floors[0].done], [null, 0, 1, true], 'the last one out ends the run; what was cracked stays (audit YJ21)');
      await t.cmd('mark.update', { mapId: own, id, reset: true });
      t.eq(!!J().floors[0].done, false, 'Reset the run: the next starts fresh');
      await t.cmd('layer.remove', { mapId: own, id: b.id }).catch(() => {});
    } finally { await red(t, false); }
  });

  area.deep('the NET grows from the jack-in point floor by floor, and shows what each floor holds', async (t) => {
    await red(t, true);
    try {
      const { id } = await jackIn(t);
      await sleep(900);
      let d = await net(t);
      t.ok(d && d.on && !d.active && d.cable && d.gl === 'off' && d.ind === 0, 'jacked in, not the runner\'s turn: the glow and the cable, no NET', d);
      await t.cmd('mark.update', { mapId: own, id, view: true });
      const rads = []; const seen = []; const second = []; let first = null;
      for (let f = 1; f <= 7; f++) {
        await t.cmd('mark.update', { mapId: own, id, floor: f });
        await sleep(f === 1 ? 2200 : f >= 5 ? 2500 : 1700); // (the ring of a floor change takes 1.4 s across a bubble, 2.2 s across the whole map)
        d = await net(t);
        t.ok(d.active && d.gl === 'on' && d.hidden && d.ind === 2 && d.floor === f, `floor ${f}: the NET on the TV, the indicator on both sides`, d);
        rads.push(d.rad); seen.push(d.texture || (d.ice && d.ice.kind) || '-'); second.push(d.second);
        if (f === 1) first = { light: await t.t(`getComputedStyle(document.querySelector('.sv-light')).opacity`), mask: await t.t(`document.querySelector('.sv-light').style.maskImage.includes('radial-gradient')`), part: d.mask, wet: await t.t(`['.sv-wet', '.sv-secg'].every((s) => document.querySelector(s).style.maskImage.includes('radial-gradient'))`) };
      }
      t.ok(first.light === '1' && first.mask && first.part >= 6 && first.wet, 'floor 1: outside the bubble the light, the weather, the mirror of a wet floor and the security cones stay (a hole where the NET is)', first);
      t.ok(second[0] === 0 && second[1] === 0 && second[2] > 0 && second[2] < second[3] && second[4] > 0.35 && second[4] < 0.65 && second[6] > 0.75, 'the second colour takes the grid part by part, half of it on floor 5', second);
      t.ok(rads[0] < rads[1] && rads[1] < rads[2] && rads[2] < rads[3] && rads[3] < rads[4] && rads[4] === rads[6], 'it reaches further each floor, the whole map from floor 5', rads);
      t.eq(seen, ['password', 'file', 'control', 'hellhound', '-', 'asp', 'file'], 'what each floor showed');
      t.ok(await t.t(`getComputedStyle(document.querySelector('.sv-light')).opacity === '0'`), 'the light steps aside for the NET');
      // (8 Dec 2026, Glinn: Neon fog's flares and the security cones stayed in Netspace) they step aside too, on both screens
      t.ok(await t.t(`['.sv-wet', '.sv-secg'].every((s) => getComputedStyle(document.querySelector(s)).opacity === '0')`), 'the mirror of a wet floor (Neon fog) and the cones and car lights too');
      const pips = await t.t(`[...document.querySelector('.sv-net-ind.near').querySelectorAll('.sv-net-pip')].map((p) => p.className.replace('sv-net-pip ', ''))`);
      t.eq(pips.length, 7, 'seven floors in the indicator');
      t.ok(/cur/.test(pips[6]) && /past/.test(pips[0]), 'the current floor and the ones above it', pips);
      t.ok(await t.t(`(() => { const i = document.querySelector('.sv-net-ind.near'); const p = i.querySelector('.sv-net-pip'); return /opacity/.test(getComputedStyle(i).transitionProperty) && parseFloat(getComputedStyle(p).transitionDuration) > 0; })()`), 'the strip fades and the lit pip moves softly (audit YJ30)');
    } finally { await red(t, false); }
  });

  // 6 Dec 2026 (Glinn): a floor change no longer tears the NET and grows it again from nothing. A ring goes out from
  // the point; the floor before stays outside it until the ring has passed
  area.deep('a floor change keeps the NET standing: a ring goes out from the point, the floor before outside it, the bubble grows or shrinks from the size it has', async (t) => {
    await red(t, true);
    try {
      const { id } = await jackIn(t);
      await t.cmd('mark.update', { mapId: own, id, view: true });
      await t.cmd('mark.update', { mapId: own, id, floor: 2 }); await sleep(2600);
      const before = await net(t);
      t.ok(before.active && before.floor === 2 && before.ring === null && before.passes === 1, 'at rest: no ring, the map drawn once', before);
      const watch = async (ms) => { const seen = []; const t0 = Date.now(); while (Date.now() - t0 < ms) { const d = await net(t); seen.push({ ring: d.ring, rad: d.rad, passes: d.passes, from: d.ringFrom, floor: d.floor }); await sleep(50); } return seen; };
      await t.cmd('mark.update', { mapId: own, id, floor: 3 });
      let mid = (await watch(1250)).filter((x) => x.ring !== null);
      t.ok(mid.length >= 3 && mid.every((x) => x.passes === 2 && x.from === 2 && x.floor === 3), 'going down: the floor before and the new one are both drawn, a ring between them', mid);
      t.ok(mid.every((x) => x.rad >= before.rad - 0.01), 'the bubble never falls back to nothing: it grows from the size it had', { before: before.rad, rads: mid.map((x) => x.rad) });
      t.ok(mid.every((x, i) => !i || x.ring >= mid[i - 1].ring), 'the ring only goes outward', mid.map((x) => x.ring));
      await sleep(700);
      const three = await net(t);
      t.ok(three.ring === null && three.passes === 1 && three.rad > before.rad, 'afterwards the new floor alone, reaching further', three);
      await t.cmd('mark.update', { mapId: own, id, floor: 2 });
      mid = (await watch(1250)).filter((x) => x.ring !== null);
      t.ok(mid.length >= 3 && mid.every((x) => x.passes === 2 && x.from === 3 && x.rad <= three.rad + 0.01 && x.rad >= before.rad - 0.01), 'going up: the bubble shrinks from the size it had, never below the new floor', { from: three.rad, to: before.rad, rads: mid.map((x) => x.rad) });
      await sleep(700);
      await t.cmd('mark.update', { mapId: own, id, floor: 4 }); await sleep(1900);
      const four = await net(t);
      await t.cmd('mark.update', { mapId: own, id, floor: 5 }); await sleep(650);
      await t.shot(t.tv(), 'net-ring-4-5');
      const d45 = await net(t);
      t.ok(d45.ring !== null && d45.passes === 2 && d45.ringFrom === 4 && d45.rad > before.rad, 'floor 4 to 5: the ring carries the NET out over the whole map', { ring: d45.ring, rad: d45.rad, four: four.rad, from: d45.ringFrom, passes: d45.passes });
      await sleep(2300);
      await t.cmd('mark.update', { mapId: own, id, floor: 6 }); await sleep(700);
      await t.shot(t.tv(), 'net-ring-5-6');
      const d56 = await net(t);
      t.ok(d56.ring !== null && d56.passes === 2 && d56.ringFrom === 5, 'floor 5 to 6: the whole map stays, the ring carries the new colour across it', d56);
      await sleep(2300);
      const six = await net(t);
      t.ok(six.ring === null && six.passes === 1 && six.floor === 6, 'and it ends', six);
    } finally { await red(t, false); }
  });

  area.deep('a floor not yet reached is "?" on the TV until the GM reveals it', async (t) => {
    await red(t, true);
    try {
      const { id } = await jackIn(t, [{ k: 'password' }, { k: 'file' }, { k: 'ice', ice: 'giant' }]);
      await t.cmd('mark.update', { mapId: own, id, view: true });
      const kinds = () => t.t(`[...document.querySelectorAll('.sv-net-ind.near .sv-net-pip')].map((p) => (p.className.match(/k-(\\w+)/) || [])[1])`);
      t.eq(await t.until(async () => { const k = await kinds(); return k.length === 3 && k; }, 3000, 'the indicator'), ['password', 'unknown', 'unknown'], 'floor 1 known, the rest "?"');
      const fl = t.L().marks.find((m) => m.id === id).floors.map((x) => ({ ...x })); fl[2].seen = true;
      await t.cmd('mark.update', { mapId: own, id, floors: fl });
      t.eq(await t.until(async () => { const k = await kinds(); return k[2] === 'ice' && k; }, 3000, 'the reveal'), ['password', 'unknown', 'ice'], 'floor 3 revealed');
    } finally { await red(t, false); }
  });

  area.deep('Black ICE breaks once, and the sounds of the NET play', async (t) => {
    await red(t, true);
    try {
      const s0 = (await t.sound()).net.length; let snd = null;
      const { id } = await jackIn(t, [{ k: 'ice', ice: 'kraken' }, { k: 'file' }, { k: 'empty' }, { k: 'empty' }, { k: 'empty' }, { k: 'file' }, { k: 'empty' }, { k: 'empty' }, { k: 'empty' }, { k: 'empty' }, { k: 'empty' }, { k: 'file' }]);
      snd = await t.sound();
      t.ok(snd.gains.lp >= 10000, 'floor 1: the map heard clearly', snd.gains);
      await t.cmd('mark.update', { mapId: own, id, view: true });
      await sleep(1600);
      let d = await net(t);
      t.eq(d.ice, { kind: 'kraken', dead: false, u: 0 }, 'the Black ICE stands there');
      snd = await t.sound();
      t.ok(snd.tracks.some((x) => x.key === 'net:iceidle' && x.playing), 'its sound loops', snd.tracks.map((x) => x.key));
      const fl = t.L().marks.find((m) => m.id === id).floors.map((x) => ({ ...x })); fl[0].dead = true;
      await t.cmd('mark.update', { mapId: own, id, floors: fl });
      await sleep(2000);
      d = await net(t);
      t.eq(d.ice, { kind: 'kraken', dead: true, u: 1 }, 'broken: it flew apart and is gone');
      await t.cmd('mark.update', { mapId: own, id, floor: 6 });
      await sleep(1500);
      snd = await t.sound();
      const heard = snd.net.slice(s0);
      for (const want of ['jackin', 'icedeath', 'glitch']) t.has(heard, want, 'the short sounds');
      t.ok(snd.tracks.some((x) => x.key === 'net:drone' && x.playing) && !snd.tracks.some((x) => x.key === 'net:iceidle'), 'the deep floor drones, the broken ICE is quiet', snd.tracks.map((x) => x.key));
      t.ok(snd.gains.lp <= 200 && snd.gains.world > 0.3 && snd.gains.world < 0.6, 'floor 6: the map as through a wall, only the bass', snd.gains);
      await t.cmd('mark.update', { mapId: own, id, floor: 8 });
      await sleep(2000);
      snd = await t.sound();
      t.ok(snd.tracks.some((x) => x.key === 'net:techno' && x.playing) && snd.gains.world < 0.15, 'floor 8: the techno, the music at a tenth', snd);
      await t.cmd('mark.update', { mapId: own, id, floor: 10 });
      await sleep(2000);
      snd = await t.sound();
      t.ok(snd.tracks.some((x) => x.key === 'net:technodeep' && x.playing) && !snd.tracks.some((x) => x.key === 'net:techno'), 'floor 10: the slower techno', snd.tracks.map((x) => x.key));
      await t.cmd('mark.update', { mapId: own, id, floor: 12 });
      await sleep(2200);
      snd = await t.sound();
      t.ok(snd.gains.world < 0.05 && !snd.tracks.some((x) => x.key === 'net:hum'), 'floor 12: the map gone, no hum', snd);
      t.ok(snd.tracks.some((x) => x.key === 'net:drone' && x.playing) && snd.tracks.some((x) => x.key === 'net:whisper' && x.playing), 'floor 12: the undertone and the whispers', snd.tracks.map((x) => x.key));
      await t.cmd('mark.update', { mapId: own, id, runner: null });
      await sleep(2500);
      snd = await t.sound();
      t.has(snd.net.slice(s0), 'jackout', 'jacked out');
      t.ok(snd.gains.world > 0.95 && snd.gains.lp >= 20000 && !snd.tracks.some((x) => x.key.startsWith('net:')), 'the map sounds as before', snd);
      t.eq((await net(t)).on, false, 'nothing of the NET left on the TV');
    } finally { await red(t, false); }
  });

  area.deep('in a fight the NET shows only on the runner\'s turn', async (t) => {
    await red(t, true);
    try {
      const { tok } = await jackIn(t);
      t.handle('init.start', { mapId: own, list: [{ name: 'Runner', init: 15, tokens: [tok.id] }, { name: 'Ogre', init: 5 }] });
      const a = await t.until(async () => { const d = await net(t); return d && d.active && d.gl === 'on' && d.hidden && d; }, 4000, 'the NET on the runner\'s turn');
      t.ok(a.hidden && a.ind === 2, 'the NET and its indicator', a);
      t.handle('init.next', {});
      const b = await t.until(async () => { const d = await net(t); return d && !d.active && !d.hidden && d; }, 4000, 'meatspace on the next turn');
      t.ok(b.cable && b.ind === 0, 'the glow and the cable stay, the indicator goes', b);
      t.handle('init.end', {});
    } finally { await red(t, false); }
  });

  area.deep('in the NET the walls glow with data running along, lines to what a Control Node runs, glitch squares on 8, a freeze on 10, flowing shapes, a skull and error messages on 12, glitches now and then, lights are nodes, the runner stands out, the others ringed', async (t) => {
    await red(t, true);
    const added = { walls: [], fx: [], tok: null };
    try {
      const { id, tok, k } = await jackIn(t, [{ k: 'password' }, { k: 'file' }, { k: 'empty' }, { k: 'empty' }, { k: 'empty' }, { k: 'empty' }, { k: 'empty' }, { k: 'empty' }, { k: 'empty' }, { k: 'empty' }, { k: 'empty' }, { k: 'file' }]);
      const S = (a) => a.map((v) => v * k);
      added.walls = (await t.cmd('wall.add', { mapId: own, segs: [S([3, 3, 16, 3]), S([16, 3, 16, 12]), S([16, 12, 10, 12]), S([8, 12, 3, 12]), S([3, 12, 3, 3])] })).walls;
      const door = (await t.cmd('wall.add', { mapId: own, segs: [S([10, 12, 8, 12])], door: 1 })).walls; added.walls.push(...door);
      added.fx.push((await t.cmd('fx.add', { mapId: own, kind: 'light', preset: 'lantern', x: 13.5 * k, y: 5.5 * k, bright: 20, dim: 40 })).selected);
      await t.cmd('layer.add', { mapId: own, path: t.pic('tokens', /Goblin/i), role: 'token', x: 5.5 * k, y: 5.5 * k, size: 1 });
      added.tok = t.L().layers.filter((l) => l.role === 'token').pop().id;
      const fl0 = t.L().marks.find((x) => x.id === id).floors.map((x) => ({ ...x })); fl0[0] = { k: 'control', links: [`w:${door[0]}`, `f:${added.fx[0]}`, `t:${added.tok}`] };
      await t.cmd('mark.update', { mapId: own, id, floors: fl0 });
      await t.cmd('mark.update', { mapId: own, id, view: true });
      let d = await t.until(async () => { const x = await net(t); return x && x.hidden && x.walls && x.packets >= 3 && x.dimmed >= 1 && x; }, 5000, 'the NET with its walls, grown');
      const g0 = d.glitches;
      t.eq([d.walls, d.doors, d.fade, d.runner, d.glitch], [5, 1, 1, tok.id, 0], 'five walls and a door, bright on floor 1, the runner ringed, no glitch up here', d);
      t.ok(d.packets >= 3, 'data running along the walls inside the bubble', d.packets);
      t.ok(d.lights >= 1, 'the light a node', d.lights);
      const look = () => t.t(`[...document.querySelectorAll('.sv-token')].map((e) => [e.dataset.id, e.classList.contains('sv-net-runner'), getComputedStyle(e.querySelector('.sv-token-pic')).opacity])`);
      let L = await look();
      t.ok(L.some(([i, r, o]) => i === tok.id && r && o === '1') && L.some(([i, r, o]) => i === added.tok && !r && +o < 0.6), 'the runner as he is, the others dimmed', L);
      t.ok(d.rings >= 1 && d.dimmed === 1, 'the other token ringed in the NET', [d.rings, d.dimmed]);
      t.eq([d.lines, d.lanes], [3, 3], 'a line to each thing the Control Node runs (the door, the light, the token), each on its own lane', d);
      // nothing picked: the Control Node runs every door, light and Security marker (not the tokens)
      await t.cmd('mark.update', { mapId: own, id, floors: fl0.map((x, i) => (i ? x : { k: 'control', links: [] })) });
      d = await t.until(async () => { const x = await net(t); return x && x.lines === 2 && x; }, 3000, 'the lines of a Control Node with nothing picked');
      t.eq([d.lines, d.lanes], [2, 2], 'nothing picked: a line to the door and the light', d);
      await t.cmd('mark.update', { mapId: own, id, floors: fl0 });
      await t.until(async () => (await net(t)).lines === 3, 3000, 'the picked links again');
      // the packets move
      const shot = async () => { const im = await t.tv().webContents.capturePage(); return im.toBitmap(); };
      const a = await shot(); await sleep(400); const b = await shot();
      let diff = 0; for (let i = 0; i < a.length; i += 16) diff += Math.abs(a[i] - b[i]); t.ok(diff > 0, 'something moves on the walls');
      await t.cmd('mark.update', { mapId: own, id, floor: 8 });
      d = await t.until(async () => { const x = await net(t); return x && x.floor === 8 && x.second > 0 && x; }, 4000, 'floor 8');
      t.ok(d.fade === 1 && !d.alarm && d.second > 0.9 && d.second < 1, 'floor 8: red with a little blue left, no alarm', d);
      t.ok(await t.t(`getComputedStyle(document.querySelector('.sv-net-ind.near .sv-net-crit')).animationName === 'none'`), 'floor 8: CRITICAL does not pulse');
      d = await t.until(async () => { const x = await net(t); return x && x.gone > 0 && x.pushed > 0 && x; }, 4000, 'glitch squares on floor 8');
      const gone0 = d.gone; await sleep(1500);
      t.ok(gone0 > 0 && d.pushed > 0, 'floor 8: whole squares are missing, others pushed aside', [d.gone, d.pushed]);
      t.ok(await t.t(`!!document.querySelector('.sv-net-ind.near.red .sv-net-crit')`), 'floor 8: CRITICAL on the indicator');
      await t.cmd('mark.update', { mapId: own, id, floor: 10 });
      d = await t.until(async () => { const x = await net(t); return x && x.floor === 10 && x.frozen && x; }, 9000, 'a third of the screen frozen on floor 10');
      t.ok(d.frozen && d.freezes >= 1 && d.gone > 0, 'floor 10: now and then a third of the screen stands still', [d.frozen, d.freezes, d.gone]);
      await t.cmd('mark.update', { mapId: own, id, floor: 11 });
      d = await t.until(async () => { const x = await net(t); return x && x.floor === 11 && x.gone > 0 && x; }, 4000, 'floor 11');
      t.ok(d.gone > 0 && d.flow > 0 && d.lines === 3, 'floor 11: glitch squares in the shapes, the lines stay', d);
      await t.cmd('mark.update', { mapId: own, id, floor: 12 });
      d = await t.until(async () => { const x = await net(t); return x && x.floor === 12 && x; }, 4000, 'floor 12');
      t.ok(d.fade < 0.5 && d.walls === 5 && d.flow > 0 && d.gone === 0, 'floor 12: the walls faint, flowing shapes, no glitch squares', d);
      d = await t.until(async () => { const x = await net(t); return x && x.skulls >= 1 && x; }, 9000, 'a skull on floor 12');
      t.ok(d.skulls >= 1, 'floor 12: a skull comes in the shapes', d.skulls);
      d = await t.until(async () => { const x = await net(t); return x && x.errors >= 1 && x; }, 5000, 'an error message on floor 12');
      t.ok(d.errors >= 1 && d.lines === 3, 'floor 12: error messages come up, the lines stay', [d.errors, d.lines]);
      await sleep(2500); await t.shot(t.tv(), 'net-floor12');
      d = await t.until(async () => { const x = await net(t); return x && x.glitch > 0 && x; }, 12000, 'a glitch on floor 12');
      t.ok(d.glitches > g0 && d.glitch > 0, 'now and then a glitch', d);
      await t.cmd('wall.update', { mapId: own, id: door[0], open: true });
      await sleep(400);
      t.eq((await net(t)).doors, 1, 'the open door still drawn');
      // (6 Dec 2026) a light the runner carries is a small node on the token's rim, not on the token; a placed area
      // is an outline with a warning sign on the TV, its picture gone there; the GM's screen keeps the picture
      const rt = t.L().layers.find((l) => l.id === tok.id);
      await t.cmd('mark.update', { mapId: own, id, floor: 6 });
      added.fx.push((await t.cmd('fx.add', { mapId: own, kind: 'light', preset: 'lantern', x: rt.x, y: rt.y, bright: 10, dim: 20, attachTo: tok.id })).selected);
      const area = (await t.cmd('spell.add', { mapId: own, name: 'Fire', shape: 'cube', size: 15, skin: 'fire', x: rt.x + 2 * k, y: rt.y + 3 * k, mode: 'stay' })).selected; added.spell = area;
      d = await t.until(async () => { const x = await net(t); return x && x.floor === 6 && x.carried === 1 && x.areas === 1 && x; }, 5000, 'the carried light and the area in the NET');
      t.eq([d.carried, d.areas], [1, 1], 'floor 6: the light of the runner on the rim of the token, the area an outline with a sign', d);
      const op = (w) => w(`getComputedStyle(document.querySelector('.sv-spell')).opacity`);
      await t.until(async () => (await op(t.t)) === '0', 3000, 'the picture of the area gone on the TV');
      t.eq([await op(t.t), await op(t.g)], ['0', '1'], 'the picture of the area is gone on the TV, the GM keeps it');
      await sleep(600); await t.shot(t.tv(), 'net-area-light');
      await t.cmd('mark.update', { mapId: own, id, floor: 2 });
      await t.until(async () => (await net(t)).floor === 2 && (await op(t.t)) === '1', 4000, 'floor 2: the bubble');
      t.ok(await t.t(`!!document.querySelector('.sv-spell').style.maskImage`), 'floor 2: the picture of the area stays outside the bubble (a hole cut where the NET is)');
      await sleep(1500); await t.shot(t.tv(), 'net-area-bubble');
      await t.cmd('mark.update', { mapId: own, id, runner: null });
      await t.until(async () => !(await net(t)).on, 4000, 'jacked out');
      L = await look();
      t.ok(L.every(([, r, o]) => !r && o === '1'), 'every token as before', L);
    } finally {
      for (const w of added.walls) await t.cmd('wall.remove', { mapId: own, id: w }).catch(() => {});
      for (const x of added.fx) await t.cmd('fx.remove', { mapId: own, id: x }).catch(() => {});
      if (added.tok) await t.cmd('layer.remove', { mapId: own, id: added.tok }).catch(() => {});
      if (added.spell) await t.cmd('spell.remove', { mapId: own, id: added.spell }).catch(() => {});
      await red(t, false);
    }
  });
};
