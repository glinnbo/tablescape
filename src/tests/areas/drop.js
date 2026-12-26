// Drop (9 Dec 2026, Glinn: battlemaps very high up, "a map where you jump from roof to roof"): painted on a picture
// map, the ground falls away there. The engine (living.js, its Drop pass) looks down from above the middle of the TV:
// walls go down from the roofs to the map picture far below, fog (9 Dec 2026: in layers; the gulls are gone). Needs a graphics card (WebGL in software here)
'use strict';

module.exports = (area) => {
  area.title('Drop');
  let own = null;
  area.before(async (K) => {
    await K.openDemo(); own = await K.newMap('Drop (test)', { tv: true }); K.handle('fog.enabled', { mapId: own, enabled: false });
    await K.until(() => K.t('!!document.createElement("canvas").getContext("webgl2")'), 8000, 'WebGL on the TV');
    await K.g('Trees.allowSoft(true)'); await K.t('Trees.allowSoft(true)');
    await K.settle();
  });
  const M = (t) => t.store.map(own);
// (10 Dec 2026, Glinn: "the top floats") Rise: where a point p (squares) h squares up is seen, from the eye over the TV's
// middle vp; Hc, the eye's height, from Rise's D and Z (D = Z / (Hc - Z))
const seenAt = (p, vp, h, D, Z) => { const Hc = (Z * (1 + D)) / D; return vp + ((p - vp) * Hc) / (Hc - h); };
const gmDrop = (t) => t.g('(() => { const s = Play.view().stats.living; return s && s.on && s.kinds && s.kinds.drop ? s : null; })()');
  // (9 Dec 2026, Glinn: "the Building facades are boring, the cliffs look flat") the full look, drawn once and kept: how
  // many times it was drawn on the GM screen; and waiting for it to be drawn again after a change
  const bakes = (t) => t.g('Living.stats.dropBakes || 0');
  const full = async (t, n0, what) => {
    const x = await t.until(async () => { const d = await gmDrop(t); return d && d.drop && (d.drop.rich || d.drop.failed) && !d.drop.baking && (await bakes(t)) > n0 && d; }, 90000, `the full look drawn (${what})`); // (10 Dec 2026: 90 s: in a fresh profile the programs are built, and built again by the card at their first use, in both windows one after the other)
    t.eq(x.drop.failed, null, `its programs built (${what})`, x.drop.failed); return x;
  };

  area.deep('Drop: a tile at the head of Nature with its card; painted on a picture map the engine draws it on both screens alike, from above the middle of the TV: Height, Below, Fog and its details', async (t) => {
    if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
    const k = M(t).grid.size;
    // the tile and its card
    const nature = await t.g(`FXDATA.ELEMENTS.filter((e) => e.family === 'nature').map((e) => e.key)`);
    t.eq(nature[0], 'r:drop', 'Drop heads Nature', nature);
    await t.g(`(() => { Play.setTool('fx'); Play.ui.looks = {}; Play.ui.fxFam = 'all'; Play.ui.fxMode = 'paint'; Play.ui.region = 'drop'; Play.ui.paintShape = 'box'; Play.ui.fxFly = true; Play.openPop('fx'); })()`);
    await t.sleep(500);
    const card = await t.g(`(() => { const out = []; for (const el of document.querySelectorAll('.fx-fly .seg, .fx-fly .drop-below, .fx-fly input[type=range]')) if (el.offsetParent) out.push(el.getAttribute('aria-label')); return [out, [...document.querySelectorAll('.fx-fly .os-faces .os-pick')].map((b) => b.dataset.v), document.querySelectorAll('.fx-fly .os-mats .tile[data-v]').length, !!document.querySelector('.fx-fly .os-mat-list'), !!document.querySelector('#pop .swatches')]; })()`);
    t.eq(card, [['Height', 'Below', 'Fog'], ['building', 'wall', 'cliff', 'plain'], 4, true, false], 'its card: Height, Edge (Building, Wall, Cliff, Plain), Made of (four and "+": every tile), Below, Fog (9 Dec 2026: no more Gulls); no colour of its own', card);
    // (9 Dec 2026, Glinn: "remove the gulls and make the fog more customizable", "premade Grounds") Below as pictures, the
    // moving scenes with a slider of their own; the Fog's details under its arrow
    const below = await t.g(`[...document.querySelectorAll('.fx-fly .drop-below .wet-preset')].map((b) => [b.dataset.v, !!(b.querySelector('img') && b.querySelector('img').getAttribute('src'))])`);
    t.eq(below.map((b) => b[0]), ['map', 'ground', 'dark', 'streets', 'sea', 'lava', 'clouds', 'void'], 'Below: Map, Ground, Dark, Streets, Sea, Lava, Clouds, Void', below);
    t.ok(below.every((b) => b[1]), 'each with its picture', below);
    const pics = await t.g(`Promise.all([...document.querySelectorAll('.fx-fly .drop-below img')].map((i) => i.decode().then(() => i.naturalWidth > 0, () => false)))`);
    t.ok(pics.every(Boolean), 'the pictures load', pics);
    await t.g(`document.querySelector('.fx-fly .drop-below [data-v="sea"]').click()`);
    await t.until(() => M(t).live.drop.below === 'sea', 4000, 'Below Sea kept with the map');
    const busy = await t.until(() => t.g(`(() => { const i = [...document.querySelectorAll('.fx-fly .drop-card input[type=range]')].find((x) => x.offsetParent && x.getAttribute('aria-label') === 'Waves'); return i ? 'Waves' : null; })()`), 4000, 'the scene\'s own slider: Waves');
    t.eq(busy, 'Waves', 'Sea: a slider for its Waves');
    await t.g(`document.querySelector('.fx-fly .drop-fog .wet-chev').click()`); await t.sleep(300);
    const det = await t.g(`(() => { const d = document.querySelector('.fx-fly .drop-fog .wet-det'); return d && !d.hidden ? [[...d.querySelectorAll('.drop-fogsw')].map((b) => b.dataset.v), [...d.querySelectorAll('input[type=range], .seg')].map((e) => e.getAttribute('aria-label'))] : null; })()`);
    t.eq(det, [['auto', 'mist', 'smog', 'toxic', 'ember', 'neon'], ['Fog depth', 'Layers', 'Fog drift']], 'Fog ▾: Auto, Mist, Smog, Toxic, Ember, Neon; Depth, Layers, Drift', det);
    await t.g(`document.querySelector('.fx-fly .drop-fogsw[data-v="toxic"]').click(); document.querySelector('.fx-fly .drop-fog .seg-btn[data-v="3"]').click()`);
    await t.until(() => M(t).live.drop.fogC === 'toxic' && M(t).live.drop.fogN === 3, 4000, 'Toxic, three layers kept with the map');
    await t.shot(t.gm(), 'drop-card-fog');
    await t.g(`document.querySelector('.fx-fly .drop-fog .wet-chev').click()`);
    t.handle('live.set', { mapId: own, fx: 'drop', set: { below: 'map', fogC: 'auto', fogN: 1 } });
    // (9 Dec 2026, Glinn: "Sun on the Drop card") where the light comes from, as Draw's Sun
    t.ok(await t.g(`!!document.querySelector('.fx-fly .os-sun-dial')`), 'Light from: the Sun dial on its card');
    await t.g(`document.querySelector('.fx-fly .os-sun-dial').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))`);
    await t.until(() => M(t).live.drop.sun === 150, 4000, 'the Sun kept with the map (135 → 150)');
    await t.shot(t.gm(), 'drop-card');
    // (9 Dec 2026, Glinn: "use tile textures (floors) as walls/edges too") the Edge and Made of are the map's
    await t.g(`document.querySelector('.fx-fly .os-faces .os-pick[data-v="cliff"]').click()`);
    await t.until(() => M(t).live.drop.face === 'cliff', 4000, 'Edge Cliff kept with the map');
    const list = await t.g(`(async () => { document.querySelector('.fx-fly .os-mat-list').click(); await new Promise((r) => setTimeout(r, 500)); const p = [...document.querySelectorAll('.pl')].find((x) => x.offsetParent && x.querySelector('.pl-folder')); const chips = p ? [...p.querySelectorAll('.pl-folder')].map((b) => b.textContent.replace(/\\d+/g, '').trim()) : []; const n = p ? parseInt(p.querySelector('.pl-count').textContent, 10) : 0; document.querySelector('.fx-fly .os-mat-list').click(); return [chips, n]; })()`);
    t.ok(list[1] > 120 && ['Walls', 'Floors'].every((w) => list[0].includes(w)), '"+": every tile, in Walls and Floors', list);
    t.ok(list[0].includes('Buildings'), 'and Buildings: the sets of fronts (11 Dec 2026)', list[0]);
    t.handle('live.set', { mapId: own, fx: 'drop', set: { face: 'building', mat: 'concrete_slabs' } });
    // (11 Dec 2026, Glinn: "Add an option to toggle 'alive'") Below Map: Alive, and Life while it is
    await t.until(() => t.g(`(() => { const a = document.querySelector('.fx-fly .drop-alive'); return !!a && !a.hidden && !a.querySelector('input').checked && document.querySelector('.fx-fly .drop-life').hidden; })()`), 4000, 'Below Map: Alive, off, no Life');
    await t.g(`document.querySelector('.fx-fly .drop-alive input').click()`);
    await t.until(() => M(t).live.drop.alive === true && t.g(`!document.querySelector('.fx-fly .drop-life').hidden`), 4000, 'Alive on: kept with the map, Life shown');
    t.handle('live.set', { mapId: own, fx: 'drop', set: { alive: false } });
    await t.g(`Play.ui.fxFly = false; Play.closePop(); Play.setTool('select')`);
    // a crossing of two wide streets through the middle of the TV
    const tr = await t.g('Play.view().tableRectInMap()'); const cx = tr.x + tr.w / 2; const cy = tr.y + tr.h / 2;
    t.handle('live.set', { mapId: own, fx: 'drop', set: { height: 8, below: 'map', fog: 0.5 } });
    await t.cmd('fx.shape', { mapId: own, id: 'd1', sid: 'a', preset: 'drop', shape: 'rect', x: cx - 3 * k, y: tr.y, w: 6 * k, h: tr.h });
    await t.cmd('fx.shape', { mapId: own, id: 'd1', sid: 'b', preset: 'drop', shape: 'rect', x: tr.x, y: cy - 3 * k, w: tr.w, h: 6 * k });
    const n0 = await bakes(t);
    const s = await t.until(() => gmDrop(t), 30000, 'Drop on the GM screen');
    t.eq(await t.g('Play.view().stats.regions'), 0, 'not drawn by the effects layer');
    const tvs = await t.until(async () => { const d = (await t.tvDebug()).living; return d && d.on && d.kinds && d.kinds.drop && d.drop && d; }, 30000, 'Drop on the TV');
    t.ok(s.drop && s.drop.D > 0.15 && s.drop.D < 1 && s.drop.Z === 16, 'eight storeys: sixteen squares down, seen from above the TV', s.drop);
    t.eq(tvs.drop.D, s.drop.D, 'the GM screen looks down from the same spot as the TV');
    t.eq([s.drop.fog.n, s.drop.fog.at, s.drop.fog.c], [1, [0.35], 'auto'], 'one layer of fog a third of the way down, its colour from the map', s.drop.fog);
    t.ok(!('birds' in M(t).live.drop), 'no gulls kept with the map', M(t).live.drop);
    // what shows: nothing on a roof; in the gap a wall near the roofs away from the middle, the street far below in it
    const spots = (list) => t.g(`(async () => { const v = Play.view(); v.livingProbe = ${JSON.stringify(list.map(([x, y]) => ({ x, y })))}; await new Promise((r) => setTimeout(r, 900)); const s = v.stats.living; v.livingProbe = null; return (s && s.px) || []; })()`);
    const lum = (p) => (p ? 0.3 * p[0] + 0.59 * p[1] + 0.11 * p[2] : -1);
    const roof = [cx - 8 * k, cy - 8 * k]; const wall = [cx + 2.8 * k, cy - 10 * k]; const mid = [cx, cy - 1 * k];
    t.handle('live.set', { mapId: own, fx: 'drop', set: { fog: 0 } }); await t.sleep(400);
    await t.until(async () => { const x = await gmDrop(t); return x && x.drop && x.drop.wallPics === 1; }, 15000, 'the walls\' picture (Concrete slabs)');
    const s0 = await full(t, n0, 'concrete');
    const tvf = await t.until(async () => { const d = (await t.tvDebug()).living; return d && d.drop && d.drop.rich && !d.drop.baking && d; }, 90000, 'the full look on the TV');
    t.note(`drawn in ${s0.drop.bakeMs} ms on the GM screen, ${tvf.drop.bakeMs} ms on the TV; its programs built in ${await t.g('Living.stats.dropBuildMs')} ms`);
    const face = [cx + 2.75 * k, cy - 6 * k]; // (well inside the wall going down from the roof right of the street)
    const rim = [cx - 3.3 * k, cy - 8 * k]; // (10 Dec 2026: on the roof, a third of a square from the rim left of the street)
    const [r8, w8, m8, f8, e8] = await spots([roof, wall, mid, face, rim]);
    // the Sun: from the other side the same wall is lit otherwise
    let n = await bakes(t); t.handle('live.set', { mapId: own, fx: 'drop', set: { sun: 315 } }); await full(t, n, 'Sun bottom right');
    const [, , , f315] = await spots([roof, wall, mid, face]);
    t.ok(f8 && f315 && Math.abs(lum(f8) - lum(f315)) > 6, 'the Sun: from the other side the wall lies otherwise in the light', [f8, f315]);
    n = await bakes(t); t.handle('live.set', { mapId: own, fx: 'drop', set: { sun: 150 } }); await full(t, n, 'Sun back');
    t.note(`roof, wall, middle, face at 8 storeys: ${JSON.stringify([r8, w8, m8, f8])}`);
    // made of a floor of water: blue, falling
    n = await bakes(t); t.handle('live.set', { mapId: own, fx: 'drop', set: { face: 'plain', mat: 'deep_water' } }); await t.sleep(300);
    await t.until(async () => { const x = await gmDrop(t); return x && x.drop && x.drop.wallPics === 1; }, 15000, 'the walls\' picture (Deep water)');
    await full(t, n, 'deep water');
    const [, , , fw] = await spots([roof, wall, mid, face]);
    t.ok(fw && f8 && fw[2] > fw[0] + 8 && Math.abs(lum(fw) - lum(f8)) + Math.abs(fw[2] - f8[2]) > 10, 'Made of Deep water: the walls turn to falling water', [f8, fw]);
    await t.shot(t.tv(), 'drop-water-tv');
    const tvw = await t.until(async () => { const d = (await t.tvDebug()).living; return d && d.drop && d.drop.wallPics === 1 && d; }, 15000, 'the TV has the walls\' picture too');
    t.eq(tvw.drop.walls, 1, 'one kind of wall on the TV as well');
    n = await bakes(t); t.handle('live.set', { mapId: own, fx: 'drop', set: { face: 'building', mat: 'concrete_slabs' } }); await full(t, n, 'concrete again');
    t.ok(r8 && r8[3] === 0, 'a roof is left as the map shows it', r8);
    // (10 Dec 2026, Glinn: "more shading so it looks more realistic") but for a soft shade beside the rim
    t.ok(e8 && e8[3] > 4 && e8[3] < 130 && lum(e8) < 30, 'the roof beside the rim: a soft shade laid on it', e8);
    t.ok(w8 && w8[3] === 255 && m8 && m8[3] === 255, 'the gap is covered whole', [w8, m8]);
    n = await bakes(t); t.handle('live.set', { mapId: own, fx: 'drop', set: { below: 'dark' } }); await full(t, n, 'Below Dark');
    const [, , md] = await spots([roof, wall, mid]);
    t.ok(lum(md) < lum(m8) - 4 || lum(m8) < 12, 'Below Dark: the bottom goes dark', [m8, md]);
    n = await bakes(t); t.handle('live.set', { mapId: own, fx: 'drop', set: { below: 'clouds' } }); await full(t, n, 'Below Clouds');
    const [, , mc] = await spots([roof, wall, mid]);
    t.ok(lum(mc) > lum(md) + 60, 'Below Clouds: pale clouds far below', [md, mc]);
    // (9 Dec 2026, Glinn: "moving traffic in neon city would be one of my most wanted") Streets: lanes along the painted
    // gaps, a crossing where they meet, cars driving them (each screen its own); Lava glows far below
    n = await bakes(t); t.handle('live.set', { mapId: own, fx: 'drop', set: { below: 'streets' } }); await full(t, n, 'Below Streets');
    const st = await t.until(async () => { const x = await gmDrop(t); return x && x.drop && x.drop.streets && x.drop.streets.cars > 0 && x.drop.streets.pics && x.drop; }, 15000, 'cars in the streets');
    t.ok(st.scene === 'streets' && st.streets.crossings >= 1 && st.streets.lanes >= 4, 'Below Streets: streets along the gaps, a crossing where they meet, cars in their lanes', st.streets);
    const tvst = await t.until(async () => { const d = (await t.tvDebug()).living; return d && d.drop && d.drop.streets && d.drop.streets.cars > 0 && d.drop; }, 20000, 'cars on the TV');
    t.eq([tvst.streets.streets, tvst.streets.crossings], [st.streets.streets, st.streets.crossings], 'the same streets on the TV', tvst.streets);
    await t.sleep(600); await t.shot(t.tv(), 'drop-streets-tv');
    n = await bakes(t); t.handle('live.set', { mapId: own, fx: 'drop', set: { below: 'lava' } }); await full(t, n, 'Below Lava');
    const [, , ml] = await spots([roof, wall, mid]);
    t.ok(ml && ml[0] > ml[2] + 15, 'Below Lava: glowing red far below', ml);
    t.handle('live.set', { mapId: own, fx: 'drop', set: { below: 'map', height: 40 } });
    const deep = await t.until(async () => { const x = await gmDrop(t); return x && x.drop && x.drop.Z === 80 && x; }, 8000, 'forty storeys');
    t.ok(deep.drop.D > s.drop.D * 3, 'higher: the bottom shows much smaller', [s.drop.D, deep.drop.D]);
    n = await bakes(t); t.handle('live.set', { mapId: own, fx: 'drop', set: { height: 8, fog: 0.5 } }); await full(t, n, 'eight storeys again');
    // (9 Dec 2026) the fog in three layers, Mist: deeper down, the layers each drift their own way
    t.handle('live.set', { mapId: own, fx: 'drop', set: { fog: 0.7, fogN: 3, fogD: 0.5, fogC: 'mist' } });
    const f3 = await t.until(async () => { const x = await gmDrop(t); return x && x.drop && x.drop.fog && x.drop.fog.n === 3 && x.drop.fog; }, 8000, 'three layers of fog');
    t.eq(f3.at, [0.72, 0.5, 0.28], 'deepest first: about a quarter, half and three quarters of the way down', f3);
    const [, , fa] = await spots([roof, wall, mid]); await t.sleep(1500); const [, , fb] = await spots([roof, wall, mid]);
    t.ok(fa && fb && Math.abs(lum(fa) - lum(fb)) + Math.abs(fa[2] - fb[2]) > 0.5, 'the fog drifts', [fa, fb]);
    await t.shot(t.tv(), 'drop-fog-mist-tv');
    t.handle('live.set', { mapId: own, fx: 'drop', set: { fog: 0.5, fogN: 1, fogD: 0.35, fogC: 'auto' } });
    await t.sleep(600); await t.shot(t.tv(), 'drop-tv');
    // (9 Dec 2026, Glinn: "the night city") at Night the lit windows and neon shine over the darkness, on the TV in full
    t.handle('light.update', { mapId: own, darkness: 0.74, mood: 'night' });
    const glow = await t.until(async () => { const g = await t.t(`(() => { const e = document.querySelector('.sv-dropglow'); return e && e.style.display !== 'none' && Number(e.style.opacity) > 0.9 ? [e.width, e.height, getComputedStyle(e).mixBlendMode] : null; })()`); return g; }, 20000, 'the lit windows over the darkness on the TV');
    t.eq(glow[2], 'screen', 'shining, over the darkness', glow);
    await t.sleep(900); await t.shot(t.tv(), 'drop-night-tv');
    // (9 Dec 2026) a fog that shines by itself (Toxic) moves: its glow is drawn anew each frame, at half the size
    t.handle('live.set', { mapId: own, fx: 'drop', set: { fogC: 'toxic' } });
    const gm2 = await t.until(async () => { const x = await t.tvDebug(); return x.living && x.living.drop && x.living.drop.glowMoves && x; }, 8000, 'the glowing fog moves at night');
    const gn = await t.until(async () => { const n2 = await t.t(`(() => { const e = document.querySelector('.sv-dropglow'); return e && e.style.display !== 'none' ? e.width : 0; })()`); return n2 && n2 < glow[0] * 0.6 && n2; }, 8000, 'its glow at half the size');
    t.ok(gn > 0 && gm2, 'the glow drawn each frame, half as wide', [gn, glow[0]]);
    await t.sleep(900); await t.shot(t.tv(), 'drop-night-toxic-tv');
    t.handle('live.set', { mapId: own, fx: 'drop', set: { fogC: 'auto' } });
    // (11 Dec 2026) Below Map, alive: the picture's own lights found; it moves, its glow too
    t.handle('live.set', { mapId: own, fx: 'drop', set: { fog: 0, alive: true, life: 0.6 } });
    const al = await t.until(async () => { const x = (await t.tvDebug()).living; return x && x.drop && x.drop.alive && x.drop.glowMoves && x.drop; }, 20000, 'alive on the TV: its lights live, its glow is drawn each frame');
    t.ok(al.alive.lights >= 0 && al.alive.life === 0.6, 'its lights found in the map picture, Life 60 %', al.alive);
    await t.sleep(900); await t.shot(t.tv(), 'drop-night-alive-tv');
    t.handle('live.set', { mapId: own, fx: 'drop', set: { fog: 0.5, alive: false } });
    t.handle('light.update', { mapId: own, darkness: 0, mood: 'day' });
    await t.until(async () => t.t(`(() => { const e = document.querySelector('.sv-dropglow'); return !e || e.style.display === 'none' || Number(e.style.opacity) < 0.05; })()`), 20000, 'by day not over the walls');
    t.eq([M(t).live.drop.face, M(t).live.drop.mat, M(t).live.drop.below, M(t).live.drop.height, M(t).live.drop.sun], ['building', 'concrete_slabs', 'map', 8, 150], 'kept with the map');
    // (9 Dec 2026, Glinn: "Automatic, mixed") the buildings' look from what they are Made of
    t.eq(await t.g(`['tech_panel_wall', 'neon_pads', 'brick_wall', 'old_cobblestone', 'concrete_slabs'].map((mat) => Play.view().dropWalls({ ...Play.state().map, live: { drop: { face: 'building', mat } }, os: null })[0].style)`), ['cyber', 'cyber', 'old', 'old', 'city'], 'metal and neon the cyber look, old stone and brick an old town\'s, the rest a city\'s mix');
    // (11 Dec 2026, Glinn: "Wall fronts for the buildings … more futuristic and diverse buildings") Made of Cyber fronts:
    // a Building's walls take a set of pictures of a whole front, one for each building, each with what of it glows at
    // night; any other Edge is made of one of them as a tile
    const fr = await t.g(`(() => { const w = Play.view().dropWalls({ ...Play.state().map, live: { drop: { face: 'building', mat: 'cyber_fronts' } }, os: null })[0]; const f = w.fronts || []; return [w.style, f.length, f.every((x) => x.url && x.glow && x.squares > 0 && x.cells.length === 2 && x.off.length === 2), !!w.url]; })()`);
    t.eq(fr, ['fronts', 6, true, true], 'Made of Cyber fronts: six fronts, each with its night lights and its cells, and one of them as a plain tile', fr);
    const fpics = await t.g(`Promise.all(Oldschool.wallTex('cyber_fronts').fronts.flatMap((f) => [f.url, f.glow]).map((u) => new Promise((r) => { const i = new Image(); i.onload = () => r(i.naturalWidth); i.onerror = () => r(0); i.src = u; })))`);
    t.ok(fpics.length === 12 && fpics.every((w) => w === 1024), 'their pictures are there, 1024 dots a side', fpics);
    n = await bakes(t); t.handle('live.set', { mapId: own, fx: 'drop', set: { mat: 'cyber_fronts' } });
    await t.until(async () => { const x = await gmDrop(t); return x && x.drop && x.drop.fronts === 6; }, 20000, 'the six fronts on the GM screen');
    await full(t, n, 'cyber fronts');
    const tvfr = await t.until(async () => { const d = (await t.tvDebug()).living; return d && d.drop && d.drop.fronts === 6 && d.drop.rich && !d.drop.baking && d; }, 60000, 'the six fronts on the TV, the full look');
    t.eq(tvfr.drop.failed, null, 'its programs built on the TV', tvfr.drop.failed);
    await t.sleep(500); await t.shot(t.tv(), 'drop-fronts-tv');
    t.handle('live.set', { mapId: own, fx: 'drop', set: { face: 'plain' } });
    const fpl = await t.until(async () => { const x = await gmDrop(t); return x && x.drop && x.drop.fronts === 0 && x.drop.wallPics === 1 && x; }, 15000, 'Edge Plain: the set put away, one front as the tile');
    t.eq(fpl.drop.walls, 1, 'Edge Plain made of Cyber fronts: one of them as a tile', fpl.drop);
    n = await bakes(t); t.handle('live.set', { mapId: own, fx: 'drop', set: { face: 'building', mat: 'concrete_slabs' } }); await full(t, n, 'concrete once more');
    t.handle('fx.remove', { mapId: own, id: 'd1' });
    await t.until(async () => !(await gmDrop(t)), 8000, 'gone with its area');
  }, { ms: 320000 });

  // (10 Dec 2026, Glinn: the Rise tile) Rise on a picture map: painted ground that stands up, each area its own Height,
  // walls and Made of. (10 Dec 2026, Glinn: "the top floats") Seen from the eye over the TV's middle: the ground stays on
  // its squares, a rise's top stands up toward the eye (the map picture there, drawn by the engine), its wall inside its
  // outline; the shadow away from the sun, a Slope's bank a ramp of the map's own ground
  // 24 Dec 2026: the light version. At 25 % the cliffs are real, drawn once and kept, and nothing of them moves; at 50 % what
  // moves far down goes on; the water beside them is drawn small at both
  area.quick('a Drop beside water at 25 % and 50 %: real walls, drawn once and kept while the water goes on; drawn anew when the Sun turns; at 100 % as ever', async (t) => {
    if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
    const s0 = Object.fromEntries(['basePreset', 'dmDetail', 'tvDetail'].map((k) => [k, t.settings[k]])); const k = M(t).grid.size; const sun0 = (M(t).live.drop || {}).sun;
    const look = () => t.t(`(() => { const c = Table.liveView().lcv; const L = c && c.L; const i = L && L.dropInfo; return L && i ? { rich: i.rich && !i.baking && !i.soft, still: L.dropStill, on: !!(L.cliffPart && L.cliffPart.on), small: L.surfPart ? L.surfPart.w / L.el.width : 0, kept: Living.stats.cliffKept || 0, clock: L.clock.water, err: L.gl.getError(), q: c.res / Table.liveView().qres } : null; })()`);
    const go = async (d, ok, what) => { await t.g(`ts.settings({ basePreset: 'Custom', tvDetail: ${d} })`); return t.until(async () => { const x = await look(); return x && x.rich && ok(x) && x; }, 60000, what).catch(async (e) => { throw new Error(`${e.message}: ${JSON.stringify(await look())}`); }); };
    t.handle('live.set', { mapId: own, fx: 'drop', set: { fog: 0.5, below: 'map' } });
    t.handle('fx.stroke', { mapId: own, id: 'ld', preset: 'drop', sid: 'ld1', r: 2 * k, pts: [6 * k, 6 * k, 9 * k, 6 * k] });
    t.handle('fx.stroke', { mapId: own, id: 'lw', preset: 'water', sid: 'lw1', r: 1.5 * k, pts: [14 * k, 6 * k, 16 * k, 6 * k] }); await t.send(own);
    try {
      const a = await go(25, (x) => x.still && x.on && x.small > 0, 'the cliffs kept at 25 %, with fog'); await t.sleep(700); const b = await look();
      t.ok(b.on && b.kept === a.kept && b.clock > a.clock && !b.err, 'the same picture of them while the water moves', [a, b]);
      t.handle('live.set', { mapId: own, fx: 'drop', set: { sun: ((sun0 ?? 135) + 90) % 360 } });
      await t.until(async () => { const x = await look(); return x && x.on && x.kept > b.kept; }, 20000, 'the Sun turned: drawn anew and kept');
      const c = await go(50, (x) => !x.still && !x.on && x.small > 0, 'at 50 % the fog drifts');
      t.ok(Math.abs(c.small - 0.5 / 0.8) < 0.02, 'the water at half the dots, the walls at all of theirs', c);
      t.handle('live.set', { mapId: own, fx: 'drop', set: { fog: 0 } });
      await go(50, (x) => x.still && x.on, 'without fog they are kept at 50 % too');
      await go(100, (x) => !x.on && !x.small, 'at 100 % nothing is drawn apart');
    } finally {
      await t.g(`ts.settings(${JSON.stringify(s0)})`); t.handle('live.set', { mapId: own, fx: 'drop', set: { fog: 0.5, sun: sun0 ?? 135 } });
      for (const id of ['ld', 'lw']) t.handle('fx.remove', { mapId: own, id });
    }
  }, { ms: 120000 });

  // (Glinn 25 Dec 2026) the walls' and fronts' pictures and the kept drawing stayed on the graphics card for the evening
  area.quick('A map without its Drop any more: what the cliffs need leaves the graphics card after a while, not at once; painted again it is all there', async (t) => {
    if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
    const k = M(t).grid.size; const T = 'Table.liveView().lcv';
    const look = () => t.t(`(() => { const c = ${T}; const L = c && c.L; const i = L && L.dropInfo; return L ? { drop: !!(L.src && L.kinds.drop), rich: !!(i && i.rich && !i.baking && !i.soft), walls: !!(L.walls && L.walls.t), fronts: !!(L.fronts && L.fronts.t), draw: !!L.dcache, field: !!L.sdf, let: Living.stats.let || 0, state: L.state, err: L.gl.getError() } : null; })()`);
    const pit = (sid) => t.handle('fx.stroke', { mapId: own, id: 'gd', preset: 'drop', sid, r: 2 * k, pts: [6 * k, 6 * k, 9 * k, 6 * k] });
    t.handle('live.set', { mapId: own, fx: 'drop', set: { fog: 0.5, below: 'map' } });
    t.handle('fx.stroke', { mapId: own, id: 'gw', preset: 'water', sid: 'gw1', r: 1.5 * k, pts: [14 * k, 6 * k, 16 * k, 6 * k] }); pit('gd1'); await t.send(own);
    const there = (x) => x && x.drop && x.rich && x.walls && x.fronts && x.draw && x.field && x;
    try {
      const a = await t.until(async () => there(await look()), 90000, 'the cliffs in full on the TV');
      t.eq(await t.t(`${T}.L.hold`), 20000, 'about 20 seconds'); await t.t(`${T}.L.hold = 2500`);
      t.handle('fx.remove', { mapId: own, id: 'gd' });
      const b = await t.until(async () => { const x = await look(); return x && !x.drop && x; }, 20000, 'the map without its Drop');
      t.ok(b.walls && b.draw, 'kept for the moment', b);
      const c = await t.until(async () => { const x = await look(); return x && !x.walls && !x.fronts && !x.draw && !x.field && x; }, 12000, 'let go');
      t.eq([c.let, c.err], [a.let + 1, 0], 'once, without an error', c);
      pit('gd2'); const d = await t.until(async () => there(await look()), 60000, 'the Drop painted again: all of it there');
      await t.sleep(3200); const e = await look(); t.ok(there(e) && e.let === c.let && !d.err && !e.err, 'and it stays while the map shows it', [d, e]);
    } finally {
      await t.t(`(() => { const c = ${T}; if (c) c.L.hold = 20000; })()`);
      for (const id of ['gd', 'gw']) t.handle('fx.remove', { mapId: own, id });
    }
  }, { ms: 200000 });

  area.deep('Rise: a tile beside Drop with its card (Height, its walls, Made of, Sun); painted on a picture map its walls, shadow and slope on both screens alike', async (t) => {
    if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
    const k = M(t).grid.size; const sun0 = M(t).live.drop && M(t).live.drop.sun;
    t.handle('live.set', { mapId: own, fx: 'drop', set: { sun: 135 } });
    const nature = await t.g(`FXDATA.ELEMENTS.filter((e) => e.family === 'nature').map((e) => e.key)`);
    t.eq(nature.slice(0, 2), ['r:drop', 'r:rise'], 'Rise in Nature, beside Drop', nature);
    t.eq(await t.g(`FXDATA.ELEMENTS.slice(0, 2).map((e) => e.key)`), ['r:drop', 'r:rise'], 'YF14: Drop and Rise first under All, in sight');
    await t.g(`(() => { Play.setTool('fx'); Play.ui.looks = {}; Play.ui.fxFam = 'all'; Play.ui.fxMode = 'paint'; Play.ui.region = 'rise'; Play.ui.paintShape = 'box'; Play.ui.fxFly = true; Play.openPop('fx'); })()`);
    await t.sleep(600);
    const card = await t.g(`(() => ({ heights: [...document.querySelectorAll('.fx-fly .os-riseft .seg-btn')].map((b) => b.textContent.trim()), on: (document.querySelector('.fx-fly .os-riseft .seg-btn.on') || {}).textContent, faces: [...document.querySelectorAll('.fx-fly .os-faces .os-pick')].map((b) => b.dataset.v), made: !!document.querySelector('.fx-fly .os-edgemat:not([hidden])'), sun: !!document.querySelector('.fx-fly .os-sun-dial') }))()`);
    t.eq(card, { heights: ['5 ft', '10 ft', '15 ft', '20 ft', '30 ft', '50 ft'], on: '20 ft', faces: ['building', 'wall', 'cliff', 'plain', 'slope'], made: true, sun: true }, 'its card: Height (20 ft first), its walls with Slope, Made of, the Sun', card);
    await t.g(`document.querySelector('.fx-fly .os-faces .os-pick[data-v="slope"]').click()`); await t.sleep(300);
    t.eq(await t.g(`[!!document.querySelector('.fx-fly .os-edgemat:not([hidden])'), Play.ui.look.face]`), [false, 'slope'], 'a slope is the map\'s own ground: no Made of');
    await t.g(`document.querySelector('.fx-fly .os-faces .os-pick[data-v="cliff"]').click(); document.querySelector('.fx-fly .os-riseft .seg-btn[data-v="30"]').click()`); await t.sleep(300);
    t.eq(await t.g('[Play.ui.look.rise, Play.ui.look.face]'), [30, 'cliff'], 'what the next one will be');
    await t.g(`Play.ui.look.rise = 20; Play.ui.fxFly = false; Play.closePop(); Play.setTool('select')`);
    const tr = await t.g('Play.view().tableRectInMap()'); const X = (q) => tr.x + q * k; const Y = (q) => tr.y + q * k; const gh = tr.h / k;
    await t.cmd('fx.shape', { mapId: own, id: 'r1', sid: 'a', preset: 'rise', shape: 'rect', x: X(3), y: Y(2), w: 8 * k, h: 6 * k, rise: 20, face: 'cliff', mat: 'cliff' });
    await t.cmd('fx.shape', { mapId: own, id: 'r2', sid: 'a', preset: 'rise', shape: 'rect', x: X(4), y: Y(gh - 9), w: 8 * k, h: 6 * k, rise: 15, face: 'slope', mat: 'cliff' });
    await t.cmd('fx.shape', { mapId: own, id: 'r3', sid: 'a', preset: 'rise', shape: 'rect', x: X(tr.w / k - 12), y: Y(3), w: 8 * k, h: 5 * k, rise: 12, face: 'wall', mat: 'stone_wall' });
    t.eq(M(t).fx.filter((f) => f.preset === 'rise').map((f) => [f.rise ?? null, f.face, f.mat]), [[20, 'cliff', 'cliff'], [15, 'slope', 'cliff'], [null, 'wall', 'stone_wall']], 'each area keeps its height, walls and Made of (a height not offered: none, 20 ft)');
    const s = await t.until(async () => { const x = await gmDrop(t); return x && x.drop && x.drop.rise && x.drop.rich && !x.drop.baking && x; }, 90000, 'Rise on the GM screen');
    const tvs = await t.until(async () => { const d = (await t.tvDebug()).living; return d && d.on && d.kinds && d.kinds.drop && d.drop && d.drop.rise && d; }, 90000, 'and on the TV');
    t.eq([s.drop.Z, tvs.drop.D, await t.g('Play.view().stats.regions')], [4, s.drop.D, 0], 'as deep as the highest (20 ft, four squares), seen from the same spot on both screens; not drawn by the effects layer', s.drop);
    // (10 Dec 2026, Glinn: "I can't really accurately paint the cliff shapes I want because the edge is too random")
    const rim = await t.t('({ far: Living.stats.ragFar, fine: Living.stats.fineCliff || null })');
    t.ok(rim.far > 0.15 && rim.far <= 0.65 && rim.fine, 'a cliff\'s rim: uneven, but no further than about half a square from the painted line; its corners kept (the walls\' field from the living map\'s own dots)', rim);
    const spots = (list) => t.g(`(async () => { const v = Play.view(); v.livingProbe = ${JSON.stringify(list.map(([x, y]) => ({ x: X(x), y: Y(y) })))}; await new Promise((r) => setTimeout(r, 900)); const s = v.stats.living; v.livingProbe = null; return (s && s.px) || []; })()`);
    const vp = tr.w / k / 2; const eX = seenAt(11, vp, 4, s.drop.D, 4); // (r1's right edge, 20 ft up: the highest)
    const [top, wall, foot, open, shade, bank, sunny] = await spots([[7, 5], [(eX + 11) / 2, 5], [11.35, 5], [tr.w / k / 2, gh / 2], [12.5, 9], [8, gh - 10.5], [tr.w / k - 12.35, 5.5]]);
    await t.sleep(600); await t.shot(t.tv(), 'rise-tile-tv');
    t.ok(eX < 10.6, 'its top stands up toward the eye: its edge seen inside its foot', [vp, s.drop.D, eX]);
    t.ok(top && top[3] === 255 && open && open[3] < 10, 'its top drawn standing up; the open ground the map picture as it is', [top, open]);
    t.ok(wall && wall[3] === 255 && foot && foot[3] < 225, 'its wall inside its outline, toward the middle of the TV; the ground at its foot open, on its squares', [wall, foot]);
    t.ok(shade && shade[3] > 40 && shade[3] < 250, 'its shadow away from the sun', shade);
    // (10 Dec 2026, Glinn: "more shading so it looks more realistic") where the wall meets the ground: shade at its foot, on its
    // sunny side too (the third rise's left wall, toward the TV's middle: the sun is top left)
    t.ok(sunny && sunny[3] > 40 && sunny[3] < 225, 'the ground at its foot in shade, on the wall\'s sunny side too', sunny);
    t.ok(bank && bank[3] === 255, 'the slope\'s bank round the hill, standing up', bank);
    // (10 Dec 2026, Glinn: "When moving the viewpoint the cliff foot is moving on the Grid position"; then "nothing moves
    // anymore") the TV moved and zoomed in: the eye goes with it, the top is seen elsewhere, the foot stays on its squares
    // (10 Dec 2026, Glinn: "run effortlessly on low end systems") nothing of a Rise moves: while nothing changes,
    // nothing is drawn (the frames are left out, the picture on the screen stays)
    const st0 = [await t.g('[Living.stats.still || 0, Living.stats.dropBakes || 0]'), await t.t('[Living.stats.still || 0, Living.stats.dropBakes || 0]')]; await t.sleep(900);
    const st1 = [await t.g('[Living.stats.still || 0, Living.stats.dropBakes || 0]'), await t.t('[Living.stats.still || 0, Living.stats.dropBakes || 0]')];
    t.ok(st1[0][0] > st0[0][0] + 3 && st1[1][0] > st0[1][0] + 10 && st1[0][1] === st0[0][1] && st1[1][1] === st0[1][1], 'standing still: no frame drawn, nothing drawn anew, on both screens', [st0, st1]);
    // (10 Dec 2026, Glinn: "Jittery when moving") the TV moved in small steps: the full look stays, the kept one moved
    // with the view or the new one, never the simple look in between
    const v0 = { ...M(t).view }; const looks = [];
    for (let i = 1; i <= 8; i++) {
      t.handle('view.update', { mapId: own, x: v0.x - 0.1 * i * v0.zoom, y: v0.y, zoom: v0.zoom }); await t.send(own); await t.sleep(40);
      const a = await gmDrop(t); const b = (await t.tvDebug()).living; looks.push([!!(a && a.drop && a.drop.rich), !!(b && b.drop && b.drop.rich)]);
    }
    t.ok(looks.every((x) => x[0] && x[1]), 'moving: the full look on both screens at every step', looks);
    // (10 Dec 2026, Glinn: "the wall load in parts and rearange during moving") while the view moves every frame has a
    // drawing of its own view: a smaller one where the card takes long for all of it (stats.bakeRows: a slow card), never
    // the last one moved to where its parts now are (streaks at the screen's edge, walls that jump); the sharp one once
    // the view has stood still
    await t.g('Living.stats.bakeRows = 40'); await t.t('Living.stats.bakeRows = 40');
    const vA = { ...M(t).view }; const mv = [];
    const lookOf = (d) => (d && d.drop ? [!!d.drop.rich, !!d.drop.stale, d.drop.soft ? d.drop.soft[0] : 0, d.drop.size ? d.drop.size[0] : 0] : null);
    for (let i = 1; i <= 10; i++) {
      t.handle('view.update', { mapId: own, ...vA, x: vA.x - 0.05 * i * vA.zoom }); t.handle('table.send', { id: own }); await t.sleep(30);
      mv.push([lookOf(await gmDrop(t)), lookOf((await t.tvDebug()).living)]);
    }
    t.ok(mv.every((x) => x.every((d) => d && d[0] && !d[1])), 'moving on a slow card: the full look at every step, never the last drawing moved', mv);
    t.ok(mv.slice(1).every((x) => x.every((d) => d && d[2] > 0 && d[2] < d[3])), 'a smaller drawing of each view while it moves, on both screens', mv);
    const rest = await t.until(async () => { const a = await gmDrop(t); const b = (await t.tvDebug()).living; return a && b && [a, b].every((d) => d.drop && d.drop.rich && !d.drop.baking && !d.drop.soft && !d.drop.stale) && [a.drop.bakeMs, b.drop.bakeMs]; }, 30000, 'the sharp drawing once the view stands still');
    t.ok(rest, 'at rest: the sharp one again, on both screens', rest);
    await t.g('Living.stats.bakeRows = 0'); await t.t('Living.stats.bakeRows = 0');
    // (10 Dec 2026, night, Glinn: "slightly blurry during movement") the size of a move's drawing follows the card, by the
    // card's own clock: bigger where the card is quick than where it is slow (stats.bakeTimes: a card so many times slower)
    const sizeAt = async (times) => {
      await t.t(`Living.stats.bakeTimes = ${times}`);
      const v = { ...M(t).view }; const q = [];
      for (let i = 1; i <= 26; i++) {
        t.handle('view.update', { mapId: own, ...v, x: v.x + 0.05 * i * v.zoom }); t.handle('table.send', { id: own }); await t.sleep(30);
        const d = (await t.tvDebug()).living; if (d && d.drop) q.push([d.drop.softQ, !!d.drop.rich, !!d.drop.stale, d.drop.fullMs, !!d.drop.clock]);
      }
      await t.until(async () => { const d = (await t.tvDebug()).living; return d && d.drop && d.drop.rich && !d.drop.baking && !d.drop.soft; }, 30000, 'the sharp drawing once the view stands still');
      const last = q.slice(-8).map((x) => x[0]).sort((x, y) => x - y);
      return { q, size: last.length ? last[last.length >> 1] : 0, clock: q.length > 0 && q[q.length - 1][4] };
    };
    const quick = await sizeAt(1); const slow = await sizeAt(12);
    await t.t('Living.stats.bakeTimes = 0');
    t.ok([...quick.q, ...slow.q].every((x) => x[1] && !x[2]), 'moving at either speed of the card: the full look, never the last drawing moved', [quick.q.slice(-4), slow.q.slice(-4)]);
    // (a card busy with something else draws small at either speed: then the two are alike)
    t.ok(!quick.clock || (slow.size > 0 && slow.size < 1 && slow.size <= quick.size), 'a move\'s drawing: smaller than all of it on a slow card, and no bigger than on the quick one', { quick: quick.size, slow: slow.size, clock: quick.clock, quickMs: quick.q.slice(-1), slowMs: slow.q.slice(-1) });
    const sm = await t.until(async () => { const x = await gmDrop(t); return x && x.drop && x.drop.rich && !x.drop.baking && x; }, 20000, 'drawn for where the small steps ended');
    t.handle('view.update', { mapId: own, x: v0.x - 4 * v0.zoom, y: v0.y + 2 * v0.zoom, zoom: v0.zoom * 1.4 }); await t.send(own);
    const s2 = await t.until(async () => { const x = await gmDrop(t); return x && x.drop && x.drop.rise && x.drop.rich && !x.drop.baking && x.drop.bakes > sm.drop.bakes && x.drop.D > s.drop.D && x; }, 60000, 'drawn again after the TV moved');
    const tr2 = await t.g('Play.view().tableRectInMap()'); const vp2 = (tr2.x + tr2.w / 2 - tr.x) / k; const eX2 = seenAt(11, vp2, 4, s2.drop.D, 4);
    const vy = gh / 2; const vy2 = (tr2.y + tr2.h / 2 - tr.y) / k; const moved = Math.hypot(eX2 - eX, seenAt(8, vy2, 4, s2.drop.D, 4) - seenAt(8, vy, 4, s.drop.D, 4)); // (its corner: where it is seen before and after)
    const [wall2, foot2] = await spots([[(eX2 + 11) / 2, 5], [11.35, 5]]);
    await t.sleep(600); await t.shot(t.tv(), 'rise-tile-tv-moved');
    t.ok(vp2 !== vp && s2.drop.D > s.drop.D && moved > 0.15, 'the eye went with the TV (lower as it zoomed in): the top seen elsewhere', [vp, vp2, vy, vy2, s.drop.D, s2.drop.D, moved]);
    t.eq([wall2[3], foot2[3] < 225], [255, true], 'its wall drawn, the ground at its foot still open: on its squares', [wall2, foot2]);
    t.handle('view.update', { mapId: own, ...v0 }); await t.send(own);
    for (const id of ['r1', 'r2', 'r3']) t.handle('fx.remove', { mapId: own, id });
    t.handle('live.set', { mapId: own, fx: 'drop', set: { sun: sun0 ?? 135 } });
    await t.until(async () => !(await gmDrop(t)), 8000, 'gone with its areas');
  }, { ms: 200000 });

  // (10 Dec 2026, Glinn: "I cannot use rise and drop together") both on one map: Drop's pass draws the pits, Rise's over
  // it the rises, standing up over the ground and the pits alike; a rise at a pit's edge has its walls on down into it
  area.deep('Drop and Rise together on a picture map: the pits far down, the rises standing up over the ground and the pits, on both screens', async (t) => {
    if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
    const k = M(t).grid.size; const sun0 = M(t).live.drop && M(t).live.drop.sun;
    t.handle('live.set', { mapId: own, fx: 'drop', set: { sun: 135, below: 'map', height: 8 } });
    const tr = await t.g('Play.view().tableRectInMap()'); const X = (q) => tr.x + q * k; const Y = (q) => tr.y + q * k; const gw = tr.w / k; const gh = tr.h / k;
    await t.cmd('fx.shape', { mapId: own, id: 'b1', sid: 'a', preset: 'drop', shape: 'rect', x: X(5), y: Y(2), w: 8 * k, h: 6 * k });
    await t.cmd('fx.shape', { mapId: own, id: 'b2', sid: 'a', preset: 'rise', shape: 'rect', x: X(2), y: Y(2), w: 3 * k, h: 6 * k, rise: 20, face: 'cliff', mat: 'cliff' });
    await t.cmd('fx.shape', { mapId: own, id: 'b3', sid: 'a', preset: 'rise', shape: 'rect', x: X(gw - 12), y: Y(3), w: 8 * k, h: 5 * k, rise: 30, face: 'wall', mat: 'stone_wall' });
    const ok = (d) => d && d.drop && !d.drop.rise && d.drop.both && d.drop.rich && !d.drop.baking && d.drop.both.rich && !d.drop.both.baking;
    const s = await t.until(async () => { const x = await gmDrop(t); return ok(x) && x; }, 90000, 'Drop and Rise on the GM screen');
    const tvs = await t.until(async () => { const d = (await t.tvDebug()).living; return d && d.on && ok(d) && d; }, 90000, 'and on the TV');
    t.eq([s.drop.Z, s.drop.both.Z, s.drop.both.rise, tvs.drop.D, tvs.drop.both.D], [16, 6, true, s.drop.D, s.drop.both.D], 'the pits as deep as Drop\'s Height (8 storeys, 16 squares), the rises as high as the highest (30 ft, six squares); seen from the same spot on both screens', s.drop);
    const spots = (list) => t.g(`(async () => { const v = Play.view(); v.livingProbe = ${JSON.stringify(list.map(([x, y]) => ({ x: X(x), y: Y(y) })))}; await new Promise((r) => setTimeout(r, 900)); const s = v.stats.living; v.livingProbe = null; return (s && s.px) || []; })()`);
    const vx = gw / 2; const vy = gh / 2; const R = s.drop.both; const at = (x, y, h) => [seenAt(x, vx, h, R.D, R.Z), seenAt(y, vy, h, R.D, R.Z)];
    const eL = seenAt(gw - 12, vx, 6, R.D, R.Z); // (b3's left edge, 30 ft up)
    const [pit, edge, top2, top3, wall3, foot3, open] = await spots([[10, 5], [6.6, 5], at(3.5, 5, 4), at(gw - 8, 5.5, 6), [(gw - 12 + eL) / 2, 5.5], [gw - 12.35, 5.5], [gw / 2, gh / 2 + 3]]);
    await t.sleep(600); await t.shot(t.tv(), 'drop-rise-tv');
    t.ok(pit && pit[3] === 255, 'the pit: drawn far down', pit);
    t.ok(edge && edge[3] === 255, 'at the pit\'s edge the rise\'s wall, on down into it', edge);
    t.ok(top2 && top2[3] === 255 && top3 && top3[3] === 255, 'the rises\' tops standing up toward the eye', [top2, top3]);
    t.ok(wall3 && wall3[3] === 255 && foot3 && foot3[3] > 30 && foot3[3] < 200 && open && open[3] < 10, 'a rise\'s wall inside its outline, toward the middle of the TV; the ground at its foot in the wall\'s shade (10 Dec 2026), the open ground the map as it is', [eL, wall3, foot3, open]);
    for (const id of ['b1', 'b2', 'b3']) t.handle('fx.remove', { mapId: own, id });
    t.handle('live.set', { mapId: own, fx: 'drop', set: { sun: sun0 ?? 135 } });
    await t.until(async () => !(await gmDrop(t)), 8000, 'gone with its areas');
  }, { ms: 220000 });

  // (10 Dec 2026, Glinn: "We can remove that one too. Given we only draw with the effect") Draw has no Drop edge: the
  // Drop tile is painted on a drawing as on a picture, and a floor drawn with the edge the day it was one is a ledge
  // (10 Dec 2026, Glinn: "Drawing the cliffs feels like it's lagging … We draw -> It shows where we drew -> Once we're done
  // drawing -> It loads everything at once -> Maid running loading 'Drawing cliffs' -> Done") a stroke of Rise or Drop is
  // held on the GM screen as a tint and goes out whole at the release (gm-play.js: holdsPaint, cliffsLoad)
  area.deep('Painting a cliff with the brush: a tint where the hand draws and nothing sent; at the release the stroke whole on both screens, the maid while it is drawn; Erase the same', async (t) => {
    if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
    await t.g(`(() => { Play.setTool('fx'); Play.ui.looks = {}; Play.ui.fxFam = 'all'; Play.ui.fxMode = 'paint'; Play.ui.region = 'rise'; Play.ui.paintShape = 'brush'; Play.ui.paintIn = 2; Play.ui.look.rise = 20; Play.ui.look.face = 'cliff'; Play.ui.fxFly = false; Play.closePop(); Play.cliffs(true); })()`);
    await t.sleep(400);
    const tr = await t.g('Play.view().tableRectInMap()');
    const at = (u, v) => t.g(`Play.view().mapToScreen(${tr.x + u * tr.w}, ${tr.y + v * tr.h})`);
    const a = await at(0.3, 0.5); const b = await at(0.7, 0.6);
    const rises = () => M(t).fx.filter((f) => f.preset === 'rise');
    // the hand: down at a, along to b in twelve steps, held there (hold: what is seen meanwhile), then up
    const stroke = async (hold) => {
      await t.mouse('mouseMove', a.x, a.y); await t.mouse('mouseDown', a.x, a.y);
      for (let i = 1; i <= 12; i++) await t.mouse('mouseMove', a.x + ((b.x - a.x) * i) / 12, a.y + ((b.y - a.y) * i) / 12 + Math.sin(i) * 6, 'left', { modifiers: ['leftButtonDown'] });
      await t.sleep(400); const mid = await hold();
      await t.mouse('mouseUp', b.x, b.y);
      return mid;
    };
    const mid = await stroke(async () => ({ c: await t.g('Play.cliffs()'), sent: rises().length, tv: !!((await t.tvDebug()).living || {}).on }));
    t.ok(mid.c.tints === 1 && mid.sent === 0 && !mid.tv, 'while the hand draws: a tint where it went; nothing sent, the TV as it was', mid);
    const pill = await t.until(async () => { const c = await t.g('Play.cliffs()'); return c.pill && c; }, 8000, 'the pill with the maid');
    t.ok(/cliffs/i.test(pill.text), 'at the release: the maid\'s pill, "Drawing cliffs"', pill);
    const r = await t.until(() => { const x = rises(); return x.length === 1 && x[0]; }, 5000, 'the stroke sent');
    t.ok(r.strokes.length === 1 && r.strokes[0].pts.length >= 16 && r.face === 'cliff', 'the stroke whole, in one piece: a Rise with a cliff', [r.strokes.length, r.strokes[0].pts.length, r.face]);
    await t.until(async () => { const x = await gmDrop(t); const c = await t.g('Play.cliffs()'); return x && x.drop && x.drop.rise && x.drop.rich && !x.drop.baking && !c.waiting && !c.tints; }, 90000, 'the cliff drawn on the GM screen, the tint gone');
    await t.until(async () => { const d = (await t.tvDebug()).living; return d && d.on && d.drop && d.drop.rise && d.drop.rich && !d.drop.baking; }, 90000, 'and on the TV');
    await t.shot(t.gm(), 'cliff-painted-gm');
    // Erase, twice as wide along the same way: held as well
    await t.g(`Play.ui.paintShape = 'erase'; Play.ui.paintIn = 4`); await t.sleep(200);
    const mid2 = await stroke(async () => ({ c: await t.g('Play.cliffs()'), cuts: rises()[0].strokes.filter((x) => x.cut).length, red: await t.g('!!document.querySelector(".stroke-tint.erase")') }));
    t.ok(mid2.c.tints === 1 && mid2.red && mid2.cuts === 0, 'Erase on a map with a cliff: a red tint while the hand draws, nothing taken away yet', mid2);
    await t.until(() => rises().length === 0 || rises()[0].strokes.some((x) => x.cut), 5000, 'taken away at the release');
    await t.until(async () => { const c = await t.g('Play.cliffs()'); return !c.waiting && !c.tints; }, 30000, 'its tint gone');
    for (const f of rises()) t.handle('fx.remove', { mapId: own, id: f.id });
    await t.g(`Play.cliffs(false); Play.ui.paintShape = 'box'; Play.ui.paintIn = 2; Play.setTool('select')`);
    await t.until(async () => !(await gmDrop(t)), 8000, 'gone with its areas');
  }, { ms: 260000 });

  // 11 Dec 2026 (Glinn: "we need the shape tool for Drop and Rise"): Shape beside Round, for these two only. Its corners
  // clicked one by one, as in Draw: Backspace takes the last back, a click on the first closes it, Esc lets it go; Alt at
  // the first corner and Enter: what it covers goes
  area.deep('Rise with Shape: its corners clicked on the map, the last taken back, closed on the first; the rise of that outline on both screens; Esc lets a half one go; Alt and Enter erase', async (t) => {
    if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
    const k = M(t).grid.size;
    const tools = () => t.g(`[...document.querySelectorAll('#pop .os-tabs2 .tile')].map((b) => b.dataset.v.slice(4) + (b.classList.contains('on') ? '*' : ''))`);
    await t.g(`(() => { Play.setTool('fx'); Play.ui.looks = {}; Play.ui.fxFam = 'all'; Play.ui.fxMode = 'paint'; Play.ui.region = 'mist'; Play.ui.paintShape = 'box'; Play.ui.fxFly = false; Play.openPop('fx'); })()`);
    await t.sleep(400);
    const mist = await tools();
    await t.g(`(() => { Play.ui.region = 'rise'; Play.ui.look.rise = 20; Play.ui.look.face = 'cliff'; Play.ui.look.mat = 'cliff'; Play.openPop('fx'); })()`); await t.sleep(400);
    t.eq([mist, await tools()], [['select', 'box*', 'round', 'brush', 'erase'], ['select', 'box*', 'round', 'shape', 'brush', 'erase']], 'Shape beside Round for Rise (and Drop), not for the other painted effects');
    await t.g(`document.querySelector('#pop .os-tabs2 .tile[data-v="fxt-shape"]').click()`); await t.sleep(300);
    t.eq([await t.g('Play.ui.paintShape'), (await tools())[3]], ['shape', 'shape*'], 'Shape in hand');
    await t.g(`Play.closePop(); Play.cliffs(true)`); await t.sleep(300);
    const tr = await t.g('Play.view().tableRectInMap()'); const X = (q) => tr.x + q * k; const Y = (q) => tr.y + q * k;
    const at = (u, v) => t.g(`Play.view().mapToScreen(${X(u)}, ${Y(v)})`);
    const rises = () => M(t).fx.filter((f) => f.preset === 'rise');
    const near = (a, b) => !!a && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 0.06 * k); // (review 14 Dec, point 5: corners where the mouse is, not on half squares; a pixel or so of the mouse)
    const draft = () => t.g(`(() => { const s = document.querySelector('.fx-poly'); return s ? { line: s.querySelector('polyline').getAttribute('points').trim().split(' ').length, fill: !!s.querySelector('polygon'), erase: s.classList.contains('erase') } : null; })()`);
    // an L: six corners (one wrong, taken back), then the first again
    const L = [[4, 3], [12, 3], [12, 6], [8, 6], [8, 10], [4, 10]];
    for (const [u, v] of L.slice(0, 4)) { const p = await at(u, v); await t.click(p.x, p.y); }
    const w = await at(10, 12); await t.click(w.x, w.y);
    const d5 = await draft();
    await t.key('Backspace');
    const d4 = await draft();
    for (const [u, v] of L.slice(4)) { const p = await at(u, v); await t.click(p.x, p.y); }
    t.ok(d5 && d4 && d5.line === 6 && d4.line === 5 && d4.fill && rises().length === 0, 'the outline follows each click and the pointer; Backspace takes the last corner back; nothing sent yet', [d5, d4]);
    const f0 = await at(4, 3); await t.click(f0.x, f0.y);
    const r = await t.until(() => { const x = rises(); return x.length === 1 && x[0]; }, 5000, 'the shape sent');
    const outline = r.strokes.find((x) => x.poly && !x.cut);
    t.eq([outline && outline.pts.length / 2, near(outline && outline.pts.slice(0, 4), [X(4), Y(3), X(12), Y(3)]), r.rise ?? 20, r.face], [6, true, 20, 'cliff'], 'a click on the first corner closes it: a Rise of those six corners (where they were clicked), with the card\'s height and walls', outline && outline.pts);
    t.ok(r.strokes.some((x) => x.nm), 'with its dots inside', r.strokes.length);
    await t.until(async () => { const x = await gmDrop(t); const c = await t.g('Play.cliffs()'); return x && x.drop && x.drop.rise && x.drop.rich && !x.drop.baking && !c.waiting; }, 90000, 'the rise drawn on the GM screen, the outline gone');
    await t.until(async () => { const d = (await t.tvDebug()).living; return d && d.on && d.drop && d.drop.rise && d.drop.rich && !d.drop.baking; }, 90000, 'and on the TV');
    await t.until(() => t.g('document.querySelectorAll(".fx-poly").length === 0'), 2000, 'the outline gone once the cliff shows'); // (it fades for 0.3 s first; counted at once it was still there when the TV was quick)
    await t.sleep(600); await t.shot(t.tv(), 'rise-shape-tv'); await t.shot(t.gm(), 'rise-shape-gm');
    // Esc: a half one goes, nothing made
    for (const [u, v] of [[16, 3], [20, 3]]) { const p = await at(u, v); await t.click(p.x, p.y); }
    const half = await draft();
    await t.key('Escape');
    t.ok(half && half.line === 3 && !(await draft()) && rises().length === 1 && rises()[0].strokes.filter((x) => x.poly && !x.cut).length === 1, 'Esc: a shape half clicked goes; nothing made', half);
    // Alt at the first corner: a red one; Enter closes it and what it covers goes
    const e0 = await at(8, 4); await t.click(e0.x, e0.y, 'left', ['alt']);
    for (const [u, v] of [[14, 4], [14, 11]]) { const p = await at(u, v); await t.click(p.x, p.y); }
    const red = await draft();
    await t.key('Return');
    const cut = await t.until(() => { const x = rises(); return x.length === 1 && x[0].strokes.find((s) => s.cut && s.poly); }, 5000, 'the erasing shape sent');
    t.ok(red && red.erase && cut.pts.length === 6, 'Alt at the first corner: a red shape; Enter closes it and takes away what it covers', [red, cut.pts]);
    await t.until(async () => { const c = await t.g('Play.cliffs()'); return !c.waiting; }, 30000, 'its outline gone');
    for (const f of rises()) t.handle('fx.remove', { mapId: own, id: f.id });
    await t.g(`Play.cliffs(false); Play.ui.paintShape = 'box'; Play.setTool('select')`);
    await t.until(async () => !(await gmDrop(t)), 8000, 'gone with its areas');
  }, { ms: 220000 });

  area.deep('Drop on a drawn map: Draw has no Drop edge (such a floor is a ledge); Ground above Terrain says what lies around the drawing and below a Drop; a street painted as a Drop between two drawn floors, on both screens', async (t) => {
    const ch = t.store.cur.meta.chapters[0];
    const r = t.handle('map.add', { chapterId: ch.id, oldschool: true }); const dm = r.id;
    await t.until(() => t.g(`Play.state() && Play.state().map && Play.state().map.id === ${JSON.stringify(dm)}`), 8000, 'the drawn map to open');
    const D = () => t.store.map(dm); const k = D().grid.size;
    await t.g(`(() => { Play.setTool('oldschool'); Play.openPop('oldschool'); })()`); await t.sleep(600);
    const edges = await t.g(`[...document.querySelectorAll('#pop .os-edges .os-pick')].map((b) => b.dataset.v)`);
    t.eq(edges, ['walls', 'rock', 'ledge', 'cliff', 'fade'], 'the edges: Walls, Rock, Ledge, Cliff, Fade; no Drop, no Rise', edges);
    t.ok(await t.g(`!Oldschool.EDGES.includes('drop') && !document.querySelector('#pop .os-faces') && !document.querySelector('#pop .drop-card')`), 'no walls going down to pick in Draw, no Drop card');
    // (9 Dec 2026, Glinn: "Move all of the Ground/below functions to a new Foldout above Terrain", "move these to the top
    // of the Ground menu itself") Ground: nine pictures on top of its panel, no second column; one pick sets the Ground
    // and Drop's Below (10 Dec 2026: Depth and the fog are on the Drop tile's card alone)
    await t.clickSel('.os-groups .tile[data-g="ground"]'); await t.sleep(600);
    const gp = await t.g(`(() => [[...document.querySelectorAll('#pop .os-groups .tile')].map((b) => b.dataset.g), !!document.querySelector('#pop .os-tabs2:not([hidden])'), [...document.querySelectorAll('#pop .os-ground .wet-preset')].map((b) => b.dataset.v + (b.querySelector('img') && b.querySelector('img').getAttribute('src') ? '' : ' (no picture)')), (document.querySelector('#pop .os-ground .wet-preset.on') || {}).dataset.v])()`);
    t.eq(gp, [['ground', 'terrain', 'structure', 'texture', 'style'], false, ['drawing', 'tile', 'picture', 'streets', 'sea', 'lava', 'clouds', 'dark', 'void'], 'drawing'], 'Ground above Terrain, no second column; None, Tile, Picture, the scenes, Dark beside Void, each a picture; Drawing to begin with', gp);
    const rg = await t.g(`[...document.querySelectorAll('#pop input[type=range]')].filter((x) => x.offsetParent).map((x) => x.getAttribute('aria-label'))`);
    t.ok(!rg.includes('Depth') && !rg.includes('Fog'), 'no Depth or Fog in Draw: they are on the Drop tile\'s card', rg);
    await t.g(`document.querySelector('#pop .os-ground [data-v="streets"]').click()`);
    await t.until(() => D().ground && D().ground.kind === 'scene' && D().ground.scene === 'streets' && D().live.drop.below === 'ground', 5000, 'Streets: the Ground a scene, Below the Ground, in one step');
    await t.until(() => t.g(`(() => { const i = [...document.querySelectorAll('#pop input[type=range]')].find((x) => x.offsetParent && x.getAttribute('aria-label') === 'Traffic'); return !!i && document.querySelector('#pop .os-ground .wet-preset.on').dataset.v === 'streets'; })()`), 4000, 'its Traffic slider, Streets marked');
    await t.shot(t.gm(), 'drop-draw-ground');
    t.handle('history.undo', { mapId: dm }); await t.send(dm);
    t.eq([D().ground || null, D().live.drop.below], [null, 'map'], 'one undo takes both back (9 Dec 2026: the Ground is in the undo steps now, Below with it)');
    t.handle('history.redo', { mapId: dm }); await t.send(dm);
    t.eq([D().ground && D().ground.scene, D().live.drop.below], ['streets', 'ground'], 'and one redo brings both again');
    t.handle('history.undo', { mapId: dm }); await t.send(dm);
    await t.g(`document.querySelector('#pop .os-ground [data-v="dark"]').click()`);
    await t.until(() => !D().ground && D().live.drop.below === 'dark', 5000, 'Dark: no Ground, dark below');
    await t.g(`document.querySelector('#pop .os-ground [data-v="drawing"]').click()`);
    await t.until(() => !D().ground && D().live.drop.below === 'map', 5000, 'Drawing: the drawing far below again');
    await t.g(`(() => { Play.closePop(); Play.openPop('oldschool'); })()`); await t.sleep(400);
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-fly, #pop .ground-box')].length`), 0, 'no card open, and Ground is not in Map settings any more');
    await t.clickSel('#pop .os-mapbtn'); await t.sleep(500);
    t.eq(await t.count('#pop .os-fly .ground-box'), 0, 'Map settings without Ground');
    await t.clickSel('#pop .os-mapbtn'); await t.clickSel('.os-groups .tile[data-g="terrain"]'); await t.sleep(400);
    await t.g(`(() => { Play.closePop(); Play.setTool('select'); })()`);
    const tile = { rel: 'Tiles/Tablescape/Old cobblestone.webp' };
    t.handle('os.add', { mapId: dm, item: { kind: 'area', shape: 'rect', pts: [[2 * k, 2 * k], [14 * k, 18 * k]], tile, edge: 'drop', mat: 'timber_frame_wall', level: 0 } }); // (drawn the day Drop was an edge)
    t.handle('os.add', { mapId: dm, item: { kind: 'area', shape: 'rect', pts: [[20 * k, 2 * k], [32 * k, 18 * k]], tile, edge: 'drop', mat: 'slate', face: 'cliff', level: 0 } });
    t.handle('os.add', { mapId: dm, item: { kind: 'area', shape: 'rect', pts: [[14 * k, 0], [20 * k, 20 * k]], tile: { rel: 'Tiles/Tablescape/Slate.webp' }, edge: 'ledge', mat: 'stone_wall', level: 0 } });
    await t.send(dm);
    t.eq(D().os.items.map((it) => [it.edge, it.face || null]), [['ledge', null], ['ledge', null], ['ledge', null]], 'a floor with the edge Drop: a ledge, without walls of its own');
    await t.until(() => D().bg && D().bg.url, 90000, 'the picture of the drawing');
    t.ok(!(await t.g('(() => { const v = Play.view(); return v.hasDrop(v.map); })()')), 'the drawing alone: nothing falls away');
    // the Drop tile, painted along the street between the two floors: a cliff of slate, ten storeys
    t.handle('live.set', { mapId: dm, fx: 'drop', set: { height: 10, fog: 0.3, face: 'cliff', mat: 'slate', below: 'map' } });
    await t.cmd('fx.shape', { mapId: dm, id: 'dd1', sid: 'a', preset: 'drop', shape: 'rect', x: 14 * k, y: 0, w: 6 * k, h: 20 * k });
    await t.send(dm);
    const s = await t.until(async () => { const x = await t.g('Play.view().stats.living'); return x && x.on && x.kinds && x.kinds.drop && x.drop && x; }, 90000, 'the painted Drop on the drawing, on the GM screen');
    const tvs = await t.until(async () => { const d = (await t.tvDebug()).living; return d && d.on && d.kinds && d.kinds.drop && d.drop && d; }, 60000, 'and on the TV');
    t.eq(tvs.drop.D, s.drop.D, 'both screens look down from the same spot');
    const wp = await t.until(async () => { const x = await t.g('Play.view().stats.living'); return x && x.drop && x.drop.wallPics >= 1 && x.drop; }, 15000, 'the walls\' picture');
    t.eq([wp.walls, wp.wallPics, wp.Z], [1, 1, 20], 'one place, the card\'s walls (the drawing has none of its own); ten storeys down', wp);
    await t.until(async () => { const d = await gmDrop(t); return d && d.drop && d.drop.rich && !d.drop.baking; }, 90000, 'the full look on the drawing');
    const spots = (list) => t.g(`(async () => { const v = Play.view(); v.livingProbe = ${JSON.stringify(list.map(([x, y]) => ({ x: x * k, y: y * k })))}; await new Promise((r) => setTimeout(r, 900)); const s = v.stats.living; v.livingProbe = null; return (s && s.px) || []; })()`);
    const [roof, street] = await spots([[8, 10], [17, 4]]);
    t.ok(roof && roof[3] === 0 && street && street[3] === 255, 'the floors stay as drawn, the street painted as a Drop falls away', [roof, street]);
    await t.sleep(600); await t.shot(t.tv(), 'drop-draw-tv');
    t.handle('edit.open', { id: own }); await t.send(own);
  }, { ms: 200000 });

  // (10 Dec 2026, Glinn: "I cannot use rise and drop together") a drawing with a painted Drop and painted Rises: the
  // street between the floors falls away, the rises stand up on them, a rise at the street's edge with its walls on down
  // into it. (10 Dec 2026, Glinn: Rise in Draw "not needed and unnecessarily complicated", and Drop: "We can remove that
  // one too": no Rise or Drop edge; a floor drawn with one is a ledge)
  area.deep('Drop and Rise together on a drawn map: a street painted as a Drop between the floors far down, painted Rises standing up on them, on both screens; Draw has no Rise edge', async (t) => {
    const ch = t.store.cur.meta.chapters[0];
    const dm = t.handle('map.add', { chapterId: ch.id, oldschool: true }).id;
    await t.until(() => t.g(`Play.state() && Play.state().map && Play.state().map.id === ${JSON.stringify(dm)}`), 8000, 'the drawn map to open');
    const D = () => t.store.map(dm); const k = D().grid.size;
    const T = (n) => ({ rel: `Tiles/Tablescape/${n}.webp` });
    const add = (item) => t.handle('os.add', { mapId: dm, item: { kind: 'area', shape: 'rect', level: 0, ...item } });
    add({ pts: [[0, 0], [20 * k, 26 * k]], tile: T('Grass and dirt'), edge: 'ledge', mat: 'stone_wall' });
    add({ pts: [[26 * k, 0], [44 * k, 26 * k]], tile: T('Grass and dirt'), edge: 'ledge', mat: 'stone_wall' });
    add({ pts: [[2 * k, 2 * k], [6 * k, 6 * k]], tile: T('Rock'), edge: 'rise', mat: 'cliff', face: 'cliff', rise: 20 }); // (a floor drawn with Rise the day it was an edge)
    t.eq([D().os.items[2].edge, D().os.items[2].face ?? null, D().os.items[2].rise ?? null], ['ledge', null, null], 'a floor with the edge Rise: a ledge', D().os.items[2]);
    t.ok(await t.g(`!Oldschool.EDGES.includes('rise')`), 'Draw has no Rise edge');
    await t.cmd('fx.shape', { mapId: dm, id: 'dr1', sid: 'a', preset: 'rise', shape: 'rect', x: 26 * k, y: 4 * k, w: 4 * k, h: 8 * k, rise: 20, face: 'cliff', mat: 'cliff' }); // (at the street's far edge)
    await t.cmd('fx.shape', { mapId: dm, id: 'dr2', sid: 'a', preset: 'rise', shape: 'rect', x: 34 * k, y: 16 * k, w: 6 * k, h: 6 * k, rise: 30, face: 'wall', mat: 'stone_wall' });
    await t.cmd('fx.shape', { mapId: dm, id: 'dr0', sid: 'a', preset: 'drop', shape: 'rect', x: 20 * k, y: 0, w: 6 * k, h: 26 * k }); // (the street between the floors)
    t.handle('live.set', { mapId: dm, fx: 'drop', set: { height: 8, fog: 0.3, sun: 135, face: 'wall', mat: 'stone_wall', below: 'map' } });
    await t.send(dm);
    const ok = (d) => d && d.drop && !d.drop.rise && d.drop.both && d.drop.rich && !d.drop.baking && d.drop.both.rich && !d.drop.both.baking;
    const s = await t.until(async () => { const x = await gmDrop(t); return ok(x) && x; }, 90000, 'Drop and Rise of the drawing on the GM screen');
    const tvs = await t.until(async () => { const d = (await t.tvDebug()).living; return d && d.on && ok(d) && d; }, 90000, 'and on the TV');
    t.ok(await t.g(`(() => { const v = Play.view(); return v.hasDrop(v.map) && v.bothDrop(v.map) && !v.hasRise(v.map); })()`), 'a Drop with rises: both drawn');
    t.eq([s.drop.Z, s.drop.both.Z, s.drop.walls, tvs.drop.D, tvs.drop.both.D], [16, 6, 3, s.drop.D, s.drop.both.D], 'the street 16 squares down, the rises as high as the highest (30 ft); a place for the card\'s walls and each rise\'s; the same spot on both screens', s.drop);
    const spots = (list) => t.g(`(async () => { const v = Play.view(); v.livingProbe = ${JSON.stringify(list.map(([x, y]) => ({ x: x * k, y: y * k })))}; await new Promise((r) => setTimeout(r, 900)); const s = v.stats.living; v.livingProbe = null; return (s && s.px) || []; })()`);
    const tr = await t.g('Play.view().tableRectInMap()'); const vx = (tr.x + tr.w / 2) / k; const vy = (tr.y + tr.h / 2) / k;
    const R = s.drop.both; const at = (x, y, h) => [seenAt(x, vx, h, R.D, R.Z), seenAt(y, vy, h, R.D, R.Z)]; const eL = seenAt(34, vx, 6, R.D, R.Z);
    const [street, edge, top1, wall2, foot2, ground] = await spots([[22, 20], [25.5, 8], at(28, 8, 4), [(34 + Math.min(eL, (tr.x + tr.w) / k - 0.3)) / 2, 19], [33.65, 19], [8, 20]]);
    await t.sleep(600); await t.shot(t.tv(), 'drop-rise-draw-tv');
    t.ok(vx < 25 && street && street[3] === 255 && edge && edge[3] === 255, 'the street far down; at its edge the rise\'s wall, on down into it', [vx, street, edge]);
    t.ok(top1 && top1[3] === 255, 'a rise top standing up toward the eye (the higher one by the TV edge leans out past it)', top1);
    t.ok(wall2 && wall2[3] === 255 && foot2 && foot2[3] > 30 && foot2[3] < 200 && ground && ground[3] < 10, 'a rise\'s wall inside its outline, toward the middle of the TV; the floor at its foot in the wall\'s shade (10 Dec 2026), the other floors the drawing as it is', [eL, wall2, foot2, ground]);
    // (10 Dec 2026, Glinn: "The top Textures are blurry") a rise's top takes its picture from the drawing's sharp tiles,
    // not from the picture under them (which has half their dots at best): those under the rises are on the card
    const shp = await t.until(async () => { const x = await t.t('Living.stats.sharp'); return x && x.n > 0 && x.n === x.want && x; }, 40000, 'the sharp tiles under the rises, on the TV');
    const tiles = D().bg.sharp;
    t.ok(tiles && shp.n < tiles.tiles.length && shp.L >= 128 && shp.L <= tiles.P * tiles.ts && shp.mb <= 128, 'the rises\' tops from the drawing\'s sharp tiles: only those under them, not more dots than a tile has', [shp, tiles && [tiles.P, tiles.ts, tiles.tiles.length]]);
    t.handle('edit.open', { id: own }); await t.send(own);
  }, { ms: 220000 });

  // (9 Dec 2026, Glinn: "the ability to add a background to drawn maps, maybe to regular maps too") the Ground: a Draw
  // tile or a picture, repeated under and around the drawing on both screens; with Drop it lies far below. (11 Dec 2026,
  // Glinn: "We don't need the ground option here anymore given that we can set everything in the drop and rise effect
  // now. You can leave it for the oldschool tool") a drawn map's alone: not in Map settings, not drawn on a picture map
  area.deep('Ground: a drawn map\'s alone (Draw → Ground): not in Map settings, not drawn on a picture map, whose Drop\'s Below "Ground" becomes the scene; a tile under a drawing and a moving scene round it on both screens', async (t) => {
    const grass = require('../../library').resolveRef({ rel: 'Tiles/Tablescape/Grass and dirt.webp' });
    t.ok(grass && require('fs').existsSync(grass), 'the grass tile comes with the app', grass);
    if (t.state.liveMapId !== own || t.state.editMapId !== own) { t.handle('edit.open', { id: own }); await t.send(own); }
    const k = M(t).grid.size;
    await t.g(`(() => { Play.setTool('select'); Play.openPop('map'); })()`); await t.sleep(500);
    t.eq([await t.count('#pop .map-has'), await t.count('#pop .ground-box')], [1, 0], 'Map settings: no Ground any more');
    await t.g('Play.closePop()');
    t.handle('ground.set', { mapId: own, path: grass, kind: 'tile', w: 4 * k, x: 0, y: 0 }); await t.send(own); await t.sleep(1500);
    t.eq([await t.g('Play.view().stats.ground'), ((await t.tvDebug()).fx || {}).ground || null], [null, null], 'a Ground on a picture map (set before): kept, not drawn on either screen');
    t.handle('ground.set', { mapId: own, path: null }); await t.send(own);
    // a picture map's Drop with Below "Ground", from before: the scene the Ground was (its Traffic too), else the map
    const MS = require('../../mapstate');
    const nm = (x) => MS.normalize(Object.assign(MS.emptyMap('t'), x)).live.drop;
    const cv = [nm({ ground: { kind: 'scene', scene: 'streets', busy: 0.3 }, live: { drop: { below: 'ground' } } }), nm({ ground: { kind: 'tile', path: grass, w: 4 }, live: { drop: { below: 'ground' } } }), nm({ os: { items: [] }, ground: { kind: 'scene', scene: 'sea' }, live: { drop: { below: 'ground' } } })];
    t.eq(cv.map((d) => [d.below, d.busy]), [['streets', 0.3], ['map', cv[1].busy], ['ground', cv[2].busy]], 'Below "Ground" on a picture map: the Ground\'s scene with its Traffic, or the map; a drawn map keeps its Ground', cv);
    // Drop's card on a picture map: Below without Ground
    await t.g(`(() => { Play.setTool('fx'); Play.ui.looks = {}; Play.ui.fxFam = 'all'; Play.ui.fxMode = 'paint'; Play.ui.region = 'drop'; Play.ui.paintShape = 'box'; Play.ui.fxFly = true; Play.openPop('fx'); })()`); await t.sleep(600);
    const bl = await t.g(`[...document.querySelectorAll('.fx-fly .drop-below .wet-preset')].filter((b) => !b.hidden).map((b) => b.dataset.v)`);
    t.eq(bl, ['map', 'dark', 'streets', 'sea', 'lava', 'clouds', 'void'], 'Drop\'s Below on a picture map: no Ground', bl);
    await t.g(`(() => { Play.ui.fxFly = false; Play.closePop(); Play.setTool('select'); })()`);
    // a drawn house on grass, then a moving scene round it; None takes it away
    const ch = t.store.cur.meta.chapters[0];
    const dm = t.handle('map.add', { chapterId: ch.id, oldschool: true }).id;
    await t.until(() => t.g(`Play.state() && Play.state().map && Play.state().map.id === ${JSON.stringify(dm)}`), 8000, 'the drawn map to open');
    const D = () => t.store.map(dm); const kd = D().grid.size;
    t.handle('os.add', { mapId: dm, item: { kind: 'area', shape: 'rect', pts: [[4 * kd, 4 * kd], [14 * kd, 12 * kd]], tile: { rel: 'Tiles/Tablescape/Old cobblestone.webp' }, edge: 'walls', mat: 'stone_wall', level: 0 } });
    t.handle('ground.set', { mapId: dm, path: grass, kind: 'tile', w: 4 * kd, x: 0, y: 0 }); await t.send(dm);
    const G = D().ground;
    t.ok(G && G.kind === 'tile' && G.w === 4 * kd && G.url && G.rel, 'kept with the map as a library file', G);
    const gm = await t.until(async () => { const g = await t.g('Play.view().stats.ground'); return g && g.shown && g; }, 8000, 'the Ground on the GM screen');
    const tv = await t.until(async () => { const d = (await t.tvDebug()).fx; return d && d.ground && d.ground.shown && D().bg && d.ground; }, 60000, 'the drawing on the grass on the TV');
    t.eq([tv.w, tv.h], [gm.w, gm.h], 'the same size on both screens', [gm, tv]);
    await t.sleep(2500); await t.shot(t.tv(), 'ground-draw-tv');
    // (9 Dec 2026, Glinn: "premade Grounds") a moving scene: Streets round the house, a city with its traffic
    t.handle('ground.set', { mapId: dm, scene: 'streets' }); await t.send(dm);
    await t.until(() => D().ground && D().ground.kind === 'scene' && D().ground.scene === 'streets', 5000, 'the Ground a scene: Streets');
    const gs = await t.until(async () => { const x = await t.g('Play.view().stats.living'); return x && x.ground && x.ground.streets && x.ground.streets.crossings >= 1 && x.ground; }, 40000, 'the city round the house on the GM screen');
    const ts = await t.until(async () => { const d = (await t.tvDebug()).living; return d && d.ground && d.ground.streets && d.ground.streets.crossings >= 1 && d.ground; }, 40000, 'and on the TV');
    t.ok(gs.streets.lanes >= 4 && ts.streets.crossings === gs.streets.crossings, 'Streets: the same streets and crossings on both screens, with cars', [gs.streets, ts.streets]);
    t.eq(await t.g('Play.view().stats.ground && Play.view().stats.ground.kind'), 'scene', 'drawn by the engine, not as a picture');
    await t.sleep(2500); await t.shot(t.tv(), 'ground-scene-tv');
    // (10 Dec 2026, Glinn: people in the streets; "the floor is quite bright" on a night map) Time, Brightness, Night
    t.handle('ground.update', { mapId: dm, time: 'night', nite: 'town', bright: 0.6 }); await t.send(dm);
    const nt = await t.until(async () => { const d = (await t.tvDebug()).living; return d && d.ground && d.ground.night === 1 && d.ground.bright === 0.6 && d.ground; }, 8000, 'night in the streets on the TV, the map in daylight');
    t.ok(nt.neon === false && nt.bright === 0.6 && nt.time === 'night', 'a town at night (no neon), at 60 %', nt);
    await t.sleep(2000); await t.shot(t.tv(), 'ground-scene-night-tv');
    // (10 Dec 2026, Glinn: people walking in the streets, as the Crowd effect's) People: Crowd's walkers on the pavements
    const sw = async () => { const d = (await t.tvDebug()).living; return d && d.ground && d.ground.streets; };
    const pw = await t.until(async () => { const x = await sw(); return x && x.people > 20 && x.peoplePics && x; }, 20000, 'people on the pavements on the TV');
    t.ok(pw.people >= pw.peopleWant * 0.8, 'as many as People asks for (40 % by itself), drawn as the Crowd walkers', pw);
    t.handle('ground.update', { mapId: dm, people: 0 }); await t.send(dm);
    await t.until(async () => { const x = await sw(); return x && !x.people; }, 15000, 'People 0: they fade away');
    t.handle('ground.set', { mapId: dm, path: null }); await t.send(dm);
    await t.until(() => !D().ground, 5000, 'None takes the Ground away');
    await t.until(async () => !(await t.g('Play.view().stats.ground')), 5000, 'and it is gone from the screen');
    await t.until(async () => { const x = await t.g('Play.view().stats.living'); return !(x && x.ground); }, 5000, 'the scene too');
    t.handle('edit.open', { id: own }); await t.send(own);
  }, { ms: 240000 });
};
