// Grenades (6 Dec 2026, Cyberpunk RED Areas): Frag, Flashbang, Smoke and EMP each have a look of their own (grenades.js).
// The flash stays soft (at most 70 % white, once); an EMP cuts the lights and neon signs it reaches, they come back.
// Every one lands with a bang (sfx/grenade-bang.wav; the Frag's own explosion is its bang) and a flash with a shock ring.
'use strict';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = (area) => {
  area.title('Grenades');
  let own = null; let rules0 = null;
  area.before(async (K) => { rules0 = K.settings.rules || null; await K.openDemo(); own = await K.newMap('Grenade test', { tv: true }); K.handle('fog.enabled', { mapId: own, enabled: false }); await K.settle(); });
  const red = (t, on) => t.g(`window.ts.settings({ rules: ${JSON.stringify(on ? 'cpred' : rules0 || 'dnd2014')} })`).then(() => sleep(400));

  area.quick('Cyberpunk RED: Grenade, Flashbang, Smoke grenade and EMP use their own looks, listed among the looks; D&D does not offer them', async (t) => {
    const pre = await t.g(`Object.fromEntries(FXDATA.spellsFor('cpred').filter((p) => ['Grenade', 'Flashbang', 'Smoke grenade', 'EMP'].includes(p.name)).map((p) => [p.name, p.skin]))`);
    t.eq(pre, { Grenade: 'frag', Flashbang: 'flashbang', 'Smoke grenade': 'smoke', EMP: 'emp' }, 'the four presets and their looks');
    const looks = await t.g(`FXDATA.looksFor('cpred').map(([id]) => id)`);
    t.ok(['frag', 'flashbang', 'smoke', 'emp'].every((id) => looks.includes(id)), 'Frag, Flashbang, Smoke, EMP among the looks', looks);
    const dnd = await t.g(`FXDATA.skinsFor('dnd2014').map(([id]) => id)`);
    t.ok(!['frag', 'flashbang', 'emp'].some((id) => dnd.includes(id)), 'not in the D&D looks', dnd);
    t.ok(await t.g(`['frag', 'flashbang', 'smoke', 'emp'].every((k) => Grenades.has(k))`), 'grenades.js draws them');
  });

  // (audit YS29) the darkness effect is not called Blackout under Cyberpunk RED: that word is the table's B
  area.quick('Cyberpunk RED: the darkness effect is called Power cut, no effect is called Blackout', async (t) => {
    const L = await t.g(`FXDATA.rulesOf('cpred').elements.labels`);
    t.eq(L['r:darkness'], 'Power cut', 'its name');
    t.ok(!Object.values(L).includes('Blackout'), 'no effect named Blackout', L);
  });

  // (audit YJ4) a switch of the game keeps every placed area's squares: a 20 ft Fireball reads 8 m, and 20 ft again
  area.quick('Switching the game keeps a placed area\'s squares: 20 ft becomes 8 m under Cyberpunk RED and 20 ft again', async (t) => {
    const game = (id) => t.g(`window.ts.settings({ rules: '${id}' })`).then(() => sleep(400));
    const was = t.settings.rules || 'dnd2014';
    await game('dnd2014');
    t.handle('spell.clear', { mapId: own });
    t.handle('spell.add', { mapId: own, name: 'Fireball', shape: 'sphere', size: 20, width: 5, x: 500, y: 500, mode: 'stay' });
    const sp = () => t.store.map(own).spells[0];
    try {
      await game('cpred');
      t.eq([sp().size, sp().width], [8, 2], 'under Cyberpunk RED: 8 m, the same 4 squares');
      await game('dnd2014');
      t.eq([sp().size, sp().width], [20, 5], 'back: 20 ft');
    } finally { t.handle('spell.clear', { mapId: own }); await game(was); }
  });

  area.quick('The flashbang whites out the table once, softly (at most 70 %), gone after 2 s; an EMP cuts a light for about 2 s, it flickers back (never more than 3 flashes a second)', async (t) => {
    const fl = await t.g(`(() => { const xs = []; for (let u = 0; u <= 3; u += 0.01) xs.push(Grenades.whiteAt(u)); const top = Math.max(...xs); const at = xs.indexOf(top);
      let rises = 0; for (let i = at + 1; i < xs.length; i++) if (xs[i] > xs[i - 1] + 1e-6) rises++; return { top, rises, end: xs[xs.length - 1], at2: Grenades.whiteAt(2.05) }; })()`);
    t.ok(fl.top <= 0.7 + 1e-6 && fl.top > 0.5, 'soft: at most 70 % white', fl);
    t.ok(fl.rises === 0 && fl.at2 < 0.01, 'one flash, gone after 2 s', fl);
    const emp = await t.g(`(() => { const sp = [{ id: 'e1', skin: 'emp', t0: 0, _O: { x: 0, y: 0 }, _R: 10 }]; const xs = [];
      for (let ms = 0; ms <= 6000; ms += 20) xs.push(Grenades.empK(sp, 4, 0, ms, 3));
      const dark = xs.filter((v) => v < 0.1).length * 0.02; const on = xs.map((v) => v > 0.5); let worst = 0;
      for (let i = 0; i + 50 <= on.length; i += 5) { let ch = 0; for (let j = i + 1; j < i + 50; j++) if (on[j] !== on[j - 1]) ch++; worst = Math.max(worst, ch); }
      return { dark, worst, at1: xs[50], at5: xs[250], far: Grenades.empK(sp, 30, 0, 1000, 3) }; })()`);
    t.ok(emp.at1 < 0.1 && emp.dark > 1.8 && emp.dark < 3.5, 'dark about 2 s', emp);
    t.eq(emp.at5, 1, 'back after 5 s');
    t.ok(emp.worst <= 6, 'never more than 3 flashes a second', emp);
    t.eq(emp.far, 1, 'a light outside the EMP keeps burning');
  });

  // (audit YJ5) an EMP puts a turret's cone and a laser grid's beam out too, for about two seconds, then they come back
  area.quick('An EMP puts out the turret\'s cone and the laser grid\'s beams it reaches for about two seconds; outside it they shine on', async (t) => {
    const r = await t.g(`(() => {
      const c = document.createElement('canvas'); c.width = 400; c.height = 400; const g = c.getContext('2d');
      const marks = [{ id: 'tu', kind: 'sec', sec: 'turret', x: 120, y: 200, a: 0 }, { id: 'la', kind: 'sec', sec: 'laser', x: 140, y: 120, a: 0 }];
      const emps = [{ id: 'e1', skin: 'emp', t0: 0, _O: { x: 120, y: 180 }, _R: 150 }];
      const lit = (now, list) => { g.clearRect(0, 0, 400, 400); const s = Security.drawGlow(g, list || marks, { k: 50, gm: true, t: 1, now, emps, px: 0.02, mps: 2 }); const d = g.getImageData(0, 0, 400, 400).data; let a = 0; for (let i = 3; i < d.length; i += 4) a += d[i]; return { a, cut: s.cut }; };
      const off = lit(1000); const back = lit(6500); const far = Security.drawGlow(g, [{ id: 'f', kind: 'sec', sec: 'turret', x: 390, y: 390, a: 0 }], { k: 50, gm: true, t: 1, now: 1000, emps: [{ ...emps[0], _O: { x: 0, y: 0 }, _R: 100 }], px: 0.02, mps: 2 });
      return { off: off.a, cut: off.cut, back: back.a, backCut: back.cut, farCut: far.cut };
    })()`);
    t.eq(r.cut, 2, 'both pieces cut 1 s in', r);
    t.ok(r.off < r.back * 0.2, 'their glow is out', r);
    t.eq([r.backCut, r.farCut], [0, 0], 'back after 6 s; one outside the EMP is not touched', r);
  });

  area.quick('Every grenade lands with a flash and a shock ring on the spot (about a quarter of a second, small), then its own look goes on', async (t) => {
    const r = await t.g(`(() => {
      const k = 20; const W = 240; const c = document.createElement('canvas'); c.width = c.height = W; const g = c.getContext('2d', { willReadFrequently: true });
      const lum = (x, y) => { const d = g.getImageData(x - 1, y - 1, 3, 3).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; return s / 9; };
      const tpl = { cx: W / 2, cy: W / 2, R: 4 * k }; const out = {};
      const ring = (u) => Math.min(Grenades.IMPACT_R * k, tpl.R) * Grenades.impactAt(u).ring;
      for (const skin of ['frag', 'flashbang', 'smoke', 'emp']) {
        const at = (u) => { g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, W, W);
          const i0 = Grenades.stats.impact; const d0 = Grenades.stats.drawn;
          Grenades.draw(g, { id: 'imp-' + skin, skin, t0: 0 }, tpl, null, u * 1000, { cell: k, px: 1 });
          return { impact: Grenades.stats.impact - i0, drawn: Grenades.stats.drawn - d0 }; };
        const a = at(0.02); const core = lum(W / 2, W / 2);
        const b = at(0.14); const rr = ring(0.14); const onRing = lum(Math.round(W / 2 + rr), W / 2);
        const c2 = at(0.6);
        out[skin] = { early: a.impact, core: Math.round(core), ringPx: Math.round(rr), onRing: Math.round(onRing), mid: b.impact, late: c2.impact, lateDrawn: c2.drawn };
      }
      return { out, T: Grenades.IMPACT_T, gone: Grenades.impactAt(Grenades.IMPACT_T), at0: !!Grenades.impactAt(0) };
    })()`);
    t.ok(r.T >= 0.2 && r.T <= 0.35 && r.at0 && r.gone === null, 'the impact lasts about a quarter of a second', r);
    for (const [skin, o] of Object.entries(r.out)) {
      t.ok(o.early === 1 && o.mid === 1, `${skin}: the flash and ring are drawn in the first moments`, o);
      t.ok(o.core > 200, `${skin}: a white-hot flash on the spot`, o);
      t.ok(o.ringPx > 15 && o.ringPx <= 48 && o.onRing > 90, `${skin}: a bright ring, on the spot (at most 2.4 squares out)`, o);
      t.ok(o.late === 0 && o.lateDrawn === 1, `${skin}: then only its own look`, o);
    }
  });

  // (Glinn 25 Dec 2026: a smoke of 100 m drew 12 000 puffs in every frame)
  area.quick('A huge smoke or gas cloud draws no more puffs than one of 20 m, and the smoke still covers its area', async (t) => {
    const r = await t.g(`(() => {
      const k = 2; const W = 240; const c = document.createElement('canvas'); c.width = c.height = W; const g = c.getContext('2d', { willReadFrequently: true });
      let n = 0; const real = g.drawImage; g.drawImage = function (...a) { n++; return real.apply(this, a); };
      const out = {};
      for (const skin of ['smoke', 'teargas', 'poisongas']) for (const sq of [2.5, 10, 50]) {
        g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.clearRect(0, 0, W, W); n = 0;
        const R = sq * k; const tpl = { kind: 'circle', cx: W / 2, cy: W / 2, R, extent: 2 * R, origin: { x: W / 2, y: W / 2 }, poly: [] };
        Grenades.draw(g, { id: 'huge-' + skin, skin, shape: 'sphere', t0: 0 }, tpl, null, 6000, { cell: k, px: 1, flat: true });
        g.setTransform(1, 0, 0, 1, 0, 0); const d = g.getImageData(0, 0, W, W).data; let thin = 255;
        for (let i = 0; i < 24; i++) for (const f of [0, 0.25, 0.5, 0.75]) { const x = Math.round(W / 2 + Math.cos(i / 24 * 6.2832) * R * f); const y = Math.round(W / 2 + Math.sin(i / 24 * 6.2832) * R * f); thin = Math.min(thin, d[(y * W + x) * 4 + 3]); }
        out[skin + sq] = { n, thin };
      }
      return out;
    })()`);
    for (const skin of ['smoke', 'teargas', 'poisongas']) {
      t.ok(r[skin + '2.5'].n < 80 && r[skin + '10'].n > 400 && r[skin + '50'].n === r[skin + '10'].n, `${skin}: as many puffs at 100 m as at 20 m`, r);
      if (skin === 'smoke') t.ok(r[skin + '50'].thin > 200, 'the smoke: no hole in it at 100 m', r);
    }
  });

  area.deep('On the TV each grenade starts with a bang, then its own sound: Smoke goes bang, then hiss; nothing bangs twice', async (t) => {
    await red(t, true);
    const sfx0 = t.settings.sfxOn;
    if (!sfx0) await t.g(`window.ts.settings({ sfxOn: true })`);
    try {
      if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
      const k = t.store.map(own).grid.size;
      t.handle('spell.clear', { mapId: own }); await t.settle();
      const BANG = 'grenade-bang.wav';
      const got = {};
      for (const skin of ['frag', 'flashbang', 'smoke', 'emp']) {
        const n0 = ((await t.sound()).asked || []).length;
        const want = await t.g(`(() => { const m = ${JSON.stringify(t.settings.sfxMap || {})}; const own = m[${JSON.stringify(skin)}] ? 'x/' + m[${JSON.stringify(skin)}].split(/[\\\\/]/).pop() : FXDATA.spellSound(${JSON.stringify(skin)}); const b = FXDATA.spellBang(${JSON.stringify(skin)}, own); return { own: decodeURIComponent(own.split('/').pop()), bang: b ? b.url.split('/').pop() : null, after: b ? b.after : 0 }; })()`);
        const r = t.handle('spell.add', { mapId: own, name: skin, shape: 'sphere', size: 15, skin, x: 14 * k, y: 8 * k, mode: skin === 'smoke' ? 'stay' : 'burst' });
        await t.until(async () => { const a = ((await t.sound()).asked || []).slice(n0).filter((x) => x.skin === skin); return a.length >= (want.bang ? 2 : 1) ? a : null; }, 6000, `the ${skin}'s sounds`);
        await t.sleep(700);
        const all = ((await t.sound()).asked || []).slice(n0).filter((x) => x.skin === skin);
        got[skin] = { files: all.map((x) => x.file), gap: all.length > 1 ? all[1].at - all[0].at : 0, want };
        t.handle('spell.remove', { mapId: own, id: r.selected }); await t.settle();
      }
      for (const [skin, g] of Object.entries(got)) {
        const bangs = g.files.filter((f) => f === BANG || f === 'moment-explosion.wav').length;
        t.ok(bangs === 1, `${skin}: one bang, not two`, g);
        if (g.want.bang) t.eq(g.files, [BANG, g.want.own], `${skin}: the bang first, then its own sound`);
        else t.eq(g.files, [g.want.own], `${skin}: its own sound is the explosion, its bang`);
      }
      t.ok(got.smoke.files[0] === BANG && got.smoke.files[1] === got.smoke.want.own && got.smoke.gap >= 300 && got.smoke.gap < 700, 'Smoke: bang, then the hiss a third of a second later', got.smoke);
      const d = await t.sound();
      t.ok(!d.errors.includes(BANG) && d.src.includes(BANG), 'the bang\'s file is there and plays', { errors: d.errors, src: d.src.slice(-8) });
      t.ok(d.testVolume < 1, 'played through the sound engine at the self-test\'s volume', d.testVolume);
    } finally {
      t.handle('spell.clear', { mapId: own });
      if (!sfx0) await t.g(`window.ts.settings({ sfxOn: ${JSON.stringify(sfx0)} })`);
      await red(t, false);
    }
  }, { ms: 60000 });

  // (7 Dec 2026, Glinn: "For now make them by code") scripts/make-area-sfx.js makes sfx/area-<look>.wav
  area.deep('The eleven Cyberpunk RED areas each have a sound of their own, made by code; on the TV placing one plays it once, and an area placed before sounds as its new look', async (t) => {
    const fs = require('fs'); const path = require('path');
    await red(t, true);
    const sfx0 = t.settings.sfxOn;
    if (!sfx0) await t.g(`window.ts.settings({ sfxOn: true })`);
    try {
      const ids = await t.g(`[...Grenades.CP].map((id) => [id, FXDATA.spellSound(id)])`);
      t.eq(ids.length, 11, 'eleven looks');
      t.eq(new Set(ids.map(([, f]) => f)).size, 11, 'eleven different files');
      const bad = [];
      for (const [id, f] of ids) {
        const p = path.join(__dirname, '..', '..', 'renderer', f);
        if (f !== `sfx/area-${id}.wav` || !fs.existsSync(p)) { bad.push([id, f]); continue; }
        const b = fs.readFileSync(p); const n = (b.length - 44) / 2; let pk = 0; let ss = 0;
        for (let i = 0; i < n; i++) { const v = b.readInt16LE(44 + i * 2) / 32768; pk = Math.max(pk, Math.abs(v)); ss += v * v; }
        const sec = n / b.readUInt32LE(24); const db = 10 * Math.log10(ss / n);
        if (b.toString('ascii', 0, 4) !== 'RIFF' || b.readUInt16LE(22) !== 1 || sec < 1.5 || sec > 4.2 || pk < 0.5 || pk > 0.9 || db < -21 || db > -14) bad.push([id, { sec, pk, db }]);
      }
      t.eq(bad, [], 'each file is there, mono, 1.5 to 4.2 s long, about as loud as the spell sounds, and never clips');
      if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
      const k = t.store.map(own).grid.size;
      t.handle('spell.clear', { mapId: own }); await t.settle();
      const cast = async (name, skin) => {
        const n0 = ((await t.sound()).asked || []).length;
        const r = t.handle('spell.add', { mapId: own, name, shape: 'sphere', size: 15, skin, x: 14 * k, y: 8 * k, mode: 'burst' });
        await t.until(async () => ((await t.sound()).asked || []).length > n0, 6000, `the sound of ${name}`);
        await t.sleep(600);
        const files = ((await t.sound()).asked || []).slice(n0).map((x) => x.file);
        t.handle('spell.remove', { mapId: own, id: r.selected }); await t.settle();
        return files;
      };
      const mine = t.settings.sfxMap || {};
      if (!mine.autofire) t.eq(await cast('Autofire', 'autofire'), ['area-autofire.wav'], 'Autofire plays its own sound, once, with no grenade\'s bang before it');
      if (!mine.teargas) t.eq(await cast('Tear gas', 'teargas'), ['area-teargas.wav'], 'Tear gas plays its own sound');
      if (!mine.shotgun) t.eq(await cast('Shotgun spread', 'earth'), ['area-shotgun.wav'], 'a Shotgun spread placed before (kept in the map as Earth) sounds as a shotgun');
      t.eq(await cast('My wall', 'earth'), [(mine.earth || 'earth.wav').split(/[\\/]/).pop()], 'an Earth area with another name still sounds as Earth');
      const d = await t.sound();
      t.ok(!d.errors.some((e) => /^area-/.test(e)), 'none of them failed to play', d.errors);
      t.ok(d.testVolume < 1, 'played through the sound engine at the self-test\'s volume', d.testVolume);
    } finally {
      t.handle('spell.clear', { mapId: own });
      if (!sfx0) await t.g(`window.ts.settings({ sfxOn: ${JSON.stringify(sfx0)} })`);
      await red(t, false);
    }
  }, { ms: 60000 });

  area.deep('On the TV each grenade draws its impact (flash and ring) as it lands', async (t) => {
    await red(t, true);
    try {
      if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
      const k = t.store.map(own).grid.size;
      t.handle('spell.clear', { mapId: own }); await t.settle();
      for (const skin of ['frag', 'flashbang', 'smoke', 'emp']) {
        const i0 = await t.t('Grenades.stats.impact');
        const r = t.handle('spell.add', { mapId: own, name: skin, shape: 'sphere', size: 15, skin, x: 14 * k, y: 8 * k, mode: skin === 'smoke' ? 'stay' : 'burst' });
        await t.until(async () => (await t.t('Grenades.stats.impact')) > i0, 3000, `the ${skin}'s impact on the TV`);
        t.ok(true, `${skin}: the impact drawn on the TV`);
        // a picture of its first moment: the TV's clock held at 0.09 s after the throw for the picture, then let go
        const t0 = t.store.map(own).spells.find((s) => s.id === r.selected).t0;
        await t.t(`(() => { window.__realNow = window.__realNow || Date.now; Date.now = () => ${t0 + 90}; return true; })()`);
        try { await t.sleep(200); await t.shot(t.tv(), `grenade-${skin}-impact`); } finally { await t.t('(() => { if (window.__realNow) Date.now = window.__realNow; return true; })()'); }
        await t.sleep(300);
        t.handle('spell.remove', { mapId: own, id: r.selected }); await t.settle();
      }
    } finally {
      t.handle('spell.clear', { mapId: own });
      await red(t, false);
    }
  }, { ms: 60000 });

  // (7 Dec 2026, Glinn: "Make all grenade type areas have a little short screen shake on exploding.")
  area.quick('What goes off with a bang jolts the picture: little (at most a ninth of an inch) and short (at most half a second); guns, fire and acid do not', async (t) => {
    const r = await t.g(`(() => { const now = 1e12; const at = (skin, ms, name) => Grenades.shake([{ id: 'j', name: name || skin, skin, t0: now - ms }], now);
      const out = { looks: Object.keys(Grenades.SHAKE), max: 0, long: 0, quiet: [], late: [], none: [] };
      for (const [skin, [amp, dur]] of Object.entries(Grenades.SHAKE)) {
        let peak = 0; for (let ms = 0; ms <= 600; ms += 4) { const s = at(skin, ms); peak = Math.max(peak, Math.hypot(s.x, s.y)); if (ms / 1000 >= dur && (s.x || s.y || s.k)) out.late.push(skin); }
        if (!(peak > 0.008)) out.quiet.push(skin);
        out.max = Math.max(out.max, peak, amp); out.long = Math.max(out.long, dur);
      }
      for (const skin of ['autofire', 'suppress', 'shotgun', 'flamer', 'burnground', 'acidspill', 'fire', 'earth']) { const s = at(skin, 60); if (s.x || s.y || s.k) out.none.push(skin); }
      const two = Grenades.shake([{ id: 'a', skin: 'frag', t0: now - 60 }, { id: 'b', skin: 'charge', t0: now - 60 }], now);
      return { ...out, before: at('frag', -50), old: at('radiant', 60, 'Explosive charge').k, plain: at('radiant', 60, 'My light').k, two: two.k, charge: at('charge', 60).k, frag: at('frag', 60).k }; })()`);
    t.eq(r.looks.slice().sort(), ['charge', 'emp', 'flashbang', 'frag', 'incendiary', 'poisongas', 'smoke', 'sonicblast', 'teargas'], 'nine looks jolt: the grenades, the charge, the blast, the canisters');
    t.eq(r.quiet, [], 'each of them moves the picture');
    t.eq(r.late, [], 'none of them after its time');
    t.ok(r.max <= 0.115 && r.long <= 0.5, 'little and short: at most 0.11 inches, at most half a second', { max: r.max, long: r.long });
    t.eq(r.none, [], 'guns, fire and acid do not jolt, nor does a fantasy look');
    t.ok(r.before.x === 0 && r.before.y === 0 && r.before.k === 0, 'nothing before it lands', r.before);
    t.ok(r.charge > r.frag && r.frag > 0, 'a charge jolts harder than a grenade', r);
    t.ok(r.old > 0 && r.plain === 0, 'an Explosive charge placed before the new looks jolts too; another Radiant area does not', r);
    t.ok(Math.abs(r.two - r.charge) < 1e-9, 'two at once: the zoom follows the stronger one', r);
  });

  area.deep('On the TV a grenade jolts the picture for a moment and lets go of it; the zoom stays tiny; the GM\'s view stays calm', async (t) => {
    await red(t, true);
    try {
      if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
      const k = t.store.map(own).grid.size;
      t.handle('spell.clear', { mapId: own }); await t.settle();
      const watch = `(() => { const el = document.querySelector('.sv'); const log = window.__jolt = []; const t0 = performance.now(); const f = () => { log.push([Math.round(performance.now() - t0), el.style.transform]); if (performance.now() - t0 < 1600) requestAnimationFrame(f); }; requestAnimationFrame(f); return !!el; })()`;
      t.ok(await t.t(watch), 'the TV\'s picture is there');
      await t.g(watch);
      await t.sleep(150);
      const r = t.handle('spell.add', { mapId: own, name: 'Grenade', shape: 'sphere', size: 15, skin: 'frag', x: 14 * k, y: 8 * k, mode: 'burst' });
      await t.sleep(1700);
      const tv = await t.t('window.__jolt'); const gm = await t.g('window.__jolt');
      const moved = tv.filter(([, tf]) => /translate\(/.test(tf));
      const zooms = moved.map(([, tf]) => Number((/scale\(([\d.]+)\)/.exec(tf) || [0, 1])[1]));
      const far = moved.map(([, tf]) => { const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(tf); return m ? Math.hypot(Number(m[1]), Number(m[2])) : 0; });
      t.ok(moved.length >= 3, 'the TV\'s picture moves for a few frames', { frames: moved.length, of: tv.length });
      t.ok(moved.length && moved[moved.length - 1][0] - moved[0][0] <= 520, 'for less than half a second', moved.length ? [moved[0][0], moved[moved.length - 1][0]] : null);
      t.ok(Math.max(0, ...far) > 0.5 && Math.max(0, ...far) < 40, 'by a few pixels', Math.max(0, ...far));
      t.ok(Math.max(1, ...zooms) <= 1.02, 'with a zoom of at most 2 % to hide the edges', Math.max(1, ...zooms));
      t.eq(tv[tv.length - 1][1], '', 'then it lets go of the picture');
      t.ok(gm.every(([, tf]) => !tf), 'the GM\'s view stays calm', gm.filter(([, tf]) => tf).slice(0, 3));
      t.handle('spell.remove', { mapId: own, id: r.selected }); await t.settle();
    } finally {
      t.handle('spell.clear', { mapId: own });
      await red(t, false);
    }
  }, { ms: 60000 });

  area.deep('On the TV: a Frag and a Smoke grenade draw in their looks; an EMP cuts the light it reaches and the light comes back', async (t) => {
    await red(t, true);
    try {
      if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
      const m = t.store.map(own); const k = m.grid.size;
      t.handle('spell.clear', { mapId: own });
      t.handle('light.update', { mapId: own, darkness: 0.8 });
      t.handle('fx.add', { mapId: own, kind: 'light', preset: 'light', x: 8 * k, y: 6 * k, bright: 10, dim: 20, color: '#ffb347' });
      await t.settle();
      const drawn = () => t.t('Grenades.stats.drawn');
      for (const skin of ['frag', 'smoke']) {
        const n0 = await drawn();
        const r = t.handle('spell.add', { mapId: own, name: skin, shape: 'sphere', size: 15, skin, x: 14 * k, y: 8 * k, mode: skin === 'smoke' ? 'stay' : 'burst' });
        await t.until(async () => (await drawn()) > n0 + 5, 6000, `the ${skin} on the TV`);
        t.ok(true, `${skin} drawn by grenades.js on the TV`);
        await t.sleep(600); await t.shot(t.tv(), `grenade-${skin}`);
        t.handle('spell.remove', { mapId: own, id: r.selected }); await t.settle();
      }
      const lit = await t.until(() => t.t(`(() => { const s = window.__table.debug().fx; return s && s.lights >= 1 ? s : null; })()`), 6000, 'the light on the TV');
      t.eq(lit.empCut || 0, 0, 'the light burns before the EMP');
      const r = t.handle('spell.add', { mapId: own, name: 'EMP', shape: 'sphere', size: 20, skin: 'emp', x: 8.5 * k, y: 6 * k, mode: 'burst' });
      const cut = await t.until(() => t.t(`(() => { const s = window.__table.debug().fx; return s && s.empCut > 0 ? s.empCut : null; })()`), 3000, 'the EMP cuts the light');
      t.ok(cut >= 1, 'the EMP cuts the light', cut);
      await t.shot(t.tv(), 'grenade-emp');
      const back = await t.until(() => t.t(`(() => { const s = window.__table.debug().fx; return s && !s.empCut ? true : null; })()`), 8000, 'the light comes back');
      t.ok(back, 'the light comes back');
      t.handle('spell.remove', { mapId: own, id: r.selected });
    } finally {
      t.handle('spell.clear', { mapId: own });
      await red(t, false);
    }
  }, { ms: 90000 });

  // ---- 7 Dec 2026: the other eleven areas of Cyberpunk RED, in looks of their own (Glinn's mock-ups) ----
  const CP11 = { Autofire: 'autofire', 'Suppressive fire': 'suppress', 'Shotgun spread': 'shotgun', Flamethrower: 'flamer', 'Burning ground': 'burnground', 'Incendiary grenade': 'incendiary', 'Explosive charge': 'charge',
    'Tear gas': 'teargas', 'Poison gas': 'poisongas', 'Acid spill': 'acidspill', 'Sonic blast': 'sonicblast' };
  area.quick('Cyberpunk RED: its eleven other areas have looks of their own, listed with a tile picture each; an area placed before is drawn in the new look; the D&D and PF2 looks are as they were', async (t) => { await red(t, true); try {
    const pre = await t.g(`Object.fromEntries(FXDATA.spellsFor('cpred').filter((p) => ${JSON.stringify(Object.keys(CP11))}.includes(p.name)).map((p) => [p.name, p.skin]))`);
    t.eq(Object.keys(CP11).map((n) => pre[n]), Object.values(CP11), 'the eleven presets and their looks');
    const looks = await t.g(`FXDATA.looksFor('cpred').map(([id]) => id).join(',')`);
    t.eq(looks, 'autofire,suppress,shotgun,flamer,burnground,incendiary,charge,frag,flashbang,smoke,teargas,poisongas,acidspill,sonicblast,lightning,emp', 'the looks of Cyberpunk RED');
    t.ok(await t.g(`${JSON.stringify(Object.values(CP11))}.every((k) => Grenades.has(k) && Grenades.CP.has(k) && FXDATA.SKINS[k].cp)`), 'grenades.js draws them');
    // the fantasy looks: the lists of D&D 2014, 2024 and PF2 (ids and colours) as they were before (a hash of them)
    const lists = await t.g(`(() => { const s = ['dnd2014', 'dnd2024', 'pf2'].map((R) => FXDATA.looksFor(R).map(([id, k]) => id + ':' + k.c + k.l + k.d).join(',')).join('|');
      let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619) >>> 0; } return x.toString(16); })()`);
    t.eq(lists, '43e7ca3b', 'the D&D and PF2 looks: the same list as before');
    // an old Cyberpunk area (its preset's name and the fantasy look it borrowed) is drawn in the new look; a hand-made one keeps its look
    const old = await t.g(`(() => { const L = RULES_CPRED.lookOf; return { a: L({ name: 'Autofire', skin: 'earth' }), b: L({ name: 'Tear gas', skin: 'poison' }), c: L({ name: 'My wall', skin: 'earth' }), d: L({ name: 'Autofire', skin: 'fire' }), e: L({ name: 'Acid spill', skin: 'acid' }) }; })()`);
    t.eq(old, { a: 'autofire', b: 'teargas', c: 'earth', d: 'fire', e: 'acidspill' }, 'an area placed before: its new look (only a preset with the look it borrowed)');
    const via = await t.g(`(() => { const c = document.createElement('canvas'); c.width = c.height = 200; const n0 = Grenades.stats.cp; const sp = { id: 'old-af', name: 'Autofire', skin: 'earth', shape: 'line', size: 20, width: 2, x: 10, y: 100, t0: 1e6, mode: 'burst' };
      FX.spell(c.getContext('2d'), sp, Geom.template({ type: 'square', size: 20, angle: 0, ox: 0, oy: 0 }, sp), null, 1e6 + 500, { cell: 20, px: 1 }); return { drawn: Grenades.stats.cp - n0, kept: sp.skin }; })()`);
    t.eq(via, { drawn: 1, kept: 'earth' }, 'drawn in the new look, the area itself unchanged (an older version still opens it)');
    // the tile pictures: one for each, set on the page for the looks' tiles
    await t.g('SpellGL.allowSoft(true)'); await t.g('SpellGL.warmCP()');
    const tiles = await t.g(`(async () => { await FxThumbs.areaTilesOn(); const st = getComputedStyle(document.documentElement);
      return Object.fromEntries([...Grenades.CP].map((id) => [id, (st.getPropertyValue('--cp-tile-' + id) || '').length])); })()`);
    t.ok(Object.values(CP11).every((id) => tiles[id] > 3000), 'a tile picture for each of the eleven', tiles);
  } finally { await red(t, false); } }, { ms: 240000 });

  area.quick('Cyberpunk RED looks: each draws inside its area, plays its arrival and keeps what stays; fire is warm, tear gas pale, poison green, acid yellow-green', async (t) => { await red(t, true); try {
    await t.g('SpellGL.allowSoft(true)'); const gl = await t.g('SpellGL.warmCP()');
    t.eq(gl.cp, 'ready', 'their fields are drawn by the graphics card', gl);
    const r = await t.g(`(() => {
      const k = 12; const cell = 2 * k; const W = 520; const H = 360; const out = {}; const eye = FX.riseEye(); FX.setRise(0, 0, 0); // (point 14: a picture with no table: no table's eye, as a tile)
      const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true });
      const m = document.createElement('canvas'); m.width = W; m.height = H; const mg = m.getContext('2d', { willReadFrequently: true });
      const presets = Object.fromEntries(FXDATA.spellsFor('cpred').map((p) => [p.skin, p]));
      for (const id of Grenades.CP) {
        const p = presets[id]; const sp = { id: 'meas-' + id, name: p.name, skin: id, shape: p.shape, size: p.size, width: p.width, angle: 15, x: p.shape === 'sphere' ? W / 2 : p.shape === 'cube' ? W / 2 : 20, y: p.shape === 'cube' ? 60 : H / 2, t0: 1e6, mode: p.mode };
        if (p.shape === 'cube') sp.angle = 90; if (p.shape === 'line') sp.angle = 0;
        const tpl = Geom.template({ type: 'square', size: cell, angle: 0, ox: 0, oy: 0 }, sp);
        // masks: the area grown by half a square (what may be drawn on), and shrunk by a third of one (its colour, away from the outline)
        const mask = (grow) => { mg.setTransform(1, 0, 0, 1, 0, 0); mg.clearRect(0, 0, W, H); mg.globalCompositeOperation = 'source-over'; Geom.tracePath(mg, tpl); mg.fillStyle = '#fff'; mg.fill();
          mg.lineWidth = Math.abs(grow) * 2; mg.strokeStyle = '#fff'; if (grow < 0) mg.globalCompositeOperation = 'destination-out'; Geom.tracePath(mg, tpl); mg.stroke(); return mg.getImageData(0, 0, W, H).data; };
        const big = mask(cell * 0.5); const gun = ["autofire", "suppress", "shotgun"].includes(id); const ox = tpl.origin.x, oy = tpl.origin.y; const core = mask(-cell * 0.35); // (a gun: its casings fall by the shooter, outside the area, as in the mock-ups)
        const at = (u) => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); FX.spell(g, sp, tpl, null, sp.t0 + u * 1000, { cell, px: 1, alpha: 1 });
          const d = g.getImageData(0, 0, W, H).data; let all = 0, outA = 0, inA = 0, R = 0, G = 0, B = 0, lum = 0, cov = 0, n = 0;
          for (let i = 0; i < d.length; i += 4) { const a = d[i + 3] / 255; all += a; if (!big[i + 3] && !(gun && Math.hypot(((i >> 2) % W) - ox, Math.floor((i >> 2) / W) - oy) < 2.2 * cell)) outA += a;
            if (core[i + 3] > 128) { n++; inA += a; if (a > 0.08) cov++; R += d[i] * a; G += d[i + 1] * a; B += d[i + 2] * a; lum += (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) * a; } }
          return { all: Math.round(all), out: all ? Math.round((outA / all) * 1000) / 1000 : 0, cov: n ? Math.round((cov / n) * 100) / 100 : 0, rgb: inA ? [R / inA, G / inA, B / inA].map(Math.round) : [0, 0, 0], lum: inA ? Math.round(lum / inA) : 0 }; };
        const stay = p.mode === 'stay'; const peak = Grenades.PEAK[id];
        out[id] = { stay, peak: at(peak), late: at(stay ? 30 : 10), later: at(stay ? 31.3 : 12), spentLate: Grenades.spent(sp, sp.t0 + 10000), spentPeak: Grenades.spent(sp, sp.t0 + peak * 1000) };
      }
      FX.riseSet(eye); return out;
    })()`);
    for (const [id, o] of Object.entries(r)) {
      t.ok(o.peak.all > 50 && o.peak.out < 0.04 && o.late.out < 0.04, `${id}: drawn inside its area (less than 4 % of it outside, half a square round it)`, o);
      if (o.stay) t.ok(o.late.all > 0.25 * o.peak.all && o.later.all > 0.25 * o.peak.all && Math.abs(o.late.all - o.later.all) < 0.5 * o.late.all, `${id}: it stays (as much after half a minute, and still there a second later)`, o);
      else t.ok(o.late.all > 0 && o.late.lum * o.late.all < 0.6 * o.peak.lum * o.peak.all && o.spentPeak === 0 && o.spentLate === 1, `${id}: the burst plays out (less than 60 % of its light after); what it leaves stays; its outline then dashed`, o);
    }
    const warm = (c) => c[0] > c[1] && c[1] > c[2] && c[0] - c[2] > 60;
    for (const id of ['flamer', 'burnground', 'incendiary']) t.ok(warm(r[id].peak.rgb) && (id === 'flamer' || warm(r[id].late.rgb)), `${id}: warm (red over green over blue; the flamethrower while it burns, then it leaves its scorch)`, r[id]);
    const tg = r.teargas.late.rgb; t.ok(tg[0] > 140 && tg[1] > 140 && Math.max(...tg) - Math.min(...tg) < 90 && r.teargas.late.cov > 0.6, 'tear gas: pale, it fills its circle', r.teargas.late);
    const pg = r.poisongas.late.rgb; t.ok(pg[1] > pg[0] && pg[1] > pg[2] + 40 && r.poisongas.late.cov > 0.5, 'poison gas: green, it fills most of its circle', r.poisongas.late);
    const ac = r.acidspill.late.rgb; t.ok(ac[1] > ac[0] && ac[0] > ac[2] && ac[1] - ac[2] > 60, 'acid: yellow-green', r.acidspill.late);
  } finally { await red(t, false); } }, { ms: 240000 });

  area.quick('Cyberpunk RED looks: a fantasy look (Fire) is drawn as before; the eleven make nothing new while they play', async (t) => { await red(t, true); try {
    await t.g('SpellGL.allowSoft(true)'); await t.g('SpellGL.warmCP()');
    const r = await t.g(`(() => {
      const h = (c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let x = 2166136261; for (let i = 0; i < d.length; i += 7) { x ^= d[i] >> 3; x = Math.imul(x, 16777619) >>> 0; } return x.toString(16); };
      const shot = (skin, off) => { SpellGL.setOff(off); const eye = FX.riseEye(); FX.setRise(0, 0, 0); /* (point 14: a picture with no table: no table eye, as a tile) */ try { const c = document.createElement('canvas'); c.width = 240; c.height = 240; const g = c.getContext('2d', { willReadFrequently: true });
        const sp = { id: 'zh-' + skin, skin, shape: 'sphere', size: 4 * Geom.unit().cell, x: 120, y: 120, t0: 1e6, mode: 'stay' }; const tpl = Geom.template({ type: 'square', size: 24, angle: 0, ox: 0, oy: 0 }, sp);
        const n0 = Grenades.stats.cp; FX.spell(g, sp, tpl, null, 1e6 + 4000, { cell: 24, px: 1, alpha: 1 }); return h(c) + (Grenades.stats.cp - n0 ? '+cp' : ''); } finally { SpellGL.setOff(false); FX.riseSet(eye); } };
      // the same area played for 3 s at 60 frames: the canvases on the page before and after (none made per frame)
      const live = () => document.querySelectorAll('canvas').length;
      const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); const made = {};
      const presets = Object.fromEntries(FXDATA.spellsFor('cpred').map((p) => [p.skin, p]));
      const make = document.createElement.bind(document); let n = 0; document.createElement = (x, ...a) => { if (String(x).toLowerCase() === 'canvas') n++; return make(x, ...a); };
      try {
        for (const id of Grenades.CP) { const p = presets[id]; const sp = { id: 'pl-' + id, name: p.name, skin: id, shape: p.shape, size: p.size, width: p.width, angle: 0, x: 40, y: 200, t0: Date.now(), mode: p.mode };
          const tpl = Geom.template({ type: 'square', size: 16, angle: 0, ox: 0, oy: 0 }, sp);
          for (let f = 0; f < 200; f++) FX.spell(g, sp, tpl, null, sp.t0 + f * 16, { cell: 16, px: 1 }); // (played once: that makes its sprites)
          const n0 = n; for (let f = 0; f < 200; f++) { g.clearRect(0, 0, 600, 400); FX.spell(g, sp, tpl, null, sp.t0 + f * 16, { cell: 16, px: 1 }); } made[id] = n - n0; }
      } finally { document.createElement = make; }
      return { fire: shot('fire', false), fire2d: shot('fire', true), made };
    })()`);
    // (the graphics card's canvas grows with the largest area drawn so far, and the smaller picture is taken from it a hair differently: any of the three; the third since 24 Dec 2026, the released 4.0 gives it too)
    t.eq([['70fd5a9', 'cb29b298', '66733875'].includes(r.fire), r.fire2d], [true, 'a8473612'], 'Fire drawn as before, by the graphics card and without it (pixel hash on this PC; another graphics card may differ)');
    t.ok(Object.values(r.made).every((v) => v <= 2), 'no new canvases while they play (sprites made once)', r.made);
  } finally { await red(t, false); } }, { ms: 240000 });

  area.deep('On the TV: the eleven Cyberpunk RED areas in their looks, as they arrive and as they are at their fullest', async (t) => {
    await red(t, true);
    try {
      if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
      const k = t.store.map(own).grid.size;
      t.handle('spell.clear', { mapId: own }); await t.settle();
      await t.t('SpellGL.allowSoft(true)'); await t.t('SpellGL.warmCP()');
      const P = await t.g(`Object.fromEntries(FXDATA.spellsFor('cpred').map((p) => [p.skin, p]))`);
      const PEAK = await t.g('Grenades.PEAK');
      const ARRIVE = { autofire: 0.1, suppress: 0.2, shotgun: 0.035, flamer: 0.14, burnground: 0.3, incendiary: 0.1, charge: 0.035, teargas: 0.5, poisongas: 0.8, acidspill: 0.4, sonicblast: 0.1 };
      for (const id of Object.values(CP11)) {
        const p = P[id]; const n0 = await t.t('Grenades.stats.cp');
        const r = t.handle('spell.add', { mapId: own, name: p.name, shape: p.shape, size: p.size, width: p.width, skin: id, x: (p.shape === 'line' ? 3 : 12) * k, y: (p.shape === 'cube' ? 5 : 8) * k, angle: p.shape === 'cube' ? 90 : 0, mode: p.mode });
        await t.until(async () => (await t.t('Grenades.stats.cp')) > n0, 6000, `the ${id} on the TV`);
        const t0 = t.store.map(own).spells.find((s) => s.id === r.selected).t0;
        const hold = async (u, name) => { await t.t(`(() => { window.__realNow = window.__realNow || Date.now; Date.now = () => ${t0 + Math.round(u * 1000)}; return true; })()`);
          try { await t.sleep(250); await t.shot(t.tv(), name); } finally { await t.t('(() => { if (window.__realNow) Date.now = window.__realNow; return true; })()'); } };
        await hold(ARRIVE[id], `area-${id}-arrive`); await hold(p.mode === 'stay' ? 30 : PEAK[id], `area-${id}`);
        if (p.mode !== 'stay') await hold(10, `area-${id}-left`);
        t.ok(true, `${id}: drawn on the TV`);
        t.handle('spell.remove', { mapId: own, id: r.selected }); await t.settle();
      }
    } finally {
      t.handle('spell.clear', { mapId: own });
      await red(t, false);
    }
  }, { ms: 180000 });
};
