// Toolbox → Players' phones (Prototype 1): the players move their own tokens from their phones.
//   switch        players may move (off: their phones show the party as before)
//   pace          free or paused (12 Dec 2026: no Movement pace, no rest between steps: a fight only counts the feet);
//                 while a turn order runs: only on your turn. Speed: the character card's, else the one set here
//   rules         the trace of a turn's steps, pings, an eye per token (a carried party light); (12 Dec 2026) players end
//                 their own turn (the phone's End turn), players set their own conditions (the phone's Character tab)
//   phones        every phone that scanned the players' code: its character, the light it carries, a token handed to it
//   join code     the players' QR code big on the TV for a minute and a half
// main: players.js has the rules; S().players is what it reports; window.ts.players(action, p) sets things.
'use strict';

const PlayersPanel = (() => {
  const { h, iconEl, toast, openMenu, askText } = UI;
  // (audit YM30) no clock counting seconds: "moving" for 5 s after a step, else only the state
  const ago = (t) => (t && Date.now() - t < 5000 ? ' · moving' : '');
  const WHY = { off: 'moving off', noMap: 'nothing on the table', noToken: 'no token on this map', paused: 'paused', hex: 'hex grid', turn: 'not their turn', world: 'world map on the table' };
  // (5 Dec 2026: the carried lights of every ruleset, fx-data.js CARRIES: their names and icons)
  const carryLook = (k) => (k === 'custom' ? { label: 'Own light', icon: 'bulb' } : k === 'none' || !FXDATA.carryOf(k) ? { label: 'No light', icon: 'circle-off' } : FXDATA.carryOf(k));

  function create(ctx) {
    const S = () => ctx.state();
    const c = () => ctx.ctl;
    const P = () => S().players || { on: false, phones: [], party: [], tokens: [], carries: [] };
    const R = () => S().remote || { on: false, running: false, devices: [] };
    const act = async (a, p) => { const r = await window.ts.players(a, p); if (r && r.error) toast(r.error, { kind: 'error', ms: 4000 }); ctx.refresh(); return r; };
    const set = (patch) => act('set', patch);
    // UI audit VE6: a player's phone can be renamed and forgotten here (three phones called "iPhone", and one that left
    // for good, stayed in the list); Forget has an Undo, as on the GM's own devices
    const dev = async (a, p) => { const r = await window.ts.remote(a, p); ctx.refresh(); return r; };
    // (audit YM30) a character taken from another phone: said, with Undo giving both phones back what they had
    const assign = async (d, name) => {
      const was = d.char || null;
      const r = await act('assign', { id: d.id, name });
      if (r && r.ok && r.from) toast(`${name} moved from ${r.from.name}`, { undo: async () => { await act('assign', { id: r.from.id, name }); await act('assign', { id: d.id, name: was }); } });
    };
    const forget = async (d) => { const r = await dev('forget', { id: d.id }); if (r && r.ok && r.back) toast(`${r.name || 'The phone'} forgotten`, { undo: () => dev('unforget', { id: r.back }) }); };

    function buildPanel() {
      const onSwitch = c().toggle({ label: 'Players move their tokens', get: () => P().on, set: (v) => set({ on: v }) });
      // (F1: the server starts by itself; a line only when phones are switched off, or it can't listen)
      const net = h('p', { class: 'hint warn-text' });
      c().bind(() => { const r = R(); const msg = r.allowed === false ? 'Phones and tablets are switched off (Tablescape settings → This screen).' : r.on && r.error ? `Not listening: ${r.error}.` : ''; net.hidden = !msg; net.textContent = msg; });

      // F1: a message on the join card (the Wi-Fi's name and password). (UI audit VE4, Glinn: no address "for a phone
      // that can't scan" any more: an address alone connects nothing, joining is by the code)
      const msgBox = h('textarea', { class: 'pp-joinmsg', rows: 2, maxLength: 160, spellcheck: 'false', 'aria-label': 'Message on the join card', placeholder: 'Wi-Fi: Tavern\nPassword: dragons123' });
      c().bind(() => { const v = (S().settings && S().settings.joinMsg) || ''; if (document.activeElement !== msgBox && msgBox.value !== v) msgBox.value = v; });
      msgBox.addEventListener('change', () => window.ts.settings({ joinMsg: msgBox.value }));
      // UI audit VE11: a PC on two networks: which one the join code points at (the same choice as on the GM's own card;
      // it was only there, and the code on the table kept the first network)
      const other = h('details', { class: 'rm-other' });
      c().bind(() => {
        const r = R(); const urls = (r.running && r.urls) || [];
        const sig = JSON.stringify(urls);
        if (other.dataset.sig === sig) return;
        other.dataset.sig = sig;
        RemotePanel.netFold(other, urls, null, (u) => dev('addr', { url: u })); // (YV2: always there, folded: what to check)
      });

      // ---- the join code on the TV
      const joinBtn = h('button', { class: 'btn primary', 'data-tip': 'The players\' QR code big on the table for 90 seconds (again: take it off)' });
      // (Speed 9, WI8: its picture and words are put in only when they change, not on every tick)
      c().bind(() => { const on = !!P().join; if (joinBtn.dataset.sig !== String(on)) { joinBtn.dataset.sig = String(on); joinBtn.replaceChildren(iconEl(on ? 'x' : 'qrcode'), on ? 'Take the code off the table' : 'Join code'); } joinBtn.onclick = (e) => {
        // (YV1: with moving off, the code alone gives the players nothing to do: a choice, moving on first)
        if (on || P().on) { act('join', { on: !on }); return; }
        const b = joinBtn.getBoundingClientRect();
        openMenu(e.clientX || b.left, e.clientY || b.bottom, [
          { icon: 'walk', label: 'Join code + players move their tokens', action: async () => { const r = await set({ on: true }); if (!(r && r.error)) act('join', { on: true }); } },
          { icon: 'qrcode', label: 'Only the join code', action: () => act('join', { on: true }) },
        ]);
      }; joinBtn.classList.toggle('primary', !on); });

      // ---- pace
      const pace = c().seg({ label: 'Pace', get: () => (P().pace === 'paused' ? 'paused' : 'free'), set: (v) => set({ pace: v }), options: [
        { value: 'free', label: 'Free', icon: 'walk', tip: 'Walk as they like (a fight still waits for their turn)' },
        { value: 'paused', label: 'Paused', icon: 'player-pause', tip: 'Nobody moves until you let them again' }] });

      // ---- rules
      const rules = h('div', { class: 'stack' },
        c().toggle({ label: 'A trace of the steps in a fight', get: () => P().trace !== false, set: (v) => set({ trace: v }) }),
        c().toggle({ label: 'Pings on the table', get: () => P().pings !== false, set: (v) => set({ pings: v }) }),
        // (Glinn, 12 Dec 2026) the phone's End turn corner (tap twice), and the player's own conditions in its Character tab
        c().toggle({ label: 'Players end their own turn', get: () => P().selfEnd !== false, set: (v) => set({ selfEnd: v }) }),
        c().toggle({ label: 'Players set their own conditions', get: () => P().selfCond !== false, set: (v) => set({ selfCond: v }) }));

      // ---- the phones
      const phones = h('div', { class: 'pp-phones' });
      // UI audit VE12: the last line of a row ("may move · 20 of 30 ft · moving") changes with every step. It is written
      // into the row that is there (audit YM30: "moving" for 5 s after a step, no clock). (The whole list was built anew with every
      // step, under the mouse; and "moving" stood there until something else changed.)
      const stateOf = (d) => {
        const u = FXDATA.current().grid.unit; const ft = d.moved != null ? ` · ${d.moved} of ${d.speed} ${u}` : ''; // (5 Dec 2026, the review: metres under Cyberpunk RED; 12 Dec 2026: a count, no limit)
        return !d.char ? 'no character yet' : !d.token ? 'no token on this map' : d.can ? `may move${ft}${ago(d.lastStep)}` : `${WHY[d.why] || 'waiting'}${ago(d.lastStep)}`;
      };
      // (Glinn, 17 Dec 2026: audit PHONE-4) one tile a character (lit: a phone here; dim: none), and phones without a
      // character; a tile's card beside the panel holds what can be done with it (one list, not two)
      let sel = null; // (a character's name, or 'ph:' and a phone's id)
      const side = h('div', { class: 'fl-card tp-side pp-side', role: 'region', hidden: '' });
      const sideHead = h('b', { class: 'ellipsis' }); const sideState = h('div', { class: 'pp-side-state' }); const sideBtns = h('div', { class: 'tp-tools pp-side-btns' });
      side.append(h('div', { class: 'os-fly-head' }, sideHead, h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', onclick: () => { sel = null; phones.dataset.sig = ''; ctx.refresh(); } }, iconEl('x'))), sideState, sideBtns);
      const phoneOf = (name) => P().phones.find((d) => d.char === name && d.connected) || P().phones.find((d) => d.char === name) || null;
      const paint = () => {
        const by = new Map(P().phones.map((d) => [d.id, d]));
        for (const el of phones.querySelectorAll('.pp-sub[data-id]')) { const d = by.get(el.dataset.id); const s = d ? `${d.name}${d.connected ? '' : ' · away'}` : ''; if (el.textContent !== s) el.textContent = s; }
        const d = sel && (sel.startsWith('ph:') ? by.get(sel.slice(3)) : phoneOf(sel));
        const s = d ? `${d.name} · ${d.connected ? 'connected' : 'away'} · ${stateOf(d)}` : sel && !sel.startsWith('ph:') ? 'No phone yet' : '';
        if (sideState.textContent !== s) sideState.textContent = s;
      };
      // the card beside the panel: the panel's left edge, level with the tiles; it goes with the panel
      const placeSide = () => {
        const fp = phones.closest('.fp, .pop, #pop'); if (!sel || !fp || !phones.isConnected) { side.hidden = true; return; }
        if (side.parentNode !== document.body) document.body.append(side);
        side.hidden = false;
        const r = fp.getBoundingClientRect(); const tr = phones.getBoundingClientRect(); const w = side.offsetWidth; const hh = side.offsetHeight;
        const left = r.left - 10 - w >= 8 ? r.left - 10 - w : r.right + 10;
        side.style.left = `${Math.round(left)}px`; side.style.top = `${Math.round(Math.max(8, Math.min(tr.top - 8, innerHeight - hh - 8)))}px`;
      };
      let shown = false;
      const tick = setInterval(() => { if (phones.isConnected) { shown = true; paint(); placeSide(); } else if (shown) { clearInterval(tick); side.remove(); } }, 1000);
      const sideFor = (v) => {
        const isPhone = sel.startsWith('ph:'); const name = isPhone ? null : sel;
        const d = isPhone ? v.phones.find((x) => x.id === sel.slice(3)) : phoneOf(name);
        if (!d && isPhone) { sel = null; return false; }
        sideHead.textContent = name || d.name;
        const btns = [];
        if (!d) {
          btns.push(h('button', { class: 'btn primary wide', onclick: () => act('join', { on: true }) }, iconEl('qrcode'), 'Join code'));
          const hasPic = ((S().chars || []).find((x) => x.name === name) || {}).token;
          if (v.map && hasPic) btns.push(h('button', { class: 'btn wide', onclick: () => ctx.placeChar(name) }, iconEl('map-pin'), 'Place token'));
        } else {
          // (the menus ask for the party and the tokens when they open: the card is not rebuilt for them; audit PHONE-9:
          // a token another phone drives is not offered, two phones never drive one token)
          const drivenElsewhere = (t, me) => v.phones.some((x) => x.id !== me.id && ((t.owner && x.char === t.owner && !(x.token && x.token.handed)) || (x.token && x.token.handed && x.token.id === t.id)));
          const charBtn = h('button', { class: `btn ${d.char ? '' : 'primary'} wide`, onclick: (e) => openMenu(...UI.menuAt(e.currentTarget), [
            ...P().party.map((p) => ({ icon: 'user', label: `${p.name}${p.holder && p.holderId !== d.id ? ` (on ${p.holder})` : ''}`, checked: d.char === p.name, action: () => { if (d.char !== p.name) assign(d, p.name); } })),
            ...(S().chars || []).filter((x) => !x.here).map((x) => ({ icon: 'user-off', label: `${x.name} (not here today)`, action: async () => { const r = await window.ts.cmd('party.away', { name: x.name, away: false }); if (r && r.ok) { await assign(d, x.name); } } })), // (YV12)
            ...(d.char ? ['-', { icon: 'user-off', label: 'No character', action: () => act('assign', { id: d.id, name: null }) }] : []),
            ...(!P().party.length && !(S().chars || []).some((x) => !x.here) ? [{ header: 'No players yet' }] : []),
          ]) }, iconEl('user-edit'), d.char ? 'Another character …' : 'Pick a character …');
          if (d.char) {
            const hasPic = ((S().chars || []).find((x) => x.name === d.char) || {}).token;
            if (!d.token && v.map) btns.push(h('button', { class: 'btn', onclick: () => ctx.placeChar(d.char) }, iconEl(hasPic ? 'map-pin' : 'id-badge-2'), hasPic ? 'Place token' : 'Pick a token …')); // (YV3)
            btns.push(h('button', { class: 'btn', 'data-tip': 'Any token on the table for this phone (its own again: the first item)', onclick: (e) => openMenu(...UI.menuAt(e.currentTarget), [
              { icon: 'user', label: `${d.char}'s own token`, checked: !(d.token && d.token.handed), action: () => { if (d.token && d.token.handed) act('hand', { id: d.id, tokenId: null }); } }, '-',
              ...P().tokens.filter((t) => (!t.hidden || (d.token && d.token.id === t.id)) && !drivenElsewhere(t, d)).sort((a, b) => (!a.owner - !b.owner) || String(a.name).localeCompare(String(b.name))).slice(0, 40).map((t) => ({ icon: 'circle', label: `${t.name}${t.owner && t.owner !== d.char ? ` (${t.owner})` : ''}`, checked: !!(d.token && d.token.handed && d.token.id === t.id), action: () => act('hand', { id: d.id, tokenId: t.id }) })),
            ]) }, iconEl('hand-move'), d.token && d.token.handed ? `Moves ${d.token.name}` : 'Hand a token …'));
            btns.push(h('button', { class: 'btn', 'data-tip': 'The light this token carries (its eye on a dark map)', onclick: (e) => openMenu(...UI.menuAt(e.currentTarget),
              (v.carries || ['none', 'candle', 'torch', 'lantern']).map((k) => ({ icon: carryLook(k).icon, label: carryLook(k).label, checked: d.carry === k, action: () => { if (d.carry !== k) act('carry', { id: d.id, carry: k }); } }))) },
            iconEl(carryLook(d.carry).icon), carryLook(d.carry).label));
            btns.push(h('button', { class: 'btn', onclick: () => act('reset', { id: d.id }) }, iconEl('refresh'), 'Count anew'));
          }
          btns.push(h('button', { class: 'btn', onclick: async () => { const n = await askText('Name of the phone', d.own || d.name, { ok: 'Rename' }); if (n) dev('rename', { id: d.id, name: n }); } }, iconEl('pencil'), 'Rename phone …'));
          btns.push(charBtn);
          btns.push(h('button', { class: 'btn danger wide', onclick: () => { sel = null; forget(d); } }, iconEl('trash'), 'Forget the phone'));
        }
        sideBtns.replaceChildren(...btns);
        return true;
      };
      c().bind(() => {
        const v = P();
        const sig = JSON.stringify([sel, v.phones.map((d) => [d.id, d.name, d.kind, d.connected, d.char, d.color, d.carry, d.token]), v.on, !!v.map, (S().chars || []).map((x) => [x.name, !!x.token, x.token && x.token.url]), (v.party || []).map((p) => [p.name, p.color, p.holder]), v.carries]);
        if (phones.dataset.sig === sig) { paint(); placeSide(); return; }
        phones.dataset.sig = sig;
        const party = v.party || [];
        if (sel && !sel.startsWith('ph:') && !party.some((p) => p.name === sel)) sel = null;
        const pick = (k) => { sel = sel === k ? null : k; phones.dataset.sig = ''; ctx.refresh(); };
        const tile = (p) => {
          const d = phoneOf(p.name); const tok = ((S().chars || []).find((x) => x.name === p.name) || {}).token;
          return h('div', { class: `om-t pp-t${d ? '' : ' dim'}${sel === p.name ? ' sel' : ''}`, role: 'listitem', style: p.color ? `--pcc:${p.color}` : '' },
            h('button', { class: 'om-main', 'aria-label': p.name, 'data-tip': d ? `${p.name}: on ${d.name}` : `${p.name}: no phone yet`, onclick: () => pick(p.name) },
              h('span', { class: 'om-pic pp-pic' }, tok && tok.url ? h('img', { src: tok.url, alt: '', draggable: 'false' }) : h('span', { class: 'pp-letter' }, (p.name.trim()[0] || '?').toUpperCase()), d ? h('i', { class: `pp-dot ${d.connected ? 'on' : 'away'}` }) : null),
              h('span', { class: 'om-nm ellipsis' }, p.name), d ? h('span', { class: 'om-ty pp-sub', dataset: { id: d.id } }) : h('span', { class: 'om-ty' }, 'no phone')));
        };
        const loose = v.phones.filter((d) => !d.char);
        const ptile = (d) => h('div', { class: `om-t pp-t${sel === `ph:${d.id}` ? ' sel' : ''}`, role: 'listitem' },
          h('button', { class: 'om-main', 'aria-label': d.name, 'data-tip': `${d.name}: no character yet`, onclick: () => pick(`ph:${d.id}`) },
            h('span', { class: 'om-pic pp-pic' }, iconEl(d.kind === 'tablet' ? 'device-tablet' : 'device-mobile'), h('i', { class: `pp-dot ${d.connected ? 'on' : 'away'}` })),
            h('span', { class: 'om-nm ellipsis' }, d.name), h('span', { class: 'om-ty' }, 'no character yet')));
        const list = [...party.map(tile), ...loose.map(ptile)];
        phones.replaceChildren(h('div', { class: 'tp-sec' }, iconEl('users'), h('b', null, 'Party'), party.length ? h('span', { class: 'om-n' }, String(party.length)) : null),
          list.length ? h('div', { class: 'fx-onmap pp-tiles', role: 'list', 'aria-label': 'Party' }, ...list) : h('p', { class: 'hint' }, 'No party yet'));
        if (sel && !sideFor(v)) sel = null;
        paint(); placeSide();
      });

      // state chips instead of sentences (audit PHONE-4): a fight, the pace, a hex map
      const chips = h('div', { class: 'pp-chips' });
      c().bind(() => {
        const v = P(); const sig = JSON.stringify([!!v.fight, v.pace === 'paused', !!v.hex]);
        if (chips.dataset.sig === sig) return; chips.dataset.sig = sig;
        chips.replaceChildren(...[v.fight ? h('span', { class: 'chip on', 'data-tip': 'A turn order is running: only the player whose turn it is moves' }, iconEl('swords'), 'Fight: turns') : null,
          v.pace === 'paused' ? h('span', { class: 'chip on', 'data-tip': 'Nobody moves until you let them again' }, iconEl('player-pause'), 'Paused') : null,
          v.hex ? h('span', { class: 'chip warn', 'data-tip': 'The phones can\'t step on a hex grid yet (square grids only)' }, iconEl('hexagon'), 'Hex: no moving') : null].filter(Boolean));
      });
      const fold = h('details', { class: 'sfx-details pp-rules' }, h('summary', null, 'Phone rules'), h('div', { class: 'stack' },
        pace, rules, h('div', { class: 'ctl' }, h('span', { class: 'ctl-label' }, 'Message on the join card'), msgBox), other));

      return h('div', { class: 'stack pp' },
        onSwitch, net,
        h('div', { class: 'ctl-row pp-top' }, joinBtn, chips),
        phones,
        fold);
    }
    return { buildPanel };
  }
  return { create };
})();
