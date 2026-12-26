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
  const settled = async (t, n) => t.until(async () => { const x = await onTv(t); return x.length === n && x.every((i) => i.w > 20 && !i.burning && i.seen) && x; }, 20000, `${n} handout${n === 1 ? '' : 's'} lying on the TV`);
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

  // YK6: a click alone and Clear sweep the table; Undo lays it back as it lay
  area.quick('a click alone and Clear the table can be undone: the handouts come back in their places', async (t) => {
    forget(t); await away(t);
    t.handle('handout.show', { path: A });
    t.handle('handout.show', { path: B, add: true });
    t.handle('handout.layout', { path: B, patch: { x: 0.2, y: 0.3 } });
    const was = JSON.stringify(lay(t, B));
    const r = t.handle('handout.show', { path: A }); // (A again: on the table already, it goes away)
    t.ok(r.ok && !r.undo, 'putting one away is not a sweep', r);
    const r2 = t.handle('handout.show', { path: A }); // (A alone: B is swept away)
    t.ok(r2.ok && r2.undo && r2.undo.type === 'handout.restore', 'shown alone, with an Undo', r2);
    t.eq(t.state.handouts.map((x) => x.name), [path.parse(A).name], 'alone on the table');
    t.ok(t.handle(r2.undo.type, r2.undo.payload).ok, 'Undo');
    t.eq(t.state.handouts.map((x) => x.name), ['Old map'], 'the table as it lay before');
    t.eq(JSON.stringify(lay(t, B)), was, 'in its place');
    const c = t.handle('handout.hide', {});
    t.ok(c.ok && c.undo, 'cleared, with an Undo', c);
    t.eq(t.state.handouts.length, 0, 'nothing on the table');
    t.handle(c.undo.type, c.undo.payload);
    t.eq(t.state.handouts.map((x) => x.name), ['Old map'], 'back after Clear');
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
    t.ok(await t.t(`(() => { const f = document.querySelector('.tv-handout .ho-one'); return !!f && f.classList.contains('glide') && parseFloat(getComputedStyle(f).transitionDuration) > 0.2; })()`), 'YK29: turned with a button, it glides on the TV');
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
    // (audit YK15) saved again under the same name: it says replaced, and Undo brings the old one back
    t.handle('handout.hide', { path: B });
    const again = t.handle('handout.spread.save', { name: 'the evidence' });
    t.ok(again.replaced && /replaced/.test(again.label) && again.undo, 'a name in use: replaced, with Undo', again);
    t.eq((t.store.cur.meta.handoutSpreads || []).map((x) => x.items.length), [1], 'one spread, the new one');
    t.handle(again.undo.type, again.undo.payload);
    t.eq((t.store.cur.meta.handoutSpreads || []).map((x) => [x.name, x.items.length]), [['The evidence', 2]], 'Undo: the old one back');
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
    t.handle('handout.bag', { path: A, to: 'all' });
    t.eq(bag(t)[0].to, 'all', 'the party has it again');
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

  // 09-3 (Glinn, 25 Dec 2026): it went to the whole party
  area.quick('a handout for a player who has left the party goes to nobody, and the GM is told', async (t) => {
    forget(t); await away(t);
    t.store.cur.meta.partyBag = [];
    t.handle('party.set', { names: ['Mira', 'Thorin'] });
    try {
      t.handle('handout.bag', { path: B, to: 'Thorin' });
      t.handle('party.set', { names: ['Thorin'] });
      const r = t.handle('handout.bag', { path: A, to: 'Mira' });
      t.eq([r.ok, r.error, bag(t).length], [false, 'Mira is no longer in the party', 1], 'nobody has it, and the word for the GM');
      t.eq(t.handle('handout.share', { path: B, to: ['Mira'] }).ok, false, 'the command of an old slot too');
      t.eq(bag(t).map((x) => x.to), [['Thorin']], 'what Thorin has stays his');
      t.handle('handout.bag', { path: B, to: ['Mira', 'Thorin'] });
      t.eq(bag(t).map((x) => x.to), [['Thorin']], 'for two, one of them gone: the other has it');
      t.ok(t.handle('handout.bag', { path: A }).ok && bag(t)[0].to === 'all', 'for the party as before');
    } finally { t.store.cur.meta.partyBag = []; t.handle('party.set', { names: [] }); }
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

  // YK25: Handouts on the rail beside Conversation and on Shift + O; the Session log on Shift + J
  area.quick('Handouts is one click (the rail) or one key (Shift + O) away; the Session log is Shift + J', async (t) => {
    const open = (id) => t.g(`!!document.querySelector('.fp[data-id="${id}"]:not(.hidden)')`);
    const shut = async (id) => { if (await open(id)) await t.g(`Play.TB.togglePanel('${id}')`); await t.until(async () => !(await open(id)), 3000, `${id} closed`); };
    await shut('handouts'); await shut('notes');
    t.eq(await t.count('.g-play .rail-btn[data-id="handouts"]'), 1, 'Handouts on the rail, in Play');
    t.ok(await t.g(`(() => { const b = document.querySelector('.g-play .rail-btn[data-id="handouts"]'); return b.previousElementSibling && b.previousElementSibling.dataset.id === 'talk'; })()`), 'right below Conversation');
    await t.g(`document.querySelector('.rail-btn[data-id="handouts"]').click()`);
    await t.until(() => open('handouts'), 3000, 'one click opens Handouts');
    await t.until(() => t.g(`document.querySelector('.rail-btn[data-id="handouts"]').classList.contains('is-open')`), 2000, 'its rail button lit while open');
    await t.g(`document.querySelector('.rail-btn[data-id="handouts"]').click()`);
    await t.until(async () => !(await open('handouts')), 3000, 'a second click closes it');
    t.gm().webContents.focus(); await t.g(`document.activeElement && document.activeElement.blur()`);
    const talk0 = await open('talk');
    await t.key('O', ['shift']);
    await t.until(() => open('handouts'), 3000, 'Shift + O opens Handouts');
    t.eq(await open('talk'), talk0, 'and leaves Conversation as it was');
    await shut('handouts');
    await t.g(`document.activeElement && document.activeElement.blur()`);
    await t.key('J', ['shift']);
    await t.until(() => open('notes'), 3000, 'Shift + J opens the Session log');
    await shut('notes');
  });

  // ---------- deep ----------
  const P = '.fp[data-id="handouts"]';
  const panel = async (t) => { await t.g(`Play.TB.openPanel('handouts')`); await t.until(async () => (await t.panels()).some((p) => p.id === 'handouts'), 3000, 'the Handouts panel'); };

  area.deep('on the small TV the turn buttons turn in quarter steps, Ctrl + wheel sizes, Shift + wheel turns, the plain wheel leaves it alone', async (t) => {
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
    // YK19: the plain wheel over a handout only scrolls the window; Ctrl + wheel sizes it (one rule with Conversation)
    for (let i = 0; i < 3; i++) { gm.sendInputEvent({ type: 'mouseWheel', x: Math.round(it.cx), y: Math.round(it.cy), deltaX: 0, deltaY: 100 }); await t.sleep(30); }
    await t.sleep(400);
    t.eq(lay(t, A).size, 0.3, 'the plain wheel over the handout leaves it alone');
    for (let i = 0; i < 5; i++) { gm.sendInputEvent({ type: 'mouseWheel', x: Math.round(it.cx), y: Math.round(it.cy), deltaX: 0, deltaY: 100, modifiers: ['control'] }); await t.sleep(30); }
    await t.until(() => lay(t, A).size > 0.38, 3000, 'Ctrl + wheel to make it bigger', lay(t, A));
    for (let i = 0; i < 2; i++) { gm.sendInputEvent({ type: 'mouseWheel', x: Math.round(it.cx), y: Math.round(it.cy), deltaX: 0, deltaY: 100, modifiers: ['shift'] }); await t.sleep(30); }
    await t.until(() => lay(t, A).rot !== 90, 3000, 'Shift + wheel to turn it', lay(t, A));
    // Shift + wheel turns the picked handout also with the pointer beside it
    await t.sleep(400);
    const before = lay(t, A).rot;
    const st = await t.rect(`${HT} .hot-stage`);
    const off = { x: Math.round(st.x + 12), y: Math.round(st.y + 12) };
    gm.sendInputEvent({ type: 'mouseMove', x: off.x, y: off.y });
    for (let i = 0; i < 3; i++) { gm.sendInputEvent({ type: 'mouseWheel', x: off.x, y: off.y, deltaX: 0, deltaY: -100, modifiers: ['shift'] }); await t.sleep(30); }
    await t.until(() => Math.abs((((lay(t, A).rot - before) % 360) + 540) % 360 - 180) === 15, 3000, 'Shift + wheel beside it to turn it three steps of 5 degrees', [before, lay(t, A)]);
    const size = lay(t, A).size;
    for (let i = 0; i < 2; i++) { gm.sendInputEvent({ type: 'mouseWheel', x: off.x, y: off.y, deltaX: 0, deltaY: -100 }); await t.sleep(30); }
    await t.sleep(400);
    t.eq(lay(t, A).size, size, 'beside the handout the plain wheel leaves it alone');
    await away(t); await closeTable(t);
  });

  area.deep('the shelf: a click adds a handout to what lies there, its small button shows only that one; a handout shown for the first time keeps the place it was tossed to', async (t) => {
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
    await t.until(() => t.state.handouts.length === 2 && t.state.handouts[1].path === B, 3000, 'a click adds the second (22 Dec 2026)');
    const apart = () => { const a = lay(t, A); const b = lay(t, B); return Math.hypot((a.x - b.x) * 16 / 9, a.y - b.y); };
    t.ok(apart() > 0.4, 'beside the first, not on top of it', [lay(t, A), lay(t, B)]);
    await t.until(() => t.rect(`${P} .ho-row .talk-pick.on .ho-only`), 3000, 'the small button on each');
    await t.g(`[...document.querySelectorAll('${P} .ho-row .talk-pick')].find((e) => e.dataset.path === ${JSON.stringify(B)}).querySelector('.ho-only').click()`);
    await t.until(() => t.state.handouts.length === 1 && t.state.handouts[0].path === B, 3000, 'only this one: the first is put away');
    const back = [...await t.g(`[...document.querySelectorAll('.toast')].map((x) => x.textContent)`)];
    t.ok(back.some((x) => /alone on the table/.test(x) && /Undo/.test(x)), 'it says so, with Undo', back);
    t.eq(await t.count(`${P} .ho-row .talk-pick.on .ho-only`), 0, 'alone it needs no such button');
    await t.clickText(`${P} .ho-row .talk-pick .talk-name`, path.parse(A).name);
    await t.until(() => t.state.handouts.length === 2, 3000, 'a click brings the first back');
    // one that remembers a place on top of another of its size moves aside; a small note on a big one stays
    await t.clickText(`${P} .ho-row .talk-pick .talk-name`, path.parse(A).name);
    await t.until(() => t.state.handouts.length === 1, 3000, 'a second click puts it away');
    t.handle('handout.layout', { path: A, patch: { x: lay(t, B).x, y: lay(t, B).y, size: lay(t, B).size } });
    t.handle('handout.show', { path: A, add: true }); t.ok(apart() > 0.4, 'it would have covered the other: it moves aside', apart());
    t.handle('handout.hide', { path: A }); t.handle('handout.layout', { path: A, patch: { x: lay(t, B).x, y: lay(t, B).y, size: 0.2 } });
    t.handle('handout.show', { path: A, add: true }); t.ok(apart() < 0.01, 'a small one laid on a big one stays there', apart());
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
    t.ok(await t.findText(`${P} .ho-all .btn`, 'Add from PC'), 'Add from PC is there');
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

  // ---------- a text as a handout (6 Dec 2026, Glinn: a .md file as a handout, in three looks; 7 Dec 2026: a fourth, nomad) ----------
  // The file's name carries a word of its own (Zq7): it must show nowhere on the TV and reach no phone.
  const NAME = 'Zq7 vault secret';
  const SAMPLE = ['# Data Shard 7-Delta', '', '## Courier manifest', '', 'Pulled from the **courier\'s** deck at *03:12*. The seal was `broken`.', '',
    '- Three crates of medical nanites', '- One sealed case, no code on it', '  - its lock warm to the touch', '', '> Do not open before the drop. Whoever reads this is already late.', '',
    '| Cargo | Qty | Value |', '|---|--:|--:|', '| Nanites | 3 | 9,000 eb |', '| Sealed case | 1 | ??? |', '', '---', '',
    'Raw HTML stays text: <script>window.mdRan = 1</script> <img src="x" onerror="window.mdRan = 2"> and a [link](javascript:window.mdRan=3).', ''].join('\n');
  // a long one: the same and many more lines, so it turns pages in every look
  const LONG = `${SAMPLE}\n${Array.from({ length: 30 }, (_, i) => `## Log entry ${i + 1}\n\nThe drone circled the tower twice before it landed on the roof; nobody in the street looked up, and the rain went on as before. Entry ${i + 1} ends here.\n`).join('\n')}`;
  const texts = new Map(); // which → its path in the library
  const textOf = async (t, which, body) => {
    if (texts.has(which) && fs.existsSync(texts.get(which))) return texts.get(which);
    const src = path.join(t.dir, `${NAME} ${which}.md`);
    fs.writeFileSync(src, body);
    const r = await t.g(`window.ts.library('import', ${JSON.stringify({ files: [src], cat: 'handouts' })})`);
    const it = r && r.ok && (r.items || []).find((x) => x.kind === 'text');
    t.ok(it, `the text (${which}) is in the library`, r);
    texts.set(which, it.path);
    return it.path;
  };
  const tvText = (t) => t.tvDebug().then((d) => ((d.over || {}).handout || {}).texts || []);
  const shownText = async (t, n = 1) => { let last = null; try { return await t.until(async () => { const x = await tvText(t); last = x; return x.length === n && x.every((i) => i.shown && i.w0 > 0 && i.pages >= 1) && x; }, 6000, `${n} text${n === 1 ? '' : 's'} on the TV`); } catch (e) { throw new Error(`${e.message} ${JSON.stringify(last)} ${JSON.stringify(((await t.tvDebug()).over || {}).handout)}`); } };
  const lookOn = (t, which) => { const e = Object.entries(t.settings.handoutLook || {}).find(([k]) => k.includes(`${NAME} ${which}`)); return e ? e[1] : undefined; };

  area.quick('a .md file is a handout: it goes into Handouts only, too long a text is refused, and the TV shows it as a hologram titled by its first heading', async (t) => {
    forget(t); await away(t);
    const P = await textOf(t, 'sample', SAMPLE);
    t.ok(t.lib('handouts').some((x) => x.path === P && x.kind === 'text'), 'it is listed under Handouts as a text');
    const other = path.join(t.dir, `${NAME} map.md`); fs.writeFileSync(other, '# Not a map');
    const asMap = await t.g(`window.ts.library('import', ${JSON.stringify({ files: [other], cat: 'maps' })})`);
    t.ok(!asMap.ok && !t.lib('maps').some((x) => /\.md$/i.test(x.path)), 'as a map it is not taken', asMap);
    const big = path.join(t.dir, `${NAME} big.md`); fs.writeFileSync(big, `# Big\n\n${'word '.repeat(45000)}`);
    const tooBig = await t.g(`window.ts.library('import', ${JSON.stringify({ files: [big], cat: 'handouts' })})`);
    t.ok(!tooBig.ok && /200 KB/.test(tooBig.error || ''), 'over 200 KB it is refused, saying why', tooBig);
    t.handle('handout.show', { path: P });
    const [x] = await shownText(t);
    t.eq([x.look, x.title], ['holo', 'Data Shard 7-Delta'], 'the hologram, titled by the first heading');
    const g = (await t.g('Play.state().handouts'))[0];
    t.eq([g.kind, g.look, g.text && g.text.title], ['text', 'holo', 'Data Shard 7-Delta'], 'what the GM screen knows of it');
    const tv = await t.t(`(() => { const d = document.querySelector('.tv-handout .mdh-holo .mdh-doc'); return d && { h1: d.querySelector('h1').textContent, li: d.querySelectorAll('li').length, quote: !!d.querySelector('blockquote'), cells: d.querySelectorAll('td').length, right: d.querySelectorAll('td.right').length }; })()`);
    t.eq(tv, { h1: 'Data Shard 7-Delta', li: 3, quote: true, cells: 6, right: 4 }, 'heading, list, quote and table on the TV');
    await away(t);
  });

  // (22 Dec 2026, Glinn: "handouts for CPR with the .mds sometimes don't fit the datapads") the text finds its own size, and
  // the GM can set one; what a note keeps for its writer (its properties, hidden comments, link marks) reaches no player
  area.quick('a text finds the size that fits its datapad, A− and A+ set another, and a note\'s own header stays with the GM', async (t) => {
    forget(t); await away(t);
    const lines = (n) => Array.from({ length: n }, (_, i) => `Line ${i + 1}: the drone circled the tower twice before it landed on the roof.`).join('\n\n');
    const S = await textOf(t, 'size short', '# Hi\n\nMeet me at the docks.');
    const M = await textOf(t, 'size middle', `---\ntype: npc\ntags: [secret-tag]\n---\n# Hi\n\nMeet [[Doctor Sallow|the Doctor]] in [[Old Town]]. %%he lies%%\n\n${lines(9)}`);
    const W = await textOf(t, 'size wide', `\`\`\`\n${'='.repeat(62)}\nKANAL 7\n\`\`\`\n\n| ${Array.from({ length: 7 }, (_, i) => `Heading${i}`).join(' | ')} |\n|${'---|'.repeat(7)}\n| ${Array.from({ length: 7 }, (_, i) => `Containernumber${i}`).join(' | ')} |\n\n> ${'A long quote that goes on. '.repeat(160)}`);
    // what lies outside its page (in the page's px), on the TV
    const cut = () => t.t(`(() => { const v = document.querySelector('.tv-handout .mdh-view'); const up = []; for (let e = v; e && e !== document.body; e = e.parentElement) { up.push([e, e.style.cssText]); e.style.transition = 'none'; e.style.transform = 'none'; e.style.rotate = 'none'; } const d = v.querySelector('.mdh-doc'); const vr = v.getBoundingClientRect(); const k = vr.width / v.clientWidth; const z = new DOMMatrix(getComputedStyle(d).transform).a; const step = v.clientWidth + parseFloat(getComputedStyle(d).columnGap) * z; let n = 0; const w = document.createTreeWalker(d, NodeFilter.SHOW_TEXT); let x; while ((x = w.nextNode())) { if (!x.data.trim()) continue; const r = document.createRange(); r.selectNodeContents(x); for (const q of r.getClientRects()) { if (q.width < 0.5) continue; const l = (q.left - vr.left) / k; const p = Math.floor((l + 1) / step); if ((q.right - vr.left) / k - p * step > v.clientWidth + 3 || (q.bottom - vr.top) / k > v.clientHeight + 4) n++; } } for (const [e, c] of up) e.style.cssText = c; return n; })()`); // (a sheet lies turned, the hologram stands tilted: measured upright)
    const seen = {};
    for (const [name, P] of [['short', S], ['middle', M], ['wide', W]]) for (const L of ['holo', 'up', 'wide', 'nomad']) {
      t.handle('handout.look', { path: P, look: L }); t.handle('handout.show', { path: P });
      const x = await t.until(async () => { const q = (await tvText(t)).find((i) => i.shown && i.look === L); return q; }, 5000, `${name} as ${L}`);
      await t.sleep(420); // (it fades in)
      seen[`${name} ${L}`] = [x.pages, x.z];
      t.eq(await cut(), 0, `${name}, ${L}: nothing runs out of its page`);
      if (name === 'middle' && L === 'up') {
        const words = await t.t(`document.querySelector('.tv-handout .mdh-doc').textContent`);
        t.ok(/Meet the Doctor in Old Town\./.test(words) && !/secret-tag|npc|he lies|\[\[/.test(words), 'its links read as words; its properties and hidden comment are not there', words.slice(0, 120));
      }
      await away(t);
    }
    t.ok(['up', 'wide', 'nomad'].every((L) => seen[`short ${L}`][1] > 1 && seen[`short ${L}`][0] === 1), 'a short text is bigger', seen);
    t.ok(seen['middle up'][0] === 1 && seen['middle up'][1] < 1 && seen['middle up'][1] >= 0.7, 'one a little too long gets smaller and stays on one page', seen);
    // the GM's own size, from the row under the small TV
    t.handle('handout.look', { path: M, look: 'up' }); t.handle('handout.show', { path: M });
    await shownText(t); await table(t);
    const z = () => t.g(`document.querySelector('${HT} .ho-size .ho-z')?.textContent`);
    await t.until(async () => (await z()) === 'Auto', 4000, 'the size is Auto');
    await t.g(`document.querySelector('${HT} .ho-size [data-z="1"]').click()`);
    const kept = () => (Object.entries(t.settings.handoutZoom || {}).find(([k]) => k.includes('size middle')) || [])[1];
    await t.until(() => kept() > 0, 3000, 'A+ sets a size, kept for this handout');
    const big = kept();
    await t.until(async () => (await z()) === `${Math.round(big * 100)}%`, 3000, 'the row says it');
    await t.until(async () => { const [x] = await tvText(t); return x && x.zoom === big && Math.abs(x.z - big) < 0.001; }, 3000, 'the TV shows it');
    t.eq(await t.g(`document.querySelector('${HT} .hot-item .mdh-doc').style.transform.includes('scale(${big})')`), true, 'and the small TV the same');
    await t.g(`document.querySelector('${HT} .ho-size .ho-z').click()`);
    await t.until(async () => !kept() && (await z()) === 'Auto', 3000, 'a click on the number: by itself again');
    t.eq(t.handle('handout.textSize', { path: A, size: 1 }).ok, false, 'a picture has no text size');
    for (const P of [S, M, W]) t.handle('handout.look', { path: P, look: 'holo' });
    await away(t); await closeTable(t);
  });

  area.quick('HTML in a text is shown as text, never run: no script, no picture, no link', async (t) => {
    forget(t); await away(t);
    const P = await textOf(t, 'sample', SAMPLE);
    await t.t('delete window.mdRan'); await t.g('delete window.mdRan');
    t.handle('handout.show', { path: P });
    await shownText(t);
    await t.sleep(300);
    const probe = `(() => { const ds = [...document.querySelectorAll('.mdh-doc')]; return { docs: ds.length, bad: ds.reduce((n, d) => n + d.querySelectorAll('script, img, a, iframe, [onerror]').length, 0), ran: window.mdRan === undefined ? null : window.mdRan, shows: ds.some((d) => d.textContent.includes('<script>window.mdRan = 1</script>') && d.textContent.includes('onerror=')) }; })()`;
    t.eq(await t.t(probe), { docs: 1, bad: 0, ran: null, shows: true }, 'on the TV: the markup as words, nothing of it run');
    await table(t);
    await t.until(() => t.rect(`${HT} .hot-item .mdh-doc`), 4000, 'the text on the small TV');
    const gm = await t.g(probe);
    t.ok(gm.docs >= 1 && gm.bad === 0 && gm.ran === null && gm.shows, 'on the GM\'s small TV the same', gm);
    t.ok(!/javascript:/.test(JSON.stringify((await t.g('Play.state().handouts'))[0].text)), 'the link kept only its words');
    await away(t); await closeTable(t);
  });

  // (Glinn 25 Dec 2026: a comment whose end was forgotten, and a property block with a blank line on top, went to the players)
  area.quick('a note\'s open comment hides the rest of it; "100 %%" is text; a property block with a blank line on top stays with the GM, a letter between two rules does not', async (t) => {
    const Md = require('../../mdtext'); const text = (s) => Md.render(s).html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    t.eq(text('The mayor is kind. %% he lies\n\nThe key is in the well.'), 'The mayor is kind.', 'from an open %% to the end nothing shows');
    t.eq([text('Rent is up 100 %% now.\n\nPay %%or run%% soon.'), text('Up 100%%'), text('Room 12 %%a trap%% is dark. DC 15 %%he forgot')], ['Rent is up 100 %% now. Pay soon.', 'Up 100%%', 'Room 12 is dark. DC 15'], 'after a number it is text, but not where a comment begins');
    t.eq(text('```\n%% code\n```\n\nThe end.'), '%% code The end.', 'in a code block it is text');
    t.eq([text('---\n\ntype: npc\ntags:\n  - spy\n---\nHello.'), text('---\ntype: npc\n---\nHello.')], ['Hello.', 'Hello.'], 'the properties, with and without the blank line');
    t.eq([text('---\n\nDear Anna:\n\nCome at 12:30.\n\n---\n\nBob'), text('---\n\nTo buy:\n- rope\n---\nBob')], ['Dear Anna: Come at 12:30. Bob', 'To buy: rope Bob'], 'a letter or a list between two rules stays');
  });

  area.quick('the file\'s name reaches neither the TV nor the phones; the phones get the text and its look, no address', async (t) => {
    forget(t); await away(t);
    const P = await textOf(t, 'sample', SAMPLE);
    const WORD = 'Zq7';
    await t.t(`window.__leak = []; window.ts.onTableState((s) => window.__leak.push(JSON.stringify(s))); window.ts.onEvent((e) => window.__leak.push(JSON.stringify(e))); 1`);
    t.handle('handout.show', { path: P });
    await shownText(t);
    t.handle('handout.layout', { path: P, patch: { x: 0.4, y: 0.45 }, live: true });
    t.handle('handout.layout', { path: P, patch: { x: 0.5, y: 0.5 } });
    t.handle('handout.look', { path: P, look: 'wide' });
    await t.until(async () => (await tvText(t))[0].look === 'wide', 4000, 'the wide pad on the TV');
    const got = await t.t(`({ n: window.__leak.length, hit: window.__leak.filter((s) => s.includes(${JSON.stringify(WORD)}) || /\\.md\\b/.test(s)).map((s) => { const i = Math.max(s.indexOf(${JSON.stringify(WORD)}), s.search(/\\.md\\b/)); return s.slice(Math.max(0, i - 150), i + 60); }), page: document.documentElement.outerHTML.includes(${JSON.stringify(WORD)}), deb: JSON.stringify(window.__table.debug()).includes(${JSON.stringify(WORD)}) })`);
    t.ok(got.n >= 2, 'the TV heard what changed', got.n);
    t.eq([got.hit, got.page, got.deb], [[], false, false], 'no file name in what the TV got, in its page, in what it knows');
    // the phones: in the Party bag it goes to them as text
    const ph = await t.phonesOn();
    const C = await ph.pair(t.settings.remote.playerKey, 'st-md', 'Phone MD');
    const s = ph.stream(C.token);
    try {
      t.handle('handout.bag', { path: P });
      const hs = await t.until(() => s.last && (s.last.handouts || []).some((h) => h.text) && s.last.handouts, 5000, 'the text in the bag on the phone');
      const h = hs.find((x) => x.text);
      t.eq([Object.keys(h).sort(), h.look, h.text, h.url], [['id', 'look', 'mine', 'rev', 'text'], 'wide', { title: 'Data Shard 7-Delta' }, undefined], 'the phone hears of the text: its title and look, not its words');
      const w = await ph.get(`${h.id}?t=${encodeURIComponent(C.token)}`); // (Glinn 25 Dec 2026: the words when it asks)
      t.ok(w.status === 200 && w.rev === h.rev && /Courier manifest/.test(w.html), 'its words when it asks', w);
      const all = JSON.stringify(s.last) + JSON.stringify(w);
      t.ok(!all.includes(WORD) && !/\.md\b/.test(all) && !/<script/i.test(w.html), 'no file name in all a phone gets, no markup that runs', all.slice(0, 200));
    } finally { s.close(); t.handle('handout.unbag', { path: P }); t.handle('handout.look', { path: P, look: 'holo' }); }
    await away(t);
  });

  area.quick('a text\'s look is kept for it: put away and shown again it comes in the same look; Hologram is the default', async (t) => {
    forget(t); await away(t);
    const P = await textOf(t, 'sample', SAMPLE);
    t.handle('handout.look', { path: P, look: 'holo' });
    t.handle('handout.show', { path: P });
    t.eq((await shownText(t))[0].look, 'holo', 'at first: the hologram');
    for (const L of ['nomad', 'up', 'wide']) {
      t.ok(t.handle('handout.look', { path: P, look: L }).ok, `${L} picked`);
      const x = await t.until(async () => { const v = (await tvText(t))[0]; return v && v.look === L && v.shown && v; }, 4000, `the look ${L} on the TV`);
      const frame = await t.until(() => t.t(`(() => { const f = document.querySelector('.tv-handout .mdh-${L} .mdh-frame'); return !!f && f.complete && f.naturalWidth > 0 && !f.hidden; })()`), 3000, `its datapad frame (${L})`);
      t.ok(frame, `its datapad frame is drawn (${L})`);
      t.ok(L === 'wide' ? x.w0 > x.h0 : x.h0 > x.w0, `the ${L === 'wide' ? 'wide' : L === 'up' ? 'upright' : 'nomad'} pad stands so`, x);
    }
    t.eq(lookOn(t, 'sample'), 'wide', 'the look is kept with the handout');
    await away(t);
    t.handle('handout.show', { path: P });
    t.eq((await shownText(t))[0].look, 'wide', 'shown again: still the wide pad');
    t.eq(t.handle('handout.look', { path: P, look: 'nonsense' }).ok, false, 'no other looks');
    t.handle('handout.look', { path: P, look: 'holo' });
    t.eq(lookOn(t, 'sample'), undefined, 'back to the hologram, nothing kept');
    t.eq(t.handle('handout.look', { path: A, look: 'up' }).ok, false, 'a picture has no looks');
    await away(t);
  });

  area.quick('the Handouts window: four tiles for a text\'s look; a long text turns pages with the arrows and the arrow keys, the TV alike', async (t) => {
    forget(t); await away(t); await table(t);
    const P = await textOf(t, 'long', LONG);
    t.handle('handout.look', { path: P, look: 'up' });
    t.handle('handout.show', { path: P });
    t.handle('handout.layout', { path: P, patch: { x: 0.5, y: 0.5, rot: 0, size: 0.9 } });
    const [x] = await shownText(t);
    await t.until(() => t.rect(`${HT} .ho-textbar:not(.idle) .ho-pages`), 4000, 'the looks and the pages under the small TV');
    t.eq(await t.g(`[...document.querySelectorAll('${HT} .ho-look')].map((b) => [b.dataset.look, b.getAttribute('aria-label'), b.getAttribute('aria-pressed')])`),
      [['holo', 'Hologram', 'false'], ['up', 'Datapad upright', 'true'], ['wide', 'Datapad wide', 'false'], ['nomad', 'Datapad nomad', 'false']], 'the four tiles, the look on marked');
    const num = () => t.text(`${HT} .ho-pages .hot-num`);
    t.ok(x.pages >= 3, 'a long text has pages', x);
    t.eq(await num(), `1 / ${x.pages}`, 'the GM\'s small TV counts as many pages as the TV');
    await t.clickSel(`${HT} .ho-pg[data-by="1"]`);
    await t.until(async () => (await tvText(t))[0].page === 1, 3000, 'page 2 on the TV');
    t.eq([t.state.handouts[0].page, await num()], [1, `2 / ${x.pages}`], 'the next page');
    await t.g(`document.querySelector('${HT} .hot-stage').focus()`);
    await t.key('Right');
    await t.until(async () => (await tvText(t))[0].page === 2, 3000, 'page 3 on the TV (arrow key)');
    await t.key('Left'); await t.key('Left'); await t.key('Left');
    await t.until(async () => (await tvText(t))[0].page === 0, 3000, 'back to the first page, no further');
    t.eq(t.handle('handout.page', { path: P, page: 99, pages: x.pages }).page, x.pages - 1, 'not past the last page');
    await t.until(async () => (await tvText(t))[0].page === x.pages - 1, 3000, 'the last page on the TV');
    t.eq(await t.t(`document.querySelector('.tv-handout .mdh-bar .mdh-pg').textContent`), `${x.pages} / ${x.pages}`, 'the TV says which page');
    await t.clickSel(`${HT} .ho-look.wide`);
    await t.until(async () => (await tvText(t))[0].look === 'wide', 3000, 'a tile changes the look on the TV');
    await t.until(async () => { const v = (await tvText(t))[0]; const n = await num(); return n ? Number(n.split('/')[1]) === v.pages : v.pages === 1; }, 3000, 'the wide pad\'s pages counted alike');
    const shelfTop = () => t.g(`Math.round(document.querySelector('${HT} .ho-shelf').getBoundingClientRect().top)`);
    const sh0 = await shelfTop();
    t.handle('handout.show', { path: A });
    await t.until(() => t.g(`document.querySelector('${HT} .ho-textbar').classList.contains('idle')`), 3000, 'for a picture no tiles');
    t.eq(await shelfTop(), sh0, 'YK28: the shelf stays put from a text to a picture');
    t.handle('handout.look', { path: P, look: 'holo' });
    // (audit YK13) as a hologram too: page-high, in pages, not one tall narrow column
    t.handle('handout.show', { path: P });
    await t.until(async () => { const v = (await tvText(t))[0]; return v && v.look === 'holo' && v.pages >= 3 && v.h0 < 600; }, 3000, 'the hologram in pages of a readable height');
    await t.until(async () => { const v = (await tvText(t))[0]; const n = await num(); return n && Number(n.split('/')[1]) === v.pages; }, 3000, 'the hologram\'s pages counted on the GM\'s bar too');
    await away(t); await closeTable(t);
  });

  // the pictures for Glinn: the TV in each look, the GM's window with its tiles, a phone
  area.deep('pictures: a text on the TV in each look, the Handouts window, a phone', async (t) => {
    forget(t); await away(t);
    const P = await textOf(t, 'sample', SAMPLE);
    t.handle('handout.show', { path: P });
    for (const [L, name, size] of [['holo', 'handout-hologram', 0.8], ['up', 'handout-pad-upright', 0.95], ['nomad', 'handout-pad-nomad', 0.95], ['wide', 'handout-pad-wide', 0.9]]) {
      t.handle('handout.look', { path: P, look: L });
      t.handle('handout.layout', { path: P, patch: { x: 0.5, y: 0.5, rot: 0, size } });
      await t.until(async () => { const v = (await tvText(t))[0]; return v && v.look === L && v.shown; }, 4000, `the look ${L}`);
      await t.sleep(900);
      await t.shot(t.tv(), name);
    }
    await table(t);
    await t.until(() => t.rect(`${HT} .ho-textbar:not(.idle) .ho-look`), 4000, 'the tiles');
    await t.sleep(500);
    await t.shot(t.gm(), 'handout-gm');
    await closeTable(t);
    const { BrowserWindow } = require('electron');
    const ph = await t.phonesOn();
    const C = await ph.pair(t.settings.remote.playerKey, 'st-mdp', 'Phone pic');
    const w = new BrowserWindow({ show: false, width: 390, height: 780, webPreferences: { partition: 'phone-test-md' } });
    try {
      t.handle('handout.bag', { path: P });
      await w.loadURL(`http://127.0.0.1:${ph.port}/#t=${C.token}`);
      const js = (code) => w.webContents.executeJavaScript(code);
      await t.until(() => js(`!!document.querySelector('.pl-ho') && !document.querySelector('.pl-ho').hidden`), 8000, 'the Party bag button on the phone');
      await js(`document.querySelector('.pl-ho').click()`);
      // (audit YM28) the bag always opens as its list, with one thing in it too: a tap on the tile opens the text
      await t.until(() => js(`!!document.querySelector('.ho-list .ho-tile-text')`), 4000, 'the Party bag\'s list on the phone');
      await js(`document.querySelector('.ho-list .ho-tile-text').click()`);
      const v = await t.until(() => js(`(() => { const d = document.querySelector('.ho-textview .ho-doc'); return d && d.querySelector('h1') && { h1: d.querySelector('h1').textContent, look: d.className, bad: d.querySelectorAll('script, img, a').length, all: document.body.textContent }; })()`), 4000, 'the text on the phone');
      t.ok(v.h1 === 'Data Shard 7-Delta' && /look-wide/.test(v.look) && !v.bad && !v.all.includes('Zq7'), 'the phone shows the text, in the look\'s colours, without the file name', v.look);
      await t.sleep(400);
      const img = await w.webContents.capturePage();
      fs.writeFileSync(path.join(t.dir, 'handout-phone.png'), img.toPNG());
    } finally { t.handle('handout.unbag', { path: P }); t.handle('handout.look', { path: P, look: 'holo' }); w.destroy(); }
    await away(t);
  });
};
