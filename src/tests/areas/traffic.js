// Traffic (8 Dec 2026): cars that drive along a painted road, one way or both, stop and wait behind a token, light up
// at night and hum (traffic.js)
'use strict';

module.exports = (area) => {
  area.title('Traffic');
  let own = null;
  area.before(async (K) => { await K.openDemo(); own = await K.newMap('Traffic (test)', { tv: true }); K.handle('fog.enabled', { mapId: own, enabled: false }); await K.settle(); });
  const M = (t) => t.store.map(own);
  const clean = async (t) => {
    if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
    for (const f of [...M(t).fx]) t.handle('fx.remove', { mapId: own, id: f.id });
    for (const l of M(t).layers.filter((x) => x.role === 'token')) t.handle('layer.remove', { mapId: own, id: l.id });
    t.handle('light.update', { mapId: own, darkness: 0 });
    await t.settle();
    return M(t);
  };
  const tv = (t) => t.t(`(() => { const s = window.__table.debug().fx; return s ? { traffic: s.traffic, cars: s.trafficCars, waiting: s.trafficWaiting, lanes: s.trafficLanes, lights: s.carLights } : null; })()`);

  area.quick('Traffic stands next to Crowd: They drive one way or both, Size of the cars, Engine hum; its settings are kept', async (t) => {
    await clean(t);
    t.gm().webContents.focus();
    await t.g(`Play.closePop(); Play.setTool('select'); Play.ui.looks = {}; Play.ui.fxFly = false`);
    const order = await t.g(`FXDATA.ELEMENTS.map((e) => e.key)`);
    t.eq(order[order.indexOf('r:crowd') + 1], 'r:traffic', 'the Traffic tile follows Crowd');
    await t.g(`(() => { Play.setTool('fx'); Play.ui.fxMode = 'paint'; Play.ui.fxFam = 'all'; Play.openPop('fx'); document.querySelector('#pop .fx-gal .fx-t[data-v="r:traffic"]').click(); })()`); await t.sleep(250);
    const drive = await t.g(`(() => { const x = [...document.querySelectorAll('#pop .seg')].find((q) => q.getAttribute('aria-label') === 'They drive'); return x ? [...x.querySelectorAll('.seg-btn')].map((b) => b.textContent) : null; })()`);
    t.eq(drive, ['One way', 'Both ways'], 'They drive: one way or both');
    const main = await t.g(`(() => { const out = []; for (const el of document.querySelectorAll('#pop .seg, #pop input[type=range]')) if (el.offsetParent) out.push(el.getAttribute('aria-label')); return out; })()`);
    t.ok(['Size of the cars', 'Speed', 'They drive'].every((x) => main.includes(x)), 'in the panel: Size of the cars, Speed, They drive', main);
    t.eq(await t.g(`(() => { const x = [...document.querySelectorAll('#pop .ctl-toggle')].find((q) => q.textContent.trim() === 'Stops for tokens'); return x ? x.querySelector('input').checked : null; })()`), true, 'YF15: a switch Stops for tokens, on (was Yes · No)');
    await t.sleep(800); await t.shot(t.gm(), 'traffic-tile');
    await t.g(`Play.ui.fxFly = true; Play.openPop('fx')`); await t.sleep(250);
    const rows = await t.g(`(() => { const out = []; for (const el of document.querySelectorAll('#pop .seg, #pop input[type=range], .os-fly input[type=range]')) if (el.offsetParent) out.push(el.getAttribute('aria-label')); return out; })()`);
    t.ok(['Headlights', 'Lens flare', 'Car shade', 'Engine hum'].every((x) => rows.includes(x)) && rows.filter((x) => x === 'Speed').length === 1, 'in its settings: Headlights, Lens flare, Car shade (YD34), Engine hum; Speed once', rows);
    await t.g(`Play.ui.fxFly = false; Play.closePop(); Play.setTool('select'); Play.ui.looks = {}`);
    const k = M(t).grid.size;
    t.handle('fx.stroke', { mapId: own, id: 'tr-a', preset: 'traffic', sid: 's1', r: 1.6 * k, pts: [10 * k, 0, 10 * k, 30 * k], way: 'both', hum: 0.5, lights: 1.5, dim: 0.4, stop: false, flare: 0.6 });
    await t.settle();
    const f0 = M(t).fx.find((f) => f.id === 'tr-a');
    t.eq([f0.way, f0.hum, f0.lights, f0.dim, f0.stop, f0.flare], ['both', 0.5, 1.5, 0.4, false, 0.6], 'painted with its settings');
    t.handle('fx.update', { mapId: own, id: 'tr-a', way: 'every', hum: 9, lights: 9, dim: 9, stop: true, flare: 9 }); await t.settle();
    const f1 = M(t).fx.find((f) => f.id === 'tr-a');
    t.eq([f1.way, f1.hum, f1.lights, f1.dim, f1.stop, f1.flare], [undefined, 2, 2, 0.9, undefined, 1], 'One way and Stop are the defaults; Engine hum and Headlights at most 200 %, Darkness 90 %, Lens flare 100 %');
    t.handle('fx.update', { mapId: own, id: 'tr-a', flare: 0 }); await t.settle();
    t.eq(M(t).fx.find((f) => f.id === 'tr-a').flare, undefined, 'Lens flare 0: none, not kept');
  });

  area.deep('On the TV: cars on both lanes; a token on the road stops them and they queue; head and tail lights at night; the engines hum', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    t.handle('fx.stroke', { mapId: own, id: 'tr-b', preset: 'traffic', sid: 's1', r: 1.6 * k, pts: [10 * k, 0, 10 * k, 30 * k], way: 'both', density: 1.6 });
    await t.settle();
    const s0 = await t.until(async () => { const s = await tv(t); return s && s.traffic === 1 && s.cars > 2 ? s : null; }, 6000, 'cars on the TV');
    t.eq(s0.lanes, 2, 'two lanes, one each way', s0);
    t.eq(s0.lights, 0, 'no lights by day', s0);
    // (8 Dec 2026) they fade in and out at the ends of the road, whole in between
    const fd = await t.until(async () => { const d = await t.t(`Traffic.stats.drawn.map((c) => [c.y, c.fa])`); return d && d.some(([, a]) => a > 0.02 && a < 0.98) ? d : null; }, 8000, 'a car fading at an end');
    t.ok(fd.filter(([y]) => y > 8 && y < 22).every(([, a]) => a === 1) && fd.filter(([, a]) => a < 1).every(([y]) => y < 6 || y > 24), 'half seen only near the ends of the road', fd);
    // the down lane lies on the left of the screen (each direction keeps to its right)
    await t.cmd('layer.add', { mapId: own, path: t.pic('tokens', /Goblin/i), role: 'token', x: 9.2 * k, y: 18 * k, size: 1 });
    const q = await t.until(async () => { const s = await tv(t); return s && s.waiting >= 2 ? s : null; }, 12000, 'cars wait behind the token');
    t.ok(q.waiting >= 2, 'a queue behind the token', q);
    // (one may stand half under the token: it was there when the token came down; the next ones stand before it)
    const held = () => t.t(`Traffic.stats.drawn.filter((c) => c.brake && c.x < 10).map((c) => c.y)`);
    await t.until(async () => (await held()).filter((y) => y < 18 - 0.5).length >= 2, 12000, 'the waiting cars stand before the token');
    t.handle('light.update', { mapId: own, darkness: 0.85 }); await t.settle();
    const n = await t.until(async () => { const s = await tv(t); return s && s.lights > 0 ? s : null; }, 6000, 'lights at night');
    t.ok(n.lights >= 2, 'head and tail lights in the dark', n);
    t.handle('fx.update', { mapId: own, id: 'tr-b', lights: 0 }); await t.settle();
    await t.until(async () => { const s = await tv(t); return s && s.lights === 0 ? s : null; }, 6000, 'Headlights 0 %: no lights');
    t.handle('fx.update', { mapId: own, id: 'tr-b', lights: 1, flare: 0.5 }); await t.settle();
    await t.sleep(600); await t.shot(t.tv(), 'traffic-tv-night');
    const hum = await t.until(async () => { const s = await t.sound(); return s && s.traffic > 0 ? s.traffic : null; }, 6000, 'the engines hum');
    t.ok(hum > 0 && hum <= 0.7, 'a hum, never loud', hum);
    await t.sleep(1500); const se = await t.sound();
    t.ok(!se.errors.includes('traffic_hum.ogg'), 'its sound file is there and plays', se.errors);
    // Stop for tokens: No: they drive on under it
    t.handle('fx.update', { mapId: own, id: 'tr-b', stop: false }); await t.settle();
    // ("waiting" counts a car that catches up or pulls away too; that the queue passes under the token is what counts)
    await t.until(() => t.t(`Traffic.stats.drawn.some((c) => c.x < 10 && c.y > 17 && c.y < 18.6 && !c.brake)`), 15000, 'Stop: No, the queue drives on under the token');
    await t.until(() => t.t(`Traffic.stats.drawn.some((c) => c.x < 10 && c.y > 19 && c.y < 24)`), 8000, 'and comes out behind it');
    t.handle('fx.update', { mapId: own, id: 'tr-b', stop: true }); await t.settle();
    for (const l of M(t).layers.filter((x) => x.role === 'token')) t.handle('layer.remove', { mapId: own, id: l.id });
    await t.settle();
    t.handle('fx.update', { mapId: own, id: 'tr-b', hidden: true }); await t.settle();
    await t.until(async () => { const s = await t.sound(); return s && s.traffic === 0 ? true : null; }, 6000, 'hidden: no hum');
    await clean(t);
  });

  // (8 Dec 2026, Glinn: "The vehicles jitter when driving curves"; "Rules + Grid = Scale")
  area.quick('Cars steer through a hand-drawn bend without a jolt; their length is their real one by the game\'s square', async (t) => {
    const m = await clean(t); const k = m.grid.size;
    // a quarter bend as a hand paints it: a point every 0.15 squares, each a little off
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pts = []; for (let a = 0; a <= Math.PI / 2 + 1e-9; a += 0.15 / 8) pts.push(Math.round((6 + 8 * Math.cos(a) + (rnd() - 0.5) * 0.08) * k * 100) / 100, Math.round((3 + 8 * Math.sin(a) + (rnd() - 0.5) * 0.08) * k * 100) / 100);
    t.handle('fx.stroke', { mapId: own, id: 'tr-c', preset: 'traffic', sid: 's1', r: 0.7 * k, pts, density: 2 });
    await t.settle();
    await t.until(async () => { const s = await tv(t); return s && s.cars >= 2 ? s : null; }, 8000, 'cars on the bend');
    const frames = await t.t(`(async () => { const out = []; for (let i = 0; i < 90; i++) { await new Promise((r) => requestAnimationFrame(() => r())); out.push(Traffic.stats.drawn.map((c) => [c.x, c.y, c.ang, c.fa])); } return out; })()`);
    let worst = 0; let pairs = 0;
    for (let i = 1; i < frames.length; i++) {
      for (const b of frames[i]) {
        if (b[3] < 1) continue; // (whole cars only, not those fading in at the ends)
        let best = null; let bd = 0.6;
        for (const a of frames[i - 1]) { const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (d < bd) { bd = d; best = a; } }
        if (!best || bd < 1e-6) continue;
        let da = Math.abs(b[2] - best[2]) % (2 * Math.PI); if (da > Math.PI) da = 2 * Math.PI - da;
        worst = Math.max(worst, (da * 180) / Math.PI); pairs++;
      }
    }
    t.ok(pairs > 20 && worst < 6, 'from one frame to the next a car turns a few degrees at most (it snapped by up to 48 before)', { worst: Math.round(worst * 10) / 10, pairs });
    await t.shot(t.tv(), 'traffic-bend');
    // their length: the vehicle's real one, drawn 1.3 times (8 Dec 2026, Glinn: cars from 2 squares to 3), by the metres
    // of one square (5 ft here). (review 14 Dec 2026, point 12) a map's own One square is gone: one that set 3 m counts 5 ft too
    const mpsTv = () => t.t(`(() => { try { return Geom.metresPerCell(null); } catch { return null; } })()`);
    t.eq(await mpsTv(), 1.524, 'the game here counts 5 ft a square');
    const l0 = await t.t(`Traffic.stats.drawn.map((c) => Math.round((c.len - SECURITY_DATA.metres(SECURITY_DATA.of(c.id)) / 1.524) * 1000) / 1000)`);
    t.ok(l0.length && l0.every((d) => Math.abs(d) < 0.01), 'each car 1.3 times as long as it really is, at 5 ft a square', l0);
    t.eq(await t.t(`Geom.metresPerCell({ real: 3 })`), 1.524, 'a map that set One square 3 m counts the game\'s 5 ft');
    t.handle('grid.update', { mapId: own, real: 3 }); await t.settle(); await t.sleep(300);
    const l1 = await t.t(`Traffic.stats.drawn.map((c) => Math.round((c.len - SECURITY_DATA.metres(SECURITY_DATA.of(c.id)) / 1.524) * 1000) / 1000)`);
    t.ok(!('real' in M(t).grid) && l1.length && l1.every((d) => Math.abs(d) < 0.01), 'and the grid takes none: each car as long as before', l1);
    await clean(t);
  });
};
