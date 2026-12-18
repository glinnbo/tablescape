// Toolbox → Gamemaster remote (Beta 4.1; F1: sorted by who holds the device)
//   Stream Deck   the GM's phones and tablets: one QR code, Arrange the deck … (deck-editor.js: a phone deck and a
//                 tablet deck; a device shows the one for its size, or the one chosen for it in the list); your devices
//   (the party screen, a window on a screen of this PC for the players, is gone: Glinn, 23 Nov 2026)
//   the server    starts by itself when one of these opens (main.js wakeRemote); off: Tablescape settings → This screen
//                 (Windows may ask once about the network: private networks)
// main: remote.js serves the page (src/remote/), main.js says what it shows and does; S().remote is the status.
'use strict';

const RemotePanel = (() => {
  const { h, iconEl, toast, openMenu, askText } = UI;
  const deckOf = (d) => (d.deck === 'phone' || d.deck === 'tablet' ? d.deck : d.kind === 'tablet' ? 'tablet' : 'phone');
  const ago = (t) => {
    const s = Math.max(0, (Date.now() - (t || 0)) / 1000);
    if (s < 90) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400 * 2) return `${Math.round(s / 3600)} h ago`;
    return `${Math.round(s / 86400)} days ago`;
  };

  // (audit YV2, gmremote F24) "Doesn't open?": always there, folded: what to check, and the other networks of this PC
  // when there are some. One helper for this panel and Player phones. (urls, the one in use, pick(url))
  function netFold(el, urls, cur, pick) {
    el.hidden = !urls.length;
    el.replaceChildren(h('summary', {}, 'Doesn\'t open?'),
      h('ul', { class: 'rm-checks' }, h('li', {}, 'Same Wi-Fi as this PC, not a guest one'), h('li', {}, 'Windows: this network set to Private')),
      ...(urls.length < 2 ? [] : [h('small', { class: 'hint' }, 'Another network of this PC'),
        ...urls.map((u, i) => h('button', { class: `link-btn ${(cur ? u === cur : i === 0) ? 'on' : ''}`, onclick: () => pick(u) }, u.replace('http://', '')))]));
  }

  function create(ctx) {
    const S = () => ctx.state();
    const c = () => ctx.ctl;
    const R = () => S().remote || { on: false, running: false, urls: [], devices: [], presets: [] };
    const act = async (a, p) => { const r = await window.ts.remote(a, p); if (r && r.error) toast(r.error, { kind: 'error', ms: 4000 }); ctx.refresh(); return r; };
    // P5 (open point): Forget with an Undo (it had to scan the code again)
    const forget = async (d) => { const r = await act('forget', { id: d.id }); if (r && r.ok && r.back) toast(`${r.name || 'The device'} forgotten`, { undo: () => act('unforget', { id: r.back }) }); };

    // a QR code for one of the two roles (asked for again when the address or the code changes)
    function qrCard(role, title, steps) {
      const box = h('div', { class: 'rm-qr' });
      const addr = h('div', { class: 'rm-addr' });
      const other = h('details', { class: 'rm-other' });
      const card = h('div', { class: 'rm-card' }, box, h('div', { class: 'rm-how' }, h('b', {}, title), steps.length > 1 ? h('ol', {}, ...steps.map((s) => h('li', {}, s))) : h('small', { class: 'hint' }, steps[0]), addr));
      let sig = '';
      async function draw() {
        const v = R();
        const s = JSON.stringify([v.running, v.urls, v.keyRev]);
        if (s === sig) return;
        sig = s;
        // (audit YN35.2) while the server starts, the card stands with an empty code (it popped in and pushed the rest down)
        card.hidden = !v.running && (v.allowed === false || !!(v.on && v.error));
        // (UI audit VE11: listening, but this PC is on no home network: the card says so; it was an empty frame)
        if (!v.running || !v.urls.length) { box.replaceChildren(...(v.running ? [h('p', { class: 'hint' }, 'No home network found on this computer')] : [])); addr.replaceChildren(); other.hidden = true; return; }
        const r = await window.ts.remote('qr', { role });
        if (!r || !r.ok) { box.replaceChildren(h('p', { class: 'hint' }, (r && r.error) || 'No QR code')); return; }
        const t = document.createElement('template');
        t.innerHTML = r.svg;
        box.replaceChildren(t.content.firstElementChild);
        addr.replaceChildren(iconEl('wifi'), h('span', { class: 'ellipsis' }, r.base.replace('http://', '')));
        // (UI audit VE11: the choice is kept by Tablescape, for the players' code and the join card on the table too)
        netFold(other, v.urls, r.base, (u) => act('addr', { url: u }));
      }
      c().bind(draw);
      const fresh = h('button', { class: 'link-btn', 'data-tip': 'The old code stops working for new devices; connected ones stay', onclick: async () => { await act('newKey', { role }); sig = ''; draw(); toast('New code. Connected devices stay connected.', { ms: 3000 }); } }, 'New code');
      c().bind(() => { fresh.hidden = !R().running; });
      return h('div', { class: 'stack' }, card, other, fresh);
    }

    // F1 (open point): the phone server starts by itself when a panel with a code opens; switched off in Tablescape
    // settings → This screen, the panel says so in one line. Not listening (the network): that line too.
    // (audit YN19, YN20) the line has its next step: Switch on, or Try again (and what to allow in Windows);
    // (YN22) the address the GM's devices used is gone: they must scan the code again
    function status() {
      const txt = h('span');
      const fw = h('small', { class: 'rm-fw' }, 'Allow Tablescape in Windows Firewall for private networks');
      const btn = h('button', { class: 'link-btn rm-fix' });
      const line = h('p', { class: 'hint warn-text rm-status' }, txt, ' ', btn, fw);
      c().bind(() => {
        const v = R();
        const off = v.allowed === false; const bad = !off && v.on && v.error;
        const msg = off ? 'Phones and tablets are switched off (Tablescape settings → This screen).' : bad ? `Not listening: ${v.error}.` : v.running && v.moved ? 'The address changed: scan the code again on your devices.' : '';
        line.hidden = !msg; txt.textContent = msg;
        btn.hidden = !off && !bad; btn.textContent = off ? 'Switch on' : 'Try again';
        btn.onclick = off ? async () => { await window.ts.remote('allow', { on: true }); await window.ts.remote('wake'); ctx.refresh(); } : async () => { await window.ts.remote('wake'); ctx.refresh(); };
        fw.hidden = !bad || !/Windows/.test(String(v.error));
      });
      return line;
    }
    const wake = () => { const v = R(); if (v.allowed !== false && !v.running) window.ts.remote('wake').then(() => ctx.refresh()).catch(() => {}); };
    // your devices (a deck each); the players' phones are listed in Player phones
    function deviceList() {
      const devices = h('div', { class: 'rm-devs' });
      c().bind(() => {
        const v = R();
        const list = v.devices.filter((d) => d.role !== 'player');
        const sig = JSON.stringify(list.map((d) => [d.id, d.name, d.deck, d.kind, d.connected, Math.round((Date.now() - d.seen) / 60000)]));
        if (devices.dataset.sig === sig) return;
        devices.dataset.sig = sig;
        devices.replaceChildren(...(list.length ? [h('div', { class: 'ctl-label' }, 'Your devices')] : []),
          ...list.slice().sort((a, b) => (b.connected - a.connected) || (b.seen - a.seen)).map((d) => { const more = (e) => { e.preventDefault(); const b = e.currentTarget.getBoundingClientRect(); openMenu(e.clientX || b.left, e.clientY || b.bottom, [
            { icon: 'device-mobile', label: `The phone deck${!d.deck && d.kind !== 'tablet' ? ' (by its size)' : ''}`, checked: deckOf(d) === 'phone', action: () => { if (deckOf(d) !== 'phone') act('deckOf', { id: d.id, deck: 'phone' }); } }, // (YS14: marked, not greyed)
            { icon: 'device-tablet', label: `The tablet deck${!d.deck && d.kind === 'tablet' ? ' (by its size)' : ''}`, checked: deckOf(d) === 'tablet', action: () => { if (deckOf(d) !== 'tablet') act('deckOf', { id: d.id, deck: 'tablet' }); } },
            ...(d.deck ? [{ icon: 'refresh', label: 'By its size again', action: () => act('deckOf', { id: d.id, deck: null }) }] : []),
            '-',
            { icon: 'pencil', label: 'Rename …', action: async () => { const n = await askText('Name of the device', d.name, { ok: 'Rename' }); if (n) act('rename', { id: d.id, name: n }); } },
            { icon: 'trash', label: 'Forget it', danger: true, action: () => forget(d) },
          ]); };
          return h('div', { class: 'rm-dev', oncontextmenu: more },
          iconEl(d.kind === 'tablet' ? 'device-tablet' : 'device-mobile'),
          // (audit YK16) its deck is a small switch: a click shows it the other deck
          h('div', { class: 'grow' }, h('b', {}, d.name), h('small', {}, h('button', { class: 'rm-deck-sw', 'data-tip': `Show it the ${deckOf(d) === 'tablet' ? 'phone' : 'tablet'} deck`, onclick: () => act('deckOf', { id: d.id, deck: deckOf(d) === 'tablet' ? 'phone' : 'tablet' }) }, `${deckOf(d) === 'tablet' ? 'Tablet' : 'Phone'} deck`), ` · ${d.connected ? 'connected' : `last seen ${ago(d.seen)}`}`)),
          h('i', { class: `rm-dot ${d.connected ? 'on' : ''}` }),
          // (audit YN35.1) Rename and the deck choice one click away, as a player phone's row has them
          h('button', { class: 'icon-btn rm-more', 'aria-label': `More for ${d.name}`, 'data-tip': 'Deck, rename, forget …', onclick: more }, iconEl('dots')),
          h('button', { class: 'icon-btn', 'aria-label': `Forget ${d.name}`, 'data-tip': 'Forget it: it has to scan the code again', onclick: () => forget(d) }, iconEl('x'))); }));
      });
      return devices;
    }

    // ---- Gamemaster remote: your button deck and your devices
    function buildPanel() {
      wake();
      return h('div', { class: 'stack rm' },
        status(),
        c().row(c().btn('Arrange the deck …', 'pencil', () => { const on = R().devices.filter((d) => d.role !== 'player').sort((a, b) => (b.connected - a.connected) || (b.seen - a.seen))[0]; /* (YN16: else the one seen last) */ DeckEditor.open({ state: S, refresh: ctx.refresh, which: on ? deckOf(on) : undefined }); /* (audit YK16: it opens on the connected device's deck) */ }, { kind: 'primary', tip: 'Presets, your own buttons or the hotbar, pages' })),
        qrCard('dm', 'GM remote', ['Same Wi-Fi as this PC']), // (audit YN32.1, YN35.3: one line; one name)
        deviceList());
    }

    return { buildPanel };
  }
  return { create, netFold };
})();
