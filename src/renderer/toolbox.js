// GM side of Talk mode and the Toolbox.
//   Talk      NPC portraits from the library rise out of an ink band on the TV; click to bring one in or out
//   Toolbox   On the map: point, laser, spotlight, ruler, chalk, pen, text, eraser (switch the mouse to it).
//             Panels: Initiative, Countdown, Soundboard, Break, Notes. Each opens as a floating panel
//             (float-panels.js): drag it anywhere, keep several open.
// gm-play.js owns the popover; these functions build what goes in it.
'use strict';

const Toolbox = (() => {
  const { h, iconEl, toast, Thumbs, clamp, round, openMenu, askText } = UI;
  const ts = window.ts;

  function create(ctx) {
    const { ui, cmd } = ctx;
    const S = () => ctx.state();
    const c = () => ctx.ctl;
    const RL = () => FXDATA.rulesOf(S().settings && S().settings.rules); // (5 Dec 2026: the ruleset's die, its bonus' name and the AC word: d10, REF and SP under Cyberpunk RED; the review: its words everywhere)
    const unitW = () => (RL().grid.unit === 'm' ? 'metres' : 'feet');
    ui.tb = ui.tb || null; // which toolbox panel is open
    let lib = []; // library items (portraits, sounds)
    let libAt = 0;
    async function loadLib(force) {
      if (!force && Date.now() - libAt < 4000) return;
      libAt = Date.now();
      try { lib = await ts.library('list'); } catch { lib = []; }
      ctx.refreshPop();
    }
    // F5: a sound put into (or taken out of) Audio/SFX shows in the Soundboard by itself (main.js watchSfx)
    if (ts.onEvent) ts.onEvent((e) => { if (e && e.kind === 'library' && libAt) loadLib(true); }); // (audit 25 Dec 2026: once a panel here has asked for it, as the other panels)

    // =====================================================================
    // Talk
    // =====================================================================
    const alphaOf = new Map(); // path -> true when the picture has a transparent background
    function hasAlpha(it) {
      if (alphaOf.has(it.path)) return Promise.resolve(alphaOf.get(it.path));
      return new Promise((resolve) => {
        const img = new Image();
        const done = (v) => { alphaOf.set(it.path, v); resolve(v); };
        img.onload = () => {
          try {
            const cv = document.createElement('canvas');
            cv.width = 32; cv.height = 32;
            const g = cv.getContext('2d', { willReadFrequently: true });
            g.drawImage(img, 0, 0, 32, 32);
            const d = g.getImageData(0, 0, 32, 32).data;
            // look at the border: a cut-out has transparent pixels there
            let clear = 0; let n = 0;
            for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
              if (x > 2 && x < 29 && y > 2) continue;
              n++;
              if (d[(y * 32 + x) * 4 + 3] < 200) clear++;
            }
            done(clear / n > 0.3);
          } catch { done(true); }
        };
        img.onerror = () => done(true);
        img.src = it.url || UI.pathToUrl(it.path);
      });
    }
    async function talkToggle(it) {
      const alpha = await hasAlpha(it);
      const r = await cmd('talk.toggle', { path: it.path, alpha, in: true });
      if (r && r.ok) ts.library('touch', it.path);
      else if (r && r.error) toast(r.error, { kind: 'error', ms: 3500 }); // (Prototype 14: not from the campaign page)
      return r;
    }
    const onStage = (path) => { const t = S().talk; return t ? t.cast.findIndex((x) => x.path === path) : -1; };
    // Second Builder (second-conversation-stage): a portrait clicked (or dropped on the small TV) comes in and speaks; one
    // that already stands there speaks; one speaking stays (only ✕ or Delete take anyone out). A 6th pushes the oldest
    // out: a notice says who, with Undo (second-conversation-rework: five at most, was three). o.hidden: it comes in Hidden
    // YK3: the hotbar, the Library, Ctrl K and a drop on the map come in this way too (o.say: a word when it already speaks)
    async function bringIn(it, o = {}) {
      if (!it || !it.path) return null;
      const t = S().talk; const i = onStage(it.path);
      TalkStage.pick(it.path);
      if (i >= 0) { if (i < t.cast.length - 1) return cmd('talk.toggle', { path: it.path, in: true }); TalkStage.refresh(); if (o.say) toast(`${String(t.cast[i].name || it.name || '').replace(/[_-]+/g, ' ')} speaks`, { ms: 1600 }); return { ok: true }; }
      const out = t && t.cast.length >= 5 ? t.cast[0] : null;
      if (o.hidden) await cmd('talk.fx', { path: it.path, hidden: true }); // (first: the TV never shows it uncovered)
      const r = await talkToggle(it);
      if (r && r.ok && out && !r.front) { // (audit YK14: Undo puts the same five back, each where it stood, the same one speaking)
        toast(r.label || `${out.name} stepped out: five stand there at most`, { ms: 6000, undo: async () => { // (YT10.5: with the arrow, as every Undo)
          if (r.undo) return cmd(r.undo.type, r.undo.payload);
          await cmd('talk.toggle', { path: it.path, out: true });
          return cmd('talk.toggle', { path: out.path, alpha: out.alpha !== false });
        } });
      }
      return r;
    }
    // Second Builder (second-conversation-rework), on hover: one on the TV shows a big ✕ that takes it off; one not
    // on the TV the eye that brings it in Hidden (its looks are set first, so the TV never shows it uncovered)
    // YK8: the same on every thumbnail, in Ready, Spoke today and All
    const outSaid = (r) => { if (r && r.undo) toast(r.label, { ms: 5000, undo: () => cmd(r.undo.type, r.undo.payload) }); return r; }; // (audit YK14: taken out, with Undo)
    const tileBtns = (it, i) => [
      i >= 0 ? h('button', { class: 'talk-off', 'aria-label': `Take ${it.name} out`, 'data-tip': 'Take out', onkeydown: (e) => e.stopPropagation(),
        onclick: (e) => { e.stopPropagation(); if (TalkStage.picked() === it.path) TalkStage.pick(null); cmd('talk.toggle', { path: it.path, out: true }).then(outSaid); } }, iconEl('x')) : null,
      i < 0 ? h('button', { class: 'talk-hidden-in', 'aria-label': `Bring ${it.name} in hidden`, 'data-tip': 'Bring in hidden', onkeydown: (e) => e.stopPropagation(),
        onclick: (e) => { e.stopPropagation(); bringIn(it, { hidden: true }); } }, iconEl('eye-off')) : null];
    const mirrorBtn = (it) => {
      const mirror = (S().settings && S().settings.portraitMirror) || {};
      return h('button', { class: `icon-btn talk-mirror ${mirror[it.path] ? 'on' : ''}`, 'aria-label': 'Mirror', 'data-tip': 'Mirror (face the other way)',
        onclick: (e) => { e.stopPropagation(); cmd('talk.mirror', { path: it.path }); } }, iconEl('flip-horizontal'));
    };
    // Prototype 12: each portrait's own size in Talk: right-click → a slider; a small badge when it isn't 100 %
    const sizeOf = (path) => ((S().settings && S().settings.portraitSize) || {})[path] || 1;
    const offOf = (path) => ((S().settings && S().settings.portraitOffset) || {})[path] || { x: 0, y: 0 }; // (Prototype 13)
    const fxOf = (path) => ((S().settings && S().settings.portraitFx) || {})[path] || null; // (Second Builder: Bloodied, Shaded, Hidden)
    const looksBadge = (it) => {
      const n = PortraitFx.norm(fxOf(it.path));
      if (!n.blood && !n.shade && !n.hidden) return null;
      const tip = [n.blood ? `bloodied ${Math.round(n.blood * 100)} %` : null, n.shade ? `shaded ${Math.round(n.shade * 100)} %` : null, n.hidden ? 'hidden' : null].filter(Boolean).join(', ');
      return h('b', { class: 'talk-scale talk-looks', 'data-tip': `${it.name}: ${tip} (change it on the small TV)` }, n.blood ? iconEl('droplet') : null, n.shade ? iconEl('contrast') : null, n.hidden ? iconEl('eye-off') : null);
    };
    const sizeBadge = (it) => {
      const v = sizeOf(it.path); const o = offOf(it.path); const sized = Math.abs(v - 1) > 0.001; const moved = !!(o.x || o.y);
      if (!sized && !moved) return looksBadge(it);
      const tip = [sized ? `${Math.round(v * 100)} % of the portrait size` : null, moved ? `moved ${o.y ? `${o.y > 0 ? 'up' : 'down'} ${Math.abs(Math.round(o.y * 100))} %` : ''}${o.x && o.y ? ', ' : ''}${o.x ? `${o.x > 0 ? 'right' : 'left'} ${Math.abs(Math.round(o.x * 100))} %` : ''}` : null].filter(Boolean).join('; ');
      return h('span', { class: 'talk-badges' }, h('b', { class: 'talk-scale', 'data-tip': `${it.name}: ${tip} (change it on the small TV)` }, sized ? iconEl(v > 1 ? 'arrows-maximize' : 'arrows-minimize') : null, sized ? `${Math.round(v * 100)}%` : null, moved ? iconEl('arrows-move') : null), looksBadge(it));
    };
    // (Second Builder (second-conversation-rework): no right-click popup any more: size, place and looks are set on the
    // small TV and in the bar under it; a portrait comes in hidden from the eye on its thumbnail)
    const tipFor = (it, i, t) => (i < 0 ? `${it.name}: click to bring in (the eye: in Hidden)` : i === t.cast.length - 1 ? `${it.name}: speaking (the big ✕ takes them out)` : `${it.name}: on the table. Click: they speak`); // (Second Builder, second-conversation-stage; second-conversation-rework: the thumbnail's own buttons)
    const readyAdd = (it) => ctx.ready.add('portraits', [{ path: it.path, name: it.name }]);
    // groups at a floating window's side (Handouts, Conversation), as in Tokens. They are hung on the window's own
    // element, which is made around what build() gives (its body would cut them off). What it answers is called with
    // every refresh: where the right has no room (the screen's edge, or the table controls with the TV's preview are
    // there) the groups stand at the window's left side
    // a row of thumbnails that scrolls sideways: the wheel scrolls it (not with Ctrl, not while it has nothing to scroll)
    const sideWheel = (e) => { const el = e.currentTarget; if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return; el.scrollLeft += e.deltaY; e.preventDefault(); };
    function hangTabs(root, tabs) {
      queueMicrotask(() => { const fp = root.closest('.fp'); if (!fp) return; for (const old of fp.querySelectorAll(':scope > .fp-groups')) if (old !== tabs) old.remove(); if (tabs.parentNode !== fp) fp.append(tabs); });
      return () => {
        const fp = root.closest('.fp'); const host = fp && fp.parentNode;
        if (!fp || !host || !host.getBoundingClientRect) return;
        const r = fp.getBoundingClientRect(); const tc = document.getElementById('table-ctl'); const q = tc && tc.offsetWidth ? tc.getBoundingClientRect() : null;
        fp.classList.toggle('tabs-left', r.left - 70 >= host.getBoundingClientRect().left && (r.right + 70 > host.getBoundingClientRect().right || (!!q && r.right + 70 > q.left && r.right < q.right && r.bottom > q.top && r.bottom - 250 < q.bottom))); // (no room at the left: they stay at the right, never outside the window)
      };
    }
    // Second Builder (second-conversation-stage): Conversation is a window of its own (O, or the rail), sized from the
    // small TV's corner: the small TV (talk-stage.js), ⚙ with the look settings, then the party, this chapter's Ready
    // portraits (all of them while none are ready) and List …
    let gearOpen = false; let gearEl = null;
    const talkDef = () => ({
      id: 'talk', title: 'Conversation', icon: 'messages', build: buildTalkPop,
      // (main Builder at integration: the first time it opens beside the table preview, not over it: it is wider than the other windows)
      place: (r) => { let w = 600; try { w = Number(localStorage.getItem(TalkStage.KEY_W)) || 600; } catch {} return { x: Math.max(8, r.width - 212 - 24 - w - 12), y: 12 }; }, // (the window's width, talk-stage.js)
      // (Second Builder (second-conversation-rework): the tips for the drawn small TV, five portraits, no right-click)
      tips: ['Click a portrait below, or drag it onto the small TV: it comes in and speaks. The first one starts the conversation (the small TV turns green); End sits in its corner. The eye on a thumbnail brings it in Hidden.',
        'The groups at the side: Ready (ticked for this chapter), Spoke today (who was in a conversation this session), and All with your Portraits folders, a search and Add from PC. The wheel scrolls a row.',
        'The party\'s tokens sit on the small TV\'s edge: a click brings in their cut-out (set it on the character card), a second click takes it out. A greyed one has none yet.',
        'On the small TV: click a portrait and it speaks. Drag the one speaking sideways to move them all; drag one up or down to raise it; pull a top corner or Ctrl + wheel to size it. The TV follows when you let go.',
        '✕ on the small TV, the big ✕ on its thumbnail, Take out, Delete or a party token clicked again: it leaves. A click on a portrait never takes anyone out. Five stand there at most.',
        'Under the small TV, for the picked portrait: Take out, Mirror, Hidden, and four sliders: Height, Size, Blood and Shade (at the top the head is black). The TV follows when you let go.',
        'The small TV shows the map behind blurred, the bands and the portraits: no effects, no weather.',
        '⚙: how big they stand, the blur behind them, and the speaker\'s name on the band. The band\'s look: Campaign settings → Looks.',
        'Portraits may run off the top and the sides of the TV, and over the far side\'s band; never below their own band.',
        'Drag the window\'s bottom right corner: wider and taller on their own. A lower window makes the small TV smaller; the portraits stay in view.'],
      headExtra: () => h('button', { class: `icon-btn cs-gear ${gearOpen ? 'on' : ''}`, 'aria-label': 'Look settings', 'data-tip': 'How big, the blur behind, names',
        onclick: (e) => { gearOpen = !gearOpen; e.currentTarget.classList.toggle('on', gearOpen); if (gearEl) gearEl.hidden = !gearOpen; } }, iconEl('settings')),
    });
    // Beta 3.56 (Glinn): the party's tokens on the small TV's bottom edge (a click: their cut-out comes in, XA12: again: out; greyed: none
    // yet); the portraits in one row that scrolls sideways.
    // Glinn, 30 Nov 2026: the groups stand at the window's side, as in Handouts and Tokens: Ready (this chapter), Spoke
    // today (who was in a conversation this session) and All (the Portraits folders, a search, From this PC). Before:
    // chips over the row (Ready, All, each folder) and a Library button that opened All portraits as a second window.
    // The party has no group: it stands on the small TV's edge.
    const TALK_GROUPS = [
      { value: 'ready', label: 'Ready', icon: 'checklist', tip: 'The portraits you ticked for this chapter' },
      { value: 'seen', label: 'Spoke today', icon: 'history', tip: 'Who was in a conversation this session' },
      { value: 'all', label: 'All', icon: 'layout-grid', tip: 'Every portrait in your library, by folder' }];
    const GROUP_KEY = 'talkGroup';
    let talkGroup = null; try { talkGroup = localStorage.getItem(GROUP_KEY); } catch {}
    const portraitLib = () => lib.filter((x) => x.cat === 'portraits' && x.kind === 'image');
    const takeOut = (path) => { if (TalkStage.picked() === path) TalkStage.pick(null); return cmd('talk.toggle', { path, out: true }).then(outSaid); };
    function partyRow() {
      const row = h('div', { class: 'cs-party' });
      c().bind(() => {
        const t = S().talk; const list = (S().chars || []).filter((x) => x.here);
        const sig = JSON.stringify([list.map((x) => [x.name, x.face, x.token && x.token.url, x.sprite && x.sprite.path]), t && t.cast.map((x) => x.path)]);
        if (row.dataset.sig === sig) return;
        row.dataset.sig = sig;
        row.replaceChildren(...list.map((ch) => {
          const pic = (ch.token && ch.token.url) || ch.face || null;
          const i = ch.sprite ? onStage(ch.sprite.path) : -1;
          const speak = i >= 0 && t && i === t.cast.length - 1;
          const tip = !ch.sprite ? `${ch.name}: no cut-out yet (set one on the character card)` : i >= 0 ? `${ch.name}: ${speak ? 'speaking' : 'on the TV'}. Click: take out` : `${ch.name}: click to bring in`;
          return h('button', { class: `cs-pc ${!ch.sprite ? 'off' : ''} ${i >= 0 ? 'on' : ''} ${speak ? 'speak' : ''}`, 'aria-label': ch.name, 'data-tip': tip, dataset: { name: ch.name },
            style: ch.color ? `--pc:${ch.color}` : '',
            // (XA12, Glinn 13 Dec 2026: "Clicking a player icon again takes them off the conversation": the same as Take out)
            onclick: () => (ch.sprite && i >= 0 ? takeOut(ch.sprite.path)
              : ch.sprite ? bringIn({ path: ch.sprite.path, name: ch.name, kind: 'image', url: ch.sprite.url }) : toast(`${ch.name} has no cut-out yet`, { ms: 6000, action: { label: 'Set it', run: () => Characters.openEditor({ state: S, name: ch.name }) } })) }, // (YK22: the card opens right here in play)
          pic ? h('img', { src: pic, alt: '', draggable: false }) : h('span', { class: 'cs-pc-i' }, String(ch.name || '?').trim().charAt(0).toUpperCase()));
        }));
        row.hidden = !list.length;
      });
      return row;
    }
    function buildTalkPop() {
      loadLib();
      const stage = TalkStage.build({
        S, cmd, toast, outSaid, bind: c().bind, bringIn, refresh: () => ctx.refreshPop(), party: partyRow(),
        fx: { of: (path) => fxOf(path), send: (path, patch) => cmd('talk.fx', { path, ...patch }) },
      });
      let sizeT = 0;
      const set = (patch) => ts.settings({ talk: patch });
      const prefs = () => (S().settings && S().settings.talk) || { size: 0.34, pos: 1, blur: 0.5, look: 'ink' };
      gearEl = h('div', { class: 'cs-gear-box stack', hidden: !gearOpen },
        // (Second Builder (second-conversation-rework): the small TV follows the slider at once, the TV once it rests)
        c().slider({ label: 'Everyone\'s size', min: 0.1, max: 0.7, step: 0.01, get: () => TalkStage.shownSize() ?? prefs().size, set: (v) => { TalkStage.size(v); clearTimeout(sizeT); sizeT = setTimeout(() => set({ size: v }), 300); }, fmt: (v) => `${Math.round(v * 100)}% of the TV height` }),
        c().slider({ label: 'Blur the map behind', min: 0, max: 1, step: 0.05, get: () => prefs().blur, set: (v) => UI.settingsSoon('talk.blur', { talk: { blur: v } }), fmt: (v) => (v < 0.05 ? 'Off' : `${Math.round(v * 100)}%`) }),
        c().toggle({ label: 'The speaker\'s name on the band', get: () => !!prefs().names, set: (v) => set({ names: v }) }),
        c().btn('The band\'s look …', 'sparkles', () => { if (window.App && App.openOptions) App.openOptions('looks'); }, { kind: 'small ghost' }));
      // the shelf: one group at a time
      const groupOf = () => (TALK_GROUPS.some((g) => g.value === talkGroup) ? talkGroup : 'ready');
      const listOf = (g) => { const ch = ctx.ready.chapter(); return g === 'ready' ? (ch ? ctx.ready.list('portraits') : []) : g === 'seen' ? (S().talkSeen || []) : portraitLib(); };
      // (opened afresh: the first group that has someone; H1: nothing ready yet: everything, with the tick; no dead end)
      if (!TALK_GROUPS.some((g) => g.value === talkGroup) || (talkGroup !== 'all' && !listOf(talkGroup).length)) talkGroup = ['ready', 'seen'].find((g) => listOf(g).length) || 'all';
      const head = h('div', { class: 'tok-group' });
      const strip = h('div', { class: 'talk-strip cs-strip' });
      const row = h('div', { class: 'talk-row cs-one' });
      row.addEventListener('wheel', (e) => { if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return; row.scrollLeft += e.deltaY; e.preventDefault(); }, { passive: false }); // (the wheel scrolls the row sideways)
      const setGroup = (v) => { talkGroup = v; try { localStorage.setItem(GROUP_KEY, v); } catch {} strip.dataset.sig = ''; paint(); requestAnimationFrame(() => TalkStage.fit()); }; // (review 14 Dec: All needs more room than a row (its search, folders, Add from PC): the window fits it again)
      // a portrait dropped on the open Ready shelf is ready
      row.addEventListener('dragover', (e) => { if (groupOf() === 'ready' && [...e.dataTransfer.types].includes('application/x-ts-asset')) { e.preventDefault(); e.stopPropagation(); row.classList.add('drop-ok'); } });
      row.addEventListener('dragleave', () => row.classList.remove('drop-ok'));
      row.addEventListener('drop', (e) => { row.classList.remove('drop-ok'); if (groupOf() !== 'ready') return; let a = null; try { a = JSON.parse(e.dataTransfer.getData('application/x-ts-asset') || 'null'); } catch {} if (!a || !a.path) return; e.preventDefault(); e.stopPropagation(); ctx.ready.add('portraits', [{ path: a.path, name: a.name }]); });
      // All: the Portraits folders, a search, From this PC (the list that was the Library window)
      const NONE = [];
      const allEl = PickList.build({
        bind: c().bind,
        items: () => (groupOf() === 'all' ? portraitLib() : NONE),
        pathOf: PickList.pathOf, shortName: PickList.shortName, rootLabel: 'Portraits', memKey: 'portraits', // (4.11: its folders, all of them)
        shelves: [{ id: 'on', label: 'In the conversation', icon: 'messages', has: (it) => onStage(it.path) >= 0 }, { id: 'fav', label: 'Starred', icon: 'star', has: (it) => !!it.fav }],
        pick: (it) => bringIn(it),
        state: (it) => { const i = onStage(it.path); const t = S().talk; return { on: i >= 0, badge: i < 0 ? null : i === t.cast.length - 1 ? 'Speaking' : 'On', tip: tipFor(it, i, t) }; },
        ready: { chapter: () => ctx.ready.chapter(), has: (p) => ctx.ready.list('portraits').some((x) => x.path === p), toggle: (it, on) => (on ? readyAdd(it) : ctx.ready.remove('portraits', it.path)) },
        extra: (it) => h('span', { class: 'talk-extras' }, ...tileBtns(it, onStage(it.path)), mirrorBtn(it), sizeBadge(it)), // (YK8: the same buttons as in Ready)
        extraSig: (it) => [!!((S().settings && S().settings.portraitMirror) || {})[it.path], sizeOf(it.path), offOf(it.path), fxOf(it.path)],
        dragCat: 'portraits',
        empty: 'No portraits yet: Add from PC brings pictures in.',
        foot: [c().btn('Add from PC', 'folder-plus', async () => { const r = await ts.library('import', { cat: 'portraits' }); if (r && r.ok) { loadLib(true); toast(`${r.items.length} portrait${r.items.length === 1 ? '' : 's'} added`, { ms: 2000 }); } else if (r && r.error) toast(r.error, { kind: 'error' }); }, { kind: 'small', tip: 'Copy pictures from anywhere on this PC into Portraits' }),
          c().btn('Library folder', 'folder', () => ts.library('open'), { kind: 'small ghost' })],
      });
      allEl.classList.add('cs-all');
      for (const el of allEl.querySelectorAll('.pl-grid, .pl-chips')) el.addEventListener('wheel', sideWheel, { passive: false }); // (All is one row as well, and its folders one line: the wheel scrolls them sideways)
      strip.append(head, row, allEl);
      const paint = () => {
        const cur = groupOf();
        const ch = ctx.ready.chapter();
        const ready = ch ? ctx.ready.list('portraits') : [];
        const list = cur === 'all' ? NONE : listOf(cur);
        const rdy = new Set(ready.map((x) => x.path));
        const t = S().talk;
        const sig = JSON.stringify([cur, ch && ch.id, ch && ch.name, list.map((x) => [x.path, x.missing, rdy.has(x.path)]), t && t.cast.map((x) => x.path), (S().settings && S().settings.portraitSize) || {}, (S().settings && S().settings.portraitOffset) || {}, (S().settings && S().settings.portraitFx) || {}, (S().settings && S().settings.portraitMirror) || {}]); // (audit 25 Dec 2026: and mirrored: the Mirror button did not light up)
        if (strip.dataset.sig === sig) return;
        strip.dataset.sig = sig;
        allEl.hidden = cur !== 'all'; row.hidden = cur === 'all';
        head.replaceChildren(...[h('span', { class: 'grow ellipsis' }, cur === 'ready' ? (ch ? `Ready · ${ch.name}` : 'Ready') : cur === 'seen' ? 'Spoke today' : 'All portraits'),
          cur === 'ready' && list.length ? h('button', { class: 'tg-clear', 'data-tip': 'Empty this chapter\'s Ready list', onclick: () => ctx.ready.clear('portraits') }, 'Clear') : null].filter(Boolean));
        row.replaceChildren();
        row.classList.toggle('ready-row', cur === 'ready');
        if (cur === 'all') return;
        if (!list.length) { row.append(c().hint(cur === 'ready' ? 'Nothing ready yet: tick portraits in All.' : 'Nobody has spoken yet today.')); return; }
        for (const it of list.slice(0, 200)) {
          const i = onStage(it.path);
          const use = () => (it.missing ? toast(`${it.name} is no longer in the library: ✕ takes it off the Ready list`, { ms: 3500 }) : bringIn(it));
          const drag = !it.missing ? { draggable: 'true', ondragstart: (e) => { e.dataTransfer.setData('application/x-ts-asset', JSON.stringify({ path: it.path, name: it.name, cat: 'portraits', kind: it.kind || 'image' })); e.dataTransfer.effectAllowed = 'copy'; } } : {};
          row.append(h('div', { class: `talk-pick ${i >= 0 ? 'on' : ''} ${it.missing ? 'missing' : ''}`, dataset: { flash: it.path }, role: 'button', tabindex: '0', ...drag, 'data-tip': it.missing ? `${it.name}: no longer in the library (✕ takes it off)` : tipFor(it, i, t || { cast: [] }),
            onclick: use, onkeydown: (e) => { if (e.key === 'Enter') use(); } },
          h('span', { class: 'talk-thumb' }, it.missing ? iconEl('alert-triangle') : Thumbs.img(it.path, it.kind || 'image', it.thumb)),
          h('span', { class: 'talk-name' }, it.name),
          i >= 0 ? h('b', { class: 'talk-badge' }, i === t.cast.length - 1 ? 'Speaking' : 'On') : null,
          sizeBadge(it),
          cur === 'ready' ? h('button', { class: 'icon-btn ready-x', 'aria-label': `Take ${it.name} off the Ready list`, 'data-tip': 'Take it off the Ready list', onclick: (e) => { e.stopPropagation(); ctx.ready.remove('portraits', it.path); } }, iconEl('x'))
            : ch && !it.missing ? h('button', { class: `pl-tick ${rdy.has(it.path) ? 'on' : ''}`, 'aria-label': `Ready for ${ch.name}: ${it.name}`, 'data-tip': rdy.has(it.path) ? `Ready for ${ch.name}: click to take it off` : `Get it ready for ${ch.name}`, // (H1: the same tick as in the lists)
              onclick: (e) => { e.stopPropagation(); if (rdy.has(it.path)) ctx.ready.remove('portraits', it.path); else readyAdd(it); } }, iconEl('check')) : null,
          ...(it.missing ? [] : [...tileBtns(it, i), mirrorBtn(it)])));
        }
      };
      c().bind(paint);
      // the groups, at the window's side
      const tabs = c().sideTabs(TALK_GROUPS, groupOf, setGroup, { groups: true, cls: 'pop-groups fp-groups cs-tabs', label: 'Portraits' });
      const root = h('div', { class: 'stack cs-panel' }, stage, gearEl, strip);
      c().bind(hangTabs(root, tabs));
      return root;
    }

    // =====================================================================
    // Toolbox home
    // =====================================================================
    const PANELS = [
      { id: 'init', label: 'Initiative', icon: 'list-numbers', get tip() { return `Turn order with rolls, HP, ${RL().card.ac} and conditions`; } }, // (5 Dec 2026, the review: the ruleset's words)
      { id: 'timer', label: 'Countdown', icon: 'hourglass', tip: 'A calm dial or a dramatic countdown on the table' },
      { id: 'sound', label: 'Soundboard', icon: 'speakerphone', tip: 'Sound pads: once or looping, on the table' },
      { id: 'moments', label: 'Screen effects', icon: 'flare', tip: 'Earthquake, poison gas, blood, an explosion … over the whole table' },
      { id: 'snaps', label: 'Snapshots', short: 'Snaps', icon: 'camera', tip: 'Saved states of a map, played back with F1 to F8' },
      { id: 'triggers', label: 'Triggers', icon: 'bolt', tip: 'One click runs a list of steps: a conversation, handouts, lights, doors, a fight …' }, // I7 (Glinn)
      { id: 'spotify', label: 'Spotify', icon: 'brand-spotify', tip: 'Your Spotify: moods, playlists and the volume' },
      { id: 'dice', label: 'Dice', icon: 'dice', get tip() { return `A dramatic roll${RL().dice.death === false ? ' and' : ','} the wheel of luck${RL().dice.death === false ? '' : ' and death saves'} on the table`; } },
      { id: 'handouts', label: 'Handouts', icon: 'script', tip: 'Letters, maps and pictures shown big on the table, and the Party bag (Shift + O)' }, // Prototype 25
      { id: 'atlas', label: 'Cartographer', icon: 'world', tip: 'The world map and regional maps the party carries, big on the TV' }, // Beta 3.11; 3.12: its own window; Third Builder (third-small-labels): E1, no other name (was Atlas, Map table)
      { id: 'break', label: 'Break', icon: 'coffee', tip: 'A break screen with a countdown' },
      { id: 'notes', label: 'Session log', short: 'Log', icon: 'notes', tip: 'The log of the session, saved with the campaign (Shift + J)' },
      { id: 'lights', label: 'Room lights', short: 'Lights', icon: 'bulb', tip: 'Govee, IKEA and Hue lamps around the table follow the game' },
      { id: 'chars', label: 'Character cards', short: 'Cards', icon: 'id-badge-2', tip: 'The party at a glance, only for you (Shift + I)' },
      { id: 'remote', label: 'Gamemaster remote', short: 'GM remote', icon: 'device-mobile', tip: 'Your phone or tablet as a button deck' }, // (F1: the players' screen moved to Player phones)
      { id: 'players', label: 'Player phones', short: 'Players', icon: 'device-gamepad-2', tip: 'Players move their own tokens from their phones' },
      { id: 'mapnotes', label: 'Map notes', short: 'Notes', icon: 'note', tool: true, tip: 'Marks only you see (J)' }, // Prototype 14: from the rail; Third Builder (third-marks-tool): not in the grid any more, kept for a rail or hotbar that has it: it opens Marks with Only me
    ];
    // Prototype 14: one grid in a fixed order (no groups); the favourites (a star) above it
    const ORDER = ['init', 'chars', 'timer', 'dice', 'moments', 'snaps', 'triggers', 'sound', 'spotify', 'handouts', 'atlas', 'notes', 'break', 'lights', 'players', 'remote']; // (Third Builder (third-marks-tool): Map notes are in Marks)
    let favs = [];
    try { const v = JSON.parse(localStorage.getItem('toolboxFavs') || 'null'); if (Array.isArray(v)) favs = v.filter((x) => typeof x === 'string'); } catch {}
    // (YB16: the star fills at once; the tile moves to the top the next time the Toolbox opens, so the next click
    // does not land on another tile that slid under the mouse)
    let shownFavs = null;
    function toggleFav(id) {
      favs = favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id];
      try { localStorage.setItem('toolboxFavs', JSON.stringify(favs)); } catch {}
      const fav = favs.includes(id);
      for (const st of document.querySelectorAll('.tb-tile .tb-star')) {
        if (st.closest('.tb-tile').dataset.id !== id) continue;
        st.classList.toggle('on', fav); st.dataset.tip = fav ? 'Starred. Click to unstar' : 'Star: at the top'; // (YU17.3: Starred, as in every panel)
        st.replaceChildren(iconEl('star', fav ? 'fill' : ''));
      }
    }
    // tools that change what the mouse does on the map (P and D switch between them too)
    const ON_MAP = [
      { t: 'point', mode: 'ping', label: 'Ping', icon: 'target', tip: 'Click to ping a spot, drag for a laser (P)' },
      { t: 'point', mode: 'laser', label: 'Laser', icon: 'pointer', tip: 'A red dot that follows the mouse' },
      { t: 'point', mode: 'spot', label: 'Spotlight', icon: 'focus-2', tip: 'The table goes dark except around the mouse' },
      { t: 'point', mode: 'measure', label: 'Ruler', icon: 'ruler-measure', get tip() { return `Measure in ${unitW()} (Shift + P)`; } }, // (YI29)
      { t: 'draw', mode: 'chalk', label: 'Chalk', icon: 'scribble', tip: 'Draw something; it fades after a few seconds (D)' },
      { t: 'draw', mode: 'pen', label: 'Pen', icon: 'ballpen', tip: 'Lines that stay on the map' },
      { t: 'draw', mode: 'erase', label: 'Erase', icon: 'eraser', tip: 'Erase pen lines' },
      // Third Builder (third-marks-tool): one tile for pins, crosses, numbers, labels, counters and notes (Text and Counter were tiles of their own)
      { t: 'mark', mode: 'marker', label: 'Marks', icon: 'map-pin', tip: 'Pins, crosses, numbers, labels and counters; on the table or only for you (X)' },
    ];
    function running(id) {
      const s = S();
      return { lights: !!(s.lights && s.lights.started && s.lights.mode !== 'release' && s.lights.lamps.length) /* (YL39: lit whenever Tablescape drives the lamps) */, init: !!(s.init && s.init.running), timer: !!s.timer, break: !!s.brk, handouts: !!s.handout, sound: (s.board || []).some((b) => b.loop), /* (YL2: a loop plays) */ notes: false, moments: (s.moments || []).some((m) => !m.stop), dice: !!s.dice, triggers: (s.trigOn || []).length > 0, /* (YG40.7) */ spotify: !!(s.spotify && s.spotify.now && s.spotify.now.playing), remote: !!(s.remote && s.remote.devices.some((d) => d.connected && d.role !== 'player')) }[id];
    }
    // the launcher: tools for the map switch the mouse to them; panels open as floating windows
    function buildToolbox(o) {
      // Prototype 16: the tools for the map (Ping … Counter) and the panels in one grid, in a fixed order; any of them
      // can be a favourite (a star) and then stands on top
      const mapOn = (m) => ui.tool === m.t && (m.t === 'point' ? ui.point.mode : m.t === 'mark' ? 'marker' : ui.draw.mode) === m.mode; // (Third Builder (third-marks-tool): the Marks tile lights for every kind)
      const tiles = []; const mapTiles = [];
      const starOf = (id) => {
        const fav = favs.includes(id);
        return h('i', { class: `tb-star ${fav ? 'on' : ''}`, 'data-tip': fav ? 'Starred. Click to unstar' : 'Star: at the top', onclick: (e) => { e.stopPropagation(); toggleFav(id); } }, iconEl('star', fav ? 'fill' : ''));
      };
      const favItem = (id) => { const fav = favs.includes(id); return { icon: fav ? 'star-off' : 'star', label: fav ? 'Unstar' : 'Star (at the top)', action: () => toggleFav(id) }; };
      // a tool for the map: switches the mouse to it
      const mapTile = (m) => {
        const id = `${m.t}:${m.mode}`;
        const b = h('button', { class: 'tb-tile', dataset: { id, t: m.t, mode: m.mode }, 'data-tip': m.tip, 'aria-label': m.label, onclick: () => ctx.useTool(m.t, m.mode) },
          iconEl(m.icon), h('span', {}, m.label), starOf(id));
        const item = ctx.toolHot(id, m.label, m.icon); // Prototype 24: a map tool on the hotbar
        b.addEventListener('contextmenu', (e) => { e.preventDefault(); openMenu(e.clientX, e.clientY, [{ header: m.label }, favItem(id), Hotbar.menuItem(item)]); });
        mapTiles.push([b, m]);
        return Hotbar.offer(b, item, { menu: false });
      };
      // a panel's tile: right-click pins it to the rail (one click away) or puts it on the hotbar
      const tile = (p) => {
        const item = { kind: 'panel', ref: p.id, label: p.label, icon: p.icon };
        const b = h('button', { class: 'tb-tile', dataset: { id: p.id }, 'data-tip': p.tip, onclick: () => { togglePanel(p.id); ctx.refreshPop(); } }, // (Glinn: the Toolbox stays open until another button of Build or Play is picked; UI audit VH1: the tile closes its panel again, as its pin and its key do)
          iconEl(p.icon), h('span', {}, p.label), h('i', { class: 'tb-live' }), h('i', { class: 'tb-pin' }, iconEl('pinned')), starOf(p.id));
        b.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          const on = ctx.pins().includes(p.id);
          openMenu(e.clientX, e.clientY, [{ header: p.label }, favItem(p.id),
            { icon: on ? 'pinned-off' : 'pin', label: on ? 'Take off the rail' : 'Pin to the rail', action: () => ctx.togglePin(p.id) }, // (YB9: Initiative too)
            Hotbar.menuItem(item)].filter(Boolean)); // (Prototype 24: Map notes too)
        });
        tiles.push(Hotbar.offer(b, item, { menu: false }));
        return b;
      };
      const mapOf = (id) => ON_MAP.find((m) => `${m.t}:${m.mode}` === id);
      const panelOf = (id) => PANELS.find((x) => x.id === id);
      const make = (id) => (mapOf(id) ? mapTile(mapOf(id)) : panelOf(id) ? tile(panelOf(id)) : null);
      const all = [...ON_MAP.map((m) => `${m.t}:${m.mode}`), ...ORDER];
      if (!(o && o.again) || !shownFavs) shownFavs = favs.slice(); // (YB16: built anew while it stays open: the order it opened with)
      const favIds = shownFavs.filter((id) => all.includes(id));
      const rest = all.filter((id) => !favIds.includes(id));
      const favRow = favIds.length ? h('div', { class: 'tb-grid tb-panels tb-favs' }, ...favIds.map(make).filter(Boolean)) : null;
      const grid = h('div', { class: 'tb-grid tb-panels' }, ...rest.map(make).filter(Boolean));
      c().bind(() => {
        for (const [b, m] of mapTiles) b.classList.toggle('on', mapOn(m));
        for (const b of tiles) { b.classList.toggle('live', !!running(b.dataset.id)); b.classList.toggle('open', b.dataset.id === 'mapnotes' ? ui.tool === 'mark' && ui.mark.me : ctx.panelOpen(b.dataset.id)); b.classList.toggle('pinned', ctx.pins().includes(b.dataset.id)); }
      });
      return h('div', { class: 'stack' },
        favRow ? c().ctlLabel('Starred') : null, favRow,
        favRow ? c().ctlLabel('All') : null, grid);
    }
    const panelInfo = (id) => PANELS.find((x) => x.id === id) || null;
    // 4.3.1: each panel's handy things behind the "?" in its title bar
    const PANEL_TIPS = {
      get init() { return ['Enter: next turn. After the last one a new round starts.', 'Players come from the home screen → Players, enemies from the tokens on this map or + Enemy.',
        `Roll enemies: d${RL().turn.die} + bonus for every enemy without a number (a group rolls once).`, 'HP: type 12, 12/20, −7 or +5.', `Column adds HP, ${RL().card.ac}, conditions, notes or your own.`,
        'The gear opens Campaign settings → Initiative.']; }, // (5 Dec 2026, the review: the ruleset's words)
      timer: ['Normal: a round dial at a short end or in the middle of the TV.', 'Dramatic: a big number in the middle, pulsing darker towards zero.', 'A running dial can still move to another end.'],
      sound: ['Sounds play on the sound effects speaker (Tablescape settings → Sound).',
        'Right-click a sound: once or loop, its volume, star it (Ctrl + Shift + 1 to 9).', 'Sword hit 1, 2, 3 … are one pad: it plays one of them at random.', 'Subfolders of Audio/SFX become chips at the top.'],
      moments: ['Click to play one over the whole table.', 'Drag one with a target onto the map: it plays there.', 'Right-click: how strong, its colour, how long, its sound.', 'Until stopped: they stay until you click them again.', 'Shift + 1 to 9 play the starred ones.'],
      spotify: ['Music plays in the Spotify app, through its speaker.', 'Ctrl + 1 to 9 play the first nine moods.', 'A chapter\'s fight music can be a mood (Ambience → Fight), and so can a snapshot\'s transition.',
        'A mood plays its songs, or one of its playlists or albums.', 'Smooth changes between songs: turn on Crossfade in the Spotify app (Settings → Playback).'],
      get dice() { return ['Dice: click a die to add it, right-click to take one out.', 'Wheel: more weight puts an entry on the reel more often.',
        ...(RL().dice.death === false ? [] : ['Death save: 10 or more is a success, below 10 a failure.'])]; },
      handouts: ['Click a handout below to show it on the table; click it again to put it away. Up to 10 lie there at once; the small button on a picture shows only that one.',
        'The small TV is the table: drag a handout to where it should lie, or drag one up from the shelf. The TV follows as you drag. Each handout remembers how it lay.',
        'Pull a corner to make it bigger or smaller, far bigger than the TV if you like. Turn it with the knob to any angle; the two buttons below turn it a clean quarter.',
        'Ctrl + wheel: bigger or smaller around the pointer. Shift + wheel: turn the picked handout. Delete: put it away.',
        'Spreads keeps everything that lies there, each in its place, under a name: one click brings it back.',
        'The groups at the side: Ready (ticked for this chapter), Party bag, Shown today, and All with your handout folders, a search and Add from PC.',
        'Party bag: what the party has, kept for the whole campaign. Into the bag under the small TV, the bag on a Shown today tile, or drag a handout onto the Party bag group.',
        'A thing in the bag belongs to the party or to one character: click the name under it. The players see the bag on their phones; one character\'s thing only on that player\'s phone. They never see a file name.',
        'A handout burns in and away in the colour of your table style (Campaign settings → Looks).',
        'Drag a handout onto the hotbar to show it with a number key. Drag the window\'s bottom right corner: the small TV grows with it.'],
      break: ['The map blurs and a dial counts down on the table.', 'At zero a soft chime plays and the map comes back.', '+5 min adds time while it runs.'],
      notes: ['Saved with the campaign as you type.', 'Time stamp writes the time, the map and the round where the cursor is.', 'Export writes it into a text file in the campaign\'s Session logs folder.'],
      lights: ['The lamps take the colours of the TV and flash with lightning, explosions and spells.', 'Room light: warm and bright. Off: the lamps switch off. As before: they go back to how they were.', '−20 % and +20 % work on the hotbar too (right-click them).',
        'Lamps: try a lamp by hand. Brightest and Darkest also limit it in the game.', 'Fine-tuning → Light: the Ambience lamps in each one; a change shows on the lamps for a few seconds.',
        'Effects: Try plays one on the Effects lamps; switched off, the game no longer flashes it.'],
      get chars() { const C = RL().card; const kept = [C.insp ? 'inspiration' : C.hero ? 'hero points' : null, C.exh ? 'exhaustion' : null, C.ds ? 'death saves' : null].filter(Boolean);
        return ['Only you see this.', `HP and conditions come from the turn order${kept.length ? `; ${kept.join(', ')} stay with the campaign` : ''}.`]; },
      get players() { return ['A player scans the join code, picks their character and moves its token with a stick on the phone, one square per push.', 'Steps stop at walls, closed doors and other tokens; in a fight only the player whose turn it is moves, and players pass through players.',
        'Passing through and diagonals: Campaign settings → Tokens on the table.', // (audit YM31)
        'In a fight the stick steers a ghost; Undo takes a step back, Move walks its path. The turn\'s feet are counted on the phone and the TV, never a limit.',
        'Cursor (a corner of the phone\'s stick): the stick becomes a touchpad and the ghost finds its own way to the cursor, round walls and tokens, only through what the table shows. A tap pins the way.',
        'Aim: a line from the token to the cursor and its length, as the ruler measures. Ping pings at the cursor while it is out.',
        'End turn: the player taps it twice on their turn and the turn order moves on. Players set their own conditions in the phone\'s Character tab. Both can be switched off here.', `Sight, ${RL().card.dark === 'switch' ? 'seeing in the dark' : 'darkvision'} and light of a player token: click its name on the map.`,
        'Hand a token: any token on the table (a familiar, a summoned beast) for a phone.', 'Click a character: its card has Count anew, and No character under Another character.', 'These rules belong to this campaign.', 'Speed: each player\'s character card; a card without one walks the game\'s usual speed.',
        'Every phone shows whose turn it is, who comes next and "Next: you". Enemies show as "??" until you click their name in the turn order: Reveal name and picture.',
        'Message on the join card: a line or two on the code on the TV, e.g. the Wi-Fi\'s name and password.',
        'Phones and tablets connect over your home network; Tablescape settings → This screen switches that off.']; },
      remote: ['Your phone or tablet as a deck of buttons: point its camera at the code.', 'Windows may ask once whether Tablescape may use the network: allow it on private networks.', 'A tablet at the table: set its Auto-Lock to Never.', 'Right-click a device in the list to choose which deck it shows, or click its deck to switch it.', 'Arrange the deck: phones show the phone deck, tablets the tablet deck.', 'Click a square, then something on the right, or drag it there. Drag squares to swap them; right-click to rename or move one to another page; × or Delete clears it.', 'With the hotbar as buttons, change them on the hotbar. On the phone: tap the turn order for the next turn.', 'The buttons belong to this campaign; a new campaign starts with those of the one played last. The devices and the layout are the same everywhere.'],
    };
    const defOf = (id) => {
      if (id === 'triggers') return ctx.Trig.def(); // I7
      if (id === 'atlas') return ctx.Atlas.def(); // (Beta 3.12: the Cartographer is a window of its own, the Map table)
      if (id === 'talk') return talkDef(); // (Second Builder, second-conversation-stage: Conversation is a window of its own)
      if (id === 'handouts') return handDef(); // (Glinn, 29 Nov 2026: one window for handouts, built like Conversation)
      const p = PANELS.find((x) => x.id === id) || PANELS[0];
      return { id: p.id, title: p.label, icon: p.icon, build: () => panel(p.id), tips: PANEL_TIPS[p.id] };
    };
    function openPanel(id) { if (id === 'mapnotes') { ctx.mapNotes(false); return; } if (id === 'snaps') { ctx.snaps(false); return; } ctx.showPanel(defOf(id)); }
    function togglePanel(id) { if (id === 'mapnotes') { ctx.mapNotes(true); return; } if (id === 'snaps') { ctx.snaps(true); return; } ctx.togglePanel(defOf(id)); }
    function panel(id) {
      const body = id === 'init' ? buildInit() : id === 'timer' ? ctx.Tools.buildTimerPop() : id === 'sound' ? buildSound() : id === 'notes' ? buildNotes()
        : id === 'moments' ? ctx.Show.buildMoments() : id === 'spotify' ? ctx.Spot.buildPanel() : id === 'dice' ? ctx.Dice.buildPanel() : id === 'lights' ? ctx.Lights.buildPanel() : id === 'remote' ? ctx.Remote.buildPanel() : id === 'players' ? ctx.Players.buildPanel() : id === 'chars' ? ctx.Chars.buildPanel() : buildBreak();
      return h('div', { class: 'stack' }, body);
    }
    function strikeNow() {
      cmd('strike.now', {});
      toast('Lightning!', { ms: 1200 });
    }

    // =====================================================================
    // Soundboard: I8 (Glinn) pads. Files named alike with a number (Sword hit 1, 2, 3) are one pad that plays one of
    // them at random, never the same twice in a row; the folders are chips; a pad plays once or loops (a looping one
    // stops with a click), at its own volume; it fills up while it plays. Starred ones on top and on Ctrl + Shift + 1 to 9
    // (Ctrl + 1 to 9 are the Spotify moods, Alt + 1 to 9 a map of the chapter). A right-click sets it up.
    // =====================================================================
    const niceName = (n) => String(n).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    let boardQuery = ''; let boardChip = 'all'; let boardSearch = false;
    const padSet = () => (S().settings && S().settings.soundPads) || {};
    const boardNow = () => S().board || [];
    // what a sound looks like on its pad, guessed from its name
    const SOUND_ICONS = [[/door|gate|creak|hinge/, 'door'], [/sword|blade|slash|hit|clash|steel/, 'swords'], [/arrow|bow|volley/, 'target-arrow'], [/shield|bash|block/, 'shield'],
      [/roar|growl|monster|beast|howl|snarl/, 'paw'], [/thunder|storm|lightning/, 'bolt'], [/fire|flame|burn|torch/, 'flame'], [/water|splash|drip|rain|river/, 'droplet'],
      [/wind|gust|breeze/, 'wind'], [/crowd|tavern|chatter|people|cheer/, 'users'], [/mug|beer|glass|clink|cheers/, 'beer'], [/music|lute|song|harp|drum|horn/, 'music'],
      [/magic|spell|arcane|sparkle|chime/, 'sparkles'], [/bell|gong/, 'speakerphone'], [/step|walk|foot/, 'shoe'], [/heart|beat/, 'activity-heartbeat']];
    const soundIcon = (name) => { const n = name.toLowerCase(); const hit = SOUND_ICONS.find(([re]) => re.test(n)); return hit && ICON_OK(hit[1]) ? hit[1] : 'volume'; };
    const ICON_OK = (n) => typeof ICON_PATHS === 'object' && !!ICON_PATHS[n];
    // the pads: Audio/SFX's sounds, numbered ones together
    function boardPads() {
      const all = lib.filter((x) => x.cat === 'sounds' && (/^Audio\/SFX\//i.test(x.rel) || /\bsfx\b/i.test(x.rel)));
      const pads = new Map();
      for (const x of all) {
        const dir = x.rel.split('/').slice(0, -1).join('/');
        const nice = niceName(x.name); const base = nice.replace(/\s*\d+$/, '').trim() || nice;
        const key = `${dir}/${base}`;
        let p = pads.get(key);
        if (!p) { p = { key, name: base, folder: x.rel.split('/').slice(2, -1).join(' / ') || 'Sounds', files: [], fav: false }; pads.set(key, p); }
        p.files.push(x); if (x.fav) p.fav = true;
      }
      const list = [...pads.values()];
      // YR17: a pad's star is its own (settings), so a file starred in the Library leaves the pads and their Ctrl Shift numbers alone;
      // once, the pads that were starred through their files keep that star
      const st = S().settings;
      if (st && !st.padStarsKept) { if (!padStarsSent && lib.length) { padStarsSent = true; ts.settings({ padStarsFrom: list.filter((p) => p.fav).map((p) => p.key) }); } }
      else if (st) for (const p of list) p.fav = !!(padSet()[p.key] || {}).star;
      for (const p of list) { p.files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })); if (p.files.length === 1) p.name = niceName(p.files[0].name); }
      return list;
    }
    let padStarsSent = false;
    // YL33: the starred pads keep their Ctrl Shift numbers: in the order they were starred (a new star goes to the end)
    const starredPads = () => boardPads().filter((p) => p.fav && !(padSet()[p.key] || {}).hidden).sort((a, b) => ((padSet()[a.key] || {}).at || 0) - ((padSet()[b.key] || {}).at || 0));
    const lastFile = new Map(); // pad → the file it played last (the next one is another)
    function playPad(p, file, again) {
      const set = padSet()[p.key] || {};
      const on = boardNow().some((b) => b.key === p.key && b.loop) || (!again && !!playingOf(p.key)); // (YL16: a pad still playing once stops too; Shift + click plays again on top)
      if (!file && on) return cmd('sound.stopone', { key: p.key }); // (Glinn: also when it was set back to Once while it looped)
      let f = file;
      if (!f) {
        const pool = p.files.length > 1 ? p.files.filter((x) => x.path !== lastFile.get(p.key)) : p.files;
        f = pool[Math.floor(Math.random() * pool.length)];
      }
      lastFile.set(p.key, f.path);
      return cmd('sound.play', { path: f.path, key: p.key, loop: !!set.loop && !file, vol: set.vol ?? 1 });
    }
    function playStarredSound(n) {
      const p = starredPads()[n - 1];
      if (p) playPad(p); else toast('Star Soundboard sounds to play them with Ctrl + Shift + a number', { ms: 2600 });
    }
    // how long a sound is (the pad fills up as it plays); found out once per file
    const lens = new Map();
    function lenOf(path) {
      if (lens.has(path)) return lens.get(path);
      lens.set(path, null);
      const a = new Audio(); a.preload = 'metadata';
      a.addEventListener('loadedmetadata', () => lens.set(path, Number.isFinite(a.duration) ? a.duration : null), { once: true });
      a.src = UI.pathToUrl(path);
      return null;
    }
    const playingOf = (key) => {
      const now = Date.now();
      return boardNow().filter((b) => b.key === key).filter((b) => { if (b.loop) return true; const L = lenOf(b.path); return L == null ? now - b.t0 < 4000 : now - b.t0 < L * 1000; }).pop() || null;
    };
    // YL1: a pad on the hotbar carries its key, so the slot plays, loops, lights and stops as the pad does
    const padHot = (p) => ({ kind: 'sound', ref: { pad: p.key, path: p.files[0].path, kind: 'audio', cat: 'sounds' }, label: p.name, icon: 'volume' });
    // (review 14 Dec 2026: the sounds are listed when a panel first opens; a key pressed before that lists them first, or it played the plain file once)
    const playPadKey = (key) => {
      const go = () => { const p = boardPads().find((x) => x.key === key); if (p) playPad(p); return !!p; };
      if (go()) return true;
      if (libAt) return false;
      loadLib(true).then(go);
      return true;
    };
    function soundPad(p, key) {
      const set = padSet()[p.key] || {};
      const el = h('div', { class: `pad ${set.hidden ? 'hid' : ''}`, role: 'button', tabindex: '0', dataset: { key: p.key }, 'aria-label': p.name,
        'data-tip': `${p.name}: ${set.loop ? 'loops until clicked again' : 'plays once'}${p.files.length > 1 ? `, one of ${p.files.length} at random` : ''}${key ? ` (${key.replace(/ /g, ' + ')})` : ''}`,
        onclick: (e) => playPad(p, null, e.shiftKey), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); playPad(p); } } }, // (YL9: Space as Enter)
      h('span', { class: 'pad-fill' }), iconEl(soundIcon(p.name)), h('b', {}, p.name), key ? h('span', { class: 'pad-k' }, key) : null,
      (set.loop || p.files.length > 1) ? h('span', { class: 'pad-tag' }, set.loop ? iconEl('repeat') : null, p.files.length > 1 ? iconEl('arrows-shuffle') : null, p.files.length > 1 ? String(p.files.length) : null) : null,
      h('span', { class: 'pad-more', role: 'button', 'aria-label': `More for ${p.name}`, onclick: (e) => { e.stopPropagation(); openSoundSheet(p, el); } }, iconEl('dots'))); // (YL6: the same as a right-click)
      el.addEventListener('contextmenu', (e) => { e.preventDefault(); openSoundSheet(p, el); });
      return Hotbar.offer(el, padHot(p), { menu: false });
    }
    function tickSounds(box) {
      const step = () => {
        if (!box.isConnected) return;
        const now = Date.now();
        for (const el of box.querySelectorAll('.pad[data-key]')) {
          const b = playingOf(el.dataset.key);
          el.classList.toggle('on', !!b);
          const fill = el.querySelector('.pad-fill');
          let u = 0;
          if (b) { if (b.loop) u = 1; else { const L = lenOf(b.path); u = L ? Math.min(1, (now - b.t0) / (L * 1000)) : 0.5; } }
          fill.style.width = `${u * 100}%`;
        }
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
    function buildSound() {
      loadLib();
      const box = h('div', { class: 'sb-pads' });
      const chips = h('div', { class: 'sb-chips' });
      const search = h('input', { type: 'search', class: 'sb-search', placeholder: 'Search sounds', value: boardQuery, 'aria-label': 'Search sounds', spellcheck: 'false' });
      search.addEventListener('input', () => { boardQuery = search.value; box.dataset.sig = ''; ctx.refreshPop(); });
      c().bind(() => {
        const pads = boardPads(); const set = padSet();
        const q = boardQuery.trim().toLowerCase();
        search.hidden = !boardSearch;
        const folders = [...new Set(pads.map((p) => p.folder))];
        const anyHidden = pads.some((p) => (set[p.key] || {}).hidden);
        if (boardChip !== 'all' && boardChip !== 'starred' && boardChip !== 'hidden' && !folders.includes(boardChip)) boardChip = 'all';
        const sig = JSON.stringify([pads.map((p) => [p.key, p.fav, p.files.length]), set, q, boardChip, boardSearch]);
        if (box.dataset.sig === sig) return;
        box.dataset.sig = sig;
        const chip = (id, label, icon) => h('button', { class: boardChip === id ? 'on' : '', onclick: () => { boardChip = id; box.dataset.sig = ''; ctx.refreshPop(); } }, icon ? iconEl(icon) : null, label);
        chips.replaceChildren(chip('all', 'All'), pads.some((p) => p.fav) ? chip('starred', 'Starred', 'star') : '', ...(folders.length > 1 ? folders.map((f) => chip(f, f)) : []), anyHidden ? chip('hidden', 'Hidden', 'eye-off') : '',
          h('button', { class: boardSearch ? 'on' : '', 'aria-label': 'Find a sound', 'data-tip': 'Find a sound', onclick: () => { boardSearch = !boardSearch; if (!boardSearch) boardQuery = ''; box.dataset.sig = ''; ctx.refreshPop(); if (boardSearch) setTimeout(() => search.focus(), 30); } }, iconEl('search')));
        box.innerHTML = '';
        if (!pads.length) { // YL17: two buttons instead of a folder to find
          box.append(c().hint('No sounds yet.'), c().row(
            c().btn('Add sounds …', 'folder-plus', async () => { const r = await ts.library('import', { cat: 'sounds', folder: 'Audio/SFX' }); if (r && r.error) toast(r.error, { kind: 'error' }); loadLib(true); }, { kind: 'small' }),
            c().btn('Open the folder', 'folder', () => ts.library('open', 'Audio/SFX'), { kind: 'small' })));
          return;
        }
        let show = pads.filter((p) => (boardChip === 'hidden' ? (set[p.key] || {}).hidden : !(set[p.key] || {}).hidden));
        if (q) show = show.filter((p) => p.name.toLowerCase().includes(q) || p.files.some((f) => f.rel.toLowerCase().includes(q)));
        if (boardChip === 'starred') show = show.filter((p) => p.fav).sort((a, b) => { const sk = starredPads().map((x) => x.key); return sk.indexOf(a.key) - sk.indexOf(b.key); });
        else if (boardChip !== 'all' && boardChip !== 'hidden') show = show.filter((p) => p.folder === boardChip);
        if (!show.length) { box.append(c().hint(q ? `Nothing called "${boardQuery}".` : 'Nothing here.')); return; }
        const starred = starredPads();
        const groups = new Map();
        const sk = starred.map((x) => x.key); const byStar = (a, b) => sk.indexOf(a.key) - sk.indexOf(b.key); // (YL33: the Starred group in their number order)
        const st = show.filter((p) => p.fav && boardChip !== 'hidden').sort(byStar);
        if (st.length && boardChip === 'all') groups.set('Starred', st);
        for (const p of show) {
          if (p.fav && boardChip === 'all') continue;
          if (!groups.has(p.folder)) groups.set(p.folder, []);
          groups.get(p.folder).push(p);
        }
        for (const [g, items] of groups) {
          box.append(h('div', { class: 'tok-group' }, g), h('div', { class: 'pads snd' }, ...items.map((p) => { const i = starred.indexOf(p) >= 0 ? starred.findIndex((x) => x.key === p.key) : -1; return soundPad(p, i >= 0 && i < 9 ? `Ctrl Shift ${i + 1}` : null); })));
        }
      });
      tickSounds(box);
      // YL15: while the table is muted the board says so, and the pads look it
      const muted = h('div', { class: 'row os-status sb-muted', hidden: true }, h('span', { class: 'grow hint' }, iconEl('volume-off'), ' Muted'), c().btn('Unmute', 'volume', () => cmd('sound.quiet', { on: false }), { kind: 'small' }));
      c().bind(() => { const q = !!(S().sound && S().sound.quiet); muted.hidden = !q; box.classList.toggle('muted', q); });
      const stopAll = c().btn('Stop the pads', 'player-stop', () => cmd('sound.stop')); // (YL9: it stops the pads only)
      const count = h('span', { class: 'n' }); stopAll.append(count);
      c().bind(() => { const keys = new Set(boardNow().map((b) => b.key)); const n = [...keys].filter((k) => playingOf(k)).length; count.textContent = n ? `${n} playing` : ''; });
      return h('div', { class: 'stack' },
        c().slider({ label: 'Pads and screen effects', def: 0.8, min: 0, max: 1, step: 0.01, get: () => S().settings && S().settings.boardVolume, set: (v) => UI.settingsSoon('boardVolume', { boardVolume: v }), fmt: (v) => `${Math.round(v * 100)}%` }), // (UI audit VI2; YL18: says what it moves; the Volume stays at the top, where it was)
        chips, search, box,
        muted,
        c().row(stopAll)); // (F5: no Refresh: the list follows the folder)
    }
    // a sound pad's sheet (right-click): Once or Loop, its volume, its files, hidden
    let sSheet = null;
    const sOutside = (e) => { if (sSheet && !sSheet.el.contains(e.target)) closeSoundSheet(); };
    const sKey = (e) => { if (e.key === 'Escape' && sSheet) { e.stopPropagation(); closeSoundSheet(); } };
    function closeSoundSheet() { if (sSheet) { sSheet.el.remove(); sSheet = null; document.removeEventListener('pointerdown', sOutside, true); document.removeEventListener('keydown', sKey, true); } }
    function openSoundSheet(p, pad) {
      closeSoundSheet();
      const el = h('div', { class: 'pad-sheet sb-sheet', role: 'dialog', 'aria-label': `${p.name}: how it plays` });
      document.body.append(el);
      sSheet = { el, key: p.key };
      fillSoundSheet();
      const r = pad.getBoundingClientRect(); const sw = el.offsetWidth; const sh = el.offsetHeight;
      // YL9: beside the board, not over its next pads (right of the panel and its tabs, else left of it), and not over the TV's preview
      const box = pad.closest('.fp, #pop'); const b = box ? box.getBoundingClientRect() : r;
      const tabs = box && box.querySelector(':scope > .fp-groups'); const bR = Math.max(b.right, tabs && tabs.offsetWidth ? tabs.getBoundingClientRect().right : 0);
      const tc = document.getElementById('table-ctl'); const q = tc && tc.offsetWidth ? tc.getBoundingClientRect() : null;
      const fits = (x) => x >= 8 && x + sw <= window.innerWidth - 8 && !(q && x < q.right && x + sw > q.left && r.top < q.bottom && r.top + sh > q.top);
      const xs = [bR + 8, b.left - sw - 8, r.right + 8, r.left - sw - 8];
      el.style.left = `${xs.find(fits) ?? Math.max(8, r.left - sw - 8)}px`;
      el.style.top = `${Math.max(8, Math.min(window.innerHeight - sh - 8, r.top))}px`;
      document.addEventListener('pointerdown', sOutside, true);
      document.addEventListener('keydown', sKey, true);
    }
    function fillSoundSheet() {
      if (!sSheet) return;
      const p = boardPads().find((x) => x.key === sSheet.key);
      if (!p) { closeSoundSheet(); return; }
      // (audit 25 Dec 2026, as TV8 in the effects' sheet: what was just clicked is kept until the settings are back with it. On a
      // big campaign they take longer than the 60 ms: the sheet showed the old values, and the next click dropped the first)
      const saved = padSet()[p.key] || {}; const sig = (q) => JSON.stringify([!!q.loop, q.vol ?? 1, !!q.hidden, !!q.star]);
      if (sSheet.pending && sig(saved) === sig(sSheet.pending)) sSheet.pending = null;
      const set = sSheet.pending || saved; if (sSheet.pending) p.fav = !!set.star;
      const sh = sSheet; const put = (patch) => { const next = { ...(sh.pending || set), ...patch }; sh.pending = next; ts.settings({ soundPad: { key: p.key, pad: next } }); setTimeout(fillSoundSheet, 60); };
      const si = starredPads().findIndex((x) => x.key === p.key);
      const vol = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: set.vol ?? 1, 'aria-label': 'Its volume' });
      const out = h('output', {}, `${Math.round((set.vol ?? 1) * 100)}%`);
      vol.addEventListener('input', () => { out.textContent = `${Math.round(Number(vol.value) * 100)}%`; if (boardNow().some((b) => b.key === p.key)) cmd('sound.vol', { key: p.key, vol: Number(vol.value) }); }); // (YL9: a playing pad follows at once)
      vol.addEventListener('change', () => put({ vol: Number(vol.value) }));
      const volKit = UI.rangeKit(vol, out, { fmt: (v) => `${Math.round(v * 100)}%`, label: 'Its volume', def: 1 }); // (YS9, YS15)
      sSheet.el.replaceChildren(
        h('div', { class: 'ps-head' }, iconEl(soundIcon(p.name)), h('b', {}, p.name),
          h('button', { class: `ps-star ${p.fav ? 'on' : ''}`, 'aria-label': p.fav ? `Unstar ${p.name}` : `Star ${p.name}`, 'data-tip': p.fav ? 'Starred: on top, and on Ctrl + Shift + a number' : 'Star it: on top, and on Ctrl + Shift + a number',
            onclick: () => put({ star: !p.fav, at: p.fav ? null : Date.now() }) }, iconEl('star', p.fav ? 'fill' : ''), p.fav && si >= 0 && si < 9 ? `Ctrl Shift ${si + 1}` : null),
          h('button', { class: 'ps-x', 'aria-label': 'Close', 'data-tip': 'Close', 'data-key': 'Esc', onclick: closeSoundSheet }, iconEl('x'))), // (YL9)
        h('div', { class: 'ps-body' },
          h('div', { class: 'ps-row' }, h('label', {}, 'Plays'), h('div', { class: 'seg' },
            h('button', { class: `seg-btn ${set.loop ? '' : 'on'}`, onclick: () => { put({ loop: false }); if (boardNow().some((b) => b.key === p.key && b.loop)) cmd('sound.stopone', { key: p.key }); } }, h('span', {}, 'Once')), // (a loop that plays stops)
            h('button', { class: `seg-btn ${set.loop ? 'on' : ''}`, onclick: () => put({ loop: true }) }, h('span', {}, 'Loop')))),
          h('div', { class: 'ps-vol' }, iconEl('volume'), vol, out, volKit.back),
          p.files.length > 1 ? h('div', { class: 'ps-row' }, h('label', {}, 'One of these, at random'), h('div', { class: 'ps-files' }, ...p.files.map((f) => h('button', { 'data-tip': 'Play this one on the table', onclick: () => playPad(p, f) }, iconEl('player-play'), niceName(f.name))))) : null),
        h('div', { class: 'ps-foot' },
          h('button', { onclick: () => put({ hidden: !set.hidden }) }, iconEl(set.hidden ? 'eye' : 'eye-off'), set.hidden ? 'Show on the board' : 'Hide from the board'),
          h('button', { onclick: () => { Hotbar.add(padHot(p)); closeSoundSheet(); } }, iconEl('plus'), 'Put on the hotbar'))); // (YG37.5)
    }

    // =====================================================================
    // Notes: saved with the campaign as you type; export writes a text file
    // =====================================================================
    const notes = () => (S().campaign && S().campaign.notes) || { text: '', dirty: false };
    // "19:42 · Lower hall · Round 3"
    function stampText() {
      const s = S();
      const d = new Date();
      const parts = [`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`];
      const live = s.table && s.table.liveName;
      if (live) parts.push(live); else if (s.map) parts.push(s.map.name);
      if (s.combat && s.combat.n != null) parts.push(`Round ${s.combat.n}`);
      return `[${parts.join(' · ')}] `;
    }
    function buildNotes() {
      const ta = h('textarea', { class: 'notes-text', placeholder: 'What happened, names, loot, ideas for next time …', 'aria-label': 'Session log', spellcheck: 'true' });
      const status = h('span', { class: 'hint grow notes-status' });
      let timer = 0; let dirty = false;
      let base = notes().text || ''; // (P1: the log as it was when this text was taken; main keeps what was added since)
      const save = async () => {
        clearTimeout(timer); timer = 0;
        if (!dirty) return;
        dirty = false;
        const sent = ta.value;
        const r = await cmd('notes.set', { text: sent, base });
        if (r && r.ok && typeof r.text === 'string') {
          // (YK31.6: main's own lines go into the box only while it is not in use, so Ctrl + Z keeps working; until then
          // main adds them again to each save)
          if (r.text !== sent && document.activeElement === ta) base = sent;
          else { base = r.text; if (r.text !== sent && ta.value === sent) { const a = ta.selectionStart; const b = ta.selectionEnd; ta.value = r.text; ta.setSelectionRange(a, b); } }
        }
      };
      ta.addEventListener('input', () => { dirty = true; status.textContent = 'Saving …'; clearTimeout(timer); timer = setTimeout(save, 500); });
      ta.addEventListener('blur', save);
      // typing here is for the notes, not for the map shortcuts
      ta.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') ta.blur(); });
      let atEnd = true; // (YK31.1: it opens at the end, the newest lines in view)
      c().bind(() => {
        const n = notes();
        if (!dirty && document.activeElement !== ta && ta.value !== n.text) { ta.value = n.text; base = n.text || ''; }
        if (atEnd) { atEnd = false; requestAnimationFrame(() => { const e = ta.value.length; ta.setSelectionRange(e, e); ta.scrollTop = ta.scrollHeight; }); }
        else if (!dirty && document.activeElement !== ta) base = n.text || '';
        if (!dirty && !timer) status.textContent = !n.text ? 'Saved with the campaign as you type' : n.dirty ? 'Saved with the campaign' : 'Saved and exported';
      });
      const stamp = () => {
        const t = stampText();
        const at = ta.selectionStart ?? ta.value.length;
        const before = ta.value.slice(0, at); const after = ta.value.slice(ta.selectionEnd ?? at);
        const lead = before && !before.endsWith('\n') ? '\n' : '';
        ta.focus();
        // (YK31.6: inserted as if typed, so Ctrl + Z still undoes the typing before it)
        if (!document.execCommand || !document.execCommand('insertText', false, lead + t)) { ta.value = before + lead + t + after; const pos = (before + lead + t).length; ta.setSelectionRange(pos, pos); }
        dirty = true; save();
      };
      const exportIt = async () => {
        save();
        const r = await cmd('notes.export');
        if (r && r.ok) toast(`Session log exported to ${r.name}`, { ms: 6000, action: { label: 'Show', run: () => ts.library('reveal', r.file) } });
        else toast((r && r.error) || 'Export failed', { kind: 'error' }); // (YK31.5)
      };
      return h('div', { class: 'stack notes' }, ta,
        c().row(c().btn('Time stamp', 'clock-edit', stamp, { tip: 'Writes the time, the map and the round where the cursor is' }),
          c().btn('Export', 'file-export', exportIt, { tip: 'Writes it into a text file in the campaign\'s Session logs folder' })),
        status,
        c().toggle({ label: 'Ask to export when closing Tablescape', get: () => !S().settings || S().settings.askNotes !== false, set: (v) => ts.settings({ askNotes: v }) }),
        // E4 (open point): from the Handouts panel: what the log writes by itself belongs with the log
        c().toggle({ label: 'Write handouts into the log', get: () => !(S().settings && S().settings.handout && S().settings.handout.log === false), set: (v) => ts.settings({ handout: { log: v } }) }));
    }

    // =====================================================================
    // Handouts: one window (Glinn, 29 Nov 2026), built like Conversation. On top the small TV to lay the handouts out
    // on (what the Handout table was, Beta 3.6: drag one to move it, pull a corner to size it, turn it with the knob;
    // Ctrl + wheel sizes it around the pointer, Shift + wheel turns it; the TV follows while you drag; the one you
    // touch lies on top). Under it one shelf of thumbnails; its groups stand at the window's side, as in Tokens: Ready
    // (this chapter), the Party bag, Shown today (this session) and All (the library's handout folders).
    // A click adds a handout to what lies there or puts it away (22 Dec 2026; it showed it alone), its small button shows
    // only this one, a drag onto the small TV lays it
    // where it is dropped, a drag onto the Party bag group bags it.
    // The Party bag: the handouts the party has (main.js: meta.partyBag), per campaign. The players' phones show it.
    // Before: three windows (the Handouts panel, the Handout table, All handouts) and a phone button on every tile.
    // =====================================================================
    const handList = () => S().handouts || [];
    const handOn = (path) => handList().some((x) => x.path === path);
    const bagList = () => S().partyBag || [];
    const bagOf = (path) => bagList().find((x) => x.path === path) || null;
    const whoOf = (b) => (b.to === 'all' ? 'The party' : b.to.join(', '));
    const layout = (path, patch) => cmd('handout.layout', { path, patch });
    const handToggle = async (it, only) => { const r = await cmd('handout.show', only ? { path: it.path, only: true } : { path: it.path, add: true }); if (r && r.error) toast(r.error, { kind: 'error' }); else if (r && r.undo) toast(r.label, { undo: () => cmd(r.undo.type, r.undo.payload) }); }; // (YK6)
    // what a bag command answers: a word about it, with Undo
    const bagSaid = (r) => { if (r && r.error) toast(r.error, { kind: 'error' }); else if (r && r.ok && r.label && r.same) toast(r.label, { ms: 2000 }); else if (r && r.ok && r.label) toast(r.label, r.undo ? { undo: () => cmd(r.undo.type, r.undo.payload) } : {}); return r; }; // (audit YK15: already there: it says so, briefly)
    const bagIn = (it, to) => cmd('handout.bag', { path: it.path, to: to || 'all' }).then(bagSaid);
    const bagOut = (it) => cmd('handout.unbag', { path: it.path }).then(bagSaid);
    // whose it is: the party, or one character
    function bagMenu(e, it) {
      const b = bagOf(it.path);
      const names = ((S().campaign && S().campaign.party) || []);
      const r = e.currentTarget.getBoundingClientRect();
      openMenu(r.left, r.bottom + 4, [{ header: `${it.name}: who has it` },
        { icon: 'users', label: 'The party', checked: !!b && b.to === 'all', action: () => bagIn(it, 'all') },
        ...names.map((n) => ({ icon: 'user', label: n, checked: !!b && Array.isArray(b.to) && b.to.length === 1 && b.to[0] === n, action: () => bagIn(it, n) })),
        ...(b ? ['-', { icon: 'pencil', label: b.pname ? `Name for the players: ${b.pname} …` : 'Name for the players …', action: async () => { const n = await askText('Name for the players', b.pname || '', { ok: 'Save', placeholder: 'The map of the coast', allowEmpty: true }); if (n != null) bagSaid(await cmd('handout.bagName', { path: it.path, name: n })); } }, // (audit YK11)
          { icon: 'arrow-back-up', label: 'Take it out of the bag', action: () => bagOut(it) }] : [])]);
    }
    const HO_GROUPS = [
      { value: 'ready', label: 'Ready', icon: 'checklist', tip: 'The handouts you ticked for this chapter' },
      { value: 'bag', label: 'Party bag', icon: 'backpack', tip: 'What the party has: the players see it on their phones. Drag a handout here to put it in' },
      { value: 'seen', label: 'Shown today', icon: 'history', tip: 'What lay on the table this session' },
      { value: 'all', label: 'All', icon: 'layout-grid', tip: 'Every handout in your library, by folder' }];
    const HO_GROUP_KEY = 'handoutsGroup'; const HO_W_KEY = 'handoutsW';
    let hoGroup = null; try { hoGroup = localStorage.getItem(HO_GROUP_KEY); } catch {}
    const handDef = () => ({
      id: 'handouts', title: 'Handouts', icon: 'script', build: buildHandouts,
      // (it is wide: the first time it opens beside the table preview, with room for its groups at its side)
      place: (r, el) => ({ x: Math.max(8, r.width - 212 - 24 - el.offsetWidth - 12 - 72), y: 12 }),
      tips: PANEL_TIPS.handouts,
    });
    function buildHandouts() {
      loadLib();
      const stage = h('div', { class: 'hot-stage', tabindex: '0' });
      const empty = h('p', { class: 'hint hot-none' }, 'Nothing on the table.');
      stage.append(empty);
      const world = () => (S().view && S().view.world) || { w: 16, h: 9 };
      let width = 640;
      try { width = Number(localStorage.getItem(HO_W_KEY)) || Number(localStorage.getItem('hotableW')) || 640; } catch {}
      const fitW = () => clamp(width, 380, Math.max(380, window.innerWidth - 200));
      // Beta 3.7: the pictures are cut off at the TV's edge (what you see here is what the players see); the handles
      // of the picked handout lie on a layer of their own and stay inside the picture of the TV, so a handout far
      // bigger than the TV can still be sized and turned.
      const clip = h('div', { class: 'hot-clip' });
      const tools = h('div', { class: 'hot-tools', hidden: true });
      stage.append(clip, tools);
      const SIZE = [0.12, 6]; // (as in main.js)
      const items = new Map(); // path → { el, img, d }
      let act = null; // what the pointer does right now: { kind: 'move' | 'size' | 'turn', it }
      // while dragging the TV follows through small messages (one a frame); letting go saves the layout
      let sendT = 0; let pending = null;
      const live = (path, patch) => { pending = { path, patch }; if (!sendT) sendT = requestAnimationFrame(() => { sendT = 0; const q = pending; pending = null; if (q) cmd('handout.layout', { path: q.path, patch: q.patch, live: true }); }); };
      const commit = (path, patch) => { if (sendT) { cancelAnimationFrame(sendT); sendT = 0; } pending = null; return layout(path, patch); };
      const lay = (d) => ({ x: d.x, y: d.y, size: d.size, rot: d.rot });
      // a handout's size in the picture of the TV, and half of the box it takes up when turned
      function dims(it) {
        const W = stage.clientWidth; const H = stage.clientHeight;
        const L = it.d.size * Math.min(W, H);
        const a = it.md ? it.md.w0 / it.md.h0 : it.img.naturalWidth && it.img.naturalHeight ? it.img.naturalWidth / it.img.naturalHeight : 1;
        const w = a >= 1 ? L : L * a; const hh = a >= 1 ? L / a : L;
        const r = ((it.d.rot || 0) * Math.PI) / 180; const co = Math.cos(r); const si = Math.sin(r);
        return { W, H, w, h: hh, co, si, bx: (Math.abs(w * co) + Math.abs(hh * si)) / 2, by: (Math.abs(w * si) + Math.abs(hh * co)) / 2 };
      }
      // its middle may leave the TV, but a piece of it always stays in sight
      function keepIn(it) {
        const m = dims(it);
        if (!m.W || !m.H) return;
        const sx = Math.min(40, m.bx); const sy = Math.min(40, m.by);
        it.d.x = clamp(it.d.x, (sx - m.bx) / m.W, (m.W + m.bx - sx) / m.W); it.d.y = clamp(it.d.y, (sy - m.by) / m.H, (m.H + m.by - sy) / m.H);
      }
      function placeItem(it) {
        const m = dims(it);
        if (!m.W || !m.H) return;
        const d = it.d;
        if (it.md) it.md.fit(m.w, m.h); else { it.img.style.width = `${m.w}px`; it.img.style.height = `${m.h}px`; }
        it.el.style.left = `${d.x * 100}%`; it.el.style.top = `${d.y * 100}%`;
        it.el.style.transform = `translate(-50%, -50%) rotate(${d.rot || 0}deg)`;
        if (d.path === ui.hoSel) placeTools();
      }
      // the picked handout's corners, knob and ✕: where they are on the handout, but never outside the picture of the TV
      const grips = ['nw', 'ne', 'se', 'sw'].map((g) => h('span', { class: `hot-h ${g}`, dataset: { grip: 'size' } }));
      const knob = h('span', { class: 'hot-turn', dataset: { grip: 'turn' }, 'aria-label': 'Turn it', 'data-tip': 'Drag to turn it' }, iconEl('rotate-clockwise'));
      const xBtn = h('button', { class: 'hot-x', 'aria-label': 'Put it away', 'data-tip': 'Put it away', onpointerdown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); if (ui.hoSel) cmd('handout.hide', { path: ui.hoSel }); } }, iconEl('x'));
      tools.append(...grips, knob, xBtn);
      function placeTools() {
        const it = ui.hoSel ? items.get(ui.hoSel) : null;
        tools.hidden = !it;
        if (!it) return;
        const m = dims(it);
        if (!m.W || !m.H) return;
        const cx = it.d.x * m.W; const cy = it.d.y * m.H;
        const at = (el, ox, oy, pad) => { // (ox, oy: from the handout's middle, in its own turned directions)
          const x = clamp(cx + ox * m.co - oy * m.si, pad, m.W - pad); const y = clamp(cy + ox * m.si + oy * m.co, pad, m.H - pad);
          el.style.left = `${x}px`; el.style.top = `${y}px`;
        };
        const hw = m.w / 2; const hh = m.h / 2;
        at(grips[0], -hw, -hh, 9); at(grips[1], hw, -hh, 9); at(grips[2], hw, hh, 9); at(grips[3], -hw, hh, 9);
        at(knob, 0, -hh - 26, 16);
        at(xBtn, hw + 26, -hh, 15);
      }
      const centre = (it) => { const r = stage.getBoundingClientRect(); return { x: r.left + it.d.x * r.width, y: r.top + it.d.y * r.height, r }; };
      const select = (path) => { ui.hoSel = path; for (const [p, it] of items) it.el.classList.toggle('sel', p === path); placeTools(); drawBar(); };
      // one drag: of the handout itself (move), a corner (size) or the knob (turn, to any angle)
      function begin(e, it, kind, holder) {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        stage.focus({ preventScroll: true });
        const ce = centre(it);
        act = { kind, it, holder, moved: false, dx: e.clientX - ce.x, dy: e.clientY - ce.y, d0: Math.hypot(e.clientX - ce.x, e.clientY - ce.y) || 1, s0: it.d.size,
          a0: Math.atan2(e.clientY - ce.y, e.clientX - ce.x), r0: it.d.rot || 0 };
        holder.setPointerCapture(e.pointerId);
        it.el.classList.add('dragging');
      }
      function drag(e) {
        const g = act;
        if (!g) return;
        const it = g.it; const ce = centre(it);
        if (g.kind === 'move') {
          it.d.x = (e.clientX - g.dx - ce.r.left) / ce.r.width; it.d.y = (e.clientY - g.dy - ce.r.top) / ce.r.height;
        } else if (g.kind === 'size') {
          it.d.size = clamp(g.s0 * (Math.hypot(e.clientX - ce.x, e.clientY - ce.y) / g.d0), SIZE[0], SIZE[1]);
        } else {
          const r = g.r0 + ((Math.atan2(e.clientY - ce.y, e.clientX - ce.x) - g.a0) * 180) / Math.PI;
          it.d.rot = Math.round((((r % 360) + 360) % 360) * 10) / 10; // (freely: the quarter buttons below make it straight)
        }
        keepIn(it);
        g.moved = true;
        placeItem(it); drawBar();
        live(it.d.path, lay(it.d));
      }
      function finish() {
        const g = act;
        if (!g) return;
        act = null;
        g.it.el.classList.remove('dragging');
        if (g.moved) commit(g.it.d.path, lay(g.it.d));
      }
      for (const t of [...grips, knob]) {
        t.addEventListener('pointerdown', (e) => { const it = ui.hoSel ? items.get(ui.hoSel) : null; if (it) begin(e, it, t.dataset.grip, t); });
        t.addEventListener('pointermove', drag);
        t.addEventListener('pointerup', finish);
        t.addEventListener('pointercancel', finish);
      }
      // Ctrl + wheel: bigger or smaller, around the spot under the pointer (to look closely at a part); Shift + wheel:
      // turn; with one of them held the picked handout follows wherever the pointer is (YK19: one rule with Conversation,
      // the plain wheel only scrolls the window and never changes the TV)
      function wheel(it, e) {
        if (!e.ctrlKey && !e.shiftKey) return;
        e.preventDefault(); e.stopPropagation();
        const d = it.d;
        const up = e.deltaY < 0 || e.deltaX < 0;
        if (e.shiftKey) d.rot = (((d.rot || 0) + (up ? -5 : 5)) % 360 + 360) % 360;
        else {
          const next = clamp(d.size * (up ? 1.08 : 1 / 1.08), SIZE[0], SIZE[1]); const k = next / d.size;
          const r = stage.getBoundingClientRect(); const px = (e.clientX - r.left) / r.width; const py = (e.clientY - r.top) / r.height;
          d.x = px + (d.x - px) * k; d.y = py + (d.y - py) * k; d.size = next;
        }
        keepIn(it);
        select(d.path);
        it.wheel = true;
        placeItem(it); drawBar();
        live(d.path, lay(d));
        clearTimeout(it.wheelT);
        it.wheelT = setTimeout(() => { it.wheel = false; commit(d.path, lay(d)); }, 260);
      }
      stage.addEventListener('wheel', (e) => { const it = ui.hoSel ? items.get(ui.hoSel) : null; if (it && (e.ctrlKey || e.shiftKey)) wheel(it, e); }, { passive: false });
      function make(d) {
        // (6 Dec 2026) a text handout: drawn as the TV draws it (MdHandout, the same pages), at this small size
        const md = d.text && typeof MdHandout === 'object' ? MdHandout.make(d) : null;
        const img = md ? null : h('img', { src: d.url, alt: '', draggable: 'false' });
        const el = h('div', { class: `hot-item${md ? ' hot-text' : ''}`, dataset: { path: d.path }, 'data-tip': d.name }, md ? md.el : img);
        const it = { el, img, md, d: { ...d } };
        if (md) md.onLayout = () => { placeItem(it); drawBar(); };
        else img.addEventListener('load', () => placeItem(it));
        el.addEventListener('pointerdown', (e) => {
          if (e.button !== 0) return;
          select(d.path);
          const list = handList();
          if (list.length && list[list.length - 1].path !== d.path) cmd('handout.front', { path: d.path });
          begin(e, it, 'move', el);
        });
        el.addEventListener('pointermove', (e) => { if (act && act.it === it && act.holder === el) drag(e); });
        el.addEventListener('pointerup', finish);
        el.addEventListener('pointercancel', finish);
        el.addEventListener('wheel', (e) => wheel(it, e), { passive: false });
        return it;
      }
      function draw() {
        const list = handList();
        const wd = world();
        stage.style.aspectRatio = `${wd.w} / ${wd.h}`;
        stage.style.width = `${fitW()}px`;
        const keep = new Set(list.map((d) => d.path));
        for (const [p, it] of items) if (!keep.has(p)) { it.el.remove(); items.delete(p); }
        list.forEach((d, i) => {
          let it = items.get(d.path);
          if (!it) { it = make(d); items.set(d.path, it); clip.append(it.el); }
          if (!(act && act.it === it) && !it.wheel) it.d = { ...d }; // (the one in the hand keeps what the hand says)
          if (it.md) it.md.set(d);
          it.el.style.zIndex = String(i + 1);
          placeItem(it);
        });
        if (!list.some((d) => d.path === ui.hoSel)) ui.hoSel = list.length ? list[list.length - 1].path : null;
        for (const [p, it] of items) it.el.classList.toggle('sel', p === ui.hoSel);
        placeTools();
        empty.hidden = list.length > 0;
      }
      // a handout dragged here from the shelf (or the Library) lands where it is dropped
      const dropped = (e) => { let a = null; try { a = JSON.parse(e.dataTransfer.getData('application/x-ts-asset') || 'null'); } catch {} return a && a.path ? a : null; };
      const carries = (e) => [...e.dataTransfer.types].includes('application/x-ts-asset');
      stage.addEventListener('dragover', (e) => { if (carries(e)) { e.preventDefault(); e.stopPropagation(); stage.classList.add('drop-ok'); } });
      stage.addEventListener('dragleave', () => stage.classList.remove('drop-ok'));
      stage.addEventListener('drop', async (e) => {
        stage.classList.remove('drop-ok');
        const a = dropped(e);
        if (!a) return;
        e.preventDefault(); e.stopPropagation();
        const r = stage.getBoundingClientRect();
        const at = { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) };
        const x = handOn(a.path) ? await layout(a.path, at) : await cmd('handout.show', { path: a.path, add: true, at });
        if (x && x.error) toast(x.error, { kind: 'error' });
        ui.hoSel = a.path;
      });
      stage.addEventListener('keydown', (e) => {
        if ((e.key === 'Delete' || e.key === 'Backspace') && ui.hoSel && handOn(ui.hoSel)) { e.preventDefault(); e.stopPropagation(); cmd('handout.hide', { path: ui.hoSel }); return; }
        // (6 Dec 2026) a text's pages: the arrow keys (and Page Up / Page Down) turn the picked one's page
        const it = ui.hoSel ? items.get(ui.hoSel) : null;
        const by = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 }[e.key];
        if (it && it.md && by && !e.shiftKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); pageTo(it, it.md.page + by); return; }
        // (audit YK15) the keyboard: [ and ] pick the one before or after, the arrows move the picked one (a text: with
        // Shift; a picture: Shift moves it further), + and - size it, R turns it a quarter
        const list = handList();
        if ((e.key === '[' || e.key === ']') && list.length) { e.preventDefault(); e.stopPropagation(); const i = list.findIndex((d) => d.path === ui.hoSel); select(list[(i + (e.key === ']' ? 1 : -1) + list.length) % list.length].path); return; }
        if (!it || e.ctrlKey || e.altKey) return;
        const d = it.d;
        const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (mv) { e.preventDefault(); e.stopPropagation(); const k = it.md || !e.shiftKey ? 0.02 : 0.08; layout(d.path, { x: clamp((d.x ?? 0.5) + mv[0] * k, 0, 1), y: clamp((d.y ?? 0.5) + mv[1] * k, 0, 1) }); return; }
        if (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_') { e.preventDefault(); e.stopPropagation(); layout(d.path, { size: Math.round(((d.size || 0.7) + (e.key === '-' || e.key === '_' ? -0.05 : 0.05)) * 100) / 100 }); return; }
        if (e.key === 'r' || e.key === 'R') { e.preventDefault(); e.stopPropagation(); layout(d.path, { rot: Math.round(((d.rot || 0) + (e.shiftKey ? -90 : 90)) / 90) * 90 }); }
      });
      // ---------- the bar above: spreads, how many, clear ----------
      const count = h('span', { class: 'hot-count muted' });
      const spreads = () => S().handoutSpreads || [];
      const say = (r) => { if (r && r.error) toast(r.error, { kind: 'error' }); else if (r && r.label) toast(r.label, r.undo ? { undo: () => cmd(r.undo.type, r.undo.payload) } : {}); }; // (YK6: a spread that swept the table: Undo)
      const saveSpread = async () => {
        const name = await askText('Save this spread', '', { ok: 'Save', placeholder: 'The murder evidence, Maps of the coast …' });
        if (name) say(await cmd('handout.spread.save', { name }));
      };
      const spreadBtn = c().btn('Spreads', 'stack-2', (e) => {
        const r = (e && e.currentTarget ? e.currentTarget : spreadBtn).getBoundingClientRect();
        const all = spreads();
        openMenu(r.left, r.bottom + 4, [{ header: 'Spreads' },
          ...(all.length ? all.map((x) => ({ icon: 'stack-2', label: `${x.name} (${x.count})`, action: async () => say(await cmd('handout.spread.show', { id: x.id })) })) : [{ icon: 'stack-2', label: 'None saved yet', disabled: true }]),
          '-', { icon: 'device-floppy', label: 'Save what lies here …', disabled: !handList().length, action: saveSpread },
          ...(all.length ? ['-', { header: 'Delete' }, ...all.map((x) => ({ icon: 'trash', label: x.name, danger: true, action: () => cmd('handout.spread.remove', { id: x.id }).then((r) => { if (r && r.ok && r.undo) toast(r.label, { undo: () => cmd(r.undo.type, r.undo.payload) }); }) }))] : [])]);
      }, { kind: 'small', tip: 'What lies on the table, each in its place, kept under a name' });
      const clear = c().btn('Clear the table', 'player-stop', () => cmd('handout.hide', {}).then(say), { kind: 'small ghost' }); // (YK6: with Undo)
      // ---------- the bar below: the picked handout ----------
      const bar = h('div', { class: 'hot-bar' });
      // (6 Dec 2026) for a text handout a second row: its three looks (hologram, datapad upright, datapad wide) and, for
      // a long text, its pages (the arrows here, or the arrow keys on the small TV)
      const textBar = h('div', { class: 'ho-textbar idle' }); // (YK28: its room stays, empty, so the shelf below never jumps)
      const LOOK_TIPS = { holo: 'Hologram', up: 'Datapad upright', wide: 'Datapad wide', nomad: 'Datapad nomad' };
      const pageTo = (it, n) => { const pages = it.md.pages; n = clamp(Math.round(n), 0, pages - 1); if (n === it.md.page) return; it.md.set({ ...it.d, page: n }); drawBar(); cmd('handout.page', { path: it.d.path, page: n, pages }); };
      function drawTextBar(it) {
        const sig = it && it.md ? JSON.stringify([it.d.path, it.md.look, it.md.page, it.md.pages, it.md.z, it.md.zoom]) : '';
        if (textBar.dataset.sig === sig) return;
        textBar.dataset.sig = sig;
        textBar.classList.toggle('idle', !sig);
        if (!sig) { textBar.replaceChildren(); return; }
        const d = it.d; const M = it.md;
        const look = (v) => h('button', { class: `ho-look ${v} ${M.look === v ? 'on' : ''}`, dataset: { look: v }, 'aria-label': LOOK_TIPS[v], 'aria-pressed': String(M.look === v), 'data-tip': LOOK_TIPS[v],
          onclick: () => { if (M.look !== v) cmd('handout.look', { path: d.path, look: v }); } });
        const arrow = (by, icon, tip) => h('button', { class: 'icon-btn ho-pg', dataset: { by: String(by) }, 'aria-label': tip, 'data-tip': tip, disabled: by < 0 ? M.page <= 0 : M.page >= M.pages - 1, onclick: () => pageTo(it, M.page + by) }, iconEl(icon));
        const size = (z) => cmd('handout.textSize', { path: d.path, size: z });
        const step = (by, label, tip) => h('button', { class: 'icon-btn', dataset: { z: String(by) }, 'aria-label': tip, 'data-tip': tip, disabled: by < 0 ? M.z <= 0.5 : M.z >= 2, onclick: () => size(clamp(Math.round((M.z + by * 0.1) * 10) / 10, 0.5, 2)) }, label);
        textBar.replaceChildren(...[h('div', { class: 'ho-looks' }, ...MdHandout.LOOKS.map(look)),
          h('div', { class: 'ho-size', role: 'group', 'aria-label': 'Text size' }, step(-1, 'A−', 'Smaller text'),
            h('button', { class: `ho-z${M.zoom ? ' set' : ''}`, 'aria-label': 'Text size', 'data-tip': M.zoom ? 'Text size. Click: as big as it fits again' : 'Text size: as big as it fits', onclick: () => { if (M.zoom) size(null); } }, M.zoom ? `${Math.round(M.z * 100)}%` : 'Auto'),
            step(1, 'A+', 'Bigger text')),
          M.pages > 1 ? h('div', { class: 'ho-pages' }, arrow(-1, 'chevron-left', 'Page back'), h('span', { class: 'muted hot-num' }, `${M.page + 1} / ${M.pages}`), arrow(1, 'chevron-right', 'Next page')) : null].filter(Boolean));
      }
      function drawBar() {
        const it = ui.hoSel ? items.get(ui.hoSel) : null;
        drawTextBar(it);
        const b = it ? bagOf(it.d.path) : null;
        const sig = it ? JSON.stringify([it.d.path, Math.round(it.d.size * 100), Math.round(it.d.rot || 0), b && b.to]) : '';
        if (bar.dataset.sig === sig) return;
        bar.dataset.sig = sig;
        if (!it) { bar.replaceChildren(); return; }
        const d = it.d;
        const turn = (by, icon, tip) => h('button', { class: 'icon-btn', 'aria-label': tip, 'data-tip': tip, onclick: () => layout(d.path, { rot: Math.round(((d.rot || 0) + by) / 90) * 90 }) }, iconEl(icon));
        bar.replaceChildren(
          h('b', { class: 'grow ellipsis' }, d.name),
          h('span', { class: 'muted hot-num' }, `${Math.round(d.size * 100)}%`), h('span', { class: 'muted hot-num' }, `${Math.round(d.rot || 0)}°`),
          turn(-90, 'rotate', 'Turn it a quarter to the left'), turn(90, 'rotate-clockwise', 'Turn it a quarter to the right'),
          // (audit YK15) As it came: its size, place and turn back as a handout first comes
          h('button', { class: 'icon-btn ho-reset', 'aria-label': 'As it came', 'data-tip': 'As it came: tossed on the table as at first', onclick: () => layout(d.path, { reset: true }) }, iconEl('arrow-back-up')),
          // (in the place of the phone button) into the Party bag for the party at once; in it: whose it is, or out again
          h('button', { class: `btn small ho-inbag ${b ? 'on' : ''}`, 'data-tip': b ? 'In the party bag: click to say who has it, or to take it out' : 'The party has it now: it goes into the Party bag (the players see it on their phones)',
            onclick: (e) => (bagOf(d.path) ? bagMenu(e, d) : bagIn(d)) }, iconEl('backpack'), h('span', {}, b ? `In the bag · ${whoOf(b)}` : 'Into the bag')),
          c().btn('Put it away', 'player-stop', () => cmd('handout.hide', { path: d.path }), { kind: 'small' })); // (audit YK14: a plain button)
      }
      // ---------- the corner that sizes the window: the small TV grows, the thumbnails keep their size ----------
      const grip = h('span', { class: 'hot-grip', 'data-tip': 'Drag to make the small TV bigger or smaller' }, iconEl('arrows-diagonal'));
      grip.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        const x0 = e.clientX; const w0 = fitW();
        grip.setPointerCapture(e.pointerId);
        const move = (ev) => { width = clamp(w0 + (ev.clientX - x0), 380, Math.max(380, window.innerWidth - 60)); stage.style.width = `${fitW()}px`; shelf.style.width = stage.style.width; for (const it of items.values()) placeItem(it); placeTools(); };
        const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up); try { localStorage.setItem(HO_W_KEY, String(Math.round(width))); } catch {} };
        grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
      });
      // ---------- the shelf: one group of thumbnails at a time ----------
      const head = h('div', { class: 'tok-group' });
      const row = h('div', { class: 'ho-row' });
      const groupOf = () => (HO_GROUPS.some((g) => g.value === hoGroup) ? hoGroup : 'ready');
      const listOf = (g) => {
        const ch = ctx.ready.chapter();
        return g === 'ready' ? (ch ? ctx.ready.list('handouts') : []) : g === 'bag' ? bagList() : g === 'seen' ? (S().handoutSeen || []) : lib.filter((x) => x.cat === 'handouts');
      };
      // (opened afresh: the first group that has something, so the shelf is never empty where another group has some)
      if (!HO_GROUPS.some((g) => g.value === hoGroup) || (hoGroup !== 'all' && !listOf(hoGroup).length)) hoGroup = (['ready', 'bag', 'seen'].find((g) => listOf(g).length)) || 'all';
      const setGroup = (v) => { hoGroup = v; try { localStorage.setItem(HO_GROUP_KEY, v); } catch {} row.dataset.sig = ''; paintShelf(); };
      const asset = (it) => JSON.stringify({ path: it.path, name: it.name, cat: 'handouts', kind: it.kind || 'image' });
      const onlyBtn = (it) => h('button', { class: 'icon-btn ho-only', 'aria-label': `Show only ${it.name}`, 'data-tip': 'Show only this one', onclick: (e) => { e.stopPropagation(); handToggle(it, true); } }, iconEl('focus-2'));
      const others = (path) => handList().some((x) => x.path !== path);
      const tile = (it, g) => {
        const on = handOn(it.path); const b = bagOf(it.path);
        const gone = () => toast(g === 'bag' ? `${it.name} is no longer in the library: ✕ takes it out of the bag` : `${it.name} is no longer in the library: ✕ takes it off the Ready list`, { ms: 3500 });
        const use = () => (it.missing ? gone() : handToggle(it));
        const tip = it.missing ? `${it.name} is missing`
          : g === 'bag' ? `${it.name} · ${whoOf(it)}${it.ch ? ` · found in ${it.ch}` : ''}. ${on ? 'Click to put it away' : 'Click: on the table again, as it lay'}`
            : on ? `${it.name}: click to put it away` : `${it.name}: click to show it`;
        const el = h('div', { class: `talk-pick ho-tile ${on ? 'on' : ''} ${it.missing ? 'missing' : ''} ${g === 'bag' ? 'bagged' : ''}`, dataset: { flash: it.path, path: it.path }, role: 'button', tabindex: '0', 'data-tip': tip,
          onclick: use, onkeydown: (e) => { if (e.key === 'Enter') use(); } },
        ...[h('span', { class: 'talk-thumb' }, it.missing ? iconEl('alert-triangle') : Thumbs.img(it.path, it.kind || 'image', it.thumb)),
          h('span', { class: 'talk-name' }, it.name),
          g === 'bag' ? h('button', { class: `ho-who ${it.to === 'all' ? '' : 'one'}`, 'aria-label': `Who has ${it.name}`, 'data-tip': 'Who has it: the party or one character', onkeydown: (e) => e.stopPropagation(),
            onclick: (e) => { e.stopPropagation(); bagMenu(e, it); } }, iconEl(it.to === 'all' ? 'users' : 'user'), h('span', {}, whoOf(it))) : null,
          on ? h('b', { class: 'talk-badge' }, 'On') : null,
          !it.missing && others(it.path) ? onlyBtn(it) : null,
          g === 'seen' && !it.missing ? h('button', { class: `icon-btn ho-bag ${b ? 'on' : ''}`, 'aria-label': b ? `${it.name} is in the party bag` : `${it.name} into the party bag`, 'data-tip': b ? `In the party bag: ${whoOf(b)}` : 'Into the party bag',
            onclick: (e) => { e.stopPropagation(); if (b) bagMenu(e, it); else bagIn(it); } }, iconEl('backpack')) : null,
          g === 'ready' ? h('button', { class: 'icon-btn ready-x', 'aria-label': `Take ${it.name} off the Ready list`, 'data-tip': 'Take it off the Ready list', onclick: (e) => { e.stopPropagation(); ctx.ready.remove('handouts', it.path); } }, iconEl('x')) : null,
          g === 'bag' ? h('button', { class: 'icon-btn ready-x ho-out', 'aria-label': `Take ${it.name} out of the bag`, 'data-tip': 'Out of the bag', onclick: (e) => { e.stopPropagation(); bagOut(it); } }, iconEl('x')) : null].filter(Boolean));
        if (it.missing) return el;
        Hotbar.offer(el, { kind: 'handout', label: it.name, ref: { path: it.path, kind: it.kind || 'image', cat: 'handouts' } });
        el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('application/x-ts-asset', asset(it)); }); // (onto the small TV, or onto the Party bag group)
        return el;
      };
      // All: the library's handout folders, a search, From this PC (the list that was a window of its own)
      const NONE = [];
      const allEl = PickList.build({
        bind: c().bind,
        items: () => (groupOf() === 'all' ? lib.filter((x) => x.cat === 'handouts') : NONE),
        pathOf: PickList.pathOf, shortName: PickList.shortName, rootLabel: 'Handouts', memKey: 'handouts',
        shelves: [{ id: 'fav', label: 'Starred', icon: 'star', has: (it) => !!it.fav }],
        pick: (it) => handToggle(it),
        state: (it) => ({ on: handOn(it.path), badge: handOn(it.path) ? 'On' : null, tip: handOn(it.path) ? `${it.name}: on the table. Click to put it away` : `${it.name}: click to show it` }),
        extra: (it) => (others(it.path) ? onlyBtn(it) : null), extraSig: () => handList().map((x) => x.path).join('|'),
        ready: { chapter: () => ctx.ready.chapter(), has: (p) => ctx.ready.list('handouts').some((x) => x.path === p), toggle: (it, on) => (on ? ctx.ready.add('handouts', [{ path: it.path, name: it.name }]) : ctx.ready.remove('handouts', it.path)) },
        dragCat: 'handouts',
        empty: 'No handouts yet: Add from PC brings pictures in.',
        foot: [c().btn('Add from PC', 'folder-plus', async () => { const r = await ts.library('import', { cat: 'handouts' }); if (r && r.ok) { loadLib(true); toast(`${r.items.length} handout${r.items.length === 1 ? '' : 's'} added`, { ms: 2000 }); } else if (r && r.error) toast(r.error, { kind: 'error' }); }, { kind: 'small' }), // (audit YK15: a failure says so)
          c().btn('Library folder', 'folder', () => ts.library('open'), { kind: 'small ghost' })],
      });
      allEl.classList.add('ho-all');
      for (const el of [row, allEl.querySelector('.pl-grid')]) el.addEventListener('wheel', sideWheel, { passive: false }); // (every group is one row: the wheel scrolls it sideways)
      const shelf = h('div', { class: 'ho-shelf' }, head, row, allEl);
      function paintShelf() {
        const g = groupOf(); const ch = ctx.ready.chapter();
        const list = g === 'all' ? NONE : listOf(g);
        const sig = JSON.stringify([g, ch && ch.id, ch && ch.name, list.map((x) => [x.path, !!x.missing, x.to || null]), handList().map((x) => x.path), bagList().map((x) => [x.path, x.to]), g === 'all' ? lib.length : 0]);
        if (row.dataset.sig === sig) return;
        row.dataset.sig = sig;
        allEl.hidden = g !== 'all'; row.hidden = g === 'all';
        const title = g === 'ready' ? (ch ? `Ready · ${ch.name}` : 'Ready') : g === 'bag' ? (list.length ? `Party bag · ${list.length}` : 'Party bag') : g === 'seen' ? 'Shown today' : 'All handouts';
        head.replaceChildren(h('span', { class: 'grow ellipsis' }, title),
          ...[g === 'ready' && list.length ? h('button', { class: 'tg-clear', 'data-tip': 'Empty this chapter\'s Ready list', onclick: () => ctx.ready.clear('handouts') }, 'Clear') : null].filter(Boolean));
        row.classList.toggle('ready-row', g === 'ready');
        if (g === 'all') { row.replaceChildren(); return; }
        if (!list.length) { row.replaceChildren(h('p', { class: 'hint ho-empty' }, g === 'ready' ? 'Nothing ready yet: tick handouts in All.' : g === 'bag' ? 'The bag is empty. Into the bag under the small TV puts the picked handout in.' : 'Nothing shown yet today.')); return; }
        row.replaceChildren(...list.slice(0, 200).map((it) => tile(it, g)));
      }
      // a handout dropped on the shelf: onto this chapter's Ready list, or into the bag, whichever is open
      row.addEventListener('dragover', (e) => { const g = groupOf(); if ((g === 'ready' || g === 'bag') && carries(e)) { e.preventDefault(); e.stopPropagation(); row.classList.add('drop-ok'); } });
      row.addEventListener('dragleave', () => row.classList.remove('drop-ok'));
      row.addEventListener('drop', (e) => { row.classList.remove('drop-ok'); const g = groupOf(); const a = dropped(e); if (!a || (g !== 'ready' && g !== 'bag')) return; e.preventDefault(); e.stopPropagation(); if (g === 'bag') { const b = bagOf(a.path); if (!b) bagIn(a); else toast(`${b.name || a.name} is in the party bag`, { ms: 2000 }); } else ctx.ready.add('handouts', [{ path: a.path, name: a.name }]); });
      // the groups, at the window's side (as in Tokens). A handout dragged onto the Party bag group goes into the bag
      const tabs = c().sideTabs(HO_GROUPS, groupOf, setGroup, { groups: true, cls: 'pop-groups fp-groups ho-tabs', label: 'Handouts' });
      const bagTab = tabs.querySelector('[data-v="bag"]');
      bagTab.addEventListener('dragover', (e) => { if (carries(e)) { e.preventDefault(); e.stopPropagation(); bagTab.classList.add('drop-ok'); } });
      bagTab.addEventListener('dragleave', () => bagTab.classList.remove('drop-ok'));
      bagTab.addEventListener('drop', (e) => { bagTab.classList.remove('drop-ok'); const a = dropped(e); if (!a) return; e.preventDefault(); e.stopPropagation(); bagIn(a); });
      const root = h('div', { class: 'hot ho-win stack' },
        h('div', { class: 'hot-top' }, spreadBtn, h('span', { class: 'grow' }), count, clear),
        stage, bar, textBar, shelf, grip);
      const side = hangTabs(root, tabs);
      c().bind(() => {
        draw(); drawBar(); paintShelf();
        shelf.style.width = stage.style.width;
        const n = handList().length;
        count.textContent = `${n} of ${S().handoutMax || 10}`;
        count.hidden = !n; stage.classList.toggle('live', n > 0); // (YK7: no count at 0; the green live frame, as in Conversation)
        clear.hidden = !n;
        side();
      });
      return root;
    }

    // Break
    // =====================================================================
    function buildBreak() {
      ui.brkMin = ui.brkMin || 10;
      const setup = h('div', { class: 'stack' });
      const live = h('div', { class: 'stack' });
      const chips = h('div', { class: 'chips' }, ...[5, 10, 15, 20, 30].map((m) => h('button', { class: 'chip', dataset: { v: String(m) }, onclick: () => { ui.brkMin = m; ctx.refreshPop(); } }, `${m} min`)));
      c().bind(() => { for (const b of chips.children) b.classList.toggle('on', Number(b.dataset.v) === ui.brkMin); });
      setup.append(chips,
        c().btn('Start the break', 'coffee', () => cmd('break.start', { minutes: ui.brkMin }), { kind: 'primary wide' }));
      const big = h('div', { class: 'timer-big' });
      live.append(big, c().row(c().btn('+5 min', null, () => cmd('break.start', { minutes: Math.ceil(Math.max(0, S().brk.endsAt - Date.now()) / 60000) + 5 })), c().btn('End the break', 'player-stop', () => cmd('break.end'), { kind: 'danger' })));
      const paint = () => {
        const b = S().brk;
        setup.hidden = !!b; live.hidden = !b;
        if (b) { const s = Math.ceil(Math.max(0, b.endsAt - Date.now()) / 1000); big.textContent = s > 0 ? Countdown.clock(s) : 'Time!'; }
      };
      c().bind(paint);
      return h('div', { class: 'stack' }, setup, live);
    }

    // =====================================================================
    // Initiative: one list to prepare the fight and to run it (main.js keeps it, see initInfo)
    // =====================================================================
    // (5 Dec 2026: the ruleset's list, fx-data.js; Pathfinder's valued ones (Clumsy 1 … 4) count up with each click on the chip, then go)
    const rulesId = () => (S().settings && S().settings.rules) || 'dnd2014';
    const CONDITIONS = () => FXDATA.condsFor(rulesId());
    const condNext = (t) => { const { name, value } = FXDATA.condParts(t); return FXDATA.condValued(rulesId(), name) && (value || 1) < FXDATA.COND_MAX ? `${name} ${(value || 1) + 1}` : null; };
    const condLower = (t) => { const { name, value } = FXDATA.condParts(t); return FXDATA.condValued(rulesId(), name) ? ((value || 1) > 1 ? `${name} ${(value || 1) - 1}` : null) : undefined; }; // (audit YJ12: Shift + click one lower; null: 1 goes off; undefined: no value)
    // one grid for the whole list (the rows are subgrids): the names column is as wide as the longest name, the pop-up as wide as its columns
    const COL_W = { hp: '86px', ac: '44px', cond: 'fit-content(260px)', notes: '150px', num: '54px', text: '120px' };
    const COL_ICON = { hp: 'heart', ac: 'shield', cond: 'tags', notes: 'note', num: 'hash', text: 'typography' };
    const COL_PRESETS = [
      { kind: 'hp', label: 'HP', tip: 'Hit points: type 12, 12/20, -7 or +5' },
      { kind: 'ac', get label() { return RL().card.ac; }, get tip() { return RL().card.acTip; } },
      { kind: 'cond', label: 'Conditions', get tip() { return `${CONDITIONS().filter((c) => !FXDATA.condBuff(rulesId(), c)).slice(0, 3).join(', ')} … as little tags`; } }, // (audit YJ32: this game's own; 14 Dec 2026: its debuffs, as before the buffs came)
      { kind: 'notes', label: 'Notes', tip: 'A short note per fighter' },
      { kind: 'num', label: 'Your own number …', tip: 'A number column with your name for it (slots, charges, legendary actions …)' },
      { kind: 'text', label: 'Your own text …', tip: 'A text column with your name for it' },
    ];
    const baseOf = (n) => String(n).replace(/\s*\d+$/, '').trim() || String(n);
    // (Glinn 25 Dec 2026: a comma counts as a dot; "12,5" counted as empty, and the number that was there was gone. notNum: something typed that is no number: what was there stays)
    const numOrNull = (v) => { const t = String(v ?? '').trim().replace(',', '.'); return t === '' || !Number.isFinite(Number(t)) ? null : Math.round(Number(t)); };
    const turnOrNull = (v) => (numOrNull(v) == null ? null : Math.round(Number(String(v).trim().replace(',', '.')) * 10) / 10); // (Glinn 26 Dec 2026: 12.5 stays, between 12 and 13)
    const notNum = (v) => String(v ?? '').trim() !== '' && numOrNull(v) == null;
    const sgn = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '+0');
    let iniFocus = null; // after the list redraws, this field gets the keyboard: { f, value?, pos? }

    function buildInit() {
      const box = h('div', { class: 'ini' });
      let sig = '';
      let asking = false;
      c().bind(() => {
        const s = S();
        if (!s.init && !asking) { asking = true; cmd('init.prepare', {}).finally(() => { asking = false; }); }
        const I = s.init;
        const nsig = JSON.stringify([I, s.combat && s.combat.n, (s.campaign && s.campaign.away) || []]);
        if (nsig === sig) return;
        sig = nsig;
        // a field being typed in keeps the keyboard and what was typed
        const a = document.activeElement;
        // (UI audit VB2: what was selected stays selected. Enter in the HP column moves on to the next fighter with its text
        // selected; drawn again with only a caret, "-5" was typed in front of "12/20" and that fighter got −99 HP)
        if (!iniFocus && a && box.contains(a) && a.dataset.f) iniFocus = { f: a.dataset.f, value: a.value !== a.defaultValue ? a.value : undefined, pos: a.selectionStart, end: a.selectionEnd };
        const was = iniPlaces(box); // (YI10: where each row stood, so it can glide to its new place)
        box.innerHTML = '';
        if (!I) { box.append(UI.loader('Getting the fighters …')); return; }
        renderInit(box, I, s);
        iniGlide(box, was);
        if (iniFocus) {
          const f = box.querySelector(`[data-f="${CSS.escape(iniFocus.f)}"]`);
          if (f) {
            if (iniFocus.value !== undefined) f.value = iniFocus.value;
            f.focus();
            try { if (iniFocus.pos != null) f.setSelectionRange(iniFocus.pos, iniFocus.end ?? iniFocus.pos); else f.select(); } catch {}
          }
          iniFocus = null;
        }
      });
      return box;
    }

    // YI10: rows glide to their new place (about 200 ms) and the turn highlight fades across, instead of jumping in one frame
    const iniKey = (r) => (r.dataset.gid ? `g:${r.dataset.gid}` : r.dataset.id);
    function iniPlaces(box) {
      const m = new Map();
      for (const r of box.querySelectorAll('.ini-row[data-id], .ini-row[data-gid]')) m.set(iniKey(r), { top: r.getBoundingClientRect().top, cur: r.classList.contains('cur') });
      return m;
    }
    function iniGlide(box, was) {
      if (!was.size || !box.isConnected || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const lit = box.querySelector('.ini-row.cur'); const look = (el) => { const cs = getComputedStyle(el); return { backgroundColor: cs.backgroundColor, borderColor: cs.borderTopColor }; };
      const on = lit && look(lit);
      for (const r of box.querySelectorAll('.ini-row[data-id], .ini-row[data-gid]')) {
        const o = was.get(iniKey(r));
        if (!o) continue;
        const dy = o.top - r.getBoundingClientRect().top;
        if (Math.abs(dy) > 1) r.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 200, easing: 'ease-out' });
        const cur = r.classList.contains('cur');
        if (cur !== o.cur && on) { const now = look(r); r.animate(cur ? [{ backgroundColor: 'transparent', borderColor: 'transparent' }, now] : [on, now], { duration: 220, easing: 'ease-out' }); }
      }
    }
    // YI1, YI7: a turn-order step's toast; its Undo takes back that step and nothing else (an outdated one says so)
    const iniUndo = (r, ms) => { if (r && r.ok && r.undo) toast(r.label, { ms, undo: () => cmd(r.undo.type, r.undo.payload).then((x) => { if (x && !x.ok && x.error) toast(x.error); }) }); return r; };
    function renderInit(box, I, s) {
      const byId = new Map(I.entries.map((e) => [e.id, e]));
      const curIds = I.cur >= 0 && I.units[I.cur] ? new Set(I.units[I.cur].ids) : new Set();
      const tpl = ['20px', 'fit-content(240px)', '82px', ...I.cols.map((col) => COL_W[col.kind]), '26px', 'minmax(0, 1fr)'].join(' '); // the last one only takes what's left over
      const missing = I.entries.filter((e) => e.init == null).length;
      const npcMissing = I.entries.filter((e) => !e.pc && e.init == null).length;

      // ---- top: preparing / the fight ----
      // (Prototype 7) one button: Options → Initiative has the TV, the round, sorting and the phones
      const opts = h('button', { class: 'icon-btn', 'aria-label': 'Initiative settings', 'data-tip': 'Campaign settings: on the table or hidden, what it shows, the round', onclick: () => App.openOptions('init') }, iconEl('settings'));
      const hid = I.show ? null : h('small', { class: 'ini-offtv', 'data-tip': 'The players don\'t see the turn order (Campaign settings → Initiative)' }, iconEl('eye-off'), 'not on the table');
      let top;
      if (!I.running) {
        top = h('div', { class: 'ini-top' },
          h('span', { class: 'grow ini-status' }, h('b', {}, 'Getting ready'), missing ? h('small', {}, ' · ', h('button', { class: 'link-btn ini-missing', 'data-tip': 'To the first one without a number', onclick: () => { const f = [...document.querySelectorAll('.fp[data-id="init"] .ini-num')].find((x) => x.value === ''); if (f) { f.focus(); f.scrollIntoView({ block: 'nearest' }); } } }, `${missing} without a number`)) : h('small', {}, ` · ${I.entries.length} in the list`), I.offTv && I.mapName ? h('small', { class: 'ini-map' }, ` · ${I.mapName}`) : null), // (YI9: prepared on a map not on the TV: its name)
          hid, opts,
          c().btn('Start the fight', 'swords', () => ctx.startFight(), { kind: 'primary', tip: 'Round 1 begins with the first in the list' })); // (D4: asks to roll enemies without a number, gm-play.js)
      } else {
        const u = I.units[I.cur];
        top = h('div', { class: 'ini-top run' },
          h('span', { class: 'ini-round' }, h('small', {}, 'Round'), h('b', {}, String((s.combat && s.combat.n) || 1))),
          I.offTv && I.mapName ? h('small', { class: 'ini-map ini-map-run', 'data-tip': 'The fight is on this map, not the one on the TV' }, `on ${I.mapName}`) : null, // (YI19.5)
          h('span', { class: 'grow ellipsis ini-now' }, u ? u.name : ''),
          hid, opts,
          h('button', { class: 'btn', 'aria-label': 'Back one turn', 'data-tip': 'Back one turn', onclick: () => ctx.Tools.prevTurn() }, iconEl('player-skip-back')), // (YI19.2: it has a name; YI35.3: on the first turn it stays and says so)
          c().btn('Next', 'player-track-next', () => ctx.nextTurn(), { kind: 'primary', key: 'Enter', tip: 'Next turn. After the last one a new round starts' }),
          h('button', { class: 'icon-btn danger ini-end', 'aria-label': 'End the fight', 'data-tip': 'End the fight (it can be brought back)', onclick: () => ctx.Tools.endFight() }, iconEl('player-stop'))); // (YI2: apart from Next, in red; YI30: offers to clear the areas)
      }

      // ---- toolbar ----
      const rollAll = c().btn('Roll enemies', 'dice', () => cmd('init.roll', {}).then((r) => { if (r && !r.ok && r.error) toast(r.error); else { if (r && r.ids) glowRolled(r.ids); iniUndo(r); } }), { kind: 'small', tip: `d${RL().turn.die} + bonus for every enemy without a number (a group rolls once)` });
      rollAll.disabled = !npcMissing;
      const sortBtn = c().btn('Sort', 'sort-descending', () => cmd('init.sort').then((r) => iniUndo(r)), { kind: 'small', tip: RL().turn.tie === 'foe' ? 'Highest first. Ties: enemies before players, then the higher bonus' : 'Highest first. Ties: the higher bonus, then the players' });
      const tools = h('div', { class: 'ini-tools' },
        c().btn('Enemy', 'plus', () => enemyDialog(), { kind: 'small', tip: `Enemies without a token: name, how many, bonus, ${RL().card.ac} and HP` }),
        playerBtn(I),
        rollAll, sortBtn,
        h('span', { class: 'grow' }),
        c().btn('Column', 'column-insert-right', (e) => { const r = e.currentTarget.getBoundingClientRect(); colAddMenu(I, r.left, r.bottom + 4); }, { kind: 'small ghost', tip: `HP, ${RL().card.ac}, conditions, notes or your own` }));

      // ---- the list ----
      const table = h('div', { class: 'ini-table', role: 'list', style: `grid-template-columns:${tpl}` });
      const head = h('div', { class: 'ini-row ini-head' },
        h('span'), h('span', {}, 'Name'), h('span', { class: 'ini-c' }, 'Init'),
        ...I.cols.map((col) => h('button', { class: 'ini-colhead', 'data-tip': `${col.name}: click to rename, move or remove`, onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); colMenu(I, col, r.left, r.bottom + 4); } }, iconEl(COL_ICON[col.kind]), h('span', { class: 'ellipsis' }, col.name))),
        h('span'));
      table.append(head);
      for (const u of I.units) {
        const list = u.ids.map((id) => byId.get(id)).filter(Boolean);
        if (u.gid) {
          table.append(groupBar(I, u, list, tpl, curIds.has(list[0].id)));
          for (const e of list) table.append(entryRow(I, e, tpl, curIds.has(e.id), true));
        } else table.append(entryRow(I, list[0], tpl, curIds.has(list[0].id), false));
      }
      if (!I.entries.length) table.append(h('div', { class: 'ini-empty' }, c().btn('Enemy', 'plus', () => enemyDialog(), { kind: 'small' }), playerBtn(I))); // (YI19.4: two buttons, not a sentence)

      // ---- under the list ----
      const foot = h('div', { class: 'ini-foot' });
      if (I.fresh && I.fresh.length) {
        foot.append(h('div', { class: 'ini-note' }, iconEl('user-plus'), h('span', { class: 'grow ellipsis' }, `New on the map: ${I.fresh.map((t) => t.name).join(', ')}`),
          h('button', { class: 'link-btn', onclick: () => cmd('init.addTokens', {}) }, I.fresh.length > 1 ? 'Add them' : 'Add')));
      }
      const down = I.entries.filter((e) => !e.pc && e.down).length;
      if (down) foot.append(h('div', { class: 'ini-note' }, iconEl('skull'), h('span', { class: 'grow' }, `${down} defeated`),
        h('button', { class: 'link-btn', onclick: () => cmd('init.remove', { defeated: true }).then((r) => iniUndo(r)) }, 'Remove the defeated')));

      if (!I.running && I.entries.length) foot.append(h('div', { class: 'ini-note quiet' }, h('span', { class: 'grow' }), h('button', { class: 'link-btn', 'data-tip': 'Empties the list; players and this map\'s tokens come back fresh', onclick: () => cmd('init.clear').then((r) => iniUndo(r)) }, 'Start over')));
      box.append(top, tools, table);
      if (foot.children.length) box.append(foot);
    }

    // ---- one fighter ----
    function entryRow(I, e, tpl, cur, member) {
      const row = h('div', { class: `ini-row ${cur ? 'cur' : ''} ${e.pc ? 'pc' : ''} ${e.hidden ? 'hid' : ''} ${e.down ? 'down' : ''} ${member ? 'member' : ''}`, role: 'listitem', dataset: { id: e.id, group: e.group || '' } });
      const grip = h('span', { class: 'ini-grip', 'aria-label': `Move ${e.name}`, 'data-tip': 'Drag to change the order' }, iconEl('grip-vertical'));
      grip.addEventListener('pointerdown', (ev) => dragRow(ev, { id: e.id }, row));
      const icon = e.down ? (e.pc ? 'heart-broken' : 'skull') : e.pc ? 'user-check' : 'user';
      const name = h('button', { class: 'ini-name', 'data-tip': e.down && e.pc && RL().card.ds ? `${e.name} is at 0 HP: death saves on their turn` : e.down && e.pc ? `${e.name} is at 0 HP` : `${e.name}: click for more`, onclick: (ev) => { const r = ev.currentTarget.getBoundingClientRect(); entryMenu(I, e, r.left, r.bottom + 4); } },
        iconEl(icon, `ini-ico ${icon}`), h('span', { class: 'ellipsis' }, e.name), e.hidden ? iconEl('eye-off', 'ini-hid') : null);
      const cells = [grip, name, member ? h('span', { class: 'ini-c ini-shared', 'data-tip': 'The group shares one initiative' }, '·') : initCell(I, e, null)];
      for (const col of I.cols) cells.push(colCell(I, e, col));
      cells.push(h('button', { class: 'icon-btn ini-x', 'aria-label': `Take ${e.name} out`, 'data-tip': 'Take out of the turn order', onclick: () => cmd('init.remove', { id: e.id }).then((r) => iniUndo(r)) }, iconEl('x')));
      row.append(...cells);
      return row;
    }
    // a group: one bar with the shared initiative, the members below it
    function groupBar(I, u, list, tpl, cur) {
      const lead = list[0];
      const row = h('div', { class: `ini-row ini-gbar ${cur ? 'cur' : ''} ${u.out ? 'down' : ''}`, dataset: { gid: u.gid } });
      const grip = h('span', { class: 'ini-grip', 'aria-label': `Move ${u.name}`, 'data-tip': 'Drag to move the whole group' }, iconEl('grip-vertical'));
      grip.addEventListener('pointerdown', (ev) => dragRow(ev, { gid: u.gid }, row));
      row.append(grip,
        h('button', { class: 'ini-name', 'data-tip': 'They share one turn: click for more', onclick: (ev) => { const r = ev.currentTarget.getBoundingClientRect(); groupMenu(I, u, list, r.left, r.bottom + 4); } },
          iconEl(u.out ? 'skull' : 'users'), h('span', { class: 'ellipsis' }, u.name), /×\d+$/.test(u.name) ? null : h('small', { class: 'ini-count' }, `${list.length}`)),
        initCell(I, lead, u.gid),
        h('span', { class: 'ini-gfill', style: `grid-column: span ${I.cols.length + 1}` }));
      return row;
    }
    // the initiative field, and the die for enemies
    let iniRolled = null; // (YI19.3: the fields just rolled glow for a moment, also when the list was drawn before the answer came)
    function glowRolled(ids) {
      iniRolled = { ids: new Set(ids), until: Date.now() + 600 };
      for (const id of ids) {
        const row = document.querySelector(`.ini-row[data-id="${id}"]`); const g = row && row.dataset.group;
        const f = document.querySelector(g ? `.ini-row[data-gid="${g}"] .ini-num` : `.ini-num[data-f="init:${id}"]`);
        if (f) { f.classList.remove('rolled'); void f.offsetWidth; f.classList.add('rolled'); }
      }
    }
    function initCell(I, e, gid) {
      const key = gid ? `g:${gid}` : e.id;
      const tip = e.roll ? `Rolled ${e.roll.d20} ${sgn(e.roll.bonus)}` : null;
      const num = h('input', { type: 'text', inputmode: 'decimal', class: `ini-num ${e.roll && e.roll.d20 === (e.roll.die || 20) ? 'nat20' : e.roll && e.roll.d20 === 1 ? 'nat1' : ''}${iniRolled && Date.now() < iniRolled.until && iniRolled.ids.has(e.id) ? ' rolled' : ''}`, value: e.init ?? '', placeholder: '–', 'aria-label': `Initiative of ${e.name}`, 'data-tip': tip, dataset: { f: `init:${key}` }, spellcheck: 'false' });
      const commit = (jump) => {
        if (notNum(num.value)) { num.value = e.init ?? ''; if (jump) num.select(); toast('A number, like 12'); return; }
        const v = turnOrNull(num.value);
        const same = v === (e.init ?? null);
        if (jump) { // the next one without a number gets the keyboard
          const fields = [...document.querySelectorAll('.fp[data-id="init"] .ini-num')];
          const next = fields.slice(fields.indexOf(num) + 1).concat(fields.slice(0, fields.indexOf(num))).find((f) => f.value === '' && f !== num);
          iniFocus = next ? { f: next.dataset.f } : null;
          if (same && next) { next.focus(); iniFocus = null; }
          if (!next) num.blur();
        }
        if (!same) cmd('init.set', gid ? { gid, init: v } : { id: e.id, init: v });
      };
      num.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); commit(true); } else if (ev.key === 'Escape') { num.value = e.init ?? ''; num.blur(); } });
      num.addEventListener('change', () => commit(false));
      num.addEventListener('focus', () => num.select());
      const die = e.pc ? h('span', { class: 'ini-die-pad' })
        : h('button', { class: 'icon-btn ini-die', 'aria-label': `Roll for ${e.name}`, 'data-tip': `Roll d${RL().turn.die} ${sgn(e.bonus || 0)}`, onclick: () => cmd('init.roll', { id: e.id }).then((r) => iniUndo(r)) }, iconEl('dice'));
      return h('span', { class: 'ini-c ini-initcell' }, num, die);
    }
    // 4.0.1: Enter in a column: the same column one row down gets the keyboard (the last row lets go).
    // YI6: while the fight runs Enter saves and lets go (the next Enter is the next turn); Tab goes down
    const colKey = (ev, I, inp, colId, back) => {
      if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); if (I.running) inp.blur(); else colNext(inp, colId); }
      else if (ev.key === 'Tab' && !ev.shiftKey && I.running) { ev.preventDefault(); colNext(inp, colId); }
      else if (ev.key === 'Escape') { inp.value = back; inp.blur(); }
    };
    const colNext = (inp, colId) => {
      const all = [...document.querySelectorAll('.fp[data-id="init"] input[data-f]')].filter((x) => x.dataset.f.endsWith(`:${colId}`));
      const n = all[all.indexOf(inp) + 1];
      if (n) n.focus(); else inp.blur();
    };
    // one cell of a column
    function colCell(I, e, col) {
      const v = e.vals[col.id];
      const f = `col:${e.id}:${col.id}`;
      const set = (val) => cmd('init.set', { id: e.id, vals: { [col.id]: val } });
      if (col.kind === 'cond') {
        const cell = h('span', { class: 'ini-cond' });
        // (YI23: the + and a chip open the token sheet's grid, which stays open for several picks; a chip click takes nothing off. YJ12: Shift + click on a chip with a value still steps it one lower)
        const pick = (ev) => { const r = ev.currentTarget.getBoundingClientRect(); ctx.condPicker(r.right, r.top, { name: e.name, cond: v || [] }, (list) => set(list)); };
        for (const t of v || []) cell.append(h('button', { class: 'ini-chip', 'data-tip': `${t}: click to change the conditions${condLower(t) !== undefined ? ' · Shift + click: one lower' : ''}`,
          onclick: (ev) => { const lo = ev.shiftKey ? condLower(t) : undefined; if (lo !== undefined) { set(lo ? (v || []).map((x) => (x === t ? lo : x)) : (v || []).filter((x) => x !== t)); return; } pick(ev); } }, t));
        cell.append(h('button', { class: 'icon-btn ini-chip-add', 'aria-label': `Conditions of ${e.name}`, 'data-tip': 'Add a condition', onclick: pick }, iconEl('plus')));
        return cell;
      }
      if (col.kind === 'hp') {
        const text = v ? `${v.cur ?? '?'}${v.max != null ? `/${v.max}` : ''}` : '';
        const hurt = v && v.max ? (v.cur <= 0 ? 'zero' : v.cur <= v.max / 2 ? 'hurt' : '') : v && v.cur <= 0 ? 'zero' : '';
        const inp = h('input', { type: 'text', class: `ini-in ini-hp ${hurt}`, value: text, placeholder: '–', 'aria-label': `HP of ${e.name}`, 'data-tip': 'HP: type 12, 12/20 (with the maximum), -7 for damage, +5 for healing', dataset: { f }, spellcheck: 'false' });
        inp.addEventListener('focus', () => inp.select());
        inp.addEventListener('keydown', (ev) => colKey(ev, I, inp, col.id, text));
        inp.addEventListener('change', () => {
          const t = inp.value.replace(/\s+/g, '').replace('−', '-');
          let m;
          if (t === '') set({ cur: null, max: null });
          else if ((m = /^([+-])(\d+)$/.exec(t))) set({ delta: (m[1] === '-' ? -1 : 1) * Number(m[2]) });
          else if ((m = /^(-?\d+)\/(\d+)$/.exec(t))) set({ cur: Number(m[1]), max: Number(m[2]) });
          else if ((m = /^\/(\d+)$/.exec(t))) set({ max: Number(m[1]) });
          else if ((m = /^(\d+)$/.exec(t))) set(v && v.max != null ? { cur: Number(m[1]) } : Number(m[1]) > 0 ? { cur: Number(m[1]), max: Number(m[1]) } : { cur: 0 });
          else { inp.value = text; toast('HP: a number, 12/20, -7 or +5'); }
        });
        return inp;
      }
      const numeric = col.kind === 'ac' || col.kind === 'num';
      const inp = h('input', { type: 'text', inputmode: numeric ? 'numeric' : null, class: `ini-in ${numeric ? 'num' : ''}`, value: v ?? '', placeholder: numeric ? '–' : '', 'aria-label': `${col.name} of ${e.name}`, dataset: { f }, spellcheck: 'false' });
      inp.addEventListener('focus', () => inp.select());
      inp.addEventListener('keydown', (ev) => colKey(ev, I, inp, col.id, v ?? ''));
      inp.addEventListener('change', () => { if (numeric && notNum(inp.value)) { inp.value = v ?? ''; toast('A number, like 12'); return; } set(numeric ? numOrNull(inp.value) : inp.value); });
      return inp;
    }

    // ---- menus ----
    function entryMenu(I, e, x, y) {
      const items = [];
      if (I.running && !(I.units[I.cur] && I.units[I.cur].ids.includes(e.id))) items.push({ icon: 'player-play', label: 'Make it their turn', action: () => cmd('init.update', { turn: e.id }) });
      items.push({ icon: 'pencil', label: 'Rename …', action: async () => { const n = await askText(e.pc ? 'Rename the player (everywhere)' : 'Rename', e.name); if (n) { const r = await cmd('init.set', { id: e.id, name: n }); if (r && r.error) toast(r.error, { kind: 'error' }); } } });
      if (!e.pc) {
        if (!e.group) items.push({ icon: 'dice', label: `${RL().turn.bonus}: ${sgn(e.bonus || 0)} …`, action: () => askBonus(e.name, e.bonus, (b) => cmd('init.set', { id: e.id, bonus: b })) });
        items.push(e.tokHidden ? { icon: 'eye-off', label: 'Hidden on the map', disabled: true, action: () => {} }
          : { icon: e.hidden ? 'eye' : 'eye-off', label: e.hidden ? 'Show to the players' : 'Hide from the players', action: () => cmd('init.set', { id: e.id, hidden: !e.hidden }) });
        // 4.1: the player screen shows "??" and a silhouette until the GM names them
        items.push({ icon: e.shown ? 'user-question' : 'user', label: e.shown ? 'Hide name and picture again' : 'Reveal name and picture', action: () => cmd('init.set', { id: e.id, shown: !e.shown }) }); // (YI11: TV and phones)
      }
      items.push('-');
      if (e.group) items.push({ icon: 'users-minus', label: 'Leave the group', action: () => cmd('init.ungroup', { id: e.id }).then((r) => iniUndo(r)) });
      else {
        // the same kind (Goblin 1, Goblin 2 …) without a group of their own
        const kin = I.entries.filter((x) => x.id !== e.id && !x.group && !x.pc === !e.pc && baseOf(x.name).toLowerCase() === baseOf(e.name).toLowerCase());
        if (kin.length) items.push({ icon: 'users-group', label: `Make a group of all ${baseOf(e.name)} (${kin.length + 1})`, action: () => cmd('init.group', { ids: [e.id, ...kin.map((x) => x.id)] }).then((r) => iniUndo(r)) });
        const ui0 = I.units.findIndex((u) => u.ids.includes(e.id));
        const below = I.units[ui0 + 1];
        if (below) items.push({ icon: 'link', label: `Make a group with ${below.name}`, action: () => cmd('init.group', { ids: [e.id, ...below.ids] }).then((r) => iniUndo(r)) });
      }
      if (!e.pc) {
        const hpCol = I.cols.find((col) => col.kind === 'hp'); const acCol = I.cols.find((col) => col.kind === 'ac');
        items.push({ icon: 'copy', label: `One more ${baseOf(e.name)}`, action: () => cmd('init.add', { name: baseOf(e.name), bonus: e.bonus, ac: acCol ? e.vals[acCol.id] : null, hp: hpCol && e.vals[hpCol.id] ? e.vals[hpCol.id].max : null, hidden: e.hidden, into: e.group || null }) }); // (YI19.8: into its group)
      }
      // (YI19.7) moving without a drag: a fighter on its own, or a group from its bar
      items.push(...moveItems(I, I.units.findIndex((u) => u.ids.includes(e.id)), e.group ? null : { id: e.id }));
      items.push('-', { icon: 'trash', label: 'Take out of the turn order', danger: true, action: () => cmd('init.remove', { id: e.id }).then((r) => iniUndo(r)) });
      openMenu(x, y, items);
    }
    function groupMenu(I, u, list, x, y) {
      const lead = list[0];
      const hidden = list.every((e) => e.hidden);
      const items = [];
      if (I.running && I.units[I.cur] !== u && !(I.units[I.cur] && I.units[I.cur].gid === u.gid)) items.push({ icon: 'player-play', label: 'Make it their turn', action: () => cmd('init.update', { turn: lead.id }) });
      items.push({ icon: 'pencil', label: 'Name the group …', action: async () => { const n = await askText('Name the group', (I.groups[u.gid] && I.groups[u.gid].name) || '', { placeholder: u.name }); if (n != null) cmd('init.set', { gid: u.gid, name: n }); } });
      if (!lead.pc) {
        items.push({ icon: 'dice', label: `${RL().turn.bonus}: ${sgn(lead.bonus || 0)} …`, action: () => askBonus(u.name, lead.bonus, (b) => cmd('init.set', { gid: u.gid, bonus: b })) });
        items.push({ icon: hidden ? 'eye' : 'eye-off', label: hidden ? 'Show them to the players' : 'Hide them from the players', action: () => cmd('init.set', { gid: u.gid, hidden: !hidden }) });
        const shown = list.some((x) => x.shown);
        items.push({ icon: shown ? 'user-question' : 'user', label: shown ? 'Hide name and picture again' : 'Reveal name and picture', action: () => cmd('init.set', { gid: u.gid, shown: !shown }) });
      }
      if (!lead.pc) {
        const hpCol = I.cols.find((col) => col.kind === 'hp'); const acCol = I.cols.find((col) => col.kind === 'ac');
        items.push({ icon: 'copy', label: `One more ${baseOf(lead.name)}`, action: () => cmd('init.add', { name: baseOf(lead.name), bonus: lead.bonus, ac: acCol ? lead.vals[acCol.id] : null, hp: hpCol && lead.vals[hpCol.id] ? lead.vals[hpCol.id].max : null, hidden, into: u.gid }) }); // (YI19.8)
      }
      items.push(...moveItems(I, I.units.findIndex((x) => x.gid === u.gid), { gid: u.gid })); // (YI19.7)
      items.push('-', { icon: 'users-minus', label: 'Split the group', action: () => cmd('init.ungroup', { gid: u.gid }).then((r) => iniUndo(r)) },
        { icon: 'trash', label: `Take all ${list.length} out`, danger: true, action: () => cmd('init.remove', { gid: u.gid }).then((r) => iniUndo(r)) });
      openMenu(x, y, items);
    }
    // (YI19.7) Move up / Move down: in front of the one above, or behind the one below; the turn stays with whom it was
    function moveItems(I, ui, who) {
      if (!who || ui < 0) return [];
      const up = I.units[ui - 1]; const down = I.units[ui + 1];
      const mv = (before) => cmd('init.move', { ...who, before }).then((r) => iniUndo(r));
      return [up ? { icon: 'arrow-up', label: 'Move up', action: () => mv(up.ids[0]) } : null,
        down ? { icon: 'arrow-down', label: 'Move down', action: () => mv(I.units[ui + 2] ? I.units[ui + 2].ids[0] : null) } : null].filter(Boolean);
    }
    async function askBonus(name, now, done) {
      const t = await askText(`${RL().turn.bonus} of ${name}`, String(now || 0), { placeholder: '+2' });
      if (t == null) return;
      const n = numOrNull(String(t).replace('+', '').replace('−', '-'));
      if (n == null) { toast('A number, like 2 or -1'); return; }
      done(n);
    }
    // Prototype 6: a player back into the turn order (one taken out earlier), also while the fight runs
    function playerBtn(I) {
      const out = I.out || [];
      const b = c().btn('Player', 'plus', (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const party = (S().campaign && S().campaign.party) || [];
        openMenu(r.left, r.bottom + 4, [
          ...out.map((n) => ({ icon: 'user', label: n, action: () => cmd('init.addPc', { name: n }).then((x) => { if (x && x.ok && x.label) iniUndo(x); else if (x && x.error) toast(x.error, { kind: 'error' }); }) })),
          ...(out.length ? ['-'] : [{ icon: 'check', label: 'Everyone in the party is in the list', disabled: true }, '-']),
          { icon: 'user-plus', label: 'A new player for the party …', action: async () => { if (party.length >= 12) { toast('12 players at most'); return; } const n = await askText('A new player', '', { ok: 'Add', placeholder: 'Their character\'s name' }); if (!n) return; if (party.some((x) => x.toLowerCase() === n.toLowerCase())) { toast(`${n} is already in the party`); return; } cmd('party.set', { names: [...party, n] }); } }, // (audit 25 Dec 2026: said, as in Players; "ayla" beside Ayla too)
        ]);
      }, { kind: 'small', tip: out.length ? `Back into the turn order: ${out.join(', ')}` : 'Players of the party who are not in the list; a new player' });
      if (out.length) b.classList.add('has-out');
      return b;
    }
    function colAddMenu(I, x, y) {
      openMenu(x, y, COL_PRESETS.map((pr) => ({
        icon: COL_ICON[pr.kind], label: pr.kind === 'ac' ? RL().card.ac : pr.label, disabled: !['num', 'text'].includes(pr.kind) && I.cols.some((col) => col.kind === pr.kind),
        action: async () => {
          let name = null;
          if (pr.kind === 'num' || pr.kind === 'text') { name = await askText('Name of the column', '', { ok: 'Add', placeholder: pr.kind === 'num' ? 'Slots, Legendary …' : 'Concentration on …' }); if (!name) return; }
          const r = await cmd('init.col', { add: { kind: pr.kind, name: pr.kind === 'ac' ? RL().card.ac : name } }); // (SP under Cyberpunk RED)
          if (r && !r.ok && r.error) toast(r.error);
        },
      })));
    }
    function colMenu(I, col, x, y) {
      const i = I.cols.indexOf(col);
      openMenu(x, y, [
        { icon: 'pencil', label: 'Rename …', action: async () => { const n = await askText('Rename the column', col.name); if (n) cmd('init.col', { rename: { id: col.id, name: n } }); } },
        { icon: 'chevron-left', label: 'Move left', disabled: i <= 0, action: () => cmd('init.col', { move: { id: col.id, by: -1 } }) },
        { icon: 'chevron-right', label: 'Move right', disabled: i >= I.cols.length - 1, action: () => cmd('init.col', { move: { id: col.id, by: 1 } }) },
        '-',
        { icon: 'trash', label: 'Remove the column', danger: true, action: () => cmd('init.col', { remove: col.id }).then((r) => { if (r && r.ok && r.undo) toast(r.label, { undo: () => cmd(r.undo.type, r.undo.payload) }); }) }, // (P5)
      ]);
    }

    // ---- + Enemy ----
    function enemyDialog() {
      const foes = (S().campaign && S().campaign.foes) || [];
      const field = (label, el) => h('label', { class: 'ini-field' }, h('span', {}, label), el);
      const name = h('input', { type: 'text', placeholder: RL().turn.foe, spellcheck: 'false', 'aria-label': 'Name', list: 'ini-foes' });
      const count = h('input', { type: 'number', min: 1, max: 20, value: 1, 'aria-label': 'How many' });
      const bonus = h('input', { type: 'number', min: -20, max: 60, placeholder: '+0', 'aria-label': RL().turn.bonus });
      const ac = h('input', { type: 'number', min: 0, max: 60, placeholder: '–', 'aria-label': RL().card.ac });
      const hp = h('input', { type: 'number', min: 0, max: 999, placeholder: '–', 'aria-label': 'HP' });
      const group = h('input', { type: 'checkbox', 'aria-label': 'They share one turn' });
      const hidden = h('input', { type: 'checkbox', 'aria-label': 'Hidden from the players' });
      const groupRow = h('label', { class: 'ini-check' }, group, h('span', {}, 'They share one turn (a group)'));
      const fill = (f) => { name.value = f.name; bonus.value = f.bonus ?? ''; ac.value = f.ac ?? ''; hp.value = f.hp ?? ''; };
      name.addEventListener('input', () => { const f = foes.find((x) => x.name.toLowerCase() === name.value.trim().toLowerCase()); if (f) fill(f); });
      const syncGroup = () => { groupRow.hidden = !(Number(count.value) > 1); };
      count.addEventListener('input', syncGroup);
      syncGroup();
      // (YS19) How many is a counter like the others: − and +, held they keep counting; the number can still be typed
      const countStep = (d) => () => { count.value = Math.min(20, Math.max(1, (Number(count.value) || 1) + d)); syncGroup(); };
      const counter = h('div', { class: 'stepper ini-count' },
        UI.holdRepeat(h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Fewer', 'data-tip': 'Fewer' }, iconEl('minus')), countStep(-1)),
        count,
        UI.holdRepeat(h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'More', 'data-tip': 'More' }, iconEl('plus')), countStep(1)));
      const known = foes.length ? h('div', { class: 'ini-foes' }, h('span', { class: 'ctl-label' }, 'Used before'),
        ...foes.slice(0, 14).map((f) => h('button', { type: 'button', class: 'ini-chip', 'data-tip': `${f.name}: bonus ${sgn(f.bonus || 0)}${f.ac != null ? `, ${RL().card.ac} ${f.ac}` : ''}${f.hp != null ? `, HP ${f.hp}` : ''}`, onclick: () => { fill(f); count.focus(); count.select(); } }, f.name))) : null;
      const msg = h('div', { class: 'ini-added', role: 'status' });
      const form = h('form', { class: 'ini-enemy', onsubmit: async (ev) => {
        ev.preventDefault();
        if (!name.value.trim()) { name.focus(); return; }
        const r = await cmd('init.add', { name: name.value.trim(), count: Number(count.value) || 1, bonus: numOrNull(bonus.value) || 0, ac: numOrNull(ac.value), hp: numOrNull(hp.value), group: group.checked, hidden: hidden.checked });
        // (YI24: Add keeps the dialog open for the next kind and says what came in; "Add and close" closes it)
        if (r && r.ok) {
          if (ev.submitter && ev.submitter.dataset.close) { dlg.close(); toast(r.label); return; }
          msg.textContent = r.label || `${name.value.trim()} added`;
          name.value = ''; count.value = 1; bonus.value = ''; ac.value = ''; hp.value = ''; group.checked = false; syncGroup(); name.focus();
        } else if (r && r.error) toast(r.error, { kind: 'error' });
      } },
      h('datalist', { id: 'ini-foes' }, ...foes.map((f) => h('option', { value: f.name }))),
      known, // (YI24: "Used before" on top, above the fields it fills)
      h('div', { class: 'ini-fields' }, field('Name', name), h('div', { class: 'ini-field' }, h('span', {}, 'How many'), counter)),
      h('div', { class: 'ini-fields' }, field(RL().turn.bonus, bonus), field(RL().card.ac, ac), field('HP', hp)),
      groupRow,
      h('label', { class: 'ini-check' }, hidden, h('span', {}, 'Hidden from the players')),
      msg,
      h('div', { class: 'modal-actions' }, h('button', { type: 'button', class: 'btn ghost', onclick: () => dlg.close() }, 'Cancel'), h('button', { type: 'submit', class: 'btn', dataset: { close: '1' } }, 'Add and close'), h('button', { type: 'submit', class: 'btn primary' }, iconEl('plus'), 'Add')));
      const dlg = UI.dialog('Add enemies', form);
      dlg.el.classList.add('ini-dlg');
      name.focus();
    }

    // ---- drag and drop: the grip moves a fighter (or a whole group); the turn stays where it is ----
    function dragRow(ev, what, rowEl) {
      if (ev.button !== 0) return;
      ev.preventDefault();
      const table = rowEl.closest('.ini-table');
      const scroller = rowEl.closest('.fp-body');
      const all = [...table.querySelectorAll('.ini-row[data-id], .ini-row[data-gid]')];
      const moving = what.gid ? all.filter((r) => r.dataset.gid === what.gid || r.dataset.group === what.gid) : [rowEl];
      for (const r of moving) r.classList.add('dragging');
      const line = h('div', { class: 'ini-drop' });
      table.append(line);
      let before = null; let moved = false;
      const y0 = ev.clientY;
      const at = (cy) => {
        const cands = all.filter((r) => r.dataset.id && !moving.includes(r));
        let target = null;
        for (const r of cands) { const b = r.getBoundingClientRect(); if (cy < b.top + b.height / 2) { target = r; break; } }
        before = target ? target.dataset.id : null;
        // in front of a group's first member: the line goes above the group's bar
        let mark = target;
        if (target && target.dataset.group) { const bar = table.querySelector(`.ini-gbar[data-gid="${CSS.escape(target.dataset.group)}"]`); if (bar && bar.nextElementSibling === target) mark = bar; }
        const tb = table.getBoundingClientRect();
        const last = cands[cands.length - 1];
        const yy = mark ? mark.getBoundingClientRect().top : last ? last.getBoundingClientRect().bottom : tb.bottom;
        line.style.top = `${yy - tb.top + table.scrollTop - 1}px`;
        line.classList.toggle('in', !!(target && target.dataset.group && mark === target)); // joins that group
      };
      const move = (e) => {
        if (!moved && Math.abs(e.clientY - y0) < 3) return;
        moved = true;
        line.classList.add('on');
        at(e.clientY);
        if (scroller) { const sb = scroller.getBoundingClientRect(); if (e.clientY < sb.top + 24) scroller.scrollTop -= 12; else if (e.clientY > sb.bottom - 24) scroller.scrollTop += 12; }
      };
      const up = (e) => {
        removeEventListener('pointermove', move, true);
        removeEventListener('pointerup', up, true);
        removeEventListener('pointercancel', up, true);
        removeEventListener('keydown', esc, true);
        for (const r of moving) r.classList.remove('dragging');
        line.remove();
        if (!moved || e.type === 'pointercancel') return;
        cmd('init.move', what.gid ? { gid: what.gid, before } : { id: what.id, before }).then((r) => iniUndo(r));
      };
      // (UI audit VH10) Esc cancels the drag: the row stays where it was (letting go anywhere moved it)
      const esc = (e) => { if (e.key !== 'Escape') return; e.preventDefault(); e.stopImmediatePropagation(); up({ type: 'pointercancel' }); };
      addEventListener('keydown', esc, true);
      addEventListener('pointermove', move, true);
      addEventListener('pointerup', up, true);
      addEventListener('pointercancel', up, true);
    }

    return { buildTalkPop, buildToolbox, openPanel, togglePanel, talkToggle, bringIn: (it) => bringIn(it, { say: true }), hasAlpha, strikeNow, loadLib, PANELS, PANEL_TIPS, panelInfo, running, playStarredSound, boardPads, starredPads, playPad, playPadKey, padPlaying: (key) => !!playingOf(key), closeSoundSheet };
  }

  return { create };
})();
