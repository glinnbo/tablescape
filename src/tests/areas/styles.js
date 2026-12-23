// Table styles: every style changes maps, shows portraits and dresses the turn order and the round
'use strict';

// style -> the look it is built on (a style of its own, or a variant of another)
const STYLES = { ink: 'ink', blood: 'ink', smoke: 'smoke', arcane: 'smoke', parchment: 'parchment', old: 'parchment', embers: 'embers', witchfire: 'embers', stone: 'stone', ice: 'stone',
  meadow: 'meadow', autumn: 'meadow', city: 'city', slums: 'city', winter: 'winter', christmas: 'winter', sand: 'sand', ash: 'sand', dungeon: 'dungeon', necro: 'necro', bloodcrypt: 'necro', forest: 'forest', jungle: 'forest',
  neon: 'neon', glitch: 'glitch', data: 'data', lockdown: 'lockdown', crime: 'crime', corp: 'corp' };
// the pictures each look draws with (table-looks.js NEEDS)
const NEEDS = { stone: ['rockface', 'iceface', 'stone', 'ice'], city: ['cloth', 'crest', 'planks'], meadow: ['grass', 'leaves'], winter: ['snow', 'snowbank', 'flakes', 'canopy', 'moments/frost.webp'],
  sand: ['sand', 'ashground', 'dune', 'ashheap'], dungeon: ['iron', 'grate'], necro: ['crypt2', 'bones'], forest: ['canopy', 'jcanopy', 'leaves', 'petals', 'forestfloor', 'jfloor'],
  neon: ['walldark', 'neonedge', 'ledgewet', 'neonframe'], glitch: ['ledgeblack'], data: ['hudring'], lockdown: ['shutter', 'hazard', 'ledgedark', 'lensred', 'lensamber'], crime: ['barrier', 'tape', 'lensred', 'lensblue', 'tiles/weathered_slabs.webp'] };
// the quick level runs the newest ones and the plain one; the deep level all the others
const QUICK = ['ink', 'neon', 'glitch', 'data', 'lockdown', 'crime', 'corp'];

