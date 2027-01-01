// Small UI toolkit shared by the GM screens: elements, tooltips, toasts,
// context menus, a text prompt, and thumbnails.
'use strict';

const UI = (() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  function h(tag, attrs = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
      else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(e.dataset, v);
      else if (v === true) e.setAttribute(k, '');
      else e.setAttribute(k, v);
    }
    for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
    return e;
  }
  const iconEl = (name, cls) => { const s = h('span', { class: 'ico', html: icon(name, cls) }); return s.firstChild; };
  // 2.4: a long file name wraps onto up to three lines instead of making its panel wider: it may break after
  // _ - . and before a capital or a number (AsteroidDiskIron02_01_Regular_Red → Asteroid·Disk·Iron02_·01_·Regular_·Red),
  // the whole name shows on hover
  function wrapName(text, cls = '', tag = 'span') {
    const str = String(text ?? '');
    const el = h(tag, { class: `wrap-name ${cls}`.trim(), 'data-tip': str.length > 24 ? str : null });
    str.split(/(?<=[_\-./])|(?<=[a-z])(?=[A-Z0-9])/).forEach((part, i) => { if (i) el.append(document.createElement('wbr')); el.append(part); });
    return el;
  }
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const round = (v, d = 0) => { const k = 10 ** d; return Math.round(v * k) / k; };

  // ---------- tooltips: data-tip="Label" data-key="R" ----------
  const tip = h('div', { id: 'tooltip', role: 'tooltip' });
  let tipTimer = null;
  let tipFor = null;
  function showTip(target) {
    const label = target.dataset.tip;
    if (!label || (menuOpen() && !target.closest('#menu')) || (target.matches('.rail-btn.is-open, .rail-btn.is-tool') && document.querySelector('#pop.on'))) return; // (an open menu: no tip of the button under it over its lines; nor of the rail button whose panel is open: it lay over the panel's title)
    tip.innerHTML = `<span>${esc(label)}</span>${target.dataset.key ? `<kbd>${esc(target.dataset.key)}</kbd>` : ''}`;
    tip.classList.add('on');
    const r = target.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const side = target.dataset.tipSide || (target.closest('#rail') ? 'right' : 'bottom');
    let x; let y;
    if (side === 'right') { x = r.right + 8; y = r.top + r.height / 2 - t.height / 2; if (x + t.width > innerWidth - 4 && r.left - t.width - 8 >= 4) x = r.left - t.width - 8; }
    else if (side === 'left') { x = r.left - t.width - 8; y = r.top + r.height / 2 - t.height / 2; }
    else if (side === 'top') { x = r.left + r.width / 2 - t.width / 2; y = r.top - t.height - 8; }
    else { x = r.left + r.width / 2 - t.width / 2; y = r.bottom + 8; if (y + t.height > innerHeight - 4 && r.top - t.height - 8 >= 4) y = r.top - t.height - 8; } // (YS24.1: no room below → above, never over its own button)
    tip.style.left = `${clamp(x, 4, innerWidth - t.width - 4)}px`;
    tip.style.top = `${clamp(y, 4, innerHeight - t.height - 4)}px`;
  }
  // (YS24.2) once a tip has shown, the next one within 0.6 s shows at once (sliding along the rail)
  let tipSeen = 0;
  function hideTip() { clearTimeout(tipTimer); if (tip.classList.contains('on')) tipSeen = performance.now(); tip.classList.remove('on'); tipFor = null; }
  const tipSoon = (t) => { tipFor = t; tipTimer = setTimeout(() => showTip(t), performance.now() - tipSeen < 600 ? 40 : 380); };
  document.addEventListener('pointerover', (e) => {
    const t = e.target.closest('[data-tip]');
    if (t === tipFor) return;
    hideTip();
    if (!t) return;
    tipSoon(t);
  });
  // (YS24.1) Tab onto a button shows its tip too (only a keyboard focus, not a click's)
  document.addEventListener('focusin', (e) => {
    const t = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
    if (!t || t === tipFor || !e.target.matches(':focus-visible')) return;
    hideTip(); tipSoon(t);
  });
  document.addEventListener('focusout', (e) => { if (tipFor && tipFor.contains(e.target) && !(e.relatedTarget && tipFor.contains(e.relatedTarget))) hideTip(); });
  document.addEventListener('pointerdown', hideTip, true);
  document.addEventListener('keydown', hideTip, true);
  // YS1: a fold opened by a click (or Enter on its title) fades in; one rebuilt already open does not blink again
  document.addEventListener('click', (e) => {
    const s = e.target.closest && e.target.closest('details > summary'); const d = s && s.parentElement;
    if (!d || d.open) return;
    d.classList.add('fold-anim'); setTimeout(() => d.classList.remove('fold-anim'), 300);
  }, true);

  // ---------- YS12.4: a row of segments is one Tab stop (the picked one); Left and Right pick the next ----------
  // segRove after each paint; segKeys once (the keys stay in the row: they do not nudge a token behind it)
  function segRove(wrap) {
    const kids = [...wrap.children]; const on = kids.find((b) => b.classList.contains('on') && !b.disabled) || kids.find((b) => !b.disabled);
    for (const b of kids) b.tabIndex = b === on ? 0 : -1;
  }
  function segKeys(wrap) {
    wrap.addEventListener('keydown', (e) => {
      const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!dir || e.altKey || e.ctrlKey || e.metaKey) return;
      const all = [...wrap.children].filter((b) => !b.disabled); const i = all.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault(); e.stopPropagation();
      const next = all[(i + dir + all.length) % all.length];
      next.focus(); next.click();
    });
  }

  // ---------- 4.3: a "?" with the handy things a panel can do (shown while the mouse is on it) ----------
  // items: a list of short tips, or a function giving them (the tips for the tab or mode that is open)
  // Prototype 25: the "?" of a panel opens the Guide's Help page at that panel (one searchable place instead of a
  // pop-up per panel). `items` stays in the call: the Help page collects the same lists.
  function helpTip(title) {
    const name = () => (typeof title === 'function' ? title() : title);
    const q = h('button', { type: 'button', class: 'help-q', 'aria-label': `Help: ${typeof title === 'function' ? 'this panel' : title}`, 'data-tip': 'Help for this panel' }, '?');
    q.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (typeof Guide !== 'undefined') Guide.open('help', name()); });
    return q;
  }

  // ---------- toasts ----------
  let toastBox = null;
  function toast(text, { undo, undoLabel, ms = 5000, kind, action, actions } = {}) {
    if (!toastBox) return;
    // (YT10.2) the same plain message again restarts the one on screen (it stacked up and pushed out the one that mattered)
    if (!undo && !action && !(actions && actions.length)) {
      const same = [...toastBox.children].find((x) => x._text === text && x._plain && !x.classList.contains('out'));
      if (same) { same.classList.remove('again'); void same.offsetWidth; same.classList.add('again'); same._left = kind === 'error' ? Math.max(ms, 9000) : ms; same._run(); return same; }
    }
    const t = h('div', { class: `toast ${kind || ''}` }, kind === 'error' ? iconEl('alert-triangle') : null, h('span', {}, text)); // (YT10.3: an error has its alert icon)
    t._text = text; t._plain = !undo && !action && !(actions && actions.length);
    for (const a of [action, ...(actions || [])]) if (a) t.append(h('button', { class: 'toast-undo', 'data-tip': a.tip || null, onclick: () => { t.remove(); a.run(); } }, a.label)); // (YB2: one or more; YC32: a tip says the rest)
    if (undo) {
      t.append(h('button', {
        class: 'toast-undo',
        onclick: async () => {
          t.remove(); const r = await undo();
          if (r && r.later) toast('Other changes came after it: use Undo on the rail', { ms: 4000 }); else if (r && r.gone) toast('Already undone', { ms: 1800 }); // (YT1: its own step or none)
          else if (r && r.ok === false) toast(r.error || 'That could not be undone', { kind: 'error' }); // (YT10.4: a failed Undo says so; a good one says what came back)
          else toast(r && r.what ? `Undone: ${r.what}` : r && typeof r.label === 'string' && r.label ? r.label : 'Undone', { ms: 1400 });
        },
      }, iconEl('arrow-back-up'), undoLabel || 'Undo')); // (YG29: a trigger's says Undo all)
    }
    if (kind === 'error') t.append(h('button', { class: 'toast-x', 'aria-label': 'Close', 'data-tip': 'Close', onclick: () => t._go() }, iconEl('x'))); // (YT10.3)
    // (YB12: the others slide up instead of jumping, and the one pushed out fades)
    const shown = () => [...toastBox.children].filter((x) => !x.classList.contains('out'));
    const was = new Map(shown().map((x) => [x, x.getBoundingClientRect().top]));
    toastBox.append(t);
    // UI audit VH3: when a fourth comes, the oldest one without a button goes; one with Undo only when all have one
    // (YT10.1: it fades and the stack closes the gap, as when one ends by itself)
    while (shown().length > 3) { const l = shown(); const plain = l.find((x) => x !== t && !x.querySelector('.toast-undo')); (plain || l[0])._go(); }
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (const [x, top] of was) { const d = top - x.getBoundingClientRect().top; if (x.isConnected && Math.abs(d) > 1 && x.animate) x.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 180, easing: 'ease-out' }); }
    }
    // VH3: it waits while the mouse is on it; an error stays long enough to be read
    t._left = kind === 'error' ? Math.max(ms, 9000) : undo ? Math.max(ms, 5000) : ms; let since = 0; let timer = 0; // (YT17: every Undo stays at least 5 s)
    // (YT10.1) a leaving toast fades, then folds to nothing, so the others slide into its place instead of jumping
    const go = () => {
      if (t.classList.contains('out')) return; clearTimeout(timer);
      t.style.height = `${t.offsetHeight}px`; void t.offsetWidth; t.classList.add('out');
      setTimeout(() => t.remove(), 420);
    };
    t._go = go;
    t._run = () => { since = performance.now(); clearTimeout(timer); timer = setTimeout(go, t._left); };
    t._hold = () => { clearTimeout(timer); t._left = Math.max(1200, t._left - (performance.now() - since)); };
    t._run();
    return t;
  }
  // (toasts let clicks through, so "the mouse is on it" is read from where the mouse is)
  document.addEventListener('mousemove', (e) => {
    if (!toastBox || !toastBox.firstChild) return;
    for (const t of toastBox.children) {
      if (!t._run || t.classList.contains('out')) continue;
      const r = t.getBoundingClientRect();
      const over = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (over !== !!t._over) { t._over = over; if (over) t._hold(); else t._run(); }
    }
  }, true);

  // ---------- sliders: one set for every panel (YS9, YS15) ----------
  // rangeKit(input, out, o) gives a range and the number beside it what every slider has: a click on the number types
  // it (60 for "60%"), and, where the slider has a default (o.def), a small arrow after the number while it is off
  // that default; one click puts it back. o.set(v, how) takes a typed or restored value ('typed' / 'def'); without it
  // the range fires its own input and change events, so the panel's listeners take it as a drag.
  // (bug hunt GM8, 30 Nov 2026) a percent slider is a share of 1 whatever its top is; a slider whose number is not its
  // own value says how to show and take one (o.typed {show, take}), or takes none (false)
  function rangeKit(input, out, o = {}) {
    const text = (v) => String(o.fmt ? o.fmt(v) : v);
    const step = () => Number(input.step) || 0.01;
    const put = (v, how) => {
      out.textContent = text(v);
      if (o.set) o.set(v, how);
      else { input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); }
      sync();
    };
    const def = o.def != null && Number.isFinite(Number(o.def)) ? Number(o.def) : null;
    const back = def == null ? null : h('button', { type: 'button', class: 'icon-btn ctl-back', hidden: true, 'aria-label': `${o.aria || o.label || 'Slider'}: back to ${text(def)}`, 'data-tip': `Back to ${text(def)}`,
      onclick: (e) => { e.preventDefault(); e.stopPropagation(); reset(); } }, iconEl('rotate'));
    function reset() { if (def == null) return; input.value = def; put(Number(input.value), 'def'); }
    function sync() { if (back) back.hidden = Math.abs(Number(input.value) - def) < step() / 2; }
    input.addEventListener('input', sync);
    if (o.typed !== false && /\d/.test(text(Number(input.max)))) {
      const T = o.typed && typeof o.typed === 'object' ? o.typed : null;
      const top = Number(input.max);
      const share = !T && /%/.test(text(top)) && (top <= 2.5 || Math.abs(parseFloat(String(text(1)).replace(/[^0-9.-]/g, '')) - 100) < 0.5); // (shown as a share of 1)
      out.classList.add('typed'); out.dataset.tip = 'Click to type it';
      out.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        const cur = Number(input.value);
        const field = h('input', { type: 'text', class: 'ctl-type', inputmode: 'decimal', value: String(round(T ? T.show(cur) : share ? cur * 100 : cur, 2)), 'aria-label': o.aria || o.label || input.getAttribute('aria-label') || '', spellcheck: 'false' });
        let over = false; const was = field.value; // (taking the field away blurs it: once is enough)
        const done = (take) => {
          if (over || !field.isConnected) return;
          over = true;
          const raw = String(field.value).replace(',', '.').replace(/[^0-9.-]/g, '');
          field.replaceWith(out);
          const n = Number(raw);
          if (!take || raw === '' || !Number.isFinite(n) || field.value === was) return; // (audit 25 Dec 2026: nothing typed, nothing set: a click on the number and one beside it brought a value beyond the slider's ends to its end)
          const st = step();
          input.value = clamp(Math.round((T ? T.take(n) : share ? n / 100 : n) / st) * st, Number(input.min), Number(input.max));
          put(Number(input.value), 'typed');
        };
        field.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') { ev.preventDefault(); done(true); } else if (ev.key === 'Escape') { ev.preventDefault(); done(false); } });
        field.addEventListener('blur', () => done(true));
        out.replaceWith(field); field.focus(); field.select();
      });
    }
    sync();
    return { back, reset, sync };
  }
  // slider(bind, o): the panels' slider (label, number, range), o as rangeKit's plus min, max, step, get, set(v, key),
  // icon, tip, key, mark. bind(fn) runs fn now and whenever the panel refreshes. A double click on the name also restores.
  function slider(bind, o) {
    const out = h('output');
    const input = h('input', { type: 'range', min: o.min, max: o.max, step: o.step || 0.01, 'aria-label': o.aria || o.label }); // (8 Dec 2026: o.aria, a name of its own where the label alone is not unique, as Wobble's Speed)
    const key = o.key || `sl-${o.label}-${Math.random().toString(36).slice(2, 6)}`; // (YC35: o.key, a Layers row's own key)
    const text = (v) => String(o.fmt ? o.fmt(v) : v);
    input.addEventListener('input', () => { const v = Number(input.value); out.textContent = text(v); o.set(v, key); });
    const kit = rangeKit(input, out, { fmt: o.fmt, typed: o.typed, def: o.def, label: o.label, aria: o.aria, set: (v, how) => o.set(v, `${key}-${how}`) });
    bind(() => {
      const v = o.get();
      if (v == null) return;
      if (document.activeElement !== input) input.value = v;
      out.textContent = text(Number(input.value));
      kit.sync();
    });
    const name = h('span', { class: 'ctl-label' }, o.icon ? iconEl(o.icon) : null, o.label);
    if (kit.back) name.addEventListener('dblclick', (e) => { e.preventDefault(); kit.reset(); });
    const mark = o.mark != null ? h('i', { class: 'ctl-mark', style: `--at: ${(o.mark - o.min) / (o.max - o.min)}` }) : null; // (YE18: a tick where something changes)
    return h('label', { class: `ctl ctl-slider${kit.back ? ' has-def' : ''}`, 'data-tip': o.tip || null }, name, input, out, kit.back, mark); // (o.tip: what a label in brackets used to explain, UI audit VJ10)
  }

  // ---------- context menu ----------
  const menu = h('div', { id: 'menu', role: 'menu' });
  // (YS17) what opened a menu, question or panel by keyboard gets the keyboard back when it closes (a mouse click
  // leaves the focus alone, VB1)
  let lastKey = false;
  window.addEventListener('keydown', () => { lastKey = true; }, true);
  document.addEventListener('pointerdown', () => { lastKey = false; }, true);
  function keyOpener() { const a = document.activeElement; return lastKey && a && a !== document.body && !menu.contains(a) ? a : null; }
  function giveBack(el, from) {
    if (!el || !el.isConnected || !lastKey) return;
    const a = document.activeElement;
    if (!a || a === document.body || (from && from.contains(a))) el.focus({ preventScroll: true });
  }
  let menuFrom = null;
  // (Glinn 25 Dec 2026: Move to … with every folder) o.find: the words in a field on top; typing there leaves only the lines
  // marked "find" that hold every word, Enter takes the first of them, Esc closes the menu
  function menuFind(label, hits) {
    const fold = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    for (const x of hits) x.text = fold(x.text);
    const none = h('div', { class: 'menu-head', hidden: true }, 'Nothing found');
    const first = () => hits.find((x) => !x.el.hidden);
    const input = h('input', { class: 'menu-find', type: 'search', placeholder: label, 'aria-label': label, spellcheck: 'false', autocomplete: 'off' });
    const draw = () => {
      const words = fold(input.value).split(/\s+/).filter(Boolean);
      for (const x of hits) { x.el.hidden = !words.every((w) => x.text.includes(w)); x.el.classList.remove('next'); }
      const f = first(); if (f) f.el.classList.add('next');
      none.hidden = !!f; menu.scrollTop = 0;
    };
    input.addEventListener('input', draw);
    input.addEventListener('keydown', (e) => {
      if (['ArrowDown', 'ArrowUp', 'Tab'].includes(e.key)) return; // (the menu's own)
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); }
      if (e.key === 'Enter') { e.preventDefault(); const f = first(); if (f && !e.repeat && !e.isComposing) f.el.click(); }
    });
    draw();
    return [input, none];
  }
  // (YS10) o.back: the button it drops from (a pick-one list): its current line gets the keyboard, and Esc or a pick
  // hands the keyboard back to the button; o.width: at least as wide as that button
  // (YC33) o.above: a button's rect; the menu ends 8 px above it, whatever its length
  // (Glinn 25 Dec 2026) o.stays: about a map or a chapter in the list, not about what lies on the open map: another map
  // opening does not close it (menuLeftMap)
  function openMenu(x, y, items, o = {}) {
    const { above } = o;
    if (skipOpen && skipOpen.el === downEl && performance.now() - skipOpen.t < 600) { skipOpen = null; return; } // (VH6: this click was on the button whose menu it just closed)
    skipOpen = null;
    menuFrom = keyOpener() || (menuOpen() ? menuFrom : null);
    menu.innerHTML = '';
    menu.classList.remove('drop', 'off'); clearTimeout(menuOff); menu.style.minWidth = o.width ? `${Math.min(360, Math.round(o.width))}px` : ''; // (Beta 3.68: a menu dropping out of the token sheet's More sets these)
    backTo = o.back || null; stays = !!o.stays;
    // (YS14) a menu that holds a choice marks the current line with the same orange check, at the left, whatever its
    // icon; the line stays bright and can be picked
    const marks = items.some((it) => it && typeof it === 'object' && 'checked' in it && !it.header);
    const hits = []; // (o.find)
    for (const it of items) {
      if (it === '-') { menu.append(h('div', { class: 'menu-sep' })); continue; }
      if (it.header) { menu.append(h('div', { class: 'menu-head' }, it.header)); continue; }
      if (it.el) { menu.append(it.el); continue; } // (17 Dec 2026: a row of its own, as travel's Catch up with its distance)
      const line = h('button', {
        class: `menu-item ${it.danger ? 'danger' : ''} ${it.checked ? 'checked' : ''}`,
        role: marks ? 'menuitemcheckbox' : 'menuitem',
        'aria-checked': marks ? String(!!it.checked) : null,
        disabled: it.disabled,
        'data-tip': it.tip || null, // (audit YA39: a greyed line can say why)
        onclick: () => { closeMenu(true); it.action(); },
      }, marks ? h('span', { class: 'menu-ck' }, it.checked ? iconEl('check') : null) : null,
      it.icon ? swatchIcon(it) : h('span', { class: 'menu-pad' }), h('span', { class: 'grow' }, it.label), it.key ? h('kbd', {}, it.key) : null);
      menu.append(line);
      if (o.find && it.find) hits.push({ el: line, text: it.label });
    }
    const field = hits.length ? menuFind(o.find, hits) : null;
    if (field) { const head = menu.firstElementChild; if (head && head.classList.contains('menu-head')) head.after(...field); else menu.prepend(...field); }
    menu.classList.add('on');
    const r = menu.getBoundingClientRect();
    if (field) menu.style.minWidth = `${Math.ceil(r.width)}px`; // (as wide as with every line)
    menu.style.left = `${clamp(x, 4, innerWidth - r.width - 4)}px`;
    menu.style.top = `${clamp(above ? above.top - 8 - r.height : y, 4, innerHeight - r.height - 4)}px`;
    const first = (o.back && menu.querySelector('.menu-item.checked:not([disabled])')) || menu.querySelector('.menu-item:not([disabled])');
    if (field) field[0].focus({ preventScroll: true });
    else if (first) first.focus({ preventScroll: true });
    opener = downEl;
  }
  // UI audit VH6: a menu's own button closes it (the press closed it and the click opened it again); arrow keys walk
  // its lines; Esc closes it on every screen and inside every dialog
  let downEl = null; let opener = null; let skipOpen = null; let backTo = null; let stays = false;
  menu.addEventListener('keydown', (e) => {
    const field = menu.querySelector('.menu-find'); // (the mouse is on a line: what is typed still goes into the field)
    if (field && e.target !== field && !e.ctrlKey && !e.altKey && !e.metaKey && (e.key === 'Backspace' || (e.key.length === 1 && e.key !== ' '))) { e.stopPropagation(); field.focus({ preventScroll: true }); return; }
    const list = [...menu.querySelectorAll('.menu-item:not([disabled]):not([hidden])')];
    const i = list.indexOf(document.activeElement);
    const to = e.key === 'ArrowDown' ? (i + 1) % list.length : e.key === 'ArrowUp' ? (Math.max(i, 0) - 1 + list.length) % list.length : e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : -1;
    if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); closeMenu(); return; } // (YS17: Tab closes it instead of walking out of it)
    if (to < 0 || !list.length) return;
    e.preventDefault(); e.stopPropagation();
    list[to].focus({ preventScroll: true });
  });
  // (YS22.2) the line under the mouse takes the keyboard, so Enter runs the line that is lit
  menu.addEventListener('pointermove', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('.menu-item:not([disabled])') : null;
    if (!e.movementX && !e.movementY && document.activeElement && document.activeElement.classList.contains('menu-find')) return; // (the lines moved under a resting mouse)
    if (b && document.activeElement !== b) b.focus({ preventScroll: true });
  });
  // (YS22.3) a menu does not stay floating when the map zooms, a list scrolls or the window changes size
  window.addEventListener('wheel', (e) => { if (menuOpen() && !(e.target && e.target.closest && e.target.closest('#menu'))) closeMenu(); }, { capture: true, passive: true });
  window.addEventListener('resize', () => closeMenu());
  // (YS22.4) a menu that belongs to a button drops just under it, opened by mouse or keyboard
  const menuAt = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.bottom + 4]; };
  // (not in the capture phase: a small box opened from a menu and lying on it, as the token sheet's Lines, takes its
  // Esc first; a dialog asks menuOpen() itself, below)
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !menu.classList.contains('on')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    closeMenu(true);
  });
  function swatchIcon(it) {
    const i = iconEl(it.icon, it.swatch ? 'fill' : '');
    if (it.swatch) i.style.color = it.swatch;
    return i;
  }
  // (YT9.4: a menu fades out quickly instead of snapping away; it is closed at once for everything that asks)
  // (YS10) refocus: by the keyboard or a pick: the keyboard goes back to the pick-one button it dropped from
  let menuOff = 0;
  function closeMenu(refocus) {
    if (!menu.classList.contains('on')) return;
    menu.classList.remove('on'); menu.classList.add('off');
    clearTimeout(menuOff); menuOff = setTimeout(() => menu.classList.remove('off'), 120);
    const b = backTo; backTo = null;
    const from = menuFrom; menuFrom = null;
    if (refocus && b && b.isConnected) b.focus({ preventScroll: true });
    else giveBack(from, menu); // (YS17)
  }
  const menuOpen = () => menu.classList.contains('on');
  // (Glinn 25 Dec 2026) another map opened: a menu about the one before goes (in a copy of the map its lines changed the
  // copy's thing). One of a dialog's own stays with it
  function menuLeftMap() { if (menuOpen() && !stays && !document.querySelector('.modal-back')) closeMenu(); }
  document.addEventListener('pointerdown', (e) => {
    const el = e.target && e.target.closest ? e.target.closest('button, [role="button"]') : null;
    if (menuOpen() && !e.target.closest('#menu')) {
      if (e.button === 0 && el && el === opener) skipOpen = { el, t: performance.now() };
      closeMenu();
    }
    downEl = el;
  }, true);
  // (the skip is for the click of that one press only: once it is over, the next thing may open a menu again)
  window.addEventListener('click', () => { setTimeout(() => { skipOpen = null; }, 0); }, true);

  // (YS19) a − or + held down keeps counting: after 0.4 s a step every 80 ms; the click of a short press is one step.
  // It stops wherever the mouse is let go (the panel may be built anew under it).
  function holdRepeat(btn, step) {
    let held = false; let t = 0;
    const stop = () => { clearTimeout(t); clearInterval(t); t = 0; window.removeEventListener('pointerup', stop, true); window.removeEventListener('pointercancel', stop, true); window.removeEventListener('blur', stop); };
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || btn.disabled) return;
      held = false; stop();
      t = setTimeout(() => { held = true; step(); t = setInterval(step, 80); }, 400);
      window.addEventListener('pointerup', stop, true); window.addEventListener('pointercancel', stop, true); window.addEventListener('blur', stop);
    });
    btn.addEventListener('click', (e) => { if (held) { held = false; e.preventDefault(); return; } step(); });
    return btn;
  }

  // (YS23.1) a dialog fades out instead of cutting away: it is gone at once for everything that asks (Esc, Enter, the
  // next dialog, every look for .modal), and a still copy of it fades in its place. The copy lives in a shadow root of
  // its own (no search of the page finds it), takes no clicks and plays nothing.
  let leaveSheet = null;
  function leave(back) {
    if (!back || !back.isConnected) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !document.adoptedStyleSheets) { back.remove(); return; }
    try {
      if (!leaveSheet) {
        leaveSheet = new CSSStyleSheet();
        leaveSheet.replaceSync([...document.styleSheets].map((ss) => { try { return [...ss.cssRules].map((r) => r.cssText).join('\n'); } catch { return ''; } }).join('\n'));
      }
      const ghost = back.cloneNode(true);
      ghost.classList.replace('modal-back', 'modal-leave');
      ghost.style.backgroundColor = getComputedStyle(back).backgroundColor; // (its dark as it was: lighter over Settings)
      const was = [...back.querySelectorAll('*')]; const now = [...ghost.querySelectorAll('*')];
      // (review 14 Dec 2026, Glinn: with Corners: Sharp a closing dialog turned round for a split second) the copy stands
      // in a shadow root, where "body.corners-sharp *" finds no body: it takes its corners from the dialog as it was
      // (and the ::before / ::after of each, such as a switch's knob, through a small sheet of the copy's own)
      const pseudo = [];
      if (document.body.classList.contains('corners-sharp')) {
        was.forEach((x, i) => {
          if (!now[i]) return;
          now[i].style.borderRadius = getComputedStyle(x).borderRadius;
          for (const p of ['::before', '::after']) {
            const cs = getComputedStyle(x, p);
            if (cs.content === 'none' || cs.content === 'normal') continue;
            now[i].dataset.leaveR = i; pseudo.push(`[data-leave-r="${i}"]${p} { border-radius: ${cs.borderRadius} !important; }`);
          }
        });
      }
      const host = h('div', { 'aria-hidden': 'true' }); host.inert = true;
      const root = host.attachShadow({ mode: 'open' }); root.adoptedStyleSheets = [leaveSheet];
      if (pseudo.length) { const own = new CSSStyleSheet(); own.replaceSync(pseudo.join('\n')); root.adoptedStyleSheets = [leaveSheet, own]; }
      root.append(ghost);
      back.replaceWith(host);
      was.forEach((x, i) => { if (x.scrollTop && now[i]) now[i].scrollTop = x.scrollTop; });
      for (const x of ghost.querySelectorAll('video, audio, iframe')) x.remove();
      setTimeout(() => host.remove(), 160);
    } catch { back.remove(); }
  }

  // ---------- a pick-one list (YS10) ----------
  // A button with the current choice and a chevron; a click (or Enter, Space, the arrow keys) opens the app's own menu
  // with that choice checked. It takes <option>s and <optgroup>s, answers .value and fires 'change' as the Windows
  // dropdown did, so pick(attrs, ...options) stands where the dropdown with those options stood.
  function pick(attrs = {}, ...kids) {
    const b = h('button', { ...attrs, type: 'button', class: `btn pick-btn ${attrs.class || ''}`.trim(), 'aria-haspopup': 'menu' }, ...kids);
    let chosen; // (undefined: the option marked selected, else the first, as the dropdown did)
    const opts = () => [...b.querySelectorAll('option')];
    const now = () => { const o = opts(); return (chosen === undefined ? (o.find((x) => x.hasAttribute('selected')) || o[0]) : o.find((x) => x.value === chosen)) || null; };
    const face = () => { const o = now(); const t = o ? o.textContent : ''; if (b.dataset.face !== t) b.dataset.face = t; };
    Object.defineProperty(b, 'value', { configurable: true, get: () => { const o = now(); return o ? o.value : ''; }, set: (v) => { chosen = String(v ?? ''); face(); } });
    Object.defineProperty(b, 'options', { configurable: true, get: opts });
    new MutationObserver(face).observe(b, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['selected', 'value', 'label'] });
    face();
    const choose = (v) => { if (v === b.value) return; b.value = v; b.dispatchEvent(new Event('input', { bubbles: true })); b.dispatchEvent(new Event('change', { bubbles: true })); };
    const open = () => {
      const r = b.getBoundingClientRect(); const cur = now(); const items = [];
      const line = (o) => ({ icon: null, label: o.textContent, checked: o === cur, disabled: o.disabled, action: () => choose(o.value) });
      let group = false; // (a line after a group is set apart from it)
      for (const k of b.children) {
        if (k.tagName === 'OPTGROUP') { items.push({ header: k.label }, ...[...k.querySelectorAll('option')].map(line)); group = true; continue; }
        if (k.tagName !== 'OPTION') continue;
        if (group) { items.push('-'); group = false; }
        items.push(line(k));
      }
      openMenu(r.left, r.bottom + 4, items, { back: b, width: r.width });
    };
    b.addEventListener('click', open);
    b.addEventListener('keydown', (e) => { if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !b.disabled) { e.preventDefault(); e.stopPropagation(); if (!menuOpen()) open(); } });
    return b;
  }

  // ---------- a colour field (YS11) ----------
  // The colour box of the app's own instead of the Windows one: a row of swatches, a shade square, a hue strip, a hex
  // field and a pipette (EyeDropper, hidden where the app has none). It stays an <input type="color">: .value, 'input'
  // while you drag (what it colours changes at once) and 'change' when the panel closes, as the Windows box did, so
  // colour(attrs) stands where h('input', { type: 'color', ...attrs }) stood.
  const CP_SWATCHES = ['#ffd9a0', '#e88a2c', '#e4675e', '#b85cf0', '#6c9cff', '#5cc3c0', '#5cc382', '#f2f0e8'];
  const hexOk = (v) => /^#[0-9a-f]{6}$/i.test(v || '');
  function hexToHsv(hex) {
    const n = parseInt(hex.slice(1), 16); const r = (n >> 16) / 255; const g = ((n >> 8) & 255) / 255; const b = (n & 255) / 255;
    const mx = Math.max(r, g, b); const d = mx - Math.min(r, g, b);
    let hu = 0;
    if (d) hu = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: ((hu * 60) + 360) % 360, s: mx ? d / mx : 0, v: mx };
  }
  function hsvToHex({ h: hu, s, v }) {
    const f = (n) => { const k = (n + hu / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return `#${[f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`;
  }
  let cp = null; // the one open panel: { el, input, anchor, hsv, from, ... }
  let cpSkip = null; // (the press on its own field closed it: the click of that press does not open it again)
  function colour(attrs = {}) {
    const i = h('input', { ...attrs, type: 'color' });
    i.dataset.ownColour = '';
    i.addEventListener('click', (e) => { // (also the click a <label> around it hands on)
      e.preventDefault(); // (no Windows colour box)
      if (cpSkip === i) { cpSkip = null; return; }
      if (!i.disabled) openColour(i);
    });
    i.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !i.disabled) { e.preventDefault(); openColour(i); } });
    return i;
  }
  function closeColour(refocus) {
    if (!cp) return;
    const c = cp; cp = null;
    c.el.remove();
    window.removeEventListener('resize', c.place);
    if (c.input.value !== c.from) c.input.dispatchEvent(new Event('change', { bubbles: true }));
    if (refocus && c.input.isConnected) c.input.focus({ preventScroll: true });
  }
  function openColour(input) {
    if (cp && cp.input === input) return;
    closeColour(false);
    const anchor = input.closest('label') || input;
    const from = hexOk(input.value) ? input.value.toLowerCase() : '#000000';
    const knobSq = h('b'); const knobHue = h('b');
    const sq = h('div', { class: 'cpop-sq', tabindex: '0', role: 'slider', 'aria-label': 'Shade' }, knobSq);
    const hue = h('div', { class: 'cpop-hue', tabindex: '0', role: 'slider', 'aria-label': 'Hue', 'aria-valuemin': '0', 'aria-valuemax': '360' }, knobHue);
    const hex = h('input', { type: 'text', class: 'cpop-hex', maxlength: '7', spellcheck: 'false', 'aria-label': 'Hex' });
    const nowEl = h('span', { class: 'cpop-now' });
    const sws = h('div', { class: 'cpop-sw' }, ...CP_SWATCHES.map((c) => h('button', { type: 'button', class: 'cpop-s', style: `background:${c}`, dataset: { v: c }, 'aria-label': colourName(c) })));
    const pip = 'EyeDropper' in window ? h('button', { type: 'button', class: 'icon-btn cpop-pip', 'aria-label': 'Pipette' }, iconEl('color-picker')) : null;
    const el = h('div', { id: 'colour-pop', class: 'cpop', role: 'dialog', 'aria-label': input.getAttribute('aria-label') || 'Colour' },
      sws, sq, hue, h('div', { class: 'cpop-row' }, pip, hex, nowEl));
    const c = cp = { el, input, anchor, from, hsv: hexToHsv(from), place: null };
    const paint = (typed) => {
      const v = input.value.toLowerCase();
      sq.style.setProperty('--hue', hsvToHex({ h: c.hsv.h, s: 1, v: 1 }));
      knobSq.style.left = `${c.hsv.s * 100}%`; knobSq.style.top = `${(1 - c.hsv.v) * 100}%`;
      knobHue.style.left = `${(c.hsv.h / 360) * 100}%`; hue.setAttribute('aria-valuenow', String(Math.round(c.hsv.h)));
      nowEl.style.background = v;
      if (!typed) hex.value = v.toUpperCase();
      for (const b of sws.children) b.classList.toggle('on', b.dataset.v === v);
    };
    const put = (val, hsv) => { // (one shade: what it colours follows at once)
      c.hsv = hsv || hexToHsv(val);
      if (input.value.toLowerCase() !== val) { input.value = val; input.dispatchEvent(new Event('input', { bubbles: true })); }
      paint(false);
    };
    const putHsv = () => { const v = hsvToHex(c.hsv); if (input.value.toLowerCase() !== v) { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); } paint(false); };
    const drag = (area, at) => (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); area.focus({ preventScroll: true });
      area.setPointerCapture(e.pointerId);
      const go = (ev) => { const r = area.getBoundingClientRect(); at(clamp((ev.clientX - r.left) / r.width, 0, 1), clamp((ev.clientY - r.top) / r.height, 0, 1)); putHsv(); };
      go(e);
      area.onpointermove = go;
      area.onpointerup = area.onpointercancel = () => { area.onpointermove = null; area.onpointerup = area.onpointercancel = null; };
    };
    c.down = (e) => { // (pointerdown, routed here from the window: see below)
      const t = e.target;
      if (sq.contains(t)) drag(sq, (x, y) => { c.hsv = { ...c.hsv, s: x, v: 1 - y }; })(e);
      else if (hue.contains(t)) drag(hue, (x) => { c.hsv = { ...c.hsv, h: Math.min(359.9, x * 360) }; })(e);
    };
    sws.addEventListener('click', (e) => { const b = e.target.closest('.cpop-s'); if (b) put(b.dataset.v); });
    const keyStep = (area, fn) => area.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d) return;
      e.preventDefault(); e.stopPropagation(); fn(d[0] * (e.shiftKey ? 10 : 1), d[1] * (e.shiftKey ? 10 : 1)); putHsv();
    });
    keyStep(sq, (dx, dy) => { c.hsv = { ...c.hsv, s: clamp(c.hsv.s + dx / 100, 0, 1), v: clamp(c.hsv.v - dy / 100, 0, 1) }; });
    keyStep(hue, (dx) => { c.hsv = { ...c.hsv, h: clamp(c.hsv.h + dx * 2, 0, 359.9) }; });
    hex.addEventListener('input', () => { let v = hex.value.trim(); if (!v.startsWith('#')) v = `#${v}`; if (hexOk(v)) { put(v.toLowerCase()); paint(true); } });
    hex.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); closeColour(true); } });
    hex.addEventListener('blur', () => paint(false));
    if (pip) pip.addEventListener('click', async () => {
      try { const r = await new window.EyeDropper().open(); if (cp === c && r && hexOk(r.sRGBHex)) put(r.sRGBHex.toLowerCase()); } catch { /* (Esc: nothing taken) */ }
    });
    document.body.append(el);
    c.place = () => {
      const a = (anchor.getBoundingClientRect().width ? anchor : input).getBoundingClientRect(); const r = el.getBoundingClientRect();
      const below = a.bottom + 6 + r.height <= innerHeight - 4;
      el.style.left = `${clamp(a.left, 4, innerWidth - r.width - 4)}px`;
      el.style.top = `${clamp(below ? a.bottom + 6 : a.top - 6 - r.height, 4, innerHeight - r.height - 4)}px`;
    };
    c.place();
    window.addEventListener('resize', c.place);
    paint(false);
    hideTip();
    sq.focus({ preventScroll: true });
  }
  // A press inside the panel is the panel's alone (the panel it lies over must not take it for a press beside itself
  // and close); a press anywhere else closes it, keeping the colour. Esc closes it too.
  window.addEventListener('pointerdown', (e) => {
    if (!cp) return;
    const t = e.target;
    if (cp.el.contains(t)) { e.stopPropagation(); cp.down(e); return; }
    if (cp.anchor.contains(t) || t === cp.input) cpSkip = cp.input;
    closeColour(false);
  }, true);
  window.addEventListener('keydown', (e) => {
    if (!cp || e.key !== 'Escape') return;
    e.preventDefault(); e.stopImmediatePropagation();
    closeColour(true);
  }, true);
  window.addEventListener('click', () => { setTimeout(() => { cpSkip = null; }, 0); }, true);

  // ---------- text prompt (Electron has no window.prompt) ----------
  function askText(title, value = '', { ok = 'Save', placeholder = '', allowEmpty = false, extra = null } = {}) { // (extra: a row under the field, e.g. the game of a new campaign) // (allowEmpty: an empty answer is an answer, e.g. "no line under the name")
    return new Promise((resolve) => {
      const input = h('input', { type: 'text', value, placeholder, spellcheck: 'false', 'aria-label': title });
      const from = keyOpener(); // (YS17)
      const close = (v) => { window.removeEventListener('keydown', onKey, true); leave(back); giveBack(from); resolve(v); };
      // (YS16) Esc and Enter answer wherever the focus went (a click beside it with text typed left them dead)
      const onKey = (e) => {
        if (back !== [...document.querySelectorAll('.modal-back')].pop()) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (menuOpen()) closeMenu(); else close(null); return; }
        if (e.key === 'Enter' && !back.contains(document.activeElement)) { e.preventDefault(); e.stopImmediatePropagation(); form.requestSubmit(); }
      };
      const form = h('form', { class: 'modal', onsubmit: (e) => { e.preventDefault(); const v = input.value.trim(); if (v || allowEmpty) close(v); else input.focus(); } },
        h('div', { class: 'dlg-head' }, h('h2', {}, title), h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', 'data-key': 'Esc', onclick: () => close(null) }, iconEl('x'))), // (YS16: a ✕ like every dialog; YS23.4: it says so)
        input,
        extra,
        h('div', { class: 'modal-actions' },
          h('button', { type: 'button', class: 'btn ghost', onclick: () => close(null) }, 'Cancel'),
          h('button', { type: 'submit', class: 'btn primary' }, ok)));
      const back = h('div', { class: 'modal-back rise', onpointerdown: (e) => { if (e.target === back && input.value === value) close(null); } }, form); // (UI audit VH7: a click beside it no longer throws away what was typed)
      back.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target === input) { e.preventDefault(); form.requestSubmit(); }
        if (e.key === 'Tab') { // (YT9.5: Tab stays inside, as in every other dialog)
          const list = [...form.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled && x.offsetParent !== null);
          if (!list.length) return;
          e.preventDefault(); e.stopPropagation();
          list[(list.indexOf(document.activeElement) + (e.shiftKey ? -1 : 1) + list.length) % list.length].focus();
        }
      });
      window.addEventListener('keydown', onKey, true);
      document.body.append(back);
      input.focus();
      input.select();
    });
  }

  // a dialog with a title, any content and a Close button; returns { el, body, close }
  // (UI audit VH7) keep: a function saying that the dialog holds work (a pasted table, a lamp scene being made): a
  // click beside it then leaves it open. Whatever button is not a danger gets the keyboard, so Enter has an answer.
  function dialog(title, content, { wide = false, onClose = null, keep = null, guard = null } = {}) { // (YL35: guard: false keeps it open when ✕ or Esc are pressed)
    const body = h('div', { class: 'dlg-body' }, content);
    let back = null; const from = keyOpener(); // (YS17)
    // Esc closes the dialog wherever the focus is (only the newest one, if several are open)
    const onKey = (e) => {
      if (e.key !== 'Escape' || !back || back !== [...document.querySelectorAll('.modal-back')].pop()) return;
      e.stopImmediatePropagation(); e.preventDefault();
      if (menuOpen()) { closeMenu(true); return; } // (UI audit VH7: a menu open over the dialog closes first; the dialog went and the menu stayed)
      ask();
    };
    const ask = () => { if (!guard || guard() !== false) close(); };
    const close = () => {
      if (!back) return;
      const a = document.activeElement; // (4.2.2) a field still being typed in keeps what was typed (Esc, a click beside the window)
      if (a && back.contains(a) && typeof a.blur === 'function') a.blur();
      leave(back); back = null; window.removeEventListener('keydown', onKey, true); if (onClose) onClose();
      giveBack(from);
    };
    const box = h('div', { class: `modal ${wide ? 'wide' : ''}`, role: 'dialog', 'aria-label': title },
      h('div', { class: 'dlg-head' }, h('h2', {}, title), h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', 'data-key': 'Esc', onclick: ask }, iconEl('x'))), // (YS23.4)
      body);
    back = h('div', { class: 'modal-back rise', onpointerdown: (e) => { if (e.target === back && !(keep && keep())) close(); } }, box); // (YT9.3: it fades in and rises)
    window.addEventListener('keydown', onKey, true);
    document.body.append(back);
    box.tabIndex = -1; box.focus();
    // (VH7) "Remove player?", "Clear the cache?", "Start over?", Export, Import had no button on Enter
    setTimeout(() => {
      if (!back) return;
      const a = document.activeElement;
      if (a && a !== box && box.contains(a)) return; // (the caller chose)
      const acts = box.querySelector('.modal-actions');
      const safe = acts && (acts.querySelector('.btn.primary:not(.danger):not(:disabled)') || acts.querySelector('.btn:not(.danger):not(:disabled)'));
      if (safe) safe.focus();
    }, 0);
    // (UI audit VH6) Tab stays inside the dialog (it reached the rail behind it)
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const list = [...box.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled && x.offsetParent !== null);
      if (!list.length) return;
      const i = list.indexOf(document.activeElement);
      e.preventDefault(); e.stopPropagation();
      list[(i + (e.shiftKey ? -1 : 1) + list.length) % list.length].focus();
    });
    return { el: box, body, close };
  }

  // UI audit VJ11: a plain name for a colour (a swatch's tip said "#b9cdeb" or "Colour 1")
  function colourName(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return 'Colour';
    const n = parseInt(m[1], 16); const r = (n >> 16) / 255; const g = ((n >> 8) & 255) / 255; const b = (n & 255) / 255;
    const max = Math.max(r, g, b); const min = Math.min(r, g, b); const l = (max + min) / 2; const d = max - min;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    if (s < 0.12) return l > 0.9 ? 'White' : l < 0.12 ? 'Black' : l > 0.6 ? 'Light grey' : 'Grey';
    let hue = d === 0 ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    hue = (hue * 60 + 360) % 360;
    const base = hue < 15 || hue >= 345 ? 'Red' : hue < 42 ? (l < 0.4 ? 'Brown' : 'Orange') : hue < 68 ? 'Yellow' : hue < 160 ? 'Green' : hue < 195 ? 'Teal' : hue < 255 ? 'Blue' : hue < 295 ? 'Purple' : 'Pink';
    return l > 0.78 ? `Pale ${base.toLowerCase()}` : l < 0.28 ? `Dark ${base.toLowerCase()}` : base;
  }

  // UI audit VI2: a slider that writes a setting shows its value at once and saves a moment after the last step (each
  // step wrote the settings file and redrew every window). One timer per setting.
  const soon = new Map();
  function settingsSoon(key, patch, ms = 120) {
    clearTimeout(soon.get(key));
    soon.set(key, setTimeout(() => { soon.delete(key); window.ts.settings(patch); }, ms));
  }

  // UI audit VH7: one small "are you sure?": the way out has the keyboard (Enter leaves things as they are), and Esc
  // or a click beside it mean the same. Resolves true only for the button that does it.
  function confirm(title, text, { ok = 'Yes', cancel = 'Cancel', danger = true, icon = null } = {}) { // (YS23.2: the way out is always Cancel)
    return new Promise((resolve) => {
      let said = false;
      const done = (v) => { if (said) return; said = true; dlg.close(); resolve(v); };
      const keep = h('button', { class: 'btn big', onclick: () => done(false) }, cancel);
      const go = h('button', { class: `btn big ${danger ? 'danger' : 'primary'}`, onclick: () => done(true) }, icon ? iconEl(icon) : null, ok);
      const dlg = dialog(title, h('div', { class: 'stack' }, text ? h('p', {}, text) : null, h('div', { class: 'modal-actions' }, keep, go)), { onClose: () => { if (!said) { said = true; resolve(false); } } });
      // (review 14 Dec 2026, point 20, Glinn: "A is the way to go") the short question has its own look (.modal.ask):
      // in the middle, the thing's icon in orange beside the title (a call without one: the bin for a delete, else a
      // question mark), the two buttons the same width and bigger
      dlg.el.classList.add('ask');
      dlg.el.querySelector('.dlg-head h2').prepend(iconEl(icon || (/^(delete|remove|rub out|clear|empty)\b/i.test(title) ? 'trash' : 'help'), 'mark'));
      setTimeout(() => keep.focus(), 0);
    });
  }

  // ---------- thumbnails ----------
  // Generated once per file (first video frame / downscaled image), cached in the library's .cache.
  const Thumbs = (() => {
    const known = new Map(); // path -> url | Promise | null (YR34: cannot be made)
    const queue = [];
    let busy = 0; // (YR34: three at a time: one video that never answers held up all the others for 8 s)
    async function get(path, kind, hint) {
      if (!path) return null;
      if (known.has(path)) return known.get(path);
      if (hint) { known.set(path, hint); return hint; }
      const p = new Promise((resolve) => { queue.push({ path, kind, resolve }); pump(); });
      known.set(path, p);
      const url = await p;
      known.set(path, url);
      return url;
    }
    async function pump() {
      if (busy >= 3 || !queue.length) return;
      if (window.__tsMoving) { setTimeout(pump, 300); return; } // 4.8: not while the map moves
      busy++;
      const job = queue.shift();
      pump();
      let url = null;
      try {
        const cached = (await window.ts.thumb('get', [job.path]))[job.path];
        if (cached !== 'fail') {
          const made = cached || await make(job);
          url = made || null;
          if (made === false) window.ts.thumb('fail', { path: job.path }).catch(() => {}); // (YR34: a file that cannot be read is not tried again every session; a slow one is)
        }
      } catch {}
      job.resolve(url);
      busy--;
      pump();
    }
    async function make({ path, kind }) {
      // a Universal VTT map: its picture was unpacked by main
      const vtt = /\.(dd2vtt|uvtt|df2vtt)$/i.test(String(path));
      const vttSrc = vtt ? await window.ts.library('vttimg', path) : null;
      if (vtt && !vttSrc) return null;
      return new Promise((resolve) => {
        const src = vttSrc || (window.ts.fileUrl ? window.ts.fileUrl(path) : pathToUrl(path));
        const W = 320;
        const finish = (el, w, h) => {
          try {
            const c = document.createElement('canvas');
            c.width = W;
            c.height = Math.max(1, Math.round((W * h) / w));
            const ctx = c.getContext('2d');
            ctx.drawImage(el, 0, 0, c.width, c.height);
            const data = c.toDataURL('image/webp', 0.8); // webp keeps transparency for tokens and effects
            window.ts.thumb('put', { path, dataUrl: data }).then((u) => resolve(u || data), () => resolve(data));
          } catch { resolve(null); }
        };
        const timer = setTimeout(() => resolve(null), 8000);
        if (kind === 'video') {
          const v = document.createElement('video');
          v.muted = true;
          v.preload = 'auto';
          v.addEventListener('loadedmetadata', () => { v.currentTime = Math.min(1, (v.duration || 2) / 2); });
          v.addEventListener('seeked', () => { clearTimeout(timer); finish(v, v.videoWidth, v.videoHeight); v.removeAttribute('src'); v.load(); }, { once: true });
          v.addEventListener('error', () => { clearTimeout(timer); resolve(false); }); // (false: it cannot be read)
          v.src = src;
        } else if (kind === 'image') {
          const img = new Image();
          img.onload = () => { clearTimeout(timer); finish(img, img.naturalWidth, img.naturalHeight); };
          img.onerror = () => { clearTimeout(timer); resolve(false); };
          img.src = src;
        } else { clearTimeout(timer); resolve(null); }
      });
    }
    // Lazily fill <img data-thumb-path> elements when they scroll into view.
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        io.unobserve(en.target);
        const el = en.target;
        get(el.dataset.thumbPath, el.dataset.thumbKind, el.dataset.thumbHint || null).then((u) => { if (u) { el.src = u; el.classList.add('loaded'); } else if (el.isConnected) el.replaceWith(bad(el.getAttribute('class'), el.dataset.thumbKind)); });
      }
    }, { rootMargin: '200px' });
    // YR34: a picture that cannot be made: the kind's icon and a word (it stayed an empty black card, as if still loading)
    const bad = (cls, kind) => h('span', { class: `${cls} thumb-text thumb-bad`, 'aria-label': "Can't be shown" }, iconEl(kind === 'video' ? 'movie' : 'photo'), h('small', {}, "Can't be shown"));
    function img(path, kind, hint, cls = 'thumb') {
      if (kind === 'text' || /\.(md|markdown|txt)$/i.test(path || '')) return h('span', { class: `${cls} thumb-text` }, iconEl('file-text')); // (6 Dec 2026: a text handout has no picture; known by its name where a list does not say its kind)
      const el = h('img', { class: cls, alt: '', draggable: 'false', dataset: { thumbPath: path || '', thumbKind: kind || '', thumbHint: hint || '' } });
      if (path && (kind === 'image' || kind === 'video')) {
        // YR26, YS20: a picture already made goes in at once, without fading in again (a search or a star redrew them all)
        const k = known.has(path) ? known.get(path) : hint || undefined;
        if (k === null) return bad(cls, kind);
        if (typeof k === 'string') { el.loading = 'lazy'; el.src = k; el.classList.add('loaded'); } else io.observe(el);
      }
      return el;
    }
    return { get, img };
  })();

  // ---------- dragging a library picture (2.6) ----------
  // The browser's own drag picture would sit on top of the true-size, half see-through one the map shows
  // (gm-play.js): ours is a small copy that follows the mouse, and steps aside where a zone shows its own.
  const DragPic = (() => {
    const blank = new Image();
    blank.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    let cur = null; // { asset, el, t0, over }
    const zones = []; // { test(e), move(e, asset) -> true when it shows the thing itself, leave() }
    let inZone = null;
    function start(e, asset, from) {
      end();
      if (!asset || !asset.path) return;
      try { e.dataTransfer.setDragImage(blank, 0, 0); } catch {}
      const im = from && (from.matches && from.matches('img') ? from : from.querySelector && from.querySelector('img'));
      const src = im && (im.currentSrc || im.src);
      const lab = h('span', { class: 'drag-pic-say' }); // (YR16: what the drop here will do, said by the place under the mouse)
      const el = h('div', { class: 'drag-pic' }, src ? h('img', { src, alt: '' }) : iconEl({ video: 'movie', audio: 'music' }[asset.kind] || 'photo'), lab);
      el.style.display = 'none';
      document.body.appendChild(el);
      cur = { asset, el, lab, t0: performance.now(), over: 0 };
    }
    function leaveZone() { if (inZone) { const z = inZone; inZone = null; try { z.leave(); } catch (err) { console.error(err); } } }
    function end() {
      leaveZone();
      if (cur) { cur.el.remove(); cur = null; }
    }
    window.addEventListener('dragover', (e) => {
      if (!cur) return;
      cur.over = performance.now();
      cur.lab.textContent = ''; // (YR16: each place says it again on this same move, before anything is drawn)
      const z = zones.find((x) => { try { return x.test(e); } catch { return false; } }) || null;
      if (z !== inZone) leaveZone();
      let own = false;
      if (z) { inZone = z; try { own = !!z.move(e, cur.asset); } catch (err) { console.error(err); } }
      Object.assign(cur.el.style, { display: own ? 'none' : '', left: `${e.clientX}px`, top: `${e.clientY}px` });
    }, true);
    // out of the window: nothing follows (it comes back with the mouse)
    window.addEventListener('dragleave', (e) => {
      if (!cur) return;
      const out = (e.clientX <= 0 && e.clientY <= 0) || e.clientX >= innerWidth || e.clientY >= innerHeight || e.clientX < 0 || e.clientY < 0;
      if (out) { leaveZone(); cur.el.style.display = 'none'; }
    }, true);
    // the map's preview stays a moment, until the dropped thing itself is there
    const later = () => {
      const c = cur;
      if (!c) return;
      c.el.style.display = 'none';
      setTimeout(() => { if (cur === c) end(); }, 150);
    };
    window.addEventListener('drop', later, true);
    window.addEventListener('dragend', later, true);
    // the source tile was rebuilt meanwhile (no dragend reaches us): the mouse moving again means it is over
    window.addEventListener('pointermove', () => { if (cur && performance.now() - cur.t0 > 400 && performance.now() - cur.over > 300) end(); }, true);
    return {
      start, end,
      zone: (z) => { zones.push(z); },
      say: (text) => { if (cur) cur.lab.textContent = text || ''; },
      get asset() { return cur ? cur.asset : null; },
    };
  })();

  function pathToUrl(p) {
    let s = String(p).replace(/\\/g, '/');
    if (!s.startsWith('/')) s = `/${s}`;
    return `file://${encodeURI(s).replace(/#/g, '%23').replace(/\?/g, '%3F')}`;
  }

  function relTime(ts) {
    if (!ts) return '';
    const d = (Date.now() - ts) / 1000;
    if (d < 90) return 'Edited just now';
    if (d < 3600) return `Edited ${Math.round(d / 60)} minutes ago`;
    if (d < 86400) return `Edited ${Math.round(d / 3600)} hours ago`;
    const days = Math.round(d / 86400);
    if (days === 1) return 'Edited yesterday';
    if (days < 30) return `Edited ${days} days ago`;
    return `Edited ${new Date(ts).toLocaleDateString()}`;
  }

  function mount(root) {
    document.body.append(tip, menu);
    toastBox = root;
  }

  // The loading icon: the little maid hurrying along with her tray, and a few words
  function loader(text = 'Loading …', { big = false } = {}) {
    return h('div', { class: `loader ${big ? 'big' : ''}`, role: 'status' }, h('img', { class: 'loader-maid', src: big ? 'maid-run.webp' : 'maid.webp', alt: '' }) /* (XA6, Glinn 26 Nov 2026: the big sign shows her running, as the pill at the top does, and smaller) */, text ? h('span', {}, text.replace(/\s*(…|\.\.\.)$/, '')) : null); // the dots dance by themselves
  }
  // a loader over the whole GM screen while something takes a moment (shown only if it takes longer than a blink)
  async function withLoader(text, job, delay = 250) {
    let el = null; let at = 0;
    const t = setTimeout(() => { el = h('div', { class: 'loader-back' }, loader(text, { big: true })); document.body.append(el); at = performance.now(); }, delay);
    try { return await job(); } finally {
      clearTimeout(t);
      // (YS25.4) once shown it stays 0.4 s (no blink) and fades out; it takes no clicks once the work is done
      if (el) { const x = el; x.classList.add('done'); setTimeout(() => { x.classList.add('out'); setTimeout(() => x.remove(), 200); }, Math.max(0, 400 - (performance.now() - at))); }
    }
  }

  // (1 Jan 2027, Glinn: ambience is mostly very low) a volume slider counts 0 to 180: the first third is 0 to 10 %, the
  // second 10 to 40 %, the last 40 to 100 %; below 10 % in halves of a percent. volPos: where a volume sits, volAt: the
  // volume at a place, volText: as it is shown
  const volPos = (v) => 180 * (v <= 0.1 ? v / 0.3 : v <= 0.4 ? (1 + (v - 0.1) / 0.3) / 3 : (2 + (v - 0.4) / 0.6) / 3);
  const volAt = (n) => { const p = (clamp(Number(n), 0, 180) / 180) * 3; const v = p <= 1 ? p * 0.1 : p <= 2 ? 0.1 + (p - 1) * 0.3 : 0.4 + (p - 2) * 0.6; const st = v < 0.0999 ? 200 : 100; return Math.round(v * st) / st; };
  const volText = (v) => `${v < 0.0999 ? Math.round(v * 200) / 2 : Math.round(v * 100)}%`;
  return { volPos, volAt, volText, slider, rangeKit, pick, colour, confirm, settingsSoon, colourName, $, $$, h, iconEl, wrapName, esc, clamp, round, toast, leave, openMenu, closeMenu, menuOpen, menuLeftMap, menuAt, keyOpener, giveBack, holdRepeat, askText, dialog, Thumbs, DragPic, pathToUrl, relTime, mount, hideTip, loader, withLoader, helpTip, segRove, segKeys };
})();
