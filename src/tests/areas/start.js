// The home screen (Beta 3.17: one screen like a game's main menu, for all campaigns) and the start
'use strict';
const fs = require('fs');
const path = require('path');
const PKG = require('../../../package.json');
const LABEL = PKG.releaseLabel || PKG.version;

module.exports = (area) => {
  area.title('Home screen');

  // the home with no campaign open (as at the start), the demo picked
  const home = async (t) => {
    t.handle('campaign.home');
    await t.until(() => t.g(`document.body.dataset.screen === 'home' && !!document.querySelector('.hm-slot:not(.new)')`), 5000, 'the home screen');
    const demo = t.demo();
    await t.g(`(() => { const b = document.querySelector('.hm-slot[data-id="${demo.id}"]'); if (b) b.click(); })()`);
    await t.until(async () => (await t.text('.hm-name')) === demo.name, 3000, 'the demo picked');
    return demo;
  };
  const drawerKind = (t) => t.g(`(() => { const d = document.querySelector('.hm-dr'); return d ? d.dataset.kind : null; })()`);

  area.quick('the start: the home screen with the campaigns along the bottom', async (t) => {
    t.eq(await t.g('document.body.dataset.screen'), 'home', 'the screen at the start');
    t.ok(await t.count('.hm-slot:not(.new)') >= 1, 'a campaign slot is shown');
    t.ok(!!t.demo(), 'the demo campaign exists');
    t.ok(await t.g(`!document.getElementById('boot') && document.body.classList.contains('after-splash')`), 'the splash is gone (the self-test skips its wait)');
    const html = fs.readFileSync(path.join(__dirname, '..', '..', 'renderer', 'index.html'), 'utf8');
    t.ok(/class="splash-logo"/.test(html) && /icon\.png/.test(html), 'the splash shows the name and the icon');
  });

  // bug hunt MA11 (30 Nov 2026): two defaults sat behind a comment
  area.quick('a new Tablescape knows how loud its Soundboard is, and has a list for weather kept by name', async (t) => {
    t.ok(typeof t.settings.boardVolume === 'number' && t.settings.boardVolume > 0 && t.settings.boardVolume <= 1, 'the Soundboard\'s volume', t.settings.boardVolume);
    t.ok(Array.isArray(t.settings.weatherPresets), 'the kept weathers are a list', t.settings.weatherPresets);
  });

  // bug hunt MA4 (30 Nov 2026): the start asks when the chosen library cannot be reached (the question itself is a Windows dialog, not tried here)
  area.quick('a chosen library whose drive is not there is known as lost; one that is there, or none chosen, is not', async (t) => {
    const fs = require('fs'); const path = require('path');
    const L = require('../../library');
    t.eq(L.chosenLost(t.env.app, path.join(t.dir, 'no such drive', 'Tablescape Library')), true, 'its folder is nowhere');
    t.eq(L.chosenLost(t.env.app, path.join(t.dir, 'Tablescape Library')), false, 'its place is there');
    t.eq([L.chosenLost(t.env.app, null), L.chosenLost(t.env.app, ''), L.chosenLost(t.env.app, 'relative/path')], [false, false, false], 'none chosen');
    t.ok(fs.existsSync(t.dir), 'the test folder is there');
  });

  area.quick('the release shows under the name, in the title and in About', async (t) => {
    t.eq(await t.text('.hm-brand .wordmark'), 'Tablescape', 'the name');
    t.eq(await t.text('.hm-brand .release'), LABEL, 'the release');
    const [nm, rel] = [await t.rect('.hm-brand .wordmark'), await t.rect('.hm-brand .release')];
    t.ok(rel.y > nm.y + nm.h * 0.6 && Math.abs(rel.cx - nm.cx) < 6, 'under the name, centred', { nm, rel });
    t.eq(t.gm().getTitle(), `Tablescape ${LABEL}`, 'the window title');
    const about = await t.g(`window.ts.app('about')`);
    t.eq(about && about.version, PKG.version, 'the version in About');
  });

  area.quick('the top: Guide, Library, Discord and Ko-fi; no Options there (it is in the menu), no Tutorial until there is one', async (t) => {
    const btns = await t.g(`[...document.querySelectorAll('.hm-actions .btn')].map((b) => b.getAttribute('aria-label') || b.textContent.trim())`);
    for (const b of ['Guide', 'Library folder', 'Discord', 'Ko-fi']) t.has(btns, b, `${b} at the top`);
    t.ok(!btns.includes('Options'), 'Options is not at the top', btns);
    t.ok(!btns.includes('Tutorial'), 'no Tutorial button that only says "coming soon" (P6)', btns);
  });

  // the box beside "Check for updates": every state a new version goes through
  const upd = async (t, u, want) => {
    t.state.update = u; t.broadcast();
    return t.until(async () => { const x = await t.text('.upd'); return x && want.test(x) && x; }, 3000, `the update box to say ${want}`);
  };
  // Beta 3.9: Check for updates stays in the line whatever it says; the offer of a new version leads to GitHub too
  const updBtns = (t) => t.g(`[...document.querySelectorAll('.upd .btn')].map((b) => ({ text: b.textContent.trim(), off: b.disabled, link: b.dataset.link || null }))`);
  area.quick('Check for updates is always in the line; a new version can be looked at on GitHub first (Beta 3.9)', async (t) => {
    const seen = {};
    const states = { idle: [{ status: 'idle' }, /Check for updates/], latest: [{ status: 'latest' }, /Check for updates/], checking: [{ status: 'checking' }, /Looking/],
      available: [{ status: 'available', version: '9.9.9', label: 'Prototype 99', notes: null }, /is available/], quiet: [{ status: 'available', version: '9.9.9', label: 'Prototype 99', notes: null, quiet: true }, /Prototype 99 available/],
      downloading: [{ status: 'downloading', version: '9.9.9', label: 'Prototype 99', percent: 10 }, /10 %/], ready: [{ status: 'ready', version: '9.9.9', label: 'Prototype 99' }, /is ready/], error: [{ status: 'error', error: 'no network' }, /Couldn't check/] };
    for (const [name, [u, want]] of Object.entries(states)) { await upd(t, u, want); seen[name] = await updBtns(t); }
    const check = (name) => seen[name].find((b) => b.text === 'Check for updates');
    t.eq(Object.keys(states).filter((n) => !check(n)), [], 'the states without Check for updates', seen);
    t.eq(Object.keys(states).filter((n) => check(n) && check(n).off), ['checking', 'downloading', 'ready'], 'where it can\'t be pressed (nothing to look for then)');
    t.eq(Object.keys(states).filter((n) => seen[n].some((b) => b.text === 'Check on GitHub' && b.link === 'release')), ['available', 'quiet'], 'where Check on GitHub is offered');
    t.eq(await t.g(`window.ts.app('link.open', { to: 'release' })`), { ok: true, url: 'https://github.com/glinnbo/tablescape/releases/latest' }, 'where it leads');
    t.state.update = { status: 'idle' }; t.broadcast();
  });
  area.quick('a new version asks first: Install now? Yes / Not now', async (t) => {
    const text = await upd(t, { status: 'available', version: '9.9.9', label: 'Prototype 99', notes: null }, /Prototype 99 is available\. Install now\?/);
    t.ok(/Yes/.test(text) && /Not now/.test(text), 'both answers are offered', text);
    await upd(t, { status: 'available', version: '9.9.9', label: 'Prototype 99', notes: 'New things', quiet: true }, /Prototype 99 available/);
    t.state.update = { status: 'idle' }; t.broadcast();
  });
  area.quick('while it downloads the box shows the progress; when it is done it asks Restart now?', async (t) => {
    await upd(t, { status: 'downloading', version: '9.9.9', label: 'Prototype 99', percent: 42 }, /Prototype 99 · 42 %/);
    t.ok(await t.rect('.upd .upd-track'), 'the maid runs along a track');
    const text = await upd(t, { status: 'ready', version: '9.9.9', label: 'Prototype 99' }, /Prototype 99 is ready\. Restart now\?/);
    t.ok(/Restart now/.test(text) && /Later/.test(text), 'both answers are offered', text);
    t.ok(await t.rect('.upd .upd-cheer'), 'the maid cheers');
    await t.clickText('.upd .btn', 'Later');
    await t.until(async () => /installs when you close Tablescape/.test(await t.text('.upd')), 3000, 'the box after Later');
    await upd(t, { status: 'error', error: 'no network' }, /Couldn't check for updates/);
    t.state.update = { status: 'idle' }; t.broadcast();
  });

  area.quick('the picked campaign fills the screen: name, the menu with Play first; a dot on Tablescape settings while the table check has something', async (t) => {
    const demo = await home(t);
    t.ok(!t.store.cur, 'nothing is open yet');
    const camps = t.store.scan().filter((c) => !c.broken);
    t.ok(camps.length && camps.every((c) => c.meta.table && c.meta.table.tableStyle && c.meta.table.tokens), 'every campaign got its own settings at the start (Beta 3.18)', camps.map((c) => [c.meta.name, !!c.meta.table]));
    t.eq(await t.g(`[...document.querySelectorAll('.hm-menu .hm-item')].map((b) => b.textContent.trim())`), ['Play', 'Prepare the maps', 'Players', 'Campaign settings', 'Tablescape settings'], 'the menu (Beta 3.19: Play and Prepare the maps are lines of it)');
    const look = await t.g(`(() => { const p = document.querySelector('.hm-item[data-id="play"]'); const q = document.querySelector('.hm-item[data-id="players"]'); const cs = (e) => getComputedStyle(e);
      return { same: cs(p).fontSize === cs(q).fontSize, glow: cs(p).textShadow !== 'none', marked: [...document.querySelectorAll('.hm-item.sel')].map((b) => b.dataset.id) }; })()`);
    t.ok(look.same && look.glow, 'Play: the same size, glowing', look);
    t.eq(look.marked, ['play'], 'Play is marked when the screen opens');
    t.eq(await t.count('.hm-status, .hm-big'), 0, 'no status line, no big buttons');
    // (audit YA20) the self-test's table is a window and not calibrated: nothing to fix there, so no dot; the table check still says it
    t.eq(await t.count('.hm-item[data-id="options"] .hm-dot'), 0, 'no dot for a table in a window or no calibration');
    await t.g(`App.openOptions('check')`);
    await t.until(async () => (await t.g(`App.optionsScope() === 'app' && (document.querySelector('.opt-tab.on') || {}).dataset.id`)) === 'check', 3000, 'Tablescape settings on the table check');
    await t.until(async () => (await t.count('.opt-body .chk-row')) >= 5, 3000, 'its rows');
    t.ok(/Not calibrated/.test(await t.text('.opt-body .chk-row[data-id="size"]')), 'the size row says it');
    t.eq(await t.count('.opt-body .chk-row.warn'), 0, 'and no row warns');
    // (YQ1) the phones' row: switched off it warns, and its button switches them on again
    if (await t.g(`!!(App.state && App.state.remote)`)) {
      try {
        await t.g(`window.ts.remote('allow', { on: false })`);
        await t.until(() => t.g(`!!document.querySelector('.opt-body .chk-row.warn[data-id="phones"] .btn')`), 3000, 'a warning row for the phones');
        await t.clickSel('.opt-body .chk-row[data-id="phones"] .btn');
        await t.until(() => t.g(`App.state.remote.allowed !== false`), 3000, 'Switch on switches them on');
        await t.until(() => t.g(`/Phones: on/.test((document.querySelector('.opt-body .chk-row[data-id="phones"]') || {}).textContent || '')`), 3000, 'the row says so');
      } finally { await t.g(`window.ts.remote('allow', { on: true })`); }
    }
    await t.g('App.closeOptions()');
    t.ok(/maps?/.test(await t.text('.hm-meta')), 'the line under the name', await t.text('.hm-meta'));
    const games = await t.g(`[...document.querySelectorAll('.hm-slot:not(.new):not(.broken)')].map((b) => (b.querySelector('.hm-slot-game') || {}).textContent)`);
    t.ok(games.length && games.every((g) => ['2014', '2024', 'PF2', 'RED'].includes(g)), 'each campaign card shows its game (audit YJ26)', games);
    t.eq(t.settings.lastCampaignId, demo.id, 'the pick is remembered for the next start');
  });

  area.quick('Prepare the maps opens the picked campaign on its maps', async (t) => {
    await home(t);
    await t.clickSel('.hm-item[data-id="prep"]');
    await t.until(() => t.state.screen === 'play', 5000, 'the maps');
    t.ok(t.store.allMapIds().length >= 2, 'the demo campaign has its maps', t.store.allMapIds().length);
    t.ok(!t.state.session, 'no session started');
    t.ok(await t.count('.rail-btn') > 10, 'the tool rail is there');
  });

  area.quick('after Prepare the maps, the first send starts the session without a title: Back to the table (YU8)', async (t) => {
    await t.openDemo();
    if (t.state.session) t.handle('session.end');
    t.handle('campaign.play');
    await t.until(() => t.state.screen === 'play', 5000, 'the maps');
    const last = t.store.cur.meta.lastSession;
    try {
      t.store.cur.meta.lastSession = Date.now() - 3 * 86400000;
      t.handle('table.send', { id: t.state.editMapId });
      t.ok(!!t.state.session, 'the send started the session');
      t.ok(!t.state.title, 'no title over the map');
      t.ok(Date.now() - t.store.cur.meta.lastSession < 5000, 'Last played: now');
      t.handle('campaign.page');
      await t.until(async () => (await t.text('.hm-item[data-id="play"]')) === 'Back to the table', 3000, 'Back to the table');
      await t.clickSel('.hm-item[data-id="play"]');
      await t.until(() => t.state.screen === 'play', 4000, 'back on the maps');
      t.ok(!t.state.title, 'still no title');
    } finally {
      t.handle('session.end');
      t.store.cur.meta.lastSession = last;
      t.handle('campaign.play');
    }
  });

  area.quick('the campaign button on the maps leads back to the home screen with that campaign; campaign.home closes it', async (t) => {
    await t.openDemo();
    await t.clickSel('.rail-btn[data-id="home"]');
    await t.until(() => t.state.screen === 'campaign', 5000, 'the home screen with the campaign open');
    t.eq(await t.text('.hm-name'), t.store.cur.meta.name, 'its name');
    t.handle('campaign.home');
    await t.until(() => t.g(`document.body.dataset.screen === 'home'`), 5000, 'the home screen, nothing open');
  });

  area.quick('a new campaign starts with a chapter and a map', async (t) => {
    const before = t.store.list().length;
    const r = t.handle('campaign.create', { name: 'Test campaign' });
    await t.sleep(600);
    t.eq(t.store.list().length, before + 1, 'campaigns after creating one');
    t.ok(t.store.cur && t.store.cur.meta.name === 'Test campaign', 'the new campaign is open', r);
    t.eq(t.store.cur.meta.chapters.length, 1, 'chapters of a new campaign');
    t.eq(t.store.allMapIds().length, 1, 'maps of a new campaign');
  });

  // (audit YJ1) the new-campaign dialog asks for the game, the one played last already picked; the campaign plays it
  area.quick('New campaign asks which game it plays: the four games under the name, the last one picked; the new campaign plays the one chosen', async (t) => {
    await home(t);
    const was = t.settings.rules || 'dnd2014';
    await t.clickSel('.hm-slot.new');
    await t.until(() => t.g(`!!document.querySelector('.modal .hm-new-rules')`), 3000, 'the dialog with the games');
    const d = await t.g(`[...document.querySelectorAll('.modal .hm-new-rules .seg-btn')].map((b) => ({ v: b.dataset.v, on: b.classList.contains('on') }))`);
    t.eq(d.length, 4, 'four games to choose from', d);
    t.eq((d.find((x) => x.on) || {}).v, was, 'the game played last is picked', d);
    await t.g(`document.querySelector('.modal-back').remove()`);
    try {
      t.handle('campaign.create', { name: 'Zz game asked (test)', rules: was === 'cpred' ? 'dnd2024' : 'cpred' });
      await t.sleep(600);
      t.eq(t.settings.rules, was === 'cpred' ? 'dnd2024' : 'cpred', 'the new campaign plays the game chosen');
      t.eq(t.store.cur.meta.table && t.store.cur.meta.table.rules, t.settings.rules, 'and keeps it');
    } finally {
      const c = t.store.list().find((x) => x.name === 'Zz game asked (test)');
      t.handle('campaign.home');
      if (c) { t.handle('campaign.delete', { id: c.id }); }
      t.settings.rules = was;
    }
  });

  area.quick('a slot only shows its campaign (nothing opens); the others are greyed out; arrows move between them', async (t) => {
    if (!t.store.list().some((c) => c.name === 'Test campaign')) await t.cmd('campaign.create', { name: 'Test campaign' }); // (run alone: no check before it has made one; the windows see it open before it closes)
    const demo = await home(t);
    const other = t.store.list().find((c) => c.name === 'Test campaign');
    await t.until(() => t.count(`.hm-slot[data-id="${other.id}"]`), 5000, 'its slot along the bottom');
    await t.clickSel(`.hm-slot[data-id="${other.id}"]`);
    await t.until(async () => (await t.text('.hm-name')) === 'Test campaign', 3000, 'the other campaign shown');
    t.ok(!t.store.cur, 'still nothing open');
    const look = await t.g(`[...document.querySelectorAll('.hm-slot:not(.new)')].map((b) => ({ on: b.classList.contains('on'), op: +getComputedStyle(b).opacity, f: getComputedStyle(b).filter }))`);
    t.ok(look.filter((x) => x.on).length === 1 && look.filter((x) => !x.on).every((x) => Math.abs(x.op - 0.5) < 0.05 && /grayscale/.test(x.f)), 'one picked, the others half greyed out', look);
    const ids = t.handle('campaign.list').campaigns.map((c) => c.id);
    const i = ids.indexOf(other.id);
    await t.g(`document.activeElement && document.activeElement.blur()`);
    await t.key(i > 0 ? 'Left' : 'Right');
    await t.until(async () => (await t.g(`(document.querySelector('.hm-slot.on') || {}).dataset.id`)) === ids[i > 0 ? i - 1 : i + 1], 3000, 'the arrow key picks the next campaign');
    const marked = () => t.g(`[...document.querySelectorAll('.hm-item.sel')].map((b) => b.dataset.id)`);
    t.eq(await marked(), ['play'], 'Play is marked');
    await t.key('Down');
    t.eq(await marked(), ['prep'], 'the down arrow: Prepare the maps');
    // Beta 3.19: one marker: the mouse moves it, the keys go on from there (no second highlight under the mouse)
    const r = await t.rect('.hm-item[data-id="settings"]');
    t.gm().webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(r.cx), y: Math.round(r.cy) });
    await t.until(async () => JSON.stringify(await marked()) === '["settings"]', 2000, 'the mouse moves the marker');
    await t.key('Up');
    t.eq(await marked(), ['players'], 'the up arrow goes on from where the mouse put it');
    const lit = await t.g(`[...document.querySelectorAll('.hm-item')].filter((b) => getComputedStyle(b, '::before').content !== 'none').map((b) => b.dataset.id)`);
    t.eq(lit, ['players'], 'one diamond, even with the mouse on another line');
    // (audit YA14) the diamond follows the focus (Tab), and Enter runs the focused line, not the one marked before
    await t.key('Up'); await t.key('Up');
    t.eq(await marked(), ['play'], 'Play marked again');
    // (a page of a window that is not in front moves its focus without telling anyone, so another program in front
    // would fail this: the page is told it is in front)
    await t.focused(async () => {
      await t.g(`document.querySelector('.hm-item[data-id="players"]').focus()`);
      t.eq(await marked(), ['players'], 'the focus moves the diamond');
      await t.key('Enter');
    });
    await t.until(() => t.g('Home.isDrawerOpen()'), 3000, 'Enter on the focused Players: its drawer');
    t.ok(!t.state.session, 'no session started');
    await t.g('Home.closeDrawer()');
    t.gm().webContents.sendInputEvent({ type: 'mouseMove', x: 5, y: 5 });
    await home(t);
    t.eq(t.settings.lastCampaignId, demo.id, 'the demo is picked again');
  });

  area.quick('Play (or Enter) starts the session of the picked campaign: the title on the TV, then Back to the table', async (t) => {
    await home(t);
    await t.g(`document.activeElement && document.activeElement.blur()`);
    while ((await t.g(`(document.querySelector('.hm-item.sel') || {}).dataset.id`)) !== 'play') await t.key('Up'); // (the marker stays where it was left)
    await t.key('Enter');
    await t.until(() => t.state.screen === 'play' && !!t.state.session, 6000, 'the session');
    t.ok(!!t.state.title, 'the title on the table');
    t.handle('campaign.page');
    await t.until(async () => (await t.text('.hm-item[data-id="play"]')) === 'Back to the table', 3000, 'Back to the table');
    t.eq(await t.count('.hm-item[data-id="prep"]'), 0, 'Prepare the maps is not there while a session runs');
    t.eq(await t.count('.hm-slot.live .hm-slot-live'), 1, '(YA33) its slot carries the live dot');
    await t.clickSel('.hm-item[data-id="play"]');
    await t.until(() => t.state.screen === 'play', 4000, 'back on the maps');
    t.ok(!!t.state.session, 'the same session');
    // (YA35) Esc on the campaign page goes back to the maps
    t.handle('campaign.page');
    await t.until(() => t.g(`document.body.dataset.screen === 'campaign' && !document.getElementById('home').hidden`), 3000, 'the campaign page again');
    await t.g(`document.activeElement && document.activeElement.blur()`);
    await t.key('Escape');
    await t.until(() => t.state.screen === 'play', 3000, 'Esc: back on the maps');
    // (audit YA1) the end of the evening: End the session asks once, the table goes dark, the menu offers Play again
    t.handle('campaign.page');
    await t.until(() => t.rect('.hm-item[data-id="end"]'), 3000, 'End the session under Back to the table');
    t.eq(await t.g(`[...document.querySelectorAll('.hm-menu .hm-item')].map((b) => b.dataset.id).slice(0, 2)`), ['play', 'end'], 'right under it');
    await t.clickSel('.hm-item[data-id="end"]');
    await t.until(() => t.findText('.modal .btn.danger', 'End the session'), 3000, 'the question');
    await t.clickText('.modal .btn.danger', 'End the session');
    await t.until(() => !t.state.session, 3000, 'the session ended');
    t.ok(!t.state.title && !t.state.liveMapId && t.state.screen === 'campaign' && !!t.store.cur, 'the table dark, the campaign still open on its page');
    await t.until(async () => (await t.text('.hm-item[data-id="play"]')) === 'Play', 3000, 'Play again');
    if (await t.count('.modal')) await t.key('Escape'); // (the session log question, if the log changed)
  });

  area.quick('with a session running, the Players of another campaign are only looked at: the session runs on (audit YA11)', async (t) => {
    if (!t.store.list().some((c) => c.name === 'Test campaign')) { t.handle('campaign.create', { name: 'Test campaign' }); await t.sleep(600); }
    const other = t.store.list().find((c) => c.name === 'Test campaign');
    await t.openDemo();
    const demoId = t.store.cur.meta.id;
    t.handle('session.start');
    try {
      t.handle('campaign.page');
      await t.until(() => t.g(`document.body.dataset.screen !== 'play' && !!document.querySelector('.hm-slot[data-id="${other.id}"]')`), 5000, 'the home');
      await t.clickSel(`.hm-slot[data-id="${other.id}"]`);
      await t.until(async () => (await t.text('.hm-name')) === 'Test campaign', 3000, 'the other campaign shown');
      await t.clickSel('.hm-item[data-id="players"]');
      await t.until(async () => (await drawerKind(t)) === 'players', 3000, 'its players');
      t.eq(await t.count('.modal'), 0, 'no question');
      t.ok(!!(await t.rect('.hm-dr .pl-open')) && (await t.count('.hm-dr .pl-here')) === 0, 'to look at, with Open to change');
      t.ok(t.store.cur.meta.id === demoId && !!t.state.session, 'the demo\'s session runs on');
      await t.key('Escape');
    } finally {
      t.handle('session.end');
      if (await t.count('.modal')) await t.key('Escape');
      await home(t);
    }
  });

  area.quick('the pop-ups slide in from the right with the orange edge: Players, the table check, Campaign settings; Esc closes', async (t) => {
    await t.openDemo();
    t.handle('campaign.page');
    await t.until(() => t.g(`document.body.dataset.screen === 'campaign'`), 4000, 'the home screen');
    for (const [id, kind] of [['players', 'players']]) {
      await t.clickSel(`.hm-item[data-id="${id}"]`);
      await t.until(async () => (await drawerKind(t)) === kind, 3000, `the ${kind} pop-up`);
      const W = await t.g('innerWidth');
      await t.until(async () => { const r = await t.rect('.hm-dr'); return r && Math.abs(r.x + r.w - W) < 3; }, 2000, `${kind}: against the right edge`);
      t.ok(await t.rect('.hm-dr-edge line.line'), `${kind}: the orange edge`);
      t.ok(await t.g(`document.querySelector('.hm-item[data-id="${id}"]').classList.contains('sel')`), `${kind}: marked in the menu`);
      await t.key('Escape');
      await t.until(async () => !(await drawerKind(t)), 3000, `${kind} closes with Esc`);
    }

    // Beta 3.18: Campaign settings is a panel like Tablescape settings, Screens on the table one of its sections
    await t.clickSel('.hm-item[data-id="settings"]');
    await t.until(() => t.g('App.optionsScope() === "camp"'), 3000, 'Campaign settings');
    const W = await t.g('innerWidth');
    await t.until(async () => { const r = await t.rect('.modal.options'); return r && Math.abs(r.x + r.w - W) < 3; }, 2000, 'Campaign settings against the right edge');
    t.ok(await t.rect('.options-back .opt-edge line.line'), 'the orange edge');
    await t.clickSel('.opt-tab[data-id="screens"]');
    await t.until(() => t.count('.opt-body .cp-tabs .seg-btn'), 3000, 'Screens on the table: Title, Break, Blackout');
    await t.clickSel('.opt-body .cp-tabs .seg-btn[data-v="brk"]');
    await t.until(async () => (await t.count('.opt-body .cp-tv-brk')) === 1, 3000, 'the Break tab');
    await t.clickSel('.opt-body .cp-ontv');
    await t.until(() => t.state.brk && t.state.brk.preview, 3000, 'the break tried on the TV');
    await t.key('Escape');
    await t.until(async () => !(await t.g('App.optionsOpen()')), 3000, 'Campaign settings closes with Esc');
    await t.until(() => !t.state.brk, 3000, 'and the TV leaves the break again');
    await t.g(`App.openCampaignSettings('campaign')`); // (it opens on Campaign next time; the Break tab is remembered)
    // (Beta 3.38) it slides out the way it came in: still there for a moment, on its way, then gone
    const out = await t.g(`(() => { App.closeOptions(); const b = document.querySelector('.options-back'); const p = b && b.querySelector('.modal.options'); return b ? { open: App.optionsOpen(), cls: b.className, slide: getComputedStyle(p).animationName, secs: parseFloat(getComputedStyle(p).animationDuration), clicks: getComputedStyle(b).pointerEvents } : null; })()`);
    t.eq(out, { open: false, cls: 'modal-back options-back out', slide: 'hm-slide-out', secs: 0.36, clicks: 'none' }, 'closed at once, and seen sliding out (nothing of it in the way of a click)', out);
    await t.until(async () => !(await t.count('.options-back')), 3000, 'then gone');
    const inn = await t.g(`(() => { App.openCampaignSettings('campaign'); const p = document.querySelector('.modal.options'); const r = { slide: getComputedStyle(p).animationName, secs: parseFloat(getComputedStyle(p).animationDuration) }; App.closeOptions(true); return { ...r, left: document.querySelectorAll('.options-back').length }; })()`);
    t.eq(inn, { slide: 'hm-slide', secs: 0.55, left: 0 }, 'it slides in over a good half second; closed in a hurry it is gone at once', inn);
  });

  area.quick('the row of campaigns scrolls with the wheel and fades where it is cut (audit YA3)', async (t) => {
    await home(t);
    try {
      await t.g(`(() => { const s = document.querySelector('.hm-slots'); s.style.flex = 'none'; s.style.width = '240px'; s.scrollLeft = 0; s.dispatchEvent(new Event('scroll')); })()`);
      await t.sleep(100);
      t.ok(await t.g(`document.querySelector('.hm-slots').classList.contains('cut-r')`), 'a fade at the cut end');
      const r = await t.rect('.hm-slots');
      for (const dy of [-120, -120, 120, 120]) { t.gm().webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(r.x + 60), y: Math.round(r.cy), deltaX: 0, deltaY: dy, canScroll: true }); await t.sleep(250); if (await t.g(`document.querySelector('.hm-slots').scrollLeft`) > 0) break; }
      await t.until(() => t.g(`document.querySelector('.hm-slots').scrollLeft > 0`), 2000, 'the wheel scrolls the row');
      await t.until(() => t.g(`document.querySelector('.hm-slots').classList.contains('cut-l')`), 2000, 'and a fade at the start once scrolled');
    } finally { await t.g(`(() => { const s = document.querySelector('.hm-slots'); s.style.flex = ''; s.style.width = ''; })()`); }
  });

  area.quick('players marked not here are back on a new day\'s Play, not on the same day (audit YA5)', async (t) => {
    await t.openDemo();
    const party = (t.store.cur.meta.party || []).slice();
    const last = t.store.cur.meta.lastSession;
    try {
      await t.cmd('party.set', { names: ['Ayla', 'Bo'] });
      await t.cmd('party.away', { name: 'Bo', away: true });
      t.store.cur.meta.lastSession = Date.now() - 36 * 3600000;
      const r = t.handle('session.start');
      t.eq(t.store.cur.meta.away, [], 'Bo is here again');
      t.ok(/everyone is here again/.test(r.label), 'and it says so', r.label);
      await t.cmd('party.away', { name: 'Bo', away: true });
      t.handle('session.start');
      t.eq(t.store.cur.meta.away, ['Bo'], 'the same day: Bo stays away');
    } finally {
      t.handle('session.end');
      await t.cmd('party.away', { name: 'Bo', away: false });
      await t.cmd('party.set', { names: party });
      t.store.cur.meta.lastSession = last;
    }
  });

  area.quick('a session starts the log with the evening\'s date line, once; Export writes only tonight (audit YK12)', async (t) => {
    await t.openDemo();
    const notes = t.store.cur.meta.notes;
    try {
      t.store.cur.meta.notes = { text: '── 1 Jan 2020 ──\nlast year\n' };
      t.handle('session.start');
      t.handle('session.start');
      const text = t.store.cur.meta.notes.text;
      const marks = text.split('\n').filter((l) => /^── .+ ──$/.test(l));
      t.eq(marks.length, 2, 'one line for tonight', text);
      t.store.cur.meta.notes = { ...t.store.cur.meta.notes, text: `${text}tonight's note\n` };
      const r = await t.cmd('notes.export', {});
      const out = fs.readFileSync(r.file, 'utf8');
      t.ok(out.includes('tonight\'s note') && !out.includes('last year') && out.includes(marks[1]), 'the file holds tonight only', out);
      // YK31: the folder is Session logs; only typing (not the app's own lines) makes it ask to export again
      t.ok(/[\\/]Session logs[\\/]/.test(r.file), 'exported into Session logs', r.file);
      const n1 = t.store.cur.meta.notes;
      t.ok(!((n1.typed || 0) > (n1.exported || 0)), 'nothing typed since the export');
      await t.cmd('notes.set', { text: `${n1.text}typed after\n`, base: n1.text });
      const n2 = t.store.cur.meta.notes;
      t.ok((n2.typed || 0) >= (n2.exported || 0) && n2.typed > 0, 'typed: it asks again');
    } finally {
      t.handle('session.end');
      t.store.cur.meta.notes = notes;
    }
  });

  area.quick('the exported session log is named by the day the evening began, and never takes the place of another evening\'s file', async (t) => {
    await t.openDemo();
    const notes = t.store.cur.meta.notes; const made = [];
    const put = (text) => { t.store.cur.meta.notes = { text }; const r = t.handle('notes.export', {}); if (r.file && !made.includes(r.file)) made.push(r.file); return path.basename(r.file || ''); };
    try {
      t.eq(put('── 14 Dec 2019 ──\nfirst\n'), '2019-12-14.md', 'the evening\'s day, not today');
      t.eq(put('── 14 Dec 2019 ──\nfirst\nand more\n'), '2019-12-14.md', 'exported again: its own file');
      const other = path.join(path.dirname(made[0]), '2019-12-15.md'); // (as an older version named an evening exported after midnight)
      fs.writeFileSync(other, '# Demo: session log\n\n_Exported 15 December 2019 at 01:00_\n\n── 14 Dec 2019 ──\nfirst\n'); made.push(other);
      t.eq([put('── 15 Dec 2019 ──\nsecond\n'), put('── 15 Dec 2019 ──\nsecond, longer\n')], ['2019-12-15 (2).md', '2019-12-15 (2).md'], 'a name taken by another evening gets (2), and keeps it');
      t.ok(fs.readFileSync(other, 'utf8').includes('first'), 'the other evening\'s file is untouched');
    } finally {
      for (const f of made) fs.rmSync(f, { force: true });
      t.store.cur.meta.notes = notes; t.store.touch();
    }
  });

  area.quick('trying a screen never lifts a real blackout, title or break (audit YA2)', async (t) => {
    await t.openDemo();
    try {
      t.handle('table.blackout', { on: true });
      t.handle('screens.preview', { which: 'blackout' });
      t.handle('screens.preview', { which: null });
      t.ok(t.state.blackout === true && !t.state.blackoutPreview, 'still blacked out', { b: t.state.blackout });
      t.handle('table.blackout', { on: false });
      t.handle('break.start', { minutes: 5 });
      const real = t.state.brk;
      t.handle('screens.preview', { which: 'brk' });
      t.ok(t.state.brk.preview, 'the try is on');
      t.handle('screens.preview', { which: 'title' });
      t.ok(t.state.brk && !t.state.brk.preview && t.state.brk.id === real.id && t.state.brk.endsAt === real.endsAt, 'another tab: the real break is back with its own time');
      t.handle('screens.preview', { which: null });
      t.ok(!t.state.title, 'the tried title goes again');
      t.eq(t.state.brk && t.state.brk.endsAt, real.endsAt, 'the break runs on');
    } finally { t.handle('break.end'); t.handle('table.blackout', { on: false }); t.handle('screens.preview', { which: null }); }
  });

  // (Glinn 25 Dec 2026) a 13th player is not dropped without a word
  area.quick('Players: 12 at most, said; the names that did not fit stay in the field', async (t) => {
    await t.openDemo();
    const party = (t.store.cur.meta.party || []).slice();
    const eleven = Array.from({ length: 11 }, (_, i) => `P${i + 1}`);
    await t.cmd('party.set', { names: eleven });
    t.handle('campaign.page');
    try {
      await t.until(() => t.g(`document.body.dataset.screen === 'campaign'`), 4000, 'the home screen');
      await t.clickSel('.hm-item[data-id="players"]');
      await t.until(() => t.rect('.hm-dr .pl-add'), 3000, 'the Players pop-up');
      await t.g(`document.querySelector('.hm-dr .pl-add').scrollIntoView({ block: 'center' })`); // (eleven rows stand above it)
      await t.sleep(400); await t.clickSel('.hm-dr .pl-add');
      await t.type('Nia, Oto, Pip');
      await t.key('Enter');
      await t.until(() => t.g(`[...document.querySelectorAll('.toast')].some((x) => /12 players at most/.test(x.textContent))`), 3000, 'the word');
      t.eq(t.store.cur.meta.party, [...eleven, 'Nia'], 'the party of 12');
      t.eq(await t.g(`document.querySelector('.hm-dr .pl-add').value`), 'Oto, Pip', 'the two left in the field');
      await t.g(`document.querySelector('.hm-dr .pl-add').value = ''`);
      await t.key('Escape');
      await t.until(async () => !(await t.g('Home.isDrawerOpen()')), 3000, 'closed');
    } finally { await t.cmd('party.set', { names: party }); }
  });

  area.quick('Players: several at once with commas; who is here today', async (t) => {
    await t.openDemo();
    await t.cmd('party.set', { names: [] });
    t.handle('campaign.page');
    await t.until(() => t.g(`document.body.dataset.screen === 'campaign'`), 4000, 'the home screen');
    await t.clickSel('.hm-item[data-id="players"]');
    await t.until(() => t.rect('.hm-dr .pl-add'), 3000, 'the Players pop-up');
    await t.clickSel('.hm-dr .pl-add');
    await t.type('Ayla, Bo, Cy');
    await t.key('Enter');
    await t.until(() => (t.store.cur.meta.party || []).length === 3, 3000, 'three players added');
    t.eq(t.store.cur.meta.party, ['Ayla', 'Bo', 'Cy'], 'the party');
    await t.until(() => t.count('.hm-dr .hm-pl-row'), 3000, 'their rows');
    await t.g(`window.__boSw = document.querySelector('.hm-dr .hm-pl-row[data-name="Bo"] .hm-switch')`);
    await t.clickSel('.hm-dr .hm-pl-row[data-name="Bo"] .hm-switch');
    await t.until(() => (t.store.cur.meta.away || []).includes('Bo'), 3000, 'Bo is not here today');
    // (YA32) the same switch flips in place: it slides, the row is not built again
    await t.until(() => t.g(`!window.__boSw.classList.contains('on') && window.__boSw.isConnected && window.__boSw.closest('.hm-pl-row').classList.contains('away')`), 3000, 'the same switch, off, its row away');
    await t.until(async () => (await t.count('.hm-party .hm-pc.away')) === 1, 3000, 'Bo greyed out under the name');
    // (YA37) a double is said with a toast; the first Esc leaves a filled field and keeps the name, the second closes
    t.eq(await t.g(`document.querySelector('.hm-dr .pl-add').placeholder`), 'Names, with commas', 'the field says it takes commas');
    await t.clickSel('.hm-dr .pl-add');
    await t.type('Ayla, Ayla');
    await t.key('Enter');
    await t.until(() => t.g(`[...document.querySelectorAll('.toast')].some((x) => /Ayla is already/.test(x.textContent))`), 3000, 'a toast for the double');
    t.eq(t.store.cur.meta.party, ['Ayla', 'Bo', 'Cy'], 'still one Ayla');
    await t.clickSel('.hm-dr .pl-add');
    await t.type('Dee');
    await t.key('Escape');
    await new Promise((r) => setTimeout(r, 300));
    t.ok(await t.g('Home.isDrawerOpen()'), 'the first Esc keeps the drawer');
    t.eq(await t.g(`document.querySelector('.hm-dr .pl-add').value`), 'Dee', 'and the typed name');
    await t.key('Escape');
    await t.until(async () => !(await t.g('Home.isDrawerOpen()')), 3000, 'the second Esc closes');
    await t.until(async () => (await t.count('.hm-dr-back')) === 0, 3000, 'slid out');
    // (YA37) a party face opens the drawer at its own row
    await t.clickSel('.hm-party .hm-pc[data-tip="Cy"]');
    await t.until(() => t.g(`!!document.querySelector('.hm-dr .hm-pl-row[data-name="Cy"].flash')`), 3000, "Cy's row lit");
    await t.key('Escape');
    await t.cmd('party.away', { name: 'Bo', away: false });
  });

  area.quick('Campaign settings: a cover picture chosen becomes the background; The first map goes back to it', async (t) => {
    await t.openDemo();
    t.handle('campaign.page');
    await t.until(() => t.g(`document.body.dataset.screen === 'campaign'`), 4000, 'the home screen');
    await t.clickSel('.hm-item[data-id="settings"]');
    await t.g(`App.openCampaignSettings('campaign')`);
    await t.until(() => t.rect('.hm-set-row[data-id="cover"]'), 3000, 'Campaign settings');
    t.eq(await t.g(`[...document.querySelectorAll('.hm-set-row')].map((b) => b.dataset.id)`), ['rename', 'cover', 'folder', 'backups', 'export', 'delete'], 'the rows');
    await t.clickSel('.hm-set-row[data-id="cover"]');
    await t.until(async () => (await t.count('.hm-cover')) >= 3, 3000, 'the maps to choose from');
    const maps = t.store.allMapIds().map((id) => t.store.map(id)).filter((m) => m.bg && m.bg.path);
    const second = maps[1];
    await t.clickSel('.hm-cover:nth-child(4)'); // (after The first map and From the Library)
    await t.until(() => t.store.cur.meta.coverPick && t.store.cur.meta.coverPick.path === second.bg.path, 3000, 'the second map as the cover');
    await t.until(async () => decodeURIComponent((await t.g(`(document.querySelector('.hm-bg .hm-pic:not(.out)') || {}).src || ''`))).endsWith(path.basename(second.bg.path)), 4000, 'the background shows it');
    // (audit YA41) a pick goes back to the rows, the cover named there; leaving the tab closes the picker
    await t.until(async () => ((await t.text('.hm-set-row[data-id="cover"]')) || '').includes(second.name), 3000, 'back on the rows, the cover named');
    await t.clickSel('.hm-set-row[data-id="cover"]');
    await t.until(async () => (await t.count('.hm-cover')) >= 3, 3000, 'the picker again');
    await t.clickSel('.opt-tab:not([data-id="campaign"])');
    await t.sleep(200);
    await t.clickSel('.opt-tab[data-id="campaign"]');
    await t.until(() => t.rect('.hm-set-row[data-id="cover"]'), 3000, 'another tab and back: the rows');
    await t.clickSel('.hm-set-row[data-id="cover"]');
    await t.until(async () => (await t.count('.hm-cover')) >= 3, 3000, 'the picker again');
    await t.clickSel('.hm-cover:nth-child(1)');
    await t.until(() => !t.store.cur.meta.coverPick, 3000, 'back to the first map');
    // (1 Jan 2027, Glinn) any picture of the Library; closing its window changes nothing
    const lib = t.library.listLibrary(); const pic = lib.find((x) => x.kind === 'image' && ['handouts', 'portraits', 'assets', 'tokens'].includes(x.cat)); t.ok(pic, 'a picture in the library');
    await t.clickSel('.hm-set-row[data-id="cover"]');
    await t.until(async () => (await t.count('.hm-cover')) >= 3, 3000, 'the picker again');
    await t.clickSel('.hm-cover:nth-child(2)'); await t.until(() => t.count('.hm-cover-dlg .pl-it'), 4000, 'the Library\'s pictures');
    await t.key('Escape'); await t.until(async () => !(await t.count('.hm-cover-dlg')), 3000, 'closed again'); t.eq([!!t.store.cur.meta.coverPick, await t.count('.hm-cover') >= 3], [false, true], 'nothing chosen, still in the picker');
    await t.clickSel('.hm-cover:nth-child(2)'); await t.until(() => t.count('.hm-cover-dlg .pl-it'), 4000, 'and open');
    await t.g(`(() => { const q = document.querySelector('.hm-cover-dlg input[type=search]'); q.value = ${JSON.stringify(pic.name)}; q.dispatchEvent(new Event('input')); })()`); await t.sleep(200);
    await t.g(`document.querySelector('.hm-cover-dlg .pl-it[aria-label=${JSON.stringify(pic.name)}]').click()`);
    await t.until(() => (t.store.cur.meta.coverPick || {}).path === pic.path, 3000, 'the picture as the cover');
    await t.until(async () => decodeURIComponent((await t.g(`(document.querySelector('.hm-bg .hm-pic:not(.out)') || {}).src || ''`))).endsWith(path.basename(pic.path)), 4000, 'behind the home');
    await t.until(async () => ((await t.text('.hm-set-row[data-id="cover"]')) || '').includes(pic.name), 3000, 'named in its row');
    await t.clickSel('.hm-set-row[data-id="cover"]'); await t.until(() => t.g(`!!document.querySelector('.hm-cover:nth-child(2).on .cover-img')`), 3000, 'its tile shows it, lit');
    const vtt = lib.find((x) => /\.dd2vtt$/i.test(x.path)); t.ok(vtt, 'a Universal VTT map in the library'); t.handle('campaign.cover', { path: vtt.path });
    await t.until(() => t.g(`(() => { const e = document.querySelector('.hm-bg .hm-pic:not(.out)'); return !!e && !/dd2vtt$/.test(e.src) && e.naturalWidth > 100; })()`), 4000, 'the picture inside a VTT file is drawn');
    t.handle('campaign.cover', { path: null }); await t.settle();
    await t.key('Escape');
  });

  area.quick('Continue opens the map that was on the table; the latest maps are listed', async (t) => {
    await t.openDemo();
    const [a, b] = t.store.allMapIds();
    t.handle('table.send', { id: a });
    t.handle('edit.open', { id: b });
    t.handle('campaign.page');
    await t.until(async () => /On the table when you stopped/.test(await t.text('.hm-cont')), 4000, 'Continue');
    t.ok((await t.text('.hm-cont')).includes(t.store.map(a).name), 'Continue names the map that was on the table');
    t.ok(await t.findText('.hm-caps', 'Last map'), 'the card is named Last map (audit YA4)');
    t.ok((await t.text('.hm-right')).includes(t.store.map(b).name), 'the other among the latest maps');
    await t.clickSel('.hm-cont');
    await t.until(() => t.state.screen === 'play' && t.state.editMapId === a, 4000, 'its map open');
    const listed = t.handle('campaign.list').campaigns.find((c) => c.id === t.store.cur.meta.id);
    t.ok(listed.preview && listed.preview.cont && listed.preview.cont.id === a, 'the home knows it without opening the campaign', listed.preview);
  });

  area.quick('Tablescape settings slides in from the right, on the home screen and on the maps', async (t) => {
    await t.openDemo();
    t.handle('campaign.page');
    await t.until(() => t.g(`document.body.dataset.screen === 'campaign'`), 4000, 'the home screen');
    await t.clickSel('.hm-item[data-id="options"]');
    await t.until(() => t.g('App.optionsOpen()'), 3000, 'Options open');
    const look = async () => t.g(`(() => { const p = document.querySelector('.modal.options').getBoundingClientRect(); return { right: Math.round(p.right), w: innerWidth, top: Math.round(p.top), edge: !!document.querySelector('.options-back .opt-edge'), title: document.querySelector('.opt-big').textContent }; })()`);
    let l = await t.until(async () => { const x = await look(); return Math.abs(x.right - x.w) < 3 && x; }, 2000, 'Options against the right edge');
    t.ok(l.top === 0 && l.edge && l.title === 'Tablescape settings', 'on the home screen', l);
    await t.key('Escape');
    await t.until(async () => !(await t.g('App.optionsOpen()')), 3000, 'closed');
    t.handle('campaign.play');
    await t.until(() => t.state.screen === 'play', 3000, 'the maps');
    await t.g(`App.openOptions('tv')`);
    l = await t.until(async () => { const x = await look(); return Math.abs(x.right - x.w) < 3 && x; }, 2000, 'Options on the maps against the right edge');
    t.ok(l.edge, 'on the maps the same', l);
    await t.g('App.closeOptions()');
  });

  // the GM window at a size of its own (page pixels): not maximized (Windows keeps a maximized window as it is), and on a
  // screen too small for it the window zoomed out, so the page still lays out at w × h (the tests run on a 1080 p screen)
  const sized = async (t, w, h, fn) => {
    const win = t.gm(); const { screen } = require('electron');
    const max = win.isMaximized(); const was = win.getContentSize(); const z0 = win.webContents.getZoomFactor();
    const a = screen.getDisplayMatching(win.getBounds()).workArea;
    const k = Math.min(1, (a.width - 40) / w, (a.height - 60) / h);
    try {
      if (max) { win.unmaximize(); await t.sleep(300); }
      win.webContents.setZoomFactor(z0 * k);
      win.setContentSize(Math.round(w * k), Math.round(h * k));
      await t.sleep(800);
      return await fn();
    } finally {
      win.webContents.setZoomFactor(z0); win.setContentSize(was[0], was[1]); if (max) win.maximize(); await t.sleep(400);
    }
  };

  area.quick('a small window: the home screen shrinks as a whole and everything stays in view', async (t) => {
    await home(t);
    await sized(t, 1100, 680, async () => {
      const r = await t.g(`(() => { const inView = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return b.left >= -1 && b.top >= -1 && b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1; };
        return { hs: +getComputedStyle(document.getElementById('home')).getPropertyValue('--hs'), play: inView('.hm-item[data-id="play"]'), options: inView('.hm-item[data-id="options"]'), slot: inView('.hm-slot.on'), right: inView('.hm-right'), top: inView('.hm-actions') }; })()`);
      t.ok(r.hs > 0.6 && r.hs < 0.8, 'scaled down', r);
      t.ok(r.play && r.options && r.slot && r.right && r.top, 'all in view', r);
      // (audit YA12) the pop-ups do not shrink with the stage: their small type stays readable
      await t.clickSel('.hm-item[data-id="players"]');
      await t.until(async () => (await drawerKind(t)) === 'players', 4000, 'the Players pop-up');
      await t.sleep(700);
      const px = await t.g(`(() => { const e = document.querySelector('.hm-dr .hm-dr-sub'); const b = e.getBoundingClientRect(); return { fs: parseFloat(getComputedStyle(e).fontSize), k: +getComputedStyle(document.getElementById('home')).getPropertyValue('--hs') * +(getComputedStyle(document.getElementById('home')).getPropertyValue('--hd') || 1), inView: b.right <= innerWidth + 1 }; })()`);
      t.ok(px.fs * px.k >= 12 && px.inView, 'its text 12 px or more on screen', px);
      await t.key('Escape');
    });
  });

  area.quick('Ctrl + makes the home screen bigger, Ctrl 0 brings it back (audit YA12)', async (t) => {
    await home(t);
    const big = () => t.g(`+getComputedStyle(document.getElementById('home')).getPropertyValue('--hs')`);
    const z = () => t.gm().webContents.getZoomFactor();
    const was = t.settings.uiScale || 1;
    try {
      const a = (await big()) * z();
      await t.g(`window.ts.settings({ uiScale: 1.2 })`);
      await t.until(async () => (await big()) * z() > a * 1.05, 3000, 'everything bigger on screen');
      await t.g(`window.ts.settings({ uiScale: ${was} })`);
      await t.until(async () => Math.abs((await big()) * z() - a) < 0.02, 3000, 'and back');
    } finally { await t.g(`window.ts.settings({ uiScale: ${was} })`); }
  });

  // Beta 3.19: a tall window: the top at the top, the campaigns at the bottom, the campaign itself in the middle
  area.quick('a tall window: the campaign sits in the middle between the top and the campaigns', async (t) => {
    await home(t);
    await sized(t, 1300, 1225, async () => {
      const r = await t.g(`(() => { const b = (sel) => document.querySelector(sel).getBoundingClientRect();
        const top = b('.hm-top'); const main = b('.hm-main'); const foot = b('.hm-foot'); const left = b('.hm-left'); const right = b('.hm-right');
        return { above: Math.round(main.top - top.bottom), below: Math.round(foot.top - main.bottom), tops: Math.round(Math.abs(left.top - right.top)), footEnd: Math.round(innerHeight - foot.bottom) }; })()`);
      t.ok(r.above > 150 && Math.abs(r.above - r.below) < 40, 'as much room above as below', r);
      t.ok(r.tops < 4, 'both columns start at the same height', r);
      t.ok(r.footEnd < 60, 'the campaigns stay at the bottom', r);
    });
  });

  // Beta 3.68: a short, wide window: the campaign keeps room above and below (the screen gets smaller instead)
  area.quick('a short wide window: the campaign keeps room above and below', async (t) => {
    await home(t);
    await sized(t, 2000, 792, async () => {
      const r = await t.g(`(() => { const b = (sel) => document.querySelector(sel).getBoundingClientRect();
        const hs = +getComputedStyle(document.getElementById('home')).getPropertyValue('--hs');
        const top = b('.hm-top'); const main = b('.hm-main'); const foot = b('.hm-foot');
        return { hs, above: Math.round((main.top - top.bottom) / hs), below: Math.round((foot.top - main.bottom) / hs), footEnd: Math.round(innerHeight - foot.bottom) }; })()`);
      t.ok(r.above >= 100 && r.below >= 100, 'room above and below the campaign', r);
      t.ok(r.footEnd >= 0 && r.footEnd < 60, 'the campaigns stay at the bottom, in view', r);
    });
  });

  // 7 Dec 2026 (Glinn approved the mock-up notes/mockups/menu-anim): the menu wears the picked campaign's game: its
  // letters, its colours (they fade), its moving layers. Nothing of it runs while nobody sees the home.
  // (a campaign of its own for Cyberpunk RED, made while the demo plays D&D; the demo is the D&D one)
  const neon = async (t) => {
    let c = t.store.list().find((x) => x.name === 'Zz neon (test)');
    if (!c) {
      await t.openDemo();
      t.handle('campaign.create', { name: 'Zz neon (test)' }); await t.sleep(600);
      c = t.store.list().find((x) => x.name === 'Zz neon (test)');
      t.handle('campaign.open', { id: c.id }); await t.sleep(600);
      await t.g(`window.ts.settings({ rules: 'cpred' })`); await t.sleep(400);
    }
    t.handle('campaign.home');
    await t.until(() => t.g(`document.body.dataset.screen === 'home' && !!document.querySelector('.hm-slot[data-id="${c.id}"]')`), 6000, 'the main menu with the Cyberpunk RED campaign');
    return c;
  };
  const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
  const looks = (t) => t.g(`(() => { const cs = (s) => getComputedStyle(document.querySelector(s)); const n = cs('.hm-name');
    const running = document.getAnimations().filter((a) => a.playState === 'running' && a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('#home')).map((a) => a.animationName).filter(Boolean);
    return { info: Home.motionInfo(), font: n.fontFamily, caps: n.textTransform, item: cs('.hm-item[data-id="play"]').fontFamily, release: cs('.hm-brand .release').fontFamily, torch: getComputedStyle(document.body).getPropertyValue('--torch').trim(), running: [...new Set(running)].sort() }; })()`);
  const CP_ANIM = ['hm-neon', 'hm-rain', 'hm-scan', 'hm-spill', 'hm-tube']; const DD_ANIM = ['hm-candle', 'hm-clouds', 'hm-flick-a', 'hm-flick-b', 'hm-glint', 'hm-shaft'];

  area.quick('the menu wears the picked game: Cyberpunk RED in Bahnschrift capitals with rain, scan line and neon; D&D in Alegreya with torchlight, embers and dust; the colours fade to the right end', async (t) => {
    const red = await neon(t);
    const demo = t.demo();
    await t.clickSel(`.hm-slot[data-id="${red.id}"]`);
    const c = await t.until(async () => { const x = await looks(t); return x.info.look === 'cpred' && x.torch === rgb('#4fd6ff') && x; }, 4000, 'Cyberpunk RED, the colour faded to cyan');
    t.ok(/^Bahnschrift/.test(c.font) && c.caps === 'uppercase' && /^Bahnschrift/.test(c.item), 'the name and the menu in Bahnschrift capitals', c);
    t.ok(/Cascadia Mono|Consolas/.test(c.release), 'the release line in a monospace face', c.release);
    t.eq(c.info.layers, ['spill', 'rain', 'scan'], 'Cyberpunk RED\'s layers, none of D&D\'s', c.info);
    t.ok(CP_ANIM.every((a) => c.running.includes(a)) && !DD_ANIM.some((a) => c.running.includes(a)), 'its own motion runs, none of the other game\'s', c.running);
    t.ok(!c.info.canvas, 'no canvas loop under Cyberpunk RED (the canvas is D&D\'s)', c.info);
    t.ok(/connecting/.test(await t.g(`document.querySelector('.hm-link').textContent`)) || (await t.until(() => t.g(`/connecting/.test(document.querySelector('.hm-link').textContent)`), 2000, 'connecting typed')), '"connecting" types itself after the label');
    const play = await t.g(`(() => { const s = getComputedStyle(document.querySelector('.hm-item.main')).color; const n = (s.match(/[\\d.]+/g) || []).map(Number); return /srgb/.test(s) ? n.map((x) => x * 255) : n; })()`);
    t.ok(play[2] > 240 && play[2] - play[0] > 30, 'Play is cyan-white, not peach', play);
    await t.shot(t.gm(), 'menu-cpred');
    await t.clickSel(`.hm-slot[data-id="${demo.id}"]`);
    const mid = await looks(t);
    t.ok(mid.torch !== rgb('#e3963e'), 'right after the click the colour is still on its way (it fades, it does not snap)', mid.torch);
    const d = await t.until(async () => { const x = await looks(t); return x.info.look === 'dnd' && x.torch === rgb('#e3963e') && x; }, 4000, 'D&D, the colour faded back to orange');
    t.ok(/^Alegreya/.test(d.font) && d.caps === 'none' && /^Alegreya/.test(d.item), 'the name and the menu in Alegreya, as before', d);
    t.eq(d.info.layers, ['clouds', 'torch', 'shaft', 'canvas'], 'D&D\'s layers, none of Cyberpunk RED\'s', d.info);
    t.ok(DD_ANIM.every((a) => d.running.includes(a)) && !CP_ANIM.some((a) => d.running.includes(a)), 'its own motion runs, none of the other game\'s', d.running);
    const f0 = d.info.frames; await t.sleep(700);
    t.ok(d.info.canvas && (await t.g('Home.motionInfo().frames')) > f0 + 8, 'the canvas draws embers and dust', d.info);
    t.ok(await t.g(`!!document.querySelector('.hm-ink') || !document.querySelector('.hm-name.hm-inking')`), 'the name is drawn in ink, or has been');
    t.eq(await t.g(`[...document.querySelectorAll('.hm-fx, .hm-fx *')].every((e) => getComputedStyle(e).pointerEvents === 'none')`), true, 'the layers never take the mouse');
    await t.sleep(2600); // (the ink has settled)
    await t.shot(t.gm(), 'menu-dnd');
  });

  area.quick('the menu\'s motion stops when nobody sees it: on the maps, with Animated assets Still, and the canvas loop ends', async (t) => {
    await home(t);
    await t.until(async () => (await t.g('Home.motionInfo()')).canvas, 3000, 'the D&D canvas running');
    await t.clickSel('.hm-item[data-id="prep"]');
    await t.until(() => t.state.screen === 'play', 5000, 'the maps');
    await t.sleep(300);
    const a = await t.g('Home.motionInfo()'); await t.sleep(800); const b = await t.g('Home.motionInfo()');
    t.ok(!a.canvas && !a.want && a.frames === b.frames, 'on the maps the canvas loop is stopped (no frame asked for)', [a, b]);
    t.eq(await t.g(`document.getAnimations().filter((x) => x.effect && x.effect.target && x.effect.target.closest && x.effect.target.closest('#home')).length`), 0, 'and no animation of the home runs');
    await home(t);
    await t.until(async () => (await t.g('Home.motionInfo()')).canvas, 3000, 'back on the home: it runs again');
    const g0 = t.settings.gmAnim;
    try {
      await t.g(`window.ts.settings({ gmAnim: 'still' })`);
      const s = await t.until(async () => { const x = await t.g('Home.motionInfo()'); return x.still && x; }, 3000, 'Animated assets on your screen: Still');
      t.ok(!s.canvas && await t.g(`document.getElementById('home').classList.contains('hm-still')`), 'Still: the canvas stops, the layers stand still', s);
      t.eq(await t.g(`document.getAnimations().filter((x) => x.playState === 'running' && x.effect && x.effect.target && x.effect.target.closest && x.effect.target.closest('.hm-fx, .hm-name')).length`), 0, 'no layer moves');
    } finally { await t.g(`window.ts.settings({ gmAnim: ${JSON.stringify(g0 || 'light')} })`); }
  });

  area.quick('a long campaign name fits in Bahnschrift capitals too: smaller, or it ends in an ellipsis, never over the right column', async (t) => {
    const red = await neon(t);
    const long = 'The Unbelievably Long Campaign of the Neon Saints and Their Many Sorrows';
    try {
      await t.cmd('campaign.rename', { id: red.id, name: long }); await t.g('Home.refresh()');
      if (!(t.store.cur && t.store.cur.meta.id === red.id)) t.eq(path.basename(t.store.findDir(red.id)), long, 'the folder follows the name (YA38)');
      await t.clickSel(`.hm-slot[data-id="${red.id}"]`);
      await t.until(async () => (await t.text('.hm-name')) === long, 3000, 'the long name shown');
      await t.until(async () => (await t.g('Home.motionInfo()')).look === 'cpred', 3000, 'Cyberpunk RED');
      await t.sleep(400);
      const r = await t.g(`(() => { const n = document.querySelector('.hm-name'); const cs = getComputedStyle(n); const a = n.getBoundingClientRect(); const b = document.querySelector('.hm-right').getBoundingClientRect();
        return { size: parseFloat(cs.fontSize), over: n.scrollWidth > n.clientWidth + 1, ell: cs.textOverflow, right: Math.round(a.right), col: Math.round(b.left), lines: Math.round(n.offsetHeight / parseFloat(cs.lineHeight)) }; })()`);
      t.ok(r.size < 88 && r.size >= 40, 'the name got smaller', r);
      t.ok((!r.over || r.ell === 'ellipsis') && r.right <= r.col && r.lines === 1, 'one line, inside its column (or an ellipsis)', r);
      t.ok(await t.g(`(() => { const l = document.querySelector('.hm-label'); return l.scrollHeight <= l.clientHeight + 2; })()`), '"connecting" with a long name stays on the label\'s line');
      await t.shot(t.gm(), 'menu-long');
    } finally { await t.cmd('campaign.rename', { id: red.id, name: 'Zz neon (test)' }); await t.g('Home.refresh()'); }
  });

  area.quick('a small window: the Cyberpunk RED menu shrinks as a whole, its layers with it', async (t) => {
    const red = await neon(t);
    await t.clickSel(`.hm-slot[data-id="${red.id}"]`);
    await t.until(async () => (await t.g('Home.motionInfo()')).look === 'cpred', 3000, 'Cyberpunk RED');
    await sized(t, 1100, 680, async () => {
      const r = await t.g(`(() => { const hs = +getComputedStyle(document.getElementById('home')).getPropertyValue('--hs'); const band = document.querySelector('.hm-scan-band').getBoundingClientRect(); const fx = document.querySelector('.hm-fx').getBoundingClientRect();
        return { hs, band: Math.round(band.height), fx: [Math.round(fx.width), Math.round(fx.height)], win: [innerWidth, innerHeight] }; })()`);
      t.ok(r.hs < 0.8 && Math.abs(r.band - 160 * r.hs) < 2, 'the scan line scaled with the stage', r);
      t.ok(Math.abs(r.fx[0] - r.win[0]) < 2 && Math.abs(r.fx[1] - r.win[1]) < 2, 'the layers cover the window', r);
      await t.sleep(600);
      await t.shot(t.gm(), 'menu-small');
    });
    await home(t);
  });

  // (24 Dec 2026, a player's report) the GM window stayed hidden, and starting Tablescape again did not bring it
  area.quick('starting Tablescape a second time brings a hidden GM window back', async (t) => {
    const w = t.gm();
    w.hide();
    try {
      t.ok(!w.isVisible(), 'hidden');
      require('electron').app.emit('second-instance', {}, []);
      await t.until(() => w.isVisible(), 3000, 'the GM window');
    } finally { if (!w.isVisible()) w.show(); }
  });
};