module.exports = (area) => {
  area.title('Table styles');
  let style0 = null; let looks0 = null;
  area.before(async (K) => { looks0 = JSON.parse(JSON.stringify(K.settings.looks || null)); await K.openDemo(); await K.send(); style0 = K.settings.tableStyle; });

  // (Glinn, after Beta 3.70) what a new Tablescape starts with
  area.quick('a new Tablescape starts with Embers for a new map, the turn order and the round, and Dirty parchment for Conversation', async (t) => {
    t.eq(looks0, { map: 'embers', talk: 'old', init: 'embers', round: 'embers' }, 'the looks before anything was set');
    const ds = await t.t(`Object.assign({}, document.body.dataset)`);
    t.eq([ds.lookInit, ds.lookRound, ds.vTalk || ''], ['embers', 'embers', 'old'], 'and so on the TV');
    await t.g(`App.openOptions('looks')`);
    const rows = await t.until(async () => { const r = await t.g(`[...document.querySelectorAll('.part-row .part-pick span')].map((x) => x.textContent)`); return r.length === 4 && r; }, 4000, 'the four parts in Options');
    t.eq(rows, ['Embers', 'Dirty parchment', 'Embers', 'Embers'], 'Options → Looks shows them');
  });

  area.quick('Options → Looks offers every style, and the app knows no other', async (t) => {
    await t.g(`App.openOptions('looks')`);
    const cards = await t.until(async () => { const c = await t.g(`[...document.querySelectorAll('.style-grid .style-card')].map((b) => b.dataset.v)`); return c.length && c; }, 4000, 'the style cards');
    t.eq([...cards].sort(), Object.keys(STYLES).sort(), 'the styles on offer (a new one needs its check here)');
    // (audit YO9) two groups, the campaign's own game first
    const heads = await t.g(`[...document.querySelectorAll('.style-groups .style-group-head')].map((x) => x.textContent)`);
    t.eq(heads, t.settings.rules === 'cpred' ? ['Cyberpunk', 'Fantasy'] : ['Fantasy', 'Cyberpunk'], 'the groups, the campaign\'s game first');
  });

  // (audit YO1) a part with a look of its own: a card asks once, and Yes puts every part in that style
  area.quick('a style card asks "All parts in …?" while a part has its own look, and Yes puts every part in it', async (t) => {
    await t.g(`window.ts.settings({ tableStyle: 'ink', looks: { map: 'embers', talk: 'old', init: 'embers', round: 'embers' } })`);
    await t.until(() => (t.settings.looks || {}).map === 'embers', 3000, 'parts with looks of their own');
    await t.g(`App.openOptions('looks')`);
    await t.until(() => t.g(`!!document.querySelector('.style-grid .style-card[data-v="stone"]')`), 4000, 'the Stone card');
    await t.g(`document.querySelector('.style-grid .style-card[data-v="stone"]').click()`);
    const q = await t.until(() => t.g(`(() => { const b = [...document.querySelectorAll('.modal-actions .btn.primary')].pop(); return b && b.textContent.trim(); })()`), 3000, 'the question');
    t.eq(q, 'All in Stone', 'the button that answers Yes');
    await t.g(`[...document.querySelectorAll('.modal-actions .btn.primary')].pop().click()`);
    await t.until(() => t.settings.tableStyle === 'stone' && ['map', 'talk', 'init', 'round'].every((k) => (t.settings.looks || {})[k] === 'style'), 3000, 'every part in the table style');
  });

  // (audit YO8) a whole style is tried from its card: it plays on the TV and nothing is set
  area.quick('the play mark on a style card tries it on the TV without setting it', async (t) => {
    await t.g(`App.openOptions('looks')`);
    await t.until(() => t.g(`!!document.querySelector('.style-card[data-v="forest"] .sc-try')`), 4000, 'the play mark on Forest');
    const style = t.settings.tableStyle;
    const n0 = (await t.tvDebug()).events.tries || 0;
    await t.g(`document.querySelector('.style-card[data-v="forest"] .sc-try').click()`);
    await t.until(async () => ((await t.tvDebug()).events.tries || 0) > n0, 4000, 'the try on the TV');
    t.eq(t.settings.tableStyle, style, 'the table style is as it was');
    await t.until(async () => ((await t.tvDebug()).events.tries || 0) >= n0 + 2, 8000, 'the round banner tried after the map');
    await t.sleep(4800); // (the TV shows the try's style for 4.5 s, then its own again)
  });

  // (audit YO22) a try that would show nothing says why
  area.quick('Try with no map on the table says "Send a map first"', async (t) => {
    const live = t.state.liveMapId;
    t.state.liveMapId = null;
    let r;
    try { r = t.handle('look.try', { what: 'map' }); } finally { t.state.liveMapId = live; }
    t.ok(r && r.ok === false && r.error === 'Send a map first', 'the reason', r);
  });

  const run = async (t, id) => {
    const base = STYLES[id];
    await t.g(`window.ts.settings({ tableStyle: ${JSON.stringify(id)}, looks: { map: 'style', talk: 'style', init: 'style', round: 'style' } })`);
    const ds = await t.until(async () => { const d = await t.t(`Object.assign({}, document.body.dataset)`); return d.lookInit === base && (d.vInit || '') === (id === base ? '' : id) && d; }, 5000, `the style ${id} to reach the TV`); // (the variant too: a variant follows its base style here, whose look is on the TV already)
    t.eq([ds.lookInit, ds.lookRound], [base, base], 'the look of the turn order and the round');
    t.eq([ds.vMap || '', ds.vTalk || '', ds.vInit || ''], id === base ? ['', '', ''] : [id, id, id], 'the variant on the TV');
    // (29 Nov 2026) what the style draws with is loaded and decoded ahead, not in the first moments of its first map change
    const need = NEEDS[base] || [];
    if (need.length) await t.until(async () => { const p = (await t.t('Looks.debug()')).pics; return need.every((n) => p[n] === 'decoded'); }, 8000, `the pictures of ${base} to be loaded and decoded ahead`);
    // a map change in this style: it covers the table, the new map is there, and it clears again
    const runs0 = ((await t.tvDebug()).mapLook || {}).runs || 0;
    const change0 = (await t.tvDebug()).mapChange;
    const next = t.store.allMapIds().find((x) => x !== t.state.liveMapId);
    await t.cmd('edit.open', { id: next });
    await t.send(next);
    if (base !== 'ink') {
      const look = await t.until(async () => { const d = (await t.tvDebug()).mapLook; return d && d.runs > runs0 && d.phase === 'idle' && d; }, 25000, 'the map change to run and clear');
      t.eq(look.kind, base, 'the map change that ran');
      t.eq(look.prepared, true, 'its pictures were there before its first frame');
      t.eq(await t.t(`document.querySelector('#table-maplook').childElementCount`), 0, 'what is left of it on the TV');
      // (Cyberpunk, 5 Dec 2026) Glitch tears the TV's own picture, taken as the change began
      if (base === 'glitch') t.ok(/^\d+x\d+$/.test(look.snap || '') && parseInt(look.snap, 10) >= 160, 'Glitch tore the picture of the TV', look.snap);
      // (Glinn, 11 Dec 2026) Christmas, a frosted window: the frost lies over the TV's own picture, blurred
      if (id === 'christmas') t.ok(/^\d+x\d+$/.test(look.snap || '') && parseInt(look.snap, 10) >= 160, 'Christmas frosted the picture of the TV', look.snap);
    }
    t.eq((await t.tvDebug()).liveId, next, 'the map on the TV');
    // (29 Nov 2026) the new map was loaded under the closed cover, and the cover opened on a map that was ready
    const ch = await t.until(async () => { const c = (await t.tvDebug()).mapChange; return c.runs > change0.runs && !c.covering && c; }, 25000, 'the change to be over'); // (22 Dec 2026: the cover stays until water, grass and cliffs are drawn; their shaders are made fresh in every test, about 7 s)
    t.ok(ch.loadedCovered === true && ch.ready && ch.ready.ok, 'loaded under the closed cover, opened on a ready map', ch);
    t.eq(ch.settled, true, 'the state was applied under the closed cover, not as it opened');
    // (the covers that carry something on the wind go on moving while the table is covered: leaves, snow, sand, sparks; 9 Dec 2026: the smoke's swirls)
    if (['smoke', 'embers', 'meadow', 'winter', 'sand', 'necro', 'forest', 'glitch'].includes(base)) t.ok(((await t.tvDebug()).mapLook || {}).idle >= 1, 'the cover went on moving while the table was covered', (await t.tvDebug()).mapLook);
    t.eq(ch.timedOut, change0.timedOut, 'without giving up the wait');
    // portraits in this style
    await t.cmd('talk.toggle', { path: t.lib('portraits')[0].path });
    await t.until(() => t.t(`!!document.querySelector('.tv-talk.on.look-${base}')`), 5000, `the Conversation screen in the ${base} look`);
    // tall trees stand behind the portraits in the woods, and nowhere else
    const trees = await t.until(async () => { const n = await t.t(`[...document.querySelectorAll('.tv-talk .talk-back')].map((b) => b.querySelectorAll('svg.tb-trees polygon, svg.tb-trees path').length)`); return (base !== 'forest' || n.every((x) => x > 0)) && n; }, 4000, 'the trees behind the portraits');
    t.ok(trees.length >= 1 && trees.every((x) => (base === 'forest' ? x > 3 : x === 0)), `trees behind the portraits only in the woods (${trees.join(', ')})`);
    // (Glinn, 30 Nov 2026) Deep dungeon: thin chains across the whole screen, from one long side to the other; no wall plates any more, and no chains in any other look
    const chains = await t.until(async () => { const c = await t.t(`(() => { const H = innerHeight; const W = innerWidth; const cs = [...document.querySelectorAll('.tv-talk .talk-span svg.tb-chainx')]; const g = document.getElementById('tb-link-a');
      return { n: cs.length, plates: document.querySelectorAll('.tv-talk .tb-hang').length, links: cs.map((s) => s.querySelectorAll('use').length), box: cs.map((s) => { const r = s.getBoundingClientRect(); return [r.left / W, r.top / H, r.right / W, r.bottom / H].map((v) => Math.round(v * 100) / 100); }),
        thick: g ? Math.round(g.getBBox().height / H * 1000) / 1000 : 0, sway: cs.map((s) => getComputedStyle(s).animationName), under: (() => { const sp = document.querySelector('.tv-talk .talk-span'); const sd = document.querySelector('.tv-talk .talk-side'); return !!sp && !!sd && !!(sp.compareDocumentPosition(sd) & Node.DOCUMENT_POSITION_FOLLOWING); })() }; })()`); return (base !== 'dungeon' || c.n > 0) && c; }, 4000, 'the chains');
    if (base === 'dungeon') {
      t.eq([chains.n, chains.plates], [6, 0], 'six chains, no wall plates');
      t.ok(chains.box.filter((b) => b[1] <= 0.02 && b[3] >= 0.98).length >= 4, 'most of them run from one long side to the other', chains.box);
      t.ok(Math.min(...chains.box.map((b) => b[0])) <= 0.02 && Math.max(...chains.box.map((b) => b[2])) >= 0.98, 'and together from the left end to the right', chains.box);
      t.ok(chains.links.every((n) => n >= 12) && chains.thick > 0.01 && chains.thick < 0.03, 'thin: a link under 3 % of the height wide', [chains.links, chains.thick]);
      t.ok(chains.sway.every((a) => a === 'tb-chain-sway'), 'they swing a little', chains.sway);
      t.eq(chains.under, true, 'under both sides: behind the portraits and the ledges');
    } else t.eq([chains.n, chains.plates], [0, 0], 'no chains in this look');
    // (bug hunt TV1, 30 Nov 2026) the grass the portraits stand in sways: the chains' sway had the same name and took it
    if (base === 'meadow') {
      const sway = await t.until(() => t.t(`(() => { const e = document.querySelector('.tv-talk .tb-grass'); const a = e && e.getAnimations().find((x) => x.animationName === 'tb-sway'); return a ? a.effect.getKeyframes().map((k) => k.transform) : null; })()`), 5000, 'the grass and its sway');
      t.ok(sway.length >= 2 && sway.every((x) => /skewX/.test(x)), 'the grass sways', sway);
    }
    const band = await t.until(async () => { const n = await t.t(`(document.querySelector('.tv-talk .talk-ink') || {}).innerHTML.length || 0`); return n > 20 && n; }, 4000, 'the band the portraits stand in');
    // (Glinn, 5 Dec 2026: "make the alarm lights a bit smaller") Crime scene: a light at each end of the band, about 6 % of
    // the height; (6 Dec 2026: "remove the large alarm lights, several tiny ones along the border") Lockdown: a row of tiny ones
    if (base === 'lockdown' || base === 'crime') {
      const lights = await t.t(`[...document.querySelectorAll('.tv-talk .talk-ink:not(.talk-ink-front) .cy-beacon')].map((b) => Math.round(b.getBoundingClientRect().height / innerHeight * 1000) / 1000)`);
      if (base === 'crime') t.ok(lights.length >= 2 && lights.every((x) => x > 0.04 && x < 0.08), 'its alarm lights, small', lights);
      else t.ok(lights.length >= 6 && lights.every((x) => x > 0.008 && x < 0.025), 'a row of tiny alarm lights', lights);
    }
    t.ok(band > 20, 'the band is drawn', band);
    // (Glinn, 11 Dec 2026) Christmas: frost and ice flowers along both long sides, a decorated spruce in two corners
    if (id === 'christmas') {
      const x = await t.until(async () => { const r = await t.t(`(() => { const cs = getComputedStyle(document.body); return { frost: document.querySelectorAll('.tv-talk .talk-ink:not(.talk-ink-front) .tb-xmas .xm-ferns').length, spruce: [...document.querySelectorAll('.tv-talk .talk-span .xm-tree')].map((e) => e.className), ferns: cs.getPropertyValue('--xmas-ferns').length > 1000, tree: cs.getPropertyValue('--xmas-tree').length > 1000 }; })()`); return r.frost === 2 && r.ferns && r.tree && r; }, 4000, 'the frost along both sides');
      t.eq([x.spruce, x.ferns, x.tree], [['xm-tree tr', 'xm-tree bl'], true, true], 'the spruce in two corners, and their pictures');
    }
    await t.until(() => t.t(`(() => { const i = document.querySelector('.tv-talk .talk-npc img'); return !!i && i.complete && i.naturalWidth > 0; })()`), 5000, 'the portrait');
    await t.cmd('talk.off', {});
    await t.until(async () => !(await t.t(`!!document.querySelector('.tv-talk.on:not(.leaving)')`)), 5000, 'the portraits to leave');
  };

  for (const id of Object.keys(STYLES)) {
    const what = `${id}: the map change runs and clears, portraits stand in its band, the turn order wears it`;
    if (QUICK.includes(id)) area.quick(what, (t) => run(t, id), { ms: 60000 }); else area.deep(what, (t) => run(t, id), { ms: 60000 });
  }

  // (bug hunt TV1, 30 Nov 2026) two animations of one name: the last one wins for both, and the first thing stops moving as it did
  area.quick('no animation name is used for two animations in the style sheets', async (t) => {
    const fs = require('fs'); const path = require('path');
    for (const file of [path.join(__dirname, '..', '..', 'renderer', 'styles.css'), path.join(__dirname, '..', '..', 'remote', 'app.css')]) {
      const seen = {};
      for (const m of fs.readFileSync(file, 'utf8').matchAll(/@keyframes\s+([\w-]+)/g)) seen[m[1]] = (seen[m[1]] || 0) + 1;
      t.ok(Object.keys(seen).length > 5, `${path.basename(file)} has its animations`, Object.keys(seen).length);
      t.eq(Object.keys(seen).filter((k) => seen[k] > 1), [], `names defined twice in ${path.basename(file)}`);
    }
  });

  area.quick('every picture a style uses is there', async (t) => {
    const fs = require('fs'); const path = require('path');
    const dir = path.join(__dirname, '..', '..', 'renderer');
    const used = new Set();
    for (const f of ['styles.css', 'table-looks.js', 'gm.js']) for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/looks\/([a-z0-9]+)\.webp/g)) used.add(m[1]);
    for (const m of fs.readFileSync(path.join(dir, 'table-looks.js'), 'utf8').matchAll(/pic\('([a-z0-9]+)'\)/g)) used.add(m[1]);
    for (const m of fs.readFileSync(path.join(dir, 'gm.js'), 'utf8').matchAll(/pic: '([a-z0-9]+)'/g)) used.add(m[1]);
    const missing = [...used].filter((n) => !fs.existsSync(path.join(dir, 'looks', `${n}.webp`)));
    t.eq(missing, [], 'pictures named in the code but not in looks/');
    t.ok(used.size >= 25, 'the styles use their pictures', used.size);
  });

  area.quick('the style chosen before is back', async (t) => {
    await t.g(`window.ts.settings(${JSON.stringify({ tableStyle: style0 || 'ink', ...(looks0 ? { looks: looks0 } : {}) })})`);
    await t.until(() => t.settings.tableStyle === (style0 || 'ink') && (!looks0 || (t.settings.looks || {}).talk === looks0.talk), 3000, 'the setting');
  });
};
