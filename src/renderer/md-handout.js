// A text handout drawn (6 Dec 2026, Glinn: a .md file as a handout). The same on the TV and on the GM's small TV:
// the text is laid out at one fixed size of its own (the design size, in px) and the whole is scaled to where it lies,
// so both screens break it into the same pages. Four looks:
//   holo  a hologram over the table: cyan, glowing, scan lines, monospace, a slight tilt, a light cone below (default)
//   up    Glinn's upright datapad frame, one column, amber headings
//   wide  Glinn's wide datapad frame, two columns, larger type, cyan headings
//   nomad a bulky scavenger's pad with a grip and fans (7 Dec 2026, from Glinn's sketch), one column, a green terminal
// A long text turns pages: its columns run on to the right (CSS columns of a fixed height), one page is one column
// (two on the wide pad), and the page shown is slid into the window. The text comes rendered and made safe by main
// (mdtext.js); the file's name never comes here.
'use strict';

const MdHandout = (() => {
  const el = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
  // the design sizes. up and wide: the frame pictures' own proportions (looks/pad-*.webp, cut 6 Dec 2026); holo: as
  // wide as the mock-up, as high as its text up to a page (maxDoc: the text's height at most)
  const SIZE = { holo: { w: 520, maxDoc: 400 }, up: { w: 884, h: 1000 }, wide: { w: 1100, h: 907 }, nomad: { w: 858, h: 1000 } };
  const FRAME = { up: 'looks/pad-upright.webp', wide: 'looks/pad-wide.webp', nomad: 'looks/pad-nomad.webp' };
  const COLS = { holo: 1, up: 1, wide: 2, nomad: 1 };
  const AUTO = { holo: [0.65, 1], up: [0.7, 1.3], wide: [0.7, 1.3], nomad: [0.7, 1.3] }; // the text's size by itself: least, most (the hologram is as high as its text already)
  const FOOT = 6;
  const LOOKS = ['holo', 'up', 'wide', 'nomad'];
  const lookOf = (v) => (LOOKS.includes(v) ? v : 'holo');

  // → { el, set(d), fit(w, h), info() }. el is sized by fit() (the size it lies at); w0 × h0 is its design size.
  function make(d) {
    const root = el('div', 'mdh');
    const box = el('div', 'mdh-box');
    const frame = el('img', 'mdh-frame'); frame.alt = ''; frame.draggable = false;
    const scr = el('div', 'mdh-scr');
    const bar = el('div', 'mdh-bar'); const barL = el('span'); barL.textContent = 'INCOMING FILE'; const barR = el('span', 'mdh-pg'); bar.append(barL, barR);
    const view = el('div', 'mdh-view');
    const doc = el('div', 'mdh-doc');
    const foot = el('div', 'mdh-foot'); const footL = el('span'); const footR = el('span'); foot.append(footL, footR);
    const glitch = el('i', 'mdh-glitch');
    view.append(doc); scr.append(glitch, bar, view, foot); box.append(frame, scr); root.append(box);
    const me = { el: root, look: null, html: null, page: 0, pages: 1, z: 1, zoom: null, w0: SIZE.holo.w, h0: 300, k: 1 };
    // The size of the text (22 Dec 2026, Glinn: "handouts for CPR sometimes don't fit the datapads. Make sure there's a
    // system to adjust that"): the text is laid out on a page 1 / z as big and drawn z times its size, so everything in it
    // (headings, tables, gaps) keeps its proportions. By itself (d.zoom none): as big as it still fits on one page, between
    // the look's MOST and LEAST (still easy to read across the table); longer than that: near its plain size, on as few
    // pages as it takes. A size set by the GM is taken as it is.
    const gapOf = () => parseFloat(getComputedStyle(doc).columnGap) || 0;
    function put(z) {
      me.z = z;
      doc.style.width = `${view.clientWidth / z}px`;
      const ok = fitWide();
      if (me.look === 'holo') { // as high as the text, up to a page: measured in one long column first
        view.style.height = 'auto'; doc.style.height = ''; doc.classList.add('mdh-flow');
        const nat = doc.scrollHeight * z;
        doc.classList.remove('mdh-flow');
        view.style.height = `${Math.max(40, Math.min(SIZE.holo.maxDoc, Math.ceil(nat) + 2 + FOOT))}px`;
      }
      doc.style.height = `${(view.clientHeight - FOOT) / z}px`; // (a little room below: a last line may stand a few px lower)
      doc.style.transform = `scale(${z})`; // (measured on its first page)
      // a quote or a block longer than a page breaks across pages
      const w = colW(); const most = (view.clientHeight / z) * 0.9;
      for (const q of doc.querySelectorAll('blockquote, pre, table')) {
        const high = alone(q, w, () => { if (q.nodeName === 'TABLE') for (const r of q.rows) r.classList.toggle('mdh-tall', r.offsetHeight > most); return q.offsetHeight; });
        q.classList.toggle('mdh-tall', high > most);
      }
      return ok;
    }
    // how wide one column is, in the text's own px
    const colW = () => (view.clientWidth / me.z - (COLS[me.look] - 1) * gapOf()) / COLS[me.look];
    // the pages: how far the end of the text lies to the right, in steps of one page
    function count() {
      const end = doc.querySelector('.mdh-end');
      const W = view.clientWidth / me.z;
      if (!end || !W) return 1;
      return Math.max(1, Math.floor((end.offsetLeft + 1) / (W + gapOf())) + 1);
    }
    // a part measured by itself, out of the columns, w wide (offset sizes: a sheet lies turned on the table, and what the
    // screen covers of it says nothing)
    function alone(el, w, take) {
      const was = [el.style.position, el.style.width];
      el.style.position = 'absolute'; el.style.width = typeof w === 'number' ? `${w}px` : w;
      const v = take();
      [el.style.position, el.style.width] = was;
      return v;
    }
    // what is wider than its column gets smaller letters: a table (at the last its words break), and a block of fixed
    // lines, which keeps its lines as they were written (a frame of =====, dotted rows)
    function fitWide() {
      let ok = true; const w = colW();
      const wide = (t) => alone(t, w, () => t.offsetWidth);
      for (const t of doc.querySelectorAll('table')) {
        t.style.fontSize = ''; t.classList.remove('mdh-brk');
        const tw = wide(t); if (tw <= w + 1) continue;
        ok = false;
        t.style.fontSize = `${Math.max(0.68, Math.floor((0.92 * w / tw) * 0.97 * 100) / 100)}em`;
        if (wide(t) > w + 1) t.classList.add('mdh-brk');
      }
      for (const p of doc.querySelectorAll('pre')) {
        p.style.fontSize = ''; p.style.whiteSpace = 'pre';
        const need = alone(p, 'max-content', () => p.offsetWidth);
        if (need <= w) continue;
        const f = Math.floor((0.9 * w / need) * 0.98 * 100) / 100;
        if (f >= 0.55) p.style.fontSize = `${f}em`; else p.style.whiteSpace = '';
      }
      return ok;
    }
    const at = (z) => { const ok = put(z); return { z, ok, pages: count() }; };
    function layout() {
      const L = me.look; const S = SIZE[L];
      doc.style.transition = 'none'; // (audit YK15: a page turn slides; a new layout lands at once)
      box.style.width = `${S.w}px`;
      if (L === 'holo') box.style.height = ''; else { box.style.height = `${S.h}px`; view.style.height = ''; }
      let r;
      if (me.zoom) r = at(me.zoom);
      else {
        const [least, most] = AUTO[L];
        // the biggest one that fits (halving the steps of 5 %)
        let lo = 0; let hi = Math.round((most - least) / 0.05); let best = null;
        while (lo <= hi) { const m = (lo + hi) >> 1; const q = at(Math.round((least + m * 0.05) * 100) / 100); if (q.pages === 1 && q.ok) { best = q; lo = m + 1; } else hi = m - 1; }
        if (!best) { const all = [1, 0.95, 0.9, 0.85].map(at); const n = Math.min(...all.map((q) => q.pages)); best = all.find((q) => q.pages === n); }
        r = at(best.z);
      }
      me.w0 = S.w; me.h0 = L === 'holo' ? box.offsetHeight || 300 : S.h;
      me.pages = r.pages;
      turn(me.page);
      void doc.offsetWidth; doc.style.transition = '';
      fit(me.fw, me.fh);
    }
    function turn(n) {
      me.page = Math.max(0, Math.min(me.pages - 1, Math.round(Number(n) || 0)));
      const step = view.clientWidth + gapOf() * me.z;
      doc.style.transform = `translateX(${-me.page * step}px) scale(${me.z})`;
      barR.textContent = `${me.page + 1} / ${me.pages}`;
      footL.textContent = `PAGE ${me.page + 1} OF ${me.pages}`;
      footR.textContent = me.page < me.pages - 1 ? '▸ NEXT' : '';
    }
    // d: { look, page, zoom (none: by itself), text: { html } } (as main sends it)
    function set(dd) {
      const L = lookOf(dd.look);
      const html = (dd.text && dd.text.html) || '';
      let again = false;
      if (L !== me.look) {
        me.look = L; again = true;
        root.className = `mdh mdh-${L}`;
        root.dataset.look = L;
        if (FRAME[L]) { frame.src = FRAME[L]; frame.hidden = false; } else { frame.removeAttribute('src'); frame.hidden = true; }
        doc.style.columnCount = String(COLS[L]);
      }
      if (html !== me.html) {
        me.html = html; again = true;
        // (the text is main's own safe markup: mdtext.js escapes every character of the file)
        doc.innerHTML = `${html}<i class="mdh-end"></i>`;
      }
      const zm = Number(dd.zoom) > 0 ? Number(dd.zoom) : null;
      if (zm !== me.zoom) { me.zoom = zm; again = true; }
      me.page = Number(dd.page) || 0;
      if (again) relayout(); else turn(me.page);
    }
    // laid out where it can be measured: in the page and shown (a layer still hidden waits a frame or a few)
    let waits = 0;
    function relayout() {
      if (!root.isConnected || !root.offsetParent) { if (waits++ < 120) requestAnimationFrame(relayout); return; }
      waits = 0;
      layout();
      if (me.onLayout) me.onLayout();
      if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => { if (root.isConnected) { layout(); if (me.onLayout) me.onLayout(); } });
    }
    // where it lies: w × h px (the design size scaled; the caller keeps its proportions)
    function fit(w, h) {
      if (!Number.isFinite(w) || !w) return;
      me.fw = w; me.fh = h;
      me.k = w / me.w0;
      root.style.width = `${w}px`; root.style.height = `${h || me.h0 * me.k}px`;
      box.style.transform = `scale(${me.k})`;
    }
    me.set = set; me.fit = fit; me.layout = relayout;
    me.info = () => ({ look: me.look, page: me.page, pages: me.pages, z: me.z, zoom: me.zoom, w0: me.w0, h0: Math.round(me.h0), title: (doc.querySelector('h1, h2, h3, h4, h5, h6') || {}).textContent || '' });
    set(d);
    return me;
  }
  return { make, LOOKS, SIZE, FRAME };
})();
