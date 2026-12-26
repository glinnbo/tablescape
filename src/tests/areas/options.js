// Options
'use strict';

// Beta 3.18: two panels, Tablescape settings (for every campaign) and Campaign settings (kept in the campaign)
const SECTIONS = [['check', 'Table check'], ['tv', 'TV'], ['picture', 'Picture'], ['tokens', 'Tokens'], ['sound', 'Sound'], ['perf', 'Performance'], ['screen', 'This screen'], ['library', 'Library']];
const CAMP = [['campaign', 'Campaign'], ['rules', 'Rules'], ['screens', 'Screens'], ['looks', 'Looks'], ['init', 'Initiative'], ['players', 'Seating'], ['tabletok', 'On the table']];

module.exports = (area) => {
  area.title('Options');
  area.before(async (K) => { await K.openDemo(); await K.send(); });

  const tabs = (t) => t.g(`[...document.querySelectorAll('.opt-tab')].map((b) => [b.dataset.id, b.textContent.trim()])`);
  area.quick('Tablescape settings lists the sections the app knows', async (t) => {
    await t.g(`App.openOptions()`);
    await t.until(() => t.g('App.optionsScope() === "app"'), 3000, 'Tablescape settings');
    t.eq(await tabs(t), SECTIONS, 'the sections (a new one needs a check here)');
    t.eq([await t.text('.opt-big'), await t.text('.opt-caption')], ['Tablescape settings', 'For every campaign'], 'its title');
  });

  area.quick('Campaign settings lists its sections; the link under them goes to Tablescape settings and back', async (t) => {
    await t.g(`App.openCampaignSettings()`);
    await t.until(() => t.g('App.optionsScope() === "camp"'), 3000, 'Campaign settings');
    t.eq(await tabs(t), CAMP, 'the sections (a new one needs a check here)');
    t.eq([await t.text('.opt-big'), await t.text('.opt-caption')], ['Campaign settings', t.store.cur.meta.name], 'its title, the campaign above it');
    await t.clickSel('.opt-other');
    await t.until(() => t.g('App.optionsScope() === "app"'), 3000, 'Tablescape settings');
    await t.clickSel('.opt-other');
    await t.until(() => t.g('App.optionsScope() === "camp"'), 3000, 'Campaign settings again');
    await t.g('App.closeOptions()');
  });

  for (const [id, label] of [...SECTIONS, ...CAMP]) {
    area.quick(`${CAMP.some((x) => x[0] === id) ? 'Campaign settings' : 'Tablescape settings'} → ${label} opens with its controls`, async (t) => {
      await t.g(`App.openOptions(${JSON.stringify(id)})`);
      await t.until(() => t.g(`App.optionsOpen() && document.querySelector('.opt-tab.on') && document.querySelector('.opt-tab.on').dataset.id === ${JSON.stringify(id)}`), 3000, `the ${label} section`);
      await t.sleep(250);
      t.ok((await t.text('.opt-title')).toLowerCase().includes(label.toLowerCase()), 'the title of the section', await t.text('.opt-title')); // (YS27: "On the table" is titled Tokens on the table)
      const info = await t.g(`(() => { const b = document.querySelector('.opt-body'); return { chars: b.textContent.length, controls: b.querySelectorAll('button, input, select, .seg, .toggle').length }; })()`);
      t.ok(info.chars > (id === 'players' || id === 'rules' ? 20 : 40) && info.controls >= 1, 'the section has content and controls', info); // (F4: Players is the seats alone now; Rules is the one choice)
    });
  }

  // YS27: no two sections share a name or an icon, across both lists; Picture's Reset has an Undo
  area.quick('No two settings sections share a name or icon; Picture Reset can be undone', async (t) => {
    const all = [];
    for (const open of ['App.openOptions()', 'App.openCampaignSettings()']) {
      await t.g(open); await t.sleep(200);
      all.push(...await t.g(`[...document.querySelectorAll('.opt-tab')].map((b) => [b.textContent.trim(), b.querySelector('svg') ? b.querySelector('svg').innerHTML : ''])`));
    }
    const dup = (i) => all.map((x) => x[i]).filter((v, k, a) => a.indexOf(v) !== k);
    t.eq(dup(0), [], 'names used twice');
    t.eq(dup(1).length, 0, 'icons used twice', all.filter((x) => dup(1).includes(x[1])).map((x) => x[0]));
    const br = () => t.g(`Play.state().settings.picture.brightness`);
    const b0 = await br();
    await t.g(`App.openOptions('picture')`);
    await t.until(() => t.findText('.opt-body', 'Brightness'), 3000, 'the Picture section');
    try {
      await t.g(`window.ts.settings({ picture: { brightness: 1.3 } })`);
      await t.until(async () => Math.abs((await br()) - 1.3) < 0.001, 3000, 'Brightness 130%');
      await t.clickText('.opt-body button', 'Reset');
      await t.until(async () => (await br()) === 1, 3000, 'Brightness back to 100%');
      await t.until(() => t.g(`!!document.querySelector('.toast .toast-undo, .toast button')`), 2000, 'a message with Undo');
      await t.g(`[...document.querySelectorAll('.toast button')].find((b) => /Undo/.test(b.textContent)).click()`);
      await t.until(async () => Math.abs((await br()) - 1.3) < 0.001, 3000, 'Undo brings Brightness 130% back');
    } finally { await t.g(`window.ts.settings({ picture: { brightness: ${JSON.stringify(b0 ?? 1)} } })`); await t.g('App.closeOptions()'); }
  });

  area.quick('YS9: Settings → Picture: the Brightness number can be typed, and one click puts it back', async (t) => {
    await t.g(`App.openOptions('picture')`);
    await t.until(() => t.rect('.pic-panel .ctl-slider output.typed'), 3000, 'the Brightness number');
    await t.sleep(250);
    await t.clickSel('.pic-panel .ctl-slider output.typed');
    await t.until(() => t.g(`document.activeElement && document.activeElement.classList.contains('ctl-type')`), 2000, 'a field to type in');
    await t.type('120'); await t.key('Enter');
    await t.until(async () => (await t.text('.pic-panel .ctl-slider output')) === '120%', 3000, 'Brightness 120 %');
    t.ok(true, 'typed: 120 %');
    await t.until(() => t.g(`!document.querySelector('.pic-panel .ctl-slider .ctl-back').hidden`), 2000, 'the arrow back');
    await t.clickSel('.pic-panel .ctl-slider .ctl-back');
    await t.until(async () => (await t.text('.pic-panel .ctl-slider output')) === '100%', 3000, 'Brightness back at 100 %');
    t.ok(await t.g(`document.querySelector('.pic-panel .ctl-slider .ctl-back').hidden`), 'back at its default, the arrow is gone');
    await t.g('App.closeOptions()');
  });

  // F4 (open point): the phones' rules have one home (Player phones); a player's speed is on their card
  area.quick('Campaign settings → Players keeps the seats only; the phones\' rules are in Player phones, the speed on the card', async (t) => {
    await t.g(`App.openOptions('players')`);
    await t.until(() => t.findText('.opt-body', 'Players sit on'), 3000, 'Players at the table');
    const body = await t.text('.opt-body');
    t.ok(!/Players move their tokens|Speed without a card|A trace of the steps|Pings on the table/.test(body), 'no phone rules here any more', body);
    await t.g('App.closeOptions()');
    await t.g(`Play.TB.openPanel('players')`);
    await t.until(async () => (await t.panels()).some((x) => x.id === 'players'), 4000, 'Player phones');
    const pp = await t.g(`document.querySelector('.fp[data-id="players"]').textContent`);
    t.ok(/Players move their tokens/.test(pp) && /A trace of the steps/.test(pp) && /Pings on the table/.test(pp) && !/Speed without a card/.test(pp), 'Player phones has them, without "Speed without a card"');
    await t.g(`Play.Floats.hide('players')`);
  });

  // G1 (open point): one Quality choice for the TV and your screen; 22 Dec 2026: four cards, a slider for each screen
  area.quick('Performance → Quality sets the TV and your screen together; each screen has its slider; the single settings are under Advanced', async (t) => {
    const s0 = { followAssets: t.settings.followAssets, basePreset: t.settings.basePreset, dmDetail: t.settings.dmDetail, tvDetail: t.settings.tvDetail, quality: t.settings.quality, gmAnim: t.settings.gmAnim, gmFx: t.settings.gmFx };
    await t.g(`App.openOptions('perf')`);
    await t.until(() => t.count('.opt-body .perf-card'), 3000, 'the Quality cards'); await t.sleep(700); // (the panel slides in: a click on its way met the card beside it)
    t.eq(await t.g(`[...document.querySelectorAll('.opt-body .perf-card b')].map((e) => e.textContent)`), ['Best', 'Balanced', 'Light', 'Low', 'Potato PC'], 'five cards');
    const adv = await t.g(`[...document.querySelectorAll('.opt-body details.opt-adv .ctl-label')].map((e) => e.textContent)`);
    for (const want of ['Maximum TV FPS', 'Effects resolution', 'Trees, water and glows', 'Crowds and conditions', 'Behind Talk and handouts', 'While the map moves', 'Preview FPS', 'Animated assets', 'Animation renderer', 'When the TV stutters']) t.has(adv, want, 'under Advanced');
    { // (Glinn 26 Dec 2026) a switch far down a long page pushed the whole panel up: its hidden box lay outside what scrolls
      const jump = await t.g(`(() => { const b = document.querySelector('.opt-body'); const d = [...b.querySelectorAll('details.opt-adv')]; for (const x of d) x.open = true; const all = [...b.querySelectorAll('.ctl-toggle input')]; const p = document.querySelector('.modal.options'); const out = []; for (const i of all) { i.closest('.ctl-toggle').scrollIntoView({ block: 'center' }); i.focus(); out.push(p.scrollTop + document.querySelector('.opt-main').scrollTop); p.scrollTop = 0; } for (const x of d) x.open = false; b.scrollTop = 0; return out; })()`);
      t.ok(jump.length >= 2 && jump.every((n) => n === 0), 'the panel stays where it is when a switch far down is used', jump);
    }
    const lit = () => t.g(`[...document.querySelectorAll('.opt-body .perf-card[aria-pressed="true"] b, .opt-body .perf-custom[aria-pressed="true"]')].map((e) => e.textContent).join()`);
    try {
      await t.g(`window.ts.settings({ followAssets: true })`);
      for (const [name, dm, tv, q, v] of [['Light', 25, 25, 'low', 'light'], ['Low', 0, 0, 'low', 'still'], ['Potato PC', -25, -25, 'low', 'still'], ['Best', 100, 100, 'high', 'smooth'], ['Balanced', 25, 50, 'medium', 'light']]) {
        await t.clickText('.opt-body .perf-card', name);
        await t.until(() => t.settings.dmDetail === dm && t.settings.tvDetail === tv && t.settings.quality === q && t.settings.gmAnim === v && t.settings.gmFx === v, 3000, `${name} to set the TV and your screen`).catch((e) => { throw new Error(`${e.message}: ${JSON.stringify([t.settings.dmDetail, t.settings.tvDetail, t.settings.quality, t.settings.gmAnim, t.settings.gmFx])}`); });
        await t.until(async () => (await lit()) === name, 2000, `${name} lit, and only that`);
      }
      await t.g(`window.ts.settings({ fxRes: 50 })`);
      await t.until(async () => (await lit()) === 'Custom', 2000, 'one setting of its own: Custom (YQ24.1)');
      await t.g(`window.ts.settings({ fxRes: 0 })`);
      // the limit for the map on the TV: the app's own list, back to none
      const mid = t.state.liveMapId; const cap = () => (t.settings.mapQuality || {})[mid] || null;
      if (mid) {
        await t.g(`(() => { const p = document.querySelector('.opt-body .perf-map .pick-btn'); p.value = 'low'; p.dispatchEvent(new Event('change', { bubbles: true })); })()`);
        await t.until(() => cap() === 'low', 3000, 'Low only for this map');
        await t.g(`(() => { const p = document.querySelector('.opt-body .perf-map .pick-btn'); p.value = ''; p.dispatchEvent(new Event('change', { bubbles: true })); })()`);
        await t.until(() => cap() === null, 3000, 'the limit gone');
      }
      const bench = await t.g(`(() => { const b = [...document.querySelectorAll('.opt-body .bench .btn')].find((x) => x.textContent.includes('Run benchmark')); const s = App.state.table; return b && { off: b.disabled, want: !s.open || !s.liveMapId || !!s.blackout, tip: b.dataset.tip }; })()`);
      t.ok(bench && bench.off === bench.want && (!bench.off || /first|Blackout/.test(bench.tip)), 'the benchmark is grey with the reason while there is nothing to measure (YQ24.2)', bench);
    } finally { await t.g(`window.ts.settings(${JSON.stringify(s0)})`); }
  });

  // 24 Dec 2026: the stop left of 0 % on both sliders
  area.quick('Potato PC: the TV shows what the players must see and stands still, the small TV picture comes on a click; the stutter message ends there; asked at a first start', async (t) => {
    const s0 = Object.fromEntries(['followAssets', 'basePreset', 'dmDetail', 'tvDetail', 'quality', 'gmAnim', 'gmFx', 'autoLower', 'fpsWatch'].map((k) => [k, t.settings[k]]));
    await t.g(`App.closeOptions()`);
    const own = await t.newMap('Potato', { tv: true }); const k = t.store.map(own).grid.size;
    const view = (js) => t.t(`(() => { const v = Table.liveView(); return ${js}; })()`);
    try {
      t.handle('fog.enabled', { enabled: false });
      for (const [i, preset] of ['lava', 'web', 'ice', 'darkness', 'critters', 'glow'].entries()) t.handle('fx.stroke', { mapId: own, id: `pot-${preset}`, preset, sid: 's1', r: k, pts: [(4 + 3 * i) * k, 5 * k, (5 + 3 * i) * k, 5 * k] });
      t.handle('fx.add', { mapId: own, kind: 'emitter', preset: 'campfire', x: 8 * k, y: 10 * k, r: k, bright: 20, dim: 40 });
      t.handle('spell.add', { mapId: own, name: 'Fire', shape: 'sphere', size: 10, x: 14 * k, y: 10 * k, mode: 'stay', skin: 'fire' });
      for (const tv of [0, -25]) {
        await t.g(`ts.settings({ basePreset: 'Custom', tvDetail: ${tv}, dmDetail: -25 })`);
        await t.until(() => view(`v.detail === ${tv} && v.stats.regions === 4 && v.stats.emitters === 1`), 4000, `lava, webs, ice, darkness and the fire on the TV at ${tv}`).catch(async (e) => { throw new Error(`${e.message}: ${JSON.stringify(await view('[v.detail, v.stats.regions, v.stats.emitters]'))}`); });
      }
      await t.until(() => view('!v.hasAnimation() && !v.raf && v.stats.critters === 0'), 6000, 'nothing moves on the TV, also with a spell area');
      let n = -1; // (the area just placed fades in first)
      await t.until(async () => { const was = n; await t.sleep(700); n = await view('v.stats.frames'); return n === was; }, 9000, 'no picture drawn while nothing happens');
      const asleep = () => t.g(`document.querySelector('.tc-shot').classList.contains('asleep')`);
      await t.until(asleep, 3000, 'the small TV picture rests');
      await t.g(`document.querySelector('.tc-look').click()`);
      await t.until(async () => !(await asleep()), 5000, 'a click brings it');
      await t.g(`ts.settings({ dmDetail: 0, tvDetail: 25, fpsWatch: true, autoLower: false })`);
      await t.until(async () => (await t.g('App.state.settings.tvDetail')) === 25 && !(await asleep()), 3000, 'back at 25 % it is there by itself');
      await t.g(`(() => { for (let i = 0; i < 5; i++) Play.simFps(9); })()`);
      await t.until(() => t.g(`/Potato PC/.test((document.querySelector('.fps-ask') || {}).textContent || '')`), 3000, 'after Low the message offers Potato PC');
      await t.g(`document.querySelector('.fps-ask .primary').click()`);
      await t.until(() => t.settings.tvDetail === -25 && t.settings.dmDetail === -25, 3000, 'both screens go there');
      await t.g(`ts.settings({ basePreset: 'Balanced', dmDetail: 25, tvDetail: 50 })`);
      await t.g(`void App.askPotato()`);
      await t.until(() => t.count('.modal.ask'), 3000, 'the question of a first start');
      await t.clickText('.modal.ask .btn', 'Potato PC');
      await t.until(() => t.settings.basePreset === 'Potato PC' && t.settings.dmDetail === -25 && t.settings.tvDetail === -25, 3000, 'both sliders far left');
    } finally { await t.g(`window.ts.settings(${JSON.stringify(s0)})`); }
  });

  area.quick('Advanced: the TV\'s light versions are set by hand, each on its own, against the slider; a Quality card puts them back to Auto', async (t) => {
    const KEYS = ['fxLight', 'fxSteps', 'backdrop', 'mapRest'];
    const s0 = Object.fromEntries(['followAssets', 'basePreset', 'dmDetail', 'tvDetail', ...KEYS].map((k) => [k, t.settings[k]]));
    const own = await t.newMap('By hand', { tv: true });
    const look = () => t.t(`(() => { const v = Table.liveView(); return [!!v.lite, !!v.crowdLite, !!v.condT, document.getElementById('table-stage').classList.contains('plain'), !!v.restLite].map(Number).join(''); })()`);
    const is = (want, what) => t.until(async () => (await look()) === want, 4000, what).catch(async (e) => { throw new Error(`${e.message}: ${await look()}`); });
    const pick = (label, v) => t.g(`[...document.querySelectorAll('.opt-body .opt-adv .ctl')].find((e) => (e.querySelector('.ctl-label') || {}).textContent === ${JSON.stringify(label)}).querySelector('.seg-btn[data-v="${v}"]').click()`);
    try {
      await t.send(own); await t.g(`App.openOptions('perf')`); await t.until(() => t.count('.opt-body .perf-card'), 3000, 'Performance'); await t.sleep(700);
      await t.g(`ts.settings({ basePreset: 'Custom', tvDetail: 100, fxLight: 'auto', fxSteps: 'auto', backdrop: 'auto', mapRest: 'auto' })`);
      await is('00000', 'all full at 100 %');
      await pick('Trees, water and glows', 'light'); await is('10000', 'only the trees, water and glows');
      await pick('Crowds and conditions', 'steps'); await is('11100', 'crowds and conditions too');
      await pick('Behind Talk and handouts', 'dim'); await is('11110', 'darkened behind Talk');
      await pick('While the map moves', 'rest'); await is('11111', 'resting while the map moves');
      await t.g(`ts.settings({ tvDetail: 25, fxLight: 'full', fxSteps: 'smooth', backdrop: 'blur', mapRest: 'move' })`); await is('00000', 'all full at 25 %');
      t.ok(await t.t('(() => { const v = Table.liveView(); return v.fullFx && v.quality === "low"; })()'), 'the full ones, on Low');
      await t.clickText('.opt-body .perf-card', 'Light');
      await t.until(() => KEYS.every((k) => t.settings[k] === 'auto'), 3000, 'a card: all on Auto'); await is('11111', 'as the slider says');
    } finally { await t.g(`window.ts.settings(${JSON.stringify(s0)})`); await t.g('App.closeOptions()'); }
  });

  area.quick('The GM preview at its smoothest draws its effects and travel in even steps, about 60 a second whatever the monitor shows; a change by hand is not held back', async (t) => {
    const s0 = { dmDetail: t.settings.dmDetail, travelRate: t.settings.travelRate };
    const own = await t.newMap('Sixty');
    try {
      await t.send(own); await t.g("ts.settings({ dmDetail: 100, travelRate: 'auto' })");
      await t.until(() => t.g("Play.view() && Play.view().fxMode === 'smooth'"), 4000, 'the smooth preview');
      // the refreshes between two pictures on a monitor of so many hertz, one refresh missed on the way
      const n = (hz, sliding) => t.g(`(() => { const V = Object.getPrototypeOf(Play.view()); const o = { gm: true, fxMode: 'smooth', travelRate: 'auto', frameDue: V.frameDue, beat: V.beat, previewGap: V.previewGap }; const seen = new Set(); let was = 0; let last = 0; for (let i = 1; i <= ${hz * 5}; i++) { if (i === ${hz * 2}) continue; const ms = 1000 + i * 1000 / ${hz} + (i % 3) * 0.05; o.beat(ms); if (o.frameDue(ms, 'next', last, o.previewGap(${sliding}))) { if (i > 60 && Math.abs(i - ${hz * 2}) > 9) seen.add(i - was); was = i; last = ms; } } return [...seen]; })()`);
      for (const [hz, want] of [[60, 1], [75, 1], [120, 2], [144, 2], [165, 2], [240, 4]]) for (const sliding of [false, true]) t.eq(await n(hz, sliding), [want], `${hz} Hz: a picture every ${want}. refresh`);
      // by hand: a picture on every refresh, though the last effect picture was only just drawn
      const by = await t.g(`(async () => { const v = Play.view(); const draw = v.drawFrame; let n = 0; v.drawFrame = function () { n++; return draw.call(this); }; try { for (let i = 0; i < 10; i++) { v.nextScene = performance.now() + 1000; v.redrawSoon(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); } } finally { delete v.drawFrame; v.nextScene = 0; } return n; })()`);
      t.ok(by >= 10, 'a change by hand is drawn at once', by);
    } finally { await t.g(`window.ts.settings(${JSON.stringify(s0)})`); }
  });

  area.quick('Advanced shows what each Quality card sets, as the TV and the preview draw it; picking the card\'s own value gives the row back to it', async (t) => {
    const KEYS = ['tvFps', 'fxRes', 'particles', 'treeShade', 'fxLight', 'fxSteps', 'backdrop', 'mapRest', 'travelRate'];
    const s0 = Object.fromEntries(['followAssets', 'basePreset', 'dmDetail', 'tvDetail', ...KEYS].map((k) => [k, t.settings[k]]));
    const own = await t.newMap('Rows', { tv: true });
    const ROWS = ['Maximum TV FPS', 'Effects resolution', 'Particle density', 'Living tree shadows', 'Trees, water and glows', 'Crowds and conditions', 'Behind Talk and handouts', 'While the map moves', 'Travel preview FPS'];
    const rows = () => t.g(`(() => { const all = [...document.querySelectorAll('.opt-body .opt-adv .ctl')]; return ${JSON.stringify(ROWS)}.map((n) => { const e = all.find((x) => (x.querySelector('.ctl-label') || {}).textContent === n); const on = e.querySelector('.seg-btn.on'); return on ? on.dataset.v : e.querySelector('.ctl-label').dataset.custom; }); })()`);
    // the same from what the two views really run with
    const real = async () => {
      const a = await t.t(`(() => { const v = Table.liveView(); return [String(v.tvFps), String(Math.round(v.qres * 100)), null, v.treeShadows === true ? 'full' : v.treeShadows || 'off', v.flatPreview ? 'Flat' : v.lite ? 'light' : 'full', v.condT ? 'steps' : 'smooth', document.getElementById('table-stage').classList.contains('plain') ? 'dim' : 'blur', v.restLite ? 'rest' : 'move']; })()`);
      const gap = await t.g("(() => { const v = Play.view(); const g = v.previewGap(true); return g === v.evenGap ? 17 : Math.round(g); })()"); return [...a, { 17: 'smooth', 33: '30', 50: '20', 83: 'light', 5000: 'Still' }[gap]];
    };
    const PART = { Best: '100', Balanced: '70', Light: '45', Low: '45', 'Potato PC': '45' };
    try {
      await t.send(own); await t.g(`App.openOptions('perf')`); await t.until(() => t.count('.opt-body .perf-card'), 3000, 'Performance'); await t.sleep(700);
      const seen = new Set();
      for (const name of Object.keys(PART)) {
        await t.clickText('.opt-body .perf-card', name); let r; let v;
        await t.until(async () => { r = await rows(); v = await real(); v[2] = PART[name]; return t.settings.basePreset === name && JSON.stringify(r) === JSON.stringify(v); }, 5000, `${name}: the rows as drawn`).catch(() => t.ok(false, `${name}: the rows as drawn`, { rows: r, drawn: v }));
        seen.add(r.join());
      }
      t.eq(seen.size, 5, 'every card shows rows of its own');
      // (Glinn 26 Dec 2026) this map limited: the slider, the cards and the rows show what the TV draws, the preview has its sign
      const tvAt = () => t.g(`(() => { const e = [...document.querySelectorAll('.perf-menu > .ctl')].find((x) => /^Player TV/.test((x.querySelector('.ctl-label') || {}).textContent || '')); return [Number(e.querySelector('input').value), e.querySelector('.perf-only').textContent, (document.querySelector('.perf-card[aria-pressed="true"] b') || {}).textContent || 'Custom', document.querySelector('.tc-low').hidden ? '' : document.querySelector('.tc-low').dataset.tip]; })()`);
      for (const [from, at, level, n, card, part] of [['Best', 100, 'medium', 50, 'Custom', '70'], ['Balanced', 50, 'low', 25, 'Light', '45']]) {
        await t.clickText('.opt-body .perf-card', from); await t.until(async () => t.settings.basePreset === from && (await tvAt()).join('|') === `${at}||${from}|`, 4000, `no limit: ${from}, no sign`);
        await t.g(`ts.settings({ mapQuality: { mapId: ${JSON.stringify(own)}, level: '${level}' } })`); let r; let v; let a;
        await t.until(async () => { r = await rows(); v = await real(); v[2] = part; a = await tvAt(); return JSON.stringify(r) === JSON.stringify(v) && a[0] === n && a[1] === 'Only Rows' && a[2] === card && a[3] === `Map performance lowered: ${level === 'low' ? 'Low' : 'Medium'}`; }, 5000, `limited to ${level}: the page as drawn`).catch(() => t.ok(false, `limited to ${level}: the page as drawn`, { rows: r, drawn: v, at: a }));
      }
      await t.g(`(() => { const i = [...document.querySelectorAll('.perf-menu > .ctl')].find((x) => /^Player TV/.test((x.querySelector('.ctl-label') || {}).textContent || '')).querySelector('input'); i.value = 100; i.dispatchEvent(new Event('input')); })()`);
      await t.until(async () => t.settings.tvDetail === 100 && !(t.settings.mapQuality || {})[own] && (await tvAt()).join('|') === '100||Custom|', 4000, 'the slider moved: for all maps, the limit gone');
      // the live display: both screens and the PC, in the fixed strip outside what scrolls
      const strip = () => t.g(`(() => { const e = document.querySelector('.opt-pin .perf-live'); return e && [...e.querySelectorAll('.pl-n b, .pl-load > span:nth-child(3n)')].map((x) => x.textContent); })()`);
      let s; await t.until(async () => { s = await strip(); return s && s.length === 4 && s.slice(0, 2).every((x) => /^(\d+|Idle)$/.test(x)) && /^\d+ %$/.test(s[3]); }, 12000, 'the live numbers').catch(() => t.ok(false, 'the live numbers', s));
      t.eq(await t.g(`document.querySelector('.opt-body').contains(document.querySelector('.perf-live'))`), false, 'fixed over the page');
      t.ok(require('../../pc-load').on(), 'the PC is measured while the page is open');
      await t.g(`App.openOptions('sound')`); await t.until(() => !require('../../pc-load').on(), 5000, 'and no longer on another page');
      await t.g(`App.openOptions('perf')`); await t.until(() => t.count('.opt-body .perf-card'), 3000, 'Performance again');
      const pick = (label, v) => t.g(`[...document.querySelectorAll('.opt-body .opt-adv .ctl')].find((e) => (e.querySelector('.ctl-label') || {}).textContent === ${JSON.stringify(label)}).querySelector('.seg-btn[data-v="${v}"]').click()`);
      await t.clickText('.opt-body .perf-card', 'Light'); await t.until(async () => t.settings.basePreset === 'Light' && (await rows())[1] === '60', 3000, 'Light');
      await pick('Effects resolution', 80); await t.until(async () => t.settings.fxRes === 80 && (await rows())[1] === '80' && (await real())[1] === '80', 3000, '80 % by hand');
      await pick('Effects resolution', 60); await t.until(async () => t.settings.fxRes === 0 && (await rows())[1] === '60', 3000, 'Light\'s own again');
      await t.until(() => t.g(`document.querySelector('.opt-body .perf-card[aria-pressed="true"] b')?.textContent === 'Light'`), 2000, 'the card is lit again');
    } finally { await t.g(`window.ts.settings(${JSON.stringify(s0)})`); await t.g('App.closeOptions()'); }
  });

  area.quick('The TV stutters: the GM screen and the TV go down in turns, the GM screen first; all keeps moving until Potato PC; a 4K TV has half resolution before Medium; Automatic does the same', async (t) => {
    const s0 = Object.fromEntries(['followAssets', 'basePreset', 'dmDetail', 'tvDetail', 'gmFx', 'gmAnim', 'fxRes', 'autoLower', 'fpsWatch'].map((k) => [k, t.settings[k]]));
    await t.g(`App.closeOptions()`); const own = await t.newMap('Stutter 4K', { tv: true });
    const bad = (w) => t.g(`(() => { for (let i = 0; i < 5; i++) { const v = App.state.view; v.world = { ...v.world, w: ${w} }; v.dpr = 1; Play.simFps(9); } const b = document.querySelector('.fps-ask'); return b ? b.textContent : ''; })()`);
    const now = () => { const x = t.settings; return [x.dmDetail, x.gmFx, x.fxRes, (x.mapQuality || {})[own] || '', x.tvDetail].join('|'); };
    const seen = (want) => t.until(() => now() === want && t.g(`(() => { const x = App.state.settings; return [x.dmDetail, x.gmFx, x.fxRes, (x.mapQuality || {})[${JSON.stringify(own)}] || '', x.tvDetail].join('|') === ${JSON.stringify(want)}; })()`), 4000, want).catch(() => t.eq(now(), want, 'the step'));
    const begin = async (auto) => { await t.g(`ts.settings({ followAssets: true, basePreset: 'Custom', dmDetail: 100, tvDetail: 100, fxRes: 0, fpsWatch: true, autoLower: ${auto}, mapQuality: { mapId: ${JSON.stringify(own)}, level: null } })`); await seen('100|smooth|0||100'); };
    const STEPS = [[/GM screen lighter/, '50|light|0||100'], [/half resolution/, '50|light|50||100'], [/Medium effects/, '50|light|50|medium|100'], [/GM screen simpler/, '25|light|50|medium|100'], [/Low effects/, '25|light|50|low|100'], [/both screens to Potato PC/, '-25|still|50|low|-25']];
    try {
      await t.until(() => t.g(`App.state.table.liveMapId === ${JSON.stringify(own)} && !App.state.table.loading`), 5000, 'the map on the TV');
      await begin(false);
      for (const [say, want] of STEPS) {
        const a = await bad(3840); t.ok(say.test(a), `the message before ${want}`, a); t.eq(/1920 × 1080/.test(a), /Medium effects|Low effects|Potato/.test(a), 'the word about 1080p with the steps of the TV\'s quality');
        await t.g(`document.querySelector('.fps-ask .primary').click()`); await seen(want);
      }
      await t.sleep(300); t.eq(await bad(3840), '', 'then nothing is left to ask');
      // a smaller TV: Medium at once after the GM screen; a preview standing still by hand stays so
      await begin(false); await t.g(`ts.settings({ gmFx: 'still', gmAnim: 'still' })`); await seen('100|still|0||100');
      await bad(1920); await t.g(`document.querySelector('.fps-ask .primary').click()`); await seen('50|still|0||100');
      const c = await bad(1920); t.ok(/Medium/.test(c) && !/1920/.test(c), 'a 1080p TV: Medium at once', c);
      await t.g(`(() => { document.querySelector('.fps-ask').remove(); Play.ui.fpsAsk = null; })()`);
      await begin(true); for (const [, want] of STEPS.slice(0, 5)) { t.eq(await bad(3840), '', 'Automatic does not ask'); await seen(want); }
      t.ok(/Potato PC/.test(await bad(3840)), 'only Potato PC is asked');
    } finally { await t.g(`(() => { const b = document.querySelector('.fps-ask'); if (b) b.remove(); Play.ui.fpsAsk = null; })()`); await t.g(`window.ts.settings(${JSON.stringify({ ...s0 })})`); }
  });

  // (Glinn 26 Dec 2026: "why do we not have the same slider for the GM screen?")
  area.quick('the GM screen\'s slider means what the TV\'s means, at 25 % it is light and moves; its rows under Advanced show and set what it draws', async (t) => {
    const KEYS = ['gmRes', 'gmParticles', 'gmTreeShade', 'gmLight', 'gmSteps'];
    const s0 = Object.fromEntries(['followAssets', 'basePreset', 'dmDetail', 'tvDetail', 'gmFx', 'gmAnim', ...KEYS].map((k) => [k, t.settings[k]]));
    const own = await t.newMap('Twin', { tv: true });
    const look = (v) => `(() => { const v = ${v}; return [v.detail, v.quality, Math.round(v.qres * 100), v.treeShadows === true ? 'full' : v.treeShadows || 'off', v.flatPreview, !!v.lite, !!v.condT, !!v.minimal].join('|'); })()`;
    const rows = () => t.g(`(() => { const g = [...document.querySelectorAll('.perf-group')].find((x) => x.querySelector('.opt-h').textContent === 'GM preview'); return ['Effects resolution', 'Particle density', 'Living tree shadows', 'Trees, water and glows', 'Crowds and conditions'].map((n) => { const e = [...g.querySelectorAll('.ctl')].find((x) => (x.querySelector('.ctl-label') || {}).textContent === n); const on = e.querySelector('.seg-btn.on'); return on ? on.dataset.v : e.querySelector('.ctl-label').dataset.custom; }).join('|'); })()`);
    const ROWS = { 100: '100|100|full|full|smooth', 75: '88|85|full|full|smooth', 50: '80|70|full|light|steps', 25: '60|45|full|light|steps', 0: '50|45|off|Flat|steps' };
    try {
      await t.send(own); await t.g(`App.openOptions('perf')`); await t.until(() => t.count('.opt-body .perf-card'), 3000, 'Performance'); await t.sleep(500);
      for (const n of [100, 75, 50, 25, 0]) {
        await t.g(`ts.settings({ followAssets: true, basePreset: 'Custom', dmDetail: ${n}, tvDetail: ${n}, gmRes: 0, gmParticles: 0, gmTreeShade: 'auto', gmLight: 'auto', gmSteps: 'auto' })`); let a; let b; let r;
        await t.until(async () => { a = await t.g(look('Play.view()')); b = await t.t(look('Table.liveView()')); r = await rows(); return a === b && a.startsWith(`${n}|`) && r === ROWS[n]; }, 5000, `${n} %`).catch(() => t.ok(false, `${n} %: both screens alike, and the rows`, { gm: a, tv: b, rows: r }));
      }
      await t.g(`ts.settings({ dmDetail: 25 })`); await t.until(() => t.g(`Play.view().fxMode === 'light' && !Play.view().flatPreview && !Play.view().stillVideo`), 3000, 'at 25 % it moves, 12 a second');
      await t.g(`ts.settings({ gmLight: 'full', gmRes: 100, gmTreeShade: 'ground', gmSteps: 'smooth', gmParticles: 25 })`);
      await t.until(async () => (await rows()) === '100|25|ground|full|smooth' && (await t.g(look('Play.view()'))) === '25|low|100|ground|false|false|false|false', 4000, 'set by hand').catch(async () => t.ok(false, 'set by hand', [await rows(), await t.g(look('Play.view()'))]));
      t.ok((await t.t(look('Table.liveView()'))).startsWith('0|'), 'the TV is not touched');
    } finally { await t.g(`window.ts.settings(${JSON.stringify(s0)})`); await t.g('App.closeOptions()'); }
  });

  area.quick('a setting made in Options is saved', async (t) => {
    const v0 = t.settings.gmAnim;
    await t.g(`window.ts.settings({ gmAnim: 'still' })`);
    await t.until(() => t.settings.gmAnim === 'still', 3000, 'the setting');
    await t.g(`window.ts.settings({ gmAnim: ${JSON.stringify(v0)} })`);
    await t.until(() => t.settings.gmAnim === v0, 3000, 'the setting to go back');
  });

  // Beta 3.17: the demo a new install starts with, for anyone who wants the newest one (or deleted theirs)
  area.quick('Library → Add the demo campaigns brings both demos in next to the other campaigns', async (t) => {
    const fs = require('fs'); const path = require('path');
    const root = require('../../library').root;
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'Campaigns' ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]));
    const before = new Set(walk(root));
    const ids0 = new Set(t.store.list().map((c) => c.id));
    let added = [];
    try {
      await t.g(`App.openOptions('library')`);
      await t.until(() => t.findText('.opt-body', 'Add the demo campaigns'), 3000, 'the button');
      await t.clickText('.opt-body button', 'Add the demo campaigns');
      await t.until(() => t.g(`!!document.querySelector('.tr-back.done')`), 30000, 'the demo to be unpacked');
      added = t.store.list().filter((c) => !ids0.has(c.id));
      t.ok(added.length === 2 && /^Demo: the maid's cottage/.test(added[0].name) && /^Demo: the milk alley/.test(added[1].name), 'the two demos, the cottage first', added.map((c) => c.name));
      t.ok(/Imported/.test(await t.text('.tr-back .tr-title')) && /10 maps/.test(await t.text('.tr-back .tr-line')), 'it says so', await t.text('.tr-back'));
      await t.clickText('.tr-back .tr-actions button', 'Done');
      await t.until(async () => !(await t.g(`!!document.querySelector('.tr-back')`)), 3000, 'the ring to close');
      t.ok(await t.g('App.optionsOpen()'), 'Options stay open');
    } finally {
      // what it brought goes again, so the later areas find the library as it was
      for (const c of added) { const dir = t.store.findDir(c.id); if (dir) fs.rmSync(dir, { recursive: true, force: true }); }
      for (const f of walk(root)) if (!before.has(f)) fs.rmSync(f, { force: true });
      await t.g(`Home.refresh()`);
    }
  });

  // Beta 3.18: they live in the campaign and travel with it; switching campaigns switches them
  area.quick('Looks, Initiative, seats, phones, tokens on the table and the remote\'s buttons belong to the campaign; a new one starts like the last played', async (t) => {
    const fs = require('fs'); const path = require('path');
    const set = (p) => t.g(`window.ts.settings(${JSON.stringify(p)})`);
    const tb = () => (t.store.cur && t.store.cur.meta.table) || {};
    const A = t.store.cur.meta.id;
    const was = JSON.parse(JSON.stringify(tb()));
    const deck0 = JSON.parse(JSON.stringify(t.settings.remote.decks.phone));
    const pings0 = !(t.settings.players && t.settings.players.pings === false); // (P3: the campaign speed is gone; Pings stands in for the phones' rules)
    let B = null;
    try {
      await set({ tableStyle: 'meadow', initFoes: 'enemy', seats: 'one', tokens: { shadow: true } });
      await t.g(`window.ts.players('set', { pings: false })`);
      await t.g(`window.ts.remote('deck.set', { which: 'phone', deck: ${JSON.stringify({ ...deck0, pages: [[{ kind: 'moment', ref: 'nat20', label: 'Nat 20', icon: null }]] })} })`);
      const nat = (pages) => !!(pages && pages[0] && pages[0][0] && pages[0][0].ref === 'nat20');
      await t.until(() => tb().tableStyle === 'meadow' && tb().initFoes === 'enemy' && tb().seats === 'one' && tb().tokens && tb().tokens.shadow === true && tb().phones && tb().phones.pings === false && tb().deck && nat(tb().deck.phone), 3000, 'kept in the campaign');
      // a new campaign: like the one played last
      t.handle('campaign.create', { name: 'Settings test' });
      B = t.store.cur.meta.id;
      t.ok(B !== A, 'a new campaign is open');
      t.eq([tb().tableStyle, tb().seats, tb().phones.pings, nat(tb().deck.phone)], ['meadow', 'one', false, true], 'it starts like the one played last');
      await set({ tableStyle: 'ice', seats: 'both', tokens: { shadow: false, diag: 'one' } }); // (audit YM31: diagonals belong to the campaign too)
      await t.until(() => tb().tableStyle === 'ice' && tb().seats === 'both', 3000, 'its own');
      // each campaign brings its own back
      t.handle('campaign.open', { id: A });
      await t.until(() => t.settings.tableStyle === 'meadow' && t.settings.seats === 'one' && t.settings.tokens.shadow === true && t.settings.players.pings === false && nat(t.settings.remote.decks.phone.pages), 3000, 'the first campaign\'s again');
      t.ok(t.settings.tokens.diag !== 'one', 'YM31: the first campaign keeps its own diagonals', t.settings.tokens.diag);
      await t.until(async () => (await t.g('App.state.settings.tableStyle')) === 'meadow', 3000, 'the GM window knows it');
      t.handle('campaign.open', { id: B });
      await t.until(() => t.settings.tableStyle === 'ice' && t.settings.seats === 'both' && t.settings.tokens.shadow === false, 3000, 'the second\'s again');
      t.eq(t.settings.tokens.diag, 'one', 'YM31: and the second its own');
      // a campaign without them (saved before Beta 3.18) takes the ones set now
      t.handle('campaign.open', { id: A });
      const f = path.join(t.store.findDir(B), 'campaign.json');
      const m = JSON.parse(fs.readFileSync(f, 'utf8')); delete m.table; fs.writeFileSync(f, JSON.stringify(m));
      t.handle('campaign.open', { id: B });
      await t.until(() => tb().tableStyle === 'meadow' && t.settings.tableStyle === 'meadow', 3000, 'an older campaign takes the ones set now');
      // an adventure takes the looks, not this table's remote, phones and seats; a full copy takes all
      const Transfer = require('../../transfer');
      const out = (kind) => JSON.parse(Transfer.plan(t.store.findDir(A), { kind }).json[0].data).table || {};
      const adv = out('adventure'); const full = out('full');
      t.ok(adv.tableStyle === 'meadow' && adv.initFoes === 'enemy' && !adv.deck && !adv.phones && !adv.seats, 'as an adventure: the looks only', adv);
      t.ok(full.tableStyle === 'meadow' && full.seats === 'one' && full.phones && nat(full.deck && full.deck.phone), 'a full copy: all of it', full);
    } finally {
      await t.openDemo();
      await set({ tableStyle: was.tableStyle || 'ink', initFoes: was.initFoes || 'names', seats: was.seats || 'both', tokens: { shadow: !!(was.tokens && was.tokens.shadow), diag: (was.tokens && was.tokens.diag) || null } });
      await t.g(`window.ts.players('set', { pings: ${pings0} })`);
      await t.g(`window.ts.remote('deck.set', { which: 'phone', deck: ${JSON.stringify(deck0)} })`);
      if (B) {
        t.handle('campaign.delete', { id: B });
        for (const d of t.store.deleted().filter((x) => x.name === 'Settings test')) t.handle('campaign.purge', { key: d.key });
      }
      await t.send();
    }
    t.eq(t.settings.tableStyle, was.tableStyle || 'ink', 'the demo as it was');
  });

  // Beta 3.19: up and down go through the sections of both panels (a slider keeps its arrows)
  area.quick('the arrow keys go through the sections; a slider keeps them', async (t) => {
    const on = () => t.g(`(document.querySelector('.opt-tab.on') || {}).dataset.id`);
    await t.g(`App.openOptions('tv')`);
    await t.until(async () => (await on()) === 'tv', 3000, 'TV');
    t.gm().webContents.focus();
    await t.g(`document.activeElement && document.activeElement.blur()`);
    await t.key('Down');
    await t.until(async () => (await on()) === 'picture', 2000, 'down: Picture');
    await t.key('Up'); await t.key('Up');
    await t.until(async () => (await on()) === 'check', 2000, 'up twice: Table check');
    await t.key('Up');
    await t.until(async () => (await on()) === 'library', 2000, 'and round to the last');
    await t.g(`App.openOptions('screen')`);
    await t.until(async () => (await on()) === 'screen', 2000, 'This screen');
    await t.g(`document.querySelector('.opt-body input[type="range"]').focus()`);
    await t.key('Down');
    await t.sleep(300);
    t.eq(await on(), 'screen', 'a slider with the focus keeps the arrows');
    await t.g(`document.activeElement && document.activeElement.blur()`);
    await t.g(`App.openCampaignSettings('looks')`);
    await t.until(async () => (await on()) === 'looks', 2000, 'Campaign settings → Looks');
    await t.key('Down');
    await t.until(async () => (await on()) === 'init', 2000, 'down: Initiative');
    await t.g('App.closeOptions()');
  });

  // (audit YQ23) the spell sounds' slider says whose volume; Test says where the chime went
  area.quick('Sound: the volume names its sounds; Test says where it played', async (t) => {
    await t.g(`App.openOptions('sound')`);
    await t.until(() => t.g(`!!document.querySelector('.opt-body .sound-outs')`), 3000, 'the Sound page');
    const labels = await t.g(`[...document.querySelectorAll('.opt-body .ctl-label')].map((x) => x.textContent.trim())`);
    t.ok(!labels.includes('Volume') && labels.some((l) => /^Volume of .+ sounds$| and thunder$/.test(l)), 'not just "Volume" (YL18: Spells, areas and thunder)', labels);
    await t.g(`document.querySelector('.opt-body .sound-outs .sound-out-row .btn:not(.pick-btn)').click()`); // (YS10: the list of speakers is a button too; this is Test)
    await t.until(() => t.g(`(() => { const p = document.querySelector('.opt-body .sound-test-say:not([hidden])'); return p && p.textContent; })()`), 3000, 'the line under the row');
    t.ok(/^(Playing on |Not connected: played on the system speaker)/.test(await t.g(`document.querySelector('.opt-body .sound-test-say').textContent`)), 'it names the speaker');
    await t.g('App.closeOptions()');
  });
  area.quick('Esc closes Options', async (t) => {
    await t.g(`App.openOptions('tv')`);
    await t.until(() => t.g('App.optionsOpen()'), 3000, 'Options');
    t.gm().webContents.focus();
    await t.key('Escape');
    await t.until(async () => !(await t.g('App.optionsOpen()')), 3000, 'Options to close');
  });

  // Third Builder (third-small-labels): open points G2, G3
  area.quick('Options → TV: no Blackout switch; Video on the TV is under Advanced, named by what it does', async (t) => {
    await t.g(`App.openOptions('tv')`);
    await t.until(() => t.g(`!!document.querySelector('.opt-body .opt-adv')`), 3000, 'the TV page');
    const labels = await t.g(`[...document.querySelectorAll('.opt-body .ctl-label')].map((x) => x.textContent.trim())`);
    t.ok(!labels.includes('Blackout'), 'no Blackout switch on the TV page', labels);
    const adv = await t.g(`(() => { const d = [...document.querySelectorAll('.opt-body details.opt-adv')].find((x) => x.textContent.includes('Animated maps and overlays')); return d && { open: d.open, fold: d.querySelector('summary').textContent.trim(), opts: [...d.querySelectorAll('.seg-btn')].map((b) => b.textContent.trim()) }; })()`);
    t.ok(adv && !adv.open, 'the video choices are folded', adv);
    t.eq(adv && adv.fold, 'Video on the TV', 'the fold itself says what it is, no heading over it (YQ21.2)');
    t.ok(!(await t.g(`[...document.querySelectorAll('.opt-body h3.opt-h')].some((x) => x.textContent.trim() === 'Video on the TV')`)), 'no heading over a single fold');
    t.eq(adv && adv.opts, ['Best picture', 'Smoothest', 'Safest'], 'named by what they do');
    await t.g('App.closeOptions()');
  });
  // Beta 3.68 (Glinn): This screen → Corners: Sharp: square boxes, the panel and menus with cut corners; round things stay round
  area.quick('This screen → Corners: Sharp makes the GM window square; dots and faces stay round; Round brings it back', async (t) => {
    // every round thing of the stylesheet (50 %) is on the Sharp list, else Sharp would square it (the switch's knob on purpose)
    const css = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'renderer', 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const cut = css.indexOf('body.corners-sharp *:not(');
    const before = css.slice(0, cut); const sharp = css.slice(cut);
    const round = new Set(); const re = /([^{}]+)\{([^{}]*)\}/g; let m;
    while ((m = re.exec(before))) { if (!/border-radius\s*:\s*(50|100)%/.test(m[2])) continue; for (const x of m[1].split(',')) { const q = x.trim().replace(/\s+/g, ' '); if (q && !q.startsWith('@') && q !== '.switch::after') round.add(q.replace(/::?(before|after)$/, '')); } }
    const missing = [...round].filter((q) => !sharp.includes(q));
    t.eq(missing, [], 'every round thing is on the Sharp list (styles.css, the block at the end)');
    t.ok(await t.g(`document.body.classList.contains('corners-sharp')`), 'Sharp is the default (Beta 3.68)');
    await t.g(`window.ts.settings({ corners: 'round' })`);
    await t.until(() => t.g(`!document.body.classList.contains('corners-sharp')`), 3000, 'Round first');
    await t.g(`App.openOptions('screen')`);
    await t.until(() => t.g(`!!document.querySelector('.opt-body .seg[aria-label="Corners"]')`), 3000, 'Corners in This screen');
    await t.g(`document.querySelector('.opt-body .seg[aria-label="Corners"] .seg-btn[data-v="sharp"]').click()`);
    await t.until(() => t.g(`document.body.classList.contains('corners-sharp')`), 3000, 'Sharp on the GM window');
    t.eq(t.settings.corners, 'sharp', 'kept in the settings');
    await t.g('App.closeOptions()');
    await t.g(`Play.setTool('select'); Play.openPop('toolbox')`);
    await t.until(() => t.g(`!!document.querySelector('#pop.on .help-q')`), 3000, 'the Toolbox');
    const look = () => t.g(`(() => { const r = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).borderTopLeftRadius : null; };
      return { pop: getComputedStyle(document.getElementById('pop')).borderTopRightRadius, tile: r('#pop .tb-tile'), help: r('#pop .help-q'), clip: getComputedStyle(document.getElementById('pop')).clipPath !== 'none' }; })()`);
    let L = await look();
    t.ok(L.pop === '0px' && L.tile === '0px' && !L.clip, 'the panel and its tiles square, no cut corners (Glinn, 24 Nov)', L);
    t.eq(L.help, '50%', 'the round ? stays round');
    await t.g(`window.ts.settings({ corners: 'round' })`);
    await t.until(() => t.g(`!document.body.classList.contains('corners-sharp')`), 3000, 'Round again');
    L = await look();
    t.ok(L.pop !== '0px' && !L.clip, 'round again, no cut corners (Beta 3.68: the left edge of the panel lies against the rail, square in both)', L);
    await t.g(`Play.closePop()`);
    await t.g(`window.ts.settings({ corners: 'sharp' })`); // (back to the default for the checks after this one)
  });
  // (review 14 Dec 2026, point 10) a closing dialog fades as a copy in a shadow root, where "body.corners-sharp *" finds
  // no body: in Sharp the copy stays square, a switch's knob (::after) too; in Round it stays round
  area.quick('review 14 Dec, point 10: Corners: Sharp: a closing dialog\'s fading copy stays square, its ::after too', async (t) => {
    const fade = () => t.g(`(() => {
      const d = UI.dialog('Corners (test)', UI.h('div', { class: 'stack' }, UI.h('span', { class: 'switch' }), UI.h('div', { class: 'modal-actions' }, UI.h('button', { class: 'btn' }, 'Fine'))));
      const sw = d.el.querySelector('.switch'); const live = { box: getComputedStyle(d.el).borderTopLeftRadius, btn: getComputedStyle(d.el.querySelector('.btn')).borderTopLeftRadius, knob: getComputedStyle(sw, '::after').borderTopLeftRadius };
      d.close();
      const root = [...document.body.children].map((x) => x.shadowRoot).find((r) => r && r.querySelector('.modal-leave'));
      if (!root) return { live, ghost: null };
      const m = root.querySelector('.modal');
      return { live, ghost: { box: getComputedStyle(m).borderTopLeftRadius, btn: getComputedStyle(m.querySelector('.btn')).borderTopLeftRadius, knob: getComputedStyle(m.querySelector('.switch'), '::after').borderTopLeftRadius } };
    })()`);
    await t.g(`window.ts.settings({ corners: 'sharp' })`);
    await t.until(() => t.g(`document.body.classList.contains('corners-sharp')`), 3000, 'Sharp');
    let r = await fade();
    t.ok(r.ghost, 'the fading copy is there', r);
    t.eq(r.ghost, { box: '0px', btn: '0px', knob: '0px' }, 'Sharp: the copy, its button and the switch\'s knob square', r);
    await t.sleep(300);
    await t.g(`window.ts.settings({ corners: 'round' })`);
    await t.until(() => t.g(`!document.body.classList.contains('corners-sharp')`), 3000, 'Round');
    r = await fade();
    t.eq(r.ghost, r.live, 'Round: the copy as round as the dialog was', r);
    t.ok(r.live.box !== '0px', 'and that is round', r);
    await t.sleep(300);
    await t.g(`window.ts.settings({ corners: 'sharp' })`); // (back to the default)
    await t.until(() => t.g(`document.body.classList.contains('corners-sharp')`), 3000, 'Sharp again');
  });


  // (Glinn 25 Dec 2026) the calibration is kept per TV: another resolution of it scales, another TV goes by its diagonal
  area.quick('The calibration is kept per TV: it scales with the resolution, another TV reads Not calibrated, the old number still counts', async (t) => {
    const { screen } = require('electron');
    const was = { tvPpi: structuredClone(t.settings.tvPpi || {}), ppi: t.settings.ppi, tips: structuredClone(t.settings.tips || {}) };
    const d = screen.getDisplayMatching(t.gm().getBounds()); const key = `${d.label || 'Display'}|${d.size.width}x${d.size.height}`;
    const view = async () => { t.broadcast(); await t.settle(); return t.g(`(() => { const v = Play.state().view; return { cal: v.calibrated, ppi: v.ppi, w: v.inches.w, diag: Math.hypot(v.world.w, v.world.h) / v.diagonal }; })()`); };
    const near = (a, b, what) => t.ok(Math.abs(a - b) < 0.01, what, [a, b]);
    try {
      t.settings.tvPpi = {}; t.settings.ppi = null;
      await t.g(`window.ts.settings({ ppi: 100 })`);
      let v = await view();
      t.ok(v.cal && t.settings.tvPpi[key] && t.settings.ppi === null, 'calibrated: kept with this display', t.settings.tvPpi);
      near(v.ppi, 100, 'the number set is the number used');
      await t.g(`window.ts.settings({ ppi: null })`);
      v = await view(); t.ok(!v.cal, 'Use the diagonal'); near(v.ppi, v.diag, 'the size from the diagonal');
      await t.g(`window.ts.settings({ ppiBack: true })`);
      v = await view(); t.ok(v.cal, 'its Undo'); near(v.ppi, 100, 'the same number again');
      if (d.label) { // (the table is a window here: it shows the display's whole table, 1920 wide)
        t.settings.tvPpi = { [`${d.label}|3840x2160`]: { ppi: 96, w: 3840 } };
        v = await view(); t.ok(v.cal, 'the same TV at another resolution: calibrated'); near(v.w, 40, 'the table is as wide as it was: 40 inches');
      }
      t.settings.tvPpi = { 'Another TV|3840x2160': { ppi: 96, w: 3840 } };
      v = await view(); t.ok(!v.cal, 'another TV\'s number is not this one\'s'); near(v.ppi, v.diag, 'by the diagonal');
      t.settings.tvPpi = {}; t.settings.ppi = 90;
      v = await view(); t.ok(v.cal, 'the one number of before still counts, until a TV takes it'); near(v.ppi, 90, 'as it was');
    } finally { t.settings.tvPpi = was.tvPpi; t.settings.ppi = was.ppi; t.settings.tips = was.tips; t.broadcast(); await t.settle(); }
  });
};
