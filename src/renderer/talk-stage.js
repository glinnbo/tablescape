// Second Builder (second-conversation-stage; drawn instead of photographed in second-conversation-rework): the small TV
// at the top of the Conversation window (toolbox.js builds the window around it). It draws what matters of the TV and
// nothing else: the map on the TV (blurred), the bands in their look and the portraits with their looks (Bloodied,
// Shaded, Hidden), still, without the animations, the weather or the effects. talk-layout.js lays them out exactly as
// the TV does. A frame on each portrait of the near side. (22 Dec 2026, Glinn: "the square makes it kinda hard, I keep
// grabbing multiple ones") the figure itself is what the pointer takes, not its empty square; the picked one first where
// two overlap, else the one in front:
//   click a portrait            it is picked (YK27: one behind no longer speaks; double-click or Speaks in the bar does)
//   drag one                    its own nudge, any way (talk.offset; below its band too); only this one moves
//   Shift + drag one            where they all stand (settings.talk.pos; partly off the TV is fine)
//   pull a top corner           its own size (talk.size, 30 to 500 %; past the top of the TV is fine)
//   ✕ on it, or Delete          it leaves (a click on a portrait never takes anyone out; a party token clicked again does)
// While dragging only this small TV changes, at once; on letting go one change goes to the TV, which glides there.
// The window's own bottom right corner sizes it, wider and taller on their own (review 14 Dec, second walkthrough): the
// small TV keeps the TV's shape, as wide as the window at the most; a lower window makes it smaller (centred), never
// the one row of portraits below (Glinn: "we want one row").
// Beta 3.56 (Glinn): while a conversation runs the small TV has a green frame and End in its corner; the party's
// tokens sit on its bottom edge (toolbox.js); under them the picked portrait: Take out, Mirror, Hidden, and its looks
// as two small upright sliders (Blood in four notches, Shade up to 100 %). Ctrl + wheel on the small TV sizes the
// picked portrait (the TV gets it once the wheel rests).
// Second Builder (second-conversation-sliders, Glinn 21 Nov 2026): the bar's sliders are smooth and upright side by side,
// without words beside them: Height (its nudge, 80 % down to 80 % up; Glinn), Size (30 to 500 %, finer near 100 %), Blood (0 to 100 %,
// the stains come in at their own points) and Shade (0 to 100 %). While one moves only this small TV follows (it draws
// the looks itself, from a smaller copy of the portrait); when let go the TV gets it once.
'use strict';
window.TalkStage = (() => {
  const { h, iconEl, clamp, Thumbs } = UI;
  const KEY_W = 'talkWinW'; const KEY_H = 'talkWinH'; // (the window's width; its height, 0: as it comes)
  let width = 600; let winH = 0;
  const load = () => { try { width = Number(localStorage.getItem(KEY_W)) || 600; winH = Number(localStorage.getItem(KEY_H)) || 0; } catch {} };
  load();
  let picked = null; // the picked portrait's path (else the speaker)
  const stages = new Set(); // { stage, draw } of the open ones
  const aspects = new Map(); // url → width / height (0 while loading)
  let sizeNow = null; // { v, t }: the ⚙ Size slider while it moves (the TV gets it once it rests)

  // YK2: End leaves a toast with Undo: the same portraits, the same order, the same speaker
  function endTalk(cmd) {
    return Promise.resolve(cmd('talk.off')).then((r) => { if (r && r.ok && r.undo) UI.toast(r.label, { undo: () => cmd('talk.restore') }); return r; });
  }

  function aspectOf(url, done) {
    if (aspects.has(url)) return aspects.get(url);
    aspects.set(url, 0);
    const im = new Image();
    im.onload = () => { aspects.set(url, im.naturalWidth / Math.max(1, im.naturalHeight)); done(); };
    im.onerror = () => aspects.set(url, 0.8);
    im.src = url;
    return 0;
  }
  // a portrait at most 420 px high, for the small TV's looks (url → Promise<canvas | null>)
  const smalls = new Map();
  function small(url) {
    if (!smalls.has(url)) {
      smalls.set(url, new Promise((res) => {
        const im = new Image();
        im.onload = () => { const k = Math.min(1, 420 / Math.max(1, im.naturalWidth, im.naturalHeight)); const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k)); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); res(c); };
        im.onerror = () => { smalls.delete(url); res(null); };
        im.src = url;
      }));
      while (smalls.size > 24) smalls.delete(smalls.keys().next().value);
    }
    return smalls.get(url);
  }
  const live = () => { for (const s of [...stages]) if (!s.stage.isConnected) stages.delete(s); return [...stages]; };
  // (second-conversation-rework: the small TV no longer shows the TV's picture, so it asks for none)
  function preview() {}
  function wantWidth() { return 0; }
  // the window: as wide and as high as it was left (review 14 Dec, second walkthrough: the height on its own, no longer
  // tied to the small TV's shape). Never smaller than the bar, a small TV of 240 px and the one row of portraits; never
  // higher than with the small TV as wide as the window, nor than the map area; as it comes: as high as that allows.
  // A screen too low for the least (1280 × 720 with All): a small TV down to 190 px and the empty card under it gives
  // its room, and should it still not fit (someone picked) the window's body scrolls, so all stays reachable (cs-cramped).
  const KEEP = { min: 380 };
  function applySize(fp, o = {}) {
    if (!fp) return;
    fp.style.width = `${Math.round(clamp(width, KEEP.min, Math.max(KEEP.min, window.innerWidth - 120)))}px`;
    const body = fp.querySelector(':scope > .fp-body'); const head = fp.querySelector(':scope > .fp-head');
    if (!body || !head || fp.classList.contains('folded')) return;
    const keep = body.style.maxHeight; body.style.maxHeight = '';
    // (measured: at height 0 everything stands at its least and overflows the body; the panel's max-height is the most)
    const least = () => { fp.style.height = '0px'; return Math.ceil(head.offsetHeight + (fp.offsetHeight - fp.clientHeight) + body.scrollHeight); };
    // the room: down to the map area's bottom, above the hotbar (YI34); from where it stands while the corner is dragged,
    // else from as high as it may go (under the search line, VC1; float-panels.js moves it up there when it must)
    const r = fp.getBoundingClientRect(); const vp = document.getElementById('viewport');
    let bottom = (vp && vp.offsetHeight ? vp.getBoundingClientRect().bottom : window.innerHeight) - 8;
    const hb = document.querySelector('#hotbar:not(.folded):not([hidden]) .hb-bar'); const q = hb && hb.offsetWidth ? hb.getBoundingClientRect() : null;
    if (q && q.top > window.innerHeight / 2 && q.left < r.right && q.right > r.left) bottom = Math.min(bottom, q.top - 8);
    let top = r.top;
    if (!o.below) {
      top = fp.parentNode ? fp.parentNode.getBoundingClientRect().top : 0;
      const sb = document.querySelector('#cmdk .ck-bar'); const b = sb && sb.offsetWidth ? sb.getBoundingClientRect() : null;
      if (b && r.left < b.right && r.right > b.left) top = Math.max(top, b.bottom + 6);
    }
    fp.style.height = '100000px'; let most = Math.min(fp.offsetHeight, Math.max(0, Math.floor(bottom - top)));
    fp.classList.remove('cs-cramped');
    let lo = least();
    if (lo > most) { fp.classList.add('cs-cramped'); lo = least(); }
    fp.style.height = ''; const natural = fp.offsetHeight; // (the small TV as wide as the window: no higher than that)
    most = Math.min(most, natural);
    fp.style.height = `${Math.round(clamp(winH || natural, Math.min(lo, most), most))}px`;
    body.style.maxHeight = keep;
  }
  // its bottom right corner: wider and narrower, taller and shorter
  function corner(fp) {
    if (!fp || fp.querySelector(':scope > .cs-corner')) return;
    const grip = h('span', { class: 'cs-corner', 'data-tip': 'Drag: the window bigger or smaller', 'aria-hidden': 'true' }, iconEl('arrows-diagonal'));
    grip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      const x0 = e.clientX; const y0 = e.clientY; const r0 = fp.getBoundingClientRect(); const w0 = r0.width; const h0 = r0.height;
      grip.setPointerCapture(e.pointerId);
      fp.classList.add('sizing');
      const move = (ev) => {
        width = clamp(w0 + (ev.clientX - x0), KEEP.min, Math.max(KEEP.min, window.innerWidth - 120));
        winH = Math.max(1, h0 + (ev.clientY - y0));
        applySize(fp, { below: true });
      };
      const up = () => {
        grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
        fp.classList.remove('sizing');
        winH = Math.round(fp.getBoundingClientRect().height);
        try { localStorage.setItem(KEY_W, String(Math.round(width))); localStorage.setItem(KEY_H, String(winH)); } catch {}
      };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
    });
    fp.append(grip);
  }

  // the band of each look, as high as on the TV (YK18: the one table in talk-layout.js)
  const BAND_H = TalkLayout.BAND_H;
  const LOOKS = ['ink', 'smoke', 'parchment', 'embers', 'stone', 'meadow', 'city', 'winter', 'sand', 'dungeon', 'necro', 'forest', 'neon', 'glitch', 'data', 'lockdown', 'crime', 'corp'];
  function bandSvg(look, W, hgt, seed) {
    try {
      if (look === 'ink') return TableOverlays.inkBand(W, hgt, seed, { sweep: 0.45, unit: 0.1, every: 95 });
      return (typeof Looks !== 'undefined' && Looks.talkBand(look, W, hgt, seed)) || '';
    } catch { return ''; }
  }

  // o: { S, cmd, toast, bind, bringIn (item), fx: { of (path), send (path, patch) } }
  function build(o) {
    const S = o.S;
    const world = () => (S().view && S().view.world) || { w: 16, h: 9 };
    const bg = h('div', { class: 'cs-bg' });
    // the TV's layers, as on the TV: both bands under all portraits, each side's copy of its band in front of its own
    // portraits' feet, the speaker's name on top; the far side's layers turned round
    const sides = ['near', 'far'].map((s) => {
      const layer = (k) => h('div', { class: `cs-layer cs-${k} ${s}` });
      const base = layer('base'); const cast = layer('cast'); const front = layer('front'); const name = layer('name');
      return { s, base, cast, front, name, plate: h('div', { class: 'cs-speaker' }), nodes: new Map(), bandKey: '' };
    });
    for (const sd of sides) sd.name.append(sd.plate);
    const scene = h('div', { class: 'cs-scene' }, ...sides.map((x) => x.base), ...sides.map((x) => x.cast), ...sides.map((x) => x.front), ...sides.map((x) => x.name));
    const frames = h('div', { class: 'cs-frames' });
    const hint = h('p', { class: 'cs-hint' }, 'Click a portrait below, or drag one here');
    const endBtn = h('button', { class: 'cs-end', 'data-tip': 'End the conversation', onpointerdown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); endTalk(o.cmd); } }, iconEl('player-stop'), 'End');
    const stage = h('div', { class: 'cs-stage', tabindex: '0', 'aria-label': 'The conversation on the TV' }, bg, scene, frames, hint, endBtn);
    const tvBox = h('div', { class: 'cs-tv' }, stage); // (review 14 Dec: the room the small TV gets; it fits in it, centred)
    const me = { stage, draw: () => { redraw(); barSig = ''; drawBar(); } };
    stages.add(me);

    // what is being dragged, and what it shows until the TV has it (sent once, when let go)
    let act = null; let local = null;
    const talk = () => S().talk || null;
    const cast = () => (talk() ? talk().cast : []);
    const prefs = () => (S().settings && S().settings.talk) || { size: 0.34, pos: 1 };
    const seats = () => (S().settings && S().settings.seats === 'one' ? 'one' : 'both');
    const sizeOf = (path) => ((S().settings && S().settings.portraitSize) || {})[path] || 1;
    const offOf = (path) => ((S().settings && S().settings.portraitOffset) || {})[path] || null;
    const lookOf = () => { const l = (talk() && talk().look) || prefs().look; return LOOKS.includes(l) ? l : 'ink'; };

    function geometry() {
      const r = stage.getBoundingClientRect(); const W = r.width || 400; const H = r.height || (W * world().h) / world().w;
      const list = cast();
      const lv = local && (act || Date.now() - local.t < 1500) ? local : null;
      const size = sizeNow && Date.now() - sizeNow.t < 1500 ? sizeNow.v : prefs().size;
      const L = TalkLayout.compute({ W, H, size, pos: lv && lv.pos != null ? lv.pos : prefs().pos, anchor: prefs().anchor,
        items: list.map((c) => ({ aspect: aspectOf(c.url, redraw), scale: lv && lv.scale && lv.scale.path === c.path ? lv.scale.v : sizeOf(c.path), offset: lv && lv.off && lv.off.path === c.path ? lv.off.v : offOf(c.path) })) });
      return { W, H, list, L };
    }
    // the map on the TV, blurred behind everything
    let bgKey = '';
    function drawBg() {
      const id = S().table && S().table.liveMapId;
      let m = null;
      for (const ch of (S().campaign && S().campaign.chapters) || []) { m = (ch.maps || []).find((x) => x.id === id); if (m) break; }
      const key = m && m.bgPath ? `${m.bgPath}|${m.bgKind}` : '';
      if (key === bgKey) return;
      bgKey = key;
      bg.replaceChildren(...(m && m.bgPath ? [Thumbs.img(m.bgPath, m.bgKind || 'image', null, 'cs-bg-img')] : []));
    }
    // a portrait's picture with its looks, composed here once for both sides (portrait-fx.js, as on the TV) from a copy
    // at most 420 px high: quick enough to follow a slider. Second Builder (second-conversation-sliders): a look slider
    // that moves (fxNow) shows here before the TV has it; while a picture is being composed only the newest look waits.
    let fxNow = null; // { path, fx, t, active }
    const fxOf = (c) => (fxNow && fxNow.path === c.path && (fxNow.active || Date.now() - fxNow.t < 2500) ? { ...(c.fx || {}), ...fxNow.fx } : c.fx);
    const pics = new Map(); // path → { key, busy, want, out (a canvas), outKey }
    function picture(c) {
      const fx = fxOf(c); const key = PortraitFx.keyOf(c.url, fx, !c.alpha);
      let p = pics.get(c.path);
      if (!p) { p = { key: null, busy: false, want: null, out: null, outKey: null }; pics.set(c.path, p); }
      if (p.key === key) return p;
      p.key = key;
      if (p.busy) p.want = { c, fx, key }; else compose(p, c, fx, key);
      return p;
    }
    async function compose(p, c, fx, key) {
      p.busy = true;
      let out = null;
      try { const src = await small(c.url); out = src && PortraitFx.active(fx) ? await PortraitFx.compose(src, fx, { opaque: !c.alpha, seed: c.path }) : src; } catch { out = null; }
      p.busy = false;
      if (p.key === key && out) { p.out = out; p.outKey = key; paint(c.path); }
      const w = p.want; p.want = null;
      if (w && w.key === p.key && p.outKey !== p.key) compose(p, w.c, w.fx, w.key);
    }
    function paint(path) {
      const p = pics.get(path); if (!p || !p.out) return;
      for (const sd of sides) {
        const n = sd.nodes.get(path); if (!n || n.k === p.outKey) continue;
        n.k = p.outKey; n.cv.width = p.out.width; n.cv.height = p.out.height;
        const g = n.cv.getContext('2d'); g.clearRect(0, 0, n.cv.width, n.cv.height); g.drawImage(p.out, 0, 0);
        n.cv.classList.remove('blank');
      }
    }
    const nodes = new Map(); // path → frame
    // where a portrait's figure is: its picture's own see-through part, small (a square one, no see-through: all of it)
    const masks = new Map(); // path → { key, w, h, a }
    function maskOf(path) {
      const p = pics.get(path); if (!p || !p.out) return null;
      let m = masks.get(path);
      if (!m || m.key !== p.outKey) {
        const k = Math.min(1, 160 / Math.max(1, p.out.height)); const w = Math.max(1, Math.round(p.out.width * k)); const hh = Math.max(1, Math.round(p.out.height * k));
        const c = document.createElement('canvas'); c.width = w; c.height = hh; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(p.out, 0, 0, w, hh);
        let a = null; try { a = g.getImageData(0, 0, w, hh).data; } catch {}
        m = { key: p.outKey, w, h: hh, a }; masks.set(path, m);
        for (const q of [...masks.keys()]) if (!pics.has(q)) masks.delete(q);
      }
      return m;
    }
    function onFigure(c, f, x, y) {
      const r = f.getBoundingClientRect(); if (x < r.left || x > r.right || y < r.top || y > r.bottom || !r.width || !r.height) return false;
      const m = c.alpha ? maskOf(c.path) : null; if (!m || !m.a) return true;
      const R = 3; // (a little beside a thin arm or a staff still takes it)
      for (const [dx, dy] of [[0, 0], [-R, 0], [R, 0], [0, -R], [0, R]]) {
        let u = (x + dx - r.left) / r.width; const v = (y + dy - r.top) / r.height; if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
        if (c.mirror) u = 1 - u;
        if (m.a[(Math.floor(v * m.h) * m.w + Math.min(m.w - 1, Math.floor(u * m.w))) * 4 + 3] > 40) return true;
      }
      return false;
    }
    // whose figure lies under the pointer
    function figureAt(e) {
      const own = e.target.closest && e.target.closest('.cs-frame'); if (own) return own.dataset.path; // (one of its handles)
      if (e.target.closest && e.target.closest('button')) return null;
      const list = cast(); const cur = picked || (list.length ? list[list.length - 1].path : null);
      const order = [...list].reverse().sort((a, b) => (b.path === cur) - (a.path === cur));
      const c = order.find((x) => nodes.has(x.path) && onFigure(x, nodes.get(x.path), e.clientX, e.clientY));
      return c ? c.path : null;
    }
    let hot = null;
    const setHot = (path) => { if (hot === path) return; hot = path; for (const [p, f] of nodes) f.classList.toggle('hot', p === path); stage.classList.toggle('on-figure', !!path); };
    function redraw() {
      if (!stage.isConnected) return;
      const { W, H, list, L } = geometry();
      const on = list.length > 0;
      hint.hidden = on;
      stage.classList.toggle('empty', !on);
      stage.style.setProperty('--cs-h', `${H}px`);
      if (o.party) { const bx = tvBox.getBoundingClientRect(); const sx = stage.getBoundingClientRect(); o.party.style.marginLeft = `${Math.round(sx.left - bx.left + 10)}px`; } // (the party's tokens on the small TV's edge, also when it is narrower than the window)
      drawBg();
      if (picked && !list.some((c) => c.path === picked)) picked = null;
      const pick = picked || (on ? list[list.length - 1].path : null);
      // the scene: both sides (the far one only with players on both sides)
      const look = lookOf(); const hgt = Math.round(H * (BAND_H[look] || 0.2));
      const t = talk(); const seed = [...String((t && t.id) || 'k')].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
      const both = seats() === 'both';
      const names = t ? !!t.names : !!prefs().names;
      const speaker = on ? list[list.length - 1] : null;
      // (YK1: a speaker brought in Hidden keeps their name to themselves until Hidden is off)
      const nm = speaker && !PortraitFx.norm(fxOf(speaker)).hidden ? String(speaker.name || '').replace(/[_-]+/g, ' ') : '';
      const clip = TalkLayout.clips(L.spans, W);
      for (const sd of sides) {
        const shown = on && (sd.s === 'near' || both);
        for (const x of [sd.base, sd.cast, sd.front, sd.name]) x.hidden = !shown;
        if (!shown) continue;
        // (the looks are sized in vh, the TV's height: drawn as big as a TV as high as this screen, then shrunk to fit)
        const k = H / Math.max(1, window.innerHeight);
        const bandKey = `${look}|${Math.round(W)}x${hgt}|${seed}|${window.innerHeight}`;
        if (sd.bandKey !== bandKey) {
          sd.bandKey = bandKey;
          const bw = Math.round(W / k); const bh = Math.round(hgt / k);
          const svg = bandSvg(look, bw, bh, seed);
          for (const x of [sd.base, sd.front]) {
            x.innerHTML = `<div class="cs-band">${svg}</div>`;
            Object.assign(x.firstChild.style, { width: `${bw}px`, height: `${bh}px`, transform: `scale(${k})` });
            for (const g of x.querySelectorAll('svg')) { try { g.pauseAnimations(); } catch {} } // (still: no animations)
          }
        }
        sd.front.style.clipPath = clip.front;
        sd.base.style.clipPath = clip.base;
        // the portraits
        for (const [p, n] of sd.nodes) if (!list.some((c) => c.path === p)) { n.wrap.remove(); sd.nodes.delete(p); }
        for (const p of [...pics.keys()]) if (!list.some((c) => c.path === p)) pics.delete(p);
        list.forEach((c, i) => {
          let n = sd.nodes.get(c.path);
          if (!n) { n = { wrap: h('div', { class: 'cs-npc' }), cv: h('canvas', { class: 'blank', 'aria-hidden': 'true' }), k: null }; n.wrap.append(n.cv); sd.cast.append(n.wrap); sd.nodes.set(c.path, n); }
          const b = L.items[i];
          Object.assign(n.wrap.style, { left: `${b.left}px`, width: `${b.width}px`, height: `${b.height}px`, bottom: `${H * 0.01}px`, translate: b.dx || b.dy ? `${b.dx}px ${b.dy}px` : '', zIndex: String(10 + i) });
          n.wrap.classList.toggle('back', !b.front);
          n.wrap.classList.toggle('opaque', !c.alpha);
          n.cv.style.transform = c.mirror ? 'scaleX(-1)' : '';
          picture(c);
          if (n.k !== (pics.get(c.path) || {}).outKey) paint(c.path);
        });
        // the speaker's name: on the band (YK17: on the parchment too, in dark ink on the paper)
        const fb = L.items[list.length - 1];
        const show = names && nm;
        sd.plate.hidden = !show;
        sd.plate.classList.toggle('parch', look === 'parchment');
        if (show) { if (sd.plate.textContent !== nm) sd.plate.textContent = nm; sd.plate.style.left = `${fb.left + fb.dx + fb.width / 2}px`; sd.plate.style.bottom = `${hgt * 0.42}px`; sd.plate.style.fontSize = `${H * 0.034}px`; }
      }
      // the frames to grab (the near side)
      for (const [p, f] of nodes) if (!list.some((c) => c.path === p)) { f.remove(); nodes.delete(p); }
      list.forEach((c, i) => {
        let f = nodes.get(c.path);
        if (!f) {
          f = h('div', { class: 'cs-frame', dataset: { path: c.path }, tabindex: '0', role: 'button', 'aria-label': c.name, onkeydown: (e) => frameKey(e, c.path) }, // (audit YK14: Tab picks it, Enter lets it speak, arrows nudge)
            h('span', { class: 'cs-h tl', dataset: { h: 'tl' } }), h('span', { class: 'cs-h tr', dataset: { h: 'tr' } }),
            h('button', { class: 'cs-x', 'aria-label': `Take ${c.name} out`, 'data-tip': 'Take out (Delete)', onpointerdown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); takeOut(c.path); } }, iconEl('x')),
            h('span', { class: 'cs-tag' }), h('span', { class: 'cs-size' }));
          nodes.set(c.path, f); frames.append(f);
        }
        const b = L.items[i];
        Object.assign(f.style, { left: `${b.left + b.dx}px`, bottom: `${H * 0.01 - b.dy}px`, width: `${b.width}px`, height: `${b.height}px`, zIndex: String(10 + i) });
        f.classList.toggle('front', b.front);
        f.classList.toggle('picked', c.path === pick); f.classList.toggle('hot', c.path === hot);
        const tag = f.querySelector('.cs-tag');
        const tt = b.front ? `${c.name} · speaking` : c.name;
        if (tag.textContent !== tt) tag.textContent = tt;
        // while its size is pulled: how big, and where it was
        const sz = f.querySelector('.cs-size');
        const pulling = ((act && act.moved && act.hnd) || Date.now() - wheelAt < 900) && local && local.scale && local.scale.path === c.path;
        sz.hidden = !pulling;
        if (pulling) sz.textContent = `${Math.round(local.scale.v * 100)} %`;
        f.classList.toggle('pulling', !!pulling);
      });
      if (act && act.moved && act.ghost) {
        const g = act.ghost; Object.assign(g.style, { left: `${act.b.left + act.b.dx}px`, bottom: `${H * 0.01 - act.b.dy}px`, width: `${act.b.width}px`, height: `${act.b.height}px` });
        if (!g.isConnected) frames.append(g);
      }
    }
    // (audit YK14) a frame with the keyboard: Enter or Space speaks (and picks it), the arrows nudge it by 5 % (Shift: 20 %), Delete takes it out
    function frameKey(e, path) {
      const list = cast(); const i = list.findIndex((c) => c.path === path); if (i < 0) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault(); e.stopPropagation();
        picked = path;
        if (i < list.length - 1) o.cmd('talk.toggle', { path, in: true }); else me.draw();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); takeOut(path); return; }
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (!d) return;
      e.preventDefault(); e.stopPropagation();
      const k = e.shiftKey ? 0.2 : 0.05; const o0 = offNow(path); // (audit 25 Dec 2026: from where it stands now; quick presses were lost while the last one was on its way)
      const v = { x: Math.round(clamp(o0.x + d[0] * k, -4, 4) * 100) / 100, y: Math.round(clamp(o0.y + d[1] * k, -0.8, 0.8) * 100) / 100 };
      picked = path;
      local = { off: { path, v }, t: Date.now() };
      o.cmd('talk.offset', { path, x: v.x, y: v.y });
      redraw();
    }
    function speak(path) { const list = cast(); const i = list.findIndex((c) => c.path === path); if (i < 0) return; picked = path; if (i < list.length - 1) o.cmd('talk.toggle', { path, in: true }); else me.draw(); } // (YK27) (in: audit 25 Dec 2026, a double click never takes it out)
    function takeOut(path) { if (picked === path) picked = null; const r = o.cmd('talk.toggle', { path, out: true }); if (o.outSaid && r && r.then) r.then(o.outSaid); } // (audit YK14: a toast with Undo)
    // Beta 3.56: Ctrl + wheel sizes the picked portrait (the speaker when none is picked) in steps of 5 %: this small TV
    // at once, the TV once the wheel rests
    let wheelAt = 0; let wheelT = 0;
    stage.addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      const list = cast(); const p = picked && list.some((c) => c.path === picked) ? picked : list.length ? list[list.length - 1].path : null;
      if (!p) return;
      e.preventDefault(); e.stopPropagation();
      const cur = local && local.scale && local.scale.path === p && Date.now() - local.t < 1500 ? local.scale.v : sizeOf(p);
      const v = clamp(Math.round((cur + (e.deltaY < 0 ? 0.05 : -0.05)) * 20) / 20, 0.3, 5);
      local = { scale: { path: p, v }, t: Date.now() };
      wheelAt = Date.now();
      redraw();
      clearTimeout(wheelT);
      wheelT = setTimeout(() => { if (local && local.scale && local.scale.path === p) local.t = Date.now(); o.cmd('talk.size', { path: p, scale: v }); setTimeout(redraw, 950); }, 300);
    }, { passive: false });
    // ---------- the pointer: only this small TV changes while dragging; the TV gets it when let go ----------
    function down(e, path) {
      if (e.button !== 0) return;
      e.preventDefault(); stage.focus({ preventScroll: true });
      const { W, list, L } = geometry();
      const i = list.findIndex((c) => c.path === path); if (i < 0) return;
      const b = L.items[i]; const hnd = e.target.dataset && e.target.dataset.h;
      act = { path, x0: e.clientX, y0: e.clientY, moved: false, hnd, b, fb: L.items[list.length - 1], W, scale0: sizeOf(path), off0: offOf(path) || { x: 0, y: 0 }, ghost: h('div', { class: 'cs-ghost' }) };
      try { stage.setPointerCapture(e.pointerId); } catch {}
      const move = (ev) => {
        const dx = ev.clientX - act.x0; const dy = ev.clientY - act.y0;
        if (!act.moved && Math.hypot(dx, dy) < 5) return;
        act.moved = true;
        if (act.hnd) { // a top corner: its size (pulling up makes it bigger)
          const v = clamp(Math.round(act.scale0 * ((act.b.height - dy) / act.b.height) * 20) / 20, 0.3, 5);
          local = { scale: { path, v }, t: Date.now() };
        } else {
          if (ev.shiftKey) local = { pos: TalkLayout.posFor(act.W, act.fb.left + dx, act.fb.width), t: Date.now() }; // Shift: where they all stand
          else { // its own nudge, any way (up, or down behind its band)
            const v = { x: clamp(act.off0.x + dx / act.b.width, -4, 4), y: clamp(act.off0.y - dy / act.b.height, -0.8, 0.8) };
            v.x = Math.round(v.x * 100) / 100; v.y = Math.round(v.y * 100) / 100;
            local = { off: { path, v }, t: Date.now() };
          }
        }
        redraw();
      };
      const up = () => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        const a = act; act = null;
        if (a && a.ghost) a.ghost.remove();
        if (a && !a.moved) { // a click picks it (YK27: one behind does not speak; a double-click or Speaks in the bar brings it forward)
          picked = path;
          me.draw();
        } else if (local) { // let go: the TV gets it now, once
          local.t = Date.now();
          if (local.scale) o.cmd('talk.size', { path: local.scale.path, scale: local.scale.v });
          else if (local.off) o.cmd('talk.offset', { path: local.off.path, x: local.off.v.x, y: local.off.v.y });
          else if (local.pos != null) ts.settings({ talk: { pos: Math.round(local.pos * 1000) / 1000 } });
        }
        redraw();
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    }
    stage.addEventListener('pointerdown', (e) => { const p = figureAt(e); if (p) down(e, p); });
    stage.addEventListener('dblclick', (e) => { if (e.target.closest('button')) return; const p = figureAt(e); if (p) speak(p); }); // (YK27)
    stage.addEventListener('pointermove', (e) => { if (!act) setHot(figureAt(e)); });
    stage.addEventListener('pointerleave', () => { if (!act) setHot(null); });
    stage.addEventListener('keydown', (e) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      const list = cast(); const p = picked || (list.length ? list[list.length - 1].path : null);
      if (p) { e.preventDefault(); e.stopPropagation(); takeOut(p); }
    });
    // a portrait dragged here from a list comes in
    stage.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('application/x-ts-asset')) { e.preventDefault(); e.stopPropagation(); stage.classList.add('drop-ok'); } });
    stage.addEventListener('dragleave', () => stage.classList.remove('drop-ok'));
    stage.addEventListener('drop', (e) => {
      stage.classList.remove('drop-ok');
      let a = null;
      try { a = JSON.parse(e.dataTransfer.getData('application/x-ts-asset') || 'null'); } catch {}
      if (!a || !a.path || (a.cat && a.cat !== 'portraits' && a.cat !== 'party')) return;
      e.preventDefault(); e.stopPropagation();
      o.bringIn(a);
    });

    // ---------- under the picture: the picked one (Beta 3.56: no count any more; the frame is green while it runs) ----------
    const bar = h('div', { class: 'cs-picked' });
    let barSig = '';
    // Second Builder (second-conversation-sliders): a small upright slider, smooth (0 … 1 in a thousand steps), with its
    // name on top and nothing beside it. live (u): while it moves, only this small TV; done (u): let go, the TV gets it.
    // It is never drawn anew while held; get () → u sets it again whenever nobody holds it.
    // YK21: with fmt (u) → text its value shows under the word only while held; a double-click puts it back to home (u)
    function upright(label, cls, tip, get, live, done, fmt, home) {
      const input = h('input', { type: 'range', min: '0', max: '1000', step: '1', 'aria-label': label });
      const val = h('span', { class: 'cs-vs-v', hidden: true });
      let held = false; let calm = 0; let valT = 0;
      const say = (on) => { clearTimeout(valT); if (!fmt) return; if (on) val.textContent = fmt(Number(input.value) / 1000); val.hidden = !on; };
      const set = () => { if (!held && Date.now() > calm) { const v = String(Math.round(clamp(get(), 0, 1) * 1000)); if (input.value !== v) input.value = v; } };
      input.addEventListener('pointerdown', () => { held = true; say(true); });
      input.addEventListener('input', () => { held = true; say(true); live(Number(input.value) / 1000); });
      input.addEventListener('change', () => { held = false; calm = Date.now() + 1600; done(Number(input.value) / 1000); }); // (let go; with the keys, each step)
      input.addEventListener('pointerup', () => { say(false); if (held) setTimeout(() => { held = false; }, 0); });
      input.addEventListener('lostpointercapture', () => say(false));
      if (home != null) input.addEventListener('dblclick', () => { held = false; say(false); input.value = String(Math.round(home * 1000)); calm = Date.now() + 1600; done(home); });
      input.addEventListener('keydown', (e) => { // (audit YK14: 5 % a key, 20 % with Page Up and Down; was a thousandth)
        const st = { ArrowUp: 50, ArrowRight: 50, ArrowDown: -50, ArrowLeft: -50, PageUp: 200, PageDown: -200 }[e.key];
        if (!st) return;
        e.preventDefault(); e.stopPropagation();
        const u = clamp(Number(input.value) + st, 0, 1000); input.value = String(u);
        held = false; calm = Date.now() + 1600; done(u / 1000);
        say(true); valT = setTimeout(() => say(false), 900);
      });
      set();
      const el = h('div', { class: `cs-vs ${cls}`, 'data-tip': tip }, h('span', { class: 'cs-vs-l' }, label), val, input);
      el.sync = set;
      return el;
    }
    // size: 30 to 500 %, finer near 100 % (the slider's middle part); height: its nudge, -80 % to 80 % (the middle: none)
    const SZ = { lo: 0.3, hi: 5 };
    const sizeToU = (v) => Math.log(clamp(v, SZ.lo, SZ.hi) / SZ.lo) / Math.log(SZ.hi / SZ.lo);
    const uToSize = (u) => Math.round(SZ.lo * Math.pow(SZ.hi / SZ.lo, clamp(u, 0, 1)) * 100) / 100;
    const r2 = (v) => Math.round(v * 100) / 100;
    const lvNow = () => (local && (act || Date.now() - local.t < 1500) ? local : null);
    const scaleNow = (path) => { const lv = lvNow(); return lv && lv.scale && lv.scale.path === path ? lv.scale.v : sizeOf(path); };
    const offNow = (path) => { const lv = lvNow(); return (lv && lv.off && lv.off.path === path ? lv.off.v : offOf(path)) || { x: 0, y: 0 }; };
    const pickedC = () => { const list = cast(); const p = picked && list.some((x) => x.path === picked) ? picked : list.length ? list[list.length - 1].path : null; return p ? list.find((x) => x.path === p) : null; };
    let sliders = [];
    const syncSliders = () => { for (const x of sliders) x.sync(); };
    function drawBar() {
      const list = cast();
      stage.classList.toggle('live', !!talk());
      endBtn.hidden = !talk();
      const c = pickedC();
      const raw = c ? (o.fx.of(c.path) || {}) : {};
      const mirror = c && !!((S().settings && S().settings.portraitMirror) || {})[c.path];
      const moved = c && (Math.abs(sizeOf(c.path) - 1) > 0.001 || !!offOf(c.path));
      const nfx = PortraitFx.norm(raw); const looked = !!(nfx.blood || nfx.shade || nfx.hidden); // (YK4)
      // (the bar is built anew only when what it shows changes, not for the sliders' values: they keep moving in your hand)
      const sig = JSON.stringify([c && c.path, c && c.name, c && list[list.length - 1].path === c.path, !!raw.hidden, mirror, moved, looked]);
      if (sig === barSig) { syncSliders(); return; }
      barSig = sig;
      // YK28: the bar keeps its room while nobody is on the small TV (calm, greyed), so the shelf below never jumps
      bar.classList.toggle('empty', !c);
      if (!c) {
        sliders = [];
        const still = (label) => { const el = upright(label, '', '', () => 0, () => {}, () => {}); el.querySelector('input').disabled = true; el.removeAttribute('data-tip'); return el; };
        bar.replaceChildren(
          h('div', { class: 'cs-bar-l' }, h('b', { class: 'ellipsis' }, '\u00a0'),
            h('div', { class: 'cs-row' }, h('button', { class: 'btn small', disabled: true }, iconEl('x'), 'Take out'), h('button', { class: 'btn small', disabled: true }, iconEl('flip-horizontal'), 'Mirror')),
            h('div', { class: 'cs-row' }, h('button', { class: 'cs-look', disabled: true }, iconEl('eye-off'), 'Hidden'))),
          h('div', { class: 'cs-bar-r' }, ...['Height', 'Size', 'Blood', 'Shade'].map(still)));
        return;
      }
      const path = c.path;
      const front = list[list.length - 1].path === path;
      const fxPatch = (patch, active) => { fxNow = { path, fx: { ...(fxNow && fxNow.path === path ? fxNow.fx : {}), ...patch }, t: Date.now(), active }; redraw(); };
      const cur = () => cast().find((x) => x.path === path) || c;
      // (Glinn: down too) the middle of the slider is where it stands by itself; up raises it, down sinks it behind its band
      const height = upright('Height', 'cs-height', 'Height: raise it or sink it (the middle is where it stands)', () => (offNow(path).y + 0.8) / 1.6,
        (u) => { local = { off: { path, v: { x: offNow(path).x, y: r2(u * 1.6 - 0.8) } }, t: Date.now() }; redraw(); },
        (u) => { const v = { x: offNow(path).x, y: r2(u * 1.6 - 0.8) }; local = { off: { path, v }, t: Date.now() }; o.cmd('talk.offset', { path, x: v.x, y: v.y }); redraw(); },
        (u) => { const v = Math.round((u * 1.6 - 0.8) * 100); return `${v > 0 ? '+' : ''}${v} %`; }, 0.5);
      const size = upright('Size', 'cs-size-s', 'Size: 30 to 500 % (Ctrl + wheel on the small TV too)', () => sizeToU(scaleNow(path)),
        (u) => { local = { scale: { path, v: uToSize(u) }, t: Date.now() }; wheelAt = Date.now(); redraw(); },
        (u) => { const v = uToSize(u); local = { scale: { path, v }, t: Date.now() }; wheelAt = Date.now(); o.cmd('talk.size', { path, scale: v }); redraw(); });
      const blood = upright('Blood', 'cs-blood', 'Blood: from a few drops to soaked', () => PortraitFx.norm(fxOf(cur())).blood,
        (u) => fxPatch({ blood: r2(u), bloodOn: u > 0.005 }, true),
        (u) => { fxPatch({ blood: r2(u), bloodOn: u > 0.005 }, false); o.fx.send(path, { blood: r2(u), bloodOn: u > 0.005 }); },
        (u) => `${Math.round(u * 100)} %`, 0);
      const shade = upright('Shade', 'cs-shade', 'Shade: from the top down; at the top the head is black', () => PortraitFx.norm(fxOf(cur())).shade,
        (u) => fxPatch({ shade: r2(u), shadeOn: u > 0.005 }, true),
        (u) => { fxPatch({ shade: r2(u), shadeOn: u > 0.005 }, false); o.fx.send(path, { shade: r2(u), shadeOn: u > 0.005 }); },
        (u) => `${Math.round(u * 100)} %`, 0);
      sliders = [height, size, blood, shade];
      const fk = bar.contains(document.activeElement) && document.activeElement.dataset ? document.activeElement.dataset.k : null; // (audit YK14: the keyboard stays on the button it was on)
      bar.replaceChildren(
        h('div', { class: 'cs-bar-l' },
          h('b', { class: 'ellipsis' }, c.name, front ? h('small', {}, ' speaking') : null),
          h('div', { class: 'cs-row' },
            front ? null : h('button', { class: 'btn small', dataset: { k: 'speak' }, 'data-tip': 'Speaks: step to the front (or double-click it)', onclick: () => speak(path) }, iconEl('message'), 'Speaks'), // (YK27)
            h('button', { class: 'btn small', dataset: { k: 'out' }, onclick: () => takeOut(path) }, iconEl('x'), 'Take out'), // (audit YK14: a plain button, not red like danger)
            h('button', { class: `btn small ${mirror ? 'on' : ''}`, dataset: { k: 'mirror' }, 'data-tip': 'Mirror (face the other way)', onclick: () => o.cmd('talk.mirror', { path }) }, iconEl('flip-horizontal'), 'Mirror'),
            // YK4: As it came: size, place and looks (blood, shade, hidden) back as the picture came
            moved || looked ? h('button', { class: 'icon-btn', 'aria-label': 'As it came', 'data-tip': 'As it came: 100 %, in its place, no blood, shade or Hidden', onclick: () => {
              if (moved) { local = null; o.cmd('talk.size', { path, scale: 1 }); o.cmd('talk.offset', { path, x: 0, y: 0 }); } // (audit 25 Dec 2026: local: just dragged, the small TV went on showing the old size and place)
              if (looked) { fxNow = null; o.fx.send(path, { reset: true }); }
            } }, iconEl('arrow-back-up')) : null),
          h('div', { class: 'cs-row' },
            h('button', { class: `cs-look ${raw.hidden ? 'on' : ''}`, dataset: { k: 'hidden' }, 'aria-pressed': String(!!raw.hidden), 'data-tip': 'Hidden: a black figure; off, it fades in', onclick: () => o.fx.send(path, { hidden: !raw.hidden }) }, iconEl('eye-off'), 'Hidden'))),
        h('div', { class: 'cs-bar-r' }, ...sliders));
      if (fk) { const n = bar.querySelector(`[data-k="${fk}"]`); if (n) n.focus({ preventScroll: true }); }
    }
    o.bind(() => { redraw(); drawBar(); });
    stage.addEventListener('pointerup', () => setTimeout(syncSliders, 0)); // (Second Builder (second-conversation-sliders): after a drag on the small TV)
    let rT = 0;
    if (window.ResizeObserver) { const ro = new ResizeObserver(() => { if (!rT) rT = requestAnimationFrame(() => { rT = 0; const fp = stage.closest('.fp'); if (fp && !fp.style.height && !fp.classList.contains('folded')) applySize(fp); redraw(); }); }); ro.observe(stage); ro.observe(tvBox); } // (the box too: a wider window moves a height-bound small TV to the middle; opened folded, then unfolded: the window gets its size)
    requestAnimationFrame(() => { const fp = stage.closest('.fp'); applySize(fp); corner(fp); redraw(); });
    return h('div', { class: 'cs stack' }, tvBox, o.party || null, bar); // (Beta 3.56: the party's tokens on the small TV's edge)
  }
  const pick = (path) => { picked = path || null; };
  // draw the open ones again (a portrait picked from the list below)
  const refresh = () => { for (const s of live()) s.draw(); };
  // the ⚙ Size slider: this small TV follows at once, the TV once the slider rests (toolbox.js sends it)
  const size = (v) => { sizeNow = { v, t: Date.now() }; for (const s of live()) s.draw(); };
  const shownSize = () => (sizeNow && Date.now() - sizeNow.t < 1500 ? sizeNow.v : null);
  // the app's window changed size, or the stored size was changed (the self-test): the open window fits again
  const fit = () => { load(); for (const s of live()) applySize(s.stage.closest('.fp')); };
  window.addEventListener('resize', () => { for (const s of live()) applySize(s.stage.closest('.fp')); });
  return { build, preview, wantWidth, pick, refresh, size, shownSize, picked: () => picked, endTalk, fit, KEY_W, KEY_H };
})();
