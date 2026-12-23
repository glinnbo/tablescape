// The worker of pic-levels.js: a map picture (an ImageBitmap) in smaller sizes, and cut into tiles at its full size.
'use strict';
const webp = async (bmp, x, y, w, h, W, H, q) => {
  const c = new OffscreenCanvas(W, H); const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high'; g.drawImage(bmp, x, y, w, h, 0, 0, W, H);
  return { c, g, blob: await c.convertToBlob({ type: 'image/webp', quality: q }) };
};
self.onmessage = async (e) => {
  const { id, bmp, tile } = e.data; // (tile 0: only the smaller sizes)
  try {
    const nw = bmp.width; const nh = bmp.height; const small = []; let from = bmp; let last = null;
    for (const k of [2, 4, 8]) { // (each from the one before: smooth, and quick)
      const W = Math.max(1, Math.round(nw / k)); const H = Math.max(1, Math.round(nh / k));
      last = await webp(from, 0, 0, from.width, from.height, W, H, 0.92); from = last.c;
      small.push({ k, blob: last.blob });
    }
    // a picture one can see through gets no tiles: they lie over the half size, and would be seen twice
    let clear = false; const d = last.g.getImageData(0, 0, last.c.width, last.c.height).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { clear = true; break; }
    self.postMessage({ id, small, clear });
    if (!clear && tile) for (let y = 0; y < nh; y += tile) for (let x = 0; x < nw; x += tile) {
      const w = Math.min(tile, nw - x); const h = Math.min(tile, nh - y);
      self.postMessage({ id, tile: { x, y, w, h, blob: (await webp(bmp, x, y, w, h, w, h, 0.95)).blob } });
    }
    self.postMessage({ id, done: true });
  } catch (err) { self.postMessage({ id, error: String(err && err.message) }); }
  bmp.close();
};
