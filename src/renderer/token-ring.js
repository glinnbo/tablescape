// (review 14 Dec 2026, point 21) A token's own middle and ring. Glinn makes tokens with parts that stick out of the ring
// (an axe reaching far out of a spiked ring that sits low and right): the ring, not the whole picture, is the token.
// The circle is kept per picture in the Library (library.js setRing: { cx, cy, r }, fractions of the square the picture
// sits in, its longer side, the picture centred in it, as a token shows it), so every copy on every map follows. The
// screens draw the picture so that the circle fills the token's squares (scene-view.js ringMedia).
//   TokenRing.find(img)  the app's guess from the picture itself: the largest disc that fits in its solid part
//   TokenRing.open(it)   the small pop-up: the picture with a dashed ring to drag and size, Find the ring, Whole picture
'use strict';

const TokenRing = (() => {
  // ---------- Find the ring ----------
  // On a small copy (N × N, the picture contained in it as a token shows it) the alpha mask's distance to the nearest
  // see-through pixel (outside the picture counts as see-through): its largest value is the middle and radius of the
  // biggest solid disc. Thin parts (an axe, spikes) hold no big disc, so the token's own disc wins. A picture with no
  // see-through parts: null (the whole picture, as always).
  const N = 160;
  function find(src) {
    const w = src.naturalWidth || src.videoWidth || src.width; const hh = src.naturalHeight || src.videoHeight || src.height;
    if (!w || !hh) return null;
    const c = document.createElement('canvas'); c.width = N; c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true });
    const k = N / Math.max(w, hh); const dw = w * k; const dh = hh * k; const ox = (N - dw) / 2; const oy = (N - dh) / 2;
    g.drawImage(src, ox, oy, dw, dh);
    let d;
    try { d = g.getImageData(0, 0, N, N).data; } catch { return null; }
    const solid = new Uint8Array(N * N); let inPic = 0; let clear = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const a = d[(y * N + x) * 4 + 3]; const i = y * N + x;
      solid[i] = a >= 128 ? 1 : 0;
      if (x >= ox + 1 && x < ox + dw - 1 && y >= oy + 1 && y < oy + dh - 1) { inPic++; if (a < 128) clear++; }
    }
    if (!inPic || clear / inPic < 0.01) return null; // (no see-through parts)
    const D = edt(solid, N);
    let best = 0;
    for (let i = 0; i < D.length; i++) if (D[i] > best) best = D[i];
    if (best < 4) return null;
    // the middle of all the places as good as the best (a disc a little wider than tall has a short ridge of them)
    let sx = 0; let sy = 0; let n = 0; const lim = (Math.sqrt(best) - 0.75) ** 2;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (D[y * N + x] >= lim) { sx += x + 0.5; sy += y + 0.5; n++; }
    const r = Math.sqrt(best) + 0.5; // (to the edge of the last solid pixel)
    return { cx: round4(sx / n / N), cy: round4(sy / n / N), r: round4(r / N) };
  }
  // squared Euclidean distance of each solid pixel to the nearest see-through one (Felzenszwalb and Huttenlocher), with
  // a see-through border round the grid
  function edt(solid, n) {
    const M = n + 2; const INF = 1e12; const f = new Float64Array(M * M);
    for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) f[y * M + x] = x > 0 && y > 0 && x <= n && y <= n && solid[(y - 1) * n + (x - 1)] ? INF : 0;
    const line = new Float64Array(M); const out = new Float64Array(M); const v = new Int32Array(M); const z = new Float64Array(M + 1);
    const pass = (get, set) => {
      for (let q = 0; q < M; q++) line[q] = get(q);
      let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
      for (let q = 1; q < M; q++) {
        let s;
        for (;;) { const p = v[k]; s = ((line[q] + q * q) - (line[p] + p * p)) / (2 * q - 2 * p); if (s <= z[k] && k > 0) k--; else break; }
        if (s <= z[k]) { v[0] = q; z[0] = -Infinity; z[1] = Infinity; k = 0; continue; }
        k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
      }
      k = 0;
      for (let q = 0; q < M; q++) { while (z[k + 1] < q) k++; const p = v[k]; out[q] = (q - p) * (q - p) + line[p]; }
      for (let q = 0; q < M; q++) set(q, out[q]);
    };
    for (let x = 0; x < M; x++) pass((q) => f[q * M + x], (q, val) => { f[q * M + x] = val; });
    for (let y = 0; y < M; y++) pass((q) => f[y * M + q], (q, val) => { f[y * M + q] = val; });
    const D = new Float64Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) D[y * n + x] = f[(y + 1) * M + (x + 1)];
    return D;
  }
  const round4 = (x) => Math.round(x * 10000) / 10000;
  const clampRing = (R) => ({ cx: round4(Math.min(1.2, Math.max(-0.2, R.cx))), cy: round4(Math.min(1.2, Math.max(-0.2, R.cy))), r: round4(Math.min(0.75, Math.max(0.04, R.r))) });

  // how a picture lies in a box of side B with its ring filling it (the same as scene-view.js ringMedia)
  function place(el, R) {
    if (!R) { for (const k of ['position', 'left', 'top', 'width', 'height', 'maxWidth', 'maxHeight']) el.style[k] = ''; return; }
    const S = 100 / (2 * R.r);
    Object.assign(el.style, { position: 'absolute', width: `${S}%`, height: `${S}%`, left: `${50 - R.cx * S}%`, top: `${50 - R.cy * S}%`, maxWidth: 'none', maxHeight: 'none' });
  }

  // ---------- the pop-up ----------
  // it: { path, url, kind, name } of the picture (a Library item or a placed token's picture)
  let openNow = null;
  // (Glinn, 17 Dec 2026: audit TOKEN-11) o.into: built into a card (beside the token sheet) instead of a dialog; no Done
  async function open(it, o = {}) {
    if (!it || !it.path) return;
    if (openNow) openNow.close();
    const { h, iconEl, toast } = UI;
    let ring = null;
    try { ring = await window.ts.library('ringOf', { path: it.path }); } catch { ring = null; }
    const url = it.url || UI.pathToUrl(it.path);
    const vid = it.kind === 'video';
    const mk = () => { const m = h(vid ? 'video' : 'img', { src: url, alt: '', draggable: 'false' }); if (vid) { m.muted = true; m.loop = true; m.autoplay = true; m.playsInline = true; } return m; };
    const pic = mk(); pic.className = 'tring-pic';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'tring-svg'); svg.setAttribute('viewBox', '0 0 100 100');
    svg.innerHTML = '<circle class="tring-shade" cx="50" cy="50" r="50"/><circle class="tring-ring" cx="50" cy="50" r="50"/><circle class="tring-mid" cx="50" cy="50" r="1.2"/><circle class="tring-grip" cx="100" cy="50" r="3.6"/>';
    const [shade, rc, mid, grip] = svg.children;
    const stage = h('div', { class: 'tring-stage', tabindex: '0', 'aria-label': 'The token\'s ring' }, pic, svg);
    const prevPic = mk(); prevPic.className = 'tring-prev-pic';
    const prevTok = h('div', { class: 'tring-prev-tok' }, prevPic);
    const prev = h('div', { class: 'tring-prev' }, prevTok);
    const side = h('div', { class: 'tring-side' }, h('div', { class: 'tring-cap' }, 'On the map'), prev);
    // (Glinn, 14 Dec 2026: "how do I confirm?") a button that says it is settled; Enter does the same
    const doneBtn = h('button', { class: 'btn primary', 'data-key': 'Enter', onclick: () => dlg.close() }, 'Done');
    const findBtn = h('button', { class: 'btn small', onclick: () => guess(true) }, iconEl('focus-centered'), 'Find the ring');
    const wholeBtn = h('button', { class: 'btn small', onclick: () => setRing(null, true) }, iconEl('photo'), 'Whole picture');
    const body = h('div', { class: 'tring-box' }, h('div', { class: 'tring-row' }, stage, side), h('div', { class: 'tring-bar' }, h('div', { class: 'tring-btns' }, findBtn, wholeBtn), o.into ? null : h('div', { class: 'modal-actions tring-foot' }, doneBtn))); // (Glinn: Done in one row with the other two, no line)
    const shut = () => { flush(); window.removeEventListener('pointerup', up); if (openNow === me) openNow = null; };
    const dlg = o.into ? { el: body, close: () => { shut(); body.remove(); } } : UI.dialog('Middle and ring', body, { onClose: shut });
    if (o.into) o.into.replaceChildren(body); else dlg.el.classList.add('tring-dlg');
    const me = { close: () => dlg.close() };
    openNow = me;

    let shown = ring; // what the dashed ring shows (no ring: the guess, or the whole square)
    const past = []; // (Ctrl Z in the pop-up: the rings before, this time it is open)
    let saveT = 0; let unsaved = false;
    const save = () => { unsaved = false; window.ts.library('ring', { path: it.path, ring }).then((ok) => { if (!ok) toast('Only for pictures in your library', { kind: 'error' }); }); };
    const flush = () => { if (unsaved) { clearTimeout(saveT); save(); } };
    function setRing(R, step) {
      if (step) past.push(ring);
      ring = R ? clampRing(R) : null;
      if (ring) shown = ring;
      draw();
      unsaved = true; clearTimeout(saveT); saveT = setTimeout(save, 180); // (saves as you go)
    }
    function draw() {
      const R = shown || { cx: 0.5, cy: 0.5, r: 0.5 };
      const X = R.cx * 100; const Y = R.cy * 100; const r = R.r * 100;
      for (const el of [shade, rc]) { el.setAttribute('cx', X); el.setAttribute('cy', Y); }
      rc.setAttribute('r', r); shade.setAttribute('r', r + 100); // (the shade: a wide stroke from the ring outward)
      mid.setAttribute('cx', X); mid.setAttribute('cy', Y);
      grip.setAttribute('cx', X + r * Math.SQRT1_2); grip.setAttribute('cy', Y + r * Math.SQRT1_2);
      stage.classList.toggle('is-whole', !ring);
      wholeBtn.classList.toggle('on', !ring);
      place(prevPic, ring);
      prevTok.classList.toggle('is-whole', !ring);
    }
    function guess(step) {
      const run = () => { const R = find(pic); if (R) setRing(R, step); else setRing(null, step); };
      if (vid ? pic.readyState >= 2 : pic.complete && pic.naturalWidth) run();
      else pic.addEventListener(vid ? 'loadeddata' : 'load', run, { once: true });
    }
    // no ring yet: the dashed ring shows the guess (nothing is saved until it is moved, sized or picked)
    if (!ring) {
      const pre = () => { shown = find(pic) || null; draw(); };
      if (vid ? pic.readyState >= 2 : pic.complete && pic.naturalWidth) pre(); else pic.addEventListener(vid ? 'loadeddata' : 'load', pre, { once: true });
    }
    draw();

    // drag the ring to move it; its round grip sizes it
    let drag = null;
    const at = (e) => { const b = stage.getBoundingClientRect(); return { x: (e.clientX - b.left) / b.width, y: (e.clientY - b.top) / b.height }; };
    stage.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); stage.focus();
      const p = at(e); const R = shown || { cx: 0.5, cy: 0.5, r: 0.5 };
      drag = { kind: e.target === grip ? 'size' : 'move', from: p, R: { ...R }, was: ring };
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const p = at(e); const R = drag.R;
      if (drag.kind === 'size') { const r = Math.hypot(p.x - R.cx, p.y - R.cy); ring = clampRing({ ...R, r }); } else ring = clampRing({ ...R, cx: R.cx + p.x - drag.from.x, cy: R.cy + p.y - drag.from.y });
      shown = ring; draw();
      unsaved = true; clearTimeout(saveT); saveT = setTimeout(save, 180);
    });
    const up = () => { if (!drag) return; const was = drag.was; drag = null; if (unsaved || ring !== was) past.push(was); };
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
    window.addEventListener('pointerup', up);
    // arrow keys nudge it (Shift: further); + and - size it; Ctrl Z: back a step
    dlg.el.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); if (past.length) { ring = past.pop(); shown = ring || find(pic) || null; draw(); /* (audit TOKEN-15: back to the whole picture: no old ring left drawn) */ unsaved = true; clearTimeout(saveT); saveT = setTimeout(save, 180); } return; }
      // Enter: Done (on a button it presses that button)
      if (e.key === 'Enter' && !e.repeat && !(e.target && e.target.closest && e.target.closest('button'))) { e.preventDefault(); e.stopPropagation(); if (o.into) { if (o.done) o.done(); } else dlg.close(); return; } // (in a card: o.done closes the card)
      if (document.activeElement !== stage) return;
      const s = e.shiftKey ? 0.02 : 0.005; const R = shown || { cx: 0.5, cy: 0.5, r: 0.5 };
      const mv = { ArrowLeft: [-s, 0, 0], ArrowRight: [s, 0, 0], ArrowUp: [0, -s, 0], ArrowDown: [0, s, 0], '+': [0, 0, s], '=': [0, 0, s], '-': [0, 0, -s] }[e.key];
      if (!mv) return;
      e.preventDefault(); e.stopPropagation();
      setRing({ cx: R.cx + mv[0], cy: R.cy + mv[1], r: R.r + mv[2] }, !e.repeat);
    });
    return me;
  }

  return { find, open, place, edt };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = TokenRing;
