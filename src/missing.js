// Library files a campaign uses that are no longer where they were (moved, renamed, deleted):
// list them with where they are used, suggest files with the same name in the library, and relink
// every use at once.
'use strict';
const fs = require('fs');
const path = require('path');
const library = require('./library');

const ROLE = { token: 'token', asset: 'asset', overlay: 'overlay', audio: 'sound' };
// YR11: the settings (spell sounds, screen effect sounds) live in main.js; it hands them over once
let setts = null; let saveSetts = null;
function useSettings(get, save) { setts = get; saveSetts = save; }
const HOT_FILES = ['token', 'asset', 'portrait', 'handout', 'overlay', 'sound'];
const CARD = { portrait: 'portrait', sprite: 'talk picture', token: 'token', fight: 'fight picture' };
let FXDATA = null; let Moments = null;
try { FXDATA = require('./renderer/fx-data'); } catch {}
try { Moments = require('./renderer/moments'); } catch {}

// (Glinn 25 Dec 2026: these were not known here: a map place's handout, a trigger's pictures and sound, a cue's and a snapshot's
// sound, a spread's and a jack-in point's handouts; also the campaign's screens and its cover, a drawn map's own tiles, and the
// buttons of the phone remote. Most are kept as a plain path, not as a reference: put(new path, new reference) writes the new one)
const plain = (p) => { const r = library.toRef(p); return r.rel ? { path: r.path, rel: r.rel } : { path: r.path }; };
const byKey = (k) => (path.isAbsolute(k) ? { path: k } : { rel: k }); // (a place in the library, or a path)
const drawnPic = (r) => /(^|[\\/])drawn[\\/][^\\/]+$/.test(String(r.rel || r.path || '')); // (a drawing's picture is made again, under another name)
const list0 = (x) => (Array.isArray(x) ? x : []);
function mapPlaces(m, out) {
  const add = (o, k, what) => { if (o && typeof o[k] === 'string' && o[k]) out.push({ ref: plain(o[k]), mapId: m.id, where: `${m.name}: ${what}`, put: (np, r) => { o[k] = np; if (o.rel) { if (r.rel) o.rel = r.rel; else delete o.rel; } } }); };
  for (const k of list0(m.marks)) {
    if (k && k.ho && (k.ho.path || k.ho.rel)) out.push({ ref: k.ho, mapId: m.id, where: `${m.name}: ${k.title || 'place'} (handout)`, hydrate: true });
    if (k && k.kind === 'jack') for (const f of list0(k.floors)) add(f, 'hand', `${k.title || 'Jack-in point'} (handout)`);
  }
  for (const t of list0(m.triggers)) {
    for (const s of list0(t && t.steps)) {
      const what = `trigger ${t.name || ''}`.trim();
      if (s && s.kind === 'talk') for (const c of list0(s.cast)) add(c, 'path', `${what} (portrait)`);
      if (s && s.kind === 'handout') add(s, 'path', `${what} (handout)`);
      if (s && s.kind === 'sound') add(s, 'path', `${what} (sound)`);
    }
  }
  for (const s of list0(m.snaps)) add(s && s.trans, 'sound', `snapshot ${s && s.name} (sound)`);
  // the GM's own tiles: a floor of the drawing, or what a wall is made of ("own:" and its place). Each once; the drawn things
  // are never changed in place (an undo step shares them)
  const tiles = new Map(); const mats = new Map(); const own = (v) => typeof v === 'string' && v.startsWith('own:') && v.length > 4;
  for (const it of list0(m.os && m.os.items)) {
    if (it.tile && (it.tile.rel || it.tile.path) && !library.isBuiltin(it.tile.rel)) tiles.set(it.tile.rel || it.tile.path, it.tile);
    if (own(it.mat)) mats.set(it.mat, 1);
  }
  const drop = m.live && m.live.drop; if (drop && own(drop.mat)) mats.set(drop.mat, 1);
  for (const f of list0(m.fx)) if (f && own(f.mat)) mats.set(f.mat, 1);
  const redraw = (fn) => { m.os.items = m.os.items.map(fn); };
  for (const [k, t] of tiles) out.push({ ref: { ...t }, mapId: m.id, where: `${m.name}: a floor of the drawing`, put: (np, r) => redraw((it) => (it.tile && (it.tile.rel || it.tile.path) === k ? { ...it, tile: r.rel ? { rel: r.rel } : { path: np } } : it)) });
  for (const v of mats.keys()) {
    out.push({ ref: byKey(v.slice(4)), mapId: m.id, where: `${m.name}: a wall's tile`, put: (np, r) => {
      const to = `own:${r.rel || np}`;
      if (m.os && Array.isArray(m.os.items)) redraw((it) => (it.mat === v ? { ...it, mat: to } : it));
      if (m.live && m.live.drop && m.live.drop.mat === v) m.live = { ...m.live, drop: { ...m.live.drop, mat: to } };
      for (const f of list0(m.fx)) if (f && f.mat === v) f.mat = to;
    } });
  }
}
function campPlaces(meta, out) {
  for (const c of list0(meta.cues)) if (c && c.data && typeof c.data.play === 'string' && c.data.play) out.push({ ref: plain(c.data.play), camp: true, where: `Cue ${c.name}: sound`, put: (np) => { c.data.play = np; } });
  for (const s of list0(meta.handoutSpreads)) for (const it of list0(s && s.items)) if (it && typeof it.key === 'string' && it.key) out.push({ ref: byKey(it.key), camp: true, where: `Spread ${s.name}`, put: (np, r) => { it.key = r.rel || np; } });
  const S = meta.screens || {};
  for (const [k, what] of [['title', 'Title'], ['brk', 'Break'], ['blackout', 'Blackout']]) { const p = S[k] && S[k].pic; if (p && typeof p === 'object' && (p.path || p.rel)) out.push({ ref: p, where: `${what} screen` }); }
  const cov = meta.coverPick; if (cov && (cov.path || cov.rel) && !drawnPic(cov)) out.push({ ref: cov, where: 'Cover picture' });
}

