// Tokens and areas on a grid of hexes (4.1): Large takes 3 hexes, Huge 7, Gargantuan 12; a round area starts on a hex's
// middle or on a corner, whichever is nearer. Drawing on hexes is the area hexdraw.
'use strict';
const Geom = require('../../renderer/geom');

module.exports = (area) => {
  area.title('Tokens and areas on hexes');
  area.before(async (K) => { await K.openDemo(); });
  let id = null;
  const M = (t) => t.store.map(id);
  const tok = (t, k) => M(t).layers.find((l) => l.id === k);
  const near = (a, b, e = 0.004) => Math.abs(a.x - b.x) < e && Math.abs(a.y - b.y) < e;
  const fresh = async (t, type) => {
    id = await t.newMap(`Hexes ${type}`);
    t.handle('grid.update', { mapId: id, type, show: true }); await t.settle();
    await t.until(() => t.g(`Play.state().map.id === ${JSON.stringify(id)} && Play.state().map.grid.type === ${JSON.stringify(type)}`), 5000, 'the map with its grid');
    t.gm().webContents.focus(); await t.g(`Play.closePop(); Play.setTool('select')`); await t.sleep(200);
    return M(t).grid;
  };
  const gone = async (t) => { t.handle('map.remove', { id }); await t.settle(); };
  // a token on its own place, a hexes along and b across from the middle of the screen
  const add = (t, size, a = 0, b = 0) => {
    const g = M(t).grid; const c = add.c; const at = Geom.snap(g, c.x + a * g.size, c.y + b * g.size, size);
    return t.handle('layer.add', { mapId: id, path: t.pic('tokens', /Goblin/i), role: 'token', x: at.x, y: at.y, size }).selected;
  };
  const middle = async (t) => { add.c = await t.g('Play.view().toMap(innerWidth * 0.5, innerHeight * 0.45)'); };
  const shown = (t, k) => t.until(() => t.rect(`.sv-token[data-id="${k}"]`), 3000, 'the token on the GM screen');
  const held = async (t, a, b) => {
    await t.mouse('mouseMove', a.x, a.y); await t.mouse('mouseDown', a.x, a.y);
    for (let i = 1; i <= 6; i++) await t.mouse('mouseMove', a.x + ((b.x - a.x) * i) / 6, a.y + ((b.y - a.y) * i) / 6, 'left', { modifiers: ['leftButtonDown'] });
    await t.sleep(200);
  };
  const N = { 1: 1, 2: 3, 3: 7, 4: 12 };

  for (const type of ['hex-pointy', 'hex-flat']) {
    const word = type === 'hex-flat' ? 'hex columns' : 'hex rows';
    area.quick(`${word}: a dragged token of every size lands on its own hexes, which show with the distance; an arrow key goes one hex on`, async (t) => {
      const g = await fresh(t, type); await middle(t);
      try {
        for (const size of [1, 2, 3, 4]) {
          const k = add(t, size); await shown(t, k); await t.settle(); await t.sleep(250);
          const a = { ...tok(t, k) }; const p = await t.scr(a.x, a.y); const q = await t.scr(a.x + 2.1 * g.size, a.y + 1.6 * g.size);
          await held(t, p, q);
          const land = await t.g(`(() => { const e = document.querySelector('.land-square.hexes'); return e && e.style.display !== 'none' ? { text: e.textContent, d: (e.querySelector('path') || { getAttribute: () => '' }).getAttribute('d') } : null; })()`);
          await t.mouse('mouseUp', q.x, q.y); await t.sleep(250); await t.settle();
          const z = tok(t, k); const on = Geom.snap(g, z.x, z.y, size);
          t.ok(!near(z, a) && near(z, on), `size ${size}: on its place`, { z: [z.x, z.y], on });
          t.eq(Geom.hexesOf(g, z.x, z.y, size).length, N[size], `size ${size}: its hexes`);
          t.ok(land && land.d && land.text.includes(String(Geom.hexSteps(g, a, z) * Geom.unit().cell)), `size ${size}: the hexes show, with the distance`, { land, steps: Geom.hexSteps(g, a, z) });
          await t.key('Escape'); await t.g(`Play.closePop()`);
          const r = await t.rect(`.sv-token[data-id="${k}"]`); await t.click(r.cx, r.cy); await t.sleep(250);
          for (const [key, ax, ay] of [['Right', 1, 0], ['Down', 0, 1], ['Left', -1, 0], ['Up', 0, -1]]) {
            const was = { ...tok(t, k) }; const want = Geom.hexStep(g, was, ax, ay, size);
            await t.key(key); await t.until(() => near(tok(t, k), want), 2500, `size ${size}: ${key} one hex on`);
          }
          t.handle('layer.remove', { mapId: id, id: k }); await t.settle();
        }
      } finally { await gone(t); }
    });
  }

  area.quick('two picked tokens of different sizes keep their shape: a drag and an arrow move both by the same hexes', async (t) => {
    const g = await fresh(t, 'hex-pointy'); await middle(t);
    try {
      const a = add(t, 2, -3, -2); const b = add(t, 1, -3, 3); await shown(t, a); await shown(t, b); await t.settle(); await t.sleep(250);
      const A = { ...tok(t, a) }; const B = { ...tok(t, b) };
      const ra = await t.rect(`.sv-token[data-id="${a}"]`); const rb = await t.rect(`.sv-token[data-id="${b}"]`);
      await t.click(ra.cx, ra.cy); await t.key('Escape'); await t.click(ra.cx, ra.cy); await t.click(rb.cx, rb.cy, 'left', ['shift']);
      await t.until(() => t.g(`document.querySelectorAll('.sv-token.is-selected').length === 2`), 3000, 'both picked');
      const to = await t.scr(A.x + 1.4 * g.size, A.y + 0.7 * g.size); const by = await t.scr(A.x, A.y);
      await t.drag({ x: by.x, y: by.y }, { x: to.x, y: to.y });
      await t.until(() => !near(tok(t, a), A) && !near(tok(t, b), B), 3000, 'both moved');
      const same = () => near({ x: tok(t, a).x - A.x, y: tok(t, a).y - A.y }, { x: tok(t, b).x - B.x, y: tok(t, b).y - B.y }, 0.01);
      const placed = () => near(tok(t, a), Geom.snap(g, tok(t, a).x, tok(t, a).y, 2)) && near(tok(t, b), Geom.snap(g, tok(t, b).x, tok(t, b).y, 1));
      t.ok(same() && placed(), 'the drag: the same way, both on their places', [tok(t, a).x - A.x, tok(t, a).y - A.y, tok(t, b).x - B.x, tok(t, b).y - B.y]);
      const y0 = tok(t, a).y; await t.key('Down');
      await t.until(() => tok(t, a).y > y0 + 0.5 * g.size, 3000, 'an arrow'); await t.settle();
      t.ok(same() && placed(), 'the arrow: the same way, both on their places');
    } finally { await gone(t); }
  });

  area.quick('Enlarged takes three hexes beside its own and goes back; a wall keeps it on its side; a copy lies beside the first', async (t) => {
    const g = await fresh(t, 'hex-pointy'); await middle(t);
    try {
      const k = add(t, 1); const a = { ...tok(t, k) };
      t.handle('layer.update', { mapId: id, id: k, cond: ['Enlarged'] });
      let z = tok(t, k); const has = (l) => Geom.hexesOf(g, l.x, l.y, l.size).some((c) => near(Geom.hexCenter(g, c.q, c.r), a));
      t.ok(z.size === 2 && near(z, Geom.snap(g, z.x, z.y, 2)) && has(z), 'Large on a corner of its own hex', [z.size, z.x, z.y]);
      t.handle('layer.update', { mapId: id, id: k, cond: [] });
      t.ok(tok(t, k).size === 1 && near(tok(t, k), a), 'off: its own hex again');
      const x = a.x + 0.5 * g.size; t.handle('wall.add', { mapId: id, segs: [[x, a.y - 5 * g.size, x, a.y + 5 * g.size]] });
      t.handle('layer.update', { mapId: id, id: k, cond: ['Enlarged'] }); z = tok(t, k);
      t.ok(z.size === 2 && z.x < x - 0.01 && Geom.hexesOf(g, z.x, z.y, 2).every((c) => Geom.hexCenter(g, c.q, c.r).x < x), 'a wall on its right: all three hexes left of it', [z.x, x]);
      t.handle('layer.update', { mapId: id, id: k, cond: [] });
      const h = add(t, 3, -4, 3); const n0 = M(t).layers.length; await shown(t, h);
      await t.g(`Play.closePop()`); const r = await t.rect(`.sv-token[data-id="${h}"]`); await t.click(r.cx, r.cy); await t.sleep(250); await t.key('D', ['control']);
      await t.until(() => M(t).layers.length === n0 + 1, 3000, 'the copy');
      const c = M(t).layers[M(t).layers.length - 1]; const H = tok(t, h); const K = (l) => Geom.hexesOf(g, l.x, l.y, l.size).map((v) => `${v.q},${v.r}`);
      t.ok(near(c, Geom.snap(g, c.x, c.y, 3)) && !K(c).some((v) => K(H).includes(v)), 'the copy on its own seven hexes', [K(H), K(c)]);
    } finally { await gone(t); }
  });

  area.quick('a round area starts on a hex\'s middle or on a corner, whichever is nearer, and marks alike on every side', async (t) => {
    const g = await fresh(t, 'hex-pointy'); await middle(t);
    const was = await t.g(`JSON.stringify({ n: Play.ui.spell.name, s: Play.ui.spell.shape, z: Play.ui.spell.size })`);
    try {
      const m = Geom.snap(g, add.c.x, add.c.y, 1); const c = Geom.snap(g, m.x + 0.1, m.y - g.size, 2);
      await t.g(`Object.assign(Play.ui.spell, { shape: 'sphere', size: 3 * Geom.unit().cell }); Play.setTool('spell'); Play.closePop()`); await t.sleep(200);
      for (const [name, at, n] of [['middle', m, 37], ['corner', c, 30]]) {
        const before = M(t).spells.length; const p = await t.scr(at.x + 0.08 * g.size, at.y + 0.06 * g.size);
        await t.click(p.x, p.y); await t.until(() => M(t).spells.length === before + 1, 3000, `an area on the ${name}`);
        const sp = M(t).spells[before]; t.ok(near(sp, at, 0.01), `on the ${name}`, [sp.x, sp.y, at]);
        t.eq(Geom.affected(g, Geom.template(g, sp)).length, n, `the hexes round a ${name}`);
        t.handle('spell.remove', { mapId: id, id: sp.id }); await t.key('Escape'); await t.sleep(200); await t.g(`Play.setTool('spell'); Play.closePop()`); await t.sleep(200); // (a press beside a placed area would take hold of it)
      }
    } finally { await t.g(`(() => { const w = ${was}; Object.assign(Play.ui.spell, { name: w.n, shape: w.s, size: w.z }); Play.setTool('select'); })()`); await gone(t); }
  });

  area.quick('hexes, the maths: an area marks alike from every hex and however the map is turned; the arrows go four straight ways at every tilt', async (t) => {
    const r3 = (v) => Math.round(v * 1000) / 1000; const C = Geom.unit().cell; const bad = [];
    for (const type of ['hex-pointy', 'hex-flat']) {
      for (const shape of ['line', 'cone', 'cube', 'sphere']) for (let angle = 0; angle < 360; angle += 30) {
        const n = new Set(); for (let i = 0; i < 4; i++) { const g = { type, size: 1, angle: 90 * i, ox: 0.13 * i, oy: 0.31 * i }; const m = Geom.snap(g, 9 + i, 7, 1); n.add(Geom.affected(g, Geom.template(g, { shape, x: r3(m.x), y: r3(m.y), angle: angle + 90 * i, size: 6 * C, width: C })).length); }
        if (n.size > 1 || n.has(0)) bad.push([type, shape, angle, [...n]]);
      }
      for (let tilt = -45; tilt <= 90; tilt += 15) for (const size of [1, 2]) for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const g = { type, size: 1, angle: tilt, ox: 0.2, oy: 0.1 }; const p = Geom.snap(g, 9, 9, size); let z = p; for (let i = 0; i < 6; i++) z = Geom.hexStep(g, z, ax, ay, size);
        const on = (z.x - p.x) * ax + (z.y - p.y) * ay; const off = Math.abs((z.x - p.x) * ay) + Math.abs((z.y - p.y) * ax);
        if (!(on > 4.5 && off < on * 0.3)) bad.push([type, tilt, size, ax, ay, on, off]);
      }
    }
    t.eq(bad, [], 'none differs');
  });

  area.quick('a big token sent to another floor stands on its hexes there, and an Undo puts it back where it stood; many rounds on the way leave it on its hex', async (t) => {
    const g = await fresh(t, 'hex-pointy'); await middle(t); let b = null;
    try {
      const k = add(t, 2); const old = add(t, 4, -4, 3); const mid = Geom.snap(g, tok(t, old).x, tok(t, old).y, 1);
      t.handle('layer.update', { mapId: id, id: old, x: mid.x, y: mid.y }); // (a map from before 4.1: a big one on a hex's middle)
      const at = [k, old].map((x) => [tok(t, x).x, tok(t, x).y]);
      b = t.handle('floor.add', { dir: 'above' }).id; t.handle('edit.open', { id }); await t.settle();
      t.handle('grid.update', { mapId: b, type: 'hex-pointy', ox: 0.5 * g.size, oy: 0.3 * g.size }); await t.settle();
      const r = t.handle('token.floor', { ids: [k, old], from: id, to: b }); const G = t.store.map(b).grid; const up = t.store.map(b).layers.filter((l) => l.role === 'token');
      t.ok(up.length === 2 && up.every((l) => near(l, Geom.snap(G, l.x, l.y, l.size))), 'both on their places there', up.map((l) => [l.size, l.x, l.y]));
      t.handle(r.undo.type, r.undo.payload);
      t.ok([k, old].every((x, i) => tok(t, x) && near(tok(t, x), { x: at[i][0], y: at[i][1] }, 0.001)), 'the Undo: each where it stood', [at, [k, old].map((x) => tok(t, x) && [tok(t, x).x, tok(t, x).y])]);
      t.handle('map.remove', { id: b }); b = null;
      const one = await t.newMap('Hexes, on the way'); const was = id; id = one; t.handle('map.remove', { id: was });
      t.handle('grid.update', { mapId: id, type: 'hex-pointy' }); await t.settle(); const j = add(t, 1);
      t.handle('travel.set', { mapId: id, dir: 'n', sq: 9 }); M(t).travel.fight = true;
      for (let i = 0; i < 20; i++) t.handle('round.next', { mapId: id, turns: true });
      const l = tok(t, j); t.ok(near(l, Geom.snap(M(t).grid, l.x, l.y, 1), 0.0015), 'after 20 rounds: on a hex', [l.x, l.y]);
    } finally { if (b) t.handle('map.remove', { id: b }); await gone(t); }
  });

  area.quick('the party goes to free hexes, none on a big token\'s; a round of a fight on a travelling map keeps the tokens on their hexes', async (t) => {
    const g = await fresh(t, 'hex-pointy'); await middle(t);
    try {
      const big = { ...Geom.snap(g, add.c.x, add.c.y, 4), size: 4 };
      const free = Geom.hexFree(g, big, 1, [big], 5); const own = Geom.hexesOf(g, big.x, big.y, 4).map((c) => `${c.q},${c.r}`);
      t.ok(free.length === 5 && free.every((p) => { const h = Geom.hexAt(g, p.x, p.y); return !own.includes(`${h.q},${h.r}`); }), 'five free hexes beside it', free);
      const Travel = require('../../renderer/travel'); const k = add(t, 1, 0, 0);
      for (const dir of ['e', 'n']) for (const sq of [1, 5, 6]) {
        t.handle('travel.set', { mapId: id, dir, sq }); const m = M(t); if (!m.travel) { t.ok(false, 'a travelling map', m.travel); break; }
        const p0 = Travel.pos(m.travel); m.travel.fight = true; t.handle('round.next', { mapId: id, turns: true });
        const p1 = Travel.rest(M(t).travel) || Travel.pos(M(t).travel); const l = tok(t, k);
        const at = { x: l.x - (p1[0] - p0[0]) * g.size, y: l.y - (p1[1] - p0[1]) * g.size };
        t.ok(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 0.5 && near(at, Geom.snap(g, at.x, at.y, 1), 0.01), `${dir}, ${sq} a round: still on a hex`, [p0, p1, at]);
      }
    } finally { await gone(t); }
  });

  // (26 Dec 2026) an aura counts hexes from the token's own; three or four on one hex stay in it
  area.quick('an aura of 15 ft: 37 hexes round a Medium token, 48 round a Large one; what is drawn, marked and clicked is the same; it goes along hex by hex', async (t) => {
    for (const type of ['hex-pointy', 'hex-flat']) {
      const g = await fresh(t, type); await middle(t);
      try {
        for (const [size, n] of [[1, 37], [2, 48], [3, 61], [4, 75]]) {
          const k = add(t, size); await shown(t, k); const l = { ...tok(t, k) };
          t.handle('spell.add', { mapId: id, name: 'Aura', shape: 'aura', size: 3 * Geom.unit().cell, skin: 'radiant', mode: 'stay', squares: 'only', x: l.x, y: l.y, attachTo: k }); await t.settle();
          const sp = M(t).spells[M(t).spells.length - 1]; const look = () => t.g(`(() => { const v = Play.view(); const s = v.map.spells.find((x) => x.id === ${JSON.stringify(sp.id)}); const e = v.spellGeom(s); return { keys: e.cells.map((c) => c.key).sort(), side: e.tpl.loop.length / 2, all: e.cells.every((c) => v.spellAt(c.cx, c.cy) === s.id) }; })()`);
          await t.until(() => t.g(`Play.view().map.spells.some((s) => s.id === ${JSON.stringify(sp.id)})`), 3000, 'the aura on the GM screen');
          const own = Geom.hexesOf(g, l.x, l.y, size); const c0 = own[0]; const want = [];
          for (let q = -9; q <= 9; q++) for (let r = -9; r <= 9; r++) if (own.some((o) => { const a = c0.q + q - o.q; const b = c0.r + r - o.r; return Math.max(Math.abs(a), Math.abs(b), Math.abs(a + b)) <= 3; })) want.push(`${c0.q + q},${c0.r + r}`);
          const a = await look(); t.eq(want.length, n, `${type}, size ${size}: that many hexes are three steps away or nearer`); t.eq(a.keys, want.sort(), `size ${size}: the marked ones are those`);
          t.ok(a.all && a.side === Geom.hexOutline(g, a.keys.map((s) => ({ q: Number(s.split(',')[0]), r: Number(s.split(',')[1]) }))).length / 4, `size ${size}: a click in any of them takes it, and its line goes round them all`, a.side);
          if (size === 1) { // off the middle of its hex: the same hexes; on the next hex: one on
            t.handle('layer.update', { mapId: id, id: k, x: l.x + 0.3 * g.size, y: l.y }); await t.settle(); await t.sleep(350); t.eq((await look()).keys, a.keys, 'between places: counted from the hex it stands on');
            const z = Geom.hexStep(g, l, 1, 0, 1); t.handle('layer.update', { mapId: id, id: k, x: z.x, y: z.y }); await t.settle(); await t.sleep(350); const b = await look(); t.ok(b.keys.length === n && b.keys.filter((x) => !a.keys.includes(x)).length === 7, 'one hex on: seven new ones', b.keys);
          }
          t.handle('spell.remove', { mapId: id, id: sp.id }); t.handle('layer.remove', { mapId: id, id: k }); await t.settle();
        }
      } finally { await gone(t); }
    }
  });

  area.quick('two, three and four tokens on one hex lie in it, each to be seen and picked, on rows, columns and a tilted grid', async (t) => {
    for (const [type, angle] of [['hex-pointy', 0], ['hex-flat', 0], ['hex-pointy', 20]]) {
      await fresh(t, type); t.handle('grid.update', { mapId: id, angle }); await t.until(() => t.g(`Play.state().map.grid.angle === ${angle}`), 3000, 'the tilt'); const g = M(t).grid; await middle(t);
      try {
        const ks = [add(t, 1)]; await shown(t, ks[0]);
        for (const n of [2, 3, 4]) {
          ks.push(add(t, 1)); await shown(t, ks[n - 1]); await t.settle(); await t.sleep(500);
          const l = tok(t, ks[0]); const o = await t.scr(l.x, l.y); const s = (await t.scr(l.x + g.size, l.y)).x - o.x; const c = Geom.hexCorners(g, ...Object.values(Geom.hexAt(g, l.x, l.y)));
          const rs = []; for (const k of ks) { const r = await t.rect(`.sv-token[data-id="${k}"]`); rs.push({ x: (r.cx - o.x) / s, y: (r.cy - o.y) / s, r: (r.w / s / 2) * Geom.PIC_DEFAULT.medium }); }
          // how far a picture reaches past any side of the hex, in hexes
          let past = -1; for (let i = 0; i < 12; i += 2) { const nx = ((c[i] + c[(i + 2) % 12]) / 2 - l.x) / (g.size / 2); const ny = ((c[i + 1] + c[(i + 3) % 12]) / 2 - l.y) / (g.size / 2); for (const p of rs) past = Math.max(past, p.x * nx + p.y * ny + p.r - 0.5); }
          let apart = 9; for (const a of rs) for (const b of rs) if (a !== b) apart = Math.min(apart, Math.hypot(a.x - b.x, a.y - b.y) / (2 * a.r));
          t.ok(past < 0.025 && apart > 0.65, `${type} ${angle}°, ${n} tokens: in their hex, two thirds of each free of the next`, { past, apart, rs });
          const hit = await t.g(`(${JSON.stringify(ks)}).map((k) => { const r = document.querySelector('.sv-token[data-id="' + k + '"]').getBoundingClientRect(); const X = ${o.x}; const Y = ${o.y}; const cx = r.x + r.width / 2; const cy = r.y + r.height / 2; const e = document.elementsFromPoint(cx + (cx - X) * 0.6, cy + (cy - Y) * 0.6).find((x) => x.classList && x.classList.contains('sv-token')); return !!e && e.dataset.id === k; })`);
          t.ok(hit.every(Boolean), `${n} tokens: each can be picked`, hit);
        }
      } finally { await gone(t); }
    }
  });
};
