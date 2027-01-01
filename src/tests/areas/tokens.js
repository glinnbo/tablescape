// Tokens on the map
'use strict';

module.exports = (area) => {
  area.title('Tokens');
  area.before(async (K) => { await K.openDemo(); await K.send(); });

  // a token of the check's own, on a free square
  const add = (t, cx = 4, cy = 4) => {
    const m = t.L(); const s = m.grid.size;
    const r = t.handle('layer.add', { mapId: m.id, path: t.pic('tokens', /Goblin/i), role: 'token', x: (cx + 0.5) * s, y: (cy + 0.5) * s, size: 1 });
    return r.selected;
  };
  const tok = (t, id) => t.L().layers.find((l) => l.id === id);
  // (Glinn, 17 Dec 2026: style A) a right-click opens the big list; its tiles; a part of the sheet folded out
  const bigList = async (t, id) => {
    await t.rightClickSel(`.sv-token[data-id="${id}"]`);
    await t.until(() => t.rect('#tok-grid'), 3000, 'the big list');
    return t.g(`[...document.querySelectorAll('#tok-grid .tg-t')].map((b) => b.textContent)`);
  };
  const tile = async (t, w) => { t.ok(await t.g(`(() => { const b = [...document.querySelectorAll('#tok-grid .tg-t')].find((x) => x.textContent.startsWith(${JSON.stringify(w)})); if (b) b.click(); return !!b; })()`), `the list has ${w}`); };
  const fold = async (t, k) => {
    if (!(await t.g(`!!document.querySelector('#token-sheet .ts-fold-${k}')`))) await t.clickSel(k === 'name' ? '#token-sheet .ts-namebtn' : `#token-sheet .ts-p-${k}`);
    return t.until(() => t.rect(`#token-sheet.on .ts-fold-${k}`), 3000, `the ${k} part folded out`);
  };
  // (audit TOKEN-17) a check that opened a map of its own leaves the GM on the map the TV shows: the next checks put
  // their tokens there (t.L()) and look for them on the GM screen
  const backToLive = async (t) => {
    const id = t.state.liveMapId; if (!id || t.state.editMapId === id) return;
    t.handle('edit.open', { id });
    await t.until(() => t.g(`Play.state() && Play.state().map && Play.state().map.id === ${JSON.stringify(id)}`), 8000, 'the GM back on the map on the TV');
  };

  area.quick('Plain tokens: pick a colour, each click places the next number; a copy counts on, the TV shows it, its picture is made again when it is gone', async (t) => {
    const fs = require('fs'); const n0 = t.L().layers.length;
    t.gm().webContents.focus();
    await t.g(`(() => { Play.ui.tok.group = 'plain'; Play.closePop(); Play.setTool('token'); Play.openPop('token'); })()`);
    await t.until(() => t.g(`document.querySelectorAll('.tok-pop .tok-pick[data-hex]').length`).then((n) => n === 8), 3000, 'eight colours');
    await t.clickSel('.tok-pop .tok-pick[data-hex="#c0392b"]');
    const s = t.L().grid.size; const at = async (cx, cy) => { const p = await t.scr((cx + 0.5) * s, (cy + 0.5) * s); await t.click(p.x, p.y); };
    const plains = () => t.L().layers.filter((l) => l.plain);
    await at(2, 2); await t.until(() => plains().length === 1, 3000, 'the first one');
    await at(2, 4); await t.until(() => plains().length === 2, 3000, 'the second one');
    t.eq(plains().map((l) => `${l.name} ${l.n}`), ['Red 1', 'Red 2'], 'named by colour, numbered');
    await t.until(() => t.g(`document.querySelector('.tok-ban .cap b').textContent`).then((x) => x === 'Red 3'), 3000, 'the banner says who comes next');
    const m = t.L().id; t.handle('layer.duplicate', { mapId: m, id: plains()[1].id, dx: s, dy: 0 });
    t.eq(plains().map((l) => l.n).sort(), [1, 2, 3], 'the copy counts on');
    const b = t.handle('layer.add', { mapId: m, plain: '#2471b8', role: 'token', x: 6.5 * s, y: 6.5 * s, size: 1, name: 'Guard' });
    const g = tok(t, b.selected); t.eq([g.name, g.n], ['Guard', 1], 'another colour counts for itself, with its name');
    t.ok(fs.existsSync(g.path) && /^Plain tokens\/2471b8-1\.png$/.test(g.rel), 'its picture is there', [g.path, g.rel]);
    await t.until(() => t.t(`(() => { const i = document.querySelector('.sv-token[data-id="${g.id}"] img'); return !!(i && i.complete && i.naturalWidth === 256); })()`), 5000, 'the TV shows its picture');
    const lib = require('../../library'); fs.unlinkSync(g.path); t.eq(lib.resolveRef({ rel: g.rel, path: 'C:/elsewhere/x.png' }), g.path, 'found by its name on any PC'); t.ok(fs.existsSync(g.path), 'and drawn again');
    t.handle('layer.remove', { mapId: m, id: plains()[0].id }); t.handle('layer.remove', { mapId: m, id: plains()[0].id });
    t.eq(plains().filter((l) => l.plain === '#c0392b').map((l) => l.n), [3], 'the last one left keeps the number on its picture');
    for (const l of plains()) t.handle('layer.remove', { mapId: m, id: l.id });
    t.eq(t.L().layers.length, n0, 'cleaned up');
  });

  area.quick('Ctrl V asks what the picture is to be: a token lands under the pointer, a handout only in the library; Esc drops it', async (t) => {
    const { nativeImage } = require('electron'); const fs = require('fs'); const S0 = 64;
    const pic = nativeImage.createFromBitmap(Buffer.alloc(S0 * S0 * 4, 200), { width: S0, height: S0 }); const none = nativeImage.createEmpty(); let img = pic;
    // (26 Dec 2026: the stand-in had functions the real clipboard has not, so this passed and Ctrl V did nothing) the app's own kind of entry, and only read(), which must be there
    const { clipboard, ClipboardItem } = require('electron'); t.eq(typeof clipboard.read, 'function', 'the real clipboard can be read this way'); let file = null;
    t.env.setClip({ read: async () => (file ? [new ClipboardItem({ 'text/uri-list': new Blob([require('url').pathToFileURL(file).href + '\r\n'], { type: 'text/uri-list' }) })] : img.isEmpty() ? [] : [new ClipboardItem({ 'image/png': new Blob([img.toPNG()], { type: 'image/png' }) })]) });
    try {
      t.gm().webContents.focus(); const n0 = t.L().layers.length; const s = t.L().grid.size;
      const p = await t.scr(5.5 * s, 5.5 * s); await t.mouse('mouseMove', p.x, p.y); await t.sleep(100);
      const ask = async () => { await t.key('V', ['control']); await t.until(() => t.rect('.paste-as'), 3000, 'the question'); };
      await ask(); t.eq(await t.g(`[...document.querySelectorAll('.paste-as .btn')].map((b) => b.textContent)`), ['Map', 'Handout', 'Token', 'Asset'], 'four choices');
      await t.key('Escape'); await t.until(async () => !(await t.g(`!!document.querySelector('.paste-as')`)), 3000, 'gone'); t.ok(t.L().layers.length === n0, 'nothing placed');
      await t.mouse('mouseMove', p.x + 2, p.y); await t.sleep(100); await ask(); await t.clickSel('.paste-as [data-as="token"]');
      await t.until(() => t.L().layers.length === n0 + 1, 5000, 'the token'); const l = t.L().layers[n0];
      t.ok(l.role === 'token' && /^Tokens\/.*Pasted .*\.png$/.test(l.rel) && fs.existsSync(l.path) && Math.hypot(l.x - 5.5 * s, l.y - 5.5 * s) < s, 'under the pointer, kept in the library', [l.role, l.rel, l.x, l.y]);
      await ask(); await t.clickSel('.paste-as [data-as="handout"]');
      await t.until(() => t.library.listLibrary().some((x) => /^Handouts\/.*Pasted /.test(x.rel)), 5000, 'the handout is in the library'); t.ok(!(t.state.handouts || []).length, 'not on the table');
      img = none; await t.key('V', ['control']); await t.sleep(400); t.ok(!(await t.g(`!!document.querySelector('.paste-as')`)), 'no picture, no question');
      file = l.path; await ask(); t.ok(/Pasted/.test(await t.g(`document.querySelector('.paste-pic').src`)), 'a picture file from the Explorer'); await t.key('Escape'); await t.until(async () => !(await t.g(`!!document.querySelector('.paste-as')`)), 3000, 'gone again');
      t.handle('layer.remove', { mapId: t.L().id, id: l.id }); fs.unlinkSync(l.path); for (const x of t.library.listLibrary().filter((q) => /^Handouts\/.*Pasted /.test(q.rel))) fs.unlinkSync(x.path); t.library.listDirty();
    } finally { t.env.setClip(null); }
  });

  area.quick('dragging a token moves it and snaps it to its square', async (t) => {
    const id = add(t);
    await t.until(() => t.rect(`.sv-token[data-id="${id}"]`), 3000, 'the token on the GM screen');
    t.gm().webContents.focus();
    await t.key('V');
    const r = await t.rect(`.sv-token[data-id="${id}"]`);
    const a = { ...tok(t, id) };
    await t.drag({ x: r.cx, y: r.cy }, { x: r.cx + 88, y: r.cy + 56 }, 8);
    const b = tok(t, id);
    const s = t.L().grid.size;
    t.ok(Math.hypot(b.x - a.x, b.y - a.y) > 0.5, 'the token moved', [a.x, a.y, b.x, b.y]);
    const centred = (v) => Math.abs((((v / s) % 1) + 1) % 1 - 0.5) < 0.01;
    t.ok(centred(b.x - (t.L().grid.ox || 0)) && centred(b.y - (t.L().grid.oy || 0)), 'the token sits in the middle of a square', [b.x / s, b.y / s]);
    // (Glinn) its sheet opens on a click only, not when it is dragged
    await t.sleep(300);
    t.ok(!(await t.g(`!!document.querySelector('#token-sheet.on')`)), 'a drag leaves the sheet shut');
    const r2 = await t.rect(`.sv-token[data-id="${id}"]`);
    await t.click(r2.cx, r2.cy);
    await t.until(() => t.g(`!!document.querySelector('#token-sheet.on')`), 3000, 'a click opens it');
    // (Glinn, 5 Dec 2026) and a drag with the sheet open shuts it; the next click opens it again
    const r3 = await t.rect(`.sv-token[data-id="${id}"]`);
    await t.drag({ x: r3.cx, y: r3.cy }, { x: r3.cx - 88, y: r3.cy - 56 }, 8);
    await t.sleep(400);
    t.ok(!(await t.g(`!!document.querySelector('#token-sheet.on')`)), 'a drag with the sheet open shuts it');
    const r4 = await t.rect(`.sv-token[data-id="${id}"]`);
    await t.click(r4.cx, r4.cy);
    await t.until(() => t.g(`!!document.querySelector('#token-sheet.on')`), 3000, 'the next click opens it again');
  });

  area.quick('Shared square: two to four tokens of one size on one square lie beside each other at half size, on both screens; the last one alone is full size again', async (t) => {
    const m = t.L(); const s = m.grid.size; const ids = [add(t, 7, 3), add(t, 7, 3), add(t, 7, 3)];
    const wide = (id) => `(() => { const e = document.querySelector('.sv-token[data-id="${id}"]'); return e && e.style.display !== 'none' ? [e.offsetWidth, Math.round(parseFloat(e.style.left)), Math.round(parseFloat(e.style.top))] : null; })()`;
    const both = async (list, k, what) => { for (const [w, js] of [['GM', (c) => t.g(c)], ['TV', (c) => t.t(c)]]) { const one = await js(wide(lone)); for (const id of list) await t.until(async () => { const r = await js(wide(id)); return !!r && Math.abs(r[0] - one[0] * k) <= 2; }, 3000, `${w}: ${what}`); } };
    const lone = add(t, 10, 3); await t.until(() => t.g(wide(lone)), 3000, 'the lone one'); await t.until(() => t.t(wide(lone)), 3000, 'the lone one on the TV');
    await both(ids, 0.5, 'three at half size');
    const spots = await Promise.all(ids.map((id) => t.g(wide(id)))); t.ok(new Set(spots.map((r) => r.slice(1).join())).size === 3, 'each in its own place', spots);
    t.ok(ids.every((id) => Math.abs(tok(t, id).x - 7.5 * s) < 0.01), 'where they stand is unchanged');
    t.handle('layer.update', { mapId: m.id, id: ids[2], hidden: true });
    await t.until(async () => { const r = await t.t(wide(ids[0])); return !!r && Math.abs(r[2] - (await t.t(wide(ids[1])))[2]) <= 1; }, 3000, 'the TV: the two it shows, side by side');
    t.handle('layer.update', { mapId: m.id, id: ids[2], hidden: false, size: 2 }); await both(ids.slice(0, 2), 0.5, 'a bigger one does not share');
    t.handle('layer.update', { mapId: m.id, id: ids[1], x: 8.5 * s }); await both(ids.slice(0, 2), 1, 'full size again');
    // (audit 25 Dec 2026) one that leaves goes where it is by now: a glide with a fixed end held it for its 180 ms (here: stopped just before its end)
    t.handle('layer.update', { mapId: m.id, id: ids[1], x: 7.5 * s }); await both(ids.slice(0, 2), 0.5, 'together again'); await t.sleep(400);
    await t.g(`(() => { const a0 = Element.prototype.animate; window.__anim0 = a0; window.__held = []; Element.prototype.animate = function (k, o) { const a = a0.call(this, k, o); if (o && o.id === 'sv-share') { a.pause(); a.currentTime = 179; window.__held.push(a); } return a; }; })()`);
    try {
      t.handle('layer.update', { mapId: m.id, id: ids[1], x: 9.5 * s }); await t.until(() => t.g('window.__held.length > 0'), 3000, 'the glide out of the square');
      t.handle('layer.update', { mapId: m.id, id: ids[1], x: 12.5 * s }); await t.sleep(600);
      const at = await t.g(`(() => { const e = document.querySelector('.sv-token[data-id="${ids[1]}"]'); return [parseFloat(e.style.left), parseFloat(getComputedStyle(e).left), e.offsetWidth]; })()`);
      t.ok(Math.abs(at[0] - at[1]) < at[2] * 0.2, 'it is drawn where it is, not where it was when the glide began', at);
    } finally { await t.g('(() => { Element.prototype.animate = window.__anim0; for (const a of window.__held) a.cancel(); })()'); }
    for (const id of [...ids, lone]) t.handle('layer.remove', { mapId: m.id, id });
  });

  area.quick('a click selects a token and shows its sheet; H, or the eye on its name line, hides it from the players only', async (t) => {
    const id = add(t, 6, 4);
    await t.until(() => t.rect(`.sv-token[data-id="${id}"]`), 3000, 'the token on the GM screen');
    t.gm().webContents.focus();
    await t.key('V');
    await t.clickSel(`.sv-token[data-id="${id}"]`);
    await t.until(() => t.g(`!!document.querySelector('#token-sheet.on')`), 3000, 'the token sheet');
    await t.sleep(250);
    t.ok((await t.g(`(() => { const a = [...document.querySelectorAll('#token-sheet .ts-bar')].flatMap((b) => b.getAnimations()); return a.filter((x) => x.playState === 'running').length; })()`)) > 0, 'a quarter of a second in, the lines are still sliding out (redraws no longer cut it short)');
    // (Glinn, 17 Dec 2026: style A) two rows: the name, and the parts (an NPC: light, conditions, size, turn)
    t.eq(await t.g(`[...document.querySelectorAll('#token-sheet .ts-bar')].map((b) => b.classList[1])`), ['ts-name', 'ts-parts'], 'two rows: the name, the parts');
    t.eq(await t.g(`[...document.querySelectorAll('#token-sheet .ts-part')].map((b) => b.classList[1])`), ['ts-p-light', 'ts-p-conds', 'ts-p-size', 'ts-p-turn'], 'an NPC\'s parts: light, conditions, size, turn');
    t.ok(!(await t.g(`document.getElementById('token-card').classList.contains('on')`)), 'no toolbar above the token');
    const v0 = (await t.tvDebug()).tokensVisible;
    await t.key('H');
    await t.until(() => tok(t, id).hidden === true, 3000, 'H to hide the token');
    await t.until(async () => (await t.tvDebug()).tokensVisible === v0 - 1, 3000, 'the token to leave the TV');
    t.ok(await t.rect(`.sv-token[data-id="${id}"]`), 'the GM still sees it');
    await t.key('H');
    await t.until(async () => (await t.tvDebug()).tokensVisible === v0, 3000, 'the token to come back on the TV');
    // (9 Dec 2026, Glinn) the eye on the name line does the same in one click, on every sheet
    t.ok(await t.g(`!!document.querySelector('#token-sheet .ts-name .ts-hide:not(.on)')`), 'an open eye on the name line');
    await t.clickSel('#token-sheet .ts-name .ts-hide');
    await t.until(() => tok(t, id).hidden === true, 3000, 'the eye to hide the token');
    await t.until(() => t.g(`!!document.querySelector('#token-sheet .ts-name .ts-hide.on')`), 3000, 'the eye shut and lit');
    await t.until(async () => (await t.tvDebug()).tokensVisible === v0 - 1, 3000, 'the token off the TV');
    await t.clickSel('#token-sheet .ts-name .ts-hide');
    await t.until(() => tok(t, id).hidden === false, 3000, 'the eye to show it again');
    await t.until(async () => (await t.tvDebug()).tokensVisible === v0, 3000, 'the token back on the TV');
  });

  area.quick('Delete removes the selected token; the Undo button on the message brings it back', async (t) => {
    const id = add(t, 8, 4);
    await t.until(() => t.rect(`.sv-token[data-id="${id}"]`), 3000, 'the token on the GM screen');
    t.gm().webContents.focus();
    await t.key('V');
    await t.clickSel(`.sv-token[data-id="${id}"]`);
    await t.key('Delete');
    await t.until(() => !tok(t, id), 3000, 'the token to go');
    await t.until(() => t.rect('.toast .toast-undo'), 3000, 'the message with Undo');
    await t.clickSel('.toast .toast-undo');
    await t.until(() => !!tok(t, id), 3000, 'the token to come back');
  });

  area.quick('YD24: removing a token that carries a light says the light stays; its button removes that too', async (t) => {
    const id = add(t, 8, 4);
    t.handle('fx.add', { mapId: t.L().id, kind: 'light', preset: 'torch', x: tok(t, id).x, y: tok(t, id).y, bright: 20, dim: 40, attachTo: id });
    const lit = () => t.L().fx.find((f) => f.kind === 'light' && f.attachTo === id);
    const fid = (await t.until(() => lit(), 3000, 'the token carries a light')).id;
    await t.until(() => t.rect(`.sv-token[data-id="${id}"]`), 3000, 'the token on the GM screen');
    t.gm().webContents.focus();
    await t.key('V');
    await t.clickSel(`.sv-token[data-id="${id}"]`);
    await t.key('Delete');
    await t.until(() => !tok(t, id), 3000, 'the token to go');
    const txt = await t.until(() => t.g(`(() => { const x = [...document.querySelectorAll('.toast')].find((e) => /stays/.test(e.textContent)); return x && x.textContent; })()`), 3000, 'the message naming the light');
    t.ok(/too/.test(txt), 'with a button to remove it too', txt);
    t.ok(t.L().fx.some((f) => f.id === fid), 'the light still stands');
    await t.g(`[...document.querySelectorAll('.toast .toast-undo')].find((b) => / too$/.test(b.textContent)).click()`);
    await t.until(() => !t.L().fx.some((f) => f.id === fid), 3000, 'the light gone too');
  });

  // (YD17, YD35, 14 Dec 2026) on the TV a token shown, hidden or taken off fades (its name tag and marks with it) instead of
  // blinking; a condition's mark fades in, and a mark that stays is not made again when another comes (no second fade)
  area.quick('YD17, YD35: on the TV a token fades in and out with its marks; a new condition fades in, one that stays is kept', async (t) => {
    const id = add(t, 9, 2);
    const q = `document.querySelector('.tv-layer.shown .sv-token[data-id="${id}"]')`;
    const qb = `document.querySelector('.tv-layer.shown .sv-token[data-id="${id}"]')`;
    // a frame by frame log on the TV: [the token's display, its tag box's, fades running] (null: the token gone)
    const rec = () => t.t(`(() => { const log = window.__ydLog = []; const f = () => { const e = ${q}; const b = ${qb}; log.push(e ? [e.style.display, b ? b.style.display : 'x', e.getAnimations().filter((a) => a.constructor === Animation && a.playState === 'running').length] : null); if (log.length < 240) requestAnimationFrame(f); }; requestAnimationFrame(f); return true; })()`);
    const log = () => t.t('window.__ydLog.slice()');
    const settle = () => t.until(async () => { const l = await log(); return l.length >= 60 && l; }, 4000, 'a second of frames on the TV');
    try {
      await t.until(() => t.t(`!!${q}`), 4000, 'the token on the TV');
      await t.sleep(400);
      t.handle('layer.update', { mapId: t.L().id, id, cond: ['Poisoned'] });
      const fade = await t.until(() => t.t(`(() => { const b = ${qb}; const o = b && b.querySelector('.sv-conds:not(.sv-conds-under) > .cd-ov'); return o && getComputedStyle(o).animationName; })()`), 3000, 'the mark on the TV');
      t.ok(/cd-in/.test(fade), 'a condition mark fades in', fade);
      await t.t(`${qb}.querySelector('.sv-conds:not(.sv-conds-under) > .cd-ov').dataset.kept = '1'`);
      t.handle('layer.update', { mapId: t.L().id, id, cond: ['Poisoned', 'Blinded'] });
      const two = await t.until(() => t.t(`(() => { const o = [...${qb}.querySelectorAll('.sv-conds:not(.sv-conds-under) > *')]; return o.length >= 2 && o.map((x) => x.dataset.kept || ''); })()`), 3000, 'two marks on the TV');
      t.eq(two.filter((x) => x === '1').length, 1, 'Poisoned\'s mark is the same element after Blinded comes (it does not fade again)', two);
      t.handle('layer.update', { mapId: t.L().id, id, cond: ['Blinded'] });
      t.eq(await t.until(() => t.t(`(() => { const o = [...${qb}.querySelectorAll('.sv-conds:not(.sv-conds-under) > *')]; return o.every((x) => !x.dataset.kept) && o.length; })()`), 3000, 'Poisoned\'s mark gone'), 1, 'one that goes is taken out, the other stays');
      // hidden: it fades out (still there for some frames, a fade running), then it and its tag box are gone
      await rec(); t.handle('layer.update', { mapId: t.L().id, id, hidden: true });
      let l = await settle(); await t.until(async () => { l = await log(); const z = l[l.length - 1]; return z && z[0] === 'none' && l; }, 3000, 'hidden on the TV');
      t.ok(l.some((x) => x && x[0] === '' && x[2] > 0), 'hiding fades it out (a fade runs while it is still shown)', l.slice(0, 30));
      t.eq(l[l.length - 1], ['none', 'none', 0], 'then it is gone, its name tag and marks too');
      await rec(); t.handle('layer.update', { mapId: t.L().id, id, hidden: false });
      l = await settle();
      t.ok(l.some((x) => x && x[0] === '' && x[2] > 0), 'showing it fades it in', l.slice(0, 30));
      t.eq(l[l.length - 1], ['', '', 0], 'then it stands, its tag box with it');
      await rec(); t.handle('layer.remove', { mapId: t.L().id, id });
      l = await settle();
      t.ok(l.some((x) => x && x[2] > 0) && l[l.length - 1] === null, 'taken off: it fades out, then it is gone', l.slice(0, 30));
    } finally {
      if (tok(t, id)) t.handle('layer.remove', { mapId: t.L().id, id });
    }
  });

  // (YD6, Glinn 14 Dec 2026: "Link them") under D&D the card's exhaustion level and a player token's Exhausted are one thing
  area.quick('YD6: the card\'s exhaustion level shows as Exhausted with its number on the hero\'s token; taken off the token, the level is 0', async (t) => {
    const party0 = [...((t.store.cur && t.store.cur.meta.party) || [])]; const rules0 = t.settings.rules;
    const ch0 = { ...((t.store.cur.meta.characters || {}).Mira || {}) };
    if (rules0 && !/^dnd/.test(rules0)) { await t.g('window.ts.settings({ rules: \'dnd2014\' })'); await t.sleep(400); }
    t.handle('party.set', { names: [...new Set([...party0, 'Mira'])] });
    t.handle('char.set', { name: 'Mira', patch: { token: t.pic('tokens', /Hero/i), exh: 0 } });
    const m = t.L(); const s = m.grid.size;
    const pc = t.handle('layer.add', { mapId: m.id, path: t.pic('tokens', /Hero/i), role: 'token', x: 2.5 * s, y: 6.5 * s, size: 1 }).selected;
    const npc = add(t, 3, 6);
    const lvl = () => (t.store.cur.meta.characters.Mira || {}).exh || 0;
    const cond = (id) => JSON.stringify(tok(t, id).cond || []);
    try {
      t.handle('char.set', { name: 'Mira', patch: { exh: 1 }, live: true });
      t.eq(cond(pc), '["Exhausted 1"]', 'level 1 on the card: Exhausted 1 on her token');
      t.handle('char.set', { name: 'Mira', patch: { exh: 2 }, live: true });
      t.eq(cond(pc), '["Exhausted 2"]', 'level 2: the number follows');
      const badge = await t.until(() => t.t(`(() => { const b = document.querySelector('.tv-layer.shown .sv-token[data-id="${pc}"]'); const v = b && b.querySelector('.sv-conds:not(.sv-conds-under) .cd-val text'); return v && v.textContent; })()`), 3000, 'the number on the TV');
      t.eq(badge, '2', 'the TV shows Exhausted with a 2 on it');
      t.handle('layer.update', { mapId: m.id, id: pc, cond: [] });
      t.eq(lvl(), 0, 'Exhausted taken off her token: the card\'s level is 0');
      t.handle('layer.update', { mapId: m.id, id: pc, cond: ['Poisoned', 'Exhausted'] });
      t.eq([cond(pc), lvl()], ['["Poisoned","Exhausted 1"]', 1], 'put on her token: level 1, and the token says so');
      t.handle('char.set', { name: 'Mira', patch: { exh: 0 }, live: true });
      t.eq(cond(pc), '["Poisoned"]', 'level 0: Exhausted goes, the rest stays');
      t.handle('layer.update', { mapId: m.id, id: npc, cond: ['Exhausted'] });
      t.eq([cond(npc), lvl()], ['["Exhausted"]', 0], 'an enemy\'s Exhausted stays a plain condition');
    } finally {
      t.handle('char.set', { name: 'Mira', patch: { exh: ch0.exh || 0, ...(ch0.token ? {} : { token: null }) } });
      for (const id of [pc, npc]) if (tok(t, id)) t.handle('layer.remove', { mapId: m.id, id });
      t.handle('party.set', { names: party0 });
      if (rules0 && !/^dnd/.test(rules0)) await t.g(`window.ts.settings({ rules: ${JSON.stringify(rules0)} })`);
    }
  });

  // D3 (open point): conditions are kept on the token, show as small animations on the TV, and the turn order shows and
  // changes the same list. Beta 3.68 (Glinn): the token sheet took the wheel's place: a right-click opens the sheet with
  // More open (hit points, armour class, the turn order, size, hide, rename … Lines …, Remove); conditions on their line
  // (D5, Glinn 17 Dec 2026) Shift-click picks several tokens: dragged together, one undo step; the arrows move them all
  area.quick('Shift-click picks two tokens: a drag moves both, one Undo takes both back; an arrow nudges both', async (t) => {
    const a = add(t, 3, 2); const b = add(t, 3, 7); // (b far below: the sheet that opens beside a never covers it)
    const s = t.L().grid.size; const at = (id) => [Math.round(tok(t, id).x / s - 0.5), Math.round(tok(t, id).y / s - 0.5)];
    try {
      await t.until(() => t.rect(`.sv-token[data-id="${b}"]`), 3000, 'both tokens on the GM screen');
      t.gm().webContents.focus();
      await t.key('V');
      const ra = await t.rect(`.sv-token[data-id="${a}"]`); const rb = await t.rect(`.sv-token[data-id="${b}"]`);
      await t.click(ra.cx, ra.cy); await t.key('Escape'); await t.click(ra.cx, ra.cy);
      await t.click(rb.cx, rb.cy, 'left', ['shift']);
      await t.until(() => t.g(`document.querySelectorAll('.sv-token.is-selected').length === 2`), 3000, 'both marked as picked');
      const cell = rb.w; // (one square on the screen)
      await t.drag({ x: rb.cx, y: rb.cy }, { x: rb.cx, y: rb.cy + 2 * cell });
      await t.until(() => at(a)[1] === 4 && at(b)[1] === 9, 3000, 'both two squares down');
      t.eq([at(a), at(b)], [[3, 4], [3, 9]], 'each on its own square');
      t.handle('history.undo', {});
      await t.until(() => at(a)[1] === 2 && at(b)[1] === 7, 3000, 'one Undo: both back');
      await t.key('Right');
      await t.until(() => at(a)[0] === 4 && at(b)[0] === 4, 3000, 'an arrow: both one square right');
    } finally {
      for (const id of [a, b]) if (tok(t, id)) t.handle('layer.remove', { mapId: t.L().id, id });
    }
  });

  // (1 Jan 2027, Glinn: a left drag is a selection) one card for all that is in the box
  area.quick('Select: a box picks tokens, doors and lights; one card hides, gives conditions, sizes, locks and puts out, each one undo step; Shift adds, Esc lets go', async (t) => {
    const was = t.state.editMapId; const own = await t.newMap('Box test');
    const M = () => t.store.map(own); const s = M().grid.size; const L = (id) => M().layers.find((l) => l.id === id);
    const steps = () => t.store.history(own).ul.length;
    const put = (cx, cy) => t.handle('layer.add', { mapId: own, path: t.pic('tokens', /Goblin/i), role: 'token', x: (cx + 0.5) * s, y: (cy + 0.5) * s, size: 1 }).selected;
    const a = put(5, 4); const b = put(7, 4); const c = put(5, 9);
    t.handle('wall.add', { mapId: own, segs: [[9 * s, 4 * s, 9 * s, 5 * s]], door: 1 }); const d = M().walls[0].id;
    t.handle('fx.add', { mapId: own, kind: 'light', preset: 'torch', x: 6 * s, y: 6 * s, bright: 10, dim: 20 }); const f = M().fx[0].id;
    const at = (x, y) => t.scr(x * s, y * s); const card = () => t.g(`(() => { const e = document.querySelector('#token-sheet.on .ts-bars'); return e ? e.textContent : null; })()`);
    const part = (k) => t.clickSel(`#token-sheet .ts-p-${k}`);
    const box = async (x0, y0, x1, y1, mod) => { await t.drag(await at(x0, y0), await at(x1, y1), 8, mod); await t.sleep(900); };
    try {
      await t.g(`Play.setTool('select'); Play.view().fit()`); await t.sleep(400); t.gm().webContents.focus();
      await t.until(() => t.rect(`.sv-door[data-id="${d}"]`), 4000, 'the door on the GM screen');
      const u0 = steps();
      await box(4.2, 3.2, 9.6, 7);
      t.eq(steps(), u0, 'picking changes nothing');
      t.ok(/2 tokens/.test(await card() || '') && /1 light/.test(await card()) && /1 door/.test(await card()), 'the card: tokens first, the rest on a line', await card());
      t.eq(await t.g(`[document.querySelectorAll('.sv-token.is-selected').length, document.querySelectorAll('.sv-door.picked').length, document.querySelectorAll('.sv-pick').length]`), [2, 1, 1], 'all marked on the map');
      await part('hide'); await t.until(() => L(a).hidden && L(b).hidden, 2000, 'both hidden'); t.eq(steps(), u0 + 1, 'one step');
      await t.sleep(200); await part('hide'); await t.until(() => !L(a).hidden && !L(b).hidden, 2000, 'both shown');
      // a condition one of them has: a click gives it to both, the next takes it from both
      const chip = 'Prone';
      await t.cmd('layer.update', { mapId: own, id: a, cond: [chip] }); const u1 = steps();
      await t.sleep(200); await part('conds'); await t.sleep(300);
      t.ok(await t.g(`!!document.querySelector('#token-sheet .cond-chip.some[data-v="${chip}"]')`), 'marked as had by some');
      await t.clickSel(`#token-sheet .cond-chip[data-v="${chip}"]`); await t.until(() => (L(b).cond || []).includes(chip), 2000, 'given to the other');
      t.eq([L(a).cond, steps()], [[chip], u1 + 1], 'once, in one step');
      await t.sleep(200); await t.clickSel(`#token-sheet .cond-chip[data-v="${chip}"]`); await t.until(() => !L(a).cond && !L(b).cond, 2000, 'taken from both');
      await part('size'); await t.sleep(300); await t.clickSel('#token-sheet .tsf-tile[data-v="2"]'); await t.until(() => L(a).size === 2 && L(b).size === 2, 2000, 'both larger');
      t.handle('history.undo', { mapId: own }); await t.until(() => L(a).size === 1 && L(b).size === 1, 2000, 'one Undo: both back');
      await t.sleep(200); await part('turn'); await t.until(() => { const I = t.state.init; return I && [a, b].every((id) => I.entries.some((e) => e.tokens.includes(id))); }, 2000, 'both in the turn order');
      // the door, the light
      await t.sleep(200); await t.clickSel('#token-sheet .ts-also [data-k="doors"]'); await t.sleep(200);
      await part('open'); await t.until(() => M().walls[0].open, 2000, 'opened'); await t.sleep(200);
      await part('lock'); await t.until(() => M().walls[0].locked && !M().walls[0].open, 2000, 'locked, and so shut'); await t.sleep(200);
      await part('open'); await t.sleep(300); t.ok(!M().walls[0].open, 'Open leaves a locked one shut');
      await t.key('Delete'); await t.sleep(200); t.ok(L(a) && L(b) && M().walls.length === 1, 'Delete takes no token while the card is about the door');
      await t.clickSel('#token-sheet .ts-also [data-k="lights"]'); await t.sleep(200);
      await part('out'); await t.until(() => M().fx[0].lit === false, 2000, 'put out'); await t.sleep(200);
      await part('lit'); await t.until(() => M().fx[0].lit !== false, 2000, 'lit');
      // Shift adds, by a box and by a click; a click on one alone; Esc
      await box(4.2, 8.2, 6.8, 10.6, ['shift']); t.ok(/3 tokens/.test(await card() || ''), 'Shift + box adds', await card());
      const q = await at(5.5, 9.5); await t.click(q.x, q.y, 'left', ['shift']); await t.sleep(300); t.ok(/2 tokens/.test(await card() || ''), 'Shift + click takes one out', await card());
      const p = await at(5.5, 4.5); await t.click(p.x, p.y); await t.sleep(500);
      t.eq(await t.g(`[document.querySelectorAll('.sv-token.is-selected').length, document.querySelectorAll('.sv-door.picked, .sv-pick').length]`), [1, 0], 'a click on one: that one alone');
      await box(4.2, 3.2, 9.6, 7); await t.key('Escape'); await t.sleep(400);
      t.eq([await card(), await t.g(`document.querySelectorAll('.is-selected, .sv-door.picked, .sv-pick').length`)], [null, 0], 'Esc lets all go');
      await box(8.6, 3.8, 9.6, 5.4); t.ok(/^1 door/.test(await card() || ''), 'a door alone', await card());
      const e = await at(12, 8); await t.click(e.x, e.y); await t.sleep(400); t.eq(await t.g(`document.querySelectorAll('.sv-door.picked').length`), 0, 'a click on empty map lets go');
      await box(4.2, 3.2, 8.4, 5.2); await part('remove'); await t.until(() => !L(a) && !L(b), 2000, 'both removed'); t.ok(L(c), 'the third stays');
      t.handle('history.undo', { mapId: own }); await t.until(() => L(a) && L(b), 2000, 'one Undo brings both back');
    } finally {
      t.handle('init.end', {}); t.handle('edit.open', { id: was }); await t.settle(); t.handle('map.remove', { id: own });
    }
  });

  area.quick('a token\'s sheet: a right-click opens the big list; its parts fold out; conditions show on the TV and in the turn order; no hit points or AC on it', async (t) => {
    const id = add(t, 7, 3);
    const has = (c) => JSON.stringify(tok(t, id).cond || []) === JSON.stringify(c);
    const tv = () => t.t(`(() => { const e = document.querySelector('.tv-layer.shown .sv-token[data-id="${id}"]'); const b = document.querySelector('.tv-layer.shown .sv-token[data-id="${id}"]'); return e && b && { bub: b.querySelectorAll('.sv-conds:not(.sv-conds-under) .cd-bub').length, prone: !!b.querySelector('.sv-conds:not(.sv-conds-under) .cd-down'), upright: [...e.querySelectorAll('.sv-token-pic > img, .sv-token-pic > video')].every((x) => getComputedStyle(x).rotate === 'none') }; })()`); // (Prone: its arrows; second pass of 14 Dec 2026: the picture no longer turned)
    const typeIn = async (v) => {
      await t.until(() => t.g(`!!document.querySelector('.modal-back form input')`), 3000, 'the field to type in');
      await t.g(`(() => { const i = document.querySelector('.modal-back form input'); i.value = ${JSON.stringify(v)}; i.closest('form').requestSubmit(); })()`);
      await t.until(() => t.g(`!document.querySelector('.modal-back')`), 3000, 'the field to close');
    };
    try {
      await t.until(() => t.rect(`.sv-token[data-id="${id}"]`), 3000, 'the token on the GM screen');
      t.gm().webContents.focus();
      await t.key('V');
      const inOrder = () => t.state.init && t.state.init.entries.some((e) => e.tokens.includes(id));
      const items = await bigList(t, id);
      t.ok(!(await t.g(`!!document.querySelector('#token-sheet.on')`)), 'the right-click opens the list alone, no sheet');
      t.ok(await t.g(`(() => { const m = document.getElementById('tok-grid').getBoundingClientRect(); return m.top >= 0 && m.left >= 0 && m.bottom <= innerHeight && m.right <= innerWidth; })()`), 'the list inside the window');
      t.ok(await t.g(`(() => { const m = document.getElementById('tok-grid'); return m.scrollWidth <= m.clientWidth && m.scrollHeight <= m.clientHeight; })()`), 'the list has nothing to scroll');
      for (const want of ['Turn order', 'Conditions', 'Light', 'Ping', 'Size', 'Duplicate', 'Name', 'Remove']) t.ok(items.some((x) => x.startsWith(want)), `the list has ${want}`, items);
      for (const not of ['Hit points', 'Armour class', 'Lines', 'Vision', 'Sight', 'Phone']) t.ok(!items.some((x) => x.startsWith(not)), `an NPC's list has no ${not}`, items);
      // Turn order: the sheet opens with that part folded out
      await tile(t, 'Turn order');
      await t.until(() => t.rect('#token-sheet.on .ts-fold-turn'), 3000, 'the sheet, Turn order folded out');
      t.ok(!(await t.rect('#tok-grid')), 'the list closed');
      await t.sleep(900); // (the sheet slides out)
      if (inOrder()) { // (a prepared turn order takes the map's tokens by itself)
        await t.clickText('#token-sheet .ts-fold-turn .tsf-btn', 'Take it out');
        await t.until(() => !inOrder(), 3000, 'the token out of the turn order');
      }
      // (D1, Glinn 17 Dec 2026) no hit points or AC on the sheet: the turn order keeps them
      await t.until(() => t.rect('#token-sheet .ts-fold-turn .tsf-btn.primary'), 3000, 'Into the turn order');
      await t.clickSel('#token-sheet .ts-fold-turn .tsf-btn.primary');
      await t.until(() => inOrder(), 3000, 'the token in the turn order');
      await t.until(() => t.g(`document.querySelector('#token-sheet .ts-p-turn').classList.contains('on')`), 3000, 'its part lit');
      // conditions: a click on their part folds out the grid, which stays open for several
      await t.clickSel('#token-sheet .ts-p-conds');
      await t.until(() => t.rect('#token-sheet .ts-fold-conds .cond-chip'), 3000, 'the conditions');
      t.ok(!(await t.rect('#token-sheet .ts-fold-turn')), 'only one part folded out');
      t.eq(await t.count('#token-sheet .ts-fold-conds .cond-chip'), 33, 'all thirty-three'); // (11 Dec 2026: with Rage; review 14 Dec 2026: 20 debuffs with Sleeping, 13 buffs)
      { // (YD14) never over the token
        const [pr, tr] = [await t.rect('#token-sheet .ts-fold-conds'), await t.rect(`.sv-token[data-id="${id}"]`)];
        const apart = (a, b) => a.x >= b.x + b.w - 1 || a.x + a.w <= b.x + 1 || a.y >= b.y + b.h - 1 || a.y + a.h <= b.y + 1;
        t.ok(apart(pr, tr), 'the conditions cover not the token');
      }
      await t.clickText('#token-sheet .ts-fold-conds .cond-chip', 'Poisoned');
      await t.until(() => has(['Poisoned']), 3000, 'one condition on the token');
      await t.clickText('#token-sheet .ts-fold-conds .cond-chip', 'Prone');
      await t.until(() => has(['Poisoned', 'Prone']), 3000, 'two conditions on the token');
      t.ok(await t.rect('#token-sheet .ts-fold-conds'), 'the grid stays open for more');
      await t.until(async () => (await t.text('#token-sheet .ts-p-conds span')) === 'Poisoned +1', 3000, 'the part says Poisoned +1');
      await t.key('Escape');
      await t.until(async () => !(await t.rect('#token-sheet .ts-fold-conds')), 2000, 'Esc folds it back');
      t.ok(await t.g(`!!document.querySelector('#token-sheet.on')`), 'the sheet stays');
      await t.until(async () => { const v = await tv(); return v && v.bub === 4 && v.prone && v.upright; }, 3000, 'bubbles rising and Prone\'s arrows on the TV, the picture upright');
      // the turn order shows them; a change there reaches the token, in one undo step
      const view = await t.until(() => t.g(`(() => { const I = Play.state().init; const c = I && I.cols.find((x) => x.kind === 'cond'); const e = c && I.entries.find((q) => (q.tokens || []).includes(${JSON.stringify(id)})); return e && { id: e.id, col: c.id, v: e.vals[c.id] }; })()`), 3000, 'the turn order\'s Conditions column');
      t.eq(view.v, ['Poisoned', 'Prone'], 'the turn order shows the token\'s conditions');
      t.handle('init.set', { id: view.id, vals: { [view.col]: ['Stunned'] } });
      await t.until(() => has(['Stunned']), 3000, 'set in the turn order: on the token');
      t.handle('history.undo', {});
      await t.until(() => has(['Poisoned', 'Prone']), 3000, 'Undo brings the two back');
      // Campaign settings → Tokens on the table: off
      await t.g(`window.ts.settings({ tokens: { conds: false } })`);
      await t.until(async () => { const v = await tv(); return v && !v.bub && !v.prone; }, 3000, 'switched off: nothing on the token');
      await t.g(`window.ts.settings({ tokens: { conds: true } })`);
      await t.until(async () => { const v = await tv(); return v && v.bub === 4; }, 3000, 'on again');
      // (Glinn) an NPC's light: Candle, then Torch: the part and the tile follow each time
      await fold(t, 'light');
      for (const [v, w] of [['candle', 'Candle'], ['torch', 'Torch']]) {
        await t.clickSel(`#token-sheet .ts-fold-light .tsf-tile[data-v="${v}"]`);
        await t.until(async () => (await t.text('#token-sheet .ts-p-light span')) === w && (await t.g(`!!document.querySelector('#token-sheet .ts-fold-light .tsf-tile.on[data-v="${v}"]')`)), 3000, `${w}: on the part and lit`);
      }
      await t.clickSel('#token-sheet .ts-fold-light .tsf-tile[data-v="none"]');
      // (Glinn) the sheet always opens small: a part folded out closes with it
      await t.key('Escape'); await t.key('Escape');
      await t.until(async () => !(await t.g(`!!document.querySelector('#token-sheet.on')`)), 2000, 'the sheet shut');
      await t.clickSel(`.sv-token[data-id="${id}"]`);
      await t.until(() => t.rect('#token-sheet.on .ts-parts'), 3000, 'the sheet again');
      t.ok(!(await t.rect('#token-sheet .ts-fold')), 'opened again: nothing folded out');
      // Rename: a click on the name folds out its part
      await fold(t, 'name');
      t.ok(await t.g(`!!document.querySelector('#token-sheet .ts-fold-name .tsf-vis[aria-checked="true"]')`), 'Seen on the map, on');
      await t.clickText('#token-sheet .ts-fold-name .tsf-btn', 'Rename');
      await typeIn('Grimgor');
      await t.until(() => tok(t, id).name === 'Grimgor', 3000, 'the token renamed');
    } finally {
      await t.g(`window.ts.settings({ tokens: { conds: true } })`);
      const e = t.state.init && t.state.init.entries.find((q) => q.tokens.includes(id));
      if (e) t.handle('init.remove', { ids: [e.id] });
      t.handle('layer.remove', { mapId: t.L().id, id });
    }
  });

  // Beta 3.2: Show to the table (table-show.js)
  const onTv = (t) => t.t(`document.querySelectorAll('#table-show .show-item').length`);
  const aside = (t, id) => t.t(`(() => { const e = document.querySelector('.tv-layer.shown .sv-token[data-id="${id}"]'); return !!e && e.classList.contains('on-show'); })()`);
  area.quick('Show to the table: the token flies to the middle of the TV and turns; a click on the GM screen brings it back', async (t) => {
    const id = add(t, 5, 6);
    await t.until(() => t.rect(`.sv-token[data-id="${id}"]`), 3000, 'the token on the GM screen');
    t.gm().webContents.focus();
    await t.key('V');
    await bigList(t, id);
    await tile(t, 'Spotlight');
    await t.until(() => t.state.show && t.state.show.ids.includes(id), 3000, 'the show to start');
    await t.until(async () => (await onTv(t)) === 1, 3000, 'the picture on the TV');
    t.ok(await aside(t, id), 'the token itself steps aside on the TV');
    // T2 (open point): waits until it has landed in the middle (a fixed 1.3 s before)
    const c = await t.until(async () => { const v = await t.t(`(() => { const r = document.querySelector('#table-show .show-pic').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, W: innerWidth, H: innerHeight }; })()`); return Math.abs(v.x - v.W / 2) < v.W * 0.05 && Math.abs(v.y - v.H / 2) < v.H * 0.05 && v && v; }, 5000, 'the picture to land in the middle');
    t.ok(Math.abs(c.x - c.W / 2) < c.W * 0.05 && Math.abs(c.y - c.H / 2) < c.H * 0.05 && c.w <= Math.min(c.W, c.H) * 0.67, 'big, in the middle of the TV', c);
    t.ok(await t.t(`document.querySelector('#table-show .show-spot').classList.contains('on')`), 'the map dims round it');
    t.ok(await t.g(`!!document.querySelector('.sv-token.on-show') && !!document.querySelector('.show-pill')`), 'the GM screen marks it');
    // it faces the near long side first, then the far one (a wide TV: upright, then upside down), a while each
    const angle = () => t.t(`(() => { const a = (el) => { const x = getComputedStyle(el).transform; if (!x || x === 'none') return 0; const m = new DOMMatrix(x); return Math.atan2(m.b, m.a) * 180 / Math.PI; }; const p = document.querySelector('#table-show .show-pic').parentElement; return ((a(p) + a(p.parentElement)) % 360 + 360) % 360; })()`);
    const off = (a, want) => Math.abs((((a - want) % 360) + 540) % 360 - 180);
    const sh = t.state.show;
    t.ok(sh.sides === 2 && sh.turn > 7000, 'one turn with a stop at each long side', sh);
    const near = await angle();
    t.ok(off(near, 0) < 6, 'it faces the near side first', near);
    const until = async (ms) => { const w = sh.at + ms - Date.now(); if (w > 0) await t.sleep(w); };
    await until(1000 + 2000 + 1800 + 1000); // in the middle of the stop at the far side
    const far = await angle();
    t.ok(off(far, 180) < 6, 'then the far side', far);
    const at = { ...tok(t, id) };
    const vp = await t.rect('#viewport');
    await t.click(vp.x + vp.w * 0.5, vp.y + vp.h * 0.6);
    await t.until(() => !t.state.show || t.state.show.phase === 'back', 2000, 'the click to bring it back');
    await t.until(async () => (await onTv(t)) === 0, 3000, 'the picture to land');
    t.ok(!(await aside(t, id)), 'the token is back on the TV');
    await t.until(() => !t.state.show, 2000, 'the show to end');
    t.ok(!(await t.g(`!!document.querySelector('.show-pill')`)), 'the pill goes');
    t.eq([tok(t, id).x, tok(t, id).y], [at.x, at.y], 'the click did nothing else');
  });

  area.quick('while a token is shown, a press outside the map does not end it; a click on the map does (YG5)', async (t) => {
    const a = add(t, 4, 14);
    await t.until(() => t.rect(`.sv-token[data-id="${a}"]`), 3000, 'the token on the GM screen');
    t.gm().webContents.focus();
    t.ok(t.handle('show.start', { id: a }).ok, 'it is shown');
    try {
      await t.until(async () => (await onTv(t)) === 1, 3000, 'it turns on the TV');
      const r = await t.rect('#rail');
      await t.click(r.x + r.w / 2, r.y + r.h - 4);
      await t.sleep(400);
      t.ok(t.state.show && t.state.show.phase === 'show', 'a press beside the map: the show goes on', t.state.show);
      const vp = await t.rect('#viewport');
      await t.click(vp.x + vp.w * 0.5, vp.y + vp.h * 0.6);
      await t.until(() => !t.state.show || t.state.show.phase === 'back', 2000, 'a click on the map ends it');
    } finally {
      t.handle('show.end');
      await t.until(async () => (await onTv(t)) === 0, 4000, 'it lands');
      t.handle('layer.remove', { id: a });
    }
  });

  // bug hunt GM2 (30 Nov 2026): the press on "Add to show" ended the show, so a second token could never join
  area.quick('while one token is shown, a second joins it from its own menu: More → Add to show', async (t) => {
    const a = add(t, 3, 12); const b = add(t, 6, 12);
    await t.until(() => t.rect(`.sv-token[data-id="${b}"]`), 3000, 'the tokens on the GM screen');
    t.gm().webContents.focus();
    await t.key('V');
    t.ok(t.handle('show.start', { id: a }).ok, 'the first one is shown');
    await t.until(async () => (await onTv(t)) === 1, 3000, 'it turns on the TV');
    try {
      const items = await bigList(t, b);
      t.ok(items.some((x) => /^Add to spotlight/.test(x)), 'its list offers Add to spotlight', items);
      t.ok(t.state.show && t.state.show.ids.length === 1, 'the show goes on while its menu is open', t.state.show);
      await tile(t, 'Add to spotlight');
      await t.until(() => t.state.show && t.state.show.ids.length === 2, 3000, 'the second one to join the show');
      await t.until(async () => (await onTv(t)) === 2, 3000, 'both on the TV');
    } finally {
      t.handle('show.end');
      await t.until(async () => (await onTv(t)) === 0, 4000, 'both to land');
      await t.key('Escape');
      t.handle('layer.remove', { id: a }); t.handle('layer.remove', { id: b });
    }
  });

  area.quick('Show and reveal: a hidden token joins the show and stays shown; the two line up side by side', async (t) => {
    const m = t.L();
    const a = add(t, 3, 9); const b = add(t, 6, 9);
    t.handle('layer.update', { mapId: m.id, id: b, hidden: true });
    const faded = (id) => t.g(`(() => { const p = document.querySelector('.sv-token[data-id="${id}"] > .sv-token-pic'); return p ? +getComputedStyle(p).opacity : null; })()`);
    await t.until(async () => { const v = await faded(b); return v != null && v < 0.6; }, 3000, 'YS6: the hidden token faded on the GM screen');
    t.eq(await faded(a), 1, 'YS6: a seen one is not');
    t.ok(t.handle('show.start', { id: a }).ok, 'the first one shown');
    await t.sleep(300);
    const r = t.handle('show.start', { id: b, reveal: true });
    t.ok(r.ok && r.ids.length === 2, 'the second joins it', r);
    t.eq(tok(t, b).hidden, false, 'revealed on the map');
    await t.until(async () => (await onTv(t)) === 2, 3000, 'both on the TV');
    t.ok(await aside(t, b), 'the revealed one waits off the map until it lands');
    // T2: waits until both have landed side by side (a fixed 1.5 s before)
    const R = await t.until(async () => { const v = await t.t(`[...document.querySelectorAll('#table-show .show-item')].map((e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width }; })`); return v.length === 2 && Math.abs(v[0].y - v[1].y) < 4 && v; }, 5000, 'both to land side by side');
    t.ok(Math.abs(R[0].y - R[1].y) < 4 && Math.abs(R[0].x - R[1].x) > R[0].w * 0.9, 'side by side', R);
    t.handle('show.end');
    await t.until(async () => (await onTv(t)) === 0, 3000, 'both to land');
    await t.until(() => !t.state.show, 2000, 'the show to end');
    t.ok(!(await aside(t, b)), 'the revealed one is on the map');
    t.eq(tok(t, b).hidden, false, 'it stays shown');
  });

  area.deep('a token shown to the table comes back by itself after one turn', async (t) => {
    const id = add(t, 9, 9);
    t.ok(t.handle('show.start', { id }).ok, 'shown');
    await t.until(async () => (await onTv(t)) === 1, 3000, 'the picture on the TV');
    await t.until(() => !t.state.show, 14000, 'the show to end by itself');
    await t.until(async () => (await onTv(t)) === 0, 2000, 'the picture to land');
    t.ok(!(await aside(t, id)), 'the token is back on the TV');
  });

  area.quick('N opens Tokens; picking one and clicking the map drops it there', async (t) => {
    t.gm().webContents.focus();
    await t.key('N');
    t.eq(await t.tool(), 'token', 'the tool after N');
    t.eq(await t.popTitle(), 'Tokens', 'the panel after N');
    // the panel offers the chapter's Ready list
    const ch = t.store.chapterOf(t.L().id);
    t.handle('ready.set', { chapterId: ch.id, kind: 'tokens', items: [{ path: t.pic('tokens', /Goblin/i) }] });
    await t.until(() => t.rect('#pop .tok-pick'), 5000, 'the Ready tokens to pick from');
    // (the panel can still be drawn again by the Ready list arriving, which drops a pick made just before: pick until it holds)
    await t.until(async () => {
      if (await t.g(`!!document.querySelector('#pop .tok-pick.on')`)) return true;
      await t.clickSel('#pop .tok-pick');
      await t.sleep(250);
      return t.g(`!!document.querySelector('#pop .tok-pick.on')`);
    }, 5000, 'the Goblin to be picked');
    const n0 = t.L().layers.filter((l) => l.role === 'token').length;
    const s = t.L().grid.size;
    const p = await t.scr(10.5 * s, 3.5 * s);
    await t.click(p.x, p.y);
    await t.until(() => t.L().layers.filter((l) => l.role === 'token').length === n0 + 1, 3000, 'the new token');
    const toks = () => t.L().layers.filter((l) => l.role === 'token');
    const ids0 = new Set(toks().slice(0, n0).map((l) => l.id));
    try {
      // YD2: the new token only gets its ring, no sheet: the next click places the next one
      await t.sleep(300);
      t.ok(!(await t.g(`!!document.querySelector('#token-sheet.on')`)), 'no sheet beside the token just placed');
      const p2 = await t.scr(11.5 * s, 3.5 * s);
      await t.click(p2.x, p2.y);
      await t.until(() => toks().length === n0 + 2, 3000, 'a second token at the next click');
      // YD3: a click on a token opens its sheet; a click beside it only closes it; the next click places
      const first = toks().find((l) => !ids0.has(l.id));
      await t.clickSel(`.sv-token[data-id="${first.id}"]`);
      await t.until(() => t.g(`!!document.querySelector('#token-sheet.on')`), 3000, 'its sheet after a click on it');
      const p3 = await t.scr(4.5 * s, 6.5 * s);
      await t.click(p3.x, p3.y);
      await t.sleep(500);
      t.eq(toks().length, n0 + 2, 'the click beside the open sheet placed nothing');
      t.ok(!(await t.g(`!!document.querySelector('#token-sheet.on')`)), 'and closed the sheet');
      await t.click(p3.x, p3.y);
      await t.until(() => toks().length === n0 + 3, 3000, 'the next click places');
    } finally {
      for (const l of toks().filter((x) => !ids0.has(x.id))) t.handle('layer.remove', { mapId: t.L().id, id: l.id });
    }
  });

  area.quick('copies of a token are numbered on the TV', async (t) => {
    const a = add(t, 3, 7); const b = add(t, 4, 7);
    await t.sleep(500);
    const nums = (await t.tvDebug()).tokenNumbers;
    t.ok(nums.length >= 2, 'numbers on the copies', nums);
    for (const id of [a, b]) t.handle('layer.remove', { mapId: t.L().id, id });
  });

  // YU2, YD4, YV11 (UX audit, 12 Dec 2026): the party onto a new map in one step (All here, the map's wheel), each hero
  // once (the tray marks who is there; a hero picked again moves), and Send to table says when no party token is there
  const partyOf = (t) => {
    const party0 = (t.store.cur.meta.party || []).slice(); const away0 = (t.store.cur.meta.away || []).slice();
    const pics = [t.pic('tokens', /Hero/i), t.pic('tokens', /Goblin/i), ...t.lib('tokens').map((x) => x.path)].filter((x, i, a) => x && a.indexOf(x) === i).slice(0, 3);
    const names = ['Mira', 'Thorin', 'Aria'].slice(0, pics.length);
    t.handle('party.set', { names });
    names.forEach((n, i) => t.handle('char.set', { name: n, patch: { token: pics[i] } }));
    return { names, pics, back: () => { t.handle('party.set', { names: party0 }); t.store.cur.meta.away = away0; } };
  };
  const toks = (t) => t.E().layers.filter((l) => l.role === 'token');
  const snapAt = (t, x, y) => t.g(`Geom.snap(Play.state().map.grid, ${x}, ${y}, 1)`); // (a new map's grid has an origin of its own)
  const tokOpen = async (t) => {
    await t.g(`Play.setTool('token'); Play.ui.tok.group = 'party'; Play.openPop('token')`);
    await t.until(() => t.count('#pop .tok-row .tok-pick').then((n) => n > 0), 4000, 'the Party tray');
  };
  area.quick('YU2: Tokens → Party → All here, a click: the party in a cluster of free squares, one Undo; a second adds nothing; the wheel\'s Place → The party', async (t) => {
    const P = partyOf(t);
    try {
      const id = await t.newMap('Party (test)');
      const s = t.E().grid.size;
      await tokOpen(t);
      await t.until(() => t.rect('#pop .tg-all'), 3000, 'All here in the Party tray');
      await t.shot(t.gm(), 'party-all-here-before');
      await t.clickSel('#pop .tg-all');
      await t.until(async () => (await t.text('#pop .tok-ban .cap b')) === 'All here', 3000, 'the banner: All here');
      t.ok(new RegExp(`a click places ${P.names.length}`).test(await t.text('#pop .tok-ban .cap')), 'a click places them', await t.text('#pop .tok-ban .cap'));
      const p = await t.scr(10.5 * s, 6.5 * s);
      await t.click(p.x, p.y);
      await t.until(() => toks(t).length === P.names.length, 4000, 'the whole party on the map');
      await t.sleep(400);
      await t.shot(t.gm(), 'party-all-here-after');
      const c0 = await snapAt(t, 10.5 * s, 6.5 * s);
      const at = toks(t).map((l) => [(l.x - c0.x) / s, (l.y - c0.y) / s]);
      t.eq(new Set(at.map((a) => a.map((v) => v.toFixed(2)).join())).size, P.names.length, 'each on a square of its own');
      t.ok(at.every(([x, y]) => Math.abs(x) <= 1.01 && Math.abs(y) <= 1.01), 'all around the click', at);
      t.ok(at.every(([x, y]) => Math.abs(x - Math.round(x)) < 0.01 && Math.abs(y - Math.round(y)) < 0.01), 'in the middle of their squares', at);
      t.eq(toks(t).map((l) => l.path).sort(), P.pics.slice().sort(), 'their own tokens, one each');
      t.ok(await t.g(`document.querySelector('#pop .tg-all').disabled`), 'All here greyed: all of them are here');
      await t.cmd('history.undo', { mapId: id });
      await t.until(() => toks(t).length === 0, 3000, 'one Undo takes all of them');
      // a hero already there: only the others come; a second All here adds nothing
      const s0 = t.handle('layer.add', { mapId: id, path: P.pics[0], role: 'token', x: 3.5 * s, y: 3.5 * s, size: 1 }).selected;
      await t.until(async () => !(await t.g(`document.querySelector('#pop .tg-all').disabled`)), 3000, 'All here again');
      await t.clickSel('#pop .tg-all');
      const p2 = await t.scr(12.5 * s, 4.5 * s);
      await t.click(p2.x, p2.y);
      await t.until(() => toks(t).length === P.names.length, 4000, 'the missing ones');
      t.eq(toks(t).filter((l) => l.path === P.pics[0]).map((l) => l.id), [s0], 'the one already there is not placed twice');
      await t.g(`[...document.querySelectorAll('#toasts .toast')].forEach((x) => x.remove())`);
      await t.clickSel('#pop .tg-all'); await t.sleep(300);
      t.eq(toks(t).length, P.names.length, 'a second All here adds nothing');
      t.ok(/all on this map/.test(await t.g(`document.getElementById('toasts').textContent`)) || (await t.g(`document.querySelector('#pop .tg-all').disabled`)), 'it says so, or is greyed');
      // the map's wheel: Place → The party, at the right-click
      for (const l of toks(t).slice(1)) t.handle('layer.remove', { mapId: id, id: l.id });
      t.gm().webContents.focus(); await t.key('V');
      const p3 = await t.scr(6.5 * s, 8.5 * s);
      await t.click(p3.x, p3.y, 'right');
      await t.until(() => t.g(`!!document.querySelector('#radial.on')`), 3000, 'the wheel');
      await t.clickText('.radial-item', 'Place');
      await t.until(() => t.findText('.radial-item', 'The party'), 3000, 'Place → The party');
      await t.clickText('.radial-item', 'The party');
      await t.until(() => toks(t).length === P.names.length, 4000, 'the wheel places the missing ones');
      const c3 = await snapAt(t, 6.5 * s, 8.5 * s);
      t.ok(toks(t).filter((l) => l.id !== s0).every((l) => Math.hypot((l.x - c3.x) / s, (l.y - c3.y) / s) < 1.5), 'around the right-click', toks(t).map((l) => [(l.x - c3.x) / s, (l.y - c3.y) / s]));
    } finally { P.back(); await t.g(`Play.closePop(); Play.setTool('select')`); await backToLive(t); }
  });

  // (Glinn 25 Dec 2026) the party came onto the table seen by all, though the eye said Place hidden
  area.quick('All here follows Place hidden: the party arrives hidden, one from another floor too; its Undo shows that one again', async (t) => {
    const P = partyOf(t); const was = await t.g('!!Play.ui.tok.hidden'); let up = null;
    try {
      const id = await t.newMap('Party hidden (test)'); const s = t.E().grid.size;
      up = t.handle('floor.add', { dir: 'above' }).id;
      const h0 = t.handle('layer.add', { mapId: up, path: P.pics[0], role: 'token', x: 3.5 * s, y: 3.5 * s, size: 1 }).selected;
      t.handle('edit.open', { id }); await t.until(() => t.g(`Play.state().map.id === ${JSON.stringify(id)}`), 5000, 'the floor below');
      await t.g('Play.ui.tok.hidden = true; 0');
      await tokOpen(t);
      await t.clickSel('#pop .tg-all');
      await t.until(async () => /a click places \d+ · hidden/.test(await t.text('#pop .tok-ban .cap')), 3000, 'the banner says hidden');
      const p = await t.scr(10.5 * s, 6.5 * s); await t.click(p.x, p.y);
      await t.until(() => toks(t).length === P.names.length, 4000, 'the whole party on the map');
      t.ok(toks(t).every((l) => l.hidden), 'all hidden', toks(t).map((l) => l.hidden));
      await t.until(() => t.g(`[...document.querySelectorAll('#toasts .toast')].some((x) => /The party is here, hidden/.test(x.textContent))`), 3000, 'the message says so');
      await t.g(`[...document.querySelectorAll('#toasts .toast')].find((x) => /The party is here, hidden/.test(x.textContent)).querySelector('.toast-undo').click()`);
      await t.until(() => toks(t).length === 0, 4000, 'its Undo');
      const back = t.store.map(up).layers.find((l) => l.id === h0);
      t.ok(back && !back.hidden, 'the one from the other floor is back there, and seen', back);
    } finally { P.back(); await t.g(`Play.ui.tok.hidden = ${was}; Play.closePop(); Play.setTool('select')`); await backToLive(t); if (up) t.handle('map.remove', { id: up }); }
  });

  area.quick('YD4: the Party tray marks a hero on the map; picked again and clicked on the map: still one token, at the new spot', async (t) => {
    const P = partyOf(t);
    try {
      const id = await t.newMap('Party once (test)');
      const s = t.E().grid.size;
      const a = t.handle('layer.add', { mapId: id, path: P.pics[0], role: 'token', x: 4.5 * s, y: 4.5 * s, size: 1 }).selected;
      await tokOpen(t);
      await t.until(() => t.count('#pop .tok-pick.is-on-map .tok-onmap').then((n) => n === 1), 3000, 'one tile marked: on the map');
      t.eq(await t.g(`document.querySelector('#pop .tok-pick.is-on-map').getAttribute('aria-label')`), P.names[0], 'the hero who is there');
      await t.shot(t.gm(), 'party-tray-marked');
      await t.clickSel(`#pop .tok-pick.is-on-map`);
      await t.until(async () => /a click moves them/.test(await t.text('#pop .tok-ban .cap')), 3000, 'the banner: a click moves them');
      const p = await t.scr(9.5 * s, 5.5 * s);
      await t.click(p.x, p.y);
      const c = await snapAt(t, 9.5 * s, 5.5 * s);
      await t.until(() => { const l = toks(t).find((x) => x.id === a); return l && Math.abs(l.x - c.x) < 0.01 && Math.abs(l.y - c.y) < 0.01; }, 3000, 'the token moved to the click');
      t.eq(toks(t).filter((l) => l.path === P.pics[0]).length, 1, 'still one token of the hero');
      // a hero not on the map: placed as before, then marked
      await t.clickSel(`#pop .tok-pick[aria-label="${P.names[1]}"]`);
      const p2 = await t.scr(2.5 * s, 7.5 * s);
      await t.click(p2.x, p2.y);
      await t.until(() => toks(t).length === 2, 3000, 'the second hero placed');
      await t.until(() => t.count('#pop .tok-pick.is-on-map').then((n) => n === 2), 3000, 'and marked');
    } finally { P.back(); await t.g(`Play.closePop(); Play.setTool('select')`); await backToLive(t); }
  });

  area.quick('YV11: a map sent while the phones move, without party tokens: the toast says so, Place the party; with them: the plain toast', async (t) => {
    const P = partyOf(t);
    const on0 = !!(t.settings.players && t.settings.players.on);
    const live0 = t.state.liveMapId;
    try {
      await t.g(`window.ts.players('set', { on: true })`);
      const id = await t.newMap('Party sent (test)');
      const s = t.E().grid.size;
      await t.g(`[...document.querySelectorAll('#toasts .toast')].forEach((x) => x.remove())`);
      const r = await t.cmd('table.send', { id });
      t.ok(r.noParty && /no party tokens here/.test(r.label), 'the label says so', r);
      t.gm().webContents.focus();
      t.handle('table.send', { id: live0 });
      await t.until(() => t.g(`Play.state().table.liveMapId === ${JSON.stringify(live0)}`), 3000, 'the old map back');
      await t.key('T');
      await t.until(() => t.g(`[...document.querySelectorAll('#toasts .toast')].some((x) => /no party tokens here/.test(x.textContent) && /Place the party/.test(x.textContent))`), 3000, 'T: the toast says so, with Place the party');
      await t.shot(t.gm(), 'party-sent-no-tokens');
      await t.g(`[...document.querySelectorAll('#toasts .toast .toast-undo')].find((b) => /Place the party/.test(b.textContent)).click()`);
      await t.until(async () => (await t.text('#pop .tok-ban .cap b')) === 'All here', 3000, 'Place the party: All here, the next click places them');
      const p = await t.scr(8.5 * s, 5.5 * s);
      await t.click(p.x, p.y);
      await t.until(() => toks(t).length === P.names.length, 4000, 'the party placed');
      t.handle('table.send', { id: live0 });
      const r2 = await t.cmd('table.send', { id });
      t.ok(!r2.noParty && !/no party/.test(r2.label), 'with their tokens: the plain toast', r2);
      await t.g(`window.ts.players('set', { on: false })`);
      t.handle('table.send', { id: live0 });
      for (const l of toks(t)) t.handle('layer.remove', { mapId: id, id: l.id });
      const r3 = await t.cmd('table.send', { id });
      t.ok(!r3.noParty, 'moving by phone off: no word', r3);
    } finally {
      await t.g(`window.ts.players('set', { on: ${on0} })`);
      if (live0) t.handle('table.send', { id: live0 });
      P.back(); await t.g(`Play.closePop(); Play.setTool('select')`);
      await t.until(() => t.state.liveMapId === live0, 3000, 'the old map on the table'); await backToLive(t);
    }
  });

  // ---------- deep: exact results on a map of its own ----------
  let own = null;
  const ownMap = async (t) => {
    if (own && t.store.map(own)) { if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); } } else { own = await t.newMap('Tokens (test)', { tv: true }); t.handle('fog.enabled', { mapId: own, enabled: false }); }
    // an empty map each time
    const m = t.store.map(own);
    for (const l of m.layers.filter((x) => x.role === 'token')) t.handle('layer.remove', { mapId: own, id: l.id });
    for (const f of [...m.fx]) t.handle('fx.remove', { mapId: own, id: f.id });
    await t.settle();
    return t.store.map(own);
  };
  const put = (t, cx, cy, extra = {}) => { const m = t.store.map(own); const s = m.grid.size; return t.handle('layer.add', { mapId: own, path: t.pic('tokens', /Goblin/i), role: 'token', x: (cx + 0.5) * s, y: (cy + 0.5) * s, size: 1, ...extra }).selected; };
  const get = (t, id) => t.store.map(own).layers.find((l) => l.id === id);
  const label = (l) => `${l.name}${l.n ? ` ${l.n}` : ''}`;

  area.deep('copies of a token are numbered 1, 2, 3; removing one leaves the others their numbers; the TV shows the numbers', async (t) => {
    await ownMap(t);
    const a = put(t, 6, 4); const b = put(t, 8, 4); const c = put(t, 10, 4);
    await t.settle();
    t.eq([get(t, a).n, get(t, b).n, get(t, c).n], [1, 2, 3], 'the numbers of three copies');
    await t.until(async () => (await t.tvDebug()).tokenNumbers.length === 3, 3000, 'three numbers on the TV');
    t.eq((await t.tvDebug()).tokenNumbers.sort(), ['1', '2', '3'], 'the numbers on the TV');
    await t.cmd('layer.remove', { mapId: own, id: b });
    t.eq([get(t, a).n, get(t, c).n], [1, 3], 'the numbers after removing the second');
    const d = put(t, 12, 4);
    t.ok(![1, 3].includes(get(t, d).n), 'a new copy gets a number of its own', get(t, d).n);
  });

  // (review 14 Dec 2026, point 2: Glinn, "We don't need the one if there is only one of these tokens")
  area.deep('the last one of a kind loses its number; Undo brings it back; a new one makes them 1 and 2; a rename out of the group counts too', async (t) => {
    await ownMap(t);
    const a = put(t, 6, 4); const b = put(t, 8, 4); const c = put(t, 10, 4);
    await t.cmd('layer.remove', { mapId: own, id: b });
    t.eq([get(t, a).n, get(t, c).n], [1, 3], 'two left keep their numbers');
    await t.cmd('layer.remove', { mapId: own, id: a });
    t.ok(get(t, c).n == null, 'the one left has no number', get(t, c));
    await t.until(async () => (await t.tvDebug()).tokenNumbers.length === 0, 3000, 'no number on the TV');
    await t.cmd('history.undo', { mapId: own });
    t.eq([get(t, a) && get(t, a).n, get(t, c).n], [1, 3], 'Undo brings the numbers back as they were');
    await t.until(async () => (await t.tvDebug()).tokenNumbers.length === 2, 3000, 'the two numbers back on the TV');
    await t.cmd('layer.removeMany', { mapId: own, ids: [a] });
    t.ok(get(t, c).n == null, 'removed with others (a box picked): the one left has no number', get(t, c));
    const d = put(t, 12, 4);
    t.eq([get(t, c).n, get(t, d).n], [1, 2], 'a new one beside the lone one: 1 and 2');
    await t.cmd('layer.update', { mapId: own, id: d, name: 'Grimgor', n: null, named: true });
    t.ok(get(t, c).n == null && get(t, d).n == null, 'one renamed out of the group: the one left has no number', [get(t, c), get(t, d)]);
    const e = put(t, 14, 4);
    t.eq([get(t, c).n, get(t, e).n, get(t, d).n], [1, 2, undefined], 'a new one: 1 and 2 again, the named one stays out');
    await t.cmd('layer.purge', { mapId: own, layers: [e] });
    t.ok(get(t, c).n == null, 'removed through Layers (remove everything): the one left has no number', get(t, c));
  });

  area.deep('a name tag set to Players too shows on the TV, Only me only on the GM screen, and a hidden token never shows its name', async (t) => {
    await ownMap(t);
    const a = put(t, 6, 4, { tag: 'all' }); const b = put(t, 9, 4, { tag: 'all' });
    await t.until(async () => (await t.tvDebug()).tags.length === 2, 4000, 'two name tags on the TV');
    const tags = (await t.tvDebug()).tags.map((x) => x.text).sort();
    t.eq(tags, [label(get(t, a)), label(get(t, b))].sort(), 'the names on the TV');
    await t.cmd('layer.update', { mapId: own, id: b, tag: 'gm' });
    await t.until(async () => !(await t.tvDebug()).tags.some((x) => x.text === label(get(t, b))), 3000, 'the Only me tag to leave the TV');
    const gmTags = await t.g(`[...document.querySelectorAll('.sv-token-tag')].filter((e) => e.style.display !== 'none').map((e) => ({ text: e.dataset.name, mine: e.classList.contains('gm-only') }))`);
    t.eq(gmTags.find((x) => x.text === label(get(t, b))), { text: label(get(t, b)), mine: true }, 'the Only me tag on the GM screen');
    t.eq(gmTags.find((x) => x.text === label(get(t, a))), { text: label(get(t, a)), mine: false }, 'the Players too tag on the GM screen');
    await t.cmd('layer.update', { mapId: own, id: a, hidden: true });
    await t.until(async () => !(await t.tvDebug()).tags.some((x) => x.text === label(get(t, a))), 3000, 'a hidden token\'s name to leave the TV');
  });

  area.deep('renaming one token through its sheet gives it a name of its own, without a number', async (t) => {
    await ownMap(t);
    const a = put(t, 12, 4, { tag: 'all' }); put(t, 14, 4, { tag: 'all' });
    await t.until(() => t.rect(`.sv-token[data-id="${a}"]`), 3000, 'the token');
    t.gm().webContents.focus();
    await t.key('V');
    await t.clickSel(`.sv-token[data-id="${a}"]`);
    await t.until(() => t.rect('#token-sheet.on .ts-namebtn'), 3000, 'the token sheet');
    await fold(t, 'name');
    const menu = await t.g(`[...document.querySelectorAll('#token-sheet .ts-fold-name .tsf-btn')].map((b) => b.textContent)`);
    t.ok(menu.some((x) => /^Rename this/.test(x)) && menu.some((x) => /^Rename all/.test(x)), 'the name part offers this one and all copies', menu);
    await t.clickText('#token-sheet .ts-fold-name .tsf-btn', 'Rename this');
    await t.until(() => t.rect('.modal input'), 3000, 'the name field');
    await t.g(`(() => { const i = document.querySelector('.modal input'); i.value = 'Grimgor'; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('.modal .btn.primary').click(); })()`);
    await t.until(() => get(t, a).name === 'Grimgor', 3000, 'the new name');
    t.ok(get(t, a).named && !get(t, a).n, 'a name of its own, out of the numbering', get(t, a));
    await t.until(async () => (await t.tvDebug()).tags.some((x) => x.text === 'Grimgor'), 3000, 'the new name on the TV');
  });

  area.deep('a Large token snaps to a grid corner, a Medium one to the middle of a square', async (t) => {
    const m = await ownMap(t); const s = m.grid.size;
    const big = t.handle('layer.add', { mapId: own, path: t.pic('tokens', /Ogre/i), role: 'token', x: 13 * s, y: 6 * s, size: 2 }).selected;
    const med = put(t, 16, 9);
    await t.until(() => t.rect(`.sv-token[data-id="${big}"]`), 3000, 'the Large token');
    t.gm().webContents.focus();
    await t.key('V');
    for (const id of [big, med]) {
      const r = await t.rect(`.sv-token[data-id="${id}"]`);
      await t.drag({ x: r.cx, y: r.cy }, { x: r.cx + 47, y: r.cy + 29 }, 8);
    }
    // (the grid of a map need not start at the map's corner)
    const g = t.store.map(own).grid;
    const frac = (v, o) => ((((v - (o || 0)) / s) % 1) + 1) % 1;
    const B = get(t, big); const M = get(t, med);
    t.ok(Math.hypot(B.x - 13 * s, B.y - 6 * s) > 0.3 * s, 'the Large token moved');
    t.ok(Math.min(frac(B.x, g.ox), 1 - frac(B.x, g.ox)) < 0.01 && Math.min(frac(B.y, g.oy), 1 - frac(B.y, g.oy)) < 0.01, 'the Large token sits on a corner', [frac(B.x, g.ox), frac(B.y, g.oy)]);
    t.ok(Math.abs(frac(M.x, g.ox) - 0.5) < 0.01 && Math.abs(frac(M.y, g.oy) - 0.5) < 0.01, 'the Medium token sits in a square', [frac(M.x, g.ox), frac(M.y, g.oy)]);
  });

  area.deep('a duplicate lies beside the original and gets the next number', async (t) => {
    const m = await ownMap(t); const s = m.grid.size;
    const a = put(t, 12, 8);
    await t.cmd('layer.update', { mapId: own, id: a, cond: ['Poisoned'], hp: { max: 7, cur: 3 } });
    const r = await t.cmd('layer.duplicate', { mapId: own, id: a, dx: s, dy: 0 });
    const c = get(t, r.selected);
    t.ok(c && c.id !== a, 'a second token', r);
    t.eq([c.cond || [], c.hp, get(t, a).cond], [[], { cur: 7, max: 7 }, ['Poisoned']], 'the copy starts fresh: no condition, full hit points; the original keeps its own (YD23)');
    t.near(c.x - get(t, a).x, s, 0.001, 'one square to the right');
    t.eq([get(t, a).n, c.n], [1, 2], 'the numbers of the two');
  });

  area.deep('a light carried by a token moves with it, and leaves the TV when the token is hidden', async (t) => {
    const m = await ownMap(t); const s = m.grid.size;
    const a = put(t, 12, 8);
    const fx = t.handle('fx.add', { mapId: own, kind: 'light', preset: 'torch', x: get(t, a).x, y: get(t, a).y, r: 4 * s, attachTo: a });
    await t.settle();
    const light = t.store.map(own).fx.find((f) => f.attachTo === a);
    t.ok(light, 'the token carries a light', fx);
    await t.until(() => t.t(`window.__table.fxShown(${JSON.stringify(light.id)})`), 3000, 'the light on the TV');
    await t.cmd('layer.update', { mapId: own, id: a, x: get(t, a).x + 3 * s });
    const where = await t.g(`(() => { const v = Play.view(); const f = v.map.fx.find((x) => x.id === ${JSON.stringify(light.id)}); const p = v.fxPos ? v.fxPos(f) : null; return p; })()`);
    if (where) t.near(where.x, get(t, a).x, 0.01, 'the light is where the token is');
    await t.cmd('layer.update', { mapId: own, id: a, hidden: true });
    await t.until(async () => !(await t.t(`window.__table.fxShown(${JSON.stringify(light.id)})`)), 3000, 'the light to leave the TV with the hidden token');
    t.ok(await t.rect(`.sv-token[data-id="${a}"]`), 'the GM still sees the token');
  });

  // Beta 3.68 (Glinn): a player's token has its own sheet: their name and who plays them, conditions, their sight,
  // darkvision and the light they carry; More holds their phone and own light, the character card, Not a player token
  area.quick('a player\'s token sheet: their name, sight, darkvision and light fold out; their list has the player\'s tiles', async (t) => {
    const party0 = (t.store.cur.meta.party || []).slice();
    t.handle('party.set', { names: [...new Set([...party0, 'Mira'])] });
    t.handle('char.set', { name: 'Mira', patch: { token: t.pic('tokens', /Hero/i), dark: 60, color: '#6cc3ff' } });
    const id = add(t, 9, 5);
    t.handle('layer.update', { mapId: t.L().id, id, player: 'Mira' });
    const mira = () => (t.g(`(Play.state().chars || []).find((c) => c.name === 'Mira')`));
    try {
      await t.until(() => t.rect(`.sv-token[data-id="${id}"]`), 3000, 'the token');
      t.gm().webContents.focus();
      await t.key('V');
      await t.clickSel(`.sv-token[data-id="${id}"]`);
      await t.until(() => t.g(`!!document.querySelector('#token-sheet.on .ts-dot')`), 3000, 'a player\'s sheet');
      t.eq(await t.text('#token-sheet .ts-namebtn b'), 'Mira', 'their name');
      t.eq(await t.g(`[...document.querySelectorAll('#token-sheet .ts-bar')].map((b) => b.classList[1])`), ['ts-name', 'ts-parts'], 'two rows: the name, the parts');
      t.eq(await t.g(`[...document.querySelectorAll('#token-sheet .ts-part')].map((b) => b.textContent.trim().replace(/^(In turn|Turn \\d+)$/, 'Turn'))`), ['Sight', 'Light', '60 ft', 'Conditions', 'Medium', 'Turn'], 'sight, the light they carry, their darkvision (YE6: from the character card), conditions, size, turn');
      // the rows: at the token's edge, both from the same line, no big picture of the token
      await t.sleep(1000); // (once they have slid out)
      const geo = await t.g(`(() => { const tk = document.querySelector('.sv-token[data-id="${id}"] .sv-token-pic').getBoundingClientRect(); const bs = [...document.querySelectorAll('#token-sheet .ts-bar')].map((b) => b.getBoundingClientRect()); return { gap: Math.round(bs[0].left - tk.right), lefts: [...new Set(bs.map((b) => Math.round(b.left)))], ring: !!document.querySelector('#token-sheet img, .ts-ring') }; })()`);
      t.ok(Math.abs(geo.gap) <= 2 && geo.lefts.length === 1 && !geo.ring, 'at the token\'s edge, one start, no ring', geo);
      // Ctrl + wheel turns it
      const r0 = tok(t, id).rotation || 0; const tr = await t.rect(`.sv-token[data-id="${id}"]`);
      t.gm().webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(tr.cx), y: Math.round(tr.cy), deltaX: 0, deltaY: -120, modifiers: ['control'] });
      await t.until(() => (tok(t, id).rotation || 0) !== r0, 3000, 'Ctrl + wheel turns the token');
      t.eq(Math.abs(((tok(t, id).rotation - r0) % 360 + 360) % 360 - 180), 165, 'by 15°', tok(t, id).rotation);
      const eye0 = (await mira()).eye;
      await fold(t, 'sight');
      await t.clickSel('#token-sheet .ts-fold-sight .tsf-row');
      await t.until(async () => (await mira()).eye === !eye0, 3000, 'the switch under Sight switches it');
      await t.clickSel('#token-sheet .ts-fold-sight .tsf-row');
      await t.until(async () => (await mira()).eye === eye0, 3000, 'and back');
      // Light: the carried lights as tiles; one click sets it on the character
      await fold(t, 'light');
      t.ok(!(await t.rect('#token-sheet .ts-fold-sight')), 'one part at a time');
      await t.clickSel('#token-sheet .ts-fold-light .tsf-tile[data-v="torch"]');
      await t.until(async () => (await mira()).carry === 'torch', 3000, 'Torch carried');
      await t.until(async () => (await t.text('#token-sheet .ts-p-light span')) === 'Torch', 3000, 'the part says Torch');
      await t.clickSel('#token-sheet .ts-fold-light .tsf-tile[data-v="none"]');
      await t.until(async () => (await mira()).carry === 'none', 3000, 'no light again');
      // Vision: darkvision tiles
      await fold(t, 'vision');
      await t.clickSel('#token-sheet .ts-fold-vision .tsf-tile[data-v="120"]');
      await t.until(async () => (await mira()).dark === 120, 3000, 'darkvision 120 ft');
      await t.clickSel('#token-sheet .ts-fold-vision .tsf-tile[data-v="60"]');
      await t.until(async () => (await mira()).dark === 60, 3000, 'and 60 again');
      await t.key('Escape');
      const items = await bigList(t, id);
      for (const want of ['Phone', 'Character card', 'Vision', 'Sight']) t.ok(items.some((x) => x.startsWith(want)), `a player's list has ${want}`, items);
      for (const not of ['Duplicate', 'Armour class', 'Not a player token']) t.ok(!items.some((x) => x.startsWith(not)), `no ${not} (a player's AC: on the card; not a player: the name part)`, items);
      await t.key('Escape');
      await t.until(async () => !(await t.rect('#tok-grid')), 2000, 'Esc closes the list');
      await t.clickSel(`.sv-token[data-id="${id}"]`);
      await fold(t, 'name');
      const nm = await t.g(`[...document.querySelectorAll('#token-sheet .ts-fold-name button')].map((b) => b.textContent)`);
      t.ok(nm.some((x) => x.startsWith('Not a player token')) && nm.some((x) => x.startsWith('Rename')), 'the name part: rename, name tag, not a player token', nm);
      await t.key('Escape');
    } finally {
      t.handle('layer.remove', { mapId: t.L().id, id });
      t.handle('party.set', { names: party0 });
    }
  });

  // (11 Dec 2026, Glinn: "Player tokens -> Normal and battlemode -> a second token on the character card -> during
  // initiative changes to the combat token") the Map token's Fight picture: the screens show it from Start fight to the
  // end of the fight (a flip, the same token), the map keeps the normal picture; the sheet switches it by hand
  // (Glinn, 14 Dec 2026) the character card sets each token picture's middle and ring, beside Normal and Fight
  area.quick('the character card: Normal and Fight each open Middle and ring for their own picture', async (t) => {
    const party0 = (t.store.cur.meta.party || []).slice();
    t.handle('party.set', { names: [...new Set([...party0, 'Mira'])] });
    const hero = t.pic('tokens', /Hero/i); const fightPic = t.pic('portraits', /captain/i);
    t.handle('char.set', { name: 'Mira', patch: { token: hero, fight: fightPic } });
    const library = require('../../library');
    try {
      await t.until(() => t.g(`!!(Play.state().chars || []).find((c) => c.name === 'Mira' && c.token && c.fight)`), 3000, 'Mira with both pictures');
      await t.g(`(Characters.openEditor({ state: () => Play.state(), name: 'Mira' }), true)`);
      await t.until(() => t.rect('.ch-dlg .ch-look.token .ch-look-ring'), 3000, 'the card with the ring button on Normal');
      t.eq(await t.g(`[...document.querySelectorAll('.ch-dlg .ch-look-ring')].map((b) => b.getAttribute('aria-label'))`), ['Normal: middle and ring', 'Fight: middle and ring'], 'one on each picture');
      await t.clickSel('.ch-dlg .ch-look.fight .ch-look-ring');
      await t.until(() => t.rect('.tring-dlg .tring-stage'), 3000, 'the pop-up for the fight picture');
      await t.clickText('.tring-dlg .tring-btns .btn', 'Find the ring');
      await t.sleep(400);
      await t.clickText('.tring-dlg .tring-foot .btn', 'Done');
      await t.until(async () => !(await t.rect('.tring-dlg')), 3000, 'Done to close the pop-up');
      t.ok(await t.rect('.ch-dlg'), 'the card is still open behind it');
      t.eq(library.ringOf(hero), null, 'the normal picture is untouched');
    } finally {
      await t.key('Escape'); await t.sleep(150); await t.key('Escape');
      await t.g(`window.ts.library('ring', { path: ${JSON.stringify(fightPic)}, ring: null })`);
      t.handle('char.set', { name: 'Mira', patch: { token: null, fight: null } });
      t.handle('party.set', { names: party0 });
    }
  });

  area.quick('a player\'s fight picture: from Start fight to its end on both screens, the map keeps its picture; Normal and Fight by hand', async (t) => {
    const party0 = (t.store.cur.meta.party || []).slice();
    t.handle('party.set', { names: [...new Set([...party0, 'Mira'])] });
    const hero = t.pic('tokens', /Hero/i); const fightPic = t.pic('portraits', /captain/i);
    t.handle('char.set', { name: 'Mira', patch: { token: hero, fight: fightPic, color: '#6cc3ff' } });
    const m = t.L(); const s = m.grid.size;
    const id = t.handle('layer.add', { mapId: m.id, path: hero, role: 'token', x: 9.5 * s, y: 5.5 * s, size: 1 }).selected;
    const gmPic = () => t.g(`(() => { const e = document.querySelector('.sv-token[data-id="${id}"] img'); return e ? decodeURIComponent(e.src.split('/').pop()) : null; })()`);
    const tvPic = () => t.t(`(() => { const e = document.querySelector('.sv-token[data-id="${id}"] img'); return e ? decodeURIComponent(e.src.split('/').pop()) : null; })()`);
    const both = async (re, what) => { await t.until(async () => re.test((await gmPic()) || '') && re.test((await tvPic()) || ''), 4000, what); };
    const look = () => (t.L().layers.find((l) => l.id === id) || {}).look || null;
    try {
      await both(/Hero/i, 'the normal picture on both screens');
      t.eq(await t.g(`[...document.querySelectorAll('#token-sheet .ts-p-look')].length`), 0, 'no sheet open yet');
      await t.t(`document.querySelector('.sv-token[data-id="${id}"]').dataset.k = 'same'`);
      t.handle('init.start', { mapId: m.id, list: [{ name: 'Mira', init: 15, pc: true }, { name: 'Goblin', init: 12 }] });
      await both(/captain/i, 'Start fight: the fight picture on both screens');
      t.eq(await t.t(`document.querySelector('.sv-token[data-id="${id}"]').dataset.k`), 'same', 'the same token turned over (not made anew)');
      t.ok(/Hero/i.test(t.L().layers.find((l) => l.id === id).path), 'the map keeps the normal picture');
      await t.cmd('layer.update', { mapId: m.id, id, x: 10.5 * s, soft: true }); await t.sleep(150);
      t.ok(/captain/i.test((await tvPic()) || ''), 'a move in the hand keeps it', await tvPic());
      await t.settle();
      t.gm().webContents.focus();
      await t.key('V');
      await t.clickSel(`.sv-token[data-id="${id}"]`);
      await t.until(() => t.g(`!!document.querySelector('#token-sheet.on .ts-p-look')`), 3000, 'the sheet: its look');
      t.eq(await t.g(`(() => { const b = document.querySelector('#token-sheet .ts-p-look'); return b.textContent.trim() + (b.classList.contains('on') ? '*' : ''); })()`), 'Fight*', 'its look part: Fight, lit');
      await t.clickSel('#token-sheet .ts-p-look'); // (one click: the other look)
      await both(/Hero/i, 'Normal by hand in the fight');
      t.handle('init.end', {});
      await t.until(() => look() === null, 3000, 'The fight is over: the hand\'s choice is gone');
      await both(/Hero/i, 'and the normal picture');
      await t.until(async () => (await t.text('#token-sheet.on .ts-p-look span')) === 'Normal', 3000, 'the sheet still open, Normal');
      await t.clickSel('#token-sheet .ts-p-look');
      await both(/captain/i, 'Fight by hand, without a fight');
      t.handle('init.start', { mapId: m.id, list: [{ name: 'Mira', init: 15, pc: true }] });
      await t.until(() => look() === null, 3000, 'Start fight clears the hand\'s choice');
      t.handle('init.end', {});
      await both(/Hero/i, 'and its end brings the normal picture');
      t.handle('char.set', { name: 'Mira', patch: { fight: null } });
      await t.key('Escape');
    } finally {
      if (t.state.init) t.handle('init.end', {});
      t.handle('layer.remove', { mapId: t.L().id, id });
      t.handle('char.set', { name: 'Mira', patch: { fight: null } });
      t.handle('party.set', { names: party0 });
    }
  });

  // YD27 (UX audit, 12 Dec 2026): the conditions picker takes the keyboard (a letter jumps, Enter sets) and has a Clear;
  // a chosen chip wears its condition's colour, as on the sheet
  area.quick('the conditions picker: a letter and Enter set a condition, Clear empties the token', async (t) => {
    const id = add(t, 5, 6);
    try {
      await t.until(() => t.rect(`.sv-token[data-id="${id}"]`), 3000, 'the token on the GM screen');
      t.gm().webContents.focus();
      await t.key('V');
      await t.clickSel(`.sv-token[data-id="${id}"]`);
      await t.until(() => t.rect('#token-sheet.on .ts-p-conds'), 3000, 'the conditions part');
      await fold(t, 'conds');
      await t.sleep(200);
      await t.key('P');
      await t.key('Enter');
      await t.until(() => JSON.stringify(tok(t, id).cond || []) === '["Paralyzed"]', 3000, 'P, Enter: Paralyzed on');
      t.ok(await t.g(`!!document.querySelector('.ts-fold-conds .cond-chip.on.c-paralyzed')`), 'the chosen chip has its condition\'s class');
      await t.until(async () => (await t.text('#token-sheet .ts-p-conds span')) === 'Paralyzed', 3000, 'the part says Paralyzed');
      t.ok(await t.g(`(() => { const a = getComputedStyle(document.querySelector('.ts-fold-conds .cond-chip.c-paralyzed')).color; const b = getComputedStyle(document.querySelector('#token-sheet .ts-p-conds span')).color; return a === b; })()`), 'the same colour in the list and on its part');
      await t.clickText('#token-sheet .ts-fold-conds .tsf-btn', 'Clear');
      await t.until(() => !(tok(t, id).cond || []).length, 3000, 'Clear: no conditions');
      await t.key('Escape');
    } finally {
      t.handle('layer.remove', { mapId: t.L().id, id });
    }
  });

  // (review 14 Dec 2026, Glinn: "under conditions, we should separate into buffs and debuffs") two headings over two
  // grids, each A to Z; Pathfinder the same with its five buffs; Cyberpunk RED one list without headings. Every condition
  // of every game has its look on both screens, and a new buff and Burning show on the GM screen and the TV
  area.quick('Buffs and Debuffs: two headings in the conditions list (D&D, Pathfinder), none under Cyberpunk RED; every condition has a look; Flying and Burning on GM and TV', async (t) => {
    const id = add(t, 5, 6); const rules0 = t.settings.rules;
    const game = async (r) => { await t.g(`window.ts.settings({ rules: ${JSON.stringify(r)} })`); await t.sleep(400); };
    const open = async () => {
      await t.key('Escape'); await t.sleep(150);
      await t.clickSel(`.sv-token[data-id="${id}"]`);
      await t.until(() => t.rect('#token-sheet.on .ts-p-conds'), 3000, 'the conditions part');
      await fold(t, 'conds');
      await t.sleep(450);
      return t.g(`[...document.querySelectorAll('.ts-fold-conds .tc-conds > .cond-sub, .ts-fold-conds .tc-conds > .cond-grid')].map((e) => e.classList.contains('cond-sub') ? e.textContent : [...e.querySelectorAll('.cond-chip')].map((b) => b.dataset.v))`);
    };
    const DEBUFFS_DND = ['Blinded', 'Burning', 'Charmed', 'Cursed', 'Deafened', 'Exhausted', 'Frightened', 'Grappled', 'Hexed', 'Incapacitated', 'Marked', 'Paralyzed', 'Petrified', 'Poisoned', 'Prone', 'Restrained', 'Sleeping', 'Slowed', 'Stunned', 'Unconscious'];
    const BUFFS_DND = ['Blessed', 'Concentrating', 'Dodging', 'Enlarged', 'Flying', 'Hasted', 'Heroic', 'Hidden', 'Inspired', 'Invisible', 'Protected', 'Rage', 'Shielded'];
    try {
      await t.until(() => t.rect(`.sv-token[data-id="${id}"]`), 3000, 'the token on the GM screen');
      t.gm().webContents.focus();
      await t.key('V');
      for (const r of ['dnd2014', 'dnd2024']) {
        await game(r);
        t.eq(await open(), ['Debuffs', DEBUFFS_DND, 'Buffs', BUFFS_DND], `${r}: Debuffs (20, Sleeping new) and Buffs (13), each A to Z`);
      }
      t.eq(await t.g(`[...document.querySelectorAll('.ts-fold-conds .cond-grid')].map((g) => getComputedStyle(g).gridTemplateColumns.split(' ').length)`), [4, 4], 'four columns in each grid');
      // the keyboard runs over both grids: B jumps from Blinded (the first) to Burning, and on into the buffs to Blessed
      await t.key('B');
      t.eq(await t.g(`document.activeElement.dataset.v`), 'Burning', 'a letter goes to the next condition, across the headings');
      await t.key('B');
      t.eq(await t.g(`document.activeElement.dataset.v`), 'Blessed', 'and on into the buffs');
      await game('pf2');
      const pf = await open();
      t.eq([pf[0], pf[2], pf[3]], ['Debuffs', 'Buffs', ['Concealed', 'Hidden', 'Invisible', 'Quickened', 'Rage']], 'Pathfinder: the same headings, its five buffs');
      t.eq(pf[1].length, 28, 'and its 28 debuffs');
      await game('cpred');
      const red = await open();
      t.eq(red.length, 1, 'Cyberpunk RED: one grid, no headings');
      t.eq(red[0], await t.g(`FXDATA.condsFor('cpred')`), 'its 19 as before');
      await t.key('Escape');
      // every condition of every game has its drawing, on both screens; Hasted is Quickened's, On fire is Burning's
      const all = `['dnd2014', 'pf2', 'cpred'].flatMap((r) => FXDATA.condsFor(r))`;
      t.eq(await t.g(`${all}.filter((c) => !COND_FX[c])`), [], 'every condition has its look on the GM screen');
      t.eq(await t.t(`${all}.filter((c) => !COND_FX[c])`), [], 'and on the TV');
      t.ok(await t.g(`COND_FX.Hasted === COND_FX.Quickened && COND_FX['On fire'] === COND_FX.Burning && !/cd-flame/.test(COND_FX.Burning.html)`), 'Hasted wears Quickened\'s look; On fire and Burning the new fire, no drawn flames');
      // (review 14 Dec 2026, page 27) D&D's Unconscious and Pathfinder's Dying wear Mortally wounded's look, Sleeping the old
      // Unconscious (Z's); the painted pictures and the skull every look names are on disk
      t.ok(await t.g(`COND_FX.Unconscious === COND_FX['Mortally wounded'] && COND_FX.Dying.html === COND_FX['Mortally wounded'].html && /cd-z/.test(COND_FX.Sleeping.html) && COND_RULES.cpred.Unconscious === COND_RULES.pf2.Unconscious && !/cd-z/.test(COND_RULES.cpred.Unconscious.html)`),
        'Unconscious (D&D) and Dying wear Mortally wounded\'s look; Sleeping the Z\'s; Cyberpunk RED and Pathfinder their own Unconscious');
      const hrefs = await t.g(`[...new Set([...Object.values(COND_FX), ...Object.values(COND_RULES).flatMap((o) => Object.values(o))].flatMap((L) => [...((L.html || '') + (L.under || '')).matchAll(/href="([^"]+)"/g)].map((m) => m[1])))]`);
      const fs = require('fs'); const path = require('path');
      t.eq(hrefs.filter((h) => !fs.existsSync(path.join(__dirname, '..', '..', 'renderer', h))), [], `every picture a look names is on disk (${hrefs.length}: ${hrefs.join(', ')})`);
      t.ok(hrefs.length >= 10, 'the nine painted pictures and the skull', hrefs.length);
      // a new buff and Burning on a token: on the GM screen and the TV
      await game(rules0 || 'dnd2014');
      t.handle('layer.update', { mapId: t.L().id, id, cond: ['Flying', 'Burning'] });
      const look = `(() => { const e = document.querySelector('.sv-token[data-id="${id}"]'); const b = document.querySelector('.sv-token[data-id="${id}"]'); return e && b && { fly: e.classList.contains('cd-fly'), heat: e.classList.contains('cd-heat'), shade: e.querySelectorAll('.sv-conds-under circle[fill="url(#cd-shade)"]').length, sheet: b.querySelectorAll('.sv-conds:not(.sv-conds-under) .cd-fsheet').length, lick: b.querySelectorAll('.sv-conds:not(.sv-conds-under) .cd-lick').length, glow: b.querySelectorAll('.sv-conds:not(.sv-conds-under) .cd-burnglow').length, ember: b.querySelectorAll('.sv-conds:not(.sv-conds-under) .cd-ember').length, smoke: b.querySelectorAll('.sv-conds:not(.sv-conds-under) .cd-smoke').length, ring: b.querySelectorAll('.sv-conds:not(.sv-conds-under) circle[fill="url(#cd-burn)"]').length }; })()`;
      const want = (v) => v && v.fly && v.heat && v.shade === 1 && v.sheet === 3 && v.lick === 10 && v.glow === 2 && v.ember === 6 && v.smoke === 3 && v.ring === 0;
      t.ok(want(await t.until(async () => { const v = await t.g(look); return want(v) && v; }, 3000, 'Flying and Burning on the GM screen')), 'Flying lifts the token over its shadow; Burning (second pass): three flame sheets rising from the bottom, 10 licks, 6 embers, 3 smoke puffs, no ring (GM screen)');
      const tvLook = look.split('document.querySelector(\'.sv-').join('document.querySelector(\'.tv-layer.shown .sv-');
      t.ok(want(await t.until(async () => { const v = await t.t(tvLook); return want(v) && v; }, 3000, 'Flying and Burning on the TV')), 'and on the TV');
      // (review 14 Dec 2026) one name, a look by the game on: Unconscious knocked out and bloodied under D&D, greyed under
      // Cyberpunk RED, on both screens; a painted picture (Grappled) shows as a picture on both
      t.handle('layer.update', { mapId: t.L().id, id, cond: ['Unconscious', 'Grappled'] });
      const ko = (q) => `(() => { const e = document.querySelector('${q}.sv-token[data-id="${id}"]'); const b = document.querySelector('${q}.sv-token[data-id="${id}"]'); return e && b && [e.classList.contains('cd-dark'), e.classList.contains('cd-grey'), b.querySelectorAll('.sv-conds:not(.sv-conds-under) image[href="looks/conds/grappled.webp"]').length]; })()`;
      for (const [r, want2, say] of [['dnd2014', [true, false, 1], 'D&D: Unconscious bloodied (Mortally wounded\'s darkening), the painted hands'], ['cpred', [false, true, 1], 'Cyberpunk RED: Unconscious greyed']]) {
        await game(r);
        t.eq(await t.until(async () => { const v = await t.g(ko('')); return JSON.stringify(v) === JSON.stringify(want2) && v; }, 3000, `${r} on the GM screen`), want2, `${say} (GM screen)`);
        t.eq(await t.until(async () => { const v = await t.t(ko('.tv-layer.shown ')); return JSON.stringify(v) === JSON.stringify(want2) && v; }, 3000, `${r} on the TV`), want2, `${say} (TV)`);
      }
    } finally {
      await t.key('Escape');
      await t.g(`window.ts.settings({ rules: ${JSON.stringify(rules0 || 'dnd2014')} })`);
      t.handle('layer.remove', { mapId: t.L().id, id });
    }
  });

  // (review 14 Dec 2026, point 21) a token's own middle and ring. The check's own token: a solid disc low and right of the
  // picture's middle (cx 0.6, cy 0.62, r 0.25 of its 400 px), a ring round it, and a thin axe reaching far out to the
  // upper left (the shape of Glinn's barbarian; not his picture)
  const ringPic = async (t) => {
    const fs = require('fs'); const path = require('path'); const library = require('../../library');
    const file = path.join(library.root, 'Tokens', 'Ring test.png');
    if (!fs.existsSync(file)) {
      const url = await t.g(`(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 400; const g = c.getContext('2d');
        g.strokeStyle = '#6b4a2a'; g.lineWidth = 9; g.lineCap = 'round'; g.beginPath(); g.moveTo(230, 240); g.lineTo(40, 40); g.stroke();
        g.fillStyle = '#c8ccd2'; g.beginPath(); g.moveTo(30, 18); g.quadraticCurveTo(92, 30, 96, 82); g.lineTo(62, 62); g.lineTo(24, 70); g.quadraticCurveTo(10, 40, 30, 18); g.fill();
        g.fillStyle = '#7a2e1e'; g.beginPath(); g.arc(240, 248, 100, 0, Math.PI * 2); g.fill();
        for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; g.beginPath(); g.moveTo(240 + Math.cos(a - 0.12) * 98, 248 + Math.sin(a - 0.12) * 98); g.lineTo(240 + Math.cos(a) * 112, 248 + Math.sin(a) * 112); g.lineTo(240 + Math.cos(a + 0.12) * 98, 248 + Math.sin(a + 0.12) * 98); g.fill(); }
        g.strokeStyle = '#e0b860'; g.lineWidth = 8; g.beginPath(); g.arc(240, 248, 94, 0, Math.PI * 2); g.stroke();
        g.fillStyle = '#e8c9a0'; g.beginPath(); g.arc(240, 236, 44, 0, Math.PI * 2); g.fill(); g.fillStyle = '#3a2a1e'; g.fillRect(218, 226, 12, 6); g.fillRect(250, 226, 12, 6);
        return c.toDataURL('image/png'); })()`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
      library.listDirty();
    }
    return file;
  };
  area.quick('a token\'s own ring: Find the ring lands on its disc; with the ring set it fills the token\'s squares, the select ring and a condition sit on it, on both screens; no ring: as before', async (t) => {
    const file = await ringPic(t);
    const library = require('../../library');
    const P = JSON.stringify(file);
    // Find the ring, from the picture itself
    const R = await t.g(`new Promise((ok) => { const im = new Image(); im.onload = () => ok(TokenRing.find(im)); im.onerror = () => ok('no picture'); im.src = UI.pathToUrl(${P}); })`);
    t.ok(R && typeof R === 'object', 'Find the ring finds a ring', R);
    t.near(R.cx, 0.6, 0.02, 'its middle across'); t.near(R.cy, 0.62, 0.02, 'its middle down'); t.near(R.r, 0.25, 0.02, 'its radius (the disc, not the axe)');
    const m = t.L(); const s = m.grid.size;
    const id = t.handle('layer.add', { mapId: m.id, path: file, role: 'token', x: 6.5 * s, y: 6.5 * s, size: 1 }).selected;
    const geo = (q) => `(() => { const e = document.querySelector('${q}.sv-token[data-id="${id}"]'); if (!e) return null; const b = e.querySelector('.sv-token-pic'); const im = b && b.querySelector('img'); const tb = document.querySelector('${q}.sv-token[data-id="${id}"]'); if (!im || !im.naturalWidth) return null;
      const r = (x) => { const k = x.getBoundingClientRect(); return { x: k.left, y: k.top, w: k.width, h: k.height }; }; return { tok: r(e), box: r(b), img: r(im), tag: tb && r(tb), pos: im.style.position, ringK: e.style.getPropertyValue('--ring-k'), conds: tb ? tb.querySelectorAll('.sv-conds:not(.sv-conds-under) .cd-ov').length : 0, under: e.querySelector('.sv-conds-under') ? r(e.querySelector('.sv-conds-under')) : null, rage: e.classList.contains('cd-rage') }; })()`;
    const tv = '.tv-layer.shown ';
    try {
      // no ring: the picture is its box, a Medium's box as big as Options → Tokens draws it (130 % of its square)
      const a = await t.until(() => t.g(geo('')), 4000, 'the token on the GM screen');
      t.ok(!a.pos && Math.abs(a.img.w - a.box.w) < 1 && Math.abs(a.box.w / a.tok.w - 1.3) < 0.02, 'no ring: the whole picture in its box, 1.3 squares, as always', a);
      // set: every screen draws it so the ring fills the squares, its middle on the token's middle; the axe hangs out
      t.ok(await t.g(`window.ts.library('ring', { path: ${P}, ring: ${JSON.stringify(R)} })`), 'the ring is kept');
      t.eq(library.ringOf(file), R, 'kept with the picture in the library');
      t.handle('layer.update', { mapId: m.id, id, cond: ['Rage'] });
      const fits = (g) => g && g.pos === 'absolute' && Math.abs(g.box.w - g.tok.w) < 1 && Math.abs(g.img.w - g.tok.w / (2 * R.r)) < 1.5
        && Math.abs(g.img.x + R.cx * g.img.w - (g.tok.x + g.tok.w / 2)) < 1.5 && Math.abs(g.img.y + R.cy * g.img.h - (g.tok.y + g.tok.h / 2)) < 1.5
        && g.tag && Math.abs(g.tag.w - g.tok.w) < 1 && Math.abs(g.tag.x - g.tok.x) < 1 && g.rage && g.under && Math.abs(g.under.w - g.tok.w) < 1;
      const b = await t.until(async () => { const g = await t.g(geo('')); return fits(g) && g; }, 4000, 'the ring to fill the token (GM screen)');
      t.ok(b.img.x < b.tok.x - b.tok.w * 0.5 && b.img.y < b.tok.y - b.tok.w * 0.5, 'the axe hangs out over the squares to the upper left', b);
      t.eq(b.ringK, '1', 'the select ring goes round the ring (the token\'s squares)');
      await t.until(async () => fits(await t.t(geo(tv))), 4000, 'the ring to fill the token on the TV');
      // the wet floor's cut and every copy: a second token of the same picture has it at once
      const id2 = t.handle('layer.add', { mapId: m.id, path: file, role: 'token', x: 8.5 * s, y: 6.5 * s, size: 2 }).selected;
      await t.until(() => t.g(`(() => { const l = Play.state().map.layers.find((x) => x.id === ${JSON.stringify(id2)}); return !!(l && l.ring && l.ring.r === ${R.r}); })()`), 4000, 'the copy to have the ring');
      t.handle('layer.remove', { mapId: m.id, id: id2 });
      t.ok(!JSON.stringify(t.L().layers.find((x) => x.id === id)).includes('"ring"'), 'the ring is not saved with the map');
      // Whole picture: back as it was
      await t.g(`window.ts.library('ring', { path: ${P}, ring: null })`);
      const c = await t.until(async () => { const g = await t.g(geo('')); return g && !g.pos && g; }, 4000, 'the ring to go');
      t.ok(Math.abs(c.img.w - c.box.w) < 1 && Math.abs(c.box.w / c.tok.w - 1.3) < 0.02, 'Whole picture: as before', c);
      t.eq(library.ringOf(file), null, 'nothing kept');
    } finally {
      await t.g(`window.ts.library('ring', { path: ${P}, ring: null })`);
      t.handle('layer.remove', { mapId: m.id, id });
    }
  });

  area.quick('a token\'s own ring: the pop-up from the Library and the sheet\'s More; dragging, the grip, Find the ring and Whole picture save as you go', async (t) => {
    const file = await ringPic(t);
    const library = require('../../library');
    const P = JSON.stringify(file);
    const m = t.L(); const s = m.grid.size;
    const id = t.handle('layer.add', { mapId: m.id, path: file, role: 'token', x: 5.5 * s, y: 7.5 * s, size: 1 }).selected;
    try {
      await t.until(() => t.rect(`.sv-token[data-id="${id}"]`), 3000, 'the token on the GM screen');
      t.gm().webContents.focus();
      await t.key('V');
      const items = await bigList(t, id);
      t.ok(items.some((x) => /Middle and ring/.test(x)), 'the right-click list has Middle and ring', items);
      await tile(t, 'Middle and ring');
      await t.until(() => t.rect('.ts-card-ring .tring-stage'), 3000, 'the pop-up');
      t.eq(await t.g(`[...document.querySelectorAll('.ts-card-ring .tring-btns .btn')].map((b) => b.textContent)`), ['Find the ring', 'Whole picture'], 'two buttons');
      t.ok(await t.g(`!!document.querySelector('.ts-card-ring .tring-prev .tring-prev-tok img')`), 'a small preview on a grid square');
      // Find the ring saves it
      await t.clickText('.ts-card-ring .tring-btns .btn', 'Find the ring');
      await t.until(() => library.ringOf(file), 3000, 'the ring to be saved');
      const r0 = library.ringOf(file);
      t.near(r0.cx, 0.6, 0.02, 'found: across'); t.near(r0.r, 0.25, 0.02, 'found: radius');
      // drag the ring 10 % right; then its grip outward
      const st = await t.rect('.ts-card-ring .tring-stage');
      await t.drag({ x: st.x + r0.cx * st.w, y: st.y + r0.cy * st.h }, { x: st.x + (r0.cx + 0.1) * st.w, y: st.y + r0.cy * st.h }, 6);
      await t.until(() => { const v = library.ringOf(file); return v && Math.abs(v.cx - (r0.cx + 0.1)) < 0.01; }, 3000, 'the dragged ring to be saved');
      const gp = await t.rect('.ts-card-ring .tring-grip');
      await t.drag({ x: gp.cx, y: gp.cy }, { x: gp.cx + 0.05 * st.w, y: gp.cy + 0.05 * st.h }, 6);
      await t.until(() => { const v = library.ringOf(file); return v && v.r > r0.r + 0.05; }, 3000, 'the grip to size it');
      // Ctrl Z in the pop-up: a step back
      await t.key('Z', ['control']);
      await t.until(() => { const v = library.ringOf(file); return v && Math.abs(v.r - r0.r) < 0.005; }, 3000, 'Ctrl Z to take the size back');
      // arrow keys nudge it
      await t.clickSel('.ts-card-ring .tring-mid').catch(() => {});
      await t.g(`document.querySelector('.ts-card-ring .tring-stage').focus()`);
      const before = library.ringOf(file).cy;
      await t.key('Down');
      await t.until(() => library.ringOf(file).cy > before + 0.003, 3000, 'the arrow key to nudge it');
      // the token on the map follows
      await t.until(() => t.g(`(() => { const l = Play.state().map.layers.find((x) => x.id === ${JSON.stringify(id)}); return !!(l && l.ring && Math.abs(l.ring.cy - ${before} - 0.005) < 0.002); })()`), 3000, 'the token on the map to follow');
      // Whole picture: no ring
      await t.clickText('.ts-card-ring .tring-btns .btn', 'Whole picture');
      await t.until(() => library.ringOf(file) === null, 3000, 'Whole picture to clear it');
      // Done settles it, and so does Enter (Glinn, 14 Dec 2026: "how do I confirm? I click enter, nothing happens")
      t.ok(!(await t.g(`!!document.querySelector('.ts-card-ring .tring-foot')`)), 'beside the sheet: no Done, it saves as you go (audit TOKEN-11)');
      await t.clickText('.ts-card-ring .tring-btns .btn', 'Find the ring');
      await t.until(() => !!library.ringOf(file), 3000, 'Find the ring to save again');
      await t.g(`document.querySelector('.ts-card-ring .tring-stage').focus()`);
      await t.key('Enter');
      await t.until(async () => !(await t.rect('.ts-card-ring')), 3000, 'Enter to close the card');
      t.ok(!!library.ringOf(file), 'Enter keeps the ring');
      // (Esc closes it too)
      await t.g(`(TokenRing.open({ path: ${P}, kind: 'image' }), true)`);
      await t.until(() => t.rect('.tring-dlg .tring-stage'), 3000, 'the pop-up again');
      await t.key('Escape');
      await t.until(async () => !(await t.rect('.tring-dlg')), 3000, 'the pop-up to close');
      // the Library's right-click menu on a token picture has it too
      t.ok(await t.g(`(() => { const s = document.querySelector('script[src="token-ring.js"]'); return !!s && typeof TokenRing.open === 'function'; })()`), 'the pop-up is there for the Library');
      const fs = require('fs'); const src = fs.readFileSync(require('path').join(__dirname, '..', '..', 'renderer', 'library-drawer.js'), 'utf8');
      t.ok(/Middle and ring/.test(src) && /it\.cat === 'tokens' \|\| it\.cat === 'party'/.test(src), 'the Library\'s menu names it for token and Party pictures');
    } finally {
      await t.key('Escape');
      await t.g(`window.ts.library('ring', { path: ${P}, ring: null })`);
      t.handle('layer.remove', { mapId: m.id, id });
    }
  });

  // YD26: a token at the right edge of the window keeps its whole sheet on screen
  area.quick('a token at the right edge keeps its whole sheet inside the window', async (t) => {
    const id = add(t, 3, 3);
    try {
      await t.until(() => t.rect(`.sv-token[data-id="${id}"]`), 3000, 'the token on the GM screen');
      t.gm().webContents.focus();
      await t.key('V');
      await t.clickSel(`.sv-token[data-id="${id}"]`);
      await t.until(() => t.g(`!!document.querySelector('#token-sheet.on')`), 3000, 'the token sheet');
      for (const side of ['right', 'left']) {
        const l = tok(t, id);
        await t.g(`(() => { const v = Play.view(); const st = document.getElementById('token-sheet').parentElement.getBoundingClientRect(); const q = v.mapToScreen(${l.x}, ${l.y}); v.panBy((${side === 'right'} ? st.right - 30 : st.left + 30) - q.x, 0); })()`);
        await t.sleep(900);
        const out = await t.g(`(() => { const st = document.getElementById('token-sheet').parentElement.getBoundingClientRect(); return [...document.querySelectorAll('#token-sheet .ts-bar')].map((b) => b.getBoundingClientRect()).filter((r) => r.left < st.left - 1 || r.right > st.right + 1).length; })()`);
        t.eq(out, 0, `token at the ${side} edge: no line of its sheet outside the window`);
      }
      await t.key('Escape');
    } finally {
      t.handle('layer.remove', { mapId: t.L().id, id });
    }
  });

  // YD10.9: Esc tucks the sheet back (0.2 s, all bars at once) instead of dropping it in one frame; YD27: every
  // condition of every game wears a colour of its own family, the same on the sheet's chip and the picker's chosen one
  area.quick('the sheet tucks back on Esc; every condition of every game has its colour, the same on the sheet and in the picker', async (t) => {
    const id = add(t, 5, 6);
    try {
      await t.until(() => t.rect(`.sv-token[data-id="${id}"]`), 3000, 'the token on the GM screen');
      t.gm().webContents.focus();
      await t.key('V');
      await t.clickSel(`.sv-token[data-id="${id}"]`);
      await t.until(() => t.g(`!!document.querySelector('#token-sheet.on .ts-bars')`), 3000, 'the token sheet');
      await t.sleep(1500);
      await t.key('Escape');
      t.eq(await t.g(`(() => { const s = document.getElementById('token-sheet'); return [s.classList.contains('on'), s.classList.contains('closing'), !!s.querySelector('.ts-bar'), getComputedStyle(s.querySelector('.ts-bar')).animationName]; })()`),
        [false, true, true, 'ts-back'], 'Esc: shut at once (no .on), the bars still there tucking back');
      await t.until(() => t.g(`!document.querySelector('#token-sheet .ts-bar') && !document.querySelector('#token-sheet.closing')`), 1500, 'the bars gone after the tuck');
      const miss = await t.g(`(() => {
        const out = [];
        const plain = document.createElement('button'); plain.className = 'ts-cond'; document.body.append(plain);
        const base = getComputedStyle(plain).color;
        for (const r of ['dnd2014', 'pf2', 'cpred']) for (const c of FXDATA.condsFor(r)) {
          const cls = 'c-' + c.toLowerCase().replace(/[^a-z0-9]+/g, '-');
          const a = document.createElement('button'); a.className = 'ts-cond ' + cls;
          const b = document.createElement('button'); b.className = 'cond-chip on ' + cls;
          document.body.append(a, b);
          const ca = getComputedStyle(a).color; const cb = getComputedStyle(b).color;
          if (ca === base || ca !== cb) out.push(r + ': ' + c);
          a.remove(); b.remove();
        }
        plain.remove(); return out;
      })()`);
      t.eq(miss, [], 'every condition of D&D, Pathfinder and Cyberpunk RED has its colour, the same on the sheet and in the picker');
    } finally {
      t.handle('layer.remove', { mapId: t.L().id, id });
    }
  });

  // YD1, YD11, YD22 (UX audit, 12 Dec 2026): every way in gives the token the Tokens tool would: its own size, Place
  // hidden, snapped; the tool in hand stays in hand and the new token is picked with its sheet open
  area.quick('YD1, YD11: a token from the Ready ring and from the Library is placed as the Tokens panel says (its size, hidden, snapped); the tool in hand stays', async (t) => {
    const gob = t.pic('tokens', /Goblin/i); const P = JSON.stringify(gob);
    const s = t.L().grid.size;
    const ids0 = new Set(t.L().layers.map((l) => l.id));
    const nu = () => t.L().layers.filter((l) => l.role === 'token' && !ids0.has(l.id));
    const was = await t.g(`({ hidden: Play.ui.tok.hidden, size: Play.ui.tok.sizes[${P}] || null, brush: Play.ui.tok.brush })`);
    try {
      await t.g(`(() => { Play.closePop(); Play.ui.tok.brush = null; Play.ui.tok.hidden = true; Play.ui.tok.sizes[${P}] = 'large'; Play.setTool('fog'); })()`);
      await t.sleep(300);
      const v0 = (await t.tvDebug()).tokensVisible;
      const at = { x: 7.3 * s, y: 7.6 * s };
      await t.g(`Play.Drawer.useAt({ cat: 'tokens', path: ${P}, name: 'Goblin' }, ${JSON.stringify(at)})`); // (the right-click wheel's Ready ring)
      await t.until(() => nu().length === 1, 3000, 'the token from the Ready ring');
      const l = nu()[0];
      t.eq([l.size, l.hidden], [2, true], 'Large (the size this picture was last placed at) and hidden, as the Tokens panel says');
      const want = await t.g(`Geom.snap(Play.state().map.grid, ${at.x}, ${at.y}, 2)`);
      t.ok(Math.abs(l.x - want.x) < 0.01 && Math.abs(l.y - want.y) < 0.01, 'snapped as a 2 × 2', [l.x, l.y, want]);
      await t.sleep(500);
      t.eq((await t.tvDebug()).tokensVisible, v0, 'the TV does not show it');
      t.eq(await t.tool(), 'fog', 'Fog stays in hand (YD11)');
      t.eq(await t.g(`Play.ui.selected`), l.id, 'the new token is picked');
      await t.until(() => t.g(`!!document.querySelector('#token-sheet.on')`), 3000, 'with its sheet open');
      // the Library's drag onto the map: the same (library-drawer's place purpose goes the same way)
      await t.g(`(() => { Play.ui.tok.hidden = false; Play.ui.tok.sizes[${P}] = 'huge'; })()`);
      await t.g(`Play.Drawer.useAt({ cat: 'tokens', path: ${P}, name: 'Goblin' }, { x: ${3.5 * s}, y: ${9.5 * s} })`);
      await t.until(() => nu().length === 2, 3000, 'the second token');
      const l2 = nu().find((x) => x.id !== l.id);
      t.eq([l2.size, l2.hidden], [3, false], 'Huge and seen, as the panel says now');
      t.eq(await t.tool(), 'fog', 'Fog still in hand');
    } finally {
      for (const x of nu()) t.handle('layer.remove', { mapId: t.L().id, id: x.id });
      await t.g(`(() => { Play.ui.tok.brush = ${JSON.stringify(was.brush)}; Play.ui.tok.hidden = ${!!was.hidden}; if (${JSON.stringify(was.size)}) Play.ui.tok.sizes[${P}] = ${JSON.stringify(was.size)}; else delete Play.ui.tok.sizes[${P}]; Play.ui.selected = null; Play.setTool('select'); })()`);
    }
  });
  area.quick('YD22: the size in the Tokens panel follows the token in hand; YD31: the banner names 1 × 1 Small / Medium', async (t) => {
    const ps = [...new Set([t.pic('tokens', /Goblin/i), ...t.lib('tokens').map((x) => x.path)])].slice(0, 2);
    t.ok(ps.length === 2, 'two token pictures in the library', ps);
    const ch = t.store.chapterOf(t.L().id);
    const ready0 = ((ch.ready || {}).tokens || []).slice();
    const was = await t.g(`({ sizes: JSON.parse(JSON.stringify(Play.ui.tok.sizes)), size: Play.ui.tok.size, brush: Play.ui.tok.brush, group: Play.ui.tok.group })`);
    const on = () => t.g(`(document.querySelector('#pop .seg-sizes .seg-btn.on') || {}).dataset?.v || null`);
    const pick = async (i) => {
      await t.until(async () => {
        await t.g(`document.querySelectorAll('#pop .tok-row .tok-pick')[${i}].click()`);
        await t.sleep(200);
        return t.g(`Play.ui.tok.brush && Play.ui.tok.brush.path === ${JSON.stringify(ps[i])}`);
      }, 4000, `token ${i + 1} in hand`);
    };
    try {
      t.handle('ready.set', { chapterId: ch.id, kind: 'tokens', items: ps.map((path) => ({ path })) });
      await t.g(`(() => { for (const p of ${JSON.stringify(ps)}) delete Play.ui.tok.sizes[p]; Play.ui.tok.group = 'ready'; Play.closePop(); Play.setTool('token'); Play.openPop('token'); })()`);
      await t.until(() => t.count('#pop .tok-row .tok-pick').then((n) => n >= 2), 5000, 'the two Ready tokens');
      const def = await t.g(`Play.tokPref('size')`);
      await pick(0);
      t.eq(await on(), def, 'a picture never placed starts at the settings\' size');
      t.ok(/Small \/ Medium|Tiny|Large|Huge|Gargantuan|×/.test(await t.text('#pop .tok-ban .cap')), 'the banner names the size', await t.text('#pop .tok-ban .cap'));
      await t.g(`document.querySelector('#pop .seg-sizes .seg-btn[data-v="large"]').click()`);
      t.eq(await on(), 'large', 'Large for the first');
      await pick(1);
      t.eq(await on(), def, 'the second comes at the settings\' size, not Large');
      await pick(0);
      t.eq(await on(), 'large', 'the first comes back Large');
      await t.g(`document.querySelector('#pop .seg-sizes .seg-btn[data-v="medium"]').click()`);
      t.ok(/Small \/ Medium/.test(await t.text('#pop .tok-ban .cap')), 'Medium reads Small / Medium on the banner (YD31)', await t.text('#pop .tok-ban .cap'));
    } finally {
      t.handle('ready.set', { chapterId: ch.id, kind: 'tokens', items: ready0.map((x) => ({ path: x.path })) });
      await t.g(`(() => { const w = ${JSON.stringify(was)}; Play.ui.tok.sizes = w.sizes; Play.ui.tok.size = w.size; Play.ui.tok.brush = w.brush; Play.ui.tok.group = w.group; Play.closePop(); Play.setTool('select'); })()`);
    }
  });
  area.quick('YD31, YD18: with nothing in hand the hint says Pick a token first; names on two lines; All tokens has a star on each tile', async (t) => {
    const was = await t.g(`Play.ui.tok.brush`);
    try {
      await t.g(`(() => { Play.ui.tok.brush = null; Play.ui.tok.group = 'all'; Play.closePop(); Play.setTool('select'); Play.setTool('token'); Play.openPop('token'); })()`);
      const hint = await t.until(() => t.g(`(() => { const e = document.querySelector('#toolhint'); return e && e.classList.contains('on') ? e.textContent : null; })()`), 3000, 'the tool hint');
      t.ok(/Pick a token first/.test(hint), 'the hint says Pick a token first', hint);
      await t.until(() => t.count('#pop .tok-row .tok-pick').then((n) => n > 0), 5000, 'the tray');
      t.eq(await t.g(`getComputedStyle(document.querySelector('#pop .tok-row .tok-name')).webkitLineClamp`), '2', 'names on two lines');
      await t.g(`document.querySelector('#pop .tok-all').click()`);
      await t.until(() => t.count('.pl-star').then((n) => n > 0), 4000, 'stars on the tiles of All tokens');
    } finally {
      await t.g(`(() => { Play.ui.tok.brush = ${JSON.stringify(was)}; const b = document.querySelector('#pop .tok-all.on'); if (b) b.click(); Play.closePop(); Play.setTool('select'); })()`);
    }
  });
  area.quick('YB2: a big picture without see-through parts dropped on a map that has its picture is guessed a token; on a map without one, the map', async (t) => {
    const fs = require('fs'); const path = require('path'); const library = require('../../library');
    const big = path.join(library.root, 'Tokens', 'Yb2 big picture.jpg'); // (a JPG of 1200 px, no see-through parts)
    const data = await t.g(`(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const g = c.getContext('2d'); g.fillStyle = '#6a4'; g.fillRect(0, 0, 1200, 800); return c.toDataURL('image/jpeg', 0.8); })()`);
    fs.writeFileSync(big, Buffer.from(data.split(',')[1], 'base64'));
    try {
      t.eq(await t.g(`Play._classify(${JSON.stringify(big)}, 'image', 'Big picture.jpg', false)`), 'map', 'no picture on the map yet: it becomes the map');
      t.eq(await t.g(`Play._classify(${JSON.stringify(big)}, 'image', 'Big picture.jpg', true)`), 'token', 'the map has its picture: a token, the toast offers Map picture');
    } finally { fs.rmSync(big, { force: true }); }
  });

  // (Glinn, 14 Dec 2026: "One size bigger") Enlarged makes a token one named size bigger while it is on
  area.quick('Enlarged: a Medium token is 2 × 2 while it is on (on the GM screen too), 1 × 1 on its own square when it is off; a size set by hand meanwhile steps one down; a copy starts at the size from before', async (t) => {
    const id = add(t, 5, 8);
    const s = t.L().grid.size;
    const ids0 = new Set(t.L().layers.map((l) => l.id));
    try {
      const p0 = await t.g(`Geom.snap(Play.state().map.grid, ${tok(t, id).x}, ${tok(t, id).y}, 1)`); // (the demo map's grid has an origin of its own)
      t.handle('layer.update', { mapId: t.L().id, id, x: p0.x, y: p0.y });
      const a = { ...tok(t, id) };
      const w0 = (await t.until(() => t.rect(`.sv-token[data-id="${id}"]`), 3000, 'the token on the GM screen')).w;
      t.handle('layer.update', { mapId: t.L().id, id, cond: ['Poisoned', 'Enlarged'] });
      t.eq(tok(t, id).size, 2, 'Enlarged on: 2 × 2');
      const want = await t.g(`(() => { const g = Play.state().map.grid; const q = Geom.toLocal(g, ${a.x}, ${a.y}); return Geom.fromLocal(g, q.u + g.size / 2, q.v + g.size / 2); })()`); // (down and right: the rule, whichever of the four equal fits the snap would name)
      t.ok(Math.abs(tok(t, id).x - want.x) < 0.01 && Math.abs(tok(t, id).y - want.y) < 0.01, 'it sits on the grid as a 2 × 2', [tok(t, id).x / s, tok(t, id).y / s]);
      await t.until(async () => { const r = await t.rect(`.sv-token[data-id="${id}"]`); return r && r.w > w0 * 1.6; }, 3000, 'bigger on the GM screen');
      // a copy starts fresh: no condition, the size and square from before
      const r = t.handle('layer.duplicate', { mapId: t.L().id, id, dx: s, dy: 0 });
      const c = tok(t, r.selected);
      t.eq([c.size, c.cond || [], c.big || null], [1, [], null], 'the copy: 1 × 1, no condition');
      t.ok(Math.abs(c.x - (a.x + s)) < 0.01 && Math.abs(c.y - a.y) < 0.01, 'on the square beside where the first stood', [c.x / s, c.y / s]);
      t.handle('layer.update', { mapId: t.L().id, id, cond: ['Poisoned'] });
      t.eq([tok(t, id).size, tok(t, id).x, tok(t, id).y], [1, a.x, a.y], 'Enlarged off: 1 × 1 on its own square again');
      await t.until(async () => { const q = await t.rect(`.sv-token[data-id="${id}"]`); return q && Math.abs(q.w - w0) < 2; }, 3000, 'its size again on the GM screen');
      // a size set by hand while Enlarged stands; off steps one size down from it
      t.handle('layer.update', { mapId: t.L().id, id, cond: ['Enlarged'] });
      t.handle('layer.update', { mapId: t.L().id, id, size: 4 });
      t.handle('layer.update', { mapId: t.L().id, id, cond: [] });
      t.eq(tok(t, id).size, 3, 'Gargantuan set by hand, Enlarged off: Huge');
    } finally {
      for (const l of t.L().layers.filter((x) => !ids0.has(x.id) || x.id === id)) t.handle('layer.remove', { mapId: t.L().id, id: l.id });
    }
  });

  // (Glinn, 14 Dec 2026: "is there a possibility that tokens move through walls? or have the vision go through walls?
  // I want to make sure that that is not happening") growing shifts the middle by half a square: never past a wall
  area.quick('Enlarged beside a wall: the bigger token\'s middle stays on its own side; walled in on every side, it keeps its middle', async (t) => {
    const id = add(t, 9, 8);
    const m = t.L(); const s = m.grid.size;
    const walls0 = new Set((m.walls || []).map((w) => w.id));
    const clear = () => { for (const w of [...(t.L().walls || [])]) if (!walls0.has(w.id)) t.handle('wall.remove', { mapId: m.id, id: w.id }); };
    try {
      const p0 = await t.g(`Geom.snap(Play.state().map.grid, ${tok(t, id).x}, ${tok(t, id).y}, 1)`);
      t.handle('layer.update', { mapId: m.id, id, x: p0.x, y: p0.y });
      // map points at (u, v) squares from the token's middle, along the grid's own axes
      const Geom = require('../../renderer/geom'); const g = m.grid; let a0 = Geom.toLocal(g, p0.x, p0.y);
      // a square with no wall within four squares (other checks and the demo map leave walls about)
      const far = (p) => (m.walls || []).every((w) => { const dx = w.x2 - w.x1; const dy = w.y2 - w.y1; const k = Math.max(0, Math.min(1, ((p.x - w.x1) * dx + (p.y - w.y1) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p.x - w.x1 - k * dx, p.y - w.y1 - k * dy) > 4 * s; });
      const spots = []; for (let i = -10; i <= 10; i++) for (let j = -8; j <= 8; j++) spots.push([i, j]);
      spots.sort((p, q) => Math.abs(p[0]) + Math.abs(p[1]) - Math.abs(q[0]) - Math.abs(q[1]));
      const spot = spots.map(([i, j]) => Geom.fromLocal(g, a0.u + i * s, a0.v + j * s)).find(far);
      t.ok(!!spot, 'a square with no wall near it');
      t.handle('layer.update', { mapId: m.id, id, x: spot.x, y: spot.y });
      a0 = Geom.toLocal(g, tok(t, id).x, tok(t, id).y);
      const at = (u, v) => Geom.fromLocal(g, a0.u + u * s, a0.v + v * s);
      const local = () => { const l = tok(t, id); const b = Geom.toLocal(g, l.x, l.y); return [Math.round((b.u - a0.u) / s * 100) / 100, Math.round((b.v - a0.v) / s * 100) / 100, l.size]; };
      // no wall: down and right, as before
      t.handle('layer.update', { mapId: m.id, id, cond: ['Enlarged'] });
      t.eq(local(), [0.5, 0.5, 2], 'no wall near: it grows down and to the right');
      t.handle('layer.update', { mapId: m.id, id, cond: [] });
      t.eq(local(), [0, 0, 1], 'off: its own square again');
      // a wall along the right edge of its square: the bigger token stands to the left of it
      const a = at(0.5, -3); const b = at(0.5, 3);
      t.handle('wall.add', { mapId: m.id, segs: [[a.x, a.y, b.x, b.y]] });
      t.handle('layer.update', { mapId: m.id, id, cond: ['Enlarged'] });
      const q = local();
      t.ok(q[0] < 0.5 - 0.01 && q[2] === 2, 'a wall on its right: 2 × 2 with its middle left of the wall', q);
      t.eq(q, [-0.5, 0.5, 2], 'it took the fit down and to the left');
      t.handle('layer.update', { mapId: m.id, id, cond: [] });
      t.eq(local(), [0, 0, 1], 'off: its own square again');
      // walled in on all four sides: it keeps its middle and only grows
      const c = [at(-0.5, -0.5), at(0.5, -0.5), at(0.5, 0.5), at(-0.5, 0.5)];
      t.handle('wall.add', { mapId: m.id, segs: c.map((p, k) => [p.x, p.y, c[(k + 1) % 4].x, c[(k + 1) % 4].y]) });
      t.handle('layer.update', { mapId: m.id, id, cond: ['Enlarged'] });
      t.eq(local(), [0, 0, 2], 'a wall on every side: 2 × 2 round its own middle, not past a wall');
      t.handle('layer.update', { mapId: m.id, id, cond: [] });
      t.eq(local(), [0, 0, 1], 'off: 1 × 1 where it stood');
    } finally {
      clear();
      t.handle('layer.remove', { mapId: m.id, id });
    }
  });

  area.quick('4.0: two tokens sent to another floor one after the other, then Undo twice: both are back, each once', async (t) => {
    const home = t.store.cur.liveMapId || t.state.editMapId;
    const a = await t.newMap('Floor A', { tv: false }); t.handle('edit.open', { id: a });
    const path = t.pic('tokens', /Goblin/i);
    const put = (m, x) => t.handle('layer.add', { mapId: m, path, role: 'token', x: x + 0.5, y: 3.5, size: 1 }).selected;
    const g1 = put(a, 3); const g2 = put(a, 5); await t.sleep(40);
    const b = t.handle('floor.add', { dir: 'above' }).id; t.handle('edit.open', { id: a });
    t.handle('layer.update', { mapId: a, id: g1, x: 4.5 }); await t.sleep(40);
    t.handle('token.floor', { ids: [g1], from: a, to: b }); await t.sleep(40);
    t.handle('token.floor', { ids: [g2], from: a, to: b });
    const at = (m) => t.store.map(m).layers.filter((l) => l.role === 'token').map((l) => l.id).sort();
    t.eq(at(b), [g1, g2].sort(), 'both are on the floor above');
    t.handle('history.undo', { mapId: a });
    t.eq([at(a), at(b)], [[g2], [g1]], 'one Undo brings the last one back');
    t.handle('history.undo', { mapId: a });
    t.eq([at(a), at(b)], [[g1, g2].sort(), []], 'the next one the other; none is lost or stands twice');
    if (home) t.handle('edit.open', { id: home });
  });
};