// every media reference in the open campaign, with where it is used
function refs(store) {
  const c = store.cur;
  if (!c) return [];
  const out = [];
  for (const id of store.everyMapId ? store.everyMapId() : store.allMapIds()) { // (audit YA22: the world and regional maps too)
    const m = c.maps.get(id);
    if (!m) continue;
    if (m.bg && (m.bg.path || m.bg.rel) && !(m.os && m.bg.os)) out.push({ ref: m.bg, mapId: m.id, where: `${m.name}: background`, hydrate: true }); // (DR3: not the picture of a drawing: that is made again, there is nothing to find)
    if (m.ground && (m.ground.path || m.ground.rel)) out.push({ ref: m.ground, mapId: m.id, where: `${m.name}: ground`, hydrate: true }); // (9 Dec 2026)
    for (const l of m.layers) if (l.path || l.rel) out.push({ ref: l, mapId: m.id, where: `${m.name}: ${l.name || ROLE[l.role] || 'file'}${l.role && ROLE[l.role] ? ` (${ROLE[l.role]})` : ''}`, hydrate: true });
    for (const f of m.fx || []) if (f.file && (f.file.path || f.file.rel)) out.push({ ref: f.file, mapId: m.id, where: `${m.name}: ${f.file.name || 'sound'} (placed sound)`, hydrate: true }); // (Map sounds)
    for (const a of (m.spawn && m.spawn.list) || []) if (a.path || a.rel) out.push({ ref: a, mapId: m.id, where: `${m.name}: spawns in`, hydrate: true }); // (18 Dec 2026)
    for (const s of m.snaps || []) { // what a snapshot brings back
      const D = s.data || {};
      if (D.bg && (D.bg.path || D.bg.rel)) out.push({ ref: D.bg, mapId: m.id, where: `${m.name}: snapshot ${s.name} (picture)`, hydrate: true });
      for (const l of D.layers || []) if (l.path || l.rel) out.push({ ref: l, mapId: m.id, where: `${m.name}: snapshot ${s.name}`, hydrate: true });
      for (const f of D.fx || []) if (f.file && (f.file.path || f.file.rel)) out.push({ ref: f.file, mapId: m.id, where: `${m.name}: snapshot ${s.name} (placed sound)`, hydrate: true });
    }
    mapPlaces(m, out);
  }
  for (const ch of c.meta.chapters) {
    if (ch.ambience && (ch.ambience.path || ch.ambience.rel)) out.push({ ref: ch.ambience, where: `${ch.name}: ambience`, hydrate: true });
    if (ch.fight && (ch.fight.path || ch.fight.rel)) out.push({ ref: ch.fight, where: `${ch.name}: fight music`, hydrate: true });
    // 4.10.1: on a list only (a Ready list, the Tonight tray): a shortcut, not something a map shows
    for (const k of ['tokens', 'portraits', 'handouts', 'other']) for (const r of (ch.ready && ch.ready[k]) || []) if (r.path || r.rel) out.push({ ref: r, where: `${ch.name}: Ready (${{ tokens: 'Tokens', handouts: 'Handouts', portraits: 'Portraits' }[k] || 'other things'})`, list: true });
  }
  for (const t of c.meta.tray || []) if (t.path || t.rel) out.push({ ref: t, where: 'Tonight tray', list: true });
  for (const b of c.meta.partyBag || []) if (b.path || b.rel) out.push({ ref: b, where: 'Party bag', list: true }); // (the handouts the party has)
  // YR11: the Hotbar, the character cards, spell and screen effect sounds
  (c.meta.hotbar || []).forEach((it, i) => { if (it && HOT_FILES.includes(it.kind) && it.ref && (it.ref.path || it.ref.rel)) out.push({ ref: it.ref, where: `Hotbar slot ${i + 1}` }); });
  for (const [name, ch] of Object.entries(c.meta.characters || {})) {
    if (!ch) continue;
    for (const k of Object.keys(CARD)) { const r = ch[k]; if (r && typeof r === 'object' && (r.path || r.rel)) out.push({ ref: r, where: `${name}'s card: ${CARD[k]}` }); }
  }
  for (const [name, r] of Object.entries(c.meta.faces || {})) if (r && typeof r === 'object' && (r.path || r.rel)) out.push({ ref: r, where: `${name}'s card: portrait` });
  campPlaces(c.meta, out);
  const S = setts ? setts() : null;
  if (S) {
    // (known for "used in …" only: the remote strikes a button through by itself when its file is gone)
    for (const d of Object.values((S.remote && S.remote.decks) || {})) for (const it of list0(d && d.pages).flat()) if (it && HOT_FILES.includes(it.kind) && it.ref && (it.ref.path || it.ref.rel)) out.push({ ref: it.ref, where: 'a button of the Gamemaster remote', quiet: true });
    for (const [skin, p] of Object.entries(S.sfxMap || {})) {
      if (typeof p !== 'string' || !p) continue;
      const lab = (FXDATA && FXDATA.SKINS && FXDATA.SKINS[skin] && FXDATA.SKINS[skin].label) || skin;
      out.push({ ref: { path: p }, where: `Spell sound: ${lab}`, put: (np) => { S.sfxMap = { ...(S.sfxMap || {}), [skin]: np }; } });
    }
    for (const [id, p] of Object.entries(S.momentSounds || {})) {
      if (typeof p !== 'string' || !p || p === 'none') continue;
      const lab = (Moments && Moments.BY && Moments.BY[id] && Moments.BY[id].label) || id;
      out.push({ ref: { path: p }, where: `Screen effect sound: ${lab}`, put: (np) => { S.momentSounds = { ...(S.momentSounds || {}), [id]: np }; } });
    }
  }
  return out;
}
const keyOf = (ref) => ref.rel || ref.path;

