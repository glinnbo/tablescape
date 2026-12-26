// The picture in the clipboard, for Ctrl V on the GM screen (25 Dec 2026): a file copied in the Explorer, or a picture
// copied in a browser or taken as a screenshot. Read here and not in the page: a page only hears of a paste while one of
// its fields has the keyboard.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { fileURLToPath, pathToFileURL } = require('url');
const { kindOf, vttImagePath } = require('./library');
const { isVtt } = require('./walls-import');

let held = null; // what the question on the screen is about: { path } or { png }

// (26 Dec 2026: Electron 44's clipboard only has read(), a list of entries as in the page's own navigator.clipboard;
// readImage and readBuffer are gone, and Ctrl V did nothing) the first entry of a kind, as bytes, or null
async function bytesOf(items, type) {
  for (const it of items) if (it.types.includes(type)) return Buffer.from(await (await it.getType(type)).arrayBuffer());
  return null;
}
// a file copied in the Explorer: its place (a list of file:// addresses, one a line; the first counts)
async function fileOf(items) {
  try {
    const list = await bytesOf(items, 'text/uri-list'); if (!list) return null;
    const p = fileURLToPath(list.toString('utf8').replace(/\0/g, '').split(/\r?\n/).find((x) => /^file:/i.test(x)));
    return path.isAbsolute(p) && fs.statSync(p).isFile() ? p : null;
  } catch { return null; }
}
// what is there: { ok, name, url } (url: a small picture for the question), or { ok: false }
async function look(clipboard, nativeImage) {
  held = null;
  const items = await clipboard.read();
  const file = await fileOf(items);
  if (file) {
    if (kindOf(file) !== 'image') return { ok: false };
    const pic = isVtt(file) ? vttImagePath(file) : file; if (!pic) return { ok: false }; // (audit 25 Dec 2026: a map file with its walls, .dd2vtt: the picture inside it; the question showed a broken one)
    held = { path: file };
    return { ok: true, name: path.parse(file).name, url: pathToFileURL(pic).href };
  }
  const png = await bytesOf(items, 'image/png'); const img = png && nativeImage.createFromBuffer(png);
  if (!img || img.isEmpty()) return { ok: false };
  held = { png };
  const s = img.getSize(); const k = Math.min(1, 480 / s.width, 320 / s.height);
  return { ok: true, name: null, url: (k < 1 ? img.resize({ width: Math.max(1, Math.round(s.width * k)), quality: 'good' }) : img).toDataURL() };
}
// the held picture as a file (made: one of our own, to be deleted again), or null
function take(at = new Date()) {
  const c = held; held = null;
  if (!c) return null;
  if (c.path) return { file: c.path, made: false };
  const two = (v) => String(v).padStart(2, '0');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tablescape-paste-'));
  const file = path.join(dir, `Pasted ${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}.${two(at.getMinutes())}.png`);
  fs.writeFileSync(file, c.png);
  return { file, made: true };
}
function drop(t) { if (t && t.made) { try { fs.unlinkSync(t.file); fs.rmdirSync(path.dirname(t.file)); } catch { /* (Windows clears its temporary folder) */ } } }

module.exports = { look, take, drop };
