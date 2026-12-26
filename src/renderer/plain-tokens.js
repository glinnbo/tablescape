// Plain tokens (25 Dec 2026, Glinn: "Image-free tokens"): a coloured disc with a number, for a creature without a picture.
// Such a token has a picture like any other (so the phones, the turn order, an export and the TV need nothing new), only
// that the app draws it itself: its name says what is on it (Plain tokens/c0392b-3.png), and it is drawn again wherever
// that name turns up and the file is not there (library.js, plainAt).
// Shared by the main process (png) and the windows (svg: the tray, the banner and the ghost under the pointer).
'use strict';

(function (root) {
  const COLORS = [
    { hex: '#c0392b', label: 'Red' }, { hex: '#d9730d', label: 'Orange' }, { hex: '#e0b020', label: 'Yellow' }, { hex: '#2e8b45', label: 'Green' },
    { hex: '#2471b8', label: 'Blue' }, { hex: '#8344ad', label: 'Purple' }, { hex: '#d8d8d4', label: 'White' }, { hex: '#2b2d33', label: 'Black' }];
  const FOLDER = 'Plain tokens';
  const MAX = 999;
  const relOf = (hex, n) => `${FOLDER}/${String(hex).replace('#', '').toLowerCase()}-${n}.png`;
  const parse = (rel) => { const m = /^Plain tokens\/([0-9a-f]{6})-(\d{1,3})\.png$/.exec(String(rel || '').replace(/\\/g, '/')); return m ? { color: `#${m[1]}`, n: Number(m[2]) } : null; };
  const rgb = (hex) => { const v = parseInt(String(hex).slice(1), 16) || 0; return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const light = (hex) => { const [r, g, b] = rgb(hex); return (r * 0.299 + g * 0.587 + b * 0.114) / 255 > 0.6; };
  // the look: the disc, a darker rim, the number light on dark or dark on light
  const looks = (hex) => { const c = rgb(hex); const li = light(hex); return { fill: c, rim: mix(c, li ? [0, 0, 0] : [255, 255, 255], li ? 0.35 : 0.3), edge: [14, 15, 18], ink: li ? [22, 23, 27] : [255, 255, 255] }; };

  // ---------- the figures: strokes in a box 0.6 wide and 1 high ----------
  const arc = (cx, cy, rx, ry, a0, a1) => { const n = Math.max(3, Math.ceil(Math.abs(a1 - a0) / 15)); const o = []; for (let i = 0; i <= n; i++) { const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180; o.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); } return o; };
  const six = [[...arc(0.55, 0.68, 0.55, 0.68, -88, -180)], arc(0.3, 0.69, 0.3, 0.31, 0, 360)];
  const FIG = {
    0: [arc(0.3, 0.5, 0.3, 0.5, 0, 360)],
    1: [[[0.06, 0.22], [0.34, 0], [0.34, 1]]],
    2: [[...arc(0.3, 0.29, 0.29, 0.29, -170, 35), [0, 1], [0.6, 1]]],
    3: [arc(0.28, 0.25, 0.27, 0.25, -155, 90), arc(0.28, 0.75, 0.31, 0.25, -90, 155)],
    4: [[[0.45, 1], [0.45, 0], [0, 0.7], [0.62, 0.7]]],
    5: [[[0.54, 0], [0.1, 0], [0.06, 0.45], ...arc(0.28, 0.68, 0.32, 0.32, -135, 145)]],
    6: six,
    7: [[[0, 0], [0.6, 0], [0.2, 1]]],
    8: [arc(0.3, 0.24, 0.25, 0.24, 0, 360), arc(0.3, 0.74, 0.3, 0.26, 0, 360)],
    9: six.map((l) => l.map(([x, y]) => [0.6 - x, 1 - y])),
  };
  const R = 0.47; const RIM = 0.045; // (of the picture's side)
  // the number's strokes in the picture (0 to 1), and how thick they are
  function strokes(n) {
    const t = String(n); const h = [0.44, 0.44, 0.36, 0.28][t.length] || 0.28; const w = 0.6 * h; const gap = 0.22 * h;
    const x0 = 0.5 - (t.length * w + (t.length - 1) * gap) / 2;
    const out = [];
    [...t].forEach((d, i) => { for (const l of FIG[d]) out.push(l.map(([x, y]) => [x0 + i * (w + gap) + x * h, 0.5 - h / 2 + y * h])); });
    return { lines: out, w: h * 0.17 };
  }
  // the number the next one of a colour gets on a map
  const next = (layers, hex) => { const had = (layers || []).filter((l) => l.plain === hex).map((l) => l.pn || 0); const n = Math.max(0, ...had) + 1; if (n <= MAX) return n; const set = new Set(had); for (let i = 1; i < MAX; i++) if (!set.has(i)) return i; return MAX; };
  const css = (c) => `rgb(${c.join(',')})`;
  // the same picture for the windows; n null: the disc alone
  function svg(hex, n = null) {
    const L = looks(hex); const s = n == null ? null : strokes(n);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1" width="256" height="256"><circle cx=".5" cy=".5" r="${R}" fill="${css(L.edge)}"/><circle cx=".5" cy=".5" r="${R - 0.012}" fill="${css(L.rim)}"/><circle cx=".5" cy=".5" r="${R - 0.012 - RIM}" fill="${css(L.fill)}"/>${s ? `<g fill="none" stroke="${css(L.ink)}" stroke-width="${s.w}" stroke-linecap="round" stroke-linejoin="round">${s.lines.map((l) => `<polyline points="${l.map((p) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`).join(' ')}"/>`).join('')}</g>` : ''}</svg>`;
  }
  const url = (hex, n = null) => `data:image/svg+xml,${encodeURIComponent(svg(hex, n))}`;

  // ---------- the file (main process only) ----------
  function png(hex, n, S = 256) {
    const zlib = require('zlib'); const L = looks(hex); const s = strokes(n); const px = 1 / S;
    const segs = []; for (const l of s.lines) for (let i = 0; i + 1 < l.length; i++) segs.push([l[i][0], l[i][1], l[i + 1][0] - l[i][0], l[i + 1][1] - l[i][1]]);
    const cover = (d) => Math.max(0, Math.min(1, 0.5 - d / px)); // (d: how far outside its edge)
    const raw = Buffer.alloc((S * 4 + 1) * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S; const v = (y + 0.5) / S; const r = Math.hypot(u - 0.5, v - 0.5);
      const a = cover(r - R); if (!a) continue;
      let c = mix(L.edge, L.rim, cover(r - (R - 0.012))); c = mix(c, L.fill, cover(r - (R - 0.012 - RIM)));
      let d = 9; if (Math.abs(v - 0.5) < 0.3) for (const [ax, ay, ex, ey] of segs) { const t = Math.max(0, Math.min(1, ((u - ax) * ex + (v - ay) * ey) / (ex * ex + ey * ey || 1))); d = Math.min(d, Math.hypot(u - ax - ex * t, v - ay - ey * t)); }
      c = mix(c, L.ink, cover(d - s.w / 2));
      const i = y * (S * 4 + 1) + 1 + x * 4; raw[i] = c[0]; raw[i + 1] = c[1]; raw[i + 2] = c[2]; raw[i + 3] = Math.round(a * 255);
    }
    const crc = (b) => { let k = ~0; for (const q of b) { k ^= q; for (let i = 0; i < 8; i++) k = (k >>> 1) ^ (k & 1 ? 0xedb88320 : 0); } return ~k >>> 0; };
    const chunk = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]); const o = Buffer.alloc(b.length + 8); o.writeUInt32BE(data.length, 0); b.copy(o, 4); o.writeUInt32BE(crc(b), b.length + 4); return o; };
    const head = Buffer.alloc(13); head.writeUInt32BE(S, 0); head.writeUInt32BE(S, 4); head[8] = 8; head[9] = 6;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  }

  const labelOf = (hex) => (COLORS.find((c) => c.hex === hex) || { label: 'Token' }).label;
  const api = { COLORS, FOLDER, MAX, relOf, parse, next, labelOf, svg, url, png };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.PlainTokens = api;
})(typeof window === 'object' ? window : globalThis);
