// Clearing out (Glinn, 25 Dec 2026): files the app made itself and nothing uses any more go for good, some minutes after a
// campaign has opened, in small pieces. Only these, and only when they are older than 30 days and have been unused for 30:
//   drawn/   the pictures of drawn maps (the picture, its living picture, its sharp tiles) whose map is in no chapter,
//            named by no map, snapshot or undo step, and in no backup
//   snaps/   the pictures of snapshots no snapshot names, in no backup either
//   .cache/anim   baked animations whose file is gone or changed (anim-cache.js: sweep)
// When anything is in doubt (a file that cannot be read or lies only in the cloud, a missing map, a name that is not one of
// the app's own) nothing of that campaign goes. When a file was first seen unused is kept in .cache/unused/<campaign>.json:
// with that list gone, the 30 days begin anew.
'use strict';
const fs = require('fs');
const path = require('path');
const fsp = fs.promises;

const DAY = 864e5; const AGE = 30 * DAY; const AGAIN = DAY; // (a campaign is looked through once a day at most)
const DRAWN = /^(m[a-z0-9]+)-(?:s[a-z0-9]{1,20}\.(?:webp|jpg)|[a-z0-9]{1,16}\.webp|[a-z0-9]{1,16}-live\.png)$/;
const SNAP = /^q[a-z0-9]+(?:-[a-z0-9]+)?\.jpg$/;
class Doubt extends Error {}
class Stop extends Error {}
const rest = (ms) => new Promise((r) => setTimeout(r, ms));
const low = (p) => String(p).split(/[\\/]/).pop().toLowerCase();

// a campaign file: { text, data }. One that cannot be read, is damaged or lies only in the cloud (it takes no room on the
// disk; reading it would fetch it) is a doubt
async function readFile(file) {
  let st; let text; let data;
  try { st = await fsp.stat(file); } catch { throw new Doubt('a campaign file could not be read'); }
  if (!st.isFile()) throw new Doubt('something that is no file lies among the campaign\'s files');
  if (st.size > 4096 && st.blocks === 0) throw new Doubt('a campaign file is only in the cloud');
  try { text = await fsp.readFile(file, 'utf8'); } catch { throw new Doubt('a campaign file could not be read'); }
  try { data = JSON.parse(text); } catch { throw new Doubt('a campaign file is damaged'); }
  if (!data || typeof data !== 'object') throw new Doubt('a campaign file is damaged');
  await rest(5);
  return { text, data, sig: `${st.size}|${st.mtimeMs}` };
}
// a folder's entries; not there: none
async function entries(dir) {
  try { return await fsp.readdir(dir, { withFileTypes: true }); } catch (err) { if (err.code === 'ENOENT') return []; throw new Doubt('a folder of the campaign could not be read'); }
}
// every picture a campaign file names, wherever in it
function namesIn({ text, data }, into) {
  for (const m of text.matchAll(/["\\/]([^"\\/]{1,120}\.(?:webp|png|jpg))/gi)) into.add(m[1].toLowerCase());
  for (const s of Array.isArray(data.snaps) ? data.snaps : []) if (s && s.id) into.add(`${s.id}.jpg`.toLowerCase()); // (pictures of the old naming)
}
function idsIn(meta, into) {
  for (const c of Array.isArray(meta.chapters) ? meta.chapters : []) for (const id of (c && c.maps) || []) into.add(String(id));
  for (const x of (meta.atlas && Array.isArray(meta.atlas.maps) && meta.atlas.maps) || []) if (x && x.id) into.add(String(x.id));
}
// what this session holds: its maps, those deleted in it too, their snapshots and undo steps
function held(c, also) {
  const names = new Set(); const ids = new Set(c.maps.keys());
  idsIn(c.meta, ids);
  const pic = (bg) => {
    if (!bg) return;
    for (const r of [bg, bg.live, ...((bg.sharp && Array.isArray(bg.sharp.tiles) && bg.sharp.tiles) || [])]) for (const p of r ? [r.path, r.rel, typeof r === 'string' ? r : null] : []) if (p) names.add(low(p));
  };
  for (const m of c.maps.values()) { pic(m.bg); for (const s of m.snaps || []) { if (s.thumb) names.add(low(s.thumb)); names.add(`${s.id}.jpg`.toLowerCase()); pic(s.data && s.data.bg); } }
  for (const h of c.history.values()) for (const s of [...h.undo, ...h.redo, ...((h.held && h.held.redo) || [])]) pic(s && s.bg);
  for (const d of also ? also() : []) pic(d && d.bg);
  return { names, ids };
}
const wantedBy = (f, { names, ids }) => names.has(f.low) || (f.map && (ids.has(f.map) || (f.low.endsWith('-live.png') && names.has(f.low.replace(/-live\.png$/, '.webp')))));

