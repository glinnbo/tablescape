// Neon (6 Dec 2026): Neon sign (a painted glowing tube that lights the map) and Neon fog (8 Dec 2026, a weather layer:
// the lights in thick air, haze, streaks and lens flares. It was Wet ground, which mirrored them: that is Draw's Wet floor now)
'use strict';

module.exports = (area) => {
  area.title('Neon');
  let own = null;
  area.before(async (K) => { await K.openDemo(); own = await K.newMap('Neon (test)', { tv: true }); K.handle('fog.enabled', { mapId: own, enabled: false }); await K.settle(); });
  const M = (t) => t.store.map(own);
  const clean = async (t) => {
    if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
    for (const f of [...M(t).fx]) t.handle('fx.remove', { mapId: own, id: f.id });
    t.handle('weather.preset', { mapId: own, name: 'None', layers: [] });
    t.handle('light.update', { mapId: own, darkness: 0 });
    await t.settle();
    return M(t);
  };

  area.quick('Neon sign stands next to Glowing ground (Steady or Flickering); Neon fog is a weather layer, and a mix with it', async (t) => {
    const order = await t.g(`FXDATA.ELEMENTS.map((e) => e.key)`);
    t.eq(order[order.indexOf('r:glow') + 1], 'r:neon', 'the Neon sign tile follows Glowing ground');
    t.ok(await t.g(`!!ICON_PATHS['sign-right']`), 'its icon is in the app');
    t.eq(await t.g(`FXDATA.REGIONS.find((r) => r.id === 'neon').kinds.map((k) => k[1])`), ['Steady', 'Flickering'], 'Look: Steady or Flickering');
    t.eq(await t.g(`FXDATA.WEATHER_TYPES.find((w) => w.id === 'neon').label`), 'Neon haze', 'Neon haze among the weather layers (8 Dec 2026: it was Wet ground; audit YJ31: not Neon fog, the mix)');
    t.eq(await t.g(`[FXDATA.WEATHER.find((w) => w.id === 'neonfog').layers.map((l) => l.type), FXDATA.WEATHER.some((w) => w.id === 'neonrain')]`), [['fog', 'neon'], false], 'the mix Neon fog: thin fog banks and the lights in them, no rain (it was Neon rain)');
    t.ok(await t.g(`typeof FxThumbs === 'object' ? FxThumbs.url('region', 'neon', {}).then((u) => !!u) : true`), 'its tile has a picture');
    t.eq(await t.g(`[NeonText.clean('日本'), NeonText.unknown('日本'), NeonText.clean('OPEN ★'), NeonText.unknown('OPEN ★'), NeonText.unknown('Café Straße!')]`), ['', ['日', '本'], 'OPEN ★', ['★'], []], 'letters a sign cannot draw are named for the toast (audit YJ31)');
  });

  // (8 Dec 2026, Glinn: "allow me to add more flickers") Flickering: Flicker (how often) and What flickers (Whole sign / Parts)
  area.quick('Neon sign Flickering: a Flicker slider and Whole sign or Parts, kept with the sign', async (t) => {
    await clean(t);
    t.gm().webContents.focus();
    await t.g(`Play.closePop(); Play.setTool('select'); Play.ui.looks = {}; Play.ui.fxFly = false`);
    await t.g(`(() => { Play.setTool('fx'); Play.ui.fxMode = 'paint'; Play.ui.fxFam = 'all'; Play.openPop('fx'); document.querySelector('#pop .fx-gal .fx-t[data-v="r:neon"]').click(); })()`); await t.sleep(250);
    const vis = () => t.g(`(() => { const out = []; for (const el of document.querySelectorAll('#pop .seg, #pop input[type=range]')) if (el.offsetParent) out.push(el.getAttribute('aria-label')); return out; })()`);
    const pick = (label, txt) => t.g(`(() => { const x = [...document.querySelectorAll('#pop .seg')].find((q) => q.getAttribute('aria-label') === ${JSON.stringify(label)}); const b = x && [...x.querySelectorAll('.seg-btn')].find((q) => q.textContent === ${JSON.stringify(txt)}); if (b) b.click(); return !!b; })()`);
    await pick('Look', 'Steady'); await t.sleep(150);
    const r0 = await vis();
    t.ok(!r0.includes('Flicker') && !r0.includes('What flickers'), 'Steady: no Flicker rows', r0);
    await pick('Look', 'Flickering'); await t.sleep(150);
    const r1 = await vis();
    t.ok(r1.includes('Flicker') && r1.includes('What flickers'), 'Flickering: Flicker and What flickers', r1);
    t.eq(await t.g(`(() => { const x = [...document.querySelectorAll('#pop .seg')].find((q) => q.getAttribute('aria-label') === 'What flickers'); return [...x.querySelectorAll('.seg-btn')].map((b) => b.textContent); })()`), ['Whole sign', 'Parts'], 'What flickers: Whole sign or Parts');
    await t.g(`Play.closePop(); Play.setTool('select'); Play.ui.looks = {}`);
    const k = M(t).grid.size;
    t.handle('fx.stroke', { mapId: own, id: 'nf-a', preset: 'neon', variant: 'faulty', sid: 's1', r: 0.3 * k, pts: [4 * k, 4 * k, 9 * k, 4 * k], flick: 0.8, parts: true });
    await t.settle();
    const f0 = M(t).fx.find((f) => f.id === 'nf-a');
    t.eq([f0.flick, f0.parts], [0.8, true], 'painted with its Flicker and Parts');
    t.handle('fx.update', { mapId: own, id: 'nf-a', flick: 7, parts: false }); await t.settle();
    const f1 = M(t).fx.find((f) => f.id === 'nf-a');
    t.eq([f1.flick, f1.parts], [1, undefined], 'Flicker at most 100 %; Whole sign is the default');
    await clean(t);
  });

  area.deep('A neon sign glows on the sharp layer and lights the map in its colour; Flickering stutters now and then, never more than 3 flashes a second', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    t.handle('light.update', { mapId: own, darkness: 0.85 });
    t.handle('fx.stroke', { mapId: own, id: 'ne-a', preset: 'neon', variant: 'steady', color: '#ff2ec8', sid: 's1', r: 0.3 * k, pts: [4 * k, 4 * k, 9 * k, 4 * k, 9 * k, 6 * k] });
    await t.settle();
    const st = await t.until(() => t.g(`(() => { const v = Play.view(); v.drawFrame(); return v.stats.neon >= 1 ? { neon: v.stats.neon, lights: v.stats.lights, glows: v.stats.glows, regions: v.stats.regions } : null; })()`), 5000, 'the sign draws');
    t.eq({ neon: st.neon, regions: st.regions }, { neon: 1, regions: 0 }, 'one sign, on the sharp layer (not the effects layer)', st);
    t.ok(st.lights >= 3 && st.glows >= 3, 'it lights the map along its tube, in its colour', st);
    const tv = await t.until(() => t.t(`(() => { const s = window.__table.debug().fx; return s && s.neon >= 1 && getComputedStyle(document.querySelector('.sv-crit')).display !== 'none' ? s.lights : null; })()`), 6000, 'the sign on the TV');
    t.ok(tv >= 3, 'on the TV too, with its light', tv);
    // its picture: magenta pixels around the tube on the TV's layer
    const px = await t.t(`(() => { const c = document.querySelector('.sv-crit'); const g = c.getContext('2d'); const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 16) if (d[i + 3] > 60 && d[i] > 150 && d[i + 2] > 100 && d[i + 1] < 140) n++; return n; })()`);
    t.ok(px > 50, 'the tube glows magenta on the TV', px);
    // levels: Steady hums, Flickering drops out now and then; no more than 6 changes (3 flashes) in any second
    const lv = await t.g(`(() => {
      const T = 9.5e7 + 77.7; const out = {};
      for (const v of ['steady', 'faulty']) {
        const fx = { id: 'ne-lv', variant: v, strokes: [] }; const xs = [];
        for (let s = 0; s < 120; s += 0.02) xs.push(Neon.levels(fx, T + s, 3));
        const on = xs.map((l) => l.map((x) => x > 0.5));
        let worst = 0; for (let i = 0; i + 50 <= on.length; i += 5) for (let q = 0; q < 3; q++) { let ch = 0; for (let j = i + 1; j < i + 50; j++) if (on[j][q] !== on[j - 1][q]) ch++; worst = Math.max(worst, ch); } // (each tube on its own)
        out[v] = { min: Math.min(...xs.flat()), dark: xs.filter((l) => l.some((x) => x < 0.5)).length * 0.02, worst };
      }
      return out;
    })()`);
    t.ok(lv.steady.min > 0.85 && lv.steady.worst === 0, 'Steady never goes out', lv.steady);
    t.ok(lv.faulty.dark > 1 && lv.faulty.dark < 30, 'Flickering goes out now and then', lv.faulty);
    t.ok(lv.faulty.worst <= 6, 'never more than 3 flashes in a second', lv.faulty);
    // (8 Dec 2026) Flicker: rare to constant; Parts: each on its own; never more than 3 flashes a second, also all parts together
    const fq = await t.g(`(() => {
      const T = 9.5e7 + 77.7; const out = {};
      for (const [name, flick, parts] of [['rare', 0, false], ['often', 0.7, false], ['constant', 1, false], ['parts', 0.7, true], ['parts1', 1, true]]) {
        const fx = { id: 'ne-lv', variant: 'faulty', flick, parts, strokes: [] }; const xs = [];
        for (let s = 0; s < 120; s += 0.02) xs.push(Neon.levels(fx, T + s, 3));
        const on = xs.map((l) => l.map((x) => x > 0.5)); const sum = xs.map((l) => l.reduce((a, b) => a + b, 0));
        let worst = 0; for (let i = 0; i + 50 <= on.length; i += 5) { for (let q = 0; q < 3; q++) { let ch = 0; for (let j = i + 1; j < i + 50; j++) if (on[j][q] !== on[j - 1][q]) ch++; worst = Math.max(worst, ch); } let ch = 0; for (let j = i + 1; j < i + 50; j++) if (Math.abs(sum[j] - sum[j - 1]) > 0.3) ch++; worst = Math.max(worst, ch); }
        out[name] = { dark: xs.filter((l) => l.some((x) => x < 0.5)).length * 0.02, apart: xs.filter((l) => l.some((x) => x < 0.5) && l.some((x) => x > 0.5)).length * 0.02, worst };
      }
      return out;
    })()`);
    t.ok(fq.rare.dark < lv.faulty.dark && lv.faulty.dark < fq.often.dark && fq.often.dark < fq.constant.dark && fq.constant.dark > 50, 'Flicker: rare < as before < often < constant (most of the time)', { fq, before: lv.faulty.dark });
    t.ok(fq.parts.apart > fq.often.apart * 1.5, 'Parts: the parts flicker on their own, some dark while others burn', fq);
    t.ok(Object.values(fq).every((x) => x.worst <= 6), 'never more than 3 flashes in a second, whatever the setting', fq);
    await clean(t);
  }, { ms: 90000 });

  // (8 Dec 2026, Glinn: "Turn Neon-Rain into 'Neon-Fog' … except for the connection to the wet floor water")
  area.deep('Neon fog: the lights in thick air on the TV (haze, streaks, a flare for the lamp and one for the sign; a layer in screen mode, no rain, no mirror); its three parts each on their own; cut out under a token; hidden, it goes', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    t.handle('light.update', { mapId: own, darkness: 0.8 });
    t.handle('fx.add', { mapId: own, kind: 'light', preset: 'party', x: 6 * k, y: 4 * k, bright: 10, dim: 20, color: '#31e0ff' });
    t.handle('fx.stroke', { mapId: own, id: 'ne-b', preset: 'neon', color: '#ff2ec8', sid: 's1', r: 0.3 * k, pts: [11 * k, 3 * k, 14 * k, 3 * k] });
    const wx = await t.g(`FXDATA.WEATHER.find((w) => w.id === 'neonfog')`);
    t.handle('weather.preset', { mapId: own, name: wx.label, layers: wx.layers });
    await t.settle();
    const seen = () => t.t(`(() => { const s = window.__table.debug().fx; const c = document.querySelector('.sv-wet'); return s && s.fog > 0 && getComputedStyle(c).display !== 'none' ? { fog: s.fog, flares: Neon.stats.flares, floor: s.wetFloor, blend: getComputedStyle(c).mixBlendMode, weather: s.weather } : null; })()`);
    const on = await t.until(seen, 8000, 'Neon fog on the TV');
    await t.sleep(600); await t.shot(t.tv(), 'neon-fog');
    t.ok(on.fog >= 6 && on.flares === 2 && on.blend === 'screen', 'haze and streaks round every light, one flare for the lamp and one for the sign, in screen mode', on);
    t.eq([on.weather, on.floor], ['fog+neon', 0], 'thin fog banks and the lights in them: no rain, and no mirror (this map has no wet floor)');
    // its picture: the lamp's cyan in the air round it
    const cyan = await t.t(`(() => { const c = document.querySelector('.sv-wet'); const g = c.getContext('2d');
      const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 16) if (d[i + 3] > 20 && d[i + 2] > 120 && d[i] < 120) n++; return n; })()`);
    t.ok(cyan > 30, 'cyan haze round the cyan lamp', cyan);
    // Haze, Streaks, Lens flare: each on its own
    const L = M(t).weather.layers.find((l) => l.type === 'neon');
    const part = async (set) => { t.handle('weather.update', { mapId: own, id: L.id, haze: 1, streak: 0.6, flare: 0.8, ...set }); await t.settle(); await t.sleep(400); return t.t('[Neon.stats.fog, Neon.stats.flares]'); };
    const parts = { all: await part({}), noFlare: await part({ flare: 0 }), hazeOnly: await part({ flare: 0, streak: 0 }) };
    await part({});
    t.ok(parts.noFlare[1] === 0 && parts.noFlare[0] < parts.all[0] && parts.hazeOnly[0] < parts.noFlare[0] && parts.hazeOnly[0] > 0, 'Lens flare at 0: no flares; Streaks at 0 too: the haze alone', parts);
    t.eq([M(t).weather.layers.find((l) => l.type === 'neon').flare, M(t).weather.layers.find((l) => l.type === 'neon').streak], [0.8, 0.6], 'the layer keeps its parts');
    // (7 Dec 2026, Glinn: "Effect is on top of token") the layer is above the tokens: where one stands, it is cut out
    const at = (x, y) => t.t(`(() => { let s = 0; for (let dy = -0.3; dy <= 0.31; dy += 0.1) for (let dx = -0.3; dx <= 0.31; dx += 0.1) { const p = window.__table.probeMap('wet', ${x} + dx * ${k}, ${y} + dy * ${k}); if (p) s += p[3]; } return Math.round(s); })()`);
    const bare = await at(6 * k, 5 * k);
    await t.cmd('layer.add', { mapId: own, path: t.pic('tokens', /Goblin/i), role: 'token', x: 6 * k, y: 5 * k, size: 1 });
    await t.settle(); await t.sleep(500);
    const tok = M(t).layers.find((l) => l.role === 'token' && Math.abs(l.x - 6 * k) < 1e-6 && Math.abs(l.y - 5 * k) < 1e-6);
    const cut = { bare, under: await at(6 * k, 5 * k), beside: await at(6 * k, 6.6 * k), n: (await t.tvDebug()).fx.wetCut };
    await t.shot(t.tv(), 'neon-fog-under-token');
    if (tok) t.handle('layer.remove', { mapId: own, id: tok.id });
    t.ok(cut.bare > 100 && cut.under <= cut.bare * 0.03 && cut.beside > 0 && cut.n >= 1, 'a token standing in the haze is not covered by it; beside the token the haze stays', cut);
    t.handle('weather.update', { mapId: own, id: L.id, hidden: true }); await t.settle();
    const off = await t.until(() => t.t(`(() => { const s = window.__table.debug().fx; return s && s.fog === 0 && getComputedStyle(document.querySelector('.sv-wet')).display === 'none' ? true : null; })()`), 6000, 'the fog goes');
    t.ok(off, 'Neon fog hidden: nothing of it left');
    await clean(t);
  }, { ms: 90000 });

  // (6 Dec 2026, Glinn: "The wet floor effect from neon rain goes beyond walls in certain places")
  area.deep('Neon fog: a light\'s haze stops at a wall as its light does, a neon sign\'s too; through an open door it comes', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    t.handle('light.update', { mapId: own, darkness: 0.8 });
    // a wall across the map along row 6, a closed door in it under the lamp
    t.handle('wall.add', { mapId: own, segs: [[0, 6 * k, 8 * k, 6 * k]] });
    t.handle('wall.add', { mapId: own, segs: [[8 * k, 6 * k, 10 * k, 6 * k]], door: 1 });
    t.handle('wall.add', { mapId: own, segs: [[10 * k, 6 * k, 24 * k, 6 * k]] });
    t.handle('vision.update', { mapId: own, on: true });
    t.handle('fx.add', { mapId: own, kind: 'light', preset: 'light', x: 9 * k, y: 4.5 * k, bright: 15, dim: 30, color: '#31e0ff' });
    t.handle('fx.stroke', { mapId: own, id: 'ne-w', preset: 'neon', color: '#ff2ec8', sid: 's1', r: 0.3 * k, pts: [15 * k, 5.2 * k, 17 * k, 5.2 * k] });
    const wx = await t.g(`FXDATA.WEATHER.find((w) => w.id === 'neonfog')`);
    t.handle('weather.preset', { mapId: own, name: wx.label, layers: wx.layers });
    await t.settle();
    await t.until(() => t.t(`(() => { const s = window.__table.debug().fx; return s && s.fog >= 2 ? true : null; })()`), 8000, 'Neon fog on the TV');
    await t.sleep(800);
    // the layer's alpha summed over a band two thirds of a square wide, down a column (map squares)
    const band = (layer, x, y0, y1) => t.t(`(() => { let s = 0; for (let y = ${y0 * k}; y <= ${y1 * k}; y += ${0.05 * k}) for (let x = ${(x - 0.3) * k}; x <= ${(x + 0.3) * k}; x += ${0.15 * k}) { const p = window.__table.probeMap(${JSON.stringify(layer)}, x, y); if (p) s += p[3]; } return Math.round(s); })()`);
    const lamp = { near: await band('wet', 9, 4.7, 5.5), far: await band('wet', 9, 6.3, 8.5) };
    const sign = { near: await band('wet', 16, 5.3, 5.9), far: await band('wet', 16, 6.3, 8.5), lit: await band('glow', 16, 5.4, 5.8), litFar: await band('glow', 16, 6.3, 7) };
    await t.shot(t.tv(), 'neon-wall');
    t.ok(lamp.near > 500 && lamp.far <= lamp.near * 0.03, 'the lamp\'s haze on its side of the wall, none past the closed door', lamp);
    t.ok(sign.near > 300 && sign.far <= sign.near * 0.03, 'a neon sign\'s haze stops at the wall too', sign);
    t.ok(sign.lit > 100 && sign.litFar <= sign.lit * 0.05, 'and so does its light', sign);
    const door = M(t).walls.find((w) => w.door);
    t.handle('wall.door', { mapId: own, id: door.id, open: true });
    await t.settle(); await t.sleep(800);
    const open = { near: await band('wet', 9, 4.7, 5.5), far: await band('wet', 9, 6.3, 8.5) };
    t.ok(open.far > open.near * 0.15, 'the door open: the haze comes through, as the light does', open);
    for (const w of [...M(t).walls]) t.handle('wall.remove', { mapId: own, id: w.id });
    t.handle('vision.update', { mapId: own, on: false });
    await clean(t);
  }, { ms: 90000 });

  // ---------- 7 Dec 2026: a Neon sign of letters (neon-text.js) ----------
  const element = async (t, key) => { await t.g(`(() => { Play.setTool('fx'); if (Play.ui.fxMode !== 'place' && Play.ui.fxMode !== 'paint') Play.ui.fxMode = 'paint'; if (Play.ui.region === 'roof') Play.ui.region = 'mist'; Play.ui.fxFam = 'all'; Play.openPop('fx'); document.querySelector('#pop .fx-gal .fx-t[data-v="${key}"]').click(); })()`); await t.sleep(250); };
  const tool = async (t, v) => { await t.g(`document.querySelector('#pop .os-tabs2 .tile[data-v="fxt-${v}"]').click()`); await t.sleep(250); };
  const tools = (t) => t.g(`[...document.querySelectorAll('#pop .os-tabs2 .tile')].map((b) => b.dataset.v.slice(4) + (b.classList.contains('on') ? '*' : ''))`);
  const signOf = (t) => M(t).fx.find((f) => f.sign);
  const near = (a, b, e) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= e);

  area.quick('A sign of letters: the Block alphabet (capitals, digits, marks, ä ö ü), a clean text, four corners that hold; the map keeps its text and corners beside its tubes', async (t) => {
    const r = await t.g(`(() => {
      const all = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,!?-+=&\\'":/$#%*<>()_·';
      const L = NeonText.layout(all);
      return { n: [...all].length, letters: L.n, seen: new Set(L.tubes.map((x) => x.g)).size,
        bad: L.tubes.filter((x) => !x.p.length || x.p.some(([a, b]) => !Number.isFinite(a) || !Number.isFinite(b) || b < -0.1 || b > 1.35)).length,
        lower: NeonText.layout('open').tubes.length === NeonText.layout('OPEN').tubes.length,
        uml: NeonText.layout('Bär').tubes.length - NeonText.layout('Bar').tubes.length, ss: NeonText.layout('Straße').n, dash: NeonText.layout('a – b').n,
        clean: [NeonText.clean('  open\\n24   hours '), NeonText.clean('€€€'), NeonText.clean('x'.repeat(60)).length],
        fits: [NeonText.fits([0, 0, 4, 0, 4, 1, 0, 1]), NeonText.fits([0, 0, 4, 0, 0, 1, 4, 1]), NeonText.fits([0, 0, 4, 0, 2, 0.0005, 0, 1]), NeonText.fits([4, 0, 0, 0, 0, 1, 4, 1])],
        parts: [Neon._parts({ id: 'p1', strokes: NeonText.strokes('BE', NeonText.flat('BE', 5, 5, 1), 1) }, 1), Neon._parts({ id: 'p2', strokes: [{ sid: 'a', r: 0.3, pts: [0, 0, 3, 0] }, { sid: 'b', r: 0.3, pts: [0, 2, 3, 2] }] }, 1)],
        thin: Neon._parts({ id: 'p3', strokes: NeonText.strokes('A', NeonText.flat('A', 3, 3, 0.5), 1) }, 1)[0][1], H: NeonText.H,
      };
    })()`);
    t.eq([r.letters, r.seen, r.bad], [r.n, r.n, 0], 'every letter, digit and mark has its tubes, inside its line', r);
    t.eq([r.lower, r.uml, r.ss, r.dash], [true, 2, 7, 3], 'small letters are capitals; ä keeps its two dots; ß is SS; a long dash is a dash', r);
    t.eq(r.clean, ['open 24 hours', '', 40], 'the text kept: one line, nothing it cannot draw, 40 letters at most');
    t.eq(r.fits, [true, false, false, true], 'corners that fold or lie in a line are not taken; mirrored they are');
    t.eq(r.parts, [[[2, 1], [2, 1]], [[1, 1], [1, 1]]], 'the tubes of one letter are one part (they flicker together); a painted tube is a part alone', r.parts);
    t.ok(Math.abs(r.thin - 0.5) < 0.01, 'letters half a square high take tubes half as thick', r.thin);
    // the map's state
    const m = await clean(t); const k = m.grid.size;
    const q0 = await t.g(`NeonText.flat('open', ${10 * k}, ${6 * k}, ${k})`);
    t.handle('fx.sign', { mapId: own, id: 'sg-q', text: ' open ', q: q0, color: '#22d3ee', variant: 'faulty' });
    let f = signOf(t);
    t.eq([f.kind, f.preset, f.sign.text, f.sign.face, f.color, f.variant, f.strokes.length, f.strokes.every((st) => st.g >= 0 && st.h > 0 && st.pts.length >= 2)], ['region', 'neon', 'open', 'block', '#22d3ee', 'faulty', 5, true], 'a Neon sign with its text, its corners and the tubes of its letters', f.sign);
    t.handle('fx.sign', { mapId: own, id: 'sg-q', text: 'open 24' });
    f = signOf(t);
    t.ok(f.sign.text === 'open 24' && near([f.sign.q[0], f.sign.q[1], f.sign.q[6], f.sign.q[7]], [q0[0], q0[1], q0[6], q0[7]], 0.01) && f.sign.q[2] > q0[2] + k && Math.abs(f.sign.q[5] - f.sign.q[1] - r.H * k) < 0.01, 'typed again, it grows to the right; its left side and its height stay', f.sign);
    const before = JSON.stringify(f.sign.q);
    t.handle('fx.sign', { mapId: own, id: 'sg-q', q: [q0[0], q0[1], q0[2], q0[3], q0[6], q0[7], q0[4], q0[5]] });
    t.handle('fx.sign', { mapId: own, id: 'sg-q', text: '€' });
    t.eq([JSON.stringify(signOf(t).sign.q), signOf(t).sign.text], [before, 'open 24'], 'folded corners and a text with nothing to draw are not taken');
    t.handle('fx.cut', { mapId: own, sid: 'c1', shape: 'rect', x: q0[0] - k, y: q0[1] - k, w: 1.5 * k, h: 3 * k });
    const cut = signOf(t).strokes.filter((st) => st.cut).length;
    t.handle('fx.sign', { mapId: own, id: 'sg-q', q: signOf(t).sign.q.map((v, i) => v + (i % 2 ? k : 0)) });
    t.eq([cut, signOf(t).strokes.filter((st) => st.cut).length], [1, 0], 'Erase takes letters away; moved, the sign is whole again');
    await clean(t);
  });

  area.deep('Text among the Neon sign\'s tools: a click, type, and the sign stands there, picked; a corner pulled bends it, dragged it moves, its card types it again; on the TV with its light', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    t.handle('light.update', { mapId: own, darkness: 0.85 });
    await t.settle();
    await t.g(`Play.closePop(); Play.setTool('select'); Play.ui.looks = {}; Play.ui.look = { ...Play.ui.look, color: null }; Play.ui.fxOnMap = false`); // (YF9: On this map would stand over the click)
    await element(t, 'r:mist');
    t.eq((await tools(t)).includes('text'), false, 'Mist has no Text tool');
    await element(t, 'r:neon');
    t.eq((await tools(t)).map((v) => v.replace('*', '')), ['select', 'box', 'round', 'brush', 'text', 'erase'], 'the Neon sign has: Text, before Erase');
    await tool(t, 'text');
    t.eq([await t.g(`Play.ui.paintShape`), (await tools(t)).find((v) => v.endsWith('*'))], ['text', 'text*'], 'Text in hand');
    // a click on the map asks for the text
    const at = await t.scr(10 * k, 6 * k); await t.click(at.x, at.y);
    await t.until(() => t.count('.modal-back .modal input'), 3000, 'the question for its text');
    t.eq(signOf(t) || null, null, 'nothing on the map before it is typed');
    await t.g(`(() => { const i = document.querySelector('.modal-back .modal input'); i.value = 'open 24'; i.closest('form').requestSubmit(); })()`);
    await t.until(() => signOf(t), 3000, 'the sign on the map'); await t.settle(); await t.sleep(300);
    let f = signOf(t); const id = f.id; let q = f.sign.q;
    const W = (q[2] - q[0]) / k;
    t.ok(f.sign.text === 'open 24' && Math.abs((q[0] + q[2]) / 2 - 10 * k) < 0.01 && Math.abs((q[1] + q[7]) / 2 - 6 * k) < 0.01 && Math.abs(q[7] - q[1] - 1.3 * k) < 0.01 && f.strokes.every((st) => Math.abs(st.h - k) < 0.01) && W > 3 && W < 7, 'it lies flat where the click was, its letters one square high', f.sign);
    // (YF5) Text stays in hand; the note "Neon sign placed" has Undo and Adjust, which picks it
    t.eq([await t.g(`Play.ui.paintShape`), await t.g(`!!Play.ui.fxSel`)], ['text', false], 'YF5: Text still in hand after the sign lands');
    await t.until(() => t.findText('.toast .toast-undo', 'Adjust'), 3000, 'YF5: a note with Adjust');
    await t.clickText('.toast .toast-undo', 'Adjust');
    const picked = await t.until(() => t.g(`Play.ui.selFx === ${JSON.stringify(id)} && Play.ui.fxSel && document.querySelectorAll('.sv-handle.sign-corner').length === 4 && !!document.querySelector('#pop input.sign-text') ? document.querySelector('#pop input.sign-text').value : null`), 3000, 'the sign picked');
    t.eq(picked, 'open 24', 'it is picked (the Select tool): four corners to pull, its text on its card');
    await t.shot(t.gm(), 'sign-placed');
    // a corner pulled: only that corner goes, the letters near it grow
    const c2 = await t.rect('.sv-handle.sign-corner[data-corner="2"]'); const to = await t.scr(q[4] + 0.5 * k, q[5] + 1.5 * k);
    await t.drag({ x: c2.cx, y: c2.cy }, to, 8); await t.sleep(400);
    f = signOf(t);
    t.ok(near(f.sign.q.slice(0, 4).concat(f.sign.q.slice(6)), q.slice(0, 4).concat(q.slice(6)), 0.01) && near(f.sign.q.slice(4, 6), [q[4] + 0.5 * k, q[5] + 1.5 * k], 0.15 * k), 'a corner pulled: it goes where it is let go, the other three stay', { was: q, now: f.sign.q });
    const hs = f.strokes.map((st) => st.h);
    t.ok(hs[hs.length - 1] > hs[0] * 1.6, 'the letters at that end stand higher (perspective)', [hs[0], hs[hs.length - 1]]);
    await t.shot(t.gm(), 'sign-bent');
    // dragged inside, it moves as it is
    q = f.sign.q;
    const a = await t.scr((q[0] + q[4]) / 2, (q[1] + q[5]) / 2); const b = await t.scr((q[0] + q[4]) / 2 + 3 * k, (q[1] + q[5]) / 2 + 2 * k);
    await t.drag(a, b, 8); await t.sleep(400);
    f = signOf(t);
    t.ok(near(f.sign.q, q.map((v, i) => v + (i % 2 ? 2 * k : 3 * k)), 0.15 * k) && Math.abs((f.sign.q[2] - f.sign.q[0]) - (q[2] - q[0])) < 0.01, 'dragged inside, the whole sign moves', { was: q, now: f.sign.q });
    t.eq(await t.g(`Play.ui.selFx`), id, 'and stays picked');
    // the whole move is one step for Undo
    const moved = f.sign.q;
    await t.key('z', ['control']); await t.settle();
    t.ok(near(signOf(t).sign.q, q, 0.01), 'Undo takes the whole move back in one step', { was: q, now: signOf(t).sign.q });
    await t.key('y', ['control']); await t.settle();
    t.ok(near(signOf(t).sign.q, moved, 0.01), 'Redo moves it again', signOf(t).sign.q);
    // typed again on its card
    await t.g(`(() => { const i = document.querySelector('#pop input.sign-text'); i.focus(); i.value = 'bar'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await t.until(() => signOf(t).sign.text === 'bar', 3000, 'the new text'); await t.settle();
    f = signOf(t);
    t.ok(f.id === id && f.strokes.length === 6 && Math.hypot(f.sign.q[2] - f.sign.q[0], f.sign.q[3] - f.sign.q[1]) < Math.hypot(q[2] - q[0], q[3] - q[1]) * 0.7, 'typed again on its card: the same sign, shorter', f.sign);
    // letter by letter, the field keeps the keyboard
    await t.type('!'); await t.until(() => signOf(t).sign.text === 'bar!', 3000, 'one more letter'); await t.settle();
    await t.type('?'); await t.until(() => signOf(t).sign.text === 'bar!?', 3000, 'and one more'); await t.settle();
    t.eq(await t.g(`document.activeElement === document.querySelector('#pop input.sign-text') ? document.activeElement.value : null`), 'bar!?', 'typing letter by letter: the field keeps the keyboard');
    await t.g(`document.activeElement.blur()`);
    // a double click on the sign asks for its text again, also where it lies on another painted area (the first click picks that one)
    f = signOf(t);
    t.handle('fx.shape', { mapId: own, id: 'sg-mist', preset: 'mist', sid: 'a', shape: 'rect', x: f.sign.q[0] - 2 * k, y: f.sign.q[1] - 2 * k, w: 9 * k, h: 7 * k }); await t.settle();
    const mid = await t.scr((f.sign.q[0] + f.sign.q[4]) / 2, (f.sign.q[1] + f.sign.q[5]) / 2);
    await t.click(mid.x, mid.y); await t.mouse('mouseDown', mid.x, mid.y, 'left', { clickCount: 2 }); await t.mouse('mouseUp', mid.x, mid.y, 'left', { clickCount: 2 });
    await t.until(() => t.count('.modal-back .modal input'), 3000, 'the question for its text, on a double click');
    t.eq([await t.g(`document.querySelector('.modal-back .modal input').value`), await t.g(`Play.ui.selFx`)], ['bar!?', id], 'a double click on the sign: its text, to type again');
    await t.g(`(() => { const i = document.querySelector('.modal-back .modal input'); i.value = 'bar'; i.closest('form').requestSubmit(); })()`);
    await t.until(() => signOf(t).sign.text === 'bar', 3000, 'the text changed'); await t.settle(); await t.sleep(300);
    t.handle('fx.remove', { mapId: own, id: 'sg-mist' }); await t.settle();
    f = signOf(t);
    // a box painted with the Neon sign is a sign of its own, not part of the letters
    await t.g(`document.querySelector('#pop .fx-back').click()`); await t.sleep(300);
    await tool(t, 'box');
    const p1 = await t.scr(13 * k, 10 * k); const p2 = await t.scr(15 * k, 12 * k); // (YE15: the tools now stand in one column beside the panel, over squares 3 to 4)
    await t.drag(p1, p2, 6); await t.sleep(300);
    const neon = M(t).fx.filter((x) => x.preset === 'neon');
    t.eq([neon.length, signOf(t).strokes.length], [2, 6], 'a box painted after it is a sign of its own; the letters stay as they are');
    // on the TV: the letters glow, and light the map with no more lights than a painted sign
    const tv = await t.until(() => t.t(`(() => { const s = window.__table.debug().fx; return s && s.neon >= 2 && getComputedStyle(document.querySelector('.sv-crit')).display !== 'none' ? s.lights : null; })()`), 6000, 'the signs on the TV');
    t.ok(tv >= 2, 'on the TV, with its light', tv);
    await t.shot(t.tv(), 'sign-tv');
    const li = await t.g(`(() => { const k = ${k}; const T = 9.5e7 + 5;
      const mk = (id, text, h) => ({ id, variant: 'steady', sign: { text, q: NeonText.flat(text, 20 * k, 10 * k, h * k) }, strokes: NeonText.strokes(text, NeonText.flat(text, 20 * k, 10 * k, h * k), k) });
      return [Neon.lights(mk('l1', 'THE QUICK BROWN FOX JUMPS OVER 13 LAZY DOG', 1), T, k).length, Neon.lights(mk('l2', 'THE QUICK BROWN FOX JUMPS OVER 13 LAZY DOG', 0.3), T, k).length, Neon.lights(mk('l3', 'I', 0.3), T, k).length]; })()`);
    t.ok(li[0] >= 12 && li[0] <= 26 && li[1] >= 3 && li[1] <= 26 && li[2] === 1, 'a long text lights the map with about 24 lights at most (not one for every tube); the smallest sign still has one', li);
    // Flickering: a letter goes dark as a whole
    const fl = await t.g(`(() => { const fx = { id: 'fl', variant: 'faulty', strokes: NeonText.strokes('BE', [0, 0, 2, 0, 2, 1, 0, 1], 1) }; const n = Neon._parts(fx, 1).length; let one = 0;
      for (let s = 0; s < 400; s += 0.05) { const lv = Neon.levels(fx, 9.5e7 + s, n); if (lv.length === 2 && (lv[0] < 0.5) !== (lv[1] < 0.5)) one++; } return [n, one]; })()`);
    t.ok(fl[0] === 2 && fl[1] > 5, 'Flickering: now and then one letter is dark while the other burns', fl);
    await t.g(`Play.closePop(); Play.setTool('select')`);
    await clean(t);
  }, { ms: 120000 });
};
