// Campaign storage:
//   Library/Campaigns/<Name>/campaign.json   name, chapters, map order
//   Library/Campaigns/<Name>/maps/<id>.json  one file per map
// Only changed maps are rewritten (debounced), always via write-then-rename.
'use strict';

const fs = require('fs');
const path = require('path');
const library = require('./library');
const { emptyMap, normalize, newId, okMeta, History, defaultOs, travelHalt, travelAnew } = require('./mapstate');

const backups = require('./backups');
const BAD = Symbol('unreadable'); // readJson's answer for a file that is there but can't be read
const RUNTIME_KEYS = new Set(['url', 'missing', 'broken', 'absent']); // 'broken' (Beta 1): a map file that could not be read, never written over

function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
// J4 (open point): written to a .tmp file, pushed onto the disk (fsync), then put in place: after a power cut the file is
// either the old one or the new one, never empty
// (audit 25 Dec 2026: without the keys that are only of this run. JSON.stringify asked a function about every number of the
// fog, the drawing and the painted effects: twice the time of the whole save, the app held. The file is the same to the byte)
function bare(v) {
  let out = null; // (a copy only where something goes)
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) { const x = v[i]; if (!x || typeof x !== 'object') continue; const y = bare(x); if (y !== x) { if (!out) out = v.slice(); out[i] = y; } }
  } else {
    for (const k of Object.keys(v)) {
      const x = v[k];
      if (RUNTIME_KEYS.has(k)) { if (!out) out = { ...v }; delete out[k]; continue; }
      if (!x || typeof x !== 'object') continue;
      const y = bare(x); if (y !== x) { if (!out) out = { ...v }; out[k] = y; }
    }
  }
  return out || v;
}
// (Glinn 25 Dec 2026: on one line. Each number stood on a line of its own: more than half of a map's file, and of each of its
// backups, was spaces. gap: the settings alone keep the lines)
function writeJson(file, data, gap = 0) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, JSON.stringify(bare(data), null, gap)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  // (OneDrive or a virus scanner often holds the file for a moment: a few short tries before it counts as failed)
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, file); return; } catch (err) {
      if (i >= 4 || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * (i + 1));
    }
  }
}
function safeName(name) {
  // (bug hunt SV8, 30 Nov 2026: no dots at its start either. A folder that starts with a dot is not listed: ".hack" was made and never seen again)
  return String(name || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[. ]+/, '').slice(0, 80).replace(/[. ]+$/, '').replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=$|\.)/i, '$1 campaign') || 'Campaign';
}
const clampName = (s, fallback) => String(s || '').trim().slice(0, 120) || fallback;

// Beta 3.11: the atlas, the campaign's world and regional maps (the Cartographer). They are maps like any other (the
// same file per map, the same tools), but they belong to the campaign, not to a chapter:
//   meta.atlas = { maps: [{ id, found }], world: id | null, look: { tilt, bulge, blur, clouds, turn } }
// found: the party has it in its map case. world: the map the Cartographer opens with. look: how the TV shows them
// (tilt, bulge, blur and clouds from 0 to 1; turn: which side of the table the view faces, in quarter turns).
const ATLAS_LOOK = { tilt: 0.6, bulge: 0.6, blur: 0.6, clouds: 0.6, turn: 0 };
const unit01 = (v, d) => (Number.isFinite(Number(v)) ? Math.min(1, Math.max(0, Number(v))) : d);
function atlasLook(l) {
  const o = l || {};
  return { tilt: unit01(o.tilt, ATLAS_LOOK.tilt), bulge: unit01(o.bulge, ATLAS_LOOK.bulge), blur: unit01(o.blur, ATLAS_LOOK.blur), clouds: unit01(o.clouds, ATLAS_LOOK.clouds), turn: [0, 90, 180, 270].includes(Number(o.turn)) ? Number(o.turn) : 0 };
}
function normAtlas(a) {
  const o = a || {};
  const seen = new Set();
  const maps = (Array.isArray(o.maps) ? o.maps : []).filter((x) => x && typeof x.id === 'string' && !seen.has(x.id) && seen.add(x.id)).map((x) => ({ id: x.id, found: !!x.found }));
  return { maps, world: maps.some((x) => x.id === o.world) ? o.world : (maps[0] ? maps[0].id : null), look: atlasLook(o.look) };
}

class CampaignStore {
  constructor() {
    this.cur = null;
    this.saveTimer = null;
    this.onSaved = null;
  }

  get dir() { return path.join(library.root, 'Campaigns'); }

