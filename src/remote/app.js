// Tablescape on a phone or tablet (Beta 4.1), served by Tablescape itself on the home network (src/remote.js).
//   DM       a Stream Deck arranged at the PC: the turn order on top (tap it: next turn; the one before: back), a grid
//            of buttons below, pages up and down at the side. On a phone held upright the grid turns with it.
//   players  the player screen (a tablet, or a window on another screen of the PC): the party; in a fight the turn
//            order as cards with pictures, whose turn it is big in front; enemies stay "??" until the GM shows them.
//   pairing  the QR code carries a key (#k=…, one for the DM, one for the players); this device then keeps a token
//            (#t=…, so an icon on the home screen keeps the connection)
'use strict';

(() => {
  const KEYS = { token: 'ts.remote.token', id: 'ts.remote.id', page: 'ts.remote.deckpage', awake: 'ts.remote.awake', seat: 'ts.remote.seat', seatAt: 'ts.remote.seatAt', role: 'ts.remote.role', rules: 'ts.remote.rules', lefty: 'ts.remote.lefty', bagSeen: 'ts.remote.bagSeen', lockHint: 'ts.remote.lockHint', textSize: 'ts.remote.textsize' };
  const ls = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, String(v)); } catch {} },
  };
  const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(16).padStart(2, '0')).join('');
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const FREE = new Set(['lights', 'mood', 'volume']); // these work while no campaign is open on the PC
  const freeKey = (kind, ref) => FREE.has(kind) || (kind === 'do' && (ref === 'sp-toggle' || ref === 'sp-next')); // (audit YN31.3: Spotify's play and next too, as its moods)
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
  let toastT = 0; let toastOutT = 0;
  // (audit YM18) one short motion for everything that opens over the page: in 0.2 s, out 0.15 s (then it goes)
  // (audit YN32.4 asked the same of sheets and toasts: they go this one way, a sheet sliding down as it fades)
  const calmNow = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const leave = (el) => { if (calmNow() || !el.isConnected) { el.remove(); return; } el.classList.add('closing'); setTimeout(() => el.remove(), 150); };
  const toastOut = () => { clearTimeout(toastOutT); if (calmNow()) { toastEl.hidden = true; return; } toastEl.classList.remove('in'); toastEl.classList.add('out'); toastOutT = setTimeout(() => { toastEl.hidden = true; toastEl.classList.remove('out'); }, 150); };
  // o.undo: an Undo button on it (YN5), o.ms: how long it stays
  function toast(t, o = {}) {
    clearTimeout(toastOutT); toastEl.classList.remove('out');
    toastEl.textContent = t; toastEl.hidden = false;
    if (o.undo) toastEl.append(h('button', { class: 'toast-undo', onclick: () => { hideToast(); o.undo(); } }, 'Undo'));
    toastEl.classList.remove('in'); void toastEl.offsetWidth; toastEl.classList.add('in');
    clearTimeout(toastT); toastT = setTimeout(toastOut, o.ms || (o.undo ? 5000 : 2800));
  }
  function hideToast() { clearTimeout(toastT); toastOut(); } // (audit YN32.4: Undo tapped, the word fades out too)
  function showMsg(text, retry = false) {
    app.className = 'msg-mode';
    put(app, h('div', { class: 'msg' }, h('img', { class: 'logo', src: '/icon.png', alt: '' }), h('h2', {}, 'Tablescape'), h('p', {}, text),
      retry ? h('button', { class: 'pbtn primary', onclick: () => location.reload() }, ic('refresh'), 'Try again') : null));
  }

  // ---------------------------------------------------------------- Back closes what is open
  // UI audit VE13: a sheet, the menu, a handout: the phone's Back button closes it (it left the page). Each one that
  // opens is a step in the browser's history; closed by its own button, its step goes with it.
  // (audit YM15) closed with true, a step hands its place in the history to the one that opens right after it (a panel's
  // Seat or a bag tile): a step back and a new one at once let the history slip one step lower each time
  const layers = []; let skipPop = 0; let spare = 0;
  // (audit YV18) one guard step under them all: a Back that reaches it says "Back again to leave"; a second Back within
  // 2 s leaves (from a home-screen icon: closes the app); after that the guard is back
  let guarded = false; let guardT = 0;
  function guard() { if (guarded || layers.length || spare) return; try { history.pushState({ ts: 'guard' }, ''); guarded = true; } catch {} }
  function layer(close) {
    guard();
    const L = { close, open: true, pushed: false };
    layers.push(L);
    if (spare > 0) { spare -= 1; L.pushed = true; } else { try { history.pushState({ ts: 1 }, ''); L.pushed = true; } catch {} }
    return (keep) => {
      if (!L.open) return;
      L.open = false;
      const i = layers.indexOf(L); if (i >= 0) layers.splice(i, 1);
      close();
      if (L.pushed) { if (keep === true) spare += 1; else { skipPop += 1; history.back(); } }
    };
  }
  // (audit 25 Dec 2026) each step of the history keeps the address it was made with: after GM deck / Player or Leave, a step
  // back brought the old pass into the address, and the next reload took that one
  function ownAddr() { const want = token ? `#t=${token}` : ''; if (location.hash === want) return; try { history.replaceState(history.state, '', `/${want}`); } catch {} }
  // a join code opened in a tab that already shows this page changes only the part after the #: nothing took it
  window.addEventListener('hashchange', () => { if (/^#k=/.test(location.hash)) location.reload(); });
  // (audit 25 Dec 2026) forgotten on the PC: a handout, the bag, a panel or a sheet stayed open over "Disconnected on the PC"
  function closeAll() {
    const all = layers.splice(0).reverse(); if (!all.length) return;
    const n = all.filter((L) => L.pushed).length;
    for (const L of all) if (L.open) { L.open = false; L.close(); }
    if (n) { skipPop += 1; history.go(-n); } // (one jump back: one popstate)
  }
  window.addEventListener('popstate', () => {
    if (/^#k=/.test(location.hash)) return;
    ownAddr();
    if (skipPop > 0) { skipPop -= 1; return; }
    const L = layers.pop();
    if (L) { if (L.open) { L.open = false; L.close(); } return; }
    if (spare > 0) { spare -= 1; return; } // (a step a closed panel handed on: gone now)
    if (guarded && token) { guarded = false; toast('Back again to leave', { ms: 2000 }); clearTimeout(guardT); guardT = setTimeout(guard, 2000); } // (YV18)
  });
  // (audit YM12) a keyboard (a tablet, a laptop): Escape closes what is open on top
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !layers.length) return;
    const L = layers.pop();
    if (L && L.open) { L.open = false; L.close(); if (L.pushed) { skipPop += 1; history.back(); } }
    e.preventDefault();
  });

  // ---------------------------------------------------------------- talking to Tablescape
  let token = null; let role = null; let S = null; let label = ''; let es = null;
  let heldStick = null; // the stick a thumb is on right now (let go of when the line is lost)
  // UI audit VE11: where the code is, said to the one who holds this device (no panel is called "Remote")
  const whereCode = (r = role || ls.get(KEYS.role)) => {
    return r === 'player' ? 'Ask the GM for the join code.' : r === 'dm' ? 'The QR code is in Tablescape: Toolbox → Gamemaster remote.' : 'Players: ask the GM for the join code. The GM\'s own code: Toolbox → Gamemaster remote.';
  };
  // O3 (open point): a request gives up after 6 s (on bad Wi-Fi a key spun for minutes, and the reconnect waited for it)
  let troubleT = 0;
  async function post(url, body) {
    const ctl = new AbortController(); const giveUp = setTimeout(() => ctl.abort(), 6000);
    let r;
    try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', signal: ctl.signal }); } catch (e) {
      // (UI audit VE3: a request that got no answer says the line is down sooner than the quiet does)
      if (token && es) { setConn('wait'); clearTimeout(troubleT); troubleT = setTimeout(() => { if (token && connNow !== 'on') connect(); }, 1200); }
      throw e;
    } finally { clearTimeout(giveUp); }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) unpaired();
    return j;
  }
  const act = (op, arg = {}) => post('/api/do', { t: token, op, arg });
  const said = (r) => { if (!r) toast('Tablescape didn\'t answer'); else if (r.ok === false && r.error) toast(r.error); return r; };
  const faceSrc = (u) => (u ? `${u}?t=${encodeURIComponent(token)}` : null);
  const smallFace = (u) => (u ? `${faceSrc(u)}&w=200&face=1` : null); // (Glinn 25 Dec 2026: a face is loaded small, its see-through edges kept; the whole picture came for one of 24 px)
  const tileSrc = (u) => (u ? `${faceSrc(u)}&w=${Math.min(400, Math.round(110 * (window.devicePixelRatio || 1)))}` : null); // (audit YM11: a Party bag tile loads a small picture; the full one only in the view)
  // (audit YM20, YN12) a pass the phone did not give up itself (the GM's Forget, which Undo can take back for 10 minutes) is
  // kept and asked again every few seconds for those 10 minutes; Undo on the PC brings the phone back on its character by
  // itself. The 10 minutes are kept on the phone, so a reload does not start them again. Only this phone's own
  // Disconnect / Leave (own = true) throws the pass away at once.
  let lostPass = 0; let passT = 0;
  // (audit YV19) the GM deck and the player screen each keep their own pass on this phone: a GM who tries the join code
  // gets the deck back from the menu, without a new scan; back to the deck, the character is let go
  const passKey = (r) => `ts.remote.pass.${r}`;
  const otherPass = () => { const o = role === 'dm' ? 'player' : role === 'player' ? 'dm' : null; const t = o && ls.get(passKey(o)); return t && t !== token ? { role: o, token: t } : null; };
  async function switchRole() {
    const o = otherPass(); if (!o) return;
    // (audit 25 Dec 2026) the other pass first: forgotten on the PC meanwhile, this phone gave up its good one for it and sat on "Disconnected on the PC"
    const p = await Promise.race([fetch('/api/do', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: o.token, op: 'ping' }), cache: 'no-store' }).catch(() => null), new Promise((res) => setTimeout(() => res(null), 3000))]);
    if (p && p.status === 401) { toast(whereCode(o.role)); return; }
    if (role === 'player') { await act('unpick').catch(() => null); }
    if (es) { es.close(); es = null; }
    token = o.token; ls.set(KEYS.token, token); history.replaceState(history.state, '', `/#t=${token}`);
    S = null; showMsg('Connecting to Tablescape …'); connect();
  }
  function unpaired(own = false) {
    if (es) { es.close(); es = null; }
    offNet();
    everOn = false; connNow = 'off'; clearTimeout(lostT); document.body.dataset.conn = 'off';
    clearTimeout(passT); passT = 0;
    if (!lostPass) lostPass = Number(ls.get('ts.remote.gone')) || Date.now();
    if (own || !token || Date.now() - lostPass > 10 * 60e3) {
      if (role && ls.get(passKey(role)) === token) ls.set(passKey(role), null); // (YV19)
      token = null; ls.set(KEYS.token, null); lostPass = 0; ls.set('ts.remote.gone', null);
      history.replaceState(null, '', '/');
      showMsg(own ? 'Disconnected. Scan the join code to come back.' : `This device was disconnected from Tablescape. ${whereCode()}`); // (audit YM28: the player's own Disconnect is no accident)
      return;
    }
    ls.set('ts.remote.gone', lostPass);
    closeAll();
    const t0 = token;
    passT = setTimeout(async () => {
      passT = 0;
      if (token !== t0) return;
      const r = await act('ping').catch(() => null); // (a 401 comes back here through unpaired, which asks once more until the 10 minutes are over)
      if (token !== t0 || !lostPass) return;
      if (r && r.ok) { lostPass = 0; ls.set('ts.remote.gone', null); role = null; showMsg('Connecting to Tablescape …'); connect(); } else if (!r) unpaired();
    }, 4000);
    showMsg(`Disconnected on the PC. ${whereCode()}`);
  }
  // UI audit VE3: 'wait' until the first state; 'lost' when a line that worked went quiet: the page says so
  // ("Reconnecting …"), dims the stick and the keys and takes no taps until Tablescape is heard again
  let everOn = false;
  const chip = h('div', { class: 'conn-chip', role: 'status' }, 'Reconnecting …');
  document.body.append(chip);
  // YN6: lost for 20 s: it says what to check, and a tap reloads the page
  let longT = 0;
  chip.addEventListener('click', () => { if (chip.classList.contains('long')) location.reload(); });
  // (audit YV8.7) a line lost shows only after 1.5 s of real loss: every unlock dimmed everything for a moment
  let connNow = ''; let lostT = 0;
  function setConn(c) {
    if (c === 'on') everOn = true; else if (everOn) c = 'lost';
    connNow = c;
    if (c !== 'lost') { clearTimeout(lostT); lostT = 0; } else if (document.body.dataset.conn !== 'lost') { if (!lostT) lostT = setTimeout(() => { lostT = 0; if (connNow === 'lost') showConn('lost'); }, 1500); return; }
    showConn(c);
  }
  function showConn(c) {
    if (document.body.dataset.conn === c) return;
    document.body.dataset.conn = c;
    if (c === 'lost' && heldStick) heldStick.abort();
    clearTimeout(longT);
    if (c === 'lost') longT = setTimeout(() => { chip.replaceChildren('Tablescape doesn\'t answer: open on the PC? Same Wi-Fi?', ic('refresh')); chip.classList.add('long'); }, 20000);
    else if (chip.classList.contains('long')) { chip.textContent = 'Reconnecting …'; chip.classList.remove('long'); }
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
    es = new EventSource(`/api/events?t=${encodeURIComponent(token)}&v=2`);
    es.addEventListener('ping', () => { heard = Date.now(); });
    es.addEventListener('hello', (e) => {
      heard = Date.now();
      const d = JSON.parse(e.data);
      if (label && d.label && d.label !== label) { location.reload(); return; } // 4.11.5: the PC has a new version: this page too
      label = d.label || '';
      ls.set('ts.remote.gone', null); // (YN12: heard again)
      if (role !== d.role) { role = d.role; ls.set(KEYS.role, role); mount(); }
      if (d.role === 'dm' || d.role === 'player') ls.set(passKey(d.role), token); // (YV19: one pass per role on this phone)
      setConn('on');
    });
    es.onmessage = (e) => { heard = Date.now(); S = JSON.parse(e.data); setRules(S.rules); document.documentElement.dataset.icons = S.icons === 'plain' ? 'plain' : 'own'; setConn('on'); draw(); };
    es.onerror = () => {
      setConn('wait');
      if (es && es.readyState === 2) {
        es = null;
        setTimeout(async () => { const r = await act('ping').catch(() => null); if (token && (!r || r.ok)) setTimeout(connect, r ? 0 : 2500); }, 800);
      }
    };
  }
  // is this pass still good? (asked without post: a pass that is gone is no "Disconnected on the PC" here)
  async function passGood(t) {
    if (!t) return false;
    const p = await Promise.race([fetch('/api/do', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t, op: 'ping' }), cache: 'no-store' }).catch(() => null), new Promise((res) => setTimeout(() => res(null), 6000))]);
    return !!(p && p.ok);
  }
  async function boot() {
    const hp = new URLSearchParams(location.hash.slice(1));
    token = hp.get('t') || ls.get(KEYS.token);
    const key = hp.get('k');
    if (key) {
      showMsg('Connecting to Tablescape …');
      const r = await post('/api/pair', { key, id: devId, kind: tablet ? 'tablet' : 'phone', name: devName }).catch(() => null);
      if (r && r.ok) token = r.token;
      else if (r && r.old && await passGood(token)) { /* (Glinn 25 Dec 2026: an old code, and this device is still connected: it goes on as it was) */ } else { showMsg(r && r.old ? `This code is old. ${whereCode()}` : (r && r.error) || 'Tablescape didn\'t answer. Is this device on the same Wi-Fi as the PC?', !r); return; } // (audit YN32.3: one sentence for whoever holds it)
    }
    if (!token) { showMsg(`This device is not connected to Tablescape. ${whereCode()}`); return; }
    ls.set(KEYS.token, token);
    if (history.state && history.state.ts) guarded = true; // (audit 25 Dec 2026: a reload on the guard step: it is still there. A second one over it, and "Back again" did not leave)
    history.replaceState(guarded ? { ts: 'guard' } : null, '', `/#t=${token}`); // "Add to Home Screen" keeps this address, and with it the connection
    guard(); // (YV18)
    showMsg('Connecting to Tablescape …');
    connect();
    // (audit YM24) no first answer after 8 s: say what to check, with Try again (it keeps trying underneath)
    setTimeout(() => { if (!everOn && token && !lostPass && app.className === 'msg-mode') showMsg('Tablescape didn\'t answer. Same Wi-Fi as the PC? Is Tablescape open?', true); }, 8000);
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
    if (token && !lostPass && (!es || es.readyState === 2 || Date.now() - heard > 12000)) connect();
    if (wantAwake()) { lock = null; awake(true); }
  });
  // (UI audit VE3: Tablescape says "still here" every 5 s; 12 s of quiet is a lost line. It was 15 s and 40 to 50 s.)
  setInterval(() => { if (token && es && document.visibilityState === 'visible' && Date.now() - heard > 12000) connect(); }, 4000);

  // ---------------------------------------------------------------- a small menu (both views)
  function sheet(title, body) {
    const back = h('div', { class: 'sheet-back' });
    const close = layer(() => leave(back));
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    back.append(h('div', { class: 'sheet', role: 'dialog', 'aria-label': title }, h('div', { class: 'sheet-head' }, h('h2', {}, title), h('button', { class: 'ib', 'aria-label': 'Close', onclick: close }, ic('x'))), body));
    document.body.append(back);
    return { close };
  }
  function openMenu() {
    let on = wantAwake();
    const sw = h('button', { class: `sw ${on ? 'on' : ''}`, role: 'switch', 'aria-checked': String(on), 'aria-label': 'Keep the screen on' });
    sw.addEventListener('click', () => {
      on = !on; sw.classList.toggle('on', on); sw.setAttribute('aria-checked', String(on)); ls.set(KEYS.awake, on ? '1' : '0'); awake(on);
      // (audit YM28) the Auto-Lock hint once, as a word, instead of small text in the menu; (audit YN32.1) on an iPhone or iPad only
      if (on && ios && !ls.get(KEYS.lockHint)) { ls.set(KEYS.lockHint, '1'); toast('If it turns off anyway: Auto-Lock to Never (Settings → Display)'); }
    });
    let armed = false; let armT = 0;
    const leave = h('button', { class: 'pbtn danger', onclick: async () => {
      if (!armed) { armed = true; leave.lastChild.textContent = 'Tap again to leave'; clearTimeout(armT); armT = setTimeout(() => { armed = false; leave.lastChild.textContent = 'Leave'; }, 3000); return; } // (audit YM28, YN32.2: not armed for ever, back after 3 s)
      clearTimeout(armT); await act('leave').catch(() => null); m.close(); unpaired(true);
    } }, ic('logout'), h('span', {}, 'Leave')); // (D3, Glinn 17 Dec 2026: one word, as in the side panel)
    // (audit YM28) titled with the character; Change character first; no small text
    const meNow = role === 'player' && S && S.ctl && S.ctl.me ? S.ctl.me : null;
    const m = sheet(role === 'player' ? (meNow ? meNow.name : 'Player screen') : 'GM remote', h('div', { class: 'stack' },
      meNow ? h('button', { class: 'pbtn', onclick: async () => { m.close(); said(await act('unpick').catch(() => null)); } }, ic('user-edit'), h('span', {}, 'Change character')) : null,
      h('div', { class: 'trow' }, h('div', {}, 'Keep the screen on'), sw),
      document.fullscreenEnabled ? h('button', { class: 'pbtn', onclick: () => { m.close(); document.documentElement.requestFullscreen().catch(() => {}); } }, ic('maximize'), h('span', {}, 'Full screen')) : null,
      // (audit YN17) this device's deck, chosen here too (the PC's device list does the same)
      role === 'dm' && S && S.which ? h('div', { class: 'deck-pick' }, ...[['phone', 'Phone deck', 'device-mobile'], ['tablet', 'Tablet deck', 'device-tablet']].map(([v, t, icn]) => h('button', { class: `pbtn ${S.which === v ? 'on' : ''}`, 'aria-pressed': String(S.which === v),
        onclick: async () => { m.close(); if (S.which !== v) said(await act('deck', { deck: v }).catch(() => null)); } }, ic(icn), h('span', {}, t)))) : null,
      otherPass() ? h('button', { class: 'pbtn', onclick: () => { m.close(); switchRole(); } }, ic(otherPass().role === 'dm' ? 'layout-grid' : 'user'), h('span', {}, otherPass().role === 'dm' ? 'GM deck' : 'Player')) : null, // (YV19)
      leave,
      h('p', { class: 'muted' }, `${devName}${label ? ` · Tablescape ${label}` : ''}`)));
  }

  // ---------------------------------------------------------------- the two views
  let view = null;
  const offNet = () => { for (const el of document.querySelectorAll('body > .pl-net')) el.remove(); document.body.classList.remove('has-net', 'turn-mine'); }; // (audit 25 Dec 2026: the NET strip hangs on the page itself: it stayed over "Disconnected" and the GM's deck, and a second one came over it)
  function mount() {
    offNet();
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
    const empty = h('div', { class: 'deck-empty', hidden: true }); // (audit YN29) a deck with no buttons says so
    let idleNote = false; // (YN31.3) the "open a campaign" line stands in the idle strip, not over the keys
    // (YV15) one thin line above the keys: what is on the table now (a break counts down)
    const tline = h('div', { class: 'deck-table', hidden: true });
    let tlineT = 0;
    const tlineText = (L) => { if (!L.endsAt) return L.text; const s = Math.max(0, Math.round((L.endsAt - Date.now()) / 1000)); return `${L.text} ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    function drawLine(st) {
      const L = st.at && st.table;
      tline.hidden = !L; tline.parentNode && tline.parentNode.classList.toggle('with-line', !!L);
      if (!L) return;
      const t = tlineText(L); if (tline.textContent !== t) tline.textContent = t;
      clearTimeout(tlineT); if (L.endsAt && tline.isConnected) tlineT = setTimeout(() => { if (S) drawLine(S); }, 1000);
    }
    const info = h('section', { class: 'info', hidden: true });
    put(app, strip, info, h('div', { class: 'deck-main' }, h('div', { class: 'grid-wrap' }, tline, grid, empty, banner), pager));
    const Info = InfoPart(info);
    let gridSig = ''; let stripSig = '';
    const pagesOf = () => (S && S.deck ? S.deck.pages : []);
    function turnPage(d) {
      const n = pagesOf().length;
      if (n < 2) return;
      const to = clamp(page + d, 0, n - 1); // (audit YN31.2) stops at the first and the last page (it wrapped round without a word)
      if (to === page) { num.classList.remove('bump'); void num.offsetWidth; num.classList.add('bump'); return; }
      page = to;
      ls.set(KEYS.page, page);
      slide = d; vib(); gridSig = ''; draw();
    }
    // (audit YN23) a page turn slides: the old page out, the new one in along the pager (upright: sideways), ~180 ms
    let slide = 0;
    const portrait = () => window.matchMedia('(orientation: portrait)').matches;
    function slideIn(old, d) {
      if (!old || window.matchMedia('(prefers-reduced-motion: reduce)').matches || !grid.animate) return;
      const ax = portrait() ? 'X' : 'Y';
      const ghost = old; ghost.classList.add('grid-old'); grid.parentNode.append(ghost);
      const o = { duration: 180, easing: 'ease-out' };
      ghost.animate([{ transform: `translate${ax}(0)`, opacity: 1 }, { transform: `translate${ax}(${-d * 35}%)`, opacity: 0 }], o).finished.catch(() => {}).then(() => ghost.remove());
      grid.animate([{ transform: `translate${ax}(${d * 35}%)`, opacity: 0 }, { transform: `translate${ax}(0)`, opacity: 1 }], o);
    }
    // a swipe up or down on the buttons turns the page too (upright, where the pager lies across: left or right as well)
    let sw = null;
    grid.addEventListener('pointerdown', (e) => { sw = { x: e.clientX, y: e.clientY, t: Date.now() }; }, { passive: true });
    grid.addEventListener('pointerup', (e) => {
      if (!sw) return;
      const dx = e.clientX - sw.x; const dy = e.clientY - sw.y;
      if (Math.abs(dy) > 60 && Math.abs(dx) < 50 && Date.now() - sw.t < 700) { swiped = Date.now(); turnPage(dy < 0 ? 1 : -1); }
      else if (portrait() && Math.abs(dx) > 60 && Math.abs(dy) < 50 && Date.now() - sw.t < 700) { swiped = Date.now(); turnPage(dx < 0 ? 1 : -1); }
      sw = null;
    }, { passive: true });
    let swiped = 0;
    async function press(el, it) {
      if (Date.now() - swiped < 400) return;
      if (el.dataset.busy) return; // O2 (open point): a double tap runs it once (Next turn skipped someone, Blackout flipped back)
      if (it.pc) { toast('Only on the PC'); return; } // (audit YN32.6: one line)
      if (it.missing) { toast(`${it.label} isn't in this campaign`); return; }
      if (S && !S.at && !freeKey(it.kind, it.ref)) { toast('Open the campaign on the PC first'); return; }
      vib();
      el.classList.add('busy'); el.dataset.busy = '1';
      const r = await act('run', { item: it }).catch(() => null);
      el.classList.remove('busy'); setTimeout(() => { delete el.dataset.busy; }, 350);
      if (!r) { toast('Tablescape didn\'t answer'); return; }
      if (!r.ok && (r.ask || (r.pcs && r.pcs.length))) { askStart(r.ask, r.pcs); return; } // (YN3: Start the fight with enemies, or players (YI3), still without a number)
      if (!r.ok && r.slow) { toast(r.error || 'Still working …'); return; } // (YN1: taking long is not a refusal: no shake, no flash)
      if (!r.ok) { if (r.error) toast(r.error); el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); return; }
      el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
      if (r.undo && r.undo.op === 'init') { const u = r.undo; toast(r.label || 'Done', { undo: async () => { vib(); said(await act(u.op, u.arg).catch(() => null)); } }); } // (YN5: End the fight, undone here)
      if (r.label && /^Round/.test(r.label)) toast(r.label); // (YN31.6: a Next turn key into a new round says so here too, as the strip does)
      if (it.kind === 'lights' && r.label) { el.dataset.pct = r.label.replace(/^Lights /, ''); } // 4.5: −20 % / +20 % (audit YN32.5: the key shows it, no toast too)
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
      const name = el.querySelector(':scope > span');
      el._set = (v, off) => {
        el.classList.toggle('unknown', v == null);
        inp.disabled = !!off; name.textContent = off ? 'Spotify: not linked' : it.label; // (audit YN31.4: no slide that only complains after)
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
          const el = h('button', { class: `key ${it.pc ? 'pc' : ''} ${it.missing ? 'missing' : ''} ${it.color ? 'tinted' : ''}`, dataset: { key: keyOf(it), kind: it.kind, ref: typeof it.ref === 'string' ? it.ref : '' } },
            ic(it.icon || ICON_OF[it.kind] || 'square'), h('span', {}, it.label));
          if (it.color) el.style.setProperty('--kc', it.color); // (4.2.3) its own colour, chosen at the PC
          el.addEventListener('click', () => press(el, it));
          cells.push(el);
        }
        const old = slide ? grid.cloneNode(true) : null; const d = slide; slide = 0;
        put(grid, cells);
        slideIn(old, d);
        num.textContent = pages.length > 1 ? `${page + 1}/${pages.length}` : '1'; // (audit YN31.2: which of how many)
        num.classList.toggle('long', pages.length > 9);
        up.disabled = page <= 0; down.disabled = page >= pages.length - 1;
        if (pages.length < 2) up.disabled = down.disabled = true;
        pager.classList.toggle('one', pages.length < 2);
      }
      const live = new Set(st.live || []);
      for (const el of grid.querySelectorAll('.key[data-key]')) {
        el.classList.toggle('live', live.has(el.dataset.key));
        if (el.dataset.key === 'lights:"dim"' || el.dataset.key === 'lights:"bright"') el.dataset.pct = st.lightsPct || ''; // 4.5: how bright the lamps are now
        el.classList.toggle('off', !st.at && !freeKey(el.dataset.kind, el.dataset.ref));
        if (el._set) el._set(st.vol ? st.vol[el.dataset.vol] : null, el.dataset.vol === 'spotify' && !!(st.vol && st.vol.spotifyOff));
      }
      banner.hidden = !!st.at || idleNote;
      empty.hidden = !st.campaign || pages.some((pg) => (pg || []).some(Boolean));
      empty.textContent = D.source === 'hotbar' ? 'Your hotbar is empty' : 'No buttons yet';
      const bsig = JSON.stringify([st.screen, st.campaign, st.picked]); // (YV17: the campaign picked on the PC, with Play)
      if (banner.dataset.sig !== bsig) { banner.dataset.sig = bsig; put(banner, ...(st.picked ? [h('span', {}, st.picked), playBtn(st)] : [st.screen === 'home' || !st.campaign ? 'On the PC: open a campaign to play.' : 'On the PC: open the campaign (Play).'])); }
    }
    let initBusy = false;
    async function initDo(d, extra = {}) {
      if (initBusy) return; // (O2: one turn per tap, however quick the second)
      initBusy = true;
      if (d === 'next' || d === 'prev') { stripTap.at = Date.now(); stripTap.d = d === 'next' ? 1 : -1; } // (YN24: which way the names slide)
      vib();
      let r = null;
      try { r = said(await act('init', { do: d, ...extra }).catch(() => null)); } finally { setTimeout(() => { initBusy = false; }, 350); }
      if (r && !r.ok && (r.ask || (r.pcs && r.pcs.length))) { askStart(r.ask, r.pcs); return; } // (YN3, YI3)
      if (r && r.ok && r.label && /^Round/.test(r.label)) toast(r.label);
      else if (r && r.ok && d === 'start') toast('Round 1');
    }
    // YN3: enemies still without a number: the phone asks, as the PC does (the strip and a deck key alike).
    // YI3: players without a number are named in the same question; with only players missing it is "Start anyway"
    function askStart(n, pcs = []) {
      const names = pcs.length > 1 ? `${pcs.slice(0, -1).join(', ')} and ${pcs[pcs.length - 1]}` : pcs[0];
      const go = (roll) => { m.close(); initDo('start', { roll }); };
      const m = sheet(n ? 'Roll the remaining enemies?' : 'Start the fight?', h('div', { class: 'stack' },
        n ? h('p', { class: 'muted' }, `${n} ${n === 1 ? 'enemy has' : 'enemies have'} no number yet.`) : null,
        pcs.length ? h('p', { class: 'muted' }, `${names} ${pcs.length === 1 ? 'has' : 'have'} no number.`) : null,
        n ? h('button', { class: 'pbtn primary', onclick: () => go(true) }, ic('dice'), h('span', {}, 'Roll and start')) : null,
        h('button', { class: `pbtn ${n ? '' : 'primary'}`, onclick: () => go(false) }, h('span', {}, n ? 'No, start' : 'Start anyway'))));
    }
    function drawStrip(st) {
      const on = st.deck.top === 'turn';
      strip.hidden = !on;
      app.classList.toggle('no-strip', !on);
      // (audit YN30) no fight: the strip is one slim line, the keys get the room
      app.classList.toggle('strip-idle', on && !(st.turn && st.turn.running));
      idleNote = on && !st.at && !(st.turn && st.turn.running);
      if (!on) return;
      const T = st.turn;
      const sig = JSON.stringify([T, st.at, st.screen, st.campaign, st.picked]);
      if (sig === stripSig) return;
      stripSig = sig;
      const R = stripWas && T && T.running ? stripRects() : null; // (audit YN24) where the names stood, for the slide
      if (!T || !T.running) {
        stripWas = null;
        put(strip, h('div', { class: 'st-idle' }, h('span', {}, st.at ? 'No fight right now' : st.picked ? st.picked : st.screen === 'home' || !st.campaign ? 'On the PC: open a campaign to play.' : 'On the PC: open the campaign (Play).'),
          !st.at && st.picked ? playBtn(st) : null,
          T && T.ready && st.at ? h('button', { class: 'pbtn primary', onclick: () => initDo('start') }, ic('swords'), h('span', {}, 'Start the fight'))
            : st.at ? h('button', { class: 'pbtn', onclick: () => initDo('prepare') }, ic('list-numbers'), h('span', {}, 'Prepare the fight')) : null)); // (YV14: idle without a turn order)
        return;
      }
      const face = T.cur.face ? h('img', { class: 'st-face', src: smallFace(T.cur.face), alt: '', onerror: (e) => e.target.replaceWith(initial(T.cur.name, 'st-face')) }) : initial(T.cur.name, 'st-face');
      // 4.3: the round in a badge of its own; before and next with a word and an arrow (no dots)
      const who = (cap, x) => h('span', { class: 'st-who' }, h('small', {}, cap), h('span', { class: 'st-nm' }, x ? x.name : '–'));
      put(strip,
        h('div', { class: `st-round ${T.round ? '' : 'none'}` }, h('small', {}, 'Round'), h('b', {}, T.round ? String(T.round) : '–')),
        h('button', { class: 'st-side prev', 'aria-label': `Back to ${T.prev ? T.prev.name : 'the turn before'}`, onclick: () => initDo('prev') }, ic('chevron-left'), who('Previous', T.prev)),
        h('button', { class: `st-arrow ${T.cur.pc ? 'pc' : ''}`, 'aria-label': `${T.cur.name}'s turn: tap for the next turn`, onclick: () => initDo('next') },
          arrowShape(), face, h('span', { class: 'st-name' }, T.cur.name)),
        h('button', { class: 'st-side next', 'aria-label': `Next turn${T.next ? `: ${T.next.name}` : ''}`, onclick: () => initDo('next') }, who('Next', T.next), ic('chevron-right')),
        endBtn());
      const was = stripWas; stripWas = { cur: T.cur.name, prev: T.prev && T.prev.name, next: T.next && T.next.name };
      if (R && was.cur !== T.cur.name) {
        const tapped = Date.now() - stripTap.at < 2500 ? stripTap.d : 0;
        const d = tapped || (was.next === T.cur.name ? 1 : was.prev === T.cur.name ? -1 : 0);
        if (d) slideStrip(d, R);
      }
    }
    // (YV17) Play: the session of the campaign picked on the PC starts; another one running: the phone asks first, as the PC does
    function playBtn(st) { return h('button', { class: 'pbtn primary', onclick: () => playNow(st.picked, false) }, ic('player-play'), h('span', {}, 'Play')); }
    async function playNow(name, sure) {
      vib();
      const r = said(await act('session', { do: 'play', sure }).catch(() => null));
      if (r && !r.ok && r.ask) {
        const m = sheet(`End the session of ${r.ask}?`, h('div', { class: 'stack' }, h('p', { class: 'muted' }, `Playing ${name} ends it.`),
          h('button', { class: 'pbtn primary', onclick: () => { m.close(); playNow(name, true); } }, h('span', {}, 'End it and play')),
          h('button', { class: 'pbtn', onclick: () => m.close() }, h('span', {}, 'Keep playing'))));
      } else if (r && r.ok && r.label) toast(r.label);
    }
    // (YV14) End the fight from the phone: a small button at the strip's far side, behind a second tap (as Disconnect)
    function endBtn() {
      let armed = false; let armT = 0;
      const b = h('button', { class: 'st-end', onclick: () => {
        if (!armed) { armed = true; b.classList.add('armed'); b.textContent = 'Tap again to end'; clearTimeout(armT); armT = setTimeout(() => { armed = false; b.classList.remove('armed'); b.textContent = 'End'; }, 3000); return; }
        clearTimeout(armT); initDo('end');
      } }, 'End');
      return b;
    }
    // (audit YN24) Next turn: the names slide one place forward (back for Previous) in a quarter second, no jump
    let stripWas = null; const stripTap = { at: 0, d: 0 };
    const stripEls = () => ({ prev: strip.querySelector('.st-side.prev .st-nm'), cur: strip.querySelector('.st-name'), next: strip.querySelector('.st-side.next .st-nm') });
    function stripRects() { const E = stripEls(); const R = {}; for (const k in E) if (E[k]) R[k] = E[k].getBoundingClientRect(); return R; }
    function slideStrip(d, R) {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !strip.animate) return;
      const o = { duration: 250, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' };
      const E = stripEls();
      const from = d > 0 ? { cur: 'next', prev: 'cur' } : { cur: 'prev', next: 'cur' };
      for (const k of ['prev', 'cur', 'next']) {
        const el = E[k]; if (!el) continue;
        const src = from[k] && R[from[k]]; const r = el.getBoundingClientRect();
        el.animate(src ? [{ transform: `translate(${src.left - r.left}px, ${src.top - r.top}px)`, opacity: 0.5 }, { transform: 'none', opacity: 1 }]
          : [{ transform: `translateX(${d * 28}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], o);
      }
      const f = strip.querySelector('.st-face');
      if (f) f.animate([{ transform: 'scale(0.86)', opacity: 0.3 }, { transform: 'none', opacity: 1 }], o);
    }
    let toastSeen = 0;
    return {
      draw(st) {
        if (!st.deck) return;
        const withInfo = !!(st.deck.info && st.info);
        info.hidden = !withInfo;
        app.classList.toggle('with-info', withInfo);
        if (withInfo) Info.draw(st.info);
        drawStrip(st); drawGrid(st); drawLine(st);
        for (const x of st.toasts || []) if (x.at > toastSeen) { toastSeen = x.at; toast(x.text, { ms: 4000 }); } // (YV16: the PC's words for the GM)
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
    // (audit YN33.1) more cards beyond the edge: that edge fades
    const edges = () => { const x = row.scrollLeft; row.classList.toggle('more-l', x > 2); row.classList.toggle('more-r', x + row.clientWidth < row.scrollWidth - 2); };
    row.addEventListener('scroll', edges, { passive: true });
    window.addEventListener('resize', edges);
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
      const pic = c.face ? h('img', { class: 'in-face', src: smallFace(c.face), alt: '', onerror: (e) => e.target.replaceWith(initial(c.name, 'in-face')) }) : initial(c.name, 'in-face');
      const star = R.hero ? h('button', { class: `in-star in-hero ${c.hero ? 'on' : ''}`, 'aria-label': `${R.hero}: ${c.hero || 0} (tap: one more, after three none)`, onclick: (e) => { e.stopPropagation(); charDo(c.name, { hero: ((c.hero || 0) + 1) % 4 }); } }, ic('star'), h('b', {}, String(c.hero || 0)))
        : R.insp === null ? null : h('button', { class: `in-star ${c.insp ? 'on' : ''}`, 'aria-label': c.insp ? `${c.inspLabel || 'Inspiration'}: used` : `Give ${(c.inspLabel || 'Inspiration').toLowerCase()}`, onclick: (e) => { e.stopPropagation(); charDo(c.name, { insp: !c.insp }); } }, ic('star'));
      return h('div', { class: `in-card ${c.down ? 'down' : ''}`, style: c.color ? `--cc:${c.color}` : '', role: 'button', onclick: () => detail(c.name) },
        h('div', { class: 'in-head' }, pic, h('div', { class: 'in-who' }, h('b', {}, c.name), c.player ? h('small', {}, c.player) : null), star),
        h('div', { class: 'in-stats' }, h('span', { class: 'in-ac' }, ic('shield'), R.ac && R.ac !== 'AC' ? h('small', {}, R.ac) : null, h('b', {}, c.ac ?? '–')), h('span', { class: `in-hp ${c.down ? 'zero' : ''}` }, ic('heart'), h('b', {}, hp))),
        pass.length ? h('div', { class: 'in-pass' }, ...pass) : null,
        h('div', { class: 'in-more' }, c.dark && R.dark !== false ? h('span', {}, ic('eye'), R.dark === 'switch' ? 'Sees in the dark' : `${c.dark} ft`) : null, // (5 Dec 2026: Cyberpunk RED: a word, not a range)
          R.stat ? h('span', {}, `${R.stat} ${c.move ?? '–'}`) : null, R.exh && c.exh ? h('span', { class: 'warn' }, `Exhaustion ${c.exh}`) : null,
          ...(c.cond || []).map((x) => h('span', { class: 'cond' }, x)),
          R.ds && (c.down || c.ds.s || c.ds.f) ? h('span', { class: 'ds' }, `✓${c.ds.s} ✗${c.ds.f}`) : null));
    }
    function detail(name) {
      // (audit YN27) the HP buttons are made once and stay put (a rebuild between quick taps lost some); a tap shows the
      // new number at once, the PC's own number again once the taps have rested
      const rest = h('div', { style: 'display:contents' });
      const hpOut = h('output', {});
      const hpWhen = h('small', {}, 'In a fight'); // (audit YN33.2) outside a fight: the HP shows, the buttons greyed
      let hpNow = null; let hpMax = null; let hpTapAt = 0;
      const hpShow = (off) => { hpOut.replaceChildren(off ? `${hpMax ?? '–'}` : `${hpNow ?? '–'} / ${hpMax ?? '–'}`, ...(off ? [hpWhen] : [])); };
      const hpTap = (d) => {
        const c = (last || []).find((x) => x.name === name);
        if (!c || !c.entry) return;
        hpTapAt = Date.now();
        if (hpNow != null) { hpNow += d; hpShow(); }
        hpDo(c.entry, d);
      };
      const hpRow = h('div', { class: 'in-hprow', hidden: true }, ...[-10, -5, -1].map((d) => h('button', { class: 'hpb dmg', onclick: () => hpTap(d) }, String(d))),
        hpOut, ...[1, 5, 10].map((d) => h('button', { class: 'hpb heal', onclick: () => hpTap(d) }, `+${d}`)));
      const body = h('div', { class: 'stack' }, hpRow, rest);
      const fill = () => {
        const c = (last || []).find((x) => x.name === name);
        if (!c) return;
        const K = c.card || {};
        const tick = (kind, i) => h('button', { class: `in-tick ${kind} ${c.ds[kind] > i ? 'on' : ''}`, onclick: () => charDo(c.name, { ds: { ...c.ds, [kind]: c.ds[kind] > i ? i : i + 1 } }) });
        const inFight = !!(c.entry && c.hp);
        hpRow.classList.toggle('off', !inFight);
        for (const b of hpRow.querySelectorAll('.hpb')) b.disabled = !inFight;
        if (!inFight) { hpNow = null; hpMax = c.maxHp ?? null; hpShow(true); }
        hpRow.hidden = !inFight && hpMax == null;
        if (c.hp && Date.now() - hpTapAt > 1500) { hpNow = c.hp.cur ?? null; hpMax = c.hp.max ?? null; hpShow(); }
        if (c.hp && Date.now() - hpTapAt <= 1500) setTimeout(() => { if (Date.now() - hpTapAt > 1500 && detailFill === fill) fill(); }, 1600); // (the PC's number once the taps rest)
        put(rest,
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
      put(row, ...(list.length ? list.map(card) : [h('p', { class: 'muted' }, 'Nobody here today (home screen → Players on the PC).')]));
      edges();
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
    // (audit YM17) what this phone has looked at in the bag (kept over a reload): the rest is New until the bag is opened
    // (Glinn 25 Dec 2026) per campaign, the last eight: [id, { p: the party's things, c: { '@Mira': her own } }]. One list for
    // all forgot a character's own things and the other campaign's as soon as they were not on the phone: New again each time
    let bagSeen = null; let bagOld = null; // (null: this phone never had a bag; bagOld: the one list of before, taken over once)
    try { const v = JSON.parse(ls.get(KEYS.bagSeen)); if (Array.isArray(v)) { bagOld = new Set(v); bagSeen = []; } else if (v) bagSeen = Array.isArray(v.camps) ? v.camps : []; } catch { bagSeen = []; }
    let bagHad = new Set(); let bagMe = null; let bagCamp = null; let bagKept = '';
    const seenKey = (x) => hoKey(x).replace(/^\/api\/(face|text)\//, '');
    const isNew = (x) => !bagHad.has(seenKey(x));
    // what of the list is seen, for this campaign and this character; all: the bag was just looked at
    function keepSeen(st, all) {
      const camp = st.camp || ''; const me = `@${(st.ctl && st.ctl.me && st.ctl.me.name) || ''}`;
      const r = ((bagSeen || []).find((x) => x[0] === camp) || [])[1] || {}; const c = { ...(r.c || {}) };
      // (a character renamed: what is seen of theirs stays seen)
      if (bagCamp === camp && bagMe && bagMe !== '@' && bagMe !== me && me !== '@' && !c[me] && c[bagMe] && !(st.party || []).some((p) => `@${p.name}` === bagMe)) c[me] = c[bagMe];
      const had = new Set([...(r.p || []), ...(c[me] || [])]);
      if (bagOld) { const t = [...bagOld].some((k) => k[0] === 't'); for (const x of hos) if (bagOld.has(hoKey(x)) || (t && x.text)) had.add(seenKey(x)); bagOld = null; } // (a text had another id before: seen, if any was)
      const on = hos.filter((x) => all || !bagSeen || had.has(seenKey(x))); // (one taken back and given again is new again; the first time ever, what was there when the phone joined is not new)
      const own = on.filter((x) => x.mine).map(seenKey);
      delete c[me]; if (own.length) c[me] = own;
      bagSeen = [[camp, { p: on.filter((x) => !x.mine).map(seenKey), c: Object.fromEntries(Object.entries(c).slice(-16)) }], ...(bagSeen || []).filter((x) => x[0] !== camp)].slice(0, 8);
      bagHad = new Set(on.map(seenKey)); bagMe = me; bagCamp = camp;
      const s = JSON.stringify({ v: 2, camps: bagSeen }); if (s !== bagKept) { bagKept = s; ls.set(KEYS.bagSeen, s); }
    }
    const sawBag = () => { if (hos.length && S) keepSeen(S, true); paintBagNew(); };
    const newMark = (x) => (isNew(x) ? h('span', { class: 'ho-new' }, 'New') : null);
    function paintBagNew(pulse = false) {
      const any = hos.some(isNew);
      hoBtn.classList.toggle('new', any);
      if (pulse && any) { hoBtn.classList.remove('pulse'); void hoBtn.offsetWidth; hoBtn.classList.add('pulse'); }
      Ctl.bagNew(any, pulse);
    }
    // Beta 3.7: one handout big, handled like a photo in a gallery: pinch to zoom (where the fingers are), drag to
    // move, a double tap zooms in at that spot and out again; it glides on a little when let go and never leaves the
    // screen. (z: 1 = the whole of it fits the screen.)
    // (6 Dec 2026) a text handout: the text itself, plain and readable in the phone's own style, in the headings'
    // colours of its look; it scrolls (no pages here). Only the rendered text comes: no file, no name.
    const hoKey = (x) => x.url || x.id;
    // (Glinn 25 Dec 2026) the words of a text are fetched when it is first looked at, and again when the GM corrected it (rev)
    const texts = new Map(); // id → { rev, html }
    async function textOf(x) {
      const had = texts.get(x.id); if (had && had.rev === x.rev) return had;
      for (let i = 0; i < 4 && token; i++) { // (a line just lost: it is there again in a moment)
        if (i) await new Promise((res) => setTimeout(res, 1200));
        const ctl = new AbortController(); const giveUp = setTimeout(() => ctl.abort(), 6000);
        const r = await fetch(faceSrc(x.id), { cache: 'no-store', signal: ctl.signal }).then((a) => (a.ok ? a.json() : null)).catch(() => null);
        clearTimeout(giveUp);
        if (r && r.ok) { texts.set(x.id, r); return r; }
        if (!hos.some((y) => y.id === x.id)) return null; // (taken back meanwhile)
      }
      return null;
    }
    const docLook = (x) => `ho-doc look-${['holo', 'up', 'wide', 'nomad'].includes(x.look) ? x.look : 'holo'}`;
    function showText(x) {
      const doc = h('div', { class: docLook(x) });
      // (audit YM19) A− / A+: the letters from 12 to 32 px, kept on this phone
      let px = clamp(Number(ls.get(KEYS.textSize)) || 16, 12, 32);
      const smaller = h('button', { class: 'ho-size', 'aria-label': 'Smaller text' }, 'A−');
      const bigger = h('button', { class: 'ho-size', 'aria-label': 'Bigger text' }, 'A+');
      const size = (d) => { px = clamp(px + d, 12, 32); doc.style.fontSize = `${px}px`; smaller.disabled = px <= 12; bigger.disabled = px >= 32; if (d) ls.set(KEYS.textSize, px === 16 ? null : String(px)); };
      smaller.addEventListener('click', (e) => { e.stopPropagation(); size(-2); });
      bigger.addEventListener('click', (e) => { e.stopPropagation(); size(2); });
      size(0);
      const view = h('div', { class: 'ho-view ho-textview', role: 'dialog', 'aria-label': (x.text && x.text.title) || 'Handout', dataset: { url: hoKey(x) } },
        h('div', { class: 'ho-scroll' }, doc), h('div', { class: 'ho-cap' }, h('span', {}), smaller, bigger, h('button', { class: 'ho-x', 'aria-label': 'Close', onclick: (e) => { e.stopPropagation(); close(); } }, ic('x'))));
      const close = layer(() => leave(view));
      view._close = close;
      // (audit YM25) a swipe down while the text is at its top closes it
      const sc = view.querySelector('.ho-scroll'); let sy = null;
      sc.addEventListener('touchstart', (e) => { sy = sc.scrollTop <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null; }, { passive: true });
      sc.addEventListener('touchmove', (e) => { if (sy == null || e.touches.length !== 1) return; const d = e.touches[0].clientY - sy; if (d < -10 || sc.scrollTop > 0) { sy = null; view.style.opacity = ''; return; } view.style.opacity = String(1 - Math.min(0.6, Math.max(0, d) / 400)); }, { passive: true });
      sc.addEventListener('touchend', (e) => { if (sy == null) return; const d = (e.changedTouches[0] || {}).clientY - sy; sy = null; if (d > 120) close(); else view.style.opacity = ''; }, { passive: true });
      sc.addEventListener('touchcancel', () => { sy = null; view.style.opacity = ''; }, { passive: true });
      for (const old of document.querySelectorAll('.ho-view')) shut(old);
      document.body.append(view);
      // (Glinn 25 Dec 2026) the words, and the corrected ones in their place while it is open: it was closed and New again
      let rev = null; let want = x; let busy = false;
      view._text = async (y) => {
        want = y; doc.className = docLook(y); view.setAttribute('aria-label', (y.text && y.text.title) || 'Handout');
        if (busy || rev === y.rev) return;
        busy = true; const slow = rev == null ? setTimeout(() => { doc.textContent = 'Loading …'; }, 600) : 0;
        const T = await textOf(y);
        busy = false; clearTimeout(slow);
        if (!view.isConnected || view.classList.contains('closing')) return;
        if (T) { if (T.rev !== rev) { rev = T.rev; doc.innerHTML = T.html || ''; } } // (main's own safe markup: every character of the file is escaped there)
        else if (rev == null) { close(); toast('The handout could not be loaded'); return; }
        if (want !== y && want.rev !== y.rev) view._text(want);
      };
      view._text(x);
    }
    function showHandout(x) {
      x = hos.find((y) => hoKey(y) === hoKey(x)) || x; // (a tile may be older than a correction)
      if (x.text) { showText(x); return; }
      const img = h('img', { src: faceSrc(x.url), alt: 'Handout', draggable: false }); // (Beta 3.8: no name: the phone never gets one)
      const stage = h('div', { class: 'ho-stage' }, img);
      const view = h('div', { class: 'ho-view', role: 'dialog', 'aria-label': 'Handout', dataset: { url: x.url } },
        stage, h('div', { class: 'ho-cap' }, h('span', {}), h('button', { class: 'ho-x', 'aria-label': 'Close', onclick: (e) => { e.stopPropagation(); close(); } }, ic('x'))));
      const close = layer(() => { cancelAnimationFrame(glide); leave(view); }); // (Back closes it too, UI audit VE13)
      view._close = close;
      let z = 1; let tx = 0; let ty = 0; // zoom and shift of the picture (from the middle of the screen)
      let glide = 0;
      const pts = new Map(); // the fingers down: id → { x, y }
      let grab = null; // what the fingers hold: { z, tx, ty, cx, cy, d }
      let vel = { x: 0, y: 0, t: 0 }; let lastTap = { t: 0, x: 0, y: 0 }; let moved = false;
      let pull = 0; // (audit YM25) at zoom 1 a finger pulls the picture down; let go far enough, the handout closes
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
        if (pull) { pull = 0; view.style.opacity = ''; paint(); }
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
          } else if (a.length === 1) {
            pull = Math.max(0, e.clientY - r.top - grab.cy);
            img.style.transform = `translate(${tx}px, ${ty + pull}px) scale(${z})`;
            view.style.opacity = String(1 - Math.min(0.6, pull / 400));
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
        if (pull) { const far = pull > 120; pull = 0; if (far) { close(); return; } view.style.opacity = ''; paint(); }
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
      for (const old of document.querySelectorAll('.ho-list')) shut(old);
      const sheet = h('div', { class: 'ho-list', role: 'dialog', 'aria-label': 'Party bag', onclick: (e) => { if (e.target === sheet) close(); } },
        h('div', { class: 'ho-sheet' }, h('div', { class: 'sheet-head' }, h('h2', {}, 'Party bag'), h('button', { class: 'ib', 'aria-label': 'Close', onclick: () => close() }, ic('x'))), // (audit YM28: an X as the ⋯ menu has; it always opens as this list)
          h('div', { class: 'ho-grid' }, ...hos.map((x, i) => h('button', { class: `ho-tile${x.text ? ' ho-tile-text' : ''}`, 'aria-label': x.pname || `Handout ${i + 1}`, dataset: { url: hoKey(x) }, onclick: () => showHandout(x) }, // (YK30: the bag stays under it, so ✕ and Back come back to it, at the same place)
            x.text ? h('span', { class: `ho-tt look-${x.look || 'holo'}` }, ic('file-text'), h('b', {}, x.text.title || 'Text')) : h('img', { src: tileSrc(x.url), alt: '', draggable: false, loading: 'lazy', decoding: 'async' }), x.mine ? h('span', { class: 'ho-mine' }, 'Yours') : null, x.pname ? h('span', { class: 'ho-pname' }, x.pname) : null, newMark(x)))),));
      const close = layer(() => leave(sheet)); // (audit PHONE-3: the X alone, no second Close)
      sheet._close = close;
      document.body.append(sheet);
      sawBag();
    }
    function drawHandouts(list, closed, st) { // (audit 25 Dec 2026: closed: no campaign is open on the PC. The bag is only out of sight then: what this phone has seen is kept, or everything was New again each evening)
      list = Array.isArray(list) ? list : [];
      const keys = list.map(hoKey);
      // a new one since the last state: a word about it (not for what was there when the phone joined)
      hos = list;
      if (!closed) keepSeen(st, false); // (nothing is learnt from an empty table)
      const fresh = !closed && !!hoKnown && list.some((x) => !hoKnown.has(hoKey(x)) && isNew(x)); // (Glinn 25 Dec 2026: not for one seen before, back with its character or campaign)
      if (fresh) toast('New in the party bag');
      if (!closed) hoKnown = new Set(keys);
      hoBtn.hidden = !list.length;
      hoBtn.lastChild.textContent = list.length > 1 ? String(list.length) : '';
      // L2 (open point): one taken back closes, also while others stay (before: only when every one was taken back)
      const still = new Set(keys);
      for (const v of document.querySelectorAll('.ho-view:not(.closing)')) if (!still.has(v.dataset.url)) { if (!closed) toast('The GM took it back'); shut(v); } // (audit YV8.2: not gone without a word)
      for (const tl of document.querySelectorAll('.ho-list .ho-tile')) if (!still.has(tl.dataset.url)) tl.remove();
      for (const k of [...texts.keys()]) if (!still.has(k)) texts.delete(k);
      for (const v of document.querySelectorAll('.ho-textview:not(.closing)')) { const x = list.find((y) => hoKey(y) === v.dataset.url); if (x && v._text) v._text(x); }
      for (const tl of document.querySelectorAll('.ho-list .ho-tile')) { // (audit YK11: a name the GM gives or changes shows at once)
        const x = list.find((y) => hoKey(y) === tl.dataset.url); if (!x) continue;
        const tt = x.text && tl.querySelector('.ho-tt'); if (tt) { tt.className = `ho-tt look-${x.look || 'holo'}`; tt.lastChild.textContent = x.text.title || 'Text'; } // (a corrected title)
        let n = tl.querySelector('.ho-pname');
        if (x.pname && !n) tl.append(n = h('span', { class: 'ho-pname' }));
        if (n) { if (x.pname) n.textContent = x.pname; else n.remove(); }
        tl.setAttribute('aria-label', x.pname || `Handout ${[...tl.parentNode.children].indexOf(tl) + 1}`);
      }
      if (!list.length) for (const el of document.querySelectorAll('.ho-list')) shut(el);
      Ctl.bag(fresh); // (12 Dec 2026: the Party bag's tab on the controller: its list, and a dot for something new)
      paintBagNew(fresh);
    }
    put(app, head, row, ctlEl, more, hoBtn);
    let showT = 0;
    document.addEventListener('pointerdown', () => { more.classList.add('show'); clearTimeout(showT); showT = setTimeout(() => more.classList.remove('show'), 3000); });
    const Ctl = Controller(ctlEl, { list: () => hos, show: (x) => showHandout(x), isNew, saw: () => sawBag() });
    let ctlSig = '';
    function drawCtl(st) {
      const C = st.ctl;
      const want = !!C; // (the PC's own screen has none: it shows the party)
      app.classList.toggle('with-ctl', want);
      head.hidden = want; row.hidden = want; ctlEl.hidden = !want;
      if (!want) return;
      const D = { ...C, order: st.fight && st.fight.cards ? st.fight.cards.slice(0, 3) : null }; // (audit YM1: now, next, after, as the TV shows them)
      const cs = JSON.stringify(D); if (cs !== ctlSig) { ctlSig = cs; Ctl.draw(D); }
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
      document.body.classList.toggle('has-net', !!N); setTimeout(() => Ctl.fit(), 0); // (YM12: the stick screen makes room for it)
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
      drawHandouts(st.handouts, !!(st.ctl && st.ctl.closed), st);
      drawNet(st.netrun);
      if (st.ctl) return; // (audit 25 Dec 2026: the cards below are not on a controller's screen (drawCtl hides them), but each phone fetched every face for them, again at every turn)
      const F = st.fight;
      const s = JSON.stringify({ ...st, ctl: undefined });
      if (s === sig) return;
      sig = s;
      app.classList.toggle('fight', !!F);
      if (!F) {
        cardEls.clear();
        put(head, h('h1', {}, st.campaign || 'Tablescape'));
        put(row, ...(st.party || []).map((p) => card({ ...p, pc: true, known: true }, true)));
        if (!(st.party || []).length) put(row, h('p', { class: 'pl-empty' }, st.campaign ? 'The party shows here (home screen → Players on the PC).' : 'Waiting for the GM …'));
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
  const WHY = { off: 'Moving is off', noMap: 'Nothing is on the table yet', noToken: 'Your token is not on this map', paused: 'Paused by the GM', world: 'The world map is on the table' };
  const norm = (a) => ((a % 360) + 360) % 360;
  // (26 Dec 2026) the ways a map has, by where they point on the TV: eight on squares, six on hexes
  const WAYS = { sq: Object.fromEntries(DIR8.map((d, i) => [i * 45, d])), rows: { 30: 'ne', 90: 'e', 150: 'se', 210: 'sw', 270: 'w', 330: 'nw' }, cols: { 0: 'n', 60: 'ne', 120: 'se', 180: 's', 240: 'sw', 300: 'nw' } };
  const apart = (a, b) => Math.abs(norm(a - b + 180) - 180);
  // the stick: push from the middle, the direction snaps to one of the map's (o.ways(): degrees on the phone); let go to act
  //   o.onAim(deg | null) while it moves (deg: 0 = up on the phone, clockwise), o.onRelease(deg | null, raw, repeated)
  //   (audit YM8) o.onRepeat(deg): held 0.5 s in one direction it steps again every 0.3 s until let go (a promise of
  //   false stops it: a wall); the let-go after a repeat adds no step
  function Stick(o) {
    const knob = h('div', { class: 'knob' });
    const el = h('div', { class: 'stick' }, h('div', { class: 'stick-ring' }), knob);
    let ways = []; const ring = el.firstChild;
    const turn = () => { const w = o.ways ? o.ways() : DIR8.map((d, i) => i * 45); if (w.join() === ways.join()) return; ways = w; ring.classList.toggle('six', w.length === 6); ring.replaceChildren(...w.map((a) => h('i', { class: 'stick-tick', style: `--a:${a}deg` }))); };
    turn();
    let pid = null; let R = 0; let cx = 0; let cy = 0; let cur = null; let raw = 0; let keep = 0;
    let repT = 0; let repeated = false; let repOn = 0;
    const repStop = () => { clearTimeout(repT); repT = 0; repOn += 1; };
    const repStart = (deg) => {
      repStop();
      if (!o.onRepeat || deg == null) return;
      const mine = repOn;
      const tick = async () => {
        if (mine !== repOn || pid == null || cur !== deg) return;
        repeated = true;
        const go = await Promise.resolve(o.onRepeat(deg)).catch(() => false);
        if (go === false || mine !== repOn) return;
        repT = setTimeout(tick, 300);
      };
      repT = setTimeout(tick, 500);
    };
    const set = (deg) => { if (deg === cur) return; cur = deg; for (const t of el.querySelectorAll('.stick-tick')) t.classList.toggle('on', deg != null && Number(t.style.getPropertyValue('--a').replace('deg', '')) === deg); repStart(deg); o.onAim(deg); };
    const place = (dx, dy) => { knob.style.transform = `translate(${dx}px, ${dy}px)`; };
    const move = (e) => {
      if (e.pointerId !== pid) return;
      const dx = e.clientX - cx; const dy = e.clientY - cy; const r = Math.hypot(dx, dy);
      const k = r > R ? R / r : 1; place(dx * k, dy * k);
      // UI audit VE7: a thumb resting on the edge between two directions flickered between them (and each flicker was
      // a new aim on the TV). A direction is now left only 8° past its edge, and the middle only below 26 % once aiming.
      if (r < R * (cur == null ? 0.32 : 0.26)) { set(null); return; }
      raw = norm(Math.atan2(dx, -dy) * 180 / Math.PI);
      let deg = ways.reduce((a, b) => (apart(raw, b) < apart(raw, a) ? b : a));
      if (cur != null && deg !== cur && ways.includes(cur) && apart(raw, cur) < 180 / ways.length + 8) deg = cur;
      set(deg);
    };
    const drop = () => {
      pid = null; clearInterval(keep); keep = 0; repStop();
      if (heldStick === api) heldStick = null;
      el.classList.remove('live'); place(0, 0);
    };
    const end = (e) => {
      if (pid == null || (e && e.pointerId !== pid)) return;
      drop();
      const was = cur; cur = null; for (const t of el.querySelectorAll('.stick-tick')) t.classList.remove('on');
      const rep = repeated; repeated = false;
      o.onRelease(was, raw, rep);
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
      e.preventDefault(); pid = e.pointerId; heldStick = api; repeated = false;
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
    const api = { el, turn, abort: () => abort(), get busy() { return pid != null; } };
    return api;
  }
  function Controller(root, bagApi = null) { // (bagApi: the Party bag's list and show(x), for its tab)
    let C = null; let me = null;
    // (audit YM27) a new screen (Who are you?, the seat, the stick, waiting) fades in over 150 ms instead of in one frame
    let screenWas = root.className.split(' ')[1] || '';
    new MutationObserver(() => {
      const now = root.className.split(' ')[1] || '';
      if (now === screenWas) return;
      screenWas = now;
      if (!calmNow() && root.animate) root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' });
    }).observe(root, { attributes: true, attributeFilter: ['class'] });
    let errAt = 0; let restT = 0; let turnKey = null;
    let seat = ls.get(KEYS.seat) == null ? null : Number(ls.get(KEYS.seat)); // where the TV's top edge is from this seat (deg on the phone)
    // (Prototype 8: the phone never buzzes. UI audit VE2: no answer at all says so too: a step that went nowhere said nothing)
    const fail = (r) => { if (Date.now() - errAt < 1400) return; const t = !r ? 'Tablescape didn\'t answer' : r.error; if (t) { errAt = Date.now(); toast(t); } };
    // (UI audit VE7: when this phone said it, by its own clock and never the same twice: the PC drops an aim that is older than a step)
    let lastN = 0; const stamp = () => { lastN = Math.max(lastN + 1, Date.now()); return lastN; };
    const face = (c, cls) => (c.face ? h('img', { class: cls, src: smallFace(c.face), alt: '', draggable: false, onerror: (e) => e.target.replaceWith(initial(c.name, cls)) }) : initial(c.name, cls));
    const waysNow = () => WAYS[me && me.hex] || WAYS.sq;
    // (a way the hexes have not, two arrow keys or a corner seat: the nearest; just between two, up in rows: the PC takes them in turn)
    const dirOf = (deg) => { const a = norm(deg - (seat || 0)); const W = waysNow(); if (W[a]) return W[a]; const k = Object.keys(W).map(Number).find((b) => apart(a, b) < 29); return k == null ? DIR8[Math.round(a / 45) % 8] : W[k]; };

    // ----- who are you?
    let pickSig = ''; let pickBusy = 0; let overArm = null;
    function pick(chars) {
      // (UI audit VE12: drawn anew only when the list changed: every state rebuilt the cards under the finger)
      // (audit YV8.8: no explanation sentences; YV8.4: a character gone for tonight says so above the cards)
      const gone = awayName && !chars.some((c) => c.name === awayName) ? awayName : null;
      const sig = JSON.stringify([chars, !!(C && C.on), gone]);
      if (root.classList.contains('pick') && sig === pickSig) return;
      pickSig = sig;
      root.className = 'ctl pick';
      put(root, h('h2', {}, 'Who are you?'),
        gone ? h('p', { class: 'muted' }, `${gone} is not at the table today`) : !chars.length ? h('p', { class: 'muted' }, 'No party yet') : null,
        h('div', { class: 'pick-grid' }, ...chars.map((c) => h('button', { class: `pick-card ${c.taken || c.asleep ? 'taken' : ''}`, style: c.color ? `--pcc:${c.color}` : '', onclick: async (e) => {
          if (c.taken) { toast(`${c.name} is already on ${c.taken}`); return; }
          // (audit PHONE-5) on a phone that went to sleep a moment ago: a second tap takes it over
          if (c.asleep && !(overArm && overArm.name === c.name && Date.now() - overArm.at < 3000)) { overArm = { name: c.name, at: Date.now() }; toast(`${c.name} is on ${c.asleep}. Tap again to take over`); return; }
          overArm = null;
          // (audit YM27) the card rings at once; other taps wait for the answer (at most 4 s)
          if (Date.now() - pickBusy < 4000) return;
          pickBusy = Date.now(); const card = e.currentTarget; const grid = card.parentNode;
          card.classList.add('chosen'); grid.classList.add('choosing');
          const r = await act('pick', { name: c.name }).catch(() => null);
          pickBusy = 0; card.classList.remove('chosen'); grid.classList.remove('choosing');
          if (!r || r.ok === false) fail(r);
        } }, h('div', { class: 'frame' }, face(c, 'pic')), h('b', {}, c.name), c.taken || c.asleep ? h('small', {}, `on ${c.taken || c.asleep}`) : null))));
    }

    // ----- where do you sit? the TV's top edge glows; push the stick toward it
    let calibrating = false; let calibClose = null; let calibKeep = 0;
    // (audit YM15) the seat set-up is a step of its own: Back leaves it (the first time: back to Who are you?), and the
    // picked face says "Not you?"
    const endCalib = () => { calibrating = false; clearInterval(calibKeep); calibKeep = 0; const c = calibClose; calibClose = null; if (c) c(); };
    let seatAsked = false; // (audit YM26: a seat older than 6 h is asked about once: "Same seat", or the stick for a new one)
    const seatOld = () => Date.now() - (Number(ls.get(KEYS.seatAt)) || 0) > 6 * 3600e3;
    function calibrate(same = false) {
      calibrating = true;
      root.className = 'ctl calib';
      act('calib', { on: true }).catch(() => null);
      // (audit YM27) the PC lets the edge go dark after 45 s: asked again every 30 s while this screen is up
      clearInterval(calibKeep); calibKeep = setInterval(() => { if (calibrating && root.isConnected && root.classList.contains('calib')) act('calib', { on: true }).catch(() => null); else { clearInterval(calibKeep); calibKeep = 0; } }, 30000);
      // a long side gives 0 or 180, an end 90 or 270; a corner seat its diagonal (only when clearly pushed that way)
      const stick = Stick({ onAim: () => {}, onRelease: (deg, raw) => { if (deg == null) return; const q = norm(Math.round(raw / 90) * 90); done(Math.abs(norm(raw - q + 180) - 180) <= 30 ? q : deg); } });
      const done = (deg) => {
        seat = deg; ls.set(KEYS.seat, String(seat)); ls.set(KEYS.seatAt, String(Date.now())); endCalib();
        act('calib', { on: false, seat }).catch(() => null); // (audit YV7: the PC keeps it with the character)
        toast('Seat set');
        if (C) draw(C, true);
      };
      // UI audit VE8: with a seat already set the button leaves it as it is ("Skip" set it back to the far side)
      const cancel = () => { endCalib(); if (seat != null) ls.set(KEYS.seatAt, String(Date.now())); act('calib', { on: false }).catch(() => null); if (C) draw(C, true); };
      const notMe = async () => { endCalib(); await act('calib', { on: false }).catch(() => null); selfUnpick = true; said(await act('unpick').catch(() => null)); }; // (the edge dark first: without a character the PC takes no calib)
      const first = seat == null;
      if (calibClose) { const c = calibClose; calibClose = null; c(); }
      const closer = layer(() => { if (calibClose !== closer || !calibrating) return; calibClose = null; if (first) notMe(); else cancel(); });
      calibClose = closer;
      const mine = C && C.me;
      put(root, mine ? h('div', { class: 'calib-who' }, face(mine, 'pic'), h('b', {}, mine.name), h('button', { class: 'notyou', onclick: notMe }, 'Not you?')) : null,
        h('h2', {}, 'Where do you sit?'),
        h('p', { class: 'muted' }, 'Push toward the glowing edge'),
        stick.el,
        first ? h('button', { class: 'pbtn', onclick: () => done(0) }, h('span', {}, 'Skip')) : same ? h('button', { class: 'pbtn primary same-seat', onclick: cancel }, h('span', {}, 'Same seat')) : h('button', { class: 'pbtn', onclick: cancel }, h('span', {}, 'Cancel')));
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
        ways: () => Object.keys(waysNow()).map((a) => norm(Number(a) + (seat || 0))).sort((a, b) => a - b),
        onAim: (deg) => { if (deg != null && (!me || !me.can)) return; act('aim', { dir: deg == null ? null : dirOf(deg), n: stamp() }).catch(() => null); }, // (audit YM3: no aim while it may not move)
        onRepeat: async (deg) => { // (audit YM8: held, it keeps stepping; in a fight it is the ghost that steps)
          if (!me || !me.can) return false;
          const r = await act('move', { dir: dirOf(deg), n: stamp() }).catch(() => null);
          if (!r || r.ok === false) { fail(r); return false; }
          act('aim', { dir: dirOf(deg), n: stamp() }).catch(() => null); // (the arrow on from where it stands now)
          return true;
        },
        onRelease: async (deg, raw, repeated) => {
          if (deg == null || repeated) { act('aim', { dir: null, n: stamp() }).catch(() => null); return; }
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
      keys();
      plan = h('div', { class: 'ctl-plan' });
      tabs = h('div', { class: 'dr-tabs' },
        h('button', { class: 'dr-tab', dataset: { k: 'char' }, 'aria-label': 'Character', onclick: () => togglePanel('char') }, ic('user')),
        h('button', { class: 'dr-tab', dataset: { k: 'bag' }, 'aria-label': 'Party bag', onclick: () => togglePanel('bag') }, ic('backpack'), h('i', { class: 'dr-new', hidden: true })),
        h('button', { class: 'dr-tab', dataset: { k: 'more' }, 'aria-label': 'More', onclick: () => togglePanel('more') }, ic('dots')));
    }

    // (audit YM12) the arrow keys steer like the stick: held, the TV shows the aim; let go, one step (two keys: a diagonal)
    function keys() {
      const ARROW = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
      const held = new Set(); let deg = null;
      const live = () => stick && stick.el.isConnected && !stick.el.hidden && !layers.length && !calibrating;
      const now = () => { let x = 0; let y = 0; for (const k of held) { x += ARROW[k][0]; y += ARROW[k][1]; } return x || y ? norm(Math.round(Math.atan2(x, -y) * 180 / Math.PI / 45) * 45) : null; };
      document.addEventListener('keydown', (e) => {
        if (!ARROW[e.key] || !live()) return;
        e.preventDefault();
        if (e.repeat || held.has(e.key)) return;
        held.add(e.key); deg = now();
        if (deg != null && me && me.can) act('aim', { dir: dirOf(deg), n: stamp() }).catch(() => null);
      });
      document.addEventListener('keyup', async (e) => {
        if (!ARROW[e.key] || !held.has(e.key)) return;
        e.preventDefault();
        const d = deg; held.delete(e.key);
        if (held.size) return; // (the step comes when the last key is let go: a diagonal is two keys)
        deg = null;
        if (d == null || !me || !me.can || !live()) { act('aim', { dir: null, n: stamp() }).catch(() => null); return; }
        const r = await act('move', { dir: dirOf(d), n: stamp() }).catch(() => null);
        if (!r || r.ok === false) fail(r);
      });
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
      const show = { end: !!(F && F.canEnd), aim: !!(me && me.token), cur: !!(F && me.token && me.can), ping: !!(R.pings && me && me.token) };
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
    // (audit YM12) a short flash when it arrived, a shake when refused
    const mark = (b, r) => { const c = r && r.ok !== false ? 'flash' : 'shake'; b.classList.remove('flash', 'shake'); void b.offsetWidth; b.classList.add(c); setTimeout(() => b.classList.remove(c), 600); };
    async function cornerTap(k, b) {
      if (b.hidden) return;
      vib();
      if (k === 'end') {
        if (!asking) { asking = true; paintCorners(); clearTimeout(askT); askT = setTimeout(() => { asking = false; paintCorners(); }, 3000); return; }
        asking = false; clearTimeout(askT); paintCorners();
        mark(b, await once(b, () => act('end')));
        return;
      }
      if (k === 'ping') {
        if (b.classList.contains('cool')) return;
        const r = await once(b, () => act('point'));
        mark(b, r);
        if (r && r.ok !== false) { b.classList.add('cool'); setTimeout(() => b.classList.remove('cool'), 1200); } // (audit YM12: the PC takes one Ping in 1.2 s)
        return;
      }
      const want = k === 'aim' ? 'aim' : 'cursor';
      const to = curMode() === want ? null : want;
      const held = me; const was = me && me.cursor; // (audit 25 Dec 2026: refused, no answer, or the second tap of a double tap: back to what the PC has. It was set to none: the pad went, the PC kept the cursor and took no step from the stick)
      if (me) me.cursor = to ? { mode: to, ok: true, pins: 0, text: null } : null; // (lit at once; the state follows)
      paintCorners(); showPad();
      const r = await once(b, () => act('cursor', { mode: to }));
      if ((!r || r.ok === false) && me && me === held) { me.cursor = was; paintCorners(); showPad(); }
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
        if (pid != null && !el.hasPointerCapture(pid)) pid = null; // (audit 25 Dec 2026: the screen was replaced under the thumb, as PH3 for the stick: no pointerup came, the pad stayed dead)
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
    // (audit YM12: "An enemy's turn" for one the players have not met; no "· wait")
    const turnWord = (who) => (who === '??' ? 'An enemy\'s turn' : !who || who === 'someone else' ? 'Not your turn' : `${who}'s turn`);
    // the status line: a text, or [text, the reason below it] (audit YM2: the fight shows also on a phone that may not move)
    function statusText() {
      const F = me.fight;
      const whyOf = () => (me.why === 'paused' && me.error) || WHY[me.why]; // (YV13: paused by a dark table, a break or the title says which)
      const noTok = (me.why === 'noToken' && me.error) || WHY.noToken; // (audit PHONE-14: on which floor it is)
      const why = !me.token ? noTok : me.why && me.why !== 'turn' && WHY[me.why] ? whyOf() : null;
      if (F && F.mine) {
        if (F.walking) return 'Walking …'; // (audit YM12)
        if (why) return ['Your turn', why];
        return F.stop || (me.cursor && me.cursor.mode === 'cursor' && !me.cursor.ok ? 'No way there' : 'Your turn'); // (12 Dec 2026: "Torvin stands there: walk on")
      }
      if (F) { const t = F.next ? 'You\'re next' : turnWord(F.who); return why ? [t, why] : t; } // (12 Dec 2026: "You're next", the hidden ones of the turn order left out)
      if (!me.token) return noTok;
      if (me.why && WHY[me.why]) return whyOf();
      if (me.cursor && me.cursor.mode === 'aim') return 'Aim';
      return me.can ? 'Your move' : me.error || '…';
    }

    // ----- the conditions on the token, as chips in one row ("+N" for those that do not fit)
    const COND_LOOK = { Blinded: ['eye-off', '#9bb0c4'], Charmed: ['heart', '#ff8fc8'], Concentrating: ['brain', '#b69cff'], Deafened: ['volume-off', '#9bb0c4'], Exhausted: ['hourglass', '#c9a27a'],
      Frightened: ['ghost', '#c7a6ff'], Grappled: ['hand-grab', '#d9b27a'], Grabbed: ['hand-grab', '#d9b27a'], Incapacitated: ['circle-off', '#a8a39a'], Invisible: ['eye-off', '#a8d8ff'], Hidden: ['eye-off', '#9bb0c4'],
      Paralyzed: ['bolt', '#ffd36a'], Petrified: ['mountain', '#b5aea0'], Poisoned: ['biohazard', '#8fd16a'], Sickened: ['biohazard', '#8fd16a'], Prone: ['arrow-bar-to-down', '#d9b27a'], Rage: ['flame', '#ff7a4d'],
      Restrained: ['link', '#d9b27a'], Immobilized: ['lock', '#d9b27a'], Stunned: ['stars', '#ffd36a'], Unconscious: ['user-off', '#d98a8a'], Sleeping: ['moon', '#8fa6c9'], Dying: ['heart-broken', '#ff6b5e'], Wounded: ['heart-broken', '#ff8a7a'],
      Doomed: ['skull', '#c7a6ff'], Drained: ['droplet', '#ff8a7a'], Clumsy: ['hand-stop', '#d9b27a'], Enfeebled: ['trending-down', '#c9a27a'], Stupefied: ['brain', '#b69cff'], Confused: ['spiral', '#c7a6ff'],
      Controlled: ['user-check', '#c7a6ff'], Dazzled: ['sun', '#ffd36a'], Concealed: ['cloud-fog', '#9bb0c4'], Fascinated: ['sparkles', '#ffd36a'], Fatigued: ['hourglass', '#c9a27a'], Fleeing: ['run', '#ffb347'],
      'Off-Guard': ['shield', '#ff8a7a'], 'Persistent Damage': ['flame', '#ff7a4d'], Quickened: ['bolt', '#7fe3a0'], Slowed: ['clock', '#9bb0c4'],
      // (review 14 Dec 2026) D&D's new debuffs and buffs, as the mock-up; Cyberpunk RED's states and injuries (a plain circle until now)
      Burning: ['flame', '#ff7a4d'], Cursed: ['pentagram', '#c7a6ff'], Hexed: ['hexagon', '#8fd16a'], Marked: ['target', '#ff8a7a'], Blessed: ['pray', '#ffd36a'],
      Dodging: ['arrows-left-right', '#7fe3a0'], Enlarged: ['arrows-maximize', '#ffb347'], Flying: ['feather', '#a8d8ff'], Hasted: ['bolt', '#7fe3a0'], Heroic: ['medal', '#ffb347'],
      Inspired: ['music', '#ffd36a'], Protected: ['shield-heart', '#ffe08a'], Shielded: ['shield-check', '#a8d8ff'],
      Suppressed: ['crosshair', '#d9b27a'], 'On fire': ['flame', '#ff7a4d'], 'Seriously wounded': ['heart-broken', '#ff8a7a'], 'Mortally wounded': ['heart-broken', '#ff6b5e'],
      'Broken arm': ['bone', '#ff8a7a'], 'Broken leg': ['bone', '#ff8a7a'], 'Broken ribs': ['bone', '#ff8a7a'], 'Lost arm': ['bone', '#ff6b5e'], 'Lost leg': ['bone', '#ff6b5e'],
      'Lost eye': ['eye-off', '#ff6b5e'], Concussion: ['stars', '#ff8a7a'], Whiplash: ['activity-heartbeat', '#ff8a7a'], Shrapnel: ['bomb', '#ff8a7a'] };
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
      if (k === 'bag') { bagNew = false; if (bagApi && bagApi.saw) setTimeout(() => bagApi.saw(), 0); } // (audit YM17: the tiles say New this once)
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
    function closePanel(keep) { if (closePanelFn) closePanelFn(keep === true); } // (keep: what opens next takes its place in the history)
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
      const sig = JSON.stringify([panelOpen, me.name, me.look, me.token && me.token.id, me.conds, me.condList, panelOpen === 'bag' ? list.map((x) => [x.url || x.id, x.mine, x.pname, x.text && x.text.title]) : 0, lefty, wantAwake()]);
      if (sig === panelSig) return;
      panelSig = sig;
      panelEl.dataset.k = panelOpen;
      if (panelOpen === 'char') {
        const L = me.look;
        const lookIc = L && L.pic ? h('img', { class: 'look-pic', src: smallFace(L.pic), alt: '', draggable: false, onerror: (e) => e.target.replaceWith(ic('swords')) }) : 'swords';
        const on = new Set((me.conds || []).map((c) => String(c).replace(/ \d+$/, '')));
        // (14 Dec 2026, Glinn) the switches are only what the player does himself; what the GM put on the token shows as plain chips
        const mine = new Set(me.condList || []);
        const gmc = me.token ? (me.conds || []).filter((c) => !mine.has(String(c).replace(/ \d+$/, ''))) : [];
        put(panelEl, h('h2', {}, me.name),
          L ? prow(lookIc, 'Fight picture', (e) => once(e.currentTarget, () => act('look')), swEl(L.on), 'look') : null,
          me.token ? prow('rotate-clockwise', 'Turn token', (e) => once(e.currentTarget, () => act('turn')), null, 'turn') : null,
          (me.condList && me.condList.length && me.token) || gmc.length ? h('div', { class: 'lbl' }, 'Conditions') : null,
          gmc.length ? h('div', { class: 'cgm' }, ...gmc.map(chip)) : null,
          me.condList && me.condList.length && me.token ? h('div', { class: 'ctoggles' }, ...me.condList.map((c) => {
            const [icn, col] = condLook(c);
            return h('button', { class: `ctog ${on.has(c) ? 'on' : ''}`, style: `--cc:${col}`, 'aria-pressed': String(on.has(c)), dataset: { c }, onclick: async (e) => { vib(); const b = e.currentTarget; b.classList.toggle('on'); const r = await once(b, () => act('cond', { name: c, on: !on.has(c) })); if ((!r || r.ok === false) && b.isConnected) b.classList.toggle('on'); } }, ic(icn), c);
          })) : null,
          prow('users', 'Change character', async () => { closePanel(); selfUnpick = true; said(await act('unpick').catch(() => null)); }, null, 'quiet'));
      } else if (panelOpen === 'bag') {
        put(panelEl, h('h2', {}, 'Party bag'),
          list.length ? h('div', { class: 'bag' }, ...list.map((x, i) => h('button', { class: `ho-tile${x.text ? ' ho-tile-text' : ''}`, 'aria-label': x.pname || `Handout ${i + 1}`, dataset: { url: x.url || x.id }, onclick: () => { closePanel(true); bagApi.show(x); } },
            x.text ? h('span', { class: `ho-tt look-${x.look || 'holo'}` }, ic('file-text'), h('b', {}, x.text.title || 'Text')) : h('img', { src: tileSrc(x.url), alt: '', draggable: false, loading: 'lazy', decoding: 'async' }), x.mine ? h('span', { class: 'ho-mine' }, 'Yours') : null, x.pname ? h('span', { class: 'ho-pname' }, x.pname) : null, bagApi.isNew && bagApi.isNew(x) ? h('span', { class: 'ho-new' }, 'New') : null)))
            : h('p', { class: 'muted' }, 'Empty'));
      } else {
        let armed = false; let armT = 0;
        const leave = prow('logout', 'Leave', async (e) => {
          const sp = e.currentTarget.querySelector('span');
          if (!armed) { armed = true; sp.textContent = 'Tap again to leave'; clearTimeout(armT); armT = setTimeout(() => { armed = false; sp.textContent = 'Leave'; }, 3000); return; } // (D3: back after 3 s, as in the sheet)
          clearTimeout(armT);
          closePanel(); await act('leave').catch(() => null); unpaired(true);
        }, null, 'leave');
        put(panelEl, h('div', { class: 'sheet-head' }, h('h2', {}, 'Settings'), h('button', { class: 'ib', 'aria-label': 'Close', onclick: () => closePanel() }, ic('x'))), // (D3: an X, as the sheets have)
          prow('compass', 'Seat', () => { closePanel(true); calibrate(); }, null, 'seat'),
          prow('hand-move', 'Left-handed', () => { lefty = !lefty; ls.set(KEYS.lefty, lefty ? '1' : null); layout(true); panelSig = ''; fillPanel(); }, swEl(lefty), 'lefty'),
          prow('sun', 'Keep the screen on', () => { const on = !wantAwake(); ls.set(KEYS.awake, on ? '1' : '0'); awake(on); panelSig = ''; fillPanel(); }, swEl(wantAwake()), 'awake'),
          document.fullscreenEnabled ? prow('maximize', 'Full screen', () => { closePanel(); document.documentElement.requestFullscreen().catch(() => {}); }) : null,
          otherPass() ? prow('layout-grid', 'GM deck', () => { closePanel(); switchRole(); }) : null, // (YV19)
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

    // (audit YM1) the turn order in a thin strip under the name: now, next, after (their faces, "??" for one not met;
    // as the TV shows them), and "Next: you" in the player's colour one turn ahead
    let orderEl = null; let orderSig = '';
    function drawOrder() {
      if (!orderEl) orderEl = h('div', { class: 'ctl-order' });
      const L = (C && C.order) || []; const nx = !!(me && me.fight && me.fight.next);
      const sig = JSON.stringify([L, nx]);
      if (sig === orderSig) return orderEl;
      orderSig = sig;
      orderEl.hidden = !L.length && !nx;
      const pic = (c) => (c.face ? h('img', { class: 'pic', src: smallFace(c.face), alt: '', draggable: false, onerror: (e) => e.target.replaceWith(initial(c.name, 'pic')) })
        : c.known === false ? h('div', { class: 'pic unknown' }, h('span', {}, '??')) : initial(c.name, 'pic'));
      put(orderEl, ...L.map((c) => h('span', { class: `ord ${c.cur ? 'cur' : ''} ${c.pc ? 'pc' : 'foe'}`, style: c.color ? `--oc:${c.color}` : '', title: c.name }, pic(c))),
        nx ? h('b', { class: 'ord-you' }, 'Next: you') : null);
      return orderEl;
    }
    // Prototype 6: your turn: the edge of the screen pulses in your colour for as long as it lasts; when it starts,
    // the phone says so in large letters for a moment (Prototype 8: no buzz). (audit YM2: also on a phone that may not move)
    function turnGlow() {
      const mine = !!(me && me.fight && me.fight.mine);
      root.classList.toggle('my-turn', mine);
      document.body.classList.toggle('turn-mine', mine); // (audit YV4: a band in your colour along an open handout, bag or menu)
      const key = mine ? me.fight.key : null;
      if (key && key !== turnKey) {
        const b = h('div', { class: 'turn-banner' }, h('b', {}, 'Your turn'), h('span', {}, `${me.fight.speed} ${(me.rules || {}).unit || 'ft'}`));
        document.body.append(b); setTimeout(() => b.remove(), 2300); // (YV4: over a handout or menu that is open)
      }
      turnKey = key;
    }
    // (audit YM12) Undo: a tap takes one step back; held half a second (its ring fills) it clears the whole way
    function undoBtn() {
      const b = ab('arrow-back-up', 'Undo', () => act('undo'), 'undo');
      let t = 0; let long = false;
      const stop = () => { clearTimeout(t); t = 0; b.classList.remove('hold'); };
      b.addEventListener('pointerdown', () => { long = false; stop(); b.classList.add('hold'); t = setTimeout(() => { t = 0; long = true; b.classList.remove('hold'); vib(); once(b, () => act('undo', { all: true })); }, 500); });
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, stop);
      b.addEventListener('click', (e) => { if (long) { e.stopImmediatePropagation(); long = false; } }, true);
      return b;
    }
    let whoSig = ''; let planSig = '';
    let lastName = null; let lastHanded = null; let selfUnpick = false; let awayName = null; let lastOn = null; let lastMoved = null; let lastPlan = null;
    function draw(ctl, force) {
      C = ctl;
      // O1 (open point): the seat set-up ends when it can't go on (moving by phone switched off, the character let go):
      // the flag stayed on and every later state was ignored, so the phone kept a stale screen until reloaded
      if (calibrating && (!C.me || !C.on)) { endCalib(); act('calib', { on: false }).catch(() => null); }
      if (!C.me || !C.on || C.closed) closePanel();
      // UI audit VE1: no campaign open on the PC: wait, and stay who you are
      if (C.closed) {
        me = null; turnGlow(); // (audit 25 Dec 2026: the turn's band stayed over every sheet)
        root.className = 'ctl wait';
        put(root, h('div', { class: 'msg' }, h('h2', {}, C.mine || 'Tablescape'), h('p', { class: 'muted' }, 'Waiting for the GM to open the campaign …')));
        return;
      }
      // (Beta 3.7) who you are comes first, also at a table with miniatures (moving by phone off): the DM's handouts
      // for single players find the right phone. Then the phone just says who it is.
      // (audit YM12) the GM changed this phone's character, or handed it a token: the phone says so
      { const nm = C.me ? C.me.name : null; const hd = C.me && C.me.token ? C.me.token.handed || null : null;
        if (lastName && nm && nm !== lastName) toast(`You are ${nm} now`);
        else if (lastName && !nm && !selfUnpick) { const c = (C.chars || []).find((x) => x.name === lastName); if (c && c.taken) toast(`${lastName} is on another phone now`); else if (!c && !C.closed) awayName = lastName; }
        else if (nm && nm === lastName && hd !== lastHanded) toast(hd ? `You move ${hd}` : `You move ${nm} again`);
        if (nm || !selfUnpick) selfUnpick = false;
        if (nm) awayName = null;
        lastName = nm; lastHanded = hd;
        // (audit YV8.3) the GM switches moving by phone on or off: the phone says so once
        if (nm && lastOn != null && !!C.on !== lastOn && !C.closed) toast(C.on ? 'You can move your token now' : 'Moving is off for now');
        if (!C.closed) lastOn = nm ? !!C.on : null;
        // (audit YM14) a path planned and not walked when the turn moved on: dropped, as before, and now said
        const PF = C.me && C.me.fight;
        const PK = PF ? PF.key : (C.me && C.me.fightAway) || null; // (another map on the TV: the path is kept)
        if (nm && lastPlan && PK !== lastPlan && !(PF && PF.walking)) toast('Path dropped');
        lastPlan = nm && (PF ? PF.mine && PF.ghost : PK && PK === lastPlan) ? PK : null; }
      if (!C.me) { me = null; turnGlow(); pick(C.chars || []); return; }
      if (!C.on) {
        me = C.me;
        root.className = 'ctl wait idle';
        root.style.setProperty('--pcc', me.color || 'var(--torch)');
        document.body.style.setProperty('--pcc', me.color || 'var(--torch)');
        const F = me.fight;
        put(root, h('div', { class: 'msg' }, h('div', { class: 'ctl-face idle-face', style: me.color ? `--pcc:${me.color}` : '' }, face(me, 'pic')), h('h2', {}, me.name), drawOrder(),
          h('p', { class: `muted ${F && F.mine ? 'idle-turn' : ''}` }, F ? (F.mine ? 'Your turn' : F.next ? 'You\'re next' : turnWord(F.who)) : 'Moving is off'))); // (audit YV8.8: a state, no sentence)
        turnGlow();
        return;
      }
      if (calibrating && !force) return;
      if (seat == null && C.me.seat != null) { seat = Number(C.me.seat); ls.set(KEYS.seat, String(seat)); ls.set(KEYS.seatAt, String(Date.now())); } // (audit YV7: a new phone takes the character's seat)
      if (seat == null) { calibrate(); return; }
      if (!seatAsked && seatOld()) { seatAsked = true; calibrate(true); return; } // (audit YM26: a new evening)
      seatAsked = true;
      if (!stick) build();
      if (who.parentNode !== root) { root.className = 'ctl drive'; put(root, who, status, cell, plan, tabs); turnKey = null; laySig = ''; }
      me = C.me; stick.turn(); // (the seat or the map's grid may be another)
      root.classList.toggle('can', !!me.can);
      // (UI audit VE12: the picture and the buttons are built anew only when they change)
      const hid = !!(me.token && me.token.hidden); // (audit YM6: the GM hides the token: the phone says so; the TV shows nothing of it)
      const handed = me.token && me.token.handed ? me.token.handed : null; // (audit YM16: the token a GM handed this phone, named for as long as it moves it)
      const ws = JSON.stringify([me.name, me.color, me.face, hid, handed]);
      if (ws !== whoSig) { whoSig = ws; chipSig = ''; put(who, h('div', { class: 'ctl-face', style: me.color ? `--pcc:${me.color}` : '' }, face(me, 'pic')), h('div', { class: 'ctl-names' }, h('b', {}, me.name, hid ? h('span', { class: 'ctl-hid' }, ic('eye-off'), 'Hidden') : null), handed ? h('small', { class: 'ctl-handed' }, `Moving ${handed}`) : null, chips, drawOrder())); }
      { const o = drawOrder(); const nm = who.querySelector('.ctl-names'); if (nm && o.parentNode !== nm) nm.append(o); }
      { const st = statusText(); if (Array.isArray(st)) put(status, st[0], h('small', { class: 'ctl-why' }, st[1])); else status.textContent = st; }
      status.className = `ctl-status ${me.fight && me.fight.mine && (me.fight.stop || (me.cursor && !me.cursor.ok)) ? 'block' : me.fight && me.fight.next ? 'next' : me.can ? 'ok' : me.why || ''}`;
      // (audit YM3, YM12) dimmed and still whenever it may not move, and while the token walks its path
      const stickOff = !me.token || !me.can || !!(me.fight && me.fight.walking);
      if (stickOff && stick.busy) stick.abort();
      stick.el.classList.toggle('off', stickOff);
      drawCentre();
      // (Glinn, 12 Dec 2026) in a fight, while a ghost is out (or pins): Undo and a big Move (grey where it may not stop, or no way)
      const F = mineF();
      const cur = me.cursor; const noWay = !!(cur && cur.mode === 'cursor' && !cur.ok);
      const ps = JSON.stringify(F ? [F.ghost, !!F.stop, noWay, cur ? cur.pins : 0] : null);
      if (ps !== planSig) {
        planSig = ps;
        put(plan, F && (F.ghost || (cur && cur.pins)) ? [undoBtn(), ab('walk', 'Move', () => act('go'), `move ${F.stop || noWay ? 'off' : ''}`)] : null);
      }
      paintCorners(); showPad(); paintTabs(); fillPanel();
      layout();
      root.style.setProperty('--pcc', me.color || 'var(--torch)');
      document.body.style.setProperty('--pcc', me.color || 'var(--torch)');
      turnGlow();
      // (audit YV8.6) the GM moved the token while the ghost was out: the ghost went, and the phone says why
      const mv = F ? F.moved || 0 : null;
      if (mv != null && lastMoved != null && mv > lastMoved) toast('The GM moved you');
      if (mv != null || !lastPlan) lastMoved = mv; // (another map on the TV with a path laid: kept, so a move by the GM meanwhile is said on the way back)
    }
    return { draw, fit, bag: (fresh) => { if (fresh && panelOpen !== 'bag') bagNew = true; paintTabs(); fillPanel(); },
      bagNew: (any, pulse) => { if (panelOpen === 'bag') { if (any && bagApi && bagApi.saw) setTimeout(() => bagApi.saw(), 0); return; } bagNew = any; paintTabs(); const t = pulse && any && tabs && tabs.querySelector('.dr-tab[data-k="bag"]'); if (t) { t.classList.remove('pulse'); void t.offsetWidth; t.classList.add('pulse'); } } };
  }

  boot();
})();
