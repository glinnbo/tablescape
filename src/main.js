'use strict';

const { app, BrowserWindow, ipcMain, screen, dialog, shell, Menu, powerSaveBlocker, clipboard, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL, fileURLToPath } = require('url');
const library = require('./library');
const MdText = require('./mdtext'); // (6 Dec 2026: text handouts)
const mapstate = require('./mapstate');
const Hearing = require('./renderer/hearing'); // (Map sounds, 1 Jan 2027)
const Geom = require('./renderer/geom'); // (4.1)
// (7 Dec 2026) the GM's own looks of a Wet floor: a name and the card's values (not Layout, which is the map's), twelve at most
const cleanWetLooks = (list) => (Array.isArray(list) ? list : []).map((l) => { const name = String((l && l.name) || '').replace(/\s+/g, ' ').trim().slice(0, 18); if (!name || !l.v || typeof l.v !== 'object') return null; const { lies, ...v } = mapstate.cleanLive({ wet: l.v }).wet; return { name, v }; })
  .filter(Boolean).filter((l, i, a) => a.findIndex((x) => x.name === l.name) === i).slice(0, 12);
const WallsImport = require('./walls-import');
const { CampaignStore, readJson, writeJson, hydrateMap } = require('./campaigns');
const applog = require('./applog');
const backups = require('./backups');
const missing = require('./missing');
const animCache = require('./anim-cache');
const ClearOut = require('./clear-out');
const Moments = require('./renderer/moments');
const SpotifyLink = require('./spotify');
const createRoomLights = require('./roomlights');
const createRemote = require('./remote');
const createLoopRecorder = require('./loop-record'); // (4 Dec 2026) Record a loop of the TV
const createPlayers = require('./players').create; // Prototype 1: the players move their tokens from their phones
const Transfer = require('./transfer');
const FXDATA = require('./renderer/fx-data');
const NETRUN = require('./renderer/netrun'); // (6 Dec 2026, Cyberpunk RED: the jack-in points' looks and sounds)
const SECD = require('./renderer/security-data'); // (8 Dec 2026, Cyberpunk RED: what a Control Node runs)
const PKG = require('../package.json');
const LABEL = PKG.releaseLabel || PKG.version; // "Alpha 1.0"
const ICON = path.join(__dirname, 'icon.png');

// Self-test runs fully isolated: its own settings, campaigns and library.
const TEST_DIR = process.env.TS_TEST_DIR ? path.resolve(process.env.TS_TEST_DIR) : null;
if (TEST_DIR) app.setPath('userData', path.join(TEST_DIR, 'userData'));
if (!TEST_DIR && !app.requestSingleInstanceLock()) app.exit(0);

const PRELOAD = path.join(__dirname, 'preload.js');
const PAGE = path.join(__dirname, 'renderer', 'index.html');
const SOUND_PAGE = path.join(__dirname, 'renderer', 'sound.html');
const DEMO_DIR = app.isPackaged ? path.join(process.resourcesPath, 'demo') : path.join(__dirname, '..', 'demo');
// Beta 3.1: the demo a new user finds: Glinn's campaign, made with scripts/make_demo_package.py from his export
// 4.0 (Glinn, 23 Dec 2026): and a small one for Cyberpunk RED, the milk alley and the towers (scripts/make_demo_extras.py).
// The cottage comes last: the newest campaign stands first on the home screen
const DEMO_PKGS = ['Demo Cyberpunk.tablescape', 'Demo.tablescape'].map((f) => path.join(DEMO_DIR, f)).filter((f) => fs.existsSync(f));
const PcLoad = require('./pc-load');
const MEM_GB = Math.round((require('os').totalmem() / 2 ** 30) * 10) / 10;
const CARD_W_IN = 3.370; // ISO/IEC 7810 ID-1 card (bank card), used for calibration

let gm = null;
let player = null;
let soundWin = null; // hidden, its own process: plays everything the table hears (sound-engine.js)
let playerOnDisplay = null;
let previewTimer = null;
let preview = { width: 320, fast: false }; // the picture of the TV on the GM's screen: bigger and quicker while the big preview is open
let hudSampleTimer = null;
const store = new CampaignStore();
// Beta 1: a save that failed is said on the GM screen (once a minute), not only in the log
let saveErrorAt = 0;
const saveWhy = (err) => (/ENOSPC/.test(String(err && err.code)) ? 'the disk is full' : /EPERM|EACCES|EBUSY/.test(String(err && err.code)) ? 'the folder is busy (OneDrive or antivirus)' : (err && err.message) || 'unknown reason'); // (YT4: a few plain words)
// J1 (open point): what the GM is told when the open campaign can't be closed because its changes don't save
const saveStuck = () => ({ ok: false, error: `The open campaign couldn't be saved (${saveWhy(store.lastError)}). It stays open so nothing is lost: free the folder or the disk, then try again.` });
// (YT4) the rail's Campaign button keeps a red mark until it saves again; tried again every 30 s (campaigns.js)
store.onSaveError = (err) => {
  broadcastGm();
  if (Date.now() - saveErrorAt < 60e3) return;
  saveErrorAt = Date.now();
  sendEvent({ kind: 'toast', text: `Not saved: ${saveWhy(err)}. Your changes are kept.`, level: 'error', ms: 15000, retry: true });
};
store.onSaveBack = () => { saveErrorAt = 0; broadcastGm(); sendEvent({ kind: 'toast', text: 'Saved again', ms: 2500 }); };
const trash = new Map(); // undo tokens for deleted campaigns
let settings = {
  playerDisplayId: null, diagonal: 43, ppi: null, lastCampaignId: null, demoCreated: false, migrated01: false, sfxOn: true, sfxVolume: 0.7, burstSeconds: 8, sfxMap: {},
  seats: 'both', // players on 'both' long sides of the TV, or on 'one'
  handout: { size: 1, pos: 0.5, log: true }, // Prototype 25: a handout's size (0.4 to 1) and where it lies along the TV (0 left end to 1 right end); "shown" lines in the session log
  talk: { size: 0.34, anchor: 'right', blur: 0.5 }, portraitMirror: {}, portraitSize: {}, portraitOffset: {}, portraitFx: {}, boardVolume: 0.8, weatherPresets: [], wetLooks: [], // (Prototype 12: path → its size in Talk, 1 = as the others; 13: its offset { x, y }, share of its width / height; Second Builder: its looks { bloodOn, blood, shadeOn, shade, hidden }) (bug hunt MA11, 30 Nov 2026: the last two sat behind this comment since Prototype 12, so neither default was there)
  players: {}, // Prototype 1: moving tokens by phone (players.js DEFAULTS fill the rest)
  hudScale: 1, // size of text and panels on the TV (round, countdowns, turn order, markers) — not of the map
  uiScale: 1, // 4.0.1: size of everything in the GM window (small laptop screens); the TV is not touched
  icons: 'own', // (22 Dec 2026) the icons on every screen and phone: 'own' (two-tone; the default) | 'plain' (the thin lines from before)
  corners: 'sharp', // Beta 3.68 (Glinn): the GM window's corners: 'sharp' (square, the big pieces with cut corners; the default) | 'round'
  roundPos: { x: 0.07, y: 0.07 }, roundSize: 1.4, roundBanner: true, // the round on the TV: where (near copy), how big, announced
  mapTransition: 'ink', // a new map on the table: 'ink' (an ink brush sweeps over), 'fade'; 4.4: 'smoke', 'parchment', 'embers'
  quality: 'high', // effects quality: 'high' | 'medium' | 'low' (fewer particles, lighter layers, still videos on the GM screen)
  gmAnim: 'still', // 2.3: animated assets on the GM screen: 'smooth' | 'light' (about 12 frames a second) | 'still'
  gmFx: 'still', // Prototype 19: effects, weather and flickering light on the GM screen: the same three
  animDraw: 'cpu', // 2.5: baked animations drawn by the graphics card ('gpu') or the processor ('cpu'). Beta 1: the processor, which stayed smooth with many animations where the graphics card stuttered
  tips: {}, tipsHidden: false, // first steps on the start screen: { tv, calib, sent } done
  soundOut: '', soundOutLabel: '', // where the ambience and music play ('' = the system's default output)
  fxOut: null, fxOutLabel: '', // where the effects play (soundboard, spells, thunder, countdown); null = with the ambience
  duck: true, // the ambience dips while a soundboard, spell or thunder sound plays
  fightAuto: true, // fight music starts with a fight (Initiative) and ends with it
  picture: {}, // per TV (tvKey): { brightness, contrast, gamma, saturation, warmth, black }
  tvPpi: {}, // (Glinn 25 Dec 2026) the calibration, per TV (tvKey): { ppi, w (its width then), win (the number in a table window) }; ppi above is the one number of before, until a TV takes it (calClaim)
  fpsWatch: true, // ask to lower the effects when the TV stutters
  spellGpu: true, // Second Builder (second-spell-warmup): spell areas drawn by the graphics card (off: the simple drawing)
  mapQuality: {}, // map id -> 'medium' | 'low': lower effects for that map (remembered when the TV stuttered on it)
  momentStars: ['earthquake', 'explosion', 'blood', 'gas'], // starred moments: on top, and on Shift + 1 to 9
  momentLook: {}, // I8: id → { str, col, len, vol }: a screen effect's Strength, Colour, Stays / Comes in, its sound's volume
  soundPads: {}, // I8: a Soundboard pad (its folder and name without the number) → { loop, vol, hidden, star }
  momentSounds: {}, // moment id -> a sound file, or 'none' (else a matching sound from Audio/SFX, or the built-in one)
  // Spotify as a remote: moods (Tablescape's own little playlists), the device it plays on, how loud,
  // how the ambience dips under it, fade seconds
  spotify: { moods: [], device: '', deviceName: '', volume: null, duck: 0.4, fade: 2 },
  // 4.10: Options → Tokens (tokenLook() below): picture size per 5e size, the GM's toolbar and selection ring,
  // the name tags, numbers, turn glow and shadows on the TV, snapping to the grid
  tokens: {},
};
const TOKEN_PIC = { tiny: 1.2, medium: 1.3, large: 1.15, huge: 1.1, garg: 1.05 }; // (the same as Geom.PIC_DEFAULT)
function tokenLook(t = settings.tokens || {}) {
  const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, Number(v))) : d);
  const pic = {};
  for (const [k, d] of Object.entries(TOKEN_PIC)) pic[k] = Math.round(num((t.pic || {})[k], 0.5, 2, d) * 100) / 100;
  return {
    pic,
    card: ['compact', 'floating', 'docked'].includes(t.card) ? t.card : 'compact',
    ring: t.ring === 'glow' ? 'glow' : 'thin',
    tagSize: Math.round(num(t.tagSize, 0.5, 2.5, 1) * 100) / 100,
    numbers: t.numbers !== false, turnGlow: t.turnGlow !== false, shadow: !!t.shadow, snap: t.snap !== false,
    conds: t.conds !== false, // D3: a token's conditions show as small animations on it (TV and GM screen)
    // (Glinn, 12 Dec 2026) the players' phones: every token passes through every token (off: in a fight players through
    // players), and the diagonal rule of their moves (null: the ruleset's; the ruler keeps its own)
    pass: !!t.pass, diag: ['dmg', 'one'].includes(t.diag) ? t.diag : null,
    sheet: sheetLines(t.sheet), // Beta 3.68: the lines of a picked token's sheet, for players and for NPCs (name and More always)
  };
}
// Beta 3.68 (Glinn): the token sheet's lines. As it comes: conditions, sight and light (an NPC: the light it carries)
const SHEET_LINES = ['hp', 'ac', 'init', 'conds', 'sight', 'move', 'quick'];
const SHEET_DEFAULT = { pc: ['conds', 'sight'], npc: ['conds', 'sight'] };
function sheetLines(s) {
  const one = (v, d, no) => (Array.isArray(v) ? SHEET_LINES.filter((k) => v.includes(k) && !no.includes(k)) : d.slice());
  return { pc: one(s && s.pc, SHEET_DEFAULT.pc, []), npc: one(s && s.npc, SHEET_DEFAULT.npc, ['move']) };
}

// Beta 3.18: what belongs to a campaign, not to Tablescape: how the table looks (Looks), the turn order and the round
// on the TV, where the players sit and the phones' rules, the tokens as the players see them, the remote's own buttons.
// They are kept in the campaign (meta.table) and travel with it; while it is open they are in `settings`, so all that
// reads settings stays as it was. A campaign without them takes what is set now: the one played last.
const CAMP_KEYS = ['tableStyle', 'looks', 'mapTransition', 'initShow', 'initCount', 'initFoes', 'roundMode', 'roundBanner', 'seats', 'rules']; // (5 Dec 2026: rules, the ruleset the campaign plays by)
const CAMP_TOKENS = ['tagSize', 'numbers', 'turnGlow', 'shadow', 'conds', 'pass', 'diag']; // (audit YM31: passing through and diagonals belong to the campaign too)
const CAMP_PHONES = ['on', 'pace', 'rest', 'pings', 'eyes', 'speed', 'trace'];
let campTableOf = null; // the campaign whose values are in settings now (none: nothing is written back)
const jcopy = (v) => JSON.parse(JSON.stringify(v));
function campTableNow() {
  const t = {};
  for (const k of CAMP_KEYS) if (settings[k] !== undefined && settings[k] !== null) t[k] = jcopy(settings[k]);
  const tk = tokenLook();
  t.tokens = Object.fromEntries(CAMP_TOKENS.map((k) => [k, tk[k]]));
  const pl = settings.players || {};
  t.phones = Object.fromEntries(CAMP_PHONES.filter((k) => pl[k] !== undefined).map((k) => [k, pl[k]]));
  const d = settings.remote && settings.remote.decks;
  if (d && d.phone && d.tablet) t.deck = { phone: jcopy(d.phone.pages || []), tablet: jcopy(d.tablet.pages || []) };
  return t;
}
// from a file (perhaps someone else's): only what Tablescape knows
function campTableClean(t) {
  const o = {};
  if (TABLE_STYLES[t.tableStyle]) o.tableStyle = t.tableStyle;
  if (t.looks && typeof t.looks === 'object') { o.looks = {}; for (const k of LOOK_PARTS) { const v = t.looks[k]; if (TABLE_STYLES[v] || v === 'style' || (k === 'map' && v === 'fade')) o.looks[k] = v; } }
  if (TRANSITIONS.includes(t.mapTransition)) o.mapTransition = t.mapTransition;
  if (typeof t.initShow === 'boolean') o.initShow = t.initShow;
  if ([0, 2, 3, 4, 6].includes(t.initCount)) o.initCount = t.initCount;
  if (t.initFoes === 'enemy' || t.initFoes === 'names') o.initFoes = t.initFoes;
  if (ROUND_MODES.includes(t.roundMode)) o.roundMode = t.roundMode;
  if (typeof t.roundBanner === 'boolean') o.roundBanner = t.roundBanner;
  if (t.seats === 'one' || t.seats === 'both') o.seats = t.seats;
  if (FXDATA.RULES[t.rules]) o.rules = t.rules;
  const ph = t.phones && typeof t.phones === 'object' ? t.phones : null;
  if (ph) {
    o.phones = {};
    for (const k of ['on', 'pings', 'eyes', 'trace']) if (typeof ph[k] === 'boolean') o.phones[k] = ph[k];
    if (['free', 'paused', 'group'].includes(ph.pace)) o.phones.pace = ph.pace;
    if (Number.isFinite(ph.rest)) o.phones.rest = Math.min(60, Math.max(0, Math.round(ph.rest)));
    if (Number.isFinite(ph.speed)) o.phones.speed = Math.min(120, Math.max(5, Math.round(ph.speed / 5) * 5));
  }
  return o;
}
function campTableApply(c) {
  campTableOf = null;
  if (!c) return;
  const t = c.meta.table;
  if (!t || typeof t !== 'object' || Array.isArray(t)) { c.meta.table = campTableNow(); store.touch(); campTableOf = c.meta.id; return; }
  const o = campTableClean(t);
  for (const k of CAMP_KEYS) { if (k in o) settings[k] = o[k]; else delete settings[k]; }
  FXDATA.setRules(settings.rules); // (audit 25 Dec 2026: the undo steps' words stayed those of the campaign open before, "Spell area" in Cyberpunk RED)
  if (t.tokens && typeof t.tokens === 'object') settings.tokens = tokenLook({ ...tokenLook(), ...Object.fromEntries(CAMP_TOKENS.filter((k) => k in t.tokens).map((k) => [k, t.tokens[k]])) });
  if (o.phones) {
    if (!settings.players || typeof settings.players !== 'object') settings.players = {};
    for (const k of CAMP_PHONES) { if (k in o.phones) settings.players[k] = o.phones[k]; else delete settings.players[k]; }
  }
  const d = settings.remote && settings.remote.decks;
  if (d && t.deck && typeof t.deck === 'object') for (const w of ['phone', 'tablet']) if (Array.isArray(t.deck[w]) && d[w]) d[w] = deckFix({ ...d[w], pages: t.deck[w] });
  campTableOf = c.meta.id;
}
// a change to one of them while a campaign is open goes into the campaign too (saveSettings calls this)
function campTableKeep() {
  const c = store.cur;
  if (!c || campTableOf !== c.meta.id) return;
  const t = campTableNow();
  if (JSON.stringify(t) === JSON.stringify(c.meta.table)) return;
  c.meta.table = t;
  store.touch();
}
// once (Beta 3.18): every campaign gets the values set until now, so none looks different after the update
function campTablesOnce() {
  const t = campTableNow();
  let n = 0;
  for (const c of store.scan()) {
    if (c.broken || !c.meta || c.meta.table) continue;
    const file = path.join(c.dir, 'campaign.json');
    const meta = readJson(file);
    if (!meta || !meta.id || meta.table) continue;
    meta.table = t;
    writeJson(file, meta);
    n++;
  }
  return n;
}

const state = {
  update: { status: 'off' }, // Prototype 20: updates from GitHub (setupUpdates)
  screen: 'home', // 'home' | 'campaign' (the campaign's page) | 'play'
  session: null, // a session started from the campaign page: { started }
  title: null, // the session's title screen on the TV: { id, title, sub, pic }; it gives way to the first map sent
  editMapId: null,
  liveMapId: null,
  atlas: null, // Beta 3.11: a world or regional map on the TV, over the battlemap: { id, at, note: { id, at } | null (a place's note shown), via: (Beta 3.13) { dir: 'in' | 'out', x, y, at } | null: how the TV travels there from the map before }
  atlasEdit: null, // Beta 3.12: the atlas map the Map table (the Cartographer's window) works on; never the map being edited
  blackout: false,
  blackoutPreview: false, // the blackout is only the campaign page trying it out
  floorPending: null, // (batch 2) a floor up / down pressed during a move: it runs when the move has ended
  floorMove: null, // (Floors) the last change of floor: from, to, up or down, the floor below's look
  floorGlide: null, // (Floors, first try) the floor gone to with up or down: the TV glides to it, no cover
  quickSend: null, // (audit YO19) the map sent with a quick fade instead of the map cover (Shift+T, the Undo of a send)
  tvLoading: null, // (audit YO7) the map the TV is still loading, should it take a while: the GM's status says so
  calibrating: false,
  // countdown on the TV: { id, mode: 'normal' | 'dramatic', total (s), endsAt (ms) or null while paused, left (ms, paused), label, sound }
  timer: null,
  talk: null, // { id, cast: [{ path, url, name, alpha }] } NPC portraits rising out of an ink band
  show: null, // Beta 3.2: tokens shown to the table (showNext, table-show.js)
  handouts: [], // Prototype 26: [{ path, url, name, t }] shown large over a blurred map, several at once
  join: null, // Prototype 1: the players' QR code on the TV: { svg, url, until }
  calib: false, // Prototype 2: the TV's top edge glows while a phone finds its seat
  brk: null, // break screen: { endsAt, total }
  init: null, // initiative: { mapId, running, turn, show, entries, groups, dropped } (see initInfo)
  hudSampleUntil: 0, // while the GM changes the HUD size, the TV shows a sample
  quiet: false, // all table sound faded out (the Quiet button under the table preview)
  fightNow: false, // fight music started by hand (Sound → Fight music → Play now)
  chMuted: {}, // YL20: chapter id → true: its ambience is silenced for this session (not saved)
  testPicture: false, // Options → Picture: on the TV, false | 'pattern' (grey steps, colours) | 'reference' (a picture with real maps)
  moments: [], // screen moments playing on the TV: { key, id, seed, x, y, mapId, t0, dur, stop, o } (moments.js; o: its look, I8)
  board: [], // I8: Soundboard sounds playing: { key, path, t0, loop } (a once sound leaves by itself: the GM knows its length)
  dice: null, // a roll on the TV (dice-fx.js): { id, kind: 'dice' | 'wheel' | 'death', t0, dur, ... }
  diceLog: [], // this session's rolls, newest first (the Dice panel)
};

const userFile = (name) => path.join(app.getPath('userData'), name);
// only where the library is, in a small file of its own: for the day the settings file is damaged (see startApp)
let rootKept;
function keepRoot() {
  if (rootKept === (settings.libraryRoot || null)) return;
  rootKept = settings.libraryRoot || null;
  try { fs.writeFileSync(userFile('library.json'), JSON.stringify({ root: rootKept })); } catch {}
}
function saveSettings() {
  try { campTableKeep(); } catch (err) { console.error('campaign settings', err); } // (Beta 3.18)
  writeJson(userFile('settings.json'), settings, 1);
  keepRoot();
}
missing.useSettings(() => settings, () => saveSettings()); // (YR11: spell and screen effect sounds are uses too)
let sizeSaveT = null; // (Prototype 12: Talk sizes, saved once the slider rests)

// 4.11.3: how videos (an animated map, overlays) reach the screen on Windows. Chromium hands a playing video to the
// graphics card's own overlay plane (Windows MPO); with things lying over the video (Talk's portraits and ink) some
// cards and TVs then flicker in black bars. Read before the app starts, so a change needs a restart.
//   'noOverlay' (default): videos are drawn with the rest of the picture; 'normal': the overlay; 'noDcomp': no
//   DirectComposition at all (the last resort)
const VIDEO_PATHS = ['noOverlay', 'normal', 'noDcomp'];
const VIDEO_PATH_NOW = (() => {
  let v = 'noOverlay';
  try { const s = JSON.parse(fs.readFileSync(userFile('settings.json'), 'utf8')); if (VIDEO_PATHS.includes(s.videoPath)) v = s.videoPath; } catch {}
  if (process.platform === 'win32') {
    if (v === 'noOverlay') app.commandLine.appendSwitch('disable_direct_composition_video_overlays', '1');
    if (v === 'noDcomp') app.commandLine.appendSwitch('disable-direct-composition');
  }
  return v;
})();

// =====================================================================
// Displays and physical size
// =====================================================================
function gmDisplay() { return gm ? screen.getDisplayMatching(gm.getBounds()) : screen.getPrimaryDisplay(); }
function targetDisplay() {
  // the self-test: the TV is a window on the GM's screen, as on a test machine with one screen (createGm: a second
  // screen where there is one) (TS_TV_SCREEN=1: on another screen, as in play)
  if (TEST_DIR && process.env.TS_TV_SCREEN !== '1') return gmDisplay();
  const all = screen.getAllDisplays();
  const chosen = all.find((d) => d.id === settings.playerDisplayId);
  if (chosen) return chosen;
  const g = gmDisplay();
  return all.find((d) => d.id !== g.id) || g;
}
function isWindowed(d) { return d.id === gmDisplay().id; }
// (YV20) where the GM screen opens: the screen it was on last (remembered by name and size, as a TV is), never the
// chosen TV; with no memory, not the TV and, among several screens, not the largest (that is likely the TV)
const screenKeyOf = (d) => `${d.label || 'Display'}|${d.size.width}x${d.size.height}`;
function gmStartDisplay() {
  const all = screen.getAllDisplays();
  if (all.length < 2) return null;
  const tv = all.find((d) => d.id === settings.playerDisplayId);
  const free = all.filter((d) => d !== tv);
  if (!free.length) return null;
  const kept = settings.gmScreen && free.find((d) => screenKeyOf(d) === settings.gmScreen);
  if (kept) return kept;
  const prim = screen.getPrimaryDisplay();
  if (tv) return free.find((d) => d.id === prim.id) || free[0];
  const area = (d) => d.size.width * d.size.height;
  const biggest = Math.max(...all.map(area));
  return free.find((d) => d.id === prim.id && area(d) < biggest) || free.find((d) => area(d) < biggest) || null;
}

// a TV is remembered by its name and size (its picture settings go with it)
const tvKeyOf = (d, windowed) => (windowed ? 'window' : `${d.label || 'Display'}|${d.size.width}x${d.size.height}`);
// (Glinn 25 Dec 2026) the calibration belongs to a TV. The same TV at another resolution (or Windows scaling) is as wide as
// before, so its number grows with the width; a TV not calibrated yet goes by its diagonal
const calKeys = (d) => Object.keys(settings.tvPpi || {}).filter((k) => k === tvKeyOf(d, false) || (d.label && k.slice(0, k.lastIndexOf('|')) === d.label));
function calOf(d, windowed) {
  const keys = calKeys(d); const key = tvKeyOf(d, false);
  const c = keys.length ? settings.tvPpi[keys.includes(key) ? key : keys[keys.length - 1]] : null; // (the last one set)
  if (!c || !(c.ppi > 0) || !(c.w > 0)) return settings.ppi || null;
  return windowed ? c.win || c.ppi * (1920 / c.w) : c.ppi * (d.size.width / c.w); // (a table window shows its display's whole table, smaller)
}
let calWas = null; // what "Use the diagonal" took, for its Undo
function calSet(ppi) {
  const { d, windowed } = tableAt(); const key = tvKeyOf(d, false);
  const all = { ...(settings.tvPpi || {}) };
  if (!ppi) {
    if (calOf(d, windowed)) calWas = { tvPpi: Object.fromEntries(calKeys(d).map((k) => [k, all[k]])), ppi: settings.ppi };
    for (const k of calKeys(d)) delete all[k];
    settings.ppi = null;
  } else {
    delete all[key]; // (the one set last stands last)
    all[key] = { ppi, w: d.size.width };
    if (windowed) { // measured in the window: what an inch is on the display itself, and the window's own number
      const b = player && !player.isDestroyed() ? player.getContentBounds() : tableWinBounds(d);
      all[key] = { ppi: Math.max(5, ppi * Math.min(b.width / 1920, b.height / 1080)), w: d.size.width, win: ppi };
    } else settings.ppi = null;
  }
  settings.tvPpi = all;
}
// the one number of before belongs to the TV the table opens on next; a table in a window leaves it for the TV
function calClaim(d) {
  if (!settings.ppi) return;
  if (!calKeys(d).length) settings.tvPpi = { ...(settings.tvPpi || {}), [tvKeyOf(d, false)]: { ppi: settings.ppi, w: d.size.width } };
  settings.ppi = null;
  saveSettings();
}
// the display the table is on, or would open on
function tableAt() {
  // (audit 25 Dec 2026: an open table is where it is. With the GM window on the TV's screen too, dragged there or put
  // there by Windows when the GM's own monitor goes off, the TV was taken for a window of 1920 x 1080: a calibrated map
  // jumped in size and the TV's picture settings fell away)
  const on = player && !player.isDestroyed() ? screen.getAllDisplays().find((x) => x.id === playerOnDisplay) : null;
  const d = on || targetDisplay();
  return { d, windowed: on ? playerWindowed : isWindowed(d) };
}
function view() {
  const { d, windowed } = tableAt();
  const world = windowed ? { w: 1920, h: 1080 } : { w: d.size.width, h: d.size.height };
  const cal = calOf(d, windowed);
  const ppi = cal || Math.hypot(world.w, world.h) / Math.max(1, settings.diagonal);
  const g = gmDisplay();
  return {
    world,
    ppi,
    inches: { w: world.w / ppi, h: world.h / ppi },
    diagonal: settings.diagonal,
    calibrated: !!cal,
    windowed,
    playerOpen: !!player,
    playerDisplayId: d.id,
    tvKey: tvKeyOf(d, windowed),
    hz: Math.round(d.displayFrequency || 60) || 60, // the TV's refresh rate (frames a second it can show)
    dpr: d.scaleFactor || 1, // screen pixels per window pixel (a 4K TV at 200 %: 2)
    memGB: MEM_GB, // Beta 1: the computer's memory, for the windows' ceiling on kept animation frames (anim.js)
    displays: screen.getAllDisplays().map((x, i) => ({
      id: x.id,
      name: `${x.label || `Display ${i + 1}`} (${x.size.width}×${x.size.height})${x.id === g.id ? ' – this screen' : ''}`,
    })),
    libraryRoot: library.root,
  };
}

// =====================================================================
// State broadcasting
// =====================================================================
const fogRev = new Map();
const fogSent = new WeakMap(); // window -> Map(mapId -> rev)
const bumpFog = (id) => fogRev.set(id, (fogRev.get(id) || 0) + 1);

// Speed 3 (WC8): a number that is new whenever a map's drawing is another one. The things and doors of a drawing are
// never changed in place (mapstate: an undo step shares them), so comparing them one by one, as pointers, tells. The
// Draw tool turned the whole drawing into text on every state of the app, a token let go and a slider included, to
// see whether its picture was still the right one: now only when this number is new.
const osSeen = new WeakMap(); let osRevNext = 1;
function osRevOf(map) {
  const os = map.os; if (!os || !Array.isArray(os.items) || !Array.isArray(os.doors)) return 0;
  let e = osSeen.get(map);
  const rest = `${os.sun}|${os.shadowLen}|${os.shadowAll}|${os.sight}|${os.shadows}|${os.v}|${os.turn ? `${os.turn.q},${os.turn.x},${os.turn.y}` : ''}`; // (turn: a drawing of things that lie the same after a turn, a round pillar say, is another one all the same)
  const same = e && e.rest === rest && e.items.length === os.items.length && e.doors.length === os.doors.length && os.items.every((x, i) => x === e.items[i]) && os.doors.every((x, i) => x === e.doors[i]);
  if (!same) { e = { rev: osRevNext++, rest, items: os.items.slice(), doors: os.doors.slice() }; osSeen.set(map, e); }
  return e.rev;
}
// Fog can be large; only resend it to a window when it changed.
// Speed 9 (WI4): a drawn map's picture came with the list of every drawn thing it shows, so the TV can ink the ones
// it does not show yet. The list went out with every state (5000 names: about 60 KB each time) and was cut at 5000,
// so on a larger drawing the things past that were inked on the table and stayed. The windows now get the other,
// short list: the things of the drawing the picture does not show yet (bg.osNew; mostly none, or the one just drawn).
// Worked out once per picture and drawing.
const osNewKept = new WeakMap(); // the picture's list -> { rev, osNew }
function bgForWindow(map) {
  const { osIds, ...b } = map.bg;
  const rev = map.os ? osRevOf(map) : 0;
  let k = osNewKept.get(osIds);
  if (!k || k.rev !== rev) {
    const had = new Set(osIds);
    k = { rev, osNew: map.os ? [...map.os.items, ...map.os.doors].filter((x) => !had.has(x.id)).map((x) => x.id) : [] };
    osNewKept.set(osIds, k);
  }
  return { ...b, osNew: k.osNew };
}
function forWindow(win, map) {
  if (!map) return null;
  if (!fogSent.has(win)) fogSent.set(win, new Map());
  const sent = fogSent.get(win);
  const rev = fogRev.get(map.id) || 0;
  const { snaps, ...m } = map; // the windows draw the map; its snapshots go to the GM in the campaign summary
  if (map.os) m.osRev = osRevOf(map);
  m.layers = dressToks(map, m.layers); // (11 Dec 2026: a player token in its fight picture while the fight runs)
  if (m.bg && m.bg.osIds) m.bg = bgForWindow(map);
  if (sent.get(map.id) === rev) { const { fog, ...rest } = m; return { ...rest, fogOn: !!fog.enabled }; } // on or off travels without the fog
  sent.set(map.id, rev);
  return m;
}

// Prototype 25: the Handouts tool. The ones shown this session are kept at hand, and the session log gets a line for
// each. Prototype 26: several at once; each handout remembers how it lies (settings.handoutLayout, by its place in the
// library): a copy for each long side or one copy placed freely, its size and turn. What the players' phones may look
// at is the Party bag (below; before it a handout was marked for the phones one by one, meta.handoutShare).
function handoutPrefs() {
  const h = settings.handout || {};
  return { size: Math.min(1, Math.max(0.4, Number(h.size) || 1)), pos: Number.isFinite(Number(h.pos)) ? Math.min(1, Math.max(0, Number(h.pos))) : 0.5, log: h.log !== false };
}
const hoKey = (p) => { const r = library.toRef(p) || {}; return r.rel || String(p || ''); };
const unit = (v, d) => (Number.isFinite(Number(v)) ? Math.min(1, Math.max(0, Number(v))) : d);
// Beta 3.6: how a handout lies on the table: { x, y, size, rot }. x, y: its middle, from the TV's top left (0 to 1);
// size: its longer side as a part of the TV's short side (so turning it never changes its size); rot: any angle.
// One copy each (the copy for the other long side is gone: turn it to whoever should read it). A handout shown for
// the first time is tossed into the middle, a little off and tilted, like a paper thrown on a table; from then on it
// remembers how it lay (settings.handoutLayout, by its place in the library; v: 2 marks this kind of layout, older
// ones are tossed anew). Up to HO_MAX lie there at once; the one touched last lies on top (the list's order).
const HO_MAX = 10; const HO_SIZE = [0.12, 6]; const HO_SIZE_NEW = 0.7; // (Beta 3.7: up to 6: far bigger than the TV, to look closely at a part of it)
// its middle may lie outside the TV (a big one moved so that one corner of it shows)
const hoPos = (v, d) => (Number.isFinite(Number(v)) ? Math.min(4, Math.max(-3, Number(v))) : d);
const hoSize = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.min(HO_SIZE[1], Math.max(HO_SIZE[0], Number(v))) : d);
const hoRot = (v) => (Number.isFinite(Number(v)) ? Math.round(((((Number(v) % 360) + 360) % 360)) * 10) / 10 % 360 : 0);
function hoStored(p) { const L = (settings.handoutLayout || {})[hoKey(p)]; return L && L.v === 2 && Number.isFinite(Number(L.x)) ? L : null; }
function hoToss() {
  const j = (by) => (Math.random() * 2 - 1) * by;
  return { v: 2, x: unit(0.5 + j(0.06), 0.5), y: unit(0.5 + j(0.07), 0.5), size: HO_SIZE_NEW, rot: hoRot(j(7)) };
}
// (22 Dec 2026, Glinn: "so multiple ones are quick and easy to show") a click adds a sheet to those that lie there: it gets
// the place farthest from them, not the middle once more. kept: one that remembers its place moves only when it would
// cover another of about its size (a small note laid on a map stays on it)
function hoFree(lay, kept = false) {
  const W = 16 / 9; const others = (state.handouts || []).map((h) => hoLayout(h.path));
  const gap = (x, y) => others.reduce((m, o) => Math.min(m, Math.hypot((o.x - x) * W, o.y - y)), Infinity);
  if (!others.length) return lay;
  if (kept && !others.some((o) => { const k = o.size / lay.size; return k > 0.6 && k < 1.6 && Math.hypot((o.x - lay.x) * W, o.y - lay.y) < 0.2; })) return lay;
  let best = null;
  for (const x of [0.5, 0.2, 0.8, 0.35, 0.65]) for (const y of [0.5, 0.36, 0.64]) { const g = gap(x, y); if (!best || g > best.g + 0.02) best = { x, y, g }; }
  const j = () => (Math.random() * 2 - 1) * 0.02;
  return { ...lay, x: best.x + j(), y: best.y + j() };
}
function hoLayout(p) {
  const L = hoStored(p) || { x: 0.5, y: 0.5, size: HO_SIZE_NEW, rot: 0 };
  return { x: hoPos(L.x, 0.5), y: hoPos(L.y, 0.5), size: hoSize(L.size, HO_SIZE_NEW), rot: hoRot(L.rot) };
}
// YK6: keep what lies on the table (and where) before it is swept away; true when there was something to keep
function hoSnap(keep) {
  const list = (state.handouts || []).filter((h) => !keep || h.path !== keep);
  if (!list.length) { hoUndo = null; return false; }
  hoUndo = { list: JSON.parse(JSON.stringify(state.handouts)), lay: state.handouts.map((h) => [h.path, hoLayout(h.path)]) };
  return true;
}
function hoKeep(p, lay, save = true) {
  const all = settings.handoutLayout || {};
  all[hoKey(p)] = { v: 2, x: hoPos(lay.x, 0.5), y: hoPos(lay.y, 0.5), size: hoSize(lay.size, HO_SIZE_NEW), rot: hoRot(lay.rot) };
  const keys = Object.keys(all);
  if (keys.length > 400) for (const old of keys.slice(0, keys.length - 400)) delete all[old];
  settings.handoutLayout = all;
  if (save) saveSettings();
}
const handoutsInfo = () => (state.handouts || []).map((h) => ({ ...h, ...hoLayout(h.path), ...(hoIsText(h.path) ? { kind: 'text', look: hoLook(h.path), zoom: hoZoom(h.path), page: h.page || 0, text: (({ html, title }) => ({ html: html || '', title: title || '' }))(hoText(h.path)) } : {}) }));
// saved arrangements of several handouts (meta.handoutSpreads: [{ id, name, items: [{ key, x, y, size, rot }] }])
const hoSpreads = () => (store.cur ? (store.cur.meta.handoutSpreads || []) : []);
const hoPathOf = (key) => (path.isAbsolute(key) ? key : path.join(library.root, ...String(key).split('/')));
// (the newest one alone, as before Prototype 26: for what still reads one handout)
function handoutInfo() { const l = handoutsInfo(); return l.length ? { ...handoutPrefs(), ...l[l.length - 1] } : null; }
const hoShown = (p) => (state.handouts || []).some((h) => h.path === p);
// A text handout (6 Dec 2026, Glinn): a .md or .txt file of the library's Handouts, shown as text in one of four looks
// (holo: a hologram standing over the table, the default; up: a datapad, one column; wide: a datapad, two columns;
// nomad, 7 Dec 2026: a scavenger's pad, a green terminal). The
// look is kept per handout like its layout (settings.handoutLook, by its place in the library). Only the rendered text
// (mdtext.js: safe, its title is its first heading), its look and its page go to the TV and the phones: never the
// file's name or path (the TV knows it by a key that says nothing, hoTv). The GM turns the pages (handout.page).
const HO_LOOKS = ['holo', 'up', 'wide', 'nomad'];
const hoIsText = (p) => library.kindOf(p) === 'text';
const hoLook = (p) => { const v = (settings.handoutLook || {})[hoKey(p)]; return HO_LOOKS.includes(v) ? v : 'holo'; };
const hoZoom = (p) => { const v = Number((settings.handoutZoom || {})[hoKey(p)]); return v > 0 ? v : null; }; // (22 Dec 2026) the text's size: none, by itself (md-handout.js)
const hoTextMemo = new Map(); // path → { sig, size, rev, html, title }
function hoText(p) {
  let st = null;
  try { st = fs.statSync(p); } catch { return { error: 'The text is no longer in the library' }; }
  if (st.size > MdText.MAX_BYTES) return { long: true, error: `That text is too long for a handout (${Math.round(st.size / 1024)} KB; 200 KB at most)` };
  const sig = `${st.size}|${st.mtimeMs}`;
  const kept = hoTextMemo.get(p);
  if (kept && kept.sig === sig) return kept;
  let raw = '';
  try { raw = fs.readFileSync(p, 'utf8'); } catch (err) { return { error: `The text could not be read: ${err.message}` }; }
  const T = MdText.render(raw, MdText.kindOf(p));
  const r = { sig, size: st.size, rev: createHash('sha1').update(`${T.title}|${T.html}`).digest('base64url').slice(0, 8), ...T }; // (rev: another one when the words change, for the phones)
  hoTextMemo.set(p, r);
  if (hoTextMemo.size > 40) hoTextMemo.delete(hoTextMemo.keys().next().value);
  return r;
}
// a text for the phones: as hoText; one that can't be read for a moment (the GM is saving it) stays as it was
function hoTextPhone(p) {
  const T = hoText(p);
  return T.error && !T.long ? hoTextMemo.get(p) || T : T;
}
// the TV's name for a handout: its path for a picture (whose address names the file anyway), a key for a text
const hoTv = (p) => (hoIsText(p) ? `t${createHash('sha1').update(`tv|${p}`).digest('base64url').slice(0, 14)}` : p);
// a text handout as the TV gets it: its key, the text, the look, the page, how it lies. Nothing else.
function hoForTv(h) {
  if (!hoIsText(h.path)) return h;
  const T = hoText(h.path);
  return { key: hoTv(h.path), text: { html: T.html || '', title: T.title || '' }, look: hoLook(h.path), zoom: hoZoom(h.path), page: h.page || 0, t: h.t, x: h.x, y: h.y, size: h.size, rot: h.rot };
}
const handoutsTv = () => handoutsInfo().map(hoForTv);
function handoutInfoTv() { const l = handoutsTv(); return l.length ? { ...handoutPrefs(), ...l[l.length - 1] } : null; }
// The Party bag (Glinn, 29 Nov 2026): the handouts the party has. One per campaign, kept across sessions and chapters
// (meta.partyBag: [{ path, rel, name, to: 'all' | [names], at, ch }], newest first). Its entries are kept like those of
// a Ready list, so a renamed or moved file keeps its entry (followFile) and an export carries the pictures. Things get
// in by hand only. It is what the players' phones show: the party's things on every phone, a character's only on that
// player's phone. Before it a handout was marked for the phones one by one (meta.handoutShare): each of those becomes
// a bag entry with the same "to", once, so nothing changes for the players.
const BAG_MAX = 300;
const bagKey = (x) => (x && (x.rel || x.path)) || '';
function migrateBag(c) {
  const old = c && c.meta && c.meta.handoutShare;
  if (!old || typeof old !== 'object') return;
  const bag = Array.isArray(c.meta.partyBag) ? c.meta.partyBag : [];
  const add = Object.entries(old).map(([k, v]) => {
    const ref = library.toRef(hoPathOf(k));
    return { path: ref.path, rel: ref.rel || null, name: ref.name, to: v && Array.isArray(v.to) && v.to.length ? v.to.map(String) : 'all', at: Number(v && v.sent) || Date.now(), ch: null };
  }).filter((x) => !bag.some((b) => bagKey(b) === bagKey(x)));
  c.meta.partyBag = [...add, ...bag].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, BAG_MAX);
  delete c.meta.handoutShare;
  store.touch();
  applog.log.info(`party bag: ${add.length} handout(s) that were marked for the phones are in it now`);
}
const bagRaw = () => { const c = store.cur; if (!c) return []; migrateBag(c); return Array.isArray(c.meta.partyBag) ? c.meta.partyBag : []; };
const bagHas = (p) => { const k = hoKey(p); return bagRaw().some((x) => bagKey(x) === k); };
// for the GM screen: [{ path, name, to: 'all' | [names], at, ch, kind, missing }]
function bagInfo() {
  return bagRaw().map((x) => { const p = library.resolveKept(x); return { path: p, name: x.name || (p ? path.parse(p).name : ''), to: x.to === 'all' || !Array.isArray(x.to) ? 'all' : x.to, pname: x.pname || '', at: x.at || 0, ch: x.ch || null, kind: library.kindOf(p) || 'image', missing: !p || !library.there(p) }; });
}
// what one player's phone may look at: the party's things, and those of this player's character
function handoutsFor(dev) {
  const me = dev && dev.char;
  return bagInfo().filter((x) => !x.missing && (x.to === 'all' || (me && x.to.includes(me))))
    // (Beta 3.8: only the picture goes to the phone, under an address that says nothing; never the file's name, which
    // is the DM's own label and often a spoiler. mine: it is this character's own) (audit YM11: all of them, not the 60 newest)
    .map((x) => {
      // (audit YK11) pname: the name the GM gave it for the players (never the file's name); nothing when he gave none
      if (!hoIsText(x.path)) return { url: Remote ? Remote.faceUrl(x.path) : null, mine: x.to !== 'all', ...(x.pname ? { pname: x.pname } : {}) };
      // (6 Dec 2026) a text: its title and look, under an id that says nothing (no file's name)
      // (Glinn 25 Dec 2026: id is the address the phone fetches the text from, once, and again when rev is another one. The whole
      // text went out with every state, and its id was a new one with every correction: it closed on the phones and was New again)
      const T = hoTextPhone(x.path);
      return T.error ? null : { id: Remote ? Remote.textUrl(x.path) : null, rev: T.rev, text: { title: T.title }, look: hoLook(x.path), mine: x.to !== 'all', ...(x.pname ? { pname: x.pname } : {}) };
    }).filter(Boolean);
}
// the chapter of the map on the table (or the one being prepared): where a thing was found
const chapterNow = () => { const c = store.cur; if (!c) return null; const id = state.liveMapId || state.editMapId; return c.meta.chapters.find((ch) => (ch.maps || []).includes(id)) || null; };
// a line the app writes into the session log by itself (the switch "Write Handout shown into the log")
function logLine(what) {
  if (!handoutPrefs().log || !store.cur) return;
  const n = store.cur.meta.notes || {};
  const text = String(n.text || '');
  const line = `[${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}] ${what}`;
  if (text.split('\n').slice(-3).some((l) => l.endsWith(what))) return; // (again right away: one line)
  store.cur.meta.notes = { ...n, text: `${text}${text && !text.endsWith('\n') ? '\n' : ''}${line}\n`.slice(-500000), changed: Date.now() };
  store.touch();
}
// (audit YK12) a line that marks where an evening starts in the session log ('── 13 Dec 2026 ──'); Export writes from the last one
const NIGHT_MARK = /^── .+ ──$/;
function markEvening() {
  if (!store.cur) return;
  const n = store.cur.meta.notes || {};
  const text = String(n.text || '');
  const line = `── ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} ──`;
  const marks = text.split('\n').filter((l) => NIGHT_MARK.test(l));
  if (marks.length && marks[marks.length - 1] === line) return; // (started again the same evening: one line)
  store.cur.meta.notes = { ...n, text: `${text}${text && !text.endsWith('\n') ? '\n' : ''}${text ? '\n' : ''}${line}\n`.slice(-500000), changed: Date.now() };
  store.touch();
}
// tonight's part of the log: from the last evening's line (all of it when there is none)
function tonightOf(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  let i = lines.length - 1;
  while (i >= 0 && !NIGHT_MARK.test(lines[i])) i--;
  return (i < 0 ? lines : lines.slice(i)).join('\n');
}
function handoutShown(m) {
  state.handoutSeen = [{ path: m.path, name: m.name, kind: library.kindOf(m.path) || 'image' }, ...(state.handoutSeen || []).filter((x) => x.path !== m.path)].slice(0, 40); // (audit YK15: the whole evening, as Spoke today; was 12)
  logLine(`Handout shown: ${m.name}`);
}

function campaignSummary() {
  const c = store.cur;
  if (!c) return null;
  migrateTray(c); // (Prototype 26: a campaign saved with the old tray)
  return {
    id: c.meta.id,
    name: c.meta.name,
    opened: state.openedAt || 0, // changes with every opening (the GM screen checks for missing files then)
    folder: c.dir,
    // (YT7) maps and chapters deleted since the campaign was opened, newest first: the chapter menu brings them back
    deleted: [...[...c.deletedMaps].filter(([, d]) => d.chapterId && c.meta.chapters.some((x) => x.id === d.chapterId)).map(([id]) => ({ id, kind: 'map', name: (c.maps.get(id) || {}).name || 'Map' })),
      ...[...c.deletedChapters].map(([id, d]) => ({ id, kind: 'chapter', name: d.chapter.name }))].reverse().slice(0, 8),
    chapters: c.meta.chapters.map((ch) => ({
      id: ch.id,
      name: ch.name,
      ambience: ch.ambience ? { name: ch.ambience.name, volume: ch.ambience.volume, missing: !!ch.ambience.missing } : null,
      fight: ch.fight ? { name: ch.fight.name, volume: ch.fight.volume, missing: !!ch.fight.missing } : null,
      fightMood: ch.fightMood || null,
      ready: Object.fromEntries(READY_KINDS.map((k) => [k, readyOf(ch, k)])), // 2.2: what the GM wants at hand in this chapter (Prototype 26: anything from the library)
      maps: ch.maps.map((id) => {
        const m = c.maps.get(id);
        return { id, name: m.name, bgPath: m.bg ? m.bg.path : null, bgKind: m.bg ? m.bg.kind : null, missing: !!(m.bg && m.bg.missing), fog: m.fog.enabled, snaps: snapList(m), broken: !!m.broken, drawn: !!m.os, floor: floorInfo(id) };
      }),
    })),
    party: c.meta.party || [],
    away: (c.meta.away || []).filter((n) => (c.meta.party || []).includes(n)), // players not here today (not in Initiative)
    preview: state.screen !== 'play' ? campPreview(c.meta, c.dir, true) : null, // Beta 3.17: the home screen (not needed on the maps)
    coverPick: c.meta.coverPick ? { path: (mapPic(c.meta.coverPick) || {}).path || null, kind: c.meta.coverPick.kind || 'image', name: c.meta.coverPick.name || null } : null, // (Beta 3.18: Campaign settings on the maps too)
    lastSession: c.meta.lastSession || 0,
    session: state.session,
    notSaved: store.lastError ? saveWhy(store.lastError) : null, // (YT4: the red mark on the rail's Campaign button)
    screens: screensSummary(),
    cues: cueList().map(cueSummary),
    wheels: wheelList(),
    hotbar: hotbarInfo(c),
    foes: (c.meta.foes || []).slice(0, 40), // enemies the turn order remembers: { name, bonus, ac, hp }
    // the GM's notes for the session (Toolbox → Notes); dirty: changed since they were last exported
    notes: notesInfo(c),
    tray: [], // (Prototype 26: the tray became the chapter's Ready list)
  };
}

// a chapter's Ready list: library references, resolved. Prototype 26: one list per chapter for anything from the
// library, kept by kind (tokens, portraits, handouts, and "other" for assets, overlays, sounds …)
const READY_KINDS = ['tokens', 'portraits', 'handouts', 'other'];
const readyKindOf = (cat) => (['tokens', 'portraits', 'handouts'].includes(cat) ? cat : 'other');
function readyOf(ch, kind) {
  return ((ch.ready && ch.ready[kind]) || []).map((r) => {
    const p = library.resolveKept(r); // (Speed 4, WD5: asked of the disk once in a while, not for every state)
    const k = library.kindOf(p) || 'image';
    return { path: p, rel: r.rel || null, name: r.name, kind: k, cat: r.rel ? library.categoryOf(r.rel, k) : kind === 'other' ? 'assets' : kind, missing: !p || !library.there(p) };
  });
}
// the old "Tonight" tray (one per campaign) moves to the first chapter's Ready list, once
function migrateTray(c) {
  const tray = c && c.meta && c.meta.tray;
  if (!tray || !tray.length || !c.meta.chapters.length) return;
  const ch = c.meta.chapters[0];
  ch.ready = { ...Object.fromEntries(READY_KINDS.map((k) => [k, []])), ...(ch.ready || {}) };
  for (const r of tray) {
    const p = library.resolveRef(r);
    const rel = r.rel || (p ? (library.toRef(p) || {}).rel : null); // (a thing kept by its path alone still finds its kind)
    const kind = readyKindOf(rel ? library.categoryOf(rel, library.kindOf(p)) : r.cat || 'tokens');
    const key = (x) => x.rel || x.path;
    if (!ch.ready[kind].some((x) => key(x) === (rel || r.path))) ch.ready[kind].push({ path: r.path, rel: rel || null, name: r.name || (p ? path.parse(p).name : '') });
  }
  c.meta.tray = [];
  store.touch();
  applog.log.info(`ready: ${tray.length} from the Tonight tray moved to the Ready list of ${ch.name}`);
}
// ---------- the hotbar: what's on it, files kept as library references ----------
const HOTBAR_SIZE = 30;
const HOT_KINDS = ['token', 'asset', 'portrait', 'handout', 'overlay', 'sound', 'mood', 'moment', 'cue', 'wheel', 'roll', 'death', 'spell', 'weather', 'light', 'map', 'panel', 'snap', 'fog', 'lights', 'volume', 'tool', 'do', 'door', 'trigger', 'element', 'tac']; // (audit YJ6: tac, a Tactical piece by its id)
const HOT_FILES = ['token', 'asset', 'portrait', 'handout', 'overlay', 'sound'];
function cleanHot(it) {
  if (!it || !HOT_KINDS.includes(it.kind)) return null;
  const out = { kind: it.kind, label: String(it.label || it.kind).slice(0, 40), icon: it.icon ? String(it.icon).slice(0, 40) : null };
  if (HOT_FILES.includes(it.kind)) {
    const ref = it.ref || {};
    if (!ref.path && !ref.rel) return null;
    const r = ref.path ? library.toRef(ref.path) : ref;
    out.ref = { path: r.path, rel: r.rel || null, name: r.name, kind: ref.kind || library.kindOf(r.path) || null, cat: ref.cat || null };
    // (review 14 Dec 2026: a Soundboard pad's key was dropped here, so its slot never looped or took the pad's volume: YL1 did nothing)
    if (it.kind === 'sound' && typeof ref.pad === 'string' && ref.pad) out.ref.pad = ref.pad.slice(0, 400);
  } else {
    const raw = JSON.stringify(it.ref ?? null);
    out.ref = raw.length < 6000 ? JSON.parse(raw) : null;
  }
  return out;
}
function hotbarInfo(c) {
  const list = (c.meta.hotbar || []).slice(0, HOTBAR_SIZE);
  return list.map((it) => {
    if (!it) return null;
    if (HOT_FILES.includes(it.kind)) {
      const p = library.resolveKept(it.ref);
      return { ...it, ref: { ...it.ref, path: p }, missing: !p || !library.there(p) };
    }
    if (it.kind === 'map') return { ...it, missing: !c.maps.has(it.ref) };
    if (it.kind === 'wheel') return { ...it, missing: !wheelList().some((w) => w.id === it.ref) };
    if (it.kind === 'cue') return { ...it, missing: !cueList().some((q) => q.id === it.ref) };
    if (it.kind === 'snap' && it.ref !== 'next') return { ...it, missing: !findSnap(it.ref) };
    if (it.kind === 'lights' && !['follow', 'room', 'off', 'release', 'dim', 'bright'].includes(it.ref)) return { ...it, missing: !((settings.roomLights && settings.roomLights.scenes) || []).some((x) => x.id === it.ref) };
    if (it.kind === 'fog' && it.ref && typeof it.ref === 'object') { const m = c.maps.get(it.ref.map); return { ...it, missing: !(m && m.areas.some((a) => a.id === it.ref.area)) }; }
    if (it.kind === 'door') { const m = it.ref && c.maps.get(it.ref.map); return { ...it, missing: !(m && (m.walls || []).some((w) => w.id === it.ref.id && w.door)) }; } // Prototype 25
    if (it.kind === 'trigger' && it.ref && typeof it.ref === 'object') { const m = c.maps.get(it.ref.mapId); return { ...it, missing: !(m && (m.triggers || []).some((x) => x.id === it.ref.id)) }; } // (bug hunt PA7, 30 Nov 2026: a slot of a trigger that is gone looked alive)
    return it;
  });
}

// ---------- Beta 4: phones and tablets (remote.js serves them; these say what they see and do) ----------
// 4.1: the DM's phone is a Stream Deck arranged here at the PC (Toolbox → Phone & tablet → Arrange the deck): the turn
// order on top, a grid of buttons (your own, or the hotbar's slots), pages up and down. The player screen (a tablet,
// or a window on another screen of this PC) shows the party, and in a fight the turn order with pictures.
// Buttons are hotbar items; tokens, spells and panels need the mouse on the map (greyed "PC" on the phone).
const REMOTE_PC = (it) => ['token', 'asset', 'spell', 'tool'].includes(it.kind) || (it.kind === 'do' && /^(fit|sel-|page-)/.test(String(it.ref))) || (it.kind === 'fog' && typeof it.ref === 'string' && ['reveal', 'cover', 'brush', 'lasso', 'rect', 'room'].includes(it.ref));
const hotKey = (it) => `${it.kind}:${JSON.stringify(it.ref ?? null)}`;
const isSfxRef = (r) => /^Audio\/SFX\//i.test((r && r.rel) || '') || /\bsfx\b/i.test((r && (r.rel || r.path)) || '');
// what lights up on the phone (as hotLive in gm-play.js, for what a phone can press)
function remoteLive(it, L) {
  const r = it.ref;
  const m = store.cur ? store.map(state.editMapId) : null;
  switch (it.kind) {
    case 'portrait': return !!(state.talk && r && state.talk.cast.some((x) => x.path === r.path));
    case 'handout': return !!(r && hoShown(r.path));
    case 'overlay': return !!(m && r && m.layers.some((l) => l.role === 'overlay' && l.path === r.path));
    case 'sound': return !isSfxRef(r) && !!(m && r && m.layers.some((l) => l.role === 'audio' && l.path === r.path));
    case 'mood': return state.spotifyMood === r && !!(spotifyNow && spotifyNow.playing);
    case 'moment': { const now = Date.now(); return (state.moments || []).some((x) => x.id === r && !x.stop && Moments.alive(x, now)); }
    case 'weather': return !!(m && m.weather && m.weather.name === it.label && (m.weather.layers || []).some((l) => !l.dying));
    case 'light': return !!(m && m.light && m.light.mood === r);
    case 'map': return state.liveMapId === r;
    case 'door': { const dm = r && store.cur ? store.map(r.map) : null; const w = dm && (dm.walls || []).find((x) => x.id === r.id); return !!(w && w.open); }
    case 'do': return r === 'blackout' ? !!state.blackout : r === 'quiet' ? !!state.quiet : r === 'fight' ? !!state.fightNow : r === 'grid' ? !!(m && m.grid && m.grid.show) : r === 'storm' ? !!(m && m.wind && m.wind.storm) : r === 'pause' ? !!(settings.players && settings.players.pace === 'paused')
      : r === 'join' ? !!state.join : r === 'sp-toggle' ? !!(spotifyNow && spotifyNow.playing) : false; // Prototype 24 (Beta 3.20: storm; audit YM22: Pause phones; audit YN31.1: the join code and Spotify, as on the PC)
    case 'lights': if (!L || !L.started) return false; return ['follow', 'room', 'off', 'release'].includes(r) ? L.mode === r : L.mode === 'scene' && L.sceneId === r;
    case 'snap': { const lm = store.cur ? store.map(state.liveMapId) : null; return r !== 'next' && !!(lm && lm.snapAt === r); }
    case 'fog': if (r && typeof r === 'object') { const am = store.cur ? store.map(r.map) : null; return !!(am && (am.areas || []).some((x) => x.id === r.area && x.open)); } return r === 'toggle' && !!(m && m.fog && m.fog.enabled); // (YE14: an open area lights)
    default: return false;
  }
}
// still there? (the deck is the same for every campaign: a map of another campaign is not)
function remoteMissing(it) {
  const c = store.cur;
  const r = it.ref;
  switch (it.kind) {
    case 'map': return !(c && c.maps.has(r));
    case 'snap': return r !== 'next' && !findSnap(r);
    case 'cue': return !cueList().some((q) => q.id === r);
    case 'wheel': return !wheelList().some((w) => w.id === r);
    case 'trigger': { const m = c && r && c.maps.get(r.mapId); return !(m && (m.triggers || []).some((x) => x.id === r.id)); } // (YN11)
    case 'fog': if (r && typeof r === 'object') { const m = c && c.maps.get(r.map); return !(m && (m.areas || []).some((x) => x.id === r.area)); } return false;
    case 'mood': return !((settings.spotify && settings.spotify.moods) || []).some((m) => m.id === r);
    case 'lights': return !['follow', 'room', 'off', 'release'].includes(r) && !((settings.roomLights && settings.roomLights.scenes) || []).some((x) => x.id === r);
    default: if (HOT_FILES.includes(it.kind)) { const f = library.resolveRef(it.ref); return !f || !fs.existsSync(f); } return false;
  }
}

// the deck: how the DM's phone looks (one for every device and campaign)
// 4.2.1: presets are as they are (only lines of buttons added or taken away); one Custom does anything
const DECK_PRESETS = [
  { id: 'turn12', for: 'phone', label: 'Turn order + buttons', top: 'turn', info: false, source: 'custom', cols: 6, rows: 2 },
  { id: 'turnHotbar', for: 'phone', label: 'Turn order + your hotbar', top: 'turn', info: false, source: 'hotbar', cols: 5, rows: 2 },
  { id: 'grid18', for: 'phone', label: 'Only buttons', top: 'none', info: false, source: 'custom', cols: 6, rows: 3 },
  { id: 'infoHotbar', for: 'tablet', label: 'Players + your hotbar', top: 'turn', info: true, source: 'hotbar', cols: 5, rows: 2 },
  { id: 'info12', for: 'tablet', label: 'Players + buttons', top: 'turn', info: true, source: 'custom', cols: 6, rows: 2 },
];
const DECK_CUSTOM = { cols: [2, 12], rows: [1, 8] };
// which deck a device shows: as chosen in the device list, else by its size (a tablet the tablet's)
const deckOf = (dev) => (dev && (dev.deck === 'phone' || dev.deck === 'tablet') ? dev.deck : dev && dev.kind === 'tablet' ? 'tablet' : 'phone');
function deckStarter() { // a new deck's pages: what a fight wants first (YN4: start, end, blackout, mute …), then light and weather
  const mo = (id) => { const d = Moments.BY[id]; return d ? { kind: 'moment', ref: id, label: d.label, icon: d.icon } : null; };
  const li = (id) => { const d = FXDATA.MOODS.find((x) => x.id === id); return d ? { kind: 'light', ref: id, label: d.label, icon: d.icon } : null; };
  const wx = (id) => { const w = FXDATA.WEATHER.find((x) => x.id === id); return w ? { kind: 'weather', ref: w.layers, label: w.label, icon: w.icon } : null; };
  const act = (ref, label, icon) => ({ kind: 'do', ref, label, icon });
  return [
    [act('fight-start', 'Start the fight', 'swords'), act('fight-end', 'End the fight', 'player-stop'), act('blackout', 'Blackout', 'screen-share-off'), act('quiet', 'Mute', 'volume-off'), act('stop-moments', 'Stop effects', 'player-stop'), act('fight', 'Fight music', 'swords'),
      mo('lightning'), mo('explosion'), mo('blood'), mo('nat20'), mo('holy'), mo('teleport')],
    [li('day'), li('dusk'), li('night'), li('cave'), wx('rain'), wx('storm'), null, null, null, null, null, null],
  ];
}
// (4.2.3) a button may have a colour of its own (its square tinted on the phone)
const deckColor = (c) => (/^#[0-9a-f]{6}$/i.test(String(c || '')) ? String(c).toLowerCase() : null);
const deckItem = (it) => { const x = it && it.kind ? cleanHot(it) : null; if (!x) return null; const color = deckColor(it.color); return { kind: x.kind, label: x.label, icon: x.icon, ref: x.ref, ...(color ? { color } : {}) }; };
// YN8: pages of one size cut again for another, each on its own by line and column: a button keeps its place, what no
// longer fits goes onto a new page right after its own; pages left empty go
function deckRecut(given, from, cols, rows) {
  const n = cols * rows; const out = [];
  for (const pg of given) {
    const here = Array(n).fill(null); const over = [];
    pg.forEach((it, k) => { if (!it) return; const r = Math.floor(k / from.cols); const c = k % from.cols; if (r < rows && c < cols) here[r * cols + c] = it; else over.push(it); });
    out.push(here);
    for (let i = 0; i < over.length; i += n) out.push(Array.from({ length: n }, (_, k) => over[i + k] || null));
  }
  const kept = out.filter((pg) => pg.some(Boolean));
  return kept.length ? kept : [Array(n).fill(null)];
}
// a deck as it may be kept: sizes within limits; other sizes flow the buttons in their order onto the new pages
// (YN8: from = the size the given pages were made for: then each page is cut again on its own, see deckRecut)
function deckFix(d0, from = null) {
  const d = d0 && typeof d0 === 'object' ? d0 : {};
  const pr = DECK_PRESETS.find((x) => x.id === d.preset);
  const lim = (v, [a, b], def) => Math.min(b, Math.max(a, Math.round(Number(v)) || def));
  // a preset: its look, only the number of lines of your own buttons may differ; Custom: within wide limits
  const cols = pr ? pr.cols : lim(d.cols, DECK_CUSTOM.cols, 6);
  const rows = pr ? (pr.source === 'hotbar' ? pr.rows : lim(d.rows, [1, 6], pr.rows)) : lim(d.rows, DECK_CUSTOM.rows, 2);
  const n = cols * rows;
  const given = (Array.isArray(d.pages) ? d.pages : []).filter(Array.isArray);
  let pages;
  if (given.length && given.every((pg) => pg.length === n)) pages = given.map((pg) => pg.map(deckItem));
  else if (given.length && from && from.cols > 0 && given.every((pg) => pg.length === from.cols * from.rows)) pages = deckRecut(given.map((pg) => pg.map(deckItem)), from, cols, rows);
  else {
    const flat = given.flat();
    pages = [];
    for (let i = 0; i < Math.max(flat.length, 1); i += n) pages.push(Array.from({ length: n }, (_, k) => deckItem(flat[i + k])));
    while (pages.length > 1 && pages[pages.length - 1].every((x) => !x)) pages.pop();
  }
  const look = pr || { top: d.top === 'none' ? 'none' : 'turn', info: !!d.info, source: d.source === 'hotbar' ? 'hotbar' : 'custom' };
  const custom = d.custom && typeof d.custom === 'object' ? { top: d.custom.top === 'none' ? 'none' : 'turn', info: !!d.custom.info, source: d.custom.source === 'hotbar' ? 'hotbar' : 'custom', cols: lim(d.custom.cols, DECK_CUSTOM.cols, 6), rows: lim(d.custom.rows, DECK_CUSTOM.rows, 2),
    ...(Array.isArray(d.custom.pages) && typeof d.custom.cut === 'string' ? { pages: d.custom.pages.filter(Array.isArray).slice(0, 40).map((pg) => pg.map(deckItem)), cut: d.custom.cut } : {}) } : null; // (YN8: Custom's own pages while a preset is tried)
  return { preset: pr ? pr.id : 'custom', top: look.top, info: look.info, source: look.source, cols, rows, pages: pages.slice(0, Math.max(20, Math.ceil((DECK_CUSTOM.cols[1] * DECK_CUSTOM.rows[1] * 20) / n))), custom: pr ? custom : { top: look.top, info: look.info, source: look.source, cols, rows } };
}
function remoteDeckView(hot, which, keepPc) {
  const D = settings.remote.decks[which];
  const look = (it) => (it ? { kind: it.kind, label: it.label, icon: it.icon || null, ref: it.ref ?? null, color: deckColor(it.color), missing: !!it.missing || remoteMissing(it), pc: REMOTE_PC(it) } : null);
  if (D.source === 'hotbar') {
    // (YV22) a deck from the hotbar leaves out what needs the mouse on the map (tokens, map tools): the rest of the page
    // closes up (keepPc: the deck editor's flags see them all)
    const close = (pg) => { const k = pg.filter((it) => !(it && REMOTE_PC(it))); return k.concat(Array(pg.length - k.length).fill(null)); };
    const pages = [0, 1, 2].map((p) => Array.from({ length: 10 }, (_, i) => hot[p * 10 + i] || null)).map((pg) => (keepPc ? pg : close(pg))).filter((pg, i) => i === 0 || pg.some(Boolean));
    return { top: D.top, info: D.info, source: 'hotbar', cols: 5, rows: 2, pages: pages.map((pg) => pg.map(look)) };
  }
  return { top: D.top, info: D.info, source: 'custom', cols: D.cols, rows: D.rows, pages: D.pages.map((pg) => pg.map(look)) };
}

// faces for the turn order: a player's chosen portrait, the token on the map, a library portrait of that name
const FACE_IMG = /\.(png|jpe?g|webp|gif|avif)$/i;
const faceNorm = (s) => String(s || '').toLowerCase().replace(/\.[a-z0-9]+$/, '').normalize('NFC').replace(/(?<![\p{L}\p{N}_])(portrait|token|pc|art|face)(?![\p{L}\p{N}_])/gu, ' ').replace(/[^\p{L}\p{N}]+/gu, '').replace(/\d+$/, ''); // (audit 25 Dec 2026: letters of every script: "Jörg" and "Jürg" were one name and got one face, a name in Cyrillic none)
let portraitIdx = { at: 0, map: new Map(), busy: false };
// (4.2.2) the library's portraits and tokens by name: looked through in the background (only names, no thumbnails),
// at most every 5 minutes; until then the last list
async function buildPortraitIndex() {
  if (portraitIdx.busy) return;
  portraitIdx.busy = true;
  const first = !portraitIdx.at;
  const map = new Map(); const ranks = new Map();
  try {
    const root = library.root;
    const walk = async (dir, depth) => {
      if (depth > 6) return;
      let entries;
      try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
      entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      for (const e of entries) {
        if (e.name.startsWith('.')) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) { if (!(depth === 0 && e.name === 'Campaigns')) await walk(full, depth + 1); continue; }
        if (!FACE_IMG.test(e.name) || library.kindOf(e.name) !== 'image') continue;
        const cat = library.categoryOf(path.relative(root, full).split(path.sep).join('/'), 'image');
        if (cat !== 'portraits' && cat !== 'tokens' && cat !== 'party') continue;
        const k = faceNorm(path.parse(e.name).name);
        const rank = { party: 3, portraits: 2, tokens: 1 }[cat]; // 4.7: the Party folder wins
        if (k && (!map.has(k) || rank > (ranks.get(k) || 0))) { map.set(k, full); ranks.set(k, rank); }
      }
    };
    if (root) await walk(root, 0);
  } catch {}
  portraitIdx = { at: library.root ? Date.now() : 0, map, busy: false }; // (no library yet: again on the next ask)
  if (first && map.size) broadcastGm();
}
function portraitIndex() {
  if (Date.now() - portraitIdx.at > 300000) buildPortraitIndex();
  return portraitIdx.map;
}
// ---------- 4.2: the characters (campaign page → Players → the card of each one) ----------
// meta.characters[name]: player, portrait / sprite / token (library refs), color, init, pp, ins, inv, dark, senses,
// languages, notes; live: insp, exh (0–6), ds { s, f }. AC and max HP stay in meta.pcStats (the turn order keeps them).
const charOf = (name) => ((store.cur && store.cur.meta.characters) || {})[name] || null;
const CHAR_TEXT = { player: 40, senses: 200, languages: 200, notes: 4000 };
const CHAR_NUM = { init: [-10, 20], pp: [0, 60], ins: [0, 60], inv: [0, 60], dark: [0, FXDATA.DARK_FAR], exh: [0, 6], hero: [0, 3], speed: [5, 120], move: [1, 20] }; // (5 Dec 2026: hero, the Hero Points of Pathfinder 2e; move, the MOVE stat under Cyberpunk RED, squares a turn)
let charFileCache = { at: 0, map: new Map() };
function charFile(ref) { // a picture of a character, if it is (still) there; looked up at most every few seconds
  if (!ref) return null;
  if (Date.now() - charFileCache.at > 4000) charFileCache = { at: Date.now(), map: new Map() };
  const k = JSON.stringify(ref);
  if (!charFileCache.map.has(k)) { const f = library.resolveKept(ref); charFileCache.map.set(k, f && library.there(f) ? f : null); }
  return charFileCache.map.get(k);
}
function charPortrait(name) {
  const c = store.cur;
  const ch = charOf(name);
  return charFile(ch && ch.portrait) || charFile(c && c.meta.faces && c.meta.faces[name]) || null; // (4.1 kept them in meta.faces)
}
// (4.2.2) the one face of a player (the cards, the turn strip, the player screen alike): portrait, Talk sprite, a library
// portrait of that name, the card's token
function charFace(name) {
  const ch = charOf(name) || {};
  return charPortrait(name) || charFile(ch.sprite) || portraitIndex().get(faceNorm(name)) || charFile(ch.token) || null;
}
// a token on the map that is a character's token (same picture as on its card): it belongs to that player
// Prototype 17: a player token: one with a party character's picture, one the DM made a player's ("Make this a player
// token": a familiar, a summon), or one a phone holds. player: false on a token: not a player token after all.
function playerTokOwner(t) {
  if (!t || t.role !== 'token' || t.player === false) return null;
  const party = (store.cur && store.cur.meta.party) || [];
  if (typeof t.player === 'string' && party.includes(t.player)) return t.player;
  return charTokOwner(t, true);
}
// (17 Dec 2026, Glinn) on a travelling map each player's token in that player's colour (its arrow at the table's edge)
function tokColsOf(map) {
  if (!map || !map.travel || !map.travel.on) return null;
  const out = {};
  for (const l of map.layers || []) { if (l.role !== 'token') continue; const n = playerOf(map.id, l); const c = n && (charOf(n) || {}).color; if (c) out[l.id] = c; }
  return out;
}
function playerOf(mapId, t) {
  const own = playerTokOwner(t);
  if (own || !t || t.player === false) return own;
  return Players && Players.heldBy ? Players.heldBy(mapId, t.id) : null;
}
// what a player's token sees and carries: per character, for the whole campaign (the phone and the DM set the same)
const CARRY_KEYS = [...Object.keys(FXDATA.CARRIES), 'custom']; // (5 Dec 2026: every ruleset's: the D&D six, Cyberpunk RED's phone … headlights)
function sightOf(name) {
  const ch = charOf(name) || {};
  const legacyOff = ch.eye == null && ((settings.players && settings.players.noEye) || []).includes(name); // (Prototype 14's list)
  return {
    eye: ch.eye === false ? false : !legacyOff, carry: CARRY_KEYS.includes(ch.carry) ? ch.carry : 'none',
    bright: Number(ch.bright) >= 0 ? Number(ch.bright) : 20, dim: Number(ch.dim) >= 0 ? Number(ch.dim) : 40,
    dark: Number(ch.dark) > 0 ? Number(ch.dark) : 0, sight: Number(ch.sight) > 0 ? Number(ch.sight) : 0,
  };
}
// every player token on the maps in view carries an eye (a party light: its sight, darkvision and light), kept in step
// with the character; the eyes of tokens that left, or of a player whose eye is off, go. Called from broadcast (cheap).
const EYE_COLOR = '#ffb45a';
const eyeSigs = new Map(); // mapId → what the eyes were last made for
function syncEyes() {
  if (!store.cur) return;
  for (const mapId of new Set([state.liveMapId, state.editMapId].filter(Boolean))) {
    const map = store.map(mapId);
    if (!map) continue;
    const want = [];
    for (const l of map.layers) { if (l.role !== 'token') continue; const name = playerOf(mapId, l); if (name) { const s0 = sightOf(name); if (s0.eye) want.push({ l, name, s: s0 }); } }
    const eyes = map.fx.filter((f) => f.eye);
    const sig = JSON.stringify([want.map((w) => [w.l.id, w.name, w.s]), eyes.map((f) => [f.id, f.attachTo, f.carry, f.darkvision, f.range, f.bright, f.dim])]);
    if (eyeSigs.get(mapId) === sig) continue;
    eyeSigs.set(mapId, sig);
    const base = { mapId, noHistory: true, final: true };
    const wantIds = new Set(want.map((w) => w.l.id));
    for (const f of eyes) if (!f.attachTo || !wantIds.has(f.attachTo) || eyes.some((g) => g !== f && g.attachTo === f.attachTo && eyes.indexOf(g) < eyes.indexOf(f))) handle('fx.remove', { ...base, id: f.id });
    for (const { l, s: st } of want) {
      const have = map.fx.find((f) => f.eye && f.attachTo === l.id) || map.fx.find((f) => f.kind === 'light' && f.preset === 'party' && f.attachTo === l.id);
      const light = st.carry === 'custom' ? { carry: 'custom', bright: Math.min(st.bright, st.dim), dim: Math.max(st.bright, st.dim) } : { carry: st.carry };
      const p = { ...light, darkvision: st.dark, range: st.sight };
      if (!have) { handle('fx.add', { ...base, kind: 'light', preset: 'party', attachTo: l.id, x: l.x, y: l.y, color: EYE_COLOR, byPhone: true, ...p }); continue; }
      const patch = {};
      if (have.carry !== p.carry || (p.carry === 'custom' && (have.bright !== p.bright || have.dim !== p.dim))) Object.assign(patch, light);
      if ((have.darkvision || 0) !== p.darkvision) patch.darkvision = p.darkvision;
      if ((have.range || 0) !== p.range) patch.range = p.range;
      if (have.color !== EYE_COLOR) patch.color = EYE_COLOR;
      if (!have.eye) patch.eye = true;
      if (Object.keys(patch).length) handle('fx.update', { ...base, id: have.id, ...patch });
    }
  }
}
// the player tokens of a map, for the GM screen: { tokenId: character }
function pcTokens(map) {
  const out = {};
  if (!map || !store.cur) return out;
  for (const l of map.layers) if (l.role === 'token') { const n = playerOf(map.id, l); if (n) out[l.id] = n; }
  return out;
}
function charTokOwner(t, awayToo = false) {
  const c = store.cur;
  if (!c || !t || !t.path) return null;
  const want = path.normalize(t.path).toLowerCase();
  const away = new Set(c.meta.away || []);
  for (const n of c.meta.party || []) {
    if (away.has(n) && !awayToo) continue;
    const ch = charOf(n) || {};
    for (const ref of [ch.token, ch.fight]) { // (11 Dec 2026: the fight picture put on the map is theirs too)
      const f = charFile(ref);
      if (f && path.normalize(f).toLowerCase() === want) return n;
    }
  }
  return null;
}
// (11 Dec 2026, Glinn: "Player tokens -> Normal and battlemode -> a second token on the character card -> during
// initiative changes to the combat token") the card's Map token has a second picture, Fight. While the fight runs (Start
// fight to The fight is over) the screens show it on that map's tokens of the character; the map itself keeps the
// normal picture (path and url), so nothing is saved, undone or sent to the phones. A token's look set by hand
// (l.look, its sheet: Normal or Fight) wins until the next Start fight or end of the fight.
function tokLooks(map) { // tokenId → the fight picture's url, for the tokens that show it now
  const out = new Map();
  const c = store.cur;
  if (!map || !c || !(c.meta.party || []).some((n) => (charOf(n) || {}).fight)) return out; // (nobody has one: nothing to do)
  const I = state.init;
  const fight = !!(I && I.running && I.mapId === map.id);
  for (const l of map.layers) {
    if (l.role !== 'token' || l.player === false) continue;
    if (!(l.look === 'fight' || (fight && l.look !== 'normal'))) continue;
    const n = charTokOwner(l, true);
    const f = n && charFile((charOf(n) || {}).fight);
    if (f) out.set(l.id, pathToFileURL(f).href);
  }
  return out;
}
// (Glinn, 11 Dec 2026) the phone's Fight button: null unless this is the character's own token and the card has a fight
// picture; the picture goes out as a face address (no file name reaches a phone)
function fightOf(name, map, tok) {
  const f = name && charFile((charOf(name) || {}).fight);
  if (!f || !map || !tok || tok.role !== 'token' || tok.player === false || charTokOwner(tok, true) !== name) return null;
  return { on: tokLooks(map).has(tok.id), pic: Remote ? Remote.faceUrl(f) : null };
}
function dressToks(map, layers) {
  const looks = tokLooks(map);
  const out = layers.map((l) => { // (pc, 1 Jan 2027: a player's token, always on the TV: vision.js outOfSight)
    const pc = l.role === 'token' && !!playerOf(map.id, l); const look = looks.get(l.id);
    return pc || look ? { ...l, ...(pc ? { pc } : {}), ...(look ? { url: look, fightLook: true } : {}) } : l;
  });
  return ringToks(out);
}
// (review 14 Dec 2026, point 21) a token picture's own middle and ring (library.ringOf, set in the Library): the screens get
// it with each token as ring: { cx, cy, r }; a fight picture is another file with its own. Never saved with the map.
// the phones' copy of a picture with its own ring: the square round the ring (a PNG, see-through kept), w wide at most;
// null without a ring, for a video, or when it cannot be read
// (audit 25 Dec 2026: kept, by file, its time and its ring: every phone asks for every face again at every turn, and each
// time the whole picture was read, cut and packed as a PNG in the main process, also for "not changed")
const ringPics = new Map(); let ringPicsSize = 0; // "file|w" → { buf, sig }, the oldest out past 64 MB
function ringPic(f, w) {
  const R = library.ringOf(f);
  if (!R || /\.mp4$/i.test(String(f))) return null;
  let st; try { st = fs.statSync(f); } catch { return null; }
  const sig = `${R.cx}_${R.cy}_${R.r}_${st.size.toString(36)}${Math.round(st.mtimeMs).toString(36)}`; const k = `${f}|${w}`;
  const had = ringPics.get(k);
  if (had && had.sig === sig) return had;
  const { nativeImage } = require('electron');
  const im = nativeImage.createFromPath(f);
  if (im.isEmpty()) return null;
  const { width: W, height: H } = im.getSize(); const S = Math.max(W, H);
  const x = R.cx * S - (S - W) / 2; const y = R.cy * S - (S - H) / 2;
  const half = Math.min(R.r * S, x, W - x, y, H - y); // (a ring over the picture's edge: the biggest square inside it)
  if (!(half >= 4)) return null;
  let out = im.crop({ x: Math.round(x - half), y: Math.round(y - half), width: Math.round(half * 2), height: Math.round(half * 2) });
  if (w > 0 && half * 2 > w) out = out.resize({ width: Math.round(w), quality: 'good' });
  const v = { buf: out.toPNG(), sig };
  if (had) { ringPics.delete(k); ringPicsSize -= had.buf.length; }
  ringPics.set(k, v); ringPicsSize += v.buf.length;
  for (const [k0, x] of ringPics) { if (ringPicsSize <= 64 * 1024 * 1024 || k0 === k) break; ringPics.delete(k0); ringPicsSize -= x.buf.length; }
  return v;
}
// (Glinn 25 Dec 2026: phones load less) a face for the phones: small, see-through edges kept. The Library's own small picture (320 px,
// WebP) when there is one, else made here (its shorter side 200 px, PNG). null, and the file goes out as it is: one that moves,
// one that is small already, one that can't be read here
const facePics = new Map(); // file → { sig, buf, type, asIs }
async function facePic(f) {
  if (!FACE_IMG.test(f)) return null;
  let st; try { st = await fs.promises.stat(f); } catch { return null; }
  const sig = `${st.size.toString(36)}${Math.round(st.mtimeMs).toString(36)}`;
  let v = facePics.get(f);
  if (v && v.sig === sig && v.buf) return v;
  if (!v || v.sig !== sig) v = { sig, buf: null, type: null, asIs: st.size <= 40 * 1024 || await picMoves(f), tried: false };
  if (!v.asIs) {
    const u = library.thumbUrl(f);
    if (u) { try { v.buf = await fs.promises.readFile(fileURLToPath(u)); v.type = 'image/webp'; } catch { v.buf = null; } }
    if (!v.buf && !v.tried) {
      v.tried = true; // (a WebP can't be read here: it goes out whole until the Library has made its small picture)
      const { nativeImage } = require('electron'); const im = nativeImage.createFromPath(f);
      if (!im.isEmpty()) {
        const { width, height } = im.getSize(); const jpg = /\.jpe?g$/i.test(f);
        const out = Math.min(width, height) > 200 ? im.resize(width <= height ? { width: 200, quality: 'good' } : { height: 200, quality: 'good' }) : im;
        v.buf = jpg ? out.toJPEG(82) : out.toPNG(); v.type = jpg ? 'image/jpeg' : 'image/png';
      }
    }
  }
  facePics.delete(f); facePics.set(f, v);
  if (facePics.size > 200) facePics.delete(facePics.keys().next().value);
  return v.buf ? v : null;
}
// does this picture move? A GIF is taken to; WebP, PNG and AVIF say so near their start
async function picMoves(f) {
  if (/\.gif$/i.test(f)) return true;
  let h = null; const b = Buffer.alloc(65536);
  try { h = await fs.promises.open(f, 'r'); const { bytesRead } = await h.read(b, 0, b.length, 0); return picMovesIn(b.subarray(0, bytesRead)); } catch { return false; } finally { if (h) await h.close().catch(() => {}); }
}
function picMovesIn(b) {
  const at = (i, n) => b.toString('latin1', i, i + n);
  if (at(0, 4) === 'RIFF' && at(8, 4) === 'WEBP') return at(12, 4) === 'VP8X' && !!(b[20] & 2);
  if (at(1, 3) === 'PNG') { for (let i = 8; i + 8 <= b.length; i += 12 + b.readUInt32BE(i)) { const k = at(i + 4, 4); if (k === 'acTL') return true; if (k === 'IDAT') return false; } return false; }
  return at(4, 4) === 'ftyp' && at(8, Math.max(0, Math.min(b.readUInt32BE(0), 64) - 8)).includes('avis');
}
function ringToks(layers) {
  let copy = null;
  layers.forEach((l, i) => {
    if (l.role !== 'token') return;
    let file = l.path;
    if (l.fightLook) { try { file = fileURLToPath(l.url); } catch { file = null; } }
    const r = file ? library.ringOf(file) : null;
    const was = l.ring || null;
    if (!r && !was) return;
    if (r && was && r.cx === was.cx && r.cy === was.cy && r.r === was.r) return;
    if (!copy) copy = layers.slice();
    const n = { ...l };
    if (r) n.ring = r; else delete n.ring;
    copy[i] = n;
  });
  return copy || layers;
}
function clearLooks(mapId) { // Start fight, The fight is over: every token of that map takes the fight's look again
  const m = store.map(mapId);
  if (!m) return;
  let hit = false;
  for (const l of m.layers) if (l.look) { delete l.look; hit = true; looseNote(mapId, 'layer.update', { id: l.id, look: null }); }
  if (hit) store.touch(mapId);
}
// 4.7: the party's pictures (portrait, Talk sprite, map token) that are not in the library's Party folder yet
function partyLoose() {
  const c = store.cur;
  if (!c || !library.root) return [];
  const out = new Set();
  for (const n of c.meta.party || []) {
    const ch = charOf(n) || {};
    for (const ref of [ch.portrait, ch.sprite, ch.token, ch.fight, c.meta.faces && c.meta.faces[n]]) {
      const f = charFile(ref);
      if (!f) continue;
      const rel = path.relative(library.root, f).split(path.sep).join('/');
      if (!rel.startsWith('..') && !path.isAbsolute(rel) && rel.startsWith('Party/')) continue;
      out.add(f);
    }
  }
  return [...out];
}
// moves them into Party (a name of their own if one is taken) and points every use in this campaign at the new place
function partyGather() {
  const c = store.cur;
  const files = partyLoose();
  if (!c || !files.length) return { ok: true, moved: 0 };
  const dir = path.join(library.root, 'Party');
  fs.mkdirSync(dir, { recursive: true });
  const moved = new Map(); // old path (lower case) -> new path
  for (const f of files) {
    const p = path.parse(f);
    let to = path.join(dir, p.base);
    for (let i = 2; fs.existsSync(to); i++) to = path.join(dir, `${p.name} (${i})${p.ext}`);
    try { fs.renameSync(f, to); } catch { try { fs.copyFileSync(f, to); fs.unlinkSync(f); } catch (err) { applog.log.warn(`party: could not move ${f}: ${err.message}`); continue; } }
    moved.set(path.normalize(f).toLowerCase(), to); fileMoves.push({ from: library.toRef(f), to: library.toRef(to) });
  }
  const fix = (o) => {
    let hit = false;
    const walk = (x) => {
      if (Array.isArray(x)) { for (const y of x) walk(y); return; }
      if (!x || typeof x !== 'object') return;
      if (typeof x.rel === 'string' || typeof x.path === 'string') {
        const was = x.rel ? path.join(library.root, ...x.rel.split('/')) : x.path;
        const to = was && (moved.get(path.normalize(was).toLowerCase()) || (x.path && moved.get(path.normalize(x.path).toLowerCase())));
        if (to) { const r = library.toRef(to); x.path = r.path; if (r.rel) x.rel = r.rel; if ('url' in x) x.url = pathToFileURL(to).href; if ('missing' in x) x.missing = false; hit = true; }
      }
      for (const k of Object.keys(x)) if (x[k] && typeof x[k] === 'object') walk(x[k]);
    };
    walk(o);
    return hit;
  };
  if (fix(c.meta)) store.touch();
  for (const [id, m] of c.maps) if (fix(m)) store.touch(id);
  if (state.talk) fix(state.talk);
  charFileCache.at = 0; portraitIdx.at = 0; library.thereForget();
  broadcast();
  applog.log.info(`party: ${moved.size} pictures moved into Party`);
  return { ok: true, moved: moved.size, failed: files.length - moved.size };
}
// everything about the party a GM screen shows (the Characters panel, the tablet), live from the turn order
// (5 Dec 2026) the card's fields under the campaign's ruleset: AC or SP, inspiration or none, the speed in feet or a MOVE stat
function cardRules() { const R = FXDATA.rulesOf(settings.rules); return { ...R.card, stat: R.move.stat, unit: R.grid.unit, cell: R.grid.cell }; } // (card.insp holds the star's name, null: no star)
function charCards(face = (f) => (f ? pathToFileURL(f).href : null)) {
  const c = store.cur;
  if (!c) return [];
  const away = new Set(c.meta.away || []);
  const I = state.init;
  const cols = initCols();
  const hpc = cols.find((x) => x.kind === 'hp'); const acc = cols.find((x) => x.kind === 'ac'); const cdc = cols.find((x) => x.kind === 'cond');
  const pm = prepMap(); // (YD13) the open map: a hero's conditions there when no fight holds them
  let condBy = null; // (audit 25 Dec 2026: whose token is whose is asked once for all of them; it was asked again for each player: tokens × players × players, in every state)
  const tokConds = (name) => {
    if (!pm) return [];
    if (!condBy) { condBy = new Map(); for (const l of pm.layers) { const n = l.role === 'token' && playerOf(pm.id, l); if (n) condBy.set(n, [...(condBy.get(n) || []), ...(l.cond || [])]); } }
    return [...new Set(condBy.get(name) || [])];
  };
  return (c.meta.party || []).map((name) => {
    const ch = charOf(name) || {};
    const st = pcStats(name) || {};
    const e = I ? I.entries.find((x) => x.pc && x.name === name) : null;
    const hv = e && hpc ? e.vals[hpc.id] : null;
    const sprite = charFile(ch.sprite); const token = charFile(ch.token); const fight = charFile(ch.fight); const portrait = charPortrait(name);
    const pic = charFace(name);
    return {
      name, here: !away.has(name), player: ch.player || '', color: ch.color || null,
      face: face(pic), portrait: portrait ? { path: portrait, url: pathToFileURL(portrait).href } : null,
      sprite: sprite ? { path: sprite, url: pathToFileURL(sprite).href } : null, token: token ? { path: token, url: pathToFileURL(token).href } : null,
      fight: fight ? { path: fight, url: pathToFileURL(fight).href } : null, // (11 Dec 2026: the Map token's fight picture)
      same: ch.same || null, // (YU5: slots filled from another one's picture)
      ac: e && acc && e.vals[acc.id] != null ? e.vals[acc.id] : st.ac ?? null, maxHp: st.hp ?? null,
      hp: hv && (hv.cur != null || hv.max != null) ? { cur: hv.cur, max: hv.max } : null,
      init: ch.init ?? null, pp: ch.pp ?? null, ins: ch.ins ?? null, inv: ch.inv ?? null, dark: ch.dark ?? null,
      speed: ch.speed ?? null, moves: Array.isArray(ch.moves) ? ch.moves : [], // Prototype 8: for the phones
      move: ch.move ?? null, card: cardRules(), // (5 Dec 2026: the MOVE stat and which fields the card has under the campaign's ruleset; the phone reads no settings)
      ...(() => { const s0 = sightOf(name); return { eye: s0.eye, carry: s0.carry, bright: s0.bright, dim: s0.dim, sight: s0.sight }; })(), // Prototype 17
      senses: ch.senses || '', languages: ch.languages || '', notes: ch.notes || '',
      insp: !!ch.insp, exh: ch.exh || 0, ds: { s: (ch.ds && ch.ds.s) || 0, f: (ch.ds && ch.ds.f) || 0 }, inspLabel: FXDATA.rulesOf(settings.rules).insp, // (5 Dec 2026: "Heroic Inspiration" under the 2024 rules; the phone reads no settings)
      hero: ch.hero || 0, // (5 Dec 2026: PF2's Hero Points; what the card holds is in card above)
      cond: e && cdc ? (entryConds(e, I && fightMap(store.map(I.mapId))) || (Array.isArray(e.vals[cdc.id]) ? e.vals[cdc.id] : [])) : tokConds(name), // (D3: from the tokens; YD13: outside a fight, from the hero's tokens on the open map)
      down: !!(hv && hv.cur != null && hv.cur <= 0), entry: e ? e.id : null, // (Beta 3.68: they stood behind the comment above: the HP of a player in the turn order could not be set from the player panel)
    };
  });
}
// (4.2.2) a player renamed (Players, or the turn order): the card, the stats, the line in the turn order go along
function renamePc(from, to0) {
  const c = store.cur;
  const to = String(to0 || '').trim().slice(0, 40);
  if (!c || !from || !to || from === to || !(c.meta.party || []).includes(from)) return { ok: false };
  if ((c.meta.party || []).some((n) => n !== from && n.toLowerCase() === to.toLowerCase())) return { ok: false, error: `There is already a player called ${to}` };
  for (const k of ['characters', 'pcStats', 'faces']) {
    const o = c.meta[k];
    if (o && o[from]) { const n = { ...o, [to]: o[from] }; delete n[from]; c.meta[k] = n; }
  }
  c.meta.party = c.meta.party.map((n) => (n === from ? to : n));
  if (c.meta.away) c.meta.away = c.meta.away.map((n) => (n === from ? to : n));
  if (Array.isArray(c.meta.partyBag)) c.meta.partyBag = c.meta.partyBag.map((x) => (Array.isArray(x.to) && x.to.includes(from) ? { ...x, to: x.to.map((n) => (n === from ? to : n)) } : x)); // (the Party bag: what is this character's stays theirs)
  // (bug hunt MA7, 30 Nov 2026) and what else goes by the name: a token made "this player's token" (a familiar), and the phone that holds the character
  // (audit 25 Dec 2026: in the undo steps and on the maps deleted this evening too: Ctrl Z after a rename left the familiar without its player)
  const theirs = (ls) => { let hit = false; for (const l of ls || []) if (l.player === from) { l.player = to; hit = true; } return hit; };
  for (const [id, mp] of c.maps) { const H = c.history.get(id); if (H) for (const s of [...H.undo, ...H.redo]) theirs(s.layers); if (theirs(mp && mp.layers)) store.touch(id); }
  let phones = false;
  for (const d of (settings.remote && settings.remote.devices) || []) if (d.char === from) { d.char = to; phones = true; }
  if (phones) saveSettings();
  for (const P of initPrep.values()) for (const e of P.entries) if (e.pc && e.name === from) e.name = to;
  const I = state.init;
  if (I) {
    for (const e of I.entries) if (e.pc && e.name === from) e.name = to;
    I.dropped = (I.dropped || []).map((x) => (x === `pc:${from}` ? `pc:${to}` : x));
  }
  charFileCache.at = 0;
  store.touch();
  broadcast();
  return { ok: true };
}
function charSet(name, patch, liveOnly = false) {
  const c = store.cur;
  if (!c || !(c.meta.party || []).includes(name) || !patch || typeof patch !== 'object') return { ok: false };
  const ch = { ...(charOf(name) || {}) };
  const num = (v, [a, b]) => { if (v === '' || v == null) return null; const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(b, Math.max(a, n)) : null; };
  if ('insp' in patch) ch.insp = !!patch.insp;
  if ('exh' in patch) ch.exh = num(patch.exh, CHAR_NUM.exh) || 0;
  if ('hero' in patch) ch.hero = num(patch.hero, CHAR_NUM.hero) || 0; // (5 Dec 2026: Hero Points, 0–3)
  if (patch.ds && typeof patch.ds === 'object') ch.ds = { s: num(patch.ds.s, [0, 3]) || 0, f: num(patch.ds.f, [0, 3]) || 0 };
  // Prototype 17: what their token sees and carries
  if ('eye' in patch) ch.eye = !!patch.eye;
  if ('carry' in patch) ch.carry = CARRY_KEYS.includes(patch.carry) ? patch.carry : 'none';
  // (audit 25 Dec 2026: emptied, the field shows 20 and 40 in grey and the light was 0: now it is what the field says)
  if ('bright' in patch) { const v = num(patch.bright, [0, 120]); if (v == null) delete ch.bright; else ch.bright = v; }
  if ('dim' in patch) { const v = num(patch.dim, [0, 240]); if (v == null) delete ch.dim; else ch.dim = v; }
  if ('sight' in patch) ch.sight = num(patch.sight, [0, 600]) ?? 0;
  if ('darkvision' in patch) ch.dark = num(patch.darkvision, CHAR_NUM.dark);
  if (!liveOnly) {
    for (const [k, n] of Object.entries(CHAR_TEXT)) if (k in patch) ch[k] = String(patch[k] ?? '').slice(0, n);
    for (const k of ['pp', 'ins', 'inv', 'dark']) if (k in patch) ch[k] = num(patch[k], CHAR_NUM[k]);
    // Prototype 8: movement for the phones: the speed, and extra moves (a name, feet once a turn; no feet: the speed again)
    if ('speed' in patch) { const v = num(patch.speed, CHAR_NUM.speed); ch.speed = v == null ? null : Math.max(5, Math.round(v / 5) * 5); }
    if ('move' in patch) ch.move = num(patch.move, CHAR_NUM.move); // (5 Dec 2026: MOVE under Cyberpunk RED)
    if (Array.isArray(patch.moves)) ch.moves = patch.moves.slice(0, 6).map((x) => { const ft = num(x && x.ft, [5, 120]); return { name: String((x && x.name) || '').trim().slice(0, 30), ft: ft == null ? null : Math.max(5, Math.round(ft / 5) * 5) }; }).filter((x) => x.name);
    for (const k of ['portrait', 'sprite', 'token', 'fight']) if (k in patch) ch[k] = patch[k] ? library.toRef(String(patch[k])) : null; // (11 Dec 2026: fight, the Map token's fight picture)
    // YU5: one picture is enough. The first of portrait, cut-out and map token fills the empty ones; ch.same names the
    // slot each copy came from (the card says "Same as …"), the copy follows it and goes with it, a picture chosen by hand ends it
    {
      const PICS = ['portrait', 'sprite', 'token'];
      const same = { ...(ch.same || {}) };
      for (const k of PICS) if (k in patch) delete same[k];
      for (const [d, src] of Object.entries(same)) if (src in patch) { if (ch[src]) ch[d] = ch[src]; else { ch[d] = null; delete same[d]; } }
      const first = PICS.find((k) => k in patch && ch[k]);
      if (first) for (const k of PICS) if (!ch[k] && !(k in patch)) { ch[k] = ch[first]; same[k] = first; } // (a slot emptied in the same step stays empty)
      if (Object.keys(same).length) ch.same = same; else delete ch.same;
    }
    if ('portrait' in patch && c.meta.faces && c.meta.faces[name]) { const f = { ...c.meta.faces }; delete f[name]; c.meta.faces = f; } // (4.2.2) the 4.1 one would come back
    if ('color' in patch) ch.color = /^#[0-9a-f]{6}$/i.test(String(patch.color || '')) ? String(patch.color).toLowerCase() : null;
    // AC and max HP: what the turn order remembers (and the player's line in it now)
    if ('ac' in patch || 'hp' in patch) {
      const s2 = { ...((c.meta.pcStats || {})[name] || {}) };
      if ('ac' in patch) s2.ac = num(patch.ac, [0, 60]);
      if ('hp' in patch) s2.hp = num(patch.hp, [1, 999]);
      c.meta.pcStats = { ...(c.meta.pcStats || {}), [name]: s2 };
      const e = state.init && state.init.entries.find((x) => x.pc && x.name === name);
      if (e) for (const col of initCols()) {
        if (col.kind === 'ac' && 'ac' in patch) { if (s2.ac == null) delete e.vals[col.id]; else e.vals[col.id] = s2.ac; }
        if (col.kind === 'hp' && 'hp' in patch && s2.hp) { const v = e.vals[col.id] || {}; e.vals[col.id] = { cur: v.cur ?? s2.hp, max: s2.hp }; }
      }
    }
  }
  const exhWas = (charOf(name) || {}).exh || 0;
  c.meta.characters = { ...(c.meta.characters || {}), [name]: ch };
  charFileCache.at = 0;
  store.touch();
  if ('exh' in patch && (ch.exh || 0) !== exhWas) exhToTokens(name, ch.exh || 0); // (YD6)
  broadcast();
  return { ok: true };
}
// (YD6, Glinn 14 Dec 2026: "Link them") under D&D the card's exhaustion level and a player token's Exhausted are one
// thing: the level shows as "Exhausted 2" on the character's tokens (the badge, as Pathfinder's valued conditions), level
// 0 takes it off; Exhausted taken off a player's token sets the level to 0, put on (plain) it takes the level, at least 1.
// Both ways pass through here: char.set (card, panel, phone) and every condition written to a token (handle). An NPC's
// Exhausted stays a plain condition.
const EXH = 'Exhausted';
const exhLinked = () => { const R = FXDATA.rulesOf(settings.rules); return !!R.card.exh && (R.conds || []).includes(EXH); };
function exhOf(cond) { for (const c of cond || []) { const { name, value } = FXDATA.condParts(c); if (name === EXH) return value || -1; } return 0; } // (-1: on, without a level)
const exhSet = (cond, lvl) => [...(cond || []).filter((c) => FXDATA.condParts(c).name !== EXH), ...(lvl > 0 ? [`${EXH} ${lvl}`] : [])];
function exhToTokens(name, lvl) {
  if (!exhLinked() || !store.cur) return;
  for (const id of new Set([state.editMapId, state.liveMapId].filter(Boolean))) {
    const m = store.map(id); if (!m) continue;
    const patches = m.layers.filter((l) => l.role === 'token' && playerOf(m.id, l) === name && exhOf(l.cond) !== lvl).map((l) => ({ id: l.id, cond: exhSet(l.cond, lvl) }));
    if (patches.length) handle('layer.many', { mapId: m.id, patches, noHistory: true, exhSync: true });
  }
}
// after conditions were written to tokens: a player's Exhausted sets their level (and a plain one gets the level's number)
function exhFromTokens(map, ids, before) {
  for (const id of ids) {
    const l = map.layers.find((x) => x.id === id);
    const owner = l && playerOf(map.id, l); if (!owner) continue;
    const lvl = (charOf(owner) || {}).exh || 0; const ex = exhOf(l.cond); const was = before.get(id) || 0;
    if (!ex) { if (was && lvl) charSet(owner, { exh: 0 }, true); continue; }
    const want = ex > 0 ? Math.min(6, ex) : Math.max(1, lvl);
    if (ex !== want) l.cond = exhSet(l.cond, want);
    if (want !== lvl) charSet(owner, { exh: want }, true);
  }
}
function faceFor(e, mapId) {
  if (!e) return null;
  const own = e.pc ? charFace(e.name) : null;
  if (own) return own;
  const m = mapId ? store.map(mapId) : null;
  for (const id of e.tokens || []) {
    const l = m && m.layers.find((x) => x.id === id);
    if (l && l.path && FACE_IMG.test(l.path)) return l.path;
  }
  return portraitIndex().get(faceNorm(e.pc ? e.name : baseName(e.name))) || null;
}
// the strip on top of the deck: who was, who is (with a face), who comes, the round
function remoteTurn() {
  const I = initInfo(true);
  if (!I) return null;
  if (!I.running || I.cur < 0 || !I.units.length) return { running: false, ready: I.entries.length > 0 };
  const by = new Map(I.entries.map((e) => [e.id, e]));
  const U = I.units; const n = U.length;
  const near = (dir) => { for (let k = 1; k < n; k++) { const u = U[(((I.cur + dir * k) % n) + n) % n]; if (!u.out) return u; } return null; };
  const cur = U[I.cur]; const lead = by.get(cur.ids[0]) || {};
  const prev = near(-1); const next = near(1);
  return {
    running: true, round: (combatInfo() || {}).n ?? null,
    prev: prev && prev !== cur ? { name: prev.name } : null,
    cur: { name: cur.name, pc: !!lead.pc, face: Remote.faceUrl(faceFor(lead, I.mapId)) },
    next: next && next !== cur ? { name: next.name } : null,
  };
}
// the player screen: the party; in a fight the turn order from whose turn it is, enemies as "??" until shown
function remotePlayers() {
  const c = store.cur;
  if (!c) return { role: 'player', campaign: null, party: [], fight: null, rules: null, icons: iconLook() };
  const away = new Set(c.meta.away || []);
  const colorOf = (n) => (charOf(n) || {}).color || null;
  const party = (c.meta.party || []).filter((x) => !away.has(x)).map((x) => ({ name: x, color: colorOf(x), face: Remote.faceUrl(faceFor({ name: x, pc: true, tokens: [] }, state.liveMapId)) }));
  const live = store.map(state.liveMapId);
  let fight = null;
  const I = state.init && state.init.running && state.init.show && onTvMap(state.init.mapId) ? initInfo(true) : null; // (4.2.2) hidden from the players on the TV: here too (25 Dec 2026: another map on the TV too)
  if (I && I.cur >= 0) {
    const by = new Map(I.entries.map((e) => [e.id, e]));
    const rot = [...I.units.slice(I.cur), ...I.units.slice(0, I.cur)];
    const cards = [];
    rot.forEach((u, i) => {
      const seen = u.ids.map((id) => by.get(id)).filter((e) => e && !e.hidden && !e.unseen && !(e.down && !e.pc));
      if (!seen.length) return;
      const pc = seen.some((e) => e.pc);
      // YI11: one rule with the TV (Campaign settings → Enemy names): shown, or hidden until the GM reveals them; the picture only once revealed
      const named = settings.initFoes !== 'enemy';
      const known = seen.filter((e) => e.pc || e.shown || named);
      const faced = seen.filter((e) => e.pc || e.shown);
      const first = known[0] || seen[0];
      cards.push({ key: u.ids[0], cur: i === 0, pc, color: pc ? colorOf((seen.find((e) => e.pc) || {}).name) : null, known: known.length > 0, name: known.length ? (seen.length > 1 ? unitName(state.init, { gid: u.gid }, known) : first.name) : '??', count: seen.length > 1 ? seen.length : 0, face: faced.length ? Remote.faceUrl(faceFor(faced[0], I.mapId)) : null });
    });
    fight = { round: (combatInfo() || {}).n ?? null, cards };
  }
  // (7 Dec 2026) rules: the game's id only ('cpred' …), for the phone's colours (app.css body[data-rules]); never its words
  return { role: 'player', campaign: c.meta.name, camp: c.meta.id /* (only told apart by it: what this phone has seen of its Party bag) */, party, fight, rules: FXDATA.rulesOf(settings.rules).id, icons: iconLook() }; // (Prototype 2: no map name here, it could be a spoiler)
}
// what every device sees alike, made once per change (and once a second at most otherwise: moments end on their own)
let remoteGen = 0; let remoteMemo = null; let gmToasts = []; // (YV16)
function remoteBase() {
  const now = Date.now();
  if (remoteMemo && remoteMemo.gen === remoteGen && now - remoteMemo.at < 900) return remoteMemo.v;
  const c = store.cur;
  // (4.2.2) the decks, the files they need, the players: again after a change, otherwise every 10 s (a file deleted meanwhile)
  let H = remoteMemo && remoteMemo.gen === remoteGen && now - remoteMemo.heavyAt < 10000 ? remoteMemo.H : null;
  const heavyAt = H ? remoteMemo.heavyAt : now;
  if (!H) {
    const hot = c ? hotbarInfo(c) : [];
    const decks = { phone: remoteDeckView(hot, 'phone'), tablet: remoteDeckView(hot, 'tablet') };
    const items = [...decks.phone.pages.flat(), ...decks.tablet.pages.flat()].filter(Boolean);
    const info = (decks.phone.info || decks.tablet.info) && c ? charCards((f) => Remote.faceUrl(f)).filter((x) => x.here).map(({ portrait, sprite, token, here, ...x }) => x) : null;
    H = { decks, items, info, turn: c ? remoteTurn() : null, picked: remotePicked() };
  }
  const { decks, items, info } = H;
  const L = RoomLights ? RoomLights.view() : null;
  const live = [...new Set(items.filter((it) => remoteLive(it, L)).map(hotKey))];
  const common = { role: 'dm', screen: state.screen, at: state.screen === 'play' && !!c, campaign: c ? c.meta.name : null, live, turn: H.turn, table: remoteTableLine(), picked: H.picked, toasts: gmToasts.filter((x) => now - x.at < 10000), rules: c ? FXDATA.rulesOf(settings.rules).id : null, icons: iconLook(), // (YV15, YV16: the table's line, the GM's toasts) (7 Dec 2026: the game's id, for the deck's colours)
    lightsPct: L && L.started ? (['off', 'release'].includes(L.mode) ? (L.mode === 'off' ? 'Off' : 'Let go') : `${Math.round((L.brightness ?? 1) * 100)}%`) : null, // 4.5: on the −20 % / +20 % keys
    vol: { sfx: settings.boardVolume ?? 0.8, spotify: remoteSpotifyVol(), spotifyOff: !Spotify || !Spotify.linked() } }; // 4.11.4: the volume sliders (YN31.4: Spotify not linked: the slider rests)
  const v = {
    dm: { phone: { ...common, which: 'phone', deck: decks.phone, info: decks.phone.info ? info : null }, tablet: { ...common, which: 'tablet', deck: decks.tablet, info: decks.tablet.info ? info : null } }, // (YN17: which: the deck this device shows)
    player: null,
  };
  remoteMemo = { gen: remoteGen, at: now, v, H, heavyAt };
  return v;
}
// (audit YV17) the campaign picked on the PC, while it is not being played: the GM's phone can start its session
function remotePicked() {
  if (state.screen === 'play' && store.cur) return null;
  const id = settings.lastCampaignId;
  if (!id) return null;
  if (store.cur && store.cur.meta.id === id) return store.cur.meta.name;
  if (!remotePickedMemo || remotePickedMemo.id !== id) { const hit = store.scan().find((x) => x.meta && x.meta.id === id && !x.broken); remotePickedMemo = { id, name: hit ? hit.meta.name || 'the campaign' : null }; } // (read once per pick, not with every change)
  return remotePickedMemo.name;
}
let remotePickedMemo = null;
// (audit YV15) what is on the table right now, in one line for the GM's phone (a preview on the GM screen does not count)
function remoteTableLine() {
  if (!player || player.isDestroyed()) return { text: 'Table closed' };
  if (state.blackout && !state.blackoutPreview) return { text: 'Blackout' };
  if (state.brk && !state.brk.preview) return { text: 'Break', endsAt: state.brk.endsAt };
  if (state.title && !state.title.preview) return { text: 'Title' };
  const m = (state.atlas && store.map(state.atlas.id)) || (state.liveMapId && store.map(state.liveMapId));
  return { text: m ? m.name : 'Nothing on the table' };
}
// what the deck's Spotify slider shows: the volume Spotify plays at now, else Tablescape's Spotify volume
function remoteSpotifyVol() {
  if (!Spotify || !Spotify.linked()) return null;
  const v = spotifyNow && spotifyNow.volume != null ? spotifyNow.volume : (settings.spotify && settings.spotify.volume);
  return v == null ? null : v / 100;
}
// (6 Dec 2026) the runner's phone: the floor indicator, as the TV shows it
function netrunFor(ctl) {
  const tok = ctl && ctl.me && ctl.me.token ? ctl.me.token.id : null;
  const N = tok ? netrunInfo() : null;
  const j = N ? N.jacks.find((x) => x.runners.some((r) => r.id === tok)) : null;
  const me = j ? j.runners.find((r) => r.id === tok) : null; // (7 Dec 2026: several runners, each on a floor of their own)
  return j ? { floor: me.floor, n: j.n, floors: j.floors.map((f) => ({ k: f.k, br: !!f.br, ice: f.ice || null, dead: !!f.dead })) } : null;
}
function remoteState(dev) {
  const b = remoteBase();
  if (dev.role === 'player') { if (!b.player) b.player = remotePlayers(); const ctl = Players ? Players.forPhone(dev) : null; return { ...b.player, ctl, handouts: handoutsFor(dev), netrun: netrunFor(ctl) }; } // (Prototype 1: what this phone may do)
  return b.dm[deckOf(dev)];
}
let remoteSaveT = null;
async function remoteRun(op, a, dev) {
  if (dev && dev.role === 'player') { // (Prototype 1)
    if (!Players) return { ok: false };
    const was = dev.char || null;
    const r = await Players.run(op, a, dev);
    if (op === 'pick' && r && r.ok && dev.char && dev.char !== was) { // (audit YM7: the GM hears who joined; the join card lights them)
      sendEvent({ kind: 'toast', text: `${dev.char} joined`, ms: 4000 });
      if (state.join) joinCheck();
    }
    if ((op === 'pick' || op === 'unpick') && r && r.ok) broadcast(); // (audit 25 Dec 2026: who holds whom: the Player phones panel stayed as it was until something else changed)
    return r;
  }
  switch (op) {
    case 'run': return remoteHot(a.item);
    // (audit YV17) Play from the GM's phone: the campaign picked on the PC; another one's running session ends only after the phone asked
    case 'session': {
      const id = settings.lastCampaignId;
      if (a.do !== 'play' || !id || !store.findDir(id)) return { ok: false, error: 'Pick a campaign on the PC first' };
      const open = !!store.cur && store.cur.meta.id === id;
      if (open && state.session) { handle('campaign.play', {}); return { ok: true }; }
      if (!open && store.cur && state.session && !a.sure) return { ok: false, ask: store.cur.meta.name };
      if (!open) { const o = handle('campaign.open', { id }); if (!o || o.ok === false) return o || { ok: false }; }
      return handle('session.start', {});
    }
    case 'char': return charSet(String(a.name || ''), Object.fromEntries(Object.entries(a).filter(([k]) => ['insp', 'exh', 'ds', 'hero'].includes(k))), true); // (live trackers only)
    case 'init': {
      const col = initCols().find((x) => x.kind === 'hp');
      const r = ({
        prepare: () => handle('init.prepare', {}), roll: () => handle('init.roll', {}), start: () => handle('init.start', a.roll == null ? { ask: true } : { roll: !!a.roll }), end: () => handle('init.end', {}), // (YN3: enemies without a number: the phone asks, as the PC does)
        next: () => handle('init.next', {}), prev: () => handle('init.prev', {}), restore: () => handle('init.restore', {}), // (YN5: Undo on the phone)
        turn: () => handle('init.update', { turn: String(a.id || '') }),
        hp: () => (col ? handle('init.set', { id: String(a.id || ''), vals: { [col.id]: { delta: Math.max(-999, Math.min(999, Math.round(Number(a.delta) || 0))) } } }) : { ok: false, error: 'The turn order has no HP column (add it on the PC)' }),
      }[a.do] || (() => ({ ok: false })))();
      if (r && (r.ask || (r.pcs && r.pcs.length))) return { ok: false, ask: r.ask || 0, pcs: r.pcs || [] }; // (YN3; YI3: players without a number are asked about too, as on the PC)
      return r && r.ok === false ? r : { ok: true, label: r && r.label };
    }
    case 'lights': {
      if (!RoomLights || !['mode', 'set', 'start'].includes(a.action)) return { ok: false };
      const p = a.p || {};
      const arg = a.action === 'set' ? Object.fromEntries(Object.entries(p).filter(([k]) => k === 'brightness' || k === 'fxStrength')) : p;
      const r = await RoomLights.action(a.action, arg);
      broadcastGm();
      return r;
    }
    case 'sound': {
      if (a.do === 'quiet') { handle('sound.quiet', {}); return { ok: true, quiet: !!state.quiet }; }
      if (a.do === 'volume') {
        settings.boardVolume = Math.min(1, Math.max(0, Number(a.v) || 0));
        clearTimeout(remoteSaveT); remoteSaveT = setTimeout(saveSettings, 800);
        broadcastGm(); remoteGen++;
        return { ok: true };
      }
      if (a.do === 'spotify') {
        if (!Spotify || !Spotify.linked()) return { ok: false, error: 'Spotify is not connected (Toolbox → Spotify on the PC)' };
        if (!['pause', 'resume', 'next', 'previous', 'volume'].includes(a.action)) return { ok: false };
        if (a.action === 'volume') return spotifyVolumeSet(a.volume);
        const r = await spotifyAction('control', { action: a.action, volume: a.volume });
        Spotify.refresh().catch(() => {});
        return r;
      }
      return { ok: false };
    }
    default: return { ok: false, error: 'Tablescape doesn\'t know that (an older version?)' };
  }
}
// 4.11.7: the deck's Spotify slider sets Tablescape's Spotify volume (moods play at it, as with the slider at the PC);
// one call to Spotify at a time, the newest value wins (a slide is a few calls, not one for every step)
const spVol = { busy: false, next: null, saveT: null };
async function spotifyVolumeSet(v0) {
  const v = Math.min(100, Math.max(0, Math.round(Number(v0) || 0)));
  settings.spotify = { ...settings.spotify, volume: v };
  clearTimeout(spVol.saveT); spVol.saveT = setTimeout(saveSettings, 800);
  spVol.next = v;
  if (spVol.busy) return { ok: true };
  spVol.busy = true;
  let r = { ok: true };
  try {
    while (spVol.next != null) {
      const x = spVol.next; spVol.next = null;
      r = await Spotify.control('volume', { volume: x });
      if (!r.ok) break;
    }
  } catch (e) { r = { ok: false, error: String((e && e.message) || e) }; } finally { spVol.busy = false; }
  broadcastGm(); remoteGen++;
  return r;
}
async function remoteHot(item) {
  const it = cleanHot(item);
  if (!it) return { ok: false, error: 'This button doesn\'t work any more' };
  if (REMOTE_PC(it)) return { ok: false, error: 'This one needs the mouse on the map: use it at the PC' };
  if (it.kind === 'volume') return { ok: true }; // (4.11.4: a slider; it moves through op 'sound')
  if (it.kind === 'lights') {
    if (!RoomLights) return { ok: false };
    const L = RoomLights.view();
    if (it.ref === 'dim' || it.ref === 'bright') { // 4.5: −20 % / +20 %
      const r = await RoomLights.action('bright.step', { by: it.ref === 'dim' ? -0.2 : 0.2 });
      broadcastGm(); remoteGen++;
      return r && r.error ? { ok: false, error: r.error } : { ok: true, label: `Lights ${Math.round((r.brightness || 0) * 100)}%` };
    }
    const again = L.mode === 'scene' && L.sceneId === it.ref;
    const r = await RoomLights.action('mode', ['follow', 'room', 'off', 'release'].includes(it.ref) ? { mode: it.ref } : again ? { mode: 'follow' } : { mode: 'scene', sceneId: it.ref });
    broadcastGm();
    return r && r.error ? { ok: false, error: r.error } : { ok: true };
  }
  if (it.kind === 'mood') {
    if (!Spotify || !Spotify.linked()) return { ok: false, error: 'Spotify is not connected (Toolbox → Spotify on the PC)' };
    return state.spotifyMood === it.ref && spotifyNow && spotifyNow.playing ? spotifyStop() : spotifyPlay(it.ref);
  }
  if (it.kind === 'do' && (it.ref === 'sp-toggle' || it.ref === 'sp-next')) { // (audit YN31.3: as the moods, also with no campaign open; as gm-play.js hotRun does)
    if (!Spotify || !Spotify.linked()) return { ok: false, error: 'Spotify is not connected (Toolbox → Spotify on the PC)' };
    const r = it.ref === 'sp-next' ? await spotifyAction('control', { action: 'next' }) : spotifyNow && spotifyNow.playing ? await spotifyStop() : await spotifyAction('control', { action: 'resume' });
    remoteGen++;
    return r && r.ok === false ? { ok: false, error: r.error || 'Spotify didn\'t answer' } : { ok: true };
  }
  if (state.screen !== 'play' || !store.cur || !gm || gm.isDestroyed()) return { ok: false, error: 'Open the campaign on the PC first (Play)' };
  if (it.kind === 'do' && it.ref === 'fight-start') return remoteRun('init', { do: 'start' }); // (YN3: the key as the strip: the phone asks)
  if (it.kind === 'do' && it.ref === 'fight-end') { // (YN5: ended from the phone, undone from the phone: the same turn again)
    const r = handle('init.end', {});
    return r && r.ok ? { ok: true, label: r.label, undo: { op: 'init', arg: { do: 'restore' } } } : { ok: false, error: 'No fight is running' };
  }
  if (HOT_FILES.includes(it.kind)) {
    const f = library.resolveRef(it.ref);
    if (!f || !fs.existsSync(f)) return { ok: false, error: `${it.label} is missing` };
    it.ref = { ...it.ref, path: f };
  }
  // (YN1: what the key could not do comes back as a plain sentence (the PC toasts it too): the phone's key shakes and says it)
  const n0 = (combatInfo() || {}).n;
  const js = `Play.hotRun(${JSON.stringify(it)}).then((x) => (typeof x === 'string' && x ? { said: x } : true), (e) => String((e && e.message) || e))`;
  // (UI audit VE11: the PC gives up after 5 s, before the phone does after 6; what went wrong goes into the log, the
  // phone gets a plain word: it showed the program's own error text)
  const r = await Promise.race([gm.webContents.executeJavaScript(js).catch((e) => String((e && e.message) || e)), new Promise((res) => setTimeout(() => res('slow'), 5000))]);
  if (r === true) { // (YN31.6) Next or Previous turn into another round: the round goes back to the phone, as from the strip
    const n1 = (combatInfo() || {}).n;
    return it.kind === 'do' && (it.ref === 'next' || it.ref === 'prev') && n1 != null && n1 !== n0 ? { ok: true, label: `Round ${n1}` } : { ok: true };
  }
  if (r === 'slow') return { ok: false, slow: true, error: 'Still working …' }; // (YN1: not a flash as if it had worked)
  if (r && typeof r === 'object' && r.said) return { ok: false, error: String(r.said).slice(0, 200) };
  applog.log.warn(`remote key ${it.kind}: ${String(r).slice(0, 300)}`);
  return { ok: false, error: 'That didn\'t work' };
}
// everything that can become a button on the phone ("+" in its edit mode)
// (Prototype 25: pc = for the hotbar's own picker at the PC: without the hotbar's slots, the actions and the sliders (the
// GM window adds tools, panels and actions itself), with the library's tokens, assets, portraits, handouts and overlays)
function remoteCatalog(pc = false) {
  const c = store.cur;
  const groups = [];
  const add = (id, label, items) => { const list = items.filter(Boolean); if (list.length) groups.push({ id, label, items: list }); };
  const lean = ({ kind, label, icon, ref }) => ({ kind, label, icon: icon || null, ref: ref ?? null });
  if (c && !pc) add('hotbar', 'On the hotbar', hotbarInfo(c).filter((x) => x && !x.missing && !REMOTE_PC(x)).map(lean));
  if (c && !pc) add('actions', 'Actions', [['send', 'Send to table', 'cast'], ['blackout', 'Blackout', 'screen-share-off'], ['quiet', 'Mute', 'volume-off'], ['next', 'Next turn', 'player-track-next'], ['fight', 'Fight music', 'swords'],
    ['strike', 'Lightning strike', 'cloud-storm'], ['storm', 'Storm in the trees', 'tornado'], ['stop-moments', 'Stop effects', 'player-stop'], ['grid', 'Grid on/off', 'grid-4x4'], ['join', 'Join code', 'qrcode'], ['pause', 'Pause phones', 'player-pause'],
    ['fight-start', 'Start the fight', 'swords'], ['fight-end', 'End the fight', 'player-stop'], ['prev', 'Previous turn', 'player-skip-back'], ['roll-enemies', 'Roll enemies', 'dice'], ['init-sort', 'Sort initiative', 'sort-descending'],
    ['sp-toggle', 'Spotify play/pause', 'player-play'], ['sp-next', 'Spotify next song', 'playlist'],
    ['talk-end', 'End the conversation', 'player-stop'], ['ho-clear', 'Clear the handouts', 'x']].map(([ref, label, icon]) => ({ kind: 'do', ref, label, icon }))); // Prototype 24 (YN11: the conversation and the handouts)
  // YN11: as the hotbar offers them (gm-play.js DO_VALUES): the value is asked when the button is placed
  if (c && !pc) add('values', 'Actions with a value', [['timer', 'Countdown …', 'hourglass'], ['break', 'Break …', 'coffee'], ['dark', 'Darkness …', 'moon'], ['spvol', 'Spotify volume …', 'brand-spotify']].map(([ask, label, icon]) => ({ kind: 'do', ref: null, ask, label, icon })));
  add('moments', 'Screen effects', Moments.LIST.map((d) => ({ kind: 'moment', ref: d.id, label: d.label, icon: d.icon })));
  add('light', 'Map light', FXDATA.MOODS.map((m) => ({ kind: 'light', ref: m.id, label: m.label, icon: m.icon })));
  add('weather', 'Weather', [...FXDATA.WEATHER.map((w) => ({ kind: 'weather', ref: w.layers, label: w.label, icon: w.icon })),
    ...(settings.weatherPresets || []).map((w) => ({ kind: 'weather', ref: w.layers, label: w.name, icon: 'cloud-rain' }))]);
  if (c) {
    const maps = c.meta.chapters.flatMap((ch) => ch.maps.map((id) => ({ ch, m: c.maps.get(id) }))).filter((x) => x.m);
    add('maps', 'Maps: onto the table', maps.map(({ ch, m }) => ({ kind: 'map', ref: m.id, label: m.name, icon: 'map-2', sub: ch.name })));
    add('snaps', 'Snapshots', [{ kind: 'snap', ref: 'next', label: 'Next snapshot', icon: 'player-skip-forward' },
      ...maps.flatMap(({ m }) => snapsOf(m).map((x) => ({ kind: 'snap', ref: x.id, label: x.name, icon: 'camera', sub: m.name })))]);
    // (audit YN26) the marked areas of every map, each with its map's name (the open map's first)
    const fogMaps = [...maps.filter(({ m }) => m.id === state.editMapId), ...maps.filter(({ m }) => m.id !== state.editMapId)];
    add('fog', 'Fog', [{ kind: 'fog', ref: 'toggle', label: 'Fog on/off', icon: 'cloud-fog' }, { kind: 'fog', ref: 'reveal-all', label: 'Reveal all', icon: 'sun' }, { kind: 'fog', ref: 'cover-all', label: 'Cover all', icon: 'cloud' },
      ...fogMaps.flatMap(({ m }) => (m.areas || []).map((x) => ({ kind: 'fog', ref: { map: m.id, area: x.id }, label: x.name, icon: 'polygon', sub: m.name })))]);
    const RR = FXDATA.rulesOf(settings.rules); const die = RR.turn.die; // (5 Dec 2026, the review: the game's die; advantage and the death save only where the game has them)
    add('dice', 'Dice', [{ kind: 'roll', ref: { pool: { [die]: 1 }, bonus: 0, adv: null }, label: `d${die}`, icon: 'dice' },
      ...(RR.dice.adv === false ? [] : [{ kind: 'roll', ref: { pool: { [die]: 1 }, bonus: 0, adv: 'adv' }, label: `d${die} adv.`, icon: 'dice' }, { kind: 'roll', ref: { pool: { [die]: 1 }, bonus: 0, adv: 'dis' }, label: `d${die} disadv.`, icon: 'dice' }]),
      ...(RR.dice.death === false ? [] : [{ kind: 'death', ref: null, label: 'Death save', icon: 'heart-broken' }]),
      ...wheelList().map((w) => ({ kind: 'wheel', ref: w.id, label: w.name, icon: 'chart-pie' }))]);
    add('cues', 'Cues', cueList().map((q) => ({ kind: 'cue', ref: q.id, label: q.name, icon: 'keyframes' })));
    if (!pc) add('triggers', 'Triggers', maps.flatMap(({ m }) => (m.triggers || []).map((x) => ({ kind: 'trigger', ref: { mapId: m.id, id: x.id }, label: String(x.name || 'Trigger').slice(0, 40), icon: 'bolt', sub: m.name })))); // (YN11)
  }
  // 4.11.2: sounds from the library: the soundboard's (Audio/SFX) play once on the table, the others start or stop on the map
  {
    let lib = [];
    try { lib = library.listLibrary().filter((x) => x.cat === 'sounds'); } catch {}
    const ref = (x) => { const r = library.toRef(x.path); return { path: r.path, rel: r.rel || null, name: x.name, kind: 'audio', cat: 'sounds' }; };
    const where = (x) => String(x.rel || '').split('/').slice(1, -1).join(' › ');
    const sfx = lib.filter((x) => isSfxRef(x)); const rest = lib.filter((x) => !isSfxRef(x));
    add('sfx', 'Sounds: soundboard', sfx.map((x) => ({ kind: 'sound', ref: ref(x), label: x.name, icon: 'speakerphone', sub: where(x) || 'SFX' })));
    add('sounds', 'Sounds: ambience and music on the map', rest.map((x) => ({ kind: 'sound', ref: ref(x), label: x.name, icon: 'music', sub: where(x) })));
  }
  const L = RoomLights ? RoomLights.view() : null;
  add('lights', 'Room lights', [{ kind: 'lights', ref: 'follow', label: 'Lights: table', icon: 'device-tv' }, { kind: 'lights', ref: 'room', label: 'Room light', icon: 'bulb' }, { kind: 'lights', ref: 'off', label: 'Lights off', icon: 'bulb-off' }, { kind: 'lights', ref: 'release', label: 'Lights: let go', icon: 'power' },
    { kind: 'lights', ref: 'dim', label: 'Lights −20%', icon: 'brightness-down' }, { kind: 'lights', ref: 'bright', label: 'Lights +20%', icon: 'brightness-up' },
    ...((L && L.scenes) || []).map((x) => ({ kind: 'lights', ref: x.id, label: x.name, icon: 'palette' }))]);
  // 4.11.4: two sliders for the deck (one key each): the soundboard (SFX) and Spotify
  if (!pc) add('volume', 'Volume sliders', [{ kind: 'volume', ref: 'sfx', label: 'SFX volume', icon: 'speakerphone' }, { kind: 'volume', ref: 'spotify', label: 'Spotify volume', icon: 'brand-spotify' }]);
  add('spotify', 'Spotify moods', ((settings.spotify && settings.spotify.moods) || []).map((m) => ({ kind: 'mood', ref: m.id, label: m.name, icon: 'brand-spotify' })));
  { // (YN11: the deck too gets portraits, handouts and overlays; tokens and assets want the mouse on the map. Only the GM's devices see a deck)
    let lib = [];
    try { lib = library.listLibrary(); } catch {}
    const where = (x) => String(x.rel || '').split('/').slice(1, -1).join(' › ');
    for (const [cat, kind, label, icon] of [['tokens', 'token', 'Library: tokens', 'user'], ['assets', 'asset', 'Library: assets', 'trees'], ['portraits', 'portrait', 'Library: portraits', 'messages'],
      ['handouts', 'handout', 'Library: handouts', 'photo'], ['overlays', 'overlay', 'Library: overlays', 'sparkles']].filter(([, kind]) => pc || !REMOTE_PC({ kind }))) {
      add(`lib-${cat}`, label, lib.filter((x) => x.cat === cat).map((x) => ({ kind, ref: { path: x.path, kind: x.kind, cat: x.cat }, label: x.name, icon, sub: where(x) })));
    }
  }
  return groups; // (Glinn's rule of the audit night: the deck editor's list keeps its groups and order, YN15 undone)
}

// ---------- the campaign's screens on the TV: the title when a session starts, the break, the blackout ----------
const SCREEN_DEF = {
  title: { title: '', sub: '', pic: null }, // title: the campaign's name if empty; sub: a line under it (nothing if empty)
  brk: { label: 'Break', text: '', bg: 'map', pic: null }, // bg: 'map' (the map, blurred) | 'picture' | 'dark'
  blackout: { style: 'black', text: '', pic: null }, // style: 'black' | 'title' (the campaign's name, faint) | 'picture'
};
function screensOf(c = store.cur) {
  const s = (c && c.meta.screens) || {};
  return Object.fromEntries(Object.keys(SCREEN_DEF).map((k) => [k, { ...SCREEN_DEF[k], ...(s[k] || {}) }]));
}
// the picture a screen uses when none was picked: the little maid sweeping the fog (src/renderer/calib)
const DEFAULT_PIC = { name: 'The little maid (default)', url: 'calib/default.webp', small: 'calib/default-small.webp', kind: 'image', builtin: true };
// ref: null = the default picture, 'none' = no picture, else a file
function picOf(ref) {
  if (ref === 'none') return null;
  if (!ref) return DEFAULT_PIC;
  const p = library.resolveKept(ref);
  if (!p || !library.there(p)) return { name: ref.name || '', path: p || null, missing: true };
  return { name: ref.name || path.parse(p).name, path: p, url: library.media(p).url, kind: library.kindOf(p) === 'video' ? 'video' : 'image' };
}
function screensSummary() {
  const sc = screensOf();
  return Object.fromEntries(Object.entries(sc).map(([k, v]) => [k, { ...v, pic: v.pic === 'none' ? { none: true } : picOf(v.pic) }]));
}
// what the campaign page put on the TV to try it goes away when the page is left
// (audit YA2) a screen tried from Campaign settings covers what was on the table; the try ending puts that back
let screensPrev = {};
function endPreview(k) {
  if (k === 'title' && state.title && state.title.preview) state.title = screensPrev.title ? { ...titleInfo(), id: screensPrev.title.id } : null;
  if (k === 'brk' && state.brk && state.brk.preview) state.brk = screensPrev.brk ? { ...screensPrev.brk, look: breakLook() } : null;
  if (k === 'blackout' && state.blackoutPreview) { state.blackout = !!screensPrev.blackout; state.blackoutPreview = false; }
  delete screensPrev[k];
}
function endPreviews() { for (const k of ['title', 'brk', 'blackout']) endPreview(k); }
function titleInfo() {
  const t = screensOf().title;
  const pic = picOf(t.pic);
  return { id: `t${Date.now().toString(36)}`, title: t.title.trim() || store.cur.meta.name, sub: t.sub.trim(), pic: pic && !pic.missing ? pic : null };
}
function breakLook() {
  const b = screensOf().brk;
  const pic = b.bg === 'picture' ? picOf(b.pic) : null;
  return { label: b.label.trim() || 'Break', text: b.text.trim(), bg: b.bg === 'picture' && !(pic && !pic.missing) ? 'dark' : b.bg, pic: pic && !pic.missing ? pic : null };
}
function blackoutLook() {
  if (!store.cur) return { style: 'black', text: '' };
  const b = screensOf().blackout;
  const pic = b.style === 'picture' ? picOf(b.pic) : null;
  const style = b.style === 'picture' && !(pic && !pic.missing) ? 'black' : b.style;
  return { style, text: b.text.trim(), title: store.cur.meta.name, pic: style === 'picture' ? pic : null };
}

// ---------- the GM's notes ----------
function notesInfo(c = store.cur) {
  const n = (c && c.meta.notes) || {};
  // (YK31.3: changed only by lines the app writes itself, such as a handout shown, does not ask to export; typed since the last export does)
  return { text: n.text || '', changed: n.changed || 0, exported: n.exported || 0, dirty: !!(n.text && (n.typed || 0) > (n.exported || 0)), file: n.file || null };
}
// (Glinn 25 Dec 2026: the file was named by the day of the export: exported after midnight, it was written over by the next
// evening's. Named by the day the evening began (its line in the log); a file of that name that holds another evening stays, and
// this one gets "(2)". The same evening exported again: its own file, made new)
const nightLine = (text) => String(text || '').split(/\r?\n/).find((l) => NIGHT_MARK.test(l)) || null;
function sessionLogFile(dir, body, last) {
  const mark = nightLine(body); const on = mark ? mark.replace(/^── | ──$/g, '') : '';
  let d = /^\d{1,2} \p{L}+\.? \d{4}$/u.test(on) ? new Date(on) : null;
  if (!d || Number.isNaN(d.getTime())) d = new Date(last || Date.now());
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const mine = (f) => {
    let was; try { was = fs.readFileSync(f, 'utf8'); } catch (err) { return err.code !== 'EISDIR'; } // (not there: free; it cannot be read: writing it says why)
    const m = nightLine(was); if (mark || m) return m === mark;
    return body.includes(was.replace(/^[^\n]*\n\n_Exported [^\n]*_\n\n/, '').trim()); // (a log without an evening's line: nothing of that file is lost)
  };
  let file = path.join(dir, `${day}.md`);
  for (let i = 2; i < 200 && !mine(file); i++) file = path.join(dir, `${day} (${i}).md`);
  return file;
}
function exportNotes() {
  const c = store.cur;
  if (!c) return { ok: false };
  const n = c.meta.notes || {};
  const when = new Date().toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const body = tonightOf(n.text);
  const file = sessionLogFile(path.join(c.dir, 'Session logs'), body, c.meta.lastSession); // (YK31.4: was 'Notes')
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `# ${c.meta.name}: session log\n\n_Exported ${when}_\n\n${body}\n`); // (audit YK12: tonight, not the whole campaign)
  } catch (err) { return { ok: false, error: `The session log could not be exported: ${err && err.message ? err.message : err}` }; } // (YK31.5: says so)
  c.meta.notes = { ...n, exported: Date.now(), file };
  store.touch();
  store.flush();
  return { ok: true, file, name: path.relative(c.dir, file).replace(/\\/g, '/') };
}

// Library files the open campaign uses somewhere (for the "This campaign" shelf).
function campaignFiles() {
  const c = store.cur;
  const out = new Set();
  if (!c) return out;
  for (const m of c.maps.values()) {
    if (m.bg && m.bg.path) out.add(m.bg.path);
    if (m.ground && m.ground.path) out.add(m.ground.path); // (9 Dec 2026)
    for (const a of (m.spawn && m.spawn.list) || []) if (a.path) out.add(a.path); // (18 Dec 2026: what spawns in)
    for (const l of m.layers) if (l.path) out.add(l.path);
    for (const s of m.snaps || []) {
      if (s.data.bg && s.data.bg.path) out.add(s.data.bg.path);
      for (const l of s.data.layers || []) if (l.path) out.add(l.path);
      if (s.trans && s.trans.sound) out.add(s.trans.sound);
    }
  }
  for (const ch of c.meta.chapters) {
    for (const a of [ch.ambience, ch.fight]) if (a && a.path) out.add(a.path);
    for (const k of READY_KINDS) for (const r of (ch.ready && ch.ready[k]) || []) if (r.path) out.add(r.path);
  }
  return out;
}
const sfxNames = () => Object.fromEntries(Object.entries(settings.sfxMap || {}).map(([k, p]) => [k, { name: path.parse(p).name, missing: !library.there(p), url: pathToFileURL(p).href }]));

let tvAway = false; // (YT13) the table closed because the TV's screen went away, until it is back
function tableInfo() {
  const live = store.map(state.liveMapId);
  return { open: !!player, lost: tvAway && !player, blackout: state.blackout, calibrating: state.calibrating, liveMapId: live ? live.id : null, liveName: live ? live.name : null, title: state.title ? state.title.title : null, loading: !!(live && state.tvLoading === live.id) };
}

// ---------- picture settings per TV, effects quality per map ----------
const PIC_DEF = { brightness: 1, contrast: 1, gamma: 1, saturation: 1, warmth: 0, black: 0 };
const PIC_RANGE = { brightness: [0.5, 1.6], contrast: [0.5, 1.6], gamma: [0.5, 2], saturation: [0, 2], warmth: [-1, 1], black: [-0.15, 0.15] };
const pictureFor = (key) => ({ ...PIC_DEF, ...((settings.picture || {})[key] || {}) });
const QL = ['low', 'medium', 'high'];
// a map can need lighter effects than the rest (it made the TV stutter): the lower of the two counts
const perfOptions = {
  tvFps: [0, 20, 30, 40, 60], fxRes: [0, 50, 60, 75, 80, 88, 100], particles: [0, 25, 45, 50, 70, 75, 85, 100],
  fxLight: ['auto', 'light', 'full'], fxSteps: ['auto', 'steps', 'smooth'], backdrop: ['auto', 'dim', 'blur'], mapRest: ['auto', 'rest', 'move'], // (24 Dec 2026: the TV's light versions by hand; auto: as the slider says)
  gmRes: [0, 50, 60, 80, 88, 100], gmParticles: [0, 25, 45, 70, 85, 100], gmTreeShade: ['auto', 'off', 'ground', 'full'], gmLight: ['auto', 'light', 'full'], gmSteps: ['auto', 'steps', 'smooth'], // (26 Dec 2026: the same rows for the GM screen)
  treeShade: ['auto', 'off', 'ground', 'full'], travelRate: ['auto', 'light', '20', '30', 'smooth'],
  preloadMap: ['auto', 'off', 'edit'], mapCache: ['normal', 'minimal', 'extended'], backgroundPrep: [true, false],
  autoLower: [false, true], autoDraw: [false, true], dmDetail: [25, -25, 0, 50, 75, 100], tvDetail: [50, -25, 0, 25, 75, 100], basePreset: ['Balanced', 'Best', 'Light', 'Low', 'Potato PC', 'Custom'] /* (24 Dec 2026: -25 is Potato PC, left of 0 %) */, followAssets: [true, false]
};
function perfState() {
  const p = {};
  for (const [k, choices] of Object.entries(perfOptions)) p[k] = choices.includes(settings[k]) ? settings[k] : choices[0];
  if (!settings.basePreset) p.basePreset = settings.quality === 'low' ? 'Low' : settings.quality === 'medium' ? 'Light' : settings.gmFx === 'smooth' ? 'Best' : 'Balanced';
  if (settings.tvDetail == null) p.tvDetail = settings.quality === 'low' ? 25 : settings.quality === 'medium' ? 50 : 100;
  if (settings.dmDetail == null) p.dmDetail = settings.gmFx === 'smooth' ? 100 : settings.gmFx === 'still' ? 25 : 50;
  if (settings.followAssets == null) p.followAssets = settings.gmAnim === settings.gmFx;
  return p;
}
function drawChoice() {
  return (settings.autoDraw && !testingDraw ? settings.benchDraw : settings.animDraw) === 'gpu' ? 'gpu' : 'cpu';
}
let testingDraw = false;
function detailQuality(n) { return n >= 75 ? 'high' : n === 50 ? 'medium' : 'low'; }
function qualityFor(mapId) {
  const base = QL.includes(settings.quality) ? settings.quality : 'high';
  const m = mapId && settings.mapQuality ? settings.mapQuality[mapId] : null;
  return m && QL.indexOf(m) < QL.indexOf(base) ? m : base;
}

// ---------- screen moments: what plays with them ----------
let sfxCache = { at: 0, list: [], hit: new Map() }; // (hit: a screen effect → the sound of that list whose name fits it)
function sfxLibrary(fresh) {
  if (fresh || Date.now() - sfxCache.at > 10000) {
    let list = [];
    try { list = library.listSounds().filter((it) => it.cat === 'sounds' && (/^Audio\/SFX\//i.test(it.rel) || /\bsfx\b/i.test(it.rel))); } catch {}
    sfxCache = { at: Date.now(), list, hit: new Map() };
  }
  return sfxCache.list;
}
// the sound a moment plays: the one the GM picked, else one from Audio/SFX with a fitting name, else the built-in one
const BUILT_WAV = new Set(['explosion', 'roar', 'holy', 'timestop', 'lightsout', 'blood', 'gas', 'frost', 'madness', 'nat20', 'teleport', 'puff', 'rockfall', 'birds', 'bats']); // (I8: Glinn's own sounds and ones made anew; Earthquake, Dread and Flood keep their old ones)
function momentSound(id, fresh) {
  const own = (settings.momentSounds || {})[id];
  if (own === 'none') return { none: true, name: 'No sound' };
  if (own && fs.existsSync(own)) return { url: pathToFileURL(own).href, name: path.parse(own).name, path: own, own: true };
  const d = Moments.BY[id];
  let hit = null;
  if (d && d.words.length) { // (audit 25 Dec 2026: found once for a list, not for every screen effect in every state the app sends)
    const list = sfxLibrary(fresh); const kept = sfxCache.hit;
    if (!kept.has(id)) kept.set(id, list.find((it) => { const n = it.name.toLowerCase(); return d.words.some((w) => n.includes(w)); }) || null);
    hit = kept.get(id);
  }
  if (hit) return { url: pathToFileURL(hit.path).href, name: hit.name, path: hit.path, match: true };
  if (id === 'lightning') return { name: 'Thunder', builtin: true }; // the thunder comes with the flash
  return { url: `sfx/moment-${id}.${BUILT_WAV.has(id) ? 'wav' : 'ogg'}`, name: 'Built-in', builtin: true };
}
// I8: a screen effect's look, kept to what it may be: Strength 0.5 … 2, a colour, Stays / Comes in 0.15 … 2.5, its sound's volume
function cleanMomentLook(L) {
  if (!L || typeof L !== 'object') return null;
  const n = (v, lo, hi) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : null);
  const o = {};
  const str = n(L.str, 0.5, 2); if (str != null && str !== 1) o.str = str;
  if (typeof L.col === 'string' && /^#[0-9a-f]{6}$/i.test(L.col)) o.col = L.col.toLowerCase();
  const len = n(L.len, 0.15, 2.5); if (len != null && len !== 1) o.len = len;
  const vol = n(L.vol, 0, 1); if (vol != null && vol !== 1) o.vol = vol;
  return Object.keys(o).length ? o : null;
}
const momentSoundNames = () => Object.fromEntries(Moments.LIST.map((d) => { const x = momentSound(d.id); return [d.id, { name: x.name, url: x.url || null, own: !!x.own, match: !!x.match, none: !!x.none, missing: !!((settings.momentSounds || {})[d.id] && (settings.momentSounds || {})[d.id] !== 'none' && !x.own) }]; }));

// ---------- dice, the wheel of luck, death saves (shown on the TV by dice-fx.js) ----------
const { randomInt, createHash } = require('crypto');
const TableParse = require('./renderer/table-parse.js'); // tables for the wheel (also used by the GM screen)
const DICE = [2, 4, 6, 8, 10, 12, 20, 100];
// Dice, the wheel and the death save run as slot-machine reels (dice-fx.js): each reel stops at its time,
// slowing to a crawl over its last numbers; the result shows a moment after the last one and stays a while.
const REEL = { first: 2400, spread: 3600, gap: 800, wheel: 5000, death: 5200, after: 500 };
function reelStops(n) {
  const gap = n > 1 ? Math.min(REEL.gap, REEL.spread / (n - 1)) : 0;
  return Array.from({ length: n }, (_, i) => Math.round(REEL.first + i * gap));
}
// muted colours for the wheels (dark fantasy: oxblood, slate, moss, old gold …)
const DICE_COLORS = ['#7a2e2a', '#3e5468', '#4f6b3a', '#9a7b3c', '#5e3f5c', '#8a4b2a', '#3f6b63', '#6e2f45', '#5a5a55', '#6b4e33'];
// the bright colours of Alpha 1.5, turned into their muted versions where a saved wheel still has them
const OLD_COLORS = { '#c0392b': '#7a2e2a', '#2e86c1': '#3e5468', '#28b463': '#4f6b3a', '#d4ac0d': '#9a7b3c', '#8e44ad': '#5e3f5c', '#ca6f1e': '#8a4b2a', '#17a589': '#3f6b63', '#c2185b': '#6e2f45', '#5d6d7e': '#5a5a55', '#a04000': '#6b4e33', '#839192': '#6d6f6a', '#7f8c8d': '#5f5a52' };
// wheels belong to the campaign; a new one starts with three neutral ones
function wheelList() {
  if (!store.cur) return [];
  const w = store.cur.meta.wheels;
  if (Array.isArray(w)) {
    if (w.some((x) => x.entries.some((e) => OLD_COLORS[String(e.color).toLowerCase()]))) {
      for (const x of w) for (const e of x.entries) e.color = OLD_COLORS[String(e.color).toLowerCase()] || e.color;
      store.touch();
    }
    return w;
  }
  const wheel = (id, name, list) => ({ id, name, entries: list.map(([label, color, weight = 1], i) => ({ id: `${id}-${i}`, label, color, weight })) });
  return [
    wheel('w-yes', 'Yes / No / Maybe', [['Yes', '#4f6b3a'], ['No', '#7a2e2a'], ['Maybe', '#9a7b3c']]),
    wheel('w-weather', 'Weather', [['Clear sky', '#9a7b3c', 3], ['Clouds', '#5a5a55', 2], ['Rain', '#3e5468', 2], ['Storm', '#5e3f5c'], ['Fog', '#6d6f6a'], ['Strong wind', '#3f6b63']]),
    wheel('w-coin', 'Coin', [['Heads', '#9a7b3c'], ['Tails', '#5f5a52']]),
  ];
}
function cleanWheel(w, old) {
  const entries = (Array.isArray(w.entries) ? w.entries : []).slice(0, 100).map((x, i) => ({
    id: String(x.id || mapstate.newId('e')).slice(0, 40), label: String(x.label ?? '').trim().slice(0, 60) || `Entry ${i + 1}`,
    color: /^#[0-9a-f]{6}$/i.test(x.color || '') ? x.color : DICE_COLORS[i % DICE_COLORS.length],
    weight: Math.min(100, Math.max(1, Math.round(Number(x.weight) || 1))),
  }));
  return { id: (old && old.id) || String(w.id || mapstate.newId('w')).slice(0, 40), name: String(w.name ?? '').trim().slice(0, 60) || 'Wheel', entries };
}
function logRoll(r) {
  state.diceLog = [r, ...state.diceLog].slice(0, 12);
}
function rollDice(p) {
  const pool = [];
  for (const sides of DICE) {
    const n = Math.min(12, Math.max(0, Math.round(Number((p.pool || {})[sides]) || 0)));
    for (let i = 0; i < n; i++) pool.push(sides);
  }
  if (!pool.length) return { ok: false, error: 'Pick some dice first' };
  if (pool.length > 12) pool.length = 12;
  const bonus = Math.min(50, Math.max(-50, Math.round(Number(p.bonus) || 0)));
  const RD = FXDATA.rulesOf(settings.rules).dice; // (5 Dec 2026: no advantage and an exploding lone d10 under Cyberpunk RED)
  const single20 = pool.length === 1 && pool[0] === 20;
  const adv = RD.adv !== false && single20 && (p.adv === 'adv' || p.adv === 'dis') ? p.adv : null;
  const dice = pool.map((sides) => ({ sides, value: randomInt(1, sides + 1) }));
  if (adv) {
    dice.push({ sides: 20, value: randomInt(1, 21) });
    const keep = adv === 'adv' ? (dice[0].value >= dice[1].value ? 0 : 1) : (dice[0].value <= dice[1].value ? 0 : 1);
    dice[1 - keep].dropped = true;
  }
  // the exploding die: its highest face rolls once more and adds, a 1 rolls once more and takes off (the second reel's `minus`)
  const X = RD.explode; let boom = null;
  if (X && pool.length === 1 && pool[0] === X) {
    if (dice[0].value === X) { dice.push({ sides: X, value: randomInt(1, X + 1) }); boom = 'nat20'; }
    else if (dice[0].value === 1) { dice.push({ sides: X, value: randomInt(1, X + 1), minus: true }); boom = 'nat1'; }
  }
  const kept = dice.filter((d) => !d.dropped);
  const total = kept.reduce((a, d) => a + (d.minus ? -d.value : d.value), 0) + bonus;
  const nat = single20 ? kept[0].value : null;
  const counts = {};
  for (const sides of pool) counts[sides] = (counts[sides] || 0) + 1;
  const bonusText = bonus ? ` ${bonus > 0 ? '+' : '−'} ${Math.abs(bonus)}` : '';
  const label = boom ? `1d${X}${boom === 'nat20' ? ` + ${dice[1].value} (a ${X}: once more)` : ` − ${dice[1].value} (a 1: once more)`}${bonusText}`
    : `${Object.entries(counts).map(([sides, n]) => `${n}d${sides}`).join(' + ')}${bonusText}${adv ? (adv === 'adv' ? ' (advantage)' : ' (disadvantage)') : ''}`;
  const stops = reelStops(dice.length);
  return { ok: true, roll: { kind: 'dice', dice, bonus, total, adv, label, crit: boom || (nat === 20 ? 'nat20' : nat === 1 ? 'nat1' : null), stops, reveal: stops[stops.length - 1] + REEL.after,
    ...(boom ? { critDie: X, critLabel: boom === 'nat20' ? `A ${X}! Once more, added` : 'A 1! Once more, taken off' } : {}) } };
}
// The wheel's reel: each entry as often as its weight, spread out along the strip
function wheelStrip(entries) {
  const cells = [];
  entries.forEach((e, i) => { for (let k = 0; k < e.weight; k++) cells.push({ i, at: (k + 0.5) / e.weight + i * 1e-4 }); });
  cells.sort((a, b) => a.at - b.at);
  return cells.map((c) => c.i);
}
function spinWheel(p) {
  const w = wheelList().find((x) => x.id === p.id);
  if (!w || !w.entries.length) return { ok: false, error: 'This wheel has no entries' };
  const strip = wheelStrip(w.entries);
  const cell = randomInt(0, strip.length); // a cell of the strip: an entry comes up as often as its weight
  const index = strip[cell];
  return { ok: true, roll: { kind: 'wheel', wheelId: w.id, title: w.name, entries: w.entries.map((e) => ({ label: e.label, color: e.color, weight: e.weight })),
    strip, cell, index, label: w.entries[index].label, stops: [REEL.wheel], reveal: REEL.wheel + REEL.after } };
}

// ---------- cues: a scene saved to play again with one click ----------
const cueList = () => (store.cur && Array.isArray(store.cur.meta.cues) ? store.cur.meta.cues : []);
const WX_KEEP = ['type', 'amount', 'opacity', 'size', 'speed', 'color', 'dir', 'gust', 'hidden', 'thunder'];
function cueCapture(map, p, old) {
  return {
    view: { x: map.view.x, y: map.view.y, zoom: map.view.zoom },
    light: { darkness: map.light.darkness, tint: map.light.tint, mood: map.light.mood || null },
    weather: { name: map.weather.name, layers: map.weather.layers.filter((l) => !l.dying).map((l) => Object.fromEntries(WX_KEEP.filter((k) => k in l).map((k) => [k, l[k]]))) },
    fx: Object.fromEntries(map.fx.map((f) => [f.id, !!f.hidden])),
    fog: { enabled: !!map.fog.enabled },
    fight: !!state.fightNow,
    moment: 'moment' in p ? (Moments.BY[p.moment] ? p.moment : null) : old ? old.moment : null,
    spotify: 'spotify' in p ? (p.spotify ? String(p.spotify).slice(0, 40) : null) : old ? old.spotify || null : null,
    play: 'play' in p ? (p.play ? String(p.play) : null) : old ? old.play : null,
  };
}
const CUE_PARTS = ['map', 'light', 'weather', 'effects', 'fog', 'fight', 'sound', 'moment', 'spotify'];
function cueParts(p, old) {
  const def = old ? old.parts : { map: true, light: true, weather: true, effects: true, fog: false, fight: false, sound: !!p.play, moment: !!p.moment, spotify: !!p.spotify };
  return Object.fromEntries(CUE_PARTS.map((k) => [k, p.parts && k in p.parts ? !!p.parts[k] : !!def[k]]));
}
function cueSummary(c) {
  const m = store.map(c.mapId);
  return { id: c.id, name: c.name, slot: c.slot || null, mapId: c.mapId, mapName: m ? m.name : null, parts: { spotify: false, ...c.parts }, moment: c.data.moment, sound: c.data.play ? path.parse(c.data.play).name : null, spotify: c.data.spotify || null };
}

// ---------- snapshots (2.1): a map's scenery saved to come back to, one timeline per map ----------
// What is in one: mapstate.js (sceneOf, scene.apply). A snapshot: { id, name, t, data, trans, thumb }.
// trans: how it comes in: { moment, sound (a file), music: 'keep' | 'fight' | 'calm' | 'mood', mood, fade (light and weather over 10 s) }
// thumb: its picture in the campaign's snaps folder (a new file each time, so undo gets the old one back).
const SNAPS_MAX = 30;
let snapKeep = null; // { id, maps: [{ mapId, data }] }: how the map looked when the GM switched away from a changed snapshot at the table
const snapsOf = (m) => (m && Array.isArray(m.snaps) ? m.snaps : []);
// (batch 3, S8) a stack's snapshot: the entries with its id on every floor of the stack (a plain map's: itself)
function snapAll(f) {
  if (!f) return [];
  const fl = f.s.stack ? floorsOf(f.map.id) : null;
  if (!fl) return [f];
  return fl.map((id) => store.map(id)).map((m) => ({ map: m, s: snapsOf(m).find((x) => x.id === f.s.id) })).filter((x) => x.s);
}
function findSnap(id) {
  if (!store.cur || !id) return null;
  for (const m of store.cur.maps.values()) { const s = snapsOf(m).find((x) => x.id === id); if (s) return { map: m, s }; }
  return null;
}
const snapDir = () => path.join(store.cur.dir, 'snaps');
function saveSnapThumb(s, dataUrl) {
  const m = /^data:image\/jpeg;base64,(.+)$/.exec(String(dataUrl || ''));
  if (!m || !store.cur) return;
  try {
    const name = `${s.id}-${Date.now().toString(36)}.jpg`;
    fs.mkdirSync(snapDir(), { recursive: true });
    fs.writeFileSync(path.join(snapDir(), name), Buffer.from(m[1], 'base64'));
    s.thumb = name;
  } catch (e) { console.error('snapshot picture', e.message); }
}
const SNAP_MUSIC = ['keep', 'fight', 'calm', 'mood'];
function cleanTrans(t, old) {
  const o = { moment: null, sound: null, music: 'keep', mood: null, fade: false, ...(old || {}) };
  if (!t) return o;
  if ('moment' in t) o.moment = Moments.BY[t.moment] ? t.moment : null;
  if ('sound' in t) o.sound = t.sound ? String(t.sound) : null;
  if ('music' in t) o.music = SNAP_MUSIC.includes(t.music) ? t.music : 'keep';
  if ('mood' in t) o.mood = t.mood ? String(t.mood).slice(0, 40) : null;
  if ('fade' in t) o.fade = !!t.fade;
  if (o.music === 'mood' && !o.mood) o.music = 'keep';
  return o;
}
const hasTrans = (t) => !!(t && (t.moment || t.sound || (t.music && t.music !== 'keep') || t.fade));
// what the GM screen gets of a map's snapshots (the timeline, the map bar, the details)
function snapList(m) {
  const list = snapsOf(m);
  if (!list.length) return [];
  const look = m.id === state.editMapId || m.id === state.liveMapId; // only there: does the map still look like its snapshot?
  return list.map((s, i) => {
    const D = s.data;
    const fx = {}; let lights = 0;
    for (const f of D.fx || []) { if (f.hidden || f.kind === 'sound') continue; if (f.kind === 'light') lights++; else fx[f.preset] = (fx[f.preset] || 0) + 1; }
    const L = D.layers || [];
    const on = (l) => !l.hidden;
    const t = s.trans || {};
    const at = m.snapAt === s.id;
    return {
      id: s.id, name: s.name, n: i + 1, at, changed: at && look ? snapChanged(m, s) : false,
      thumb: s.thumb && store.cur ? pathToFileURL(path.join(snapDir(), s.thumb)).href : null,
      bg: D.bg ? { name: D.bg.name, path: D.bg.path, kind: D.bg.kind, missing: !!D.bg.missing } : null,
      mood: D.light ? D.light.mood : null, dark: D.light ? D.light.darkness : 0,
      weather: D.weather && D.weather.layers.length ? D.weather.name : null,
      fx, lights, assets: L.filter((l) => l.role === 'asset' && on(l)).length,
      films: L.filter((l) => l.role === 'overlay' && on(l)).map((l) => l.name), sounds: [...L.filter((l) => l.role === 'audio' && on(l) && !l.muted).map((l) => l.name), ...(D.fx || []).filter((f) => f.kind === 'sound' && !f.hidden).map(mapstate.soundName)],
      missing: L.filter((l) => l.missing).length + (D.bg && D.bg.missing ? 1 : 0),
      trans: hasTrans(t) ? { moment: t.moment || null, sound: t.sound ? path.parse(t.sound).name : null, soundPath: t.sound || null, music: t.music || 'keep', mood: t.mood || null, fade: !!t.fade } : null,
    };
  });
}
// does the map still look like its snapshot? Worked out again only after the map changed (not on every update)
const mapRev = new Map(); // mapId -> changes so far (map commands and undo)
const bumpRev = (id) => mapRev.set(id, (mapRev.get(id) || 0) + 1);
// 4.4: how a new map arrives on the table, and how Talk looks
const TRANSITIONS = ['ink', 'fade', 'smoke', 'parchment', 'embers', 'stone', 'meadow', 'city', 'winter', 'sand'];
const TALK_LOOKS = ['ink', 'smoke', 'parchment', 'embers', 'stone', 'meadow', 'city', 'winter', 'sand'];
// Prototype 7: one style for the table. A style is one of the four looks, or a variant of one (drawn the same way, in
// other colours): Options → Looks picks the table's style, and a new map, Talk, the turn order and the round's banner
// follow it unless one of them is given a style of its own (settings.looks; 'style' = follows; a new map can also 'fade').
const TABLE_STYLES = { ink: 'ink', blood: 'ink', smoke: 'smoke', arcane: 'smoke', parchment: 'parchment', old: 'parchment', embers: 'embers', witchfire: 'embers', stone: 'stone', ice: 'stone', meadow: 'meadow', autumn: 'meadow', city: 'city', slums: 'city', winter: 'winter', christmas: 'winter', sand: 'sand', ash: 'sand',
  dungeon: 'dungeon', necro: 'necro', bloodcrypt: 'necro', forest: 'forest', jungle: 'forest',
  neon: 'neon', glitch: 'glitch', data: 'data', lockdown: 'lockdown', crime: 'crime', corp: 'corp' }; // (Prototype 27) // (Prototype 9: the regions; 10: winter, sand) // id → the look it is drawn with
const LOOK_PARTS = ['map', 'talk', 'init', 'round'];
// (Glinn, after Beta 3.70) what a new Tablescape starts with: a new map, the turn order and the round's banner in Embers,
// Conversation on Dirty parchment. Only where nothing was ever set: a campaign and an installed app keep what they have
const LOOKS_FIRST = { map: 'embers', talk: 'old', init: 'embers', round: 'embers' };
function lookFor(which) { // → { id, base, variant }
  const own = (settings.looks || {})[which];
  if (which === 'map' && own === 'fade') return { id: 'fade', base: 'fade', variant: null };
  const id = TABLE_STYLES[own] ? own : TABLE_STYLES[settings.tableStyle] ? settings.tableStyle : 'ink';
  const base = TABLE_STYLES[id];
  return { id, base, variant: id === base ? null : id };
}
const stylesNow = () => Object.fromEntries(LOOK_PARTS.map((k) => [k, lookFor(k)]));
const transitionOf = () => lookFor('map').base;
const iconLook = () => (settings.icons === 'plain' ? 'plain' : 'own');
const snapCheck = new Map(); // mapId -> { key, changed }
function snapChanged(m, s) {
  const key = `${s.id}|${s.t}|${mapRev.get(m.id) || 0}`;
  const c = snapCheck.get(m.id);
  if (c && c.key === key) return c.changed;
  const changed = !mapstate.sceneMatches(m, s.data);
  snapCheck.set(m.id, { key, changed });
  return changed;
}
// F1 to F8 and "next": the snapshots of the map on the table (or of the one open here)
function snapMap(mapId) {
  if (mapId) return store.map(mapId);
  const live = store.map(state.liveMapId);
  if (player && live && snapsOf(live).length) return live;
  const ed = store.map(state.editMapId);
  return ed && snapsOf(ed).length ? ed : null;
}

// Rounds belong to the map on the table (or the one being edited when nothing is on the table).
const combatMap = () => (state.init && state.init.running && store.map(state.init.mapId)) || store.map(state.liveMapId) || store.map(state.editMapId);
// YI9: a fight is prepared on the map on the GM's screen (also while another one is on the TV); Start binds it there
const prepMap = () => store.map(state.editMapId) || combatMap();
function combatInfo() {
  const m = combatMap();
  if (!m) return null;
  return { mapId: m.id, name: m.name, n: m.round.n, show: m.round.show, counting: m.spells.filter((s) => s.rounds != null).length };
}

// ---------- Spotify (spotify.js): the GM's own Spotify as a remote ----------
let Spotify = null;
let RoomLights = null; // Beta 3: the lamps around the table (roomlights.js)
let Remote = null; // Beta 4: phones and tablets as remotes (remote.js)
// (Glinn, 4 Dec 2026) Record a loop of the TV: an MP4 of what the TV shows, in VideosTablescape (loop-record.js)
const LoopRec = createLoopRecorder({
  folder: () => (TEST_DIR ? path.join(TEST_DIR, 'videos') : path.join(app.getPath('videos'), 'Tablescape')),
  tell: (m) => { if (gm && !gm.isDestroyed()) gm.webContents.send('loop', m); },
  log: (msg) => applog.log.info(msg),
});
let loopKey = null; // (what was on the TV when the recording began: a change stops it)
// (batch 3, S11) a stack counts as one map here: a change of floor does not cancel a running recording
const tvKey = () => `${(() => { const f = floorsOf(state.liveMapId); return f ? `stack:${(store.map(state.liveMapId).floor || {}).stack}` : state.liveMapId; })()}|${(state.atlas && state.atlas.id) || ''}|${!!state.blackout}|${!!(player && !player.isDestroyed())}`;
let Players = null; // Prototype 1: the players move their tokens from their phones (players.js)
let spotifyNow = null; // what Spotify plays now (from its last answer)
const spotifyMood = (id) => (settings.spotify.moods || []).find((m) => m.id === id) || null;
function spotifyState() {
  const i = Spotify ? Spotify.info() : { linked: false };
  const sp = settings.spotify || {};
  return { ...i, moods: sp.moods || [], device: sp.device || '', deviceName: sp.deviceName || '', volume: sp.volume ?? null, duck: sp.duck ?? 0.4, playingMood: state.spotifyMood || null, fightMood: !!state.spotifyFight };
}
// (audit 25 Dec 2026) what Mute paused is played on at Unmute only while nothing else was asked of Spotify since: played or
// stopped by hand, a fight over, home or the session ended. Unmute used to start the old music again after all of these
function spotifyUnquiet() { state.spotifyQuieted = false; clearTimeout(spotifyQuietT); spotifyQuietT = null; spotifyWant = null; }
// (Glinn 25 Dec 2026) a mood that starts by itself (a fight, a trigger, a cue, a snapshot) while the table is muted is only noted
// and starts at Unmute: { id, fight, prev }, the last one wanted (prev: what a fight's mood took the place of, should the fight end
// before). Anything asked of Spotify by hand meanwhile forgets it
let spotifyWant = null;
function spotifyAuto(id) {
  if (!state.quiet) { spotifyPlay(id).catch(() => {}); return null; }
  return (spotifyWant = { id, fight: false, prev: null, over: spotifyWant }); // (over: what it took the place of, should its trigger be taken back)
}
// a trigger taken back before Unmute: its note goes, and what it took the place of waits again
function spotifyUnnote(notes) {
  for (const n of notes || []) n.off = true;
  if (!notes || !spotifyWant) return;
  const under = (n) => { while (n && (n.off || n.fight)) n = n.fight ? n.prev : n.over; return n || null; }; // (a fight's note down there: that fight is over)
  let w = spotifyWant; while (w && w.off) w = w.over;
  if (!w || !w.fight) { spotifyWant = w || null; return; }
  const prev = under(w.prev);
  if (!fightSpotifyWas) { spotifyWant = prev; return; }
  if (prev !== w.prev) fightSpotifyBefore = prev ? prev.id : state.spotifyQuieted && !state.spotifyFight ? state.spotifyMood : null; // (a fight's mood came on top of it)
  spotifyWant = { id: fightSpotifyId, fight: true, prev };
}
// Unmute: what was noted, if its mood is still there
function spotifyWanted() {
  const w = spotifyWant; spotifyWant = null;
  const mood = w && spotifyMood(w.id);
  if (!mood) return false;
  spotifyUnquiet();
  if (w.fight) fightSpotifyStart(mood); else spotifyPlay(mood).catch(() => {});
  return true;
}
async function spotifyPlay(id, o = {}) {
  const mood = typeof id === 'object' && id ? id : spotifyMood(id);
  if (!mood || !Spotify) return { ok: false, error: 'No such mood' };
  const sp = settings.spotify;
  const paused = state.spotifyQuieted; spotifyWant = null;
  const r = await Spotify.play(mood, { device: sp.device || null, volume: sp.volume ?? undefined });
  if (r.ok && paused) { const w = spotifyWant; spotifyUnquiet(); spotifyWant = w; } // (w: noted while this one was on its way)
  if (r.ok) { state.spotifyMood = mood.id || null; if (!o.fight) state.spotifyFight = false; broadcastGm(); }
  return r;
}
async function spotifyStop() {
  if (!Spotify) return { ok: false };
  spotifyUnquiet();
  const r = await Spotify.stop();
  state.spotifyMood = null;
  state.spotifyFight = false;
  broadcastGm();
  return r;
}
// a fight with Spotify as its music: the chapter's mood starts with the fight and fades out after it
let fightSpotifyWas = false;
let fightSpotifyBefore = null; // YL24: the mood that played before the fight, played again after it
let spotifyQuietT = null; // YL38: Spotify pauses when the Mute fade ends
let fightSpotifyFailed = false; // YL34: Spotify could not play the fight's mood: the chapter's file plays instead
let fightSpotifyId = null; let fightSpotifyCh = null; // (Glinn 25 Dec 2026) the fight's mood, and the chapter it came from
function fightSpotifyStart(mood) {
  state.spotifyFight = true; spotifyPlay(mood, { fight: true }).then((r) => {
    if (r && r.ok) { state.spotifyFight = true; return; }
    if (!fightSpotifyWas || fightSpotifyId !== mood.id) return;
    // (YL34) Spotify closed, no device or an error: the GM hears why, and the chapter's fight file plays
    fightSpotifyFailed = true; state.spotifyFight = false; fightSpotifyBefore = null;
    if (gm && !gm.isDestroyed()) gm.webContents.send('event', { kind: 'toast', text: (r && r.error) || 'Spotify could not play the fight music', ms: 6000, spotify: !!(r && r.noDevice) });
    sendSound(); broadcastGm();
  }).catch(() => {});
}
function syncSpotifyFight() {
  const mood = player ? fightMood() : null;
  const on = !!(mood && fighting());
  const ch = on ? fightMoodChapter() : null; const chId = ch ? ch.id : null;
  if (on === fightSpotifyWas) {
    // (Glinn 25 Dec 2026) the table's map changed to one of another chapter: its fight mood takes over. The same mood plays on;
    // music picked or stopped by hand during the fight stays as it is
    if (!on || chId === fightSpotifyCh) return;
    fightSpotifyCh = chId;
    if (mood.id === fightSpotifyId) return;
    fightSpotifyId = mood.id;
    if (!(spotifyWant ? spotifyWant.fight : state.spotifyFight || fightSpotifyFailed)) return;
    fightSpotifyFailed = false;
    if (state.quiet) spotifyWant = { id: mood.id, fight: true, prev: spotifyWant ? spotifyWant.prev : null }; else fightSpotifyStart(mood);
    return;
  }
  fightSpotifyWas = on;
  fightSpotifyFailed = false;
  fightSpotifyId = on ? mood.id : null; fightSpotifyCh = chId;
  if (on) {
    // (muted: what Mute paused, or what waits for Unmute, counts as playing)
    const was = spotifyWant ? spotifyWant.id : !state.spotifyFight && ((spotifyNow && spotifyNow.playing) || state.spotifyQuieted) ? state.spotifyMood : null;
    fightSpotifyBefore = was && spotifyMood(was) ? was : null;
    if (state.quiet) spotifyWant = { id: mood.id, fight: true, prev: spotifyWant }; else fightSpotifyStart(mood);
    return;
  }
  const back = fightSpotifyBefore; fightSpotifyBefore = null;
  if (spotifyWant && spotifyWant.fight) spotifyWant = spotifyWant.prev; // (its music never started: over before Unmute)
  if (!state.spotifyFight) return; // (a mood picked by hand during the fight stays)
  if (!state.quiet) { if (back) spotifyPlay(back); else spotifyStop(); return; }
  const low = back ? { id: back, fight: false, prev: null, over: null } : null; const next = spotifyWant || low;
  if (low && spotifyWant) { let n = spotifyWant; for (let x; (x = n.fight ? n.prev : n.over);) n = x; n[n.fight ? 'prev' : 'over'] = low; } // (under a trigger's mood, should that be taken back)
  // (muted: the fight's music does not come back at Unmute; what was there before it does)
  spotifyStop(); spotifyWant = next;
}

// Speed 5 (WE1): the session log (up to half a million characters) went to the GM screen with every state. It goes
// when it changed; otherwise the screen is told it is as it was and keeps the text it has. A state the screen asks
// for itself brings it whole.
let notesSent = null; // what the GM screen has: campaign, when it last changed, its length
function notesOnce(sum) {
  if (!sum || !sum.notes) return sum;
  const sig = `${sum.id}|${sum.notes.changed}|${sum.notes.text.length}`;
  if (notesSent === sig) { const { text, ...rest } = sum.notes; return { ...sum, notes: { ...rest, same: true } }; }
  notesSent = sig;
  return sum;
}
function gmState() {
  const edit = store.map(state.editMapId);
  const v = view();
  return {
    screen: state.screen,
    view: v,
    table: tableInfo(),
    campaign: notesOnce(campaignSummary()),
    trigOn: trigOnIds(), // (XA2: the triggers that are on: a click takes them back)
    trigWait: [...trigOn].filter(([, o]) => { const u = trigUndo.get(o.key); return !!(u && u.waiting && !u.stopped); }).map(([id]) => id), // (YG10: running, in a wait)
    atlas: atlasInfo(), // Beta 3.11
    atlasMap: store.isAtlas(state.atlasEdit) ? forWindow(gm, store.map(state.atlasEdit)) : null, // Beta 3.12: the Map table's map
    editMapId: edit ? edit.id : null,
    map: edit ? forWindow(gm, edit) : null,
    floorMove: state.floorMove && edit && state.floorMove.to === edit.id && Date.now() - state.floorMove.at < 3000 ? state.floorMove : null, // (Floors)
    floorBusy: floorMoving() > 0 || !!state.floorPending, // (batch 2: the arrows show busy while a move runs or a press waits)
    below: belowFor(gm, edit), // (Floors; batch 3: only when it changed)
    history: edit ? store.history(edit.id).state : { canUndo: false, canRedo: false },
    combat: combatInfo(),
    lights: RoomLights ? RoomLights.view() : null,
    remote: Remote ? { ...Remote.view(), allowed: settings.remote.allowed !== false, decks: settings.remote.decks, presets: DECK_PRESETS, presetLimits: DECK_CUSTOM } : null,
    timer: state.timer,
    talk: talkInfo(),
    show: state.show, // Beta 3.2: tokens shown to the table
    handout: handoutInfo(),
    handouts: handoutsInfo(), // Prototype 26: everything that lies on the table, with how each lies
    partyBag: bagInfo(), // the Party bag: what the party has (and the players' phones show)
    handoutSpreads: hoSpreads().map((x) => ({ id: x.id, name: x.name, count: x.items.length })), // Beta 3.6
    handoutMax: HO_MAX,
    handoutSeen: state.handoutSeen || [], // Prototype 25: shown so far this session, newest first
    talkSeen: state.talkSeen || [], // who was in a conversation this session, newest first
    brk: state.brk,
    netrun: netrunInfo(), // (6 Dec 2026: the GM's view shows the NET as the TV does)
    init: initInfo(true),
    chars: charCards(),
    loops: LOOPS, // (Map sounds: the file each sound of Effects → Sounds plays)
    pcTokens: edit ? pcTokens(edit) : {}, // Prototype 17: which tokens are players'
    update: { ...state.update, current: PKG.version, currentLabel: LABEL }, // Prototype 20
    players: Players ? { ...Players.view(), join: !!state.join, joinUntil: state.join ? state.join.until : null } : null, // Prototype 1 (joinUntil, Beta 3.15: for the row under the preview)
    trails: Players ? Players.trails() : [], // Prototype 6: the squares walked this turn
    cursors: Players ? Players.cursors() : [], // (12 Dec 2026: the phones' cursors and Aim)
    partyLoose: partyLoose().length, // 4.7: the party's pictures outside the Party folder
    settings: {
      sfxOn: settings.sfxOn, sfxVolume: settings.sfxVolume, burstSeconds: settings.burstSeconds, sfxMap: sfxNames(),
      seats: settings.seats, handout: handoutPrefs(), talk: { ...settings.talk, look: lookFor('talk').base }, tableStyle: TABLE_STYLES[settings.tableStyle] ? settings.tableStyle : 'ink', looks: Object.fromEntries(LOOK_PARTS.map((k) => [k, (settings.looks || {})[k] || 'style'])), initAuto: settings.initAutoSort !== false, portraitMirror: settings.portraitMirror, portraitSize: settings.portraitSize || {}, portraitOffset: settings.portraitOffset || {}, portraitFx: settings.portraitFx || {}, boardVolume: settings.boardVolume, weatherPresets: settings.weatherPresets, wetLooks: settings.wetLooks || [],
      hudScale: settings.hudScale || 1, uiScale: settings.uiScale || 1, corners: settings.corners === 'round' ? 'round' : 'sharp', icons: iconLook(), askNotes: settings.askNotes !== false, joinMsg: joinMsg(),
      round: roundLook(), mapTransition: transitionOf(), initShow: settings.initShow !== false, initFoes: settings.initFoes === 'enemy' ? 'enemy' : 'names', initCount: Number(settings.initCount) || 0, rules: FXDATA.rulesOf(settings.rules).id,
      measuringPerformance: !!bench, ...perfState(), quality: settings.quality || 'high', gmAnim: ['smooth', 'light', 'still', '20', '30'].includes(settings.gmAnim) ? settings.gmAnim : 'light', gmFx: ['smooth', 'light', 'still', '20', '30'].includes(settings.gmFx) ? settings.gmFx : 'light', animDraw: drawChoice(),
      soundOut: settings.soundOut || '', soundOutLabel: settings.soundOutLabel || '', fxOut: settings.fxOut ?? null, fxOutLabel: settings.fxOutLabel || '',
      duck: settings.duck !== false, fightAuto: settings.fightAuto !== false,
      picture: pictureFor(v.tvKey), fpsWatch: settings.fpsWatch !== false, spellGpu: settings.spellGpu !== false, buildWide: settings.buildWide !== false, mapQuality: settings.mapQuality || {},
      liveQuality: qualityFor(state.liveMapId), editQuality: detailQuality(perfState().dmDetail),
      momentStars: settings.momentStars || [], momentSounds: momentSoundNames(), boardVolumeNow: settings.boardVolume ?? 0.8, momentLook: settings.momentLook || {}, soundPads: settings.soundPads || {}, padStarsKept: !!settings.padStarsKept,
      tokens: tokenLook(), fogWalls: settings.fogWalls !== false,
      tokCols: tokColsOf(edit),
      videoPath: VIDEO_PATHS.includes(settings.videoPath) ? settings.videoPath : 'noOverlay', videoPathNow: VIDEO_PATH_NOW, // 4.11.3
    },
    spotify: spotifyState(),
    testPicture: state.testPicture || false,
    moments: state.moments,
    onTv: tableRuns(), // (22 Dec 2026: the rows under the preview: areas and travel)
    board: state.board, // (I8: the Soundboard's pads show what plays)
    dice: state.dice, diceLog: state.diceLog,
    sound: { quiet: !!state.quiet, fightNow: !!state.fightNow, chMuted: Object.keys(state.chMuted), fighting: !!(player && (fightTrack() || fightMood()) && fighting()), now: tableSoundNow(), mix: tableMix(), table: tableSounds(), lost: state.speakerLost && (state.speakerLost.music || state.speakerLost.fx) ? { ...state.speakerLost } : null },
  };
}

// F6 (open point): what sounds on the table now, for the row under the preview (as soundState decides it): the fight
// music in a fight; else the live map's own sounds, its video's sound, or the chapter's ambience
function tableSoundNow() {
  if (!player) return null;
  const live = store.map(state.liveMapId);
  if (!live) return null;
  const f = fightTrack(); const fm = fightMood();
  if (fighting() && (f || fm)) return { kind: 'fight', name: f ? f.name : (fm && fm.name) || 'Fight music', volume: f ? f.volume ?? 0.6 : null, byHand: !!state.fightNow && !(state.init && state.init.running) };
  const own = live.layers.filter((l) => l.role === 'audio' && !l.hidden);
  const on = own.filter((l) => !l.muted && !l.missing && l.url);
  if (on.length) return { kind: 'map', name: on.map((l) => l.name).join(', '), volume: on.length === 1 ? on[0].volume ?? 0.6 : null, ids: on.map((l) => l.id), mapId: live.id };
  if (live.bg && live.bg.kind === 'video' && (live.bg.volume || 0) > 0) return { kind: 'video', name: 'Video sound', volume: live.bg.volume, mapId: live.id };
  const amb = ambienceFor(live);
  if (amb) { const ch = store.chapterOf(live.id); return { kind: 'chapter', name: (ch && ch.ambience && ch.ambience.name) || 'Ambience', volume: amb.volume, chapterId: ch && ch.id }; }
  return null;
}

// (22 Dec 2026, Glinn: "the crowd noises and other effect noises should go to the display below the map along with a
// small volume slider") every sound of the table that goes on, for the rows under the preview: the fight's music alone,
// else the live map's own sounds, its video's, the chapter's ambience, its crowds' and its traffic's murmur. One muted
// stays in the list: its row brings it back
const vidHush = new Map(); // map id → the volume of its video before it was muted there
function tableMix() {
  const live = player ? store.map(state.liveMapId) : null;
  if (!live) return [];
  const f = fightTrack(); const fm = fightMood(); const out = [];
  const ch = store.chapterOf(live.id);
  if (fighting() && (f || fm)) {
    const fc = store.chapterOf((state.init && state.init.running && state.init.mapId) || live.id);
    out.push({ k: 'fight', kind: 'fight', name: f ? f.name : (fm && fm.name) || 'Fight music', volume: f ? f.volume ?? 0.6 : null, chapterId: fc && fc.id, byHand: !!state.fightNow && !(state.init && state.init.running) });
    if (f) return out; // (under a file of the chapter the rest waits)
  }
  const own = live.layers.filter((l) => l.role === 'audio' && !l.hidden && !l.missing && l.url);
  for (const l of own) out.push({ k: `m:${l.id}`, kind: 'map', id: l.id, name: l.name, volume: l.volume ?? 0.6, muted: !!l.muted });
  if (live.bg && live.bg.kind === 'video') {
    const v = live.bg.volume || 0; if (v > 0) vidHush.delete(live.id);
    if (v > 0 || vidHush.has(live.id)) out.push({ k: 'video', kind: 'video', name: 'Video sound', volume: v > 0 ? v : vidHush.get(live.id), muted: !(v > 0) });
  }
  if (ch && ch.ambience && !ch.ambience.missing && !own.some((l) => !l.muted)) out.push({ k: 'chapter', kind: 'chapter', name: ch.ambience.name || 'Ambience', volume: ch.ambience.volume ?? 0.5, muted: !!state.chMuted[ch.id], chapterId: ch.id });
  if (settings.sfxOn !== false) {
    for (const [k, name, heard] of [['crowd', 'Crowd', crowdSound], ['traffic', 'Traffic', trafficSound]]) if (heard(live) > 0) { const o = (live.murmur || {})[k] || {}; out.push({ k, kind: k, name, volume: o.vol ?? 1, muted: !!o.muted }); }
  }
  if (Hearing.any(live)) { const H = live.hear || {}; out.push({ k: 'placed', kind: 'placed', name: 'Placed', volume: H.vol ?? 1, muted: !!H.muted }); } // (Map sounds: one row for all of them)
  return out;
}
// the areas that count rounds on the table's map (the one that ends first on top), and its travelling
function tableRuns() {
  const live = player ? store.map(state.liveMapId) : null;
  if (!live) return null;
  const left = (sp) => (sp.duration ? Math.max(1, sp.duration - sp.rounds + 1) : null);
  const areas = live.spells.filter((sp) => sp.rounds != null).map((sp) => ({ id: sp.id, name: sp.name, left: left(sp), round: sp.rounds, hidden: !!sp.hidden }))
    .sort((a, b) => (a.left ?? 1e6) - (b.left ?? 1e6));
  const tr = live.travel; const fight = !!(state.init && state.init.running && state.init.mapId === live.id);
  return { mapId: live.id, areas, travel: tr && (tr.sq || tr.go) && !floorsOf(live.id) ? { on: !!(fight ? tr.fight : tr.go), fight } : null };
}

// YL4: the sounds of the map on the table, for the Ambience panel while the GM has another map open
function tableSounds() {
  if (!state.liveMapId || state.liveMapId === state.editMapId) return null;
  const live = store.map(state.liveMapId);
  if (!live) return null;
  const ch = store.chapterOf(live.id);
  const own = live.layers.filter((l) => l.role === 'audio' && !l.hidden);
  return { mapId: live.id, name: live.name, sounds: own.map((l) => ({ id: l.id, name: l.name, volume: l.volume ?? 0.6, muted: !!l.muted, missing: !!l.missing })),
    video: live.bg && live.bg.kind === 'video' ? live.bg.volume || 0 : null,
    placed: Hearing.any(live) ? { volume: (live.hear || {}).vol ?? 1, muted: !!(live.hear || {}).muted } : null,
    ambience: !own.some((l) => !l.muted && !l.missing) && ch && ch.ambience ? { chapterId: ch.id, name: ch.ambience.name, volume: ch.ambience.volume ?? 0.5, missing: !!ch.ambience.missing } : null };
}

function ambienceFor(liveMap) {
  if (!liveMap) return null;
  const hasOwn = liveMap.layers.some((l) => l.role === 'audio' && !l.hidden && !l.muted && !l.missing); // (YL19: a muted map sound gives the chapter's ambience back) (audit 25 Dec 2026: one whose file is gone too; the table was silent)
  if (hasOwn) return null; // a map's own sounds replace the chapter ambience
  const ch = store.chapterOf(liveMap.id);
  if (!ch || !ch.ambience || ch.ambience.missing || state.chMuted[ch.id]) return null; // (YL20: silenced for a while)
  return { url: ch.ambience.url, volume: ch.ambience.volume ?? 0.5, key: ch.ambience.path };
}

// What the sound window should play right now (see sound-engine.js)
function fightTrack() {
  const id = (state.init && state.init.running && state.init.mapId) || state.liveMapId || state.editMapId;
  const ch = id ? store.chapterOf(id) : null;
  return ch && ch.fight && !ch.fight.missing && !(fightMood() && !fightSpotifyFailed) ? ch.fight : null; // (YL34: the file plays when Spotify is not linked or could not play)
}
// a chapter's fight music can be a Spotify mood instead of a file
// (Glinn 25 Dec 2026: the chapter of the map on the table comes first; a turn order that runs on a map of another chapter kept its mood)
function fightMoodChapter() {
  if (!Spotify || !Spotify.linked()) return null;
  for (const id of [state.liveMapId, (state.init && state.init.running && state.init.mapId) || state.liveMapId || state.editMapId]) {
    const ch = id ? store.chapterOf(id) : null;
    if (ch && ch.fightMood && spotifyMood(ch.fightMood)) return ch;
  }
  return null;
}
function fightMood() { const ch = fightMoodChapter(); return ch ? spotifyMood(ch.fightMood) : null; }
const fighting = () => !!state.fightNow || (!!(state.init && state.init.running) && settings.fightAuto !== false);
// (audit 25 Dec 2026) an area the TV does not show: hidden, or carried by a hidden token (scene-view.js shown). Its sound and the lamps' flash gave the token away
const spellUnseen = (map, sp) => !!sp && (!!sp.hidden || !!(sp.attachTo && (map.layers.find((l) => l.id === sp.attachTo) || {}).hidden));
function soundState() {
  const open = !!player;
  const live = open ? store.map(state.liveMapId) : null;
  const f = fightTrack();
  return {
    open,
    device: settings.soundOut || '',
    fxDevice: settings.fxOut == null ? settings.soundOut || '' : settings.fxOut,
    quiet: !!state.quiet,
    duck: settings.duck !== false,
    blackout: !!state.blackout,
    mapId: live ? live.id : null,
    ambience: ambienceFor(live),
    mapSounds: live ? live.layers.filter((l) => l.role === 'audio' && l.url).map((l) => ({ id: l.id, url: l.url, volume: l.volume ?? 0.6, muted: !!l.muted || !!l.hidden })) : [],
    fight: open && f && fighting() ? { url: f.url, volume: f.volume ?? 0.6, key: f.path } : null,
    // while Spotify plays (started from Tablescape or not), the ambience dips to this level
    spotify: open && Spotify && Spotify.linked() && spotifyNow && spotifyNow.playing ? Math.min(1, Math.max(0, settings.spotify.duck ?? 0.4)) : null,
    sfx: {
      on: settings.sfxOn, volume: settings.sfxVolume,
      map: Object.fromEntries(Object.entries(settings.sfxMap || {}).filter(([, p]) => library.there(p)).map(([k, p]) => [k, pathToFileURL(p).href])),
    },
    spells: live ? live.spells.map((sp) => ({ id: sp.id, t0: sp.t0, skin: sp.skin, name: sp.name, hidden: spellUnseen(live, sp), muted: !!sp.muted })) : [],
    netrun: open ? netrunSound() : null, // (6 Dec 2026)
    crowd: open && live ? murmurOf(live, 'crowd', crowdSound(live)) : 0, // (Crowd, 6 Dec 2026)
    traffic: open && live ? murmurOf(live, 'traffic', trafficSound(live)) : 0, // (Traffic, 8 Dec 2026)
    placed: open && live ? placedSound(live) : [], // (Map sounds, 1 Jan 2027)
  };
}
// ---------- Map sounds (1 Jan 2027): sounds placed on the map, heard by where the heroes stand (renderer/hearing.js) ----------
// the loop of the app each kind plays (renderer/sfx)
const LOOPS = Object.fromEntries(Hearing.KINDS.filter((k) => Hearing.loopFile(k.id)).map((k) => { const p = path.join(__dirname, 'renderer', 'sfx', Hearing.loopFile(k.id)); return [k.id, { name: k.label, path: p, url: pathToFileURL(p).href, app: true }]; }));
const loopUrl = (s) => (s.file ? (s.file.missing ? null : s.file.url) : (LOOPS[s.what] || {}).url || null);
// the middle of the TV's picture and its height, on the map
function tableEye(map) { const v = view().inches; const q = map.view || { x: 0, y: 0, zoom: 1 }; return { x: (v.w / 2 - q.x) / q.zoom, y: (v.h / 2 - q.y) / q.zoom, h: v.h / q.zoom }; }
// one player a file, however many sounds use it: as loud as all of them together, as dull as the loudest
function placedSound(map) {
  if (!Hearing.any(map)) return [];
  const H = map.hear || {}; const all = H.muted ? 0 : H.vol ?? 1; const by = new Map();
  for (const s of Hearing.levels(map, Object.keys(pcTokens(map)), tableEye(map))) {
    const url = loopUrl(s); if (!url) continue;
    const o = by.get(url) || { url, sum: 0, top: -1, f: 20000 }; by.set(url, o);
    o.sum += s.v * s.v; if (s.v > o.top) { o.top = s.v; o.f = s.f; }
  }
  return [...by.values()].map((o) => ({ url: o.url, v: Math.round(Math.min(1, Math.sqrt(o.sum)) * all * 1000) / 1000, f: Math.round(o.f / 10) * 10 }));
}
// while a token, a sound or the map is in the hand, and while the ground travels: the sound follows, at most 12 times a second
let soundT = null;
function soundSoon(ms = 80) { if (!soundT) soundT = setTimeout(() => { soundT = null; sendSound(); }, ms); }
function soundFollow(map) { if (map && map.id === state.liveMapId && Hearing.any(map)) soundSoon(); }
// (Crowd, 6 Dec 2026) the murmur of the crowds shown on the TV: louder with more of them and more people, never loud
// (6 Dec 2026) each crowd's Murmur (0 silent … 2 loud, 1 by itself) weighs its share: a crowd at 0 is not heard, all
// at 0 is silence; Amount counts at its look's 1× (FXDATA.CROWD: a crowd painted before was rewritten to match)
function crowdSound(map) {
  const shown = (map.fx || []).filter((f) => f.kind === 'region' && f.preset === 'crowd' && !f.hidden && !f.snd); // (one with a sound of its own is heard by where it is: placedSound)
  const loud = (f) => { const m = Number(f.murmur ?? 1); return Number.isFinite(m) ? Math.min(2, Math.max(0, m)) : 1; };
  const heard = shown.filter((f) => loud(f) > 0);
  if (!heard.length) return 0;
  const share = (f) => Math.min(2, (Number(f.density ?? 1) || 1) * FXDATA.crowdBase(f).dens);
  const much = heard.reduce((q, f) => q + share(f), 0);
  const level = Math.min(0.7, 0.3 + 0.15 * (much - 1) + 0.05 * heard.length);
  const m = heard.reduce((q, f) => q + share(f) * loud(f), 0) / much; // (the murmur of each, by its share)
  return Math.round(Math.min(1, level * m) * 100) / 100;
}
// (YL32) the map's own mute and volume for its crowd or traffic murmur (Sound → This map)
function murmurOf(map, which, v) {
  const o = (map.murmur || {})[which] || {};
  return o.muted ? 0 : Math.round(v * (Number.isFinite(o.vol) ? o.vol : 1) * 100) / 100;
}
// (Traffic, 8 Dec 2026) the engines of the traffic shown on the TV: a low hum, louder with more of it, never loud;
// each one's Engine hum (0 silent … 2 loud, 1 by itself) weighs its share
function trafficSound(map) {
  const loud = (f) => { const m = Number(f.hum ?? 1); return Number.isFinite(m) ? Math.min(2, Math.max(0, m)) : 1; };
  const heard = (map.fx || []).filter((f) => f.kind === 'region' && f.preset === 'traffic' && !f.hidden && !f.snd && loud(f) > 0);
  if (!heard.length) return 0;
  const share = (f) => Math.min(2, Number(f.density ?? 1) || 1);
  const much = heard.reduce((q, f) => q + share(f), 0);
  const level = Math.min(0.7, 0.32 + 0.15 * (much - 1) + 0.05 * heard.length);
  const m = heard.reduce((q, f) => q + share(f) * loud(f), 0) / much;
  return Math.round(Math.min(1, level * m) * 100) / 100;
}
// (6 Dec 2026) the NET's sound: its loops on the runner's turn (the map's own sounds quieter each floor), and the short
// sounds of jacking in and out, a new floor, Black ICE breaking (each once, by the moment it happened)
const netLoopHas = {};
function netrunSound() {
  const N = netrunInfo();
  if (!N) return null;
  const on = N.jacks.find((j) => j.active) || null;
  const lv = on ? NETRUN.sound(on.floor, on.n) : null;
  const cur = on ? on.floors[on.floor - 1] : null;
  const hits = [];
  for (const j of N.jacks) {
    if (j.since) hits.push({ key: `${j.id}:in:${j.since}`, t: j.since, sfx: 'jackin' });
    if (j.at && j.at !== j.since) hits.push({ key: `${j.id}:floor:${j.at}`, t: j.at, sfx: j.floor >= 5 ? 'glitch' : 'floor' });
    j.floors.forEach((f, i) => { if (f.dead && f.deadAt) hits.push({ key: `${j.id}:ice${i}:${f.deadAt}`, t: f.deadAt, sfx: 'icedeath' }); });
  }
  for (const o of N.outs) hits.push({ key: `${o.id}:out:${o.outAt}`, t: o.outAt, sfx: 'jackout' });
  // (7 Dec 2026) techno (floors 7-10) and whispers (11-12) only once their loops are there
  const has = (k) => { if (!(k in netLoopHas)) netLoopHas[k] = fs.existsSync(path.join(__dirname, 'renderer', 'sfx', `net_${k}.ogg`)); return netLoopHas[k]; };
  return { on: !!on, map: lv ? lv.map : 1, lp: lv ? lv.lp : 20000, hum: lv ? lv.hum : 0, beeps: lv ? lv.beeps : 0, drone: lv ? lv.drone : 0, techno: lv && has('techno') ? lv.techno : 0, technodeep: lv && has('technodeep') ? lv.technodeep : 0, whisper: lv && has('whisper') ? lv.whisper : 0, ice: !!(cur && cur.k === 'ice' && !cur.dead), hits };
}
let lastSound = '';
function sendSound() {
  syncSpotifyFight();
  if (!soundWin || soundWin.isDestroyed() || soundWin.webContents.isLoading()) return;
  const s = soundState();
  { const m = player && store.map(state.liveMapId); if (m && m.travel && Hearing.any(m) && require('./renderer/travel').moving(m.travel)) soundSoon(250); } // (Map sounds: the ground goes by)
  const sig = JSON.stringify(s);
  if (sig === lastSound) return;
  lastSound = sig;
  soundWin.webContents.send('sound:state', s);
}

// ---------- Beta 3.11: the atlas (the Cartographer) ----------
// World and regional maps belong to the campaign (campaigns.js: meta.atlas). The GM edits one like any map (it is the
// map being edited); on the TV it lies over the battlemap as an immersive view (table-atlas.js) until it is taken
// off, and the battlemap is there again as it was.
function atlasInfo() {
  if (!store.cur) return null;
  const A = store.atlas();
  return {
    world: A.world, look: A.look, on: state.atlas ? state.atlas.id : null, note: state.atlas && state.atlas.note ? state.atlas.note.id : null,
    // (Beta 3.12) the map the Map table works on, with its own Undo
    edit: store.isAtlas(state.atlasEdit) ? state.atlasEdit : null,
    history: store.isAtlas(state.atlasEdit) ? store.history(state.atlasEdit).state : { canUndo: false, canRedo: false },
    maps: A.maps.map((x) => {
      const m = store.map(x.id);
      return m ? { id: x.id, name: m.name, found: x.found, bgPath: m.bg ? m.bg.path : null, bgKind: m.bg ? m.bg.kind : null, missing: !!(m.bg && m.bg.missing),
        places: m.marks.filter((k) => k.kind === 'place').length, routes: m.marks.filter((k) => k.kind === 'route').length,
        to: [...new Set(m.marks.filter((k) => k.kind === 'place' && k.to).map((k) => k.to))] } : null; // (Beta 3.13: the maps its places lead to)
    }).filter(Boolean),
  };
}
// a world or regional map onto the TV, over the battlemap (which stays as it is underneath)
function atlasShow(id, p = {}) {
  if (!store.isAtlas(id) || !store.map(id)) return { ok: false, error: 'That map is not in the atlas' };
  // (Beta 3.13) from one world map into another, the TV travels: into the place that leads there ('in': the camera dives
  // into it, the mist closes, the region opens), or back out ('out': the region shrinks away, the mist closes, the map
  // it came from opens at the place that leads here and the camera pulls back)
  const prev = state.atlas && state.atlas.id !== id && store.map(state.atlas.id) ? state.atlas.id : null;
  const at = Date.now();
  let via = null;
  if (prev && p.via === 'in') { const mk = store.map(prev).marks.find((m) => m.kind === 'place' && m.id === p.place); via = { dir: 'in', x: mk ? mk.x : null, y: mk ? mk.y : null, at }; }
  if (prev && p.via === 'out') { const mk = store.map(id).marks.find((m) => m.kind === 'place' && m.to === prev); via = { dir: 'out', x: mk ? mk.x : null, y: mk ? mk.y : null, at }; }
  state.atlas = { id, at, note: null, via };
  store.structure('atlas.found', { id, found: true }); // (a map on the table is a map the party has)
  if (p.edit !== false) state.atlasEdit = id; // (Beta 3.12: the Map table follows; the battlemap editor stays on its map)
  const dark = keepsBlackout(); // (audit YO14)
  state.title = null; // (audit YO5: the world map takes the session's title off the table, as a battlemap does)
  tip('sent');
  openPlayer(); // (YV10: a table window hidden behind comes to the front)
  broadcast();
  return { ok: true, dark, label: `${store.map(id).name} is on the table${dark ? ' (blacked out) · B shows it' : ''}` };
}
function atlasForTable() {
  const a = state.atlas; const map = a && store.cur ? store.map(a.id) : null;
  if (!map) return null;
  const A = store.atlas();
  // (a place that leads to a map the party hasn't found is the GM's to know: the TV learns which maps are found)
  return { id: a.id, at: a.at, via: a.via || null, look: A.look, note: a.note, found: A.maps.filter((x) => x.found).map((x) => x.id), map: forWindow(player, map) };
}

// Speed 5 (WE3): the TV keeps a hidden view of the map you edit while another one is on the table, so that sending it
// is instant: its pictures and videos are loaded. That map went to the TV whole with every state, and the TV set it up
// again each time: every asset dragged on it cost the table twice (measured: 104 MB in three seconds, 8 pictures a
// second on the TV). What the hidden view is for only changes when the map's files do, so the map now goes when they
// change (or the table's size); otherwise the TV is told it is as it was. When the map goes onto the table it comes
// whole as the live map, as always.
const prepSent = new WeakMap(); // the TV window -> { sig }
// (batch 3, S10) the floor below and the deeper floors go to a window only when they changed: { id, same: true } else.
// Made of every change of those maps (store.touch, the fog, the drawn map), the stack's look and the fight's pictures
const belowSent = new WeakMap(); // window -> sig
const mapObj = new WeakMap(); let mapObjN = 0; // (a map object put in place of another, by an undo or a campaign opened again: new)
const objOf = (m) => { if (!mapObj.has(m)) mapObj.set(m, ++mapObjN); return mapObj.get(m); };
function belowFor(win, upper) {
  const b = win && upper ? floorBelow(upper.id) : null;
  if (!b) { if (win) belowSent.delete(win); return null; }
  const deeper = floorsDeeper(upper.id);
  const rv = (m) => [m.id, objOf(m), store.rev(m.id), mapRev.get(m.id) || 0, fogRev.get(m.id) || 0, m.os ? osRevOf(m) : 0, [...tokLooks(m)]];
  const sig = JSON.stringify([upper.id, rv(b), deeper.map(rv), floorLook(upper.id)]);
  if (belowSent.get(win) === sig) return { id: b.id, same: true };
  belowSent.set(win, sig);
  return { map: forWindow(win, b), look: floorLook(upper.id), deeper: deeper.map((x) => forWindow(win, x)) };
}
function prepFor(win, prep, v) {
  if (!win || !prep) { if (win) prepSent.delete(win); return null; }
  const b = prep.bg;
  const sig = JSON.stringify([prep.id, v.world, v.ppi, b ? [b.path, b.kind, b.sharp ? b.sharp.tiles.map((t) => t.path) : null, b.live ? b.live.path : null] : null, prep.layers.map((l) => `${l.path}|${l.kind}|${l.asVideo ? 1 : 0}`).sort()]);
  const was = prepSent.get(win);
  if (was && was.sig === sig) return { id: prep.id, same: true };
  prepSent.set(win, { sig });
  return forWindow(win, prep);
}
// (6 Dec 2026, Cyberpunk RED) the live map's jack-in points with a runner. On the runner's turn (or, without a turn order
// on this map, when the GM shows it) the TV shows the NET: active. What the players may not know yet is "?" (NETRUN.shown)
function netrunInfo() {
  const live = store.map(state.liveMapId);
  if (!live || FXDATA.rulesOf(settings.rules).id !== 'cpred') return null;
  // (7 Dec 2026) several runners in one architecture. The TV follows the one whose turn it is, else the one the GM follows
  const runsOf = (m) => (Array.isArray(m.runners) && m.runners.length ? m.runners : m.runner ? [{ id: m.runner }] : [])
    .filter((r) => live.layers.some((l) => l.id === r.id))
    .map((r) => (r.id === m.runner ? { id: r.id, floor: m.floor, meat: !!m.meat } : { id: r.id, floor: r.floor || 1, meat: !!r.meat }));
  const jacks = (live.marks || []).filter((m) => m.kind === 'jack' && runsOf(m).length);
  const outs = (live.marks || []).filter((m) => m.kind === 'jack' && !m.runner && m.outAt && Date.now() - m.outAt < 4000).map((m) => ({ id: m.id, outAt: m.outAt }));
  if (!jacks.length && !outs.length) return null;
  const I = state.init;
  const fight = !!(I && I.running && I.mapId === live.id);
  let turn = [];
  if (fight) { const u = initUnits(I).find((x) => x.list.some((e) => e.id === I.turn)); turn = u ? u.list.flatMap((e) => e.tokens) : []; }
  return {
    mapId: live.id, outs,
    sec: (live.marks || []).filter((m) => m.kind === 'sec' && SECD.wired(m.sec)).map((m) => ({ id: m.id, k: { dome: 'camera', sentry: 'turret' }[m.sec] || m.sec, x: m.x, y: m.y, a: m.a || 0 })), // (7 Dec 2026: cameras, turrets, sensors: the TV shows them in the NET. 8 Dec: what a Control Node runs; not cover, not traps)
    allies: live.layers.filter((l) => l.role === 'token' && playerOf(live.id, l)).map((l) => l.id), // (the players' tokens: a green mark in the NET)
    jacks: jacks.map((m) => {
      const R = runsOf(m); const cur = (fight && R.find((r) => turn.includes(r.id))) || R.find((r) => r.id === m.runner) || R[0];
      return {
        id: m.id, x: m.x, y: m.y, runner: cur.id, floor: cur.floor, n: m.floors.length, floors: NETRUN.shown(m), runners: R, meat: cur.meat,
        active: !cur.meat && (m.view === true || (fight && turn.includes(cur.id))), since: m.since || 0, at: m.at || 0, // (in Meatspace the table shows the map)
      };
    }),
  };
}
function tableState() {
  const live = store.map(state.liveMapId);
  const edit = store.map(state.editMapId);
  const perf = perfState();
  // Only prepare the editor map. Never hide the loading screen early.
  const allowPrep = perf.preloadMap !== 'off' && (perf.preloadMap === 'edit' || MEM_GB >= 12)
    && (perf.backgroundPrep || !live || state.blackout || !!state.title);
  const prep = allowPrep && edit && (!live || edit.id !== live.id) && !store.isAtlas(edit.id) ? edit : null; // (an atlas map is never a battlemap in waiting)
  const v = view();
  return {
    view: v,
    picture: pictureFor(v.tvKey),
    testPicture: state.testPicture || false,
    moments: state.moments,
    dice: state.dice,
    blackout: state.blackout,
    blackoutLook: state.blackout ? blackoutLook() : null,
    title: state.title,
    calibrating: state.calibrating ? { cardWidthIn: CARD_W_IN } : null,
    live: live ? forWindow(player, live) : null,
    floorMove: state.floorMove && live && state.floorGlide === live.id && state.floorMove.to === live.id && Date.now() - state.floorMove.at < 3000 ? state.floorMove : null, // (Floors; batch 3, M19: the GM's time limit)
    below: belowFor(player, live), // (Floors; batch 3: only when it changed)
    prep: prepFor(player, prep, v), prepQuality: prep ? qualityFor(prep.id) : null,
    ambience: ambienceFor(live),
    timer: state.timer,
    seats: settings.seats,
    hud: settings.hudScale || 1,
    hudSample: Date.now() < state.hudSampleUntil,
    tokens: tokenLook(), // 4.10
    tokCols: tokColsOf(live),
    roundLook: roundLook(),
    transition: settings.tvDetail < 0 ? 'fade' : state.quickSend && state.quickSend === state.liveMapId ? (state.floorGlide === state.liveMapId ? 'glide' : 'fade') : transitionOf(),
    styles: stylesNow(), // Prototype 7: the look and variant of a new map, Talk, the turn order, the round's banner
    perf, quality: qualityFor(state.liveMapId),
    spellGpu: settings.spellGpu !== false, // Second Builder (second-spell-warmup)
    icons: iconLook(),
    rules: FXDATA.rulesOf(settings.rules).id, // (5 Dec 2026: the campaign's ruleset: 5 ft or 2 m a square)
    animDraw: drawChoice(),
    soundOut: settings.soundOut || '', // background videos with sound play there too
    talk: talkInfo(),
    show: state.show, // Beta 3.2
    handout: handoutInfoTv(), // (6 Dec 2026: a text handout comes as its text and a key, never with its file's name)
    handouts: handoutsTv(),
    atlas: atlasForTable(), // Beta 3.11
    handoutStyle: TABLE_STYLES[settings.tableStyle] ? settings.tableStyle : 'ink', // Beta 3.6: they burn in and out in the table style's colour
    join: state.join, // Prototype 1
    calib: state.calib, // Prototype 2
    trails: Players ? Players.trails(true) : [], // Prototype 6 (audit YM6: not of a token the GM hides)
    cursors: Players ? Players.cursors(true) : [], // (12 Dec 2026)
    brk: state.brk,
    netrun: netrunInfo(), // (6 Dec 2026)
    init: initInfo(false),
    sfx: {
      on: settings.sfxOn, volume: settings.sfxVolume,
      map: Object.fromEntries(Object.entries(settings.sfxMap || {}).filter(([, p]) => library.there(p)).map(([k, p]) => [k, pathToFileURL(p).href])),
    },
  };
}

// 4.6.3: mode: where the round shows on the TV: 'auto' (in the turn order during a fight, else the badge), 'badge' (always
// the badge; the turn order without it), 'both', 'order' (only in the turn order), 'off' (never)
const ROUND_MODES = ['auto', 'badge', 'both', 'order', 'off'];
const roundLook = () => ({ x: settings.roundPos?.x ?? 0.07, y: settings.roundPos?.y ?? 0.07, size: settings.roundSize || 1.4, banner: settings.roundBanner !== false, mode: ROUND_MODES.includes(settings.roundMode) ? settings.roundMode : 'auto' });

// ---------- talk, initiative ----------
function talkInfo() {
  if (!state.talk) return null;
  return { ...state.talk, ...settings.talk, look: lookFor('talk').base, variant: lookFor('talk').variant, cast: state.talk.cast.map((c) => ({ ...c, scale: (settings.portraitSize || {})[c.path] || 1, offset: (settings.portraitOffset || {})[c.path] || null, mirror: !!(settings.portraitMirror || {})[c.path], fx: (settings.portraitFx || {})[c.path] || null })) };
}
// ---------- Beta 3.2: a token shown to the table ----------
// Right-click a token → Show to the table: on the TV its picture flies to the middle in an arc, turns once and flies
// back (table-show.js); the map dims around it. On its turn it stays facing each long side for about two seconds
// (only the near side when the players sit at one side: Options → Table → seats). More can join while it turns ("Add to the show"): they line
// up and turn together, and all fly back once the last one has turned once. A click on the GM screen or Esc brings
// them back at once. "Show and reveal": a hidden token is shown on the map from then on.
// state.show: { id, mapId, at, spinAt (the shared turn starts), endAt, phase: 'show' | 'back', ids: [layer ids],
//   turn (ms: one turn), sides (1 | 2: how many long sides it stops for) }
const SHOW_FLY = 1000; const SHOW_HOLD = 2000; const SHOW_MOVE = 1800; const SHOW_MAX = 6; // (as in table-show.js)
const showSides = () => (settings.seats === 'one' ? 1 : 2);
const showTurn = (sides) => (sides === 1 ? SHOW_HOLD + 2 * SHOW_MOVE : 2 * (SHOW_HOLD + SHOW_MOVE));
let showT = null;
function showNext() {
  clearTimeout(showT);
  const s = state.show;
  if (!s) return;
  showT = setTimeout(() => {
    if (state.show !== s) return;
    if (s.phase === 'show') showBack();
    else { state.show = null; broadcast(); }
  }, Math.max(0, s.endAt - Date.now()));
}
function showBack() {
  const s = state.show;
  if (!s || s.phase !== 'show') return false;
  s.phase = 'back';
  s.endAt = Date.now() + SHOW_FLY + 150;
  showNext();
  broadcast();
  return true;
}
function showDrop() { clearTimeout(showT); state.show = null; }

// ---------- initiative ----------
// state.init: { mapId, running, turn (an entry's id), show, entries, groups: { gid: { name } }, dropped: [keys left out by hand] }
// An entry: { id, name, pc, init (number | null), bonus, roll ({ d20, bonus } of its last roll), hidden (hidden by hand),
//   custom (renamed in the list), tokens: [layer ids], group (gid | null), vals: { columnId: value } }
// Preparing (running false) the list follows the party and the tokens on the map; Start adds the turn marker and rounds.
// Entries in a group sit side by side and share one turn and one initiative; each keeps its own HP and columns.
const INIT_COLS = { hp: 'HP', ac: 'AC', cond: 'Conditions', notes: 'Notes', num: 'Number', text: 'Text' };
let talkUndo = null; // (YK2) the conversation before the last End
const talkSnaps = new Map(); // (audit YK14) key → the conversation before one was taken out or pushed out: its order and speaker, for Undo
const talkSnap = (t) => { const key = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; talkSnaps.set(key, JSON.parse(JSON.stringify(t))); while (talkSnaps.size > 12) talkSnaps.delete(talkSnaps.keys().next().value); return key; };
let hoUndo = null; // (YK6) what lay on the table before a click alone, Clear or a spread, each in its place
let initUndo = []; // YI1, YI7: the turn-order steps that can be taken back, newest last, each with its own id (its toast's Undo names it)
let initUndoSeq = 0;
// (Glinn 25 Dec 2026: another map opened while a fight is prepared: its enemies lost their numbers, names, groups and order) what
// was prepared on each map left, brought back when that map is open again. Only in memory while the campaign is open, and only
// until that fight starts or is cleared
const initPrep = new Map(); // map id → { entries, groups, dropped }, the newest last
const prepKeys = (mapId) => { const f = floorsOf(mapId) || []; return [...initPrep.keys()].filter((k) => k === mapId || f.includes(k)); }; // (the floors of a stack share one)
const prepForget = (mapId) => { for (const k of prepKeys(mapId)) initPrep.delete(k); };
function prepKeep(I) {
  if (!I || I.running || !I.mapId) return;
  prepForget(I.mapId);
  initPrep.set(I.mapId, structuredClone({ entries: I.entries, groups: I.groups, dropped: I.dropped }));
}
// the list of a map open again: the enemies as they were left there; the players (and an enemy without a token that came along)
// as they are now, in their old places. ids: the tokens on the map. Returns whose number changed meanwhile (autoSort puts them right)
function prepBack(I, mapId, ids) {
  const S = initPrep.get(prepKeys(mapId).pop());
  if (!S) return null;
  prepForget(mapId);
  const live = I.entries.filter((e) => e.pc || !e.tokens.length);
  const now = new Map(S.entries.map((s) => [s, s.pc || !s.tokens.length ? live.find((e) => e.id === s.id) || (s.pc && live.find((e) => e.pc && e.name === s.name)) || null : null]));
  // players still in a group whose number changed: the enemies left behind go on as a group of their own, with their number
  const split = new Map();
  for (const [s, e] of now) if (e && s.group && e.group === s.group && e.init !== s.init && !split.has(s.group)) split.set(s.group, `g${Date.now().toString(36)}${(initSeq++).toString(36)}`);
  const gid = (g) => split.get(g) || g;
  for (const [a, b] of split) S.groups[b] = { ...S.groups[a] };
  I.groups = { ...S.groups, ...I.groups };
  const list = []; const fresh = new Set();
  const own = [mapId, ...(floorsOf(mapId) || [])]; // (an enemy without a token comes along to other maps, but comes back by itself only on the map it was added on: Start over there brought it back from the others)
  for (const [s, e] of now) {
    if (!e) { if (!s.pc && (s.tokens.length || own.includes(s.home))) list.push({ ...s, group: s.group && gid(s.group) }); continue; }
    if (e.init !== s.init) { if (e.init != null) fresh.add(e.id); } else if (s.group && !e.group) e.group = gid(s.group);
    list.push(e);
  }
  const there = new Set([...S.entries.flatMap((s) => (s.pc ? [] : s.tokens)), ...S.dropped]);
  for (const e of I.entries) {
    if (list.includes(e) || (!e.pc && (e.tokens.some((id) => there.has(id)) || list.some((x) => x.id === e.id)))) continue; // (a copy of a map has the same tokens: here this map's list counts)
    if (e.init != null && (!e.tokens.length || e.pc || e.tokens.some((id) => ids.has(id)))) fresh.add(e.id);
    list.push(e);
  }
  I.entries = list;
  I.dropped = [...new Set([...I.dropped.filter((d) => d.startsWith('pc:') || !ids.has(d)), ...S.dropped.filter((d) => !d.startsWith('pc:'))])];
  return { fresh, open: S.entries.some((s) => s.init == null) };
}
const initCols = (c = store.cur) => ((c && c.meta.initCols) || []).filter((x) => INIT_COLS[x.kind]);
const tokName = (t) => `${t.name}${t.n ? ` ${t.n}` : ''}`;
const baseName = (n) => String(n).replace(/\s*\d+$/, '').trim() || String(n);
const initNum = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Math.max(-99, Math.min(999, Math.round(Number(v)))));
const turnNum = (v) => { const n = Number(v); return initNum(v) == null ? null : Math.max(-99, Math.min(999, Math.round(n * 10) / 10)); }; // (Glinn 26 Dec 2026: its number in the turn order keeps one decimal: 12.5 goes between 12 and 13)
function hpOf(e) {
  const c = initCols().find((x) => x.kind === 'hp');
  const v = c && e.vals[c.id];
  return v && Number.isFinite(v.cur) ? v : null;
}
const isDown = (e) => { const v = hpOf(e); return !!v && v.cur <= 0; };
// turns: an entry alone or a group (its members side by side)
function initUnits(I) {
  const units = [];
  for (const e of I.entries) {
    const last = units[units.length - 1];
    if (e.group && last && last.gid === e.group) last.list.push(e);
    else units.push({ gid: e.group || null, list: [e] });
  }
  return units;
}
// a unit is skipped when all its members are NPCs at 0 HP (players at 0 HP still roll their death saves)
// YU3: and an enemy whose tokens were all removed from the fight's map (undoing the removal brings it back)
const isGone = (e) => { if (e.pc || !e.tokens || !e.tokens.length || !state.init) return false; const m = fightMap(store.map(state.init.mapId)); return !!m && !e.tokens.some((id) => m.layers.some((l) => l.id === id)); };
const unitOut = (u) => u.list.every((e) => !e.pc && (isDown(e) || isGone(e)));
function unitName(I, u, list = u.list) {
  if (!u.gid) return list[0].name;
  const custom = I.groups[u.gid] && I.groups[u.gid].name;
  if (custom) return custom;
  // Goblin ×3, or Goblin ×2 & Thorin for a mixed group
  const n = new Map();
  for (const e of list) n.set(baseName(e.name), [...(n.get(baseName(e.name)) || []), e]);
  return [...n].map(([b, es]) => (es.length > 1 ? `${b} ×${es.length}` : es[0].name)).join(' & ');
}
let initSeq = 0;
function newEntry(o) {
  return {
    id: `e${Date.now().toString(36)}${(initSeq++).toString(36)}`, name: String(o.name || '?').trim().slice(0, 40) || '?', pc: !!o.pc,
    init: turnNum(o.init), bonus: initNum(o.bonus) || 0, roll: null, hidden: !!o.hidden, custom: !!o.custom,
    tokens: Array.isArray(o.tokens) ? o.tokens.slice(0, 20) : [], group: o.group || null, vals: o.vals || {},
  };
}
// Beta 3.68: a monster token's line in the turn order: its own HP and AC first (the token sheet), else what the
// campaign remembers of its kind; a token with them brings the HP or AC column
function tokenVals(t, foe) {
  if (t.hp) needCol('hp');
  if (t.ac != null) needCol('ac');
  const vals = knownVals({ ...(foe || {}), ...(t.ac != null ? { ac: t.ac } : {}) });
  const hc = t.hp && initCols().find((x) => x.kind === 'hp');
  if (hc) vals[hc.id] = { cur: t.hp.cur, max: t.hp.max };
  return vals;
}
// I7: a trigger running: one step after another; a wait sets the next ones off later. The map's steps share one undo step.
const trigUndo = new Map(); // run key → what was there before (trigger.undo)
// XA2 (Glinn, 26 Nov 2026): a trigger is a switch. Clicked again (its mark, the Hotbar, Run), it takes back what that
// run did, and only that: its handout is put away, its portraits leave, its doors, lights and tokens go back to what
// each was, the time of day and the weather too, a countdown or a fight it started ends. Each step notes how to take
// itself back (u.back) and does so only where things are still as it left them: a door you closed by hand since stays
// closed. It is "on" only while something it did is still in effect (or it is still waiting): once you have put
// everything back by hand, the next click simply runs it again. Not the trigger's Undo (trigger.undo), which puts everything back as it was before the run and is right
// only seconds later. What cannot be taken back stays and is named: a snapshot, a revealed area, the room lights,
// Spotify. A trigger of sounds, screen effects and waits alone runs again on every click.
// (bug hunt MA3, 30 Nov 2026) a lasting screen effect that is ended or dropped takes its looping sound along (Dread's heartbeat)
function momentQuiet(m) { if (m && (Moments.BY[m.id] || {}).loopSound) sendEvent({ kind: 'stopone', key: `mo:${m.key}` }); }
const trigOn = new Map(); // trigger id → { key, sig } of the run that is "on" (this session only)
const trigSig = (tr) => JSON.stringify(tr.steps);
const trigCanBack = (s) => ['talk', 'handout', 'mood', 'weather', 'lights', 'music', 'doors', 'tokens', 'fight', 'timer'].includes(s.kind) || (s.kind === 'moment' && Moments.BY[s.id] && !Moments.BY[s.id].dur && s.id !== 'lightning');
const trigIsOn = (tr) => { const o = trigOn.get(tr.id); const u = o && trigUndo.get(o.key); return !!u && o.sig === trigSig(tr) && (!!u.waiting || u.soon > 0 || (u.back || []).some((b) => b.live())); }; // (soon: something of it is still on its way, as the portraits after the band)
// the triggers of the map being edited that are on (for your screen: their marks are lit)
function trigOnIds() { const out = []; for (const [id, o] of trigOn) { const mp = store.map(o.mapId); const tr = mp && (mp.triggers || []).find((x) => x.id === id); if (tr && trigIsOn(tr)) out.push(id); else if (!tr || !trigUndo.has(o.key) || o.sig !== trigSig(tr)) trigOn.delete(id); } return out; } // (forgotten only when it is gone or changed: one that is not in effect just now may be again in a moment)
function trigBack(m, tr) {
  const o = trigOn.get(tr.id); const u = o && trigUndo.get(o.key);
  trigOn.delete(tr.id);
  if (!u) return { ok: false };
  u.stopped = true; trigUndo.delete(o.key); // (a run still waiting goes no further)
  spotifyUnnote(u.noted);
  const key = `trb-${tr.id}-${Date.now()}`;
  const onMap = (type, q) => handle(type, { mapId: u.mapId, coalesce: key, stepLabel: `${tr.name} taken back`, ...q });
  for (const b of (u.back || []).slice().reverse()) { try { if (b.live()) b.undo(onMap); } catch (err) { applog.log.warn(`trigger ${tr.name}, taking back: ${err.message}`); } }
  broadcast();
  const stays = [...new Set(u.stays || [])];
  return { ok: true, back: true, label: `${tr.name} taken back${stays.length ? ` (${stays.join(', ')} ${stays.length === 1 ? 'stays' : 'stay'})` : ''}` };
}
// (Glinn: a trigger shows the same every time) how its handout lies (lay) and its portraits look (look: size, place,
// Bloodied and the rest, mirrored) are kept in the step: taken when it is set up (or on its first run) and put back on
// each run, whatever was changed by hand since
function portraitLook(p) {
  const off = (settings.portraitOffset || {})[p]; const fx = (settings.portraitFx || {})[p];
  return { size: (settings.portraitSize || {})[p] || 1, x: off ? off.x : 0, y: off ? off.y : 0, fx: fx ? { ...fx } : null, mirror: !!(settings.portraitMirror || {})[p] };
}
function portraitSet(p, L) {
  const put = (k, v) => { settings[k] = { ...(settings[k] || {}) }; if (v == null) delete settings[k][p]; else settings[k][p] = v; };
  put('portraitSize', Math.abs((L.size || 1) - 1) < 0.001 ? null : L.size);
  put('portraitOffset', L.x || L.y ? { x: L.x || 0, y: L.y || 0 } : null);
  put('portraitFx', L.fx && Object.keys(L.fx).length ? { ...L.fx } : null);
  put('portraitMirror', L.mirror ? true : null);
  clearTimeout(sizeSaveT); sizeSaveT = setTimeout(saveSettings, 600);
}
function withLook(s, onlyMissing) {
  if (s.kind === 'handout' && s.path && (!onlyMissing || !s.lay)) return { ...s, lay: hoLayout(s.path) };
  if (s.kind === 'talk') return { ...s, cast: s.cast.map((c) => (onlyMissing && c.look ? c : { ...c, look: portraitLook(c.path) })) };
  return s;
}
const lookMissing = (s) => (s.kind === 'handout' && s.path && !s.lay) || (s.kind === 'talk' && s.cast.some((c) => !c.look));
// (audit 25 Dec 2026) the session ended or home: a run still in a wait goes no further. Its sound, handout or portraits came minutes
// later, on the campaign's page or in the next evening
function trigHalt() { for (const u of trigUndo.values()) if (u.waiting || u.soon > 0) { u.stopped = true; u.waiting = false; u.soon = 0; } }
// (bug hunt MA2, 30 Nov 2026: u0, the run's own record, handed on over a wait. Taking a run back marks it stopped and
// forgets it, so looked up again after the wait it was not found, and the rest of the trigger ran all the same)
function runTrigger(m, tr, key, from, alphas = {}, u0 = null) {
  const u = u0 || trigUndo.get(key);
  const onMap = (type, q) => { const hh = store.history(m.id); const top0 = hh.topId(); const r = handle(type, { mapId: m.id, coalesce: key, stepLabel: tr.name, ...q }); if (r && r.ok !== false && u) { u.map = true; if (hh.topId() !== top0 || hh.topKey() === key) (u.steps || (u.steps = new Set())).add(hh.topId()); } return r; }; // (audit 25 Dec 2026: steps, the undo steps this run took)
  // (XA2) how this step is taken back, and what stays whatever happens
  const back = (live, undo) => { if (u) (u.back || (u.back = [])).push({ live, undo }); }; // (live: is what it did still so? undo: put that back)
  if (u) u.waiting = false;
  const stays = (what) => { if (u) (u.stays || (u.stays = [])).push(what); };
  const M = () => store.map(m.id);
  for (let i = from; i < tr.steps.length; i++) {
    if (u && u.stopped) return;
    const s = tr.steps[i];
    try {
      switch (s.kind) {
        case 'wait': if (u) u.waiting = true; setTimeout(() => { if (u && u.stopped) return; if (store.map(m.id)) runTrigger(m, tr, key, i + 1, alphas, u); }, s.s * 1000); broadcast(); return;
        case 'talk': {
          // (Glinn: as when the Conversation is used by hand) who is on stage and not wanted goes out the usual way; the
          // band comes first, the portraits follow as a click brings them, each with its own soft edge or not
          const fresh = !state.talk;
          { const mine = s.cast.map((c) => c.path).filter((p2) => !(state.talk && state.talk.cast.some((x) => x.path === p2))); // (XA2: those it brings leave again; an empty stage it set up goes)
            const there = (p2) => !!(state.talk && state.talk.cast.some((x) => x.path === p2));
            back(() => mine.some(there) || (fresh && !!state.talk && !state.talk.cast.length), () => { for (const p2 of mine) if (there(p2)) handle('talk.toggle', { path: p2, out: true }); if (fresh && state.talk && !state.talk.cast.length) handle('talk.off', {}); }); }
          for (const c of s.cast) if (c.look) portraitSet(c.path, c.look);
          handle('talk.on', {});
          if (s.mode === 'replace' && state.talk) for (const c of state.talk.cast.slice()) if (!s.cast.some((x) => x.path === c.path)) handle('talk.toggle', { path: c.path, out: true });
          const bring = () => { if (u && fresh) u.soon = Math.max(0, (u.soon || 0) - 1); if (u && u.stopped) return; for (const c of s.cast) if (!(state.talk && state.talk.cast.some((x) => x.path === c.path))) handle('talk.toggle', { path: c.path, alpha: c.path in alphas ? !!alphas[c.path] : c.alpha !== false }); };
          if (fresh) { if (u) u.soon = (u.soon || 0) + 1; broadcast(); setTimeout(() => { bring(); broadcast(); }, 600); } else bring(); // (XA2: until they are in, the trigger counts as on: a second click in that moment takes it back, and none comes in)
          break;
        }
        case 'handout':
          if (!s.path) break;
          if (s.to === 'phones') { // (the step that put it on the phones puts it into the Party bag, for the party)
            if (!bagHas(s.path)) { handle('handout.bag', { path: s.path }); back(() => bagHas(s.path), () => handle('handout.unbag', { path: s.path })); } // (XA2: out again, if it was not in before)
          } else {
            if (s.lay) hoKeep(s.path, s.lay); // (as the trigger keeps it, also when it already lies there)
            if (!hoShown(s.path)) { handle('handout.show', { path: s.path, add: true }); back(() => hoShown(s.path), () => handle('handout.hide', { path: s.path })); } else broadcast();
          }
          break;
        case 'snap': if (s.snap) { handle('snap.play', { id: s.snap }); stays('the snapshot'); } break; // (its transition too, as from the Snapshots panel)
        case 'mood': {
          const d = FXDATA.MOODS.find((x) => x.id === s.mood); if (!d) break;
          const was = { darkness: M().light.darkness, tint: M().light.tint, mood: M().light.mood || null };
          onMap('light.update', { darkness: d.darkness, tint: d.tint, mood: d.id, fade: true }); // (true: over FXDATA.CHANGE_S, as every change)
          back(() => { const L = M() && M().light; return !!L && L.mood === d.id && was.mood !== d.id; }, (on2) => on2('light.update', { ...was, fade: true })); // (only while it is still this time of day)
          break;
        }
        case 'weather': {
          const w = FXDATA.WEATHER.find((x) => x.label === s.name || x.id === s.name);
          const was = { name: M().weather.name, layers: structuredClone(M().weather.layers.filter((l) => !l.dying)) };
          const now = w ? w.label : 'None';
          onMap('weather.preset', w ? { name: w.label, layers: w.layers } : { name: 'None', layers: [] });
          back(() => { const W = M() && M().weather; return !!W && W.name === now && was.name !== now; }, (on2) => on2('weather.preset', was));
          break;
        }
        case 'moment': if (s.id) {
          const d = Moments.BY[s.id]; const had = state.moments.some((x) => x.id === s.id && !x.stop);
          const at = d && d.spot ? (s.at === 'mark' ? tr.at : s.at) : null; // (YG9: at the trigger's mark or a picked spot, with the look it was set up with)
          handle('moment.play', { id: s.id, toggle: false, mapId: m.id, ...(at && Number.isFinite(at.x) && Number.isFinite(at.y) ? { x: at.x, y: at.y } : {}), ...(s.look ? { look: s.look } : {}) });
          if (d && !d.dur && d.id !== 'lightning' && !had) back(() => state.moments.some((x) => x.id === s.id && !x.stop), () => handle('moment.play', { id: s.id, mapId: m.id })); // (a lasting one it turned on: off again)
        } break;
        case 'lights': {
          const set = [];
          for (const f of m.fx.filter((x) => x.group === s.group && FXDATA.isLight(x))) { const on = s.on === 'toggle' ? f.lit === false : s.on; if ((f.lit !== false) !== on) { onMap('fx.lit', { id: f.id, on }); set.push([f.id, on]); } }
          const still = () => set.filter(([id, on]) => { const f = M() && M().fx.find((x) => x.id === id); return f && (f.lit !== false) === on; });
          back(() => still().length > 0, (on2) => { for (const [id, on] of still()) on2('fx.lit', { id, on: !on }); }); // (each light it switched, if it is still as the trigger left it)
          break;
        }
        case 'room': if (s.scene && RoomLights) { RoomLights.action('mode', { mode: 'scene', sceneId: s.scene }).then(() => broadcastGm()).catch(() => {}); stays('the room lights'); } break;
        case 'sound': if (s.path) handle('sound.play', { path: s.path }); break;
        case 'music': { const was = !!state.fightNow; handle('sound.fight', { on: s.on }); if (was !== !!s.on) back(() => !!state.fightNow === !!s.on, () => handle('sound.fight', { on: was })); break; }
        case 'spotify': if (s.mood && spotifyMood(s.mood)) { const w = spotifyAuto(s.mood); if (!w) stays('Spotify'); else if (u) (u.noted || (u.noted = [])).push(w); } break; // (muted: it waits for Unmute, and goes when the run is taken back)
        case 'doors': {
          const isOpen = (w) => (w.door ? !!w.open : !w.shut); const set = []; const locked = new Set(); // (locked: a trigger opens it all the same; taken back, it is locked again)
          for (const id of s.ids) { const w = M().walls.find((x) => x.id === id); if (!w || isOpen(w) === !!s.open) continue; if (w.locked) locked.add(id); onMap('wall.door', { id, open: s.open }); set.push(id); }
          const still = () => set.filter((id) => { const w = M() && M().walls.find((x) => x.id === id); return w && isOpen(w) === !!s.open; });
          back(() => still().length > 0, (on2) => { for (const id of still()) { on2('wall.door', { id, open: !s.open }); if (locked.has(id)) on2('wall.update', { id, locked: true }); } }); // (each door it moved, if it still stands as the trigger left it)
          break;
        }
        case 'reveal': if (s.rings.length) { onMap('fog.op', { mode: 'reveal', shape: 'poly', rings: s.rings, name: s.name || null, keepOff: true }); stays('the revealed area'); } break;
        case 'tokens': {
          const patches = s.ids.map((id) => M().layers.find((l) => l.id === id)).filter((l) => l && !!l.hidden !== !!s.hidden).map((l) => ({ id: l.id, hidden: s.hidden }));
          if (patches.length) onMap('layer.many', { patches });
          const still = () => patches.filter((q) => { const l = M() && M().layers.find((x) => x.id === q.id); return l && !!l.hidden === !!s.hidden; }).map((q) => ({ id: q.id, hidden: !s.hidden }));
          back(() => still().length > 0, (on2) => on2('layer.many', { patches: still() }));
          break;
        }
        case 'fight': {
          if (!(state.init && state.init.running)) handle('init.prepare', { mapId: m.id }); // (audit 25 Dec 2026: the fight is on the trigger's map, also when another one is open here: its tokens were refused, and the open map's enemies fought on this one)
          for (const id of s.ids) if (m.layers.some((l) => l.id === id)) handle('init.addToken', { id, mapId: m.id });
          if (state.init && !state.init.running) { handle('init.start', { mapId: m.id, roll: true }); const mine = state.init; back(() => !!state.init && state.init === mine && !!state.init.running, () => handle('init.end', {})); } // (a fight it started ends, if it is still that fight)
          break;
        }
        case 'timer': { handle('timer.start', { seconds: s.seconds, mode: s.mode, label: s.label || '', side: 'right' }); const mine = state.timer && state.timer.id; back(() => !!state.timer && state.timer.id === mine, () => handle('timer.stop', {})); break; } // (YG19: dramatic and a label too)
        default:
      }
    } catch (err) { applog.log.warn(`trigger ${tr.name}, step ${s.kind}: ${err.message}`); }
  }
  broadcast();
}
// what the campaign remembers: a player's AC and max HP, an enemy's bonus, AC and HP
function knownVals(stats) {
  const vals = {};
  if (!stats) return vals;
  for (const c of initCols()) {
    if (c.kind === 'ac' && stats.ac != null) vals[c.id] = stats.ac;
    if (c.kind === 'hp' && stats.hp > 0) vals[c.id] = { cur: stats.hp, max: stats.hp };
  }
  return vals;
}
const pcStats = (name) => ((store.cur && store.cur.meta.pcStats) || {})[name] || null;
const foeOf = (name) => ((store.cur && store.cur.meta.foes) || []).find((f) => f.name.toLowerCase() === baseName(name).toLowerCase()) || null;
function rememberFoe(f) {
  const c = store.cur;
  if (!c || !f.name) return;
  const name = baseName(f.name).slice(0, 40);
  const old = foeOf(name) || {};
  const foe = { name, bonus: initNum(f.bonus) ?? old.bonus ?? 0, ac: initNum(f.ac) ?? old.ac ?? null, hp: initNum(f.hp) ?? old.hp ?? null };
  c.meta.foes = [foe, ...(c.meta.foes || []).filter((x) => x.name.toLowerCase() !== name.toLowerCase())].slice(0, 40);
}
function rememberPc(e) {
  const c = store.cur;
  if (!c || !e.pc) return;
  const s = { ...((c.meta.pcStats || {})[e.name] || {}) };
  for (const col of initCols()) {
    if (!(col.id in e.vals)) continue; // (4.2.2) an empty cell (a column added for an enemy) does not wipe the card's AC
    const v = e.vals[col.id];
    if (col.kind === 'ac') s.ac = initNum(v);
    if (col.kind === 'hp' && v && Number.isFinite(v.max) && v.max > 0) s.hp = v.max;
  }
  c.meta.pcStats = { ...(c.meta.pcStats || {}), [e.name]: s };
}
// (4.2.2) a cleared cell: the value is gone from the card as well
function forgetPcVal(e, cid) {
  const c = store.cur; const col = initCols().find((x) => x.id === cid);
  if (!c || !e.pc || !col || col.kind !== 'ac') return;
  const s = { ...((c.meta.pcStats || {})[e.name] || {}) };
  s.ac = null;
  c.meta.pcStats = { ...(c.meta.pcStats || {}), [e.name]: s };
}
// a column the list needs (adding an enemy with AC or HP adds those columns)
function needCol(kind) {
  const c = store.cur;
  if (!c) return null;
  let col = initCols().find((x) => x.kind === kind);
  if (!col) {
    col = { id: `c${Date.now().toString(36)}${(initSeq++).toString(36)}`, kind, name: kind === 'ac' ? cardRules().ac : INIT_COLS[kind] }; c.meta.initCols = [...initCols(), col]; // (5 Dec 2026, the review: SP under Cyberpunk RED)
    if (state.init) for (const e of state.init.entries) if (e.pc) { const k = knownVals(pcStats(e.name)); if (col.id in k) e.vals[col.id] = k[col.id]; } // (4.2.2) the players' AC / HP fill the new column
  }
  return col;
}
// groups stay together, a group of one is no group, members share the first one's initiative
function tidyInit(I) {
  const out = []; const seen = new Set();
  for (const e of I.entries) {
    if (seen.has(e.id)) continue;
    for (const x of e.group ? I.entries.filter((y) => y.group === e.group) : [e]) if (!seen.has(x.id)) { out.push(x); seen.add(x.id); }
  }
  const n = {};
  for (const e of out) if (e.group) n[e.group] = (n[e.group] || 0) + 1;
  for (const e of out) if (e.group && n[e.group] < 2) e.group = null;
  for (const g of Object.keys(I.groups)) if (!(n[g] >= 2)) delete I.groups[g];
  const lead = {};
  for (const e of out) if (e.group) { if (!lead[e.group]) lead[e.group] = e; else { e.init = lead[e.group].init; e.roll = lead[e.group].roll; e.bonus = lead[e.group].bonus; } }
  I.entries = out;
}
// after entries went away, the turn moves on to the next one still there
function keepTurn(I, before) {
  if (!I.turn || I.entries.some((e) => e.id === I.turn)) return;
  const at = before.findIndex((e) => e.id === I.turn);
  const next = before.slice(at + 1).find((e) => I.entries.some((x) => x.id === e.id));
  I.turn = next ? next.id : I.entries[0] ? I.entries[0].id : null;
}
// highest first; a tie goes to the higher bonus, then to the players; otherwise the order stays as it is
const initK = (e) => (e.init == null ? -1e9 : e.init);
const initTie = (a, b) => (FXDATA.rulesOf(settings.rules).turn.tie === 'foe' && !!a.list[0].pc !== !!b.list[0].pc ? (a.list[0].pc ? 1 : -1) : 0); // (Pathfinder: an enemy goes before a player on a tie)
const initCmp = (a, b) => initK(b.list[0]) - initK(a.list[0]) || initTie(a, b) || (b.list[0].bonus || 0) - (a.list[0].bonus || 0) || (b.list[0].pc ? 1 : 0) - (a.list[0].pc ? 1 : 0);
function sortInit(I) {
  const units = initUnits(I);
  units.sort(initCmp);
  I.entries = units.flatMap((u) => u.list);
}
const initMissing = (I) => I.entries.filter((e) => e.init == null).length;
// the last number came in: sort (when auto-sort is on)
// YI31: while the fight runs only the newcomers (fresh: the ids that just got their number) are slotted in by it; the rest keeps the GM's order
function autoSort(I, missingBefore, fresh, slot = I.running) {
  if (settings.initAutoSort === false || !missingBefore || initMissing(I) || !I.entries.length) return false;
  if (slot && fresh && fresh.size) {
    const units = initUnits(I);
    const come = units.filter((u) => u.list.some((e) => fresh.has(e.id)));
    const rest = units.filter((u) => !come.includes(u));
    for (const u of come) { const at = rest.findIndex((x) => initCmp(u, x) < 0); rest.splice(at < 0 ? rest.length : at, 0, u); }
    I.entries = rest.flatMap((u) => u.list);
    return true;
  }
  sortInit(I);
  return true;
}
function rollFor(I, ids) {
  for (const u of initUnits(I)) {
    if (!u.list.some((e) => ids.has(e.id))) continue;
    const die = FXDATA.rulesOf(settings.rules).turn.die; // (5 Dec 2026: a d10 under Cyberpunk RED; the field keeps its name)
    const d20 = randomInt(1, die + 1); const bonus = u.list[0].bonus || 0;
    for (const e of u.list) { e.init = d20 + bonus; e.roll = { d20, bonus, die }; }
  }
}
// preparing: the players here today and the tokens on the fight map join, the ones gone leave
// D3 (open point): a token's conditions are kept on the token (layer.cond, mapstate.js), with or without a fight. A line
// of the turn order with tokens on its map shows theirs (all of them together); one without tokens keeps its own list
// (batch 3, S4) a fight on a stack of floors: its tokens are the tokens of every floor (read only: what the turn order
// shows and keeps); the map itself, its rounds and what is written onto tokens stay the fight's own floor
function fightMap(m) {
  const f = m && floorsOf(m.id);
  if (!f) return m;
  return { ...m, layers: f.flatMap((id) => (store.map(id) || {}).layers || []) };
}
const tokMapOf = (mapId, id) => [mapId, ...(floorsOf(mapId) || [])].map((x) => store.map(x)).find((m) => m && m.layers.some((l) => l.id === id)) || null; // the floor of the fight's stack a token stands on
const onTvMap = (mapId) => !mapId || !state.liveMapId || onFightStack(mapId); // (Glinn 25 Dec 2026) a fight holds the phones only on its own map and that map's floors (nothing on the TV: as before)
const onFightStack = (mapId) => !!mapId && (mapId === state.liveMapId || (floorsOf(mapId) || []).includes(state.liveMapId));
function entryConds(e, m) {
  const toks = m && e.tokens.length ? e.tokens.map((id) => m.layers.find((l) => l.id === id)).filter(Boolean) : [];
  return toks.length ? [...new Set(toks.flatMap((t) => t.cond || []))] : null;
}
function withConds(e, m) {
  const cdc = initCols().find((x) => x.kind === 'cond');
  const c = cdc ? entryConds(e, m) : null;
  return c ? { ...e.vals, [cdc.id]: c } : e.vals;
}
function syncInit(I, at = null) { // (at: a trigger's own map, audit 25 Dec 2026)
  const c = store.cur;
  if (!c) return false;
  const sig = JSON.stringify([I.mapId, I.entries.map((e) => e.id)]);
  const m = at || prepMap();
  const to = m ? m.id : null; const other = to !== I.mapId && !(floorsOf(to) || []).includes(I.mapId); // (another floor of the stack is the same fight)
  if (other) prepKeep(I);
  I.mapId = to;
  const away = new Set(c.meta.away || []);
  const here = (c.meta.party || []).filter((n) => !away.has(n));
  const toks = m ? fightMap(m).layers.filter((l) => l.role === 'token') : []; // (S4: every floor of a stack: going to another floor drops nobody)
  const ids = new Set(toks.map((t) => t.id));
  const before = I.entries.slice();
  for (const n of here) if (!I.entries.some((e) => e.pc && e.name === n) && !I.dropped.includes(`pc:${n}`)) I.entries.push(newEntry({ name: n, pc: true, vals: knownVals(pcStats(n)) }));
  const back = other && m ? prepBack(I, to, ids) : null; // (with the players in the list already: each goes back to its place)
  I.entries = I.entries.filter((e) => (e.pc ? here.includes(e.name) : !e.tokens.length || e.tokens.some((id) => ids.has(id))));
  if (m) for (const e of I.entries) if (e.pc) e.tokens = e.tokens.filter((id) => ids.has(id)); // (4.2.2) tokens since deleted
  linkCharTokens(I, toks);
  const used = new Set(I.entries.flatMap((e) => e.tokens));
  for (const t of toks) {
    if (used.has(t.id) || I.dropped.includes(t.id) || t.noFight) continue; // (YI16: "Not in fights" keeps it out)
    if (charTokOwner(t, true)) continue; // (4.2.2) the token of a player not here today: not an enemy (it can be added by hand)
    const foe = foeOf(t.name);
    I.entries.push(newEntry({ name: tokName(t), tokens: [t.id], bonus: foe && foe.bonus, vals: tokenVals(t, foe) }));
  }
  tidyInit(I);
  if (back && back.fresh.size) autoSort(I, 1, back.fresh, !back.open); // (a player's number typed while the other map was open)
  keepTurn(I, before);
  return sig !== JSON.stringify([I.mapId, I.entries.map((e) => e.id)]);
}
// 4.2: a character's own token belongs to that player's line (4.2.2: also one first taken as an enemy while the player
// was away, and one put on the map during the fight)
function linkCharTokens(I, toks, steal = true) {
  let moved = false;
  for (const t of toks) {
    const owner = charTokOwner(t);
    if (!owner) continue;
    const pe = I.entries.find((e) => e.pc && e.name === owner);
    if (!pe || pe.tokens.includes(t.id)) continue;
    const other = I.entries.find((e) => e !== pe && e.tokens.includes(t.id));
    if (other) {
      if (!steal || other.pc || other.custom || other.tokens.length > 1) continue; // (the GM put it there; in a fight nobody leaves)
      I.entries = I.entries.filter((e) => e !== other);
      if (I.turn === other.id) I.turn = pe.id;
    }
    pe.tokens = [...pe.tokens, t.id].slice(-20);
    moved = true;
  }
  return moved;
}
function freshTokens(I) {
  const m = fightMap(store.map(I.mapId));
  if (!m) return [];
  const used = new Set(I.entries.flatMap((e) => e.tokens));
  return m.layers.filter((l) => l.role === 'token' && !l.noFight && !used.has(l.id) && !I.dropped.includes(l.id) && !charTokOwner(l));
}
// kind 'all': Undo puts the whole list back (Start over, End the fight); 'remove': only the ones taken out come back;
// 'order': only the order, the numbers and the groups go back (Sort, drag, Roll, group, a typed number). Returns the toast's undo.
function snapInit(kind = 'all') {
  const s = { id: ++initUndoSeq, kind, init: JSON.parse(JSON.stringify(state.init)), round: (combatInfo() || {}).n ?? null };
  { const m = store.map(state.init.mapId); s.travel = !!(m && m.travel && m.travel.fight); }
  initUndo.push(s);
  if (initUndo.length > 20) initUndo.shift();
  return { type: 'init.restore', payload: { snap: s.id } };
}
// an enemy's token under the fog of its map: the players do not see it, so the turn order does not name it to them
const initSeen = new Map(); // map id -> { sig, seen }
function tokFogged(t, mapId) {
  const m = [mapId, ...(floorsOf(mapId) || [])].map((x) => store.map(x)).find((x) => x && x.layers.some((l) => l.id === t.id));
  if (!m || !m.fog || !m.fog.enabled || (m.travel && m.travel.on)) return false; // (audit 25 Dec 2026: on, as the TV's fog: with only a direction or a speed picked the fog still lies there, and the turn order named who stood in it)
  const sig = `${fogRev.get(m.id) || 0}|${m.fog.base}|${m.fog.ops.length}`;
  let S = initSeen.get(m.id);
  if (!S || S.sig !== sig || S.fog !== m.fog) initSeen.set(m.id, S = { sig, fog: m.fog, seen: require('./fogpoint').make(m, fogMask) });
  const r = (Number(t.size) || 1) * m.grid.size * 0.4;
  return ![[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([x, y]) => S.seen(t.x + x, t.y + y));
}
// (1 Jan 2027) nor one on explored ground that nobody sees, until the players have seen it in this fight (I.met): from
// then on it keeps its name, or the order would change with every step round a pillar
function tokUnmet(I, t) {
  const met = I.met || (I.met = []);
  if (met.includes(t.id)) return false;
  const m = [I.mapId, ...(floorsOf(I.mapId) || [])].map((x) => store.map(x)).find((x) => x && x.layers.some((l) => l.id === t.id));
  if (m && require('./renderer/vision').outOfSight(m, (l) => !!playerOf(m.id, l), null, [t]).size) return true;
  met.push(t.id);
  return false;
}
// the turn order; for the table only during a fight the players may see: names only, hidden ones left out
function initInfo(forGm) {
  const I = state.init;
  if (!I) return null;
  const m = fightMap(store.map(I.mapId)); // (S4: the tokens of every floor of its stack)
  const tok = (id) => (m ? m.layers.find((l) => l.id === id) : null);
  const look = new Map(I.entries.map((e) => {
    const toks = e.tokens.map(tok).filter(Boolean);
    const name = !e.custom && !e.pc && toks.length === 1 ? tokName(toks[0]) : e.name;
    const tokHidden = !e.pc && toks.length > 0 && toks.every((t) => t.hidden);
    const gone = e.tokens.length > 0 && !toks.length;
    return [e.id, { name, toks, tokHidden, hidden: !e.pc && (e.hidden || tokHidden), unseen: !e.pc && !!I.running && toks.length > 0 && toks.every((t) => t.hidden || tokFogged(t, I.mapId) || tokUnmet(I, t)), down: isDown(e) || (gone && !e.pc), gone, vals: withConds(e, m) }]; // (YU3: an enemy whose token is gone counts as defeated: greyed, skipped, off the TV)
  }));
  const L = (e) => ({ ...e, ...look.get(e.id) });
  const units = initUnits(I).map((u) => ({ ...u, list: u.list.map(L) }));
  const cur = I.running ? units.findIndex((u) => u.list.some((e) => e.id === I.turn)) : -1;
  if (forGm) {
    return {
      mapId: I.mapId, mapName: (m && m.name) || '', offTv: !!m && !onFightStack(m.id), running: !!I.running, turn: I.turn, show: !!I.show, auto: settings.initAutoSort !== false, cols: initCols(), groups: I.groups,
      entries: units.flatMap((u) => u.list).map(({ toks, ...e }) => e),
      units: units.map((u) => ({ gid: u.gid, ids: u.list.map((e) => e.id), name: unitName(I, u), out: unitOut(u) })),
      cur, fresh: freshTokens(I).map((t) => ({ id: t.id, name: tokName(t) })), undo: initUndo.length > 0,
      out: store.cur ? (store.cur.meta.party || []).filter((n) => !(store.cur.meta.away || []).includes(n) && !I.entries.some((e) => e.pc && e.name === n)) : [], // (Prototype 6: players here tonight who are not in the list)
    };
  }
  if (!I.running || !I.show || cur < 0) return null;
  if ((I.mapId && !onFightStack(I.mapId)) || state.atlas || state.title) return null; // (S4: another floor of the fight's stack keeps it) // (audit YO2: the turn order leaves the TV while another map, the world map or a title is on it)
  const rot = [...units.slice(cur), ...units.slice(0, cur)];
  const list = [];
  const foes = settings.initFoes === 'enemy'; // 4.6.3: "Enemy" instead of their names (YI11: until the GM reveals them, as on the phones)
  let wrapAt = cur > 0 ? units.length - cur : -1; // (audit YO20: the first name of the next round gets a divider before it on the TV)
  rot.forEach((u, i) => {
    const seen = u.list.filter((e) => !e.hidden && !e.unseen && !(e.down && !e.pc));
    if (!seen.length) { if (i === 0) list.push({ name: '…', cur: true, pc: false }); return; } // (YI5: a hidden one's turn: a nameless mark, not the next one's)
    const pc = seen.some((e) => e.pc);
    const shown = seen.filter((e) => e.shown);
    const wrap = wrapAt >= 0 && i >= wrapAt; if (wrap) wrapAt = -1;
    list.push({ name: foes && !pc ? (shown.length ? unitName(I, u, shown) : seen.length > 1 ? `Enemies (${seen.length})` : 'Enemy') : unitName(I, u, seen), cur: i === 0, pc, ...(wrap ? { wrap: true } : {}) });
  });
  const most = Number(settings.initCount) > 0 ? Number(settings.initCount) : 0; // 4.6.3: whose turn it is and the next few only
  if (most && list.length > most) list.length = most;
  const now = units[cur];
  return { mapId: I.mapId, list, glow: now ? now.list.filter((e) => !e.hidden).flatMap((e) => e.tokens) : [] };
}

// one-off events for the windows (a sound from the soundboard, a lightning strike)
// F5 (open point): the Soundboard follows Audio/SFX by itself (no Refresh): a change there, once it has settled,
// tells the GM screen to read the library again (only the GM screen: the TV has no Soundboard)
let sfxWatch = null; let sfxT = null;
function watchSfx(root) {
  try { if (sfxWatch) sfxWatch.close(); } catch { /* */ }
  sfxWatch = null;
  const dir = path.join(root, 'Audio', 'SFX');
  if (!fs.existsSync(dir)) return;
  const told = () => { sfxT = null; if (gm && !gm.isDestroyed()) gm.webContents.send('event', { kind: 'library', cat: 'sfx' }); };
  try {
    sfxWatch = fs.watch(dir, { recursive: true }, () => { clearTimeout(sfxT); sfxT = setTimeout(told, 600); });
    sfxWatch.on('error', (err) => { applog.log.warn(`the Sounds folder is not watched: ${err.message}`); try { sfxWatch.close(); } catch { /* */ } sfxWatch = null; });
  } catch (err) { applog.log.warn(`the Sounds folder is not watched: ${err.message}`); }
}
// (audit YO14) a map sent while the table is blacked out stays under the blackout (only the campaign page's try lifts)
function keepsBlackout() {
  if (state.blackout && !state.blackoutPreview) return true;
  state.blackout = false;
  return false;
}
// (audit YO4) one rule for a blackout: it hides the map; a break, the session's title and the join card lift it, and the GM reads so
function liftBlackout() {
  if (!state.blackout || state.blackoutPreview) return;
  state.blackout = false;
  sendEvent({ kind: 'toast', text: 'Blackout lifted', ms: 2600 });
}
function sendEvent(e) {
  if (e.kind === 'sound' || e.kind === 'stop' || e.kind === 'stopone' || e.kind === 'padvol') { soundEvent(e); return; } // the sound window plays them (YL9: and a playing pad's volume)
  for (const w of [gm, player]) if (w && !w.isDestroyed()) w.webContents.send('event', e);
  if (e.kind !== 'toast') previewChanged('event'); // (4.9: a lightning strike, a moment …: the GM's picture of the TV follows)
  // (audit YV16) a word for the GM reaches the GM's phone too, for 10 s (never a player's phone)
  if (e.kind === 'toast' && e.text) { const now = Date.now(); gmToasts = [...gmToasts.filter((x) => now - x.at < 10000), { text: String(e.text), at: Math.max(now, (gmToasts.length ? gmToasts[gmToasts.length - 1].at : 0) + 1) }].slice(-3); try { if (Remote) { remoteGen++; Remote.changed(); } } catch {} }
}

let pendingBroadcast = false;
function broadcast() {
  // Coalesce bursts (slider drags) into one message per tick.
  if (pendingBroadcast) return;
  pendingBroadcast = true;
  setImmediate(() => {
    pendingBroadcast = false;
    if (state.init && !state.init.running && store.cur) syncInit(state.init); // preparing: the list follows the party and the map
    else if (state.init && state.init.running && store.cur) { const m = fightMap(store.map(state.init.mapId)); if (m) linkCharTokens(state.init, m.layers.filter((l) => l.role === 'token'), false); } // (4.2.2) a character's token put down in the fight
    if (state.init) keepInit(); // (J5: the list followed the party or the map)
    if (gm && !gm.isDestroyed()) gm.webContents.send('gm:state', gmState());
    if (player && !player.isDestroyed()) { player.webContents.send('table:state', tableState()); previewChanged('state'); }
    sendSound();
    animSoon();
    try { syncEyes(); } catch (e) { applog.log.warn(`eyes: ${e.message}`); } // Prototype 17: every player token sees
    if (Remote) { remoteGen++; Remote.changed(); }
    if (LoopRec.busy() && loopKey && tvKey() !== loopKey) { LoopRec.cancel('the TV changed while recording'); loopKey = null; }
  });
}

// Spotify's changes only concern the GM screen and the sound window (the ambience dips): the TV is left alone
let pendingGm = false;
function broadcastGm() {
  if (pendingGm || pendingBroadcast) return;
  pendingGm = true;
  setImmediate(() => {
    pendingGm = false;
    if (gm && !gm.isDestroyed()) gm.webContents.send('gm:state', gmState());
    sendSound();
    if (Remote) { remoteGen++; Remote.changed(); }
  });
}

let fogInitT = null;
function sendFogDelta(mapId, delta) {
  if (state.init && state.init.running) { clearTimeout(fogInitT); fogInitT = setTimeout(broadcast, 200); } // (an enemy uncovered is named in the turn order now, one covered no more)
  const rev = fogRev.get(mapId) || 0;
  const msg = { mapId, ...delta };
  for (const w of [gm, player]) {
    if (!w || w.isDestroyed()) continue;
    const interested = w === gm ? state.editMapId === mapId : (state.liveMapId === mapId || state.editMapId === mapId);
    if (!interested) continue;
    w.webContents.send('fog', msg);
    if (w === player) previewChanged('fog');
    if (!fogSent.has(w)) fogSent.set(w, new Map());
    // only mark as current if this window already had the previous state
    const sent = fogSent.get(w);
    if (sent.get(mapId) === rev - 1) sent.set(mapId, rev);
  }
}

// =====================================================================
// Windows
// =====================================================================
const webPreferences = {
  preload: PRELOAD,
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  autoplayPolicy: 'no-user-gesture-required',
  backgroundThrottling: false,
  spellcheck: false,
};

// (4.0) no window leaves its own page or opens another: a link goes to the browser through link.open
app.on('web-contents-created', (_e, wc) => {
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e, url) => { const at = (u) => String(u || '').split('#')[0]; if (at(e.url || url) !== at(wc.getURL())) e.preventDefault(); }); // (a page loading itself again is no leaving)
});

// errors and warnings of a window go into the log file
function logWindow(win, name) {
  win.webContents.on('console-message', (e) => {
    const lvl = e.level; const msg = e.message;
    if (lvl === 'error' || lvl === 3) applog.log.error(`[${name}] ${msg}`);
    else if ((lvl === 'warning' || lvl === 2) && !/willReadFrequently/.test(msg)) applog.log.warn(`[${name}] ${msg}`);
  });
  // Beta 1: a window that stopped (out of memory, a graphics driver fault) is loaded again: everything it showed
  // lives in this process, so it comes back as it was. A note on the GM screen says so.
  win.webContents.on('render-process-gone', (e, d) => {
    applog.log.error(`[${name}] window stopped: ${d.reason} (exit code ${d.exitCode})`);
    if (d.reason === 'clean-exit') return; // (4.0: killed too: Windows short of memory, the Task Manager)
    recoverWindow(win, name, d.reason);
  });
  win.on('unresponsive', () => {
    applog.log.warn(`[${name}] window not responding`);
    if (TEST_DIR || name === 'sound') return;
    // (bug hunt MA12, 30 Nov 2026: asked on the GM screen. Fixed to the TV's window, the question appeared on the TV in front of the players)
    dialog.showMessageBox(name === 'table' && gm && !gm.isDestroyed() ? gm : win, {
      type: 'warning', buttons: ['Wait', 'Load it again'], defaultId: 0, cancelId: 0, noLink: true, title: 'Tablescape',
      message: `The ${name === 'gm' ? 'GM' : 'table'} window is not responding`,
      detail: 'A huge map or a very big animation can take a moment. Loading it again brings back what it showed.',
    }).then((r) => { if (r.response === 1 && !win.isDestroyed()) win.webContents.forcefullyCrashRenderer(); }).catch(() => {}); // (a reload never reaches a page that hangs; 'render-process-gone' loads it again)
  });
  win.on('responsive', () => applog.log.info(`[${name}] window responding again`));
}
const WHY = { crashed: 'crashed', killed: 'was stopped by Windows', oom: 'ran out of memory', 'launch-failed': 'could not start', 'integrity-failure': 'failed a check', abnormal: 'stopped' };
// (Glinn 25 Dec 2026: the GM window was given up without a word and stayed blank) a page that is gone cannot ask, so Windows does
const askGmStopped = () => dialog.showMessageBox(gm, { type: 'warning', buttons: ['Load it again', 'Quit'], defaultId: 0, cancelId: 0, noLink: true, title: 'Tablescape', message: 'The GM window keeps stopping', detail: 'Quit saves the campaign first.' });
const quitForGood = () => { closing.ok = true; app.quit(); }; // (the page cannot show its own close question; 'before-quit' saves)
let gmStopAsking = false;
async function gmKeepsStopping(win, reason, { ask = askGmStopped, quit = quitForGood } = {}) {
  if (gmStopAsking || (TEST_DIR && ask === askGmStopped)) return;
  gmStopAsking = true;
  try {
    const r = await ask();
    if (win.isDestroyed()) return;
    if (r.response === 1 && await transferMayClose()) { quit(); return; } // (an export still running asks first; kept running: the window is loaded again)
    win.restarts = 0; loadAgain(win, 'gm', reason);
  } catch (err) { applog.log.error('[gm] could not ask', err); } finally { gmStopAsking = false; }
}
function recoverWindow(win, name, reason, o) {
  if (!win || win.isDestroyed()) return;
  if (Date.now() - (win.restartAt || 0) > 10 * 60e3) win.restarts = 0; // (4.0: three in a row, not three in an evening)
  win.restartAt = Date.now();
  const n = (win.restarts = (win.restarts || 0) + 1);
  if (n > 3) {
    applog.log.error(`[${name}] window stopped ${n} times: giving up`);
    if (name === 'table') sendEvent({ kind: 'toast', text: 'The table window keeps stopping.', level: 'error', ms: 30000, reopen: true }); // (YT10.6: no longer given up in silence)
    if (name === 'gm') gmKeepsStopping(win, reason, o);
    return;
  }
  loadAgain(win, name, reason);
}
function loadAgain(win, name, reason) {
  setTimeout(() => {
    if (win.isDestroyed()) return;
    try { win.webContents.reload(); } catch (err) { applog.log.error(`[${name}] reload failed`, err); return; }
    applog.log.info(`[${name}] window loaded again (${reason})`);
    const text = name === 'gm' ? `The GM window ${WHY[reason] || 'stopped'} and was loaded again. If it happens often: Guide → Report a problem.`
      : name === 'table' ? `The table window ${WHY[reason] || 'stopped'} and was loaded again${reason === 'oom' ? ' (a smaller map, or fewer animations, needs less memory)' : ''}.` : null;
    if (text) win.webContents.once('did-finish-load', () => setTimeout(() => sendEvent({ kind: 'toast', text, level: 'error', ms: 12000 }), 600));
  }, 400);
}
const tip = (k) => { if (!settings.tips || !settings.tips[k]) { settings.tips = { ...(settings.tips || {}), [k]: true }; saveSettings(); } };

// 4.0.1: the size of the GM window's interface. Chromium keeps one zoom for all windows of a session, so the TV has
// a session of its own (openPlayer) and stays at 100 %.
function applyUiScale() {
  if (gm && !gm.isDestroyed()) gm.webContents.setZoomFactor(Math.min(1.3, Math.max(0.7, Number(settings.uiScale) || 1)));
}
// (YT3) closing the GM window asks first, in the app's own look, while a session runs (or the session log changed)
const closing = { ok: false, at: 0, shown: false, updating: false };
const GM_SHOW_MS = 8000; // (the TV's window too)
function showGm(win) { if (win && !win.isDestroyed() && !win.isVisible()) { win.maximize(); win.show(); } }
function createGm() {
  // the self-test opens on a second screen where there is one (the TV as a window beside it, targetDisplay), so the main
  // screen stays free while it runs (TS_TEST_SCREEN=main: on the main screen); in play the screen of gmStartDisplay (YV20)
  const startScreen = TEST_DIR ? (process.env.TS_TEST_SCREEN !== 'main' ? screen.getAllDisplays().find((d) => d.id !== screen.getPrimaryDisplay().id) : null) : gmStartDisplay();
  notesSent = null; // (WE1: a new GM window has no session log yet)
  gm = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 680,
    ...(startScreen ? { x: startScreen.workArea.x + 20, y: startScreen.workArea.y + 20 } : {}),
    backgroundColor: '#121316', title: `Tablescape ${LABEL}`, icon: ICON, show: false, webPreferences,
  });
  gm.on('page-title-updated', (e) => e.preventDefault());
  gm.on('session-end', () => { if (store.onTheWay()) store.touch(); saveEverythingNow(); applog.log.info('Windows is shutting down: saved'); }); // (J4: no before-quit on shutdown)
  gm.webContents.on('did-finish-load', applyUiScale);
  logWindow(gm, 'gm');
  gm.loadFile(PAGE, { query: { role: 'gm' } });
  const win = gm;
  win.once('ready-to-show', () => showGm(win));
  // (24 Dec 2026, a player's report, seen once) 'ready-to-show' never came and Tablescape ran without a window: shown anyway
  setTimeout(() => {
    if (win.isDestroyed() || win.isVisible()) return;
    applog.log.warn(`the GM window was not ready after ${GM_SHOW_MS / 1000} s (${win.webContents.isLoading() ? 'still loading' : 'loaded'}): shown anyway`);
    showGm(win);
  }, GM_SHOW_MS);
  // (YV20) remember the screen the GM screen is on, once it rests there
  let gmScreenT = null;
  gm.on('move', () => {
    if (TEST_DIR) return;
    clearTimeout(gmScreenT);
    gmScreenT = setTimeout(() => {
      if (!gm || gm.isDestroyed() || gm.isMinimized()) return;
      const k = screenKeyOf(gmDisplay());
      if (k !== settings.gmScreen) { settings.gmScreen = k; saveSettings(); }
    }, 1000);
  });
  // closing: while a session runs, "End tonight's session and close Tablescape?" in the GM window (YT3); the export
  // of a changed session log is a switch in it. Never during Restart now for an update.
  closing.ok = false; closing.at = 0; closing.shown = false;
  gm.on('close', (e) => {
    if (transferJob && !TEST_DIR && !closing.transferGo) { e.preventDefault(); transferMayClose().then((go) => { if (go && gm && !gm.isDestroyed()) gm.close(); }); return; } // (YT18)
    if (closing.ok || closing.updating || TEST_DIR || !store.cur) return;
    const live = !!state.session;
    const dirty = settings.askNotes !== false && notesInfo().dirty;
    if (!live && !dirty) return;
    // asked already and the window never showed the question (it hangs or is still loading): this close goes through
    if (closing.at && !closing.shown && Date.now() - closing.at > 3000) return;
    e.preventDefault();
    if (closing.at && closing.shown) { gm.focus(); return; } // (the question is open: a second X changes nothing)
    closing.at = Date.now(); closing.shown = false;
    gm.webContents.send('event', { kind: 'askClose', live, dirty, askNotes: settings.askNotes !== false });
  });
  gm.on('closed', () => {
    gm = null;
    if (player && !player.isDestroyed()) player.close();
    if (soundWin && !soundWin.isDestroyed()) soundWin.destroy();
  });
  devtoolsShortcut(gm);
}

// The sound window: hidden, its own process, so drawing effects on the TV can't make the sound stutter.
function openSound() {
  if (soundWin && !soundWin.isDestroyed()) return;
  soundWin = new BrowserWindow({ show: false, width: 320, height: 200, title: 'Tablescape sound', skipTaskbar: true, webPreferences });
  logWindow(soundWin, 'sound');
  lastSound = '';
  soundWin.loadFile(SOUND_PAGE, { query: { role: 'sound' } });
  soundWin.on('closed', () => { soundWin = null; });
  // should it ever stop, a new one takes over
  soundWin.webContents.on('render-process-gone', () => setTimeout(() => { try { soundWin.destroy(); } catch {} soundWin = null; if (gm) openSound(); if (state.board.length) { state.board = []; broadcastGm(); } }, 800)); // (audit 25 Dec 2026: the new one plays no Soundboard sound; their pads stayed lit)
}
function soundEvent(e) { if (soundWin && !soundWin.isDestroyed()) soundWin.webContents.send('sound:event', e); }

let playerWindowed = false;
function openPlayer() {
  // (audit YV10) with one screen the table is a window that a click on the GM screen hides: opening it again, T and
  // Send to table bring it back to the front, without taking the keyboard from the GM screen
  if (player && !player.isDestroyed()) { if (playerWindowed) { try { if (player.isMinimized()) player.restore(); player.moveTop(); player.showInactive(); } catch {} } return; }
  const d = targetDisplay();
  const windowed = isWindowed(d);
  playerWindowed = windowed;
  playerOnDisplay = d.id;
  if (!windowed) calClaim(d);
  if (!windowed) tvAway = false; // (audit 25 Dec 2026: the TV is there again; after more than two hours away a table closed by hand still read "TV not found")
  const opts = { backgroundColor: '#000000', title: 'Tablescape – Table', icon: ICON, show: false, webPreferences: { ...webPreferences, partition: 'persist:table' } }; // (its own session: the GM window's zoom stays there)
  if (windowed) Object.assign(opts, tableWinBounds(d)); // (on the GM's screen, not the main one)
  else Object.assign(opts, { x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height, frame: false });
  player = new BrowserWindow(opts);
  player.setMenuBarVisibility(false);
  player.on('page-title-updated', (e) => e.preventDefault());
  logWindow(player, 'table');
  if (!windowed || TEST_DIR) tip('tv'); // Beta 1: the first step is done once the table really is on another screen
  player.loadFile(PAGE, { query: { role: 'table' } });
  // (24 Dec 2026) as the GM window: a TV window that never says it is ready is shown anyway
  const win = player; let shown = false;
  const showTv = () => {
    if (shown || win.isDestroyed() || player !== win) return; shown = true;
    if (windowed) player.showInactive();
    else {
      player.setBounds(d.bounds); player.setFullScreen(true); player.showInactive();
      // (L3, 22 Dec 2026, found by Astra) Windows: with the TV's window above the GM's, though on another screen, each
      // picture of the GM screen held the TV's next one back (about 11 late pictures a second). Only when the GM screen
      // has the keyboard: another program in front stays in front
      if (process.platform === 'win32' && gm && !gm.isDestroyed() && gm.isFocused()) gm.moveTop();
    }
    broadcast();
  };
  player.once('ready-to-show', showTv);
  setTimeout(() => {
    if (shown || win.isDestroyed()) return;
    applog.log.warn(`the TV window was not ready after ${GM_SHOW_MS / 1000} s (${win.webContents.isLoading() ? 'still loading' : 'loaded'}): shown anyway`);
    showTv();
  }, GM_SHOW_MS);
  player.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown' || input.key === 'F12') return;
    // UI audit VD6: on a real TV no key is meant for the table window (a click had landed there, Esc then closed the
    // table and the other keys were dead): the GM screen gets the keyboard back. A table in a window on your own
    // screen still closes with Esc.
    if (!windowed && !TEST_DIR) { e.preventDefault(); if (gm && !gm.isDestroyed()) gm.focus(); return; }
    if (input.key === 'Escape') { e.preventDefault(); closePlayer(); return; }
    // (YT14) in a window on this screen too, every other key goes back to the GM window, and is passed on there
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(input.key) || (input.alt && input.key === 'F4') || !gm || gm.isDestroyed()) return;
    e.preventDefault(); gm.focus();
    const keyCode = { ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right' }[input.key] || input.key;
    const modifiers = [input.control && 'control', input.shift && 'shift', input.alt && 'alt', input.meta && 'meta', input.isAutoRepeat && 'isAutoRepeat'].filter(Boolean);
    try { gm.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); if (input.key.length === 1 && !input.control && !input.alt) gm.webContents.sendInputEvent({ type: 'char', keyCode: input.key, modifiers }); } catch {}
  });
  // Keep the TV awake while the table is open.
  const blocker = powerSaveBlocker.start('prevent-display-sleep');
  if (windowed && !TEST_DIR) player.on('close', () => { try { settings.tableWin = player.getNormalBounds(); saveSettings(); } catch {} }); // (audit YA10: where he moved it)
  player.on('closed', () => { player = null; state.calibrating = false; powerSaveBlocker.stop(blocker); broadcast(); });
  startPreview();
}
// (audit YA10) the table in a window on the GM's own screen: where he last left it, else small at the right side,
// clear of the rail and the map strip (the self-test keeps its 1280 x 760 in the middle)
function tableWinBounds(d) {
  const a = d.workArea;
  if (TEST_DIR) return { width: 1280, height: 760, x: Math.round(a.x + Math.max(0, a.width - 1280) / 2), y: Math.round(a.y + Math.max(0, a.height - 760) / 2) };
  const k = settings.tableWin;
  if (k && [k.x, k.y, k.width, k.height].every(Number.isFinite) && k.width >= 320 && k.height >= 200) {
    const ox = Math.min(k.x + k.width, a.x + a.width) - Math.max(k.x, a.x); const oy = Math.min(k.y + k.height, a.y + a.height) - Math.max(k.y, a.y);
    if (ox >= 120 && oy >= 80) return { x: k.x, y: k.y, width: Math.min(k.width, a.width), height: Math.min(k.height, a.height) };
  }
  const width = Math.max(480, Math.round(a.width / 3)); const height = Math.round(width * 760 / 1280);
  return { width, height, x: Math.round(a.x + a.width - width - 16), y: Math.round(a.y + (a.height - height) / 2) };
}
function closePlayer() { if (player && !player.isDestroyed()) player.close(); }

// 4.9: the picture of the TV on the GM's screen follows what happens on the TV instead of a clock (taking one costs the TV time)
//   something changes on the TV   one picture about 0.4 s later and another about 1.5 s after the last change (things fade in)
//   fog being painted             at most one a second while the brush moves, one right after the stroke
//   the map moving                none (previewQuiet); the change when it rests brings one
//   nothing happening             one every 15 s
//   the big preview open          every 0.6 s, as before
const PREVIEW = { idle: 15000, first: 400, settle: 1500, fogEnd: 450, gap: 1000, fast: 600, tick: 150 };
let previewQuiet = 0;
let previewLast = 0; // when the last picture was taken (0: one is due now)
let previewBusy = false;
const previewDue = { first: 0, settle: 0, fog: 0 }; // when pictures are due (0: none)
function previewChanged(kind) {
  if (!player || player.isDestroyed()) return;
  const now = Date.now();
  if (!previewDue.first) previewDue.first = Math.max(now + PREVIEW.first, previewLast + PREVIEW.gap);
  if (kind === 'fog') previewDue.fog = now + PREVIEW.fogEnd; // the brush stops: the stroke is done
  else previewDue.settle = now + PREVIEW.settle;
}
let previewOnce = false; // (Potato PC: "Look at the TV" was clicked)
async function previewTake() {
  previewBusy = true; previewOnce = false;
  previewLast = Date.now();
  try {
    const img = await Promise.race([player.webContents.capturePage(), new Promise((r) => setTimeout(() => r(null), 5000))]); // (audit 25 Dec 2026: a window that is not painted may never answer, and no picture came after that one)
    if (img && !img.isEmpty() && gm && !gm.isDestroyed()) {
      const small = img.resize({ width: preview.width, quality: 'good' });
      gm.webContents.send('table:preview', `data:image/jpeg;base64,${small.toJPEG(preview.width > 500 ? 80 : 72).toString('base64')}`);
    }
  } catch {}
  previewBusy = false;
}
function startPreview() {
  clearInterval(previewTimer);
  previewLast = 0;
  previewTimer = setInterval(() => {
    if (previewBusy) return;
    if (!player || player.isDestroyed() || !gm || gm.isDestroyed() || gm.isMinimized() || state.screen !== 'play') { previewLast = 0; return; } // (one right away when it shows again)
    const now = Date.now();
    if (now < previewQuiet) return; // 4.8: not while the map moves (it costs the TV time)
    if (settings.dmDetail < 0 && !preview.on && !previewOnce) return; // (24 Dec 2026, Potato PC: the small TV picture comes on a click)
    let take = previewOnce;
    if (take) { /* now */ } else if (preview.fast) take = now - previewLast >= PREVIEW.fast;
    else {
      if (now - previewLast < 300) return; // never two right after another
      for (const k of Object.keys(previewDue)) if (previewDue[k] && previewDue[k] <= now) { previewDue[k] = 0; take = true; }
      if (!take && now - previewLast >= PREVIEW.idle) take = true;
    }
    if (!take) return;
    // a picture due in a moment would show the same: this one counts for it
    for (const k of Object.keys(previewDue)) if (previewDue[k] && previewDue[k] - now < 250) previewDue[k] = 0;
    previewTake();
  }, PREVIEW.tick);
}

function devtoolsShortcut(win) {
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12' && !app.isPackaged) win.webContents.toggleDevTools(); // (UI audit VB11: not in the installed app, where it covered the map in mid-session)
  });
}

// =====================================================================
// Commands
// =====================================================================
// (25 Nov: the three exceptions are the trigger's only. Written as "no .look at all" on 24 Nov, it also kept bg.look
// from the map: the Map panel's looks and colour sliders did nothing, and the self-test's "Grim" check failed.)
const MAP_CMD = /^(?!trigger\.(?:run|undo|look)$)(bg|ground|view|layer|grid|fog|fx|hear|light|weather|wind|live|spell|draw|mark|round|wall|vision|area|scene|atlasmap|os|trigger|travel)\./; // (I7: trigger.run, .undo and .look are main's; 16 Dec 2026: travel maps)

// ---------- walls from files, and what the party has seen ----------
const sightLast = new Map(); // mapId -> Map(eyeId -> what was last recorded into the fog)
function lastSight(id) { let m = sightLast.get(id); if (!m) { m = new Map(); sightLast.set(id, m); } return m; }
// where the map picture lies on the map (map inches), if known
function bgRect(map) {
  const b = map.bg;
  if (!b) return null;
  if (b.span) return { x: b.x || 0, y: b.y || 0, w: b.span };
  if (b.scale != null && b.nw) return { x: b.x, y: b.y, w: b.nw * b.scale };
  return null;
}
// a fresh place for a picture so many squares wide: centred on the table, or from its top left when bigger
function freshRect(map, sq) {
  const g = map.grid.size || 1;
  const w = sq.w * g; const hgt = sq.h * g;
  const v = map.view; const t = view().inches;
  const tr = { x: -v.x / v.zoom, y: -v.y / v.zoom, w: t.w / v.zoom, h: t.h / v.zoom };
  const r = (x) => Math.round(x * 1000) / 1000;
  return { x: r(tr.x + Math.max(0, (tr.w - w) / 2)), y: r(tr.y + Math.max(0, (tr.h - hgt) / 2)), w: r(w) };
}
function importWalls(map, n, { fresh, add = false } = {}) {
  let rect = fresh ? null : bgRect(map);
  let bg = null;
  if (!rect) { rect = freshRect(map, WallsImport.squares(n)); if (map.bg) bg = { x: rect.x, y: rect.y, span: rect.w, scale: null }; }
  const pl = WallsImport.place(n, rect);
  const doors = pl.walls.filter((w) => w[4]).length;
  const label = `${pl.walls.length - doors} walls, ${doors} door${doors === 1 ? '' : 's'}${pl.lights.length ? ` and ${pl.lights.length} light${pl.lights.length === 1 ? '' : 's'}` : ''} loaded`;
  return mapstate.apply(map, 'wall.import', { replace: !add, walls: pl.walls, lights: pl.lights, grid: add || Geom.isHex(map.grid) ? null : pl.grid, bg, label }); // (YC9: added to the walls there are, the grid stays; 26 Dec 2026: hexes the GM set stay too, a file knows squares only)
}
// A map picture that brings walls: a Universal VTT file, or a walls file with the same name next to it.
function wallsForBg(map, p) {
  const src = WallsImport.isVtt(p.path) ? p.path : WallsImport.sidecar(p.path);
  if (!src) return null;
  if (p.keep && map.walls.length) return null; // a variant keeps the walls the map has
  try {
    const n = WallsImport.isVtt(src) ? library.vttWalls(src) : WallsImport.read(src, { prefer: path.parse(p.path).name }); // (Speed 4, WD6: a VTT file's walls are kept, not unpacked from its 20 to 60 MB each time)
    if (n.choose || !n.walls || !n.walls.length) return null; // (YC28) a walls file without walls changes nothing
    return importWalls(map, n, { fresh: !p.keep });
  } catch (e) { console.error('walls', e.message); return null; }
}

// (Glinn 25 Dec 2026: a backup that could not be made was only in the log, and the GM believed there was one. Said once with its
// reason, not at every opening: a full disk once for all, a locked file once for its campaign, until a backup is made again)
const backupSaid = new Set();
function backupFailed(err, c) {
  const code = String((err && err.code) || '');
  const full = /ENOSPC|EDQUOT/.test(code); const key = full ? 'full' : c.meta.id;
  if (backupSaid.has(key)) return;
  backupSaid.add(key);
  const why = full ? 'the disk is full' : /EPERM|EACCES|EBUSY/.test(code) ? 'a file is locked (OneDrive or antivirus)' : 'a file could not be copied';
  sendEvent({ kind: 'toast', text: `No backup of ${c.meta.name} could be made: ${why}`, level: 'error', ms: 12000 });
}
function openCampaign(id, { backup = true } = {}) {
  if (libMoving) return LIB_MOVING();
  // a backup of the campaign as it was on disk, before this session changes anything (a brand-new one has nothing to keep)
  const dir = store.findDir(id);
  let noBackup = null;
  if (dir && backup) { try { const b = backups.snapshot(dir); if (b) { applog.log.info(`backup ${b.id} of ${b.name}`); backupSaid.delete('full'); } backupSaid.delete(id); } catch (err) { applog.log.error('backup failed', err); noBackup = err; } }
  const c = store.open(id);
  lastDelete = null; floorSends = []; // (audit 25 Dec 2026: closed and opened again, the undo steps are gone and these were not: the first Ctrl Z took last time's new floor away)
  if (!c) return { ok: false, error: String(id).startsWith('broken:') ? 'This campaign\'s file is damaged: use Backups to bring one back.' : 'Campaign not found.' };
  if (noBackup) backupFailed(noBackup, c);
  campTableApply(c); // (Beta 3.18: its looks, initiative, seats, phones, tokens on the table, remote buttons)
  state.init = initFromCampaign(c.meta.init); initUndo = []; initPrep.clear(); // (J5: the fight as it was left)
  const ids = store.allMapIds();
  const broken = ids.filter((mid) => store.map(mid) && store.map(mid).broken);
  if (broken.length) applog.log.warn(`${broken.length} map file(s) of ${c.meta.name} could not be read or are not there: ${broken.map((mid) => (store.map(mid).absent ? `${mid} (not there)` : mid)).join(', ')}`);
  state.screen = 'campaign'; // the campaign's page first: players, screens, start the session
  state.session = null;
  state.title = null;
  state.openedAt = Date.now();
  state.editMapId = ids.includes(c.meta.lastMapId) ? c.meta.lastMapId : ids[0] || null;
  liveSet(null); // the table stays dark until you send a map
  state.blackout = false;
  showDrop();
  for (const mid of ids) bumpFog(mid);
  settings.lastCampaignId = id;
  saveSettings();
  if (!TEST_DIR) { clearTimeout(clearT); clearT = setTimeout(() => clearOld().catch((err) => applog.log.warn(`clearing out: ${err.message}`)), 4 * 60e3); if (clearT.unref) clearT.unref(); }
  return { ok: true };
}
// (Glinn 25 Dec 2026) four minutes after a campaign has opened: pictures of drawn maps and of snapshots, and baked
// animations, that nothing uses any more go for good once they are 30 days old (clear-out.js, anim-cache.js). Not in the
// self-test, which calls it itself. One line in the log, with counts and no names
let clearT = null; let clearing = null;
function clearOld(opt = {}) {
  if (clearing) return clearing; // (never two)
  const root = library.root;
  clearing = (async () => {
    const r = await ClearOut.campaign(store, { root, busy: () => libMoving, also: () => (snapKeep ? snapKeep.maps.map((x) => x.data) : []), ...opt });
    if (!store.cur || library.root !== root) return { ...r, anim: 0 }; // (closed meanwhile)
    const kept = await ClearOut.readList(root, 'animations');
    const a = await animCache.sweep(animNeeds({ all: true }).map((w) => w.path), { seen: kept.seen, stop: () => libMoving || library.root !== root, ...opt });
    if (a.seen && !libMoving && library.root === root) await ClearOut.writeList(root, 'animations', { at: Date.now(), seen: a.seen });
    if (r.drawn || r.snaps || a.removed || r.why) applog.log.info(`cleared out: ${r.drawn} drawn pictures, ${r.snaps} snapshot pictures, ${a.removed} baked animations${r.why ? `; the campaign's pictures were left alone: ${r.why}` : ''}`);
    return { ...r, anim: a.removed };
  })().finally(() => { clearing = null; });
  return clearing;
}

// (audit YA7) a campaign folder that could not be moved: the reason in plain words, the system's text in the log
function fileBusy(err, what) {
  applog.log.warn(`campaign ${what} failed: ${err && err.message}`);
  const busy = err && ['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY'].includes(err.code);
  return { ok: false, error: busy ? 'A file of this campaign is in use. Try again in a moment.' : `The campaign could not be ${what === 'delete' ? 'deleted' : 'brought back'}.` };
}

function goHome({ force = false } = {}) {
  if (!store.close({ force })) return false; // (J1: unsaved changes: the campaign stays open)
  campTableOf = null;
  state.timer = null;
  state.talk = null; state.handouts = []; state.handoutSeen = []; state.talkSeen = []; state.brk = null; state.init = null;
  initUndo = []; initPrep.clear(); showDrop();
  state.quiet = false; state.fightNow = false; state.dice = null; spotifyUnquiet(); trigHalt();
  state.moments = []; state.testPicture = false;
  state.board = []; sendEvent({ kind: 'stop' }); // (bug hunt MA3, 30 Nov 2026: Dread's heartbeat and looping pads played on with nothing on screen that belonged to them)
  state.screen = 'home';
  state.session = null; state.title = null;
  state.editMapId = null;
  liveSet(null);
  state.atlas = null; state.atlasEdit = null;
  state.blackout = false; state.blackoutPreview = false;
}

// (Floors, first try 14 Dec 2026) maps of one campaign linked into a stack, bottom to top: map.floor = { stack, n, look }.
// The stack is every map in the chapters with the same stack id, ordered by n; a map deleted simply leaves it, and a
// stack of one is a plain map again. look: how the floor below shows from this stack (the same on every floor).
const FLOOR_LOOK = { desat: 0.16, tint: 0.06, air: "#648397", dim: 0.24, blur: 1, move: 2, style: "ascend", shadow: 0.55, lift: 0.4 }; // (move: the seconds of the zoom between floors; 0 is at once)
// YV11: with moving by phone on, a map with none of the party's tokens on it (the phones then say "Your token is not on
// this map"); for a map sent to the table and, audit FLOOR-18, a floor the table goes to
function noPartyOn(id) {
  const m = store.map(id); if (!m || !store.cur) return false;
  const ph = { ...(Players ? Players.DEFAULTS : {}), ...(settings.players || {}) };
  const away = new Set(store.cur.meta.away || []);
  const placeable = (store.cur.meta.party || []).some((n) => !away.has(n) && charFile((charOf(n) || {}).token));
  return !!(ph.on && placeable && !m.layers.some((l) => l.role === 'token' && playerOf(id, l)));
}
function floorsOf(id) {
  const m = store.map(id);
  if (!m || !m.floor || !m.floor.stack) return null;
  const all = store.allMapIds().map((x) => store.map(x)).filter((x) => x && x.floor && x.floor.stack === m.floor.stack);
  if (all.length < 2) return null;
  return all.sort((a, b) => a.floor.n - b.floor.n || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map((x) => x.id); // (S21: equal n, by id)
}
// (batch 3, S21) a floor back from the trash whose n another floor has taken since: it goes just above that one
function floorNudge(id) {
  const m = store.map(id); const f = floorsOf(id);
  if (!m || !f) return;
  const ns = f.filter((x) => x !== id).map((x) => store.map(x).floor.n);
  if (!ns.includes(m.floor.n)) return;
  const up = ns.filter((n) => n > m.floor.n);
  m.floor.n = up.length ? (m.floor.n + Math.min(...up)) / 2 : m.floor.n + 1;
  store.touch(id);
}
// (batch 3, S18) the map on the table changes: what belonged to the last change (the glide, the quick fade, the move
// between floors) goes with it; who sets them sets them after this
function liveSet(id) {
  state.liveMapId = id;
  cancelFloorClock(); state.quickSend = null; state.floorGlide = null; state.floorMove = null;
}
function floorView(map, before, p) { // (Floors) where the map lies on the table belongs to the whole stack
  const f = map && map.floor ? floorsOf(map.id) : null;
  if (!f) return;
  // (16 Dec 2026, Glinn: moving the green border, "the lower floors remain in the center of the table screen. While the
  // top shown layer moves around") a drag of the map (pan: the table's frame moved over it) moves every floor of the stack
  // the same way; a size (Fit to table, the Map tool's scaling) stays the floor's own, as below
  if (p && p.stack && before && map.view && before.zoom === map.view.zoom) {
    const dx = map.view.x - before.x; const dy = map.view.y - before.y;
    if (dx || dy) for (const id of f) { const m = store.map(id); if (id === map.id || !m || !m.view) continue; m.view = { ...m.view, x: m.view.x + dx, y: m.view.y + dy }; bumpRev(id); store.touch(id); }
    return;
  }
  // (15 Dec 2026, Glinn: "I need to be able to stack different sized map Pngs. The Camera needs to stay the same size always.
  // When I up or downsize a Png it needs to stay that way and in that position") it did: Fit to table or a new size on one
  // floor changed every floor. Each floor now keeps the size and the place it was given; a new floor starts where the
  // floor it was made from lies
  void f;
}
function floorsTogether(id) { // (Floors) every floor of id's stack into id's chapter, next to each other, bottom first, where id is
  const f = floorsOf(id); const to = f && store.chapterOf(id);
  if (!f || !to) return;
  for (const x of f) { if (x === id) continue; const c = store.chapterOf(x); if (c) c.maps.splice(c.maps.indexOf(x), 1); }
  const at = to.maps.indexOf(id); to.maps.splice(at, 1, ...f);
  store.touch();
}
// (batch 2) a move between floors runs about 3 s on both screens (FloorBelow.MOVE_MS) and a little after: ms left of it
// One start time for participating screens. Keep the last request until both finish.
let floorClock = null, floorSerial = 0;
function floorMoving() { return floorClock ? 1 : 0; }
function cancelFloorClock() {
  const c = floorClock;
  if (!c) return;
  clearTimeout(c.timer); floorClock = null; state.floorPending = null;
  for (const resolve of c.waiters) resolve({ cancelled: true });
}
function releaseFloorClock(c) {
  if (c !== floorClock) return;
  const next = state.floorPending;
  cancelFloorClock();
  if (state.floorMove?.clock === c.id) state.floorMove = null;
  if (next && state.editMapId === next.at) { const r = handle('floor.go', next); if (r.ok) return; }
  broadcast();
}
function startFloorClock(c) {
  if (c !== floorClock || c.start) return;
  c.start = Date.now() + (c.ms ? 36 : 0);
  clearTimeout(c.timer);
  c.timer = setTimeout(() => releaseFloorClock(c), c.ms + 3500);
  for (const resolve of c.waiters) resolve({ start: c.start });
  c.waiters = [];
}
function beginFloorClock(mv, onTable) {
  cancelFloorClock();
  const both = onTable && player && !player.isDestroyed() && !state.blackout;
  const c = floorClock = { id: ++floorSerial, to: mv.to, ms: mv.look.style === 'instant' ? 0 : mv.look.move * 1000,
    screens: new Set(both ? ['gm', 'tv'] : ['gm']), ready: new Set(), waiters: [] };
  mv.clock = c.id;
  c.timer = setTimeout(() => startFloorClock(c), 4000);
}
function readyFloorClock(p) {
  const c = floorClock;
  if (!c || c.id !== p.clock || !c.screens.has(p.screen)) return {};
  if (c.start) return { start: c.start };
  return new Promise((resolve) => {
    c.waiters.push(resolve); c.ready.add(p.screen);
    if (c.ready.size === c.screens.size) startFloorClock(c);
  });
}
function finishFloorClock(p) {
  const c = floorClock;
  if (c && c.id === p.clock && c.screens.delete(p.screen)) {
    c.ready.delete(p.screen);
    if (!c.screens.size) releaseFloorClock(c);
    else if (!c.start && c.ready.size === c.screens.size) startFloorClock(c); // (the other screen waits no longer)
  }
  return { ok: true };
}

function floorLook(id) { const m = store.map(id); return { ...FLOOR_LOOK, ...((m && m.floor && m.floor.look) || {}) }; }
function floorsDeeper(id) { const f = floorsOf(id); const i = f ? f.indexOf(id) : -1; return i > 1 ? f.slice(0, i - 1).reverse().map((x) => store.map(x)).filter(Boolean) : []; } // (the floors under the floor below, nearest first)
function floorBelow(id) { const f = floorsOf(id); const i = f ? f.indexOf(id) : -1; return i > 0 ? store.map(f[i - 1]) : null; }
function floorInfo(id) { const f = floorsOf(id); return f ? { stack: store.map(id).floor.stack, i: f.indexOf(id), n: f.length, look: floorLook(id) } : null; }

function setEdit(id) {
  if (!store.map(id) || store.isAtlas(id)) return; // (Beta 3.12: world and regional maps are worked on in the Map table, never here)
  state.editMapId = id;
  store.cur.meta.lastMapId = id;
  pushRecent(id);
  store.touch();
  if (floorClock && floorClock.to !== id) finishFloorClock({ clock: floorClock.id, screen: 'gm' }); // (another map opened during a move between floors: this screen is done with it)
}

// Beta 3.17: the home screen. A campaign's latest maps (opened or sent, newest first) and the one that was on the table
// when you stopped (Continue); kept in campaign.json, so the home shows them without opening the campaign.
const RECENT_MAX = 8;
function pushRecent(id, live) {
  const c = store.cur; let m = store.map(id);
  if (!c || !m || store.isAtlas(id)) return;
  let bg = m.bg && m.bg.path ? { path: m.bg.path, rel: m.bg.rel || null, kind: m.bg.kind || null } : null;
  const stack = m.floor && floorsOf(id) ? m.floor.stack : null; // (batch 3, S19: a stack is listed once, as the floor last live)
  if (!live && stack && c.meta.lastLive !== id && floorsOf(id).includes(c.meta.lastLive)) { const lm = store.map(c.meta.lastLive); if (lm) { id = lm.id; m = lm; bg = m.bg && m.bg.path ? { path: m.bg.path, rel: m.bg.rel || null, kind: m.bg.kind || null } : null; } }
  c.meta.recent = [{ id, name: m.name, bg, ...(stack ? { stack } : {}) }, ...(c.meta.recent || []).filter((r) => r && r.id !== id && !(stack && r.stack === stack))].slice(0, RECENT_MAX);
  if (live) c.meta.lastLive = id;
}
// a party member's face from a campaign's file alone (the open campaign uses charFace)
function metaFace(meta, name) {
  const ch = ((meta && meta.characters) || {})[name] || {};
  return charFile(ch.portrait) || charFile(meta && meta.faces && meta.faces[name]) || charFile(ch.sprite) || portraitIndex().get(faceNorm(name)) || charFile(ch.token) || null;
}
const fileUrl = (f) => (f ? pathToFileURL(f).href : null);
function mapPic(bg) {
  const f = bg ? library.resolveKept(bg) : null;
  if (!f || !library.there(f)) return null;
  const img = WallsImport.isVtt(f) ? library.vttImagePath(f) : null; // (a Universal VTT file: the picture inside it)
  return { path: f, kind: bg.kind || library.kindOf(f) || 'image', thumb: library.thumbUrl(f), ...(img ? { url: pathToFileURL(img).href } : {}) };
}
// what the home shows of a campaign: the party, Continue, the latest maps, the cover. live: the open campaign (names,
// faces and maps as they are now, not as last saved)
function campPreview(meta, dir, live) {
  const away = new Set(meta.away || []);
  const party = (meta.party || []).map((name) => ({ name, away: away.has(name), face: fileUrl(live ? charFace(name) : metaFace(meta, name)) }));
  let recent = (meta.recent || []).filter((r) => r && r.id);
  if (live) {
    recent = recent.filter((r) => store.map(r.id) && !store.isAtlas(r.id)).map((r) => { const m = store.map(r.id); return { id: r.id, name: m.name, bg: m.bg && m.bg.path ? { path: m.bg.path, rel: m.bg.rel || null, kind: m.bg.kind || null } : null }; });
    if (!recent.length) { // (a campaign from before 3.17: its maps in order)
      recent = store.allMapIds().filter((id) => !store.isAtlas(id)).map((id) => store.map(id)).filter((m) => m && !m.broken).slice(0, 5)
        .map((m) => ({ id: m.id, name: m.name, bg: m.bg && m.bg.path ? { path: m.bg.path, rel: m.bg.rel || null, kind: m.bg.kind || null } : null }));
    }
  } else if (!recent.length && meta.lastMapId && dir) {
    try { const m = JSON.parse(fs.readFileSync(path.join(dir, 'maps', `${meta.lastMapId}.json`), 'utf8')); recent = [{ id: meta.lastMapId, name: m.name, bg: m.bg && m.bg.path ? { path: m.bg.path, rel: m.bg.rel || null, kind: m.bg.kind || null } : null }]; } catch {}
  }
  // (batch 3, S19) a stack once: as the floor last live (else the newest of it)
  const stackOf = (r) => (live ? ((store.map(r.id) || {}).floor || {}).stack : r.stack) || null;
  const liveStack = meta.lastLive ? stackOf((meta.recent || []).find((r) => r && r.id === meta.lastLive) || { id: meta.lastLive }) : null;
  const seenSt = new Set();
  recent = recent.filter((r) => { const st = stackOf(r); if (!st) return true; if (st === liveStack && r.id !== meta.lastLive) return false; if (seenSt.has(st)) return false; seenSt.add(st); return true; });
  const maps = recent.map((r) => ({ id: r.id, name: r.name, pic: mapPic(r.bg) }));
  const contId = meta.lastLive && maps.some((m) => m.id === meta.lastLive) ? meta.lastLive : maps[0] ? maps[0].id : null;
  const cont = maps.find((m) => m.id === contId) || null;
  if (cont) cont.live = meta.lastLive === cont.id; // (on the table when you stopped, or only the last one opened)
  let cover = null;
  const pick = meta.coverPick ? mapPic(meta.coverPick) : null;
  if (pick) cover = pick;
  else if (live) { const first = store.allMapIds().map((id) => store.map(id)).find((m) => m && m.bg && m.bg.path && !store.isAtlas(m.id)); cover = first ? mapPic(first.bg) : null; }
  else cover = meta.cover ? mapPic(meta.cover) : null;
  // (7 Dec 2026, Glinn: "change the theme right away in the menu") rules: the game it plays by, for the home screen's colours
  // (YU20.3) the open campaign has no map with a picture (or a drawing) yet: the home marks Prepare the maps
  const bare = !!live && !store.allMapIds().some((id) => { const m = store.map(id); return m && (m.bg && m.bg.path || m.os); });
  return { party, cont, recent: maps.filter((m) => m !== cont).slice(0, 4), cover, bare, coverPick: meta.coverPick ? { path: pick ? pick.path : null, kind: meta.coverPick.kind || 'image', name: meta.coverPick.name || null } : null,
    rules: FXDATA.rulesOf(live ? settings.rules : meta.table && meta.table.rules).id };
}

// 4.4: the map moving (a drag, Alt + wheel): only the new place goes to the TV while it moves; your screen shows it
// already. Line of sight, explored areas, saving and the full state follow once when it rests (live: false from the
// GM, or here after a short pause if that message never comes).
const liveViewEnd = new Map(); // mapId -> timer
function liveView(map, p) {
  previewQuiet = Date.now() + (p.hold ? 30000 : 900);
  if (!p.pan && store.history(map.id).before(map, p.coalesce, 'view.update', p.stepLabel, !!p.hold)) store.history(map.id).markMoved(); // (4.5.1: resting mid-drag took a new undo step, a copy of the whole map, when it moved on; YT5: a drag of the map takes none)
  const before = map.view ? { ...map.view } : null;
  mapstate.apply(map, 'view.update', p, library.media);
  floorView(map, before, p); soundFollow(map);
  if (player && !player.isDestroyed() && (state.liveMapId === map.id || (state.atlas && state.atlas.id === map.id))) player.webContents.send('view', { mapId: map.id, view: { ...map.view }, stack: !!p.stack }); // (Beta 3.12: a world map on the TV follows too)
  clearTimeout(liveViewEnd.get(map.id));
  liveViewEnd.set(map.id, setTimeout(() => { liveViewEnd.delete(map.id); handle('view.update', { mapId: map.id, x: map.view.x, y: map.view.y, zoom: map.view.zoom, coalesce: p.coalesce, pan: p.pan, stack: p.stack }); }, p.hold ? 30000 : 600)); // a held drag settles when it is let go
  return { ok: true, mapId: map.id, live: true };
}

// Speed 5 (WE1, stage 2 of the plan of 26 Nov 2026): a move in the hand sends what moved, not the map.
// Dragging, turning or sizing an asset, a light, an effect or a spell area, and their own sliders, sent the whole
// state of the app to both windows with every mouse move: 54 MB to each in a three second drag on a map of 270 KB,
// and each window set its whole map up again every time. A token drag never did (dragLive below). Now these go the
// same way: the GM screen marks what it sends while the hand is on it (soft, gm-play.js send), and for the fields in
// SOFT only the thing itself goes to the two windows ('patch': the layer, effect or spell as it is now). They put it
// in the place of the one they have. The whole state follows when the hand rests for SOFT_REST ms or anything else
// happens, exactly as before, so no window is ever behind for longer than the gesture. Everything not listed here
// (a sound's volume, hidden, names, what a party light sees …) takes the old way.
const SOFT = {
  'layer.update': { kind: 'layers', keys: ['x', 'y', 'scale', 'w', 'size', 'rotation', 'opacity', 'flip', 'stretch', 'hue', 'pic', 'shadow', 'dark', 'motionK'] },
  'layer.many': { kind: 'layers', keys: ['x', 'y', 'scale', 'w', 'size', 'rotation', 'opacity', 'flip', 'stretch', 'hue', 'pic', 'shadow', 'dark', 'motionK'] },
  'fx.update': { kind: 'fx', keys: ['x', 'y', 'r', 'angle', 'rotation', 'intensity', 'density', 'speed', 'color', 'sat', 'bright', 'dim', 'hs', 'stretch', 'dust', 'critter', 'height', 'cone', 'fps', 'shade', 'hop', 'fade', 'reach', 'vol', 'snd'] },
  'spell.update': { kind: 'spells', keys: ['x', 'y', 'angle', 'size', 'width'] },
  // (stage 3) the map's own sliders: the part of the map they belong to goes as it is now (it is small)
  'light.update': { part: 'light', keys: ['darkness', 'tint', 'fade'] }, // (YE4: fade, the Darkness slider eases)
  'weather.update': { part: 'weather', keys: ['amount', 'opacity', 'size', 'speed', 'color', 'dir', 'gust', 'haze', 'streak', 'flare'], sound: true },
  'wind.set': { part: 'wind', keys: ['dir', 'strength', 'lean', 'branches', 'rustle'], sound: true },
  'live.set': { part: 'live', keys: ['fx', 'set'] },
  'grid.update': { part: 'grid', keys: ['size', 'angle', 'ox', 'oy', 'opacity', 'color', 'width'] },
  'vision.update': { part: 'vision', keys: ['dim', 'rock'] },
  // (stage 4) a stroke being painted or drawn: its new piece goes, and the windows add it to the stroke they have
  // (XA7) the same change to several effects or lights: those go, not the map
  'fx.many': { kind: 'fx', many: true },
  'fx.stroke': { kind: 'fx', grow: true },
  'fx.sign': { kind: 'fx', keys: ['q', 'text'] }, // (7 Dec 2026: a corner of a neon sign of letters in the hand, or the sign itself)
  'draw.stroke': { kind: 'draw', grow: true },
};
const SOFT_REST = 250;
const SOFT_META = new Set(['mapId', 'id', 'coalesce', 'held', 'soft', 'stepLabel', 'noHistory', 'patches']);
const softEnd = new Map(); // mapId -> timer: the whole state when the hand rests
const softStats = { sent: 0 }; // (for the self-test)
function softLive(map, type, p, res) {
  const S = SOFT[type];
  if (!S || res.changed !== 'all' || (map.id !== state.editMapId && map.id !== state.liveMapId)) return null;
  if (S.many) { // (what each of them may take the small way: what one alone may, and a light's reach and colour)
    const may = p.cmd === 'fx.update' ? SOFT['fx.update'].keys : p.cmd === 'fx.lightSet' ? ['bright', 'color'] : null;
    const qs = Array.isArray(p.patches) ? p.patches : Array.isArray(p.ids) ? [p.patch || {}] : null; // (XA7: several moved, a patch each)
    if (!may || !qs || !qs.every((q) => q && Object.keys(q).every((k) => k === 'id' || may.includes(k)))) return null;
  }
  const fits = (q) => S.grow || S.many || Object.keys(q).every((k) => SOFT_META.has(k) || S.keys.includes(k) || (k === 'attachTo' && type === 'fx.update' && q[k] == null));
  const ids = type === 'layer.many' ? (p.patches || []).map((q) => q.id) : S.many ? (Array.isArray(p.patches) ? p.patches.map((q) => q.id) : p.ids) : [p.id];
  if (!fits(p) || (type === 'layer.many' && !(p.patches || []).every(fits))) return null;
  const items = S.part ? null : ids.map((id) => map[S.kind].find((x) => x.id === id)).filter(Boolean);
  if (S.part ? !map[S.part] : (!items.length || items.some((x) => x.role === 'audio'))) return null;
  bumpRev(map.id);
  if (map.light.memory) mapstate.recordSeen(map);
  store.touch(map.id);
  let msg = S.part ? { mapId: map.id, kind: S.part, value: map[S.part] } : { mapId: map.id, kind: S.kind, items: S.kind === 'layers' ? dressToks(map, items) : items }; // (11 Dec 2026: and in its fight picture)
  if (S.grow) {
    // the piece this command added: the last points of the stroke. A stroke (or an area, or a pen line) that began
    // with this very piece is not known to the windows yet: then the whole thing goes, to be added
    const it = items[0]; const n = (p.pts || []).length;
    const st = type === 'fx.stroke' ? (it.strokes || []).find((x) => x.sid === p.sid) : it;
    if (!st || !Array.isArray(st.pts) || !n) return null;
    msg = st.pts.length <= n ? { mapId: map.id, kind: S.kind, items, add: true } : { mapId: map.id, kind: S.kind, grow: { id: it.id, sid: type === 'fx.stroke' ? st.sid : null, pts: st.pts.slice(-n) } };
  }
  soundFollow(map); // (Map sounds)
  if (S.sound) sendSound(); // (rain grows louder with its Amount, the wind with its strength: the sound window hears of it now)
  if (gm && !gm.isDestroyed() && map.id === state.editMapId) gm.webContents.send('patch', msg);
  if (player && !player.isDestroyed() && map.id === state.liveMapId) { player.webContents.send('patch', msg); previewChanged('state'); }
  softStats.sent++;
  // what the party sees follows a light that moves, as it follows a token in the hand: at most about 8 times a second
  const now = Date.now();
  if (map.fog && map.fog.enabled && now - (dragSightAt.get(map.id) || 0) >= 120) {
    dragSightAt.set(map.id, now);
    for (const op of mapstate.recordSight(map, lastSight(map.id), false)) { bumpFog(map.id); sendFogDelta(map.id, { op }); }
  }
  clearTimeout(softEnd.get(map.id));
  softEnd.set(map.id, setTimeout(() => {
    softEnd.delete(map.id);
    // (what the party sees where the light came to rest; the steps above may have left the last piece out)
    if (store.map(map.id) === map && map.fog && map.fog.enabled) for (const op of mapstate.recordSight(map, lastSight(map.id), true)) { bumpFog(map.id); sendFogDelta(map.id, { op }); }
    broadcast();
  }, SOFT_REST));
  return { ok: true, selected: res.selected || null, label: res.label || null, undoable: true, mapId: map.id, ended: res.ended || null, walls: res.walls || null, soft: true };
}

// Prototype 14: a token dragged on the GM screen. Only its new place goes to the TV (a tiny message, one per tick);
// your screen gets its state as usual. The TV's full state, the phones, the sight and the fog follow once when it is
// let go (the final message), or here after a short pause if that never comes.
const dragEnd = new Map(); // mapId -> timer
let dragMsg = null;
function dragLive(map, p, res) {
  soundFollow(map); // (Map sounds: what the heroes hear follows the token in the hand)
  bumpRev(map.id);
  store.touch(map.id);
  if (player && !player.isDestroyed() && (state.liveMapId === map.id || state.editMapId === map.id)) {
    const l = map.layers.find((q) => q.id === p.id);
    if (l) {
      if (!dragMsg) setImmediate(() => { const m = dragMsg; dragMsg = null; if (player && !player.isDestroyed()) for (const d of m.values()) player.webContents.send('drag', d); });
      dragMsg = dragMsg || new Map();
      dragMsg.set(`${map.id}:${l.id}`, { mapId: map.id, id: l.id, x: l.x, y: l.y, at: Array.isArray(l.at) ? l.at : null }); // (audit TOKEN-1: the travel anchor too)
    }
  }
  // Prototype 23: your screen moves the token itself while you drag (no full state for it until you let go); what the
  // token sees opens the fog as it goes: every half square, at most about 8 times a second, only the new piece is sent
  const now = Date.now();
  if (map.fog && map.fog.enabled && now - (dragSightAt.get(map.id) || 0) >= 120) {
    dragSightAt.set(map.id, now);
    for (const op of mapstate.recordSight(map, lastSight(map.id), false, 0.5)) { bumpFog(map.id); sendFogDelta(map.id, { op }); }
  }
  clearTimeout(dragEnd.get(map.id));
  dragEnd.set(map.id, setTimeout(() => { dragEnd.delete(map.id); broadcast(); }, 900));
  return { ok: true, selected: res.selected || null, undoable: true, mapId: map.id };
}
const dragSightAt = new Map(); // mapId → when the fog last followed a drag

// ---------- Beta 3.22: Oldschool maps ----------
// The GM screen draws the map's picture from what was drawn (renderer/oldschool.js) and sends it here with the walls
// for sight. The picture is kept with the campaign (drawn/<map>-<what was drawn>.webp); older ones of that map go.
function osBaked(p) {
  const map = store.map(p.mapId);
  if (!map || !map.os || !store.cur) return { ok: false };
  // (Glinn 25 Dec 2026) made of a drawing that is another one by now (turned while its picture was on its way, or a map that
  // is not open any more changed meanwhile): not taken, or the old walls for sight would lie on the new drawing for a moment
  if (p.rev && p.rev !== osRevOf(map)) return { ok: false, stale: true };
  let file = null; let sharp = null; let live = null; let liveKey = null;
  if (p.data && !p.empty) {
    const dir = path.join(store.cur.dir, 'drawn');
    const hash = String(p.hash || Date.now()).replace(/[^a-z0-9]/gi, '').slice(0, 16) || 'x';
    file = path.join(dir, `${map.id}-${hash}.webp`);
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, Buffer.from(p.data));
      // (Beta 3.42) where its living tiles lie: a small picture beside it, named after it
      // (Speed 3, WC2: the file is new with every picture, also when nothing in it changed. Its key says what is in
      // it, so a window can tell "the same living map as before" and keep its masks and its blades of grass)
      if (p.live && p.live.length) { const buf = Buffer.from(p.live); live = path.join(dir, `${map.id}-${hash}-live.png`); fs.writeFileSync(live, buf); liveKey = createHash('sha1').update(buf).digest('hex').slice(0, 20); }
      // (Beta 3.25) the sharp tiles: a file each, named by its key; kept ones are there already
      if (p.sharp && Array.isArray(p.sharp.tiles)) {
        const tiles = [];
        for (const t of p.sharp.tiles.slice(0, 4000)) {
          const h = String(t.h || '').replace(/[^a-z0-9]/gi, '').slice(0, 20); if (!h) continue;
          // (Beta 3.31: a tile without anything see-through comes as JPEG; a kept one is there as either)
          const tw = path.join(dir, `${map.id}-s${h}.webp`); const tj = path.join(dir, `${map.id}-s${h}.jpg`);
          let tf = t.jpg ? tj : tw;
          if (t.data) fs.writeFileSync(tf, Buffer.from(t.data));
          else if (fs.existsSync(tw)) tf = tw; else if (fs.existsSync(tj)) tf = tj;
          else continue; // (gone: the base shows there)
          tiles.push({ c: Math.round(+t.c) || 0, r: Math.round(+t.r) || 0, h, path: tf });
        }
        sharp = { P: +p.sharp.P || 0, ts: +p.sharp.ts || 0, tiles };
      }
      const keep = osKept(map.id);
      for (const t of sharp ? sharp.tiles : []) keep.add(path.basename(t.path));
      if (live) keep.add(path.basename(live));
      for (const f of [...keep]) if (f.endsWith('.webp')) keep.add(f.replace(/\.webp$/, '-live.png')); // (a kept picture keeps its living tiles)
      for (const f of fs.readdirSync(dir)) if (f.startsWith(`${map.id}-`) && path.join(dir, f) !== file && !keep.has(f)) { try { fs.unlinkSync(path.join(dir, f)); } catch { /* */ } }
    } catch (err) { applog.log.warn(`drawn map not saved: ${err.message}`); return { ok: false, error: err.message }; }
  }
  const res = mapstate.apply(map, 'os.result', { bg: file ? { path: file, x: p.x, y: p.y, scale: p.scale, nw: p.nw, nh: p.nh, sharp, live, liveKey } : null, empty: !!p.empty, hash: p.hash, ids: p.ids, walls: p.walls }, library.media);
  if (!res.changed) return { ok: false };
  bumpRev(map.id);
  store.touch(map.id);
  broadcast();
  for (const op of mapstate.recordSight(map, lastSight(map.id), true)) { bumpFog(map.id); sendFogDelta(map.id, { op }); }
  return { ok: true };
}
// the drawn pictures still wanted: those the last undo steps bring back (so undo is instant), and those a snapshot of
// some map shows; older ones are made again when undo reaches them
function osKept(mapId) {
  const keep = new Set();
  const add = (bg) => {
    if (bg && bg.path) keep.add(path.basename(bg.path));
    if (bg && bg.sharp && Array.isArray(bg.sharp.tiles)) for (const t of bg.sharp.tiles) if (t && t.path) keep.add(path.basename(t.path)); // (Beta 3.25)
  };
  const h = store.history(mapId);
  for (const s of [...h.undo.slice(-24), ...h.redo.slice(-24)]) add(s && s.bg);
  for (const id of store.allMapIds()) { const m = store.map(id); for (const s of (m && m.snaps) || []) add(s.data && s.data.bg); }
  // J7 (open point): a duplicate of this map shows the same drawn picture (and its undo steps may too): kept while used
  for (const id of store.everyMapId()) {
    if (id === mapId) continue;
    const m = store.map(id); add(m && m.bg);
    const hh = store.cur && store.cur.history.get(id);
    if (hh) for (const s of [...hh.undo.slice(-24), ...hh.redo.slice(-24)]) add(s && s.bg);
  }
  return keep;
}

let lastDelete = null; // (YT7) { camp, at, undo, label }: the newest map or chapter deleted, for Ctrl Z
// (audit 25 Dec 2026) the files renamed or moved in this session, { from, to }: an undo step taken before still names the old place
const fileMoves = [];
let floorSends = []; // (newest last, 20 at most; one alone was kept, and the Undo after it doubled or lost a token) // (Glinn, 17 Dec 2026) { camp, at, maps, undo, label }: tokens sent to another floor, for Ctrl Z on either floor
const phoneMoves = new Map(); // Prototype 14: mapId → Map(tokenId → when a phone last moved it)
// (audit 25 Dec 2026) what a fight's turns and rounds did to a map is no undo step either: mapId → { at: when its round last
// changed, ids: Map(area or counter → { at, end }) }. Undo and Redo of a map step leave it as it is now: a token's move
// taken back three rounds later gave the areas those rounds again, brought the ended ones back, and after the fight its
// round stood on the table once more
const roundMoves = new Map();
const roundVals = (map) => new Map([...map.spells.filter((s) => s.rounds != null).map((s) => [s.id, s.rounds]), ...map.marks.filter((m) => m.kind === 'counter' && m.auto).map((m) => [m.id, m.value])]);
function roundKeep(map, type, was) {
  if (!roundMoves.has(map.id)) roundMoves.set(map.id, { at: 0, ids: new Map() });
  const rm = roundMoves.get(map.id); const at = Date.now(); const now = roundVals(map);
  if (type !== 'spell.turn') rm.at = at;
  for (const [id, v] of was) if (now.get(id) !== v) rm.ids.set(id, { at, end: !now.has(id) });
}
function roundPut(map, rm, vals, n, ok) {
  const later = (id) => { const r = rm.ids.get(id); return r && r.at > ok ? r : null; };
  if (rm.at > ok && map.round) map.round = { ...map.round, n };
  map.spells = map.spells.filter((s) => { const r = later(s.id); return !(r && r.end); });
  for (const s of map.spells) if (s.rounds != null && later(s.id) && vals.has(s.id)) s.rounds = vals.get(s.id);
  for (const m of map.marks) if (m.kind === 'counter' && later(m.id) && vals.has(m.id)) m.value = vals.get(m.id);
}
// (audit 25 Dec 2026) a turn or a round of the fight for the areas of every floor of its stack: one cast upstairs never
// counted. No undo step, as the round is none (a turn that counted an area was one: Ctrl Z took the count back, not the
// move before it). r: what the fight's own floor said; ended: of all floors (round.next: far, the other floors')
function fightRounds(mapId, type, p) {
  const r = handle(type, { ...p, mapId, noHistory: true });
  if (type !== 'spell.turn' && (!r || r.ok === false)) return r;
  const far = [];
  for (const id of floorsOf(mapId) || []) if (id !== mapId) { const x = handle(type, { ...p, mapId: id, noHistory: true, floor: true }); if (x && x.ended) far.push(...x.ended); }
  return type === 'spell.turn' ? { ...r, ended: [...((r && r.ended) || []), ...far] } : { ...r, far };
}
// (audit 25 Dec 2026) which sights a folded fog holds (fog.bake: the picture's id → the steps folded into it). Undo keeps what
// the party saw since the step; what had been folded meanwhile was not known any more, and the fog lay on it again
const fogFolded = new Map();
function fogSights(ops) { // the sights of a fog, those inside a folded picture too
  return (ops || []).flatMap((o) => (o.shape === 'sight' ? [o] : o.shape === 'mask' && fogFolded.has(o.id) ? fogSights(fogFolded.get(o.id)) : []));
}
// (audit 25 Dec 2026) what else is written to a token without an undo step, each with its time: { move, turn, look, hp, ac, exh }.
// A phone that only turned its token kept it where the GM's own drag had put it, and the turn itself went with any Undo
const opAt = (o) => parseInt(String(o.id).slice(1, 9), 36) || 0; // (when a fog step was made: newId)
const LOOSE = { move: ['x', 'y', 'at', 'ride'], turn: ['rotation'], look: ['look'], hp: ['hp'], ac: ['ac'] };
function looseNote(mapId, type, p) {
  const now = Date.now();
  for (const q of type === 'layer.update' ? [p] : type === 'layer.many' && Array.isArray(p.patches) ? p.patches : []) {
    if (!q || !q.id) continue;
    if (!phoneMoves.has(mapId)) phoneMoves.set(mapId, new Map());
    const at = phoneMoves.get(mapId); const e = at.get(q.id) || {};
    if ('x' in q || 'y' in q) e.move = now;
    if ('rotation' in q) e.turn = now;
    for (const k of ['look', 'hp', 'ac']) if (k in q) e[k] = now;
    if (p.exhSync) e.exh = now;
    at.set(q.id, e);
  }
}
// J5 (open point): the turn order is kept in the campaign (meta.init), so a crash, Update → Restart or a switch to
// another campaign mid-fight loses nothing: after every init.* command what changed is written with the campaign
function handle(type, p = {}) {
  const r = handleCmd(type, p);
  if (typeof type === 'string' && type.startsWith('init.')) keepInit();
  return r;
}
function keepInit() {
  const c = store.cur;
  if (!c) return;
  const now = state.init ? JSON.stringify(state.init) : null;
  if (now === (c.meta.init ? JSON.stringify(c.meta.init) : null)) return;
  if (now) c.meta.init = JSON.parse(now); else delete c.meta.init;
  store.touch();
}
// the turn order as the campaign kept it, checked (a damaged or hand-edited file gives none)
function initFromCampaign(v) {
  if (!v || typeof v !== 'object' || !Array.isArray(v.entries)) return null;
  const entries = v.entries.filter((e) => e && typeof e.id === 'string' && typeof e.name === 'string')
    .map((e) => ({ ...e, tokens: Array.isArray(e.tokens) ? e.tokens.filter((t) => typeof t === 'string') : [], vals: e.vals && typeof e.vals === 'object' ? e.vals : {} }));
  const mapId = typeof v.mapId === 'string' && store.map(v.mapId) ? v.mapId : null;
  const running = !!v.running && !!mapId && entries.length > 0;
  for (const e of entries) if (!e.pc && !e.tokens.length && !e.home) e.home = mapId; // (saved before 4.0.1)
  return { mapId, running, turn: running && entries.some((e) => e.id === v.turn) ? v.turn : (running ? entries[0].id : null), show: v.show !== false,
    entries, groups: v.groups && typeof v.groups === 'object' ? v.groups : {}, dropped: Array.isArray(v.dropped) ? v.dropped.filter((x) => typeof x === 'string') : [] };
}
function handleCmd(type, p = {}) {
  if (type === 'os.baked') return osBaked(p); // (Beta 3.22) the picture of an Oldschool map's drawing
  // ----- map content -----
  if (MAP_CMD.test(type)) {
    const mapId = p.mapId || state.editMapId;
    const map = store.map(mapId);
    if (!map) return { ok: false };
    // (Floors) a floor's picture as big as another floor's lies exactly where that one lies, as big, with its grid
    // (audit 25 Dec 2026: not one placed by its own walls file: the picture moved to the other floor's place, its walls, doors and lights did not; nor a variant, which keeps its place)
    const lined = type === 'bg.pin' && p.nw && map.floor && !(map.bg && (map.bg.vary || (map.bg.span && map.grid && map.grid.file))) ? (floorsOf(map.id) || []).map((id) => store.map(id)).find((x) => x && x.id !== map.id && x.bg && x.bg.scale != null && x.bg.nw === p.nw && x.bg.nh === p.nh) : null;
    if (lined) p = { ...p, x: lined.bg.x, y: lined.bg.y, scale: lined.bg.scale };
    if (type === 'view.update' && p.live) return liveView(map, p);
    if (type === 'view.update') { clearTimeout(liveViewEnd.get(mapId)); liveViewEnd.delete(mapId); if (previewQuiet) previewQuiet = Date.now() + 350; }
    const h = store.history(mapId);
    const v0 = map.view ? `${map.view.x},${map.view.y},${map.view.zoom}` : ''; // (YT5)
    const vBefore = map.view ? { ...map.view } : null; // (Floors: a drag moves the whole stack, floorView)
    const pan = type === 'view.update' && !!p.pan; // (YT5: dragging the map is no undo step and keeps Redo; Fit to table and the Map tool's scaling still are)
    // (Glinn 25 Dec 2026) the grid found in a new picture (pic: its path) belongs to that picture's own step, one Ctrl Z takes back both; a step of its own only when something else came after it. With the picture gone already there is no such grid
    if (type === 'grid.update' && p.pic && (!map.bg || map.bg.path !== p.pic)) return { ok: false };
    const joined = type === 'grid.update' && !!p.pic && h.isPic(p.pic); if (joined) h.noRedo();
    const pushed = joined || p.noHistory || pan || type === 'live.set' || (/^travel\./.test(type) && !['travel.reset', 'travel.spawn'].includes(type)) ? false : h.before(map, p.coalesce, type, p.stepLabel, !!p.held); // (UI audit VA6: `held` = a drag still in the hand: one step however long it rested) // (Prototype 14: the phones' moves are no undo steps; Beta 3.46: nor are the living effects' sliders, which Undo does not turn back)
    if (type === 'spell.add' || type === 'spell.burst' || (type === 'spell.update' && 'mode' in p)) p.hold = settings.burstSeconds * 1000;
    if (type === 'spell.add' && state.init && state.init.running && (state.init.mapId === mapId || (floorsOf(state.init.mapId) || []).includes(mapId)) && state.init.turn) p.turnOf = state.init.turn; // (YI12: whose turn it was)
    const fogWasOn = !!(map.fog && map.fog.enabled);
    // (YD6) the conditions written to tokens now, and their Exhausted before
    const exhIds = !p.exhSync && exhLinked() ? (type === 'layer.update' && Array.isArray(p.cond) ? [p.id] : type === 'layer.many' && Array.isArray(p.patches) ? p.patches.filter((x) => x && Array.isArray(x.cond)).map((x) => x.id) : []) : [];
    const exhBefore = new Map(exhIds.map((id) => { const l = map.layers.find((x) => x.id === id); return [id, l ? exhOf(l.cond) : 0]; }));
    if (type === 'travel.set') p = { ...p, stacked: !!floorsOf(mapId) }; // (audit FLOOR-1: the field alone stays after its mates are gone)
    if (type === 'travel.set' && 'go' in p && state.init && state.init.running && state.init.mapId === mapId) p = { ...p, go: false, fight: !!(p.fight ?? p.go) }; // (D6: in a fight Go / Halt is whether the rounds move it; 22 Dec 2026: `fight` said outright wins, as the start of a fight says it: it was lost, and the rounds moved nothing)
    const rounds0 = p.noHistory && /^(round\.|spell\.turn$)/.test(type) ? roundVals(map) : null;
    const fold = type === 'fog.bake' && map.fog ? map.fog.ops : null;
    const res = mapstate.apply(map, type, p, library.media);
    if (pushed && type === 'bg.set' && res.changed) h.markPic(map.bg.path);
    if (rounds0 && res.changed) roundKeep(map, type, rounds0);
    if (fold && res.changed) { fogFolded.set(map.fog.ops[0].id, fold.slice(0, Math.floor(Number(p.n))).filter((o) => o.shape === 'sight' || o.shape === 'mask')); if (fogFolded.size > 12) fogFolded.delete(fogFolded.keys().next().value); }
    if (lined && res.changed) { map.grid = { ...lined.grid }; map.view = { ...lined.view }; }
    if (map.floor && map.view && `${map.view.x},${map.view.y},${map.view.zoom}` !== v0) floorView(map, vBefore, type === 'view.update' ? p : null); // (Floors: one place on the table for the stack)
    if (pushed && map.view && `${map.view.x},${map.view.y},${map.view.zoom}` !== v0) h.markMoved(); // (YT5: this step's undo moves the map back)
    if (!res.changed) { if (pushed) h.drop(); return res.tooBig ? { ok: false, tooBig: res.tooBig } : { ok: false }; } // (tooBig: a drawn map's maximum size, for the Draw tool's message)
    if (exhIds.length) exhFromTokens(map, exhIds, exhBefore);
    if (pushed && !p.stepLabel && /^mark\./.test(type)) h.name(mapstate.markStep(map, type, p, res));
    if (pushed && !p.stepLabel && /^layer\.(update|remove)$/.test(type)) h.name(mapstate.layerStep(map, type, p, res)); // (YT16: "Goblin moved", not "Token or asset change") // (audit YJ29: the undo arrow says "Turret added", not "Marker")
    if (res.changed === 'fog' && !fogWasOn && map.fog && map.fog.enabled) res.changed = 'all'; // (UI audit VF4: the fog was switched on by this: the whole state goes out, so the panel's switch follows)
    if (RoomLights && (type === 'spell.add' || type === 'spell.burst') && !spellUnseen(map, (map.spells || []).find((x) => x.id === (res.selected || p.id))) && mapId === state.liveMapId) { // a spell on the table: its colour flashes (YI26: not one placed hidden)
      const sk = FXDATA.SKINS[p.skin || ((map.spells || []).find((x) => x.id === (res.selected || p.id)) || {}).skin];
      if (sk) RoomLights.event('spell', sk.c);
    }
    if (type === 'layer.update' && p.drag && !p.final) return dragLive(map, p, res); // Prototype 14
    if (p.soft) { const small = softLive(map, type, p, res); if (small) return small; } // (Speed 5, WE1: a move in the hand: only what moved goes out)
    if (softEnd.has(mapId)) { clearTimeout(softEnd.get(mapId)); softEnd.delete(mapId); } // (the whole state follows now)
    if (type === 'layer.update' && dragEnd.has(mapId)) { clearTimeout(dragEnd.get(mapId)); dragEnd.delete(mapId); } // let go: the full state follows now
    bumpRev(mapId);
    if (p.noHistory) looseNote(mapId, type, p); // (Prototype 14)
    const walled = type === 'bg.set' ? wallsForBg(map, p) : null;
    if (map.light.memory) mapstate.recordSeen(map);
    if (res.fog || res.changed === 'fog') bumpFog(mapId);
    store.touch(mapId);
    if (type === 'layer.update' && Array.isArray(p.cond) && p.cond.length && state.init && state.init.entries.some((e) => e.tokens.includes(p.id))) needCol('cond'); // (D3: the turn order shows them)
    if (type === 'layer.many' && state.init && (p.patches || []).some((q) => q && Array.isArray(q.cond) && q.cond.length && state.init.entries.some((e) => e.tokens.includes(q.id)))) needCol('cond'); // (several picked)
    if (res.changed === 'fog') { sendFogDelta(mapId, res.fogDelta); if (pushed) broadcastHistoryOnly(); }
    else broadcast();
    // what the party sees now goes into the fog (party lights moved, doors opened ...)
    for (const op of mapstate.recordSight(map, lastSight(mapId), !!p.final)) { bumpFog(mapId); sendFogDelta(mapId, { op }); }
    const step = pushed || joined || (p.coalesce && h.topKey() === p.coalesce) ? h.topId() : null; // (YT1: the undo step this went into, for its toast's Undo)
    return { ok: true, lined: !!lined, selected: res.selected || null, label: (walled && walled.label) || res.label || null, undoable: true, mapId, step, ended: res.ended || null, walls: res.walls || null };
  }

  switch (type) {
    // ----- history -----
    case 'history.cancel': // (UI audit VD1) Esc in mid-drag: the map as it was before this drag, and no trace of the drag in Undo or Redo
    case 'history.undo':
    case 'history.redo': {
      // (Glinn, 17 Dec 2026) Ctrl Z on the floor tokens were sent to (or a hero came to) sends them back, when nothing newer was done there
      const sent = type === 'history.undo' && !p.step && store.cur ? floorSends.filter((x) => x.camp === store.cur.meta.id && x.maps.includes(p.mapId || state.editMapId)).pop() : null;
      if (sent && !(lastDelete && lastDelete.at > sent.at)) {
        const h1 = store.history(p.mapId || state.editMapId); const top1 = h1 && h1.undo.length ? h1.ut[h1.ut.length - 1] || 0 : 0;
        const d = sent;
        if (d.at > top1) {
          floorSends = floorSends.filter((x) => x !== d);
          const r = handleCmd(d.undo.type, { ...d.undo.payload, back: true }); if (r && r.ok) return { ok: true, label: 'Undone', what: d.label }; }
      }
      // (YT7) Ctrl Z or the rail's Undo: a map or chapter deleted after the map's newest step comes back first
      if (type === 'history.undo' && !p.step && lastDelete && store.cur && lastDelete.camp === store.cur.meta.id && !store.isAtlas(p.mapId)) { // (audit 25 Dec 2026: not from the Map table: its Ctrl Z brought a deleted battlemap back)
        const m0 = store.map(p.mapId || state.editMapId); const h0 = m0 ? store.history(m0.id) : null;
        const top = h0 && h0.undo.length ? h0.ut[h0.ut.length - 1] || 0 : 0;
        // (audit 25 Dec 2026: Ctrl Z on the ground floor took away the floor above with an hour's work on it, and nothing brought it back: only a floor still as it was added goes; else it is this map's own step)
        const nf = lastDelete.undo.type === 'floor.unadd' ? store.map(lastDelete.undo.payload.id) : null;
        if (nf && (nf.bg || nf.layers.length || store.history(nf.id).undo.length)) lastDelete = null;
        else if (lastDelete.at > top) { const d = lastDelete; lastDelete = null; const r = handle(d.undo.type, d.undo.payload); if (r && r.ok) return { ok: true, label: 'Undone', what: d.label }; }
      }
      const map = store.map(p.mapId || state.editMapId);
      if (!map) return { ok: false };
      const cancel = type === 'history.cancel';
      if (cancel) {
        if (!p.key || store.history(map.id).topKey() !== p.key) return { ok: false }; // (the newest step is not this drag's: nothing of it was taken yet, or something else came after)
        clearTimeout(dragEnd.get(map.id)); dragEnd.delete(map.id);
        clearTimeout(liveViewEnd.get(map.id)); liveViewEnd.delete(map.id);
      }
      // (YT1) a toast's Undo names its own step: only that one is taken back, never a newer change in its place
      if (p.step && type === 'history.undo') { const hh = store.history(map.id); if (hh.topId() !== p.step) return { ok: false, later: hh.hasId(p.step), gone: !hh.hasId(p.step) }; if (floorSends.some((x) => x.camp === store.cur.meta.id && x.maps.includes(map.id) && x.at > hh.ut[hh.ut.length - 1])) return { ok: false, later: true }; } // (audit 25 Dec 2026: tokens sent to another floor since: this step put them on both)
      const what = store.history(map.id).state[type === 'history.redo' ? 'redoLabel' : 'undoLabel']; // (YT2: what it took back, in words)
      // Prototype 14: the tokens the phones moved since that copy was taken stay where they are now
      const moved = phoneMoves.get(map.id); const keep = new Map();
      if (moved) for (const l of map.layers) if (moved.has(l.id)) keep.set(l.id, { l: { ...l }, t: moved.get(l.id) });
      const exhWas = exhLinked() ? new Map(map.layers.filter((l) => l.role === 'token').map((l) => [l.id, exhOf(l.cond)])) : null;
      // the players' eyes (no undo steps) and what they saw stay too: undo never takes them away
      const eyes = (map.fx || []).filter((f) => f.eye);
      const eyeIds = new Set(eyes.map((f) => f.id));
      const seen = fogSights(map.fog && map.fog.ops).filter((o) => o.eye && eyeIds.has(o.eye));
      const fightRound = state.init && state.init.running && state.init.mapId === map.id && map.round ? map.round.n : null; // (in a fight the round belongs to the turn order: Undo of a map step leaves it)
      const rm = roundMoves.get(map.id); const rn = map.round ? map.round.n : null; const rv = rm ? roundVals(map) : null;
      const ok = store.history(map.id).step(map, type === 'history.redo' ? 'redo' : 'undo');
      if (ok && fileMoves.length) { for (const f of fileMoves) if (!fs.existsSync(f.from.path)) followFile(f.from, f.to, map); hydrateMap(map); }
      if (ok && rm) roundPut(map, rm, rv, rn, ok); // (audit 25 Dec 2026)
      if (ok && fightRound != null && map.round) map.round = { ...map.round, n: fightRound };
      if (ok && cancel) store.history(map.id).forget();
      if (ok && keep.size) for (const l of map.layers) { const k = keep.get(l.id); if (k) for (const [g, keys] of Object.entries(LOOSE)) if (k.t[g] > ok) for (const f of keys) { if (k.l[f] === undefined) delete l[f]; else l[f] = k.l[f]; } }
      // (YD6; audit 25 Dec 2026) Exhausted: the level the card was set to since stays on the token; one the step itself put on or took off goes to the card
      if (ok && exhWas) {
        const ids = [];
        for (const l of map.layers) { if (!exhWas.has(l.id) || exhOf(l.cond) === exhWas.get(l.id)) continue; const k = keep.get(l.id); if (k && k.t.exh > ok) l.cond = exhSet(l.cond, exhWas.get(l.id)); else ids.push(l.id); }
        if (ids.length) exhFromTokens(map, ids, exhWas);
      }
      if (ok && eyes.length) {
        map.fx = map.fx.filter((f) => !f.eye && !eyeIds.has(f.id)).concat(eyes);
        const have = new Set(fogSights(map.fog.ops).map((o) => o.id));
        for (const o of seen) if (!have.has(o.id) && opAt(o) >= ok) map.fog.ops.push(o); // (audit 25 Dec 2026: only what was seen since that copy: Redo of Everything covered left all of it open)
      }
      // (bug hunt DR3, 30 Nov 2026) the picture of a drawing as it was many steps ago has been cleared away (osKept
      // keeps those of the last 24 steps): known as missing at once, so the Draw tool makes it again, instead of a
      // blank map and a "Missing" message first
      if (ok && map.os && map.bg && map.bg.path && !map.bg.missing && !fs.existsSync(map.bg.path)) map.bg.missing = true;
      if (ok) { floorView(map); bumpFog(map.id); bumpRev(map.id); store.touch(map.id); broadcast(); }
      return { ok, label: ok ? (cancel ? 'Put back' : type === 'history.undo' ? 'Undone' : 'Redone') : null, what: ok ? what || null : null };
    }

    // ----- campaign structure -----
    case 'map.reset': { // Beta 1: a damaged map starts over empty
      if (!store.resetMap(p.id)) return { ok: false };
      bumpFog(p.id);
      broadcast();
      return { ok: true, label: 'Map started over' };
    }
    case 'chapter.add': case 'chapter.rename': case 'chapter.remove': case 'chapter.restore':
    case 'chapter.move': case 'chapter.ambience': case 'chapter.fight':
    case 'map.add': case 'map.rename': case 'map.duplicate': case 'map.remove': case 'map.restore': case 'map.move': {
      const wasLive = state.liveMapId;
      // (YC27) the open map deleted: its neighbour in the same chapter opens (after it, else before it)
      const sib = type === 'map.remove' && p.id === state.editMapId && store.chapterOf(p.id);
      // (batch 3, S12) a floor of a stack deleted: the nearest floor (the one below, else the one above) takes its place,
      // open here and, when it was on the table, on the table: the TV does not go dark
      const fl = type === 'map.remove' ? floorsOf(p.id) : null;
      // (Glinn, 17 Dec 2026) the nearest floor with a picture (below first, then above); an empty one only when none has one
      const pics = (id) => { const m = id && store.map(id); return !!(m && m.bg); };
      const nearOf = (f) => { const i = f.indexOf(p.id); for (let d = 1; d < f.length; d++) for (const j of [i - d, i + d]) if (f[j] && pics(f[j])) return f[j]; return f[i - 1] || f[i + 1] || null; };
      const near = fl ? nearOf(fl) : null;
      const next = near && p.id === state.editMapId ? near : sib ? sib.maps[sib.maps.indexOf(p.id) + 1] || sib.maps[sib.maps.indexOf(p.id) - 1] || null : null;
      if (type === 'map.add' && p.path && WallsImport.isVtt(p.path) && !library.vttImagePath(p.path)) return { ok: false, error: `${path.basename(p.path)} has no map picture in it, or it is damaged` }; // (it became a map without a picture, and nothing was said)
      const res = store.structure(type, p);
      if (!res.ok) return res;
      if (type === 'map.move') floorsTogether(p.id); // (Floors: a stack's tile moves every floor of it, kept next to each other)
      // (YT7) the newest delete: Ctrl Z takes it back too, after its toast is gone
      if ((type === 'map.remove' || type === 'chapter.remove') && res.undo) lastDelete = { camp: store.cur.meta.id, at: Date.now(), undo: res.undo, label: res.label };
      if ((type === 'map.restore' || type === 'chapter.restore') && lastDelete && lastDelete.undo.payload.id === p.id) lastDelete = null;
      // a new map made from a Universal VTT file (or a map with a walls file next to it) brings its walls
      if (type === 'map.add' && p.path && store.map(res.id) && wallsForBg(store.map(res.id), { path: p.path })) {
        // (YC34) the walls do not arrive silently: the "added" word says how many, and that line of sight is on
        const wm = store.map(res.id); const dn = wm.walls.filter((w) => w.door).length; const wn = wm.walls.length - dn;
        res.wallsWord = `with ${wn} wall${wn === 1 ? '' : 's'}, ${dn} door${dn === 1 ? '' : 's'}${wm.vision && wm.vision.on ? ' (line of sight on)' : ''}`;
      }
      const ids = store.allMapIds();
      if (type === 'map.add' || type === 'map.duplicate') { bumpFog(res.id); if (p.open !== false) setEdit(res.id); }
      if (!ids.includes(state.liveMapId)) liveSet(null);
      // (YC4) the map on the table deleted: its Undo sends it back to the TV
      if (wasLive && !state.liveMapId && res.undo && (type === 'map.remove' || type === 'chapter.remove')) res.undo.payload.wasLive = wasLive;
      if (wasLive === p.id && near && ids.includes(near) && type === 'map.remove') { // (S12)
        liveSet(near); state.quickSend = near; pushRecent(near, true); setEdit(near);
        if (res.undo) res.undo.payload.liveNear = near;
      }
      if ((type === 'map.restore' || type === 'chapter.restore') && p.wasLive && ids.includes(p.wasLive) && (!state.liveMapId || (p.liveNear && state.liveMapId === p.liveNear))) { liveSet(p.wasLive); if (!player) openPlayer(); }
      if (type === 'map.restore') floorNudge(p.id); // (S21: its place among the floors taken since: just above it)
      if (!store.everyMapId().includes(state.editMapId)) state.editMapId = (next && ids.includes(next) ? next : null) || state.liveMapId || ids[0] || null; // (Beta 3.11: an atlas map may be the one being edited)
      if (type === 'chapter.add' && p.withMap !== false) {
        // a new chapter starts with one empty map so there is something to open
        const r = store.structure('map.add', { chapterId: res.id, name: 'New map' });
        bumpFog(r.id);
        setEdit(r.id);
      }
      broadcast();
      return res;
    }

    // ----- walls from a file (Universal VTT or Foundry VTT) onto the map being edited -----
    case 'walls.load': {
      const map = store.map(p.mapId || state.editMapId);
      if (!map || !p.path) return { ok: false };
      let n;
      try { n = WallsImport.isVtt(p.path) ? library.vttWalls(p.path) : WallsImport.read(p.path, { scene: p.scene, prefer: map.bg ? map.bg.name : map.name }); } catch (e) { return { ok: false, error: `Could not read the walls: ${e.message}` }; }
      if (n.choose) return { ok: false, choose: n.choose };
      if (!n.walls || !n.walls.length) return { ok: false, error: 'This file has no walls' }; // (YC28) the map's walls stay as they are
      store.history(map.id).before(map, null, 'wall.import');
      const g0 = JSON.stringify([map.grid.type, map.grid.size, map.grid.angle, map.grid.ox, map.grid.oy]);
      let res;
      if (WallsImport.isVtt(p.path) && !map.bg && !map.os && n.hasImage) { // (audit 25 Dec 2026: a drawn map's picture is its drawing's)
        mapstate.apply(map, 'bg.set', { path: p.path }, library.media);
        res = importWalls(map, n, { fresh: true });
      } else res = importWalls(map, n, { fresh: false, add: !!p.add });
      if (JSON.stringify([map.grid.type, map.grid.size, map.grid.angle, map.grid.ox, map.grid.oy]) !== g0) res.label = `${res.label}; the grid now follows the file`; // (YC9)
      store.touch(map.id);
      broadcast();
      for (const op of mapstate.recordSight(map, lastSight(map.id), true)) { bumpFog(map.id); sendFogDelta(map.id, { op }); }
      return { ok: true, label: res.label, undoable: true, walls: map.walls.length };
    }

    // ----- Beta 3.11: the atlas -----
    case 'atlas.add': case 'atlas.remove': case 'atlas.restore': case 'atlas.world': case 'atlas.found': case 'atlas.look': {
      const res = store.structure(type, p);
      if (!res.ok) return res;
      if (type === 'atlas.add') { bumpFog(res.id); if (p.open !== false) state.atlasEdit = res.id; }
      if (type === 'atlas.remove') {
        if (state.atlas && state.atlas.id === p.id) { state.atlas = null; if (res.undo) res.undo.payload = { ...res.undo.payload, show: true }; } // (audit YP18: Undo puts it on the TV again)
        if (state.atlasEdit === p.id) state.atlasEdit = store.atlas().world;
        if (state.editMapId === p.id) state.editMapId = state.liveMapId || store.allMapIds()[0] || null;
      }
      if (type === 'atlas.restore' && !state.atlasEdit) state.atlasEdit = p.id;
      if (type === 'atlas.restore' && p.show && !state.atlas) atlasShow(p.id, { edit: false });
      broadcast();
      return res;
    }
    case 'atlas.show': return atlasShow(p.id || store.atlas().world, p);
    case 'atlas.hide': { // off the TV: the battlemap is there again; the GM is back on it too
      if (!state.atlas) return { ok: true };
      state.atlas = null;
      broadcast();
      return { ok: true, label: 'Map taken off the table' };
    }
    case 'atlas.note': { // a place's note next to it on the TV; once more puts it away
      if (!state.atlas) return { ok: false, error: 'This map is not on the table' };
      const amap = store.map(state.atlas.id);
      const mk = amap && amap.marks.find((x) => x.id === p.id && x.kind === 'place');
      if (!mk || !mk.note) return { ok: false };
      const on = 'on' in p ? !!p.on : !(state.atlas.note && state.atlas.note.id === mk.id);
      state.atlas.note = on ? { id: mk.id, at: Date.now() } : null;
      if (on && mk.hidden) { store.history(amap.id).before(amap, null, 'mark.update', 'Place shown'); mk.hidden = false; store.touch(amap.id); } // (audit YP31: its note shows the place too)
      broadcast();
      return { ok: true, shown: on };
    }

    // ----- (Floors, first try 14 Dec 2026) -----
    case 'floor.add': { // a new empty map as a floor above or below the open one, and the GM goes to it
      const cur = store.map(state.editMapId); const ch = cur && store.chapterOf(cur.id);
      if (!cur || !ch) return { ok: false };
      if (cur.travel && (cur.travel.go || cur.travel.fight)) handle('travel.set', { mapId: cur.id, go: false, fight: false }); // (audit FLOOR-2: a floor of a stack does not travel: it halts first)
      const plain = !cur.floor || !cur.floor.stack; // (its Undo takes the floor field off again when the stack is one map then)
      if (plain) cur.floor = { stack: mapstate.newId('fl'), n: 0, look: { ...FLOOR_LOOK } };
      const f = floorsOf(cur.id) || [cur.id];
      const i = f.indexOf(cur.id); const up = p.dir !== 'below';
      const nb = store.map(f[up ? i + 1 : i - 1]);
      const n = nb ? (cur.floor.n + nb.floor.n) / 2 : cur.floor.n + (up ? 1 : -1);
      const base = String(cur.name).replace(/( (above|below))+$/i, '') || cur.name; // (not "X above above")
      const r = store.structure('map.add', { chapterId: ch.id, name: `${base} ${up ? 'above' : 'below'}`, index: ch.maps.indexOf(cur.id) + (up ? 1 : 0) });
      if (!r.ok) return r;
      const m = store.map(r.id);
      m.floor = { stack: cur.floor.stack, n, look: { ...floorLook(cur.id) } };
      m.view = { ...cur.view }; m.grid = { ...cur.grid }; // (lined up with the floor it was made from)
      // (batch 3, S8) the stack's snapshots are on this floor too, as places that keep it as it is until it is saved again
      m.snaps = snapsOf(cur).filter((s) => s.stack).map((s) => ({ id: s.id, name: s.name, t: s.t, trans: { ...(s.trans || {}) }, thumb: s.thumb, stack: true, data: { keep: true } }));
      bumpFog(m.id); store.touch(m.id); store.touch(cur.id);
      handle('floor.go', { to: m.id, gmOnly: true }); // (adding a floor is preparing: the table stays on the floor it shows)
      const undo = { type: 'floor.unadd', payload: { id: m.id, from: cur.id, plain } };
      lastDelete = { camp: store.cur.meta.id, at: Date.now(), undo, label: `${m.name} added` }; // (Ctrl Z takes it back too)
      return { ok: true, id: m.id, label: `${m.name} added`, undo };
    }
    case 'floor.out': { // Take out of the floors: the floor becomes a map of its own; a stack left with one map is a plain map
      const m = store.map(p.id); const f = m && floorsOf(m.id);
      if (!f) return { ok: false };
      const fl = m.floor; delete m.floor;
      const rest = floorsOf(f.find((x) => x !== m.id));
      if (!rest) for (const x of f) { const o = store.map(x); if (o && o.id !== m.id) { delete o.floor; store.touch(o.id); } }
      bumpRev(m.id); store.touch(m.id);
      broadcast();
      return { ok: true, label: `${m.name} is a map of its own`, undo: { type: 'floor.in', payload: { id: m.id, floor: fl, mates: f } } };
    }
    case 'floor.in': { // the Undo of Take out of the floors
      const m = store.map(p.id);
      if (!m || !p.floor) return { ok: false };
      m.floor = p.floor;
      for (const x of p.mates || []) { const o = store.map(x); if (o && !o.floor) { o.floor = { stack: p.floor.stack, n: (p.mates.indexOf(x) - p.mates.indexOf(m.id)) + p.floor.n, look: { ...p.floor.look } }; store.touch(o.id); } }
      store.touch(m.id); broadcast();
      return { ok: true, label: 'Back among the floors' };
    }
    case 'floor.unadd': { // the Undo of Add a floor: the new map goes, and a stack left with one map is a plain map again
      const m = store.map(p.id);
      if (!m) return { ok: false };
      const wasEdit = state.editMapId === p.id;
      const r = store.structure('map.remove', { id: p.id });
      if (!r.ok) return r;
      if (lastDelete && lastDelete.undo && lastDelete.undo.payload && lastDelete.undo.payload.id === p.id) lastDelete = null;
      const from = store.map(p.from);
      if (from && from.floor && !floorsOf(from.id)) { if (p.plain) delete from.floor; store.touch(from.id); }
      if (state.liveMapId === p.id) liveSet(from ? from.id : null);
      if (wasEdit || !store.map(state.editMapId)) setEdit(from ? from.id : state.liveMapId || store.allMapIds()[0]);
      broadcast();
      return { ok: true, label: 'Floor taken back' };
    }
    case 'floor.ready': return readyFloorClock(p);
    case 'floor.done': return finishFloorClock(p);
    case 'floor.go': { // up or down: the open map and the map on the table change without the cover, with a short glide
      const cur = store.map(state.editMapId); const f = cur && floorsOf(cur.id);
      if (!f) return { ok: false };
      // (batch 2, M3: one move at a time) a press during a running move waits as ONE step (the last press wins) and runs
      // when the move has ended; none is lost, none starts mid-move
      const left = floorMoving();
      if (left > 0 && (p.dir || p.to)) {
        state.floorPending = p.to ? { to: p.to, gmOnly: p.gmOnly, at: cur.id } : { dir: p.dir, at: cur.id }; // (audit FLOOR-4: a jump waits too)
        broadcast();
        return { ok: true, queued: true };
      }
      const to = p.to || f[f.indexOf(cur.id) + (p.dir === 'down' ? -1 : 1)];
      if (!to || !f.includes(to) || to === cur.id) return { ok: false };
      const onTable = !p.gmOnly && cur.id === state.liveMapId; // (Glinn: the TV comes along only when the GM is on the floor it shows; gmOnly: never)
      state.floorMove = { from: cur.id, to, distance: Math.abs(f.indexOf(to) - f.indexOf(cur.id)), dir: f.indexOf(to) > f.indexOf(cur.id) ? 'up' : 'down', look: floorLook(to), at: Date.now() }; // (the zoom between the floors, on both screens)
      setEdit(to);
      if (!onTable) state.floorMove = { ...state.floorMove, gmOnly: true };
      if (onTable) {
        // (batch 3, S17) what a send cleans up for the map left: its moments at a spot, a token shown from it
        state.moments = state.moments.filter((mo) => mo.x == null);
        if (state.show && state.show.mapId !== to) showDrop();
        const mv = state.floorMove; liveSet(to); state.floorMove = mv; state.quickSend = to; state.floorGlide = to; pushRecent(to, true);
      }
      beginFloorClock(state.floorMove, onTable);
      broadcast(); // (the arrows are free again)
      const last = to; const noParty = onTable && noPartyOn(last); const lm = store.map(last);
      return { ok: true, id: last, noParty, label: p.label || (noParty && lm ? `${lm.name} is on the table · no party tokens here` : null) }; // (audit FLOOR-18)
    }
    case 'token.floor': { // (D5, Glinn 17 Dec 2026) tokens to the floor above or below, on the same spot of the table; the floor is not left
      const from = store.map(p.from || state.editMapId); const f = from && floorsOf(from.id);
      if (!f) return { ok: false, error: 'This map has no floors' };
      const toId = p.to ? (f.includes(p.to) && p.to !== from.id ? p.to : null) : f[f.indexOf(from.id) + (p.dir === 'down' ? -1 : 1)]; const to = toId && store.map(toId); // (to: any floor of the stack, Send to floor …)
      if (!to) return { ok: false, error: p.to ? 'No such floor' : p.dir === 'down' ? 'No floor below' : 'No floor above' };
      const ls = (p.ids || []).map((id) => from.layers.find((l) => l.id === id && l.role === 'token')).filter(Boolean);
      if (!ls.length) return { ok: false };
      // (Glinn, 17 Dec 2026) a hero has one token on the whole stack: not onto a floor where theirs stands already
      const heroThere = ls.map((l) => charTokOwner(l, true)).find((n) => n && to.layers.some((x) => x.role === 'token' && x.player !== false && charTokOwner(x, true) === n));
      if (heroThere) return { ok: false, error: `${heroThere} is on ${to.name} already` };
      store.history(from.id).noRedo(); store.history(to.id).noRedo(); // (audit 25 Dec 2026: a Redo from before put the tokens on both floors, or on none)
      const vf = from.view || { x: 0, y: 0, zoom: 1 }; const vt = to.view || { x: 0, y: 0, zoom: 1 };
      const sp = (x, y) => ({ x: (x * (vf.zoom || 1) + (vf.x || 0) - (vt.x || 0)) / (vt.zoom || 1), y: (y * (vf.zoom || 1) + (vf.y || 0) - (vt.y || 0)) / (vt.zoom || 1) });
      const k = (vf.zoom || 1) / (vt.zoom || 1); const wasAt = []; // (4.1: for the Undo, off a floor of hexes)
      for (const l of ls) {
        const copy = JSON.parse(JSON.stringify(l)); delete copy.at; delete copy.ride; delete copy.oref;
        const q = p.at && ls.length === 1 && Number.isFinite(p.at.x) && Number.isFinite(p.at.y) ? p.at : sp(l.x, l.y); copy.x = q.x; copy.y = q.y; // (at: placing a hero who stands on another floor: where the click was)
        copy.size = Math.max(0.25, (Number(l.size) || 1) * k);
        // (4.1) hexes: a token that stood on its place, or was clicked onto one, stands on one here too, by its size, never past a
        // wall; one that already does stays. An Undo puts it where it stood, unless it was moved since
        const G = to.grid; const was = p.back && (p.was || []).find((w) => w.id === l.id && Math.hypot(w.sx - l.x, w.sy - l.y) < 2e-3);
        if (was) { copy.x = was.x; copy.y = was.y; copy.size = Math.abs((l.size || 1) - was.ssize) < 1e-3 ? was.size || 1 : copy.size; }
        else if (Geom.isHex(G)) {
          const at = q === p.at ? mapstate.hexOn(G, q.x, q.y) && Geom.snap(G, q.x, q.y, copy.size) : Geom.isHex(from.grid) && mapstate.hexOn(from.grid, l.x, l.y) && !mapstate.hexOn(G, q.x, q.y) && mapstate.bigSnap(to, { x: q.x, y: q.y }, copy.size);
          if (at) { copy.x = at.x; copy.y = at.y; }
        }
        if (p.hide) copy.hidden = true; else if (p.show && p.show.includes(l.id)) copy.hidden = false; // (Glinn 25 Dec 2026: the party placed hidden; its Undo shows who was seen before)
        if (to.layers.some((x) => x.id === copy.id)) copy.id = `${copy.id}f${Date.now().toString(36)}`;
        handle('layer.adopt', { mapId: to.id, layer: copy, noHistory: true });
        if (Geom.isHex(from.grid)) wasAt.push({ id: copy.id, x: l.x, y: l.y, size: l.size, sx: copy.x, sy: copy.y, ssize: copy.size });
      }
      handle('layer.removeMany', { mapId: from.id, ids: ls.map((l) => l.id), noHistory: true }); // (two maps, no undo step on either: the toast's Undo sends them back)
      const name = ls.length > 1 ? `${ls.length} tokens` : `${ls[0].name}${ls[0].n ? ` ${ls[0].n}` : ''}`;
      const ids = ls.map((l) => (to.layers.some((x) => x.id === l.id) ? l.id : null)).filter(Boolean);
      const undo = { type: 'token.floor', payload: { ids, to: from.id, from: to.id, back: true, ...(wasAt.length ? { was: wasAt } : {}), ...(p.hide ? { show: ls.filter((l) => !l.hidden).map((l) => l.id) } : {}) } }; // (back: an Undo, not itself undone by Ctrl Z) // (back to the floor they came from, also after a jump of several)
      if (p.back) floorSends = floorSends.filter((x) => !(x.undo.payload.from === from.id && x.undo.payload.ids.some((id) => (p.ids || []).includes(id)))); // (sent back: that step is done with)
      else floorSends = [...floorSends, { camp: store.cur.meta.id, at: Date.now(), maps: [from.id, to.id], undo, label: `${name} on ${to.name}` }].slice(-20);
      return { ok: true, label: `${name} on ${to.name}`, undo };
    }
    case 'hero.here': { // (Glinn, 17 Dec 2026) one token a hero on a stack: placing one who stands on another floor brings that one here, to the click
      const here = store.map(state.editMapId); const f = here && floorsOf(here.id); if (!f || !p.path) return { ok: true, moved: false };
      const who = charTokOwner({ path: p.path }, true); if (!who) return { ok: true, moved: false };
      for (const id of f) {
        if (id === here.id) continue; const m = store.map(id); if (!m) continue;
        const l = m.layers.find((x) => x.role === 'token' && x.player !== false && charTokOwner(x, true) === who); if (!l) continue;
        const r = handleCmd('token.floor', { ids: [l.id], from: m.id, to: here.id, at: { x: p.x, y: p.y }, hide: !!p.hide });
        return r && r.ok ? { ...r, moved: true, id: l.id, label: `${who} came from ${m.name}` } : r;
      }
      return { ok: true, moved: false };
    }
    case 'floor.move': { // (D4, Glinn 17 Dec 2026) a floor moves in its stack: dir 'up' / 'down' one floor, to: onto another floor's place, n: its Undo
      const m = store.map(p.id); const f = floorsOf(p.id);
      if (!m || !f) return { ok: false };
      const old = m.floor.n; const i = f.indexOf(m.id); const nOf = (id) => store.map(id).floor.n;
      let n = null;
      if (Number.isFinite(Number(p.n)) && p.n !== null) n = Number(p.n);
      else if (p.to) {
        const j = f.indexOf(p.to); if (j < 0 || j === i) return { ok: false };
        const nb = f[j > i ? j + 1 : j - 1]; n = nb ? (nOf(p.to) + nOf(nb)) / 2 : nOf(p.to) + (j > i ? 1 : -1);
      } else {
        const s = p.dir === 'down' ? -1 : 1; const j = i + s; if (j < 0 || j >= f.length) return { ok: false };
        const nb = f[j + s]; n = nb ? (nOf(f[j]) + nOf(nb)) / 2 : nOf(f[j]) + s;
      }
      if (n === old) return { ok: false };
      m.floor.n = n;
      for (const id of f) bumpRev(id);
      store.touch(m.id); broadcast();
      return { ok: true, label: `${m.name} moved`, undo: { type: 'floor.move', payload: { id: m.id, n: old } } };
    }
    case 'floor.look': { // Smaller, Dimmer, Blur of the floor below: kept on every floor of the stack
      const f = floorsOf(state.editMapId);
      if (!f) return { ok: false };
      const look = p.reset ? { ...FLOOR_LOOK } : { ...floorLook(state.editMapId) };
      if (!p.reset) {
        if (['ascend', 'fade', 'instant'].includes(p.style)) look.style = p.style;
        if (/^#[a-f0-9]{6}$/i.test(p.air)) look.air = p.air;
        for (const k of ['shadow', 'lift', 'desat', 'tint']) if (Number.isFinite(p[k])) look[k] = Math.min(1, Math.max(0, p[k]));
      }
      if (!p.reset) for (const k of ['dim', 'blur', 'move']) if (Number.isFinite(Number(p[k]))) look[k] = Math.max(0, Math.min(k === 'blur' ? 8 : k === 'move' ? 6 : 0.6, Number(p[k])));
      if (p.live) { // (a slider in the hand: the TV shows it at once, a light message; the command itself comes once, on change)
        if (player && !player.isDestroyed() && f.includes(state.liveMapId)) player.webContents.send('event', { kind: 'floorLook', look });
        return { ok: true, live: true };
      }
      for (const id of f) { store.map(id).floor.look = { ...look }; store.touch(id); }
      broadcast();
      return { ok: true };
    }
    // ----- what the GM edits / what the table shows -----
    case 'atlas.open': { // (Beta 3.12) the Map table works on this map of the atlas (none given: the one it had, else the world map)
      const id = store.isAtlas(p.id) ? p.id : store.isAtlas(state.atlasEdit) ? state.atlasEdit : (state.atlas && state.atlas.id) || store.atlas().world;
      state.atlasEdit = store.isAtlas(id) ? id : null;
      broadcast();
      return { ok: true, id: state.atlasEdit };
    }
    case 'edit.open':
      if (store.isAtlas(p.id)) { state.atlasEdit = p.id; broadcast(); return { ok: true, atlas: true }; } // (world and regional maps are worked on in the Map table)
      setEdit(p.id);
      broadcast();
      return { ok: true };
    case 'table.send': {
      const id = p.id || state.editMapId;
      if (!store.map(id)) return { ok: false };
      // (YU8) after Prepare the maps, the first send starts tonight's session (no title): the campaign page says
      // Back to the table and Home says Last played just now, so Play never puts the title over a live map
      if (!state.session && store.cur) { store.cur.meta.lastSession = Date.now(); markEvening(); store.touch(); state.session = { started: Date.now() }; }
      if (state.liveMapId !== id) state.moments = state.moments.filter((m) => m.x == null); // a moment at a spot stays with its map
      if (state.show && state.show.mapId !== id) showDrop(); // (Beta 3.2: a token shown from the map before)
      if (store.isAtlas(id)) return atlasShow(id, p); // (Beta 3.11: a world or regional map goes over the battlemap)
      const flTo = !state.atlas && state.liveMapId && state.liveMapId !== id && (floorsOf(id) || []).includes(state.liveMapId); // (Floors: another floor of the stack on the table: the move, not the cover)
      state.atlas = null; // (a battlemap sent to the table takes the world map off it)
      const flFrom = state.liveMapId;
      liveSet(id);
      if (flTo) { const f = floorsOf(id); state.floorMove = { from: flFrom, to: id, distance: Math.abs(f.indexOf(id) - f.indexOf(flFrom)), dir: f.indexOf(id) > f.indexOf(flFrom) ? 'up' : 'down', look: floorLook(id), at: Date.now() }; }
      state.quickSend = p.fade || flTo ? id : null;
      state.floorGlide = flTo ? id : null;
      pushRecent(id, true); store.touch(); // (Beta 3.17: Continue on the home screen)
      const dark = keepsBlackout(); // (audit YO14) a map sent under a blackout waits under it: B shows it
      state.title = null; // the session's title gives way to the first map
      tip('sent');
      openPlayer(); // (YV10: a table window hidden behind comes to the front)
      broadcast();
      // YV11 (UX audit, 12 Dec 2026): with moving by phone on and none of the party's tokens on this map, every phone
      // says "Your token is not on this map": the GM hears it here first (gm-play.js offers Place the party)
      const sent = store.map(id);
      const noParty = noPartyOn(id);
      return { ok: true, id, noParty, dark, label: `${sent.name} is on the table${dark ? ' (blacked out) · B shows it' : ''}${noParty ? ' · no party tokens here' : ''}` };
    }
    case 'table.live':
      if (state.liveMapId) setEdit(state.liveMapId);
      broadcast();
      return { ok: true };
    case 'table.blackout':
      state.blackout = 'on' in p ? !!p.on : !state.blackout;
      state.blackoutPreview = false;
      if (state.blackout && p.open && !player) openPlayer();
      broadcast();
      return { ok: true, label: state.blackout ? 'Table blacked out' : null };
    // (audit YO7) the TV says when a map takes a while to load, and when it opened without its picture
    case 'table.loading':
      state.tvLoading = p.on ? p.id || null : null;
      if (p.timedOut) sendEvent({ kind: 'toast', text: 'The TV opened without the map picture', level: 'error', ms: 6000 });
      broadcast();
      return { ok: true };
    case 'table.open': openPlayer(); return { ok: true }; // (YV10: an open table window comes to the front)
    case 'table.close': closePlayer(); return { ok: true };
    case 'table.toggle': if (player) closePlayer(); else openPlayer(); return { ok: true };
    // (4 Dec 2026) Record a loop of the TV: 10, 20 or 30 s of what it shows, as an MP4 that loops without a jump
    case 'loop.record': {
      if (!player || player.isDestroyed()) return { ok: false, why: 'Open the table first' };
      if (state.blackout) return { ok: false, why: 'The table is blacked out' };
      const live = state.liveMapId ? store.map(state.liveMapId) : null;
      const r = LoopRec.start({ tv: player, seconds: p.seconds, name: live ? live.name : 'Table' });
      if (r.ok) loopKey = tvKey();
      return r;
    }
    case 'loop.cancel': return { ok: LoopRec.cancel('cancelled') };
    case 'loop.reveal': if (p.file && fs.existsSync(p.file) && path.extname(p.file) === '.mp4') shell.showItemInFolder(p.file); return { ok: true };
    case 'table.calibrate':
      state.calibrating = !!p.on;
      if (state.calibrating && !player) openPlayer();
      broadcast();
      return { ok: true };
    case 'table.test': // Options → Picture: grey steps and colours, or the reference picture, on the TV to set the picture by
      state.testPicture = p.on ? (p.kind === 'reference' ? 'reference' : 'pattern') : false;
      if (state.testPicture && !player) openPlayer();
      broadcast();
      return { ok: true };

    // ----- screen moments (moments.js): earthquake, gas, blood ... over the whole TV -----
    case 'moment.play': {
      const d = Moments.BY[p.id];
      if (!d) return { ok: false };
      const now = Date.now();
      if (d.id === 'lightning') { handle('strike.now', {}); return { ok: true, closed: !player }; }
      // a lasting moment that is on: a second click stops it
      const on = state.moments.find((m) => m.id === d.id && !m.stop);
      const moveTo = on && !d.dur && d.spot && p.toggle !== false && p.x != null && p.y != null && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)); // (YG12: dragged to a new spot: it moves there)
      if (moveTo) { on.stop = now; momentQuiet(on); if (!p.look && on.o) p = { ...p, look: on.o }; }
      else if (on && !d.dur && p.toggle !== false) { on.stop = now; if (d.loopSound) sendEvent({ kind: 'stopone', key: `mo:${on.key}` }); broadcast(); return { ok: true, stopped: true, label: `${d.label} stopped` }; }
      if (on && !d.dur && !moveTo) return { ok: true }; // a cue turns it on: it already is
      state.moments = state.moments.filter((m) => Moments.alive(m, now));
      const at = d.spot && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)) && p.x !== null && p.y !== null;
      const o = (p.look && typeof p.look === 'object' ? p.look : null) || (settings.momentLook || {})[d.id] || null; // (I8: as the GM set it up: Strength, Colour, Stays; YG6, YG9: or the look it had when it was stopped or picked)
      const m = { key: `mo${now.toString(36)}${Math.random().toString(36).slice(2, 5)}`, id: d.id, seed: 1 + Math.floor(Math.random() * 997), x: at ? Number(p.x) : null, y: at ? Number(p.y) : null, mapId: (at && p.mapId) || state.liveMapId, t0: now, dur: d.dur ? Math.round(d.dur * ((o && o.len) || 1)) : null, stop: null, ...(o ? { o } : {}) };
      state.moments.push(m);
      { // (YG13: too many at once: the oldest fades out as it always does, a short burst before a lasting one)
        const live = state.moments.filter((x) => !x.stop && x !== m);
        const order = [...live.filter((x) => x.dur), ...live.filter((x) => !x.dur)];
        for (let i = 0; i < live.length - 5; i++) { order[i].stop = now; momentQuiet(order[i]); }
        while (state.moments.length > 12) momentQuiet(state.moments.shift());
      }
      if (RoomLights && d.dur) RoomLights.event('moment', d.id);
      if (p.sound !== false && player) {
        const snd = momentSound(d.id, true); // a sound just added to Audio/SFX counts at once
        if (snd && snd.url) sendEvent({ kind: 'sound', url: snd.url, name: snd.builtin ? `moment-${d.id}` : snd.name, volume: (settings.boardVolume ?? 0.8) * (o && o.vol != null ? o.vol : 1), id: now, ...(d.loopSound ? { loop: true, key: `mo:${m.key}` } : {}) }); // (Glinn: Dread's sound loops while it is on)
      }
      broadcast();
      return { ok: true, key: m.key, closed: !player, label: d.dur ? null : `${d.label} is on` }; // (YG37.2: the same from a key)
    }
    // ----- dice, the wheel of luck, death saves -----
    case 'dice.roll': case 'wheel.spin': case 'death.roll': {
      let r;
      if (type === 'death.roll' && FXDATA.rulesOf(settings.rules).dice.death === false) return { ok: false, error: 'No death saves in this game' }; // (5 Dec 2026, the review: Pathfinder and Cyberpunk RED)
      { const k = type === 'dice.roll' ? 'dice' : type === 'wheel.spin' ? 'wheel' : 'death'; const o = state.dice; // (YG2: a double click rolls once)
        if (o && o.kind === k && Date.now() - (o.t0 - 60) < 400) return { ok: true, id: o.id, closed: !player, roll: o, again: true }; }
      if (type === 'dice.roll') r = rollDice(p);
      else if (type === 'wheel.spin') r = spinWheel(p);
      else { // (YI18: whose death save it is, a name only; a 20 and a 1 called by their names)
        const value = randomInt(1, 21); const who = typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 40) : null;
        r = { ok: true, roll: { kind: 'death', value, good: value >= 10, label: value === 20 ? 'Natural 20' : value === 1 ? 'Natural 1' : value >= 10 ? 'Success' : 'Failure', ...(who ? { name: who } : {}), ...(/^dnd/.test(FXDATA.rulesOf(settings.rules).id) && (value === 20 || value === 1) ? { meaning: value === 20 ? 'Up with 1 HP' : 'Two failures' } : {}), stops: [REEL.death], reveal: REEL.death + REEL.after } };
      }
      if (!r.ok) return r;
      const now = Date.now();
      const dur = r.roll.reveal + (r.roll.kind === 'dice' ? 6000 : 6500);
      const roll = { id: `r${now.toString(36)}${randomInt(0, 1296).toString(36)}`, t0: now + 60, dur, seed: randomInt(1, 1e9), ...r.roll };
      state.dice = roll;
      if (RoomLights && roll.crit) setTimeout(() => RoomLights.event(roll.crit), roll.reveal || 0);
      logRoll({ id: roll.id, kind: roll.kind, t0: roll.t0, reveal: roll.reveal, label: roll.kind === 'dice' ? roll.label : roll.kind === 'wheel' ? roll.title : roll.name ? `${roll.name}: death save` : 'Death save',
        total: roll.kind === 'dice' ? roll.total : roll.kind === 'death' ? roll.value : roll.label, dice: roll.dice || null, good: roll.good ?? null, crit: roll.crit || null });
      broadcast();
      return { ok: true, id: roll.id, closed: !player, roll };
    }
    case 'dice.clear':
      if (!state.dice) return { ok: false };
      state.dice = null;
      broadcast();
      return { ok: true };
    case 'wheel.save': {
      if (!store.cur || !p.wheel) return { ok: false };
      const list = [...wheelList()];
      const i = list.findIndex((x) => x.id === p.wheel.id);
      const w = cleanWheel(p.wheel, i >= 0 ? list[i] : null);
      if (i >= 0) list[i] = w; else list.push(w);
      store.cur.meta.wheels = list.slice(0, 40);
      store.touch();
      broadcast();
      return { ok: true, id: w.id };
    }
    // one entry at a time, on the wheel as it is now (two quick additions never overwrite each other)
    case 'wheel.edit': {
      if (!store.cur) return { ok: false };
      const list = [...wheelList()];
      const i = list.findIndex((x) => x.id === p.id);
      if (i < 0) return { ok: false };
      const w = list[i];
      let entries = w.entries.map((e) => ({ ...e }));
      if (p.add && String(p.add.label ?? '').trim()) { const e = { label: String(p.add.label).trim(), weight: p.add.weight ?? 1, color: p.add.color || DICE_COLORS[entries.length % DICE_COLORS.length] }; const at = Number.isInteger(p.add.at) && p.add.at >= 0 && p.add.at < entries.length ? p.add.at : entries.length; entries.splice(at, 0, e); } // (YG39.6: Undo puts a deleted entry back in its old place)
      if (p.update && p.update.entryId) entries = entries.map((e) => (e.id === p.update.entryId ? { ...e, ...p.update.patch, id: e.id } : e));
      if (p.remove) entries = entries.filter((e) => e.id !== p.remove);
      list[i] = cleanWheel({ ...w, entries }, w);
      store.cur.meta.wheels = list.slice(0, 40);
      store.touch();
      broadcast();
      return { ok: true, id: w.id };
    }
    // ----- tables for the wheel: paste, files, the library's Tables folder, back out as CSV (renderer/table-parse.js) -----
    case 'wheel.import': {
      // entries the GM screen read from pasted text: a new wheel, or more entries for one (into)
      if (!store.cur) return { ok: false };
      const entries = (p.entries || []).filter((e) => String(e.label || '').trim());
      if (!entries.length) return { ok: false, error: 'No entries in that text' };
      const list = [...wheelList()];
      const i = p.into ? list.findIndex((x) => x.id === p.into) : -1;
      if (i < 0 && list.length >= 40) return { ok: false, error: 'Forty wheels at most' };
      const w = i >= 0 ? cleanWheel({ ...list[i], entries: [...list[i].entries, ...entries.map(({ label, weight }) => ({ label, weight }))] }, list[i])
        : cleanWheel({ name: p.name || 'Table', entries: entries.map(({ label, weight }) => ({ label, weight })) }, null);
      if (i >= 0) list[i] = w; else list.push(w);
      store.cur.meta.wheels = list;
      store.touch();
      broadcast();
      return { ok: true, id: w.id, label: i >= 0 ? `${entries.length} entries added to ${w.name}` : `${w.name}: ${w.entries.length} entries` };
    }
    case 'wheel.importFiles': {
      // .txt, .csv, .md files (from the PC or the library): one wheel each, named after the file
      if (!store.cur) return { ok: false };
      return (async () => {
        let files = p.paths || null;
        if (!files) {
          const r = await dialog.showOpenDialog(gm, { title: 'Tables for the wheel', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Tables', extensions: ['txt', 'csv', 'md', 'tsv'] }] });
          if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
          files = r.filePaths;
        }
        const made = []; const empty = [];
        for (const f of files.slice(0, 40)) {
          let text = '';
          try { if (fs.statSync(f).size < 1024 * 1024) text = fs.readFileSync(f, 'utf8'); } catch {}
          const name = path.parse(f).name.replace(/[_]+/g, ' ').trim();
          const t = TableParse.parse(text, { name });
          if (!t.entries.length) { empty.push(name); continue; }
          const r = handle('wheel.import', { name, entries: t.entries });
          if (r.ok) made.push({ id: r.id, name, n: t.entries.length }); else empty.push(name);
        }
        const label = made.length ? (made.length > 1 ? `${made.length} wheels added` : `${made[0].name}: ${made[0].n} entries`) : 'No entries in that file';
        return { ok: made.length > 0, made, empty, label, id: made.length ? made[made.length - 1].id : null };
      })();
    }
    case 'wheel.library': {
      // the tables in the library (Tables), the same for every campaign
      const dir = library.root ? path.join(library.root, 'Tables') : null;
      const out = [];
      const walk = (d, depth) => {
        let list = [];
        try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
        for (const x of list) {
          if (out.length >= 200) return;
          const f = path.join(d, x.name);
          if (x.isDirectory() && depth < 3 && !x.name.startsWith('.')) walk(f, depth + 1);
          else if (x.isFile() && /\.(txt|csv|md|tsv)$/i.test(x.name)) {
            let t = { entries: [], die: null };
            try { if (fs.statSync(f).size < 1024 * 1024) t = TableParse.parse(fs.readFileSync(f, 'utf8')); } catch {}
            out.push({ path: f, rel: path.relative(dir, f).split(path.sep).join('/'), name: path.parse(f).name, n: t.entries.length, die: t.die });
          }
        }
      };
      if (dir) { fs.mkdirSync(dir, { recursive: true }); walk(dir, 0); }
      out.sort((a, b) => a.rel.localeCompare(b.rel));
      return { ok: true, dir, tables: out };
    }
    case 'wheel.export': {
      // as a CSV file: where the GM picks (to: 'file') or into the library's Tables folder (to: 'library')
      const w = wheelList().find((x) => x.id === p.id);
      if (!w) return { ok: false };
      const base = w.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Wheel';
      return (async () => {
        let file = p.file || null;
        if (!file && p.to === 'library') {
          const dir = path.join(library.root, 'Tables');
          fs.mkdirSync(dir, { recursive: true });
          file = path.join(dir, `${base}.csv`);
          for (let k = 2; fs.existsSync(file); k++) file = path.join(dir, `${base} (${k}).csv`);
        }
        if (!file) {
          const r = await dialog.showSaveDialog(gm, { title: 'Export the wheel', defaultPath: path.join(app.getPath('documents'), `${base}.csv`), filters: [{ name: 'CSV', extensions: ['csv'] }] });
          if (r.canceled || !r.filePath) return { ok: false, canceled: true };
          file = r.filePath;
        }
        try { fs.writeFileSync(file, '\ufeff' + TableParse.toCsv(w)); } catch (e) { return { ok: false, error: `Could not save: ${e.message}` }; }
        return { ok: true, path: file, label: p.to === 'library' ? `${w.name} is in the library now (Tables)` : `Saved as ${path.basename(file)}` };
      })();
    }
    case 'wheel.remove': {
      if (!store.cur) return { ok: false };
      const list = [...wheelList()];
      const i = list.findIndex((x) => x.id === p.id);
      if (i < 0) return { ok: false };
      const [w] = list.splice(i, 1);
      store.cur.meta.wheels = list;
      store.touch();
      broadcast();
      return { ok: true, label: `${w.name} deleted`, undo: { type: 'wheel.restore', payload: { wheel: w, index: i } } };
    }
    case 'wheel.restore': {
      if (!store.cur || !p.wheel) return { ok: false };
      const list = [...wheelList()];
      list.splice(Math.min(list.length, p.index || 0), 0, p.wheel);
      store.cur.meta.wheels = list;
      store.touch();
      broadcast();
      return { ok: true, label: `${p.wheel.name} is back` };
    }
    case 'moment.stop': {
      const now = Date.now();
      let n = 0; const again = []; // (YG6: the lasting ones, to start again with their look and place)
      for (const m of state.moments) if (!m.stop && (!p.id || m.id === p.id || m.key === p.id)) { m.stop = now; n++; if ((Moments.BY[m.id] || {}).loopSound) sendEvent({ kind: 'stopone', key: `mo:${m.key}` }); if (!m.dur) again.push({ id: m.id, x: m.x, y: m.y, mapId: m.mapId, look: m.o || null }); }
      if (n) broadcast();
      return { ok: true, stopped: n, again, label: n ? (p.id ? null : 'Screen effects stopped') : null };
    }

    // ----- cues: map, light, weather, effects, fog, sound and a moment in one click -----
    case 'cue.save': {
      if (!store.cur) return { ok: false };
      const map = store.map(p.mapId || state.editMapId);
      if (!map) return { ok: false };
      const list = cueList();
      const used = new Set(list.map((c) => c.slot).filter(Boolean));
      const slot = [1, 2, 3, 4, 5, 6, 7, 8].find((n) => !used.has(n)) || null;
      const c = { id: mapstate.newId('q'), name: String(p.name || `Cue ${list.length + 1}`).trim().slice(0, 60) || 'Cue', slot, mapId: map.id, parts: cueParts(p), data: cueCapture(map, p) };
      store.cur.meta.cues = [...list, c];
      store.touch();
      broadcast();
      return { ok: true, id: c.id, label: `${c.name} saved${slot ? ` (F${slot})` : ''}` };
    }
    case 'cue.update': {
      const c = cueList().find((x) => x.id === p.id);
      if (!c) return { ok: false };
      if (p.name != null) c.name = String(p.name).trim().slice(0, 60) || c.name;
      if ('slot' in p) {
        const n = Number(p.slot);
        const slot = Number.isInteger(n) && n >= 1 && n <= 8 ? n : null;
        if (slot) for (const o of cueList()) if (o !== c && o.slot === slot) o.slot = c.slot || null; // they swap keys
        c.slot = slot;
      }
      if (p.parts) c.parts = cueParts(p, c);
      if (p.recapture) { const map = store.map(state.editMapId); if (map) { c.mapId = map.id; c.data = cueCapture(map, p, c.data); } }
      else if ('moment' in p || 'play' in p || 'spotify' in p) {
        c.data = { ...c.data, ...('moment' in p ? { moment: Moments.BY[p.moment] ? p.moment : null } : {}), ...('play' in p ? { play: p.play || null } : {}), ...('spotify' in p ? { spotify: p.spotify ? String(p.spotify).slice(0, 40) : null } : {}) };
        if ('spotify' in p && !(p.parts && 'spotify' in p.parts)) c.parts = { ...c.parts, spotify: !!c.data.spotify };
        // picking a sound or a moment switches that part on (None switches it off)
        if ('moment' in p && !(p.parts && 'moment' in p.parts)) c.parts = { ...c.parts, moment: !!c.data.moment };
        if ('play' in p && !(p.parts && 'sound' in p.parts)) c.parts = { ...c.parts, sound: !!c.data.play };
      }
      store.touch();
      broadcast();
      return { ok: true, label: p.recapture ? `${c.name}: saved from the scene again` : null };
    }
    case 'cue.move': {
      const list = cueList();
      const i = list.findIndex((x) => x.id === p.id);
      const j = i + (p.dir > 0 ? 1 : -1);
      if (i < 0 || j < 0 || j >= list.length) return { ok: false };
      [list[i], list[j]] = [list[j], list[i]];
      store.touch();
      broadcast();
      return { ok: true };
    }
    case 'cue.remove': {
      const list = cueList();
      const i = list.findIndex((x) => x.id === p.id);
      if (i < 0) return { ok: false };
      const [c] = list.splice(i, 1);
      store.touch();
      broadcast();
      return { ok: true, label: `${c.name} deleted`, undo: { type: 'cue.restore', payload: { cue: c, index: i } } };
    }
    case 'cue.restore': {
      if (!store.cur || !p.cue) return { ok: false };
      const list = cueList();
      list.splice(Math.min(list.length, p.index || 0), 0, p.cue);
      store.cur.meta.cues = list;
      store.touch();
      broadcast();
      return { ok: true, label: `${p.cue.name} is back` };
    }
    // ----- I7 (Glinn): a trigger: its steps in order (waits between), the map's part one undo step; the message's Undo
    // takes back the map's part and puts back the conversation, the handouts, the fight music, a countdown and the turn order
    case 'trigger.run': {
      const m = store.map(p.mapId || state.editMapId);
      let tr = m && (m.triggers || []).find((x) => x.id === p.id);
      if (!tr) return { ok: false };
      if (!tr.steps.length) return { ok: false, error: `${tr.name} has no steps yet` };
      if (p.again !== false && trigIsOn(tr)) return trigBack(m, tr); // (XA2: clicked again: what that run did is taken back)
      const key = `trg-${tr.id}-${Date.now()}`;
      if (tr.steps.some(lookMissing)) { // (a trigger made before it kept them: how they are now, from here on)
        handle('trigger.update', { mapId: m.id, id: tr.id, steps: tr.steps.map((s) => withLook(s, true)) });
        tr = (store.map(m.id).triggers || []).find((x) => x.id === p.id) || tr;
      }
      trigUndo.set(key, { mapId: m.id, trig: tr.id, map: false, talk: structuredClone(state.talk || null), handouts: structuredClone(state.handouts || []), fightNow: state.fightNow, timer: structuredClone(state.timer || null), init: structuredClone(state.init || null), prep: structuredClone(initPrep.get(prepKeys(m.id).pop()) || null) });
      while (trigUndo.size > 20) trigUndo.delete(trigUndo.keys().next().value);
      const waitsFor = tr.steps.some((s, i) => s.kind === 'wait' && tr.steps.slice(i + 1).some((x) => x.kind !== 'wait')); // (YG10: while it waits it is running: a second click stops the rest, it does not start it again)
      if (tr.steps.some(trigCanBack) || waitsFor) trigOn.set(tr.id, { key, sig: trigSig(tr), mapId: m.id }); else trigOn.delete(tr.id); // (XA2: on, until clicked again)
      runTrigger(m, tr, key, 0, p.alphas || {});
      return { ok: true, label: tr.name, undo: { type: 'trigger.undo', payload: { key } } };
    }
    case 'trigger.look': { // a step takes how its handout lies or its portraits look right now
      const m = store.map(p.mapId || state.editMapId);
      const tr = m && (m.triggers || []).find((x) => x.id === p.id);
      if (!tr || !tr.steps[p.i]) return { ok: false };
      return handle('trigger.update', { mapId: m.id, id: tr.id, steps: tr.steps.map((s, j) => (j === p.i ? withLook(s, false) : s)) });
    }
    case 'trigger.undo': {
      const u = trigUndo.get(p.key);
      if (!u) return { ok: false };
      trigUndo.delete(p.key);
      if (u.trig && trigOn.get(u.trig) && trigOn.get(u.trig).key === p.key) trigOn.delete(u.trig); // (XA2: undone: no longer on)
      u.stopped = true;
      spotifyUnnote(u.noted); // (a mood that still waits for Unmute)
      if (state.init && state.init.running && !(u.init && u.init.running)) { handle('init.end', {}); initUndo.pop(); } // (audit 25 Dec 2026: the fight it started ends as by hand: the round stayed on the table, and a travelling map in its fight)
      // (audit 25 Dec 2026: every step of this run and no other. It took back the newest one, whatever it was: only the part after a Wait, or a token moved since)
      let later = false;
      if (u.map && u.steps && store.map(u.mapId)) {
        const hh = store.history(u.mapId);
        while (u.steps.has(hh.topId())) { const r = handle('history.undo', { mapId: u.mapId, step: hh.topId() }); if (!r || !r.ok) break; }
        later = [...u.steps].some((x) => hh.hasId(x));
      }
      prepKeep(state.init); if (u.prep && !(u.init && u.init.running)) { prepForget(u.mapId); initPrep.set(u.mapId, u.prep); } if (u.init) prepForget(u.init.mapId); // (the fight it started was prepared: so it is again)
      state.talk = u.talk; state.handouts = u.handouts; state.fightNow = u.fightNow; state.timer = u.timer; state.init = u.init;
      keepInit(); // (bug hunt MA9, 30 Nov 2026: a fight the trigger started is gone in the campaign file too, or the next session opened with it)
      broadcast();
      return { ok: true, label: 'Taken back', ...(later ? { later } : {}) };
    }
    case 'cue.play': {
      const c = cueList().find((x) => x.id === p.id || (p.slot && x.slot === p.slot));
      if (!c) return { ok: false };
      const P = c.parts || {};
      const D = c.data;
      const target = P.map ? store.map(c.mapId) : store.map(state.liveMapId) || store.map(state.editMapId);
      if (!target) return { ok: false, error: `${c.name}: its map is gone.` };
      const key = `cue-${c.id}-${Date.now()}`;
      const on = (type, q) => handle(type, { mapId: target.id, coalesce: key, stepLabel: `Cue ${c.name}`, ...q });
      if (P.map) {
        if (state.liveMapId !== target.id) handle('table.send', { id: target.id });
        setEdit(target.id);
        on('view.update', D.view);
      }
      if (P.light) on('light.update', { darkness: D.light.darkness, tint: D.light.tint, mood: D.light.mood || null, fade: true });
      if (P.weather) on('weather.preset', { name: D.weather.name, layers: D.weather.layers });
      if (P.effects && target.id === c.mapId) for (const f of target.fx) if (f.id in D.fx && !!f.hidden !== D.fx[f.id]) on('fx.update', { id: f.id, hidden: D.fx[f.id] });
      if (P.fog) on('fog.enabled', { enabled: D.fog.enabled });
      if (P.fight) state.fightNow = !!D.fight;
      if (P.sound && D.play) handle('sound.play', { path: D.play });
      if (P.moment && D.moment) handle('moment.play', { id: D.moment, toggle: false });
      if (P.spotify && D.spotify && spotifyMood(D.spotify)) spotifyAuto(D.spotify);
      broadcast();
      return { ok: true, label: c.name };
    }

    // ----- snapshots (2.1): the map as it is now, saved; played back from its timeline -----
    case 'snap.save': {
      if (!store.cur) return { ok: false };
      const map = store.map(p.mapId || state.editMapId);
      if (!map) return { ok: false };
      // (batch 3, S8, Glinn: "a snapshot applies to all of the floors") on a floor of a stack: one entry with the same id
      // on every floor, each with its own scene, one picture
      const fl = floorsOf(map.id);
      const maps = fl ? fl.map((id) => store.map(id)) : [map];
      for (const m of maps) if (!Array.isArray(m.snaps)) m.snaps = [];
      if (maps.some((m) => m.snaps.length >= SNAPS_MAX)) return { ok: false, error: `A map keeps up to ${SNAPS_MAX} snapshots` };
      const n = map.snaps.length + 1;
      const base = { id: mapstate.newId('q'), name: String(p.name || '').trim().slice(0, 60) || `Snapshot ${n}`, t: Date.now(), trans: cleanTrans(n > 1 ? p.trans : null), thumb: null };
      saveSnapThumb(base, p.thumb);
      for (const m of maps) {
        const s = { ...base, trans: { ...base.trans }, data: mapstate.sceneOf(m) };
        if (fl) s.stack = true;
        m.snaps.push(s);
        m.snapAt = s.id;
        store.touch(m.id);
      }
      broadcast();
      return { ok: true, id: base.id, n, label: `${base.name} saved${n <= 8 ? ` (F${n})` : ''}` };
    }
    case 'snap.update': { // a new name, how it comes in
      const f = findSnap(p.id);
      if (!f) return { ok: false };
      for (const x of snapAll(f)) {
        if (p.name != null) x.s.name = String(p.name).trim().slice(0, 60) || x.s.name;
        if (p.trans === null) x.s.trans = cleanTrans(null);
        else if (p.trans) x.s.trans = cleanTrans(p.trans, x.s.trans);
        store.touch(x.map.id);
      }
      broadcast();
      return { ok: true };
    }
    case 'snap.resave': { // the map as it is now goes into it (a stack's: every floor as it is now)
      const f = findSnap(p.id);
      if (!f) return { ok: false };
      const all = snapAll(f);
      const old = all.map((x) => ({ mapId: x.map.id, data: x.s.data, t: x.s.t, thumb: x.s.thumb }));
      const t = Date.now();
      saveSnapThumb(f.s, p.thumb);
      for (const x of all) {
        x.s.data = mapstate.sceneOf(x.map);
        x.s.t = t; x.s.thumb = f.s.thumb;
        x.map.snapAt = x.s.id;
        store.touch(x.map.id);
      }
      broadcast();
      return { ok: true, label: `${f.s.name}: saved again`, undo: { type: 'snap.put', payload: { id: f.s.id, list: old } } };
    }
    case 'snap.put': { // (undo of saving again)
      const list = Array.isArray(p.list) ? p.list : [{ mapId: null, data: p.data, t: p.t, thumb: p.thumb }];
      let done = null;
      for (const it of list) {
        const f = it.mapId ? (() => { const m = store.map(it.mapId); const s = snapsOf(m).find((x) => x.id === p.id); return s ? { map: m, s } : null; })() : findSnap(p.id);
        if (!f || !it.data) continue;
        Object.assign(f.s, { data: it.data, t: it.t || f.s.t, thumb: it.thumb || null });
        store.touch(f.map.id); done = f;
      }
      if (!done) return { ok: false };
      broadcast();
      return { ok: true, label: `${done.s.name} as it was` };
    }
    case 'snap.move': { // earlier or later on the timeline (a stack's: on every floor)
      const f = findSnap(p.id);
      if (!f) return { ok: false };
      let moved = false;
      for (const x of snapAll(f)) {
        const list = x.map.snaps;
        const i = list.indexOf(x.s);
        const j = Number.isInteger(p.to) ? Math.max(0, Math.min(list.length - 1, p.to)) : i + (p.dir > 0 ? 1 : -1);
        if (j < 0 || j >= list.length || j === i) continue;
        list.splice(i, 1);
        list.splice(j, 0, x.s);
        store.touch(x.map.id); moved = true;
      }
      if (!moved) return { ok: false };
      broadcast();
      return { ok: true };
    }
    case 'snap.remove': {
      const f = findSnap(p.id);
      if (!f) return { ok: false };
      const list = [];
      for (const x of snapAll(f)) {
        const i = x.map.snaps.indexOf(x.s);
        x.map.snaps.splice(i, 1);
        store.touch(x.map.id);
        list.push({ mapId: x.map.id, snap: x.s, index: i });
      }
      broadcast();
      return { ok: true, label: `${f.s.name} deleted`, undo: { type: 'snap.restore', payload: list.length > 1 ? { list } : list[0] } };
    }
    case 'snap.restore': {
      const list = Array.isArray(p.list) ? p.list : [p];
      let back = null;
      for (const it of list) {
        const map = store.map(it.mapId);
        if (!map || !it.snap || !it.snap.id) continue;
        if (!Array.isArray(map.snaps)) map.snaps = [];
        if (map.snaps.some((x) => x.id === it.snap.id)) continue;
        map.snaps.splice(Math.min(map.snaps.length, it.index || 0), 0, it.snap);
        store.touch(map.id); back = it.snap;
      }
      if (!back) return { ok: false };
      broadcast();
      return { ok: true, label: `${back.name} is back` };
    }
    case 'snap.play': {
      // which one: by id; or n (F1 to F8) or next, on the map on the table (else on the one open here)
      let f = p.id && p.id !== 'next' ? findSnap(p.id) : null;
      if (!f && (p.n || p.next || p.id === 'next')) {
        const m = snapMap(p.mapId);
        const list = snapsOf(m);
        if (!list.length) return { ok: false, error: 'This map has no snapshots yet', none: true };
        let i;
        if (p.n) i = Number(p.n) - 1;
        else {
          i = list.findIndex((x) => x.id === m.snapAt) + 1;
          if (i >= list.length) return { ok: false, error: `${list[list.length - 1].name} was the last snapshot`, last: true };
        }
        if (!list[i]) return { ok: false, error: `${m.name} has no snapshot ${p.n}`, none: true };
        f = { map: m, s: list[i] };
      }
      if (!f) return { ok: false, error: 'This snapshot is gone' };
      const { map, s } = f;
      const all = snapAll(f); // (a stack's snapshot: every floor that holds it)
      // leaving a snapshot the map was changed since, at the table: keep how it was, the GM may still want it (snap.keep)
      let unsaved = null;
      const prev = snapsOf(map).find((x) => x.id === map.snapAt);
      if (p.offerSave && prev) {
        const prevAll = snapAll({ map, s: prev });
        const off = prevAll.filter((x) => !mapstate.sceneMatches(x.map, x.s.data));
        if (off.length) {
          snapKeep = { id: prev.id, maps: prevAll.map((x) => ({ mapId: x.map.id, data: mapstate.sceneOf(x.map) })) };
          const mine = snapKeep.maps.find((x) => x.mapId === off[0].map.id);
          unsaved = { id: prev.id, name: prev.name, what: sceneChanges(off[0].s.data, off[0].map.os ? { ...mine.data, bg: off[0].s.data.bg } : mine.data) };
        }
      }
      // quiet: onto the map only (to look at it or change it), no transition, the table stays as it is.
      // A map that is not on the table (while the table shows another one) is never sent there by a snapshot (2.2).
      // (Floors) a floor counts as on the table when its stack is
      const onTable = state.liveMapId === map.id || (s.stack && (floorsOf(map.id) || []).includes(state.liveMapId));
      const away = !!player && !onTable;
      const quiet = !!p.quiet || away;
      if (quiet || !player) setEdit(map.id);
      const t = s.trans || {};
      const key = `snap-${Date.now()}`;
      for (const x of all) handle('scene.apply', { mapId: x.map.id, scene: x.s.data, fade: !quiet && t.fade ? 10 : 0, stepLabel: `Snapshot ${s.name}`, coalesce: key });
      if (!quiet) {
        // 2.5: a lasting moment (poison gas, dread, frost …) a snapshot brought belongs to that snapshot: it ends when
        // another one comes, unless that one brings the same. Moments started from the Toolbox are left alone.
        const next = t.moment && Moments.BY[t.moment] ? t.moment : null;
        const nowT = Date.now();
        for (const mo of state.moments) if (mo.snap && !mo.stop && !mo.dur && mo.id !== next) { mo.stop = nowT; momentQuiet(mo); }
        if (next) {
          const mr = handle('moment.play', { id: next, toggle: false });
          // started now, or still on from the snapshot before (one started by hand stays the GM's)
          const mo = state.moments.find((x) => (mr && mr.key ? x.key === mr.key : x.id === next && !x.stop && x.snap));
          if (mo) mo.snap = s.id;
        }
        if (t.sound) handle('sound.play', { path: t.sound });
        if (t.music === 'fight') state.fightNow = true;
        else if (t.music === 'calm') state.fightNow = false;
        else if (t.music === 'mood' && t.mood && spotifyMood(t.mood)) spotifyAuto(t.mood);
      }
      for (const x of all) { x.map.snapAt = x.s.id; store.touch(x.map.id); }
      broadcast();
      return { ok: true, id: s.id, mapId: map.id, label: s.name, unsaved, away };
    }
    case 'snap.keep': { // the changes made before switching away go into that snapshot after all
      const f = findSnap(p.id);
      if (!f || !snapKeep || snapKeep.id !== p.id) return { ok: false, error: 'Those changes are gone' };
      const all = snapAll(f);
      const old = all.map((x) => ({ mapId: x.map.id, data: x.s.data, t: x.s.t, thumb: x.s.thumb }));
      const keep = snapKeep; snapKeep = null;
      const key = `snap-${Date.now()}`;
      for (const x of all) {
        const k = keep.maps.find((y) => y.mapId === x.map.id);
        if (!k) continue;
        x.s.data = k.data; x.s.t = Date.now();
        // 4.3: the same snapshot played again (it is on the table now): the table shows what was just saved into it,
        // or the map would still differ from it and every press would ask again
        if (x.map.snapAt === x.s.id) handle('scene.apply', { mapId: x.map.id, scene: x.s.data, fade: 0, stepLabel: `Snapshot ${x.s.name}`, coalesce: key });
        store.touch(x.map.id);
      }
      broadcast();
      return { ok: true, label: `${f.s.name}: the changes are saved in it`, undo: { type: 'snap.put', payload: { id: f.s.id, list: old } } };
    }

    // ----- countdown on the TV -----
    case 'timer.start': {
      const seconds = Math.min(5999, Math.max(1, Math.round(Number(p.seconds) || 30)));
      state.timer = {
        id: `t${Date.now().toString(36)}`, mode: p.mode === 'dramatic' ? 'dramatic' : 'normal', total: seconds,
        endsAt: Date.now() + seconds * 1000, left: null, label: String(p.label || '').slice(0, 80), sound: p.sound !== false, side: ['left', 'center'].includes(p.side) ? p.side : 'right',
      };
      if (!player) openPlayer();
      broadcast();
      return { ok: true, id: state.timer.id };
    }
    case 'timer.pause':
      if (!state.timer || !state.timer.endsAt) return { ok: false };
      state.timer.left = Math.max(0, state.timer.endsAt - Date.now());
      state.timer.endsAt = null;
      broadcast();
      return { ok: true };
    case 'timer.resume':
      if (!state.timer || state.timer.endsAt) return { ok: false };
      state.timer.endsAt = Date.now() + (state.timer.left || 0);
      state.timer.left = null;
      broadcast();
      return { ok: true };
    case 'timer.side': // move a running dial
      if (!state.timer) return { ok: false };
      state.timer.side = ['left', 'center'].includes(p.side) ? p.side : 'right';
      broadcast();
      return { ok: true };
    case 'timer.add': {
      const t = state.timer;
      if (!t) return { ok: false };
      const ms = Math.round(Number(p.seconds) || 0) * 1000;
      if (t.endsAt) { if (t.endsAt <= Date.now()) return { ok: false }; t.endsAt = Math.max(Date.now() + 1000, t.endsAt + ms); } else t.left = Math.max(1000, (t.left || 0) + ms);
      t.total = Math.max(1, t.total + ms / 1000);
      broadcast();
      return { ok: true };
    }
    case 'timer.stop': { // (YG17: a stop by mistake can be undone: the same time left, paused or running as before)
      const o = state.timer; const now = Date.now();
      state.timer = null;
      broadcast();
      const left = o ? (o.endsAt ? o.endsAt - now : o.left || 0) : 0;
      if (!o || left < 1000) return { ok: true };
      return { ok: true, label: 'Countdown stopped', undo: { type: 'timer.restore', payload: { mode: o.mode, total: o.total, label: o.label, sound: o.sound, side: o.side, left, running: !!o.endsAt } } };
    }
    case 'timer.restore': {
      const left = Math.min(5999000, Math.max(1000, Math.round(Number(p.left) || 0)));
      state.timer = {
        id: `t${Date.now().toString(36)}`, mode: p.mode === 'dramatic' ? 'dramatic' : 'normal', total: Math.max(left / 1000, Math.min(5999, Number(p.total) || 0)),
        endsAt: p.running ? Date.now() + left : null, left: p.running ? null : left, label: String(p.label || '').slice(0, 80), sound: p.sound !== false, side: ['left', 'center'].includes(p.side) ? p.side : 'right',
      };
      if (!player) openPlayer();
      broadcast();
      return { ok: true };
    }

    // 4.5: Build → Map → Hold: original: the map without its colours, while the button is held
    case 'look.peek':
      sendEvent({ kind: 'lookPeek', on: !!p.on });
      return { ok: true };
    // 4.8: the GM took the Map tool (or put it away): the TV keeps its fog ready for a move
    case 'move.prepare':
      if (player && !player.isDestroyed()) player.webContents.send('event', { kind: 'prepMove', on: !!p.on });
      return { ok: true };
    // 4.5: Options → Looks on the TV: try a look on the TV without changing anything
    case 'look.try': {
      const what = LOOK_PARTS.includes(p.what) ? p.what : 'map';
      // (audit YO22) a try that would show nothing says why (a closed table no longer stops it: YQ21.6 below opens it)
      if ((what === 'map' || what === 'round') && !state.liveMapId) return { ok: false, why: 'no-map', error: 'Send a map first' };
      if (what === 'talk' && state.talk) return { ok: false, why: 'talk', error: 'Someone is talking' };
      if (what === 'init' && initInfo()) return { ok: false, why: 'fight', error: 'The fight\'s turn order is on the table' };
      // (Prototype 7) as it is set now, or the style asked for: a look, or a variant of one
      const L = TABLE_STYLES[p.look] ? { base: TABLE_STYLES[p.look], variant: p.look === TABLE_STYLES[p.look] ? null : p.look } : what === 'map' && p.look === 'fade' ? { base: 'fade', variant: null } : lookFor(what);
      const play = () => sendEvent({ kind: 'lookTry', what, look: L.base, variant: L.variant, size: settings.talk && settings.talk.size });
      // (YQ21.6) a closed table opens, like the other buttons that show something there, and plays it once it is up
      if (!player || player.isDestroyed()) { openPlayer(); player.webContents.once('did-finish-load', () => setTimeout(play, 900)); return { ok: true, opened: true }; }
      play();
      return { ok: true };
    }
    // ----- Beta 3.2: show a token to the table -----
    case 'show.start': { // { id, reveal }: a token of the map on the table; while one turns, it joins the show
      const map = store.map(state.liveMapId);
      if (state.screen !== 'play' || !map) return { ok: false, error: 'Send the map to the table first' };
      const l = map.layers.find((x) => x.id === p.id && x.role === 'token');
      if (!l) return { ok: false, error: state.editMapId !== state.liveMapId ? 'This map is not on the table' : 'That token is gone' };
      const now = Date.now();
      let s = state.show;
      if (!s || s.phase !== 'show' || s.mapId !== map.id) {
        const sides = showSides();
        s = state.show = { id: `s${now.toString(36)}`, mapId: map.id, at: now, spinAt: now + SHOW_FLY, endAt: 0, phase: 'show', ids: [], turn: showTurn(sides), sides };
      }
      if (!s.ids.includes(l.id)) {
        if (s.ids.length >= SHOW_MAX) return { ok: false, error: `${SHOW_MAX} at a time` };
        s.ids.push(l.id);
      }
      // all turn together; the one that came last turns once whole, and they fly back on a whole turn
      s.endAt = s.spinAt + s.turn * Math.max(1, Math.ceil((now + SHOW_FLY + s.turn - s.spinAt - 50) / s.turn));
      if (p.reveal && l.hidden) handle('layer.update', { mapId: map.id, id: l.id, hidden: false });
      if (!player) openPlayer();
      showNext();
      broadcast();
      return { ok: true, ids: s.ids.slice() };
    }
    case 'show.end': // a click on the GM screen or Esc: back at once
      return { ok: showBack() };

    // ----- talk: NPC portraits over the map -----
    case 'talk.on':
      if (state.screen !== 'play' || !store.cur) return { ok: false, error: 'Start the table first: portraits show on the table while you play' }; // (Prototype 14)
      if (!state.talk) state.talk = { id: `k${Date.now().toString(36)}`, cast: [] };
      if (!player) openPlayer();
      broadcast();
      return { ok: true };
    case 'talk.off': { // (YK2: the cast, its order and the speaker kept for Undo)
      const was = state.talk;
      state.talk = null;
      broadcast();
      if (!was || !was.cast.length) return { ok: true };
      talkUndo = JSON.parse(JSON.stringify(was));
      return { ok: true, label: 'Conversation ended', undo: { type: 'talk.restore', payload: {} } };
    }
    case 'talk.restore': { // (YK2: after End; audit YK14 p.key: after one was taken out or pushed out, back where each stood)
      const snap = p.key ? talkSnaps.get(p.key) : talkUndo;
      if (!snap || state.screen !== 'play' || !store.cur) return { ok: false };
      if (p.key) talkSnaps.delete(p.key); else talkUndo = null;
      state.talk = snap;
      if (!player) openPlayer();
      broadcast();
      return { ok: true };
    }
    case 'talk.toggle': { // click a portrait: in, or out again; the newest stands in front
      if (!p.path) return { ok: false };
      if ((state.screen !== 'play' || !store.cur) && !p.out) return { ok: false, error: 'Start the table first: portraits show on the table while you play' }; // (Prototype 14: not from the campaign page)
      if (!state.talk) state.talk = { id: `k${Date.now().toString(36)}`, cast: [] };
      const cast = state.talk.cast;
      const i = cast.findIndex((c) => c.path === p.path);
      // Prototype 12: one standing behind comes to the front again; the one in front leaves
      if (i >= 0 && i < cast.length - 1 && !p.out) { cast.push(cast.splice(i, 1)[0]); if (!player) openPlayer(); broadcast(); return { ok: true, on: true, front: true }; }
      if (i >= 0 && p.in && !p.out) return { ok: true, on: true, front: true }; // (audit 25 Dec 2026: a click that brings in never takes out: the second click of a double click, sent before the first showed, took the portrait away again)
      const snap = (i >= 0 || cast.length >= 5) && !p.quiet ? talkSnap(state.talk) : null; // (audit YK14: Undo puts it back where it stood)
      let gone = null;
      if (i >= 0) gone = cast.splice(i, 1)[0];
      else if (p.out) return { ok: true, on: false };
      else {
        const m = library.media(p.path);
        cast.push({ path: m.path, url: m.url, name: m.name, alpha: p.alpha !== false });
        // (Glinn, 30 Nov 2026: who spoke today, newest first: the group "Spoke today" in the Conversation window)
        state.talkSeen = [{ path: m.path, name: m.name, kind: 'image' }, ...(state.talkSeen || []).filter((x) => x.path !== m.path)].slice(0, 40);
        while (cast.length > 5) gone = cast.shift(); // (Second Builder (second-conversation-rework): five at most, was three)
      }
      if (!player) openPlayer();
      broadcast();
      const undo = snap && gone ? { type: 'talk.restore', payload: { key: snap } } : undefined;
      if (undo) return { ok: true, on: i < 0, label: i >= 0 ? `${gone.name} taken out (Conversation)` : `${gone.name} stepped out: five stand there at most`, undo, pushed: i < 0 ? gone.path : undefined };
      return { ok: true, on: i < 0 };
    }
    case 'talk.size': { // Prototype 12: one portrait bigger or smaller than the others (Second Builder (second-conversation-rework): 30 % to 400 %, it may run off the TV; was 50 to 200 %)
      if (!p.path) return { ok: false };
      settings.portraitSize = { ...(settings.portraitSize || {}) };
      const v = Math.round(Math.min(5, Math.max(0.3, Number(p.scale) || 1)) * 100) / 100; // (Glinn: up to 500 %) // (Second Builder (second-conversation-sliders): to the percent, as the Size slider sets it; was steps of 5 %)
      if (Math.abs(v - 1) < 0.001) delete settings.portraitSize[p.path]; else settings.portraitSize[p.path] = v;
      clearTimeout(sizeSaveT); sizeSaveT = setTimeout(saveSettings, 600); // (the slider sends many; save once it rests)
      broadcast();
      return { ok: true, scale: v };
    }
    case 'talk.offset': { // Prototype 13: one portrait moved: x a share of its width (−0.5 … 0.5), y of its height (−0.4 … 0.4, up is +)
      if (!p.path) return { ok: false };
      settings.portraitOffset = { ...(settings.portraitOffset || {}) };
      const cl = (v, m, lo = -m) => Math.round(Math.min(m, Math.max(lo, Number(v) || 0)) * 100) / 100;
      const o = { x: cl(p.x, 4), y: cl(p.y, 0.8) }; // (22 Dec 2026: sideways across the TV: dragging one moves only that one) // (Glinn: down too, below its band, as far as up) // (Second Builder (second-conversation-rework): sideways up to its own width, up to 80 %, never down below its band)
      if (!o.x && !o.y) delete settings.portraitOffset[p.path]; else settings.portraitOffset[p.path] = o;
      clearTimeout(sizeSaveT); sizeSaveT = setTimeout(saveSettings, 600);
      broadcast();
      return { ok: true, ...o };
    }
    case 'talk.fx': { // Second Builder: a portrait's looks: Bloodied (amount 0 … 1), Shaded (how dark the top, 0 … 1; Beta 3.56: was 0.9), Hidden
      if (!p.path) return { ok: false };
      settings.portraitFx = { ...(settings.portraitFx || {}) };
      const cur = { ...(settings.portraitFx[p.path] || {}) };
      const n01 = (v, m) => Math.round(Math.min(m, Math.max(0, Number(v) || 0)) * 100) / 100;
      if ('bloodOn' in p) cur.bloodOn = !!p.bloodOn;
      if ('blood' in p) cur.blood = n01(p.blood, 1);
      if ('shadeOn' in p) cur.shadeOn = !!p.shadeOn;
      if ('shade' in p) cur.shade = n01(p.shade, 1);
      if ('hidden' in p) cur.hidden = !!p.hidden;
      if (p.reset) for (const k of Object.keys(cur)) delete cur[k];
      // (only what differs from a plain portrait is kept; the sliders' values stay while a look is switched off)
      if (!cur.bloodOn && !cur.shadeOn && !cur.hidden && cur.blood == null && cur.shade == null) delete settings.portraitFx[p.path]; else settings.portraitFx[p.path] = cur;
      clearTimeout(sizeSaveT); sizeSaveT = setTimeout(saveSettings, 600); // (the sliders send many; save once they rest)
      broadcast();
      return { ok: true, fx: settings.portraitFx[p.path] || null };
    }
    case 'talk.mirror': {
      settings.portraitMirror = { ...(settings.portraitMirror || {}) };
      if (settings.portraitMirror[p.path]) delete settings.portraitMirror[p.path]; else settings.portraitMirror[p.path] = true;
      saveSettings();
      broadcast();
      return { ok: true };
    }

    // ----- handouts, break screen -----
    case 'handout.show': { // add: with what lies there (a click, 22 Dec 2026); without: alone; one that lies there goes away (only: it stays, the others go); at: { x, y } dropped there
      if (!p.path) return { ok: false };
      if (p.only && hoShown(p.path)) {
        const swept = hoSnap(p.path); state.handouts = state.handouts.filter((h) => h.path === p.path); broadcast();
        const name = state.handouts[0].name;
        return swept ? { ok: true, shown: true, label: `${name} alone on the table`, undo: { type: 'handout.restore', payload: {} } } : { ok: true, shown: true };
      }
      if (hoShown(p.path)) { state.handouts = state.handouts.filter((h) => h.path !== p.path); broadcast(); return { ok: true, shown: false }; }
      if (p.add && state.handouts.length >= HO_MAX) return { ok: false, error: `${HO_MAX} handouts lie on the table: put one away first` };
      if (hoIsText(p.path)) { const T = hoText(p.path); if (T.error) return { ok: false, error: T.error }; } // (6 Dec 2026: a text; too long or gone: refused)
      const m = library.media(p.path);
      const it = { path: m.path, url: hoIsText(m.path) ? null : m.url, name: m.name, t: Date.now(), ...(hoIsText(m.path) ? { page: 0 } : {}) };
      // (Beta 3.6) the first time, or dropped at a place: it gets its place now and remembers it
      if (p.at && Number.isFinite(Number(p.at.x))) hoKeep(m.path, { ...(hoStored(m.path) || hoToss()), x: p.at.x, y: p.at.y });
      else if (!hoStored(m.path)) hoKeep(m.path, p.add ? hoFree(hoToss()) : hoToss());
      else if (p.add) { const s = hoStored(m.path); const f = hoFree(s, true); if (f !== s) hoKeep(m.path, f); }
      const swept = !p.add && hoSnap(m.path);
      state.handouts = p.add ? [...state.handouts, it] : [it];
      handoutShown(m);
      if (!player) openPlayer();
      broadcast();
      const dark = !!state.blackout; const under = dark ? ' (blacked out) · B shows it' : ''; // (a black TV shows it only after B)
      if (swept) return { ok: true, shown: true, dark, label: `${m.name} alone on the table${under}`, undo: { type: 'handout.restore', payload: {} } };
      return { ok: true, shown: true, dark, label: `${m.name} is on the table${under}` };
    }
    case 'handout.hide': { // one of them, or everything
      const all = !(p && p.path) && hoSnap();
      state.handouts = p && p.path ? state.handouts.filter((h) => h.path !== p.path) : [];
      broadcast();
      return all ? { ok: true, label: 'Table cleared', undo: { type: 'handout.restore', payload: {} } } : { ok: true };
    }
    case 'handout.restore': { // (YK6) the table as it lay before
      if (!hoUndo || !store.cur) return { ok: false };
      const u = hoUndo; hoUndo = null;
      for (const [path, lay] of u.lay) hoKeep(path, lay, false);
      saveSettings();
      state.handouts = u.list;
      if (!player) openPlayer();
      broadcast();
      return { ok: true, label: 'The table is back' };
    }
    case 'handout.layout': { // how this handout lies: remembered for the next time it is shown
      // live: while it is dragged (the TV follows through a small message, nothing is saved or sent round yet)
      if (!p.path) return { ok: false };
      const patch = p.patch || {};
      if (patch.reset) { const all = settings.handoutLayout || {}; delete all[hoKey(p.path)]; settings.handoutLayout = all; if (hoShown(p.path)) hoKeep(p.path, hoToss()); else saveSettings(); broadcast(); return { ok: true, layout: hoLayout(p.path) }; }
      const cur = hoLayout(p.path);
      const next = { ...cur };
      for (const f of ['x', 'y']) if (Number.isFinite(Number(patch[f])) && patch[f] !== null) next[f] = hoPos(patch[f], cur[f]);
      if ('size' in patch) next.size = hoSize(patch.size, cur.size);
      if ('rot' in patch) next.rot = hoRot(patch.rot);
      hoKeep(p.path, next, !p.live);
      if (p.live) { if (player && !player.isDestroyed()) player.webContents.send('event', { kind: 'handout', path: hoTv(p.path), lay: hoLayout(p.path) }); previewChanged('event'); } else broadcast();
      return { ok: true, layout: hoLayout(p.path) };
    }
    // (6 Dec 2026) a text handout's look (holo, up, wide), kept for it like its layout
    case 'handout.look': {
      if (!p.path || !hoIsText(p.path) || !HO_LOOKS.includes(p.look)) return { ok: false };
      const all = settings.handoutLook || {};
      if (p.look === 'holo') delete all[hoKey(p.path)]; else all[hoKey(p.path)] = p.look;
      const keys = Object.keys(all);
      if (keys.length > 400) for (const old of keys.slice(0, keys.length - 400)) delete all[old];
      settings.handoutLook = all;
      saveSettings();
      broadcast();
      return { ok: true, look: hoLook(p.path) };
    }
    // (22 Dec 2026) a text's size, kept for it like its look; none: by itself
    case 'handout.textSize': {
      if (!p.path || !hoIsText(p.path)) return { ok: false };
      const all = settings.handoutZoom || {}; const v = Number(p.size);
      if (v > 0) all[hoKey(p.path)] = Math.round(Math.min(2, Math.max(0.5, v)) * 100) / 100; else delete all[hoKey(p.path)];
      const keys = Object.keys(all);
      if (keys.length > 400) for (const old of keys.slice(0, keys.length - 400)) delete all[old];
      settings.handoutZoom = all;
      saveSettings();
      broadcast();
      return { ok: true, size: hoZoom(p.path) };
    }
    // a long text's page on the TV (from 0). pages: how many the GM's screen counted (the TV lays it out alike)
    case 'handout.page': {
      const i = (state.handouts || []).findIndex((h) => h.path === p.path);
      if (i < 0 || !hoIsText(p.path)) return { ok: false };
      const cur = state.handouts[i].page || 0;
      let n = Number.isFinite(Number(p.page)) ? Math.round(Number(p.page)) : cur + (Number(p.by) || 0);
      const max = Number.isFinite(Number(p.pages)) && Number(p.pages) >= 1 ? Math.round(Number(p.pages)) - 1 : 99;
      n = Math.max(0, Math.min(max, n));
      if (n !== cur) { state.handouts = state.handouts.map((h, k) => (k === i ? { ...h, page: n } : h)); broadcast(); }
      return { ok: true, page: n };
    }
    case 'handout.front': { // the one touched lies on top
      const i = state.handouts.findIndex((h) => h.path === p.path);
      if (i < 0) return { ok: false };
      if (i < state.handouts.length - 1) { state.handouts = [...state.handouts.filter((h, k) => k !== i), state.handouts[i]]; broadcast(); }
      return { ok: true };
    }
    // ----- Beta 3.6: spreads: what lies on the table, each in its place, kept under a name (in the campaign) -----
    case 'handout.spread.save': {
      const name = String(p.name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (!store.cur || !name) return { ok: false };
      if (!state.handouts.length) return { ok: false, error: 'Nothing lies on the table' };
      const items = state.handouts.map((h) => ({ key: hoKey(h.path), name: h.name, ...hoLayout(h.path) }));
      const all = hoSpreads().filter((x) => x.name.toLowerCase() !== name.toLowerCase());
      const old = hoSpreads().find((x) => x.name.toLowerCase() === name.toLowerCase());
      const sp = { id: old ? old.id : `sp${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`, name, items };
      store.cur.meta.handoutSpreads = [...all, sp].slice(-40).sort((x, y) => x.name.localeCompare(y.name));
      store.touch();
      broadcast();
      // (audit YK15: a name in use: it says so, with Undo bringing the old spread back)
      if (old) return { ok: true, id: sp.id, replaced: true, label: `${name} replaced: ${items.length} handout${items.length === 1 ? '' : 's'}`, undo: { type: 'handout.spread.restore', payload: { spread: old, index: store.cur.meta.handoutSpreads.findIndex((x) => x.id === sp.id), replace: true } } };
      return { ok: true, id: sp.id, label: `${name} saved: ${items.length} handout${items.length === 1 ? '' : 's'}` };
    }
    case 'handout.spread.show': {
      const sp = hoSpreads().find((x) => x.id === p.id);
      if (!sp) return { ok: false };
      const swept = hoSnap(); // (YK6: before the spread's places are written over)
      const list = []; let missing = 0;
      for (const it of sp.items.slice(0, HO_MAX)) {
        const file = hoPathOf(it.key);
        if (!fs.existsSync(file)) { missing++; continue; }
        const m = library.media(file);
        hoKeep(m.path, it, false);
        if (hoIsText(m.path) && hoText(m.path).error) { missing++; continue; }
        list.push({ path: m.path, url: hoIsText(m.path) ? null : m.url, name: m.name, t: Date.now(), ...(hoIsText(m.path) ? { page: 0 } : {}) });
      }
      if (!list.length) return { ok: false, error: 'Its handouts are no longer in the library' };
      saveSettings();
      state.handouts = list;
      for (const h of list) handoutShown(h);
      if (!player) openPlayer();
      broadcast();
      return { ok: true, shown: list.length, missing, label: `${sp.name} is on the table${missing ? ` (${missing} missing)` : ''}`, ...(swept ? { undo: { type: 'handout.restore', payload: {} } } : {}) };
    }
    case 'handout.spread.remove': {
      if (!store.cur) return { ok: false };
      const all = hoSpreads(); const index = all.findIndex((x) => x.id === p.id); const spread = index >= 0 ? all[index] : null;
      store.cur.meta.handoutSpreads = all.filter((x) => x.id !== p.id);
      store.touch();
      broadcast();
      // (P5: with an Undo: the spread back in its place)
      return spread ? { ok: true, label: `${spread.name || 'Spread'} deleted`, undo: { type: 'handout.spread.restore', payload: { spread, index } } } : { ok: true };
    }
    case 'handout.spread.restore': {
      const sp = p.spread && typeof p.spread === 'object' && typeof p.spread.id === 'string' ? p.spread : null;
      if (!store.cur || !sp || (!p.replace && hoSpreads().some((x) => x.id === sp.id))) return { ok: false };
      const list = hoSpreads().filter((x) => x.id !== sp.id); list.splice(Math.max(0, Math.min(list.length, Number(p.index) || 0)), 0, sp);
      store.cur.meta.handoutSpreads = list;
      store.touch(); broadcast();
      return { ok: true };
    }
    // The Party bag. handout.bag: into it, or whose it is. to: nothing or 'all' (the party), a character's name or a
    // list of names. at, ch, quiet: an entry put back as it was (Undo of taking it out; no new line in the log)
    case 'handout.bag': {
      if (!store.cur || !p.path) return { ok: false };
      const party = store.cur.meta.party || [];
      const asked = [...new Set((Array.isArray(p.to) ? p.to : typeof p.to === 'string' && p.to !== 'all' ? [p.to] : []).map(String).filter(Boolean))];
      // (audit 25 Dec 2026: back, an Undo: meant for one who has left the party, it stays theirs. It went to everybody: one player's letter on every phone)
      const here = asked.filter((n) => party.includes(n)); const names = here.length || !p.back ? here : asked;
      if (asked.length && !names.length) return { ok: false, error: `${asked.join(', ')} ${asked.length === 1 ? 'is' : 'are'} no longer in the party` }; // (Glinn 25 Dec 2026: an old list, slot or key that names one who has left: nobody gets it. It went to everybody)
      const to = names.length ? names : 'all';
      const who = to === 'all' ? 'the party' : to.join(', ');
      const bag = bagRaw().slice(); const k = hoKey(p.path);
      const i = bag.findIndex((x) => bagKey(x) === k);
      const m = library.toRef(p.path);
      let was = null;
      if (i >= 0) {
        if (JSON.stringify(bag[i].to) === JSON.stringify(to)) return { ok: true, same: true, label: `${bag[i].name || m.name} is in the party bag` };
        was = bag[i].to; bag[i] = { ...bag[i], to };
      } else {
        const ch = chapterNow();
        bag.push({ path: m.path, rel: m.rel || null, name: m.name, to, at: Number(p.at) > 0 ? Number(p.at) : Math.max(Date.now(), ...bag.map((x) => (x.at || 0) + 1)), // (the newest first, also for two put in at the same moment)
          ch: typeof p.ch === 'string' ? p.ch.slice(0, 80) : ch ? ch.name : null, ...(p.quiet && p.pname ? { pname: String(p.pname).slice(0, 60) } : {}) });
        bag.sort((a, b) => (b.at || 0) - (a.at || 0));
        if (bag.length > BAG_MAX) bag.length = BAG_MAX;
        if (!p.quiet) logLine(`Into the party bag: ${m.name}`);
      }
      store.cur.meta.partyBag = bag;
      store.touch();
      broadcast();
      return { ok: true, label: was ? `${m.name}: ${who} has it` : `Into the party bag: ${m.name}`,
        undo: was ? { type: 'handout.bag', payload: { path: m.path, to: was, back: true } } : { type: 'handout.unbag', payload: { path: m.path } } };
    }
    case 'handout.unbag': { // out of the Party bag (the phones lose it at once)
      if (!store.cur || !p.path) return { ok: false };
      const k = hoKey(p.path);
      const x = bagRaw().find((y) => bagKey(y) === k);
      if (!x) return { ok: true, same: true };
      store.cur.meta.partyBag = bagRaw().filter((y) => y !== x);
      store.touch();
      broadcast();
      const full = library.resolveKept(x) || p.path;
      return { ok: true, label: `${x.name || 'It'} is out of the party bag`, undo: { type: 'handout.bag', payload: { path: full, to: x.to, at: x.at, ch: x.ch || '', pname: x.pname || '', quiet: true, back: true } } }; // (audit 25 Dec 2026: with the name the players see)
    }
    case 'handout.bagName': { // (audit YK11) a name for the players on a thing in the Party bag; empty: none
      if (!store.cur || !p.path) return { ok: false };
      const k = hoKey(p.path);
      const bag = bagRaw().slice();
      const i = bag.findIndex((y) => bagKey(y) === k);
      if (i < 0) return { ok: false };
      const was = bag[i].pname || '';
      const pname = String(p.name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (pname === was) return { ok: true, same: true };
      bag[i] = { ...bag[i], pname };
      store.cur.meta.partyBag = bag;
      store.touch();
      broadcast();
      return { ok: true, label: pname ? `The players see it as "${pname}"` : 'No name for the players', undo: { type: 'handout.bagName', payload: { path: p.path, name: was } } };
    }
    case 'handout.share': // (before the Party bag: a remote deck or an old slot may still send it. Everyone or some players: into the bag; nothing: out of it)
      return handle(p.to === 'all' || (Array.isArray(p.to) && p.to.length) ? 'handout.bag' : 'handout.unbag', { path: p.path, to: p.to });
    case 'break.start': {
      const min = Math.min(120, Math.max(1, Number(p.minutes) || 10));
      state.brk = { endsAt: Date.now() + min * 60000, total: min * 60, id: `b${Date.now().toString(36)}`, look: breakLook() };
      liftBlackout();
      if (!player) openPlayer();
      broadcast();
      return { ok: true };
    }
    case 'break.end':
      state.brk = null;
      broadcast();
      return { ok: true };

    // ----- soundboard and lightning: played once on the table -----
    case 'sound.play': {
      if (!p.path || !fs.existsSync(p.path)) return { ok: false };
      // I8: a Soundboard pad: once or looping, at its own volume; what plays is kept (state.board) so the pad shows it
      const now = Date.now(); const key = p.key ? String(p.key).slice(0, 400) : null;
      const vol = Number.isFinite(Number(p.vol)) ? Math.min(1, Math.max(0, Number(p.vol))) : 1;
      if (key && p.loop) { state.board = state.board.filter((b) => b.key !== key); sendEvent({ kind: 'stopone', key }); }
      sendEvent({ kind: 'sound', url: pathToFileURL(p.path).href, name: path.parse(p.path).name, volume: (settings.boardVolume ?? 0.8) * vol, id: now, loop: !!p.loop, key });
      if (key) {
        state.board = state.board.filter((b) => b.loop || now - b.t0 < 10 * 60000);
        state.board.push({ key, path: p.path, t0: now, loop: !!p.loop });
        while (state.board.length > 24) { const i = state.board.findIndex((b) => !b.loop); state.board.splice(i >= 0 ? i : 0, 1); } // (YL9: a playing loop is never the one forgotten)
        broadcast();
      }
      return { ok: true };
    }
    // (22 Dec 2026) the video's sound of a map from its row under the preview: muted, back as it was, or louder. A volume of 0
    // keeps the row: vidHush holds what it was
    case 'sound.video': {
      const m = store.map(p.mapId); if (!m || !m.bg || m.bg.kind !== 'video') return { ok: false };
      const was = m.bg.volume || 0;
      const v = 'muted' in p ? (p.muted ? 0 : vidHush.get(m.id) || 0.6) : Math.min(1, Math.max(0, Number(p.volume) || 0));
      if (!v && was) vidHush.set(m.id, was);
      return handle('bg.update', { mapId: m.id, volume: v, coalesce: 'tbg-vol' });
    }
    case 'sound.vol': { // YL9: a pad's own volume moved while it plays: the playing sound follows
      if (!p.key) return { ok: false };
      const vol = Number.isFinite(Number(p.vol)) ? Math.min(1, Math.max(0, Number(p.vol))) : 1;
      sendEvent({ kind: 'padvol', key: String(p.key), volume: (settings.boardVolume ?? 0.8) * vol });
      return { ok: true };
    }
    case 'sound.stopone': { // I8: one pad's sound stops (a looping one is clicked again)
      if (!p.key) return { ok: false };
      sendEvent({ kind: 'stopone', key: String(p.key) });
      state.board = state.board.filter((b) => b.key !== p.key);
      broadcast();
      return { ok: true };
    }
    case 'sound.stop':
      sendEvent({ kind: 'stop' });
      state.board = [];
      broadcast();
      return { ok: true };
    case 'strike.now': // (not 'weather.*': those are map commands)
      sendEvent({ kind: 'strike', seed: 1 + Math.random() * 1000, mapId: state.liveMapId });
      if (RoomLights) RoomLights.event('lightning');
      if (p.thunder !== false && player) soundEvent({ kind: 'thunder', delay: 0.35 + Math.random() * 0.5, volume: settings.sfxVolume ?? 0.7 });
      return { ok: true };
    case 'sound.quiet': { // all table sound fades out (and back in), Spotify too
      const was = !!state.quiet;
      state.quiet = 'on' in p ? !!p.on : !state.quiet;
      if (Spotify && Spotify.linked() && state.quiet !== was) {
        // (YL38) Spotify pauses at the end of the table's 1.2 s fade, not at the click; an Unmute before then leaves it playing
        // (audit 25 Dec 2026: what was started a moment ago counts too, see spotify.js)
        if (state.quiet && Spotify.sounding()) { state.spotifyQuieted = true; clearTimeout(spotifyQuietT); spotifyQuietT = setTimeout(() => { spotifyQuietT = null; if (state.quiet && state.spotifyQuieted) Spotify.stop().then((r) => { if (state.quiet && r && r.ok && !r.paused) state.spotifyQuieted = false; }); }, 1200); }
        else if (!state.quiet && spotifyWanted()) { /* (Glinn 25 Dec 2026: what was to start meanwhile starts now, instead of what Mute paused) */ }
        else if (!state.quiet && state.spotifyQuieted) { state.spotifyQuieted = false; if (spotifyQuietT) { clearTimeout(spotifyQuietT); spotifyQuietT = null; } else Spotify.resume(); }
      }
      broadcast();
      return { ok: true, quiet: state.quiet };
    }
    case 'chapter.mute': { // YL20: the chapter's ambience silenced for this session, kept in the chapter
      if (!p.id) return { ok: false };
      if ('on' in p ? p.on : !state.chMuted[p.id]) state.chMuted[p.id] = true; else delete state.chMuted[p.id];
      broadcast();
      return { ok: true, muted: !!state.chMuted[p.id] };
    }
    case 'sound.fight': // fight music by hand, without starting a fight in Initiative
      state.fightNow = 'on' in p ? !!p.on : !state.fightNow;
      broadcast();
      return { ok: true, on: state.fightNow };

    // ----- initiative -----
    case 'notes.set': {
      if (!store.cur) return { ok: false };
      let text = String(p.text ?? '').slice(0, 500000);
      const n = store.cur.meta.notes || {};
      // P1 (open point): lines Tablescape added since the panel took its text ("Handout shown") are kept: they are
      // added to what the GM typed (before, the typed text replaced them)
      const now = String(n.text || '');
      if (typeof p.base === 'string' && now !== p.base && now.startsWith(p.base)) {
        const added = now.slice(p.base.length);
        const NL = String.fromCharCode(10);
        text = `${text}${text && !text.endsWith(NL) && !added.startsWith(NL) ? NL : ''}${added}`.slice(-500000);
      }
      if (text === now) return { ok: true, text };
      store.cur.meta.notes = { ...n, text, changed: Date.now(), typed: Date.now() }; // (YK31.3: the GM typed)
      store.touch();
      broadcast();
      return { ok: true, text };
    }
    case 'notes.export': {
      const r = exportNotes();
      broadcast();
      return r;
    }
    case 'party.set': {
      if (!store.cur) return { ok: false };
      const names = [...new Set((p.names || []).map((n) => String(n).trim().slice(0, 40)).filter(Boolean))];
      const over = names.splice(12); // (Glinn 25 Dec 2026: a 13th player was dropped without a word: the window says who did not fit)
      store.cur.meta.party = names;
      if (store.cur.meta.away) store.cur.meta.away = store.cur.meta.away.filter((n) => store.cur.meta.party.includes(n));
      store.touch();
      broadcast();
      return over.length ? { ok: true, over } : { ok: true };
    }
    // ----- initiative (see initInfo) -----
    case 'init.prepare': {
      if (!store.cur) return { ok: false };
      let I = state.init;
      const fresh = !I;
      if (fresh) I = state.init = { mapId: null, running: false, turn: null, show: settings.initShow !== false, entries: [], groups: {}, dropped: [] };
      const changed = !I.running && syncInit(I, p.mapId ? store.map(p.mapId) : null);
      if (fresh || changed) broadcast();
      return { ok: true };
    }
    case 'init.add': {
      const I = state.init;
      if (!I || !store.cur) return { ok: false };
      const name = String(p.name || '').trim().slice(0, 40);
      if (!name) return { ok: false, error: 'A name, please' };
      const count = Math.max(1, Math.min(20, Number(p.count) || 1));
      const ac = initNum(p.ac); const hp = initNum(p.hp);
      const acCol = ac != null ? needCol('ac') : null;
      const hpCol = hp != null ? needCol('hp') : null;
      if (!p.pc) rememberFoe({ name, bonus: p.bonus, ac, hp });
      // Goblin ×3: Goblin 1, 2, 3 (going on from the Goblins already there)
      const base = baseName(name);
      const same = I.entries.filter((e) => baseName(e.name).toLowerCase() === base.toLowerCase());
      const lone = same.length === 1 && !/\d+$/.test(same[0].name) && !same[0].tokens.length ? same[0] : null;
      if (lone) { lone.name = `${base} 1`; lone.custom = true; } // the first Goblin becomes Goblin 1
      let k = Math.max(lone ? 1 : 0, ...same.map((e) => Number((/(\d+)$/.exec(e.name) || [])[1]) || 0));
      const into = typeof p.into === 'string' && I.entries.some((e) => e.group === p.into) ? p.into : null; // (YI19.8: one more joins its group, its turn)
      const gid = into || (count > 1 && p.group ? `g${Date.now().toString(36)}${(initSeq++).toString(36)}` : null);
      if (gid && !into) I.groups[gid] = { name: '' };
      const added = [];
      for (let i = 0; i < count; i++) {
        const vals = {};
        if (acCol) vals[acCol.id] = ac;
        if (hpCol) vals[hpCol.id] = { cur: hp, max: hp };
        const nm = count > 1 || same.length ? `${base} ${++k}` : name;
        added.push(newEntry({ name: nm, pc: !!p.pc, bonus: p.bonus, hidden: !!p.hidden, group: gid, vals, custom: true })); added[i].home = I.mapId; // (home: prepKeep)
      }
      if (into) {
        const lead = I.entries.find((e) => e.group === into);
        for (const a of added) { a.init = lead.init; a.bonus = lead.bonus; }
        I.entries.splice(I.entries.map((e) => e.group).lastIndexOf(into) + 1, 0, ...added);
      } else I.entries.push(...added);
      // the same kind's tokens on the map take what they don't have yet (bonus, AC, HP)
      for (const e of I.entries) {
        if (e.pc || !e.tokens.length || baseName(e.name).toLowerCase() !== base.toLowerCase()) continue;
        if (!e.bonus && e.init == null) e.bonus = initNum(p.bonus) || 0;
        if (acCol && e.vals[acCol.id] == null) e.vals[acCol.id] = ac;
        if (hpCol && !e.vals[hpCol.id]) e.vals[hpCol.id] = { cur: hp, max: hp };
      }
      tidyInit(I);
      store.touch();
      broadcast();
      return { ok: true, ids: added.map((e) => e.id), label: count > 1 ? `${base} ×${count} added` : `${added[0].name} added` };
    }
    case 'init.addTokens': {
      const I = state.init;
      if (!I) return { ok: false };
      const toks = freshTokens(I).filter((t) => !p.ids || p.ids.includes(t.id));
      for (const t of toks) { const foe = foeOf(t.name); I.entries.push(newEntry({ name: tokName(t), tokens: [t.id], bonus: foe && foe.bonus, vals: tokenVals(t, foe) })); }
      broadcast();
      return { ok: true, n: toks.length };
    }
    case 'init.addToken': { // D3 (open point): one token into the turn order, from its wheel (also one taken out before)
      if (!store.cur) return { ok: false };
      if (!state.init) handle('init.prepare', {});
      const I = state.init;
      if (Array.isArray(p.ids)) { // (1 Jan 2027: several picked on the map; taken back together)
        if (!I) return { ok: false };
        const had = new Set(I.entries.map((e) => e.id)); let error = null;
        for (const id of p.ids) { const r = handle('init.addToken', { id, mapId: p.mapId }); if (r && r.error) error = r.error; }
        const added = I.entries.filter((e) => !had.has(e.id)).map((e) => e.id);
        if (error && !added.length) return { ok: false, error };
        return { ok: true, label: added.length ? `${added.length} put into the turn order` : 'All in the turn order', undo: added.length ? { type: 'init.remove', payload: { ids: added } } : null };
      }
      const m = store.map(p.mapId || state.editMapId);
      const t = m && m.layers.find((l) => l.id === p.id && l.role === 'token');
      if (!I || !t) return { ok: false };
      if (I.entries.some((e) => e.tokens.includes(t.id))) return { ok: true, label: `${tokName(t)} is in the turn order` };
      if (I.mapId && I.mapId !== m.id && !(floorsOf(I.mapId) || []).includes(m.id)) return { ok: false, error: 'The turn order is for another map' };
      I.mapId = I.mapId || m.id;
      I.dropped = I.dropped.filter((k) => k !== t.id);
      const owner = charTokOwner(t, true);
      if (owner && (store.cur.meta.party || []).includes(owner)) {
        I.dropped = I.dropped.filter((k) => k !== `pc:${owner}`);
        if (!I.entries.some((e) => e.pc && e.name === owner)) I.entries.push(newEntry({ name: owner, pc: true, vals: knownVals(pcStats(owner)) }));
        linkCharTokens(I, [t]);
      } else {
        const foe = foeOf(t.name);
        I.entries.push(newEntry({ name: tokName(t), tokens: [t.id], bonus: foe && foe.bonus, vals: tokenVals(t, foe) }));
      }
      if ((t.cond || []).length) needCol('cond');
      tidyInit(I);
      store.touch();
      broadcast();
      return { ok: true, label: `${owner || tokName(t)} is in the turn order` };
    }
    case 'init.addPc': { // Prototype 6: a player who was taken out of the turn order comes back in (also while the fight runs)
      const I = state.init; const c = store.cur;
      if (!I || !c) return { ok: false };
      const name = String(p.name || '');
      if (!(c.meta.party || []).includes(name)) return { ok: false, error: `${name || 'That player'} is not in the party` };
      if (I.entries.some((e) => e.pc && e.name === name)) return { ok: true };
      I.dropped = I.dropped.filter((k) => k !== `pc:${name}`);
      const before = I.entries;
      const added = newEntry({ name, pc: true, vals: knownVals(pcStats(name)) });
      I.entries = [...I.entries, added];
      const m = store.map(I.mapId) || combatMap();
      if (m) linkCharTokens(I, m.layers.filter((l) => l.role === 'token'));
      tidyInit(I);
      keepTurn(I, before);
      broadcast();
      return { ok: true, label: `${name} is back in the turn order`, undo: { type: 'init.remove', payload: { ids: [added.id] } } }; // (YI1: Undo takes out this player, nobody else)
    }
    case 'init.set': {
      // one entry (id) or a whole group (gid): name, init, bonus, hidden, column values
      const I = state.init;
      if (!I) return { ok: false };
      const missing = initMissing(I);
      const list = p.gid ? I.entries.filter((e) => e.group === p.gid) : I.entries.filter((e) => e.id === p.id);
      if (!list.length) return { ok: false };
      if (p.gid && 'name' in p) I.groups[p.gid] = { ...I.groups[p.gid], name: String(p.name || '').trim().slice(0, 40) };
      const group = list[0].group;
      const undo = 'init' in p ? snapInit('order') : null; // (YI7: a typed number can be taken back)
      const condPatches = [];
      for (const e of list) {
        if (!p.gid && 'name' in p && String(p.name).trim()) {
          if (e.pc && ((store.cur && store.cur.meta.party) || []).includes(e.name)) { const r = renamePc(e.name, p.name); if (!r.ok) return r; continue; } // (4.2.2) a player: renamed everywhere, not cut off from the card
          e.name = String(p.name).trim().slice(0, 40); e.custom = true;
        }
        if ('hidden' in p) e.hidden = !!p.hidden;
        if ('shown' in p) e.shown = !!p.shown; // 4.1: name and picture on the player screen (else "??")
        if (p.vals) {
          for (const [cid, v] of Object.entries(p.vals)) {
            const col = initCols().find((x) => x.id === cid);
            if (!col) continue;
            if (col.kind === 'hp') {
              const old = e.vals[cid] || { cur: null, max: null };
              const max = 'max' in v ? initNum(v.max) : old.max;
              let cur = 'delta' in v ? (old.cur ?? max ?? 0) + (initNum(v.delta) || 0) : 'cur' in v ? initNum(v.cur) : old.cur;
              if (cur != null && max != null && 'delta' in v) cur = Math.min(cur, max); // healing stops at the maximum
              if (cur != null && 'delta' in v && !e.pc) cur = Math.max(0, cur); // (YI19.6: an enemy's damage stops at 0)
              e.vals[cid] = cur == null && max == null ? undefined : { cur, max };
              if (!e.vals[cid]) delete e.vals[cid];
            } else if (col.kind === 'ac' || col.kind === 'num') { const n = initNum(v); if (n == null) { delete e.vals[cid]; forgetPcVal(e, cid); } else e.vals[cid] = n; }
            else if (col.kind === 'cond') {
              e.vals[cid] = [...new Set((Array.isArray(v) ? v : []).map((x) => String(x).slice(0, 24)))].slice(0, 12);
              for (const id of e.tokens) { const m = tokMapOf(I.mapId, id); if (m) condPatches.push({ mapId: m.id, id, cond: e.vals[cid] }); } // (D3: the tokens keep them; one undo step on their map)
            }
            else { const t = String(v ?? '').slice(0, 200); if (t) e.vals[cid] = t; else delete e.vals[cid]; }
          }
          rememberPc(e);
        }
      }
      // the initiative and the bonus belong to the whole group
      const all = group ? I.entries.filter((e) => e.group === group) : list;
      for (const e of all) {
        if ('init' in p) { e.init = turnNum(p.init); e.roll = null; }
        if ('bonus' in p) e.bonus = initNum(p.bonus) || 0;
      }
      if ('bonus' in p && !list[0].pc) rememberFoe({ name: list[0].name, bonus: p.bonus });
      const sorted = 'init' in p && autoSort(I, missing, new Set(all.map((e) => e.id))); // (YI31)
      const perMap = (list, o) => { for (const mapId of new Set(list.map((x) => x.mapId))) handle('layer.many', { mapId, patches: list.filter((x) => x.mapId === mapId).map(({ mapId: _, ...q }) => q), ...o }); };
      perMap(condPatches, { stepLabel: 'Conditions' });
      // Beta 3.68: an NPC's HP and AC from the turn order are kept on its token too (its sheet shows them after the fight)
      if (p.vals) {
        const hc = initCols().find((x) => x.kind === 'hp'); const acc = initCols().find((x) => x.kind === 'ac');
        const vp = [];
        for (const e of list) {
          const m = !e.pc && e.tokens.length === 1 ? tokMapOf(I.mapId, e.tokens[0]) : null;
          if (!m) continue;
          const q = { mapId: m.id, id: e.tokens[0] };
          if (hc && hc.id in p.vals) q.hp = e.vals[hc.id] ? { cur: e.vals[hc.id].cur, max: e.vals[hc.id].max } : null;
          if (acc && acc.id in p.vals) q.ac = e.vals[acc.id] ?? null;
          if (Object.keys(q).length > 2) vp.push(q);
        }
        perMap(vp, { noHistory: true });
      }
      if (p.vals || 'bonus' in p) store.touch();
      broadcast();
      return { ok: true, sorted, ...(undo ? { undo } : {}) };
    }
    case 'init.roll': {
      // one entry or group, else every NPC without a number yet
      const I = state.init;
      if (!I) return { ok: false };
      const missing = initMissing(I);
      const ids = new Set(p.id ? [p.id] : I.entries.filter((e) => !e.pc && e.init == null).map((e) => e.id));
      if (!ids.size) return { ok: false, error: 'Every enemy has a number already' };
      const undo = snapInit('order'); // (YI7)
      rollFor(I, ids);
      const sorted = autoSort(I, missing, ids); // (YI31)
      broadcast();
      return { ok: true, n: ids.size, ids: [...ids], sorted, undo, label: `${p.id ? 'Rolled' : `${ids.size} ${ids.size === 1 ? 'enemy' : 'enemies'} rolled`}${sorted ? ' · sorted' : ''}` }; // (YI19.3: says what it did)
    }
    case 'init.sort': {
      const I = state.init;
      if (!I) return { ok: false };
      const undo = snapInit('order'); // (YI7)
      sortInit(I);
      broadcast();
      return { ok: true, undo, label: 'Sorted' };
    }
    case 'init.move': {
      // id: an entry, or gid: a whole group; before: the entry it goes in front of (null: to the end).
      // Dropped between two members of a group it joins that group; a member dragged out of its group leaves it.
      const I = state.init;
      if (!I) return { ok: false };
      const moving = p.gid ? I.entries.filter((e) => e.group === p.gid) : I.entries.filter((e) => e.id === p.id);
      if (!moving.length) return { ok: false };
      const undo = snapInit('order'); // (YI7)
      const ids = new Set(moving.map((e) => e.id));
      const rest = I.entries.filter((e) => !ids.has(e.id));
      let at = p.before ? rest.findIndex((e) => e.id === p.before) : rest.length;
      if (at < 0) at = rest.length;
      const prev = rest[at - 1]; const next = rest[at];
      const inside = prev && next && prev.group && prev.group === next.group ? prev.group : null;
      if (p.gid) {
        if (inside) at = rest.findIndex((e) => e.group === inside); // a group doesn't go inside another one
      } else {
        const e = moving[0];
        if (inside) { e.group = inside; }
        else if (e.group && !((prev && prev.group === e.group) || (next && next.group === e.group))) e.group = null;
      }
      rest.splice(at, 0, ...moving);
      I.entries = rest;
      tidyInit(I);
      broadcast();
      return { ok: true, undo, label: 'Moved' };
    }
    case 'init.group': {
      // these entries share one turn from now on (they move next to the first one)
      const I = state.init;
      if (!I) return { ok: false };
      const list = I.entries.filter((e) => (p.ids || []).includes(e.id));
      if (list.length < 2) return { ok: false };
      const undo = snapInit('order'); // (YI7)
      const old = [...new Set(list.map((e) => e.group).filter(Boolean))];
      const gid = old[0] || `g${Date.now().toString(36)}${(initSeq++).toString(36)}`;
      if (!I.groups[gid]) I.groups[gid] = { name: '' };
      for (const e of I.entries) if (list.includes(e) || (e.group && old.includes(e.group))) e.group = gid;
      tidyInit(I);
      broadcast();
      return { ok: true, gid, label: 'They share one turn now', undo };
    }
    case 'init.ungroup': {
      // gid: the whole group comes apart; id: one member leaves (and goes right after the group)
      const I = state.init;
      if (!I) return { ok: false };
      if (p.id && !I.entries.some((x) => x.id === p.id && x.group)) return { ok: false };
      const undo = snapInit('order'); // (YI7)
      if (p.gid) { for (const e of I.entries) if (e.group === p.gid) e.group = null; }
      else {
        const e = I.entries.find((x) => x.id === p.id);
        if (!e || !e.group) return { ok: false };
        const g = e.group;
        e.group = null;
        const rest = I.entries.filter((x) => x !== e);
        const last = rest.map((x) => x.group).lastIndexOf(g);
        rest.splice(last + 1, 0, e);
        I.entries = rest;
      }
      tidyInit(I);
      broadcast();
      return { ok: true, undo, label: p.gid ? 'The group is apart' : 'Out of the group' };
    }
    case 'init.remove': {
      // ids, a group (gid) or every NPC at 0 HP (defeated)
      const I = state.init;
      if (!I) return { ok: false };
      const gone = I.entries.filter((e) => (p.defeated ? !e.pc && (isDown(e) || isGone(e)) : p.gid ? e.group === p.gid : (p.ids || [p.id]).includes(e.id)));
      if (!gone.length) return { ok: false };
      const undo = snapInit('remove');
      const snap = initUndo[initUndo.length - 1];
      snap.gone = gone.map((e) => e.id);
      const before = I.entries;
      I.entries = I.entries.filter((e) => !gone.includes(e));
      // preparing: what was taken out by hand doesn't come back by itself
      for (const e of gone) { if (e.pc) I.dropped.push(`pc:${e.name}`); else I.dropped.push(...e.tokens); }
      snap.prep = [...initPrep.values()].map((P) => [P, P.entries]);
      for (const P of initPrep.values()) P.entries = P.entries.filter((e) => e.pc || e.tokens.length || !snap.gone.includes(e.id)); // (one that came along from another map)
      tidyInit(I);
      // the one whose turn it is goes: Next from the one before, so the round counts on and the defeated are skipped
      const ti = I.running ? before.findIndex((e) => e.id === I.turn) : -1; const its = ti >= 0 ? before[ti] : null;
      if (its && gone.includes(its) && I.entries.length) {
        const mate = its.group && I.entries.find((e) => e.group === its.group); const prev = before.slice(0, ti).reverse().find((e) => I.entries.includes(e));
        if (mate) I.turn = mate.id;
        else if (prev) { I.turn = prev.id; snap.aged = handle('init.next', {}).aged; }
        else { // (audit 25 Dec 2026: the next one's turn begins here too: its areas count it. aged: whose turns began, for Undo)
          const u0 = initUnits(I)[0]; I.turn = u0.list[0].id; snap.aged = u0.list.map((e) => e.id); fightRounds(I.mapId, 'spell.turn', { ids: snap.aged });
          if (unitOut(u0)) snap.aged = [...snap.aged, ...(handle('init.next', {}).aged || [])];
        }
      } else keepTurn(I, before);
      snap.turnAfter = I.turn;
      broadcast();
      return { ok: true, label: gone.length > 1 ? `${gone.length} taken out of the turn order` : `${gone[0].name} taken out of the turn order`, undo };
    }
    case 'init.restore': {
      // YI1: payload.snap names the step its toast showed; without it the last step goes back (Ctrl Z in the turn order)
      if (!store.cur) return { ok: false };
      const at = p.snap ? initUndo.findIndex((s) => s.id === p.snap) : initUndo.length - 1;
      if (at < 0) return { ok: false, error: p.snap ? "Can't undo that any more" : 'Nothing to undo in the turn order' };
      const u = initUndo[at];
      const I = state.init;
      if (u.kind !== 'all') {
        if (!I || I.mapId !== u.init.mapId || !!I.running !== !!u.init.running) { initUndo.splice(at, 1); return { ok: false, error: "Can't undo that any more" }; }
        initUndo.splice(at, 1);
        const old = new Map(u.init.entries.map((e) => [e.id, e]));
        const oldIds = u.init.entries.map((e) => e.id);
        if (u.kind === 'remove') { // only the ones that step took out come back, where they stood
          for (const gid of u.gone) {
            if (I.entries.some((e) => e.id === gid)) continue;
            const g = JSON.parse(JSON.stringify(old.get(gid)));
            const k = oldIds.indexOf(gid);
            let pos = -1; // (in front of the next one still there, else after the one before it)
            for (let j = k + 1; j < oldIds.length && pos < 0; j++) pos = I.entries.findIndex((e) => e.id === oldIds[j]);
            for (let j = k - 1; j >= 0 && pos < 0; j--) { const i = I.entries.findIndex((e) => e.id === oldIds[j]); if (i >= 0) pos = i + 1; }
            if (pos < 0) pos = I.entries.length;
            I.entries.splice(pos, 0, g);
            I.dropped = I.dropped.filter((d) => d !== `pc:${g.name}` && !g.tokens.includes(d));
            if (g.group) {
              I.groups[g.group] = I.groups[g.group] || u.init.groups[g.group] || { name: '' };
              for (const e of I.entries) if (old.has(e.id) && old.get(e.id).group === g.group) e.group = g.group;
            }
          }
          // (the lists kept for other maps get it back too, in its place)
          for (const [P, es] of u.prep || []) for (const e of es) if (u.gone.includes(e.id) && !P.entries.some((x) => x.id === e.id)) { const nx = es.slice(es.indexOf(e) + 1).find((x) => P.entries.includes(x)); P.entries.splice(nx ? P.entries.indexOf(nx) : P.entries.length, 0, e); }
          if (I.turn === u.turnAfter && u.gone.includes(u.init.turn)) {
            I.turn = u.init.turn; const rm = store.map(I.mapId);
            if (u.aged) fightRounds(I.mapId, 'spell.turn', { ids: u.aged, back: true }); // (audit 25 Dec 2026: the turns that began with it are taken back, or Next counted them twice)
            if (rm && rm.round && u.round != null && rm.round.n === u.round + 1) fightRounds(I.mapId, 'round.back', { turns: true, alive: I.entries.filter((e) => !u.gone.includes(e.id)).map((e) => e.id) });
          }
        } else { // 'order': the order, the numbers and the groups as they were; HP and the rest stay as they are now
          const now = new Map(I.entries.map((e) => [e.id, e]));
          I.entries = [...oldIds.filter((id) => now.has(id)).map((id) => now.get(id)), ...I.entries.filter((e) => !old.has(e.id))];
          for (const e of I.entries) if (old.has(e.id)) { const o = old.get(e.id); e.group = o.group; e.init = o.init; e.roll = o.roll; e.bonus = o.bonus; }
          I.groups = { ...I.groups, ...u.init.groups };
        }
        tidyInit(I);
        store.touch();
        broadcast();
        return { ok: true, label: 'Turn order back' };
      }
      initUndo.splice(at, 1);
      if (I && I.running) return { ok: false, error: "Can't undo that any more" }; // (audit 25 Dec 2026: a newer fight runs: the old one took its place, without a way back)
      prepKeep(I); // (what is being prepared on another map meanwhile)
      state.init = u.init; prepForget(u.init.mapId);
      if (u.init.running && store.map(u.init.mapId)) handle('round.set', { mapId: u.init.mapId, n: u.round || 1, noHistory: true });
      if (u.init.running && u.travel && store.map(u.init.mapId)) handle('travel.set', { mapId: u.init.mapId, go: false, fight: true }); // (audit 25 Dec 2026: the rounds move the ground again)
      broadcast();
      return { ok: true, label: 'Turn order back' };
    }
    case 'init.clear': {
      // start over: the players and the tokens on the map again
      if (!state.init || state.init.running) return { ok: false };
      const undo = snapInit();
      prepForget(state.init.mapId);
      state.init = null;
      handle('init.prepare', {});
      return { ok: true, label: 'A fresh turn order', undo };
    }
    case 'init.start': {
      // the fight begins: the turn marker on the first one, round 1
      // (YU13) during a fight Start the fight (hotbar 3, beside 4 Next turn) leaves the round and the turn alone
      if (!p.list && state.init && state.init.running) {
        const rm = store.map(state.init.mapId);
        const n = rm && rm.round && rm.round.n;
        return { ok: false, running: true, error: `The fight is on${n ? `: round ${n}` : ''}` };
      }
      if (p.list) { // the whole list at once (scripts, tests)
        state.init = { mapId: null, running: false, turn: null, show: p.show !== false, entries: p.list.map((e) => newEntry(e)), groups: {}, dropped: [] };
        sortInit(state.init);
      } else handle('init.prepare', { mapId: p.mapId });
      const I = state.init;
      if (!I) return { ok: false };
      // D4 (open point): enemies still without a number. ask: the GM screen asks first ({ ask: n } and nothing starts);
      // roll: they are rolled, then the fight starts (players without a number still type their own)
      // YI3: players still without a number are named in the same question; Start sorts the list (when auto-sort is on)
      if (!p.list) {
        const npc = I.entries.filter((e) => !e.pc && e.init == null).length;
        const pcs = I.entries.filter((e) => e.pc && e.init == null).map((e) => e.name);
        if ((npc || pcs.length) && p.ask && p.roll == null) return { ok: false, ask: npc, pcs };
        if (npc && p.roll) handle('init.roll', {});
        if (settings.initAutoSort !== false && ((npc && p.roll) || initMissing(I))) sortInit(I);
      }
      const m = store.map(p.mapId) || (p.list ? combatMap() : store.map(I.mapId) || prepMap());
      if (!m || !I.entries.length) return { ok: false, error: 'Nobody in the turn order yet' };
      I.mapId = m.id;
      I.running = true; I.met = []; // (whom the players have seen in this fight: tokUnmet)
      prepForget(m.id);
      clearLooks(m.id); // (11 Dec 2026: every player token in its fight picture, whatever was set by hand)
      if ('show' in p) I.show = p.show !== false;
      const first = initUnits(I).find((u) => !unitOut(u)) || initUnits(I)[0];
      I.turn = first.list[0].id;
      handle('round.set', { mapId: m.id, n: 1, noHistory: true }); // a new fight starts in round 1
      if (m.travel) { if (m.travel.go) handle('travel.set', { mapId: m.id, go: false, fight: true }); else m.travel.fight = false; } // (travel maps: in a fight the rounds move the ground, only if it was on the way: Glinn 17 Dec)
      broadcast();
      return { ok: true, label: 'Initiative: the fight begins' };
    }
    case 'init.update': {
      // show: the players see the turn order; auto: sort when the last number is in; turn: whose turn it is
      const I = state.init;
      if (!I) return { ok: false };
      if ('show' in p) { I.show = !!p.show; settings.initShow = I.show; saveSettings(); }
      if ('auto' in p) { settings.initAutoSort = !!p.auto; saveSettings(); }
      if (p.turn && I.running && I.entries.some((e) => e.id === p.turn)) I.turn = p.turn;
      broadcast();
      return { ok: true };
    }
    case 'init.next':
    case 'init.prev': {
      const I = state.init;
      if (!I || !I.running || !I.entries.length) return { ok: false };
      const units = initUnits(I);
      let i = Math.max(0, units.findIndex((u) => u.list.some((e) => e.id === I.turn)));
      // (YI35.3) Back on the very first turn of round 1 stays there and says so (it used to jump to the last fighter)
      if (type === 'init.prev') { const fm = store.map(I.mapId); if (!units.slice(0, i).some((u) => !unitOut(u)) && !(fm && fm.round && fm.round.n > 1)) return { ok: false, error: 'This is the first turn', first: true }; }
      let label = null; let back = null; const ended = [];
      // YI12: spell areas cast on a fighter's turn age when that turn begins (a skipped turn counts too), and step back with it
      const ids = (u) => u.list.map((e) => e.id);
      const aged = [];
      const age = (u, backward) => { aged.push(...ids(u)); const r = fightRounds(I.mapId, 'spell.turn', { ids: ids(u), back: backward }); if (r && r.ended) ended.push(...r.ended); };
      // NPCs at 0 HP are skipped (unless that's everyone)
      for (let n = 0; n < units.length; n++) {
        if (type === 'init.prev') { age(units[i], true); i -= 1; if (i < 0) { i = units.length - 1; const r = fightRounds(I.mapId, 'round.back', { turns: true, alive: I.entries.map((e) => e.id) }); if (r && r.ok !== false && r.label) back = r.label; } } // (bug hunt MA8: back across the start of the round: the round goes back too)
        else { i += 1; if (i >= units.length) { i = 0; const r = fightRounds(I.mapId, 'round.next', { turns: true, alive: I.entries.map((e) => e.id) }); label = r.label; ended.push(...(r.far || [])); } age(units[i], false); }
        if (!unitOut(units[i])) break;
      }
      const tail = ended.length ? ` · ${ended.join(', ')} ended` : '';
      I.turn = units[i].list[0].id;
      broadcast();
      return { ok: true, label: (label || (back ? `${back}: ${unitName(I, units[i])}'s turn` : `${unitName(I, units[i])}'s turn`)) + tail, round: !!label, ended, aged, mapId: I.mapId };
    }
    case 'init.end': {
      const I = state.init;
      if (!I) return { ok: false };
      const undo = snapInit();
      state.init = null;
      clearLooks(I.mapId); // (11 Dec 2026: back to the normal pictures)
      { const tm = store.map(I.mapId); if (tm && tm.travel) tm.travel.fight = false; } // (travel maps: Go / Halt again)
      if (store.map(I.mapId)) handle('round.set', { mapId: I.mapId, n: null, noHistory: true });
      broadcast();
      const fm = store.map(I.mapId); const areas = fm ? (fm.spells || []).filter((x) => x.mode === 'stay' || x.rounds != null).length : 0; // (YI30: areas still on the fight map, offered for clearing)
      return { ok: true, label: 'The fight is over', undo, areas, mapId: I.mapId };
    }
    case 'init.col': {
      // the columns of the list (saved with the campaign): add { kind, name }, rename { id, name }, remove id, move { id, by }
      const c = store.cur;
      if (!c) return { ok: false };
      let cols = [...initCols()];
      if (p.add && INIT_COLS[p.add.kind]) {
        if (!['num', 'text'].includes(p.add.kind) && cols.some((x) => x.kind === p.add.kind)) return { ok: false, error: 'That column is there already' };
        if (cols.length >= 8) return { ok: false, error: 'Eight columns at most' };
        cols.push({ id: `c${Date.now().toString(36)}${(initSeq++).toString(36)}`, kind: p.add.kind, name: String(p.add.name || (p.add.kind === 'ac' ? cardRules().ac : INIT_COLS[p.add.kind])).trim().slice(0, 24) || INIT_COLS[p.add.kind] });
        c.meta.initCols = cols;
        // players get their saved AC and max HP
        if (state.init) for (const e of state.init.entries) if (e.pc) Object.assign(e.vals, { ...knownVals(pcStats(e.name)), ...e.vals });
      }
      if (p.rename) cols = cols.map((x) => (x.id === p.rename.id ? { ...x, name: String(p.rename.name || x.name).trim().slice(0, 24) || x.name } : x));
      // P5 (open point): a column taken away can come back (Undo): the fighters keep its values under its id meanwhile
      const gone = p.remove ? cols.find((x) => x.id === p.remove) : null; const goneAt = gone ? cols.indexOf(gone) : -1;
      if (p.remove) cols = cols.filter((x) => x.id !== p.remove);
      if (p.restore && p.restore.col && typeof p.restore.col.id === 'string' && INIT_COLS[p.restore.col.kind] && !cols.some((x) => x.id === p.restore.col.id) && cols.length < 8) {
        cols.splice(Math.max(0, Math.min(cols.length, Number(p.restore.index) || 0)), 0, { id: p.restore.col.id, kind: p.restore.col.kind, name: String(p.restore.col.name || INIT_COLS[p.restore.col.kind]).slice(0, 24) });
      }
      if (p.move) {
        const i = cols.findIndex((x) => x.id === p.move.id); const j = i + (p.move.by > 0 ? 1 : -1);
        if (i >= 0 && j >= 0 && j < cols.length) [cols[i], cols[j]] = [cols[j], cols[i]];
      }
      c.meta.initCols = cols;
      store.touch();
      broadcast();
      return gone ? { ok: true, label: `${gone.name} column removed`, undo: { type: 'init.col', payload: { restore: { col: gone, index: goneAt } } } } : { ok: true };
    }
    case 'init.forget': {
      // an enemy the campaign remembers
      const c = store.cur;
      if (!c) return { ok: false };
      c.meta.foes = (c.meta.foes || []).filter((f) => f.name !== p.name);
      store.touch();
      broadcast();
      return { ok: true };
    }

    // ----- the hotbar (2.0): 3 pages of 10 slots, saved with the campaign -----
    case 'party.face': return charSet(String(p.name || ''), { portrait: p.path || null }); // (4.1)
    case 'char.set': return charSet(String(p.name || ''), p.patch || {}, !!p.live);
    case 'party.gather': return partyGather(); // 4.7
    case 'char.rename': return renamePc(String(p.from || ''), String(p.to || '')); // (Players → the pencil)
    case 'hotbar.set': {
      if (!store.cur) return { ok: false };
      store.cur.meta.hotbar = (p.slots || []).slice(0, HOTBAR_SIZE).map(cleanHot);
      store.touch();
      broadcast();
      return { ok: true };
    }
    case 'ready.set': { // a chapter's Ready list for Tokens or Talk (2.2): what the GM wants at hand there
      if (!store.cur) return { ok: false };
      const ch = store.cur.meta.chapters.find((c) => c.id === p.chapterId);
      if (!ch || !READY_KINDS.includes(p.kind)) return { ok: false };
      const seen = new Set();
      const list = (p.items || []).filter((it) => it && it.path && !seen.has(it.path) && seen.add(it.path)).slice(0, 48)
        .map((it) => { const r = library.toRef(it.path); return { path: r.path, rel: r.rel, name: r.name }; });
      const before = ((ch.ready && ch.ready[p.kind]) || []).slice();
      ch.ready = { ...Object.fromEntries(READY_KINDS.map((k) => [k, []])), ...(ch.ready || {}), [p.kind]: list };
      store.touch();
      broadcast();
      return { ok: true, n: list.length, undo: { type: 'ready.set', payload: { chapterId: ch.id, kind: p.kind, items: before.map((r) => ({ path: library.resolveRef(r) })) } } };
    }

    // ----- campaigns -----
    case 'campaign.list': // Beta 3.17: with what the home screen shows of each (party, Continue, latest maps, cover)
      return { ok: true, open: store.cur ? store.cur.meta.id : null, lastId: settings.lastCampaignId, deleted: store.deleted().length,
        campaigns: store.list().map(({ meta, ...c }) => ({ ...c, preview: meta && !c.broken ? campPreview(meta, c.folder, false) : null })) };
    // Beta 3.17: the campaign picked on the home screen (it opens only when it is played or changed)
    case 'campaign.select':
      if (p.id && store.findDir(p.id)) { settings.lastCampaignId = p.id; saveSettings(); }
      return { ok: true };
    // Beta 3.17: the cover (the home's background, the campaign's card): a picture chosen, or none (the first map)
    case 'campaign.cover': {
      if (!store.cur) return { ok: false };
      if (p.path) { const r = library.toRef(p.path); store.cur.meta.coverPick = { path: r.path, rel: r.rel || null, kind: library.kindOf(p.path) || 'image', name: p.name || path.parse(p.path).name }; }
      else delete store.cur.meta.coverPick;
      store.touch();
      broadcast();
      return { ok: true };
    }
    // recently deleted campaigns (2.4): in the library's trash until it is emptied
    case 'campaign.deleted':
      return { ok: true, list: store.deleted() };
    case 'campaign.undelete': {
      let id;
      try { id = store.undelete(p.key); } catch (err) { return fileBusy(err, 'restore'); }
      if (id) applog.log.info(`campaign restored from Recently deleted: ${p.key}`);
      broadcast();
      return { ok: !!id, id, label: id ? 'Campaign restored' : null };
    }
    case 'campaign.purge': {
      const ok = store.purge(p.key);
      if (ok) applog.log.info(`campaign deleted for good: ${p.key}`);
      return ok ? { ok } : { ok, error: 'It could not be deleted for good: a file of it may be in use.' }; // (audit YA38)
    }
    case 'campaign.create': {
      // (bug hunt MA10, 30 Nov 2026; Glinn: close the open one first, as going Home does. Its portraits, handouts,
      // countdown and Mute came along into the new campaign; and when it could not be saved, "First map" was added to it)
      if (libMoving) return LIB_MOVING();
      if (store.cur && goHome() === false) return saveStuck();
      // (audit YJ1: the dialog names the game; before, the new campaign took the one played last)
      if (FXDATA.RULES[p.rules]) { settings.rules = p.rules; FXDATA.setRules(p.rules); }
      const id = store.create(p.name || 'New campaign');
      const r = openCampaign(id, { backup: false });
      if (!r || !r.ok || !store.cur || store.cur.meta.id !== id) return r && r.ok === false ? r : { ok: false, error: 'The new campaign could not be opened.' };
      // D9 (open point): page 1 of a new campaign's hotbar says what it is for; any slot can be replaced
      if (store.cur && !(store.cur.meta.hotbar || []).some(Boolean)) {
        // (YU19: short names that fit a slot; 8 to 0 hold End the fight, Handouts and Initiative)
        store.cur.meta.hotbar = [['blackout', 'Blackout', 'screen-share-off'], ['quiet', 'Mute', 'volume-off'], ['fight-start', 'Fight', 'swords'], ['next', 'Next turn', 'player-track-next'],
          ['strike', 'Lightning strike', 'cloud-storm'], ['break:10', 'Break', 'coffee'], ['join', 'Join code', 'qrcode'], ['fight-end', 'End the fight', 'player-stop']].map(([ref, label, icon]) => cleanHot({ kind: 'do', ref, label, icon }))
          .concat([['handouts', 'Handouts', 'script'], ['init', 'Initiative', 'list-numbers']].map(([ref, label, icon]) => cleanHot({ kind: 'panel', ref, label, icon })));
        store.touch();
      }
      store.structure('map.add', { chapterId: store.cur.meta.chapters[0].id, name: 'First map' });
      const first = store.allMapIds()[0];
      setEdit(first);
      bumpFog(first);
      broadcast();
      return r;
    }
    case 'campaign.open': {
      if (store.cur && store.cur.meta.id !== p.id && goHome() === false) return saveStuck(); // (Beta 3.17: from one campaign straight to another: the first one's session ends)
      const r = openCampaign(p.id);
      broadcast();
      return r;
    }
    case 'campaign.home':
      if (goHome() === false) return saveStuck();
      broadcast();
      return { ok: true };
    // the campaign's page (from the maps: the rail's Campaign button) and back to the maps
    case 'campaign.page':
      if (!store.cur) return { ok: false };
      state.screen = 'campaign';
      broadcast();
      return { ok: true };
    case 'campaign.play':
      if (!store.cur) return { ok: false };
      endPreviews();
      state.screen = 'play';
      broadcast();
      return { ok: true };
    // Start session: counts it, puts the title on the TV (until the first map is sent), opens the maps
    case 'session.start': {
      if (!store.cur) return { ok: false };
      endPreviews();
      // (audit YA5) a new day: everyone is here again; the GM marks who is missing tonight
      const was = store.cur.meta.lastSession ? new Date(store.cur.meta.lastSession).toDateString() : null;
      const back = was !== new Date().toDateString() && (store.cur.meta.away || []).length > 0;
      if (back) store.cur.meta.away = [];
      store.cur.meta.lastSession = Date.now();
      markEvening();
      store.touch();
      state.session = { started: Date.now() };
      state.screen = 'play';
      state.blackout = false;
      state.title = titleInfo();
      if (!player) openPlayer();
      broadcast();
      return { ok: true, label: `Session started · Title on the table${back ? ' · everyone is here again' : ''}` }; // (YA35: short)
    }
    // (audit YA1: the end of the evening) the session ends, the table goes dark, what runs on it stops; the campaign stays open on its page
    case 'session.end': {
      if (!store.cur) return { ok: false };
      state.session = null; state.title = null;
      liveSet(null); state.atlas = null;
      state.blackout = false; state.blackoutPreview = false;
      state.timer = null; state.brk = null;
      state.talk = null; state.handouts = []; state.handoutSeen = []; state.talkSeen = [];
      state.quiet = false; state.fightNow = false; state.dice = null; state.moments = []; spotifyUnquiet(); trigHalt();
      state.board = []; sendEvent({ kind: 'stop' });
      showDrop();
      state.screen = 'campaign';
      broadcast();
      return { ok: true, notesDirty: notesInfo().dirty };
    }
    case 'title.show': {
      if (!store.cur) return { ok: false };
      const on = 'on' in p ? !!p.on : !state.title;
      state.title = on ? titleInfo() : null;
      if (on) liftBlackout();
      if (on && !player) openPlayer();
      broadcast();
      return { ok: true, shown: on };
    }
    // the campaign page shows one screen on the TV to try it: the one of the open tab, or none (which: null)
    case 'screens.preview': {
      if (!store.cur) return { ok: false };
      const w = ['title', 'brk', 'blackout'].includes(p.which) ? p.which : null;
      for (const k of ['title', 'brk', 'blackout']) if (k !== w) endPreview(k); // (YA2: what the try covered comes back)
      if (w === 'title') { if (!(state.title && state.title.preview)) screensPrev.title = state.title; state.title = { ...titleInfo(), preview: true }; }
      if (w === 'brk') { if (!(state.brk && state.brk.preview)) screensPrev.brk = state.brk; state.brk = { endsAt: Date.now() + 10 * 60000, total: 600, id: `b${Date.now().toString(36)}`, look: breakLook(), preview: true }; }
      if (w === 'blackout') { if (!state.blackoutPreview) screensPrev.blackout = state.blackout; state.blackout = true; state.blackoutPreview = true; }
      if (w && !player) openPlayer();
      broadcast();
      return { ok: true, which: w };
    }
    // the campaign's screens: { which: 'title' | 'brk' | 'blackout', patch }; a picture comes as { pic: { path } }, 'none' or null (the default)
    case 'screens.set': {
      if (!store.cur || !SCREEN_DEF[p.which] || !p.patch) return { ok: false };
      const cur = screensOf()[p.which];
      const next = { ...cur };
      for (const [k, v] of Object.entries(p.patch)) {
        if (!(k in SCREEN_DEF[p.which])) continue;
        if (k === 'pic') next.pic = v === 'none' ? 'none' : v && v.path && fs.existsSync(v.path) ? library.toRef(v.path) : null;
        else if (typeof SCREEN_DEF[p.which][k] === 'boolean') next[k] = !!v;
        else next[k] = String(v ?? '').slice(0, 120);
      }
      if (p.which === 'brk' && !['map', 'picture', 'dark'].includes(next.bg)) next.bg = 'map';
      if (p.which === 'blackout' && !['black', 'title', 'picture'].includes(next.style)) next.style = 'black';
      store.cur.meta.screens = { ...(store.cur.meta.screens || {}), [p.which]: next };
      store.touch();
      // what is on the TV right now follows
      if (state.title) state.title = { ...titleInfo(), id: state.title.id, preview: state.title.preview };
      if (state.brk) state.brk = { ...state.brk, look: breakLook() };
      broadcast();
      return { ok: true };
    }
    case 'screens.pick': {
      // a picture from the PC: copied into the library (Effects/Screens) so the campaign keeps it
      if (!store.cur || !SCREEN_DEF[p.which]) return { ok: false };
      return (async () => {
        let file = p.file || null;
        if (!file) {
          const r = await dialog.showOpenDialog(gm, { title: 'Pick a picture', properties: ['openFile'], filters: [{ name: 'Pictures and videos', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'webm', 'mp4'] }] });
          if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
          file = r.filePaths[0];
        }
        const done = library.importFiles([file], { cat: 'overlays', folder: 'Effects/Screens' }); // (audit YA41: a folder of its own, not among the player handouts)
        const at = done.length ? done[0].path : file;
        const patch = { pic: { path: at } };
        if (p.which === 'brk') patch.bg = 'picture';
        if (p.which === 'blackout') patch.style = 'picture';
        return handle('screens.set', { which: p.which, patch });
      })();
    }
    // who comes today: players marked away stay out of Initiative
    case 'party.away': {
      if (!store.cur || !p.name) return { ok: false };
      const away = new Set(store.cur.meta.away || []);
      if (p.away) away.add(String(p.name)); else away.delete(String(p.name));
      store.cur.meta.away = [...away].filter((n) => (store.cur.meta.party || []).includes(n));
      store.touch();
      broadcast();
      return { ok: true };
    }
    case 'campaign.rename': { // (audit YA38: a rename that fails says so)
      let ok = false;
      try { ok = store.rename(p.id, p.name); } catch (err) { applog.log.warn(`campaign rename failed: ${err && err.message}`); ok = false; }
      broadcast();
      return ok ? { ok: true } : { ok: false, error: 'The campaign could not be renamed: a file of it may be in use. Try again in a moment.' };
    }
    case 'campaign.delete': {
      // (YT8.2: the open campaign's session and the map on the TV are kept with it, so Undo shows that map again)
      const was = store.cur && store.cur.meta.id === p.id ? { id: p.id, screen: state.screen, session: state.session, live: state.liveMapId } : null;
      let token;
      try { token = store.remove(p.id); } catch (err) { return fileBusy(err, 'delete'); }
      if (!token) return { ok: false };
      applog.log.info(`campaign deleted (in Recently deleted): ${path.basename(token.trash)}`);
      const key = `t${Date.now()}`;
      trash.set(key, { ...token, was });
      if (settings.lastCampaignId === p.id) { settings.lastCampaignId = null; saveSettings(); }
      if ((was || state.screen !== 'home') && !store.cur) goHome(); // (YT8.1: its session ends, also when deleted from home)
      broadcast();
      return { ok: true, label: 'Campaign deleted', undo: { type: 'campaign.restore', payload: { key } } };
    }
    case 'campaign.restore': {
      let ok;
      const tok = trash.get(p.key);
      try { ok = store.restore(tok); } catch (err) { return fileBusy(err, 'restore'); }
      // (YT8.2) the campaign that was open opens again, its session runs on and the TV shows the same map
      const was = ok && tok && tok.was;
      if (was && !store.cur && openCampaign(was.id, { backup: false }).ok) {
        state.screen = was.screen; state.session = was.session;
        if (was.live && store.map(was.live)) { liveSet(was.live); if (!player) openPlayer(); }
      }
      broadcast();
      return { ok, label: ok ? 'Campaign restored' : null };
    }
    default:
      return { ok: false, error: `Unknown command ${type}` };
  }
}

// History buttons need an update after the first brush point of a stroke.
function broadcastHistoryOnly() { broadcast(); }

// =====================================================================
// IPC
// =====================================================================
ipcMain.handle('init', () => ({ version: app.getVersion(), platform: process.platform, test: !!TEST_DIR }));
ipcMain.handle('state', (e) => {
  if (soundWin && !soundWin.isDestroyed() && e.sender === soundWin.webContents) { const s = soundState(); lastSound = JSON.stringify(s); return s; }
  // A pulled state is a full resync: include fog for every map again.
  const isTable = player && e.sender === player.webContents;
  fogSent.delete(isTable ? player : gm);
  if (isTable) prepSent.delete(player); // (WE3: and the hidden map whole)
  else notesSent = null; // (WE1: and the session log)
  belowSent.delete(isTable ? player : gm); // (batch 3: and the floor below)
  return isTable ? tableState() : gmState();
});
// ---------- 4.6: a campaign (or one chapter) as one file: export and import (transfer.js) ----------
let transferJob = null;
// (YT18) closing while an export or import runs asks first; Stop cancels it and waits for its clean-up (no half file, no half folder)
let transferAsking = null;
function transferMayClose() {
  if (transferAsking) { if (gm && !gm.isDestroyed()) gm.focus(); return Promise.resolve(false); }
  const job = transferJob;
  if (!job || TEST_DIR) return Promise.resolve(true);
  const what = job.what === 'import' ? 'An import' : 'An export';
  const opts = { type: 'question', buttons: ['Keep it running', 'Stop and close'], defaultId: 0, cancelId: 0, noLink: true, title: 'Tablescape', message: `${what} is still running. Stop it and close?` };
  transferAsking = (gm && !gm.isDestroyed() ? dialog.showMessageBox(gm, opts) : dialog.showMessageBox(opts)).then(async (r) => {
    if (r.response !== 1) return false;
    job.cancel = true;
    for (const t0 = Date.now(); transferJob === job && Date.now() - t0 < 20000;) await new Promise((ok) => setTimeout(ok, 100));
    closing.transferGo = true;
    return true;
  }).finally(() => { transferAsking = null; });
  return transferAsking;
}
function transferProgress(what) {
  let last = 0; let held = null; let timer = 0;
  const send = (p) => { last = Date.now(); held = null; if (gm && !gm.isDestroyed()) gm.webContents.send('event', { kind: 'transfer', what, ...p }); };
  return (p) => {
    // (at most about 12 a second; one held back is sent a moment later, so the dialog never stays on an old file while
    // the work has gone on: it stood on a file long packed while the last ones and the writing went by unseen)
    if (Date.now() - last < 80 && p.done < p.total && p.phase !== 'finish' && p.phase !== 'done') {
      held = p;
      if (!timer) timer = setTimeout(() => { timer = 0; if (held) send(held); }, 90);
      return;
    }
    clearTimeout(timer); timer = 0;
    send(p);
  };
}
// (for the log) where a file is written, without naming the user's folders: a sync folder can hold it up
const syncFolder = (file) => (/[\\/](OneDrive|Dropbox|Google Drive|iCloud ?Drive)[^\\/]*[\\/]/i.exec(file) || [])[1] || '';
const tookLine = (t) => {
  if (!t) return '';
  const parts = [`${(t.ms / 1000).toFixed(1)} s`];
  for (const k of ['finish', 'flush', 'close', 'replace']) if (t[k] > 1000) parts.push(`${k} ${(t[k] / 1000).toFixed(1)} s`);
  if (t.slow && t.slow.length) parts.push(`slow: ${t.slow.slice(0, 5).map(([n, ms]) => `${n} ${(ms / 1000).toFixed(1)} s`).join(', ')}`);
  return parts.join(', ');
};
const transferSummary = (P) => ({ name: P.name, kind: P.kind, chapter: P.chapter, maps: P.maps, files: P.files, bytes: P.bytes, missing: P.missing, lost: P.lost, chapters: P.chapters });
ipcMain.handle('transfer', async (e, action, p = {}) => {
  try {
    if (libMoving && ['export', 'import', 'demo'].includes(action)) return LIB_MOVING();
    switch (action) {
      case 'plan': case 'export': {
        const dir = store.findDir(p.id);
        if (!dir) return { ok: false, error: 'That campaign is gone.' };
        if (store.cur && store.cur.meta.id === p.id) store.flush(); // what is on the disk is what goes out
        const P = Transfer.plan(dir, { kind: p.kind === 'full' ? 'full' : 'adventure', chapterId: p.chapterId || null });
        if (action === 'plan') return { ok: true, ...transferSummary(P) };
        if (transferJob) return { ok: false, error: 'Another export or import is running.' };
        const base = String(P.name).replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Campaign';
        const r = TEST_DIR && p.file ? { filePath: p.file } : await dialog.showSaveDialog(gm, { title: 'Export the campaign', defaultPath: path.join(settings.lastExportDir || app.getPath('documents'), `${base}.tablescape`), filters: [{ name: 'Tablescape campaign', extensions: ['tablescape'] }] });
        if (r.canceled || !r.filePath) return { ok: false, cancelled: true };
        const file = /\.tablescape$/i.test(r.filePath) ? r.filePath : `${r.filePath}.tablescape`;
        settings.lastExportDir = path.dirname(file); saveSettings();
        transferJob = { cancel: false, what: 'export' };
        const job = transferJob;
        if (gm && !gm.isDestroyed()) gm.webContents.send('event', { kind: 'transfer', what: 'export', done: 0, total: 1, bytes: 0, totalBytes: P.bytes, name: '' });
        try {
          const out = await Transfer.exportTo(P, file, { version: LABEL, progress: transferProgress('export'), cancelled: () => job.cancel });
          const where = syncFolder(file);
          applog.log.info(`export ${P.kind} "${P.name}": ${out.ok ? `${out.bytes} bytes` : 'cancelled'}, ${P.files} files, ${P.missing.length} missing${P.lost.length ? `, ${P.lost.length} map(s) left out` : ''}; ${tookLine(out.took)}${where ? `; into a ${where} folder` : ''}`);
          return { ...out, name: P.name, missing: P.missing, lost: P.lost };
        } finally { transferJob = null; }
      }
      case 'pick': {
        const r = await dialog.showOpenDialog(gm, { title: 'Import a campaign', defaultPath: settings.lastExportDir || app.getPath('downloads'), properties: ['openFile'], filters: [{ name: 'Tablescape campaign', extensions: ['tablescape'] }] });
        if (r.canceled || !r.filePaths.length) return { ok: false, cancelled: true };
        return await Transfer.inspect(r.filePaths[0]);
      }
      case 'inspect': return await Transfer.inspect(String(p.file || ''));
      case 'demo': // (Beta 3.17: Options → Library → Add the demo campaign, for anyone who wants the newest demo or deleted theirs)
        if (!DEMO_PKGS.length) return { ok: false, error: 'The demo campaign is not part of this install.' };
        if (transferJob) return { ok: false, error: 'Another export or import is running.' };
        transferJob = { cancel: false, what: 'import' };
        try {
          const job = transferJob;
          const out = await importDemos({ progress: transferProgress('import'), cancelled: () => job.cancel });
          if (out.ok) broadcastGm();
          return out;
        } finally { transferJob = null; }
      case 'import': {
        if (transferJob) return { ok: false, error: 'Another export or import is running.' };
        transferJob = { cancel: false, what: 'import' };
        const job = transferJob;
        try {
          const out = await Transfer.importFrom(String(p.file || ''), store.dir, { progress: transferProgress('import'), cancelled: () => job.cancel });
          applog.log.info(`import "${p.file}": ${out.ok ? `${out.name}, ${out.files} files (${out.reused} already there, ${out.renamed} renamed)` : 'cancelled'}`);
          if (out.ok) broadcastGm();
          return out;
        } finally { transferJob = null; }
      }
      case 'cancel': if (transferJob) transferJob.cancel = true; return { ok: true };
      case 'reveal': if (p.file && fs.existsSync(p.file)) shell.showItemInFolder(p.file); return { ok: true };
      case 'pending': { const f = pendingImport; pendingImport = null; return { file: f }; }
      default: return { ok: false };
    }
  } catch (err) {
    applog.log.error(`transfer ${action}: ${err.stack || err}`);
    return { ok: false, error: String(err.message || err) };
  }
});
ipcMain.handle('cmd', (e, { type, payload }) => {
  try { return handle(type, payload || {}); } catch (err) { console.error(err); return { ok: false, error: String(err.message || err), crashed: true }; } // (YT12: a thrown error is marked, the GM screen says so)
});
// the TV's frame rate, measured on the table, shown under the GM's table preview
ipcMain.on('table:fps', (e, n) => { if (gm && !gm.isDestroyed()) gm.webContents.send('table:fps', n); });
ipcMain.handle('pc:load', (e, on) => (on === false ? PcLoad.stop() : PcLoad.read())); // (the live display on the Performance page)
ipcMain.on('preview:size', (e, o = {}) => {
  const width = Math.round(Math.min(1280, Math.max(200, Number(o.width) || 320)));
  const fast = !!o.fast;
  const on = !!o.on; // (a big preview or the Conversation window shows it)
  if (o.now) previewOnce = true;
  if (width === preview.width && fast === preview.fast && on === !!preview.on) return;
  const bigger = width > preview.width;
  preview = { width, fast, on };
  if (bigger) previewChanged('size'); // a sharper one soon
});
ipcMain.on('app:error', (e, msg) => applog.log.error(String(msg).slice(0, 2000)));
let soundBad = { name: '', at: 0 };
// sounds the table asks for (thunder after a lightning flash, countdown pulses and chimes)
ipcMain.on('sound:event', (e, ev) => {
  if (ev && (ev.kind === 'thunder' || ev.kind === 'synth')) soundEvent(ev);
  if (ev && ev.kind === 'thunder' && RoomLights && player && e.sender === player.webContents) RoomLights.event('lightning'); // a flash of the weather on the TV
  if (ev && ev.kind === 'bad' && soundWin && !soundWin.isDestroyed() && e.sender === soundWin.webContents) { // (a damaged sound file: said once a minute at most)
    const now = Date.now(); const name = String(ev.name || '').slice(0, 120);
    if (ev.key && state.board.some((b) => b.key === ev.key)) { state.board = state.board.filter((b) => b.key !== ev.key); broadcastGm(); }
    if (soundBad.name !== name || now - soundBad.at > 60000) { soundBad = { name, at: now }; sendEvent({ kind: 'toast', text: `${name} can't be played: the file is damaged or not a sound`, level: 'error', ms: 7000 }); }
  }
  if (ev && ev.kind === 'device' && soundWin && !soundWin.isDestroyed() && e.sender === soundWin.webContents && ev.lost) { // (YL5: a chosen speaker is not connected)
    state.speakerLost = { music: !!ev.lost.music, fx: !!ev.lost.fx }; broadcastGm();
  }
});
const inSound = (code, fallback) => (soundWin && !soundWin.isDestroyed() && !soundWin.webContents.isLoading()
  ? Promise.race([soundWin.webContents.executeJavaScript(code), new Promise((r) => setTimeout(() => r(fallback), 3000))]).catch(() => fallback) : Promise.resolve(fallback));
ipcMain.handle('sound', async (e, action, arg = {}) => {
  switch (action) {
    case 'devices': return inSound('SoundEngine.devices()', []); // the speakers the table's sound can play on
    case 'test': if (state.quiet) return { ok: false, muted: true }; soundEvent({ kind: 'test', which: arg.which === 'fx' ? 'fx' : 'music' }); return { ok: true }; // a chime on that speaker (YL38: while muted it says so)
    case 'preview': // (YQ9) Listen beside a spell look: on the effects speaker, as the spell itself sounds (a second one ends the first)
      soundEvent({ kind: 'stopone', key: 'preview' });
      if (arg.url) soundEvent({ kind: 'sound', url: String(arg.url), name: 'preview', volume: Math.min(1, Math.max(0, Number(arg.volume) || 0)), key: 'preview' });
      return { ok: !!(soundWin && !soundWin.isDestroyed()) };
    case 'preview.stop': soundEvent({ kind: 'stopone', key: 'preview' }); return { ok: true };
    case 'debug': return inSound('SoundEngine.debug()', null);
    default: return null;
  }
});
// version, log file, backups, missing files, first steps
let lastMissingSig = '';
let libraryLost = null; // (YT15) the usual library could not be reached at the start: this session uses Documents
let spellsGm = 'idle'; // how far the GM screen's spell program is (spell-gl.js): idle, building, ready, slow, off, failed
ipcMain.handle('app', async (e, action, arg = {}) => {
  switch (action) {
    case 'tv.snap': { // (Cyberpunk, 5 Dec 2026) Glitch tears the TV's own picture into bands: the TV asks for it as a map change starts
      if (!player || player.isDestroyed() || e.sender !== player.webContents) return null;
      const img = await Promise.race([player.webContents.capturePage(), new Promise((r) => setTimeout(() => r(null), 600))]).catch(() => null);
      if (!img || img.isEmpty()) return null;
      const width = Math.round(Math.min(1920, Math.max(160, Number(arg && arg.width) || 960)));
      return `data:image/jpeg;base64,${img.resize({ width, quality: 'good' }).toJPEG(84).toString('base64')}`;
    }
    case 'save.retry': return { ok: store.flush() }; // (YT4: Try again)
    case 'table.reload': { // (YT10.6: "Open it again" after the table window kept stopping)
      if (player && !player.isDestroyed()) { player.restarts = 0; try { player.webContents.reload(); } catch {} } else openPlayer();
      return { ok: true };
    }
    case 'close.shown': closing.shown = true; return { ok: true }; // (YT3) the GM window shows the close question
    case 'close.answer': { // (YT3) Close or Keep playing
      if (!gm || gm.isDestroyed() || e.sender !== gm.webContents) return { ok: false };
      closing.at = 0; closing.shown = false;
      if (!arg || !arg.close) { closing.transferGo = false; return { ok: true }; } // (audit 25 Dec 2026: "Stop and close", then Cancel here: the next export is asked about again)
      if (arg.export) { // (YK31.5: a failed export says so before the window goes)
        let r = null; try { r = exportNotes(); } catch (err) { r = { ok: false, error: `The session log could not be exported: ${err && err.message ? err.message : err}` }; }
        if (r && !r.ok && r.error) { console.error('notes export failed', r.error); try { dialog.showMessageBoxSync(gm, { type: 'error', buttons: ['OK'], noLink: true, title: 'Tablescape', message: r.error }); } catch {} }
      }
      if (arg.never) { settings.askNotes = false; saveSettings(); }
      closing.ok = true;
      setImmediate(() => { if (gm && !gm.isDestroyed()) gm.close(); });
      return { ok: true };
    }
    case 'about': return { version: PKG.version, label: LABEL, electron: process.versions.electron, log: applog.file, update: state.update, test: !!TEST_DIR, libraryLost };
    case 'library.retry': { // (YT15) the usual library back: Tablescape starts again with it; still away: it says so
      if (!libraryLost || !fs.existsSync(libraryLost)) return { ok: false };
      if (transferJob && !(await transferMayClose())) return { ok: false, canceled: true }; // (audit 25 Dec 2026: as 'restart' below)
      saveSettings(); if (!TEST_DIR) { app.relaunch(); setTimeout(() => app.quit(), 100); }
      return { ok: true };
    }
    case 'update.check': return checkUpdates(true); // Prototype 20
    case 'note': applog.log.info(String((arg && arg.text) || '').slice(0, 400)); return true; // Second Builder (second-spell-warmup): a line from a window
    case 'spells': if (arg && arg.state) spellsGm = String(arg.state).slice(0, 20); return spellsGm; // the GM's spell program: the TV builds its own once this is over (spell-gl.js)
    case 'whatsnew': { // Prototype 21: the first start of a new version (after an update): What's new opens once
      const prev = settings.lastVersion; const cur = PKG.version;
      if (TEST_DIR) return { show: false };
      if (prev === cur) return { show: false };
      settings.lastVersion = cur; saveSettings();
      return { show: prev ? true : !!settings.demoCreated && !firstRun, from: prev || null, first: !prev && firstRun, weak: !prev && firstRun && weakPc() }; // (a copy from before Prototype 21 has no lastVersion yet; YA28: first = a new install, the Guide opens on First evening once)
    }
    case 'update.download': { // Prototype 26: "Yes" to Install now?
      const u = state.update || {};
      if (!Updater || !(u.status === 'available' || (u.status === 'error' && u.failed === 'download'))) return { ok: false }; // (YA26: Try again after a failed download)
      applog.log.info(`update: downloading ${u.label || u.version}`);
      setUpdate({ status: 'downloading', version: u.version, label: u.label, notes: u.notes, percent: 0 });
      const tok = updCancel = new (require('electron-updater').CancellationToken)(); // (YQ19: the ✕ on the download bar)
      Updater.downloadUpdate(tok).catch((e) => { if (tok.cancelled) return; updFail(e); }).finally(() => { if (updCancel === tok) updCancel = null; });
      return { ok: true };
    }
    case 'update.cancel': { // (YQ19) the ✕ on the download bar: the download stops, the new version stays on offer, quietly
      const u = state.update || {};
      if (u.status !== 'downloading' || !updCancel) return { ok: false };
      applog.log.info(`update: download of ${u.label || u.version} cancelled`);
      updCancel.cancel();
      setUpdate({ status: 'available', version: u.version, label: u.label, notes: u.notes, quiet: true });
      return { ok: true };
    }
    case 'update.later': { // "Not now" to a new version (it stays on offer, quietly), or "Later" to Restart now? (it installs when Tablescape closes)
      const u = state.update || {};
      if (u.status === 'available') { updSkip = u.version; setUpdate({ ...u, quiet: true }); }
      else if (u.status === 'ready') setUpdate({ ...u, later: true });
      return { ok: true };
    }
    case 'update.install': { // restart now: Tablescape closes, the new version installs and starts
      if (!Updater || state.update.status !== 'ready') return { ok: false };
      applog.log.info(`update: installing ${state.update.label || state.update.version}`);
      if (transferJob && !(await transferMayClose())) return { ok: false, canceled: true }; // (YT18: an export or import still running asks first)
      if (!store.flush()) return saveStuck(); // (audit 25 Dec 2026: the installer ends Tablescape after half a minute, also while the quit still asks about the unsaved changes)
      closing.updating = true; // (YT3: no question in the middle of Restart now)
      setImmediate(() => Updater.quitAndInstall(false, true)); // (4.0: the installer runs without a window, build/installer.nsh, then Tablescape starts again)
      return { ok: true };
    }
    case 'log.copy': {
      const head = `Tablescape ${LABEL} (${PKG.version}), Electron ${process.versions.electron}, ${process.platform} ${require('os').release()}\n`;
      const text = head + reportCleaner().text(applog.tail(250)); // (cleaned as the report's: it is pasted into the same channel)
      clipboard.writeText(text);
      return { ok: true, lines: text.split('\n').length };
    }
    case 'log.open': if (applog.file) shell.showItemInFolder(applog.file); return { ok: true };
    case 'restart': { // 4.11.3: a setting that only takes effect when Tablescape starts again
      saveSettings();
      if (TEST_DIR) return { ok: true };
      // (audit 25 Dec 2026: an export running hidden kept the GM window open, but by then the quit had closed the campaign and stopped the phones)
      if (transferJob && !(await transferMayClose())) return { ok: false, canceled: true };
      app.relaunch();
      setTimeout(() => app.quit(), 100);
      return { ok: true };
    }
    case 'report.make': return makeReport(String(arg.note || ''));
    case 'library.move':
      if (transferJob) return { ok: false, error: `An ${transferJob.what} is running. Move the library when it is done.` };
      if (libMoving) return LIB_MOVING();
      libMoving = true;
      try { return await moveLibrary(); } finally { libMoving = false; }
    case 'library.moveStop': moveStop = true; return { ok: true }; // (YR21)
    case 'folder.show': { // a folder inside the library (a damaged campaign's)
      const f = path.resolve(String(arg.path || ''));
      if (library.root && f.startsWith(path.resolve(library.root)) && fs.existsSync(f)) shell.openPath(f);
      return { ok: true };
    }
    case 'backups.list': { const dir = store.findDir(arg.id); return dir ? backups.list(dir) : []; }
    case 'backups.restore': {
      const dir = store.findDir(arg.id);
      if (!dir) return { ok: false, error: 'Campaign not found.' };
      if (store.cur && store.cur.meta.id === arg.id) goHome({ force: true }); // (a backup is brought back: what is open is given up)
      let r;
      try { r = backups.restore(dir, arg.backup); } catch (err) { r = fileBusy(err, 'restore'); }
      if (r.ok) ClearOut.forget(library.root, (readJson(path.join(dir, 'campaign.json')) || {}).id); // (its pictures are wanted again)
      applog.log.info(`restored ${arg.backup} of ${arg.id}`, r);
      broadcast();
      return r;
    }
    case 'os.map': { // (Glinn 25 Dec 2026) a drawn map that is not open, for its picture (renderer/oldschool-tool.js, painting what was left)
      const m = store.cur ? store.map(String((arg && arg.mapId) || '')) : null;
      if (!m || !m.os || m.broken) return null;
      const b = m.bg; const had = new Set((b && b.osIds) || []);
      const owes = !b || !!b.missing || !!b.rotation || [...m.os.items, ...m.os.doors].some((x) => !had.has(x.id)); // (no picture, one of before a turn, or something drawn since)
      return { id: m.id, owes, os: m.os, osRev: osRevOf(m), grid: m.grid, view: m.view, bg: b ? { os: b.os, scale: b.scale, rotation: b.rotation || 0, missing: !!b.missing, sharp: b.sharp ? { P: b.sharp.P, ts: b.sharp.ts, tiles: b.sharp.tiles.map((t) => ({ c: t.c, r: t.r, h: t.h })) } : null } : null };
    }
    case 'os.tiles': { // (Speed 1, WA8) the keys of a drawn map's sharp tiles that are still on the disk
      const id = String((arg && arg.mapId) || '');
      if (!store.cur || !/^[A-Za-z0-9_-]+$/.test(id)) return [];
      try {
        const re = new RegExp(`^${id}-s([a-z0-9]+)\\.(?:webp|jpg)$`, 'i'); const out = [];
        for (const f of fs.readdirSync(path.join(store.cur.dir, 'drawn'))) { const m = re.exec(f); if (m) out.push(m[1]); }
        return out;
      } catch { return []; }
    }
    case 'missing.list': { // 4.6.2: also after the campaign opened (a file renamed meanwhile): the maps learn it at once
      await library.listSettle(); // (Glinn 25 Dec 2026: a file just put back is among the ones it offers)
      const list = missing.list(store);
      const sig = `${store.cur ? store.cur.meta.id : ''}|${list.map((x) => x.key).sort().join('|')}`;
      if (store.cur && sig !== lastMissingSig) {
        const first = !lastMissingSig || !lastMissingSig.startsWith(`${store.cur.meta.id}|`);
        lastMissingSig = sig;
        if (!first) {
          library.oneGo(() => { for (const m of store.cur.maps.values()) hydrateMap(m); }); // (audit 25 Dec 2026: each file asked of the disk once)
          for (const ch of store.cur.meta.chapters) { if (ch.ambience) library.hydrate(ch.ambience); if (ch.fight) library.hydrate(ch.fight); }
          broadcast();
        }
      }
      return list;
    }
    case 'missing.forget': { // 4.10.1: missing files off the Ready lists and the Tonight tray
      const res = missing.forget(store, Array.isArray(arg && arg.keys) ? arg.keys : null);
      if (res.count) { applog.log.info(`missing: ${res.count} taken off the Ready lists`); broadcast(); }
      return res;
    }
    case 'missing.relink': {
      let file = arg.path;
      const was = library.kindOf(String(arg.key || '')); // (YR39: only the right kind is offered)
      if (!file) {
        const EXTS = { image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'dd2vtt', 'uvtt', 'df2vtt', 'webm', 'mp4', 'm4v', 'mov'], audio: ['mp3', 'ogg', 'opus', 'wav', 'flac', 'm4a'], text: ['md', 'markdown', 'txt'] };
        const ex = EXTS[was === 'video' ? 'image' : was];
        const r = await dialog.showOpenDialog(gm, { title: 'Find the missing file', defaultPath: library.root, properties: ['openFile'], filters: ex ? [{ name: was === 'audio' ? 'Sounds' : was === 'text' ? 'Texts' : 'Pictures and videos', extensions: ex }] : undefined });
        if (r.canceled) return { ok: false, canceled: true };
        file = r.filePaths[0];
      }
      const res = missing.relink(store, arg.key, file);
      for (const id of store.allMapIds()) bumpFog(id);
      broadcast();
      return res;
    }
    case 'capture': { // a picture of a part of the GM screen (the map, for a snapshot)
      if (!gm || gm.isDestroyed()) return null;
      const r = arg || {};
      const rect = { x: Math.max(0, Math.round(Number(r.x) || 0)), y: Math.max(0, Math.round(Number(r.y) || 0)), width: Math.max(8, Math.round(Number(r.w) || 0)), height: Math.max(8, Math.round(Number(r.h) || 0)) };
      try {
        const img = await gm.webContents.capturePage(rect);
        if (img.isEmpty()) return null;
        const small = img.resize({ width: Math.min(img.getSize().width, 360), quality: 'good' });
        return `data:image/jpeg;base64,${small.toJPEG(72).toString('base64')}`;
      } catch (e) { console.error('capture', e.message); return null; }
    }
    case 'tips': return { ...(settings.tips || {}), hidden: !!settings.tipsHidden };
    case 'tips.hide': settings.tipsHidden = true; saveSettings(); return { ok: true };
    // Beta 3.0: the Discord server and the Ko-fi page open in the browser; the license text for the Guide
    case 'link.open': {
      const url = LINKS[arg.to];
      if (!url) return { ok: false };
      if (!TEST_DIR) shell.openExternal(url).catch(() => {});
      return { ok: true, url };
    }
    // Beta 3.4: open source (GPLv3): Tablescape's own notice (the name, the parts from others), then the license itself
    case 'license': try { const r = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); return { ok: true, text: `${r('NOTICE.txt')}\n\n${'-'.repeat(78)}\n\n${r('LICENSE.txt')}` }; } catch { return { ok: false }; }
    default: return null;
  }
});

// (12 Dec 2026) a folded fog step's picture (mapstate fog.bake: a PNG), as alpha bytes for fogpoint.js: is a square
// covered? Read once per step (by its id), the last 24 kept
const fogMasks = new Map();
function fogMask(op) {
  if (fogMasks.has(op.id)) return fogMasks.get(op.id);
  let M = null;
  try {
    const { nativeImage } = require('electron');
    const im = nativeImage.createFromDataURL(op.png); const { width: w, height: h } = im.getSize(); const bmp = im.toBitmap();
    if (w && h && bmp.length >= w * h * 4) { const a = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) a[i] = bmp[i * 4 + 3]; M = { w, h, a }; }
  } catch { M = null; }
  fogMasks.set(op.id, M);
  if (fogMasks.size > 24) fogMasks.delete(fogMasks.keys().next().value);
  return M;
}
function pingAll(pos) {
  if (gm && !gm.isDestroyed()) gm.webContents.send('ping', pos);
  if (player && !player.isDestroyed() && pos.mapId === state.liveMapId && !pos.gmOnly) player.webContents.send('ping', pos); // (audit YM6: a phone's marks of a hidden token: the GM screen only)
}
ipcMain.on('ping', (e, pos) => {
  pingAll(pos);
});

// (audit YJ4) the areas placed on the open campaign's maps keep their squares when the game changes its unit: their
// sizes are in the game's unit (5 ft or 2 m a square), so a 20 ft Fireball became 20 m; now it reads 8 m, 4 squares still
function areasKeepSquares(from, to) {
  const a = FXDATA.rulesOf(from).grid; const b = FXDATA.rulesOf(to).grid;
  if (!store.cur || !(a.cell > 0) || !(b.cell > 0) || (a.cell === b.cell && a.unit === b.unit)) return;
  const k = b.cell / a.cell; const r = (v) => Math.max(1, Math.round(v * k * 100) / 100);
  for (const [mid, m] of store.cur.maps) { // (audit 25 Dec 2026: the maps deleted this evening too: brought back by Undo, their 20 ft area was 20 m)
    if (!m || m.broken) continue;
    const scale = (list) => { for (const sp of Array.isArray(list) ? list : []) { if (Number(sp.size) > 0) sp.size = r(sp.size); if (Number(sp.width) > 0) sp.width = r(sp.width); } };
    const H = store.cur.history && store.cur.history.get(mid); // (and in its undo steps: Ctrl Z after the change brought a 20 ft area back as 20 m)
    if (H) for (const s of [...H.undo, ...H.redo]) scale(s.spells);
    if (!Array.isArray(m.spells) || !m.spells.length) continue;
    scale(m.spells);
    store.touch(mid);
  }
}
ipcMain.handle('settings', (e, patch) => {
  const reopen = player && 'playerDisplayId' in patch && patch.playerDisplayId !== settings.playerDisplayId;
  if ('diagonal' in patch) { settings.diagonal = Math.min(300, Math.max(5, Number(patch.diagonal) || 43)); calSet(null); }
  if ('ppi' in patch) { calSet(patch.ppi ? Math.min(400, Math.max(5, Number(patch.ppi) || 5)) : null); if (patch.ppi) tip('calib'); }
  if (patch.ppiBack && calWas) { settings.tvPpi = { ...(settings.tvPpi || {}), ...calWas.tvPpi }; settings.ppi = calWas.ppi; calWas = null; }
  if ('playerDisplayId' in patch) settings.playerDisplayId = patch.playerDisplayId;
  if ('sfxOn' in patch) settings.sfxOn = !!patch.sfxOn;
  if ('fogWalls' in patch) settings.fogWalls = !!patch.fogWalls; // (25 Dec 2026: the Fog brush stops at walls)
  if ('sfxVolume' in patch) settings.sfxVolume = Math.min(1, Math.max(0, Number(patch.sfxVolume) || 0));
  if ('burstSeconds' in patch) settings.burstSeconds = Math.min(120, Math.max(2, Number(patch.burstSeconds) || 8));
  if (patch.seats) settings.seats = patch.seats === 'one' ? 'one' : 'both';
  if (patch.handout) { settings.handout = { ...(settings.handout || {}), ...patch.handout }; settings.handout = handoutPrefs(); }
  if (patch.talk) {
    const t = { ...settings.talk, ...patch.talk };
    // 4.7: pos: where they stand, 0 (the left end) to 1 (the right end); anchor follows it (before 4.7 there was only that)
    const anchor = ['left', 'center', 'right'].includes(t.anchor) ? t.anchor : 'right';
    const pt = patch.talk || {};
    const pos = !('pos' in pt) && 'anchor' in pt ? { left: 0, center: 0.5, right: 1 }[anchor]
      : t.pos != null && Number.isFinite(Number(t.pos)) ? Math.min(3, Math.max(-2, Number(t.pos))) : { left: 0, center: 0.5, right: 1 }[anchor]; // (Second Builder (second-conversation-rework): past 0 and 1, the speaker partly off the TV)
    settings.talk = { size: Math.min(0.7, Math.max(0.1, Number(t.size) || 0.34)), pos, anchor: pos < 0.34 ? 'left' : pos > 0.66 ? 'right' : 'center', blur: Math.min(1, Math.max(0, Number(t.blur) || 0)),
      look: TALK_LOOKS.includes(t.look) ? t.look : 'ink', names: !!t.names }; // 4.4: ink, smoke, parchment, embers (Second Builder, second-conversation-stage: names: the speaker's name on the band)
  }
  if ('boardVolume' in patch) settings.boardVolume = Math.min(1, Math.max(0, Number(patch.boardVolume) || 0));
  if (patch.weatherPresets) settings.weatherPresets = patch.weatherPresets.slice(0, 100); // (Glinn 25 Dec 2026: it was 24; gm-play.js says so when they are full)
  if (patch.wetLooks) settings.wetLooks = cleanWetLooks(patch.wetLooks);
  if ('askNotes' in patch) settings.askNotes = !!patch.askNotes;
  if ('joinMsg' in patch) { settings.joinMsg = String(patch.joinMsg || '').replace(/\r/g, '').split('\n').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 3).join('\n').slice(0, 160); if (state.join) state.join = { ...state.join, msg: joinMsg() }; } // (F1: the line on the join card, e.g. the Wi-Fi)
  if (patch.roundPos) settings.roundPos = { x: Math.min(1, Math.max(0, Number(patch.roundPos.x) || 0)), y: Math.min(1, Math.max(0, Number(patch.roundPos.y) || 0)) };
  if ('roundSize' in patch) settings.roundSize = Math.min(3, Math.max(0.6, Number(patch.roundSize) || 1.4));
  if ('roundBanner' in patch) settings.roundBanner = !!patch.roundBanner;
  // 4.6.3: Options → Looks → Fights on the TV
  if ('roundMode' in patch) settings.roundMode = ROUND_MODES.includes(patch.roundMode) ? patch.roundMode : 'auto';
  if ('initFoes' in patch) settings.initFoes = patch.initFoes === 'enemy' ? 'enemy' : 'names';
  if ('initCount' in patch) settings.initCount = [0, 2, 3, 4, 6].includes(Number(patch.initCount)) ? Number(patch.initCount) : 0;
  if ('initShow' in patch) { settings.initShow = !!patch.initShow; if (state.init) state.init.show = settings.initShow; }
  if ('rules' in patch) { const was = settings.rules; settings.rules = FXDATA.RULES[patch.rules] ? patch.rules : 'dnd2014'; FXDATA.setRules(settings.rules); areasKeepSquares(was, settings.rules); } // 5 Dec 2026: Campaign settings → Rules (the review: mapstate's undo labels follow)
  if (patch.mapTransition) settings.mapTransition = TRANSITIONS.includes(patch.mapTransition) ? patch.mapTransition : 'ink';
  if (patch.mapTransition && TRANSITIONS.includes(patch.mapTransition)) settings.looks = { ...(settings.looks || {}), map: patch.mapTransition }; // (the old key still works: that part gets a style of its own)
  if (patch.talk && TALK_LOOKS.includes(patch.talk.look)) settings.looks = { ...(settings.looks || {}), talk: patch.talk.look };
  // Prototype 7: the table's style, and a style of its own for one of the parts ('style': it follows the table's)
  if (patch.tableStyle && TABLE_STYLES[patch.tableStyle]) settings.tableStyle = patch.tableStyle;
  if (patch.looks && typeof patch.looks === 'object') {
    settings.looks = { ...(settings.looks || {}) };
    for (const k of LOOK_PARTS) if (k in patch.looks) { const v = patch.looks[k]; settings.looks[k] = TABLE_STYLES[v] || (k === 'map' && v === 'fade') ? v : 'style'; }
  }
  if ('initAutoSort' in patch) settings.initAutoSort = !!patch.initAutoSort;
  for (const [key, choices] of Object.entries(perfOptions)) {
    if (Object.hasOwn(patch, key) && choices.includes(patch[key])) settings[key] = patch[key];
  }
  if (Object.hasOwn(patch, 'dmDetail') && perfOptions.dmDetail.includes(patch.dmDetail)) {
    settings.gmFx = patch.dmDetail === 100 ? 'smooth' : patch.dmDetail === 75 ? '30' : patch.dmDetail >= 25 ? 'light' : 'still';
    if (settings.followAssets !== false) settings.gmAnim = settings.gmFx;
  }
  if (Object.hasOwn(patch, 'tvDetail') && perfOptions.tvDetail.includes(patch.tvDetail)) settings.quality = detailQuality(patch.tvDetail);
  if (patch.quality && !Object.hasOwn(patch, 'tvDetail')) settings.tvDetail = patch.quality === 'low' ? 25 : patch.quality === 'medium' ? 50 : 100;
  if (patch.quality) settings.quality = ['high', 'medium', 'low'].includes(patch.quality) ? patch.quality : 'high';
  if (patch.gmAnim) settings.gmAnim = ['smooth', 'light', 'still', '20', '30'].includes(patch.gmAnim) ? patch.gmAnim : 'light';
  if (patch.gmFx) settings.gmFx = ['smooth', 'light', 'still', '20', '30'].includes(patch.gmFx) ? patch.gmFx : 'light'; // Prototype 19
  if (patch.animDraw) settings.animDraw = patch.animDraw === 'gpu' ? 'gpu' : 'cpu';
  if ('soundOut' in patch) { settings.soundOut = String(patch.soundOut || '').slice(0, 300); settings.soundOutLabel = String(patch.soundOutLabel || '').slice(0, 120); }
  if ('fxOut' in patch) { settings.fxOut = patch.fxOut == null ? null : String(patch.fxOut).slice(0, 300); settings.fxOutLabel = String(patch.fxOutLabel || '').slice(0, 120); }
  if ('duck' in patch) settings.duck = !!patch.duck;
  if ('fightAuto' in patch) settings.fightAuto = !!patch.fightAuto;
  if ('icons' in patch) settings.icons = patch.icons === 'plain' ? 'plain' : 'own';
  if ('corners' in patch) settings.corners = patch.corners === 'round' ? 'round' : 'sharp';
  if ('uiScale' in patch) { settings.uiScale = Math.round(Math.min(1.3, Math.max(0.7, Number(patch.uiScale) || 1)) * 20) / 20; applyUiScale(); }
  if ('hudScale' in patch || patch.roundPos || 'roundSize' in patch) { // (audit YO15: moving or sizing the round badge shows the sample too)
    if ('hudScale' in patch) settings.hudScale = Math.min(2, Math.max(0.5, Number(patch.hudScale) || 1));
    // show a sample on the TV while the size is being changed, gone a moment after the last change
    state.hudSampleUntil = Date.now() + 3500;
    clearTimeout(hudSampleTimer);
    hudSampleTimer = setTimeout(broadcast, 3600);
  }
  if (patch.picture) { // Options → Picture, for the TV it belongs to
    const key = String(patch.picture.key || view().tvKey);
    settings.picture = { ...(settings.picture || {}) };
    if (patch.picture.reset) delete settings.picture[key];
    else {
      const cur = pictureFor(key);
      for (const [k, [lo, hi]] of Object.entries(PIC_RANGE)) if (k in patch.picture && Number.isFinite(Number(patch.picture[k]))) cur[k] = Math.min(hi, Math.max(lo, Number(patch.picture[k])));
      settings.picture[key] = cur;
    }
  }
  if ('fpsWatch' in patch) settings.fpsWatch = !!patch.fpsWatch;
  if ('spellGpu' in patch) settings.spellGpu = !!patch.spellGpu; // Second Builder (second-spell-warmup)
  if ('buildWide' in patch) settings.buildWide = !!patch.buildWide; // Prototype 5
  if (patch.videoPath) settings.videoPath = VIDEO_PATHS.includes(patch.videoPath) ? patch.videoPath : 'noOverlay'; // 4.11.3 (after a restart)
  if (patch.tokens) { // 4.10: Options → Tokens
    const cur = tokenLook();
    const t = patch.tokens;
    settings.tokens = tokenLook({ ...cur, ...t, pic: t.picReset ? {} : { ...cur.pic, ...(t.pic || {}) } });
  }
  if (patch.mapQuality && patch.mapQuality.mapId) {
    settings.mapQuality = { ...(settings.mapQuality || {}) };
    if (['low', 'medium'].includes(patch.mapQuality.level)) settings.mapQuality[patch.mapQuality.mapId] = patch.mapQuality.level;
    else delete settings.mapQuality[patch.mapQuality.mapId];
  }
  if (Array.isArray(patch.momentStars)) settings.momentStars = [...new Set(patch.momentStars.filter((id) => Moments.BY[id]))].slice(0, 12);
  if (patch.momentLook && Moments.BY[patch.momentLook.id]) { // I8: a screen effect's look (null: as it came)
    settings.momentLook = { ...(settings.momentLook || {}) };
    const L = cleanMomentLook(patch.momentLook.look);
    if (L) settings.momentLook[patch.momentLook.id] = L; else delete settings.momentLook[patch.momentLook.id];
  }
  if (patch.soundPad && typeof patch.soundPad.key === 'string') { // I8: a Soundboard pad: Loop, its volume, hidden
    settings.soundPads = { ...(settings.soundPads || {}) };
    const k = patch.soundPad.key.slice(0, 400); const q = patch.soundPad.pad;
    const L = q && typeof q === 'object' ? { ...(q.loop ? { loop: true } : {}), ...(Number.isFinite(Number(q.vol)) && Number(q.vol) !== 1 ? { vol: Math.min(1, Math.max(0, Number(q.vol))) } : {}), ...(q.hidden ? { hidden: true } : {}), ...(q.star ? { star: true, ...(Number.isFinite(Number(q.at)) && q.at != null ? { at: Number(q.at) } : {}) } : {}) } : null; // (YR17: the pad's own star, apart from the Library's file stars; YL33: at, when it was starred)
    if (L && Object.keys(L).length) settings.soundPads[k] = L; else delete settings.soundPads[k];
  }
  if (Array.isArray(patch.padStarsFrom) && !settings.padStarsKept) { // YR17: once, the pads starred through their files keep their star (and their Ctrl Shift number)
    settings.soundPads = { ...(settings.soundPads || {}) };
    for (const k of patch.padStarsFrom.filter((x) => typeof x === 'string').slice(0, 400)) settings.soundPads[k.slice(0, 400)] = { ...(settings.soundPads[k.slice(0, 400)] || {}), star: true };
    settings.padStarsKept = true;
  }
  if (patch.momentSound && Moments.BY[patch.momentSound.id]) {
    settings.momentSounds = { ...(settings.momentSounds || {}) };
    const f = patch.momentSound.path;
    if (f == null) delete settings.momentSounds[patch.momentSound.id]; else settings.momentSounds[patch.momentSound.id] = f === 'none' ? 'none' : String(f).slice(0, 1000);
  }
  if (patch.spotify) { // Spotify: moods, the device it plays on, volume, how the ambience dips
    const sp = { ...settings.spotify };
    const x = patch.spotify;
    const str = (v, n) => String(v ?? '').slice(0, n);
    if (Array.isArray(x.moods)) {
      sp.moods = x.moods.slice(0, 40).filter((m) => m && m.id).map((m) => ({
        id: str(m.id, 40), name: str(m.name, 60).trim() || 'Mood', icon: m.icon ? str(m.icon, 40) : null, shuffle: m.shuffle !== false,
        items: (Array.isArray(m.items) ? m.items : []).filter((it) => it && /^spotify:(track|album|playlist):[A-Za-z0-9]+$/.test(it.uri)).slice(0, 200)
          .map((it) => ({ uri: it.uri, kind: ['track', 'album', 'playlist'].includes(it.kind) ? it.kind : it.uri.split(':')[1], name: str(it.name, 120), sub: str(it.sub, 120), image: /^https:\/\//.test(it.image || '') ? str(it.image, 400) : null })),
      }));
    }
    if ('device' in x) { sp.device = str(x.device, 120); sp.deviceName = str(x.deviceName, 120); }
    if ('volume' in x) sp.volume = x.volume == null ? null : Math.min(100, Math.max(0, Math.round(Number(x.volume) || 0)));
    if ('duck' in x) sp.duck = Math.min(1, Math.max(0, Number(x.duck) || 0));
    settings.spotify = sp;
  }
  if (patch.sfxFor) {
    // one spell look gets its own sound file (or back to the built-in one with path null)
    settings.sfxMap = { ...(settings.sfxMap || {}) };
    if (patch.sfxFor.path) settings.sfxMap[patch.sfxFor.skin] = patch.sfxFor.path;
    else delete settings.sfxMap[patch.sfxFor.skin];
  }
  saveSettings();
  if (reopen) { player.once('closed', () => { if (gm && !gm.isDestroyed()) openPlayer(); }); closePlayer(); } // (audit 25 Dec 2026: once it is closed, not 250 ms later: a busy TV takes longer, and the table then stayed closed)
  broadcast();
  return view();
});

const FILTERS = {
  map: [{ name: 'Maps', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'webm', 'mp4', 'm4v', 'mov', 'dd2vtt', 'uvtt', 'df2vtt'] }],
  walls: [{ name: 'Walls (Universal VTT, Foundry VTT)', extensions: ['dd2vtt', 'uvtt', 'df2vtt', 'json', 'db'] }],
  overlay: [{ name: 'Overlays', extensions: ['webm', 'mp4', 'mov', 'png', 'webp', 'gif'] }],
  token: [{ name: 'Tokens', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'webm'] }],
  audio: [{ name: 'Audio', extensions: ['mp3', 'ogg', 'opus', 'wav', 'flac', 'm4a'] }],
  handout: [{ name: 'Handouts: pictures and texts', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'webm', 'md', 'markdown', 'txt'] }], // (6 Dec 2026: a .md or .txt is a text handout)
};
ipcMain.handle('pick-file', async (e, role) => {
  const r = await dialog.showOpenDialog(gm, { defaultPath: library.root, properties: ['openFile'], filters: FILTERS[role] || [] });
  return r.canceled ? null : r.filePaths[0];
});

// Add from PC: files from anywhere are copied into the right library folder (a walls file with the
// same name comes along); files already in the library are used where they are.
const IMPORT_FILTER = { maps: 'map', tokens: 'token', assets: 'token', overlays: 'overlay', sounds: 'audio', portraits: 'token', party: 'token', handouts: 'handout' };
// YR13: a whole folder or a zipped asset pack goes into Packs/<its name> as it comes; → { name, counts by category }
async function importPack(src) {
  const isZip = /\.zip$/i.test(src);
  const base = (isZip ? path.parse(src).name : path.basename(src)).replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/[. ]+$/, '').replace(/^[. ]+/, '').replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=$|\.)/i, '$1 pack') || 'Pack'; // (audit 25 Dec 2026: ".Forest" was added and never listed: the library passes over names with a dot in front)
  if (library.owns(src) || path.resolve(src).toLowerCase().startsWith(path.resolve(library.root).toLowerCase() + path.sep)) return { ok: false, error: `${base} is already in the library` };
  const root = path.join(library.root, 'Packs');
  let name = base;
  for (let i = 2; fs.existsSync(path.join(root, name)) && i < 500; i++) name = `${base} (${i})`;
  const dest = path.join(root, name); let left = [];
  try {
    await fs.promises.mkdir(dest, { recursive: true });
    if (isZip) left = (await Transfer.unpackTo(src, dest)).left;
    else await fs.promises.cp(src, dest, { recursive: true, force: false, errorOnExist: false });
  } catch (err) {
    applog.log.warn(`library: pack ${base}: ${(err && err.message) || err}`);
    await fs.promises.rm(dest, { recursive: true, force: true }).catch(() => {}); // (half a pack stayed, and the next try became "… (2)")
    return { ok: false, error: err && err.plain ? err.message : `${base} could not be added: ${(err && err.message) || err}` };
  }
  library.listDirty();
  const counts = {};
  for (const it of library.listLibrary()) if (it.rel && it.rel.startsWith(`Packs/${name}/`)) counts[it.cat] = (counts[it.cat] || 0) + 1;
  applog.log.info(`library: pack ${name} added (${Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ') || 'nothing usable'}${left.length ? `; ${left.length} left out` : ''})`);
  // (Glinn 25 Dec 2026: the files whose names Windows refuses were left out without a word)
  const short = (x) => { const b = x.split('/').pop() || x; return b.length > 40 ? `${b.slice(0, 39)}…` : b; };
  const lost = left.length ? `${left.length === 1 ? '1 file' : `${left.length} files`} of ${name} left out, Windows refuses ${left.length === 1 ? 'its name' : 'their names'}: ${left.slice(0, 3).map(short).join(', ')}${left.length > 3 ? ` and ${left.length - 3} more` : ''}` : null;
  return { ok: true, name, counts, lost };
}
const clip = require('./clip');
let testClip = null; // (the self-test pastes its own picture and leaves the clipboard of this PC alone)
async function pasteToLibrary({ cat }) {
  const t = clip.take(); if (!t) return { ok: false, error: 'The picture is no longer there: press Ctrl V again.' };
  try { return await importToLibrary({ files: [t.file], cat }); } finally { clip.drop(t); }
}
async function importToLibrary(arg) {
  let files = Array.isArray(arg.files) ? arg.files.filter((f) => typeof f === 'string') : null;
  if (!files) {
    // (YR13: a zipped pack can be picked with the files; "packFolder" picks whole folders)
    const fl = (FILTERS[IMPORT_FILTER[arg.cat] || 'map'] || []).map((f, i) => (i ? f : { ...f, extensions: [...f.extensions, 'zip'] }));
    const r = arg.cat === 'packFolder' ? await dialog.showOpenDialog(gm, { title: 'Add folders to the library', properties: ['openDirectory', 'multiSelections'] })
      : await dialog.showOpenDialog(gm, { title: 'Add to the library', properties: ['openFile', 'multiSelections'], filters: fl });
    if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
    files = r.filePaths;
  }
  const isPack = (f) => { try { return /\.zip$/i.test(f) || fs.statSync(f).isDirectory(); } catch { return false; } };
  const packs = []; const packLost = [];
  for (const f of files.filter(isPack)) { const p = await importPack(path.resolve(f)); if (p.ok) packs.push(p); if (!p.ok || p.lost) packLost.push(p.ok ? p.lost : p.error); }
  files = files.filter((f) => !isPack(f));
  const { done, failed } = await library.importFilesSoon(files, { cat: arg.cat === 'packFolder' ? null : arg.cat, folder: arg.folder }); // (UI audit VJ7)
  sfxCache.at = 0;
  const lost = [failed.length ? `${failed.length === 1 ? failed[0].name : `${failed.length} files`} could not be copied: ${failed[0].why}` : null, ...packLost].filter(Boolean).join('. ') || null;
  if (!done.length && packs.length) return { ok: true, items: [], copied: 0, walls: 0, lost, packs };
  if (!done.length) return { ok: false, error: lost || 'None of these files can be used here.' };
  const paths = new Set(done.map((d) => d.path));
  const used = campaignFiles();
  const items = library.listLibrary().filter((it) => paths.has(it.path)).map((it) => ({ ...it, inCampaign: used.has(it.path) }));
  // in the order they were picked
  items.sort((a, b) => done.findIndex((d) => d.path === a.path) - done.findIndex((d) => d.path === b.path));
  return { ok: true, items, copied: done.filter((d) => d.copied).length, walls: done.filter((d) => d.walls).length, lost, packs };
}
// Spotify (spotify.js): link, what plays, the library, moods
async function spotifyAction(action, p = {}) {
  if (!Spotify) return { ok: false };
  switch (action) {
    case 'link': return Spotify.link(p.clientId);
    case 'cancel': Spotify.cancelLink(); return { ok: true };
    case 'unlink': state.spotifyMood = null; state.spotifyFight = false; spotifyUnquiet(); return Spotify.unlink();
    case 'devices': try { return { ok: true, devices: await Spotify.listDevices() }; } catch (err) { return { ok: false, error: err.message }; }
    case 'refresh': return { ok: true, now: await Spotify.refresh() };
    case 'play': return p.mood ? spotifyPlay(p.mood) : spotifyPlay({ id: null, name: p.name || '', items: p.items || [], shuffle: p.shuffle !== false });
    case 'stop': return spotifyStop();
    case 'control': {
      if (p.action === 'pause') { state.spotifyMood = null; state.spotifyFight = false; }
      const r = await Spotify.control(p.action, { ...p, device: settings.spotify.device || null });
      if (r.ok && ['pause', 'resume'].includes(p.action)) spotifyUnquiet();
      if (p.action === 'transfer' && r.ok) { settings.spotify = { ...settings.spotify, device: p.device, deviceName: p.deviceName || '' }; saveSettings(); }
      broadcastGm();
      return r;
    }
    case 'library': return Spotify.library(p.kind, p);
    case 'open': {
      const where = { dashboard: SpotifyLink.DASHBOARD, guide: SpotifyLink.GUIDE, app: 'spotify:' }[p.what];
      if (!where) return { ok: false };
      if (!TEST_DIR) shell.openExternal(where).catch(() => {});
      return { ok: true, url: where };
    }
    case 'copy': clipboard.writeText(String(p.text || SpotifyLink.REDIRECT)); return { ok: true };
    case 'debug': return Spotify.debug();
    default: return { ok: false };
  }
}
ipcMain.handle('spotify', (e, action, p) => spotifyAction(action, p || {}));

ipcMain.handle('lights', async (e, action, p = {}) => {
  if (!RoomLights) return { ok: false };
  try { const r = await RoomLights.action(action, p); broadcastGm(); return r; } catch (err) { applog.log.warn(`room lights ${action}: ${err.message}`); return { ok: false, error: err.message }; }
});

// Prototype 2: the TV's top edge glows for a while when a phone looks for its seat
// (UI audit VE8: counted per phone. It was one flag: the first phone that found its seat put the glow out for a second
// one still looking, and a second one starting gave the first another 45 s.)
const calibs = new Map(); // device id → the timer that ends its 45 s
function setCalib(on, dev) {
  const id = (dev && dev.id) || '';
  clearTimeout(calibs.get(id)); calibs.delete(id);
  if (on) calibs.set(id, setTimeout(() => setCalib(false, dev), 45000));
  if (state.calib !== calibs.size > 0) { state.calib = calibs.size > 0; broadcast(); }
}
// F1 (open point): the phone server starts by itself when something needs it (a QR code shown, players moving their
// tokens); Tablescape settings → This screen switches phones and tablets off altogether (settings.remote.allowed)
const PHONES_OFF = 'Phones and tablets are switched off (Tablescape settings → This screen)';
function wakeRemote() {
  if (!Remote || settings.remote.allowed === false) return false;
  const v = Remote.view();
  if (!v.on || (!v.running && v.error)) Remote.action('set', { on: true }); // (audit YN20: after "Not listening" it tries again)
  return true;
}
async function remoteReady(ms = 4000) { // started and listening on the home network (or as far as it gets in ms)
  if (!wakeRemote()) return false;
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = Remote.view(); if ((v.running && v.urls.length) || v.error) return v.running; await new Promise((r) => setTimeout(r, 100)); }
  return Remote.view().running;
}
// Prototype 1: the Players' phones panel
let joinT = null;
const joinMsg = () => String(settings.joinMsg || '').slice(0, 160);
// the players' code as the join card shows it (until: when the card goes; kept when only the code is drawn again)
async function joinCard(until) {
  const q = await Remote.action('qr', { role: 'player' });
  if (!q || !q.ok) return { ok: false, error: q && q.error ? q.error : 'The phones can\'t connect yet' };
  state.join = { svg: q.svg, url: q.base.replace('http://', ''), msg: joinMsg(), until, party: joinParty() };
  return { ok: true, shown: true };
}
// (audit YM7) the party under the code, each lit once a phone holds that character; the card leaves 3 s after the last
function joinParty() {
  const c = store.cur; if (!c) return [];
  const away = new Set(c.meta.away || []); const devs = (settings.remote && settings.remote.devices) || [];
  return (c.meta.party || []).filter((n) => !away.has(n)).map((n) => {
    const f = charFace(n); const d = devs.find((x) => x.role === 'player' && x.char === n);
    return { name: n, color: (charOf(n) || {}).color || null, face: f ? pathToFileURL(f).href : null, held: !!(d && Remote && Remote.connected(d)) };
  });
}
function joinCheck() {
  if (!state.join) return;
  const party = joinParty();
  state.join = { ...state.join, party };
  if (party.length && party.every((x) => x.held)) {
    clearTimeout(joinT);
    joinT = setTimeout(() => { state.join = null; joinT = null; broadcast(); }, 3000);
  }
}
ipcMain.handle('players', async (e, action, p = {}) => {
  if (!Players) return { ok: false };
  if (action === 'join') { // the players' QR code on the TV for a minute and a half
    clearTimeout(joinT); joinT = null;
    if (p.on === false || (state.join && p.on !== true)) { state.join = null; broadcast(); return { ok: true, shown: false }; }
    if (settings.remote.allowed === false) return { ok: false, error: PHONES_OFF };
    await remoteReady();
    const r = await joinCard(Date.now() + 90000);
    if (!r.ok) return r;
    clearTimeout(joinT); // (audit 25 Dec 2026: pressed twice while the phones' server started: the first press's clock ran on, and took a card opened later away)
    joinT = setTimeout(() => { state.join = null; joinT = null; broadcast(); }, 90000);
    liftBlackout();
    broadcast();
    return r;
  }
  if (action === 'set' && p.on === true) { if (settings.remote.allowed === false) return { ok: false, error: PHONES_OFF }; wakeRemote(); } // (F1: no "switch on the Remote first")
  const r = await Players.action(action, p);
  broadcast();
  return r;
});
ipcMain.handle('remote', async (e, action, p = {}) => {
  if (!Remote) return { ok: false };
  let r;
  switch (action) {
    case 'wake': r = { ok: await remoteReady(), error: settings.remote.allowed === false ? PHONES_OFF : undefined }; break; // (F1: a panel with a QR code opened)
    case 'allow': { // (F1: Tablescape settings → This screen)
      settings.remote.allowed = !!p.on; saveSettings();
      if (!p.on) { Remote.action('set', { on: false }); if (state.join) { clearTimeout(joinT); joinT = null; state.join = null; } }
      r = { ok: true }; break;
    }
    case 'deck.set': { const w = p.which === 'tablet' ? 'tablet' : 'phone'; const was = settings.remote.decks[w]; settings.remote.decks[w] = deckFix(p.deck, was ? { cols: was.cols, rows: was.rows } : null); saveSettings(); r = { ok: true, deck: settings.remote.decks[w] }; break; }
    case 'deck.preset': {
      const w = p.which === 'tablet' ? 'tablet' : 'phone';
      const now = settings.remote.decks[w];
      const from = { cols: now.cols, rows: now.rows };
      // YN8: a preset tried and Custom again: Custom's pages as they were, if nothing was changed meanwhile
      const kept = now.custom && now.custom.pages && now.custom.cut === JSON.stringify(now.pages) ? now.custom : null;
      if (p.id === 'custom') {
        const cu = now.custom || { top: now.top, info: now.info, source: now.source, cols: now.cols, rows: now.rows };
        const { pages: cp, cut, ...look } = cu;
        settings.remote.decks[w] = deckFix({ ...now, ...look, pages: kept ? kept.pages : now.pages, preset: 'custom' }, kept ? { cols: look.cols, rows: look.rows } : from);
        saveSettings(); r = { ok: true, deck: settings.remote.decks[w] }; break;
      }
      const pr = DECK_PRESETS.find((x) => x.id === p.id);
      if (!pr) return { ok: false };
      const fx = deckFix({ ...now, preset: pr.id, rows: pr.rows }, from);
      const mine = now.preset === 'custom' ? now.pages : kept ? kept.pages : null;
      if (mine && fx.custom) { fx.custom.pages = mine; fx.custom.cut = JSON.stringify(fx.pages); }
      settings.remote.decks[w] = fx;
      saveSettings(); r = { ok: true, deck: settings.remote.decks[w] }; break;
    }
    case 'catalog': await library.listSettle(); r = { ok: true, groups: remoteCatalog(!!p.pc) }; break;
    case 'deck.flags': { // (audit YN14) the buttons a phone greys (only at the PC) or strikes through (gone), for the deck editor
      const hot = store.cur ? hotbarInfo(store.cur) : []; const flags = {};
      for (const it of remoteDeckView(hot, p.which === 'tablet' ? 'tablet' : 'phone', true).pages.flat()) if (it && (it.pc || it.missing)) flags[hotKey(it)] = { pc: !!it.pc, missing: !!it.missing };
      r = { ok: true, flags }; break;
    }
    case 'addr': // (UI audit VE11: another network of this PC: the code on the table follows at once)
      r = await Remote.action(action, p);
      if (r && r.ok && state.join) { await joinCard(state.join.until); broadcast(); }
      break;
    default: r = await Remote.action(action, p);
  }
  if (Players) Players.lines(); // (a phone forgotten: its Aim line goes)
  broadcastGm();
  return r;
});

// ---------- Speed 1 (WA1): a stopwatch for the main process ----------
// Only with TS_PERF=1 in the environment. Every 5 s one line in the log when the main loop was held up for more than
// 50 ms or a watched call took more than 8 ms: which call, how long. (The performance audit of 25 Nov 2026 had to
// measure all of this from outside: notes/perf-audit-2026-11-25.md.)
function perfLog() {
  const { monitorEventLoopDelay } = require('perf_hooks');
  const slow = [];
  const timed = (name, fn) => function timedCall(...a) {
    const t0 = process.hrtime.bigint();
    try { return fn.apply(this, a); } finally { const ms = Number(process.hrtime.bigint() - t0) / 1e6; if (ms > 8 && slow.length < 40) slow.push(`${name} ${ms.toFixed(0)}`); }
  };
  /* eslint-disable no-func-assign */
  gmState = timed('gmState', gmState); tableState = timed('tableState', tableState); osBaked = timed('osBaked', osBaked);
  saveSettings = timed('saveSettings', saveSettings); animStatus = timed('animStatus', animStatus);
  /* eslint-enable no-func-assign */
  store.flush = timed('flush', store.flush);
  library.listLibrary = timed('listLibrary', library.listLibrary);
  missing.list = timed('missing.list', missing.list);
  mapstate.recordSight = timed('recordSight', mapstate.recordSight);
  mapstate.History.prototype.before = timed('History.before', mapstate.History.prototype.before);
  const h = monitorEventLoopDelay({ resolution: 10 }); h.enable();
  const t = setInterval(() => {
    const worst = h.max / 1e6;
    if (worst > 50 || slow.length) applog.log.info(`perf: main loop held up ${worst.toFixed(0)} ms at worst (p99 ${(h.percentile(99) / 1e6).toFixed(0)})${slow.length ? `; slow calls (ms): ${slow.splice(0).join(', ')}` : ''}`);
    h.reset();
  }, 5000);
  if (t.unref) t.unref();
  applog.log.info('perf: the stopwatch is on (TS_PERF=1)');
}

// ---------- UI audit VJ3: the Library renames, moves and takes away its files ----------
// Glinn (25 Nov 2026): the open campaign follows a rename or a move at once; another campaign finds the file again
// under Missing files (a moved one is suggested there by its name). Delete: to the Windows bin, asked first when the
// open campaign uses the file.
const sameName = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();
// every place the open campaign, the settings and what is on the table right now name the file: by its place in the
// library (rel), by its full path, as a key (a handout's share) or as a bare path (a look's sound). → how many
// only: that map alone (audit 25 Dec 2026: Undo to a copy from before the rename: the pictures were missing here and on the TV)
function followFile(from, to, only = null) {
  if (!only) fileMoves.push({ from, to });
  osRevNext += 1e6; // (Speed 3, WC8: what follows writes the new place into things as they are: no number of before is met again)
  const oldUrl = pathToFileURL(from.path).href; const newUrl = pathToFileURL(to.path).href;
  let n = 0;
  const walk = (o, depth) => {
    if (!o || typeof o !== 'object' || depth > 14 || ArrayBuffer.isView(o)) return false;
    let hit = false;
    if (o instanceof Map || o instanceof Set) { for (const v of o.values()) if (walk(v, depth + 1)) hit = true; return hit; }
    if (Array.isArray(o)) {
      for (let i = 0; i < o.length; i++) {
        const v = o[i];
        if (typeof v === 'string') { if (sameName(v, from.path)) { o[i] = to.path; n++; hit = true; } } else if (typeof v === 'object' && walk(v, depth + 1)) hit = true;
      }
      return hit;
    }
    if ((from.rel && sameName(o.rel, from.rel)) || sameName(o.path, from.path)) {
      o.path = to.path;
      if (to.rel) o.rel = to.rel; else delete o.rel;
      if (typeof o.url === 'string') library.hydrate(o);
      n++; hit = true;
    }
    for (const k of Object.keys(o)) {
      if (k === 'path' || k === 'rel' || k === 'url') continue;
      const v = o[k];
      if (typeof v === 'string') {
        if (sameName(v, from.path)) { o[k] = to.path; n++; hit = true; } else if (k === 'key' && from.rel && to.rel && sameName(v, from.rel)) { o[k] = to.rel; n++; hit = true; /* (audit 25 Dec 2026: a handout in a saved spread) */ } else if (v === oldUrl) { o[k] = newUrl; hit = true; }
      } else if (typeof v === 'object' && walk(v, depth + 1)) hit = true;
    }
    for (const k of Object.keys(o)) { // (kept under the file's name: who a handout is for)
      const nk = from.rel && sameName(k, from.rel) ? to.rel : sameName(k, from.path) ? to.path : null;
      if (nk && nk !== k && !(nk in o)) { o[nk] = o[k]; delete o[k]; n++; hit = true; }
    }
    return hit;
  };
  if (only) { walk(only, 0); return n; }
  const c = store.cur;
  if (c) {
    for (const m of c.maps.values()) if (walk(m, 0)) { hydrateMap(m); store.touch(m.id); }
    if (walk(c.meta, 0)) store.touch();
    for (const ch of c.meta.chapters) { if (ch.ambience) library.hydrate(ch.ambience); if (ch.fight) library.hydrate(ch.fight); }
  }
  if (walk(settings, 0)) saveSettings();
  for (const k of ['handouts', 'handoutSeen', 'talk', 'talkSeen']) walk(state[k], 0);
  charFileCache.at = 0; portraitIdx.at = 0; sfxCache.at = 0; lastMissingSig = ''; remoteGen++; library.thereForget();
  return n;
}
// where the open campaign uses a file, in the GM's words ("Lower hall: Goblin (token)")
function whereUsed(full) {
  const out = [];
  for (const r of missing.refs(store)) { const p = library.resolveRef(r.ref); if (p && sameName(p, full) && !out.includes(r.where)) out.push(r.where); }
  return out;
}
function libraryRelocate(action, arg) {
  const r = action === 'rename' ? library.renameFile(arg.path, arg.name, !!arg.exact) : library.moveFile(arg.path, { folder: arg.folder, newFolder: arg.newFolder });
  if (!r.ok || r.same) return r;
  const uses = followFile(r.from, { path: r.path, rel: r.rel });
  applog.log.info(`library: ${action}, ${uses} place(s) in the campaign and the settings follow`);
  broadcast();
  return { ok: true, path: r.path, rel: r.rel, from: r.from, uses, name: path.parse(r.path).name, folder: path.dirname(r.rel).split(path.sep).join('/') };
}
async function libraryTrash(arg) {
  const p = path.resolve(String(arg.path || ''));
  if (!library.owns(p) || !fs.existsSync(p)) return { ok: false, error: 'That file is not in your library' };
  const uses = whereUsed(p);
  if (uses.length && !arg.sure) return { ok: false, ask: true, uses: uses.slice(0, 6), more: Math.max(0, uses.length - 6) };
  const rel = library.toRef(p).rel;
  const side = library.sideOf(p);
  // YR10: it waits in the library's .cache/bin first, so the toast's Undo can bring it back; the next start sends it on
  // to the Windows bin (emptyLibraryBin)
  const id = `${Date.now()}-${++libHeldN}`;
  const dir = path.join(libBinDir(), id);
  const moves = [];
  try { fs.mkdirSync(dir, { recursive: true }); const to = path.join(dir, path.basename(p)); fs.renameSync(p, to); moves.push({ from: p, to }); } catch (err) {
    applog.log.warn(`library: to the bin: ${(err && err.message) || err}`);
    try { fs.rmdirSync(dir); } catch {}
    return { ok: false, error: 'Windows could not move it to the bin (is the file in use?)' };
  }
  if (side) { try { const to = path.join(dir, path.basename(side)); fs.renameSync(side, to); moves.push({ from: side, to }); } catch {} }
  moves.known = library.forgetFile(rel); // (its star, ring and tile size, for the Undo)
  libHeld.set(id, moves);
  charFileCache.at = 0; portraitIdx.at = 0; sfxCache.at = 0; remoteGen++; library.thereForget();
  broadcast();
  return { ok: true, name: path.parse(p).name, used: uses.length, held: id };
}
// (never deleted for good: the Windows bin; the self-test has a folder of its own for it and leaves the real bin alone)
async function toWindowsBin(f) {
  if (!TEST_DIR) { await shell.trashItem(f); return; }
  const dir = path.join(TEST_DIR, 'bin'); fs.mkdirSync(dir, { recursive: true });
  fs.renameSync(f, path.join(dir, `${Date.now()}-${path.basename(f)}`));
}
// YR10: the files deleted in this session, by the id their toast knows → [{ from, to }]
const libHeld = new Map();
let libHeldN = 0;
const libBinDir = () => path.join(library.root, '.cache', 'bin');
function libraryUntrash(arg) {
  const id = String(arg.id || '');
  const moves = libHeld.get(id);
  if (!moves) return { ok: false, error: 'It cannot be brought back any more' };
  if (moves.some((m) => fs.existsSync(m.from))) return { ok: false, error: 'A file of that name is there again' };
  try { for (const m of moves) { fs.mkdirSync(path.dirname(m.from), { recursive: true }); fs.renameSync(m.to, m.from); } } catch (err) {
    applog.log.warn(`library: back from the bin: ${(err && err.message) || err}`);
    return { ok: false, error: 'It could not be brought back' };
  }
  libHeld.delete(id); library.rememberFile(moves.known);
  try { fs.rmdirSync(path.join(libBinDir(), id)); } catch {}
  charFileCache.at = 0; portraitIdx.at = 0; sfxCache.at = 0; remoteGen++; library.thereForget();
  broadcast();
  return { ok: true, path: moves[0].from };
}
// what an earlier session deleted goes on to the Windows bin (one file at a time; the emptied folders go)
async function emptyLibraryBin() {
  let ids = [];
  try { ids = fs.readdirSync(libBinDir()); } catch { return; }
  for (const id of ids) {
    if (libHeld.has(id)) continue;
    const sub = path.join(libBinDir(), id);
    let files = [];
    try { files = fs.readdirSync(sub); } catch { continue; }
    for (const n of files) { try { await toWindowsBin(path.join(sub, n)); } catch (err) { applog.log.warn(`library: to the Windows bin: ${(err && err.message) || err}`); } }
    try { fs.rmdirSync(sub); } catch {}
  }
}
ipcMain.handle('library', async (e, action, arg) => {
  const r = await libraryAct(action, arg);
  // YR18: whatever changed the library, every open panel of the GM screen reads it again at once (not after its own few seconds)
  if (['rename', 'move', 'trash', 'untrash', 'fav', 'import', 'paste', 'tileSquares', 'ring'].includes(action) && gm && !gm.isDestroyed()) gm.webContents.send('event', { kind: 'library', action });
  return r;
});
function libraryAct(action, arg) {
  if (!['list', 'open', 'reveal', 'fav', 'touch', 'forget', 'ringOf', 'clip'].includes(action)) library.listDirty(); // (Speed 4, WD1: whatever it does, the kept list is not trusted after it; audit 25 Dec 2026: a star, a picture used and a look at a token's ring change no file: library.js puts the kept list right itself)
  if (action === 'rename' || action === 'move') return libraryRelocate(action, arg || {});
  if (action === 'trash') return libraryTrash(arg || {});
  if (action === 'untrash') return libraryUntrash(arg || {}); // (YR10)
  if (action === 'open') {
    if (arg === 'Audio/SFX') { const d = path.join(library.root, 'Audio', 'SFX'); try { fs.mkdirSync(d, { recursive: true }); } catch {} shell.openPath(d); return null; } // (YL17: the Soundboard's folder, made if it is not there yet)
    shell.openPath(arg || library.root); return null;
  }
  if (action === 'reveal') { shell.showItemInFolder(arg); return null; }
  if (action === 'fav') return library.setFavourite(arg.path, arg.on);
  if (action === 'touch') { library.touchRecent(arg); return null; }
  if (action === 'forget') { library.forgetRecent(arg && arg.paths); return null; }
  if (action === 'vttimg') { const f = library.vttImagePath(arg); return f ? pathToFileURL(f).href : null; }
  if (action === 'import') return importToLibrary(arg || {});
  if (action === 'clip') { const { nativeImage } = require('electron'); return clip.look(testClip || clipboard, nativeImage); } // (25 Dec 2026, Ctrl V: what picture is in the clipboard)
  if (action === 'paste') return pasteToLibrary(arg || {});
  if (action === 'tileSquares') return library.setTileSquares(arg.rel || arg.path, arg.squares, arg.off); // (Beta 3.22) set once per tile; 3.24: where its joints lie, any tile
  if (action === 'ringOf') return library.ringOf(arg && arg.path);
  if (action === 'ring') { const ok = library.setRing(arg.path, arg.ring); if (ok) broadcast(); return ok; } // (review 14 Dec, point 21: a token's own middle and ring)
  return library.listNow(!!(arg && arg.sure)).then((list) => { const used = campaignFiles(); return list.map((it) => ({ ...it, inCampaign: used.has(it.path) })); }); // (Glinn 25 Dec 2026: the kept list at once, or after the walk in the background when a file is known to have changed: library.js)
}
// (that walk found something: the open panels read the list again; every 5 s at most, while a big file is being copied in)
let listToldAt = 0; let listTellT = null;
library.listHear.onList = () => {
  if (listTellT) return;
  listTellT = setTimeout(() => { listTellT = null; listToldAt = Date.now(); if (gm && !gm.isDestroyed()) gm.webContents.send('event', { kind: 'library', action: 'list' }); }, Math.min(5000, Math.max(0, 5000 - (Date.now() - listToldAt))));
};
// ---------- baked animations (2.3, anim-cache.js) ----------
// Every animated asset the open campaign uses (its maps and their snapshots; the map on the table and the one open
// here first), at the size it shows on the TV. The GM screen bakes them one by one (anim.js: AnimBaker) and shows
// the little maid running while it does.
const animFailed = new Map(); // path -> why it could not be baked (this session; Try again forgets it)
let animDone = 0; // baked since the list was last empty
let animTimer = null;
let animSig = '';
function animNeeds({ all = false } = {}) {
  const c = store.cur;
  if (!c || !library.root) return [];
  const v = view();
  const want = new Map(); // path -> { path, url, name, tier, where }
  const consider = (l, map, where) => {
    if (!l || l.role !== 'asset' || l.kind !== 'video' || l.asVideo) return; // (4.8: played as a video, sharp: not baked)
    const full = library.resolveKept(l); // (Speed 5, WE5: with the kept "is it there" of WD5, not the disk for every animated asset)
    if (!full) return;
    const px = (Number(l.w) || 1) * ((map.view && map.view.zoom) || 1) * v.ppi * (v.dpr || 1);
    const tier = animCache.tierFor(px);
    const w = want.get(full);
    if (w) { if (tier > w.tier) w.tier = tier; return; }
    want.set(full, { path: full, url: library.media(full).url, name: l.name || path.parse(full).name, tier, where });
  };
  const seen = new Set();
  for (const id of [state.liveMapId, state.editMapId, ...store.allMapIds()]) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const m = c.maps.get(id);
    if (!m) continue;
    for (const l of m.layers) consider(l, m, m.name);
    for (const s of m.snaps || []) for (const l of (s.data && s.data.layers) || []) consider(l, m, `${m.name}: ${s.name}`);
  }
  if (all) return [...want.values()].filter((w) => fs.existsSync(w.path));
  return [...want.values()].filter((w) => !animFailed.has(w.path) && library.there(w.path) && !animCache.has(w.path, w.tier));
}
// free space on the library's disk (2.5): baking pauses below 500 MB, Options → Performance warns below 2 GB
const DISK_PAUSE = 500 * 1048576; const DISK_WARN = 2048 * 1048576;
let diskAt = 0; let diskFree = null;
function libraryFree() {
  if (process.env.TS_TEST_DISK_FREE) return (diskFree = Number(process.env.TS_TEST_DISK_FREE)); // the self-test pretends a full disk
  if (Date.now() - diskAt < 5000) return diskFree;
  diskAt = Date.now();
  try { const st = fs.statfsSync(library.root); diskFree = Number(st.bavail) * Number(st.bsize); } catch { diskFree = null; }
  return diskFree;
}
function animStatus() {
  const q = animNeeds();
  const free = q.length ? libraryFree() : diskFree;
  const paused = free != null && free < DISK_PAUSE && q.length ? 'disk' : null;
  const st = {
    op: 'status', queue: paused ? [] : q.slice(0, 40), left: q.length, done: animDone, total: animDone + q.length, paused, free,
    failed: [...animFailed.entries()].map(([p, why]) => ({ path: p, name: path.parse(p).name, why })),
  };
  if (!q.length) animDone = 0;
  return st;
}
function animSend() {
  clearTimeout(animTimer); animTimer = null;
  if (!gm || gm.isDestroyed()) return;
  const st = animStatus();
  const sig = JSON.stringify([st.queue.map((x) => [x.path, x.tier]), st.left, st.done, st.failed.length, st.paused]);
  if (st.paused) { diskAt = 0; animSoon(30000); } // look again for free space in a while
  if (sig === animSig) return;
  animSig = sig;
  gm.webContents.send('anim', st);
}
function animSoon(ms = 600) { if (!animTimer) animTimer = setTimeout(animSend, ms); }
const animToAll = (e) => { for (const w of [gm, player]) if (w && !w.isDestroyed()) w.webContents.send('anim', e); };
ipcMain.handle('anim', (e, action, arg = {}) => {
  if (action === 'get') { // the best sheet there is for a file (null: not baked yet)
    const full = arg.path ? library.resolveRef({ path: arg.path, rel: arg.rel }) : null;
    return full ? animCache.find(full, Number(arg.tier) || 256) : null;
  }
  if (action === 'put') { // the GM screen baked one
    let r = null;
    try { r = animCache.put(arg.path, arg.tier, arg.pieces, arg.meta); } catch (err) { applog.log.warn(`baking ${arg.path}: ${err.message}`); }
    if (r) {
      animDone++;
      animToAll({ op: 'ready', path: arg.path, tier: r.tier });
      const m = r.meta || {};
      const kb = Math.round((arg.pieces || []).reduce((a, x) => a + (x ? x.length : 0), 0) / 1024);
      applog.log.info(`baked "${String(arg.name || path.parse(arg.path).name).slice(0, 80)}": ${m.fw}×${m.fh} px, ${m.n} frames in ${m.pieces} piece${m.pieces === 1 ? '' : 's'}, ${Math.round(m.fps * 10) / 10} fps (file: ${m.src} fps, ${Math.round(m.dur * 10) / 10} s), ${kb} KB, ${Math.round((arg.ms || 0) / 100) / 10} s`);
    } else animFailed.set(arg.path, 'could not be saved');
    animSend();
    return r ? { tier: r.tier } : null;
  }
  if (action === 'fail') {
    animFailed.set(arg.path, String(arg.why || 'could not be read').slice(0, 120));
    applog.log.warn(`animation not baked (plays as video): ${arg.path}: ${arg.why}`);
    animSend();
    return null;
  }
  if (action === 'status') { animSig = ''; const st = animStatus(); animSig = JSON.stringify([st.queue.map((x) => [x.path, x.tier]), st.left, st.done, st.failed.length, st.paused]); return st; }
  if (action === 'info') {
    // how long baking again would take (Clear the cache asks first): the loops' lengths and a little for each
    let secs = 0; let used = 0;
    for (const w of animNeeds({ all: true })) { const f = animCache.find(w.path, w.tier); secs += (f ? f.meta.dur : 5) + 2.5; used++; }
    diskAt = 0;
    const free = libraryFree();
    return { ...animCache.info(), failed: animFailed.size, left: animNeeds().length, used, rebakeSecs: Math.round(secs), free, low: free != null && free < DISK_WARN, paused: free != null && free < DISK_PAUSE };
  }
  if (action === 'list') { // the open campaign's animations and how they are kept (Options → Performance)
    const out = new Map();
    for (const w of animNeeds({ all: true })) {
      const f = animCache.find(w.path, w.tier);
      const why = animFailed.get(w.path);
      out.set(w.path, { name: w.name, where: w.where, tier: w.tier, baked: !!f, fps: f ? f.meta.fps : null, blend: f ? !!f.meta.blend : false, px: f ? Math.max(f.meta.fw, f.meta.fh) : null, src: f ? f.meta.src : null, frames: f ? f.meta.n : null, video: why || null });
    }
    return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
  if (action === 'retry') { animFailed.clear(); animSig = ''; animSend(); return true; } // Prepare now
  if (action === 'clear') {
    animCache.clear(); animFailed.clear(); animDone = 0; animSig = '';
    animToAll({ op: 'cleared' });
    animSoon(1500);
    return animCache.info();
  }
  return null;
});
// what changed on a map since its snapshot (2.5: the save question names it)
function sceneChanges(a, b) {
  const r = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : Array.isArray(v) ? v.map(r) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !['url', 'missing', 'thumb'].includes(k)).map(([k, x]) => [k, r(x)])) : v);
  const same = (x, y) => JSON.stringify(r(x)) === JSON.stringify(r(y));
  const of = (D, roles) => (D.layers || []).filter((l) => roles.includes(l.role));
  const out = [];
  if (!same(a.bg && [a.bg.path, a.bg.x, a.bg.y, a.bg.scale, a.bg.rotation], b.bg && [b.bg.path, b.bg.x, b.bg.y, b.bg.scale, b.bg.rotation])) out.push('the picture');
  if (!same(of(a, ['asset']), of(b, ['asset']))) out.push('the assets');
  if (!same(of(a, ['overlay', 'audio']), of(b, ['overlay', 'audio']))) out.push('the films and sounds');
  if (!same(a.fx, b.fx)) out.push('the effects');
  if (!same(a.weather && a.weather.layers, b.weather && b.weather.layers)) out.push('the weather');
  if (!same(a.light, b.light)) out.push('the scene light');
  if ('look' in a && 'look' in b && !same(a.look, b.look)) out.push('the map colours');
  return out;
}

// ---------- benchmark (2.4) ----------
// The map on the TV, measured for a while: both windows count their frames (bench.js), main takes the processor
// and memory of every window each second. "Videos vs baked" measures the same map twice: animated assets as
// videos (as before 2.3), then baked. Results are kept in benchmarks.json and written to the log.
let bench = null; // the run going on
const benchWait = new Map(); // measuring id -> { got: { tv, gm }, done }
const benchFile = () => userFile('benchmarks.json');
function benchList() { try { const l = JSON.parse(fs.readFileSync(benchFile(), 'utf8')); return Array.isArray(l) ? l : []; } catch { return []; } }
function benchSave(list) { try { fs.writeFileSync(benchFile(), JSON.stringify(list.slice(-40), null, 1)); } catch (err) { applog.log.warn(`benchmarks not saved: ${err.message}`); } }
const benchSleep = (ms) => new Promise((r) => setTimeout(r, ms));
function benchProgress(e) { if (gm && !gm.isDestroyed()) gm.webContents.send('bench', e); }
async function benchMeasure(ms) {
  const id = mapstate.newId('bm');
  const pidOf = (w) => { try { return w && !w.isDestroyed() ? w.webContents.getOSProcessId() : null; } catch { return null; } };
  const pids = { tv: pidOf(player), gm: pidOf(gm), sound: pidOf(soundWin) };
  app.getAppMetrics(); // starts the processor counters
  const samples = [];
  const timer = setInterval(() => { try { samples.push(app.getAppMetrics()); } catch {} }, 1000);
  const got = await new Promise((resolve) => {
    const w = { got: {}, done: resolve };
    benchWait.set(id, w);
    setTimeout(() => resolve(w.got), ms + 15000); // a window that does not answer (minimised, asleep, very busy)
    for (const [win, who] of [[player, 'tv'], [gm, 'gm']]) if (win && !win.isDestroyed()) win.webContents.send('bench', { op: 'measure', id, ms, who });
  });
  clearInterval(timer);
  benchWait.delete(id);
  // processor (100 % = one core busy) and memory: the average of the samples, per window
  const avg = (fn) => { const v = samples.map(fn).filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const of = (list, test) => list.filter(test);
  const sum = (list, k) => list.reduce((a, p) => a + (k === 'cpu' ? p.cpu.percentCPUUsage : (p.memory.workingSetSize || 0) / 1024), 0);
  const part = (test) => ({ cpu: avg((m) => (of(m, test).length ? sum(of(m, test), 'cpu') : NaN)), mem: avg((m) => (of(m, test).length ? sum(of(m, test), 'mem') : NaN)) });
  const tv = part((p) => p.pid === pids.tv); const g = part((p) => p.pid === pids.gm); const gpu = part((p) => p.type === 'GPU'); const all = part(() => true);
  const r0 = (v) => (v == null ? null : Math.round(v));
  return {
    tv: got.tv || null, gm: got.gm || null,
    cpu: { tv: r0(tv.cpu), gm: r0(g.cpu), gpu: r0(gpu.cpu), all: r0(all.cpu) },
    mem: { tv: r0(tv.mem), gm: r0(g.mem), gpu: r0(gpu.mem), all: r0(all.mem) },
    cores: require('os').cpus().length,
  };
}
function benchRun(mode, secs) {
  if (bench) return { ok: false, error: 'A benchmark is running already' };
  const live = store.map(state.liveMapId);
  if (!player || player.isDestroyed() || !live) return { ok: false, error: 'Open the table and show a map on it first: the benchmark measures the map on the TV.' };
  if (state.blackout) return { ok: false, error: 'Blackout is on: the TV shows nothing to measure.' };
  if (animNeeds().length) {
    const f = libraryFree();
    return { ok: false, error: f != null && f < DISK_PAUSE ? 'Baking is paused (the disk is almost full), so not every animation is baked yet: make some room first.' : 'The little maid is still baking animations (at the top of your screen): start the benchmark when she is done.' };
  }
  const twice = mode === 'compare' || mode === 'draw';
  const each = Math.round(Math.min(60, Math.max(3, Number(secs) || (twice ? 15 : 20))) * 1000); // (shorter in the self-test)
  // Beta 1: 'draw' measures the map drawn by the graphics card, then by the processor, and keeps the better one
  const steps = mode === 'compare' ? [['videos', each], ['baked', each]] : mode === 'draw' ? [['gpu', each], ['cpu', each]] : [['normal', each]];
  const seconds = steps.reduce((n, [, ms]) => n + ms / 1000, 0) + (twice ? 8 : 1);
  bench = { mode, started: Date.now(), seconds };
  if (mode !== 'draw') broadcast();
  const pair = twice ? mapstate.newId('bp') : null;
  const drawBefore = settings.animDraw;
  (async () => {
    const results = [];
    try {
      for (const [label, ms] of steps) {
        if (mode === 'compare') { animToAll({ op: 'videos', on: label === 'videos' }); benchProgress({ op: 'progress', label, phase: 'settle', seconds }); await benchSleep(label === 'videos' ? 4500 : 3500); }
        else if (mode === 'draw') { testingDraw = true; settings.animDraw = label; broadcast(); benchProgress({ op: 'progress', label, phase: 'settle', seconds }); await benchSleep(3500); }
        else await benchSleep(800);
        benchProgress({ op: 'progress', label, phase: 'measure', seconds, ms, step: results.length + 1, of: steps.length });
        const r = await benchMeasure(ms);
        const m = store.map(live.id) || live;
        const anim = r.tv && r.tv.info ? r.tv.info.anim : null;
        const res = {
          id: mapstate.newId('b'), t: Date.now(), version: PKG.version, label, pair, seconds: ms / 1000,
          map: m.name, mapId: m.id, campaign: store.cur ? store.cur.meta.name : null,
          quality: qualityFor(m.id), tvFps: settings.tvFps || (qualityFor(m.id) === 'low' ? 30 : 60), fxRes: settings.fxRes || 0, particles: settings.particles || 0, gmAnim: settings.gmAnim || 'light', gmFx: settings.gmFx || 'light', animDraw: drawChoice(), hz: view().hz,
          motion: { tv: r.tv && r.tv.info ? r.tv.info.motion || null : null, gm: r.gm && r.gm.info ? r.gm.info.motion || null : null },
          tv: r.tv ? { fps: r.tv.fps, low: r.tv.low, worst: r.tv.worst, stutters: r.tv.stutters } : null,
          gm: r.gm ? { fps: r.gm.fps, low: r.gm.low, worst: r.gm.worst, stutters: r.gm.stutters } : null,
          cpu: r.cpu, mem: r.mem, cores: r.cores,
          anim: anim ? { animated: anim.animated, baked: anim.baked, videos: anim.videos, blended: anim.blended || 0, off: anim.off } : null,
          things: {
            assets: m.layers.filter((l) => l.role === 'asset').length, tokens: m.layers.filter((l) => l.role === 'token').length,
            effects: m.fx.length, weather: (m.weather.layers || []).filter((l) => !l.dying && !l.hidden).length,
            overlays: m.layers.filter((l) => l.role === 'overlay').length, video: !!(m.bg && m.bg.kind === 'video'),
          },
        };
        results.push(res);
        const t = res.tv;
        const mt = res.motion.tv; const mg = res.motion.gm;
        const mo = (x) => (x && x.count ? `${x.ratio} % of their speed (${x.fps} fps on average)${x.slowest ? `, slowest "${x.slowest.name}" ${x.slowest.fps}/${x.slowest.want}` : ''}${x.still ? `, longest still ${x.still.ms} ms ("${x.still.name}")` : ''}` : 'none');
        applog.log.info(`benchmark${label !== 'normal' ? ` (${{ videos: 'animations as videos', baked: 'baked', gpu: 'drawn by the graphics card', cpu: 'drawn by the processor' }[label]})` : ''}: "${res.map}" ${res.seconds} s, quality ${res.quality}, GM screen ${res.gmAnim}, drawn by ${res.animDraw}; TV ${t ? `${t.fps} fps, 1% low ${t.low}, worst ${t.worst} ms, ${t.stutters} stutters` : 'no answer'}; GM ${res.gm ? `${res.gm.fps} fps` : 'no answer'}; animations on the TV: ${mo(mt)}; on the GM screen: ${mo(mg)}; CPU TV ${res.cpu.tv}%, GM ${res.cpu.gm}%, GPU ${res.cpu.gpu}%, all ${res.cpu.all}% (${res.cores} cores); memory ${res.mem.all} MB; animations ${anim ? `${anim.baked}/${anim.animated} baked, ${anim.videos} videos` : '–'}`);
      }
      let picked = null;
      if (mode === 'draw' && results.length === 2) {
        picked = benchBetter(results[0], results[1]) ? 'gpu' : 'cpu';
        testingDraw = false; settings.benchDraw = picked; settings.animDraw = picked;
        saveSettings();
        applog.log.info(`benchmark: the ${picked === 'cpu' ? 'processor' : 'graphics card'} draws the animations from now on`);
      }
      benchSave([...benchList(), ...results]);
      benchProgress({ op: 'done', results, picked });
    } catch (err) {
      applog.log.warn(`benchmark stopped: ${err.message}`);
      if (mode === 'draw') { testingDraw = false; settings.animDraw = drawBefore; }
      benchProgress({ op: 'error', error: `The benchmark stopped: ${err.message}` });
    } finally {
      if (mode === 'compare') animToAll({ op: 'videos', on: false });
      bench = null;
      broadcast();
    }
  })();
  return { ok: true, seconds };
}
// is a better than b: fewer stutters on the TV first (more than a couple apart), then the animations' own speed, then fps
function benchBetter(a, b) {
  const t = (r) => r.tv || { stutters: 999, low: 0, fps: 0 };
  const mo = (r) => (r.motion && r.motion.tv && r.motion.tv.count ? r.motion.tv.ratio : null);
  if (Math.abs(t(a).stutters - t(b).stutters) > 2) return t(a).stutters < t(b).stutters;
  if (mo(a) != null && mo(b) != null && Math.abs(mo(a) - mo(b)) > 2) return mo(a) > mo(b);
  if (Math.abs(t(a).low - t(b).low) > 3) return t(a).low > t(b).low;
  return t(a).fps >= t(b).fps;
}
ipcMain.handle('bench', (e, action, arg = {}) => {
  if (action === 'result') { // a window's frames
    const w = benchWait.get(arg.id);
    if (!w) return null;
    const who = player && !player.isDestroyed() && e.sender === player.webContents ? 'tv' : 'gm';
    w.got[who] = arg;
    if (w.got.tv && w.got.gm) w.done(w.got);
    return true;
  }
  if (action === 'start') return benchRun(['compare', 'draw'].includes(arg.mode) ? arg.mode : 'normal', arg.seconds);
  if (action === 'list') return benchList();
  if (action === 'running') return bench ? { ...bench } : null;
  if (action === 'clear') { const before = benchList(); benchSave([]); return { ok: true, before }; } // (P5: with what was there, for Undo)
  if (action === 'restore') { if (Array.isArray(arg.list)) benchSave(arg.list.filter((x) => x && typeof x === 'object')); return true; }
  if (action === 'remove') { benchSave(benchList().filter((r) => r.id !== arg.id && (!arg.pair || r.pair !== arg.pair))); return true; }
  return null;
});
ipcMain.handle('thumb', (e, action, arg) => {
  if (action === 'put') return library.putThumb(arg.path, arg.dataUrl);
  if (action === 'get') return Object.fromEntries((arg || []).map((p) => [p, library.thumbUrl(p) || (library.thumbFailed(p) ? 'fail' : null)])); // (YR34: 'fail': it cannot be made)
  if (action === 'fail') return library.failThumb(arg.path);
  return null;
});

// =====================================================================
// A new installation on a PC with 8 GB or less starts at Light (Glinn, 22 Dec 2026; before, always at Balanced: it stuttered
// first and asked then). Windows says 7.7 to 7.9 for 8
function firstPreset(gb) { return gb <= 8.5 ? 'Light' : 'Balanced'; }
// (24 Dec 2026) such a PC, or one without a graphics card for the effects, is asked once whether it starts at Potato PC
function weakPc(gb = MEM_GB, gl = (app.getGPUFeatureStatus() || {}).webgl) { return firstPreset(gb) === 'Light' || !/^enabled/.test(String(gl)); }
// First start: demo campaign, and import of the 0.1 autosave
// =====================================================================
// Beta 3.1: the demo campaign comes in like any imported campaign; the start screen shows it once it is there
// one after the other, as one import: the last one's id and name, the counts of all. Stopped or broken after the first:
// what came in stays, and the result says so
async function importDemos({ progress = () => {}, cancelled = () => false } = {}) {
  const sizes = DEMO_PKGS.map((f) => fs.statSync(f).size); const all = sizes.reduce((a, b) => a + b, 0);
  let sum = null; let before = 0;
  for (let i = 0; i < DEMO_PKGS.length; i++) {
    const at = before; before += sizes[i];
    let out;
    try { out = await Transfer.importFrom(DEMO_PKGS[i], store.dir, { cancelled, progress: (s) => progress({ ...s, bytes: at + Math.min(sizes[i], s.bytes || 0), totalBytes: all }) }); } catch (err) { if (!sum) throw err; applog.log.error(`demo: ${err.message || err}`); break; }
    if (!out.ok) { if (!sum) return out; break; }
    applog.log.info(`demo: ${out.name}, ${out.maps} maps, ${out.files} files`);
    sum = sum ? { ...out, name: `${out.name}, ${sum.name}`, maps: sum.maps + out.maps, files: sum.files + out.files, reused: sum.reused + out.reused, renamed: sum.renamed + out.renamed } : out;
  }
  return sum;
}
function importDemo() {
  importDemos().then((out) => {
    if (out && out.ok) { broadcastGm(); if (gm && !gm.isDestroyed()) gm.webContents.send('event', { kind: 'campaigns' }); } // (YA29: the start screen lists it without a restart)
  }).catch((err) => applog.log.error(`demo: ${err.message || err}`));
}
function createDemoCampaign() {
  const lib = (rel) => path.join(library.root, rel);
  if (!fs.existsSync(lib('Maps/Animated/Demo dungeon (torchlight).mp4'))) return;
  const id = store.create('Demo: the goblin caves', { chapterName: 'Goblin caves' });
  store.open(id);
  const ch = store.cur.meta.chapters[0];
  const m = (r) => store.map(r.id);
  const run = (map, type, p) => mapstate.apply(map, type, p, library.media);

  // The demo maps are 1920x1080 with a printed grid of 54 px squares.
  const tableW = view().inches.w;
  const k = tableW / 1920; // map inches per image pixel when the map fills the table width
  const pin = (map) => { map.bg.x = 0; map.bg.y = 0; map.bg.scale = k; Object.assign(map.grid, { size: 54 * k, ox: 0, oy: 0 }); };
  const cell = (cx, cy) => ({ x: (cx + 0.5) * 54 * k, y: (cy + 0.5) * 54 * k });
  const a = m(store.structure('map.add', { chapterId: ch.id, path: lib('Maps/Animated/Demo dungeon (torchlight).mp4'), name: 'Lower hall by torchlight' }));
  pin(a);
  run(a, 'layer.add', { path: lib('Effects/Overlays/Embers (alpha).webm'), role: 'overlay' });
  run(a, 'layer.add', { path: lib('Tokens/Goblin.png'), role: 'token', ...cell(15, 4) });
  run(a, 'layer.add', { path: lib('Tokens/Goblin.png'), role: 'token', ...cell(21, 5) });
  const ogrePos = cell(29, 9);
  const ogre = run(a, 'layer.add', { path: lib('Tokens/Ogre.png'), role: 'token', x: ogrePos.x + 27 * k, y: ogrePos.y + 27 * k });
  run(a, 'layer.update', { id: ogre.selected, size: 2, hidden: true });
  run(a, 'fx.add', { kind: 'emitter', preset: 'smoke', ...cell(18, 4), r: 1.2 });
  run(a, 'fog.base', { base: 'cover' });
  run(a, 'fog.op', { mode: 'reveal', shape: 'rect', x: 1.6 * 54 * k, y: 1.6 * 54 * k, w: 9 * 54 * k, h: 6.8 * 54 * k });

  const b = m(store.structure('map.add', { chapterId: ch.id, path: lib('Maps/Static/Demo dungeon.png'), name: 'Lower hall at night' }));
  pin(b);
  run(b, 'layer.add', { path: lib('Effects/Overlays/Dust motes (alpha).webm'), role: 'overlay' });
  // the torches painted on the map get real light and flames
  for (const [cx, cy] of [[3, 2], [9, 2], [15, 1], [23, 1], [27, 4], [5, 11], [12, 11], [17, 11], [25, 11], [33, 13]]) {
    const p = { x: (cx + 0.5) * 54 * k, y: (cy + 0.15) * 54 * k };
    run(b, 'fx.add', { kind: 'emitter', preset: 'torch', ...p, r: 0.6, bright: 15, dim: 30 });
  }
  const pool = [];
  for (let cx = 19.6; cx <= 23.4; cx += 0.4) pool.push(cx * 54 * k, 14.5 * 54 * k);
  run(b, 'fx.stroke', { id: 'demo-water', preset: 'water', sid: 'w1', r: 1.9 * 54 * k, pts: pool });
  run(b, 'light.update', { darkness: 0.72 });

  store.structure('chapter.ambience', { id: ch.id, path: lib('Audio/Ambience/Cave drone.ogg'), volume: 0.45 });
  store.cur.meta.lastMapId = a.id;
  store.touch(a.id);
  store.touch(b.id);
  store.close();
}

function import01() {
  const old = readJson(userFile('autosave.json'));
  if (!old || !old.scene || (!old.scene.map && !(old.scene.layers || []).length)) return;
  const s = old.scene;
  const ppi0 = Math.hypot(1920, 1080) / (settings.diagonal || 43); // 0.1 stored table pixels
  const id = store.create('Imported from 0.1');
  store.open(id);
  const r = store.structure('map.add', { chapterId: store.cur.meta.chapters[0].id, name: s.title || 'Imported scene' });
  const map = store.map(r.id);
  if (s.map && s.map.path) {
    map.bg = { ...library.media(s.map.path), kind: s.map.kind, x: (s.map.x || 0) / ppi0, y: (s.map.y || 0) / ppi0, scale: s.map.scale == null ? null : s.map.scale / ppi0, volume: s.map.volume || 0, rate: s.map.rate || 1 };
  }
  map.layers = (s.layers || []).filter((l) => l.path).map((l) => {
    const out = { ...l, ...library.media(l.path) };
    if (l.role === 'token') { out.x = l.x / ppi0; out.y = l.y / ppi0; }
    if (l.role === 'overlay') { out.x = (l.x || 0) / ppi0; out.y = (l.y || 0) / ppi0; }
    return out;
  });
  if (s.grid) map.grid = { ...map.grid, ...s.grid };
  if (s.fog) {
    map.fog = {
      enabled: s.fog.enabled, base: s.fog.base,
      ops: (s.fog.ops || []).map((o) => (o.shape === 'rect'
        ? { ...o, x: o.x / ppi0, y: o.y / ppi0, w: o.w / ppi0, h: o.h / ppi0 }
        : { ...o, r: o.r / ppi0, pts: (o.pts || []).map((v) => v / ppi0) })),
    };
  }
  store.cur.meta.lastMapId = map.id;
  store.touch(map.id);
  store.close();
}

// =====================================================================
// Moving the library (Beta 1): everything copied to a folder of the user's choice, the old folder removed, the
// app started again. The library is closed meanwhile (no campaign open) so nothing is written half-way.
// =====================================================================
// YR21: it counts and copies file by file, telling the GM screen how far it is ("3.1 of 28 GB"); Stop leaves the old library
// where it was and takes away only what it had copied
let moveStop = false;
// (audit 25 Dec 2026: an import in the background wrote on into the old library, or a phone's Play opened a campaign there, while it was copied: what came after the count went with the old folder)
let libMoving = false;
const LIB_MOVING = () => ({ ok: false, error: 'The library is being moved.' });
const moveSay = (o) => { if (gm && !gm.isDestroyed()) gm.webContents.send('event', { kind: 'libraryMove', ...o }); };
async function moveLibrary() {
  if (TEST_DIR && !process.env.TS_TEST_MOVE) return { ok: false, error: 'not in the self-test' };
  if (library.isPortable(app)) return { ok: false, error: 'This is a portable Tablescape: the library stays next to the program (remove portable.txt to move it).' };
  const from = library.root;
  const picked = TEST_DIR ? [process.env.TS_TEST_MOVE] : (await dialog.showOpenDialog(gm, { title: 'New folder for the Tablescape library', defaultPath: path.dirname(from), properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Move it here' })).filePaths;
  if (!picked || !picked[0]) return { ok: false, canceled: true };
  const to = libraryRootIn(picked[0]);
  if (path.resolve(to) === path.resolve(from)) return { ok: false, error: 'That is where it is already.' };
  if (path.resolve(to).startsWith(path.resolve(from) + path.sep)) return { ok: false, error: 'The new place cannot be inside the library itself.' };
  // (a library that is there already: its files of the same names were written over without a word)
  try { if (fs.readdirSync(to).some((f) => !f.startsWith('.'))) return { ok: false, error: `There are files in ${to} already. Choose an empty folder.` }; } catch (err) { if (err.code !== 'ENOENT') return { ok: false, error: `${to} cannot be read: ${err.message}` }; }
  let bytes = 0; let said = 0;
  const files = []; const dirs = [];
  moveStop = false;
  moveSay({ phase: 'count', files: 0, bytes: 0 });
  const walk = async (d) => {
    for (const e of await fs.promises.readdir(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) { dirs.push(f); await walk(f); } else { try { const st = await fs.promises.stat(f); if (st.isFile()) { bytes += st.size; files.push([f, st.size]); } } catch (err) { if (err.code !== 'ENOENT') throw err; } }
      if (Date.now() - said > 250) { said = Date.now(); moveSay({ phase: 'count', files: files.length, bytes }); }
    }
  };
  // (a folder that cannot be read: nothing is moved. What was not counted was not copied either, and the old library was removed all the same)
  try { await walk(from); } catch (err) { applog.log.error('library move failed (count)', err); moveSay({ phase: 'end' }); return { ok: false, error: `A folder of the library could not be read: ${err.message}. Nothing was moved.` }; }
  let free = null;
  try { const st = fs.statfsSync(path.dirname(to)); free = st.bavail * st.bsize; } catch {}
  if (free != null && free < bytes * 1.05 + 100e6) return moveSay({ phase: 'end' }), { ok: false, error: `Not enough room there: the library is ${(bytes / 2 ** 30).toFixed(1)} GB, ${(free / 2 ** 30).toFixed(1)} GB free.` };
  if (!TEST_DIR) {
    const r = await dialog.showMessageBox(gm, {
      type: 'question', buttons: ['Move it', 'Go back'], defaultId: 0, cancelId: 1, noLink: true, title: 'Tablescape',
      message: `Move the library to ${to}?`,
      detail: `${(bytes / 2 ** 20 < 1024 ? `${Math.round(bytes / 2 ** 20)} MB` : `${(bytes / 2 ** 30).toFixed(1)} GB`)} are copied${store.cur ? '. The open campaign is closed first' : ''}. Tablescape then starts again from the new place.`,
    });
    if (r.response !== 0) { moveSay({ phase: 'end' }); return { ok: false, canceled: true }; }
  }
  if (store.cur && goHome() === false) { moveSay({ phase: 'end' }); return saveStuck(); } // (J1: nothing is moved while changes are unsaved)
  // (audit 25 Dec 2026) counted anew: closing the campaign renames its folder when it was renamed while open (its old path
  // was gone: "Copying failed"), and what was saved or dropped in since the count was not copied, but removed with the old library
  files.length = 0; dirs.length = 0; bytes = 0;
  try { await walk(from); } catch (err) { applog.log.error('library move failed (count)', err); moveSay({ phase: 'end' }); return { ok: false, error: `A folder of the library could not be read: ${err.message}. Nothing was moved.` }; }
  // (UI audit VJ7: not in one blocking go; YR21: file by file, so it can say how far it is and stop)
  const made = []; const madeDirs = [];
  const undoCopy = () => {
    for (const f of made) { try { fs.rmSync(f, { force: true }); } catch {} }
    for (const d of madeDirs.reverse()) { try { fs.rmdirSync(d); } catch {} } // (only the folders it made, and only when empty)
  };
  try {
    for (const d of [to, ...dirs.map((x) => path.join(to, path.relative(from, x)))]) if (!fs.existsSync(d)) { await fs.promises.mkdir(d, { recursive: true }); madeDirs.push(d); }
    let done = 0;
    moveSay({ phase: 'copy', done, total: bytes });
    for (const [f, sz] of files) {
      if (moveStop) break;
      const t = path.join(to, path.relative(from, f));
      const was = fs.existsSync(t);
      await fs.promises.copyFile(f, t);
      if (!was) made.push(t);
      done += sz;
      if (Date.now() - said > 200) { said = Date.now(); moveSay({ phase: 'copy', done, total: bytes }); }
    }
  } catch (err) {
    applog.log.error('library move failed (copy)', err);
    undoCopy(); moveSay({ phase: 'end' });
    return { ok: false, error: `Copying failed: ${err.message}. Nothing was removed; the library is still at ${from}.` };
  }
  if (moveStop) { undoCopy(); moveSay({ phase: 'end' }); applog.log.info('library move stopped: the library stays where it was'); return { ok: false, stopped: true }; }
  moveSay({ phase: 'copy', done: bytes, total: bytes });
  // sounds of cues, snapshots, spells and screen effects are kept as plain paths: they follow to the new place
  const esc = (p) => JSON.stringify(p + path.sep).slice(1, -1); const follow = (text) => text.split(esc(from)).join(esc(to));
  for (const [f] of files) {
    const r = path.relative(from, f).split(path.sep);
    if (r[0] !== 'Campaigns' || !(r.length === 3 && r[2] === 'campaign.json') && !(r.length === 4 && r[2] === 'maps' && r[3].endsWith('.json'))) continue;
    try { const t = path.join(to, ...r); const was = fs.readFileSync(t, 'utf8'); const now = follow(was); if (now !== was) { fs.writeFileSync(`${t}.tmp`, now); fs.renameSync(`${t}.tmp`, t); } } catch (err) { applog.log.warn(`library move: ${r.join('/')}: ${err.message}`); }
  }
  Object.assign(settings, JSON.parse(follow(JSON.stringify(settings))));
  settings.libraryRoot = to;
  saveSettings();
  applog.log.info(`library moved: ${from} -> ${to} (${Math.round(bytes / 2 ** 20)} MB)`);
  try { fs.rmSync(from, { recursive: true, force: true }); } catch (err) { applog.log.warn(`the old library folder could not be removed: ${err.message}`); }
  if (TEST_DIR) return { ok: true, to, bytes };
  app.relaunch();
  app.exit(0);
  return { ok: true, to };
}

// =====================================================================
// Report a problem (Beta 1): one zip with the log, the settings and the benchmarks, and a few lines about this
// computer. No maps, no pictures, no Spotify tokens. (24 Dec 2026) It is posted in a public Discord channel, so names,
// folders and addresses are taken out too (report-clean.js); Copy log goes the same way.
// =====================================================================
function reportCleaner() {
  const os = require('os');
  let user = ''; try { user = os.userInfo().username; } catch {}
  let list = []; try { list = store.list(); } catch {}
  const cur = store.cur;
  const names = list.map((c) => ['Campaign', c.name]); const ids = list.map((c) => c.id);
  if (cur) {
    names.push(['Campaign', cur.meta.name]); ids.push(cur.meta.id);
    for (const ch of cur.meta.chapters) { names.push(['Chapter', ch.name]); for (const id of ch.maps) { ids.push(id); names.push(['Map', (store.map(id) || {}).name]); } }
    for (const n of cur.meta.party || []) names.push(['Player', n]);
  }
  for (const { meta } of list) if (meta) { // the other campaigns: what is known of them without opening them
    names.push(['Map', meta.lastMapName]);
    for (const ch of meta.chapters || []) names.push(['Chapter', ch.name]);
    for (const n of meta.party || []) names.push(['Player', n]);
  }
  for (const d of (settings.remote || {}).devices || []) names.push([d.kind === 'tablet' ? 'Tablet' : 'Phone', d.name]);
  return require('./report-clean').make({ home: os.homedir(), user, host: os.hostname(), app: [app.getAppPath(), process.resourcesPath], library: library.root, names: names.filter((x) => typeof x[1] === 'string'), ids: ids.filter((x) => typeof x === 'string') });
}
async function makeReport(note) {
  const os = require('os');
  const { zip } = require('./zip');
  const clean = reportCleaner();
  const files = [];
  const add = (name, data, mtime) => { if (data != null) files.push({ name, data, mtime }); };
  const readIf = (f) => { try { return fs.readFileSync(f); } catch { return null; } };
  const mtimeOf = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return undefined; } };
  let gpu = null;
  try { gpu = await Promise.race([app.getGPUInfo('basic'), new Promise((r) => setTimeout(() => r(null), 1500))]); } catch {}
  const g = gpu && gpu.gpuDevice && gpu.gpuDevice[0] ? gpu.gpuDevice : [];
  const displays = screen.getAllDisplays().map((d) => `${d.label || 'Display'} ${d.size.width}×${d.size.height} @${Math.round(d.displayFrequency || 0)} Hz, scale ${d.scaleFactor}${d.id === settings.playerDisplayId ? ' (table)' : ''}`);
  const v = view();
  const camps = store.list();
  const anim = (() => { try { return animCache.info(); } catch { return null; } })();
  const lines = [
    `Tablescape ${LABEL} (${PKG.version}), Electron ${process.versions.electron}, Chromium ${process.versions.chrome}`,
    `${process.platform} ${os.release()} ${process.arch}, ${os.cpus().length} cores (${(os.cpus()[0] || {}).model || '?'}), ${Math.round(os.totalmem() / 2 ** 30)} GB memory, ${Math.round(os.freemem() / 2 ** 30)} GB free`,
    `graphics: ${g.length ? g.map((x) => `${x.vendorId ? `vendor ${x.vendorId.toString(16)}` : ''} device ${x.deviceId ? x.deviceId.toString(16) : '?'}${x.driverVersion ? ` driver ${x.driverVersion}` : ''}`).join('; ') : 'unknown'}`,
    `displays: ${displays.join(' | ') || 'none'}`,
    `table: ${v.windowed ? 'as a window' : `on ${v.world.w}×${v.world.h}`}, ${v.calibrated ? `calibrated ${v.ppi.toFixed(1)} ppi` : `from the ${v.diagonal}" diagonal`}, open ${v.playerOpen}`,
    `library: on drive ${path.parse(library.root).root.replace(/[\\/]+$/, '').slice(0, 2)}${/onedrive/i.test(library.root) ? ', in OneDrive' : ''}${library.isPortable(app) ? ' (portable)' : settings.libraryRoot ? ' (chosen)' : ' (Documents)'}, free ${(() => { const f = libraryFree(); return f == null ? '?' : `${(f / 2 ** 30).toFixed(1)} GB`; })()}`,
    `campaigns: ${camps.length}${camps.some((c) => c.broken) ? ` (${camps.filter((c) => c.broken).length} damaged)` : ''}; open: ${store.cur ? `${clean.name('Campaign', store.cur.meta.name)}, ${store.allMapIds().length} maps, editing ${state.editMapId || '-'}, live ${state.liveMapId || '-'}` : 'none'}; screen ${state.screen}`,
    `animations prepared: ${anim ? `${anim.sheets} (${Math.round(anim.bytes / 2 ** 20)} MB)` : '?'}; settings: quality ${settings.quality}, GM animations ${settings.gmAnim}, GM effects ${settings.gmFx || 'light'}, drawn by ${settings.animDraw}, fps watch ${settings.fpsWatch}`,
    `sound: music on ${settings.soundOut ? 'a chosen output' : 'the system default'}, effects on ${settings.fxOut ? 'a chosen output' : 'the same'}; Spotify ${Spotify && Spotify.linked() ? 'linked' : 'not linked'}`,
    `uptime: ${Math.round(process.uptime() / 60)} min; windows: GM ${gm && !gm.isDestroyed() ? `${gm.restarts || 0} restarts` : 'closed'}, table ${player && !player.isDestroyed() ? `${player.restarts || 0} restarts` : 'closed'}`,
    '', note ? `What happened:\n${note}` : 'What happened: (not written)',
  ];
  add('about.txt', lines.join('\n'));
  if (applog.file) { const logOf = (f) => { const b = readIf(f); return b == null ? null : clean.text(b.toString('utf8')); }; add('tablescape.log', logOf(applog.file), mtimeOf(applog.file)); add('tablescape.old.log', logOf(`${applog.file}.old`), mtimeOf(`${applog.file}.old`)); }
  // moods and device names: not needed, and no one else's business. Prototype 3: nor any key, token or code (the
  // room lights' keys, the phones' pairing keys and device tokens were in here): taken out by name, at any depth
  const SECRET = /key|token|psk|secret|identity|password|passwd|code|auth|credential/i;
  const scrub = (v) => (Array.isArray(v) ? v.map(scrub) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET.test(k) && x != null && typeof x !== 'boolean' ? '(removed)' : scrub(x)])) : v);
  // (bug hunt MA5, 30 Nov 2026: the join card's message is where the GM writes the Wi-Fi and its password)
  const st = scrub({ ...settings, spotify: undefined, joinMsg: settings.joinMsg ? '(removed)' : '' });
  add('settings.json', JSON.stringify(clean.data(st, { keep: ['basePreset', 'lastVersion', 'videoPath'] }), null, 1));
  const bench = readJson(benchFile());
  if (bench) add('benchmarks.json', JSON.stringify(clean.data(bench, { keep: ['label', 'version'], named: { map: 'Map', campaign: 'Campaign' } }), null, 1), mtimeOf(benchFile()));
  if (store.cur) add('campaign-structure.json', JSON.stringify({ name: clean.name('Campaign', store.cur.meta.name), chapters: store.cur.meta.chapters.map((ch) => ({ name: clean.name('Chapter', ch.name), maps: ch.maps.map((id) => { const m = store.map(id); return m ? { id, name: clean.name('Map', m.name), bg: m.bg ? `${m.bg.kind} ${m.bg.rel ? clean.file(m.bg.rel) : ''}` : null, layers: m.layers.length, fx: m.fx.length, snaps: (m.snaps || []).length, broken: !!m.broken } : id; }) })) }, null, 1));
  const dir = userFile('reports');
  fs.mkdirSync(dir, { recursive: true });
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  const file = path.join(dir, `Tablescape report ${stamp}.zip`);
  fs.writeFileSync(file, zip(files));
  applog.log.info(`problem report written: ${file}`);
  if (!TEST_DIR) shell.showItemInFolder(file);
  return { ok: true, file, files: files.map((f) => f.name), bytes: fs.statSync(file).size };
}

// =====================================================================
// Startup
// =====================================================================
app.whenReady().then(() => {
  try { if (startApp() === false) { app.exit(0); return; } try { setupUpdates(); } catch (e) { applog.log.warn(`update: ${e.message}`); } } catch (err) {
    // Beta 1: without this the app would sit invisible, holding the single-instance lock
    try { applog.log.error('start failed', err); } catch {}
    dialog.showErrorBox('Tablescape could not start', `${err && (err.message || err)}\n\nThe log is in ${path.join(app.getPath('userData'), 'logs')}.`);
    app.exit(1);
  }
});
// Beta 1: the first start asks where the library (maps, tokens, campaigns) should live. Documents is the default.
function askLibraryRoot() {
  const def = library.defaultLibraryRoot(app);
  const r = dialog.showMessageBoxSync({
    type: 'question', buttons: ['Use Documents', 'Choose a folder…'], defaultId: 0, cancelId: 0, noLink: true, title: 'Tablescape',
    message: 'Where should your library live?',
    detail: `Tablescape keeps your maps, tokens, sounds and campaigns in one folder, the library.\n\nDocuments: ${def}\n\nYou can move it later under Tablescape settings → Library.`,
  });
  if (r !== 1) return;
  const picked = dialog.showOpenDialogSync({ title: 'Folder for the Tablescape library', properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Use this folder' });
  if (!picked || !picked[0]) return;
  settings.libraryRoot = libraryRootIn(picked[0]);
}
// a folder named like the library, or an empty one, is used as it is; anything else gets a "Tablescape Library" inside
function libraryRootIn(folder) {
  let empty = false;
  try { empty = fs.readdirSync(folder).filter((f) => !f.startsWith('.')).length === 0; } catch {}
  return path.basename(folder) === 'Tablescape Library' || empty ? folder : path.join(folder, 'Tablescape Library');
}
// Prototype 20: updates. The finished installers live in the GitHub repo glinnbo/tablescape (built there by GitHub
// from glinnbo/tablescape-wip). Beta 3.0: that repo is public, so the app reads it without a key. Checked a little
// after the start and every few hours; a new version asks first (Prototype 26), is downloaded after a Yes, and
// installed on Restart now or when Tablescape closes.
const UPDATE_REPO = { owner: 'glinnbo', repo: 'tablescape' };
let firstRun = false; // Beta 3.1: this start set Tablescape up for the first time (new settings, demo campaign)
const LINKS = { discord: 'https://discord.gg/T99DRNKaSM', kofi: 'https://ko-fi.com/tablescape', code: 'https://github.com/glinnbo/tablescape', release: 'https://github.com/glinnbo/tablescape/releases/latest' }; // (Beta 3.0; 3.9: the newest version's page, from the offer of an update)
let Updater = null;
const updateLabel = (v) => { const m = /-proto\.(\d+)$/.exec(String(v || '')); return m ? `Prototype ${m[1]}` : String(v || ''); };
const notesOf = (n) => (Array.isArray(n) ? n.map((x) => (x && x.note) || '').join('\n') : String(n || '')).slice(0, 4000);
function setUpdate(u) { state.update = { ...u, at: Date.now() }; broadcastGm(); }
// (audit YA26) a failed check started by itself (no Wi-Fi at the table) is only logged; a check by hand says it; a failed
// download says so, with Try again
function updFail(e) {
  const error = String((e && e.message) || e).split('\n')[0].slice(0, 200);
  const u = state.update || {};
  if (u.status === 'downloading' || (u.status === 'error' && u.failed === 'download')) { setUpdate({ status: 'error', failed: 'download', version: u.version, label: u.label, notes: u.notes, error }); return; }
  if (updByHand) { setUpdate({ status: 'error', error }); return; }
  applog.log.info(`update: the automatic check failed: ${error}`);
  if (u.status === 'checking' || u.status === 'error') setUpdate({ status: 'idle' });
}
// Prototype 26: a new version asks first (Install now? Yes / Not now); nothing is downloaded before a Yes.
let updByHand = false; // the check running now was started with the button
let updSkip = null;    // the version answered with "Not now": offered quietly from then on, until asked for by hand
let updCancel = null;  // (YQ19) the running download's CancellationToken
function checkUpdates(byHand) {
  if (!Updater) return { ok: false, error: 'Updates work in the installed app' };
  if (state.update && (state.update.status === 'downloading' || state.update.status === 'ready')) return { ok: true };
  updByHand = !!byHand;
  if (byHand) { updSkip = null; setUpdate({ status: 'checking' }); }
  Updater.checkForUpdates().catch(updFail);
  return { ok: true };
}
function setupUpdates() {
  if (!app.isPackaged || TEST_DIR || process.platform !== 'win32') { state.update = { status: 'off', why: 'dev' }; return; }
  try { Updater = require('electron-updater').autoUpdater; } catch (e) { applog.log.warn(`update: ${e.message}`); state.update = { status: 'off', why: 'module' }; return; }
  Updater.logger = { info: (m) => applog.log.info(`update: ${m}`), warn: (m) => applog.log.warn(`update: ${m}`), error: (m) => applog.log.warn(`update: ${String(m).split('\n')[0]}`), debug: () => {} };
  Updater.autoDownload = false; // (Prototype 26: only after a Yes)
  Updater.autoInstallOnAppQuit = true;
  Updater.setFeedURL({ provider: 'github', ...UPDATE_REPO });
  Updater.on('checking-for-update', () => { if (updByHand && state.update.status !== 'checking') setUpdate({ status: 'checking' }); }); // (YA36: an automatic check leaves the top row still)
  Updater.on('update-available', (i) => setUpdate({ status: 'available', version: i.version, label: (typeof i.releaseName === 'string' && i.releaseName.trim()) || updateLabel(i.version), notes: notesOf(i.releaseNotes), quiet: !updByHand && updSkip === i.version }));
  Updater.on('update-not-available', () => setUpdate({ status: 'latest' }));
  Updater.on('download-progress', (p) => { const u = state.update; const pc = Math.round(p.percent || 0); if (u.status === 'downloading' && pc - (u.percent || 0) >= 2) setUpdate({ ...u, percent: pc }); });
  Updater.on('update-downloaded', (i) => { const was = state.update || {}; const label = (typeof i.releaseName === 'string' && i.releaseName.trim()) || (was.version === i.version && was.label) || updateLabel(i.version); applog.log.info(`update: ${label} ready`); setUpdate({ status: 'ready', version: i.version, label, notes: notesOf(i.releaseNotes) }); }); // (YQ28.1: the name it was offered under)
  Updater.on('error', updFail);
  state.update = { status: 'idle' };
  setTimeout(() => checkUpdates(false), 20000);
  setInterval(() => checkUpdates(false), 4 * 3600 * 1000);
}
function startApp() {
  applog.init(path.join(app.getPath('userData'), 'logs'));
  applog.log.info(`Tablescape ${LABEL} (${PKG.version}) starting; Electron ${process.versions.electron}, ${process.platform} ${require('os').release()}, ${Math.round(require('os').totalmem() / 2 ** 30)} GB memory`);
  applog.log.info(`video on the screen: ${VIDEO_PATH_NOW}`);
  Menu.setApplicationMenu(null);
  const BAD = Symbol('bad');
  const saved = readJson(userFile('settings.json'), BAD);
  if (saved === BAD && fs.existsSync(userFile('settings.json'))) {
    // Beta 1: a damaged settings file (half written): kept aside, defaults from here, and no second demo campaign
    try { fs.renameSync(userFile('settings.json'), userFile(`settings.json.damaged-${Date.now()}`)); } catch {}
    applog.log.error('settings.json could not be read: starting with defaults (the file is kept beside it)');
    settings = { ...settings, demoCreated: true, migrated01: true };
    // where the library is, is kept in a small file of its own: without it the GM would start in an empty library
    const at = readJson(userFile('library.json'));
    if (at && typeof at.root === 'string') settings.libraryRoot = at.root;
    setTimeout(() => sendEvent({ kind: 'toast', text: 'Your settings file could not be read, so the settings are back to their defaults (TV, size, sound outputs). The damaged file is kept next to it.', level: 'error', ms: 15000 }), 4000);
  } else {
    settings = { ...settings, ...(saved === BAD ? {} : saved || {}) };
    keepRoot();
  }
  FXDATA.setRules(settings.rules); // (5 Dec 2026, the review: mapstate's words follow the game)
  if (!TEST_DIR && !settings.demoCreated && !settings.libraryRoot && !library.isPortable(app)) askLibraryRoot();
  // (bug hunt MA4, 30 Nov 2026) the chosen library cannot be reached: ask, instead of silently starting an empty one in Documents
  // (also when only the library's own folder is gone: renamed or moved in the Explorer)
  if (!TEST_DIR && (library.chosenLost(app, settings.libraryRoot) || (settings.demoCreated && settings.libraryRoot && !library.isPortable(app) && !fs.existsSync(settings.libraryRoot)))) {
    applog.log.warn(`the library at ${settings.libraryRoot} cannot be reached`);
    const r = dialog.showMessageBoxSync({ type: 'warning', buttons: ['Quit', 'Use Documents for now'], defaultId: 0, cancelId: 0, noLink: true, title: 'Tablescape',
      message: "Your library can't be reached", detail: `${settings.libraryRoot}\n\nIs its drive connected? Quit, connect it and start Tablescape again.\n\nOr go on with the library in Documents for now. Your own library is used again at the next start with it connected.` }); // (YT15: it is not picked up while running)
    if (r === 0) return false;
    libraryLost = settings.libraryRoot; // (YT15: the home says so, with Try again)
  }
  const root = TEST_DIR ? path.join(TEST_DIR, 'library') : libraryLost ? library.defaultLibraryRoot(app) : library.resolveLibraryRoot(app, settings.libraryRoot);
  try { library.ensureLibrary(root, DEMO_DIR); } catch (err) {
    throw new Error(`The library folder could not be set up at ${root}: ${err.message}. Windows "Controlled folder access" may be blocking it; allow Tablescape there, or move the library.`);
  }
  watchSfx(root);
  setTimeout(() => { emptyLibraryBin().catch(() => {}); }, 8000); // (YR10: what the last session deleted)

  if (!settings.demoCreated) {
    firstRun = true; // (Beta 3.1: a brand-new install, so no "Update successful" maid)
    if (!TEST_DIR && !settings.basePreset && firstPreset(MEM_GB) === 'Light') Object.assign(settings, { basePreset: 'Light', dmDetail: 25, tvDetail: 25, quality: detailQuality(25), gmFx: 'light', gmAnim: 'light' });
    if (!TEST_DIR && DEMO_PKGS.length) importDemo(); // (Beta 3.1: the maid's cottage; the self-test keeps the drawn goblin caves)
    else { try { createDemoCampaign(); } catch (err) { console.error('demo campaign failed', err); } }
    settings.demoCreated = true;
  }
  // (26 Dec 2026) once: 25 % on the GM screen moves now, 12 pictures a second, and the default has the TV at 50 %. Who stands
  // on the default as it came (a new installation too) goes along; any other choice keeps its picture (its card may say Custom)
  if (!settings.gmScale) {
    const p = perfState();
    if (p.dmDetail === 25 && p.followAssets && settings.gmFx === 'still' && settings.gmAnim === 'still') Object.assign(settings, { dmDetail: 25, gmFx: 'light', gmAnim: 'light', ...(p.basePreset === 'Balanced' && p.tvDetail === 100 ? { basePreset: 'Balanced', tvDetail: 50, quality: detailQuality(50) } : {}) });
    settings.gmScale = 1;
  }
  if (!settings.migrated01) {
    try { import01(); } catch (err) { console.error('0.1 import failed', err); }
    settings.migrated01 = true;
  }
  if (!settings.drawDefault2) { settings.animDraw = 'cpu'; settings.drawDefault2 = true; } // Beta 1: the processor draws, once for everyone (the benchmark can pick again)
  saveSettings();

  Spotify = SpotifyLink.create({
    file: userFile('spotify.json'), openExternal: (u) => shell.openExternal(u).catch(() => {}), safeStorage, test: !!TEST_DIR,
    log: (m) => applog.log.warn(m),
    onChange: () => { const n = Spotify.info().now; const was = spotifyNow; spotifyNow = n; if (was && was.playing && n && !n.playing && !state.spotifyFight && !state.spotifyQuieted) state.spotifyMood = null; broadcastGm(); }, // (paused by Mute: it is still the mood that plays on at Unmute)
  });
  settings.spotify = { moods: [], device: '', deviceName: '', volume: null, duck: 0.4, ...(settings.spotify || {}) };
  delete settings.spotify.fade; // 1.7: no fades (they made the music stutter)
  // what Spotify plays, every five seconds while a campaign is open
  setInterval(() => { if (Spotify.linked() && state.screen === 'play') Spotify.poll(); }, 5000);

  // Beta 3: room lights (Toolbox → Room lights); silent until the GM opens the panel once
  settings.roomLights = { used: false, on: true, strength: 0.8, scene: 'auto', goveeKey: '', tradfri: null, hue: null, roles: {}, manual: null, ...(settings.roomLights || {}) };
  RoomLights = createRoomLights({
    cfg: () => settings.roomLights, save: saveSettings, onChange: () => broadcastGm(), log: (m) => applog.log.warn(m),
    ports: process.env.TS_LIGHTS_TEST || (TEST_DIR && !process.env.TS_LIGHTS_NET) ? { scanHost: '127.0.0.1' } : undefined, // (YL37: the self-test looks only at its own pretend lamps, unless a run asks for the network)
    cloudUrl: process.env.TS_LIGHTS_CLOUD || undefined,
    hue: process.env.TS_LIGHTS_TEST || (TEST_DIR && !process.env.TS_LIGHTS_NET) ? { local: false, finder: '', pressMs: 8000 } : undefined, // (the self-test never looks for a real bridge)
    game: () => {
      const m = store.cur ? store.map(state.liveMapId) || store.map(state.editMapId) : null;
      const now = Date.now();
      return {
        light: m ? m.light : null, fight: !!(state.init && state.init.running), brk: !!state.brk, blackout: !!state.blackout,
        lasting: (state.moments || []).filter((x) => !x.stop && !x.dur).map((x) => x.id), now,
      };
    },
  });

  // Prototype 7: the table's style, from what a new map and Talk were set to before
  if ((!settings.looks || typeof settings.looks !== 'object') && !(saved && saved !== BAD)) { settings.looks = { ...LOOKS_FIRST }; if (!TABLE_STYLES[settings.tableStyle]) settings.tableStyle = 'ink'; } // (no settings yet: a new Tablescape)
  if (!settings.looks || typeof settings.looks !== 'object') {
    const tl = TALK_LOOKS.includes((settings.talk || {}).look) ? settings.talk.look : 'ink';
    const mt = TRANSITIONS.includes(settings.mapTransition) ? settings.mapTransition : 'ink';
    if (!TABLE_STYLES[settings.tableStyle]) settings.tableStyle = tl;
    settings.looks = { map: mt === settings.tableStyle ? 'style' : mt, talk: tl === settings.tableStyle ? 'style' : tl, init: 'style', round: 'style' };
  }
  // Beta 4: phones and tablets (Toolbox → Phone & tablet); listens only once switched on
  settings.remote = { on: false, port: 47630, key: '', devices: [], ...(settings.remote || {}) };
  { // 4.1: the deck is arranged at the PC; 4.2: one for phones, one for tablets
    const was = settings.remote.decks || { phone: settings.remote.deck || { preset: 'turn12', ...DECK_PRESETS[0], pages: deckStarter() } };
    settings.remote.decks = { phone: deckFix(was.phone), tablet: deckFix(was.tablet || { ...DECK_PRESETS.find((x) => x.id === 'infoHotbar'), preset: 'infoHotbar', pages: deckStarter() }) };
    delete settings.remote.deck;
  }
  for (const d of settings.remote.devices) delete d.layout; // (4.0 kept a layout per device)
  if (!settings.campTables) { // Beta 3.18: looks, initiative, seats, phones … belong to each campaign now
    try { const n = campTablesOnce(); applog.log.info(`campaign settings: ${n} campaign(s) got today's values`); } catch (err) { applog.log.error(`campaign settings: ${err.message || err}`); }
    settings.campTables = true;
    saveSettings();
  }
  Remote = createRemote({
    cfg: () => settings.remote, save: saveSettings, log: (m) => applog.log.warn(m), label: LABEL,
    dir: path.join(__dirname, 'remote'), icons: path.join(__dirname, 'renderer', 'icons.js'), fonts: path.join(__dirname, 'renderer', 'fonts'), appIcon: ICON,
    port: process.env.TS_REMOTE_PORT ? Number(process.env.TS_REMOTE_PORT) : undefined, testIp: TEST_DIR ? process.env.TS_REMOTE_IP || null : null,
    state: (dev) => remoteState(dev), run: (op, arg, dev) => remoteRun(op, arg, dev),
    // L1 (open point): a phone gets only pictures and videos inside the library (never any other file the PC has)
    servable: (f) => /\.(png|jpe?g|webp|gif|avif|mp4)$/i.test(String(f)) && !!library.toRef(String(f)).rel,
    // (audit YM11) a small picture of a handout for the Party bag's tiles (JPEG; null when it cannot be read)
    thumb: async (f, w) => { const { nativeImage } = require('electron'); const im = nativeImage.createFromPath(f); if (im.isEmpty()) return null; const sz = im.getSize(); return (sz.width > w ? im.resize({ width: w, quality: 'good' }) : im).toJPEG(82); },
    // (Glinn 25 Dec 2026) a face goes out small; a text handout's words when a phone asks (only one of the library, as the pictures)
    face: (f) => facePic(f),
    text: (f) => { if (!hoIsText(f) || !library.toRef(String(f)).rel) return null; const T = hoTextPhone(f); return T.error ? null : { rev: T.rev, html: T.html }; },
    // (review 14 Dec 2026, point 21) a token picture with its own ring goes to the phones cut to that ring (they show it round)
    ringPic: (f, w) => ringPic(f, w),
    // (audit 25 Dec 2026: a phone that comes back with its character lights it on the join card too, not only one that picks)
    onChange: () => { if (Players) Players.lines(); if (state.join && joinParty().some((x, i) => x.held && !(state.join.party[i] || {}).held)) { joinCheck(); broadcast(); return; } broadcastGm(); },
  });
  Remote.start(); // listens only when switched on
  if (process.env.TS_PERF === '1') perfLog();
  Players = createPlayers({
    store, state, settings: () => settings, save: saveSettings, handle, charOf, rules: () => FXDATA.rulesOf(settings.rules) /* (5 Dec 2026: the ruleset's unit and movement rule) */, charFile, charTokOwner, ownerOf: playerTokOwner, charSet, sightOf, initInfo, fightHere: onTvMap, combatRound: () => (combatInfo() || {}).n,
    turnName: () => { const b = remoteBase(); if (!b.player) b.player = remotePlayers(); const f = b.player.fight; const c = f && f.cards.find((x) => x.cur); return c ? c.name : 'someone else'; }, // (Prototype 3: as the players' screen names it)
    say: (text) => sendEvent({ kind: 'toast', text, ms: 8000 }), // (a word on the GM screen: a character changed phones)
    changed: () => broadcast(), // (12 Dec 2026: a ghost's step, Undo, the end of a walk: the TV, the GM screen and the phones)
    faceUrl: (f) => Remote.faceUrl(f), faceFor, fightOf, ping: pingAll, calib: setCalib, devices: () => settings.remote.devices || [], connected: (d) => Remote.connected(d), log: (m) => applog.log.warn(m),
    floorsOf, // (audit PHONE-14: a token left on another floor)
    maskOf: fogMask, // (12 Dec 2026: a folded fog's picture, read for the phones' cursor route: fogpoint.js)
  });

  // Beta 3.2: Ambience lamps take the colours on the TV: a small picture of the table window, a few times a second.
  // 4.11.1: the table draws it itself (amb:sample → amb:frame). A screen capture of the TV window every 0.7 s made the
  // TV flicker behind Talk's blur on some PCs; it is only the way back if the table can't draw it (and never behind a blur).
  let sampling = false; let ambFails = 0; let ambAsked = 0;
  ipcMain.on('amb:frame', (e, f) => {
    if (!player || player.isDestroyed() || e.sender !== player.webContents) return;
    ambAsked = 0;
    if (!f || !f.data || !RoomLights) { ambFails++; return; }
    ambFails = 0;
    try { RoomLights.tableFrom(Buffer.from(f.data), Number(f.w) || 32, Number(f.h) || 18); } catch {}
  });
  setInterval(async () => {
    if (sampling || !RoomLights || !RoomLights.wantsTable() || !player || player.isDestroyed()) return;
    if (ambFails < 3) {
      if (ambAsked && Date.now() - ambAsked < 3000) return; // (an answer still on its way)
      ambAsked = Date.now();
      player.webContents.send('amb:sample');
      return;
    }
    if (state.talk || state.handouts.length || state.brk) return;
    sampling = true;
    try {
      const img = await Promise.race([player.webContents.capturePage(), new Promise((r) => setTimeout(() => r(null), 1500))]); // (a window that isn't painted may never answer)
      if (img && !img.isEmpty()) { const small = img.resize({ width: 32, quality: 'good' }); const sz = small.getSize(); RoomLights.tableFrom(small.toBitmap(), sz.width, sz.height); }
    } catch {}
    sampling = false;
  }, 700);

  createGm();
  openSound();

  // Beta 1: a TV that goes away (switched off, cable out) closes the table; when a screen comes back the table
  // opens there again. A table that meanwhile opened as a window on this screen moves over too.
  let tvLost = null; // when the table closed because its screen went away
  const onDisplaysChanged = () => {
    if (player && !player.isDestroyed() && !screen.getAllDisplays().some((d) => d.id === playerOnDisplay)) {
      tvLost = Date.now(); tvAway = true;
      applog.log.info('the table\'s screen went away: table closed');
      closePlayer();
      sendEvent({ kind: 'toast', text: 'The TV went away. It opens again when the TV is back.', level: 'error', ms: 12000, openHere: true }); // (YT13: told at once, once)
    }
    broadcast();
  };
  // (4.0) the GM's own screen went away (a laptop closed, a monitor off): Windows puts the GM window on the TV, over the
  // table. The table comes to the front there; when a screen is back the GM window goes to it
  let gmLost = false;
  const gmOnTv = () => gm && !gm.isDestroyed() && player && !player.isDestroyed() && !playerWindowed && gmDisplay().id === playerOnDisplay;
  const onDisplayRemoved = () => { const cover = () => { if (gmOnTv()) { gmLost = true; player.moveTop(); } }; cover(); setTimeout(cover, 400); setTimeout(cover, 1500); };
  const onDisplayAdded = (e, d) => {
    broadcast();
    if (gmLost) { setTimeout(() => { if (gmOnTv() && d.id !== playerOnDisplay) { gm.unmaximize(); gm.setBounds(d.workArea); gm.maximize(); } gmLost = false; broadcast(); }, 1000); return; }
    if (TEST_DIR) return;
    const back = tvLost && Date.now() - tvLost < 2 * 3600e3; // a screen that comes back within two hours
    const windowedHere = player && !player.isDestroyed() && isWindowed(screen.getDisplayMatching(player.getBounds()));
    if (!back && !windowedHere) return;
    if (!targetDisplay() || isWindowed(targetDisplay())) return; // it is not a second screen
    tvLost = null; tvAway = false;
    setTimeout(() => { // Windows is still arranging the screens for a moment
      if (!gm || gm.isDestroyed()) return;
      if (player && !player.isDestroyed()) { player.once('closed', () => openPlayer()); closePlayer(); } else openPlayer();
      applog.log.info(`screen back (${d && d.label}): table opened there`);
      sendEvent({ kind: 'toast', text: `The screen is back: the table is open on ${(d && d.label) || 'it'} again.`, ms: 6000 });
    }, 1500);
  };
  screen.on('display-added', onDisplayAdded);
  screen.on('display-removed', onDisplaysChanged);
  screen.on('display-removed', onDisplayRemoved);
  screen.on('display-metrics-changed', onDisplaysChanged);

  // Burst spells fade on their own after a few seconds. A finished countdown leaves the TV after a while.
  setInterval(() => {
    if (state.timer && state.timer.endsAt && Date.now() > state.timer.endsAt + 7000) { state.timer = null; broadcast(); }
    if (state.brk && Date.now() > state.brk.endsAt + 4000) { state.brk = null; broadcast(); }
    if (state.moments.length) { const n = state.moments.length; state.moments = state.moments.filter((m) => Moments.alive(m, Date.now())); if (state.moments.length !== n) broadcast(); }
    if (state.dice && Date.now() > state.dice.t0 + state.dice.dur) { state.dice = null; broadcast(); }
    if (!store.cur) return;
    let changed = false;
    for (const id of new Set([state.liveMapId, state.editMapId, state.atlasEdit, state.atlas && state.atlas.id])) { // (Beta 3.13: world maps have weather too)
      const m = store.map(id);
      if (m && mapstate.expire(m)) { store.touch(m.id); changed = true; }
    }
    if (changed) broadcast();
  }, 400);

  // a map for trying things out, built in the campaign that is open (src/dev-maps.js): only when the app is started
  // with TS_DEV_MAP=<name>, never in the self-test. It waits until a campaign is open (a minute at most).
  // (Speed 3, WC3) a minute and a half after the start, once: small pictures of the library's cache that belong to no
  // file any more are removed (library.sweepThumbs). Not in the self-test, which calls it itself.
  if (!TEST_DIR) {
    const t = setTimeout(() => { library.sweepThumbs([...campaignFiles()]).then((r) => { if (r.removed) applog.log.info(`thumbs: ${r.removed} without a file removed, ${r.kept} kept`); }).catch(() => {}); }, 90000);
    if (t.unref) t.unref();
  }
  if (process.env.TS_DEV_MAP && !TEST_DIR) {
    let tries = 0;
    const t = setInterval(() => {
      if (!store.cur && ++tries < 30) return;
      clearInterval(t);
      try { applog.log.info(`dev map: ${JSON.stringify(require('./dev-maps').make(process.env.TS_DEV_MAP, { handle, store, state }))}`); } catch (err) { applog.log.warn(`dev map: ${err.message}`); }
    }, 2000);
  }
  if (TEST_DIR) {
    // TS_SCRIPT: a script of your own instead of the self-test (for trying things out)
    // Prototype 26: the self-test in areas (src/tests) (U4: the old one in one piece is gone)
    // (S3: the self-test is not in an installed copy: there, nothing runs and the app goes on)
    let runner = null;
    try { runner = process.env.TS_SCRIPT ? require(path.resolve(process.env.TS_SCRIPT)) : require('./tests'); } catch (err) { applog.log.warn(`self-test: not part of this copy (${err.message})`); }
    if (runner) runner.run({ app, store, state, handle, getWindows: () => ({ gm, player, sound: soundWin }), library, settings, broadcast, setClip: (c) => { testClip = c; }, windowStopped: recoverWindow, saveForQuit: (ask) => { quitAnyway = false; const r = saveForQuit(ask); quitAnyway = false; return r; } });
  }
}

// 4.6: a .tablescape file double-clicked: Tablescape opens it (or, already running, gets it from the second start)
const tablescapeArg = (argv) => (argv || []).slice(1).find((a) => typeof a === 'string' && /\.tablescape$/i.test(a) && fs.existsSync(a)) || null;
let pendingImport = tablescapeArg(process.argv);
function offerImport(file) {
  if (!file) return;
  if (gm && !gm.isDestroyed() && !gm.webContents.isLoading()) gm.webContents.send('event', { kind: 'importFile', file });
  else pendingImport = file;
}
app.on('second-instance', (e, argv) => { if (gm) { showGm(gm); if (gm.isMinimized()) gm.restore(); gm.focus(); } offerImport(tablescapeArg(argv)); });
app.on('open-file', (e, file) => { e.preventDefault(); if (/\.tablescape$/i.test(file)) offerImport(file); }); // (macOS)
app.on('child-process-gone', (e, d) => { if (d.reason !== 'clean-exit') applog.log.error(`${d.type} process gone: ${d.reason} (${d.name || ''} exit code ${d.exitCode})`); if (d.type === 'GPU') graphicsReset(); });
// (4.0) the graphics process stopped (a driver reset, waking from sleep): Chromium starts another one, but everything
// the pages had drawn on canvases is gone, the fog too: the TV showed what it hides. Both pages are loaded again, the
// TV dark until then; all they show lives in this process
let resets = [];
function graphicsReset() {
  resets = resets.filter((t) => Date.now() - t < 60e3); if (resets.length >= 3) return; // (a card that fails again and again: no endless loading)
  resets.push(Date.now());
  const open = [player, gm].filter((w) => w && !w.isDestroyed());
  if (!open.length) return;
  for (const w of open) {
    if (w === player) w.webContents.executeJavaScript("document.documentElement.style.visibility = 'hidden'").catch(() => {});
    try { w.webContents.reload(); } catch (err) { applog.log.error('reload after the graphics reset failed', err); }
  }
  if (gm && !gm.isDestroyed()) gm.webContents.once('did-finish-load', () => setTimeout(() => sendEvent({ kind: 'toast', text: 'The graphics card was reset, so both screens were loaded again.', ms: 9000 }), 600));
}
app.on('browser-window-focus', () => library.thereForget()); // (Speed 4, WD5: the GM comes back from the Explorer: ask the disk anew)
app.on('window-all-closed', () => app.quit());
// J4 (open point): what waits to be saved (the campaign, settings held back while a slider moves) goes to the disk now:
// on quit, and when Windows shuts down or logs off (no before-quit then)
function saveEverythingNow() {
  const held = [sizeSaveT, remoteSaveT, spVol.saveT].some(Boolean);
  for (const t of [sizeSaveT, remoteSaveT, spVol.saveT]) clearTimeout(t);
  sizeSaveT = null; remoteSaveT = null; spVol.saveT = null;
  if (held) { try { saveSettings(); } catch (err) { applog.log.error('settings not saved', err); } }
  return store.flush();
}
// J1: a quit whose save fails asks first (Try again / Quit anyway) instead of losing the changes
// (bug hunt MA1, 30 Nov 2026: "Try again" only called the quit off. By then the GM window is closed, so Tablescape
// ran on without a window, could not be started a second time, and lost the changes when it was ended by hand. Now it
// tries again, and asks again for as long as the save fails; only "Quit anyway" gives the changes up)
let quitAnyway = false;
const askUnsavedQuit = () => dialog.showMessageBoxSync({ type: 'warning', buttons: ['Try again', 'Quit anyway'], defaultId: 0, cancelId: 0, noLink: true, title: 'Tablescape',
  message: "The campaign couldn't be saved", detail: `${saveWhy(store.lastError)[0].toUpperCase()}${saveWhy(store.lastError).slice(1)}. Quitting now loses the changes since the last save.` });
function saveForQuit(ask = askUnsavedQuit) {
  saveEverythingNow();
  while (!quitAnyway && store.cur && !store.close()) { if (ask() === 1) quitAnyway = true; }
  return !quitAnyway;
}
app.on('before-quit', () => {
  saveForQuit();
  clearInterval(previewTimer); if (Remote) Remote.stop(); applog.log.info('quit');
});
// Beta 3.3: the room lights go back to how they were before Tablescape (once, waiting at most 2.5 s), then the app ends
let lightsBack = false;
app.on('will-quit', () => PcLoad.stop());
app.on('will-quit', (e) => {
  if (!RoomLights) return;
  if (lightsBack || !RoomLights.wantsRestore()) { RoomLights.stop(); return; }
  e.preventDefault();
  lightsBack = true;
  Promise.race([RoomLights.restoreAll(true), new Promise((r) => setTimeout(r, 2500))]).catch(() => {}).finally(() => { RoomLights.stop(); app.quit(); });
});
// problems in the main process go into the log instead of stopping the app
process.on('uncaughtException', (err) => { applog.log.error('main', err); });
process.on('unhandledRejection', (err) => { applog.log.error('main (promise)', err); });
for (const k of ['error', 'warn']) {
  const orig = console[k].bind(console);
  console[k] = (...a) => { orig(...a); applog.log[k](...a); };
}
