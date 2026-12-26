// Toolbox → Phone & tablet → Arrange the deck … (Beta 4.1): how the DM's phone looks, arranged here at the PC.
//   decks     one for phones, one for tablets (4.2): each device shows the one for its size, or the one chosen for it
//   presets   phone: Turn order + buttons, Turn order + your hotbar, Only buttons; tablet: Players + your hotbar,
//             Players + buttons. As they are: only lines of buttons added or taken away (4.2.1: simple by default)
//   Custom    anything: the turn order, the players, your own buttons (2–12 columns, 1–8 lines) or the hotbar
//   filling   click a square, then something on the right (or drag it onto a square); drag squares to swap them;
//             right-click a square: rename, clear. Every change reaches a connected phone at once.
//   colour    (4.2.3) the selected button's own colour: a light tint on the phone (a light scene: its own colours offered)
// main.js keeps the decks (settings.remote.decks: deckFix); S().remote.decks is what they are now.
'use strict';

const DeckEditor = (() => {
  const { h, iconEl, toast, dialog, openMenu, askText } = UI;
  const ts = window.ts;
  const DRAG = 'application/x-ts-deck';
  // (4.2.3) colours for the buttons: a few that read well on the dark deck
  const SWATCHES = ['#e4675e', '#f2994a', '#f2c94c', '#5cc382', '#3fb7b0', '#4f9bea', '#8b7cf6', '#d36ad6', '#b8bfcc'];
  const WARM = [255, 172, 98];
  const hex = (c) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
  const rgbOf = (s) => { const n = parseInt(String(s).slice(1), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const ICON_OF = { volume: 'volume', moment: 'sparkles', light: 'sun', weather: 'cloud-rain', map: 'map-2', snap: 'camera', lights: 'bulb', mood: 'brand-spotify', roll: 'dice', death: 'heart-broken', wheel: 'chart-pie', fog: 'cloud-fog', cue: 'keyframes', sound: 'music', portrait: 'user', handout: 'photo', overlay: 'stack-2' };

  function open(ctx) {
    const S = () => ctx.state();
    let which = ctx.which === 'tablet' ? 'tablet' : 'phone'; // 4.2: a deck for phones, one for tablets
    let D = JSON.parse(JSON.stringify(S().remote.decks[which]));
    const presets = () => S().remote.presets || [];
    let page = 0;
    let sel = 0;
    let picked = null; // (audit YN13) the square the GM clicked himself ({ page, i }): only that one a click in the list replaces
    let upright = false; // YN9: the preview as an upright phone shows it (the grid turned, as src/remote/app.js drawGrid does)
    let groups = null;
    let failed = false; // (audit YK16: the list could not be had)
    let flags = {}; // (audit YN14) kind:ref → { pc, missing }, as the phone greys them (main.js deck.flags)
    const keyOf = (it) => `${it.kind}:${JSON.stringify(it.ref ?? null)}`;
    function loadFlags() { const w = which; ts.remote('deck.flags', { which: w }).then((r) => { if (!r || !r.ok || w !== which || JSON.stringify(r.flags) === JSON.stringify(flags)) return; flags = r.flags; draw(); }).catch(() => {}); }
    let query = '';
    const openGroups = new Set(['moments', 'light', 'weather', 'hotbar']); // 4.3: the groups stay as the GM opened or closed them
    const wrap = h('div', { class: 'dk' });
    const dlg = dialog('Arrange the deck', wrap, { wide: true }); // (audit YK16: as the button that opens it)
    dlg.el.classList.add('dk-dlg');

    let saveT = 0;
    async function save(now = false) {
      clearTimeout(saveT);
      const w = which;
      const go = async () => { const sent = JSON.stringify(D); const r = await ts.remote('deck.set', { which: w, deck: D }); if (w === which && r && r.ok && r.deck && JSON.stringify(D) === sent) { // (audit 25 Dec 2026: changed again meanwhile: the answer is of before, that change has its own save)
        const same = JSON.stringify(r.deck.pages) === JSON.stringify(D.pages); D = r.deck; if (!same) draw(); loadFlags(); } ctx.refresh(); };
      if (now) await go(); else saveT = setTimeout(go, 250);
    }
    // YN7: every change can be undone (Ctrl+Z): the deck as it was before each one (this deck only; a switch of decks starts afresh)
    const hist = [];
    const mark = () => { hist.push({ D: JSON.stringify(D), page, sel }); if (hist.length > 60) hist.shift(); };
    async function undo() {
      const u = hist.pop();
      if (!u) { toast('Nothing to undo', { ms: 1200 }); return; }
      D = JSON.parse(u.D); page = u.page; sel = u.sel; picked = null;
      await save(true); draw();
    }
    const n = () => D.cols * D.rows;
    const cur = () => D.pages[page] || (D.pages[page] = Array(n()).fill(null));
    const firstFree = () => { picked = null; const k = cur().findIndex((x) => !x); return k < 0 ? 0 : k; };
    const nextEmpty = (from) => { const pg = cur(); for (let k = 1; k <= pg.length; k++) { const i = (from + k) % pg.length; if (!pg[i]) return i; } return (from + 1) % pg.length; };
    // (audit 25 Dec 2026: an Undo in a message belongs to the deck it was made on; after a switch it put the phones' page or button into the tablets' deck)
    const undoHere = (fn) => { const w = which; return () => { if (which !== w) { toast(`Not undone: that was the ${w} deck`); return undefined; } return fn(); }; };
    // (audit YK16) one button cleared: a toast with Undo, as for pages. (YN7) It is also a step of Ctrl+Z: while it is the last change, Undo is that step; after other changes it puts this one button back
    function clearAt(i) {
      const at = page; const old = cur()[i];
      if (!old) return;
      mark(); const m = hist[hist.length - 1];
      cur()[i] = null; sel = i; save(); draw();
      toast(`${old.label || 'Button'} cleared`, { undo: undoHere(() => { if (hist[hist.length - 1] === m) return undo(); const pg = D.pages[at]; if (!pg || pg[i]) return; mark(); pg[i] = old; page = at; sel = i; save(); draw(); }) });
    }
    async function rename(i) {
      const it = cur()[i]; if (!it) return;
      const t = await askText('Name on the button', it.label, { ok: 'Rename' });
      if (t && cur()[i] === it) { mark(); cur()[i] = { ...it, label: t.slice(0, 40) }; save(); draw(); }
    }
    // (audit YK16) a button onto another page: the first free square there, name and colour kept
    function moveTo(i, to) {
      const it = cur()[i]; const pg = D.pages[to];
      if (!it || !pg) return;
      const k = pg.findIndex((x) => !x);
      if (k < 0) { toast(`Page ${to + 1} is full`); return; }
      mark(); pg[k] = it; cur()[i] = null; page = to; sel = k; save(); draw();
    }
    // (audit YN13) a click in the list fills the selected square only when it is empty or the GM picked it himself;
    // else the first empty square of this page, of a later page, or a new page (it says where). A filled square
    // replaced (picked, or a drop onto it) says so, with Undo.
    async function put(item0, at) {
      let item = item0;
      if (item.ask) { item = typeof Play !== 'undefined' && Play.askDoValue ? await Play.askDoValue(item.ask) : null; if (!item) return; } // (YN11: Break …, Countdown …: the value first, as on the hotbar)
      let to = at ?? sel; let pi = page;
      const mine = at != null || (picked && picked.page === page && picked.i === sel);
      if (!mine && cur()[to]) {
        const k = cur().findIndex((x) => !x);
        if (k >= 0) to = k;
        else {
          pi = D.pages.findIndex((pg, j) => j > page && pg.some((x) => !x));
          if (pi < 0 && D.pages.length >= 20) { toast('The deck is full'); return; }
          if (pi < 0) { mark(); D.pages.push(Array(n()).fill(null)); pi = D.pages.length - 1; } else mark();
          to = D.pages[pi].findIndex((x) => !x);
        }
      }
      if (pi === page) mark();
      const m = hist[hist.length - 1];
      const pg = D.pages[pi]; const old = pg[to];
      const now = { kind: item.kind, label: item.label, icon: item.icon || null, ref: item.ref ?? null };
      pg[to] = now;
      if (pi !== page) { page = pi; toast(`${now.label} is on page ${pi + 1}`, { ms: 2000 }); }
      picked = null; sel = nextEmpty(to);
      save(); draw();
      if (old) toast(`${old.label || 'Button'} replaced`, { undo: undoHere(() => { if (hist[hist.length - 1] === m) return undo(); const p2 = D.pages[pi]; if (!p2 || p2[to] !== now) return; mark(); p2[to] = old; page = pi; sel = to; save(); draw(); }) });
    }

    // ---- presets (as they are: only lines added or taken away) and one Custom (anything)
    const isCustom = () => D.preset === 'custom';
    async function choose(id) {
      if (id === D.preset) return; // (audit YN34.10: the lit one again reshuffled the keys)
      const before = JSON.stringify(D); const at = { page, sel };
      const r = await ts.remote('deck.preset', { which, id });
      if (r && r.ok) { hist.push({ D: before, ...at }); D = r.deck; page = 0; sel = firstFree(); draw(); loadFlags(); ctx.refresh(); }
    }
    function miniOf(top, info, cols, rows) {
      return h('div', { class: 'dk-mini' }, top === 'turn' ? h('i', { class: 'dk-mini-top' }) : null, info ? h('i', { class: 'dk-mini-info' }) : null,
        h('div', { class: 'dk-mini-grid', style: `--c:${cols};--r:${rows}` }, ...Array.from({ length: cols * rows }, () => h('i'))));
    }
    function presetsEl() {
      const mine = presets().filter((p) => p.for === which);
      return h('div', { class: 'dk-presets' },
        ...mine.map((p) => h('button', { class: `dk-preset ${D.preset === p.id ? 'on' : ''}`, onclick: () => choose(p.id) }, miniOf(p.top, p.info, p.cols, p.rows), h('span', {}, p.label))),
        h('button', { class: `dk-preset custom ${isCustom() ? 'on' : ''}`, 'data-tip': 'Your own layout: turn order, players, your buttons or the hotbar', onclick: () => choose('custom') },
          h('div', { class: 'dk-mini dk-mini-custom' }, iconEl('adjustments')), h('span', {}, 'Custom')));
    }
    const stepper = (label, get, set, min, max) => h('div', { class: 'dk-step' }, h('span', {}, label),
      h('button', { class: 'icon-btn', 'aria-label': `Fewer ${label.toLowerCase()}`, disabled: get() <= min, onclick: () => set(get() - 1) }, iconEl('minus')),
      h('b', {}, String(get())),
      h('button', { class: 'icon-btn', 'aria-label': `More ${label.toLowerCase()}`, disabled: get() >= max, onclick: () => set(get() + 1) }, iconEl('plus')));
    async function resize(cols, rows) {
      mark();
      D.cols = cols; D.rows = rows; sel = firstFree();
      await save(true); // main flows the buttons onto the new pages
      page = Math.min(page, D.pages.length - 1);
      draw();
    }
    function optsEl() {
      if (!isCustom()) { // a preset: lines of buttons, nothing more
        return h('div', { class: 'dk-opts' }, D.source === 'hotbar'
          ? h('p', { class: 'hint' }, 'Your hotbar, 2 × 5 per page as on the PC.')
          : stepper('Lines', () => D.rows, (v) => resize(D.cols, v), 1, 6));
      }
      const lim0 = S().remote.presetLimits || { cols: [2, 12], rows: [1, 8] };
      const lim = which === 'phone' ? { cols: [lim0.cols[0], Math.min(6, lim0.cols[1])], rows: [lim0.rows[0], Math.min(4, lim0.rows[1])] } : lim0; // (audit YN34.8: a phone deck up to 6 × 4: bigger, the keys were tiny)
      const seg = h('div', { class: 'seg' }, ...[['custom', 'Your own buttons'], ['hotbar', 'The hotbar']].map(([v, label]) => h('button', { class: `seg-btn ${D.source === v ? 'on' : ''}`, onclick: async () => { if (D.source === v) return; mark(); D.source = v; await save(true); page = 0; draw(); } }, h('span', {}, label))));
      const sw = (label, on, set, tip) => {
        const i = h('input', { type: 'checkbox', role: 'switch', checked: on, 'aria-label': label });
        i.addEventListener('change', () => { mark(); set(i.checked); save(); draw(); });
        return h('label', { class: 'ctl ctl-toggle', 'data-tip': tip || null }, h('span', { class: 'ctl-label' }, label), i, h('span', { class: 'switch' }));
      };
      return h('div', { class: 'dk-opts' },
        sw('The turn order', D.top === 'turn', (v) => { D.top = v ? 'turn' : 'none'; }),
        sw('The players', !!D.info, (v) => { D.info = v; }, `${FXDATA.current().card.ac}, HP, passives, senses${FXDATA.current().card.insp ? ', inspiration' : ''} of those here today`), // (5 Dec 2026, the review: the ruleset's words)
        h('div', { class: 'ctl' }, h('span', { class: 'ctl-label' }, 'Buttons'), seg),
        D.source === 'custom' ? h('div', { class: 'dk-steps' }, stepper('Columns', () => D.cols, (v) => resize(v, D.rows), lim.cols[0], lim.cols[1]), stepper('Lines', () => D.rows, (v) => resize(D.cols, v), lim.rows[0], lim.rows[1])) : null);
    }

    // ---- the deck as the phone shows it
    function stripEl() {
      const I = S().init;
      // (audit YN34.9) the party's own names, else plain words; (YN34.11) in a fight as the phone shows it: those who are out skipped
      const party = (S().chars || []).filter((c) => c.here).map((c) => c.name);
      let prev = party[party.length - 1] || 'Previous'; let now = party[0] || 'Now'; let next = party[1] || 'Next'; let round = '1';
      if (I && I.running && I.cur >= 0 && I.units.length) {
        const U = I.units; const k = U.length;
        const near = (d) => { for (let j = 1; j < k; j++) { const u = U[(((I.cur + d * j) % k) + k) % k]; if (!u.out) return u; } return null; };
        now = U[I.cur].name; prev = (near(-1) || {}).name || '–'; next = (near(1) || {}).name || '–';
        round = String((S().combat && S().combat.n) || '');
      }
      // 4.3: as the phone shows it: the round in a badge, before and next with a word and an arrow
      return h('div', { class: 'dk-strip' },
        h('span', { class: 'dk-round' }, h('small', {}, 'Round'), h('b', {}, round || '–')),
        h('span', { class: 'dk-side prev' }, iconEl('chevron-left'), h('span', { class: 'dk-who' }, h('small', {}, 'Previous'), h('span', {}, prev))),
        h('span', { class: 'dk-arrow' }, h('i', { class: 'dk-face' }), h('b', {}, now)),
        h('span', { class: 'dk-side next' }, h('span', { class: 'dk-who' }, h('small', {}, 'Next'), h('span', {}, next)), iconEl('chevron-right')));
    }
    function slotEl(it, i, editable) {
      const fl = (it && flags[keyOf(it)]) || {};
      const el = h('button', { class: `dk-key ${it ? '' : 'empty'} ${editable && i === sel ? 'sel' : ''} ${it && it.color ? 'tinted' : ''} ${fl.pc ? 'pc' : ''} ${fl.missing ? 'missing' : ''}`, dataset: { i }, 'data-tip': fl.pc ? 'Only at the PC' : fl.missing ? `${it.label} isn't in this campaign` : null },
        it ? iconEl(it.icon || ICON_OF[it.kind] || 'square') : iconEl('plus'), it ? h('span', {}, it.label) : null,
        it && it.kind === 'volume' ? h('i', { class: 'dk-vol', 'data-tip': 'A slider on the phone or tablet' }) : null); // 4.11.5: drawn as the slider it is there
      if (it && it.color) el.style.setProperty('--kc', it.color);
      if (!editable) { el.disabled = !it; return el; }
      el.addEventListener('click', () => { sel = i; picked = { page, i }; draw(); });
      if (it && i === sel) { // (audit YN34.2) a pencil on the selected button: rename (it was only in the right-click menu)
        const pen = h('span', { class: 'dk-x dk-pen', role: 'button', 'data-tip': 'Rename', 'aria-label': `Rename ${it.label}` }, iconEl('pencil'));
        pen.addEventListener('click', (e) => { e.stopPropagation(); rename(i); });
        el.append(pen);
      }
      if (it) { // 4.11.6: × on the button (on hover, or when selected) clears this one square
        const x = h('span', { class: 'dk-x', role: 'button', tabindex: '0', 'data-tip': 'Clear this button', 'aria-label': `Clear ${it.label}` }, iconEl('x'));
        x.addEventListener('click', (e) => { e.stopPropagation(); clearAt(i); });
        x.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); clearAt(i); } }); // (YS24.3: reached by Tab too)
        el.append(x);
      }
      el.addEventListener('contextmenu', (e) => {
        e.preventDefault(); sel = i; picked = { page, i }; draw();
        if (!it) return;
        openMenu(e.clientX, e.clientY, [
          { icon: 'pencil', label: 'Rename …', action: () => rename(i) },
          ...(D.pages.length > 1 ? D.pages.map((_, k) => (k === page ? null : { icon: 'arrow-right', label: `Move to page ${k + 1}`, action: () => moveTo(i, k) })).filter(Boolean) : []),
          { icon: 'x', label: 'Clear', action: () => clearAt(i) },
        ]);
      });
      // drag: squares swap; a thing from the list lands here
      el.draggable = !!it;
      el.addEventListener('dragstart', (e) => { e.dataTransfer.setData(DRAG, JSON.stringify({ from: i, page })); e.dataTransfer.effectAllowed = 'move'; });
      el.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes(DRAG)) { e.preventDefault(); el.classList.add('over'); } });
      el.addEventListener('dragleave', () => el.classList.remove('over'));
      el.addEventListener('drop', (e) => {
        e.preventDefault(); el.classList.remove('over');
        let d = null; try { d = JSON.parse(e.dataTransfer.getData(DRAG)); } catch {}
        if (!d) return;
        const pg = cur();
        if (d.item) put(d.item, i);
        else if (Number.isInteger(d.from) && Number.isInteger(d.page) && d.page !== page && D.pages[d.page] && D.pages[d.page][d.from]) { mark(); const src = D.pages[d.page]; [src[d.from], pg[i]] = [pg[i], src[d.from]]; sel = i; save(); draw(); } // (audit YN25: from another page, with colour and name)
        else if (Number.isInteger(d.from) && d.from !== i) { mark(); [pg[d.from], pg[i]] = [pg[i], pg[d.from]]; sel = i; save(); draw(); }
      });
      return el;
    }
    // (audit YN25) a button dragged onto a page arrow: resting there half a second turns the page (then drop it on a
    // square); dropped on the arrow it goes to the first free square of that page, with its colour and name
    let flipT = 0;
    function dropFlip(btn, d) {
      const stop = () => { clearTimeout(flipT); flipT = 0; btn.classList.remove('over'); };
      btn.addEventListener('dragover', (e) => {
        if (![...e.dataTransfer.types].includes(DRAG)) return;
        e.preventDefault(); btn.classList.add('over');
        if (!flipT) flipT = setTimeout(() => { flipT = 0; const to = page + d; if (to < 0 || to >= D.pages.length) return; page = to; sel = firstFree(); draw(); }, 550);
      });
      btn.addEventListener('dragleave', stop);
      btn.addEventListener('drop', (e) => {
        e.preventDefault(); stop();
        let x = null; try { x = JSON.parse(e.dataTransfer.getData(DRAG)); } catch {}
        const to = page + d;
        if (!x || to < 0 || to >= D.pages.length) return;
        if (x.item) { page = to; sel = firstFree(); put(x.item); return; }
        const src = D.pages[Number.isInteger(x.page) ? x.page : page]; const it = src && src[x.from];
        if (!it) return;
        const k = D.pages[to].findIndex((v) => !v);
        if (k < 0) { toast(`Page ${to + 1} is full`); return; }
        mark(); D.pages[to][k] = it; src[x.from] = null; page = to; sel = k; save(); draw();
      });
    }
    function deckEl() {
      const hot = D.source === 'hotbar';
      const cols = hot ? 5 : D.cols; const rows = hot ? 2 : D.rows;
      const hb = (S().campaign && S().campaign.hotbar) || [];
      const pages = hot ? [0, 1, 2].map((p) => Array.from({ length: 10 }, (_, i) => hb[p * 10 + i] || null)).filter((pg, i) => i === 0 || pg.some(Boolean)) : D.pages;
      page = Math.max(0, Math.min(page, pages.length - 1));
      const pg = pages[page] || [];
      const turn = upright && cols > rows; // (held upright: the top line becomes the left column)
      const order = turn ? Array.from({ length: cols * rows }, (_, k) => (k % rows) * cols + Math.floor(k / rows)) : Array.from({ length: cols * rows }, (_, i) => i);
      const grid = h('div', { class: 'dk-grid', style: `--c:${turn ? rows : cols};--r:${turn ? cols : rows}` }, ...order.map((i) => slotEl(pg[i] || null, i, !hot)));
      const orient = h('div', { class: 'seg dk-orient' }, ...[[false, 'Sideways'], [true, 'Upright']].map(([v, label]) => h('button', { class: `seg-btn ${upright === v ? 'on' : ''}`, onclick: () => { upright = v; draw(); } }, h('span', {}, label))));
      const pgUp = h('button', { class: 'icon-btn', 'aria-label': 'Page up', disabled: page === 0, onclick: () => { page -= 1; sel = firstFree(); draw(); } }, iconEl('chevron-up'));
      const pgDown = h('button', { class: 'icon-btn', 'aria-label': 'Page down', disabled: page >= pages.length - 1, onclick: () => { page += 1; sel = firstFree(); draw(); } }, iconEl('chevron-down'));
      if (!hot) { dropFlip(pgUp, -1); dropFlip(pgDown, 1); }
      const pager = h('div', { class: 'dk-pager' }, pgUp, h('b', {}, String(page + 1)), h('small', {}, `of ${pages.length}`), pgDown);
      const pageBtns = hot ? null : h('div', { class: 'dk-pagebtns' },
        h('button', { class: 'btn small', disabled: D.pages.length >= 20, onclick: () => { mark(); D.pages.splice(page + 1, 0, Array(n()).fill(null)); page += 1; sel = firstFree(); save(); draw(); toast(`Page ${page + 1} added`, { ms: 1600 }); } }, iconEl('plus'), 'New page'), // (audit YN34.6: it says so)
        h('button', { class: 'btn small ghost', disabled: D.pages.length < 2, onclick: () => { mark(); const at = page; const [old] = D.pages.splice(page, 1); page = Math.max(0, page - 1); sel = firstFree(); save(); draw(); toast('Page deleted', { undo: undoHere(() => { D.pages.splice(at, 0, old); page = at; sel = firstFree(); save(); draw(); }) }); } }, iconEl('trash'), 'Delete this page'), // (UI audit VH5: Undo)
        h('button', { class: 'btn small ghost', disabled: !cur().some(Boolean), onclick: () => { mark(); const at = page; const old = D.pages[page]; D.pages[page] = Array(n()).fill(null); sel = firstFree(); save(); draw(); toast('Page emptied', { undo: undoHere(() => { D.pages[at] = old; page = at; sel = firstFree(); save(); draw(); }) }); } }, iconEl('x'), 'Empty it'));
      return h('div', { class: 'dk-deck' },
        orient,
        h('div', { class: `dk-phone ${which} ${turn ? 'upright' : ''}` }, D.top === 'turn' ? stripEl() : null, D.info ? infoEl() : null, h('div', { class: 'dk-row' }, grid, pager)),
        hot ? null : colorsEl(),
        pageBtns); // (audit YK16: its explanation is in the Help, behind the '?')
    }

    // (4.2.3) the selected button's colour: none, a few swatches, its light's own colours, any colour
    function ownColors(it) {
      if (it.kind === 'lights') {
        if (it.ref === 'room') return [['Room light', hex(WARM)]];
        const sc = ((S().lights && S().lights.scenes) || []).find((x) => x.id === it.ref);
        return sc ? [...new Set(sc.colors || [])].slice(0, 3).map((c, k) => [k ? '' : 'The scene', c]) : [];
      }
      if (it.kind === 'light') { // a map's light (Day, Dusk, Night …): the colour the room lights take for it
        const m = (typeof FXDATA !== 'undefined' ? FXDATA.MOODS : []).find((x) => x.id === it.ref);
        if (!m) return [];
        const d = Math.max(0, Math.min(1, Number(m.darkness) || 0));
        if (d < 0.15) return [['The light', hex(WARM)]];
        const t = rgbOf(m.tint); const mx = Math.max(...t, 1); const full = t.map((v) => (v * 255) / mx);
        const k = Math.max(0, Math.min(1, (d - 0.1) * 1.8));
        return [['The light', hex(WARM.map((v, j) => v + (full[j] - v) * k))]];
      }
      return [];
    }
    function colorsEl() {
      const it0 = cur()[sel];
      const it = it0 || { label: '', kind: '' }; // (audit YN34.4) the row always stands; on an empty square greyed
      const setColor = (c) => { mark(); cur()[sel] = { ...it, color: c || undefined }; if (!c) delete cur()[sel].color; save(); draw(); };
      const now = (it.color || '').toLowerCase();
      const sw = (c, tip) => h('button', { class: `dk-sw ${now === c ? 'on' : ''}`, style: `--sw:${c}`, 'aria-label': tip || `Colour ${c}`, 'data-tip': tip || null, onclick: () => setColor(c) });
      const own = ownColors(it).map(([label, c]) => (label
        ? h('button', { class: `dk-sw own ${now === c ? 'on' : ''}`, style: `--sw:${c}`, 'data-tip': 'The colour this light shows', onclick: () => setColor(c) }, h('i'), label)
        : sw(c, 'A colour of this scene')));
      const pick = UI.colour({ value: now || '#e3963e', 'aria-label': 'Any colour' });
      pick.addEventListener('input', () => { const k = wrap.querySelector(`.dk-key[data-i="${sel}"]`); if (k) { k.classList.add('tinted'); k.style.setProperty('--kc', pick.value); } });
      pick.addEventListener('change', () => setColor(pick.value.toLowerCase()));
      const custom = now && !SWATCHES.includes(now) && !ownColors(it).some(([, c]) => c === now);
      const row = h('div', { class: `dk-colors ${it0 ? '' : 'off'}` }, h('span', { class: 'ctl-label' }, it0 ? `Colour of “${it.label}”` : 'Colour'),
        h('button', { class: `dk-sw none ${now ? '' : 'on'}`, 'aria-label': 'No colour', 'data-tip': 'No colour', onclick: () => setColor(null) }, iconEl('x')),
        ...own, own.length ? h('i', { class: 'dk-sep' }) : null,
        ...SWATCHES.map((c) => sw(c)),
        h('label', { class: `dk-pick ${custom ? 'on' : ''}`, style: custom ? `background:${now};border-style:solid` : '', 'data-tip': 'Any colour …' }, custom ? null : iconEl('plus'), pick));
      if (!it0) for (const b of row.querySelectorAll('button, input')) b.disabled = true;
      return row;
    }
    // the players (the cards of those here today), as the tablet shows them
    function infoEl() {
      const cs = (S().chars || []).filter((c) => c.here);
      const list = cs.length ? cs : ['Player 1', 'Player 2', 'Player 3'].map((name) => ({ name, ac: null, maxHp: null })); // (audit YN34.9: no invented names)
      return h('div', { class: 'dk-info' }, ...list.slice(0, 6).map((c) => h('div', { class: 'dk-pc', style: c.color ? `--cc:${c.color}` : '' },
        c.face ? h('img', { src: c.face, alt: '' }) : h('i', { class: 'dk-face' }),
        h('b', { class: 'ellipsis' }, c.name), h('small', {}, `${FXDATA.current().card.ac} ${c.ac ?? '–'} · HP ${c.hp ? `${c.hp.cur ?? '–'}/${c.hp.max ?? '–'}` : c.maxHp ?? '–'} · Perc. ${c.pp ?? '–'}`))));
    }
    // ---- what can go on a button
    function catalogEl() {
      if (D.source === 'hotbar') return null;
      const q = h('input', { type: 'search', placeholder: 'Find …', value: query, 'aria-label': 'Find a button', spellcheck: 'false' });
      const list = h('div', { class: 'dk-cat-list' });
      const fill = () => {
        const t = query.trim().toLowerCase();
        if (!groups) { list.replaceChildren(h('p', { class: 'hint' }, failed ? 'Didn\'t load' : 'Loading …'), ...(failed ? [h('button', { class: 'btn small dk-retry', onclick: loadCatalog }, iconEl('refresh'), 'Try again')] : [])); return; } // (audit 25 Dec 2026: replaceChildren writes a null out as the word) (audit YK16: never 'Loading …' for ever)
        const shown = groups.filter((g) => g.items.some((it) => !t || it.label.toLowerCase().includes(t) || (it.sub || '').toLowerCase().includes(t)));
        if (!shown.length) { list.replaceChildren(h('p', { class: 'hint' }, 'Nothing found')); return; } // (audit YN34.3)
        list.replaceChildren(...groups.map((g) => {
          const items = g.items.filter((it) => !t || it.label.toLowerCase().includes(t) || (it.sub || '').toLowerCase().includes(t));
          if (!items.length) return null;
          const d = h('details', { class: 'dk-grp', open: !!t || openGroups.has(g.id) || undefined },
            h('summary', {}, g.label, h('small', {}, String(items.length))),
            h('div', { class: 'dk-items' }, ...items.map((it) => {
              const b = h('button', { class: 'dk-item', draggable: true, 'data-tip': it.sub ? `${it.label} (${it.sub})` : it.label, onclick: () => put(it) },
                iconEl(it.icon || ICON_OF[it.kind] || 'square'), h('span', { class: 'ellipsis' }, it.label));
              b.addEventListener('dragstart', (e) => { e.dataTransfer.setData(DRAG, JSON.stringify({ item: it })); e.dataTransfer.effectAllowed = 'copy'; });
              return b;
            })));
          if (!t) d.addEventListener('toggle', () => { if (d.open) openGroups.add(g.id); else openGroups.delete(g.id); });
          return d;
        }).filter(Boolean));
      };
      q.addEventListener('input', () => { query = q.value; fill(); });
      fill();
      return h('div', { class: 'dk-cat' }, q, list);
    }

    // 4.11.6: Delete or Backspace clears the selected square (YN7: with Undo); Ctrl+Z undoes the last change
    const onKey = (e) => {
      if (!dlg.el.isConnected) { window.removeEventListener('keydown', onKey); return; }
      const z = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z';
      // (audit YN34.7) on a square: the arrows move the selection, F2 renames
      const onSq = document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('dk-key') && wrap.contains(document.activeElement);
      if (onSq && D.source !== 'hotbar' && (e.key === 'F2' || /^Arrow(Left|Right|Up|Down)$/.test(e.key)) && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        if (e.key === 'F2') { rename(sel); return; }
        const turn = upright && D.cols > D.rows; // (the preview turned: the arrows follow what is seen)
        const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; const dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
        let c = sel % D.cols; let r = Math.floor(sel / D.cols);
        if (turn) { r += dx; c += dy; } else { c += dx; r += dy; }
        if (c < 0 || r < 0 || c >= D.cols || r >= D.rows) return;
        sel = r * D.cols + c; picked = { page, i: sel }; draw();
        const k = wrap.querySelector(`.dk-key[data-i="${sel}"]`); if (k) k.focus({ preventScroll: true });
        return;
      }
      if (!z && e.key !== 'Delete' && e.key !== 'Backspace') return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (dlg.el.closest('.modal-back') !== [...document.querySelectorAll('.modal-back')].pop()) return; // (a window over it)
      if (z) { e.preventDefault(); e.stopPropagation(); undo(); return; }
      if (D.source === 'hotbar' || !cur()[sel]) return;
      e.preventDefault(); clearAt(sel);
    };
    window.addEventListener('keydown', onKey);
    function draw() {
      const scroll = wrap.querySelector('.dk-cat-list');
      const keep = scroll ? scroll.scrollTop : 0;
      const focused = document.activeElement && document.activeElement.type === 'search';
      // (audit YK16) the keyboard stays where it was: the same square, the same item of the list
      const ae = wrap.contains(document.activeElement) ? document.activeElement : null;
      const back = ae && ae.classList.contains('dk-key') ? `.dk-key[data-i="${ae.dataset.i}"]` : ae && ae.classList.contains('dk-item') ? ae.dataset.tip : null;
      const same = ae && !back ? focusSig(ae) : null; // (audit YN28) any other control (a stepper, a tab, a swatch, a page arrow): the same one again
      // (audit YN16) the GM's devices that show each deck, named in its tab
      const devs = ((S().remote && S().remote.devices) || []).filter((d) => d.role !== 'player');
      const uses = (v) => devs.filter((d) => (d.deck === 'phone' || d.deck === 'tablet' ? d.deck : d.kind === 'tablet' ? 'tablet' : 'phone') === v).map((d) => d.name).join(', ');
      const tabs = h('div', { class: 'seg dk-which' }, ...[['phone', 'Phone deck', 'device-mobile'], ['tablet', 'Tablet deck', 'device-tablet']].map(([v, label, icn]) => h('button', { class: `seg-btn ${which === v ? 'on' : ''}`, 'data-tip': uses(v) || null,
        onclick: async () => { if (which === v) return; await save(true); hist.length = 0; which = v; D = JSON.parse(JSON.stringify(S().remote.decks[which])); page = 0; sel = firstFree(); flags = {}; draw(); loadFlags(); } }, iconEl(icn), h('span', {}, label), uses(v) ? h('small', { class: 'dk-uses ellipsis' }, uses(v)) : null)));
      wrap.replaceChildren(h('div', { class: 'dk-whichrow' }, tabs, h('span', { class: 'grow' }), UI.helpTip('Gamemaster remote')), // (audit YK16: the explanations behind a '?')
        presetsEl(), optsEl(), h('div', { class: `dk-body ${D.source === 'hotbar' ? 'hot' : ''}` }, deckEl(), catalogEl()));
      const sc = wrap.querySelector('.dk-cat-list');
      if (sc) sc.scrollTop = keep;
      if (focused) { const q = wrap.querySelector('.dk-cat input'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }
      else if (back) { const el = back.startsWith('.dk-key') ? wrap.querySelector(back) : [...wrap.querySelectorAll('.dk-item')].find((x) => x.dataset.tip === back); if (el) el.focus({ preventScroll: true }); }
      else if (same) { const el = [...wrap.querySelectorAll('button, input, summary, [tabindex]')].find((x) => focusSig(x) === same && !x.disabled); if (el) el.focus({ preventScroll: true }); }
    }
    const focusSig = (el) => [el.tagName, String(el.className || '').replace(/\b(on|sel|over)\b/g, '').replace(/\s+/g, ' ').trim(), el.getAttribute('aria-label') || '', el.textContent.trim()].join('|');
    sel = firstFree(); // (YN13: it opens on the first empty square)
    draw();
    loadFlags();
    function loadCatalog() {
      failed = false; draw();
      ts.remote('catalog').then((r) => { if (r && Array.isArray(r.groups)) groups = r.groups; else failed = true; draw(); }).catch(() => { failed = true; draw(); });
    }
    loadCatalog();
    return dlg;
  }
  return { open };
})();
