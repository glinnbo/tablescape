// The hotbar (2.0): ten slots on three pages at the bottom of the GM screen, saved with the campaign.
// Drag things onto a slot (library items, map cards, sounds, moments, snapshots, fog tools, moods, spells, weather, light moods,
// Toolbox panels, wheels, a dice roll …) or right-click them → Put on the hotbar. Click a slot or press 1 – 0 to use it;
// drag slots to reorder them, drag one off the bar to remove it. Never on the TV.
// gm-play.js knows how to use each kind of thing (ctx.run) and whether it is running (ctx.live).
'use strict';

const Hotbar = (() => {
  const { h, iconEl, toast, openMenu, askText, Thumbs } = UI;
  const TYPE = 'application/x-ts-hot';
  const SLOTS = 10;
  const PAGES = 3;
  const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
  // what each kind shows when it has no picture of its own
  const ICON = {
    token: 'user', asset: 'trees', portrait: 'user-circle', handout: 'script', overlay: 'sparkles', sound: 'volume', mood: 'brand-spotify',
    moment: 'flare', cue: 'keyframes', wheel: 'chart-pie', roll: 'dice', death: 'heart-broken', spell: 'flame', weather: 'cloud-rain', element: 'sparkles',
    light: 'sun-moon', map: 'map-2', panel: 'briefcase', snap: 'camera', fog: 'cloud-fog', lights: 'bulb', tool: 'pointer', do: 'bolt', door: 'door', trigger: 'bolt',
  };
  let active = null; // the GM screen's bar

  // library drag data (library-drawer.js) → a hotbar item
  const CAT_KIND = { tokens: 'token', assets: 'asset', portraits: 'portrait', handouts: 'handout', overlays: 'overlay', sounds: 'sound' };
  function fromAsset(a) {
    const kind = a && CAT_KIND[a.cat];
    if (!kind) return null;
    return { kind, label: a.name, ref: { path: a.path, kind: a.kind, cat: a.cat } };
  }
  // an element that can go on the hotbar: drag it there, or right-click → Put on the hotbar
  let lastDrop = 0; // (VK6) when something was last dropped on the bar
  function offer(el, item, { menu = true } = {}) {
    if (!el) return el;
    const get = () => (typeof item === 'function' ? item() : item);
    el.draggable = true;
    el.addEventListener('dragstart', (e) => {
      const it = get();
      if (!it) return;
      e.dataTransfer.setData(TYPE, JSON.stringify(it));
      e.dataTransfer.effectAllowed = 'copy';
      document.body.classList.add('dragging-hot');
    });
    el.addEventListener('dragend', () => document.body.classList.remove('dragging-hot'));
    // UI audit VK6: a hurried click with a few pixels of movement became a drag and did nothing. A drag that ends where
    // it began (within 20 px) and was not dropped on the bar is the click it was meant to be.
    // (YC30) the button pressed inside it (a snapshot's Play) is the one clicked, not the card around it
    let from = null; let pressed = null;
    el.addEventListener('pointerdown', (e) => { const b = e.target.closest && e.target.closest('button'); pressed = b && b !== el && el.contains(b) ? b : null; });
    el.addEventListener('dragstart', (e) => { from = { x: e.clientX, y: e.clientY, t: performance.now() }; });
    el.addEventListener('dragend', (e) => {
      const f = from; from = null;
      if (!f || performance.now() - lastDrop < 400 || (!e.clientX && !e.clientY)) return;
      if (Math.hypot(e.clientX - f.x, e.clientY - f.y) < 20 && performance.now() - f.t < 1200) (pressed && pressed.isConnected ? pressed : el).click();
    });
    if (menu) {
      el.addEventListener('contextmenu', (e) => {
        if (e.defaultPrevented) return;
        e.preventDefault();
        const it = get();
        if (it) openMenu(e.clientX, e.clientY, [{ icon: 'plus', label: 'Put on the hotbar', action: () => add(it) }]);
      });
    }
    return el;
  }
  const add = (it) => (active ? active.add(it) : null);
  // a menu entry for menus that are already there
  const menuItem = (it) => ({ icon: 'plus', label: 'Put on the hotbar', action: () => add(it) });

  function create(ctx) {
    const { cmd } = ctx;
    const S = () => ctx.state();
    let page = 0;
    let folded = false;
    // 4.3: its shape: 10 × 1 (a row under the map), 5 × 2, 2 × 5 or 1 × 10 (a column at the side)
    const SHAPES = { '10x1': [10, 1], '5x2': [5, 2], '2x5': [2, 5], '1x10': [1, 10] };
    let shape = '10x1';
    try { page = Math.max(0, Math.min(PAGES - 1, Number(localStorage.getItem('hotbarPage')) || 0)); folded = localStorage.getItem('hotbarFold') === '1'; const v = localStorage.getItem('hotbarShape'); if (SHAPES[v]) shape = v; } catch {}
    const slots = () => {
      const list = (S() && S().campaign && S().campaign.hotbar) || [];
      return Array.from({ length: SLOTS * PAGES }, (_, i) => list[i] || null);
    };
    const save = (list) => cmd('hotbar.set', { slots: list.map((x) => (x ? { kind: x.kind, label: x.label, icon: x.icon || null, ref: x.ref } : null)) });

    // ---------- the bar ----------
    const slotEls = KEYS.map((k, i) => {
      const el = h('button', { class: 'hb-slot', dataset: { i }, 'aria-label': `Hotbar slot ${k}` });
      el.addEventListener('click', () => { const at = page * SLOTS + i; if (!slots()[at] && ctx.pick) ctx.pick(at); else use(at); }); // (YB14: a click on an empty slot opens the picker; its key keeps the short word)
      el.addEventListener('contextmenu', (e) => { if (!slots()[page * SLOTS + i]) return; e.preventDefault(); slotMenu(page * SLOTS + i, e.clientX, e.clientY); }); // (an empty one: the bar's menu, its shape)
      el.addEventListener('dragover', (e) => {
        const t = [...e.dataTransfer.types];
        if (!t.includes(TYPE) && !t.includes('application/x-ts-asset') && !t.includes('application/x-ts-map')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = t.includes(TYPE) && document.body.classList.contains('dragging-slot') ? 'move' : 'copy';
        el.classList.add('over');
      });
      el.addEventListener('dragleave', () => el.classList.remove('over'));
      el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('over'); drop(page * SLOTS + i, e.dataTransfer); });
      // a filled slot can be dragged: onto another slot (they swap), onto the map (tokens, assets), or off the bar (gone)
      el.addEventListener('dragstart', (e) => {
        const at = page * SLOTS + i;
        const it = slots()[at];
        if (!it) { e.preventDefault(); return; }
        dragFrom = at;
        dropped = false;
        slotFrom = { x: e.clientX, y: e.clientY, t: performance.now() }; selfDrop = false;
        e.dataTransfer.setData(TYPE, JSON.stringify({ from: at }));
        const r = it.ref || {};
        if (r.path && (it.kind === 'token' || it.kind === 'asset' || it.kind === 'overlay')) {
          const a = { path: r.path, kind: r.kind, role: { token: 'token', asset: 'asset', overlay: 'overlay' }[it.kind], name: it.label, cat: r.cat };
          e.dataTransfer.setData('application/x-ts-asset', JSON.stringify(a));
          UI.DragPic.start(e, a, el); // 2.6: the map shows it half see-through, true size
        }
        e.dataTransfer.effectAllowed = 'copyMove';
        document.body.classList.add('dragging-hot', 'dragging-slot');
      });
      el.addEventListener('dragend', (e) => {
        document.body.classList.remove('dragging-hot', 'dragging-slot');
        const from = dragFrom;
        dragFrom = null;
        const f = slotFrom; slotFrom = null; const self = selfDrop; selfDrop = false;
        const tiny = !!f && (e.clientX || e.clientY) && Math.hypot(e.clientX - f.x, e.clientY - f.y) < 20 && performance.now() - f.t < 1200;
        if (tiny && from != null && (self || !dropped)) { use(from); return; } // (the click it was meant to be)
        el.classList.remove('hb-going');
        if (from == null || dropped || e.dataTransfer.dropEffect !== 'none') return;
        if (!farOff(e)) return; // (YB14: only let go well away from the bar takes it off; a little beside it keeps it)
        // dropped off the bar: taken off it
        const list = slots();
        const gone = list[from];
        if (!gone) return;
        list[from] = null;
        save(list);
        toast(`${gone.label} taken off the hotbar`, { undo: () => putBack(from, gone), ms: 4000 });
      });
      el.addEventListener('drag', (e) => { if (dragFrom != null && (e.clientX || e.clientY)) el.classList.toggle('hb-going', farOff(e)); }); // (YB14: the slot shows it would go)
      el.draggable = true;
      return el;
    });
    let dragFrom = null;
    let dropped = false;
    const farOff = (e) => { const r = bar.getBoundingClientRect(); const dx = Math.max(r.left - e.clientX, 0, e.clientX - r.right); const dy = Math.max(r.top - e.clientY, 0, e.clientY - r.bottom); return Math.hypot(dx, dy) > 60; };
    // (bug hunt PA5, 30 Nov 2026) VK6 for the slots themselves: a hurried click that moved a few pixels became a drag
    // of the slot onto itself and did nothing (or, let go beside the slot, took it off the bar)
    let slotFrom = null; let selfDrop = false;
    const pageOut = h('b', { class: 'hb-page-n' });
    const pageCtl = h('div', { class: 'hb-pages' },
      h('button', { class: 'icon-btn', 'aria-label': 'Hotbar page up', 'data-tip': 'Page up (or the mouse wheel over the bar)', onclick: () => setPage(page - 1, true) }, iconEl('chevron-up')),
      pageOut,
      h('button', { class: 'icon-btn', 'aria-label': 'Hotbar page down', 'data-tip': 'Page down', onclick: () => setPage(page + 1, true) }, iconEl('chevron-down')));
    const fold = h('button', { class: 'icon-btn hb-fold', 'aria-label': 'Fold the hotbar', 'data-tip': 'Fold the hotbar away', onclick: () => setFold(true) }, iconEl('chevron-down'));
    const tab = h('button', { class: 'hb-tab', 'data-tip': 'The hotbar: drag things here, use them with 1 – 0', onclick: () => setFold(false) }, iconEl('chevron-up'), 'Hotbar');
    // 2.2: the grip moves the bar anywhere (remembered); a double-click puts it back at the bottom
    const grip = h('span', { class: 'hb-grip', role: 'button', 'aria-label': 'Move the hotbar', 'data-tip': 'Drag to move the hotbar; onto the strip of maps below: fixed there. Double-click: back to its place. Right-click: where it sits and its shape' }, iconEl('grip-vertical'));
    const bar = h('div', { class: 'hb-bar' }, grip, h('div', { class: 'hb-slots' }, ...slotEls), pageCtl, fold);
    const root = h('div', { id: 'hotbar', class: 'hotbar', role: 'toolbar', 'aria-label': 'Hotbar' }, bar, tab);
    // (bug hunt PA8, 30 Nov 2026: one page for a notch of the wheel, and one for a swipe. Every wheel event turned a
    // page, and a touchpad sends dozens for one swipe: the pages spun)
    let wheelSum = 0; let wheelAt = 0; let wheelHold = 0;
    bar.addEventListener('wheel', (e) => {
      e.preventDefault(); e.stopPropagation();
      const now = performance.now();
      if (now < wheelHold) return;
      if (now - wheelAt > 300) wheelSum = 0;
      wheelAt = now; wheelSum += e.deltaY;
      if (Math.abs(wheelSum) < 60) return;
      setPage(page + Math.sign(wheelSum), true); wheelSum = 0; wheelHold = now + 220;
    }, { passive: false });
    // right-click on the bar (not on a filled slot): its shape
    bar.addEventListener('contextmenu', (e) => {
      if (e.defaultPrevented || e.target.closest('.hb-slot.full')) return;
      e.preventDefault();
      // Prototype 25: an empty slot opens the picker: everything that can go on the hotbar, in one list
      const empty = e.target.closest('.hb-slot');
      const at = empty ? page * SLOTS + Number(empty.dataset.i) : null;
      openMenu(e.clientX, e.clientY, [
        ...(at != null && ctx.pick ? [{ icon: 'plus', label: `Add to slot ${KEYS[at % SLOTS]} …`, action: () => ctx.pick(at) }, '-'] : []),
        { header: 'Hotbar' },
        // (YB14: the choice ticked like in other menus; short words; the shape lines greyed while it is fixed in the strip)
        { icon: 'arrows-move', label: 'Floating', checked: !dock, action: () => setDock(null) },
        { icon: 'arrow-left', label: 'Fixed at the bottom left', checked: dock === 'left', action: () => setDock('left') },
        { icon: 'arrow-right', label: 'Fixed at the bottom right', checked: dock === 'right', action: () => setDock('right') },
        '-', { header: 'Hotbar shape' },
        ...Object.keys(SHAPES).map((k) => ({ icon: 'layout-grid', label: k === '10x1' ? 'Row' : k === '1x10' ? 'Column' : k.replace('x', ' × '), checked: !dock && k === shape, disabled: !!dock, action: () => setShape(k) }))]);
    });
    function setShape(k) {
      if (!SHAPES[k]) return;
      shape = k;
      try { localStorage.setItem('hotbarShape', k); } catch {}
      applyShape();
      requestAnimationFrame(place);
    }
    function applyShape() {
      const k = root.classList.contains('docked') ? '10x1' : shape; // (fixed in the strip it is a row)
      const [cols] = SHAPES[k];
      root.dataset.shape = k;
      root.classList.toggle('vertical', cols <= 2);
      bar.querySelector('.hb-slots').style.setProperty('--hb-cols', cols);
    }
    let pos = null; // { x, y }: top left in the GM screen's map area; null: bottom centre
    try { const v = JSON.parse(localStorage.getItem('hotbarPos') || 'null'); if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) pos = v; } catch {}
    // Glinn, 1 Dec 2026: the hotbar can be fixed in the bottom strip, left or right of the maps, so it does not lie on
    // the map (right-click the grip, or drag it onto the strip; dragged out of it, it floats again). The strip is
    // drawn anew now and then (a map opened, its thumbnails hidden): seat() puts the bar back into it. With the
    // thumbnails hidden the strip is thin: the slots are small there, without names (styles.css).
    let dock = null; // null: it floats; 'left' | 'right': fixed in the strip
    try { const v = localStorage.getItem('hotbarDock'); if (v === 'left' || v === 'right') dock = v; } catch {}
    let home = null; // where it floats (the GM screen's map area)
    const rosterEl = () => document.getElementById('roster');
    function seat() {
      const roster = rosterEl();
      const strip = roster && roster.querySelector(':scope > .roster-strip');
      if (root.parentElement && root.parentElement !== roster) home = root.parentElement;
      if (dock && strip) { // (also when the strip was just drawn anew and the bar fell out of the page with its old content)
        const before = dock === 'left' ? strip : roster.querySelector(':scope > .roster-toggle');
        if (root.parentElement !== roster || root.nextElementSibling !== before) roster.insertBefore(root, before);
      } else if (roster && root.parentElement === roster) (home || document.getElementById('stage') || roster.parentElement).append(root);
      const on = !!dock && !!roster && root.parentElement === roster;
      const was = root.classList.contains('docked');
      root.classList.toggle('docked', on); root.classList.toggle('dock-left', on && dock === 'left'); root.classList.toggle('dock-right', on && dock === 'right');
      if (on !== was) applyShape();
      return on;
    }
    function setDock(v) {
      dock = v === 'left' || v === 'right' ? v : null;
      try { if (dock) localStorage.setItem('hotbarDock', dock); else localStorage.removeItem('hotbarDock'); } catch {}
      sig = '';
      render();
    }
    function place() {
      if (seat()) { // (fixed in the strip: the strip lays it out)
        Object.assign(root.style, { left: '', top: '', bottom: '', transform: '' });
        root.classList.remove('moved');
        const de = document.documentElement.style; de.removeProperty('--toast-x'); de.removeProperty('--toast-b'); de.removeProperty('--toast-t'); // (messages at their usual place, in the middle over the strip: not in a corner over the bar)
        return;
      }
      const host = root.parentElement;
      if (pos && host) {
        const r = host.getBoundingClientRect();
        const w = root.offsetWidth || 700; const hh = root.offsetHeight || 70;
        const x = Math.max(0, Math.min(r.width - w, pos.x)); const y = Math.max(0, Math.min(r.height - hh, pos.y));
        Object.assign(root.style, { left: `${Math.round(x)}px`, top: `${Math.round(y)}px`, bottom: 'auto', transform: 'none' });
        root.classList.add('moved');
      } else {
        Object.assign(root.style, { left: '', top: '', bottom: '', transform: '' });
        root.classList.remove('moved');
        // UI audit VH2: an open rail panel covered the first slots in a small window: the bar moves right, just as
        // far as it has to (a place you gave it yourself is left alone)
        const pop = document.querySelector('#pop.on');
        if (pop && host && pop.offsetParent === root.offsetParent) {
          // (14 Dec 2026: a card beside the panel that ends above the bar, as the list On this map, is not in its way)
          const low = (c) => c.offsetParent !== pop || pop.offsetTop + c.offsetTop + c.offsetHeight > root.offsetTop;
          const right = pop.offsetLeft + Math.max(pop.offsetWidth, ...[...pop.children].filter(low).map((c) => c.offsetLeft + c.offsetWidth));
          const w = root.offsetWidth || 700;
          const at = host.clientWidth / 2 - w / 2;
          const need = right + 10 - at;
          const room = host.clientWidth - 8 - (at + w);
          if (need > 0 && pop.offsetTop + pop.offsetHeight > root.offsetTop) root.style.left = `calc(50% + ${Math.round(Math.max(0, Math.min(need, room)))}px)`;
        }
      }
      toastsHere();
    }
    // messages appear just above the bar (below it when the bar is up at the top)
    function toastsHere() {
      const de = document.documentElement.style;
      if (root.hidden || !root.isConnected) { de.removeProperty('--toast-x'); de.removeProperty('--toast-b'); de.removeProperty('--toast-t'); return; }
      const r = (folded ? tab : bar).getBoundingClientRect();
      if (!r.width) return;
      de.setProperty('--toast-x', `${Math.round(r.left + r.width / 2)}px`);
      if (r.top < 150) { de.setProperty('--toast-t', `${Math.round(r.bottom + 10)}px`); de.setProperty('--toast-b', 'auto'); } else { de.setProperty('--toast-b', `${Math.round(innerHeight - r.top + 10)}px`); de.setProperty('--toast-t', 'auto'); }
    }
    grip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      grip.setPointerCapture(e.pointerId);
      let host = (home || root.parentElement).getBoundingClientRect();
      const r0 = root.getBoundingClientRect();
      let ox = e.clientX - r0.left; let oy = e.clientY - r0.top;
      let moved = false;
      root.classList.add('moving');
      // over the strip of maps: which end it would be fixed at (the strip shows it)
      const sideAt = (ev) => { const ro = rosterEl(); const r = ro && ro.querySelector(':scope > .roster-strip') ? ro.getBoundingClientRect() : null; return r && ev.clientY >= r.top ? (ev.clientX < r.left + r.width / 2 ? 'left' : 'right') : null; };
      const hint = (side) => { const ro = rosterEl(); if (ro) { ro.classList.toggle('hb-drop-left', side === 'left'); ro.classList.toggle('hb-drop-right', side === 'right'); } };
      const move = (ev) => {
        if (!(ev.buttons & 1)) { up(ev); return; } // (no button is down any more: its release never came, so the drag ends here)
        if (dock) { // fixed: pulled up and out of the strip it floats again, under the hand
          const ro = rosterEl(); if (!ro || ev.clientY > ro.getBoundingClientRect().top - 12) return;
          setDock(null); seat();
          // (bug hunt PA4, 30 Nov 2026: the bar has just moved to another place in the page, and that lets go of the
          // pointer: a quick hand left the grip behind, the bar stayed "moving" and its place was not kept)
          try { grip.setPointerCapture(ev.pointerId); } catch { /* (the pointer is gone) */ }
          host = root.parentElement.getBoundingClientRect(); ox = 14; oy = Math.round((root.offsetHeight || 70) / 2);
        }
        moved = true;
        pos = { x: ev.clientX - host.left - ox, y: ev.clientY - host.top - oy }; place();
        hint(sideAt(ev));
      };
      const up = (ev) => {
        grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
        root.classList.remove('moving');
        hint(null);
        const side = moved && !dock && ev.type === 'pointerup' ? sideAt(ev) : null;
        if (side) { pos = null; try { localStorage.removeItem('hotbarPos'); } catch {} setDock(side); return; } // (let go over the strip: fixed at that end)
        if (moved && pos) { try { localStorage.setItem('hotbarPos', JSON.stringify(pos)); } catch {} }
      };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
    });
    grip.addEventListener('dblclick', () => { pos = null; try { localStorage.removeItem('hotbarPos'); } catch {} if (dock) setDock(null); else place(); });
    addEventListener('resize', () => place());
    root.addEventListener('transitionend', (e) => { if (e.target === root && e.propertyName === 'left') toastsHere(); }); // (YB11: the bar glides aside; its messages follow where it lands)

    function setPage(p, say) {
      page = (p + PAGES) % PAGES;
      try { localStorage.setItem('hotbarPage', String(page)); } catch {}
      sig = '';
      render();
      if (say) toast(`Hotbar page ${page + 1}`, { ms: 1200 }); // (YB14: the wheel no longer turns pages unseen)
    }
    function setFold(on) {
      folded = on;
      try { localStorage.setItem('hotbarFold', on ? '1' : '0'); } catch {}
      render();
    }
    let sig = '';
    function render() {
      seat();
      root.classList.toggle('folded', folded && !root.classList.contains('docked')); // (fixed in the strip it is not folded away: the strip has its own fold)
      requestAnimationFrame(place); // (the map bar may have folded: the bar and its messages follow)
      const list = slots();
      const mine = list.slice(page * SLOTS, page * SLOTS + SLOTS);
      const live = mine.map((it) => !!(it && ctx.live(it)));
      const nsig = JSON.stringify([page, mine, live]);
      if (nsig === sig) return;
      sig = nsig;
      pageOut.textContent = `${page + 1}/${PAGES}`;
      mine.forEach((it, i) => {
        const el = slotEls[i];
        // (UI audit VM4: "run": it runs on the table (green); a token, asset, spell or tool in hand and an open panel stay amber)
        const hand = it && (['token', 'asset', 'spell', 'tool', 'panel', 'element', 'tac'].includes(it.kind) || (it.kind === 'fog' && typeof it.ref === 'string' && it.ref !== 'toggle')); // (YE14: an open area runs on the table: green; YF10: an element in hand is amber; YJ6: so is a Tactical piece)
        const fire = el.classList.contains('fire'); // (YB8: a press flashes to the end, even when the slot turns live meanwhile)
        el.className = `hb-slot ${it ? 'full' : 'empty'} ${live[i] ? (hand ? 'live' : 'live run') : ''} ${it && it.missing ? 'missing' : ''}${fire ? ' fire' : ''}`;
        const name = it ? (ctx.label ? ctx.label(it) : it.label) : '';
        if (it) el.dataset.tip = `${name}${it.missing ? ' (missing)' : ''}: ${ctx.what(it)}. Right-click: rename, remove`;
        else el.removeAttribute('data-tip');
        el.setAttribute('aria-label', it ? `${KEYS[i]}: ${it.label}` : `Hotbar slot ${KEYS[i]} (empty)`);
        const ico = it && it.kind === 'do' && it.ref === 'quiet' ? (live[i] ? 'volume-off' : 'volume') : it && it.icon; // (YL22: Mute shows a crossed-out speaker only while muted, as everywhere)
        const own = JSON.stringify([it, name, ico]);
        if (el._hbSig === own) return; // (YB8: only the slot whose own thing changed is made anew: the pictures do not blink)
        el._hbSig = own;
        el.innerHTML = '';
        if (it) {
          const r = it.ref || {};
          const pic = r.path && r.kind && r.kind !== 'audio' && it.kind !== 'sound' ? Thumbs.img(r.path, r.kind) : null;
          el.append(h('span', { class: 'hb-pic' }, pic || iconEl(ico || ICON[it.kind] || 'help')), h('span', { class: 'hb-name' }, name));
        }
        el.append(h('i', { class: 'hb-key' }, KEYS[i]));
      });
    }
    // ---------- using, adding, removing ----------
    function use(at) {
      const it = slots()[at];
      if (!it) { toast(`Slot ${KEYS[at % SLOTS]} is empty`, { ms: 1800 }); return; }
      if (it.missing) { toast(`${it.label} is gone (the file or the thing it was is no longer there)`, { kind: 'error' }); return; }
      const el = slotEls[at % SLOTS];
      if (Math.floor(at / SLOTS) === page) { el.classList.remove('fire'); void el.offsetWidth; el.classList.add('fire'); const off = (e) => { if (e.target !== el) return; el.classList.remove('fire'); el.removeEventListener('animationend', off); }; el.addEventListener('animationend', off); }
      if (folded && !root.classList.contains('docked')) toast(`${KEYS[at % SLOTS]} · ${ctx.label ? ctx.label(it) : it.label}`, { ms: 1200 }); // (YB14: a key on the folded bar says what it fired)
      ctx.run(it);
    }
    function press(n) { use(page * SLOTS + n); }
    const putBack = (at, was) => { const list = slots(); list[at] = was; return save(list); }; // (audit 25 Dec 2026: a message's Undo puts back its own slot; it put back the whole bar and took away what was added since)
    function drop(at, dt) {
      dropped = true;
      const list = slots();
      let it = null;
      try {
        const raw = dt.getData(TYPE);
        if (raw) lastDrop = performance.now(); // (VK6)
        if (raw) {
          const o = JSON.parse(raw);
          if (o && Number.isInteger(o.from)) { // a slot onto another: they swap
            if (o.from === at) { selfDrop = true; return; }
            [list[o.from], list[at]] = [list[at], list[o.from]];
            save(list);
            return;
          }
          it = o;
        }
      } catch {}
      if (!it) { try { it = fromAsset(JSON.parse(dt.getData('application/x-ts-asset') || 'null')); } catch {} }
      if (!it) { const id = dt.getData('application/x-ts-map'); if (id) it = ctx.mapItem(id); }
      if (!it || !it.kind) return;
      const old = list[at];
      list[at] = it;
      save(list);
      if (old) toast(`${it.label} in slot ${KEYS[at % SLOTS]} (instead of ${old.label})`, { undo: () => putBack(at, old), ms: 3500 });
    }
    // right-click → Put on the hotbar: the first free slot, this page first
    function addItem(it) {
      const list = slots();
      const order = [...Array(SLOTS * PAGES).keys()].sort((a, b) => (Math.floor(a / SLOTS) === page ? -1 : 0) - (Math.floor(b / SLOTS) === page ? -1 : 0) || a - b);
      const at = order.find((i) => !list[i]);
      if (at == null) { toast('Hotbar full', { ms: 2200 }); return null; }
      list[at] = it;
      save(list);
      if (folded) setFold(false);
      if (Math.floor(at / SLOTS) !== page) setPage(Math.floor(at / SLOTS));
      toast(`${it.label} is on the hotbar: ${KEYS[at % SLOTS]}${Math.floor(at / SLOTS) ? ` (page ${Math.floor(at / SLOTS) + 1})` : ''}`, { ms: 2200 });
      return at;
    }
    function slotMenu(at, x, y) {
      const it = slots()[at];
      if (!it) return;
      openMenu(x, y, [
        { header: it.label },
        { icon: 'player-play', label: 'Use', action: () => use(at) },
        ...(ctx.pick ? [{ icon: 'refresh', label: 'Change …', action: () => ctx.pick(at) }] : []),
        { icon: 'pencil', label: 'Rename …', action: async () => { const n = await askText('Name in the hotbar', it.label); if (!n) return; const list = slots(); list[at] = { ...it, label: n.slice(0, 40) }; save(list); } },
        '-',
        { icon: 'trash', label: 'Take off the hotbar', danger: true, action: () => { const list = slots(); list[at] = null; save(list); toast(`${it.label} taken off the hotbar`, { undo: () => putBack(at, it), ms: 4000 }); } },
      ]);
    }

    applyShape();
    // (Prototype 25) put something into one slot, whatever was there (the picker)
    function setSlot(at, it) {
      const list = slots(); const old = list[at];
      list[at] = it; save(list);
      toast(old ? `${it.label} in slot ${KEYS[at % SLOTS]} (instead of ${old.label})` : `${it.label} is on the hotbar: ${KEYS[at % SLOTS]}`, { undo: old ? () => putBack(at, old) : undefined, ms: 2600 });
    }
    const api = { el: root, render, press, add: addItem, use, page: () => page, setPage, slots, place, pos: () => pos, shape: () => shape, setShape, setSlot, seat, dock: () => dock, setDock };
    active = api;
    return api;
  }

  return { create, offer, add, menuItem, fromAsset, TYPE, ICON, KEYS, SLOTS };
})();
