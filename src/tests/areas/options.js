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
    await t.until(() => t.count('.opt-body .perf-card'), 3000, 'the Quality cards');
    t.eq(await t.g(`[...document.querySelectorAll('.opt-body .perf-card b')].map((e) => e.textContent)`), ['Best', 'Balanced', 'Light', 'Low'], 'four cards');
    const adv = await t.g(`[...document.querySelectorAll('.opt-body details.opt-adv .ctl-label')].map((e) => e.textContent)`);
    for (const want of ['Maximum TV FPS', 'Effects resolution', 'Preview FPS', 'Animated assets', 'Animation renderer', 'When the TV stutters']) t.has(adv, want, 'under Advanced');
    const lit = () => t.g(`[...document.querySelectorAll('.opt-body .perf-card[aria-pressed="true"] b, .opt-body .perf-custom[aria-pressed="true"]')].map((e) => e.textContent).join()`);
    try {
      await t.g(`window.ts.settings({ followAssets: true })`);
      for (const [name, dm, tv, q, v] of [['Light', 0, 75, 'high', 'still'], ['Low', 0, 25, 'low', 'still'], ['Best', 100, 100, 'high', 'smooth'], ['Balanced', 25, 100, 'high', 'still']]) {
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
};
