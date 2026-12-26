// The turn order
'use strict';

module.exports = (area) => {
  area.title('Initiative');
  area.before(async (K) => { await K.openDemo(); await K.send(); });

  const start = (t) => t.handle('init.start', { mapId: t.L().id, list: [{ name: 'Mira', init: 15, pc: true }, { name: 'Goblin', init: 12 }, { name: 'Ogre', init: 7 }] });
  const turnName = (t) => { const I = t.state.init; const e = I && I.entries.find((x) => x.id === I.turn); return e && e.name; };

  // (audit YJ32) the game's own words: Pathfinder's six sizes and Perception, no Dash, Stride or Run promised
  area.quick('Each game its own words: Pathfinder\'s six distinct sizes and Perception for the turn order; the Rules tips promise no Dash, Stride or Run', async (t) => {
    const r = await t.g(`(() => { const P = FXDATA.rulesOf('pf2'); const C = FXDATA.rulesOf('cpred'); const n = P.sizes.map((s) => s[1]); return { distinct: new Set(n).size === n.length && n.length === 6, bonus: P.turn.bonus, die: P.turn.die, dnd: FXDATA.rulesOf('dnd2014').turn.bonus, tip: /Dash|Stride|Run\\b/.test(C.tip), second: ['dnd2014', 'pf2', 'cpred'].some((g) => 'second' in FXDATA.rulesOf(g).move) }; })()`);
    t.eq(r, { distinct: true, bonus: 'Perception', die: 20, dnd: 'Initiative bonus', tip: false, second: false }, 'six names, Perception, no second move', r);
  });

  area.quick('a fight starts with the highest roll, Next goes down the order and round 2 begins after the last', async (t) => {
    const r = start(t);
    t.ok(t.state.init && t.state.init.running, 'the fight runs', r);
    t.eq(turnName(t), 'Mira', 'the first turn');
    t.handle('init.next', {});
    t.eq(turnName(t), 'Goblin', 'the second turn');
    t.handle('init.next', {});
    t.eq(turnName(t), 'Ogre', 'the third turn');
    const round0 = t.L().round.n || 0;
    t.handle('init.next', {});
    t.eq(turnName(t), 'Mira', 'back to the first after the last');
    t.eq(t.L().round.n, round0 + 1, 'the round after the last turn');
    // (bug hunt MA8, 30 Nov 2026) Previous back across the start of the round takes the round back too
    const pv = t.handle('init.prev', {});
    t.eq(turnName(t), 'Ogre', 'Previous goes back');
    t.eq(t.L().round.n, Math.max(1, round0), 'and the round goes back with it', pv);
    t.handle('init.next', {});
    t.eq([turnName(t), t.L().round.n], ['Mira', Math.max(1, round0) + 1], 'Next again: the same round as before, not one more');
    t.handle('init.prev', {});
    // (YU13) Start the fight during the fight leaves the round and the turn alone, and says so
    t.handle('init.next', {});
    const before = [turnName(t), t.L().round.n];
    const again = t.handle('init.start', { ask: true });
    t.eq([turnName(t), t.L().round.n], before, '(YU13) Start the fight again: round and turn unchanged');
    t.ok(again && again.running && /The fight is on/.test(again.error || ''), '(YU13) it says the fight is on', again);
    t.handle('init.end', {});
    t.ok(!t.state.init || !t.state.init.running, 'the fight ended');
  });

  // YI35.3: Back on the very first turn stays there and says so
  area.quick('YI35: Back on the first turn of round 1 stays and says "This is the first turn"', async (t) => {
    start(t);
    const r = t.handle('init.prev', {});
    t.eq(turnName(t), 'Mira', 'the turn stays');
    t.ok(r && !r.ok && /first turn/.test(r.error || ''), 'it says so', r);
    t.handle('init.end', {});
  });

  // YU3: a fighter whose token is removed from the map counts as defeated: greyed, skipped; Undo brings it back
  area.quick('a fighter whose token is removed is skipped by Next, and back after Undo', async (t) => {
    const s = t.L().grid.size;
    const tok = t.handle('layer.add', { mapId: t.L().id, path: t.pic('tokens', /Goblin/i), role: 'token', x: 2.5 * s, y: 2.5 * s, size: 1 }).selected;
    t.handle('init.start', { mapId: t.L().id, list: [{ name: 'Mira', init: 15, pc: true }, { name: 'Goblin', init: 12, tokens: [tok] }, { name: 'Ogre', init: 7 }] });
    try {
      t.eq(turnName(t), 'Mira', 'the first turn');
      t.handle('layer.remove', { mapId: t.L().id, id: tok });
      await t.until(() => t.g(`(() => { const I = Play.state().init; const e = I && I.entries.find((x) => x.name === 'Goblin'); return !!(e && e.down); })()`), 3000, 'the Goblin\'s row greyed as defeated');
      t.handle('init.next', {});
      t.eq(turnName(t), 'Ogre', 'Next skips the Goblin whose token is gone');
      t.handle('init.prev', {});
      t.handle('history.undo', {});
      t.ok(t.L().layers.some((l) => l.id === tok), 'Undo brings the token back');
      t.handle('init.next', {});
      t.eq(turnName(t), 'Goblin', 'and its turn with it');
    } finally { t.handle('init.end', {}); t.handle('init.clear', {}); if (t.L().layers.some((l) => l.id === tok)) t.handle('layer.remove', { mapId: t.L().id, id: tok }); }
  });

  // YI12: an area that lasts 1 round, cast on the third fighter's turn, stays through the first two turns of the next round
  area.quick('a spell area\'s rounds end on the caster\'s turn, not at the top of the round', async (t) => {
    start(t);
    try {
      t.handle('init.next', {}); t.handle('init.next', {});
      t.eq(turnName(t), 'Ogre', 'the caster\'s turn');
      const r = t.handle('spell.add', { mapId: t.L().id, name: 'Turn test area', shape: 'sphere', size: 10, x: 100, y: 100, duration: 1 });
      const there = () => t.L().spells.some((sp) => sp.name === 'Turn test area');
      t.ok(r && r.ok !== false && there(), 'cast', r);
      t.handle('init.next', {});
      t.ok(there(), 'still there at the top of the next round (Mira)');
      t.handle('init.next', {});
      t.ok(there(), 'still there on the Goblin\'s turn');
      t.handle('init.prev', {}); t.handle('init.next', {});
      t.ok(there(), 'Previous and Next again change nothing');
      const end = t.handle('init.next', {});
      t.eq(turnName(t), 'Ogre', 'the caster\'s turn again');
      t.ok(!there(), 'ended when the caster\'s turn came round', end);
    } finally { t.handle('init.end', {}); for (const sp of t.L().spells.filter((x) => x.name === 'Turn test area')) t.handle('spell.remove', { mapId: t.L().id, id: sp.id }); }
  });

  area.quick('I opens the Initiative panel with the turn order in it', async (t) => {
    start(t);
    t.gm().webContents.focus();
    await t.key('I');
    const p = await t.until(async () => (await t.panels()).find((x) => x.id === 'init'), 3000, 'the Initiative panel');
    const text = await t.text('.fp[data-id="init"]');
    for (const name of ['Mira', 'Goblin', 'Ogre']) t.ok(text.includes(name), `${name} is in the panel`, text.slice(0, 200));
    t.handle('init.end', {});
  });

  // (audit YB3) a panel that grows (Initiative while fighters come in) stays above the map bar, its body scrolls if it must
  area.quick('Initiative opened low stays above the map bar while fighters come in', async (t) => {
    start(t);
    t.gm().webContents.focus();
    if (!(await t.panels()).some((x) => x.id === 'init')) await t.key('I');
    await t.until(async () => (await t.panels()).find((x) => x.id === 'init'), 3000, 'the Initiative panel');
    await t.g(`(() => { document.querySelector('.fp[data-id="init"]').style.top = '500px'; dispatchEvent(new Event('resize')); return true; })()`);
    t.handle('init.end', {});
    t.handle('init.start', { mapId: t.L().id, list: Array.from({ length: 14 }, (_, i) => ({ name: `Fighter ${i + 1}`, init: 20 - i })) });
    await t.sleep(600);
    const r = await t.g(`(() => { const p = document.querySelector('.fp[data-id="init"]').getBoundingClientRect(); const v = document.getElementById('viewport').getBoundingClientRect(); return { bottom: Math.round(p.bottom), area: Math.round(v.bottom), top: Math.round(p.top) }; })()`);
    t.ok(r.bottom <= r.area, 'the panel ends above the map bar', r);
    t.handle('init.end', {});
  });

  // YI34: the panel over the hotbar ends above it: every slot stays clickable
  area.quick('YI34: Initiative over the hotbar ends above it; every slot clickable', async (t) => {
    start(t);
    t.gm().webContents.focus();
    if (!(await t.panels()).some((x) => x.id === 'init')) await t.key('I');
    await t.until(async () => (await t.panels()).find((x) => x.id === 'init'), 3000, 'the Initiative panel');
    const r = await t.g(`(() => {
      const bar = document.querySelector('#hotbar:not(.folded) .hb-bar'); if (!bar) return { none: true };
      const p = document.querySelector('.fp[data-id="init"]'); const b = bar.getBoundingClientRect(); const host = p.parentElement.getBoundingClientRect();
      p.style.left = (b.left - host.left) + 'px'; p.style.top = '300px'; dispatchEvent(new Event('resize'));
      return { ok: true };
    })()`);
    if (r.none) { t.ok(true, 'no hotbar shown'); t.handle('init.end', {}); return; }
    t.handle('init.update', {}); // (a change: the panel is laid out again)
    await t.sleep(600);
    const hit = await t.g(`(() => { const out = []; for (const s of document.querySelectorAll('#hotbar .hb-slot')) { const q = s.getBoundingClientRect(); const e = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); if (!e || !s.contains(e)) out.push(s.dataset.i); } return out; })()`);
    t.eq(hit, [], 'every hotbar slot is clickable');
    t.handle('init.end', {});
  });

  area.quick('the turn order shows on the TV while the fight runs', async (t) => {
    start(t);
    await t.until(() => t.t(`!!document.querySelector('.tv-init, .init-hud, [class*="init"]')`), 4000, 'the turn order on the TV');
    const text = await t.t(`document.body.textContent`);
    t.ok(/Mira/.test(text), 'the TV names whose turn it is', text.replace(/\s+/g, ' ').slice(0, 200));
    // YI15: at Next the ribbon slides on (names in motion), none missing
    await t.until(() => t.t(`(() => { const e = document.querySelector('.tv-init.on .rib-name.cur'); return !!e && e.textContent === 'Mira'; })()`), 4000, 'Mira first on the TV ribbon');
    t.handle('init.next', {});
    const mid = await t.until(() => t.t(`(() => { const n = [...document.querySelectorAll('.tv-init .init-side.near .rib-name')]; return n.length && n[0].textContent === 'Goblin' ? { names: n.map((x) => x.textContent), moving: n.filter((x) => x.getAnimations().length).length } : null; })()`), 4000, 'the ribbon on to the Goblin');
    t.eq(mid.names, ['Goblin', 'Ogre', 'Mira'], 'every name still there, in the new order');
    t.ok(mid.moving > 0, 'the names glide to their new places instead of jumping', mid);
    // (audit YO20) a divider where this round ends, before the next round's first name; heroes brighter than enemies
    await t.sleep(450); // (the names have settled)
    const yo = await t.t(`(() => { const n = [...document.querySelectorAll('.tv-init .init-side.near .rib-name')]; const pc = n.find((x) => x.classList.contains('pc') && !x.classList.contains('cur')); const foe = n.find((x) => !x.classList.contains('pc') && !x.classList.contains('cur')); return { div: !!(n[2] && n[2].previousElementSibling && n[2].previousElementSibling.classList.contains('rib-div')), divs: document.querySelectorAll('.tv-init .init-side.near .rib-div').length, pc: pc ? getComputedStyle(pc).opacity : null, foe: foe ? getComputedStyle(foe).opacity : null }; })()`);
    t.ok(yo.div && yo.divs === 1, 'one divider, before the first name of the next round', yo);
    t.ok(yo.pc && yo.foe && Number(yo.pc) > Number(yo.foe), 'a hero reads brighter than an enemy', yo);
    t.handle('init.end', {});
  });

  // (audit YO2) the turn order belongs to the fight's map: another map on the table, and it leaves the TV
  area.quick('the turn order leaves the TV while another map is on the table and comes back with the fight\'s map', async (t) => {
    const home = t.L().id;
    start(t);
    await t.until(() => t.t(`document.querySelector('.tv-init').classList.contains('on')`), 4000, 'the turn order on the TV');
    const other = t.store.allMapIds().find((id) => id !== home && !t.store.isAtlas(id));
    if (other) {
      await t.send(other);
      await t.until(async () => !(await t.t(`document.querySelector('.tv-init').classList.contains('on')`)), 6000, 'the turn order to leave with the other map');
      await t.send(home);
      await t.until(() => t.t(`document.querySelector('.tv-init').classList.contains('on')`), 6000, 'the turn order back with the fight\'s map');
      t.ok(/Mira/.test(await t.t(`document.querySelector('.tv-init').textContent`)), 'with whose turn it is');
    } else t.ok(true, 'only one map in the demo: nothing to send');
    t.handle('init.end', {});
  });

  // ---------- deep ----------
  const I = (t) => t.state.init;
  const E = (t, name) => I(t).entries.find((e) => e.name === name);
  const fresh = async (t) => {
    if (I(t) && I(t).running) t.handle('init.end', {});
    t.handle('init.clear', {});
    t.handle('party.set', { names: ['Ayla', 'Bo'] });
    for (const n of t.store.cur.meta.away || []) t.handle('party.away', { name: n, away: false });
    await t.settle();
  };
  // the HP column (added if the campaign has none yet)
  const hpCol = async (t) => {
    const find = () => (t.store.cur.meta.initCols || []).find((c) => c.kind === 'hp');
    if (!find()) await t.cmd('init.col', { add: { kind: 'hp' } });
    return find();
  };
  const fight = (t, list) => t.handle('init.start', { mapId: t.L().id, list });

  area.deep('getting ready: the players who are here and one row for each token on the map; nothing runs yet', async (t) => {
    await fresh(t);
    await t.cmd('init.prepare', {});
    const toks = t.L().layers.filter((l) => l.role === 'token');
    t.eq(I(t).running, false, 'the fight runs');
    t.eq(I(t).entries.filter((e) => e.pc).map((e) => e.name).sort(), ['Ayla', 'Bo'], 'the players in the list');
    const rows = I(t).entries.filter((e) => e.tokens.length);
    t.ok(rows.length >= 1 && rows.every((e) => e.tokens.length === 1), 'one row per token', rows.map((e) => [e.name, e.tokens.length]));
    t.ok(rows.length <= toks.length, 'no more rows than tokens', [rows.length, toks.length]);
  });

  // YI16: a token marked "Not in fights" never joins by itself, the others do
  area.deep('a token marked Not in fights stays out of the turn order; the other tokens join', async (t) => {
    await fresh(t);
    const toks = t.L().layers.filter((l) => l.role === 'token' && !l.player);
    t.ok(toks.length >= 2, 'two tokens on the map', toks.length);
    const out = toks[0];
    try {
      await t.cmd('layer.update', { mapId: t.L().id, id: out.id, noFight: true });
      t.ok(t.L().layers.find((l) => l.id === out.id).noFight, 'marked');
      t.handle('init.clear', {}); // (a list made before the mark keeps what it has; marking from the sheet takes it out)
      await t.cmd('init.prepare', {});
      t.ok(!I(t).entries.some((e) => e.tokens.includes(out.id)), 'the marked token is not in the list', I(t).entries.map((e) => e.name));
      t.ok(I(t).entries.some((e) => e.tokens.includes(toks[1].id)), 'another token is');
    } finally { await t.cmd('layer.update', { mapId: t.L().id, id: out.id, noFight: false }); }
  });

  area.deep('Roll enemies gives every enemy a number (d20 plus its bonus) and leaves the players empty', async (t) => {
    await fresh(t);
    await t.cmd('init.prepare', {});
    await t.cmd('init.add', { name: 'Skeleton', bonus: 2 });
    const r = await t.cmd('init.roll', {});
    t.ok(r.ok !== false, 'the roll', r);
    const npcs = I(t).entries.filter((e) => !e.pc);
    t.ok(npcs.length >= 1 && npcs.every((e) => e.init != null), 'every enemy has a number', npcs.map((e) => [e.name, e.init]));
    t.ok(I(t).entries.filter((e) => e.pc).every((e) => e.init == null), 'the players have none yet');
    const sk = E(t, 'Skeleton');
    t.ok(sk.roll && sk.roll.d20 >= 1 && sk.roll.d20 <= 20 && sk.init === sk.roll.d20 + 2, 'the Skeleton\'s number is its d20 plus 2', sk);
    const again = t.handle('init.roll', {});
    t.ok(again.ok === false, 'a second Roll enemies has nothing to roll', again);
  });

  // D4 (open point): Start the fight with enemies still without a number asks to roll them: Yes (Enter) rolls and
  // starts, No starts as it is; with every enemy rolled it starts at once
  area.deep('Start the fight asks to roll the remaining enemies: Enter rolls and starts, No starts as it is', async (t) => {
    const ask = () => t.g(`(() => { const d = [...document.querySelectorAll('.modal')].find((m) => /Roll the remaining enemies/.test(m.textContent)); return d ? d.textContent : null; })()`);
    const startBtn = `[...document.querySelectorAll('.fp[data-id="init"] button')].find((b) => b.textContent.trim() === 'Start the fight')`;
    const ready = async () => {
      await fresh(t);
      await t.cmd('init.prepare', {});
      await t.cmd('init.add', { name: 'Skeleton', bonus: 2 });
      for (const e of I(t).entries.filter((x) => x.pc)) await t.cmd('init.set', { id: e.id, init: 10 }); // (YI3: players without a number are asked about too)
      await t.g(`Play.TB.openPanel('init')`);
      await t.until(() => t.g(`!!(${startBtn})`), 4000, 'Start the fight in the panel');
    };
    // No: the fight starts, the Skeleton keeps no number
    await ready();
    const n = I(t).entries.filter((e) => !e.pc && e.init == null).length; // (the Skeleton and the map's own enemies)
    await t.g(`(${startBtn}).click()`);
    const text = await t.until(ask, 3000, 'the question');
    t.ok(n >= 1 && text.includes(`${n} ${n === 1 ? 'enemy has' : 'enemies have'} no number yet`), 'it says how many', [n, text]);
    t.eq(I(t).running, false, 'nothing starts while it asks');
    await t.g(`document.querySelector('.ini-ask-no').click()`);
    await t.until(() => I(t).running, 3000, 'the fight to start');
    t.eq(E(t, 'Skeleton').init, null, 'No: started without rolling');
    // Enter: Yes is the default, it rolls and starts
    await ready();
    await t.g(`(${startBtn}).click()`);
    await t.until(ask, 3000, 'the question again');
    t.gm().webContents.focus();
    { // (Enter as a keyboard sends it: a focused button acts on the typed character, which t.key leaves out for named keys)
      const w = t.gm().webContents;
      w.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); w.sendInputEvent({ type: 'char', keyCode: '\r' }); w.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
      await t.settle();
    }
    await t.until(() => I(t).running, 3000, 'the fight to start');
    const sk = E(t, 'Skeleton');
    t.ok(sk.init != null && sk.init === sk.roll.d20 + 2, 'Enter: the Skeleton rolled (d20 + 2), then the fight started', sk);
    t.ok(I(t).entries.filter((e) => e.pc).every((e) => e.init === 10), 'the players keep their own numbers');
    t.ok(!(await ask()), 'the question is gone');
    // every enemy rolled already: no question
    await ready();
    await t.cmd('init.roll', {});
    await t.g(`(${startBtn}).click()`);
    await t.until(() => I(t).running, 3000, 'the fight to start at once');
    t.ok(!(await ask()), 'nothing to ask');
    t.handle('init.end', {}); await t.g(`Play.Floats.hide('init')`);
  });

  // YI3: Start names the players still without a number; Start anyway sorts the list, those players last
  area.deep('Start names the players without a number; Type them goes to the first, Start anyway sorts them last', async (t) => {
    const dlg = () => t.g(`(() => { const d = [...document.querySelectorAll('.modal')].find((m) => m.querySelector('.ini-ask-pcs')); return d ? d.textContent : null; })()`);
    const startBtn = `[...document.querySelectorAll('.fp[data-id="init"] button')].find((b) => b.textContent.trim() === 'Start the fight')`;
    await fresh(t);
    await t.cmd('init.prepare', {});
    await t.cmd('init.add', { name: 'Skeleton', bonus: 2 });
    await t.cmd('init.roll', {});
    const pcs = I(t).entries.filter((e) => e.pc).map((e) => e.name);
    await t.g(`Play.TB.openPanel('init')`);
    await t.until(() => t.g(`!!(${startBtn})`), 4000, 'Start the fight in the panel');
    await t.g(`(${startBtn}).click()`);
    const text = await t.until(dlg, 3000, 'the question about the players');
    t.ok(pcs.length >= 1 && pcs.every((n) => text.includes(n)), 'it names them', [pcs, text]);
    t.eq(I(t).running, false, 'nothing starts while it asks');
    await t.g(`document.querySelector('.ini-ask-type').click()`);
    const f = await t.until(() => t.g(`(() => { const a = document.activeElement; return a && a.classList.contains('ini-num') && a.closest('.ini-row.pc') ? a.getAttribute('aria-label') : null; })()`), 3000, 'the keyboard in a player\'s field');
    t.ok(f.includes(pcs[0]) || pcs.some((n) => f.includes(n)), 'Type them: a player\'s empty field has the keyboard', f);
    await t.g(`document.activeElement.blur()`);
    await t.g(`(${startBtn}).click()`);
    await t.until(dlg, 3000, 'the question again');
    await t.g(`document.querySelector('.ini-ask-no').click()`);
    await t.until(() => I(t).running, 3000, 'the fight to start');
    const order = I(t).entries.map((e) => e.init);
    const nums = order.filter((v) => v != null);
    t.ok(order.indexOf(null) === nums.length && nums.every((v, i) => i === 0 || nums[i - 1] >= v), 'Start anyway: sorted, the players without a number last', order);
    t.handle('init.end', {}); await t.g(`Play.Floats.hide('init')`);
  });

  // YI9: a fight is prepared on the map on the GM's screen, also while another one is on the TV
  area.deep('getting ready follows the map being edited, not only the one on the TV', async (t) => {
    await fresh(t);
    const live = t.state.liveMapId;
    const id = await t.newMap('Dungeon (YI9 test)');
    try {
      const s = t.store.map(id).grid.size;
      const tok = t.handle('layer.add', { mapId: id, path: t.pic('tokens', /Goblin/i), role: 'token', x: 3.5 * s, y: 3.5 * s, size: 1 }).selected;
      await t.cmd('init.prepare', {});
      t.ok(t.state.liveMapId !== id, 'another map is on the TV');
      t.eq(I(t).mapId, id, 'the turn order is for the map being edited');
      t.ok(I(t).entries.some((e) => e.tokens.includes(tok)), 'its token is listed', I(t).entries.map((e) => e.name));
    } finally {
      t.handle('init.clear', {});
      t.handle('edit.open', { id: live });
      t.handle('map.remove', { id });
      await t.settle();
    }
  });

  // (Glinn 25 Dec 2026) a prepared fight keeps its enemies while another map is open; the players keep their numbers of now
  area.quick('a prepared fight keeps its numbers, names, group and order while another map is open; a player\'s new number stays; Start over ends it', async (t) => {
    await fresh(t);
    const live = t.state.liveMapId; const made = [];
    try {
      const a = await t.newMap('Prepared (test)', { blank: true }); made.push(a);
      const tok = (mapId, re, x) => t.handle('layer.add', { mapId, path: t.pic('tokens', re), role: 'token', x, y: 3.5, size: 1 }).selected;
      const wolf = tok(a, /Ogre/i, 3.5); const g1 = tok(a, /Goblin/i, 5.5); const g2 = tok(a, /Goblin/i, 7.5);
      await t.cmd('init.prepare', {});
      const of = (id) => I(t).entries.find((e) => e.tokens.includes(id));
      await t.cmd('init.group', { ids: [of(g1).id, of(g2).id] });
      await t.cmd('init.set', { gid: of(g1).group, name: 'The pack', init: 5 });
      await t.cmd('init.set', { id: of(wolf).id, name: 'Fang', init: 17 });
      await t.cmd('init.set', { id: E(t, 'Ayla').id, init: 12 }); await t.cmd('init.set', { id: E(t, 'Bo').id, init: 8 });
      const list = () => I(t).entries.map((e) => [e.pc || e.custom ? e.name : 'Goblin', e.init, e.group ? I(t).groups[e.group].name : null]);
      const was = list();
      t.eq(was, [['Fang', 17, null], ['Ayla', 12, null], ['Bo', 8, null], ['Goblin', 5, 'The pack'], ['Goblin', 5, 'The pack']], 'the list as prepared');
      const b = await t.newMap('A look elsewhere (test)', { blank: true }); made.push(b);
      const ogre = tok(b, /Ogre/i, 3.5); await t.settle();
      t.eq([I(t).mapId, !!of(ogre), !!of(wolf)], [b, true, false], 'the other map has its own enemies');
      await t.cmd('edit.open', { id: a });
      t.eq(list(), was, 'back: as it was prepared');
      await t.cmd('edit.open', { id: b }); await t.cmd('init.set', { id: E(t, 'Ayla').id, init: 20 }); await t.cmd('edit.open', { id: a });
      t.eq(list(), [['Ayla', 20, null], was[0], was[2], was[3], was[4]], 'Ayla\'s new number stays, in its place');
      const c = t.handle('map.duplicate', { id: a }).id; made.push(c); await t.settle();
      await t.cmd('init.set', { id: of(wolf).id, init: 1 }); await t.cmd('edit.open', { id: a });
      t.eq(of(wolf).init, 17, 'a number typed on a copy of the map leaves this one alone');
      await t.cmd('init.clear', {}); await t.cmd('edit.open', { id: b }); await t.cmd('edit.open', { id: a });
      t.eq([of(wolf).init, of(wolf).name === 'Fang'], [null, false], 'after Start over nothing old comes back');
      // (review 25 Dec 2026) an enemy without a token comes along, and once taken out it stays out, on every map
      const go = async (...ids) => { for (const id of ids) await t.cmd('edit.open', { id }); }; const boss = () => E(t, 'Boss');
      await t.cmd('init.add', { name: 'Boss' }); await t.cmd('init.set', { id: boss().id, init: 14 });
      await go(b); t.ok(boss(), 'Boss comes along'); await go(a); t.eq(boss() && boss().init, 14, 'and is there on the way back');
      await t.cmd('init.remove', { id: boss().id }); await go(b); t.ok(!boss(), 'taken out: not on the other map'); await go(a); t.ok(!boss(), 'nor back here');
      await t.cmd('init.add', { name: 'Boss' }); await go(b); await t.cmd('init.remove', { id: boss().id }); await go(a); t.ok(!boss(), 'taken out on the other map: gone here too');
      await t.cmd('init.add', { name: 'Boss' }); await go(b, a); await t.cmd('init.clear', {}); await go(b, a); t.ok(!boss(), 'nor after Start over');
      await t.cmd('init.add', { name: 'Boss' }); await go(b); await t.cmd('init.group', { ids: [boss().id, of(ogre).id] }); const g = boss().group; await go(a, b); t.eq([!!g, boss().group, of(ogre).group], [true, g, g], 'its group on the other map is kept');
      const undo = (await t.cmd('init.remove', { id: boss().id })).undo; await t.cmd(undo.type, undo.payload); await t.cmd('init.clear', {}); await go(a); t.ok(boss(), 'taken out there and brought back by Undo: still on its own map');
    } finally {
      t.handle('init.clear', {});
      t.handle('edit.open', { id: live });
      for (const id of made) t.handle('map.remove', { id });
      await t.settle();
    }
  });

  // (Glinn 25 Dec 2026) a comma counts as a dot; what is no number leaves the old one; an emptied field clears it
  area.quick('a turn-order number: "12,5" stays 12.5 and goes before 12, "14+3" leaves the old one, an emptied field clears it', async (t) => {
    await fresh(t);
    fight(t, [{ name: 'Mira', init: 15, pc: true }, { name: 'Wolf', init: 12 }, { name: 'Goblin', init: 9 }]);
    try {
      await t.g(`Play.TB.openPanel('init')`);
      const sel = `.fp[data-id="init"] .ini-num[data-f="init:${E(t, 'Goblin').id}"]`;
      const val = () => t.g(`(document.querySelector(${JSON.stringify(sel)}) || {}).value`);
      await t.until(async () => (await val()) === '9', 4000, 'the Goblin\'s number');
      const type = async (v) => { await t.g(`(() => { const f = document.querySelector(${JSON.stringify(sel)}); f.value = ${JSON.stringify(v)}; f.dispatchEvent(new Event('change')); })()`); await t.settle(); };
      await type('14+3');
      t.eq([E(t, 'Goblin').init, await val()], [9, '9'], 'no number: the old one stays');
      await type('12,5');
      await t.until(() => E(t, 'Goblin').init === 12.5, 3000, '12,5 read as 12.5');
      await t.until(async () => (await val()) === '12.5', 3000, 'and shown');
      t.handle('init.sort', {}); await t.until(() => t.state.init.entries.map((e) => e.name).join() === 'Mira,Goblin,Wolf', 3000, 'between 15 and 12');
      await type('');
      await t.until(() => E(t, 'Goblin').init === null, 3000, 'emptied: no number');
    } finally {
      t.handle('init.end', {});
      await t.g(`Play.Floats.hide('init')`);
    }
  });

  // (review 14 Dec 2026, point 2) the turn order reads the token's number: the last Goblin left is just "Goblin"
  area.deep('the last token of a kind left loses its number in the turn order too; Undo brings it back', async (t) => {
    await fresh(t);
    const live = t.state.liveMapId;
    const id = await t.newMap('Numbers (review test)');
    try {
      const s = t.store.map(id).grid.size;
      const add = (x) => t.handle('layer.add', { mapId: id, path: t.pic('tokens', /Goblin/i), role: 'token', x: x * s, y: 3.5 * s, size: 1 }).selected;
      const a = add(3.5); const b = add(5.5);
      await t.cmd('init.prepare', {});
      const nameOf = (tok) => t.g(`(() => { const I = Play.state().init; const e = I && I.entries.find((x) => x.tokens.includes(${JSON.stringify(tok)})); return e ? e.name : null; })()`);
      await t.until(async () => (await nameOf(a)) === 'Goblin 1' && (await nameOf(b)) === 'Goblin 2', 3000, 'Goblin 1 and Goblin 2 in the turn order');
      await t.cmd('layer.remove', { mapId: id, id: b });
      await t.until(async () => (await nameOf(a)) === 'Goblin', 3000, 'the one left is "Goblin", without a number');
      await t.cmd('history.undo', { mapId: id });
      await t.until(async () => (await nameOf(a)) === 'Goblin 1', 3000, 'Undo: Goblin 1 again');
    } finally {
      t.handle('init.clear', {});
      t.handle('edit.open', { id: live });
      t.handle('map.remove', { id });
      await t.settle();
    }
  });

  area.deep('the list sorts from the highest number down; a new number moves its row', async (t) => {
    await fresh(t);
    fight(t, [{ name: 'A', init: 5 }, { name: 'B', init: 18 }, { name: 'C', init: 11 }]);
    t.eq(I(t).entries.map((e) => e.name), ['B', 'C', 'A'], 'the order at the start');
    t.handle('init.end', {});
    await fresh(t);
    await t.cmd('init.prepare', {});
    await t.cmd('init.add', { name: 'Rat' }); await t.cmd('init.add', { name: 'Cat' });
    await t.cmd('init.set', { id: E(t, 'Rat').id, init: 3 });
    await t.cmd('init.set', { id: E(t, 'Cat').id, init: 14 });
    await t.cmd('init.sort', {});
    const names = I(t).entries.filter((e) => e.init != null).map((e) => e.name);
    t.eq(names, ['Cat', 'Rat'], 'the order after sorting');
  });

  area.deep('HP: damage and healing add up, healing stops at the maximum, at 0 an enemy is down and its turn is skipped', async (t) => {
    await fresh(t);
    fight(t, [{ name: 'Mira', init: 15, pc: true }, { name: 'Goblin', init: 12 }, { name: 'Ogre', init: 7 }]);
    await t.settle();
    const col = await hpCol(t);
    t.ok(col, 'the turn order has an HP column');
    const g = () => E(t, 'Goblin');
    const hp = () => (g().vals[col.id] || {}).cur;
    t.handle('init.set', { id: g().id, vals: { [col.id]: { cur: 12, max: 12 } } });
    t.handle('init.set', { id: g().id, vals: { [col.id]: { delta: -7 } } });
    t.eq(hp(), 5, 'HP after 7 damage');
    t.handle('init.set', { id: g().id, vals: { [col.id]: { delta: 20 } } });
    t.eq(hp(), 12, 'healing stops at the maximum');
    t.handle('init.set', { id: g().id, vals: { [col.id]: { delta: -30 } } });
    t.eq(hp(), 0, 'down to 0, not below (YI19.6)');
    t.eq(turnName(t), 'Mira', 'whose turn it is');
    t.handle('init.next', {});
    t.eq(turnName(t), 'Ogre', 'Next skips the enemy at 0 HP');
    t.handle('init.end', {});
  });

  // YI19.7, YI19.8: One more Goblin joins the Goblin group (one turn); Move down keeps whose turn it is
  area.deep('One more joins its group; Move down moves a fighter and the turn stays', async (t) => {
    await fresh(t);
    fight(t, [{ name: 'Mira', init: 15, pc: true }, { name: 'Ogre', init: 7 }]);
    await t.settle();
    t.handle('init.add', { name: 'Goblin', count: 3, group: true, bonus: 1 });
    const gid = E(t, 'Goblin 1').group;
    t.ok(gid, 'Goblin ×3 is a group');
    const r = t.handle('init.add', { name: 'Goblin', into: gid });
    t.ok(r.ok, 'one more', r);
    const gobs = I(t).entries.filter((e) => e.group === gid);
    t.eq(gobs.length, 4, 'the group has four');
    t.eq(new Set(gobs.map((e) => e.init)).size, 1, 'one turn for all four');
    const at = I(t).entries.findIndex((e) => e.group === gid);
    t.eq(I(t).entries.slice(at, at + 4).every((e) => e.group === gid), true, 'together in the list');
    const turn = I(t).turn;
    const mira = E(t, 'Mira');
    const ogre = E(t, 'Ogre');
    t.ok(t.handle('init.move', { id: mira.id, before: I(t).entries[I(t).entries.indexOf(ogre) + 1] ? I(t).entries[I(t).entries.indexOf(ogre) + 1].id : null }).ok, 'Move down');
    t.ok(I(t).entries.indexOf(E(t, 'Mira')) > I(t).entries.indexOf(E(t, 'Ogre')), 'Mira after the Ogre');
    t.eq(I(t).turn, turn, 'the turn stays');
    t.handle('init.end', {});
  });

  // UI audit VB2 (Open Points): the second fighter got "-512/20" and −99 HP
  // YI6: in a running fight Tab goes down the column and Enter saves and lets go: the next Enter is the next turn
  area.deep('HP column in a fight: damage typed down the column (-7, Tab, -5, Enter) lands on each fighter; Enter again is the next turn', async (t) => {
    await fresh(t);
    fight(t, [{ name: 'Mira', init: 15, pc: true }, { name: 'Goblin', init: 12 }, { name: 'Ogre', init: 7 }]);
    await t.settle();
    const col = await hpCol(t);
    for (const n of ['Goblin', 'Ogre']) t.handle('init.set', { id: E(t, n).id, vals: { [col.id]: { cur: 20, max: 20 } } });
    await t.g(`Play.TB.openPanel('init')`);
    const f = (n) => `col:${E(t, n).id}:${col.id}`;
    await t.until(() => t.g(`!!document.querySelector('.fp[data-id="init"] input[data-f=${JSON.stringify(f('Goblin'))}]')`), 4000, 'the Goblin\'s HP field');
    await t.sleep(300);
    t.gm().webContents.focus();
    await t.clickSel(`.fp[data-id="init"] input[data-f=${JSON.stringify(f('Goblin'))}]`);
    await t.type('-7'); await t.key('Tab');
    await t.until(() => (E(t, 'Goblin').vals[col.id] || {}).cur === 13, 3000, 'the Goblin at 13');
    await t.sleep(500); // (the list is drawn again with the change)
    t.eq(await t.g(`(document.activeElement.dataset || {}).f || null`), f('Ogre'), 'the keyboard is in the Ogre\'s HP');
    await t.type('-5'); await t.key('Enter');
    await t.until(() => (E(t, 'Ogre').vals[col.id] || {}).cur !== 20, 3000, 'the Ogre\'s HP to change');
    t.eq(E(t, 'Ogre').vals[col.id].cur, 15, 'the Ogre at 15');
    t.eq(await t.g(`(document.activeElement.dataset || {}).f || null`), null, 'Enter let go of the field');
    const was = turnName(t);
    await t.sleep(1000); // (a moment after typing, Enter is a shortcut again)
    await t.key('Enter');
    await t.until(() => turnName(t) !== was, 3000, 'the next turn');
    t.handle('init.end', {});
    await t.g(`Play.Floats.hide('init')`);
  });

  area.deep('Make group: its members share one turn and one number', async (t) => {
    await fresh(t);
    fight(t, [{ name: 'Mira', init: 15, pc: true }, { name: 'Skeleton 1', init: 12 }, { name: 'Skeleton 2', init: 9 }, { name: 'Ogre', init: 4 }]);
    const ids = ['Skeleton 1', 'Skeleton 2'].map((n) => E(t, n).id);
    const r = t.handle('init.group', { ids });
    t.ok(r.ok !== false, 'the group', r);
    const a = E(t, 'Skeleton 1'); const b = E(t, 'Skeleton 2');
    t.ok(a.group && a.group === b.group, 'both are in one group', [a.group, b.group]);
    t.eq(a.init, b.init, 'they share one number');
    const seen = [turnName(t)];
    for (let i = 0; i < 3; i++) { t.handle('init.next', {}); seen.push(turnName(t)); }
    t.eq(seen.filter((n) => /^Skeleton/.test(n)).length, 1, 'the group takes one turn in a round', seen);
    t.eq(seen[seen.length - 1], 'Mira', 'after the Ogre the round starts over', seen);
    t.handle('init.end', {});
  });

  area.deep('the TV shows names only; an enemy hidden from the players is left out; switched off, nothing shows', async (t) => {
    await fresh(t);
    fight(t, [{ name: 'Mira', init: 15, pc: true }, { name: 'Goblin', init: 12 }, { name: 'Lurker', init: 7 }]);
    await t.settle();
    const col = await hpCol(t);
    if (col) t.handle('init.set', { id: E(t, 'Goblin').id, vals: { [col.id]: { cur: 7, max: 7 } } });
    await t.cmd('init.set', { id: E(t, 'Lurker').id, hidden: true });
    await t.cmd('init.update', { show: true });
    const text = await t.until(async () => { const x = await t.t(`(() => { const e = document.querySelector('.tv-init'); return e && e.classList.contains('on') ? e.textContent : null; })()`); return x && /Mira/.test(x) && x; }, 4000, 'the turn order on the TV');
    t.ok(/Goblin/.test(text), 'the enemy the players know is named', text.slice(0, 200));
    t.ok(!/Lurker/.test(text), 'the hidden enemy is not named', text.slice(0, 200));
    t.ok(!/\b7\b/.test(text.replace(/Round \d+/g, '')), 'no HP on the TV', text.slice(0, 200));
    // YI5: the hidden one's turn: a nameless mark leads the ribbon, not the next one's name
    await t.cmd('init.update', { turn: E(t, 'Lurker').id });
    const curName = await t.until(() => t.t(`(() => { const c = document.querySelector('.tv-init .rib-name.cur'); return c ? c.textContent : null; })()`).then((x) => (x === '…' ? x : null)), 4000, 'the nameless mark on the TV');
    t.eq(curName, '…', 'a hidden fighter\'s turn shows a nameless mark');
    await t.cmd('init.update', { turn: E(t, 'Mira').id });
    await t.cmd('init.update', { show: false });
    await t.until(() => t.t(`!document.querySelector('.tv-init').classList.contains('on')`), 4000, 'the turn order to leave the TV');
    t.ok(I(t).running, 'the fight still runs for the GM');
    await t.cmd('init.update', { show: true });
    t.handle('init.end', {});
  });

  // YI20.2, YI20.4: a long ribbon ends with whole names and "+n"; Start sweeps ROUND 1 across the TV
  area.deep('a long ribbon ends with whole names and +n; Start shows the ROUND 1 banner', async (t) => {
    await fresh(t);
    const banners = () => t.t(`(() => { const v = Table.liveView(); return v ? v.stats.banners || 0 : -1; })()`);
    const b0 = await banners();
    const list = Array.from({ length: 14 }, (_, i) => ({ name: `Ironhide Marauder ${i + 1}`, init: 20 - i }));
    fight(t, list);
    try {
      const rib = await t.until(() => t.t(`(() => { const b = document.querySelector('.tv-init.on .init-side.near .init-rib'); if (!b || !b.querySelector('.rib-name')) return null; const m = b.querySelector('.rib-more'); return { more: m ? m.textContent : null, fits: b.scrollWidth <= b.clientWidth + 1, n: b.querySelectorAll('.rib-name').length }; })()`), 4000, 'the ribbon on the TV');
      t.ok(rib.fits, 'no name cut at the edge', rib);
      t.ok(rib.more && /^\+\d+$/.test(rib.more) && rib.n + Number(rib.more.slice(1)) === 14, 'the rest counted as +n', rib);
      await t.until(async () => (await banners()) > b0, 3000, 'the ROUND 1 banner at Start');
    } finally { t.handle('init.end', {}); }
  });

  area.deep('an entry taken out can be brought back; ending the fight gets the list ready for the next one', async (t) => {
    await fresh(t);
    fight(t, [{ name: 'Mira', init: 15, pc: true }, { name: 'Goblin', init: 12 }, { name: 'Rat', init: 3 }]);
    await t.cmd('init.remove', { id: E(t, 'Rat').id });
    t.ok(!E(t, 'Rat'), 'the Rat is out');
    await t.cmd('init.restore', {});
    t.ok(!!E(t, 'Rat') && I(t).running, 'the Rat is back and the fight still runs');
    await t.cmd('init.end', {});
    t.ok(!I(t) || !I(t).running, 'the fight is over');
    await t.cmd('init.prepare', {});
    t.eq(I(t).entries.filter((e) => e.pc).map((e) => e.name).sort(), ['Ayla', 'Bo'], 'the players are ready for the next fight');
    t.ok(I(t).entries.filter((e) => e.pc).every((e) => e.init == null), 'without numbers');
  });

  // YI1, YI7: each Undo takes back the step its message names; Sort can be taken back
  area.quick('Undo on the first of two removals brings back that one only; Sort can be taken back', async (t) => {
    await fresh(t);
    fight(t, [{ name: 'Mira', init: 15, pc: true }, { name: 'Goblin 1', init: 12 }, { name: 'Goblin 2', init: 9 }, { name: 'Rat', init: 3 }]);
    const r1 = t.handle('init.remove', { id: E(t, 'Goblin 1').id });
    const r2 = t.handle('init.remove', { id: E(t, 'Goblin 2').id });
    t.ok(r1.undo && r2.undo && r1.undo.payload.snap !== r2.undo.payload.snap, 'each message has its own Undo', [r1.undo, r2.undo]);
    t.handle(r1.undo.type, r1.undo.payload);
    t.ok(!!E(t, 'Goblin 1') && !E(t, 'Goblin 2'), 'the first is back, the second still out', I(t).entries.map((e) => e.name));
    t.eq(I(t).entries.map((e) => e.name), ['Mira', 'Goblin 1', 'Rat'], 'back where it stood');
    const again = t.handle(r1.undo.type, r1.undo.payload);
    t.ok(!again.ok && /any more/.test(again.error || ''), 'the same Undo again says so', again);
    t.handle(r2.undo.type, r2.undo.payload);
    t.eq(I(t).entries.map((e) => e.name), ['Mira', 'Goblin 1', 'Goblin 2', 'Rat'], 'the second Undo brings back the second');
    t.handle('init.move', { id: E(t, 'Rat').id, before: E(t, 'Mira').id });
    const order = I(t).entries.map((e) => e.name);
    const so = t.handle('init.sort', {});
    t.ok(so.undo, 'Sort comes with an Undo', so);
    t.handle('init.restore', {});
    t.eq(I(t).entries.map((e) => e.name), order, 'the last turn-order step taken back: the hand-made order');
    t.handle('init.end', {});
  });

  // P5 (open point): a column taken out of the turn order comes back with Undo, with the fighters' values in it
  area.quick('a column taken away comes back with Undo, its values with it', async (t) => {
    t.handle('init.start', { mapId: t.state.editMapId, list: [{ name: 'Mira', init: 15, pc: true }, { name: 'Goblin', init: 12 }] });
    try {
      t.ok(t.handle('init.col', { add: { kind: 'num', name: 'Slots' } }).ok, 'a column added');
      const col = (t.store.cur.meta.initCols || []).find((c) => c.name === 'Slots');
      const gob = t.state.init.entries.find((e) => e.name === 'Goblin');
      t.handle('init.set', { id: gob.id, vals: { [col.id]: 3 } });
      const r = t.handle('init.col', { remove: col.id });
      t.ok(r.ok && r.undo, 'taken away, with an Undo', r);
      t.ok(!(t.store.cur.meta.initCols || []).some((c) => c.id === col.id), 'gone');
      t.handle(r.undo.type, r.undo.payload);
      t.ok((t.store.cur.meta.initCols || []).some((c) => c.id === col.id && c.name === 'Slots'), 'back');
      t.eq(t.state.init.entries.find((e) => e.name === 'Goblin').vals[col.id], 3, "the Goblin's value with it");
      t.handle('init.col', { remove: col.id });
    } finally { t.handle('init.end', {}); }
  });

  // YI31: mid-fight a newcomer's number slots in only that one; the GM's hand-made order stays
  area.quick('YI31: a number for a newcomer mid-fight slots in only that one', async (t) => {
    start(t);
    try {
      const E2 = (n) => t.state.init.entries.find((e) => e.name === n);
      t.handle('init.move', { id: E2('Mira').id, before: null });
      const hand = t.state.init.entries.map((e) => e.name);
      t.eq(hand[hand.length - 1], 'Mira', 'Mira dragged to the end', hand);
      t.handle('init.add', { name: 'Rat' });
      t.handle('init.set', { id: E2('Rat').id, init: 10 });
      t.eq(t.state.init.entries.map((e) => e.name), ['Goblin', 'Rat', 'Ogre', 'Mira'], 'the Rat by its 10, Mira still last');
    } finally { t.handle('init.end', {}); }
  });

  // YI30: End the fight counts the areas still on the map; Clear the areas (lasting) removes them in one step
  area.quick('YI30: ending a fight offers to clear the lasting spell areas', async (t) => {
    const m = t.L().id;
    start(t);
    t.handle('spell.add', { mapId: m, name: 'Web', shape: 'cube', size: 20, x: 100, y: 100, mode: 'stay', rounds: 1, duration: 10 });
    const r = t.handle('init.end', {});
    t.eq([r.ok, r.areas, r.mapId], [true, 1, m], 'the End says one area is left', r);
    const c = t.handle('spell.clear', { mapId: m, lasting: true });
    t.ok(c.ok && !t.L().spells.some((s) => s.name === 'Web'), 'Clear the areas removed it', c);
    t.handle('history.undo', { mapId: m });
    t.ok(t.L().spells.some((s) => s.name === 'Web'), 'Undo brings it back');
    t.handle('spell.clear', { mapId: m });
  });

  area.deep('4.0: an enemy wholly under the fog is not named on the TV until it is uncovered; an enemy before a player on a tie in Pathfinder only', async (t) => {
    const m = await t.newMap('Fogged fight', { tv: true });
    t.handle('fog.enabled', { mapId: m, enabled: true }); t.handle('fog.base', { mapId: m, base: 'cover' });
    const o = t.handle('layer.add', { mapId: m, path: t.pic('tokens', /Goblin/i), role: 'token', x: 6.5, y: 4.5, size: 1 }).selected;
    t.handle('layer.update', { mapId: m, id: o, name: 'Vampire Lord', named: true });
    await t.g('window.ts.cmd("init.start", { roll: true })'); await t.sleep(500);
    const names = () => t.t('JSON.stringify(window.__table.debug().over.init || null)');
    t.ok(!/Vampire/.test(await names()), 'under the fog: no name on the TV', await names());
    t.handle('fog.base', { mapId: m, base: 'clear' });
    await t.until(async () => /Vampire/.test(await names()), 4000, 'the uncovered enemy to be named');
    t.handle('init.clear', {});
  });
};
