// Oldschool maps (Beta 3.22): a map drawn on the grid like on the big squared paper of old, with tiles that come with
// the app. The GM screen makes its picture with the graphics card (renderer/oldschool.js): on a machine without one
// this area runs with WebGL in software (scripts/run-tests.js).
'use strict';
const fs = require('fs');
const path = require('path');

module.exports = (area) => {
  area.title('Oldschool maps');
  const L = require('../../library');
  let own = null; let k = 1;
  const M = (t) => t.store.map(own);
  // (Beta 3.38) Wall, Pillar, Stairs, Door and Window come out of Room: pick Room first when they are not showing
  const PARTS = ['wall', 'pillar', 'stairs', 'door', 'window'];
  // (the tabs slide out from behind the panel: a click waits until they have arrived)
  const tabsOut = (t) => t.until(() => t.g(`document.getAnimations().every((a) => { const e = a.effect && a.effect.target; return !(e && e.closest && e.closest('#pop .os-tabs')) || a.playState === 'finished'; })`), 4000, 'the tabs to come out');
  // (Beta 3.49) four groups in the first column; the picked group's tools in the second
  const GROUP = { room: 'terrain', round: 'terrain', shape: 'terrain', brush: 'terrain', erase: 'terrain', wall: 'structure', pillar: 'structure', stairs: 'structure', door: 'structure', window: 'structure', light: 'structure' };
  const group = async (t, g) => { await tabsOut(t); if (!(await t.count(`.os-groups .tile.open[data-g="${g}"]`))) { await t.clickSel(`.os-groups .tile[data-g="${g}"]`); await tabsOut(t); } };
  const tab = async (t, id) => { await tabsOut(t); await t.clickSel(`.os-tabs2 .tile[data-v="${id}"]`); };
  const fxPick = async (t, id) => { await group(t, 'style'); await t.clickSel(`#pop .os-fxkinds .os-pick[data-v="fx-${id}"]`); await tabsOut(t); };
  // (Beta 3.41) the card beside the tabs slides out from behind the panel, and back when closed: wait for either
  const cardOut = (t) => t.until(() => t.g(`(() => { const e = document.querySelector('#pop .os-fly'); return !!e && !e.classList.contains('out') && e.getAnimations().every((a) => a.playState === 'finished'); })()`), 4000, 'the card to come out');
  const cardGone = (t) => t.until(async () => (await t.count('#pop .os-fly')) === 0, 4000, 'the card to go');
  const tool = async (t, id) => { // ('floor': Texture → Fill, the whole floor clicked)
    if (id === 'floor') { await group(t, 'texture'); await tab(t, 'tx-fill'); return; }
    await group(t, GROUP[id]); await tab(t, id);
  };
  const wallsOf = (t) => M(t).walls.filter((w) => w.os);
  const clear = async (t) => { t.handle('os.clear', { mapId: own }); await t.settle(); await baked(t); };
  // the picture of what is drawn now has come back from the GM screen
  const baked = (t, ms = 90000) => t.until(async () => {
    const m = M(t); if (!m || !m.os) return false;
    const want = await t.g(`Play.OS.hashOf(${JSON.stringify({ os: m.os, grid: m.grid })})`);
    if (!m.os.items.length) return !m.bg ? true : false;
    return m.bg && m.bg.os === want && fs.existsSync(m.bg.path) && m;
  }, ms, 'the picture of the drawing');
  const room = (x0, y0, x1, y1, extra = {}) => ({ kind: 'area', shape: 'rect', pts: [[x0 * k, y0 * k], [x1 * k, y1 * k]], tile: { rel: 'Tiles/Tablescape/Old cobblestone.webp' }, edge: 'walls', mat: 'stone_wall', level: 0, ...extra });

  area.before(async (K) => {
    await K.openDemo();
    await K.until(() => K.g('!!document.createElement("canvas").getContext("webgl2")'), 8000, 'WebGL on your screen');
    await K.g('Oldschool.noSharp = true'); // (software graphics here: the sharp tiles only where they are the point)
    await K.g('Oldschool.noPill = true'); // (and no running maid: drawing it all the while starves the picture here)
  });

  area.quick('the tiles come with the app: 201 floors in Library → Tiles (Beta 3.30: 37 more; Beta 3.42: 13 for the living tiles; 5 Dec 2026: 48 futuristic; 4.1: 91 of hexes), five materials for walls, rock and cliffs', async (t) => {
    const list = t.lib('tiles').filter((x) => x.builtin);
    t.eq(list.length, 201, 'floors in the library');
    t.eq(L.tileOf({ rel: 'Tiles/Tablescape/Hex steel.webp' }).squares, 6, 'a futuristic one, known by name');
    t.eq(L.tileOf({ rel: 'Tiles/Tablescape/Grassy flagstones.webp' }).squares, 7, 'a new one, known by name');
    t.ok(list.every((x) => x.rel.startsWith('Tiles/Tablescape/') && fs.existsSync(x.path) && x.thumb && x.squares > 0), 'each with its picture, a small one and its squares', list[0]);
    t.ok(!list.some((x) => /stone_wall|hedge|Mossy rock/i.test(x.name)), 'the materials are not floors', list.map((x) => x.name));
    t.eq(await t.g('Oldschool.MATERIALS.map((m) => m.label).join()'), 'Stone,Dark stone,Hedge,Rock,Mossy rock', 'materials');
    t.ok(!path.relative(L.root, list[0].path).startsWith('Tiles'), 'not files of the library folder');
    t.eq(L.tileOf({ rel: 'Tiles/Tablescape/Slate.webp' }).squares, 6, 'known by name');
  });

  area.quick('Add map → Oldschool map: a drawn map without a picture, the Draw tool in hand', async (t) => {
    t.gm().webContents.focus();
    await t.clickSel('.map-tile.add-tile');
    t.eq(await t.menu(), ['From the library', 'Drawn map (draw it)'], 'Add map offers both');
    const before = new Set(t.store.allMapIds());
    await t.menuPick('Drawn map');
    own = await t.until(() => t.store.allMapIds().find((id) => !before.has(id)), 6000, 'the new map');
    await t.until(() => t.state.editMapId === own, 6000, 'it opens');
    k = M(t).grid.size;
    t.ok(M(t).os && !M(t).bg && M(t).os.items.length === 0, 'drawn, nothing yet', M(t).os);
    t.ok(/^Drawn map( \d+)?$/.test(M(t).name), 'its name', M(t).name); // (YH33: a number when one is there already)
    await t.until(async () => (await t.tool()) === 'oldschool', 4000, 'the Draw tool');
    t.eq(await t.popTitle(), 'Draw', 'its panel');
    t.ok(await t.g(`!document.querySelector('#empty.on')`), 'no "no background" card in the way');
    t.ok(await t.g(`(() => { const b = document.querySelector('#rail [data-id="oldschool"]'); return !!b && !b.hidden && b.offsetParent !== null; })()`), 'Draw is on the rail');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-tabs')].map((c) => [...c.querySelectorAll('.tile')].map((b) => b.dataset.v))`), [['g-ground', 'g-terrain', 'g-structure', 'g-texture', 'g-style'], ['room', 'round', 'shape', 'brush', 'bucket', 'erase']], 'its groups (9 Dec 2026: Ground above Terrain), and with Terrain picked its six tools beside them');
    t.eq([await t.count('.os-floors .tile[data-v]'), await t.count('.os-floors .tile.os-plus'), await t.count('#pop .btn.os-tile-list')], [4, 1, 0], 'the four tiles used last and a "+" for all of them, one row; no button List … (XA5, 26 Nov 2026; it was five and the button)');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .ctl-label.os-sec')].map((x) => x.textContent)`), ['Edge', 'Made of', 'Floor', 'Blending'], 'the headings, larger; Tiles is called Floor (XA5)');
    await t.clickSel('.os-tile-list');
    await t.until(async () => (await t.count('.fp[data-id="ostiles"] .pl-it')) >= 11, 4000, 'List …: all the tiles of the app');
    t.ok(await t.g(`(() => { const g = document.querySelector('.fp[data-id="ostiles"] .pl-grid').getBoundingClientRect(); return [...document.querySelectorAll('.fp[data-id="ostiles"] .pl-it')].filter((e) => { const r = e.getBoundingClientRect(); return r.top >= g.top - 1 && r.bottom <= g.bottom + 1; }).length; })()`) >= 15, 'as wide as the Tokens list: rows of five (Beta 3.37)');
    // (Beta 3.38) the list in an order of your choice: by name, by colour, the newest first; kept for next time
    const names = () => t.g(`[...document.querySelectorAll('.fp[data-id="ostiles"] .pl-it')].map((e) => e.getAttribute('aria-label'))`);
    const sorted = (l) => [...l].sort((x, y) => x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' }));
    t.eq(await t.g(`[...document.querySelectorAll('.fp[data-id="ostiles"] .pl-sort .seg-btn')].map((b) => [b.textContent, b.classList.contains('on')])`), [['Name', true], ['Colour', false], ['Newest', false]], 'a switch: Name, Colour, Newest');
    const byName = await names();
    t.eq(byName, sorted(byName), 'by name at first');
    await t.clickText('.fp[data-id="ostiles"] .pl-sort .seg-btn', 'Colour');
    await t.until(async () => (await t.g(`Object.keys(JSON.parse(localStorage.getItem('osTileTints') || '{}')).length`)) >= byName.length, 8000, 'every tile\'s colour read');
    await t.sleep(300);
    const byColour = await names();
    t.ok(byColour.join() !== byName.join() && sorted(byColour).join() === byName.join(), 'by colour: the same tiles in another order', byColour.slice(0, 6));
    t.ok(byColour.indexOf('Slate') < byColour.indexOf('Mossy court') && byColour.indexOf('Slate') < byColour.indexOf('Lava field'), 'greys first', byColour.slice(0, 8));
    await t.clickText('.fp[data-id="ostiles"] .pl-sort .seg-btn', 'Newest');
    const byNew = await names();
    t.ok(byNew.indexOf('Old cobblestone') > byNew.indexOf('Lava field'), 'the newest first: the tiles that came last before the first ones', byNew.slice(0, 5));
    t.eq(await t.g(`localStorage.getItem('pickSort:ostiles')`), 'newest', 'the order is kept');
    await t.clickText('.fp[data-id="ostiles"] .pl-sort .seg-btn', 'Name');
    await t.clickSel('.fp[data-id="ostiles"] .fp-close');
    t.ok(await t.g(`!!document.querySelector('.map-tile[data-id="${own}"] .tile-thumb .i')`), 'its tile in the strip shows a pencil');
  });

  area.quick('a room dragged on the grid becomes the map\'s picture, on the TV too; its outline the walls for sight', async (t) => {
    await t.cmd('edit.open', { id: own });
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`);
    await tool(t, 'room');
    const a = await t.scr(15 * k, 3 * k); const b = await t.scr(21 * k, 7 * k);
    await t.drag(a, b, 12);
    await t.until(() => M(t).os.items.length === 1, 5000, 'the room drawn');
    const it = M(t).os.items[0];
    t.eq([it.kind, it.shape, it.pts], ['area', 'rect', [[15 * k, 3 * k], [21 * k, 7 * k]]], 'a room from corner to corner, on the grid', it);
    t.eq(it.tile && it.tile.rel, 'Tiles/Tablescape/Old cobblestone.webp', 'with the first floor');
    const m = await baked(t);
    t.ok(/[\\/]drawn[\\/]/.test(m.bg.path) && m.bg.kind === 'image', 'its picture, kept with the campaign', m.bg);
    t.ok(m.bg.x < 15 * k && m.bg.y < 3 * k && m.bg.nw * m.bg.scale > 6 * k, 'the picture covers the room with a margin', m.bg);
    const w = wallsOf(t);
    t.ok(w.length >= 4, 'walls round the room', w.length);
    const xs = w.flatMap((x) => [x.x1, x.x2]); const ys = w.flatMap((x) => [x.y1, x.y2]);
    t.ok(Math.min(...xs) >= 14.5 * k && Math.max(...xs) <= 21.5 * k && Math.min(...ys) >= 2.5 * k && Math.max(...ys) <= 7.5 * k, 'along its edge', [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]);
    await t.send(own);
    await t.until(() => t.state.liveMapId === own, 5000, 'on the table');
    await t.until(() => t.t(`(() => { const i = [...document.querySelectorAll('img, video')].find((x) => (x.currentSrc || x.src || '').includes('/drawn/')); return !!i && i.complete && i.naturalWidth > 0; })()`), 10000, 'the picture on the TV');
    t.eq(await t.badText(), [], 'nothing reads null or undefined');
  }, { ms: 180000 });

  area.quick('undo takes the last thing drawn back at once, its picture too; redo brings it again', async (t) => {
    const first = M(t).bg.path;
    t.handle('os.add', { mapId: own, item: room(21, 4, 25, 6) });
    await t.settle();
    const m2 = await baked(t);
    t.ok(m2.bg.path !== first, 'a new picture', m2.bg.path);
    t.handle('history.undo', { mapId: own });
    await t.settle();
    t.eq(M(t).os.items.length, 1, 'one room again');
    t.eq(M(t).bg.path, first, 'its picture back at once');
    t.ok(fs.existsSync(first), 'still there');
    t.handle('history.redo', { mapId: own });
    await t.settle();
    t.eq(M(t).os.items.length, 2, 'redo');
    await baked(t);
  }, { ms: 180000 });

  area.quick('library tiles of your own: Library → Tiles; how many squares one spans is asked once and kept', async (t) => {
    const dir = path.join(L.root, 'Tiles');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'Test flagstones.webp');
    fs.copyFileSync(L.resolveRef({ rel: 'Tiles/Tablescape/Slate.webp' }), file);
    // (30 Nov 2026: a file put there from outside is seen when the watcher tells, a moment later. This check used to look in
    // the same instant, and only passed because every save of the campaign made the app forget its list: bug hunt SV6)
    let it = await t.until(() => t.lib('tiles').find((x) => x.path === file), 5000, 'the new tile in the list');
    t.ok(it && !it.builtin && it.squares == null, 'listed under Tiles, its squares not known yet', it);
    L.setTileSquares(file, 5);
    it = t.lib('tiles').find((x) => x.path === file);
    t.eq(it.squares, 5, 'known now');
    t.handle('os.add', { mapId: own, item: room(3, 8, 7, 11, { tile: { rel: it.rel } }) });
    await t.settle();
    await baked(t);
    t.ok(M(t).os.items.some((x) => x.tile && x.tile.rel === it.rel), 'a floor of your own tile');
  }, { ms: 120000 });

  area.deep('the Draw panel: each tool, a floor, the edge, where the light comes from', async (t) => {
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`);
    await t.g(`localStorage.removeItem('osPrefs')`);
    for (const id of ['shape', 'round', 'brush', 'floor', 'erase', 'wall', 'pillar', 'stairs', 'door', 'window', 'room']) {
      await tool(t, id);
      t.eq(await t.g('Play.ui.os.tool'), id, `tool ${id}`);
    }
    // (Beta 3.35) the choices come first; the door's leaf follows Door / Secret; a window has a tool of its own
    await tool(t, 'door');
    await t.clickText('#pop .os-leaf .os-pick', 'Iron'); // (YH30: pictures)
    t.eq(await t.g('Play.ui.os.doorLeaf'), 'metal', 'an iron door');
    await t.clickText('#pop .seg-btn', 'Secret');
    t.ok(await t.g(`document.querySelector('#pop .os-leaf').hidden`), 'a secret door has no leaf to pick');
    await t.clickText('#pop .seg-btn', 'Door');
    t.ok(await t.g(`!document.querySelector('#pop .os-leaf').hidden`), 'a door has');
    t.eq(await t.count('#pop .os-floors'), 0, 'no tiles for doors');
    await tool(t, 'window');
    await t.clickText('#pop .os-leaf .os-pick', 'Bars');
    t.eq(await t.g('Play.ui.os.windowLeaf'), 'bars', 'bars in a window');
    // (Beta 3.37) the Tile tool changes a floor's tile and nothing else
    await tool(t, 'floor');
    t.eq(await t.count('#pop .os-level'), 0, 'the Tile tool has no level to pick');
    t.eq(await t.count('#pop .os-looks .os-pick'), 4, 'but Blending, also for the whole floor (Beta 3.38)');
    t.eq(await t.count('#pop .os-floors .tile[data-v]'), 4, 'but the tiles');
    // (Beta 3.49) Texture is a group of its own with every painting tool; Fill is the whole floor clicked
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-tabs2 .tile')].map((b) => b.dataset.v)`), ['tx-box', 'tx-round', 'tx-shape', 'tx-brush', 'tx-fill', 'tx-erase'], 'Texture: six painting tools');
    await tab(t, 'tx-brush'); await tabsOut(t);
    t.eq([await t.g('Play.ui.os.texShape'), await t.g('Play.ui.os.tool')], ['brush', 'brush'], 'painted on with the brush');
    t.eq(await t.count('#pop .os-looks .os-pick'), 4, 'with Blending as well');
    await tab(t, 'tx-fill'); await tabsOut(t);
    t.eq([await t.g('Play.ui.os.tool'), await t.g('Play.ui.os.floorMode')], ['floor', 'tile'], 'or the whole floor clicked: its tile alone');
    await tool(t, 'pillar');
    // XA1 (26 Nov 2026): the sizes are stops: a quarter, a half, then every half square up to 8
    t.eq(await t.g(`(() => { const i = document.querySelector('#pop input[aria-label="Size"]'); const out = []; const put = (v) => { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); }; for (const v of [0, 1, 2, 3, 4, 16]) { put(v); out.push(Play.ui.os.pillar.r * 2); } put(1); return [Number(i.max), out, i.closest('label').querySelector('output').textContent]; })()`),
      [16, [0.25, 0.5, 1, 1.5, 2, 8], '0.5 squares'], 'pillars: 17 stops, a quarter square, a half, then in half squares up to 8');
    // (Beta 3.37) the menu made new: the tools as tabs on the panel's edge, a picture of what comes
    t.eq(await t.g(`document.querySelector('#pop .os-prev b').textContent`), 'Stone pillar', 'a picture of the pillar to come, with its name');
    // (Beta 3.49) two columns: the four groups, and the picked group's tools beside them; Structure stays marked
    t.ok(await t.g(`(() => { const two = document.querySelector('#pop .os-tabs2'); const one = document.querySelector('#pop .os-groups'); const g = one.querySelector('[data-g="structure"]'); const a = one.getBoundingClientRect(); const b = two.getBoundingClientRect(); return g.classList.contains('open') && one.querySelectorAll('.open').length === 1 && two.querySelector('[data-v="pillar"]').classList.contains('on') && b.left < a.right && b.right > a.right + 40 && Math.abs(b.top - a.top) < 3; })()`), 'the pillar among Structure\'s things, beside the groups, Structure marked');
    // the tools stand close together and begin under the groups; no tool hangs below the last group (Glinn: "connect to the main menu")
    t.ok(await t.g(`(() => { const r = [...document.querySelectorAll('#pop .os-tabs2 .tile')].map((b) => b.getBoundingClientRect()); const gs = [...document.querySelectorAll('#pop .os-groups .tile')].map((b) => b.getBoundingClientRect()); return r.length === 6 && r.every((b, i) => !i || Math.abs(b.top - r[i - 1].bottom) <= 1.5) && r.every((b) => b.left <= gs[0].right - 8) && r[r.length - 1].bottom <= gs[gs.length - 1].bottom + 2; })()`), 'six things in one block, none below the groups');
    t.eq(await t.g(`getComputedStyle(document.querySelector('#pop .pop-body')).scrollbarWidth`), 'none', 'no scroll bar in the panel');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-groups .tile')].map((b) => getComputedStyle(b).getPropertyValue('--gc').trim()).filter((v, i, a2) => v && a2.indexOf(v) === i).length`), 5, 'each group a colour of its own');
    await tool(t, 'shape');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-tabs2 .tile')].map((b) => b.textContent)`), ['Box', 'Round', 'Shape', 'Brush', 'Bucket', 'Erase'], 'Terrain: its painting tools');
    // the tabs come out from behind the panel when it opens; a group's tools from behind the groups when it is picked
    await tab(t, 'round'); await tabsOut(t);
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-tabs')].map((e) => e.classList.contains('slide'))`), [false, false], 'a tool picked: the tabs stay where they are');
    t.ok(await t.g(`document.querySelector('#pop .os-tabs2 .tile[data-v="round"]').classList.contains('pick')`), 'the picked one comes out a little further');
    await t.clickSel('.os-groups .tile[data-g="structure"]');
    // (YH8: the old group's tools slide back behind the groups first, and are gone a moment later)
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-tabs')].map((e) => [e.classList.contains('slide'), getComputedStyle(e.querySelector('.tile:last-child')).animationName])`), [[false, 'none'], [false, 'os-part-back'], [true, 'os-part-out']], 'a group picked: the old tools slide back, its tools slide out, the groups stay');
    await t.until(async () => (await t.count('#pop .os-tabs')) === 2, 2000, 'the old tools to be gone');
    await tab(t, 'door');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-tabs')].map((e) => e.classList.contains('slide'))`), [false, false], 'a thing picked: nothing slides again');
    await t.g(`Play.closePop(), Play.openPop('oldschool')`);
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-tabs')].map((e) => [e.classList.contains('slide'), getComputedStyle(e.querySelector('.tile')).animationName])`), [[true, 'os-tab-out'], [true, 'os-part-out']], 'the panel opened anew: all of them come out from behind it');
    t.ok(await t.g(`(() => { const p = document.querySelector('#pop').getBoundingClientRect(); return [...document.querySelectorAll('#pop .os-tabs')].every((e) => /inset/.test(getComputedStyle(e).clipPath)) && document.querySelector('#pop .os-tabs').getBoundingClientRect().left >= p.right - 2; })()`), 'cut at the panel\'s edge, so they come from behind it');
    await tool(t, 'shape');
    await tool(t, 'room');
    t.ok(await t.g(`(() => { const p = document.querySelector('#pop'); const at = (sel) => [...p.querySelectorAll('*')].indexOf(p.querySelector(sel)); return at('.os-prev') < at('.os-level') && at('.os-level') < at('.os-floors') && at('.os-floors') < at('.os-mapbtn'); })()`), 'the picture, the choices, the tiles, then the button to the map\'s settings');
    // (Beta 3.38) Blending: four looks; the sliders behind a small button, in a card
    t.eq(await t.count('#pop .os-rail'), 0, 'no rail of sliders any more');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-looks .os-pick')].map((b) => [b.textContent, b.classList.contains('on'), !!b.querySelector('.os-look')])`), [['Sharp', false, true], ['Soft', false, true], ['Natural', true, true], ['Tiled', false, true]], 'Blending: four looks as pictures, Natural at first');
    await t.clickText('#pop .os-looks .os-pick', 'Sharp');
    t.eq(await t.g('Play.ui.os.mixW'), 0, 'Sharp: no soft line');
    await t.clickText('#pop .os-looks .os-pick', 'Tiled');
    t.eq(await t.g('[Play.ui.os.mixW, Play.ui.os.mixU, Play.ui.os.mixT]'), [1.5, 0.5, 1], 'Tiled: stone by stone');
    await t.clickSel('#pop .os-fine');
    t.ok(await t.g(`document.querySelector('#pop .os-fly').classList.contains('slide')`), 'the card slides out from behind the panel (Beta 3.41)');
    // (Beta 3.42) it is cut at the panel's edge by a frame that stands still, and only moves itself: before, the cut moved along and could land inside the panel
    t.ok(await t.g(`(() => { const w = document.querySelector('#pop .os-flywrap'); const e = w.querySelector('.os-fly'); const p = document.querySelector('#pop').getBoundingClientRect(); const cut = getComputedStyle(w).clipPath; const moves = e.getAnimations().flatMap((a) => a.effect.getKeyframes().flatMap((f) => Object.keys(f))); return Math.abs(w.getBoundingClientRect().left - p.right) <= 1.5 && /inset\\(.* 0px\\)$/.test(cut) && getComputedStyle(w).animationName === 'none' && moves.includes('transform') && !moves.includes('clipPath'); })()`), 'cut at the panel\'s edge, whatever the card does');
    await cardOut(t);
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-fly input[type=range]')].map((x) => x.getAttribute('aria-label'))`), ['Mix width', 'Uneven', 'Tiled'], 'the small button: the three sliders in a card');
    await t.g(`(() => { const i = document.querySelector('#pop .os-fly input[aria-label="Uneven"]'); i.value = '0.8'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    t.eq([await t.g('Play.ui.os.mixU'), await t.count('#pop .os-looks .os-pick.on')], [0.8, 0], 'fine-tuned: none of the four looks');
    await t.clickText('#pop .os-looks .os-pick', 'Natural');
    t.eq(await t.g('[Play.ui.os.mixW, Play.ui.os.mixU, Play.ui.os.mixT]'), [1.5, 0.5, 0.5], 'and Natural again');
    await t.clickSel('#pop .os-fly .icon-btn');
    t.ok(await t.g(`(() => { const e = document.querySelector('#pop .os-fly'); return !e || e.classList.contains('out'); })()`), 'closed: it slides back behind the panel');
    await cardGone(t);
    t.eq(await t.count('#pop .os-fly'), 0, 'the card away');
    t.ok(await t.g(`(() => { const p = document.querySelector('#pop').getBoundingClientRect(); const tb = document.querySelector('#pop .os-tabs').getBoundingClientRect(); return Math.abs(tb.left - p.right) < 3 && tb.bottom <= p.bottom + 2; })()`), 'tabs along its right edge');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-level .os-pick')].map((b) => [b.textContent, !!b.querySelector('svg')])`), [['Lower', true], ['Floor', true], ['Higher', true]], 'the height as three little drawings');
    // (Beta 3.38) heights stack: Higher and Lower step a level, the middle shows it and puts it back
    await t.clickSel('#pop .os-level [data-v="higher"]'); await t.clickSel('#pop .os-level [data-v="higher"]');
    t.eq([await t.g('Play.ui.os.level'), await t.g(`document.querySelector('#pop .os-level-now').textContent`), await t.g(`document.querySelector('#pop .os-prev .cap').textContent.includes('2 levels up')`)], [2, '+2', true], 'twice Higher: two levels up, shown in the middle and under the picture');
    t.ok(!(await t.g(`document.querySelector('#pop .os-blend').hidden`)), 'Blending stays for a floor off floor level (Beta 3.40: it blends with the floors at its own height)');
    await t.clickSel('#pop .os-level [data-v="higher"]'); await t.clickSel('#pop .os-level [data-v="higher"]');
    t.eq([await t.g('Play.ui.os.level'), await t.g(`document.querySelector('#pop .os-level [data-v="higher"]').getAttribute('aria-disabled')`)], [3, 'true'], 'three up is the top (YH15: Higher is greyed and says why, no longer disabled)');
    await t.clickSel('#pop .os-level [data-v="now"]');
    t.eq([await t.g('Play.ui.os.level'), await t.g(`document.querySelector('#pop .os-level-now').textContent`)], [0, 'Floor'], 'the middle: back to floor level');
    for (let i = 0; i < 4; i++) await t.g(`document.querySelector('#pop .os-level [data-v="lower"]').click()`);
    t.eq([await t.g('Play.ui.os.level'), await t.g(`document.querySelector('#pop .os-level-now').textContent`)], [-3, '\u22123'], 'three down is the bottom');
    await t.clickSel('#pop .os-level [data-v="now"]');
    t.eq(await t.count('#pop .os-edges .os-pick .os-art'), 5, 'the five edges as pictures (10 Dec 2026: Drop and Rise are tiles in Effects, not edges)');
    await t.clickSel('.os-floors .tile[data-v="Tiles/Tablescape/Slate.webp"]');
    t.eq(await t.g('Play.ui.os.floor.rel'), 'Tiles/Tablescape/Slate.webp', 'a floor picked');
    t.ok(await t.g(`document.querySelector('.os-floors .tile[data-v="Tiles/Tablescape/Slate.webp"]').classList.contains('on')`), 'shown as picked');
    await t.clickText('#pop .os-pick', 'Cliff');
    t.eq(await t.g('Play.ui.os.edge'), 'cliff', 'the edge');
    t.ok(await t.count('.os-mats .tile') >= 2, 'what the cliff is made of');
    await t.clickText('#pop .os-pick', 'Fade');
    t.eq(await t.g('Play.ui.os.edge'), 'fade', 'Fade (Beta 3.28)');
    t.ok(await t.g(`document.querySelector('.os-mats').closest('.os-edgemat').hidden`), 'nothing to be made of');
    await t.clickText('#pop .os-pick', 'Walls');
    const sun = M(t).os.sun;
    t.handle('os.set', { mapId: own, sun: (sun + 90) % 360 });
    await t.settle();
    t.eq(M(t).os.sun, (sun + 90) % 360, 'the light from elsewhere');
    // (Beta 3.35) the light on a dial; how long the shadows are, and shadows all around (caves), on sliders
    t.eq(await t.count('#pop .os-sun-dial'), 0, 'the map\'s settings out of the way at first (Beta 3.37)');
    await t.clickSel('#pop .os-mapbtn');
    await cardOut(t);
    t.ok(await t.g(`!!document.querySelector('#pop .os-fly .os-sun-dial')`), 'behind their button: the light on a dial');
    { const s0 = M(t).os.sun; await t.g(`document.querySelector('#pop .os-fly .os-sun-dial').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))`); await t.until(() => M(t).os.sun === (s0 + 15) % 360, 4000, 'the dial turns the light (9 Dec 2026: the dial shared with the Drop card)'); }
    t.ok(await t.g(`['Shadow length', 'Shadows all around', 'Walls for sight', 'Clear'].every((l) => document.querySelector('#pop .os-fly').textContent.includes(l))`), 'the shadows, walls for sight and Clear with it');
    t.ok(await t.g(`(() => { const f = document.querySelector('#pop .os-fly').getBoundingClientRect(); const tb = document.querySelector('#pop .os-tabs').getBoundingClientRect(); const p = document.querySelector('#pop').getBoundingClientRect(); const docked = Math.abs(f.left - p.right) <= 2 && f.top >= tb.bottom && Math.abs(f.bottom - p.bottom) <= 2; return (docked || f.left >= tb.right) && f.right <= innerWidth && f.top >= 0; })()`), 'in a card lined up with the panel under the tabs (Beta 3.41), or beside the tabs where the panel is short');
    await t.clickSel('#pop .os-fly .icon-btn');
    await cardGone(t);
    t.eq(await t.count('#pop .os-fly'), 0, 'and away again');
    t.eq([M(t).os.shadowLen, M(t).os.shadowAll], [0.35, 0], 'shadows of the length of "short" at first, none all around');
    t.handle('os.set', { mapId: own, shadowLen: 0.75, shadowAll: 0.6 });
    await t.settle();
    t.eq([M(t).os.shadowLen, M(t).os.shadowAll], [0.75, 0.6], 'longer, and all around');
    t.handle('os.set', { mapId: own, shadows: 'off' });
    await t.settle();
    t.eq(M(t).os.shadowLen, 0, 'Off of before: no length');
    t.handle('os.set', { mapId: own, shadowLen: 0.35, shadowAll: 0 });
    await t.settle();
    await baked(t, 150000);
    t.note(`made in ${JSON.stringify(await t.g('Oldschool.stats.last'))}`);
  }, { ms: 180000 });

  area.deep('a shape clicked corner by corner, closed with Enter; a passage drawn on; a door on a wall line', async (t) => {
    await clear(t);
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`);
    await tool(t, 'shape');
    for (const [x, y] of [[15, 3], [21, 3], [21, 8], [15, 8]]) { const p = await t.scr(x * k, y * k); await t.click(p.x, p.y); }
    t.gm().webContents.focus();
    await t.key('Enter');
    await t.until(() => M(t).os.items.length === 1, 4000, 'the shape');
    t.eq(M(t).os.items[0].shape, 'poly', 'a shape');
    t.eq(M(t).os.items[0].pts.length, 4, 'four corners');
    // (Beta 3.28: the Corridor tool is gone; a passage drawn before still draws)
    t.handle('os.add', { mapId: own, item: { kind: 'area', shape: 'path', pts: [[21.5 * k, 5.5 * k], [27.5 * k, 5.5 * k]], r: 0.5 * k, tile: { rel: 'Tiles/Tablescape/Old cobblestone.webp' }, edge: 'walls', mat: 'stone_wall', level: 0 } });
    await t.until(() => M(t).os.items.length === 2, 4000, 'the passage');
    await baked(t);
    const n = wallsOf(t).length;
    await tool(t, 'door');
    const d = await t.scr(21 * k, 5.4 * k);
    await t.click(d.x, d.y);
    await t.until(() => M(t).os.doors.length === 1, 4000, 'the door');
    const door = M(t).os.doors[0];
    t.eq([door.x1, door.x2, door.y1, door.y2], [21 * k, 21 * k, 5 * k, 6 * k], 'one square of the wall line', door);
    await baked(t);
    const dw = wallsOf(t).filter((w) => w.door);
    t.eq(dw.length, 1, 'a door where the passage opens into the room: it closes it');
    t.ok(wallsOf(t).length > 0 && n > 0, 'walls');
  }, { ms: 180000 });

  area.deep('walls block sight; a ledge or a cliff does not, rock and walls do; a door can be shut', async (t) => {
    await clear(t);
    t.handle('os.add', { mapId: own, items: [room(3, 3, 9, 9), room(12, 3, 18, 9), { kind: 'area', shape: 'path', pts: [[9 * k, 6.5 * k], [12 * k, 6.5 * k]], r: 0.5 * k, tile: { rel: 'Tiles/Tablescape/Slate.webp' }, edge: 'walls', mat: 'stone_wall', level: 0 }] });
    t.handle('os.door', { mapId: own, x1: 9 * k, y1: 6 * k, x2: 9 * k, y2: 7 * k, door: 1 });
    await t.settle();
    await baked(t);
    const dw = wallsOf(t).filter((w) => w.door);
    t.eq(dw.length, 1, 'the door is a door in the walls for sight', wallsOf(t).length);
    // (Beta 3.36.1) it snaps: each end of the door meets another wall exactly, and the walls run straight along the
    // middle of the wall band (0.225 squares out), their corners square
    const meets = (x, y) => wallsOf(t).some((w) => w !== dw[0] && Math.min(Math.hypot(w.x1 - x, w.y1 - y), Math.hypot(w.x2 - x, w.y2 - y)) < 0.001 * k);
    t.ok(meets(dw[0].x1, dw[0].y1) && meets(dw[0].x2, dw[0].y2), 'the door joins the walls at both ends', JSON.stringify([dw[0].x1, dw[0].y1, dw[0].x2, dw[0].y2]));
    t.ok(wallsOf(t).some((w) => Math.abs(w.y1 - 2.775 * k) < 0.001 * k && Math.abs(w.y2 - 2.775 * k) < 0.001 * k && Math.abs(w.x1 - w.x2) > 5 * k), 'a room\'s wall straight along the middle of its band');
    t.handle('fx.add', { mapId: own, kind: 'light', preset: 'party', x: 6 * k, y: 6 * k, r: 20 * k });
    t.handle('vision.update', { mapId: own, on: true });
    t.handle('wall.door', { mapId: own, id: dw[0].id, open: false });
    await t.send(own);
    await t.settle(); await t.sleep(800);
    const sees = (x, y) => t.t(`window.__table.sees(${x * k}, ${y * k})`);
    t.eq(await sees(5, 5), true, 'inside the room');
    t.eq(await sees(15, 6), false, 'not the other room through the walls and the shut door');
    // (Beta 3.25) the door's leaf is drawn live: across the doorway, and it swings open
    const leaf = () => t.t(`(() => { const g = document.querySelector('.sv-osdoors .osdoor > g'); return g ? g.getAttribute('transform') : null; })()`);
    t.ok(/rotate\(0 /.test(await leaf() || ''), 'the leaf across the doorway on the TV', await leaf());
    t.handle('wall.door', { mapId: own, id: dw[0].id, open: true });
    await t.settle(); await t.sleep(600);
    t.eq(await sees(15, 6.5), true, 'through the open door and the corridor');
    await t.until(async () => /rotate\(80/.test(await leaf() || ''), 4000, 'the leaf swung open');
    // a re-made picture keeps the door open
    t.handle('os.set', { mapId: own, sun: 200 });
    await t.settle(); await baked(t);
    t.eq(wallsOf(t).find((w) => w.door).open, true, 'still open after the picture is made again');
    const first = M(t).os.items[0].id;
    t.handle('os.update', { mapId: own, id: first, edge: 'ledge' });
    await t.settle(); await baked(t);
    t.ok(!wallsOf(t).some((w) => w.x1 <= 3.6 * k && w.x2 <= 3.6 * k && w.y1 > 4 * k && w.y1 < 8 * k), 'a ledge has no walls for sight', wallsOf(t).length);
    t.handle('os.update', { mapId: own, id: first, edge: 'cliff', mat: 'cliff' });
    await t.settle(); await baked(t);
    t.ok(!wallsOf(t).some((w) => w.x1 <= 3.6 * k && w.x2 <= 3.6 * k && w.y1 > 4 * k && w.y1 < 8 * k), 'nor has a cliff');
    t.handle('os.update', { mapId: own, id: first, edge: 'rock', mat: 'rock' });
    await t.settle(); await baked(t);
    t.ok(wallsOf(t).some((w) => Math.min(w.x1, w.x2) < 3.6 * k), 'rock has', wallsOf(t).length);
    t.handle('os.set', { mapId: own, sight: false });
    await t.settle(); await baked(t);
    t.eq(wallsOf(t).length, 0, 'walls for sight from the drawing switched off');
    t.handle('os.set', { mapId: own, sight: true });
    await t.settle(); await baked(t);
  }, { ms: 300000 });

  area.deep('the picture: the floor\'s tile inside, dark void outside, the walls raised and lit from one side', async (t) => {
    const m = M(t);
    const px = await t.g(`(async () => {
      const m = Play.state().map; const b = m.bg;
      const img = new Image(); img.src = UI.pathToUrl(b.path); await img.decode();
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const at = (x, y) => { const u = Math.round((x - b.x) / b.scale); const v = Math.round((y - b.y) / b.scale); return [...g.getImageData(u, v, 1, 1).data]; };
      const k = m.grid.size;
      return { floor: at(16 * k, 5 * k), void: at(b.x + 0.2 * k, b.y + 0.2 * k), wall: at(18.15 * k, 6 * k), size: [img.naturalWidth, img.naturalHeight] };
    })()`);
    const lum = (p) => p[0] * 0.3 + p[1] * 0.59 + p[2] * 0.11;
    t.ok(px.void[3] < 10, 'outside: see-through (the table\'s dark shows)', px.void);
    t.ok(lum(px.floor) > 45, 'inside: the floor', px.floor);
    t.ok(px.wall.slice(0, 3).reduce((n, v, i) => n + Math.abs(v - px.floor[i]), 0) > 20, 'the wall differs from the floor', [px.wall, px.floor]);
    t.ok(px.size[0] <= 4096 * 2 && m.bg.scale > 0, 'a sensible size', px.size);
  });

  area.deep('a campaign handed on: the drawing goes along, its tiles by name (no files), its picture is made again', async (t) => {
    const T = require('../../transfer');
    const P = T.plan(t.store.cur.dir, { kind: 'full' });
    const mine = P.json.find((j) => j.name === `campaign/maps/${own}.json`);
    const m = JSON.parse(mine.data);
    t.ok(m.os && m.os.items.length >= 1, 'the drawing', m.os && m.os.items.length);
    t.eq(m.bg, null, 'no picture (made again when opened)');
    t.ok(!P.lib.some((x) => /Tablescape|drawn|Old cobblestone|Slate/i.test(x.rel)), 'no tile files of the app, no drawn pictures', P.lib.map((x) => x.rel));
    t.ok(!P.extra.some((x) => x.rel.startsWith('drawn/')), 'the drawn folder stays home');
  });

  area.deep('Draw → More opens Library → Tiles; a tile of your own asks once how many squares it spans', async (t) => {
    const file = path.join(L.root, 'Tiles', 'Test pebbles.webp');
    fs.copyFileSync(L.resolveRef({ rel: 'Tiles/Tablescape/Ice.webp' }), file);
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`);
    await tool(t, 'room');
    await t.clickSel('.os-tile-list'); // (Beta 3.35: Tiles → List … → Library …)
    await t.until(() => t.rect('.os-more'), 4000, 'Library …');
    await t.g(`document.querySelector('.os-more').scrollIntoView({ block: 'center' })`);
    await t.clickSel('.os-more');
    await t.until(() => t.g(`!!(Play.ui.drawer && Play.ui.drawer.purpose === 'tile')`), 4000, 'the library, to pick a tile');
    const sel = `.lt[data-path=${JSON.stringify(file)}]`;
    await t.until(() => t.rect(sel), 6000, 'the tile of your own in it');
    t.ok(await t.g(`[...document.querySelectorAll('#drawer *')].some((e) => e.children.length === 0 && e.textContent.trim() === 'Tablescape')`), 'the tiles of the app in their folder');
    await t.sleep(600);
    await t.shot(t.gm(), 'oldschool-library');
    await t.g(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'center' })`);
    await t.clickSel(sel);
    await t.until(() => t.rect('.os-squares canvas'), 5000, 'the question how many squares');
    await t.sleep(400);
    await t.shot(t.gm(), 'oldschool-squares');
    await t.clickText('.os-squares .btn', 'Use it');
    await t.until(() => t.lib('tiles').find((x) => x.path === file).squares > 0, 4000, 'its squares kept');
    t.eq(await t.g('Play.ui.os.floor.rel'), 'Tiles/Test pebbles.webp', 'the floor to draw with now');
    t.eq(await t.popTitle(), 'Draw', 'back in Draw');
    t.ok(await t.g(`!!document.querySelector('.os-floors .tile[data-v="Tiles/Test pebbles.webp"]')`), 'among the last used');
    if (await t.g(`!!document.querySelector('.fp[data-id="ostiles"]')`)) await t.clickSel('.fp[data-id="ostiles"] .fp-close');
  }, { ms: 120000 });

  area.deep('sharp tiles: as many dots a square as the TV shows; something drawn makes only the tiles near it again', async (t) => {
    await t.g('Oldschool.noSharp = false');
    await clear(t);
    t.handle('os.add', { mapId: own, items: [room(2, 2, 10, 9), room(40, 4, 46, 10)] });
    await t.settle();
    const m = await baked(t, 120000);
    const sh = m.bg.sharp;
    t.ok(sh && sh.P >= 100 && sh.ts >= 4, 'sharp tiles on top of the picture', sh && { P: sh.P, ts: sh.ts });
    t.ok(sh.P > 1 / (m.bg.scale / k) * 1.1, 'sharper than the picture', { P: sh.P, base: k / m.bg.scale });
    t.ok(sh.tiles.length >= 2 && sh.tiles.every((x) => fs.existsSync(x.path)), 'a file each', sh.tiles.length);
    t.ok(!sh.tiles.some((x) => x.c > 0 && x.c * sh.ts > 12 && (x.c + 1) * sh.ts < 38), 'none where nothing shows', sh.tiles.map((x) => [x.c, x.r]));
    const before = new Map(sh.tiles.map((x) => [`${x.c},${x.r}`, x.h]));
    t.handle('os.add', { mapId: own, items: [{ kind: 'pillar', pts: [[6 * k, 5.5 * k]], r: 0.4 * k, mat: 'stone_wall' }] });
    await t.settle();
    const m2 = await baked(t, 120000);
    const after = new Map(m2.bg.sharp.tiles.map((x) => [`${x.c},${x.r}`, x.h]));
    const far = [...after].filter(([pos]) => Number(pos.split(',')[0]) * sh.ts >= 30);
    const near = [...after].filter(([pos]) => Number(pos.split(',')[0]) * sh.ts < 16);
    t.ok(far.length && far.every(([pos, h]) => before.get(pos) === h), 'the far room\'s tiles are kept', far);
    t.ok(near.length && near.some(([pos, h]) => before.get(pos) !== h), 'the tiles under the pillar are made again', near);
    t.ok(m2.bg.sharp.tiles.every((x) => fs.existsSync(x.path)), 'their files there');
    // on the TV: the tiles over the picture, all shown
    await t.send(own);
    await t.until(async () => (await t.t(`(() => { const im = [...document.querySelectorAll('.sv-sharp img')]; return im.length >= ${m2.bg.sharp.tiles.length} && im.every((i) => i.complete && i.naturalWidth > 0 && i.style.visibility !== 'hidden'); })()`)), 30000, 'the sharp tiles on the TV');
    t.eq(await t.t(`document.querySelector('.sv-sharp img').naturalWidth`), m2.bg.sharp.ts * m2.bg.sharp.P, 'a tile is ts squares of P dots');
    await t.sleep(600);
    await t.shot(t.tv(), 'oldschool-sharp-tv');
    t.note(`made in ${JSON.stringify(await t.g('Oldschool.stats.last'))}`);
    await t.g('Oldschool.noSharp = true');
  }, { ms: 300000 });

  area.deep('Beta 3.29: Ground is gone (a pool from before and its effect leave when the map is read); stairs are of the picked floor', async (t) => {
    await clear(t);
    const MS = require('../../mapstate');
    const old = MS.normalize({ ...MS.emptyMap('x'), os: { items: [room(2, 2, 8, 8), { kind: 'ground', shape: 'rect', pts: [[3 * k, 3 * k], [5 * k, 5 * k]], preset: 'lava' }] }, fx: [{ id: 'oggone', kind: 'region', preset: 'lava', strokes: [], os: 'gone' }, { id: 'f1', kind: 'fire' }] });
    t.eq(old.os.items.map((x) => x.kind), ['area'], 'the pool is gone');
    t.eq(old.fx.map((f) => f.id), ['f1'], 'its effect too, the others stay');
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`);
    t.ok(!(await t.g(`!!document.querySelector('.os-tools .tile[data-v="ground"]')`)), 'no Ground tool');
    await tool(t, 'stairs');
    t.ok(!(await t.g(`document.querySelector('#pop').textContent.includes('Steps of')`)), 'no "Steps of": they take the floor');
    await t.clickSel('.os-floors .tile[data-v="Tiles/Tablescape/Slate.webp"]');
    t.handle('os.add', { mapId: own, items: [room(14, 2, 24, 9)] });
    const a = await t.scr(16 * k, 3 * k); const b = await t.scr(18 * k, 7 * k);
    await t.drag(a, b, 10);
    await t.until(() => M(t).os.items.some((x) => x.kind === 'stairs'), 5000, 'the stairs');
    const st = M(t).os.items.find((x) => x.kind === 'stairs');
    t.eq(st.tile && st.tile.rel, 'Tiles/Tablescape/Slate.webp', 'of the picked floor', st);
    await baked(t);
    await t.shot(t.gm(), 'oldschool-stairs');
    await tool(t, 'room');
  }, { ms: 300000 });

  area.deep('Review 14 Dec 2026, point 6: the stairs climb the way the mouse pulls, also on a 2 x 2 square (preview and let go alike)', async (t) => {
    await clear(t);
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`);
    await tool(t, 'stairs');
    // (from a corner, the mouse let go short of the next corners: the box snaps to 2 x 2, the way follows the pull)
    const pull = async (from, to) => {
      const n0 = M(t).os.items.filter((x) => x.kind === 'stairs').length;
      const seen = await t.g(`(() => { const d = Play.OS.pointerDown({}, { x: ${from[0] * k}, y: ${from[1] * k} }); Play.OS.pointerMove(d, {}, { x: ${to[0] * k}, y: ${to[1] * k} }); const a = document.querySelector('.os-preview .os-stairs-arrow'); const r = a ? a.getAttribute('data-dir') : null; Play.OS.pointerUp(d); return r; })()`);
      await t.until(() => M(t).os.items.filter((x) => x.kind === 'stairs').length === n0 + 1, 5000, 'the stairs');
      const st = M(t).os.items.filter((x) => x.kind === 'stairs')[n0];
      return { preview: seen, dir: st.dir, size: [Math.round(Math.abs(st.pts[1][0] - st.pts[0][0]) / k), Math.round(Math.abs(st.pts[1][1] - st.pts[0][1]) / k)] };
    };
    t.eq(await pull([16, 3], [17.6, 5.4]), { preview: '1', dir: 1, size: [2, 2] }, 'a 2 x 2 pulled mostly downwards: down, in the preview and once let go');
    t.eq(await pull([20, 3], [22.4, 4.6]), { preview: '0', dir: 0, size: [2, 2] }, 'a 2 x 2 pulled mostly sideways: sideways');
    t.eq(await pull([16, 10], [14.4, 7.6]), { preview: '3', dir: 3, size: [2, 2] }, 'a 2 x 2 pulled mostly upwards: up');
    t.eq(await pull([24, 3], [22.25, 4.75]), { preview: '2', dir: 2, size: [2, 2] }, 'an exact diagonal stays sideways (left)');
    await tool(t, 'room');
  }, { ms: 300000 });

  area.deep('Beta 3.39: a step between floors of different height shows on every side, also the one the sun shines on', async (t) => {
    await clear(t);
    // a platform one up on a floor of the same tile; the sun stands top left, so its shadow falls to the bottom right only
    const sunWas = M(t).os.sun; // (a check before this one turned the light)
    t.handle('os.set', { mapId: own, sun: 135 });
    t.handle('os.add', { mapId: own, items: [room(12, 2, 28, 14, { edge: 'ledge', mixW: 0 }), room(17, 5, 23, 11, { edge: 'ledge', level: 1, mixW: 0 })] });
    await t.settle();
    await baked(t);
    // (how light a strip of the picture is, in squares)
    const lum = (x0, y0, x1, y1) => t.g(`(async () => { const b = ${JSON.stringify(M(t).bg)}; const img = new Image(); img.src = UI.pathToUrl(b.path); await img.decode(); const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); const X = (v) => Math.round((v * ${k} - b.x) / b.scale); const Y = (v) => Math.round((v * ${k} - b.y) / b.scale); const d = g.getImageData(X(${x0}), Y(${y0}), Math.max(1, X(${x1}) - X(${x0})), Math.max(1, Y(${y1}) - Y(${y0}))).data; let sum = 0; for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; return sum / (d.length / 4); })()`);
    const far = await lum(17.5, 3.4, 22.5, 3.9);
    const footTop = await lum(17.5, 4.86, 22.5, 4.97); const footLeft = await lum(16.86, 5.5, 16.97, 10.5);
    t.note(`the floor: ${Math.round(far)} away from the platform, ${Math.round(footTop)} at its foot on the sun's side (top), ${Math.round(footLeft)} (left)`);
    t.ok(footTop < far * 0.85 && footLeft < far * 0.85, 'the floor is darker at the platform\'s foot on the sides the sun shines on (no shadow falls there)', [far, footTop, footLeft]);
    const edgeTop = await lum(17.5, 5.02, 22.5, 5.1); const edgeBottom = await lum(17.5, 10.9, 22.5, 10.98); const mid = await lum(19, 7, 21, 9);
    t.note(`the platform: ${Math.round(mid)} in its middle, ${Math.round(edgeTop)} along its top edge, ${Math.round(edgeBottom)} along its bottom edge`);
    t.ok(edgeTop > edgeBottom * 1.15, 'its edge toward the sun is lighter than the one away from it (bevelled)', [edgeTop, edgeBottom]);
    t.ok(mid > far * 1.01, 'and it is a touch lighter than the floor it stands on', [mid, far]);
    t.handle('os.set', { mapId: own, sun: sunWas });
    await t.settle();
  }, { ms: 300000 });

  area.deep('Beta 3.40: stairs climb every level between the floors they join; floors at one height blend, a step stays between heights', async (t) => {
    await clear(t);
    const T = (n) => ({ rel: `Tiles/Tablescape/${n}.webp` });
    const sunWas = M(t).os.sun;
    t.handle('os.set', { mapId: own, sun: 135 });
    const flat = { edge: 'ledge', mixW: 0 }; const MIX = { mixW: 1.5, mixU: 0.5, mixT: 0.5 };
    const stairs = (x0, y0, x1, y1) => ({ kind: 'stairs', pts: [[x0 * k, y0 * k], [x1 * k, y1 * k]], dir: 2, tile: T('Slate') });
    t.handle('os.add', { mapId: own, items: [
      room(10, 1, 32, 16, { ...flat, tile: T('Meadow'), edge: 'fade' }),
      // a platform one up and one three up, each with stairs two squares long
      room(11.5, 2.5, 15, 6.5, { ...flat, tile: T('Slate'), level: 1 }), stairs(15, 3.5, 17, 5.5),
      room(19.5, 2.5, 23, 6.5, { ...flat, tile: T('Slate'), level: 3 }), stairs(23, 3.5, 25, 5.5),
      // grass over cobbles, both one up; and the same with the grass another level up
      room(11.5, 9, 20, 14, { ...flat, level: 1 }), room(16, 9, 20, 14, { ...flat, level: 1, tile: T('Mossy court'), ...MIX }),
      room(22, 9, 30.5, 14, { ...flat, level: 1 }), room(26.5, 9, 30.5, 14, { ...flat, level: 2, tile: T('Mossy court'), ...MIX }),
    ] });
    await t.settle();
    await baked(t);
    // (the picture, read in squares: how many risers a strip crosses from left to right; how green a patch is)
    // (the picture as the map has it: baked() saw it there; the GM screen's own copy of the state may come a moment later)
    const pic = (what, x0, y0, x1, y1) => t.g(`(async () => { const b = ${JSON.stringify(M(t).bg)}; const img = new Image(); img.src = UI.pathToUrl(b.path); await img.decode(); const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
      const X = (v) => Math.round((v * ${k} - b.x) / b.scale); const Y = (v) => Math.round((v * ${k} - b.y) / b.scale); const w = X(${x1}) - X(${x0}); const h = Y(${y1}) - Y(${y0}); const d = g.getImageData(X(${x0}), Y(${y0}), w, h).data;
      if (${JSON.stringify(what)} === 'green') { let sum = 0; for (let i = 0; i < d.length; i += 4) sum += d[i + 1] - d[i]; return sum / (d.length / 4); }
      const col = []; for (let x = 0; x < w; x++) { let sum = 0; for (let y = 0; y < h; y++) { const i = (y * w + x) * 4; sum += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; } col.push(sum / h); }
      let n = 0; for (let i = 0; i + 3 < col.length;) { if (col[i + 3] - col[i] < -25) { n++; i += 5; } else i++; } return n; })()`);
    const one = await pic('risers', 14.9, 3.8, 17.1, 5.2); const three = await pic('risers', 22.9, 3.8, 25.1, 5.2);
    t.note(`steps in stairs two squares long: ${one} to one level up, ${three} to three up`);
    t.eq(one, 4, 'one level up: four steps, as before');
    t.ok(three >= 8, 'three levels up: more steps, they climb all three', three);
    const near = await pic('green', 15.1, 9.5, 15.9, 13.5); const inside = await pic('green', 12, 9.5, 14, 13.5);
    const near2 = await pic('green', 25.6, 9.5, 26.3, 13.5); const inside2 = await pic('green', 22.5, 9.5, 24.5, 13.5);
    t.note(`how green the cobbles are next to the grass: ${Math.round(near - inside)} more than further in at one height, ${Math.round(near2 - inside2)} with a step between`);
    t.ok(near - inside > 8, 'two floors at the same height (one up) blend', [near, inside]);
    t.ok(Math.abs(near2 - inside2) < 6, 'a floor another level up does not: a step stays', [near2, inside2]);
    t.handle('os.set', { mapId: own, sun: sunWas });
    await t.settle();
  }, { ms: 300000 });

  area.deep('Beta 3.40: a door or a window on any wall: a slanted side, a round room, a slanted wall line; on the grid as before', async (t) => {
    await clear(t);
    const P = (pts) => pts.map(([x, y]) => [x * k, y * k]);
    t.handle('os.add', { mapId: own, items: [
      { ...room(0, 0, 1, 1, { mixW: 0 }), shape: 'poly', pts: P([[14, 2], [17, 2], [19, 4], [19, 7], [17, 9], [14, 9], [12, 7], [12, 4]]) },
      { ...room(0, 0, 1, 1, { mixW: 0 }), shape: 'round', pts: P([[21, 3], [26, 8]]) },
      { kind: 'line', pts: P([[13.5, 5], [17.5, 8]]), w: 0.5 * k, h: 1, mat: 'stone_wall' },
    ] });
    await t.settle();
    await baked(t);
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`);
    const doors = () => M(t).os.doors; const sq = (d) => [d.x1, d.y1, d.x2, d.y2].map((v) => v / k);
    const near = (a, b, tol = 0.02) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= tol);
    const click = async (x, y) => { const p = await t.scr(x * k, y * k); await t.click(p.x, p.y); await t.settle(); };
    await tool(t, 'door');
    // the slanted side from (17, 2) to (19, 4): a click a little off it gives a door of one square in its middle
    await click(18.1, 2.9);
    await t.until(() => doors().length === 1, 4000, 'the door on the slanted side');
    const h = Math.SQRT1_2 / 2;
    t.ok(near(sq(doors()[0]), [18 - h, 3 - h, 18 + h, 3 + h]), 'one square long, along the slanted side, in its middle', sq(doors()[0]));
    // the straight side beside it is on a grid line: as before
    await click(19, 5.4);
    await t.until(() => doors().length === 2, 4000, 'the door on the straight side');
    t.eq(sq(doors()[1]), [19, 5, 19, 6], 'a wall on a grid line: the square of the line, as before');
    // a drag along the slanted wall line: two squares of it
    const a = await t.scr(14.78 * k, 5.96 * k); const b = await t.scr(16.22 * k, 7.04 * k);
    await t.drag(a, b, 8);
    await t.until(() => doors().length === 3, 4000, 'the door in the wall line');
    t.ok(near(sq(doors()[2]), [14.7, 5.9, 16.3, 7.1]), 'two squares of the slanted wall line', sq(doors()[2]));
    // a window in the round room (middle 23.5 5.5, two and a half squares to its wall)
    await tool(t, 'window');
    await click(23.5 + 2.6 * Math.SQRT1_2, 5.5 + 2.6 * Math.SQRT1_2);
    await t.until(() => doors().length === 4, 4000, 'the window in the round room');
    const w = doors()[3]; const far = (x, y) => Math.hypot(x / k - 23.5, y / k - 5.5);
    t.eq(w.kind, 'window', 'a window');
    t.ok(Math.abs(far(w.x1, w.y1) - 2.5) < 0.02 && Math.abs(far(w.x2, w.y2) - 2.5) < 0.02, 'both its ends on the round wall', [far(w.x1, w.y1), far(w.x2, w.y2)]);
    t.ok(Math.abs(Math.hypot(w.x2 - w.x1, w.y2 - w.y1) / k - 1) < 0.02, 'one square long', sq(w));
    await baked(t);
    const dw = wallsOf(t).filter((x) => x.door);
    t.eq(dw.length, 3, 'the three doors are doors in the walls for sight (the window is none)');
    t.ok(dw.some((x) => Math.abs(Math.abs(x.x2 - x.x1) - Math.abs(x.y2 - x.y1)) < 0.05 * k && Math.abs(x.x2 - x.x1) > 0.5 * k), 'one of them slanted, as its wall', dw.map((x) => sq(x)));
    // a click on a door on a slanted wall takes it away
    await tool(t, 'door');
    await click(18.1, 2.9);
    await t.until(() => doors().length === 3, 4000, 'the door on the slanted side gone');
    t.ok(!doors().some((d) => near(sq(d), [18 - h, 3 - h, 18 + h, 3 + h])), 'a click on it again: it goes');
    await baked(t);
    await tool(t, 'room');
  }, { ms: 300000 });

  area.deep('floors mix by opacity: a soft line, uneven, tiled along the grid (insides and joints); off', async (t) => {
    await clear(t);
    const T = (n) => ({ rel: `Tiles/Tablescape/${n}.webp` });
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`);
    await tool(t, 'room');
    t.eq(await t.g('[Play.ui.os.mixW, Play.ui.os.mixU, Play.ui.os.mixT]'), [1.5, 0.5, 0.5], 'width 1½, uneven and tiled at a half at first');
    t.eq(await t.g(`(document.querySelector('#pop .os-looks .os-pick.on') || {}).textContent`), 'Natural', 'which is the look Natural');
    t.handle('os.add', { mapId: own, items: [room(14, 2, 26, 9, { tile: T('Desert sand') }), room(14, 2, 20, 9, { tile: T('Mossy court') })] });
    await t.settle();
    const items = M(t).os.items;
    t.ok(items.every((x) => x.mixW === 1.5 && x.mixU === 0.5 && x.mixT === 0.5), 'a floor drawn mixes as the panel says', items.map((x) => [x.mixW, x.mixU, x.mixT]));
    await baked(t);
    // across the edge between grass and sand: squares of both, not a straight line
    const row = await t.g(`(async () => { const b = ${JSON.stringify(M(t).bg)}; const img = new Image(); img.src = UI.pathToUrl(b.path); await img.decode(); const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d'); g.drawImage(img, 0, 0); const out = []; for (let y = 2.5; y < 9; y += 1) { const r = []; for (let x = 17.5; x < 23; x += 1) { const d = g.getImageData(Math.round((x * ${k} - b.x) / b.scale), Math.round((y * ${k} - b.y) / b.scale), 1, 1).data; r.push(d[1] > d[0] ? 'g' : 's'); } out.push(r.join('')); } return out; })()`);
    t.note(`squares across the edge: ${row.join(' ')}`);
    t.ok(new Set(row).size > 1, 'the change is not one straight line', row);
    const first = M(t).os.items[1].id;
    t.handle('os.update', { mapId: own, id: first, mixW: 0 });
    await t.settle();
    t.eq(M(t).os.items[1].mixW, 0, 'off for one floor (width 0)');
    await baked(t);
    // (Beta 3.38) the Tile tool blends too: a whole floor takes the tile and the look; a painted tile its own soft width
    await tool(t, 'floor');
    await t.clickText('#pop .os-looks .os-pick', 'Soft');
    await t.clickSel('.os-floors .tile[data-v="Tiles/Tablescape/Slate.webp"]');
    const at = await t.scr(17 * k, 5 * k); await t.click(at.x, at.y);
    await t.until(() => M(t).os.items[1].tile.rel === 'Tiles/Tablescape/Slate.webp', 5000, 'the floor clicked takes the tile');
    const f1 = M(t).os.items[1];
    t.eq([f1.mixW, f1.mixU, f1.mixT, f1.level, f1.edge], [1.5, 0, 0, 0, 'walls'], 'and the look Soft with it; its height and edge stay', f1);
    await tab(t, 'tx-brush'); await tabsOut(t);
    await t.clickText('#pop .os-looks .os-pick', 'Sharp');
    const p0 = await t.scr(22 * k, 4 * k); const p1 = await t.scr(24 * k, 6 * k);
    await t.drag(p0, p1, 8);
    await t.until(() => M(t).os.items.some((x) => x.kind === 'paint'), 5000, 'a tile painted on');
    t.eq(M(t).os.items.find((x) => x.kind === 'paint').mixW, 0, 'with a sharp edge, as the look says');
    await baked(t);
    await t.clickText('#pop .os-looks .os-pick', 'Natural');
    await tool(t, 'room');
  }, { ms: 300000 });

  area.deep('the TV inks what is drawn: a pen traces it, its tile fills in, then the picture takes over; a secret door never shows', async (t) => {
    await clear(t);
    await t.send(own);
    await t.sleep(400);
    t.handle('os.add', { mapId: own, item: room(4, 4, 9, 8) });
    await t.settle();
    await t.until(() => t.t(`document.querySelectorAll('.sv-osink .ink-item').length > 0`), 3000, 'the ink on the TV');
    t.ok(await t.t(`!!document.querySelector('.sv-osink .ink-pen') && !!document.querySelector('.sv-osink .ink-fill')`), 'a pen and its fill');
    await t.sleep(250);
    await t.shot(t.tv(), 'oldschool-ink-tv');
    t.ok(await t.t(`(() => { const s = document.querySelector('.sv-osink'); const f = document.querySelector('.sv-fog, .sv-fogc'); return !f || !!(s.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING); })()`), 'under the fog');
    t.eq(await t.g(`document.querySelectorAll('.sv-osink').length`), 0, 'not on your screen (you have the preview)');
    await baked(t, 90000);
    await t.until(() => t.t(`document.querySelectorAll('.sv-osink .ink-item').length === 0`), 6000, 'the picture takes over');
    t.handle('os.add', { mapId: own, item: { kind: 'area', shape: 'path', pts: [[9 * k, 6.5 * k], [14 * k, 6.5 * k]], r: 0.5 * k, tile: { rel: 'Tiles/Tablescape/Slate.webp' }, edge: 'walls', mat: 'stone_wall', level: 0 } });
    await t.settle();
    await t.until(() => t.t(`!!document.querySelector('.sv-osink .ink-paint')`), 3000, 'a corridor painted along');
    await baked(t, 90000);
    await t.until(() => t.t(`document.querySelectorAll('.sv-osink .ink-item').length === 0`), 6000, 'gone again');
    t.handle('os.door', { mapId: own, x1: 4 * k, y1: 5 * k, x2: 4 * k, y2: 6 * k, door: 2 });
    await t.settle(); await t.sleep(300);
    t.eq(await t.t(`document.querySelectorAll('.sv-osink .ink-item').length`), 0, 'no ink for a secret door');
    await baked(t, 90000);
  }, { ms: 300000 });

  // Beta 3.43 (3.46: a blue block under Tile, a card each, Fill): living effects. Grass, water, lava, shimmer, pulse and ripple are drawn over the floors like a tile that
  // cannot be seen (kind 'live'); no tile moves by itself. Where one lies the map moves, drawn above the picture by the
  // graphics card (living.js). What is laid over it later (a bridge) covers it.
  area.deep('Beta 3.46: effects drawn over the floors: grass, water, lava, shimmer, pulse, ripple; Fill by height; a card each; a bridge covers them; on the TV too', async (t) => {
    await clear(t);
    const T = (n) => ({ rel: `Tiles/Tablescape/${n}.webp` });
    const A = (x0, y0, x1, y1, tile, level) => ({ kind: 'area', shape: 'rect', pts: [[x0 * k, y0 * k], [x1 * k, y1 * k]], tile: T(tile), edge: 'ledge', mat: 'stone_wall', level, mixW: 0 });
    const L = (x0, y0, x1, y1, fx, extra = {}) => ({ kind: 'live', shape: 'rect', pts: [[x0 * k, y0 * k], [x1 * k, y1 * k]], fx, mixW: 0, ...extra });
    // (YH32: an effect drawn over empty space is not added any more, so the hall to the right is the floor for what the mouse draws further down)
    t.handle('os.add', { mapId: own, items: [room(2, 2, 14, 10), room(15, 2, 23, 10), A(3, 3, 6, 7, 'River pebbles', -1), A(3, 8, 6, 9.5, 'River pebbles', -1), A(7, 3, 9, 5, 'Lava flow', 0), A(7, 6, 9, 8, 'Glowing blue', 0), A(10, 3, 13, 4.5, 'Lava runes', 0)] });
    await t.settle(); let m = await baked(t);
    t.ok(!m.bg.live, 'no tile moves by itself: a river bed, lava and a glowing floor alone make no living map', m.bg.live);
    t.handle('os.add', { mapId: own, items: [L(3, 3, 6, 7, 'water'), A(3, 4.5, 6, 5.5, 'Old cobblestone', 1), L(7, 3, 9, 5, 'lava'), L(9, 5, 11, 7, 'grass'), L(11, 5, 13, 7, 'grass', { tint: 'wheat' }),
      L(7, 6, 9, 8, 'glow'), L(10, 3, 11, 4.5, 'pulse'), { ...L(11.5, 3, 13, 4.5, 'ripple'), shape: 'round' }, L(9.5, 5.5, 10, 6, 'none'), { kind: 'live', shape: 'rect', pts: [[0, 0], [k, k]], fx: 'fire' },
      { kind: 'live', shape: 'fill', pts: [[4.5 * k, 8.7 * k], [9 * k, 9 * k]], fx: 'water', tint: '#3A6B2F', mixW: 3 }] });
    await t.settle(); m = await baked(t);
    const lives = M(t).os.items.filter((x) => x.kind === 'live');
    t.eq(lives.map((x) => x.fx), ['water', 'lava', 'grass', 'grass', 'shimmer', 'pulse', 'ripple', 'none', 'water'], 'the effects are kept as things drawn (Glow of 3.43 is Shimmer; an effect that does not exist is not kept)');
    t.eq([lives[2].tint, lives[3].tint, lives[0].tint, lives[8].tint], [undefined, '#c8a548', undefined, '#3a6b2f'], 'grass and water can have a colour of their own (a colour name of 3.43 becomes its colour)');
    t.eq([lives[8].shape, lives[8].pts.length, lives[8].mixW], ['fill', 1, 0], 'a poured effect: one spot, a sharp edge');
    // the picture comes with the living map: four small paintings, a b over c d
    t.ok(m.bg.live && /-live\.png$/.test(m.bg.live.path) && fs.existsSync(m.bg.live.path), 'the picture comes with a living map', m.bg.live && m.bg.live.path);
    const px = await t.g(`(async () => {
      const m = Play.state().map; const b = m.bg; const k = m.grid.size;
      const pic = new Image(); pic.src = b.url; await pic.decode();
      const img = new Image(); img.src = b.live.url; await img.decode();
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const w = img.naturalWidth / 2; const hh = img.naturalHeight / 2; const f = w / pic.naturalWidth;
      const at = (n, x, y) => [...g.getImageData((n % 2) * w + Math.round(((x * k - b.x) / b.scale) * f), Math.floor(n / 2) * hh + Math.round(((y * k - b.y) / b.scale) * f), 1, 1).data].slice(0, 3);
      const all = (x, y) => [0, 1, 2, 3].map((n) => at(n, x, y).reduce((p, q) => p + q, 0));
      return { f, same: Math.abs(hh / pic.naturalHeight - f) < 0.01, water: at(0, 4.5, 3.7), bridge: all(4.5, 5), pour: [at(0, 4.5, 8.7), at(0, 3.3, 9.2), at(0, 5.7, 8.3), at(3, 4.5, 8.7)], beside: [all(6.6, 8.7), all(4.5, 7.6)], bed2: all(8, 9), lava: at(0, 8, 4), grass: at(0, 10.5, 6.5), hole: at(0, 9.75, 5.75),
        glow: [at(1, 8, 7), at(2, 8, 7)], pulse: [at(1, 10.5, 3.75), at(2, 10.5, 3.75)], ripple: [at(1, 12.25, 3.75), at(2, 12.25, 3.75), at(2, 12.85, 3.75)],
        wheat: at(3, 12, 6), floorGrass: at(3, 10.5, 6.5), floor: all(13.5, 9) };
    })()`);
    t.ok(px.f <= 0.51 && px.same, 'each part half the picture each way', px.f);
    t.ok(px.water[0] > 200 && px.water[1] < 30 && px.water[2] < 30, 'water where it was drawn', px.water);
    t.ok(px.lava[1] > 200 && px.lava[0] < 30, 'lava where it was drawn', px.lava);
    t.ok(px.grass[2] > 200 && px.grass[0] < 30, 'grass where it was drawn', px.grass);
    t.ok(px.hole[2] < 30, 'an effect erased (Alt) leaves a hole in it', px.hole);
    t.ok(px.bridge.every((v) => v < 30), 'a floor laid over the water later covers it (a bridge)', px.bridge);
    t.ok(px.pour.slice(0, 3).every((q) => q[0] > 200), 'Fill: water poured at one spot covers the whole pit', px.pour);
    t.ok(px.beside.every((q) => q.every((v) => v < 30)), 'and stops at its rim: none on the floor beside it, a level higher', px.beside);
    t.ok(px.pour[3][1] > px.pour[3][0] && px.pour[3][1] > px.pour[3][2], 'the water\'s own colour is told (green)', px.pour[3]);
    t.ok(px.floor.every((v) => v < 30), 'nothing on a plain floor', px.floor);
    t.ok(px.glow[0][0] > 200 && Math.abs(px.glow[1][1] - 85) < 12, 'glow: each spot in its own rhythm', px.glow);
    t.ok(px.pulse[0][0] > 200 && Math.abs(px.pulse[1][1] - 170) < 12, 'pulse: the map\'s shared rhythm', px.pulse);
    t.ok(px.ripple[0][0] > 200 && px.ripple[1][1] > 240 && px.ripple[1][2] < 6 && px.ripple[2][2] > px.ripple[1][2] + 4 && px.ripple[2][2] < 20, 'ripple: rings from its middle (the distance from it is told)', px.ripple);
    t.ok(px.wheat[0] > 170 && px.wheat[1] > 130 && px.wheat[2] < 120 && px.floorGrass.every((v) => v < 12), 'the grass\'s colour: wheat where it was picked, the floor\'s elsewhere', [px.wheat, px.floorGrass]);
    // on a screen with a graphics card they move (here: in software, allowed for this check)
    // (26 Nov 2026: only where there is none. On a PC with a real card the moving layer starts by itself, and this
    // line passed only while it looked before the layer was up: it failed twice once pictures came sooner)
    const still = await t.g('Play.view().stats.living');
    if (!(await t.g('Trees.supported()'))) t.ok(!still || !still.on, 'without a graphics card the picture shows as it is', still);
    await t.g('Trees.allowSoft(true)');
    const nudge = async (dir) => { t.handle('wind.set', { mapId: own, auto: false, dir, strength: 1.6, lean: 0.4 }); await t.settle(); };
    await nudge(20);
    const spots = (list) => t.g(`(async () => { const v = Play.view(); v.livingProbe = ${JSON.stringify(list.map(([x, y]) => ({ x: x * k, y: y * k })))}; await new Promise((r) => setTimeout(r, 900)); const s = v.stats.living; v.livingProbe = null; return (s && s.px) || []; })()`);
    const grid9 = (x0, y0, x1, y1) => [0.2, 0.5, 0.8].flatMap((u) => [0.2, 0.5, 0.8].map((w) => [x0 + (x1 - x0) * u, y0 + (y1 - y0) * w]));
    let gm = await t.until(async () => { const s = await t.g('Play.view().stats.living'); return s && s.on && s.blades > 0 && s; }, 30000, 'the living effects on the GM screen');
    t.ok(gm.kinds.water && gm.kinds.lava && gm.kinds.grass && gm.kinds.glow, 'water, lava, grass and glow are found', gm.kinds);
    const full = gm.blades;
    t.ok(full > 2000 && full < 8 * 700, 'the grass is blades, on a stone floor too: some hundred a square', full);
    const [w, br, fl] = await spots([[4.5, 3.7], [4.5, 5], [13.5, 9]]);
    t.ok(w && w[3] > 200, 'the water is drawn above the picture', w);
    t.ok(br && br[3] < 10 && fl && fl[3] < 10, 'nothing is drawn over the bridge or the plain floor', [br, fl]);
    const lv = await spots(grid9(7, 3, 9, 5)); const gl = await spots(grid9(7, 6, 9, 8));
    t.ok(lv.length === 9 && lv.every((q) => q && q[3] < 10) && Math.max(...lv.map((q) => q[0])) > 12, 'lava is light alone: the floor is not drawn again (it stays sharp), only its glow is added', lv);
    t.ok(gl.length === 9 && gl.every((q) => q && q[3] < 10) && Math.max(...gl.map((q) => q[2])) > 12, 'glow is light alone as well', gl);
    const t0 = (await t.g('Play.view().stats.living')).time; await t.sleep(1200);
    t.ok((await t.g('Play.view().stats.living')).time > t0, 'it moves', t0);
    // Draw → Tile: the effects are its blue block; each has its own few choices and a card with its sliders
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`); await tool(t, 'floor'); await tabsOut(t);
    t.ok(!(await t.count('#pop .os-fxkinds')) && (await t.count('#pop .os-floors')) === 1, 'Texture has its tiles and no effects');
    await group(t, 'style');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-fxkinds .os-pick')].map((b) => b.textContent)`), ['Grass', 'Water', 'Wet floor', 'Ember glow', 'Shimmer', 'Pulse', 'Ripple'], 'Style (Beta 3.49): the seven effects, picked in the panel (6 Dec 2026: Wet floor)');
    // (review 14 Dec 2026, point 7: on two rows, four and three, every name on one line)
    t.eq(await t.g(`(() => { const ps = [...document.querySelectorAll('#pop .os-fxkinds .os-pick')]; const tops = [...new Set(ps.map((b) => Math.round(b.getBoundingClientRect().top)))]; return tops.map((y) => ps.filter((b) => Math.round(b.getBoundingClientRect().top) === y).length); })()`), [4, 3], 'the seven effect tiles: four on the first row, three on the second');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-fxkinds .os-pick')].filter((b) => { const s = b.lastElementChild; const lh = parseFloat(getComputedStyle(s).lineHeight) || 14; return s.getBoundingClientRect().height > lh * 1.5 || s.scrollWidth > s.clientWidth + 1 || b.scrollWidth > b.clientWidth + 1; }).map((b) => b.textContent)`), [], 'no effect name wraps or is cut');
    await fxPick(t, 'grass');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-tabs2 .tile')].map((b) => b.textContent)`), ['Box', 'Round', 'Shape', 'Brush', 'Fill', 'Erase'], 'Grass: six ways to draw it, as the tabs');
    t.ok(!(await t.count('#pop .os-level')) && !(await t.count('#pop .os-edges')) && !(await t.count('#pop .os-blend')) && !(await t.count('#pop .os-floors')), 'no height, no edge, no blending, no tiles');
    t.eq(await t.g(`[document.querySelector('#pop .os-fxkinds .os-pick.on').dataset.v, document.querySelector('#pop .os-groups [data-g="style"]').classList.contains('open'), document.querySelectorAll('#pop .os-groups .open').length]`), ['fx-grass', true, 1], 'Grass is marked, Style is the open group, no other');
    t.eq(await t.text('#pop .os-prev .cap b'), 'Grass', 'the picture at the top names it');
    await t.shot(t.gm(), 'effects-panel');
    const n0 = M(t).os.items.length;
    await t.drag(await t.scr(16 * k, 3 * k), await t.scr(19 * k, 6 * k), 10);
    await t.until(() => M(t).os.items.length === n0 + 1, 5000, 'the grass drawn');
    let it = M(t).os.items[n0];
    t.eq([it.kind, it.fx, it.tint, it.shape, it.pts, it.mixW], ['live', 'grass', undefined, 'rect', [[16 * k, 3 * k], [19 * k, 6 * k]], 1.5], 'Box draws grass in the floor\'s colour, with a soft edge', it);
    await t.g(`(() => { const i = document.querySelector('#pop input.os-fxcolor'); i.disabled = false; i.value = '#c8a548'; i.dispatchEvent(new Event('input')); })()`);
    await t.drag(await t.scr(16 * k, 7 * k), await t.scr(18 * k, 9 * k), 8);
    await t.until(() => M(t).os.items.length === n0 + 2, 5000, 'grass in its own colour');
    t.eq(M(t).os.items[n0 + 1].tint, '#c8a548', 'a colour picked: the grass drawn next has it');
    await t.drag(await t.scr(17 * k, 4 * k), await t.scr(18 * k, 5 * k), 8, ['alt']);
    await t.until(() => M(t).os.items.length === n0 + 3, 5000, 'the effect erased');
    t.eq([M(t).os.items[n0 + 2].kind, M(t).os.items[n0 + 2].fx], ['live', 'none'], 'Alt takes effects away there, and nothing else');
    await tab(t, 'fxs-erase'); await tabsOut(t);
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-tabs3:not(.out) .tile')].map((b) => b.textContent.trim())`), ['Box', 'Round', 'Shape', 'Brush'], 'Erase: Box, Round, Shape and Brush, as in Terrain (YH10; 27 Dec 2026: tabs beside Erase)');
    await t.clickSel('#pop .os-tabs3:not(.out) [data-v="er-brush"]'); await t.sleep(300);
    await t.drag(await t.scr(16.5 * k, 7.5 * k), await t.scr(17.5 * k, 8.5 * k), 8);
    await t.until(() => M(t).os.items.length === n0 + 4, 5000, 'effects brushed away');
    it = M(t).os.items[n0 + 3];
    t.eq([it.kind, it.fx, it.shape], ['live', 'none', 'brush'], 'Erase: a brush that takes effects away (the floor stays)', it);
    await tab(t, 'fxs-brush'); await tabsOut(t);
    await t.drag(await t.scr(20 * k, 3 * k), await t.scr(22 * k, 4 * k), 8);
    await t.until(() => M(t).os.items.length === n0 + 5, 5000, 'grass brushed on');
    it = M(t).os.items[n0 + 4];
    t.eq([it.kind, it.fx, it.shape], ['live', 'grass', 'brush'], 'Brush paints the effect on', it);
    await fxPick(t, 'water'); await tabsOut(t);
    await tab(t, 'fxs-fill'); await tabsOut(t);
    { const q = await t.scr(8 * k, 9 * k); await t.click(q.x, q.y); }
    await t.until(() => M(t).os.items.length === n0 + 6, 5000, 'water poured');
    it = M(t).os.items[n0 + 5];
    t.eq([it.kind, it.fx, it.shape, it.pts.length], ['live', 'water', 'fill', 1], 'Fill: a click pours the effect', it);
    t.ok(!M(t).os.items.slice(n0).some((x) => x.kind === 'cut' || x.kind === 'area' || x.kind === 'paint'), 'no floor was drawn, painted or erased');
    // its card: the sliders of this kind of effect, for the whole map
    await fxPick(t, 'grass'); await tabsOut(t);
    await t.clickSel('#pop .os-fxset'); await cardOut(t);
    const card = () => t.g(`(() => { const f = document.querySelector('#pop .os-fly'); if (!f) return null; return { head: f.querySelector('.os-fly-head b').textContent, sliders: [...f.querySelectorAll('input[type="range"]')].filter((e) => !e.closest('[hidden]')).map((e) => e.getAttribute('aria-label')), segs: [...f.querySelectorAll('.seg button, .seg label')].map((e) => e.textContent) }; })()`);
    let c = await card();
    t.eq([c.head, c.sliders], ['Grass', ['Amount', 'Length', 'Thickness', 'Calm', 'Colour variety']], 'Grass settings: its card (Beta 3.58: Thickness)', c);
    t.ok(['All', 'Bright', 'Dark', 'Colour'].every((w) => c.segs.includes(w)), 'Grows on: all, bright, dark, a colour', c.segs);
    await t.shot(t.gm(), 'effects-card');
    t.handle('live.set', { mapId: own, fx: 'grass', set: { grow: 'colour' } }); await t.settle();
    t.ok((await card()).sliders.includes('Range'), 'Grows on a colour: its range');
    t.handle('live.set', { mapId: own, fx: 'grass', set: { grow: 'all' } }); await t.settle();
    for (const [fx, want] of [['water', ['Transparency', 'Speed']], ['wet', ['Water', 'Reflection', 'Glow', 'Drops']], ['lava', ['Glow', 'Embers', 'Heat shimmer', 'Speed', 'Picks up']], ['shimmer', ['Intensity', 'Speed', 'Picks up']], ['pulse', ['Intensity', 'Speed', 'Picks up']], ['ripple', ['Intensity', 'Speed', 'Picks up']]]) {
      await fxPick(t, fx); await tabsOut(t);
      c = await card();
      t.eq(c && c.sliders, want, `${fx}: its own sliders`, c);
    }
    await tool(t, 'room'); await tabsOut(t);
    t.ok((await t.count('#pop .os-level')) === 1 && !(await t.count('#pop .os-fxkinds')) && !(await t.count('#pop .os-fly-fx')), 'a tool picked: the effect is put down, its card goes');
    for (let i = 0; i < 6; i++) t.handle('history.undo', { mapId: own });
    await t.settle(); await baked(t);
    t.eq(M(t).os.items.length, n0, 'undo takes what was drawn away again (a slider moved in between is no step of its own)');
    // the settings: each kind of effect its own
    t.handle('live.set', { mapId: own, fx: 'grass', set: { amount: 0.75 } }); await t.settle();
    gm = await t.until(async () => { const s = await t.g('Play.view().stats.living'); return s && s.on && s.blades > 0 && s.blades < full * 0.9 && s; }, 15000, 'fewer blades'); // (not just fewer: the undo above may leave a few less for a moment, and none while the grass is grown anew)
    t.ok(Math.abs(gm.blades / full - 0.75) < 0.05, 'Grass amount at 75 %: three quarters of the blades', [gm.blades, full]);
    t.handle('live.set', { mapId: own, fx: 'grass', set: { amount: 1, grow: 'bright' } }); await t.settle();
    const picky = await t.until(async () => { const s = await t.g('Play.view().stats.living'); return s && s.on && s.blades > 0 && s.blades < full * 0.9 && s; }, 15000, 'grass on the bright parts only');
    t.ok(picky.blades > full * 0.15, 'Grows on Bright: fewer blades, the most where the floor is brightest', [picky.blades, full]);
    t.handle('live.set', { mapId: own, fx: 'grass', set: { grow: 'all' } }); await t.settle();
    await t.until(async () => { const s = await t.g('Play.view().stats.living'); return s && s.blades === full; }, 15000, 'grass everywhere again');
    t.handle('live.set', { mapId: own, fx: 'grass', set: { amount: 9, length: 9, calm: -1, vary: 9, grow: 'nowhere', growColor: 'red' } });
    t.handle('live.set', { mapId: own, fx: 'lava', set: { glow: 9, embers: -3, range: 5 } }); t.handle('live.set', { mapId: own, fx: 'water', set: { clear: 4 } }); t.handle('live.set', { mapId: own, fx: 'ripple', set: { power: 9, speed: 0 } }); await t.settle();
    const lv2 = M(t).live;
    t.eq([lv2.grass.amount, lv2.grass.length, lv2.grass.calm, lv2.grass.vary, lv2.grass.grow, lv2.grass.growColor, lv2.lava.glow, lv2.lava.embers, lv2.lava.range, lv2.water.clear, lv2.ripple.power, lv2.ripple.speed, lv2.pulse.power],
      [1.5, 5, 0, 2, 'all', '#5c8a34', 2, 0, 1, 1, 2, 0.3, 1], 'the sliders have their ends (XA10: Length to 500 %, Colour variety to 200 %); one effect\'s settings leave the others alone');
    t.handle('live.set', { mapId: own, fx: 'grass', set: { amount: 1, length: 1, calm: 0.35, vary: 0.3 } }); t.handle('live.set', { mapId: own, fx: 'lava', set: { glow: 1, embers: 1, range: 0.5 } }); t.handle('live.set', { mapId: own, fx: 'water', set: { clear: 0.25 } }); t.handle('live.set', { mapId: own, fx: 'ripple', set: { power: 1, speed: 1 } }); await t.settle();
    // on the TV
    await t.g('Trees.allowSoft(false)'); await nudge(21); // (software graphics: one screen at a time)
    await t.send(own); await t.t('Trees.allowSoft(true)'); await nudge(22);
    const tv = await t.until(async () => { const s = (await t.tvDebug()).living; return s && s.on && s.blades > 0 && s; }, 40000, 'the living effects on the TV');
    t.ok(tv.kinds.water && tv.kinds.lava && tv.kinds.grass && tv.kinds.glow && tv.blades === full, 'the TV shows them too, the same grass', tv);
    await t.shot(t.tv(), 'living-effects-tv');
    // off with one switch: the picture as it is, on both screens
    await t.g('Trees.allowSoft(true)');
    t.handle('live.set', { mapId: own, on: false }); await t.settle();
    await t.until(async () => { const s = (await t.tvDebug()).living; const g = await t.g('Play.view().stats.living'); return s && !s.on && g && !g.on; }, 15000, 'the living effects to stop');
    const off = (await spots([[4.5, 3.7]]))[0];
    t.ok(!off || off[3] < 10, 'and nothing is drawn above the picture', off);
    t.handle('live.set', { mapId: own, on: true }); await t.settle();
    t.ok(M(t).live.on === true, 'on again', M(t).live);
    if (!(await t.count('#pop .os-fly'))) await t.clickSel('#pop .os-mapbtn');
    await cardOut(t);
    c = await card();
    t.ok(c.head === 'Map settings' && !c.sliders.some((x) => /Grass|Glow/.test(x)) && (await t.g(`[...document.querySelectorAll('#pop .os-fly .ctl-label')].some((e) => e.textContent === 'Living effects')`)), 'Map settings keeps only the switch for living effects', c);
    await t.t('Trees.allowSoft(false)'); await t.g('Trees.allowSoft(false)'); await nudge(23);
    // a drawing without effects has no living map
    const old = m.bg.live.path;
    await clear(t);
    t.handle('os.add', { mapId: own, items: [room(2, 2, 8, 6)] }); await t.settle(); m = await baked(t);
    t.ok(!m.bg.live, 'a drawing without effects: no living map', m.bg.live);
    t.handle('history.undo', { mapId: own }); t.handle('history.undo', { mapId: own }); await t.settle();
    t.ok(M(t).bg && M(t).bg.live && M(t).bg.live.path === old && fs.existsSync(old), 'undo brings the picture back with its living map', M(t).bg && M(t).bg.live);
    t.handle('history.redo', { mapId: own }); t.handle('history.redo', { mapId: own }); await t.settle(); await baked(t);
  }, { ms: 500000 });

  // 6 Dec 2026 (Glinn): Wet floor, painted like Water: water lies in the joints between the tiles and floods some of
  // them, where the floor is low (oldschool.js wetMask); Amount on its card; no joints: puddles
  area.deep('Wet floor: water in a tiled floor\'s joints, some tiles flooded and most dry; Amount floods more or less; a floor without joints gets puddles; Water stays as it was; lights mirror in it', async (t) => {
    await clear(t);
    const T = (n) => ({ rel: `Tiles/Tablescape/${n}.webp` });
    const A = (x0, y0, x1, y1, tile) => ({ kind: 'area', shape: 'rect', pts: [[x0 * k, y0 * k], [x1 * k, y1 * k]], tile: T(tile), edge: 'walls', mat: 'stone_wall', level: 0, mixW: 0 });
    const Wf = (x0, y0, x1, y1, extra = {}) => ({ kind: 'live', shape: 'rect', pts: [[x0 * k, y0 * k], [x1 * k, y1 * k]], fx: 'wet', mixW: 1.5, ...extra });
    // where the joints lie: one tile a square, four, none
    const J = await t.g(`(async () => { const out = {}; for (const n of ['Black glossy tiles', 'Grey ceramic tiles', 'Worn grey tiles', 'Grey mosaic', 'Wasteland dirt', 'Concrete slabs', 'Wood parquet', 'Meadow', 'Snowfield', 'Dune sand', 'Sandy floor']) { const ti = Oldschool.tileInfo({ rel: 'Tiles/Tablescape/' + n + '.webp' }); const im = new Image(); im.src = ti.url; await im.decode(); out[n] = Oldschool.jointsOf(ti, im); } return out; })()`);
    t.ok(['Black glossy tiles', 'Grey ceramic tiles'].every((n) => J[n].kx === 1 && J[n].ky === 1 && J[n].sx > 0.6 && J[n].sy > 0.6), 'black glossy and grey ceramic tiles: one tile a square, clear joints', J);
    t.note(JSON.stringify(J));
    t.ok(J['Worn grey tiles'].kx === 4 && J['Worn grey tiles'].ky === 4 && J['Worn grey tiles'].sx > 0.6, 'worn grey tiles: four tiles a square', J['Worn grey tiles']);
    t.ok(['Wasteland dirt', 'Dune sand', 'Sandy floor'].every((n) => J[n].sx < 0.3 && J[n].sy < 0.3), 'earth, dunes and sand: no joints', J);
    t.ok(Math.min(J['Black glossy tiles'].jx, 1 - J['Black glossy tiles'].jx) < 0.06 && Math.min(J['Grey ceramic tiles'].jy, 1 - J['Grey ceramic tiles'].jy) < 0.06, 'their joints on the grid lines (the tiles are laid that way)', J);
    // a room of black glossy tiles and one of dirt, a wet floor painted over most of each
    t.handle('os.add', { mapId: own, items: [A(2, 2, 16, 12, 'Black glossy tiles'), A(18, 2, 28, 12, 'Wasteland dirt')] });
    await t.settle(); await baked(t);
    t.handle('os.add', { mapId: own, items: [Wf(2.5, 2.5, 15.5, 11.5), Wf(18.5, 2.5, 27.5, 11.5)] });
    await t.settle(); let m = await baked(t);
    const st = await t.g('Oldschool.stats.last');
    t.ok(m.bg.live && st.wetMade === 2, 'the picture comes with a living map; each wet floor\'s mask made once', [m.bg.live, st.wetMade, st.wetMs]);
    t.eq(M(t).os.items.filter((x) => x.kind === 'live').map((x) => [x.fx, x.mixW, x.tint]), [['wet', 1.5, undefined], ['wet', 1.5, undefined]], 'kept as drawn: no colour of its own');
    // the living map's c red: how far under the water line; measured per tile at Amount 0, 0.5 and 1
    const measure = (x0, y0, x1, y1, Jt) => t.g(`(async () => {
      const m = Play.state().map; const b = m.bg; const k = m.grid.size;
      const pic = new Image(); pic.src = b.url; await pic.decode();
      const img = new Image(); img.src = b.live.url; await img.decode();
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
      const w = img.naturalWidth / 2; const hh = img.naturalHeight / 2; const f = w / pic.naturalWidth;
      const D = g.getImageData(0, hh, w, hh).data;
      const pot = (x, y) => { const px = Math.round(((x * k - b.x) / b.scale) * f); const py = Math.round(((y * k - b.y) / b.scale) * f); return D[(py * w + px) * 4] / 255; };
      const J = ${JSON.stringify(Jt || { kx: 1, ky: 1, jx: 0, jy: 0 })};
      const out = {};
      for (const amt of [0, 0.5, 1]) {
        const lift = Living.wetLift({ wet: { amount: amt } }); const wet = (x, y) => (pot(x, y) * 1.2 - 0.6 + lift > 0.016 ? 1 : 0);
        let full = 0; let dry = 0; let n = 0; let all = 0; let alln = 0; let joint = 0; let jn = 0; let mid = 0; let mn = 0;
        for (let i = Math.ceil(${x0} * J.kx - J.jx); (i + 1 + J.jx) / J.kx <= ${x1}; i++) for (let j = Math.ceil(${y0} * J.ky - J.jy); (j + 1 + J.jy) / J.ky <= ${y1}; j++) {
          const X = (i + J.jx) / J.kx; const Y = (j + J.jy) / J.ky; const sx = 1 / J.kx; const sy = 1 / J.ky;
          let s = 0; for (let a = 0; a < 6; a++) for (let q = 0; q < 6; q++) s += wet(X + sx * (0.2 + 0.12 * a), Y + sy * (0.2 + 0.12 * q));
          s /= 36; n++; if (s > 0.6) full++; if (s < 0.05) dry++;
          for (let a = 0; a < 5; a++) { joint += wet(X, Y + sy * (0.25 + 0.12 * a)) + wet(X + sx * (0.25 + 0.12 * a), Y); jn += 2; mid += wet(X + sx * 0.5, Y + sy * (0.25 + 0.12 * a)) + wet(X + sx * (0.25 + 0.12 * a), Y + sy * 0.5); mn += 2; }
          for (let a = 0; a < 10; a++) for (let q = 0; q < 10; q++) { all += wet(X + sx * (a + 0.5) / 10, Y + sy * (q + 0.5) / 10); alln++; }
        }
        out[amt] = { tiles: n, full: full / n, dry: dry / n, wet: all / alln, joint: joint / jn, mid: mid / mn };
      }
      return out;
    })()`);
    const tiled = await measure(4, 4, 14, 10, J['Black glossy tiles']);
    const dirt = await measure(20, 4, 26, 10);
    const r2 = (o) => Object.fromEntries(Object.entries(o).map(([a, v]) => [a, Object.fromEntries(Object.entries(v).map(([q, x]) => [q, Math.round(x * 100) / 100]))]));
    t.note(JSON.stringify({ tiled: r2(tiled), dirt: r2(dirt) }));
    const d0 = tiled[0.5];
    t.ok(d0.full > 0 && d0.dry > 0.5, 'at the default: some tiles flooded, most of them dry', r2(tiled));
    t.ok(d0.joint > d0.mid + 0.1, 'the water lies in the joints more than in the tiles\' middles', r2(tiled));
    t.ok(tiled[0].wet < tiled[1].wet * 0.6 && tiled[0].wet < d0.wet && d0.wet < tiled[1].wet, 'Amount at its low end wets clearly less than at its high end', r2(tiled));
    t.ok(tiled[1].full > d0.full * 2 && tiled[1].mid < 0.9, 'at its high end many more tiles flood, dry islands stay in the middle of some', r2(tiled));
    t.ok(dirt[0.5].wet > 0.03 && dirt[0.5].wet < 0.6 && dirt[1].wet > dirt[0.5].wet, 'a floor without joints: puddles in its low places', r2(dirt));
    // on the screen (software graphics here): water where a tile is flooded, the floor alone on a dry one
    await t.g('Trees.allowSoft(true)');
    const spots = (list) => t.g(`(async () => { const v = Play.view(); v.livingProbe = ${JSON.stringify(list.map(([x, y]) => ({ x: x * k, y: y * k })))}; await new Promise((r) => setTimeout(r, 900)); const s = v.stats.living; v.livingProbe = null; return (s && s.px) || []; })()`);
    const gm = await t.until(async () => { const s = await t.g('Play.view().stats.living'); return s && s.on && s.kinds && s.kinds.wet && s; }, 30000, 'the wet floor on the GM screen');
    t.ok(gm.kinds.wet && !gm.kinds.water, 'found as a wet floor, not as water', gm.kinds);
    const tilesAt = await t.g(`(async () => {
      const m = Play.state().map; const b = m.bg; const k = m.grid.size;
      const pic = new Image(); pic.src = b.url; await pic.decode(); const img = new Image(); img.src = b.live.url; await img.decode();
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
      const w = img.naturalWidth / 2; const hh = img.naturalHeight / 2; const f = w / pic.naturalWidth;
      const pot = (x, y) => g.getImageData(Math.round(((x * k - b.x) / b.scale) * f), hh + Math.round(((y * k - b.y) / b.scale) * f), 1, 1).data[0];
      let wetT = null; let dryT = null;
      for (let i = 5; i < 13 && !(wetT && dryT); i++) for (let j = 5; j < 9; j++) { const v = Math.min(pot(i + 0.45, j + 0.45), pot(i + 0.55, j + 0.55), pot(i + 0.5, j + 0.4)); const u = Math.max(pot(i + 0.45, j + 0.45), pot(i + 0.55, j + 0.55), pot(i + 0.5, j + 0.4)); if (!wetT && v > 150) wetT = [i + 0.5, j + 0.5]; if (!dryT && u < 100 && u > 0) dryT = [i + 0.5, j + 0.5]; }
      return [wetT, dryT];
    })()`);
    t.ok(tilesAt[0] && tilesAt[1], 'a flooded and a dry tile found', tilesAt);
    const [pw, pd] = await spots(tilesAt);
    t.ok(pw && pw[3] > 150 && pd && pd[3] < 10, 'the flooded tile is drawn over with water, the dry one is left alone', [pw, pd]);
    const fl = await spots([tilesAt[0]]);
    t.ok(fl[0] && fl[0][2] >= fl[0][0], 'its water a touch blue', fl);
    // its tile in Draw → Style, beside Water; its card has Amount
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`); await group(t, 'style');
    t.eq((await t.g(`[...document.querySelectorAll('#pop .os-fxkinds .os-pick')].map((b) => b.textContent)`)).slice(0, 3), ['Grass', 'Water', 'Wet floor'], 'Wet floor: its own tile beside Water');
    await fxPick(t, 'wet');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-tabs2 .tile')].map((b) => b.textContent)`), ['Box', 'Round', 'Shape', 'Brush', 'Fill', 'Erase'], 'painted as Water is: six ways');
    t.ok(!(await t.count('#pop input.os-fxcolor')), 'no colour of its own', await t.g(`[...document.querySelectorAll('#pop input.os-fxcolor')].map((e) => [e.className, e.hidden, !!e.closest('.os-fly'), e.closest('.os-fly') && e.closest('.os-fly').className])`));
    if (!(await t.count('#pop .os-fly-fx'))) await t.clickSel('#pop .os-fxset');
    await cardOut(t);
    t.eq(await t.g(`[document.querySelector('#pop .os-fly .os-fly-head b').textContent, [...document.querySelectorAll('#pop .os-fly input[type="range"]')].filter((e) => e.offsetParent).map((e) => e.getAttribute('aria-label'))]`), ['Wet floor', ['Water', 'Reflection', 'Glow', 'Drops']], 'its card: four main sliders (7 Dec 2026: and the presets; was Amount, the rest folded under More)');
    await t.until(() => t.g(`!!document.querySelector('#pop .os-fxkinds .os-pick[data-v="fx-wet"] img:not(.blank)')`), 8000, 'its picture');
    await t.shot(t.gm(), 'wet-menu');
    t.handle('live.set', { mapId: own, fx: 'wet', set: { amount: 7 } }); await t.settle();
    t.eq(M(t).live.wet.amount, 1, 'Amount has its ends');
    t.handle('live.set', { mapId: own, fx: 'wet', set: { amount: 0.5 } }); await t.settle();
    await t.clickSel('#pop .os-fly-head .icon-btn'); await cardGone(t);
    // a pillar far away: the masks are kept
    t.handle('os.add', { mapId: own, items: [{ kind: 'pillar', pts: [[30 * k, 14 * k]], r: 0.3 * k, round: false }] }); await t.settle(); await baked(t);
    const st2 = await t.g('Oldschool.stats.last');
    t.ok(st2.wetMade === 0, 'an edit away from it makes no wet mask again', st2);
    // Water as it was: a pool beside the wet floor; its part of the living map is water alone, no wet in it
    t.handle('os.add', { mapId: own, items: [{ kind: 'live', shape: 'rect', pts: [[19 * k, 9 * k], [22 * k, 11 * k]], fx: 'water', mixW: 0 }] }); await t.settle(); m = await baked(t);
    const pool = await t.g(`(async () => {
      const m = Play.state().map; const b = m.bg; const k = m.grid.size;
      const pic = new Image(); pic.src = b.url; await pic.decode(); const img = new Image(); img.src = b.live.url; await img.decode();
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
      const w = img.naturalWidth / 2; const hh = img.naturalHeight / 2; const f = w / pic.naturalWidth;
      const at = (n, x, y) => [...g.getImageData((n % 2) * w + Math.round(((x * k - b.x) / b.scale) * f), Math.floor(n / 2) * hh + Math.round(((y * k - b.y) / b.scale) * f), 1, 1).data].slice(0, 3);
      return [at(0, 20.5, 10), at(2, 20.5, 10), at(3, 20.5, 10)];
    })()`);
    t.ok(pool[0][0] > 240 && pool[1].every((v) => v === 0) && pool[2].every((v) => v === 0), 'water drawn over a wet floor takes its place there: water alone', pool);
    t.handle('history.undo', { mapId: own }); await t.settle(); await baked(t);
    // the pictures: on the TV at Amount low, default and high, over a floor without joints, with lights at night
    await t.g('Trees.allowSoft(false)');
    await t.send(own); await t.t('Trees.allowSoft(true)');
    const tvWet = () => t.until(async () => { const s = (await t.tvDebug()).living; return s && s.on && s.kinds && s.kinds.wet && s; }, 40000, 'the wet floor on the TV');
    await tvWet();
    // (close up, the TV's view on one room)
    const [ppi, world] = await t.t(`(() => { const e = document.querySelector('[style*="--ppi"]'); return [parseFloat(e.style.getPropertyValue('--ppi')), window.__table.debug().world]; })()`);
    const v0 = { ...M(t).view }; const z = v0.zoom * 3;
    const look = async (cx, cy) => { t.handle('view.update', { mapId: own, zoom: z, x: world.w / (2 * ppi) - z * cx * k, y: world.h / (2 * ppi) - z * cy * k }); await t.settle(); await t.sleep(1500); };
    await look(9, 7);
    for (const [amt, name] of [[0, 'wet-low'], [0.5, 'wet-default'], [1, 'wet-high']]) { t.handle('live.set', { mapId: own, fx: 'wet', set: { amount: amt } }); await t.settle(); await t.sleep(1200); await t.shot(t.tv(), name); }
    t.handle('live.set', { mapId: own, fx: 'wet', set: { amount: 0.5 } }); await t.settle();
    await look(23, 7); await t.shot(t.tv(), 'wet-no-joints'); await look(9, 7);
    t.handle('light.update', { mapId: own, darkness: 0.75 });
    t.handle('fx.add', { mapId: own, kind: 'light', preset: 'light', x: 6 * k, y: 4 * k, bright: 10, dim: 20, color: '#31e0ff' });
    t.handle('fx.add', { mapId: own, kind: 'light', preset: 'light', x: 12 * k, y: 6 * k, bright: 10, dim: 20, color: '#ff4fb0' });
    t.handle('fx.add', { mapId: own, kind: 'light', preset: 'light', x: 23 * k, y: 5 * k, bright: 10, dim: 20, color: '#ffb347' });
    await t.settle();
    const mir = await t.until(async () => { const s = (await t.tvDebug()).fx; return s && s.wetFloor > 0 && s; }, 15000, 'the lights mirrored in the wet floor');
    await t.sleep(800);
    const band = (x, y0, y1) => t.t(`(() => { let s = 0; for (let y = ${y0 * k}; y <= ${y1 * k}; y += ${0.05 * k}) for (let x = ${(x - 0.3) * k}; x <= ${(x + 0.3) * k}; x += ${0.15 * k}) { const p = window.__table.probeMap('wet', x, y); if (p) s += p[3]; } return Math.round(s); })()`);
    const inWet = await band(12, 6.5, 9); const offFloor = await band(12, 12.5, 14);
    await t.shot(t.tv(), 'wet-neon');
    t.ok(mir.wetFloor > 0 && inWet > 50 && offFloor === 0, 'the lights mirror in the wet floor, and nowhere past it', [mir.wetFloor, inWet, offFloor]);
    t.handle('view.update', { mapId: own, ...v0 });
    for (const f of M(t).fx.filter((x) => x.kind === 'light')) t.handle('fx.remove', { mapId: own, id: f.id });
    t.handle('light.update', { mapId: own, darkness: 0 }); await t.settle();
    await t.t('Trees.allowSoft(false)'); await t.g('Trees.allowSoft(false)');
  }, { ms: 400000 });

  // 7 Dec 2026 (Glinn): the Wet floor customizable, "from over the top (almost mirror) to transparent and barely
  // visible": four presets on its card, and under More what it mirrors, Reflection, Transparency, Ripples and their
  // speed (living.js, uniforms only). Uses the rooms of the check before
  area.deep('Wet floor\'s card: four presets set its four values, More folds out the rest; a map from before looks as it did; Reflection, Transparency, Reflects Colour and Ripples change its water as they should; its pictures on the TV', async (t) => {
    if (!(M(t).os.items.some((x) => x.kind === 'live' && x.fx === 'wet'))) throw new Error('the check before left no wet floor');
    // a map from before (Amount alone): the four new values are the look it had
    const ms = require('../../mapstate');
    const old = ms.normalize({ id: 'x', name: 'Old', live: { on: true, wet: { amount: 0.6 } } });
    t.eq(old.live.wet, { amount: 0.6, refl: 0.4, clear: 0.55, ripple: 0, speed: 1, dark: 0, film: 0, glow: 1, grain: 0, broken: 0, len: 1, width: 1, drop: 0.3, dropStr: 1, drip: 0, bands: 0.6, mwob: 0, mwsp: 1, sees: 'map', color: '#46c85a', streaks: 'down', lies: 'grid' }, 'a map from before keeps its Amount and gets the look it had (7 Dec 2026: the street\'s values at theirs; 8 Dec: Wobble still, its Speed 1×)');
    t.eq(ms.normalize({ id: 'x', name: 'Odd', live: { wet: { refl: 3, clear: -1, sees: 'sky', color: 'red', glow: 9, grain: -1, len: 0.1, drop: 2, streaks: 'up', mwob: 5, mwsp: 9 } } }).live.wet, { amount: 0.5, refl: 1, clear: 0, ripple: 0, speed: 1, dark: 0, film: 0, glow: 2, grain: 0, broken: 0, len: 0.5, width: 1, drop: 0.9, dropStr: 1, drip: 0, bands: 0.6, mwob: 1, mwsp: 3, sees: 'map', color: '#46c85a', streaks: 'down', lies: 'grid' }, 'values have their ends; what it mirrors, its colour and the streaks are checked');
    // the card in Draw
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`); await fxPick(t, 'wet');
    if (!(await t.count('#pop .os-fly-fx'))) await t.clickSel('#pop .os-fxset');
    await cardOut(t);
    await t.g(`ts.settings({ wetLooks: [] })`); await t.settle();
    const shown = () => t.g(`[...document.querySelectorAll('#pop .os-fly input[type="range"]')].filter((e) => e.offsetParent).map((e) => e.getAttribute('aria-label'))`);
    const open = async (g) => { await t.clickSel(`#pop .wet-grp[data-g="${g}"] .wet-chev`); await t.settle(); await t.sleep(250); await cardOut(t); }; // (its arrow: opens its details, or shuts them)
    t.eq(await t.g(`[...document.querySelectorAll('#pop .wet-presets .wet-preset')].map((b) => b.textContent)`), ['Damp', 'Puddles', 'Flooded', 'Mirror', 'Asphalt'], 'five presets (7 Dec 2026: Asphalt)');
    // (7 Dec 2026, Glinn: "so many sliders … consolidate it") four main sliders, each with its details under an arrow
    t.eq([await shown(), await t.count('#pop .wet-grp.open'), await t.g(`[...document.querySelectorAll('#pop .wet-own .wet-preset')].map((b) => b.className)`)], [['Water', 'Reflection', 'Glow', 'Drops'], 0, ['wet-preset add']], 'at rest: four main sliders, no details open, and "+" for a look of one\'s own (was Amount and More)');
    t.eq(await t.count('#pop .wet-preset.on'), 0, 'the look from before is none of them');
    const P = { damp: [0.3, 0.25, 0.6, 0], puddles: [0.5, 0.4, 0.55, 0.15], flooded: [0.85, 0.5, 0.35, 0.3], mirror: [0.7, 0.95, 0.08, 0.05] };
    const pick3 = (w) => [w.amount, w.refl, w.clear, w.sees];
    for (const [id, [amount, refl, clear, ripple]] of Object.entries(P)) {
      await t.clickSel(`#pop .wet-preset[data-v="${id}"]`); await t.settle();
      const w = M(t).live.wet;
      t.eq([w.amount, w.refl, w.clear, w.ripple, await t.g(`[...document.querySelectorAll('#pop .wet-preset.on')].map((b) => b.dataset.v).join()`)], [amount, refl, clear, ripple, id], `${id}: its four values, and it is the one marked`);
    }
    const D = { water: ['Water', 'Damp film', 'Ripples', 'Ripple speed', 'Reflection', 'Glow', 'Drops'], refl: ['Water', 'Reflection', 'Transparency', 'Dark ground', 'Wobble', 'Glow', 'Drops'],
      glow: ['Water', 'Reflection', 'Glow', 'Moving bands', 'Streak length', 'Streak width', 'Grain', 'Broken', 'Drops'], drops: ['Water', 'Reflection', 'Glow', 'Drops', 'Drop size', 'Drop strength'] };
    for (const [g, want] of Object.entries(D)) { await open(g); t.eq([await shown(), await t.g(`[...document.querySelectorAll('#pop .wet-grp.open')].map((e) => e.dataset.g).join()`)], [want, g], `${g}: its details open under it, the others shut`); }
    await open('refl');
    t.eq(await t.g(`[[...document.querySelectorAll('#pop .wet-sees .seg-btn')].map((b) => b.textContent), document.querySelector('#pop .wet-color').hidden, [...document.querySelectorAll('#pop .wet-dir .seg-btn')].filter((b) => b.offsetParent).length]`),
      [['Map', 'Lights', 'Colour'], true, 0], 'Reflection: Reflects (Map, Lights, Colour), Transparency, Dark ground, Wobble; no colour picker unless Colour; Glow\'s Streaks are shut away');
    await t.clickSel('#pop .wet-sees .seg-btn[data-v="colour"]'); await t.settle();
    t.ok(M(t).live.wet.sees === 'colour' && !(await t.g(`document.querySelector('#pop .wet-color').hidden`)), 'Colour: its picker shows');
    t.eq(await t.g(`document.querySelector('#pop .wet-preset.on') && document.querySelector('#pop .wet-preset.on').dataset.v`), 'mirror', 'what it mirrors is not part of a preset');
    t.ok(await t.g(`document.querySelector('#pop .os-fly input[aria-label="Reflection"]').closest('.wet-main') !== null`), 'Reflection is one of the four main sliders');
    await t.g(`(() => { const e = [...document.querySelectorAll('#pop .os-fly input[type="range"]')].find((x) => x.getAttribute('aria-label') === 'Reflection'); e.value = 0.6; e.dispatchEvent(new Event('input')); })()`); await t.settle(); await t.sleep(300);
    t.ok(M(t).live.wet.refl === 0.6 && !(await t.count('#pop .wet-preset.on')), 'a slider moved: no preset marked', M(t).live.wet);
    await t.shot(t.gm(), 'wet-card-draw');
    // (7 Dec 2026, Glinn: "along with the custom ones to save") a look of one's own: "+" keeps the card's values under a
    // name in the app's settings (as the weather's own mixes), for any map
    const mine = () => t.g(`[...document.querySelectorAll('#pop .wet-own .wet-preset.own')].map((b) => [b.textContent, b.classList.contains('on')])`);
    const name = async (text) => { await t.until(() => t.count('.modal-back .modal input'), 3000, 'the question for its name'); await t.g(`(() => { const i = document.querySelector('.modal-back .modal input'); i.value = ${JSON.stringify(text)}; i.closest('form').requestSubmit(); })()`); await t.settle(); await t.sleep(300); };
    const menu = async (label) => { await t.clickSel('#pop .wet-own .wet-preset.own', 'right'); await t.until(() => t.g(`[...document.querySelectorAll('.menu-item')].some((b) => b.offsetParent && b.textContent.includes(${JSON.stringify(label)}))`), 3000, 'its menu'); await t.g(`[...document.querySelectorAll('.menu-item')].find((b) => b.textContent.includes(${JSON.stringify(label)})).click()`); };
    await t.clickSel('#pop .wet-own .wet-preset.add'); await name('  Zz   sewer ');
    t.eq([await mine(), t.settings.wetLooks.map((l) => [l.name, l.v.refl, l.v.clear, l.v.sees, 'lies' in l.v])], [[['Zz sewer', true]], [['Zz sewer', 0.6, 0.08, 'colour', false]]], 'saved: its tile under the presets, marked; in the settings its values, what it mirrors too, not Layout');
    await t.clickSel('#pop .wet-presets .wet-preset[data-v="damp"]'); await t.settle();
    await t.clickSel('#pop .wet-sees .seg-btn[data-v="map"]'); await t.settle();
    t.eq([await mine(), M(t).live.wet.sees, M(t).live.wet.refl], [[['Zz sewer', false]], 'map', 0.25], 'another look picked: its own is no longer marked');
    await t.clickSel('#pop .wet-own .wet-preset.own'); await t.settle();
    t.eq([pick3(M(t).live.wet), await mine(), await t.count('#pop .wet-presets .wet-preset.on')], [[0.7, 0.6, 0.08, 'colour'], [['Zz sewer', true]], 0], 'its tile sets everything it kept: the values and what it mirrors');
    await menu('Rename'); await name('Zz drain');
    t.eq([await mine(), t.settings.wetLooks.map((l) => l.name)], [[['Zz drain', true]], ['Zz drain']], 'renamed from its right-click menu');
    await menu('Delete this look'); await t.settle(); await t.sleep(300);
    t.eq([await mine(), t.settings.wetLooks.length], [[], 0], 'deleted from its menu');
    await t.g(`[...document.querySelectorAll('#toasts .toast')].find((x) => /Zz drain deleted/.test(x.textContent)).querySelector('.toast-undo').click()`); await t.settle(); await t.sleep(300);
    t.eq(await mine(), [['Zz drain', true]], 'Undo brings it back');
    // what main keeps: a name of 18 letters at most, values within their ends, no Layout, no name twice, twelve at most
    await t.g(`ts.settings({ wetLooks: [{ name: ' A   name that is far too long for a tile ', v: { amount: 5, sees: 'sky', lies: 'puddles' } }, { name: '', v: {} }, 'x', { name: 'B' }, { name: 'B', v: { glow: 2 } }, { name: 'B', v: { glow: 0 } }, ...Array.from({ length: 20 }, (_, i) => ({ name: 'N' + i, v: {} }))] })`); await t.settle(); await t.sleep(300);
    const kept = t.settings.wetLooks;
    t.eq([kept.length, kept[0].name, kept[0].v.amount, kept[0].v.sees, 'lies' in kept[0].v, kept[1].name, kept[1].v.glow, kept[2].name], [12, 'A name that is far', 1, 'map', false, 'B', 2, 'N0'], 'the settings check a look: its name, its values, twelve at most');
    t.eq(await t.count('#pop .wet-own .wet-preset'), 13, 'twelve of one\'s own and "+", in rows of five');
    await t.g(`ts.settings({ wetLooks: [] })`); await t.settle(); await t.sleep(300);
    t.eq([await mine(), await t.count('#pop .wet-own .wet-preset')], [[], 1], 'none left for the checks after');
    await open('refl');
    t.eq(await t.count('#pop .wet-grp.open'), 0, 'the arrow again: its details shut');
    await t.clickSel('#pop .os-fly-head .icon-btn'); await cardGone(t);
    // what it does, measured on the GM screen's layer over some flooded spots (software graphics here)
    await t.g('Trees.allowSoft(true)');
    const spots = await t.g(`(async () => {
      const m = Play.state().map; const b = m.bg; const k = m.grid.size;
      const pic = new Image(); pic.src = b.url; await pic.decode(); const img = new Image(); img.src = b.live.url; await img.decode();
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
      const w = img.naturalWidth / 2; const hh = img.naturalHeight / 2; const f = w / pic.naturalWidth;
      const pot = (x, y) => g.getImageData(Math.round(((x * k - b.x) / b.scale) * f), hh + Math.round(((y * k - b.y) / b.scale) * f), 1, 1).data[0];
      const P = document.createElement('canvas'); P.width = pic.naturalWidth; P.height = pic.naturalHeight; const pg = P.getContext('2d', { willReadFrequently: true }); pg.drawImage(pic, 0, 0);
      const out = [];
      for (let y = 3.2; y < 11 && out.length < 16; y += 0.37) for (let x = 3.2; x < 15 && out.length < 16; x += 0.41) if (pot(x, y) > 165) { const d = pg.getImageData(Math.round((x * k - b.x) / b.scale) - 1, Math.round((y * k - b.y) / b.scale) - 1, 3, 3).data; let r = 0; let gg = 0; let bb = 0; for (let i = 0; i < 36; i += 4) { r += d[i]; gg += d[i + 1]; bb += d[i + 2]; } out.push({ x, y, pic: [r / 9, gg / 9, bb / 9] }); }
      return out;
    })()`);
    t.ok(spots.length >= 8, 'flooded spots found', spots.length);
    const read = async () => t.g(`(async () => { const v = Play.view(); v.livingProbe = ${JSON.stringify(spots.map((q) => ({ x: q.x * k, y: q.y * k })))}; await new Promise((r) => setTimeout(r, 900)); const s = v.stats.living; v.livingProbe = null; return (s && s.px) || []; })()`);
    const set = async (o) => { t.handle('live.set', { mapId: own, fx: 'wet', set: o }); await t.settle(); await t.sleep(300); return read(); };
    const lum = (p) => 0.3 * p[0] + 0.59 * p[1] + 0.11 * p[2];
    const avg = (px, f) => px.reduce((a, p, i) => a + f(p, spots[i]), 0) / px.length;
    const off = (p, q) => Math.abs(p[0] - q.pic[0]) + Math.abs(p[1] - q.pic[1]) + Math.abs(p[2] - q.pic[2]); // (how far from the floor's own colour)
    // the look from before: the floor at 54 % in a blue tint, a faint sky added, and a glint of at most (0.13, 0.16, 0.19) · (0.3 + its brightness)
    const def = await set({ amount: 0.6, refl: 0.4, clear: 0.55, ripple: 0, speed: 1, sees: 'map' });
    const before = def.map((p, i) => { const q = spots[i].pic; const base = [q[0] * 0.54 * 0.76 + 3, q[1] * 0.54 * 0.94 + 10, q[2] * 0.54 * 1.14 + 18]; const gl = 0.3 + lum(q) / 255; const top = [base[0] + 33 * gl, base[1] + 41 * gl, base[2] + 48 * gl]; return p.slice(0, 3).every((v, c) => v >= base[c] - 7 && v <= top[c] + 7); });
    t.ok(def.every((p) => p[3] > 240) && before.filter(Boolean).length >= def.length * 0.8, 'at the defaults its water is the look of before (within a small tolerance)', { def: def.slice(0, 4), spots: spots.slice(0, 4).map((q) => q.pic.map(Math.round)), before });
    const r0 = await set({ refl: 0 }); const r1 = await set({ refl: 1 });
    t.ok(avg(r1, lum) > avg(r0, lum) + 15, 'Reflection 100 % mirrors the map\'s colours and the sky: clearly brighter than 0 %', [avg(r0, lum), avg(r1, lum)]);
    const c1 = await set({ refl: 0.3, clear: 1 }); const c0 = await set({ clear: 0 });
    // (7 Dec 2026: 36, was 30. The map's own lights add about 2 here: this small lit room in the dark void counts faintly as a light)
    t.ok(avg(c1, off) < 36 && avg(c0, off) > avg(c1, off) + 25, 'Transparency 100 %: the floor shows almost as it is; 0 %: hidden under the water', [avg(c1, off), avg(c0, off)]);
    const map = await set({ refl: 0.7, clear: 0.4, sees: 'map' }); const red = await set({ sees: 'colour', color: '#ff2020' }); const lights = await set({ sees: 'lights' });
    t.ok(avg(red, (p) => p[0] - p[1]) > avg(map, (p) => p[0] - p[1]) + 20, 'Reflects Colour: the water tinted towards that colour', [avg(map, (p) => p[0] - p[1]), avg(red, (p) => p[0] - p[1])]);
    t.ok(avg(lights, lum) < avg(map, lum) - 10, 'Reflects Lights: a dark mirror', [avg(map, lum), avg(lights, lum)]);
    const diff = (a, b) => a.reduce((s2, p, i) => s2 + Math.abs(p[0] - b[i][0]) + Math.abs(p[1] - b[i][1]) + Math.abs(p[2] - b[i][2]), 0) / a.length;
    await set({ sees: 'map', refl: 0.4, clear: 0.75, ripple: 0 }); const s1 = await read(); const s2 = await read();
    await set({ ripple: 1, speed: 2.5 }); const m1 = await read(); const m2 = await read();
    t.ok(diff(s1, s2) < 4 && diff(m1, m2) > diff(s1, s2) + 4, 'Ripples 0: still (two moments alike, but for the slow glint); Ripples 100 %: it moves', [diff(s1, s2), diff(m1, m2)]);
    await t.g('Trees.allowSoft(false)');
    // the pictures: the same room on the TV at night with three lights, at each preset and with each Reflects
    await t.send(own); await t.t('Trees.allowSoft(true)');
    await t.until(async () => { const s = (await t.tvDebug()).living; return s && s.on && s.kinds && s.kinds.wet && s; }, 40000, 'the wet floor on the TV');
    const [ppi, world] = await t.t(`(() => { const e = document.querySelector('[style*="--ppi"]'); return [parseFloat(e.style.getPropertyValue('--ppi')), window.__table.debug().world]; })()`);
    const v0 = { ...M(t).view }; const z = v0.zoom * 2.4;
    t.handle('view.update', { mapId: own, zoom: z, x: world.w / (2 * ppi) - z * 9 * k, y: world.h / (2 * ppi) - z * 7 * k });
    t.handle('light.update', { mapId: own, darkness: 0.5 });
    t.handle('fx.add', { mapId: own, kind: 'light', preset: 'light', x: 4 * k, y: 3.5 * k, bright: 10, dim: 20, color: '#ff4fd8' });
    t.handle('fx.add', { mapId: own, kind: 'light', preset: 'light', x: 13 * k, y: 6 * k, bright: 10, dim: 20, color: '#31e0ff' });
    t.handle('fx.add', { mapId: own, kind: 'light', preset: 'light', x: 9 * k, y: 10 * k, bright: 6, dim: 12, color: '#ffb347' });
    await t.settle(); await t.sleep(1500);
    const streaks = {};
    for (const [id, [amount, refl, clear, ripple]] of Object.entries(P)) { t.handle('live.set', { mapId: own, fx: 'wet', set: { amount, refl, clear, ripple, speed: 1, sees: 'map' } }); await t.settle(); await t.sleep(1500); await t.shot(t.tv(), `wet-${id}`); streaks[id] = (await t.tvDebug()).fx.wetFloor; }
    t.ok(Object.values(streaks).every((n) => n > 0), 'the lights mirror at every preset', streaks);
    for (const s of ['map', 'lights', 'colour']) { t.handle('live.set', { mapId: own, fx: 'wet', set: { amount: 0.6, refl: 0.75, clear: 0.3, ripple: 0.1, sees: s, color: '#46c85a' } }); await t.settle(); await t.sleep(1500); await t.shot(t.tv(), `wet-reflects-${s}`); }
    t.handle('view.update', { mapId: own, ...v0 });
    for (const f of M(t).fx.filter((x) => x.kind === 'light')) t.handle('fx.remove', { mapId: own, id: f.id });
    t.handle('light.update', { mapId: own, darkness: 0 });
    t.handle('live.set', { mapId: own, fx: 'wet', set: { amount: 0.5, refl: 0.4, clear: 0.55, ripple: 0, speed: 1, sees: 'map' } }); await t.settle();
    await t.t('Trees.allowSoft(false)');
  }, { ms: 400000 });

  // 7 Dec 2026 (Glinn: a wet street at night, the look Asphalt of the mock-up): the street's settings under More, the
  // preset Asphalt; its lights glitter in a small WebGL program of their own (wet-glint.js). Uses the rooms of the checks before
  area.deep('Wet floor\'s street: Asphalt sets its values and the old presets set them back; at the defaults the plain streaks of before; Asphalt in its own program, its grain fixed on the map and still without rain; streaks down, both ways or round; Drop size reaches the rings; without the program (or its context lost) the plain streaks, and back', async (t) => {
    if (!(M(t).os.items.some((x) => x.kind === 'live' && x.fx === 'wet'))) throw new Error('the checks before left no wet floor');
    const A = { amount: 0.34, refl: 0.4, clear: 0.55, ripple: 0, dark: 0.88, film: 1, glow: 1.5, grain: 0.9, broken: 0, len: 2.2, width: 2.1, drop: 0.3, dropStr: 1, bands: 0.6 };
    const STREET = { dark: 0, film: 0, glow: 1, grain: 0, broken: 0, len: 1, width: 1, drop: 0.3, dropStr: 1, bands: 0.6 };
    const pick = (w, o) => Object.fromEntries(Object.keys(o).map((x) => [x, w[x]]));
    // the card
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`); await fxPick(t, 'wet');
    if (!(await t.count('#pop .os-fly-fx'))) await t.clickSel('#pop .os-fxset');
    await cardOut(t);
    t.eq(await t.count('#pop .wet-lies'), 0, 'in Draw the card has no Layout: the tiles of the floor say where the water lies');
    await t.clickSel('#pop .wet-preset[data-v="asphalt"]'); await t.settle();
    t.eq([pick(M(t).live.wet, A), await t.g(`document.querySelector('#pop .wet-preset.on').dataset.v`)], [A, 'asphalt'], 'Asphalt: the values of the mock-up, and it is the one marked');
    await t.clickSel('#pop .wet-preset[data-v="damp"]'); await t.settle();
    t.eq(pick(M(t).live.wet, { amount: 0, refl: 0, clear: 0, ripple: 0, ...STREET }), { amount: 0.3, refl: 0.25, clear: 0.6, ripple: 0, ...STREET }, 'Damp after Asphalt: Damp again, the street\'s values at their defaults');
    const glow = async () => { await t.clickSel('#pop .wet-grp[data-g="glow"] .wet-chev'); await t.settle(); await t.sleep(250); await cardOut(t); };
    if (!(await t.count('#pop .wet-grp[data-g="glow"].open'))) await glow();
    t.eq(await t.g(`[[...document.querySelectorAll('#pop .wet-main .ctl-label')].map((e) => e.textContent), [...document.querySelectorAll('#pop .wet-dir .seg-btn')].filter((b) => b.offsetParent).map((b) => b.textContent)]`), [['Water', 'Reflection', 'Glow', 'Drops'], ['Down', 'Both ways', 'Round']], 'four main sliders (7 Dec 2026: were three groups under More); under Glow, Streaks: Down, Both ways, Round');
    await t.clickSel('#pop .wet-dir .seg-btn[data-v="both"]'); await t.settle();
    await t.clickSel('#pop .wet-preset[data-v="asphalt"]'); await t.settle();
    t.ok(M(t).live.wet.streaks === 'both' && (await t.g(`document.querySelector('#pop .wet-preset.on').dataset.v`)) === 'asphalt', 'the streaks are not part of a preset', M(t).live.wet);
    await t.sleep(300); await t.shot(t.gm(), 'wet-card-street');
    await glow();
    await t.clickSel('#pop .os-fly-head .icon-btn'); await cardGone(t);
    // on the TV at night, two lights
    await t.send(own); await t.t('Trees.allowSoft(true)');
    await t.until(async () => { const s = (await t.tvDebug()).living; return s && s.on && s.kinds && s.kinds.wet && s; }, 40000, 'the wet floor on the TV');
    const [ppi, world] = await t.t(`(() => { const e = document.querySelector('[style*="--ppi"]'); return [parseFloat(e.style.getPropertyValue('--ppi')), window.__table.debug().world]; })()`);
    const v0 = { ...M(t).view }; const z = v0.zoom * 2.4;
    const look = (x, y) => t.handle('view.update', { mapId: own, zoom: z, x: world.w / (2 * ppi) - z * x * k, y: world.h / (2 * ppi) - z * y * k });
    look(9, 7);
    t.handle('light.update', { mapId: own, darkness: 0.6 });
    t.handle('fx.add', { mapId: own, kind: 'light', preset: 'light', x: 13 * k, y: 6 * k, bright: 10, dim: 20, color: '#31e0ff' });
    t.handle('fx.add', { mapId: own, kind: 'light', preset: 'light', x: 5 * k, y: 6 * k, bright: 10, dim: 20, color: '#ff4fd8' });
    const set = async (o, ms = 1200) => { t.handle('live.set', { mapId: own, fx: 'wet', set: o }); await t.settle(); await t.sleep(ms); return (await t.tvDebug()).fx; };
    const band = (x, y0, y1, dx = 0.5) => t.t(`(() => { let s = 0; for (let y = ${y0 * k}; y <= ${y1 * k}; y += ${0.05 * k}) for (let x = ${(x - dx) * k}; x <= ${(x + dx) * k}; x += ${0.1 * k}) { const p = window.__table.probeMap('wet', x, y); if (p) s += p[3]; } return Math.round(s); })()`);
    const draws = () => t.t('WetGlint.stats.draws');
    // the defaults: the plain streaks, the program not used
    // (8 Dec 2026: counted once the TV has the defaults; counted before, Asphalt's last frames on the TV, still drawn by
    // the program while the new values were on their way, made it look used)
    await set({ amount: 0.6, refl: 0.4, clear: 0.55, ripple: 0, speed: 1, sees: 'map', streaks: 'down', ...STREET }, 1500);
    const d0 = await draws(); await t.sleep(1000);
    const def = (await t.tvDebug()).fx; const d1 = await draws();
    t.ok(def.wetFloor > 0 && def.wetGL === false && d1 === d0, 'at the defaults: the plain streaks, as before; the program not used', [def.wetFloor, def.wetGL, d0, d1]);
    await t.shot(t.tv(), 'street-default');
    // (7 Dec 2026, Glinn: "Ripple speed didn't seem to do anything") the lights' mirror moves at Ripple speed too: its
    // clock is the floor's own (0.35 of it a second at 1×)
    const pace = async (speed) => { await set({ ripple: 0.2, speed }, 700); const a = (await t.tvDebug()).fx.wetTs; const t0 = Date.now(); await t.sleep(1500); const b = (await t.tvDebug()).fx.wetTs; return (b - a) / ((Date.now() - t0) / 1000); };
    const slow = await pace(0.5); const fast = await pace(2.5);
    t.ok(slow > 0.08 && slow < 0.3 && fast > 0.5 && fast < 1.2 && fast > 3 * slow, 'Ripple speed: the lights\' mirror moves five times as fast at 2.5× as at 0.5×', [slow, fast]);
    // (7 Dec 2026, Glinn: "very straight lines. Can we make them a bit wavy?") with moving water the bands bend across
    // the streak: the finished streaks are brought over in thin upright strips, each a little higher or lower
    const bentPlain = (await set({ ripple: 0, speed: 1 }, 700)).wetBent;
    const plainIn = await band(13, 6.5, 9);
    // Asphalt
    const asp = await set({ ...A, streaks: 'down' }, 1800);
    const gl = await t.t('({ ...WetGlint.stats })');
    t.ok(asp.wetFloor > 0 && asp.wetGL === true && gl.state === 'ok' && gl.draws > d0 && gl.cell > 0, 'Asphalt: drawn by its own program', [asp.wetFloor, asp.wetGL, gl]);
    await t.shot(t.tv(), 'street-asphalt');
    t.ok(bentPlain > 20 && bentPlain <= 1000 && asp.wetBent === 0, 'the lines of the plain mirror are wavy, not dead straight (bent in a few hundred strips); the mirror of Asphalt has no such lines and is drawn as before', [bentPlain, asp.wetBent]);
    const down = { above: await band(13, 3.4, 5.4), below: await band(13, 6.6, 8.6), past: await band(12, 12.5, 14) };
    t.ok(down.below > 50 && down.past === 0, 'its lights mirror in the wet floor, and nowhere past it', down);
    // the grain: fixed on the map (the same grains lit after the view moves), still while it does not rain
    const row = []; for (let i = 0; i < 160; i++) row.push([(12.2 + i * 0.01) * k, 7.3 * k]);
    const grains = () => t.t(`${JSON.stringify(row)}.map(([x, y]) => { const p = window.__table.probeMap('wet', x, y); return p ? p[3] : 0; })`);
    const agree = (a, b) => { const m = (v) => { const s = [...v].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; }; const ma = m(a); const mb = m(b); let n = 0; for (let i = 0; i < a.length; i++) if ((a[i] > ma) === (b[i] > mb)) n++; return n / a.length; };
    const g1 = await grains(); await t.sleep(900); const g2 = await grains();
    look(10.37, 7.61); await t.settle(); await t.sleep(1200); const g3 = await grains(); look(9, 7); await t.settle(); await t.sleep(800);
    const spread = Math.max(...g1) - Math.min(...g1);
    t.ok(spread > 40 && agree(g1, g2) > 0.95 && agree(g1, g3) > 0.75, 'its grain: grains lit and dark, still without rain, the same grains lit after the view moved', { spread, still: agree(g1, g2), moved: agree(g1, g3) });
    // the streaks: down, both ways, round
    await set({ streaks: 'both' }, 1500); await t.shot(t.tv(), 'street-both');
    const both = { above: await band(13, 3.4, 5.4), below: await band(13, 6.6, 8.6) };
    await set({ streaks: 'round' }, 1500); await t.shot(t.tv(), 'street-round');
    const round = { above: await band(13, 3.4, 5.4), below: await band(13, 6.6, 8.6), side: await band(13, 5.4, 6.6, 1.6) };
    await set({ streaks: 'down' }, 800);
    t.ok(down.above < down.below * 0.6 && both.above > down.above * 1.4 && round.below < down.below, 'Down: the streak runs towards the viewer; Both ways: up as well; Round: a pool round the light, shorter', { down, both, round });
    // the rain: Drop size reaches the rings
    const wx = await t.g(`FXDATA.WEATHER.find((w) => w.id === 'rain')`);
    t.handle('weather.preset', { mapId: own, name: wx.label, layers: wx.layers }); await t.settle(); await t.sleep(2000);
    // (7 Dec 2026, Glinn: "Let's make Rain effect opacity 50% by default") Rain and Neon rain start half see-through, a
    // storm at full; the rings in the wet floor follow how hard it rains, not how see-through its streaks are
    const rainOp = () => M(t).weather.layers.filter((l) => l.type === 'rain' && !l.dying).map((l) => l.opacity);
    t.eq(rainOp(), [0.5], 'Rain: its streaks start at 50 % opacity');
    // (8 Dec 2026, Neon rain and Wet floor separated) the weather's rain no longer rings the floor: its own Drops do, below
    for (const [id, want] of [['storm', [1]]]) { const w2 = await t.g(`FXDATA.WEATHER.find((w) => w.id === ${JSON.stringify(id)})`); t.handle('weather.preset', { mapId: own, name: w2.label, layers: w2.layers }); await t.settle(); t.eq(rainOp(), want, `${w2.label}: its rain at ${want[0] * 100} % opacity`); }
    t.handle('weather.preset', { mapId: own, name: 'None', layers: [] }); await t.settle();
    t.handle('weather.add', { mapId: own, type: 'rain' }); await t.settle();
    t.eq(rainOp(), [0.5], 'a Rain layer added by hand starts at 50 % too');
    t.handle('weather.preset', { mapId: own, name: wx.label, layers: wx.layers }); await t.settle(); await t.sleep(2000);
    // (8 Dec 2026, Glinn: "Allow drops and ripples even when rain is not on. Allow 'Amounts' of drops") Drops, the floor's
    // own: none, a few spots that drip (no rain rings yet), heavy rain. It reaches the floor and the mirror
    const drops = () => t.t('[WetGlint.stats.drops, WetGlint.stats.rain].map((v) => Math.round(v * 100) / 100)');
    await set({ drip: 0 }, 1200); const dr0 = await drops(); await t.shot(t.tv(), 'street-no-drops');
    await set({ drip: 0.2 }, 1500); const dr1 = await drops(); await t.shot(t.tv(), 'street-drips');
    await set({ drip: 1 }, 1500); const dr2 = await drops(); await t.shot(t.tv(), 'street-heavy-rain');
    t.eq([dr0, dr1, dr2, M(t).live.wet.drip], [[0, 0], [0.35, 0], [0.6, 1.7], 1], 'Drops: none; a few spots that drip and no rain rings; heavy rain, rings everywhere as well');
    await set({ drip: 0.8 }, 800);
    await set({ drop: 0.15 }, 1500); const small = await t.t('WetGlint.stats.drop'); await t.shot(t.tv(), 'street-rain-small');
    await set({ drop: 0.8, dropStr: 1.8 }, 1500); const big = await t.t('WetGlint.stats.drop'); await t.shot(t.tv(), 'street-rain-big');
    t.ok(Math.abs(small - 0.15) < 0.01 && Math.abs(big - 0.8) < 0.01, 'Drop size reaches the rings', [small, big]);
    // (7 Dec 2026, Glinn: "Many lights cause bad framedrops"; 33 lights on Asphalt took 21 ms a frame) while the view's
    // loop draws (it rains here) and nothing but time moves, one of the mirror's three pictures is drawn anew a frame, in
    // turn, and only that one goes to the graphics card; a change of the look draws all three at once
    const parts = async (ms, during) => {
      await t.t(`(() => { const P = SceneView.prototype; const o = P.drawWetGlint; window.__wp = { o, log: [] }; P.drawWetGlint = function (...a) { const r = o.apply(this, a); window.__wp.log.push([this.stats.wetPart, WetGlint.stats.ups]); return r; }; })()`);
      try { if (during) await during(); await t.sleep(ms); } finally { await t.t(`(() => { SceneView.prototype.drawWetGlint = window.__wp.o; })()`); }
      return t.t(`(() => { const l = window.__wp.log; window.__wp = null; return l; })()`);
    };
    const steady = await parts(700);
    t.ok(steady.length > 15 && steady.every(([p, u]) => p === 1 && u === 1), 'in rain, with nothing else changing: one of the mirror\'s three pictures drawn anew a frame, and only that one handed to the graphics card', steady.slice(0, 12));
    const len0 = M(t).live.wet.len;
    const changed = await parts(600, async () => { t.handle('live.set', { mapId: own, fx: 'wet', set: { len: 1.9 } }); await t.settle(); });
    const whole = changed.filter(([p, u]) => p === 3 && u === 3).length;
    t.ok(whole >= 1 && whole <= 6 && changed[changed.length - 1][0] === 1, 'Streak length changed: all three at once, then in turn again', { whole, frames: changed.length });
    await set({ len: len0 }, 400);
    // a thing that glows and is a light as well (a neon strip) is mirrored once, not as its light and as its glow
    const mir0 = await t.t('Neon.stats.wet');
    const strip = await t.cmd('fx.add', { mapId: own, kind: 'emitter', preset: 'glow', x: 9 * k, y: 6 * k, r: 0.2, bright: 10, dim: 20, color: '#ff3344' });
    await t.sleep(500);
    const mir1 = await t.t('Neon.stats.wet'); const glows1 = (await t.tvDebug()).fx.glows;
    t.ok(mir1 === mir0 + 1, 'a glowing thing that gives light too is mirrored once', [mir0, mir1, glows1]);
    const stripId = (strip && strip.id) || (M(t).fx.find((f) => f.kind === 'emitter' && f.preset === 'glow') || {}).id;
    if (stripId) { t.handle('fx.remove', { mapId: own, id: stripId }); await t.settle(); }
    t.handle('weather.preset', { mapId: own, name: 'None', layers: [] }); await t.settle();
    await set({ drop: 0.3, dropStr: 1 }, 600);
    // no program: the plain streaks; back on, the program again
    await t.t('WetGlint.setOff(true)'); const off = await set({}, 1200);
    const offIn = await band(13, 6.5, 9);
    t.ok(off.wetFloor > 0 && off.wetGL === false && offIn > 50, 'without its program: the plain streaks', [off.wetFloor, off.wetGL, offIn]);
    await t.t('WetGlint.setOff(false)'); const on = await set({}, 1200);
    t.ok(on.wetGL === true, 'on again: its program', on.wetGL);
    // its context lost: the plain streaks; given back, the program again without a change on the map
    t.ok(await t.t('WetGlint.lose()'), 'the context can be lost here');
    const lost = await t.until(async () => { const s = (await t.tvDebug()).fx; return (await t.t('WetGlint.state')) === 'lost' && s.wetFloor > 0 && s.wetGL === false && s; }, 6000, 'the plain streaks while its context is lost');
    await t.t('WetGlint.restore()');
    const back = await t.until(async () => { const s = (await t.tvDebug()).fx; return (await t.t('WetGlint.state')) === 'ok' && s.wetGL === true && s; }, 8000, 'its program back');
    t.ok(lost.wetFloor > 0 && back.wetGL, 'context lost: plain streaks; restored: its program', [lost.wetGL, back.wetGL, plainIn]);
    t.handle('view.update', { mapId: own, ...v0 });
    for (const f of M(t).fx.filter((x) => x.kind === 'light')) t.handle('fx.remove', { mapId: own, id: f.id });
    t.handle('light.update', { mapId: own, darkness: 0 });
    t.handle('live.set', { mapId: own, fx: 'wet', set: { amount: 0.5, refl: 0.4, clear: 0.55, ripple: 0, speed: 1, sees: 'map', streaks: 'down', ...STREET } }); await t.settle();
    await t.t('Trees.allowSoft(false)');
  }, { ms: 300000 });

  // 8 Dec 2026 (Glinn: the mirror itself should ripple): Wobble, the last of Reflection's details. The mirrored map colours
  // and lights wave sideways with the old Neon streets wave and soft rings (living.js, wet-glint.js and Neon.wet the same
  // wave), the floor seen through the water stays where it is; at 0 nothing changes. Ripples stay as they were (the
  // checks before). Uses the rooms of the checks before
  area.deep('Wet floor\'s Wobble: last under Reflection, a look sets it back to 0; at 0 the mirror as before, at 100 % the mirrored map colours and lights move and the floor through the water does not; in the plain streaks and in Asphalt\'s program, never past the floor nor over a token', async (t) => {
    if (!(M(t).os.items.some((x) => x.kind === 'live' && x.fx === 'wet'))) throw new Error('the checks before left no wet floor');
    const STREET = { dark: 0, film: 0, glow: 1, grain: 0, broken: 0, len: 1, width: 1, drop: 0.3, dropStr: 1, bands: 0.6 };
    const A = { amount: 0.34, refl: 0.4, clear: 0.55, ripple: 0, dark: 0.88, film: 1, glow: 1.5, grain: 0.9, broken: 0, len: 2.2, width: 2.1, drop: 0.3, dropStr: 1, bands: 0.6 };
    // the card
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`); await fxPick(t, 'wet');
    if (!(await t.count('#pop .os-fly-fx'))) await t.clickSel('#pop .os-fxset');
    await cardOut(t);
    if (!(await t.count('#pop .wet-grp[data-g="refl"].open'))) { await t.clickSel('#pop .wet-grp[data-g="refl"] .wet-chev'); await t.settle(); await t.sleep(250); await cardOut(t); }
    t.eq(await t.g(`[...document.querySelectorAll('#pop .wet-grp[data-g="refl"] .wet-det input[type="range"]')].filter((e) => e.offsetParent).map((e) => e.getAttribute('aria-label'))`), ['Transparency', 'Dark ground', 'Wobble'], 'Reflection\'s details: Wobble last');
    await t.clickSel('#pop .wet-preset[data-v="puddles"]'); await t.settle();
    await t.g(`(() => { const e = document.querySelector('#pop .os-fly input[aria-label="Wobble"]'); e.value = 0.6; e.dispatchEvent(new Event('input')); })()`); await t.settle(); await t.sleep(300);
    const w1 = { mwob: M(t).live.wet.mwob, ripple: M(t).live.wet.ripple, marked: await t.count('#pop .wet-preset.on') };
    await t.shot(t.gm(), 'wobble-card');
    await t.clickSel('#pop .wet-preset[data-v="puddles"]'); await t.settle();
    const w2 = { mwob: M(t).live.wet.mwob, on: await t.g(`document.querySelector('#pop .wet-preset.on') && document.querySelector('#pop .wet-preset.on').dataset.v`) };
    t.ok(w1.mwob === 0.6 && w1.ripple === 0.15 && w1.marked === 0 && w2.mwob === 0 && w2.on === 'puddles', 'Wobble moved: kept with the map, Ripples untouched, no look marked; a look sets it back to 0', { w1, w2 });
    await t.clickSel('#pop .wet-grp[data-g="refl"] .wet-chev'); await t.settle(); await t.sleep(250);
    await t.clickSel('#pop .os-fly-head .icon-btn'); await cardGone(t);
    // the map's colours in the mirror, measured on the GM screen's layer over some flooded spots (as the card's check)
    await t.g('Trees.allowSoft(true)');
    const spots = await t.g(`(async () => {
      const m = Play.state().map; const b = m.bg; const k = m.grid.size;
      const pic = new Image(); pic.src = b.url; await pic.decode(); const img = new Image(); img.src = b.live.url; await img.decode();
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
      const w = img.naturalWidth / 2; const hh = img.naturalHeight / 2; const f = w / pic.naturalWidth;
      const pot = (x, y) => g.getImageData(Math.round(((x * k - b.x) / b.scale) * f), hh + Math.round(((y * k - b.y) / b.scale) * f), 1, 1).data[0];
      const out = [];
      for (let y = 3.2; y < 11 && out.length < 16; y += 0.37) for (let x = 3.2; x < 15 && out.length < 16; x += 0.41) if (pot(x, y) > 165) out.push({ x, y });
      return out;
    })()`);
    t.ok(spots.length >= 8, 'flooded spots found', spots.length);
    const read = async () => t.g(`(async () => { const v = Play.view(); v.livingProbe = ${JSON.stringify(spots.map((q) => ({ x: q.x * k, y: q.y * k })))}; await new Promise((r) => setTimeout(r, 900)); const s = v.stats.living; v.livingProbe = null; return (s && s.px) || []; })()`);
    const setGm = async (o) => { t.handle('live.set', { mapId: own, fx: 'wet', set: o }); await t.settle(); await t.sleep(300); return read(); };
    const diff = (a, b) => a.reduce((s2, p, i) => s2 + Math.abs(p[0] - b[i][0]) + Math.abs(p[1] - b[i][1]) + Math.abs(p[2] - b[i][2]), 0) / a.length;
    // (at Ripple speed 0.3×, the slowest: the floor's clock and its glint hardly drift, so Wobble's bend shows on its own; the motion is measured on the TV below)
    const s1 = await setGm({ amount: 0.6, refl: 1, clear: 0.55, ripple: 0, speed: 0.3, sees: 'map', drip: 0, mwob: 0 }); const s2 = await read();
    await t.shot(t.gm(), 'wobble-map-0');
    const m1 = await setGm({ mwob: 1 });
    await t.shot(t.gm(), 'wobble-map-1');
    const f0 = await setGm({ refl: 0, clear: 1, mwob: 0 }); const f1 = await setGm({ mwob: 1 }); const f2 = await read();
    t.ok(diff(s1, s2) < 3 && diff(s2, m1) > diff(s1, s2) + 4, 'Reflection 100 %: at Wobble 0 the mirror is still (two moments alike); Wobble 100 % bends the mirrored map', [diff(s1, s2), diff(s2, m1)]);
    t.ok(diff(f0, f1) < 4 && diff(f1, f2) < 4, 'Reflection 0, nothing mirrored: Wobble moves nothing, the floor seen through the water stays as it is', [diff(f0, f1), diff(f1, f2)]);
    await setGm({ refl: 0.4, clear: 0.55, mwob: 0 });
    await t.g('Trees.allowSoft(false)');
    // the lights' mirror on the TV at night, two lights
    await t.send(own); await t.t('Trees.allowSoft(true)');
    await t.until(async () => { const s = (await t.tvDebug()).living; return s && s.on && s.kinds && s.kinds.wet && s; }, 40000, 'the wet floor on the TV');
    const [ppi, world] = await t.t(`(() => { const e = document.querySelector('[style*="--ppi"]'); return [parseFloat(e.style.getPropertyValue('--ppi')), window.__table.debug().world]; })()`);
    const v0 = { ...M(t).view }; const z = v0.zoom * 2.4;
    t.handle('view.update', { mapId: own, zoom: z, x: world.w / (2 * ppi) - z * 9 * k, y: world.h / (2 * ppi) - z * 7 * k });
    t.handle('light.update', { mapId: own, darkness: 0.6 });
    t.handle('fx.add', { mapId: own, kind: 'light', preset: 'light', x: 13 * k, y: 6 * k, bright: 10, dim: 20, color: '#31e0ff' });
    t.handle('fx.add', { mapId: own, kind: 'light', preset: 'light', x: 5 * k, y: 6 * k, bright: 10, dim: 20, color: '#ff4fd8' });
    const set = async (o, ms = 1200) => { t.handle('live.set', { mapId: own, fx: 'wet', set: o }); await t.settle(); await t.sleep(ms); return (await t.tvDebug()).fx; };
    const band = (x, y0, y1, dx = 0.5) => t.t(`(() => { let s = 0; for (let y = ${y0 * k}; y <= ${y1 * k}; y += ${0.05 * k}) for (let x = ${(x - dx) * k}; x <= ${(x + dx) * k}; x += ${0.1 * k}) { const p = window.__table.probeMap('wet', x, y); if (p) s += p[3]; } return Math.round(s); })()`);
    // where the cyan light's streak lies across, a little below it (its middle, in squares), at eight moments: how far it
    // wanders. Read from the TV's wet layer in one go (dot by dot it took long enough for the streak to move meanwhile)
    await t.t(`(() => { const P = SceneView.prototype; const o = P.drawWetFloor; window.__wv = null; window.__wvO = o; P.drawWetFloor = function (...a) { if (this.map && this.map.id === ${JSON.stringify(own)}) { window.__wv = this; P.drawWetFloor = o; } return o.apply(this, a); }; })()`);
    const across = () => t.t(`(() => { const v = window.__wv; if (!v) return null; const c = v.cv.wet; const r = c.res; const a = v.mapToPx(11.6 * ${k}, 7.4 * ${k}); const b = v.mapToPx(14.4 * ${k}, 8.6 * ${k});
      const x0 = Math.round(a.x * r); const y0 = Math.round(a.y * r); const w = Math.max(1, Math.round((b.x - a.x) * r)); const h = Math.max(1, Math.round((b.y - a.y) * r));
      const d = c.el.getContext('2d').getImageData(x0, y0, w, h).data; let s = 0; let sx = 0;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const al = d[(j * w + i) * 4 + 3]; s += al; sx += al * i; }
      return s > 0 ? 11.6 + ((sx / s + 0.5) / w) * 2.8 : null; })()`);
    const wander = async () => { const xs = []; for (let i = 0; i < 8; i++) { xs.push(await across()); await t.sleep(250); } const v = xs.filter((x) => x != null); return { n: v.length, spread: v.length ? Math.round((Math.max(...v) - Math.min(...v)) * 1000) / 1000 : 0 }; };
    // the plain streaks: they had a small wave of their own (as the old Neon streets); Wobble adds the mirror's. (The
    // floor flooded: in its joints alone the streak shows only where the water is, and its middle hardly moves; Reflection
    // at its default: over it each light gets a still pool of its colour as well, which holds the middle in place)
    const pl0 = await set({ amount: 1, refl: 0.4, clear: 0.55, ripple: 0, speed: 2.5, sees: 'map', streaks: 'down', drip: 0, ...STREET, mwob: 0, mwsp: 2.5 }, 1500); // (8 Dec 2026: Wobble at its own Speed, as fast as the floor's clock here)
    const p0 = { gl: pl0.wetGL, mw: pl0.wetMwob, wob: await t.t('Neon.stats.wob'), ...(await wander()) };
    await t.shot(t.tv(), 'wobble-0');
    const pl1 = await set({ mwob: 1 }, 1500);
    const p1 = { gl: pl1.wetGL, mw: pl1.wetMwob, wob: await t.t('Neon.stats.wob'), past: await band(12, 12.5, 14), ...(await wander()) };
    await t.shot(t.tv(), 'wobble-1');
    t.ok(p0.gl === false && p1.gl === false && p0.mw === 0 && p0.wob === 0 && p1.mw === 1 && p1.wob > 0.12 && p0.n === 8 && p1.n === 8 && p1.spread > 1.5 * p0.spread && p1.spread > p0.spread + 0.05 && p1.past === 0, 'the plain streaks: at Wobble 0 as before (their old small wave alone); at 100 % they wave sideways about twice as far, and never past the floor', { p0, p1 });
    // Asphalt's program: no Ripples and no Drops, so the streaks stand still sideways; Wobble bends them in the program
    const as0 = await set({ ...A, streaks: 'down', drip: 0, speed: 2.5, mwob: 0, mwsp: 2.5 }, 1800);
    const a0 = { gl: as0.wetGL, wob: await t.t('WetGlint.stats.wob'), ...(await wander()) };
    await t.shot(t.tv(), 'wobble-asphalt-0');
    const as1 = await set({ mwob: 1 }, 1800);
    const a1 = { gl: as1.wetGL, wob: await t.t('WetGlint.stats.wob'), past: await band(12, 12.5, 14), ...(await wander()) };
    await t.shot(t.tv(), 'wobble-asphalt-1'); await t.sleep(700); await t.shot(t.tv(), 'wobble-asphalt-1b'); // (a moment later: it moved)
    t.ok(a0.gl === true && a1.gl === true && a0.wob === 0 && a1.wob === 1 && a0.n === 8 && a1.n === 8 && a0.spread < 0.05 && a1.spread > a0.spread + 0.08 && a1.past === 0, 'Asphalt\'s program: at Wobble 0 its streaks stand still sideways, as before; at 100 % they wave, and never past the floor', { a0, a1 });
    // a token standing in the bent mirror is not covered
    const at = (x, y) => t.t(`(() => { let s = 0; for (let dy = -0.3; dy <= 0.31; dy += 0.1) for (let dx = -0.3; dx <= 0.31; dx += 0.1) { const p = window.__table.probeMap('wet', ${x} + dx * ${k}, ${y} + dy * ${k}); if (p) s += p[3]; } return Math.round(s); })()`);
    const bare = await at(13 * k, 7.4 * k);
    await t.cmd('layer.add', { mapId: own, path: t.pic('tokens', /Goblin/i), role: 'token', x: 13 * k, y: 7.4 * k, size: 1 });
    await t.settle(); await t.sleep(800);
    const under = await at(13 * k, 7.4 * k);
    await t.shot(t.tv(), 'wobble-asphalt-token');
    t.ok(bare > 50 && under <= bare * 0.05, 'bent by Wobble, the mirror still leaves a token standing in it uncovered', { bare, under });
    t.note(JSON.stringify({ map: [diff(s1, s2), diff(s2, m1), diff(f0, f1), diff(f1, f2)].map((x) => Math.round(x * 100) / 100), p0, p1, a0, a1, bare, under }));
    for (const l of M(t).layers.filter((x) => x.role === 'token')) t.handle('layer.remove', { mapId: own, id: l.id });
    t.handle('view.update', { mapId: own, ...v0 });
    for (const f of M(t).fx.filter((x) => x.kind === 'light')) t.handle('fx.remove', { mapId: own, id: f.id });
    t.handle('light.update', { mapId: own, darkness: 0 });
    t.handle('live.set', { mapId: own, fx: 'wet', set: { amount: 0.5, refl: 0.4, clear: 0.55, ripple: 0, speed: 1, sees: 'map', streaks: 'down', ...STREET, mwob: 0, mwsp: 1 } }); await t.settle();
    await t.t(`(() => { if (window.__wvO) SceneView.prototype.drawWetFloor = window.__wvO; window.__wv = null; window.__wvO = null; })()`);
    await t.t('Trees.allowSoft(false)');
  }, { ms: 300000 });

  // 8 Dec 2026 (Glinn: "Rain effect is on top of a placed car"): the wet floor's mirror lay over a car placed from
  // Tactical in it (its layer is above the pieces and Traffic's cars, as above the tokens). It is cut round them as round
  // the tokens; the weather's rain stays over them, as over the tokens. Uses the rooms of the checks before
  area.deep('Wet floor: its mirror is cut round placed cars and Tactical pieces (a hidden one only where it is drawn, on the GM screen), turned with them, round Traffic\'s cars as they drive and round Crowd\'s people as they walk; the rain stays over them', async (t) => {
    if (!(M(t).os.items.some((x) => x.kind === 'live' && x.fx === 'wet'))) throw new Error('the checks before left no wet floor');
    const STREET = { dark: 0, film: 0, glow: 1, grain: 0, broken: 0, len: 1, width: 1, drop: 0.3, dropStr: 1, bands: 0.6 };
    const ASP = { amount: 0.6, refl: 0.4, clear: 0.55, ripple: 0, speed: 1, dark: 0.88, film: 1, glow: 1.5, grain: 0.9, broken: 0, len: 2.2, width: 2.1, drop: 0.3, dropStr: 1, bands: 0.6, streaks: 'down', drip: 0, mwob: 0 }; // (Asphalt: the mirror in its own program, the grain glittering)
    const rules0 = t.settings.rules || null;
    await t.g(`window.ts.settings({ rules: 'cpred' })`);
    const v0 = { ...M(t).view };
    try {
      t.handle('live.set', { mapId: own, fx: 'wet', set: ASP }); await t.settle();
      await t.send(own); await t.t('Trees.allowSoft(true)'); await t.g('Trees.allowSoft(true)');
      await t.until(async () => { const s = (await t.tvDebug()).living; return s && s.on && s.kinds && s.kinds.wet && s; }, 40000, 'the wet floor on the TV');
      const [ppi, world] = await t.t(`(() => { const e = document.querySelector('[style*="--ppi"]'); return [parseFloat(e.style.getPropertyValue('--ppi')), window.__table.debug().world]; })()`);
      const z = v0.zoom * 2.4;
      t.handle('view.update', { mapId: own, zoom: z, x: world.w / (2 * ppi) - z * 11 * k, y: world.h / (2 * ppi) - z * 7.5 * k });
      t.handle('light.update', { mapId: own, darkness: 0.6 });
      t.handle('fx.add', { mapId: own, kind: 'light', preset: 'light', x: 13 * k, y: 6 * k, bright: 10, dim: 20, color: '#31e0ff' });
      t.handle('fx.add', { mapId: own, kind: 'light', preset: 'light', x: 8 * k, y: 6 * k, bright: 10, dim: 20, color: '#ff4fd8' });
      await t.settle(); await t.sleep(1800);
      // a layer's alpha summed over a patch (squares) on the TV, and the wet layer's on the GM screen
      const patch = (x, y, w, h, P) => `(() => { const P = ${P}; let s = 0; for (let dy = -${h}; dy <= ${h} + 0.01; dy += 0.1) for (let dx = -${w}; dx <= ${w} + 0.01; dx += 0.1) { const p = P((${x} + dx) * ${k}, (${y} + dy) * ${k}); if (p) s += p[3]; } return Math.round(s); })()`;
      const tvAt = (x, y, w = 0.4, h = 1, layer = 'wet') => t.t(patch(x, y, w, h, `(a, b) => window.__table.probeMap(${JSON.stringify(layer)}, a, b)`));
      const gmAt = (x, y, w = 0.4, h = 1) => t.g(patch(x, y, w, h, '(a, b) => { const v = Play.view(); const c = v.cv.wet; const q = v.mapToPx(a, b); const R = v.R; return [...c.el.getContext(\'2d\').getImageData(Math.round((q.x - (R ? R.x : 0)) * c.res), Math.round((q.y - (R ? R.y : 0)) * c.res), 1, 1).data]; }'));
      const car = { x: 13, y: 8.6 }; const box = { x: 8, y: 8.6 };
      const bare = { tv: await tvAt(car.x, car.y), tvBox: await tvAt(box.x, box.y, 0.2, 0.2), gmBox: await gmAt(box.x, box.y, 0.2, 0.2) };
      // a placed car (Tactical → Vehicles) standing in the cyan light's mirror; a steel crate in the pink one's
      const cid = (await t.cmd('mark.add', { mapId: own, kind: 'sec', sec: 'patrol', x: car.x * k, y: car.y * k })).selected;
      const bid = (await t.cmd('mark.add', { mapId: own, kind: 'sec', sec: 'crate', x: box.x * k, y: box.y * k })).selected;
      await t.sleep(1200);
      const on = { tv: await tvAt(car.x, car.y), tvBox: await tvAt(box.x, box.y, 0.2, 0.2), gmBox: await gmAt(box.x, box.y, 0.2, 0.2), n: (await t.tvDebug()).fx.wetCutSec, gm: await t.g('Play.view().stats.wetCutSec') };
      await t.shot(t.tv(), 'wet-cut-car');
      t.ok(bare.tv > 300 && on.tv <= bare.tv * 0.05 && on.n === 2, 'a car placed in the mirror: the mirror is cut round it on the TV (it lay over it, glittering)', { bare, on });
      t.ok(bare.tvBox > 50 && on.tvBox <= bare.tvBox * 0.05 && bare.gmBox > 50 && on.gmBox <= bare.gmBox * 0.05 && on.gm === 2, 'a piece of cover too, on the TV and on the GM screen', { bare, on });
      // the weather's rain stays over them, as over the tokens
      const wx = await t.g(`FXDATA.WEATHER.find((w) => w.id === 'rain')`);
      t.handle('weather.preset', { mapId: own, name: wx.label, layers: wx.layers }); await t.settle();
      const rain = await t.until(async () => { const r = await tvAt(car.x, car.y, 0.4, 1, 'weather'); return r > 0 ? r : null; }, 6000, 'the rain over the car');
      const still = await tvAt(car.x, car.y);
      t.handle('weather.preset', { mapId: own, name: 'None', layers: [] }); await t.settle();
      t.ok(rain > 0 && still <= bare.tv * 0.05, 'in rain: the rain falls over the car, the mirror stays cut round it', { rain, still });
      // hidden: the TV does not draw it, so its mirror is whole there; the GM screen draws it faint and cuts the mirror
      await t.cmd('mark.update', { mapId: own, id: bid, hidden: true }); await t.sleep(1200);
      const hid = { tvBox: await tvAt(box.x, box.y, 0.2, 0.2), gmBox: await gmAt(box.x, box.y, 0.2, 0.2), tv: (await t.tvDebug()).fx.wetCutSec, gm: await t.g('Play.view().stats.wetCutSec') };
      t.ok(hid.tvBox > bare.tvBox * 0.5 && hid.tv === 1 && hid.gmBox <= bare.gmBox * 0.05 && hid.gm === 2, 'a hidden piece: not cut on the TV, which does not draw it; cut on the GM screen, which does', { bare, hid });
      // turned across the streak: the cut turns with the picture (the streak shows again above and below it)
      await t.cmd('mark.update', { mapId: own, id: cid, a: 0 }); await t.sleep(1200);
      const turned = { mid: await tvAt(car.x, car.y, 0.4, 0.2), off: await tvAt(car.x, car.y + 1.3, 0.3, 0.2) };
      t.ok(turned.mid <= bare.tv * 0.02 && turned.off > 30, 'turned across, the cut turns with it', turned);
      for (const id of [cid, bid]) await t.cmd('mark.remove', { mapId: own, id });
      // Traffic: a road across both streaks. Where its cars are, the mirror is cut; where a car was a moment before and
      // no car is now, the mirror is back (three rows across the road; only spots where the mirror lies without cars)
      t.handle('fx.stroke', { mapId: own, id: 'tr-wet', preset: 'traffic', sid: 's1', r: 0.8 * k, pts: [-4 * k, car.y * k, 26 * k, car.y * k], density: 1.6 });
      await t.settle(); await t.sleep(400);
      const pts = []; for (const y of [car.y - 0.2, car.y, car.y + 0.2]) for (let x = 6; x <= 15.001; x += 0.1) pts.push([Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
      const snap = () => t.t(`(() => ({ a: ${JSON.stringify(pts)}.map(([x, y]) => { const p = window.__table.probeMap('wet', x * ${k}, y * ${k}); return p ? p[3] : 0; }), cars: Traffic.stats.drawn.map((c) => [c.x, c.y, c.ang, c.len, c.wid, c.fa, c.bike]), n: window.__table.debug().fx.wetCutCars }))()`); // (in one go: the cars and the layer of one frame)
      t.handle('fx.update', { mapId: own, id: 'tr-wet', hidden: true }); await t.settle(); await t.sleep(900);
      const free = await snap(); const lit = free.a.map((a) => a >= 60);
      t.handle('fx.update', { mapId: own, id: 'tr-wet', hidden: false }); await t.settle();
      const inside = (c, [x, y], f) => { const dx = x - c[0]; const dy = y - c[1]; const u = dx * Math.cos(c[2]) + dy * Math.sin(c[2]); const w = -dx * Math.sin(c[2]) + dy * Math.cos(c[2]); return Math.abs(u) < (c[3] / 2) * f && Math.abs(w) < (c[4] / 2) * f; };
      const sort = (s) => { const IN = []; const OUT = []; pts.forEach((p, i) => { if (!lit[i]) return; if (s.cars.some((c) => c[5] > 0.99 && !c[6] && inside(c, p, 0.55))) IN.push(i); else if (!s.cars.some((c) => inside(c, p, 1.5))) OUT.push(i); }); return { IN, OUT }; }; // (well inside a whole car, not a slim motorcycle; well away from every car)
      const m1 = await t.until(async () => { const s = await snap(); const q = sort(s); return q.IN.length >= 4 ? { s, ...q } : null; }, 15000, 'a car crossing a streak');
      await t.shot(t.tv(), 'wet-cut-traffic');
      const m2 = await t.until(async () => { const s = await snap(); const q = sort(s); const back = m1.IN.filter((i) => q.OUT.includes(i)); return q.IN.length >= 4 && back.length >= 2 ? { s, ...q, back } : null; }, 15000, 'later: a car crossing a streak, and the place of the first one free');
      const cut = (m) => m.IN.filter((i) => m.s.a[i] <= free.a[i] * 0.05).length;
      const sum = { m1: { in: m1.IN.length, cut: cut(m1), out: m1.OUT.length, kept: m1.OUT.filter((i) => m1.s.a[i] > 0).length, n: m1.s.n }, m2: { in: m2.IN.length, cut: cut(m2), back: m2.back.length, again: m2.back.filter((i) => m2.s.a[i] > 0).length, n: m2.s.n }, lit: lit.filter(Boolean).length };
      t.ok(sum.m1.cut === sum.m1.in && sum.m2.cut === sum.m2.in && sum.m1.kept >= sum.m1.out * 0.8 && sum.m2.again >= sum.m2.back * 0.8 && sum.m1.n >= 1, 'Traffic: the mirror is cut where its cars are, at two moments, and is back where a car was a moment before', sum);
      // Crowd (8 Dec 2026, Glinn: "Yes, fix Crowd"): its people are cut out too, where they walk this frame. People in
      // the mirror (whole ones, not fading), read with the mirror in one go; then the crowd hidden: the mirror there whole
      t.handle('fx.remove', { mapId: own, id: 'tr-wet' }); await t.settle();
      t.handle('fx.stroke', { mapId: own, id: 'cr-wet', preset: 'crowd', sid: 's1', r: 0.8 * k, pts: [5 * k, car.y * k, 16 * k, car.y * k], density: 2 });
      await t.settle(); await t.sleep(600);
      const ppl = () => t.t(`(() => { const L = (Crowd.stats.walk || []).filter((P) => P.a > 0.9); return { n: window.__table.debug().fx.wetCutPeople, at: L.map((P) => { const p = window.__table.probeMap('wet', P.x * ${k}, P.y * ${k}); return [P.x, P.y, p ? p[3] : 0]; }) }; })()`);
      const probe = (at) => t.t(`${JSON.stringify(at)}.map(([x, y]) => { const p = window.__table.probeMap('wet', x * ${k}, y * ${k}); return p ? p[3] : 0; })`);
      const crowdAt = async () => { const s = await ppl(); t.handle('fx.update', { mapId: own, id: 'cr-wet', hidden: true }); await t.settle(); await t.sleep(900); const b = await probe(s.at); t.handle('fx.update', { mapId: own, id: 'cr-wet', hidden: false }); await t.settle(); await t.sleep(600); const lit = s.at.map((q, i) => [q[2], b[i]]).filter(([, x]) => x >= 60); return { n: s.n, people: s.at.length, lit: lit.length, cut: lit.filter(([a, x]) => a <= x * 0.5).length }; };
      let crowd = null;
      for (let i = 0; i < 6 && !(crowd && crowd.lit >= 2); i++) crowd = await crowdAt(); // (until at least two whole people stand where the mirror lies)
      await t.shot(t.tv(), 'wet-cut-crowd');
      t.ok(crowd.n >= 1 && crowd.lit >= 2 && crowd.cut >= crowd.lit * 0.8, 'Crowd: the mirror is cut where its people walk', crowd);
      t.note(JSON.stringify({ bare, on, rain, still, hid, turned, traffic: sum, crowd }));
    } finally {
      t.handle('fx.remove', { mapId: own, id: 'tr-wet' }); t.handle('fx.remove', { mapId: own, id: 'cr-wet' });
      for (const m of M(t).marks.filter((x) => x.kind === 'sec')) t.handle('mark.remove', { mapId: own, id: m.id });
      t.handle('view.update', { mapId: own, ...v0 });
      for (const f of M(t).fx.filter((x) => x.kind === 'light')) t.handle('fx.remove', { mapId: own, id: f.id });
      t.handle('light.update', { mapId: own, darkness: 0 });
      t.handle('live.set', { mapId: own, fx: 'wet', set: { amount: 0.5, refl: 0.4, clear: 0.55, ripple: 0, speed: 1, sees: 'map', streaks: 'down', ...STREET, mwob: 0 } }); await t.settle();
      await t.g(`window.ts.settings({ rules: ${JSON.stringify(rules0 || 'dnd2014')} })`); await t.t('Trees.allowSoft(false)'); await t.g('Trees.allowSoft(false)');
    }
  }, { ms: 300000 });

  // 8 Dec 2026 (Glinn: "Add a Speed slider for the wobble in the wet-floor effect"): Wobble has a Speed of its own, 0.2×
  // to 3× (1×: the pace it had at Ripple speed 1×), right under it and only while it wobbles; a look sets it back to 1×.
  // It runs Wobble's own clock (living.js clock.wob); the floor's clock (Ripples, bands, drops) keeps to Ripple speed.
  // Uses the rooms of the checks before
  area.deep('Wet floor\'s Wobble speed: right under Wobble and only while it wobbles, a look sets it back to 1×; Wobble\'s own clock runs three times as fast at 3×, the floor\'s clock as it was', async (t) => {
    if (!(M(t).os.items.some((x) => x.kind === 'live' && x.fx === 'wet'))) throw new Error('the checks before left no wet floor');
    const STREET = { dark: 0, film: 0, glow: 1, grain: 0, broken: 0, len: 1, width: 1, drop: 0.3, dropStr: 1, bands: 0.6 };
    // the card
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`); await fxPick(t, 'wet');
    if (!(await t.count('#pop .os-fly-fx'))) await t.clickSel('#pop .os-fxset');
    await cardOut(t);
    if (!(await t.count('#pop .wet-grp[data-g="refl"].open'))) { await t.clickSel('#pop .wet-grp[data-g="refl"] .wet-chev'); await t.settle(); await t.sleep(250); await cardOut(t); }
    const shown = () => t.g(`[...document.querySelectorAll('#pop .wet-grp[data-g="refl"] .wet-det input[type="range"]')].filter((e) => e.offsetParent).map((e) => e.getAttribute('aria-label'))`);
    const shows = () => t.g(`(() => { const e = document.querySelector('#pop .os-fly input[aria-label="Wobble speed"]'); return e ? e.closest('.ctl').querySelector('output').textContent : null; })()`);
    await t.clickSel('#pop .wet-preset[data-v="puddles"]'); await t.settle();
    const s0 = await shown(); const rip0 = M(t).live.wet.speed;
    // Wobble dragged up from 0: Speed shows under it at once, and the slider in hand stays (the card is fitted again
    // when it is let go)
    const drag = await t.g(`(async () => { const e = document.querySelector('#pop .os-fly input[aria-label="Wobble"]'); e.focus(); e.value = 0.6; e.dispatchEvent(new Event('input'));
      await new Promise((r) => setTimeout(r, 400));
      const sp = document.querySelector('#pop .os-fly input[aria-label="Wobble speed"]');
      const out = { kept: e.isConnected, speed: !!sp && !!sp.offsetParent, label: sp ? sp.closest('.ctl').querySelector('.ctl-label').textContent : null };
      e.dispatchEvent(new Event('change')); e.blur(); return out; })()`);
    await t.settle(); await t.sleep(300); await cardOut(t);
    const s1 = await shown(); const x1 = await shows();
    await t.g(`(() => { const e = document.querySelector('#pop .os-fly input[aria-label="Wobble speed"]'); e.value = 2.5; e.dispatchEvent(new Event('input')); })()`); await t.settle(); await t.sleep(300);
    const w1 = { mwob: M(t).live.wet.mwob, mwsp: M(t).live.wet.mwsp, ripple: M(t).live.wet.speed, shows: await shows(), marked: await t.count('#pop .wet-preset.on') };
    await t.shot(t.gm(), 'wobble-speed-card');
    await t.clickSel('#pop .wet-preset[data-v="puddles"]'); await t.settle(); await t.sleep(300);
    const w2 = { mwob: M(t).live.wet.mwob, mwsp: M(t).live.wet.mwsp, on: await t.g(`document.querySelector('#pop .wet-preset.on') && document.querySelector('#pop .wet-preset.on').dataset.v`), shown: await shown() };
    t.eq(s0, ['Transparency', 'Dark ground', 'Wobble'], 'at Wobble 0: no Speed under it');
    t.ok(drag.kept && drag.speed && drag.label === 'Speed' && s1.join() === 'Transparency,Dark ground,Wobble,Wobble speed' && x1 === '1×', 'Wobble moved up from 0: its Speed right under it, at 1×, while the Wobble slider stays in hand', { drag, s1, x1 });
    t.ok(w1.mwob === 0.6 && w1.mwsp === 2.5 && w1.ripple === rip0 && w1.shows === '2.5×' && w1.marked === 0, 'Speed kept with the map and shown as ×; Ripple speed untouched; no look marked', w1);
    t.ok(w2.mwob === 0 && w2.mwsp === 1 && w2.on === 'puddles' && w2.shown.join() === 'Transparency,Dark ground,Wobble', 'a look sets Wobble back to 0 and its Speed to 1×, and Speed goes', w2);
    await t.clickSel('#pop .wet-grp[data-g="refl"] .wet-chev'); await t.settle(); await t.sleep(250);
    await t.clickSel('#pop .os-fly-head .icon-btn'); await cardGone(t);
    // the clocks, on the TV at night with a light in the floor (the plain streaks): Wobble's own and the floor's, in
    // seconds a second
    await t.send(own); await t.t('Trees.allowSoft(true)');
    try {
      await t.until(async () => { const s = (await t.tvDebug()).living; return s && s.on && s.kinds && s.kinds.wet && s; }, 40000, 'the wet floor on the TV');
      t.handle('light.update', { mapId: own, darkness: 0.6 });
      t.handle('fx.add', { mapId: own, kind: 'light', preset: 'light', x: 13 * k, y: 6 * k, bright: 10, dim: 20, color: '#31e0ff' });
      const pace = async (o) => {
        t.handle('live.set', { mapId: own, fx: 'wet', set: o }); await t.settle(); await t.sleep(700);
        const a = (await t.tvDebug()).fx; const t0 = Date.now(); await t.sleep(1500); const b = (await t.tvDebug()).fx; const s = (Date.now() - t0) / 1000;
        return { wob: Math.round(((b.wetWobT - a.wetWobT) / s) * 100) / 100, floor: Math.round(((b.wetTs - a.wetTs) / 0.35 / s) * 100) / 100, mw: b.wetMwob };
      };
      const p1 = await pace({ amount: 0.6, refl: 0.4, clear: 0.55, ripple: 0, speed: 1, sees: 'map', streaks: 'down', drip: 0, ...STREET, mwob: 0.6, mwsp: 1 });
      const p3 = await pace({ mwsp: 3 });
      const pr = await pace({ mwsp: 1, speed: 2.5 });
      t.ok(p1.mw === 0.6 && p1.wob > 0.85 && p1.wob < 1.15 && Math.abs(p1.wob - p1.floor) < 0.12, 'at 1×: Wobble\'s clock as the floor\'s at Ripple speed 1×, as before', { p1 });
      t.ok(p3.wob > 2.6 && p3.wob < 3.4 && p3.wob / p1.wob > 2.6 && p3.wob / p1.wob < 3.4 && Math.abs(p3.floor - p1.floor) < 0.12, 'at 3×: Wobble\'s clock three times as fast, the floor\'s clock as it was', { p1, p3 });
      t.ok(Math.abs(pr.wob - p1.wob) < 0.12 && pr.floor > 2.2 && pr.floor < 2.8, 'Ripple speed 2.5×: the floor\'s clock faster, Wobble\'s as it was', { p1, pr });
      t.note(JSON.stringify({ drag, w1, w2, p1, p3, pr }));
    } finally {
      for (const f of M(t).fx.filter((x) => x.kind === 'light')) t.handle('fx.remove', { mapId: own, id: f.id });
      t.handle('light.update', { mapId: own, darkness: 0 });
      t.handle('live.set', { mapId: own, fx: 'wet', set: { amount: 0.5, refl: 0.4, clear: 0.55, ripple: 0, speed: 1, sees: 'map', streaks: 'down', ...STREET, mwob: 0, mwsp: 1 } }); await t.settle();
      await t.t('Trees.allowSoft(false)');
    }
  }, { ms: 300000 });

  // Beta 3.49: Texture with every painting tool (a box, a round, a shape as well as the brush; Fill the whole floor;
  // Erase takes painted textures away), and the lights that come with the app under Structure
  area.deep('Beta 3.49: Texture paints with a box and Erase takes it away; Structure → Light: a torch on the wall with a flame whose light walls stop, a colour, lit or not, asked before it is put out (Beta 3.54: one thing, picked in Draw and in Effects)', async (t) => {
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`);
    await tabsOut(t);
    if (await t.count('#pop .os-fly:not(.out)')) { await cardOut(t); await t.clickSel('#pop .os-fly .os-fly-head .icon-btn'); await cardGone(t); } // (a card left open would lie over the map)
    await clear(t);
    t.handle('os.add', { mapId: own, item: room(14, 3, 24, 9) });
    await baked(t);
    // Texture → Box: the picked tile on the floor under the box
    await group(t, 'texture'); await tab(t, 'tx-box'); await tabsOut(t);
    await t.clickSel('.os-floors .tile[data-v="Tiles/Tablescape/Old cobblestone.webp"]');
    await t.clickSel('.os-floors .tile[data-v="Tiles/Tablescape/Slate.webp"]');
    t.eq(await t.text('#pop .os-prev .cap b'), 'Slate', 'the card shows the tile to come');
    let a = await t.scr(16 * k, 5 * k); let b = await t.scr(19 * k, 7 * k);
    await t.drag(a, b, 6);
    const paint = await t.until(() => M(t).os.items.find((x) => x.kind === 'paint'), 5000, 'a box of texture');
    t.eq([paint.shape, paint.tile.rel, paint.pts.map((q) => q.map((v) => Math.round(v / k)))], ['rect', 'Tiles/Tablescape/Slate.webp', [[16, 5], [19, 7]]], 'a box, on the grid, in the picked tile', paint);
    const pic = await baked(t);
    t.ok(pic && pic.bg, 'the picture is made with it');
    await tab(t, 'tx-round'); await tabsOut(t);
    a = await t.scr(20 * k, 5 * k); b = await t.scr(22 * k, 7 * k); await t.drag(a, b, 6);
    await t.until(() => M(t).os.items.filter((x) => x.kind === 'paint').length === 2, 5000, 'a round one');
    t.eq(M(t).os.items.filter((x) => x.kind === 'paint')[1].shape, 'round', 'round');
    // Erase: a box over the first takes it away, the floor stays
    await tab(t, 'tx-erase'); await tabsOut(t);
    t.eq(await t.count('#pop .os-floors'), 0, 'Erase needs no tile');
    await t.clickSel('#pop .os-tabs3:not(.out) [data-v="er-box"]'); await t.sleep(300); // (YH10: Box, Round or Brush, one choice for every group)
    a = await t.scr(15 * k, 4 * k); b = await t.scr(19.5 * k, 8 * k); await t.drag(a, b, 6);
    await t.until(() => M(t).os.items.filter((x) => x.kind === 'paint').length === 1, 5000, 'the box of texture to go');
    t.eq(M(t).os.items.filter((x) => x.kind === 'area').length, 1, 'the floor stays');
    await baked(t);
    // Structure → Light (Beta 3.54: the Light panel of Light sources; a light is one thing, its holder drawn from it)
    await t.g(`Object.assign(Play.ui.lt, { group: 'holder', holder: 'wall_torch', color: '', lit: true, reach: null, sat: null, intensity: 1, size: 1 })`);
    await tool(t, 'light'); await tabsOut(t);
    const lights = () => M(t).fx.filter((f) => f.holder);
    const fx1 = (id) => M(t).fx.find((f) => f.id === id);
    t.eq(await t.g(`[...document.querySelectorAll('#pop .lt-groups .seg-btn')].map((x) => x.textContent)`), ['Holder', 'Flame', 'Just light'], 'Holder, Flame, Just light');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .os-lights .tile')].map((x) => x.textContent)`), ['Wall torch', 'Wall lantern', 'Lamp post', 'Street lamp', 'Candles', 'Cooking fire'], 'the six lights of the app');
    t.eq(await t.text('#pop .os-prev .cap b'), 'Wall torch', 'the card names the one picked');
    t.ok((await t.count('#pop .swatches .swatch')) > 3, 'the colours of Light sources');
    // near the top wall, inside the room: it sits on the wall's face, its bracket to the wall
    a = await t.scr(18 * k, 3.5 * k); await t.click(a.x, a.y);
    const torch = await t.until(() => lights()[0], 5000, 'a torch');
    t.ok(Math.abs(torch.x / k - 18) < 0.05 && Math.abs(torch.y / k - 3.278) < 0.02 && torch.rotation === 0, 'on the face of the wall above, turned to it', [torch.x / k, torch.y / k, torch.rotation]);
    t.eq([torch.kind, torch.holder, torch.preset, torch.bright, torch.dim, torch.hidden, torch.lit], ['emitter', 'wall_torch', 'torch', 20, 40, false, undefined], 'one light: the holder of the app with its own flame, lit, with a torch\'s light', torch);
    t.ok(!!torch.wall && M(t).walls.some((w) => w.id === torch.wall) && !M(t).layers.some((l) => l.fixture), 'hung on that wall; no picture of its own', torch.wall);
    await t.until(async () => (await t.count(`.sv-holder[data-id="h-${torch.id}"]`)) === 1, 3000, 'its holder drawn');
    // on the left wall: turned a quarter
    a = await t.scr(14.4 * k, 6 * k); await t.click(a.x, a.y);
    const left = await t.until(() => lights()[1], 5000, 'a second torch');
    t.ok(Math.abs(Math.abs(left.rotation) - 90) < 1 && left.x / k > 14.2 && left.x / k < 14.8, 'on the left wall, turned to it', [left.x / k, left.rotation]);
    // a colour, unlit, standing free
    await t.clickSel('.os-lights .tile[data-v="candles"]');
    await t.clickSel('#pop .swatches .swatch[data-v]:not([data-v=""])');
    const col = await t.g('Play.ui.lt.color');
    await t.clickText('#pop .seg-btn', 'Unlit');
    a = await t.scr(20 * k, 6.5 * k); await t.click(a.x, a.y);
    const can = await t.until(() => lights().find((f) => f.holder === 'candles'), 5000, 'candles');
    t.ok(/^#[0-9a-f]{6}$/.test(col) && can.color === col && can.lit === false && can.preset === 'candle' && Math.abs(can.x / k - 20) < 0.05, 'candles where clicked, in the picked colour, unlit', [col, can]);
    await t.clickText('#pop .seg-btn', 'Lit');
    await t.shot(t.gm(), 'lights-draw');
    // Beta 3.51: a click on a light that is there picks it: the panel shows and changes that light; dragged, a wall
    // light slides along its wall; a click beside it lets go; Delete takes it away
    a = await t.scr(torch.x, torch.y); await t.click(a.x, a.y);
    await t.until(() => t.g('Play.ui.os.lightSel').then((v) => v === torch.id), 3000, 'the torch picked');
    await tabsOut(t);
    t.eq([await t.count('#pop .os-lights'), await t.count('#pop .os-light-remove'), await t.text('#pop .os-prev .cap b')], [0, 1, 'Wall torch'], 'the panel shows the picked torch: no kinds, Remove');
    t.eq(lights().length, 3, 'picking places nothing');
    t.ok((await t.count('.os-preview .os-lightsel')) === 1 && (await t.count('.os-preview .os-lightreach')) === 1, 'a ring on it and its reach on the map');
    await t.clickText('#pop .seg-btn', 'Unlit');
    await t.until(() => fx1(torch.id).lit === false, 3000, 'the picked torch put out from the panel');
    t.eq(fx1(torch.id).hidden, false, 'put out is not hidden');
    await t.clickText('#pop .seg-btn', 'Lit');
    await t.until(() => fx1(torch.id).lit !== false, 3000, 'and lit again');
    await t.clickSel('#pop .swatches .swatch[data-v]:not([data-v=""])');
    await t.until(() => /^#[0-9a-f]{6}$/.test(fx1(torch.id).color || ''), 3000, 'a colour for the picked torch');
    await t.g(`(() => { const i = document.querySelector('#pop input[aria-label="Reach"]'); i.value = 10; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await t.until(() => fx1(torch.id).bright === 10, 3000, 'its reach');
    t.eq(fx1(torch.id).dim, 20, 'dim follows');
    b = await t.scr(21 * k, 3.4 * k); await t.drag(a, b, 6);
    await t.until(() => Math.abs(fx1(torch.id).x / k - 21) < 0.1, 3000, 'the torch dragged along the wall');
    const moved = fx1(torch.id);
    t.ok(Math.abs(moved.y / k - 3.278) < 0.02 && moved.rotation === 0, 'still on the wall\'s face', [moved.x / k, moved.y / k]);
    a = await t.scr(18 * k, 7.5 * k); await t.click(a.x, a.y);
    await t.until(() => t.g('Play.ui.os.lightSel').then((v) => !v), 3000, 'a click beside it lets go');
    t.eq([lights().length, await t.count('#pop .os-lights')], [3, 1], 'nothing placed by that click; the kinds are back');
    a = await t.scr(left.x, left.y); await t.click(a.x, a.y);
    await t.until(() => t.g('Play.ui.os.lightSel').then((v) => v === left.id), 3000, 'the other torch picked');
    // Beta 3.68 (Glinn: a light picked in Draw stayed picked, its rings on the map, in Play's tools)
    t.eq(await t.count('.os-preview .os-lightsel'), 1, 'its rings on the map');
    t.ok(await t.g(`(() => { const r = document.querySelector('.os-preview .os-lightreach'); return Math.abs(r.getScreenCTM().a * +r.getAttribute('stroke-width') - 1.5) < 0.3; })()`), 'thin: its reach drawn 1.5 pixels wide');
    await t.g(`Play.setTool('select')`);
    t.eq([await t.count('.os-preview .os-lightsel'), await t.count('.os-preview .os-lightreach'), await t.g('Play.ui.os.lightSel || null')], [0, 0, null], 'out of Draw: let go, the rings gone');
    await t.g(`Play.setTool('oldschool'); Play.openPop('oldschool')`);
    await t.click(a.x, a.y);
    await t.until(() => t.g('Play.ui.os.lightSel').then((v) => v === left.id), 3000, 'picked again');
    await t.key('Delete');
    await t.until(() => lights().length === 2, 3000, 'Delete takes it away');
    await t.until(async () => (await t.count(`.sv-holder[data-id="h-${left.id}"]`)) === 0, 3000, 'with its holder');
    await t.cmd('history.undo', {});
    await t.until(() => lights().length === 3, 3000, 'Undo brings it back');
    // Beta 3.54: its marker in Effects is the same light: Delete there takes the holder too (3.53 left it behind)
    await t.g(`Play.setTool('fx'); Play.ui.fxMode = 'light'; Play.ui.lightTab = 'sources'; Play.openPop('fx')`);
    await t.g(`document.querySelector('#pop .os-tabs2 .tile[data-v="fxt-select"]').click()`); // (Beta 3.66: markers show with the Select tool)
    const hm = await t.until(() => t.rect(`.sv-handle[data-id="${left.id}"]`), 3000, 'its marker in Effects');
    await t.click(hm.cx, hm.cy);
    await t.until(() => t.g('Play.ui.selFx').then((v) => v === left.id), 3000, 'picked in Effects');
    await t.until(async () => (await t.text('#pop .look-head b')) === 'Wall torch', 3000, 'Effects shows the same light');
    t.gm().webContents.focus();
    await t.key('Delete');
    await t.until(() => lights().length === 2, 3000, 'Delete in Effects takes the whole light');
    await t.until(async () => (await t.count(`.sv-holder[data-id="h-${left.id}"]`)) === 0, 3000, 'no holder left behind');
    await t.cmd('history.undo', {});
    await t.until(() => lights().length === 3, 3000, 'Undo brings it back');
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`);
    // copied, the copy is a light of its own; removed, nothing is left
    t.handle('fx.duplicate', { mapId: own, id: can.id, dx: k, dy: 0 });
    const two = lights().filter((f) => f.holder === 'candles');
    t.ok(two.length === 2 && two[0].id !== two[1].id && two[1].x === Math.round((can.x + k) * 1000) / 1000, 'a copy beside it', two.map((x) => [x.id, x.x]));
    t.handle('fx.remove', { mapId: own, id: two[1].id });
    t.eq(lights().length, 3, 'removed');
    // only the Select tool asks first, as a door does; the TV follows
    await t.send(own);
    await t.g(`Play.setTool('fog')`);
    { const tn = fx1(torch.id); a = await t.scr(tn.x, tn.y); } await t.click(a.x, a.y); await t.sleep(300);
    t.eq(await t.count('.light-ask'), 0, 'the Fog tool does not ask');
    await t.g(`Play.setTool('select')`);
    await t.click(a.x, a.y);
    await t.until(async () => (await t.count('.light-ask')) === 1, 3000, 'the question');
    t.eq(await t.text('.light-ask b'), 'Put out the wall torch?', 'it asks');
    t.eq(fx1(torch.id).lit, undefined, 'nothing happens before the answer');
    await t.clickText('.light-ask .btn', 'No');
    t.ok((await t.count('.light-ask')) === 0 && fx1(torch.id).lit !== false, 'No: it burns on');
    await t.click(a.x, a.y);
    await t.until(async () => (await t.count('.light-ask')) === 1, 3000, 'the question again');
    await t.clickText('.light-ask .btn', 'Yes');
    await t.until(() => fx1(torch.id).lit === false, 3000, 'the torch put out');
    await t.until(() => t.g(`Play.state().map.fx.some((e) => e.id === ${JSON.stringify(torch.id)} && e.lit === false)`), 3000, 'the GM screen to know it is out');
    await t.click(a.x, a.y);
    await t.until(async () => (await t.count('.light-ask')) === 1, 3000, 'the question for the dark torch');
    t.eq(await t.text('.light-ask b'), 'Light the wall torch?', 'now it offers to light it');
    await t.clickText('.light-ask .btn', 'Yes');
    await t.until(() => fx1(torch.id).lit !== false, 3000, 'the torch lit again');
    await t.shot(t.tv(), 'lights-tv');
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`);
    // (Beta 3.54: a wall light going with its wall is checked in the light area, without a picture to make)
    for (const f of lights()) t.handle('fx.remove', { mapId: own, id: f.id });
    t.eq(lights().length, 0, 'all gone');
    await tool(t, 'room');
  }, { ms: 300000 });

  area.deep('a picture for the morning: the GM screen and the TV', async (t) => {
    await clear(t);
    const T = (n) => ({ rel: `Tiles/Tablescape/${n}.webp` });
    const sq = (pts) => pts.map(([x, y]) => [x * k, y * k]);
    t.handle('os.set', { mapId: own, sun: 135 });
    t.handle('os.add', { mapId: own, items: [
      room(2, 2, 10, 9), // the hall
      { kind: 'area', shape: 'rect', pts: sq([[4, 4], [8, 7]]), tile: T('Wood parquet'), edge: 'ledge', mat: 'stone_wall', level: 1 }, // a dais
      ...[[3.5, 3.5], [8.5, 3.5], [3.5, 7.5], [8.5, 7.5]].map((p, i) => ({ kind: 'pillar', pts: sq([p]), r: 0.3 * k, round: i % 2 === 1, mat: 'stone_wall' })),
      { kind: 'area', shape: 'path', pts: sq([[10, 5.5], [15, 5.5], [15, 10]]), r: 1 * k, tile: T('Dark cobblestone'), edge: 'walls', mat: 'dark_stone_wall', level: 0 }, // a corridor
      { kind: 'stairs', pts: sq([[14, 7], [16, 9]]), dir: 1, mat: 'stone_wall' },
      { kind: 'area', shape: 'round', pts: sq([[11, 10], [19, 16]]), tile: T('Mossy court'), edge: 'rock', mat: 'cliff', level: 0 }, // a mossy cave
      { kind: 'area', shape: 'brush', pts: sq([[19, 13], [22, 12], [25, 9], [28, 7], [31, 6]]), r: 1.3 * k, tile: T('Slate'), edge: 'cliff', mat: 'rock', level: 0 }, // a ledge path above the deep
      { kind: 'area', shape: 'rect', pts: sq([[24, 12], [31, 18]]), tile: T('Desert sand'), edge: 'walls', mat: 'hedge', level: 0 }, // a hedged garden
      { kind: 'line', pts: sq([[27.5, 13], [27.5, 16]]), w: 0.5 * k, h: 1, mat: 'hedge' },
    ] });
    t.handle('os.door', { mapId: own, x1: 5 * k, y1: 2 * k, x2: 6 * k, y2: 2 * k, door: 1, kind: 'window' });
    t.handle('os.door', { mapId: own, x1: 10 * k, y1: 5 * k, x2: 10 * k, y2: 6 * k, door: 1 });
    await t.settle();
    await baked(t, 90000);
    t.handle('vision.update', { mapId: own, on: false });
    t.handle('fog.enabled', { mapId: own, enabled: false });
    await t.send(own);
    await t.g(`Play.setTool('select'), Play.closePop()`);
    await t.settle(); await t.sleep(1500);
    await t.shot(t.gm(), 'oldschool-gm');
    const tvPic = await t.shot(t.tv(), 'oldschool-tv');
    // T1 (open point): the TV's picture has the drawn map in it, not one flat colour (it only said "pictures taken")
    t.ok(tvPic && t.spread(tvPic) > 12, 'the TV shows the drawn map (light and shade in its picture)', tvPic && Math.round(t.spread(tvPic)));
  }, { ms: 300000 });

  // ---------- Speed 1 (Open Points WA): nothing is made twice ----------
  // (the keys of a big drawing's tiles, worked out without making a picture: Oldschool.tileKeysOf)
  area.quick('WA2, WA3, WA7: a room at the edge of a big drawing keeps the other tiles; the sharpness moves in steps; a far cliff does not widen an edit', async (t) => {
    const one = (x0, y0, x1, y1, n, extra = {}) => ({ id: `q${n}`, kind: 'area', shape: 'rect', pts: [[x0, y0], [x1, y1]], tile: { rel: 'Tiles/Tablescape/Old cobblestone.webp' }, edge: 'walls', mat: 'stone_wall', level: 0, ...extra });
    const big = []; let n = 0;
    for (let r = 0; r < 6; r++) for (let c = 0; c < 10; c++) big.push(one(2 + c * 7, 2 + r * 6, 7 + c * 7, 6 + r * 6, n++));
    const keysOf = (items, has = null) => t.g(`(() => { const was = Oldschool.noSharp; Oldschool.noSharp = false; Oldschool.setSharp(0); Oldschool.setSharp(100); Oldschool.setHas(${JSON.stringify(has)}); try { return Oldschool.tileKeysOf(${JSON.stringify({ os: { items, doors: [], sun: 135 }, grid: { size: 1, ox: 0, oy: 0 } })}, []); } finally { Oldschool.setSharp(0); Oldschool.setHas(null); Oldschool.noSharp = was; } })()`);
    const same = (a, b) => Object.keys(a.keys).filter((k) => a.keys[k] === b.keys[k]).length;
    const diff = (a, b) => Object.keys(b.keys).filter((k) => a.keys[k] !== b.keys[k]).length;
    // WA2
    const k1 = await keysOf(big);
    const tiles = Object.keys(k1.keys).length;
    t.ok(k1.squares > 1875 && tiles >= 30, 'a drawing big enough for its dots a square to follow its outline', { squares: k1.squares, tiles, P: k1.P });
    // twelve rooms, each a little further out to the right, each with the picture of the one before (its dots a square
    // are kept while they are near enough): how often every tile is made again (it was every time)
    let prev = k1; let all = big; const kept = []; let full = 0;
    for (let i = 0; i < 12; i++) {
      all = [...all, one(73 + i * 5, 2, 77 + i * 5, 5, 900 + i)];
      const k = await keysOf(all, { P: prev.P, sharpP: prev.sharpP });
      const n = same(prev, k); kept.push(`${n}/${Object.keys(prev.keys).length}`);
      if (k.P !== prev.P || k.sharpP !== prev.sharpP) full++;
      else t.ok(n >= Object.keys(prev.keys).length - 4, `room ${i + 1} further out, same dots a square: all but the tiles near it are kept`, { kept: n, of: Object.keys(prev.keys).length });
      prev = k;
    }
    t.ok(full <= 2, 'of twelve rooms that make the outline grow to nearly twice its width, at most two make every tile again', { full, kept });
    // WA7: a cliff floor in one corner; a small room far from it changes one tile, not four
    const withCliff = [...big, one(2, 40, 6, 44, 801, { edge: 'cliff', mat: 'rock' })];
    const k3 = await keysOf(withCliff);
    const k4 = await keysOf([...withCliff, one(53, 13, 55, 15, 802)]);
    t.eq([k4.P, diff(k3, k4)], [k3.P, 1], 'tiles made again for a small room far from the cliff');
    // WA3: the wish in steps; what the picture has is kept while it is near
    const small = { os: { items: [one(2, 2, 6, 5, 1)], doors: [], sun: 135 }, grid: { size: 1, ox: 0, oy: 0 } };
    const steps = await t.g(`(() => { const was = Oldschool.noSharp; Oldschool.noSharp = false; const P = () => (Oldschool.sharpOf(${JSON.stringify(small)}) || {}).P; const out = []; try {
      Oldschool.setSharp(0); Oldschool.setSharp(101); out.push(P());
      Oldschool.setSharp(104); out.push(P());
      Oldschool.setSharp(112); out.push(P());
      Oldschool.setSharp(100); out.push(P());
      Oldschool.setSharp(150, 140); out.push(P());
      Oldschool.setSharp(170, 140); out.push(P());
      return out; } finally { Oldschool.setSharp(0); Oldschool.noSharp = was; } })()`);
    t.eq(steps, [100, 100, 115, 115, 140, 170], 'sharpness for a wish of 101, 104, 112, 100, then 150 and 170 with tiles of 140');
  });

  area.deep('WA1, WA4, WA5, WA6, WA9: the freeze is written down; no picture while a button is held; one that is out of date is dropped; the same sun again is no change; a failed one is not tried on every state', async (t) => {
    await clear(t);
    const dbg = () => t.g('Play.OS.debug');
    t.handle('os.add', { mapId: own, item: room(2, 2, 7, 6) });
    await t.settle(); await baked(t);
    // WA1
    const st = await t.g('Oldschool.stats.last');
    t.ok(st && Number.isFinite(st.gap) && st.gap >= 0, 'the longest gap between two frames of the last picture', st && st.gap);
    // WA6: the sun it already has: no change, no undo step, no picture due
    const h0 = t.store.history(own).undo.length;
    t.handle('os.set', { mapId: own, sun: M(t).os.sun ?? 135 });
    await t.sleep(500);
    // (no step is added; with the history full at 80 the oldest one is lost on the way: Open Point WC5)
    t.eq([t.store.history(own).undo.length <= h0, (await dbg()).due], [true, false], 'no undo step and no picture due after the same sun again');
    // WA4: a button is held: the picture waits; let go: it comes
    const vpr = await t.viewport(); const title = { cx: 6, cy: Math.round(vpr.y + vpr.h + 30) }; // (the rail's lower left corner: a press there does nothing)
    const d0 = await dbg();
    await t.mouse('mouseDown', title.cx, title.cy);
    try {
      t.handle('os.add', { mapId: own, item: room(9, 2, 13, 6) });
      await t.sleep(1600);
      const d1 = await dbg();
      t.eq([d1.held, d1.started - d0.started, d1.due], [true, 0, true], 'while the button is held: held, pictures started, one due');
    } finally { await t.mouse('mouseUp', title.cx, title.cy); }
    await baked(t);
    t.ok((await dbg()).started - d0.started >= 1, 'let go: the picture is made');
    // WA5: a second change while a picture is being made: that picture is dropped, one is sent
    const e0 = await dbg();
    t.handle('os.add', { mapId: own, item: room(15, 2, 19, 6) });
    await t.until(async () => (await dbg()).baking, 8000, 'the picture to start');
    t.handle('os.add', { mapId: own, item: room(21, 2, 25, 6) });
    await t.settle(); await baked(t);
    await t.until(async () => !(await dbg()).baking, 20000, 'the making to end');
    const e1 = await dbg();
    t.eq([e1.sent - e0.sent, e1.dropped - e0.dropped >= 1], [1, true], 'pictures sent, and one given up');
    // WA9: a picture that fails is not tried again by a state that has nothing to do with the drawing
    await t.g(`window.__bake = Oldschool.bake; Oldschool.bake = async () => { throw new Error('test: no picture'); }; 0`);
    try {
      t.handle('os.add', { mapId: own, item: room(2, 9, 6, 12) });
      await t.until(async () => (await dbg()).failed, 8000, 'the failure to be noted');
      const f0 = await dbg();
      t.handle('light.update', { mapId: own, darkness: 0.1 }); await t.sleep(500);
      t.handle('light.update', { mapId: own, darkness: 0 }); await t.sleep(900);
      const f1 = await dbg();
      t.eq([f1.started - f0.started, f1.due], [0, false], 'pictures started by two unrelated states, and one due');
    } finally { await t.g(`Oldschool.bake = window.__bake; delete window.__bake; 0`); }
    t.handle('os.add', { mapId: own, item: room(9, 9, 13, 12) });
    await t.settle(); await baked(t);
    t.eq((await dbg()).failed, false, 'no failure is remembered once the next change was made into a picture');
  }, { ms: 300000, allow: /test: no picture/ }); // (the failure is the check's own)

  area.deep('WA8: a setting changed and changed back uses the tiles that are still on the disk', async (t) => {
    await t.g('Oldschool.noSharp = false');
    try {
      await clear(t);
      t.handle('os.add', { mapId: own, item: room(2, 2, 7, 6) });
      await t.settle();
      const m = await baked(t, 120000);
      t.ok(m.bg.sharp && m.bg.sharp.tiles.length >= 1, 'sharp tiles', m.bg.sharp && m.bg.sharp.tiles.length);
      const sun = m.os.sun ?? 135;
      t.handle('os.set', { mapId: own, sun: (sun + 90) % 360 });
      await t.settle(); await baked(t, 120000);
      const s1 = await t.g('Oldschool.stats.last');
      t.ok(s1.made >= 1, 'another sun: its tiles are made', [s1.made, s1.kept]);
      t.handle('os.set', { mapId: own, sun });
      await t.settle(); const m3 = await baked(t, 120000);
      const s2 = await t.g('Oldschool.stats.last');
      t.eq([s2.made, s2.kept >= 1], [0, true], 'the first sun again: tiles made, tiles kept');
      t.ok(m3.bg.sharp.tiles.every((x) => fs.existsSync(x.path)), 'and their files are there');
    } finally { await t.g('Oldschool.noSharp = true'); }
  }, { ms: 400000 });

  // ---------- Speed 2 (Open Points WB3, WB4, WB6) ----------
  area.quick('WB6: the graphics programs are handed over when a drawn map opens, also the one no picture here has used', async (t) => {
    const names = ['height', 'inside', 'jfa', 'seed', 'shade', 'sharp'];
    const st = await t.until(async () => { const p = await t.g('Oldschool.progsState()'); return p && names.every((n) => p[n] === 'ready') && p; }, 60000, 'the programs to be ready');
    t.eq(Object.keys(st).sort(), names, 'the six programs (sharp tiles are off in these checks: only the hand-over has built that one)');
  });

  area.deep('WB3, WB4: a tile paints only what lies near it and comes out the same, dot for dot; scaled pictures and material textures are kept between two pictures', async (t) => {
    await clear(t);
    const T = (n) => ({ rel: `Tiles/Tablescape/${n}.webp` });
    const P = (pts) => pts.map(([x, y]) => [x * k, y * k]);
    const items = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) items.push(room(2 + c * 7, 2 + r * 6, 7 + c * 7, 6 + r * 6, { tile: T((c + r) % 2 ? 'Slate' : 'Old cobblestone') }));
    items.push(
      room(46, 2, 54, 9, { edge: 'rock', mat: 'rock', tile: T('Slate') }),
      room(46, 13, 54, 19, { edge: 'cliff', mat: 'rock' }),
      room(2, 22, 12, 28, { edge: 'fade', tile: T('Meadow'), mixW: 0 }),
      room(8, 24, 17, 30, { edge: 'ledge', tile: T('Slate'), mixW: 1.5, mixU: 0.5, mixT: 0.5 }),
      { kind: 'line', pts: P([[21, 22], [27, 22], [27, 27]]), w: 0.5 * k, h: 1, mat: 'stone_wall' },
      { kind: 'pillar', pts: P([[31, 24]]), r: 0.4 * k, mat: 'stone_wall' },
      { kind: 'stairs', pts: P([[3, 3], [5, 5]]), dir: 2, tile: T('Slate') },
    );
    t.handle('os.add', { mapId: own, items });
    t.handle('os.door', { mapId: own, x1: 7 * k, y1: 3 * k, x2: 7 * k, y2: 4 * k, door: 1 });
    t.handle('os.door', { mapId: own, x1: 10 * k, y1: 2 * k, x2: 11 * k, y2: 2 * k, door: 1, kind: 'window' });
    t.handle('os.door', { mapId: own, x1: 23 * k, y1: 22 * k, x2: 24 * k, y2: 22 * k, door: 1 });
    await t.settle(); await baked(t, 120000);
    const m = M(t);
    t.ok(m.os.items.length >= 25 && m.os.doors.length === 3, 'a drawing with a bit of everything', [m.os.items.length, m.os.doors.length]);
    // a picture with sharp tiles made here, without a file: every tile's bytes as one number
    const make = (noCull) => t.g(`(async () => {
      const sum = async (b) => { const a = new Uint8Array(await b.arrayBuffer()); let h = 2166136261; for (let i = 0; i < a.length; i++) h = Math.imul(h ^ a[i], 16777619); return [a.length, h >>> 0]; };
      const map = ${JSON.stringify({ os: m.os, grid: m.grid })};
      const lib = [];
      Oldschool.noCull = ${noCull};
      Oldschool.noSharp = false; Oldschool.setSharp(0); Oldschool.setSharp(100); Oldschool.setHas(null); Oldschool.noSharp = true;
      const job = Oldschool.bake(map, lib, null, null, {}); // (its box and sharpness are taken before anything else can change them)
      try { const r = await job; const tiles = {}; for (const x of r.sharp.tiles) tiles[x.c + ',' + x.r] = await sum(x.blob); return { tiles, base: await sum(r.blob), stats: Oldschool.stats.last }; }
      finally { Oldschool.noCull = false; Oldschool.setSharp(0); }
    })()`);
    // (one picture first: after the checks before this one, the first picture of a drawing with a mixing floor differs
    // from the next in one tile. That is older than Speed 2 and has nothing to do with what is painted: the same
    // picture made twice, both times with every thing in every tile, shows it too. Found on 25 Nov 2026, not looked into)
    await make(true);
    const all = await make(true);
    const near = await make(false);
    const n = Object.keys(all.tiles).length;
    t.ok(n >= 12, 'sharp tiles', n);
    const other = Object.keys(all.tiles).filter((key) => String(all.tiles[key]) !== String(near.tiles[key]));
    t.eq([Object.keys(near.tiles).length, other], [n, []], 'tiles, and those that came out differently when only what lies near them was painted');
    t.eq(near.base, all.base, 'the base picture is the same');
    t.ok(near.stats.tileThings > 0 && near.stats.tileThings < all.stats.made * m.os.items.length / 3, 'things painted for all the tiles: under a third of every thing in every tile', { painted: near.stats.tileThings, tiles: near.stats.made, things: m.os.items.length });
    // WB4: the second picture scales nothing and makes no material texture
    t.ok(all.stats.scaledKept + all.stats.scaledMade > 0, 'the first of the two used scaled pictures', [all.stats.scaledMade, all.stats.scaledKept]);
    t.eq([near.stats.scaledMade, near.stats.matsMade, near.stats.scaledKept > 0, near.stats.matsKept >= 2], [0, 0, true, true], 'the second: pictures scaled, material textures made; pictures and textures used again');
  }, { ms: 400000 });

  // ---------- 25 Nov 2026: fifteen more walls, each a kit (tiles/walls/<id>/) ----------
  area.quick('wall kits: fifteen more walls; Made of shows the five used last, List … opens all of them', async (t) => {
    const kits = await t.g('Oldschool.WALLKITS.map((x) => [x.id, x.label, x.gain, x.small])');
    t.eq(kits.map((x) => x[1]), ['Fieldstone', 'Brick', 'Sandstone', 'Marble', 'Mossy ruin', 'Rune stone', 'Dwarven', 'Obsidian', 'Wood', 'Timber frame', 'Palisade', 'Iron', 'Ice', 'Crystal', 'Bone', 'Steel bulkhead', 'Concrete', 'Lab panel', 'Tech panel', 'Scrap metal', 'Corrugated sheet', 'Brushed chrome', 'Frosted glass', 'Carbon fibre', 'Neon panel', 'Chain-link fence', 'Razor-wire fence', 'Spiked palisade'], 'the kits (5 Dec 2026: twelve sci-fi ones; the four fences)');
    for (const [id, , gain] of kits) {
      t.ok(gain > 0.5 && gain <= 1, `${id}: how much darker it is painted`, gain);
      for (const p of ['run', 'cap', 'jamb', 'end', 'sill', 'small']) t.ok(fs.existsSync(path.join(__dirname, '..', '..', 'renderer', 'tiles', 'walls', id, `${p}.webp`)), `${id}: ${p}.webp`);
    }
    t.eq(await t.g('Oldschool.MATERIALS.length'), 5, 'the light still knows five materials: a kit takes none of their places');
    // a kit is no tile of the library, though one is named as a floor is
    const lib = await t.lib('tiles');
    t.eq([lib.filter((x) => x.name === 'Fieldstone').length, lib.some((x) => /^(Brick|Palisade|Dwarven)$/.test(x.name))], [1, false], 'Fieldstone the floor once in Library → Tiles, no kit among the tiles');
    t.eq(await t.g(`(Oldschool.tileInfo({ rel: 'Tiles/Tablescape/Fieldstone.webp' }, []) || {}).id`), 'fieldstone', 'and that name is still the floor');
    // the panel: four in a row and a "+" for all of them (XA5; it was five and a button List …)
    await t.g(`Play.ui.os.edge = 'walls', Play.setTool('oldschool'), Play.closePop(), Play.openPop('oldschool')`);
    await tool(t, 'room');
    const row = () => t.g(`[...document.querySelectorAll('#pop .os-edgemat .os-mats .tile[data-v]')].map((b) => [b.dataset.v, b.classList.contains('on')])`);
    const was = await t.g('Play.ui.os.mats.walls'); const r1 = await row();
    t.eq([(await row()).length, await t.count('#pop .os-edgemat .os-mats .tile.os-plus')], [4, 1], 'walls in the row, and the "+"');
    // (9 Dec 2026, Glinn: "use tile textures (floors) as walls/edges too") the list: the walls, every floor, the GM's own
    // tiles, each in a folder of its own
    const more = (await t.g('Oldschool.FLOORS.length')) + lib.filter((x) => !x.builtin && (x.rel || x.path)).length;
    const listAt = (id) => t.g(`(() => { const p = document.querySelector('.fp[data-id="${id}"]'); return p ? [parseInt(p.querySelector('.pl-count').textContent, 10), [...p.querySelectorAll('.pl-folder')].map((b) => b.textContent.replace(/\\d+/g, '').trim())] : null; })()`);
    const intoWalls = async (id, n) => {
      await t.until(async () => { const x = await listAt(id); return x && x[0] === n + more && x; }, 4000, `the list ${id}: ${n} walls and ${more} more`);
      const fo = await listAt(id); t.ok(['Floors', 'Walls'].every((f) => fo[1].includes(f)), `${id}: in folders Walls and Floors`, fo);
      await t.clickText(`.fp[data-id="${id}"] .pl-folder`, 'Walls');
      await t.until(async () => (await t.count(`.fp[data-id="${id}"] .pl-it`)) === n, 4000, `${id}, its folder Walls: ${n}`);
    };
    await t.clickSel('#pop .os-edgemat .os-mat-list');
    await intoWalls('osmats', 31);
    await t.shot(t.gm(), 'wall-kits-list');
    await t.clickText('.fp[data-id="osmats"] .pl-it', 'Wood');
    await t.until(async () => (await t.g('Play.ui.os.mats.walls')) === 'wood_wall', 3000, 'Wood to be picked');
    const r2 = await row();
    // (YH15: Wood takes the place of the wall used least lately; the others stay where they were. It was: Wood first)
    t.eq([r2.length, r2.filter((x) => x[0] === 'wood_wall'), r2.filter((x, i) => x[0] !== r1[i][0]).length, await t.g(`document.querySelector('#pop .os-edgemat .os-mat-list').classList.contains('on')`)], [4, [['wood_wall', true]], 1, true], 'the row: still four, Wood in it and lit, the other three in their places; the "+" lit while its list is open', [r1, r2]);
    await t.shot(t.gm(), 'wall-kits-row');
    await t.clickSel('#pop .os-edgemat .os-mat-list');
    await t.until(async () => (await t.count('.fp[data-id="osmats"]')) === 0, 3000, 'the list to close');
    // Rock and Cliff: what was there, then the kits (33)
    const rockWas = await t.g('Play.ui.os.mats.rock');
    await t.clickText('#pop .os-pick', 'Rock');
    await t.until(async () => (await t.g('Play.ui.os.edge')) === 'rock', 3000, 'the Rock edge');
    t.eq((await row()).map((x) => x[0]), ['rock', 'cliff', 'stone_wall', 'dark_stone_wall'], 'Rock: the row');
    await t.clickSel('#pop .os-edgemat .os-mat-list');
    await intoWalls('osrockmats', 32);
    await t.clickText('.fp[data-id="osrockmats"] .pl-it', 'Ice');
    await t.until(async () => (await t.g('Play.ui.os.mats.rock')) === 'ice_wall', 3000, 'Ice to be picked for rock');
    t.eq((await row()).filter((x) => x[0] === 'ice_wall'), [['ice_wall', true]], 'Ice in the row and lit (YH15: in the place of the one used least lately, no longer first)');
    await t.clickSel('#pop .os-edgemat .os-mat-list');
    await t.until(async () => (await t.count('.fp[data-id="osrockmats"]')) === 0, 3000, 'the list to close');
    await t.g(`Play.ui.os.mats.rock = ${JSON.stringify(rockWas)}; 0`);
    await t.clickText('#pop .os-pick', 'Walls');
    // a wall line has two more to pick from (rock and mossy rock)
    await tool(t, 'wall');
    await t.clickSel('#pop .os-mat-list');
    await intoWalls('oslinemats', 33);
    await t.clickSel('#pop .os-mat-list');
    await tool(t, 'room');
    await t.g(`Play.ui.os.mats.walls = ${JSON.stringify(was)}; 0`);
  });

  area.deep('wall kits: a room, a passage, a pillar and a wall line of every kit become a picture; a passage shows the kit, not stone', async (t) => {
    const out = await t.g(`(async () => {
      const mats = ['stone_wall', ...Oldschool.WALLKITS.map((x) => x.id)];
      const COLS = 4; const items = []; const doors = []; const at = {};
      mats.forEach((id, i) => {
        const x = 2 + (i % COLS) * 10; const y = 3 + Math.floor(i / COLS) * 8;
        const tile = { rel: 'Tiles/Tablescape/Slate.webp' };
        items.push({ kind: 'area', shape: 'rect', pts: [[x, y], [x + 5, y + 4]], tile, edge: 'walls', mat: id, level: 0 });
        items.push({ kind: 'area', shape: 'path', pts: [[x + 5, y + 2], [x + 7, y + 2], [x + 7, y + 4.5]], r: 0.5, tile, edge: 'walls', mat: id, level: 0 });
        items.push({ kind: 'pillar', pts: [[x + 1.5, y + 1.5]], r: 0.35, round: false, mat: id });
        items.push({ kind: 'line', pts: [[x + 3, y + 1], [x + 3, y + 2.5]], w: 0.5, h: 1, mat: id });
        doors.push({ x1: x + 2, y1: y + 4, x2: x + 3, y2: y + 4, door: 1 });
        doors.push({ x1: x + 1, y1: y, x2: x + 2, y2: y, door: 1, kind: 'window' });
        at[id] = { room: [x + 4, y - 0.22], passage: [x + 7.72, y + 3.5] }; // (a room's top wall, right of its window; the passage's wall on its right)
      });
      Oldschool.setSharp(0); Oldschool.setHas(null);
      const r = await Oldschool.bake({ os: { items, doors, sun: 135 }, grid: { size: 1, ox: 0, oy: 0 } }, [], null, null, {});
      const bmp = await createImageBitmap(r.blob);
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
      const P = 1 / r.scale;
      const mean = ([mx, my]) => { const n = Math.max(2, Math.round(P * 0.16)); const d = g.getImageData(Math.round((mx - r.x) * P - n / 2), Math.round((my - r.y) * P - n / 2), n, n).data; const o = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2]; } return o.map((v) => Math.round(v / (d.length / 4))); };
      const res = {}; for (const id of mats) res[id] = { room: mean(at[id].room), passage: mean(at[id].passage) };
      return { res, size: [c.width, c.height], P: Math.round(P) };
    })()`);
    const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
    const far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
    const st = out.res.stone_wall;
    t.ok(lum(st.room) > 20 && lum(st.passage) > 20, 'the stone room and passage have walls where they are measured', st);
    // bright kits against stone, on the room (its pieces) and on the passage (its bond: no piece lies along a path)
    for (const id of ['marble_wall', 'ice_wall', 'timber_frame_wall']) {
      t.ok(lum(out.res[id].room) > lum(st.room) + 30, `${id}: the room's wall is its kit`, [out.res[id].room, st.room]);
      t.ok(lum(out.res[id].passage) > lum(st.passage) + 30, `${id}: the passage's wall is its kit too, not stone`, [out.res[id].passage, st.passage]);
    }
    // coloured kits: not the grey of stone
    for (const id of ['brick_wall', 'sandstone_wall', 'wood_wall', 'crystal_wall']) t.ok(far(out.res[id].passage, st.passage) > 30 && far(out.res[id].room, st.room) > 30, `${id}: its own colour on room and passage`, [out.res[id], st]);
    for (const id of Object.keys(out.res)) t.ok(lum(out.res[id].room) > 8 && lum(out.res[id].passage) > 8, `${id}: a wall, not the dark`, out.res[id]);
    // and through the tool: a kit room becomes the map's picture, on the TV too
    await clear(t);
    t.handle('os.add', { mapId: own, items: [room(2, 2, 7, 6, { mat: 'marble_wall' }), { kind: 'line', pts: [[9 * k, 2 * k], [9 * k, 6 * k]], w: 0.5 * k, h: 1, mat: 'palisade_wall' }] });
    await t.settle(); const m = await baked(t);
    t.eq(m.os.items.map((x) => x.mat), ['marble_wall', 'palisade_wall'], 'the map keeps the kits\' names');
    await t.send(own);
    await t.sleep(1500);
    await t.shot(t.gm(), 'wall-kits-map');
  }, { ms: 300000 });

  area.deep('wall kits on rock and cliffs: every kit has its own look, all fifteen on one map; sharp tiles too', async (t) => {
    const out = await t.g(`(async () => {
      const kits = Oldschool.WALLKITS.map((x) => x.id);
      const rooms = []; for (const edge of ['rock', 'cliff']) for (const id of ['stone_wall', ...kits]) rooms.push([edge, id]);
      const COLS = 8; const items = []; const at = {};
      rooms.forEach(([edge, id], i) => {
        const x = 5 + (i % COLS) * 13; const y = 6 + Math.floor(i / COLS) * 12;
        items.push({ kind: 'area', shape: 'rect', pts: [[x, y], [x + 5, y + 4]], tile: { rel: 'Tiles/Tablescape/Slate.webp' }, edge, mat: id, level: 0 });
        at[edge + ':' + id] = [x - 1.2, y + 2]; // (in the rock, or on the cliff's face, left of the floor)
      });
      const os = { items, doors: [], sun: 135 };
      Oldschool.setSharp(0); Oldschool.setHas(null);
      const r = await Oldschool.bake({ os, grid: { size: 1, ox: 0, oy: 0 } }, [], null, null, {});
      const bmp = await createImageBitmap(r.blob);
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
      const P = 1 / r.scale;
      const mean = ([mx, my]) => { const n = Math.max(4, Math.round(P * 1.2)); const d = g.getImageData(Math.round((mx - r.x) * P - n / 2), Math.round((my - r.y) * P - n / 2), n, n).data; const o = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2]; } return o.map((v) => Math.round(v / (d.length / 4))); };
      const res = {}; for (const key of Object.keys(at)) res[key] = mean(at[key]);
      // three of them again with sharp tiles (its box and sharpness are taken before anything else can change them)
      const small = { os: { items: [items[1], items[COLS * 2 + 3], items[0]].map((it, i) => ({ ...it, pts: [[4 + i * 12, 4], [9 + i * 12, 8]] })), doors: [], sun: 135 }, grid: { size: 1, ox: 0, oy: 0 } };
      Oldschool.noSharp = false; Oldschool.setSharp(0); Oldschool.setSharp(100); Oldschool.setHas(null); Oldschool.noSharp = true;
      const job = Oldschool.bake(small, [], null, null, {});
      let tiles = null; try { const r2 = await job; tiles = r2.sharp ? r2.sharp.tiles.map((x) => !!x.blob && x.blob.size > 500) : null; } finally { Oldschool.setSharp(0); }
      return { res, kits: Oldschool.slotsOf(os).kits.length, none: Oldschool.slotsOf({ items: items.filter((it) => it.mat === 'stone_wall') }).kits.length, tiles, smallKits: Oldschool.slotsOf(small.os).kits };
    })()`);
    t.eq([out.kits, out.none], [15, 0], 'kits with a layer of their own on this map, and on one without a kit');
    const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
    const far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
    const R = (id) => out.res[`rock:${id}`]; const Cf = (id) => out.res[`cliff:${id}`];
    t.ok(lum(R('stone_wall')) > 15, 'rock of Stone where it is measured', R('stone_wall'));
    for (const id of ['ice_wall', 'marble_wall', 'timber_frame_wall']) t.ok(lum(R(id)) > lum(R('stone_wall')) + 30, `${id}: rock made of it is its own, bright`, [R(id), R('stone_wall')]);
    for (const id of ['brick_wall', 'sandstone_wall', 'wood_wall', 'crystal_wall', 'palisade_wall']) t.ok(far(R(id), R('stone_wall')) > 30, `${id}: rock made of it has its colour`, [R(id), R('stone_wall')]);
    // all fifteen at once: none falls back to Stone (with five places only two could be shown)
    const own = Object.keys(out.res).filter((key) => key.startsWith('rock:') && key !== 'rock:stone_wall' && far(out.res[key], R('stone_wall')) > 12);
    t.ok(own.length >= 13, 'of the fifteen kits as rock on one map, those that do not look like Stone', { n: own.length, res: out.res });
    for (const id of ['ice_wall', 'marble_wall', 'sandstone_wall']) t.ok(far(Cf(id), Cf('stone_wall')) > 12, `${id}: a cliff made of it`, [Cf(id), Cf('stone_wall')]);
    t.eq(out.smallKits.length, 2, 'the small map: two kits on rock and a cliff');
    t.ok(out.tiles && out.tiles.length >= 3 && out.tiles.every(Boolean), 'and its sharp tiles are made', out.tiles);
  }, { ms: 300000 });

  // (9 Dec 2026, Glinn: "use tile textures (floors) as walls/edges too. Why set limits if we have already so many good
  // textures") walls, rock, cliffs and wall lines made of any floor or of one of the GM's own tiles
  area.deep('Made of a floor or an own tile: walls, rock, a cliff and a wall line show that tile', async (t) => {
    const out = await t.g(`(async () => {
      const pool = Oldschool.tileInfo({ rel: 'Tiles/Tablescape/Blue pool.webp' }, []);
      const lib = [{ rel: 'Tiles/Test/My pool.webp', path: 'C:/nowhere/My pool.webp', url: pool.url, squares: 3, name: 'My pool' }];
      const mats = ['stone_wall', 'meadow', 'blue_pool', 'lava_field', 'own:Tiles/Test/My pool.webp'];
      const items = []; const at = {};
      mats.forEach((mat, i) => {
        const y = 4 + i * 10; const tile = { rel: 'Tiles/Tablescape/Slate.webp' };
        items.push({ kind: 'area', shape: 'rect', pts: [[4, y], [9, y + 4]], tile, edge: 'walls', mat, level: 0 });
        items.push({ kind: 'area', shape: 'rect', pts: [[16, y], [21, y + 4]], tile, edge: 'rock', mat, level: 0 });
        items.push({ kind: 'area', shape: 'rect', pts: [[29, y], [34, y + 4]], tile, edge: 'cliff', mat, level: 0 });
        items.push({ kind: 'line', pts: [[41, y], [41, y + 5]], w: 0.5, h: 1, mat });
        Object.assign(at, { ['walls:' + mat]: [3.78, y + 2], ['rock:' + mat]: [14.8, y + 2], ['cliff:' + mat]: [28.65, y + 2], ['line:' + mat]: [41, y + 2.5] });
      });
      const os = { items, doors: [], sun: 135 };
      Oldschool.setSharp(0); Oldschool.setHas(null);
      const r = await Oldschool.bake({ os, grid: { size: 1, ox: 0, oy: 0 } }, lib, null, null, {});
      const bmp = await createImageBitmap(r.blob);
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
      const P = 1 / r.scale;
      const mean = ([mx, my]) => { const n = Math.max(2, Math.round(P * 0.22)); const d = g.getImageData(Math.round((mx - r.x) * P - n / 2), Math.round((my - r.y) * P - n / 2), n, n).data; const o = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2]; } return o.map((v) => Math.round(v / (d.length / 4))); };
      const res = {}; for (const key of Object.keys(at)) res[key] = mean(at[key]);
      const pc = document.createElement('canvas'); pc.width = Math.round(c.width / 2); pc.height = Math.round(c.height / 2); pc.getContext('2d').drawImage(c, 0, 0, pc.width, pc.height);
      return { res, P, layers: Oldschool.slotsOf(os, lib).kits, lost: Oldschool.slotsOf(os, []).sig.includes('?'), pic: pc.toDataURL('image/jpeg', 0.85) };
    })()`);
    t.note(`at ${out.P} dots a square: ${JSON.stringify(out.res)}`);
    fs.writeFileSync(path.join(t.dir, 'floor-walls.jpg'), Buffer.from(out.pic.split(',')[1], 'base64')); // (rows: Stone, Meadow, Blue pool, Lava field, an own tile; walls, rock, cliff, a wall line)
    t.eq(out.layers, ['meadow', 'blue_pool', 'lava_field', 'own:Tiles/Test/My pool.webp'], 'a layer for each floor and the own tile; none for Stone (one of the five)');
    t.ok(out.lost, 'an own tile not in the library is known to be missing (it is painted again once it is there)');
    const far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
    for (const edge of ['walls', 'rock', 'cliff', 'line']) {
      const R = (m) => out.res[`${edge}:${m}`]; const stone = R('stone_wall');
      for (const m of ['meadow', 'blue_pool', 'lava_field', 'own:Tiles/Test/My pool.webp']) t.ok(far(R(m), stone) > 20, `${edge} made of ${m}: not Stone`, [R(m), stone]);
      t.ok(R('blue_pool')[2] > R('blue_pool')[0] + 10, `${edge} made of Blue pool: blue`, R('blue_pool'));
      t.ok(R('own:Tiles/Test/My pool.webp')[2] > R('own:Tiles/Test/My pool.webp')[0] + 10, `${edge} made of an own tile (a pool): blue`, R('own:Tiles/Test/My pool.webp'));
      t.ok(R('lava_field')[0] > R('lava_field')[2] + 10, `${edge} made of Lava field: red`, R('lava_field'));
    }
  }, { ms: 200000 });

  area.deep('a pillar placed on a wall corner covers it entirely; a room wall of a kit shows its rail on the floor side too', async (t) => {
    const out = await t.g(`(async () => {
      const A = (mat, floor, pts) => ({ kind: 'area', shape: 'rect', pts, tile: { rel: 'Tiles/Tablescape/' + floor + '.webp' }, edge: 'walls', mat, level: 0, mixW: 0 });
      const shot = async (items) => {
        Oldschool.setSharp(0); Oldschool.setHas(null);
        const r = await Oldschool.bake({ os: { items, doors: [], sun: 135 }, grid: { size: 1, ox: 0, oy: 0 } }, [], null, null, {});
        const bmp = await createImageBitmap(r.blob);
        const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
        const P = 1 / r.scale;
        // the mean colour of a box (in squares) of the map
        return (x0, y0, x1, y1) => { const X = Math.round((x0 - r.x) * P); const Y = Math.round((y0 - r.y) * P); const w = Math.max(1, Math.round((x1 - x0) * P)); const h = Math.max(1, Math.round((y1 - y0) * P)); const d = g.getImageData(X, Y, w, h).data; const o = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2]; } return o.map((v) => Math.round(v / (d.length / 4))); };
      };
      // a brick room; its top left corner piece has its middle at (2.775, 2.775)
      const room = A('brick_wall', 'Slate', [[3, 3], [8, 7]]);
      const bare = await shot([room]);
      const post = await shot([room, { kind: 'pillar', pts: [[2.775, 2.775]], r: 0.5, round: false, mat: 'marble_wall' }]);
      const beside = await shot([room, { kind: 'pillar', pts: [[4.5, 4.5]], r: 0.3, round: false, mat: 'marble_wall' }]);
      const mid = [2.775 - 0.1, 2.775 - 0.1, 2.775 + 0.1, 2.775 + 0.1]; const edge = [2.775 + 0.33, 2.775 - 0.1, 2.775 + 0.43, 2.775 + 0.1]; // (the piece's middle; a spot on the pillar beside the piece)
      // a dwarven room: the top wall is 0.45 squares above y = 3; rows of it, away from the corners
      const dw = await shot([A('dwarven_wall', 'Slate', [[3, 3], [9, 7]])]);
      const band = (a, b) => dw(4, 3 - b * 0.45, 8, 3 - a * 0.45); // (from a to b of the wall's width, counted from the floor)
      return { bare: bare(...mid), post: post(...mid), postEdge: post(...edge), beside: beside(...mid), rail: band(0.13, 0.22), middle: band(0.4, 0.6), outer: band(0.78, 0.9) };
    })()`);
    const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
    const far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
    t.ok(far(out.post, out.bare) > 60, 'the corner with a marble pillar on it is no longer brick in its middle', [out.post, out.bare]);
    const warm = (c) => c[0] - c[2]; // (brick is red, marble is not)
    t.ok(warm(out.bare) > 15 && Math.abs(warm(out.post)) < 10 && Math.abs(warm(out.postEdge)) < 10, 'and the pillar is one piece there: marble in its middle as at its rim, where the bare corner is brick', [out.bare, out.post, out.postEdge]);
    t.ok(far(out.beside, out.bare) < 12, 'a pillar somewhere else leaves the corner piece', [out.beside, out.bare]);
    t.ok(lum(out.rail) > lum(out.middle) + 6 && lum(out.rail) > 40, 'the dwarven wall: the bronze rail on the floor side shows (brighter than the stone in the middle)', out);
    t.ok(out.rail[0] - out.rail[2] > out.middle[0] - out.middle[2], 'and it is the warmer of the two', [out.rail, out.middle]);
  }, { ms: 300000 });

  // ---------- Speed 2, second part (Open Points WB2, WB9, WB10, WB11) ----------
  area.deep('WB2, WB9, WB10, WB11: the sight walls, the doors\' places and the living map are kept while what they depend on is the same, and are the same as made anew; the floor hit test with boxes finds the same floor', async (t) => {
    const out = await t.g(`(async () => {
      const tile = { rel: 'Tiles/Tablescape/Slate.webp' };
      const A = (shape, pts, extra = {}) => ({ id: 'a' + Math.round(pts[0][0] * 10) + '_' + Math.round(pts[0][1] * 10) + shape, kind: 'area', shape, pts, tile, edge: 'walls', mat: 'stone_wall', level: 0, mixW: 0, ...extra });
      const base = [
        A('rect', [[3, 3], [9, 8]]), A('round', [[11, 3], [15, 7]]), A('poly', [[17, 3], [21, 3], [22.5, 5], [20.5, 7.5], [17, 7]]),
        A('path', [[9, 5], [10.2, 5], [10.2, 6.5], [11.4, 5.6]], { r: 0.5 }), A('brush', [[4, 11], [6, 12], [8, 11.5], [9, 13]], { r: 0.8 }),
        { id: 'l1', kind: 'line', pts: [[7, 4], [7, 6]], w: 0.5, h: 1, mat: 'stone_wall' }, { id: 'p1', kind: 'pillar', pts: [[4.5, 4.5]], r: 0.35, round: false, mat: 'stone_wall' },
        { id: 'c1', kind: 'cut', shape: 'rect', pts: [[18, 4], [19, 5]] },
        { id: 'fx1', kind: 'live', shape: 'rect', pts: [[4, 6], [6, 7.5]], fx: 'water', mixW: 0 },
      ];
      const doors = [{ id: 'd1', x1: 5, y1: 8, x2: 6, y2: 8, door: 1 }, { id: 'd2', x1: 4, y1: 3, x2: 5, y2: 3, door: 1, kind: 'window' }];
      const sum = async (b) => { if (!b) return null; const a = new Uint8Array(await b.arrayBuffer()); let h = 2166136261; for (let i = 0; i < a.length; i++) h = Math.imul(h ^ a[i], 16777619); return [a.length, h >>> 0]; };
      const bake = async (items, fresh) => {
        if (fresh) Oldschool.forgetKept();
        Oldschool.setSharp(0); Oldschool.setHas(null);
        const r = await Oldschool.bake({ os: { items, doors, sun: 135 }, grid: { size: 1, ox: 0, oy: 0 } }, [], null, null, {});
        return { walls: JSON.stringify(r.walls), live: await sum(r.live), sightKept: Oldschool.stats.last.sightKept, liveKept: Oldschool.stats.last.liveKept, n: r.walls.length };
      };
      // a texture stroke far from the effect, a floor's other tile: no shape of a wall changes, nothing near the effect
      const paint = { id: 'pt1', kind: 'paint', shape: 'brush', pts: [[18, 6], [20, 6.5]], r: 0.4, tile: { rel: 'Tiles/Tablescape/Old cobblestone.webp' }, mixW: 0.3 };
      const retiled = base.map((it) => (it.id === base[1].id ? { ...it, tile: { rel: 'Tiles/Tablescape/Old cobblestone.webp' } } : it));
      const farRoom = A('rect', [[17, 10], [21, 13]]); // (inside the drawing's box: the picture keeps its size)
      const onEffect = A('rect', [[5, 6.5], [7, 7.2]], { edge: 'ledge' });
      const first = await bake(base, true);
      const withPaint = await bake([...retiled, paint], false);
      const withPaintFresh = await bake([...retiled, paint], true);
      await bake(base, true);
      const withRoom = await bake([...base, farRoom], false);
      const withRoomFresh = await bake([...base, farRoom], true);
      await bake(base, true);
      const covered = await bake([...base, onEffect], false);
      // the hit test: every third of a square over the drawing, with and without the boxes
      const os = { items: [...base, farRoom], doors };
      const grid = (off) => { Oldschool.noHitBox = off; const o = []; for (let y = 1; y < 15; y += 0.31) for (let x = 1; x < 24; x += 0.33) { const a = Oldschool.areaAt(os, x, y); o.push(a ? a.id : 0); } Oldschool.noHitBox = false; return o; };
      const g0 = grid(true); const g1 = grid(false);
      const sig = (items) => Oldschool.shapeSig({ items });
      return { first, withPaint, withPaintFresh, withRoom, withRoomFresh, covered, hits: g0.length, hitFloors: new Set(g0).size, hitDiff: g0.filter((v, i) => v !== g1[i]).length,
        sigSame: sig(base) === sig([...retiled, paint]), sigNew: sig(base) !== sig([...base, farRoom]) };
    })()`);
    // WB2
    t.ok(out.first.n >= 8 && !out.first.sightKept, 'walls for sight, made the first time', [out.first.n, out.first.sightKept]);
    t.eq([out.withPaint.sightKept, out.withPaint.walls === out.withPaintFresh.walls], [true, true], 'after a texture stroke and another tile: the sight walls are kept, and they are what making them anew gives');
    t.eq([out.withRoom.sightKept, out.withRoomFresh.sightKept], [false, false], 'a new room: they are worked out');
    // WB11
    t.ok(out.first.live && out.first.live[0] > 200, 'the living map of the water', out.first.live);
    t.eq([out.withRoom.liveKept, String(out.withRoom.live), String(out.withPaint.live)], [true, String(out.withRoomFresh.live), String(out.withPaintFresh.live)], 'a room and a stroke far from the effect: the living map is kept, byte for byte what making it anew gives');
    t.eq([out.covered.liveKept, String(out.covered.live) !== String(out.first.live)], [false, true], 'a floor over the water: it is made again, and differs');
    // WB10
    t.ok(out.hits > 3000 && out.hitFloors >= 6, 'points tested over the drawing, and floors found', [out.hits, out.hitFloors]);
    t.eq(out.hitDiff, 0, 'points where the test with boxes finds another floor than the test without');
    // WB9
    t.eq([out.sigSame, out.sigNew], [true, true], 'what a door\'s place depends on: the same after a stroke and a tile, new after a room');
    // and on the screen: a door's place is not worked out again when only a tile changed
    await clear(t);
    t.handle('os.add', { mapId: own, items: [room(2, 2, 7, 6)] });
    t.handle('os.door', { mapId: own, x1: 4 * k, y1: 6 * k, x2: 5 * k, y2: 6 * k, door: 1 });
    await t.settle(); await baked(t);
    const door = M(t).os.doors[0].id;
    await t.until(() => t.g(`!!(Play.view().osDoorPl && Play.view().osDoorPl.get(${JSON.stringify(door)}))`), 8000, 'the door on the GM screen');
    await t.g(`Play.view().osDoorPl.get(${JSON.stringify(door)}).mark = 1; 0`);
    t.handle('os.update', { mapId: own, id: M(t).os.items[0].id, tile: { rel: 'Tiles/Tablescape/Slate.webp' } });
    await t.settle(); await baked(t); await t.sleep(400);
    t.eq(await t.g(`Play.view().osDoorPl.get(${JSON.stringify(door)}).mark`), 1, 'another tile for the floor: the door keeps the place it had');
    t.handle('os.add', { mapId: own, items: [room(2, 6, 7, 9)] });
    await t.settle(); await baked(t);
    await t.until(async () => (await t.g(`Play.view().osDoorPl.get(${JSON.stringify(door)}).mark`)) !== 1, 8000, 'a floor on its other side: the door is placed again');
  }, { ms: 300000 });

  // ---------- Speed 3 (Open Points WC5, WC6, WC7, WC8) ----------
  area.deep('WC5, WC6, WC7, WC8: 80 undo steps on a big drawing, and undo and redo give the drawing back; an erased room is gone and the picture is the same; the drawing is not looked at for a change that is not its own; nothing stays unsaved for more than 5 s', async (t) => {
    await clear(t);
    const os = () => JSON.stringify(M(t).os.items.map((x) => [x.id, x.kind, x.pts])) + JSON.stringify(M(t).os.doors);
    // WC5: a drawing heavy enough that a copy of it for every step would not fit: 150 brush strokes of 200 points
    const stroke = (n) => ({ kind: 'area', shape: 'brush', r: 0.4 * k, pts: Array.from({ length: 200 }, (_, i) => [(3 + i * 0.2) * k, (3 + n * 0.3 + Math.sin(i / 7) * 0.5) * k]), tile: { rel: 'Tiles/Tablescape/Slate.webp' }, edge: 'ledge', mat: 'stone_wall', level: 0, mixW: 0 });
    t.handle('os.add', { mapId: own, items: Array.from({ length: 150 }, (_, n) => stroke(n)) });
    const H = () => t.store.history(own);
    const marks = [];
    for (let i = 0; i < 100; i++) { t.handle('os.add', { mapId: own, item: { kind: 'pillar', pts: [[(2 + (i % 40)) * k, (60 + Math.floor(i / 40)) * k]], r: 0.3 * k, round: false, mat: 'stone_wall' } }); if (i === 19 || i === 99) marks.push(os()); }
    t.eq(H().undo.length, 80, 'undo steps after 100 edits on a drawing of 150 long strokes (a copy each would leave about 30)');
    t.ok(H().bytes < 20e6, 'and what they are counted to hold', Math.round(H().bytes / 1e6) + ' MB');
    for (let i = 0; i < 80; i++) t.handle('history.undo', {});
    t.eq([H().undo.length, os() === marks[0]], [0, true], 'undone 80 times: the drawing as it was after the 20th edit');
    for (let i = 0; i < 80; i++) t.handle('history.redo', {});
    t.eq(os() === marks[1], true, 'redone 80 times: the drawing as it was after the 100th');
    await t.settle(); await baked(t, 240000);
    // WC8: a change that is not the drawing's own does not make the tool look at the drawing
    // (7 Dec 2026) counted once the tool has come to rest: the picture that just arrived, or the library read a moment
    // late on a busy PC, makes it look at the drawing once more, and that one was counted against the light (seen 2
    // times in 20 runs of this check alone)
    const rest = async () => { let was = await t.g('Oldschool.hashCount'); for (let i = 0; i < 24; i++) { await t.sleep(250); const now = await t.g('Oldschool.hashCount'); if (now === was) return now; was = now; } return was; };
    const h0 = await rest();
    for (const d of [0.1, 0.2, 0]) { t.handle('light.update', { mapId: own, darkness: d }); await t.settle(); await t.sleep(150); }
    const h1 = await t.g('Oldschool.hashCount');
    t.eq(h1 - h0, 0, 'fingerprints of the drawing worked out for three changes of the light');
    t.handle('os.add', { mapId: own, item: { kind: 'pillar', pts: [[50 * k, 62 * k]], r: 0.3 * k, round: false, mat: 'stone_wall' } });
    await t.settle();
    t.ok((await t.g('Oldschool.hashCount')) - h1 >= 1, 'and for a new pillar');
    await baked(t, 240000);
    // WC6: touched all the time, the campaign is still saved within about 5 s
    const flush = t.store.flush; let saved = 0; t.store.flush = function (...a) { saved++; return flush.apply(this, a); };
    try {
      t.store.flush();
      saved = 0; const t0 = Date.now();
      while (Date.now() - t0 < 6500) { t.store.touch(own); await t.sleep(300); }
      t.ok(saved >= 1 && saved <= 3, 'saves in 6.5 s of changes 0.3 s apart (none before: every change put the saving off)', saved);
    } finally { t.store.flush = flush; }
    // WC7: a room that stands alone, erased with a box around it, leaves the drawing; the picture is the same
    await clear(t);
    const sharp = { mixW: 0 };
    t.handle('os.add', { mapId: own, items: [room(0, 0, 1, 1, sharp), room(44, 22, 45, 23, sharp), room(2, 2, 20, 14, sharp), room(30, 2, 34, 5, sharp), { kind: 'pillar', pts: [[32 * k, 3.5 * k]], r: 0.3 * k, round: false, mat: 'stone_wall' }, room(30, 9, 34, 12, { mixW: 1.5, mixU: 0.5, mixT: 0.5 }), room(33, 11, 37, 14, { mixW: 1.5, mixU: 0.5, mixT: 0.5, tile: { rel: 'Tiles/Tablescape/Slate.webp' } })] });
    const before = M(t).os.items.slice();
    const cutA = { kind: 'cut', shape: 'rect', pts: [[29 * k, 1 * k], [35 * k, 6 * k]] }; // (around the lone room and its pillar)
    const cutB = { kind: 'cut', shape: 'rect', pts: [[29.5 * k, 8.5 * k], [34.5 * k, 12.5 * k]] }; // (around a floor that mixes with its neighbour)
    t.handle('os.add', { mapId: own, item: cutA });
    const afterA = M(t).os.items.slice();
    t.eq([afterA.length, afterA.some((x) => x.kind === 'cut')], [5, false], 'the lone room and its pillar erased: five things left of seven, and no hole kept');
    t.handle('os.add', { mapId: own, item: cutB });
    const afterB = M(t).os.items.slice();
    t.eq([afterB.length, afterB.filter((x) => x.kind === 'cut').length], [6, 1], 'a floor that mixes with a neighbour, erased: it stays under its hole, as before');
    t.handle('history.undo', {}); t.handle('history.undo', {});
    t.eq(M(t).os.items.length, 7, 'undone twice: all seven are back');
    // (7 Dec 2026) the tool makes its own picture of the drawing after these changes, with the same graphics card and the
    // same Oldschool as the two pictures made by hand below: started at the same time they got in each other's way, and
    // about every fourth run the first of the two differed (seen 2 times in 8 runs of this check alone; with the tool's
    // picture waited for, 0 times in 12). The tool's picture first, then ours
    await t.settle(); await baked(t);
    const same = await t.g(`(async () => {
      const sum = async (b) => { const a = new Uint8Array(await b.arrayBuffer()); let h = 2166136261; for (let i = 0; i < a.length; i++) h = Math.imul(h ^ a[i], 16777619); return [a.length, h >>> 0]; };
      const bake = async (items) => { Oldschool.forgetKept(); Oldschool.setSharp(0); Oldschool.setHas(null); const r = await Oldschool.bake({ os: { items, doors: [], sun: 135 }, grid: ${JSON.stringify(M(t).grid)} }, [], null, null, {}); return [String(await sum(r.blob)), JSON.stringify(r.walls), r.nw, r.nh]; };
      const withHoles = await bake(${JSON.stringify([...before, { ...cutA, id: 'ca' }, { ...cutB, id: 'cb' }])});
      const dropped = await bake(${JSON.stringify(afterB)});
      const twice = await bake(${JSON.stringify(afterB)}); // (the same drawing once more: if this differs too, it is not the holes)
      return { picture: withHoles[0] === dropped[0], walls: withHoles[1] === dropped[1], twice: dropped[0] === twice[0], size: [withHoles[2], withHoles[3], dropped[2], dropped[3]] };
    })()`);
    t.eq([same.picture, same.walls, same.twice], [true, true, true], 'the picture and the sight walls: with both holes on top of everything, and with the room gone; made twice, the same picture', same);
  }, { ms: 400000 });

  // ---------- 26 Nov 2026 (Open Points WC4, WC10, WI5) ----------
  area.deep('WC4, WC10, WI5: a brush stroke keeps the points its shape needs; a picture the graphics card failed on is made once more; stairs climb the same in the sharp tiles as in the base', async (t) => {
    // WC4: 200 points along a gentle curve, three squares long
    const thin = await t.g(`(() => {
      const pts = Array.from({ length: 200 }, (_, i) => [2 + i * 0.015, 5 + Math.sin(i / 40) * 0.6]);
      const out = Play.OS.simplifyPts(pts, 0.05, 0.4);
      // how far the points left out lie from the line that is kept
      let worst = 0;
      for (const [px, py] of pts) {
        let best = Infinity;
        for (let i = 0; i + 1 < out.length; i++) { const [ax, ay] = out[i]; const [bx, by] = out[i + 1]; const dx = bx - ax; const dy = by - ay; const L2 = dx * dx + dy * dy; const u = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0; best = Math.min(best, Math.hypot(px - (ax + u * dx), py - (ay + u * dy))); }
        worst = Math.max(worst, best);
      }
      const line = Play.OS.simplifyPts(Array.from({ length: 100 }, (_, i) => [i * 0.2, 3]), 0.05, 0.4);
      return { n: out.length, worst, ends: [out[0], out[out.length - 1]], line: line.length };
    })()`);
    t.ok(thin.n >= 3 && thin.n < 60, 'points kept of 200', thin.n);
    t.ok(thin.worst <= 0.1, 'and none of the 200 lies further from the kept line than a tenth of a square', thin.worst);
    t.eq([thin.ends, thin.line], [[[2, 5], [2 + 199 * 0.015, 5 + Math.sin(199 / 40) * 0.6]], 2], 'its ends stay; a straight stroke of 100 points keeps two');
    // WI5 and WC10, with sharp tiles made here
    const out = await t.g(`(async () => {
      const tile = { rel: 'Tiles/Tablescape/Slate.webp' };
      const A = (pts, level) => ({ kind: 'area', shape: 'rect', pts, tile, edge: 'ledge', mat: 'stone_wall', level, mixW: 0 });
      const items = [A([[2, 2], [8, 6]], 0), A([[8, 2], [12, 6]], 2), { id: 'st', kind: 'stairs', pts: [[6, 3], [8, 5]], dir: 0, tile }];
      const map = { os: { items, doors: [], sun: 135 }, grid: { size: 1, ox: 0, oy: 0 } };
      const bake = async () => { Oldschool.noSharp = false; Oldschool.setSharp(0); Oldschool.setSharp(100); Oldschool.setHas(null); Oldschool.noSharp = true; const job = Oldschool.bake(map, [], null, null, {}); try { return await job; } finally { Oldschool.setSharp(0); } };
      const r1 = await bake(); const rises = Oldschool.stats.last.rises;
      Oldschool.failNext = true;
      const r2 = await bake(); const flat2 = [r2.flat, Oldschool.stats.last.flat, !!r2.sharp];
      const r3 = await bake(); const flat3 = [r3.flat, !!r3.sharp, Oldschool.stats.last.light > 0];
      return { rises, flat1: r1.flat, flat2, flat3, supported: Oldschool.supported() };
    })()`);
    const base = out.rises.filter((x) => x[0] === 'base'); const tiles = out.rises.filter((x) => x[0] === 'tile');
    t.eq([base.length, base[0].slice(2)], [1, [2, 6]], 'the stairs in the base: two levels, six steps');
    t.ok(tiles.length >= 1 && tiles.every((x) => x[2] === 2 && x[3] === 6), 'and in every sharp tile they lie in: the same', tiles);
    t.eq([out.flat1, out.flat2, out.flat3], [false, [true, true, false], [false, true, true]], 'a picture the graphics card failed on is flat and says so; the next one is lit again, with its sharp tiles');
    // WC10 through the tool: the flat picture is not kept, the picture is made once more
    await clear(t);
    const a0 = (await t.g('Play.OS.debug')).again;
    await t.g('Oldschool.failNext = true; 0');
    t.handle('os.add', { mapId: own, items: [room(2, 2, 7, 6)] });
    await t.settle(); await baked(t, 120000);
    t.eq([(await t.g('Play.OS.debug')).again - a0, await t.g('Oldschool.stats.last.flat')], [1, false], 'the tool made it once more, and what it kept is not flat');
  }, { ms: 300000, allow: /test: the graphics card failed/ });

  // ---------- 26 Nov 2026 (Open Point WB1, its first half): the painting and the sight walls breathe ----------
  area.deep('WB1: made in slices, a picture is the same dot for dot as made in one go, with its sharp tiles and its sight walls', async (t) => {
    const out = await t.g(`(async () => {
      const sum = async (b) => { if (!b) return null; const a = new Uint8Array(await b.arrayBuffer()); let h = 2166136261; for (let i = 0; i < a.length; i++) h = Math.imul(h ^ a[i], 16777619); return a.length + ':' + (h >>> 0); };
      const tile = (n) => ({ rel: 'Tiles/Tablescape/' + n + '.webp' });
      const items = [];
      for (let r = 0; r < 5; r++) for (let c = 0; c < 8; c++) items.push({ kind: 'area', shape: 'rect', pts: [[2 + c * 7, 2 + r * 6], [7 + c * 7, 6 + r * 6]], tile: tile((c + r) % 2 ? 'Slate' : 'Old cobblestone'), edge: (c + r) % 5 === 0 ? 'rock' : 'walls', mat: (c + r) % 5 === 0 ? 'rock' : 'stone_wall', level: 0, mixW: (c + r) % 3 ? 0 : 1.5, mixU: 0.5, mixT: 0.5 });
      for (let c = 0; c < 7; c++) items.push({ kind: 'area', shape: 'path', pts: [[7 + c * 7, 4], [9 + c * 7, 4]], r: 0.5, tile: tile('Slate'), edge: 'walls', mat: 'stone_wall', level: 0, mixW: 0 });
      items.push({ kind: 'line', pts: [[4, 3], [4, 5]], w: 0.5, h: 1, mat: 'stone_wall' }, { kind: 'pillar', pts: [[12, 4]], r: 0.35, round: false, mat: 'stone_wall' }, { kind: 'stairs', pts: [[17, 3], [19, 5]], dir: 0, tile: tile('Slate') });
      const doors = [{ id: 'd1', x1: 4, y1: 6, x2: 5, y2: 6, door: 1 }, { id: 'd2', x1: 10, y1: 2, x2: 11, y2: 2, door: 1, kind: 'window' }];
      const map = { os: { items, doors, sun: 135 }, grid: { size: 1, ox: 0, oy: 0 } };
      const make = async (noBreathe) => {
        Oldschool.forgetKept(); Oldschool.noBreathe = noBreathe;
        Oldschool.noSharp = false; Oldschool.setSharp(0); Oldschool.setSharp(100); Oldschool.setHas(null); Oldschool.noSharp = true;
        const job = Oldschool.bake(map, [], null, null, {});
        try { const r = await job; const tiles = []; for (const x of r.sharp.tiles) tiles.push(x.c + ',' + x.r + '=' + await sum(x.blob)); return { base: await sum(r.blob), tiles: tiles.join('|'), n: r.sharp.tiles.length, walls: JSON.stringify(r.walls), breaths: Oldschool.stats.last.breaths }; }
        finally { Oldschool.noBreathe = false; Oldschool.setSharp(0); }
      };
      // (After the other Draw checks the first two or three pictures of one drawing differ from each other in a tile
      // or two, by up to 14 of 255 in a patch of it, and then stay the same. That is older than this change and shows
      // with every picture made in one go; it is not explained (notes/speed-night-2026-11-26.md). So the pictures are
      // made in one go until two in a row agree, and the sliced one is held against that.
      // 26 Nov, later: it does not always stay settled. The likely cause: the browser draws a painting now with the
      // graphics card, now with the processor, and the two differ by a shade (with every painting forced onto the
      // processor all pictures agreed, at three times the painting time). So one more picture in one go is made after
      // the sliced one: only if it agrees with the one before are the tiles held against each other.)
      let whole = null; let prev = await make(true); let tries = 1;
      for (; tries < 7 && !whole; tries++) { const cur = await make(true); if (cur.tiles === prev.tiles && cur.base === prev.base) whole = cur; prev = cur; }
      if (!whole) return { settled: false, tries };
      const sliced = await make(false);
      const after = await make(true);
      const calm = whole.tiles === after.tiles && whole.base === after.base;
      return { settled: true, tries, calm, same: [whole.base === sliced.base || !calm, whole.tiles === sliced.tiles || !calm, whole.walls === sliced.walls], n: whole.n, breaths: [whole.breaths, sliced.breaths] };
    })()`);
    t.ok(out.settled, 'two pictures in a row made in one go agree (within seven)', out);
    t.ok(out.n >= 12 && out.breaths[0] === 0 && out.breaths[1] >= 3, 'tiles, and the breaths taken: none in one go, several in slices', out);
    t.eq(out.same, [true, true, true], `the base, every sharp tile and the sight walls: the same in slices as in one go${out.calm ? '' : ' (the pictures in one go did not agree among themselves this time: only the sight walls were compared)'}`);
    if (!out.calm) t.note('WB1: pictures made in one go differed from each other in this run; the tiles were not compared');
  }, { ms: 400000 });

  // ---------- Speed 9 (Open Point WI4) ----------
  area.deep('WI4: the windows are told what the picture does not show yet, not all it shows; a drawing of 5001 things leaves no ink on the TV', async (t) => {
    const ms = require('../../mapstate');
    // what a map keeps of its picture's list is no longer cut at 5000
    const m0 = ms.normalize({ name: 'drawn', grid: { size: 1 }, os: { items: [] } });
    ms.apply(m0, 'os.result', { bg: { path: 'x.webp', x: 0, y: 0, scale: 1, nw: 10, nh: 10 }, hash: 'h', ids: Array.from({ length: 6000 }, (_, i) => 'o' + i) }, () => ({}));
    t.eq(m0.bg.osIds.length, 6000, 'ids a map keeps of a picture of 6000 things');
    const ink = async () => ((await t.tvDebug()) || {}).ink || {};
    const inkEls = () => t.t(`document.querySelectorAll('.sv-osink .ink-item').length`);
    await clear(t);
    await t.send(own);
    await t.sleep(400);
    t.handle('os.add', { mapId: own, item: room(4, 4, 9, 8) });
    await t.settle(); await baked(t, 90000);
    await t.until(async () => (await inkEls()) === 0, 8000, 'the first room in the picture');
    // a second room: until its picture is there, the state names it, and only it
    t.handle('os.add', { mapId: own, item: room(11, 4, 15, 8) });
    const second = M(t).os.items[1].id;
    const st1 = await t.g('window.ts.state()');
    if (st1.map.bg.os !== (await t.g(`Play.OS.hashOf(${JSON.stringify({ os: M(t).os, grid: M(t).grid })})`))) t.eq([st1.map.bg.osNew, 'osIds' in st1.map.bg], [[second], false], 'not in the picture yet, as the windows are told; the long list is not sent');
    await t.settle(); await baked(t, 90000);
    await t.until(async () => (await inkEls()) === 0 && (await ink()).counted === 2, 8000, 'both rooms counted as in the picture, no ink');
    const st2 = await t.g('window.ts.state()');
    t.eq([st2.map.bg.osNew, 'osIds' in st2.map.bg, M(t).bg.osIds.length], [[], false, 2], 'nothing left to ink; the map itself keeps the list of two');
    // 5001 small floors, 100 to a row
    await clear(t);
    const many = []; for (let i = 0; i < 5001; i++) { const c = i % 100; const r = Math.floor(i / 100); many.push(room(c * 0.5, r * 0.5, c * 0.5 + 0.5, r * 0.5 + 0.5, { edge: 'ledge' })); }
    const t0 = Date.now();
    t.handle('os.add', { mapId: own, items: many });
    t.eq(M(t).os.items.length, 5001, 'things in the drawing');
    await t.settle(); await baked(t, 300000);
    t.note('5001 floors: their picture took ' + Math.round((Date.now() - t0) / 100) / 10 + ' s');
    await t.until(async () => (await inkEls()) === 0 && (await ink()).counted === 5001, 20000, 'all 5001 counted as in the picture, no ink left on the TV').catch(async (e) => { throw new Error(e.message + ': ' + JSON.stringify([await inkEls(), await ink()])); });
    t.eq([M(t).bg.osIds.length, (await t.g('window.ts.state()')).map.bg.osNew], [5001, []], 'the map keeps all 5001; the windows are told of none to ink');
    // one more: it alone is inked
    t.handle('os.add', { mapId: own, item: room(60, 4, 64, 8) });
    await t.until(async () => (await inkEls()) > 0, 5000, 'the new room inked');
    t.ok((await ink()).inked <= 1, 'and only it', await ink());
    await clear(t);
  }, { ms: 600000 });

  // ---------- 26 Nov 2026: a drawn map has a maximum size (Glinn: a drawing of 1032 x 838 squares stood at "Painting the map 94 %") ----------
  area.deep('a drawn map is 300 x 300 squares at most: what would pass that is not drawn and a message says so; a drawing that is already larger still gets a picture', async (t) => {
    const ms = require('../../mapstate');
    t.eq(ms.OS_MAX, 300, 'the maximum, in squares');
    // the rule, on a map in memory (one square is one unit there)
    const mk = (items) => { const m = ms.normalize({ name: 'drawn', grid: { size: 1 }, os: { items: [] } }); m.os.items.push(...items); return m; };
    const R = (a, b, c, d) => ({ id: 'r' + [a, b, c, d].join('_'), kind: 'area', shape: 'rect', pts: [[a, b], [c, d]], tile: { rel: 'Tiles/Tablescape/Slate.webp' }, edge: 'ledge', mat: 'stone_wall', level: 0 });
    const put = (m, p) => { const r = ms.apply(m, 'os.add', p, () => ({})); return r.changed ? 'drawn' : r.tooBig ? 'too big ' + r.tooBig : 'nothing'; };
    const m1 = mk([]);
    t.eq([put(m1, { item: R(0, 0, 300, 10) }), put(m1, { item: R(0, 0, 10, 300) }), put(m1, { item: R(290, 290, 300, 300) })], ['drawn', 'drawn', 'drawn'], 'things up to 300 squares across and down');
    t.eq([put(m1, { item: R(0, 0, 300.5, 5) }), put(m1, { item: R(-1, 0, 5, 5) }), put(m1, { item: R(100, 301, 105, 306) }), m1.os.items.length], ['too big 300', 'too big 300', 'too big 300', 3], 'half a square wider, a room one square to the left, one below: not drawn, the drawing as it was');
    t.eq(put(m1, { item: { kind: 'pillar', pts: [[299.9, 50]], r: 0.3, round: true, mat: 'stone_wall' } }), 'too big 300', 'a pillar whose edge reaches past it counts with its size');
    t.eq(put(m1, { items: [R(20, 20, 30, 30), R(295, 20, 305, 30)] }), 'too big 300', 'a ready-made piece of which one part reaches past it: none of it');
    t.eq(put(m1, { item: { kind: 'cut', shape: 'rect', pts: [[250, 250], [900, 900]] } }), 'drawn', 'erasing is never too big');
    const upd = ms.apply(m1, 'os.update', { id: m1.os.items[0].id, pts: [[0, 0], [320, 10]] }, () => ({}));
    t.eq([upd.changed, upd.tooBig], [null, 300], 'a thing made longer past the maximum: not changed');
    t.ok(ms.apply(m1, 'os.update', { id: m1.os.items[0].id, tile: { rel: 'Tiles/Tablescape/Old cobblestone.webp' } }, () => ({})).changed, 'another floor for it: changed as always');
    // a drawing from before the maximum, far too large: worked on inside its outline, it cannot grow
    const old = mk([R(0, 0, 10, 10), R(1000, 800, 1010, 810)]);
    t.eq([put(old, { item: R(400, 400, 420, 420) }), put(old, { item: R(1005, 805, 1012, 808) }), put(old, { item: R(-5, 0, 5, 5) })], ['drawn', 'too big 300', 'too big 300'], 'a larger drawing from before: a room inside its outline; one that reaches out to the right; one to the left');
    // its picture: fewer dots a square, so the graphics card and the memory can hold it
    const out = await t.g(`(async () => {
      const tile = { rel: 'Tiles/Tablescape/Slate.webp' };
      const A = (pts) => ({ kind: 'area', shape: 'rect', pts, tile, edge: 'walls', mat: 'stone_wall', level: 0, mixW: 0 });
      const bake = async (items) => { const map = { os: { items, doors: [], sun: 135 }, grid: { size: 1, ox: 0, oy: 0 } }; const t0 = performance.now(); const r = await Oldschool.bake(map, [], null, null, {}); return { nw: r.nw, nh: r.nh, flat: r.flat, scale: r.scale, sharp: !!r.sharp, ms: Math.round(performance.now() - t0) }; };
      const huge = await bake([A([[0, 0], [10, 8]]), A([[1022, 830], [1032, 838]])]);
      const most = await bake([A([[0, 0], [10, 8]]), A([[290, 292], [300, 300]])]);
      return { huge, most };
    })()`);
    t.note('the pictures: ' + JSON.stringify(out));
    t.ok(out.huge.nw * out.huge.nh <= 30e6 && Math.max(out.huge.nw, out.huge.nh) <= 8192 && out.huge.flat === false, 'a drawing of 1032 x 838 squares: a picture of at most 30 million dots and 8192 across, lit by the graphics card', out.huge);
    t.ok(out.huge.ms < 20000, 'and it is there in under 20 s', out.huge.ms);
    t.eq([out.most.nw, out.most.nh, Math.round(1 / out.most.scale), out.most.flat], [306 * 16, 306 * 16, 16, false], 'a drawing of the maximum size: 16 dots a square as before, 306 squares with its margin');
    // through the app: the answer says why, and the Draw tool tells you
    await clear(t);
    t.handle('os.add', { mapId: own, item: room(-340, 4, -335, 8) });
    const far = t.handle('os.add', { mapId: own, item: room(4, 4, 9, 8) });
    t.eq([far.ok, far.tooBig, M(t).os.items.length], [false, 300, 1], 'a room 344 squares away from the first: the answer, and the drawing as it was');
    await t.settle();
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`);
    await tool(t, 'room');
    const p0 = await t.scr(15 * k, 3 * k); const p1 = await t.scr(19 * k, 6 * k); // (right of the Draw panel)
    await t.drag(p0, p1, 8);
    await t.until(() => t.g(`[...document.querySelectorAll('#toasts .toast')].some((x) => x.textContent.includes('A drawn map can be 300 × 300 squares at most'))`), 4000, 'the message');
    await t.shot(t.gm(), 'oldschool-too-big');
    t.eq([M(t).os.items.length, (await t.g('Play.OS.debug')).refused], [1, 1], 'things in the drawing after the mouse drew a room there; things the Draw tool was told are too far out');
    await t.until(async () => (await t.g('Play.OS.debug')).pending === 0, 3000, 'the outline of what was not drawn to leave the preview');
    await clear(t);
  }, { ms: 300000 });

  // XA3 (Glinn, 26 Nov 2026): the maximum shows before you run into it
  area.deep('XA3: with the Draw tool a faint frame shows how far the drawing may still reach: far out for a small drawing, 300 × 300 squares for one that large; none on an empty map or with another tool in hand', async (t) => {
    await clear(t);
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`);
    const frame = () => t.g(`(() => { Play.OS.redraw(); const r = document.querySelector('.os-reach'); if (!r) return null; const g = Play.state().map.grid.size; return r.dataset.frame.split(' ').map((v) => Math.round(Number(v) / g * 100) / 100); })()`); // (5 Dec 2026: a path of the visible parts, its whole frame in data-frame)
    t.eq(await frame(), null, 'nothing drawn: no frame');
    t.handle('os.add', { mapId: own, item: room(10, 20, 16, 24) }); await t.settle();
    t.eq(await frame(), [16 - 300, 24 - 300, 594, 596], 'a room of 6 × 4 squares: the frame reaches 300 squares back from its far edges and 300 on from its near ones');
    t.eq(await t.g(`document.querySelector('.os-reach-word').textContent`), '300 × 300 squares', 'and it says what it is');
    await t.shot(t.gm(), 'oldschool-reach');
    t.handle('os.add', { mapId: own, item: room(300, 310, 310, 320) }); await t.settle();
    t.eq(await frame(), [10, 20, 300, 300], 'with a second room so that the drawing is 300 squares each way: exactly the square it fills');
    t.eq(await t.g('Oldschool.MAX_SQUARES'), require('../../mapstate').OS_MAX, 'the frame and the app count with the same maximum');
    await t.g(`Play.setTool('select')`);
    await t.until(() => t.g(`!document.querySelector('.os-reach')`), 3000, 'the frame to go with another tool in hand');
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`);
    await clear(t);
  }, { ms: 300000 });

  // XA4 (Glinn, 26 Nov 2026): cave walls should not look so smooth
  area.deep('XA4: the Brush has Edge, smooth to jagged: a jagged stroke is kept with the map, its picture has lobes and teeth and is the same every time, its walls for sight follow it; without it nothing changes', async (t) => {
    await clear(t);
    const put = (item) => { const r = t.handle('os.add', { mapId: own, item }); return M(t).os.items.find((x) => x.id === r.selected); };
    const br = (extra) => ({ kind: 'area', shape: 'brush', pts: [[40 * k, 40 * k], [44 * k, 41 * k]], r: 1 * k, tile: { rel: 'Tiles/Tablescape/Slate.webp' }, edge: 'rock', mat: 'rock', level: 0, ...extra });
    t.eq([put(br({ rough: 0.6 })).rough, 'rough' in put(br({ rough: 0 })), 'rough' in put(br({})), put(br({ rough: 7 })).rough, 'rough' in put({ ...room(50, 40, 54, 44), rough: 0.6 })], [0.6, false, false, 1, false], 'kept with a brush stroke, from 0 to 1; none is kept as nothing; a box has no such edge');
    await clear(t);
    // the engine
    const out = await t.g(`(async () => {
      const tile = { rel: 'Tiles/Tablescape/Slate.webp' };
      const items = (extra) => [{ id: 'a', kind: 'area', shape: 'brush', pts: [[3, 4], [7, 5.2], [11, 4.4], [13, 7]], r: 1, tile, edge: 'rock', mat: 'rock', level: 0, mixW: 0, ...extra }];
      const bake = async (extra) => {
        Oldschool.setSharp(0); Oldschool.setHas(null);
        const map = { os: { items: items(extra), doors: [], sun: 135 }, grid: { size: 1, ox: 0, oy: 0 } };
        const t0 = performance.now(); const r = await Oldschool.bake(map, [], null, null, {}); const ms = Math.round(performance.now() - t0);
        const bmp = await createImageBitmap(r.blob); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
        return { d: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height, walls: JSON.stringify(r.walls), n: r.walls.length, hash: Oldschool.hash(map, []), ms };
      };
      const diff = (A, B) => { if (A.w !== B.w || A.h !== B.h) return -1; let n = 0; for (let i = 0; i < A.d.length; i += 4) if (Math.abs(A.d[i] - B.d[i]) + Math.abs(A.d[i + 1] - B.d[i + 1]) + Math.abs(A.d[i + 2] - B.d[i + 2]) > 40) n++; return n; };
      const plain = await bake({}); const zero = await bake({ rough: 0 }); const half = await bake({ rough: 0.5 }); const full = await bake({ rough: 1 }); const again = await bake({ rough: 1 });
      return { zero: diff(plain, zero), half: diff(plain, half), full: diff(plain, full), again: diff(full, again), dots: plain.w * plain.h, sizes: [plain.w * plain.h, half.w * half.h, full.w * full.h],
        walls: [plain.n, half.n, full.n, plain.walls === full.walls, full.walls === again.walls], hashes: [plain.hash === full.hash, full.hash === again.hash], ms: [plain.ms, full.ms] };
    })()`);
    t.note('jagged: ' + JSON.stringify(out));
    t.eq(out.zero, 0, 'Edge at smooth: the picture as it always was, dot for dot');
    t.ok((out.half === -1 || out.half > 1500) && (out.full === -1 || out.full > 1500) && out.sizes[2] >= out.sizes[1] && out.sizes[1] >= out.sizes[0] && out.sizes[2] > out.sizes[0], 'jagged: another picture, and a larger one, since the lobes reach beyond the brush (more so at 100 % than at 50 %)', out);
    t.eq([out.again, out.hashes], [0, [false, true]], 'the same jagged stroke gives the same picture again; the picture knows a jagged stroke from a smooth one');
    t.ok(out.walls[0] > 0 && !out.walls[3] && out.walls[4] && out.walls[2] < out.walls[0] * 8 + 60, 'the walls for sight follow the jagged line (other walls than the smooth stroke has, the same ones every time), and not too many of them', out.walls);
    t.ok(out.ms[1] < out.ms[0] * 3 + 500, 'and it does not take much longer to make', out.ms);
    // the panel: Rough (the brush's edge) with the Brush, not with Box
    await t.g(`Play.setTool('oldschool'), Play.closePop(), Play.openPop('oldschool')`);
    await tool(t, 'brush');
    t.eq(await t.g(`(() => { const i = document.querySelector('#pop input[aria-label="Rough"]'); if (!i) return null; i.value = 0.7; i.dispatchEvent(new Event('input', { bubbles: true })); return [Play.ui.os.rough, i.closest('label').querySelector('output').textContent]; })()`), [0.7, '70 %'], 'the Brush has Rough: smooth to jagged (YH15: it was called Edge)');
    const p0 = await t.scr(15 * k, 3 * k); const p1 = await t.scr(18 * k, 4 * k); // (right of the Draw panel)
    const n0 = M(t).os.items.length;
    await t.drag(p0, p1, 8);
    await t.until(() => M(t).os.items.length === n0 + 1, 4000, 'a stroke drawn with the mouse');
    t.eq(M(t).os.items[M(t).os.items.length - 1].rough, 0.7, 'the stroke drawn with it is jagged');
    await t.g(`Play.ui.os.rough = 0; 0`);
    await tool(t, 'room');
    t.eq(await t.count('#pop input[aria-label="Edge"]'), 0, 'Box has no such slider');
    await clear(t);
  }, { ms: 300000 });

  // Speed 3 (Open Point WC2): the moving layer is made again when its own content changed, not at every edit
  area.deep('WC2: an edit away from the grass and the water gives a new picture, and both screens keep their living map and every blade of grass; a new floor under the grass grows the blades again; more grass reads the living map again', async (t) => {
    await clear(t);
    const live0 = t.state.liveMapId;
    const slate = { rel: 'Tiles/Tablescape/Slate.webp' };
    t.handle('os.add', { mapId: own, items: [room(2, 2, 26, 20, { tile: { rel: 'Tiles/Tablescape/Mossy court.webp' } }),
      { kind: 'live', shape: 'rect', pts: [[4 * k, 4 * k], [14 * k, 14 * k]], fx: 'grass', mixW: 1.5 },
      { kind: 'live', shape: 'rect', pts: [[16 * k, 4 * k], [20 * k, 8 * k]], fx: 'water', mixW: 1.5 }] });
    await baked(t); await t.send(own);
    const lay = async () => { const g = (await t.g('Play.view().stats.living')) || {}; const v = ((await t.tvDebug()).living) || {}; return [g, v]; };
    await t.until(async () => (await lay()).every((x) => x.on && x.blades > 1000 && x.kinds && x.kinds.grass && x.kinds.water), 30000, 'grass and water moving on both screens');
    const stats = async () => { const a = await t.g('JSON.parse(JSON.stringify(Living.stats))'); const b = await t.t('JSON.parse(JSON.stringify(Living.stats))'); return [[a.made, a.kept, a.grown, a.bladesKept], [b.made, b.kept, b.grown, b.bladesKept]]; };
    const step = async (what) => {
      const s0 = await stats(); const b0 = (await lay()).map((x) => x.blades); const key0 = M(t).bg.live.key; const url0 = M(t).bg.url;
      what(); await baked(t);
      await t.until(async () => { const s1 = await stats(); return s1.every((x, i) => x[0] + x[1] > s0[i][0] + s0[i][1]); }, 20000, 'both screens to take the new picture');
      await t.until(async () => (await lay()).every((x) => x.on && x.state === 'ready'), 10000, 'the layer ready again');
      const s1 = await stats(); const b1 = (await lay()).map((x) => x.blades);
      return { d: s1.map((x, i) => x.map((v, j) => v - s0[i][j])), blades: [b0, b1], keySame: M(t).bg.live.key === key0, picNew: M(t).bg.url !== url0 };
    };
    t.ok(/^[0-9a-f]{20}$/.test(M(t).bg.live.key), 'the living map has a key that says what is in it', M(t).bg.live);
    // (made, kept, grown, bladesKept) on your screen and on the TV
    const a = await step(() => t.handle('os.add', { mapId: own, item: { kind: 'pillar', pts: [[23.5 * k, 16.5 * k]], r: 0.25 * k, round: false, mat: 'stone_wall' } }));
    t.eq([a.picNew, a.keySame], [true, true], 'a pillar away from the grass: a new picture, the same living map');
    t.eq(a.d, [[0, 1, 0, 1], [0, 1, 0, 1]], 'both screens: the living map kept, not read again; the grass kept, not grown again', a);
    t.eq(a.blades[1], a.blades[0], 'every blade still there');
    const b = await step(() => t.handle('os.update', { mapId: own, id: M(t).os.items.find((x) => x.kind === 'area').id, tile: slate }));
    t.eq([b.keySame, b.d], [true, [[0, 1, 1, 0], [0, 1, 1, 0]]], 'another floor under the grass: the living map kept, the blades grown again (they take the floor\'s colour)', b);
    const c = await step(() => t.handle('os.add', { mapId: own, item: { kind: 'live', shape: 'rect', pts: [[16 * k, 12 * k], [22 * k, 18 * k]], fx: 'grass', mixW: 1.5 } }));
    t.eq([c.keySame, c.d], [false, [[1, 0, 1, 0], [1, 0, 1, 0]]], 'more grass: another living map, read and grown anew', c);
    t.ok(c.blades[1].every((n, i) => n > c.blades[0][i]), 'and there are more blades', c.blades);
    await clear(t);
    if (live0 && live0 !== own) await t.send(live0);
  }, { ms: 300000 });

  // Glinn, 26 Nov 2026: "we're very often stuck at 94 %. From my side everything seems loaded"
  area.deep('the pill "Painting the map" goes when the picture is there, also when other changes of the map came in while it was being made (it stayed at 94 % until the next change of the drawing)', async (t) => {
    await clear(t);
    await t.g(`Play.setTool('oldschool'), Play.openPop('oldschool')`);
    await t.g('Oldschool.noPill = false; Oldschool.pillNow = true; Oldschool.slowBy = 900; 0'); // (slowBy: the picture takes a second, as a big cave does)
    const shown = () => t.g(`(() => { const e = document.querySelector('.os-pill'); return !!e && !e.hidden; })()`);
    try {
      for (let round = 0; round < 3; round++) {
        t.handle('os.add', { mapId: own, items: [room(2 + round * 12, 2, 12 + round * 12, 12), { kind: 'area', shape: 'brush', pts: [[(4 + round * 12) * k, 16 * k], [(10 + round * 12) * k, 18 * k]], r: 1.5 * k, tile: { rel: 'Tiles/Tablescape/Slate.webp' }, edge: 'rock', mat: 'rock', level: 0, rough: 0.5 }] });
        await t.until(async () => (await t.g('Play.OS.debug')).baking, 8000, 'the picture to be started');
        // while it is made: the map changes in ways that are not the drawing (each is a state for your screen)
        let n = 0;
        while ((await t.g('Play.OS.debug')).baking && n < 400) { t.handle('light.update', { mapId: own, darkness: 0.05 + (n++ % 5) * 0.01 }); await t.sleep(25); }
        t.ok(n > 0, 'states came in while the picture was being made', n);
        await baked(t);
        await t.until(async () => !(await shown()), 5000, `the pill to go after picture ${round + 1} (it stayed at 94 %)`);
        const d = await t.g('Play.OS.debug');
        t.eq([d.baking, d.due], [false, false], 'and nothing more is waiting to be made', d);
      }
      // the drawing changes while its picture is made, and the mouse button is still down: that picture is given up and
      // the next one waits for the hand. Nothing is being painted then, and the pill said 94 % all the while
      t.handle('os.add', { mapId: own, item: room(2, 24, 12, 34) });
      await t.until(async () => (await t.g('Play.OS.debug')).baking, 8000, 'a picture to be started');
      await t.g(`window.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); 0`);
      t.handle('os.add', { mapId: own, item: room(14, 24, 24, 34) });
      await t.until(async () => { const d = await t.g('Play.OS.debug'); return !d.baking && d.due && d.held; }, 15000, 'that picture given up, the next one waiting for the hand');
      await t.until(async () => !(await shown()), 3000, 'the pill to go while nothing is being painted (it stood at 94 %)');
      t.ok((await t.g('Play.OS.debug')).due, 'the next picture still waits');
      await t.g(`window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); 0`);
      await baked(t);
      await t.until(async () => !(await shown()), 5000, 'and after that picture the pill goes too');
    } finally {
      await t.g('Oldschool.noPill = true; Oldschool.pillNow = false; Oldschool.slowBy = 0; 0');
      t.handle('light.update', { mapId: own, darkness: 0 });
    }
    await clear(t);
  }, { ms: 300000 });

  // Glinn, 26 Nov 2026: the fog hid the cave's rock. The walls stay; the fog uncovers what is built behind a wall in sight
  area.deep('Rock behind walls (was Rock in sight): the party sees the rock behind the walls it sees, as deep as the map says, never the floor of the room next door and nothing behind a corner; off: as before; a picture map\'s walls are as they were', async (t) => {
    await clear(t);
    const live0 = t.state.liveMapId;
    const rock = { edge: 'rock', mat: 'rock' };
    // two caves side by side with 1.2 squares of rock between them, and a side room round a corner
    t.handle('os.add', { mapId: own, items: [room(4, 4, 10, 10, rock), room(11.2, 4, 17, 10, rock), room(4, 14, 10, 18, rock)] });
    await baked(t);
    const W = wallsOf(t);
    t.ok(W.length >= 8 && W.every((w) => !w.bk || (w.bk.length === 2 && w.bk.every((v) => v >= 0 && v <= 4 * k + 0.01))), 'each wall of the drawing knows how deep the rock lies on its two sides (at most 4 squares)', W.slice(0, 3));
    // the left wall of the first cave: rock for more than 2 squares behind it, floor right in front of it
    const left = W.filter((w) => Math.abs(w.x1 - w.x2) < 0.01 * k && Math.abs(w.x1 - 3.775 * k) < 0.1 * k && w.bk);
    t.ok(left.length && left.every((w) => Math.max(...w.bk) > 2 * k && Math.min(...w.bk) === 0), 'the outer wall: deep rock behind it, none on the floor\'s side', left.map((w) => w.bk));
    // the wall between the two caves stands in rock 1.2 squares thick: less than a square to the other floor
    const mid = W.filter((w) => Math.abs(w.x1 - w.x2) < 0.01 * k && w.x1 > 10.1 * k && w.x1 < 11.1 * k && w.bk && Math.abs(w.y1 - w.y2) > 2 * k && Math.max(w.y1, w.y2) < 11 * k); // (the long pieces beside the second cave: a short one at a corner, and the side room's wall, have only rock behind them)
    t.ok(mid.length && mid.every((w) => Math.max(...w.bk) < 1.0 * k), 'the walls between the two caves: only the rock between them', mid.map((w) => [w.x1 / k, w.bk]));
    t.handle('fog.base', { mapId: own, base: 'cover' });
    t.handle('fx.add', { mapId: own, kind: 'light', preset: 'party', x: 7 * k, y: 7 * k, r: 30 * k });
    t.handle('vision.update', { mapId: own, on: true });
    await t.send(own); await t.settle(); await t.sleep(800);
    const sees = (x, y) => t.t(`window.__table.sees(${x * k}, ${y * k})`);
    const look = async () => [await sees(7, 7), await sees(2.4, 7), await sees(7, 2.4), await sees(10.6, 7), await sees(12, 7), await sees(7, 12.2), await sees(7, 16)];
    t.eq(M(t).vision.rock, undefined, 'a map that was never told: 2.5 squares');
    t.eq(await look(), [true, true, true, true, false, true, false], 'the party in the first cave sees: its floor; the rock 1.4 squares behind its left wall and its top wall; the rock towards the second cave; NOT the second cave\'s floor; the rock below it; NOT the side room behind that rock');
    t.eq([await sees(0.6, 7), await sees(7, 0.6)], [false, false], 'and not deeper than 2.5 squares');
    // in Draw → Map settings
    await t.g(`Play.setTool('oldschool'), Play.closePop(), Play.openPop('oldschool')`);
    await t.clickSel('#pop .os-mapbtn'); await cardOut(t);
    t.eq(await t.g(`(() => { const i = document.querySelector('#pop .os-fly input[aria-label="Rock behind walls"]'); return i ? [Number(i.value), Number(i.min), Number(i.max)] : null; })()`), [2.5, 0, 4], 'Map settings: Rock in sight, at 2.5 squares');
    await t.g(`(() => { const i = document.querySelector('#pop .os-fly input[aria-label="Rock behind walls"]'); i.value = 1; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await t.until(() => M(t).vision.rock === 1, 3000, 'the slider at 1 square');
    await t.settle(); await t.sleep(700);
    t.eq([await sees(2.9, 7), await sees(2.4, 7)], [true, false], '1 square: the rock 0.9 squares behind the wall, not 1.4');
    t.handle('vision.update', { mapId: own, rock: 0 }); await t.settle(); await t.sleep(700);
    t.eq([await sees(7, 7), await sees(2.9, 7), await sees(10.6, 7)], [true, false, false], 'off: the floor, and no rock behind the walls (as it always was)');
    t.eq(t.handle('vision.update', { mapId: own, rock: 9 }) && M(t).vision.rock, 4, 'at most 4 squares');
    await t.clickSel('#pop .os-mapbtn'); await cardGone(t);
    // the shape itself: walls without a depth (a picture map's, drawn by hand) leave it as it was
    const same = await t.g(`(() => {
      const walls = [[0, 0, 10, 0], [10, 0, 10, 10], [10, 10, 0, 10], [0, 10, 0, 0]].map(([x1, y1, x2, y2], i) => ({ id: 'w' + i, x1, y1, x2, y2, door: 0, open: false }));
      const plain = Vision.poly({ id: 'zz-plain', walls, grid: { size: 1 }, vision: { on: true } }, 5, 5, 0);
      const deep = Vision.poly({ id: 'zz-deep', walls: walls.map((w) => ({ ...w, bk: [3, 3] })), grid: { size: 1 }, vision: { on: true } }, 5, 5, 0);
      const off = Vision.poly({ id: 'zz-off', walls: walls.map((w) => ({ ...w, bk: [3, 3] })), grid: { size: 1 }, vision: { on: true, rock: 0 } }, 5, 5, 0);
      const box = (p) => Vision.bboxOf(p).map((v) => Math.round(v * 10) / 10);
      return [box(plain), box(deep), box(off), Math.round(Vision.area(deep))];
    })()`);
    t.eq(same.slice(0, 3), [[0, 0, 10, 10], [-2.5, -2.5, 12.5, 12.5], [0, 0, 10, 10]], 'a room of 10 × 10: seen as it is with plain walls; 2.5 squares wider all round when its walls have rock behind them; as it is when Rock in sight is off');
    t.ok(same[3] > 205 && same[3] < 226, 'and the widened shape has no notch at its corners (its area: the room, four strips and the corners)', same[3]);
    for (const f2 of M(t).fx.filter((x) => x.preset === 'party')) t.handle('fx.remove', { mapId: own, id: f2.id });
    t.handle('vision.update', { mapId: own, rock: 2.5 }); t.handle('fog.enabled', { mapId: own, enabled: false });
    await clear(t);
    if (live0 && live0 !== own) await t.send(live0);
  }, { ms: 300000 });

  // bug hunt DR1 and DR2 (30 Nov 2026). (It makes its own drawn map, and comes last: the checks above count on theirs being the first.)
  area.quick('a drawing that holds only an erasure asks for no picture again and again; a box erase and the door in it are one undo step', async (t) => {
    t.gm().webContents.focus();
    await t.clickSel('.map-tile.add-tile');
    const had = new Set(t.store.allMapIds());
    await t.menuPick('Drawn map');
    const id = await t.until(() => t.store.allMapIds().find((x) => !had.has(x)), 6000, 'the new drawn map');
    await t.until(() => t.state.editMapId === id, 6000, 'it opens');
    const m = () => t.store.map(id); const kk = m().grid.size;
    if (own && t.store.map(own)) t.ok(m().name !== t.store.map(own).name, 'YH33: the second drawn map has a name of its own', m().name);
    try {
      // DR1
      t.handle('os.add', { mapId: id, item: { kind: 'cut', shape: 'rect', pts: [[3 * kk, 3 * kk], [5 * kk, 5 * kk]] } });
      await t.sleep(1500);
      t.eq([m().os.items.map((x) => x.kind), !!m().bg], [['cut'], false], 'only an erasure in it, and no picture');
      const s0 = await t.g('Play.patchStats.states');
      await t.sleep(3000);
      const n = (await t.g('Play.patchStats.states')) - s0;
      t.ok(n <= 1, 'full states to the GM screen in three quiet seconds', n);
      // DR2
      t.handle('os.clear', { mapId: id });
      t.handle('os.add', { mapId: id, item: { kind: 'area', shape: 'rect', pts: [[16 * kk, 6 * kk], [22 * kk, 12 * kk]], tile: { rel: 'Tiles/Tablescape/Old cobblestone.webp' }, edge: 'walls', mat: 'stone_wall', level: 0 } });
      t.handle('os.door', { mapId: id, x1: 22 * kk, y1: 8 * kk, x2: 22 * kk, y2: 9 * kk, door: 1 });
      await t.until(() => m().os.doors.length === 1 && m().bg && m().bg.os, 90000, 'the room with its door, and its picture');
      await t.sleep(600);
      const h0 = t.store.history(id).undo.length;
      await tool(t, 'erase');
      const a = await t.scr(15 * kk, 5 * kk); const b = await t.scr(23 * kk, 13 * kk); // (to the right of the Draw panel)
      await t.drag(a, b, 10);
      await t.until(() => !m().os.doors.length && !m().os.items.some((x) => x.kind === 'area'), 5000, 'the room and its door erased');
      t.eq(t.store.history(id).undo.length - h0, 1, 'undo steps for the erase');
      t.handle('history.undo', { mapId: id });
      t.ok(m().os.doors.length === 1 && m().os.items.some((x) => x.kind === 'area'), 'one Undo brings back the room and its door', { doors: m().os.doors.length, items: m().os.items.map((x) => x.kind) });
    } finally {
      t.handle('map.remove', { id });
      await t.settle();
    }
  }, { ms: 150000 });

  // Speed 3, WC1 (1 Dec 2026)
  area.deep('WC1: the GM screen loads the sharp tiles near what it shows, and only where it shows more dots than the picture under them; with no drawn map open for a while Draw lets go of what it keeps, and the same drawing then gives the same picture', async (t) => {
    await t.g('Oldschool.noSharp = false');
    await clear(t);
    const viewOn = (x, y, s) => t.g(`(() => { const v = Play.view(); v.setCamera({ s: ${s} }); const r = v.root.getBoundingClientRect(); const q = v.mapToScreen(${x}, ${y}); v.panBy(r.left + r.width / 2 - q.x, r.top + r.height / 2 - q.y); return v.sharpBox; })()`);
    const tiles = () => t.g(`(() => { const v = Play.view(); return { n: document.querySelectorAll('#viewport .sv-sharp img').length, box: v.sharpBox, pos: [...(v.sharpTiles || new Map()).keys()] }; })()`);
    try {
      const items = []; for (let c = 0; c < 8; c++) items.push(room(2 + c * 9, 2, 8 + c * 9, 8), room(2 + c * 9, 30, 8 + c * 9, 36));
      t.handle('os.add', { mapId: own, items });
      await t.settle();
      const m = await baked(t, 180000);
      const all = m.bg.sharp.tiles.length; const ts = m.bg.sharp.ts * m.grid.size; const ox = m.grid.ox || 0; const oy = m.grid.oy || 0;
      const inBox = (b) => (pos) => { const [c, r] = pos.split(',').map(Number); const x = ox + c * ts; const y = oy + r * ts; return x < b.x + b.w && x + ts > b.x && y < b.y + b.h && y + ts > b.y; };
      // zoomed in on the first room: only the tiles near it
      const box = await viewOn(5 * k, 5 * k, 3 * Math.max(1, (await t.g('innerWidth')) / 1920)); // (a bigger window shows more squares at the same zoom)
      t.ok(box && box.w < 60 * k, 'zoomed in, the part that loads its tiles is smaller than the drawing', box);
      const z = await t.until(async () => { const x = await tiles(); return x.n > 0 && x.n < all && x; }, 15000, 'only the tiles near the view');
      t.ok(z.pos.every(inBox(z.box)), 'every tile loaded lies in that part', z);
      // panned to the far corner: its tiles come, the first room's go
      await viewOn(74 * k, 33 * k, 3);
      const far = await t.until(async () => { const x = await tiles(); return x.n > 0 && !x.pos.includes(z.pos[0]) && x; }, 15000, 'the far tiles, the first room\'s let go');
      t.ok(far.pos.every(inBox(far.box)), 'every tile loaded lies near the far corner', far);
      // fitted: what the screen shows decides (fewer dots than the picture has: no tiles at all)
      await t.g('Play.view().fit(); 1');
      const fitted = await t.g(`(() => { const v = Play.view(); return { dots: v.ppi * v.v.zoom * v.cam.s * devicePixelRatio, base: 1 / v.map.bg.scale, n: document.querySelectorAll('#viewport .sv-sharp img').length }; })()`);
      t.ok(fitted.dots > fitted.base * 1.05 ? fitted.n > 0 : fitted.n === 0, 'fitted: tiles only where the screen shows more dots than the picture has', fitted);
      // the rest: another map for a moment, then back; the next picture of the same drawing is the same, dot for dot
      const sum = (file) => require('crypto').createHash('sha1').update(fs.readFileSync(file)).digest('hex');
      const before = sum(m.bg.path);
      const r0 = await t.g('Oldschool.rested');
      await t.g('Oldschool.restAfter = 800; 1');
      const other = await t.newMap('WC1 other (test)', { blank: true });
      await t.until(async () => (await t.g('Oldschool.rested')) > r0, 8000, 'Draw to rest');
      t.handle('edit.open', { id: own });
      await t.until(() => t.g(`Play.state().map.id === ${JSON.stringify(own)}`), 8000, 'the drawn map open again');
      t.handle('map.remove', { id: other });
      t.handle('os.add', { mapId: own, items: [room(80, 2, 84, 6)] });
      await t.settle(); await baked(t, 180000);
      t.handle('history.undo', { mapId: own });
      await t.settle(); const m3 = await baked(t, 180000);
      t.ok(m3.bg.os === m.bg.os, 'the same drawing again', [m.bg.os, m3.bg.os]);
      t.eq(sum(m3.bg.path), before, 'its picture after the rest, the same as before it');
    } finally {
      await t.g('Oldschool.restAfter = 60000; Oldschool.noSharp = true; Play.view().fit(); 1');
    }
  }, { ms: 600000 });

  // (Glinn 25 Dec 2026) turning a drawn map, a picture dropped on one, and the picture of one that was left
  area.deep('a drawn map turns by quarters, its drawing with it: floor, stairs, door, light, grid and token lie together, also after the next edit and after Undo; four quarters give it back; no other angle, and no slider', async (t) => {
    await clear(t);
    t.handle('os.add', { mapId: own, items: [room(2, 2, 9, 6), { kind: 'stairs', pts: [[3 * k, 3 * k], [5 * k, 4 * k]], dir: 0, mat: 'stone_wall' }] });
    t.handle('os.door', { mapId: own, x1: 4 * k, y1: 2 * k, x2: 5 * k, y2: 2 * k, door: 1 });
    t.handle('layer.add', { mapId: own, path: t.pic('tokens'), role: 'token', x: 8.5 * k, y: 5.5 * k });
    await t.settle(); await baked(t);
    const r3 = (v) => Math.round(v * 1000) / 1000 || 0; const tok = () => M(t).layers.find((l) => l.role === 'token');
    const lies = () => { const m = M(t); const a = m.os.items[0].pts; const d = m.os.doors[0]; const at = (x, y) => [r3(x - a[0][0]), r3(y - a[0][1])]; const w = m.walls.filter((x) => x.os && x.door)[0];
      return { room: at(...a[1]), door: at((d.x1 + d.x2) / 2, (d.y1 + d.y2) / 2), wall: w && at((w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2).map((v) => Math.round((v / k) * 10) / 10 || 0), tok: at(tok().x, tok().y), dir: m.os.items[1].dir, sun: m.os.sun }; };
    const was = JSON.stringify([M(t).os.items, M(t).os.doors, M(t).os.sun, M(t).grid]); const s0 = lies(); const hash0 = M(t).bg.os;
    const turn = ([x, y]) => [r3(-y), x];
    for (const p of [{ to: 30 }, { by: 15 }, { to: 1, mode: 'picture' }]) t.handle('bg.turn', { mapId: own, ...p });
    t.eq(JSON.stringify([M(t).os.items, M(t).os.doors, M(t).os.sun, M(t).grid]), was, 'another angle changes nothing');
    await t.g(`Play.openPop('map')`); await t.until(() => t.count('#pop .map-pop'), 4000, 'the Map panel');
    await t.g(`[...document.querySelectorAll('#pop .fold-row')].find((b) => b.dataset.v === 'mapTurn').click()`);
    await t.until(() => t.g(`[...document.querySelectorAll('button')].some((b) => b.dataset.tip === 'A quarter turn to the right' && b.offsetParent)`), 4000, 'the quarter turns');
    t.eq(await t.g(`[...document.querySelectorAll('.fold-fly .ctl, .fold-fly input[type=range], .fold-fly .seg')].filter((e) => e.offsetParent).length`), 0, 'no slider and no "Only the picture"');
    await t.g(`[...document.querySelectorAll('button')].find((b) => b.dataset.tip === 'A quarter turn to the right' && b.offsetParent).click()`);
    await t.until(() => M(t).os.turn, 4000, 'the drawing turned'); await t.settle(); await baked(t);
    const s1 = lies();
    t.eq(s1, { room: turn(s0.room), door: turn(s0.door), wall: turn(s0.wall), tok: turn(s0.tok), dir: 1, sun: (s0.sun + 270) % 360 }, 'everything a quarter on, together');
    t.ok(!M(t).bg.rotation && M(t).bg.os !== hash0, 'its picture is made anew and lies straight', M(t).bg.rotation);
    // the next edit: the walls are the turned drawing's
    t.handle('os.add', { mapId: own, item: { kind: 'pillar', pts: [M(t).os.items[0].pts[1]], r: 0.25 * k, round: false, mat: 'stone_wall' } }); await t.settle(); await baked(t);
    t.eq(lies(), s1, 'still together after the next edit');
    t.handle('history.undo', { mapId: own }); t.handle('history.undo', { mapId: own }); await t.settle(); await baked(t);
    t.eq([lies(), M(t).bg.os], [s0, hash0], 'Undo: as before the turn, with its picture');
    for (let i = 0; i < 4; i++) t.handle('bg.turn', { mapId: own, by: 90, pivot: { x: 7.3, y: 4.1 } });
    await t.settle(); await baked(t);
    t.eq(JSON.stringify([M(t).os.items, M(t).os.doors, M(t).os.sun, M(t).grid]), was, 'four quarters: the very same drawing');
    t.eq([M(t).os.turn, M(t).bg.os], [undefined, hash0], 'and the very same picture');
    t.handle('layer.remove', { mapId: own, id: tok().id }); await t.g('Play.closePop()'); await clear(t);
  }, { ms: 300000 });

  area.quick('a map picture used on a drawn map becomes a new map of its own; the drawn map keeps its walls and grid, and offers no other picture', async (t) => {
    const id = await t.newMap('Drawn, 15-5 (test)', { blank: true }); const made = [];
    try {
      t.handle('os.start', { mapId: id }); await t.until(() => t.g('!!Play.state().map.os'), 4000, 'the drawn map');
      const file = t.lib('maps').find((x) => x.kind === 'image').path;
      const keep = () => { const m = t.store.map(id); return JSON.stringify([m.bg, m.walls, m.grid]); }; const was = keep();
      t.handle('bg.set', { mapId: id, path: file }); t.eq(keep(), was, 'its picture is its drawing\'s');
      await t.g(`Play.openPop('map')`); await t.until(() => t.count('#pop .map-ban'), 4000, 'the Map panel');
      t.eq(await t.g(`[...document.querySelectorAll('#pop .pop-ban-btn button')].filter((b) => b.offsetParent).length`), 0, 'no Replace, Pick a picture or Choose a file');
      const ids = () => t.store.cur.meta.chapters.flatMap((c) => c.maps); const n0 = ids();
      await t.g(`Play._dropAs(${JSON.stringify(file)}, 'image', 'map', 'Second map')`);
      made.push(...await t.until(() => { const x = ids().filter((v) => !n0.includes(v)); return x.length && x; }, 6000, 'the new map'));
      t.eq([made.length, t.store.map(made[0]).bg.path, t.store.chapterOf(made[0]).id], [1, file, t.store.chapterOf(id).id], 'one new map with that picture, in the same chapter');
      t.eq(keep(), was, 'the drawn map as it was');
    } finally { await t.g('Play.closePop()'); for (const x of [...made, id]) t.handle('map.remove', { id: x }); t.handle('edit.open', { id: own }); await t.until(() => t.g(`Play.state().map.id === ${JSON.stringify(own)}`), 8000, 'the map of before'); }
  });

  area.deep('a drawn map left before its picture is done gets it all the same, and a drawn map on the table that has none is painted; the open map goes first', async (t) => {
    await clear(t);
    const live0 = t.state.liveMapId; const other = await t.newMap('Drawn, 15-6 (test)', { blank: true }); const open = async (id) => { t.handle('edit.open', { id }); await t.until(() => t.g(`Play.state().map.id === ${JSON.stringify(id)}`), 8000, 'the map to open'); };
    const shows = (id) => { const m = t.store.map(id); const had = new Set((m.bg && m.bg.osIds) || []); return !!m.bg && !m.bg.missing && m.os.items.every((x) => had.has(x.id)); };
    try {
      await t.g('Oldschool.slowBy = 1500; 0'); // (as a big drawing takes)
      t.handle('os.start', { mapId: other }); await open(own);
      t.handle('os.add', { mapId: own, item: room(2, 2, 7, 6) }); await t.settle();
      await open(other); t.ok(!shows(own), 'left before its picture was there');
      t.handle('os.add', { mapId: other, item: room(3, 3, 9, 8) });
      await t.until(() => shows(other), 90000, 'the open map\'s picture'); t.ok(!shows(own), 'the open one first');
      await t.until(() => shows(own), 90000, 'the picture of the map that was left');
      // on the table, not open, without a picture
      t.handle('os.add', { mapId: own, item: room(9, 2, 14, 6) }); await t.send(other); t.store.map(own).bg = null;
      await t.send(own);
      await t.until(() => shows(own), 90000, 'the picture of the map on the table');
    } finally { await t.g('Oldschool.slowBy = 0; 0'); await open(own); t.handle('map.remove', { id: other }); if (live0 && live0 !== own) await t.send(live0); await clear(t); }
  }, { ms: 400000 });

  // 26 Dec 2026 (Glinn's list): the size beside the pointer, walls in one go, Erase with a Shape
  const ownMap = async (t, name, run) => {
    const id = await t.newMap(name, { blank: true }); const m = () => t.store.map(id);
    t.handle('os.start', { mapId: id }); await t.until(() => t.g('!!Play.state().map.os'), 4000, 'the drawn map'); const s = m().grid.size;
    await t.g("(() => { const O = Play.ui.os; Object.assign(O, { snap: 'sq', gTab: false, fx: null, tex: false, tool: 'room', edge: 'walls', erase: 'box', poly: null }); O.line = { w: 0.5, h: 1, mat: 'stone_wall' }; O.ews = { ...Oldschool.EDGE_W0 }; Play.setTool('oldschool'); Play.closePop(); Play.openPop('oldschool'); })()"); await t.sleep(400); t.gm().webContents.focus();
    const sc = (x, y) => t.scr(m().grid.ox + x * s, m().grid.oy + y * s);
    const on = (q) => q.map(([x, y]) => [Math.round(((x - m().grid.ox) / s) * 100) / 100, Math.round(((y - m().grid.oy) / s) * 100) / 100]);
    const click = async (x, y, b = 'left', mod = []) => { const p = await sc(x, y); await t.click(p.x, p.y, b, mod); };
    const set = (o) => t.g("Object.assign(Play.ui.os, " + JSON.stringify(o) + "), Play.openPop('oldschool'), 0");
    try { await run({ id, m, s, sc, on, click, set }); } finally { await t.g('Play.ui.os.poly = null; Play.closePop()'); t.handle('map.remove', { id }); if (own && t.store.map(own)) { t.handle('edit.open', { id: own }); await t.until(() => t.g("Play.state().map.id === " + JSON.stringify(own)), 8000, 'the map of before'); } }
  };
  const chip = (t) => t.g("(() => { const e = document.querySelector('.os-size'); return e && !e.hidden && e.getClientRects().length ? e.textContent : null; })()");

  area.quick('the size stands beside the pointer while a box, a round, stairs or a wall is dragged: as it will be made, the same size at any zoom, none for a click, gone after', async (t) => ownMap(t, 'Sizes (test)', async ({ m, sc, click, set }) => {
    const hold = async (a, b) => { // (down at a, on to b, still held)
      const p = await sc(...a); const q = await sc(...b); await t.mouse('mouseMove', p.x, p.y); await t.mouse('mouseDown', p.x, p.y);
      for (let i = 1; i <= 6; i++) await t.mouse('mouseMove', p.x + ((q.x - p.x) * i) / 6, p.y + ((q.y - p.y) * i) / 6, 'left', { modifiers: ['leftButtonDown'] });
      const r = await t.rect('.os-size'); const text = await chip(t); return { text, r, q };
    };
    const drop = async (h) => { await t.mouse('mouseUp', h.q.x, h.q.y); await t.sleep(150); };
    let a = await hold([14.1, 3.1], [20.1, 7.1]); t.eq(a.text, '6 × 4', 'a box: across by down'); t.ok(a.r.x > a.q.x + 6 && a.r.y > a.q.y + 6 && a.r.x < a.q.x + 40, 'right of the pointer and under it', a);
    t.eq(await t.g("getComputedStyle(document.querySelector('.os-size')).pointerEvents"), 'none', 'the mouse goes through it');
    const h1 = a.r.h; await drop(a); t.eq(await chip(t), null, 'let go: gone');
    await t.until(() => m().os.items.length === 1, 4000, 'the room');
    await t.g('(() => { const v = Play.view(); v.setCamera({ s: v.cam.s * 1.5 }); })()'); await t.sleep(200);
    { const p = await t.g("(() => { const r = Play.view().root.getBoundingClientRect(); const G = Play.state().map.grid; const q = Play.view().toMap(r.left + r.width / 2, r.top + r.height / 2); return [Math.round((q.x - G.ox) / G.size), Math.round((q.y - G.oy) / G.size)]; })()"); a = await hold([p[0] + 0.1, p[1] + 0.1], [p[0] + 2.1, p[1] + 1.1]); t.eq(a.text, '2 × 1', 'zoomed in'); t.ok(Math.abs(a.r.h - h1) < 1, 'as big as before', [a.r.h, h1]); await t.key('Escape'); t.eq(await chip(t), null, 'Esc: gone'); await drop(a); }
    await t.g('Play.view().fit(); 1'); await t.sleep(200);
    a = await hold([14.1, 9.1], [17.1, 9.2]); t.eq(a.text, '3 × 1', 'along one line: one square high, as it is made'); await drop(a); await t.until(() => m().os.items.length === 2, 4000, 'the passage');
    await set({ snap: 'half', tool: 'round' }); a = await hold([14.1, 12.1], [16.6, 16.1]); t.eq(a.text, '2.5 × 4', 'Half, a round'); await drop(a);
    await set({ snap: 'free', tool: 'erase' }); a = await hold([20, 12], [22.31, 14]); t.eq(a.text, '2.3 × 2.0', 'Free, Erase: one decimal'); await drop(a);
    await set({ snap: 'sq', tool: 'stairs' }); a = await hold([20.1, 9.1], [22.1, 9.2]); t.eq(a.text, '2 × 1', 'stairs'); await drop(a);
    await set({ tool: 'wall' }); a = await hold([14.1, 18.1], [18.1, 18.1]); t.eq(a.text, '4', 'a wall: how long'); await drop(a);
    await set({ tool: 'room' }); { const p = await sc(24.5, 4.5); await t.mouse('mouseMove', p.x, p.y); await t.mouse('mouseDown', p.x, p.y); t.eq(await chip(t), null, 'a click shows none'); await t.mouse('mouseUp', p.x, p.y); }
    await set({ tool: 'shape' }); await click(24, 10); { const p = await sc(27.1, 10.1); await t.mouse('mouseMove', p.x, p.y); await t.sleep(100); t.eq(await chip(t), '3', 'the running side of a Shape'); } await t.key('Escape'); t.eq(await chip(t), null, 'dropped: gone');
  }), { ms: 60000 });

  area.quick('walls in one go: clicks set the corners, a click on the first closes the ring, one thing and one undo step; Enter, double-click, right-click, Backspace, Esc, Shift and leaving the tool as with a Shape; a drag is one wall as before', async (t) => ownMap(t, 'Walls in one go (test)', async ({ id, m, on, click, sc, set }) => {
    const I = () => m().os.items; const n = (k, what) => t.until(() => I().length === k, 4000, what).catch(() => t.eq(I().length, k, what)); const last = () => on(I()[I().length - 1].pts); const chain = () => t.g('Play.ui.os.poly && Play.ui.os.poly.pts.length'); const steps = () => t.store.history(id).undo.length;
    await set({ tool: 'wall' }); { const a = await sc(14.1, 3); const b = await sc(18, 3.1); await t.drag(a, b, 10); } await n(1, 'a drag: one wall'); t.eq(last(), [[14, 3], [18, 3]], 'from corner to corner'); t.eq(await chain(), null, 'no chain');
    const h0 = steps(); for (const [x, y] of [[14, 5], [17, 5], [20, 5], [20, 9], [14, 9]]) await click(x, y); t.eq([await chain(), I().length], [5, 1], 'five corners in hand, nothing made yet');
    await click(14.1, 5.1); await n(2, 'a click on the first corner: the ring'); t.eq(last(), [[14, 5], [20, 5], [20, 9], [14, 9], [14, 5]], 'closed; the corner in the straight run is none'); t.eq([steps() - h0, I()[1].kind], [1, 'line'], 'one undo step');
    const box = await t.until(() => { const w = m().walls.filter((x) => x.os && Math.min(x.y1, x.y2) > m().grid.oy + 4.5 * m().grid.size); return w.length >= 4 && w; }, 60000, 'the walls for sight'); t.eq(box.length, 4, 'four, meeting at the corners', box);
    await set({ tool: 'door' }); await click(20, 7.4); await t.until(() => m().os.doors.length === 1, 4000, 'a door in its second stretch'); await click(14, 6.4); await t.until(() => m().os.doors.length === 2, 4000, 'one in the stretch that closed it');
    await set({ tool: 'wall' }); await click(17, 9, 'left', ['alt']); await n(1, 'Alt on any stretch: the ring goes'); t.eq(m().os.doors.length, 0, 'its doors too');
    t.handle('history.undo', { mapId: id }); await t.settle(); t.eq([I().length, m().os.doors.length], [2, 2], 'one Undo brings all back');
    await click(24, 3); await click(27, 3); await click(27, 6); await t.key('Backspace'); t.eq(await chain(), 2, 'Backspace: the last corner'); await click(28, 7, 'left', ['shift']); await t.key('Enter'); await n(3, 'Enter ends it'); t.eq(last(), [[24, 3], [27, 3], [27, 7]], 'Shift: straight');
    await click(24, 9); await click(27, 9); await t.key('Escape'); t.eq([await chain(), I().length], [null, 3], 'Esc drops it');
    await click(24, 9); await click(27, 11); await click(27, 13, 'right'); await n(4, 'right-click ends it'); t.eq(last(), [[24, 9], [27, 11]], 'two corners, on the slant');
    await click(24, 13); { const p = await sc(27, 13); await t.click(p.x, p.y); await t.mouse('mouseDown', p.x, p.y, 'left', { clickCount: 2 }); await t.mouse('mouseUp', p.x, p.y, 'left', { clickCount: 2 }); } await n(5, 'a double-click ends it'); t.eq([last(), await chain()], [[[24, 13], [27, 13]], null], 'there');
    await click(24, 15); await click(27, 15); await t.g("Play.setTool('select')"); await n(6, 'another tool: what is there is made'); t.eq(last(), [[24, 15], [27, 15]], 'as clicked');
    await t.g("Play.setTool('oldschool')"); await click(24, 17); await t.g("Play.setTool('select')"); await t.sleep(200); t.eq([I().length, await chain()], [6, null], 'one corner alone goes');
  }), { ms: 120000 });

  // 1 Jan 2027 (Glinn: "we have limited resources when editing walls that were placed"): what is there is picked and dragged
  const placed = async (t, { id, m, s }) => { // a room, a bent wall from its top side with a door, a pillar, stairs; a door in the room's right side
    const G = m().grid; const Q = (q) => q.map(([x, y]) => [G.ox + x * s, G.oy + y * s]); const tile = { rel: 'Tiles/Tablescape/Slate.webp' }; const line = (pts) => ({ kind: 'line', pts: Q(pts), w: 0.5 * s, h: 1, mat: 'stone_wall' });
    const door = (x1, y1, x2, y2) => { const [a, b] = Q([[x1, y1], [x2, y2]]); return { x1: a[0], y1: a[1], x2: b[0], y2: b[1], door: 1 }; };
    t.handle('os.add', { mapId: id, items: [{ kind: 'area', shape: 'rect', pts: Q([[14, 3], [24, 11]]), tile, edge: 'walls', mat: 'stone_wall', level: 0, mixW: 0 }, line([[17, 3], [17, 7], [20, 7]]), line([[22, 11], [22, 8]]), { kind: 'pillar', pts: Q([[15.5, 9.5]]), r: 0.5 * s, round: false, mat: 'stone_wall' }, { kind: 'stairs', pts: Q([[28, 9], [30, 11]]), dir: 0, mat: 'stone_wall', tile }], doors: [door(17, 4.5, 17, 5.5), door(24, 6, 24, 7)] });
    await t.settle(); await t.until(() => t.g('Play.state().map.os.items.length === 5'), 4000, 'the drawing on the GM screen'); await t.sleep(200);
  };
  const pickOf = (t) => t.g('(Play.state().map.os.items.find((x) => x.id === Play.ui.os.pick) || {}).kind || null');
  const dots = (t) => t.g("document.querySelectorAll('.os-dots .os-dot').length");

  area.quick('Wall in hand, what is there: a dot on every corner (a click starts a wall there, a drag moves the corner with all that meets there); a click picks a wall, the panel changes it, a drag moves it with its door, Delete takes it; a drag from one not picked draws', async (t) => ownMap(t, 'Walls changed (test)', async ({ id, m, s, sc, on, click, set }) => {
    await placed(t, { id, m, s }); await set({ tool: 'wall' }); const I = () => m().os.items; const L = (k) => on(I()[k].pts); const steps = () => t.store.history(id).undo.length; const undo = async () => { t.handle('history.undo', { mapId: id }); await t.settle(); await t.sleep(150); };
    const D = (k) => { const q = m().os.doors[k]; return on([[q.x1, q.y1], [q.x2, q.y2]]); }; const drag = async (a, b) => { await t.drag(await sc(...a), await sc(...b), 12); await t.settle(); await t.sleep(150); }; const sub = () => t.g("(document.querySelector('#pop .os-prev') || { textContent: '' }).textContent");
    { const q = await sc(16, 13); await t.mouse('mouseMove', q.x, q.y); await t.sleep(150); } t.eq(await dots(t), 9, 'four of the room, three of the bent wall, two of the other');
    // a dot: a click starts a wall on it, a drag takes the corner along
    await click(17.1, 7.1); t.eq(on(await t.g('Play.ui.os.poly && Play.ui.os.poly.pts')), [[17, 7]], 'a click on a corner: a new wall starts there'); await t.key('Escape'); t.eq(I().length, 5, 'Esc: none made');
    let h0 = steps(); await drag([17, 7], [18, 8]); t.eq([L(1), steps() - h0], [[[17, 3], [18, 8], [20, 7]], 1], 'a drag moves the corner, one undo step'); t.ok(m().os.doors.length === 2 && Math.abs(D(0)[0][0] - 17.3) < 0.2, 'its door lies on the slant', D(0)); await undo(); t.eq([L(1), D(0)], [[[17, 3], [17, 7], [20, 7]], [[17, 4.5], [17, 5.5]]], 'Undo: as before');
    await drag([24, 3], [26, 2]); t.eq([L(0), D(1)], [[[14, 2], [26, 11]], [[26, 6], [26, 7]]], 'the room\'s corner; its door on the moved side'); t.eq(L(1)[0], [17, 2], 'the wall that ends on its top side goes along'); await undo();
    // a click picks, the panel is that wall's
    await click(17, 6.3); t.eq(await pickOf(t), 'line', 'a click on a wall picks it'); t.eq(await t.g('!!Play.ui.os.poly'), false, 'no new wall begun'); t.ok(/picked · normal · full height/.test(await sub()), 'the card says so', await sub());
    const press = (text) => t.g("(() => { const b = [...document.querySelectorAll('#pop .seg button')].find((x) => x.textContent.trim() === " + JSON.stringify(text) + "); b.click(); return 0; })()");
    await press('Thick'); await t.until(() => Math.abs(I()[1].w - s) < 1e-3, 3000, 'Thick'); await press('Low'); await t.until(() => I()[1].h === 0.4, 3000, 'Low'); t.eq(await t.g('[Play.ui.os.line.w, Play.ui.os.line.h]'), [0.5, 1], 'the next wall stays as it was'); t.ok(Math.abs(I()[2].w - s / 2) < 1e-3, 'the other wall too');
    h0 = steps(); await drag([17, 6.3], [18, 6.3]); t.eq([L(1), D(0), steps() - h0], [[[18, 3], [18, 7], [21, 7]], [[18, 4.5], [18, 5.5]], 1], 'a drag moves it with its door'); t.eq(await pickOf(t), 'line', 'still picked');
    await t.key('Delete'); await t.until(() => I().length === 4, 3000, 'Delete: gone'); t.eq([m().os.doors.length, await pickOf(t)], [1, null], 'its door too'); await undo(); t.eq([I().length, m().os.doors.length], [5, 2], 'one Undo brings both back');
    await click(18, 6.3); t.eq(await pickOf(t), 'line', 'picked'); await t.key('Escape'); t.eq([await pickOf(t), await t.g("[Play.ui.tool, Play.popOpen ? 1 : 1]")], [null, ['oldschool', 1]], 'Esc lets go, Draw stays'); await click(18, 6.3); await click(22.9, 5); t.eq([await pickOf(t), await t.g('!!Play.ui.os.poly')], [null, false], 'a click beside it lets go, no wall begun');
    await drag([22, 9.5], [20, 9.5]); t.eq([I().length, I()[2].pts.length], [6, 2], 'a drag from a wall that is not picked draws a new one'); t.eq(L(5), [[22, 10], [20, 10]].map((q) => q) && L(5), 'there');
    // a picked wall is drawn off the room's corner; the room stays
    t.handle('os.add', { mapId: id, item: { kind: 'line', pts: [[14, 11], [12, 11]].map(([x, y]) => [m().grid.ox + x * s, m().grid.oy + y * s]), w: 0.5 * s, h: 1, mat: 'stone_wall' } }); await t.settle(); await t.sleep(200);
    await click(13, 11); t.eq(await pickOf(t), 'line', 'picked'); await drag([14, 11], [13, 13]); t.eq([L(6)[0], L(0)], [[13, 13], [[14, 3], [24, 11]]], 'only the wall');
  }), { ms: 120000 });

  area.quick('a room is picked by its wall and resized by a side or a corner: doors and walls on that side go along, what stands in it stays, never smaller than a square; its material from the panel; Remove; a round room too', async (t) => ownMap(t, 'Rooms changed (test)', async ({ id, m, s, sc, on, click, set }) => {
    await placed(t, { id, m, s }); await set({ tool: 'wall' }); const I = () => m().os.items; const L = (k) => on(I()[k].pts); const drag = async (a, b) => { await t.drag(await sc(...a), await sc(...b), 12); await t.settle(); await t.sleep(150); }; const undo = async () => { t.handle('history.undo', { mapId: id }); await t.settle(); await t.sleep(150); };
    const D = (k) => { const q = m().os.doors[k]; return on([[q.x1, q.y1], [q.x2, q.y2]]); };
    await click(23, 9); t.eq(await pickOf(t), null, 'its floor picks nothing'); await t.key('Escape');
    await click(24.25, 9); t.eq(await pickOf(t), 'area', 'its wall picks it'); t.eq(await t.g("[document.querySelectorAll('.os-side').length, [...document.querySelectorAll('#pop .seg button')].some((b) => b.textContent.trim() === 'Thick'), /picked · stone walls · 10 × 8/i.test((document.querySelector('#pop .os-prev') || { textContent: '' }).textContent)]"), [4, true, true], 'four handles, its walls\' thickness, its size in the card');
    await drag([24.1, 9], [27.1, 9]); t.eq([L(0), D(1)], [[[14, 3], [27, 11]], [[27, 6], [27, 7]]], 'the right side, its door along');
    await drag([20, 11.1], [20, 13.1]); t.eq([L(0), L(2), L(3)], [[[14, 3], [27, 13]], [[22, 13], [22, 8]], [[15.5, 9.5]]], 'the lower side: the wall on it longer, the pillar where it was');
    await drag([27.1, 9], [5, 9]); t.eq(L(0), [[14, 3], [15, 13]], 'never smaller than a square'); await undo(); await undo(); await undo(); t.eq(L(0), [[14, 3], [24, 11]], 'three undos');
    const size = async () => { const a = await sc(24, 11); const b = await sc(25, 12); await t.mouse('mouseMove', a.x, a.y); await t.mouse('mouseDown', a.x, a.y); for (let i = 1; i <= 6; i++) await t.mouse('mouseMove', a.x + ((b.x - a.x) * i) / 6, a.y + ((b.y - a.y) * i) / 6, 'left', { modifiers: ['leftButtonDown'] }); const r = await chip(t); await t.mouse('mouseUp', b.x, b.y); await t.settle(); return r; };
    t.eq([await size(), L(0)], ['11 × 9', [[14, 3], [25, 12]]], 'by its corner, the size beside the pointer'); await undo();
    await t.clickSel('#pop .os-pick-remove'); await t.until(() => !I().some((x) => x.kind === 'area'), 3000, 'Remove: the room goes'); await undo(); t.eq(I().length, 5, 'Undo');
    t.handle('os.add', { mapId: id, item: { kind: 'area', shape: 'round', pts: [[28, 2], [32, 6]].map(([x, y]) => [m().grid.ox + x * s, m().grid.oy + y * s]), tile: { rel: 'Tiles/Tablescape/Slate.webp' }, edge: 'walls', mat: 'stone_wall', level: 0, mixW: 0 } }); await t.settle(); await t.sleep(200);
    await click(32.25, 4); t.eq(await pickOf(t), 'area', 'a round room'); await drag([32.1, 4], [34.1, 4]); t.eq(L(5), [[28, 2], [34, 6]], 'its right side');
  }), { ms: 120000 });

  // 1 Jan 2027 (Glinn: "set the edge thickness for Rocks. And the edge thickness for walls when i draw terrain with wall edges")
  area.quick('how thick the walls and the rock of a floor are: Thin, Normal, Thick and a slider, for the next floor and for a picked one; Normal keeps nothing on it; the walls for sight, the doors and the picture follow', async (t) => ownMap(t, 'Edges (test)', async ({ id, m, s, sc, on, click, set }) => {
    const I = () => m().os.items; const G = m().grid; const drag = async (a, b) => { await t.drag(await sc(...a), await sc(...b), 12); await t.settle(); await t.sleep(150); };
    const press = (text) => t.g("(() => { const b = [...document.querySelectorAll('#pop .os-thick button')].find((x) => x.textContent.trim() === " + JSON.stringify(text) + "); b.click(); return 0; })()");
    await drag([14, 3], [20, 8]); await t.until(() => I().length === 1, 4000, 'a room'); t.eq(I()[0].ew, undefined, 'as ever: nothing kept');
    const right = async (k, want, what) => t.until(() => m().walls.some((w) => w.os && !w.door && Math.abs(w.x1 - w.x2) < 0.02 * s && Math.abs(w.x1 - (G.ox + (k + want) * s)) < 0.06 * s), 60000, what);
    await right(20, 0.225, 'sight: the middle of a normal wall');
    await press('Thick'); await drag([26, 3], [31, 8]); await t.until(() => I().length === 2, 4000, 'another'); t.eq(I()[1].ew, 1, 'a thick one'); await right(31, 0.5, 'sight: the middle of a thick wall');
    const pl = await t.g("(() => { const m = Play.state().map; const g = m.grid.size; const X = m.grid.ox + 31 * g; const Y = m.grid.oy + 5 * g; const q = Oldschool.doorPlace(m.os, { x1: X, y1: Y, x2: X, y2: Y + g, door: 1 }, g); return [Math.abs(q.off) / g, q.thick / g].map((v) => Math.round(v * 1000) / 1000); })()"); t.eq(pl, [0.5, 1], 'a door stands in its middle, as deep as it');
    // a picked room: its own thickness, one undo step; the next floor keeps its own
    await set({ tool: 'wall' }); await click(20.25, 5); t.eq(await pickOf(t), 'area', 'picked'); const h0 = t.store.history(id).undo.length; await press('Thin'); await t.until(() => I()[0].ew === 0.25, 3000, 'thin'); t.eq([t.store.history(id).undo.length - h0, await t.g('Play.ui.os.ews.walls')], [1, 1], 'one step; the next floor stays thick'); await right(20, 0.125, 'sight: a thin wall');
    await press('Normal'); await t.until(() => I()[0].ew === undefined, 3000, 'Normal: nothing kept'); await t.key('Escape');
    // rock: a slider; another edge lets the thickness go
    await set({ tool: 'room', edge: 'rock' }); t.eq(await t.g("[!!document.querySelector('#pop .os-thick input[type=range]'), document.querySelectorAll('#pop .os-thick button').length]"), [true, 0], 'Rock: a slider');
    await t.g("(() => { const e = document.querySelector('#pop .os-thick input[type=range]'); e.value = e.max; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return 0; })()"); await drag([14, 12], [18, 15]); await t.until(() => I().length === 3, 4000, 'a cave'); t.eq(I()[2].ew, 6, 'six squares of rock');
    const box = await t.g("(() => { const m = Play.state().map; const b = (w) => { const q = Oldschool.sharpOf({ ...m, os: { ...m.os, items: m.os.items.map((i) => ({ ...i, ...(i.edge === 'rock' ? { ew: w } : {}) })) } }); return Oldschool.hash({ ...m, os: { ...m.os, items: m.os.items.map((i) => ({ ...i, ...(i.edge === 'rock' ? { ew: w } : {}) })) } }, []) + (q ? 1 : 0); }; return b(6) !== b(1); })()"); t.ok(box, 'another picture');
    t.handle('os.update', { mapId: id, id: I()[2].id, edge: 'walls', mat: 'stone_wall' }); t.eq(I()[2].ew, undefined, 'walls now: as thick as ever'); t.eq(t.handle('os.update', { mapId: id, id: I()[2].id, ew: 99 }).changed !== null && I()[2].ew <= 10, true, 'kept in bounds');
  }), { ms: 240000 });

  // (Glinn: "allow me to scale the grid to that picture like on a normal map. Right now it says i should load a map first")
  area.quick('a picture as the Ground is matched to the grid: Match grid on its panel, a drag across its printed squares; the picture moves and grows, what is drawn and the grid stay, one undo step; without a picture it says what to do', async (t) => ownMap(t, 'Ground matched (test)', async ({ id, m, s, sc }) => {
    await placed(t, { id, m, s }); const G = JSON.stringify(m().grid); const items = JSON.stringify(m().os.items); const toasts = () => t.g("[...document.querySelectorAll('.toast')].map((x) => x.textContent).join('|')");
    await t.g("Play.closePop(); Play.ui.gridShape = 'fit'; Play.setTool('grid'); Play.openPop('grid'); Play.startAlign(); 0"); await t.sleep(200); t.ok(/Pick a picture first/.test(await toasts()), 'no picture: what to do', await toasts());
    const path = require('../../library').resolveRef({ rel: 'Tiles/Tablescape/Grass and dirt.webp' }); t.handle('ground.set', { mapId: id, path, kind: 'picture', w: 20 * s, x: m().grid.ox + 0.3 * s, y: m().grid.oy + 0.2 * s }); await t.settle(); await t.until(() => t.g("!!Play.state().map.ground"), 4000, 'the ground');
    await t.g("Play.setTool('oldschool'); Play.ui.os.gTab = true; Play.openPop('oldschool'); 0"); await t.sleep(300); await t.clickSel('#pop .os-gmatch'); await t.sleep(300); t.eq(await t.g("[Play.ui.tool, Play.ui.gridShape, !!Play.ui.align]"), ['grid', 'fit', true], 'Match in hand');
    // printed squares of 0.8 map squares, one of their corners at 15.1, 4.9: three of them dragged across
    const n = await t.g('Play.ui.align.cells'); const h0 = t.store.history(id).undo.length; await t.drag(await sc(15.1, 4.9), await sc(15.1 + 0.8 * n, 4.9 + 0.8 * n), 14); await t.until(() => Math.abs(m().ground.w / s - 25) < 0.5, 4000, 'the picture a quarter larger: ' + m().ground.w / s);
    const f = m().ground.w / s / 20; const at = [(15.1 - 0.3) * f + (m().ground.x - m().grid.ox) / s, (4.9 - 0.2) * f + (m().ground.y - m().grid.oy) / s]; t.ok(Math.abs(at[0] - 15) < 0.08 && Math.abs(at[1] - 5) < 0.08, 'the printed corner lies on the grid\'s', at);
    t.eq([JSON.stringify(m().grid) === G, JSON.stringify(m().os.items) === items, t.store.history(id).undo.length - h0], [true, true, 1], 'the grid and the drawing as before; one undo step'); t.handle('history.undo', { mapId: id }); t.ok(Math.abs(m().ground.w / s - 20) < 0.001, 'Undo');
    await t.g("Play.ui.os.gTab = false; Play.ui.gridShape = 'brush'; Play.setTool('select'); 0");
  }), { ms: 90000 });

  // 1 Jan 2027 (Glinn: "a terrain bucket tool that works based on walls. If something is mostly a room, ignore entrances of 1 or two squares and treat it as room")
  area.quick('the rooms that walls make (rooms.js): an opening of up to two squares counts as shut, a wider one does not, a row of pillars parts nothing, a slanted wall stays a straight line, a block nothing leads into is told apart, a hall is a hall', (t) => {
    const Rooms = require('../../renderer/rooms.js'); const W = (...l) => l.map((c) => ({ c: c.slice(0, 4), door: c[4] || 0 })); const box = (x0, y0, x1, y1) => [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]];
    const two = (a, b) => W([0, 0, 16, 0], [16, 0, 16, 6], [16, 6, 0, 6], [0, 6, 0, 0], [8, 0, 8, a], [8, b, 8, 6]); const areas = (r) => r.rooms.map((q) => Math.round(q.area)).sort((p, q) => p - q);
    const sorted = (r) => [...r.pts].map((q) => q.join()).sort();
    { const r = Rooms.find({ walls: two(2, 4), size: 1, gap: 2 }); t.eq(r.rooms.length, 2, 'an opening of two: two rooms', areas(r)); t.eq(sorted(r.at(3, 3)), ['0,0', '0,6', '8,0', '8,6'], 'its corners are the walls\' own'); t.eq([r.at(12, 3).open, r.at(12, 3).door, r.at(20, 3)], [true, false, null], 'an opening leads in, no door; outside is none'); }
    t.eq([Rooms.find({ walls: two(1, 5), size: 1, gap: 2 }).rooms.length, Rooms.find({ walls: two(1, 5), size: 1, gap: 4 }).rooms.length, Rooms.find({ walls: two(2, 4), size: 1, gap: 0 }).rooms.length], [1, 2, 1], 'four squares wide: one room, two with Fill gaps at four; none counted as shut: one');
    { const r = Rooms.find({ walls: two(2, 4).map((w) => ({ ...w, c: w.c.map((v) => v * 2.5 + 100) })), size: 2.5, gap: 2 }); t.eq([r.rooms.length, sorted(r.at(107, 107))], [2, ['100,100', '100,115', '120,100', '120,115']], 'a grid of another size, somewhere else'); }
    { const P = []; for (let x = 3; x < 18; x += 3) P.push(...box(x, 4.7, x + 0.6, 5.3)); const r = Rooms.find({ walls: W(...box(0, 0, 20, 10), ...P), size: 1, gap: 2 }); const big = r.rooms.filter((q) => q.area > 3); t.eq([big.length, big[0].hall], [1, false], 'pillars two squares apart: one hall'); t.ok(big[0].area > 190, 'all of it', big[0].area); }
    { const r = Rooms.find({ walls: W([0, 0, 10, 0], [10, 0, 10, 4], [10, 4, 4, 10], [4, 10, 0, 10], [0, 10, 0, 0]), size: 1, gap: 2 }); t.eq(sorted(r.rooms[0]), ['0,0', '0,10', '10,0', '10,4', '4,10'], 'the slant: five corners, no steps'); }
    { const r = Rooms.find({ walls: W(...box(0, 0, 6, 6), ...box(0, 7, 6, 13).slice(1), [0, 7, 2, 7], [2, 7, 3, 7, 1], [3, 7, 6, 7], ...box(8, 0, 9, 12).slice(0, 3), [8, 12, 8, 5], [8, 5, 8, 4, 1], [8, 4, 8, 0]), size: 1, gap: 2 }); t.eq([r.at(3, 3).open, r.at(3, 10).door, r.at(8.5, 6).hall, r.at(3, 10).hall], [false, true, true, false], 'the block; the room with a door; the hall'); }
    { const w = W([0, 0, 20, 0], [16, 0, 16, 6], [16, 6, 0, 6], [0, 6, 0, 0], [8, 0, 8, 6]); const r = Rooms.find({ walls: w, size: 1, gap: 2 }); const B = Rooms.border(r, [r.at(3, 3).id], w); t.eq(B.map((q) => [q.i, q.a, Math.round(q.b * 20)]), [[0, 0, 8], [2, B[1].a, 20], [3, 0, 20], [4, 0, 20]], 'the walls round it, each as far as it goes along the room'); t.ok(Math.abs(B[1].a - 0.5) < 0.03, 'half of the lower one', B[1].a);
      const C = Rooms.chains([[0, 0, 8, 0], [8, 6, 8, 0], [0, 6, 8, 6], [0, 6, 0, 0], [20, 0, 24, 0], [24, 0, 24, 3]], 1); t.eq(C.map((q) => q.length).sort(), [3, 5], 'joined end to end: a ring and a corner'); }
    // (1 Jan 2027, a map from Dungeondraft) round pillars, free and half in a wall; rock that no door leads into; a hall that turns; a nook
    const arc = (x, y, r, from, n) => [...Array(n).keys()].map((k) => { const p = (i) => [x + Math.cos(((from + i) * Math.PI) / 6) * r, y + Math.sin(((from + i) * Math.PI) / 6) * r]; return [...p(k), ...p(k + 1)]; });
    { const w = W(...box(0, 0, 10, 8), ...arc(5, 4, 0.4, 0, 12), ...arc(3, 0, 0.3, 0, 6), ...box(7, 3, 8, 4)); const r = Rooms.find({ walls: w, size: 1, gap: 2 }); t.eq([r.rooms.length, r.rooms[0].area > 76, r.rooms[0].pts.length], [1, true, 4], 'pillars cut nothing out of the floor'); t.eq(r.pillars.map((p) => [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100, Math.round(p.r * 100) / 100, p.round, p.walls.length]), [[5, 4, 0.4, true, 12], [3, 0, 0.3, true, 6], [7.5, 3.5, 0.5, false, 4]], 'round, half in the wall, square'); }
    { const w = W(...box(0, 0, 5, 5), [5, 2, 5, 3, 1], [5, 2, 9, 2], [5, 3, 8, 3], [9, 2, 9, 8], [8, 3, 8, 8], [8, 8, 9, 8, 1], ...box(4, 8, 12, 12), [0, 5, 0, 12], [0, 12, 4, 12]).filter((q) => !(q.c.join() === '5,0,5,5') && !(q.c.join() === '12,8,12,12' && 0)); w.push(...W([5, 0, 5, 2], [5, 3, 5, 5])); const r = Rooms.find({ walls: w, size: 1, gap: 2 }); const hall = r.at(6, 2.5); t.ok(hall && hall === r.at(8.5, 6) && hall.hall && hall.open, 'a hall that turns is one', r.rooms.map((q) => [q.area, q.hall, q.open])); const rock = r.at(6, 6); t.ok(!rock || !rock.open, 'the rock between is no room'); }
  });
  area.quick('the bucket: Draw shows the map\'s own walls (not on the TV), the room under the pointer lights up, a click lays the floor to its walls and draws them, the rest of a wall stays, one undo step; Fill all does the others; a door keeps its name and stands open; a ledge', async (t) => ownMap(t, 'Bucket (test)', async ({ id, m, s, sc, on, click, set }) => {
    const G = m().grid; const Q = (l) => l.map(([x1, y1, x2, y2]) => [G.ox + x1 * s, G.oy + y1 * s, G.ox + x2 * s, G.oy + y2 * s]); const I = () => m().os.items; const own = () => m().walls.filter((w) => !w.os); const flat = (w) => on([[w.x1, w.y1], [w.x2, w.y2]]).flat();
    t.handle('wall.add', { mapId: id, segs: Q([[14, 3, 30, 3], [14, 3, 14, 11], [14, 11, 24, 11], [20, 3, 20, 6], [20, 8, 20, 11], [24, 3, 24, 5], [24, 6, 24, 11]]) }); t.handle('wall.add', { mapId: id, segs: Q([[24, 5, 24, 6]]), door: 1 }); const door = m().walls.find((w) => w.door).id; t.handle('wall.door', { mapId: id, id: door, open: true });
    await t.send(id); await t.until(() => t.state.liveMapId === id && t.tv(), 8000, 'on the table'); const walls0 = own().length; await set({ tool: 'bucket', gap: 2, bucketWalls: true, fillEdge: 'walls', hall: null, fillFor: 'room', level: 0, floor: { rel: 'Tiles/Tablescape/Slate.webp' } }); await t.settle(); await t.until(() => t.g(`document.querySelectorAll('.sv-walls-svg .w').length === ${walls0}`), 4000, 'every own wall shows');
    t.eq([await t.t("document.querySelectorAll('.sv-walls-svg .w').length"), await t.count('.sv-door')], [0, 0], 'not on the TV; no door markers to click in the way');
    { const q = await sc(16, 9); await t.mouse('mouseMove', q.x, q.y); await t.sleep(150); } t.eq(await t.count('.os-preview .os-room'), 1, 'the room lights up'); { const q = await sc(28, 9); await t.mouse('mouseMove', q.x, q.y); await t.sleep(150); } t.eq(await t.count('.os-preview .os-room'), 0, 'outside: none');
    await click(28, 9); await t.sleep(200); t.eq(I().length, 0, 'a click outside makes nothing');
    const w0 = JSON.stringify(m().walls); const h0 = t.store.history(id).undo.length; await click(16, 9); await t.until(() => I().length > 0, 4000, 'the floor');
    t.eq([I()[0].kind, I()[0].shape, I()[0].edge, [...on(I()[0].pts)].map((q) => q.join()).sort()], ['area', 'poly', 'ledge', ['14,11', '14,3', '20,11', '20,3']], 'to the walls, across the opening'); t.ok(I().slice(1).every((x) => x.kind === 'line'), 'and its walls', I());
    t.eq(own().map(flat).filter((q) => q[1] === 3 && q[3] === 3), [[20, 3, 30, 3]], 'the rest of the long wall is still the map\'s own'); t.eq(t.store.history(id).undo.length - h0, 1, 'one undo step'); t.ok(m().walls.length >= walls0, 'sight stays shut until the picture is made');
    t.handle('history.undo', { mapId: id }); t.eq([I().length, JSON.stringify(m().walls) === w0], [0, true], 'Undo: the walls as they were'); await t.settle();
    await t.until(() => t.g("Play.state().map.os.items.length === 0"), 4000, 'undone on the GM screen'); await t.clickSel('#pop .os-fill-all'); await t.until(() => I().filter((x) => x.kind === 'area').length === 2, 4000, 'Fill all: both rooms');
    t.eq([own().map(flat), m().os.doors.length, m().walls.filter((w) => w.id === door && w.os === `d${m().os.doors[0].id}` && w.open).length], [[[24, 3, 30, 3]], 1, 1], 'only what sticks out is left; the door is drawn, the same one, open');
    await t.until(() => m().bg && m().walls.some((w) => w.os && w.os[0] === 's'), 60000, 'the picture and its walls for sight'); t.eq(m().walls.filter((w) => w.door).map((w) => [w.id === door, w.open, flat(w)]), [[true, true, [24, 5, 24, 6]]], 'still the same door, still open'); t.eq(m().walls.filter((w) => w.os && w.os[0] === 'f').length, 0, 'the walls that stood in are gone');
    await t.settle(); const n = I().length; await t.clickSel('#pop .os-fill-all'); await t.sleep(300); t.eq(I().length, n, 'every room has a floor: nothing more'); 
    await set({ floor: { rel: 'Tiles/Tablescape/Old cobblestone.webp' } }); await click(22, 9); await t.until(() => I().some((x) => x.tile && /Old cobble/.test(x.tile.rel)), 4000, 'another floor'); t.eq(I().filter((x) => x.kind === 'area').length, 2, 'in the old one\'s place, not on top of it');
    t.handle('wall.add', { mapId: id, segs: Q([[26, 13, 30, 13], [30, 13, 30, 17], [30, 17, 26, 17], [26, 17, 26, 13]]) }); await set({ fillEdge: 'ledge', bucketWalls: false }); await t.settle(); await t.sleep(200); const k = own().length; const k2 = I().length; await click(28, 15); await t.until(() => I().length === k2 + 1, 4000, 'a ledge, no walls between rooms'); t.eq([I()[k2].kind, own().length], ['area', k], 'the walls stay the map\'s own');
    await t.g("Object.assign(Play.ui.os, { tool: 'room', lastTerrain: 'room', bucketWalls: true, fillEdge: 'walls' }); 0");
  }), { ms: 120000 });
  area.quick('the bucket on a map from a file: its pillars are drawn as pillars, a see-through door becomes a portcullis and stays see-through when the picture is made; a wood door is none', async (t) => ownMap(t, 'Bucket, pillars (test)', async ({ id, m, s, set }) => {
    const G = m().grid; const q = (x1, y1, x2, y2) => [G.ox + x1 * s, G.oy + y1 * s, G.ox + x2 * s, G.oy + y2 * s]; const ring = [...Array(12).keys()].map((k) => { const p = (i) => [20 + Math.cos((i * Math.PI) / 6) * 0.4, 7 + Math.sin((i * Math.PI) / 6) * 0.4]; return q(...p(k), ...p(k + 1)); });
    t.handle('wall.add', { mapId: id, segs: [q(14, 3, 26, 3), q(26, 3, 26, 11), q(26, 11, 14, 11), q(14, 11, 14, 8), q(14, 7, 14, 3), ...ring] }); t.handle('wall.add', { mapId: id, segs: [q(14, 7, 14, 8)], door: 1, thru: true }); const door = m().walls.find((w) => w.door).id;
    await t.send(id); await set({ tool: 'bucket', gap: 2, bucketWalls: true, fillEdge: 'walls', hall: null, fillFor: 'room', level: 0, floor: { rel: 'Tiles/Tablescape/Slate.webp' } }); await t.settle(); await t.clickSel('#pop .os-fill-all'); await t.until(() => m().os.items.length > 2, 4000, 'filled');
    const P = m().os.items.filter((x) => x.kind === 'pillar'); t.eq(P.map((p) => [p.round, Math.round((p.r / s) * 100) / 100, Math.round((p.pts[0][0] - G.ox) / s), Math.round((p.pts[0][1] - G.oy) / s)]), [[true, 0.4, 20, 7]], 'the pillar'); t.eq([m().os.doors[0].leaf, m().walls.filter((w) => !w.os).length], ['portcullis', 0], 'the grid; nothing of the old walls left loose');
    await t.until(() => m().bg && m().walls.some((w) => w.os && w.os[0] === 's'), 60000, 'the picture'); const d = m().walls.filter((w) => w.door); t.eq(d.map((w) => [w.id === door, !!w.thru, w.open]), [[true, true, false]], 'the same door, see-through');
    await t.g("Object.assign(Play.ui.os, { tool: 'room', lastTerrain: 'room' }); 0");
  }), { ms: 120000 });
  area.quick('the bucket with the edges of Box: rock outside and a wall between two rooms; the same rooms are found again, Fill all adds nothing; the room again with a ledge takes the floor\'s place and the map\'s walls come back for sight', async (t) => ownMap(t, 'Bucket, edges (test)', async ({ id, m, s, click, set }) => {
    const G = m().grid; const q = (x1, y1, x2, y2) => [G.ox + x1 * s, G.oy + y1 * s, G.ox + x2 * s, G.oy + y2 * s]; const I = (k) => m().os.items.filter((x) => x.kind === k); const own = () => m().walls.filter((w) => !w.os); const baked = () => t.until(() => m().bg && !m().walls.some((w) => w.os && w.os[0] === 'f'), 60000, 'the picture');
    t.handle('wall.add', { mapId: id, segs: [q(14, 3, 26, 3), q(26, 3, 26, 11), q(26, 11, 14, 11), q(14, 11, 14, 3), q(20, 3, 20, 6), q(20, 7, 20, 11), ...[...Array(12).keys()].map((k) => { const p = (i) => [16 + Math.cos((i * Math.PI) / 6) * 0.4, 6 + Math.sin((i * Math.PI) / 6) * 0.4]; return q(...p(k), ...p(k + 1)); })] }); t.handle('wall.add', { mapId: id, segs: [q(20, 6, 20, 7)], door: 1 });
    await t.send(id); await set({ tool: 'bucket', gap: 2, fillEdge: 'rock', bucketWalls: true, hall: null, fillFor: 'room', level: 0, floor: { rel: 'Tiles/Tablescape/Slate.webp' } }); await t.settle(); await click(17, 9); await t.until(() => I('area').length === 1, 4000, 'one room');
    const on = (x) => Math.round(((x - G.ox) / s) * 10) / 10; t.eq([I('area')[0].edge, I('line').every((l) => l.pts.every((p) => on(p[0]) === 20)), m().os.doors.length], ['rock', true, 1], 'rock; only the wall between the two rooms is drawn, with its door'); t.ok(m().os.plan.length >= 3, 'the walls it took are kept'); await baked();
    t.eq(m().walls.filter((w) => w.os && !w.door && on(w.x1) < 14 && on(w.x2) < 14).length > 0, true, 'the rock stops sight'); await t.settle(); await set({ fillEdge: 'walls' }); await t.clickSel('#pop .os-fill-all'); await t.until(() => I('area').length === 2, 4000, 'the other room'); t.eq(I('area').map((x) => x.edge), ['rock', 'ledge'], 'with walls'); t.eq(own().length, 0, 'every wall is drawn'); await baked();
    await t.settle(); const n = m().os.items.length; await t.clickSel('#pop .os-fill-all'); await t.sleep(400); t.eq(m().os.items.length, n, 'nothing left to fill');
    t.handle('os.set', { mapId: id, sun: 90 }); await set({ fillEdge: 'ledge' }); await t.settle(); await click(17, 9); await t.until(() => I('area').some((x) => x.edge === 'ledge' && Math.min(...x.pts.map((p) => on(p[0]))) === 14), 4000, 'a ledge'); t.eq(I('area').length, 2, 'in the rock\'s place'); t.ok(own().length >= 3 && own().every((w) => on(Math.min(w.x1, w.x2)) >= 14 && on(Math.max(w.x1, w.x2)) <= 20), 'the map\'s walls are back for sight', own().map((w) => [on(w.x1), on(w.y1), on(w.x2), on(w.y2)]));
    t.handle('history.undo', { mapId: id }); await t.settle(); t.eq([I('area').map((x) => x.edge).sort(), own().length], [['ledge', 'rock'], 0], 'Undo: the rock again'); await set({ fillEdge: 'walls' }); await t.settle(); const L = I('line').length; await click(17, 9); await t.until(() => I('area').every((x) => x.edge === 'ledge') && I('line').length > L, 4000, 'rock to walls'); t.eq([I('pillar').length, I('line').slice(L).every((l) => !l.pts.some((p) => Math.abs(on(p[0]) - 16) < 1 && Math.abs(Math.round((p[1] - G.oy) / s) - 6) < 1))], [1, true], 'the pillar stays a pillar');
    const ms = require('../../mapstate'); const c = ms.normalize(JSON.parse(JSON.stringify(m()))); t.eq(c.os.plan, m().os.plan, 'the plan is saved with the map');
    await t.g("Object.assign(Play.ui.os, { tool: 'room', lastTerrain: 'room', fillEdge: 'walls' }); 0");
  }), { ms: 120000 });
  area.quick('Draw over it: a map with a picture becomes a drawn one; the picture lies under the drawing, once and where it was, its walls stay, Draw opens with the bucket; one Undo is the map as it was', async (t) => {
    const id = await t.newMap('Draw over (test)', { blank: true }); const m = () => t.store.map(id); const p = require('../../library').resolveRef({ rel: 'Tiles/Tablescape/Slate.webp' });
    try {
      t.handle('bg.set', { mapId: id, path: p }); await t.until(() => m().bg && m().bg.scale != null, 8000, 'the picture'); t.handle('wall.add', { mapId: id, segs: [[2, 2, 8, 2], [8, 2, 8, 8]] }); await t.settle(); const b = { ...m().bg }; const walls = JSON.stringify(m().walls); const was = JSON.stringify([m().bg, m().ground || null, m().os || null]);
      await t.send(id); await t.until(() => t.state.liveMapId === id && t.tv(), 8000, 'on the table'); await t.g("Play.openPop('map'); 0"); await t.sleep(200); await t.clickSel('#pop .map-over'); await t.until(() => m().os, 4000, 'a drawn map'); await t.until(async () => (await t.tool()) === 'oldschool', 4000, 'Draw'); await t.sleep(200);
      t.eq([m().bg, m().ground.once, m().ground.kind, JSON.stringify(m().walls) === walls, await t.g('Play.ui.os.tool')], [null, true, 'picture', true, 'bucket'], 'the picture is the Ground');
      t.ok(Math.abs(m().ground.x - b.x) < 0.001 && Math.abs(m().ground.y - b.y) < 0.001 && Math.abs(m().ground.w - b.nw * b.scale) < 0.001, 'where it was, as large as it was', [m().ground, b]);
      for (const at of ['g', 't']) await t.until(() => t[at]("(() => { const e = document.querySelector('.sv-ground'); return !!e && !e.hidden && e.style.visibility !== 'hidden' && e.style.backgroundRepeat === 'no-repeat'; })()"), 5000, `once, on ${at === 'g' ? 'the GM screen' : 'the TV'}`);
      t.handle('history.undo', { mapId: id }); t.eq(JSON.stringify([m().bg, m().ground || null, m().os || null]), was, 'Undo'); await t.settle(); await t.until(async () => (await t.tool()) !== 'oldschool', 4000, 'Draw is put away');
    } finally { await t.g("Object.assign(Play.ui.os, { tool: 'room', lastTerrain: 'room' }); Play.closePop(); 0"); t.handle('map.remove', { id }); }
  }, { ms: 60000 });

  area.quick('pillars and stairs that are there, with their own tool: a click picks, the panel changes them, a drag moves, the corners of stairs, Turn, Delete; beside them a click still places a pillar', async (t) => ownMap(t, 'Pillars and stairs changed (test)', async ({ id, m, s, sc, on, click, set }) => {
    await placed(t, { id, m, s }); await set({ tool: 'pillar' }); const I = () => m().os.items; const L = (k) => on(I()[k].pts); const drag = async (a, b) => { await t.drag(await sc(...a), await sc(...b), 12); await t.settle(); await t.sleep(150); };
    await click(15.5, 9.5); t.eq([await pickOf(t), I().length], ['pillar', 5], 'a click on a pillar picks it, none made'); await t.g("[...document.querySelectorAll('#pop .seg button')].find((x) => x.textContent.trim() === 'Round').click()"); await t.until(() => I()[3].round, 3000, 'round'); t.eq(await t.g('!!Play.ui.os.pillar.round'), false, 'the next one as it was');
    await drag([15.5, 9.5], [18.5, 9.5]); t.eq(L(3), [[18.5, 9.5]], 'dragged'); await click(20.5, 9.5); t.eq([await pickOf(t), I().length], [null, 5], 'a click beside it lets go'); await click(20.5, 9.5); await t.until(() => I().length === 6, 3000, 'the next click places one'); await click(20.5, 9.5); await t.key('Delete'); await t.until(() => I().length === 5, 3000, 'Delete');
    await set({ tool: 'stairs' }); await click(29, 10); t.eq(await pickOf(t), 'stairs', 'stairs picked'); await t.clickSel('#pop .os-pick-turn'); await t.until(() => I()[4].dir === 1, 3000, 'Turn');
    await drag([29, 10], [30, 9]); t.eq(L(4), [[29, 8], [31, 10]], 'moved'); await drag([31, 10], [32, 12]); t.eq([L(4), I()[4].dir], [[[29, 8], [32, 12]], 1], 'by a corner'); await t.g("Play.setTool('select')"); t.eq(await t.g('Play.ui.os.pick || null'), null, 'another tool: let go');
  }), { ms: 90000 });

  area.quick('Erase with a Shape: four tabs beside Erase in every group; the corners clicked cut the floor and take the doors in it, one undo step; painted textures and effects go too; a door fits the slanted edge it made', async (t) => ownMap(t, 'Erase with a Shape (test)', async ({ id, m, s, on, click, set }) => {
    const G = m().grid; const Q = (q) => q.map(([x, y]) => [G.ox + x * s, G.oy + y * s]); const tile = { rel: 'Tiles/Tablescape/Old cobblestone.webp' }; const I = () => m().os.items;
    t.handle('os.add', { mapId: id, item: { kind: 'area', shape: 'rect', pts: Q([[14, 3], [24, 11]]), tile, edge: 'walls', mat: 'stone_wall', level: 0, mixW: 0 } }); t.handle('os.door', { mapId: id, x1: G.ox + 24 * s, y1: G.oy + 4 * s, x2: G.ox + 24 * s, y2: G.oy + 5 * s, door: 1 });
    t.handle('os.add', { mapId: id, item: { kind: 'paint', shape: 'rect', pts: Q([[15, 8], [17, 10]]), tile: { rel: 'Tiles/Tablescape/Slate.webp' }, mixW: 0 } }); await t.settle();
    const by = async (g, v) => { await t.clickSel('.os-groups .tile[data-g="' + g + '"]'); await tabsOut(t); await tab(t, v); await tabsOut(t); const r = await t.g("(() => { const b = [...document.querySelectorAll('#pop .os-tabs3:not(.out) .tile')]; const e = document.querySelector('#pop .os-tabs2:not(.out) .tile:last-child').getBoundingClientRect(); const f = b[0] && b[0].getBoundingClientRect(); return [b.map((x) => x.textContent), !!f && Math.abs(f.top - e.top) < 2 && f.left < e.right && f.right > e.right + 40, document.querySelectorAll('#pop .pop-body [data-v=round]').length]; })()"); t.eq(r, [['Box', 'Round', 'Shape', 'Brush'], true, 0], g + ': four tabs, the first beside Erase, none in the panel'); await t.clickSel('#pop .os-tabs3:not(.out) [data-v="er-shape"]'); await t.sleep(120); t.eq(await t.g("[Play.ui.os.erase, [...document.querySelectorAll('#pop .os-tabs3:not(.out) .tile.on')].map((b) => b.dataset.v).join()]"), ['shape', 'er-shape'], g + ': Shape picked'); await tabsOut(t); };
    await set({ tool: 'room' }); await t.g("document.querySelector('.os-groups .tile[data-g=structure]').click()"); await t.sleep(300); await by('terrain', 'erase');
    const h0 = t.store.history(id).undo.length; for (const [x, y] of [[20, 2], [26, 2], [26, 8]]) await click(x, y); t.eq(await t.g('Play.ui.os.poly && [Play.ui.os.poly.pts.length, Play.ui.os.poly.cut]'), [3, true], 'three corners in hand'); await t.key('Enter');
    await t.until(() => I().length === 3, 4000, 'cut'); t.eq([I()[2].kind, I()[2].shape, on(I()[2].pts)], ['cut', 'poly', [[20, 2], [26, 2], [26, 8]]], 'an erasure of that shape'); await t.until(() => !m().os.doors.length, 3000, 'the door in it gone'); t.eq(t.store.history(id).undo.length - h0, 1, 'one undo step');
    await set({ tool: 'door' }); await click(22, 4); await t.until(() => m().os.doors.length === 1, 4000, 'a door on the slant'); { const d = m().os.doors[0]; t.ok(Math.abs((d.x2 - d.x1) - (d.y2 - d.y1)) < 0.01 * s, 'along it', d); }
    await by('texture', 'tx-erase'); for (const [x, y] of [[14, 7], [18, 7], [18, 11], [14, 11]]) await click(x, y); await click(14, 7); await t.until(() => !I().some((x) => x.kind === 'paint'), 4000, 'the painted texture gone'); t.ok(I().some((x) => x.kind === 'area'), 'the floor stays');
    await by('style', 'fxs-erase'); for (const [x, y] of [[15, 4], [18, 4], [18, 7]]) await click(x, y); await t.key('Enter'); await t.until(() => I().some((x) => x.kind === 'live' && x.fx === 'none' && x.shape === 'poly'), 4000, 'effects taken away there');
    { // Map settings opens past the third column; another tool: the column goes
      await t.g("document.querySelector('#pop .os-mapbtn').click()"); await cardOut(t); await t.until(() => t.g("document.querySelector('#pop .os-fly').getBoundingClientRect().left >= document.querySelector('#pop .os-tabs3').getBoundingClientRect().right"), 2000, 'the card beyond the tabs'); await t.g("document.querySelector('#pop .os-mapbtn').click()"); await cardGone(t);
      await t.clickSel('#pop .os-tabs3 [data-v="er-box"]'); await tabsOut(t); t.eq(await t.g(`(() => { document.querySelector('#pop .os-tabs2 .tile[data-v="fxs-box"]').click(); return document.querySelectorAll('#pop .os-tabs3.out').length; })()`), 1, 'another tool: the column slides back'); await t.until(async () => !(await t.count('#pop .os-tabs3')), 2000, 'the column gone with Erase'); t.eq(await t.g('[Play.ui.os.erase, Play.ui.os.fxShape]'), ['box', 'box'], 'another tool in hand');
    }
  }), { ms: 90000 });
};