function list(store) {
  const groups = new Map();
  // (Speed 4, WD4: a file many things point at was looked for on the disk once for each of them, on every return to
  // the window: now once a file)
  const seen = new Map();
  for (const r of refs(store)) {
    if (r.quiet) continue;
    const sk = `${r.ref.rel || ''}|${r.ref.path || ''}`;
    let s = seen.get(sk);
    if (!s) { const q = library.resolveRef(r.ref); s = { p: q, there: !!(q && fs.existsSync(q)) }; seen.set(sk, s); }
    const p = s.p;
    if (s.there) continue;
    const k = keyOf(r.ref);
    if (!groups.has(k)) groups.set(k, { key: k, file: path.basename(p || r.ref.rel || ''), path: p, uses: [], onlyLists: true });
    const g = groups.get(k);
    if (!g.uses.includes(r.where)) g.uses.push(r.where);
    if (!r.list) g.onlyLists = false; // (4.10.1: used on a map or as music, not only kept on a list)
  }
  const lib = groups.size ? library.listLibrary() : [];
  for (const g of groups.values()) {
    // the same file name somewhere else in the library (moved), else the same name with another extension
    const base = g.file.toLowerCase(); const stem = path.parse(g.file).name.toLowerCase();
    let hits = lib.filter((x) => path.basename(x.path).toLowerCase() === base);
    if (!hits.length) hits = lib.filter((x) => x.name.toLowerCase() === stem);
    g.suggest = hits.slice(0, 4).map((x) => ({ path: x.path, rel: x.rel }));
  }
  return [...groups.values()];
}

