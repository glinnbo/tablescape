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
    return m.bg && m.bg.os === want && fs.existsSync(m.bg.path) && (await t.g(`(() => { const m = Play.state().map; return !m || m.id !== ${JSON.stringify(id)} || !!(m.bg && m.bg.os === ${JSON.stringify(want)}); })()`)) && m; // (and the window knows it)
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

  // 26 Dec 2026 (Glinn's ideas): the Brush with whole hexes, a click on a painted texture, a quick stroke
  const path = async (t, pts, mods = []) => { // (the mouse along these places, no steps between them)
    const S = []; for (const [x, y] of pts) S.push(await t.scr(x, y)); await t.mouse('mouseMove', S[0].x, S[0].y, 'left', { modifiers: mods }); await t.mouse('mouseDown', S[0].x, S[0].y, 'left', { modifiers: mods });
    for (const p of S.slice(1)) await t.mouse('mouseMove', p.x, p.y, 'left', { modifiers: [...mods, 'leftButtonDown'] });
    const e = S[S.length - 1]; await t.sleep(60); return () => t.mouse('mouseUp', e.x, e.y, 'left', { modifiers: mods });
  };
  const inRings = (o, x, y) => { let c = 0; let i = 0; for (const n of o.rings) { for (let k = 0; k < n; k++) { const [ax, ay] = o.pts[i + k]; const [bx, by] = o.pts[i + ((k + 1) % n)]; if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) c++; } i += n; } return c % 2 === 1; };
  for (const type of ['hex-pointy', 'hex-flat']) area.quick(`Whole hexes with the Brush, ${type === 'hex-flat' ? 'columns' : 'rows'}: its own button, the hexes under the stroke and the one under a small brush, as the preview showed them; erased the same way; walls keep the stroke; the same after a quarter turn; nothing of it on squares`, async (t) => {
    await fresh(t, type); t.handle('grid.update', { mapId: id, ox: 0.3 * s, oy: 0.2 * s }); await t.settle(); const G = () => M(t).grid; const go = [0.3 * s, 0.2 * s]; const Q = (a, b) => { const p = P(a, b); return [p[0] + go[0], p[1] + go[1]]; };
    await t.g(`(() => { Object.assign(Play.ui.os, { whole: true, wholeBrush: false, mixW: 0, edge: 'ledge', brush: 0.5, rough: 0.5, tool: 'brush' }); Play.openPop('oldschool'); })()`); await t.sleep(250);
    const on = () => t.g(`document.querySelector('#pop .os-whole').classList.contains('on')`); const rough = () => t.g(`(() => { const x = document.querySelector('#pop input[aria-label="Rough"]'); return !!x && x.offsetWidth > 0; })()`);
    t.eq([await on(), await rough()], [false, true], 'whole hexes for boxes leave the Brush alone'); await t.clickSel('#pop .os-whole'); await t.sleep(150); t.eq([await on(), await rough()], [true, false], 'a click: on, and no jagged edge');
    const shape = (x, os) => t.g(`(() => { const o = Oldschool.wholeShape(${JSON.stringify(x)}, { os: ${JSON.stringify(os || { items: [], doors: [] })}, grid: ${JSON.stringify(G())} }); return o.rings ? { pts: o.pts, rings: o.rings } : null; })()`);
    const cells = (o) => { const out = []; Geom.eachCell(G(), 0, 0, 40 * s, 30 * s, (c) => { if (inRings(o, c.cx, c.cy)) out.push(c.key); }); return out.sort(); }; const at0 = ([x, y]) => { const h = Geom.hexAt(G(), x, y); return `${h.q},${h.r}`; };
    // a small brush near a corner of a hex: that hex
    { const c = Geom.hexCenter(G(), Geom.hexAt(G(), ...Q(3, 3)).q, Geom.hexAt(G(), ...Q(3, 3)).r); const p = flat ? [c.x + 0.5 * s, c.y] : [c.x, c.y + 0.5 * s]; await (await path(t, [p]))(); await t.until(() => M(t).os.items.length === 1, 5000, 'a dot'); const it = M(t).os.items[0]; t.eq([it.shape, it.whole, it.rough], ['brush', true, undefined], 'kept as a stroke, marked, not jagged'); t.eq(cells(await shape(it)), [at0(p)], 'the hex under the pointer'); }
    // a wide one: every hex whose middle is under it, and what the preview showed
    await t.g('Play.ui.os.brush = 2'); const way = [Q(2, 7), Q(4, 8), Q(6, 7), Q(8, 5), Q(9.5, 6)]; const up = await path(t, way); const shown = await t.g(`[...document.querySelectorAll('.os-preview path[stroke="#f0b44a"]')].map((x) => x.getAttribute('d')).filter((d) => /Z$/.test(d)).pop()`); await up(); await t.until(() => M(t).os.items.length === 2, 5000, 'a stroke');
    const st = M(t).os.items[1]; const o = await shape(st); { let d = ''; let i = 0; for (const n of o.rings) { for (let j = 0; j < n; j++, i++) d += `${j ? 'L' : 'M'}${o.pts[i][0]} ${o.pts[i][1]}`; d += 'Z'; } t.ok(shown === d, 'the preview showed these very hexes'); }
    const far = (x, y) => Math.min(...st.pts.map((p, i) => { const a = st.pts[Math.max(0, i - 1)]; const dx = p[0] - a[0]; const dy = p[1] - a[1]; const l = dx * dx + dy * dy; const u = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0; return Math.hypot(x - a[0] - u * dx, y - a[1] - u * dy); }));
    { const want = []; Geom.eachCell(G(), 0, 0, 40 * s, 30 * s, (c) => { if (far(c.cx, c.cy) <= st.r + 0.02 * s) want.push(c.key); }); t.eq(cells(o), want.sort(), 'those whose middle lies under it'); t.ok(want.length > 12, 'quite a few', want.length); }
    t.eq(await shape({ ...st, edge: 'walls' }), null, 'with walls it stays a stroke'); t.eq(await shape({ ...st, mixW: 1 }), null, 'with a soft edge too');
    // Fill finds the floor on the whole hex, also where the small brush was not
    { const c = Geom.hexCenter(G(), ...at0(M(t).os.items[0].pts[0]).split(',').map(Number)); await t.settle(); await t.until(() => t.g('Play.state().map.os.items.length === 2'), 4000, 'on the screen'); const d = flat ? [c.x - 0.4 * s, c.y] : [c.x, c.y - 0.4 * s]; t.eq(await t.g(`(Oldschool.shownFloor(Play.state().map, ${d[0]}, ${d[1]}) || {}).id`), M(t).os.items[0].id, 'the other end of that hex is that floor'); }
    // erased: whole hexes out of it, one step
    await t.g(`(() => { Object.assign(Play.ui.os, { tool: 'erase', erase: 'brush', brush: 0.5 }); Play.openPop('oldschool'); })()`); await t.sleep(200); t.eq(await on(), true, 'Erase with the Brush has the button'); await (await path(t, [Q(4, 8)]))(); await t.until(() => M(t).os.items.length === 3, 5000, 'erased'); t.eq([M(t).os.items[2].kind, M(t).os.items[2].whole], ['cut', true], 'marked too');
    const has = (list, grid, turn) => t.g(`(() => { const u = Oldschool.upright(${JSON.stringify({ os: { items: list, doors: [], ...(turn ? { turn } : {}) }, grid })}).os; return u.items.map((x) => [x.kind, (x.rings || []).length]); })()`); t.eq((await has(M(t).os.items, G())).map((x) => x[0]), ['area', 'area', 'cut'], 'painted as three things'); t.eq((await has(M(t).os.items, G()))[2][1], 1, 'the hole is one hex\'s outline');
    // a quarter turn: the same hexes, turned
    const mids = async () => { const m = M(t); const out = []; const list = []; Geom.eachCell(m.grid, -10 * s, -10 * s, 45 * s, 45 * s, (c) => list.push([c.key, c.cx, c.cy])); const got = await t.g(`(() => { const m = ${JSON.stringify({ os: m.os, grid: m.grid })}; return ${JSON.stringify(list)}.map(([k, x, y]) => !!Oldschool.shownFloor(m, x, y)); })()`); list.forEach((c, i) => { if (got[i]) out.push([c[1], c[2]]); }); return out; };
    const before = await mids(); await t.cmd('bg.turn', { by: 90, pivot: { x: 10, y: 8 } }); await t.settle(); const after = await mids(); const key = (l) => l.map(([x, y]) => [Math.round(x * 50) / 50, Math.round(y * 50) / 50].join()).sort(); t.ok(before.length > 12 && after.length === before.length && before.every(([x, y]) => after.some(([a2, b2]) => Math.hypot(a2 - (10 - (y - 8)), b2 - (8 + (x - 10))) < 0.02)), 'the same hexes, turned with the map', [key(before).length, key(after).length]);
    // on squares it is a stroke as ever; and the button is gone
    await t.cmd('grid.update', { type: 'square' }); await t.settle(); t.eq(await t.g(`Oldschool.wholeShape(${JSON.stringify(M(t).os.items[1])}, Play.state().map).shape`), 'brush', 'on squares a stroke');
    await t.g(`(() => { Play.ui.os.tool = 'brush'; Play.openPop('oldschool'); })()`); await t.sleep(200); t.eq([await t.g(`!!document.querySelector('#pop .os-whole')`), await rough()], [false, true], 'no button there, and Rough is back');
    await t.g(`(() => { Object.assign(Play.ui.os, { whole: false, wholeBrush: false, mixW: 1.5, edge: 'walls', brush: 1.5, rough: 0, erase: 'box' }); })()`);
  }, { ms: 90000 });

  for (const type of ['square', 'hex-pointy']) area.quick(`Texture → Erase on ${type === 'square' ? 'squares' : 'hexes'}: a click takes the patch under the pointer, the top one and that one only, and lights it up before; Alt + click too; one that lies under a newer floor stays; a drag as before`, async (t) => {
    await fresh(t, type); const I = () => M(t).os.items; const floor = (b, n = 'Meadow') => ({ kind: 'area', shape: 'rect', pts: b, tile: { rel: T(n) }, edge: 'ledge', mat: 'stone_wall', level: 0 }); const tex = (o) => ({ kind: 'paint', tile: { rel: T('Tall grass') }, mixW: 0, ...o });
    t.handle('os.add', { mapId: id, items: [floor([[8, 3], [28, 15]]), tex({ shape: 'rect', pts: [[10, 5], [16, 9]] }), tex({ shape: 'round', pts: [[14, 7], [20, 13]] }), tex({ shape: 'brush', pts: [[22, 5], [26, 5], [26, 11]], r: 0.75 }), tex({ shape: 'rect', pts: [[9, 12], [12, 14]] }), floor([[8.5, 11.5], [12.5, 14.5]], 'Slate'), ...(type === 'square' ? [] : [tex({ shape: 'brush', pts: [[23, 13]], r: 0.25, whole: true })])] }); await t.settle();
    await t.until(() => t.g(`Play.state().map.os.items.length === ${I().length}`), 4000, 'on the screen'); const [box, ring, brush, hid] = I().slice(1, 5).map((x) => x.id); const dot = type === 'square' ? null : I()[6].id;
    await t.g(`(() => { Object.assign(Play.ui.os, { tex: true, texShape: 'erase', erase: 'box', tool: 'room', snap: 'sq' }); Play.openPop('oldschool'); })()`);
    const lit = async (x, y, want, mods = []) => { const p = await t.scr(x, y); await t.mouse('mouseMove', p.x, p.y, 'left', { modifiers: mods }); await t.sleep(60); const now = () => t.g(`[...document.querySelectorAll('.os-preview .os-lit')].map((e) => e.tagName).join()`); if (want) await t.until(async () => (await now()) === want, 2000, want).catch(() => {}); return now(); };
    const hit = async (x, y, mods = []) => { const p = await t.scr(x, y); await t.click(p.x, p.y, 'left', mods); await t.settle(); await t.sleep(150); }; const there = (...ids) => ids.map((q) => I().some((x) => x.id === q));
    t.eq([await lit(10.4, 5.4, 'rect'), await lit(15.2, 8.2, 'ellipse'), await lit(24, 5.3, 'polyline'), await lit(20, 4)], ['rect', 'ellipse', 'polyline', ''], 'the patch under the pointer lights up, the top one');
    await hit(20, 4); t.eq(I().length, dot ? 7 : 6, 'nothing there: nothing goes'); await hit(10.5, 13); t.eq(there(hid), [true], 'one under a newer floor stays');
    await hit(15.2, 8.2); t.eq(there(ring, box, brush), [false, true, true], 'of two the top one'); t.handle('history.undo', { mapId: id }); await t.settle(); t.eq(there(ring), [true], 'one step back brings it');
    await t.g(`Play.ui.os.erase = 'round'; Play.ui.os.tool = 'round'`); await hit(10.3, 8.7); t.eq(there(box, ring), [false, true], 'by its corner, with Round');
    await t.g(`Play.ui.os.erase = 'brush'; Play.ui.os.tool = 'brush'; Play.ui.os.brush = 6`); await hit(26.3, 10.5); t.eq(there(brush, ring), [false, true], 'with a big Brush only the one under the pointer');
    if (dot) { const h = Geom.hexAt(M(t).grid, 23, 13); const c = Geom.hexCenter(M(t).grid, h.q, h.r); const p = [c.x, c.y + (13 > c.y ? -0.5 : 0.5) * s]; t.eq(await lit(...p, 'path'), 'path', 'a hex painted with a small brush lights up as a hex'); await hit(...p); t.eq(there(dot), [false], 'and goes by a click anywhere in it'); }
    await t.g(`(() => { Object.assign(Play.ui.os, { texShape: 'box', tool: 'room', erase: 'box', brush: 1.5 }); Play.openPop('oldschool'); })()`); await t.sleep(150); const before = I().length; t.eq([await lit(17, 10), await lit(17.1, 10, 'ellipse', ['alt'])], ['', 'ellipse'], 'Box: with Alt it lights up'); await hit(17.1, 10, ['alt']); t.eq([I().length, there(ring)[0]], [before - 1, false], 'and Alt + click takes it');
    // a drag: those whose middle is in it
    t.handle('os.add', { mapId: id, items: [tex({ shape: 'rect', pts: [[14, 4], [18, 8]] }), tex({ shape: 'rect', pts: [[20, 4], [22, 8]] })] }); await t.settle(); const [l, r] = I().slice(-2).map((x) => x.id); await t.g(`Play.ui.os.texShape = 'erase'`); await t.drag(await t.scr(15, 5), await t.scr(19.9, 7), 8); await t.settle(); await t.sleep(200); t.eq(there(l, r), [false, true], 'the one whose middle was in the box');
    await t.g(`(() => { Object.assign(Play.ui.os, { tex: false, texShape: 'fill', tool: 'room' }); })()`);
  }, { ms: 60000 });

  area.quick('a quick Brush stroke stays round: few places of the mouse, a smooth line, kept as the preview showed it; slow corners and straight lines stay; a dot is a dot', async (t) => {
    await fresh(t, 'square'); await t.g(`(() => { Object.assign(Play.ui.os, { tool: 'brush', brush: 1, rough: 0, edge: 'ledge', mixW: 1.5 }); Play.openPop('oldschool'); })()`);
    const turns = (P) => { let m = 0; for (let i = 1; i < P.length - 1; i++) { let d = Math.abs(Math.atan2(P[i + 1][1] - P[i][1], P[i + 1][0] - P[i][0]) - Math.atan2(P[i][1] - P[i - 1][1], P[i][0] - P[i - 1][0])); if (d > Math.PI) d = 2 * Math.PI - d; m = Math.max(m, d); } return (m * 180) / Math.PI; };
    const ring = Array.from({ length: 9 }, (_, i) => [18 + 4 * Math.cos((i / 8) * 2 * Math.PI), 9 + 4 * Math.sin((i / 8) * 2 * Math.PI)]);
    const up = await path(t, ring); const shown = await t.g(`[...document.querySelectorAll('.os-preview polyline')].pop().getAttribute('points')`); await up(); await t.until(() => M(t).os.items.length === 1, 5000, 'a stroke'); const it = M(t).os.items[0];
    t.eq(shown, it.pts.map((p) => p.join(',')).join(' '), 'what the preview showed is kept'); t.ok(turns(it.pts) < 30, 'no corner over 30 degrees (the eight places of the mouse alone: 45)', turns(it.pts)); t.ok(it.pts.length > 12 && it.pts.length < 40, 'not too many points', it.pts.length);
    { let w = 0; for (let i = 0; i < 180; i++) { const x = 18 + 4 * Math.cos(i / 28.65); const y = 9 + 4 * Math.sin(i / 28.65); let b = 9; for (let k = 1; k < it.pts.length; k++) { const [ax, ay] = it.pts[k - 1]; const dx = it.pts[k][0] - ax; const dy = it.pts[k][1] - ay; const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))); b = Math.min(b, Math.hypot(x - ax - u * dx, y - ay - u * dy)); } w = Math.max(w, b); } t.ok(w < 0.25, 'close to the ring the hand drew (with corners: 0.3)', w); }
    const slow = []; for (let x = 12; x <= 15; x += 0.25) slow.push([x, 15]); for (let y = 14.75; y >= 12; y -= 0.25) slow.push([15, y]); await (await path(t, slow))(); await t.until(() => M(t).os.items.length === 2, 5000, 'a slow corner'); { const p = M(t).os.items[1].pts; t.ok(p.length <= 4 && p.some(([x, y]) => Math.hypot(x - 15, y - 15) < 0.08), 'it stays a corner', p); }
    await (await path(t, [[12, 3], [16, 3], [22, 3], [26, 3]]))(); await t.until(() => M(t).os.items.length === 3, 5000, 'a straight one'); t.ok(M(t).os.items[2].pts.length === 2, 'two points', M(t).os.items[2].pts);
    await (await path(t, [[27, 14]]))(); await t.until(() => M(t).os.items.length === 4, 5000, 'a dot'); t.eq(M(t).os.items[3].pts.length, 1, 'one point');
    // the moves the browser merged into one event count
    const S = []; for (const q of ring) S.push(await t.scr(...q)); await t.g(`(() => { const S = ${JSON.stringify(S)}; const vp = document.elementFromPoint(S[0].x, S[0].y); const o = (p, n) => ({ bubbles: true, pointerId: 1, button: 0, buttons: n, clientX: p.x, clientY: p.y }); vp.dispatchEvent(new PointerEvent('pointerdown', o(S[0], 1))); const e = S[S.length - 1]; vp.dispatchEvent(new PointerEvent('pointermove', { ...o(e, 1), coalescedEvents: S.slice(1).map((p) => new PointerEvent('pointermove', o(p, 1))) })); vp.dispatchEvent(new PointerEvent('pointerup', o(e, 0))); })()`);
    await t.until(() => M(t).os.items.length === 5, 5000, 'one more ring'); t.ok(M(t).os.items[4].pts.length > 12, 'the merged moves are in it', M(t).os.items[4].pts.length);
    await t.g(`(() => { Object.assign(Play.ui.os, { brush: 1.5, edge: 'walls', tool: 'room' }); })()`);
  }, { ms: 60000 });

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
      await t.drag(await at(t, 4.2, 2.5), await at(t, 7, 2.5), 8); await n(3, 'one dragged from the bare wall over both takes their place'); has(box(4, 2.5, 7, 2.5), 'it alone');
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

  // 26 Dec 2026 (Glinn's idea 5): a door that is there, dragged
  for (const type of ['hex-pointy', 'hex-flat', 'square']) {
    const sq = type === 'square';
    area.quick(`${sq ? 'squares' : type === 'hex-flat' ? 'hex columns' : 'hex rows'}: a door dragged goes along its wall, open as it was, stops at the wall's end and before another door, goes to another wall; let go far from any wall it stays; a click still takes it`, async (t) => {
      await fresh(t, type); const Q = sq ? (a, b) => [a + 10, b + 4] : P; const D = () => M(t).os.doors; const n = (k, what) => t.until(() => D().length === k, 4000, what).catch(() => t.eq(D().length, k, what));
      const sc = (a, b) => { const [x, y] = Q(a, b); return t.scr(x, y); }; const cl = async (a, b) => { const p = await sc(a, b); await t.click(p.x, p.y); }; const dr = async (a, b, c, d) => { await t.drag(await sc(a, b), await sc(c, d), 10); await t.settle(); };
      const seg = (d) => [[d.x1, d.y1], [d.x2, d.y2]].sort((p, q) => p[0] - q[0] || p[1] - q[1]); const lies = (d, a, b, c, e, what) => near(t, seg(d), [Q(a, b), Q(c, e)].sort((p, q) => p[0] - q[0] || p[1] - q[1]), what);
      const y = sq ? 2 : 2.5; const x = sq ? 4 : 4.5; // (the wall, and where the first door begins)
      t.handle('os.add', { mapId: id, item: { kind: 'area', shape: 'rect', pts: [Q(2, y), Q(12, y + 5)], tile: { rel: T(sq ? 'Slate' : 'Slate hexes') }, edge: 'walls', mat: 'stone_wall', level: 0 } }); await t.settle(); await pick(t, 'door');
      await t.g(`Play.ui.os.doorLeaf = 'metal'`); await cl(x + 0.5, y); await n(1, 'a door'); await t.g(`Play.ui.os.doorLeaf = 'wood'`); const d0 = D()[0]; lies(d0, x, y, x + 1, y, 'where it was clicked');
      const wall = () => M(t).walls.find((w) => w.os === `d${d0.id}`); await t.until(wall, 30000, 'its wall for sight'); const w0 = wall().id; await t.cmd('wall.door', { mapId: id, id: w0, open: true });
      await dr(x + 0.7, y, x + 3.7, y + 0.1); await t.until(() => Math.abs(D()[0].x1 - d0.x1) + Math.abs(D()[0].y1 - d0.y1) > 0.5, 4000, 'it moved');
      t.eq([D().length, D()[0].id, D()[0].leaf], [1, d0.id, 'metal'], 'the same door, of iron as before (wood in hand)'); lies(D()[0], x + 3, y, x + 4, y, 'three cells on');
      { const [wx, wy] = Q(x + 3.5, y); await t.until(() => { const w = wall(); return w && Math.hypot((w.x1 + w.x2) / 2 - wx, (w.y1 + w.y2) / 2 - wy) < 0.4 * s; }, 30000, 'its wall for sight goes with it'); t.eq([wall().id, wall().open], [w0, true], 'the same wall, still open'); }
      t.handle('history.undo', { mapId: id }); await t.settle(); lies(D()[0], x, y, x + 1, y, 'one undo step');
      await cl(x + 5.5, y); await n(2, 'a second door'); await dr(x + 0.5, y, x + 7.5, y); lies(D()[0], x + 4, y, x + 5, y, 'dragged past the other it stops before it'); t.eq(D().length, 2, 'which stays');
      await dr(x + 4.5, y, x - 9, y); lies(D()[0], 2, y, 3, y, 'and at the wall\'s end'); await t.g(`Play.ui.os.doorLeaf = 'metal'`); await dr(2.5, y, 2.6, y + 0.05); await n(1, 'a press that shook is a click: it goes'); t.handle('history.undo', { mapId: id }); await t.settle();
      // out and back, away from the walls, Esc
      const ev = async (list, more = '') => { const q = []; for (const [a, b] of list) q.push(await sc(a, b)); return t.g(`(() => { const L = ${JSON.stringify(q)}; const vp = document.elementFromPoint(L[0].x, L[0].y); const go = (k, p, n) => vp.dispatchEvent(new PointerEvent(k, { bubbles: true, pointerId: 1, button: 0, buttons: n, clientX: p.x, clientY: p.y })); go('pointerdown', L[0], 1); for (const p of L.slice(1)) go('pointermove', p, 1); const e = document.querySelector('.os-preview .os-doormove'); const c = e && e.getAttribute('stroke'); ${more}; go('pointerup', L[L.length - 1], 0); return c; })()`); };
      const was = JSON.stringify(D()); const orange = '#f0b44a';
      t.eq(await ev([[2.5, y], [5, y], [2.5, y]]), orange, 'dragged back: the preview is where it was'); await t.sleep(200); t.eq(JSON.stringify(D()), was, 'and nothing happens');
      t.ok(/^rgba\(160/.test(await ev([[2.5, y], [5, y + 1], [6.3, y + 2.4]])), 'in the middle of the room it is grey'); await t.sleep(200); t.eq(JSON.stringify(D()), was, 'let go there it stays');
      await ev([[2.5, y], [5, y]], `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await t.sleep(200); t.eq(JSON.stringify(D()), was, 'Esc: nothing moved');
      t.eq(await ev([[2.5, y], [6, y + 2], [11.9, y + 2.4]]), orange, 'over the wall at the side'); await t.sleep(250); lies(D()[0], 12, y + 2, 12, y + 3, 'it goes there, one cell long'); t.eq(D()[0].id, d0.id, 'the same door');
      // Half: half steps; a long one stays long; from the bare wall a new one
      await t.g(`Play.ui.os.snap = 'half'`); await dr(x + 5.5, y, x + 4, y); lies(D()[1], x + 3.5, y, x + 4.5, y, 'Half: one and a half on'); await t.g(`Play.ui.os.snap = 'sq'`);
      t.handle('os.remove', { mapId: id, ids: D().map((d) => d.id) }); await t.settle(); await dr(x + 0.2, y, x + 2.8, y); await n(1, 'from the bare wall: a new one'); const L = Math.hypot(D()[0].x2 - D()[0].x1, D()[0].y2 - D()[0].y1); t.ok(L > 2.4 * s, 'as long as the drag', L);
      const at0 = JSON.stringify(D()[0]); await dr(x + 1.5, y, x + 9, y); await t.until(() => JSON.stringify(D()[0]) !== at0, 5000, 'the dragged door moves'); { const e = D()[0]; t.ok(Math.abs(Math.hypot(e.x2 - e.x1, e.y2 - e.y1) - L) < 0.01, 'dragged, it keeps its length', e); const [ex, ey] = Q(12, y); t.ok(Math.min(Math.hypot(e.x1 - ex, e.y1 - ey), Math.hypot(e.x2 - ex, e.y2 - ey)) < 0.01, 'and stops at the corner', e); }
    }, { ms: 120000 });
  }

  area.quick('a door dragged along a slanted and a round wall and along a wall line keeps to the wall and its length; a wall with a gap holds it', async (t) => {
    await fresh(t, 'square'); const D = () => M(t).os.doors; const len = (d) => Math.hypot(d.x2 - d.x1, d.y2 - d.y1); const mid = (d) => [(d.x1 + d.x2) / 2, (d.y1 + d.y2) / 2];
    const dr = async (a, b) => { await t.drag(await t.scr(...a), await t.scr(...b), 10); await t.settle(); }; const cl = async (a) => { const p = await t.scr(...a); await t.click(p.x, p.y); await t.settle(); };
    const area = (o) => ({ kind: 'area', tile: { rel: T('Slate') }, edge: 'walls', mat: 'stone_wall', level: 0, ...o });
    t.handle('os.add', { mapId: id, items: [area({ shape: 'poly', pts: [[11, 12], [19, 4], [19, 12]] }), area({ shape: 'round', pts: [[21, 4], [29, 12]] }), { kind: 'line', pts: [[12, 15], [18, 15]], w: 0.5, h: 1, mat: 'stone_wall' }, area({ shape: 'rect', pts: [[20, 14], [30, 18]] }), { kind: 'cut', shape: 'rect', pts: [[24, 13], [26, 15]] }] }); await t.settle(); await pick(t, 'door');
    await cl([15, 8]); t.eq(D().length, 1, 'a door on the slant'); const l0 = len(D()[0]); await dr(mid(D()[0]), [17, 6.1]); { const [x, y] = mid(D()[0]); t.ok(Math.abs(x + y - 23) < 0.01 && Math.abs(x - 17) < 0.3 && Math.abs(len(D()[0]) - l0) < 0.01, 'up along it', D()[0]); }
    await dr(mid(D()[0]), [23, 0]); { const d = D()[0]; t.ok(Math.abs(d.x2 - 19) < 0.05 && Math.abs(d.y2 - 4) < 0.05, 'to its very end', d); } t.handle('os.remove', { mapId: id, ids: D().map((d) => d.id) }); await t.settle();
    await cl([25, 4]); t.eq(D().length, 1, 'a door in the round wall'); const l1 = len(D()[0]); await dr(mid(D()[0]), [29, 8]); { const d = D()[0]; const r = Math.hypot(mid(d)[0] - 25, mid(d)[1] - 8); t.ok(r > 3.85 && r < 4.01 && Math.abs(mid(d)[1] - 8) < 0.05 && Math.abs(len(d) - l1) < 0.02, 'a quarter round', d); } t.handle('os.remove', { mapId: id, ids: D().map((d) => d.id) }); await t.settle();
    await cl([13.5, 15]); await dr([13.5, 15], [25, 15.2]); near(t, [D()[0].x1, D()[0].x2, D()[0].y1], [17, 18, 15], 'a wall line: to its end, not on over the room behind the gap'); t.handle('os.remove', { mapId: id, ids: D().map((d) => d.id) }); await t.settle();
    await cl([21.5, 14]); await dr([21.5, 14], [28.5, 14]); near(t, [D()[0].x1, D()[0].x2], [23, 24], 'where the wall was erased it stops');
    await t.g(`Play.ui.os.tool = 'window'`); await dr([23.5, 14], [21.5, 14]); near(t, [D()[0].x1, D()[0].x2], [21, 22], 'Window in hand moves a door too'); t.eq(D()[0].kind || 'door', 'door', 'and it stays a door');
  }, { ms: 90000 });

  // 26 Dec 2026: where the new things meet (the review after they were put together)
  area.quick('a door made secret by hand in Walls goes along when it is dragged; a double click with the pipette draws nothing; Shift + Y with a wall half drawn does nothing', async (t) => {
    await fresh(t, 'square'); t.handle('os.add', { mapId: id, items: [{ kind: 'area', shape: 'rect', pts: [[12, 4], [19, 9]], tile: { rel: T('Slate') }, edge: 'walls', mat: 'stone_wall', level: 0 }] });
    t.handle('os.door', { mapId: id, x1: 14, y1: 4, x2: 15, y2: 4, door: 1 }); await t.settle(); const d = M(t).os.doors[0]; const doors = () => M(t).walls.filter((w) => w.door); await t.until(() => doors().length === 1, 30000, 'its wall for sight');
    t.handle('wall.update', { mapId: id, id: doors()[0].id, door: 2 }); t.eq([doors().length, doors()[0].os, doors()[0].door], [1, undefined, 2], 'by hand: the GM\'s own');
    t.handle('os.door', { mapId: id, id: d.id, x1: 16, y1: 4, x2: 17, y2: 4 }); await t.until(() => doors().some((w) => w.x1 === 16 && w.x2 === 17), 30000, 'it goes along'); t.eq(doors().map((w) => [w.x1, w.x2, Math.abs(w.y1 - 4) < 0.5, w.door, w.os, w.hand]), [[16, 17, true, 2, undefined, undefined]], 'the only one, still secret, still the GM\'s own');
    await t.cmd('os.add', { mapId: id, item: { kind: 'pillar', pts: [[13.5, 7.5]], r: 0.3, mat: 'stone_wall' } }); await t.settle(); await baked(t); await t.sleep(300); t.eq(doors().map((w) => [w.x1, w.door]), [[16, 2]], 'and after the next picture');
    const n = M(t).os.items.length; await pick(t, 'room'); await t.g(`Play.openPop('oldschool')`); await t.sleep(200); await t.key('Y', ['shift']); await t.sleep(100); t.ok(await t.g(`document.body.classList.contains('os-dip')`), 'the pipette');
    const p = await t.scr(14.5, 6.5); await t.click(p.x, p.y); await t.click(p.x, p.y); await t.sleep(500); t.eq([await t.g(`document.body.classList.contains('os-dip')`), M(t).os.items.length], [false, n], 'two quick clicks: a look taken, nothing drawn');
    await pick(t, 'wall'); for (const q of [[21, 5], [21, 8]]) { const c = await t.scr(...q); await t.click(c.x, c.y); await t.sleep(150); } t.eq(await t.g('Play.ui.os.poly && Play.ui.os.poly.pts.length'), 2, 'a wall half drawn');
    await t.key('Y', ['shift']); await t.sleep(200); t.eq([await t.g('Play.ui.os.poly && Play.ui.os.poly.pts.length'), await t.g('Play.ui.os.tool'), M(t).os.items.length], [2, 'wall', n], 'still there, the same tool'); await t.key('Escape');
  }, { ms: 90000 });
  area.quick('whole hexes erased with the Brush take the doors in those hexes, and no other; a box round a small stroke does not take the hexes that stick out of it', async (t) => {
    await fresh(t, 'hex-pointy'); const c = (q, r) => Geom.hexCenter(M(t).grid, q, r); const h = Geom.hexAt(M(t).grid, ...P(5, 5)); const A = c(h.q, h.r); const B = c(h.q + 3, h.r); const E = c(h.q + 4, h.r);
    t.handle('os.add', { mapId: id, items: [{ kind: 'area', shape: 'rect', pts: box(0, 0, 14, 10), tile: { rel: T('Slate hexes') }, edge: 'ledge', mat: 'stone_wall', level: 0 }, { kind: 'line', pts: [[A.x - s, A.y], [E.x + s, E.y]], w: 0.2, h: 1, mat: 'stone_wall' }] });
    for (const m of [A, B]) t.handle('os.door', { mapId: id, x1: m.x - 0.3 * s, y1: m.y, x2: m.x + 0.3 * s, y2: m.y, door: 1 }); await t.settle(); t.eq(M(t).os.doors.length, 2, 'two doors');
    await t.g(`(() => { Object.assign(Play.ui.os, { tool: 'erase', erase: 'brush', brush: 0.5, wholeBrush: true, mixW: 0, snap: 'free' }); Play.openPop('oldschool'); })()`); await t.sleep(250);
    const dab = await t.scr(A.x + 0.3 * s, A.y + 0.33 * s); await t.click(dab.x, dab.y); await t.until(() => M(t).os.items.length === 3 && M(t).os.doors.length === 1, 5000, 'the hex and the door in it, which the brush itself did not reach'); near(t, [(M(t).os.doors[0].x1 + M(t).os.doors[0].x2) / 2], [B.x], 'the other stays');
    // (in the drawing alone: a stroke of whole hexes, and a box erased close round it)
    const S = require('../../mapstate'); const st = { id: 'a', kind: 'area', shape: 'brush', whole: true, r: 0.25 * s, pts: [[A.x, A.y], [B.x, B.y]] }; const cut = (k) => ({ kind: 'cut', shape: 'rect', pts: [[A.x - k * s, A.y - k * s], [B.x + k * s, B.y + k * s]] });
    t.eq([S.dropCovered([st], cut(0.4), s).length, S.dropCovered([{ ...st, whole: undefined }], cut(0.4), s).length, S.dropCovered([st], cut(2), s).length], [1, 0, 0], 'kept while its hexes stick out, gone when the box holds them');
  }, { ms: 90000 });

  // 26 Dec 2026 (Glinn's idea 2): the pipette
  area.quick('the pipette: a click on a floor takes its tile, edge, wall, height and blending; no floor: it stays in hand; Esc, its button, the right button and another tool put it away; in Texture the painted patch the eye sees; nothing on the map changes', async (t) => {
    await fresh(t, 'square'); const O = (k) => t.g(`(() => { const O = Play.ui.os; return ${k}; })()`); const cl = async (x, y, b) => { const p = await t.scr(x, y); await t.click(p.x, p.y, b); await t.sleep(120); }; const lit = () => t.g(`[document.body.classList.contains('os-dip'), !!document.querySelector('#pop .os-dip-btn.on')]`);
    t.handle('os.add', { mapId: id, items: [
      { kind: 'area', shape: 'rect', pts: [[12, 4], [18, 9]], tile: { rel: T('Checkerboard') }, edge: 'rock', mat: 'dark_stone_wall', level: -2, mixW: 0, mixU: 0.2, mixT: 0.1 },
      { kind: 'area', shape: 'round', pts: [[20, 4], [25, 9]], tile: { rel: 'Tiles/Gone from the library.png' }, edge: 'ledge', mat: 'stone_wall', level: 1, mixW: 1.5, mixU: 0, mixT: 0 },
      { kind: 'paint', shape: 'rect', pts: [[13, 5], [15, 7]], tile: { rel: T('Tall grass') }, mixW: 3, mixU: 1, mixT: 0 },
      { kind: 'paint', shape: 'rect', pts: [[27, 5], [28, 7]], tile: { rel: T('Meadow') }, mixW: 3, mixU: 1, mixT: 0 }] }); await t.settle();
    const items = JSON.stringify(M(t).os.items); await t.g(`(() => { const O = Play.ui.os; O.tool = 'round'; O.floor = { rel: ${JSON.stringify(T('Slate'))} }; O.level = 0; O.mixW = 1.5; O.mats.walls = 'stone_wall'; O.recentTiles = ['Slate', 'Meadow', 'Tall grass', 'Frozen lake'].map((n) => ({ rel: \`Tiles/Tablescape/\${n}.webp\` })); Play.openPop('oldschool'); })()`); await t.sleep(300);
    const h0 = await t.g(`document.querySelector('#pop').offsetHeight`); await t.clickSel('#pop .os-dip-btn'); t.eq(await lit(), [true, true], 'a click on its button: lit, the pointer is a pipette'); t.eq(await t.g(`document.querySelector('#pop').offsetHeight`), h0, 'the panel keeps its height');
    const over = async (x, y) => { const p = await t.scr(x, y); await t.mouse('mouseMove', p.x, p.y); await t.sleep(80); return t.g(`(() => { const e = document.querySelector('.os-preview .os-dipat'); return e && [e.tagName, +e.getAttribute('x'), +e.getAttribute('width')]; })()`); };
    await over(14, 6); await t.until(() => t.g(`!!document.querySelector('.os-preview .os-dipat')`), 3000, 'the outline of the floor under the pipette'); /* (the picture may still be in the making) */ t.eq(await over(14, 6), ['rect', 12, 6], 'over a floor: its outline'); t.eq(await over(30, 12), null, 'over none: nothing');
    await cl(30, 12); t.eq(await lit(), [true, true], 'no floor there: still in hand'); t.eq(await O('O.edge'), 'walls', 'and nothing taken');
    await cl(14, 6); t.eq(await lit(), [false, false], 'a click on a floor: put away');
    t.eq(await O('[O.floor.rel, O.edge, O.mats.rock, O.mats.walls, O.level, O.mixW, O.mixU, O.mixT, O.tool]'), [T('Checkerboard'), 'rock', 'dark_stone_wall', 'stone_wall', -2, 0, 0.2, 0.1, 'round'], 'its tile, edge, wall, height and blending; Round is in hand as before');
    t.eq(await t.g(`[document.querySelector('#pop .os-floors .tile.on').dataset.v, document.querySelector('#pop .os-prev .cap b').textContent, document.querySelector('#pop .os-edges .on').dataset.v]`), [T('Checkerboard'), 'Checkerboard', 'rock'], 'the panel shows them, the tile is among those used last');
    // a tile that is gone: the rest is taken
    await t.key('Y', ['shift']); t.eq(await lit(), [true, true], 'Shift Y takes it too'); await cl(22.5, 6.5); t.eq(await O('[O.floor.rel, O.edge, O.level, O.tool]'), [T('Checkerboard'), 'ledge', 1, 'round'], 'a tile that is gone: the one in hand stays, the rest is taken');
    // put away
    await t.key('Y', ['shift']); await t.key('Escape'); t.eq([await lit(), await t.tool(), await t.popTitle()], [[false, false], 'oldschool', 'Draw'], 'Esc puts it away and nothing else');
    await t.clickSel('#pop .os-dip-btn'); await t.clickSel('#pop .os-dip-btn'); t.eq(await lit(), [false, false], 'its button again');
    await t.clickSel('#pop .os-dip-btn'); await cl(14, 6, 'right'); t.eq(await lit(), [false, false], 'the right button'); t.eq(await O('O.edge'), 'ledge', 'which takes nothing');
    await t.clickSel('#pop .os-dip-btn'); await t.clickSel('#pop .os-tabs2 .tile[data-v="room"]'); await t.sleep(200); t.eq(await lit(), [false, false], 'another tool'); await t.key('Y', ['shift']); await t.g(`Play.setTool('select')`); t.eq((await lit())[0], false, 'out of Draw'); await t.g(`Play.setTool('oldschool')`);
    // a shape half drawn stays
    await t.g(`(() => { const O = Play.ui.os; O.tool = 'shape'; O.edge = 'walls'; Play.openPop('oldschool'); })()`); await t.sleep(200); await cl(12, 12); await cl(15, 12); await t.key('Y', ['shift']); await cl(17, 8); t.eq(await O('[O.edge, O.poly && O.poly.pts.length, O.tool]'), ['rock', 2, 'shape'], 'a shape half drawn goes on, now of rock'); await t.key('Escape');
    // Texture: the patch, then the floor beside it, and only their tile and blending
    await t.g(`(() => { const O = Play.ui.os; O.tex = true; O.texShape = 'fill'; O.fillWhat = 'tile'; O.tool = 'floor'; O.level = 0; O.edge = 'walls'; Play.openPop('oldschool'); })()`); await t.sleep(200); await t.clickSel('#pop .os-dip-btn');
    t.eq(await over(14, 6), ['rect', 13, 2], 'in Texture the painted patch is what is outlined'); await cl(14, 6); t.eq(await O('[O.floor.rel, O.mixW, O.mixU, O.edge, O.level, O.tool]'), [T('Tall grass'), 3, 1, 'walls', 0, 'floor'], 'its tile and blending, no edge and no height');
    await t.clickSel('#pop .os-dip-btn'); await cl(17, 8); t.eq(await O('O.floor.rel'), T('Checkerboard'), 'beside it the floor\'s'); await t.clickSel('#pop .os-dip-btn'); await cl(27.5, 6); t.eq([await lit(), await O('O.floor.rel')], [[true, true], T('Checkerboard')], 'a patch on no floor does not show, nor is it taken');
    await t.g(`(() => { const O = Play.ui.os; O.texShape = 'erase'; O.tool = 'room'; Play.openPop('oldschool'); })()`); await t.sleep(150); t.eq([(await lit())[0], await t.count('#pop .os-dip-btn')], [false, 0], 'with Erase there is none');
    t.eq(JSON.stringify(M(t).os.items), items, 'the drawing is as it was');
  }, { ms: 90000 });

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

  area.quick('Meadow, Sandy floor, Lava field, Cable nest and Cable wreckage become hexes with the grid, also in the hand, and squares again', async (t) => {
    await fresh(t, 'square');
    const five = ['Meadow', 'Sandy floor', 'Lava field', 'Cable nest', 'Cable wreckage'];
    t.handle('os.add', { mapId: id, items: [...five, 'Slate'].map((n, i) => ({ kind: 'area', shape: 'rect', pts: [[2 + i * 4, 2], [5 + i * 4, 5]], tile: { rel: T(n) }, edge: 'walls', mat: 'stone_wall', level: 0 })) }); await t.settle();
    const names = () => M(t).os.items.map((x) => x.tile.rel.split('/').pop().replace('.webp', '')); const inHand = () => t.g('Play.ui.os.floor.rel');
    await t.g(`Play.ui.os.floor = { rel: ${JSON.stringify(T('Meadow'))} }`);
    await t.cmd('grid.update', { type: 'hex-pointy' }); await t.settle();
    t.eq(names(), [...five, 'Slate'].map((n) => `${n} hexes`), 'all six change');
    await t.until(async () => (await inHand()) === T('Meadow hexes'), 4000, 'the one in hand too');
    await t.cmd('grid.update', { type: 'square' }); await t.settle();
    t.eq(names(), [...five, 'Slate'], 'on squares all are square');
    await t.cmd('grid.update', { type: 'hex-pointy' }); await t.settle();
    t.eq(names(), [...five, 'Slate'].map((n) => `${n} hexes`), 'and hexes again');
  }, { ms: 60000 });

  // 27 Dec 2026 (Glinn's test round)
  area.quick('the row of floors holds only those of the map\'s kind of grid, whatever it held before; one of the other kind picked from More stays in hand on this map, not on the next', async (t) => {
    const row = () => t.g(`[...document.querySelectorAll('#pop .os-floors .tile[data-v]')].map((b) => b.dataset.v.split('/').pop().replace('.webp', ''))`); const inHand = () => t.g("Play.ui.os.floor.rel.split('/').pop().replace('.webp', '')");
    const isHex = (n) => / hexes$/.test(n) || n === 'Tall grass';
    await fresh(t, 'hex-pointy');
    // (a row as it was kept by the version before: square floors on hexes, and as the other row too)
    await t.g(`(() => { const O = Play.ui.os; const r = (n) => ({ rel: 'Tiles/Tablescape/' + n + '.webp' }); O.recentTiles = ['Slate', 'Meadow', 'Tall grass', 'Hull panels'].map(r); O.otherTiles = ['Slate hexes', 'Checkerboard'].map(r); O.floor = r('Slate'); })()`);
    await fresh(t, 'hex-flat'); await t.until(async () => (await inHand()) === 'Slate hexes', 4000, 'the floor in hand is one of hexes');
    { const r = await row(); t.ok(r.length === 4 && r.every(isHex) && r.includes('Slate hexes') && r.includes('Meadow hexes'), 'four floors, all for hexes', r); }
    await fresh(t, 'square'); await t.until(async () => (await inHand()) === 'Slate', 4000, 'on squares a square one');
    { const r = await row(); t.ok(r.length === 4 && !r.some((n) => / hexes$/.test(n)) && r.includes('Checkerboard') && new Set(r).size === 4, 'and no hexes in the row', r); }
    await fresh(t, 'hex-pointy'); await t.sleep(200); t.ok((await row()).every(isHex), 'back on hexes too', await row());
    await t.g(`(() => { Play.ui.os.floor = { rel: ${JSON.stringify(T('Checkerboard'))} }; Play.openPop('oldschool'); })()`); await t.cmd('grid.update', { ox: 0.01 }); await t.sleep(300);
    t.eq([await inHand(), (await row()).includes('Checkerboard')], ['Checkerboard', true], 'one picked on purpose stays in hand and shows');
    await t.g(`(() => { Play.ui.os.floor = { rel: ${JSON.stringify(T('Slate hexes'))} }; Play.openPop('oldschool'); })()`); await t.sleep(200); t.ok((await row()).every(isHex), 'and is gone from the row with the next pick', await row());
  }, { ms: 90000 });

  area.quick('a door shows that it can be taken and is held: an open hand and a light over it, a closed one while it is dragged; away from it, with another tool and after Esc no hand', async (t) => {
    await fresh(t, 'hex-pointy'); t.handle('os.add', { mapId: id, item: { kind: 'area', shape: 'rect', pts: box(2, 2.5, 12, 7.5), tile: { rel: T('Slate hexes') }, edge: 'walls', mat: 'stone_wall', level: 0 } }); await t.settle(); await pick(t, 'door');
    await click(t, 5, 2.5); await t.until(() => M(t).os.doors.length === 1, 4000, 'a door');
    const now = () => t.g(`[getComputedStyle(document.getElementById('viewport')).cursor, document.querySelectorAll('.os-preview .os-doorglow').length]`); const go = async (a, b, more) => { const p = await at(t, a, b); await t.mouse('mouseMove', p.x, p.y, 'left', more); await t.sleep(80); };
    await go(5, 5); const bare = await now(); t.ok(!/grab/.test(bare[0]) && !bare[1], 'in the room: no hand', bare);
    await go(5, 2.55); t.eq(await now(), ['grab', 1], 'over the door: an open hand, the door lit');
    const p = await at(t, 5, 2.55); await t.mouse('mouseDown', p.x, p.y, 'left'); await t.sleep(80); t.eq(await now(), ['grabbing', 1], 'pressed: a closed hand');
    const held = { modifiers: ['leftButtonDown'] }; await go(8, 2.6, held); t.eq(await now(), ['grabbing', 1], 'dragged: still'); await go(7, 5, held); t.eq(await now(), ['grabbing', 1], 'and away from the wall');
    await t.cmd('grid.update', { opacity: 0.6 }); await t.sleep(200); t.eq(await now(), ['grabbing', 1], 'a change elsewhere: still held');
    await go(8, 2.6, held); const q = await at(t, 8, 2.6); await t.mouse('mouseUp', q.x, q.y, 'left'); await t.settle(); t.ok((await now())[0] !== 'grabbing', 'let go: no closed hand');
    await go(5, 2.55); t.ok(!/grab/.test((await now())[0]), 'where it was there is none'); await go(8, 2.55); t.eq(await now(), ['grab', 1], 'where it is now there is');
    // the mouse at rest: a change elsewhere, Alt (which would erase) and a pan
    await t.cmd('grid.update', { opacity: 0.5 }); await t.sleep(300); t.eq(await now(), ['grab', 1], 'a change elsewhere leaves the hand');
    const alt = (k, on) => t.g(`window.dispatchEvent(new KeyboardEvent('${k}', { key: 'Alt', altKey: ${on}, bubbles: true }))`); await alt('keydown', true); t.ok(!/grab/.test((await now())[0]), 'Alt: it would go, no hand'); await alt('keyup', false); t.eq(await now(), ['grab', 1], 'Alt let go: the hand again');
    t.eq(await t.g(`(() => { document.body.classList.add('panning'); const c = getComputedStyle(document.getElementById('viewport')).cursor; document.body.classList.remove('panning'); return c; })()`), 'grabbing', 'the view dragged from there: a closed hand');
    await pick(t, 'room'); await go(8, 2.6); t.ok(!/grab/.test((await now())[0]), 'Box in hand: no hand');
  }, { ms: 60000 });

  for (const type of ['hex-pointy', 'hex-flat']) area.quick(`${type === 'hex-flat' ? 'hex columns' : 'hex rows'}: where two floors meet at a faded rim the line between them follows the hexes, also beyond the floors; a map without whole hexes is painted as before`, async (t) => {
    await fresh(t, type);
    const it = (o, n) => ({ kind: 'area', tile: { rel: T(n) }, edge: 'fade', level: 0, mixW: 0, whole: true, ...o });
    t.handle('os.add', { mapId: id, items: [it({ shape: 'rect', pts: box(1, 2.5, 15, 9.5) }, 'Snowfield hexes'), it({ shape: 'brush', pts: [P(6, 4), P(8, 4.1), P(10, 4)], r: 1.5 * s }, 'Meadow hexes')] }); await t.settle(); const m = await baked(t);
    // the hexes of the rim's strip, eight places in each: one floor in a hex, and the meadow only over its own hexes
    const cells = []; const g0 = m.grid; for (const b of [1, 2]) for (let a = 3; a <= 13; a++) { const [x, y] = P(a + (b % 2 ? 0.5 : 0) + 0.01, b); const h = Geom.hexAt(g0, x, y); const c = Geom.hexCenter(g0, h.q, h.r); cells.push([a, b, c.x, c.y]); }
    const got = await t.g(`(async () => { const b = ${JSON.stringify({ x: m.bg.x, y: m.bg.y, scale: m.bg.scale, path: m.bg.path })}; const im = new Image(); im.src = UI.pathToUrl(b.path); await im.decode(); const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
      return ${JSON.stringify(cells)}.map(([a, bb, x, y]) => { let green = 0; let white = 0; for (let i = 0; i < 12; i++) { const w = (i / 6) * Math.PI; const d = g.getImageData(Math.round((x + Math.cos(w) * ${0.4 * s} - b.x) / b.scale) - 1, Math.round((y + Math.sin(w) * ${0.4 * s} - b.y) / b.scale) - 1, 3, 3).data; let r = 0, gr = 0, bl = 0, al = 0; for (let k = 0; k < d.length; k += 4) { r += d[k]; gr += d[k + 1]; bl += d[k + 2]; al += d[k + 3]; } if (al < 9 * 70 || r + gr + bl < 9 * 45) continue; if (bl < (r + gr) * 0.45) green++; else white++; } return [a, bb, green, white]; }); })()`);
    const seen = got.filter((c) => c[2] + c[3] >= 3); t.ok(seen.length >= 12, 'enough of the strip can be seen', got);
    const mixed = seen.filter((c) => Math.min(c[2], c[3]) > 0); t.eq(mixed, [], 'no hex of the strip shows two floors');
    t.ok(seen.some((c) => c[2] > 6) && seen.some((c) => c[3] > 6), 'both floors go on into it', seen); t.ok(!seen.some((c) => c[2] > c[3] && (c[0] < 4 || c[0] > 12)), 'the meadow only above its own hexes', seen);
    const halo = (list) => t.g(`Oldschool.wholeOf(${JSON.stringify({ os: { ...m.os, items: list }, grid: m.grid })}).items.flatMap((x) => (x.halo || []).map((h) => h.tile.rel.split('/').pop().replace('.webp', '')))`); const at0 = (it2, k) => ({ ...it2, id: `k${k}` });
    { // what is erased later leaves nothing in the strip, whichever was drawn first; a room with walls stays out of it
      const A = at0(it({ shape: 'rect', pts: box(1, 2.5, 7, 9.5) }, 'Snowfield hexes'), 1); const B = at0(it({ shape: 'rect', pts: box(7, 2.5, 13, 9.5) }, 'Meadow hexes'), 2); const cut = (a, b) => ({ id: 'k3', kind: 'cut', shape: 'rect', pts: box(a, 0, b, 12), whole: true });
      t.eq([...new Set(await halo([A, B]))].sort(), ['Meadow hexes', 'Snowfield hexes'], 'side by side: each goes on over its own hexes');
      t.ok(!(await halo([A, B, cut(0, 7.5)])).includes('Snowfield hexes'), 'the snow erased: none in the strip'); t.ok(!(await halo([B, A, cut(0, 7.5)])).includes('Snowfield hexes'), 'nor when it was drawn last');
      t.eq([...new Set(await halo([B, A, cut(0, 7.5)]))], ['Meadow hexes'], 'the meadow goes on there instead');
      t.eq(await halo([{ ...A, edge: 'walls', mat: 'stone_wall' }, { ...B, pts: box(8, 2.5, 13, 9.5) }]), [], 'a room with walls beside it: nothing of it outside its walls');
    }
    { // as far from two floors: the same one's for both, so the row between them is not cut
      const o = await t.g(`Oldschool.wholeOf(${JSON.stringify({ os: { ...m.os, items: [at0(it({ shape: 'rect', pts: box(0, 0.5, 12, 4.5) }, 'Meadow hexes'), 1), at0(it({ shape: 'rect', pts: box(0, 5.5, 12, 9.5) }, 'Snowfield hexes'), 2)] }, grid: m.grid })}).items.filter((x) => x.kind === 'area').map((x) => (x.halo || []).map((h) => ({ pts: h.pts, rings: h.rings })))`);
      const [px, py] = P(5.25, 5); const hx = Geom.hexAt(m.grid, px, py); const c = Geom.hexCenter(m.grid, hx.q, hx.r); const over = o.map((l) => l.some((h) => inRings(h, c.x, c.y))); t.eq(over.filter(Boolean).length, 1, 'one of the two gives the row between them away', o);
    }
    { // a stroke on a large faded floor makes only the sharp tiles near it anew
      const big = at0(it({ shape: 'rect', pts: box(-8, -2, 40, 38) }, 'Meadow hexes'), 1); const s0 = at0(it({ shape: 'brush', pts: [P(6, 6), P(7, 6)], r: 1.5 * s }, 'Snowfield hexes'), 2); const s1 = at0(it({ shape: 'brush', pts: [P(12, 8), P(13, 8)], r: 1.5 * s }, 'Snowfield hexes'), 3);
      const keys = (items) => t.g(`(() => { const was = Oldschool.noSharp; Oldschool.noSharp = false; Oldschool.setSharp(0); Oldschool.setSharp(120); try { return Oldschool.tileKeysOf(${JSON.stringify({ ...m, bg: null, os: { ...m.os, items } })}, []); } finally { Oldschool.setSharp(0); Oldschool.noSharp = was; } })()`);
      const a = await keys([big, s0]); const b = await keys([big, s0, s1]); const A = new Set(Object.values((a && a.keys) || {})); const fresh2 = Object.values((b && b.keys) || {}).filter((x) => !A.has(x)).length; t.ok(A.size > 12 && fresh2 > 0 && fresh2 <= 9, 'a few of its sharp tiles, not all', [A.size, fresh2]);
    }
    const pieces = (list) => t.g(`(() => { const o = Oldschool.wholeOf(${JSON.stringify({ os: { ...m.os, items: list }, grid: m.grid })}).items; return [o.length, o.filter((x) => x.halo).length]; })()`);
    t.eq(await pieces(m.os.items.map(({ whole, ...x }) => x)), [2, 0], 'without whole hexes nothing is added'); t.ok((await pieces(m.os.items))[1] >= 1, 'with them the strip is');
  }, { ms: 90000 });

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
    t.ok(first.includes('Tall grass') && !first.includes('Meadow') && !first.includes('Slate') && !first.includes('Checkerboard'), 'then those without blocks, no square ones', first);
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

  // (26 Dec 2026, Glinn's list) the size beside the pointer and walls in one go
  for (const type of ['hex-pointy', 'hex-flat']) area.quick(`${type === 'hex-flat' ? 'hex columns' : 'hex rows'}: the size beside the pointer counts hexes and rows, across by down as they lie on the screen; walls corner by corner`, async (t) => {
    await fresh(t, type); const chip = () => t.g("(() => { const e = document.querySelector('.os-size'); return e && !e.hidden ? e.textContent : null; })()");
    const seen = async (a, b, up = true) => { const p = await at(t, ...a); const q = await at(t, ...b); await t.mouse('mouseMove', p.x, p.y); await t.mouse('mouseDown', p.x, p.y); for (let i = 1; i <= 5; i++) await t.mouse('mouseMove', p.x + ((q.x - p.x) * i) / 5, p.y + ((q.y - p.y) * i) / 5, 'left', { modifiers: ['leftButtonDown'] }); const r = await chip(); if (up) await t.mouse('mouseUp', q.x, q.y); await t.sleep(150); return r; };
    const say = (a, b) => (flat ? `${b} × ${a}` : `${a} × ${b}`);
    t.eq(await seen([2.1, 2.4], [7.6, 6.7]), say(5.5, 4), 'five and a half hexes by four rows');
    t.eq(await seen([2.1, 8.4], [5.1, 8.6]), say(3, 1), 'along a line: one row');
    await pick(t, 'wall'); t.eq(await seen([9, 2.5], [13, 2.5]), '4', 'a wall along the rows: hexes'); t.eq(await seen([14, 2.5], [14, 7.5]), '5', 'across them: rows');
    await t.until(() => M(t).os.items.length === 4, 4000, 'four things');
    for (const q of [[9, 4.5], [12, 4.5], [12.5, 7.5]]) await click(t, ...q); await click(t, 9, 4.5); await t.until(() => M(t).os.items.length === 5, 4000, 'a ring of three');
    near(t, M(t).os.items[4].pts, [P(9, 4.5), P(12, 4.5), P(12.5, 7.5), P(9, 4.5)], 'its corners on the hexes'); await pick(t, 'room');
  }, { ms: 60000 });
};