// ---------- when a file was first seen unused ----------
const listFile = (root, id) => path.join(root, '.cache', 'unused', `${String(id).replace(/[^\w-]/g, '_')}.json`);
async function readList(root, id) {
  try { const l = JSON.parse(await fsp.readFile(listFile(root, id), 'utf8')); return { at: Number(l.at) || 0, seen: new Map(Object.entries(l.seen || {}).filter(([, t]) => Number.isFinite(t))) }; } catch { return { at: 0, seen: new Map() }; }
}
async function writeList(root, id, { at, seen }) {
  const file = listFile(root, id);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(`${file}.tmp`, JSON.stringify({ at, seen: Object.fromEntries(seen) }));
  await fsp.rename(`${file}.tmp`, file);
}
// (a backup brought back: its pictures are wanted again, the 30 days begin anew)
function forget(root, id) { try { fs.rmSync(listFile(root, id), { force: true }); } catch { /* */ } }

// the backups: what they name. First by the maps they hold (their files' names), then by what is in them, each version of a
// file read once; only asked when something would go
async function inBackups(dir, left, now, ageMs, ok) {
  const at = path.join(dir, '.backups'); const names = new Set(); const ids = new Set(); const read = [];
  for (const e of await entries(at)) {
    if (!e.isDirectory()) continue;
    const b = path.join(at, e.name);
    const files = (await entries(b)).map((x) => x.name); const maps = (await entries(path.join(b, 'maps'))).map((x) => x.name).filter((n) => n.endsWith('.json'));
    for (const n of maps) ids.add(n.slice(0, -5));
    if (!files.includes('campaign.json')) { if (files.length || maps.length) throw new Doubt('a backup is not whole'); continue; }
    const meta = await readFile(path.join(b, 'campaign.json')); await ok();
    const of = new Set(); idsIn(meta.data, of); for (const id of of) ids.add(id);
    namesIn(meta, names);
    let whole = true; for (const id of of) if (!maps.includes(`${id}.json`)) whole = false;
    // (a copy that failed half-way long ago, without its backup.json, stays like that for good: what it has counts)
    if (!whole && (files.includes('backup.json') || now - (await fsp.stat(b)).mtimeMs < ageMs)) throw new Doubt('a backup is not whole');
    for (const n of maps) read.push([n, path.join(b, 'maps', n)]);
  }
  left = left.filter((f) => !wantedBy(f, { names, ids }));
  const had = new Set();
  for (const [n, file] of left.length ? read : []) {
    let st; try { st = await fsp.stat(file); } catch { throw new Doubt('a backup could not be read'); }
    const key = `${n}|${st.size}|${st.mtimeMs}`; if (had.has(key)) continue; had.add(key);
    namesIn(await readFile(file), names); await ok();
  }
  return left.filter((f) => !wantedBy(f, { names, ids }));
}

