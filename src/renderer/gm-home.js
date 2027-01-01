// The home screen (Beta 3.17): one screen like a game's main menu, for all campaigns.
//   The picked campaign fills it: its name, its party, PLAY and PREPARE THE MAPS, a menu (Players, Screens on the table,
//   Campaign settings, Options), a line that says whether the table is ready, Continue and the latest maps on the
//   right, its cover map drifting slowly behind. The other campaigns wait as slots along the bottom.
//   Picking a slot only shows that campaign; it opens when it is played or changed. Players, Screens, Campaign
//   settings and the table check slide in from the right, their edge the orange diagonal.
//   The layout is drawn for 1500 x 880 and scaled to the window, like a game.
'use strict';

const Home = (() => {
  const { h, iconEl, Thumbs, toast, openMenu, askText, dialog } = UI;
  const cmd = (type, payload) => window.ts.cmd(type, payload);
  const W0 = 1500; const H0 = 900; // the size the screen is drawn for
  let root = null;
  let S = null; // the GM state
  let list = null; // campaign.list: the campaigns with what the home shows of each
  let listBusy = null;
  let selId = null; // the campaign picked on the home screen (opens only when played or changed)
  let about = null;
  let devices = null; // the speakers the sound window knows (the status line and the table check)
  const el = {};

  // "today", "yesterday", "3 days ago"
  function ago(ts) {
    if (!ts) return '';
    const day = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
    const days = Math.round((day(Date.now()) - day(ts)) / 86400000);
    if (days <= 0) return 'today';
    if (days === 1) return 'yesterday';
    if (days < 30) return `${days} days ago`;
    return new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const fileUrl = (p) => (window.ts.fileUrl ? window.ts.fileUrl(p) : UI.pathToUrl(p));
  const sig = (node, v) => { const s = JSON.stringify(v); if (node.dataset.sig === s) return false; node.dataset.sig = s; return true; };

  // =====================================================================
  // The frame: built once
  // =====================================================================
  function mount(elRoot) {
    root = elRoot;
    root.classList.add('hm');
    el.bg = h('div', { class: 'hm-bg', 'aria-hidden': 'true' });
    el.shade = h('div', { class: 'hm-shade', 'aria-hidden': 'true' });

    // the top: the name with the release under it; on the right updates, Tutorial, Guide, Library, Discord, Ko-fi
    el.release = h('span', { class: 'release' });
    const top = h('header', { class: 'hm-top' },
      h('div', { class: 'hm-brand' }, h('h1', { class: 'wordmark' }, 'Tablescape'), el.release),
      el.libLost = h('div', { class: 'hm-liblost', hidden: true }), // (YT15: this session runs on Documents)
      h('div', { class: 'hm-actions' },
        h('div', { class: 'upd-slot' }),
        // (P6: the Tutorial button comes back with the tutorial; it only said "coming soon")
        h('button', { class: 'btn hm-tb', 'data-tip': 'Guide: first evening, keys, what\'s new, report a problem (?)', onclick: () => Guide.open() }, iconEl('book'), 'Guide'), // (YQ27.3: the tab last open)
        h('button', { class: 'btn hm-tb', 'data-tip': 'Open the folder with your maps, tokens and effects', onclick: () => window.ts.library('open') }, iconEl('folder'), 'Library folder'), // (UI audit VJ9, Glinn: the rail's "Library" is the drawer; this one opens the Windows folder)
        h('button', { class: 'btn hm-tb hm-ic', 'aria-label': 'Discord', 'data-tip': 'Tablescape on Discord: help, bug reports, ideas, news', onclick: () => window.ts.app('link.open', { to: 'discord' }) }, iconEl('logo-discord')),
        h('button', { class: 'btn hm-tb hm-ic', 'aria-label': 'Ko-fi', 'data-tip': 'Support Tablescape on Ko-fi', onclick: () => window.ts.app('link.open', { to: 'kofi' }) }, iconEl('logo-kofi'))));

    // the left: the campaign
    el.labelText = h('span', {}, 'Campaign');
    el.link = h('span', { class: 'hm-link gone' }); // (Cyberpunk RED: "connecting · …" types itself here)
    el.label = h('div', { class: 'hm-label' }, el.labelText, el.link);
    el.name = h('h1', { class: 'hm-name' });
    el.meta = h('div', { class: 'hm-meta' });
    el.party = h('div', { class: 'hm-party' });
    el.menu = h('nav', { class: 'hm-menu', 'aria-label': 'Campaign' }); // (Beta 3.19: Play and Prepare the maps are lines of it)
    const left = h('div', { class: 'hm-left' }, el.label, el.name, el.meta, el.party, el.menu);

    // the right: Continue, the latest maps
    el.right = h('aside', { class: 'hm-right' });

    // the bottom: the campaigns
    el.slots = h('div', { class: 'hm-slots', role: 'listbox', 'aria-label': 'Campaigns' });
    // (audit YA3) the wheel scrolls the row sideways, like the map strip; a fade shows where it is cut
    el.slots.addEventListener('wheel', (e) => {
      const s = el.slots;
      if (s.scrollWidth <= s.clientWidth + 1 || e.ctrlKey) return;
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!d) return;
      e.preventDefault(); e.stopPropagation();
      s.scrollBy({ left: d * (e.deltaMode === 1 ? 40 : 1.4), behavior: 'smooth' });
    }, { passive: false });
    el.slots.addEventListener('scroll', () => slotsCut(), { passive: true });
    el.deleted = h('button', { class: 'btn ghost small hm-deleted', onclick: recentlyDeleted });
    const foot = h('footer', { class: 'hm-foot' }, el.slots, el.deleted);
    // (YT8.7) the home's toasts sit above the campaigns, never on them
    const footY = () => { const r = foot.getBoundingClientRect(); if (r.height) document.body.style.setProperty('--home-foot', `${Math.max(0, Math.round(innerHeight - r.top))}px`); };
    new ResizeObserver(footY).observe(foot); window.addEventListener('resize', footY);

    el.drawers = h('div', { class: 'hm-drawers' });
    el.top = top; el.main = h('div', { class: 'hm-main' }, left, el.right); el.foot = foot;
    el.stage = h('div', { class: 'hm-stage' }, top, el.main, foot, el.drawers);
    // (7 Dec 2026) the moving layers of both games, between the shade and the stage (see "Motion" below)
    el.cv = h('canvas', { class: 'hm-fxc' });
    const layer = (kind, name, ...kids) => h('div', { class: `hm-fxl ${kind}`, dataset: { l: name } }, ...kids);
    const d = (cls) => h('div', { class: cls });
    el.fx = h('div', { class: 'hm-fx', 'aria-hidden': 'true' },
      layer('cp', 'spill', d('hm-spill-a'), d('hm-spill-b')),
      layer('cp', 'rain', h('div', { class: 'hm-rain-wrap' }, d('hm-rain far'), d('hm-rain near'))),
      layer('cp', 'scan', d('hm-scan-lines'), d('hm-scan-band')),
      layer('dd', 'clouds', d('hm-clouds')),
      layer('dd', 'torch', d('hm-torch-l'), d('hm-torch-l2'), d('hm-torch-r')),
      layer('dd', 'shaft', d('hm-shaft')),
      layer('dd', 'canvas', el.cv));
    root.append(el.bg, el.shade, el.fx, el.stage);
    fit();
    window.addEventListener('resize', fit);
    window.addEventListener('keydown', onKey, true);
    motionHooks();
    window.ts.app('about').then((a) => { about = a; el.release.textContent = a ? a.label : ''; libLost(a && a.libraryLost); }).catch(() => {});
  }
  // (YT15) the usual library was not reachable at the start: said on the home, with Try again (Tablescape starts again with it)
  function libLost(p) {
    if (!p || !el.libLost) return;
    el.libLost.hidden = false;
    el.libLost.replaceChildren(iconEl('alert-triangle'), h('span', {}, `Your library at ${p} is not reachable`),
      h('button', { class: 'btn small', onclick: async () => { const r = await window.ts.app('library.retry').catch(() => null); if (r && r.canceled) return; if (!r || !r.ok) toast('Still not reachable', { kind: 'error' }); } }, 'Try again'));
  }
  // scaled to the window like a game: drawn for W0 x H0; a wider or taller window gets more room, not bigger type.
  // The campaign and its menu keep at least AIR above and below: a short window makes it all a bit smaller instead.
  const AIR = 110;
  function needH() {
    const st = el.stage;
    if (!st || !st.offsetHeight) return H0; // not shown yet
    const cs = getComputedStyle(st);
    const n = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + el.top.offsetHeight + el.main.offsetHeight + el.foot.offsetHeight + 2 * AIR;
    return Math.max(H0, Math.ceil(n));
  }
  function fit() {
    if (!root) return;
    // (audit YA12) Ctrl + makes it bigger too (the window's zoom alone gave the stage more room, not bigger type), as
    // far as the menu still fits; the pop-ups never get smaller than in a big window, as the settings panel
    const z = Math.min(1.3, Math.max(0.7, Number(S && S.settings && S.settings.uiScale) || 1));
    const n = needH();
    const s = Math.min(Math.min(window.innerWidth / W0, window.innerHeight / n) * z, Math.min(window.innerWidth / 1150, window.innerHeight / Math.max(1, n - 2 * AIR + 40)));
    const v = String(Math.max(0.4, Math.round(s * 1000) / 1000));
    if (root.style.getPropertyValue('--hs') !== v) { root.style.setProperty('--hs', v); root.style.setProperty('--hd', String(Number(v) < 1 ? Math.round(1000 / Number(v)) / 1000 : 1)); }
    hsNow = Number(v);
    if (el.slots) slotsCut(); // (YA3)
    if (wantCanvas) sizeCanvas();
  }

  // =====================================================================
  // State
  // =====================================================================
  // gm.js: on the home screen (no campaign open) and on a campaign's page (one open)
  function update(s, prevScreen) {
    const was = S;
    S = s;
    const openId = s.campaign ? s.campaign.id : null;
    const entering = prevScreen !== 'home' && prevScreen !== 'campaign';
    if (openId && (entering || !was || !was.campaign || was.campaign.id !== openId)) selId = openId;
    if (entering) { devices = null; navSel = null; loadDevices(); arrive(!prevScreen); }
    if (entering || (openId && openId !== missingFor)) loadMissing();
    if (entering || !list || (was && was.campaign && s.campaign && was.campaign.name !== s.campaign.name) || (!!openId !== !!(list && list.open)) || (list && openId && list.open !== openId)) refresh();
    paint();
  }
  // (kept for transfer-ui.js and older callers: the list again, e.g. after an import)
  function show(id) { // (audit YA40) show(id): that campaign picked, as after an import
    const p = refresh();
    if (typeof id === 'string' && p) p.then(() => { if (items().some((c) => c.id === id)) pick(id); });
  }
  function page(s) { update(s, S && S.screen); }
  async function refresh() {
    if (listBusy) return listBusy;
    listBusy = cmd('campaign.list').then((r) => { list = r && r.ok ? r : list; listBusy = null; paint(); return list; }).catch(() => { listBusy = null; });
    return listBusy;
  }
  async function loadDevices() {
    devices = (await window.ts.sound('devices').catch(() => null)) || null;
    paint();
  }
  // (audit YA21) how many files the open campaign misses: every kind (tokens, overlays, snapshots, Ready lists …), not only maps and music
  let missingN = null; let missingFor = null;
  async function loadMissing() {
    const id = S && S.campaign ? S.campaign.id : null;
    missingFor = id;
    const l = id ? await window.ts.app('missing.list').catch(() => null) : null;
    if (missingFor !== id) return;
    missingN = Array.isArray(l) ? l.length : null;
    paint();
  }
  // a slow fade in after the splash; (YA31) back from the maps only a short fade, the arrival (ink, connecting) is not played again
  function arrive(full) {
    if (!root) return;
    el.stage.classList.remove('hm-swap'); // (its breath would out-rank the fade in)
    root.classList.remove('hm-arrive', 'hm-return'); void root.offsetWidth; root.classList.add(full ? 'hm-arrive' : 'hm-return');
    if (full) introId = undefined; // (the name is drawn in again, or connects again)
    setTimeout(() => { fitName(); fit(); }, 0);
  }

  const items = () => (list && list.campaigns) || [];
  function selItem() {
    const all = items();
    return all.find((c) => c.id === selId) || all.find((c) => list && c.id === list.lastId && !c.broken) || all.find((c) => !c.broken) || all[0] || null;
  }
  const isOpen = (id) => !!(S && S.campaign && S.campaign.id === id);
  // the picked campaign as the home shows it: from the open campaign while it is open (live), else from the list
  function view() {
    const it = selItem();
    if (!it) return null;
    if (isOpen(it.id)) {
      const c = S.campaign;
      return { id: c.id, item: it, live: true, broken: false, name: c.name, lastSession: c.lastSession, chapters: c.chapters.length,
        maps: c.chapters.reduce((n, ch) => n + ch.maps.length, 0), players: c.party.length, session: c.session, pv: c.preview || it.preview || {} };
    }
    return { id: it.id, item: it, live: false, broken: !!it.broken, name: it.name, lastSession: it.lastSession, chapters: it.chapters, maps: it.maps,
      players: it.players, session: null, pv: it.preview || {} };
  }

  // =====================================================================
  // Painting
  // =====================================================================
  // (7 Dec 2026, Glinn: "When switching campaigns with different rulesets, change the theme right away in the menu")
  // The screen's accents follow the game (styles.css body.gm[data-rules]); gm-play.js set that only on the maps, so the
  // menu kept the colours of the campaign opened last. Here: the picked campaign's game, the moment it is picked (the
  // open one from its live settings, another from the list). Not while the maps are shown: they are the open campaign's.
  function paintRules(v) {
    if (typeof FXDATA !== 'object' || document.body.dataset.screen === 'play') return;
    const id = FXDATA.rulesOf(v ? (v.live ? S && S.settings && S.settings.rules : v.pv && v.pv.rules) : null).id;
    if (document.body.dataset.rules !== id) document.body.dataset.rules = id;
    setLook(id === 'cpred' ? 'cpred' : 'dnd'); // (Pathfinder wears the D&D set)
  }
  function paint() {
    if (!root || !list) return;
    const v = view();
    paintRules(v);
    root.classList.toggle('hm-empty', !v);
    paintBg(v);
    paintLeft(v);
    paintRight(v);
    paintSlots(v);
    for (const f of refs) f();
    if (window.App && App.updateSlot) App.updateSlot();
    fit(); // the party or the menu may have grown
    motion();
    const iid = v && !v.broken ? `${v.id} ${v.name}` : null; // (a new name arrives again too)
    if (iid !== introId) { introId = iid; if (iid) intro(); else introStop(); }
  }

  // the cover map behind it all, full size, drifting slowly; a new campaign's fades in over the last
  function paintBg(v) {
    const pic = v && v.pv && v.pv.cover;
    const key = pic ? pic.path : '';
    if (el.bg.dataset.key === key) return;
    el.bg.dataset.key = key;
    for (const old of [...el.bg.children]) { old.classList.add('out'); setTimeout(() => old.remove(), 900); }
    if (!pic) return;
    const url = pic.url || fileUrl(pic.path);
    const node = pic.kind === 'video'
      ? h('video', { class: 'hm-pic', src: url, autoplay: true, muted: true, loop: true, playsinline: true })
      : h('img', { class: 'hm-pic', src: url, alt: '', draggable: 'false' });
    if (node.tagName === 'VIDEO') { node.muted = true; node.play().catch(() => {}); }
    const done = () => node.classList.add('in');
    node.addEventListener(pic.kind === 'video' ? 'loadeddata' : 'load', done, { once: true });
    node.addEventListener('error', () => node.remove(), { once: true });
    el.bg.append(node);
  }

  function paintLeft(v) {
    if (!v) {
      el.labelText.textContent = 'Tablescape';
      el.name.textContent = 'No campaign yet';
      el.meta.textContent = 'Start one, or bring one in from a .tablescape file.';
      el.party.replaceChildren();
      paintMenu(null);
      return;
    }
    el.labelText.textContent = 'Campaign';
    if (el.name.textContent !== v.name) { nameText(v.name); el.name.dataset.tip = v.name; fitName(); }
    if (v.broken) {
      el.meta.textContent = 'This campaign\'s file is damaged';
      el.party.replaceChildren();
      paintMenu(v);
      return;
    }
    el.meta.textContent = [gameOf(v.live, v.pv).label, v.lastSession ? `Last played ${ago(v.lastSession)}` : 'Not played yet', plural(v.players, 'player', 'players'), plural(v.maps, 'map', 'maps')].join(' · ');
    paintParty(v);
    paintMenu(v);
  }

  // the name with one letter in a span of its own: under Cyberpunk RED that letter is the neon sign's bad tube
  function nameText(s) {
    if (s.length < 3) { el.name.textContent = s; return; }
    const i = Math.max(1, Math.min(s.length - 2, Math.floor(s.length * 0.62)));
    const j = s[i] === ' ' ? i + 1 : i;
    el.name.replaceChildren(s.slice(0, j), h('span', { class: 'hm-tube' }, s[j]), s.slice(j + 1));
  }
  // a long name gets smaller type until it fits on one line (from the game's own size: 80 Alegreya, 88 Bahnschrift)
  function fitName() {
    el.name.style.fontSize = '';
    requestAnimationFrame(() => {
      if (!el.name.clientWidth) return; // (hidden: fitted when the home comes back)
      let px = parseFloat(getComputedStyle(el.name).fontSize) || 80;
      while (px > 46 && el.name.scrollWidth > el.name.clientWidth + 1) { px -= 4; el.name.style.fontSize = `${px}px`; }
    });
  }

  function paintParty(v) {
    const party = (v.pv && v.pv.party) || [];
    if (!sig(el.party, [v.id, party])) return;
    const MAX = 8;
    const faces = party.slice(0, MAX).map((p) => h('button', { class: `hm-pc ${p.away ? 'away' : ''}`, 'data-tip': p.away ? `${p.name}: not here today` : p.name, onclick: () => drawer('players', { name: p.name }) }, // (YA37: the face opens that player's row)
      p.face ? h('img', { src: p.face, alt: '', draggable: 'false' }) : h('span', { class: 'hm-pc-initial' }, (p.name || '?').slice(0, 1).toUpperCase()),
      h('span', { class: 'hm-pc-name' }, p.name)));
    if (party.length > MAX) faces.push(h('button', { class: 'hm-pc more', onclick: () => drawer('players') }, h('span', { class: 'hm-pc-initial' }, `+${party.length - MAX}`), h('span', { class: 'hm-pc-name' }, 'more')));
    faces.push(h('button', { class: 'hm-pc add', 'data-tip': 'Add a player character', onclick: () => drawer('players', { focusAdd: true }) }, h('span', { class: 'hm-pc-initial' }, iconEl('plus')), h('span', { class: 'hm-pc-name' }, 'Add')));
    el.party.replaceChildren(...faces);
  }

  // Beta 3.19: one list like a game's menu, Play first and glowing; the mouse and the arrow keys move one marker
  let navSel = null; // the id of the marked line
  const openSettings = () => { closeDrawer(true); App.openOptions(problems().length ? 'check' : undefined); };
  function menuItems(v) {
    const settingsLine = { id: 'options', label: 'Tablescape settings', run: openSettings, gap: true };
    if (!v) return [{ id: 'new', label: 'New campaign', run: create, main: true }, { id: 'import', label: 'Import', run: () => TransferUI.importPick(), tip: 'A .tablescape file from another GM or another PC' }, { id: 'demo', label: 'Demo campaigns', run: () => TransferUI.importDemo() }, settingsLine]; // (YA34: the demo right here)
    if (v.broken) { // (audit YA18: with no backups it was a dead end; now it can be looked at or deleted too)
      const none = !v.item.backups;
      return [{ id: 'backups', label: 'Backups', run: () => earlier(v.item), main: !none, tip: 'This campaign\'s file is damaged: bring back a backup' },
        { id: 'folder', label: 'Show in folder', run: () => window.ts.app('folder.show', { path: v.item.folder }), main: none },
        { id: 'delete', label: 'Delete …', run: () => askDelete(v.item) }, settingsLine];
    }
    const bare = !v.session && !!(v.pv && v.pv.bare); // (YU20.3: no map has a picture yet: Prepare the maps glows, in its place)
    return [
      { id: 'play', label: v.session ? 'Back to the table' : 'Play', run: () => play(), main: !bare, tip: v.session ? 'The maps, as you left them' : 'Start the session' },
      ...(v.session ? [{ id: 'end', label: 'End the session', run: () => endSession() }] : []), // (audit YA1)
      ...(v.session ? [] : [{ id: 'prep', label: 'Prepare the maps', run: () => prepare(), main: bare, tip: 'Open the maps without starting: the table stays as it is' }]),
      { id: 'players', label: 'Players', run: () => drawer('players') },
      { id: 'settings', label: 'Campaign settings', run: () => campaignSettings() },
      settingsLine,
    ];
  }
  function paintMenu(v) {
    const list = menuItems(v);
    if (sig(el.menu, list.map((m) => [m.id, m.label, m.tip || '', !!m.main]))) {
      el.menu.replaceChildren(...list.map((m) => h('button', { class: `hm-item hm-nav ${m.main ? 'main' : ''} ${m.gap ? 'gap' : ''}`, dataset: { id: m.id }, 'data-tip': m.tip || null,
        onpointerenter: () => mark(m.id), onfocus: () => mark(m.id) }, h('span', {}, m.label))));  // (audit YA14: the diamond follows the Tab key)
    }
    for (const b of el.menu.children) { const m = list.find((x) => x.id === b.dataset.id); if (m) b.onclick = () => { mark(m.id); m.run(); }; } // (they change with the campaign)
    mark(list.some((m) => m.id === navSel) ? navSel : list[0].id);
    paintDot();
  }
  function mark(id) {
    navSel = id;
    for (const b of el.menu.querySelectorAll('.hm-item')) b.classList.toggle('sel', b.dataset.id === id);
  }

  // is the table ready (the TV, the speakers, one inch is one inch, the files): the whole check is in Tablescape settings;
  // the home shows a dot on Tablescape settings while something needs a look (Beta 3.19: no status line any more)
  // (audit YA20: one list: the dot shows exactly what the Table check warns about; one screen or no calibration is no warning)
  const problems = () => { if (!S || !S.view || !S.table) return []; try { return checks().filter((r) => r.state === 'warn').map((r) => r.text); } catch { return []; } };
  function paintDot() {
    const b = el.menu.querySelector('.hm-item[data-id="options"]');
    if (!b) return;
    const p = problems();
    let dot = b.querySelector('.hm-dot');
    if (p.length && !dot) { dot = h('i', { class: 'hm-dot', 'aria-hidden': 'true' }); b.append(dot); } else if (!p.length && dot) dot.remove();
    const tip = p.length ? `Table check: ${p.join(' · ')}` : null;
    if ((b.dataset.tip || null) !== tip) { if (tip) b.dataset.tip = tip; else delete b.dataset.tip; }
    b.classList.toggle('warn', !!p.length);
  }

  function picEl(pic, cls) {
    if (!pic) return h('div', { class: `${cls} hm-nopic` }, iconEl('map-2'));
    return h('div', { class: cls }, Thumbs.img(pic.path, pic.kind, pic.thumb, 'cover-img'));
  }
  function paintRight(v) {
    const pv = (v && !v.broken && v.pv) || {};
    if (!sig(el.right, [v && v.id, pv.cont, pv.recent, v && v.maps])) return;
    const parts = [];
    if (pv.cont) {
      parts.push(h('div', { class: 'hm-caps' }, 'Last map'), // (audit YA4: it opens the map, no session: named for what it does; Play starts the evening)
        h('button', { class: 'hm-cont', onclick: () => openMap(pv.cont.id) }, picEl(pv.cont.pic, 'hm-cont-pic'),
          h('span', { class: 'hm-cont-text' }, h('b', {}, pv.cont.name), h('span', {}, pv.cont.live ? 'On the table when you stopped' : 'Last opened'))));
    }
    if (pv.recent && pv.recent.length) {
      parts.push(h('div', { class: 'hm-caps' }, 'Latest maps'),
        ...pv.recent.map((m) => h('button', { class: 'hm-recent', 'data-tip': m.name, onclick: () => openMap(m.id) }, picEl(m.pic, 'hm-recent-pic'), h('span', { class: 'ellipsis' }, m.name))));
    }
    if (parts.length && v && v.maps) parts.push(h('button', { class: 'hm-all', onclick: () => prepare() }, `All ${plural(v.maps, 'map', 'maps')}`, iconEl('chevron-right')));
    el.right.replaceChildren(...parts);
  }

  // (audit YJ26) the game a campaign plays by: the open one's from its live settings, another's from the list
  const gameOf = (live, pv) => FXDATA.rulesOf(live ? S && S.settings && S.settings.rules : pv && pv.rules);
  function paintSlots(v) {
    const all = items();
    const deletedN = (list && list.deleted) || 0;
    el.deleted.hidden = !deletedN;
    el.deleted.replaceChildren(iconEl('trash'), `Recently deleted (${deletedN})`);
    const openName = S && S.campaign ? S.campaign.name : null;
    const cov = (c) => (isOpen(c.id) && v && v.id === c.id ? (v.pv && v.pv.cover) : c.coverPath ? { path: c.coverPath, kind: c.coverKind, thumb: c.coverThumb } : null);
    const liveId = runningName() ? S.campaign.id : null; // (YA33: the campaign whose session runs on the table)
    const game = (c) => (c.broken ? '' : gameOf(isOpen(c.id), c.preview).short || ''); // (YJ26: 2014, 2024, PF2, RED on each card)
    if (!sig(el.slots, [all.map((c) => [c.id, isOpen(c.id) ? openName : c.name, c.broken, cov(c), game(c)]), v && v.id, liveId])) return;
    const slots = all.map((c) => {
      const on = !!v && c.id === v.id;
      const pic = cov(c);
      return h('button', {
        class: `hm-slot ${on ? 'on' : ''} ${c.broken ? 'broken' : ''} ${c.id === liveId ? 'live' : ''}`, role: 'option', 'aria-selected': String(on), dataset: { id: c.id },
        onclick: () => pick(c.id), ondblclick: () => { if (!c.broken) { const v = view(); if (v && v.session) play(); else prepare(); } }, // (UI audit VJ8, Glinn: a double click opens the maps and starts no session; a session that runs: back to the table)
        oncontextmenu: (e) => { e.preventDefault(); campaignMenu(c, e.clientX, e.clientY); },
      },
      c.broken ? h('div', { class: 'hm-slot-pic hm-nopic' }, iconEl('alert-triangle')) : picEl(pic, 'hm-slot-pic'),
      h('span', { class: 'hm-slot-name', 'data-tip': isOpen(c.id) && openName ? openName : c.name }, isOpen(c.id) && openName ? openName : c.name), // (YA35: the full name on hover)
      game(c) ? h('span', { class: 'hm-slot-game' }, game(c)) : null,
      c.id === liveId ? h('span', { class: 'hm-slot-live', 'data-tip': 'On the table' }) : null);
    });
    slots.push(h('button', { class: 'hm-slot new', onclick: create }, iconEl('plus'), h('span', {}, 'New')),
      h('button', { class: 'hm-slot new', onclick: () => TransferUI.importPick(), 'data-tip': 'A .tablescape file from another GM or another PC' }, iconEl('file-import'), h('span', {}, 'Import')));
    el.slots.replaceChildren(...slots);
    const on = el.slots.querySelector('.hm-slot.on');
    if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    slotsCut();
  }
  function slotsCut() {
    const s = el.slots;
    s.classList.toggle('cut-l', s.scrollLeft > 2);
    s.classList.toggle('cut-r', s.scrollLeft + s.clientWidth < s.scrollWidth - 2);
  }

  // =====================================================================
  // Actions
  // =====================================================================
  let lastPick = 0; let pickGap = Infinity; // (YA35: picks that come fast, e.g. an arrow held: no breath of the stage, no ink)
  const rushed = () => Date.now() - lastPick < 800 && pickGap < 800;
  function pick(id) {
    if (list && list.lastId !== id) { list.lastId = id; cmd('campaign.select', { id }); } // (remembered for the next start)
    if (selId === id && view() && view().id === id) return;
    selId = id;
    pickGap = Date.now() - lastPick; lastPick = Date.now();
    closeDrawer();
    paint();
  }
  // (audit YA15) the one question before something ends the running session; true when nothing runs or the GM says yes
  const runningName = () => (S && S.campaign && S.campaign.session ? S.campaign.name : null);
  async function askEndSession(why, ok) {
    const ending = runningName();
    return !ending || UI.confirm(`End the session of ${ending}?`, `${why} The table goes back to its title.`, { ok, danger: true });
  }
  // the picked campaign opens (another one open closes first: its session ends)
  async function ensureOpen() {
    const v = view();
    if (!v || v.broken) return false;
    if (isOpen(v.id)) return true;
    const ending = runningName();
    // (UI audit VJ6: a look at another campaign ended the running session without a word)
    if (!(await askEndSession(`Opening ${v.name} ends it.`, 'End it and open'))) return false;
    const r = await UI.withLoader('Opening the campaign …', () => cmd('campaign.open', { id: v.id }));
    if (!r || !r.ok) { toast((r && r.error) || 'That campaign could not be opened.', { kind: 'error' }); return false; }
    for (let i = 0; i < 40 && !isOpen(v.id); i++) await new Promise((res) => setTimeout(res, 50)); // (its state is on its way)
    if (ending) toast(`The session of ${ending} has ended`, { ms: 3500 });
    return isOpen(v.id);
  }
  // (audit YA16) from outside the home (after an import): pick that campaign and open it the home's way, with the question
  async function openCampaign(id) {
    await refresh();
    pick(id);
    const v = view();
    return !!v && v.id === id && ensureOpen();
  }
  async function play() {
    const v = view();
    if (!v || v.broken) return;
    if (v.session) { cmd('campaign.play'); return; }
    if (!(await ensureOpen())) return;
    const r = await cmd('session.start');
    if (r && r.ok && r.label) toast(r.label, { ms: 5000 });
  }
  // (audit YA1: the end of the evening) asks once; the table goes dark, the campaign stays here; a changed session log is offered for export
  async function endSession() {
    if (!(await UI.confirm('End the session?', 'The table goes dark.', { ok: 'End the session', danger: true }))) return;
    const r = await cmd('session.end');
    if (!r || !r.ok) return;
    toast('The session has ended', { ms: 3500 });
    if (r.notesDirty && await UI.confirm('Export tonight\'s session log?', 'It goes into the campaign\'s Session logs folder.', { ok: 'Export', cancel: 'Not now', danger: false })) {
      const x = await cmd('notes.export');
      if (x && x.ok) toast(`Session log exported: ${x.name}`, { ms: 4000 });
    }
  }
  async function prepare() {
    if (!(await ensureOpen())) return;
    cmd('campaign.play');
  }
  async function openMap(id) {
    if (!(await ensureOpen())) return;
    await cmd('edit.open', { id });
    cmd('campaign.play');
  }
  async function create() {
    // (audit YJ1: the game in the same dialog, the one played last already picked; before, it came silently from that one)
    if (!(await askEndSession('A new campaign ends it.', 'End it and go on'))) return; // (audit YA15: New ended it without a word)
    const ending = runningName();
    let rules = FXDATA.rulesOf(S && S.settings && S.settings.rules).id;
    const games = h('div', { class: 'seg seg-4 hm-new-rules', role: 'radiogroup', 'aria-label': 'Game' });
    const mark = () => { for (const b of games.children) { const on = b.dataset.v === rules; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); } };
    for (const r of Object.values(FXDATA.RULES)) games.append(h('button', { type: 'button', class: 'seg-btn', role: 'radio', dataset: { v: r.id }, 'aria-label': r.label, onclick: () => { rules = r.id; mark(); } }, h('span', {}, r.label)));
    mark();
    const name = await askText('Name your campaign', '', { ok: 'Create campaign', placeholder: 'Curse of the Ashen Crown', extra: games });
    if (!name) return;
    const made = await cmd('campaign.create', { name, rules });
    if (made && made.ok === false) toast(made.error || 'The campaign could not be made.', { kind: 'error' }); // (UI audit VJ7: it said nothing)
    else if (ending) toast(`The session of ${ending} has ended`, { ms: 3500 });
    refresh();
  }

  function campaignMenu(c, x, y) {
    if (c.broken) {
      openMenu(x, y, [
        { icon: 'history', label: 'Backups …', action: () => earlier(c) },
        { icon: 'folder', label: 'Show in folder', action: () => window.ts.app('folder.show', { path: c.folder }) },
        '-',
        { icon: 'trash', label: 'Delete …', danger: true, action: () => askDelete(c) }, // (audit YA18)
      ]);
      return;
    }
    openMenu(x, y, [
      { icon: 'player-play', label: 'Play', action: () => { pick(c.id); play(); } },
      // (audit YA38: the same lines, words and order as the menu and Campaign settings)
      ...(view() && view().id === c.id && view().session ? [] : [{ icon: 'map-2', label: 'Prepare the maps', action: () => { pick(c.id); prepare(); } }]),
      { icon: 'settings', label: 'Campaign settings', action: () => { pick(c.id); campaignSettings(); } },
      '-',
      { icon: 'pencil', label: 'Rename', action: () => rename(c) },
      { icon: 'folder', label: 'Show in folder', action: () => window.ts.library('open', c.folder) },
      { icon: 'history', label: 'Backups …', action: () => earlier(c) },
      { icon: 'file-export', label: 'Export …', action: () => TransferUI.exportDialog(c) },
      '-',
      { icon: 'trash', label: 'Delete …', danger: true, action: () => askDelete(c) },
    ]);
  }
  async function rename(c) {
    const cur = isOpen(c.id) ? S.campaign.name : c.name;
    const name = await askText('Rename campaign', cur);
    if (name && name !== cur) { const r = await cmd('campaign.rename', { id: c.id, name }); if (r && r.ok === false) toast(r.error || `${cur} could not be renamed.`, { kind: 'error' }); refresh(); } // (audit YA38)
  }

  // deleting asks first (the little maid is worried); a deleted campaign waits under Recently deleted
  function askDelete(c) {
    const keep = h('button', { class: 'btn', onclick: () => dlg.close() }, 'Cancel'); // (YS23.2)
    const del = h('button', { class: 'btn danger', onclick: async () => {
      dlg.close();
      closeDrawer();
      const r = await cmd('campaign.delete', { id: c.id });
      if (selId === c.id) selId = null;
      await refresh();
      if (r.ok) toast(`${c.name} deleted`, { action: { label: 'Recently deleted', run: () => recentlyDeleted() }, undo: async () => { const x = await cmd(r.undo.type, r.undo.payload); selId = c.id; refresh(); return x; } }); // (YT10.4: the toast says what came back, or the error)
      else toast((r && r.error) || `${c.name} could not be deleted.`, { kind: 'error' }); // (UI audit VJ7)
    } }, iconEl('trash'), 'Delete');
    const dlg = UI.dialog(`Delete ${c.name}?`, h('div', { class: 'del-ask' },
      h('p', { class: 'del-what' }, c.broken ? 'Its file is damaged' : `${plural(c.chapters, 'chapter', 'chapters')}, ${plural(c.maps, 'map', 'maps')} · ${c.lastSession ? `last played ${ago(c.lastSession)}` : 'not played yet'}`), // (audit YA18: a damaged one has no counts)
      isOpen(c.id) && runningName() ? h('p', { class: 'del-what' }, 'Tonight\'s session ends, and the table goes dark.') : null, // (YT8.1, audit YA15: said once, in its own line)
      h('p', { class: 'faint' }, 'Your library files stay. The campaign waits under Recently deleted.'),
      h('div', { class: 'modal-actions' }, keep, del)), { onClose: null }); // (YT9.1, audit YA38: the safe button on the left, as in every question)
    dlg.el.classList.add('del-dialog');
    dlg.el.append(h('div', { class: 'del-maid-box', 'aria-hidden': 'true' },
      h('img', { class: 'del-maid', src: 'maid-worried.webp', alt: '' }),
      ...[1, 2, 3].map((i) => h('span', { class: `del-q q${i}` }, '?'))));
    setTimeout(() => keep.focus(), 0);
  }

  // the campaigns deleted before: back with Restore, or gone for good
  async function recentlyDeleted() {
    const dlg = UI.dialog('Recently deleted', UI.loader('Looking …'), { wide: true });
    const fill = async () => {
      const r = await cmd('campaign.deleted');
      const rows = (r && r.list) || [];
      dlg.body.innerHTML = '';
      if (!rows.length) { dlg.body.append(h('p', { class: 'hint' }, 'Nothing here.')); return; }
      dlg.body.append(h('div', { class: 'del-list' }, ...rows.map((d) => h('div', { class: 'del-row' },
        h('div', { class: 'grow' }, h('b', {}, d.name), h('span', { class: 'faint' }, `${plural(d.chapters, 'chapter', 'chapters')}, ${plural(d.maps, 'map', 'maps')} · deleted ${ago(d.deleted)}`)),
        h('button', { class: 'btn small primary', onclick: async () => { const x = await cmd('campaign.undelete', { key: d.key }); if (x.ok) { toast(`${d.name} is back`); if (x.id) selId = x.id; } else toast((x && x.error) || `${d.name} could not be brought back.`, { kind: 'error' }); refresh(); fill(); } }, iconEl('restore'), 'Restore'),
        h('button', { class: 'btn small danger', 'data-tip': 'Delete it for good: this cannot be undone', onclick: async (e) => {
          const b = e.currentTarget;
          if (!b.classList.contains('sure')) {
            b.classList.add('sure'); b.lastChild.textContent = 'Sure? Delete for good'; b.dataset.at = String(performance.now());
            const disarm = () => { clearTimeout(b.__disarm); b.classList.remove('sure'); b.lastChild.textContent = 'Delete for good'; };
            b.addEventListener('pointerleave', disarm, { once: true }); // (YT8.4: it falls back when the mouse leaves)
            clearTimeout(b.__disarm); b.__disarm = setTimeout(disarm, 4000); // (audit YA38: not armed for minutes)
            return;
          }
          if (performance.now() - Number(b.dataset.at || 0) < 800) return; // (UI audit VH8: a double click is not a "yes": this cannot be undone)
          clearTimeout(b.__disarm);
          const x = await cmd('campaign.purge', { key: d.key });
          if (!x || !x.ok) toast((x && x.error) || `${d.name} could not be deleted for good.`, { kind: 'error' }); // (audit YA38)
          refresh(); fill();
        } }, iconEl('trash'), h('span', {}, 'Delete for good'))))),
        h('p', { class: 'hint' }, 'Kept in the library folder under Campaigns/.trash.'),
        h('div', { class: 'modal-actions' }, h('button', { class: 'btn danger', onclick: async () => { // (audit YA19: "until you empty it" had no Empty)
          if (!(await UI.confirm(`Delete ${plural(rows.length, 'campaign', 'campaigns')} for good?`, 'This cannot be undone.', { ok: 'Empty', danger: true }))) return;
          let failed = 0;
          for (const d of rows) { const x = await cmd('campaign.purge', { key: d.key }); if (!x || !x.ok) failed++; }
          if (failed) toast(`${plural(failed, 'campaign', 'campaigns')} could not be deleted for good: a file may be in use.`, { kind: 'error' }); // (audit YA38)
          refresh(); fill();
        } }, iconEl('trash'), 'Empty')));
    };
    fill();
  }

  // (YT8.5) "Today 19:02", "Yesterday 21:40", "Mon 8 Dec 18:30" (the year only when it is another)
  function shortWhen(t) {
    const d = new Date(t); const now = new Date();
    const hm = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const ago = Math.round((day(now) - day(d)) / 86400000);
    if (ago === 0) return `Today ${hm}`;
    if (ago === 1) return `Yesterday ${hm}`;
    return `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })} ${hm}`;
  }
  // backups made each time the campaign was opened; restoring keeps a copy of the current state first
  async function earlier(c) {
    const dlg = dialog(`Backups of ${c.name}`, UI.loader('Looking …'), { wide: true });
    let rows = null;
    try { rows = await window.ts.app('backups.list', { id: c.id }); } catch { rows = null; }
    dlg.body.innerHTML = '';
    if (!Array.isArray(rows)) { dlg.body.append(h('div', { class: 'dlg-empty' }, 'The backups could not be read.')); return; } // (UI audit VJ7: it stayed on "Looking …")
    if (!rows.length) { dlg.body.append(h('div', { class: 'dlg-empty' }, 'No backups yet. One is made each time you open the campaign.')); return; }
    // (R8: what is kept and that a restore keeps a copy of now: in the Guide and the tips of Campaign settings)
    let older = false; // (YA30: a thin line between this week and older copies)
    for (const b of rows) {
      const when = new Date(b.made).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      if (!older && Date.now() - b.made > 7 * 864e5) { older = true; dlg.body.append(h('div', { class: 'dlg-older' }, 'Older')); }
      dlg.body.append(h('div', { class: 'dlg-row backup' }, // (YT8.5: a muted icon and a short date: a backup is no warning)
        h('div', { class: 'dlg-title' }, iconEl('history'), h('span', { class: 'grow' }, shortWhen(b.made))),
        h('div', { class: 'dlg-sub' }, `${b.label || 'As it was on opening'} · ${plural(b.chapters, 'chapter', 'chapters')}, ${plural(b.maps, 'map', 'maps')}`), // (YA30: what the copy holds; one is made each time the campaign opens)
        h('div', { class: 'dlg-btns' }, h('button', { class: 'btn small', onclick: async () => {
          // (audit YA17: it acted on one click and left him on the start screen; now it asks, can be undone, and an open campaign opens again where he was)
          const wasOpen = isOpen(c.id);
          if (!(await UI.confirm(`Bring back ${when}?`, `${wasOpen && runningName() ? 'The session ends. ' : ''}Now is kept under Backups.`, { ok: 'Bring it back', danger: true }))) return;
          dlg.close();
          closeDrawer();
          restoreBackup(c, b.id, wasOpen, `${c.name} is back to ${when}`);
        } }, iconEl('restore'), 'Restore this version'))));
    }
  }
  async function restoreBackup(c, backup, wasOpen, said) {
    const back = S && S.screen;
    const r = await window.ts.app('backups.restore', { id: c.id, backup });
    if (!r || !r.ok) { toast((r && r.error) || 'That did not work.', { kind: 'error' }); refresh(); return; }
    if (wasOpen) {
      const o = await UI.withLoader('Opening the campaign …', () => cmd('campaign.open', { id: c.id }));
      if (o && o.ok && back && back !== 'home' && back !== 'campaign') cmd('campaign.play'); // (back on the maps when he came from there)
    }
    refresh();
    toast(said, { ms: 7000, undo: r.before ? () => restoreBackup(c, r.before, wasOpen, `${c.name} is as it was before`) : undefined });
  }

  // =====================================================================
  // The pop-ups: they slide in from the right, the orange diagonal their edge
  // =====================================================================
  let cur = null; // { kind, back }
  let refs = []; // the open pop-up's binds, run on every state
  let tvOn = false; // Screens on the table: the TV shows the open tab's screen
  let screenTab = 'title';
  const bind = (fn) => { refs.push(fn); fn(); };
  let ext = null; // (Beta 3.18) building a section of Campaign settings (gm.js): its bind, refill and refresh
  const B = (fn) => (ext ? ext.bind(fn) : bind(fn));
  const C = () => S.campaign;
  // Beta 3.18: Campaign settings is a panel like Tablescape settings (gm.js); the home opens the campaign first
  async function campaignSettings(section) {
    if (!(await ensureOpen())) return;
    closeDrawer(true);
    App.openCampaignSettings(section);
  }
  function see(s) { if (!document.getElementById('home') || document.getElementById('home').hidden) S = s; }
  function screensOff() { if (tvOn) { tvOn = false; cmd('screens.preview', { which: null }); } }
  const isDrawerOpen = () => !!cur;

  // the frame every pop-up shares; returns its body
  function frame(kind, title, wide) {
    const close = h('button', { class: 'icon-btn hm-dr-x', 'aria-label': 'Close', 'data-tip': 'Close', 'data-key': 'Esc', onclick: () => closeDrawer() }, iconEl('x'));
    const head = h('div', { class: 'hm-dr-head' },
      h('div', { class: 'hm-dr-top' }, h('span', { class: 'hm-caps' }, S && S.campaign ? S.campaign.name : ''), close),
      h('h2', { class: 'hm-dr-title' }, title));
    const body = h('div', { class: 'hm-dr-body' });
    const panel = h('div', { class: `hm-dr ${wide ? 'wide' : ''}`, role: 'dialog', 'aria-label': title, dataset: { kind } }, head, body);
    const back = h('div', { class: 'hm-dr-back', onpointerdown: (e) => { if (e.target === back) closeDrawer(); } },
      edge(), panel);
    el.drawers.replaceChildren(back);
    cur = { kind, back, head, body };
    return { head, body };
  }
  // the orange line along the panel's slanted edge
  function edge() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'hm-dr-edge');
    svg.setAttribute('aria-hidden', 'true');
    for (const cls of ['glow', 'line']) {
      const l = document.createElementNS(ns, 'line');
      l.setAttribute('x1', '90'); l.setAttribute('y1', '0'); l.setAttribute('x2', '0'); l.setAttribute('y2', '100%');
      l.setAttribute('class', cls);
      svg.append(l);
    }
    return svg;
  }
  let leaving = null;
  async function drawer(kind, opts = {}) {
    if (kind === 'check') { closeDrawer(true); App.openOptions('check'); return; } // (Beta 3.19: Tablescape settings → Table check)
    // (audit YA11) another campaign's session runs: its players are only looked at, the session runs on
    const v = view();
    if (kind === 'players' && !opts.open && !opts.focusAdd && v && !v.broken && !isOpen(v.id) && S && S.campaign && S.campaign.session) { closeDrawer(true); refs = []; playersPeek(v, opts); if (el.menu.querySelector('.hm-item[data-id="players"]')) mark('players'); return; }
    if (!(await ensureOpen())) return;
    closeDrawer(true);
    if (leaving) { leaving.remove(); leaving = null; } // (one still sliding out: gone at once)
    refs = [];
    if (kind === 'screens' || kind === 'settings') { campaignSettings(kind === 'screens' ? 'screens' : 'campaign'); return; } // (Beta 3.18: in Campaign settings)
    if (kind === 'players') playersDrawer(opts);
    if (el.menu.querySelector(`.hm-item[data-id="${kind}"]`)) mark(kind);
  }
  function closeDrawer(quick) {
    if (!cur) return;
    if (tvOn) { tvOn = false; cmd('screens.preview', { which: null }); }
    const { back } = cur;
    cur = null;
    refs = [];
    if (quick) { back.remove(); return; }
    // (Beta 3.38) it slides out the way it came; one still on its way out goes at once when the next one closes
    if (leaving) leaving.remove();
    leaving = back;
    back.classList.add('out');
    setTimeout(() => { back.remove(); if (leaving === back) leaving = null; }, 380);
  }

  // ---------- Players: who plays, who is here today ----------
  function playersDrawer(opts) {
    const { head, body } = frame('players', 'Players');
    const count = h('div', { class: 'hm-dr-sub' });
    head.append(count);
    const rows = h('div', { class: 'hm-pl' });
    bind(() => {
      const c = C(); if (!c) return;
      const away = new Set(c.away || []);
      count.textContent = c.party.length ? `${c.party.length - c.party.filter((n) => away.has(n)).length} of ${c.party.length} here today` : 'No players yet';
      const faces = Object.fromEntries((S.chars || []).map((x) => [x.name, x.face]));
      // YU7: each player's map token and whether a phone of theirs is connected
      const toks = Object.fromEntries((S.chars || []).map((x) => [x.name, x.token ? x.token.url : null]));
      const phones = (S.players && S.players.phones) || [];
      const phone = Object.fromEntries(c.party.map((n) => { const ds = phones.filter((d) => d.char === n); return [n, ds.some((d) => d.connected) ? 'on' : ds.length ? 'off' : '']; }));
      // (YA32: the rows are built once per party; Here today only flips its row, so the switch slides and keeps the focus)
      if (sig(rows, [c.party, faces, toks, phone])) rows.replaceChildren(...c.party.map((n) => h('div', { class: 'hm-pl-row', dataset: { name: n } },
        faces[n] ? h('img', { class: 'hm-pl-face', src: faces[n], alt: '' }) : h('span', { class: 'hm-pl-face hm-pc-initial' }, n.slice(0, 1).toUpperCase()),
        h('div', { class: 'grow hm-pl-text' }, h('b', { class: 'pl-name', onclick: () => Characters.openEditor({ state: () => S, name: n }) }, n), h('span', { class: 'pl-here-text' })), // (YA37: the name opens the card)
        h('span', { class: `hm-pl-tok ${phone[n] ? `ph-${phone[n]}` : ''}`, 'data-tip': phone[n] === 'on' ? 'Map token · phone connected' : phone[n] === 'off' ? 'Map token · phone not connected' : 'Map token · no phone' }, // (YU7)
          toks[n] ? h('img', { src: toks[n], alt: '' }) : iconEl('circle-dashed'), h('i', { class: 'hm-pl-dot' })),
        h('button', { class: 'hm-switch pl-here', role: 'switch', 'aria-label': `${n} is here today`, onclick: () => cmd('party.away', { name: n, away: !(C().away || []).includes(n) }) }, h('i')),
        h('button', { class: 'icon-btn', 'aria-label': `Character card of ${n}`, 'data-tip': 'Character card', onclick: () => Characters.openEditor({ state: () => S, name: n }) }, iconEl('id-badge-2')),
        h('button', { class: 'icon-btn faint-btn', 'aria-label': `Rename ${n}`, 'data-tip': 'Rename', onclick: async () => { const nv = await askText('Rename player', n); if (nv && nv.trim() !== n) { const r = await cmd('char.rename', { from: n, to: nv }); if (r && r.error) toast(r.error, { kind: 'error' }); } } }, iconEl('pencil')),
        h('button', { class: 'icon-btn faint-btn', 'aria-label': `Remove ${n}`, 'data-tip': 'Remove from the campaign', onclick: () => removePlayer(n) }, iconEl('x')))));
      for (const row of rows.children) {
        const here = !away.has(row.dataset.name);
        row.classList.toggle('away', !here);
        row.querySelector('.pl-here-text').textContent = here ? 'Here today' : 'Not here today';
        const sw = row.querySelector('.pl-here');
        sw.classList.toggle('on', here); sw.setAttribute('aria-checked', String(here));
        sw.dataset.tip = here ? 'Here today (click: not here today)' : 'Not here today (click: here)';
      }
    });
    // (YT8.6: at once, with an Undo, like the rest; the character card is kept anyway)
    function removePlayer(n) {
      const before = C().party.slice();
      cmd('party.set', { names: before.filter((x) => x !== n) }).then((r) => { if (!r || r.ok !== false) toast(`${n} left the campaign`, { undo: () => cmd('party.set', { names: before }) }); });
    }
    // several at once, with commas: "Ayla, Bo, Cy"
    const add = h('input', { type: 'text', class: 'pl-add', placeholder: 'Names, with commas', 'aria-label': 'New player', spellcheck: 'false' }); // (YA37)
    const addIt = () => {
      const typed = add.value.split(',').map((x) => x.trim()).filter(Boolean);
      const had = (x, i) => { const q = x.toLowerCase(); return typed.findIndex((y) => y.toLowerCase() === q) !== i || C().party.some((y) => y.toLowerCase() === q); }; // (audit 25 Dec 2026: "ayla" beside Ayla too, as Rename says it)
      const names = typed.filter((x, i) => !had(x, i));
      const twice = [...new Set(typed.filter(had))]; // (YA37: a double is said, not dropped silently)
      if (twice.length) toast(`${twice.join(', ')} ${twice.length > 1 ? 'are' : 'is'} already in the party`);
      if (!names.length) { add.value = ''; return; }
      add.value = '';
      cmd('party.set', { names: [...C().party, ...names] }).then((r) => { // (Glinn 25 Dec 2026: the 13th was dropped without a word; the names that did not fit stay in the field)
        if (!r || !r.over) return;
        add.value = [...r.over, add.value.trim()].filter(Boolean).join(', '); toast('12 players at most');
      });
    };
    add.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addIt(); } e.stopPropagation(); });
    // YU7: the phones' one switch (the same as Tablescape settings → This screen) at the foot
    const phonesSw = h('button', { class: 'hm-switch pl-phones', role: 'switch', 'aria-label': 'Phones', onclick: () => { const on = !(S.remote && S.remote.allowed === false); window.ts.remote('allow', { on: !on }); } }, h('i'));
    const phonesTxt = h('span', {});
    bind(() => { const on = !(S && S.remote && S.remote.allowed === false); phonesSw.classList.toggle('on', on); phonesSw.setAttribute('aria-checked', String(on)); phonesTxt.textContent = on ? 'Phones: on' : 'Phones: off'; });
    body.append(rows, h('div', { class: 'hm-pl-add' }, add, h('button', { class: 'btn', onclick: addIt }, iconEl('plus'), 'Add')),
      h('div', { class: 'hm-pl-foot' }, iconEl('device-mobile'), phonesTxt, phonesSw));
    if (opts.focusAdd) setTimeout(() => add.focus(), 60);
    if (opts.name) setTimeout(() => { // (YA37: a party face opens its own row, scrolled in and lit)
      const row = [...rows.children].find((r) => r.dataset.name === opts.name);
      if (row) { row.scrollIntoView({ block: 'nearest' }); row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 1700); }
    }, 60);
  }

  // (audit YA11) the players of a campaign that is not open, from the campaign list: to look at; Open to change opens it
  function playersPeek(v, opts) {
    const { head, body } = frame('players', 'Players');
    head.querySelector('.hm-caps').textContent = v.name;
    const party = (v.pv && v.pv.party) || [];
    head.append(h('div', { class: 'hm-dr-sub' }, party.length ? `${party.filter((p) => !p.away).length} of ${party.length} here today` : 'No players yet'));
    body.append(h('div', { class: 'hm-pl' }, ...party.map((p) => h('div', { class: `hm-pl-row ${p.away ? 'away' : ''}`, dataset: { name: p.name } },
      p.face ? h('img', { class: 'hm-pl-face', src: p.face, alt: '' }) : h('span', { class: 'hm-pl-face hm-pc-initial' }, (p.name || '?').slice(0, 1).toUpperCase()),
      h('div', { class: 'grow hm-pl-text' }, h('b', { class: 'pl-name' }, p.name), h('span', {}, p.away ? 'Not here today' : 'Here today'))))),
    h('div', { class: 'hm-pl-add' }, h('button', { class: 'btn pl-open', onclick: () => drawer('players', { ...opts, open: true }) }, iconEl('pencil'), 'Open to change')));
  }

  // ---------- Screens on the table: the title, the break, the blackout ----------
  // Beta 3.18: a section of Campaign settings (gm.js builds the panel; E: its bind, refill, refresh)
  function screensSection(E) {
    const was = ext; ext = E;
    try {
      const TABS = [{ v: 'title', label: 'Title', icon: 'typography' }, { v: 'brk', label: 'Break', icon: 'coffee' }, { v: 'blackout', label: 'Blackout', icon: 'screen-share-off' }]; // (YS28: the same icon as on the table box and hotbar)
      const tabs = h('div', { class: 'seg seg-3 cp-tabs', role: 'tablist' }, ...TABS.map((t) => h('button', { class: `seg-btn ${screenTab === t.v ? 'on' : ''}`, role: 'tab', dataset: { v: t.v }, onclick: () => {
        if (screenTab === t.v) return;
        screenTab = t.v;
        if (tvOn) cmd('screens.preview', { which: screenTab }); // the TV shows the screen of the open tab
        E.refill();
      } }, iconEl(t.icon), h('span', {}, t.label))));
      return h('div', { class: 'stack cp-screens' }, tabs, ...(screenTab === 'brk' ? breakForm() : screenTab === 'blackout' ? blackoutForm() : titleForm()));
    } finally { ext = was; }
  }
  const sbind = (fn) => { fn.screens = true; B(fn); };
  const sc = (which) => C().screens[which];
  const set = (which, patch) => cmd('screens.set', { which, patch });
  function field(label, which, key, placeholder) {
    let soon = 0; // (audit YA41: the preview follows the typing)
    const input = h('input', { type: 'text', spellcheck: 'false', 'aria-label': label, dataset: { k: key }, oninput: (e) => { clearTimeout(soon); const v = e.target.value; soon = setTimeout(() => set(which, { [key]: v }), 250); }, onchange: (e) => { clearTimeout(soon); set(which, { [key]: e.target.value }); }, onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); e.stopPropagation(); } });
    sbind(() => {
      if (!C()) return;
      if (document.activeElement !== input) input.value = sc(which)[key] || '';
      input.placeholder = typeof placeholder === 'function' ? placeholder() : placeholder;
    });
    return h('label', { class: 'ctl' }, h('span', { class: 'ctl-label' }, label), input);
  }
  function segField(label, which, key, options) {
    const wrap = h('div', { class: `seg seg-${options.length}`, role: 'radiogroup', 'aria-label': label, dataset: { k: key } },
      ...options.map((o) => h('button', { class: 'seg-btn', role: 'radio', dataset: { v: o.value }, 'data-tip': o.tip || null, onclick: () => set(which, { [key]: o.value }) }, h('span', {}, o.label))));
    sbind(() => { if (!C()) return; const v = sc(which)[key]; for (const b of wrap.children) { b.classList.toggle('on', b.dataset.v === v); b.setAttribute('aria-checked', String(b.dataset.v === v)); } });
    return h('div', { class: 'ctl' }, h('span', { class: 'ctl-label' }, label), wrap);
  }
  // a picture: the little maid (the default), none, one of this campaign's maps, or one from the PC (copied into the library)
  const picValue = (p) => (!p || p.builtin ? '' : p.none ? '__none' : p.path || '');
  function pictureField(which, extra) {
    const sel = UI.pick({ 'aria-label': 'Picture', class: 'cp-pic', onchange: (e) => {
      const v = e.target.value;
      if (v === '__pick') { e.target.value = picValue(sc(which).pic); pickPic(which); return; }
      set(which, v === '__none' ? { pic: 'none' } : v ? { pic: { path: v }, ...(extra || {}) } : { pic: null, ...(extra || {}) });
    } });
    sbind(() => {
      const c = C(); if (!c) return;
      const cur0 = sc(which).pic;
      const maps = c.chapters.flatMap((ch) => ch.maps).filter((m) => m.bgPath && !m.missing);
      if (!sig(sel, [maps.map((m) => m.bgPath), picValue(cur0)])) return;
      sel.innerHTML = '';
      sel.append(h('option', { value: '' }, 'The little maid (default)'), h('option', { value: '__none' }, 'No picture'));
      if (cur0 && cur0.path && !maps.some((m) => m.bgPath === cur0.path)) sel.append(h('option', { value: cur0.path }, `${cur0.name}${cur0.missing ? ' (file missing)' : ''}`));
      if (maps.length) sel.append(h('optgroup', { label: 'This campaign\'s maps' }, ...maps.map((m) => h('option', { value: m.bgPath }, m.name))));
      sel.append(h('option', { value: '__pick' }, 'A picture from the PC …'));
      sel.value = picValue(cur0);
    });
    return h('label', { class: 'ctl' }, h('span', { class: 'ctl-label' }, 'Picture'), sel);
  }
  async function pickPic(which) {
    const r = await cmd('screens.pick', { which });
    if (r && !r.ok && r.error) toast(r.error, { kind: 'error' });
  }
  // a small picture of the TV with the screen on it (one side; the TV shows it for both long sides)
  function preview(which) {
    const box = h('div', { class: `cp-tv cp-tv-${which}` });
    const onMark = h('span', { class: 'cp-tv-on', hidden: true }, iconEl('device-tv'), 'On the TV');
    sbind(() => {
      const c = C(); if (!c) return;
      const x = sc(which);
      if (!sig(box, [which, x, c.name])) return;
      box.innerHTML = '';
      const pic = (p) => (!p || p.none || p.missing ? null : p.builtin ? h('img', { class: 'cp-tv-pic fit', src: p.small, alt: '' }) : Thumbs.img(p.path, p.kind, null, 'cp-tv-pic cover-img'));
      if (which === 'title') {
        box.append(pic(x.pic) || h('span'), h('div', { class: 'cp-tv-veil' }),
          h('div', { class: 'cp-tv-title' }, h('b', {}, x.title.trim() || c.name), h('i', {}), x.sub.trim() ? h('span', {}, x.sub.trim()) : null));
      } else if (which === 'brk') {
        box.dataset.bg = x.bg;
        box.append(x.bg === 'picture' ? pic(x.pic) || h('span') : x.bg === 'map' ? h('div', { class: 'cp-tv-map' }) : h('span'), h('div', { class: 'cp-tv-veil' }),
          h('div', { class: 'cp-tv-dial' }, h('b', {}, '9:41'), h('span', {}, x.label.trim() || 'Break')), x.text.trim() ? h('div', { class: 'cp-tv-note' }, x.text.trim()) : '');
      } else {
        box.dataset.style = x.style;
        box.append(x.style === 'picture' ? pic(x.pic) || h('span') : h('span'),
          h('div', { class: 'cp-tv-black' }, x.style === 'title' ? h('b', {}, c.name) : null, x.text.trim() ? h('span', {}, x.text.trim()) : null));
      }
      box.append(onMark);
    });
    sbind(() => { onMark.hidden = !tvOn; }); // (YO25.2: the preview says when it is on the TV)
    return box;
  }
  function onTv() {
    const E = ext;
    const b = h('button', { class: 'btn wide cp-ontv' });
    sbind(() => { b.classList.toggle('primary', !tvOn); b.replaceChildren(iconEl(tvOn ? 'eye-off' : 'eye'), tvOn ? 'Take it off the table' : 'Show it on the table'); });
    b.addEventListener('click', () => {
      tvOn = !tvOn;
      cmd('screens.preview', { which: tvOn ? screenTab : null });
      if (E) E.refresh(); else for (const f of refs) f();
    });
    return b;
  }
  function titleForm() {
    return [preview('title'),
      field('Title', 'title', 'title', () => C().name),
      field('Line under it', 'title', 'sub', 'Nothing (or: Chapter 2, The Sunken Keep)'),
      pictureField('title'),
      onTv()];
  }
  function breakForm() {
    const picRow = pictureField('brk', { bg: 'picture' });
    sbind(() => { if (C()) picRow.hidden = sc('brk').bg !== 'picture'; });
    return [preview('brk'),
      field('On the dial', 'brk', 'label', 'Break'),
      field('A line of text', 'brk', 'text', 'Snacks are in the kitchen'),
      segField('Behind it', 'brk', 'bg', [{ value: 'map', label: 'Blurred map' }, { value: 'picture', label: 'Picture' }, { value: 'dark', label: 'Dark' }]),
      picRow,
      onTv()];
  }
  function blackoutForm() {
    const picRow = pictureField('blackout', { style: 'picture' });
    sbind(() => { if (C()) picRow.hidden = sc('blackout').style !== 'picture'; });
    return [preview('blackout'),
      segField('Looks like', 'blackout', 'style', [{ value: 'black', label: 'Black' }, { value: 'title', label: 'Campaign name', tip: 'The campaign\'s name, faintly' }, { value: 'picture', label: 'Dark picture' }]),
      field('A line of text', 'blackout', 'text', 'Nothing (or: We\'ll be right back)'),
      picRow,
      onTv()];
  }

  // ---------- Campaign settings → Campaign: rename, cover, folder, backups, export, delete (Beta 3.18: in the panel) ----------
  let coverOpen = false; // the cover picker instead of the rows
  function campaignSection(E) {
    const was = ext; ext = E;
    try { return coverOpen ? coverPicker(E) : campaignRows(); } finally { ext = was; }
  }
  function campaignRows() {
    const E = ext;
    const sub = h('div', { class: 'hm-dr-sub hm-set-sub' });
    const rowsEl = h('div', { class: 'hm-set' });
    // (UI audit VJ10: tip: what a second line used to explain; a second line is for a value, like the campaign's name)
    const row = (id, icon, title, subText, run, danger, tip) => h('button', { class: `hm-set-row ${danger ? 'danger' : ''}`, dataset: { id }, 'data-tip': tip || null, onclick: run },
      iconEl(icon), h('span', { class: 'grow hm-set-text' }, h('b', {}, title), subText ? h('span', {}, subText) : null), iconEl('chevron-right'));
    B(() => {
      const c = C(); if (!c) return;
      const maps = c.chapters.reduce((n, ch) => n + ch.maps.length, 0);
      sub.textContent = `${plural(c.chapters.length, 'chapter', 'chapters')} · ${plural(maps, 'map', 'maps')}`;
      const coverName = c.coverPick && c.coverPick.name ? c.coverPick.name : 'The first map';
      const it = items().find((x) => x.id === c.id) || { id: c.id, name: c.name, chapters: c.chapters.length, maps, lastSession: c.lastSession, folder: c.folder };
      const missing = window.Play && Play.ui ? Play.ui.missingCount || 0 : 0; // (YT11.1: a way to the missing files from here too)
      if (!sig(rowsEl, [c.name, coverName, c.folder, maps, missing])) return;
      rowsEl.replaceChildren(
        row('rename', 'pencil', 'Rename', c.name, () => rename({ id: c.id, name: c.name })),
        row('cover', 'photo', 'Cover picture', coverName, () => { coverOpen = true; E.refill(); }),
        row('folder', 'folder', 'Show in folder', null, () => window.ts.library('open', c.folder)),
        row('backups', 'history', 'Backups', null, () => earlier({ id: c.id, name: c.name }), false, 'A copy each time it opens; kept for three months'),
        row('export', 'file-export', 'Export', null, () => TransferUI.exportDialog({ id: c.id, name: c.name }), false, 'One file to share or keep'),
        ...(missing ? [row('missing', 'file-search', 'Missing files', plural(missing, 'file', 'files'), () => Play.openMissing())] : []),
        h('div', { class: 'hm-set-gap' }),
        row('delete', 'trash', 'Delete campaign…', null, () => askDelete(it), true, 'Kept under Recently deleted')); // (YT8.3)
    });
    return h('div', { class: 'stack hm-set-wrap' }, sub, rowsEl);
  }
  // the cover: any map of the campaign, a picture from the Library (1 Jan 2027, Glinn), or the first map (the default)
  function coverPicker(E) {
    const grid = h('div', { class: 'hm-cover-grid' });
    const back = h('button', { class: 'btn ghost small hm-back', onclick: () => { coverOpen = false; E.refill(); } }, iconEl('arrow-left'), 'Campaign');
    B(() => {
      const c = C(); if (!c) return;
      const chosen = c.coverPick && c.coverPick.path;
      const maps = c.chapters.flatMap((ch) => ch.maps).filter((m) => m.bgPath && !m.missing && m.bgKind !== 'audio');
      if (!sig(grid, [maps.map((m) => m.bgPath), chosen])) return;
      const own = chosen && !maps.some((m) => m.bgPath === chosen); // (a picture that is no map here: shown on the Library's tile)
      const fromLib = async () => { const f = await Characters.pickImage('Cover picture', ['maps', 'handouts', 'portraits', 'party', 'assets', 'tiles', 'tokens'], { video: true, cls: 'hm-cover-dlg' }); return f ? cmd('campaign.cover', { path: f }) : false; };
      const tile = (on, label, pic, run) => h('button', { class: `hm-cover ${on ? 'on' : ''}`, onclick: async () => { if (await run() === false) return; coverOpen = false; E.refill(); } }, pic, h('span', { class: 'ellipsis' }, label)); // (audit YA41: a pick goes back to the rows, the cover named there)
      grid.replaceChildren(
        tile(!chosen, 'The first map', h('div', { class: 'hm-cover-pic hm-nopic' }, iconEl('map-2')), () => cmd('campaign.cover', { path: null })),
        tile(own, own ? c.coverPick.name || 'From the Library' : 'From the Library', own ? h('div', { class: 'hm-cover-pic' }, Thumbs.img(chosen, c.coverPick.kind || 'image', null, 'cover-img')) : h('div', { class: 'hm-cover-pic hm-nopic' }, iconEl('photo')), fromLib),
        ...maps.map((m) => tile(chosen === m.bgPath, m.name, h('div', { class: 'hm-cover-pic' }, Thumbs.img(m.bgPath, m.bgKind, null, 'cover-img')), () => cmd('campaign.cover', { path: m.bgPath, name: m.name }))));
    });
    return h('div', { class: 'stack' }, back, h('div', { class: 'hm-caps hm-cover-h' }, 'Cover picture'), grid);
  }

  // ---------- the table check: is everything ready before the players sit down ----------
  // Beta 3.19: Tablescape settings → Table check (gm.js builds the panel; E: its bind, refill, refresh)
  function checkSection(E) {
    const was = ext; ext = E;
    try { return checkBody(E); } finally { ext = was; }
  }
  function checkBody(E) {
    const listEl = h('div', { class: 'chk-list' });
    const again = async () => { await Promise.all([loadDevices(), loadMissing()]); E.refresh(); };
    again();
    B(() => {
      const rows = checks(E);
      if (!sig(listEl, rows.map((r) => [r.id, r.state, r.text, r.sub]))) return;
      listEl.replaceChildren(...rows.map((r) => h('div', { class: `chk-row ${r.state}`, dataset: { id: r.id } },
        iconEl(r.state === 'ok' ? 'circle-check' : r.state === 'warn' ? 'alert-triangle' : 'circle-dashed'),
        h('div', { class: 'grow chk-text' }, h('b', {}, r.text), r.sub ? h('span', {}, r.sub) : null),
        r.action ? h('button', { class: 'btn small', onclick: r.action.fn }, r.action.icon ? iconEl(r.action.icon) : null, r.action.label) : null)));
    });
    return h('div', { class: 'stack' }, listEl, h('div', { class: 'ctl-row' }, h('button', { class: 'btn small ghost', onclick: again, 'data-tip': 'Look for the speakers again' }, iconEl('refresh'), 'Check again')));
  }
  // (YQ1, YQ5) a row's button that leads onto the maps: the settings close, the maps open, then the panel
  async function onMaps(run) {
    App.closeOptions();
    if (!(S && S.campaign)) return;
    if (S.screen !== 'play') {
      await cmd('campaign.play');
      for (let i = 0; i < 60 && !(S && S.screen === 'play' && document.body.dataset.screen === 'play'); i++) await new Promise((r) => setTimeout(r, 50));
    }
    if (typeof Play !== 'undefined') run(Play);
  }
  function checks(E) {
    const s = S; const c = s.campaign && (s.screen !== 'home' || isOpen(selId)) ? s.campaign : null; const st = s.settings || {}; const v = s.view;
    const rows = [];
    const d = v.displays.find((x) => x.id === v.playerDisplayId);
    const tvName = d ? d.name.replace(/ – this screen$/, '') : 'the TV';
    rows.push(s.table.open
      ? { id: 'tv', state: v.windowed ? 'off' : 'ok', text: v.windowed ? 'The table is a window on this screen' : `The table is open on ${tvName}`, sub: v.windowed ? 'One screen found. TV plugged in? Windows+P → Extend' : null, action: v.windowed ? { label: 'TV', icon: 'device-tv', fn: () => App.openOptions('tv') } : null }
      : { id: 'tv', state: 'off', text: 'The table window is closed', action: { label: 'Open it', icon: 'device-tv', fn: () => cmd('table.open') } }); // (YA20: Play opens it)
    rows.push(v.calibrated
      ? { id: 'size', state: 'ok', text: 'One inch is one inch', sub: `Calibrated: ${Math.round(v.ppi * 10) / 10} pixels an inch` }
      : { id: 'size', state: 'off', text: 'Not calibrated', sub: 'The size comes from the screen diagonal', action: { label: 'Calibrate', icon: 'credit-card', fn: () => { App.openOptions('tv', 'calibrate'); window.ts.cmd('table.calibrate', { on: true }); } } }); // (YQ26.1: the frame goes onto the TV at once)
    const known = (id) => !id || !devices || devices.some((x) => x.id === id);
    const music = st.soundOut ? st.soundOutLabel || 'The chosen speaker' : 'The system\'s speaker';
    rows.push({ id: 'music', state: known(st.soundOut) ? 'ok' : 'warn', text: `Ambience and music: ${music}`, sub: known(st.soundOut) ? null : 'Not connected right now', action: { label: 'Test', icon: 'volume', fn: () => App.testSpeaker('music') } });
    const fxSame = st.fxOut == null;
    const fx = fxSame ? 'the same speaker' : st.fxOut ? st.fxOutLabel || 'The chosen speaker' : 'The system\'s speaker';
    rows.push({ id: 'fx', state: fxSame || known(st.fxOut) ? 'ok' : 'warn', text: `Effects: ${fx}`, sub: fxSame || known(st.fxOut) ? null : 'Not connected right now', action: { label: 'Test', icon: 'volume', fn: () => App.testSpeaker('fx') } });
    const sp = s.spotify || {};
    rows.push(sp.linked
      ? { id: 'spotify', state: 'ok', text: `Spotify: linked${sp.user ? ` as ${sp.user}` : ''}`, sub: sp.deviceName ? `Plays on ${sp.deviceName}` : 'Plays on the Spotify app that is open' }
      : { id: 'spotify', state: 'off', text: 'Spotify: not linked', sub: c ? null : 'Optional: Toolbox → Spotify', action: c ? { label: 'Link', icon: 'brand-spotify', fn: () => onMaps((P) => P.TB.openPanel('spotify')) } : null }); // (YQ5)
    // (YQ1) the players' phones: switched off warns with a switch; on, how many joined, and the Player phones panel
    const rm = s.remote;
    if (rm) {
      const toPhones = c ? { label: 'Player phones', icon: 'device-mobile', fn: () => onMaps((P) => P.TB.openPanel('players')) } : null;
      const ph = ((s.players && s.players.phones) || []).filter((p) => p.connected);
      const held = new Set(ph.map((p) => p.char).filter((n) => n && c && c.party.includes(n))).size;
      const joined = (rm.devices || []).filter((d) => d.connected && d.role === 'player').length;
      rows.push(rm.allowed === false
        ? { id: 'phones', state: 'warn', text: 'Phones are switched off', action: { label: 'Switch on', icon: 'power', fn: () => window.ts.remote('allow', { on: true }).then(() => E && E.refresh()) } }
        : { id: 'phones', state: 'ok', text: c && c.party.length ? `Phones: on · ${held} of ${plural(c.party.length, 'character', 'characters')} on a phone` : `Phones: on · ${joined} joined`, action: toPhones });
    }
    if (c) {
      let missing = 0;
      for (const ch of c.chapters) { missing += ch.maps.filter((m) => m.missing).length; if (ch.ambience && ch.ambience.missing) missing++; if (ch.fight && ch.fight.missing) missing++; }
      if (missingN != null && missingFor === c.id) missing = missingN; // (YA21: the full count, once it is in)
      rows.push(missing
        ? { id: 'files', state: 'warn', text: `${plural(missing, 'file is', 'files are')} missing`, action: { label: 'Find them', icon: 'file-search', fn: () => onMaps((P) => P.openMissing()) } } // (YQ5)
        : { id: 'files', state: 'ok', text: 'All files are there' });
      const gone = Object.entries(st.sfxMap || {}).filter(([, x]) => x && x.missing).map(([k]) => k); // (YQ26.2: chosen spell sounds count too)
      const one = typeof FXDATA === 'object' ? FXDATA.current().areas.one : 'spell';
      if (gone.length) rows.push({ id: 'sfx', state: 'warn', text: `${plural(gone.length, `chosen ${one} sound is`, `chosen ${one} sounds are`)} missing`, action: { label: 'Sound', icon: 'volume', fn: () => App.openOptions('sound', `sfx:${gone[0]}`) } });
      const here = c.party.filter((n) => !(c.away || []).includes(n)).length;
      rows.push(c.party.length
        ? { id: 'players', state: 'ok', text: `${here} of ${plural(c.party.length, 'player', 'players')} here today`, action: s.screen === 'play' ? null : { label: 'Players', icon: 'users', fn: () => { App.closeOptions(); drawer('players'); } } } // (YQ5)
        : { id: 'players', state: 'off', text: 'No players yet', sub: '', action: s.screen === 'play' ? null : { label: 'Players', icon: 'users', fn: () => { App.closeOptions(); drawer('players', { focusAdd: true }); } } });
    }
    return rows;
  }

  // =====================================================================
  // Keys, like a game's menu: up and down through PLAY … Options, left and right through the campaigns, Esc closes
  // =====================================================================
  function onKey(e) {
    if (!root || root.hidden || !S || (S.screen !== 'home' && S.screen !== 'campaign')) return;
    if (e.key === 'Escape' && cur && e.target && e.target.tagName === 'INPUT' && e.target.value && cur.back.contains(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); e.target.blur(); return; } // (YA37: the first Esc leaves a filled field, the names stay)
    if (e.key === 'Escape' && cur && !document.querySelector('.modal-back') && !(window.App && App.optionsOpen && App.optionsOpen()) && !(window.Guide && Guide.isOpen())) { e.preventDefault(); e.stopImmediatePropagation(); closeDrawer(); return; }
    const t = e.target;
    if (cur || e.ctrlKey || e.altKey || e.metaKey || (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || (t.classList && t.classList.contains('pick-btn')) || t.isContentEditable))) return;
    if (document.querySelector('.modal-back') || (window.App && App.optionsOpen && App.optionsOpen()) || (window.Guide && Guide.isOpen()) || UI.menuOpen()) return;
    if (e.key === 'Escape' && S.screen === 'campaign') { const v = view(); if (v && !v.broken && isOpen(v.id)) { e.preventDefault(); cmd('campaign.play'); } return; } // (YA35: Esc on the campaign page goes back to the maps)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const nav = [...el.menu.querySelectorAll('.hm-item')].filter((b) => !b.hidden && b.offsetParent);
      if (!nav.length) return;
      e.preventDefault();
      const i = nav.findIndex((b) => b.dataset.id === navSel);
      const n = i < 0 ? 0 : (i + (e.key === 'ArrowDown' ? 1 : -1) + nav.length) % nav.length;
      mark(nav[n].dataset.id);
      nav[n].focus({ preventScroll: true });
    } else if ((e.key === 'Enter' || e.key === ' ') && !(t && t.tagName === 'BUTTON' && !t.classList.contains('hm-item'))) {
      const b = t && t.classList && t.classList.contains('hm-item') ? t : el.menu.querySelector(`.hm-item[data-id="${navSel}"]`); // (audit YA14: the focused line runs itself)
      if (!b) return;
      e.preventDefault();
      b.click();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const all = items();
      const right = e.key === 'ArrowRight';
      const extra = [...el.slots.querySelectorAll('.hm-slot.new')]; // (YA35: the arrows reach New and Import too)
      const f = extra.indexOf(document.activeElement);
      if (f >= 0) {
        e.preventDefault();
        if (right) { if (extra[f + 1]) extra[f + 1].focus(); } else if (f > 0) extra[f - 1].focus(); else if (all.length) { document.activeElement.blur(); pick(all[all.length - 1].id); }
        return;
      }
      if (!all.length) { if (right && extra[0]) { e.preventDefault(); extra[0].focus(); } return; }
      e.preventDefault();
      const v = view();
      const i = Math.max(0, all.findIndex((c) => v && c.id === v.id));
      const n = Math.min(all.length - 1, Math.max(0, i + (right ? 1 : -1)));
      if (n !== i) pick(all[n].id);
      else if (right && extra[0]) extra[0].focus();
    }
  }

  // =====================================================================
  // Motion (7 Dec 2026, Glinn approved the mock-up notes/mockups/menu-anim: "all elements, all on", no switches).
  //   The menu wears the picked campaign's game. Cyberpunk RED: Bahnschrift in capitals, a scan line, the name as a
  //   neon sign with one bad tube, rain, a glitch on the card under the mouse, "connecting" typed after the label, neon
  //   spill, a block cursor. D&D (Pathfinder shares it): torchlight, embers, a light shaft with dust, the name drawn in
  //   ink, a candle on the picked card, a glint on the marker, cloud shadows. Most of it is CSS (styles.css, "the menu
  //   follows the game"); here: which game (#home[data-look]), the one canvas (embers and dust), the two arrivals (ink,
  //   connecting) and the glitch.
  //   Nothing runs unseen: on the maps and in the Draw editor the home is hidden (CSS stops by itself, the canvas loop
  //   ends); a minimised window, reduced motion (Windows) and Animated assets on your screen: Still set #home.hm-still.
  // =====================================================================
  const reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  let shown = false; // the home is on screen (Home.active)
  let minimised = false; // (the GM window never reports itself hidden: backgroundThrottling is off for the TV's sake)
  let look = null; // 'cpred' or 'dnd'
  let introId; // the campaign (id and name) whose arrival (ink or connecting) has played
  let hsNow = 1; // the stage's scale (fit)
  const still = () => !shown || minimised || document.hidden || reduce.matches || !!(S && S.settings && S.settings.gmAnim === 'still' && (S.settings.followAssets === false || S.settings.dmDetail === 0)); // (22 Dec 2026: Balanced holds the map's preview still, not the home screen; set by hand, or at 0 %, it rests)
  let wasStill = null;
  function motion() {
    if (!root) return;
    const off = still();
    if (off === wasStill) return;
    wasStill = off;
    root.classList.toggle('hm-still', off);
    if (off) introStop();
    canvasOn(look === 'dnd' && !off);
  }
  function motionHooks() {
    if (reduce.addEventListener) reduce.addEventListener('change', motion);
    document.addEventListener('visibilitychange', motion);
    // minimised: Windows parks the window at -32000 (looked at once a second, only while the window is not in front)
    let poll = 0;
    const check = () => { const m = window.screenX <= -30000 && window.screenY <= -30000; if (m !== minimised) { minimised = m; motion(); } };
    window.addEventListener('blur', () => { clearInterval(poll); if (shown) poll = setInterval(check, 1000); check(); });
    window.addEventListener('focus', () => { clearInterval(poll); poll = 0; check(); });
    // a glitch on the card the mouse comes onto (Cyberpunk RED)
    root.addEventListener('pointerover', (e) => {
      if (look !== 'cpred' || still()) return;
      const c = e.target.closest && e.target.closest('.hm-slot:not(.new), .hm-cont, .hm-recent');
      if (!c || (e.relatedTarget && c.contains(e.relatedTarget))) return;
      c.classList.remove('hm-gl'); void c.offsetWidth; c.classList.add('hm-gl');
      clearTimeout(c.glT); c.glT = setTimeout(() => c.classList.remove('hm-gl'), 360);
    });
  }
  // the game changed: the letters, the layers; the stage takes a short breath while the colours fade (styles.css)
  function setLook(l) {
    if (look === l) return;
    const was = look;
    look = l;
    root.dataset.look = l;
    if (was && !still() && !rushed()) { el.stage.classList.remove('hm-swap'); void el.stage.offsetWidth; el.stage.classList.add('hm-swap'); }
    if (l === 'cpred') rainTiles();
    introStop();
    introId = undefined;
    wasStill = null; // (the canvas follows the game)
    fitName();
  }

  // the arrivals, when a campaign is picked or the home comes back: the name drawn in ink (D&D), "connecting" (Cyberpunk RED)
  let introT = [];
  const later = (fn, ms) => introT.push(setTimeout(fn, ms));
  function introStop() {
    for (const x of introT) clearTimeout(x);
    introT = [];
    if (!root) return;
    for (const s of root.querySelectorAll('.hm-ink')) s.remove();
    el.name.classList.remove('hm-inking');
    el.link.classList.add('gone'); el.link.replaceChildren();
  }
  function intro() {
    introStop();
    if (still() || rushed()) return;
    const v = view(); if (!v) return;
    if (look === 'dnd') { el.name.classList.add('hm-inking'); later(ink, 120); } // (after fitName has sized the name)
    else later(() => typeLink(v.name), 250);
  }
  const NS = 'http://www.w3.org/2000/svg';
  function ink() {
    const n = el.name; const left = n.parentNode;
    if (look !== 'dnd' || !n.clientWidth) { n.classList.remove('hm-inking'); return; }
    const s = left.getBoundingClientRect().width / left.offsetWidth || 1; // the stage's scale
    const pr = document.createElement('span'); pr.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
    n.append(pr); const base = pr.getBoundingClientRect().top; pr.remove();
    const lr = left.getBoundingClientRect(); const nr = n.getBoundingClientRect();
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'hm-ink'); svg.setAttribute('width', n.clientWidth); svg.setAttribute('height', n.offsetHeight + 40);
    svg.style.left = `${(nr.left - lr.left) / s}px`; svg.style.top = `${(base - lr.top) / s - n.offsetHeight}px`;
    if (n.scrollWidth > n.clientWidth + 1) svg.style.overflow = 'hidden'; // (a name too long even at the smallest size)
    for (const cls of ['line', 'fill']) {
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('x', 0); t.setAttribute('y', n.offsetHeight); t.setAttribute('class', cls); t.style.fontSize = getComputedStyle(n).fontSize;
      t.textContent = n.textContent; svg.append(t);
    }
    left.append(svg);
    later(() => n.classList.remove('hm-inking'), 2300);
    later(() => svg.remove(), 2400);
  }
  function typeLink(name) {
    const text = `connecting · ${name.toLowerCase()} ··· ok`;
    const tx = document.createTextNode('');
    el.link.replaceChildren(tx, h('i', { class: 'car' }));
    el.link.classList.remove('gone');
    let k = 0;
    const step = () => {
      k++; tx.textContent = text.slice(0, k);
      if (k < text.length) later(step, text[k - 1] === '·' ? 140 : 34 + Math.random() * 30);
      else later(() => { el.link.classList.add('gone'); later(() => el.link.replaceChildren(), 650); }, 1400);
    };
    step();
  }

  // the rain: two tiles drawn once, at twice the size (a big window scales them up)
  let rained = false;
  function rainTiles() {
    if (rained) return;
    rained = true;
    for (const [cls, w, ht, n, len, a] of [['far', 220, 300, 16, 34, 0.55], ['near', 330, 450, 9, 70, 0.7]]) {
      const c = document.createElement('canvas'); c.width = w * 2; c.height = ht * 2;
      const g = c.getContext('2d'); g.scale(2, 2);
      for (let i = 0; i < n; i++) {
        const x = Math.random() * w; const y = Math.random() * ht; const l = len * rnd(0.6, 1.3);
        const gr = g.createLinearGradient(x, y, x, y + l); gr.addColorStop(0, 'rgba(200, 235, 255, 0)'); gr.addColorStop(1, `rgba(200, 235, 255, ${a * rnd(0.5, 1)})`);
        g.strokeStyle = gr; g.lineWidth = rnd(0.7, 1.2); g.beginPath();
        for (const dy of [0, -ht, ht]) { g.moveTo(x, y + dy); g.lineTo(x, y + dy + l); } // (a streak over the edge comes in again on the other side)
        g.stroke();
      }
      el.fx.querySelector(`.hm-rain.${cls}`).style.backgroundImage = `url(${c.toDataURL()})`;
    }
  }

  // the one canvas (D&D): embers rising, dust drifting in the light shaft. Drawn at 60 % and stretched (soft glows do
  // not need more), about 30 frames a second; each step moves by the time since the last one. Off: no frame is asked for.
  const RES = 0.6;
  let wantCanvas = false; let raf = 0; let lastT = 0; let runT = 0; let frames = 0; let cost = 0; // (frames drawn, ms spent drawing them)
  let embers = []; let motes = []; let EMBER = null; let MOTE = null;
  const rnd = (a, b) => a + Math.random() * (b - a);
  function sprite(r, stops) {
    const c = document.createElement('canvas'); c.width = c.height = r * 2;
    const g = c.getContext('2d'); const gr = g.createRadialGradient(r, r, 0, r, r, r);
    for (const [o, col] of stops) gr.addColorStop(o, col);
    g.fillStyle = gr; g.fillRect(0, 0, r * 2, r * 2);
    return c;
  }
  function sizeCanvas() {
    const w = Math.max(1, Math.round(window.innerWidth * RES)); const ht = Math.max(1, Math.round(window.innerHeight * RES));
    if (el.cv.width !== w || el.cv.height !== ht) { el.cv.width = w; el.cv.height = ht; }
  }
  function canvasOn(on) {
    if (on === wantCanvas) return;
    wantCanvas = on;
    if (on) {
      if (!EMBER) {
        EMBER = sprite(16, [[0, 'rgba(255, 236, 190, 1)'], [0.18, 'rgba(255, 170, 70, 0.95)'], [0.45, 'rgba(255, 110, 30, 0.28)'], [1, 'rgba(255, 90, 20, 0)']]);
        MOTE = sprite(8, [[0, 'rgba(255, 246, 225, 0.9)'], [0.4, 'rgba(255, 236, 200, 0.35)'], [1, 'rgba(255, 230, 190, 0)']]);
      }
      sizeCanvas(); lastT = 0; runT = 0; embers = [];
      if (!raf) raf = requestAnimationFrame(drawFrame);
    } else {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      const g = el.cv.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, el.cv.width, el.cv.height);
    }
  }
  function newEmber(W, H, anywhere) {
    const k = hsNow;
    const x = Math.random() < 0.65 ? rnd(0.45, 1.02) * W : rnd(-0.02, 0.45) * W; // more on the right, where the picture shows
    return { x, y: anywhere ? rnd(0.35, 1) * H : H + rnd(0, 40) * k, vy: rnd(18, 42) * k, sw: rnd(6, 18) * k, ph: rnd(0, 6.28), fr: rnd(0.5, 1.3), size: rnd(3, 6) * k, life: 0, max: rnd(7, 13), tw: rnd(2, 5) };
  }
  function drawFrame(t) {
    raf = wantCanvas ? requestAnimationFrame(drawFrame) : 0;
    if (!raf || (lastT && t - lastT < 32)) return;
    const dt = lastT ? Math.min(0.1, (t - lastT) / 1000) : 0;
    lastT = t; runT += dt; frames++;
    const t0 = performance.now();
    const g = el.cv.getContext('2d');
    const W = el.cv.width / RES; const H = el.cv.height / RES; const k = hsNow;
    g.setTransform(RES, 0, 0, RES, 0, 0); g.clearRect(0, 0, W, H);
    g.globalCompositeOperation = 'lighter';
    while (embers.length < 18) embers.push(newEmber(W, H, runT < 2));
    for (const e of embers) {
      e.life += dt; e.y -= e.vy * dt; e.ph += e.fr * dt;
      const x = e.x + Math.sin(e.ph) * e.sw;
      const fade = Math.min(1, e.life / 1.2) * Math.max(0, 1 - e.life / e.max) * (0.65 + 0.35 * Math.sin(e.life * e.tw));
      const s = e.size * (0.6 + 0.4 * (1 - e.life / e.max));
      g.globalAlpha = Math.max(0, fade); g.drawImage(EMBER, x - s * 2, e.y - s * 2, s * 4, s * 4);
    }
    embers = embers.filter((e) => e.life < e.max && e.y > -20);
    while (motes.length < 46) motes.push({ u: Math.random(), v: Math.random(), du: rnd(-0.006, 0.006), dv: rnd(0.002, 0.012), ph: rnd(0, 6.28), size: rnd(1.2, 3) });
    for (const m of motes) {
      m.ph = (m.ph + dt * 0.7) % (20 * Math.PI); m.u += (m.du + Math.sin(m.ph) * 0.004) * dt; m.v += m.dv * dt * 0.6;
      if (m.v > 1.05) { m.v = -0.05; m.u = Math.random(); }
      if (m.u < 0) m.u += 1; if (m.u > 1) m.u -= 1;
      // (the phase comes round at 20 pi, where both of its waves do) the shaft (.hm-shaft): 22 % wide, hung at 63 % of the top, turned 22 degrees
      const y = m.v * H; const across = (m.u - 0.5) * 0.22 * W;
      const x = 0.63 * W + across * 0.927 - (y + 0.08 * H) * 0.404; const yy = y + across * 0.375;
      const edge = 1 - Math.abs(m.u - 0.5) * 2; // dimmer near the shaft's sides
      g.globalAlpha = Math.max(0, Math.min(1, edge * 1.8)) * (0.4 + 0.35 * Math.sin(m.ph * 1.7)) * Math.max(0, 1 - m.v * 0.9);
      const s = m.size * k;
      g.drawImage(MOTE, x - s * 2, yy - s * 2, s * 4, s * 4);
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    cost += performance.now() - t0;
  }
  // for the self-test: which game, whether it moves, the canvas loop
  const motionInfo = () => ({ look, still: still(), shown, minimised, canvas: !!raf, want: wantCanvas, frames, cost: Math.round(cost),
    layers: [...el.fx.querySelectorAll('.hm-fxl')].filter((x) => getComputedStyle(x).visibility === 'visible' && Number(getComputedStyle(x).opacity) > 0.5).map((x) => x.dataset.l) });

  // a video cover rests while the maps are open (the home is hidden then); the motion stops with it
  function active(on) {
    shown = !!on;
    motion();
    if (!el.bg) return;
    for (const v of el.bg.querySelectorAll('video')) { if (on) v.play().catch(() => {}); else v.pause(); }
  }

  return { picked: () => { const v = view(); return v && !v.broken ? v.id : null; }, motionInfo, mount, update, show, page, earlier, openCampaign, refresh, isDrawerOpen, closeDrawer, drawer, active, see, screensOff, screensSection, campaignSection, campaignSettings, checkSection, coverBack: () => { coverOpen = false; } };
})();