// point every use of a missing file at another file
function relink(store, key, newPath) {
  if (!newPath || !fs.existsSync(newPath)) return { ok: false, error: 'That file does not exist.' };
  // (YR39) a file outside the library is copied in first (into the folder the lost one was in), so the campaign
  // does not lose it again on another PC or a new USB letter
  const inCamp = (r) => /^(campaigns|\.cache)\//i.test(r); // (another campaign's own picture, or the cache's: a copy, as in importFiles)
  const at = library.toRef(newPath).rel;
  if (!at || inCamp(at)) {
    const k = String(key || '');
    const folder = k && !path.isAbsolute(k) && k.includes('/') && !inCamp(k) ? k.split('/').slice(0, -1).join('/') : null;
    const got = library.importFiles([newPath], { folder, cat: library.kindOf(newPath) === 'text' ? 'handouts' : undefined });
    if (got[0]) newPath = got[0].path;
  }
  const ref = library.toRef(newPath);
  const kind = library.kindOf(newPath);
  let n = 0; let sets = false;
  for (const r of refs(store)) {
    if (keyOf(r.ref) !== key) continue;
    if (r.quiet) { r.ref.path = ref.path; if (ref.rel) r.ref.rel = ref.rel; else delete r.ref.rel; sets = true; continue; } // (it follows, uncounted: it was not in the list)
    if (r.put) { r.put(ref.path, ref); if (r.mapId) store.touch(r.mapId); else if (r.camp) store.touch(); else sets = true; n++; continue; } // (YR11: a sound kept in the settings, by its path)
    r.ref.path = ref.path;
    if (ref.rel) r.ref.rel = ref.rel; else delete r.ref.rel;
    if (kind && r.ref.kind && r.ref.kind !== kind && (kind === 'image' || kind === 'video')) r.ref.kind = kind;
    if (r.hydrate) library.hydrate(r.ref);
    if (r.mapId) store.touch(r.mapId); else store.touch();
    n++;
  }
  if (sets && saveSetts) saveSetts();
  return { ok: n > 0, count: n };
}

// 4.10.1: take missing files off the Ready lists and the Tonight tray (they are only shortcuts there);
// keys: those files, or all that are missing. Files that are still there stay.
function forget(store, keys) {
  const c = store.cur;
  if (!c) return { ok: false, count: 0 };
  const want = keys && keys.length ? new Set(keys) : null;
  const gone = (r) => { const k = keyOf(r); if (want && !want.has(k)) return false; const p = library.resolveRef(r); return !(p && fs.existsSync(p)); };
  let n = 0;
  for (const ch of c.meta.chapters) {
    if (!ch.ready) continue;
    for (const k of ['tokens', 'portraits', 'handouts', 'other']) {
      const L = ch.ready[k] || [];
      const keep = L.filter((r) => !((r.path || r.rel) && gone(r)));
      n += L.length - keep.length;
      ch.ready[k] = keep;
    }
  }
  if (c.meta.tray) { const keep = c.meta.tray.filter((r) => !((r.path || r.rel) && gone(r))); n += c.meta.tray.length - keep.length; c.meta.tray = keep; }
  if (Array.isArray(c.meta.partyBag)) { const keep = c.meta.partyBag.filter((r) => !((r.path || r.rel) && gone(r))); n += c.meta.partyBag.length - keep.length; c.meta.partyBag = keep; } // (the Party bag)
  if (n) store.touch();
  return { ok: true, count: n };
}

module.exports = { list, relink, forget, refs, useSettings };