// one look through the open campaign. busy(): something waits to be saved or the library is being moved: it waits.
// → { drawn, snaps: how many went, unused, why: in doubt, or stopped }
async function campaign(store, { root, busy = () => false, also = null, now = Date.now(), ageMs = AGE, againMs = AGAIN, waitMs = 500 } = {}) {
  const c = store.cur; const out = { drawn: 0, snaps: 0, unused: 0, why: null };
  if (!c) return out;
  const { dir } = c; const { id } = c.meta;
  const ok = async () => { // (still this campaign, and nothing being saved)
    for (let i = 0; ; i++) {
      if (store.cur !== c || c.dir !== dir) throw new Stop('closed');
      if (!c.dirty.size && !c.metaDirty && !store.lastError && !busy()) return;
      if (i > 1200) throw new Stop('busy');
      await rest(waitMs);
    }
  };
  try {
    await ok();
    const list = await readList(root, id);
    if (now - list.at < againMs && now >= list.at) return out;
    for (const m of c.maps.values()) if (m.broken || m.absent) throw new Doubt('a map is damaged or missing');
    const files = [];
    for (const [sub, re] of [['drawn', DRAWN], ['snaps', SNAP]]) for (const e of await entries(path.join(dir, sub))) {
      const m = e.isFile() && re.exec(e.name);
      if (!m) throw new Doubt(`${sub} holds something that is not the app's`);
      files.push({ sub, name: e.name, low: e.name.toLowerCase(), map: sub === 'drawn' ? m[1] : null, key: `${sub}/${e.name}` });
    }
    let left = [];
    if (files.length) {
      const names = new Set(); const ids = new Set();
      const top = (await entries(dir)).filter((e) => /\.json$/i.test(e.name));
      if (top.length !== 1 || top[0].name !== 'campaign.json') throw new Doubt('the campaign file is there more than once, or not at all'); // (a sync tool's second copy)
      const meta = await readFile(path.join(dir, 'campaign.json'));
      if (meta.data.id !== id) throw new Doubt('the folder is another campaign\'s');
      if (!Array.isArray(meta.data.chapters) || meta.data.chapters.some((x) => !x || !Array.isArray(x.maps))) throw new Doubt('the campaign file is damaged');
      idsIn(meta.data, ids); namesIn(meta, names);
      const maps = (await entries(path.join(dir, 'maps'))).map((e) => e.name).filter((n) => n.endsWith('.json'));
      for (const x of ids) if (!maps.includes(`${x}.json`)) throw new Doubt('a map file is not there');
      for (const n of maps) { ids.add(n.slice(0, -5)); namesIn(await readFile(path.join(dir, 'maps', n)), names); await ok(); }
      const mine = held(c, also);
      left = files.filter((f) => !wantedBy(f, { names, ids }) && !wantedBy(f, mine));
    }
    out.unused = left.length;
    const seen = new Map(left.map((f) => [f.key, Math.min(now, list.seen.has(f.key) ? list.seen.get(f.key) : now)]));
    await writeList(root, id, { at: now, seen });
    const old = [];
    for (const f of left) {
      if (now - seen.get(f.key) < ageMs) continue;
      try { if (now - (await fsp.stat(path.join(dir, f.sub, f.name))).mtimeMs >= ageMs) old.push(f); } catch { /* (gone) */ }
    }
    if (!old.length) return out;
    const go = await inBackups(dir, old, now, ageMs, ok);
    for (let i = 0; i < go.length; i += 10) {
      await rest(20); await ok();
      const mine = held(c, also); // (as it is now; nothing else runs until these ten are through)
      for (const f of go.slice(i, i + 10)) {
        const p = path.join(dir, f.sub, f.name);
        if (wantedBy(f, mine)) continue;
        try { const st = fs.lstatSync(p); if (!st.isFile() || now - st.mtimeMs < ageMs) continue; fs.unlinkSync(p); out[f.sub]++; seen.delete(f.key); } catch { /* (held: next time) */ }
      }
    }
    await writeList(root, id, { at: now, seen });
  } catch (err) {
    if (!(err instanceof Doubt) && !(err instanceof Stop)) throw err;
    out.why = err instanceof Doubt ? err.message : 'stopped';
  }
  return out;
}

module.exports = { campaign, forget, readList, writeList, AGE };
