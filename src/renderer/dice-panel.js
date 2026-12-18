// Toolbox → Dice: for the rolls that deserve a show on the TV (players still roll their own dice).
//   Dice        click dice into the hand (right-click takes one out), a bonus, advantage or disadvantage
//               for a single d20, Roll on the TV; the result here as the TV shows it, and the last rolls
//   Wheel       wheels of luck saved with the campaign: entries with a colour and a weight (more weight: more
//               often on the reel); Spin on the TV: one wide slot reel of the entries
//   Death save  one d20 reel: 10 or more is good, below 10 is bad
// main.js rolls (crypto random) and keeps state.dice; dice-fx.js draws it on the TV.
'use strict';

const DicePanel = (() => {
  const { h, iconEl, toast, openMenu, askText } = UI;
  const SIDES = [2, 4, 6, 8, 10, 12, 20, 100];
  // muted, to suit a dark table: oxblood, slate, moss, old gold, plum, rust, verdigris, wine, ash, umber
  const COLORS = ['#7a2e2a', '#3e5468', '#4f6b3a', '#9a7b3c', '#5e3f5c', '#8a4b2a', '#3f6b63', '#6e2f45', '#5a5a55', '#6b4e33'];
  // when the TV shows the result (ms after the roll starts), if the roll doesn't say (main.js sets roll.reveal)
  const REVEAL = { dice: 2900, wheel: 5500, death: 5700 };

  function create(ctx) {
    const { ui, cmd } = ctx;
    const S = () => ctx.state();
    const c = () => ctx.ctl;
    let prefs = { tab: 'dice', pool: { 20: 1 }, bonus: 0, adv: null, wheel: null, rules: null, pools: {} };
    try { prefs = { ...prefs, ...JSON.parse(localStorage.getItem('dicePrefs') || '{}') }; } catch {}
    prefs.adv = null; // (YG3: Advantage never comes back on by itself)
    ui.dice = prefs;
    const D = ui.dice;
    const save = () => { try { localStorage.setItem('dicePrefs', JSON.stringify({ tab: D.tab, pool: D.pool, bonus: D.bonus, adv: D.adv, wheel: D.wheel, rules: D.rules, pools: D.pools })); } catch {} };
    let fresh = false; // (YG35: just rolled: the next die clicked starts a new hand, as a calculator after =)
    const refresh = () => { fresh = false; save(); ctx.refresh(); };

    const wheels = () => (S().campaign && S().campaign.wheels) || [];
    const wheel = () => wheels().find((w) => w.id === D.wheel) || wheels()[0] || null;
    const poolCount = () => SIDES.reduce((a, s) => a + (D.pool[s] || 0), 0);
    const single20 = () => poolCount() === 1 && D.pool[20] === 1;
    const RD = () => FXDATA.rulesOf((S().settings || {}).rules).dice;
    const five = () => /^dnd/.test(FXDATA.rulesOf((S().settings || {}).rules).id); // (5 Dec 2026: Cyberpunk RED: no advantage, a lone d10 explodes, no death-save reel)
    const poolText = () => {
      const parts = SIDES.filter((s) => D.pool[s]).map((s) => `${D.pool[s]}d${s}`);
      return parts.length ? `${parts.join(' + ')}${D.bonus ? ` ${D.bonus > 0 ? '+' : '−'} ${Math.abs(D.bonus)}` : ''}` : 'No dice yet';
    };

    async function go(type, payload) {
      const r = await cmd(type, payload);
      if (r && r.ok && r.closed) toast('The table is closed: only you see the result', { ms: 3000 });
      else if (r && !r.ok && r.error) toast(r.error, { kind: 'error' });
      return r;
    }
    const roll = () => { const adv = single20() ? D.adv : null; if (D.adv) { D.adv = null; refresh(); } fresh = true; return go('dice.roll', { pool: D.pool, bonus: D.bonus, adv }); }; // (YG3: back to Normal after each roll)

    // the last roll of a kind, shown once the TV reveals it
    function lastOf(kind) {
      const log = S().diceLog || [];
      return log.find((x) => x.kind === kind) || null;
    }
    function resultLine(kind) {
      const el = h('div', { class: 'dice-result' });
      c().bind(() => {
        const r = lastOf(kind);
        const ready = r && Date.now() >= r.t0 + (r.reveal ?? REVEAL[kind]);
        const sig = r ? `${r.id}|${ready}` : '';
        if (el.dataset.sig === sig) return;
        el.dataset.sig = sig;
        el.innerHTML = '';
        if (!r) return;
        if (!ready) { el.append(h('span', { class: 'dice-total rolling' }, '…'), h('span', { class: 'dice-detail' }, kind === 'wheel' ? 'Spinning …' : 'Rolling …')); return; }
        if (kind === 'dice') {
          const kept = (r.dice || []).map((d) => h('span', { class: `dice-face ${d.dropped ? 'dropped' : ''}` }, String(d.value)));
          el.append(h('span', { class: `dice-total ${r.crit || ''}` }, String(r.total)),
            h('span', { class: 'dice-detail' }, r.crit ? h('b', { class: `dice-crit ${r.crit}` }, r.critLabel || (r.crit === 'nat20' ? 'Natural 20' : 'Natural 1')) : null, h('span', {}, r.label), h('span', { class: 'dice-faces' }, ...kept)));
        } else if (kind === 'wheel') {
          el.append(h('span', { class: 'dice-total wheel' }, String(r.total)), h('span', { class: 'dice-detail' }, r.label));
        } else {
          el.append(h('span', { class: `dice-total ${r.good ? 'good' : 'bad'}` }, String(r.total)), h('span', { class: 'dice-detail' }, r.total === 20 ? `Natural 20: ${five() ? 'up with 1 HP' : 'success'}` : r.total === 1 ? `Natural 1: ${five() ? 'two failures' : 'failure'}` : r.good ? 'Success' : 'Failure')); // (YG39.7: in 5e what a 20 and a 1 mean)
        }
      });
      return el;
    }
    // the last rolls of a kind before the latest (YG34: on every tab)
    function beforeLog(kind) {
      const log = h('div', { class: 'dice-log' });
      c().bind(() => {
        const list = (S().diceLog || []).filter((x) => x.kind === kind).slice(1, 6);
        const ready = list.map((x) => x.id).join();
        if (log.dataset.sig === ready) return;
        log.dataset.sig = ready;
        log.innerHTML = '';
        if (!list.length) return;
        log.append(h('div', { class: 'ctl-label' }, 'Before'));
        for (const x of list) {
          const small = kind === 'dice' ? (x.dice || []).filter((d) => !d.dropped).map((d) => d.value).join(' · ') : kind === 'death' ? (x.total === 20 || (x.good && x.total !== 1) ? 'Success' : 'Failure') : '';
          log.append(h('div', { class: 'dice-log-row' }, h('b', {}, String(x.total)), h('span', { class: 'ellipsis grow' }, x.label), h('small', {}, small)));
        }
      });
      return log;
    }
    function offTv() {
      const b = c().btn('Take it off the table', 'x', () => cmd('dice.clear', {}), { kind: 'ghost small' });
      c().bind(() => { b.disabled = !S().dice; }); // (YG39.2: it keeps its place, greyed when nothing is on the table)
      return b;
    }

    // ---------- Dice ----------
    function diceTab() {
      const { btn, row, hint, bind, stepper } = c();
      const pad = h('div', { class: 'dice-pad' });
      for (const s of SIDES) {
        const b = h('button', { class: 'dice-btn', dataset: { s }, 'data-tip': s === 2 ? 'Add a d2: a coin flip, 1 or 2' : `Add a d${s}`, 'aria-label': `d${s}`, // (YS18: right-click still takes one out, unsaid)
          onclick: () => { if (fresh) { D.pool = {}; D.bonus = 0; } D.pool = { ...D.pool, [s]: Math.min(12, (D.pool[s] || 0) + 1) }; if (poolCount() > 12) { D.pool[s]--; toast('12 dice at most', { ms: 2500 }); } D.adv = null; refresh(); }, // (YG39.1: the cap says so)
          oncontextmenu: (e) => { e.preventDefault(); D.pool = { ...D.pool, [s]: Math.max(0, (D.pool[s] || 0) - 1) }; D.adv = null; refresh(); } },
        h('span', { class: 'dice-btn-shape' }, dieGlyph(s)), h('span', { class: 'dice-btn-name' }, `d${s}`), h('b', { class: 'dice-btn-n' }));
        pad.append(b);
      }
      bind(() => { for (const b of pad.children) { const n = D.pool[b.dataset.s] || 0; b.classList.toggle('on', n > 0); b.querySelector('.dice-btn-n').textContent = n > 1 ? `×${n}` : ''; } });
      const hand = h('div', { class: 'dice-hand' });
      bind(() => {
        const sig = JSON.stringify([D.pool, D.bonus]);
        if (hand.dataset.sig === sig) return;
        hand.dataset.sig = sig;
        hand.innerHTML = '';
        const chip = (text, tip, run) => h('button', { class: 'dice-hand-chip', 'data-tip': tip, onclick: () => { run(); D.adv = null; refresh(); } }, text); // (YG20: a click takes one out)
        const dice = SIDES.filter((x) => D.pool[x]);
        hand.append(h('span', { class: 'grow dice-hand-text' }, ...(dice.length ? [
          ...dice.map((x) => chip(`${D.pool[x]}d${x}`, `Take one d${x} out`, () => { D.pool = { ...D.pool, [x]: Math.max(0, D.pool[x] - 1) }; })),
          D.bonus ? chip(`${D.bonus > 0 ? '+' : '−'}${Math.abs(D.bonus)}`, 'Take the bonus out', () => { D.bonus = 0; }) : null].filter(Boolean) : [poolText()])),
          h('button', { class: 'icon-btn', 'aria-label': 'Empty the hand', 'data-tip': 'Empty the hand', onclick: () => { D.pool = {}; D.bonus = 0; D.adv = null; refresh(); } }, iconEl('x')));
      });
      const advBox = h('div');
      const advSeg = c().seg({ cls: 'seg-3', options: [{ value: 'none', label: 'Normal' }, { value: 'adv', label: 'Advantage', tip: 'Two d20, the higher counts' }, { value: 'dis', label: 'Disadvantage', tip: 'Two d20, the lower counts' }],
        get: () => D.adv || 'none', set: (v) => { D.adv = v === 'none' ? null : v; refresh(); } });
      advBox.append(advSeg);
      bind(() => { advBox.hidden = RD().adv === false; const off = !single20(); for (const b of advSeg.children) b.disabled = off; }); // (YG3: the row stays, greyed when the hand is not one d20)
      const rollBtn = Hotbar.offer(btn('Roll on the table', 'dice', roll, { kind: 'primary wide', tip: 'Rolls it on the table (drag it onto the hotbar to keep this roll)' }),
        () => (poolCount() ? { kind: 'roll', ref: { pool: { ...D.pool }, bonus: D.bonus, adv: single20() ? D.adv : null }, label: `${poolText()}${single20() && D.adv ? (D.adv === 'adv' ? ' adv.' : ' disadv.') : ''}`, icon: 'dice' } : null));
      bind(() => { rollBtn.disabled = !poolCount(); rollBtn.dataset.tip = rollBtn.disabled ? 'Pick dice first' : 'Rolls it on the table (drag it onto the hotbar to keep this roll)'; }); // (YS3: greyed, the tip says why)
      const log = beforeLog('dice');
      return h('div', { class: 'stack' }, pad, hand,
        stepper({ name: 'Bonus', label: 'Bonus', get: () => D.bonus, set: (v) => { D.bonus = v; refresh(); }, prev: (v) => Math.max(-20, v - 1), next: (v) => Math.min(20, v + 1), fmt: (v) => (v > 0 ? `+${v}` : v < 0 ? `−${Math.abs(v)}` : '0'), minusTip: 'Lower', plusTip: 'Higher', typed: true, min: -20, max: 20 }), // (YS19: typed or held)
        advBox, row(rollBtn), resultLine('dice'), row(offTv()), log);
    }
    function dieGlyph(s) {
      const g = { 2: 'M3 12 a9 9 0 1 0 18 0 a9 9 0 1 0 -18 0 Z', 4: 'M12 3 L21 19 L3 19 Z', 6: 'M5 5 H19 V19 H5 Z', 8: 'M12 2 L21 12 L12 22 L3 12 Z M3 12 H21', 10: 'M12 2 L21 10 L12 22 L3 10 Z M3 10 L12 14 L21 10 M12 14 V22', 12: 'M12 2 L21.5 9 L18 20 L6 20 L2.5 9 Z', 20: 'M12 2 L20.7 7 V17 L12 22 L3.3 17 V7 Z', 100: 'M12 2 L21 10 L12 22 L3 10 Z' }[s]; // (YG39.3: d8, d10 and d100 each look their own; d100 carries a %)
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('class', 'i');
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', g);
      svg.append(p);
      if (s === 100) { const tx = document.createElementNS('http://www.w3.org/2000/svg', 'text'); tx.setAttribute('x', '12'); tx.setAttribute('y', '15.5'); tx.setAttribute('text-anchor', 'middle'); tx.setAttribute('class', 'dice-pct'); tx.textContent = '%'; svg.append(tx); }
      return svg;
    }

    // ---------- Wheel ----------
    function saveWheel(w) { return cmd('wheel.save', { wheel: w }); }
    let focusAdd = false; // a new wheel: the keyboard goes to its first entry
    function wheelTab() {
      const { btn, row, hint, bind } = c();
      const pick = UI.pick({ 'aria-label': 'Wheel', onchange: (e) => { D.wheel = e.target.value; refresh(); } });
      bind(() => {
        const list = wheels(); const w = wheel();
        const sig = JSON.stringify([list.map((x) => [x.id, x.name]), w && w.id]);
        if (pick.dataset.sig === sig) return;
        pick.dataset.sig = sig;
        pick.innerHTML = '';
        for (const x of list) pick.append(h('option', { value: x.id }, x.name));
        if (w) pick.value = w.id;
      });
      const more = h('button', { class: 'icon-btn', 'aria-label': 'More for this wheel', 'data-tip': 'More', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); wheelMenu(r.left, r.bottom + 4); } }, iconEl('dots'));
      const spin = Hotbar.offer(btn('Spin on the table', 'chart-pie', async () => { const w = wheel(); if (w) await go('wheel.spin', { id: w.id }); }, { kind: 'primary wide', tip: 'Spins it on the table (drag it onto the hotbar)' }),
        () => { const w = wheel(); return w ? { kind: 'wheel', ref: w.id, label: w.name, icon: 'chart-pie' } : null; });
      bind(() => { const w = wheel(); spin.disabled = !w || !w.entries.length; spin.dataset.tip = !w ? 'Make a wheel first' : !w.entries.length ? 'The wheel is empty' : 'Spins it on the table (drag it onto the hotbar)'; }); // (YS3)
      // the entries
      const list = h('div', { class: 'wheel-entries' });
      // each change goes to main as one step on the wheel as it is there (typing quickly loses nothing)
      const edit = (w, o) => cmd('wheel.edit', { id: w.id, ...o });
      bind(() => {
        const w = wheel();
        const sig = JSON.stringify(w) || 'none';
        if (list.dataset.sig === sig) return;
        list.dataset.sig = sig;
        // the field that had the keyboard keeps it (after an entry is added you just type the next one)
        const a = document.activeElement;
        const keep = a && list.contains(a) ? (a.classList.contains('wheel-add') ? { add: true } : a.classList.contains('wheel-label') ? { id: a.closest('.wheel-row').dataset.id, pos: a.selectionStart } : null) : null;
        list.innerHTML = '';
        if (!w) { list.append(row(btn('New wheel', 'plus', newWheel, { kind: 'primary' }), btn('Paste a table', 'clipboard-text', () => pasteDialog()))); return; } // (YG23: the ways to make one, right there)
        const sum = w.entries.reduce((x, e) => x + e.weight, 0) || 1;
        w.entries.forEach((e, i) => {
          const label = h('input', { type: 'text', class: 'wheel-label', value: e.label, 'aria-label': `Entry ${i + 1}`, spellcheck: 'false',
            onchange: (ev) => edit(w, { update: { entryId: e.id, patch: { label: ev.target.value } } }),
            onkeydown: (ev) => { if (ev.key === 'Enter') ev.target.blur(); } });
          list.append(h('div', { class: 'wheel-row', dataset: { id: e.id } },
            h('button', { class: 'wheel-color', style: `background:${e.color}`, 'aria-label': 'Colour', 'data-tip': 'Colour', onclick: (ev) => { const r = ev.currentTarget.getBoundingClientRect(); colorMenu(w, e, r.left, r.bottom + 4); } }),
            label,
            h('button', { class: 'wheel-weight', 'data-tip': `How likely: ${Math.round((e.weight / sum) * 100)}% (click to type it, right-click for less)`, 'aria-label': `Weight of ${e.label}`,
              onclick: (ev) => weightField(ev.currentTarget, w, e), // (YG39.8: click it and type the number)
              oncontextmenu: (ev) => { ev.preventDefault(); edit(w, { update: { entryId: e.id, patch: { weight: Math.max(1, e.weight - 1) } } }); } }, `×${e.weight}`),
            h('button', { class: 'icon-btn', 'aria-label': `Delete ${e.label}`, 'data-tip': 'Delete', onclick: async () => { await edit(w, { remove: e.id }); toast(`${e.label} deleted`, { undo: () => edit(w, { add: { label: e.label, weight: e.weight, color: e.color, at: i } }) }); } }, iconEl('x')))); // (UI audit VH5: Undo; YG39.6: back in its old place)
        });
        const add = h('input', { type: 'text', class: 'wheel-add', placeholder: w.entries.length ? 'New entry, Enter' : 'First entry, Enter', 'aria-label': 'New entry', spellcheck: 'false',
          onkeydown: (ev) => { if (ev.key === 'Enter' && ev.target.value.trim()) { edit(w, { add: { label: ev.target.value.trim() } }); ev.target.value = ''; } } });
        list.append(h('div', { class: 'wheel-row add' }, iconEl('plus'), add));
        if ((keep && keep.add) || focusAdd) { focusAdd = false; add.focus(); }
        else if (keep && keep.id) { const f = list.querySelector(`.wheel-row[data-id="${keep.id}"] .wheel-label`); if (f) { f.focus(); try { f.setSelectionRange(keep.pos, keep.pos); } catch {} } }
      });
      return h('div', { class: 'stack' }, h('div', { class: 'ctl-row' }, pick, more), row(spin), resultLine('wheel'), row(offTv()), list, beforeLog('wheel'));
    }
    // (YG39.8) the weight as a number field in the button's place: Enter or a click away sets it, Esc keeps the old one
    function weightField(btn, w, e) {
      const f = h('input', { type: 'number', class: 'wheel-weight wheel-weight-in', min: '1', max: '100', step: '1', value: String(e.weight), 'aria-label': `Weight of ${e.label}` });
      let done = false;
      const set = (ok) => {
        if (done) return; done = true;
        const v = Math.round(Number(f.value));
        if (ok && Number.isFinite(v) && v !== e.weight) edit0(w, { update: { entryId: e.id, patch: { weight: Math.max(1, Math.min(100, v)) } } });
        else f.replaceWith(btn);
      };
      f.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); set(true); } else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); set(false); } });
      f.addEventListener('blur', () => set(true));
      btn.replaceWith(f);
      f.focus(); f.select();
    }
    const edit0 = (w, o) => cmd('wheel.edit', { id: w.id, ...o });
    async function newWheel() { const n = await askText('New wheel', '', { ok: 'Create', placeholder: 'Random encounter, Loot, The god answers …' }); if (!n) return; const r = await saveWheel({ name: n, entries: [] }); if (r && r.id) { D.wheel = r.id; focusAdd = true; refresh(); } }
    function wheelMenu(x, y) {
      const w = wheel();
      const pick = (r) => { if (r && r.id) { D.wheel = r.id; refresh(); } };
      openMenu(x, y, [
        { icon: 'plus', label: 'New wheel …', action: newWheel },
        { icon: 'clipboard-text', label: 'Paste a table …', action: () => pasteDialog() },
        { icon: 'table-import', label: 'Import from files …', action: async () => { const r = await cmd('wheel.importFiles', {}); if (r && r.canceled) return; if (r && r.ok) { pick(r); toast(r.label); } else if (r) toast(r.label || 'No entries in that file', { kind: 'error' }); } },
        { icon: 'books', label: 'From the library (Tables) …', action: () => libraryDialog() },
        '-',
        { icon: 'pencil', label: 'Rename …', disabled: !w, action: async () => { const n = await askText('Rename wheel', w.name); if (n) saveWheel({ ...w, name: n }); } },
        { icon: 'copy', label: 'Duplicate', disabled: !w, action: async () => { const r = await saveWheel({ name: `${w.name} (copy)`, entries: w.entries.map(({ id, ...x }) => x) }); pick(r); } },
        { icon: 'table-export', label: 'Export as .csv …', disabled: !w || !w.entries.length, action: async () => { const r = await cmd('wheel.export', { id: w.id, to: 'file' }); if (r && r.ok) toast(r.label); else if (r && r.error) toast(r.error, { kind: 'error' }); } },
        { icon: 'books', label: 'Put it in the library (every campaign)', disabled: !w || !w.entries.length, action: async () => { const r = await cmd('wheel.export', { id: w.id, to: 'library' }); if (r && r.ok) toast(r.label); else if (r && r.error) toast(r.error, { kind: 'error' }); } },
        ...(w ? [Hotbar.menuItem({ kind: 'wheel', ref: w.id, label: w.name, icon: 'chart-pie' })] : []),
        '-', // (YG39.5: a line before Delete, and red, as in Triggers)
        { icon: 'trash', label: 'Delete', danger: true, disabled: !w, action: async () => { const r = await cmd('wheel.remove', { id: w.id }); if (r && r.ok) { D.wheel = null; refresh(); toast(r.label, { undo: () => cmd(r.undo.type, r.undo.payload) }); } } },
      ]);
    }
    // paste a table (from a book, a website, a spreadsheet); the preview shows what each entry's chance will be
    function pasteDialog() {
      const w = wheel();
      const area = h('textarea', { class: 'tpd-text', spellcheck: 'false', 'aria-label': 'The table', // (UI audit VM1: tpd-: the TV's test picture has tp-text and tp-row)
        placeholder: 'One entry per line, or a table:\n01–40  Goblins\n41–75  Wolves\n76–00  A dragon\n\nWeights work too:  Gold ×3  or  Gold, 3\nMarkdown and spreadsheet rows are fine.' });
      const name = h('input', { type: 'text', placeholder: 'Name of the wheel', 'aria-label': 'Name of the wheel', spellcheck: 'false' });
      let named = false; // the GM typed a name: it stays
      name.addEventListener('input', () => { named = !!name.value.trim(); });
      let into = 'new';
      const where = w ? h('div', { class: 'seg seg-2', role: 'radiogroup', 'aria-label': 'Where to' }) : null;
      if (w) {
        for (const [v, label] of [['new', 'A new wheel'], ['add', `Add to ${w.name}`]]) {
          where.append(h('button', { type: 'button', class: 'seg-btn', role: 'radio', dataset: { v }, onclick: () => { into = v; paint(); } }, h('span', { class: 'ellipsis' }, label)));
        }
      }
      const info = h('div', { class: 'tp-info' });
      const list = h('div', { class: 'tp-list' });
      const go = h('button', { type: 'button', class: 'btn primary', onclick: () => make() }, iconEl('chart-pie'), 'Make the wheel');
      let res = { entries: [] };
      function paint() {
        if (where) for (const b of where.children) { b.classList.toggle('on', b.dataset.v === into); b.setAttribute('aria-checked', b.dataset.v === into); }
        res = TableParse.parse(area.value);
        if (!named && into === 'new') name.value = res.name || '';
        name.hidden = into !== 'new';
        go.disabled = !res.entries.length;
        go.lastChild.textContent = into === 'new' ? 'Make the wheel' : `Add ${res.entries.length || ''} entries`.replace('  ', ' ');
        const total = res.entries.reduce((a, e) => a + e.weight, 0) || 1;
        info.textContent = !res.entries.length ? 'The entries and their chances show up here.'
          : `${res.entries.length} entr${res.entries.length === 1 ? 'y' : 'ies'}${res.die ? `, a ${res.die} table` : ''}${res.skipped ? ` · ${res.skipped} line${res.skipped > 1 ? 's' : ''} left out` : ''}${res.more ? ` · only the first 100 (${res.more} more)` : ''}`;
        list.innerHTML = '';
        res.entries.forEach((e, i) => list.append(h('div', { class: 'tpd-row' },
          h('i', { class: 'tp-dot', style: `background:${COLORS[i % COLORS.length]}` }), h('span', { class: 'ellipsis grow' }, e.label),
          e.weight > 1 ? h('small', {}, `×${e.weight}`) : null, h('b', {}, `${Math.round((e.weight / total) * 1000) / 10}%`))));
      }
      area.addEventListener('input', paint);
      // a file dropped on the box: its text
      area.addEventListener('dragover', (e) => e.preventDefault());
      area.addEventListener('drop', async (e) => {
        const f = e.dataTransfer && e.dataTransfer.files[0];
        if (!f) return;
        e.preventDefault();
        area.value = await f.text();
        if (!named) { name.value = f.name.replace(/\.[^.]+$/, ''); named = true; }
        paint();
      });
      async function make() {
        if (!res.entries.length) return;
        const r = await cmd('wheel.import', into === 'new' ? { name: name.value.trim() || res.name || 'Table', entries: res.entries } : { into: w.id, entries: res.entries });
        if (r && r.ok) { dlg.close(); D.wheel = r.id; refresh(); toast(r.label); } else if (r && r.error) toast(r.error, { kind: 'error' });
      }
      const body = h('div', { class: 'tp' },
        h('div', { class: 'tp-in' }, area, where, name),
        h('div', { class: 'tp-out' }, info, list),
        h('div', { class: 'modal-actions tp-actions' }, h('button', { type: 'button', class: 'btn ghost', onclick: () => dlg.close() }, 'Cancel'), go));
      const dlg = UI.dialog('Paste a table', body, { wide: true, keep: () => !!area.value.trim() }); // (UI audit VH7: a click beside it no longer throws the pasted table away)
      dlg.el.classList.add('tp-dlg');
      paint();
      area.focus();
    }
    // the library's Tables folder: the same tables in every campaign
    async function libraryDialog() {
      const body = h('div', { class: 'tp-lib' }, UI.loader('Looking …'));
      const dlg = UI.dialog('Tables in the library', body, { wide: true });
      const r = await cmd('wheel.library', {});
      body.innerHTML = '';
      const tables = (r && r.tables) || [];
      if (!tables.length) body.append(h('p', { class: 'hint' }, 'No tables yet')); // (YT11.4: the button below goes there)
      for (const t of tables) {
        const b = h('button', { class: 'btn small', onclick: async () => {
          b.disabled = true;
          const x = await cmd('wheel.importFiles', { paths: [t.path] });
          if (x && x.ok) { D.wheel = x.id; refresh(); toast(x.label); b.replaceChildren(iconEl('check'), 'Copied'); } else { b.disabled = false; toast((x && x.label) || 'No entries in that file', { kind: 'error' }); }
        } }, iconEl('copy'), 'Copy into this campaign');
        body.append(h('div', { class: 'tp-lib-row' }, iconEl('table'), h('span', { class: 'grow ellipsis', 'data-tip': t.rel }, t.name),
          h('small', {}, t.n ? `${t.n} entr${t.n === 1 ? 'y' : 'ies'}${t.die ? ` · ${t.die}` : ''}` : 'no entries'), b));
        if (!t.n) b.disabled = true;
      }
      if (r && r.dir) body.append(h('div', { class: 'modal-actions' }, h('button', { class: `btn ${tables.length ? 'ghost' : 'primary'}`, 'data-tip': 'Put .txt, .csv or .md files here', onclick: () => window.ts.library('open', r.dir) }, iconEl('folder'), 'Open the Tables folder')));
      void dlg;
    }
    function colorMenu(w, e, x, y) {
      const NAMES = ['Oxblood', 'Slate', 'Moss', 'Old gold', 'Plum', 'Rust', 'Verdigris', 'Wine', 'Ash', 'Umber'];
      openMenu(x, y, COLORS.map((col, i) => ({ icon: 'circle', swatch: col, label: NAMES[i], checked: col === e.color, action: () => cmd('wheel.edit', { id: w.id, update: { entryId: e.id, patch: { color: col } } }) })));
    }

    // ---------- Death save ----------
    function deathTab() {
      const { btn, row, hint } = c();
      return h('div', { class: 'stack' },
        row(Hotbar.offer(btn('Roll a death save on the table', 'heart-broken', () => go('death.roll', {}), { kind: 'primary wide', tip: 'A d20 reel spins on the table and slows to a stop' }), { kind: 'death', ref: null, label: 'Death save', icon: 'heart-broken' })),
        resultLine('death'), row(offTv()), beforeLog('death'));
    }

    function buildPanel() {
      const R = FXDATA.rulesOf((S().settings || {}).rules); // (5 Dec 2026, the review: another game → its die alone in the pool, no advantage)
      if (D.rules !== R.id) { // (audit YJ33: each game keeps its own hand; only a game never seen starts with its die alone)
        if (!D.pools || typeof D.pools !== 'object') D.pools = {};
        if (D.rules) D.pools[D.rules] = D.pool;
        if (D.pools[R.id]) D.pool = { ...D.pools[R.id] };
        else if (D.rules || JSON.stringify(D.pool) === '{"20":1}') D.pool = { [R.turn.die]: 1 };
        D.adv = null; D.rules = R.id; save();
      }
      const death = RD().death !== false;
      const tabs = c().seg({ cls: `${death ? 'seg-3' : 'seg-2'} dice-tabs`, options: [
        { value: 'dice', label: 'Dice', icon: 'dice' }, { value: 'wheel', label: 'Wheel', icon: 'chart-pie' }, ...(death ? [{ value: 'death', label: 'Death save', icon: 'heart-broken' }] : [])],
      get: () => (D.tab === 'death' && !death ? 'dice' : D.tab), set: (v) => { D.tab = v; save(); ctx.rebuild(); } });
      const body = D.tab === 'wheel' ? wheelTab() : D.tab === 'death' && death ? deathTab() : diceTab();
      return h('div', { class: 'stack dice-panel' }, tabs, body);
    }

    return { buildPanel, roll };
  }
  return { create };
})();
