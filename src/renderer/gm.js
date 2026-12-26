// Window bootstrap. The same page runs as the GM window or the table window.
'use strict';

const App = (() => {
  const { h, iconEl, $, round } = UI;
  const ts = window.ts;
  let S = null;
  let setupEl = null;
  let setupRefs = [];

  // (YT3) the window's X or Alt F4: "End tonight's session and close Tablescape?" (Keep playing · Close); a changed
  // session log can be exported on the way out. Esc or a click beside it is Keep playing.
  let closeAsking = false;
  function askClose(e) {
    if (closeAsking) return;
    closeAsking = true;
    ts.app('close.shown').catch(() => {});
    const sw = (label, on) => { const i = h('input', { type: 'checkbox', role: 'switch' }); i.checked = on; return [i, h('label', { class: 'ctl ctl-toggle' }, h('span', { class: 'ctl-label' }, label), i, h('span', { class: 'switch' }))]; };
    const [exp, expRow] = e.dirty ? sw('Export tonight\'s log', true) : [null, null];
    const [never, neverRow] = !e.live && e.dirty ? sw('Don\'t ask again', false) : [null, null];
    let said = false;
    const answer = (close) => { if (said) return; said = true; closeAsking = false; if (close) dlg.close(); ts.app('close.answer', { close, export: !!(exp && exp.checked), never: !!(never && never.checked) }).catch(() => {}); };
    const keep = h('button', { class: 'btn primary', onclick: () => { answer(false); dlg.close(); } }, 'Cancel'); // (YS23.2: the way out is always Cancel)
    const go = h('button', { class: 'btn danger', onclick: () => answer(true) }, 'Close');
    const dlg = UI.dialog(e.live ? 'End tonight\'s session and close Tablescape?' : 'Close Tablescape?',
      h('div', { class: 'stack' }, expRow, neverRow, h('div', { class: 'modal-actions' }, keep, go)), { onClose: () => answer(false) });
    setTimeout(() => keep.focus(), 0);
  }

  async function start() {
    await ts.init();
    if (ts.role === 'table') { const b = document.getElementById('boot'); if (b) b.remove(); Table.start(); return; }
    document.body.classList.add('gm');
    const root = document.getElementById('gm-root');
    root.hidden = false;
    UI.mount(document.getElementById('toasts'));
    Home.mount(document.getElementById('home'));
    Play.mount(document.getElementById('play'));
    ts.onGmState(apply);
    ts.onFps(liveTv);
    ts.onPatch((p) => Play.patch(p)); // (Speed 5, WE1: a thing of the map moved, alone)
    if (ts.onLoop) ts.onLoop((m) => Play.loopNews(m)); // (4 Dec 2026: Record a loop of the TV)
    // Beta 1: notes from the main process (a window loaded again, a save that failed, the TV back) on any screen
    ts.onEvent((e) => { if (e && e.kind === 'toast' && e.text) UI.toast(e.text, { kind: e.level === 'error' ? 'error' : undefined, ms: e.ms || 7000, action: e.retry ? { label: 'Try again', run: () => ts.app('save.retry').catch(() => {}) } : e.reopen ? { label: 'Open it again', run: () => ts.app('table.reload').catch(() => {}) } : e.openHere ? { label: 'Open here', run: () => ts.cmd('table.open') } : e.spotify ? { label: 'Open Spotify', run: () => ts.spotify('open', { what: 'app' }) } : null }); }); // (YT4: Try again) (YT10.6: Open it again) (YL34: Open Spotify) (YT13: Open here)
    ts.onEvent((e) => { if (e && e.kind === 'askClose') askClose(e); }); // (YT3)
    ts.onEvent((e) => { if (e && e.kind === 'campaigns') Home.show(); }); // (YA29: the demo came in after the list)
    SceneView.onResync = apply;
    TransferUI.start(); // 4.6: export and import, a .tablescape file opened with Tablescape
    AnimPill.start(); AnimBaker.start(); // 2.3: animated assets baked in the background, the maid shows it
    apply(await ts.state());
    await splash();
    // Prototype 21: just updated: What's new opens once
    ts.app('whatsnew').then(async (r) => { if (r && r.weak) await askPotato(); if (r && r.show) updateDone(); else if (r && r.first && typeof Guide === 'object') Guide.open('start'); }).catch(() => {}); // (YA28: a new install: First evening once)
    window.__tsReady = true; // used by the self-test
  }

  // (24 Dec 2026) the first start on a weak PC: asked once
  async function askPotato() {
    if (await UI.confirm('Start with Potato PC?', 'This PC may be too slow for the effects. Potato PC keeps the picture still and simple.', { ok: 'Potato PC', cancel: 'Not now', danger: false, icon: 'gauge' })) ts.settings({ basePreset: 'Potato PC', dmDetail: -25, tvDetail: -25 });
  }
  // Second Builder (second-spell-warmup): Options → Performance: spell areas by the graphics card, and why not when
  // this PC cannot (no graphics card, software graphics, too slow: then Try again times it once more)
  function spellGpuCtl(set, bind) {
    const line = h('div', { class: 'ctl-row map-quality spell-gpu-note', hidden: true });
    const show = () => {
      const st = typeof SpellGL === 'object' ? SpellGL.status() : { state: 'off', why: 'not here' };
      const sig = `${st.state}|${st.why}|${set().spellGpu}`;
      if (line.dataset.sig === sig) return;
      line.dataset.sig = sig;
      line.innerHTML = '';
      const bad = set().spellGpu !== false && ['slow', 'off', 'failed'].includes(st.state);
      line.hidden = !bad;
      if (!bad) return;
      line.append(iconEl('gauge'), h('span', { class: 'grow' }, `Simple ${FXDATA.areaWord()} on this computer: ${st.why}`));
      if (st.state !== 'off') line.append(h('button', { class: 'btn small', onclick: () => SpellGL.retry().then(() => { line.dataset.sig = ''; show(); }) }, 'Try again'));
    };
    bind(show);
    if (typeof SpellGL === 'object') SpellGL.warm().then(() => { line.dataset.sig = ''; show(); });
    return h('div', { class: 'stack' },
      toggleCtl(bind, { label: `Realistic ${FXDATA.areaWord()} (graphics card)`, get: () => set().spellGpu !== false, set: (v) => ts.settings({ spellGpu: v }) }),
      line);
  }

  // Beta 3.17: the start. The name stands still on its own for a moment, then fades out and the home fades in. A click
  // or a key skips it; a slow start keeps it until the GM screen is ready. (Not in the self-test.)
  async function splash() {
    const boot = document.getElementById('boot');
    if (!boot) return;
    const about = await ts.app('about').catch(() => null);
    if (!(about && about.test)) {
      const until = (window.__bootAt || 0) + 2000; // (0.5 s to fade in, then 1.5 s still)
      // Second Builder (second-spell-warmup): the bar fills while the spells' program is built (at most 15 s, then the
      // home comes and it goes on in the background; a click or a key still skips)
      const bar = boot.querySelector('.splash-bar i');
      let ready = typeof SpellGL !== 'object';
      const cap = new Promise((r) => setTimeout(r, Math.max(0, (window.__bootAt || 0) + 15000 - performance.now())));
      const warm = ready ? Promise.resolve() : Promise.race([SpellGL.warm(), cap]).then(() => { ready = true; });
      const fill = () => {
        if (!bar || !boot.isConnected) return;
        const ms = performance.now() - (window.__bootAt || 0);
        bar.style.width = `${ready ? 100 : Math.round(92 * (1 - Math.exp(-ms / 3500)))}%`;
        if (!ready) requestAnimationFrame(fill);
      };
      fill();
      await new Promise((res) => {
        let tm = 0; let gone = false;
        const done = () => { if (gone) return; gone = true; clearTimeout(tm); window.removeEventListener('keydown', skip, true); window.removeEventListener('pointerdown', skip, true); res(); };
        const skip = (e) => { e.preventDefault(); e.stopPropagation(); done(); };
        warm.then(() => { fill(); tm = setTimeout(done, Math.max(250, until - performance.now())); }); // (a moment to see the bar full)
        window.addEventListener('keydown', skip, true);
        window.addEventListener('pointerdown', skip, true);
      });
    }
    boot.classList.add('gone');
    document.body.classList.add('after-splash');
    setTimeout(() => boot.remove(), 600);
  }

  let notesText = ''; // (Speed 5, WE1: the session log comes only when it changed; "same": the one this screen has)
  let belowWas = null; // (Floors, batch 3, S10: the floor below comes only when it changed; "same": the one this screen has)
  function apply(s) {
    const nt = s.campaign && s.campaign.notes;
    if (nt) { if (nt.same) nt.text = notesText; else notesText = nt.text || ''; }
    if (s.below && s.below.same) { s.below = belowWas && belowWas.map && belowWas.map.id === s.below.id ? belowWas : null; if (!s.below) SceneView.needResync(); }
    else belowWas = s.below || null;
    const prevScreen = S && S.screen;
    S = s;
    document.body.dataset.screen = s.screen;
    document.documentElement.dataset.icons = s.settings && s.settings.icons === 'plain' ? 'plain' : 'own'; // (This screen → Icons)
    document.body.classList.toggle('corners-sharp', !(s.settings && s.settings.corners === 'round')); // (Beta 3.68: Options → This screen → Corners; Sharp unless Round is picked)
    document.getElementById('home').hidden = s.screen !== 'home' && s.screen !== 'campaign';
    document.getElementById('play').hidden = s.screen !== 'play';
    if (s.screen === 'play' && (prevScreen === 'home' || prevScreen === 'campaign')) { const pl = document.getElementById('play'); pl.classList.remove('pl-back'); void pl.offsetWidth; pl.classList.add('pl-back'); } // (YA31: back to the maps, the same short fade)
    Play.setActive(s.screen === 'play');
    Home.active(s.screen === 'home' || s.screen === 'campaign');
    if (s.screen === 'home' || s.screen === 'campaign') Home.update(s, prevScreen); // (Beta 3.17: one home screen for both)
    else { Play.update(s); Home.see(s); } // (Beta 3.18: Campaign settings on the maps use the home's parts)
    if (setupEl && optScope === 'camp' && !s.campaign) closeOptions(); // (the campaign closed or was deleted)
    refreshOptions();
    renderUpdate(s.update);
    if (typeof Guide === 'object' && Guide.update) Guide.update(s.update); // (YQ28.2)
  }

  // Prototype 21: updates, next to the version on the start screen and a campaign's page (nothing on the maps: there
  // you prepare or run a session). Check for updates; the maid runs along while it downloads; ready: Restart now
  // (it installs without a window, then Tablescape opens again) or it installs when Tablescape closes.
  let updEl = null; let updManualAt = 0; let updTimer = 0; let lastU = null;
  function renderUpdate(u) {
    if (u !== undefined) lastU = u;
    u = lastU;
    const slot = document.querySelector('#home .upd-slot');
    if (!slot || !u || u.status === 'off') { if (updEl) updEl.remove(); return; }
    if (!updEl) updEl = h('span', { class: 'upd', role: 'status' });
    const el = updEl;
    if (el.parentNode !== slot) slot.append(el);
    const st = u.status;
    const okNow = st === 'latest' && Date.now() - updManualAt < 5000;
    const sig = JSON.stringify([st, u.version, u.percent, okNow, u.error, u.failed, !!u.quiet, !!u.later, !!u.notes]);
    if (el.dataset.sig === sig) return;
    el.dataset.sig = sig;
    el.className = `upd upd-${st}`;
    const check = () => {
      updManualAt = Date.now();
      ts.app('update.check').then((r) => { if (r && !r.ok && r.error) UI.toast(r.error, { kind: 'error' }); });
      clearTimeout(updTimer); updTimer = setTimeout(() => { if (updEl) updEl.dataset.sig = ''; renderUpdate(); }, 5200);
    };
    const maid = (src, cls = '') => h('img', { class: `upd-maid ${cls}`, src, alt: '' });
    // Beta 3.9: Check for updates is always there, whatever else the line says (before, it gave way to the offer of a
    // new version, the download and the rest). While a check or a download runs, and with an update waiting to be
    // installed, it can't be pressed: there is nothing to look for then.
    const busy = st === 'checking' || st === 'downloading' || st === 'ready';
    const checkBtn = h('button', { class: `btn small ghost upd-btn upd-check${st === 'checking' ? ' busy' : ''}`, 'data-tip': st === 'downloading' || st === 'ready' ? 'An update is on its way' : 'Look for a new version of Tablescape', onclick: check }, iconEl('refresh'), 'Check for updates'); // (YA36: the greyed button says why)
    checkBtn.disabled = busy;
    const show = (...rest) => el.replaceChildren(checkBtn, ...rest);
    if (st === 'checking') { show(h('span', { class: 'upd-state' }, 'Looking …')); return; }
    if (okNow) { show(h('span', { class: 'upd-state ok' }, iconEl('check'), 'Up to date')); return; }
    if (st === 'downloading') {
      const k = Math.min(1, Math.max(0, (u.percent || 0) / 100));
      const track = h('span', { class: 'anim-track upd-track', style: `--k:${k.toFixed(3)}` }, h('span', { class: 'anim-fill' }), maid('maid-run.webp', 'anim-maid'));
      show(track, h('span', { class: 'upd-text' }, h('b', {}, u.label || u.version), ` · ${u.percent || 0} %`),
        h('button', { class: 'icon-btn upd-cancel', 'aria-label': 'Stop the download', 'data-tip': 'Stop the download', onclick: () => ts.app('update.cancel') }, iconEl('x'))); // (YQ19)
      return;
    }
    const name = h('b', {}, u.label || u.version);
    const notes = u.notes ? h('button', { class: 'icon-btn', 'aria-label': 'What\'s new', 'data-tip': `What's new in ${u.label || u.version}`, onclick: () => updNotes(u) }, iconEl('sparkles')) : '';
    // Prototype 26: a new version asks first; "Not now" leaves a quiet button
    if (st === 'available') {
      const get = async () => { const r = await ts.app('update.download'); if (!r || !r.ok) UI.toast('The update could not be started', { kind: 'error' }); };
      // Beta 3.9: the new version on GitHub (its notes, the installer, the code), to look at it before it is installed
      const onHub = h('button', { class: 'btn small ghost upd-hub', 'data-link': 'release', 'data-tip': 'The new version on GitHub: what\'s new, the installer, the code', onclick: () => ts.app('link.open', { to: 'release' }) }, iconEl('brand-github'), 'Check on GitHub');
      if (u.quiet) { show(h('button', { class: 'btn small ghost upd-btn', 'data-tip': 'Download and install it', onclick: get }, iconEl('download'), `${u.label || u.version} available`), onHub, notes); return; }
      show(maid('maid.webp'), h('span', { class: 'upd-text' }, name, ' is available. Install now?'),
        h('button', { class: 'btn small primary', onclick: get }, 'Yes'),
        h('button', { class: 'btn small ghost', onclick: () => ts.app('update.later') }, 'Not now'), onHub, notes);
      return;
    }
    if (st === 'ready') {
      const restart = async () => {
        // (audit YA27: it closed Tablescape and the table at once, also mid-session)
        if (S && S.campaign && S.campaign.session && !(await UI.confirm('Restart now?', 'The session ends and the table closes until Tablescape is back.', { ok: 'Restart now', danger: true }))) return;
        const r = await ts.app('update.install'); if (r && r.canceled) return; if (!r || !r.ok) UI.toast((r && r.error) || 'The update is not ready yet', { kind: 'error' }); }; // (audit 25 Dec 2026: a campaign that cannot be saved says so)
      const tip = 'Installs the update and opens Tablescape again';
      if (u.later) {
        show(maid('maid.webp'), h('span', { class: 'upd-text' }, name, ' installs when you close Tablescape'),
          h('button', { class: 'btn small ghost', 'data-tip': tip, onclick: restart }, iconEl('refresh'), 'Restart now'), notes);
        return;
      }
      show(h('span', { class: 'upd-cheer' }, maid('maid-success.webp')), h('span', { class: 'upd-text' }, name, ' is ready. Restart now?'),
        h('button', { class: 'btn small primary', 'data-tip': tip, onclick: restart }, iconEl('refresh'), 'Restart now'),
        h('button', { class: 'btn small ghost', 'data-tip': 'It installs when you close Tablescape', onclick: () => ts.app('update.later') }, 'Later'), notes);
      return;
    }
    if (st === 'error' && u.failed === 'download') { // (audit YA26: its own words, and Try again)
      show(maid('maid-worried.webp', 'worried'), h('span', { class: 'upd-text', 'data-tip': u.error || '' }, 'The download stopped'), // (YQ19: the words name the step that broke)
        h('button', { class: 'btn small ghost', onclick: async () => { const r = await ts.app('update.download'); if (!r || !r.ok) UI.toast('The update could not be started', { kind: 'error' }); } }, iconEl('refresh'), 'Try again'));
      return;
    }
    if (st === 'error') { show(maid('maid-worried.webp', 'worried'), h('span', { class: 'upd-text', 'data-tip': u.error || '' }, 'Couldn\'t check for updates')); return; }
    show();
  }
  // the first start after an update: the maid gives a thumbs up; the changelog if you like
  function updateDone() {
    const label = (S && S.update && S.update.currentLabel) || '';
    let dlg = null;
    // G5 (open point): the new version's highlights right on the card, once; every change in the Guide
    const top = label ? Guide.highlights(label) : [];
    const body = h('div', { class: 'upd-done' },
      h('img', { class: 'upd-done-maid', src: 'maid-success.webp', alt: '' }),
      h('div', { class: 'upd-done-txt' },
        h('h2', {}, top.length ? `Now on Tablescape ${label}` : 'Update successful'),
        ...(top.length ? [h('ul', { class: 'upd-done-top' }, ...top.map((t) => h('li', {}, t))),
          h('div', { class: 'modal-actions' },
            h('button', { class: 'btn', onclick: () => { dlg.close(); Guide.open('news'); } }, iconEl('sparkles'), 'All changes'),
            h('button', { class: 'btn primary', onclick: () => dlg.close() }, 'OK'))]
          : [h('p', {}, label ? `Tablescape is now on ${label}.` : 'Tablescape is up to date.'),
            h('p', { class: 'upd-done-q' }, 'Look at what\'s new?'),
            h('div', { class: 'modal-actions' },
              h('button', { class: 'btn', onclick: () => dlg.close() }, 'Cancel'), // (YS23.2)
              h('button', { class: 'btn primary', onclick: () => { dlg.close(); Guide.open('news'); } }, iconEl('sparkles'), 'Yes, show me'))])));
    dlg = UI.dialog('', body);
    dlg.el.classList.add('upd-done-dlg');
  }
  // the new version's notes (its What's new), before restarting
  function updNotes(u) {
    const lines = String(u.notes || '').replace(/<[^>]+>/g, '\n').split('\n').map((x) => x.trim()).filter(Boolean);
    const items = lines.filter((x) => /^[-*•]/.test(x)).map((x) => x.replace(/^[-*•]\s*/, ''));
    UI.dialog(`What's new in ${u.label || u.version}`, h('div', { class: 'stack upd-notes' },
      items.length ? h('ul', {}, ...items.map((x) => h('li', {}, x))) : h('p', {}, lines.join(' '))));
  }

  // ---------------------------------------------------------------------
  // The TV's own settings: shown in Options (on the start screen and on the maps)
  // ---------------------------------------------------------------------
  // parts: 'screen' (TV, open, size, calibration, blackout) or 'hud' (TV text and panels): Options → TV and → Players
  function tablePanel(getS, bind, part = 'all') {
    const st = () => getS();
    const select = UI.pick({ 'aria-label': 'TV or projector', onchange: (e) => ts.settings({ playerDisplayId: Number(e.target.value) }) });
    bind(() => {
      const v = st().view;
      const opts = v.displays.map((d) => `<option value="${d.id}">${UI.esc(d.name)}</option>`).join('');
      if (select.dataset.opts !== opts) { select.innerHTML = opts; select.dataset.opts = opts; }
      select.value = String(v.playerDisplayId);
    });
    // (YV10) with one screen an open table window can hide behind this one: the button brings it back, a small Close beside it
    const shows = () => st().table.open && st().view.windowed;
    const askClose = () => (typeof Play === 'object' && Play.askCloseTable ? Play.askCloseTable() : ts.cmd('table.close')); // (YT20.1: closing asks first, as in the TV box)
    const openBtn = h('button', { class: 'btn wide', style: 'flex: 1 1 0; width: auto', onclick: () => (shows() ? ts.cmd('table.open') : st().table.open ? askClose() : ts.cmd('table.toggle')) });
    const closeWin = h('button', { class: 'btn small', onclick: () => askClose() }, 'Close');
    bind(() => {
      const open = st().table.open;
      openBtn.innerHTML = '';
      openBtn.classList.toggle('primary', !open);
      openBtn.append(iconEl('device-tv'), shows() ? 'Show table window' : open ? 'Close table window' : 'Open table window');
      closeWin.hidden = !shows();
    });
    const oneScreen = h('p', { class: 'hint warn-text' }, 'One screen found. TV plugged in? Windows+P → Extend. Until then the table opens as a normal window.');
    bind(() => { oneScreen.hidden = !st().view.windowed; });

    const diag = h('input', { type: 'number', min: 10, max: 300, step: 0.5, 'aria-label': 'Screen diagonal in inches', onchange: (e) => ts.settings({ diagonal: Number(e.target.value) }) });
    bind(() => { if (document.activeElement !== diag) diag.value = st().view.diagonal; });
    // (YQ21.3) calibrated, the diagonal changes nothing: grey, and the way back to it beside it
    const useDiag = h('button', { class: 'btn small ghost', onclick: () => ts.settings({ ppi: null }) }, 'Use the diagonal');
    bind(() => { const cal = !!st().view.calibrated && !st().table.calibrating; diag.disabled = cal; useDiag.hidden = !cal; });
    const sizeInfo = h('p', { class: 'hint' });
    bind(() => {
      const v = st().view;
      sizeInfo.textContent = `${v.calibrated ? 'Calibrated' : 'From the diagonal'}: one inch is ${round(v.ppi, 1)} pixels. The table is ${round(v.inches.w, 1)} × ${round(v.inches.h, 1)} inches.`;
    });

    // calibration
    const calBox = h('div', { class: 'calib-box stack', dataset: { flash: 'calibrate' } }); // (YQ26.1: the Table check's Calibrate lights it)
    bind(() => {
      const on = st().table.calibrating;
      if (calBox.dataset.on === String(on)) return;
      calBox.dataset.on = String(on);
      calBox.innerHTML = '';
      if (!on) {
        calBox.append(h('button', { class: 'btn wide', onclick: () => ts.cmd('table.calibrate', { on: true }) }, iconEl('credit-card'), 'Calibrate with a bank card'));
        return;
      }
      const ppiNow = () => st().view.ppi;
      const nudge = (f) => ts.settings({ ppi: ppiNow() * f });
      const sl = h('input', { type: 'range', min: 10, max: 250, step: 0.05, 'aria-label': 'Pixels per inch' });
      // (audit YO17) the slider covers 30 % around the TV's size from its diagonal (wider when the frame already is)
      const range = () => {
        const v = st().view; const d = Math.hypot(v.world.w, v.world.h) / Math.max(1, v.diagonal || 43); const p = ppiNow();
        sl.min = String(Math.round(Math.min(d * 0.7, p) * 100) / 100); sl.max = String(Math.round(Math.max(d * 1.3, p) * 100) / 100);
      };
      const showPpi = () => { if (document.activeElement !== sl) { range(); sl.value = ppiNow(); } };
      sl.addEventListener('input', () => ts.settings({ ppi: Number(sl.value) }));
      setupRefs.push(showPpi);
      bind(showPpi);
      // (audit YO17) arrow keys and + / - step the frame 0.4 % (Shift: 2 %) on the slider and the - / + buttons
      let kp = 0; let kt = 0; // (held keys step from the last value sent, not from a state that has not come back yet)
      calBox.addEventListener('keydown', (e) => {
        const up = ['ArrowRight', 'ArrowUp', '+', '='].includes(e.key); const down = ['ArrowLeft', 'ArrowDown', '-', '_'].includes(e.key);
        if (!up && !down) return;
        e.preventDefault(); e.stopPropagation();
        const f = e.shiftKey ? 1.02 : 1.004;
        kp = (performance.now() - kt < 1500 && kp ? kp : ppiNow()) * (up ? f : 1 / f); kt = performance.now();
        ts.settings({ ppi: kp });
        if (document.activeElement === sl) { range(); sl.min = String(Math.min(Number(sl.min), kp)); sl.max = String(Math.max(Number(sl.max), kp)); sl.value = kp; }
      });
      calBox.append(
        h('p', { class: 'hint' }, 'Hold any bank or ID card flat against the TV. Make the frame on the TV exactly as big as the card.'),
        h('div', { class: 'ctl-row calib-size' },
          h('button', { class: 'icon-btn big', 'aria-label': 'Frame smaller', 'data-tip': 'Smaller', onclick: () => nudge(1 / 1.004) }, iconEl('minus')),
          sl,
          h('button', { class: 'icon-btn big', 'aria-label': 'Frame bigger', 'data-tip': 'Bigger', onclick: () => nudge(1.004) }, iconEl('plus'))),
        h('div', { class: 'ctl-row' },
          h('button', { class: 'btn primary', onclick: () => ts.cmd('table.calibrate', { on: false }) }, iconEl('check'), 'Done'),
          h('button', { class: 'btn ghost', onclick: () => {
            // (YO24.3: a careful calibration is one click from gone: a message with Undo brings it back)
            const was = st().view.calibrated;
            ts.settings({ ppi: null });
            if (was) UI.toast('Size from the diagonal', { ms: 10000, undo: () => ts.settings({ ppiBack: true }) }); // (25 Dec 2026: back to the TV it was taken from)
          } }, 'Use the diagonal instead')));
    });

    // size of the text and panels on the TV (round, countdowns, turn order, markers); the map keeps its real size
    const hudOut = h('output');
    const hud = h('input', { type: 'range', min: 0.5, max: 2, step: 0.05, 'aria-label': 'Text on the table' });
    let hudT = 0;
    hud.addEventListener('input', () => {
      hudOut.textContent = `${Math.round(Number(hud.value) * 100)}%`;
      clearTimeout(hudT);
      hudT = setTimeout(() => ts.settings({ hudScale: Number(hud.value) }), 60);
    });
    const hudKit = UI.rangeKit(hud, hudOut, { fmt: (v) => `${Math.round(v * 100)}%`, label: 'Text on the table', def: 1 }); // (YS9, YS15)
    bind(() => {
      const v = (st().settings && st().settings.hudScale) || 1;
      if (document.activeElement !== hud) hud.value = v;
      hudOut.textContent = `${Math.round(Number(hud.value) * 100)}%`;
      hudKit.sync();
    });
    const hudBox = h('div', { class: 'stack' },
      h('label', { class: 'ctl ctl-slider has-def' }, h('span', { class: 'ctl-label' }, 'Text on the table'), hud, hudOut, hudKit.back));

    const black = h('input', { type: 'checkbox', role: 'switch', onchange: (e) => ts.cmd('table.blackout', { on: e.target.checked }) });
    bind(() => { black.checked = !!st().table.blackout; black.disabled = !st().table.open; });
    const blackBox = [h('label', { class: 'ctl ctl-toggle' }, h('span', { class: 'ctl-label' }, 'Blackout'), black, h('span', { class: 'switch' }))];

    const screen = [h('label', { class: 'ctl' }, h('span', { class: 'ctl-label' }, 'TV or projector'), select), oneScreen, h('div', { class: 'ctl-row' }, openBtn, closeWin), h('div', { class: 'pop-sep' }),
      h('label', { class: 'ctl' }, h('span', { class: 'ctl-label' }, 'Screen diagonal in inches'), h('div', { class: 'ctl-row' }, diag, useDiag)), calBox, sizeInfo];
    if (part === 'screen') return h('div', { class: 'stack' }, ...screen); // Third Builder (third-small-labels): G3, no live Blackout switch in Options (B, the preview and the home menu have it)
    if (part === 'hud') return hudBox;
    return h('div', { class: 'stack' }, ...screen, h('div', { class: 'pop-sep' }), ...blackBox);
  }
  // Beta 1: where the library is, and moving it (everything is copied, then the old folder is removed and the app starts again)
  function libraryBox(bind) {
    const pathEl = h('code', { class: 'lib-path' });
    bind(() => { const r = S && S.view && S.view.libraryRoot; if (pathEl.textContent !== (r || '')) pathEl.textContent = r || ''; });
    const move = h('button', { class: 'btn small', onclick: async () => {
      // (UI audit VJ7: a sign that it is at work; YR21: how far it is, and Stop)
      const say = h('span', { class: 'lib-move-say' });
      const stop = h('button', { class: 'btn small', hidden: true, onclick: () => { stop.disabled = true; ts.app('library.moveStop'); } }, iconEl('player-stop'), 'Stop');
      let el = null;
      const GB = (b) => (b / 2 ** 30 >= 1 ? `${(b / 2 ** 30).toFixed(1)} GB` : `${Math.round(b / 2 ** 20)} MB`);
      const off = ts.onEvent((e) => {
        if (!e || e.kind !== 'libraryMove') return;
        if (e.phase === 'end') { if (el) el.remove(); el = null; return; }
        if (!el) { el = h('div', { class: 'loader-back' }, h('div', { class: 'lib-move' }, UI.loader('Moving the library …', { big: true }), say, stop)); document.body.append(el); }
        if (e.phase === 'count') say.textContent = `Counting: ${e.files} files, ${GB(e.bytes)}`;
        else { const unit = e.total / 2 ** 30 >= 1; say.textContent = unit ? `${(e.done / 2 ** 30).toFixed(1)} of ${GB(e.total)}` : `${Math.round(e.done / 2 ** 20)} of ${GB(e.total)}`; stop.hidden = false; }
      });
      let r = null;
      try { r = await ts.app('library.move'); } finally { off(); if (el) el.remove(); }
      if (r && r.stopped) { UI.toast('Stopped: the library stays where it was', { ms: 3000 }); return; }
      if (!r || r.canceled) return;
      if (!r.ok) { UI.toast(r.error || 'That did not work.', { kind: 'error' }); return; }
    } }, iconEl('folder'), 'Move the library…');
    const demo = h('button', { class: 'btn small opt-demo', onclick: () => TransferUI.importDemo() }, iconEl('plus'), 'Add the demo campaigns');
    return h('div', { class: 'stack' },
      h('div', { class: 'ctl', 'data-tip': 'Your maps, tokens, sounds and campaigns' }, h('span', { class: 'ctl-label' }, 'Your library'), // (UI audit VJ10)
        h('div', { class: 'ctl-row' }, pathEl, h('button', { class: 'btn small ghost', onclick: () => ts.library('open') }, 'Open')),
        h('div', { class: 'ctl-row' }, move)),
      h('div', { class: 'ctl' }, h('span', { class: 'ctl-label' }, 'Demo campaign'), h('div', { class: 'ctl-row' }, demo)));
  }

  // small controls for Options (the play screen has its own set; these work on the start screen too)
  function segCtl(bind, o) {
    const label = h('span', { class: 'ctl-label' }, o.label);
    const wrap = h('div', { class: o.cls ? `seg ${o.cls}` : 'seg', role: 'radiogroup', 'aria-label': o.label || '' });
    for (const opt of o.options) {
      wrap.append(h('button', { class: 'seg-btn', role: 'radio', dataset: { v: String(opt.value) }, 'data-tip': opt.tip || null, 'aria-label': opt.label, onclick: () => o.set(opt.value) },
        opt.icon ? iconEl(opt.icon) : null, h('span', {}, opt.label)));
    }
    bind(() => { const v = String(o.get()); let any = false; for (const b of wrap.children) { const on = b.dataset.v === v; any = any || on; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); } if (o.custom) label.dataset.custom = any ? '' : typeof o.custom === 'function' ? o.custom() : o.custom; UI.segRove(wrap); }); // (YS12.4: one Tab stop, Left and Right pick; YQ24.1: none lit says Custom)
    UI.segKeys(wrap);
    const el = h('div', { class: 'ctl' }, label, wrap);
    if (o.off) bind(() => { const off = !!o.off(); el.classList.toggle('ctl-grey', off); for (const b of wrap.children) b.disabled = off; }); // (YO23: greyed while it does nothing)
    return el;
  }
  function sliderCtl(bind, o) { return UI.slider(bind, o); } // (YS9, YS15: the same slider as the play screen's)
  function toggleCtl(bind, o) {
    const input = h('input', { type: 'checkbox', role: 'switch' });
    input.addEventListener('change', () => o.set(input.checked));
    bind(() => { input.checked = !!o.get(); });
    const el = h('label', { class: 'ctl ctl-toggle', 'data-tip': o.tip || null }, h('span', { class: 'ctl-label' }, o.label), input, h('span', { class: 'switch' })); // (R8: o.tip, what a hint line said)
    if (o.off) bind(() => { const off = !!o.off(); el.classList.toggle('ctl-grey', off); input.disabled = off; }); // (YO23: greyed while it does nothing)
    return el;
  }

  // Options → Picture: brightness, contrast, gamma, saturation, warmth and black level for this TV
  const PIC_DEF = { brightness: 1, contrast: 1, gamma: 1, saturation: 1, warmth: 0, black: 0 };
  function picturePanel(getS, bind) {
    const st = () => getS();
    const pic = () => ({ ...PIC_DEF, ...((st().settings && st().settings.picture) || {}) });
    const key = () => st().view.tvKey;
    // at most one change a frame while dragging
    let q = null;
    const set = (k, v) => {
      if (q) { q[k] = v; return; }
      q = { [k]: v };
      requestAnimationFrame(() => { const p = q; q = null; ts.settings({ picture: { key: key(), ...p } }); });
    };
    const pct = (v) => `${Math.round(v * 100)}%`;
    const tvName = h('p', { class: 'hint' });
    bind(() => {
      const v = st().view;
      const d = v.displays.find((x) => x.id === v.playerDisplayId);
      tvName.textContent = v.windowed ? 'For the table window on this screen.' : `For ${d ? d.name.replace(/ – this screen$/, '') : 'this TV'}.`;
    });
    // 4.3.1: the reference picture (real maps) to set it by; the test pattern is gone
    const test = toggleCtl(bind, { label: 'Reference picture on the TV', get: () => !!st().testPicture, set: (v) => ts.cmd('table.test', { on: v, kind: 'reference' }) });
    // (YQ21.6) a closed TV changes silently: the way to open it, while it is closed
    const openRow = h('div', { class: 'ctl-row' }, h('button', { class: 'btn small primary', onclick: () => ts.cmd('table.open') }, iconEl('device-tv'), 'Open table window'));
    bind(() => { openRow.hidden = !!st().table.open; });
    // (YO24.3, YQ21.4) Reset throws away careful settings: a message with Undo puts all six back (no message when nothing was set)
    const reset = () => {
      const was = pic(); const k = key();
      ts.settings({ picture: { key: k, reset: true } });
      if (Object.keys(PIC_DEF).some((x) => Math.abs((was[x] ?? PIC_DEF[x]) - PIC_DEF[x]) > 1e-6)) UI.toast('Picture reset', { ms: 10000, undo: () => ts.settings({ picture: { key: k, ...Object.fromEntries(Object.keys(PIC_DEF).map((x) => [x, was[x]])) } }) });
    };
    return h('div', { class: 'stack pic-panel' },
      tvName, openRow,
      sliderCtl(bind, { label: 'Brightness', icon: 'sun', def: PIC_DEF.brightness, min: 0.5, max: 1.6, step: 0.01, get: () => pic().brightness, set: (v) => set('brightness', v), fmt: pct }),
      sliderCtl(bind, { label: 'Contrast', icon: 'contrast', def: PIC_DEF.contrast, min: 0.5, max: 1.6, step: 0.01, get: () => pic().contrast, set: (v) => set('contrast', v), fmt: pct }),
      sliderCtl(bind, { label: 'Gamma', icon: 'circle-half-2', def: PIC_DEF.gamma, min: 0.5, max: 2, step: 0.01, get: () => pic().gamma, set: (v) => set('gamma', v), fmt: (v) => v.toFixed(2) }),
      sliderCtl(bind, { label: 'Saturation', icon: 'color-filter', def: PIC_DEF.saturation, min: 0, max: 2, step: 0.01, get: () => pic().saturation, set: (v) => set('saturation', v), fmt: pct }),
      sliderCtl(bind, { label: 'Warmth', icon: 'temperature', def: PIC_DEF.warmth, min: -1, max: 1, step: 0.01, get: () => pic().warmth, set: (v) => set('warmth', v), fmt: (v) => (Math.abs(v) < 0.02 ? 'Neutral' : `${v > 0 ? 'Warm' : 'Cool'} ${Math.round(Math.abs(v) * 100)}%`) }),
      sliderCtl(bind, { label: 'Black level', icon: 'adjustments', def: PIC_DEF.black, typed: { show: (v) => v * 100, take: (n) => n / 100 }, min: -0.15, max: 0.15, step: 0.005, get: () => pic().black, set: (v) => set('black', v), fmt: (v) => (Math.abs(v) < 0.003 ? '0' : `${v > 0 ? '+' : '−'}${Math.round(Math.abs(v) * 100)}`) }),
      test,
      h('div', { class: 'ctl-row' }, h('button', { class: 'btn', onclick: reset }, iconEl('restore'), 'Reset'))); // (YS27, YT20.2: Reset with an Undo is reset() above)
  }

  // 4.3: Options: what is set once and then stays, in one window with its sections down the side.
  // (It was the Table menu; the map tools now keep only what the map needs.)
  // Beta 3.18: two panels alike. Tablescape settings: this PC, the TV, the speakers, how you work (for every campaign).
  // Campaign settings: what the players see and how this group plays (kept in the campaign, it travels with it).
  const APP_SECTIONS = [
    { id: 'check', label: 'Table check', icon: 'checklist', // (Beta 3.19: was the status line on the home screen)
      tips: ['Is the table ready: the TV, one inch is one inch, the speakers, Spotify, missing files, the players here today.', 'While something needs a look, Tablescape settings on the home screen has an orange dot.', 'Check again looks for the speakers once more (a TV switched on later).'] },
    { id: 'tv', label: 'TV', icon: 'device-tv',
      tips: ['Black bars flickering on the TV over an animated map: Video on the TV → Best picture (or Safest), then restart.', 'Calibrate: match the frame on the TV to a bank card; then one inch on the TV is one inch.', 'Without calibrating, the size comes from the screen diagonal.',
        'Text on the table scales the round, countdowns, turn order, markers and spell badges; the map keeps its size.', 'A table in a window on this screen closes with Esc; on a TV, use Close table window.', 'B switches the blackout on or off anywhere.'] },
    { id: 'picture', label: 'Picture', icon: 'brightness',
      tips: ['Each TV keeps its own picture.', 'Set the TV itself to its most natural mode (Movie or Cinema) first.', 'Gamma above 1 lifts the dark middle tones without washing out black.',
        'Reference picture: the black box should be black, not grey, and the white one white without glaring.'] },
    { id: 'tokens', label: 'Tokens', title: 'Tokens: new and on my screen', icon: 'user-circle', // (YD7: named apart from Campaign settings → Tokens on the table)
      tips: ['A token keeps its squares; only its picture is drawn bigger.',
        'One token with a picture that has a wide margin: right-click it → Size → Its picture.', 'Snapping off: Alt snaps a token while you drag it. Snapping on: Alt lets it go anywhere.', // (YD32: no toolbar since the sheet)
        'Name tags, numbers, the turn glow and shadows on the TV, and how tokens move: Campaign settings → Tokens on the table.'] },
    { id: 'sound', label: 'Sound', icon: 'volume',
      tips: ['A speaker that is not connected (the TV switched off) falls back to the system\'s default.', 'Effects: soundboard, spell sounds, thunder, the countdown.',
        'Mute (under the table preview) fades all table sound out and back in.'] },
    { id: 'perf', label: 'Performance', icon: 'gauge',
      tips: ['The TV aims at 60 fps, or 30 on Low. Advanced shows what the chosen quality sets, and lets you change each on its own. Travel still moves on a Still preview. Reset overrides (in Advanced) goes back to the preset and keeps map limits, loading and renderer choices; Reset defaults resets those too, and the limit of the map on the TV.', 'The frames per second show under the table preview.',
        'Animated assets are prepared once (the little maid runs at the top meanwhile); after that many animations stay smooth.', 'Living trees are drawn by the graphics card: lighter effects on the TV draw them less sharp (Low also without their soft shadows). Without a graphics card they are still pictures.', 'An animated asset that should be sharp whatever it costs: select it → the film button (Sharp video).', 'The benchmark measures the map on the TV as it is now: run it again after a change to see what it did.'] },
    { id: 'screen', label: 'This screen', icon: 'device-desktop',
      tips: ['Ctrl + and Ctrl − change the size anywhere, Ctrl 0 goes back to 100%. The TV stays as it is.', 'Hotbar: a row, two rows or a column. Right-click the hotbar for the same.', 'Drag the hotbar by its grip to put it anywhere; a double-click on the grip puts it back.',
        'Phones and tablets can connect: on, your remote and the players\' phones connect over your home network as soon as you use them; off, nothing listens.'] },
    { id: 'library', label: 'Library', icon: 'folder',
      tips: ['Moving copies everything to the new place (another disk, say), then Tablescape starts again from there.', 'A folder synced to the cloud works, but files can be busy for a moment while it syncs.',
        'Add the demo campaigns: the newest ones (the maid\'s cottage, and the milk alley for Cyberpunk RED) come in next to your campaigns. Yours stay as they are, an older demo too.'] },
  ];
  const CAMP_SECTIONS = [
    { id: 'campaign', label: 'Campaign', icon: 'building-castle',
      tips: ['A backup is made each time the campaign opens: the last 10 are kept, and one a day for two weeks and one a week for three months. Restoring keeps a copy of how it is now.', 'Export: one file with the campaign and its pictures, to share or keep. As an adventure it goes as prepared, with its looks; your remote\'s buttons, the phones\' rules and the seating stay here.',
        'Deleted campaigns wait under Recently deleted on the home screen until you empty it.'] },
    { id: 'rules', label: 'Rules', icon: 'book', // 5 Dec 2026: the ruleset the campaign plays by
      tips: ['D&D 5e (2024): the spell list of the SRD 5.2.1 (Sleet Storm 20 ft, the new area spells), the aura is called Emanation, inspiration is Heroic Inspiration. The rest of the table is the same game.',
        'Pathfinder 2e / Starfinder 2e: the Player Core\'s area spells with their rank, bursts, emanations, the quarter-circle cone, the Remaster\'s damage names (electricity, void, vitality …); diagonals count 5-10-5; the phones count speed in feet; its own conditions; Hero Points instead of inspiration, Perception on the card and in the turn order, no death saves; tokens up to 6 squares.',
        'Cyberpunk RED: a square is 2 m, the phones count MOVE × 2 m, an Areas tool (grenades, cones, autofire, gas) instead of Spells, SP instead of AC, a d10 for the turn order and the dice. Unofficial content under the Homebrew Content Policy of R. Talsorian Games: the words are ours, nothing from the books.', // 5 Dec 2026
        'Switching keeps the maps, tokens and placed areas; an area keeps its squares (20 ft becomes 8 m).'] },
    { id: 'screens', label: 'Screens', title: 'Screens on the table', icon: 'presentation', // (YS27: TV has the TV)
      tips: ['Title: the TV shows it when the session starts, until the first map.', 'Break: a clock and a line of text; the music goes on.', 'Show it on the table tries the open tab on the TV.'] },
    { id: 'looks', label: 'Looks', icon: 'sparkles',
      tips: ['One style for everything the players see; any part can have its own.', 'Try on the table plays the look over the map that is there; nothing changes.', 'Each campaign keeps its own look; a new campaign starts like the one played last.'] },
    { id: 'init', label: 'Initiative', icon: 'swords',
      tips: ['Hidden from the table, the turn order still runs for you, and the phones still wait for their turn.', 'Players see the round (next to the round counter) still hides it for one fight.', 'Where the round badge sits on the TV: Tablescape settings → TV.'] },
    { id: 'players', label: 'Seating', title: 'Seating at the table', icon: 'users', // (UI audit VJ9, Glinn: "Players" is the party list on the home screen)
      tips: ['Both long sides: everything with text shows twice, once facing each side.', 'In a fight only the player whose turn it is moves; you can still drag any token.', 'The phones and their rules (moving tokens, pace, the trace of the steps, pings): Toolbox → Player phones on the maps. Passing through and Diagonals: Tokens on the table. A player\'s speed: their character card.'] },
    { id: 'tabletok', label: 'On the table', title: 'Tokens on the table', icon: 'chess-rook', // (YS27: no two tabs share a name or icon)
      tips: ['What the players see of the tokens, and how they move on the phones. Their picture size, what new tokens get and your selection ring: Tablescape settings → Tokens: new and on my screen.',
        'Passing through and Diagonals: how the phones move. The ruler keeps its own.', 'The phones\' other rules (pace, the trace of the steps, pings): Toolbox → Player phones on the maps.'] }, // (YQ22.1)
  ];
  // UI audit VC3: the single settings the Command search finds, by section: their labels exactly as the section shows
  // them (the search opens the section and lights the line up). A check in the self-test (Command search, deep) reads
  // every section and says which label is missing here.
  // (YQ6) the lines whose words follow the campaign's game: the section and the search share these
  const SFX_WORDS = {
    head: () => `${FXDATA.current().areas.one === 'spell' ? 'Spell' : 'Area'} sounds`,
    play: () => `Play a sound when ${FXDATA.current().areas.one === 'spell' ? 'a spell' : 'an area'} is ${FXDATA.current().areas.verbed}`,
    each: () => `Sound for each ${FXDATA.current().areas.one} look`,
    vol: () => `${FXDATA.current().areas.one === 'spell' ? 'Spells, areas' : 'Areas'} and thunder`, // (YQ23.1, YL18: whose volume, what it moves)
  };
  const SETTING_LINES = {
    check: ['Calibrate'],
    tv: ['TV or projector', 'Close table window', 'Screen diagonal in inches', 'Calibrate with a bank card', 'Text on the table', 'Where the round badge sits …', 'Video on the TV', 'Animated maps and overlays'],
    picture: ['Brightness', 'Contrast', 'Gamma', 'Saturation', 'Warmth', 'Black level', 'Reference picture on the TV'],
    tokens: ['Picture size', () => PIC_SIZES().map(([, label]) => label), 'Reset', 'Size', 'Place them hidden', 'New copies get a number (Goblin 1, 2, 3)', 'Name tag', 'Snap to the grid', 'Selection ring'],
    sound: ['Speakers', 'Ambience and music play on', 'Sound effects play on', 'Spotify', 'Fight music starts with Initiative', 'Mixing', 'Lower the ambience while effects play', SFX_WORDS.head, SFX_WORDS.play, SFX_WORDS.vol, SFX_WORDS.each, 'Pads and screen effects'], // (YL18: the two named volumes, in place of the one "Volume"; YQ15 Spotify, YQ23 Mixing)
    perf: ['Quality', 'Custom', 'GM screen', 'Player TV', 'Best', 'Balanced', 'Light', 'Low', 'Map limit', 'Advanced', 'Maximum TV FPS', 'Effects resolution', 'Particle density', 'Living tree shadows', 'Preview FPS', 'Animated assets', 'Travel preview FPS', 'Editing area', 'Trees, water and glows', 'Crowds and conditions', 'Behind Talk and handouts', 'While the map moves', 'Map preloading', 'TV map image cache', 'Preload while a map is live', 'Animation renderer', () => 'Realistic ' + FXDATA.areaWord() + ' (graphics card)', 'When the TV stutters', 'Performance checks', 'Compare presets', 'Clear the cache', 'Benchmark'],
    screen: ['Size of everything in this window', 'Corners', 'Icons', 'Hotbar', 'Show a tool\'s keys when you pick it', 'Phones and tablets can connect'],
    library: ['Your library', 'Move the library…', 'Demo campaign'],
    campaign: ['Rename', 'Cover picture', 'Show in folder', 'Backups', 'Export', 'Delete campaign…'],
    rules: ['Rules'],
    screens: ['Title', 'Line under it', 'Picture', 'Show it on the table'],
    looks: ['Table style', 'A new map arrives', 'Conversation', 'Initiative', 'New-round banner'],
    init: ['Turn order on the table', 'Turn order shows', 'Enemy names', 'Initiative sorts itself when the last number is in', 'Where the round shows', 'Announce each new round with a banner'],
    players: ['Players sit on'],
    tabletok: ['Name tag size', 'Players see the numbers (Goblin 1, 2, 3)', 'Glow around whose turn it is', 'Shadow under tokens', 'Conditions show on tokens', 'Tokens pass through each other', 'Diagonals'],
  };
  const ownText = (x) => [...x.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).filter(Boolean).join(' ');
  const scopeOf = (id) => (CAMP_SECTIONS.some((x) => x.id === id) ? 'camp' : 'app');
  const sectionsOf = (scope) => (scope === 'camp' ? CAMP_SECTIONS : APP_SECTIONS);
  const pct = (v) => `${Math.round(v * 100)}%`;
  const optHead = (t) => h('h3', { class: 'opt-h' }, t);
  const set = () => (S && S.settings) || {};
  // the small landscape on a quality card: the same picture with less and less in it (stars, light on the water, trees)
  function perfArt(i) {
    if (i === 4) return '<svg class="art" viewBox="0 0 180 80" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="180" height="80" fill="#39424a"/><rect y="56" width="180" height="24" fill="#2c343b"/><path d="M58 44C56 26 74 17 93 19 113 17 127 28 125 45 124 62 108 68 90 67 72 68 59 60 58 44Z" fill="#b98d57"/><path d="M66 40C68 28 82 23 94 25" fill="none" stroke="#d5ad78" stroke-width="3" stroke-linecap="round"/><g fill="#8a6338"><circle cx="82" cy="37" r="2.2"/><circle cx="103" cy="33" r="1.8"/><circle cx="112" cy="46" r="2.3"/><circle cx="76" cy="53" r="1.8"/><circle cx="96" cy="56" r="2"/></g></svg>';
    const sky = ['#18283b', '#22354a', '#263b4c', '#314556'][i]; const low = ['#928575', '#898071', '#7a7973', '#6c777a'][i];
    let a = '<svg class="art" viewBox="0 0 180 80" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="perfSky' + i + '" x2="0" y2="1"><stop stop-color="' + sky + '"/><stop offset="1" stop-color="' + low + '"/></linearGradient></defs><rect width="180" height="80" fill="url(#perfSky' + i + ')"/>';
    for (let j = 0; j < [38, 38, 18, 6][i]; j++) a += '<circle cx="' + (j * 71 % 179) + '" cy="' + (j * 19 % 35) + '" r="' + (0.35 + j % 3 * 0.16) + '" fill="#ffe8bf" opacity=".7"/>';
    a += '<circle cx="110" cy="28" r="11" fill="#f4c88a"/><path d="M0 54L18 32 26 36 53 14 75 32 82 28 102 42 129 30 144 36 180 20V64H0" fill="#465566"/><path d="M20 40 53 14 75 32 51 23 41 30 47 23Z" fill="#b3bdc1"/><path d="M52 15 75 32 82 28 112 51 72 53Z" fill="#334453"/><path d="M0 40 22 35 74 51 106 49 144 39 180 36V62H0Z" fill="#233844"/><path d="M0 54H180V80H0Z" fill="#506572"/><path d="m0 53 68 1 23 9 59-10h30v27H0" fill="#374f5f"/>';
    for (let j = 0; j < [15, 15, 8, 3][i]; j++) a += '<path stroke="' + (j % 2 ? '#9fabb0' : '#e2be85') + '" opacity=".68" d="M' + (97 + (j * 13 % 24)) + ' ' + (55 + j * 1.6) + 'h' + (16 - j * 0.65) + '"/>';
    for (let j = 0; j < [34, 34, 17, 8][i]; j++) {
      const x = j % 2 ? 180 - j * 1.8 : j * 1.8; const size = 10 + (j * 13 % 23);
      a += '<path transform="translate(' + x + ' ' + (63 - (j % 4)) + ') scale(' + (size / 28) + ')" fill="#152930" d="M0-28 -6-14 -3-15 -9-5 -5-6 -11 0H11L5-6 9-5 3-15 6-14Z"/>';
    }
    return a + '<path fill="#12232c" d="M0 57 21 60 30 57 74 68 42 69 92 80H0ZM180 53 153 59 129 61 162 66 137 71 126 80H180Z"/></svg>';
  }

  function optSection(id, bind) {
    const st = () => S;
    if (id === 'picture') return picturePanel(st, bind);
    if (id === 'players') { // Beta 3.18: Campaign settings → Players at the table: the seats and the phones
      return h('div', { class: 'stack' },
        segCtl(bind, { label: 'Players sit on', options: [{ value: 'both', label: 'Both long sides', tip: 'Everything with text shows twice, once facing each side' }, { value: 'one', label: 'One side' }],
          get: () => set().seats || 'both', set: (v) => ts.settings({ seats: v }) }));
      // (F4: the phones' rules are in Toolbox → Player phones, passing through and diagonals in Tokens on the table; a player's speed is on their card)
    }
    if (id === 'tabletok') { // Beta 3.18: Campaign settings → Tokens on the table (what the players see of them)
      const tk = () => set().tokens || {};
      const T = (patch) => ts.settings({ tokens: patch });
      return h('div', { class: 'stack tok-opts' },
        sliderCtl(bind, { label: 'Name tag size', def: 1, min: 0.5, max: 2.5, step: 0.05, get: () => tk().tagSize || 1, set: (v) => T({ tagSize: v }), fmt: pct }), // (G4: the Tokens panel's "Name tags" picks who sees them; this is their size)
        toggleCtl(bind, { label: 'Players see the numbers (Goblin 1, 2, 3)', get: () => tk().numbers !== false, set: (v) => T({ numbers: v }) }), // (UI audit VJ9, Glinn: it read like "Number copies" in Tablescape settings)
        toggleCtl(bind, { label: 'Glow around whose turn it is', get: () => tk().turnGlow !== false, set: (v) => T({ turnGlow: v }) }),
        toggleCtl(bind, { label: 'Shadow under tokens', get: () => !!tk().shadow, set: (v) => T({ shadow: v }) }),
        toggleCtl(bind, { label: 'Conditions show on tokens', get: () => tk().conds !== false, set: (v) => T({ conds: v }) }), // D3
        // (Glinn, 12 Dec 2026) the players' phones: passing through (off: in a fight players through players), and how their
        // moves count a diagonal (the ruler on this screen keeps its own). YD7: under their own heading
        optHead('Moving'),
        toggleCtl(bind, { label: 'Tokens pass through each other', get: () => !!tk().pass, set: (v) => T({ pass: v }) }),
        (() => { const G = FXDATA.current(); const c = G.grid.cell; const u = G.grid.unit;
          return segCtl(bind, { label: 'Diagonals', get: () => tk().diag || G.move.diag, set: (v) => T({ diag: v }), options: [{ value: 'dmg', label: `${c}-${2 * c}-${c}` }, { value: 'one', label: `All ${c} ${u}` }] }); })());
    }
    if (id === 'campaign') return Home.campaignSection({ bind, refill: fillOptions, refresh: refreshOptions }); // (gm-home.js)
    if (id === 'check') return Home.checkSection({ bind, refill: fillOptions, refresh: refreshOptions });
    if (id === 'screens') return Home.screensSection({ bind, refill: fillOptions, refresh: refreshOptions });
    // Prototype 7: one style for the table (four looks, each with a variant in other colours); any part may have its own
    if (id === 'looks') {
      const STYLES = [
        { id: 'ink', label: 'Ink', sw: ['#050505', '#3a3a40'], tip: 'Black ink splashes in and drips away' },
        { id: 'blood', label: 'Blood', sw: ['#2a0306', '#a3161c'], tip: 'Ink, but dark red' },
        { id: 'smoke', label: 'Smoke', sw: ['#2a2c32', '#9a9da4'], tip: 'Grey smoke rolls in and clears' },
        { id: 'arcane', label: 'Purple smoke', sw: ['#220f3a', '#8a4fd6'], tip: 'Smoke, but violet' },
        { id: 'parchment', label: 'Parchment', sw: ['#e3cfa3', '#8a6a3a'], tip: 'A sheet unrolls and rolls away' },
        { id: 'old', label: 'Dirty parchment', sw: ['#9a8052', '#33210d'], tip: 'Parchment, but old, dark and stained' },
        { id: 'embers', label: 'Embers', sw: ['#1e0e08', '#ff8a2a'], tip: 'Burns away, sparks and firelight' },
        { id: 'witchfire', label: 'Witchfire', sw: ['#07111e', '#46a8ff'], tip: 'Embers, but cold blue fire' },
        // Prototype 9: the regions, with pictures (looks/)
        { id: 'stone', label: 'Stone', pic: 'stone', tip: 'Mountains and caves: rock slabs grind in and meet in dust' },
        { id: 'ice', label: 'Ice', pic: 'ice', tip: 'Stone, but frozen: ice slabs and frosted boulders' },
        { id: 'meadow', label: 'Meadow', pic: 'grass', fx: 'hue-rotate(38deg) saturate(0.9)', bg: '#1d2611', tip: 'Open fields: tall grass grows in, the wind carries leaves' },
        { id: 'autumn', label: 'Autumn', pic: 'grass', fx: 'saturate(1.3)', bg: '#22140a', tip: 'Meadow, but dry and orange' },
        { id: 'city', label: 'City', pic: 'cloth', crest: true, tip: 'Towns and castles: banners with a crest slide in' },
        { id: 'slums', label: 'Slums', pic: 'planks', tip: 'City, but rough planks and grime' },
        // Prototype 10
        { id: 'winter', label: 'Winter', pic: 'snowbank', bg: '#0e1622', tip: 'Snow and mist roll in, snowflakes fall' },
        { id: 'christmas', label: 'Christmas', pic: 'canopy', pos: '40% 50% / auto 190%', bg: '#c4d6e8', tip: 'A frosted window: frost and ice flowers grow in, a decorated spruce in the corners' }, // (11 Dec 2026)
        { id: 'sand', label: 'Sand', pic: 'dune', bg: '#2a1c0c', tip: 'Deserts: a sandstorm sweeps across the table' },
        { id: 'ash', label: 'Ash', pic: 'ashheap', bg: '#0c0a09', tip: 'Sand, but grey ash falling and embers: volcanoes, burnt land' },
        // Prototype 27
        { id: 'dungeon', label: 'Deep dungeon', pic: 'iron', tip: 'Prisons and vaults: iron gates slam shut over the table, sparks and dust' },
        { id: 'necro', label: 'Necrotic', pic: 'bones', bg: '#0c160e', tip: 'Crypts and the undead: green mist creeps in over bones, souls rise' },
        { id: 'bloodcrypt', label: 'Blood crypt', pic: 'bones', fx: 'hue-rotate(225deg) saturate(1.3)', bg: '#170b0b', tip: 'Necrotic, but red: for something more evil' },
        { id: 'forest', label: 'Forest', pic: 'forestfloor', bg: '#0f190d', tip: 'Woods: spruce and beech branches close over the table, needles and leaves fall' },
        { id: 'jungle', label: 'Jungle', pic: 'jfloor', bg: '#0b180f', tip: 'Forest, but tropical: big leaves and lianas, petals and fireflies' },
        // Cyberpunk (Glinn, 5 Dec 2026)
        { id: 'neon', label: 'Neon rain', pic: 'neonframe', pos: 'center / auto 100%', bg: '#000', tip: 'Dark walls with neon signs slide in, rain falls' },
        { id: 'glitch', label: 'Glitch', grad: 'linear-gradient(180deg, #000 0 30%, #ff1f3d 30% 38%, #000 38% 55%, #00ffff 55% 61%, #000 61% 77%, #f2f2f2 77% 81%, #000 81%)', tip: 'The picture tears into bands, splits into red, green and blue' },
        { id: 'data', label: 'Data stream', pic: 'hudring', pos: 'center / auto 100%', bg: '#00141a', tip: 'A wireframe, then data writes walls over the table; portraits as holograms' },
        { id: 'lockdown', label: 'Lockdown', pic: 'hazard', pos: 'left top / auto 200%', tip: 'Roller shutters slam down, hazard stripes and alarm lights' },
        { id: 'crime', label: 'Crime scene', pic: 'tape', pos: 'center / auto 100%', bg: '#15171c', tip: 'Concrete barriers, red and blue lights, police tape pulled across' },
        { id: 'corp', label: 'Corporate', grad: 'linear-gradient(135deg, #f4f7fa 0 46%, #c9a24a 46% 50%, #d6dee6 50%)', tip: 'Frosted glass glides in, a gold line, an etched emblem' }];
      const nameOf = (k) => (k === 'fade' ? 'Crossfade' : (STYLES.find((x) => x.id === k) || STYLES[0]).label);
      const styleNow = () => set().tableStyle || 'ink';
      const partNow = (part) => (set().looks && set().looks[part]) || 'style';
      const tryBtn = (what) => h('button', { class: 'btn small ghost try-look', 'data-tip': 'Plays it on the table over the map that is there; nothing changes',
        onclick: async () => { const r = await ts.cmd('look.try', { what }); if (r && r.why === 'no-tv') UI.toast('Open the table on the TV first'); else if (r && r.error) UI.toast(r.error, { ms: 2200 }); } }, iconEl('player-play'), 'Try');
      // (audit YO8) a whole style tried from its card: a new map, then the round's banner, in that style; nothing is set
      let tryT = 0;
      const tryStyle = async (look) => {
        clearTimeout(tryT);
        const r = await ts.cmd('look.try', { what: 'map', look });
        if (r && r.why === 'no-tv') { UI.toast('Open the table on the TV first'); return; }
        if (r && r.error) { UI.toast(r.error, { ms: 2200 }); return; } // (audit YO22)
        tryT = setTimeout(() => ts.cmd('look.try', { what: 'round', look }), r && r.opened ? 6000 : 4200); // (YQ21.6: a table that just opened plays the map a moment later)
      };
      // (audit YO1) a card sets the table's style; when a part wears a style of its own, it asks once whether all parts follow
      let askedAll = false;
      const pickStyle = async (x) => {
        ts.settings({ tableStyle: x.id });
        const own = ['map', 'talk', 'init', 'round'].filter((k) => partNow(k) !== 'style');
        if (!own.length || askedAll) return;
        askedAll = true;
        if (await UI.confirm(`All parts in ${x.label}?`, null, { ok: `All in ${x.label}`, cancel: 'Only the table style', danger: false })) ts.settings({ looks: { map: 'style', talk: 'style', init: 'style', round: 'style' } });
      };
      const card = (x) => h('button', { class: 'style-card', role: 'radio', dataset: { v: x.id }, 'data-tip': x.tip, onclick: () => pickStyle(x) },
        x.pic ? h('i', { class: 'sc-sw', style: `background:${x.crest ? 'url(looks/crest.webp) center / auto 80% no-repeat, ' : ''}url(looks/${x.pic}.webp) ${x.pos ? x.pos : ['grass', 'snowbank', 'dune', 'ashheap', 'garland', 'bones', 'forestfloor', 'jfloor'].includes(x.pic) ? 'center bottom / auto 150%' : 'center / 160%'} ${x.bg || ''};${x.fx ? `filter:${x.fx}` : ''}` })
          : h('i', { class: 'sc-sw', style: `background:${x.grad || `linear-gradient(135deg, ${x.sw[0]} 0 55%, ${x.sw[1]} 55% 100%)`}` }), h('span', {}, x.label),
        h('span', { class: 'sc-try', role: 'button', 'aria-label': `Try ${x.label} on the table`, 'data-tip': 'Try it on the table', onclick: (e) => { e.stopPropagation(); tryStyle(x.id); } }, iconEl('player-play')));
      // (audit YO9) two groups, the campaign's own game first
      const CYBER = ['neon', 'glitch', 'data', 'lockdown', 'crime', 'corp'];
      const groups = [['Fantasy', STYLES.filter((x) => !CYBER.includes(x.id))], ['Cyberpunk', STYLES.filter((x) => CYBER.includes(x.id))]];
      if (FXDATA.rulesOf(set().rules).id === 'cpred') groups.reverse();
      const grid = h('div', { class: 'style-groups', role: 'radiogroup', 'aria-label': 'Table style' }, ...groups.flatMap(([name, list]) => [h('div', { class: 'style-group-head' }, name), h('div', { class: 'style-grid' }, ...list.map(card))]));
      bind(() => { const v = styleNow(); for (const b of grid.querySelectorAll('.style-card')) { const on = b.dataset.v === v; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); } });
      const part = (key, label, tip) => {
        const btn = h('button', { class: 'btn small part-pick', 'data-tip': tip, onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); UI.openMenu(r.left, r.bottom + 4, [
          { icon: 'sparkles', label: `Table style (${nameOf(styleNow())})`, checked: partNow(key) === 'style', action: () => ts.settings({ looks: { [key]: 'style' } }) }, '-',
          ...STYLES.map((x) => ({ icon: null, label: x.label, checked: partNow(key) === x.id, action: () => ts.settings({ looks: { [key]: x.id } }) })),
          ...(key === 'map' ? ['-', { icon: 'transition-right', label: 'Crossfade (no look)', checked: partNow(key) === 'fade', action: () => ts.settings({ looks: { map: 'fade' } }) }] : [])]); } });
        bind(() => { const v = partNow(key); const sig = `${v}|${styleNow()}`; if (btn.dataset.sig === sig) return; btn.dataset.sig = sig; btn.replaceChildren(h('span', {}, v === 'style' ? 'Table style' : nameOf(v)), iconEl('chevron-down')); btn.classList.toggle('own', v !== 'style'); });
        return h('div', { class: 'ctl part-row' }, h('span', { class: 'ctl-label' }, label), btn, tryBtn(key));
      };
      return h('div', { class: 'stack' },
        optHead('Table style'),
        grid,
        optHead('Each part'),
        part('map', 'A new map arrives', 'The table\'s style, a style of its own, or a plain crossfade'),
        part('talk', 'Conversation', 'The band the portraits stand in and how they come and go'),
        part('init', 'Initiative', 'The ribbon along the long edges of the TV'),
        part('round', 'New-round banner', '"Round 4" sweeping across the table'),
        h('p', { class: 'hint' }, 'What the turn order shows, the round and its badge: ', h('button', { class: 'link-btn', onclick: () => openOptions('init') }, 'Initiative')));
    }
    // 5 Dec 2026: the ruleset the campaign plays by (fx-data.js RULES: the spell presets, the names)
    if (id === 'rules') {
      return h('div', { class: 'stack' },
        segCtl(bind, { label: 'Rules', cls: 'seg-2x2', options: Object.values(FXDATA.RULES).map((r) => ({ value: r.id, label: r.label, tip: r.srd ? `Spells and names from the ${r.srd}` : r.tip || r.label })),
          get: () => FXDATA.rulesOf(set().rules).id, set: (v) => { // (no words under it: the ? holds what changes)
            const was = FXDATA.rulesOf(set().rules).id; if (v === was) return;
            ts.settings({ rules: v }); // (audit YJ10: one stray click shows what happened and can be undone)
            UI.toast(`Now playing ${FXDATA.rulesOf(v).label}`, { undo: () => { ts.settings({ rules: was }); return { label: `Back to ${FXDATA.rulesOf(was).label}` }; } });
          } }));
    }
    // Prototype 7: everything about the turn order in one place (the Initiative panel's Options button opens this)
    if (id === 'init') {
      return h('div', { class: 'stack' },
        optHead('On the table'),
        toggleCtl(bind, { label: 'Turn order on the table', get: () => set().initShow !== false, set: (v) => ts.settings({ initShow: v }) }), // (YO23: "Turn order" where the players see it)
        segCtl(bind, { label: 'Turn order shows', off: () => set().initShow === false, options: [ // (YO23, YQ25.2: greyed while the turn order is off the table)
          { value: 0, label: 'Everyone' }, { value: 4, label: 'Now + next 3' }, { value: 3, label: 'Now + next 2' }, { value: 2, label: 'Now + next' }],
          get: () => set().initCount || 0, set: (v) => ts.settings({ initCount: v }) }),
        segCtl(bind, { label: 'Enemy names', options: [ // (YI11: the TV and the phones alike)
          { value: 'names', label: 'Shown', tip: 'Goblin 1, Goblin 2, the Ogre … on the TV and the phones' },
          { value: 'enemy', label: 'Hidden until revealed', tip: '"Enemy" on the TV, "??" on the phones, until you reveal one in the turn order' }],
          get: () => set().initFoes || 'names', set: (v) => ts.settings({ initFoes: v }) }),
        // R6 (open point): with the other initiative settings (it was under This screen); (YO23) under a heading of its own: it is your panel
        optHead('In your panel'),
        toggleCtl(bind, { label: 'Initiative sorts itself when the last number is in', get: () => set().initAuto !== false, set: (v) => ts.settings({ initAutoSort: v }) }),
        optHead('The round'),
        segCtl(bind, { label: 'Where the round shows', options: [
          { value: 'auto', label: 'Auto', tip: 'During a fight the round is part of the turn order; without one, the badge shows it' }, // (YQ17: five short names apart)
          { value: 'badge', label: 'Badge', tip: 'Always the round badge; the turn order without the round' },
          { value: 'both', label: 'Both' },
          { value: 'order', label: 'Turn order', tip: 'The round only in the turn order; never the badge' }, // (Glinn's rule: after Both, where it was)
          { value: 'off', label: 'Off', tip: 'The players never see the round' }],
          get: () => (set().round && set().round.mode) || 'auto', set: (v) => ts.settings({ roundMode: v }) }),
        toggleCtl(bind, { label: 'Announce each new round with a banner', off: () => (set().round && set().round.mode) === 'off', get: () => !set().round || set().round.banner !== false, set: (v) => ts.settings({ roundBanner: v }) }),
        h('p', { class: 'hint' }, 'How it all looks: ', h('button', { class: 'link-btn', onclick: () => openOptions('looks') }, 'Looks')));
    }
    if (id === 'tokens') return tokensSection(bind);
    if (id === 'sound') return soundSection(bind);
    if (id === 'perf') {
      const presets = [
        ['Best', 'Full motion', 100, 100],
        ['Balanced', 'Default', 25, 50], // (Glinn 26 Dec 2026: "this should be 'balanced' and also the default"; the TV one stop down per card)
        ['Light', 'Lighter effects', 25, 25],
        ['Low', 'Low-end PCs', 0, 0],
        ['Potato PC', 'Just runs', -25, -25]
      ];
      const levels = ['high', 'medium', 'low'];
      const defaults = { tvFps: 0, fxRes: 0, particles: 0, treeShade: 'auto', fxLight: 'auto', fxSteps: 'auto', backdrop: 'auto', mapRest: 'auto', followAssets: true, travelRate: 'auto', gmRes: 0, gmParticles: 0, gmTreeShade: 'auto', gmLight: 'auto', gmSteps: 'auto' };
      // (Glinn 26 Dec 2026: "make sure there's no differences") a map limited to Medium or Low (by hand or by "the TV
      // stutters") plays as the slider at 50 or 25 %: so the slider, the cards and every row stand there. Setting the slider
      // or a card is for all maps and takes this map's limit away
      const capped = () => { const x = set(); const mid = st().table?.liveMapId; const c = mid && x.mapQuality?.[mid]; return c && levels.indexOf(c) > levels.indexOf(x.quality || 'high') ? c : null; };
      const real = () => { const x = set(); const c = capped(); return c ? { ...x, tvDetail: c === 'low' ? 25 : 50, quality: c } : x; };
      const lift = () => (capped() ? { mapQuality: { mapId: st().table.liveMapId, level: null } } : {});
      const choose = ([basePreset,, dmDetail, tvDetail]) => ts.settings({ ...defaults, basePreset, dmDetail, tvDetail, ...lift() });
      const restore = h('button', { class: 'link-btn', onclick: () => {
        const x = set();
        ts.settings({ ...defaults, basePreset: x.basePreset, dmDetail: x.dmDetail, tvDetail: x.tvDetail });
      } });
      const stop = (n) => n < 0 ? 'Potato PC' : n + '%';
      const detail = (label, key, def) => sliderCtl(bind, { label, min: -25, max: 100, step: 25, def,
        fmt: stop, get: () => real()[key], set: (n) => ts.settings({ basePreset: 'Custom', [key]: Math.round(n / 25) * 25, ...(key === 'tvDetail' ? lift() : {}) }) });
      const tvSlider = detail('Player TV', 'tvDetail', 100), onlyMap = h('small', { class: 'perf-only' });
      tvSlider.querySelector('.ctl-label').append(onlyMap);
      const customCard = h('button', { class: 'perf-custom', onclick: () => ts.settings({ basePreset: 'Custom' }) }, 'Custom');
      // (24 Dec 2026, Glinn: "so we can see what each setting actually does") what the preset or the sliders make of a row that
      // is not set by hand (scene-view.js setQuality and previewGap, table.js, table-overlays.js): the row shows it, no "Auto".
      // With the limit of the map on the TV (real). null: none of the buttons (o.custom says what)
      const auto = {
        tvFps: (x, q) => (q === 'low' ? 30 : 60),
        fxRes: (x, q) => (x.tvDetail <= 0 ? 50 : { high: x.tvDetail === 75 ? 88 : 100, medium: 80, low: 60 }[q]),
        particles: (x, q) => ({ high: x.tvDetail === 75 ? 85 : 100, medium: 70, low: 45 }[q]),
        treeShade: (x, q) => (x.tvDetail <= 0 || (q === 'low' && !Living.supported()) ? 'off' : 'full'),
        fxLight: (x) => (x.tvDetail <= 0 ? null : x.tvDetail <= 50 ? 'light' : 'full'),
        fxSteps: (x) => (x.tvDetail <= 50 ? 'steps' : 'smooth'),
        backdrop: (x) => (x.tvDetail <= 50 ? 'dim' : 'blur'),
        mapRest: (x) => (x.tvDetail > 0 && x.tvDetail <= 50 ? 'rest' : 'move'),
        travelRate: (x) => (x.dmDetail < 0 ? null : x.gmFx === 'light' || (x.gmFx === 'still' && x.dmDetail > 0) ? '30' : x.gmFx === 'still' ? 'light' : x.gmFx)
      };
      // (the GM screen's rows: the same rule, from its own slider)
      const twin = { gmRes: 'fxRes', gmParticles: 'particles', gmTreeShade: 'treeShade', gmLight: 'fxLight', gmSteps: 'fxSteps' };
      const ruled = (key) => (twin[key] ? auto[twin[key]]({ tvDetail: set().dmDetail }, set().editQuality || 'high') : auto[key](real(), real().quality || 'high'));
      const options = (label, key, pairs, extra = {}) => segCtl(bind, { label, options: pairs.map(([value, label, tip]) => ({ value, label, tip })),
        get: () => set()[key], set: (v) => ts.settings({ [key]: v }), ...extra });
      // (picking what the preset has anyway gives the row back to it)
      const follow = (label, key, pairs, extra = {}) => options(label, key, pairs, {
        get: () => { const v = set()[key]; return (key === 'fxLight' && real().tvDetail <= 0) || (key === 'gmLight' && set().dmDetail <= 0) ? null : v && v !== 'auto' ? v : ruled(key); },
        set: (v) => ts.settings({ [key]: v !== ruled(key) ? v : defaults[key] }), ...extra });
      const percent = (label, key, values) => follow(label, key, values.map((n) => [n, n + '%']), { custom: () => set()[key] + '%' });
      const speeds = [['light', '12'], ['20', '20'], ['30', '30'], ['smooth', '60']];
      const section = (title, ...kids) => h('div', { class: 'perf-group' }, optHead(title), ...kids);
      const cards = presets.map((p, i) => h('button', { class: 'perf-card', onclick: () => choose(p) },
        h('span', { html: perfArt(i) }), h('span', { class: 'perf-tick', 'aria-hidden': 'true' }, '✓'), h('b', {}, p[0]), h('small', {}, p[1])));
            const mapTitle = h('b', { 'data-flash': 'Map limit' }), mapNote = h('small');
      const limit = UI.pick({ 'aria-label': 'Live map quality limit', onchange: () => {
        const mapId = st().table?.liveMapId;
        if (mapId) ts.settings({ mapQuality: { mapId, level: limit.value || null } });
      } }, ...[['', 'Use global quality'], ['medium', 'Medium or lower'], ['low', 'Low only']].map(([value, label]) => h('option', { value }, label)));
      const reset = h('button', { class: 'link-btn', 'data-tip': 'Reset performance settings and clear the live map limit. Other map limits stay as they are.', onclick: () => {
        const mapId = st().table?.liveMapId;
        ts.settings({ ...defaults, basePreset: 'Balanced', dmDetail: 25, tvDetail: 50, autoDraw: false, autoLower: false, preloadMap: 'auto', mapCache: 'normal', backgroundPrep: true, quality: 'medium', gmAnim: 'light', gmFx: 'light', fpsWatch: true, spellGpu: true, buildWide: true, animDraw: 'cpu',
          ...(mapId ? { mapQuality: { mapId, level: null } } : {}) });
      } }, '↺  Reset defaults');
      let previous;
      bind(() => {
        const x = real(), table = st().table || {}, mid = table.liveMapId, low = capped();
        const cap = mid && x.mapQuality?.[mid] || '';
        const base = set().quality || 'high', a = x.gmAnim || 'light', f = x.gmFx || 'light';
        const sig = JSON.stringify([mid, table.liveName, cap, base, a, f, x.dmDetail, x.tvDetail, x.basePreset, ...Object.keys(defaults).map((k) => x[k])]);
        if (sig === previous) return;
        previous = sig;
        restore.textContent = 'Reset overrides';
        const custom = f !== ({ '-25': 'still', 0: 'still', 25: 'light', 50: 'light', 75: '30', 100: 'smooth' })[x.dmDetail] || a !== f || Object.entries(defaults).some(([k, v]) => x[k] !== v);
        const match = custom ? -1 : presets.findIndex((p) => (low || p[0] === x.basePreset) && p[2] === x.dmDetail && p[3] === x.tvDetail);
        cards.forEach((btn, i) => btn.setAttribute('aria-pressed', String(i === match)));
        customCard.setAttribute('aria-pressed', String(match < 0));
        onlyMap.textContent = low ? 'Only ' + (table.liveName || 'this map') : '';
        { const i = tvSlider.querySelector('input'); if (low && document.activeElement === i) i.blur(); } // (a slider with the keyboard keeps its own number)
        limit.disabled = !mid;
        limit.value = cap;
        mapTitle.textContent = mid ? 'Map limit · ' + (table.liveName || 'Live map') : 'Map limit';
        mapNote.textContent = !mid ? 'Send a map to the TV first.' : !cap ? 'Follows global quality.' : !low ? 'Global quality already meets this limit.' : 'Reduced on this map only.';
      });
      return h('div', { class: 'stack perf-menu' },
        h('div', { class: 'ctl-row' }, h('b', { class: 'grow' }, 'Quality'), customCard, reset),
        h('div', { class: 'perf-cards', role: 'group', 'aria-label': 'Quality' }, ...cards),
        detail('GM screen', 'dmDetail', 25), tvSlider,
        h('div', { class: 'ctl-row perf-map' }, h('div', { class: 'grow' }, mapTitle, mapNote), limit),
        h('details', { class: 'opt-adv' }, h('summary', {}, 'Advanced'),
          h('div', { class: 'perf-advanced' },
            h('div', { class: 'ctl-row' }, h('b', { class: 'grow' }, 'Picture and motion'), restore),
            section('Player TV',
              follow('Maximum TV FPS', 'tvFps', [20, 30, 40, 60].map((n) => [n, String(n), n === 60 ? 'Scene effects and travel. Video playback keeps its own speed.' : null])),
              percent('Effects resolution', 'fxRes', [50, 60, 80, 88, 100]),
              percent('Particle density', 'particles', [25, 45, 70, 85, 100]),
              follow('Living tree shadows', 'treeShade', [['off', 'Off'], ['ground', 'Low', 'Ground shadows only'], ['full', 'High']]),
              // (24 Dec 2026, Glinn: the light versions by hand)
              follow('Trees, water and glows', 'fxLight', [['light', 'Light'], ['full', 'Full']], { custom: 'Flat', off: () => set().tvDetail <= 0 }),
              follow('Crowds and conditions', 'fxSteps', [['steps', 'Steps'], ['smooth', 'Smooth']]),
              follow('Behind Talk and handouts', 'backdrop', [['dim', 'Darken'], ['blur', 'Blur']]),
              follow('While the map moves', 'mapRest', [['rest', 'Effects rest'], ['move', 'Keep moving']])),
            section('GM preview',
              options('Preview FPS', 'gmFx', [['still', 'Still'], ...speeds], { set: (v) => ts.settings({ gmFx: v, ...(set().followAssets ? { gmAnim: v } : {}) }) }),
              percent('Effects resolution', 'gmRes', [50, 60, 80, 88, 100]),
              percent('Particle density', 'gmParticles', [25, 45, 70, 85, 100]),
              follow('Living tree shadows', 'gmTreeShade', [['off', 'Off'], ['ground', 'Low', 'Ground shadows only'], ['full', 'High']]),
              follow('Trees, water and glows', 'gmLight', [['light', 'Light'], ['full', 'Full']], { custom: 'Flat', off: () => set().dmDetail <= 0 }),
              follow('Crowds and conditions', 'gmSteps', [['steps', 'Steps'], ['smooth', 'Smooth']]),
              options('Animated assets', 'gmAnim', [['follow', 'Follow preview'], ['still', 'Still'], ['smooth', 'Full']], {
                get: () => set().followAssets ? 'follow' : set().gmAnim, custom: 'Custom',
                set: (v) => ts.settings({ followAssets: v === 'follow', gmAnim: v === 'follow' ? set().gmFx : v }) }),
              follow('Travel preview FPS', 'travelRate', speeds, { custom: 'Still' }),
              options('Editing area', 'buildWide', [[false, 'TV frame'], [true, 'Entire map']])),
            section('Loading and memory',
              options('Map preloading', 'preloadMap', [['off', 'Off'], ['edit', 'Edited map'], ['auto', 'Auto', 'Prepare the edited map with at least 12 GB of system memory']]),
              options('TV map image cache', 'mapCache', [['minimal', 'Minimal', 'No extra images'], ['normal', 'Balanced', 'Up to 96 MB of recent backgrounds'], ['extended', 'Extended', 'Up to 256 MB, limited by system memory']]),
              toggleCtl(bind, { label: 'Preload while a map is live', get: () => set().backgroundPrep, set: (v) => ts.settings({ backgroundPrep: v }), off: () => set().preloadMap === 'off' })),
            section('Rendering',
              options('Animation renderer', 'animDraw', [['auto', 'Auto', 'Use the last renderer test winner, or the processor until tested'], ['cpu', 'Processor'], ['gpu', 'Graphics card']], {
                get: () => set().autoDraw ? 'auto' : set().animDraw, set: (v) => ts.settings(v === 'auto' ? { autoDraw: true } : { autoDraw: false, animDraw: v }) }),
              spellGpuCtl(set, bind),
              options('When the TV stutters', 'fpsWatch', [['off', 'Off'], ['ask', 'Suggest'], ['auto', 'Automatic', 'Lower the GM screen and this map’s quality limit in turn, the GM screen first']], {
                get: () => !set().fpsWatch ? 'off' : set().autoLower ? 'auto' : 'ask',
                set: (v) => ts.settings({ fpsWatch: v !== 'off', autoLower: v === 'auto' }) })))),
        h('details', { class: 'opt-adv' }, h('summary', {}, 'Performance checks'),
          h('div', { class: 'stack' }, animPanel(st, bind), h('div', { class: 'pop-sep' }), benchPanel(bind))),
        h('details', { class: 'opt-adv' }, h('summary', {}, 'Compare presets'),
          h('div', { class: 'stack' }, ...presets.map((p) => h('div', { class: 'ctl-row' },
            h('div', { class: 'grow' }, h('b', {}, p[0]), h('small', {}, 'Player TV · ' + stop(p[3])),
              h('small', {}, 'GM screen · ' + stop(p[2]))),
            h('button', { class: 'btn small', onclick: () => choose(p) }, 'Use ' + p[0]))))));

    }
    if (id === 'screen') {
      // (YQ11: the window changes size when the slider is let go, not under the held mouse)
      const hot = () => (typeof Play !== 'undefined' && Play.Hot) || null; // (Play is a const of its own script, not on window)
      return h('div', { class: 'stack' },
        // 4.0.1: this window's own size (a small laptop screen gets crowded); the TV is not touched
        (() => { const c = sliderCtl(bind, { label: 'Size of everything in this window', def: 1, min: 0.7, max: 1.3, step: 0.05, get: () => set().uiScale || 1, set: (v, key) => { if (/-(typed|def)$/.test(key || '')) ts.settings({ uiScale: v }); }, fmt: pct }); // (a drag takes hold when let go, below; a typed number or the arrow back at once: YS9, YS15)
          c.querySelector('input').addEventListener('change', (e) => ts.settings({ uiScale: Number(e.target.value) })); return c; })(),
        // Beta 3.68 (Glinn): square corners, the big pieces (panels, menus, messages) with two cut corners
        segCtl(bind, { label: 'Corners', options: [{ value: 'sharp', label: 'Sharp', tip: 'Square, panels and menus with cut corners' }, { value: 'round', label: 'Round' }],
          get: () => set().corners || 'sharp', set: (v) => ts.settings({ corners: v }) }),
        segCtl(bind, { label: 'Icons', options: [{ value: 'own', label: 'Two-tone' }, { value: 'plain', label: 'Plain', tip: 'The thin lines from before' }],
          get: () => set().icons || 'own', set: (v) => ts.settings({ icons: v }) }),
        segCtl(bind, { label: 'Hotbar', options: [['10x1', '10 × 1'], ['5x2', '5 × 2'], ['2x5', '2 × 5'], ['1x10', '1 × 10']].map(([value, label]) => ({ value, label })),
          get: () => (hot() ? hot().shape() : '10x1'), set: (v) => { if (hot()) hot().setShape(v); refreshOptions(); } }),
        // Prototype 25: a line with a tool's keys for a few seconds when you pick it
        toggleCtl(bind, { label: 'Show a tool\'s keys when you pick it', get: () => { try { return localStorage.getItem('toolHints') !== '0'; } catch { return true; } },
          set: (v) => { try { localStorage.setItem('toolHints', v ? '1' : '0'); } catch { /* */ } refreshOptions(); } }),
        // F1 (open point): the one switch for phones and tablets; on, they connect by themselves when a panel needs them
        toggleCtl(bind, { label: 'Phones and tablets can connect', get: () => !(S && S.remote && S.remote.allowed === false), set: async (v) => {
          const n = !v && S && S.remote ? (S.remote.devices || []).filter((d) => d.connected).length : 0; // (YQ2: one misclick dropped every phone at once)
          if (n && !(await UI.confirm(`Disconnect ${n === 1 ? 'the phone' : `${n} phones`}?`, '', { ok: 'Switch off' }))) { refreshOptions(); return; }
          ts.remote('allow', { on: v }).then(() => refreshOptions());
        } }));
    }
    if (id === 'library') return libraryBox(bind);
    if (id === 'tv') {
      // 4.11.3: how videos reach the TV (black bars flickering where something lies over a video map: the graphics
      // card's overlay); takes effect after a restart
      const restart = h('div', { class: 'ctl-row video-restart' }, h('span', { class: 'grow hint' }, 'Takes effect when Tablescape starts again.'),
        h('button', { class: 'btn small primary', onclick: async () => {
          const inUse = S && ((S.table.open && S.table.liveMapId) || (S.remote && (S.remote.devices || []).some((d) => d.connected))); // (YQ21.5: a map on the table or phones joined)
          if (inUse && !(await UI.confirm('Restart Tablescape now?', 'The table closes and the phones lose the connection until Tablescape is back.', { ok: 'Restart now', cancel: 'Later' }))) return;
          ts.app('restart');
        } }, iconEl('refresh'), 'Restart now'));
      bind(() => { restart.hidden = (set().videoPath || 'noOverlay') === (set().videoPathNow || 'noOverlay'); });
      // (YQ21.1) placed over a picture of the TV on the maps: grey at home, the reason as its tip
      const onMaps = () => typeof Play !== 'undefined' && document.body.dataset.screen === 'play';
      const badgeBtn = h('button', { class: 'btn small ghost', onclick: () => { if (!onMaps()) return; closeOptions(); Play.openPop('round'); } }, iconEl('drag-drop-2'), 'Where the round badge sits …');
      bind(() => { const ok = onMaps(); badgeBtn.disabled = !ok; badgeBtn.dataset.tip = ok ? 'Drag the badge over a picture of the TV, its size' : 'Open the maps first: the badge is placed over a picture of the TV'; });
      return h('div', { class: 'stack' }, tablePanel(st, bind, 'screen'),
        tablePanel(st, bind, 'hud'),
        h('div', { class: 'try-row' }, badgeBtn),
        // Third Builder (third-small-labels): G2, the choices named by what they do, folded (YQ21.2: the fold says what it is)
        h('details', { class: 'opt-adv' }, h('summary', {}, 'Video on the TV'),
          segCtl(bind, { label: 'Animated maps and overlays', options: [
            { value: 'noOverlay', label: 'Best picture', tip: 'Video drawn with the map: no flickering black bars over video maps' },
            { value: 'normal', label: 'Smoothest', tip: 'The graphics card lays video over the map: a little lighter for the PC, but some TVs flicker with it' },
            { value: 'noDcomp', label: 'Safest', tip: 'If it still flickers (a little heavier)' }],
          get: () => set().videoPath || 'noOverlay', set: (v) => ts.settings({ videoPath: v }) })),
        restart);
    }
    return tablePanel(st, bind, 'screen');
  }
  // 4.10: Options → Tokens: picture size per 5e size, what new tokens get, the selection ring, the TV
  const PIC_SIZES = () => (FXDATA.current().squares ? [['medium', '1 × 1'], ['large', '2 × 2'], ['huge', '3 × 3'], ['garg', '4 × 4']] : [['tiny', 'Tiny'], ['medium', 'Small / Medium'], ['large', 'Large'], ['huge', 'Huge'], ['garg', 'Gargantuan']]); // (5 Dec 2026, the review: squares under Cyberpunk RED)
  function tokensSection(bind) {
    const tk = () => set().tokens || {};
    const T = (patch) => ts.settings({ tokens: patch });
    const play = () => (typeof Play !== 'undefined' && Play.tokPref ? Play : null); // (Play is a const of its own script)
    const pref = (k, d) => { const p = play(); const v = p ? p.tokPref(k) : undefined; return v ?? d; };
    const setPref = (k, v) => { const p = play(); if (p) p.setTokPref(k, v); refreshOptions(); };
    const picT = {};
    return h('div', { class: 'stack tok-opts' },
      h('h3', { class: 'opt-h', 'data-tip': 'How big a token\'s picture is drawn over its squares' }, 'Picture size'), // (R8: the note became the heading's tip)
      ...PIC_SIZES().map(([k, label]) => sliderCtl(bind, { label, def: Geom.PIC_DEFAULT[k], min: 0.7, max: 1.7, step: 0.05, get: () => (tk().pic || {})[k],
        set: (v) => { clearTimeout(picT[k]); picT[k] = setTimeout(() => T({ pic: { [k]: v } }), 60); }, fmt: pct })),
      h('div', { class: 'ctl-row' }, h('button', { class: 'btn small ghost', 'data-tip': 'Back to the standard sizes', onclick: () => { const was = { ...(tk().pic || {}) }; T({ picReset: true }); UI.toast('Picture sizes reset', { undo: () => T({ pic: was }) }); } }, iconEl('restore'), 'Reset')), // (YS27: one word; YQ22.2: with an Undo)
      optHead('New tokens'),
      segCtl(bind, { label: 'Size', options: (FXDATA.current().squares ? [['medium', '1', '1 × 1'], ['large', '2', '2 × 2'], ['huge', '3', '3 × 3'], ['garg', '4', '4 × 4']] : [['tiny', 'Tiny', 'Tiny'], ['small', 'Small', 'Small'], ['medium', 'Medium', 'Medium'], ['large', 'Large', 'Large'], ['huge', 'Huge', 'Huge'], ['garg', 'Gargantuan', 'Gargantuan']]).map(([value, label, tip]) => ({ value, label, tip })), // (Glinn's rule: Small keeps its button)
        get: () => { const v = pref('size', 'medium'); return FXDATA.current().squares && ['tiny', 'small'].includes(v) ? 'medium' : v; }, set: (v) => setPref('size', v) }),
      toggleCtl(bind, { label: 'Place them hidden', tip: 'The players don\'t see them until you show them', get: () => pref('hidden', false), set: (v) => setPref('hidden', v) }), // (UI audit VJ10)
      toggleCtl(bind, { label: 'New copies get a number (Goblin 1, 2, 3)', get: () => pref('number', true), set: (v) => setPref('number', v) }), // (UI audit VJ9, Glinn)
      segCtl(bind, { label: 'Name tag', options: [{ value: 'off', label: 'Off' }, { value: 'gm', label: 'Only me', tip: 'Under the token on your screen' }, { value: 'all', label: 'Players too', tip: 'On the table as well (not while the token is hidden)' }],
        get: () => pref('tag', 'off'), set: (v) => setPref('tag', v) }),
      optHead('Dragging'), // (YQ22.2: snapping is for every token, not only new ones)
      toggleCtl(bind, { label: 'Snap to the grid', tip: 'Alt does the other while you drag a token', get: () => tk().snap !== false, set: (v) => T({ snap: v }) }), // (UI audit VJ10)
      optHead('On your screen'),
      segCtl(bind, { label: 'Selection ring', options: [{ value: 'thin', label: 'Thin line' }, { value: 'glow', label: 'Soft glow' }],
        get: () => tk().ring || 'thin', set: (v) => T({ ring: v }) }));
  }
  // Options → Sound: the speakers, the fight music, spell sounds (each spell look can use its own file)
  // (YQ9) Listen plays in the sound window on the effects speaker (its test volume too) and turns into Stop meanwhile
  let previewAudio = null; // { skin, pause }
  const listenBtns = new Map();
  function showListen() {
    for (const [id, b] of listenBtns) {
      if (!b.isConnected) { listenBtns.delete(id); continue; }
      const on = !!previewAudio && previewAudio.skin === id;
      if (b.dataset.on === String(on)) continue;
      b.dataset.on = String(on); b.dataset.tip = on ? 'Stop' : 'Listen'; b.classList.toggle('on', on);
      b.replaceChildren(iconEl(on ? 'player-stop' : 'player-play'));
    }
  }
  function previewSfx(skin, { volume, ms } = {}) {
    const again = previewAudio && previewAudio.skin === skin;
    if (previewAudio) previewAudio.pause();
    if (again && volume == null) return; // (a second click: Stop)
    const own = set().sfxMap && set().sfxMap[skin];
    const url = new URL(own && own.url ? own.url : FXDATA.spellSound(skin), location.href).href;
    let t = 0;
    const it = { skin, pause: () => { clearTimeout(t); ts.sound('preview.stop'); if (previewAudio === it) previewAudio = null; showListen(); } };
    previewAudio = it;
    ts.sound('preview', { url, volume: volume ?? set().sfxVolume ?? 0.7 });
    const done = (secs) => { clearTimeout(t); t = setTimeout(() => { if (previewAudio === it) { if (ms) it.pause(); else { previewAudio = null; showListen(); } } }, secs * 1000); };
    if (ms) done(ms / 1000);
    else { const meta = new Audio(); meta.preload = 'metadata'; meta.onloadedmetadata = () => { if (Number.isFinite(meta.duration)) done(meta.duration + 0.3); }; meta.src = url; } // (Stop goes back to Listen when it ends)
    showListen();
  }
  function soundSection(bind) {
    let volT = 0;
    const perLook = h('div', { class: 'sfx-list' });
    let sig = '';
    bind(() => {
      const m = set().sfxMap || {};
      const canPick = !!(S && S.screen === 'play' && S.map); // the library opens on the maps
      const n = JSON.stringify([m, canPick]);
      if (n === sig) return;
      sig = n;
      perLook.replaceChildren(...Object.entries(FXDATA.SKINS).map(([id, sk]) => {
        const mine = m[id];
        return h('div', { class: 'sfx-row', dataset: { flash: `sfx:${id}` } },
          h('span', { class: 'skin-dot', style: `--c:${sk.c}` }, iconEl(sk.icon)), h('span', { class: 'sfx-name' }, sk.label),
          h('span', { class: `sfx-file ellipsis grow ${mine && mine.missing ? 'danger-text' : ''}` }, mine ? mine.name + (mine.missing ? ' (missing)' : '') : 'Built-in'),
          (() => { const b = h('button', { class: 'icon-btn', 'aria-label': `Listen to ${sk.label}`, 'data-tip': 'Listen', onclick: () => previewSfx(id) }, iconEl('player-play')); listenBtns.set(id, b); return b; })(),
          h('button', { class: 'icon-btn', disabled: !canPick, 'aria-label': `Choose a sound for ${sk.label}`, 'data-tip': canPick ? 'Choose a sound from the library' : 'Open a map first: the library opens there',
            onclick: () => { closeOptions(); Play.Drawer.open({ cat: 'sounds', purpose: `sfx:${id}`, back: { options: 'sound' } }); } }, iconEl('folder')),
          mine ? h('button', { class: 'icon-btn', 'aria-label': 'Built-in sound', 'data-tip': 'Back to the built-in sound', onclick: () => ts.settings({ sfxFor: { skin: id, path: null } }) }, iconEl('arrow-back-up')) : null);
      }));
    });
    return h('div', { class: 'stack' },
      optHead('Speakers'),
      soundOutPicker(bind),
      spotifyRow(bind), // (YQ15: Sound leads straight to Spotify)
      optHead('Music'),
      toggleCtl(bind, { label: 'Fight music starts with Initiative', tip: 'For every chapter: the fight music starts and ends with a fight in Initiative', get: () => set().fightAuto, set: (v) => ts.settings({ fightAuto: v }) }),
      optHead('Mixing'), // (YQ23.1: the duck is not about music alone)
      toggleCtl(bind, { label: 'Lower the ambience while effects play', get: () => set().duck, set: (v) => ts.settings({ duck: v }) }),
      optHead(SFX_WORDS.head()), // (5 Dec 2026, the review: the ruleset's words)
      toggleCtl(bind, { label: SFX_WORDS.play(), get: () => set().sfxOn, set: (v) => ts.settings({ sfxOn: v }) }),
      (() => { // (YQ9: let go, a short sample at the new volume)
        const c = sliderCtl(bind, { label: SFX_WORDS.vol(), def: 0.7, min: 0, max: 1, step: 0.01, get: () => set().sfxVolume, set: (v) => { clearTimeout(volT); volT = setTimeout(() => ts.settings({ sfxVolume: v }), 120); }, fmt: pct }); // (YL18 / YQ23.1: says what it moves)
        c.querySelector('input').addEventListener('change', (e) => previewSfx((previewAudio && previewAudio.skin) || Object.keys(FXDATA.SKINS)[0], { volume: Number(e.target.value), ms: 1200 }));
        return c;
      })(),
      h('span', { class: 'ctl-label' }, SFX_WORDS.each()),
      perLook,
      optHead('Soundboard'), // (YL18: the other effects volume, also here; the Soundboard keeps it as a shortcut)
      sliderCtl(bind, { label: 'Pads and screen effects', def: 0.8, min: 0, max: 1, step: 0.01, get: () => set().boardVolume, set: (v) => UI.settingsSoon('boardVolume', { boardVolume: v }), fmt: pct }));
  }

  // 2.3: animated assets: baked once into frame sheets (anim.js, anim-cache.js); how the GM screen draws them
  function animPanel(st, bind) {
    const line = h('div', { class: 'anim-cache-line' });
    const rows = h('div', { class: 'anim-rows' }); // 2.4: each animation of this campaign, and how it is kept
    const disk = h('div', { class: 'anim-disk', hidden: true });
    let lastInfo = null;
    const prep = h('button', { class: 'btn small', 'data-tip': 'Prepares what is still missing' }, iconEl('player-play'), 'Prepare now');
    const clear = h('button', { class: 'btn small', 'data-tip': 'Deletes all prepared animations; those in use are prepared again' }, iconEl('trash'), 'Clear the cache');
    let busy = false;
    async function refresh() {
      if (busy) return;
      busy = true;
      try {
        const i = await ts.anim('info');
        const mb = i.bytes / 1048576;
        const size = i.bytes ? (mb < 0.1 ? '< 0.1 MB' : `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`) : 'empty';
        line.textContent = `${i.sheets} prepared animation${i.sheets === 1 ? '' : 's'} (${size})${i.left ? ` · ${i.left} still to prepare` : ''}${i.failed ? ` · ${i.failed} play${i.failed === 1 ? 's' : ''} as video` : ''}`;
        // 2.5: room on the library's disk (baking pauses below 500 MB)
        disk.hidden = !i.low;
        if (i.low) disk.textContent = `${i.paused ? 'Preparing is paused: only' : 'Only'} ${i.free < 1073741824 ? `${Math.round(i.free / 1048576)} MB` : `${(i.free / 1073741824).toFixed(1)} GB`} free on the disk with your library. Preparing animations needs some room (about 2 MB each).`;
        lastInfo = i;
        prep.disabled = !i.left && !i.failed;
        clear.disabled = !i.sheets;
        const list = await ts.anim('list');
        rows.replaceChildren(...(list || []).map((a) => h('div', { class: `anim-row ${a.video ? 'is-video' : ''}` },
          UI.wrapName(a.name, 'grow'),
          h('span', { class: 'anim-row-fps', 'data-tip': a.baked ? `${a.px} px, ${a.frames} frames (the file: ${a.src} a second)${a.blend ? '. Few frames a second: they are blended into each other, so it still moves smoothly' : ''}` : a.video ? `Plays as a video: ${a.video}` : 'Not prepared yet' },
            a.baked ? `${Math.round(a.fps)} fps${a.blend ? ' · smoothed' : ''}` : a.video ? 'video' : '…'))));
        rows.hidden = !(list && list.length);
      } catch {} finally { busy = false; }
    }
    prep.onclick = async () => { await ts.anim('retry'); refresh(); };
    // 2.5: asks first: baking everything again can take a while
    clear.onclick = () => {
      const i = lastInfo || {};
      const mins = Math.max(1, Math.round((i.rebakeSecs || 0) / 60));
      const dlg = UI.dialog('Clear the cache?', h('div', { class: 'stack' },
        h('p', {}, `${i.sheets || 0} prepared animation${i.sheets === 1 ? '' : 's'} (${i.bytes ? `${Math.max(0.1, Math.round(i.bytes / 104857.6) / 10)} MB` : 'empty'}) are deleted.`),
        i.used ? h('p', {}, `The ${i.used} animation${i.used === 1 ? '' : 's'} your maps use are prepared again right away: about ${mins} minute${mins === 1 ? '' : 's'}. Meanwhile they play as videos (the maid runs at the top).`) : null,
        h('div', { class: 'modal-actions' },
          h('button', { class: 'btn', onclick: () => dlg.close() }, 'Cancel'), // (YS23.2)
          h('button', { class: 'btn danger', onclick: async () => { dlg.close(); await ts.anim('clear'); refresh(); } }, iconEl('trash'), 'Clear the cache'))));
    };
    refresh();
    const off = AnimBaker.on(() => { if (!line.isConnected) { off(); return; } clearTimeout(line._t); line._t = setTimeout(refresh, 400); });
    return h('div', { class: 'stack anim-perf' },
      h('div', { class: 'ctl' }, h('span', { class: 'ctl-label' }, 'Animated assets'), line, disk, rows, h('div', { class: 'ctl-row' }, prep, clear)));
    // (G1: how much your screen draws is part of Quality on top of Performance; the single settings are under its Advanced)
  }

  // 2.4: the benchmark (bench.js, main.js): the map on the TV measured for 20 s, or twice (animations as videos, then
  // baked). Each result next to the one before on the same map: better in green, worse in red.
  const benchWhen = (t) => {
    const d = new Date(t); const now = new Date();
    const hm = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === now.toDateString() ? `today ${hm}` : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${hm}`;
  };
  const benchMem = (mb) => (mb == null ? '–' : mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);
  // the difference to an earlier value: up is better for frames, down for the processor and memory
  function benchDelta(now, before, { lowerBetter = false, unit = '' } = {}) {
    if (now == null || before == null) return null;
    const d = Math.round((now - before) * 10) / 10;
    if (Math.abs(d) < (unit === ' MB' ? 20 : 1)) return h('span', { class: 'bench-d same' }, '±0');
    const good = lowerBetter ? d < 0 : d > 0;
    return h('span', { class: `bench-d ${good ? 'good' : 'bad'}` }, `${d > 0 ? '+' : '−'}${Math.abs(d)}${unit}`);
  }
  function benchCard(rs, all) {
    const row = (label, ...cells) => h('div', { class: 'bench-row' }, h('span', { class: 'bench-k' }, label), ...cells.map((c) => h('span', { class: 'bench-v' }, c)));
    const tvTxt = (r) => (r.tv ? `${r.tv.fps} fps` : 'no answer');
    // 2.5: the animations themselves: how much of their own speed they really showed on the TV
    const mo = (r) => (r && r.motion ? r.motion.tv : null);
    const moTxt = (r) => { const x = mo(r); return x && x.count ? `${x.ratio} % of their speed` : '–'; };
    const slowTxt = (r) => { const x = mo(r); return x && x.slowest ? h('span', { 'data-tip': x.slowest.name }, `${x.slowest.fps} of ${x.slowest.want} fps · `, UI.wrapName(x.slowest.name, 'bench-name')) : '–'; };
    const stillTxt = (r) => { const x = mo(r); return x && x.still ? `${(x.still.ms / 1000).toFixed(x.still.ms < 1000 ? 2 : 1)} s` : '–'; };
    const footTxt = (r) => (r.tvFps ? r.tvFps + ' fps target · ' + (r.fxRes ? r.fxRes + '% FX · ' : '') + (r.particles ? r.particles + '% particles · ' : '') : '') + `${r.quality} effects · your screen ${({ smooth: 'full speed', light: '12 fps', still: 'still', '20': '20 fps', '30': '30 fps' })[r.gmAnim] || r.gmAnim}${r.gmFx ? `, effects ${({ smooth: 'full speed', light: '12 fps', still: 'still', '20': '20 fps', '30': '30 fps' })[r.gmFx] || r.gmFx}` : ''} · drawn by the ${r.animDraw === 'cpu' ? 'processor' : 'graphics card'}`;
    const animTxt = (r) => (r.anim ? `${r.anim.animated}${r.anim.animated ? ` (${r.anim.baked} prepared${r.anim.blended ? `, ${r.anim.blended} smoothed` : ''}${r.anim.videos ? `, ${r.anim.videos} videos` : ''})` : ''}` : '–');
    if (rs.length === 2) { // videos vs baked, or (Beta 1) graphics card vs processor
      const [a, b] = rs;
      const col = { videos: 'As videos', baked: 'Prepared', gpu: 'Graphics card', cpu: 'Processor' };
      return h('div', { class: 'bench-card pair' },
        h('div', { class: 'bench-head' }, UI.wrapName(a.map, 'grow', 'b'), h('span', { class: 'faint' }, `${benchWhen(b.t)}`)),
        h('div', { class: 'bench-row head' }, h('span', { class: 'bench-k' }), h('span', { class: 'bench-v' }, col[a.label] || a.label), h('span', { class: 'bench-v' }, col[b.label] || b.label)),
        row('Animations', moTxt(a), h('span', {}, `${moTxt(b)} `, benchDelta(mo(b) && mo(b).ratio, mo(a) && mo(a).ratio, { unit: ' %' }))),
        row('Slowest', slowTxt(a), slowTxt(b)),
        row('Longest still', stillTxt(a), stillTxt(b)),
        row('TV', a.tv ? `${a.tv.fps} fps` : '–', h('span', {}, b.tv ? `${b.tv.fps} fps ` : '–', benchDelta(b.tv && b.tv.fps, a.tv && a.tv.fps))),
        row('Worst 1 %', a.tv ? `${a.tv.low} fps` : '–', h('span', {}, b.tv ? `${b.tv.low} fps ` : '–', benchDelta(b.tv && b.tv.low, a.tv && a.tv.low))),
        row('Stutters', a.tv ? String(a.tv.stutters) : '–', h('span', {}, b.tv ? `${b.tv.stutters} ` : '–', benchDelta(b.tv && b.tv.stutters, a.tv && a.tv.stutters, { lowerBetter: true }))),
        row('Your screen', a.gm ? `${a.gm.fps} fps` : '–', h('span', {}, b.gm ? `${b.gm.fps} fps ` : '–', benchDelta(b.gm && b.gm.fps, a.gm && a.gm.fps))),
        row('Processor', `${a.cpu.all ?? '–'} %`, h('span', {}, `${b.cpu.all ?? '–'} % `, benchDelta(b.cpu.all, a.cpu.all, { lowerBetter: true, unit: ' %' }))),
        row('Graphics', `${a.cpu.gpu ?? '–'} %`, h('span', {}, `${b.cpu.gpu ?? '–'} % `, benchDelta(b.cpu.gpu, a.cpu.gpu, { lowerBetter: true, unit: ' %' }))),
        row('Memory', benchMem(a.mem.all), benchMem(b.mem.all)),
        h('div', { class: 'bench-foot faint' }, `Animations: ${animTxt(b)} · ${footTxt(b)}`));
    }
    const r = rs[0];
    const prev = all.filter((x) => x.mapId === r.mapId && x.label === 'normal' && x.t < r.t).pop() || null;
    return h('div', { class: 'bench-card' },
      h('div', { class: 'bench-head' }, UI.wrapName(r.map, 'grow', 'b'), h('span', { class: 'faint' }, benchWhen(r.t))),
      mo(r) && mo(r).count ? row('Animations', h('span', {}, `${moTxt(r)} `, prev ? benchDelta(mo(r).ratio, mo(prev) && mo(prev).ratio, { unit: ' %' }) : null)) : null,
      mo(r) && mo(r).count ? row('Slowest', slowTxt(r)) : null,
      mo(r) && mo(r).count ? row('Longest still', stillTxt(r)) : null,
      row('TV', h('span', {}, `${tvTxt(r)} `, prev ? benchDelta(r.tv && r.tv.fps, prev.tv && prev.tv.fps) : null)),
      row('Worst 1 %', r.tv ? `${r.tv.low} fps · ${r.tv.stutters} stutter${r.tv.stutters === 1 ? '' : 's'}` : '–'),
      row('Your screen', r.gm ? `${r.gm.fps} fps` : '–'),
      row('Processor', h('span', {}, `TV ${r.cpu.tv ?? '–'} %, you ${r.cpu.gm ?? '–'} %, graphics ${r.cpu.gpu ?? '–'} % `, prev ? benchDelta(r.cpu.all, prev.cpu.all, { lowerBetter: true, unit: ' %' }) : null)),
      row('Memory', benchMem(r.mem.all)),
      row('Assets', animTxt(r)),
      h('div', { class: 'bench-foot faint' }, `${footTxt(r)} · ${r.seconds} s${prev ? ` · compared with ${benchWhen(prev.t)}` : ''} · ${r.version}`));
  }
  // the runs, newest first; the two halves of a "videos vs baked" go together
  function benchGroups(all) {
    const out = []; const seen = new Set();
    for (const r of all.slice().reverse()) {
      if (r.pair) { if (seen.has(r.pair)) continue; seen.add(r.pair); const two = all.filter((x) => x.pair === r.pair); if (two.length === 2) out.push(two); }
      else out.push([r]);
    }
    return out;
  }
  function benchPanel(bind) {
    const run = h('button', { class: 'btn small primary', 'data-tip': 'Measures the map on the TV for 20 seconds. Hands off meanwhile' }, iconEl('gauge'), 'Run benchmark');
    const cmp = h('button', { class: 'btn small', 'data-tip': 'Measures twice, 15 seconds each: animations as videos, then as prepared frames' }, iconEl('arrows-shuffle'), 'Videos vs prepared');
    const drw = h('button', { class: 'btn small', 'data-tip': 'Measures twice, 15 seconds each: graphics card, then processor. Keeps the better one' }, iconEl('cpu'), 'Graphics card vs processor');
    const status = h('div', { class: 'bench-status', hidden: true });
    const list = h('div', { class: 'bench-list' });
    const more = h('button', { class: 'btn ghost small', hidden: true, onclick: () => allResults() }, 'All results…');
    let ends = 0; let label = ''; let timer = 0; let busy = false;
    const TIPS = [run, cmp, drw].map((b) => b.dataset.tip);
    const why = () => { const t = (S && S.table) || {}; return !t.open || !t.liveMapId ? 'Open the table and show a map on it first' : t.blackout ? 'Blackout is on: the TV shows nothing to measure' : ''; };
    const gate = () => { const w = why(); [run, cmp, drw].forEach((b, i) => { b.disabled = busy || !!w; b.dataset.tip = w || TIPS[i]; }); }; // (YQ24.2: grey with the reason while there is nothing to measure)
    const tick = () => {
      if (!status.isConnected) { clearInterval(timer); return; }
      status.textContent = `${label}: ${Math.max(0, Math.round((ends - Date.now()) / 1000))} s, hands off …`;
    };
    function running(on, seconds) {
      busy = on; gate(); status.hidden = !on;
      clearInterval(timer);
      if (!on) return;
      ends = Date.now() + seconds * 1000;
      label = label || 'Measuring';
      timer = setInterval(tick, 400); tick();
    }
    async function fill() {
      const all = (await ts.bench('list')) || [];
      const groups = benchGroups(all);
      list.replaceChildren(...groups.slice(0, 2).map((g) => benchCard(g, all)));
      more.hidden = groups.length <= 2;
    }
    async function start(mode) {
      const r = await ts.bench('start', { mode });
      if (!r || !r.ok) { UI.toast((r && r.error) || 'The benchmark could not start', { kind: 'error' }); return; }
      label = mode === 'compare' ? 'As videos' : mode === 'draw' ? 'Graphics card' : 'Measuring';
      running(true, r.seconds);
    }
    run.onclick = () => start('normal');
    cmp.onclick = () => start('compare');
    drw.onclick = () => start('draw');
    const LABELS = { videos: 'As videos', baked: 'Prepared', gpu: 'Graphics card', cpu: 'Processor' };
    const off = Bench.on((e) => {
      if (!list.isConnected) { off(); return; }
      if (e.op === 'progress') { label = LABELS[e.label] || 'Measuring'; tick(); }
      if (e.op === 'done' || e.op === 'error') { running(false); fill(); }
    });
    if (bind) bind(gate); else gate();
    ts.bench('running').then((b) => { if (b) running(true, Math.max(1, b.seconds - (Date.now() - b.started) / 1000)); });
    fill();
    return h('div', { class: 'ctl bench' }, h('span', { class: 'ctl-label' }, 'Benchmark'),
      h('div', { class: 'ctl-row wrap' }, run, cmp, drw), status, list, more);
  }
  async function allResults() {
    const dlg = UI.dialog('Benchmarks', UI.loader('Looking …'), { wide: true });
    const fill = async () => {
      const all = (await ts.bench('list')) || [];
      dlg.body.innerHTML = '';
      if (!all.length) { dlg.body.append(h('p', { class: 'hint' }, 'No results yet.')); return; }
      dlg.body.append(h('div', { class: 'bench-list wide' }, ...benchGroups(all).map((g) => benchCard(g, all))),
        h('div', { class: 'ctl-row' }, h('button', { class: 'btn small danger', onclick: async () => { const r = await ts.bench('clear'); fill(); if (r && r.before && r.before.length) UI.toast('Results cleared', { undo: async () => { await ts.bench('restore', { list: r.before }); fill(); } }); } }, iconEl('trash'), 'Clear all results')));
    };
    fill();
  }

  // (YQ15) Sound → Spotify: linked as whom, or Link; the button opens the Spotify panel on the maps
  function spotifyRow(bind) {
    const text = h('span', { class: 'grow ellipsis' });
    const btn = h('button', { class: 'btn small', onclick: async () => {
      closeOptions();
      if (!(S && S.campaign)) return;
      if (S.screen !== 'play') {
        await ts.cmd('campaign.play');
        for (let i = 0; i < 60 && !(S && S.screen === 'play' && document.body.dataset.screen === 'play'); i++) await new Promise((r) => setTimeout(r, 50));
      }
      if (typeof Play !== 'undefined') Play.TB.openPanel('spotify');
    } }, iconEl('brand-spotify'), h('span'));
    bind(() => {
      const sp = (S && S.spotify) || {};
      text.textContent = sp.linked ? `Linked${sp.user ? ` as ${sp.user}` : ''}` : 'Not linked';
      btn.lastChild.textContent = sp.linked ? 'Open' : 'Link';
      btn.disabled = !(S && S.campaign);
      btn.dataset.tip = S && S.campaign ? 'The Spotify panel on the maps' : 'Open a campaign first: the panel is on its maps';
    });
    return h('div', { class: 'ctl spotify-row' }, h('span', { class: 'ctl-label' }, 'Spotify'), h('div', { class: 'sound-out-row' }, text, btn));
  }
  // Where the table's sound plays: the TV (HDMI), the laptop or a Bluetooth speaker, one for the
  // ambience and music and one for the effects. The list comes from the sound window, which plays
  // everything the table hears; Test plays a chime on that speaker.
  // (YQ23.2) Test says where the chime went: the chosen speaker, or the system's when that one is not connected
  function speakerSays(which) {
    const st = (S && S.settings) || {};
    const k = which === 'fx' && st.fxOut != null ? 'fx' : 'music';
    const id = k === 'fx' ? st.fxOut : st.soundOut;
    const name = k === 'fx' ? st.fxOutLabel : st.soundOutLabel;
    const lost = S && S.sound && S.sound.lost;
    if (id && lost && (lost[which] || lost[k])) return 'Not connected: played on the system speaker';
    return `Playing on ${id ? name || 'the chosen speaker' : 'the system speaker'}`;
  }
  async function testSpeaker(which, line) {
    const x = await ts.sound('test', { which });
    if (x && x.muted) { UI.toast('The table is muted', { ms: 4000, action: { label: 'Unmute', run: () => ts.cmd('sound.quiet', { on: false }) } }); return; }
    const text = speakerSays(which);
    if (!line) { UI.toast(text, { ms: 2000 }); return; }
    clearTimeout(line._t); line.textContent = text; line.hidden = false;
    line._t = setTimeout(() => { line.hidden = true; }, 2000);
  }
  function soundOutPicker(bind) {
    let list = [];
    const SAME = '__same';
    const rows = [
      { which: 'music', label: 'Ambience and music play on', key: 'soundOut', labelKey: 'soundOutLabel' },
      { which: 'fx', label: 'Sound effects play on', key: 'fxOut', labelKey: 'fxOutLabel', same: true, get tip() { return `Soundboard, ${FXDATA.current().areas.one} sounds, thunder, countdown`; } },
    ];
    const sels = rows.map((r) => {
      const sel = UI.pick({ 'aria-label': r.label, class: 'sound-out', dataset: { which: r.which } });
      sel.addEventListener('change', () => {
        const v = sel.value;
        const d = list.find((x) => x.id === v);
        ts.settings({ [r.key]: v === SAME ? null : v, [r.labelKey]: d ? d.label : '' });
      });
      sel.addEventListener('focus', fill); // speakers come and go (the TV switched on, Bluetooth paired)
      return sel;
    });
    // (YQ16) refilled when the section opens, on focus and when the devices change, never on the press that opens the
    // list, and only when something changed: a rebuilt list flickered, closed or moved its highlighted line
    let filled = null; let shown = false;
    const onDevices = () => { if (!sels[0].isConnected) { if (shown) navigator.mediaDevices.removeEventListener('devicechange', onDevices); return; } shown = true; fill(); };
    if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', onDevices);
    async function fill() {
      list = (await ts.sound('devices')) || [];
      const st0 = (S && S.settings) || {};
      const n = JSON.stringify([list, rows.map((r) => [st0[r.key], st0[r.labelKey]])]);
      if (n === filled) return;
      filled = n;
      rows.forEach((r, i) => {
        const sel = sels[i];
        const st = (S && S.settings) || {};
        const id = st[r.key];
        sel.innerHTML = '';
        if (r.same) sel.append(h('option', { value: SAME }, 'Same as the ambience'));
        sel.append(h('option', { value: '' }, 'System default'));
        for (const d of list) sel.append(h('option', { value: d.id }, d.label));
        if (id && !list.some((d) => d.id === id)) sel.append(h('option', { value: id }, `${st[r.labelKey] || 'The chosen speaker'} (not connected)`));
        sel.value = id == null ? (r.same ? SAME : '') : id;
      });
    }
    // filled again when the choice changes from elsewhere (Options and the campaign page's table check show the same)
    let sig = null;
    const sync = () => { const st = (S && S.settings) || {}; const n = JSON.stringify([st.soundOut, st.fxOut, st.soundOutLabel, st.fxOutLabel]); if (n !== sig) { sig = n; fill(); } };
    if (bind) bind(sync); else sync();
    return h('div', { class: 'stack sound-outs' }, ...rows.map((r, i) => { const said = h('p', { class: 'hint sound-test-say', hidden: true });
      return h('div', { class: 'ctl', 'data-tip': r.tip || null },
        h('span', { class: 'ctl-label' }, r.label),
        h('div', { class: 'sound-out-row' }, sels[i],
          h('button', { class: 'btn small', 'aria-label': `Test: ${r.label}`, 'data-tip': 'Plays a chime on this speaker', onclick: () => testSpeaker(r.which, said) }, iconEl('volume'), 'Test')), said); }));
  }

  // ---------- the live display on the Performance page (Glinn 26 Dec 2026) ----------
  // What the TV and this screen really draw, the last minute of it, and how busy the PC is. An orange line: a setting was
  // changed there. The TV reports by itself every two seconds; the rest is measured only while the page is open.
  const live = { tv: [], gm: [], marks: [], tvAt: null }; // { t, v (null: nothing to count), idle, of }
  const SPAN = 60000;
  function liveTv(r) {
    if (!r || typeof r !== 'object' || r.status === 'reset') return;
    const x = (S && S.settings) || {}; const light = r.status === 'trees' && (x.fxLight === 'light' || (x.fxLight !== 'full' && (x.tvDetail <= 50 || r.quality !== 'high')));
    live.tvAt = { t: Date.now(), v: r.status === 'hidden' || r.status === 'idle' ? null : r.fps, idle: r.status === 'idle', of: light ? 20 : x.tvFps || (r.quality === 'low' ? 30 : 60) };
    live.tv.push(live.tvAt); while (live.tv.length && live.tv[0].t < Date.now() - SPAN - 4000) live.tv.shift();
  }
  function perfLive(bind) {
    const NS = 'http://www.w3.org/2000/svg';
    const box = (cls, name) => {
      const n = h('b'), of = h('small'), note = h('small', { class: 'pl-note' });
      const g = document.createElementNS(NS, 'svg'); g.setAttribute('viewBox', '0 0 300 34'); g.setAttribute('preserveAspectRatio', 'none'); g.setAttribute('aria-hidden', 'true');
      return { el: h('div', { class: cls }, h('span', { class: 'pl-name' }, name), h('div', { class: 'pl-n' }, n, of), note, g), n, of, note, g };
    };
    const load = (name) => { const i = h('i'), v = h('span'); return { row: [h('span', {}, name), h('span', { class: 'pl-bar' }, i), v], set: (p) => { i.style.width = `${p == null ? 0 : p}%`; v.textContent = p == null ? '—' : `${p} %`; } }; };
    const tv = box('pl-tv', 'Player TV'), gm = box('pl-gm', 'GM screen'), card = load('Graphics card'), cpu = load('Processor');
    const el = h('div', { class: 'perf-live' }, tv.el, gm.el, h('div', { class: 'pl-pc', 'data-tip': 'All programs together' }, h('span', { class: 'pl-name' }, 'This PC'), h('div', { class: 'pl-load' }, ...card.row, ...cpu.row)));
    const show = (b, p, list) => {
      b.n.textContent = !p ? '—' : p.idle ? 'Idle' : p.v == null ? '—' : String(p.v);
      b.of.textContent = p && p.v != null ? `of ${p.of} fps` : '';
      b.el.classList.toggle('slow', !!p && p.v != null && p.v < p.of * 0.85);
      const now = Date.now(); const top = Math.max(20, ...list.map((q) => Math.max(q.v || 0, q.of || 0))); const X = (t) => (300 * (1 - (now - t) / SPAN)).toFixed(1);
      let d = ''; let pen = false; for (const q of list) { if (q.v == null) { pen = false; continue; } d += `${pen ? 'L' : 'M'}${X(q.t)} ${(32 - (Math.min(q.v, top) / top) * 28).toFixed(1)}`; pen = true; }
      const mk = (tag, a) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
      b.g.replaceChildren(...live.marks.filter((t) => t > now - SPAN).map((t) => mk('line', { class: 'pl-mark', x1: X(t), x2: X(t), y1: 0, y2: 34 })), mk('path', { d: d || 'M0 0' }));
    };
    let sig = null; const words = { high: 'High detail', medium: 'Medium detail', low: 'Low detail' };
    bind(() => {
      const x = (S && S.settings) || {}; const t = (S && S.table) || {};
      const lim = !!t.liveMapId && x.liveQuality !== (x.quality || 'high');
      tv.note.textContent = !t.open ? 'Table closed' : !lim && x.tvDetail < 0 ? 'Potato PC' : !lim && x.tvDetail === 0 ? 'Minimal' : words[x.liveQuality] || '';
      gm.note.textContent = x.dmDetail < 0 ? 'Potato PC' : x.gmFx === 'still' ? 'Still preview' : words[x.editQuality] || '';
      const n = JSON.stringify(['tvDetail', 'dmDetail', 'tvFps', 'fxRes', 'particles', 'treeShade', 'fxLight', 'fxSteps', 'backdrop', 'mapRest', 'travelRate', 'gmFx', 'gmAnim', 'gmRes', 'gmParticles', 'gmTreeShade', 'gmLight', 'gmSteps', 'animDraw', 'spellGpu', 'buildWide', 'liveQuality'].map((k) => x[k]));
      if (sig !== null && n !== sig) { live.marks.push(Date.now()); while (live.marks.length > 40) live.marks.shift(); }
      sig = n;
    });
    const count = (v) => ({ v, map: v && v.map && v.map.id, a: v ? v.stats.frames : 0, b: (v && v.stats.treeFrames) || 0, t: performance.now() });
    const view = () => (document.body.dataset.screen === 'play' && !document.hidden ? Play.view() : null);
    let was = count(view()); live.gm = [];
    const step = () => {
      if (!el.isConnected) { clearInterval(timer); if (!document.querySelector('.perf-live')) ts.pcLoad(false); return; }
      const is = count(view());
      if (is.v && is.v === was.v && is.map === was.map) {
        const s = (is.t - was.t) / 1000; const f = (is.a - was.a) / s; const tr = (is.b - was.b) / s; const n = Math.round(Math.max(f, tr));
        live.gm.push({ t: Date.now(), v: n < 1 ? null : n, idle: n < 1, of: Math.round(1000 / is.v.previewGap(!!(is.v.stats.travel && is.v.stats.travel.moving))) || 1 });
      } else live.gm.push({ t: Date.now(), v: null, idle: false, of: 0 });
      was = is; while (live.gm.length > 32) live.gm.shift();
      const at = live.tvAt && Date.now() - live.tvAt.t < 6000 && S && S.table && S.table.open ? live.tvAt : null;
      show(tv, at, live.tv); show(gm, live.gm[live.gm.length - 1], live.gm);
      ts.pcLoad().then((p) => { if (p) { card.set(p.gpu); cpu.set(p.cpu); } }).catch(() => {});
    };
    const timer = setInterval(step, 2000);
    show(tv, live.tvAt && Date.now() - live.tvAt.t < 6000 ? live.tvAt : null, live.tv); show(gm, null, []); card.set(null); cpu.set(null); ts.pcLoad().catch(() => {});
    return el;
  }

  const optIds = { app: 'check', camp: 'campaign' }; // the section open in each panel
  let optScope = 'app';
  // (YQ3) the rail's Settings on the maps opens the panel last opened there (Campaign settings at first)
  let mapScope = (() => { try { return localStorage.getItem('settingsScope') === 'app' ? 'app' : 'camp'; } catch { return 'camp'; } })();
  const panelsMoved = () => window.dispatchEvent(new Event('ts-panels')); // (YQ11: the rail lights Settings and Guide while open)
  let optBody = null;
  let optNav = null;
  let optTitle = null;
  let optPin = null; // (what stays under the title while the page scrolls)
  // Tablescape settings (Ctrl ,); a section of Campaign settings opens that panel instead (Beta 3.18)
  function openOptions(section, flash) { return openPanel(section ? scopeOf(section) : 'app', section, flash); }
  function openCampaignSettings(section) { return openPanel('camp', section); }
  function openPanel(scope, section, flash) {
    // (UI audit VJ5: on the home screen a campaign is picked but not open yet: the home screen opens it and comes back
    // here. It said "Open a campaign first".)
    if (scope === 'camp' && !(S && S.campaign)) {
      if (document.body.dataset.screen !== 'play' && typeof Home !== 'undefined' && Home.campaignSettings && Home.picked && Home.picked()) { closeOptions(true); Home.campaignSettings(section); return; }
      UI.toast('Open a campaign first'); return;
    }
    const swap = !!(setupEl && optScope !== scope);
    if (swap) closeOptions(true); // (from one to the other: no sliding out and in)
    optScope = scope;
    if (document.body.dataset.screen === 'play' && mapScope !== scope) { mapScope = scope; try { localStorage.setItem('settingsScope', scope); } catch { /* */ } }
    const list = sectionsOf(scope);
    if (section && list.some((x) => x.id === section)) {
      if (optIds[scope] === 'picture' && section !== 'picture' && S && S.testPicture) ts.cmd('table.test', { on: false });
      if (optIds[scope] === 'screens' && section !== 'screens') Home.screensOff();
      if (optIds[scope] === 'tv' && section !== 'tv' && S && S.table && S.table.calibrating) ts.cmd('table.calibrate', { on: false }); // (YO24.1, YQ21.7: the card frame goes too, like the test picture)
      optIds[scope] = section;
    }
    if (!setupEl) {
      // Beta 3.17: it slides in from the right like the home screen's pop-ups, its edge the orange diagonal
      const camp = scope === 'camp';
      const name = camp ? 'Campaign settings' : 'Tablescape settings';
      const other = h('button', { class: 'opt-other', dataset: { to: camp ? 'app' : 'camp' }, onclick: () => openPanel(camp ? 'app' : 'camp') },
        iconEl(camp ? 'settings' : 'building-castle'), h('span', {}, camp ? 'Tablescape settings' : 'Campaign settings'));
      optNav = h('nav', { class: 'opt-nav', role: 'tablist', 'aria-label': name },
        ...list.map((x) => h('button', { class: 'opt-tab', role: 'tab', dataset: { id: x.id }, onclick: () => openPanel(scope, x.id) }, iconEl(x.icon), h('span', {}, x.label))),
        other);
      optTitle = h('div', { class: 'opt-title' });
      const secNow = () => list.find((x) => x.id === optIds[scope]);
      const optTips = UI.helpTip(() => { const sec = secNow(); return sec ? `${name} › ${sec.title || sec.label}` : name; }, () => { const sec = secNow(); return sec ? sec.tips : []; }); // 4.3.1
      optBody = h('div', { class: 'opt-body' }); optPin = h('div', { class: 'opt-pin' });
      const panel = h('div', { class: `modal options ${camp ? 'camp' : ''}`, role: 'dialog', 'aria-label': name, dataset: { scope } },
        h('div', { class: 'opt-top' },
          h('div', { class: 'opt-top-row' }, h('span', { class: 'hm-caps opt-caption' }, camp ? S.campaign.name : 'For every campaign'),
            h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', 'data-key': 'Esc', onclick: closeOptions }, iconEl('x'))),
          h('h2', { class: 'opt-big' }, name)),
        h('div', { class: 'opt-cols' },
          optNav,
          h('div', { class: 'opt-main' },
            h('div', { class: 'opt-headrow' }, optTitle, optTips), optPin,
            optBody)));
      const ns = 'http://www.w3.org/2000/svg';
      const edgeSvg = document.createElementNS(ns, 'svg');
      edgeSvg.setAttribute('class', 'hm-dr-edge opt-edge'); edgeSvg.setAttribute('aria-hidden', 'true');
      for (const cls of ['glow', 'line']) { const l = document.createElementNS(ns, 'line'); l.setAttribute('x1', '90'); l.setAttribute('y1', '0'); l.setAttribute('x2', '0'); l.setAttribute('y2', '100%'); l.setAttribute('class', cls); edgeSvg.append(l); }
      if (optLeaving) { optLeaving.remove(); optLeaving = null; } // (one still sliding out: gone at once)
      setupEl = h('div', { class: `modal-back options-back${swap ? ' still' : ''}`, onpointerdown: (e) => { if (e.target === setupEl) closeOptions(); } }, edgeSvg, panel);
      document.body.append(setupEl);
    }
    fillOptions();
    if (flash) flashOption(String(flash));
    panelsMoved();
  }
  const optScroll = {}; // (YQ11) where each section was scrolled to
  function fillOptions() {
    if (!setupEl) return;
    setupRefs = [];
    const bind = (fn) => { setupRefs.push(fn); fn(); };
    const list = sectionsOf(optScope);
    const sec = list.find((x) => x.id === optIds[optScope]) || list[0];
    for (const b of optNav.querySelectorAll('.opt-tab')) { const on = b.dataset.id === sec.id; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
    optTitle.replaceChildren(h('h2', {}, sec.title || sec.label));
    if (optBody.dataset.id) optScroll[`${optScope}:${optBody.dataset.id}`] = optBody.scrollTop; // (YQ11: a section keeps its place)
    const again = optBody.dataset.id === sec.id;
    if (!again) Home.coverBack(); // (audit YA41: leaving the tab closes the cover picker)
    optBody.innerHTML = '';
    optBody.dataset.id = sec.id;
    optPin.replaceChildren(...(sec.id === 'perf' ? [perfLive(bind)] : []));
    try { optBody.append(optSection(sec.id, bind)); } catch (err) {
      console.error(`options ${sec.id}: ${err && err.stack ? err.stack : err}`);
      optBody.append(h('p', { class: 'hint' }, 'This part ran into a problem (the log: Guide → Report a problem).'));
    }
    optBody.scrollTop = optScroll[`${optScope}:${sec.id}`] || 0;
    if (!again && !matchMedia('(prefers-reduced-motion: reduce)').matches) optBody.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: 'ease-out' }); // (and fades in)
  }
  function refreshOptions() {
    const cap = setupEl && optScope === 'camp' && S && S.campaign ? setupEl.querySelector('.opt-caption') : null; // (renamed meanwhile)
    if (cap && cap.textContent !== S.campaign.name) cap.textContent = S.campaign.name;
    for (const f of setupRefs) f();
  }
  // a sound picked in the library for a spell look: its row lights up
  function flashOption(k) {
    const until = performance.now() + 1200;
    let first = true;
    const step = () => {
      let el = setupEl && [...setupEl.querySelectorAll('[data-flash]')].find((x) => x.dataset.flash === k);
      if (!el && optBody) { // (UI audit VC3) a line by its label, from the Command search; a fold it lies in opens
        const lab = [...optBody.querySelectorAll('.ctl-label, h3.opt-h, button.btn, button.link-btn, b, summary')].find((x) => ownText(x) === k);
        if (lab) { el = lab.closest('label, .ctl, .opt-row') || lab; const fold = el.closest('details'); if (fold) fold.open = true; }
      }
      if (el && !el.classList.contains('flash')) {
        if (first) { el.scrollIntoView({ block: 'nearest' }); first = false; }
        el.classList.add('flash');
        setTimeout(() => el.classList.remove('flash'), 1700);
      }
      if (performance.now() < until) setTimeout(step, 60);
    };
    step();
  }
  let optLeaving = null;
  function closeOptions(quick) {
    if (!setupEl) return;
    UI.closeMenu();
    // (Beta 3.38) it slides out the way it came in (quick: gone at once, when another panel takes its place)
    const gone = setupEl;
    if (optBody && optBody.dataset.id) optScroll[`${optScope}:${optBody.dataset.id}`] = optBody.scrollTop;
    if (optLeaving) optLeaving.remove();
    if (quick === true) { gone.remove(); optLeaving = null; } else { optLeaving = gone; gone.classList.add('out'); setTimeout(() => { gone.remove(); if (optLeaving === gone) optLeaving = null; }, 380); }
    setupEl = null;
    setupRefs = [];
    if (previewAudio) { previewAudio.pause(); previewAudio = null; }
    if (S && S.table.calibrating) ts.cmd('table.calibrate', { on: false });
    if (S && S.testPicture) ts.cmd('table.test', { on: false });
    Home.screensOff(); Home.coverBack(); // (a screen tried on the TV from Campaign settings goes off again)
    panelsMoved();
  }

  // ---------------------------------------------------------------------
  // The Guide (guide.js): keys, first evening, files, what's new, report a problem. ? opens it on any screen.
  // ---------------------------------------------------------------------
  function toggleHelp(force, tab) {
    const show = force ?? !Guide.isOpen();
    if (!show) { Guide.close(); return; }
    Guide.open(tab); // (YQ27.3: the tab last open)
  }
  // The shortcut sheet closes with Esc or ? on any screen.
  window.addEventListener('keydown', (e) => {
    // 4.0.1: Ctrl + / Ctrl − / Ctrl 0: the size of this window's interface (not the TV's)
    // UI audit VB4: not on the number keys 1 to 9. On a Swiss keyboard Shift + 1 prints "+", and Ctrl + Shift + 1 is a
    // starred Soundboard sound. The keys where + and − sit on a US keyboard, and the number pad's, count too.
    const sizeKey = (e.ctrlKey || e.metaKey) && !e.altKey && ts.role !== 'table' && !/^Digit[1-9]$/.test(e.code)
      ? (e.key === '0' || e.code === 'Numpad0' ? 'zero' : e.key === '-' || e.code === 'Minus' || e.code === 'NumpadSubtract' ? 'less' : e.key === '+' || e.key === '=' || e.code === 'Equal' || e.code === 'NumpadAdd' ? 'more' : null) : null;
    if (sizeKey) {
      e.preventDefault(); e.stopImmediatePropagation();
      const cur = (S && S.settings && S.settings.uiScale) || 1;
      const next = sizeKey === 'zero' ? 1 : Math.round(Math.min(1.3, Math.max(0.7, cur + (sizeKey === 'less' ? -0.05 : 0.05))) * 20) / 20;
      ts.settings({ uiScale: next });
      UI.toast(`Interface size ${Math.round(next * 100)}% (Ctrl 0: 100%)`, { ms: 1400 });
      return;
    }
    // (YU9) B blacks out the TV from anywhere a campaign is open: over the settings, a dialog, the Guide, the campaign
    // page (the maps handle their own B when nothing lies over them); not while typing in a field
    if ((e.key === 'b' || e.key === 'B') && !e.ctrlKey && !e.altKey && !e.metaKey && !e.repeat && ts.role === 'gm' && S && S.campaign) {
      const tg = e.target || {};
      const field = tg.isContentEditable || /TEXTAREA|SELECT/.test(tg.tagName || '') || (tg.tagName === 'INPUT' && !/^(checkbox|radio|range|button|submit|color)$/i.test(tg.type || ''));
      const mapsHaveIt = S.screen === 'play' && document.body.dataset.screen === 'play' && !document.querySelector('.modal-back:not(.help)') && !Guide.isOpen();
      if (!field && !mapsHaveIt) {
        e.preventDefault(); e.stopImmediatePropagation();
        if (S.table && S.table.open) ts.cmd(e.shiftKey ? 'sound.quiet' : 'table.blackout'); else UI.toast('The table is closed', { ms: 1600 });
        return;
      }
    }
    const topBack = [...document.querySelectorAll('.modal-back')].pop();
    if (Guide.isOpen() && (e.key === 'Escape' || e.key === '?') && !(setupEl && topBack === setupEl)) { // (YQ11: the settings over the Guide close first)
      // 4.0.1: typing in the Guide (the note of a problem report): "?" is a question mark, Esc only leaves the field
      const field = e.target && e.target.tagName && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
      if (field && e.key === '?') return;
      e.stopImmediatePropagation(); e.preventDefault();
      if (field && String(e.target.value || '').length) { e.target.blur(); return; } // (UI audit VD7: an empty field, as the Help search when the Guide opens, is no reason for a second Esc)
      toggleHelp(false);
      return;
    }
    // 4.3: Ctrl , opens Options (and closes it again)
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === ',' && ts.role !== 'table') {
      e.preventDefault(); e.stopImmediatePropagation();
      if (setupEl && optScope === 'app') closeOptions(); else openOptions(); // (YQ11: in Campaign settings it switches to Tablescape settings)
      return;
    }
    // (YQ11) Left and Right move the choice of a row of choices (Up and Down still go through the sections)
    if (setupEl && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.ctrlKey && !e.altKey && !e.metaKey && e.target && e.target.closest) {
      const grp = e.target.closest('[role="radiogroup"]');
      if (grp && setupEl.contains(grp)) {
        const all = [...grp.querySelectorAll('[role="radio"]')].filter((b) => !b.disabled);
        const i = all.indexOf(e.target.closest('[role="radio"]'));
        const n = all[Math.min(all.length - 1, Math.max(0, i + (e.key === 'ArrowRight' ? 1 : -1)))];
        e.preventDefault(); e.stopImmediatePropagation();
        if (n && i >= 0 && n !== all[i]) { n.click(); n.focus(); }
        return;
      }
    }
    // Beta 3.19: up and down go through the sections (not in a field, a list or a slider, which keep their arrows)
    if (setupEl && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const backs = document.querySelectorAll('.modal-back');
      const tg = e.target;
      const field = tg && (/INPUT|TEXTAREA/.test(tg.tagName || '') || tg.isContentEditable); // (YQ4: a closed list is like a button: Up and Down never step the TV or the speaker on)
      if (backs[backs.length - 1] === setupEl && !field && !UI.menuOpen()) {
        e.preventDefault(); e.stopImmediatePropagation();
        const list = sectionsOf(optScope);
        const i = Math.max(0, list.findIndex((x) => x.id === optIds[optScope]));
        const n = (i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
        if (document.activeElement && setupEl.contains(document.activeElement)) document.activeElement.blur();
        openPanel(optScope, list[n].id);
        return;
      }
    }
    // Esc closes Options wherever the focus is (not while a dialog sits on top of it)
    if (setupEl && e.key === 'Escape') {
      const backs = document.querySelectorAll('.modal-back');
      if (backs[backs.length - 1] !== setupEl) return;
      // (YQ4: an open list takes its own Esc before it reaches here; a closed one no longer keeps the panel open)
      if (UI.menuOpen()) { e.stopImmediatePropagation(); e.preventDefault(); UI.closeMenu(true); return; } // (Prototype 7) so does a menu (YS10: the keyboard back on its pick-one list)
      const coverBack = optBody && optBody.querySelector('.hm-back'); // (YQ25.1: Esc in the cover picker goes back to the campaign rows)
      if (coverBack) { e.stopImmediatePropagation(); e.preventDefault(); coverBack.click(); return; }
      e.stopImmediatePropagation(); e.preventDefault(); closeOptions();
    }
    // Beta 1: ? opens the guide on the start screen and the campaign page too (the map screen handles its own keys)
    const typing = e.target && e.target.tagName && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
    if (e.key === '?' && !typing && S && S.screen !== 'play' && !document.querySelector('.modal-back')) { e.preventDefault(); toggleHelp(true); }
  }, true);

  // (YQ4) after a pick from a list in the settings the focus leaves it: Esc and the arrows act on the panel at once
  document.addEventListener('change', (e) => { const t = e.target; if (setupEl && t && (t.tagName === 'SELECT' || (t.classList && t.classList.contains('pick-btn'))) && setupEl.contains(t)) setTimeout(() => t.blur(), 0); }, true); // (YS10: the app's own list is a button)

  // (Prototype 25) the Options sections' tips for the Guide's Help page
  const helpSections = (scope = 'app') => sectionsOf(scope).filter((x) => x.tips && x.tips.length).map((x) => ({ title: x.title || x.label, tips: x.tips }));
  const settingLines = () => [...APP_SECTIONS.map((s) => ({ s, scope: 'app' })), ...CAMP_SECTIONS.map((s) => ({ s, scope: 'camp' }))]
    .flatMap(({ s, scope }) => (SETTING_LINES[s.id] || []).flatMap((l) => (typeof l === 'function' ? [].concat(l()) : [l])).map((label) => ({ id: s.id, scope, section: s.title || s.label, icon: s.icon, label })));
  return { askPotato, settingLines, optionSections: () => [...APP_SECTIONS.map((s) => ({ ...s, scope: 'app' })), ...CAMP_SECTIONS.map((s) => ({ ...s, scope: 'camp' }))], helpSections, start, tablePanel, picturePanel, soundOutPicker, testSpeaker, openOptions, openCampaignSettings, openMapSettings: () => openPanel(mapScope), closeOptions, optionsOpen: () => !!setupEl, optionsScope: () => (setupEl ? optScope : null), openTableSetup: (sec) => openOptions(sec || 'tv'),
    toggleHelp, helpOpen: () => Guide.isOpen(), get state() { return S; }, updateSlot: () => renderUpdate(), previewUpdate: (u) => renderUpdate(u), previewUpdateDone: () => updateDone() };
})();

App.start();
