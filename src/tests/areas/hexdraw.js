// Draw on a map of hexes (4.1): the floors of hexes, snapping to the hexes' rows, doors one hex wide, and the floors
// that change with the grid. It draws with WebGL, as the area oldschool (scripts/run-tests.js, GL_AREAS).
'use strict';
const fs = require('fs');
const Geom = require('../../renderer/geom');
const SQ3 = Math.sqrt(3);

module.exports = (area) => {
  area.title('Draw on hexes');
  const T = (n) => `Tiles/Tablescape/${n}.webp`;
  let id = null; let s = 1; let R = 1; let flat = false;
  const M = (t) => t.store.map(id);
  // a: hexes along a row, b: rows; counted from a hex clear of the panel on the left and the notes at the top
  const off = () => (flat ? [4, 10] : [10, 4]);
  const P = (a, b) => { const [oa, ob] = off(); return flat ? [(b + ob) * R, (a + oa) * s] : [(a + oa) * s, (b + ob) * R]; };
  const r2 = (v) => (Array.isArray(v) ? v.map(r2) : Math.round(v * 100) / 100);
  const near = (t, got, want, what) => t.ok(JSON.stringify(r2(got)) === JSON.stringify(r2(want)), what, { got: r2(got), want: r2(want) });
  const baked = (t) => t.until(async () => {
    const m = M(t); const want = await t.g(`Play.OS.hashOf(${JSON.stringify({ os: m.os, grid: m.grid })})`);
    return m.bg && m.bg.os === want && fs.existsSync(m.bg.path) && m;
  }, 60000, 'the picture of the drawing');
  const fresh = async (t, type) => {
    flat = type === 'hex-flat';
    id = await t.newMap(`Draw ${type}`, { blank: true });
    t.handle('os.start', { mapId: id }); t.handle('grid.update', { mapId: id, type, show: false }); await t.settle();
    s = M(t).grid.size; R = (s * SQ3) / 2;
    t.handle('grid.update', { mapId: id, ox: 0, oy: 0 }); await t.settle();
    await t.g(`(() => { const O = Play.ui.os; O.snap = 'sq'; O.gTab = false; O.fx = null; O.tex = false; O.tool = 'room'; O.edge = 'walls'; Play.setTool('oldschool'); Play.closePop(); Play.openPop('oldschool'); })()`);
    await t.until(() => t.g(`Play.state().map.id === ${JSON.stringify(id)} && Play.state().map.grid.type === ${JSON.stringify(type)}`), 5000, 'the map with its grid');
    await t.sleep(400);
  };
  const pick = (t, tool) => t.g(`(() => { Play.ui.os.tool = ${JSON.stringify(tool)}; })()`);
  const at = (t, a, b) => { const [x, y] = P(a, b); return t.scr(x, y); };
  const click = async (t, a, b) => { const p = await at(t, a, b); await t.click(p.x, p.y); };
  const area0 = (it) => { const [[x0, y0], [x1, y1]] = it.pts; return [[Math.min(x0, x1), Math.min(y0, y1)], [Math.max(x0, x1), Math.max(y0, y1)]]; };
  const box = (a0, b0, a1, b1) => { const p = P(a0, b0); const q = P(a1, b1); return [p, q]; };

  area.before(async (K) => {
    await K.openDemo();
    await K.until(() => K.g('!!document.createElement("canvas").getContext("webgl2")'), 8000, 'WebGL on your screen');
    await K.g('Oldschool.noSharp = true; Oldschool.noPill = true');
  });

  // 26 Dec 2026 (Glinn's findings): the button beside Hexes / Half / Free, White snow, the floor tiles over the TV's preview
  for (const type of ['hex-pointy', 'hex-flat']) area.quick(`Whole hexes, ${type === 'hex-flat' ? 'columns' : 'rows'}: the button gives a sharp edge whole hexes, walls stay straight, two floors meet along the hexes; a soft edge and squares take no notice`, async (t) => {
    await fresh(t, type);
    await t.g(`(() => { const O = Play.ui.os; O.whole = false; O.mixW = 1.5; O.edge = 'ledge'; Play.openPop('oldschool'); })()`); await t.sleep(250);
    const b = () => t.g(`(() => { const x = document.querySelector('#pop .os-whole'); return x && [x.classList.contains('on'), x.getAttribute('aria-disabled')]; })()`);
    { const w = await t.rect('#pop .os-whole'); const g = await t.rect('#pop .os-snaprow .seg'); t.ok(w.x >= g.x + g.w && Math.abs(w.cy - g.cy) < 2, 'it stands right of Hexes / Half / Free', [w, g]); }
    t.eq(await b(), [false, 'true'], 'with a soft edge it is greyed'); await t.clickSel('#pop .os-whole'); t.eq(await t.g('!!Play.ui.os.whole'), false, 'and does nothing');
    await t.g(`(() => { Play.ui.os.mixW = 0; Play.refreshPop ? Play.refreshPop() : Play.openPop('oldschool'); })()`); await t.sleep(200);
    await t.clickSel('#pop .os-whole'); await t.sleep(150); t.eq(await b(), [true, 'false'], 'sharp: a click switches it on');
    await t.drag(await at(t, 2.1, 2.4), await at(t, 6.1, 6.6), 10); await t.until(() => M(t).os.items.length === 1, 5000, 'a floor drawn');
    const it = M(t).os.items[0]; t.eq(it.whole, true, 'it is marked'); near(t, area0(it), box(2, 2.5, 6, 6.5), 'and keeps the box');
    const shape = (x, grid) => t.g(`(() => { const o = Oldschool.wholeShape(${JSON.stringify(x)}, { os: { items: [], doors: [] }, grid: ${JSON.stringify(grid || M(t).grid)} }); let a = 0; let i = 0; for (const n of o.rings || []) { for (let j = 0; j < n; j++) { const p = o.pts[i + j]; const q = o.pts[i + (j + 1) % n]; a += (p[0] * q[1] - q[0] * p[1]) / 2; } i += n; } return [o.rings ? o.rings.length : 0, a]; })()`);
    const hex = s * R; // (a hex's area)
    { const [n, a] = await shape(it); t.eq([n, Math.round((a / hex) * 100) / 100], [1, 18], 'one outline round 18 whole hexes: 5, 4, 5, 4 of them'); }
    t.eq((await shape({ ...it, edge: 'walls' }))[0], 0, 'with walls its shape stays'); t.eq((await shape({ ...it, mixW: 1 }))[0], 0, 'a soft edge too'); t.eq((await shape(it, { ...M(t).grid, type: 'square' }))[0], 0, 'and on squares');
    { // a ring round nothing: the hole stays a hole
      const [n, a] = await shape({ ...it, shape: 'poly', pts: [P(0, 0.5), P(9, 0.5), P(9, 9.5), P(5, 9.5), P(5, 6.5), P(6, 6.5), P(6, 3.5), P(3, 3.5), P(3, 6.5), P(4.99, 6.5), P(4.99, 9.5), P(0, 9.5)] }); t.eq(n, 2, 'two outlines'); t.ok(Number.isInteger(Math.round((a / hex) * 1000) / 1000), 'of whole hexes', a / hex); }
    // the picture: of two rooms with walls, one under the other, each hex has the tile its middle lies in
    t.handle('os.remove', { mapId: id, ids: [it.id] });
    const room = (b0, b1, n, whole) => ({ kind: 'area', shape: 'rect', pts: box(1, b0, 9, b1), tile: { rel: T(n) }, edge: 'walls', mat: 'stone_wall', level: 0, mixW: 0, ...(whole ? { whole } : {}) });
    t.handle('os.add', { mapId: id, items: [room(1.5, 5.5, 'Tall grass'), room(5.5, 9.5, 'Frozen lake', true)] }); await t.settle(); const m = await baked(t);
    const blue = async (a, bb) => { const [x, y] = P(a, bb); return t.g(`(async () => { const m = Play.state().map; const im = new Image(); im.src = m.bg.url || UI.pathToUrl(m.bg.path); await im.decode(); const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const k = 1 / m.bg.scale; const d = g.getImageData(Math.round((${x} - m.bg.x) * k) - 2, Math.round((${y} - m.bg.y) * k) - 2, 5, 5).data; let r = 0; let b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i + 1]; b += d[i + 2]; } return b > r * 0.85; })()`); };
    t.ok(m.bg.scale > 0 && Number.isFinite(m.bg.x), 'where the picture lies', m.bg);
    // (row 5 has its middles at whole numbers and a half, row 6 at whole numbers: between them the edge goes up and down)
    const up = []; for (const a of [3, 4, 5, 6]) up.push(await blue(a, 5.42)); const down = []; for (const a of [3.5, 4.5, 5.5, 6.5]) down.push(await blue(a, 5.58));
    t.eq([up, down], [[true, true, true, true], [false, false, false, false]], 'the lower floor\'s hexes reach up over the line, the upper one\'s down');
    // squares and back, and a quarter turn: the mark stays
    t.handle('grid.update', { mapId: id, type: 'square' }); t.eq(M(t).os.items[1].whole, true, 'on squares it is kept'); t.handle('grid.update', { mapId: id, type });
    await t.g(`(() => { Object.assign(Play.ui.os, { whole: false, mixW: 1.5, edge: 'walls' }); })()`);
  }, { ms: 90000 });

  area.quick('Hex floors of 7 by 8 and of 5 by 6 hexes: each is laid so high that its rows are the grid\'s', async (t) => {
    const r = await t.g(`Oldschool.FLOORS.filter((x) => x.hex).map((x) => { const i = Oldschool.tileInfo({ rel: Oldschool.relOf(x) }); const p = Oldschool.svgPattern(i, { grid: { type: 'hex-pointy', size: 1, ox: 0, oy: 0 }, os: { items: [], doors: [] } }, 1); return [x.id, p.width, p.height / Math.sqrt(0.75)]; })`);
    t.eq(r.filter(([, w, h]) => !((w === 7 && Math.abs(h - 8) < 1e-6) || (w === 5 && Math.abs(h - 6) < 1e-6))), [], 'none is stretched');
    t.eq(r.filter(([, w]) => w === 5).map(([i]) => i).sort(), ['hex_grassy_flagstones', 'hex_overgrown_flagstones'], 'the two of 5 by 6');
  });

  area.quick('White snow is the floor that was called White stone: a map with the old name shows it, on squares and hexes', async (t) => {
    const old = await t.g(`(() => { const a = Oldschool.tileInfo({ rel: 'Tiles/Tablescape/White stone.webp' }); const b = Oldschool.twinOf({ rel: 'Tiles/Tablescape/White stone.webp' }, true); return [a && a.label, b && Oldschool.tileInfo(b).label, Oldschool.FLOORS.filter((x) => /White stone/.test(x.label)).length]; })()`);
    t.eq(old, ['White snow', 'White snow hexes', 0], 'its new names'); t.eq(t.lib ? t.lib('tiles').filter((x) => x.builtin && /^White snow/.test(x.name)).length : 2, 2, 'in the library too');
  });

  area.quick('Floor tiles may lie on the TV\'s preview, other panels still move aside', async (t) => {
    await fresh(t, 'hex-pointy'); await t.clickSel('#pop .os-tile-list'); const sel = '.fp[data-id="ostiles"]'; await t.until(() => t.rect(sel), 4000, 'the floor tiles'); await t.sleep(300);
    const pv = await t.rect('#table-ctl'); const hd = await t.rect(`${sel} .fp-head`); const p0 = await t.rect(sel);
    t.ok(p0.x + p0.w <= pv.x, 'it opens beside it', [p0, pv]);
    await t.drag({ x: hd.x + 40, y: hd.cy }, { x: hd.x + 40 + (pv.x + pv.w - p0.x - p0.w), y: hd.cy }, 12); await t.sleep(200);
    const p1 = await t.rect(sel); t.ok(p1.x + p1.w > pv.x + 60, 'dragged on it, it stays', [p1, pv]);
    await t.g('Play.Floats.avoidPreview()'); t.eq((await t.rect(sel)).x, p1.x, 'also when the preview changes');
    const top = await t.g(`!!document.elementFromPoint(${pv.cx}, ${Math.max(pv.y, p1.y) + 60}).closest('${sel}')`); t.eq(top, true, 'and lies on top of it');
    await t.g(`Play.TB.openPanel('dice')`); await t.until(() => t.rect('.fp[data-id="dice"]'), 3000, 'Dice'); const dh = await t.rect('.fp[data-id="dice"] .fp-head');
    await t.g(`document.querySelector('.fp[data-id="dice"]').style.left = '${pv.x}px'`); await t.g('Play.Floats.avoidPreview()'); const d1 = await t.rect('.fp[data-id="dice"]'); t.ok(d1.x + d1.w <= pv.x || d1.y > pv.y + pv.h, 'Dice moves aside', [d1, pv, dh]);
    await t.g(`document.querySelectorAll('.fp[data-id="dice"] .fp-close, ${sel} .fp-close').forEach((x) => x.click())`);
  });

  for (const type of ['hex-pointy', 'hex-flat']) {
    const word = type === 'hex-flat' ? 'hex columns' : 'hex rows';
    area.quick(`${word}: a box snaps to the lines between the rows and to the hexes' edges and middles; a click makes one hex; Half also to the middles of the rows`, async (t) => {
      await fresh(t, type);
      await t.drag(await at(t, 2.1, 2.4), await at(t, 7.6, 6.7), 10);
      await t.until(() => M(t).os.items.length === 1, 5000, 'the room drawn');
      near(t, area0(M(t).os.items[0]), box(2, 2.5, 7.5, 6.5), 'rows 3 to 6, five and a half hexes long');
      await click(t, 10.2, 3.1); // (row 3 stands half a hex along: the hex round 10.5)
      await t.until(() => M(t).os.items.length === 2, 5000, 'one hex');
      near(t, area0(M(t).os.items[1]), box(10, 2.5, 11, 3.5), 'as wide as a hex, as high as a row');
      await t.g(`Play.ui.os.snap = 'half'`);
      await t.drag(await at(t, 10.1, 5.1), await at(t, 13.1, 7.9), 10);
      await t.until(() => M(t).os.items.length === 3, 5000, 'a room at the rows\' middles');
      near(t, area0(M(t).os.items[2]), box(10, 5, 13, 8), 'from the middle of a row to the middle of another');
    }, { ms: 60000 });

    area.quick(`${word}: a door takes one hex on a wall along the rows, one row on a wall across them; a click on it takes it away`, async (t) => {
      await fresh(t, type);
      t.handle('os.add', { mapId: id, item: { kind: 'area', shape: 'rect', pts: box(2, 2.5, 9, 7.5), tile: { rel: T('Slate hexes') }, edge: 'walls', mat: 'stone_wall', level: 0 } });
      await t.settle(); await pick(t, 'door');
      const seg = (d) => { const e = [[d.x1, d.y1], [d.x2, d.y2]]; return e.sort((p, q) => p[0] - q[0] || p[1] - q[1]); };
      await click(t, 5.1, 2.45);
      await t.until(() => M(t).os.doors.length === 1, 5000, 'a door');
      near(t, seg(M(t).os.doors[0]), box(4.5, 2.5, 5.5, 2.5), 'over one hex of the wall along the rows');
      await click(t, 9.05, 4.2);
      await t.until(() => M(t).os.doors.length === 2, 5000, 'a door in the wall across the rows');
      near(t, seg(M(t).os.doors[1]), box(9, 3.5, 9, 4.5), 'over one row');
      await t.drag(await at(t, 2, 4.7), await at(t, 2, 6.3), 8);
      await t.until(() => M(t).os.doors.length === 3, 5000, 'a longer one');
      near(t, seg(M(t).os.doors[2]), box(2, 4.5, 2, 6.5), 'over the two rows dragged along');
      await click(t, 5, 2.5);
      await t.until(() => M(t).os.doors.length === 2, 5000, 'clicked again: gone');
      await click(t, 14, 5); await t.sleep(300);
      t.eq(M(t).os.doors.length, 2, 'none where no wall is');
    }, { ms: 60000 });
  }

  // (26 Dec 2026, the review after the merge)
  for (const type of ['hex-pointy', 'hex-flat']) {
    area.quick(`${type === 'hex-flat' ? 'hex columns' : 'hex rows'}: doors side by side, one dragged over another, none where the wall was erased, one on the edge the Erase made; a room erased takes its doors, on every row`, async (t) => {
      await fresh(t, type); const D = () => M(t).os.doors; const n = (k, what) => t.until(() => D().length === k, 4000, what).catch(() => t.eq(D().length, k, what));
      const seg = (d) => [[d.x1, d.y1], [d.x2, d.y2]].sort((p, q) => p[0] - q[0] || p[1] - q[1]); const has = (b, what) => t.ok(D().some((d) => JSON.stringify(r2(seg(d))) === JSON.stringify(r2(b))), what, D().map((d) => r2(seg(d))));
      const room = (b) => ({ kind: 'area', shape: 'rect', pts: b, tile: { rel: T('Slate hexes') }, edge: 'walls', mat: 'stone_wall', level: 0 });
      t.handle('os.add', { mapId: id, item: room(box(2, 2.5, 10, 7.5)) }); await t.settle(); await pick(t, 'door');
      await click(t, 5, 2.5); await n(1, 'a door'); await click(t, 6, 2.5); await n(2, 'a second beside it'); has(box(4.5, 2.5, 5.5, 2.5), 'the first stays'); has(box(5.5, 2.5, 6.5, 2.5), 'the second beside it');
      await click(t, 10, 4); await n(3, 'a door across the rows'); await click(t, 10, 5); await n(4, 'and one beside it');
      await t.drag(await at(t, 5, 2.5), await at(t, 7, 2.5), 8); await n(3, 'one dragged over both takes their place'); has(box(5, 2.5, 7, 2.5), 'it alone');
      await click(t, 6.8, 2.5); await n(2, 'a click near its end takes the long one away');
      t.handle('os.remove', { mapId: id, ids: D().map((d) => d.id) }); t.handle('os.add', { mapId: id, item: { kind: 'cut', shape: 'rect', pts: box(6, 1.5, 11, 8.5) } }); await t.settle(); await t.sleep(200);
      await click(t, 10, 5); await t.sleep(250); t.eq(D().length, 0, 'none where the wall was erased'); await click(t, 8, 2.5); await t.sleep(250); t.eq(D().length, 0, 'nor beside it');
      await click(t, 6, 3); await n(1, 'one on the edge the Erase made'); has(box(6, 2.5, 6, 3.5), 'on that edge, also beside the corner');
      // erased with the very same box: no door is left, whatever the rows' numbers come to
      t.handle('os.remove', { mapId: id, ids: [...M(t).os.items, ...D()].map((x) => x.id) }); await t.settle(); await t.g(`(() => { const O = Play.ui.os; O.tool = 'erase'; O.erase = 'box'; })()`);
      for (const r of [1.5, 2.5, 3.5, 4.5]) {
        const b = box(2, r, 6, r + 2).map((p) => p.map((v) => Math.round(v * 1e4) / 1e4)); t.handle('os.add', { mapId: id, item: room(b), doors: [box(3, r, 4, r), box(3, r + 2, 4, r + 2)].map(([p, q]) => ({ x1: p[0], y1: p[1], x2: q[0], y2: q[1], door: 1 })) }); await t.settle(); t.eq(D().length, 2, 'two doors');
        await t.drag(await at(t, 2, r + 0.02), await at(t, 6, r + 2.02), 6); await t.until(() => !M(t).os.items.some((x) => x.kind === 'area'), 4000, 'the room erased'); await t.sleep(120); t.eq(D().length, 0, `its doors too (row ${r})`);
      }
    }, { ms: 60000 });
  }

  area.quick('on squares: a door over two squares goes by one click, a wall line takes its doors with it, a drag along one line is one square wide, the same floor again is no step, a shape undone leaves no outline, another tool\'s key drops the drag', async (t) => {
    await fresh(t, 'square'); const D = () => M(t).os.doors; const I = () => M(t).os.items; const sc = (x, y) => t.scr(x, y); const c = async (x, y) => { const p = await sc(x, y); await t.click(p.x, p.y); };
    const n = (f, k, what) => t.until(() => f().length === k, 4000, what).catch(() => t.eq(f().length, k, what));
    t.handle('os.add', { mapId: id, item: { kind: 'area', shape: 'rect', pts: [[12, 4], [20, 9]], tile: { rel: T('Slate') }, edge: 'walls', mat: 'stone_wall', level: 0 } }); await t.settle(); await pick(t, 'door');
    await t.drag(await sc(14.1, 4), await sc(15.9, 4), 8); await n(D, 1, 'a door over two squares'); t.eq([D()[0].x1, D()[0].x2], [14, 16], 'two squares long');
    await c(17.5, 4); await n(D, 2, 'one beside it'); await c(14.5, 4.05); await n(D, 1, 'a click on the long one takes it away'); await c(17.5, 4); await n(D, 0, 'and the other');
    // a wall line and its door
    t.handle('os.add', { mapId: id, item: { kind: 'line', pts: [[16, 4], [16, 9]], w: 0.4, h: 0.6, mat: 'stone_wall' } }); await t.settle(); await c(16, 6.5); await n(D, 1, 'a door in the wall line');
    await pick(t, 'wall'); { const p = await sc(16, 8.4); await t.click(p.x, p.y, 'left', ['alt']); } await n(D, 0, 'the line gone, its door too'); t.eq(I().length, 1, 'only the room is left');
    t.handle('history.undo', { mapId: id }); await t.settle(); t.eq([D().length, I().length], [1, 2], 'one undo step for both'); t.handle('history.redo', { mapId: id }); await t.settle();
    // a flat drag
    await pick(t, 'room'); await t.drag(await sc(12.1, 11.1), await sc(16.9, 11.3), 8); await n(I, 2, 'a drag along one line'); near(t, area0(I()[1]), [[12, 11], [17, 12]], 'five squares, one wide');
    await t.g(`Play.ui.os.snap = 'free'`); await t.drag(await sc(18, 11), await sc(18.08, 11.07), 3); await t.sleep(400); { const last = I()[I().length - 1]; const [[x0, y0], [x1, y1]] = area0(last); t.ok(I().length === 3 && Math.abs(x1 - x0 - 1) < 0.01 && Math.abs(y1 - y0 - 1) < 0.01, 'Free: a click that shook makes a square, no speck', last); } await t.g(`Play.ui.os.snap = 'sq'`);
    // the same again
    t.eq(t.handle('os.update', { mapId: id, id: I()[0].id, tile: { rel: T('Slate') } }).ok, false, 'the floor it has already: no change, no undo step');
    // a wall off the grid: beside a door is another door, in a gap too small none
    t.handle('os.add', { mapId: id, item: { kind: 'area', shape: 'rect', pts: [[19.5, 11.5], [26.5, 14.5]], tile: { rel: T('Slate') }, edge: 'walls', mat: 'stone_wall', level: 0 } }); await t.settle(); await pick(t, 'door');
    await c(22, 14.5); await n(D, 1, 'a door on a wall off the grid'); const lr = (d) => [Math.min(d.x1, d.x2), Math.max(d.x1, d.x2)]; const d1 = lr(D()[0]); await c(d1[1] + 0.12, 14.5); await n(D, 2, 'a click just past its end: a second one'); t.eq(r2(D().map((d) => lr(d)[0]).sort()), r2([d1[0], d1[1]]), 'right beside it');
    await c(d1[0] + 0.1, 14.5); await n(D, 1, 'a click on the first takes it away'); t.handle('os.remove', { mapId: id, ids: [I()[3].id, ...D().map((d) => d.id)] }); await t.settle(); await pick(t, 'room');
    // undone at once: no outline stays
    await t.drag(await sc(12, 14), await sc(15, 16), 6); await n(I, 4, 'one more room'); t.handle('history.undo', { mapId: id });
    await t.g(`Play.ui.os.tool = 'pillar'`); await t.until(() => t.g(`!document.querySelector('.os-preview rect, svg.os-draw rect') && ![...document.querySelectorAll('svg')].some((s) => [...s.querySelectorAll('rect')].some((r) => Math.abs(+r.getAttribute('x') - 12) < 0.01 && Math.abs(+r.getAttribute('y') - 14) < 0.01))`), 6000, 'no outline of the undone room');
    // another tool's key in mid-drag
    await pick(t, 'room'); const k0 = I().length; const a = await sc(12, 14); const b = await sc(15, 16);
    await t.g(`(() => { const vp = document.elementFromPoint(${a.x}, ${a.y}); const ev = (k, x, y, n) => vp.dispatchEvent(new PointerEvent(k, { bubbles: true, pointerId: 1, button: 0, buttons: n, clientX: x, clientY: y })); ev('pointerdown', ${a.x}, ${a.y}, 1); ev('pointermove', ${b.x}, ${b.y}, 1); Play.setTool('select'); ev('pointerup', ${b.x}, ${b.y}, 0); Play.setTool('oldschool'); })()`); await t.sleep(400); t.eq(I().length, k0, 'nothing drawn by a drag another tool ended');
  }, { ms: 90000 });

  area.quick('there and back gives the same floors; a quarter turn makes rows of columns; the Grid panel says what stands there; a walls file leaves the hexes; big views keep their grid', async (t) => {
    await fresh(t, 'hex-pointy'); const names = () => M(t).os.items.map((x) => x.tile.rel.split('/').pop().replace('.webp', '')); const room = (x, n) => ({ kind: 'area', shape: 'rect', pts: [[x, 2], [x + 4, 6]], tile: { rel: T(n) }, edge: 'walls', mat: 'stone_wall', level: 0 });
    const was = ['Slate hexes', 'Torn carpet hexes', 'Checkerboard', 'Meadow', 'Tall grass']; t.handle('os.add', { mapId: id, items: was.map((n, i) => room(2 + i * 5, n)) }); await t.settle();
    await t.cmd('grid.update', { type: 'square' }); t.eq(names(), ['Slate', 'Patterned carpet', 'Checkerboard', 'Meadow', 'Tall grass'], 'on squares'); await t.cmd('grid.update', { type: 'hex-pointy' }); t.eq(names(), was, 'back on hexes: the very same'); await t.settle();
    t.eq(t.handle('os.update', { mapId: id, id: M(t).os.items[0].id, tile: { rel: T('Slate hexes') } }).ok, false, 'and the floor it has already is no change');
    { const H = (w) => t.g(`Play.OS.hashOf(${JSON.stringify({ os: { ...M(t).os, items: M(t).os.items.map((x) => ({ ...x, tile: { rel: x.tile.rel, ...(w ? { was: x.tile.was } : {}) } })) }, grid: M(t).grid })})`); t.eq(await H(true), await H(false), 'nor another picture'); }
    const mid = Geom.hexCenter(M(t).grid, 4, 3); await t.cmd('bg.turn', { by: 90, pivot: { x: 10, y: 8 } }); await t.settle(); const g = M(t).grid;
    t.eq([g.type, g.angle || 0], ['hex-flat', 0], 'a quarter turn: hex columns, straight'); const q = { x: 10 - (mid.y - 8), y: 8 + (mid.x - 10) }; const on = Geom.snap(g, q.x, q.y, 1); t.ok(Math.hypot(on.x - q.x, on.y - q.y) < 0.01, 'a hex\'s middle is one still', { q, on });
    await t.until(() => t.g(`Play.state().map.grid.type === 'hex-flat'`), 4000, 'the GM screen'); await t.g(`(() => { Play.closePop(); Play.ui.gridShape = 'fit'; Play.setTool('grid'); Play.openPop('grid'); })()`); await t.sleep(400);
    const lit = () => t.g(`[...document.querySelectorAll('#pop .tile.on')].map((b) => b.textContent.trim()).filter((x) => /^(Squares|Hex rows|Hex columns)$/.test(x)).join()`); t.eq(await lit(), 'Hex columns', 'the panel');
    await t.clickText('#pop .tile', 'Hex rows'); await t.until(async () => (await lit()) === 'Hex rows' && !Geom.hexFlat(M(t).grid), 4000, 'a click on Hex rows gives rows');
    // a map with a picture turned by a quarter: 90 degrees on the grid, and it lies straight
    const pm = await t.newMap('Hexes, a picture', {}); t.handle('grid.update', { mapId: pm, type: 'hex-pointy', angle: 90, show: true }); await t.until(() => t.g(`Play.state().map.id === ${JSON.stringify(pm)} && Play.state().map.grid.angle === 90`), 4000, 'its grid'); await t.g(`(() => { Play.closePop(); Play.ui.gridShape = 'fit'; Play.setTool('grid'); Play.openPop('grid'); })()`); await t.sleep(300);
    t.eq([await lit(), await t.g(`document.querySelector('#pop .grid-offset').textContent.split(' ')[0]`)], ['Hex columns', '0°'], 'its panel: columns, no tilt');
    t.eq(await t.g(`[[1.5, 1], [0.771, 3]].map(([size]) => { let n = 0; Geom.eachCell({ type: 'hex-flat', size, ox: 0.098, oy: 0, angle: 0 }, 0, 0, 230 * size, 130 * size, () => n++); return n > 30000; })`), [true, true], 'a view of 230 × 130 has its hexes');
    const rows = await t.g(`['hex-pointy', 'hex-flat'].map((type) => { const g = { type, size: 1, ox: 0.3, oy: 0.2, angle: 12 }; const at = new Set(); Geom.eachCell(g, 0, 0, 12, 9, (c) => at.add(c.key)); let miss = 0; for (let x = 0; x <= 12; x += 0.25) for (let y = 0; y <= 9; y += 0.25) { const h = Geom.hexAt(g, x, y); if (!at.has(h.q + ',' + h.r)) miss++; } return miss; })`); t.eq(rows, [0, 0], 'every hex of a view is walked');
    const vtt = { walls: [[1, 1, 5, 1]], lights: [], w: 1000, h: 800, perSquare: 100, origin: { x: 0, y: 0 } }; const pl = require('../../walls-import').place(vtt, { x: 0, y: 0, w: 10 }); t.eq(pl.grid.type, 'square', 'a walls file knows squares only');
  }, { ms: 60000 });

  area.quick('a door on the edge of a brushed floor, where no straight wall is', async (t) => {
    await fresh(t, 'hex-pointy');
    t.handle('os.add', { mapId: id, item: { kind: 'area', shape: 'brush', pts: [P(6, 5), P(9, 5)], r: 1.5 * R, tile: { rel: T('Meadow') }, edge: 'walls', mat: 'stone_wall', level: 0 } });
    await t.settle(); await pick(t, 'door');
    await click(t, 7.5, 3.45);
    await t.until(() => M(t).os.doors.length === 1, 5000, 'a door');
    const d = M(t).os.doors[0]; near(t, [[d.x1, d.y1], [d.x2, d.y2]], box(7, 3.5, 8, 3.5), 'on the line between two rows');
  }, { ms: 60000 });

  area.quick('squares to hexes and back: rooms and walls stay, a floor with a hex version changes, in the hand too; Undo takes both back', async (t) => {
    await fresh(t, 'square');
    const room = (x, n) => ({ kind: 'area', shape: 'rect', pts: [[x, 2], [x + 4, 6]], tile: { rel: T(n) }, edge: 'walls', mat: 'stone_wall', level: 0 });
    t.handle('os.add', { mapId: id, items: [room(2, 'Slate'), room(8, 'Tall grass'), room(14, 'Hull panels'), room(20, 'Patterned carpet'), { kind: 'paint', shape: 'rect', pts: [[3, 3], [4, 4]], tile: { rel: T('Wood panels') } }] });
    await t.settle();
    const names = () => M(t).os.items.map((x) => x.tile.rel.split('/').pop().replace('.webp', ''));
    const pts = JSON.stringify(M(t).os.items.map((x) => x.pts)); const inHand = () => t.g('Play.ui.os.floor.rel');
    await t.g(`Play.ui.os.floor = { rel: ${JSON.stringify(T('Slate'))} }`);
    await t.cmd('grid.update', { type: 'hex-pointy' }); await t.settle();
    t.eq(names(), ['Slate hexes', 'Tall grass', 'Hull panels', 'Patterned carpet hexes', 'Wood panel hexes'], 'those with a version of hexes changed');
    t.eq(JSON.stringify(M(t).os.items.map((x) => x.pts)), pts, 'every shape as it was');
    await t.until(async () => (await inHand()) === T('Slate hexes'), 4000, 'the floor in hand too');
    await t.cmd('grid.update', { type: 'hex-flat' }); await t.settle();
    t.eq(names()[0], 'Slate hexes', 'rows to columns: the same floors');
    t.handle('history.undo', { mapId: id }); t.handle('history.undo', { mapId: id }); await t.settle();
    t.eq([M(t).grid.type, names()], ['square', ['Slate', 'Tall grass', 'Hull panels', 'Patterned carpet', 'Wood panels']], 'undone: squares and their floors');
    await t.cmd('grid.update', { type: 'hex-flat' }); await t.settle();
    await t.cmd('grid.update', { type: 'square' }); await t.settle();
    t.eq(names(), ['Slate', 'Tall grass', 'Hull panels', 'Patterned carpet', 'Wood panels'], 'and back by hand');
    await t.cmd('grid.update', { type: 'hex-pointy' }); await t.settle();
    t.handle('os.update', { mapId: id, id: M(t).os.items[3].id, tile: { rel: T('Torn carpet hexes') } }); await t.settle();
    t.eq(names()[3], 'Torn carpet hexes', 'the second version of a floor, by hand');
    await t.cmd('grid.update', { type: 'square' }); await t.settle();
    t.eq(names()[3], 'Patterned carpet', 'goes back to the same square floor');
    await t.until(async () => (await inHand()) === T('Slate'), 4000, 'in the hand as well');
  }, { ms: 60000 });

  area.quick('the floors offered: hexes first, then those without blocks; the square ones under More. On squares the hexes lie apart', async (t) => {
    await fresh(t, 'hex-pointy');
    const row = await t.g(`[...document.querySelectorAll('#pop .os-floors .tile[data-v]')].map((b) => b.dataset.v)`);
    const ok = await t.g(`Oldschool.FLOORS.filter((f) => f.hex || f.plain).map((f) => Oldschool.relOf(f))`);
    t.ok(row.length === 4 && row.every((r) => ok.includes(r)), 'the row in the panel holds no square blocks', row);
    t.eq(await t.g(`[...document.querySelectorAll('#pop .seg-btn')].map((b) => b.textContent).filter((x) => /^(Hexes|Squares)$/.test(x))`), ['Hexes'], 'the snap says Hexes');
    await t.g(`document.querySelector('#pop .os-tile-list').click()`); await t.sleep(500);
    const names = () => t.g(`[...document.querySelectorAll('.fp[data-id="ostiles"] .pl-name')].map((x) => x.textContent)`);
    const folders = () => t.g(`[...document.querySelectorAll('.fp[data-id="ostiles"] .pl-folder')].map((x) => x.firstElementChild.nextSibling.textContent)`);
    const first = await names();
    t.eq(first.slice(0, 5), ['Bath mosaic hexes', 'Black glossy tile hexes', 'Bloody black stone hexes', 'Bloody checkerboard hexes', 'Bloody grey stone hexes'], 'the hexes first');
    t.ok(first.includes('Meadow') && !first.includes('Slate') && !first.includes('Checkerboard'), 'then those without blocks, no square ones', first);
    t.ok((await folders()).includes('More'), 'the square ones in a folder More', await folders());
    await t.clickText('.fp[data-id="ostiles"] .pl-folder', 'More'); await t.sleep(200);
    t.ok((await names()).includes('Checkerboard') && !(await names()).includes('Slate hexes'), 'there they are');
    await t.clickText('.fp[data-id="ostiles"] .pl-crumb', 'Tiles');
    await t.cmd('grid.update', { type: 'square' }); await t.sleep(500);
    t.ok((await names()).includes('Checkerboard') && !(await names()).some((x) => / hexes$/.test(x)) && (await folders()).includes('Hexes'), 'on squares the hexes lie in a folder of their own', await folders());
    await t.g(`document.querySelector('.fp[data-id="ostiles"] .fp-close').click()`);
  }, { ms: 60000 });

  area.quick('the picture: hex rows and hex columns are two pictures for a floor of hexes, one for any other; a turned map counts the way it lies', async (t) => {
    await fresh(t, 'hex-pointy');
    const h = (tile, grid, turn) => t.g(`Oldschool.hash(${JSON.stringify({ os: { items: [{ id: 'a', kind: 'area', shape: 'rect', pts: [[0, 0], [5, 5]], tile: { rel: T(tile) }, edge: 'walls', mat: 'stone_wall', level: 0 }], doors: [], sun: 135, ...(turn ? { turn } : {}) }, grid: { size: 1, ox: 0, oy: 0, angle: 0, ...grid } })}, [])`);
    t.ok(await h('Slate hexes', { type: 'hex-pointy' }) !== await h('Slate hexes', { type: 'hex-flat' }), 'Slate hexes: two');
    t.eq(await h('Slate', { type: 'hex-pointy' }), await h('Slate', { type: 'square' }), 'Slate: the picture a map of before has already');
    t.eq(await t.g(`[['hex-pointy', 0], ['hex-pointy', 90], ['hex-flat', 0], ['hex-flat', -90], ['hex-pointy', 180]].map(([type, angle]) => Geom.hexFlat({ type, angle }))`), [false, true, true, false, false], 'columns or rows, also after a turn');
    // the joints of the picture lie on the lines of the grid: darker there than in the middles of the hexes, both ways
    // (Slate: 7 by 8 hexes with dark joints; Grassy flagstone: 5 by 6, its joints are softer)
    for (const [type, name, most] of [['hex-pointy', 'Slate hexes', 0.75], ['hex-flat', 'Slate hexes', 0.75], ['hex-pointy', 'Grassy flagstone hexes', 0.85], ['hex-flat', 'Grassy flagstone hexes', 0.85]]) {
      await fresh(t, type);
      t.handle('os.add', { mapId: id, item: { kind: 'area', shape: 'rect', pts: box(0, 0.5, 12, 10.5), tile: { rel: T(name) }, edge: 'ledge', mat: 'stone_wall', level: 0 } });
      await t.settle(); const m = await baked(t);
      const q = await t.g(`(async () => {
        const i = new Image(); i.src = ${JSON.stringify(m.bg.url || '')} || UI.pathToUrl(${JSON.stringify(m.bg.path)}); await i.decode();
        const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0);
        const G = ${JSON.stringify(m.grid)}; const bg = ${JSON.stringify({ x: m.bg.x, y: m.bg.y, scale: m.bg.scale })}; const d = g.getImageData(0, 0, c.width, c.height).data;
        const sum = {}; const out = {}; const HC = {}; const flat = Geom.hexFlat(G);
        for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
          const X = (bg.x + (x + 0.5) * bg.scale - G.ox) / G.size; const Y = (bg.y + (y + 0.5) * bg.scale - G.oy) / G.size;
          const [a, b] = flat ? [Y, X] : [X, Y]; if (a < ${off()[0] + 2} || a > ${off()[0] + 10} || b < ${off()[1] + 2} || b > ${off()[1] + 7}) continue;
          Geom.hexCell(X, Y, flat, HC); const k = HC.de < 0.02 ? 'edge' : HC.de > 0.3 ? 'mid' : null; if (!k) continue;
          const n = (y * c.width + x) * 4; const s = sum[k] = sum[k] || [0, 0]; s[0] += d[n] + d[n + 1] + d[n + 2]; s[1]++;
        }
        for (const k in sum) out[k] = Math.round(sum[k][0] / sum[k][1] / 3); return out;
      })()`);
      t.ok(q.edge < q.mid * most, `${name}, ${type}: dark joints on the grid's lines`, q);
    }
  }, { ms: 120000 });
};