  // ---------- listing ----------
  scan() {
    const out = [];
    let entries = [];
    try { entries = fs.readdirSync(this.dir, { withFileTypes: true }); } catch {}
    const ids = new Set();
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith('.')) continue;
      const dir = path.join(this.dir, e.name);
      const file = path.join(dir, 'campaign.json');
      let meta = readJson(file);
      if (!okMeta(meta)) meta = null;
      // (bug hunt SV5, 30 Nov 2026) a campaign folder copied by hand: two folders with one id, and every action on
      // "the copy" found the first. The later folder becomes a campaign of its own (not the open one: that is the original)
      if (meta && meta.id && ids.has(meta.id) && !(this.cur && this.cur.dir === dir)) {
        meta.id = newId('c');
        try { writeJson(file, meta); } catch { continue; } // (it cannot be written now: not listed, rather than listed under another one's id)
      }
      if (meta && meta.id) ids.add(meta.id);
      if (meta && meta.id) out.push({ dir, meta });
      else if (fs.existsSync(file)) out.push({ dir, broken: true }); // Beta 1: damaged, shown so its backups can be reached
    }
    return out;
  }
  // a damaged campaign is known by its folder: "broken:<folder name>"
  static brokenId(dir) { return `broken:${path.basename(dir)}`; }
  list() {
    return this.scan()
      .map(({ dir, meta, broken }) => {
        if (broken) {
          let backupsN = 0;
          try { backupsN = backups.list(dir).length; } catch {}
          return { id: CampaignStore.brokenId(dir), name: path.basename(dir), broken: true, backups: backupsN, updated: 0, chapters: 0, maps: 0, players: 0, folder: dir };
        }
        const chapters = meta.chapters || [];
        const coverPath = meta.cover ? library.resolveRef(meta.cover) : null;
        return {
          id: meta.id,
          name: meta.name,
          updated: meta.updated || 0,
          chapters: chapters.length,
          maps: chapters.reduce((n, c) => n + (c.maps || []).length, 0),
          lastMapName: meta.lastMapName || null,
          lastChapterName: meta.lastChapterName || null,
          lastSession: meta.lastSession || 0,
          players: (meta.party || []).length,
          coverPath: coverPath && fs.existsSync(coverPath) ? coverPath : null,
          coverThumb: coverPath ? library.thumbUrl(coverPath) : null,
          coverKind: coverPath ? library.kindOf(coverPath) : null,
          folder: dir,
          meta, // (Beta 3.17: main.js reads the home screen's preview from it, then drops it)
        };
      })
      .sort((a, b) => (b.meta ? b.meta.created || 0 : 0) - (a.meta ? a.meta.created || 0 : 0) || b.updated - a.updated); // (YA35: slots keep their places; opening one does not move it to the front)
  }
  findDir(id) {
    if (typeof id === 'string' && id.startsWith('broken:')) {
      const hit = this.scan().find((c) => c.broken && CampaignStore.brokenId(c.dir) === id);
      return hit ? hit.dir : null;
    }
    const hit = this.scan().find((c) => c.meta && c.meta.id === id);
    return hit ? hit.dir : null;
  }

  // ---------- create / open / close ----------
  // (audit YA38) a name no other campaign carries: "… (2)", as Import does
  freeName(name, exceptId) {
    const names = new Set();
    for (const c of this.scan()) if (c.meta && c.meta.name && c.meta.id !== exceptId) names.add(c.meta.name);
    if (this.cur && this.cur.meta.id !== exceptId) names.add(this.cur.meta.name);
    let out = name;
    for (let i = 2; names.has(out); i++) out = `${name} (${i})`;
    return out;
  }
  // (audit YA38) the folder follows the name, under a free folder name; a folder in use keeps its old name
  moveFolder(dir, name) {
    const base = safeName(name);
    const now = path.basename(dir);
    if (now === base || (now.startsWith(`${base} (`) && /^ \(\d+\)$/.test(now.slice(base.length)))) return dir;
    let dest = path.join(this.dir, base);
    for (let i = 2; fs.existsSync(dest) && dest.toLowerCase() !== dir.toLowerCase(); i++) dest = path.join(this.dir, `${base} (${i})`); // (only the case changed: the same folder)
    try { fs.renameSync(dir, dest); return dest; } catch (err) { console.error('campaign folder rename', err); return dir; }
  }
  create(name, { chapterName = 'Chapter 1' } = {}) {
    name = this.freeName(clampName(name, 'New campaign'));
    let folder = safeName(name);
    let dir = path.join(this.dir, folder);
    for (let i = 2; fs.existsSync(dir); i++) dir = path.join(this.dir, `${folder} (${i})`);
    const meta = {
      app: 'tablescape', version: 2, id: newId('c'), name,
      created: Date.now(), updated: Date.now(),
      chapters: [{ id: newId('ch'), name: chapterName, ambience: null, fight: null, maps: [] }],
      lastMapId: null,
    };
    writeJson(path.join(dir, 'campaign.json'), meta);
    fs.mkdirSync(path.join(dir, 'maps'), { recursive: true });
    return meta.id;
  }

  open(id) {
    if (!this.close()) return null; // (J1: the open campaign's changes could not be saved: it stays open)
    return library.oneGo(() => this.openNow(id)); // (audit 25 Dec 2026: each file asked of the disk once)
  }
  openNow(id) {
    const dir = this.findDir(id);
    if (!dir) return null;
    const meta = readJson(path.join(dir, 'campaign.json'));
    if (!meta || !meta.id) return null;
    // (2.2: everything else a chapter has stays too: its Spotify fight mood, its Ready lists)
    meta.chapters = (meta.chapters || []).map((c) => ({ ...c, id: c.id || newId('ch'), name: c.name || 'Chapter', ambience: c.ambience || null, fight: c.fight || null, maps: c.maps || [] }));
    if (!meta.chapters.length) meta.chapters.push({ id: newId('ch'), name: 'Chapter 1', ambience: null, fight: null, maps: [] });
    const maps = new Map();
    meta.atlas = normAtlas(meta.atlas);
    const referenced = new Set([...meta.chapters.flatMap((c) => c.maps), ...meta.atlas.maps.map((x) => x.id)]);
    const mapDir = path.join(dir, 'maps');
    fs.mkdirSync(mapDir, { recursive: true });
    // (bug hunt SV1, 30 Nov 2026) In a folder that is being synced (OneDrive), the campaign file and the map files
    // arrive one by one. A map file the campaign file does not name yet was cleared away as "deleted", and a map the
    // campaign file names whose file had not come yet was dropped from its chapter, so the next save forgot it and the
    // open after that cleared its file away when it came. Now: only a file older than the campaign file is cleared away
    // (a save writes the maps first and the campaign file last, so a deleted map's file is always older), and a named
    // map without a file stays in its chapter as "not there": never written, whole again once its file has come.
    let metaAt = Infinity;
    try { metaAt = fs.statSync(path.join(dir, 'campaign.json')).mtimeMs; } catch { /* (it was read a moment ago) */ }
    for (const f of fs.readdirSync(mapDir)) {
      if (!f.endsWith('.json')) continue;
      const mapId = f.slice(0, -5);
      if (!referenced.has(mapId)) { // a deleted map's file goes; one that came ahead of its campaign file waits
        try { if (fs.statSync(path.join(mapDir, f)).mtimeMs <= metaAt) fs.unlinkSync(path.join(mapDir, f)); } catch {}
        continue;
      }
      let raw = readJson(path.join(mapDir, f), BAD);
      let m; try { m = normalize(raw === BAD ? null : raw); } catch (err) { console.error('map file', f, err); raw = BAD; m = normalize(null); } // (audit 25 Dec 2026: a map that cannot be made sense of is a damaged one; the whole campaign did not open)
      if (raw === BAD) { m.broken = true; m.name = 'Damaged map'; } // Beta 1: unreadable; shown as such, and never written over (flush)
      m.id = mapId;
      ownDrawn(m, path.basename(dir));
      hydrateMap(m);
      maps.set(mapId, m);
    }
    for (const mapId of referenced) {
      if (maps.has(mapId) || typeof mapId !== 'string' || !mapId) continue;
      const m = normalize(null);
      m.broken = true; m.absent = true; // (shown as "its file is not there", and never written: flush)
      m.id = mapId; m.name = 'Missing map';
      hydrateMap(m);
      maps.set(mapId, m);
    }
    for (const c of meta.chapters) {
      c.maps = c.maps.filter((mid) => maps.has(mid));
      if (c.ambience) library.hydrate(c.ambience);
      if (c.fight) library.hydrate(c.fight);
    }
    meta.atlas = normAtlas({ ...meta.atlas, maps: meta.atlas.maps.filter((x) => maps.has(x.id)) });
    this.cur = { dir, meta, maps, dirty: new Set(), metaDirty: false, history: new Map(), deletedMaps: new Map(), deletedChapters: new Map() };
    // (Glinn 25 Dec 2026: still on the way here: after a crash. It halts where it was when the campaign was last saved. Just imported
    // and opened for the first time: it goes on from there, as the demo's flying map does)
    const first = !!meta.imported && meta.imported.at === meta.updated;
    this.haltMaps(Math.min(Date.now(), Number(meta.updated) || 0), first ? travelAnew : travelHalt);
    return this.cur;
  }
  // (Glinn 25 Dec 2026: the time a campaign is closed does not count for a map on the way: it travelled on over night) every
  // such map halts, where it was at that time; the GM presses Go again. true: there was one
  onTheWay() { return !!this.cur && [...this.cur.maps.values()].some((m) => m.travel && m.travel.go); }
  haltMaps(at = Date.now(), how = travelHalt) {
    let n = 0;
    for (const [id, m] of this.cur ? this.cur.maps : []) if (!m.broken && how(m, at)) { this.touch(id); n++; }
    return n > 0;
  }

  // J1 (open point): a campaign whose changes could not be saved is not closed: the save is tried a few times (a sync
  // tool or an antivirus often lets go of the file within a moment); if it still fails, it stays open with its changes
  // and close() answers false. { force: true } closes anyway (the campaign is being deleted or a backup brought back).
  close({ force = false } = {}) {
    if (!this.cur) return true;
    if (this.onTheWay()) this.touch(); // (the time of this save is written too: should the halted map below not reach the disk, it halts there when it is opened)
    let ok = this.flush();
    for (let i = 0; !ok && i < 3; i++) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250); ok = this.flush(); }
    if (!ok && !force) return false;
    if (ok && this.haltMaps()) this.flush(); // (only now: a campaign that stays open goes on as it is)
    if (ok && this.cur.renamed) this.moveFolder(this.cur.dir, this.cur.meta.name); // (audit YA38: renamed while open: its folder follows now)
    this.cur = null;
    clearTimeout(this.retryTimer); this.lastError = null; // (YT4: nothing left to save)
    return ok;
  }

  // ---------- saving ----------
  touch(mapId) {
    if (!this.cur) return;
    if (mapId) { this.cur.dirty.add(mapId); if (!this.cur.revs) this.cur.revs = new Map(); this.cur.revs.set(mapId, (this.cur.revs.get(mapId) || 0) + 1); } // (Floors, batch 3: every change of a map, for what a window was sent of the floor below)
    this.cur.metaDirty = true;
    // Speed 3 (WC6): 0.7 s after the last change, as before, but 5 s after the first unsaved one at the latest. Every
    // change put the saving off again, so nothing reached the disk while one kept working without a pause.
    if (!this.dirtySince) this.dirtySince = Date.now();
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), Math.max(0, Math.min(700, 5000 - (Date.now() - this.dirtySince))));
  }
  // true: everything is on the disk (or there was nothing to save); false: a write failed, the changes stay in memory
  flush() {
    clearTimeout(this.saveTimer);
    this.dirtySince = 0;
    const c = this.cur;
    if (!c) return true;
    if ((c.dirty.size || c.metaDirty) && !fs.existsSync(path.join(c.dir, 'campaign.json'))) this.refind(c);
    try {
      let held = null; // a map file that cannot be written now: the others and the campaign file are saved all the same
      for (const id of [...c.dirty]) {
        const m = c.maps.get(id);
        try { if (m && !m.broken && !c.deletedMaps.has(id)) writeJson(path.join(c.dir, 'maps', `${id}.json`), m); c.dirty.delete(id); } catch (err) { held = held || err; }
      }
      if (c.metaDirty) {
        c.meta.updated = Date.now();
        const firstWithBg = this.allMapIds().map((id) => c.maps.get(id)).find((m) => m && m.bg);
        const pick = c.meta.coverPick ? library.resolveRef(c.meta.coverPick) : null; // (Beta 3.17: a cover chosen in Campaign settings)
        c.meta.cover = pick && fs.existsSync(pick) ? { path: c.meta.coverPick.path, rel: c.meta.coverPick.rel } : firstWithBg ? { path: firstWithBg.bg.path, rel: firstWithBg.bg.rel } : null;
        const last = c.maps.get(c.meta.lastMapId);
        c.meta.lastMapName = last ? last.name : null;
        const lastCh = last ? this.chapterOf(last.id) : null;
        c.meta.lastChapterName = lastCh ? lastCh.name : null;
        writeJson(path.join(c.dir, 'campaign.json'), c.meta);
        c.metaDirty = false;
      }
      if (held) throw held;
      if (this.onSaved) this.onSaved();
      const was = this.lastError;
      this.lastError = null;
      clearTimeout(this.retryTimer);
      if (was && this.onSaveBack) { try { this.onSaveBack(); } catch {} } // (YT4: "Saved again")
      return true;
    } catch (err) {
      console.error('save failed', err);
      this.lastError = err;
      if (this.onSaveError) { try { this.onSaveError(err); } catch {} }
      clearTimeout(this.retryTimer); this.retryTimer = setTimeout(() => { if (this.lastError && this.cur) this.flush(); }, 30000); // (YT4: tried again every 30 s, not only at the next change)
      return false;
    }
  }
  // (audit 25 Dec 2026: the open campaign's folder renamed in the Explorer: the next save made the old folder again, with
  // the campaign file and only the maps changed since: two halves of one campaign, the other maps "Missing" in one of them)
  // the folder that has this campaign now is the one written to; none: every map is written, not only the changed ones
  refind(c) {
    let hit = null;
    try { hit = fs.readdirSync(this.dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => path.join(this.dir, e.name)).find((d) => { const m = d !== c.dir && readJson(path.join(d, 'campaign.json')); return m && m.id === c.meta.id; }) || null; } catch { /* (the library is not there: the save fails and says so) */ }
    if (hit) { c.dir = hit; for (const m of c.maps.values()) { ownDrawn(m, path.basename(hit)); hydrateMap(m); } } else for (const id of c.maps.keys()) c.dirty.add(id);
    c.metaDirty = true;
  }
  // Beta 1: a damaged map is given up and starts over as an empty map (its file is written again)
  resetMap(id) {
    const m = this.map(id);
    if (!m || !m.broken) return false;
    delete m.broken; delete m.absent;
    this.touch(id);
    return true;
  }

  // ---------- helpers ----------
  allMapIds() { return this.cur ? this.cur.meta.chapters.flatMap((ch) => ch.maps) : []; }
  // (Beta 3.11) the atlas: the campaign's world and regional maps; every map there is, the atlas included
  atlas() { if (!this.cur) return normAtlas(null); if (!this.cur.meta.atlas) this.cur.meta.atlas = normAtlas(null); return this.cur.meta.atlas; }
  atlasIds() { return this.atlas().maps.map((x) => x.id); }
  isAtlas(id) { return this.atlasIds().includes(id); }
  everyMapId() { return [...this.allMapIds(), ...this.atlasIds()]; }
  chapterOf(mapId) { return this.cur ? this.cur.meta.chapters.find((ch) => ch.maps.includes(mapId)) || null : null; }
  map(id) { return this.cur ? this.cur.maps.get(id) || null : null; }
  rev(id) { return this.cur && this.cur.revs ? this.cur.revs.get(id) || 0 : 0; }
  history(id) {
    if (!this.cur) return new History();
    if (!this.cur.pool) this.cur.pool = { bytes: 0, list: new Set() }; // (Q1: all the maps' undo steps within one size)
    if (!this.cur.history.has(id)) this.cur.history.set(id, new History(this.cur.pool));
    return this.cur.history.get(id);
  }

  // ---------- campaign-level ops (work without opening) ----------
  rename(id, name) {
    const dir = this.findDir(id);
    if (!dir) return false;
    if (this.cur && this.cur.meta.id === id) { this.cur.meta.name = clampName(name, this.cur.meta.name); this.cur.renamed = true; this.touch(); return this.flush(); }
    const meta = readJson(path.join(dir, 'campaign.json'));
    if (!meta) return false;
    meta.name = clampName(name, meta.name);
    writeJson(path.join(dir, 'campaign.json'), meta);
    this.moveFolder(dir, meta.name);
    return true;
  }
  remove(id) {
    const open = this.cur && this.cur.meta.id === id;
    if (open) { if (this.onTheWay()) this.touch(); this.flush(); } // (it goes to Recently deleted as it is on the disk; a map on the way halts when it is opened again)
    const dir = this.findDir(id);
    if (!dir) return null;
    fs.mkdirSync(this.trashDir, { recursive: true }); // (J6: the folder may have been deleted while Tablescape runs)
    const trash = path.join(this.trashDir, `${path.basename(dir)}-${Date.now()}`);
    fs.renameSync(dir, trash); // (audit YA7: a file in use throws here, and the campaign stays open)
    if (open) { this.cur = null; clearTimeout(this.retryTimer); this.lastError = null; } // (audit 25 Dec 2026: deleted after a save that failed: the next campaign opened with the red "not saved" mark)
    return { trash, dir };
  }
  restore(token) {
    if (!token || !fs.existsSync(token.trash) || fs.existsSync(token.dir)) return false;
    fs.renameSync(token.trash, token.dir);
    return true;
  }

  // ---------- recently deleted (2.4): a deleted campaign waits in Campaigns/.trash until it is emptied ----------
  // J6 (open point): it was in .cache/trash, and .cache is "safe to delete"; what is still there moves over once
  get trashDir() {
    const dir = path.join(this.dir, '.trash');
    if (this.trashFrom !== library.root) {
      this.trashFrom = library.root;
      const old = path.join(library.root, '.cache', 'trash');
      let names = [];
      try { names = fs.readdirSync(old); } catch {}
      for (const n of names) {
        if (!this.trashKey(n)) continue;
        try { fs.mkdirSync(dir, { recursive: true }); if (!fs.existsSync(path.join(dir, n))) fs.renameSync(path.join(old, n), path.join(dir, n)); } catch (err) { console.error('trash move', err); }
      }
    }
    return dir;
  }
  trashKey(key) { const k = String(key || ''); return /^[^\\/]+-\d{13}$/.test(k) ? k : null; } // (audit 25 Dec 2026: a name with ".." in it, "Act 1... the fall", was never listed: no slash can be in it, so it stays in the folder)
  deleted() {
    let names = [];
    try { names = fs.readdirSync(this.trashDir); } catch { return []; }
    const out = [];
    for (const key of names) {
      if (!this.trashKey(key)) continue;
      const f = path.join(this.trashDir, key, 'campaign.json');
      if (!fs.existsSync(f)) continue;
      const meta = readJson(f);
      if (!meta || typeof meta !== 'object') { out.push({ key, id: null, name: key.replace(/-\d{13}$/, ''), deleted: Number(key.slice(-13)), chapters: 0, maps: 0, lastSession: 0, broken: true }); continue; } // (J2: damaged: listed, so it can still be deleted for good)
      const chapters = Array.isArray(meta.chapters) ? meta.chapters : [];
      out.push({
        key, id: meta.id, name: meta.name || key.replace(/-\d{13}$/, ''), deleted: Number(key.slice(-13)),
        chapters: chapters.length, maps: chapters.reduce((n, c) => n + (c.maps || []).length, 0), lastSession: meta.lastSession || 0,
      });
    }
    return out.sort((a, b) => b.deleted - a.deleted);
  }
  // back into Campaigns (under a free folder name; a new id if the same campaign is there again)
  undelete(key) {
    const k = this.trashKey(key);
    const from = k && path.join(this.trashDir, k);
    if (!from || !fs.existsSync(path.join(from, 'campaign.json'))) return null;
    const meta = readJson(path.join(from, 'campaign.json'));
    if (meta && typeof meta === 'object' && (!meta.id || this.findDir(meta.id))) meta.id = newId('c');
    if (meta && typeof meta === 'object') { const nm = this.freeName(meta.name || 'Campaign', meta.id); if (nm !== meta.name) meta.name = nm; writeJson(path.join(from, 'campaign.json'), meta); } // (audit YA38: a second one of the same name gets "(2)")
    // (J2: a damaged one comes back as it is: the campaign list shows it as damaged, with its backups)
    const base = k.replace(/-\d{13}$/, '');
    let dest = path.join(this.dir, base);
    for (let i = 2; fs.existsSync(dest); i++) dest = path.join(this.dir, `${base} (${i})`);
    fs.renameSync(from, dest);
    return meta && meta.id ? meta.id : CampaignStore.brokenId(dest);
  }
  purge(key) {
    const k = this.trashKey(key);
    if (!k) return false;
    try { fs.rmSync(path.join(this.trashDir, k), { recursive: true, force: true }); return true; } catch { return false; }
  }

  // ---------- structure ops on the open campaign ----------
  structure(type, p = {}) {
    const c = this.cur;
    if (!c) return { ok: false };
    const chapters = c.meta.chapters;
    const ch = (id) => chapters.find((x) => x.id === id);
    switch (type) {
      case 'chapter.add': {
        const nc = { id: newId('ch'), name: clampName(p.name, `Chapter ${chapters.length + 1}`), ambience: null, fight: null, maps: [] };
        const after = chapters.findIndex((x) => x.id === p.after);
        chapters.splice(after >= 0 ? after + 1 : chapters.length, 0, nc);
        this.touch();
        return { ok: true, id: nc.id };
      }
      case 'chapter.rename': {
        const x = ch(p.id); if (!x) return { ok: false };
        x.name = clampName(p.name, x.name); this.touch();
        return { ok: true };
      }
      case 'chapter.remove': {
        const i = chapters.findIndex((x) => x.id === p.id);
        if (i < 0 || chapters.length <= 1) return { ok: false, error: 'A campaign needs at least one chapter.' };
        const [x] = chapters.splice(i, 1);
        c.deletedChapters.set(x.id, { chapter: x, index: i });
        this.touch();
        return { ok: true, label: `${x.name} deleted`, undo: { type: 'chapter.restore', payload: { id: x.id } } };
      }
      case 'chapter.restore': {
        const d = c.deletedChapters.get(p.id); if (!d) return { ok: false };
        chapters.splice(Math.min(d.index, chapters.length), 0, d.chapter);
        c.deletedChapters.delete(p.id); this.touch();
        return { ok: true, label: `${d.chapter.name} restored` };
      }
      case 'chapter.move': {
        const i = chapters.findIndex((x) => x.id === p.id);
        const j = i + (p.dir > 0 ? 1 : -1);
        if (i < 0 || j < 0 || j >= chapters.length) return { ok: false };
        [chapters[i], chapters[j]] = [chapters[j], chapters[i]];
        this.touch();
        return { ok: true };
      }
      case 'chapter.ambience': {
        const x = ch(p.id); if (!x) return { ok: false };
        if (p.path === null) x.ambience = null;
        else if (p.path) x.ambience = { ...library.media(p.path), volume: x.ambience ? x.ambience.volume : 0.5 };
        if (x.ambience && 'volume' in p) x.ambience.volume = Math.max(0, Math.min(1, Number(p.volume)));
        this.touch();
        return { ok: true, label: p.path ? 'Chapter ambience set' : undefined };
      }
      case 'chapter.fight': { // fight music: fades in over the ambience while a fight runs
        const x = ch(p.id); if (!x) return { ok: false };
        if (p.path === null) x.fight = null;
        else if (p.path) x.fight = { ...library.media(p.path), volume: x.fight ? x.fight.volume : 0.6 };
        if (x.fight && 'volume' in p) x.fight.volume = Math.max(0, Math.min(1, Number(p.volume)));
        if ('mood' in p) x.fightMood = p.mood ? String(p.mood).slice(0, 40) : null; // a Spotify mood instead of a file
        this.touch();
        return { ok: true, label: p.path ? 'Fight music set' : 'mood' in p && p.mood ? 'Fight music: Spotify' : undefined };
      }
      case 'map.add': {
        const x = ch(p.chapterId) || chapters[0];
        // (audit YA39) a new chapter's untouched empty "New map" takes the first picture added, so it does not stay first and empty
        // (YU20.2: a new campaign's "First map" too)
        const kind0 = p.path ? library.kindOf(p.path) : null;
        const lone = x.maps.length === 1 ? c.maps.get(x.maps[0]) : null;
        if ((kind0 === 'image' || kind0 === 'video') && lone && !lone.broken && (lone.name === 'New map' || lone.name === 'First map') && !lone.bg && !lone.os && !lone.layers.length && !lone.fx.length && !(lone.spells || []).length
          && !(lone.draw || []).length && !(lone.marks || []).length && !(lone.walls || []).length && !((lone.fog && lone.fog.ops) || []).length && !(lone.snaps || []).length) {
          lone.name = clampName(p.name, path.parse(p.path).name);
          lone.bg = { ...library.media(p.path), kind: kind0, x: 0, y: 0, scale: null, volume: 0, rate: 1 };
          this.touch(lone.id);
          return { ok: true, id: lone.id, label: `${lone.name} added` };
        }
        // (YH33: each new drawn map a name of its own: Drawn map, Drawn map 2, Drawn map 3 ...)
        const drawnName = () => { const taken = new Set([...c.maps.values()].map((q) => q.name)); let n = 1; while (taken.has(n === 1 ? 'Drawn map' : `Drawn map ${n}`)) n++; return n === 1 ? 'Drawn map' : `Drawn map ${n}`; };
        const m = emptyMap(clampName(p.name, p.path ? path.parse(p.path).name : p.oldschool ? drawnName() : `Map ${x.maps.length + 1}`));
        if (p.oldschool && !p.path) { m.os = defaultOs(); m.grid = { ...m.grid, show: false }; } // (Beta 3.22) an Oldschool map: drawn, no picture; 3.24: the tiles are its grid (it is there, unseen)
        if (p.path) {
          const kind = library.kindOf(p.path);
          if (kind === 'image' || kind === 'video') m.bg = { ...library.media(p.path), kind, x: 0, y: 0, scale: null, volume: 0, rate: 1 };
        }
        c.maps.set(m.id, m);
        const idx = Number.isInteger(p.index) ? p.index : x.maps.length;
        x.maps.splice(Math.max(0, Math.min(idx, x.maps.length)), 0, m.id);
        this.touch(m.id);
        return { ok: true, id: m.id, label: `${m.name} added` };
      }
      case 'map.rename': {
        const m = c.maps.get(p.id); if (!m) return { ok: false };
        m.name = clampName(p.name, m.name); this.touch(m.id);
        return { ok: true };
      }
      case 'map.duplicate': {
        const m = c.maps.get(p.id); const x = this.chapterOf(p.id);
        if (!m || !x) return { ok: false };
        if (m.broken) return { ok: false, error: 'This map could not be read, so it cannot be duplicated.' }; // (audit 25 Dec 2026: the copy was never written, and was a "Missing map" at the next open)
        const copy = { ...structuredClone(m), id: newId('m'), name: `${m.name} copy` };
        delete copy.floor; // (Floors: a copy is a map of its own, not one more floor of the stack)
        // its snapshots are its own (new ids, their pictures copied)
        // (U3: a picture is named in s.thumb, "<id>-<time>.jpg"; the copy looked for "<id>.jpg", found nothing and the
        // duplicate shared the original's pictures, gone with it. Pictures of the old naming are copied too.)
        copy.snaps = (copy.snaps || []).map((s) => {
          const id = newId('q');
          const dir = path.join(c.dir, 'snaps');
          let thumb = s.thumb;
          try {
            if (typeof s.thumb === 'string' && /^[\w.-]+\.jpg$/.test(s.thumb) && fs.existsSync(path.join(dir, s.thumb))) {
              thumb = `${id}-${Date.now().toString(36)}.jpg`; fs.copyFileSync(path.join(dir, s.thumb), path.join(dir, thumb));
            } else if (fs.existsSync(path.join(dir, `${s.id}.jpg`))) fs.copyFileSync(path.join(dir, `${s.id}.jpg`), path.join(dir, `${id}.jpg`));
          } catch {}
          return thumb ? { ...s, id, thumb } : { ...s, id };
        });
        copy.snapAt = null;
        c.maps.set(copy.id, copy);
        x.maps.splice(x.maps.indexOf(m.id) + 1, 0, copy.id);
        this.touch(copy.id);
        return { ok: true, id: copy.id, label: 'Map duplicated' };
      }
      case 'map.remove': {
        const x = this.chapterOf(p.id); const m = c.maps.get(p.id);
        if (!x || !m) return { ok: false };
        const index = x.maps.indexOf(p.id);
        x.maps.splice(index, 1);
        c.deletedMaps.set(p.id, { chapterId: x.id, index });
        this.touch();
        return { ok: true, label: `${m.name} deleted`, undo: { type: 'map.restore', payload: { id: p.id } } };
      }
      case 'map.restore': {
        const d = c.deletedMaps.get(p.id); const x = d && ch(d.chapterId);
        if (!d || !x) return { ok: false };
        x.maps.splice(Math.min(d.index, x.maps.length), 0, p.id);
        c.deletedMaps.delete(p.id); this.touch(p.id);
        return { ok: true, label: 'Map restored' };
      }
      case 'map.move': {
        const from = this.chapterOf(p.id); const to = ch(p.chapterId) || from;
        if (!from || !to) return { ok: false };
        const oldIndex = from.maps.indexOf(p.id);
        from.maps.splice(oldIndex, 1);
        let idx = Number.isInteger(p.index) ? p.index : to.maps.length;
        if (from === to && idx > oldIndex) idx -= 1;
        to.maps.splice(Math.max(0, Math.min(idx, to.maps.length)), 0, p.id);
        this.touch();
        if (from === to) return { ok: true };
        // (YC25) to another chapter: it says where, and Undo puts it back at the same place
        const mm = c.maps.get(p.id);
        return { ok: true, chapterId: to.id, label: `${mm ? mm.name : 'Map'} moved to ${to.name}`, undo: { type: 'map.move', payload: { id: p.id, chapterId: from.id, index: oldIndex } } };
      }
      // ---------- Beta 3.11: the atlas ----------
      case 'atlas.add': {
        const A = this.atlas();
        const m = emptyMap(clampName(p.name, p.path ? path.parse(p.path).name : (A.maps.length ? `Region ${A.maps.length}` : 'World map')));
        if (p.path) {
          const kind = library.kindOf(p.path);
          if (kind === 'image' || kind === 'video') m.bg = { ...library.media(p.path), kind, x: 0, y: 0, scale: null, volume: 0, rate: 1 };
        }
        m.grid.show = false; // (a world map usually brings its own hexes; the Grid tool lays one over it)
        m.atlas = { mist: 'dark' }; // (YO27: a new map opens in dark mist, kinder to eyes in a dim room than white cloud; maps made before keep theirs)
        c.maps.set(m.id, m);
        A.maps.push({ id: m.id, found: false });
        if (!A.world) A.world = m.id;
        this.touch(m.id);
        return { ok: true, id: m.id, label: `${m.name} added to the atlas` };
      }
      case 'atlas.remove': {
        const A = this.atlas(); const m = c.maps.get(p.id);
        const index = A.maps.findIndex((x) => x.id === p.id);
        if (index < 0 || !m) return { ok: false };
        const [entry] = A.maps.splice(index, 1);
        c.deletedMaps.set(p.id, { atlas: { index, found: entry.found, world: A.world === p.id } });
        if (A.world === p.id) A.world = A.maps[0] ? A.maps[0].id : null;
        this.touch();
        // (audit YP34) the places that led there now lead nowhere: the toast says how many
        let led = 0; for (const e of A.maps) { const o = c.maps.get(e.id); if (o) led += (o.marks || []).filter((k) => k.kind === 'place' && k.to === p.id).length; }
        return { ok: true, label: `${m.name} taken out of the atlas${led ? `; ${led} place${led === 1 ? '' : 's'} led there` : ''}`, undo: { type: 'atlas.restore', payload: { id: p.id } } };
      }
      case 'atlas.restore': {
        const A = this.atlas(); const d = c.deletedMaps.get(p.id);
        if (!d || !d.atlas || !c.maps.get(p.id)) return { ok: false };
        A.maps.splice(Math.min(d.atlas.index, A.maps.length), 0, { id: p.id, found: !!d.atlas.found });
        if (d.atlas.world || !A.world) A.world = p.id;
        c.deletedMaps.delete(p.id); this.touch(p.id);
        return { ok: true, label: 'Map back in the atlas' };
      }
      case 'atlas.world': {
        const A = this.atlas();
        if (!A.maps.some((x) => x.id === p.id)) return { ok: false };
        A.world = p.id; this.touch();
        return { ok: true };
      }
      case 'atlas.found': {
        const e = this.atlas().maps.find((x) => x.id === p.id);
        if (!e) return { ok: false };
        e.found = 'found' in p ? !!p.found : !e.found; this.touch();
        return { ok: true, found: e.found };
      }
      case 'atlas.look': {
        const A = this.atlas();
        A.look = atlasLook({ ...A.look, ...(p.look || {}) }); this.touch();
        return { ok: true };
      }
      default:
        return { ok: false };
    }
  }
}

