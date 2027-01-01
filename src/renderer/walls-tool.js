// The Walls tool (W) on the GM screen: walls, rooms, doors; line of sight settings;
// walls from Dungeon Alchemist, Dungeondraft (Universal VTT) and Foundry VTT files.
//   Walls  click from corner to corner (double-click, Enter, Esc or right-click ends the line)
//   Room   drag a rectangle: four walls
//   Door   click a wall to put a door into it, or draw one from end to end
//   Edit   drag wall ends (walls that meet there move along), drag a wall to move it; click a wall to select it
//          (corners can also be dragged in Walls mode: a click on a corner starts a new line there, a drag moves it)
//   Erase  click a wall, or drag a box over several
// Doors: in the Walls tool a click opens or closes one. In the Play tools (Select, Tokens, Fog, Party, Spells) a door is
// a lock on the map: a click asks "Open the door?" Yes / No (Prototype 4). Players never see walls or door markers.
// gm-play.js owns the canvas input and hands the pointer to this tool.
'use strict';

const WallsTool = (() => {
  const { h, iconEl, toast, openMenu, clamp, round } = UI;
  const ts = window.ts;
  const MODES = [
    { value: 'wall', label: 'Walls', icon: 'wall', tip: 'Click from corner to corner. Double-click, Enter or right-click ends the line' },
    { value: 'room', label: 'Room', icon: 'border-outer', tip: 'Drag a rectangle: four walls at once' },
    { value: 'door', label: 'Door', icon: 'door', tip: 'Click a wall to put a door into it, or drag to draw one' },
    { value: 'edit', label: 'Edit', icon: 'vector', tip: 'Drag a corner or a whole wall. Click a wall to select it. Right-click for more' }, // (YC10)
    { value: 'erase', label: 'Erase', icon: 'eraser', tip: 'Click a wall to remove it, or drag a box over several' },
  ];
  const PLAY_TOOLS = ['select', 'token', 'fog', 'party', 'spell'];
  const KIND_ICON = { wall: 'wall', window: 'window', invisible: 'ghost' }; // (Prototype 14)
  const OWN = new Set(['wallclick', 'wallroom', 'walldoor', 'wallend', 'wallmove', 'wallbox']);

  function create(ctx) {
    const { ui, cmd, undoable } = ctx;
    const S = () => ctx.state();
    const view = () => ctx.view();
    const map = () => (S() ? S().map : null);
    const c = () => ctx.ctl;
    const prefs = { mode: 'wall', snap: true, door: 1, kind: 'wall' }; // (Prototype 14: kind: wall | window | invisible)
    try { Object.assign(prefs, JSON.parse(localStorage.getItem('wallPrefs') || '{}')); } catch {}
    if (prefs.mode === 'erase') prefs.mode = 'wall'; // (UI audit VG5: never start in Erase: W opened in it and the first click removed a wall)
    ui.walls = { ...prefs, chain: null, sel: null, hover: null };
    const W = ui.walls;
    const doorKind = () => (W.door === 3 ? { door: 1, thru: true } : { door: W.door }); // (3: see-through)
    const save = () => { try { localStorage.setItem('wallPrefs', JSON.stringify({ mode: W.mode, snap: W.snap, door: W.door, kind: W.kind })); } catch {} };
    const kindArg = () => (W.kind === 'window' || W.kind === 'invisible' ? { kind: W.kind } : {});
    const wallOf = (id) => (map() && id ? map().walls.find((w) => w.id === id) || null : null);
    const pxIn = () => 1 / (view().cam.s * view().ppi * map().view.zoom); // one screen pixel in map inches

    // ---------- snapping: ends of other walls first, then grid corners (26 Dec 2026: on hexes too, and the middles of their sides) ----------
    function snapPt(p, e, skip) {
      if (e && e.altKey) return { x: p.x, y: p.y, snapped: false };
      const tol = 11 * pxIn();
      let best = null; let bd = tol;
      for (const w of map().walls) {
        if (skip && skip.has(w.id)) continue;
        for (const [x, y] of [[w.x1, w.y1], [w.x2, w.y2]]) {
          const d = Math.hypot(x - p.x, y - p.y);
          if (d < bd) { bd = d; best = { x, y, snapped: true, end: true }; }
        }
      }
      if (best) return best;
      // Prototype 14: anywhere along another wall (a grid point on it first): a new wall ending there joins it (a T)
      let line = null; let ld = tol;
      for (const w of map().walls) {
        if (w.door || (skip && skip.has(w.id))) continue;
        const ex = w.x2 - w.x1; const ey = w.y2 - w.y1; const L2 = ex * ex + ey * ey;
        if (!(L2 > 0)) continue;
        const t = Math.max(0, Math.min(1, ((p.x - w.x1) * ex + (p.y - w.y1) * ey) / L2));
        const qx = w.x1 + ex * t; const qy = w.y1 + ey * t; const d = Math.hypot(qx - p.x, qy - p.y);
        if (d < ld) { ld = d; line = { w, x: qx, y: qy, ex, ey, L2 }; }
      }
      if (line) {
        const g0 = map().grid;
        if (W.snap && Geom.isHex(g0)) {
          const q = Geom.hexMarks(g0, line.x, line.y).find((o) => onWall(line.w, o) && Math.hypot(o.x - p.x, o.y - p.y) < tol);
          if (q) return { x: round(q.x, 3), y: round(q.y, 3), snapped: true, wall: true };
        } else if (W.snap) { // a grid corner (or half) that lies on this wall, near the pointer
          const { u, v } = Geom.toLocal(g0, line.x, line.y); const st = g0.size / 2;
          for (const [du, dv] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const q = Geom.fromLocal(g0, (Math.round(u / st) + du) * st, (Math.round(v / st) + dv) * st);
            const t = ((q.x - line.w.x1) * line.ex + (q.y - line.w.y1) * line.ey) / line.L2;
            if (t <= 0 || t >= 1) continue;
            const on = Math.hypot(line.w.x1 + line.ex * t - q.x, line.w.y1 + line.ey * t - q.y);
            if (on < 0.01 && Math.hypot(q.x - p.x, q.y - p.y) < tol) return { x: round(q.x, 3), y: round(q.y, 3), snapped: true, wall: true };
          }
        }
        return { x: round(line.x, 3), y: round(line.y, 3), snapped: true, wall: true };
      }
      const g = map().grid;
      if (W.snap && Geom.isHex(g)) { const q = Geom.hexMarks(g, p.x, p.y)[0]; return { x: round(q.x, 3), y: round(q.y, 3), snapped: true, grid: true }; }
      if (W.snap) {
        const { u, v } = Geom.toLocal(g, p.x, p.y);
        const s = g.size;
        // corners, and the middle of each side (for half-square walls)
        const step = s / 2;
        const q = Geom.fromLocal(g, Math.round(u / step) * step, Math.round(v / step) * step);
        return { x: round(q.x, 3), y: round(q.y, 3), snapped: true };
      }
      return { x: p.x, y: p.y, snapped: false };
    }

    // does a point of the grid lie on a wall, between its ends?
    function onWall(w, q) {
      const ex = w.x2 - w.x1; const ey = w.y2 - w.y1; const t = ((q.x - w.x1) * ex + (q.y - w.y1) * ey) / (ex * ex + ey * ey);
      return t > 0 && t < 1 && Math.hypot(w.x1 + ex * t - q.x, w.y1 + ey * t - q.y) < 0.01;
    }

    // ---------- drawing a line of walls ----------
    function endChain() {
      if (!W.chain) return false;
      W.chain = null;
      view().setWallPreview(null);
      return true;
    }
    const chainActive = () => !!W.chain;
    // UI audit VG1: the last corner of the line goes (Backspace, Delete, Ctrl Z) and the line stays open. Each click's
    // wall is a step of its own (they were one step when clicked within 2.5 s, so Undo took one, some or all of them).
    let lastHover = null;
    function back() {
      const C = W.chain;
      if (!C) return false;
      if (C.pts.length <= 1) { endChain(); return true; }
      C.pts.pop();
      const key = (C.segs || []).pop();
      if (key) cmd('history.cancel', { key });
      if (lastHover) hover(lastHover.e, lastHover.pt); else view().setWallPreview(null);
      return true;
    }
    function addSeg(a, b, extra = {}) {
      if (Math.hypot(b.x - a.x, b.y - a.y) < 0.02) return null;
      return cmd('wall.add', { segs: [[a.x, a.y, b.x, b.y]], coalesce: W.chain ? W.chain.key : null, ...kindArg(), ...extra });
    }

    // ---------- doors ----------
    // where a door goes when you click a wall: one square, lined up with the grid on straight walls
    function doorSpan(w, p) {
      const g = map().grid;
      const ex = w.x2 - w.x1; const ey = w.y2 - w.y1;
      const L = Math.hypot(ex, ey);
      const size = Math.min(L, g.size);
      const t = clamp(((p.x - w.x1) * ex + (p.y - w.y1) * ey) / (L * L), 0, 1);
      let c0 = t * L - size / 2;
      if (!Geom.isHex(g)) {
        // straight along the grid: the door fills the square that was clicked
        const a = Geom.toLocal(g, w.x1, w.y1); const b = Geom.toLocal(g, w.x2, w.y2);
        const axis = Math.abs(b.u - a.u) > Math.abs(b.v - a.v) ? 'u' : 'v';
        const other = axis === 'u' ? 'v' : 'u';
        if (Math.abs(b[other] - a[other]) < 0.02 * g.size) {
          const pc = Geom.toLocal(g, p.x, p.y)[axis];
          const cell = Math.floor(pc / g.size) * g.size;
          const dir = Math.sign(b[axis] - a[axis]) || 1;
          c0 = dir > 0 ? cell - a[axis] : a[axis] - (cell + g.size);
        }
      } else {
        // (26 Dec 2026) on hexes: from one side of a hex to the other, where the wall runs along them; else round the click
        const at = Geom.hexMarks(g, p.x, p.y, 3).filter((q) => onWall({ x1: w.x1 - ex, y1: w.y1 - ey, x2: w.x2 + ex, y2: w.y2 + ey }, q)).map((q) => ((q.x - w.x1) * ex + (q.y - w.y1) * ey) / L);
        const from = at.filter((q) => q > -0.01 * g.size && q + size < L + 0.01 * g.size && at.some((o) => Math.abs(o - q - g.size) < 0.01 * g.size)).sort((q, o) => Math.abs(q - c0) - Math.abs(o - c0))[0];
        if (from !== undefined && Math.abs(from - c0) <= size / 2 + 0.01 * g.size) c0 = from;
      }
      c0 = clamp(c0, 0, L - size);
      return { t0: c0 / L, t1: (c0 + size) / L };
    }
    function toggleDoor(id) { const w = wallOf(id); return cmd('wall.door', w && w.locked ? { id, open: true } : { id }); } // (a locked door is opened only on purpose)
    const lockDoor = (w) => cmd('wall.update', { id: w.id, locked: !w.locked, stepLabel: w.locked ? 'Door unlocked' : 'Door locked' });
    const onTable = () => { const s = S(); return !!(s && s.table && s.editMapId && s.table.liveMapId === s.editMapId); };
    // Prototype 4: a click on a lock in a Play tool asks first (a slip of the mouse shows the players the next room)
    let ask = null;
    function closeAsk() {
      if (!ask) return;
      ask.el.remove(); document.removeEventListener('keydown', ask.key, true); document.removeEventListener('pointerdown', ask.out, true);
      ask = null;
    }
    function askDoor(id) {
      closeAsk();
      const w = map() && (map().walls || []).find((x) => x.id === id);
      const mark = document.querySelector(`.sv-door[data-id="${id}"]`);
      if (!w || !mark) return;
      const go = () => { closeAsk(); toggleDoor(id); };
      const yes = h('button', { class: 'btn small primary', onclick: go }, 'Yes');
      const no = h('button', { class: 'btn small', onclick: closeAsk }, 'No');
      const el = h('div', { class: 'door-ask', role: 'dialog', 'aria-label': 'Door' },
        h('b', {}, !w.door ? (w.shut ? 'Open the window?' : 'Close the window?') : w.open ? 'Close the door?' : w.locked ? 'Locked. Open it anyway?' : w.door === 2 ? 'Open the secret door?' : 'Open the door?'), h('div', { class: 'door-ask-btns' }, yes, no, w.door ? h('button', { class: 'btn small', onclick: () => { closeAsk(); lockDoor(w); } }, w.locked ? 'Unlock' : 'Lock') : null));
      document.body.append(el);
      const r = mark.getBoundingClientRect(); const b = el.getBoundingClientRect();
      const x = clamp(r.left + r.width / 2 - b.width / 2, 8, window.innerWidth - b.width - 8);
      const above = r.top - b.height - 10;
      el.style.left = `${round(x)}px`; el.style.top = `${round(above > 8 ? above : r.bottom + 10)}px`;
      ask = {
        el, id,
        key: (e) => {
          const k = e.key.toLowerCase();
          if (k === 'enter' || k === 'y') { e.preventDefault(); e.stopPropagation(); go(); } else if (k === 'escape' || k === 'n') { e.preventDefault(); e.stopPropagation(); closeAsk(); }
        },
        out: (e) => { if (!el.contains(e.target)) closeAsk(); },
      };
      document.addEventListener('keydown', ask.key, true);
      setTimeout(() => { if (ask && ask.el === el) document.addEventListener('pointerdown', ask.out, true); }, 0);
      yes.focus();
    }

    // ---------- corners ----------
    // the corner under the pointer (within 10 screen pixels), with every wall end that meets there
    function cornerAt(pt) {
      const m = map();
      const tol = 10 * pxIn();
      let at = null; let bd = tol;
      for (const w of m.walls) {
        for (const [x, y] of [[w.x1, w.y1], [w.x2, w.y2]]) { const d = Math.hypot(x - pt.x, y - pt.y); if (d < bd) { bd = d; at = { x, y }; } }
      }
      return at ? { at, ends: endsAt(at) } : null;
    }
    function endsAt(at) {
      const ends = [];
      for (const w of map().walls) {
        if (Math.hypot(w.x1 - at.x, w.y1 - at.y) < 1e-3) ends.push({ id: w.id, k: 1 });
        if (Math.hypot(w.x2 - at.x, w.y2 - at.y) < 1e-3) ends.push({ id: w.id, k: 2 });
      }
      return ends;
    }
    function grabCorner(c, e, fallback) {
      return { kind: 'wallend', at: c.at, ends: c.ends, skip: new Set(c.ends.map((q) => q.id)), key: `wallend-${Date.now()}`, moved: false, sx: e.clientX, sy: e.clientY, fallback };
    }
    // patches for wall ends moved by (dx, dy) from where they were
    function movePatches(groups) {
      const by = new Map();
      for (const g of groups) {
        for (const q of g.ends) {
          const o = by.get(q.id) || { id: q.id };
          if (q.k === 1) { o.x1 = round(g.to.x, 3); o.y1 = round(g.to.y, 3); } else { o.x2 = round(g.to.x, 3); o.y2 = round(g.to.y, 3); }
          by.set(q.id, o);
        }
      }
      return [...by.values()];
    }

    // ---------- pointer ----------
    let lastDown = { t: -1e9, x: 0, y: 0 }; // (audit 25 Dec 2026: a pointer event does not count clicks (e.detail is 0): two presses close in time and place are a double click, as in the Map table)
    function pointerDown(e, pt) {
      const m = map();
      if (!m) return null;
      const doorEl = e.target.closest && e.target.closest('.sv-door');
      // (UI audit VG4, Glinn: ask first) while the map is on the table a door's marker asks before it opens, as in the Play tools
      // (YC34) a line being drawn places its corner on a door marker: the click does not open the door
      if (doorEl && W.mode !== 'edit' && W.mode !== 'erase' && !(W.chain && W.mode === 'wall')) { if (onTable()) askDoor(doorEl.dataset.id); else toggleDoor(doorEl.dataset.id); return null; }
      switch (W.mode) {
        case 'wall': {
          const twice = e.timeStamp - lastDown.t < 400 && Math.hypot(e.clientX - lastDown.x, e.clientY - lastDown.y) < 6;
          lastDown = twice ? { t: -1e9, x: 0, y: 0 } : { t: e.timeStamp, x: e.clientX, y: e.clientY };
          if (twice && W.chain) { endChain(); return null; } // double-click ends the line
          // on a corner: a drag moves it, a click starts a new line there
          if (!W.chain) { const cn = cornerAt(pt); if (cn) return grabCorner(cn, e, 'wall'); }
          const p = snapPt(pt, e);
          if (!W.chain) {
            W.chain = { pts: [p], key: `chain-${Date.now()}` };
          } else {
            const last = W.chain.pts[W.chain.pts.length - 1];
            const segKey = `${W.chain.key}-${W.chain.pts.length}`; // (VG1: a step of its own)
            const made = addSeg(last, p, { coalesce: segKey });
            W.chain.pts.push(p);
            (W.chain.segs = W.chain.segs || []).push(made ? segKey : null);
            const first = W.chain.pts[0];
            if (W.chain.pts.length > 2 && Math.hypot(p.x - first.x, p.y - first.y) < 1e-3) { endChain(); return null; } // closed a loop
          }
          hover(e, pt);
          return { kind: 'wallclick' };
        }
        case 'room': {
          const p = snapPt(pt, e);
          return { kind: 'wallroom', a: p, b: p };
        }
        case 'door': {
          const w = view().wallAtScreen(e.clientX, e.clientY, 10, (x) => !x.door);
          if (w) {
            const sp = doorSpan(w, pt);
            cmd('wall.split', { id: w.id, t0: sp.t0, t1: sp.t1, ...doorKind() });
            return null;
          }
          const d = view().wallAtScreen(e.clientX, e.clientY, 10, (x) => x.door);
          if (d) { if (onTable() && document.querySelector(`.sv-door[data-id="${d.id}"]`)) askDoor(d.id); else toggleDoor(d.id); return null; } // (VG4)
          const p = snapPt(pt, e);
          return { kind: 'walldoor', a: p, b: p };
        }
        case 'edit': {
          if (doorEl) { select(doorEl.dataset.id); return null; }
          // grab the end of a wall: every wall meeting there moves along
          const cn = cornerAt(pt);
          if (cn) return grabCorner(cn, e, null);
          const w = view().wallAtScreen(e.clientX, e.clientY, 9);
          select(w ? w.id : null);
          // drag a wall: it moves with both corners (walls joined there stretch along)
          if (w) {
            const a = { x: w.x1, y: w.y1 }; const b = { x: w.x2, y: w.y2 };
            const ea = endsAt(a); const eb = endsAt(b);
            return { kind: 'wallmove', id: w.id, a, b, ea, eb, p0: pt, skip: new Set([...ea, ...eb].map((q) => q.id)), key: `wallmove-${Date.now()}`, moved: false, sx: e.clientX, sy: e.clientY };
          }
          return null;
        }
        case 'erase': {
          const w = (doorEl && wallOf(doorEl.dataset.id)) || view().wallAtScreen(e.clientX, e.clientY, 10);
          // (YC29) a door erased becomes wall, not a hole the party sees through; a second click erases that
          if (w && w.door) { undoable('wall.update', { id: w.id, door: 0 }, 'Door removed: a wall is left'); return null; }
          if (w) { undoable('wall.remove', { ids: [w.id] }); return null; }
          return { kind: 'wallbox', a: pt, b: pt };
        }
        default: return null;
      }
    }
    function pointerMove(d, e, pt) {
      if (d.kind === 'wallroom' || d.kind === 'walldoor') {
        d.b = snapPt(pt, e);
        view().setWallPreview({ segs: d.kind === 'wallroom' ? roomSegs(map().grid, d.a, d.b) : [[d.a.x, d.a.y, d.b.x, d.b.y]], door: d.kind === 'walldoor', kind: d.kind === 'wallroom' ? kindArg().kind : null, at: d.b, snapped: d.b.snapped, onWall: !!d.b.wall });
      } else if (d.kind === 'wallend') {
        // (UI audit VG5: with the Walls tool a corner needs a real pull, 7 px: a shaky click moved it and snapped it to the grid)
        if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > (d.fallback === 'wall' ? 7 : 3)) d.moved = true;
        if (!d.moved) return;
        const p = snapPt(pt, e, d.skip);
        d.to = p;
        ctx.send(d.key, 'wall.many', { patches: d.ends.map((q) => (q.k === 1 ? { id: q.id, x1: p.x, y1: p.y } : { id: q.id, x2: p.x, y2: p.y })) });
        view().setWallPreview({ at: p, snapped: p.snapped });
      } else if (d.kind === 'wallmove') {
        if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 3) d.moved = true;
        if (!d.moved) return;
        // the first corner snaps (other walls' ends, the grid); the whole wall keeps its shape
        const q = snapPt({ x: d.a.x + pt.x - d.p0.x, y: d.a.y + pt.y - d.p0.y }, e, d.skip);
        const g = map().grid;
        if (q.grid && Geom.hexMarks(g, d.a.x, d.a.y)[0].d < 0.01) { const s = Geom.hexShift(g, pt.x - d.p0.x, pt.y - d.p0.y); q.x = round(d.a.x + s.x, 3); q.y = round(d.a.y + s.y, 3); } // (26 Dec 2026: a wall that lies on the hexes goes whole hexes, so its other end stays on them: from a corner to a side's middle it did not)
        const dx = q.x - d.a.x; const dy = q.y - d.a.y;
        d.patches = movePatches([{ ends: d.ea, to: q }, { ends: d.eb, to: { x: d.b.x + dx, y: d.b.y + dy } }]);
        ctx.send(d.key, 'wall.many', { patches: d.patches });
        view().setWallPreview({ at: q, snapped: q.snapped });
      } else if (d.kind === 'wallbox') {
        d.b = pt;
        const r = rectOf(d.a, d.b); // (YC16: the walls the box will take light up while it is dragged)
        view().setWallPreview({ box: r, hot: 'erase', segs: map().walls.filter((w) => segInRect(w, r)).map((w) => [w.x1, w.y1, w.x2, w.y2]) });
      }
    }
    function pointerUp(d, e, pt) {
      if (d.kind === 'wallroom') {
        const b = snapPt(pt, e);
        view().setWallPreview(null);
        if (roomSegs(map().grid, d.a, b).every((q) => Math.hypot(q[2] - q[0], q[3] - q[1]) > 0.05)) cmd('wall.add', { segs: roomSegs(map().grid, d.a, b), ...kindArg() });
      } else if (d.kind === 'walldoor') {
        const b = snapPt(pt, e);
        view().setWallPreview(null);
        if (Math.hypot(b.x - d.a.x, b.y - d.a.y) > 0.1) cmd('wall.add', { segs: [[d.a.x, d.a.y, b.x, b.y]], ...doorKind() });
      } else if (d.kind === 'wallend') {
        view().setWallPreview(null);
        if (d.moved && d.to) {
          ctx.pending.delete(d.key);
          const p = d.to;
          cmd('wall.many', { coalesce: d.key, patches: d.ends.map((q) => (q.k === 1 ? { id: q.id, x1: p.x, y1: p.y } : { id: q.id, x2: p.x, y2: p.y })) });
        } else if (!d.moved && d.fallback === 'wall') {
          // a click on a corner (no drag): a new line of walls starts there
          W.chain = { pts: [{ x: d.at.x, y: d.at.y, snapped: true, end: true }], key: `chain-${Date.now()}` };
          hover(e, pt);
        }
      } else if (d.kind === 'wallmove') {
        view().setWallPreview(null);
        if (d.moved && d.patches) {
          ctx.pending.delete(d.key);
          cmd('wall.many', { coalesce: d.key, patches: d.patches });
        }
      } else if (d.kind === 'wallbox') {
        view().setWallPreview(null);
        const r = rectOf(d.a, pt);
        const ids = map().walls.filter((w) => segInRect(w, r)).map((w) => w.id);
        if (ids.length) undoable('wall.remove', { ids });
      }
    }
    function hover(e, pt) {
      if (ui.tool !== 'walls' || !map()) return;
      lastHover = { e, pt };
      // over a corner it can be grabbed
      document.body.classList.toggle('wall-grab', !W.chain && (W.mode === 'wall' || W.mode === 'edit') && !!cornerAt(pt));
      if (W.mode === 'wall' || W.mode === 'room' || W.mode === 'door') hot = '';
      if (W.mode === 'wall') {
        const p = snapPt(pt, e);
        const last = W.chain && W.chain.pts[W.chain.pts.length - 1];
        view().setWallPreview({ segs: last ? [[last.x, last.y, p.x, p.y]] : [], at: p, snapped: p.snapped, onWall: !!p.wall, kind: kindArg().kind });
      } else if (W.mode === 'room' || W.mode === 'door') {
        const p = snapPt(pt, e);
        // (UI audit VG6) Door: the door a click would make shows on the wall under the pointer
        const w = W.mode === 'door' ? view().wallAtScreen(e.clientX, e.clientY, 10, (x) => !x.door) : null;
        const sp = w ? doorSpan(w, pt) : null;
        const seg = sp ? [[w.x1 + (w.x2 - w.x1) * sp.t0, w.y1 + (w.y2 - w.y1) * sp.t0, w.x1 + (w.x2 - w.x1) * sp.t1, w.y1 + (w.y2 - w.y1) * sp.t1]] : [];
        view().setWallPreview({ segs: seg, door: !!sp, at: p, snapped: p.snapped, onWall: !!p.wall });
      } else {
        // (UI audit VG6) Erase and Edit: the wall a click would take lights up
        const w = view().wallAtScreen(e.clientX, e.clientY, W.mode === 'erase' ? 10 : 9);
        const key = w ? `${W.mode}:${w.id}` : '';
        if (key !== hot || !!w !== !!view().wallPreview) { hot = key; view().setWallPreview(w ? { segs: [[w.x1, w.y1, w.x2, w.y2]], hot: W.mode } : null); }
      }
    }
    let hot = '';
    function leave() { document.body.classList.remove('wall-grab'); if (!W.chain && view().wallPreview) view().setWallPreview(null); }
    function toolChanged(t) {
      if (t !== 'walls') { endChain(); select(null); document.body.classList.remove('wall-grab'); if (view().wallPreview) view().setWallPreview(null); }
      closeAsk();
      view().setWallMode(t === 'walls' ? 'edit' : t === 'oldschool' ? 'draw' : PLAY_TOOLS.includes(t) ? 'doors' : false); // (Prototype 4: the locks show in every Play tool)
    }
    function select(id) {
      const was = W.sel;
      W.sel = id;
      view().setWallSelected(id);
      if (was !== id && ctx.popId() === 'walls') ctx.refreshPop(); // (YC10: the panel's Kind follows the picked wall)
    }
    function setMode(m) {
      endChain();
      W.mode = m;
      save();
      if (ui.tool !== 'walls') ctx.setTool('walls');
      if (ctx.popId() === 'walls') ctx.openPop('walls'); // the hint and options depend on the mode
      if (view().wallPreview) view().setWallPreview(null);
      if (ctx.hint) ctx.hint(); // (YC34: the hint line follows the tool at once)
    }
    // (YC34) W cycles Walls, Room, Door, Edit: never into Erase (a slip of the key there and the next click removes a wall)
    function cycle() {
      const list = MODES.filter((x) => x.value !== 'erase');
      const i = list.findIndex((x) => x.value === W.mode);
      setMode(list[(i + 1) % list.length].value);
      return MODES.find((x) => x.value === W.mode).label;
    }
    // (YC34) the arrow keys nudge the picked wall half a square (Shift: a pixel); walls joined at its ends stretch along
    function nudge(ax, ay, fine) {
      const w = ui.tool === 'walls' && W.mode === 'edit' ? wallOf(W.sel) : null;
      if (!w) return false;
      const g = map().grid;
      const st = fine ? pxIn() : g.size / 2;
      const o = Geom.fromLocal(g, 0, 0); const q = Geom.fromLocal(g, ax * st, ay * st);
      let dx = q.x - o.x; let dy = q.y - o.y;
      if (!fine && Geom.isHex(g)) ({ dx, dy } = Geom.hexStep(g, { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 }, ax, ay, 1)); // (26 Dec 2026: on hexes a whole one, as a token goes: half a one leaves the corners)
      const a = { x: w.x1, y: w.y1 }; const b = { x: w.x2, y: w.y2 };
      cmd('wall.many', { coalesce: `wallnudge-${w.id}`, patches: movePatches([{ ends: endsAt(a), to: { x: a.x + dx, y: a.y + dy } }, { ends: endsAt(b), to: { x: b.x + dx, y: b.y + dy } }]) });
      return true;
    }
    function removeSelected() {
      if (!W.sel || !wallOf(W.sel)) return false;
      undoable('wall.remove', { ids: [W.sel] });
      select(null);
      return true;
    }
    // Enter / Esc while drawing end the line of walls
    function key(k) {
      if ((k === 'enter' || k === 'escape') && W.chain) { endChain(); return true; }
      if (k === 'escape' && W.sel && ui.tool === 'walls') { select(null); return true; } // (YC34: Esc lets go of the picked wall first)
      if ((k === 'delete' || k === 'backspace') && W.chain) return back(); // (VG1)
      if ((k === 'delete' || k === 'backspace') && ui.tool === 'walls') return removeSelected();
      return false;
    }

    // right-click on a wall or a door
    function radial(w, x, y) {
      if (!w) return false;
      select(ui.tool === 'walls' ? w.id : null);
      const items = w.door
        ? [
          { icon: w.open ? 'door' : 'door-enter', label: w.open ? 'Close' : 'Open', run: () => toggleDoor(w.id) },
          { icon: w.locked ? 'lock-open' : 'lock', label: w.locked ? 'Unlock' : 'Lock', run: () => lockDoor(w) },
          { icon: 'eye-off', label: w.door === 2 ? 'Normal door' : 'Secret door', run: () => cmd('wall.update', { id: w.id, door: w.door === 2 ? 1 : 2 }) },
          ...(w.door === 1 ? [{ icon: w.thru ? 'door' : 'grid-4x4', label: w.thru ? 'Solid door' : 'See-through door', run: () => cmd('wall.update', { id: w.id, thru: !w.thru }) }] : []),
          { icon: 'wall', label: 'Make it a wall', run: () => cmd('wall.update', { id: w.id, door: 0 }) },
          { icon: 'plus', label: 'Put on the hotbar', run: () => Hotbar.add({ kind: 'door', ref: { map: map().id, id: w.id }, label: w.door === 2 ? 'Secret door' : 'Door', icon: 'door' }) }, // Prototype 25
          { icon: 'trash', label: 'Remove', danger: true, run: () => undoable('wall.remove', { ids: [w.id] }) },
        ]
        : [
          // Beta 3.1: a window opens and closes like a door
          ...(w.kind === 'window' ? [{ icon: w.shut ? 'window' : 'window-off', label: w.shut ? 'Open the window' : 'Close the window', run: () => toggleDoor(w.id) },
            { icon: 'plus', label: 'Put on the hotbar', run: () => Hotbar.add({ kind: 'door', ref: { map: map().id, id: w.id }, label: 'Window', icon: 'window' }) }] : []),
          // Prototype 14: what kind of wall it is
          ...['wall', 'window', 'invisible'].filter((k) => k !== (w.kind || 'wall')).map((k) => ({ icon: KIND_ICON[k], label: k === 'wall' ? 'Make it a wall' : k === 'window' ? 'Make it a window' : 'Make it invisible', run: () => cmd('wall.update', { id: w.id, kind: k === 'wall' ? null : k }) })),
          { icon: 'door', label: 'Door here', run: () => { const cx = (w.x1 + w.x2) / 2; const cy = (w.y1 + w.y2) / 2; const sp = doorSpan(w, { x: cx, y: cy }); cmd('wall.split', { id: w.id, t0: sp.t0, t1: sp.t1, door: 1 }); } },
          { icon: 'door', label: 'Whole wall a door', run: () => cmd('wall.update', { id: w.id, door: 1 }) },
          { icon: 'trash', label: 'Remove', danger: true, run: () => undoable('wall.remove', { ids: [w.id] }) },
        ];
      ctx.Radial.open(x, y, items, w.door ? `${w.door === 2 ? 'Secret door' : w.thru ? 'See-through door' : 'Door'}${w.locked ? ' (locked)' : ''}` : w.kind === 'window' ? (w.shut ? 'Window (closed)' : 'Window') : w.kind === 'invisible' ? 'Invisible wall' : 'Wall');
      return true;
    }

    // ---------- walls from a file ----------
    // (YC9) the map has walls already: Replace them, Add to them, or Cancel
    function askHow(n) {
      return new Promise((resolve) => {
        let said = false;
        const done = (v) => { if (said) return; said = true; dlg.close(); resolve(v); };
        const b = (label, v, cls = '') => h('button', { class: `btn ${cls}`, onclick: () => done(v) }, label);
        const dlg = UI.dialog('Load walls', h('div', { class: 'stack' }, h('p', {}, `The map has ${n} wall${n === 1 ? '' : 's'} and doors.`),
          h('div', { class: 'modal-actions' }, b('Cancel', null), b('Add to them', 'add', 'primary'), b('Replace them', 'replace', 'danger'))),
        { onClose: () => { if (!said) { said = true; resolve(null); } } });
      });
    }
    async function loadFile(path, scene, how) {
      if (!path) { path = await ts.pickFile('walls'); if (!path) return null; }
      const n = ((map() && map().walls) || []).length;
      if (!how && n) { how = await askHow(n); if (!how) return null; }
      const r = await cmd('walls.load', { path, scene, add: how === 'add' });
      if (r && r.choose) {
        // a Foundry file with several scenes: which one?
        const el = document.querySelector('#pop .wl-load');
        const rc = el ? el.getBoundingClientRect() : { left: innerWidth / 2, bottom: innerHeight / 2 };
        openMenu(rc.left, rc.bottom + 4, [{ header: 'Which scene?' }, ...r.choose.map((x) => ({ label: `${x.name} (${x.walls} walls)`, icon: 'map-2', action: () => loadFile(path, x.at, how) }))]);
        return r;
      }
      if (r && r.ok) toast(r.label || 'Walls loaded', { undo: () => cmd('history.undo', { mapId: r && r.mapId, step: r && r.step }), ms: 6000 });
      else if (r && r.error) toast(r.error, { kind: 'error' });
      return r;
    }

    // ---------- popover ----------
    // (Beta 3.61) the five tools stand at the panel's side; what a wall is, is three tiles. (22 Dec 2026, Glinn's picture)
    // then the two switches, the row Sight (its card beside the panel, as in Fog of war) and Load; the foot counts the
    // walls and has Remove all
    let sides = null;
    function buildPop(o = {}) {
      const { tiles, toggle, slider, btn, row, bind, sideTabs, popFold, popFoot } = c();
      sides = { els: [sideTabs(MODES, () => W.mode, setMode, { cls: 'side-tools wl-modes', again: o.again, label: 'Tool' })] };
      const out = [];
      // (22 Dec 2026: one button, always there; it stood at the top of a map without walls (YC22) and small in the foot)
      const load = btn('Load walls from a file', 'file-import', () => loadFile(), { kind: 'wide wl-load', tip: 'Dungeon Alchemist, Dungeondraft, Dungeon Fog, Arkenforge (Universal VTT: .dd2vtt, .uvtt) or Foundry VTT (.json, .db)' });
      // Prototype 14: what the walls and rooms are: walls, windows (see through, no walking through), invisible (only feet stop)
      const kinds = (list, get, set) => { const t = tiles(list, get, set); t.classList.add('pop-tiles', `n${list.length}`, 'wl-kinds'); return h('div', { class: 'ctl' }, h('span', { class: 'ctl-label pop-sec' }, 'Kind'), t); };
      const KINDS = [
        { id: 'wall', label: 'Wall', icon: KIND_ICON.wall, tip: 'Stops sight, light and feet' },
        { id: 'window', label: 'Window', icon: KIND_ICON.window, tip: 'Nobody walks through. Open, sight and light pass; closed, they stop. Its window icon opens and closes it' },
        { id: 'invisible', label: 'Invisible', icon: KIND_ICON.invisible, tip: 'Only feet stop: cliffs, deep water, rubble, a barrier. Never on the table' }];
      // (YC34) Erase: the Kind stays where it was, greyed, so the switches below do not jump up
      if (W.mode === 'erase') { const ke = kinds(KINDS, () => W.kind || 'wall', () => {}); ke.querySelectorAll('.tile').forEach((b) => { b.disabled = true; }); out.push(ke); }
      if (W.mode === 'wall' || W.mode === 'room') out.push(kinds(KINDS, () => W.kind || 'wall', (v) => { W.kind = v; save(); }));
      // (YC10) Edit: the picked wall's Kind tiles change it, the bin removes it (a door keeps its right-click menu)
      if (W.mode === 'edit') {
        const picked = () => wallOf(W.sel);
        const kt = kinds(KINDS, () => { const w = picked(); return w && !w.door ? w.kind || 'wall' : ''; },
          (v) => { const w = picked(); if (w && !w.door && (w.kind || 'wall') !== v) cmd('wall.update', { id: w.id, kind: v === 'wall' ? null : v }); });
        kt.querySelector('.tiles').classList.replace('wl-kinds', 'wl-sel-kinds'); // (the drawing Kind stays the one .wl-kinds)
        const bin = btn('Remove', 'trash', () => removeSelected(), { kind: 'small danger wl-sel-bin', tip: 'Remove the picked wall (Delete)' });
        const box = h('div', { class: 'stack wl-picked' }, kt, row(bin));
        // (YC34) nothing picked: the Kind and the bin stay, greyed (they hid, and the switches jumped up)
        bind(() => { const w = picked(); const off = !w || !!w.door; kt.querySelectorAll('.tile').forEach((b) => { b.disabled = off; }); bin.disabled = !w; });
        out.push(box);
      }
      if (W.mode === 'door') out.push(kinds([{ id: '1', label: 'Door', icon: 'door' }, { id: '3', label: 'See-through', icon: 'grid-4x4', tip: 'A grid gate, a fence door: shut, it stops feet, sight and light pass' }, { id: '2', label: 'Secret door', icon: 'eye-off', tip: 'Marked for you in another colour (players never see walls or doors anyway)' }],
        () => String(W.door), (v) => { W.door = Number(v); save(); ctx.refreshPop(); }));
      const snapT = toggle({ label: 'Snap to the grid', get: () => W.snap, set: (v) => { W.snap = v; save(); } });
      snapT.querySelector('input').disabled = W.mode === 'erase'; // (YC34: greyed where it does nothing)
      out.push(snapT);
      // line of sight
      out.push(toggle({ label: 'Walls stop sight and light', get: () => map().vision.on, set: (v) => cmd('vision.update', { on: v }) }));
      const dark = Vision.dimWord;
      const sight = popFold('wallsSight', 'Sight',
        toggle({ label: 'Walls stop sight and light', get: () => map().vision.on, set: (v) => cmd('vision.update', { on: v }) }),
        slider({ label: 'Explored, out of sight', min: 0, max: 1, step: 0.05, get: () => map().vision.dim, set: (v, k) => ctx.send(k, 'vision.update', { dim: v }), fmt: dark }),
        toggle({ label: 'Tokens out of sight', get: () => !!map().vision.toks, set: (v) => cmd('vision.update', { toks: v }), tip: 'On: the TV also shows the tokens the party does not see right now. Player tokens always show' }),
        toggle({ label: 'Remember lit areas', get: () => map().light.memory, set: (v) => cmd('light.update', { memory: v }) }),
        row(btn('Party marker', 'users-group', () => { ctx.setTool('party'); ctx.openPop('party'); }, { kind: 'small', tip: 'The party sees and explores from its marker: put it on the map, set its light and darkvision (U)' })));
      const val = h('span', { class: 'fold-val' }); sight.insertBefore(val, sight.lastElementChild);
      bind(() => { const t = map().vision.on ? dark(map().vision.dim) : 'Off'; if (val.textContent !== t) val.textContent = t; });
      out.push(sight, load);
      const status = h('span', { class: 'grow hint wl-status' });
      const clear = btn('Remove all', 'trash', () => undoable('wall.clear', {}), { kind: 'small danger wl-clear', tip: 'Remove all walls and doors (Ctrl+Z brings them back)' });
      bind(() => {
        const mm = map();
        const doors = mm.walls.filter((w) => w.door).length; const walls = mm.walls.length - doors;
        status.textContent = !mm.walls.length ? 'No walls yet' : `${walls} wall${walls === 1 ? '' : 's'}, ${doors} door${doors === 1 ? '' : 's'}`;
        clear.disabled = !mm.walls.length;
      });
      out.push(popFoot(status, clear));
      return h('div', { class: 'stack walls-pop' }, ...out);
    }
    return {
      pointerDown, pointerMove, pointerUp, hover, leave, toolChanged, owns: (k) => OWN.has(k), cancelDrag: (d) => { if (OWN.has(d.kind)) view().setWallPreview(null); }, back, buildPop, around: () => sides, cycle, key, radial,
      endChain, chainActive, toggleDoor, nudge, askDoor, closeAsk, loadFile, select, removeSelected, MODES,
    };
  }

  function roomSegs(g, a, b) { // (along the grid, also a tilted one)
    let c = { x: b.x, y: a.y }; let d = { x: a.x, y: b.y };
    if (g.angle && !Geom.isHex(g)) { const p = Geom.toLocal(g, a.x, a.y); const q = Geom.toLocal(g, b.x, b.y); c = Geom.fromLocal(g, q.u, p.v); d = Geom.fromLocal(g, p.u, q.v); }
    return [[a.x, a.y, c.x, c.y], [c.x, c.y, b.x, b.y], [b.x, b.y, d.x, d.y], [d.x, d.y, a.x, a.y]];
  }
  function rectOf(a, b) { return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }; }
  // does a wall touch a rectangle?
  function segInRect(w, r) {
    const inside = (x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    if (inside(w.x1, w.y1) || inside(w.x2, w.y2)) return true;
    const edges = [[r.x, r.y, r.x + r.w, r.y], [r.x + r.w, r.y, r.x + r.w, r.y + r.h], [r.x + r.w, r.y + r.h, r.x, r.y + r.h], [r.x, r.y + r.h, r.x, r.y]];
    const cross = (a, b, c, d) => {
      const o = (p, q, s) => Math.sign((q[0] - p[0]) * (s[1] - p[1]) - (q[1] - p[1]) * (s[0] - p[0]));
      return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
    };
    return edges.some((e) => cross([w.x1, w.y1], [w.x2, w.y2], [e[0], e[1]], [e[2], e[3]]));
  }

  return { create, MODES, PLAY_TOOLS };
})();
