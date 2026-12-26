// The GM's Netrun panel (6 Dec 2026, Cyberpunk RED): one jack-in point.
// 7 Dec 2026 (Glinn's sketch, mock-up A "Elevator" in notes/mockups/netrun-menu): a rail at the left with Meatspace and
// Netspace (what the runner does this turn, so what the table shows) and the lift (▲ ▼, PgUp PgDn); the runners (up
// to four, each on a floor of their own); the floors; a click on a floor folds its room out beside the panel: what it
// holds, its DV, what a Control Node runs (picked on the map), a file's handout, a Black ICE's numbers and REZ, and
// whether it is cracked, read, taken over or derezzed. Folded, the panel is Meatspace and Netspace alone.
// The table still sees only the look: the DV, the numbers and the handout stay on the GM screen (he lifted "no DV, no
// REZ" of 6 Dec for the GM's side).
'use strict';

const NetrunPanel = (() => {
  const { h, iconEl, Thumbs } = UI;
  const DVK = ['password', 'file', 'control'];
  const DONE = { password: ['Cracked', 'lock-open'], file: ['Read', 'eye-check'], control: ['Taken over', 'plug-connected'] };
  function create(ctx) {
    const { ui, cmd, state: S, toast, openMenu } = ctx;
    const map = () => S() && S().map;
    const jack = () => { const m = map(); return m && ui.netJack ? (m.marks || []).find((x) => x.id === ui.netJack && x.kind === 'jack') || null : null; };
    const upd = (patch) => { const j = jack(); return j ? cmd('mark.update', { id: j.id, ...patch }) : null; };
    const setFloors = (fn) => { const j = jack(); if (!j) return; const fl = j.floors.map((f) => ({ ...f })); fn(fl); upd({ floors: fl }); };
    // (audit YJ9) a floor removed or a Black ICE changed: a toast with Undo
    const setFloorsU = (fn, label) => { const j = jack(); if (!j) return; const fl = j.floors.map((f) => ({ ...f })); fn(fl); ctx.undoable('mark.update', { id: j.id, floors: fl }, label); };
    const def = { id: 'netrun', title: 'Netrun', icon: 'plug-connected', build };

    function open(id) { ui.netJack = id; ui.netPick = null; ui.netSel = null; ui.netWho = null; ctx.showPanel(def); ctx.refresh(); }
    // "Netrun here…": a new jack-in point where the map was right-clicked, its panel open
    async function addAt(pt) {
      const r = await cmd('mark.add', { kind: 'jack', x: pt.x, y: pt.y });
      if (r && r.selected) open(r.selected);
    }
    // the wheel of a jack-in point
    function radial(id, x, y) {
      const j = (map().marks || []).find((m) => m.id === id);
      if (!j) return false;
      const items = [{ icon: 'plug-connected', label: 'Netrun …', run: () => open(id) }];
      if (j.runner) {
        items.push({ icon: 'chevron-up', label: 'Floor up', disabled: j.floor <= 1, run: () => cmd('mark.update', { id, floor: j.floor - 1 }) }); // (YJ9: up first, as on the panel)
        items.push({ icon: 'chevron-down', label: 'Floor down', disabled: j.floor >= j.floors.length, run: () => cmd('mark.update', { id, floor: j.floor + 1 }) });
        const rt = (map().layers || []).find((l) => l.id === j.runner);
        items.push({ icon: 'plug-connected-x', label: rt && rt.name ? `Jack out ${rt.name}` : 'Jack out', run: () => cmd('mark.update', { id, out: j.runner }) }); // (6 Dec 2026, Glinn: one character only, the one whose turn it is in the NET; it took everyone out)
      } else items.push({ icon: 'user', label: 'Jack in', run: () => { open(id); ui.netPick = { kind: 'runner' }; ctx.topbar(); } });
      const ran = j.floors.some((f) => f.seen || f.dead || f.done || f.rez != null); // (audit YJ21: jacking out keeps the run; this starts it anew)
      items.push({ icon: 'refresh', label: 'Reset the run', disabled: !ran, run: () => ctx.undoable('mark.update', { id, reset: true }, 'Run reset') });
      items.push({ icon: 'pencil', label: 'Rename …', run: () => rename(id) }); // (audit YJ23)
      items.push({ icon: 'trash', label: 'Remove', danger: true, run: () => { ctx.undoable('mark.remove', { id }); if (ui.netJack === id) ctx.hidePanel('netrun'); } });
      ctx.Radial.open(x, y, items, j.title || 'Jack-in point');
      return true;
    }
    // (audit YJ23) a name of its own, so two jack-in points on one map can be told apart (the map's caption and the panel follow)
    async function rename(id) {
      const j = (map().marks || []).find((m) => m.id === id); if (!j) return;
      const v = await UI.askText('Name this jack-in point', j.title || 'Jack-in point', { ok: 'Save' });
      if (v) cmd('mark.update', { id, title: v });
    }
    // a click on the map while the panel waits for one: the runner's token, or what a Control Node controls
    function pickAt(clientX, clientY, pt) {
      const P = ui.netPick; const j = jack();
      if (!P) return false;
      if (!j) { ui.netPick = null; ctx.topbar(); return false; }
      if (P.kind === 'runner') {
        const l = ctx.tokenUnder(clientX, clientY);
        if (!l) { toast('Click the runner\'s token', { ms: 1400 }); return true; }
        ui.netPick = null; ctx.topbar();
        ui.netWho = l.id;
        upd({ runner: l.id });
        return true;
      }
      if (P.kind === 'link') {
        const doorEl = document.elementsFromPoint(clientX, clientY).find((x) => x.classList && x.classList.contains('sv-door'));
        // (7 Dec 2026: a Security marker too. The table sees a camera, turret or sensor in the NET only once a Control Node the runner knows of runs it)
        const gs = (map().grid && map().grid.size) || 1;
        const sec = (map().marks || []).filter((x) => x.kind === 'sec').map((x) => [Math.hypot(x.x - pt.x, x.y - pt.y), x]).filter(([d]) => d < gs * 0.6).sort((a, b) => a[0] - b[0])[0];
        const w = sec ? null : doorEl ? (map().walls || []).find((x) => x.id === doorEl.dataset.id) : ctx.wallNear(pt);
        const l = sec || w ? null : ctx.tokenUnder(clientX, clientY);
        const f = sec || w || l ? null : ctx.lightNear(pt);
        const key = sec ? `m:${sec[1].id}` : w ? `w:${w.id}` : l ? `t:${l.id}` : f ? `f:${f.id}` : null;
        if (!key) { toast('Click a door, a light, a camera or a token', { ms: 1600 }); return true; }
        setFloors((fl) => { const x = fl[P.i]; if (!x) return; const L = x.links || []; x.links = L.includes(key) ? L.filter((y) => y !== key) : [...L, key].slice(0, 8); });
        return true;
      }
      return false;
    }
    function cancel() { if (!ui.netPick) return false; ui.netPick = null; ctx.topbar(); ctx.refresh(); return true; }
    // PgUp, PgDn: the runner a floor up or down (the jack-in point of this panel, or the only one with a runner)
    function key(d) {
      const m = map(); if (!m) return false;
      const runs = (m.marks || []).filter((x) => x.kind === 'jack' && x.runner);
      const j = runs.find((x) => x.id === ui.netJack) || (runs.length === 1 ? runs[0] : null);
      if (!j) return false;
      const w = j.id === ui.netJack ? who(j) : null; const cur = w ? w.floor : j.floor; // (the runner this panel works on)
      const f = Math.max(1, Math.min(j.floors.length, cur + d));
      if (f !== cur) cmd('mark.update', { id: j.id, floor: f, ...(w ? { who: w.id } : {}) });
      return true;
    }
    // ---- 7 Dec 2026 (Glinn's sketch, mock-up A "Elevator"): several runners, Meatspace and Netspace, the lift, the room ----
    const fight = () => !!(S().init && S().init.running);
    const tokOf = (id) => (map().layers || []).find((l) => l.id === id) || null;
    // the runners of a jack-in point (each: id, floor, meat). The one the GM follows has its floor on the point itself
    const runs = (j) => (Array.isArray(j.runners) && j.runners.length ? j.runners : j.runner ? [{ id: j.runner }] : [])
      .filter((r) => tokOf(r.id))
      .map((r) => (r.id === j.runner ? { id: r.id, floor: j.floor, meat: !!j.meat } : { id: r.id, floor: r.floor || 1, meat: !!r.meat }));
    // the runner the table follows (in a fight: whose turn it is), and the one this panel works on
    const turnOf = (j) => { const N = S().netrun; const x = N && N.jacks ? N.jacks.find((q) => q.id === j.id) : null; return x ? x.runner : j.runner; };
    const who = (j) => { const R = runs(j); return R.find((r) => r.id === ui.netWho) || R.find((r) => r.id === turnOf(j)) || R[0] || null; };
    const face = (id, cls) => { const t = tokOf(id); return t && t.path ? Thumbs.img(t.path, t.kind === 'video' ? 'video' : 'image', null, cls) : h('span', { class: `${cls} none` }, iconEl('user')); };
    const label = (f) => (f.k === 'ice' ? NETRUN.iceOf(f.ice).label : NETRUN.floorOf(f.k).label);
    const stopPick = () => { if (ui.netPick && ui.netPick.kind === 'link') { ui.netPick = null; ctx.topbar(); } };
    const menuAt = (e, items) => { const r = e.currentTarget.getBoundingClientRect(); openMenu(r.left, r.bottom + 2, items); };
    const lib = { list: [], at: 0 }; // the library's handouts, for a file's handout
    async function loadLib() { if (Date.now() - lib.at < 5000) return; lib.at = Date.now(); try { lib.list = await window.ts.library('list'); } catch { lib.list = []; } ctx.refresh(); }
    const setKind = (i, k) => setFloors((fl) => {
      const old = fl[i]; if (old.k === k) return;
      const o = { k, br: old.br, seen: old.seen };
      if (k === 'ice') o.ice = 'hellhound';
      if (k === 'control') o.links = [];
      if (DVK.includes(k) && old.dv) o.dv = old.dv;
      fl[i] = o;
    });

    function build() {
      const body = h('div', { class: 'net-pop' });
      let sig = ''; let sided = false; let lastTurn = null;
      ctx.bind(() => {
        const j = jack();
        if (j) { const t = turnOf(j); if (t !== lastTurn) { lastTurn = t; ui.netWho = null; } } // (another runner's turn: the panel goes with it)
        if (j && ui.netSel != null && !j.floors[ui.netSel]) ui.netSel = null;
        const fp = body.closest('.fp');
        const tt = fp && fp.querySelector('.fp-title'); // (audit YJ23: the panel says which point it is once there are two, or it has a name)
        if (tt) {
          const named = j && (j.title !== 'Jack-in point' || (map().marks || []).filter((m) => m.kind === 'jack').length > 1);
          const want = named ? `Netrun · ${j.title}` : 'Netrun'; if (tt.textContent !== want) tt.textContent = want;
          if (!tt.dataset.ren) { tt.dataset.ren = '1'; tt.addEventListener('dblclick', () => { if (ui.netJack) rename(ui.netJack); }); }
        }
        const s = JSON.stringify([j, ui.netPick, fight(), ui.netSel, ui.netWho, j ? turnOf(j) : 0, lib.list.length, (S().handouts || []).map((x) => x.path)]);
        if (s === sig && (sided || !fp)) return;
        sig = s;
        const keep = focusKey(fp || body);
        body.replaceChildren(...(j ? content(j) : [h('p', { class: 'hint' }, 'Tactical → NET, or right-click → Place → Netrun here…')]));
        sided = side(fp, body, j);
        refocus(fp || body, keep);
      });
      return body;
    }
    // (audit YJ9) each press builds the panel anew: the control that had the keyboard gets it back (its name, its kind)
    const keyOf = (el) => [el.tagName, el.getAttribute('aria-label') || '', el.dataset.k || el.dataset.i || el.dataset.id || '', el.getAttribute('aria-label') ? '' : el.textContent.trim()].join('|');
    function focusKey(root) { const a = document.activeElement; return a && a !== document.body && root.contains(a) ? keyOf(a) : null; }
    function refocus(root, k) {
      if (!k || root.contains(document.activeElement)) return;
      const el = [...root.querySelectorAll('button, input, [tabindex]')].find((x) => keyOf(x) === k);
      if (el && !el.disabled) el.focus({ preventScroll: true });
    }
    // Meatspace | Netspace: what the runner does this turn, and so what the table shows. Without a turn order Netspace
    // shows the NET at once
    function spaceBtns(j, w, small) {
      const net = !!(w && !w.meat && (fight() || j.view));
      return [
        h('button', { class: `tile net-space${w && !net ? ' on' : ''}`, disabled: !w, 'aria-pressed': String(!!w && !net), onclick: () => upd({ who: w.id, meat: true }) }, iconEl('walk'), 'Meatspace'),
        h('button', { class: `tile net-space net${net ? ' on' : ''}`, disabled: !w, 'aria-pressed': String(net), onclick: () => upd({ who: w.id, meat: false, ...(fight() ? {} : { view: true }) }) }, iconEl('plug-connected'), 'Netspace', small && w ? h('i', { class: 'net-badge' }, String(w.floor)) : null),
      ];
    }
    function content(j) {
      const R = runs(j); const w = who(j); const n = j.floors.length;
      const deepest = Math.max(0, ...R.map((r) => r.floor));
      // the rail: Meatspace and Netspace, the lift, and Jack out (6 Dec 2026, Glinn: a bigger button; it takes out the
      // picked runner only, the others stay in)
      const rail = h('div', { class: 'net-rail' }, ...spaceBtns(j, w, false),
        h('div', { class: 'net-lift' },
          h('button', { class: 'icon-btn big', 'aria-label': 'Floor up', 'data-tip': 'Floor up', 'data-key': 'PgUp', disabled: !w || w.floor <= 1, onclick: () => upd({ who: w.id, floor: w.floor - 1 }) }, iconEl('chevron-up')),
          h('b', { class: `net-fl${w && w.floor >= 5 ? ' deep' : ''}` }, w ? String(w.floor) : '–'),
          h('span', { class: 'net-of' }, `/ ${n}`),
          h('button', { class: 'icon-btn big', 'aria-label': 'Floor down', 'data-tip': 'Floor down', 'data-key': 'PgDn', disabled: !w || w.floor >= n, onclick: () => upd({ who: w.id, floor: w.floor + 1 }) }, iconEl('chevron-down'))),
        h('button', { class: 'tile net-jackout', disabled: !w, onclick: () => { const id = w.id; ui.netWho = null; upd({ out: id }); } }, iconEl('plug-connected-x'), 'Jack out'));
      // the runners
      const picking = ui.netPick && ui.netPick.kind === 'runner';
      const row = h('div', { class: 'net-runners' },
        ...R.map((r) => { const t = tokOf(r.id); return h('button', { class: `net-runner${w && r.id === w.id ? ' on' : ''}${r.meat ? ' meat' : ''}`, dataset: { id: r.id }, onclick: () => { ui.netWho = r.id; if (!fight() && r.id !== j.runner) upd({ runner: r.id }); ctx.refresh(); } },
          face(r.id, 'net-face'), h('span', {}, (t && t.name) || 'Runner'), h('i', { class: 'net-badge' }, r.meat ? iconEl('walk') : String(r.floor))); }),
        h('button', { class: `net-runner add${picking ? ' on' : ''}`, 'aria-label': 'Jack in', 'data-tip': R.length >= 4 ? 'Four runners at most' : picking ? null : 'Jack in', disabled: R.length >= 4 && !picking, onclick: () => { ui.netPick = picking ? null : { kind: 'runner' }; ctx.topbar(); ctx.refresh(); } }, // (YJ9: greyed at four, not gone)
          h('span', { class: 'net-face none' }, iconEl(picking ? 'x' : 'plus')), h('span', {}, picking ? 'Cancel' : R.length ? 'Add' : 'Jack in')));
      // the floors: a click opens a floor's room beside it
      const list = h('div', { class: 'net-floors' });
      j.floors.forEach((f, i) => {
        const fn = i + 1; const known = fn <= deepest; const here = !!w && fn === w.floor;
        const st = f.k === 'ice' ? (f.dead ? h('span', { class: 'net-st dead', 'data-tip': 'Derezzed' }, iconEl('heart-broken')) : null)
          : f.done && DONE[f.k] ? h('span', { class: 'net-st', 'data-tip': DONE[f.k][0] }, iconEl(DONE[f.k][1])) : null;
        const pick = h('button', { class: `net-k k-${f.k}`, 'aria-expanded': String(ui.netSel === i), onclick: () => { stopPick(); ui.netSel = ui.netSel === i ? null : i; ctx.refresh(); } },
          iconEl(f.k === 'ice' ? 'skull' : NETRUN.floorOf(f.k).icon), h('span', {}, label(f)), ...R.filter((r) => r.floor === fn).map((r) => face(r.id, `net-on${r.meat ? ' meat' : ''}`)), st);
        const eye = h('button', { class: `icon-btn net-eye ${f.seen || known ? 'on' : ''}`, 'aria-label': 'Players see it', 'data-tip': known ? 'Reached' : f.seen ? 'Players see it' : 'Hidden', disabled: known, onclick: () => setFloors((fl) => { fl[i].seen = !fl[i].seen; }) }, iconEl(f.seen || known ? 'eye' : 'eye-off'));
        list.append(h('div', { class: `net-row${here ? ' here' : ''}${ui.netSel === i ? ' sel' : ''}${f.br ? ' br' : ''}${fn >= 5 ? ' deep' : ''}${f.seen || known ? '' : ' unseen'}`, dataset: { i: String(i) } },
          h('span', { class: 'net-n' }, f.br ? iconEl('git-fork') : null, String(fn)), pick, eye));
      });
      // how many floors, how hard, rolled anew
      const diff = NETRUN.diffOf(j.diff);
      const foot = h('div', { class: 'net-foot' },
        h('button', { class: 'icon-btn', 'aria-label': 'One floor less', 'data-tip': 'One floor less', disabled: n <= 1, onclick: () => setFloorsU((fl) => fl.pop(), `Floor ${n} removed`) }, iconEl('minus')),
        h('span', { class: 'net-count' }, `${n} floor${n === 1 ? '' : 's'}`),
        h('button', { class: 'icon-btn', 'aria-label': 'One floor more', 'data-tip': 'One floor more', disabled: n >= 12, onclick: () => setFloors((fl) => fl.push({ k: 'empty' })) }, iconEl('plus')),
        h('span', { class: 'grow' }),
        h('button', { class: 'net-diff', 'aria-label': 'Difficulty', 'data-tip': 'Difficulty', onclick: (e) => menuAt(e, NETRUN.DIFF.map((d) => ({ label: `${d.label} · DV ${d.dv}`, checked: d.id === diff.id, action: () => upd({ diff: d.id }) }))) }, h('span', {}, diff.label), iconEl('chevron-down')),
        h('button', { class: 'btn', 'data-tip': 'New floors', onclick: () => roll(j, n) }, iconEl('dice'), 'Roll'));
      return [h('div', { class: 'net-a' }, rail, h('div', { class: 'net-col' }, row, list, foot))];
    }
    // (audit YJ20) Roll asks first when a floor was set by hand (a handout, links, its own DV), and can be undone
    async function roll(j, n) {
      stopPick();
      const dv = NETRUN.diffOf(j.diff).dv;
      const hand = j.floors.some((f) => f.hand || (f.links && f.links.length) || (f.dv && f.dv !== dv));
      if (hand && !(await UI.confirm('Roll new floors?', 'The floors set by hand go too.', { ok: 'Roll', icon: 'dice' }))) return;
      ui.netSel = null;
      ctx.undoable('mark.update', { id: j.id, roll: n }, 'New floors');
    }
    // the room: what one floor holds and how it stands. For the GM only: nothing of it goes to the table or the phones
    function roomCard(j, i) {
      const f = j.floors[i]; const fn = i + 1; const known = fn <= Math.max(0, ...runs(j).map((r) => r.floor));
      const patch = (fn2) => setFloors((fl) => { fn2(fl[i]); });
      const tog = (name, on, set, tip = null) => h('label', { class: 'ctl-toggle', 'data-tip': tip }, h('span', { class: 'ctl-label' }, name), h('input', { type: 'checkbox', checked: !!on, 'aria-label': name, onchange: (e) => set(e.target.checked) }), h('span', { class: 'switch' }));
      const kids = [];
      kids.push(h('div', { class: 'os-fly-head net-rh' }, h('span', { class: `net-rn${fn >= 5 ? ' deep' : ''}` }, String(fn)), h('b', {}, f.k === 'ice' ? 'Black ICE' : NETRUN.floorOf(f.k).label),
        h('button', { class: `icon-btn net-eye ${f.seen || known ? 'on' : ''}`, 'aria-label': 'Players see it', 'data-tip': known ? 'Reached' : f.seen ? 'Players see it' : 'Hidden', disabled: known, onclick: () => patch((x) => { x.seen = !x.seen; }) }, iconEl(f.seen || known ? 'eye' : 'eye-off')),
        h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', onclick: () => { stopPick(); ui.netSel = null; ctx.refresh(); } }, iconEl('x'))));
      kids.push(h('div', { class: 'tiles net-types' }, ...['password', 'file', 'control', 'ice', 'empty'].map((id) => { const x = NETRUN.floorOf(id); return h('button', { class: `tile${f.k === id ? ' on' : ''}${id === 'ice' ? ' ice' : ''}`, dataset: { k: id }, onclick: () => { stopPick(); setKind(i, id); } }, iconEl(x.icon), x.label); }))); // (YJ9: "Control Node" as in the list)
      if (DVK.includes(f.k)) {
        const cur = f.dv || NETRUN.diffOf(j.diff).dv;
        kids.push(h('div', { class: 'net-f' }, h('span', { class: 'ctl-label' }, 'DV'), h('div', { class: 'seg net-dv' }, ...[6, 8, 10, 12].map((v) => h('button', { class: `seg-btn${v === cur ? ' on' : ''}`, onclick: () => patch((x) => { x.dv = v; }) }, String(v))))));
      }
      if (f.k === 'file') { // a file may carry a handout: Read shows it on the table
        loadLib();
        const hs = lib.list.filter((x) => x.cat === 'handouts'); const it = hs.find((x) => x.path === f.hand);
        kids.push(h('div', { class: 'net-f' }, h('span', { class: 'ctl-label' }, 'Handout'),
          h('button', { class: 'net-hand', 'aria-label': 'Handout', onclick: (e) => menuAt(e, [{ icon: 'x', label: 'None', checked: !f.hand, action: () => patch((x) => { delete x.hand; delete x.handName; }) }, ...(hs.length ? ['-'] : []),
            ...hs.map((x) => ({ icon: 'script', label: x.name, checked: f.hand === x.path, action: () => patch((y) => { y.hand = x.path; y.handName = x.name; }) }))]) },
          f.hand ? Thumbs.img(f.hand, (it && it.kind) || 'image', null, 'net-th') : h('i', { class: 'net-th' }, iconEl('photo')), h('span', {}, f.hand ? (f.handName || 'Handout') : 'None'), iconEl('chevron-down'))));
      }
      if (f.k === 'control') {
        const L = f.links || []; const picking = !!ui.netPick && ui.netPick.kind === 'link' && ui.netPick.i === i; const picked = L.length > 0 || picking;
        kids.push(h('div', { class: 'net-f' }, h('span', { class: 'ctl-label' }, 'Runs'), h('div', { class: 'seg net-runs' },
          h('button', { class: `seg-btn${picked ? '' : ' on'}`, onclick: () => { stopPick(); patch((x) => { x.links = []; }); ctx.refresh(); } }, 'Everything'),
          h('button', { class: `seg-btn${picked ? ' on' : ''}`, onclick: () => { ui.netPick = { kind: 'link', i }; ctx.topbar(); ctx.refresh(); } }, 'Picked'))));
        if (picked) {
          const chip = (ic, pre, tip) => { const c = L.filter((x) => x.startsWith(pre)).length; return c ? h('span', { class: 'chip', 'data-tip': tip }, iconEl(ic), String(c)) : null; };
          kids.push(h('div', { class: 'net-things' }, chip('door', 'w:', 'Doors'), chip('bulb', 'f:', 'Lights'), chip('camera', 'm:', 'Cameras, turrets, sensors'), chip('user', 't:', 'Tokens'),
            h('button', { class: `chip${picking ? ' on' : ''}`, onclick: () => { ui.netPick = picking ? null : { kind: 'link', i }; ctx.topbar(); ctx.refresh(); } }, iconEl(picking ? 'check' : 'pointer'), picking ? 'Done' : 'Pick')));
        }
      }
      if (DONE[f.k]) kids.push(tog(DONE[f.k][0], f.done, (on) => {
        patch((x) => { if (on) x.done = true; else delete x.done; });
        if (on && f.k === 'file' && f.hand && !(S().handouts || []).some((x) => x.path === f.hand)) cmd('handout.show', { path: f.hand, add: true });
        if (!on && f.k === 'file' && f.hand && (S().handouts || []).some((x) => x.path === f.hand)) cmd('handout.hide', { path: f.hand }); // (YJ9: Read off takes it away again)
      }, f.k === 'file' && f.hand ? 'Shows the handout' : null));
      if (f.k === 'ice') {
        const K = NETRUN.iceOf(f.ice); const max = K.stat[4]; const rez = f.dead ? 0 : Number.isFinite(f.rez) ? f.rez : max;
        const setRez = (v) => patch((x) => { v = Math.max(0, Math.min(99, v)); x.rez = v; if (v <= 0) x.dead = true; else { delete x.dead; delete x.deadAt; } });
        kids.push(h('div', { class: 'net-f' }, h('span', { class: 'ctl-label' }, 'Kind'),
          h('button', { class: 'net-hand net-ice', 'aria-label': 'Kind', onclick: (e) => menuAt(e, NETRUN.ICE.map((x) => ({ icon: 'skull', label: x.label, checked: f.ice === x.id, action: () => setFloorsU((fl) => { const y = fl[i]; y.ice = x.id; delete y.rez; }, `Floor ${fn}: ${x.label}`) }))) }, iconEl('skull'), h('span', {}, K.label), iconEl('chevron-down'))));
        kids.push(h('div', { class: 'net-stat' }, ...['PER', 'SPD', 'ATK', 'DEF'].map((nm, q) => h('span', {}, `${nm} `, h('b', {}, String(K.stat[q]))))));
        kids.push(h('div', { class: 'net-f' }, h('span', { class: 'ctl-label' }, 'REZ'), h('span', { class: 'grow' }), h('div', { class: 'stepper net-rez' },
          h('button', { class: 'icon-btn', 'aria-label': 'REZ down', 'data-tip': 'Shift: 5', disabled: rez <= 0, onclick: (e) => setRez(rez - (e.shiftKey ? 5 : 1)) }, iconEl('minus')),
          h('output', {}, String(rez)),
          h('button', { class: 'icon-btn', 'aria-label': 'REZ up', 'data-tip': 'Shift: 5', disabled: rez >= 99, onclick: (e) => setRez(rez + (e.shiftKey ? 5 : 1)) }, iconEl('plus')))));
        kids.push(tog('Derezzed', f.dead, (on) => patch((x) => { if (on) { x.dead = true; x.rez = 0; } else { delete x.dead; delete x.deadAt; delete x.rez; } })));
      }
      kids.push(h('div', { class: 'net-rf' },
        h('button', { class: `chip${f.br ? ' on' : ''}`, disabled: i === 0, onclick: () => patch((x) => { x.br = !x.br; }) }, iconEl('git-fork'), 'Branch'),
        h('span', { class: 'grow' }),
        h('button', { class: 'icon-btn danger', 'aria-label': 'Delete floor', 'data-tip': 'Delete floor', disabled: j.floors.length <= 1, onclick: () => { stopPick(); ui.netSel = null; setFloorsU((fl) => fl.splice(i, 1), `Floor ${fn} removed`); } }, iconEl('trash'))));
      return h('div', { class: 'os-fly net-fly' }, ...kids);
    }
    // what stands beside the panel's body, in its frame: the small form (folded: Meatspace and Netspace alone, the floor
    // on Netspace) and the room, which folds out from behind the panel like the cards of Effects and Draw
    function side(fp, body, j) {
      if (!fp) return false;
      let mini = fp.querySelector(':scope > .net-mini');
      if (!mini) { mini = h('div', { class: 'net-mini' }); fp.append(mini); }
      mini.replaceChildren(...spaceBtns(j || {}, j ? who(j) : null, true));
      let wrap = fp.querySelector(':scope > .net-flywrap:not(.going)');
      const i = j && ui.netSel != null && j.floors[ui.netSel] ? ui.netSel : null;
      if (i == null) {
        if (wrap) { const old = wrap; old.classList.add('going'); const c = old.firstElementChild; if (c) { c.classList.remove('slide'); c.classList.add('out'); } setTimeout(() => old.remove(), 240); }
        return true;
      }
      const fresh = !wrap;
      if (!wrap) { wrap = h('div', { class: 'os-flywrap net-flywrap' }); fp.append(wrap); }
      const card = roomCard(j, i);
      if (fresh) card.classList.add('slide');
      wrap.replaceChildren(card);
      // beside its floor; at the panel's left when there is no room at its right; never below the window
      const host = fp.parentElement ? fp.parentElement.getBoundingClientRect() : { left: 0, right: innerWidth, bottom: innerHeight };
      const P = fp.getBoundingClientRect(); const row = body.querySelector(`.net-row[data-i="${i}"]`);
      wrap.classList.toggle('left', P.right + 312 > host.right && P.left - 312 >= host.left);
      // (6 Dec 2026) joined to the panel's edge: it stays within the panel's height, clear of its round corners, so no
      // corner of the card stands free; a card taller than the panel hangs from its top and rounds its free corner
      const top = row ? row.getBoundingClientRect().top - P.top - 96 : 40;
      const ch = card.offsetHeight || 280; const R = 12; const over = ch + 2 * R > P.height;
      wrap.classList.toggle('over', over);
      wrap.style.top = `${Math.round(over ? R : Math.max(R, Math.min(top, P.height - ch - R, host.bottom - P.top - ch - 8)))}px`;
      return true;
    }
    return { def, open, addAt, radial, pickAt, cancel, key };
  }
  return { create };
})();
