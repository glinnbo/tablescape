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
    const me = { el: root, look: null, html: null, page: 0, pages: 1, w0: SIZE.holo.w, h0: 300, k: 1 };
    // the pages: how far the end of the text lies to the right, in steps of one page
    function count() {
      const end = doc.querySelector('.mdh-end');
      const W = view.clientWidth; const G = parseFloat(getComputedStyle(doc).columnGap) || 0;
      if (!end || !W) return 1;
      return Math.max(1, Math.floor((end.offsetLeft + 1) / (W + G)) + 1);
    }
    function layout() {
      const L = me.look; const S = SIZE[L];
      doc.style.transition = 'none'; // (audit YK15: a page turn slides; a new layout lands at once)
      box.style.width = `${S.w}px`;
      if (L === 'holo') {
        // as high as the text, up to a page: measured in one long column first
        view.style.height = 'auto'; doc.classList.add('mdh-flow');
        const nat = doc.scrollHeight;
        doc.classList.remove('mdh-flow');
        view.style.height = `${Math.max(40, Math.min(S.maxDoc, Math.ceil(nat) + 2))}px`;
        box.style.height = '';
        me.h0 = box.offsetHeight || 300;
      } else { box.style.height = `${S.h}px`; view.style.height = ''; me.h0 = S.h; }
      me.w0 = S.w;
      me.pages = count();
      turn(me.page);
      void doc.offsetWidth; doc.style.transition = '';
      fit(me.fw, me.fh);
    }
    function turn(n) {
      me.page = Math.max(0, Math.min(me.pages - 1, Math.round(Number(n) || 0)));
      const W = view.clientWidth; const G = parseFloat(getComputedStyle(doc).columnGap) || 0;
      doc.style.transform = me.page ? `translateX(${-me.page * (W + G)}px)` : '';
      barR.textContent = `${me.page + 1} / ${me.pages}`;
      footL.textContent = `PAGE ${me.page + 1} OF ${me.pages}`;
      footR.textContent = me.page < me.pages - 1 ? '▸ NEXT' : '';
    }
    // d: { look, page, text: { html } } (as main sends it)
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
    me.info = () => ({ look: me.look, page: me.page, pages: me.pages, w0: me.w0, h0: Math.round(me.h0), title: (doc.querySelector('h1, h2, h3, h4, h5, h6') || {}).textContent || '' });
    set(d);
    return me;
  }
  return { make, LOOKS, SIZE, FRAME };
})();
