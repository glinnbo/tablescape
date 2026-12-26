// The Party tool (Play, U): where the party is on the map. As it moves it reveals the fog: with walls
// what it can see (line of sight), without walls a circle around it. Its settings: the light it carries,
// darkvision, how far it sees, locked to the grid. Several parties for a split group, each in its own colour.
//   drag the party (or click where it goes); arrow keys move it one square
// A party is a light on the map (fx kind 'light', preset 'party'); vision.js turns it into what the party sees.
'use strict';

const PartyTool = (() => {
  const { h, iconEl, toast, round } = UI;
  // what the party carries (5e): the light sets its bright and dim reach (mapstate.js CARRY)
  const CARRY = [
    { id: 'none', label: 'None', icon: 'circle-off', tip: 'No light of their own' },
    { id: 'candle', label: 'Candle', icon: 'candle', tip: '5 ft bright, 5 ft dim' },
    { id: 'torch', label: 'Torch', icon: 'flame', tip: '20 ft bright, 20 ft dim' },
    { id: 'lantern', label: 'Lantern', icon: 'lamp', tip: 'Hooded lantern: 30 ft bright, 30 ft dim' },
    { id: 'light', label: 'Light', icon: 'sparkles', tip: 'The Light cantrip: 20 ft bright, 20 ft dim' },
    { id: 'daylight', label: 'Daylight', icon: 'sun', tip: 'The Daylight spell: 60 ft bright, 60 ft dim' },
  ];
  const COLORS = ['#ffcf8a', '#8fd3ff', '#b5f28c', '#ff9fd2', '#d7b4ff'];
  const OPEN_FT = 30; // vision.js: without walls the party sees this far unless its range says otherwise

  function create(ctx) {
    const { ui, cmd, undoable, send, pending } = ctx;
    // (YE32) a party gets a name of its own: a double click on its row
    async function rename(f) { const n = await UI.askText('Name of the party', f.name || 'Party', { ok: 'Rename' }); if (n && n.trim() && n.trim() !== f.name) cmd('fx.update', { id: f.id, name: n.trim() }); }
    const S = () => ctx.state();
    const map = () => (S() ? S().map : null);
    const view = () => ctx.view();
    const c = () => ctx.ctl;
    ui.party = { sel: null, placing: false };
    const parties = () => (map() ? map().fx.filter((f) => f.kind === 'light' && f.preset === 'party' && !f.eye) : []); // (Prototype 17: the player tokens' eyes are not parties)
    const current = () => { const list = parties(); return list.find((f) => f.id === ui.party.sel) || list[0] || null; };
    const walled = () => { const m = map(); return !!(m && m.vision && m.vision.on && m.walls && m.walls.length); };
    // (5 Dec 2026: the ruleset's lights and words: Cyberpunk RED carries a phone, a headlamp … and speaks metres; the engine
    // keeps feet, a square 5 ft there and 2 m here: m = ft / 5 × 2. Its darkvision is one switch, "Sees in the dark")
    const R = () => FXDATA.rulesOf(S() && S().settings && S().settings.rules);
    const word = (ft) => (R().grid.unit === 'm' ? `${Math.round(ft / 2.5)} m` : `${ft} ft`);
    const carries = () => R().light.carry.map((c) => ({ ...c, tip: c.id === 'none' ? 'No light of their own' : `${c.tip ? `${c.tip}: ` : ''}${word(c.bright)} bright, ${word(c.dim - c.bright)} dim` }));
    const dvSwitch = () => R().card.dark === 'switch';
    function select(id) {
      ui.party.sel = id;
      view().selectFx(id);
      ctx.refreshPop();
    }
    // the light it carries (a party from an older map: the one matching its reach)
    function carryOf(f) {
      if (!f) return null;
      if (f.carry) return f.carry;
      const hit = FXDATA.CARRIES; // (every ruleset's)
      return Object.keys(hit).find((k) => hit[k].bright === (f.bright || 0) && hit[k].dim === (f.dim || 0)) || 'custom';
    }
    const at = (f, x, y) => {
      const q = !f || f.snap === false ? { x, y } : Geom.snap(map().grid, x, y, 1); // (5 Dec 2026, Glinn: a new party is not locked to the grid)
      return { x: round(q.x, 3), y: round(q.y, 3) };
    };

    // ---------- placing: the button arms it, the party follows the mouse with the ring of what it will see,
    //            and only the click on the map puts it down (Esc cancels); a map without a party is armed by itself ----------
    let ghost = null;
    const armed = () => ui.tool === 'party' && !!map() && (ui.party.placing || !parties().length);
    function arm(on) {
      ui.party.placing = !!on;
      if (!on) hideGhost();
      ctx.refreshPop();
      if (on) toast('Click on the map where the party stands (Esc: cancel)', { ms: 3500 });
    }
    function cancel() {
      if (aim) { aim = null; hideGhost(); return true; } // (YE22)
      if (!ui.party.placing) return false;
      arm(false);
      return true;
    }
    function dropAim() { if (aim) { aim = null; hideGhost(); } } // (audit 25 Dec 2026: another map is opened: the ring of the first click stayed on it)
    function hideGhost() { if (ghost) ghost.style.display = 'none'; document.body.classList.remove('placing-party'); }
    // how far the new party will see: without walls the circle it reveals, with walls the reach of its torch
    const ringFt = () => (walled() ? (FXDATA.carryOf(R().light.first) || { dim: 40 }).dim : OPEN_FT);
    function hover(e, pt) {
      if (!armed() || !pt) { if (!aim) hideGhost(); return; }
      ghostAt(at(null, pt.x, pt.y));
    }
    function ghostAt(q) {
      const v = view();
      if (!ghost) ghost = h('div', { class: 'party-ghost' }, h('span', { class: 'party-ghost-dot' }, iconEl('users-group')));
      if (ghost.parentNode !== v.marks) v.marks.appendChild(ghost);
      const R = (ringFt() / 5) * map().grid.size;
      const a = v.mapToPx(q.x, q.y); const b = v.mapToPx(q.x + R, q.y);
      const r = Math.hypot(b.x - a.x, b.y - a.y);
      Object.assign(ghost.style, { display: '', left: `${a.x}px`, top: `${a.y}px`, width: `${2 * r}px`, height: `${2 * r}px`, borderWidth: `${1.5 / v.cam.s}px` });
      ghost.style.setProperty('--inv', String(1 / v.cam.s)); // the marker in the middle keeps its size on screen
      document.body.classList.add('placing-party');
    }
    function leave() { if (!aim) hideGhost(); }
    // (YE22) on the map the players see, a click away from the marker only shows where the party would go: a second
    // click there moves it (a drag, the arrow keys and a map in preparation move it at once, as before)
    let aim = null; // { id, x, y }

    // (YD30) a party gets a name of the GM's own ("Scouts"): a double-click on its row, or Rename … in its More
    async function renameParty(f) {
      const v = await UI.askText('Rename the party', f.name || 'Party', { ok: 'Rename' });
      if (v && v.trim() && v.trim() !== f.name) cmd('fx.update', { id: f.id, name: v.trim().slice(0, 40) });
    }
    async function addParty(where) {
      const list = parties();
      const p = where || ctx.viewCenter();
      const q = at(null, p.x, p.y);
      const r = await cmd('fx.add', {
        kind: 'light', preset: 'party', x: q.x, y: q.y, carry: R().light.first, snap: false, intensity: 1, flicker: false, sat: 0.25,
        color: COLORS[list.length % COLORS.length], name: list.length ? `Party ${list.length + 1}` : 'Party',
      });
      if (r && r.selected) select(r.selected);
      if (r && r.ok && !list.length) toast('The party is on the map. Drag it or use the arrow keys.', { ms: 5000 });
      return r;
    }

    // ---------- pointer ----------
    function pointerDown(e, pt) {
      if (!map()) return null;
      const hEl = e.target.closest && e.target.closest('.sv-handle');
      const f = hEl && parties().find((x) => x.id === hEl.dataset.id);
      if (f) {
        if (aim) { aim = null; hideGhost(); }
        if (ui.party.sel !== f.id) select(f.id);
        const p = view().fxPos(f);
        return { kind: 'partymove', id: f.id, dx: p.x - pt.x, dy: p.y - pt.y, sx: e.clientX, sy: e.clientY, moved: false, key: `party-${f.id}-${Date.now()}` };
      }
      // armed: this click puts the party down here
      if (armed()) {
        ui.party.placing = false;
        hideGhost();
        addParty(pt);
        return null;
      }
      const cur = current();
      if (!cur) return null;
      // a click on the map: the party goes there
      const q = at(cur, pt.x, pt.y);
      if (ctx.isLive && ctx.isLive() && !(aim && aim.id === cur.id && Math.hypot(aim.x - q.x, aim.y - q.y) < map().grid.size * 0.75)) {
        if (!aim) toast('Click there again to move the party (Esc: cancel)', { ms: 3000 });
        aim = { id: cur.id, x: q.x, y: q.y };
        ghostAt(q);
        return null;
      }
      if (aim) { aim = null; hideGhost(); }
      keyAt = null;
      cmd('fx.update', { id: cur.id, x: q.x, y: q.y, attachTo: null, final: true });
      return null;
    }
    function pointerMove(d, e, pt) {
      if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 4) d.moved = true;
      if (!d.moved) return;
      const f = parties().find((x) => x.id === d.id);
      if (!f) return;
      const q = at(f, pt.x + d.dx, pt.y + d.dy);
      if (d.last && d.last.x === q.x && d.last.y === q.y) return; // on the grid it jumps from square to square
      d.last = q;
      send(d.key, 'fx.update', { id: d.id, x: q.x, y: q.y, attachTo: null });
    }
    function pointerUp(d, e, pt) {
      if (!d.moved) return;
      pending.delete(d.key);
      const f = parties().find((x) => x.id === d.id);
      if (!f) return;
      const q = at(f, pt.x + d.dx, pt.y + d.dy);
      keyAt = null;
      cmd('fx.update', { id: d.id, x: q.x, y: q.y, attachTo: null, coalesce: d.key, final: true });
    }
    // arrow keys: one square that way (along the grid, also when it is turned). Quick presses go on from the
    // square the last one was sent to, so none is lost while the map's state is still on its way back.
    let keyAt = null; // { id, x, y, t }
    function key(e, id) { // (YD28: id: a party picked on the map, else the panel's)
      const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!dir || !map()) return false;
      const f = (id && parties().find((x) => x.id === id)) || current();
      if (!f) return false;
      const g = map().grid;
      const p = keyAt && keyAt.id === f.id && Date.now() - keyAt.t < 1000 ? keyAt : view().fxPos(f);
      const l = Geom.toLocal(g, p.x, p.y);
      const n = Geom.isHex(g) && f.snap !== false ? Geom.hexStep(g, p, dir[0], dir[1], 1) : Geom.fromLocal(g, l.u + dir[0] * g.size, l.v + dir[1] * g.size); // (4.1: hexes as a token walks them)
      const q = at(f, n.x, n.y);
      keyAt = { id: f.id, x: q.x, y: q.y, t: Date.now() };
      cmd('fx.update', { id: f.id, x: q.x, y: q.y, attachTo: null, final: true, coalesce: `party-keys-${f.id}` });
      return true;
    }

    // ---------- the popover ----------
    function buildPop() {
      const { seg, toggle, slider, btn, row, hint, sep, bind } = c();
      const out = [];
      const list = parties();
      const cur = current();
      if (cur && ui.party.sel !== cur.id) { ui.party.sel = cur.id; view().selectFx(cur.id); }
      // the first party arrived or the last one left: the popover changes its shape
      const had = list.length > 0;
      bind(() => { if ((parties().length > 0) !== had) setTimeout(() => ctx.reopen(), 0); });
      // the parties (a split group has several)
      const rows = h('div', { class: 'party-list' });
      bind(() => {
        const all = parties();
        const sig = JSON.stringify([all.map((f) => [f.id, f.name, f.color, f.hidden]), ui.party.sel]);
        if (rows.dataset.sig === sig) return;
        rows.dataset.sig = sig;
        rows.innerHTML = '';
        for (const f of all) {
          rows.append(h('div', { class: `party-row ${f.id === ui.party.sel ? 'on' : ''}`, dataset: { id: f.id }, 'data-tip': 'Double click: rename', onclick: () => select(f.id), ondblclick: () => rename(f) },
            h('span', { class: 'party-dot', style: `background:${f.color || COLORS[0]}` }),
            h('span', { class: 'grow ellipsis', ondblclick: (e) => { e.stopPropagation(); renameParty(f); } }, f.name || 'Party'), // (YD30: a double-click renames)
            h('button', { class: 'icon-btn', 'aria-label': f.hidden ? `Show ${f.name}` : `Hide ${f.name}`, 'data-tip': f.hidden ? 'Back on the map: it sees again' : 'Off the map for now: it stops seeing', onclick: (e) => { e.stopPropagation(); cmd('fx.update', { id: f.id, hidden: !f.hidden }); } }, iconEl(f.hidden ? 'eye-off' : 'eye')),
            h('button', { class: 'icon-btn', 'aria-label': `Remove ${f.name}`, 'data-tip': 'Remove this party (what it revealed stays revealed)', onclick: (e) => { e.stopPropagation(); undoable('fx.remove', { id: f.id }, `${f.name || 'Party'} removed`); } }, iconEl('trash'))));
        }
      });
      // Prototype 17: player tokens on this map see for themselves: the marker rests
      const idleHint = h('p', { class: 'hint warn-text', 'data-tip': 'Player tokens see for themselves on this map' }, 'The party marker rests'); // (R8: the reason in its tip)
      bind(() => { idleHint.hidden = !(map() && Vision.markersIdle(map())); });
      out.push(idleHint);
      // (R8: "Click on the map where the party stands" is the note that shows when it is armed; no second line here)
      if (!list.length) {
        // (R8: no "No party on this map yet": the button below says what to do)
        const b = btn('Put the party on the map', 'users-group', () => arm(true), { kind: 'primary wide', tip: 'Then click on the map where they stand' });
        bind(() => b.classList.toggle('on', armed()));
        out.push(row(b));
      } else {
        out.push(rows);
        const b = btn('Another party', 'plus', () => arm(!ui.party.placing), { kind: 'ghost', tip: 'For a split group: click it, then click on the map where they stand' });
        bind(() => b.classList.toggle('on', armed()));
        out.push(row(b));
      }
      if (cur) {
        const sel = () => parties().find((f) => f.id === ui.party.sel) || current();
        const set = (patch) => { const f = sel(); if (f) cmd('fx.update', { id: f.id, ...patch, coalesce: `party-set-${f.id}` }); };
        out.push(sep());
        // YE5: while player tokens see for themselves the marker's settings change nothing: they stay, greyed, and a
        // button leads to the character cards, where each token's sight is set
        const cards = h('button', { class: 'link-btn', onclick: () => Characters.openEditor({ state: S }) }, 'Character cards');
        bind(() => { cards.hidden = !(map() && Vision.markersIdle(map())); });
        out.push(cards);
        const sets = h('div', { class: 'stack party-sets' });
        bind(() => { sets.classList.toggle('resting', !!(map() && Vision.markersIdle(map()))); });
        const top = out.length;
        // (5 Dec 2026, Glinn's mockup) the six lights in one row, a choice like Darkvision: the panel a third shorter
        out.push(seg({ label: 'Light they carry', cls: 'lt-seg', options: carries().map((c) => ({ value: c.id, label: c.label, icon: c.icon, tip: c.tip })), get: () => carryOf(sel()), set: (v) => set({ carry: v }) }));
        out.push(seg({ label: dvSwitch() ? 'In the dark' : 'Darkvision', options: dvSwitch() ? [{ value: 0, label: 'None' }, { value: FXDATA.DARK_FAR, label: 'Sees in the dark' }] : [0, 30, 60, 90, 120, ...(((sel() || {}).darkvision || 0) % 30 ? [(sel() || {}).darkvision] : [])].sort((a, b) => a - b).map((v) => ({ value: v, label: v ? word(v) : 'None' })), // (YE32: 30 and 90 ft too, and a value of its own shows lit)
          get: () => (sel() || {}).darkvision || 0, set: (v) => set({ darkvision: v }) }));
        // 4.2: what the character cards say (the best darkvision of those here today)
        const fromCards = Characters.darkvision(S());
        if (fromCards && fromCards !== ((sel() || {}).darkvision || 0)) out.push(h('button', { class: 'link-btn', 'data-tip': 'The best darkvision of the characters here today (their cards)', onclick: () => set({ darkvision: fromCards }) }, `From the character cards: ${dvSwitch() ? 'sees in the dark' : `${fromCards} ft`}`));
        // (YE20: "as far as the walls allow" is the step past 120 ft, so left always means seeing less; stored as 0, as before)
        out.push(slider({ label: 'They see', min: 5, max: 125, step: 5, get: () => (sel() || {}).range || (walled() ? 125 : OPEN_FT), set: (v, k) => { const f = sel(); if (f) send(k, 'fx.update', { id: f.id, range: v > 120 ? (walled() ? 0 : 120) : v }); },
          fmt: (v) => (v <= 120 || !walled() ? word(Math.min(v, 120)) : 'As far as the walls allow') })); // (without walls "unset" is 30 ft: shown there)
        sets.append(...out.splice(top)); out.push(sets); // (the grid lock still works: it stays as it was)
        out.push(toggle({ label: 'Locked to the grid', get: () => (sel() || {}).snap !== false, set: (v) => { const f = sel(); if (!f) return; set({ snap: v }); if (v) { const q = at({ snap: true }, f.x, f.y); cmd('fx.update', { id: f.id, x: q.x, y: q.y }); } } }));
      }
      // fog: the party reveals as it goes
      const fogBox = h('div', { class: 'stack' });
      bind(() => {
        const m = map();
        const sig = `${m.fog.enabled}|${m.fog.ops.length > 0}|${walled()}`;
        if (fogBox.dataset.sig === sig) return;
        fogBox.dataset.sig = sig;
        fogBox.innerHTML = '';
        if (!m.fog.enabled) {
          const go = () => (map().fog.ops.length ? cmd('fog.enabled', { enabled: true }) : undoable('fog.base', { base: 'cover' }, 'The map is covered: the party reveals what it sees'));
          fogBox.append(row(btn('Let the party explore', 'eye-check', go, { kind: 'wide', tip: 'Covers the map with fog; the party reveals what it sees' })));
        }
      });
      out.push(sep(), fogBox);
      // YE7: how dark explored ground out of sight looks, here too (the same setting as under Walls and Fog → Sight)
      out.push(slider({ label: 'Explored, out of sight', min: 0, max: 0.9, step: 0.05, get: () => map().vision.dim, set: (v, k) => send(k, 'vision.update', { dim: v }), fmt: (v) => (v < 0.03 ? 'Clear' : `${Math.round(v * 100)}% darker`) }));
      return h('div', { class: 'stack party-pop' }, ...out);
    }

    function toolChanged(t) {
      if (t !== 'party') aim = null;
      if (t !== 'party' && ui.party.placing) { ui.party.placing = false; hideGhost(); }
      if (t !== 'party') hideGhost();
      if (t === 'party') { const f = current(); if (f) { ui.party.sel = f.id; view().selectFx(f.id); } }
      else if (ui.party.sel && ui.selFx !== ui.party.sel) view().selectFx(ui.selFx || null);
    }

    return { pointerDown, pointerMove, pointerUp, key, buildPop, toolChanged, addParty, renameParty, parties, owns: (k) => k === 'partymove', CARRY, carries, arm, cancel, dropAim, hover, leave, armed, carryOf };
  }

  return { create, CARRY };
})();