// a drawn map's pictures lie in its campaign's own folder: renamed or brought back under another name, they are looked for there
function ownDrawn(m, folder) {
  const at = path.join(library.root, 'Campaigns', folder, 'drawn');
  const fix = (r) => {
    const k = r && typeof r.rel === 'string' && /^Campaigns\/([^/]+)\/drawn\/([^/]+)$/.exec(r.rel);
    if (k && k[1] !== folder && fs.existsSync(path.join(at, k[2]))) { r.rel = `Campaigns/${folder}/drawn/${k[2]}`; r.path = path.join(at, k[2]); }
  };
  for (const bg of [m.bg, ...(m.snaps || []).map((s) => s.data.bg)]) {
    if (!bg) continue;
    fix(bg); fix(bg.live);
    if (bg.sharp && Array.isArray(bg.sharp.tiles)) bg.sharp.tiles.forEach(fix);
  }
}
function hydrateMap(m) {
  if (m.bg) library.hydrate(m.bg);
  if (m.ground) library.hydrate(m.ground); // (9 Dec 2026: the Ground under the map)
  if (m.bg && m.bg.hm) delete m.bg.hm; // (the heights of the depth view, Beta 3.23; gone in 3.25)
  for (const bg of [m.bg, ...(m.snaps || []).map((s) => s.data.bg)]) { // (Beta 3.25: an Oldschool map's sharp tiles; and where its living tiles lie: also in its snapshots)
    if (bg && bg.sharp && Array.isArray(bg.sharp.tiles)) for (const t of bg.sharp.tiles) library.hydrate(t);
    if (bg && bg.live) library.hydrate(bg.live);
  }
  for (const l of m.layers) library.hydrate(l);
  for (const f of m.fx || []) if (f.file) library.hydrate(f.file); // (Map sounds: the GM's own file)
  for (const k of m.marks || []) if (k.ho) library.hydrate(k.ho); // (Beta 3.11: a place's handout)
  if (m.spawn && Array.isArray(m.spawn.list)) for (const a of m.spawn.list) library.hydrate(a); // (18 Dec 2026: the assets that spawn in)
  for (const s of m.snaps || []) { // the files a snapshot brings back (a picture, assets, films, map sounds)
    if (s.data.bg) library.hydrate(s.data.bg);
    for (const l of s.data.layers || []) library.hydrate(l);
    for (const f of s.data.fx || []) if (f.file) library.hydrate(f.file);
  }
  return m;
}

module.exports = { CampaignStore, readJson, writeJson, hydrateMap };
