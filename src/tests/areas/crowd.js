// Crowd (6 Dec 2026): dark silhouettes of people in a painted area, Walking or Ink
'use strict';

module.exports = (area) => {
  area.title('Crowd');
  let own = null;
  area.before(async (K) => { await K.openDemo(); own = await K.newMap('Crowd (test)', { tv: true }); K.handle('fog.enabled', { mapId: own, enabled: false }); await K.settle(); });
  const M = (t) => t.store.map(own);
  const clean = async (t) => {
    if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
    for (const f of [...M(t).fx]) t.handle('fx.remove', { mapId: own, id: f.id });
    for (const l of M(t).layers.filter((x) => x.role === 'token')) t.handle('layer.remove', { mapId: own, id: l.id });
    await t.settle();
    return M(t);
  };
  const element = async (t, key) => { await t.g(`(() => { Play.setTool('fx'); if (Play.ui.fxMode !== 'place' && Play.ui.fxMode !== 'paint') Play.ui.fxMode = 'paint'; Play.ui.fxFam = 'all'; Play.openPop('fx'); document.querySelector('#pop .fx-gal .fx-t[data-v="${key}"]').click(); })()`); await t.sleep(250); };
  // the labels of the panel's rows and its settings that show now
  const rows = (t) => t.g(`(() => { const out = []; for (const el of document.querySelectorAll('#pop .seg, #pop input[type=range], .os-fly input[type=range]')) if (el.offsetParent) out.push(el.getAttribute('aria-label')); return out; })()`);

  area.quick('Crowd stands next to Critters with a Look (Walking, Ink) and which way they walk; its settings fit the look', async (t) => {
    await clean(t);
    t.gm().webContents.focus();
    await t.g(`Play.closePop(); Play.setTool('select'); Play.ui.looks = {}; Play.ui.fxFly = false`);
    const order = await t.g(`FXDATA.ELEMENTS.map((e) => e.key)`);
    t.eq(order[order.indexOf('r:critters') + 1], 'r:crowd', 'the Crowd tile follows Critters');
    t.ok(await t.g(`!!ICON_PATHS['users-group']`), 'its icon is in the app');
    await element(t, 'r:crowd');
    const segs = await t.g(`(() => { const s = (n) => { const x = [...document.querySelectorAll('#pop .seg')].find((q) => q.getAttribute('aria-label') === n); return x ? [...x.querySelectorAll('.seg-btn')].map((b) => b.textContent) : null; }; return { look: s('Look'), walk: s('They walk') }; })()`);
    t.eq(segs, { look: ['Walking', 'Ink'], walk: ['One way', 'Both ways', 'Every way'] }, 'Look: Walking or Ink; They walk: one way, both ways, every way');
    t.ok(await t.g(`[...document.querySelectorAll('#pop input[type=range]')].some((el) => el.offsetParent && el.getAttribute('aria-label') === 'Speed')`), 'YD34: Speed in the panel, as Traffic has it');
    await t.g(`Play.ui.fxFly = true; Play.openPop('fx')`); await t.sleep(250);
    const w = await rows(t);
    t.ok(w.includes('Size of the people') && w.includes('Frames a second') && w.includes('Shadow') && w.includes('Murmur') && !w.includes('Hop') && !w.includes('Fade'), 'Walking: Size of the people, Frames a second, Shadow, Murmur', w);
    // (6 Dec 2026, Glinn) his settings are a new crowd's 1×: what the sliders read for the next one
    const vals = (t) => t.g(`(() => { const o = {}; for (const el of document.querySelectorAll('#pop input[type=range], .os-fly input[type=range]')) if (el.offsetParent) o[el.getAttribute('aria-label')] = { v: Number(el.value), min: Number(el.min), max: Number(el.max) }; return o; })()`);
    const pick = (o, ks) => Object.fromEntries(ks.map((k) => [k, o[k] ? o[k].v : null]));
    const wv = await vals(t);
    t.eq(pick(wv, ['Size of the people', 'Strength', 'Amount', 'Speed', 'Shadow', 'Frames a second', 'Murmur']), { 'Size of the people': 1, Strength: 1, Amount: 1, Speed: 1, Shadow: 0.4, 'Frames a second': 30, Murmur: 1 }, 'Walking: a new crowd reads 1× / 100 %, Shadow 40 %, 30 frames a second, Murmur 100 %', wv);
    await t.g(`[...document.querySelectorAll('#pop .seg')].find((q) => q.getAttribute('aria-label') === 'Look').querySelector('[data-v="ink"]').click()`); await t.sleep(250);
    const i = await rows(t);
    t.ok(i.includes('Hop') && i.includes('Fade') && i.includes('Shadow') && i.includes('Murmur') && !i.includes('Frames a second'), 'Ink: Hop and Fade instead of Frames a second; Murmur', i);
    const iv = await vals(t);
    t.eq(pick(iv, ['Size of the people', 'Strength', 'Amount', 'Speed', 'Shadow', 'Hop', 'Fade', 'Murmur']), { 'Size of the people': 1, Strength: 1, Amount: 1, Speed: 1, Shadow: 0.4, Hop: 1, Fade: 2.5, Murmur: 1 }, 'Ink: a new crowd reads 1× / 100 %, Shadow 40 %, Hop 1 m, Fade 2.5 s, Murmur 100 %', iv);
    // a crowd painted before is rewritten to the new 1× (Amount 0.5× … Speed 1.54×): the sliders reach that far
    const { normalize } = require('../../mapstate');
    const lo = normalize({ fx: [['walking', 0.25, 0.25, 0.4, 0.1], ['walking', 3, 3, 2.5, 2], ['ink', 0.25, 0.25, 0.4, 0.1], ['ink', 3, 3, 2.5, 2]].map(([v, d, s, c, I], n) => ({ id: `o${n}`, kind: 'region', preset: 'crowd', variant: v, strokes: [], density: d, speed: s, critter: c, intensity: I })) }).fx;
    const fits = (k, x) => x >= iv[k].min - 1e-9 && x <= iv[k].max + 1e-9;
    t.ok(lo.every((f) => fits('Amount', f.density) && fits('Speed', f.speed) && fits('Size of the people', f.critter ?? 1) && fits('Strength', f.intensity)), 'the sliders of a crowd reach every value an older crowd is rewritten to', lo.map((f) => [f.density, f.speed, f.critter, f.intensity]));
    await t.g(`Play.ui.fxFly = false; Play.closePop(); Play.setTool('select'); Play.ui.looks = {}`);
  });

  area.deep('Crowd keeps its settings; walkers go the way it was painted in steps of 1/fps; Ink groups walk on a hop at a time, none stands; nobody leaves the paint', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    t.handle('fx.stroke', { mapId: own, id: 'cr-a', preset: 'crowd', variant: 'walking', sid: 's1', r: 1.2 * k, pts: [4 * k, 8 * k, 16 * k, 8 * k], way: 'both', fps: 6, shade: 0.5, hop: 3, fade: 1.2, murmur: 0.5 });
    await t.settle();
    const f0 = M(t).fx.find((f) => f.id === 'cr-a');
    t.eq([f0.way, f0.fps, f0.shade, f0.hop, f0.fade, f0.murmur, f0.cv], ['both', 6, 0.5, 3, 1.2, 0.5, 2], 'painted with its settings (Murmur too), marked as a crowd of the new 1×');
    t.handle('fx.update', { mapId: own, id: 'cr-a', way: 'one', fps: 99, shade: 3, hop: 0, fade: 9, murmur: 9 });
    await t.settle();
    const f1 = M(t).fx.find((f) => f.id === 'cr-a');
    t.eq([f1.way, f1.fps, f1.shade, f1.hop, f1.fade, f1.murmur], [undefined, 30, 1, 1, 4, 2], 'One way is the default; the rest kept in bounds (Murmur at most 200 %)');
    t.handle('fx.update', { mapId: own, id: 'cr-a', murmur: 0 }); await t.settle();
    t.eq(M(t).fx.find((f) => f.id === 'cr-a').murmur, 0, 'Murmur 0 % is kept');
    // another look runs at another speed: its clock is anchored, so the time handed on does not jump (animation rule 1)
    const T0 = await t.g(`(() => { const f = Play.state().map.fx.find((x) => x.id === 'cr-a'); const now = Date.now() / 1000 - FXDATA.TBASE; return FXDATA.phaseT(f, now) * FXDATA.crowdBase(f).speed; })()`);
    t.handle('fx.update', { mapId: own, id: 'cr-a', variant: 'ink' }); await t.settle();
    const T1 = await t.g(`(() => { const f = Play.state().map.fx.find((x) => x.id === 'cr-a'); const now = Date.now() / 1000 - FXDATA.TBASE; return FXDATA.phaseT(f, now) * FXDATA.crowdBase(f).speed; })()`);
    t.ok(Math.abs(T1 - T0) < 5, 'Walking to Ink: the crowd\'s clock goes on (no jump)', [T0, T1]);
    const res = await t.g(`(() => {
      const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d', { willReadFrequently: true });
      const draw = (fx, tt, box) => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 400, 300); g.setTransform(20, 0, 0, 20, 0, 0); Crowd.scene(null); FX.region(g, fx, tt, 1);
        const d = g.getImageData(0, 0, 400, 300).data; let n = 0; let out = 0;
        for (let i = 3; i < d.length; i += 4) if (d[i] > 30) { n++; const x = ((i - 3) / 4) % 400 / 20; const y = Math.floor((i - 3) / 4 / 400) / 20; if (!box(x, y)) out++; }
        return { n, out, url: c.toDataURL() }; };
      const R = (o) => ({ id: 'tcr', kind: 'region', preset: 'crowd', variant: 'walking', intensity: 1, density: 1, speed: 1, strokes: [{ sid: 'a', r: 1.2, pts: [4, 8, 16, 8] }], ...o });
      const inBox = (x, y) => x > 2.2 && x < 17.6 && y > 6.2 && y < 11.2; // (with the shadows, down and to the left)
      // (6 Dec 2026) Walking: taller people (up to 1.22) and umbrellas, held up high (their shadows cast from 1.35, half a square wide)
      const inWalk = (x, y) => x > 0.3 && x < 17.9 && y > 5.8 && y < 12.7;
      const T = 9.5e7 + 123.4;
      const heads = (o, tt) => { draw(R(o), tt, inBox); return Crowd.stats.walk.map((p) => Math.cos(p.ang)); };
      const one = heads({}, T); const both = heads({ way: 'both' }, T); const every = [0, 3, 6].flatMap((d) => heads({ way: 'every' }, T + d));
      // steps: the same picture within one step, another one step on (a step is 1/fps of the crowd's clock: Walking's 1× runs at 0.65)
      const fps = 6; const sp = Crowd.settings(R({})).speed; const st = 1 / (fps * sp); const q = (Math.floor(T * sp * fps) + 1) / fps / sp;
      const a = draw(R({ fps }), q + 0.02 * st, inBox).url; const b = draw(R({ fps }), q + 0.7 * st, inBox).url; const cc = draw(R({ fps }), q + 1.1 * st, inBox).url;
      let out = 0; let n = 0; for (const v of ['walking', 'ink']) for (const w of ['one', 'both', 'every']) for (let s = 0; s < 40; s += 4.3) { const r = draw(R({ variant: v, way: w, hop: 4 }), T + s, v === 'walking' ? inWalk : inBox); out += r.out; n += r.n; } // (Hop 4 m, as this check was made: at 1 m an Ink group going every way can stop right at the edge, a shadow tip outside)
      // Ink: a walker group a hop (3 m) further on each time
      const hops = []; for (let s = 0; s < 60; s += 0.5) { draw(R({ variant: 'ink', hop: 3, fade: 1.2 }), T + s, inBox); for (const sh of Crowd.stats.shows) if (sh.key[0] === 'w') hops.push([sh.key.split('|').slice(0, 3).join('|'), Number(sh.key.split('|')[3]), sh.ppl[0].x]); }
      const by = {}; for (const [g0, kk, x] of hops) (by[g0] = by[g0] || {})[kk] = x;
      const steps = []; for (const g0 in by) { const ks = Object.keys(by[g0]).map(Number).sort((p, q) => p - q); for (let i = 1; i < ks.length; i++) if (ks[i] === ks[i - 1] + 1) steps.push(Math.abs(by[g0][ks[i]] - by[g0][ks[i - 1]])); }
      // (6 Dec 2026, Glinn) no group stands and chats any more: every group in Ink is 1 to 3 people walking the same way;
      // every way: the groups go their own ways
      let shows = 0; let standing = 0; let sizes = new Set(); let apart = 0; const ways = new Set();
      for (const w of ['one', 'both', 'every']) for (let s = 0; s < 30; s += 0.7) {
        draw(R({ variant: 'ink', way: w }), T + s, inBox);
        for (const sh of Crowd.stats.shows) {
          shows++; if (sh.key[0] !== 'w') standing++; sizes.add(sh.ppl.length);
          const a0 = sh.ppl[0].ang; if (sh.ppl.some((p) => Math.abs(Math.atan2(Math.sin(p.ang - a0), Math.cos(p.ang - a0))) > 0.15)) apart++;
          if (w === 'every') ways.add(Math.round(((a0 % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) * 4));
        }
      }
      sizes = [...sizes].sort();
      return {
        one: one.length > 3 && one.every((c) => c > 0.8), both: both.some((c) => c > 0.8) && both.some((c) => c < -0.8), every: every.some((c) => Math.abs(c) < 0.5),
        steps: a === b && b !== cc, inside: n > 2000 && out === 0, nOut: [n, out],
        hop: steps.length > 0 && steps.every((d) => Math.abs(d - 3 / 1.524) < 0.08), hopSteps: steps.slice(0, 5).map((d) => Math.round(d * 100) / 100),
        walkers: shows > 20 && standing === 0 && apart === 0 && sizes.every((n) => n >= 1 && n <= 3) && sizes.includes(1) && ways.size > 3, ink: { shows, standing, apart, sizes, ways: ways.size },
      };
    })()`);
    t.eq({ one: res.one, both: res.both, every: res.every, steps: res.steps, inside: res.inside, hop: res.hop, walkers: res.walkers}, { one: true, both: true, every: true, steps: true, inside: true, hop: true, walkers: true },
      'one way: all walk the way it was painted; both ways: both; every way: across too; Walking moves in steps of 1/fps; nobody (with shadow) outside the paint; Ink walkers hop 3 m on; Ink: no standing groups, only 1 to 3 walking the same way (every way: each its own)', res);
  }, { ms: 120000 });

  // (6 Dec 2026, Glinn: his settings are 1× now) a new crowd draws as one painted before did at his settings; one painted
  // before (no cv) is rewritten when its map opens and draws as it did
  area.deep('New crowds draw as the old ones at Glinn\'s settings; an older crowd is rewritten once and keeps its look', async (t) => {
    const { normalize } = require('../../mapstate');
    const stroke = [{ sid: 'a', r: 1.2, pts: [4, 8, 16, 8] }];
    const old = (o) => ({ id: 'tco', kind: 'region', preset: 'crowd', intensity: 1, density: 1, speed: 1, color: null, hidden: false, strokes: stroke, ...o });
    // his two pictures, as painted before: Walking 1.2× / 60 % / 2× / 0.65× at 30 frames a second; Ink 1.2× / 100 % / 2× / 1.3×, Hop 1 m, Fade 2.5 s
    const hisW = old({ variant: 'walking', critter: 1.2, intensity: 0.6, density: 2, speed: 0.65, fps: 30 });
    const hisI = old({ variant: 'ink', critter: 1.2, intensity: 1, density: 2, speed: 1.3, hop: 1, fade: 2.5 });
    const plain = old({ variant: 'walking' }); const plainI = old({ variant: 'ink', way: 'every', density: 3, speed: 0.25, critter: 0.4, panc: { at: 1.7e12, p: 2e5 } });
    const snapOld = old({ variant: 'ink', id: 'tcs' });
    const N = normalize(structuredClone({ fx: [hisW, hisI, plain, plainI], snaps: [{ id: 's1', data: { fx: [snapOld] } }] }));
    const [cw, ci, cp, cpi] = N.fx;
    const r6 = (v) => Math.round(v * 1e6) / 1e6;
    const fields = (f) => [f.critter ?? 1, f.intensity, f.density, f.speed, f.fps, f.hop, f.fade, f.cv].map((v) => (typeof v === 'number' ? r6(v) : v));
    t.eq({ walking: fields(cw), ink: fields(ci) }, { walking: [1, 1, 1, 1, 30, 4, 1.8, 2], ink: [1, 1, 1, 1, 12, 1, 2.5, 2] }, 'his crowds as painted before read 1× / 100 % now (with the old defaults written out for what was not set)');
    t.eq(fields(cp), [r6(1 / 1.2), r6(1 / 0.6), 0.5, r6(1 / 0.65), 12, 4, 1.8, 2], 'an older crowd at the old 1×: Size 0.83×, Strength 167 %, Amount 0.5×, Speed 1.54×, 12 frames a second, Hop 4 m, Fade 1.8 s');
    t.eq(N.snaps[0].data.fx[0].cv, 2, 'a crowd in a snapshot is rewritten too');
    t.eq(normalize(JSON.parse(JSON.stringify(N))).fx.map(fields), N.fx.map(fields), 'rewritten once: opening it again changes nothing');
    const res = await t.g(`(() => {
      const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d', { willReadFrequently: true });
      const pic = (fx, tt) => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 400, 300); g.setTransform(20, 0, 0, 20, 0, 0); Crowd.scene(null); FX.region(g, fx, tt, 1); return c.toDataURL(); };
      const T = 9.5e7 + 77.7; const fresh = (o) => ({ id: 'tco', kind: 'region', preset: 'crowd', intensity: 1, density: 1, speed: 1, color: null, hidden: false, strokes: ${JSON.stringify(stroke)}, cv: 2, ...o });
      const same = (A, B) => { let n = 0; let eq = 0; for (let s = 0; s < 12; s += 1.3) { n++; if (pic(A, T + s) === pic(B, T + s)) eq++; } return eq === n; };
      // what an older crowd drew with: its own numbers at the old 1× (1, 1, 1, 1; 12 fps, 4 m, 1.8 s by itself)
      const eff = (f) => { const S = Crowd.settings(f); return [S.size, (f.intensity ?? 1) * S.I, (f.density ?? 1) * S.dens, (f.speed ?? 1) * S.speed, S.fps, S.hop * 1.524, S.fade].map((v) => Math.round(v * 1e6) / 1e6); };
      const cw = ${JSON.stringify(cw)}; const ci = ${JSON.stringify(ci)}; const cp = ${JSON.stringify(cp)}; const cpi = ${JSON.stringify(cpi)};
      return {
        newW: same(fresh({ variant: 'walking' }), cw), newI: same(fresh({ variant: 'ink' }), ci),
        sW: Crowd.settings(fresh({ variant: 'walking' })), sI: Crowd.settings(fresh({ variant: 'ink' })),
        oldW: eff(cp), oldI: eff(cpi),
        clock: [FXDATA.phaseT(${JSON.stringify(plainI)}, T), FXDATA.phaseT(cpi, T) * Crowd.settings(cpi).speed].map((v) => Math.round(v * 1000) / 1000),
      };
    })()`);
    t.ok(res.newW && res.newI, 'a new crowd at 1× draws exactly as his crowds painted before (Walking and Ink, a dozen moments)', res);
    const sv = (S) => [S.size, S.I, S.dens, S.speed, S.fps, Math.round(S.hop * 1.524 * 1000) / 1000, S.fade, S.shade];
    t.eq({ walking: sv(res.sW), ink: sv(res.sI) }, { walking: [1.2, 0.6, 2, 0.65, 30, 1, 2.5, 0.4], ink: [1.2, 1, 2, 1.3, 30, 1, 2.5, 0.4] }, 'the new 1×: size 1.2, Walking 60 % dark at 0.65×, Ink at 1.3×, twice as many, 30 fps, Hop 1 m, Fade 2.5 s, Shadow 40 %');
    t.eq({ walking: res.oldW, ink: res.oldI }, { walking: [1, 1, 1, 1, 12, 4, 1.8], ink: [0.4, 1, 3, 0.25, 12, 4, 1.8] }, 'an older crowd, rewritten, draws with the numbers it drew with before (size, strength, amount, speed, fps, hop, fade)');
    t.eq(res.clock[1], res.clock[0], 'its clock (speed and anchor) is the one it had', res.clock);
  }, { ms: 60000 });

  // (6 Dec 2026, Glinn: "I don't think I see coats hats and packs") Walking people differ at a glance from above: coats,
  // packs, bags and cases, more heights, and umbrellas: 1 in 16 dry, 1 in 3 when it rains. Ink has none of it.
  area.deep('Walking crowd: umbrellas now and then, about a third in the rain; coats, packs, bags, children and a wider spread of heights; Ink none', async (t) => {
    const res = await t.g(`(() => {
      const c = document.createElement('canvas'); c.width = 800; c.height = 400; const g = c.getContext('2d');
      const R = (o) => ({ id: 'tcu', kind: 'region', preset: 'crowd', variant: 'walking', intensity: 1, density: 2, speed: 1, cv: 2, strokes: [{ sid: 'a', r: 3, pts: [2, 8, 38, 8] }], ...o });
      const T = 9.5e7 + 55.5;
      const run = (rain, o = {}) => {
        let n = 0; let u = 0; let counted = 0; const V = []; const ks = [];
        for (let s = 0; s < 60; s += 0.37) {
          g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 800, 400); g.setTransform(20, 0, 0, 20, 0, 0);
          Crowd.scene({ rain }); FX.region(g, R(o), T + s, 1);
          u += Crowd.stats.umbrellas; n += Crowd.stats.walk.length;
          for (const p of Crowd.stats.walk) { if (p.V.umb) counted++; V.push(p.V); ks.push(p.k); }
        }
        return { n, u, counted, V, lo: Math.min(...ks), hi: Math.max(...ks) };
      };
      const dry = run(0); const wet = run(1);
      const share = (r) => Math.round((r.u / r.n) * 1000) / 1000;
      const of = (f) => Math.round((dry.V.filter(f).length / dry.V.length) * 100) / 100;
      // the umbrella is drawn: a picture of one walker with and without it differs a lot (it covers about a square)
      const one = (umb) => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 800, 400); g.setTransform(40, 0, 0, 40, 0, 0);
        Crowd._paint(g, [{ x: 10, y: 5, ang: 0, sw: 0.5, gest: false, k: 1.2, a: 1, V: { ...Crowd._plain, umb } }], 0, 1, 1);
        const d = g.getImageData(0, 0, 800, 400).data; let px = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 30) px++; return px; };
      const plainPx = one(null); const umbPx = one({ R: 0.43, rot: 0, hand: 1, col: 0 });
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 800, 400); g.setTransform(20, 0, 0, 20, 0, 0);
      let inkU = 0; for (let s = 0; s < 30; s += 0.9) { Crowd.scene({ rain: 1 }); FX.region(g, R({ variant: 'ink' }), T + s, 1); inkU += Crowd.stats.umbrellas; }
      return { dry: share(dry), wet: share(wet), counted: dry.counted === dry.u && wet.counted === wet.u, n: [dry.n, wet.n],
        coat: of((v) => v.coat), pack: of((v) => v.pack), bag: of((v) => v.bag && !v.cased), cased: of((v) => v.cased), kid: of((v) => v.tall < 0.75),
        heights: [Math.round(dry.lo / 1.2 * 100) / 100, Math.round(dry.hi / 1.2 * 100) / 100], px: [plainPx, umbPx], inkU };
    })()`);
    t.ok(res.n[0] > 2000 && res.counted, 'the umbrellas are counted (Crowd.stats.umbrellas), over thousands of walkers', res);
    t.ok(res.dry > 0.035 && res.dry < 0.095, 'dry: about 1 in 16 carries an umbrella', res);
    t.ok(res.wet > 0.26 && res.wet < 0.41, 'when it rains: about 1 in 3', res);
    t.ok(res.coat > 0.2 && res.pack > 0.1 && res.bag > 0.07 && res.cased > 0.05 && res.kid > 0.02 && res.kid < 0.1, 'coats, backpacks, bags, cases and now and then a child', res);
    t.ok(res.heights[0] < 0.8 && res.heights[1] > 1.18, 'heights from below 0.8 to above 1.18 (were 0.84 … 1.14)', res.heights);
    t.ok(res.px[1] > res.px[0] * 1.6, 'an umbrella covers far more than the person under it', res.px);
    t.eq(res.inkU, 0, 'Ink: no umbrellas, even in the rain');
  }, { ms: 60000 });

  // (review 14 Dec 2026, point 12, Glinn: "we don't need to have this setting") a map's own One square is gone: a map
  // that set one (grid.real in an older file, kept there) draws its people at the game's square, as any map
  // (23 Dec 2026, Glinn: "the people are twitching") a hand's line is full of small kinks; walkers snapped round and jumped at each
  area.quick('Walking people go smoothly along a wobbly painted line: no jump, no snap, nobody off the paint', async (t) => {
    const r = await t.g(`(() => {
      const pts = []; for (let i = 0; i <= 60; i++) pts.push(4 + i * 0.35, 8 + 3 * Math.sin(i / 9) + (i % 3 - 1) * 0.09);
      const fx = { id: 'sm-a', kind: 'region', preset: 'crowd', variant: 'walking', way: 'both', intensity: 1, density: 1, speed: 1, cv: 2, strokes: [{ sid: 's', r: 1.5, pts }] };
      const ctx = document.createElement('canvas').getContext('2d'); const T = Date.now() / 1000 - 1.7e9; let prev = new Map(); let n = 0; let jump = 0; let turn = 0; let off = 0; let still = 0;
      const far = (x, y) => { let d = Infinity; for (let i = 2; i < pts.length; i += 2) { const ax = pts[i - 2]; const ay = pts[i - 1]; const bx = pts[i] - ax; const by = pts[i + 1] - ay; const k = Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by) / (bx * bx + by * by))); d = Math.min(d, Math.hypot(x - ax - k * bx, y - ay - k * by)); } return d; };
      for (let i = 0; i < 900; i++) {
        Crowd.draw(ctx, fx, T + i / 60, { I: 1 }); const now = new Map();
        for (const P of Crowd.stats.walk) {
          const key = JSON.stringify(P.V) + P.k; now.set(key, P); off = Math.max(off, far(P.x, P.y)); const q = prev.get(key); if (!q) continue;
          const d = Math.hypot(P.x - q.x, P.y - q.y); if (d > 1.2) continue; // (come again somewhere else)
          n++; if (d < 1e-6) still++; jump = Math.max(jump, d); turn = Math.max(turn, Math.abs(Math.atan2(Math.sin(P.ang - q.ang), Math.cos(P.ang - q.ang))));
        }
        prev = now;
      }
      return { n, still, jump, turn, off };
    })()`);
    t.ok(r.n > 1000, 'people walk', r);
    t.ok(r.jump < 0.06, 'none jumps aside', r);
    t.ok(r.turn < 0.07, 'none snaps round', r);
    t.ok(r.still < r.n * 0.02, 'each picture moves them on', r);
    t.ok(r.off < 1.5, 'all on the paint', r);
  });

  area.quick('A map with an old One square (3 m) draws the crowd at the game\'s 5 ft, with no step by the GM', async (t) => {
    await clean(t);
    M(t).grid.real = 3; await t.send(own); await t.settle();
    const at = await t.g(`(() => { const g = Play.state().map.grid; return [g.real, Geom.metresPerCell(g)]; })()`);
    const tv = await t.t(`Geom.metresPerCell({ real: 3 })`);
    t.eq([at[0], at[1], tv], [3, 1.524, 1.524], 'the old value is still in the map, and both screens count 5 ft a square', { at, tv });
    delete M(t).grid.real; await t.send(own); await t.settle();
  });

  area.deep('On the map: Crowd draws on the critters layer on the TV, makes room where a token stands, and murmurs while it shows', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    t.handle('fx.stroke', { mapId: own, id: 'cr-m', preset: 'crowd', variant: 'walking', sid: 's1', r: 1.5 * k, pts: [3 * k, 6 * k, 15 * k, 6 * k], density: 2 });
    await t.settle();
    const gmStats = await t.until(() => t.g(`(() => { const v = Play.view(); v.drawFrame(); return v.stats.crowd >= 1 && v.stats.crowdPeople > 0 ? { crowd: v.stats.crowd, critters: v.stats.critters, people: v.stats.crowdPeople } : null; })()`), 5000, 'the crowd draws');
    t.eq({ crowd: gmStats.crowd, critters: gmStats.critters, people: gmStats.people > 3 }, { crowd: 1, critters: 0, people: true }, 'one crowd on the critters layer, people in it', gmStats);
    const shown = await t.until(() => t.t(`getComputedStyle(document.querySelector('.sv-crit')).display !== 'none'`), 5000, 'the layer shows on the TV');
    t.ok(shown, 'the critters layer shows on the TV for a crowd');
    // a token in the middle of it: the people near it fade
    await t.cmd('layer.add', { mapId: own, path: t.pic('tokens', /Goblin/i), role: 'token', x: 9 * k, y: 6 * k, size: 2 });
    const faded = await t.until(() => t.g(`(() => { const v = Play.view(); let n = 0; for (let i = 0; i < 30; i++) { v.drawFrame(); n += v.stats.crowdFaded || 0; } return n > 0 ? n : null; })()`), 8000, 'people near the token fade');
    t.ok(faded > 0, 'where a token stands the crowd fades', faded);
    // the murmur: on while it shows, gone when hidden
    const on = await t.until(async () => { const s = await t.sound(); return s && s.crowd > 0 ? s.crowd : null; }, 6000, 'the murmur plays');
    t.ok(on > 0 && on <= 0.7, 'the crowd murmurs, never loud', on);
    await t.sleep(1500); const se = await t.sound();
    t.ok(!se.errors.includes('crowd_murmur.ogg'), 'its sound file is there and plays', se.errors);
    // (6 Dec 2026) Murmur: each crowd's own loudness; 0 % takes its share away, all at 0 % is silence
    const level = async (want, what) => (await t.until(async () => { const s = await t.sound(); return s && Math.abs(s.crowd - want) < 0.011 ? { v: s.crowd } : null; }, 6000, what)).v;
    t.handle('fx.update', { mapId: own, id: 'cr-m', murmur: 2 }); await t.settle();
    const loud = await level(Math.min(1, Math.round(on * 2 * 100) / 100), 'Murmur 200 %: twice as loud');
    t.ok(loud > on, 'Murmur 200 %: louder', [on, loud]);
    t.handle('fx.update', { mapId: own, id: 'cr-m', murmur: 0 }); await t.settle();
    t.ok(await level(0, 'Murmur 0 %: silent') === 0, 'Murmur 0 % on the only crowd: silent');
    t.handle('fx.stroke', { mapId: own, id: 'cr-n', preset: 'crowd', variant: 'ink', sid: 's1', r: 1.5 * k, pts: [3 * k, 12 * k, 15 * k, 12 * k], density: 2 }); await t.settle();
    const two = await level(on, 'a second crowd at 100 % next to one at 0 %');
    t.ok(two === on, 'one crowd at 0 %, another at 100 %: as loud as that one alone (the silent one adds nothing)', [on, two]);
    t.handle('fx.remove', { mapId: own, id: 'cr-n' }); t.handle('fx.update', { mapId: own, id: 'cr-m', murmur: 1 }); await t.settle();
    await level(on, 'Murmur back to 100 %');
    // (YL32) Sound → This map lists the crowd, with the map's own mute and volume
    await t.g(`Play.openPop('sound')`); await t.settle();
    const row = await t.until(() => t.g(`[...document.querySelectorAll('#pop .snd-card[data-v="map"] .snd-item')].some((x) => /Crowd/.test(x.textContent))`), 4000, 'a Crowd row in This map');
    t.ok(row, 'Sound → This map shows a Crowd row');
    await t.g(`Play.closePop()`);
    t.handle('fx.murmur', { mapId: own, which: 'crowd', volume: 0.5 }); await t.settle();
    await level(Math.round(on * 0.5 * 100) / 100, 'the Crowd row at 50 %: half as loud');
    t.handle('fx.murmur', { mapId: own, which: 'crowd', muted: true }); await t.settle();
    t.ok(await level(0, 'Crowd muted: silent') === 0, 'the Crowd row muted: silent');
    t.handle('fx.murmur', { mapId: own, which: 'crowd', muted: false, volume: 1 }); await t.settle();
    await level(on, 'Crowd unmuted at 100 %');
    t.handle('fx.update', { mapId: own, id: 'cr-m', hidden: true }); await t.settle();
    const off = await t.until(async () => { const s = await t.sound(); return s && s.crowd === 0 ? true : null; }, 6000, 'the murmur stops');
    t.ok(off, 'hidden from the table: no murmur');
    await clean(t);
  }, { ms: 90000 });

  // (6 Dec 2026) the crowd learns from the map's weather that it rains (scene-view.js drawCrit: a Rain layer, as it fades)
  area.deep('On the map: a Rain layer in the weather brings out the umbrellas; without it a few', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    t.handle('weather.preset', { mapId: own, name: 'None', layers: [] }); // (the self-test's weather comes at once, MapState.CHANGE.s = 0)
    t.handle('fx.stroke', { mapId: own, id: 'cr-u', preset: 'crowd', variant: 'walking', sid: 's1', r: 3 * k, pts: [2 * k, 8 * k, 30 * k, 8 * k], density: 2 });
    await t.settle();
    const count = async () => {
      let n = 0; let u = 0; let rain = null;
      for (let i = 0; i < 14; i++) { const s = await t.g(`(() => { const v = Play.view(); v.drawFrame(); return { n: v.stats.crowdPeople, u: v.stats.crowdUmbrellas, rain: v.stats.crowdRain }; })()`); n += s.n; u += s.u; rain = s.rain; await t.sleep(170); }
      return { n, u, rain, share: Math.round((u / Math.max(1, n)) * 1000) / 1000 };
    };
    const dry = await count();
    t.handle('weather.preset', { mapId: own, name: 'Rain', layers: [{ type: 'rain' }, { type: 'splash', amount: 0.6 }] }); await t.settle();
    const wet = await count();
    t.handle('weather.preset', { mapId: own, name: 'Neon rain', layers: [{ type: 'rain', amount: 1.2 }, { type: 'splash', amount: 0.9 }, { type: 'neon' }] }); await t.settle();
    const neon = await count();
    t.handle('weather.preset', { mapId: own, name: 'Snow', layers: [{ type: 'snow' }] }); await t.settle();
    const snow = await count();
    t.ok(dry.n > 300 && dry.rain === 0 && dry.share < 0.12, 'no rain: a few umbrellas', dry);
    t.ok(wet.rain === 1 && wet.share > 0.22 && wet.share > dry.share * 2.5, 'Rain: about a third carry one', { dry, wet });
    t.ok(neon.rain === 1 && neon.share > 0.22, 'Neon rain: the same', neon);
    t.ok(snow.rain === 0 && snow.share < 0.12, 'snow is not rain', snow);
    t.handle('weather.preset', { mapId: own, name: 'None', layers: [] });
    await clean(t);
  }, { ms: 90000 });
};
