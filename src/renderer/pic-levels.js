// A big map picture on the GM screen in several sizes (22 Dec 2026, Glinn: "it starts when I zoom in and then out again").
// The browser unpacks the whole file again for every size it is drawn at: a map of 5824 × 3264 (a PNG of 35 MB) stopped
// the screen for 0.1 to 0.15 s at every step of a zoom, now and then also while nothing but the pointer moved. So a big
// picture is shown from a smaller copy of about the size it has on the screen (½, ¼, ⅛), and close up the full size lies
// over the half one in tiles, each quick to unpack. A big still asset the same, without tiles. The <img> keeps its own file (what draws from it, and its size, stay
// as they are): only what it shows is another picture (CSS content).
const PicLevels = (() => {
  'use strict';
  const BIG = 5e6; // dots: smaller pictures unpack fast enough
  const TILE = 1024; const KEEP = 4;
  const sets = new Map(); // url → { small: [{ k, url, img }], tiles: [{ x, y, w, h, url }], clear, ready, users }
  let worker = null; let nextId = 1; const jobs = new Map();
  const start = () => {
    if (worker) return worker;
    worker = new Worker('pic-levels-worker.js');
    worker.onmessage = async (e) => {
      const m = e.data; const s = jobs.get(m.id); if (!s) return;
      if (s.gone) { if (m.done || m.error) jobs.delete(m.id); return; } // (audit 25 Dec 2026: let go meanwhile: its sizes and tiles are not kept, nobody would free them)
      const link = (b) => { const u = URL.createObjectURL(b); s.urls.push(u); return u; };
      if (m.small) {
        const got = await Promise.all(m.small.map(async ({ k, blob }) => { const img = new Image(); img.src = link(blob); try { await img.decode(); } catch { return null; } return { k, url: img.src, img }; }));
        if (s.gone || got.includes(null)) return;
        s.small = got; s.clear = m.clear; s.ready = true; s.told();
      }
      if (m.tile) { const { blob, ...t } = m.tile; s.cut.push({ ...t, url: link(blob) }); }
      if (m.done) { s.tiles = s.cut; jobs.delete(m.id); s.told(); }
      if (m.error) { jobs.delete(m.id); s.whole = true; s.told(); } // (close up the picture itself, as before)
    };
    worker.onerror = () => { for (const s of jobs.values()) s.whole = true; jobs.clear(); };
    return worker;
  };
  const drop = (url) => { const s = sets.get(url); if (!s) return; s.gone = true; sets.delete(url); for (const u of s.urls) URL.revokeObjectURL(u); };
  // the sizes of the picture el shows; told() when more of it is there. Null: it is not a big one
  // (whole: close up the picture itself is shown, not tiles)
  function of(el, url, told, whole) {
    if (!el || el.tagName !== 'IMG' || el.naturalWidth * el.naturalHeight < BIG) return null;
    let s = sets.get(url);
    if (s) { sets.delete(url); sets.set(url, s); s.tellers.add(told); return s; }
    s = { small: [], tiles: null, cut: [], urls: [], ready: false, whole: !!whole, clear: false, tellers: new Set([told]), told() { for (const f of this.tellers) f(); } };
    sets.set(url, s);
    if (sets.size > KEEP) for (const k of [...sets.keys()]) { if (sets.size <= KEEP) break; if (k !== url && !document.querySelector(`img[src="${CSS.escape(k)}"]`)) drop(k); }
    // (a moment after the map is there, when the screen has nothing else to do)
    setTimeout(() => (window.requestIdleCallback || setTimeout)(async () => {
      if (s.gone) return; if (!el.isConnected) { drop(url); return; }
      try { const bmp = await createImageBitmap(el); const id = nextId++; jobs.set(id, s); start().postMessage({ id, bmp, tile: whole ? 0 : TILE }, [bmp]); } catch {}
    }, { timeout: 2000 }), 900);
    return s;
  }
  return { of, sets };
})();
if (typeof module === 'object') module.exports = PicLevels;
