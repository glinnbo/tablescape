// Beta 3.61: eight panels in the frame of Effects and Draw. Tools and groups stand on tabs at the panel's side, a
// banner shows what is in hand, rare settings fold away, a card of settings stands beside the panel, a foot says what
// is on the map. Every one fits the window before anything is unfolded.
'use strict';

module.exports = (area) => {
  area.title('Panels in the new frame');
  area.before(async (K) => { await K.openDemo(); await K.send(); });

  const open = async (t, tool, id, pre = '') => { await t.g(`(() => { ${pre} Play.closePop(); ${tool ? `Play.setTool(${JSON.stringify(tool)}); ` : ''}Play.openPop(${JSON.stringify(id)}); })()`); await t.until(() => t.popTitle(), 3000, `the ${id} panel`); await t.sleep(250); };
  const tabs = (t, cls) => t.g(`[...document.querySelectorAll('#pop ${cls} .tile')].map((b) => b.textContent.trim())`);
  const tab = (t, cls, v) => t.g(`document.querySelector('#pop ${cls} .tile[data-v="${v}"]').click()`);
  const lit = (t, cls) => t.g(`[...document.querySelectorAll('#pop ${cls} .tile.on, #pop ${cls} .tile.open')].map((b) => b.dataset.v).join()`);
  // the panel with its foot inside the window, and nothing to scroll
  const fits = (t) => t.g(`(() => { const p = document.getElementById('pop'); const b = p.querySelector('.pop-body'); const r = p.getBoundingClientRect(); return { bottom: Math.round(r.bottom), win: innerHeight, scroll: b ? b.scrollHeight - b.clientHeight : 0, sides: p.classList.contains('with-sides') }; })()`);
  const checkFits = async (t, what) => { const f = await fits(t); t.ok(f.sides && f.bottom <= f.win && f.scroll <= 1, `${what} fits the window, nothing to scroll`, f); };
  // (review 14 Dec 2026, point 8) a fold is a row like a button; its card slides out beside the panel
  const folds = (t) => t.g(`[...document.querySelectorAll('#pop .fold-row')].map((d) => d.querySelector('.fold-label').textContent + (d.classList.contains('open') ? ' (open)' : ''))`);

  area.quick('Spells: the shapes by name at the side, a banner, named looks, the card "When it is cast"', async (t) => {
    await open(t, 'spell', 'spell');
    t.eq(await tabs(t, '.sp-shapes'), ['Sphere', 'Cone', 'Line', 'Cube', 'Cylinder', 'Aura'], 'the six shapes, by name');
    await t.clickText('#pop .spell-row', 'Fireball');
    t.eq(await lit(t, '.sp-shapes'), 'sphere', 'Fireball lights Sphere');
    t.ok(/^Fireball.*sphere · fire · a burst$/.test(await t.text('#pop .sp-ban .cap')), 'the banner: the spell, its area, its look, a burst', await t.text('#pop .sp-ban .cap'));
    await checkFits(t, 'Spells');
    await tab(t, '.sp-shapes', 'line');
    await t.until(async () => (await t.g('Play.ui.spell.shape')) === 'line', 2000, 'Line picked at the side');
    t.ok(/line/.test(await t.text('#pop .sp-ban .cap')) && (await t.g(`document.querySelector('#pop .sp-art').dataset.shape`)) === 'line', 'the banner follows', await t.text('#pop .sp-ban .cap'));
    t.eq(await t.count('#pop .spell-row.on'), 0, 'a shape of your own: no preset is lit');
    await checkFits(t, 'Spells with the Width row of a line');
    const cards = '#pop .sp-dock:not([hidden])'; // (22 Dec 2026: two rows, Look and When it is cast, each with its card, one at a time)
    t.eq(await t.count(cards), 0, 'the cards are shut');
    for (const l of ['Count rounds', 'Spell sounds', 'Bursts fade after']) t.ok(!(await t.findText('#pop .pop-body .ctl-label', l)), `"${l}" is not in the panel`);
    t.eq(await folds(t), ['Look', 'When it is cast'], 'the rows Look and When it is cast');
    await t.g(`document.querySelector('#pop [aria-controls="spell-look"]').click()`);
    await t.until(() => t.count('#pop #spell-look:not([hidden]) .swatch'), 3000, 'Look: its card with the looks and colours');
    await t.g(`document.querySelector('#pop [aria-controls="spell-cast"]').click()`); // (not by the mouse: the panel has just grown by the Width row and is moving up)
    await t.until(async () => (await t.count(cards)) === 1 && (await t.count('#pop #spell-cast:not([hidden])')), 3000, 'its card beside the panel, the other gone');
    const card = await t.g(`[...document.querySelectorAll('#pop #spell-cast .ctl-label')].map((x) => x.textContent)`);
    for (const l of ['Screen effect when cast', 'Players see', 'Place it hidden', 'Count rounds', 'Lasts', 'Spell sounds', 'Bursts fade after']) t.ok(card.includes(l), `the card has "${l}"`, card);
    await t.g(`document.querySelector('#pop #spell-cast .os-fly-head .icon-btn').click()`);
    await t.until(async () => !(await t.count(cards)), 3000, 'the card shuts');
    // the foot counts the areas; Clear takes them
    const m = t.E(); const k = m.grid.size;
    t.ok(await t.g(`document.querySelector('#pop .sp-clear').disabled`) || m.spells.length > 0, 'Clear rests while there is nothing to clear');
    t.handle('spell.add', { mapId: m.id, name: 'Test area', shape: 'cube', size: 15, x: 6 * k, y: 6 * k, mode: 'stay' });
    await t.until(async () => /1 spell area on this map/.test(await t.text('#pop .os-status')), 3000, 'the foot counts it');
    await t.g(`document.querySelector('#pop .sp-clear').click()`);
    await t.until(() => t.E().spells.length === 0, 3000, 'Clear in the foot');
    await t.g(`Play.pickSpell(FXDATA.SPELLS.find((s) => s.name === 'Fireball')); Play.closePop(); Play.setTool('select')`);
  });

  area.quick('Map: the looks as pictures of the map, the sliders folded, Original and Reset in the foot', async (t) => {
    await open(t, 'map', 'map', 'Play.ui.folds = {};');
    t.ok((await t.text('#pop .map-ban .cap b')).length > 2 && /on the table/.test(await t.text('#pop .map-ban .cap')), 'the banner: its name and its size on the table', await t.text('#pop .map-ban .cap'));
    t.ok(await t.findText('#pop .map-ban .btn', 'Replace'), 'Replace on the banner');
    await t.until(async () => (await t.g(`[...document.querySelectorAll('#pop .look-presets .look-chip img')].filter((i) => i.getAttribute('src') && !i.hidden).length`)) === 6, 9000, 'six looks, each a picture of this map');
    t.eq(await folds(t), ['Fine-tune the colours', 'Turn the map'], 'two folds, both shut');
    await checkFits(t, 'Map');
    await t.g(`document.querySelector('#pop .look-chip[data-v="grim"]').click()`);
    await t.until(() => (t.E().look || {}).preset === 'grim', 3000, 'Grim');
    await t.until(async () => (await t.text('#pop .look-now')) === 'Colours: grim', 3000, 'the foot names the look');
    t.ok(!(await t.g(`document.querySelector('#pop .look-reset').disabled`)), 'Reset is ready');
    await t.g(`document.querySelector('#pop .fold-row[data-v="mapFine"]').click()`);
    await t.until(() => t.g(`[...document.querySelectorAll('#pop .fold-fly .ctl-label')].map((x) => x.textContent).join()`).then((x) => x === 'Brightness,Contrast,Saturation,Warmth'), 2000, 'the four sliders on the fold\'s card beside the panel');
    await t.g(`document.querySelector('#pop .look-reset').click()`);
    await t.until(() => !t.E().look, 3000, 'Reset: the picture as it is');
    await t.until(async () => (await t.text('#pop .look-now')) === 'Colours: natural', 3000, 'natural again');
    // YC32: Reset says what it resets; Size takes a typed width in inches
    t.eq((await t.text('#pop .look-reset')).trim(), 'Reset colours', 'Reset colours in the foot');
    const v0 = JSON.stringify(t.E().view);
    await t.g(`(() => { const out = [...document.querySelectorAll('#pop .ctl-slider')].find((l) => l.querySelector('.ctl-label').textContent === 'Size').querySelector('.typed'); out.click();
      const f = document.querySelector('#pop .ctl-type'); f.value = '30'; f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
    await t.until(async () => Math.abs(parseFloat(await t.g(`[...document.querySelectorAll('#pop .ctl-slider')].find((l) => l.querySelector('.ctl-label').textContent === 'Size').querySelector('output').textContent`)) - 30) < 0.15, 3000, 'Size: 30 inches wide');
    t.handle('history.undo', { mapId: t.E().id }); await t.settle();
    t.eq(JSON.stringify(t.E().view), v0, 'Undo: the size as it was');
    await t.g(`Play.ui.folds = {}; Play.closePop(); Play.setTool('select')`);
  });

  // review 14 Dec 2026, point 8 (Glinn: "Let's go with the fold out to the side"): every fold of the rail panels is a
  // row like a button; a click slides its card out beside the panel, level with the row; one card a panel; again, its ✕
  // or Esc slides it back. On a 1440 × 900 window the card stays inside it
  area.quick('Folds: a row like a button, its card beside the panel, one at a time, shut by the row, its ✕ or Esc', async (t) => {
    const w = t.gm(); const was = w.getContentSize(); const maxd = w.isMaximized();
    const card = () => t.g(`(() => { const c = document.querySelector('#pop .fold-fly:not(.out)'); if (!c) return null; const p = document.getElementById('pop').getBoundingClientRect(); const r = c.getBoundingClientRect(); const row = document.querySelector('#pop .fold-row.open');
      return { title: c.querySelector('.os-fly-head b').textContent, gap: Math.round(r.left - p.right), right: Math.round(r.right), bottom: Math.round(r.bottom), win: [innerWidth, innerHeight], level: row ? Math.round(r.top - row.getBoundingClientRect().top) : null, labels: [...c.querySelectorAll('.ctl-label')].map((x) => x.textContent), n: document.querySelectorAll('#pop .fold-fly:not(.out)').length,
        below: Math.round((r.bottom - p.bottom) * 10) / 10, wantBelow: row ? Math.round((row.getBoundingClientRect().top - 8 + r.height - p.bottom) * 10) / 10 : null }; })()`);
    // (review 14 Dec, second walkthrough) the one rule: level with its row, unless the card would then pass the panel's
    // bottom edge: then its bottom is flush with the panel's (within 2 px: the card ends inside the panel's 1 px border, and its top is a whole pixel); never below it
    const rule = (c, what) => t.ok(c && c.below <= 1 && (c.wantBelow > 1 ? Math.abs(c.below) <= 2 : Math.abs(c.level + 8) <= 10), `${what}: level with its row, or bottom flush with the panel's, never below`, c);
    const fold = async (v) => { await t.g(`document.querySelector('#pop .fold-row[data-v="${v}"]').click()`); await t.sleep(450); };
    const inside = (c, what) => t.ok(c && c.right <= c.win[0] && c.bottom <= c.win[1], `${what}: the card inside the window`, c);
    try {
      if (maxd) w.unmaximize(); await t.sleep(400);
      w.setContentSize(1440, 900); await t.sleep(500);
      { const ih = await t.g('innerHeight'); if (ih !== 900) { w.setContentSize(Math.round(1440 * 900 / ih), Math.round(900 * 900 / ih)); await t.sleep(500); } }
      await open(t, 'map', 'map', 'Play.ui.folds = {};');
      t.eq(await t.count('#pop details'), 0, 'Map: no fold opens downwards any more');
      t.ok(await t.g(`[...document.querySelectorAll('#pop .fold-row')].every((r) => r.tagName === 'BUTTON' && r.querySelectorAll('.i').length === 2 && getComputedStyle(r).borderTopStyle === 'solid')`), 'each fold a bordered button with its icon and an arrow');
      await fold('mapFine');
      let c = await card();
      t.ok(c && c.title === 'Fine-tune the colours' && c.labels.join() === 'Brightness,Contrast,Saturation,Warmth', 'Fine-tune the colours: its card with the four sliders', c);
      t.ok(c && c.gap >= 0 && c.gap <= 14, 'beside the panel, close to its edge (no tabs there)', c);
      rule(c, 'Fine-tune the colours');
      inside(c, 'Map at 1440 × 900');
      t.eq(await folds(t), ['Fine-tune the colours (open)', 'Turn the map'], 'its row is lit');
      await fold('mapTurn');
      c = await card();
      t.ok(c && c.n === 1 && c.title === 'Turn the map' && c.labels.includes('Turns') && c.labels.includes('Turn'), 'Turn the map: one card at a time', c);
      rule(c, 'Turn the map');
      t.ok(c && Math.abs(c.below) <= 2, 'Turn the map (Glinn\'s screenshot: its row is the last before the foot): bottom flush with the panel\'s', c);
      inside(c, 'Turn the map');
      await fold('mapTurn');
      t.eq(await card(), null, 'its row again: the card slides back');
      await fold('mapFine');
      await t.key('Escape'); await t.sleep(400);
      t.ok(!(await card()) && (await t.popTitle()) === 'Map', 'Esc: the card goes, the panel stays');
      await fold('mapFine');
      await t.g(`document.querySelector('#pop .fold-fly .os-fly-head .icon-btn').click()`); await t.sleep(400);
      t.eq(await card(), null, 'its ✕ shuts it');
      await fold('mapTurn');
      await open(t, 'map', 'map');
      t.eq((await card() || {}).title, 'Turn the map', 'the panel opened again: its card as it was left');
      // Fog: the card beside the tabs at its side
      await open(t, 'fog', 'fog', `Play.ui.fogShape = 'brush';`);
      await fold('fogSight');
      c = await card();
      t.ok(c && c.title === 'Sight' && c.labels.includes('Explored, out of sight') && c.gap >= 60, 'Fog → Sight: its card past the tabs beside the panel', c);
      rule(c, 'Fog → Sight');
      // (review 14 Dec, second walkthrough) Forget lit areas right under Remember lit areas, greyed while that is off
      t.eq(await t.g(`(() => { const c = document.querySelector('#pop .fold-fly'); const r = [...c.querySelectorAll('.ctl-toggle')].find((l) => l.textContent.includes('Remember lit areas')); const b = r && r.nextElementSibling; return [!!r, !!b && b.textContent.trim(), !!b && b.classList.contains('ctl-grey') === !Play.view().map.light.memory]; })()`),
        [true, 'Forget lit areas', true], 'Fog → Sight: Forget lit areas right under Remember lit areas, greyed while it is off');
      inside(c, 'Fog');
      await fold('fogAreas');
      t.eq((await card() || {}).title, 'Marked areas', 'Marked areas: its card');
      // Walls: Sight (22 Dec 2026, it was More); Tokens: More
      await open(t, 'walls', 'walls', `Play.ui.walls.mode = 'wall';`);
      await fold('wallsSight');
      c = await card(); t.ok(c && c.title === 'Sight' && ['Walls stop sight and light', 'Explored, out of sight', 'Remember lit areas'].every((x) => c.labels.includes(x)), 'Walls → Sight: its card', c); inside(c, 'Walls'); rule(c, 'Walls → Sight');
      await open(t, 'token', 'token');
      await fold('tokMore');
      c = await card(); t.ok(c && c.labels.includes('Name tag'), 'Tokens → More: its card', c); inside(c, 'Tokens'); rule(c, 'Tokens → More');
      // Effects → Wind: a group of its own (22 Dec 2026), no fold in Scene any more
      await open(t, 'fx', 'fx', `Play.ui.fxMode = 'wind'; Play.ui.wxOpen = null; Play.ui.fxFly = false;`);
      { const wl = await t.g(`[...document.querySelectorAll('#pop .pop-body .ctl-label')].map((x) => x.textContent)`);
        t.ok(['Strength', 'Lean', 'Branches', 'Leaves'].every((x) => wl.includes(x)) && (await t.findText('#pop button', 'Storm')) && !(await t.count('#pop .fold-row')), 'Effects → Wind: its sliders and Storm in the panel', wl); }
      // (review 14 Dec, point 13) Lights with Map light on top: the panel at 1440 × 900 (second walkthrough: Map light
      // has no More any more)
      await open(t, 'fx', 'fx', `Play.ui.fxMode = 'light'; Play.ui.lightTab = 'sources'; Play.ui.ltDay = false; Play.ui.fxSel = false; Play.ui.folds = {};`);
      const lf = await fits(t); t.ok(lf.bottom <= lf.win, 'Lights with Map light: the panel inside the window', lf);
      t.eq(await t.count('#pop .ml-block .fold-row'), 0, 'Map light: no More row');
      // (review 14 Dec, second walkthrough) the cards that are not folds: never below their panel's bottom edge, beside it
      const side = (sel) => t.g(`(() => { const c = document.querySelector('#pop ${sel}'); if (!c) return null; const p = document.getElementById('pop').getBoundingClientRect(); const r = c.getBoundingClientRect(); return { below: Math.round((r.bottom - p.bottom) * 10) / 10, gap: Math.round(r.left - p.right), top: Math.round(r.top) }; })()`);
      await open(t, null, 'grid', `Play.ui.gridShape = 'fit';`); await t.g(`document.querySelector('#pop [data-grid-card="look"]').click()`); await t.sleep(450);
      const rest = () => t.until(() => t.g(`document.getElementById('pop').getAnimations({ subtree: true }).every((a) => a.playState !== 'running' || a.effect.getComputedTiming().iterations === Infinity)`), 4000, 'the card to stand still'); await rest(); const gl = await side('.grid-dock'); t.ok(gl && gl.below <= 1 && gl.gap >= -1 && gl.top >= 0, 'Grid → Look: beside the panel, never below it', gl);
      await open(t, 'asset', 'asset', `Play.ui.assetTab = 'library'; Play.ui.assetMode = 'stamp'; Play.ui.folds = {};`); await fold('asLook');
      await rest(); const al = await side('.fold-fly:not(.out)'); t.ok(al && al.below <= 1 && al.gap >= -1 && al.top >= 0, 'Assets → Look: beside the panel, never below it', al);
    } finally {
      await t.g(`Play.ui.folds = {}; Play.closePop(); Play.setTool('select')`);
      w.setContentSize(was[0], was[1]); if (maxd) w.maximize(); await t.sleep(300);
    }
  });

  // review 14 Dec 2026, point 3: beside Elements On this map stands against the tab column, as beside Scene (the card
  // 76 px from the panel); the tool in hand is filled, the open tab keeps its outline (Lights with Place the same)
  area.quick('Effects: On this map against the tabs beside Elements; the tool in hand in its group\'s colour', async (t) => {
    const at = () => t.g(`(() => { const p = document.getElementById('pop').getBoundingClientRect(); const tab = document.querySelector('#pop .fx-omtabs'); const so = document.querySelector('#pop .fx-om');
      const on = document.querySelector('#pop .fx-placement .tile.on'); const open = document.querySelector('#pop .fx-groups .tile.open'); const line = (e) => e ? getComputedStyle(e).borderTopColor : null; const off = document.querySelector('#pop .fx-placement .tile:not(.on)');
      return { tab: tab ? Math.round(tab.getBoundingClientRect().left - p.right) : null, card: so ? Math.round(so.getBoundingClientRect().left - p.right) : null, on: line(on), off: line(off), gc: on ? getComputedStyle(on.parentNode).getPropertyValue('--gc').trim() : null, open: !!open, onV: on && on.dataset.v }; })()`);
    const rgb = (hex) => `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`;
    const was = await t.g('Play.ui.fxOnMap');
    try {
      for (const [mode, out] of [['paint', false], ['paint', true]]) {
        await open(t, 'fx', 'fx', `Play.ui.fxMode = '${mode}'; Play.ui.region = 'mist'; Play.ui.paintShape = 'box'; Play.ui.fxSel = true; Play.ui.fxOnMap = ${out}; Play.ui.folds = {};`);
        await t.sleep(400);
        const a = await at();
        if (!out) t.ok(a.tab != null && a.tab <= 114, 'Elements: the On this map tab against its placement tools', a);
        else t.ok(a.card != null && Math.abs(a.card - 144) <= 2, 'Elements: On this map slid out past its placement tools', a);
        t.ok(a.onV === 'fxt-select' && a.on === rgb(a.gc) && a.off !== a.on && a.open, 'Select in hand: lit in the group\'s colour, the others not', a);
      }
      await open(t, 'fx', 'fx', `Play.ui.fxMode = 'light'; Play.ui.lightTab = 'sources'; Play.ui.ltDay = false; Play.ui.fxSel = false; Play.ui.folds = {};`);
      await t.sleep(400);
      const b = await at();
      t.ok(b.onV === 'fxt-place' && b.on === rgb(b.gc) && b.off !== b.on && b.open, 'Lights: Place in hand lit, the others not', b);
    } finally {
      await t.g(`Play.ui.fxOnMap = ${await was}; Play.ui.fxSel = false; Play.closePop(); Play.setTool('select')`);
    }
  });

  area.quick('Walls, Fog and Grid: tools at the side, tiles, folds', async (t) => {
    await open(t, 'walls', 'walls', `Play.ui.walls.mode = 'wall'; Play.ui.folds = {};`);
    t.eq(await tabs(t, '.wl-modes'), ['Walls', 'Room', 'Door', 'Edit', 'Erase'], 'Walls: its five tools at the side');
    t.eq(await tabs(t, '.wl-kinds'), ['Wall', 'Window', 'Invisible'], 'the kind as three tiles');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .hint')].filter((e) => e.offsetParent && e.textContent.length > 40).length`), 0, 'no explanation texts in the panel');
    await checkFits(t, 'Walls');
    await tab(t, '.wl-modes', 'door');
    await t.until(async () => (await t.g('Play.ui.walls.mode')) === 'door', 2000, 'Door');
    t.eq(await tabs(t, '.wl-kinds'), ['Door', 'See-through', 'Secret door'], 'a door\'s three kinds');
    await tab(t, '.wl-kinds', '2');
    t.eq(await t.g('Play.ui.walls.door'), 2, 'Secret door picked');
    await tab(t, '.wl-kinds', '1');
    await tab(t, '.wl-modes', 'erase');
    await t.until(async () => (await t.g('Play.ui.walls.mode')) === 'erase', 2000, 'Erase');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .wl-kinds .tile')].every((b) => b.disabled)`), true, 'Erase: the Kind stays, greyed (YC34)');
    const m = t.E(); const k = m.grid.size; const n0 = m.walls.length;
    t.handle('wall.add', { mapId: m.id, segs: [[2 * k, 2 * k, 5 * k, 2 * k]] });
    await t.until(async () => new RegExp(`${n0 + 1} wall`).test(await t.text('#pop .wl-status')), 3000, 'the foot counts the walls');
    t.ok(!(await t.findText('#pop .os-status .btn', 'Load')) && await t.findText('#pop .os-status .btn', 'Remove all') && await t.findText('#pop .wl-load', 'Load walls from a file'), 'Remove all in the foot, Load above it (22 Dec 2026)');
    t.handle('history.undo');
    await tab(t, '.wl-modes', 'wall');
    // Fog
    await open(t, 'fog', 'fog', `Play.ui.fogShape = 'brush'; Play.ui.fogMode = 'reveal'; Play.ui.folds = {};`);
    t.eq(await tabs(t, '.fog-shapes'), ['Brush', 'Lasso', 'Box', 'Room'], 'Fog: Brush, Lasso, Box, Room at the side');
    t.eq(await tabs(t, '.fog-modes'), ['Reveal', 'Cover'], 'Reveal and Cover as two tiles');
    await checkFits(t, 'Fog');
    await tab(t, '.fog-shapes', 'rect');
    t.eq(await t.g('Play.ui.fogShape'), 'rect', 'Box');
    t.ok(await t.g(`(() => { const s = document.querySelector('#pop .fog-pop > .ctl-slider'); return !!s && s.inert && s.style.opacity === '0.4' && !!s.offsetParent; })()`), 'a box: Brush size is greyed and cannot be used, it keeps its place (YE16)');
    await tab(t, '.fog-modes', 'cover');
    t.eq([await t.g('Play.ui.fogMode'), await lit(t, '.fog-modes')], ['cover', 'cover'], 'Cover, lit at once');
    await tab(t, '.fog-modes', 'reveal'); await tab(t, '.fog-shapes', 'brush');
    const areas = (m.areas || []).length;
    t.eq(await folds(t), [areas ? `Marked areas · ${areas}` : 'Marked areas', 'Sight'], 'Marked areas and Sight: two rows, no card open');
    t.handle('area.add', { mapId: m.id, name: 'Vault', rings: [[2 * k, 2 * k, 5 * k, 2 * k, 5 * k, 5 * k, 2 * k, 5 * k]] });
    await t.until(async () => new RegExp(`Marked areas · ${areas + 1}`).test(await t.text('#pop .fold-row[data-v="fogAreas"]')), 3000, 'the row counts them');
    await open(t, 'fog', 'fog');
    t.eq(await t.count('#pop .fold-fly'), 0, 'its card does not open by itself (point 8)');
    t.handle('history.undo');
    // Grid
    // (22 Dec 2026) Match or Paint at the side; Paint brings its tools. Match holds the kind, the size, Opacity, Alignment and Look
    await open(t, null, 'grid', `Play.ui.gridShape = 'fit';`);
    t.eq([await tabs(t, '.grid-modes-rail'), await t.count('#pop .grid-paint-tools')], [['Match', 'Paint'], 0], 'Grid: Match and Paint at the side, no painting tools in Match');
    t.eq(await tabs(t, '.grid-kinds'), ['Squares', 'Hex rows', 'Hex columns'], 'Fit: the kind as three tiles');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .grid-pop [data-grid-card]')].map((b) => b.dataset.gridCard)`), ['align', 'look'], 'Alignment and Look: a row each');
    await t.g(`document.querySelector('#pop [data-grid-card="align"]').click()`);
    await t.until(async () => (await t.g(`[...document.querySelectorAll('#pop .grid-card-align .ctl-label')].map((x) => x.textContent).join()`)) === 'Tilt,Shift sideways,Shift up / down', 3000, 'Alignment: its card');
    await t.g(`document.querySelector('#pop .grid-card-align .os-fly-head .icon-btn').click()`);
    await t.until(async () => !(await t.count('#pop .grid-card-align')), 3000, 'its ✕ shuts it');
    const g0 = t.E().grid.type;
    await tab(t, '.grid-kinds', 'hex-pointy');
    await t.until(() => t.E().grid.type === 'hex-pointy', 3000, 'Hex rows');
    await tab(t, '.grid-kinds', g0);
    await t.until(() => t.E().grid.type === g0, 3000, 'and back');
    await tab(t, '.grid-modes-rail', 'paint');
    await t.until(async () => (await tabs(t, '.grid-paint-tools')).join() === 'Brush,Box,Shape,Room', 3000, 'Paint: its tools beside it');
    await tab(t, '.grid-paint-tools', 'brush');
    await t.until(async () => (await tabs(t, '.grid-modes')).join() === 'Erase,Paint', 3000, 'Brush: Erase and Paint');
    t.eq(await t.count('#pop .grid-kinds'), 0, 'and no kinds');
    await t.g(`Play.closePop(); Play.setTool('select')`);
  });

  area.quick('Ambience: one screen of three cards; the one that sounds says Playing', async (t) => {
    await open(t, null, 'sound');
    t.eq(await t.count('#pop .sound-tabs'), 0, 'no tabs');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .snd-card')].filter((c) => !c.hidden).map((c) => c.querySelector('header b').textContent)`), ['Chapter', 'This map', 'Fight'], 'Chapter, This map, Fight');
    await checkFits(t, 'Ambience');
    const chOf = () => t.g(`(() => { const S = Play.state(); const c = S.campaign.chapters.find((x) => x.maps.some((m) => m.id === S.editMapId)); return c ? { id: c.id, amb: c.ambience && c.ambience.name, vol: c.ambience && c.ambience.volume, fight: c.fight && c.fight.name } : null; })()`);
    const ch = await chOf();
    t.ok(ch && ch.amb, 'the demo chapter has an ambience', ch);
    {
      t.ok((await t.text('#pop .snd-card[data-v="chapter"] .snd-item')).includes(ch.amb), 'the chapter\'s ambience by name', ch.amb);
      await t.until(async () => (await t.text('#pop .snd-card[data-v="chapter"] .snd-state')) === 'Playing', 4000, 'the map is on the table: the chapter card says Playing');
      t.eq(await t.text('#pop .snd-now'), ch.amb, 'the foot names what plays');
      // Mute (YL22: one word, as under the preview)
      await t.clickText('#pop .os-status .btn', 'Mute');
      await t.until(async () => (await t.text('#pop .snd-card[data-v="chapter"] .snd-state')) === 'Muted', 3000, 'Mute: the card says Muted');
      t.eq(await t.text('#pop .snd-now'), 'Everything is muted', 'and the foot');
      await t.clickText('#pop .os-status .btn', 'Unmute');
      await t.until(async () => (await t.text('#pop .snd-card[data-v="chapter"] .snd-state')) === 'Playing', 3000, 'Unmute brings it back');
      // its volume
      await t.g(`(() => { const i = document.querySelector('#pop .snd-card[data-v="chapter"] input.snd-vol'); i.value = 100; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await t.until(async () => Math.abs((await chOf()).vol - 0.3) < 0.011, 3000, 'the volume slider sets the ambience');
      t.eq(await t.text('#pop .snd-card[data-v="chapter"] .snd-vol2 output'), '30%', 'and says so');
      // (1 Jan 2027, Glinn) the quiet end has the room: a third of the way is 10 %, two thirds 40 %
      t.eq(await t.g(`(() => { const i = document.querySelector('#pop .snd-card[data-v="chapter"] input.snd-vol'); const o = i.closest('.snd-vol2').querySelector('output'); return [0, 15, 60, 120, 150, 180].map((n) => { i.value = n; i.dispatchEvent(new Event('input', { bubbles: true })); return o.textContent; }); })()`), ['0%', '2.5%', '10%', '40%', '70%', '100%'], 'the slider\'s thirds');
      // (YL10) a typed number, as every other slider
      await t.g(`(() => { document.querySelector('#pop .snd-card[data-v="chapter"] .snd-vol2 output').click(); const f = document.querySelector('#pop .snd-card[data-v="chapter"] .snd-vol2 input.ctl-type'); f.value = '35'; f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
      await t.until(async () => Math.abs((await chOf()).vol - 0.35) < 0.011, 3000, 'typing 35 sets the ambience to 35 %');
      t.handle('chapter.ambience', { id: ch.id, volume: ch.vol });
    }
    // fight music: its item, Play it now, and the card that says Playing while the chapter waits
    const track = t.library.listLibrary().find((x) => /\.(ogg|mp3|wav)$/i.test(x.path) && x.name !== ch.amb); // (the starter sounds are .wav since I8)
    t.ok(await t.findText('#pop .snd-card[data-v="fight"] .snd-add', 'Choose fight music'), 'Fight: one dashed button while there is none');
    t.handle('chapter.fight', { id: ch.id, path: track.path });
    await t.until(async () => (await t.text('#pop .snd-card[data-v="fight"] .snd-item')).includes(track.name), 3000, 'the fight music by name');
    await t.clickText('#pop .snd-card[data-v="fight"] .btn', 'Play it now');
    await t.until(async () => (await t.text('#pop .snd-card[data-v="fight"] .snd-state')) === 'Playing', 4000, 'Play it now: the Fight card says Playing');
    t.eq([await t.text('#pop .snd-card[data-v="chapter"] .snd-state'), await t.text('#pop .snd-now')], ['Waits', track.name], 'the chapter waits; the foot names the fight music');
    await t.clickText('#pop .snd-card[data-v="fight"] .btn', 'Stop the fight music');
    await t.until(async () => (await t.text('#pop .snd-card[data-v="chapter"] .snd-state')) === 'Playing', 4000, 'stopped: the chapter plays again');
    t.handle('chapter.fight', { id: ch.id, path: null });
    // Start with Initiative: a switch right here
    const auto0 = await t.g('Play.state().settings.fightAuto !== false');
    await t.g(`document.querySelector('#pop .snd-card[data-v="fight"] .ctl-toggle input').click()`);
    await t.until(async () => (await t.g('Play.state().settings.fightAuto !== false')) === !auto0, 3000, 'the switch sets Start with Initiative');
    await t.g(`document.querySelector('#pop .snd-card[data-v="fight"] .ctl-toggle input').click()`);
    await t.until(async () => (await t.g('Play.state().settings.fightAuto !== false')) === auto0, 3000, 'and back');
    t.ok(await t.findText('#pop .snd-card[data-v="map"] .snd-add', 'Add a sound'), 'This map: Add a sound');
    await t.g('Play.closePop()');
  });

  area.quick('Tokens: five groups at the side, a banner, sizes by name, All tokens', async (t) => { // (audit TOKEN-12: no All at the side, the All tokens window stays)
    await open(t, 'token', 'token', 'Play.ui.folds = {};');
    t.eq(await tabs(t, '.tok-groups'), ['Ready', 'Party', 'Recent', 'Starred', 'Plain'], 'the five groups (audit TOKEN-12: All only as the All tokens window)');
    t.ok(await t.g(`!!document.querySelector('#pop .tok-ban .tok-hide-eye')`), 'YU17: Place hidden is an eye on the banner');
    t.eq(await t.g(`[...document.querySelectorAll('#pop .seg-sizes .seg-btn')].map((b) => b.textContent)`), ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Garg.'], 'sizes by name');
    t.eq(await folds(t), ['More'], 'Name tags fold under More (Place hidden: only the banner\'s eye)');
    t.ok(!(await t.g(`[...document.querySelectorAll('#pop details .ctl-label, #pop details label')].some((e) => /Place hidden/.test(e.textContent))`)), 'no second Place hidden under More');
    await checkFits(t, 'Tokens');
    // a token in hand: the banner names it, and it is in Recent
    const tk = t.lib('tokens')[0];
    await t.g(`(() => { delete Play.ui.tok.sizes[${JSON.stringify(tk.path)}]; Play.ui.tok.sizeDef = null; return 1; })()`); // (audit TOKEN-18: YD22 keeps each picture's last size: an earlier check left this one Small)
    await t.g(`Play.hotRun({ kind: 'token', ref: ${JSON.stringify({ path: tk.path, name: tk.name })}, label: ${JSON.stringify(tk.name)} })`);
    await t.until(async () => (await t.text('#pop .tok-ban .cap b')) === tk.name, 4000, 'the banner names the token in hand');
    t.ok(/a click · (Small \/ )?Medium$/.test(await t.text('#pop .tok-ban .cap')), 'a click, its size (one square: "Small / Medium")', await t.text('#pop .tok-ban .cap'));
    await tab(t, '.tok-groups', 'recent');
    await t.until(() => t.count('#pop .tok-row .tok-pick.on'), 3000, 'Recent has it, lit');
    await t.g(`document.querySelector('#pop .seg-sizes [data-v="large"]').click()`);
    await t.until(async () => /a click · Large/.test(await t.text('#pop .tok-ban .cap')), 2000, 'Large: the banner follows');
    await t.g(`document.querySelector('#pop .seg-sizes [data-v="medium"]').click()`);
    // closed and opened again: the first group that has tokens
    await open(t, 'token', 'token', `Play.ui.tok.group = 'starred';`);
    t.ok((await t.count('#pop .tok-row .tok-pick')) > 0 && (await lit(t, '.tok-groups')) !== '', 'opened on a group that has tokens', await lit(t, '.tok-groups'));
    await t.clickText('#pop .os-status .btn', 'All tokens');
    await t.until(async () => (await t.panels()).some((p) => p.id === 'toklist'), 4000, 'All tokens: the list, with its folders');
    await t.clickText('#pop .os-status .btn', 'All tokens');
    await t.until(async () => !(await t.panels()).some((p) => p.id === 'toklist'), 4000, 'and away again');
    await t.g(`Play.closePop(); Play.setTool('select')`);
  });

  area.quick('Assets: groups and tools at the side, the Look row, a picked asset is the panel\'s card', async (t) => {
    await open(t, 'asset', 'asset', `Play.ui.assetTab = 'library'; Play.ui.folds = {}; Play.ui.assetMode = 'stamp';`);
    t.eq([await tabs(t, '.as-groups'), await tabs(t, '.as-tools')], [['Library', 'Living'], ['Stamp', 'Scatter']], 'Library and Living, Stamp and Scatter');
    const a = t.lib('assets').find((x) => !x.builtin) || t.lib('assets')[0];
    await t.g(`Play.hotRun({ kind: 'asset', ref: ${JSON.stringify({ path: a.path, rel: a.rel, name: a.name })}, label: ${JSON.stringify(a.name)} })`);
    await t.until(async () => (await t.text('#pop .as-ban .cap b')) === a.name, 4000, 'the banner names the asset in hand');
    t.ok(/^a stamp · /.test((await t.text('#pop .as-ban .cap')).slice(a.name.length).trim()), 'a stamp, its squares', await t.text('#pop .as-ban .cap'));
    await checkFits(t, 'Assets');
    await tab(t, '.as-tools', 'scatter');
    await t.until(async () => /scatter · /.test(await t.text('#pop .as-ban .cap')), 2000, 'Scatter: the banner follows');
    t.ok(await t.g(`[...document.querySelectorAll('#pop .ctl-label')].some((x) => x.offsetParent && x.textContent === 'Spacing')`), 'and its rows show');
    await tab(t, '.as-tools', 'stamp');
    // one placed and picked: the panel is its card
    const m = t.E(); const g = m.grid.size;
    const r = t.handle('layer.add', { mapId: m.id, path: a.path, role: 'asset', x: 15 * g, y: 9 * g, w: 2 * g });
    const box = await t.until(() => t.rect(`.sv-asset[data-id="${r.selected}"]`), 5000, 'the asset on the map');
    await t.click(box.cx, box.cy);
    await t.until(() => t.count('#pop .as-ban .fx-ban-tag'), 4000, 'picked: the panel is its card');
    t.eq(await t.count('#pop .as-tools'), 0, 'no Stamp or Scatter for a picked one');
    t.ok(await t.g(`['Opacity', 'Brightness', 'Hue', 'Turn'].every((k) => [...document.querySelectorAll('#pop .as-look .ctl-label')].some((x) => x.offsetParent && x.textContent === k))`), 'its look in the panel');
    await t.clickText('#pop .btn', 'All assets');
    await t.until(async () => !(await t.count('#pop .as-ban .fx-ban-tag')) && (await t.count('#pop .as-tools')), 4000, 'All assets lets go of it');
    t.handle('layer.remove', { mapId: m.id, id: r.selected });
    await t.g(`Play.closePop(); Play.setTool('select')`);
  });
  // Beta 3.68 (Glinn): the rail's panels lie behind the rail and slide out from under it, also when another one opens
  // from an open one (only the first slid before); the same panel built anew does not slide
  area.quick('a rail panel slides out from behind the rail, also when another one opens', async (t) => {
    const slides = () => t.g(`document.getElementById('pop').getAnimations().some((a) => a.animationName === 'pop-slide')`);
    await t.g(`Play.closePop(); Play.setTool('map'); Play.openPop('map')`);
    t.ok(await slides(), 'opened from closed: it slides');
    await t.sleep(500);
    const r = await t.g(`(() => { const p = document.getElementById('pop').getBoundingClientRect(); const rail = document.getElementById('rail').getBoundingClientRect(); return { gap: Math.round(p.left - rail.right), left: getComputedStyle(document.getElementById('pop')).borderLeftWidth }; })()`);
    t.ok(Math.abs(r.gap) <= 1 && r.left === '0px', 'against the rail, no border there', r);
    await t.g(`Play.openPop('grid')`);
    t.ok(await slides(), 'another panel from an open one: it slides again');
    await t.sleep(500);
    await t.g(`Play.openPop('grid')`);
    t.ok(!(await slides()), 'the same panel built anew: no slide');
    await t.g(`Play.closePop()`);
  });

  // YH4 (audit 12 Dec 2026): on a laptop's 900 px high window every Draw panel fits. Terrain → Brush is left out: its
  // Rough slider stays on its own row under Brush size (Glinn's rule of the audit night: no control moves), and so that
  // one tab is about 50 px too tall at 900 px
  area.deep('Draw: every tab of every group fits a 1440 × 900 window, nothing to scroll; a pick keeps the panel and the focus; a new group\'s tools follow the old ones quickly; Fill changes a floor\'s edge or height', async (t) => {
    const ch = t.store.cur.meta.chapters[0];
    const id = t.handle('map.add', { chapterId: ch.id, oldschool: true }).id;
    const w = t.gm(); const was = w.getContentSize(); const maxd = w.isMaximized();
    try {
      await t.until(() => t.g(`Play.state() && Play.state().map && Play.state().map.id === ${JSON.stringify(id)}`), 8000, 'the drawn map to open');
      if (maxd) w.unmaximize(); await t.sleep(400);
      w.setContentSize(1440, 900); await t.sleep(500);
      { const ih = await t.g('innerHeight'); if (ih !== 900) { w.setContentSize(Math.round(1440 * 900 / ih), Math.round(900 * 900 / ih)); await t.sleep(500); } }
      await t.g(`(() => { Play.closePop(); Play.setTool('oldschool'); Play.openPop('oldschool'); })()`); await t.sleep(700);
      const over = [];
      for (const g of ['terrain', 'structure', 'texture', 'style']) {
        await t.g(`document.querySelector('#pop .os-groups .tile[data-g="${g}"]').click()`); await t.sleep(400);
        for (const v of await t.g(`[...document.querySelectorAll('#pop .os-tabs2 .tile')].map((b) => b.dataset.v)`)) {
          await t.g(`document.querySelector('#pop .os-tabs2 .tile[data-v="${v}"]').click()`); await t.sleep(350);
          if (g === 'terrain' && v === 'brush') continue;
          const f = await fits(t); if (!(f.bottom <= f.win && f.scroll <= 1)) over.push(`${g} → ${v}: ${f.scroll} px to scroll`);
        }
      }
      t.eq(over, [], 'every Draw panel fits, nothing to scroll');
      // YH7: a pick keeps the panel where it is and the keyboard on the button pressed
      await t.g(`document.querySelector('#pop .os-groups .tile[data-g="terrain"]').click()`); await t.sleep(400);
      await t.g(`document.querySelector('#pop .os-tabs2 .tile[data-v="room"]').click()`); await t.sleep(400);
      await t.g(`document.querySelector('#pop .os-edges [data-v="walls"]').click()`); await t.sleep(400);
      const top0 = await t.g(`Math.round(document.getElementById('pop').getBoundingClientRect().top)`);
      await t.g(`(() => { document.querySelector('#pop .os-edges [data-v="ledge"]').focus(); document.activeElement.click(); })()`); // (as a key press: a click with no mouse in it) await t.sleep(400);
      const after = await t.g(`({ v: document.activeElement && document.activeElement.dataset.v, edge: Play.ui.os.edge, top: Math.round(document.getElementById('pop').getBoundingClientRect().top) })`);
      t.eq(after, { v: 'ledge', edge: 'ledge', top: top0 }, 'Walls → Ledge from the keyboard: Ledge picked, the focus stays on it, the panel does not move');
      await t.g(`document.querySelector('#pop .os-edges [data-v="walls"]').click()`); await t.sleep(300);
      // YH8: another group: the old tools slide back, the new ones are out within a quarter of a second
      await t.g(`document.querySelector('#pop .os-groups .tile[data-g="structure"]').click()`);
      const gone = await t.g(`[...document.querySelectorAll('#pop .os-tabs2.out .tile')].map((b) => b.dataset.v)`);
      t.ok(gone.includes('room'), "Terrain's tools slide back behind the groups", gone);
      await t.sleep(400);
      const out = await t.g(`(() => { const b = document.querySelector('#pop .os-tabs2:not(.out) .tile[data-v="wall"]'); return { old: !!document.querySelector('#pop .os-tabs2.out'), wall: !!b && Math.abs(b.getBoundingClientRect().left - b.parentNode.getBoundingClientRect().left) < 2 }; })()`);
      t.eq(out, { old: false, wall: true }, "after 0.4 s: the old column is gone, Structure's tools are out");
      // YH6: Texture → Fill changes a drawn floor's edge or its height, in one undo step each
      const k = t.store.map(id).grid.size; const it = () => t.store.map(id).os.items[0];
      t.handle('os.add', { mapId: id, item: { kind: 'area', shape: 'rect', pts: [[2 * k, 2 * k], [6 * k, 5 * k]], edge: 'walls', mat: 'stone_wall', level: 0, tile: { rel: 'Tiles/Tablescape/Slate.webp' } } }); await t.settle();
      await t.g(`document.querySelector('#pop .os-groups .tile[data-g="texture"]').click()`); await t.sleep(400);
      await t.g(`document.querySelector('#pop .os-tabs2 .tile[data-v="tx-fill"]').click()`); await t.sleep(400);
      t.ok(await t.g(`!!document.querySelector('#pop .os-floors') && !document.querySelector('#pop .os-edges')`), 'Fill begins with Tile: the floors, no edges');
      await t.clickText('#pop .seg button', 'Edge'); await t.sleep(400);
      t.ok(await t.g(`!document.querySelector('#pop .os-floors') && !!document.querySelector('#pop .os-edges') && !document.querySelector('#pop .os-level')`), 'Fill → Edge: the edges, no floors');
      await t.g(`document.querySelector('#pop .os-edges [data-v="rock"]').click()`); await t.sleep(300);
      const n0 = t.store.history(id).undo.length;
      await t.g(`Play.OS.pointerDown({}, { x: ${4 * k}, y: ${3 * k} }); 0`);
      await t.until(() => it().edge === 'rock', 3000, 'a click on the floor: Rock');
      t.eq(t.store.history(id).undo.length - n0, 1, 'one undo step');
      await t.clickText('#pop .seg button', 'Height'); await t.sleep(400);
      t.ok(await t.g(`!document.querySelector('#pop .os-floors') && !document.querySelector('#pop .os-edges') && !!document.querySelector('#pop .os-level')`), 'Fill → Height: the heights alone');
      await t.g(`document.querySelector('#pop .os-level [data-v="higher"]').click()`); await t.sleep(300);
      await t.g(`Play.OS.pointerDown({}, { x: ${4 * k}, y: ${3 * k} }); 0`);
      await t.until(() => it().level === 1, 3000, 'a click on the floor: one higher');
      t.eq([it().edge, it().tile && it().tile.rel], ['rock', 'Tiles/Tablescape/Slate.webp'], 'its edge and tile stay');
    } finally {
      await t.g(`(() => { Object.assign(Play.ui.os, { fillWhat: 'tile', level: 0, edge: 'walls', tex: false, tool: 'room' }); Play.closePop(); Play.setTool('select'); })()`);
      w.setContentSize(was[0], was[1]); if (maxd) w.maximize();
      t.handle('map.remove', { id }); await t.settle(); // (the map open before comes back: the one on the table)
    }
  }, { ms: 120000 });

  // YH10 to YH15 (audit 12 Dec 2026): Draw's Erase, Alt, its letter, the sun's hint and the small ones
  area.deep('Draw: every Erase has Box, Round, Brush; each Erase takes the other menu\'s water; Alt erases with Structure tools; Y and Y again; the sun\'s hint; doors swap; a tile from "+" takes the least used place', async (t) => {
    const ch = t.store.cur.meta.chapters[0];
    const id = t.handle('map.add', { chapterId: ch.id, oldschool: true }).id;
    const OSq = (js) => t.g(`(() => { const O = Play.ui.os; return ${js}; })()`);
    try {
      await t.until(() => t.g(`Play.state() && Play.state().map && Play.state().map.id === ${JSON.stringify(id)}`), 8000, 'the drawn map to open');
      const k = t.store.map(id).grid.size; const M = () => t.store.map(id);
      await t.g(`(() => { Play.closePop(); Play.setTool('oldschool'); Play.openPop('oldschool'); })()`); await t.sleep(600);
      const group = async (g) => { await t.g(`document.querySelector('#pop .os-groups .tile[data-g="${g}"]').click()`); await t.sleep(350); };
      const tab = async (v) => { await t.g(`document.querySelector('#pop .os-tabs2 .tile[data-v="${v}"]').click()`); await t.sleep(350); };
      const segs = () => t.g(`[...document.querySelectorAll('#pop .os-tabs3:not(.out) .tile')].map((b) => b.textContent.trim())`); // (27 Dec 2026: tabs beside Erase)
      const by = async (v) => { await t.sleep(300); await t.clickSel(`#pop .os-tabs3:not(.out) [data-v="${v}"]`); await t.sleep(300); };
      // YH10: the same four shapes in Terrain, Texture and Style
      await group('terrain'); await tab('erase'); t.eq(await segs(), ['Box', 'Round', 'Shape', 'Brush'], 'Terrain → Erase: Box, Round, Shape, Brush');
      await group('texture'); await tab('tx-erase'); t.eq(await segs(), ['Box', 'Round', 'Shape', 'Brush'], 'Texture → Erase: Box, Round, Shape, Brush');
      await by('er-brush');
      t.eq(await OSq('[O.tool, O.erase]'), ['brush', 'brush'], 'Brush picked: the brush in hand');
      await group('style'); await tab('fxs-erase'); t.eq(await segs(), ['Box', 'Round', 'Shape', 'Brush'], 'Style → Erase: Box, Round, Shape, Brush');
      await by('er-round');
      t.eq(await OSq('[O.tool, O.erase]'), ['round', 'round'], 'Round picked: a round in hand');
      // YH25: Living effects off: Style says so, and Turn on turns them on
      t.handle('live.set', { mapId: id, on: false }); await t.sleep(400);
      t.ok(await t.g(`(() => { const x = document.querySelector('#pop .os-liveoff'); return !!x && !x.hidden; })()`), 'Living effects off: Style says so');
      await t.clickText('#pop .os-liveoff button', 'Turn on');
      await t.until(() => (M().live || {}).on !== false, 3000, 'Turn on: the effects are on again');
      // Texture → Erase with the brush: only the painted patch it passes over goes
      t.handle('os.add', { mapId: id, items: [{ kind: 'area', shape: 'rect', pts: [[0, 0], [20 * k, 10 * k]], edge: 'walls', mat: 'stone_wall', level: 0, tile: { rel: 'Tiles/Tablescape/Slate.webp' } },
        { kind: 'paint', shape: 'rect', pts: [[2 * k, 2 * k], [4 * k, 4 * k]], tile: { rel: 'Tiles/Tablescape/Slate.webp' } }, { kind: 'paint', shape: 'rect', pts: [[10 * k, 2 * k], [12 * k, 4 * k]], tile: { rel: 'Tiles/Tablescape/Slate.webp' } }] }); await t.settle();
      await group('texture'); await tab('tx-erase'); await by('er-brush');
      await t.g(`(() => { const d = Play.OS.pointerDown({}, { x: ${1 * k}, y: ${3 * k} }); Play.OS.pointerMove(d, {}, { x: ${3 * k}, y: ${3 * k} }); Play.OS.pointerMove(d, {}, { x: ${5 * k}, y: ${3 * k} }); window.__hits = document.querySelectorAll('.os-preview polyline, .os-preview rect').length; Play.OS.pointerUp(d); })()`);
      await t.until(() => M().os.items.filter((x) => x.kind === 'paint').length === 1, 4000, 'the brushed patch to go');
      t.eq(M().os.items.filter((x) => x.kind === 'paint')[0].pts[0][0], 10 * k, 'the other patch stays');
      // YH11: water painted in Effects goes with Draw's Style Erase; water drawn in Draw goes with Effects' Erase
      t.handle('fx.shape', { mapId: id, id: 'yh11w', preset: 'water', sid: 's1', shape: 'rect', x: 14 * k, y: 1 * k, w: 3 * k, h: 3 * k });
      t.ok(!!M().fx.find((f) => f.id === 'yh11w'), 'water painted in Effects');
      t.handle('os.add', { mapId: id, item: { kind: 'live', fx: 'none', shape: 'rect', pts: [[13 * k, 0], [18 * k, 5 * k]], mixW: 0 } });
      t.ok(!M().fx.find((f) => f.id === 'yh11w'), "Draw's Erase over it: the Effects water is gone");
      t.handle('os.add', { mapId: id, item: { kind: 'live', fx: 'water', shape: 'rect', pts: [[2 * k, 6 * k], [5 * k, 9 * k]] } });
      const n1 = M().os.items.length;
      t.handle('fx.cut', { mapId: id, sid: 'c1', shape: 'rect', x: 1 * k, y: 5 * k, w: 5 * k, h: 5 * k });
      t.eq([M().os.items.length - n1, M().os.items[M().os.items.length - 1].fx], [1, 'none'], "Effects' Erase over Draw's water: it is erased there too");
      // YF18: Erase with Blood in hand leaves the Indoors roof; with Indoors in hand it cuts the roof
      t.handle('fx.shape', { mapId: id, id: 'yf18r', preset: 'roof', sid: 's2', shape: 'rect', x: 20 * k, y: 1 * k, w: 3 * k, h: 3 * k });
      t.handle('fx.shape', { mapId: id, id: 'yf18b', preset: 'blood', sid: 's3', shape: 'rect', x: 23 * k, y: 1 * k, w: 2 * k, h: 3 * k });
      t.handle('fx.cut', { mapId: id, sid: 'c2', shape: 'rect', x: 19 * k, y: 0, w: 7 * k, h: 5 * k, roof: false });
      t.eq([!!M().fx.find((f) => f.id === 'yf18r'), !!M().fx.find((f) => f.id === 'yf18b')], [true, false], 'Erase across roof and blood: the blood goes, the roof stays');
      t.handle('fx.cut', { mapId: id, sid: 'c3', shape: 'rect', x: 19 * k, y: 0, w: 7 * k, h: 5 * k, roof: true });
      t.ok(!M().fx.find((f) => f.id === 'yf18r'), 'with Indoors in hand the stroke cuts the roof');
      // YH12: Alt with Wall in hand takes the wall clicked; with Pillar a drag takes the pillars in the box
      t.handle('os.add', { mapId: id, items: [{ kind: 'line', pts: [[6 * k, 6 * k], [9 * k, 6 * k]], w: 0.5 * k, h: 1, mat: 'stone_wall' }, { kind: 'pillar', pts: [[15 * k, 7 * k]], r: 0.5 * k, mat: 'stone_wall' }, { kind: 'pillar', pts: [[17 * k, 7 * k]], r: 0.5 * k, mat: 'stone_wall' }] }); await t.settle();
      await group('structure'); await tab('wall');
      await t.g(`(() => { const d = Play.OS.pointerDown({ altKey: true }, { x: ${7.5 * k}, y: ${6.05 * k} }); Play.OS.pointerUp(d); })()`);
      await t.until(() => !M().os.items.some((x) => x.kind === 'line'), 4000, 'Alt click on the wall: it goes');
      t.eq(M().os.items.filter((x) => x.kind === 'area').length, 1, 'the floor stays');
      await tab('pillar');
      await t.g(`(() => { const d = Play.OS.pointerDown({ altKey: true }, { x: ${14 * k}, y: ${6 * k} }); Play.OS.pointerMove(d, { altKey: true }, { x: ${18 * k}, y: ${8 * k} }); window.__zap = document.querySelectorAll('.os-preview rect').length; Play.OS.pointerUp(d); })()`);
      await t.until(() => !M().os.items.some((x) => x.kind === 'pillar'), 4000, 'Alt drag over the pillars: both go');
      // YH15.9: a window there, a click with Door in hand: a door in its place
      t.handle('os.door', { mapId: id, x1: 2 * k, y1: 10 * k, x2: 3 * k, y2: 10 * k, door: 1, kind: 'window' }); await t.settle();
      await tab('door');
      await t.g(`(() => { const d = Play.OS.pointerDown({}, { x: ${2.5 * k}, y: ${10 * k} }); Play.OS.pointerUp(d); })()`);
      await t.until(() => M().os.doors.length === 1 && M().os.doors[0].kind !== 'window', 4000, 'the door in place of the window');
      t.eq(M().os.doors.length, 1, 'one door, the window gone');
      // YH20: a door only on a wall: none in the middle of the room, none in empty space; one on the room's edge
      await t.g(`(() => { for (const p of [[${5 * k}, ${4.5 * k}], [${30 * k}, ${15.5 * k}]]) { const d = Play.OS.pointerDown({}, { x: p[0], y: p[1] }); Play.OS.pointerUp(d); } })()`); await t.sleep(400);
      t.eq(M().os.doors.length, 1, 'a click in the middle of the room or in empty space: no door');
      await t.g(`(() => { const d = Play.OS.pointerDown({}, { x: ${20 * k}, y: ${5.5 * k} }); Play.OS.pointerUp(d); })()`);
      await t.until(() => M().os.doors.length === 2, 4000, 'a door on the edge of the room');
      // YH28: stairs dragged right to left: the preview has steps and an arrow pointing left
      await tab('stairs');
      t.eq(await t.g(`(() => { const d = Play.OS.pointerDown({}, { x: ${8 * k}, y: ${3 * k} }); Play.OS.pointerMove(d, {}, { x: ${5 * k}, y: ${4 * k} }); const a = document.querySelector('.os-preview .os-stairs-arrow'); const r = a ? a.getAttribute('data-dir') : null; Play.OS.pointerUp(d); return r; })()`), '2', 'the stairs preview: an arrow pointing left');
      await tab('door');
      // YH13: Y again: the next tool of Structure
      t.gm().webContents.focus();
      await t.key('Y');
      t.eq(await OSq('O.tool'), 'window', 'Door in hand, Y again: Window, the next tool of Structure');
      await t.g(`Play.setTool('select')`); await t.sleep(200);
      await t.key('Y');
      t.eq(await t.tool(), 'oldschool', 'Y: Draw in hand');
      // YH15.6: Higher at three: greyed, the tip says why
      await group('terrain'); await tab('room');
      await t.g(`(() => { for (let i = 0; i < 4; i++) document.querySelector('#pop .os-level [data-v="higher"]').click(); })()`); await t.sleep(300);
      t.eq(await t.g(`(() => { const b = document.querySelector('#pop .os-level [data-v="higher"]'); return [b.getAttribute('aria-disabled'), b.dataset.tip, Play.ui.os.level]; })()`), ['true', 'Three levels is the most', 3], 'Higher at three: greyed, with its reason');
      await t.g(`document.querySelector('#pop .os-level [data-v="now"]').click()`); await t.sleep(200);
      // YH15.3: a tile from "+" takes the least used place
      const row = await t.g(`[...document.querySelectorAll('#pop .os-floors .tile[data-v]')].map((b) => b.dataset.v)`);
      const other = await t.g(`(() => { const row = ${JSON.stringify(row)}; return Oldschool.FLOORS.map((f) => Oldschool.relOf(f)).find((x) => !row.includes(x)) || null; })()`);
      if (row.length === 4 && other) {
        await t.g(`(() => { const r = ${JSON.stringify(row)}; const now = Date.now(); Play.ui.os.usedAt = { ['t:' + r[0]]: now - 1000, ['t:' + r[1]]: now - 9000, ['t:' + r[2]]: now - 500, ['t:' + r[3]]: now - 2000 }; })()`);
        await t.g(`Play.OS.useTile({ rel: ${JSON.stringify(other)}, builtin: true, squares: 4 })`); await t.sleep(400);
        const row2 = await t.g(`[...document.querySelectorAll('#pop .os-floors .tile[data-v]')].map((b) => b.dataset.v)`);
        t.eq(row2, [row[0], other, row[2], row[3]], 'the new tile in the place of the one used least lately, the others stay', { row, row2 });
        t.ok(await t.g(`!!document.querySelector('#pop .os-floors .tile.on .os-tile-grid')`), 'the picked tile has its grid button');
      } else t.ok(false, 'a row of four tiles and one more to pick', { row, other });
      // YH27: the floor's "+" opens Floor tiles; another group closes it
      await t.g(`document.querySelector('#pop .os-tile-list').click()`); await t.sleep(300);
      t.eq(await t.g(`(() => { const e = document.querySelector('.fp[data-id="ostiles"] .fp-title'); return e ? e.textContent : null; })()`), 'Floor tiles', 'the "+" opens Floor tiles');
      await group('structure');
      t.ok(await t.g(`!document.querySelector('.fp[data-id="ostiles"]')`), 'another group: the list closes');
      await group('terrain');
      // YH14: the sun dial held: the hint on the map at once
      await t.g(`document.querySelector('#pop .os-mapbtn').click()`); await t.sleep(500);
      const dial = await t.g(`(() => { const d = document.querySelector('.os-sun-dial'); if (!d) return null; const r = d.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 4 }; })()`);
      if (dial) {
        await t.mouse('mouseMove', dial.x, dial.y); await t.mouse('mouseDown', dial.x, dial.y); await t.sleep(80);
        t.ok(await t.g(`!!document.querySelector('.os-preview .os-sunhint')`), 'the sun dial held: the hint shows on the map');
        await t.mouse('mouseUp', dial.x, dial.y); await t.sleep(150);
        t.ok(await t.g(`!document.querySelector('.os-preview .os-sunhint')`), 'let go: the hint goes, the real paint follows');
      } else t.ok(false, 'the Map settings card with its sun dial');
    } finally {
      await t.g(`(() => { Object.assign(Play.ui.os, { level: 0, edge: 'walls', tex: false, fx: null, tool: 'room', erase: 'box' }); Play.closePop(); Play.setTool('select'); })()`);
      t.handle('map.remove', { id }); await t.settle();
    }
  }, { ms: 120000 });

  // YH30 to YH34 (audit 12 Dec 2026): Draw's door pictures, its side tabs and card, Texture and Style, words, Map settings
  area.deep('Draw: door kinds as pictures; side tabs first for Tab, no tip on the open group; the card fades; Style hints, No floor here, its colour; drawn maps numbered; Undo toasts stay; the sun dial\'s keys', async (t) => {
    const ch = t.store.cur.meta.chapters[0];
    const id2 = t.handle('map.add', { chapterId: ch.id, oldschool: true }).id;
    const id = t.handle('map.add', { chapterId: ch.id, oldschool: true }).id;
    try {
      t.ok(t.store.map(id).name !== t.store.map(id2).name, 'YH33: two new drawn maps, two names', [t.store.map(id).name, t.store.map(id2).name]);
      t.handle('map.remove', { id: id2 }); await t.settle();
      await t.until(() => t.g(`Play.state() && Play.state().map && Play.state().map.id === ${JSON.stringify(id)}`), 8000, 'the drawn map to open');
      const k = t.store.map(id).grid.size; const M = () => t.store.map(id);
      await t.g(`(() => { Play.closePop(); Play.setTool('oldschool'); Play.openPop('oldschool'); })()`); await t.sleep(600);
      const group = async (g) => { await t.g(`document.querySelector('#pop .os-groups .tile[data-g="${g}"]').click()`); await t.sleep(350); };
      const tab = async (v) => { await t.g(`document.querySelector('#pop .os-tabs2 .tile[data-v="${v}"]').click()`); await t.sleep(350); };
      // YH31.2 and .3: the side tabs stand before the panel's body; the open group has no tip
      t.ok(await t.g(`(() => { const a = document.querySelector('#pop > .os-groups'); const b = document.querySelector('#pop > .pop-body'); return !!a && !!b && !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); })()`), 'YH31: Tab reaches the side tabs before the panel');
      await group('structure');
      t.eq(await t.g(`[document.querySelector('#pop .os-groups .tile.open').hasAttribute('data-tip'), document.querySelector('#pop .os-groups .tile[data-g="terrain"]').hasAttribute('data-tip')]`), [false, true], 'YH31: no tip on the open group, the others keep theirs');
      // YH30: the door's kinds are pictures of the leaves
      await tab('door');
      t.eq(await t.g(`[...document.querySelectorAll('#pop .os-leaf.os-picks .os-pick')].map((b) => [b.textContent.trim(), /leaf_|portcullis/.test(b.querySelector('.os-leafart').style.backgroundImage)])`), [['Wood', true], ['Iron', true], ['Stone', true]], 'YH30: the door kinds as pictures');
      await t.clickText('#pop .seg-btn', 'See-through'); await t.sleep(300); t.eq(await t.g(`[...document.querySelectorAll('#pop .os-leaf.os-picks .os-pick')].map((b) => b.textContent.trim())`), ['Portcullis', 'Wire'], 'the see-through ones are a kind of their own'); await t.clickText('#pop .seg-btn', 'Door'); await t.sleep(300);
      // YH31.5: another tool: the card's picture before fades over the new one for a moment
      t.eq(await t.g(`new Promise((ok) => { document.querySelector('#pop .os-tabs2 .tile[data-v="window"]').click(); setTimeout(() => ok(document.querySelectorAll('#pop .os-prev .os-art').length), 50); })`), 2, 'YH31: both pictures in the card just after a pick');
      await t.sleep(300);
      t.eq(await t.g(`document.querySelectorAll('#pop .os-prev .os-art').length`), 1, 'and then only the new one');
      // YH32.1: Style's hint follows its tab
      await group('style'); await tab('fxs-erase');
      t.ok(/effects/.test(await t.g(`document.querySelector('#toolhint').textContent`)), 'YH32: Style → Erase: the hint speaks of effects', await t.g(`document.querySelector('#toolhint').textContent`));
      // YH32.5: the picked effect in Style's colour
      t.eq(await t.g(`getComputedStyle(document.querySelector('#pop .os-fxkinds .os-pick.on')).borderTopColor`), 'rgb(147, 169, 230)', 'YH32: the picked effect wears Style\'s colour');
      // YH32.2: Style → Fill on nothing: nothing added, No floor here
      await tab('fxs-fill');
      const n0 = M().os.items.length;
      await t.g(`Play.OS.pointerDown({}, { x: ${30.5 * k}, y: ${30.5 * k} })`); await t.sleep(500);
      t.eq(M().os.items.length, n0, 'YH32: Style → Fill over nothing adds nothing');
      t.ok(await t.g(`[...document.querySelectorAll('.toast')].some((x) => /No floor here/.test(x.textContent))`), 'YH32: and says No floor here');
      // YH33.5: a box drawn: its Undo toast still there after 3 s
      await group('terrain'); await tab('room');
      await t.g(`(() => { const d = Play.OS.pointerDown({}, { x: ${k}, y: ${k} }); Play.OS.pointerMove(d, {}, { x: ${4 * k}, y: ${4 * k} }); Play.OS.pointerUp(d); })()`);
      await t.until(() => M().os.items.length > n0, 4000, 'the box drawn');
      await t.sleep(3000);
      t.ok(await t.g(`[...document.querySelectorAll('.toast')].some((x) => !x.classList.contains('out') && x.querySelector('.toast-undo'))`), 'YH33: the Undo toast is still there after 3 s');
      // YH34.2: the sun dial: Down turns it, Shift a big step, Home back
      await t.g(`document.querySelector('.os-sun-dial') ? 0 : document.querySelector('#pop .os-mapbtn').click()`); await t.sleep(500);
      const sun = () => (M().os.sun ?? 135);
      const press = (key, shift) => t.g(`(() => { const d = document.querySelector('.os-sun-dial'); d.focus(); d.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, shiftKey: ${!!shift}, bubbles: true })); return 0; })()`);
      const s0 = sun();
      await press('ArrowDown'); await t.until(() => sun() !== s0, 2000, 'Down turns the sun');
      t.eq(sun(), (s0 + 15) % 360, 'YH34: Down: 15° one way');
      await press('ArrowUp', true); await t.until(() => sun() === (s0 + 15 - 45 + 360) % 360, 2000, 'Shift + Up: 45° the other way');
      await press('Home'); await t.until(() => sun() === 135, 2000, 'Home: back to the start');
    } finally {
      await t.g(`(() => { Object.assign(Play.ui.os, { level: 0, edge: 'walls', tex: false, fx: null, tool: 'room', erase: 'box' }); Play.closePop(); Play.setTool('select'); })()`);
      if (t.store.map(id2)) t.handle('map.remove', { id: id2 });
      t.handle('map.remove', { id }); await t.settle();
    }
  }, { ms: 120000 });

  // (22 Dec 2026, Glinn: two-tone icons "everywhere on the app and a switch to the old boring ones in the settings")
  area.quick('two-tone icons: another picture under Cyberpunk RED, the button\'s own colour on a coloured button; Settings → Icons: Plain brings the old ones back on both screens', async (t) => {
    const was = { icons: t.settings.icons || 'own', rules: t.settings.rules };
    const look = () => t.g(`(() => { const b = document.querySelector('.rail-btn[data-id="fx"]'); const on = (s) => { const e = b.querySelector(s); return !!e && getComputedStyle(e).display !== 'none'; }; return [on('.io'), on('.in.fa'), on('.in.cy')]; })()`);
    const tone = (col) => t.g(`(() => { const d = document.createElement('div'); d.style.color = '${col}'; d.innerHTML = icon('folder'); document.body.append(d); const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); c.fillStyle = getComputedStyle(d.querySelector('.tn')).fill; c.fillRect(0, 0, 1, 1); const p = [...c.getImageData(0, 0, 1, 1).data]; d.remove(); return p; })()`);
    try {
      await t.g("window.ts.settings({ icons: 'own', rules: 'dnd2014' })"); await t.settle();
      t.eq(await look(), [false, true, false], 'the torch in fantasy');
      const near = (a, b) => a.slice(0, 3).every((v, i) => Math.abs(v - b[i]) < 14);
      const grey = await tone('#9b968b'); t.ok(near(grey, [227, 150, 62]), 'on a grey icon the part is the accent', grey);
      const red = await tone('#e4675e'); t.ok(near(red, [228, 103, 94]), 'on a red one it is red', red);
      const ink = await tone('#1f1406'); t.ok(ink[0] < 70, 'dark ink on a bright button: dark', ink);
      await t.g("window.ts.settings({ rules: 'cpred' })"); await t.settle();
      t.eq(await look(), [false, false, true], 'the burning barrel under Cyberpunk RED');
      await t.g("window.ts.settings({ icons: 'plain' })"); await t.settle();
      t.eq(await look(), [true, false, false], 'Plain: the old flame');
      t.eq(await t.t("document.documentElement.dataset.icons"), 'plain', 'the TV too');
    } finally { await t.g(`window.ts.settings(${JSON.stringify(was)})`); await t.settle(); }
  });
};
