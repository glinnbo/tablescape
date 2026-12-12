// Tablescape on a phone or tablet (Beta 4.1), served by Tablescape itself on the home network (src/remote.js).
//   DM       a Stream Deck arranged at the PC: the turn order on top (tap it: next turn; the one before: back), a grid
//            of buttons below, pages up and down at the side. On a phone held upright the grid turns with it.
//   players  the player screen (a tablet, or a window on another screen of the PC): the party; in a fight the turn
//            order as cards with pictures, whose turn it is big in front; enemies stay "??" until the GM shows them.
//   pairing  the QR code carries a key (#k=…, one for the DM, one for the players); this device then keeps a token
//            (#t=…, so an icon on the home screen keeps the connection)
'use strict';

(() => {
  const KEYS = { token: 'ts.remote.token', id: 'ts.remote.id', page: 'ts.remote.deckpage', awake: 'ts.remote.awake', seat: 'ts.remote.seat', role: 'ts.remote.role', rules: 'ts.remote.rules', lefty: 'ts.remote.lefty' };
  const ls = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, String(v)); } catch {} },
  };
  const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(16).padStart(2, '0')).join('');
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const FREE = new Set(['lights', 'mood', 'volume']); // these work while no campaign is open on the PC
  const ICON_OF = { volume: 'volume', moment: 'sparkles', light: 'sun', weather: 'cloud-rain', map: 'map-2', snap: 'camera', lights: 'bulb', mood: 'brand-spotify', roll: 'dice', death: 'heart-broken', wheel: 'chart-pie', fog: 'cloud-fog', cue: 'keyframes', sound: 'music', portrait: 'user', handout: 'photo', overlay: 'stack-2' };
  const keyOf = (it) => `${it.kind}:${JSON.stringify(it.ref ?? null)}`;

  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const tablet = Math.min(screen.width, screen.height) >= 600;
  const devName = /iPhone/.test(ua) ? 'iPhone' : ios ? 'iPad' : /Android/.test(ua) ? (tablet ? 'Android tablet' : 'Android phone') : (tablet ? 'Tablet' : 'Phone');
  let devId = ls.get(KEYS.id);
  if (!devId) { devId = rid(); ls.set(KEYS.id, devId); }

  function h(tag, a, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(a || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k in el && !['list', 'form'].includes(k)) el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
    return el;
  }
  const put = (el, ...kids) => el.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));
  const ic = (n) => { const t = document.createElement('template'); t.innerHTML = icon(n); return t.content.firstElementChild; };
  const vib = () => { try { if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate(8); } catch {} }; // (not before a real tap: the browser refuses it and says so)

  const app = document.getElementById('app');
  const toastEl = h('div', { class: 'toast', hidden: true, role: 'status' });
  document.body.append(toastEl);
  let toastT = 0;
  function toast(t) {
    toastEl.textContent = t; toastEl.hidden = false;
    toastEl.classList.remove('in'); void toastEl.offsetWidth; toastEl.classList.add('in');
    clearTimeout(toastT); toastT = setTimeout(() => { toastEl.hidden = true; }, 2800);
  }
  function showMsg(text, retry = false) {
    app.className = 'msg-mode';
    put(app, h('div', { class: 'msg' }, h('img', { class: 'logo', src: '/icon.png', alt: '' }), h('h2', {}, 'Tablescape'), h('p', {}, text),
      retry ? h('button', { class: 'pbtn primary', onclick: () => location.reload() }, ic('refresh'), 'Try again') : null));
  }

  // ---------------------------------------------------------------- Back closes what is open
  // UI audit VE13: a sheet, the menu, a handout: the phone's Back button closes it (it left the page). Each one that
  // opens is a step in the browser's history; closed by its own button, its step goes with it.
  const layers = []; let skipPop = 0;
  function layer(close) {
    const L = { close, open: true, pushed: false };
    layers.push(L);
    try { history.pushState({ ts: 1 }, ''); L.pushed = true; } catch {}
    return () => {
      if (!L.open) return;
      L.open = false;
      const i = layers.indexOf(L); if (i >= 0) layers.splice(i, 1);
      close();
      if (L.pushed) { skipPop += 1; history.back(); }
    };
  }
  window.addEventListener('popstate', () => {
    if (skipPop > 0) { skipPop -= 1; return; }
    const L = layers.pop();
    if (L && L.open) { L.open = false; L.close(); }
  });

  // ---------------------------------------------------------------- talking to Tablescape
  let token = null; let role = null; let S = null; let label = ''; let es = null;
  let heldStick = null; // the stick a thumb is on right now (let go of when the line is lost)
  // UI audit VE11: where the code is, said to the one who holds this device (no panel is called "Remote")
  const whereCode = () => {
    const r = role || ls.get(KEYS.role);
    return r === 'player' ? 'Ask the GM for the join code.' : r === 'dm' ? 'The QR code is in Tablescape: Toolbox → Gamemaster remote.' : 'Players: ask the GM for the join code. The GM\'s own code: Toolbox → Gamemaster remote.';
  };
  // O3 (open point): a request gives up after 6 s (on bad Wi-Fi a key spun for minutes, and the reconnect waited for it)
  let troubleT = 0;
  async function post(url, body) {
    const ctl = new AbortController(); const giveUp = setTimeout(() => ctl.abort(), 6000);
    let r;
    try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', signal: ctl.signal }); } catch (e) {
      // (UI audit VE3: a request that got no answer says the line is down sooner than the quiet does)
      if (token && es) { setConn('wait'); clearTimeout(troubleT); troubleT = setTimeout(() => { if (token && document.body.dataset.conn !== 'on') connect(); }, 1200); }
      throw e;
    } finally { clearTimeout(giveUp); }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) unpaired();
    return j;
  }
  const act = (op, arg = {}) => post('/api/do', { t: token, op, arg });
  const said = (r) => { if (!r) toast('Tablescape didn\'t answer'); else if (r.ok === false && r.error) toast(r.error); return r; };
  const faceSrc = (u) => (u ? `${u}?t=${encodeURIComponent(token)}` : null);
  function unpaired() {
    token = null; ls.set(KEYS.token, null);
    if (es) { es.close(); es = null; }
    history.replaceState(null, '', '/');
    everOn = false; document.body.dataset.conn = 'off';
    showMsg(`This device was disconnected from Tablescape. ${whereCode()}`);
  }
  // UI audit VE3: 'wait' until the first state; 'lost' when a line that worked went quiet: the page says so
  // ("Reconnecting …"), dims the stick and the keys and takes no taps until Tablescape is heard again
  let everOn = false;
  const chip = h('div', { class: 'conn-chip', role: 'status' }, 'Reconnecting …');
  document.body.append(chip);
  function setConn(c) {
    if (c === 'on') everOn = true; else if (everOn) c = 'lost';
    if (document.body.dataset.conn === c) return;
    document.body.dataset.conn = c;
    if (c === 'lost' && heldStick) heldStick.abort();
  }
  // (7 Dec 2026) the game the campaign plays: only its id comes ('cpred' …); app.css gives Cyberpunk RED its own look.
  // This phone remembers it, so "Connecting …" is already in that look (no warm flash before the first state).
  function setRules(r, keep = true) {
    const id = typeof r === 'string' && /^[a-z0-9]{1,16}$/.test(r) ? r : '';
    if (keep) ls.set(KEYS.rules, id || null);
    if ((document.body.dataset.rules || '') === id) return;
    if (id) document.body.dataset.rules = id; else delete document.body.dataset.rules;
    const tc = document.querySelector('meta[name="theme-color"]'); if (tc) tc.content = id === 'cpred' ? '#040a17' : '#121316'; // (the browser's bar in the same navy)
  }
  setRules(ls.get(KEYS.rules), false);
  let heard = 0; // (4.2.2) when the PC was last heard: a line that went quiet (a phone that slept) is opened again
  function connect() {
    if (es) es.close();
    setConn('wait');
    heard = Date.now();
    es = new EventSource(`/api/events?t=${encodeURIComponent(token)}`);
    es.addEventListener('ping', () => { heard = Date.now(); });
    es.addEventListener('hello', (e) => {
      heard = Date.now();
      const d = JSON.parse(e.data);
      if (label && d.label && d.label !== label) { location.reload(); return; } // 4.11.5: the PC has a new version: this page too
      label = d.label || '';
      if (role !== d.role) { role = d.role; ls.set(KEYS.role, role); mount(); }
      setConn('on');
    });
    es.onmessage = (e) => { heard = Date.now(); S = JSON.parse(e.data); setRules(S.rules); setConn('on'); draw(); };
    es.onerror = () => {
      setConn('wait');
      if (es && es.readyState === 2) {
        es = null;
        setTimeout(async () => { const r = await act('ping').catch(() => null); if (token && (!r || r.ok)) setTimeout(connect, r ? 0 : 2500); }, 800);
      }
    };
  }
  async function boot() {
    const hp = new URLSearchParams(location.hash.slice(1));
    token = hp.get('t') || ls.get(KEYS.token);
    const key = hp.get('k');
    if (key) {
      showMsg('Connecting to Tablescape …');
      const r = await post('/api/pair', { key, id: devId, kind: tablet ? 'tablet' : 'phone', name: devName }).catch(() => null);
      if (r && r.ok) token = r.token;
      else { showMsg((r && r.error) || 'Tablescape didn\'t answer. Is this device on the same Wi-Fi as the PC?', !r); return; }
    }
    if (!token) { showMsg(`This device is not connected to Tablescape. ${whereCode()}`); return; }
    ls.set(KEYS.token, token);
    history.replaceState(null, '', `/#t=${token}`); // "Add to Home Screen" keeps this address, and with it the connection
    showMsg('Connecting to Tablescape …');
    connect();
  }

  // ---------------------------------------------------------------- the screen stays on (when the browser lets it)
  let lock = null; let vid = null;
  async function awake(on) {
    if (!on) { if (lock) lock.release().catch(() => {}); lock = null; if (vid) { vid.pause(); vid.remove(); vid = null; } return; }
    try { if ('wakeLock' in navigator && window.isSecureContext) { lock = await navigator.wakeLock.request('screen'); return; } } catch {}
    if (!vid) {
      vid = h('video', { src: '/keepawake.mp4', loop: true, muted: true, playsInline: true, style: 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none' });
      vid.setAttribute('muted', ''); vid.setAttribute('playsinline', '');
      document.body.append(vid);
    }
    vid.play().catch(() => {});
  }
  const wantAwake = () => ls.get(KEYS.awake) !== '0';
  document.addEventListener('pointerdown', () => { if (wantAwake() && (!vid || vid.paused) && !lock) awake(true); }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (token && (!es || es.readyState === 2 || Date.now() - heard > 12000)) connect();
    if (wantAwake()) { lock = null; awake(true); }
  });
  // (UI audit VE3: Tablescape says "still here" every 5 s; 12 s of quiet is a lost line. It was 15 s and 40 to 50 s.)
  setInterval(() => { if (token && es && document.visibilityState === 'visible' && Date.now() - heard > 12000) connect(); }, 4000);

  // ---------------------------------------------------------------- a small menu (both views)
  function sheet(title, body) {
    const back = h('div', { class: 'sheet-back' });
    const close = layer(() => back.remove());
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    back.append(h('div', { class: 'sheet', role: 'dialog', 'aria-label': title }, h('div', { class: 'sheet-head' }, h('h2', {}, title), h('button', { class: 'ib', 'aria-label': 'Close', onclick: close }, ic('x'))), body));
    document.body.append(back);
    return { close };
  }
  function openMenu() {
    let on = wantAwake();
    const sw = h('button', { class: `sw ${on ? 'on' : ''}`, role: 'switch', 'aria-checked': String(on), 'aria-label': 'Keep the screen on' });
    sw.addEventListener('click', () => { on = !on; sw.classList.toggle('on', on); sw.setAttribute('aria-checked', String(on)); ls.set(KEYS.awake, on ? '1' : '0'); awake(on); });
    let armed = false;
    const leave = h('button', { class: 'pbtn danger', onclick: async () => {
      if (!armed) { armed = true; leave.lastChild.textContent = 'Tap again to disconnect'; return; }
      await act('leave').catch(() => null); m.close(); unpaired();
    } }, ic('logout'), h('span', {}, 'Disconnect this device'));
    const m = sheet(role === 'player' ? 'Player screen' : 'Button deck', h('div', { class: 'stack' },
      h('div', { class: 'trow' }, h('div', {}, 'Keep the screen on', h('small', {}, 'If it turns off anyway: set Auto-Lock to Never (Settings → Display on an iPhone or iPad).')), sw),
      document.fullscreenEnabled ? h('button', { class: 'pbtn', onclick: () => { m.close(); document.documentElement.requestFullscreen().catch(() => {}); } }, ic('maximize'), h('span', {}, 'Full screen')) : null,
      role === 'dm' ? h('p', { class: 'muted' }, 'The buttons are arranged on the PC: Toolbox → Gamemaster remote → Arrange the deck.') : null,
      role === 'player' && S && S.ctl && S.ctl.me ? h('button', { class: 'pbtn', onclick: async () => { m.close(); said(await act('unpick').catch(() => null)); } }, ic('user-edit'), h('span', {}, `Not ${S.ctl.me.name}? Change character`)) : null,
      leave,
      h('p', { class: 'muted' }, `${devName}${label ? ` · Tablescape ${label}` : ''}`)));
  }

  // ---------------------------------------------------------------- the two views
  let view = null;
  function mount() {
    view = role === 'player' ? PlayerView() : DeckView();
    draw();
  }
  function draw() { if (view && S) view.draw(S); }
  window.addEventListener('resize', () => { if (view && view.resize) view.resize(); draw(); });

  // ================================================================ DM: the Stream Deck
  function DeckView() {
    app.className = 'deck';
    let page = Number(ls.get(KEYS.page)) || 0;
    const strip = h('div', { class: 'strip' });
    const grid = h('div', { class: 'grid' });
    const num = h('b', { class: 'pg-num' }, '1');
    const up = h('button', { class: 'pg-btn', 'aria-label': 'Page up', onclick: () => turnPage(-1) }, ic('chevron-up'));
    const down = h('button', { class: 'pg-btn', 'aria-label': 'Page down', onclick: () => turnPage(1) }, ic('chevron-down'));
    const more = h('button', { class: 'pg-more', 'aria-label': 'More', onclick: openMenu }, ic('dots'));
    const pager = h('nav', { class: 'pager' }, more, up, num, down);
    const banner = h('div', { class: 'deck-note', hidden: true });
    const info = h('section', { class: 'info', hidden: true });
    put(app, strip, info, h('div', { class: 'deck-main' }, h('div', { class: 'grid-wrap' }, grid, banner), pager));
    const Info = InfoPart(info);
    let gridSig = ''; let stripSig = '';
    const pagesOf = () => (S && S.deck ? S.deck.pages : []);
    function turnPage(d) {
      const n = pagesOf().length;
      if (n < 2) return;
      page = (page + d + n) % n;
      ls.set(KEYS.page, page);
      vib(); gridSig = ''; draw();
    }
    // a swipe up or down on the buttons turns the page too
    let sw = null;
    grid.addEventListener('pointerdown', (e) => { sw = { x: e.clientX, y: e.clientY, t: Date.now() }; }, { passive: true });
    grid.addEventListener('pointerup', (e) => {
      if (!sw) return;
      const dx = e.clientX - sw.x; const dy = e.clientY - sw.y;
      if (Math.abs(dy) > 60 && Math.abs(dx) < 50 && Date.now() - sw.t < 700) { swiped = Date.now(); turnPage(dy < 0 ? 1 : -1); }
      sw = null;
    }, { passive: true });
    let swiped = 0;
    async function press(el, it) {
      if (Date.now() - swiped < 400) return;
      if (el.dataset.busy) return; // O2 (open point): a double tap runs it once (Next turn skipped someone, Blackout flipped back)
      if (it.pc) { toast('This one needs the mouse on the map: use it at the PC'); return; }
      if (it.missing) { toast(`${it.label} isn't in this campaign`); return; }
      if (S && !S.at && !FREE.has(it.kind)) { toast('Open the campaign on the PC first'); return; }
      vib();
      el.classList.add('busy'); el.dataset.busy = '1';
      const r = await act('run', { item: it }).catch(() => null);
      el.classList.remove('busy'); setTimeout(() => { delete el.dataset.busy; }, 350);
      if (!r) { toast('Tablescape didn\'t answer'); return; }
      if (!r.ok) { if (r.error) toast(r.error); el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); return; }
      el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
      if (it.kind === 'lights' && r.label) { toast(r.label); el.dataset.pct = r.label.replace(/^Lights /, ''); } // 4.5: −20 % / +20 %
    }
    // 4.11.4: a volume key is a slider (SFX: the soundboard; Spotify: the device it plays on)
    let volErrAt = 0;
    function volKey(it) {
      const which = it.ref === 'spotify' ? 'spotify' : 'sfx';
      const pct = h('b', { class: 'vol-pct' }, '–');
      const inp = h('input', { type: 'range', min: '0', max: '100', step: '1', value: '0', class: 'vol-range', 'aria-label': it.label });
      const el = h('div', { class: `key vol ${it.color ? 'tinted' : ''}`, dataset: { key: keyOf(it), kind: it.kind, vol: which } },
        h('div', { class: 'vol-top' }, ic(it.icon || ICON_OF.volume), pct), h('span', {}, it.label), inp);
      if (it.color) el.style.setProperty('--kc', it.color);
      const show = () => { pct.textContent = `${inp.value}%`; inp.style.setProperty('--p', `${inp.value}%`); };
      let last = 0; let tm = null; let sent = null;
      const send = () => {
        tm = null;
        const v = Number(inp.value);
        if (v === sent) return;
        sent = v; last = Date.now();
        act('sound', which === 'spotify' ? { do: 'spotify', action: 'volume', volume: v } : { do: 'volume', v: v / 100 })
          .then((r) => { if (r && r.ok === false && r.error && Date.now() - volErrAt > 3000) { volErrAt = Date.now(); toast(r.error); } }).catch(() => {});
      };
      // 4.11.7: Spotify gets the volume once the finger rests (every step was a call to Spotify: it then refused the moods for a while)
      inp.addEventListener('input', () => {
        el._held = Date.now(); show();
        if (which === 'spotify') { clearTimeout(tm); tm = setTimeout(send, 450); return; }
        if (!tm) tm = setTimeout(send, Math.max(0, 120 - (Date.now() - last)));
      });
      inp.addEventListener('change', () => { el._held = Date.now(); clearTimeout(tm); send(); });
      inp.addEventListener('pointerdown', (e) => e.stopPropagation()); // (a slide, not a page swipe)
      el._set = (v) => {
        el.classList.toggle('unknown', v == null);
        if (Date.now() - (el._held || 0) < 2500) return; // (while the finger is on it, and a moment after)
        if (v == null) { pct.textContent = '–'; return; }
        inp.value = String(Math.round(v * 100)); sent = Number(inp.value); show();
      };
      return el;
    }
    function drawGrid(st) {
      const D = st.deck;
      const pages = D.pages;
      page = clamp(page, 0, Math.max(0, pages.length - 1));
      const upright = window.innerHeight > window.innerWidth * 1.1;
      const turn = upright && D.cols > D.rows; // held upright: the grid turns with the phone
      const cols = turn ? D.rows : D.cols; const rows = turn ? D.cols : D.rows;
      const sig = JSON.stringify([page, turn, D.cols, D.rows, pages[page]]);
      if (sig !== gridSig) {
        gridSig = sig;
        grid.style.setProperty('--cols', cols);
        grid.style.setProperty('--rows', rows);
        const cells = [];
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
          const i = turn ? c * D.cols + r : r * D.cols + c; // (turned: the top row becomes the left column)
          const it = (pages[page] || [])[i];
          if (!it) { cells.push(h('div', { class: 'key empty' })); continue; }
          if (it.kind === 'volume') { cells.push(volKey(it)); continue; }
          const el = h('button', { class: `key ${it.pc ? 'pc' : ''} ${it.missing ? 'missing' : ''} ${it.color ? 'tinted' : ''}`, dataset: { key: keyOf(it), kind: it.kind } },
            ic(it.icon || ICON_OF[it.kind] || 'square'), h('span', {}, it.label));
          if (it.color) el.style.setProperty('--kc', it.color); // (4.2.3) its own colour, chosen at the PC
          el.addEventListener('click', () => press(el, it));
          cells.push(el);
        }
        put(grid, cells);
        num.textContent = String(page + 1);
        up.disabled = down.disabled = pages.length < 2;
        pager.classList.toggle('one', pages.length < 2);
      }
      const live = new Set(st.live || []);
      for (const el of grid.querySelectorAll('.key[data-key]')) {
        el.classList.toggle('live', live.has(el.dataset.key));
        if (el.dataset.key === 'lights:"dim"' || el.dataset.key === 'lights:"bright"') el.dataset.pct = st.lightsPct || ''; // 4.5: how bright the lamps are now
        el.classList.toggle('off', !st.at && !FREE.has(el.dataset.kind));
        if (el._set) el._set(st.vol ? st.vol[el.dataset.vol] : null);
      }
      banner.hidden = !!st.at;
      banner.textContent = st.screen === 'home' || !st.campaign ? 'On the PC: open a campaign to play.' : 'On the PC: open the campaign (Play).';
    }
    let initBusy = false;
    async function initDo(d) {
      if (initBusy) return; // (O2: one turn per tap, however quick the second)
      initBusy = true;
      vib();
      let r = null;
      try { r = said(await act('init', { do: d }).catch(() => null)); } finally { setTimeout(() => { initBusy = false; }, 350); }
      if (r && r.ok && r.label && /^Round/.test(r.label)) toast(r.label);
    }
    function drawStrip(st) {
      const on = st.deck.top === 'turn';
      strip.hidden = !on;
      app.classList.toggle('no-strip', !on);
      if (!on) return;
      const T = st.turn;
      const sig = JSON.stringify([T, st.at]);
      if (sig === stripSig) return;
      stripSig = sig;
      if (!T || !T.running) {
        put(strip, h('div', { class: 'st-idle' }, h('span', {}, st.at ? 'No fight right now' : ''),
          T && T.ready && st.at ? h('button', { class: 'pbtn primary', onclick: () => initDo('start') }, ic('swords'), h('span', {}, 'Start the fight')) : null));
        return;
      }
      const face = T.cur.face ? h('img', { class: 'st-face', src: faceSrc(T.cur.face), alt: '', onerror: (e) => e.target.replaceWith(initial(T.cur.name, 'st-face')) }) : initial(T.cur.name, 'st-face');
      // 4.3: the round in a badge of its own; before and next with a word and an arrow (no dots)
      const who = (cap, x) => h('span', { class: 'st-who' }, h('small', {}, cap), h('span', { class: 'st-nm' }, x ? x.name : '–'));
      put(strip,
        h('div', { class: `st-round ${T.round ? '' : 'none'}` }, h('small', {}, 'Round'), h('b', {}, T.round ? String(T.round) : '–')),
        h('button', { class: 'st-side prev', 'aria-label': `Back to ${T.prev ? T.prev.name : 'the turn before'}`, onclick: () => initDo('prev') }, ic('chevron-left'), who('Before', T.prev)),
        h('button', { class: `st-arrow ${T.cur.pc ? 'pc' : ''}`, 'aria-label': `${T.cur.name}'s turn: tap for the next turn`, onclick: (e) => { e.currentTarget.classList.remove('go'); void e.currentTarget.offsetWidth; e.currentTarget.classList.add('go'); initDo('next'); } },
          arrowShape(), face, h('span', { class: 'st-name' }, T.cur.name)),
        h('button', { class: 'st-side next', 'aria-label': `Next turn${T.next ? `: ${T.next.name}` : ''}`, onclick: () => initDo('next') }, who('Next', T.next), ic('chevron-right')));
    }
    return {
      draw(st) {
        if (!st.deck) return;
        const withInfo = !!(st.deck.info && st.info);
        info.hidden = !withInfo;
        app.classList.toggle('with-info', withInfo);
        if (withInfo) Info.draw(st.info);
        drawStrip(st); drawGrid(st);
      },
      resize() { gridSig = ''; },
    };
  }

  // ================================================================ the players (a tablet's deck, 4.2): only the GM sees this
  //   a card per character here today: AC, HP (live from the turn order), passives, senses, conditions, inspiration
  //   (tap the star), exhaustion; tap a card for languages, notes, HP, death saves; a passive check over all of them
  const PASS = [['pp', 'Perception', 'Perc.'], ['ins', 'Insight', 'Ins.'], ['inv', 'Investigation', 'Inv.']];
  function InfoPart(el) {
    const row = h('div', { class: 'in-row' });
    put(el, row);
    let last = null; let sig = '';
    const charDo = async (name, patch) => { vib(); said(await act('char', { name, ...patch }).catch(() => null)); };
    const hpDo = async (id, delta) => { vib(); said(await act('init', { do: 'hp', id, delta }).catch(() => null)); }; // (UI audit VE2: a tap that got no answer said nothing)
    // (5 Dec 2026: what the card holds comes with it (c.card, fx-data.js RULES.card): PF2 has Hero Points instead of the
    // inspiration star, Perception alone, no exhaustion, no death saves)
    const CARD_5E = { ac: 'AC', insp: 'Inspiration', hero: null, ds: true, exh: true, passives: ['pp', 'ins', 'inv'], dark: true, stat: null };
    const cardOf = (c) => c.card || CARD_5E;
    function card(c) {
      const R = cardOf(c);
      const hp = c.hp ? `${c.hp.cur ?? '–'}/${c.hp.max ?? '–'}` : c.maxHp != null ? String(c.maxHp) : '–';
      const pass = PASS.filter(([k]) => R.passives.includes(k)).map(([k, l, short]) => h('span', { class: 'in-p' }, h('small', {}, R.passives.length > 1 ? short : l), h('b', {}, c[k] ?? '–')));
      const pic = c.face ? h('img', { class: 'in-face', src: faceSrc(c.face), alt: '', onerror: (e) => e.target.replaceWith(initial(c.name, 'in-face')) }) : initial(c.name, 'in-face');
      const star = R.hero ? h('button', { class: `in-star in-hero ${c.hero ? 'on' : ''}`, 'aria-label': `${R.hero}: ${c.hero || 0} (tap: one more, after three none)`, onclick: (e) => { e.stopPropagation(); charDo(c.name, { hero: ((c.hero || 0) + 1) % 4 }); } }, ic('star'), h('b', {}, String(c.hero || 0)))
        : R.insp === null ? null : h('button', { class: `in-star ${c.insp ? 'on' : ''}`, 'aria-label': c.insp ? `${c.inspLabel || 'Inspiration'}: used` : `Give ${(c.inspLabel || 'Inspiration').toLowerCase()}`, onclick: (e) => { e.stopPropagation(); charDo(c.name, { insp: !c.insp }); } }, ic('star'));
      return h('div', { class: `in-card ${c.down ? 'down' : ''}`, style: c.color ? `--cc:${c.color}` : '', role: 'button', onclick: () => detail(c.name) },
        h('div', { class: 'in-head' }, pic, h('div', { class: 'in-who' }, h('b', {}, c.name), c.player ? h('small', {}, c.player) : null), star),
        h('div', { class: 'in-stats' }, h('span', { class: 'in-ac' }, ic('shield'), R.ac && R.ac !== 'AC' ? h('small', {}, R.ac) : null, h('b', {}, c.ac ?? '–')), h('span', { class: `in-hp ${c.down ? 'zero' : ''}` }, ic('heart'), h('b', {}, hp))),
        pass.length ? h('div', { class: 'in-pass' }, ...pass) : null,
        h('div', { class: 'in-more' }, c.dark && R.dark !== false ? h('span', {}, ic('eye'), R.dark === 'switch' ? 'Sees in the dark' : `${c.dark} ft`) : null, // (5 Dec 2026: Cyberpunk RED: a word, not a range) R.stat ? h('span', {}, `${R.stat} ${c.move ?? '–'}`) : null, R.exh && c.exh ? h('span', { class: 'warn' }, `Exhaustion ${c.exh}`) : null,
          ...(c.cond || []).map((x) => h('span', { class: 'cond' }, x)),
          R.ds && (c.down || c.ds.s || c.ds.f) ? h('span', { class: 'ds' }, `✓${c.ds.s} ✗${c.ds.f}`) : null));
    }
    function detail(name) {
      const body = h('div', { class: 'stack' });
      const fill = () => {
        const c = (last || []).find((x) => x.name === name);
        if (!c) return;
        const K = c.card || {};
        const tick = (kind, i) => h('button', { class: `in-tick ${kind} ${c.ds[kind] > i ? 'on' : ''}`, onclick: () => charDo(c.name, { ds: { ...c.ds, [kind]: c.ds[kind] > i ? i : i + 1 } }) });
        put(body,
          c.entry && c.hp ? h('div', { class: 'in-hprow' }, ...[-10, -5, -1].map((d) => h('button', { class: 'hpb dmg', onclick: () => hpDo(c.entry, d) }, String(d))),
            h('output', {}, `${c.hp.cur ?? '–'} / ${c.hp.max ?? '–'}`), ...[1, 5, 10].map((d) => h('button', { class: 'hpb heal', onclick: () => hpDo(c.entry, d) }, `+${d}`))) : null,
          cardOf(c).hero ? h('div', { class: 'trow' }, h('div', {}, cardOf(c).hero), h('div', { class: 'in-step' }, h('button', { class: 'ib', disabled: !c.hero, onclick: () => charDo(c.name, { hero: (c.hero || 0) - 1 }) }, ic('minus')), h('b', {}, String(c.hero || 0)), h('button', { class: 'ib', disabled: c.hero >= 3, onclick: () => charDo(c.name, { hero: (c.hero || 0) + 1 }) }, ic('plus'))))
            : cardOf(c).insp === null ? null : h('div', { class: 'trow' }, h('div', {}, c.inspLabel || 'Inspiration'), h('button', { class: `sw ${c.insp ? 'on' : ''}`, 'aria-label': c.inspLabel || 'Inspiration', onclick: () => charDo(c.name, { insp: !c.insp }) })),
          cardOf(c).exh ? h('div', { class: 'trow' }, h('div', {}, 'Exhaustion'), h('div', { class: 'in-step' }, h('button', { class: 'ib', disabled: !c.exh, onclick: () => charDo(c.name, { exh: c.exh - 1 }) }, ic('minus')), h('b', {}, String(c.exh)), h('button', { class: 'ib', disabled: c.exh >= 6, onclick: () => charDo(c.name, { exh: c.exh + 1 }) }, ic('plus')))) : null,
          cardOf(c).ds ? h('div', { class: 'trow' }, h('div', {}, 'Death saves'), h('div', { class: 'in-ticks' }, ic('heart'), tick('s', 0), tick('s', 1), tick('s', 2), ic('skull'), tick('f', 0), tick('f', 1), tick('f', 2))) : null,
          c.languages ? h('div', { class: 'in-txt' }, h('b', {}, 'Languages'), h('p', {}, c.languages)) : null,
          c.senses || (c.dark && K.dark !== false) ? h('div', { class: 'in-txt' }, h('b', {}, 'Senses'), h('p', {}, [c.dark && K.dark !== false ? (K.dark === 'switch' ? 'Sees in the dark' : `Darkvision ${c.dark} ft`) : null, c.senses || null].filter(Boolean).join(' · '))) : null,
          c.notes ? h('div', { class: 'in-txt' }, h('b', {}, 'Notes'), h('p', {}, c.notes)) : null);
      };
      const sh = sheet(name, body);
      detailFill = fill; detailClose = sh.close;
      fill();
    }
    let detailFill = null; let detailClose = null;
    function draw(list) {
      last = list;
      const s = JSON.stringify(list);
      if (s === sig) return;
      sig = s;
      put(row, ...(list.length ? list.map(card) : [h('p', { class: 'muted' }, 'Nobody here today (campaign page → Players on the PC).')]));
      if (detailFill && document.querySelector('.sheet-back')) detailFill(); else detailFill = null;
    }
    return { draw };
  }

  // a picture when there is none: the first letter on a colour of its own
  function initial(name, cls) {
    const s = String(name || '?');
    let hsh = 0; for (const ch of s) hsh = (hsh * 31 + ch.charCodeAt(0)) >>> 0;
    return h('div', { class: `${cls} initial`, style: `--hue:${hsh % 360}` }, h('span', {}, (s.trim()[0] || '?').toUpperCase()));
  }
  const svgOf = (markup) => { const t = document.createElement('template'); t.innerHTML = markup; return t.content.firstElementChild; };
  const arrowShape = () => svgOf('<svg class="st-shape" viewBox="0 0 200 60" preserveAspectRatio="none" aria-hidden="true"><path d="M2 14 H160 V3 L198 30 L160 57 V46 H2 Z" vector-effect="non-scaling-stroke"/></svg>');
  const silhouette = () => {
    const t = document.createElement('template');
    t.innerHTML = '<svg class="sil" viewBox="0 0 100 120" aria-hidden="true"><circle cx="50" cy="42" r="22"/><path d="M8 120 C10 86 30 72 50 72 C70 72 90 86 92 120 Z"/></svg>';
    return t.content.firstElementChild;
  };

  // ================================================================ players: the player screen, and (Prototype 2) the controller
  // The PC's own player screen (a window on another screen) shows the party, in a fight the turn order, as before.
  // A phone that scanned the players' code is a controller: pick your character, find your seat, then a stick
  // moves its token on the TV. The rules sit in the PC (players.js); the phone shows what it may do right now
  // (S.ctl.me), tells the PC where the stick points (act('aim')) and asks for the step when it is let go (act('move')).
  function PlayerView() {
    app.className = 'players';
    const head = h('header', { class: 'pl-head' });
    const row = h('div', { class: 'pl-row' });
    const more = h('button', { class: 'pl-more', 'aria-label': 'More', onclick: openMenu }, ic('dots'));
    const ctlEl = h('section', { class: 'ctl', hidden: true });
    // Prototype 26: handouts the DM lets this player look at: a button with their number, a tap shows one big.
    // (Glinn, 29 Nov 2026: it is the Party bag now: what the party has, and what this player's character has alone)
    const hoBtn = h('button', { class: 'pl-ho', hidden: true, 'aria-label': 'Party bag', onclick: () => openHandouts() }, ic('backpack'), h('b', {}, ''));
    let hos = []; let hoKnown = null;
    // Beta 3.7: one handout big, handled like a photo in a gallery: pinch to zoom (where the fingers are), drag to
    // move, a double tap zooms in at that spot and out again; it glides on a little when let go and never leaves the
    // screen. (z: 1 = the whole of it fits the screen.)
    // (6 Dec 2026) a text handout: the text itself, plain and readable in the phone's own style, in the headings'
    // colours of its look; it scrolls (no pages here). Only the rendered text comes: no file, no name.
    const hoKey = (x) => x.url || x.id;
    function showText(x) {
      const doc = h('div', { class: `ho-doc look-${['holo', 'up', 'wide', 'nomad'].includes(x.look) ? x.look : 'holo'}` });
      doc.innerHTML = (x.text && x.text.html) || ''; // (main's own safe markup: every character of the file is escaped there)
      const view = h('div', { class: 'ho-view ho-textview', role: 'dialog', 'aria-label': (x.text && x.text.title) || 'Handout', dataset: { url: hoKey(x) } },
        h('div', { class: 'ho-scroll' }, doc), h('div', { class: 'ho-cap' }, h('span', {}), h('button', { class: 'ho-x', 'aria-label': 'Close', onclick: (e) => { e.stopPropagation(); close(); } }, ic('x'))));
      const close = layer(() => view.remove());
      view._close = close;
      for (const old of document.querySelectorAll('.ho-view')) shut(old);
      document.body.append(view);
    }
    function showHandout(x) {
      if (x.text) { showText(x); return; }
      const img = h('img', { src: faceSrc(x.url), alt: 'Handout', draggable: false }); // (Beta 3.8: no name: the phone never gets one)
      const stage = h('div', { class: 'ho-stage' }, img);
      const view = h('div', { class: 'ho-view', role: 'dialog', 'aria-label': 'Handout', dataset: { url: x.url } },
        stage, h('div', { class: 'ho-cap' }, h('span', {}), h('button', { class: 'ho-x', 'aria-label': 'Close', onclick: (e) => { e.stopPropagation(); close(); } }, ic('x'))));
      const close = layer(() => { cancelAnimationFrame(glide); view.remove(); }); // (Back closes it too, UI audit VE13)
      view._close = close;
      let z = 1; let tx = 0; let ty = 0; // zoom and shift of the picture (from the middle of the screen)
      let glide = 0;
      const pts = new Map(); // the fingers down: id → { x, y }
      let grab = null; // what the fingers hold: { z, tx, ty, cx, cy, d }
      let vel = { x: 0, y: 0, t: 0 }; let lastTap = { t: 0, x: 0, y: 0 }; let moved = false;
      const base = () => { // the picture's size when the whole of it fits
        const W = stage.clientWidth || 1; const H = stage.clientHeight || 1;
        const a = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 1;
        return W / H > a ? { w: H * a, h: H, W, H } : { w: W, h: W / a, W, H };
      };
      const maxZ = () => { const b = base(); return Math.max(4, ((img.naturalWidth || b.w) / b.w) * 2.5); }; // (well past its own pixels)
      const clampPos = () => {
        const b = base();
        const mx = Math.max(0, (b.w * z - b.W) / 2); const my = Math.max(0, (b.h * z - b.H) / 2);
        tx = Math.min(mx, Math.max(-mx, tx)); ty = Math.min(my, Math.max(-my, ty));
      };
      const paint = () => {
        const b = base();
        img.style.width = `${b.w}px`; img.style.height = `${b.h}px`;
        img.style.transform = `translate(${tx}px, ${ty}px) scale(${z})`;
        view.classList.toggle('zoom', z > 1.01);
      };
      const set = (nz, ntx, nty) => { z = Math.min(maxZ(), Math.max(1, nz)); tx = ntx; ty = nty; clampPos(); paint(); };
      // zoom so that the spot under (px, py) stays under it
      const zoomAt = (nz, px, py) => {
        const b = base(); const cx = px - b.W / 2; const cy = py - b.H / 2;
        nz = Math.min(maxZ(), Math.max(1, nz));
        const k = nz / z;
        set(nz, cx - (cx - tx) * k, cy - (cy - ty) * k);
      };
      const ease = (to, px, py) => { // (a double tap glides to its zoom)
        cancelAnimationFrame(glide);
        const from = z; const t0 = performance.now();
        const step = (now) => { const p = Math.min(1, (now - t0) / 220); const e = 1 - (1 - p) * (1 - p) * (1 - p); zoomAt(from + (to - from) * e, px, py); if (p < 1) glide = requestAnimationFrame(step); };
        glide = requestAnimationFrame(step);
      };
      const hold = () => {
        const a = [...pts.values()];
        const r = stage.getBoundingClientRect();
        if (a.length >= 2) grab = { z, tx, ty, cx: (a[0].x + a[1].x) / 2 - r.left, cy: (a[0].y + a[1].y) / 2 - r.top, d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1 };
        else if (a.length === 1) grab = { z, tx, ty, cx: a[0].x - r.left, cy: a[0].y - r.top, d: 0 };
        else grab = null;
      };
      stage.addEventListener('pointerdown', (e) => {
        cancelAnimationFrame(glide);
        try { stage.setPointerCapture(e.pointerId); } catch {}
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        moved = false; vel = { x: 0, y: 0, t: performance.now() };
        hold();
      });
      stage.addEventListener('pointermove', (e) => {
        const p = pts.get(e.pointerId);
        if (!p || !grab) return;
        const dx = e.clientX - p.x; const dy = e.clientY - p.y;
        p.x = e.clientX; p.y = e.clientY;
        const a = [...pts.values()];
        const r = stage.getBoundingClientRect(); const b = base();
        if (a.length >= 2) {
          const cx = (a[0].x + a[1].x) / 2 - r.left; const cy = (a[0].y + a[1].y) / 2 - r.top;
          const d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1;
          const nz = Math.min(maxZ(), Math.max(1, grab.z * (d / grab.d)));
          const k = nz / grab.z;
          // the spot between the fingers stays between them, also while they wander
          const gx = grab.cx - b.W / 2; const gy = grab.cy - b.H / 2;
          set(nz, (cx - b.W / 2) - (gx - grab.tx) * k, (cy - b.H / 2) - (gy - grab.ty) * k);
          moved = true;
        } else {
          if (Math.abs(e.clientX - (grab.cx + r.left)) + Math.abs(e.clientY - (grab.cy + r.top)) > 6) moved = true;
          if (z > 1.01) {
            set(z, tx + dx, ty + dy);
            const now = performance.now(); const dt = Math.max(1, now - vel.t);
            vel = { x: vel.x * 0.5 + (dx / dt) * 0.5, y: vel.y * 0.5 + (dy / dt) * 0.5, t: now };
          }
        }
      });
      const up = (e) => {
        if (!pts.has(e.pointerId)) return;
        const was = pts.size;
        pts.delete(e.pointerId);
        hold();
        if (pts.size) return;
        const r = stage.getBoundingClientRect(); const now = performance.now();
        if (was === 1 && !moved) { // a tap; two close together: zoom in there, or back out
          const px = e.clientX - r.left; const py = e.clientY - r.top;
          if (now - lastTap.t < 320 && Math.hypot(px - lastTap.x, py - lastTap.y) < 40) { lastTap.t = 0; ease(z > 1.01 ? 1 : Math.min(maxZ(), 2.5), px, py); } else lastTap = { t: now, x: px, y: py };
          return;
        }
        // let go while moving: it glides on and slows down
        if (z > 1.01 && now - vel.t < 80 && Math.hypot(vel.x, vel.y) > 0.25) {
          let vx = vel.x; let vy = vel.y; let t = now;
          const step = (n) => { const dt = Math.min(40, n - t); t = n; const bx = tx; const by = ty; set(z, tx + vx * dt, ty + vy * dt); if (tx === bx && ty === by) return; vx *= 0.94; vy *= 0.94; if (Math.hypot(vx, vy) > 0.02) glide = requestAnimationFrame(step); };
          glide = requestAnimationFrame(step);
        }
      };
      stage.addEventListener('pointerup', up);
      stage.addEventListener('pointercancel', up);
      stage.addEventListener('wheel', (e) => { e.preventDefault(); const r = stage.getBoundingClientRect(); zoomAt(z * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX - r.left, e.clientY - r.top); }, { passive: false }); // (a mouse)
      img.addEventListener('load', () => set(1, 0, 0));
      img.addEventListener('error', () => { close(); toast('The handout could not be loaded'); });
      const onSize = () => { if (!view.isConnected) { window.removeEventListener('resize', onSize); return; } set(z, tx, ty); };
      window.addEventListener('resize', onSize);
      view.debug = () => ({ z, tx, ty, max: maxZ() });
      for (const old of document.querySelectorAll('.ho-view')) shut(old);
      document.body.append(view);
      paint();
    }
    const shut = (el) => { if (el._close) el._close(); else el.remove(); }; // (through its own close: its step in the history goes too)
    function openHandouts() {
      if (!hos.length) return;
      if (hos.length === 1) { showHandout(hos[0]); return; }
      for (const old of document.querySelectorAll('.ho-list')) shut(old);
      const sheet = h('div', { class: 'ho-list', role: 'dialog', 'aria-label': 'Party bag', onclick: (e) => { if (e.target === sheet) close(); } },
        h('div', { class: 'ho-sheet' }, h('h2', {}, 'Party bag'),
          h('div', { class: 'ho-grid' }, ...hos.map((x, i) => h('button', { class: `ho-tile${x.text ? ' ho-tile-text' : ''}`, 'aria-label': `Handout ${i + 1}`, dataset: { url: hoKey(x) }, onclick: () => { close(); showHandout(x); } },
            x.text ? h('span', { class: `ho-tt look-${x.look || 'holo'}` }, ic('file-text'), h('b', {}, x.text.title || 'Text')) : h('img', { src: faceSrc(x.url), alt: '', draggable: false }), x.mine ? h('span', { class: 'ho-mine' }, 'Yours') : null))),
          h('button', { class: 'pbtn', onclick: () => close() }, 'Close')));
      const close = layer(() => sheet.remove());
      sheet._close = close;
      document.body.append(sheet);
    }
    function drawHandouts(list) {
      list = Array.isArray(list) ? list : [];
      const keys = list.map(hoKey);
      // a new one since the last state: a word about it (not for what was there when the phone joined)
      const fresh = !!hoKnown && list.some((x) => !hoKnown.has(hoKey(x)));
      if (fresh) toast('New in the party bag');
      hoKnown = new Set(keys);
      hos = list;
      hoBtn.hidden = !list.length;
      hoBtn.lastChild.textContent = list.length > 1 ? String(list.length) : '';
      // L2 (open point): one taken back closes, also while others stay (before: only when every one was taken back)
      const still = new Set(keys);
      for (const v of document.querySelectorAll('.ho-view')) if (!still.has(v.dataset.url)) shut(v);
      for (const tl of document.querySelectorAll('.ho-list .ho-tile')) if (!still.has(tl.dataset.url)) tl.remove();
      if (!list.length) for (const el of document.querySelectorAll('.ho-list')) shut(el);
      Ctl.bag(fresh); // (12 Dec 2026: the Party bag's tab on the controller: its list, and a dot for something new)
    }
    put(app, head, row, ctlEl, more, hoBtn);
    let showT = 0;
    document.addEventListener('pointerdown', () => { more.classList.add('show'); clearTimeout(showT); showT = setTimeout(() => more.classList.remove('show'), 3000); });
    const Ctl = Controller(ctlEl, { list: () => hos, show: (x) => showHandout(x) });
    let ctlSig = '';
    function drawCtl(st) {
      const C = st.ctl;
      const want = !!C; // (the PC's own screen has none: it shows the party)
      app.classList.toggle('with-ctl', want);
      head.hidden = want; row.hidden = want; ctlEl.hidden = !want;
      if (!want) return;
      const cs = JSON.stringify(C); if (cs !== ctlSig) { ctlSig = cs; Ctl.draw(C); }
    }
    let sig = '';
    const cardEls = new Map(); // key → element (kept, so a turn change slides them)
    function card(c, idle) {
      const pic = c.face ? h('img', { class: 'pic', src: faceSrc(c.face), alt: '', draggable: false, onerror: (e) => e.target.replaceWith(initial(c.name, 'pic')) })
        : c.known === false ? h('div', { class: 'pic unknown' }, silhouette()) : initial(c.name, 'pic');
      return h('div', { class: `card ${c.pc ? 'pc' : 'foe'} ${c.known === false ? 'hid' : ''} ${idle ? 'idle' : ''}`, style: c.color ? `--pcc:${c.color}` : '' },
        h('div', { class: 'frame' }, pic, c.count ? h('b', { class: 'count' }, `×${c.count}`) : null),
        h('div', { class: 'nm' }, h('span', {}, c.name)));
    }
    // (6 Dec 2026, Cyberpunk RED) the runner's phone: the floors of the NET, as the TV shows them ("?" not yet known)
    const netEl = h('div', { class: 'pl-net', hidden: true });
    document.body.append(netEl);
    const NET_IC = { empty: 'square-dashed', password: 'lock', file: 'file-text', control: 'topology-star', ice: 'skull' };
    let netSig = '';
    function drawNet(N) {
      const s = JSON.stringify(N || null);
      if (s === netSig) return;
      netSig = s;
      netEl.hidden = !N;
      if (!N) { netEl.replaceChildren(); return; }
      netEl.replaceChildren(h('b', { class: 'pl-net-head' }, 'NET'), ...N.floors.map((f, i) => {
        const el = h('i', { class: `pl-net-pip${i + 1 === N.floor ? ' cur' : ''}${i + 1 < N.floor ? ' past' : ''}${i + 1 >= 5 ? ' deep' : ''}${f.k === '?' ? ' unknown' : ''}${f.dead ? ' dead' : ''}${f.br ? ' br' : ''}` });
        if (f.k === '?') el.append(h('span', {}, '?')); else el.append(ic(NET_IC[f.k] || 'help'));
        el.append(h('small', {}, String(i + 1)));
        return el;
      }));
    }
    function draw(st) {
      drawCtl(st);
      drawHandouts(st.handouts);
      drawNet(st.netrun);
      const F = st.fight;
      const s = JSON.stringify({ ...st, ctl: undefined });
      if (s === sig) return;
      sig = s;
      app.classList.toggle('fight', !!F);
      if (!F) {
        cardEls.clear();
        put(head, h('h1', {}, st.campaign || 'Tablescape'));
        put(row, ...(st.party || []).map((p) => card({ ...p, pc: true, known: true }, true)));
        if (!(st.party || []).length) put(row, h('p', { class: 'pl-empty' }, st.campaign ? 'The party shows here (players on the campaign page).' : 'Waiting for the GM …'));
        return;
      }
      put(head, h('div', { class: 'round' }, h('small', {}, 'Round'), h('b', {}, F.round != null ? String(F.round) : '–')));
      // FLIP: where each card was, then where it goes, then it slides there
      const before = new Map([...cardEls].map(([k, el]) => [k, el.getBoundingClientRect()]));
      const keep = new Map();
      const els = F.cards.map((c, i) => {
        const sigC = JSON.stringify(c);
        let el = cardEls.get(c.key);
        if (!el || el.dataset.sig !== sigC) { const n = card(c, false); if (el) n.dataset.was = '1'; el = n; el.dataset.sig = sigC; }
        el.classList.toggle('cur', !!c.cur);
        el.classList.toggle('next', i === 1);
        el.style.setProperty('--i', i);
        keep.set(c.key, el);
        return el;
      });
      put(row, els);
      cardEls.clear(); for (const [k, el] of keep) cardEls.set(k, el);
      for (const [k, el] of keep) {
        const a = before.get(k);
        if (!a) { el.animate([{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'ease-out' }); continue; }
        const b = el.getBoundingClientRect();
        const dx = a.left - b.left; const dy = a.top - b.top;
        if (Math.abs(dx) + Math.abs(dy) < 1 && Math.abs(a.width - b.width) < 1) continue;
        el.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${a.width / b.width})`, transformOrigin: 'top left' }, { transform: 'none', transformOrigin: 'top left' }], { duration: 650, easing: 'cubic-bezier(.2,.8,.2,1)' });
      }
      if (!F.cards.length) put(row, h('p', { class: 'pl-empty' }, 'The fight goes on …'));
    }
    return { draw, resize: () => Ctl.fit() };
  }

  // ---------------------------------------------------------------- Prototype 2: the controller
  const DIR8 = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']; // clockwise from the top of the TV
  const WHY = { off: 'The GM has not switched on moving by phone yet', noMap: 'Nothing is on the table yet', noToken: 'Your token is not on this map', paused: 'Paused by the GM', hex: 'Hex grids come later' };
  const norm = (a) => ((a % 360) + 360) % 360;
  // the stick: push from the middle, the direction snaps to one of eight; let go to act
  //   o.onAim(deg | null) while it moves (deg: 0 = up on the phone, clockwise), o.onRelease(deg | null)
  function Stick(o) {
    const knob = h('div', { class: 'knob' });
    const el = h('div', { class: 'stick' }, h('div', { class: 'stick-ring' }, ...DIR8.map((d, i) => h('i', { class: 'stick-tick', style: `--a:${i * 45}deg` }))), knob);
    let pid = null; let R = 0; let cx = 0; let cy = 0; let cur = null; let raw = 0; let keep = 0;
    const set = (deg) => { if (deg === cur) return; cur = deg; for (const t of el.querySelectorAll('.stick-tick')) t.classList.toggle('on', deg != null && Number(t.style.getPropertyValue('--a').replace('deg', '')) === deg); o.onAim(deg); };
    const place = (dx, dy) => { knob.style.transform = `translate(${dx}px, ${dy}px)`; };
    const move = (e) => {
      if (e.pointerId !== pid) return;
      const dx = e.clientX - cx; const dy = e.clientY - cy; const r = Math.hypot(dx, dy);
      const k = r > R ? R / r : 1; place(dx * k, dy * k);
      // UI audit VE7: a thumb resting on the edge between two directions flickered between them (and each flicker was
      // a new aim on the TV). A direction is now left only 8° past its edge, and the middle only below 26 % once aiming.
      if (r < R * (cur == null ? 0.32 : 0.26)) { set(null); return; }
      raw = norm(Math.atan2(dx, -dy) * 180 / Math.PI);
      let deg = norm(Math.round(raw / 45) * 45);
      if (cur != null && deg !== cur && Math.abs(norm(raw - cur + 180) - 180) < 30.5) deg = cur;
      set(deg);
    };
    const drop = () => {
      pid = null; clearInterval(keep); keep = 0;
      if (heldStick === api) heldStick = null;
      el.classList.remove('live'); place(0, 0);
    };
    const end = (e) => {
      if (pid == null || (e && e.pointerId !== pid)) return;
      drop();
      const was = cur; cur = null; for (const t of el.querySelectorAll('.stick-tick')) t.classList.remove('on');
      o.onRelease(was, raw);
    };
    // UI audit VE5: the phone took the touch away (a call, a swipe from the screen's edge, a lost line): nobody let go,
    // so there is no step: the aim goes, the knob goes back. (It was handled like a finger lifted: the token walked.)
    const abort = (e) => {
      if (pid == null || (e && e.pointerId != null && e.pointerId !== pid)) return;
      drop();
      set(null);
    };
    el.addEventListener('pointerdown', (e) => {
      if (pid != null && !el.hasPointerCapture(pid)) abort(); // (PH3: a hold whose touch is gone)
      if (pid != null || el.classList.contains('off')) return;
      e.preventDefault(); pid = e.pointerId; heldStick = api;
      try { el.setPointerCapture(pid); } catch {}
      const b = el.getBoundingClientRect(); cx = b.left + b.width / 2; cy = b.top + b.height / 2; R = b.width / 2 - knob.offsetWidth / 2 - 26; // (the knob stops short of the rim: the direction marks stay in view)
      el.classList.add('live');
      // (bug hunt PH3, 30 Nov 2026: the screen was replaced under the thumb (moving switched off): no pointerup ever
      // comes for a stick that is off the page. It stayed held for good, dead when it came back, its arrow on the TV)
      clearInterval(keep); keep = setInterval(() => { if (!el.isConnected) { abort(); return; } if (cur != null) o.onAim(cur); }, 1500); // (the TV forgets an aim it hasn't heard of for a while)
      move(e);
    });
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    for (const ev of ['pointercancel', 'lostpointercapture']) el.addEventListener(ev, abort); // (after a pointerup the capture goes too: nothing is held by then)
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    const api = { el, abort: () => abort(), get busy() { return pid != null; } };
    return api;
  }
  function Controller(root, bagApi = null) { // (bagApi: the Party bag's list and show(x), for its tab)
    let C = null; let me = null;
    let errAt = 0; let restT = 0; let turnKey = null;
    let seat = ls.get(KEYS.seat) == null ? null : Number(ls.get(KEYS.seat)); // where the TV's top edge is from this seat (deg on the phone)
    // (Prototype 8: the phone never buzzes. UI audit VE2: no answer at all says so too: a step that went nowhere said nothing)
    const fail = (r) => { if (Date.now() - errAt < 1400) return; const t = !r ? 'Tablescape didn\'t answer' : r.error; if (t) { errAt = Date.now(); toast(t); } };
    // (UI audit VE7: when this phone said it, by its own clock and never the same twice: the PC drops an aim that is older than a step)
    let lastN = 0; const stamp = () => { lastN = Math.max(lastN + 1, Date.now()); return lastN; };
    const face = (c, cls) => (c.face ? h('img', { class: cls, src: faceSrc(c.face), alt: '', draggable: false, onerror: (e) => e.target.replaceWith(initial(c.name, cls)) }) : initial(c.name, cls));
    const dirOf = (deg) => DIR8[norm(deg - (seat || 0)) / 45];

    // ----- who are you?
    let pickSig = '';
    function pick(chars) {
      // (UI audit VE12: drawn anew only when the list changed: every state rebuilt the cards under the finger)
      const sig = JSON.stringify([chars, !!(C && C.on)]);
      if (root.classList.contains('pick') && sig === pickSig) return;
      pickSig = sig;
      root.className = 'ctl pick';
      put(root, h('h2', {}, 'Who are you?'),
        h('p', { class: 'muted' }, !chars.length ? 'The party shows here once the GM has players on the campaign page.' : C && C.on ? 'Your token on the table follows this phone.' : 'Handouts the GM sends you show up on this phone.'),
        h('div', { class: 'pick-grid' }, ...chars.map((c) => h('button', { class: `pick-card ${c.taken ? 'taken' : ''}`, style: c.color ? `--pcc:${c.color}` : '', onclick: async () => {
          if (c.taken) { toast(`${c.name} is already on ${c.taken}`); return; }
          const r = await act('pick', { name: c.name }).catch(() => null); if (!r || r.ok === false) fail(r);
        } }, h('div', { class: 'frame' }, face(c, 'pic')), h('b', {}, c.name), c.taken ? h('small', {}, `on ${c.taken}`) : null))));
    }

    // ----- where do you sit? the TV's top edge glows; push the stick toward it
    let calibrating = false;
    function calibrate() {
      calibrating = true;
      root.className = 'ctl calib';
      act('calib', { on: true }).catch(() => null);
      // a long side gives 0 or 180, an end 90 or 270; a corner seat its diagonal (only when clearly pushed that way)
      const stick = Stick({ onAim: () => {}, onRelease: (deg, raw) => { if (deg == null) return; const q = norm(Math.round(raw / 90) * 90); done(Math.abs(norm(raw - q + 180) - 180) <= 30 ? q : deg); } });
      const done = (deg) => {
        seat = deg; ls.set(KEYS.seat, String(seat)); calibrating = false;
        act('calib', { on: false }).catch(() => null);
        toast('Seat set: up on the phone is away from you on the table');
        if (C) draw(C, true);
      };
      // UI audit VE8: with a seat already set the button leaves it as it is ("Skip" set it back to the far side)
      const cancel = () => { calibrating = false; act('calib', { on: false }).catch(() => null); if (C) draw(C, true); };
      put(root, h('h2', {}, 'Where do you sit?'),
        h('p', { class: 'muted' }, 'The top edge of the TV is glowing. Push the stick toward that edge and let go.'),
        stick.el,
        seat == null ? h('button', { class: 'pbtn', onclick: () => done(0) }, h('span', {}, 'Skip (it is away from me)')) : h('button', { class: 'pbtn', onclick: cancel }, h('span', {}, 'Cancel')));
    }

    // ----- the drive (Glinn, 12 Dec 2026, the phone in a fight round 2: notes/phone-fight-2.md)
    //   the avatar and name, the token's conditions as chips, the status line; the round stick with four corners round it
    //   (End turn, Aim, Cursor, Ping; left-handed: the columns swapped); Undo and Move under it while a ghost is out;
    //   three tabs at the edge pull a panel out: Character, Party bag, "…". Cursor and Aim turn the stick into a touchpad.
    let stick = null; let centre = null; let status = null; let who = null; let chips = null; let sq = null; let cell = null; let wedges = null;
    let pad = null; let plan = null; let tabs = null; const corner = {};
    let lefty = ls.get(KEYS.lefty) === '1';
    let askT = 0; let asking = false; // End turn: the first tap asks, a second within 3 s ends the turn
    let bagNew = false; let panelOpen = null; // the tab whose panel is out ('char', 'bag', 'more')
    const CORNERS = [['end', 'flag', 'End turn'], ['aim', 'ruler-2', 'Aim'], ['cur', 'pointer', 'Cursor'], ['ping', 'target', 'Ping']];
    const placeOf = (k) => ({ end: lefty ? 'tr' : 'tl', aim: lefty ? 'tl' : 'tr', cur: lefty ? 'br' : 'bl', ping: lefty ? 'bl' : 'br' }[k]);
    const mineF = () => (me && me.fight && me.fight.mine ? me.fight : null);
    const curMode = () => (me && me.cursor ? me.cursor.mode : null);
    // (O2/O3: one run per tap, and a word when Tablescape doesn't answer)
    const once = async (btn, on) => {
      if (btn.dataset.busy) return null;
      btn.dataset.busy = '1';
      try { const r = await Promise.resolve().then(on).catch(() => null); if (!r) toast("Tablescape didn't answer"); else if (r.ok === false) fail(r); return r; } finally { setTimeout(() => { delete btn.dataset.busy; }, 350); }
    };
    const ab = (icn, label, on, cls = '') => h('button', { class: `abtn ${cls}`, onclick: (e) => once(e.currentTarget, on) }, ic(icn), h('span', {}, label));
    function build() {
      who = h('div', { class: 'ctl-who' });
      chips = h('div', { class: 'chips' });
      status = h('div', { class: 'ctl-status' });
      centre = h('div', { class: 'stick-centre' });
      stick = Stick({
        onAim: (deg) => act('aim', { dir: deg == null ? null : dirOf(deg), n: stamp() }).catch(() => null),
        onRelease: async (deg) => {
          if (deg == null) { act('aim', { dir: null, n: stamp() }).catch(() => null); return; }
          if (!me || !me.can) { act('aim', { dir: null, n: stamp() }).catch(() => null); fail({ error: me ? me.error || WHY[me.why] : null }); return; }
          const r = await act('move', { dir: dirOf(deg), n: stamp() }).catch(() => null);
          if (!r || r.ok === false) fail(r);
        },
      });
      stick.el.append(centre);
      pad = Pad();
      wedges = svgOf('<svg class="dr-wedges" aria-hidden="true"></svg>');
      sq = h('div', { class: 'dr-sq' }, wedges, stick.el, pad.el);
      for (const [k, icn, label] of CORNERS) {
        const b = h('button', { class: 'dr-c', dataset: { k }, 'aria-label': label }, ic(icn), h('span', {}, label));
        b.addEventListener('click', () => cornerTap(k, b));
        corner[k] = b; sq.append(b);
      }
      cell = h('div', { class: 'dr-cell' }, sq);
      plan = h('div', { class: 'ctl-plan' });
      tabs = h('div', { class: 'dr-tabs' },
        h('button', { class: 'dr-tab', dataset: { k: 'char' }, 'aria-label': 'Character', onclick: () => togglePanel('char') }, ic('user')),
        h('button', { class: 'dr-tab', dataset: { k: 'bag' }, 'aria-label': 'Party bag', onclick: () => togglePanel('bag') }, ic('backpack'), h('i', { class: 'dr-new', hidden: true })),
        h('button', { class: 'dr-tab', dataset: { k: 'more' }, 'aria-label': 'More', onclick: () => togglePanel('more') }, ic('dots')));
    }

    // ----- the corners: each the square's corner left over by the circle (a gap between); one svg draws all four
    let sqSize = 0;
    function wedgePath(S) {
      const Cc = S / 2; const RG = S * (148 / 340); const A = S * (124 / 340);
      const yA = Cc - Math.sqrt(RG * RG - (Cc - A) ** 2);
      const tA = Math.atan2(yA - Cc, A - Cc); const tB = Math.atan2(A - Cc, yA - Cc);
      const pts = [[0, 0, S * 0.053], [A, 0, S * 0.02], [A, yA, S * 0.02]];
      for (let i = 1; i < 24; i++) { const t = tA + ((tB - tA) * i) / 24; pts.push([Cc + RG * Math.cos(t), Cc + RG * Math.sin(t), 0]); }
      pts.push([yA, A, S * 0.02], [0, A, S * 0.02]);
      let d = '';
      for (let i = 0; i < pts.length; i++) {
        const [x, y, r] = pts[i]; const [px, py] = pts[(i - 1 + pts.length) % pts.length]; const [nx, ny] = pts[(i + 1) % pts.length];
        if (!r) { d += `${d ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)} `; continue; }
        const l1 = Math.hypot(px - x, py - y); const l2 = Math.hypot(nx - x, ny - y);
        const a = [x + ((px - x) / l1) * Math.min(r, l1 / 2), y + ((py - y) / l1) * Math.min(r, l1 / 2)];
        const b = [x + ((nx - x) / l2) * Math.min(r, l2 / 2), y + ((ny - y) / l2) * Math.min(r, l2 / 2)];
        d += `${d ? 'L' : 'M'}${a[0].toFixed(1)},${a[1].toFixed(1)} Q${x.toFixed(1)},${y.toFixed(1)} ${b[0].toFixed(1)},${b[1].toFixed(1)} `;
      }
      return `${d}Z`;
    }
    function drawWedges() {
      const S = sqSize; if (!S) return;
      const tf = { tl: '', tr: `translate(${S},0) scale(-1,1)`, bl: `translate(0,${S}) scale(1,-1)`, br: `translate(${S},${S}) scale(-1,-1)` };
      const d = wedgePath(S);
      wedges.setAttribute('viewBox', `0 0 ${S} ${S}`);
      wedges.innerHTML = CORNERS.map(([k]) => `<g class="dr-w" data-k="${k}" transform="${tf[placeOf(k)]}"><path d="${d}"/></g>`).join('');
      const A = S * (124 / 340);
      for (const [k] of CORNERS) {
        const p = placeOf(k); const b = corner[k];
        // (the icon and its word on the wedge's thick part, toward the square's corner: the content box 0.72 of the corner)
        const q = Math.round(A * 0.28); const pad = `${p[0] === 't' ? 0 : q}px ${p[1] === 'l' ? q : 0}px ${p[0] === 't' ? q : 0}px ${p[1] === 'l' ? 0 : q}px`;
        Object.assign(b.style, { width: `${A}px`, height: `${A}px`, left: p[1] === 'l' ? '0px' : `${S - A}px`, top: p[0] === 't' ? '0px' : `${S - A}px`, padding: pad, boxSizing: 'border-box' });
        b.dataset.at = p;
      }
      paintCorners();
    }
    function paintCorners() {
      if (!wedges) return;
      const F = mineF(); const R = (me && me.rules) || {};
      const show = { end: !!(F && F.canEnd), aim: !!(me && me.token), cur: !!(F && me.token), ping: !!(R.pings && me && me.token) };
      if (!show.end && asking) { asking = false; clearTimeout(askT); }
      const lit = { aim: curMode() === 'aim', cur: curMode() === 'cursor', end: asking };
      for (const [k] of CORNERS) {
        const b = corner[k]; const g = wedges.querySelector(`.dr-w[data-k="${k}"]`);
        b.hidden = !show[k]; if (g) g.style.display = show[k] ? '' : 'none';
        b.classList.toggle('lit', !!lit[k] && k !== 'end'); if (g) g.classList.toggle('lit', !!lit[k] && k !== 'end');
        b.setAttribute('aria-pressed', String(!!lit[k]));
      }
      const e = corner.end; const g = wedges.querySelector('.dr-w[data-k="end"]');
      e.classList.toggle('ask', asking); if (g) g.classList.toggle('ask', asking);
      e.lastChild.textContent = asking ? 'End turn?' : 'End turn';
    }
    async function cornerTap(k, b) {
      if (b.hidden) return;
      vib();
      if (k === 'end') {
        if (!asking) { asking = true; paintCorners(); clearTimeout(askT); askT = setTimeout(() => { asking = false; paintCorners(); }, 3000); return; }
        asking = false; clearTimeout(askT); paintCorners();
        await once(b, () => act('end'));
        return;
      }
      if (k === 'ping') { await once(b, () => act('point')); return; }
      const want = k === 'aim' ? 'aim' : 'cursor';
      const to = curMode() === want ? null : want;
      if (me) me.cursor = to ? { mode: to, ok: true, pins: 0, text: null } : null; // (lit at once; the state follows)
      paintCorners(); showPad();
      const r = await once(b, () => act('cursor', { mode: to }));
      if ((!r || r.ok === false) && me) { me.cursor = null; paintCorners(); showPad(); }
    }

    // ----- the touchpad: Cursor and Aim. A slide moves the cursor on the table by as much (turned by the seat, as the
    // stick is), sent about 20 times a second; lift and slide again to go on. A tap (no slide) pins the way (Cursor).
    function Pad() {
      const dot = h('div', { class: 'pad-dot', hidden: true });
      const NS = 'http://www.w3.org/2000/svg';
      const trail = document.createElementNS(NS, 'svg'); trail.setAttribute('class', 'pad-trail');
      const line = document.createElementNS(NS, 'polyline'); trail.append(line);
      const pill = h('div', { class: 'pad-pill' });
      const el = h('div', { class: 'stick pad', hidden: true }, trail, dot, pill);
      let pid = null; let last = null; let t0 = 0; let moved = 0; let acc = [0, 0]; let sendT = 0; let lastSend = 0; let pts = [];
      const send = (end) => {
        clearTimeout(sendT); sendT = 0;
        const [dx, dy] = acc; acc = [0, 0];
        if (!end && !dx && !dy) return;
        lastSend = Date.now();
        act('slide', { dx: Math.round(dx * 1000) / 1000, dy: Math.round(dy * 1000) / 1000, end: !!end, n: stamp() }).catch(() => null);
      };
      const drawTrail = () => {
        const b = el.getBoundingClientRect();
        line.setAttribute('points', pts.map((p) => `${(p.x - b.left).toFixed(1)},${(p.y - b.top).toFixed(1)}`).join(' '));
      };
      el.addEventListener('pointerdown', (e) => {
        if (pid != null) return;
        e.preventDefault(); pid = e.pointerId;
        try { el.setPointerCapture(pid); } catch {}
        last = { x: e.clientX, y: e.clientY, t: performance.now() }; t0 = last.t; moved = 0; pts = [{ x: e.clientX, y: e.clientY }];
        const b = el.getBoundingClientRect();
        dot.hidden = false; dot.style.left = `${e.clientX - b.left}px`; dot.style.top = `${e.clientY - b.top}px`;
        el.classList.add('live'); drawTrail();
      });
      el.addEventListener('pointermove', (e) => {
        if (e.pointerId !== pid || !last) return;
        const now = performance.now();
        const px = e.clientX - last.x; const py = e.clientY - last.y; const len = Math.hypot(px, py);
        if (!len) return;
        const v = len / Math.max(1, now - last.t);
        const k = (1 / 26) * (v > 0.7 ? 1 + Math.min(1.6, (v - 0.7) * 1.4) : 1); // (squares a pixel; a quick slide goes further)
        const a = (-(seat || 0) * Math.PI) / 180; // (turned by the seat: the phone's up is away from the player on the table)
        acc[0] += (px * Math.cos(a) - py * Math.sin(a)) * k; acc[1] += (px * Math.sin(a) + py * Math.cos(a)) * k;
        moved += len; last = { x: e.clientX, y: e.clientY, t: now };
        const b = el.getBoundingClientRect();
        dot.style.left = `${Math.min(b.width, Math.max(0, e.clientX - b.left))}px`; dot.style.top = `${Math.min(b.height, Math.max(0, e.clientY - b.top))}px`;
        pts.push({ x: e.clientX, y: e.clientY }); if (pts.length > 10) pts.shift();
        drawTrail();
        if (!sendT) sendT = setTimeout(() => send(false), Math.max(0, 50 - (Date.now() - lastSend)));
      });
      const up = (e, cancel) => {
        if (e.pointerId !== pid) return;
        pid = null; el.classList.remove('live'); dot.hidden = true; pts = []; drawTrail();
        const tap = !cancel && moved < 9 && performance.now() - t0 < 400;
        if (tap) { acc = [0, 0]; clearTimeout(sendT); sendT = 0; if (curMode() === 'cursor') act('pin', {}).then((r) => { if (!r || r.ok === false) fail(r); }).catch(() => null); return; }
        send(true);
      };
      el.addEventListener('pointerup', (e) => up(e, false));
      el.addEventListener('pointercancel', (e) => up(e, true));
      el.addEventListener('contextmenu', (e) => e.preventDefault());
      return { el, pill };
    }
    function showPad() {
      if (!pad) return;
      const mode = curMode();
      if (mode && stick.busy) stick.abort();
      pad.el.hidden = !mode; stick.el.hidden = !!mode;
      const F = mineF(); const unit = (me && me.rules && me.rules.unit) || 'ft';
      if (mode === 'aim') {
        const t = (me.cursor.text || `0 ${unit}`).split(' ');
        pad.pill.className = 'pad-pill'; put(pad.pill, h('b', {}, t[0]), h('small', {}, t.slice(1).join(' ')));
      } else if (mode && F) {
        pad.pill.className = `pad-pill ${!me.cursor.ok ? 'no' : F.total > 2 * F.speed ? 'over' : F.total > F.speed ? 'past' : ''}`;
        put(pad.pill, h('b', {}, String(F.total || 0)), h('small', {}, `/ ${F.speed} ${unit}`));
      } else put(pad.pill);
      pad.el.classList.toggle('aim', mode === 'aim');
    }

    function drawCentre() {
      if (!me) return;
      clearTimeout(restT); restT = 0;
      if (me.fight && me.fight.mine) {
        // (Glinn, 12 Dec 2026) no limits, a count: this turn's feet, walked and the ghost's path, against the card's speed;
        // amber past the speed, red past twice that (5 Dec 2026: the unit, 'ft' or 'm', travels with the state)
        const R = me.rules || {}; const F = me.fight;
        put(centre, h('b', {}, String(F.total || 0)), h('small', {}, `/ ${F.speed} ${R.unit || 'ft'}`));
        centre.className = `stick-centre fight count ${F.total > 2 * F.speed ? 'over' : F.total > F.speed ? 'past' : ''}`;
        return;
      }
      centre.className = `stick-centre ${me.can ? 'go' : 'no'}`;
      put(centre, ic(me.can ? 'walk' : me.why === 'paused' ? 'player-pause' : me.why === 'turn' ? 'hourglass' : 'hand-stop'));
    }
    function statusText() {
      if (!me.token) return WHY.noToken;
      if (me.why === 'turn' && me.fight) return me.fight.next ? 'You\'re next' : `${me.fight.who}'s turn · wait`; // (12 Dec 2026: "You're next", the hidden ones of the turn order left out)
      if (me.why && WHY[me.why]) return WHY[me.why];
      if (me.fight && me.fight.mine) return me.fight.stop || (me.cursor && me.cursor.mode === 'cursor' && !me.cursor.ok ? 'No way there' : 'Your turn'); // (12 Dec 2026: "Torvin stands there: walk on")
      if (me.cursor && me.cursor.mode === 'aim') return 'Aim';
      return me.can ? 'Push the stick, let go: one square' : me.error || '…';
    }

    // ----- the conditions on the token, as chips in one row ("+N" for those that do not fit)
    const COND_LOOK = { Blinded: ['eye-off', '#9bb0c4'], Charmed: ['heart', '#ff8fc8'], Concentrating: ['brain', '#b69cff'], Deafened: ['volume-off', '#9bb0c4'], Exhausted: ['hourglass', '#c9a27a'],
      Frightened: ['ghost', '#c7a6ff'], Grappled: ['hand-grab', '#d9b27a'], Grabbed: ['hand-grab', '#d9b27a'], Incapacitated: ['circle-off', '#a8a39a'], Invisible: ['eye-off', '#a8d8ff'], Hidden: ['eye-off', '#9bb0c4'],
      Paralyzed: ['bolt', '#ffd36a'], Petrified: ['mountain', '#b5aea0'], Poisoned: ['biohazard', '#8fd16a'], Sickened: ['biohazard', '#8fd16a'], Prone: ['arrow-bar-to-down', '#d9b27a'], Rage: ['flame', '#ff7a4d'],
      Restrained: ['link', '#d9b27a'], Immobilized: ['lock', '#d9b27a'], Stunned: ['stars', '#ffd36a'], Unconscious: ['moon', '#8fa6c9'], Dying: ['heart-broken', '#ff6b5e'], Wounded: ['heart-broken', '#ff8a7a'],
      Doomed: ['skull', '#c7a6ff'], Drained: ['droplet', '#ff8a7a'], Clumsy: ['hand-stop', '#d9b27a'], Enfeebled: ['trending-down', '#c9a27a'], Stupefied: ['brain', '#b69cff'], Confused: ['spiral', '#c7a6ff'],
      Controlled: ['user-check', '#c7a6ff'], Dazzled: ['sun', '#ffd36a'], Concealed: ['cloud-fog', '#9bb0c4'], Fascinated: ['sparkles', '#ffd36a'], Fatigued: ['hourglass', '#c9a27a'], Fleeing: ['run', '#ffb347'],
      'Off-Guard': ['shield', '#ff8a7a'], 'Persistent Damage': ['flame', '#ff7a4d'], Quickened: ['bolt', '#7fe3a0'], Slowed: ['clock', '#9bb0c4'] };
    const condLook = (c) => COND_LOOK[String(c).replace(/ \d+$/, '')] || ['circle', '#a8a39a'];
    const chip = (c) => { const [icn, col] = condLook(c); return h('span', { class: 'chip', style: `--cc:${col}` }, ic(icn), c); };
    let chipSig = '';
    function drawChips() {
      const list = (me && me.conds) || [];
      const sig = JSON.stringify([list, chips.clientWidth]);
      if (sig === chipSig) return;
      chipSig = sig;
      chips.hidden = !list.length;
      for (let n = list.length; n >= 0; n--) {
        put(chips, list.slice(0, n).map(chip), n < list.length ? h('span', { class: 'chip more' }, `+${list.length - n}`) : null);
        if (chips.scrollWidth <= chips.clientWidth + 1) break;
      }
    }

    // ----- the tabs and their panel: out from the edge over the screen; a tap outside (or Back) closes it
    let panelEl = null; let veilEl = null; let closePanelFn = null; let panelSig = '';
    const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
    function togglePanel(k) {
      vib();
      if (panelOpen === k) { closePanel(); return; }
      if (k === 'bag') bagNew = false;
      if (panelOpen) { panelOpen = k; panelSig = ''; fillPanel(); paintTabs(); return; }
      panelOpen = k;
      veilEl = h('div', { class: 'dr-veil' });
      panelEl = h('div', { class: 'dr-panel', role: 'dialog' });
      veilEl.addEventListener('click', () => closePanel());
      document.body.append(veilEl, panelEl);
      closePanelFn = layer(() => {
        const p = panelEl; const v = veilEl; panelEl = null; veilEl = null; panelOpen = null; panelSig = ''; closePanelFn = null;
        document.body.classList.remove('dr-open'); paintTabs();
        const gone = () => { p.remove(); v.remove(); };
        if (calm()) gone(); else setTimeout(gone, 240);
      });
      panelSig = ''; fillPanel();
      void panelEl.offsetWidth;
      document.body.classList.add('dr-open');
      paintTabs();
    }
    function closePanel() { if (closePanelFn) closePanelFn(); }
    function paintTabs() {
      if (!tabs) return;
      for (const b of tabs.children) { b.classList.toggle('on', b.dataset.k === panelOpen); b.setAttribute('aria-expanded', String(b.dataset.k === panelOpen)); }
      const dot = tabs.querySelector('.dr-new'); if (dot) dot.hidden = !bagNew;
    }
    const prow = (icn, label, on, extra = null, cls = '') => h('button', { class: `prow ${cls}`, onclick: (e) => { vib(); return on(e); } }, typeof icn === 'string' ? ic(icn) : icn, h('span', {}, label), extra);
    const swEl = (on) => h('i', { class: `sw ${on ? 'on' : ''}`, role: 'switch', 'aria-checked': String(!!on) });
    function fillPanel() {
      if (!panelEl || !me) return;
      const list = bagApi ? bagApi.list() : [];
      const sig = JSON.stringify([panelOpen, me.name, me.look, me.token && me.token.id, me.conds, me.condList, panelOpen === 'bag' ? list.map((x) => [x.url || x.id, x.mine, x.text && x.text.title]) : 0, lefty, wantAwake()]);
      if (sig === panelSig) return;
      panelSig = sig;
      panelEl.dataset.k = panelOpen;
      if (panelOpen === 'char') {
        const L = me.look;
        const lookIc = L && L.pic ? h('img', { class: 'look-pic', src: faceSrc(L.pic), alt: '', draggable: false, onerror: (e) => e.target.replaceWith(ic('swords')) }) : 'swords';
        const on = new Set((me.conds || []).map((c) => String(c).replace(/ \d+$/, '')));
        put(panelEl, h('h2', {}, me.name),
          L ? prow(lookIc, 'Fight picture', (e) => once(e.currentTarget, () => act('look')), swEl(L.on), 'look') : null,
          me.token ? prow('rotate-clockwise', 'Turn token', (e) => once(e.currentTarget, () => act('turn')), null, 'turn') : null,
          me.condList && me.condList.length && me.token ? h('div', { class: 'lbl' }, 'Conditions') : null,
          me.condList && me.condList.length && me.token ? h('div', { class: 'ctoggles' }, ...me.condList.map((c) => {
            const [icn, col] = condLook(c);
            return h('button', { class: `ctog ${on.has(c) ? 'on' : ''}`, style: `--cc:${col}`, 'aria-pressed': String(on.has(c)), dataset: { c }, onclick: (e) => { vib(); e.currentTarget.classList.toggle('on'); return once(e.currentTarget, () => act('cond', { name: c, on: !on.has(c) })); } }, ic(icn), c);
          })) : null,
          prow('users', 'Change character', async () => { closePanel(); said(await act('unpick').catch(() => null)); }, null, 'quiet'));
      } else if (panelOpen === 'bag') {
        put(panelEl, h('h2', {}, 'Party bag'),
          list.length ? h('div', { class: 'bag' }, ...list.map((x, i) => h('button', { class: `ho-tile${x.text ? ' ho-tile-text' : ''}`, 'aria-label': `Handout ${i + 1}`, dataset: { url: x.url || x.id }, onclick: () => { closePanel(); bagApi.show(x); } },
            x.text ? h('span', { class: `ho-tt look-${x.look || 'holo'}` }, ic('file-text'), h('b', {}, x.text.title || 'Text')) : h('img', { src: faceSrc(x.url), alt: '', draggable: false }), x.mine ? h('span', { class: 'ho-mine' }, 'Yours') : null)))
            : h('p', { class: 'muted' }, 'Empty'));
      } else {
        let armed = false;
        const leave = prow('logout', 'Leave', async (e) => {
          if (!armed) { armed = true; e.currentTarget.querySelector('span').textContent = 'Tap again to leave'; return; }
          closePanel(); await act('leave').catch(() => null); unpaired();
        }, null, 'leave');
        put(panelEl, h('h2', {}, 'Settings'),
          prow('compass', 'Seat', () => { closePanel(); calibrate(); }, null, 'seat'),
          prow('hand-move', 'Left-handed', () => { lefty = !lefty; ls.set(KEYS.lefty, lefty ? '1' : null); layout(true); panelSig = ''; fillPanel(); }, swEl(lefty), 'lefty'),
          prow('sun', 'Keep the screen on', () => { const on = !wantAwake(); ls.set(KEYS.awake, on ? '1' : '0'); awake(on); panelSig = ''; fillPanel(); }, swEl(wantAwake()), 'awake'),
          document.fullscreenEnabled ? prow('maximize', 'Full screen', () => { closePanel(); document.documentElement.requestFullscreen().catch(() => {}); }) : null,
          leave);
      }
    }

    // ----- the layout: the square as big as it may be (beside the rest when the phone is held sideways); the tabs never on it
    let laySig = '';
    function layout(force) {
      if (!sq || !sq.isConnected) return;
      const W = root.clientWidth; const H = root.clientHeight;
      const land = W > H * 1.15;
      root.classList.toggle('land', land); root.classList.toggle('lefty', lefty);
      document.body.classList.toggle('dr-lefty', lefty);
      const cs = getComputedStyle(root);
      let S;
      if (land) S = Math.min(H - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom), W * 0.6);
      else {
        cell.classList.remove('top');
        const r = cell.getBoundingClientRect(); const t = tabs.getBoundingClientRect();
        S = Math.min(r.width, r.height);
        const bottom = r.top + (r.height + S) / 2;
        if (t.height && bottom > t.top - 4 && t.top - 4 - r.top >= 200) { S = Math.min(S, t.top - 4 - r.top); cell.classList.add('top'); }
      }
      S = Math.max(160, Math.floor(S));
      root.style.setProperty('--sq', `${S}px`);
      const sig = `${S}|${lefty}`;
      if (sig !== laySig || force) {
        laySig = sig; sqSize = S;
        const st = S * (280 / 340); const off = S * (30 / 340);
        for (const el of [stick.el, pad.el]) { el.style.setProperty('--pad', `${st}px`); Object.assign(el.style, { left: `${off}px`, top: `${off}px` }); }
        drawWedges();
      }
      drawChips();
    }
    function fit() { if (stick && !stick.busy) layout(); }

    let whoSig = ''; let planSig = '';
    function draw(ctl, force) {
      C = ctl;
      // O1 (open point): the seat set-up ends when it can't go on (moving by phone switched off, the character let go):
      // the flag stayed on and every later state was ignored, so the phone kept a stale screen until reloaded
      if (calibrating && (!C.me || !C.on)) { calibrating = false; act('calib', { on: false }).catch(() => null); }
      if (!C.me || !C.on || C.closed) closePanel();
      // UI audit VE1: no campaign open on the PC: wait, and stay who you are
      if (C.closed) {
        me = null;
        root.className = 'ctl wait';
        put(root, h('div', { class: 'msg' }, h('h2', {}, C.mine || 'Tablescape'), h('p', { class: 'muted' }, 'Waiting for the GM to open the campaign …')));
        return;
      }
      // (Beta 3.7) who you are comes first, also at a table with miniatures (moving by phone off): the DM's handouts
      // for single players find the right phone. Then the phone just says who it is.
      if (!C.me) { me = null; pick(C.chars || []); return; }
      if (!C.on) {
        me = C.me;
        root.className = 'ctl wait idle';
        root.style.setProperty('--pcc', me.color || 'var(--torch)');
        put(root, h('div', { class: 'msg' }, h('div', { class: 'ctl-face idle-face', style: me.color ? `--pcc:${me.color}` : '' }, face(me, 'pic')), h('h2', {}, me.name), h('p', { class: 'muted' }, 'Handouts the GM sends you show up on this phone.')));
        return;
      }
      if (calibrating && !force) return;
      if (seat == null) { calibrate(); return; }
      if (!stick) build();
      if (who.parentNode !== root) { root.className = 'ctl drive'; put(root, who, status, cell, plan, tabs); turnKey = null; laySig = ''; }
      me = C.me;
      root.classList.toggle('can', !!me.can);
      // (UI audit VE12: the picture and the buttons are built anew only when they change)
      const ws = JSON.stringify([me.name, me.color, me.face]);
      if (ws !== whoSig) { whoSig = ws; chipSig = ''; put(who, h('div', { class: 'ctl-face', style: me.color ? `--pcc:${me.color}` : '' }, face(me, 'pic')), h('div', { class: 'ctl-names' }, h('b', {}, me.name), chips)); }
      status.textContent = statusText();
      status.className = `ctl-status ${me.fight && me.fight.mine && (me.fight.stop || (me.cursor && !me.cursor.ok)) ? 'block' : me.fight && me.fight.next ? 'next' : me.can ? 'ok' : me.why || ''}`;
      stick.el.classList.toggle('off', !me.token);
      drawCentre();
      // (Glinn, 12 Dec 2026) in a fight, while a ghost is out (or pins): Undo and a big Move (grey where it may not stop, or no way)
      const F = mineF();
      const cur = me.cursor; const noWay = !!(cur && cur.mode === 'cursor' && !cur.ok);
      const ps = JSON.stringify(F ? [F.ghost, !!F.stop, noWay, cur ? cur.pins : 0] : null);
      if (ps !== planSig) {
        planSig = ps;
        put(plan, F && (F.ghost || (cur && cur.pins)) ? [ab('arrow-back-up', 'Undo', () => act('undo'), 'undo'), ab('walk', 'Move', () => act('go'), `move ${F.stop || noWay ? 'off' : ''}`)] : null);
      }
      paintCorners(); showPad(); paintTabs(); fillPanel();
      layout();
      // Prototype 6: your turn: the edge of the screen pulses in your colour for as long as it lasts; when it starts,
      // the phone says so in large letters for a moment (Prototype 8: no buzz; no pulse while the whole group moves)
      const mine = !!(me.fight && me.fight.mine);
      root.classList.toggle('my-turn', mine);
      root.style.setProperty('--pcc', me.color || 'var(--torch)');
      document.body.style.setProperty('--pcc', me.color || 'var(--torch)');
      const key = mine ? me.fight.key : null;
      if (key && key !== turnKey) {
        const b = h('div', { class: 'turn-banner' }, h('b', {}, 'Your turn'), h('span', {}, `${me.fight.speed} ${(me.rules || {}).unit || 'ft'}`));
        root.append(b); setTimeout(() => b.remove(), 2300);
      }
      turnKey = key;
    }
    return { draw, fit, bag: (fresh) => { if (fresh && panelOpen !== 'bag') bagNew = true; paintTabs(); fillPanel(); } };
  }

  boot();
})();
