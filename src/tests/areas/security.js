// Security pieces (8 Dec 2026, Cyberpunk RED): cameras, turrets, the laser grid, traps and cover with HP (security.js,
// security-data.js). Marks of kind 'sec' drawn at map scale: the GM sees hidden ones faint, the TV only revealed ones
// and has nothing to click. Picked with Select, their sheet is a token's.
'use strict';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = (area) => {
  area.title('Security pieces');
  let own = null; let rules0 = null;
  area.before(async (K) => { rules0 = K.settings.rules || null; await K.openDemo(); own = await K.newMap('Security test', { tv: true }); K.handle('fog.enabled', { mapId: own, enabled: false }); await K.settle(); });
  const red = (t, on) => t.g(`window.ts.settings({ rules: ${JSON.stringify(on ? 'cpred' : rules0 || 'dnd2014')} })`).then(() => sleep(400));
  const clear = async (t) => { for (const m of t.L().marks.filter((x) => x.kind === 'sec')) await t.cmd('mark.remove', { mapId: own, id: m.id }); };
  const gmSec = (t) => t.g(`(() => { const v = Play.view(); v.drawFrame(); return v.stats.sec || null; })()`);
  const tvSec = (t) => t.t(`(() => { const s = window.__table.debug().fx; return s ? s.sec || 0 : null; })()`);

  area.quick('placed hidden (cover seen at once), the GM sees all of them, the TV only what is revealed and has nothing to click; a turret\'s shot shows on the TV', async (t) => {
    await red(t, true);
    try {
      await clear(t);
      const k = t.L().grid && t.L().grid.size ? t.L().grid.size : 1;
      const add = async (sec, x, y) => (await t.cmd('mark.add', { mapId: own, kind: 'sec', sec, x: x * k, y: y * k })).selected;
      const cam = await add('camera', 6, 3); const las = await add('laser', 9, 6); const bar = await add('barrier', 6, 8); const tur = await add('turret', 12, 3);
      const of = (id) => t.L().marks.find((m) => m.id === id);
      t.eq([of(cam).hidden, of(cam).a, of(cam).st], [true, 90, 'on'], 'a camera: hidden, looking down, on');
      t.eq([of(las).a, of(las).len, of(las).hp], [0, 2, 20], 'a laser grid: across, 2 squares, 20 HP');
      t.eq([of(bar).hidden, of(bar).mat, of(bar).thick, of(bar).hp, of(bar).hpMax], [false, 'concrete', true, 25, 25], 'a concrete barrier: seen, 25 HP');
      const g = await t.until(async () => { const s = await gmSec(t); return s && s.n === 4 && s; }, 5000, 'the GM draws all four');
      t.ok(g.cones >= 2 && g.beams >= 1, 'cones and the laser on the GM', g);
      const v0 = await t.until(async () => { const s = await tvSec(t); return s && s.n === 1 && s; }, 5000, 'the TV draws only the barrier');
      t.eq([v0.cones, v0.beams], [0, 0], 'no cone or beam of a hidden piece on the TV', v0);
      t.ok(await t.t(`!document.querySelector('.sv-mark.kind-sec')`), 'nothing to click on the TV');
      await t.cmd('mark.update', { mapId: own, id: cam, hidden: false });
      await t.cmd('mark.update', { mapId: own, id: tur, hidden: false, fire: true });
      const v1 = await t.until(async () => { const s = await tvSec(t); return s && s.n === 3 && s.shots >= 1 && s; }, 1500, 'the camera, the turret and its shot on the TV');
      t.ok(v1.cones >= 2, 'their cones on the TV', v1);
      await t.cmd('mark.update', { mapId: own, id: bar, mat: 'steel' });
      t.eq([of(bar).hp, of(bar).hpMax], [50, 50], 'steel, thick: 50 HP');
      const wreck = await add('w-flip', 14, 8); const ex = await add('exec', 16, 8);
      t.eq([of(wreck).hidden, of(wreck).mat, of(wreck).hp, of(ex).hp], [false, 'steel', 25, 50], 'vehicles are cover: a wreck thin steel 25 HP, the armoured sedan 50');
      const D = require('../../renderer/security-data'); const fs = require('fs'); const path = require('path');
      const miss = D.pieces.filter((d) => !fs.existsSync(path.join(__dirname, '..', '..', 'renderer', 'security', `${d.file}.webp`))).map((d) => d.id);
      t.eq(miss, [], 'every piece and vehicle has its picture');
      await t.cmd('mark.update', { mapId: own, id: bar, hp: 20 });
      await sleep(400); await t.shot(t.gm(), 'security-gm'); await t.shot(t.tv(), 'security-tv');
    } finally { await clear(t); await red(t, false); }
  });

  area.quick('Select picks a piece: its sheet like a token\'s (state, HP, More); a drag moves it; Delete takes it away', async (t) => {
    await red(t, true);
    try {
      await clear(t);
      const k = t.L().grid && t.L().grid.size ? t.L().grid.size : 1;
      const id = (await t.cmd('mark.add', { mapId: own, kind: 'sec', sec: 'turret', x: 8 * k, y: 5 * k })).selected;
      t.gm().webContents.focus(); await t.key('V');
      const sel = `.sv-mark.kind-sec[data-id="${id}"]`;
      await t.until(() => t.rect(sel), 4000, 'its box');
      await t.clickSel(sel);
      await t.until(() => t.g(`!!document.querySelector('#token-sheet.on .ts-bars')`), 3000, 'its sheet');
      t.ok((await t.text('#token-sheet')).includes('Turret'), 'the sheet names it');
      t.eq(await t.g(`(document.querySelector('#token-sheet .ts-read') || {}).textContent`), '×1', 'its size between Smaller and Bigger (YJ29)');
      t.ok(await t.g(`!!document.querySelector('${sel}.on')`), 'picked: the dashed outline on the map (audit YJ15)');
      await t.clickSel('#token-sheet .ts-fire'); // (audit YJ16: Fire on a hidden turret shows it)
      await t.until(() => t.L().marks.find((m) => m.id === id).hidden === false, 2000, 'Fire revealed the hidden turret');
      await t.cmd('mark.update', { mapId: own, id, hp: 0 }); // (audit YJ17)
      t.eq(t.L().marks.find((m) => m.id === id).st, 'broken', 'shot to 0 HP: Broken by itself');
      await t.until(() => t.g(`!!document.querySelector('#token-sheet .ts-fire[aria-disabled="true"]')`), 2000, 'Broken: Fire greyed');
      await t.cmd('mark.update', { mapId: own, id, hp: 20 });
      await t.until(() => t.g(`(document.querySelector('#token-sheet') || {}).textContent.includes('20')`), 2000, 'the sheet again'); await t.settle();
      // (YD5) its hit points are typed in the bar, as a token's: no centred box
      await t.clickSel('#token-sheet .ts-hp .ts-hpbtn');
      await t.until(() => t.g(`!!document.querySelector('#token-sheet .ts-hp input.ts-in')`), 2000, 'a field in the HP bar');
      t.ok(!(await t.g(`!!document.querySelector('.modal-back')`)), 'no box over the map');
      await t.g(`(() => { const i = document.querySelector('#token-sheet .ts-hp input.ts-in'); i.value = '-7'; })()`);
      await t.key('Enter');
      await t.until(() => t.L().marks.find((m) => m.id === id).hp === 13, 2000, '-7, Enter: 13 HP');
      await t.cmd('mark.update', { mapId: own, id, hp: 20 });
      await t.until(() => t.g(`(document.querySelector('#token-sheet .ts-hp') || {}).textContent.includes('20')`), 2000, 'the sheet again'); await t.settle();
      await t.clickText('#token-sheet .ts-chip', 'Hacked');
      await t.until(() => t.L().marks.find((m) => m.id === id).st === 'hacked', 2000, 'hacked');
      const r = await t.rect(sel);
      await t.drag({ x: r.cx, y: r.cy }, { x: r.cx + 120, y: r.cy });
      await t.settle();
      const m = t.L().marks.find((x) => x.id === id);
      t.ok(m.x > 8 * k + 0.3 * k, 'dragged to the right', { x: m.x, k });
      t.gm().webContents.focus(); await t.key('Delete'); await t.settle();
      t.ok(!t.L().marks.some((x) => x.id === id), 'Delete took it away');
      t.eq(t.store.history(own).ul.slice(-1)[0], 'Turret removed', 'Delete names the piece (YJ29)');
    } finally { await clear(t); await red(t, false); }
  });

  // (8 Dec 2026, Glinn: everything for a map in one place with the areas, below Tokens)
  // (audit YJ6) a piece goes on the hotbar like an area: its key puts it in hand, a click on the map places it
  area.quick('A Tactical piece on the hotbar: its tile offers it with its icon; its key puts it in hand and a click on the map places a turret', async (t) => {
    await red(t, true);
    const hot0 = JSON.parse(JSON.stringify(t.store.cur.meta.hotbar || []));
    try {
      await clear(t);
      t.gm().webContents.focus();
      await t.g(`Play.closePop(); Play.setTool('select'); Play.ui.tac = null; Play.ui.tacPiece = null`);
      await t.cmd('hotbar.set', { slots: [{ kind: 'tac', ref: 'sec:turret', label: 'Turret', icon: 'crosshair' }] }); await t.sleep(200);
      t.eq((t.store.cur.meta.hotbar || [])[0] && t.store.cur.meta.hotbar[0].kind, 'tac', 'the slot keeps the piece');
      await t.key('1'); await t.sleep(250);
      t.eq(await t.g(`[Play.ui.tool, Play.ui.tac, Play.ui.tacPiece]`), ['spell', 'devices', 'sec:turret'], 'the key puts the turret in hand');
      t.ok(await t.g(`document.querySelector('.hb-slot').classList.contains('live')`), 'its slot is lit while it is in hand');
      const k = t.L().grid.size; const at = await t.scr(16 * k, 8 * k);
      await t.click(at.x, at.y); await t.sleep(300);
      t.ok(t.L().marks.some((m) => m.kind === 'sec' && m.sec === 'turret'), 'a click on the map: a turret');
    } finally { await t.cmd('hotbar.set', { slots: hot0 }); await clear(t); await t.g(`Play.setTool('select')`); await red(t, false); }
  });

  area.quick('Tactical (Cyberpunk RED): below Tokens; chips Areas, Devices, Traps, Cover, Vehicles, Drones, NET; a tile and a click on the map places it; the search finds across them', async (t) => {
    await red(t, true);
    try {
      await clear(t);
      for (const m of t.L().marks.filter((x) => x.kind === 'jack')) await t.cmd('mark.remove', { mapId: own, id: m.id });
      t.gm().webContents.focus();
      await t.g(`Play.closePop(); Play.setTool('select'); Play.ui.tac = null; Play.ui.tacPiece = null; Play.ui.spellQuery = ''`);
      const rail = await t.g(`[...document.querySelectorAll('#rail .rail-btn')].map((b) => b.dataset.id)`);
      t.eq(rail[rail.indexOf('token') + 1], 'spell', 'right below Tokens', rail);
      t.eq(await t.text('#rail [data-id="spell"] .rail-label'), 'Tactical', 'named Tactical');
      await t.key('A'); await t.sleep(250);
      const chips = await t.g(`[...document.querySelectorAll('#pop .tac-chips .chip')].map((b) => b.textContent.trim())`);
      t.eq(chips, ['Areas', 'Devices', 'Traps', 'Cover', 'Vehicles', 'Drones', 'NET'], 'its chips');
      t.ok(await t.g(`!!document.querySelector('#pop .spell-list') && document.querySelector('#pop .tac-chips .chip.on').textContent.trim() === 'Areas'`), 'Areas first: the areas as before');
      // the Areas search finds the pieces too
      await t.g(`(() => { const i = document.querySelector('#pop .spell-search'); i.value = 'camera'; i.dispatchEvent(new Event('input')); })()`); await t.sleep(150);
      t.ok((await t.g(`[...document.querySelectorAll('#pop .tac-row')].map((r) => r.textContent)`)).some((x) => x.includes('Camera')), 'the Areas search finds the camera');
      await t.g(`(() => { const i = document.querySelector('#pop .spell-search'); i.value = ''; i.dispatchEvent(new Event('input')); })()`);
      await t.clickText('#pop .tac-chips .chip', 'Devices'); await t.sleep(250);
      const tiles = await t.g(`[...document.querySelectorAll('#pop .tac-tiles .tile')].map((b) => b.getAttribute('aria-label'))`);
      t.eq(tiles, ['Camera', 'Dome camera', 'Motion sensor', 'Turret', 'Sentry gun', 'Laser grid'], 'Devices: their tiles', tiles);
      t.ok(await t.g(`[...document.querySelectorAll('#pop .tac-tiles img')].every((i) => i.complete && i.naturalWidth > 0)`), 'with their pictures');
      await t.clickText('#pop .tac-tiles .tile', 'Turret'); await t.sleep(100);
      await t.shot(t.gm(), 'tactical-devices');
      const vp = await t.rect('#viewport');
      const n0 = t.L().marks.filter((m) => m.kind === 'sec').length;
      await t.click(vp.cx - 80, vp.cy); await t.settle();
      await t.click(vp.cx + 80, vp.cy); await t.settle();
      const secs = t.L().marks.filter((m) => m.kind === 'sec');
      t.eq([secs.length - n0, secs.slice(-2).map((m) => m.sec)], [2, ['turret', 'turret']], 'two clicks on the map: two turrets');
      t.ok(!t.L().spells.length, 'and no area');
      // (audit YJ24) on a square's middle; (YJ29) the undo arrow names the step
      const onSq = await t.g(`(() => { const g = Play.state().map.grid; return ${JSON.stringify(secs.slice(-2).map((m) => [m.x, m.y]))}.map(([x, y]) => { const q = Geom.snap(g, x, y, 1); return Math.hypot(q.x - x, q.y - y) < 0.01; }); })()`);
      t.eq(onSq, [true, true], 'both turrets sit on squares (YJ24)');
      t.eq(t.store.history(own).ul.slice(-1)[0], 'Turret added', 'the undo arrow says Turret added (YJ29)');
      // (audit YJ25) a right-click on a piece with Tactical in hand: its sheet
      const tr = await t.rect(`.sv-mark.kind-sec[data-id="${secs[secs.length - 1].id}"]`);
      await t.click(tr.cx, tr.cy, 'right');
      await t.until(() => t.g(`!!document.querySelector('#token-sheet.on .ts-bars') && document.querySelector('#token-sheet').textContent.includes('Turret')`), 3000, 'its sheet under Tactical (YJ25)');
      t.eq(await t.g(`Play.ui.tool`), 'spell', 'Tactical stays in hand');
      await t.key('Escape'); await t.key('Escape'); await t.sleep(150);
      // (audit YJ28) Devices, Clear: the turrets go in one step, one Undo brings them back
      await t.g(`Play.ui.tac = 'devices'; if (Play.ui.tool !== 'spell') Play.setTool('spell'); Play.openPop('spell')`); await t.sleep(250);
      const nAll = t.L().marks.filter((m) => m.kind === 'sec').length;
      await t.clickSel('#pop .tac-pop .sp-clear'); await t.settle();
      t.eq(t.L().marks.filter((m) => m.kind === 'sec').length, nAll - 2, 'Clear took the two turrets (YJ28)');
      await t.cmd('history.undo', { mapId: own }); await t.settle();
      t.eq(t.L().marks.filter((m) => m.kind === 'sec').length, nAll, 'one Undo brings both back');
      // search across the chips: a van is a vehicle
      await t.g(`(() => { const i = document.querySelector('#pop .spell-search'); i.value = 'van'; i.dispatchEvent(new Event('input')); })()`); await t.sleep(150);
      t.ok((await t.g(`[...document.querySelectorAll('#pop .tac-tiles .tile')].map((b) => b.getAttribute('aria-label'))`)).includes('Delivery van'), 'Find: van gives the Delivery van');
      await t.clickText('#pop .tac-tiles .tile', 'Delivery van'); await t.sleep(150);
      t.eq(await t.g(`[Play.ui.tac, Play.ui.tacPiece]`), ['vehicles', 'sec:van'], 'picking it lights Vehicles');
      await t.clickText('#pop .tac-chips .chip', 'NET'); await t.sleep(250);
      await t.click(vp.cx, vp.cy + 90); await t.settle();
      t.ok(t.L().marks.some((m) => m.kind === 'jack'), 'NET: a jack-in point where you click');
      await t.g(`Play.closePop(); Play.setTool('select'); Play.ui.tac = null`);
      for (const m of t.L().marks.filter((x) => x.kind === 'jack')) await t.cmd('mark.remove', { mapId: own, id: m.id });
    } finally { await clear(t); await red(t, false); }
  });

  // (8 Dec 2026, Glinn's second test: "Sometime i cannot place tactical assets without reoppening the menu", "I cant
  // turn the preview with ctrl scroll", "Sizes need to be automaticly scaled to grid", "they get a blinking light")
  area.quick('Tactical places one after another (drones too, and on a placed piece); Ctrl + wheel turns the piece in hand, its preview and a placed one; the game\'s square sizes the pieces, a map\'s old One square is not read; small ones blink', async (t) => {
    await red(t, true);
    const wheel = async (x, y, deltaY, modifiers = []) => { t.gm().webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(x), y: Math.round(y), deltaX: 0, deltaY, modifiers, canScroll: true }); await t.sleep(200); };
    const ghost = () => t.g(`(() => { const c = document.querySelector('.tac-ghost'); if (!c || c.hidden) return 0; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 16) if (d[i] > 20) n++; return n; })()`);
    const long = (sec) => t.g(`(() => { const st = Play.state(); const m = { kind: 'sec', sec: ${JSON.stringify(sec)}, x: 0, y: 0 }; const k = Play.view().cellK(); const b = Security.box(m, k, Geom.metresPerCell(st.map.grid)); return Math.round((Math.max(b.w, b.h) / k) * 1000) / 1000; })()`);
    const toks0 = t.L().layers.filter((l) => l.role === 'token').map((l) => l.id);
    try {
      await clear(t);
      // the game's square, 2 m; a hatchback 4 m long, drawn 1.3 times (8 Dec 2026, Glinn: cars from 2 squares to 3),
      // is 2.6 squares; a mine never below a third
      t.eq([await long('hatch'), await long('patrol'), await long('van'), await long('mine')], [2.6, 3.185, 3.77, 0.333], 'at 2 m a square: a hatchback 2.6 squares, a patrol car about 3, a van 3.8, a mine a third');
      t.gm().webContents.focus();
      await t.g(`Play.closePop(); Play.ui.gridShape = 'fit'; Play.setTool('grid'); Play.openPop('grid')`); await t.sleep(300);
      // (review 14 Dec 2026, point 12, Glinn: "we don't need to have this setting. I think it's just confusing") no One
      // square in the Grid panel; a map that set one (grid.real, 1.5 m) counts the game's 2 m, the pieces as on any map
      t.ok(await t.g(`!!document.querySelector('#pop .grid-pop') && !document.querySelector('#pop [aria-label="One square"]')`), 'Grid: no One square row');
      t.eq(await t.g(`[Geom.metresPerCell({ real: 1.5 }), Geom.metresPerCell(null)]`), [2, 2], 'a map that set 1.5 m counts the game\'s 2 m');
      await t.cmd('grid.update', { mapId: own, real: 1.5 }); await t.settle();
      t.ok(!('real' in t.L().grid), 'the grid takes no One square any more', t.L().grid);
      t.eq([await long('hatch'), await long('mine')], [2.6, 0.333], 'the pieces as on a map that never set it');
      // drones: a token each, Tactical stays in hand
      await t.g(`Play.closePop(); Play.setTool('select'); Play.ui.tac = null; Play.ui.tacPiece = null; Play.ui.tacTurn = 0`);
      await t.key('A'); await t.sleep(250);
      const vp = await t.rect('#viewport');
      await t.clickText('#pop .tac-chips .chip', 'Drones'); await t.sleep(250);
      await t.click(vp.cx - 160, vp.cy - 90); await t.settle();
      await t.click(vp.cx - 60, vp.cy - 90); await t.settle();
      const drones = t.L().layers.filter((l) => l.role === 'token' && !toks0.includes(l.id));
      t.eq([drones.length, await t.tool()], [2, 'spell'], 'two drones, two clicks; Tactical still in hand');
      // a turret on a turret: placed too
      await t.clickText('#pop .tac-chips .chip', 'Devices'); await t.sleep(250);
      await t.clickText('#pop .tac-tiles .tile', 'Turret'); await t.sleep(100);
      await t.click(vp.cx + 80, vp.cy + 60); await t.settle();
      await t.click(vp.cx + 80, vp.cy + 60); await t.settle();
      t.eq(t.L().marks.filter((m) => m.kind === 'sec' && m.sec === 'turret').length, 2, 'a click on a placed turret places another');
      // the preview: drawn where the pointer is, not over a token
      await t.clickText('#pop .tac-tiles .tile', 'Camera'); await t.sleep(100);
      await t.mouse('mouseMove', vp.cx + 160, vp.cy - 40); await t.sleep(250);
      const g0 = await ghost(); t.ok(g0 > 20, 'the camera and its cone under the pointer', g0);
      const dr = await t.rect(`.sv-token[data-id="${drones[0].id}"]`);
      await t.mouse('mouseMove', dr.cx, dr.cy); await t.sleep(250);
      t.eq(await ghost(), 0, 'no preview over a token');
      // Ctrl + wheel: the piece in hand turns (15° a notch, 5° with Shift), its preview with it, the next one placed so
      await t.mouse('mouseMove', vp.cx + 160, vp.cy - 40); await t.sleep(200);
      const before = await t.g(`document.querySelector('.tac-ghost').toDataURL()`);
      await wheel(vp.cx + 160, vp.cy - 40, -120, ['control']); await wheel(vp.cx + 160, vp.cy - 40, -120, ['control']);
      const turn = await t.g(`Play.ui.tacTurn`);
      t.ok(Math.abs(turn) === 30, 'two notches: 30°', turn);
      t.ok((await t.g(`document.querySelector('.tac-ghost').toDataURL()`)) !== before, 'the preview turned');
      await wheel(vp.cx + 160, vp.cy - 40, -120, ['control', 'shift']);
      t.eq(Math.abs(await t.g(`Play.ui.tacTurn`)), 35, 'Shift: 5° more');
      await t.shot(t.gm(), 'tactical-turned');
      await t.click(vp.cx + 160, vp.cy - 40); await t.settle();
      const cam = t.L().marks.filter((m) => m.kind === 'sec' && m.sec === 'camera').pop();
      t.eq(cam && cam.a, (((90 + (await t.g(`Play.ui.tacTurn`))) % 360) + 360) % 360, 'placed facing the way it was turned');
      t.eq(await t.g(`Play.ui.tacTurn`), turn > 0 ? 35 : -35, 'and the next one keeps it');
      // picking an area leaves the pieces
      t.eq(await t.g(`Play.ui.tac`), 'devices', 'Devices in hand');
      await t.g(`Play.pickSpell({ name: 'Sphere', shape: 'sphere', size: 10, skin: 'arcane', mode: 'stay' })`);
      t.eq(await t.g(`Play.ui.tac`), 'areas', 'an area picked: the chip is Areas again');
      // Select: Ctrl + wheel over a placed turret turns it
      await t.g(`Play.closePop(); Play.setTool('select')`); await t.sleep(200);
      const tur = t.L().marks.filter((m) => m.kind === 'sec' && m.sec === 'turret').pop();
      const tr = await t.until(() => t.rect(`.sv-mark.kind-sec[data-id="${tur.id}"]`), 3000, 'the turret\'s box');
      await t.mouse('mouseMove', tr.cx, tr.cy); await t.sleep(150);
      await wheel(tr.cx, tr.cy, -120, ['control']); await t.settle(); await t.sleep(300);
      const a1 = t.L().marks.find((m) => m.id === tur.id).a;
      t.ok(a1 === 75 || a1 === 105, 'Select: Ctrl + wheel turned the placed turret 15°', a1);
      // (8 Dec 2026, Glinn: "The Tactical assets have no shadow") a soft shadow from its outline, toward the bottom right
      const sh = await t.g(`(async () => {
        const c = document.createElement('canvas'); c.width = 300; c.height = 300; const g = c.getContext('2d');
        await new Promise((r) => { if (Security.pic('veh-hatch', r)) r(); setTimeout(r, 3000); });
        g.fillStyle = 'rgb(200,200,200)'; g.fillRect(0, 0, 300, 300);
        Security.drawBodies(g, [{ id: 'sh', kind: 'sec', sec: 'hatch', x: 150, y: 150, a: 0, sz: 1 }], { k: 50, gm: true, mps: 2 });
        const b = Security.box({ sec: 'hatch', a: 0 }, 50, 2); const half = Math.min(b.w, b.h) / 2; // (turned across: its short side up and down)
        const row = (y) => { let lo = 255; let hi = 0; for (let x = 120; x <= 180; x += 4) { const v = g.getImageData(x, Math.round(y), 1, 1).data[0]; lo = Math.min(lo, v); hi = Math.max(hi, v); } return { lo, hi }; };
        return { br: row(150 + half + 2).lo, tl: row(150 - half - 3).lo, half };
      })()`);
      t.ok(sh.br < 185 && sh.tl > 195, 'a piece casts a soft shadow to the bottom right, none to the top left', sh);
      // the lamps flash: off most of the time, on for a moment, at a steady rate, each at its own moment
      const bl = await t.g(`(() => { const m = Play.state().map.marks.filter((x) => x.kind === 'sec' && x.sec === 'turret'); const d = Security.D.of('turret'); const on = []; for (let i = 0; i < 160; i++) on.push(Security.blink(m[0], d, 100 + i * 0.01)); const f = on.filter(Boolean).length / on.length; const w = Security.nextBlink(m, 100, true); const other = []; for (let i = 0; i < 160; i++) other.push(Security.blink(m[1], d, 100 + i * 0.01)); return { f: Math.round(f * 100) / 100, w, same: on.join() === other.join() }; })()`);
      t.ok(bl.f > 0.08 && bl.f < 0.2 && bl.w > 0 && bl.w <= 1.6 && !bl.same, 'a lamp is on an eighth of the time; each piece at its own moment', bl);
    } finally {
      for (const l of t.L().layers.filter((x) => x.role === 'token' && !toks0.includes(x.id))) await t.cmd('layer.remove', { mapId: own, id: l.id }).catch(() => {});
      await t.g(`Play.closePop(); Play.setTool('select'); Play.ui.tac = null; Play.ui.tacTurn = 0`);
      await clear(t); await red(t, false);
    }
  });
};
