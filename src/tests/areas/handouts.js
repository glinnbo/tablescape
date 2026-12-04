// Handouts: letters, maps and pictures shown big on the table
'use strict';
const fs = require('fs');
const path = require('path');

module.exports = (area) => {
  area.title('Handouts');
  let A = null; let B = null;
  area.before(async (K) => {
    await K.openDemo(); await K.send();
    A = K.pic('handouts');
    // a second handout to show beside the first
    B = path.join(path.dirname(A), `Old map${path.extname(A)}`);
    if (!fs.existsSync(B)) fs.copyFileSync(A, B);
    await K.sleep(300);
    await K.t('window.__table.burn(false)'); // (the fire has its own area: burn.js)
  });

  // what lies on the TV: each handout's box (as drawn, turned), its picture's own size, its turn, and whether it still burns
  const onTv = (t) => t.t(`[...document.querySelectorAll('.tv-handout .ho-item')].map((it) => { const f = it.querySelector('.ho-one'); const i = it.querySelector('img'); const r = f.getBoundingClientRect(); const m = new DOMMatrix(getComputedStyle(f).transform); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: Math.round(i.offsetWidth), h: Math.round(i.offsetHeight), rot: Math.round(((Math.atan2(m.b, m.a) * 180 / Math.PI) + 360) % 360), burning: !!it.querySelector('.ho-burn'), seen: getComputedStyle(i).visibility !== 'hidden', z: Number(it.style.zIndex) }; })`);
  const settled = async (t, n) => t.until(async () => { const x = await onTv(t); return x.length === n && x.every((i) => i.w > 20 && !i.burning && i.seen) && x; }, 6000, `${n} handout${n === 1 ? '' : 's'} lying on the TV`);
  const away = async (t) => { t.handle('handout.hide', {}); await t.until(async () => (await onTv(t)).length === 0, 4000, 'the table to be empty'); };
  const forget = (t) => { delete t.settings.handoutLayout; };
  const lay = (t, p) => { const all = t.settings.handoutLayout || {}; const k = Object.keys(all).find((x) => p.endsWith(x) || x.endsWith(path.basename(p))); return k ? all[k] : null; };
  const win = (t) => t.t('({ w: innerWidth, h: innerHeight })');
  // (here handouts come and go with the plain fade: the fire itself has its own area, burn.js)

  area.quick('a handout comes onto the TV, one copy near the middle and a little tilted, and leaves again', async (t) => {
    forget(t); await away(t);
    t.handle('handout.show', { path: A });
    const tv = await settled(t, 1);
    const w = await win(t);
    t.eq(t.state.handouts.length, 1, 'handouts on the table');
    t.near(tv[0].x, w.w / 2, w.w * 0.08, 'near the middle (from the left)');
    t.near(tv[0].y, w.h / 2, w.h * 0.09, 'near the middle (from the top)');
    const l = lay(t, A);
    t.ok(l && l.v === 2 && l.size === 0.7 && (l.rot <= 7 || l.rot >= 353), 'its place is remembered: tossed, a little tilted', l);
    t.near(Math.max(tv[0].w, tv[0].h), 0.7 * Math.min(w.w, w.h), 3, 'its longer side: 70% of the TV\'s short side');
    t.handle('handout.hide', {});
    t.eq(t.state.handouts.length, 0, 'handouts on the table afterwards');
    await t.until(async () => (await onTv(t)).length === 0, 6000, 'the handout to leave the TV');
  });

  area.quick('a second handout can lie with the first; each goes away on its own', async (t) => {
    forget(t); await away(t);
    t.handle('handout.show', { path: A });
    t.handle('handout.show', { path: B, add: true });
    await settled(t, 2);
    t.eq(t.state.handouts.map((x) => x.name), [path.parse(A).name, 'Old map'], 'the handouts on the table');
    t.handle('handout.hide', { path: A });
    await t.until(async () => (await onTv(t)).length === 1, 4000, 'one handout to stay');
    t.eq(t.state.handouts.map((x) => x.name), ['Old map'], 'the handout left on the table');
    await away(t);
  });

  area.quick('handouts lie under the portraits of a conversation, on both sides of the table', async (t) => {
    forget(t); await away(t);
    const faces = t.lib('portraits');
    t.ok(faces.length >= 1, 'the library has a portrait', faces.length);
    if (t.state.talk) t.handle('talk.off', {});
    t.handle('talk.toggle', { path: faces[0].path });
    t.handle('handout.show', { path: A });
    t.handle('handout.layout', { path: A, patch: { x: 0.5, y: 0.5, rot: 0, size: 3 } }); // (far bigger than the TV: it lies under every portrait)
    await settled(t, 1);
    await t.until(() => t.t(`document.querySelectorAll('.tv-talk.on .talk-npc img').length >= 2 && [...document.querySelectorAll('.tv-talk .talk-npc')].every((n) => n.getBoundingClientRect().height > 20)`), 6000, 'the portrait on both sides of the TV');
    // what lies on top at the middle of each portrait (the TV's layers take no clicks, so the test lets them for a moment)
    const top = await t.t(`(() => {
      const st = document.createElement('style'); st.textContent = '#table-overlays, #table-overlays * { pointer-events: auto !important; }'; document.head.append(st);
      const out = [...document.querySelectorAll('.tv-talk .talk-npc')].map((n) => {
        const r = n.getBoundingClientRect(); const x = r.left + r.width / 2; const y = r.top + r.height / 2;
        const all = document.elementsFromPoint(x, y);
        return { far: !!n.closest('.far'), npc: all.findIndex((e) => e.closest('.talk-npc')), ho: all.findIndex((e) => e.closest('.tv-handout')) };
      });
      st.remove();
      return out;
    })()`);
    t.ok(top.some((o) => o.far) && top.some((o) => !o.far), 'a portrait on each side', top);
    for (const o of top) t.ok(o.npc >= 0 && o.ho >= 0 && o.npc < o.ho, `the portrait on the ${o.far ? 'far' : 'near'} side lies over the handout`, o);
    t.handle('talk.off', {});
    await away(t);
  });

  area.quick('showing a handout alone replaces what lies there', async (t) => {
    forget(t); await away(t);
    t.handle('handout.show', { path: A });
    t.handle('handout.show', { path: B });
    await t.sleep(300);
    t.eq(t.state.handouts.map((x) => x.name), ['Old map'], 'the handouts on the table');
    await away(t);
  });

  area.quick('placed, sized and turned to any angle, a handout lies so on the TV; the layout is remembered', async (t) => {
    forget(t); await away(t);
    t.handle('handout.show', { path: B });
    t.handle('handout.layout', { path: B, patch: { x: 0.25, y: 0.6, rot: 37, size: 0.4 } });
    const w = await win(t);
    const one = (await settled(t, 1))[0];
    t.near(one.x, w.w * 0.25, w.w * 0.02, 'its centre from the left');
    t.near(one.y, w.h * 0.6, w.h * 0.02, 'its centre from the top');
    t.eq(one.rot, 37, 'its turn');
    t.near(Math.max(one.w, one.h), 0.4 * Math.min(w.w, w.h), 3, 'its size');
    await away(t);
    t.handle('handout.show', { path: B });
    const again = (await settled(t, 1))[0];
    t.near(again.x, w.w * 0.25, w.w * 0.02, 'its place when shown again');
    t.eq(again.rot, 37, 'its turn when shown again');
    await away(t);
  });

  area.quick('ten handouts lie on the table at once, the eleventh is refused; the one touched lies on top', async (t) => {
    forget(t); await away(t);
    const dir = path.dirname(A); const more = [];
    for (let i = 1; i <= 11; i++) { const f = path.join(dir, `Page ${i}${path.extname(A)}`); if (!fs.existsSync(f)) fs.copyFileSync(A, f); more.push(f); }
    for (const f of more.slice(0, 10)) t.ok(t.handle('handout.show', { path: f, add: true }).ok, `${path.parse(f).name} shown`);
    t.eq(t.state.handouts.length, 10, 'handouts on the table');
    const no = t.handle('handout.show', { path: more[10], add: true });
    t.ok(!no.ok && /10 handouts/.test(no.error || ''), 'the eleventh is refused, with a reason', no);
    await settled(t, 10);
    t.handle('handout.front', { path: more[2] });
    t.eq(t.state.handouts[9].path, more[2], 'the one touched is the last in the list');
    await t.until(async () => { const x = await onTv(t); return x.length === 10 && Math.max(...x.map((i) => i.z)) === 10; }, 3000, 'the order on the TV');
    await away(t);
    for (const f of more) try { fs.unlinkSync(f); } catch {}
  });

  // ---------- the small TV of the Handouts window (Glinn, 29 Nov 2026: one window; it was the Handout table) ----------
  const HT = '.fp[data-id="handouts"]';
  const table = async (t) => {
    await t.g(`Play.TB.openPanel('handouts')`);
    await t.until(async () => (await t.panels()).some((p) => p.id === 'handouts'), 3000, 'the Handouts window');
    await t.until(() => t.rect(`${HT} .hot-stage`), 3000, 'its small TV');
  };
  const group = async (t, v) => { await t.g(`document.querySelector('${HT} > .ho-tabs [data-v="${v}"]').click()`); await t.sleep(250); };
  const bag = (t) => t.store.cur.meta.partyBag || [];
  const closeTable = (t) => t.g(`(() => { const b = document.querySelector('${HT} .fp-close'); if (b) b.click(); })()`);

  area.quick('the small TV of the Handouts window shows what lies on the TV; dragging a handout there moves it on the TV while you drag', async (t) => {
    forget(t); await away(t); await table(t);
    t.handle('handout.show', { path: A });
    t.handle('handout.layout', { path: A, patch: { x: 0.3, y: 0.3, rot: 0, size: 0.3 } });
    await settled(t, 1);
    await t.until(() => t.rect(`${HT} .hot-item`), 4000, 'the handout in the picture of the TV');
    await t.sleep(200);
    const st = await t.rect(`${HT} .hot-stage`);
    t.ok(st.w >= 600, 'the picture of the TV is big', st);
    const it = await t.rect(`${HT} .hot-item`);
    t.near(it.cx, st.x + st.w * 0.3, st.w * 0.02, 'it lies there as on the TV');
    // press, move, and look at the TV before letting go
    const from = { x: it.cx, y: it.cy }; const to = { x: st.x + st.w * 0.7, y: st.y + st.h * 0.65 };
    await t.mouse('mouseMove', from.x, from.y, 'left');
    await t.mouse('mouseDown', from.x, from.y, 'left');
    for (let i = 1; i <= 6; i++) { await t.mouse('mouseMove', from.x + ((to.x - from.x) * i) / 6, from.y + ((to.y - from.y) * i) / 6, 'left', { modifiers: ['leftButtonDown'] }); await t.sleep(40); }
    const w = await win(t);
    await t.until(async () => { const x = await onTv(t); return x.length === 1 && Math.abs(x[0].x - w.w * 0.7) < w.w * 0.03; }, 3000, 'the TV to follow while the button is still down');
    t.ok(Math.abs(lay(t, A).x - 0.7) < 0.03, 'main knows the place already', lay(t, A));
    await t.mouse('mouseUp', to.x, to.y, 'left');
    await t.until(() => { const l = lay(t, A); return l && Math.abs(l.x - 0.7) < 0.03 && Math.abs(l.y - 0.65) < 0.04; }, 3000, 'the layout to be saved on letting go');
    await away(t); await closeTable(t);
  });

  area.quick('on the small TV a corner sizes a handout and the knob turns it to any angle; the quarter buttons make it straight', async (t) => {
    forget(t); await away(t); await table(t);
    t.handle('handout.show', { path: A });
    t.handle('handout.layout', { path: A, patch: { x: 0.5, y: 0.5, rot: 0, size: 0.3 } });
    await settled(t, 1);
    await t.until(() => t.rect(`${HT} .hot-item`), 4000, 'the handout in the picture of the TV');
    await t.clickSel(`${HT} .hot-item img`);
    await t.until(() => t.rect(`${HT} .hot-tools .hot-h.se`), 3000, 'its corners once it is picked');
    const it = await t.rect(`${HT} .hot-item`);
    const se = await t.rect(`${HT} .hot-tools .hot-h.se`);
    // twice as far from its middle: twice as big
    await t.drag({ x: se.cx, y: se.cy }, { x: it.cx + (se.cx - it.cx) * 2, y: it.cy + (se.cy - it.cy) * 2 }, 6);
    await t.until(() => { const l = lay(t, A); return l && Math.abs(l.size - 0.6) < 0.05; }, 3000, 'twice the size', lay(t, A));
    await t.sleep(200);
    const now = await t.rect(`${HT} .hot-item`);
    const knob = await t.rect(`${HT} .hot-tools .hot-turn`);
    // the knob is above it: pulled round to its right side and a little further it turns just that far (it does not catch at a quarter)
    const r = now.cy - knob.cy;
    await t.drag({ x: knob.cx, y: knob.cy }, { x: now.cx + r, y: now.cy + r * 0.06 }, 8);
    await t.until(() => { const l = lay(t, A); return l && l.rot > 91 && l.rot < 97; }, 3000, 'a little more than a quarter turn, as dragged', lay(t, A));
    const tv = (await settled(t, 1))[0];
    t.ok(tv.rot > 91 && tv.rot < 97, 'turned on the TV too', tv.rot);
    await t.clickSel(`${HT} [data-tip="Turn it a quarter to the left"]`);
    await t.until(() => lay(t, A).rot === 0, 3000, 'the quarter button to make it straight', lay(t, A));
    await t.clickSel(`${HT} .hot-tools .hot-x`);
    await t.until(() => t.state.handouts.length === 0, 3000, 'the ✕ to put it away');
    await away(t); await closeTable(t);
  });

  // Beta 3.7
  area.quick('a handout can be far bigger than the TV: the picture of the TV cuts it off at the edge and its handles stay inside', async (t) => {
    forget(t); await away(t); await table(t);
    t.handle('handout.show', { path: A });
    t.handle('handout.layout', { path: A, patch: { x: 0.5, y: 0.5, rot: 20, size: 3 } });
    t.eq(lay(t, A).size, 3, 'three times the TV\'s short side is allowed');
    const tv = (await settled(t, 1))[0];
    const w = await win(t);
    t.near(Math.max(tv.w, tv.h), 3 * Math.min(w.w, w.h), 6, 'that big on the TV');
    await t.until(() => t.rect(`${HT} .hot-item`), 4000, 'the handout in the picture of the TV');
    await t.sleep(200);
    const st = await t.rect(`${HT} .hot-stage`);
    const it = await t.rect(`${HT} .hot-item`);
    t.ok(it.w > st.w * 1.2, 'it is bigger than the picture of the TV', [it.w, st.w]);
    t.eq(await t.g(`getComputedStyle(document.querySelector('${HT} .hot-clip')).overflow`), 'hidden', 'what lies outside is cut off');
    // what is seen of it at a spot just outside the picture of the TV: not the handout
    const outside = await t.g(`(() => { const r = document.querySelector('${HT} .hot-stage').getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top - 8); return !!e && !!e.closest('.hot-item'); })()`);
    t.ok(!outside, 'above the picture of the TV the handout is not in the way');
    for (const sel of ['.hot-h.nw', '.hot-h.ne', '.hot-h.se', '.hot-h.sw', '.hot-turn', '.hot-x']) {
      const r = await t.rect(`${HT} .hot-tools ${sel}`);
      t.ok(r && r.x >= st.x - 1 && r.y >= st.y - 1 && r.x + r.w <= st.x + st.w + 1 && r.y + r.h <= st.y + st.h + 1, `${sel} stays inside`, [r, st]);
    }
    // a corner still sizes it, from where it is
    const se = await t.rect(`${HT} .hot-tools .hot-h.se`);
    await t.drag({ x: se.cx, y: se.cy }, { x: st.x + st.w / 2 + (se.cx - st.x - st.w / 2) * 0.5, y: st.y + st.h / 2 + (se.cy - st.y - st.h / 2) * 0.5 }, 6);
    await t.until(() => { const l = lay(t, A); return l && Math.abs(l.size - 1.5) < 0.15; }, 3000, 'half as far from the middle: half the size', lay(t, A));
    // its middle may leave the TV, but not all of it
    t.handle('handout.layout', { path: A, patch: { x: -0.4, y: 0.5 } });
    t.eq(lay(t, A).x, -0.4, 'its middle left of the TV');
    await away(t); await closeTable(t);
  });

  area.quick('a spread keeps what lies on the table, each in its place, and brings it back with one click', async (t) => {
    forget(t); await away(t); await table(t);
    t.handle('handout.show', { path: A });
    t.handle('handout.show', { path: B, add: true });
    t.handle('handout.layout', { path: A, patch: { x: 0.2, y: 0.3, rot: 15, size: 0.35 } });
    t.handle('handout.layout', { path: B, patch: { x: 0.75, y: 0.6, rot: 200, size: 0.5 } });
    const saved = t.handle('handout.spread.save', { name: 'The evidence' });
    t.ok(saved.ok, 'saved', saved);
    t.eq((t.store.cur.meta.handoutSpreads || []).map((x) => [x.name, x.items.length]), [['The evidence', 2]], 'the campaign\'s spreads');
    await away(t);
    // moved meanwhile: the spread puts them back
    t.handle('handout.layout', { path: A, patch: { x: 0.9, y: 0.9, rot: 0, size: 1 } });
    await t.clickText(`${HT} .btn`, 'Spreads');
    const menu = await t.until(() => t.menu(), 3000, 'the Spreads menu');
    t.ok(menu.some((x) => /^The evidence \(2\)/.test(x)) && menu.some((x) => /^Save what lies here/.test(x)), 'the spread and Save are offered', menu);
    await t.menuPick('The evidence (2)');
    const tv = await settled(t, 2);
    const w = await win(t);
    t.eq(t.state.handouts.map((x) => x.name), [path.parse(A).name, 'Old map'], 'both are back on the table');
    t.near(tv[0].x, w.w * 0.2, w.w * 0.02, 'the first lies where it lay');
    t.eq([tv[0].rot, tv[1].rot], [15, 200], 'turned as they were');
    t.ok(t.handle('handout.spread.remove', { id: saved.id }).ok, 'removed');
    t.eq((t.store.cur.meta.handoutSpreads || []).length, 0, 'spreads left');
    await away(t); await closeTable(t);
  });

  area.quick('the Handouts window counts what lies on the table; Clear the table clears it', async (t) => {
    forget(t); await away(t); await table(t);
    t.handle('handout.show', { path: A });
    t.handle('handout.show', { path: B, add: true });
    await t.until(() => t.g(`/^2 of 10/.test((document.querySelector('${HT} .hot-count') || {}).textContent || '')`), 4000, 'the window to count them');
    await t.clickText(`${HT} .btn`, 'Clear the table');
    await t.until(() => t.state.handouts.length === 0, 3000, 'the table to be cleared');
    await away(t); await closeTable(t);
  });

  area.quick('a handout shown is noted under Shown today and in the session log', async (t) => {
    forget(t); await away(t);
    t.handle('handout.show', { path: A });
    await t.sleep(300);
    t.ok((t.state.handoutSeen || []).some((x) => x.path === A), 'it is among the handouts shown today');
    const log = (t.store.cur.meta.notes || {}).text || '';
    t.ok(log.includes(`Handout shown: ${path.parse(A).name}`), 'the session log has a line for it', log.slice(-160));
    await away(t);
  });

  // ---------- the Party bag (Glinn, 29 Nov 2026): the handouts the party has ----------
  area.quick('the Party bag: a handout goes in by hand, for the party or one character; out again with Undo; the log says so', async (t) => {
    forget(t); await away(t);
    t.store.cur.meta.partyBag = []; t.store.cur.meta.notes = { text: '' };
    t.handle('party.set', { names: ['Mira', 'Thorin'] });
    const r = t.handle('handout.bag', { path: A });
    t.ok(r.ok && r.undo && r.undo.type === 'handout.unbag', 'into the bag, with a way back', r);
    t.eq(bag(t).map((x) => [x.name, x.to, !!x.rel, typeof x.ch]), [[path.parse(A).name, 'all', true, 'string']], 'it is the party\'s, kept by its place in the library, with the chapter it was found in');
    t.eq(t.state.handouts.length, 0, 'nothing is put on the table for it');
    t.ok(String(t.store.cur.meta.notes.text).includes(`Into the party bag: ${path.parse(A).name}`), 'the session log has a line for it', t.store.cur.meta.notes.text);
    t.eq(t.handle('handout.bag', { path: A }).same, true, 'in it already: nothing changes');
    t.eq(bag(t).length, 1, 'still once');
    t.handle('handout.bag', { path: A, to: 'Mira' });
    t.eq(bag(t)[0].to, ['Mira'], 'one character has it');
    t.handle('handout.bag', { path: A, to: 'Nobody' });
    t.eq(bag(t)[0].to, 'all', 'a name that is not in the party: the party has it');
    t.handle('handout.bag', { path: B, to: 'Thorin' });
    t.eq(bag(t).map((x) => x.name), ['Old map', path.parse(A).name], 'the newest first');
    await t.settle();
    const st = await t.until(async () => { const x = await t.g('Play.state().partyBag'); return x && x.length === 2 && x; }, 4000, 'the bag on the GM screen');
    t.eq(st.map((x) => [x.name, x.to, x.missing]), [['Old map', ['Thorin'], false], [path.parse(A).name, 'all', false]], 'the GM screen knows the bag');
    const at = bag(t)[1].at; const ch = bag(t)[1].ch;
    const out = t.handle('handout.unbag', { path: A });
    t.eq(bag(t).map((x) => x.name), ['Old map'], 'taken out');
    const lines = String(t.store.cur.meta.notes.text).split('\n').length;
    t.handle(out.undo.type, out.undo.payload);
    t.eq(bag(t).map((x) => [x.name, x.at, x.ch]), [['Old map', bag(t)[0].at, bag(t)[0].ch], [path.parse(A).name, at, ch]], 'Undo puts it back as it was, in its place');
    t.eq(String(t.store.cur.meta.notes.text).split('\n').length, lines, 'and writes no second line');
    // a player renamed: what is theirs stays theirs
    t.handle('handout.bag', { path: A, to: 'Mira' });
    t.handle('init.prepare', {});
    const e = (t.state.init.entries || []).find((x) => x.pc && x.name === 'Mira');
    if (e) { t.handle('init.set', { id: e.id, name: 'Mirabel' }); t.eq(bag(t).find((x) => x.name === path.parse(A).name).to, ['Mirabel'], 'a renamed player keeps their thing'); }
    t.store.cur.meta.partyBag = []; t.handle('party.set', { names: [] });
    await away(t);
  });

  area.quick('an old campaign: every handout marked for the phones is in the Party bag, with the same players', async (t) => {
    forget(t); await away(t);
    t.handle('party.set', { names: ['Mira', 'Thorin'] });
    const L = require('../../library');
    t.store.cur.meta.partyBag = [];
    t.store.cur.meta.handoutShare = { [L.toRef(A).rel]: { to: 'all', sent: 1000 }, [L.toRef(B).rel]: { to: ['Mira'], sent: 2000 } };
    t.handle('handout.hide', {}); // (anything that sends the state round: the bag is looked at)
    await t.until(() => !('handoutShare' in t.store.cur.meta), 3000, 'the old marks to move'); await t.settle();
    const st = await t.until(async () => { const x = await t.g('Play.state().partyBag'); return x && x.length === 2 && x[0].name === 'Old map' && x; }, 4000, 'the bag on the GM screen');
    t.eq(st.map((x) => [x.name, x.to, x.missing]), [['Old map', ['Mira'], false], [path.parse(A).name, 'all', false]], 'both are in the bag, for the same players, the newest first');
    t.ok(!('handoutShare' in t.store.cur.meta), 'the old marks are gone', Object.keys(t.store.cur.meta));
    // an old remote deck or slot that still sends the old command
    t.handle('handout.share', { path: B, to: null });
    t.eq(bag(t).map((x) => x.name), [path.parse(A).name], 'the old "take it back" takes it out of the bag');
    t.handle('handout.share', { path: B, to: ['Thorin'] });
    t.eq(bag(t).find((x) => x.name === 'Old map').to, ['Thorin'], 'the old "only for" puts it in for that player');
    t.store.cur.meta.partyBag = []; t.handle('party.set', { names: [] });
    await away(t);
  });

  area.quick('the Party bag is kept when a handout is renamed in the library, goes into a full export with its picture, and stays out of an adventure', async (t) => {
    forget(t); await away(t);
    const L = require('../../library'); const Transfer = require('../../transfer');
    const C = path.join(path.dirname(A), `Bagged${path.extname(A)}`);
    fs.copyFileSync(A, C); await t.sleep(300);
    t.store.cur.meta.partyBag = [];
    t.handle('handout.bag', { path: C });
    t.eq(bag(t).map((x) => x.rel), [L.toRef(C).rel], 'in the bag');
    const r = await t.g(`window.ts.library('rename', { path: ${JSON.stringify(C)}, name: 'Renamed in the bag' })`);
    t.ok(r && r.ok, 'renamed in the library', r);
    t.eq(bag(t).map((x) => [x.rel, fs.existsSync(L.resolveRef(x))]), [[L.toRef(r.path).rel, true]], 'its entry follows the file');
    t.store.flush();
    const full = Transfer.plan(t.store.cur.dir, { kind: 'full' });
    const meta = JSON.parse(full.json[0].data);
    t.eq((meta.partyBag || []).map((x) => x.rel), [L.toRef(r.path).rel], 'a full export carries the bag');
    t.ok(full.lib.some((x) => x.rel === L.toRef(r.path).rel), 'and the picture of what is in it', full.lib.map((x) => x.rel).filter((x) => /Handouts/.test(x)));
    const adv = Transfer.plan(t.store.cur.dir, { kind: 'adventure' });
    t.ok(!('partyBag' in JSON.parse(adv.json[0].data)), 'an adventure goes out as prepared: no bag');
    t.store.cur.meta.partyBag = [];
    try { fs.unlinkSync(r.path); } catch { /* */ }
    await away(t);
  });

  // ---------- deep ----------
  const P = '.fp[data-id="handouts"]';
  const panel = async (t) => { await t.g(`Play.TB.openPanel('handouts')`); await t.until(async () => (await t.panels()).some((p) => p.id === 'handouts'), 3000, 'the Handouts panel'); };

  area.deep('on the small TV the turn buttons turn in quarter steps, the wheel sizes and Shift + wheel turns', async (t) => {
    forget(t); await away(t); await table(t);
    t.handle('handout.show', { path: A });
    t.handle('handout.layout', { path: A, patch: { x: 0.5, y: 0.5, rot: 20, size: 0.3 } });
    await settled(t, 1);
    await t.until(() => t.rect(`${HT} [data-tip="Turn it a quarter to the right"]`), 4000, 'the turn buttons');
    await t.clickSel(`${HT} [data-tip="Turn it a quarter to the right"]`);
    await t.until(() => lay(t, A).rot === 90, 3000, 'to the next quarter on the right', lay(t, A));
    await t.clickSel(`${HT} [data-tip="Turn it a quarter to the right"]`);
    await t.until(() => lay(t, A).rot === 180, 3000, 'another quarter');
    await t.clickSel(`${HT} [data-tip="Turn it a quarter to the left"]`);
    await t.until(() => lay(t, A).rot === 90, 3000, 'a quarter back');
    const it = await t.rect(`${HT} .hot-item`);
    const gm = t.gm().webContents;
    gm.sendInputEvent({ type: 'mouseMove', x: Math.round(it.cx), y: Math.round(it.cy) });
    for (let i = 0; i < 5; i++) { gm.sendInputEvent({ type: 'mouseWheel', x: Math.round(it.cx), y: Math.round(it.cy), deltaX: 0, deltaY: 100 }); await t.sleep(30); }
    await t.until(() => lay(t, A).size > 0.38, 3000, 'the wheel to make it bigger', lay(t, A));
    for (let i = 0; i < 2; i++) { gm.sendInputEvent({ type: 'mouseWheel', x: Math.round(it.cx), y: Math.round(it.cy), deltaX: 0, deltaY: 100, modifiers: ['shift'] }); await t.sleep(30); }
    await t.until(() => lay(t, A).rot !== 90, 3000, 'Shift + wheel to turn it', lay(t, A));
    // Beta 3.8: Ctrl + wheel turns the picked handout too, also with the pointer beside it
    await t.sleep(400);
    const before = lay(t, A).rot;
    const st = await t.rect(`${HT} .hot-stage`);
    const off = { x: Math.round(st.x + 12), y: Math.round(st.y + 12) };
    gm.sendInputEvent({ type: 'mouseMove', x: off.x, y: off.y });
    for (let i = 0; i < 3; i++) { gm.sendInputEvent({ type: 'mouseWheel', x: off.x, y: off.y, deltaX: 0, deltaY: -100, modifiers: ['control'] }); await t.sleep(30); }
    await t.until(() => Math.abs((((lay(t, A).rot - before) % 360) + 540) % 360 - 180) === 15, 3000, 'Ctrl + wheel to turn it three steps of 5 degrees', [before, lay(t, A)]);
    const size = lay(t, A).size;
    for (let i = 0; i < 2; i++) { gm.sendInputEvent({ type: 'mouseWheel', x: off.x, y: off.y, deltaX: 0, deltaY: -100 }); await t.sleep(30); }
    await t.sleep(400);
    t.eq(lay(t, A).size, size, 'beside the handout the plain wheel leaves it alone');
    await away(t); await closeTable(t);
  });

  area.deep('the shelf: a click shows a handout alone, + adds it to what lies there; a handout shown for the first time keeps the place it was tossed to', async (t) => {
    forget(t); await away(t); await table(t);
    t.state.handoutSeen = [];
    const ch = t.store.cur.meta.chapters.find((c) => (c.maps || []).some((m) => (m.id || m) === t.state.editMapId)) || t.store.cur.meta.chapters[0];
    t.ok(t.handle('ready.set', { chapterId: ch.id, kind: 'handouts', items: [{ path: A, name: path.parse(A).name }, { path: B, name: 'Old map' }] }).ok, 'both put on the Ready list');
    await group(t, 'ready');
    await t.until(() => t.findText(`${P} .ho-row .talk-pick .talk-name`, 'Old map'), 4000, 'both handouts ready on the shelf');
    t.eq(await t.g(`document.querySelector('${P} .ho-shelf .tok-group span').textContent`), `Ready · ${ch.name}`, 'the shelf says whose Ready list it is');
    await t.clickText(`${P} .ho-row .talk-pick .talk-name`, path.parse(A).name);
    await t.until(() => t.state.handouts.length === 1, 3000, 'the first on the table');
    await t.clickText(`${P} .ho-row .talk-pick .talk-name`, 'Old map');
    await t.until(() => t.state.handouts.length === 1 && t.state.handouts[0].path === B, 3000, 'a click shows the second alone');
    await t.until(() => t.rect(`${P} .ho-row .talk-pick:not(.on) .ho-add`), 3000, 'the + on the one that does not lie there');
    await t.g(`document.querySelector('${P} .ho-row .talk-pick:not(.on) .ho-add').click()`);
    await t.until(() => t.state.handouts.length === 2, 3000, '+ adds the first to it');
    const first = { ...lay(t, B) };
    t.ok(first.v === 2, 'the second got a place of its own', { keys: Object.keys(t.settings.handoutLayout || {}), on: t.state.handouts.map((x) => x.path), B });
    await away(t);
    t.handle('handout.show', { path: B });
    t.eq(lay(t, B), first, 'shown again it lies as before');
    // the groups: Shown today has both, All has the library's handouts with its search and From this PC
    await group(t, 'seen');
    await t.until(async () => (await t.g(`document.querySelectorAll('${P} .ho-row .talk-pick').length`)) === 2, 3000, 'both under Shown today');
    await group(t, 'all');
    await t.until(() => t.rect(`${P} .ho-all input[type="search"]`), 3000, 'the search of All');
    t.ok(await t.findText(`${P} .ho-all .btn`, 'From this PC'), 'From this PC is there');
    t.ok((await t.g(`document.querySelectorAll('${P} .ho-all .pl-it').length`)) >= 2, 'the library\'s handouts');
    // (Glinn, 30 Nov 2026) All is one row as well: it scrolls sideways
    const one = await t.g(`(() => { const g = document.querySelector('${P} .ho-all .pl-grid'); const cs = getComputedStyle(g); return { wrap: cs.flexWrap, ox: cs.overflowX, tops: [...g.querySelectorAll('.pl-it')].map((x) => Math.round(x.getBoundingClientRect().top)) }; })()`);
    t.ok(one.wrap === 'nowrap' && one.ox === 'auto' && new Set(one.tops).size === 1, 'All is one row that scrolls sideways', one);
    t.eq((await t.panels()).filter((p) => ['hotable', 'handlist'].includes(p.id)).length, 0, 'no second or third window');
    await group(t, 'ready');
    await away(t); await closeTable(t);
  });

  area.deep('Into the bag under the small TV, the bag button on a Shown today tile, whose it is, and ✕ with Undo; a handout dragged onto the Party bag group goes in', async (t) => {
    forget(t); await away(t); await table(t);
    t.store.cur.meta.partyBag = []; t.state.handoutSeen = [];
    t.handle('party.set', { names: ['Mira', 'Thorin'] });
    t.handle('handout.show', { path: A });
    await t.until(() => t.findText(`${HT} .hot-bar .ho-inbag`, 'Into the bag'), 4000, 'Into the bag under the small TV');
    t.eq(await t.g(`document.querySelectorAll('${HT} .ho-phone').length`), 0, 'no phone button any more');
    await t.clickSel(`${HT} .hot-bar .ho-inbag`);
    await t.until(() => bag(t).length === 1 && bag(t)[0].to === 'all', 3000, 'the picked handout in the bag, for the party');
    await t.until(() => t.findText(`${HT} .hot-bar .ho-inbag`, 'In the bag · The party'), 3000, 'the button says so');
    await t.clickSel(`${HT} .hot-bar .ho-inbag`);
    const menu = await t.until(() => t.menu(), 3000, 'the menu of who has it');
    t.ok(menu.some((x) => /^The party/.test(x)) && menu.some((x) => /Mira/.test(x)) && menu.some((x) => /Thorin/.test(x)) && menu.some((x) => /Take it out of the bag/.test(x)), 'the party, each character, and out again', menu);
    await t.menuPick('Mira');
    await t.until(() => Array.isArray(bag(t)[0].to) && bag(t)[0].to[0] === 'Mira', 3000, 'Mira has it');
    // the Party bag group: its tile says who has it; ✕ takes it out, Undo puts it back
    await group(t, 'bag');
    await t.until(() => t.findText(`${HT} .ho-row .talk-pick .ho-who`, 'Mira'), 3000, 'the tile names Mira');
    t.eq(await t.g(`document.querySelector('${HT} .ho-shelf .tok-group span').textContent`), 'Party bag · 1', 'the shelf counts the bag');
    await t.g(`document.querySelectorAll('.toast').forEach((x) => x.remove())`);
    await t.g(`document.querySelector('${HT} .ho-row .talk-pick .ho-out').click()`);
    await t.until(() => bag(t).length === 0, 3000, '✕ takes it out');
    await t.until(() => t.g(`!![...document.querySelectorAll('.toast button')].find((b) => /Undo/.test(b.textContent))`), 3000, 'a word about it with Undo');
    await t.g(`[...document.querySelectorAll('.toast button')].find((b) => /Undo/.test(b.textContent)).click()`);
    await t.until(() => bag(t).length === 1 && Array.isArray(bag(t)[0].to) && bag(t)[0].to[0] === 'Mira', 3000, 'Undo puts it back, still Mira\'s');
    // a click on a bag tile: on the table again
    await away(t);
    await t.clickText(`${HT} .ho-row .talk-pick .talk-name`, path.parse(A).name);
    await t.until(() => t.state.handouts.length === 1 && t.state.handouts[0].path === A, 3000, 'a click on its tile shows it again');
    // Shown today: the bag button on a tile
    t.handle('handout.show', { path: B, add: true });
    await group(t, 'seen');
    await t.until(async () => (await t.g(`document.querySelectorAll('${HT} .ho-row .talk-pick .ho-bag').length`)) === 2, 3000, 'a bag button on each Shown today tile');
    t.eq(await t.g(`[...document.querySelectorAll('${HT} .ho-row .talk-pick')].map((e) => [e.querySelector('.talk-name').textContent, e.querySelector('.ho-bag').classList.contains('on')])`), [['Old map', false], [path.parse(A).name, true]], 'lit on the one that is in the bag');
    await t.g(`[...document.querySelectorAll('${HT} .ho-row .talk-pick')].find((e) => e.querySelector('.talk-name').textContent === 'Old map').querySelector('.ho-bag').click()`);
    await t.until(() => bag(t).length === 2, 3000, 'the bag button puts it in');
    // dragged onto the Party bag group
    t.handle('handout.unbag', { path: B });
    const drop = await t.g(`(() => {
      const tab = document.querySelector('${HT} > .ho-tabs [data-v="bag"]'); const dt = new DataTransfer();
      dt.setData('application/x-ts-asset', JSON.stringify({ path: ${JSON.stringify(B)}, name: 'Old map', cat: 'handouts', kind: 'image' }));
      const over = new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }); tab.dispatchEvent(over);
      tab.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
      return over.defaultPrevented;
    })()`);
    t.eq(drop, true, 'the Party bag group takes a handout dragged onto it');
    await t.until(() => bag(t).length === 2, 3000, 'dropped there it is in the bag');
    // dragged from the shelf onto the small TV: it lies where it is dropped
    await away(t);
    const sr = await t.rect(`${HT} .hot-stage`);
    await t.g(`(() => {
      const st = document.querySelector('${HT} .hot-stage'); const dt = new DataTransfer();
      dt.setData('application/x-ts-asset', JSON.stringify({ path: ${JSON.stringify(B)}, name: 'Old map', cat: 'handouts', kind: 'image' }));
      const o = { dataTransfer: dt, bubbles: true, cancelable: true, clientX: ${sr.x + sr.w * 0.25}, clientY: ${sr.y + sr.h * 0.7} };
      st.dispatchEvent(new DragEvent('dragover', o)); st.dispatchEvent(new DragEvent('drop', o));
    })()`);
    await t.until(() => t.state.handouts.length === 1 && t.state.handouts[0].path === B, 3000, 'dropped on the small TV it lies on the table');
    t.near(lay(t, B).x, 0.25, 0.02, 'where it was dropped (across)'); t.near(lay(t, B).y, 0.7, 0.02, 'where it was dropped (down)');
    t.store.cur.meta.partyBag = []; t.handle('party.set', { names: [] });
    await group(t, 'ready');
    await away(t); await closeTable(t);
  });

  area.deep('the window\'s corner sizes it: the small TV grows, the thumbnails keep their size; its groups stand at its side', async (t) => {
    forget(t); await away(t); await table(t);
    const ch = t.store.cur.meta.chapters[0];
    t.handle('ready.set', { chapterId: ch.id, kind: 'handouts', items: [{ path: A, name: path.parse(A).name }, { path: B, name: 'Old map' }] });
    await group(t, 'ready');
    await t.until(() => t.rect(`${HT} .ho-row .talk-pick`), 3000, 'a thumbnail');
    const st0 = await t.rect(`${HT} .hot-stage`); const th0 = await t.rect(`${HT} .ho-row .talk-pick`);
    const g = await t.rect(`${HT} .hot-grip`);
    await t.drag({ x: g.x + g.w / 2, y: g.y + g.h / 2 }, { x: g.x + g.w / 2 + 120, y: g.y + g.h / 2 + 40 });
    await t.sleep(300);
    const st1 = await t.rect(`${HT} .hot-stage`); const th1 = await t.rect(`${HT} .ho-row .talk-pick`);
    t.near(st1.w, st0.w + 120, 6, 'the small TV is wider by what the corner was dragged');
    t.eq([Math.round(th1.w), Math.round(th1.h)], [Math.round(th0.w), Math.round(th0.h)], 'a thumbnail is as big as before');
    const fp = await t.rect(HT); const tabs = await t.rect(`${HT} > .ho-tabs`);
    t.ok(tabs.x >= fp.x + fp.w - 3 || tabs.x + tabs.w <= fp.x + 3, 'the groups stand at the window\'s side, not in it', [fp, tabs]);
    t.eq(await t.g(`[...document.querySelectorAll('${HT} > .ho-tabs .tile span')].map((e) => e.textContent)`), ['Ready', 'Party bag', 'Shown today', 'All'], 'Ready, Party bag, Shown today, All');
    await t.drag({ x: g.x + g.w / 2 + 120, y: g.y + g.h / 2 + 40 }, { x: g.x + g.w / 2, y: g.y + g.h / 2 });
    await away(t); await closeTable(t);
  });

  area.deep('with the session log switched off, showing a handout writes no line', async (t) => {
    forget(t); await away(t);
    await t.g(`window.ts.settings({ handout: { log: false } })`);
    await t.until(() => t.settings.handout && t.settings.handout.log === false, 3000, 'the setting');
    const before = ((t.store.cur.meta.notes || {}).text || '').length;
    t.handle('handout.show', { path: B });
    await t.sleep(300);
    t.eq(((t.store.cur.meta.notes || {}).text || '').length, before, 'the length of the session log');
    await t.g(`window.ts.settings({ handout: { log: true } })`);
    await away(t);
  });

  // P1 (open point): a line Tablescape adds to the session log while the GM types ("Handout shown") is kept when the
  // typed text is saved (before, the typed text replaced it)
  area.quick('the session log keeps a "Handout shown" line added while the GM types', async (t) => {
    const was = (t.store.cur.meta.notes || {}).text || '';
    t.settings.handout = { ...(t.settings.handout || {}), log: true };
    try {
      const base = t.handle('notes.set', { text: 'Before the evening', base: was }).text;
      await away(t);
      t.handle('handout.show', { path: A });
      const added = (t.store.cur.meta.notes || {}).text || '';
      t.ok(/Handout shown/.test(added), 'the line is added', added.slice(-80));
      const r = t.handle('notes.set', { text: `${base}
Typed while it was shown`, base });
      t.ok(/Typed while it was shown/.test(r.text) && /Handout shown/.test(r.text), 'both are kept: what was typed and the line', r.text);
    } finally { await away(t); t.handle('notes.set', { text: was }); }
  });

  // P5 (open point): a spread deleted comes back with Undo, in its place
  area.quick('a spread deleted comes back with Undo', async (t) => {
    await away(t);
    t.handle('handout.show', { path: A });
    await t.until(async () => (await onTv(t)).length === 1, 4000, 'one on the table');
    t.ok(t.handle('handout.spread.save', { name: 'Undo spread test' }).ok, 'a spread saved');
    const sp = (t.store.cur.meta.handoutSpreads || []).find((x) => x.name === 'Undo spread test');
    const r = t.handle('handout.spread.remove', { id: sp.id });
    t.ok(r.ok && r.undo, 'deleted, with an Undo', r);
    t.ok(!(t.store.cur.meta.handoutSpreads || []).some((x) => x.id === sp.id), 'gone');
    t.handle(r.undo.type, r.undo.payload);
    t.ok((t.store.cur.meta.handoutSpreads || []).some((x) => x.id === sp.id && x.name === 'Undo spread test'), 'back');
    t.handle('handout.spread.remove', { id: sp.id });
    await away(t);
  });
};
