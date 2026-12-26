// Floating panels on the GM screen: the Toolbox tools (Initiative, Countdown, Soundboard, Break)
// open as small windows you can drag anywhere, several at once. They stay open while you use
// the map tools, fold down to their title bar, and come back where you left them.
// gm-play.js gives each panel its own list of refreshers (withBinds), so its controls keep updating.
'use strict';

const FloatPanels = (() => {
  const { h, iconEl, clamp } = UI;
  const KEY = 'floatPanels';

  function create({ host, withBinds, onChange }) {
    const open = new Map(); // id -> { def, el, body, binds, folded }
    // one layer for all panels: inside it they stack freely, as a whole they stay under popovers and menus
    let layer = null;
    const box = () => {
      if (!layer || !layer.isConnected) { layer = h('div', { class: 'fp-layer' }); host().append(layer); }
      return layer;
    };
    let top = 1;
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch {}
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch {} };

    // def: { id, title, icon, build () => element, tips? (a list, or a function giving one) }
    function show(def) {
      let p = open.get(def.id);
      if (p) { front(p); p.el.classList.remove('flash'); void p.el.offsetWidth; p.el.classList.add('flash'); return p; }
      const st = saved[def.id] || {};
      const fold = h('button', { class: 'icon-btn fp-fold', 'aria-label': 'Fold', 'data-tip': 'Fold to the title bar' }, iconEl('chevron-up'));
      const close = h('button', { class: 'icon-btn fp-close', 'aria-label': `Close ${def.title}`, 'data-tip': 'Close' }, iconEl('x'));
      const head = h('header', { class: 'fp-head' }, iconEl(def.icon), h('span', { class: 'fp-title' }, def.title), def.tips ? UI.helpTip(def.title, def.tips) : null, fold, close); // 4.3.1: tips behind a "?"
      const body = h('div', { class: 'fp-body' });
      const el = h('section', { class: 'fp', dataset: { id: def.id }, role: 'dialog', 'aria-label': def.title }, head, body);
      p = { def, el, body, head, binds: [], folded: !!st.folded };
      open.set(def.id, p);
      fill(p);
      box().append(el);
      front(p);
      el.classList.toggle('folded', p.folded);
      place(p, st);
      fold.onclick = () => setFolded(p, !p.folded);
      close.onclick = () => hide(def.id);
      el.addEventListener('pointerdown', () => front(p), true);
      // a panel that grows (a wider turn order) stays on the screen
      // (14 Dec 2026: on the next frame, not inside the observer: keepInside may give the body a max height, and a panel
      // resized by its own observer made the browser report "ResizeObserver loop completed with undelivered notifications")
      if (window.ResizeObserver) { p.ro = new ResizeObserver(() => { if (p.roT) return; p.roT = requestAnimationFrame(() => { p.roT = 0; if (p.el.isConnected && !p.el.classList.contains('dragging')) { besidePreview(p); keepInside(p); } }); }); p.ro.observe(el); } // (B2: and off the preview, e.g. Initiative once its turn order is in)
      drag(p, head);
      onChange();
      return p;
    }
    function fill(p) {
      p.binds = [];
      p.body.innerHTML = '';
      withBinds(p.binds, () => {
        p.body.append(p.def.build());
        // a panel may show something in its title bar while folded (Snapshots: the timeline in one line)
        const old = p.head.querySelector('.fp-extra');
        if (old) old.remove();
        if (p.def.headExtra) { const x = p.def.headExtra(); if (x) { x.classList.add('fp-extra'); p.head.querySelector('.fp-title').after(x); } }
      });
    }
    function hide(id) {
      const p = open.get(id);
      if (!p) return;
      remember(p);
      if (p.ro) p.ro.disconnect();
      p.el.remove();
      open.delete(id);
      onChange();
    }
    function toggle(def) { if (open.has(def.id)) hide(def.id); else show(def); }
    function setFolded(p, on) {
      p.folded = on;
      p.el.classList.toggle('folded', on);
      p.el.querySelector('.fp-fold').replaceChildren(iconEl(on ? 'chevron-down' : 'chevron-up'));
      remember(p);
      keepInside(p);
      onChange(); // (audit YP23: a folded Cartographer lets the battlemap play again)
    }
    // bring to the front without moving it in the page (moving it would swallow the click that started it)
    function front(p) { if (Number(p.el.style.zIndex) !== top) p.el.style.zIndex = String(++top); }
    function remember(p) {
      saved[p.def.id] = { x: parseFloat(p.el.style.left) || 0, y: parseFloat(p.el.style.top) || 0, folded: p.folded };
      save();
    }
    // where it opens: where it was last time, or next to the table controls (a little lower for each open panel)
    function place(p, st) {
      const r = host().getBoundingClientRect();
      const n = open.size - 1;
      const pv = previewBox(r);
      const own = (st.x == null || p.def.placeAlways) && p.def.place ? p.def.place(r, p.el) : null; // a panel may say where it opens first (Prototype 17: or every time)
      const x = own ? own.x : st.x != null ? st.x : pv ? pv.x - (p.el.offsetWidth || 300) - 12 : r.width - 212 - 24 - 300 - 12;
      const y = own ? own.y : st.y != null ? st.y : 12 + n * 36;
      p.el.style.left = `${x}px`;
      p.el.style.top = `${y}px`;
      besidePreview(p);
      // (YG7) it covers an open panel: left of all it would cover, when there is room (its own groups at its side count too)
      const wide = (q) => { const b = q.el.getBoundingClientRect(); return Math.max(b.right, ...[...q.el.querySelectorAll('.fp-groups')].map((g) => g.getBoundingClientRect().right)); };
      const covers = () => { const a = p.el.getBoundingClientRect(); const ar = wide(p); return [...open.values()].filter((q) => { if (q === p) return false; const b = q.el.getBoundingClientRect(); return a.left < wide(q) && ar > b.left && a.top < b.bottom && a.bottom > b.top; }); };
      const first = st.x == null && !p.def.placeAlways; const x0 = p.el.style.left; // (a place the GM gave it stays)
      for (let i = 0, list = first ? covers() : []; list.length; list = covers()) {
        const a = p.el.getBoundingClientRect(); const to = Math.min(...list.map((q) => q.el.getBoundingClientRect().left)) - 12 - (wide(p) - a.left) - host().getBoundingClientRect().left;
        if (++i > 8 || to < 8) { p.el.style.left = x0; break; }
        p.el.style.left = `${Math.round(to)}px`;
      }
      // UI audit VH1: never on top of another panel's title bar (each remembers its own place, and those were often
      // the same corner): a step down and to the left until its title bar is free
      for (let i = 0; i < 10; i++) {
        const px = parseFloat(p.el.style.left) || 0; const py = parseFloat(p.el.style.top) || 0;
        const hit = [...open.values()].some((q) => q !== p && Math.abs((parseFloat(q.el.style.left) || 0) - px) < 30 && Math.abs((parseFloat(q.el.style.top) || 0) - py) < 30);
        if (!hit) break;
        p.el.style.left = `${Math.max(0, px - 30)}px`; p.el.style.top = `${py + 34}px`;
      }
      keepInside(p);
    }
    // B2: the preview of the TV (the table controls, top right) is never covered by a panel. One that would lie on it
    // (where it was last time, where its own rule puts it, or the preview grew under it) moves just left of it.
    function previewBox(r) {
      const t = document.getElementById('table-ctl');
      if (!t || !t.offsetWidth) return null;
      const b = t.getBoundingClientRect(); const col = t.querySelector('.fl-col'); // (with Floors and Travel beside it: a panel lay on them)
      const left = col && col.offsetWidth ? Math.min(b.left, col.getBoundingClientRect().left) : b.left;
      return { x: left - r.left, y: b.top - r.top, w: b.right - left, h: b.height };
    }
    // (26 Dec 2026, Glinn: Draw's floor tiles may lie on it, to free the workspace: overPreview)
    function besidePreview(p) {
      if (p.def.overPreview) return false;
      const b = previewBox(host().getBoundingClientRect());
      if (!b) return false;
      const x = parseFloat(p.el.style.left) || 0; const y = parseFloat(p.el.style.top) || 0;
      const w = p.el.offsetWidth || 300; const hh = p.el.offsetHeight || 40;
      if (!(x < b.x + b.w && x + w > b.x && y < b.y + b.h && y + hh > b.y)) return false;
      p.el.style.left = `${Math.max(0, Math.round(b.x - w - 12))}px`;
      return true;
    }
    // the preview was made bigger: the open panels it now reaches move aside
    function avoidPreview() { for (const p of open.values()) if (besidePreview(p)) { keepInside(p); remember(p); } }
    // UI audit VC1: the search line at the top lies over the panels: a panel that reaches under it starts below it
    // (the Conversation panel's title bar, its gear and its "?" were hidden; a panel dragged there could not be closed)
    function belowSearch(r, x, w) {
      const bar = document.querySelector('#cmdk .ck-bar');
      if (!bar || !bar.offsetWidth) return 0;
      const b = bar.getBoundingClientRect();
      return x < b.right - r.left && x + w > b.left - r.left ? Math.max(0, Math.round(b.bottom - r.top + 6)) : 0;
    }
    // YI34: the hotbar below a panel stays free (every slot clickable): a panel over it ends above its top edge
    function aboveHotbar(r, x, w) {
      const bar = document.querySelector('#hotbar:not(.folded):not([hidden]) .hb-bar');
      if (!bar || !bar.offsetWidth) return Infinity;
      const b = bar.getBoundingClientRect();
      const top = b.top - r.top;
      if (top < r.height / 2 || !(x < b.right - r.left && x + w > b.left - r.left)) return Infinity; // (moved up or to the side: not below the panel)
      return Math.round(top - 8);
    }
    function keepInside(p) {
      const r = host().getBoundingClientRect();
      // (bug hunt PA1, 30 Nov 2026) the maps are away (the Campaign page, Home): their area measures nothing, and every
      // open panel was pushed into its top left corner and stayed there
      if (!(r.width > 0 && r.height > 0)) return;
      const w = p.el.offsetWidth || 300; const hh = p.el.querySelector('.fp-head').offsetHeight || 40;
      const x = clamp(parseFloat(p.el.style.left) || 0, 0, Math.max(0, r.width - w));
      const top = belowSearch(r, x, w);
      let y = clamp(parseFloat(p.el.style.top) || 0, top, Math.max(top, r.height - hh));
      // (audit YB3) a panel that grows (Initiative while fighters come in) moves up so its bottom stays above the map bar;
      // taller than the room from the search line down, its body scrolls
      const vp = document.getElementById('viewport');
      const bottom = Math.min((vp && vp.offsetHeight ? vp.getBoundingClientRect().bottom - r.top : r.height) - 8, p.def.id === 'atlas' ? Infinity : aboveHotbar(r, x, w)); // (YI34; the Cartographer has the screen to itself: ending above the bar, its map ran out of its frame)
      const frame = p.el.offsetHeight - p.el.clientHeight; // the borders
      const need = p.folded ? hh + frame : hh + frame + p.body.scrollHeight;
      if (y + need > bottom) y = Math.max(top, bottom - need);
      p.body.style.maxHeight = !p.folded && y + need > bottom ? `${Math.max(60, Math.floor(bottom - y - hh - frame))}px` : '';
      p.el.style.left = `${Math.round(x)}px`;
      p.el.style.top = `${Math.round(y)}px`;
    }
    function drag(p, head) {
      head.addEventListener('pointerdown', (e) => {
        // (YC31) a press on a button in the folded bar (a snapshot chip) that moves more than a few pixels drags the panel and does not click
        const btn = e.button === 0 && e.target.closest('button');
        if (e.button !== 0 || (btn && !btn.closest('.fp-extra'))) return;
        if (!btn) e.preventDefault();
        const sx = e.clientX; const sy = e.clientY;
        const ox = parseFloat(p.el.style.left) || 0; const oy = parseFloat(p.el.style.top) || 0;
        let going = false; let raf = 0; let at = null;
        const put = () => { raf = 0; if (!at) return; p.el.style.left = `${at[0]}px`; p.el.style.top = `${at[1]}px`; at = null; keepInside(p); }; // (22 Dec 2026: once a picture; a fast mouse asked for several, each measured the page)
        const go = (id) => { going = true; try { head.setPointerCapture(id); } catch {} p.el.classList.add('dragging'); };
        if (!btn) go(e.pointerId);
        const eat = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
        const move = (ev) => {
          if (!going) {
            if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
            go(ev.pointerId); head.addEventListener('click', eat, true);
          }
          at = [ox + ev.clientX - sx, oy + ev.clientY - sy]; if (!raf) raf = requestAnimationFrame(put);
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          window.removeEventListener('pointercancel', up);
          if (!going) return;
          if (raf) { cancelAnimationFrame(raf); put(); }
          setTimeout(() => head.removeEventListener('click', eat, true), 0);
          p.el.classList.remove('dragging');
          if (besidePreview(p)) keepInside(p); // (VH1: dropped on the TV preview it moves aside now, not at its next change of size)
          remember(p);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
      });
      head.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) setFolded(p, !p.folded); });
    }
    // controls follow the state (and clocks tick)
    function refresh() {
      for (const p of open.values()) withBinds(p.binds, () => { for (const f of [...p.binds]) f(); });
    }
    function rebuild(id) { const p = open.get(id); if (p) fill(p); }
    addEventListener('resize', () => { for (const p of open.values()) keepInside(p); });
    setInterval(() => { if (open.size && document.body.dataset.screen === 'play' && !window.__tsMoving) refresh(); }, 250); // (4.8: not while the map moves) // not while the maps are away

    return {
      show, hide, toggle, refresh, rebuild, avoidPreview,
      isOpen: (id) => open.has(id),
      isFolded: (id) => !!(open.get(id) && open.get(id).folded),
      ids: () => [...open.keys()],
      closeAll: () => { for (const id of [...open.keys()]) hide(id); },
      // (UI audit VH1, Glinn: Esc closes a panel only while the mouse is over it) the panel at a point of the window
      at: (x, y) => { const el = document.elementFromPoint(x, y); const f = el && el.closest ? el.closest('.fp') : null; return f && open.has(f.dataset.id) ? f.dataset.id : null; },
    };
  }

  return { create };
})();
