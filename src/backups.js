// Backups of a campaign: each time a campaign is opened, a copy of its files goes into
// <campaign>/.backups/<date and time>/ (only when something changed since the last one). Kept (J3): the last 10, and
// besides them the newest of each of the last 14 days and of each of the last 12 weeks, so a mistake noticed a week
// later can still be undone.
// Restoring keeps a copy of the current state first, so a restore can be undone the same way.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const KEEP = 10; const DAYS = 14; const WEEKS = 12;
const DAY = 864e5;
const backupsDir = (dir) => path.join(dir, '.backups');

// the files that make up a campaign: campaign.json, maps/*.json, Notes/* and Session logs/* (YK31.4: the new name of the exports' folder)
function filesOf(dir) {
  const out = [];
  const add = (rel) => { const f = path.join(dir, rel); if (fs.existsSync(f) && fs.statSync(f).isFile()) out.push(rel); };
  add('campaign.json');
  for (const sub of ['maps', 'Notes', 'Session logs']) {
    let names = [];
    try { names = fs.readdirSync(path.join(dir, sub)); } catch {}
    for (const n of names.sort()) add(path.join(sub, n));
  }
  return out;
}
function hashOf(dir, files) {
  const h = crypto.createHash('sha1');
  for (const rel of files) { h.update(rel); h.update(fs.readFileSync(path.join(dir, rel))); }
  return h.digest('hex');
}
const stampOf = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;

function list(dir) {
  let names = [];
  try { names = fs.readdirSync(backupsDir(dir)); } catch { return []; }
  const out = [];
  for (const id of names) {
    const info = readInfo(dir, id);
    if (info) out.push({ id, ...info });
  }
  return out.sort((a, b) => b.made - a.made);
}
function readInfo(dir, id) {
  try { return JSON.parse(fs.readFileSync(path.join(backupsDir(dir), id, 'backup.json'), 'utf8')); } catch { return null; }
}

// a copy of the campaign as it is on disk now; null when nothing changed since the newest backup
function snapshot(dir, { force = false, label = null, keep = true } = {}) {
  const files = filesOf(dir);
  if (!files.length) return null;
  const hash = hashOf(dir, files);
  const newest = list(dir)[0];
  if (!force && newest && newest.hash === hash) return null;
  let id = stampOf();
  while (fs.existsSync(path.join(backupsDir(dir), id))) id += '+';
  const to = path.join(backupsDir(dir), id);
  // (audit 25 Dec 2026: a copy that fails half-way, a full disk, goes again: without its backup.json it was never listed and never cleared away, one more at every open)
  try {
    for (const rel of files) {
      fs.mkdirSync(path.dirname(path.join(to, rel)), { recursive: true });
      fs.copyFileSync(path.join(dir, rel), path.join(to, rel));
    }
  } catch (err) { try { fs.rmSync(to, { recursive: true, force: true }); } catch {} throw err; }
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'campaign.json'), 'utf8')); } catch {}
  const chapters = meta.chapters || [];
  const info = { made: Date.now(), hash, label, name: meta.name || null, chapters: chapters.length, maps: chapters.reduce((n, c) => n + (c.maps || []).length, 0), files: files.length };
  try { fs.writeFileSync(path.join(to, 'backup.json'), JSON.stringify(info, null, 1)); } catch (err) { try { fs.rmSync(to, { recursive: true, force: true }); } catch {} throw err; }
  if (keep) prune(dir);
  return { id, ...info };
}
function keptOf(all, now = Date.now()) {
  const keep = new Set(all.slice(0, KEEP).map((b) => b.id));
  const newestOf = new Map(); // a day or a week back from now: its newest backup (the list runs newest first)
  for (const b of all) {
    const age = now - b.made;
    const key = age < DAYS * DAY ? `d${Math.floor(age / DAY)}` : age < WEEKS * 7 * DAY ? `w${Math.floor(age / (7 * DAY))}` : null;
    if (key && !newestOf.has(key)) newestOf.set(key, b.id);
  }
  for (const id of newestOf.values()) keep.add(id);
  return keep;
}
function prune(dir) {
  const all = list(dir);
  const keep = keptOf(all);
  for (const b of all) if (!keep.has(b.id)) { try { fs.rmSync(path.join(backupsDir(dir), b.id), { recursive: true, force: true }); } catch {} }
}
const okId = (id) => typeof id === 'string' && /^[0-9 +-]{6,40}$/.test(id); // (a backup's folder name, nothing else)
// put a backup back (the campaign must be closed); the current state is backed up first
function restore(dir, id) {
  if (!okId(id) || !readInfo(dir, id)) return { ok: false, error: 'That backup is gone.' };
  const from = path.join(backupsDir(dir), id);
  const before = snapshot(dir, { force: true, label: 'Before restoring', keep: false }); // pruned afterwards, so the one restored stays
  // (each file is put in place whole, the campaign file last, and only then what the backup does not have goes: a stop in the middle leaves a campaign that opens)
  const want = filesOf(from);
  for (const rel of [...want.filter((r) => r !== 'campaign.json'), ...want.filter((r) => r === 'campaign.json')]) {
    const to = path.join(dir, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(from, rel), `${to}.tmp`);
    fs.renameSync(`${to}.tmp`, to);
  }
  for (const rel of filesOf(dir)) if (!want.includes(rel)) { try { fs.unlinkSync(path.join(dir, rel)); } catch {} }
  prune(dir);
  return { ok: true, before: before && before.id };
}

module.exports = { snapshot, list, restore, keptOf, KEEP, DAYS, WEEKS };
