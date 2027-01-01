// The GM's play screen: canvas, icon rail, tool popovers, radial menu,
// library drawer, map roster, live/prep frame and table controls.
//
// Positions on the map are map inches (see scene-view.js). Brush sizes and
// "cell size on the table" are physical inches on the TV.
'use strict';

const Play = (() => {
  const { h, iconEl, $, toast, openMenu, closeMenu, menuOpen, askText, Thumbs, clamp, round, dialog } = UI;
  const ts = window.ts;
  const D2R = Math.PI / 180;
  const SQ3 = Math.sqrt(3);

  let S = null; // latest state from main
  let view = null; // SceneView
  let below = null; // (Floors, first try) the floor below, under the open map (floors.js)
  let els = {};
  const ui = {
    tool: 'select', fogMode: 'reveal', fogShape: 'brush', brushIn: 2,
    gridMode: 'erase', gridShape: 'brush', gridIn: 2, gridSoft: 0, gridCard: null, gridLastTool: 'brush', // (11 Dec 2026: the grid painted on and off; Fit; the Look card; the brush's Softness, 0: a hard edge)
    folds: {}, // (review 14 Dec 2026, point 8: the fold whose card stands open beside each panel)
    selected: null, selFx: null, selFxs: [], selSpell: null, drawer: null, rosterCollapsed: false,
    align: null, expanded: null, viewChapterId: null, lastEditId: null,
    // effects tool
    fxMode: 'weather', emitter: 'glow', region: 'mist', light: 'torch', paintIn: 2, regionIds: {}, // (Beta 3.60: fxMode 'weather' is Scene, 'light' Lights, 'place' and 'paint' Elements)
    paintShape: 'box', // (Beta 3.41) how a painted effect is put down: brush, box, round; erase takes it away (Beta 3.60: a box first, as in Draw)
    // Beta 3.60: each effect remembers its own look (before, one look was shared: red for Smoke gave a red Portal).
    // ui.look (below) is the look of the effect in hand
    looks: (() => { try { const v = JSON.parse(localStorage.getItem('fxLooks') || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } })(), fxEl: { kind: 'region', id: 'mist' }, fxFly: false, // (YF14: each effect's look kept over a restart, as the next light's)
    fxOnMap: (() => { try { return localStorage.getItem('fxOnMap') !== '0'; } catch { return true; } })(), // (8 Dec 2026, fixes C 3) Scene → On this map: slid out beside the rail (out the first time), or in as a tab; kept
    fxFam: (() => { try { return localStorage.getItem('fxFam') || 'all'; } catch { return 'all'; } })(),
    // assets tool
    brush: null, assetMode: 'stamp', assetCells: 2, assetRot: 0, scatterIn: 3, scatterGap: 1.2, scatterTurn: true, scatterVary: 0.25, selAsset: null, selAssets: [],
    assetLook: { opacity: 1, dark: 0, shadow: false, flip: false, stretch: 1, hue: 0 }, // the next asset you stamp
    // Beta 3.21: the panel's two tabs (your library's pictures and animations | the living trees, bushes and mushrooms);
    // the Living tab's pick (kind, size or 'mixed', and how much bigger or smaller than that size's squares), its look,
    // and the next one it places (its size when mixed, and its turn: random, within what the kind allows)
    assetTab: (() => { try { return localStorage.getItem('assetTab') === 'living' ? 'living' : 'library'; } catch { return 'library'; } })(),
    living: { v: null, size: 'large', scale: 1 }, livingLook: { opacity: 1, dark: 0, hue: 0 }, livingNext: null,
    // spells tool
    spell: { name: 'Fireball', shape: 'sphere', size: 20, width: 5, skin: 'fire', mode: 'burst', squares: true, count: false, color: null, duration: null },
    spellAngle: 0, spellQuery: '', recent: [], aimFrom: null,
  };
  const LEAF_SOFT = 0.2; // (Sun through leaves: its Blur as Glinn approved it in the mock-up)
  Object.defineProperty(ui, 'look', { enumerable: false, get() { // the look of the next effect of the kind in hand
    const k = ui.fxMode === 'paint' ? `r:${ui.region}` : ui.fxMode === 'place' ? `e:${ui.emitter}` : 'light';
    return ui.looks[k] || (ui.looks[k] = { color: null, intensity: 1, density: 1, speed: 1, flicker: true, angle: null, variant: null, wave: null, size: 1, ...(k === 'r:leafsun' ? { blur: LEAF_SOFT } : {}) });
  } });
  try {
    const p = JSON.parse(localStorage.getItem('spellPrefs') || 'null');
    if (p && p.spell) Object.assign(ui.spell, p.spell);
    if (p && Array.isArray(p.recent)) ui.recent = p.recent.slice(0, 28);
    if (p && p.by && typeof p.by === 'object') ui.spellBy = p.by;
  } catch {}
  // (audit YJ3) the spell in hand is kept per game (spellBy, by the rules' id), and the recent list holds every game's
  // last ones (the wheel and the panel show only this game's); after a Cyberpunk RED evening D&D's Cast was empty
  const savePrefs = () => { try { if (S && S.settings) (ui.spellBy || (ui.spellBy = {}))[FXDATA.rulesOf(S.settings.rules).id] = { ...ui.spell }; localStorage.setItem('spellPrefs', JSON.stringify({ spell: ui.spell, recent: ui.recent, by: ui.spellBy || {} })); } catch {} };
  const cams = new Map();
  let refreshers = [];
  let popId = null;
  let enterAskAt = -1e9; // (YU15.1: when Enter last asked "Count rounds?")
  const enterSaid = new Set(); // (YI35.1: the tools whose "Enter finishes …" word was said in a fight)
  let Floats = null; // floating Toolbox panels (float-panels.js)
  let Net = null; // (6 Dec 2026) the Netrun panel (netrun-panel.js)
  let Hot = null; // the hotbar (hotbar.js)

  // =====================================================================
  // Commands
  // =====================================================================
  // N3 (open point): Undo and Redo first end a line of walls or a fog area being drawn (its walls may be what is undone)
  // UI audit VA6: what is dragged on the map is one undo step however long the hand rests (`held`: main.js, History.before)
  let gesture = false;
  const held = (p) => (gesture && p && p.coalesce ? { ...p, held: true } : p);
  function routePoint(type, p) {
    if (!view?.routeEdit || map()?.travel?.on || !p) return p;
    if (type === 'fx.many' || type === 'layer.many') return !p.patches ? p : { ...p, patches: p.patches.map((q) => routePoint(type.split('.')[0] + '.update', q)) };
    if (type === 'fx.sign' && p.q) {
      const a = routePoint('fx.add', { x: p.q[0], y: p.q[1] });
      return { ...p, q: p.q.map((n, i) => n + (i % 2 ? a.y - p.q[1] : a.x - p.q[0])) };
    }
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return p;
    if (type === 'layer.add' || type === 'layer.update') {
      const l = type === 'layer.add' ? p : layer(p.id);
      if (!l || l.role !== 'asset' || Travel.rides(l)) return p;
    } else if (type === 'fx.add' || type === 'fx.update' || type === 'fx.fixture') {
      if (!Travel.fxGround(type === 'fx.update' ? { ...fxOf(p.id), ...p } : p)) return p;
    } else return p;
    const { box: b, rep } = view.spawnGeo();
    if (!b) return p;
    return { ...p, x: rep[0] ? Travel.near(p.x, b.x + b.w / 2, b.w) : p.x, y: rep[1] ? Travel.near(p.y, b.y + b.h / 2, b.h) : p.y };
  }
  let route = null, routeGesture = null, spawnCancel = null;
  const unavailable = () => !!(route || map()?.travel?.on);
  const heldBack = (type) => unavailable() && type !== 'fog.bake' && /^(fog|wall|walls|vision|door)\./.test(type); // (fog.bake is the app's own: old fog folded into one picture, the same fog)
  const routeWarning = () => (route || Travel.moving(map().travel) ? refuse('Fog, walls, doors and vision are unavailable during travel.', { ms: 2400 }) : refuse('Fog, walls, doors and vision rest on a map that has travelled. Reset in Travel brings them back.', { ms: 5000 }));
  function routePayload(type, p) {
    const t = view.trv, b = t && view.bgBox();
    if (!b) return p;
    const tile = { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h,
      dx: t.ax === 0 || t.cross ? b.w : 0, dy: t.ax === 1 || t.cross ? b.h : 0,
      ground: t.P.map((n, i) => n - t.B[i] * t.g) };
    const out = { ...p, gs: t.s.slice(), tile, soft: false };
    if (type === 'fx.cut') return out;
    const target = fxOf(p.id);
    const picture = Travel.inBox(target || { kind: 'region', preset: p.preset });
    const pt = p.pts || [p.x, p.y];
    if (!routeGesture || routeGesture.sid !== p.sid || routeGesture.map !== map().id) {
      const q = target && Travel.refOf(target);
      const offset = tile.ground.map((n, i) => {
        const len = i ? tile.dy : tile.dx;
        const mid = q ? q[i] : i ? b.y + b.h / 2 : b.x + b.w / 2;
        return len ? Travel.near(pt[i] + n, mid, len) - pt[i] : n;
      });
      routeGesture = { sid: p.sid, map: map().id, offset, part: 0 };
    }
    if (picture) {
      out.part = routeGesture.part++;
      out.tail = routeGesture.tail;
      if (p.pts) routeGesture.tail = p.pts.slice(-2);
    } else {
      const d = routeGesture.offset;
      if (p.pts) out.pts = p.pts.map((v, i) => v + d[i % 2]);
      if (Number.isFinite(p.x)) { out.x += d[0]; out.y += d[1]; }
    }
    return out;
  }
  const cmd = (type, payload) => {
    payload = routePoint(type, payload);
    if (heldBack(type)) { routeWarning(); return Promise.resolve({ ok: false }); }
    if (type === 'history.undo' || type === 'history.redo') { endDrafts(); if (liveView && liveView.t) finishView(true); } if ((type === 'fog.op' || type === 'fog.stroke') && payload) payload = fogKeepOff(payload); if ((type === 'fx.stroke' || type === 'fx.shape' || type === 'fx.cut') && payload && view) { payload = routePayload(type, payload); } /* (travel maps, 17 Dec 2026: the picture's own painted effects go into its frame, mapstate travelGs) */ return ts.cmd(type, held(payload)).then(crashSaid(type)); };
  // YT12: a command that broke inside says so (once per kind a minute) instead of doing nothing; Report opens the Guide's problem tab
  const crashAt = new Map();
  const crashSaid = (type) => (r) => {
    if (r && r.crashed && Date.now() - (crashAt.get(type) || 0) > 60000) { crashAt.set(type, Date.now()); toast(`That did not work: ${String(r.error || 'an error').slice(0, 80)}`, { kind: 'error', action: { label: 'Report', run: () => Guide.open('problem') } }); }
    return r;
  };
  // YE2: a reveal on a live map whose fog is off never switches the fog on (that covered the rest of the table in one
  // frame); it is kept for later and a note offers the fog. Cover still switches it on.
  let fogOffSaid = 0;
  function fogKeepOff(p) {
    const m = S && S.map;
    if (p.mode === 'cover' || !m || m.fog.enabled || !isLive()) return p;
    if (performance.now() - fogOffSaid > 4000) { fogOffSaid = performance.now(); toast('Fog is off', { ms: 4000, action: { label: 'Fog on', run: () => cmd('fog.enabled', { enabled: true }) } }); }
    return { ...p, keepOff: true };
  }
  // UI audit VA1: the click that closes a wheel, a menu, "Open the door?", the condition picker or a pad's sheet does
  // nothing else on the map. Noted here (window, capture: before any of them closes itself), read by the map's own press.
  const CLOSES = '#radial, #menu.on, .door-ask, #cond-pick, #tok-grid, .pad-sheet, .snap-pop';
  let closingPress = null; let closedAt = 0; let lastPress = null;
  let mouseAt = null; // (UI audit VH1: where the mouse is, for "Esc closes the panel under the mouse")
  window.addEventListener('mousemove', (e) => { mouseAt = { x: e.clientX, y: e.clientY }; }, true);
  window.addEventListener('pointerdown', (e) => { lastPress = { x: e.clientX, y: e.clientY, t: performance.now() }; closingPress = e.button === 0 && (document.querySelector(CLOSES) || (strayPick() && !trPick)) ? e : null; }, true);
  function endDrafts() { try { if (Walls) Walls.endChain(); } catch { /* (not made yet) */ } cancelArea(); try { OS.cancel(); } catch { /* (not made yet) */ } } // (bug hunt DR5, 30 Nov 2026: nor a shape half drawn in Draw: its corners could land on the other map)
  // rAF-throttled sender for continuous input (drags, sliders); latest value per key wins.
  const pending = new Map();
  let frameQueued = false;
  function send(key, type, payload) {
    payload = routePoint(type, payload);
    if (heldBack(type)) return;
    pending.set(key, [type, held({ coalesce: key, ...payload, soft: true })]); // (D5: a payload may name the undo step it joins) // (soft: the hand is on it. Speed 5, WE1: main sends only what moved, see softLive there)
    if (frameQueued) return;
    frameQueued = true;
    requestAnimationFrame(() => {
      frameQueued = false;
      const batch = [...pending.values()];
      pending.clear();
      for (const [t, p] of batch) ts.cmd(t, p);
    });
  }
  // settings changed while dragging: at most one message per frame
  let setQueue = null;
  function sendSettings(patch) {
    if (setQueue) { Object.assign(setQueue, patch); return; }
    setQueue = { ...patch };
    requestAnimationFrame(() => { const p = setQueue; setQueue = null; ts.settings(p); });
  }
  // Destructive map edits get an undo toast instead of a confirmation.
  async function undoable(type, payload, label) {
    const r = await cmd(type, payload);
    if (r && r.ok) toast(label || r.label || 'Done', { undo: () => cmd('history.undo', { mapId: r.mapId, step: r.step }) }); // (N1: the map it was done on, also after a switch)
    return r;
  }
  async function structural(type, payload) {
    const r = await cmd(type, payload);
    if (r && r.ok && r.undo) toast(r.label, { undo: () => cmd(r.undo.type, r.undo.payload) });
    else if (r && !r.ok && r.error) toast(r.error, { kind: 'error' });
    return r;
  }
  let lastPreview = ''; // the latest picture of the TV (also behind the round placer)
  let settingsTimer = null;
  const settingsLater = (patch) => { clearTimeout(settingsTimer); settingsTimer = setTimeout(() => ts.settings(patch), 120); };

  const map = () => (S ? S.map : null);
  const layer = (id) => (map() ? map().layers.find((l) => l.id === id) : null);
  const fxOf = (id) => (map() && id ? map().fx.find((f) => f.id === id) : null);
  const spellOf = (id) => (map() && id ? map().spells.find((s) => s.id === id) : null);
  const grid = () => map().grid;
  const zoom = () => (map() ? map().view.zoom : 1);
  const tableIn = () => ({ w: view.W / view.ppi, h: view.H / view.ppi });
  const chapters = () => (S && S.campaign ? S.campaign.chapters : []);
  const chapterOfMap = (id) => chapters().find((c) => c.maps.some((m) => m.id === id)) || null;
  const allMaps = () => chapters().flatMap((c) => c.maps);
  const viewChapter = () => chapters().find((c) => c.id === ui.viewChapterId) || chapterOfMap(S.editMapId) || chapters()[0] || null;
  const isLive = () => S && S.editMapId && S.table.liveMapId === S.editMapId;
  // (Beta 3.11) the map being edited is a world or regional map that lies on the TV right now
  // 2.2: a chapter's Ready lists (Tokens, Talk): the tokens and portraits the GM wants at hand there
  // (YK5: built twice: Conversation and Handouts follow the chapter on the TV first, the rest the map being edited)
  const readyFor = (chapterFn) => { const Ready = {
    chapter: chapterFn,
    list: (kind) => { const ch = Ready.chapter(); return (ch && ch.ready && ch.ready[kind]) || []; },
    // Prototype 26: one list per chapter for anything from the library, kept by kind
    KINDS: ['tokens', 'portraits', 'handouts', 'other'],
    kindOf: (cat) => (['tokens', 'portraits', 'handouts'].includes(cat) ? cat : 'other'),
    all: () => Ready.KINDS.flatMap((k) => Ready.list(k)),
    kindWith: (path) => Ready.KINDS.find((k) => Ready.list(k).some((x) => x.path === path)) || null,
    async set(kind, items, msg) {
      const ch = Ready.chapter();
      if (!ch) return null;
      const r = await cmd('ready.set', { chapterId: ch.id, kind, items: items.map((x) => ({ path: x.path })) });
      if (r && r.ok && msg) toast(msg, { ms: 3500, undo: () => cmd(r.undo.type, r.undo.payload) });
      return r;
    },
    add(kind, items) {
      const cur = Ready.list(kind);
      const more = items.filter((x) => x && x.path && !cur.some((y) => y.path === x.path));
      if (!more.length) { toast('Already on the Ready list', { ms: 2000 }); return null; }
      const what = more.length === 1 ? more[0].name : `${more.length} ${kind}`;
      return Ready.set(kind, [...cur, ...more], `${what} ready for ${Ready.chapter().name}${{ tokens: ' (Tokens)', handouts: ' (Handouts)', portraits: ' (Conversation)' }[kind] || ''}`);
    },
    remove(kind, path) { const cur = Ready.list(kind); const it = cur.find((x) => x.path === path); return Ready.set(kind, cur.filter((x) => x.path !== path), it ? `${it.name} taken off the Ready list` : null); },
    clear(kind) { return Ready.set(kind, [], `Ready ${Ready.KINDS.includes(kind) && kind !== 'other' ? kind : 'list'} of ${Ready.chapter().name} cleared`); }, // (audit YK14: it names what was cleared)
    // a row that takes tokens or portraits dragged from the library
    drop(el, kind) {
      el.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('application/x-ts-asset')) { e.preventDefault(); e.stopPropagation(); el.classList.add('drop-ok'); } });
      el.addEventListener('dragleave', () => el.classList.remove('drop-ok'));
      el.addEventListener('drop', (e) => {
        el.classList.remove('drop-ok');
        let a = null;
        try { a = JSON.parse(e.dataTransfer.getData('application/x-ts-asset') || 'null'); } catch {}
        if (!a || !a.path) return;
        e.preventDefault(); e.stopPropagation();
        Ready.add(kind, [{ path: a.path, name: a.name }]);
      });
      return el;
    },
  }; return Ready; };
  const Ready = readyFor(() => chapterOfMap(S && S.editMapId) || viewChapter());
  const ShowReady = readyFor(() => (S && S.table && S.table.open && S.table.liveMapId ? chapterOfMap(S.table.liveMapId) : null) || Ready.chapter());
  const tokenLight = (id) => (map() ? map().fx.find((f) => f.kind === 'light' && f.attachTo === id) : null);
  const uid = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  // The view we just asked for, until main confirms it (keeps wheel zoom smooth).
  let pv = null;
  const curView = () => (pv && performance.now() - pv.t < 400 ? pv.v : map().view);
  // 4.4: while the map moves, your screen takes the new place at once and the TV gets only the place (live); when
  // the move rests a moment (or the drag ends) the whole state follows once
  let liveView = null;
  // hold: a drag still in progress (4.5): it only settles when the button is let go, not when the hand rests
  // 4.8: while the map moves, this screen holds still (its effects, animated assets and videos) and nothing new is
  // loaded in the background (animations prepared, thumbnails, the floating panels' refreshes); main skips the TV preview
  function startMove() {
    if (window.__tsMoving) return;
    window.__tsMoving = true;
    if (view) view.holdStill(true);
  }
  function endMove() {
    if (!window.__tsMoving) return;
    window.__tsMoving = false;
    if (view) view.holdStill(false);
    if (typeof AnimBaker === 'object' && AnimBaker.kick) AnimBaker.kick();
  }
  // stack: the table's frame is moved, so every floor of the stack moves with it (16 Dec 2026); the Map tool places this floor alone
  function sendView(key, v, hold = false, stack = false) {
    startMove();
    pv = { v: { ...curView(), ...v }, t: performance.now() };
    if (view && S && S.map) { view.setViewLive(pv.v); if (below && below.on) below.follow(curView(), view.cam, stack); } // (Floors: the floor below moves with it)
    if (!stack) floorAdjust(true); // (Floors: this floor alone moved or sized: the floor below at full size, to line them up)
    send(key, 'view.update', { ...v, live: true, hold: hold || undefined, pan: hold || undefined, stack: stack || undefined }); // (YT5: a drag of the map is no undo step; the Map tool's scaling still is)
    if (liveView) clearTimeout(liveView.t);
    liveView = { key, pan: hold, stack, mapId: S && S.editMapId, v: pv.v, t: hold ? 0 : setTimeout(finishView, 250) };
  }
  // (audit 25 Dec 2026) now: Undo or Redo pressed before the zoom had settled: it settles first, so that they come after it
  // (it was sent a moment after the Undo: the zoom came back and Redo was empty). And it is of the map it was made on: with
  // another map opened within that moment, that one got a step that did nothing
  function finishView(now) {
    endMove();
    floorAdjust(false);
    if (!liveView) return;
    clearTimeout(liveView.t);
    const { key, pan, stack, mapId, v } = liveView; liveView = null;
    const p = { mapId: mapId || undefined, x: v.x, y: v.y, zoom: v.zoom, live: false, pan: pan || undefined, stack: stack || undefined };
    if (now === true) { pending.delete(key); pv = null; ts.cmd('view.update', { coalesce: key, ...p }); return; }
    send(key, 'view.update', p);
  }

  // =====================================================================
  // Build
  // =====================================================================
  // Undo and redo on top; two groups: building the map (prep) and playing on it (at the table); library, campaigns, table and keys below.
  // Prototype 5: with one of these in hand the map shows whole, lit and with its effects, also beyond the TV's edge
  const WIDE_TOOLS = ['oldschool', 'map', 'fx', 'asset', 'walls'];
  const wideFor = (t) => WIDE_TOOLS.includes(t) && !(S && S.settings && S.settings.buildWide === false);
  const RAIL = [
    { group: 'history' },
    { group: 'build', title: 'Build', fold: true, items: [
      { id: 'oldschool', icon: 'pencil', label: 'Draw', key: 'Y', tool: true, pop: true, tip: 'Draw this map: rooms, caves, walls and doors' }, // (Beta 3.22: only on Oldschool maps)
      { id: 'map', icon: 'map-2', label: 'Map', key: 'M', tool: true, pop: true, tip: 'Move and scale the map; its brightness, contrast and colours' },
      { id: 'grid', icon: 'grid-4x4', label: 'Grid', tool: true, pop: true, tip: 'The grid: its look, where it shows, its size (Shift + G; G shows or hides it)' },
      { id: 'fx', icon: 'tool-fx', label: 'Effects', key: 'E', tool: true, pop: true, tip: 'Lights, mist, water, fire, darkness and weather' },
      { id: 'asset', icon: 'trees', label: 'Assets', key: 'S', tool: true, pop: true, tip: 'Trees, rocks, furniture: stamp or scatter them on the map' },
      { id: 'walls', icon: 'wall', label: 'Walls', key: 'W', tool: true, pop: true, tip: 'Walls and doors: they stop light and line of sight' },
      { id: 'layers', icon: 'stack-2', label: 'Layers', key: 'K', pop: true, tip: 'Everything placed on this map' },
      { id: 'sound', icon: 'tool-ambience', label: 'Ambience', pop: true, tip: 'Chapter ambience, map sounds and fight music' }] }, // (Prototype 14: Map notes moved to the Toolbox)
    // 4.5: the Toolbox on its own between Build and Play (and the panels pinned from it); 4.5.1: without a heading
    { group: 'extra', items: [
      { id: 'toolbox', icon: 'briefcase', label: 'Toolbox', key: 'Q', pop: true, tip: 'Map tools and panels: pointer, sketch, marks, initiative, sounds, screen effects and more' }] },
    { group: 'play', title: 'Play', items: [
      { id: 'select', icon: 'pointer', label: 'Select', key: 'V', tool: true, get tip() { return `Select and move tokens, ${FXDATA.areaWord()} and lights`; } }, // (5 Dec 2026, the review: the ruleset's words)
      { id: 'token', icon: 'tool-tokens', label: 'Tokens', key: 'N', tool: true, pop: true, tip: 'Drop NPCs with a click' },
      // (8 Dec 2026, Glinn) below Tokens; under Cyberpunk RED it is Tactical: the areas and every piece of the map
      { id: 'spell', get icon() { return spellToolIcon(); }, get label() { return spellToolName(); }, key: 'A', tool: true, pop: true, get tip() { return rules().tactical ? rules().tactical.tip : rules().areas.tip; } },
      { id: 'fog', icon: 'cloud-fog', label: 'Fog', key: 'R / C', tool: true, pop: true, tip: 'Reveal (R) or cover (C) with fog' },
      { id: 'party', icon: 'users-group', label: 'Party marker', short: 'Party', key: 'U', tool: true, pop: true, get tip() { return `The party marker: where it is, its light and ${dvSwitch() ? 'whether it sees in the dark' : 'darkvision'}`; } }, // Third Builder (third-small-labels): H3; Third Builder (third-marks-tool): back to Party (Marker is no tool's name any more, but Marks is close)
      { id: 'talk', icon: 'messages', label: 'Conversation', short: 'Converse', key: 'O', pop: true, tip: 'NPC portraits rise out of a band on the table' },
      { id: 'handouts', pin: 'handouts', icon: 'script', label: 'Handouts', key: 'Shift O', tip: 'Letters, maps and pictures shown big on the table, and the Party bag' }] }, // (YK25: beside Conversation, one click away)
    'spacer',
    { group: 'end', items: [{ id: 'library', icon: 'photo', label: 'Library', key: 'L', tip: 'Maps, tokens, overlays and sounds' },
      { id: 'home', icon: 'home', label: 'Home', tip: 'The home screen: players, table check' }, { id: 'table', icon: 'settings', label: 'Settings', tip: 'Settings' }, // (Glinn, 6 Dec 2026: the map screen's Settings opens the campaign's)
      { id: 'help', icon: 'tool-guide', label: 'Guide', key: '?', tip: 'First evening, keys, what\'s new, report a problem' }] },
  ];
  const BUILD = new Set(['oldschool', 'map', 'asset', 'fx', 'walls', 'grid', 'layers', 'sound']);
  // Beta 3.2: the Build tools stay open unless you fold them; folded, they stay folded (on every map, also after a
  // restart) until you open them again. (Before, they folded by themselves while the map was on the table.)
  let buildFold = false;
  try { buildFold = localStorage.getItem('buildFolded') === '1'; } catch {}
  const buildFolded = () => !!(S && S.map) && buildFold;
  function toggleBuild() {
    buildFold = !buildFold;
    try { localStorage.setItem('buildFolded', buildFold ? '1' : '0'); } catch {}
    renderRail();
  }
  // the rail buttons get as tall as the screen allows (50 px down to 28 px, icons only), so everything fits without scrolling
  let fitT = 0;
  function fitRail() {
    cancelAnimationFrame(fitT);
    fitT = requestAnimationFrame(() => {
      const rail = els.rail;
      if (!rail || !rail.isConnected || !rail.clientHeight) return;
      const btns = [...rail.querySelectorAll('.rail-btn:not(.small)')].filter((b) => b.offsetParent);
      if (!btns.length) return;
      const cur = btns[0].getBoundingClientRect().height;
      const grow = rail.querySelector('.grow');
      const spare = (grow ? grow.getBoundingClientRect().height : 0) - (rail.scrollHeight - rail.clientHeight) - 10;
      const hh = Math.max(28, Math.min(50, Math.floor(cur + spare / btns.length)));
      const dense = hh < 34 ? '3' : hh < 38 ? '2' : hh < 45 ? '1' : ''; // 3: icons only (their names show as tips)
      if (rail.dataset.dense !== dense) rail.dataset.dense = dense;
      if (Math.abs(hh - cur) >= 1) rail.style.setProperty('--rail-btn-h', `${hh}px`);
    });
  }
  window.addEventListener('resize', () => fitRail());
  // UI audit VL6: a panel with side tabs (its scrollbar is hidden) and the rail show when they go on below: the class
  // "more" fades their lower edge (styles.css). Looked at again after a scroll, a resize and when the panel's content changes.
  function markMore() {
    for (const el of [els.rail, els.pop && els.pop.querySelector(':scope > .pop-body'), els.pop && els.pop.querySelector('.fx-gal')]) { // (YF28: and Elements' gallery)
      if (!el) continue;
      const more = el.scrollHeight - el.scrollTop - el.clientHeight > 6;
      if (el.classList.contains('more') !== more) el.classList.toggle('more', more);
      const foot = more && el.classList.contains('pop-body') ? el.querySelector(':scope > .stack > .os-status') : null; // (YF28: a foot that stays in reach: the fade lies above it)
      const fh = foot ? `${Math.max(0, Math.round(el.getBoundingClientRect().bottom - foot.getBoundingClientRect().top))}px` : '';
      if (el.style.getPropertyValue('--more-foot') !== fh) { if (fh) el.style.setProperty('--more-foot', fh); else el.style.removeProperty('--more-foot'); }
    }
  }
  let moreT = 0;
  const moreSoon = () => { cancelAnimationFrame(moreT); moreT = requestAnimationFrame(markMore); };
  document.addEventListener('scroll', moreSoon, true);
  window.addEventListener('resize', moreSoon);
  function railBtn(it, small) {
    const b = h('button', {
      class: `rail-btn ${small ? 'small' : ''} ${it.cls || ''}`, dataset: { id: it.id }, 'data-tip': it.tip, 'data-key': it.key || null, 'aria-label': it.label,
      onclick: (e) => railClick(it, e.currentTarget),
    }, iconEl(it.icon), small ? null : h('span', { class: 'rail-label' }, it.short || it.label)); // (the narrow rail shows the short name)
    return HOT_RAIL(it) && railItem(it.id) ? Hotbar.offer(b, toolHot(it.id, it.label, it.icon)) : b; // Prototype 24: a tool on the hotbar
  }
  const railButton = (id) => {
    const b = els.rail.querySelector(`.rail-btn[data-id="${id}"]`);
    if (b && b.offsetParent) return b;
    if (BUILD.has(id)) return els.rail.querySelector('.rail-btn[data-id="build"]') || b;
    return els.rail.querySelector('.rail-btn[data-id="toolbox"]'); // Point and Draw live in the Toolbox
  };

  function mount(root) {
    const rail = h('nav', { id: 'rail', 'aria-label': 'Tools' });
    window.addEventListener('ts-panels', () => { if (els.rail) renderRail(); }); // (YQ11: Settings and Guide lit while open)
    for (const g of RAIL) {
      if (g === 'spacer') { rail.append(h('div', { class: 'grow' })); continue; }
      if (g.group === 'history') {
        rail.append(h('div', { class: 'rail-history' },
          railBtn({ id: 'undo', icon: 'arrow-back-up', label: 'Undo', key: 'Ctrl Z', tip: 'Undo' }, true),
          railBtn({ id: 'redo', icon: 'arrow-forward-up', label: 'Redo', key: 'Ctrl Y', tip: 'Redo' }, true)));
        continue;
      }
      const box = h('div', { class: `rail-group g-${g.group}`, dataset: { group: g.group } });
      if (g.title) {
        // Build: the arrow folds it into one button (that button opens it again)
        box.append(g.fold
          ? h('div', { class: 'rail-head rail-head-fold' },
            h('button', { class: 'rail-fold-btn', 'aria-label': `${g.title}: fold`, onclick: (e) => { e.currentTarget.blur(); toggleBuild(); } }, h('span', {}, g.title), iconEl('chevron-up')))
          : h('div', { class: 'rail-head' }, h('span', {}, g.title)));
      }
      if (g.fold) box.append(railBtn({ id: 'build', icon: 'tools', label: 'Build', cls: 'rail-fold', tip: 'Build tools: Map, Effects, Assets, Walls, Layers' }));
      for (const it of g.items) box.append(railBtn(it));
      if (g.group === 'extra') box.append(h('div', { class: 'rail-pins' })); // 4.3: panels pinned from the Toolbox (4.5: under it)
      if (g.small) box.append(h('div', { class: 'rail-small' }, ...g.small.map((it) => railBtn(it, true))));
      rail.append(box);
    }
    const stage = h('div', { id: 'stage' },
      h('div', { id: 'viewport' }),
      h('div', { id: 'frame' }, h('span', { class: 'frame-tab', 'data-tip': 'Drag: the TV shows another part of the map', onpointerdown: (e) => grabFrame(e) }, iconEl('arrows-move'), h('span', { class: 'frame-label' }))),
      h('div', { id: 'empty' }),
      h('div', { id: 'topbar' }),
      h('div', { id: 'toolhint', role: 'status' }), // Prototype 25
      h('div', { id: 'table-ctl' }),
      h('div', { id: 'token-card' }),
      h('div', { id: 'pop', role: 'dialog' }),
      h('aside', { id: 'drawer', 'aria-label': 'Library' }),
      h('div', { id: 'roster' }));
    root.append(rail, stage);
    if (Search) stage.append(Search.el); // (I3: the command search, always at the top)
    els = {
      root, rail, stage, viewport: $('#viewport', stage), frame: $('#frame', stage), empty: $('#empty', stage),
      topbar: $('#topbar', stage), hint: $('#toolhint', stage), tctl: $('#table-ctl', stage), card: $('#token-card', stage),
      pop: $('#pop', stage), drawer: $('#drawer', stage), roster: $('#roster', stage),
    };
    new MutationObserver(moreSoon).observe(els.pop, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'hidden', 'class', 'style'] }); // (UI audit VL6)
    new MutationObserver(moreSoon).observe(els.rail, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-dense', 'class', 'style'] });
    // the "Preparing animations" pill (top centre) moves down below the top bar while that shows
    const topbarEdge = () => { const r = els.topbar.getBoundingClientRect(); document.documentElement.style.setProperty('--topbar-bottom', `${r.height ? Math.round(r.bottom) : 0}px`); };
    new ResizeObserver(topbarEdge).observe(els.topbar);
    { const ro = new ResizeObserver(() => clearOfPop()); ro.observe(els.topbar); ro.observe(els.hint); window.addEventListener('resize', () => clearOfPop()); } // (UI audit VH2)
    window.addEventListener('resize', topbarEdge);
    below = new FloorBelow.Stack(els.viewport);
    els.live = h('div', { class: 'fl-live' }); els.viewport.append(els.live); // (Floors: the open map's own wrapper, for the zoom between floors)
    view = new SceneView(els.live, { gm: true });
    view.on('render', () => { below.camera(view.cam, floorOrigin()); if (below.on) below.follow(curView(), view.cam); FloorBelow.hole(view, floorHoled()); }); // (Floors)
    view.on('render', () => { placeFrame(); placeCard(); updateBrushCursor(); Trig.drawMarks(); });
    // (Speed 8, WH5: once a frame. It ran for every picture that failed to load: a map with fifty missing files
    // rebuilt the map bar and the open panel fifty times)
    let brokenRaf = 0;
    view.on('broken', () => { if (brokenRaf) return; brokenRaf = requestAnimationFrame(() => { brokenRaf = 0; renderRoster(true); refreshPop(); renderEmpty(); checkMissingSoon(); }); }); // (YC7: and the card of a missing picture)
    view.on('render', () => updateAssetGhost());
    view.on('render', () => { OS.redraw(); if (fxPoly) fxPolyDraw(fxPoly, fxPoly.at); }); // (Beta 3.22) the Draw tool's preview follows the view (11 Dec 2026: and a Shape of Paint effect)
    view.on('render', () => { const hud = $('.tc-hud', els.tctl); if (hud && S) Tools.renderHud(hud); });
    // a new background is fitted to the table once, then stays put; with a grid (in its name or printed on it)
    // it arrives at real size instead: one square, one inch on the table
    view.on('pin', (p) => pinBackground(p));
    view.on('trArrow', (e) => travelArrowMenu(e)); // (17 Dec 2026, travel maps: a token left behind)
    try { ui.rosterCollapsed = localStorage.getItem('rosterCollapsed') === '1'; } catch {}
    new ResizeObserver(() => { placePop(true); placeCards(); }).observe(els.pop); // (YS1: it glides when it grows; review 14 Dec, second walkthrough: the cards beside it keep their rule)
    window.addEventListener('resize', () => placeCards());
    bindViewport();
    Bench.setStart(() => view.animMeasureStart());
    Bench.setInfo(() => ({ anim: view.animInfo(), motion: view.animMeasureStop() }));
    bindKeys();
    bindDrops();
    bindShowEnd();
    ts.onFog((d) => { SceneView.fogDelta(d, [view, ...(below ? below.views() : [])]); if (below) below.fogOf(d.mapId); if (S && S.map && d.mapId === S.map.id) maybeBakeFog(S.map); });
    ts.onPing((p) => { if (S && p.mapId === S.editMapId) view.ping(p); });
    addEventListener('blur', () => Tools.spotOff());
    ts.onEvent((e) => {
      if (e.kind === 'strike' && S && (!e.mapId || e.mapId === S.editMapId)) view.strike(e.seed);
      if (e.kind === 'library' && assetLibAt) { assetLibAt = 0; if (popId === 'asset') loadAssetLib(); } // (YR18: the Library changed: Assets at once)
    });
    ts.onFps((r) => {
      const n = typeof r === 'number' ? r : r && r.fps;
      if (!Number.isFinite(n)) return;
      if (r.status && r.mapId && S && r.mapId !== S.table.liveMapId) return;
      if (ui.fpsAsk && S && (!S.settings.fpsWatch || (S.settings.autoLower && ui.fpsAsk.k !== 'potato') || ui.fpsAsk.mapId !== S.table.liveMapId || (nextStep(S.settings.liveQuality) || {}).k !== ui.fpsAsk.k)) { // (done by hand meanwhile)
        const box = $('.fps-ask', els.stage);
        if (box) box.remove();
        ui.fpsAsk = null;
      }
      const idle = r.status === 'idle';
      const hidden = r.status === 'hidden' || r.status === 'reset';
      const el = $('.tc-fps', els.tctl);
      if (el) {
        el.textContent = hidden ? '—' : idle ? 'Idle' : `${n} fps`;
        el.classList.toggle('slow', !hidden && !idle && n < slowBelow(r.quality));
      }
      ui.tableFps = n;
      if (Date.now() - (ui.fpsSimAt || 0) < 15000) return; // the self-test is simulating the TV's frame rate
      if (hidden || idle || (r.quality && S && r.quality !== S.settings.liveQuality)) { fpsLog.length = 0; return; }
      fpsWatch(n, r.hitches || 0, r.heavy || null);
    });
    ts.onPreview((url) => {
      lastPreview = url;
      if (lookUntil > Date.now()) $('.tc-shot', els.tctl)?.classList.remove('asleep');
      const img = $('#tc-preview', els.tctl); if (img) img.src = url;
      const rp = $('#pop .rp-img'); if (rp) rp.src = url;
      const big = $('.fp[data-id="preview"] .big-preview'); if (big) big.src = url;
      if (typeof TalkStage === 'object') TalkStage.preview(url); // (Second Builder: the small TV in Conversation)
    });
    setTool('select');
  }

  // =====================================================================
  // FPS watch: when the TV stutters for a while, offer lighter effects for that map
  // =====================================================================
  const hz = () => (S && S.view && S.view.hz) || 60;
  // The scene clock can alternate refresh intervals to meet the cap.
  const slowBelow = (q) => Math.round(Math.min(hz(), S?.settings?.tvFps || (q === 'low' ? 30 : 60)) * 0.85);
  // (24 Dec 2026) the living effects' programs are built ahead, from the home screen on (Living.warm): a map with water on it
  // that is opened meanwhile waits only for what is left. Not where neither screen draws them
  let warmT = 0;
  const warmLiving = () => { if (!warmT && S) warmT = setTimeout(() => { if (S && !(view && view.lcv) && typeof Living === 'object' && !(S.settings.tvDetail <= 0 && S.settings.dmDetail <= 0)) Living.warm(); }, 1000); };
  // (24 Dec 2026, Glinn) a TV with far more dots than 1080p: there the effects at half the resolution come first, measured
  // 3 to 4 times the pictures at 100 %; on the light versions they gain next to nothing, the screen's own dots cost most
  const bigTv = () => !!(S && S.view && S.view.world && S.view.world.w * (S.view.dpr || 1) > 2600);
  const resFirst = (q) => q === 'high' && bigTv() && S.settings.tvDetail >= 75 && (!S.settings.fxRes || S.settings.fxRes > 50);
  // What goes down next when the TV stutters (Glinn 26 Dec 2026): the GM screen first, as both share the graphics card, and
  // in turns, so neither screen turns ugly while the other is at its best. All of it keeps moving until Potato PC, the last
  // step, for both screens. null: nothing is left
  function nextStep(q) {
    const x = S.settings; const calm = (m) => m === 'still' || m === 'light';
    const gm = (n) => ({ k: `gm${n}`, gm: n, set: { basePreset: 'Custom', dmDetail: n, gmFx: x.gmFx === 'still' ? 'still' : 'light', gmAnim: x.gmAnim === 'still' ? 'still' : 'light' } }); // (what stands still by hand stays so)
    if (x.dmDetail > 50 || (x.dmDetail > 0 && !(calm(x.gmFx) && calm(x.gmAnim)))) return gm(Math.min(50, x.dmDetail));
    if (x.tvDetail >= 0 && resFirst(q)) return { k: 'res', set: { fxRes: 50 } };
    if (x.tvDetail > 0 && q === 'high') return { k: 'medium', level: 'medium' };
    if (x.dmDetail > 25) return gm(25);
    if (x.tvDetail > 0 && q === 'medium') return { k: 'low', level: 'low' };
    return x.tvDetail >= 0 ? { k: 'potato', set: { basePreset: 'Custom', tvDetail: -25, dmDetail: -25 } } : null;
  }
  const fpsLog = []; // the last reports: { fps, hitches, t }
  const fpsSnooze = new Set(); // maps the GM said "Not now" for (this session)
  function fpsWatch(fps, hitches, heavy) {
    ui.fpsHeavy = heavy;
    // only reports while it watches count (turning the watch on starts afresh)
    if (!S || !S.table.open || S.table.blackout || !S.table.liveMapId || !S.settings || S.table.loading || S.table.title || S.settings.measuringPerformance || S.settings.fpsWatch === false) { fpsLog.length = 0; return; }
    const id = S.table.liveMapId;
    const q = S.settings.liveQuality || 'high';
    const config = [S.settings.autoLower, S.settings.dmDetail, S.settings.gmFx, S.settings.gmAnim, S.settings.particles, S.settings.fxRes, S.settings.treeShade, S.settings.fxLight, S.settings.fxSteps, S.settings.backdrop, S.settings.mapRest].join('|');
    if (fpsLog.length && (fpsLog[0].config !== config || fpsLog[0].id !== id || fpsLog[0].q !== q || fpsLog[0].cap !== S.settings.tvFps)) fpsLog.length = 0;
    fpsLog.push({ fps, hitches, t: Date.now(), id, q, config, cap: S.settings.tvFps });
    while (fpsLog.length > 6) fpsLog.shift();
    if (fpsSnooze.has(id) || ui.fpsAsk) return;
    // Five reports in a row below the scene rate or with repeated long gaps.
    const recent = fpsLog.slice(-5);
    if (recent.length < 5 || recent[0].t < Date.now() - 13000) return;
    const bad = recent.every((x) => x.fps < slowBelow(q) || x.hitches >= 3);
    const step = bad && nextStep(q); if (!step) return;
    if (S.settings.autoLower && step.k !== 'potato') { // (Automatic: the same steps, but Potato PC is always asked)
      fpsLog.length = 0;
      const was = step.set ? Object.fromEntries(Object.keys(step.set).map((k) => [k, S.settings[k]])) : { mapQuality: { mapId: id, level: S.settings.mapQuality?.[id] || null } };
      ts.settings(step.set || { mapQuality: { mapId: id, level: step.level } });
      toast(step.gm ? `TV stuttered. Your GM screen is now at ${step.gm} %.` : step.k === 'res' ? 'TV stuttered. Effects changed to half resolution.' : `${S.table.liveName || 'Live map'} · TV stuttered. Map limit changed to ${step.level}.`, {
        undo: () => {
          if (step.set ? Object.entries(step.set).some(([k, v]) => S.settings[k] !== v) : S.settings.mapQuality?.[id] !== step.level) return { gone: true };
          fpsSnooze.add(id); ts.settings(was);
        }
      });
      return;
    }
    askLighter(id, Math.round(recent.reduce((a, x) => a + x.fps, 0) / recent.length), heavy, step);
  }
  function askLighter(mapId, fps, heavy, step) {
    const name = S.table.liveName || 'this map'; const where = 'Tablescape settings → Performance';
    const [ask, go, said] = {
      gm50: [' Draw your GM screen lighter, 12 fps? It keeps moving, the TV stays as it is.', 'Lower the GM screen', `Your GM screen is at 50 % (${where})`],
      gm25: [' Draw your GM screen simpler? It keeps moving, the TV stays as it is.', 'Lower the GM screen', `Your GM screen is at 25 % (${where})`],
      res: [' Draw the effects at half resolution?', 'Switch to half resolution', `Effects at half resolution (${where} → Advanced)`],
      medium: [` Switch ${name} to Medium effects?`, 'Switch to Medium', `${name} plays lighter (Map limit: Medium; ${where})`],
      low: [` Switch ${name} to Low effects?`, 'Switch to Low', `${name} plays lighter (Map limit: Low; ${where})`],
      potato: [' Switch both screens to Potato PC?', 'Switch to Potato PC', `Both screens play as Potato PC (${where})`]
    }[step.k];
    ui.fpsAsk = { mapId, k: step.k };
    const box = h('div', { class: 'fps-ask', role: 'alertdialog', 'aria-label': 'The TV is stuttering' },
      h('div', { class: 'fps-ask-text' }, iconEl('gauge'),
        h('span', {}, h('b', {}, `The TV is stuttering (${fps} fps).`), ask, heavy ? h('small', {}, `Likely contributor: ${heavy}`) : null,
          !step.gm && step.k !== 'res' && bigTv() ? h('small', { class: 'fps-ask-4k' }, 'Helps most: set this TV to 1920 × 1080 in Windows, then check the real size.') : null)),
      h('div', { class: 'fps-ask-btns' },
        h('button', { class: 'btn small primary', onclick: () => { ts.settings(step.set || { mapQuality: { mapId, level: step.level } }); done(); toast(said); } }, go),
        h('button', { class: 'btn small ghost', onclick: () => { fpsSnooze.add(mapId); done(); } }, 'Not now')));
    const done = () => { box.remove(); ui.fpsAsk = null; fpsLog.length = 0; };
    els.tctl.after(box);
    placeFpsAsk();
  }
  function placeFpsAsk() {
    const box = $('.fps-ask', els.stage);
    if (!box) return;
    const r = els.tctl.getBoundingClientRect(); const sr = els.stage.getBoundingClientRect();
    box.style.top = `${Math.round(r.bottom - sr.top + 8)}px`;
    box.style.width = `${Math.max(240, Math.round(r.width))}px`;
  }

  // =====================================================================
  // State in
  // =====================================================================
  // Second Builder (second-sun-sand-gears): a windmill (Turning parts) turns with the map's wind. When the wind or its
  // Speed changes, the GM stores where it is and where its rate is heading (fx.anc), so the TV turns it the same way
  const millSent = new Map();
  function millAnchors(m) {
    if (typeof Creatures !== 'object' || typeof Trees !== 'object' || !Array.isArray(m.fx)) return;
    let wind = null;
    for (const f of m.fx) {
      if (f.kind !== 'region' || f.preset !== 'turn' || f.variant !== 'windmill') continue;
      if (!wind) wind = Trees.windOf(m);
      const r1 = Math.round(Creatures.millRate(wind.strength) * (f.speed ?? 1) * 1e5) / 1e5;
      if (f.anc && Math.abs((f.anc.r1 || 0) - r1) < 1e-4) { millSent.delete(f.id); continue; }
      if (millSent.get(f.id) === r1) continue; // (already on its way)
      millSent.set(f.id, r1);
      cmd('fx.anchor', { id: f.id, anc: Creatures.millAnchor(f, Date.now(), r1), noHistory: true }); // (no undo step: Undo never turns a windmill back)
    }
  }
  // Speed 5 (WE1): a thing of the map as it is now, sent alone while your hand moves it (main.js softLive). The map this
  // screen holds takes it; the view lays out that one thing; the frame, the sheet and the open panel follow. The bars
  // around the map are left alone until the whole state comes (they do not show where a thing lies).
  const patchStats = { n: 0, states: 0 }; let patchPop = 0;
  function patch(p) {
    if (!S || !S.map || !p || S.map.id !== p.mapId) return;
    if (!view.patch(p.kind, p.items, p.value, p)) return;
    patchStats.n++;
    if (!patchPop) patchPop = setTimeout(() => { patchPop = 0; refreshPop(); }, 120); // (the panel's numbers follow, about 8 times a second)
  }
  // (audit YV6) a word on the GM screen when a phone joins or picks a character, and when a player's phone drops off
  // while moving by phone is on (it showed only inside Player phones)
  function phonesSaid(was, now) {
    if (!was || !now) return;
    const before = new Map((was.phones || []).map((d) => [d.id, d]));
    for (const d of now.phones || []) {
      const b = before.get(d.id); const who = d.char || d.name || 'A phone';
      if (d.connected && (!b || !b.connected)) toast(`${who} joined`, { ms: 3000 });
      else if (d.connected && d.char && b && b.char !== d.char && !(was.phones || []).some((x) => x.id !== d.id && x.char === d.char)) toast(`${d.char} joined`, { ms: 3000 }); // (a takeover has its own word)
      else if (!d.connected && b && b.connected && d.char && now.on) toast(`${d.char}'s phone dropped`, { ms: 5000 });
    }
  }
  function update(s) {
    patchStats.states++;
    const prevMapId = S && S.map ? S.map.id : null;
    if (prevMapId !== s.map?.id) { spawnCancel?.(); routeGesture = null; }
    const routeCam = route && route.id !== s.map?.id ? route.cam : null; // (the map left while its route was edited: it keeps the camera from before the edit)
    if (route && (route.id !== s.map?.id || s.map?.travel?.go || s.map?.travel?.fight || !s.map?.bg)) endRoute(route.id === s.map?.id);
    document.body.classList.toggle('route-locked', !!(route || s.map?.travel?.on));
    const prevRules = S && S.settings ? FXDATA.rulesOf(S.settings.rules).id : null;
    phonesSaid(S && S.players, s && s.players);
    S = s; warmLiving();
    FXDATA.setRules(rules().id); // (5 Dec 2026, the review: the Elements' names follow the game)
    if (document.body.dataset.rules !== rules().id) document.body.dataset.rules = rules().id; // (6 Dec 2026: the screen's accents follow the game, styles.css body.gm[data-rules])
    Geom.setUnit(rules().grid); // (5 Dec 2026, rulesets: 5 ft or 2 m a square, for the areas, the ruler and the phones' steps)
    view.setView(s.view);
    if (s.settings && rules().id !== prevRules) { // (5 Dec 2026: the rules changed; audit YJ3: and on the first state, after a restart)
      const list = SPELLS.all(); const own = shapesFor().map((x) => shapeLabel(x.id)); // (the review: a spell in hand the new game lacks → its first; a shape of your own stays)
      const fits = (sp) => sp && (list.some((x) => x.name === sp.name) || own.includes(sp.name));
      const kept = ui.spellBy && ui.spellBy[rules().id]; // (YJ3: this game's own spell in hand, as it was left)
      const ga = prevRules && FXDATA.rulesOf(prevRules).grid; const gb = rules().grid; const k = ga && ga.cell > 0 ? gb.cell / ga.cell : 1;
      if (fits(kept)) { if (['name', 'size', 'width'].some((f) => kept[f] !== ui.spell[f])) setSpell({ ...kept }); }
      else if (fits(ui.spell) && k !== 1) setSpell({ size: Math.max(1, Math.round(ui.spell.size * k * 100) / 100), width: Math.max(1, Math.round((ui.spell.width || ga.cell) * k * 100) / 100) }); // (YJ4: a shape of your own keeps its squares, as the placed areas do)
      else if (!fits(ui.spell)) { const sp = list.find((x) => x.name === rules().areas.recent[0]) || list[0]; if (sp) pickSpell(sp); }
      if (prevRules && popId === 'spell') openPop('spell'); // (an open Spells panel: its shapes and looks are built anew)
    }
    if (s.map) millAnchors(s.map); // Second Builder (second-sun-sand-gears)
    const m = s.map;
    const switched = (m ? m.id : null) !== prevMapId;
    if (switched) {
      if (popId === 'grid' && ui.gridCard === 'align') setTimeout(() => { if (popId === 'grid') openPop('grid'); }, 0); // (Reset alignment goes back to this map's own tilt and position)
      endDrafts(); // (N3: a line of walls or a fog area half drawn on the map before doesn't go on here)
      UI.menuLeftMap(); // (Glinn 25 Dec 2026: an open right-click menu belongs to the map before)
      closeSmallAsk(); // (audit 25 Dec 2026: "Reveal the whole map on the table?" was asked about the map before; a Yes revealed the new one)
      cancelDrag(prevMapId); // (bug hunt GM13, 30 Nov 2026: nor a drag in the hand, when the map was changed by a key: a fog stroke went on on the new map)
      const cam = routeCam || view.cam;
      if (prevMapId && !cam.auto) cams.set(prevMapId, { s: cam.s, tx: cam.tx, ty: cam.ty });
      if (popId === 'fx' && (ui.selFx || ui.selFxs.length)) setTimeout(() => { if (popId === 'fx') openPop('fx'); }, 0); // (audit 25 Dec 2026: a light, or several effects, picked on the map before: the panel kept their card, with buttons that did nothing)
      ui.selected = null; ui.selFx = null; ui.selFxs = []; ui.selSpell = null; ui.aimFrom = null;
      Radial.close(); closeTokGrid(); try { Walls.closeAsk(); Tools.rulerEnd(null); Party.dropAim(); } catch { /* (not made yet) */ } // (audit 25 Dec 2026: the wheel, a token's list, "Open the door?" and the wheel's Ruler belong to the map before: Reveal here would open this one)
      ui.trigPlace = null; ui.trigPick = null; ui.netPick = null; // (VD5: a trigger of the other map no longer waits for a click)
      ui.expanded = null;
      pv = null;
    }
    // (bug hunt GM3, 30 Nov 2026) the Draw tool has no work on a map that is not drawn: no button was lit, a click did
    // nothing and Enter did not advance the turn, until V or Esc (1 Jan 2027: also when Undo takes the drawing away)
    if (ui.tool === 'oldschool' && !(m && m.os)) { if (popId === 'oldschool') closePop(); setTool('select'); }
    const q = (s.settings && (s.settings.editQuality || s.settings.quality)) || 'high';
    const detail = s.settings.dmDetail;
    const density = s.settings.gmParticles || (detail === 75 ? 85 : 0);
    FX.setQuality(q, density); Moments.setQuality(q, density);
    { const x = s.settings; view.setQuality(q, { ...x, tvFps: 0, fxRes: x.gmRes || 0, particles: density, treeShade: x.gmTreeShade || 'auto', fxLight: x.gmLight || 'auto', fxSteps: x.gmSteps || 'auto', mapRest: 'auto' }); }
    if (typeof SpellGL === 'object') SpellGL.setOff(!!(s.settings && s.settings.spellGpu === false)); // Second Builder (second-spell-warmup)
    view.setWide(!!route || wideFor(ui.tool));
    view.setAnimMode((s.settings && s.settings.gmAnim) || 'light');
    view.setFxMode((s.settings && s.settings.gmFx) || 'light'); // Prototype 19
    view.setDrawMode((s.settings && s.settings.animDraw) || 'cpu');
    // 4.10: Options → Tokens: their pictures' size, the selection ring
    view.setTokenLook(tokSet());
    view.setTokCols(s.settings && s.settings.tokCols);
    document.body.classList.toggle('ring-glow', tokSet().ring === 'glow');
    if (typeof AnimCache === 'object') { AnimCache.setMemory(s.view && s.view.memGB); AnimCache.setIdleFree(((s.settings && s.settings.gmAnim) || 'light') === 'still'); }
    const mv = s.floorMove; const flMove = !!(mv && m && mv.to === m.id && view.map && view.map.id === mv.from && mv.at !== floorSeen);
    if (flMove) floorSeen = mv.at;
    // (16 Dec 2026, the floor stack) the floor left, as it is on the screen now: a still of it, its floors below seen through its holes
    if (switched && !flMove && floorRunG) { below.halt(); floorRunG = null; floorStill(false); } // (another map opened during a move: it takes clicks at once)
    if (flMove) below.halt(); // (a move still running ends first: the floor left is pictured unscaled)
    const flLeft = flMove ? FloorBelow.capture(view, els.viewport, { cut: below.on || mv.dir === 'down', gm: true }) : null;
    const flLeftMap = flMove ? view.map : null;
    // (14 Dec 2026, Glinn's video: going down, the floor below opened small and somewhere else, because every map
    // remembers the GM's own zoom and place. Floors lie over each other: the GM's camera stays as it is)
    const flCam = flMove ? { s: view.cam.s, tx: view.cam.tx, ty: view.cam.ty } : null;
    if (m) view.setMap(m); else view.clear();
    if (flMove) floorZoom(mv, flLeft, flLeftMap, m && m.view);
    below.set(m && s.below, s.view, view.cam, m && m.view); FloorBelow.hole(view, floorHoled()); // (Floors; during a move the stack takes the state at its end)
    floorAlign();
    if (flCard) flCard.refresh();
    if (trCard) trCard.refresh(); // (travel maps)
    travelRidersSoon(); // (travel maps: tokens that came to stand on the boat, or left it)
    if (m) maybeBakeFog(m);
    // screen moments: those over the whole table show here while this map is the one on the table
    view.setMoments(s.moments || [], !!(m && s.table.liveMapId === m.id));
    view.setTrails(s.trails || []); view.setCursors(s.cursors || []); // (Prototype 6: the squares a player walked this turn)
    view.setNet(s.netrun || null); // (6 Dec 2026: the NET on the live map, as the TV shows it)
    // a campaign just opened: point out library files that are no longer where they were
    const opening = s.campaign ? `${s.campaign.id}:${s.campaign.opened}` : null;
    if (opening && opening !== ui.checkedCampaign) { ui.checkedCampaign = opening; setTimeout(checkMissing, 800); }
    if (switched) {
      const c = flCam || (m && cams.get(m.id));
      if (c) view.setCamera(c); else view.fit();
      view.selectFx(null); view.selectSpell(null);
      if (m) view.setGhost(null);
    }
    if (ui.selected && !layer(ui.selected)) ui.selected = null;
    if (ui.selFxs.length && ui.selFxs.some((id) => !fxOf(id))) setFxSelection(ui.selFxs); // (XA7: one of several picked is gone)
    if (ui.selFx && !fxOf(ui.selFx)) { ui.selFx = null; view.selectFx(null); if (popId === 'fx' && ui.fxMode === 'light') setTimeout(() => { if (popId === 'fx' && !ui.selFx) openPop('fx'); }, 0); } // (Beta 3.54: a picked light gone: the Light panel sets the next one again)
    if (ui.selAssets.some((id) => !layer(id))) setAssetSelection(ui.selAssets.filter((id) => layer(id) && !layer(id).locked));
    Tools.update();
    OS.update(); // (Beta 3.22) an Oldschool map: its picture made again when the drawing changed
    if (ui.selSpell && !spellOf(ui.selSpell)) { ui.selSpell = null; view.selectSpell(null); }
    view.setSelected(ui.selected);
    renderShow(s);
    if (s.editMapId !== ui.lastEditId) {
      ui.lastEditId = s.editMapId;
      const ch = chapterOfMap(s.editMapId);
      if (ch) ui.viewChapterId = ch.id;
    }
    if (!chapters().some((c) => c.id === ui.viewChapterId)) ui.viewChapterId = (chapterOfMap(s.editMapId) || chapters()[0] || {}).id;
    renderRail();
    renderRoster();
    renderTopbar();
    renderTableCtl();
    renderEmpty();
    if (Hot) { if (!Hot.el.isConnected && els.stage) els.stage.append(Hot.el); Hot.el.hidden = false; Hot.render(); } // (YB14: the bar is there from the start, before the first map)
    if (Search) Search.sync(); // (Glinn 25 Dec 2026: the open search says what is on now)
    placeFrame();
    placeCard();
    if (ui.drawer) Drawer.refreshPurpose();
    refreshPop();
  }

  // Beta 3.2: tokens shown to the table: a turning ring round them here, a pill at the top; a click anywhere or Esc
  // brings them back (right-click still opens a token's menu: more can join)
  let showPill = null; let showEat = 0;
  const showing = () => !!(S && S.show && S.show.phase === 'show');
  function renderShow(s) {
    const sh = s.show && s.show.phase === 'show' ? s.show : null;
    view.setOnShow(new Set(sh && sh.mapId === s.editMapId ? sh.ids : []));
    if (!sh) { if (showPill) { showPill.remove(); showPill = null; } return; }
    const live = s.map && s.map.id === sh.mapId ? s.map : null;
    const names = sh.ids.map((id) => { const l = live && live.layers.find((x) => x.id === id); return l ? `${l.name || 'Token'}${l.n ? ` ${l.n}` : ''}` : null; }).filter(Boolean);
    const text = names.length ? names.join(', ') : `${sh.ids.length} token${sh.ids.length === 1 ? '' : 's'}`;
    if (!showPill) { showPill = h('div', { class: 'anim-pill show-pill', role: 'button' }); document.body.append(showPill); }
    if (showPill.dataset.text === text) return;
    showPill.dataset.text = text;
    showPill.replaceChildren(iconEl('rotate-360'), h('span', {}, 'Showing ', h('b', {}, text)), h('span', { class: 'muted' }, 'Click or Esc: back'));
  }
  // (bug hunt GM2, 30 Nov 2026: since Beta 3.68 a token's menu is its sheet and More, not the wheel. Only the wheel was
  // spared here, so the press on "Add to show" ended the show and the click was swallowed: a second token could never join)
  const SHOW_MENUS = '#radial, #menu, #token-sheet';
  function bindShowEnd() {
    window.addEventListener('pointerdown', (e) => {
      if (!showing() || e.button !== 0 || (e.target.closest && e.target.closest(SHOW_MENUS))) return;
      if (!(e.target.closest && (e.target.closest('#viewport') || e.target.closest('.show-pill')))) return; // (YG5: only the map or the pill ends it; panels, the Hotbar and pads keep working)
      e.preventDefault(); e.stopPropagation();
      showEat = performance.now() + 1500; // (the click that follows does nothing else)
      cmd('show.end');
    }, true);
    window.addEventListener('click', (e) => { if (performance.now() < showEat && !(e.target.closest && e.target.closest(SHOW_MENUS))) { showEat = 0; e.preventDefault(); e.stopPropagation(); } }, true);
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && showing() && !(document.querySelector('.modal-back') || Radial.isOpen || /* (audit 25 Dec 2026: an open dialog closes first, and alone) */ menuOpen() || (ui.selected && document.querySelector('#token-sheet.on')))) { e.preventDefault(); e.stopPropagation(); cmd('show.end'); } }, true);
  }

  // =====================================================================
  // Rail, tools, popovers
  // =====================================================================
  // (YT2) the rail's Undo and Redo and Ctrl Z / Ctrl Y: each says what it took back, or that there was nothing (one toast, not a pile)
  let undoSaid = null;
  // (YT11.2) the open map when it is not the one on the TV: Undo and Redo name it
  const notLive = () => { const m = map(); const live = S && S.table && S.table.liveMapId; return m && live && live !== m.id ? m.name : null; };
  function undoStep(dir) {
    const what = S && S.history ? S.history[`${dir}Label`] : null;
    const on = notLive();
    return cmd(`history.${dir}`).then((r) => {
      if (undoSaid) undoSaid.remove();
      undoSaid = toast(r && r.ok ? `${dir === 'undo' ? 'Undone' : 'Redone'}${on ? ` on ${on}` : ''}: ${r.what || what || 'last change'}` : `Nothing to ${dir} on this map`, { ms: r && r.ok ? 1800 : 1400 }) || null;
    });
  }
  function railClick(it, btn) {
    btn.blur(); // keyboard shortcuts keep working after a click
    if (it.id === 'home') { cmd('campaign.page'); return; }
    if (it.id === 'help') { App.toggleHelp(); return; }
    if (it.id === 'table') { closePop(); if (App.optionsScope()) App.closeOptions(); else App.openMapSettings(); return; } // (6 Dec 2026: Campaign settings, a second click closes it; Ctrl , is Tablescape settings. YQ3: the panel last opened from the maps)
    if (it.id === 'library') { Drawer.toggle(); return; }
    if (it.id === 'build') { toggleBuild(); return; }
    if (it.id === 'undo' || it.id === 'redo') { undoStep(it.id); return; }
    if (it.id === 'snaps') { if (Floats.isOpen('snaps')) Floats.hide('snaps'); else Snaps.openFor(null); renderRail(); return; }
    if (it.pin) { TB.togglePanel(it.pin); renderRail(); return; } // 4.3: a panel pinned to the rail
    if (it.id === 'toolbox' && popId !== 'toolbox') ui.tb = 'home';
    if (it.tool) {
      if (ui.tool === it.id && it.pop) { togglePop(it.id, btn); return; }
      if (it.id === 'grid') pickGrid(); else setTool(it.id);
      if (it.pop) openPop(it.id, btn); else closePop();
      return;
    }
    togglePop(it.id, btn);
  }

  // Grid opens on Match (Glinn, 22 Dec 2026; before, with the eraser in hand: a click took the grid away). A grid never
  // matched has step 1 armed (YC18); on a matched one a drag looks around, and step 1 arms it again
  function pickGrid() { if (ui.gridShape !== 'fit') { settleArea(); ui.gridLastTool = ui.gridShape; ui.gridShape = 'fit'; } setTool('grid', { rest: !gridUnmatched() }); }
  function setTool(t, opts = {}) {
    if (unavailable() && ['walls', 'fog'].includes(t)) { routeWarning(); return; }
    if (t !== ui.tool && trPaint) { spawnCancel?.(); trPaint = null; els.stage.classList.remove('tr-painting'); trCard?.refresh(); }
    if (t === 'notes') t = 'mark'; // (U1: the old Notes tool is Marks; an old rail pin may still name it)
    if (t !== ui.tool && drag && OS.owns(drag.kind)) cancelDrag(); // (26 Dec 2026: what Draw was drawing goes, as with Esc: it was drawn when the button was let go)
    // 4.8: the Map tool in hand: both screens keep the fog ready for a move
    if ((t === 'map') !== (ui.tool === 'map')) { if (view) view.prepareMove(t === 'map'); cmd('move.prepare', { on: t === 'map' }); }
    if (t !== 'fx') fxPolySettle(); // (11 Dec 2026: a Shape of Paint effect, as Draw's)
    if (t !== 'oldschool') { OS.settle(); OS.closeLists(); } // (YH27: and its floating tile lists) (Beta 3.22: a shape half drawn goes; Beta 3.68: and a picked light; UI audit VG3: from three corners the shape is closed instead)
    if (t !== ui.tool || opts.rest) ui.fitRest = !!opts.rest; // (YC1: Fit picked up again matches again; from pickGrid: at rest)
    ui.tool = t;
    if (t !== 'oldschool') OS.leaveTool(); // (after the change: before it, the faint frame of the largest drawing was drawn once more and could stay)
    floorAlign();
    ui.pickAny = false; // (VA5)
    endTrigAim(); // (VD5)
    if (t === 'fog' && opts.mode) ui.fogMode = opts.mode;
    document.body.dataset.tool = t;
    if (t !== 'select') dropPicks();
    if (t !== 'select' && t !== 'token') { ui.selected = null; view.setSelected(null); }
    if (t !== 'fx') { ui.selFx = null; ui.selFxs = []; view.selectFx(null); }
    if (t !== 'spell' && t !== 'select') { ui.selSpell = null; view.selectSpell(null); }
    if (t !== 'spell') { const aimed = !!ui.aimFrom; ui.aimFrom = null; if (view.map) view.setGhost(null); tacGhost(null); if (aimed) renderTopbar(); } // (bug hunt GM12, 30 Nov 2026: "Click where … should point" stayed in the top bar)
    if (t !== 'asset') setAssetSelection([]);
    Tools.toolChanged(t);
    Walls.toolChanged(t);
    // effect markers: all of them in the Effects tool, party lights also while selecting
    if (t !== 'fx') view.setSounds(null); // (Map sounds: the ears and the area go with the tool)
    view.setHandles(t === 'fx' ? 'all' : WallsTool.PLAY_TOOLS.includes(t) ? 'party' : false); // (Prototype 4: the party's marker in every Play tool)
    syncAreas(); // (Beta 3.64: the outlines of the painted areas, only in Effects → Elements)
    view.setGizmo(t === 'asset'); // (Beta 3.10: the frame round a picked asset)
    view.setWide(!!route || wideFor(t)); // (Prototype 5: the Build tools show the whole map with its light and effects)
    Party.toolChanged(t);
    view.setAreaMode(t === 'fog');
    if (t !== (ui.areaTool || 'fog')) settleArea(); // (VG3; 11 Dec 2026: a Shape of the grid's is ended by leaving the Grid tool)
    if (t !== 'fog' && t !== 'grid') view.setRoomPreview(null);
    if (t !== 'fog') ui.markRoom = false; // (YE25)
    if (t === 'grid' && ui.gridShape === 'fit' && !ui.fitRest) armFit(); else if (ui.align && ui.align.fit) stopAlign(); // (11 Dec 2026: Fit in hand)
    updateReadout();
    updateAssetGhost();
    placeCard();
    renderRail();
    refreshPop();
    updateBrushCursor();
    showToolHint(true);
  }

  const MAP_TOOLS = {
    'point:ping': { label: 'Ping', icon: 'target' }, 'point:laser': { label: 'Laser', icon: 'pointer' }, 'point:spot': { label: 'Spotlight', icon: 'focus-2' }, 'point:measure': { label: 'Ruler', icon: 'ruler-measure' },
    'draw:chalk': { label: 'Chalk', icon: 'scribble' }, 'draw:pen': { label: 'Pen', icon: 'ballpen' }, 'draw:erase': { label: 'Erase', icon: 'eraser' },
    'mark:marker': { label: 'Marks', icon: 'map-pin' }, 'mark:counter': { label: 'Counter', icon: 'plus-minus' }, // (Third Builder (third-marks-tool): Text and Counter left the Toolbox; a hotbar that has them opens Marks)
  };
  const TOOLBOX_TIP = 'Map tools and panels: pointer, sketch, marks, initiative, sounds, screen effects and more';
  // 4.3: panels pinned to the rail: one click opens or closes them (right-click a panel in the Toolbox to pin it).
  // 4.3.1: Initiative was not one of them; YB9: it can be pinned like every panel.
  const UNPINNED = new Set();
  let pins = [];
  try { const v = JSON.parse(localStorage.getItem('railPins') || 'null'); if (Array.isArray(v)) pins = v.filter((x) => typeof x === 'string' && !UNPINNED.has(x)).slice(0, 6); } catch {}
  function togglePin(id) {
    if (UNPINNED.has(id)) return;
    const on = !pins.includes(id);
    if (on && pins.length >= 6) { toast('Six on the rail already', { ms: 2000 }); return; }
    pins = on ? [...pins, id] : pins.filter((x) => x !== id);
    try { localStorage.setItem('railPins', JSON.stringify(pins)); } catch {}
    const p = TB.panelInfo(id);
    toast(on ? `${p ? p.label : id} is on the rail` : `${p ? p.label : id} is off the rail (still in the Toolbox)`, { ms: 2200 });
    renderRail(); refreshPop();
  }
  function renderPins() {
    const box = els.rail.querySelector('.rail-pins');
    if (!box) return;
    const sig = pins.join();
    if (box.dataset.sig !== sig) {
      box.dataset.sig = sig;
      box.replaceChildren(...pins.map((id) => {
        const p = TB.panelInfo(id);
        if (!p) return null;
        const b = railBtn({ id: `pin-${id}`, pin: id, icon: p.icon, label: p.short || p.label, tip: `${p.label} (right-click: take it off the rail)` });
        b.addEventListener('contextmenu', (e) => { e.preventDefault(); openMenu(e.clientX, e.clientY, [{ header: p.label }, { icon: 'pinned-off', label: 'Take off the rail', action: () => togglePin(id) }]); });
        return b;
      }).filter(Boolean));
    }
    for (const b of box.children) {
      const id = b.dataset.id.slice(4);
      b.classList.toggle('is-open', id === 'mapnotes' ? ui.tool === 'mark' && ui.mark.me : !!(Floats && Floats.isOpen(id)));
      b.classList.toggle('is-running', !!(S && TB.running(id)));
    }
  }
  function renderRail() {
    const homeBtn = els.rail.querySelector('.rail-btn[data-id="home"]'); // (YT4: red while the campaign is not saved)
    if (homeBtn) { const ns = S && S.campaign && S.campaign.notSaved; if (homeBtn.dataset.tip0 == null) homeBtn.dataset.tip0 = homeBtn.dataset.tip || ''; homeBtn.classList.toggle('not-saved', !!ns); homeBtn.dataset.tip = ns ? `Not saved: ${ns}` : homeBtn.dataset.tip0; }
    const osBtn = els.rail.querySelector('.rail-btn[data-id="oldschool"]'); // (Beta 3.22: only on Oldschool maps)
    if (osBtn) osBtn.hidden = !(S && S.map && S.map.os);
    for (const b of els.rail.querySelectorAll('.rail-btn')) {
      if (b.closest('.rail-pins')) continue; // (renderPins: their own open and running state)
      const id = b.dataset.id;
      b.classList.toggle('is-tool', id === ui.tool);
      b.classList.toggle('is-open', id === popId || (id === 'library' && !!ui.drawer) || (id === 'table' && !!App.optionsScope()) || (id === 'help' && App.helpOpen()) || (id === 'snaps' && !!Floats && Floats.isOpen('snaps')) || (id === 'talk' && !!Floats && Floats.isOpen('talk')) || (id === 'handouts' && !!Floats && Floats.isOpen('handouts')));
    }
    // undo and redo say what they take back
    const hs = (S && S.history) || {}; const on = notLive();
    for (const [id, can, what, word] of [['undo', hs.canUndo, hs.undoLabel, 'Undo'], ['redo', hs.canRedo, hs.redoLabel, 'Redo']]) {
      const b = els.rail.querySelector(`.rail-btn[data-id="${id}"]`);
      if (!b) continue;
      b.classList.toggle('off', !can);
      b.setAttribute('aria-disabled', String(!can));
      b.dataset.tip = can ? `${word}${on ? ` on ${on}` : ''}: ${what || 'last change'}` : `Nothing to ${word.toLowerCase()} on this map`; // (YT11.2)
    }
    renderPins();
    fitRail();
    const fogBtn = els.rail.querySelector('[data-id="fog"] .rail-label');
    if (fogBtn && fogBtn.textContent !== 'Fog') fogBtn.textContent = 'Fog'; // (YE16: the rail button keeps its name)
    // (5 Dec 2026, rulesets) Spells is the Areas tool under Cyberpunk RED
    // (8 Dec 2026) and Tactical, the areas with every piece of the map
    const spBtn = els.rail.querySelector('[data-id="spell"]'); const A = rules().tactical || rules().areas;
    if (spBtn && spBtn.dataset.tool !== A.tool) { spBtn.dataset.tool = A.tool; spBtn.dataset.tip = A.tip; const lb = spBtn.querySelector('.rail-label'); if (lb) lb.textContent = A.tool;
      // (the rail is built before a campaign is open: its picture, its name for a screen reader and the two tips that name the game's things)
      spBtn.setAttribute('aria-label', A.tool); const ic = spBtn.querySelector('svg'); if (ic) ic.replaceWith(iconEl(spellToolIcon()));
      for (const g of RAIL) for (const it of g.items || []) if (it.id === 'select' || it.id === 'party') { const b = els.rail.querySelector(`.rail-btn[data-id="${it.id}"]`); if (b) b.dataset.tip = it.tip; } }
    // Point and Draw are in the Toolbox: while one of them is in use, the Toolbox button stays lit
    // and carries that tool's icon as a small badge
    const mapTool = ui.tool === 'point' || ui.tool === 'draw' || ui.tool === 'mark';
    const tbRail = els.rail.querySelector('[data-id="toolbox"]');
    if (tbRail) {
      tbRail.classList.toggle('is-tool', mapTool);
      const m = mapTool ? MAP_TOOLS[`${ui.tool}:${ui.tool === 'point' ? ui.point.mode : ui.tool === 'mark' ? (ui.mark.mode === 'counter' ? 'counter' : 'marker') : ui.draw.mode}`] : null;
      let badge = tbRail.querySelector('.rail-badge');
      if (!m) { if (badge) badge.remove(); tbRail.dataset.tip = TOOLBOX_TIP; }
      else if (!badge || badge.dataset.tool !== m.label) {
        if (badge) badge.remove();
        tbRail.append(h('span', { class: 'rail-badge', dataset: { tool: m.label } }, iconEl(m.icon)));
        tbRail.dataset.tip = `Toolbox · ${m.label} is in use (V: back to Select)`; // (VD7: Esc first closes what is open)
      }
    }
    const tbBtn = els.rail.querySelector('[data-id="toolbox"]');
    if (tbBtn) tbBtn.classList.toggle('is-running', !!(S && (S.timer || (S.init && S.init.running) || S.brk)));
    const talkBtn = els.rail.querySelector('[data-id="talk"]');
    if (talkBtn) talkBtn.classList.toggle('is-running', !!(S && S.talk));
    const g = els.rail.querySelector('.g-build');
    if (g) {
      const folded = buildFolded();
      g.classList.toggle('folded', folded);
      const head = g.querySelector('.rail-fold-btn');
      head.dataset.tip = folded ? '' : 'Fold the Build tools away';
    }
  }

  // 4.3: the handy things, behind the "?" in the title bar (a tutorial will show them later). 4.3.1: every panel has
  // them; the panels keep only what they need to work. A function gives the tips for the tab or mode that is open.
  const FOG_TIPS = ['[ and ] change the brush size.', 'Shift + drag draws a rectangle.', 'Right-click a room or a marked area: Reveal room or Reveal and its name are first on the wheel.',
    'In Room mode, Shift + click marks the room as an area.', 'Marked areas are outlined only for you, never on the table.', 
    'Drag any of these onto the hotbar, or right-click one.'];
  const walled = () => !!(map() && map().walls.length && map().vision.on);
  const TIPS = {
    // Beta 3.22: drawing an Oldschool map
    oldschool: ['Pick a tool, a floor and an edge, then draw on the grid. Tiles and walls appear as you draw; the picture is finished a moment later.',
      'Box and Round: drag (Shift: square, circle). Shape: click the corners; click the first again, double-click, Enter or right-click closes it.',
      'Alt erases instead, in every group. Erase also takes wall lines, pillars and doors away. Ctrl + Z brings anything back.',
      'Edges: Walls are built around the floor; Rock carves rooms out of stone; Ledge and Cliff drop into darkness; Fade lets the floor fade into the dark. One can see across Ledge, Cliff and Fade.',
      'Five groups: Ground is what lies around the drawing and far below it; Terrain makes floors and rooms; Structure puts walls, pillars, stairs, doors, windows and lights on them; Texture lays another tile on a floor that is there; Style draws living effects over any floor. The tabs beside the groups are how you draw.', // (YH33: today's five, in panel order)
      'Structure → Light: Holder (a torch or a lantern sits on the wall you click and lights the room; walls stop its light), Flame, or Just light. With the Select tool a click on a light asks before it is lit or put out. A wall light goes when its wall goes.',
      'With Light picked, a click on a light that is there picks it: drag it, change it in the panel, Delete removes it. By day a light in its own colour only burns; give it a colour and it colours the map by day too.',
      'Higher and Lower step a floor up or down, a level a click (three each way): platforms and pits. The button between them puts it back to floor level. Stairs climb toward where you drag, in the floor you picked. Doors and windows sit on walls: click one again to take it away.',
      'Blending is how a floor runs into the floors around it: Sharp, Soft, Natural or Tiled; the small button beside it fine-tunes. A floor blends with the floors at its own height; where a higher or lower one begins there is a step.',
      'Doors open and shut on the table: the leaf swings when you open a door.',
      'Your own tiles go into the library\'s Tiles section; the first time you use one, you set its grid. Right-click any floor → Adjust grid: its joints are the squares. Drag a tile from the library onto a floor to give it that tile.'],
    map: ['With the Map tool from the rail, drag the map to move it; Alt + wheel scales it. M opens only this panel. Fog, grid, tokens and effects move with it.', 
      'Colours change the picture and its assets only. Each map keeps its own. Fine-tune the colours has the four sliders.', 'Hold Original to compare, here and on the table.',
      'Right-drag or Space-drag moves your view; F fits it to the table, Shift + F shows everything.'],
    fx: () => [...({ // (Beta 3.60: by group)
      scene: ['On this map (beside the panel; ‹ slides it in, the tab slides it out): a tile for each weather layer, each kind of effect and the lights. A click opens its settings beside it (a weather layer\'s trash is there); a double-click on an effect opens its settings, the eye hides it from the players. Add puts a single weather layer in.',
        'Weather covers the whole table and stays put when you move the map. Your game’s presets come first, followed by the other presets and your saved mixes. Save mix keeps this map’s weather for other maps.',
        'Wind has its own tab beside Elements.',
        'Indoors: paint over houses and caves; the weather stays off there.', 'New weather and a new light come in over 2 seconds.', 'The mixes work on the hotbar and the button deck too.'],
      wind: ['Drag the compass to turn the wind. The sample oak uses the map’s wind.', 'Changing a setting takes over from the weather. Follows the weather hands control back. Storm overrides either setting until you switch it off or make a manual adjustment.', 'Strength sets a starting point for Lean, Branches and Leaves. Fine-tune those three last.'],
      lights: ['Map light (on top): Day, Dawn, Dusk, Night, Cave, Darkness and the colour of the dark set the light of the whole map; lights and fires shine through the dark. Day, Dusk, Night and Cave work on the hotbar and the button deck too.', 'Holder: a light with what holds it (a wall light sits on the wall near the click). Flame: a flame and its light. Just light: light only; click a token so it carries it. Daylight: Window light, Light shaft, Lens flare, Stained glass and Sun patch with a click; Sun through leaves, Dappled light and God rays you paint. Their settings are on the card beside the panel; Ctrl + wheel turns one that has a direction. Select (beside the panel) picks a light to change or move it.', 'With Select, click a light to pick it: the same rows change it, drag moves it, Delete removes it.', 'The same panel is in Draw → Structure → Light.', 'The party\'s own light is set in Party marker (U).', 'Lights show once the map is dark: Map light or Darkness.'],
      elements: ['Pick an effect: a click on the map places it, or a drag paints it. The effect knows which.', 'For painted effects Box, Round, Brush and Erase come out at the side. Alt erases with the shape in hand; [ and ] size the brush.',
        'Select (on top of the tools beside the panel) shows what is on the map: a marker on every click effect, a thin outline round every painted area. Click a marker, or inside an area, to change it (a second click takes the area under it); drag a marker to move it, right-click it for more; a click beside lets go. With any other tool the map is clean and a click or drag makes the effect.', 'Each effect remembers its own colour and size. Painting in another colour starts a new area by itself.',
        'Water moves the map itself: a pond in the picture ripples, a floor becomes a pool. Ember glow, Shimmer, Pulse, Ripple, Glow smoke, Wisps, Firelight and Neon flicker light up what is in the map picture (lava, crystals, runes, fires, signs); on a plain floor they show nothing. Live wires and Void tendrils show anywhere, and start on what glows first. Their settings are for all of that effect on the map.',
        'The chips narrow the tiles to one family.'],
    }[fxGroup()] || [])],
    walls: () => [({
      wall: 'Click from corner to corner; double-click, Enter or right-click ends the line. Alt places freely.',
      room: 'Drag from one corner of a room to the other.',
      door: `Click a wall: the ${cellWord()} you clicked becomes a door. Or drag to draw one.`,
      edit: 'Drag a corner dot or a whole wall to move it. Click a wall to select it: Kind changes it, Delete removes it. Right-click a wall for more.', // (YC10)
      erase: 'Click a wall to remove it, or drag a box over several.',
    }[ui.walls && ui.walls.mode] || null), 'Players never see walls or door markers.', 'A click on a door opens or closes it; in the Play tools it asks first.',
    'With no walls, lights and the party see everything. With Walls stop sight and light on, lights stop at walls and the party sees from its marker (Party marker (U)).',
    'Universal VTT maps bring their walls along; Load reads walls from Dungeon Alchemist, Dungeondraft, Dungeon Fog, Arkenforge or Foundry VTT files.', 'W again switches to the next tool.'],
    party: () => ['Drag the party or click where it goes; arrow keys move it one ' + cellWord() + '.',
      walled() ? 'Line of sight: they see what the walls allow.' : 'No walls (or Walls stop sight and light off): they reveal a circle around them.',
      'What they revealed stays revealed, also when you remove the party.', 'A split group: Another party.'],
    get spell() { const A = rules().areas; const G = rules().grid; return [`Pick ${A.one === 'spell' ? 'a spell' : 'an area'} from the list, or set up your own: a shape at the side, its size, its look.`, `Click the map to ${A.verb}; drag to aim a cone, line${rules().shapes && !rules().shapes.includes('cube') ? '' : ' or cube'}.`, 'Ctrl + wheel turns the area before you place it (Shift: small steps).', `+ and − change the size in ${Geom.dist(G.sizes[0])} steps.`,
      'Shift snaps the aim to 15°, Alt skips the grid.', 'Right-click a placed area for its options; H hides it from the players.', `Drag ${A.one === 'spell' ? 'a spell' : 'an area'} onto the hotbar to ${A.verb} it with a number key.`, `When it is ${A.verbed}: screen effects, squares, hidden placement, rounds and sound. Escape closes the open card first. Speakers: Tablescape settings → Sound.`,
      ...(tactical() ? ['A piece\'s tile places one per click; Alt places it off the squares.', 'Select: a click on a piece opens its sheet (H hides it, Del removes it).', 'Ctrl + wheel turns the piece in hand.'] : [])]; }, // (audit YJ28: the pieces too) // (5 Dec 2026, the review: the ruleset's words)
    asset: ['Stamp places one per click, Scatter paints many.', 'Library: your own pictures and animations. Living: trees, bushes and mushrooms that move in the wind.',
      'Every living tree looks a little different and is turned a little differently; Another look gives a selected one a new look. Mixed sizes and Scatter paint a forest.',
      'The wind in the trees is the map\'s wind: Effects → Wind.', 'Look is the look of the next one you place; a picked asset shows its own look in the panel.',
      'Click a placed asset to select it; Shift + click or Shift + drag selects several.', 'Drag to move, Ctrl + wheel to turn, [ and ] to resize.',
      'A picked asset has a frame: pull a side to make it flat or long, a corner to size it, the knob to turn it (Shift: steps of 15°).',
      'Assets lie under tokens and only react while this tool is on.'],
    layers: ['Click a row to open its settings; a token\'s row also picks it on the map.', 'The eye hides a thing from the players, the bin removes it; Ctrl + Z brings it back.'], // (YC35: what is true for every row)
    get grid() { return ['A new map: Match (on top beside the panel). Drag across the grid printed on the map, then Scale to 1 inch so miniatures fit.', `One cell is ${Geom.dist(rules().grid.cell)}.`, 'G switches the grid on or off.',
      'Erase takes the grid off where you paint, Paint puts it back on: Brush (Softness gives it a soft edge), Box, Shape (click its corners), Room. Alt does the other one; [ and ] size the brush. Erase all, then Paint, for a grid only where you want it.',
      'No grid on keeps the grid off the trees among the assets, painted Roofs and Drop pits.',
      'Alignment fine-tunes tilt and position. Look opens from Match or Paint: the eight looks, the colour (Auto: light on dark ground, dark on light), the line width and whether the grid lies over or under the assets.']; },
    sound: ['The chapter\'s ambience plays on every map of this chapter that has no sounds of its own.', 'A map with its own sounds replaces the chapter ambience while it is on the table. A video map\'s own sound has its row too.',
      'Fight music fades in over the ambience and out again when the fight ends. With "Fight music starts with Initiative" a fight in Initiative starts and ends it.',
      'The card that sounds on the table says Playing. Mute fades everything out, for talk out of the game.',
      'Music from Audio/Music fits well; a Spotify mood works too (Toolbox → Spotify).', 'Speakers and the areas\' sounds: Tablescape settings → Sound.'],
    token: ['Click the map to drop one, click again for more.', 'Drag a token to move it; right-click it for its options.', 'The groups at the side: Ready (ticked for this chapter), Party, Recent and Starred. All tokens has every token by folder: click to pick one up, tick to keep it ready.',
      'Ctrl + D duplicates the selected token; Alt while dragging places it without snapping.'],
    point: () => [...({
      ping: ['Click to ping a spot, drag for a laser pointer.', 'Double-click with the Select tool also pings.'],
      laser: ['Move the mouse over the map: players see a red dot with a short trail.', 'Click to ping.'],
      spot: ['Move the mouse over the map: the table goes dark except around the pointer.', 'Leave the map or press Esc to turn it off.'],
      measure: [`Drag from one ${cellWord()} to another; the ruler snaps to ${cellWord()} centres.`, 'Hold Alt to measure freely.'],
    }[ui.point && ui.point.mode] || []), 'P switches between Ping, Laser and Ruler.'],
    draw: () => [({
      chalk: 'Draw on the map to show something. Chalk fades after a few seconds.',
      pen: 'Draw on the map. Pen lines stay with the map (and move with it) until you erase them.',
      erase: 'Drag over pen lines to erase them. Ctrl + Z brings them back.',
    }[ui.draw && ui.draw.mode] || null), 'D switches between Chalk, Pen and Erase. Labels are in Marks (X).'],
    mark: () => (ui.mark && ui.mark.mode === 'counter' // (Third Builder (third-marks-tool))
      ? ['Click the map to place the counter. Its − and + work in every tool.', ui.mark.auto ? 'It moves on Next round; counting down stops at 0 and lights up.' : 'It changes only when you click − or +.']
      : ['Click the map to place it; type in Text first and it says something.', 'Only me: only on your screen, never on the TV. J starts a note like that.', 'Drag a mark to move it; click it, or its row in the list, for its options.']),
    timer: ['Normal: a round dial at a short end or in the middle of the TV.', 'Dramatic: a big number in the middle, pulsing darker towards zero.', 'A running dial can still move to another end.'],
    talk: ['Click a portrait below, or drag it onto the small TV: it comes in and speaks. Take out, or the ✕, sends it away; five stand there at most.', 'With players on both long sides, the far side gets its own copy.',
      'The groups at the side: Ready (ticked for this chapter), Spoke today, and All with your Portraits folders.', 'Under the small TV, for the picked portrait: Take out, Mirror, Hidden, Height, Size, Blood and Shade.', 'The look of the band: Campaign settings → Looks.'],
    toolbox: ['P and D switch the map tools, X is the marker.', 'Right-click a panel to pin it to the rail or put it on the hotbar.'],
    round: ['Drag the badge over the picture of the TV.', 'With players on both long sides, the second badge follows, turned towards the far side.'],
  };
  // Prototype 25: the Guide's Help page shows every tip of every panel in one place (the "?" of a panel opens it there).
  // Tips that depend on a tab or a mode are collected for each of them; what all of them share comes last.
  const SHEET_TIPS = () => ['A click on a token: its name and one row beside it; a click on a part folds out its choices. A right-click opens the big list.', // (Beta 3.68: the token sheet; 17 Dec 2026: style A; 5 Dec 2026: the ruleset's words)
        `Who a character is (${dvSwitch() ? 'whether they see in the dark' : 'darkvision'}, how far they see, own light, speed, ${rules().card.ac}, max HP) is on their character card.`,
        `Sight on a player's line: their token reveals the fog by its own line of sight, light and ${dvSwitch() ? 'whether it sees in the dark' : 'darkvision'}; the party marker on that map rests.`,
        'Ctrl + wheel turns a token (with Shift: in small steps).'];
  const HELP_VARIANTS = {
    fx: [{ fxMode: 'wind' }, { fxMode: 'sound' }, { fxMode: 'place' }, { fxMode: 'light', lightTab: 'sources' }, { fxMode: 'weather' }],
    walls: ['wall', 'room', 'door', 'edit', 'erase'].map((m) => ({ 'walls.mode': m })),
    point: ['ping', 'laser', 'spot', 'measure'].map((m) => ({ 'point.mode': m })),
    draw: ['chalk', 'pen', 'erase'].map((m) => ({ 'draw.mode': m })),
    mark: [{ 'mark.mode': 'marker' }, { 'mark.mode': 'label' }, { 'mark.mode': 'counter', 'mark.auto': true }, { 'mark.mode': 'counter', 'mark.auto': false }],
  };
  function allTips(id, tips) {
    if (typeof tips !== 'function') return (tips || []).filter(Boolean);
    const variants = HELP_VARIANTS[id] || [{}];
    const seen = new Map(); // tip → in how many variants
    for (const variant of variants) {
      const keep = {};
      try {
        for (const [path, v] of Object.entries(variant)) {
          const [top, sub] = path.split('.');
          if (!(top in keep)) keep[top] = { had: top in ui, val: ui[top] };
          if (sub) ui[top] = { ...(ui[top] || {}), [sub]: v }; else ui[top] = v;
        }
        for (const t of new Set((tips() || []).filter(Boolean))) seen.set(t, (seen.get(t) || 0) + 1);
      } catch { /* a tip list that needs a map: leave it out */ } finally {
        for (const [top, k] of Object.entries(keep)) { if (k.had) ui[top] = k.val; else delete ui[top]; }
      }
    }
    const shared = variants.length > 1 ? [...seen].filter(([, n]) => n === variants.length).map(([t]) => t) : [];
    return [...[...seen.keys()].filter((t) => !shared.includes(t)), ...shared];
  }
  function helpSections() {
    const out = [];
    const add = (title, tips, id) => { const list = allTips(id, tips); if (list.length && !out.some((x) => x.title === title)) out.push({ title, tips: list }); };
    for (const [id, pdef] of Object.entries(POPS)) add(pdef.title, pdef.tips, id);
    for (const x of TB.PANELS) { const tips = TB.PANEL_TIPS[x.id]; if (tips) add(x.label, tips, x.id); }
    add('Snapshots', Snaps.def().tips, 'snaps');
    // (audit MENU-1) the "?" of Floors and Travel
    add('Floors', ['A click on a floor: its card. A double-click or Enter: go there.', 'Drag a floor onto another to move it; right-click a floor: Rename, Move, Take out, Delete.', 'Page Up and Page Down go a floor up or down.', 'Transition & depth: Ascend, Fade or Instant, and how the floors under this one show through its holes.'], 'floors');
    add('Travel', ['Go or Halt slides the ground under the table; in a fight, Move each round lets the rounds move it.', 'Edit route shows the whole strip, to place scenery along the way. Spawn: what passes by.', 'A strip says what a feature or an asset is set to: its switch turns it on, a click puts its settings out beside the card.', 'Travel assets: a boat or cart the party stands on goes with the map. Add, then click the asset.', 'A token left behind shows an arrow at the edge: right-click it to Catch up or Move to the edge.', 'Reset puts everything back to before the first Go.'], 'travel');
    add('Tokens on the map', SHEET_TIPS(), 'sheet');
    // H4: the hotbar (it has no "?" of its own)
    add('Hotbar', ['Right-click an empty slot to pick an action, a panel or a tool for it; 1 to 0 play the slots.', 'Anything from the Library or a panel (a token, a sound, a handout, a portrait): drag it onto a slot.',
      'A door or a window: right-click it on the map → Put on the hotbar.', 'Its shape (a row, two rows, a column): Tablescape settings → This screen, or right-click the hotbar.'], 'hotbar');
    // H1: the chapter's one Ready list
    add('Ready', ['Each chapter has one Ready list: the tokens, portraits, handouts and sounds you want at hand there.', 'The tick on a picture (in the Library, All tokens, the portraits\' and the handouts\' lists) puts it on the list, or takes it off. Dragging onto the Library\'s Ready row does the same.',
      'Tokens, Conversation and Handouts show their part of it; with nothing ready yet they show everything.', 'Right-click the map → Place to drop something from it in.'], 'ready');
    // (YR49) the Library's "?"
    add('Library', ['A click on a map, handout, portrait or overlay shows it big, with its buttons; a token is picked up, a sound plays once. Drag one onto the map to place it there.',
      'Ctrl-click tokens and portraits to pick several, then put them all on the Ready list.', 'The tick on a picture puts it on this chapter\'s Ready list, the strip at the bottom.',
      'The star keeps a file on the Starred shelf.', 'Right-click a file: Rename, Move, Delete, Show in folder.', 'Shift L: full screen and back to the side.'], 'library');
    return out;
  }
  // Prototype 25: one line with what you cannot guess, shown for a few seconds when a tool is picked (Options → This screen)
  const TOOL_HINTS = {
    select: 'Click a token for its sheet · drag it to move it · drag a box to pick several · right-drag moves your view · F: whole table in view', // (UI audit VK10: Select had no hint; how to move the view was nowhere)
    oldschool: () => (() => { try { return OS.shapeHint(); } catch { return null; } })() || ({ room: 'Drag a box · Shift: square · Alt: erase', shape: 'Click the corners · Enter or a click on the first closes it', round: 'Drag a round room · Shift: circle', brush: 'Paint a cave · Alt: erase', bucket: 'Point at a room: what lights up gets the floor', erase: 'Drag over what should go', wall: 'Drag a wall, or click corner by corner · Enter ends it · Shift: straight · on one there: click, change it', pillar: `Click a ${cellWord()} · on one there: click, change it; drag, it moves`, stairs: 'Drag: they climb toward where you drag · on some there: click, change them', door: 'Click a wall · drag: a longer one · on a door: click, it goes; drag, it moves', window: 'Click a wall · drag: a longer one · on a window: click, it goes; drag, it moves', light: 'Click: a light (a wall light on the wall) · click a light: pick it, drag it · Ctrl + wheel turns it · Delete: it goes' }[ui.os && !ui.os.gTab && ui.os.tool] || ''), // (Draw → Ground: nothing to draw, no hint)
    map: 'Drag moves the map · Alt + wheel scales it (only here) · Space-drag moves your view',
    fx: () => (ui.fxSel && ui.fxMode !== 'weather' ? 'Click an effect: pick it · Shift: pick more · drag its marker: move it · right-click for more · Esc lets go'
      : ui.fxMode === 'sound' ? 'Click places it · on a token: it carries it · [ and ] reach' // (Map sounds)
      : ui.fxMode === 'place' ? 'Click places it · Select picks and moves what is on the map'
      : ui.fxMode === 'paint' ? ({ box: 'Drag a box · Shift: square · Alt: erase', round: 'Drag a round · Shift: circle · Alt: erase', shape: 'Click the corners · Enter or a click on the first closes it · Alt: erase', erase: 'Drag over what should go · [ and ] change the size', text: 'Click the map, then type the sign · Select moves it and pulls its corners' }[ui.paintShape] || '[ and ] change the brush size · Alt: erase')
        : ui.fxMode === 'light' && ui.lightTab === 'sources' ? 'Click: a light · Ctrl + wheel turns it · Just light on a token: it carries it · Select picks and moves a light' : ''),
    asset: 'Click stamps · drag scatters · Ctrl + wheel turns · [ and ] resize · Shift + click selects several',
    walls: () => ({ wall: 'Click corner to corner · double-click ends · Alt places freely', room: 'Drag from corner to corner', door: 'Click a wall for a door', edit: 'Drag a corner or a wall · Delete removes', erase: 'Click a wall, or drag a box' }[ui.walls && ui.walls.mode] || ''),
    token: () => (!(ui.tok && ui.tok.brush) && !(() => { try { return Tools.partyArmed; } catch { return false; } })() ? 'Pick a token first · a click on the map opens All tokens' : 'Click drops one · Alt places freely · Ctrl + D duplicates'), // (YD31: nothing in hand)
    fog: () => ({ area: 'Click the corners · Enter or double-click ends it · Backspace: last corner', lasso: 'Draw round it · Esc drops it', rect: 'Drag a box · Esc drops it', room: 'Click a room · Shift + click: mark it' }[ui.fogShape] || '[ and ] brush size · Shift + drag: a box · right-click: Reveal room'), // (YE16: each shape its own keys)
    grid: () => (ui.gridShape === 'fit' ? '' : { rect: 'Drag a box · Alt: the other way', shape: 'Click the corners · Enter or a double-click ends it · Alt: the other way', room: 'Click inside a room · Alt: the other way' }[ui.gridShape] || '[ and ] brush size · Alt: the other way · Shift + drag: a box'), // (11 Dec 2026; Fit: the bar on top says it)
    party: () => (map() && map().fx.some((f) => f.preset === 'party' && !f.eye) ? `Drag it or click where it goes · arrow keys: one ${cellWord()}` : 'Click where the party stands'), // (YE32)
    spell: () => (tacOn() ? 'Click places it · Ctrl + wheel turns · Select moves it and opens its sheet' : ui.spell.shape === 'aura' ? 'Click a token: it carries it · + and − size' : 'Drag aims · Ctrl + wheel turns · + and − size · Shift snaps to 15° · Alt skips the grid'), // (8 Dec 2026: a Tactical piece in hand)
    point: () => ({ ping: 'Click pings · drag: laser', laser: 'Move the mouse · click pings', spot: 'Move the mouse · Esc ends it', measure: `Drag between ${cellsWord().toLowerCase()} · Alt measures freely` }[ui.point && ui.point.mode] || ''),
    draw: () => ({ chalk: 'Draw · chalk fades by itself', pen: 'Draw · pen lines stay with the map', erase: 'Drag over pen lines' }[ui.draw && ui.draw.mode] || ''),
    mark: () => (ui.mark && ui.mark.me ? 'Only me · click places it · drag moves it' : 'Click places it · drag moves it · click it for its options'), // (Third Builder (third-marks-tool))
  };
  let hintT = 0; let hintSig = '';
  const hintsOn = () => { try { return localStorage.getItem('toolHints') !== '0'; } catch { return true; } };
  function showToolHint(force) {
    const el = els && els.hint;
    if (!el) return;
    const h0 = TOOL_HINTS[ui.tool];
    const text = hintsOn() ? (typeof h0 === 'function' ? h0() : h0) || '' : '';
    const sig = `${ui.tool}|${text}`;
    if (!force && sig === hintSig) return;
    hintSig = sig;
    clearTimeout(hintT);
    if (!text) { el.classList.remove('on'); return; }
    el.replaceChildren(...text.split(' · ').flatMap((part, i) => [i ? h('i', {}, '·') : null, h('span', {}, part)]).filter(Boolean));
    el.classList.add('on');
    hintT = setTimeout(() => el.classList.remove('on'), 7000);
  }
  const POPS = {
    map: { title: 'Map', icon: 'map-2', build: buildMapPop, around: () => ({ els: [] }), tips: TIPS.map }, // (Beta 3.61: the panel's frame, with a foot)
    fog: { title: 'Fog of war', icon: 'cloud-fog', build: buildFogPop, around: () => fogSides, tips: FOG_TIPS }, // (Beta 3.61: Brush, Box, Room beside it)
    fx: { title: 'Effects', icon: 'flame', build: buildFxPop, around: () => fxSides, tips: TIPS.fx }, // (Beta 3.60: its groups and shape tools stand beside it, as Draw's)
    walls: { title: 'Walls and doors', icon: 'wall', build: (o) => Walls.buildPop(o), around: () => Walls.around(), tips: TIPS.walls }, // (Beta 3.61: its five tools beside it)
    oldschool: { title: 'Draw', icon: 'pencil', build: (o) => OS.buildPop(o), around: () => OS.around(), tips: TIPS.oldschool }, // (Beta 3.22; 3.37: its tools, sliders and Map settings stand around it)
    party: { title: 'Party marker', icon: 'users-group', build: () => Party.buildPop(), tips: TIPS.party },
    spell: { get title() { return spellToolName(); }, get icon() { return spellToolIcon(); }, build: buildSpellPop, around: () => spellSides, get tips() { return TIPS.spell; } }, // (5 Dec 2026: Areas under Cyberpunk RED) // (Beta 3.61: the shapes stand beside it)
    asset: { title: 'Assets', icon: 'trees', build: buildAssetPop, around: () => assetSides, tips: TIPS.asset }, // (Beta 3.61: Library and Living, Stamp and Scatter beside it)
    layers: { title: 'Layers', icon: 'stack-2', build: buildLayersPop, tips: TIPS.layers },
    grid: { title: 'Grid', icon: 'grid-4x4', build: buildGridPop, around: () => gridSides, get tips() { return TIPS.grid; } }, // (11 Dec 2026: Fit, Brush, Box, Shape, Room beside it, as Fog's)
    sound: { title: 'Ambience', icon: 'volume', build: buildSoundPop, around: () => ({ els: [] }), tips: TIPS.sound }, // (Beta 3.61: one screen)
    token: { title: 'Tokens', icon: 'user-plus', build: (o) => Tools.buildTokenPop(o), around: () => Tools.tokenAround(), tips: TIPS.token }, // (Beta 3.61: Ready, Party, Recent, Starred beside it)
    point: { title: 'Point', icon: 'target', build: () => Tools.buildPointPop(), tips: TIPS.point },
    draw: { title: 'Sketch', icon: 'scribble', build: () => Tools.buildDrawPop(), tips: TIPS.draw }, // (Third Builder (third-marks-tool): Sketch, so only the Oldschool tool is called Draw)
    mark: { title: 'Marks', icon: 'map-pin', build: () => Tools.buildMarkPop(), tips: TIPS.mark }, // (Third Builder (third-marks-tool): Map notes are Only-me marks now)
    timer: { title: 'Countdown', icon: 'hourglass', build: () => Tools.buildTimerPop(), tips: TIPS.timer },
    talk: { title: 'Conversation', icon: 'messages', build: () => TB.buildTalkPop(), tips: TIPS.talk },
    toolbox: { title: 'Toolbox', icon: 'briefcase', build: (o) => TB.buildToolbox(o), tips: TIPS.toolbox },
    round: { title: 'Round badge', icon: 'swords', build: buildRoundPop, tips: TIPS.round },
  };
  // Where the round shows on the TV: drag the badge over a picture of the TV; the far side's copy follows,
  // mirrored through the middle of the table.
  function buildRoundPop() {
    const look = () => (S.settings && S.settings.round) || { x: 0.07, y: 0.07, size: 1.4, banner: true };
    const both = () => !S.settings || S.settings.seats !== 'one';
    const w = S.view && S.view.world ? S.view.world.w : 16; const hh = S.view && S.view.world ? S.view.world.h : 9;
    const img = h('img', { class: 'rp-img', alt: '', src: lastPreview || '' });
    const n = () => String((S.combat && S.combat.n) || 1);
    const near = h('div', { class: 'rp-badge near', 'data-tip': 'Drag to move it' }, h('span', {}, 'R'), h('b', {}));
    const far = h('div', { class: 'rp-badge far' }, h('span', {}, 'R'), h('b', {}));
    const box = h('div', { class: 'round-place', style: { aspectRatio: `${w} / ${hh}` } }, img, near, far);
    let drag = null; let local = null;
    const put = (L) => {
      near.style.left = `${L.x * 100}%`; near.style.top = `${L.y * 100}%`;
      far.style.left = `${(1 - L.x) * 100}%`; far.style.top = `${(1 - L.y) * 100}%`;
      far.hidden = !both();
      for (const b of [near, far]) b.querySelector('b').textContent = n();
    };
    bind(() => { if (!drag) put(local && Date.now() - local.t < 800 ? local : look()); });
    near.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      near.setPointerCapture(e.pointerId);
      drag = true;
      const move = (ev) => {
        const r = box.getBoundingClientRect();
        local = { x: round(clamp((ev.clientX - r.left) / r.width, 0, 1), 3), y: round(clamp((ev.clientY - r.top) / r.height, 0, 1), 3), t: Date.now() };
        put(local);
        sendSettings({ roundPos: { x: local.x, y: local.y } });
      };
      const up = () => { drag = false; near.removeEventListener('pointermove', move); near.removeEventListener('pointerup', up); near.removeEventListener('pointercancel', up); };
      near.addEventListener('pointermove', move); near.addEventListener('pointerup', up); near.addEventListener('pointercancel', up);
    });
    const spot = (x, y) => () => { local = { x, y, t: Date.now() }; put(local); ts.settings({ roundPos: { x, y } }); };
    const cb = () => S.combat;
    return h('div', { class: 'stack' },
      box,
      h('div', { class: 'chips' },
        h('button', { class: 'chip', onclick: spot(0.07, 0.07), 'data-tip': 'Top left, and bottom right for the far side' }, 'Corners'),
        h('button', { class: 'chip', onclick: spot(0.5, 0.07), 'data-tip': 'The middle of the long edges' }, 'Long edges'),
        h('button', { class: 'chip', onclick: spot(0.06, 0.5), 'data-tip': 'The middle of the short ends' }, 'Short ends'),
        h('button', { class: 'chip', onclick: spot(0.5, 0.42), 'data-tip': 'Near the middle of the table' }, 'Middle')),
      slider({ label: 'Size', def: 1.4, min: 0.6, max: 3, step: 0.05, get: () => look().size, set: (v) => UI.settingsSoon('roundSize', { roundSize: v }), fmt: (v) => `${Math.round(v * 100)}%` }), // (UI audit VI2)
      roundSeen());
    // (YO23) without a fight there is no round to show: the switch greys and says so, instead of springing back
    function roundSeen() {
      const el = toggle({ label: 'Players see the round', get: () => !!(cb() && cb().show), set: (v) => { if (cb()) cmd('round.set', { mapId: cb().mapId, show: v }); } });
      bind(() => { const off = !cb(); el.querySelector('input').disabled = off; if (off) el.dataset.tip = 'Starts with a fight'; else delete el.dataset.tip; });
      return el;
    }
  }
  function openPop(id, anchor) {
    if (unavailable() && ['walls', 'fog', 'vision'].includes(id)) { routeWarning(); return; }
    if (id === 'talk' && S) { TB.openPanel('talk'); renderRail(); return; } // (YU15.4: the open rail panel stays, as with Handouts) // (Second Builder, second-conversation-stage: a window of its own)
    if (!POPS[id] || !S) return;
    // N2 (open point): a chapter without a map: the map's panels don't open (they broke with "ran into a problem")
    if (!S.map && !['toolbox', 'timer', 'talk'].includes(id)) { toast('This chapter has no map yet', { ms: 2200 }); return; }
    if (popId === 'fx' && id !== 'fx' && indoors()) { ui.fxMode = 'weather'; syncAreas(); } // (YF26: another panel in its place drops Indoors too)
    if (id !== 'toolbox' || popId !== 'toolbox') popTicker = null;
    if (id === 'toolbox' && popId !== 'toolbox' && !anchor && !ui.tbKeep) ui.tb = ui.tb || 'home';
    if (ui.drawer) Drawer.close();
    // (Beta 3.37) a panel with things standing around it (Draw: tool tabs, a slider rail) scrolls in its body
    // (Beta 3.68: in Sharp every panel scrolls in its body, so the lines of its cut corners stay put)
    const scroller = () => { const b = els.pop.querySelector(':scope > .pop-body'); return b && /auto|scroll/.test(getComputedStyle(b).overflowY) ? b : els.pop; };
    const again = popId === id; // (the same panel built anew: nothing slides out a second time)
    const scroll = popId === id ? scroller().scrollTop : 0;
    // YH7 (audit 12 Dec 2026): the same panel built anew after a pick keeps its top while it fits, and the keyboard stays
    // on the button just pressed
    popHeld = again && els.pop.style.top ? parseFloat(els.pop.style.top) : null;
    const focusWas = again && (id !== 'grid' || UI.keyOpener()) && els.pop.contains(document.activeElement) ? focusKeyOf(document.activeElement) : null;
    popId = id;
    refreshers = [];
    const p = POPS[id];
    flyHad = again ? [...els.pop.querySelectorAll('.pop-fly:not(.out) .os-fly-head b')].map((b) => b.textContent) : []; // (YC16: a card already open does not slide out again)
    els.pop.innerHTML = '';
    // a panel that fails to build still opens, with a note (2.4: before, it stayed invisible); the error goes into the log
    let body; foldNow = null;
    try { body = p.build({ again }); } catch (err) {
      console.error(`panel ${id}: ${err && err.stack ? err.stack : err}`);
      refreshers = [];
      body = h('div', { class: 'stack' }, hint('This panel ran into a problem. Close it and try again (the log: Guide → Report a problem).'));
    }
    els.pop.append(
      h('div', { class: 'pop-head' }, iconEl(p.icon), h('span', { class: 'pop-title' }, p.title),
        p.tips ? UI.helpTip(p.title, p.tips) : null, // 4.3: a "?" with the handy things
        h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', 'data-key': 'Esc', onclick: closePop }, iconEl('x'))),
      h('div', { class: 'pop-body' }, body));
    let around = null;
    try { around = p.around ? p.around() : null; } catch (err) { console.error(`panel ${id}: ${err && err.stack ? err.stack : err}`); }
    els.pop.classList.toggle('with-sides', !!around); els.pop.classList.remove('os-docked'); els.pop.style.marginLeft = '';
    if (around) { const pb = els.pop.querySelector(':scope > .pop-body'); for (const el of around.els.filter(Boolean)) { if (pb && el.classList.contains('os-tabs')) pb.before(el); else els.pop.append(el); } // (YH31: Tab reaches the side tabs first, as they stand on screen; the cards after the panel)
      if (around.left) els.pop.style.marginLeft = `${around.left}px`; if (around.after) requestAnimationFrame(around.after); requestAnimationFrame(fitFlies); }
    if (foldNow && !foldNow.taken) { // (point 8) a fold's card: beside the side tabs where the panel has them, else close to its edge
      foldNow.wrap = foldNow.card; foldNow.card.classList.toggle('fold-near', !els.pop.querySelector(':scope > .os-tabs')); els.pop.append(foldNow.card);
    }
    if (foldNow && foldNow.wrap) foldNow.wrap._place = placeFold;
    requestAnimationFrame(placeCards); // (review 14 Dec, second walkthrough: one rule for every card beside the panel, placeBeside)
    if (!again) { els.pop.classList.remove('on'); void els.pop.offsetWidth; } // (Beta 3.68: another panel slides out from behind the rail again, not only the first)
    els.pop.classList.add('on');
    if (hintSig) showToolHint(false); // (YH32: a tab picked in the panel: the hint line follows it)
    const btn = anchor && anchor.offsetParent ? anchor : railButton(id);
    popWant = btn.getBoundingClientRect().top - els.stage.getBoundingClientRect().top - 6;
    els.pop.style.left = '0px'; // (Beta 3.68: against the rail, behind it)
    placePop(again); // (YS1: the same panel built anew glides to its new place; a new one is placed at once)
    clearOfPop(); // (UI audit VH2)
    scroller().scrollTop = scroll;
    if (focusWas) refocus(focusWas); // (YH7)
    renderRail();
  }
  // (YH7) what a focused control in a panel is, to find it again in the panel built anew: its kind, data-v and name,
  // else its place among the panel's controls
  const POP_FOCUS = 'button, input, select, textarea, [tabindex]';
  const focusName = (el) => `${el.tagName}|${el.dataset.v || ''}|${el.getAttribute('aria-label') || ''}|${el.dataset.v || el.getAttribute('aria-label') ? '' : el.textContent.trim()}`;
  function focusKeyOf(el) { return { name: focusName(el), at: [...els.pop.querySelectorAll(POP_FOCUS)].indexOf(el) }; }
  function refocus(k) {
    const all = [...els.pop.querySelectorAll(POP_FOCUS)];
    const el = all.find((x) => focusName(x) === k.name) || (k.at >= 0 ? all[k.at] : null);
    if (el && el.offsetParent && document.activeElement !== el) el.focus({ preventScroll: true });
  }
  // (7 Dec 2026: the Wet floor's card with More open ran past the screen's bottom) a card beside the panel that is
  // taller than the room under its top scrolls (the wheel, its scroll bar), and ends above the map bar as the panel does
  function fitFlies() {
    const sr = els.stage.getBoundingClientRect(); const roster = els.roster ? els.roster.getBoundingClientRect().height : 0;
    for (const f of els.pop.querySelectorAll('.os-fly:not(.out)')) {
      if (f.closest('.pop-dock')) continue;
      f.style.maxHeight = ''; f.classList.remove('fly-scroll');
      const room = Math.floor(sr.bottom - roster - 12 - f.getBoundingClientRect().top);
      if (room > 120 && f.scrollHeight > room + 1) { f.style.maxHeight = `${room}px`; f.classList.add('fly-scroll'); }
    }
  }
  // level with its rail button where it fits, but always above the map bar (also when it grows)
  let popWant = 10; let popHeld = null; // (YH7: popHeld, the top a panel built anew keeps while it fits)
  let glideT = 0;
  function placePop(glide) {
    if (!popId) return;
    const sr = els.stage.getBoundingClientRect();
    const roster = els.roster ? els.roster.getBoundingClientRect().height : 0;
    const ph = els.pop.getBoundingClientRect().height;
    const top = `${clamp(popHeld != null ? popHeld : popWant, 10, Math.max(10, sr.height - roster - ph - 12))}px`;
    if (popId === 'fx') {
      const bar = document.querySelector('#cmdk .ck-bar');
      const edge = els.pop.getBoundingClientRect().right;
      const rect = bar && bar.offsetParent && bar.getBoundingClientRect();
      const inset = rect && rect.left < edge + 166 && rect.right > edge
        ? Math.max(8, Math.ceil(rect.bottom + 6 - sr.top - parseFloat(top))) : 8;
      for (const rail of els.pop.querySelectorAll(':scope > .os-tabs')) rail.style.top = inset + 'px';
      const dock = els.pop.querySelector(':scope > .light-dock');
      if (dock) dock.style.top = (inset + els.pop.querySelector('.fx-groups').offsetHeight + 6) + 'px';
    }
    if (popId === 'spell') {
      const shapes = els.pop.querySelector('.sp-shapes');
      if (shapes) {
        const bar = document.querySelector('#cmdk .ck-bar');
        const rect = bar && bar.offsetParent && bar.getBoundingClientRect();
        const edge = els.pop.getBoundingClientRect().right;
        const clearance = rect && rect.left < edge + 66 && rect.right > edge ? rect.bottom - sr.top - parseFloat(top) + 6 : 0;
        const inset = Math.max(8, clearance);
        shapes.style.top = inset + 'px';
        for (const dock of els.pop.querySelectorAll('.sp-dock')) dock.style.top = (inset + shapes.offsetHeight + 6) + 'px';
      }
    }
    if (popId === 'grid') {
      const primary = els.pop.querySelector('.grid-modes-rail'), secondary = els.pop.querySelector('.grid-paint-tools');
      const bar = document.querySelector('#cmdk .ck-bar'), rect = bar && bar.offsetParent && bar.getBoundingClientRect();
      const edge = els.pop.getBoundingClientRect().right;
      const inset = rect && rect.left < edge + (secondary ? 134 : 66) && rect.right > edge ? Math.max(8, rect.bottom - sr.top - parseFloat(top) + 6) : 8;
      if (primary) primary.style.top = inset + 'px';
      if (secondary) secondary.style.top = inset + 'px';
      const dock = els.pop.querySelector('.grid-dock');
      if (dock && primary) dock.style.top = (inset + (secondary || primary).offsetHeight + 6) + 'px';
    }
    if (els.pop.style.top === top) return;
    // YS1: a fold or a pick that changes the height: the panel glides there (0.18 s) instead of jumping under the mouse
    els.pop.classList.toggle('pop-glide', !!glide && !!els.pop.style.top);
    clearTimeout(glideT); if (glide) glideT = setTimeout(() => { els.pop.classList.remove('pop-glide'); clearOfPop(); placeCards(); }, 240); // (VH2 measures where it ends; the cards' top-bar limit follows)
    els.pop.style.top = top;
  }
  function togglePop(id, btn) { if (id === 'talk') { if (Floats && Floats.isOpen('talk')) Floats.hide('talk'); else openPop('talk'); renderRail(); return; } if (popId === id) closePop(); else openPop(id, btn); } // (Second Builder: Conversation, a window)
  function closePop() {
    const was = popId; const keyIn = UI.keyOpener() && els.pop.contains(document.activeElement); // (YS17: closed from the keyboard inside it)
    if (popId === 'fx' && indoors()) { ui.fxMode = 'weather'; syncAreas(); updateBrushCursor(); } // (YF26: Indoors is dropped with the panel)
    if (popId === 'sound' && els.pop.querySelector('.snd-row .icon-btn.on')) Drawer.stopPreview(); // (YL21: a track heard on the PC stops with its panel)
    popId = null; popHeld = null;
    if (view) view.peekLight(null); // (YE30)
    popTicker = null;
    if (ui.tb && ui.tb !== 'home') ui.tb = 'home'; // the toolbox opens on its tiles next time
    refreshers = [];
    popLeave();
    els.pop.classList.remove('on', 'with-sides', 'os-docked'); els.pop.style.marginLeft = '';
    els.pop.innerHTML = '';
    renderRail();
    clearOfPop();
    if (keyIn && was) UI.giveBack(document.querySelector(`.rail-btn[data-id="${was}"]`)); // (YS17: the keyboard is back on its rail button)
  }
  // YS7: a closed panel slides back behind the rail as it came: an empty box of its size and look leaves (nothing in
  // it to find or click), the panel itself is closed at once
  function popLeave() {
    const p = els.pop;
    if (!p.classList.contains('on') || !p.offsetHeight || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const g = h('div', { class: 'pop-leave', 'aria-hidden': 'true' });
    Object.assign(g.style, { left: `${p.offsetLeft}px`, top: `${p.offsetTop}px`, width: `${p.offsetWidth}px`, height: `${p.offsetHeight}px` });
    p.after(g);
    const done = () => g.remove();
    g.addEventListener('animationend', done); setTimeout(done, 400);
  }
  // UI audit VH2: an open rail panel covered the Hotbar's first slots, the tool hint and the top bar in a small window:
  // they move right, just as far as they have to, and back when it closes
  function clearOfPop() {
    if (!els) return;
    if (Hot && Hot.place) Hot.place();
    const pop = popId && els.pop.classList.contains('on') ? els.pop : null;
    const right = pop ? pop.offsetLeft + Math.max(pop.offsetWidth, ...[...pop.children].filter((c) => !c.classList.contains('out')).map((c) => c.offsetLeft + c.offsetWidth)) : 0;
    const side = $('.fl-col', els.tctl) || els.tctl; // (Floors and Travel beside the table preview: "Send to table" never goes under them)
    for (const el of [els.hint, els.topbar]) {
      if (!el) continue;
      if (el.style.left) el.style.left = '';
      const w = el.offsetWidth; const host = el.offsetParent;
      if (!w || !host) continue;
      const at = host.clientWidth / 2 - w / 2;
      const end = side && side.offsetWidth ? side.getBoundingClientRect().left - host.getBoundingClientRect().left : host.clientWidth;
      const need = pop && pop.offsetParent === host && pop.offsetTop < el.offsetTop + el.offsetHeight ? Math.max(0, right + 10 - at) : 0;
      const by = Math.max(8 - at, Math.min(need, end - 8 - (at + w)));
      if (Math.abs(by) >= 1) el.style.left = `calc(50% + ${Math.round(by)}px)`;
    }
  }
  function refreshPop() {
    showToolHint(false); // (a tab or a mode of the tool changed: its hint follows)
    if (Floats && S && S.map) Floats.refresh();
    if (!popId) return;
    if (!S || !S.map) { closePop(); return; }
    for (const f of refreshers) f();
  }
  function bind(fn) { refreshers.push(fn); fn(); }

  // ---------- controls ----------
  // (YS9, YS15: the one slider of every panel, in ui.js: the number typed, a default back with one click)
  // (YC35: o.key, o.bind: a Layers row's own key and refresher; YE18: o.mark, a tick where something changes)
  function slider(o) { return UI.slider(o.bind || bind, o); }
  function toggle(o) {
    const input = h('input', { type: 'checkbox', role: 'switch' });
    input.addEventListener('change', () => o.set(input.checked));
    bind(() => { input.checked = !!o.get(); });
    return h('label', { class: 'ctl ctl-toggle', 'data-tip': o.tip || null }, h('span', { class: 'ctl-label' }, o.label), input, h('span', { class: 'switch' })); // (R8: o.tip, what a hint line said)
  }
  function seg(o) {
    const wrap = h('div', { class: `seg ${o.cls || ''}`, role: 'radiogroup', 'aria-label': o.label || '' });
    for (const opt of o.options) {
      wrap.append(h('button', {
        class: 'seg-btn', role: 'radio', dataset: { v: String(opt.value) }, 'data-tip': opt.tip || null, 'data-key': opt.key || null,
        'aria-label': opt.label || opt.tip || String(opt.value),
        onclick: () => { o.set(opt.value); paint(); }, // (Beta 3.1: shown at once, also when the choice only lives in the panel)
      }, opt.icon ? iconEl(opt.icon, opt.iconCls) : null, opt.label ? h('span', {}, opt.label) : null));
    }
    const paint = () => { const v = String(o.get()); for (const b of wrap.children) { const on = b.dataset.v === v; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); } UI.segRove(wrap); }; // (YS12.4: one Tab stop)
    UI.segKeys(wrap);
    (o.bind || bind)(paint); // (audit MENU-9: a card's own refresher)
    return o.label ? h('div', { class: 'ctl' }, h('span', { class: 'ctl-label' }, o.label), wrap) : wrap;
  }
  // a row of big icon tiles to pick a preset
  function tiles(list, get, set) {
    const wrap = h('div', { class: 'tiles' });
    for (const it of list) {
      wrap.append(h('button', { class: 'tile', dataset: { v: it.id }, 'data-tip': it.tip || null, 'aria-label': it.label, onclick: () => { set(it.id); paint(); } },
        iconEl(it.icon), h('span', {}, it.label)));
    }
    const paint = () => { const v = get(); for (const b of wrap.children) b.classList.toggle('on', b.dataset.v === v); };
    bind(paint);
    return wrap;
  }
  // (YS19) o.typed: true (a plain number, kept within o.min and o.max) or a function from the typed text to a value:
  // a click on the number lets you type it. Holding − or + keeps counting.
  const typedTime = (s) => { const m = /^\s*(\d+)\s*:\s*(\d{1,2})\s*$/.exec(String(s)); const n = m ? Number(m[1]) * 60 + Number(m[2]) : String(s).trim() ? Number(String(s).replace(',', '.')) * 60 : NaN; return Number.isFinite(n) ? clamp(Math.round(n), 5, 5940) : null; }; // (m:ss, or plain minutes)
  function stepper(o) {
    const out = h('output');
    const lab = h('span', { class: 'ctl-label' });
    const minus = UI.holdRepeat(h('button', { class: 'icon-btn', 'aria-label': `${o.name} smaller`, 'data-tip': o.minusTip || 'Smaller', 'data-key': o.minusKey || null }, iconEl('minus')), () => o.set(o.prev(o.get())));
    const plus = UI.holdRepeat(h('button', { class: 'icon-btn', 'aria-label': `${o.name} bigger`, 'data-tip': o.plusTip || 'Bigger', 'data-key': o.plusKey || null }, iconEl('plus')), () => o.set(o.next(o.get())));
    const take = o.typed === true ? (s) => { const n = Number(String(s).replace(/−/g, '-').replace(',', '.').replace(/[^0-9.+-]/g, '')); return String(s).trim() && Number.isFinite(n) ? clamp(n, o.min ?? -Infinity, o.max ?? Infinity) : null; } : typeof o.typed === 'function' ? o.typed : null;
    if (take) {
      out.classList.add('typed'); out.tabIndex = 0; out.dataset.tip = 'Click to type it';
      const edit = (e) => {
        e.preventDefault(); e.stopPropagation();
        const field = h('input', { type: 'text', class: 'ctl-type', inputmode: 'decimal', value: out.textContent.replace(/−/g, '-'), 'aria-label': o.name, spellcheck: 'false' });
        let over = false;
        const done = (ok) => {
          if (over) return; over = true;
          const v = ok ? take(field.value) : null;
          if (field.isConnected) field.replaceWith(out);
          if (v != null) o.set(v);
          out.textContent = o.fmt(o.get());
        };
        field.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') { ev.preventDefault(); done(true); } else if (ev.key === 'Escape') { ev.preventDefault(); done(false); } });
        field.addEventListener('blur', () => done(true));
        out.replaceWith(field); field.focus(); field.select();
      };
      out.addEventListener('click', edit);
      out.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') edit(e); });
    }
    (o.bind || bind)(() => { lab.textContent = typeof o.label === 'function' ? o.label() : o.label; out.textContent = o.fmt(o.get()); }); // (audit MENU-10)
    return h('div', { class: 'ctl ctl-stepper' }, lab, h('div', { class: 'stepper' }, minus, out, plus));
  }
  stepper.time = typedTime; // (YS19: for the steppers of a time)
  const btn = (label, iconName, onclick, opts = {}) => h('button', { class: `btn ${opts.kind || ''}`, onclick, 'data-tip': opts.tip || null, 'data-key': opts.key || null }, iconName ? iconEl(iconName) : null, label);
  const row = (...kids) => h('div', { class: 'ctl-row' }, ...kids);
  const hint = (text) => h('p', { class: 'hint' }, text);
  const pct = (v) => `${Math.round(v * 100)}%`;
  const sep = () => h('div', { class: 'pop-sep' });
  // (Beta 3.61) the frame of Effects and Draw for the other panels. Tools or groups stand on slide-out tabs at the
  // panel's side (list: [{ value, label, icon, tip, key }]; o.groups: groups, o.second: the column beside the groups)
  function sideTabs(list, get, set, o = {}) {
    const wrap = h('div', { class: `os-tools os-tabs${o.groups ? ' os-groups' : ''}${o.second ? ' os-tabs2' : ''} ${o.cls || ''}${o.again ? '' : ' slide'}`, role: 'radiogroup', 'aria-label': o.label || '' });
    list.forEach((t, i) => wrap.append(h('button', {
      class: 'tile', role: 'radio', dataset: { v: String(t.value) }, 'data-tip': t.tip || null, 'data-key': t.key || null, 'aria-label': t.label, style: `--i:${i}`,
      onclick: () => { set(t.value); paint(); },
    }, iconEl(t.icon, t.iconCls), h('span', {}, t.label))));
    const paint = () => { const v = String(get()); for (const b of wrap.children) { const on = b.dataset.v === v; b.classList.toggle(o.groups ? 'open' : 'on', on); b.setAttribute('aria-checked', on); } };
    bind(paint);
    return wrap;
  }
  // a card of settings that stands beside the panel; a fold (its row and its card); the panel's foot
  // (YC16) a card newly opened slides out from behind the panel, as the Effects cards do, and its ✕ slides it back
  let flyHad = [];
  const flyShut = (close) => (e) => { const c = e.currentTarget.closest('.os-fly'); if (!c || c.classList.contains('out')) return; c.classList.remove('slide'); c.classList.add('out'); setTimeout(close, 200); };
  const flyCard = (title, close, kids, past) => h('div', { class: `os-flywrap pop-flywrap${past ? ' past-parts' : ''}` }, h('div', { class: `os-fly pop-fly stack${flyHad.includes(title) ? '' : ' slide'}` },
    h('div', { class: 'os-fly-head' }, h('b', {}, title), h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', onclick: flyShut(close) }, iconEl('x'))), ...kids.filter(Boolean)));
  // (review 14 Dec 2026, point 8, Glinn: "I just keep finding myself overlooking the little drop downs … Let's go with
  // the fold out to the side") a fold is a row that reads as a button, its icon and an arrow to the right; a click
  // slides its content out as a card beside the panel, as Grid's Look does; again, its ✕ or Esc slides it back. One card
  // a panel; it stays as it was left while the app runs (ui.folds, as Grid's Look card)
  const FOLD_ICONS = { ltMore: 'adjustments-horizontal', mapFine: 'adjustments-horizontal', mapTurn: 'rotate', fogAreas: 'map-pin', fogSight: 'eye', wallsSight: 'eye', asLook: 'adjustments-horizontal', asFx: 'sparkles' };
  let foldNow = null; // (the open fold's card in this build: { key, row, card, taken })
  const foldKey = () => (popId && ui.folds[popId]) || null;
  function foldSet(key) {
    if (!popId) return;
    ui.folds[popId] = key || null;
    if (key && popId === 'fx') { ui.fxFly = false; ui.wxOpen = null; } // (one card at a time: the fold's goes in front)
    if (key && popId === 'oldschool' && OS.shutFly) OS.shutFly();
    openPop(popId);
  }
  function foldShut() {
    const c = els.pop.querySelector('.fold-fly:not(.out)'); const id = popId;
    if (!c) { foldSet(null); return; }
    c.classList.remove('slide'); c.classList.add('out'); setTimeout(() => { if (popId === id) foldSet(null); }, 200);
  }
  function popFold(key, label, ...kids) {
    const open = foldKey() === key;
    const row = h('button', { class: `fold-row${open ? ' open' : ''}`, dataset: { v: key }, 'aria-expanded': String(open), onclick: () => (open ? foldShut() : foldSet(key)) },
      iconEl(FOLD_ICONS[key] || 'dots'), h('span', { class: 'grow fold-label' }, label), iconEl('chevron-right'));
    if (open) {
      const card = flyCard(label, () => foldSet(null), kids, false);
      card.classList.add('fold-wrap'); card.firstElementChild.classList.add('fold-fly');
      foldNow = { key, row, card, taken: false };
    }
    return row;
  }
  // (point 8) a panel with a card of its own (Effects, Draw) takes the fold's card into its own place, or lets the
  // fold go when its own card was opened after it
  function foldTake() { if (!foldNow) return null; foldNow.taken = true; return foldNow.card.firstElementChild; }
  function foldDrop() { if (!foldNow) return; ui.folds[popId] = null; foldNow.row.classList.remove('open'); foldNow.row.setAttribute('aria-expanded', 'false'); foldNow = null; }
  // the fold's card level with its row (placeBeside)
  function placeFold() {
    const f = foldNow; if (!f || !f.wrap || !f.wrap.isConnected || !f.row.isConnected) return;
    placeBeside(f.wrap, { row: f.row, nudge: 8 });
  }
  // (review 14 Dec 2026, second walkthrough, Glinn: "I want it to be directly to the right of the map menu and flush at
  // the bottom" and "that rule, I would like that rule to apply to all menus") THE ONE RULE for every card beside a
  // panel (the folds' cards, Grid's and Assets' Look, Effects' cards and On this map, the spell card, Draw's cards):
  // 1. beside the panel (its wrap's --off: 10 px, or past the tabs); 2. level with its row (o.row; none: the panel's
  // top), but never below the panel's bottom edge: then its bottom is flush with the panel's (its foot included);
  // 3. a card taller than the panel reaches above it, never above the top bar (o.minTop: a lower limit of its own);
  // 4. above the map bar (fitFlies lets a card too tall for the room scroll). Positions are the wrap's top in the panel
  function placeBeside(wrap, o = {}) {
    if (!wrap || !wrap.isConnected) return false;
    const card = wrap.firstElementChild; if (!card || card.classList.contains('out')) return false; // (one sliding back stays where it was)
    card.style.maxHeight = ''; card.classList.remove('fly-scroll');
    const pr = els.pop.getBoundingClientRect(); const sr = els.stage.getBoundingClientRect(); const roster = els.roster ? els.roster.getBoundingClientRect().height : 0;
    const edge = els.pop.clientTop || 0; const ch = card.offsetHeight;
    const tb = els.topbar ? els.topbar.getBoundingClientRect() : null;
    const ceil = Math.max(sr.top, tb && tb.height ? tb.bottom : 0) + 6 - pr.top - edge; // (the top bar)
    let top = o.row && o.row.isConnected ? o.row.getBoundingClientRect().top - pr.top - edge - (o.nudge ?? 8) : 0;
    top = Math.min(top, pr.height - 2 * edge - ch); // (never below the panel's bottom edge: flush)
    top = Math.min(top, sr.bottom - roster - 12 - pr.top - edge - ch); // (above the map bar)
    top = Math.max(top, ceil, o.minTop ?? -Infinity);
    wrap.style.bottom = 'auto'; wrap.style.top = `${Math.round(top)}px`;
    return true;
  }
  // every card beside the open panel, again (built, the panel grown or shrunk, the window resized); a wrap with a rule
  // of its own (its row, Draw's drawer) brings it as wrap._place
  function placeCards() {
    if (!popId) return;
    for (const w of els.pop.querySelectorAll(':scope > .os-tabs3')) if (w._place) w._place(); // (Erase's column in Draw)
    for (const w of els.pop.querySelectorAll(':scope > .os-flywrap')) { if (w.classList.contains('docked')) continue; if (w._place) w._place(); else placeBeside(w); }
    fitFlies();
    if (Hot && Hot.place) Hot.place(); // (the bar was placed before the card had its place: the card lay on its first slots)
  }
  // how far down from the open panel's top there is room beside it: to the map bar
  const roomUnder = () => { const sr = els.stage.getBoundingClientRect(); return sr.bottom - (els.roster ? els.roster.getBoundingClientRect().height : 0) - 12 - els.pop.getBoundingClientRect().top - (els.pop.clientTop || 0); };
  const popFoot = (text, ...btns) => h('div', { class: 'row os-status' }, typeof text === 'string' ? h('span', { class: 'grow hint' }, text) : text, ...btns.filter(Boolean));
  const secLabel = (t) => h('span', { class: 'ctl-label pop-sec' }, t);

  // ---------- map popover ----------
  // (9 Dec 2026) the Ground: what lies under and around the map, on both screens (with Drop, far below). A tile lies
  // on the grid at its own size; a picture covers the table, at its real size when its name says how many squares it is.
  // (11 Dec 2026: a drawn map's alone, picked in Draw → Ground)
  async function setGround(it, kind, extra) {
    const m = map(); if (!m || !it || !it.path) return;
    // (9 Dec 2026: from Draw → Ground, Drop's Below with it: { below: 'ground' }; also when its "+" or Another … opened the Library)
    const more = extra || (ui.groundBelow ? { below: ui.groundBelow } : {}); ui.groundBelow = null;
    const G = m.grid || {}; const g = G.size > 0 ? G.size : 1;
    if (kind === 'tile') {
      const info = (typeof Oldschool === 'object' && Oldschool.tileInfo(it.builtin ? { rel: it.rel } : { rel: it.rel, path: it.path }, null)) || {};
      const sq = it.squares || info.squares || 2;
      await undoable('ground.set', { path: it.path, kind: 'tile', w: round(sq * g, 4), x: round(G.ox || 0, 4), y: round(G.oy || 0, 4), ...more }, 'Ground set');
      return;
    }
    const img = new Image(); img.src = it.url || UI.pathToUrl(it.path);
    try { await img.decode(); } catch { toast("That picture can't be read", { kind: 'error', ms: 2600 }); return; }
    const nw = img.naturalWidth; const nh = img.naturalHeight; if (!nw || !nh) return;
    const tr = view.tableRectInMap();
    const found = GridDetect.fromName(it.name, nw, nh);
    const w = found ? (nw / found.cell) * g : Math.max(tr.w, (tr.h * nw) / nh); const hh = (w * nh) / nw;
    await undoable('ground.set', { mapId: m.id, path: it.path, kind: 'picture', w: round(w, 4), x: round(tr.x + (tr.w - w) / 2, 4), y: round(tr.y + (tr.h - hh) / 2, 4), ...more }, 'Ground set');
  }
  function buildMapPop() {
    if (!ui.turnMode) { try { ui.turnMode = localStorage.getItem('turnMode') === 'picture' ? 'picture' : 'all'; } catch { ui.turnMode = 'all'; } }
    const videoBox = h('div', { class: 'stack' },
      slider({ label: 'Speed', def: 1, min: 0.25, max: 2, step: 0.05, get: () => map().bg && map().bg.rate, set: (v, k) => send(k, 'bg.update', { rate: v }), fmt: (v) => `${round(v, 2)}×` }));
    bind(() => { videoBox.hidden = !(map().bg && map().bg.kind === 'video'); });
    const tip = (el, t) => { el.dataset.tip = t; return el; };
    const size = tip(slider({
      // relative to "fit to table": 0 = fit, +1 = twice as big
      label: 'Size', min: -2, max: 3, step: 0.001, // (GM8: its number is inches on the table, not the slider's own value; YC32: typed as the width in inches)
      typed: { show: (v) => { const f = fitView(); const p = view.bgPlacement(); return f && p ? p.w * f.zoom * 2 ** v : v; }, take: (n) => { const f = fitView(); const p = view.bgPlacement(); return f && p && n > 0 ? Math.log2(n / (p.w * f.zoom)) : 0; } },
      get: () => { const f = fitView(); return f ? Math.log2(zoom() / f.zoom) : null; },
      set: (v, k) => { const f = fitView(); if (f) zoomAround(f.zoom * 2 ** v, null, k); },
      fmt: () => { const p = view.bgPlacement(); return p ? `${round(p.w * curView().zoom, 1)} × ${round(p.h * curView().zoom, 1)}″` : ''; },
    }), 'Drag the map to move it, Alt + wheel to scale it');
    // turning: the slider, quarter turns, back to 0°, straighten to the grid, and what turns along
    const turn = tip(slider({ label: 'Turn', def: 0, min: -180, max: 180, step: 0.5, get: () => (map().bg ? view.bgTurn() : null), set: (v, k) => turnMap(v, k), fmt: (v) => `${round(v, 1)}°` }),
      'Any angle. Ctrl + wheel over the map: 15°, with Shift 1°');
    const zero = btn('0°', 'arrow-back-up', () => turnMap(0), { tip: 'Back to 0°' });
    // (Glinn 25 Dec 2026) a drawn map: only the quarter turns, and always everything: its drawing turns with it
    const drawn = () => !!(map() && map().os);
    bind(() => { zero.hidden = drawn(); zero.disabled = !map().bg || !view.bgTurn(); });
    const straight = btn('Straighten to the grid', 'grid-4x4', straighten, { kind: 'wide', tip: 'Turns the map so its grid runs along the table edges' });
    bind(() => { straight.hidden = !map().bg || drawn() || Math.abs(gridTilt()) < 0.05; });
    const quarter = row(
      btn('90°', 'rotate', () => quarterTurn(-1), { tip: 'A quarter turn to the left' }),
      btn('90°', 'rotate-clockwise', () => quarterTurn(1), { tip: 'A quarter turn to the right' }),
      zero);
    const mode = seg({ label: 'Turns', cls: 'seg-2', options: [
      { value: 'all', label: 'Everything', tip: 'Everything on the map turns together' },
      { value: 'picture', label: 'Only the picture', tip: 'Only the picture turns; what you placed stays where it is' }],
    get: () => ui.turnMode, set: (v) => { ui.turnMode = v; try { localStorage.setItem('turnMode', v); } catch {} refreshPop(); } });
    bind(() => { turn.hidden = drawn(); mode.hidden = drawn(); });
    // (Beta 3.61) a banner with the map's picture, its name and its size on the table; the looks as pictures of this
    // map; the colour sliders and the turning in folds; the foot compares with the original
    const cap = h('div', { class: 'cap' });
    const pic = h('img', { class: 'pop-ban-pic', alt: '', draggable: false });
    const pickPic = () => Drawer.open({ filter: 'maps', purpose: 'replace', back: { pop: 'map' } });
    const replBtn = btn('Replace', 'refresh', pickPic, { kind: 'small', tip: 'Pick another picture for this map' });
    const pickBtn = btn('Pick a picture', 'photo', pickPic, { kind: 'small', tip: 'Pick a picture for this map from the library' });
    const fileBtn = btn('Choose a file', 'folder', async () => { const mapId = S.editMapId; const r = await ts.library('import', { cat: 'maps' }); if (r && r.ok && r.items[0]) cmd('bg.set', { mapId, path: r.items[0].path }); else if (r && r.error) toast(r.error, { kind: 'error' }); }, { kind: 'small', tip: 'Pick a map anywhere on this computer: it is copied into the library' });
    const ban = h('div', { class: 'os-prev pop-ban map-ban', dataset: { flash: 'bg' } }, pic,
      h('span', { class: 'pop-ban-btn' }, replBtn, pickBtn, fileBtn), cap);
    bind(() => { const none = !map().bg; replBtn.hidden = none || drawn(); pickBtn.hidden = !none || drawn(); fileBtn.hidden = !none || drawn(); }); // (YC32: with no picture yet, the buttons say so) (Glinn 25 Dec 2026: a drawn map's picture is its drawing's: none of the three)
    const L = buildLookBox();
    let picSig = null;
    bind(() => {
      const bg = map() && map().bg; const broken = view.broken.has('bg');
      const pl = bg ? view.bgPlacement() : null;
      const text = !bg ? (drawn() ? '' : 'pick a picture or a video') : broken ? 'file missing' : pl ? `${round(pl.w * curView().zoom, 1)} × ${round(pl.h * curView().zoom, 1)}″ on the table` : '';
      const sig = JSON.stringify([bg && bg.name, text]);
      if (cap.dataset.sig !== sig) { cap.dataset.sig = sig; cap.replaceChildren(h('b', { class: `ellipsis${broken ? ' danger-text' : ''}` }, bg ? bg.name : drawn() ? 'Nothing drawn yet' : 'No background yet'), text); }
      // its picture: a drawn map's own (it changes as you draw), else the library's small one
      const ps = bg && !broken ? `${bg.path}|${bg.os || ''}` : '';
      if (ps === picSig) return;
      picSig = ps;
      const show = (url) => { if (picSig !== ps) return; for (const im of [pic, ...L.pics]) { if (url) im.src = url; else im.removeAttribute('src'); im.hidden = !url; } };
      if (!ps) show(null); else if (bg.os && bg.url && bg.kind === 'image') show(bg.url); else { show(null); Thumbs.get(bg.path, bg.kind).then((u) => show(u || (bg.kind === 'image' ? bg.url : null))); }
    });
    const twoBtns = h('div', { class: 'pop-two' },
      btn('Fit to table', 'maximize', fitTable, { tip: 'Show the whole map on the table' }),
      btn('Scale to 1 inch', 'ruler-measure', oneInch, { tip: 'Scale the map so one grid cell is one inch on the table' }));
    const over = btn('Draw over it', 'pencil', () => drawOver(), { kind: 'wide map-over', tip: 'The picture goes under a drawing; its walls and doors stay' }); // (1 Jan 2027)
    bind(() => { const bg = map() && map().bg; over.hidden = drawn() || !bg || bg.kind !== 'image' || view.broken.has('bg'); });
    // (11 Dec 2026, Glinn: "We don't need the ground option here anymore given that we can set everything in the drop and
    // rise effect now. You can leave it for the oldschool tool") no Ground here: a drawn map has it in Draw → Ground
    const has = h('div', { class: 'stack map-has' }, size, twoBtns, over, videoBox,
      h('div', { class: 'ctl' }, secLabel('Colours'), L.presets),
      popFold('mapFine', 'Fine-tune the colours', ...L.sliders),
      popFold('mapTurn', 'Turn the map', mode, turn, quarter, straight)); // (YC32: what turns, first)
    bind(() => { has.hidden = !map().bg; });
    return h('div', { class: 'stack map-pop' }, ban, has, popFoot(L.now, L.peekBtn, L.reset));
  }
  // 4.5: the map's colours: presets, four sliders, hold to see the original (on this screen and the TV)
  const LOOK_PRESETS = [
    { id: 'natural', label: 'Natural', tip: 'The picture as it is', v: null },
    { id: 'vivid', label: 'Vivid', tip: 'Richer colours, a little more contrast', v: { bright: 1.03, contrast: 1.12, sat: 1.4, warm: 0.05 } },
    { id: 'muted', label: 'Muted', tip: 'Softer, quieter colours', v: { bright: 0.98, contrast: 0.92, sat: 0.6, warm: 0 } },
    { id: 'grim', label: 'Grim', tip: 'Darker, colder, drained: a place where something went wrong', v: { bright: 0.8, contrast: 1.15, sat: 0.45, warm: -0.3 } },
    { id: 'sepia', label: 'Sepia', tip: 'An old picture: warm and nearly without colour', v: { bright: 1, contrast: 1.02, sat: 0.2, warm: 0.75 } },
    { id: 'cold', label: 'Cold', tip: 'Winter, a frozen cave, the north', v: { bright: 0.96, contrast: 1.05, sat: 0.8, warm: -0.65 } },
  ];
  let lookSwatches = null;
  function lookSwatchDefs() { // the presets' own filters, for their little sample chips
    if (lookSwatches) return;
    const NS = 'http://www.w3.org/2000/svg';
    lookSwatches = document.createElementNS(NS, 'svg');
    lookSwatches.setAttribute('width', '0'); lookSwatches.setAttribute('height', '0'); lookSwatches.style.position = 'absolute';
    for (const P of LOOK_PRESETS) {
      const m = SceneView.lookOf(P.v);
      if (!m) continue;
      const f = document.createElementNS(NS, 'filter'); f.id = `look-chip-${P.id}`; f.setAttribute('color-interpolation-filters', 'sRGB');
      const cm = document.createElementNS(NS, 'feColorMatrix'); cm.setAttribute('type', 'matrix'); cm.setAttribute('values', m.join(' '));
      f.append(cm); lookSwatches.append(f);
    }
    document.body.append(lookSwatches);
  }
  function buildLookBox() {
    lookSwatchDefs();
    const L = () => (map() && map().look) || {};
    const val = (k, d) => { const v = L()[k]; return Number.isFinite(v) ? v : d; };
    const pics = [];
    const presets = h('div', { class: 'look-presets pics' }, ...LOOK_PRESETS.map((P) => {
      const im = h('img', { alt: '', draggable: false, style: P.v ? `filter:url(#look-chip-${P.id})` : '' }); pics.push(im);
      return h('button', { class: 'look-chip', dataset: { v: P.id }, 'data-tip': P.tip, onclick: () => (P.v ? cmd('bg.look', { ...P.v, preset: P.id }) : cmd('bg.look', { reset: true })) }, im, h('span', {}, P.label));
    }));
    const now = h('span', { class: 'grow hint look-now' });
    bind(() => {
      const cur = map() && map().look ? map().look.preset || 'custom' : 'natural';
      for (const b of presets.children) b.classList.toggle('on', b.dataset.v === cur);
      const P = LOOK_PRESETS.find((x) => x.id === cur);
      const t = !(map() && map().bg) ? '' : `Colours: ${P ? P.label.toLowerCase() : 'your own'}`;
      if (now.textContent !== t) now.textContent = t;
    });
    const pct = (v) => `${Math.round(v * 100)}%`;
    const sl = (label, k, min, max, d, fmt, tip, typed) => { const e = slider({ label, min, max, step: 0.01, def: d, get: () => val(k, d), set: (v, key) => send(key, 'bg.look', { [k]: v }), fmt, ...(typed ? { typed } : {}) }); if (tip) e.dataset.tip = tip; return e; };
    const peek = (on) => { view.setPeek(on); cmd('look.peek', { on }); peekBtn.classList.toggle('on', on); };
    const peekBtn = btn('Original', 'eye', () => {}, { kind: 'small look-peek', tip: 'Hold the button to see the map without its colours, here and on the table' });
    peekBtn.addEventListener('pointerdown', (e) => { if (e.button === 0) { peekBtn.setPointerCapture(e.pointerId); peek(true); window.addEventListener('pointerup', () => { if (view.peek) peek(false); }, { once: true, capture: true }); } }); // (audit 25 Dec 2026: also when the panel closed meanwhile: the map stayed without its colours)
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) peekBtn.addEventListener(t, () => { if (view.peek) peek(false); });
    const reset = btn('Reset colours', 'arrow-back-up', () => cmd('bg.look', { reset: true }), { kind: 'small look-reset', tip: 'The picture as it is' }); // (YC32: it resets only the colours)
    bind(() => { const none = !(map() && map().bg); const plain = !(map() && map().look); reset.disabled = plain; peekBtn.disabled = plain; reset.hidden = none; peekBtn.hidden = none; });
    return { presets, pics, now, peekBtn, reset, sliders: [
      sl('Brightness', 'bright', 0.4, 1.6, 1, pct),
      sl('Contrast', 'contrast', 0.5, 1.6, 1, pct),
      sl('Saturation', 'sat', 0, 2, 1, (v) => (v < 0.01 ? 'Grey' : pct(v))),
      sl('Warmth', 'warm', -1, 1, 0, (v) => (Math.abs(v) < 0.01 ? 'Neutral' : v > 0 ? `Warmer ${Math.round(v * 100)}` : `Cooler ${Math.round(-v * 100)}`), 'Left: cooler, bluer. Right: warmer, more golden', { show: (v) => Math.round(v * 100), take: (n) => n / 100 })] }; // (GM8: 50 is "Warmer 50", −50 "Cooler 50")
  }
  // Turn the map to an angle: everything around the middle of the table, or only the picture around its centre.
  function turnMap(to, key) {
    const m = map();
    const p = view.bgPlacement();
    if (!m || !m.bg || m.os || !p) return; // (a drawn map: quarterTurn only)
    const t = view.tableRectInMap();
    const payload = { to: normAngle(to), mode: ui.turnMode === 'picture' ? 'picture' : 'all', center: { x: p.x + p.w / 2, y: p.y + p.h / 2 }, pivot: { x: t.x + t.w / 2, y: t.y + t.h / 2 } };
    if (key) send(key, 'bg.turn', payload); else cmd('bg.turn', payload);
  }
  // a quarter turn (1 to the right, -1 to the left). A drawn map turns by quarters only, its drawing with it, and counts from
  // where it lies when the turn arrives: a second click while its new picture is being painted turns it on, not back
  function quarterTurn(n) {
    if (!map() || !map().os) { turnMap(view.bgTurn() + 90 * n); return; }
    const t = view.tableRectInMap();
    cmd('bg.turn', { by: 90 * n, pivot: { x: t.x + t.w / 2, y: t.y + t.h / 2 } });
  }
  // the map's grid runs along the table edges: everything turns by the grid's tilt (the grid ends at 0°)
  // how far the grid is off the table edges (a square grid repeats every 90°, a hex grid every 60°)
  function gridTilt() {
    const g = grid(); const per = 90;
    if (Geom.isHex(g)) return Geom.hexUpright(g).angle; // (26 Dec 2026: rows turned by a quarter are columns that lie straight, not rows 30 degrees off)
    let a = (((g.angle || 0) % per) + per) % per;
    if (a > per / 2 + 1e-6) a -= per;
    return a;
  }
  function straighten() {
    const a = gridTilt();
    if (!map().bg || map().os || Math.abs(a) < 0.05) return;
    const p = view.bgPlacement(); const t = view.tableRectInMap();
    const mapId = S.editMapId;
    cmd('bg.turn', { to: normAngle(view.bgTurn() - a), mode: 'all', center: { x: p.x + p.w / 2, y: p.y + p.h / 2 }, pivot: { x: t.x + t.w / 2, y: t.y + t.h / 2 } })
      .then((r) => r && r.ok !== false && toast('Straightened: the grid runs along the table edges', { undo: () => cmd('history.undo', { mapId, step: r.step }) })); // (bug hunt GM9, 30 Nov 2026: this map, whichever is open when Undo is clicked)
  }

  // The view that shows the whole background on the table.
  function fitView() {
    const p = view.bgBox();
    if (!p) return null;
    const t = tableIn();
    const z = Math.min(t.w / p.w, t.h / p.h);
    return { zoom: z, x: (t.w - p.w * z) / 2 - p.x * z, y: (t.h - p.h * z) / 2 - p.y * z };
  }
  // Zoom the map so the point under `at` (table inches) stays put.
  function zoomAround(z, at, key) {
    const v = curView();
    z = clamp(z, 0.05, 20);
    const t = tableIn();
    const c = at || { x: t.w / 2, y: t.h / 2 };
    const mx = (c.x - v.x) / v.zoom; const my = (c.y - v.y) / v.zoom;
    sendView(key || 'view-zoom', { zoom: z, x: c.x - mx * z, y: c.y - my * z });
  }
  // (YC18, YC20) the grid was never matched to the print: no match, no grid found, no walls file, still as a new map has it
  function gridUnmatched(m = S && S.map) {
    const g = m && m.grid;
    return !!(g && m.bg && !m.os && !g.matched && !g.file && g.size === 1 && !g.ox && !g.oy && !g.angle);
  }
  async function oneInch() {
    if (!S.map) return;
    if (gridUnmatched()) { toast('Match the print first', { kind: 'error', ms: 6000, action: { label: 'Match the print', run: fitGridNow } }); return; } // (YC20)
    // (audit 25 Dec 2026: sent as one change, so its Undo names its own step: it took back whatever was done last on the map)
    const v = curView(); const t = tableIn(); const z = clamp(1 / grid().size, 0.05, 20); const k = z / v.zoom;
    const r = await cmd('view.update', { zoom: z, x: t.w / 2 - (t.w / 2 - v.x) * k, y: t.h / 2 - (t.h / 2 - v.y) * k });
    if (r && r.ok) toast('Map scaled: one grid cell is now one inch on the table.', { undo: () => cmd('history.undo', { mapId: r.mapId, step: r.step }) });
  }
  // (YC32) Fit to table says so, with Undo, as Scale to 1 inch does
  async function fitTable() {
    const f = fitView(); const mapId = S.editMapId;
    if (!f) return;
    const r = await cmd('view.update', f);
    if (r && r.ok !== false) toast('Map fits the table.', { undo: () => cmd('history.undo', { mapId, step: r.step }) }); // (audit 25 Dec 2026: its own step)
  }

  // ---------- fog popover ----------
  // (Beta 3.61) Brush, Box and Room stand at the side; Reveal and Cover are two tiles; the marked areas fold away
  // until there are some
  let fogSides = null;
  function buildFogPop(o = {}) {
    const shapes = sideTabs([
      { value: 'brush', label: 'Brush', icon: 'brush', tip: 'Paint the fog away, or back ([ and ] size the brush)' },
      { value: 'lasso', label: 'Lasso', icon: 'lasso', tip: 'Draw round what opens or closes' },
      { value: 'rect', label: 'Box', icon: 'square', tip: 'Drag a rectangle (or hold Shift while dragging with the brush)' },
      { value: 'room', label: 'Room', icon: 'door', tip: 'Click inside a room: it opens up to its walls and closed doors (needs walls, W)' }],
    () => (ui.fogShape === 'area' ? '' : ui.fogShape), (v) => { setTool('fog'); setFogShape(v); }, { cls: 'side-tools fog-shapes', again: o.again, label: 'Shape' });
    hotTiles(shapes, fogHot);
    const roomTab = shapes.querySelector('[data-v="room"]'); const roomTip = roomTab && roomTab.dataset.tip;
    if (roomTab) bind(() => { const none = !(map().walls || []).length; roomTab.style.opacity = none ? '0.5' : ''; roomTab.dataset.tip = none ? 'No walls yet' : roomTip; }); // (YE16: greyed until there are walls)
    fogSides = { els: [shapes] };
    const noWalls = () => !Vision.blockers(map()).length;
    const modes = hotTiles(tiles([{ id: 'reveal', label: 'Reveal', icon: 'eye' }, { id: 'cover', label: 'Cover', icon: 'cloud-fog' }], () => ui.fogMode, (v) => { ui.fogMode = v; setTool('fog'); }), fogHot);
    modes.classList.add('pop-tiles', 'n2', 'fog-modes');
    modes.children[0].dataset.key = 'R'; modes.children[1].dataset.key = 'C';
    const n = () => (map().areas || []).length;
    // (review 14 Dec, point 8: the fold is a card beside the panel now; it no longer opens by itself once there are areas,
    // its row counts them)
    const areas = popFold('fogAreas', 'Marked areas', areaSection());
    const sum = areas.querySelector('.fold-label');
    bind(() => { const t = n() ? `Marked areas · ${n()}` : 'Marked areas'; if (sum.textContent !== t) sum.textContent = t; });
    // YE7: every sight setting in one place, beside the fog (the same settings stay where they were too)
    const sight = popFold('fogSight', 'Sight',
      toggle({ label: 'Walls stop sight and light', get: () => map().vision.on, set: (v) => cmd('vision.update', { on: v }) }),
      slider({ label: 'Explored, out of sight', min: 0, max: 1, step: 0.05, get: () => map().vision.dim, set: (v, k) => send(k, 'vision.update', { dim: v }), fmt: Vision.dimWord }),
      toggle({ label: 'Tokens out of sight', get: () => !!map().vision.toks, set: (v) => cmd('vision.update', { toks: v }), tip: 'On: the TV also shows the tokens the party does not see right now. Player tokens always show' }),
      toggle({ label: 'Remember lit areas', get: () => map().light.memory, set: (v) => cmd('light.update', { memory: v }) }),
      greyIf(() => !map().light.memory, row(btn('Forget lit areas', 'eraser', () => undoable('light.forget', {}), { kind: 'small', tip: 'What the lights showed goes dark again' }))), // (YE17: named for what it empties, greyed while Remember lit areas is off; the fog's explored ground is not touched. Review 14 Dec, second walkthrough: moved here from Map light → More, right under Remember lit areas)
      map().os ? slider({ label: 'Rock behind walls', min: 0, max: 4, step: 0.5, get: () => (map() && map().vision ? map().vision.rock ?? Vision.ROCK : null), set: (v, k) => send(k || 'os-rock', 'vision.update', { rock: v }), fmt: (v) => (v > 0 ? `${v} ${v === 1 ? cellWord() : cellsWord().toLowerCase()}` : 'off') }) : null,
      row(btn('Party marker', 'users-group', () => { setTool('party'); openPop('party'); }, { kind: 'small', key: 'U' })));
    return h('div', { class: 'stack fog-pop' },
      Hotbar.offer(toggle({ label: 'Fog on this map', get: () => map().fog.enabled, set: (v) => fogSwitch(v) }), fogHot('toggle')),
      modes,
      dimIf(() => ui.fogShape === 'brush', slider({ label: 'Brush size', min: 0.5, max: 8, step: 0.25, get: () => ui.brushIn, set: (v) => { ui.brushIn = v; peekBrush(); }, fmt: (v) => `${v}″` })),
      dimIf(() => ui.fogShape === 'brush' && !noWalls(), toggle({ label: 'Stop at walls', get: fogWalls, set: (v) => sendSettings({ fogWalls: v }) })),
      h('div', { class: 'pop-two' }, Hotbar.offer(btn('Reveal all', 'eye', () => revealAll()), fogHot('reveal-all')), Hotbar.offer(btn('Cover all', 'cloud-fog', () => undoable('fog.base', { base: 'cover' })), fogHot('cover-all'))), // (YE16: in the order of the tiles above)
      areas, sight);
  }

  const fogWalls = () => !(S && S.settings && S.settings.fogWalls === false); // (25 Dec 2026: the brush stops at walls and closed doors)
  // one move of a brush that stops at walls: the dabs it leaves. A slip over a wall is held on this side; a hand that
  // means to go there (further than the brush reaches, or than a square) starts anew behind it.
  function fogDabs(d, p, first) {
    const m = map(); const L = Math.hypot(p.x - d.last.x, p.y - d.last.y);
    let n = first ? 1 : Math.max(1, Math.ceil(L / (d.r / 3)));
    if (!first && !d.none && Vision.between(m, d.last.x, d.last.y, p.x, p.y)) { if (L < Math.min(d.r, m.grid.size || 1)) return; n = 1; }
    let made = false; for (let i = 1; i <= n; i++) { const q = Vision.dab(m, d.last.x + ((p.x - d.last.x) * i) / n, d.last.y + ((p.y - d.last.y) * i) / n, d.r); if (q) { d.polys.push(q); made = true; } } // (null: right on a wall)
    d.none = (first || d.none) && !made; // (pressed right on a wall: the stroke begins where the hand goes from there)
    d.last = p;
  }
  // the lasso: its line, and the outline of what it will open or cover
  function growLasso(d, now) {
    if (d.raf && !now) return;
    if (d.raf) { cancelAnimationFrame(d.raf); d.raf = 0; }
    const go = () => {
      d.raf = 0; if (!map()) return;
      const ring = d.pts.length >= 6 ? Vision.dpRing(d.pts, (grid().size || 1) * 0.02).map((v) => round(v, 3)) : null;
      d.rings = !ring || ring.length < 6 ? [] : [ring]; // (Glinn 26 Dec 2026: "just like a regular lasso": the walls count for the brush only)
      view.setAreaDraft(d.pts.slice()); view.setRoomPreview(d.rings.length ? { rings: d.rings, mode: d.mode, n: d.pts.length } : null);
    };
    if (now) go(); else d.raf = requestAnimationFrame(go);
  }
  const endLasso = () => { view.setRoomPreview(null); view.setAreaDraft(null); };
  function setFogShape(v) {
    ui.markRoom = false; // (YE25)
    if (v === 'area' && ui.fogShape !== 'area') ui.fogShapeBefore = ui.fogShape; // back to it once the area is marked
    ui.fogShape = v;
    if (v !== 'area') settleArea(); // (VG3)
    view.setRoomPreview(null);
    refreshPop(); updateBrushCursor(); showToolHint();
  }

  // ---------- rooms and marked areas: revealed in one click ----------
  const roomCache = { key: '', res: null, sig: '' };
  // the walled room around a spot (or null): an already found room answers for every spot inside it
  function roomAt(pt) {
    const m = map();
    if (!m || !m.walls || m.walls.length < 3) return null;
    const sig = `${m.id}|${Vision.wallSig(m)}`;
    const c = (m.grid.size || 1) / 8;
    const key = `${sig}|${Math.floor(pt.x / c)},${Math.floor(pt.y / c)}`;
    if (roomCache.key === key) return roomCache.res;
    if (roomCache.sig === sig && roomCache.res && Vision.inRings(roomCache.res.rings, pt.x, pt.y)) return roomCache.res;
    const res = Vision.room(m, pt.x, pt.y);
    Object.assign(roomCache, { key, res, sig });
    return res;
  }
  // the marked area under a spot (the last marked wins where they overlap)
  const areaAt = (pt) => [...(map().areas || [])].reverse().find((a) => Vision.inRings(a.rings, pt.x, pt.y)) || null;
  function revealRings(rings, mode, at, name, area) { // (YE16: "Crypt revealed · Undo")
    return undoable('fog.op', { mode, shape: 'poly', rings, anim: at ? { x: at.x, y: at.y } : null, name: name || null, area: area || null }, name ? null : mode === 'cover' ? 'Room covered' : 'Room revealed');
  }
  async function markArea(rings, suggest) {
    const n = (map().areas || []).length + 1; const mapId = S.editMapId; // (audit 25 Dec 2026: marked on the map it was drawn on)
    const name = await askText('Name this area', suggest || `Area ${n}`, { ok: 'Mark it' });
    if (!name) return;
    const r = await cmd('area.add', { mapId, name, rings });
    if (r && r.ok) toast(`${name} marked: right-click inside it, then Reveal ${name}`, { ms: 4500 });
  }
  // drawing an area: click its corners, double-click or Enter to finish
  function addAreaPoint(pt) {
    if (!ui.areaPts) ui.areaTool = ui.tool === 'grid' ? 'grid' : 'fog'; // (11 Dec 2026: the Grid's Shape draws the same way)
    ui.areaPts = ui.areaPts || [];
    const n = ui.areaPts.length;
    if (n >= 2 && Math.hypot(pt.x - ui.areaPts[n - 2], pt.y - ui.areaPts[n - 1]) < grid().size * 0.08) return; // the second click of a double-click
    ui.areaPts.push(round(pt.x, 3), round(pt.y, 3));
    view.setAreaDraft(ui.areaPts.slice());
  }
  function finishArea() {
    const pts = ui.areaPts;
    if (!pts) return false;
    ui.areaPts = null;
    view.setAreaDraft(null);
    const forGrid = ui.areaTool === 'grid'; ui.areaTool = null;
    if (forGrid) { if (pts.length >= 6) gridRings([pts], ui.areaMode || ui.gridMode); else toast('A shape needs at least three corners.'); return true; }
    if (pts.length >= 6) { markArea([pts]); setFogShape(ui.fogShapeBefore || 'brush'); } else toast('An area needs at least three corners.');
    return true;
  }
  function cancelArea() { if (ui.areaPts) { ui.areaPts = null; ui.areaTool = null; view.setAreaDraft(null); } }
  // UI audit VG1: the last corner of a half-drawn area goes (Backspace, Delete, Ctrl Z); with none left, the draft
  function areaBack() {
    if (!ui.areaPts) return false;
    ui.areaPts.length = Math.max(0, ui.areaPts.length - 2);
    view.setAreaDraft(ui.areaPts.length ? ui.areaPts.slice() : null);
    if (!ui.areaPts.length) ui.areaPts = null;
    return true;
  }
  // UI audit VG3: another tool or another shape with an area half drawn: from three corners it is marked (as Enter
  // does), with fewer it goes and says why (it used to go without a word)
  function settleArea() { if (ui.areaPts) finishArea(); }
  // UI audit VF1 (Glinn: ask first): a small "sure?" at a spot, as a door asks before it opens (Enter or Y: yes; Esc,
  // N or a click elsewhere: no)
  let smallAsk = null;
  function closeSmallAsk() { if (!smallAsk) return; smallAsk.el.remove(); document.removeEventListener('keydown', smallAsk.key, true); document.removeEventListener('pointerdown', smallAsk.out, true); smallAsk = null; }
  // YS4: { safe: true } when a yes cannot be undone (the whole map shown): No has the focus, Enter means No, only Y or a
  // click on Yes goes ahead
  function askAt(x, y, text, go, o = {}) {
    closeSmallAsk();
    const yes = h('button', { class: 'btn small primary', onclick: () => { closeSmallAsk(); go(); } }, 'Yes');
    const no = h('button', { class: 'btn small', onclick: closeSmallAsk }, 'No');
    const el = h('div', { class: 'door-ask', role: 'dialog', 'aria-label': text }, h('b', {}, text), h('div', { class: 'door-ask-btns' }, yes, no));
    document.body.append(el);
    const b = el.getBoundingClientRect();
    el.style.left = `${round(clamp(x - b.width / 2, 8, innerWidth - b.width - 8))}px`;
    const above = y - b.height - 14;
    el.style.top = `${round(above > 8 ? above : y + 14)}px`;
    const me = { el,
      key: (e) => { const k = e.key.toLowerCase(); if (k === 'y' || (k === 'enter' && !o.safe)) { e.preventDefault(); e.stopPropagation(); closeSmallAsk(); go(); } else if (k === 'escape' || k === 'n' || k === 'enter') { e.preventDefault(); e.stopPropagation(); closeSmallAsk(); } },
      out: (e) => { if (!el.contains(e.target)) closeSmallAsk(); } };
    smallAsk = me;
    document.addEventListener('keydown', me.key, true);
    setTimeout(() => { if (smallAsk === me) document.addEventListener('pointerdown', me.out, true); }, 0);
    (o.safe ? no : yes).focus();
  }
  // "Reveal all" while the map is on the table: the players would see all of it, and Undo cannot un-show it
  function revealAll() {
    const go = () => undoable('fog.base', { base: 'clear' });
    if (!(isLive() && map() && map().fog.enabled)) { go(); return; }
    const at = lastPress && performance.now() - lastPress.t < 600 ? lastPress : { x: innerWidth / 2, y: innerHeight * 0.4 };
    askAt(at.x, at.y, 'Reveal the whole map on the table?', go, { safe: true });
  }
  // YE1: the fog switched off on a live map shows the players everything: ask first, and Undo brings it back
  function fogSwitch(on, said) {
    const m = map();
    if (!m || m.fog.enabled === !!on) return;
    if (on || !isLive()) { cmd('fog.enabled', { enabled: !!on }).then((x) => { if (said && x && x.label) toast(x.label, { ms: 1400 }); }); return; }
    refreshPop(); // (the switch stays on until the answer)
    const at = lastPress && performance.now() - lastPress.t < 600 ? lastPress : { x: innerWidth / 2, y: innerHeight * 0.4 };
    askAt(at.x, at.y, 'Show the whole map on the table?', () => undoable('fog.enabled', { enabled: false }, 'Fog off'), { safe: true });
  }
  let roomHover = 0; let roomShown = null;
  function fogHover(pt) {
    if (ui.tool === 'grid' ? ui.gridShape === 'shape' : ui.fogShape === 'area') { if (ui.areaPts) view.setAreaDraft([...ui.areaPts, pt.x, pt.y]); return; }
    const gridOn = ui.tool === 'grid';
    if ((gridOn ? ui.gridShape : ui.fogShape) !== 'room') return;
    // UI audit VF2: the outline never shows a room the pointer has left (a quick click revealed the room under the
    // pointer while the one before was still outlined)
    if (roomShown && !Vision.inRings(roomShown, pt.x, pt.y)) { roomShown = null; view.setRoomPreview(null); }
    clearTimeout(roomHover);
    roomHover = setTimeout(() => {
      if (gridOn ? ui.tool !== 'grid' || ui.gridShape !== 'room' : ui.tool !== 'fog' || ui.fogShape !== 'room') return;
      const r = roomAt(pt);
      roomShown = r ? r.rings : null;
      view.setRoomPreview(r ? { rings: r.rings, mode: gridOn ? (ui.gridMode === 'paint' ? 'reveal' : 'cover') : ui.fogMode } : null);
    }, 90);
  }
  function areaSection() {
    const list = h('div', { class: 'area-list' });
    bind(() => {
      const areas = map().areas || [];
      const sig = JSON.stringify([map().id, areas.map((a) => [a.id, a.name, !!a.open, a.rings])]); // (audit 25 Dec 2026: the map and the outlines: after the map was turned, or on a duplicate of it, a row revealed the old place)
      if (list.dataset.sig === sig) return;
      list.dataset.sig = sig;
      list.innerHTML = '';
      list.hidden = !areas.length;
      if (!areas.length) return;
      for (const a of areas) {
        let x = 0; let y = 0; const r0 = a.rings[0];
        for (let i = 0; i < r0.length; i += 2) { x += r0[i]; y += r0[i + 1]; }
        const at = { x: x / (r0.length / 2), y: y / (r0.length / 2) };
        const mapId = map().id; const rename = async () => { const v = await askText('Rename area', a.name); if (v) cmd('area.update', { mapId, id: a.id, name: v }); };
        const hot = { kind: 'fog', ref: { map: map().id, area: a.id }, label: a.name, icon: 'polygon' };
        list.append(Hotbar.offer(h('div', { class: `area-row ${a.open ? 'on' : ''}`, // (YE16: a right-click: its own menu)
          onmouseenter: () => view.setRoomPreview({ rings: a.rings, mode: ui.fogMode }), onmouseleave: () => view.setRoomPreview(null), // (YE24: pointing at a row outlines its area, as the room preview)
          oncontextmenu: (e) => { e.preventDefault(); openMenu(e.clientX, e.clientY, [{ header: a.name }, { icon: 'pencil', label: 'Rename', action: rename },
            { icon: 'eye', label: 'Reveal', action: () => revealRings(a.rings, 'reveal', at, a.name, a.id) }, { icon: 'cloud-fog', label: 'Cover', action: () => revealRings(a.rings, 'cover', at, a.name, a.id) },
            { icon: 'plus', label: 'Put on the hotbar', action: () => Hot && Hot.add(hot) }, '-', { icon: 'trash', label: 'Remove', danger: true, action: () => undoable('area.remove', { id: a.id }) }]); } }, iconEl('polygon'),
          h('span', { class: 'grow ellipsis', 'data-tip': 'Double-click to rename', ondblclick: rename }, a.name),
          ib('eye', `Reveal ${a.name}`, () => revealRings(a.rings, 'reveal', at, a.name, a.id)),
          ib('cloud-fog', `Cover ${a.name}`, () => revealRings(a.rings, 'cover', at, a.name, a.id)),
          ib('trash', `Remove ${a.name}`, () => undoable('area.remove', { id: a.id }), { danger: true })), hot, { menu: false }));
      }
    });
    // (YE25: in Room mode it reads "Mark a room" and waits for one click on a room, as Shift + click does)
    const drawBtn = btn('Mark an area', 'polygon', () => {
      if (ui.tool === 'fog' && ui.fogShape === 'room') { ui.markRoom = !ui.markRoom; if (ui.markRoom) toast('Click a room to mark it (Esc: cancel)', { ms: 3000 }); refreshPop(); return; }
      setTool('fog'); setFogShape('area');
    }, // (YE16: the hint bar says how)
      { tip: 'Click its corners on the map, then double-click or press Enter' });
    bind(() => {
      const room = ui.tool === 'fog' && ui.fogShape === 'room';
      drawBtn.classList.toggle('on', ui.fogShape === 'area' || (room && !!ui.markRoom));
      const t = room ? 'Mark a room' : 'Mark an area'; const last = drawBtn.lastChild;
      if (last && last.nodeType === 3 && last.nodeValue !== t) last.nodeValue = t;
      drawBtn.dataset.tip = room ? 'Then click inside a room' : 'Click its corners on the map, then double-click or press Enter';
    });
    return h('div', { class: 'stack' }, list, row(drawBtn));
  }

  // ---------- effects popover ----------
  const { EMITTERS, REGIONS, LIGHTS, WEATHER, SKINS, SHAPES } = FXDATA;
  // 5 Dec 2026: the spell presets and the names of the ruleset the campaign plays by (Campaign settings → Rules)
  const rules = () => FXDATA.rulesOf(S && S.settings && S.settings.rules);
  const unit = () => rules().grid.unit; // ('ft' or 'm')
  // (5 Dec 2026: the light words in the ruleset's unit: the engine keeps feet, 5 ft a square; Cyberpunk RED's square is 2 m,
  // so m = ft / 5 × 2. lightRules: its carried lights, holders, flames and plain lights; dvSwitch: its darkvision is one switch)
  const mOf = (ft) => Math.round((ft || 0) / 2.5);
  const reachWord = (ft) => (unit() === 'm' ? `${mOf(ft)} m` : `${ft} ft`);
  const pairWord = (b, d, sep = ' / ') => (unit() === 'm' ? `${mOf(b)}${sep}${mOf(d)} m` : `${b}${sep}${d} ft`);
  const lightWord = (b, d) => `${reachWord(b)} bright, ${reachWord(Math.max(0, d - b))} dim`; // (YE30: a light's reach, said one way everywhere: the rulebook's, as the Party marker says it)
  const REACH_TYPED = { show: (ft) => (unit() === 'm' ? mOf(ft) : ft), take: (n) => (unit() === 'm' ? n * 2.5 : n) }; // (audit 25 Dec 2026: the Reach slider's number is typed in the unit it shows: 8 for "8 m" became 10 ft, 4 m)
  const lightRules = () => rules().light;
  const dvSwitch = () => rules().card.dark === 'switch';
  const dvWord = (v) => (dvSwitch() ? 'Sees in the dark' : `${v} ft`);
  const SPELLS = { find: (f) => FXDATA.spellsFor(rules().id).find(f), filter: (f) => FXDATA.spellsFor(rules().id).filter(f), all: () => FXDATA.spellsFor(rules().id) };
  // Beta 3.54: Torch, Campfire and Candles are lights now (Effects → Lights → Flame); Place keeps the rest
  const PLACE = EMITTERS.filter((d) => !d.light);
  if (!PLACE.some((d) => d.id === ui.emitter)) ui.emitter = PLACE[0].id;
  const fxLabel = (f) => {
    if (f.kind === 'sound') return sndName(f); // (Map sounds)
    if (Fixtures.isLight(f)) return Fixtures.labelOf(f, map());
    const d = (f.kind === 'region' ? REGIONS : EMITTERS).find((x) => x.id === f.preset);
    return d ? d.label : f.preset;
  };
  // colour swatches: the effect's own colours, a few presets and a picker
  function colorSwatches(get, set, label = 'Colour', list = FXDATA.COLORS, listen = bind) { // (point 13: list, the colours of the dark)
    const wrap = h('div', { class: 'swatches color-row' });
    for (const c of list) {
      wrap.append(h('button', {
        class: `swatch ${c.hex ? '' : 'own'}`, style: c.hex ? `background:${c.hex}` : null, dataset: { v: c.hex || '' },
        'aria-label': c.label, 'data-tip': c.label, onclick: () => set(c.hex),
      }, c.hex ? null : iconEl('circle-off')));
    }
    // any other colour: a palette button over a hidden colour picker
    // (UI audit VI1: the picker says "this is one drag" with a key, so every shade it passes is one undo step together,
    // not a step each: one drag pushed the whole undo history out)
    const pickKey = `col-${Math.random().toString(36).slice(2, 7)}`;
    const pick = UI.colour({ 'aria-label': 'Any colour', oninput: (e) => set(e.target.value, pickKey) });
    const pickBox = h('label', { class: 'swatch pick', 'data-tip': 'Any colour' }, iconEl('palette'), pick);
    wrap.append(pickBox);
    listen(() => {
      const v = get() || '';
      let preset = false;
      for (const b of wrap.querySelectorAll('button.swatch')) { const on = b.dataset.v === v; b.classList.toggle('on', on); preset = preset || on; }
      const custom = v && !preset;
      pickBox.classList.toggle('on', !!custom);
      pickBox.style.background = custom ? v : '';
      if (v && document.activeElement !== pick) pick.value = v;
    });
    return h('div', { class: 'ctl' }, h('span', { class: 'ctl-label' }, label), wrap);
  }

  // ---------- effects popover ----------
  const LOOK_GROUP = { emitter: 'place', region: 'paint', light: 'light', sound: 'sound' };
  // the options edit the selected effect, or the next one you place
  const lookGroup = (f) => (Fixtures.isLight(f) ? 'light' : LOOK_GROUP[f.kind]); // (Beta 3.54: a flame that gives light is a light)
  const lookTarget = () => { const f = fxOf(ui.selFx); return f && lookGroup(f) === ui.fxMode ? f : null; };
  const LOOK_DEFAULT = { blur: 0.5, critter: 1, height: 0.6, color: null, intensity: 1, density: 1, speed: 1, flicker: true, sat: null, angle: null, variant: null, wave: null, dust: 1, shape: 'arched', grid: 'cross', stretch: 1.5, spin: 1, swirl: true, blend: 0.5, edge: 0.25, way: 'one', fps: FXDATA.CROWD.fps, shade: FXDATA.CROWD.shade, hop: FXDATA.CROWD.hop, fade: FXDATA.CROWD.fade, murmur: FXDATA.CROWD.murmur, hum: 1, lights: 1, dim: 0, stop: true, flare: 0, flick: 0.35, parts: false, streaks: 4, leaf: 0.7, hue: 0, warmth: 0.5, spot: 1, spread: 12 };
  // Second Builder (second-water-works): the kind in hand, when it is one of this effect's kinds (ui.look is shared:
  // a Vent's "steam" must not reach a Bubbling pool); else the effect's first kind
  const kindOf = (d, v = lookGet('variant')) => (d && d.kinds ? (d.kinds.some((x) => x[0] === v) ? v : d.kinds[0][0]) : null);
  const kindNext = (preset) => kindOf(REGIONS.find((x) => x.id === preset), ui.look.variant);
  // Beta 2: what the effect being edited (or the next one) is: its definition in EMITTERS / LIGHTS
  const lookDef = () => {
    const f = lookTarget();
    if (ui.fxMode === 'light') return LIGHTS.find((x) => x.id === (f ? f.preset : ui.light)) || null;
    if (ui.fxMode === 'place') return EMITTERS.find((x) => x.id === (f ? f.preset : ui.emitter)) || null;
    if (ui.fxMode === 'paint') return REGIONS.find((x) => x.id === (f ? f.preset : ui.region)) || null;
    return null;
  };
  const defaultAngle = (d) => (d && (d.id === 'shaft' || d.id === 'godrays') ? 35 : d && d.id === 'window' ? 60 : d && d.id === 'glass' ? 30 : 0);
  // 4.3.2: placed effects are sized by the grid square (1 on a normal map), like assets: a big map with a fine grid gets small effects
  const cellK = () => { const g = map() && map().grid; return g && g.size > 0 ? g.size : 1; };
  // a control that shows only while it applies (the look section is kept, not rebuilt, when the pick changes)
  function shownIf(test, el) { bind(() => { el.hidden = !test(); }); return el; }
  // (YE16) stays in its place, greyed and out of reach, so what is under it does not jump
  function dimIf(test, el) { bind(() => { const on = !!test(); el.inert = !on; el.style.opacity = on ? '' : '0.4'; }); return el; }
  function greyIf(test, el) { bind(() => { const off = !!test(); el.classList.toggle('ctl-grey', off); for (const i of el.querySelectorAll('input')) i.disabled = off; }); return el; } // (YF14: kept in place, greyed)
  function lookGet(k) { const f = lookTarget(); return f ? (f[k] ?? LOOK_DEFAULT[k]) : (ui.look[k] ?? LOOK_DEFAULT[k]); }
  // C14 (Glinn): the animal effects have Size of the animals; the birds also How they fly (round a spot or over a painted
  // area: two effects, one picked with the other's look) and Height
  const BEASTS = new Set(['circling', 'birdflight', 'batflight', 'bats', 'critters', 'crowd', 'traffic', 'insects', 'fish', 'web']);
  const BIRDS = new Set(['circling', 'birdflight']);
  const beastLook = (id) => ({ ...sunLook(id), ...(BEASTS.has(id) && ui.look.critter != null && Math.abs(ui.look.critter - 1) > 0.001 ? { critter: ui.look.critter } : {}), ...(BIRDS.has(id) && ui.look.height != null ? { height: ui.look.height } : {}), ...(id === 'crowd' ? crowdLook() : {}), ...(id === 'traffic' ? trafficLook() : {}), ...(id === 'neon' ? neonLook() : {}), ...(ui.look.snd && Hearing.ownOf({ preset: id }) ? { snd: ui.look.snd } : {}) });
  // (review 14 Dec 2026) Daylight's new kinds: their own settings, for the next one (Direction, the angle, goes with
  // a turned one as for every other; the Wind of Sun through leaves is its Speed)
  const sunLook = (id) => {
    const L = ui.look; const o = {}; const d = (FXDATA.REGIONS.find((x) => x.id === id) || FXDATA.EMITTERS.find((x) => x.id === id) || {});
    if (!d.sun) return o;
    if (id === 'flare') o.streaks = L.streaks ?? LOOK_DEFAULT.streaks;
    if (L.hue && ['leafsun', 'dapple', 'godrays', 'sunpatch', 'glass'].includes(id)) o.hue = L.hue; // (Hue: not Lens flare's)
    if (id === 'sunpatch') o.warmth = L.warmth ?? LOOK_DEFAULT.warmth;
    if (id === 'dapple') { o.spot = L.spot ?? LOOK_DEFAULT.spot; o.blur = L.blur ?? LOOK_DEFAULT.blur; } // (Blur: a newly painted area did not take it along, so the slider showed nothing)
    if (id === 'leafsun') { o.leaf = L.leaf ?? LOOK_DEFAULT.leaf; o.blur = L.blur ?? LEAF_SOFT; o.speed = L.speed ?? 1; } // (every row of its card goes along with a new area)
    if (id === 'godrays') { o.spread = L.spread ?? LOOK_DEFAULT.spread; o.angle = L.angle ?? defaultAngle(d); }
    if (id === 'glass') o.stretch = L.stretch ?? LOOK_DEFAULT.stretch;
    return o;
  };
  // Crowd (6 Dec 2026): which way they walk, steps a second, shadow, and for Ink the hop and the fade, for the next one
  // (6 Dec 2026: and how loud it murmurs)
  const crowdLook = () => { const o = {}; for (const k of ['way', 'fps', 'shade', 'hop', 'fade', 'murmur']) if (ui.look[k] != null && ui.look[k] !== LOOK_DEFAULT[k]) o[k] = ui.look[k]; return o; };
  // Traffic (8 Dec 2026): one way or both, and how loud the engines hum, for the next one
  const trafficLook = () => { const o = {}; for (const k of ['way', 'hum', 'lights', 'dim', 'stop', 'flare']) if (ui.look[k] != null && ui.look[k] !== LOOK_DEFAULT[k]) o[k] = ui.look[k]; return o; };
  // Neon sign (8 Dec 2026, Glinn): how often a Flickering sign flickers, and whether its parts flicker on their own
  // Rise (10 Dec 2026): its Height, walls and Made of, for the next one
  const riseNext = () => ({ rise: ui.look.rise || 20, face: ui.look.face || 'cliff', mat: ui.look.mat || 'cliff' });
  const neonLook = () => { const o = {}; for (const k of ['flick', 'parts']) if (ui.look[k] != null && ui.look[k] !== LOOK_DEFAULT[k]) o[k] = ui.look[k]; return o; };
  function lookSet(k, v, key) {
    const f = lookTarget();
    const patch = { [k]: v };
    // picking a colour should change the mood: a colour makes the light colourful, "own colours" makes it natural again
    if (k === 'color') patch.sat = v ? Math.max(0.7, lookGet('sat') ?? 0) : 0.25;
    if (f) { if (key) send(key, 'fx.update', { id: f.id, ...patch }); else cmd('fx.update', { id: f.id, ...patch }); } else { Object.assign(ui.look, patch); saveLooks(); refreshPop(); }
  }
  function saveLooks() { try { localStorage.setItem('fxLooks', JSON.stringify(ui.looks)); } catch {} } // (YF14)
  // does the effect being edited (or the next one) give light? Then its colour can tint the map
  const givesLight = () => { if (ui.fxMode === 'light') return true; if (ui.fxMode !== 'place') return false; const f = lookTarget(); const d = EMITTERS.find((x) => x.id === (f ? f.preset : ui.emitter)); return !!(d && d.light); };
  const satNow = () => { const v = lookGet('sat'); if (v != null) return v; const f = lookTarget(); return f ? lightSat(f) : (lookGet('color') ? 0.7 : 0.25); };
  // Beta 3.58 (Glinn): painted grass grows the living blades of Oldschool maps (with a graphics card). How they grow is
  // the map's grass, as on Draw's Grass card: one for all the grass of the map; the colour stays the area's own
  // Beta 3.65: the engine (living.js) also draws Water over a still map picture, and Ember glow, Shimmer, Pulse and
  // Ripple. engineFx(): the engine's name for the effect being edited (or the next one) when the engine draws it
  const liveSupported = () => typeof Living === 'object' && Living.supported();
  const stillMap = () => { const b = map() && map().bg; return !!(b && (b.os || b.kind === 'image')); };
  const engineFx = () => {
    const d = lookDef(); if (ui.fxMode !== 'paint' || !d) return null;
    if (d.live) return d.live;
    if (!liveSupported()) return null;
    return d.id === 'grass' ? 'grass' : d.id === 'water' && stillMap() ? 'water' : null;
  };
  const bladesHere = () => engineFx() === 'grass';
  // (9 Dec 2026, Glinn: "Sun on the Drop card") where the light on Drop's walls comes from: a drawn map's own Sun (as in
  // Draw's Map settings), else the Drop card's
  function dropSun() {
    const os = () => !!(map() && map().os);
    return {
      get: () => { const m = map(); if (!m) return 135; return os() ? m.os.sun ?? 135 : (m.live && m.live.drop && m.live.drop.sun) ?? 135; },
      send: (key, v) => (os() ? send(key, 'os.set', { sun: v }) : send(key, 'live.set', { fx: 'drop', set: { sun: v } })),
    };
  }
  // the map's settings for one of the engine's effects (one for all of it on this map, as Draw's cards)
  function liveCard(fx) {
    const now = () => (map() && map().live && map().live[fx]) || {};
    const sl = (label, f, min, max, tip) => { const el = slider({ label, min, max, step: 0.05, get: () => (now()[f] != null ? now()[f] : null), set: (v, k) => send(k || `live-${fx}-${f}`, 'live.set', { fx, set: { [f]: v } }), fmt: pct }); if (tip) el.dataset.tip = tip; return el; };
    if (fx === 'water') return [sl('Transparency', 'clear', 0, 1), sl('Speed', 'speed', 0.3, 2.5)];
    if (fx === 'wet') return [OldschoolTool.wetCard({ slider, seg, bind }, now, (k, set) => send(k, 'live.set', { fx, set }), (set) => cmd('live.set', { fx, set }), () => requestAnimationFrame(fitFlies), { lies: () => { const g = map() && map().grid; return !g || !g.type || g.type === 'square'; }, looks: () => (S.settings && S.settings.wetLooks) || [] })]; // (7 Dec 2026: Wet floor, the card of Draw's)
    if (fx === 'drop') return [OldschoolTool.dropCard({ slider, seg, bind }, now, (k, set) => send(k, 'live.set', { fx, set }), (set) => cmd('live.set', { fx, set }), { looks: OS.dropLooks(now, (set) => cmd('live.set', { fx, set })), sun: dropSun(), folded: () => requestAnimationFrame(fitFlies), ground: () => (map() && map().os ? map().ground : null), picture: () => !!map() && !map().os })]; // (11 Dec 2026: a picture map has no Ground) // (9 Dec 2026, Glinn: battlemaps very high up; its walls' Edge and Made of; where the sun is)
    if (fx === 'rise') return [h('div', { class: 'stack drop-card rise-card' }, ...OS.riseLooks(() => ({ rise: lookGet('rise'), face: lookGet('face'), mat: lookGet('mat') }), (set) => { for (const [k, v] of Object.entries(set)) lookSet(k, v); }, dropSun(), reachWord))]; // (YF17: its heights in the game's unit) // (10 Dec 2026, Glinn: the Rise tile: each area its own, as a drawn floor)
    // (15 Dec 2026, Glinn: "Slider for vers soft light radius", "Two sliders") the soft light a glow throws in the dark
    const LDEF = { lava: [0.4, 0.3], shimmer: [0.35, 0.3], pulse: [0.35, 0.3], ripple: [0.35, 0.3], gsmoke: [0.25, 0.15], wisps: [0.35, 0.3], firelight: [0.6, 0.4], flicker: [0.35, 0.3] }[fx];
    const lsl = (label, f, d) => slider({ label, def: d, min: 0, max: 1, step: 0.05, get: () => (now()[f] != null ? now()[f] : d), set: (v, k) => send(k || `live-${fx}-${f}`, 'live.set', { fx, set: { [f]: v } }), fmt: pct });
    const lightRows = () => (LDEF ? [lsl('Light', 'light', LDEF[0]), lsl('Reach', 'reach', LDEF[1])] : []);
    if (fx === 'lava') return [sl('Glow', 'glow', 0, 2), sl('Embers', 'embers', 0, 2), sl('Heat shimmer', 'heat', 0, 1), sl('Speed', 'speed', 0.3, 2.5), sl('Picks up', 'range', 0, 1, 'How much of the map counts as red-hot'), ...lightRows()];
    // (15 Dec 2026, Glinn: more of the kind of Ember glow) the new lights; a slider of their own has its default (the arrow)
    const DEF = { glint: 0.6, floor: 0.5, amount: fx === 'void' ? 0.6 : 0.5, reach: 0.6, eyes: 0.25 };
    const own = (label, f, min, max, tip) => { const el = slider({ label, def: DEF[f], min, max, step: 0.05, get: () => (now()[f] != null ? now()[f] : DEF[f]), set: (v, k) => send(k || `live-${fx}-${f}`, 'live.set', { fx, set: { [f]: v } }), fmt: pct }); if (tip) el.dataset.tip = tip; return el; };
    const picks = sl('Picks up', 'range', 0, 1, 'How bright and strong a colour must be to count: further right picks up more');
    // its colour: Auto (the map's strongest glowing colour) or one picked (the picker can take it from the map)
    const colourRow = () => {
      const auto = h('button', { class: 'swatch grid-auto live-auto', 'aria-label': 'Colour: Auto', 'data-tip': 'Auto: the map\'s strongest glowing colour', onclick: () => cmd('live.set', { fx, set: { color: 'auto' } }) });
      const pick = UI.colour({ class: 'os-fxcolor', value: '#8a5cff', 'aria-label': 'Any colour', 'data-tip': 'Pick a colour (the picker can also take one from the map)' });
      pick.addEventListener('input', () => send(`live-${fx}-color`, 'live.set', { fx, set: { color: pick.value.toLowerCase() } }));
      bind(() => { const c = now().color || 'auto'; auto.classList.toggle('on', c === 'auto'); if (document.activeElement !== pick && c !== 'auto') pick.value = c; pick.classList.toggle('on', c !== 'auto'); });
      return h('div', { class: 'ctl live-colour' }, h('span', { class: 'ctl-label' }, 'Colour'), h('div', { class: 'swatches' }, auto, pick));
    };
    if (fx === 'gsmoke') return [sl('Strength', 'power', 0, 2), sl('Speed', 'speed', 0.3, 2.5), picks, toggle({ label: 'Wind', get: () => now().wind !== 0, set: (v) => cmd('live.set', { fx, set: { wind: v ? 1 : 0 } }) }), ...lightRows(), colourRow()];
    if (fx === 'wisps') return [sl('Strength', 'power', 0, 2), own('Amount', 'amount', 0, 1), sl('Speed', 'speed', 0.3, 2.5), picks, ...lightRows(), colourRow()];
    if (fx === 'firelight') return [sl('Strength', 'power', 0, 2), sl('Speed', 'speed', 0.3, 2.5), sl('Picks up', 'range', 0, 1, 'How bright a warm colour must be to count as fire'), ...lightRows()];
    if (fx === 'flicker') return [sl('Strength', 'power', 0, 2), sl('Speed', 'speed', 0.3, 2.5), picks, ...lightRows()];
    if (fx === 'void') return [own('Reach', 'reach', 0, 1), own('Amount', 'amount', 0, 1), own('Eyes', 'eyes', 0, 1, 'How often an eye opens; 0: none'), sl('Speed', 'speed', 0.3, 2.5), sl('Picks up', 'range', 0, 1, 'How bright a colour must be for tendrils to grow from it: further right picks up more'), colourRow()];
    if (fx === 'shimmer') return [sl('Intensity', 'power', 0, 2), own('Glints', 'glint', 0, 1), sl('Speed', 'speed', 0.3, 2.5), sl('Picks up', 'range', 0, 1, 'How bright and strong a colour must be to shine: further right picks up more'), ...lightRows()];
    if (fx === 'ripple') return [sl('Intensity', 'power', 0, 2), own('Floor light', 'floor', 0, 1), sl('Speed', 'speed', 0.3, 2.5), sl('Picks up', 'range', 0, 1, 'How bright and strong a colour must be to shine: further right picks up more'), ...lightRows()];
    return [sl('Intensity', 'power', 0, 2), sl('Speed', 'speed', 0.3, 2.5), sl('Picks up', 'range', 0, 1, 'How bright and strong a colour must be to shine: further right picks up more'), ...lightRows()];
  }
  function grassCard() {
    const now = () => (map() && map().live && map().live.grass) || {};
    const sl = (label, f, min, max, tip) => { const el = slider({ label, def: 1, min, max, step: 0.05, get: () => (now()[f] != null ? now()[f] : 1), set: (v, k) => send(k || `live-grass-${f}`, 'live.set', { fx: 'grass', set: { [f]: v } }), fmt: pct }); if (tip) el.dataset.tip = tip; return el; };
    const col = UI.colour({ class: 'os-fxcolor', value: now().growColor || '#5c8a34', 'aria-label': 'The colour grass grows on', 'data-tip': 'The colour of the map it grows on (the picker can take it from the screen)' });
    col.addEventListener('input', () => send('live-grass-growColor', 'live.set', { fx: 'grass', set: { growColor: col.value.toLowerCase() } }));
    const range = sl('Range', 'range', 0.05, 1, 'How close to that colour the map must be');
    const pick = h('div', { class: 'row os-fxtint' }, h('span', { class: 'ctl-label grow' }, 'Grows where the floor is'), col);
    bind(() => { const on = now().grow === 'colour'; pick.hidden = !on; range.hidden = !on; });
    return h('div', { class: 'stack grass-card' },
      sl('Amount', 'amount', 0, 1.5), sl('Length', 'length', 0.3, 5), sl('Thickness', 'thick', 0.5, 6), sl('Calm', 'calm', 0, 1, 'How much grass still shows where no gust is passing'), sl('Colour variety', 'vary', 0, 2),
      h('div', { class: 'ctl-label' }, 'Grows on'),
      seg({ options: [{ value: 'all', label: 'All' }, { value: 'bright', label: 'Bright' }, { value: 'dark', label: 'Dark' }, { value: 'colour', label: 'Colour' }], get: () => now().grow || 'all', set: (v) => cmd('live.set', { fx: 'grass', set: { grow: v } }) }),
      pick, range);
  }
  // Beta 3.60: an element's own settings, behind its button (as "Grass settings" in Draw): how strong, how much, how
  // fast, which way it faces; grass that grows blades shows the map's grass card instead
  // (6 Dec 2026) a crowd's Amount and Speed reach further: one painted before, rewritten to the new 1×, still fits
  const isCrowd = () => { const d = lookDef(); return !!(d && d.id === 'crowd'); };
  const isTraffic = () => { const d = lookDef(); return !!(d && d.id === 'traffic'); }; // (Traffic: its Speed is in the panel itself)
  // (review 14 Dec, point 15) Turning parts with a Box: the picked area holds a Box (any: true) or only Boxes (any:
  // false); the next one is a Box when Box is in hand. A Box has four corners, a Round many
  const turnBox = (any) => {
    const d = lookDef(); if (!d || d.id !== 'turn') return false;
    const f = lookTarget(); if (!f) return ui.paintShape === 'box';
    const k = (f.strokes || []).filter((st) => st.poly && !st.cut && st.pts && st.pts.length >= 8).map((st) => st.pts.length / 2 <= 6);
    return any ? k.includes(true) : k.length > 0 && !k.includes(false);
  };
  const fxRow = { // (Beta 3.64: the rows by name: Lights → Daylight shows some of them in the panel itself)
    // (review 14 Dec, second walkthrough) on Turning parts it is Opacity, up to 100 % (all it does there; more did nothing):
    // a stored 150 % reads as 100 %, the field stays intensity
    strength: () => { const turn = (lookDef() || {}).id === 'turn'; return slider({ def: LOOK_DEFAULT.intensity, label: turn ? 'Opacity' : 'Strength', min: 0.1, max: turn ? 1 : 2, step: 0.05, get: () => (turn ? Math.min(1, lookGet('intensity')) : lookGet('intensity')), set: (v, k) => lookSet('intensity', v, k), fmt: pct }); },
    // (review 14 Dec, second walkthrough) no Amount on Turning parts: their drawing never reads it
    amount: (label = 'Amount', crowd = false) => shownIf(() => !(lookDef() && (lookDef().still || lookDef().id === 'turn')) && isCrowd() === crowd, slider({ def: LOOK_DEFAULT.density, label, min: crowd ? 0.1 : 0.25, max: crowd ? 2 : 3, step: 0.05, get: () => lookGet('density'), set: (v, k) => lookSet('density', v, k), fmt: (v) => `${round(v, 2)}×` })),
    speed: (crowd = false) => shownIf(() => !(lookDef() && lookDef().still) && isCrowd() === crowd && !isTraffic(), slider({ def: LOOK_DEFAULT.speed, label: 'Speed', min: crowd ? 0.15 : 0.25, max: crowd ? 5 : 3, step: 0.05, get: () => lookGet('speed'), set: (v, k) => lookSet('speed', v, k), fmt: (v) => `${round(v, 2)}×` })), // (Beta 3.1: a Roof doesn't move)
    // Beta 2: which way it faces (light shaft, arcs); also Ctrl + wheel
    facing: () => shownIf(() => { const d = lookDef(); return !!(d && (d.turn || d.cone)); }, slider({ label: (lookDef() || {}).sun ? 'Direction' : 'Facing', tip: 'Ctrl + wheel turns it too', min: 0, max: 355, step: 5, get: () => { const d = lookDef(); const v = lookGet('angle'); return ((v ?? defaultAngle(d)) % 360 + 360) % 360; }, set: (v, k) => lookSet('angle', v, k), fmt: (v) => `${Math.round(v)}°` })),
    // 4.9: a window light: which window, its bars, how far the light reaches into the room
    window: () => shownIf(() => { const d = lookDef(); return !!(d && d.id === 'window'); }, windowPicks()),
    // 4.3.2: the dust in a light shaft (4.9: and a window light), up to ten times as big
    dust: () => shownIf(() => { const d = lookDef(); return !!(d && (d.id === 'shaft' || d.id === 'window')); }, slider({ def: LOOK_DEFAULT.dust, label: 'Dust size', min: 0.1, max: 10, step: 0.05, get: () => lookGet('dust') ?? 1, set: (v, k) => lookSet('dust', v, k), fmt: (v) => `${round(v, 2)}×` })),
  };
  function fxSettings() {
    const eng = engineFx();
    if (eng === 'grass') return [grassCard()];
    if (eng) return liveCard(eng); // (Beta 3.65)
    return [
      fxRow.strength(), fxRow.amount(), fxRow.amount('Amount', true), fxRow.speed(), fxRow.speed(true),
      // (review 14 Dec, point 15) a rolling Box: where its end meets its start, from a hard cut to a blend of two squares
      shownIf(() => turnBox(true), slider({ def: LOOK_DEFAULT.blend, label: 'Blend', min: 0, max: 1, step: 0.05, get: () => lookGet('blend'), set: (v, k) => lookSet('blend', v, k), fmt: pct })),
      // (review 14 Dec 2026, second walkthrough, Glinn: "we add basically the sharp edges as an extra slider") a Box's two
      // ends: 0 % sharp, 100 % a fade of two squares each (a quarter of the Box at most); 25 %, half a square, as before
      shownIf(() => turnBox(true), slider({ def: LOOK_DEFAULT.edge, label: 'Soft edges', min: 0, max: 1, step: 0.05, get: () => lookGet('edge'), set: (v, k) => lookSet('edge', v, k), fmt: pct })),
      fxRow.facing(), fxRow.window(),
      // Second Builder (second-water-works): a whirlpool's direction, and whether the map's own water turns with it
      // (review 14 Dec, point 15: greyed for Turning parts that are only Boxes: a Box rolls the way it was drawn)
      shownIf(() => { const d = lookDef(); return !!(d && d.spin); }, dimIf(() => !turnBox(false), seg({ label: 'Turns', options: [{ value: 1, label: 'Clockwise' }, { value: -1, label: 'Anticlockwise' }], get: () => (lookGet('spin') === -1 ? -1 : 1), set: (v) => lookSet('spin', v) }))),
      shownIf(() => { const d = lookDef(); return !!(d && d.spin && d.id === 'whirl'); }, toggle({ label: 'Swirl the water', get: () => lookGet('swirl') !== false, set: (v) => lookSet('swirl', v) })),
      fxRow.dust(),
      // Crowd (6 Dec 2026): Walking moves in steps (frames a second); both looks have a cast shadow; Ink hops a few metres and fades
      shownIf(() => { const d = lookDef(); return !!(d && d.id === 'crowd' && kindOf(d) === 'walking'); }, slider({ def: LOOK_DEFAULT.fps, label: 'Frames a second', min: 2, max: 30, step: 1, get: () => lookGet('fps'), set: (v, k) => lookSet('fps', v, k), fmt: (v) => `${Math.round(v)}` })),
      shownIf(() => { const d = lookDef(); return !!(d && d.id === 'crowd'); }, slider({ def: LOOK_DEFAULT.shade, label: 'Shadow', min: 0, max: 1, step: 0.05, get: () => lookGet('shade'), set: (v, k) => lookSet('shade', v, k), fmt: pct })),
      shownIf(() => { const d = lookDef(); return !!(d && d.id === 'crowd' && kindOf(d) === 'ink'); }, slider({ def: LOOK_DEFAULT.hop, label: 'Hop', min: 1, max: 10, step: 0.5, get: () => lookGet('hop'), set: (v, k) => lookSet('hop', v, k), fmt: (v) => (unit() === 'm' ? `${round(v, 1)} m` : `${round(v * 2.5, 1)} ft`), typed: { show: (v) => (unit() === 'm' ? v : v * 2.5), take: (n) => (unit() === 'm' ? n : n / 2.5) } })), // (YF17: the game's unit; 2 m a square, 5 ft; audit 25 Dec 2026: typed in it too)
      shownIf(() => { const d = lookDef(); return !!(d && d.id === 'crowd' && kindOf(d) === 'ink'); }, slider({ def: LOOK_DEFAULT.fade, label: 'Fade', min: 0.4, max: 4, step: 0.1, get: () => lookGet('fade'), set: (v, k) => lookSet('fade', v, k), fmt: (v) => `${round(v, 1)} s` })),
      // (6 Dec 2026, Glinn) how loud this crowd murmurs: silent to twice as loud
      // (Traffic, 8 Dec 2026, Glinn) how bright the head and tail lights are at night, how dark the cars are
      shownIf(() => { const d = lookDef(); return !!(d && d.id === 'traffic'); }, slider({ def: LOOK_DEFAULT.lights, label: 'Headlights', min: 0, max: 2, step: 0.05, get: () => lookGet('lights'), set: (v, k) => lookSet('lights', v, k), fmt: pct })),
      shownIf(() => { const d = lookDef(); return !!(d && d.id === 'traffic'); }, slider({ def: LOOK_DEFAULT.flare, label: 'Lens flare', min: 0, max: 1, step: 0.05, get: () => lookGet('flare'), set: (v, k) => lookSet('flare', v, k), fmt: pct })), // (8 Dec 2026, Glinn)
      shownIf(() => { const d = lookDef(); return !!(d && d.id === 'traffic'); }, slider({ def: LOOK_DEFAULT.dim, label: 'Car shade', min: 0, max: 0.9, step: 0.05, get: () => lookGet('dim'), set: (v, k) => lookSet('dim', v, k), fmt: pct })),
      shownIf(() => { const d = lookDef(); return !!(d && d.id === 'traffic' && !lookGet('snd')); }, slider({ def: LOOK_DEFAULT.hum, label: 'Engine hum', min: 0, max: 2, step: 0.05, get: () => lookGet('hum'), set: (v, k) => lookSet('hum', v, k), fmt: pct })), // (Traffic, 8 Dec 2026)
      shownIf(() => { const d = lookDef(); return !!(d && d.id === 'crowd' && !lookGet('snd')); }, slider({ def: LOOK_DEFAULT.murmur, label: 'Murmur', min: 0, max: 2, step: 0.05, get: () => lookGet('murmur'), set: (v, k) => lookSet('murmur', v, k), fmt: pct })),
      // C14: how high birds fly (low: bigger, the shadow close and dark)
      shownIf(() => { const d = lookDef(); return !!(d && BIRDS.has(d.id)); }, slider({ def: LOOK_DEFAULT.height, label: 'Height', min: 0, max: 1, step: 0.05, get: () => lookGet('height') ?? 0.6, set: (v, k) => lookSet('height', v, k), fmt: (v) => (v < 0.3 ? 'low' : v < 0.7 ? 'middle' : 'high') })),
    ];
  }
  // (review 14 Dec 2026, Glinn: the Daylight kinds' settings on a card beside the panel) what each kind's card holds;
  // my: the panel's own rows of the effect (kinds, colour, size, brush) made by elementRows
  function daySettings(id, my) {
    const x = (v) => `${round(v, 2)}×`;
    const sl = (o) => slider({ step: 0.05, get: () => lookGet(o.k), set: (v, k) => lookSet(o.k, v, k), ...o });
    // (review 14 Dec 2026, Glinn: "a color slider for all of them … Maybe a hue slider") its left end the kind's own
    // colour; the track shows the hue circle
    const HUES = [[15, 'red'], [45, 'orange'], [70, 'yellow'], [160, 'green'], [200, 'cyan'], [255, 'blue'], [290, 'violet'], [335, 'pink'], [361, 'red']];
    const hue = (own) => { const r = sl({ def: 0, label: 'Hue', k: 'hue', min: 0, max: 360, step: 5, fmt: (v) => (v < 1 ? own : HUES.find(([e]) => v < e)[1]) }); r.classList.add('ctl-hue'); return r; };
    const wind = () => sl({ def: LOOK_DEFAULT.speed, label: 'Wind', k: 'speed', min: 0.1, max: 2.5, fmt: x });
    if (id === 'window') return [my.colour, my.size, fxRow.facing(), fxRow.window(), fxRow.strength(), fxRow.amount('Dust'), fxRow.speed(), fxRow.dust()];
    if (id === 'shaft') return [my.colour, my.size, fxRow.facing(), fxRow.strength(), fxRow.amount('Dust'), fxRow.speed(), fxRow.dust()];
    if (id === 'leafsun') return [my.kinds, fxRow.strength(), sl({ def: LEAF_SOFT, label: 'Blur', k: 'blur', min: 0, max: 1, fmt: (v) => `${Math.round(v * 100)}%` }), sl({ def: LOOK_DEFAULT.leaf, label: 'Leaf size', k: 'leaf', min: 0.3, max: 1.8, fmt: x }), sl({ def: 1, label: 'Wind', k: 'speed', min: 0, max: 2, fmt: x }), hue('Own'), my.brush]; // (14 Dec 2026: the rows of the approved mock-up; Wind 0 is still)
    if (id === 'dapple') return [my.kinds, fxRow.strength(), sl({ def: LOOK_DEFAULT.spot, label: 'Spot size', k: 'spot', min: 0.3, max: 3, fmt: x }), sl({ def: LOOK_DEFAULT.blur, label: 'Blur', k: 'blur', min: 0, max: 1, fmt: (v) => `${Math.round(v * 100)}%` }), wind(), hue('Own'), my.brush];
    if (id === 'godrays') return [fxRow.facing(), sl({ def: LOOK_DEFAULT.spread, label: 'Spread', k: 'spread', min: 0, max: 45, step: 1, fmt: (v) => `${Math.round(v)}°` }), fxRow.strength(), sl({ def: LOOK_DEFAULT.density, label: 'Dust', k: 'density', min: 0.1, max: 2, fmt: pct }), hue('Own'), my.brush];
    if (id === 'flare') return [my.size, sl({ def: LOOK_DEFAULT.streaks, label: 'Streaks', k: 'streaks', min: 0, max: 8, step: 1, fmt: (v) => `${Math.round(v)}` }), my.kinds];
    if (id === 'glass') return [fxRow.facing(), sl({ def: LOOK_DEFAULT.stretch, label: 'Length', k: 'stretch', min: 1, max: 3, fmt: x }), my.kinds, hue('As is')];
    if (id === 'sunpatch') return [my.size, sl({ def: LOOK_DEFAULT.warmth, label: 'Warmth', k: 'warmth', min: 0, max: 1, fmt: pct }), hue('Own')];
    return [];
  }
  // 4.9: the window light's window and bars, as little pictures
  function windowPicks() {
    const pick = (label, list, key, iconOf) => {
      const btns = list.map((it) => {
        const img = h('img', { alt: '', draggable: 'false' });
        const b = h('button', { class: 'win-pick', role: 'radio', dataset: { v: it.id }, 'aria-label': it.label, 'data-tip': it.short ? it.label : null, onclick: () => lookSet(key, it.id) }, img, h('span', {}, it.short || it.label));
        return { b, img, it };
      });
      bind(() => {
        const v = lookGet(key);
        for (const { b, img, it } of btns) {
          const on = b.dataset.v === v; b.classList.toggle('on', on); b.setAttribute('aria-checked', on);
          const src = iconOf(it); if (img.getAttribute('src') !== src) img.src = src;
        }
      });
      return h('div', { class: 'ctl' }, h('span', { class: 'ctl-label' }, label), h('div', { class: 'win-picks', role: 'radiogroup', 'aria-label': label }, ...btns.map((x) => x.b)));
    };
    return h('div', { class: 'stack win-look' },
      pick('Window', FXDATA.WINDOW_SHAPES, 'shape', (it) => FX.windowIcon(it.id, lookGet('grid'))),
      pick('Bars', FXDATA.WINDOW_GRIDS, 'grid', (it) => FX.windowIcon(lookGet('shape'), it.id)),
      slider({ def: LOOK_DEFAULT.stretch, label: 'Length (a low sun throws it further)', min: 1, max: 3, step: 0.05, get: () => lookGet('stretch'), set: (v, k) => lookSet('stretch', v, k), fmt: (v) => `${round(v, 2)}×` }));
  }
  // ---------- Beta 3.54: the Light panel (Effects → Light → Light sources, and Draw → Structure → Light) ----------
  // A light is one thing (fixtures.js). Nothing picked: the panel sets the next light (ui.lt, kept): Holder, Flame or
  // Just light, which one, lit or not, its colour ('' its own), its reach (null: the kind's own) and, under More, how it
  // lives. A light picked (a click on it): the same rows change that light; the kinds hide; Remove.
  ui.lt = (() => { let v = {}; try { v = JSON.parse(localStorage.getItem('lightNext') || '{}') || {}; } catch {} return { group: 'holder', holder: 'wall_torch', flame: 'torch', plain: 'torch', lit: true, color: '', reach: null, intensity: null, flicker: null, wave: null, sat: null, size: 1, ...v }; })(); // (5 Dec 2026: intensity and wave null: the kind's own)
  if (!Fixtures.GROUPS.includes(ui.lt.group)) ui.lt.group = 'holder';
  const saveLt = () => { try { localStorage.setItem('lightNext', JSON.stringify(ui.lt)); } catch {} };
  const ltDef = () => Fixtures.defOf(ui.lt.group, Fixtures.kindOf(ui.lt.group, ui.lt[ui.lt.group], lightRules())); // (5 Dec 2026: a kind kept from another ruleset: the first of this one)
  const plainDef = () => Fixtures.defOf('plain', Fixtures.kindOf('plain', ui.lt.plain, lightRules())); // (the Just light a token is given)
  const ltSat = (f) => { if (f.sat != null) return f.sat; if (f.kind === 'light') return Fixtures.isOwnColor(f) ? 0.25 : 0.7; return f.color ? 0.7 : 0.25; }; // (as the light layer reads it)
  function wordSlider(o) { // (a slider with words at its ends, as in Draw)
    const input = h('input', { type: 'range', min: o.min, max: o.max, step: o.step, 'aria-label': o.name });
    const out = h('output');
    const key = `ws-${o.name}-${Math.random().toString(36).slice(2, 6)}`;
    const show = () => { out.textContent = o.fmt(Number(input.value)); };
    input.addEventListener('input', () => { show(); o.set(Number(input.value), key); });
    bind(() => { const v = o.get(); if (v == null) return; if (document.activeElement !== input) input.value = v; show(); });
    return h('label', { class: 'ctl os-ws' }, h('span', { class: 'ctl-label' }, o.name), out, h('span', { class: 'os-ws-row' }, h('span', {}, o.lo), input, h('span', {}, o.hi)));
  }
  // (Beta 3.64: Daylight is the fourth kind in Effects → Lights: Window light and Light shaft, which stood in Elements)
  const LT_GROUPS = [
    { value: 'holder', label: 'Holder', tip: 'A light with what holds it: a lamp, a lantern, a torch, candles or a fire' },
    { value: 'flame', label: 'Flame', tip: 'A flame and its light, for a fire or a torch painted on the map' },
    { value: 'plain', label: 'Just light', tip: 'Light only, nothing to see. Click a token: it carries it' },
    { value: 'day', label: 'Daylight', tip: 'Sunlight through a window, a beam through a hole, sun through leaves, god rays, a lens flare, stained glass, a patch of sun' }];
  const ltGroups = (get, set, day) => seg({ cls: `lt-groups${day ? ' lt-four' : ''}`, options: day ? LT_GROUPS : LT_GROUPS.slice(0, 3), get, set });
  // (review 14 Dec 2026, Glinn: "at least four more types of daylight") the tiles in their order; Sun through leaves and
  // God rays are painted (DAY_AREA: Box, Round, Brush), the others placed with a click
  const DAY = ['window', 'shaft', 'leafsun', 'dapple', 'godrays', 'flare', 'glass', 'sunpatch'];
  const DAY_AREA = new Set(['leafsun', 'dapple', 'godrays']);
  const dayNow = () => { const f = lookTarget(); if (ui.fxMode === 'place') return DAY.includes(f ? f.preset : ui.emitter) && !DAY_AREA.has(f ? f.preset : ui.emitter); if (ui.fxMode === 'paint') return DAY_AREA.has(f ? f.preset : ui.region); return false; };
  function armDaylight(id) {
    ui.fxSel = false; ui.ltDay = true; if (DAY.includes(id)) ui.dayKind = id;
    const k = DAY.includes(ui.dayKind) ? ui.dayKind : 'window';
    if (DAY_AREA.has(k)) { ui.fxMode = 'paint'; ui.region = k; if (!['box', 'round', 'brush'].includes(ui.paintShape)) ui.paintShape = 'box'; } else { ui.fxMode = 'place'; ui.emitter = k; }
  }
  function lightPanel(o = {}) {
    const P = () => { const f = o.picked ? o.picked() : null; return f && Fixtures.isLight(f) ? fxOf(f.id) : null; };
    const f0 = P();
    const out = [];
    const next = (patch, rebuild) => {
      Object.assign(ui.lt, patch); saveLt();
      if (ui.tool === 'fx' && ui.fxSel && o.head) { setFxSel(false); if (o.changed) o.changed(); return; } // (Beta 3.66: choosing a light to place puts Place in hand)
      if (rebuild && o.rebuild) o.rebuild(); else refreshPop(); if (o.changed) o.changed();
    };
    const upd = (patch, key) => { const f = P(); if (!f) return; if (key) send(key, 'fx.update', { id: f.id, ...patch }); else cmd('fx.update', { id: f.id, ...patch }); };
    if (f0 && o.head) {
      out.push(h('div', { class: 'look-head' }, h('span', { class: 'grow' }, h('b', {}, Fixtures.labelOf(f0, map()))), h('button', { class: 'btn ghost small', onclick: () => { selectFx(null); } }, iconEl('x'), 'Done')));
    }
    if (!f0) {
      out.push(ltGroups(() => ui.lt.group, (v) => { if (v === 'day') o.day(); else next({ group: v, reach: null }, true); }, !!o.day));
      const kinds = h('div', { class: 'tiles os-lights lt-kinds' }, ...Fixtures.kinds(ui.lt.group, lightRules()).map((d) => h('button', {
        class: 'tile', dataset: { v: d.id }, 'aria-label': d.label, 'data-tip': `${d.label}: ${d.wall != null ? 'click a wall' : d.group === 'plain' ? 'where you click, or on a token' : 'where you click'}`,
        onclick: () => next({ [ui.lt.group]: d.id, reach: null, wave: null, flicker: null, intensity: null }), // (a kind chosen: how its light lives is its own again)
      // (second walkthrough, 14 Dec 2026, Glinn: the tiles "basically are orange squares … we should just display the
      // physical object": a holder's tile shows the thing itself, the picture the map draws, on a stone floor)
      }, d.pic || d.thumb ? h('img', { class: d.pic ? 'lt-obj' : '', src: d.pic || d.thumb, alt: '', draggable: false }) : iconEl(d.icon), h('span', {}, d.label))));
      bind(() => { for (const b of kinds.children) b.classList.toggle('on', b.dataset.v === ltDef().id); });
      out.push(kinds);
    }
    // (14 Dec 2026, Glinn: "make it so you cannot place them unlit. That makes no sense." A Flame or a Just light has
    // nothing to show when it is out, so a new one is always lit and the row is away; a Holder may be placed cold, and
    // a light that is there may still be put out)
    const litSeg = seg({ cls: 'lt-lit', options: [{ value: 'unlit', label: 'Unlit' }, { value: 'lit', label: 'Lit' }],
      get: () => { const f = P(); return (f ? f.lit !== false : ui.lt.lit !== false) ? 'lit' : 'unlit'; },
      set: (v) => { const f = P(); if (f) cmd('fx.lit', { id: f.id, on: v === 'lit' }); else next({ lit: v === 'lit' }); } });
    bind(() => { litSeg.hidden = !P() && ui.lt.group !== 'holder'; });
    out.push(litSeg);
    out.push(colorSwatches(() => { const f = P(); return f ? (Fixtures.isOwnColor(f) ? '' : f.color) : ui.lt.color || ''; },
      (v, k) => { const f = P(); if (f) { if (k) send(k, 'fx.lightSet', { id: f.id, color: v || '' }); else cmd('fx.lightSet', { id: f.id, color: v || '' }); } else next({ color: v || '' }); }, 'Colour of its light'));
    out.push(wordSlider({ name: 'Reach', lo: 'short', hi: 'far', min: 5, max: 60, step: 5,
      get: () => { const f = P(); return f ? f.bright || 5 : ui.lt.reach || ltDef().bright; },
      set: (v, k) => { const f = P(); if (f) send(k, 'fx.lightSet', { id: f.id, bright: v }); else { ui.lt.reach = v; saveLt(); } },
      fmt: (v) => lightWord(v, v * 2) }));
    { // (Map sounds) a flame can sound: off unless switched on
      const preset = () => { const f = P(); const d = ltDef(); return f ? f.preset : (d.fx && d.fx.preset) || d.id; };
      const box = h('div', { class: 'stack' }, ...ownSoundRows(preset, () => { const f = P(); return f ? f.snd || null : ui.lt.snd ? {} : null; }, (v, k) => { if (P()) upd({ snd: v }, k); else next({ snd: !!v }); }, !!f0));
      out.push(shownIf(() => !!Hearing.ownOf({ preset: preset() }), box));
    }
    // More: how it lives (closed unless opened; it stays as it was left)
    const grp = () => { const f = P(); return f ? Fixtures.groupOf(f) : ui.lt.group; };
    const cone = () => { const f = P(); return f ? !!f.cone : !!ltDef().cone; };
    const flameBase = () => { const f = P(); const d = f ? Fixtures.defOfLight(f) : ltDef(); return ((d && d.r) || 1) * cellK(); };
    const satOwn = () => { const f = P(); return f ? ltSat({ ...f, sat: null }) : ui.lt.color ? 0.7 : 0.25; };
    const more = popFold('ltMore', popId === 'fx' ? 'Light settings' : 'More', // (YE30: the same fold as every other panel's More)
        slider({ label: 'Brightness', min: 0.1, max: 1, step: 0.05, get: () => { const f = P(); return f ? f.intensity ?? 1 : ui.lt.intensity ?? ltDef().intensity ?? 1; }, set: (v, k) => { if (P()) upd({ intensity: v }, k); else { ui.lt.intensity = v; saveLt(); } }, fmt: pct }),
        // (YE26: one choice for how it lives: Steady and Flicker are the flicker switch, Pulse and Sputter the wave)
        seg({ label: 'Its light', options: [{ value: 'steady', label: 'Steady' }, { value: 'flicker', label: 'Flicker', tip: 'A flame\'s restless light' }, { value: 'pulse', label: 'Pulse', tip: 'Breathes slowly: magic, a heartbeat' }, { value: 'sputter', label: 'Sputter', tip: 'A dying torch: it gutters and almost goes out now and then' }],
          get: () => { const f = P(); const wave = (f ? f.wave : ui.lt.wave ?? ltDef().wave) || ''; const fl = f ? !!f.flicker : ui.lt.flicker ?? ltDef().flicker ?? true; return wave || (fl ? 'flicker' : 'steady'); },
          set: (v) => { const wave = v === 'pulse' || v === 'sputter' ? v : ''; const patch = { flicker: v === 'flicker', wave }; if (P()) upd({ ...patch, wave: wave || null }); else next(patch); } }),
        // (YE30: "Its own" at the strength the light comes with, and the slider snaps there)
        slider({ label: 'Colour strength', min: 0, max: 1, step: 0.05, get: () => { const f = P(); return f ? ltSat(f) : ui.lt.sat ?? satOwn(); }, set: (v, k) => { if (Math.abs(v - satOwn()) < 0.03) v = satOwn(); if (P()) upd({ sat: v }, k); else { ui.lt.sat = v; saveLt(); } }, fmt: (v) => (Math.abs(v - satOwn()) < 0.03 ? 'Its own' : v < 0.05 ? 'None' : v >= 0.95 ? 'Full colour' : pct(v)) }),
        shownIf(cone, slider({ label: 'Facing', tip: 'Ctrl + wheel turns it too', min: 0, max: 355, step: 5, get: () => { const f = P(); const v = f ? f.angle : ui.look.angle; return (((v ?? 0) % 360) + 360) % 360; }, set: (v, k) => { if (P()) upd({ angle: v }, k); else ui.look.angle = v; }, fmt: (v) => `${Math.round(v)}°` })),
        shownIf(() => grp() !== 'plain', slider({ label: 'Flame size', min: 0.4, max: 3, step: 0.05, get: () => { const f = P(); return f ? (f.r || flameBase()) / flameBase() : ui.lt.size || 1; }, set: (v, k) => { if (P()) upd({ r: round(v * flameBase(), 4) }, k); else { ui.lt.size = v; saveLt(); } }, fmt: (v) => `${round(v, 2)}×` })));
    out.push(more);
    // I7: the light's group (Hall torches): a trigger switches a whole group on or off
    if (f0) {
      const grpBtn = h('button', { class: 'btn small lt-group', onclick: (e) => {
        const f = P(); if (!f) return;
        const r = e.currentTarget.getBoundingClientRect();
        const have = [...new Set(map().fx.filter((x) => x.group && Fixtures.isLight(x)).map((x) => x.group))].sort();
        openMenu(r.left, r.bottom + 4, [...have.map((g) => ({ icon: 'bulb', checked: f.group === g, label: g, action: () => cmd('fx.update', { id: f.id, group: g }) })),
          ...(have.length ? ['-'] : []), { icon: 'plus', label: 'New group …', action: async () => { const mapId = S.editMapId; const g = await askText('A group of lights', '', { ok: 'Make it', placeholder: 'Hall lights' }); if (g) cmd('fx.update', { mapId, id: f.id, group: g }); } },
          ...(f.group ? [{ icon: 'x', label: 'In no group', action: () => cmd('fx.update', { id: f.id, group: null }) }] : [])]);
      } });
      bind(() => { const f = P(); const g = f && f.group; if (grpBtn.dataset.g === (g || '')) return; grpBtn.dataset.g = g || ''; grpBtn.replaceChildren(iconEl('bulb'), h('span', {}, g || 'None'), iconEl('chevron-down')); grpBtn.classList.toggle('on', !!g); });
      out.push(h('div', { class: 'ctl-row lt-grouprow', 'data-tip': 'Lights in one group are switched together by a trigger (Toolbox → Triggers)' }, h('span', { class: 'ctl-label grow' }, 'Group'), grpBtn));
    }
    if (f0 && o.remove) out.push(row(btn('Remove', 'trash', () => { const f = P(); if (f) { selectFx(null); undoable('fx.remove', { id: f.id }); } }, { kind: 'lt-remove', tip: 'Take this light away (Delete)' })));
    return out;
  }
  // 11 Dec 2026 (Glinn: "We need to be able to turn lightsources because they have irregular shapes. Ctrl-Scroll"): a light
  // with a holder, away from a wall, is turned as Ctrl + wheel turned the one in hand (ui.lt.turn); on a wall the wall turns it
  const ltTurned = (q) => (q.wall || !ui.lt.turn ? q : { ...q, rotation: normAngle((q.rotation || 0) + ui.lt.turn) });
  // place the next light (ui.lt) at pt: a wall light on the wall near it; just light on a token: the token carries it
  function placeLightAt(pt, tok, step) { // (YE30: step, { coalesce, stepLabel }: one undo step with the light it replaces)
    const L = ui.lt; const d = ltDef(); const k = cellK();
    const color = /^#[0-9a-f]{6}$/i.test(L.color || '') ? L.color.toLowerCase() : null;
    const wave = L.wave != null ? L.wave : d.wave; // (5 Dec 2026: the kind's own, unless chosen: the emergency light pulses)
    const more = { intensity: L.intensity ?? d.intensity ?? 1, flicker: L.flicker ?? d.flicker ?? true, lit: d.group !== 'holder' || L.lit !== false, ...(L.snd ? { snd: {} } : {}), ...(wave ? { wave } : {}), ...(L.sat != null ? { sat: L.sat } : color ? { sat: 0.7 } : {}) };
    const bright = L.reach || d.bright; const dim = L.reach ? L.reach * 2 : d.dim;
    if (d.group === 'holder') {
      const q = ltTurned(Fixtures.at(map(), pt, d.id));
      return cmd('fx.fixture', { kind: d.id, x: q.x, y: q.y, rotation: q.rotation, wall: q.wall || null, color, ...(L.reach ? { bright: L.reach } : {}), r: round(d.r * k * (L.size || 1), 4), ...more, ...step });
    }
    if (d.group === 'flame') return cmd('fx.add', { kind: 'emitter', preset: d.id, x: round(pt.x, 3), y: round(pt.y, 3), r: round(d.r * k * (L.size || 1), 4), color, bright, dim, ...more, ...step });
    return cmd('fx.add', { kind: 'light', preset: d.id, x: round(tok ? tok.x : pt.x, 3), y: round(tok ? tok.y : pt.y, 3), attachTo: tok ? tok.id : null, bright, dim, color: color || d.color, ...more, ...(d.cone ? { cone: d.cone, angle: ui.look.angle ?? 0 } : {}), ...step });
  }
  // ---------- Beta 3.60 (Glinn): Effects in three groups, built like Draw ----------
  //   Scene     the whole map: time of day, darkness, weather, wind; Indoors paints where the weather stays off
  //   Lights    the Light panel (Beta 3.54)
  //   Elements  what sits on the map, sorted by what it is. The effect knows how it goes down: an emitter with a
  //             click, a region with a box, a round or the brush (those tools come out at the side, as in Draw)
  // The group follows ui.fxMode ('weather' Scene · 'light' Lights · 'place' and 'paint' Elements), as everything that
  // opens Effects sets it; a click on a group tab sets it back.
  const FX_GROUPS = [
    { id: 'scene', label: 'Scene', icon: 'sun-moon', tip: 'Weather and indoors' }, // (review 14 Dec, point 13: the light went to Lights)
    { id: 'lights', label: 'Lights', icon: 'bulb', tip: 'Lamps, lanterns, torches, candles, fires and plain light, and the map\'s light' },
    { id: 'elements', label: 'Elements', icon: 'flame', get tip() { return rules().elements.tip; } },
    { id: 'wind', label: 'Wind', icon: 'wind', tip: 'Wind across the map and how the trees respond' },
    { id: 'sounds', label: 'Sounds', icon: 'volume', tip: 'Sounds with a place: louder the closer the heroes are' }]; // (Map sounds, 1 Jan 2027)
  // (5 Dec 2026, the review: no magic under Cyberpunk RED)
  const indoors = () => ui.fxMode === 'paint' && ui.region === 'roof';
  const fxGroup = () => (ui.fxMode === 'wind' ? 'wind' : ui.fxMode === 'sound' ? 'sounds' : ui.fxMode === 'light' ? (ui.lightTab === 'sources' ? 'lights' : 'scene') : ui.fxMode === 'weather' || indoors() ? 'scene' : dayNow() ? 'lights' : 'elements'); // (Beta 3.64: Daylight is part of Lights)
  const elKey = (el) => `${el.kind === 'region' ? 'r' : 'e'}:${el.id}`; // (YF10: as FXDATA.ELEMENTS' keys)
  const elOf = (kind, id) => FXDATA.ELEMENTS.find((x) => x.kind === kind && x.id === id) || (kind === 'region' && id === 'birdflight' ? { key: 'r:birdflight', kind, id, family: 'life', label: 'Circling birds' } : null); // (C14: no tile of its own: Circling birds → Over an area)
  // Beta 3.64: painted areas show a thin outline while Elements is open (Indoors: the roofs), and a click inside one
  // picks it. Which areas: every painted effect in Elements, the roofs while Indoors is in hand
  // Beta 3.66 (Glinn): only with the **Select** tool (ui.fxSel). With an effect in hand the map is clean: no outlines,
  // no markers, and a click or drag always makes the effect
  const areaTest = () => { if (ui.tool !== 'fx' || !ui.fxSel || !S || !S.map) return null; const g = fxGroup(); return indoors() ? (f) => f.preset === 'roof' : g === 'elements' ? (f) => f.preset !== 'roof' && !DAY_AREA.has(f.preset) : g === 'lights' ? (f) => DAY_AREA.has(f.preset) : null; }; // (review 14 Dec 2026: Daylight's painted kinds are picked in Lights)
  function syncAreas() {
    view.setAreas(areaTest() || (ui.tool === 'fx' && indoors() ? (f) => f.preset === 'roof' : null)); if (!areaTest()) setAreaHover(null); // (YF26: with Indoors in hand the roofs show as outlines)
    if (ui.tool === 'fx') { const snd = fxGroup() === 'sounds'; view.setHandles(snd ? 'sounds' : ui.fxSel ? 'all' : 'party'); view.setSounds(snd ? { heroes: sndHeroes() } : null); } // (the markers too; the party's stays, as in every tool)
    document.body.classList.toggle('fx-select', ui.tool === 'fx' && !!ui.fxSel);
  }
  function setFxSel(on) {
    ui.fxSel = !!on;
    if (!on && (ui.selFx || ui.selFxs.length)) { ui.selFx = null; ui.selFxs = []; view.selectFx(null); placeCard(); }
    openPop('fx'); updateBrushCursor(); showToolHint();
  }
  function setAreaHover(id) { view.hoverFx(id); document.body.classList.toggle('fx-pick', !!id); }
  // would a click here pick an area, and which? Only with the Select tool: any area under the pointer (a click beside
  // lets go). Smallest first; a click on the picked one takes the next
  function fxAreaAt(pt, e) {
    const test = areaTest(); if (!test || !pt) return null;
    const list = view.areasAt(pt.x, pt.y, test); if (!list.length) return null;
    const i = list.findIndex((f) => f.id === ui.selFx);
    return i < 0 ? list[0] : list.length > 1 ? list[(i + 1) % list.length] : list[0];
  }
  function armElement(el) { // the effect in hand: the next click or drag on the map makes it
    fxPolySettle(); // (11 Dec 2026: a Shape half clicked is made first, as the effect it was begun with)
    const e = el && elOf(el.kind, el.id) ? el : { kind: 'region', id: 'mist' };
    ui.fxEl = { kind: e.kind, id: e.id };
    if (e.kind === 'region') { ui.fxMode = 'paint'; ui.region = e.id; } else { ui.fxMode = 'place'; ui.emitter = e.id; }
    if (ui.paintShape === 'text' && !textTool()) ui.paintShape = 'box'; // (7 Dec 2026: Text is the Neon sign's alone)
    if (ui.paintShape === 'shape' && !polyTool()) ui.paintShape = 'box'; // (11 Dec 2026: Shape is Drop's and Rise's)
    const fe = elOf(e.kind, e.id); // (YF14: the family chip follows the effect in hand, so it is never filtered out)
    if (fe && ui.fxFam !== 'all' && ui.fxFam !== fe.family && FXDATA.FAMILIES.some((x) => x.id === fe.family)) { ui.fxFam = fe.family; try { localStorage.setItem('fxFam', fe.family); } catch {} }
  }
  function setFxGroup(g) {
    if (ui.selFx || ui.selFxs.length) { ui.selFx = null; ui.selFxs = []; view.selectFx(null); placeCard(); }
    if (g !== 'scene') ui.wxOpen = null; // (a weather layer's card beside Scene goes with it)
    if (g === 'wind') { fxPolySettle(); ui.fxMode = 'wind'; ui.fxSel = false; ui.fxFly = false; }
    else if (g === 'sounds') { fxPolySettle(); ui.fxMode = 'sound'; }
    else if (g === 'scene') ui.fxMode = 'weather';
    else if (g === 'lights') { if (ui.ltDay) armDaylight(); else { ui.fxMode = 'light'; ui.lightTab = 'sources'; } } else armElement(ui.fxEl);
    openPop('fx'); updateBrushCursor(); showToolHint();
  }
  const fxFold = (key, label, ...kids) => popFold(key, label, ...kids);
  // Second Builder (second-sun-sand-gears): the painted effect in hand takes no brush (Turning parts)
  const noBrush = () => ui.fxMode === 'paint' && !lookTarget() && !!(FXDATA.REGIONS.find((d) => d.id === ui.region) || {}).noBrush;
  const SHAPE_TOOLS = [
    ['box', 'Box', 'square', 'Drag a box on the grid (Shift: a square · Alt: erase a box)'], ['round', 'Round', 'circle', 'Drag a round on the grid (Shift: a circle · Alt: erase a round)'],
    ['brush', 'Brush', 'brush', 'Paint it on freely ([ and ] size the brush)'], ['erase', 'Erase', 'eraser', 'Brush away any painted effect']];
  // 11 Dec 2026 (Glinn: "we need the shape tool for Drop and Rise"): Shape, the corners clicked one by one, as in Draw
  const POLY_TOOL = ['shape', 'Shape', 'polygon', 'Click the corners; click the first again (or Enter) to close it (Alt: erase)'];
  const polyTool = () => ui.fxMode === 'paint' && !lookTarget() && (ui.region === 'drop' || ui.region === 'rise');
  // 7 Dec 2026: a Neon sign of letters: a click on the map, type it, and it stands there as tubes (neon-text.js)
  const TEXT_TOOL = ['text', 'Text', 'typography', 'Click the map and type: a sign of neon letters'];
  const textTool = () => ui.fxMode === 'paint' && ui.region === 'neon';
  let fxSides = null; let fxGalScroll = 0; let fxShown = '';
  let omTap = null; // (16 Dec 2026) On this map: the tile clicked last and when (a second click soon after is a double click)
  let omShown = null; let omEl = null; // (fixes C 3) On this map in the last build: 'out', 'in' (the tab) or null; the slide-out shown
  function buildFxPop(o = {}) {
    if (noBrush() && ui.paintShape === 'brush') ui.paintShape = 'round'; // Second Builder (second-sun-sand-gears): Turning parts: only Round and Box
    if (ui.paintShape === 'text' && !textTool()) ui.paintShape = 'box';
    if (ui.paintShape === 'shape' && !polyTool()) ui.paintShape = 'box';
    if (ui.fxMode === 'light' && ui.lightTab !== 'sources') ui.fxMode = 'weather'; // (the map's light is part of Scene)
    const group = fxGroup();
    syncAreas();
    let body = []; let fly = null; let om = null;
    if (group === 'wind') body = windSection();
    else if (group === 'sounds') body = soundRows(); // (Map sounds)
    else if (group === 'scene') ({ body, fly, om } = sceneRows(o));
    else if (group === 'lights' && dayNow()) { ({ body, fly } = elementRows({ day: true })); body = [mapLightRows(), ...body]; } // (review 14 Dec, point 13: Map light on top)
    else if (group === 'lights') body = [mapLightRows(), h('div', { class: 'light-card' }, ...lightPanel({ picked: () => lookTarget(), rebuild: () => openPop('fx'), head: true, remove: true, day: () => { armDaylight(); openPop('fx'); updateBrushCursor(); showToolHint(); } }))];
    else { ({ body, fly } = elementRows()); om = onThisMap(weatherPanel({ parts: true, first: () => rules().weather }), { ...o, past: true }); }
    if (ui.selFxs.length > 1) { // (XA7: several picked on the map: what they share, for all of them)
      const ids = ui.selFxs.filter((id) => fxOf(id)); const kit = detailKit('fp');
      body = [h('div', { class: 'light-card' }, fxAllDetail(ids, ids.every((id) => Fixtures.isLight(fxOf(id))), 'pick', kit.local, kit.sl))]; fly = null; om = null; foldNow = null;
    }
    if (!om) omShown = null;
    if (foldNow?.key === 'ltMore' && group === 'lights' && !fly) {
      dockAssetCard();
      foldNow.card.classList.add('light-dock');
    } else if (foldNow) { if (fly) foldDrop(); else fly = foldTake(); } // (review 14 Dec, point 8: a fold's card stands where Effects' cards stand, one at a time)
    // (Beta 3.66: the tools beside the panel: Select first, then how the effect in hand goes down: Box, Round, Brush,
    // Erase for a painted one, Place for a click effect or a light)
    const paints = ((group === 'elements' || group === 'lights') && ui.fxMode === 'paint') || indoors(); // (review 14 Dec 2026: Sun through leaves and God rays are painted in Lights → Daylight)
    const tools = group === 'elements' || group === 'lights' || group === 'sounds' || indoors();
    const toolList = [['select', 'Select', 'pointer', 'Pick what is on the map: click an effect\'s marker or inside a painted area to change it, drag a marker to move it'],
      ...(paints ? SHAPE_TOOLS.filter(([v]) => !(v === 'brush' && noBrush())).flatMap((t) => (t[0] === 'erase' && textTool() ? [TEXT_TOOL, t] : t[0] === 'brush' && polyTool() ? [POLY_TOOL, t] : [t])) : [['place', 'Place', 'map-pin', 'Click the map to place it']])];
    const toolOn = (v) => (v === 'select' ? !!ui.fxSel : !ui.fxSel && (v === 'place' || ui.paintShape === v));
    const slide = o.again && fxShown === `${group}|${tools}|${paints}` ? '' : ' slide';
    fxShown = `${group}|${tools}|${paints}`;
    const groups = h('div', { class: `os-tools os-tabs os-groups fx-groups${o.again ? '' : ' slide'}` }, ...FX_GROUPS.map((g, i) => h('button', {
      class: `tile ${g.id === group ? 'open' : ''}`, dataset: { v: `fxg-${g.id}`, g: g.id }, 'data-tip': g.id === group ? null : g.tip, 'aria-label': g.label, style: `--i:${i}`, onclick: () => setFxGroup(g.id), // (YF14: no tip over the tools from the open tab)
    }, iconEl(g.icon), h('span', {}, g.label))));
    const shapes = tools ? h('div', { role: 'group', 'aria-label': 'Placement tools', class: `os-tools os-tabs os-tabs2 fx-placement g-${group}${slide}` }, ...toolList.map(([v, label, icon, tip], i) => h('button', {
      class: `tile ${toolOn(v) ? 'on' : ''}`, 'aria-pressed': String(toolOn(v)), dataset: { v: `fxt-${v}` }, 'data-tip': tip, 'data-key': v === 'select' ? 'E' : null, 'aria-label': label, style: `--i:${i}`,
      onclick: () => { fxPolySettle(); if (v !== 'select' && v !== 'place') ui.paintShape = v; setFxSel(v === 'select'); },
    }, iconEl(icon), h('span', {}, label)))) : null;
    // (fixes C 3) with On this map slid out, a tile's card stands beside it, level with the tile, and slides under it
    const wrap = fly ? h('div', { class: 'os-flywrap fx-flywrap' + (tools ? ' past-parts' : ''), style: om && om.cardOff ? `--off:${om.cardOff}px` : null }, fly) : null;
    if (foldNow && wrap) foldNow.wrap = wrap;
    if (wrap) wrap._place = () => (om && om.place(wrap)) || placeBeside(wrap); // (review 14 Dec, second walkthrough: a weather layer's card level with its tile, any other from the panel's top; a fold's card: placeFold)
    fxSides = { els: [groups, shapes, wrap, ...(om ? om.els : [])], after: om ? () => { om.clear(); if (wrap) om.place(wrap); } : null };
    return h('div', { class: 'stack fx-panel fx-' + (group === 'wind' ? 'windpage' : group) }, ...body.filter(Boolean));
  }
  // Scene (8 Dec 2026, Glinn's layout A): WEATHER: this game's mixes (More for the rest), Lightning, the wind. (Review 14 Dec 2026, point 13: the map's light went to the top of Lights, mapLightRows) ON THIS MAP (fixes C 3, his mock-up A) is a slide-out
  // beside the rail: a tile for each weather layer, each kind of effect placed and the lights (a click opens its
  // settings, the eye hides it, Add puts a weather layer in). A weather layer's sliders stand on a card beside it
  // (ui.wxOpen), with its trash.
  // (review 14 Dec 2026, point 13, Glinn: "we'll go with the setup order. Let's keep the map light at the top, because
  // it's very small anyway") MAP LIGHT on top of Lights, as it stood in Scene: the time of day, Darkness, the colour of
  // the dark (one colour control as a light's: its swatches and any colour). (Review 14 Dec, second walkthrough: no More
  // any more, Moths round the lights went, Remember lit areas and Forget lit areas are in Fog → Sight only; Changes come
  // in went too: every change comes in over FXDATA.CHANGE_S, light.update's fade: true)
  function mapLightRows() {
    const moods = hotTiles(tiles(FXDATA.MOODS.map((m) => ({ id: m.id, label: m.label, icon: m.icon, tip: m.tip })), () => map().light.mood || null, (v) => setMood(v)), (id) => { const m = FXDATA.MOODS.find((x) => x.id === id); return m && { kind: 'light', ref: m.id, label: m.label, icon: m.icon }; });
    moods.classList.add('fx-moods');
    return h('div', { class: 'stack ml-block' },
      h('div', { class: 'ctl' }, h('div', { class: 'row fx-sec-row' }, h('span', { class: 'ctl-label fx-sec grow' }, iconEl('sun'), 'Map light')), moods),
      // (YE4: each step eases from what shows now, anchored at the change: a fast drag no longer pulses the table)
      slider({ label: 'Darkness', min: 0, max: 1, step: 0.01, mark: Vision.DARK, get: () => map().light.darkness, set: (v, k) => send(k, 'light.update', { darkness: v, fade: 1.5 }), fmt: (v) => (v < 0.01 ? 'Off (daylight)' : v > 0.995 ? 'Pitch black' : v >= Vision.DARK ? `${pct(v)} · only lit ground is seen` : pct(v)) }), // (YE18: from the mark on sight needs light)
      colorSwatches(() => map().light.tint || '#03040a', (v, k) => (k ? send(k, 'light.update', { tint: v, fade: 0 }) : cmd('light.update', { tint: v, fade: true })), 'Colour of the dark', FXDATA.TINTS),
      sep());
  }
  function sceneRows(o = {}) {
    const W = weatherPanel({ parts: true, first: () => rules().weather });
    const roof = btn('Indoors', 'umbrella', () => {
      if (indoors()) ui.fxMode = 'weather'; else { ui.fxMode = 'paint'; ui.region = 'roof'; if (ui.paintShape === 'erase') ui.paintShape = 'box'; }
      openPop('fx'); updateBrushCursor(); showToolHint();
    }, { kind: `small ghost fx-indoors${indoors() ? ' on' : ''}`, tip: 'Paint over houses and caves: rain, snow and the other weather stay off there. Not seen on the TV' });
    const sec = (icon, label, ...right) => h('div', { class: 'row fx-sec-row' }, h('span', { class: 'ctl-label fx-sec grow' }, iconEl(icon), label), ...right);
    const onMap = onThisMap(W, o);
    return {
      fly: onMap.fly, om: onMap,
      body: [
        h('div', { class: 'ctl' }, sec('cloud', 'Weather', W.save, roof), W.presets),
        W.strike,
        indoors() ? greyIf(() => ui.paintShape !== 'brush' && ui.paintShape !== 'erase', slider({ label: 'Brush size', min: 0.5, max: 8, step: 0.25, get: () => ui.paintIn, set: (v) => { ui.paintIn = v; peekBrush(); }, fmt: (v) => `${v}″` })) : null,
      ],
    };
  }
  // ON THIS MAP: what the map holds, a tile each. Weather layers one by one; effects by kind ("Neon sign", ×2), their
  // picture as in Elements; one Lights tile for every light. Draw's ground effects and the Indoors roofs are not here.
  function onThisMap(W, o = {}) {
    const wxLayers = () => map().weather.layers.filter((l) => !l.dying);
    const items = () => {
      const m = map(); const out = [];
      for (const L of wxLayers()) {
        const d = WT[L.type] || { label: L.type, icon: 'cloud' };
        out.push({ k: `wx:${L.id}`, kind: 'weather', name: d.label, icon: d.icon, tint: L.color || d.color || '#8d97a8', hidden: !!L.hidden, n: 1, L, sub: 'weather' });
      }
      const kinds = new Map();
      for (const f of m.fx) {
        if (f.os || f.preset === 'roof' || f.kind === 'sound' || Fixtures.isLight(f)) continue;
        const key = `${f.kind}:${f.preset}`;
        if (!kinds.has(key)) kinds.set(key, []);
        kinds.get(key).push(f);
      }
      for (const [key, fs] of kinds) out.push({ k: `fx:${key}`, kind: 'element', name: fxLabel(fs[0]), f: fs[0], hidden: fs.every((f) => f.hidden), n: fs.length, ids: fs.map((f) => f.id), sub: 'element' });
      const lights = m.fx.filter((f) => Fixtures.isLight(f) && f.preset !== 'party' && !f.eye); // (YF1: the party's marker and the players' eyes are not lamps; hiding Lights never blinds the party)
      if (lights.length) out.push({ k: 'lights', kind: 'lights', name: 'Lights', icon: 'bulb', tint: '#ffcf70', hidden: lights.every((f) => f.hidden), n: lights.length, ids: lights.map((f) => f.id), sub: `${lights.length} light${lights.length === 1 ? '' : 's'}` });
      const snds = m.fx.filter((f) => f.kind === 'sound'); // (Map sounds: one tile for all of them, as the lights)
      if (snds.length) out.push({ k: 'sounds', kind: 'sounds', name: 'Sounds', icon: 'volume', tint: '#9ecbff', hidden: snds.every((f) => f.hidden), n: snds.length, ids: snds.map((f) => f.id), sub: `${snds.length} sound${snds.length === 1 ? '' : 's'}` });
      return out;
    };
    const grid = h('div', { class: 'fx-onmap', role: 'list', 'aria-label': 'On this map' });
    const n = h('span', { class: 'om-n' });
    const NOIMG = new Set(['sway', 'roof', 'turn']); // (as in Elements: no picture of their own)
    const picOf = (it) => {
      const many = it.kind === 'element' && it.n > 1 ? h('span', { class: 'om-count' }, `×${it.n}`) : null; // ("Neon sign ×2")
      if (it.kind === 'element' && (it.f.kind === 'region' || it.f.kind === 'emitter') && !NOIMG.has(it.f.preset)) return h('span', { class: 'om-pic' }, FxThumbs.img(it.f.kind, it.f.preset, { w: 104, h: 72, zoom: 1, ...(it.f.color ? { color: it.f.color } : {}), ...(it.f.variant ? { variant: it.f.variant } : {}) }), many);
      const c = it.tint || '#8d97a8';
      return h('span', { class: 'om-pic noimg', style: `background:linear-gradient(135deg, color-mix(in srgb, ${c} 42%, #23252b), #16171b)` }, iconEl(it.kind === 'element' ? SceneView.fxIcon(it.f) : it.icon), many);
    };
    const open = (it) => {
      if (it.kind === 'weather' && fxGroup() !== 'scene') { ui.wxOpen = it.L.id; setFxGroup('scene'); return; } // (YF9: from Elements, its card in Scene)
      if (it.kind === 'weather') { ui.wxOpen = ui.wxOpen === it.L.id ? null : it.L.id; openPop('fx'); return; }
      if (it.kind === 'lights' || it.kind === 'sounds') { setFxGroup(it.kind); return; }
      ui.wxOpen = null;
      if (ui.region === 'roof') { if (ui.fxMode === 'paint') ui.fxMode = 'weather'; ui.region = ui.fxEl.kind === 'region' ? ui.fxEl.id : 'mist'; } // (Indoors, in hand or left over, would keep it in Scene)
      const at = it.ids.indexOf(ui.selFx); selectFx(it.ids[(at + 1) % it.ids.length]); // (the Elements card of the first of them; YF16: again, the next)
    };
    // (16 Dec 2026, Glinn: a click marks the effect on the map; "when I double click, that it opens the menu") a double
    // click opens its settings, as its card's "… settings" button does; a weather layer's card stays open. Timed here,
    // not by dblclick: the first click builds the panel anew, so the second lands on another button
    const settings = (it) => {
      if (it.kind === 'weather') { ui.wxOpen = it.L.id; openPop('fx'); return; }
      if (it.kind !== 'element') return;
      if (!it.ids.includes(ui.selFx)) selectFx(it.ids[0]);
      ui.fxFly = true; openPop('fx');
    };
    const tap = (it) => { const now = performance.now(); const two = !!omTap && omTap.k === it.k && now - omTap.at < 450; omTap = two ? null : { k: it.k, at: now }; if (two) settings(it); else open(it); };
    const eye = (it) => (it.kind === 'weather' ? cmd('weather.update', { id: it.L.id, hidden: !it.hidden }) : cmd('fx.many', { cmd: 'fx.update', ids: it.ids, patch: { hidden: !it.hidden } }));
    const tip = (it) => (it.kind === 'weather' ? `${it.name}: its settings` : it.kind === 'lights' ? 'The lights: Effects → Lights' : it.kind === 'sounds' ? 'The sounds: Effects → Sounds' : `${it.name}${it.n > 1 ? ` (${it.n})` : ''}: pick it; double-click: its settings`);
    const add = h('button', { class: 'om-t om-add', 'aria-label': 'Add a weather layer', 'data-tip': 'Add a single weather layer',
      onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); openMenu(r.left, r.bottom + 6, FXDATA.WEATHER_TYPES.map((t) => ({ icon: t.icon, label: t.label, checked: W.has(t.id), action: () => W.toggleLayer(t) }))); } }, iconEl('plus'), h('span', {}, 'Add'));
    let sig = '';
    bind(() => {
      const list = items();
      const nsig = JSON.stringify([map().id, list.map((it) => [it.k, it.name, it.hidden, it.n, it.tint, it.f ? [it.f.color, it.f.variant] : 0, it.ids || 0]), ui.wxOpen]); // (audit 25 Dec 2026: and which map and which effects: on another map with the same kinds, the tiles still worked on the ones of the map before)
      n.textContent = String(list.length);
      if (nsig === sig) return;
      sig = nsig;
      grid.replaceChildren(...list.map((it) => h('div', { class: `om-t${it.hidden ? ' off' : ''}${it.kind === 'weather' && ui.wxOpen === it.L.id ? ' sel' : ''}`, role: 'listitem', dataset: { k: it.k } },
        h('button', { class: 'om-main', 'aria-label': it.name, 'data-tip': tip(it), onclick: () => tap(it) },
          picOf(it), h('span', { class: 'om-nm ellipsis' }, it.name), h('span', { class: 'om-ty' }, it.sub)),
        h('button', { class: 'om-eye', 'aria-label': it.hidden ? 'Show to players' : 'Hide from players', 'data-tip': it.hidden ? 'Hidden' : 'Seen', onclick: () => eye(it) }, iconEl(it.hidden ? 'eye-off' : 'eye')))), add);
    });
    // (fixes C 3, Glinn's mock-up A) the tiles on a slide-out beside the rail (past Indoors' tools while they are out):
    // its head has the count and a ‹ that slides it in; slid in, a tab on the rail's edge slides it out. It stays as the
    // GM left it, also after a restart (localStorage, as the panels' other choices)
    const out = !!ui.fxOnMap; const past = !!o.past || indoors();
    const setOut = (v) => { ui.fxOnMap = v; try { localStorage.setItem('fxOnMap', v ? '1' : '0'); } catch {} if (!v) ui.wxOpen = null; openPop('fx'); };
    const off = past ? 144 : 76; const W_SO = 236; // (as .os-flywrap.past-parts; the slide-out's width, styles.css .fx-om)
    const side = [];
    let so = null;
    if (out) {
      so = h('div', { class: `os-fly fx-om${o.again && omShown === 'out' ? '' : ' slide'}`, role: 'region', 'aria-label': 'On this map' },
        h('div', { class: 'os-fly-head' }, iconEl('stack-2'), h('b', {}, 'On this map'), n,
          h('button', { class: 'icon-btn om-in', 'aria-label': 'Slide in', 'data-tip': 'Slide in', onclick: () => setOut(false) }, iconEl('chevron-left'))),
        grid);
      side.push(h('div', { class: `os-flywrap fx-omwrap${past ? ' past-parts' : ''}` }, so));
    } else {
      side.push(h('div', { class: `os-tabs fx-omtabs${past ? ' past-parts' : ''}${o.again && omShown === 'in' ? '' : ' slide'}` },
        h('button', { class: 'tile fx-omtab', 'aria-label': 'On this map', 'data-tip': 'Slide out', onclick: () => setOut(true) }, h('span', { class: 'om-v' }, h('span', {}, 'On this map'), n), iconEl('chevron-right'))));
      if (o.again && omShown === 'out' && omEl) { // (the one that was out slides back in behind the panel)
        const gone = omEl.parentNode; omEl.classList.remove('slide'); omEl.classList.add('out');
        if (gone) { side.push(gone); setTimeout(() => gone.remove(), 240); }
      }
    }
    omShown = out ? 'out' : 'in'; omEl = so;
    // a weather layer's card beside the slide-out: its sliders and its trash (with Undo); it goes when the layer goes
    const L = out && ui.wxOpen ? wxLayers().find((l) => l.id === ui.wxOpen) : null;
    const shown = L ? L.id : null;
    let again = false;
    bind(() => {
      const ls = wxLayers();
      if (shown && ui.wxOpen === shown && !ls.some((l) => l.id === shown)) ui.wxOpen = null;
      const want = out && ui.wxOpen && ls.some((l) => l.id === ui.wxOpen) ? ui.wxOpen : null;
      if (want === shown || again) return;
      again = true; setTimeout(() => { if (popId === 'fx' && fxGroup() === 'scene') openPop('fx'); }, 0);
    });
    // the card level with its tile (placeBeside, the one rule of the cards beside a panel; false: no tile picked)
    const place = (wrap) => { const t = so && so.querySelector('.om-t.sel'); return !!t && placeBeside(wrap, { row: t, nudge: 6 }); };
    // (YF27) on a small screen the search bar at the top lay over the slide-out's head: it starts below the bar then
    // (review 14 Dec, second walkthrough: the slide-out follows placeBeside, top-aligned with the panel; the bar is its
    // lower limit)
    const clear = () => {
      const w = so && so.parentNode; const op = els.pop.offsetParent; if (!w || !op) return;
      const need = () => {
        const bar = document.querySelector('#cmdk .ck-bar'); if (!bar || !bar.offsetParent) return -Infinity;
        const b = bar.getBoundingClientRect(); const o0 = op.getBoundingClientRect();
        const x0 = o0.left + els.pop.offsetLeft + els.pop.offsetWidth + off; const top = o0.top + els.pop.offsetTop;
        if (x0 > b.right || x0 + W_SO < b.left) return -Infinity;
        return Math.ceil(b.bottom + 6 - top);
      };
      w._place = () => placeBeside(w, { minTop: need() });
      w._place();
    };
    if (!L) return { els: side, fly: null, place, clear, cardOff: out ? off + W_SO + 10 : (past ? 112 : 44) + 54 + 10 }; // (YF9: Elements' card past the slide-out; 14 Dec 2026, Glinn: "the settings box overlaps with the on this map box": slid in, its tab (styles.css .fx-omtabs: 44 or 112 px out, 54 wide) reaches past the card's 76 px, so the card stands past the tab too)
    const def = WT[L.type] || { label: L.type, icon: 'cloud' };
    const trash = h('button', { class: 'icon-btn', 'aria-label': 'Remove', 'data-tip': 'Remove',
      onclick: async () => { const mapId = map().id; ui.wxOpen = null; const r = await cmd('weather.remove', { id: L.id }); if (r && r.ok) toast(`${def.label} removed`, { undo: () => cmd('history.undo', { mapId, step: r.step }) }); } }, iconEl('trash')); // H5: with an Undo
    const fly = h('div', { class: 'os-fly os-fly-fx fx-fly wx-fly stack' },
      h('div', { class: 'os-fly-head' }, iconEl(def.icon), h('b', {}, def.label), trash, h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', onclick: () => { ui.wxOpen = null; openPop('fx'); } }, iconEl('x'))),
      wxDetail(L, def, bind));
    return { els: side, fly, place, clear, cardOff: off + W_SO + 10 };
  }
  // ---------- Map sounds (1 Jan 2027): Effects → Sounds (the rules: hearing.js) ----------
  // ui.snd: the sound in hand { kind, file (the GM's own instead), reach (null: the kind's), vol, walls }
  const sndHand = () => ui.snd || (ui.snd = { kind: 'campfire', file: null, reach: null, vol: Hearing.VOL, walls: 'muffle' });
  const sndKind = (id) => Hearing.kind(id) || Hearing.kind('file');
  const sndName = (f) => (f.file && f.file.name) || sndKind(f.preset).label;
  const sndHeroes = () => { const on = new Set(((map() || {}).layers || []).map((l) => l.id)); return Object.keys((S && S.pcTokens) || {}).filter((id) => on.has(id)); };
  const sndWord = (v) => { const U = Geom.unit(); return `${round(v * U.cell, 1)} ${U.unit}`; };
  const sndLevels = () => { const t = view.tableRectInMap(); return Hearing.levels(map(), sndHeroes(), { x: t.x + t.w / 2, y: t.y + t.h / 2, h: t.h }); };
  const SND_REACH = { label: 'Reach', min: 1, max: 40, step: 1, fmt: (v) => sndWord(v), typed: { show: (v) => round(v * Geom.unit().cell, 1), take: (n) => n / Geom.unit().cell } };
  // which file it plays: its own, else the kind's (main: LOOPS)
  const sndPlays = (o) => (o.file ? o.file : ((S && S.loops) || {})[o.preset || o.kind] || null); // (o: a sound of the map, or the one in hand)
  const sndChoose = (to) => { ui.sndFor = to; Drawer.open({ filter: 'sounds', purpose: 'placeSound', back: { pop: 'fx', tool: 'fx' } }); };
  function soundPicked(it) {
    const to = ui.sndFor || {}; ui.sndFor = null; const f = to.id ? fxOf(to.id) : null;
    if (f) cmd('fx.update', { id: f.id, preset: f.preset, path: it.path, name: it.name });
    else { Object.assign(sndHand(), { kind: 'file', file: { path: it.path, name: it.name }, reach: null }); setFxSel(false); }
  }
  function armSound(id) { Object.assign(sndHand(), { kind: id, file: null, reach: null }); ui.fxMode = 'sound'; setFxSel(false); }
  function placeSound(pt, e) {
    const H = sndHand();
    if (!sndPlays(H)) { sndChoose({}); return; }
    const tok = e.altKey ? null : tokenUnder(e.clientX, e.clientY); const name = H.file ? H.file.name : sndKind(H.kind).label;
    cmd('fx.add', { kind: 'sound', preset: H.kind, x: round(tok ? tok.x : pt.x, 3), y: round(tok ? tok.y : pt.y, 3), attachTo: tok ? tok.id : null, vol: H.vol, walls: H.walls, ...(H.reach ? { reach: H.reach } : {}), ...(H.file ? { path: H.file.path, name: H.file.name } : {}) })
      .then((r) => placedToast(r, name, tok ? `${tok.name || 'The token'} carries ${name.toLowerCase()}` : null));
  }
  function soundRows() {
    const f = lookTarget(); const was = f ? f.id : null;
    bind(() => { if (ui.tool === 'fx' && fxGroup() === 'sounds') view.setSounds({ heroes: sndHeroes() }); const x = lookTarget(); if ((x ? x.id : null) !== was && popId === 'fx' && fxGroup() === 'sounds') setTimeout(() => { if (popId === 'fx' && fxGroup() === 'sounds' && ((lookTarget() || {}).id || null) !== was) openPop('fx'); }, 0); });
    const get = (k) => { const x = f ? fxOf(f.id) : null; if (x) return k === 'walls' ? x.walls || 'muffle' : x[k]; const H = sndHand(); return k === 'reach' ? H.reach ?? sndKind(H.kind).reach : H[k]; };
    const set = (k, v, key) => { if (!f) { sndHand()[k] = v; refreshPop(); } else if (key) send(key, 'fx.update', { id: f.id, [k]: v }); else cmd('fx.update', { id: f.id, [k]: v }); };
    const K = sndKind(f ? f.preset : sndHand().kind);
    // the banner: its name, how it goes down
    const ban = h('div', { class: 'os-prev fx-ban snd-ban', style: `--c:${K.c}` }); let banSig = '';
    const wave = (id) => { let n = 7; for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) | 0; return h('span', { class: 'snd-wave' }, ...Array.from({ length: 62 }, (_, i) => { n = (n * 1103515245 + 12345) & 0x7fffffff; return h('i', { style: `height:${Math.round(12 + (n % 1000) / 1000 * (34 + 30 * Math.sin(i / 7) ** 2))}%` }); })); };
    bind(() => {
      const x = f ? fxOf(f.id) : null; if (f && !x) return; const H = sndHand(); const name = x ? sndName(x) : H.file ? H.file.name : K.label;
      const ns = JSON.stringify([name, x && x.hidden, x && !!x.attachTo]); if (ns === banSig) return; banSig = ns;
      ban.replaceChildren(wave(K.id), ...(x ? [h('span', { class: 'fx-ban-tag' }, x.hidden ? 'muted' : 'picked')] : []), h('div', { class: 'cap' }, h('b', {}, name), x ? (x.attachTo ? 'carried by a token' : 'on the map · drag it to move') : 'click the map to place it'));
    });
    const sliders = [slider({ ...SND_REACH, get: () => get('reach'), set: (v, k) => set('reach', v, k) }), slider({ def: Hearing.VOL, label: 'Volume', min: 0, max: 1, step: 0.01, get: () => get('vol'), set: (v, k) => set('vol', v, k), fmt: pct })];
    const walls = seg({ label: 'Walls', options: [{ value: 'muffle', label: 'Muffle', tip: 'Dull behind a door, softer round a corner' }, { value: 'silence', label: 'Silence', tip: 'Heard only in sight' }, { value: 'ignore', label: 'Ignore', tip: 'Only the distance counts' }], get: () => get('walls'), set: (v) => set('walls', v) });
    if (f) {
      const file = h('div', { class: 'snd-item' }); let fs = '';
      bind(() => {
        const x = fxOf(f.id); if (!x) return; const p = sndPlays(x); const ns = JSON.stringify([p && p.path, p && p.name, p && p.missing, !!x.file]); if (ns === fs) return; fs = ns;
        file.replaceChildren(h('div', { class: 'snd-row' }, iconEl('music'), h('span', { class: `ellipsis grow ${!p || p.missing ? 'danger-text' : ''}` }, p ? `${p.name}${p.missing ? ' (missing)' : ''}` : 'No file'),
          ...[p && p.path && !p.missing ? ib('player-play', `Listen to ${p.name}`, (e) => Drawer.togglePreview({ path: p.path }, e.currentTarget), { tip: 'Listen here on the PC' }) : null,
            ib('refresh', 'Choose another', () => sndChoose({ id: f.id })),
            x.file && x.preset !== 'file' ? ib('arrow-back-up', `Back to ${K.label}`, () => cmd('fx.update', { id: f.id, preset: f.preset })) : null].filter(Boolean)));
      });
      return [ban, sliders[1], sliders[0], walls, h('div', { class: 'ctl' }, h('span', { class: 'ctl-label' }, 'Sound'), file),
        row(btn('All sounds', 'arrow-left', () => selectFx(null), { kind: 'small ghost fx-back', tip: 'Let go of it (also Esc, or a click on the empty map)' }))];
    }
    // who hears: the heroes (the one who hears a sound best), one of them, or the table's view from above
    const hearNow = () => map().hear || {};
    const heroOf = () => { const ids = sndHeroes(); const id = ids.includes(hearNow().who) ? hearNow().who : ids[0]; return id ? layer(id) : null; };
    const from = seg({ label: 'Heard from', options: [{ value: 'heroes', label: 'Heroes', tip: 'The hero who hears a sound best' }, { value: 'one', label: 'One hero' }, { value: 'table', label: 'Table view', tip: 'The middle of the TV\'s picture, from above: closer when you zoom in' }],
      get: () => hearNow().from || 'heroes', set: (v) => cmd('hear.set', { from: v === 'heroes' ? null : v, who: v === 'one' ? (heroOf() || {}).id || null : null }) });
    const who = h('button', { class: 'btn small snd-who', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); const now = (heroOf() || {}).id; openMenu(r.left, r.bottom + 4, sndHeroes().map((id) => ({ icon: 'user', label: (layer(id) || {}).name || 'Hero', checked: id === now, action: () => cmd('hear.set', { from: 'one', who: id }) }))); } });
    bind(() => { const l = heroOf(); who.hidden = hearNow().from !== 'one'; who.disabled = !l; const t = l ? l.name || 'Hero' : 'No hero on this map'; if (who.dataset.t !== t) { who.dataset.t = t; who.replaceChildren(iconEl('ear'), h('span', { class: 'ellipsis' }, t), iconEl('chevron-down')); } });
    const gal = h('div', { class: 'fx-gal snd-gal', role: 'radiogroup', 'aria-label': 'Sounds' }); let gs = '';
    bind(() => {
      const H = sndHand(); const ns = JSON.stringify([H.kind, H.file && H.file.path, ui.fxSel]); if (ns === gs) return; gs = ns;
      const tile = (id, label, icon, c, o) => h('button', { class: `fx-t snd-t ${o.on ? 'on' : ''}`, role: 'radio', 'aria-checked': String(!!o.on), dataset: { v: id }, 'aria-label': label, style: `--c:${c}`, onclick: o.run }, iconEl(icon), h('span', {}, label));
      gal.replaceChildren(...Hearing.KINDS.filter((k) => !k.effect).map((k) => tile(k.id, k.label, k.icon, k.c, { on: H.kind === k.id, run: () => armSound(k.id) })),
        tile('file', H.kind === 'file' && H.file ? H.file.name : 'From the Library', 'folder', '#e2b36a', { on: H.kind === 'file', run: () => sndChoose({}) }));
    });
    return [from, who, ban, gal, ...sliders, walls];
  }
  // an effect's own sound (a fire, water, a crowd): a switch, and while it is on how loud and how far. get: its snd or null
  function ownSoundRows(preset, get, set, picked) {
    const def = () => Hearing.ownOf({ preset: preset() }) || { reach: 9 }; const loud = ['crowd', 'traffic'].includes(preset());
    const put = (p, k) => set(picked ? p : { ...get(), ...p }, k);
    const on = () => !!get();
    return [toggle({ label: loud ? 'Heard by distance' : 'Sound', get: on, set: (v) => set(v ? {} : null) }), // (a crowd and traffic murmur over the whole map already)
      ...(picked || popId === 'fx' && ui.fxMode !== 'light' ? [shownIf(on, slider({ def: Hearing.VOL, label: 'Volume', min: 0, max: 1, step: 0.01, get: () => (get() || {}).vol ?? Hearing.VOL, set: (v, k) => put({ vol: v }, k), fmt: pct })),
        shownIf(on, slider({ ...SND_REACH, label: 'Heard as far as', get: () => (get() || {}).reach ?? def().reach, set: (v, k) => put({ reach: v }, k) }))] : [])];
  }
  // Elements. Nothing picked: the banner shows the effect in hand, the tiles pick another, the rows are its look.
  // An effect picked on the map: the panel is its card (eye, copy, bin; the tiles fold away); a click on the empty map,
  // Esc or "All elements" lets go.
  function elementRows(o = {}) {
    const f = lookTarget();
    const def = lookDef();
    const kind = f ? f.kind : ui.fxMode === 'paint' ? 'region' : 'emitter';
    const famOf = (e) => FXDATA.FAMILIES.find((x) => x.id === e.family);
    const erase = !f && kind === 'region' && ui.paintShape === 'erase';
    // the banner: a picture of it, its name, how it goes down
    const ban = h('div', { class: 'os-prev fx-ban' }); const cap = h('div', { class: 'cap' }); let banSig = '';
    const how = () => {
      if (f) return f.sign ? 'drag it to move · a corner to bend' : f.kind === 'region' ? 'on the map' : 'on the map · drag it to move';
      if (kind === 'emitter') { const v = def && def.kinds ? def.kinds.find((x) => x[0] === kindOf(def))[1].toLowerCase() : null; return ['a click', v].filter(Boolean).join(' · '); }
      const shape = { box: 'a box', round: 'a round', shape: 'its corners', brush: 'the brush', erase: 'erase', text: 'a click, then type' }[ui.paintShape] || 'a box';
      return erase ? 'rubs out any painted effect' : [shape, def && def.live ? (!stillMap() ? 'needs a still map picture' : def.live === 'wet' ? 'wets the map picture' : def.live === 'drop' ? 'the ground falls away' : def.live === 'rise' ? 'the ground stands up' : 'lights up the map picture') : null, def && def.noColor ? null : lookGet('color') ? 'your colour' : 'its own colour'].filter(Boolean).join(' · ');
    };
    // (YF14) a tile hovered: how that one goes down, with the shape in hand (a click for a placed one)
    const liveWord = (d) => (d && d.live ? (!stillMap() ? 'needs a still map picture' : d.live === 'wet' ? 'wets the map picture' : d.live === 'drop' ? 'the ground falls away' : d.live === 'rise' ? 'the ground stands up' : 'lights up the map picture') : null);
    const tileHow = (e, d) => (e.kind !== 'region' ? 'a click' : [{ round: 'a round', brush: 'the brush' }[ui.paintShape] || 'a box', liveWord(d)].filter(Boolean).join(' · '));
    const picture = (k, d, look, play) => (k === 'region' && (d.id === 'sway' || d.id === 'roof' || d.id === 'turn') ? h('span', { class: 'fx-pic noimg' }, iconEl(d.icon)) : (play ? FxThumbs.play : FxThumbs.img)(k, d.id, { w: 284, h: 86, zoom: 0.56, ...look })); // (Beta 3.64: the banner's picture plays)
    const acts = f ? h('div', { class: 'fx-ban-acts' }) : null;
    const showBan = (k, d, look, title, text, tag) => { ban.replaceChildren(...[picture(k, d, look, true), tag ? h('span', { class: 'fx-ban-tag' }, tag) : null, acts, cap].filter(Boolean)); cap.replaceChildren(h('b', {}, title), text); };
    const paintBan = (force) => {
      if (!def) return;
      const look = { color: lookGet('color') || null, variant: lookGet('variant') || null };
      const sig = JSON.stringify([kind, def.id, look, how(), f && f.hidden]);
      if (!force && sig === banSig) return;
      banSig = sig; showBan(kind, def, look, erase ? 'Erase' : def.label, how(), f ? 'picked' : null);
    };
    bind(() => paintBan(false));
    if (f) {
      const eye = h('button', { class: 'icon-btn', onclick: () => { const x = lookTarget(); if (x) cmd('fx.update', { id: x.id, hidden: !x.hidden }); } });
      bind(() => { const x = lookTarget(); const hid = !!(x && x.hidden); if (eye.dataset.h === String(hid)) return; eye.dataset.h = String(hid); eye.classList.toggle('on', hid); eye.replaceChildren(iconEl(hid ? 'eye-off' : 'eye')); eye.dataset.tip = hid ? 'Hidden' : 'Seen'; eye.setAttribute('aria-label', hid ? 'Show to players' : 'Hide from players'); });
      acts.append(...[eye,
        f.kind === 'emitter' ? ib('copy', 'Duplicate', () => cmd('fx.duplicate', { id: f.id, dx: grid().size, dy: 0 })) : null,
        ib('trash', 'Remove', () => { selectFx(null); undoable('fx.remove', { id: f.id }); }, { danger: true, key: 'Del' })].filter(Boolean));
    }
    // its rows: only what fits it
    const rows = [];
    if (f && f.sign) { // (7 Dec 2026) a sign of letters: its text, typed again here
      const input = h('input', { type: 'text', class: 'sign-text', value: f.sign.text, maxlength: String(NeonText.MAX), spellcheck: 'false', 'aria-label': 'Text', 'data-tip': 'What the sign says' });
      const key = `sgt-${f.id}`;
      input.addEventListener('input', () => { const x = lookTarget(); const v = NeonText.clean(input.value); if (x && x.sign && v && v !== x.sign.text) send(key, 'fx.sign', { id: x.id, text: v }); });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') input.blur(); e.stopPropagation(); }); // (the keys are the field's: Delete takes a letter, not the sign)
      bind(() => { const x = lookTarget(); if (x && x.sign && document.activeElement !== input && input.value !== x.sign.text) input.value = x.sign.text; });
      rows.push(row(iconEl('typography'), input));
    }
    const my = {}; // (review 14 Dec 2026: the rows by name, for Daylight's card)
    if (def && def.kinds && !erase) rows.push(my.kinds = seg({ label: def.kindsLabel || 'What comes out', cls: def.kinds.length > 4 ? 'seg-wrap' : '', options: def.kinds.map(([v, label]) => ({ value: v, label })), get: () => kindOf(def), set: (v) => lookSet('variant', v) })); // (second-water-works: kindsLabel, kindOf)
    if (def && !erase && def.id === 'neon') { // (8 Dec 2026, Glinn: more flicker, the whole sign or its parts)
      rows.push(shownIf(() => kindOf(def) === 'faulty', slider({ def: LOOK_DEFAULT.flick, label: 'Flicker', min: 0, max: 1, step: 0.05, get: () => lookGet('flick'), set: (v, k) => lookSet('flick', v, k), fmt: (v) => (v < 0.2 ? 'rare' : v < 0.5 ? 'now and then' : v < 0.8 ? 'often' : 'constant') })));
      rows.push(shownIf(() => kindOf(def) === 'faulty', seg({ label: 'What flickers', options: [{ value: 'whole', label: 'Whole sign' }, { value: 'parts', label: 'Parts' }], get: () => (lookGet('parts') ? 'parts' : 'whole'), set: (v) => lookSet('parts', v === 'parts') })));
    }
    if (def && !def.noColor && !erase) rows.push(my.colour = def.colorKinds ? shownIf(() => def.colorKinds.includes(kindOf(def)), colorSwatches(() => lookGet('color'), (v, k) => lookSet('color', v, k))) : colorSwatches(() => lookGet('color'), (v, k) => lookSet('color', v, k))); // (second-bats-insects: colorKinds, a colour only for some kinds: Insects' butterflies)
    if (def && kind === 'emitter') {
      const base = () => def.r * cellK();
      rows.push(my.size = slider({ label: 'Size', min: 0.4, max: 3, step: 0.05, get: () => { const x = lookTarget(); return x ? x.r / base() : ui.look.size || 1; },
        set: (v, k) => { const x = lookTarget(); if (x) send(k, 'fx.update', { id: x.id, r: round(v * base(), 4) }); else { ui.look.size = v; saveLooks(); } }, fmt: (v) => (v < 0.7 ? 'small' : v < 1.3 ? 'medium' : v < 2.1 ? 'large' : 'huge') }));
    }
    if (def && !erase && BIRDS.has(def.id) && !f) rows.push(seg({ label: 'How they fly', options: [{ value: 'circling', label: 'Circle', tip: 'Round a spot: a click' }, { value: 'birdflight', label: 'Over an area', tip: 'Over what you paint, in loops and bends; a thin stroke: along it and back' }],
      get: () => def.id, set: (v) => { if (v === def.id) return; armElement({ kind: v === 'circling' ? 'emitter' : 'region', id: v }); if (ui.paintShape === 'erase') ui.paintShape = 'box'; openPop('fx'); updateBrushCursor(); showToolHint(); } }));
    if (def && !erase && BEASTS.has(def.id)) rows.push(slider({ def: LOOK_DEFAULT.critter, label: def.id === 'web' ? 'Size of the spiders' : def.id === 'crowd' ? 'Size of the people' : def.id === 'traffic' ? 'Size of the cars' : 'Size of the animals', min: def.id === 'crowd' ? 0.3 : 0.4, max: 2.5, step: 0.05, get: () => lookGet('critter') ?? 1, set: (v, k) => lookSet('critter', v, k), fmt: (v) => `${round(v, 2)}×` }));
    if (def && !erase && def.id === 'crowd') rows.push(seg({ label: 'They walk', options: [{ value: 'one', label: 'One way', tip: 'The way you paint' }, { value: 'both', label: 'Both ways', tip: 'Along the paint, there and back' }, { value: 'every', label: 'Every way', tip: 'Milling about' }], get: () => lookGet('way') || 'one', set: (v) => lookSet('way', v) })); // (Crowd)
    if (def && !erase && def.id === 'crowd') rows.push(slider({ label: 'Speed', min: 0.15, max: 5, step: 0.05, get: () => lookGet('speed'), set: (v, k) => lookSet('speed', v, k), fmt: (v) => `${round(v, 2)}×` })); // (YD34: in the panel, as Traffic's)
    if (def && !erase && def.id === 'traffic') rows.push(seg({ label: 'They drive', options: [{ value: 'one', label: 'One way', tip: 'The way you paint' }, { value: 'both', label: 'Both ways', tip: 'Each way on its right' }], get: () => lookGet('way') === 'both' ? 'both' : 'one', set: (v) => lookSet('way', v) })); // (Traffic)
    if (def && !erase && def.id === 'traffic') { // (8 Dec 2026, Glinn: Speed here, and whether a token stops the cars)
      rows.push(slider({ def: LOOK_DEFAULT.speed, label: 'Speed', min: 0.25, max: 3, step: 0.05, get: () => lookGet('speed'), set: (v, k) => lookSet('speed', v, k), fmt: (v) => `${round(v, 2)}×` }));
      rows.push(toggle({ label: 'Stops for tokens', get: () => lookGet('stop') !== false, set: (v) => lookSet('stop', !!v) })); // (YF15: a switch, was Yes · No)
    }
    if (def && !erase && Hearing.ownOf({ preset: def.id })) rows.push(...ownSoundRows(() => def.id, () => lookGet('snd') || null, (v, k) => lookSet('snd', v, k), !!f)); // (Map sounds)
    if (!f && kind === 'region' && (ui.paintShape === 'brush' || ui.paintShape === 'erase' || !noBrush())) { // (YF14: the row stays, greyed for Box, so the panel does not jump)
      const sl = slider({ label: 'Brush size', min: 0.5, max: 8, step: 0.25, get: () => ui.paintIn, set: (v) => { ui.paintIn = v; peekBrush(); }, fmt: (v) => `${v}″` });
      if (ui.paintShape !== 'brush' && ui.paintShape !== 'erase') { sl.classList.add('ctl-grey'); for (const i of sl.querySelectorAll('input')) i.disabled = true; }
      rows.push(my.brush = sl);
    }
    // (17 Dec 2026, Glinn: tokens on painted water leave a wake) the wake of the tokens in it: how high, how much foam, how wide
    if (f && f.kind === 'region' && (f.preset === 'water' || f.preset === 'current' || f.preset === 'rapids')) {
      const wk = (k, label) => slider({ label, min: 0, max: 2, step: 0.05, get: () => { const x = lookTarget(); return x && Number.isFinite(x[k]) ? x[k] : 1; }, set: (v, key) => { const x = lookTarget(); if (x) send(key, 'fx.update', { id: x.id, [k]: v }); }, fmt: (v) => `${Math.round(v * 100)}%` });
      rows.push(h('div', { class: 'ctl-label' }, 'Wake of tokens'), wk('wkh', 'Height'), wk('wkf', 'Foam'), wk('wkw', 'Width'));
    }
    // Beta 2: oil can be set alight
    if (f && f.kind === 'region' && f.preset === 'oil') rows.push(row(btn('Set it alight', 'flame', () => { const x = lookTarget(); if (x) undoable('fx.update', { id: x.id, preset: 'burning' }, `${fxLabel(x)} is burning`); }, { kind: 'primary', tip: 'The oil becomes burning ground (Undo puts it out)' })));
    if (f && f.kind === 'region' && f.preset === 'burning') rows.push(row(btn('Put it out', 'bulb-off', () => { const x = lookTarget(); if (x) undoable('fx.update', { id: x.id, preset: 'oil' }, `${fxLabel(x)} is put out`); }, { tip: 'Back to oil' }))); // (YF15)
    let fly = null;
    if (def && !erase && !o.day) {
      rows.push(btn(`${def.label} settings`, 'adjustments-horizontal', () => { ui.fxFly = !ui.fxFly; openPop('fx'); }, { kind: `wide os-fxset${ui.fxFly ? ' on' : ''}`, tip: def.id === 'rise' ? 'How high, its walls' : engineFx() ? 'For all of it on this map' : 'How strong, how much, how fast' })); // (YF15: Rise is set per area)
      if (ui.fxFly) fly = h('div', { class: 'os-fly os-fly-fx fx-fly stack' }, h('div', { class: 'os-fly-head' }, h('b', {}, def.label), engineFx() && def.id !== 'rise' ? h('span', { class: 'hint fx-allmap' }, 'All on this map') : null, h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', onclick: () => { ui.fxFly = false; openPop('fx'); } }, iconEl('x'))), ...fxSettings().filter(Boolean));
    }
    // (the effect was removed or another one picked while the panel stood: made again)
    const was = f ? f.id : null;
    const mine = o.day ? 'lights' : 'elements';
    bind(() => { const x = lookTarget(); if ((x ? x.id : null) !== was && popId === 'fx' && fxGroup() === mine) setTimeout(() => { if (popId === 'fx' && fxGroup() === mine && ((lookTarget() || {}).id || null) !== was) openPop('fx'); }, 0); });
    if (o.day) {
      // Lights → Daylight: the kinds of light on top as in the Light panel, the daylights, and nothing more in the
      // panel (review 14 Dec 2026, Glinn: "Let's just move them into a slide out so it's not too overwhelming"): what
      // sets the one in hand, or the one picked, is on its card beside the panel, as an Elements tile's settings
      const fly = ui.dayFly === false || !def ? null : h('div', { class: 'os-fly os-fly-fx fx-fly lt-day-fly stack' },
        h('div', { class: 'os-fly-head' }, h('b', {}, def.label), h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', onclick: () => { ui.dayFly = false; openPop('fx'); } }, iconEl('x'))),
        ...daySettings(def.id, my).filter(Boolean));
      if (f) return { fly, body: [ban, row(btn('All lights', 'arrow-left', () => selectFx(null), { kind: 'small ghost fx-back', tip: 'Let go of it (also Esc, or a click on the empty map)' }))] };
      const kinds = h('div', { class: 'tiles os-lights lt-kinds lt-day', role: 'radiogroup', 'aria-label': 'Daylight' }, ...DAY.map((id) => { const area = DAY_AREA.has(id); const d = (area ? REGIONS : EMITTERS).find((x) => x.id === id); return h('button', {
        class: `tile ${id === def.id ? 'on' : ''}`, role: 'radio', 'aria-checked': String(id === def.id), dataset: { v: id }, 'aria-label': d.label, 'data-tip': d.tip,
        onclick: () => { armDaylight(id); ui.dayFly = true; openPop('fx'); updateBrushCursor(); showToolHint(); },
      }, FxThumbs.img(area ? 'region' : 'emitter', id, { w: 104, h: 72, zoom: 1 }), h('span', {}, d.label)); }));
      const groups = ltGroups(() => 'day', (v) => { if (v === 'day') return; ui.ltDay = false; ui.lt.group = v; ui.lt.reach = null; saveLt(); ui.fxMode = 'light'; ui.lightTab = 'sources'; openPop('fx'); updateBrushCursor(); showToolHint(); }, true);
      // (second walkthrough, 14 Dec 2026, Glinn: "when I click on daylight, we get another preview which just moves
      // around all of the stuff. I'd like to remove that preview … so that submenu is not moving around": no banner
      // with nothing picked, so Holder, Flame, Just light and Daylight stay where they stand; the two tiles show it)
      return { fly, body: [groups, kinds] };
    }
    if (f) return { fly, body: [ban, ...rows, row(btn('All elements', 'arrow-left', () => selectFx(null), { kind: 'small ghost fx-back', tip: 'Let go of it (also Esc, or a click on the empty map)' }))] };
    // the tiles: all of them in the order of their families, five in a row, four rows before they scroll; a chip
    // narrows them to one family
    const fam = FXDATA.FAMILIES.some((x) => x.id === ui.fxFam) ? ui.fxFam : 'all';
    const chips = h('div', { class: 'fx-chips', role: 'radiogroup', 'aria-label': 'Family' }, ...[{ id: 'all', label: 'All', color: 'var(--torch)' }, ...FXDATA.FAMILIES].map((c) => h('button', {
      class: `cs-chip ${c.id === fam ? 'on' : ''}`, role: 'radio', dataset: { v: c.id }, style: `--fc:${c.color}`, 'aria-checked': String(c.id === fam),
      onclick: () => { ui.fxFam = c.id; try { localStorage.setItem('fxFam', c.id); } catch {} fxGalScroll = 0; openPop('fx'); },
    }, c.label)));
    const gal = h('div', { class: 'fx-gal', role: 'radiogroup', 'aria-label': 'Elements' });
    const later = FXDATA.current().elements.more || []; let waits = 0; // (YF25: what this game hardly needs waits under More, as Scene's weather)
    for (const e of FXDATA.ELEMENTS) {
      if (fam !== 'all' && e.family !== fam) continue;
      const no = !e.live ? null : !liveSupported() ? 'Needs the graphics card' : map() && map().bg && !stillMap() ? 'Needs a still map picture' : null; // (Beta 3.65: the map's own light needs a graphics card; YF20: its tile stays, greyed, with the reason)
      const on = !no && !erase && def && ((e.kind === kind && e.id === def.id) || (def.id === 'birdflight' && e.id === 'circling')); // (C14: Circling birds over an area is that tile too)
      const d = (e.kind === 'region' ? REGIONS : EMITTERS).find((x) => x.id === e.id);
      const tile = h('button', {
        class: `fx-t ${on ? 'on' : ''} ${no ? 'off' : ''}`, role: 'radio', 'aria-checked': String(on), 'aria-disabled': no ? 'true' : null, dataset: { v: e.key }, 'aria-label': e.label, 'data-tip': no || e.tip, style: `--fc:${famOf(e).color}`,
        onclick: () => { if (no) return; armElement(e); ui.fxSel = false; if (ui.paintShape === 'erase') ui.paintShape = 'box'; if (ui.selFx) { ui.selFx = null; view.selectFx(null); placeCard(); } openPop('fx'); updateBrushCursor(); showToolHint(); }, // (Beta 3.66: a tile takes the effect in hand: out of Select)
        onmouseenter: () => { banSig = ''; showBan(e.kind, d, {}, e.label, tileHow(e, d), null); },
        onmouseleave: () => paintBan(true),
      }, picture(e.kind, d, { w: 104, h: 72, zoom: 1 }), h('i', { class: 'fam' }), h('span', {}, e.label));
      if (!on && later.includes(e.key)) { waits++; tile.classList.add('fx-later'); tile.hidden = !ui.fxElMore; }
      gal.append(no ? tile : Hotbar.offer(tile, { kind: 'element', ref: e.key, label: e.label, icon: e.icon || 'sparkles' })); // (YF10: an element can go on the hotbar)
    }
    if (waits) gal.append(h('button', { class: 'fx-more', dataset: { v: 'more' }, 'aria-expanded': String(!!ui.fxElMore), 'data-tip': ui.fxElMore ? 'Only this game\'s elements' : 'The other elements',
      onclick: () => { ui.fxElMore = !ui.fxElMore; openPop('fx'); } }, h('span', { class: 'fx-pic noimg' }, iconEl(ui.fxElMore ? 'chevron-up' : 'dots')), h('span', {}, ui.fxElMore ? 'Less' : 'More')));
    gal.addEventListener('scroll', () => { fxGalScroll = gal.scrollTop; });
    requestAnimationFrame(() => { // (where it was; the tile in hand in sight)
      gal.scrollTop = fxGalScroll;
      const t = gal.querySelector('.fx-t.on');
      if (t && (t.offsetTop < gal.scrollTop || t.offsetTop + t.offsetHeight > gal.scrollTop + gal.clientHeight)) gal.scrollTop = Math.max(0, t.offsetTop - gal.clientHeight / 2 + t.offsetHeight / 2);
    });
    return { fly, body: [ban, chips, gal, ...rows] };
  }

  // the light of the whole scene: day, dawn, dusk, night, cave
  // tiles that can go on the hotbar
  function hotTiles(wrap, itemOf) { for (const b of wrap.children) Hotbar.offer(b, () => itemOf(b.dataset.v)); return wrap; }
  function setMood(id) {
    const m = FXDATA.MOODS.find((x) => x.id === id);
    if (!m || !S.map) return null;
    // (YE28: a toast names it, with Undo. Review 14 Dec, second walkthrough: it comes in over FXDATA.CHANGE_S, always,
    // so the toast no longer names a time)
    return undoable('light.update', { darkness: m.darkness, tint: m.tint, mood: m.id, fade: true, label: m.label }, m.label);
  }
  function moodRadial(x, y) {
    Radial.open(x, y, FXDATA.MOODS.map((m) => ({ icon: m.icon, label: m.label, cls: map().light.mood === m.id ? 'on' : '', run: () => setMood(m.id) })), 'Light');
  }

  // ---------- weather: a mix of layers ----------
  const WT = Object.fromEntries(FXDATA.WEATHER_TYPES.map((x) => [x.id, x]));
  function applyWeather(p) {
    cmd('weather.preset', { name: p.label, layers: p.layers.map((l) => ({ dir: (WT[l.type] || {}).dir, ...l })) });
    ui.wxOpen = null;
  }
  // a dial to set where the weather moves to
  // calm (14 Dec 2026): for what falls (rain, snow …): the way its arrow shows while nobody has turned it; it then reads
  // "No wind" (it falls straight in), and a double click takes the wind away again
  function compass(get, set, calm, bindTo = bind) {
    const arrow = h('span', { class: 'compass-arrow' });
    const dial = h('div', { class: 'compass', role: 'slider', tabindex: '0', 'aria-label': 'Direction', 'data-tip': 'Drag: where the wind blows' }, arrow, h('i', { class: 'compass-hub' }));
    const from = (e) => {
      const r = dial.getBoundingClientRect();
      const a = (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
      set(Math.round((((a % 360) + 360) % 360) / 5) * 5);
    };
    dial.addEventListener('pointerdown', (e) => { e.preventDefault(); dial.setPointerCapture(e.pointerId); from(e); dial.onpointermove = from; });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) dial.addEventListener(ev, () => { dial.onpointermove = null; }); // (YF16: let go off the window too)
    dial.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); set((((get() || 0) + (e.key === 'ArrowRight' ? 15 : -15)) % 360 + 360) % 360); } });
    const WAYS = ['right', 'down right', 'down', 'down left', 'left', 'up left', 'up', 'up right']; // (YF16: words, as the sun dial; 0° is to the right, on the table)
    if (calm != null) dial.addEventListener('dblclick', () => set(null));
    bindTo(() => { const none = calm != null && get() == null; const v = get() ?? calm ?? 90; arrow.style.transform = `rotate(${v}deg)`; arrow.style.opacity = none ? '0.3' : ''; dial.setAttribute('aria-valuetext', none ? 'No wind' : `Blows ${WAYS[Math.round((((v % 360) + 360) % 360) / 45) % 8]}`); dial.setAttribute('aria-valuenow', String(Math.round(v))); });
    // (14 Dec 2026, Glinn: the words beside the dial ("Blows up right") go: "it is moving around the dial … it's just
    // not needed"; the arrow says it, dim while there is no wind; the words stay for a screen reader)
    if (calm != null) dial.dataset.tip = 'Drag: where the wind blows. Double click: no wind';
    return h('div', { class: 'ctl compass-row' }, h('span', { class: 'ctl-label' }, 'Direction'), dial);
  }
  // o (Beta 3.13: the Map table uses it for a world map): { map () => the map it works on, cmd, send, refresh, key (where
  // ui keeps which layer is open), plain: no hotbar offers and no "Lightning" button (they are the battlemap's) }
  function weatherPanel(o = {}) {
    const wmap = o.map || map; const wcmd = o.cmd || cmd; const again = o.refresh || refreshPop; const key = o.key || 'wxOpen';
    const wxLayers = () => wmap().weather.layers.filter((l) => !l.dying);
    const applyWeather = (p) => { wcmd('weather.preset', { name: p.label, layers: p.layers.map((l) => ({ dir: (WT[l.type] || {}).dir, ...l })) }); ui[key] = null; };
    const offer = (el, it, opt) => (o.plain ? el : Hotbar.offer(el, it, opt));
    const own = () => (S.settings && S.settings.weatherPresets) || [];
    const presets = h('div', { class: 'tiles wx-presets' });
    // a mix is lit when the weather on the map has exactly its kinds of layers
    const kinds = (ls) => [...new Set(ls.map((l) => l.type))].sort().join('+');
    // (YF2) a mix with layers is lit only when it is the one chosen (by its name), not an own mix of the same kinds
    const lit = (p, now) => (p.layers.length ? now !== '' && wmap().weather.name === String(p.label).slice(0, 40) && kinds(p.layers) === now : now === '');
    // The current game's presets first, then all other presets and saved mixes.
    bind(() => {
      const now = kinds(wxLayers());
      const first = o.first ? o.first() || null : null;
      const sig = JSON.stringify([own().map((p) => p.name), now, wmap().weather.name, first]);
      if (presets.dataset.sig === sig) return;
      presets.dataset.sig = sig;
      presets.innerHTML = '';
      const all = [...WEATHER, ...own().map((o) => ({ id: `own:${o.name}`, label: o.name, icon: 'bookmark', layers: o.layers, own: true }))];
      let list = all;
      if (first) {
        const top = first.map((id) => WEATHER.find((p) => p.id === id)).filter(Boolean);
        const rest = all.filter((p) => !top.includes(p));
        list = [...top, ...rest];
      }
      for (const p of list) {
        presets.append(offer(h('button', {
          class: `tile ${lit(p, now) ? 'on' : ''}`, 'data-tip': p.own ? 'Your own mix. Right-click to delete it' : `${p.layers.length ? p.layers.map((l) => (WT[l.type] || {}).label).join(' + ') : 'No weather'}`,
          onclick: () => { if (!lit(p, kinds(wxLayers()))) applyWeather(p); }, // (YF2: a click on the lit mix leaves the tuned weather as it is)
          // (UI audit VK7, Glinn: a right-click opens a menu; it deleted the mix at once. VH5: Undo)
          oncontextmenu: p.own ? (e) => { e.preventDefault(); openMenu(e.clientX, e.clientY, [{ header: p.label }, { icon: 'trash', label: 'Delete this mix', danger: true, action: () => { const before = own().slice(); ts.settings({ weatherPresets: before.filter((o) => o.name !== p.label) }); toast(`${p.label} deleted`, { undo: () => ts.settings({ weatherPresets: before }) }); } }]); } : null,
        }, iconEl(p.icon), h('span', {}, p.label)), { kind: 'weather', ref: p.layers, label: p.label, icon: p.own ? 'cloud-rain' : p.icon }, { menu: !p.own }));
      }
    });
    // the layers of this map's weather (Effects → Scene: the tiles of On this map, and a layer's card beside the panel)
    const list = o.parts ? null : h('div', { class: 'wx-list' });
    let sig = '';
    let details = [];
    if (list) bind(() => {
      const ls = wxLayers();
      const nsig = JSON.stringify([ls.map((l) => [l.id, l.type, l.hidden]), ui[key]]);
      if (nsig === sig) { for (const f of details) f(); return; }
      sig = nsig;
      details = [];
      list.innerHTML = '';
      if (!ls.length) { list.append(hint('No weather on this map.')); return; }
      for (const L of ls) {
        const def = WT[L.type] || { label: L.type, icon: 'cloud' };
        const open = ui[key] === L.id;
        list.append(h('div', { class: `layer-row ${open ? 'open' : ''} ${L.hidden ? 'is-hidden' : ''}` },
          h('button', { class: 'layer-main', onclick: () => { ui[key] = open ? null : L.id; again(); } }, iconEl(def.icon), h('span', { class: 'ellipsis grow' }, def.label), iconEl(open ? 'chevron-up' : 'chevron-down')),
          h('button', { class: 'icon-btn', 'aria-label': L.hidden ? 'Show' : 'Hide', 'data-tip': L.hidden ? 'Hidden' : 'Seen', onclick: () => wcmd('weather.update', { id: L.id, hidden: !L.hidden }) }, iconEl(L.hidden ? 'eye-off' : 'eye')),
          h('button', { class: 'icon-btn', 'aria-label': 'Remove', 'data-tip': 'Remove', onclick: async () => { const mapId = wmap().id; const r = await wcmd('weather.remove', { id: L.id }); if (r && r.ok) toast(`${def.label} removed`, { undo: () => cmd('history.undo', { mapId, step: r.step }) }); } }, iconEl('trash')))); // H5: with an Undo
        if (open) list.append(wxDetail(L, def, (f) => { details.push(f); f(); }, o));
      }
    });
    // lightning on demand, while the mix has lightning in it
    const strike = row(Hotbar.offer(btn('Lightning', 'bolt', () => { cmd('strike.now', {}); toast('Lightning!', { ms: 1200 }); }, { kind: 'primary wx-strike', tip: 'A lightning flash on the table right now; thunder follows' }), doHot('strike')));
    if (strike) bind(() => { const on = wxLayers().some((l) => l.type === 'lightning' && !l.hidden); strike.hidden = !!o.plain || !on; const b = strike.querySelector('button'); if (b) b.disabled = !on; });
    // every single layer as a switch: lit while it is in the mix, click again to take it out
    async function toggleLayer(t) {
      const ls = wxLayers().filter((l) => l.type === t.id);
      if (ls.length) { for (const l of ls) await wcmd('weather.remove', { id: l.id }); if (ls.some((l) => l.id === ui[key])) ui[key] = null; again(); return; }
      const r = await wcmd('weather.add', { type: t.id, dir: t.dir });
      if (r && r.selected) { ui[key] = r.selected; again(); }
    }
    const save = btn(o.parts ? 'Save mix' : 'Save this mix', o.parts ? 'bookmark' : 'device-floppy', async () => {
        const ls = wxLayers().filter((l) => !l.hidden); // (YF16: what the GM switched off stays out)
        if (!ls.length) { toast('Add some weather first.'); return; }
        const name = await askText('Name this weather mix', '', { ok: 'Save', placeholder: 'Storm over the sea' });
        if (!name) return;
        const layers = ls.map(({ type, amount, opacity, size, speed, color, dir, gust, thunder, variant, haze, streak, flare }) => ({ type, amount, opacity, size, speed, color, dir, gust, thunder, variant, haze, streak, flare })); // (audit 25 Dec 2026: the kind of the Birds, and Neon fog's haze, streaks and flare, were lost)
        const before = own().slice(); const was = before.some((o) => o.name === name);
        if (!was && before.length >= 100) { toast('100 mixes are kept. Delete one first.', { kind: 'error' }); return; } // (Glinn 25 Dec 2026: the 25th was dropped and called saved)
        await ts.settings({ weatherPresets: [...before.filter((o) => o.name !== name), { name, layers }] });
        if (o.first) { again(); placePop(); }
        toast(was ? `${name} replaced` : `${name} saved with your mixes`, was ? { undo: () => ts.settings({ weatherPresets: before }) } : undefined); // (YF16: replacing one can be undone)
      }, { kind: o.parts ? 'small ghost fx-savemix' : '', tip: 'Keep this mix to use on other maps' });
    // (Beta 3.60) Effects → Scene lays the parts out itself (8 Dec 2026: Save mix in the Weather heading; the layers are
    // tiles of On this map, Add is the last of them)
    if (o.parts) return { presets, strike, save, toggleLayer, has: (id) => wxLayers().some((l) => l.type === id) };
    const add = h('div', { class: 'tiles wx-add' }, ...FXDATA.WEATHER_TYPES.map((t) => h('button', {
      class: 'tile', dataset: { v: t.id }, 'aria-label': t.label, onclick: () => toggleLayer(t),
    }, iconEl(t.icon), h('span', {}, t.label))));
    bind(() => {
      const on = new Set(wxLayers().map((l) => l.type));
      for (const b of add.children) { const o = on.has(b.dataset.v); b.classList.toggle('on', o); b.dataset.tip = o ? 'In the mix. Click to take it out' : 'Click to add it to the mix'; }
    });
    return [
      h('div', { class: 'ctl-label' }, 'Mixes'),
      presets,
      h('div', { class: 'ctl-label', 'data-tip': 'Click one to switch it on or off' }, 'Single layers'), // (UI audit VJ10: the explanation is a tip now)
      add,
      h('div', { class: 'ctl-label', 'data-tip': 'Click one to change it' }, 'In this mix'),
      list,
      strike,
      row(save),
    ];
  }
  // Beta 3.20: the wind in the living trees (Beta 3.21: at the bottom of Assets → Living). It follows the weather unless
  // you set your own: where it blows and how hard; the rest (how far they lean, branches, leaves) comes from that, or by hand.
  // Beta 3.66 (Glinn: "Just 'Wind' + slider and Advanced wind setting"): one slider, Still to A storm. It shows the wind
  // as it is (from the weather until it is moved); moving it makes the wind the map's own. Advanced: back to the
  // weather's wind, where it blows from, how the trees take it, and the Storm button (also a hotbar button)
  const windWord = (s) => (s < 0.5 ? 'Still' : s < 1.3 ? 'A breeze' : s < 1.9 ? 'Windy' : s < 2.35 ? 'A gale' : 'A storm');
  // The same wind and crown renderer as the map, with an isolated sample tree.
  function windBanner(dial) {
    const tree = { id: 'wind-sample', variant: 'oak_dark_green', base: 0, seed: 643, size: 4, x: 3, y: 2.5, rotation: 0, opacity: 1, hue: 0, bright: 1 };
    const sample = [tree];
    const still = h('img', { class: 'wind-still', src: Trees.stillUrl(tree.variant, 'large'), alt: '', draggable: false });
    const crown = h('canvas', { width: 566, height: 308, 'aria-hidden': 'true' });
    const air = h('canvas', { width: 566, height: 308, 'aria-hidden': 'true' });
    const title = h('b', {}), source = h('span', {});
    const banner = h('div', { class: 'os-prev wind-window' }, still, crown, air, h('div', { class: 'cap' }, title, source), dial);
    const ctx = air.getContext('2d');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const particles = Array.from({ length: 24 }, (_, i) => ({ x: (i * 197) % 566, y: (i * 131) % 308, k: 0.56 + (i % 6) * 0.1 }));
    let w, target, last = 0, level, ready = false;
    bind(() => {
      target = Trees.windOf(map());
      title.textContent = windWord(target.strength);
      source.textContent = ({ storm: 'Storm override', weather: 'Following weather', calm: 'Following weather', own: 'Manual' })[target.from];
      banner.classList.toggle('stormy', target.from === 'storm');
    });
    function frame(t) {
      if (!banner.isConnected) { level?.free(); return; }
      requestAnimationFrame(frame);
      if (document.hidden || t - last < 32) return;
      const dt = last ? Math.min(0.08, (t - last) / 1000) : 0;
      last = t;
      if (level === undefined) level = Trees.level(crown, () => { ready = false; });
      const quiet = reduced.matches;
      if (quiet && ready && Trees.settled(w, target)) return;
      w = quiet ? { ...target } : Trees.ease(w, target, dt * 5);
      const dir = w.dir * Math.PI / 180, dx = Math.cos(dir), dy = Math.sin(dir);
      if (level && level.frame(sample, { dt, wind: w, shadows: true, animate: !quiet, matrix: [52, 0, 0, 52, 0, 0] }) && level.ready(sample)) {
        still.hidden = true; ready = true;
      } else { still.hidden = false; still.style.translate = dx * w.lean * 10 + 'px ' + dy * w.lean * 10 + 'px'; }
      ctx.clearRect(0, 0, 566, 308);
      if (w.strength <= 0.01) return;
      ctx.lineCap = 'round'; ctx.lineWidth = 2;
      for (const p of particles) {
        const speed = w.strength * p.k;
        if (!quiet) { p.x = (p.x + dx * speed * 118 * dt + 566) % 566; p.y = (p.y + dy * speed * 118 * dt + 308) % 308; }
        const len = 3 + speed * 9;
        ctx.strokeStyle = 'rgba(245,239,203,' + (0.2 * p.k + 0.1 * speed) + ')';
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + dx * len, p.y + dy * len); ctx.stroke();
      }
    }
    requestAnimationFrame(frame);
    return banner;
  }

  function windSection() {
    const W = () => map().wind || { auto: true };
    const now = () => Trees.windOf(map());
    const set = (patch, key) => (key ? send(key, 'wind.set', patch) : cmd('wind.set', patch));
    // a change by hand: the wind is the map's own from now on, starting from the wind as it is
    const mine = (patch, key) => { const w = now(); set({ auto: false, storm: false, dir: Math.round(w.dir), strength: round(w.strength, 2), lean: round(w.lean, 2), branches: round(w.branches, 2), rustle: round(w.rustle, 2), ...patch }, key); };
    const main = slider({ label: 'Strength', aria: 'Wind strength', min: 0, max: 3, step: 0.05, get: () => now().strength, fmt: (v) => round(v, 2) + '×',
      set: (v, k) => { const f = Trees.fromStrength(0, v); mine({ strength: v, lean: round(f.lean, 2), branches: round(f.branches, 2), rustle: round(f.rustle, 2) }, k || 'wind-strength'); } });
    main.classList.add('fx-wind'); main.dataset.flash = 'wind';
    const follow = toggle({ label: 'Follows the weather', get: () => W().auto !== false, set: (v) => { if (v) cmd('wind.set', { auto: true }); else mine({}); } });
    const storm = Hotbar.offer(btn('Storm', 'tornado', () => cmd('wind.storm', {}), { kind: 'small', tip: 'A storm until you click again, whatever the weather' }), doHot('storm'));
    bind(() => storm.classList.toggle('primary', !!W().storm));
    const adv = [
      row(follow, storm),
      compass(() => now().dir ?? 30, (v) => mine({ dir: v }, 'wind-dir')),
      slider({ label: 'Lean', def: 0, min: 0, max: 1, step: 0.05, get: () => now().lean ?? 0, set: (v, k) => mine({ lean: v }, k || 'wind-lean'), fmt: pct }),
      slider({ label: 'Branches', def: 1, min: 0, max: 3, step: 0.05, get: () => now().branches ?? 1, set: (v, k) => mine({ branches: v }, k || 'wind-branches'), fmt: pct }),
      slider({ label: 'Leaves', def: 1, min: 0, max: 3, step: 0.05, get: () => now().rustle ?? 1, set: (v, k) => mine({ rustle: v }, k || 'wind-rustle'), fmt: pct })];
    const [switches, dial, ...response] = adv;
    switches.classList.add('wind-switch');
    return [
      windBanner(dial),
      switches, main, sep(),
      h('div', { class: 'stack wind-response' }, h('span', { class: 'ctl-label fx-sec' }, iconEl('trees'), 'Trees'), ...response)
    ];
  }
  function wxDetail(L, def, local, o = {}) {
    const wmap = o.map || map; const cmd = o.cmd || ((type, payload) => ts.cmd(type, payload)); const wsend = o.send || send; // (this map's own commands)
    const cur = (k, d) => { const x = wmap().weather.layers.find((l) => l.id === L.id); return x ? (x[k] ?? d) : d; };
    const set = (k) => (v, key) => wsend(key || `wx-${L.id}-${k}`, 'weather.update', { id: L.id, [k]: v });
    const sl = (label, k, min, max, step, fmt, d = 1) => {
      const out = h('output');
      const input = h('input', { type: 'range', min, max, step, 'aria-label': label });
      input.addEventListener('input', () => { const v = Number(input.value); out.textContent = fmt(v); set(k)(v); });
      const kit = UI.rangeKit(input, out, { fmt, label, def: k === 'opacity' ? null : d }); // (YS9, YS15; a layer's opacity starts as its kind's own)
      local(() => { if (document.activeElement !== input) input.value = cur(k, d); out.textContent = fmt(Number(input.value)); kit.sync(); });
      return h('label', { class: `ctl ctl-slider${kit.back ? ' has-def' : ''}` }, h('span', { class: 'ctl-label' }, label), input, out, kit.back);
    };
    const x = (v) => `${round(v, 2)}×`;
    // speed from lo to hi on an even scale of times (1× in the middle, so slow and fast get the same room)
    const slLog = (label, k, lo, hi, fmt, d = 1) => {
      const out = h('output');
      const input = h('input', { type: 'range', min: 0, max: 1000, step: 1, 'aria-label': label });
      const toV = (q) => { const v = lo * (hi / lo) ** (q / 1000); return v < 1 ? round(v, 2) : round(v, 1); };
      const toQ = (v) => Math.round((Math.log(Math.max(lo, Math.min(hi, v)) / lo) / Math.log(hi / lo)) * 1000);
      input.addEventListener('input', () => { const v = toV(Number(input.value)); out.textContent = fmt(v); set(k)(v); });
      const kit = UI.rangeKit(input, out, { fmt: (q) => fmt(toV(q)), typed: { show: toV, take: toQ }, label, def: toQ(d) }); // (YS9, YS15)
      local(() => { const v = cur(k, d); if (document.activeElement !== input) input.value = toQ(v); out.textContent = fmt(document.activeElement === input ? toV(Number(input.value)) : v); kit.sync(); });
      return h('label', { class: 'ctl ctl-slider has-def' }, h('span', { class: 'ctl-label' }, label), input, out, kit.back);
    };
    const box = h('div', { class: 'layer-detail wx-detail' });
    const still = def.still;
    // Second Builder (second-birds): a layer with kinds (Birds) picks its kind first
    if (def.kinds) {
      const kseg = seg({ bind: local, label: 'Kind', options: def.kinds.map(([v, label]) => ({ value: v, label })), get: () => (def.kinds.some((k) => k[0] === cur('variant', null)) ? cur('variant', null) : def.kinds[0][0]), set: (v) => cmd('weather.update', { id: L.id, variant: v }) });
      box.append(kseg);
    }
    if (L.type === 'neon') { // (8 Dec 2026) Neon fog: how much of each of its three parts. Nothing of it moves: no Speed
      box.append(sl('Amount', 'amount', 0.1, 2, 0.05, x), sl('Haze', 'haze', 0, 1, 0.05, pct), sl('Streaks', 'streak', 0, 1, 0.05, pct, 0.6), sl('Lens flare', 'flare', 0, 1, 0.05, pct, 0.8),
        sl('Opacity', 'opacity', 0.05, 1, 0.01, pct), sl('Size', 'size', 0.3, 3, 0.05, x));
      return box;
    }
    box.append(
      sl(L.type === 'lightning' ? 'How often' : 'Amount', 'amount', 0.1, 3, 0.05, x),
      sl('Opacity', 'opacity', 0.05, 1, 0.01, pct),
      sl(L.type === 'lightning' ? 'Bolt size' : 'Size', 'size', 0.3, 3, 0.05, x));
    if (L.type !== 'lightning') box.append(slLog('Speed', 'speed', 0.1, FXDATA.SPEED_MAX, x));
    if (!still && !def.nogust) box.append(sl('Gusts', 'gust', 0, 1, 0.05, (v) => (v < 0.03 ? 'Steady' : pct(v)), 0));
    const falls = ['rain', 'hail', 'snow', 'ash', 'leaves', 'petals'].includes(L.type); // (fx.js FALL: these come down toward the middle)
    if (!still) box.append(falls ? compass(() => { const v = cur('dir', null); return v === def.dir ? null : v; }, (v) => set('dir')(v), def.dir ?? 90, local) : compass(() => cur('dir', def.dir), (v) => set('dir')(v), undefined, local)); // (audit 25 Dec 2026: local, as its sliders: in the Map table the arrow stood still)
    if (L.type === 'lightning') {
      const th = h('input', { type: 'checkbox', role: 'switch', onchange: (e) => cmd('weather.update', { id: L.id, thunder: e.target.checked }) });
      local(() => { th.checked = cur('thunder', true) !== false; });
      box.append(h('label', { class: 'ctl ctl-toggle' }, h('span', { class: 'ctl-label' }, 'Thunder follows each flash'), th, h('span', { class: 'switch' })));
    }
    if (def.noColor) return box; // (second-birds: Birds are their own colours)
    // colour: the layer's own look, a few presets, or any colour
    const sw = h('div', { class: 'swatches color-row' });
    const COLS = [null, '#ffffff', '#b9cdeb', '#9fe3ff', '#cfd6dc', '#d9b77a', '#a9a39b', '#ff8f2e', '#d6ff7a', '#f6b8c9', '#2a1408', '#000000'];
    for (const col of COLS) {
      sw.append(h('button', { class: `swatch ${col ? '' : 'own'}`, style: col ? `background:${col}` : null, dataset: { v: col || '' }, 'aria-label': col ? UI.colourName(col) : 'Its own colour', 'data-tip': col ? UI.colourName(col) : 'Its own colour', onclick: () => cmd('weather.update', { id: L.id, color: col }) }, col ? null : iconEl('circle-off')));
    }
    const pick = UI.colour({ 'aria-label': 'Any colour', oninput: (e) => set('color')(e.target.value) });
    const pickBox = h('label', { class: 'swatch pick', 'data-tip': 'Any colour' }, iconEl('palette'), pick);
    sw.append(pickBox);
    local(() => {
      const v = cur('color', null) || '';
      let preset = false;
      for (const b of sw.querySelectorAll('button.swatch')) { const on = b.dataset.v === v; b.classList.toggle('on', on); preset = preset || on; }
      pickBox.classList.toggle('on', !!v && !preset);
      pickBox.style.background = v && !preset ? v : '';
    });
    box.append(h('div', { class: 'ctl' }, h('span', { class: 'ctl-label' }, 'Colour'), sw));
    return box;
  }

  // ---------- spells popover ----------
  const shapeInfo = (id) => SHAPES.find((s) => s.id === id) || SHAPES[0];
  // 5 Dec 2026: the shapes a ruleset offers (PF2: burst, cone, line, emanation), and their names under it
  const shapesFor = () => { const R = rules(); return R.shapes ? SHAPES.filter((x) => R.shapes.includes(x.id)) : SHAPES; };
  const shapeLabel = (id) => (id === 'aura' ? rules().aura : id === 'sphere' ? rules().sphere || 'Sphere' : shapeInfo(id).label);
  function spellDesc(sp) {
    const u = unit();
    if (sp.shape === 'line') return `${sp.size} ${u} line${sp.width !== rules().grid.cell ? `, ${sp.width} ${u} wide` : ''}`;
    if (sp.shape === 'sphere' && rules().sphere && rules().sphere !== 'Sphere') return `${sp.size} ${u} ${rules().sphere.toLowerCase()}`; // (PF2: "20 ft burst")
    if (sp.shape === 'sphere' || sp.shape === 'cylinder') return `${sp.size} ${u} radius ${sp.shape}`;
    if (sp.shape === 'aura') return `${sp.size} ${u} ${rules().aura.toLowerCase()}`;
    return `${sp.size} ${u} ${sp.shape}`;
  }
  const spellMeta = (sp) => (sp.rank != null && rules().rank ? `${FXDATA.rankLabel(sp.rank)} · ${spellDesc(sp)}` : sp.level != null ? `${FXDATA.levelLabel(sp.level)} · ${spellDesc(sp)}` : spellDesc(sp)); // (PF2: "Rank 3 · 20 ft burst"; YI27, 5e: "1st · 15 ft cone")
  const looksOf = () => FXDATA.looksFor(rules().id); // ([id, skin] with the ruleset's names: Ballistic, Explosive … under Cyberpunk RED, the Remaster's under PF2)
  const skinOf = (id) => { const e = looksOf().find((x) => x[0] === id); return e ? e[1] : SKINS[id] || SKINS.arcane; };
  const skinDot = (id) => { const sk = skinOf(id); return h('span', { class: 'skin-dot', style: `--c:${sk.c}` }, iconEl(sk.icon)); };
  // what an area shows (25 Dec 2026): the effect, both, or the affected squares alone. The last choice stays for the next one
  const SQUARES = () => [[false, 'Effect', 'sparkles', 'The effect'], [true, 'Both', 'grid-4x4', `Effect and ${cellsWord().toLowerCase()}`], ['only', cellsWord(), 'grid-dots', `${cellsWord()} only`]];
  const sqOf = (v) => (v === 'only' ? 'only' : v === true || v === 'true');
  // (4.1) what a cell of the map's grid is called
  const cellWord = () => (S && S.map && Geom.isHex(S.map.grid) ? 'hex' : 'square'); const cellsWord = () => (cellWord() === 'hex' ? 'Hexes' : 'Squares');
  const showSquares = (sp, v) => { setSpell({ squares: v }); return cmd('spell.update', { id: sp.id, squares: v }); };
  function setSpell(patch) {
    if ('shape' in patch && patch.shape !== ui.spell.shape && !('name' in patch)) { patch.name = shapeLabel(patch.shape); patch.rank = null; }
    Object.assign(ui.spell, patch);
    savePrefs();
    refreshPop();
    updateGhost();
  }
  // (YI25: another spell starts clean: no rounds, no counting, no screen effect carried over from the last one)
  // (review 14 Dec 2026, Glinn: after a Burst the tool is Select (YU11); a spell picked in the open panel did nothing
  // until the panel was closed and opened again) picking a spell in the panel takes Spells in hand again
  function spellInHand() { if (ui.tool !== 'spell') setTool('spell'); }
  function pickSpell(sp) { tacToAreas(); const fresh = sp.name !== ui.spell.name ? { count: false, duration: null, impact: null } : {}; setSpell({ name: sp.name, shape: sp.shape, size: sp.size, width: sp.width || rules().grid.cell, skin: sp.skin, mode: sp.mode, rank: sp.rank ?? null, ...fresh }); }
  const SIZES = () => rules().grid.sizes; // (5 Dec 2026: the ruleset's steps: 5 ft or 2 m)
  // how long a spell area lasts, in rounds ("Next round" ends it)
  const DURS = [null, 1, 2, 3, 5, 10, 60, 100];
  const stepDur = (v, d) => DURS[clamp(DURS.indexOf(v ?? null) + d, 0, DURS.length - 1)] ?? null;
  const durText = (v) => (v == null ? 'Until removed' : rules().id !== 'cpred' && v === 10 ? '1 minute' : rules().id !== 'cpred' && v === 100 ? '10 minutes' : `${v} round${v === 1 ? '' : 's'}`); // (a round is 6 seconds in D&D and Pathfinder, 3 in Cyberpunk RED: there it says rounds)
  const WIDTHS = () => rules().grid.widths;
  const stepIn = (list, v, d) => (d > 0 ? list.find((x) => x > v) ?? list[list.length - 1] : [...list].reverse().find((x) => x < v) ?? list[0]);
  // (Beta 3.61) the spell in hand on a banner, the shapes by name at the side, the looks by name, and what is set once
  // (screen effect, squares, rounds, sounds) on the card "When it is cast"
  let spellSides = null;
  // ---------- Tactical (Cyberpunk RED, 8 Dec 2026, Glinn: "everything we need on a map (Jack-ins, Turrets, cameras,
  // wires …) in one place along with the AoEs") ----------
  // The Areas tool becomes Tactical: chips on top (Areas, Devices, Traps, Cover, Vehicles, Drones, NET). Areas is the
  // areas' panel as before; every other chip shows its pieces as picture tiles: pick one, click the map, as often as
  // you like. The search finds across all of them. (The map wheel's Netrun here… and Security stay, as a shortcut.)
  const spellToolName = () => (rules().tactical ? rules().tactical.tool : rules().areas.tool);
  const spellToolIcon = () => (rules().tactical && rules().tactical.icon) || 'wand'; // (audit YJ28: a crosshair under Cyberpunk RED)
  const TAC = [['areas', 'Areas', 'wand'], ['devices', 'Devices', 'device-cctv'], ['traps', 'Traps', 'bomb'], ['cover', 'Cover', 'wall'], ['vehicles', 'Vehicles', 'car'], ['drones', 'Drones', 'spider'], ['net', 'NET', 'plug-connected']];
  const tactical = () => !!(rules().tactical && SECD);
  const tacOn = () => tactical() && !!ui.tac && ui.tac !== 'areas'; // (a chip of pieces, not Areas)
  function tacPieces(cat) {
    if (!SECD) return [];
    const sec = (d) => ({ id: `sec:${d.id}`, label: d.label, pic: `security/${d.file}.webp`, icon: d.icon, cat });
    if (cat === 'devices') return ['camera', 'dome', 'sensor', 'turret', 'sentry', 'laser'].map((id) => sec(SECD.of(id)));
    if (cat === 'traps') return ['mine', 'claymore', 'tripwire'].map((id) => sec(SECD.of(id)));
    if (cat === 'cover') return SECD.pieces.filter((d) => d.group === 'cover' && !d.veh).map(sec);
    if (cat === 'vehicles') return [...SECD.pieces.filter((d) => d.veh === true), ...SECD.pieces.filter((d) => d.veh === 'wreck')].map(sec);
    if (cat === 'drones') return SECD.DRONES.map((d) => ({ id: `drone:${d.file}`, label: d.label, pic: `security/${d.file}.webp`, icon: 'spider', cat, size: 1 }));
    if (cat === 'net') return [{ id: 'jack', label: 'Jack-in point', icon: 'plug-connected', cat, size: 0 }];
    return [];
  }
  const tacAll = () => TAC.slice(1).flatMap(([id]) => tacPieces(id));
  const tacFind = (q) => { q = q.trim().toLowerCase(); if (!q) return []; return tacAll().filter((p) => p.label.toLowerCase().includes(q) || TAC.find((c) => c[0] === p.cat)[1].toLowerCase().includes(q)); };
  function tacGo(cat, piece) {
    ui.tac = cat; ui.tacQuery = '';
    if (cat !== 'areas') { const l = tacPieces(cat); ui.tacPiece = piece && l.some((p) => p.id === piece) ? piece : l.some((p) => p.id === ui.tacPiece) ? ui.tacPiece : (l[0] && l[0].id) || null; }
    if (view && view.map) view.setGhost(null);
    tacGhost(null);
    if (ui.tool !== 'spell') setTool('spell'); else { openPop('spell'); showToolHint(); }
  }
  // (8 Dec 2026, Glinn: placing stopped now and then) picking an area (its list, the wheel, the hotbar) leaves the pieces
  function tacToAreas() { if (ui.tac && ui.tac !== 'areas') { ui.tac = 'areas'; tacGhost(null); } }
  // the way the piece in hand faces: its own (a beam to the right, the rest down) turned by Ctrl + wheel, which stays
  // for the next one (8 Dec 2026, Glinn: "I cant turn the preview with ctrl scroll")
  const tacAngle = (d) => ((((d && d.beam ? 0 : 90) + (ui.tacTurn || 0)) % 360) + 360) % 360;
  // (audit YJ24) a piece sits on the squares, as tokens and areas do: on a square's middle, a beam or a piece two
  // squares long or more on half squares; Alt places it freely
  function secSnap(sec, pt, free) {
    const d = SECD && SECD.of(sec); if (free || !d) return pt;
    return d.beam || SECD.sq(d, Geom.metresPerCell(grid())) >= 2 ? snapHalf(grid(), pt) : Geom.snap(grid(), pt.x, pt.y, 1);
  }
  // place the piece in hand where the map was clicked; the tool stays, for the next one
  function placeTac(id, pt, free = false) {
    if (!id) return;
    if (id === 'jack') { Net.addAt(pt); return; }
    if (id.startsWith('drone:')) { const u = new URL(`security/${id.slice(6)}.webp`, location.href); placeToken(decodeURIComponent(u.pathname).replace(/^\/([A-Za-z]:)/, '$1'), pt, { keep: true, rotation: ui.tacTurn || 0 }); return; }
    const q = secSnap(id.slice(4), pt, free);
    cmd('mark.add', { kind: 'sec', sec: id.slice(4), x: round(q.x, 3), y: round(q.y, 3), a: tacAngle(SECD.of(id.slice(4))) });
  }
  // the piece in hand under the pointer, drawn as it will lie on the map: its picture at its real size, its cone, both
  // posts of a beam, turned as it will be. None over a token, a door, a jack-in point, the party's marker or an area's
  // label: a click there does that thing's job.
  let tacCv = null; let tacLast = null;
  const tacBlocked = (e) => !!(e && e.target && e.target.closest && e.target.closest('.sv-token, .sv-door, .sv-mark.kind-jack, .sv-handle.party, .sv-spell-label'));
  function tacGhost(e) {
    tacLast = e || null;
    const p = e && ui.tool === 'spell' && tacOn() && S && S.map && typeof Security === 'object' && !tacBlocked(e) ? tacAll().find((x) => x.id === ui.tacPiece) : null;
    if (!p || !p.pic) { if (tacCv) tacCv.hidden = true; return; }
    const r = els.viewport.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1;
    if (!tacCv) { tacCv = h('canvas', { class: 'tac-ghost', 'aria-hidden': 'true' }); document.body.append(tacCv); }
    const W = Math.max(1, Math.round(r.width * dpr)); const H = Math.max(1, Math.round(r.height * dpr));
    if (tacCv.width !== W || tacCv.height !== H) { tacCv.width = W; tacCv.height = H; }
    Object.assign(tacCv.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    tacCv.hidden = false;
    const g = tacCv.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
    // the map's zoom and turn here: one pixel right and one down, in map units; their inverse takes the map to the screen
    const a = view.toMap(e.clientX, e.clientY); const bx = view.toMap(e.clientX + 1, e.clientY); const by = view.toMap(e.clientX, e.clientY + 1);
    const ux = bx.x - a.x; const uy = bx.y - a.y; const vx = by.x - a.x; const vy = by.y - a.y; const det = ux * vy - vx * uy;
    if (!det) return;
    const m11 = vy / det; const m12 = -vx / det; const m21 = -uy / det; const m22 = ux / det;
    const sx = (e.clientX - r.left) * dpr; const sy = (e.clientY - r.top) * dpr;
    g.setTransform(m11 * dpr, m21 * dpr, m12 * dpr, m22 * dpr, sx - dpr * (m11 * a.x + m12 * a.y), sy - dpr * (m21 * a.x + m22 * a.y));
    const k = cellK(); const cb = () => { if (tacLast) tacGhost(tacLast); };
    if (p.cat === 'drones') { // (a drone is a token: one square, snapped like one)
      const im = Security.pic(p.id.slice(6), cb); if (!im) return;
      const q = Geom.snap(grid(), a.x, a.y, 1); const f = im.naturalWidth / im.naturalHeight; const w = f >= 1 ? k : k * f; const hh = f >= 1 ? k / f : k;
      g.translate(q.x, q.y); g.rotate(((ui.tacTurn || 0) * Math.PI) / 180); g.drawImage(im, -w / 2, -hh / 2, w, hh);
      return;
    }
    const id = p.id.slice(4); const sq = secSnap(id, a, e.altKey); const m = { id: 'tac-ghost', kind: 'sec', sec: id, x: sq.x, y: sq.y, a: tacAngle(SECD.of(id)), sz: 1 };
    const o = { k, gm: true, cb, px: Math.hypot(ux, uy), mps: Geom.metresPerCell(grid()), t: 0, now: 0 };
    Security.drawBodies(g, [m], o);
    const segs = (map().walls || []).length ? Vision.blockers(map()) : null;
    g.globalCompositeOperation = 'screen';
    Security.drawGlow(g, [m], { ...o, segs, wsig: segs ? Vision.wallSig(map()) : '' });
    g.globalCompositeOperation = 'source-over';
  }
  function tacChips() {
    const row = h('div', { class: 'chips tac-chips', role: 'tablist', 'aria-label': spellToolName() }, ...TAC.map(([id, label, icon]) => h('button', { class: 'chip', role: 'tab', dataset: { v: id }, onclick: () => tacGo(id) }, iconEl(icon), label)));
    bind(() => { for (const b of row.children) { const on = b.dataset.v === (ui.tac || 'areas'); b.classList.toggle('on', on); b.setAttribute('aria-selected', on); } });
    return row;
  }
  const tacTile = (p, pick) => Hotbar.offer(h('button', { class: 'tile', role: 'option', dataset: { v: p.id }, 'aria-label': p.label, 'data-tip': p.label, onclick: () => pick(p) },
    p.pic ? h('img', { src: p.pic, alt: '', draggable: false }) : iconEl(p.icon), h('span', {}, p.label)), { kind: 'tac', ref: p.id, label: p.label, icon: p.icon || 'shield' }); // (audit YJ6: a piece onto the hotbar, like an area)
  function buildTacPop() {
    spellSides = null;
    const search = h('input', { class: 'spell-search', type: 'search', placeholder: 'Find: camera, mine, van…', value: ui.tacQuery || '', spellcheck: 'false', 'aria-label': 'Find a piece' });
    const grid = h('div', { class: 'tiles tac-tiles', role: 'listbox', 'aria-label': TAC.find((c) => c[0] === ui.tac)[1] });
    const pick = (p) => { ui.tacPiece = p.id; if (p.cat !== ui.tac) { ui.tac = p.cat; } spellInHand(); refreshPop(); mark(); }; // (audit 25 Dec 2026: with another tool in hand the piece takes over, as an area does; the chips and the count follow)
    const mark = () => { for (const b of grid.children) if (b.dataset.v) b.classList.toggle('on', b.dataset.v === ui.tacPiece); };
    const render = () => {
      grid.innerHTML = '';
      const q = (ui.tacQuery || '').trim();
      const list = q ? tacFind(q) : tacPieces(ui.tac);
      for (const p of list) grid.append(tacTile(p, pick));
      const areas = q ? SPELLS.filter((s) => s.name.toLowerCase().includes(q.toLowerCase()) || skinOf(s.skin).label.toLowerCase().includes(q.toLowerCase())) : []; // (audit YJ28: grenades and smoke too: a click goes to Areas with it in hand)
      for (const sp of areas) grid.append(h('button', { class: 'spell-row tac-row', role: 'option', onclick: () => { tacToAreas(); spellInHand(); pickSpell(sp); openPop('spell'); } }, skinDot(sp.skin), h('span', { class: 'grow ellipsis' }, sp.name), h('span', { class: 'spell-meta' }, 'Areas')));
      if (!list.length && !areas.length) grid.append(hint('Nothing matches.'));
      mark();
    };
    search.addEventListener('input', () => { ui.tacQuery = search.value; render(); });
    search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const f = tacFind(search.value)[0]; if (f) pick(f); search.blur(); } e.stopPropagation(); });
    render();
    bind(mark);
    // (audit YJ28) the foot counts the pieces of the chip shown (the drones are tokens) and clears them in one undo step
    const count = h('span', { class: 'grow hint' });
    const chipMarks = () => { const ids = new Set(tacPieces(ui.tac).map((p) => p.id)); return (map().marks || []).filter((k) => (k.kind === 'sec' && ids.has(`sec:${k.sec}`)) || (k.kind === 'jack' && ids.has('jack'))); };
    const chipName = () => TAC.find((c) => c[0] === ui.tac)[1];
    const clear = ui.tac === 'drones' ? null : btn('Clear', 'trash', () => { const ids = chipMarks().map((k) => k.id); if (ids.length) undoable('mark.clear', { ids }, `${chipName()} cleared`); }, { kind: 'small danger sp-clear', tip: `Remove every piece of ${chipName()} from this map` });
    bind(() => {
      const n = ui.tac === 'drones' ? map().layers.filter((l) => l.role === 'token' && /security[\\/]drone-/.test(l.url || l.path || '')).length : chipMarks().length;
      count.textContent = n ? `${n} on this map` : 'None on this map';
      if (clear) clear.disabled = !n;
    });
    return h('div', { class: 'stack spell-pop tac-pop' }, tacChips(), search, grid, popFoot(count, clear));
  }

  function buildSpellPop(o = {}) {
    const A = rules().areas;
    if (tacOn()) return buildTacPop(o);
    const search = h('input', { class: 'spell-search', type: 'search', placeholder: A.find, value: ui.spellQuery, spellcheck: 'false', 'aria-label': `Find ${A.one === 'spell' ? 'a spell' : 'an area'}` });
    const list = h('div', { class: 'spell-list', role: 'listbox', 'aria-label': A.tool });
    const matches = () => {
      const q = ui.spellQuery.trim().toLowerCase();
      if (!q) return [...ui.recent.map((n) => SPELLS.find((s) => s.name === n)).filter(Boolean), ...SPELLS.filter((s) => !ui.recent.includes(s.name))];
      return SPELLS.filter((s) => s.name.toLowerCase().includes(q) || s.shape.includes(q) || shapeLabel(s.shape).toLowerCase().includes(q) || s.skin.includes(q) || skinOf(s.skin).label.toLowerCase().includes(q)
        || (s.rank != null && rules().rank && FXDATA.rankLabel(s.rank).toLowerCase().includes(q))); // (PF2: "rank 3", "cantrip")
    };
    if (rules().shapes && !rules().shapes.includes(ui.spell.shape)) { ui.spell.shape = 'sphere'; ui.spell.name = shapeLabel('sphere'); ui.spell.rank = null; } // (a cube in hand from the 5e game: PF2 has none)
    if (!looksOf().some(([id]) => id === ui.spell.skin)) { const k = FXDATA.lookOf(ui.spell.skin); ui.spell.skin = looksOf().some(([id]) => id === k) ? k : looksOf()[0][0]; } // (a Remaster name in hand, back under 5e: its look; a look Cyberpunk RED lacks: its first)
    const renderList = () => {
      list.innerHTML = '';
      const items = matches();
      for (const p of tactical() ? tacFind(ui.spellQuery) : []) { // (Tactical: the pieces that match too)
        list.append(h('button', { class: 'spell-row tac-row', role: 'option', onclick: () => tacGo(p.cat, p.id) },
          p.pic ? h('img', { class: 'tac-mini', src: p.pic, alt: '', draggable: false }) : iconEl(p.icon), h('span', { class: 'grow ellipsis' }, p.label), h('span', { class: 'spell-meta' }, TAC.find((c) => c[0] === p.cat)[1])));
      }
      for (const sp of items) {
        list.append(Hotbar.offer(h('button', { class: `spell-row ${ui.spell.name === sp.name ? 'on' : ''}`, role: 'option', dataset: { n: sp.name }, onclick: () => { spellInHand(); pickSpell(sp); renderList(); } },
          skinDot(sp.skin), h('span', { class: 'grow ellipsis', 'data-tip': sp.name }, sp.name), h('span', { class: 'spell-meta' }, spellMeta(sp))), { kind: 'spell', ref: sp.name, label: sp.name, icon: skinOf(sp.skin).icon || 'flame' })); // (YJ6: the slot shows its look's icon)
      }
      if (!list.children.length) list.append(hint('No preset matches. Set up your own below.'));
    };
    // (YI36.4) Up / Down move through the matches, Enter takes the lit one (or the first)
    let hi = -1;
    const rowsOf = () => [...list.querySelectorAll('.spell-row')];
    const lightRow = () => rowsOf().forEach((r, i) => { r.classList.toggle('hi', i === hi); if (i === hi) r.scrollIntoView({ block: 'nearest' }); });
    search.addEventListener('input', () => { ui.spellQuery = search.value; hi = -1; renderList(); });
    search.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { const n = rowsOf().length; if (!n) return; e.preventDefault(); hi = clamp(hi + (e.key === 'ArrowDown' ? 1 : -1), 0, n - 1); lightRow(); return; }
      if (e.key === 'Enter') { const r = hi >= 0 ? rowsOf()[hi] : null; hi = -1; if (r) r.click(); else { const m = matches()[0]; if (m) { spellInHand(); pickSpell(m); renderList(); } } search.blur(); }
    });
    renderList();
    bind(() => { for (const r of list.children) if (r.dataset.n) r.classList.toggle('on', r.dataset.n === ui.spell.name); }); // (a shape of your own: no preset is lit)
    // the picked row in view (the list shows four)
    requestAnimationFrame(() => { const on = list.querySelector('.spell-row.on'); if (on && (on.offsetTop < list.scrollTop || on.offsetTop + on.offsetHeight > list.scrollTop + list.clientHeight)) list.scrollTop = Math.max(0, on.offsetTop - 4); });

    // the banner: the spell in hand, its shape in its colours
    const art = h('span', { class: 'sp-art' }); const cap = h('div', { class: 'cap' });
    const ban = h('div', { class: 'os-prev sp-ban' }, art, cap);
    bind(() => {
      const sp = ui.spell; const sk = skinOf(sp.skin);
      const stays = sp.count || sp.duration || sp.mode === 'stay';
      const sig = JSON.stringify([sp.name, sp.shape, sp.size, sp.width, sp.skin, sp.color, stays, sk.label, unit()]);
      if (ban.dataset.sig === sig) return;
      ban.dataset.sig = sig;
      art.dataset.shape = sp.shape;
      art.style.cssText = `--c:${sp.color || sk.c};--l:${sp.color ? `color-mix(in srgb, ${sp.color} 45%, #fff)` : sk.l};--d:${sp.color ? `color-mix(in srgb, ${sp.color} 40%, #000)` : sk.d}`;
      cap.replaceChildren(h('b', {}, sp.name), [spellMeta(sp), sk.label.toLowerCase(), stays ? 'stays' : 'a burst'].join(' · '));
    });

    // the looks: a tile each, with its name (5 Dec 2026: the ruleset's: PF2 names them electricity, sonic, void, vitality …; Cyberpunk RED Ballistic, Explosive …)
    const skins = h('div', { class: 'skin-grid named', role: 'radiogroup', 'aria-label': 'Look' }, ...looksOf().map(([id, sk]) => h('button', {
      class: 'skin', role: 'radio', style: `--c:${sk.c};--l:${sk.l};--d:${sk.d}`, dataset: { v: id }, 'aria-label': sk.label, onclick: () => setSpell({ skin: id }),
    }, h('span', {}, iconEl(sk.icon)), h('em', {}, sk.label))));
    bind(() => { for (const b of skins.children) { const on = b.dataset.v === ui.spell.skin; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); } });

    const widthBox = h('div', {}, stepper({ name: 'Width', label: 'Width', get: () => ui.spell.width, prev: (v) => stepIn(WIDTHS(), v, -1), next: (v) => stepIn(WIDTHS(), v, 1), set: (v) => setSpell({ width: v }), fmt: (v) => Geom.dist(v) }));
    widthBox.classList.add('sp-width');
    bind(() => { widthBox.hidden = ui.spell.shape !== 'line'; });

    // at the side: the shapes, by name; and the card of what is set once
    const shapes = sideTabs(shapesFor().map((x) => ({ value: x.id, label: shapeLabel(x.id), icon: x.icon, tip: x.id === 'aura' ? `${rules().aura === 'Aura' ? 'An aura' : 'An emanation'} from a token: click the token` : x.id === 'sphere' && rules().sphere === 'Burst' ? 'A burst from a grid corner' : x.id === 'cone' && rules().cone === 'quarter' ? 'A quarter circle from the caster' : null })), () => ui.spell.shape, (v) => setSpell({ shape: v }), { cls: 'side-tools sp-shapes', again: o.again, label: 'Shape' });
    // Keep the active preset and the list viewport intact when changing cards.
    const lookValue = h('span', { class: 'sp-value' });
    const castValue = h('span', { class: 'sp-value' });
    const strip = (key, label, icon, value) => h('button', {
      type: 'button', class: 'fold-row sp-strip', dataset: { v: key }, 'aria-expanded': 'false',
      onclick: () => showCard(openKey === key ? null : key),
    }, iconEl(icon), h('span', { class: 'fold-label grow' }, label), value, iconEl('chevron-right'));
    const castTitle = `When it is ${A.verbed}`;
    const strips = { look: strip('look', 'Look', 'palette', lookValue), cast: strip('cast', castTitle, 'adjustments-horizontal', castValue) };
    let openKey = null, current = null;
    let lastLook = '';
    bind(() => {
      const sp = ui.spell, sk = skinOf(sp.skin);
      const sig = [sp.skin, sp.color, sk.label].join('|');
      if (lastLook !== sig) {
        lastLook = sig;
        const dot = skinDot(sp.skin);
        if (sp.color) dot.style.setProperty('--c', sp.color);
        lookValue.replaceChildren(dot, sk.label);
      }
      const status = sp.hidden ? 'Hidden' : sp.duration ? durText(sp.duration) : sp.count ? 'Count rounds' : S.settings?.sfxOn ? 'Sound on' : 'Silent';
      if (castValue.textContent !== status) castValue.replaceChildren(iconEl(sp.hidden ? 'eye-off' : sp.count || sp.duration ? 'hourglass' : S.settings?.sfxOn ? 'volume' : 'volume-off'), status);
      castValue.classList.toggle('sp-hidden', !!sp.hidden);
      ban.classList.toggle('sp-secret', !!sp.hidden);
    });
    const closeCard = () => showCard(null);
    const lookCard = flyCard('Look', closeCard, [skins, colorSwatches(() => ui.spell.color, (v) => setSpell({ color: v }))]);
    const castCard = flyCard(castTitle, closeCard, [
      impactCtl(),
      seg({ label: 'Players see', options: SQUARES().map(([value, label, , tip]) => ({ value, label, tip })), get: () => ui.spell.squares, set: (v) => setSpell({ squares: sqOf(v) }) }),
      toggle({ label: 'Place it hidden', get: () => !!ui.spell.hidden, set: (v) => setSpell({ hidden: v }) }), // (YI26: no TV, no sound, no screen effect; H shows it)
      toggle({ label: 'Count rounds', get: () => ui.spell.count || !!ui.spell.duration, set: (v) => setSpell({ count: v, duration: v ? ui.spell.duration : null }) }), // (Glinn's rule: the switch and Lasts stay as they were)
      stepper({ name: 'Duration', label: 'Lasts', get: () => ui.spell.duration ?? null, prev: (v) => stepDur(v, -1), next: (v) => stepDur(v, 1), set: (v) => setSpell({ duration: v }), fmt: durText, minusTip: 'Shorter', plusTip: 'Longer' }),
      toggle({ label: `${A.one === 'spell' ? 'Spell' : 'Area'} sounds`, get: () => S.settings && S.settings.sfxOn, set: (v) => ts.settings({ sfxOn: v }) }),
      slider({ label: 'Bursts fade after', def: 8, min: 2, max: 30, step: 1, get: () => S.settings && S.settings.burstSeconds, set: (v) => settingsLater({ burstSeconds: v }), fmt: (v) => `${v} s` }),
    ]);
    const cards = { look: lookCard, cast: castCard };
    for (const [key, wrap] of Object.entries(cards)) {
      wrap.classList.add('pop-dock', 'docked', 'sp-dock', 'sp-' + key);
      wrap.hidden = true;
      wrap.id = 'spell-' + key;
      strips[key].setAttribute('aria-controls', wrap.id);
      const body = wrap.firstElementChild;
      body.classList.add('docked');
      body.querySelector('.os-fly-head button').onclick = closeCard;
      wrap._dismiss = closeCard;
    }
    function showCard(next) {
      const prev = openKey;
      if (prev === next) return;
      openKey = next;
      if (current) {
        const old = current, body = old.firstElementChild;
        old.inert = true;
        body.classList.remove('slide');
        body.classList.add('out');
        if (next) old.hidden = true;
        else setTimeout(() => { if (old.inert) old.hidden = true; }, 200);
        strips[prev].classList.remove('open');
        strips[prev].setAttribute('aria-expanded', 'false');
        current = null;
      }
      if (!next) { strips[prev]?.focus({ preventScroll: true }); return; }
      const wrap = current = cards[next], body = wrap.firstElementChild;
      strips[next].classList.add('open');
      strips[next].setAttribute('aria-expanded', 'true');
      wrap.hidden = false; wrap.inert = false;
      body.classList.remove('out');
      body.classList.add('slide');
      body.scrollTop = 0;
    }
    spellSides = { els: [shapes, lookCard, castCard] };
    const count = h('span', { class: 'grow hint' });
    const clear = btn('Clear', 'trash', () => undoable('spell.clear', {}), { kind: 'small danger sp-clear', tip: `Remove every ${A.one === 'spell' ? 'spell area' : 'area'} from this map` });
    bind(() => { const n = map().spells.length; const w = A.one === 'spell' ? 'spell area' : 'area'; count.textContent = n ? `${n} ${w}${n === 1 ? '' : 's'} on this map` : `No ${w}s on this map`; clear.disabled = !n; });
    return h('div', { class: 'stack spell-pop' },
      ...(tactical() ? [tacChips()] : []), ban, search, list,
      stepper({ name: 'Size', label: () => shapeInfo(ui.spell.shape).sizeLabel, get: () => ui.spell.size, prev: (v) => stepIn(SIZES(), v, -1), next: (v) => stepIn(SIZES(), v, 1), set: (v) => setSpell({ size: v }), fmt: (v) => Geom.dist(v), minusKey: '−', plusKey: '+' }),
      widthBox,
      seg({ options: [{ value: 'burst', label: 'Burst', icon: 'bolt', tip: 'Plays, then fades after a few seconds' }, { value: 'stay', label: 'Stays', icon: 'hourglass', tip: 'Stays until you remove it' }], get: () => (ui.spell.count || ui.spell.duration ? 'stay' : ui.spell.mode), set: (v) => setSpell(v === 'burst' ? { mode: v, count: false, duration: null } : { mode: v }) }), // (YI4: counted rounds stay; Burst stops counting)
      strips.look, strips.cast,
      popFoot(count, clear));
  }

  // ---------- layers popover ----------
  const ROLE_ICON = { overlay: 'sparkles', token: 'user', audio: 'music', asset: 'trees' };
  const BLENDS = [
    ['screen', 'Light (fire, dust, sparks)'], ['plus-lighter', 'Glow (strong light)'], ['normal', 'Normal'],
    ['multiply', 'Shadow (darkness, smoke)'], ['overlay', 'Contrast'], ['soft-light', 'Soft light'], ['lighten', 'Lighten'],
  ];
  // ---------- off the table: things placed where the TV doesn't show ----------
  // { id -> { kind: 'layers' | 'fx' | 'spells' | 'marks' | 'draw', x, y, fixed (can't be moved, only removed) } }
  function offTable() {
    const m = map();
    const out = new Map();
    if (!m) return out;
    const r = view.tableRectInMap();
    const off = (x, y) => !(x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
    const box = (pts) => {
      if (!pts.length) return null;
      let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
      for (let i = 0; i < pts.length; i += 2) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]); }
      return { x0, y0, x1, y1, off: x1 < r.x || x0 > r.x + r.w || y1 < r.y || y0 > r.y + r.h };
    };
    for (const l of m.layers) if ((l.role === 'token' || l.role === 'asset') && off(l.x, l.y)) out.set(l.id, { kind: 'layers', x: l.x, y: l.y });
    for (const f of m.fx) {
      if (f.kind === 'region') { const b = box(f.strokes.flatMap((st) => st.pts)); if (b && b.off) out.set(f.id, { kind: 'fx', x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, fixed: true }); continue; }
      if (!f.attachTo && off(f.x, f.y)) out.set(f.id, { kind: 'fx', x: f.x, y: f.y });
    }
    for (const sp of m.spells) if (!sp.attachTo && off(sp.x, sp.y)) out.set(sp.id, { kind: 'spells', x: sp.x, y: sp.y });
    for (const k of m.marks) if (off(k.x, k.y)) out.set(k.id, { kind: 'marks', x: k.x, y: k.y });
    for (const d of m.draw) {
      if (d.kind === 'text') { if (off(d.x, d.y)) out.set(d.id, { kind: 'draw', x: d.x, y: d.y }); continue; }
      const b = box(d.pts || []);
      if (b && b.off) out.set(d.id, { kind: 'draw', x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, fixed: true });
    }
    return out;
  }
  // move one onto the table, in the middle of what the TV shows
  function bringHere(id, o) {
    const c = tableCenterMap();
    let p = c;
    const l = o.kind === 'layers' ? layer(id) : null;
    if (l && l.role === 'token') p = Geom.snap(grid(), c.x, c.y, l.size || 1);
    const type = { layers: 'layer.update', fx: 'fx.update', spells: 'spell.update', marks: 'mark.update', draw: 'draw.update' }[o.kind];
    undoable(type, { id, x: round(p.x, 3), y: round(p.y, 3) }, 'Brought onto the table');
  }
  async function removeOffTable() {
    const mapId = S.editMapId; // (audit 25 Dec 2026: the map the question was asked on; a key on the phone can open another one meanwhile)
    const groups = { layers: [], fx: [], spells: [], marks: [], draw: [] };
    for (const [id, o] of offTable()) groups[o.kind].push(id);
    const n = Object.values(groups).reduce((a, g) => a + g.length, 0);
    if (n > 3 && !(await UI.confirm(`Remove ${n} things off the table?`, null, { ok: 'Remove', icon: 'trash' }))) return null; // (YC23: more than a few ask first)
    return undoable('layer.purge', { mapId, ...groups }, `${n} thing${n === 1 ? '' : 's'} off the table removed`);
  }
  // the camera shows everything: the table, the whole map picture, and whatever lies off the table
  function fitAll() {
    if (!S || !S.map) return;
    const pts = [[0, 0], [view.W, view.H]];
    const bp = view.bgPlacement();
    if (bp) { const a = view.mapToPx(bp.x, bp.y); const b = view.mapToPx(bp.x + bp.w, bp.y + bp.h); pts.push([a.x, a.y], [b.x, b.y]); }
    for (const o of offTable().values()) { const q = view.mapToPx(o.x, o.y); pts.push([q.x, q.y]); }
    const xs = pts.map((q) => q[0]); const ys = pts.map((q) => q[1]);
    const x0 = Math.min(...xs); const y0 = Math.min(...ys);
    const padPx = view.ppi; // an inch of room around it
    view.fitRect({ x: x0 - padPx, y: y0 - padPx, w: Math.max(...xs) - x0 + 2 * padPx, h: Math.max(...ys) - y0 + 2 * padPx });
  }

  // XA7 (Glinn, 26 Nov 2026: 79 lights, their colour all at once): the open row of a kind starts with "All N": what
  // the lights (or effects) of that kind share. A change goes to every one of them, as one undo step. Each shows the
  // first one's value; the single rows under it still change one alone
  // a slider and a refresher for a panel's details, as Layers has them (XA7: the Effects panel for several picked)
  function detailKit(prefix) {
    const refs = []; const local = (fn) => { refs.push(fn); fn(); };
    function sl(o) {
      const out = h('output');
      const input = h('input', { type: 'range', min: o.min, max: o.max, step: o.step, 'aria-label': o.label });
      const key = prefix + '-' + o.key;
      input.addEventListener('input', () => { const v = Number(input.value); out.textContent = o.fmt(v); o.set(v, key); });
      UI.rangeKit(input, out, { fmt: o.fmt, typed: o.typed, label: o.label, set: (v, how) => o.set(v, `${key}-${how}`) }); // (YS9)
      local(() => { const v = o.get(); if (v == null) return; if (document.activeElement !== input) input.value = v; out.textContent = o.fmt(Number(input.value)); });
      return h('label', { class: 'ctl ctl-slider' }, h('span', { class: 'ctl-label' }, o.label), input, out);
    }
    bind(() => { for (const fn of refs) fn(); });
    return { local, sl };
  }
  // (XA7, second half: also the Effects panel for several picked on the map; local and sl are the panel's own)
  function fxAllDetail(ids, lights, key, local, sl) {
    const first = () => ids.map(fxOf).find(Boolean) || null;
    const many = (c, patch, k2) => { const q = { cmd: c, ids, patch }; if (k2) send(k2, 'fx.many', q); else cmd('fx.many', q); };
    const box = h('div', { class: 'layer-detail layer-all', dataset: { all: String(ids.length) } }, h('div', { class: 'ctl-label layer-all-head' }, `All ${ids.length}`));
    const asl = (o) => sl({ ...o, key: `all-${key}-${o.k}`, get: () => { const f = first(); return f ? o.of(f) : null; } });
    if (lights) {
      const colOf = (f) => (Fixtures.isOwnColor(f) ? '' : f.color || '');
      const row = h('div', { class: 'swatches color-row' });
      for (const c of FXDATA.COLORS) row.append(h('button', { class: `swatch ${c.hex ? '' : 'own'}`, style: c.hex ? `background:${c.hex}` : null, dataset: { v: c.hex || '' }, 'aria-label': c.label, 'data-tip': c.label, onclick: () => many('fx.lightSet', { color: c.hex || '' }) }, c.hex ? null : iconEl('circle-off')));
      const pick = UI.colour({ 'aria-label': 'Any colour', oninput: (e) => many('fx.lightSet', { color: e.target.value }, `all-${key}-col`) }); // (one drag in the picker: one undo step)
      const pickBox = h('label', { class: 'swatch pick', 'data-tip': 'Any colour' }, iconEl('palette'), pick);
      row.append(pickBox);
      local(() => {
        const all = ids.map(fxOf).filter(Boolean); const v = all.length && all.every((f) => colOf(f) === colOf(all[0])) ? colOf(all[0]) : null; // (null: they differ, none is marked)
        let preset = false;
        for (const b of row.querySelectorAll('button.swatch')) { const on = v != null && b.dataset.v === v; b.classList.toggle('on', on); preset = preset || on; }
        const custom = !!v && !preset; pickBox.classList.toggle('on', custom); pickBox.style.background = custom ? v : '';
        if (v && document.activeElement !== pick) pick.value = v;
      });
      box.append(h('div', { class: 'ctl' }, h('span', { class: 'ctl-label' }, 'Colour'), row));
      box.append(asl({ label: 'Reach', k: 'reach', min: 5, max: 60, step: 5, of: (f) => f.bright || 5, set: (v, k2) => many('fx.lightSet', { bright: v }, k2), fmt: (v) => lightWord(v, v * 2), typed: REACH_TYPED }));
      box.append(asl({ label: 'Brightness', k: 'intensity', min: 0.1, max: 1, step: 0.05, of: (f) => f.intensity ?? 1, set: (v, k2) => many('fx.update', { intensity: v }, k2), fmt: pct }));
      const fl = h('input', { type: 'checkbox', role: 'switch', onchange: (e) => many('fx.update', { flicker: e.target.checked }) });
      local(() => { const f = first(); fl.checked = !!(f && f.flicker); });
      box.append(h('label', { class: 'ctl ctl-toggle' }, h('span', { class: 'ctl-label' }, 'Flicker'), fl, h('span', { class: 'switch' })));
      const flames = () => ids.map(fxOf).filter((f) => f && Hearing.ownOf(f)); // (Map sounds: all the torches of a hall at once)
      if (flames().length) {
        const so = h('input', { type: 'checkbox', role: 'switch', onchange: (e) => cmd('fx.many', { cmd: 'fx.update', ids: flames().map((f) => f.id), patch: { snd: e.target.checked ? {} : null } }) });
        local(() => { const fs2 = flames(); so.checked = fs2.length > 0 && fs2.every((f) => f.snd); });
        box.append(h('label', { class: 'ctl ctl-toggle' }, h('span', { class: 'ctl-label' }, 'Sound'), so, h('span', { class: 'switch' })));
      }
    } else if (ids.map(fxOf).filter(Boolean).every((f) => f.kind === 'sound')) { // (Map sounds)
      box.append(asl({ label: 'Volume', k: 'vol', min: 0, max: 1, step: 0.01, of: (f) => f.vol, set: (v, k2) => many('fx.update', { vol: v }, k2), fmt: pct }), asl({ ...SND_REACH, k: 'reach', of: (f) => f.reach, set: (v, k2) => many('fx.update', { reach: v }, k2) }));
    } else {
      const turn = ids.map(fxOf).filter(Boolean).every((f) => f.preset === 'turn'); // (review 14 Dec, second walkthrough: Turning parts: Opacity, up to 100 %)
      box.append(asl({ label: turn ? 'Opacity' : 'Strength', k: 'intensity', min: 0.1, max: turn ? 1 : 2, step: 0.05, of: (f) => (turn ? Math.min(1, f.intensity ?? 1) : f.intensity ?? 1), set: (v, k2) => many('fx.update', { intensity: v }, k2), fmt: pct }));
      if ((first() || {}).kind === 'emitter') box.append(asl({ label: 'Size', k: 'r', min: 0.1, max: 6, step: 0.05, of: (f) => f.r, set: (v, k2) => many('fx.update', { r: v }, k2), fmt: (v) => `${round(v, 2)}″` }));
    }
    return box;
  }
  function buildLayersPop() {
    const list = h('div', { class: 'layer-list' });
    let sig = '';
    let detailRefs = [];
    // (2.4: defined before the list is drawn the first time; a row already open when the panel opened failed here)
    const local = (fn) => { detailRefs.push(fn); fn(); };
    // (YC35) the shared slider (YS9: the one in ui.js): a typed number, back to its default; refreshed with the row
    const sl = (o) => slider({ ...o, key: `ly-${o.key}`, bind: local });
    bind(() => {
      const m = map();
      const offs = offTable();
      const nsig = JSON.stringify([m.id, [...offs.keys()], m.layers.map((l) => [l.id, l.name, l.hidden, l.role, l.anchor, l.n, l.locked, !!l.fill]), m.fx.map((f) => [f.id, f.preset, f.hidden, f.attachTo, f.lit, f.holder, f.group]), // (audit 25 Dec 2026: the map, a light's group, an area's round and rank: the rows show them; an overlay's Cover the whole map: Size, Left and Top go or come)
        m.marks.map((k) => [k.id, k.hidden, k.label, k.value, k.text, k.n, k.title, k.sec]), m.draw.map((d) => [d.id, d.hidden, d.text]),
        m.spells.map((s) => [s.id, s.name, s.hidden, s.rounds, s.rank]), m.weather.name, m.weather.layers.filter((l) => !l.dying).length, ui.selected, ui.selFx, ui.selSpell, ui.selAsset, ui.expanded, [...view.broken],
        m.walls.length, m.walls.filter((w) => w.door).length, m.vision.on, ui.lyFold]);
      if (nsig === sig) { for (const f of detailRefs) f(); return; }
      sig = nsig;
      list.innerHTML = ''; view.peekLight(null); // (YE30: a row gone takes its ring along)
      detailRefs = [];
      const wls = m.weather.layers.filter((l) => !l.dying);
      const secName = (k) => (SECD && k.kind === 'sec' && SECD.of(k.sec)) || { label: 'Piece', icon: 'map-pin' };
      const wd = WEATHER.find((w) => w.label === m.weather.name) || (wls[0] && WT[wls[0].type]);
      const groups = [
        ['Weather (whole table)', [
          ...(wls.length ? [{
            id: 'weather', icon: wd ? wd.icon : 'cloud', name: `${m.weather.name || 'Weather'} (${wls.length} layer${wls.length === 1 ? '' : 's'})`, noEye: true,
            main: () => { ui.fxMode = 'weather'; setTool('fx'); openPop('fx'); },
            remove: () => undoable('weather.preset', { name: 'None', layers: [] }, 'Weather off'),
          }] : []),
          ...m.layers.filter((l) => l.role === 'overlay' && l.anchor === 'table').reverse().map(layerItem)]],
        [rules().areas.tool, m.spells.slice().reverse().map((s) => ({
          id: s.id, pk: 'spells', kind: s.name, icon: (SKINS[s.skin] || SKINS.arcane).icon, name: `${s.name}${s.rank != null ? ` · ${FXDATA.rankLabel(s.rank).toLowerCase()}` : ''}${s.rounds != null ? ` · round ${s.rounds}` : ''}`, hidden: s.hidden,
          sel: ui.selSpell === s.id, main: () => { selectSpell(ui.selSpell === s.id ? null : s.id); if (ui.tool !== 'spell' && ui.tool !== 'select') setTool('select'); },
          eye: () => cmd('spell.update', { id: s.id, hidden: !s.hidden }), remove: () => undoable('spell.remove', { id: s.id }),
        }))],
        ['Tokens', m.layers.filter((l) => l.role === 'token').reverse().map(layerItem)],
        ['Walls', m.walls.length ? [{
          id: 'walls', icon: 'wall', name: `${m.walls.filter((w) => !w.door).length} walls, ${m.walls.filter((w) => w.door).length} doors${m.vision.on ? '' : ' (line of sight off)'}`, noEye: true,
          main: () => { setTool('walls'); openPop('walls'); },
          remove: async () => { if (await UI.confirm(`Remove all ${m.walls.length} walls and doors?`, null, { ok: 'Remove all', icon: 'trash' })) undoable('wall.clear', { mapId: m.id }); }, // (YC23: not at one click, as a token's bin)
        }] : []],
        ['Assets', m.layers.filter((l) => l.role === 'asset').reverse().map(layerItem)],
        // Beta 3.54: a light is one row: the bulb lights it or puts it out, the eye hides it from the players
        // (YE21: a player token's eyes are the token's, kept by the character card: one plain row, no bulb, eye or bin
        // that it would undo at once)
        // (YE30: twelve of one kind are numbered and carry their group's name; pointing at a row rings the light on the map)
        ['Lights', ((all) => { const n = {}; const nth = new Map(); for (const f of all) if (!f.eye) { const k = fxLabel(f); n[k] = (n[k] || 0) + 1; nth.set(f.id, n[k]); }
          return all.slice().reverse().map((f) => (f.eye ? {
          id: f.id, icon: 'eye', name: `Sight · ${((m.layers.find((l) => l.id === f.attachTo) || {}).name) || 'a player token'}`, noEye: true,
        } : {
          id: f.id, pk: 'fx', kind: fxLabel(f), icon: SceneView.fxIcon(f), name: `${fxLabel(f)}${n[fxLabel(f)] > 1 ? ` ${nth.get(f.id)}` : ''}${f.group ? ` · ${f.group}` : ''}`, hidden: f.hidden, sel: ui.selFx === f.id, peek: true,
          lit: () => cmd('fx.lit', { id: f.id, on: f.lit === false }), isLit: f.lit !== false,
          eye: () => cmd('fx.update', { id: f.id, hidden: !f.hidden }), remove: () => undoable('fx.remove', { id: f.id }),
          detail: () => fxDetail(f),
        })); })(m.fx.filter((f) => Fixtures.isLight(f)))],
        ['Atmosphere', [
          ...m.fx.filter((f) => !Fixtures.isLight(f)).reverse().map((f) => ({
            id: f.id, pk: 'fx', kind: fxLabel(f), icon: SceneView.fxIcon(f), name: fxLabel(f), hidden: f.hidden, sound: f.kind === 'sound', sel: ui.selFx === f.id,
            eye: () => cmd('fx.update', { id: f.id, hidden: !f.hidden }), remove: () => undoable('fx.remove', { id: f.id }),
            detail: () => fxDetail(f),
          })),
          ...m.layers.filter((l) => l.role === 'overlay' && l.anchor !== 'table').reverse().map(layerItem)]],
        ['Drawings and markers', [
          ...m.marks.slice().reverse().map((k) => ({ // (audit 25 Dec 2026: a Tactical piece, a jack-in point, a place and a route by their own name and picture: each was called "Pin", with no picture)
            id: k.id, pk: 'marks', kind: { pin: 'Pins', x: 'Crosses', dot: 'Markers', counter: 'Counters', note: 'Notes', sec: secName(k).label, jack: 'Jack-in points', place: 'Places', route: 'Routes' }[k.kind], icon: { pin: 'map-pin', x: 'x', dot: 'circle-number-1', counter: 'plus-minus', note: 'note', sec: secName(k).icon, jack: 'plug-connected', place: 'map-pin', route: 'route' }[k.kind], hidden: k.hidden, noEye: k.kind === 'note',
            name: k.kind === 'counter' ? `${k.label}: ${k.value}` : k.kind === 'note' ? `Note: ${k.text}` : k.kind === 'dot' ? `Marker ${k.n}` : k.kind === 'x' ? 'Cross' : k.kind === 'sec' ? secName(k).label : k.kind === 'jack' ? k.title || 'Jack-in point' : k.kind === 'place' ? k.title || 'Place' : k.kind === 'route' ? k.title || 'Route' : 'Pin',
            eye: () => cmd('mark.update', { id: k.id, hidden: !k.hidden }), remove: () => undoable('mark.remove', { id: k.id }),
          })),
          ...m.draw.slice().reverse().map((d) => ({
            id: d.id, pk: 'draw', kind: d.kind === 'text' ? 'Text' : 'Pen lines', icon: d.kind === 'text' ? 'typography' : 'ballpen', name: d.kind === 'text' ? d.text : 'Pen line', hidden: d.hidden,
            eye: () => cmd('draw.update', { id: d.id, hidden: !d.hidden }), remove: () => undoable('draw.remove', { id: d.id }),
          }))]],
      ];
      // (YC24) what a GM looks for at the table first; walls and weather last
      const ORDER = ['Tokens', rules().areas.tool, 'Lights', 'Atmosphere', 'Assets', 'Drawings and markers', 'Walls', 'Weather (whole table)'];
      groups.sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]));
      let any = false;
      // things the TV doesn't show (placed beyond its edge, or the map moved away from them)
      if (offs.size) {
        list.append(h('div', { class: 'off-head' }, iconEl('focus-centered'),
          h('span', { class: 'grow' }, `${offs.size} ${offs.size === 1 ? 'thing is' : 'things are'} off the table`),
          h('button', { class: 'btn small', 'data-tip': 'Zoom out to see everything (Shift F)', onclick: fitAll }, iconEl('zoom-scan'), 'Show'),
          h('button', { class: 'btn small danger', 'data-tip': 'Remove everything that lies off the table', onclick: removeOffTable }, iconEl('trash'), 'Remove')));
      }
      // Beta 3.68 (Glinn): a section folds at its title; two or more of a kind are one row that opens to each
      // (folded at first). What is folded or opened is kept while the app runs (ui.lyFold).
      const fold = ui.lyFold || (ui.lyFold = {});
      // (22 Dec 2026, Glinn: "leave the groups closed so the list doesn't look so messy") the sections are folded at first
      // too (fold['s:…'] = opened). What is picked on the map opens its section by itself, once: then it can be folded
      const flip = (k) => { fold[k] = !fold[k]; refreshPop(); };
      const isPicked = (it) => !!(it.sel || ui.expanded === it.id || ui.selAsset === it.id);
      const was = ui.lyPicked && ui.lyPicked.fold === fold ? ui.lyPicked.ids : [];
      const pickedNow = groups.flatMap(([title, items]) => items.filter(isPicked).map((it) => { if (!was.includes(it.id)) fold[`s:${title}`] = true; return it.id; }));
      ui.lyPicked = { fold, ids: pickedNow };
      const rowOf = (it, inKind) => {
        const open = ui.expanded === it.id || it.sel;
        const off = offs.get(it.id);
        list.append(h('div', { class: `layer-row ${inKind ? 'in-kind' : ''} ${open ? 'open' : ''} ${it.hidden ? 'is-hidden' : ''} ${it.broken ? 'broken' : ''} ${off ? 'is-off' : ''}`, dataset: { id: it.id }, ...(it.peek ? { onmouseenter: () => view.peekLight(it.id), onmouseleave: () => view.peekLight(null) } : {}) },
            h('button', { class: 'layer-main', onclick: () => { if (it.main) it.main(); ui.expanded = open ? null : it.id; refreshPop(); } }, // (audit 25 Dec 2026: open because it is picked on the map counts too: such a row never folded)
              iconEl(it.icon), UI.wrapName(it.name, 'grow'), off ? h('span', { class: 'off-badge', 'data-tip': 'Off the table: the players don\'t see it' }, 'off table') : null),
            off && !off.fixed ? h('button', { class: 'icon-btn off-bring', 'aria-label': `Bring ${it.name} onto the table`, 'data-tip': 'Bring it onto the table', onclick: () => bringHere(it.id, off) }, iconEl('focus-centered')) : null,
            it.lock ? h('button', { class: `icon-btn ${it.locked ? 'on' : ''}`, 'aria-label': it.locked ? 'Unlock' : 'Lock', 'data-tip': it.locked ? 'Locked: clicks go through it. Click to unlock' : 'Lock it in place', onclick: it.lock }, iconEl(it.locked ? 'lock' : 'lock-open')) : null,
            it.lit ? h('button', { class: `icon-btn lt-bulb ${it.isLit ? 'on' : ''}`, 'aria-label': it.isLit ? 'Put it out' : 'Light it', 'data-tip': it.isLit ? 'Lit. Click to put it out' : 'Put out. Click to light it', onclick: it.lit }, iconEl(it.isLit ? 'bulb' : 'bulb-off')) : null,
            it.sound ? ib(it.hidden ? 'volume-off' : 'volume', it.hidden ? `Unmute ${it.name}` : `Mute ${it.name}`, it.eye) : it.noEye ? null : h('button', { class: 'icon-btn', 'aria-label': it.hidden ? 'Show to players' : 'Hide from players', 'data-tip': it.hidden ? 'Hidden' : 'Seen', onclick: it.eye }, iconEl(it.hidden ? 'eye-off' : 'eye')),
            it.remove ? h('button', { class: 'icon-btn', 'aria-label': 'Remove', 'data-tip': 'Remove', onclick: it.remove }, iconEl('trash')) : null));
        if (open && it.detail) list.append(it.detail());
      };
      for (const [title, items] of groups) {
        if (!items.length) continue;
        any = true;
        const shut = !fold[`s:${title}`];
        list.append(h('button', { class: `layer-group ${shut ? 'shut' : ''}`, dataset: { g: title }, 'aria-expanded': String(!shut), onclick: () => flip(`s:${title}`) },
          iconEl(shut ? 'chevron-right' : 'chevron-down'), h('span', { class: 'grow' }, title), shut ? h('span', { class: 'layer-n' }, String(items.length)) : null));
        if (shut) continue;
        const kinds = new Map();
        for (const it of items) { const k = it.kind && it.pk ? it.kind : `#${it.id}`; if (!kinds.has(k)) kinds.set(k, []); kinds.get(k).push(it); }
        for (const [k, its] of kinds) {
          if (its.length < 2) { rowOf(its[0], false); continue; }
          const key = `k:${title}|${k}`;
          const open = !!fold[key] || its.some((it) => it.sel || ui.expanded === it.id);
          const allHidden = its.every((it) => it.hidden); const lights = its.every((it) => it.lit); const anyLit = lights && its.some((it) => it.isLit);
          // (audit 25 Dec 2026: one click is one undo step: it took one for each thing, and forty lights pushed half the map's 80 steps out)
          const eyeAll = () => {
            const ids = its.filter((it) => !!it.hidden === allHidden).map((it) => it.id); const pk = its[0].pk; const patch = { hidden: !allHidden };
            if (pk === 'fx') { cmd('fx.many', { cmd: 'fx.update', ids, patch }); return; }
            if (pk === 'layers') { cmd('layer.many', { patches: ids.map((id) => ({ id, ...patch })) }); return; }
            const type = { spells: 'spell.update', marks: 'mark.update', draw: 'draw.update' }[pk]; const mapId = S.editMapId; const coalesce = `ly-eye-${Date.now()}`;
            for (const id of ids) cmd(type, { mapId, id, ...patch, coalesce });
          };
          const litAll = () => { cmd('fx.many', { cmd: 'fx.lit', ids: its.filter((it) => !!it.isLit === anyLit).map((it) => it.id), patch: { on: !anyLit } }); };
          const removeAll = () => { const g = { layers: [], fx: [], spells: [], marks: [], draw: [] }; for (const it of its) g[it.pk].push(it.id); undoable('layer.purge', g, `${its.length} × ${k} removed`); };
          list.append(h('div', { class: `layer-row layer-kind ${open ? 'unfolded' : ''} ${allHidden ? 'is-hidden' : ''}`, dataset: { kind: k } },
            h('button', { class: 'layer-main', 'aria-expanded': String(open), onclick: () => flip(key) },
              iconEl(open ? 'chevron-down' : 'chevron-right'), iconEl(its[0].icon), UI.wrapName(k, 'grow'), h('span', { class: 'layer-n' }, String(its.length))),
            lights ? h('button', { class: `icon-btn lt-bulb ${anyLit ? 'on' : ''}`, 'aria-label': anyLit ? 'Put them all out' : 'Light them all', 'data-tip': anyLit ? 'Put them all out' : 'Light them all', onclick: litAll }, iconEl(anyLit ? 'bulb' : 'bulb-off')) : null,
            its.some((it) => it.noEye) ? null : h('button', { class: 'icon-btn', 'aria-label': allHidden ? 'Show them all to players' : 'Hide them all from players', 'data-tip': allHidden ? 'All hidden' : 'Seen', onclick: eyeAll }, iconEl(allHidden ? 'eye-off' : 'eye')),
            h('button', { class: 'icon-btn danger layer-trash-all', 'aria-label': 'Remove them all', 'data-tip': `Remove all ${its.length}`, onclick: removeAll }, iconEl('trash')))); // (YT11.3: it looks dangerous, a little apart)
          if (open && its[0].pk === 'fx') list.append(kindDetail(its, lights, key)); // (XA7: what they share, changed for all of them)
          if (open) for (const it of its) rowOf(it, true);
        }
      }
      if (!any) list.append(hint('Nothing placed yet.'));
    });
    function layerItem(l) {
      return {
        id: l.id, pk: 'layers', kind: l.name, icon: ROLE_ICON[l.role], name: l.name + (l.n ? ` ${l.n}` : '') + (view.broken.has(l.id) ? ' (missing)' : ''), hidden: l.hidden, broken: view.broken.has(l.id),
        lock: l.role === 'asset' ? () => cmd('layer.update', { id: l.id, locked: !l.locked }) : null, locked: !!l.locked,
        sel: l.role === 'token' && ui.selected === l.id,
        main: l.role === 'token' ? () => { if (ui.selected === l.id) { ui.selected = null; view.setSelected(null); placeCard(); } else pickPlaced(l.id); } : null, // (YD29: the tool in hand stays, as on the map)
        eye: () => cmd('layer.update', { id: l.id, hidden: !l.hidden }), remove: () => removeToken(l.id), // (YD24)
        detail: () => layerDetail(l),
      };
    }
    function layerDetail(l) {
      const lr = (k) => { const x = layer(l.id); return x ? x[k] : null; };
      const lsl = (o) => sl({ ...o, key: `${l.id}-${o.k}`, get: () => lr(o.k), set: (v, key) => send(key, 'layer.update', { id: l.id, [o.k]: v }) });
      // (YC35) one Turn for every row: −180° to 180°, 0 its default
      const turn = (step) => sl({ label: 'Turn', key: `${l.id}-rotation`, min: -180, max: 180, step, def: 0, fmt: (v) => `${v}°`, get: () => { const r = lr('rotation'); return r == null ? 0 : ((((r + 180) % 360) + 360) % 360) - 180; }, set: (v, key) => send(key, 'layer.update', { id: l.id, rotation: v }) });
      const tb = tableIn();
      const box = h('div', { class: 'layer-detail' });
      if (l.role === 'overlay') {
        const sel = UI.pick({ 'aria-label': 'Blend mode', onchange: (e) => cmd('layer.update', { id: l.id, blend: e.target.value }) }, ...BLENDS.map(([v, t]) => h('option', { value: v }, t)));
        local(() => { sel.value = lr('blend'); });
        const fill = h('input', { type: 'checkbox', role: 'switch', onchange: (e) => cmd('layer.update', { id: l.id, fill: e.target.checked }) });
        local(() => { fill.checked = !!lr('fill'); });
        const anchor = h('div', { class: 'seg' }, ...[['map', 'Moves with the map', 'map-2'], ['table', 'Fixed to the table', 'device-tv']].map(([v, t, ic]) => h('button', {
          class: 'seg-btn', dataset: { v }, onclick: () => cmd('layer.update', { id: l.id, anchor: v }),
        }, iconEl(ic), h('span', {}, t))));
        local(() => { for (const b of anchor.children) b.classList.toggle('on', b.dataset.v === (lr('anchor') || 'map')); });
        box.append(
          anchor,
          h('label', { class: 'ctl' }, h('span', { class: 'ctl-label' }, 'Blend'), sel),
          lsl({ label: 'Strength', k: 'opacity', min: 0, max: 1, step: 0.01, fmt: pct }),
          lsl({ label: 'Speed', k: 'rate', min: 0.25, max: 2, step: 0.05, def: 1, fmt: (v) => `${round(v, 2)}×` }),
          h('label', { class: 'ctl ctl-toggle' }, h('span', { class: 'ctl-label' }, l.anchor === 'table' ? 'Cover the whole table' : 'Cover the whole map'), fill, h('span', { class: 'switch' })));
        if (!l.fill) box.append(lsl({ label: 'Size', k: 'scale', min: 0.05, max: 1.5, step: 0.01, fmt: pct }), lsl({ label: 'Left', k: 'x', min: -2, max: Math.ceil(tb.w + 2), step: 0.1, fmt: (v) => `${round(v, 1)}″` }), lsl({ label: 'Top', k: 'y', min: -2, max: Math.ceil(tb.h + 2), step: 0.1, fmt: (v) => `${round(v, 1)}″` })); // (YC35: the table's size, not −10 to 60)
      } else if (l.role === 'asset') {
        box.append(
          lsl({ label: 'Size', k: 'w', min: 0.2, max: 24, step: 0.1, fmt: (v) => `${round(v, 1)}″` }),
          turn(5),
          lsl({ label: 'Opacity', k: 'opacity', min: 0.1, max: 1, step: 0.05, def: 1, fmt: pct }),
          sl({ ...assetBrightness, key: l.id + '-dark', get: () => -(lr('dark') || 0), set: (v, key) => send(key, 'layer.update', { id: l.id, dark: -v }) }),
          sl({ ...assetContrast, key: l.id + '-contrast', get: () => lr('contrast') || 0, set: (v, key) => send(key, 'layer.update', { id: l.id, contrast: v }) }),
          sl({ ...assetSaturation, key: l.id + '-saturation', get: () => lr('saturation') || 0, set: (v, key) => send(key, 'layer.update', { id: l.id, saturation: v }) }));
      } else if (l.role === 'token') {
        box.append(
          // (bug hunt GM5, 30 Nov 2026: the third way to size a token snaps it too, as + / − and the size menu do)
          // (YD29) through the named sizes of the ruleset, as + / − step (no 1.5 or 2.5 squares)
          sl({ label: 'Size', key: `${l.id}-size`, min: 0, max: TOKEN_STEPS().length - 1, step: 1, fmt: (i) => sizeName(TOKEN_STEPS()[Math.round(i)] || 1),
            typed: { show: (i) => TOKEN_STEPS()[Math.round(i)] || 1, take: (n) => TOKEN_STEPS().reduce((b, s, i, a) => (Math.abs(s - n) < Math.abs(a[b] - n) ? i : b), 0) }, // (audit 25 Dec 2026: typed in squares; the typed number was the place in the list: 2 became 3 × 3)
            get: () => { const v = lr('size') || 1; const st = TOKEN_STEPS(); return st.reduce((b, x, i) => (Math.abs(x - v) < Math.abs(st[b] - v) ? i : b), 0); },
            set: (i, key) => { const v = TOKEN_STEPS()[Math.round(i)]; const now = layer(l.id) || l; if (v && v !== now.size) send(key, 'layer.update', { id: l.id, size: v, ...snapFor(now, v) }); } }),
          turn(15),
          lsl({ label: 'Opacity', k: 'opacity', min: 0.1, max: 1, step: 0.05, def: 1, fmt: pct }));
      } else {
        const mute = h('input', { type: 'checkbox', role: 'switch', onchange: (e) => cmd('layer.update', { id: l.id, muted: e.target.checked }) });
        local(() => { mute.checked = !!lr('muted'); });
        box.append(lsl({ label: 'Volume', k: 'volume', min: 0, max: 1, step: 0.01, fmt: pct }),
          h('label', { class: 'ctl ctl-toggle' }, h('span', { class: 'ctl-label' }, 'Muted'), mute, h('span', { class: 'switch' })));
      }
      // (YC11) an asset or an overlay goes over or under the others
      if (l.role === 'asset' || l.role === 'overlay') {
        box.append(row(btn('To front', 'stack-front', () => cmd('layer.order', { id: l.id, to: 'front' }), { kind: 'small ly-front' }),
          btn('To back', 'arrow-bar-to-down', () => cmd('layer.order', { id: l.id, to: 'back' }), { kind: 'small ly-back' })));
      }
      return box;
    }
    function kindDetail(its, lights, key) { return fxAllDetail(its.map((it) => it.id), lights, key, local, sl); }
    function fxDetail(f) {
      const fr = (k) => { const x = fxOf(f.id); return x ? x[k] : null; };
      const fsl = (o) => sl({ ...o, key: `${f.id}-${o.k}`, get: () => fr(o.k), set: (v, key) => send(key, 'fx.update', { id: f.id, [o.k]: v }) });
      const box = h('div', { class: 'layer-detail' });
      if (f.kind === 'sound') { box.append(fsl({ label: 'Volume', k: 'vol', min: 0, max: 1, step: 0.01, fmt: pct }), fsl({ ...SND_REACH, k: 'reach' })); return box; } // (Map sounds)
      if (Fixtures.isLight(f)) { // (Beta 3.54: every light: its reach, dim twice the bright)
        box.append(sl({ label: 'Reach', key: `${f.id}-reach`, min: 5, max: 60, step: 5, get: () => fr('bright'), set: (v, key) => send(key, 'fx.lightSet', { id: f.id, bright: v }), fmt: (v) => lightWord(v, v * 2), typed: REACH_TYPED }));
        const fl = h('input', { type: 'checkbox', role: 'switch', onchange: (e) => cmd('fx.update', { id: f.id, flicker: e.target.checked }) });
        local(() => { fl.checked = !!fr('flicker'); });
        box.append(h('label', { class: 'ctl ctl-toggle' }, h('span', { class: 'ctl-label' }, 'Flicker'), fl, h('span', { class: 'switch' })));
      } else {
        if (f.preset === 'turn') box.append(sl({ label: 'Opacity', key: `${f.id}-intensity`, min: 0.1, max: 1, step: 0.05, get: () => Math.min(1, fr('intensity') ?? 1), set: (v, key) => send(key, 'fx.update', { id: f.id, intensity: v }), fmt: pct })); // (review 14 Dec, second walkthrough: Turning parts: Opacity, up to 100 %)
        else box.append(fsl({ label: 'Strength', k: 'intensity', min: 0.1, max: 2, step: 0.05, fmt: pct }));
        if (f.kind === 'emitter') box.append(fsl({ label: 'Size', k: 'r', min: 0.1, max: 6, step: 0.05, fmt: (v) => `${round(v, 2)}″` }));
      }
      return box;
    }
    return h('div', { class: 'stack' }, list); // (Beta 3.68, Glinn: + Token, + Effect and Ambience … off; the rail has them)
  }

  // ---------- grid popover ----------
  // Grid lattice period along its own axes, for the "shift" sliders.
  const period = (g) => (g.type === 'hex-pointy' ? [g.size, g.size * SQ3] : g.type === 'hex-flat' ? [g.size * SQ3, g.size] : [g.size, g.size]);
  function originLocal(g) {
    const a = (g.angle || 0) * D2R;
    return { u: g.ox * Math.cos(a) + g.oy * Math.sin(a), v: -g.ox * Math.sin(a) + g.oy * Math.cos(a) };
  }
  const tableCenterMap = () => { const t = tableIn(); return view.tableToMap(t.w / 2, t.h / 2); };
  // Changes keep the cell in the middle of the table where it is.
  function scaleGrid(newSize, key) {
    const g = grid(); const c = tableCenterMap(); const k = newSize / g.size;
    send(key, 'grid.update', { size: newSize, ox: c.x + (g.ox - c.x) * k, oy: c.y + (g.oy - c.y) * k });
  }
  function rotateGrid(angle, key) {
    const g = grid(); const c = tableCenterMap(); const d = (angle - (g.angle || 0)) * D2R;
    const dx = g.ox - c.x; const dy = g.oy - c.y;
    send(key, 'grid.update', { angle, ox: c.x + dx * Math.cos(d) - dy * Math.sin(d), oy: c.y + dx * Math.sin(d) + dy * Math.cos(d) });
  }
  function shiftGet(axis) { const g = grid(); const o = originLocal(g); const p = period(g)[axis === 'u' ? 0 : 1]; const v = o[axis] / p; return v - Math.floor(v); }
  function shiftSet(axis, f, key) {
    const g = grid(); const o = originLocal(g); const p = period(g)[axis === 'u' ? 0 : 1];
    o[axis] = f * p;
    const a = (g.angle || 0) * D2R;
    send(key, 'grid.update', { ox: o.u * Math.cos(a) - o.v * Math.sin(a), oy: o.u * Math.sin(a) + o.v * Math.cos(a) });
  }
  // (11 Dec 2026, Glinn: "hide parts of the grid. Brush, soft brush, more options for grid visuals. Rework menu", "also
  // add ability to paint grid not only erase"; then "rearrange the menu ... for the workflow", menu B with "Fit at the
  // side, all the way on top") the panel shows what the hand does. Fit, on top of the tools beside it, sets a new map's
  // grid up: Match the print (a drag on the map, again as often as wanted), then Scale to 1 inch; the kind,
  // size, tilt and shifts, and the Look (Glinn: "Put the 'Look' setting into the fit and combine soft and brush"). Brush
  // (with its Softness), Box, Shape and Room paint it off and on: their settings, then By itself. Fit ends with Opacity
  // and the Look row, which opens a card beside the panel (the eight looks, colour, width, over or under)
  let gridSides = null;
  const GRID_LOOKS = [['lines', 'Lines'], ['dashes', 'Dashes'], ['dots', 'Dots'], ['crosses', 'Crosses'], ['shadow', 'Shadow', 'Lines with a dark edge: they read on light and dark ground'], ['bold5', 'Every 5th', () => `Every fifth line bolder: count ${Geom.dist(5 * rules().grid.cell)} at a glance`], ['ink', 'Hand drawn'], ['neon', 'Neon']];
  function gridLookTiles() {
    const wrap = h('div', { class: 'grid-looks' });
    const pics = [];
    for (const [id, label, tip] of GRID_LOOKS) {
      const c = h('canvas', { width: 128, height: 76 });
      pics.push([id, c]);
      wrap.append(h('button', { class: 'tile grid-look', dataset: { v: id }, 'aria-label': label, 'data-tip': (typeof tip === 'function' ? tip() : tip) || null, onclick: () => cmd('grid.update', { look: id }) }, c, h('span', {}, label)));
    }
    let drawn = '';
    bind(() => {
      const g = grid(); const hex = Geom.isHex(g); const plain = (v) => v === 'bold5' || v === 'ink'; const look = hex && plain(g.look) ? 'lines' : g.look || 'lines';
      for (const b of wrap.children) { b.classList.toggle('on', b.dataset.v === look); b.hidden = hex && plain(b.dataset.v); } // (26 Dec 2026: on hexes these two are plain lines)
      // the pictures in the grid's own colour and kind, on a ground it reads on
      const col = g.color === 'auto' || !/^#[0-9a-f]{6}$/i.test(g.color || '') ? '#ffffff' : g.color;
      const key = `${col}|${g.type}`; if (key === drawn) return; drawn = key;
      const lum = parseInt(col.slice(1, 3), 16) * 0.3 + parseInt(col.slice(3, 5), 16) * 0.59 + parseInt(col.slice(5, 7), 16) * 0.11;
      for (const [id, c] of pics) {
        const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0);
        x.fillStyle = lum > 110 ? '#2b2d33' : '#b8b2a4'; x.fillRect(0, 0, 128, 76);
        x.setTransform(2, 0, 0, 2, 0, 0);
        drawGridLook(x, { type: g.type || 'square', size: 15, angle: 0, ox: 4, oy: 3 }, { x: -2, y: -2, w: 68, h: 42 }, { look: id, color: col, alpha: 0.45, width: 1.2, px: 0.5, dev: 2 });
      }
    });
    return wrap;
  }
  function setGridShape(v) {
    if (v !== 'shape') settleArea();
    const other = (ui.gridShape === 'fit') !== (v === 'fit'); // (Fit and the brushes have panels of their own)
    if (other) ui.gridCard = null;
    if (v !== 'fit') ui.gridLastTool = v;
    ui.gridShape = v; view.setRoomPreview(null);
    if (v === 'fit') { ui.fitRest = false; armFit(); } else if (ui.align && ui.align.fit) stopAlign();
    if (other && popId === 'grid') openPop('grid'); else refreshPop();
    updateBrushCursor(); showToolHint(true);
  }
  // Fit in hand: Match the print without closing the panel; a drag on the map matches it, and it stays in hand
  // (1 Jan 2027, Glinn: a drawn map with a picture as its Ground) there the picture is brought onto the grid, not the grid
  // onto the picture: what is drawn stays on its squares
  const groundPic = () => { const d = S.map && S.map.os && S.map.ground; return d && d.kind === 'picture' && !d.missing && d.w > 0 ? d : null; };
  function canMatch() {
    if (S.map && (S.map.bg || groundPic())) return true;
    toast(S.map && S.map.os ? 'Pick a picture first: Draw, Ground' : 'Load a background first.'); return false;
  }
  function armFit() {
    if (!canMatch()) return false;
    if (!(ui.align && ui.align.fit)) { ui.align = { cells: (ui.align && ui.align.cells) || 3, fit: true }; document.body.classList.add('aligning'); renderTopbar(); }
    return true;
  }
  // (YC2) Grid on Fit, step 1 armed: ready to match the print
  function fitGridNow() {
    if (!S || !S.map) return;
    setTool('grid'); setGridShape('fit');
    if (popId !== 'grid') openPop('grid');
  }
  // (YC1) Opacity or the Look changed: the match lets go, so the next drag only looks around; step 1 arms it again
  function restFit() { ui.fitRest = true; if (ui.align && ui.align.fit) stopAlign(); }
  const GRID_COLOUR = (c) => (c === 'auto' ? 'Auto' : /^#[0-9a-f]{6}$/i.test(c || '') ? UI.colourName(c) : 'White');
  // the Look row: the grid as it looks now, and what it is set to; a click opens the card beside the panel
  function gridLookRow() {
    const c = h('canvas', { width: 112, height: 64 });
    const sub = h('small');
    const row = h('button', { class: 'grid-look-row', 'aria-label': 'Look of the grid', dataset: { gridCard: 'look' }, onclick: () => gridShowCard('look') },
      c, h('span', { class: 'grow' }, 'Look', sub), iconEl('chevron-right'));
    let drawn = '';
    bind(() => {
      const g = grid(); const look = g.look || 'lines'; const w = g.width || 1.5;
      row.classList.toggle('open', ui.gridCard === 'look'); row.setAttribute('aria-expanded', String(ui.gridCard === 'look'));
      sub.textContent = `${(GRID_LOOKS.find((x) => x[0] === look) || GRID_LOOKS[0])[1]} · ${GRID_COLOUR(g.color)} · ${round(w, 2)} px`;
      const col = g.color === 'auto' || !/^#[0-9a-f]{6}$/i.test(g.color || '') ? '#ffffff' : g.color;
      const key = `${look}|${col}|${g.type}|${w}`; if (key === drawn) return; drawn = key;
      const lum = parseInt(col.slice(1, 3), 16) * 0.3 + parseInt(col.slice(3, 5), 16) * 0.59 + parseInt(col.slice(5, 7), 16) * 0.11;
      const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0);
      x.fillStyle = lum > 110 ? '#2b2d33' : '#b8b2a4'; x.fillRect(0, 0, 112, 64);
      x.setTransform(2, 0, 0, 2, 0, 0);
      drawGridLook(x, { type: g.type || 'square', size: 15, angle: 0, ox: 4, oy: 3 }, { x: -2, y: -2, w: 60, h: 36 }, { look, color: col, alpha: 0.45, width: 1.2 * w / 1.5, px: 0.5, dev: 2 });
    });
    return row;
  }
  // a painted stroke, a box, a shape or a room, on or off (Alt: the other one)
  const gridModeOf = (e) => ((e && e.altKey) ? (ui.gridMode === 'paint' ? 'erase' : 'paint') : ui.gridMode);
  function gridRings(rings, mode) { return cmd('grid.op', { mode, soft: 0, rings }); } // (a box, a shape, a room: a hard edge)
  function flushGridBrush(d = drag) {
    if (!d || d.kind !== 'gbrush' || !d.buf.length) return;
    const pts = d.buf; d.buf = [];
    cmd('grid.stroke', { id: d.id, mode: d.mode, r: d.r, soft: d.soft, pts, coalesce: d.id });
  }
  const eraseAllGrid = () => undoable('grid.base', { base: 'none' });
  function gridSample(fit) {
    const canvas = h('canvas', { width: 566, height: 220, 'aria-label': 'Grid sample' });
    const image = canvas.getContext('2d');
    const layer = h('canvas', { width: 566, height: 220 });
    const ink = layer.getContext('2d');
    const title = h('b'), detail = h('span');
    const root = h('div', { class: 'os-prev grid-sample' }, canvas, h('div', { class: 'cap' }, title, detail));
    let last = '', source;
    function paint() {
      const g = grid(), z = zoom(), c = tableCenterMap(), p = view.bgPlacement(), el = view.bgNode?.el;
      const ready = !!(p && el && (el.naturalWidth || el.readyState >= 2 || el.width && el.tagName === 'CANVAS'));
      const brush = !fit && ui.gridShape === 'brush';
      const sig = JSON.stringify([g.type, g.size, g.angle, g.ox, g.oy, g.show, g.look, g.opacity, g.color, g.width, p, ready, view.bgTurn(), c, z, ui.gridShape, ui.gridMode, ui.gridSoft, ui.gridIn]);
      if (sig === last && source === el) return;
      last = sig; source = el;
      const large = !fit && !brush;
      root.classList.toggle('tall', large);
      const W = canvas.width, H = large ? 356 : 220;
      if (canvas.height !== H) { canvas.height = H; layer.height = H; }
      const scale = brush ? Math.min(86, 174 / ui.gridIn) : 86;
      const k = Math.max(scale * z, 7 / g.size);
      const r = { x: c.x + (p ? Math.min(3.6 / z, p.w * 0.16) : 0) - W / 2 / k, y: c.y - H / 2 / k, w: W / k, h: H / k };
      image.fillStyle = '#50493e'; image.fillRect(0, 0, W, H);
      if (ready) {
        image.save();
        image.setTransform(k, 0, 0, k, (p.x + p.w / 2 - r.x) * k, (p.y + p.h / 2 - r.y) * k);
        image.rotate(view.bgTurn() * D2R);
        image.drawImage(el, -p.w / 2, -p.h / 2, p.w, p.h);
        image.restore();
      }
      ink.clearRect(0, 0, W, H);
      const auto = g.color === 'auto';
      if (g.show) {
        ink.save(); ink.setTransform(k, 0, 0, k, -r.x * k, -r.y * k);
        drawGridLook(ink, g, r, { look: g.look || 'lines', color: auto ? '#fff' : g.color, alpha: g.opacity, width: g.width || 1, px: 2 / k, dev: k });
        ink.restore();
        if (brush) {
          const radius = scale * ui.gridIn / 2;
          ink.save();
          ink.globalCompositeOperation = ui.gridMode === 'erase' ? 'destination-out' : 'destination-in';
          ink.filter = ui.gridSoft ? 'blur(' + Math.max(0.5, ui.gridSoft * radius * 0.5) + 'px)' : 'none';
          ink.beginPath(); ink.arc(W * 0.62, H * 0.46, radius * (1 - ui.gridSoft * 0.35), 0, 2 * Math.PI); ink.fill(); ink.restore();
        }
        image.save(); if (auto) image.globalCompositeOperation = 'difference';
        image.drawImage(layer, 0, 0); image.restore();
        if (brush) {
          image.save(); image.lineWidth = 2; image.strokeStyle = '#ffcb83'; image.setLineDash([6, 5]);
          image.beginPath(); image.arc(W * 0.62, H * 0.46, scale * ui.gridIn / 2, 0, 2 * Math.PI); image.stroke(); image.restore();
        }
      }
      title.textContent = !g.show ? 'Grid hidden' : fit ? (Geom.isHex(g) ? (Geom.hexFlat(g) ? 'Hex columns' : 'Hex rows') : 'Squares') : (ui.gridMode === 'erase' ? 'Erase' : 'Paint') + ' · ' + ({ brush: 'Brush', rect: 'Box', shape: 'Shape', room: 'Room' }[ui.gridShape]);
      detail.textContent = brush ? round(ui.gridIn, 2) + '″ · ' + pct(ui.gridSoft) + ' soft' : round(g.size * z, 2) + '″ · ' + Geom.dist(rules().grid.cell) + ' per cell';
    }
    bind(paint);
    requestAnimationFrame(() => { if (root.isConnected) paint(); });
    return root;
  }
  function gridFineControl(o) {
    const nudge = (dir) => {
      let v = Math.round(o.get() / o.step) * o.step + dir * o.step;
      v = o.wrap ? (v + 1) % 1 : clamp(v, o.min, o.max);
      o.set(round(v, 5), 'grid-step-' + o.label + '-' + Date.now());
    };
    return h('div', { class: 'grid-fine' }, ib('minus', 'Decrease ' + o.label, () => nudge(-1)), slider(o), ib('plus', 'Increase ' + o.label, () => nudge(1)));
  }
  const gridCardGone = () => { if (popId === 'grid' && ui.gridCard) gridShowCard(null); }; // (its ✕: the card has slid out already)
  function gridShowCard(key) {
    if (popId !== 'grid') return;
    const old = ui.gridCard;
    if (old === key) key = null;
    if (ui.gridShape === 'fit') restFit();
    ui.gridCard = key;
    const finish = () => {
      if (popId !== 'grid' || ui.gridCard !== key) return;
      openPop('grid');
      if (key && UI.keyOpener()) els.pop.querySelector('.grid-dock .os-fly-head button')?.focus({ preventScroll: true });
      if (!key) els.pop.querySelector('[data-grid-card="' + old + '"]')?.focus({ preventScroll: true });
    };
    const card = els.pop.querySelector('.grid-dock .os-fly');
    if (!key && card && !card.classList.contains('out')) {
      card.classList.remove('slide'); card.classList.add('out'); setTimeout(finish, 210);
    } else finish();
  }

  function buildGridPop(o = {}) {
    const SW = ['#ffffff', '#000000', '#e3963e', '#7fd0ff'];
    const fit = ui.gridShape === 'fit';
    if (!o.again) ui.gridCard = null;
    const switchMode = (v) => {
      if (v === 'fit' && !fit) ui.gridLastTool = ui.gridShape;
      if (ui.tool !== 'grid') setTool('grid');
      if ((v === 'fit') === fit) return;
      setGridShape(v === 'fit' ? 'fit' : ui.gridLastTool || 'brush');
      if (UI.keyOpener()) els.pop.querySelector('.grid-modes-rail .open')?.focus({ preventScroll: true });
    };
    const groups = sideTabs([
      { value: 'fit', label: 'Match', icon: 'ruler-2', tip: 'Align the grid with the map' },
      { value: 'paint', label: 'Paint', icon: 'brush', tip: 'Choose where the grid appears' }
    ], () => fit ? 'fit' : 'paint', switchMode, { groups: true, cls: 'grid-modes-rail', again: o.again, label: 'Grid mode' });
    const shapes = fit ? null : sideTabs([
      { value: 'brush', label: 'Brush', icon: 'brush', tip: 'Paint the grid off or on ([ and ] size the brush)' },
      { value: 'rect', label: 'Box', icon: 'square', tip: 'Drag a box (or hold Shift with the brush)' },
      { value: 'shape', label: 'Shape', icon: 'polygon', tip: 'Click its corners; Enter or a double-click ends it' },
      { value: 'room', label: 'Room', icon: 'door', tip: 'Click inside a room: up to its walls and closed doors (needs walls, W)' }],
    () => ui.gridShape, (v) => { if (ui.tool !== 'grid') setTool('grid'); setGridShape(v); }, { second: true, cls: 'g-elements grid-paint-tools', again: false, label: 'Grid tool' });
    const show = toggle({ label: 'Show grid', get: () => grid().show, set: (v) => cmd('grid.update', { show: v }) });
    // the Look card beside the panel
    const sw = h('div', { class: 'swatches' }, ...SW.map((c) => h('button', { class: 'swatch', dataset: { c }, style: { background: c }, 'aria-label': `Grid colour: ${UI.colourName(c)}`, 'data-tip': UI.colourName(c), onclick: () => cmd('grid.update', { color: c }) })), // (UI audit VJ11: a name on hover)
      h('button', { class: 'swatch grid-auto', dataset: { c: 'auto' }, 'aria-label': 'Grid colour: Auto', 'data-tip': 'Auto: light on dark ground, dark on light', onclick: () => cmd('grid.update', { color: 'auto' }) }),
      UI.colour({ 'aria-label': 'Custom grid colour', oninput: (e) => send('grid-color', 'grid.update', { color: e.target.value }) }));
    bind(() => { for (const b of sw.querySelectorAll('.swatch')) b.classList.toggle('on', b.dataset.c === grid().color); const ci = sw.querySelector('input'); if (document.activeElement !== ci && /^#[0-9a-f]{6}$/i.test(grid().color || '')) ci.value = grid().color; });
    let card = ui.gridCard === 'look' ? flyCard('Look', gridCardGone, [
      gridLookTiles(),
      h('div', { class: 'ctl' }, h('span', { class: 'ctl-label' }, 'Colour'), sw),
      slider({ label: 'Line width', def: 1.5, min: 0.5, max: 4, step: 0.25, get: () => grid().width || 1.5, set: (v, k) => send(k, 'grid.update', { width: v }), fmt: (v) => `${round(v, 2)} px` }),
      seg({ label: 'Grid lies', options: [
        { value: 'over', label: 'Over all', tip: 'The grid is drawn over assets and effects' },
        { value: 'under', label: 'Under assets', tip: 'Trees, furniture and painted effects cover the grid lines' }],
      get: () => (grid().under ? 'under' : 'over'), set: (v) => cmd('grid.update', { under: v === 'under' }) })], false) : null;
    const offset = (axis, label) => gridFineControl({ label, min: 0, max: 1, step: 0.005, wrap: true, get: () => shiftGet(axis), set: (v, k) => shiftSet(axis, v, k), fmt: (v) => round(100 * v, 1) + '%' });
    const alignSummary = h('span', { class: 'grid-offset' });
    bind(() => { alignSummary.textContent = round(gridTilt(), 1) + '° · ' + round(shiftGet('u') * 100, 1) + '% / ' + round(shiftGet('v') * 100, 1) + '%'; });
    const alignRow = h('button', { class: 'fold-row grid-align' + (ui.gridCard === 'align' ? ' open' : ''), dataset: { gridCard: 'align' }, 'aria-expanded': String(ui.gridCard === 'align'), onclick: () => gridShowCard('align') },
      iconEl('adjustments-horizontal'), h('span', { class: 'grow' }, 'Alignment'), alignSummary, iconEl('chevron-right'));
    if (fit && ui.gridCard === 'align') {
      const { angle = 0, ox, oy } = grid();
      card = flyCard('Alignment', gridCardGone, [
        // (26 Dec 2026: off the table's edges, whichever way the map was turned; a drawn map lies straight)
        map().os && Math.abs(gridTilt()) < 0.05 ? null : gridFineControl({ label: 'Tilt', min: Geom.isHex(grid()) ? -15 : -45, max: Geom.isHex(grid()) ? 15 : 45, step: 0.1, def: 0, get: () => gridTilt(), set: (v, k) => rotateGrid(round((grid().angle || 0) + v - gridTilt(), 3), k), fmt: (v) => round(v, 1) + '°' }),
        offset('u', 'Shift sideways'), offset('v', 'Shift up / down'),
        btn('Reset alignment', 'arrow-back-up', () => cmd('grid.update', { angle, ox, oy }), { kind: 'small ghost', tip: 'Restore the tilt and position from when you opened Alignment' })
      ]);
    }
    if (card) {
      card.classList.add('grid-dock', 'docked', 'pop-dock', 'grid-card-' + ui.gridCard);
      card.firstElementChild.classList.add('docked');
    }
    gridSides = { els: [groups, shapes, card] };
    const preview = gridSample(fit);
    if (fit) {
      // 1 · Match the print (in hand while Fit is), 2 · Scale to 1 inch
      const step = (n, icon, label, tip, go, on) => {
        const b = h('button', { class: 'tile grid-step', 'data-tip': tip, 'aria-label': label, onclick: go }, h('b', {}, String(n)), iconEl(icon), h('span', {}, label));
        if (on) bind(() => { b.classList.toggle('on', on()); });
        return b;
      };
      const kinds = tiles([
        { id: 'square', label: 'Squares', icon: 'square' },
        { id: 'hex-pointy', label: 'Hex rows', icon: 'hexagon', tip: 'Hexes with a point at the top' },
        { id: 'hex-flat', label: 'Hex columns', icon: 'hexagon', tip: 'Hexes with a flat top' }],
      // (26 Dec 2026: as the hexes stand on the screen: a map turned by a quarter showed columns under "Hex rows")
      () => (Geom.isHex(grid()) ? (Geom.hexFlat(grid()) ? 'hex-flat' : 'hex-pointy') : 'square'), (v) => {
        const angle = map().os ? 0 : grid().angle || 0; const type = v === 'square' || Geom.hexFlat({ type: v, angle }) === (v === 'hex-flat') ? v : v === 'hex-flat' ? 'hex-pointy' : 'hex-flat';
        cmd('grid.update', { type, ...(map().os ? { angle } : {}) });
      });
      kinds.classList.add('pop-tiles', 'n3', 'grid-kinds');
      const flat = kinds.querySelector('[data-v="hex-flat"] .i'); if (flat) flat.classList.add('rot90');
      return h('div', { class: 'stack grid-pop' }, preview, show,
        kinds, // (YC19: the kind first, the match uses it)
        h('div', { class: 'tiles pop-tiles n2 grid-steps' },
          step(1, 'ruler-2', 'Match the print', 'Drag across the grid printed on the map; only the grid changes', () => { if (ui.gridCard) { ui.gridCard = null; openPop('grid'); } ui.fitRest = false; if (ui.align && ui.align.fit) return; armFit(); refreshPop(); }, () => !!(ui.align && ui.align.fit)),
          step(2, 'ruler-measure', 'Scale to 1 inch', 'Scale the map with everything on it so one cell is one inch on the table', oneInch)),
        // (review 14 Dec 2026, Glinn: "we don't need to have this setting. I think it's just confusing": people, cars and
        // pieces have a size of their own) One square is no longer in the panel
        gridFineControl({ label: 'Grid size', min: 0.3, max: 3, step: 0.01, get: () => grid().size * zoom(), set: (v, k) => scaleGrid(v / zoom(), k), fmt: (v) => `${round(v, 2)}″` }),
        slider({ label: 'Opacity', min: 0, max: 1, step: 0.01, get: () => grid().opacity, set: (v, k) => { if (!ui.fitRest) restFit(); send(k, 'grid.update', { opacity: v }); }, fmt: pct }), // (11 Dec 2026, Glinn: Opacity into Fit, with the Look; YC1: and the match lets go)
        alignRow, gridLookRow());
    }
    const modes = tiles([{ id: 'erase', label: 'Erase', icon: 'eraser' }, { id: 'paint', label: 'Paint', icon: 'brush' }], () => ui.gridMode, (v) => { ui.gridMode = v; setTool('grid'); updateBrushCursor(); refreshPop(); });
    modes.classList.add('pop-tiles', 'n2', 'grid-modes');
    const by = (k, label, icon) => {
      const b = h('button', { class: 'chip', dataset: { k }, onclick: () => { const B = { ...(grid().by || {}) }; B[k] = !B[k]; cmd('grid.update', { by: B }); } }, iconEl(icon), label);
      bind(() => { b.classList.toggle('on', !!(grid().by || {})[k]); });
      return b;
    };
    const brushy = () => ui.gridShape === 'brush';
    return h('div', { class: 'stack grid-pop' }, preview, show,
      modes,
      shownIf(brushy, slider({ label: 'Brush size', min: 0.5, max: 8, step: 0.25, get: () => ui.gridIn, set: (v) => { ui.gridIn = v; peekBrush(); refreshPop(); }, fmt: (v) => `${v}″` })),
      shownIf(brushy, slider({ label: 'Softness', min: 0, max: 1, step: 0.05, get: () => ui.gridSoft, set: (v) => { ui.gridSoft = v; updateBrushCursor(); refreshPop(); }, fmt: pct })), // (11 Dec 2026: Soft and Brush are one)
      h('div', { class: 'ctl' }, h('span', { class: 'ctl-label' }, 'No grid on'), h('div', { class: 'chips grid-by' }, by('trees', 'Trees', 'trees'), by('roofs', 'Roofs', 'home'), by('pits', 'Pits', 'arrow-bar-to-down'))),
      gridLookRow(),
      h('div', { class: 'pop-two grid-whole' }, btn('Erase all', 'eraser', eraseAllGrid), btn('Paint all', 'grid-4x4', () => undoable('grid.base', { base: 'all' }))));
  }

  // ---------- sound popover: everything the table hears ----------
  // (Beta 3.61) one screen instead of three tabs: three cards of the same build, Chapter, This map, Fight. Every
  // sound is the same two lines (its name and buttons, its volume); the card that sounds on the table says Playing; the
  // foot names it and mutes everything
  function buildSoundPop() {
    const chNow = () => chapterOfMap(S.editMapId);
    const sound = () => S.sound || {};
    const pick = (purpose, tab) => Drawer.open({ filter: 'sounds', purpose, back: { pop: 'sound', tab } });
    const { volPos: posOf, volAt, volText } = UI; // (the quiet end has the room)
    const vol = (id, v, label, set, def = 0.6) => {
      const out = h('output');
      const inp = h('input', { type: 'range', class: 'snd-vol', min: 0, max: 180, step: 1, value: posOf(v), dataset: { id }, 'aria-label': label });
      const say = (x) => { out.textContent = volText(x); inp.setAttribute('aria-valuetext', volText(x)); };
      inp.addEventListener('input', () => { const x = volAt(Number(inp.value)); say(x); set(x); });
      // YL10: a typed number and a double-click back, as every other slider
      UI.rangeKit(inp, out, { fmt: (n) => volText(volAt(n)), label, typed: { show: (n) => volAt(n) * 100, take: (n) => posOf(clamp(n / 100, 0, 1)) } }); // (YS9)
      inp.say = (x) => { inp.value = posOf(x); say(x); }; // (the volume came from elsewhere)
      say(v);
      const ic = iconEl('volume'); ic.dataset.tip = 'Double click: back to how it came';
      ic.addEventListener('dblclick', (e) => { e.preventDefault(); inp.say(def); set(def); });
      return h('label', { class: 'snd-vol2' }, ic, inp, out);
    };
    const item = (icon, name, o) => h('div', { class: `snd-item ${o.muted ? 'is-muted' : ''}`, dataset: { flash: o.flash || '' } },
      h('div', { class: 'snd-row' }, iconEl(icon), h('span', { class: `ellipsis grow ${o.missing ? 'danger-text' : ''}`, 'data-tip': name }, name + (o.missing ? ' (missing)' : '')), ...(o.acts || [])),
      o.vol);
    const listen = (x) => (x && x.path && !x.missing ? ib('player-play', `Listen to ${x.name}`, (e) => Drawer.togglePreview({ path: x.path }, e.currentTarget), { tip: 'Listen here on the PC' }) : null); // (YL21: the GM's own speaker, a second click stops)
    const add = (label, icon, run, tip) => h('button', { class: 'snd-add', 'data-tip': tip || null, onclick: run }, iconEl(icon), label);
    const card = (id, icon, title) => {
      const sub = h('span', { class: 'sub ellipsis grow' }); const state = h('span', { class: 'snd-state' });
      const body = h('div', { class: 'stack snd-body' });
      const el = h('section', { class: 'snd-card', dataset: { v: id } }, h('header', {}, iconEl(icon), h('b', {}, title), sub, state), body);
      return { el, sub, state, body };
    };
    const C = { chapter: card('chapter', 'music', 'Chapter'), map: card('map', 'photo', 'This map'), fight: card('fight', 'swords', 'Fight') };
    C.table = card('table', 'device-tv', 'On the table'); // (YL4: another map is open: the table's map keeps its mute and volume here)
    // a chapter's track: the ambience, or the fight music
    const track = (ch, kind) => {
      const a = ch[kind]; const cmdName = kind === 'fight' ? 'chapter.fight' : 'chapter.ambience';
      if (!a) return add(kind === 'fight' ? 'Choose fight music' : 'Choose ambience', kind === 'fight' ? 'swords' : 'music', () => pick(kind, kind === 'fight' ? 'combat' : 'chapter'));
      const instead = kind === 'fight' && !!ch.fightMood && !!(S.spotify || {}).linked && Spot.moods().some((m) => m.id === ch.fightMood); // (YL10)
      const hushed = kind === 'ambience' && (sound().chMuted || []).includes(ch.id); // (YL20: silenced for this session)
      return item(kind === 'fight' ? 'swords' : 'music', a.name + (instead ? ' (Spotify plays instead)' : ''), { flash: kind, missing: a.missing, muted: instead || hushed,
        acts: [listen(a), kind === 'ambience' ? ib(hushed ? 'volume-off' : 'volume', hushed ? `Unmute ${a.name}` : `Mute ${a.name}`, () => cmd('chapter.mute', { id: ch.id, on: !hushed })) : null, ib('refresh', 'Choose another', () => pick(kind, kind === 'fight' ? 'combat' : 'chapter')), ib('trash', kind === 'fight' ? 'Remove the fight music' : 'Remove the ambience', () => { const was = (chapters().find((c) => c.id === ch.id) || {})[kind] || a; /* (audit 25 Dec 2026: Undo puts its volume back too: it came back at the default) */ cmd(cmdName, { id: ch.id, path: null }); toast(kind === 'fight' ? 'Fight music removed' : 'Ambience removed', { undo: () => cmd(cmdName, { id: ch.id, path: was.path, volume: was.volume }) }); })], // (UI audit VH5: Undo)
        vol: vol(kind, a.volume, kind === 'fight' ? 'Fight music volume' : 'Ambience volume', (v) => send(kind, cmdName, { id: ch.id, volume: v })) });
    };
    const mapSounds = () => map().layers.filter((l) => l.role === 'audio');
    // YL32: painted crowds and traffic murmur on the table: a row each, with the map's own mute and volume
    const murmurs = () => ['crowd', 'traffic'].filter((k) => (map().fx || []).some((f) => f.kind === 'region' && f.preset === k && !f.hidden && !f.snd)).map((k) => ({ k, name: k === 'crowd' ? 'Crowd' : 'Traffic', ...((map().murmur || {})[k]) }));
    // (Map sounds) the sounds with a place: one mute, one volume; a bar for each shows how loud it is heard now
    const placed = () => (Hearing.any(map()) ? Hearing.sources(map()).map((x) => ({ id: x.id, icon: sndKind(x.what).icon, name: fxLabel(fxOf(x.id) || { kind: 'sound', preset: x.what }), off: x.off })) : []);
    function placedItem() {
      const list = placed(); if (!list.length) return null; const H = map().hear || {};
      const el = item('map-pin', 'Placed sounds', { muted: !!H.muted, acts: [ib(H.muted ? 'volume-off' : 'volume', H.muted ? 'Unmute the placed sounds' : 'Mute the placed sounds', () => cmd('hear.set', { muted: !H.muted }))],
        vol: vol('placed', H.vol ?? 1, 'Volume of the placed sounds', (v) => send('hear-vol', 'hear.set', { vol: v }), 1) });
      const bars = new Map();
      for (const x of list.slice(0, 12)) { const i = h('i'); bars.set(x.id, i); el.append(h('button', { class: `snd-lvl${x.off ? ' off' : ''}`, dataset: { id: x.id }, 'data-tip': 'Show it on the map', onclick: () => { setTool('fx'); selectFx(x.id); if (popId !== 'fx') openPop('fx'); } }, iconEl(x.icon), h('span', { class: 'ellipsis' }, x.name), h('span', { class: 'snd-bar' }, i))); }
      const tick = () => { if (!el.isConnected || !map()) { clearInterval(t); return; } for (const q of sndLevels()) { const i = bars.get(q.id); if (i) i.style.width = `${Math.round(Math.min(1, q.v) * 100)}%`; } };
      const t = setInterval(tick, 250); requestAnimationFrame(tick);
      return el;
    }
    // YL4: the card for the map on the table (only while another map is open and the table is open)
    const tab = () => (S.table.open && sound().table) || null;
    const tableSig = () => { const t = tab(); return t && [t.mapId, t.name, t.sounds.map((l) => [l.id, l.name, l.muted, l.missing]), t.video != null, t.ambience && [t.ambience.name, t.ambience.missing]]; };
    function renderTable() {
      const t = tab();
      C.table.el.hidden = !t;
      if (!t) return;
      C.table.sub.textContent = t.name || '';
      C.table.body.replaceChildren(...[
        ...t.sounds.map((l) => item('music', l.name, { muted: l.muted, missing: l.missing,
          acts: [ib(l.muted ? 'volume-off' : 'volume', l.muted ? `Unmute ${l.name}` : `Mute ${l.name}`, () => cmd('layer.update', { mapId: t.mapId, id: l.id, muted: !l.muted }))],
          vol: vol(`t:${l.id}`, l.volume, `Volume of ${l.name}`, (v) => send(`tsnd-${l.id}`, 'layer.update', { mapId: t.mapId, id: l.id, volume: v })) })),
        t.video != null ? item('movie', 'Video sound', { vol: vol('t:bg', t.video, 'Volume of the video map', (v) => send('tbg-vol', 'bg.update', { mapId: t.mapId, volume: v })) }) : null,
        t.ambience ? item('music', t.ambience.name, { missing: t.ambience.missing, vol: vol('t:amb', t.ambience.volume, 'Ambience volume', (v) => send('tamb', 'chapter.ambience', { id: t.ambience.chapterId, volume: v })) }) : null,
      ].filter(Boolean));
      if (!C.table.body.childNodes.length) C.table.body.append(h('span', { class: 'hint' }, 'No sound'));
    }
    let sig = '';
    const foot = h('span', { class: 'grow hint snd-now' });
    const mute = Hotbar.offer(btn('Mute', 'volume', () => cmd('sound.quiet'), { kind: 'small snd-mute' }), doHot('quiet')); // (YL22: one word and icon, as under the preview)
    bind(() => {
      const ch = chNow(); const spo = S.spotify || {}; const sounds = mapSounds(); const bg = map().bg; const video = !!(bg && bg.kind === 'video');
      const nsig = JSON.stringify([ch && [ch.id, ch.name, ch.ambience && [ch.ambience.name, ch.ambience.missing, ch.ambience.path], ch.fight && [ch.fight.name, ch.fight.missing, ch.fight.path] /* (audit 25 Dec 2026: Listen played the old file when the new one has the same name) */, ch.fightMood], map().id,
        sounds.map((l) => [l.id, l.name, !!l.muted, !!l.missing]), murmurs().map((x) => [x.k, !!x.muted]), placed(), !!(map().hear || {}).muted, video, sound().fightNow, sound().chMuted, spo.linked, (spo.moods || []).map((m) => [m.id, m.name]), tableSig(), !!S.table.open, chapters().length]);
      if (nsig !== sig) {
        sig = nsig;
        renderTable();
        C.chapter.el.hidden = !ch;
        if (!ch) { // YL10: a map outside a chapter says where fight music lives
          const mid = map().id; const can = chapters().length > 0;
          C.fight.body.replaceChildren(h('span', { class: 'hint' }, 'Fight music belongs to a chapter.'),
            ...(can ? [btn('Move to chapter …', 'book-2', (e) => { const r = e.currentTarget.getBoundingClientRect(); moveMapMenu(mid, r.left, r.bottom + 4); }, { kind: 'small' })] : [])); // (audit 25 Dec 2026: without a chapter the word "null" stood here)
        }
        if (ch) {
          C.chapter.sub.textContent = ch.name;
          C.chapter.body.replaceChildren(track(ch, 'ambience'));
          const fm = Spot.fightMoodCtl(ch, cmd);
          const on = !!sound().fightNow;
          C.fight.body.replaceChildren(...[track(ch, 'fight'), fm,
            ch.fight || (ch.fightMood && spo.linked) ? Hotbar.offer(btn(on ? 'Stop the fight music' : 'Play it now', on ? 'player-stop' : 'player-play', () => cmd('sound.fight', { on: !on }),
              { kind: 'wide snd-fightnow', tip: S.table.open ? 'Without starting a fight in Initiative' : 'Plays on the table: open the table first' }), doHot('fight')) : null,
            toggle({ label: 'Fight music starts with Initiative', get: () => S.settings.fightAuto !== false, set: (v) => ts.settings({ fightAuto: v }) })].filter(Boolean));
          C.fight.body.lastChild.dataset.tip = 'For every chapter: the fight music starts and ends with a fight in Initiative'; // (YL10: one label, here and in Settings)
          const now = C.fight.body.querySelector('.snd-fightnow'); if (now && !on && !S.table.open) now.disabled = true; // (YL10: greyed while the table is closed; its tip says why)
        }
        C.map.body.replaceChildren(...[
          ...sounds.map((l) => item('music', l.name, { flash: l.id, muted: l.muted, missing: l.missing,
            acts: [listen(l), ib(l.muted ? 'volume-off' : 'volume', l.muted ? `Unmute ${l.name}` : `Mute ${l.name}`, () => cmd('layer.update', { id: l.id, muted: !l.muted })), ib('trash', `Remove ${l.name}`, () => undoable('layer.remove', { id: l.id }, `${l.name} removed`))],
            vol: vol(l.id, l.volume ?? 0.6, `Volume of ${l.name}`, (v) => send(`snd-${l.id}`, 'layer.update', { id: l.id, volume: v })) })),
          video ? item('movie', 'Video sound', { flash: 'bgsound', vol: vol('bg', bg.volume || 0, 'Volume of the video map', (v) => send('bg-vol', 'bg.update', { volume: v })) }) : null,
          ...murmurs().map((x) => item(x.k === 'crowd' ? 'users-group' : 'car', x.name, { muted: x.muted,
            acts: [ib(x.muted ? 'volume-off' : 'volume', x.muted ? `Unmute ${x.name}` : `Mute ${x.name}`, () => cmd('fx.murmur', { which: x.k, muted: !x.muted }))],
            vol: vol(`mm:${x.k}`, x.vol ?? 1, `Volume of ${x.name}`, (v) => send(`mm-${x.k}`, 'fx.murmur', { which: x.k, volume: v }), 1) })),
          placedItem(),
          add('Add a sound', 'plus', () => pick('mapSound', 'map'), 'A sound that plays while this map is on the table')].filter(Boolean));
      } else {
        // the same sounds: only their volumes follow (not the one being dragged)
        for (const inp of els.pop.querySelectorAll('input.snd-vol')) {
          const id = inp.dataset.id; const l = sounds.find((x) => x.id === id);
          const tl = id.startsWith('t:') && tab(); const tv = tl && (id === 't:bg' ? tl.video : id === 't:amb' ? tl.ambience && tl.ambience.volume : (tl.sounds.find((x) => `t:${x.id}` === id) || {}).volume);
          const v = tl ? tv : id === 'placed' ? (map().hear || {}).vol ?? 1 : id === 'bg' ? (bg && bg.volume) || 0 : id === 'ambience' ? ch && ch.ambience && ch.ambience.volume : id === 'fight' ? ch && ch.fight && ch.fight.volume : id.startsWith('mm:') ? (murmurs().find((x) => `mm:${x.k}` === id) || {}).vol ?? 1 /* (audit 25 Dec 2026: the crowd's and the traffic's stayed after an Undo) */ : l ? l.volume ?? 0.6 : null;
          if (v != null && document.activeElement !== inp) inp.say(Number(v));
        }
      }
      // what sounds on the table right now
      const open = !!S.table.open; const quiet = !!sound().quiet; const here = isLive();
      const fighting = open && !!sound().fighting;
      const own = sounds.filter((l) => !l.hidden);
      const mapOn = open && here && (own.some((l) => !l.muted && !l.missing) || (video && (bg.volume || 0) > 0));
      const chOn = open && here && !own.some((l) => !l.muted && !l.missing) && !!(ch && ch.ambience && !ch.ambience.missing) && !(sound().chMuted || []).includes(ch.id); // (YL19: a muted map sound gives the ambience back; YL20)
      // (YL10: in a fight both the map and the chapter wait; while Spotify plays they are under it)
      const under = !fighting && !!(spo.linked && spo.now && spo.now.playing);
      const murmur = open && here && S.settings.sfxOn !== false ? murmurs().find((x) => !x.muted && (x.vol ?? 1) > 0) : null; // (YL32: a crowd or traffic murmurs)
      const placedOn = open && here && !(map().hear || {}).muted && placed().some((x) => !x.off); // (Map sounds: they go on in a fight and under Spotify)
      const st = { fight: fighting ? 'on' : '', map: placedOn ? 'on' : mapOn || murmur ? (fighting ? 'wait' : under ? 'under' : 'on') : '', chapter: chOn ? (fighting ? 'wait' : under ? 'under' : 'on') : '' };
      for (const k of ['chapter', 'map', 'fight']) {
        const v = st[k] ? (quiet ? 'muted' : st[k]) : '';
        if (C[k].state.dataset.s === v) continue;
        C[k].state.dataset.s = v;
        C[k].el.classList.toggle('live', v === 'on');
        C[k].state.replaceChildren(...(v === 'on' ? [h('i', { class: 'dot' }), 'Playing'] : v === 'wait' ? ['Waits'] : v === 'under' ? ['Under Spotify'] : v === 'muted' ? ['Muted'] : []));
      }
      const name = fighting ? (ch && ch.fight && !(ch.fightMood && spo.linked) ? ch.fight.name : 'Fight music') : mapOn ? (own.find((l) => !l.muted) || { name: 'Video sound' }).name : chOn ? ch.ambience.name : murmur ? murmur.name : placedOn ? 'Placed sounds' : '';
      const t = !open ? 'The table is closed' : quiet ? 'Everything is muted' : name || (here ? 'Nothing is playing' : 'Another map is on the table');
      if (foot.textContent !== t) foot.textContent = t;
      foot.classList.toggle('on', open && !quiet && !!name);
      mute.hidden = !open;
      if (mute.dataset.q !== String(quiet)) { mute.dataset.q = String(quiet); mute.classList.toggle('on', quiet); mute.replaceChildren(iconEl(quiet ? 'volume-off' : 'volume'), quiet ? 'Unmute' : 'Mute'); mute.dataset.tip = quiet ? 'Bring the table\'s sound back' : 'Fade all table sound out, for talk out of the game'; }
    });
    return h('div', { class: 'stack sound-pop' }, C.table.el, C.chapter.el, C.map.el, C.fight.el, popFoot(foot, mute));
  }

  function rgbToHex(rgb) {
    const m = String(rgb).match(/\d+/g);
    if (!m) return rgb;
    return `#${m.slice(0, 3).map((x) => Number(x).toString(16).padStart(2, '0')).join('')}`;
  }

  // =====================================================================
  // Roster (maps of the chapter) and chapter menu
  // =====================================================================
  let rosterSig = '';
  let rosterEdit = null;
  let rosterPics = null; // (YB5) the tiles' pictures from the last drawing, by map and picture
  function renderRoster(force) {
    const r = els.roster;
    if (!S || !S.campaign) { r.innerHTML = ''; return; }
    const ch = viewChapter();
    const sig = JSON.stringify([S.campaign.name, chapters().map((c) => [c.id, c.name, c.maps.map((m) => [m.id, m.name, m.bgPath, m.bgKind, m.missing, (m.snaps || []).map((x) => x.name)])]),
      ch && ch.id, S.editMapId, S.table.liveMapId, ui.rosterCollapsed, S.table.blackout, chapters().map((c) => c.maps.map((m) => m.floor && [m.floor.stack, m.floor.i, m.floor.n])), !!S.floorBusy]);
    if (!force && sig === rosterSig) return;
    rosterSig = sig;
    // 4.0.1: the strip is drawn again (a map opened, sent to the table …): it keeps where it was scrolled to
    const was = r.querySelector('.roster-strip');
    const keep = was && ch && was.dataset.ch === ch.id ? was.scrollLeft : 0;
    // (audit YB5) opening, sending or blacking out only changes marks: the tiles keep their pictures, no fade from blank
    rosterPics = new Map([...r.querySelectorAll('.map-tile[data-pic] .tile-thumb > .thumb')].map((x) => [x.closest('.map-tile').dataset.pic, x]));
    r.innerHTML = '';
    r.classList.toggle('collapsed', ui.rosterCollapsed);

    const chapterBtn = h('button', { class: 'chapter-btn', 'data-tip': 'Switch or edit chapters', 'data-tip-side': 'top', onclick: (e) => chapterMenu(e.currentTarget) },
      h('span', { class: 'chapter-camp' }, S.campaign.name),
      h('span', { class: 'chapter-name' }, ch ? ch.name : 'No chapter', iconEl('chevron-up')));
    // (audit YA9) a map tile dropped on the chapter button: the chapters open, the picked one takes it as its last map
    chapterBtn.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('application/x-ts-map') && chapters().length > 1) { e.preventDefault(); chapterBtn.classList.add('drop-ok'); } });
    chapterBtn.addEventListener('dragleave', () => chapterBtn.classList.remove('drop-ok'));
    chapterBtn.addEventListener('drop', (e) => {
      const mid = e.dataTransfer.getData('application/x-ts-map');
      chapterBtn.classList.remove('drop-ok');
      if (!mid) return;
      e.preventDefault(); e.stopPropagation();
      const b = chapterBtn.getBoundingClientRect();
      moveMapMenu(mid, b.left, b.top - 8, true);
    });
    const strip = h('div', { class: 'roster-strip', role: 'list' });
    if (ch) {
      { let k = 0; ch.maps.forEach((m, i) => { if (floorShown(m, ch)) strip.append(mapTile(m, i, ch, k++)); }); } // (k: its number among the tiles shown, for Alt + number) // (Floors, first try: a stack is one tile, its active floor's)
      const add = h('button', {
        class: 'map-tile add-tile', 'data-tip': 'Add a map to this chapter (or drop picture files here)', 'data-tip-side': 'top',
        onclick: (e) => addMapMenu(e.currentTarget, ch.id),
      }, h('span', { class: 'tile-thumb' }, iconEl('plus')), h('span', { class: 'tile-name' }, 'Add map'));
      add.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); add.classList.add('drop-ok'); } });
      add.addEventListener('dragleave', () => add.classList.remove('drop-ok'));
      add.addEventListener('drop', async (e) => {
        if (![...e.dataTransfer.types].includes('Files')) return;
        e.preventDefault(); e.stopPropagation();
        add.classList.remove('drop-ok');
        const files = [...e.dataTransfer.files].map((f) => ts.pathForFile(f)).filter((p) => p && /\.(png|jpe?g|webp|gif|avif|webm|mp4|m4v|mov|dd2vtt|uvtt|df2vtt)$/i.test(p));
        if (!files.length) { toast('Drop picture or video files to add them as maps.'); return; }
        const left = e.dataTransfer.files.length - files.length; // (before the wait: the drop's list is empty after it)
        const r = await ts.library('import', { files, cat: 'maps' });
        if (!r || !r.ok) { toast((r && r.error) || 'The files could not be added.', { kind: 'error' }); return; }
        if (r.lost) toast(r.lost, { kind: 'error' });
        if (left) toast(`${left === 1 ? '1 file was' : `${left} files were`} left out: only pictures and videos can be maps`, { kind: 'error' });
        await UI.withLoader(`Adding ${r.items.length === 1 ? 'the map' : `${r.items.length} maps`} …`, async () => { for (const it of r.items) await cmd('map.add', { chapterId: ch.id, path: it.path }); }, 600);
        toast(`${r.items.length === 1 ? r.items[0].name : `${r.items.length} maps`} added${r.copied ? ' (copied into the library)' : ''}`);
      });
      strip.append(add);
    }
    const collapse = h('button', {
      class: 'icon-btn roster-toggle', 'aria-label': ui.rosterCollapsed ? 'Show map thumbnails' : 'Hide map thumbnails',
      'data-tip': ui.rosterCollapsed ? 'Show thumbnails' : 'Hide thumbnails', 'data-key': 'Tab', 'data-tip-side': 'top',
      onclick: toggleRoster,
    }, iconEl(ui.rosterCollapsed ? 'chevron-up' : 'chevron-down'));
    r.append(chapterBtn, strip, collapse);
    floorCol();
    if (Hot && Hot.seat) Hot.seat(); // (the hotbar fixed in this strip: back into it, at its end)
    // Prototype 23: the mouse wheel over the maps scrolls them sideways
    strip.addEventListener('wheel', (e) => {
      if (strip.scrollWidth <= strip.clientWidth + 1 || e.ctrlKey) return;
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!d) return;
      e.preventDefault(); e.stopPropagation();
      strip.scrollBy({ left: d * (e.deltaMode === 1 ? 40 : 1.4), behavior: 'smooth' });
    }, { passive: false });
    if (ch) strip.dataset.ch = ch.id;
    strip.scrollLeft = keep;
    // a map opened from elsewhere (Alt + number, the hotbar …) slides into view if it is outside
    if (rosterEdit !== S.editMapId) {
      rosterEdit = S.editMapId;
      const cur = strip.querySelector('.map-tile.is-edit');
      if (cur) {
        const a = strip.getBoundingClientRect(); const b = cur.getBoundingClientRect();
        if (b.left < a.left) strip.scrollLeft -= a.left - b.left + 24;
        else if (b.right > a.right) strip.scrollLeft += b.right - a.right + 24;
      }
    }
  }
  function toggleRoster() {
    ui.rosterCollapsed = !ui.rosterCollapsed;
    try { localStorage.setItem('rosterCollapsed', ui.rosterCollapsed ? '1' : '0'); } catch {}
    renderRoster(true);
  }

  // Beta 3.22: Add map → a picture from the library, or an Oldschool map drawn on the grid
  function addMapMenu(anchor, chapterId) {
    const r = anchor ? anchor.getBoundingClientRect() : { left: innerWidth / 2 - 100, top: innerHeight / 2, bottom: innerHeight / 2 };
    const items = [
      { icon: 'photo', label: 'From the library', action: () => Drawer.open({ filter: 'maps', purpose: 'newMap', chapterId }) },
      { icon: 'pencil', label: 'Drawn map (draw it)', action: () => newOldschool(chapterId) },
    ];
    openMenu(r.left, r.top, items, { above: r, stays: true }); // (YC33: 8 px above its button, measured)
  }
  async function newOldschool(chapterId) {
    const res = await cmd('map.add', { chapterId, oldschool: true });
    if (!res || !res.ok) return;
    // main opens the new map; its state comes a moment later
    for (let i = 0; i < 40 && !(S.map && S.map.id === res.id); i++) await new Promise((ok) => setTimeout(ok, 50));
    if (ui.os) Object.assign(ui.os, { gTab: false, fx: null, tex: false, tool: 'room' }); // (YH2: a new drawn map opens on Terrain with Box in hand)
    setTool('oldschool');
    openPop('oldschool');
  }
  // ---- Floors, first try (14 Dec 2026): a stack of maps is one tile; the control at the right end of the map row ----
  function floorShown(m, ch) {
    if (!m.floor) return true;
    const mates = ch.maps.filter((x) => x.floor && x.floor.stack === m.floor.stack);
    const act = mates.find((x) => x.id === S.editMapId) || mates.find((x) => x.id === S.table.liveMapId) || mates.reduce((a, b) => (b.floor.i < a.floor.i ? b : a)); // (none open or on the table: the bottom floor; the top one is mostly hole)
    return act.id === m.id;
  }
  // (Floors, 16 Dec 2026: the floor stack) a move between floors on this screen: the floor left is a still of the screen,
  // the floor you go to is live; the stack moves all of them about the table's middle, as on the TV (FloorBelow.Stack)
  let floorSeen = 0;
  function floorOrigin() { const c = view.cam; return `${Math.round(c.tx + (view.W * c.s) / 2)}px ${Math.round(c.ty + (view.H * c.s) / 2)}px`; }
  let floorRunG = null; // (the move that runs; a newer one takes over)
  // the open map's holes: open while floors lie under it (during a move: the floors it will have)
  const floorHoled = () => (floorRunG ? floorRunG.holed : below.on);
  // while a move between floors runs the map takes no pointer or wheel (its rects are scaled) and the token card is away
  const floorEat = (e) => { if (!floorRunG) return; e.preventDefault(); e.stopPropagation(); };
  function floorStill(on) {
    document.body.classList.toggle('fl-moving', on);
    for (const k of ['pointerdown', 'pointerup', 'click', 'dblclick', 'contextmenu', 'wheel', 'mousedown']) {
      if (on) els.viewport.addEventListener(k, floorEat, { capture: true, passive: false }); else els.viewport.removeEventListener(k, floorEat, { capture: true });
    }
  }
  async function floorZoom(mv, left, leftMap, toV) {
    const up = mv.dir !== 'down';
    const run = { holed: up || below.floors.length > (mv.distance || 1) };
    floorRunG = run; const mine = () => floorRunG === run;
    floorStill(true); // (no click, wheel or token card on the map while it is scaled; the "On the table" frame, measured on the screen, is away and fades back at the end)
    floorAdjust(false, true);
    below.camera(view.cam, floorOrigin());
    FloorBelow.hole(view, run.holed);
    const waiting = view.whenReady(3000);
    await below.move({ up, from: mv.from, to: mv.to, left, leftMap, look: mv.look || {}, live: els.live, after: els.live,
      mv, screen: 'gm', wait: () => waiting, ready: () => FloorBelow.riseReady(view) });
    if (!mine()) return;
    floorRunG = null; FloorBelow.hole(view, below.on);
    floorStill(false); if (mv.clock) window.ts.cmd("floor.done", { clock: mv.clock, screen: "gm" });
    placeFrame(); placeCard();
  }
  // (Floors) this floor alone moved or sized (the Map tool, its wheel, its sliders): the floor below at full size and
  // sharp, under this map's picture at half strength, to line them up; the stack's look again 0.7 s after the hand is off
  // (16 Dec 2026: no longer for as long as the Map or Grid tool is in hand: the GM screen then looked nothing like the TV)
  let flAdjust = false; let flAdjustT = 0;
  function floorAdjust(on, now = false) {
    clearTimeout(flAdjustT);
    if (on) { if (!flAdjust) { flAdjust = true; floorAlign(); } return; }
    if (!flAdjust) return;
    if (now) { flAdjust = false; floorAlign(); return; }
    flAdjustT = setTimeout(() => { flAdjust = false; floorAlign(); }, 700);
  }
  function floorAlign() {
    if (!els.live || typeof below === 'undefined' || !below) return;
    const on = flAdjust && below.on && !floorRunG;
    els.live.classList.toggle('fl-align', on);
    below.align(on);
  }
  function editFloor() { for (const c of chapters()) for (const m of c.maps) if (m.id === S.editMapId) return m.floor || null; return null; }
  // (16 Dec 2026, Glinn: the floor buttons stand in a column left of the table preview, in the grey of the other panels; on a map
  // without floors only the button for the card, which adds the first floor. The map row has none)
  function floorSet(side) {
    if (flCard) requestAnimationFrame(() => placeFloorCard()); // (the row folded or was built anew: the card stays by its button)
    return h('button', { class: 'fl-set', 'aria-label': 'Floors', 'data-tip': 'Floors', 'data-tip-side': side, 'aria-expanded': flCard ? 'true' : 'false', onclick: (e) => floorCard(e.currentTarget) }, iconEl('stairs')); // (audit MENU-2: one icon for Floors)
  }
  function floorCol() {
    if (!els.tctl) return;
    const old = $('.fl-col', els.tctl);
    if (!S || !S.editMapId) { if (old) old.remove(); return; }
    const f = editFloor();
    if (!f) { const col = h('div', { class: 'fl-ctl fl-col' }, floorSet('left'), travelSet()); if (old) old.replaceWith(col); else els.tctl.append(col); return; }
    const go = (dir) => floorGo(dir);
    const up = h('button', { class: 'fl-arrow up', 'aria-label': 'Floor up', 'data-tip': 'Floor up', 'data-key': 'PgUp', 'data-tip-side': 'left', disabled: f.i >= f.n - 1 ? '' : null, onclick: () => go('up') }, iconEl('chevron-up'));
    const down = h('button', { class: 'fl-arrow down', 'aria-label': 'Floor down', 'data-tip': 'Floor down', 'data-key': 'PgDn', 'data-tip-side': 'left', disabled: f.i <= 0 ? '' : null, onclick: () => go('down') }, iconEl('chevron-down'));
    const open = map();
    const num = h('span', { class: `fl-num${S.editMapId === S.table.liveMapId ? ' live' : ''}`, 'data-tip': open ? open.name : null, 'data-tip-side': 'left' }, h('b', null, String(f.i + 1)), h('small', null, `of ${f.n}`)); // (live: the floor the table shows, in the badge's colour)
    const busy = S.floorBusy ? ' busy' : ''; // (batch 2: a move runs; a press now waits for its end)
    if (busy) for (const b of [up, down]) b.setAttribute('aria-busy', 'true');
    const col = h('div', { class: `fl-ctl fl-col on${busy}` }, up, num, down, floorSet('left'), travelSet());
    if (old) old.replaceWith(col); else els.tctl.append(col);
  }
  // (Floors) up or down a floor: the arrows, PageUp / PageDown, the search and the Hotbar (the card stays)
  function floorGo(dir) { const f = editFloor(); if (!f || (dir === 'up' ? f.i >= f.n - 1 : f.i <= 0)) return null; return floorCmd({ dir }); }
  const floorCmd = (p) => cmd('floor.go', p).then((r) => (r && r.noParty ? sentNote(r) : r)); // (audit FLOOR-18: no party tokens on the floor the table went to)
  // (17 Dec 2026, Glinn's mock-up: "in the app's panel style") Floors and Travel: a panel at the top beside their buttons
  // (its icon and title, Reset, ?, ✕), what it holds as tiles right in it; a click on a tile opens that tile's card beside
  // it, at the top. Both stay through clicks, right-clicks and drags on the map; only their ✕ (or their button) closes them
  function placeTopCard(card, sel) {
    if (!card) return false;
    const anchor = document.querySelector(`.fl-ctl ${sel}`); if (!anchor) return false;
    anchor.setAttribute('aria-expanded', 'true');
    const col = anchor.closest('.fl-ctl') || anchor;
    const a = col.getBoundingClientRect(); const st = els.stage.getBoundingClientRect();
    if (!a.width || !st.width) return false; // (17 Dec 2026, Glinn: "it cannot move all the way to the left": a button not laid out yet)
    card.style.right = `${Math.max(8, st.right - a.left + 8)}px`; card.style.top = `${Math.max(8, a.top - st.top)}px`; card.style.bottom = '';
    return true;
  }
  function placeSide(side, card) {
    if (!side || !card || !card.isConnected) return;
    const st = els.stage.getBoundingClientRect(); const c = card.getBoundingClientRect();
    side.style.right = `${Math.max(8, st.right - c.left + 8)}px`; side.style.top = `${Math.max(8, c.top - st.top)}px`;
  }
  const tpHead = (icon, title, reset, close) => h('div', { class: 'pop-head tp-head' }, iconEl(icon), h('span', { class: 'pop-title' }, title), reset, UI.helpTip(title), close);
  const tpSide = (title, close, ...kids) => h('div', { class: 'fl-card tp-side', role: 'region', 'aria-label': title },
    h('div', { class: 'os-fly-head' }, h('b', { class: 'ellipsis' }, title), h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', 'data-key': 'Esc', onclick: close }, iconEl('x'))), ...kids.filter(Boolean));
  const tpSec = (icon, title, n) => h('div', { class: 'tp-sec' }, iconEl(icon), h('b', null, title), h('span', { class: 'om-n' }, String(n)));

  let flCard = null; let flSide = null;
  function closeFloorCard() {
    if (!flCard) return false;
    flCard.watch?.disconnect(); flCard.remove(); flCard = null; if (flSide) { flSide.remove(); flSide = null; } ui.flSel = null;
    for (const b of document.querySelectorAll('.fl-set[aria-expanded="true"]')) b.setAttribute('aria-expanded', 'false');
    return true;
  }
  function dockFloor() {
    if (!flSide || !flCard?.isConnected) return;
    const st = els.stage.getBoundingClientRect(), c = flCard.getBoundingClientRect();
    flSide.style.right = Math.max(8, st.right - c.left - 1) + 'px';
    flSide.style.top = Math.max(8, c.bottom - st.top - flSide.offsetHeight) + 'px';
  }
  function placeFloorCard() { if (placeTopCard(flCard, '.fl-set')) dockFloor(); }
  function floorCard() {
    if (closeFloorCard()) return;
    closeTravelCard();
    const look = () => (editFloor() || {}).look || { dim: 0.24, blur: 1, move: 2 };
    // a slider in the hand: this screen shows it at once, the TV by a light message, the command (saved) once, on change
    const slide = (k) => (v, key) => {
      const L = { ...look(), [k]: v };
      if (below.on) below.look(L);
      if (/-(typed|reset)$/.test(String(key || ''))) { cmd('floor.look', { [k]: v }); return; }
      send(`fl-${k}`, 'floor.look', { [k]: v, live: true });
      const T = slide.T || (slide.T = {}); clearTimeout(T[k]); T[k] = setTimeout(() => cmd('floor.look', { [k]: v }), 350); // (audit FLOOR-14: one timer per slider)
    };
    const ref = []; const bindF = (fn) => { ref.push(fn); fn(); };
    const close = h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', 'data-key': 'Esc', onclick: () => closeFloorCard() }, iconEl('x'));
    // (audit P4/P5, 17 Dec 2026) the header's Reset is the panel's own: the look of the floor below and the zoom back to
    // the defaults. Taking a floor out of its stack is in its card and its right-click menu
    const flReset = h('button', { class: 'icon-btn fl-reset-all', 'aria-label': 'Reset', 'data-tip': 'Reset', onclick: () => cmd('floor.look', { reset: true }) }, iconEl('restore'));
    // (15 Dec 2026, Glinn: "give me a slider in the options where I can adjust the zoom in and out speed. That way we can set it to instant")
    const zoom = UI.slider(bindF, { label: 'Duration', min: 0.5, max: 6, step: 0.5, def: 2, get: () => (Number.isFinite(look().move) ? look().move : 3), set: slide('move'), fmt: (v) => (v > 0 ? `${v} s` : 'Instant') });
    // (audit FLOOR-5) the floor below looks the same from every floor of the stack: its sliders here, folded (complexity by choice)
    const lowerBody = h('div', { class: 'fl-lower' },
      UI.slider(bindF, { label: 'Darkness', min: 0, max: 0.6, step: 0.01, def: 0.24, get: () => look().dim, set: slide('dim'), fmt: (v) => `${Math.round(v * 100)}%` }),
      UI.slider(bindF, { label: 'Blur', min: 0, max: 6, step: 0.1, def: 1, get: () => look().blur, set: slide('blur'), fmt: (v) => `${Math.round(v * 10) / 10}px` }));
    const tiles = h('div', { class: 'fx-onmap fl-tiles', role: 'list', 'aria-label': 'Floors' });
    const time = h('span', { class: 'fl-time' });
    const lookBox = h('button', { class: 'fold-row fl-settings', onclick: () => {
      ui.flSel = null; card.depth = !card.depth; card.refresh();
    } }, iconEl('adjustments-horizontal'), h('span', { class: 'grow fold-label' }, 'Transition & depth'), time, iconEl('chevron-left'));
    const card = h('div', { class: 'fl-card tp-card fl-levels', role: 'dialog', 'aria-label': 'Floors' },
      tpHead('stairs', 'Floors', flReset, close), h('div', { class: 'tp-body' }, tiles, lookBox));
    const style = () => look().move === 0 ? 'instant' : look().style || 'ascend';
    const modes = seg({ bind: bindF, label: 'Transition', cls: 'fl-modes', options: [
      { label: 'Ascend', value: 'ascend' }, { label: 'Fade', value: 'fade' }, { label: 'Instant', value: 'instant' }],
      get: style, set: (v) => cmd('floor.look', { style: v, move: look().move || 2 }) });
    const amount = (k, label, def) => UI.slider(bindF, { label, min: 0, max: 1, step: 0.01, def, get: () => look()[k] ?? def,
      set: slide(k), fmt: (v) => Math.round(v * 100) + '%' });
    const lift = amount('lift', 'Drop height', 0.4);
    const colours = [['#648397', 'Mist'], ['#526598', 'Moonlight'], ['#79618f', 'Amethyst'], ['#537861', 'Moss'],
      ['#bd985c', 'Sandstone'], ['#b26546', 'Embers'], ['#adb6bf', 'Ash']].map(([hex, label]) => ({ hex, label }));
    const palette = colorSwatches(() => look().air || '#648397', (air, key) => {
      if (!key) { cmd('floor.look', { air, tint: look().tint || 0.06 }); return; }
      slide('air')(air, key);
    }, 'Atmospheric tint', colours, bindF);
    lowerBody.append(amount('desat', 'Desaturation', 0.16), amount('shadow', 'Edge shadow', 0.55),
      palette, amount('tint', 'Tint strength', 0.06));
    bindF(() => { zoom.style.display = style() === 'instant' ? 'none' : ''; lift.style.display = style() === 'ascend' ? '' : 'none';
      if (flSide) requestAnimationFrame(dockFloor); });
    card.controls = h('div', { class: 'fl-look' }, modes, zoom, lift,
      h('div', { class: 'tp-sec' }, iconEl('stairs'), h('b', {}, 'Floors below')), lowerBody);
    let details = '';
    const add = (dir) => () => structural('floor.add', { dir }); // (a toast with Undo; the table stays where it is)
    let sig = '';
    const paint = () => {
      const m0 = map(); const f0 = editFloor();
      const list = (f0 ? stackOf(m0) : [m0]).filter(Boolean).sort((a, b) => ((b.floor && b.floor.i) || 0) - ((a.floor && a.floor.i) || 0)); // (the top floor first)
      if (ui.flSel && !list.some((m) => m.id === ui.flSel && m.floor)) ui.flSel = null;
      const s = JSON.stringify([list.map((m) => [m.id, m.name, m.bgPath, m.drawn, m.floor && m.floor.i, m.floor && m.floor.n]), S.editMapId, S.table.liveMapId]);
      if (s !== sig) {
        sig = s;

        const tile = (m) => {
          const f = m.floor; const i = f ? f.i : 0; const open = m.id === S.editMapId;
          const ty = m.id === S.table.liveMapId ? 'On the table' : !f ? '' : i === f.n - 1 ? 'Top floor' : i === 0 ? 'Bottom floor' : '';
          const pic = h('span', { class: 'om-pic fl-thumb' }, m.bgPath ? Thumbs.img(m.bgPath, m.bgKind, m.drawn ? (window.ts.fileUrl ? window.ts.fileUrl(m.bgPath) : UI.pathToUrl(m.bgPath)) : null) : iconEl(m.drawn ? 'pencil' : 'map-2'),
            h('span', { class: `om-count${open ? ' open' : ''}` }, open ? `${i + 1} · open` : String(i + 1)));
          // (Glinn: "a double click goes to that floor") one click: its card beside (audit FLOOR-20: a click picks, no toggle;
          // Enter goes there); right-click: its menu (MENU-24); drag onto another tile: the floor moves there (D4, Glinn 17 Dec)
          const goTo = () => { card.depth = false; ui.flSel = f ? m.id : null; if (m.id !== S.editMapId && f) floorCmd({ to: m.id }); card.refresh(); };
          const el = h('div', { class: 'om-t fl-t' + (open ? ' editing' : '') + (m.id === S.table.liveMapId ? ' showing' : ''), role: 'listitem', draggable: f ? 'true' : 'false', dataset: { id: m.id },
            ondragstart: (e) => { e.dataTransfer.setData('text/x-ts-floor', m.id); e.dataTransfer.effectAllowed = 'move'; },
            ondragover: (e) => { if (f && e.dataTransfer.types.includes('text/x-ts-floor')) { e.preventDefault(); el.classList.add('drop'); } },
            ondragleave: () => el.classList.remove('drop'),
            ondrop: (e) => { el.classList.remove('drop'); const id = e.dataTransfer.getData('text/x-ts-floor'); if (f && id && id !== m.id) { e.preventDefault(); structural('floor.move', { id, to: m.id }); } },
            oncontextmenu: (e) => { e.preventDefault(); if (f) floorMenu(m, e.clientX, e.clientY, list); } },
            h('button', { class: 'om-main', 'aria-label': m.name, 'data-tip': f ? 'Its card · double-click: go there' : null,
              onclick: () => { if (!f) return; card.depth = false; ui.flSel = m.id; card.refresh(); }, ondblclick: goTo,
              onkeydown: (e) => { if (e.key === 'Enter' && f) { e.preventDefault(); goTo(); } } },
            pic, h('span', { class: 'fl-desc' }, h('b', { class: 'om-nm ellipsis' }, m.name),
                h('span', { class: 'om-ty' }, ty || (list[list.indexOf(m) + 1] ? `Above ${list[list.indexOf(m) + 1].name}` : ''))), f ? iconEl('chevron-left') : null));
          return el;
        };
        tiles.replaceChildren(
          h('button', { class: 'om-t om-add fl-add-wide', 'aria-label': 'Add a floor above', 'data-tip': 'A new empty floor above', onclick: add('above') }, iconEl('arrow-bar-to-up'), h('span', {}, 'Add above')),
          ...list.map(tile),
          h('button', { class: 'om-t om-add fl-add-wide', 'aria-label': 'Add a floor below', 'data-tip': 'A new empty floor below', onclick: add('below') }, iconEl('arrow-bar-to-down'), h('span', {}, 'Add below')));
        const active = tiles.querySelector('.editing');
        if (active) requestAnimationFrame(() => { if (active.isConnected) active.scrollIntoView({ block: 'nearest' }); });
      }
      if (!f0) card.depth = false;
      const key = JSON.stringify([s, ui.flSel, card.depth]);
      if (details !== key) {
        details = key;
        for (const row of tiles.querySelectorAll('.fl-t')) {
          const selected = row.dataset.id === ui.flSel;
          row.classList.toggle('sel', selected);
          row.querySelector('button').setAttribute('aria-expanded', String(selected));
        }
        lookBox.classList.toggle('open', !!card.depth);
        lookBox.setAttribute('aria-expanded', String(!!card.depth));
        floorSide(card);
      }
      const duration = look().move ?? 3;
      time.textContent = style() === 'instant' ? 'Instant' : (style() === 'fade' ? 'Fade' : 'Ascend') + ' · ' + duration + ' s';
      lookBox.hidden = !f0; flReset.disabled = !f0; // (audit FLOOR-8: no stack, nothing to set; Reset greyed, not gone)
    };
    flCard = card; card.stack = editFloor() ? editFloor().stack : null; card.mapId = S.editMapId;
    card.refresh = () => {
      const f = editFloor();
      const same = card.stack ? !!f && f.stack === card.stack : S.editMapId === card.mapId || (!!f && stackOf(map()).some((x) => x.id === card.mapId)); // (a map that became a stack stays in the card)
      if (!same) { closeFloorCard(); return; }
      card.stack = f ? f.stack : null; card.mapId = S.editMapId;
      paint();
      for (const fn of ref) fn();
      if (flSide && flSide.refs) for (const fn of flSide.refs) fn();
    };
    card.refresh();
    if (!flCard) return;
    els.stage.append(card); card.watch = new ResizeObserver(dockFloor); card.watch.observe(card);
    placeFloorCard();
  }
  // (audit MENU-24, FLOOR-6) a floor's right-click menu: the same as its card
  const floorRename = async (m) => { const n = await askText('Rename this floor', m.name); if (n) cmd('map.rename', { id: m.id, name: n }); };
  const floorDelete = async (m) => { if (await deleteOk([m.id], m.name)) structural('map.remove', { id: m.id }); };
  function floorMenu(m, x, y, list) {
    const k = list.findIndex((q) => q.id === m.id); // (the top floor first)
    openMenu(x, y, [{ header: m.name },
      { icon: 'player-play', label: 'Go there', disabled: m.id === S.editMapId, action: () => { if (m.id !== S.editMapId) floorCmd({ to: m.id }); } },
      { icon: 'pencil', label: 'Rename', action: () => floorRename(m) },
      { icon: 'arrow-up', label: 'Move up', disabled: k <= 0, action: () => structural('floor.move', { id: m.id, dir: 'up' }) },
      { icon: 'arrow-down', label: 'Move down', disabled: k >= list.length - 1, action: () => structural('floor.move', { id: m.id, dir: 'down' }) },
      { icon: 'unlink', label: 'Take out', tip: 'It becomes a map of its own', action: () => structural('floor.out', { id: m.id }) },
      '-',
      { icon: 'trash', label: 'Delete', danger: true, action: () => floorDelete(m) }], { stays: true }); // (audit 25 Dec 2026: no Del beside it: that key never deletes a floor)
  }
  // a floor's card beside: what can be done with this floor (the look of the floor below is the panel's, the same on every floor)
  function floorSide(card) {
    const m = ui.flSel ? (stackOf(map()) || []).find((x) => x.id === ui.flSel) : null;
    if (!m && !card.depth) { if (flSide) { flSide.remove(); flSide = null; } return; }
    const shut = () => { card.depth = false; ui.flSel = null; card.refresh(); };
    const el = card.depth ? tpSide('Transition & depth', shut, card.controls) : tpSide(m.name, shut,
      h('div', { class: 'fl-window' }, m.bgPath ? Thumbs.img(m.bgPath, m.bgKind, m.drawn ? (window.ts.fileUrl ? window.ts.fileUrl(m.bgPath) : UI.pathToUrl(m.bgPath)) : null) : iconEl(m.drawn ? 'pencil' : 'map-2')),
      // (16 Dec 2026, Glinn: "we definitely need it there") this floor out of the stack, or gone; the same as its right-click menu
      h('div', { class: 'fl-out-btns tp-tools' },
        h('button', { class: 'btn', disabled: m.id === S.editMapId, onclick: () => { if (m.id !== S.editMapId) floorCmd({ to: m.id }); } }, iconEl('player-play'), 'Go there'),
        h('button', { class: 'btn', onclick: () => floorRename(m) }, iconEl('pencil'), 'Rename'),
        h('button', { class: 'btn', 'data-tip': 'It becomes a map of its own', onclick: () => structural('floor.out', { id: m.id }) }, iconEl('unlink'), 'Take out'),
        h('button', { class: 'btn danger', 'data-tip': 'Delete this floor', onclick: () => floorDelete(m) }, iconEl('trash'), 'Delete')));
    el.refs = [];
    if (flSide) flSide.replaceWith(el); else els.stage.append(el);
    el.classList.add('fl-detail');
    flSide = el; dockFloor(); requestAnimationFrame(dockFloor);
  }

  // ---- Travel maps (16 Dec 2026, Glinn's mock-up and decisions; travel.js) ----
  // The button under Floors opens its panel the same way: Go / Halt, the way the party goes, the speed a round in the
  // campaign's unit, the travel assets. In a fight the rounds of the turn order move the ground instead (mapstate round.next)
  const travelOf = () => { const m = map(); return (m && m.travel) || null; };
  const travelFight = () => !!(S && S.init && S.init.running && S.init.mapId === S.editMapId);
  function travelSet() {
    if (trCard) requestAnimationFrame(() => placeTravelCard());
    const tr = travelOf();
    return h('button', { class: `tr-set${tr && tr.go ? ' going' : ''}`, 'aria-label': 'Travel', 'data-tip': 'Travel', 'data-tip-side': 'left', 'aria-expanded': trCard ? 'true' : 'false', onclick: () => travelCard() }, iconEl('route'));
  }
  function routeFit() {
    const b = view.bgBox(), t = view.trv;
    if (!b || !t) return;
    const r = els.viewport.getBoundingClientRect();
    const p = lastPointer && lastPointer.x >= r.left && lastPointer.x <= r.right && lastPointer.y >= r.top && lastPointer.y <= r.bottom
      ? lastPointer : { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    const q = view.toMap(p.x, p.y);
    const origin = [b.x - t.s[0], b.y - t.s[1]].map((o, i) => {
      const len = i ? b.h : b.w;
      return o + ((i === t.ax || t.cross) ? clamp(Math.floor(((i ? q.y : q.x) - o) / len), -2, 2) * len : 0);
    });
    const a = view.mapToPx(...origin);
    view.fitRect({ ...a, w: b.w * view.ppi * view.v.zoom, h: b.h * view.ppi * view.v.zoom });
  }
  function partyPoint() {
    const m = map(), marker = m.fx.find((f) => f.preset === 'party' && !f.hidden);
    const l = m.layers.find((a) => a.role === 'asset' && a.goes && !a.hidden) || m.layers.find((a) => a.role === 'token' && Travel.rides(a) && !a.hidden);
    return marker ? view.fxPos(marker) : l ? shownAt(l) : null;
  }
  function findParty() {
    const q = partyPoint(); if (!q) { view.fit(); return; }
    const p = view.mapToScreen(q.x, q.y), r = els.viewport.getBoundingClientRect();
    view.panBy(r.left + r.width / 2 - p.x, r.top + r.height / 2 - p.y);
  }
  function endRoute(restore = true) {
    if (!route) return;
    const old = route; route = null;
    spawnCancel?.(); closeTravelCard(); old.observer.disconnect(); old.bar.remove();
    view.routeEdit = false; view.routePick = null; view.trvSig = ''; view.editCache = null;
    document.body.classList.remove('route-edit');
    document.body.classList.toggle('route-locked', !!map()?.travel?.on);
    view.travelTick(); view.setWide(wideFor(ui.tool)); view.renderHandles(); view.renderGizmo(); view.redrawSoon();
    if (restore) { if (old.cam.auto) view.fit(); else view.setCamera(old.cam); }
  }
  async function editRoute(button) {
    if (route) { endRoute(); return; }
    const id = map().id;
    if (button.dataset.busy) return;
    button.dataset.busy = '1'; button.disabled = true;
    const ready = () => { delete button.dataset.busy; button.disabled = false; button.textContent = 'Halt & edit'; };
    const tr = travelOf();
    if (tr?.go || tr?.fight) await travelSend({ go: false, fight: false });
    for (let i = 0; i < 100 && map()?.id === id && Travel.moving(travelOf()); i++) {
      button.textContent = 'Settling…'; await new Promise((resolve) => setTimeout(resolve, 50));
    }
    if (map()?.id !== id || route || !button.isConnected || Travel.moving(travelOf()) || travelOf()?.fight || travelOf()?.go) { ready(); if (trCard) trCard.refresh(); return; }
    closeTravelCard();
    if (['fog', 'walls', 'map'].includes(ui.tool)) { closePop(); setTool('select'); }
    const action = (name, fn) => h('button', { class: 'btn', onclick: fn }, name);
    const bar = h('div', { class: 'route-bar' }, h('strong', {}, 'Edit route'),
      h('span', { class: 'route-help' }, 'Scenery repeats · Riders stay unique'),
      action('Fit tile', routeFit), action('Find party', findParty), action('TV frame', () => view.fit()), action('Done', () => endRoute()));
    route = { id, bar, cam: { ...view.cam } };
    document.body.classList.add('route-edit', 'route-locked');
    els.stage.append(bar);
    const place = () => bar.style.setProperty('--route-bottom', (Math.min(els.viewport.getBoundingClientRect().bottom, document.querySelector('.hotbar:not([hidden]):not(.moved):not(.docked)')?.getBoundingClientRect().top || Infinity) - els.stage.getBoundingClientRect().top - 10) + 'px');
    place(); route.observer = new ResizeObserver(place); route.observer.observe(els.viewport);
    view.routeEdit = true; view.trvSig = ''; view.travelTick(); view.setWide(true); view.renderHandles(); view.redrawSoon();
  }
  function routeLight(m, pt) {
    if (!view?.editPaused() || !m) return Fixtures.under(m, pt);
    const f = Fixtures.under({ ...m, fx: view.editEffects() }, pt);
    return f ? fxOf(f.id) : null;
  }
  let trCard = null; let trSide = null; let trPick = false; let trSideSig = '';
  let trPaint = null; // (18 Dec 2026: 'paint' or 'erase' while the area where things spawn is painted on the map)
  function closeTravelCard() {
    if (!trCard) return false;
    spawnCancel?.();
    trCard.dropTip(); trCard.watch?.disconnect(); trCard.remove(); trCard = null; if (trSide) { trSide.remove(); trSide = null; } trPick = false; ui.trOpen = null; trSideSig = '';
    trPaint = null; els.stage.classList.remove('tr-painting'); if (view && view.spawnShow) { view.spawnShow = false; view.redrawSoon(); }
    if (view && view.trHover) view.trHover(null);
    for (const b of document.querySelectorAll('.tr-set[aria-expanded="true"]')) b.setAttribute('aria-expanded', 'false');
    return true;
  }
  function placeTravelCard() {
    if (!placeTopCard(trCard, '.tr-set')) return;
    const p = trCard.getBoundingClientRect(), b = document.querySelector('#cmdk .ck-bar')?.getBoundingClientRect(), st = els.stage.getBoundingClientRect();
    const top = Math.max(p.top - st.top, b && b.right > p.left - 138 && b.left < p.right ? b.bottom - st.top + 6 : 0);
    trCard.style.top = top + 'px'; trCard.style.maxHeight = (st.height - top - 9) + 'px'; placeTrSide(trCard);
  }
  // (18 Dec 2026, Glinn's mock-up, its third tab) terrain that spawns in. One more asset for its list: its width from
  // its picture, 256 px a square, as the Assets brush has it
  function spawnAdd(it) {
    return new Promise((res) => {
      const mapId = S.editMapId; const img = new Image(); const go = (nw) => cmd('travel.spawn', { mapId, on: true, add: { path: it.path, w: nw ? clamp(Math.round((nw / 256) * 4) / 4, 0.25, 12) : 3 } }).then(res);
      img.onload = () => go(img.naturalWidth); img.onerror = () => go(0); img.src = it.url || UI.pathToUrl(it.path);
    });
  }
  // the area where they may appear, painted on the map: cells of the map picture's box (half a square each, bigger on a
  // very big picture), a bit each. The working copy: the map's, or an empty one that fits the picture
  function spawnMaskOf() {
    const m = map(); const geo = view && view.spawnGeo ? view.spawnGeo() : null; if (!m || !geo || !geo.box) return null;
    const g = grid().size || 1; const sw = geo.box.w / g; const sh = geo.box.h / g; const cell = Math.max(0.5, Math.max(sw, sh) / Travel.MASK_MAX);
    const w = Math.max(1, Math.min(Travel.MASK_MAX, Math.ceil(sw / cell))); const hh = Math.max(1, Math.min(Travel.MASK_MAX, Math.ceil(sh / cell)));
    const cur = m.spawn && m.spawn.mask; const bits = cur && cur.w === w && cur.h === hh ? Travel.maskBits(cur) : new Uint8Array(Math.ceil((w * hh) / 8));
    if (cur && (cur.w !== w || cur.h !== hh)) {
      const src = Travel.maskBits(cur);
      for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
        const j = Math.floor((y + 0.5) * cur.h / hh) * cur.w + Math.floor((x + 0.5) * cur.w / w);
        const i = y * w + x;
        if (src[j >> 3] & (1 << (j & 7))) bits[i >> 3] |= 1 << (i & 7);
      }
    }
    return { w, h: hh, bits, geo, cell: sw / w };
  }
  function spawnDab(M, pt, erase) {
    const b = M.geo.box; let u = (pt.x + M.geo.P[0] - b.x) / b.w; let v = (pt.y + M.geo.P[1] - b.y) / b.h;
    if (M.geo.rep[0]) u -= Math.floor(u); if (M.geo.rep[1]) v -= Math.floor(v);
    const R = trSizes[erase ? 'erase' : 'paint'] / (2 * M.cell); const cx = u * M.w; const cy = v * M.h; let hit = false;
    for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++) for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
      if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 > R * R) continue;
      let xx = x; let yy = y;
      if (M.geo.rep[0]) xx = ((xx % M.w) + M.w) % M.w; else if (xx < 0 || xx >= M.w) continue;
      if (M.geo.rep[1]) yy = ((yy % M.h) + M.h) % M.h; else if (yy < 0 || yy >= M.h) continue;
      const i = yy * M.w + xx; const was = M.bits[i >> 3] & (1 << (i & 7));
      if (erase ? was : !was) { M.bits[i >> 3] ^= 1 << (i & 7); hit = true; }
    }
    return hit;
  }
  // one stroke: from the press to the release, sent a dozen times a second at the most
  // A drag marks a rectangle or a freehand region. Rasterise into the existing travel mask.
  function trRegion(e, mode) {
    const M = spawnMaskOf(); if (!M) return;
    const id = map().id, pts = [[e.clientX, e.clientY]], b = M.geo.box;
    const mask = h('canvas', { width: innerWidth, height: innerHeight, class: 'tr-outline' });
    const x = mask.getContext('2d'); document.body.append(mask);
    let ring = [];
    function move(ev) {
      if (ev.pointerId !== e.pointerId) return;
      const a = ev.clientX, d = ev.clientY, [u, v] = pts[0];
      if (mode === 'box') ring = [[u, v], [a, v], [a, d], [u, d]];
      else {
        if (Math.hypot(a - pts.at(-1)[0], d - pts.at(-1)[1]) < 2) return;
        pts.push([a, d]); ring = pts;
      }
      x.clearRect(0, 0, mask.width, mask.height); x.beginPath();
      for (const q of ring) x.lineTo(...q); x.closePath(); x.fillStyle = '#ed9b352e'; x.fill('evenodd');
      x.lineWidth = 1.5; x.strokeStyle = '#f5aa4c'; x.setLineDash([6, 3]); x.stroke();
    }
    function finish(ev) {
      if (ev.pointerId !== e.pointerId) return;
      spawnCancel = null;
      window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', finish, true); window.removeEventListener('pointercancel', finish, true);
      mask.remove();
      if (ev.type !== 'pointerup' || map()?.id !== id || trPaint !== mode || !trCard) return;
      move(ev); if (ring.length < 3) return;
      const poly = new Path2D();
      const low = [Infinity, Infinity], high = [-Infinity, -Infinity];
      for (const [x, y] of ring) {
        const p = view.toMap(x, y);
        const uv = [(p.x + M.geo.P[0] - b.x) / b.w, (p.y + M.geo.P[1] - b.y) / b.h];
        for (let i = 0; i < 2; i++) { low[i] = Math.min(low[i], uv[i]); high[i] = Math.max(high[i], uv[i]); }
        poly.lineTo(uv[0] * M.w, uv[1] * M.h);
      }
      poly.closePath();
      const ctx = h('canvas', { width: M.w, height: M.h }).getContext('2d');
      const reps = (i) => {
        if (!M.geo.rep[i]) return [0];
        const start = -Math.floor(high[i]), end = -Math.floor(low[i]);
        return Array.from({ length: Math.min(7, 1 + end - start) }, (_, n) => start + n);
      };
      for (const dx of reps(0)) for (const dy of reps(1)) {
        ctx.setTransform(1, 0, 0, 1, dx * M.w, dy * M.h);
        ctx.fillStyle = '#fff'; ctx.fill(poly, 'evenodd');
      }
      const pixels = ctx.getImageData(0, 0, M.w, M.h).data;
      for (let i = 0; i < M.w * M.h; i++) if (pixels[4 * i + 3] > 100) {
        if (e.altKey) M.bits[i >> 3] &= ~(1 << (i & 7)); else M.bits[i >> 3] |= 1 << (i & 7);
      }
      cmd('travel.spawn', { mapId: id, mask: Travel.maskPack(M.w, M.h, M.bits), area: 'paint' });
    }
    spawnCancel = () => finish({ pointerId: e.pointerId, type: 'pointercancel' });
    window.addEventListener('pointermove', move, true); window.addEventListener('pointerup', finish, true); window.addEventListener('pointercancel', finish, true);
  }

  function spawnStroke(pt, pointerId) {
    const M = spawnMaskOf(); if (!M) return;
    const mapId = map().id;
    const erase = trPaint === 'erase'; const g = grid().size || 1; let prev = pt; let dirty = spawnDab(M, pt, erase); let last = 0; let timer = 0;
    const strokeKey = 'spawn-stroke-' + performance.now();
    const flush = () => { timer = 0; if (map()?.id !== mapId || !dirty) return; dirty = false; last = performance.now(); cmd('travel.spawn', { mapId, mask: Travel.maskPack(M.w, M.h, M.bits), area: 'paint', coalesce: strokeKey, held: true, stepLabel: 'Paint spawn area' }); };
    const soon = () => { if (!timer) timer = setTimeout(flush, Math.max(0, 80 - (performance.now() - last))); };
    soon();
    const move = (ev) => {
      if (ev.pointerId !== pointerId) return;
      const q = view.toMap(ev.clientX, ev.clientY); const n = Math.max(1, Math.ceil(Math.hypot(q.x - prev.x, q.y - prev.y) / (Math.min(0.75, trSizes[erase ? 'erase' : 'paint'] / 4) * g))); // (no gaps in a quick stroke)
      for (let i = 1; i <= n; i++) if (spawnDab(M, { x: prev.x + ((q.x - prev.x) * i) / n, y: prev.y + ((q.y - prev.y) * i) / n }, erase)) dirty = true;
      prev = q; if (dirty) soon();
    };
    const up = (ev) => { if (ev && ev.pointerId !== pointerId) return; spawnCancel = null; window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true); if (timer) { clearTimeout(timer); timer = 0; } flush(); };
    spawnCancel = up;
    window.addEventListener('pointermove', move, true); window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', up, true);
  }
  // (18 Dec 2026, Glinn picked "A · Strips": "when we open the menu, we have our options. And then when you click on
  // it, the options for that feature pop out, and we can set it. When we don't need it anymore, it goes back") The
  // Travel card does not grow: a strip for each feature and each travel asset (its name, what it is set to, its
  // switch). A click puts its settings out beside the card, one at a time (ui.trOpen: 'fly', 'spawn', or 'asset' with
  // ui.trSel); the cross, Esc or a second click puts them back. A new feature gets a strip, never a longer list
  const MOTION_W = Travel.MOTION_LABEL; // (audit TRAVEL-30: one list, in travel.js)
  const GLOW_W = ['Blue', 'Violet', 'Green', 'Gold', 'Ember']; // (the glow's five colours, Travel.GLOW_COLOURS)
  const trAboard = (m, a) => m.layers.filter((t) => t.role === 'token' && t.ride === a.id && Travel.rides(t)).length;
  const trSwitch = (cls, label, set) => {
    const input = h('input', { type: 'checkbox', role: 'switch', class: cls, 'aria-label': label }); input.addEventListener('change', () => set(input.checked));
    const el = h('label', { class: 'ctl-toggle tr-sw' }, input, h('span', { class: 'switch' })); el.input = input; return el;
  };
  // a strip: its lead (an icon or a picture), its name and what it is set to, its switch if it has one, its chevron
  function trStrip(o) {
    const nm = h('span', { class: 'nm ellipsis' }, o.name); const st = h('span', { class: 'st ellipsis' });
    const main = h('button', { class: 'tr-strip-main', 'aria-expanded': 'false', 'data-tip': o.tip || null, onclick: o.open }, o.lead, o.two ? h('span', { class: 'tr-strip-tx' }, nm, st) : nm, o.two ? null : st);
    const el = h('div', { class: `tr-strip${o.cls ? ` ${o.cls}` : ''}${o.sw ? ' has-sw' : ''}${o.extra ? ' has-x' : ''}`, role: o.role || null }, main, o.sw || null, ...(o.extra || []), iconEl(o.chev || 'chevron-left', 'chev'));
    el.main = main; el.sw = o.sw || null;
    el.set = (open, on, text) => { el.classList.toggle('open', !!open); el.classList.toggle('is-on', !!on); main.setAttribute('aria-expanded', String(!!open)); if (st.textContent !== text) st.textContent = text; };
    return el;
  }
  // a part inside the settings: a strip of its own (what it is set to, its switch), its settings below it while it is
  // open (o.open; o.toggle); o.dim: its settings stand back while it is off
  function trPart(o) {
    const strip = trStrip({ name: o.name, lead: iconEl(o.icon), sw: o.sw || null, chev: o.open ? 'chevron-up' : 'chevron-down', open: o.toggle, cls: o.cls });
    o.bind(() => strip.set(o.open, o.on ? o.on() : false, o.state ? o.state() : ''));
    const body = o.open ? h('div', { class: `tr-part-body${o.bodyCls ? ` ${o.bodyCls}` : ''}` }, ...o.body().filter(Boolean)) : null;
    if (body && o.dim) o.bind(() => body.classList.toggle('off', !!o.dim()));
    return h('div', { class: `tr-part${o.open ? ' open' : ''}`, dataset: { k: o.key } }, strip, body);
  }
  const trPopHead = (lead, title, sw, close) => h('div', { class: 'os-fly-head tr-pop-head' }, lead, h('b', { class: 'ellipsis' }, title), sw || null,
    h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', 'data-key': 'Esc', onclick: close }, iconEl('x')));
  // the travel assets: a strip each (its picture, its name, how it moves, what it leaves, who is aboard; the eye). One
  // click: its settings beside the card and the asset marked on the map; hover: it is outlined there; right-click:
  // Duplicate, Not a travel asset, Remove; dragged onto the map: a copy there. Add: the next asset clicked on the map
  const trAssetSum = (m, a, cell, U) => {
    const land = Travel.LAND.has(a.tmo); const air = Travel.AIR.has(a.tmo); const n = trAboard(m, a);
    return [`${a.tmo ? MOTION_W[a.tmo] : 'Still'}${a.tmo && a.tmoOff ? ' (paused)' : ''}`, a.tmo && (a.wake ?? 0.5) > 0 ? (land ? 'dust' : air ? 'trail' : 'wake') : '', a.glow ? 'glow' : '',
      a.own > 0 ? `own ${Math.round(a.own * cell)} ${U.unit}` : '', n ? `${n} aboard` : ''].filter(Boolean).join(' · ');
  };
  function travelTiles(card, box, sec) {
    const m = map(); const list = m ? m.layers.filter((l) => l.role === 'asset' && l.goes) : [];
    if (ui.trOpen === 'asset' && !list.some((l) => l.id === ui.trSel)) ui.trOpen = null;
    const U = Geom.unit(); const cell = U.cell || 5;
    const sig = JSON.stringify([list.map((a) => [a.id, a.name, a.url, a.hidden]), trPick]);
    if (box.dataset.sig !== sig) {
      box.dataset.sig = sig;
      sec.replaceChildren(tpSec('sailboat', 'Travel assets', list.length));
      const strip = (a) => {
        const t = trStrip({ name: a.name || 'Asset', two: true, cls: `tr-t${a.hidden ? ' off' : ''}`, role: 'listitem', tip: 'Its settings · drag onto the map: a copy',
          lead: h('span', { class: 'tr-th' }, h('img', { src: a.url, alt: '', draggable: 'false' })), open: () => { if (!t.dataset.dragged) travelTileClick(a); },
          extra: [h('button', { class: 'tr-eye', 'aria-label': a.hidden ? 'Show to players' : 'Hide from players', 'data-tip': a.hidden ? 'Hidden' : 'Seen', onclick: () => cmd('layer.update', { id: a.id, hidden: !a.hidden }) }, iconEl(a.hidden ? 'eye-off' : 'eye'))] });
        t.dataset.id = a.id;
        t.addEventListener('mouseenter', () => { if (view && view.trHover) view.trHover(a.id); });
        t.addEventListener('mouseleave', () => { if (view && view.trHover) view.trHover(null); });
        t.addEventListener('contextmenu', (e) => { e.preventDefault(); UI.openMenu(e.clientX, e.clientY, [
          { icon: 'copy', label: 'Duplicate', action: () => travelCopy(a) },
          { icon: 'sailboat', label: 'Not a travel asset', action: () => travelGoes(a, false) }, '-',
          { icon: 'trash', label: 'Remove', danger: true, action: () => undoable('layer.remove', { id: a.id }) }]); });
        travelTileDrag(t, a);
        return t;
      };
      const add = h('button', { class: `tr-strip tr-add${trPick ? ' picking' : ''}`, 'aria-label': 'Add a travel asset', 'data-tip': trPick ? 'Click an asset on the map' : 'A boat or cart from the map', onclick: () => { trPick = !trPick; card.refresh(); } }, iconEl(trPick ? 'pointer' : 'plus'), h('span', {}, trPick ? 'Click an asset' : 'Add'));
      box.replaceChildren(...list.map(strip), add);
    }
    for (const t of box.querySelectorAll('.tr-t')) { const a = list.find((x) => x.id === t.dataset.id); if (a) t.set(ui.trOpen === 'asset' && a.id === ui.trSel, true, trAssetSum(m, a, cell, U)); }
    travelSide(card);
  }
  function travelTileClick(a) {
    if (ui.trOpen === 'asset' && ui.trSel === a.id) ui.trOpen = null; // (again: its settings go back)
    else { ui.trSel = a.id; ui.trOpen = 'asset'; if (view && view.trHover) view.trHover(a.id); } // (audit MENU-8: marked on the map; the tool in hand stays)
    if (trCard) trCard.refresh();
  }
  async function travelCopy(a, at) {
    const r = await cmd('layer.duplicate', { id: a.id, dx: at ? 0 : grid().size, dy: 0 });
    if (!r || !r.selected) return;
    if (at) await cmd('layer.update', { id: r.selected, x: at.x, y: at.y }); // (where it was let go: on the table as it is now)
    ui.trSel = r.selected; if (ui.tool !== 'asset') setTool('asset'); selectAsset(r.selected);
    if (trCard) trCard.refresh();
  }
  // a tile dragged onto the map: a copy of its asset there
  function travelTileDrag(t, a) {
    t.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('.tr-eye, .tr-sw')) return;
      const x0 = e.clientX; const y0 = e.clientY; let ghost = null;
      const move = (ev) => {
        if (!ghost && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        if (!ghost) { ghost = h('img', { class: 'tr-ghost', src: a.url, alt: '', draggable: 'false' }); document.body.append(ghost); t.classList.add('dragging'); }
        ghost.style.left = `${ev.clientX}px`; ghost.style.top = `${ev.clientY}px`;
      };
      const up = (ev) => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
        if (!ghost) return;
        ghost.remove(); t.classList.remove('dragging'); t.dataset.dragged = '1'; setTimeout(() => { delete t.dataset.dragged; }, 0);
        const over = document.elementFromPoint(ev.clientX, ev.clientY);
        if (!view || !over || !els.viewport.contains(over) || over.closest('.fl-card')) return;
        travelCopy(a, view.toMap(ev.clientX, ev.clientY));
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    });
  }
  // The settings of what is open, beside the card and level with its strip: Flying high, Spawning, or a travel asset.
  // Built anew only when their make-up changes (a slider in the hand stays); else their controls read the map again
  function placeTrSide(card) {
    if (!trSide || !card || !card.isConnected) return;
    const st = els.stage.getBoundingClientRect(); const c = card.getBoundingClientRect();
    trSide.style.right = Math.max(8, st.right - c.left - 1) + 'px';
    const rail = card.querySelector('.tr-spawn-tools:not([hidden])');
    const limit = Math.max(120, Math.min(c.bottom, st.bottom - 8) - c.top - (rail ? 213 : 193));
    trSide.style.maxHeight = limit + 'px';
    trSide.style.top = Math.max(8, c.bottom - st.top - trSide.offsetHeight) + 'px';
  }
  function travelSide(card) {
    const m = map(); let open = ui.trOpen || null;
    const sel = open === 'asset' && m ? m.layers.find((l) => l.id === ui.trSel && l.role === 'asset' && l.goes) : null;
    if (open === 'asset' && !sel) { ui.trOpen = null; open = null; }
    const inline = card.querySelector('.tr-inline');
    if (open !== 'asset' && inline.childElementCount) inline.replaceChildren();
    if (!open || !m) { if (trSide) { trSide.remove(); trSide = null; } trSideSig = ''; return; }
    const cell = Geom.unit().cell || 5; const sp = m.spawn || Travel.SPAWN;
    const sig = open === 'asset' ? JSON.stringify(['asset', sel.id, sel.name, sel.url, sel.tmo || '', sel.own > 0, ui.trPart === 'riders' ? m.layers.filter((t) => t.role === 'token').map((t) => [t.id, t.name, t.ride, t.goes]) : null, cell, ui.trPart || '', !!(ui.trFine || sel.wox || sel.woy)])
      : open === 'grade' ? JSON.stringify([m.id, open, ui.trGradePath, sp.list.map((a) => a.path)]) : open;
    if (trSide && sig === trSideSig) { for (const fn of trSide.refs) fn(); placeTrSide(card); return; }
    const same = !!trSide && trSide.dataset.k === open; const top = same ? trSide.scrollTop : 0; // (the same settings made anew: where they were scrolled to, and no coming in again)
    trSideSig = sig;
    const refs = []; const bindF = (fn) => { refs.push(fn); fn(); };
    const shut = () => { if (open === 'asset' && ui.trPart) ui.trPart = null; else ui.trOpen = null; card.refresh(); };
    const el = open === 'fly' ? travelFlyPop(bindF, shut) : open === 'grade' || open === 'spread' ? travelGradeCard(bindF, shut, card, open === 'spread') : travelAssetPop(sel, bindF, shut, card);
    el.classList.add('tr-side'); if (same) el.classList.add('still'); el.dataset.k = open; el.refs = refs;
    if (trSide) trSide.replaceWith(el); else els.stage.append(el);
    if (open === 'asset') {
      const body = el.querySelector('.tr-pop-body'), buttons = el.querySelector('.tr-tools'), detail = body.querySelector('.tr-part-body');
      inline.replaceChildren(body, buttons);
      for (const bar of body.querySelectorAll('.tr-strip .chev')) bar.style.transform = 'rotate(90deg)';
      if (detail) {
        const group = detail.parentElement;
        el.querySelector('.os-fly-head b').textContent = group.querySelector('.nm').textContent;
        el.append(detail);
      } else el.hidden = true;
    }
    trSide = el; el.scrollTop = top;
    placeTrSide(card); requestAnimationFrame(() => placeTrSide(card));
  }
  // (18 Dec 2026, Glinn's mock-up) Flying high: the map seen from far above (sky-gl.js). Ground: the map's own picture,
  // or a land the app draws (Glinn: "a small selection of landmasses / biomes": one of each, a button for another land)
  function travelFlyPop(bindF, shut) {
    const skyOf = () => { const m = map(); return (m && m.sky) || Travel.SKY; };
    const skySet = (patch) => cmd('travel.sky', patch);
    const pct = (v) => `${Math.round(v * 100)}%`;
    const sw = trSwitch('tr-sky-on', 'Flying high', (on) => skySet({ on })); bindF(() => { sw.input.checked = !!skyOf().on; });
    const chip = (key, label) => { const b = h('button', { class: 'chip', onclick: () => skySet({ [key]: !skyOf()[key] }) }, label); bindF(() => { const on = !!skyOf()[key]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); return b; };
    const pick = (key, label, list) => h('div', { class: 'ctl' }, h('span', { class: 'ctl-label' }, label), h('div', { class: 'chips', role: 'radiogroup', 'aria-label': label }, ...list.map(([v, name]) => {
      const b = h('button', { class: 'chip', role: 'radio', dataset: { v: String(v) }, onclick: () => skySet({ [key]: v }) }, name);
      bindF(() => { const on = skyOf()[key] === v; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }); return b; })));
    const land = h('div', { class: 'tr-sky-land' },
      pick('land', 'Land', Travel.SKY_LANDS), pick('biome', 'Biome', Travel.SKY_BIOMES),
      h('button', { class: 'btn small ghost tr-sky-new', onclick: () => skySet({ seed: (skyOf().seed || 0) + 1 }) }, iconEl('refresh'), 'Another land'));
    const body = h('div', { class: 'tr-pop-body tr-sky-box' },
      UI.slider(bindF, { label: 'Height', min: 0, max: 1, step: 0.01, def: Travel.SKY.h, get: () => skyOf().h, set: (v) => skySet({ h: v }), fmt: pct }),
      UI.slider(bindF, { label: 'Clouds', min: 0, max: 1, step: 0.01, def: Travel.SKY.cover, get: () => skyOf().cover, set: (v) => skySet({ cover: v }), fmt: (v) => (v > 0.005 ? pct(v) : 'None') }),
      seg({ bind: bindF, label: 'Ground', options: [{ value: 'map', label: 'The map' }, { value: 'gen', label: 'Generated' }], get: () => skyOf().ground, set: (v) => skySet({ ground: v }) }),
      land,
      h('div', { class: 'chips' }, chip('haze', 'Haze'), chip('shadow', 'Far shadow'), chip('wisps', 'Wisps'), chip('storm', 'Dark clouds')));
    bindF(() => { const sk = skyOf(); body.classList.toggle('off', !sk.on); land.hidden = sk.ground !== 'gen'; });
    return h('div', { class: 'fl-card tp-side', role: 'region', 'aria-label': 'Flying high' }, trPopHead(iconEl('cloud'), 'Flying high', sw, shut), body);
  }
  // (18 Dec 2026, Glinn's mock-up, its third tab) Spawning: assets scattered over the ground, new ones ahead as the
  // party travels. Its list: a row for each (Glinn: "5 trees of this kind per minute": how many come past in a minute
  // at the set Speed), from the library or of the living kinds; where (everywhere on the map's picture, or an area
  // painted on it); how they look, folded
  function travelSpawnPop(bindF, shut, card) {
    const m = map(); const spOf = () => { const mm = map(); return (mm && mm.spawn) || Travel.SPAWN; };
    const spSet = (patch, key) => cmd('travel.spawn', key ? { ...patch, coalesce: key } : patch); // (key: a held stepper is one undo step)
    const pct = (v) => `${Math.round(v * 100)}%`;
    const sp = spOf(); const pic = !!(m.bg && m.bg.path); const full = sp.list.length >= Travel.SPAWN_MAX; // (no picture: nothing to paint on, they appear everywhere)
    const sw = trSwitch('tr-spawn-on', 'Spawning', (on) => spSet({ on })); bindF(() => { sw.input.checked = !!spOf().on; });
    const row = (a) => {
      const cur = () => spOf().list.find((x) => x.path === a.path) || a;
      const st = stepper({ bind: bindF, name: a.name || 'It', label: '', typed: true, min: 0, max: Travel.SPAWN_PER_MAX, minusTip: 'Fewer', plusTip: 'More', get: () => cur().per ?? Travel.SPAWN_PER,
        set: (v) => spSet({ per: { path: a.path, per: clamp(Math.round(v), 0, Travel.SPAWN_PER_MAX) } }, `spawn-per-${a.path}`), prev: (v) => (v <= 20 ? v - 1 : v <= 100 ? v - 5 : v - 10), next: (v) => (v < 20 ? v + 1 : v < 100 ? v + 5 : v + 10), fmt: (v) => String(v) }).querySelector('.stepper');
      return h('div', { class: `tr-sp-t${a.missing ? ' missing' : ''}${a.tree ? ' living' : ''}`, role: 'listitem' },
        h('button', { class: 'tr-sp-th', 'aria-label': 'Look of ' + a.name, onclick: () => trSpawnPick(card, a.path) }, a.tree ? h('img', { src: a.url, alt: '', draggable: 'false' }) : Thumbs.img(a.path, 'image'), a.tree ? h('span', { class: 'tr-sp-lv', 'data-tip': 'Living' }, iconEl('leaf')) : null),
        h('button', { class: 'tr-sp-nm ellipsis', 'data-tip': 'Edit look · ' + a.name, onclick: () => trSpawnPick(card, a.path) }, a.name || 'Asset'), st, h('span', { class: 'tr-sp-u' }, sp.every ? ' / 100' : 'a min'),
        h('button', { class: 'tr-sp-x', 'aria-label': `Remove ${a.name || 'it'}`, 'data-tip': 'Remove', onclick: () => spSet({ remove: a.path }) }, iconEl('x')));
    };
    const lib = h('button', { class: 'btn small tr-sp-add', disabled: full, onclick: () => Drawer.open({ cat: 'assets', purpose: 'spawn' }) }, iconEl('photo'), 'Library');
    const liv = h('button', { class: `btn small tr-sp-living${ui.trTray ? ' on' : ''}`, 'aria-expanded': String(!!ui.trTray), onclick: () => { ui.trTray = !ui.trTray; card.refresh(); } }, iconEl('leaf'), 'Living');
    // the living kinds: a click puts one into the list, a second takes it out
    const tray = ui.trTray ? h('div', { class: 'tr-sp-tray', role: 'group', 'aria-label': 'Living assets' }, ...Trees.groups().flatMap((g) => g.ids).map((id) => {
      const v = Trees.variant(id); const has = Trees.sizesOf(id); const size = has.includes('medium') ? 'medium' : has[0]; const got = sp.list.find((a) => a.tree && a.tree.v === id);
      return h('button', { class: `tr-sp-lt${got ? ' on' : ''}`, dataset: { v: id }, 'aria-label': v.label, 'data-tip': v.label, 'aria-pressed': String(!!got), disabled: !got && full,
        onclick: () => (got ? spSet({ remove: got.path }) : spSet({ on: true, add: { path: Trees.relOf(id, size), w: Trees.squares(id, size) } })) }, h('img', { src: Trees.stillUrl(id, size), alt: '', draggable: 'false' }));
    })) : null;
    const paint = (mode) => { trPaint = trPaint === mode ? null : mode; els.stage.classList.toggle('tr-painting', !!trPaint); card.refresh(); };
    const brush = (mode, icon, label) => { const b = h('button', { class: 'chip', dataset: { m: mode }, 'data-tip': mode === 'shape' ? 'Drag around a region · Alt erases' : mode === 'box' ? 'Drag a box · Alt erases' : label, onclick: () => paint(mode) }, iconEl(icon), label); bindF(() => { const on = trPaint === mode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); return b; };
    const tools = h('div', { class: 'tr-spawn-tools' }, brush('paint', 'brush', 'Brush'), brush('box', 'square', 'Box'), brush('shape', 'polygon', 'Shape'), brush('erase', 'eraser', 'Erase'), h('button', { class: 'chip', onclick: () => spSet({ mask: null, stepLabel: 'Clear spawn area' }), 'data-tip': 'Clear the painted area' }, iconEl('trash'), 'Clear'));
    const area = pic ? seg({ bind: bindF, label: 'Where', options: [{ value: 'all', label: 'Everywhere' }, { value: 'paint', label: 'Painted' }], get: () => spOf().area, set: (v) => { if (v !== 'paint' && trPaint) paint(trPaint); spSet({ area: v }); } }) : null;
    bindF(() => { tools.hidden = !(pic && spOf().area === 'paint'); });
    const chip = (key, label) => { const b = h('button', { class: 'chip', onclick: () => spSet({ [key]: !spOf()[key] }) }, label); bindF(() => { const on = !!spOf()[key]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); return b; };
    const open = (k) => { ui.trOpen = ui.trOpen === k ? null : k; if (k === 'grade') ui.trGradePath = null; card.refresh(); };
    const look = trStrip({ name: 'Look', lead: iconEl('palette'), open: () => open('grade') });
    const spread = trStrip({ name: 'Distribution', lead: iconEl('adjustments-horizontal'), open: () => open('spread') });
    const shuffle = btn('Shuffle', 'arrows-shuffle', () => spSet({ seed: (spOf().seed || 0) + 1 }), { kind: 'small ghost' });
    const list = h('div', { class: 'tr-spawn-list', role: 'list', 'aria-label': 'What spawns in' }, ...sp.list.map(row));
    const body = h('div', { class: 'tr-pop-body tr-spawn-box' },
      h('div', { class: 'tr-sp-head' }, h('b', { class: 'grow' }, 'Spawning'), shuffle, sw),
      list, h('div', { class: 'tr-sp-btns' }, lib, liv), tray, area, spread, look);
    card.querySelector('.tr-spawn-tools')?.remove(); card.append(tools);
    bindF(() => {
      const s = spOf();
      tools.hidden = card.dataset.page !== 'spawn' || !pic || s.area !== 'paint';
      const who = s.list.find((o) => o.path === ui.trGradePath);
      const all = ui.trOpen === 'grade';
      look.set(all, true, all && who ? who.name : 'All assets');
      spread.set(ui.trOpen === 'spread', true, pct(s.size) + ' · ' + pct(s.spread ?? 0.35) + ' variation');
      for (const [i, r] of Array.from(list.children).entries()) {
        const a = s.list[i]; if (!a) continue;
        r.classList.toggle('active', all && a === who);
        const img = r.querySelector('img'), grade = Travel.gradeOf(s, a);
        if (img) { img.style.filter = Travel.gradeFilter(grade); img.style.opacity = grade.opacity; }
      }
    });
    return body;
  }
  // A travel asset's settings: its speed; then three parts, one open at a time (ui.trPart): Motion (how it moves, when,
  // how strong, its size, its layer; its switch pauses it), what it leaves behind (a wake on water, dust on land, a
  // trail in the air; its switch), and a magic glow (its switch). Its usual tools at the foot (All settings: its own card)
  const trWas = { wake: new Map(), glow: new Map() }; // (switched off: what it was set to, for when it comes back)
  function travelAssetPop(sel, bindF, shut, card) {
    const U = Geom.unit(); const cell = U.cell || 5;
    const up = (patch, key) => cmd('layer.update', { id: sel.id, ...patch, ...(key ? { coalesce: `tra-${key}-${sel.id}` } : {}) });
    const cur = () => { const mm = map(); return (mm && mm.layers.find((l) => l.id === sel.id)) || sel; };
    const land = Travel.LAND.has(sel.tmo); const air = Travel.AIR.has(sel.tmo); const water = !!sel.tmo && !land && !air;
    const ownOf = () => Math.round((cur().own || (travelOf() || {}).sq || 6) * cell);
    const setOwn = (ft) => { const n = Math.max(cell, Math.min(240 * cell, Math.round(ft / cell) * cell)); cmd('travel.own', { id: sel.id, own: n / cell }); };
    const pct = (v) => `${Math.round(v * 100)}%`; const num = (v) => String(Math.round(v * 100));
    const part = (key, o) => trPart({ key, bind: bindF, open: ui.trPart === key, toggle: () => { ui.trPart = ui.trPart === key ? null : key; card.refresh(); }, ...o });
    // (audit MENU-11, MENU-12, TRAVEL-22) the motions as the app's chips, in three short rows; D7 (Glinn 17 Dec): a motion
    // picked the first time brings its wake, dust or trail at the default
    const pick = (k) => up({ tmo: k || null, ...(k && cur().wake == null ? { wake: 0.5 } : {}) });
    const chip = (k, label) => h('button', { class: `chip${(sel.tmo || '') === k ? ' on' : ''}`, 'aria-pressed': String((sel.tmo || '') === k), onclick: () => pick(k) }, label);
    const chipRow = (label, keys) => h('div', { class: 'tr-mrow' }, h('span', { class: 'tr-mlab' }, label), h('div', { class: 'chips' }, ...keys.map((k) => chip(k, MOTION_W[k] || k))));
    const of = (set) => Travel.MOTIONS.filter((k) => set(k));
    const moSw = sel.tmo ? trSwitch('tr-mo-on', 'Motion', (on) => up({ tmoOff: !on })) : null; if (moSw) bindF(() => { moSw.input.checked = !cur().tmoOff; });
    const motion = part('motion', { icon: 'wave-sine', name: 'Motion', cls: 'tr-motion-row', sw: moSw, on: () => !!cur().tmo && !cur().tmoOff,
      state: () => { const c = cur(); return c.tmo ? `${MOTION_W[c.tmo] || c.tmo} · ${c.tmoAll ? 'always' : 'while moving'}` : 'None'; },
      body: () => [
        h('div', { class: 'tr-motions' }, h('div', { class: 'chips' }, chip('', 'None')),
          chipRow('Water', of((k) => !Travel.LAND.has(k) && !Travel.AIR.has(k))), chipRow('Land', of((k) => Travel.LAND.has(k))), chipRow('Air', of((k) => Travel.AIR.has(k)))),
        sel.tmo ? seg({ bind: bindF, options: [{ value: 'move', label: 'While moving' }, { value: 'all', label: 'Always' }], get: () => (cur().tmoAll ? 'all' : 'move'), set: (v) => up({ tmoAll: v === 'all' }) }) : null,
        sel.tmo ? UI.slider(bindF, { label: 'Strength', min: 0, max: 2, step: 0.05, def: 1, get: () => cur().tamp ?? 1, set: (v) => up({ tamp: v }, 'amp'), fmt: pct }) : null,
        air ? UI.slider(bindF, { label: 'Shadow depth', min: 0, max: 1, step: 0.05, def: 0.5, get: () => cur().tsh ?? 0.5, set: (v) => up({ tsh: v }, 'tsh'), fmt: pct }) : null,
        UI.slider(bindF, { label: 'Size', min: 0.5, max: 40, step: 0.1, def: sel.w || 4, get: () => cur().w || 4, set: (v) => up({ w: v }, 'size'), fmt: (v) => `${Math.round((v / (grid().size || 1)) * cell)} ${U.unit}`, typed: { show: (v) => (v / (grid().size || 1)) * cell, take: (n) => (n / cell) * (grid().size || 1) } }), // (audit 25 Dec 2026: typed in what it shows)
        !land && !air ? seg({ bind: bindF, label: 'Layer', options: [{ value: 'water', label: 'On the water' }, { value: 'over', label: 'Over effects' }], get: () => (cur().tlayer === 'over' ? 'over' : 'water'), set: (v) => up({ tlayer: v === 'over' ? 'over' : null }) }) : null] });
    // (17 Dec 2026, Glinn's wake mock-up 3: the wake as its shape, its way and its speed make it. The light on it
    // follows the map's, no setting. In the air, Glinn: where the trail comes from, and how much, down to none)
    const wkName = land ? 'Dust' : air ? 'Trail' : 'Wake';
    const wkOn = () => (cur().wake ?? 0.5) > 0;
    const wkSw = sel.tmo ? trSwitch('tr-wake-on', wkName, (on) => { if (on) up({ wake: trWas.wake.get(sel.id) || 0.5 }); else { trWas.wake.set(sel.id, cur().wake ?? 0.5); up({ wake: 0 }); } }) : null;
    if (wkSw) bindF(() => { wkSw.input.checked = wkOn(); });
    const fine = !!(ui.trFine || sel.wox || sel.woy);
    const trailOf = () => cur().ttrail || (cur().tmo === 'hover' ? 'sparkles' : 'mist');
    const wake = !sel.tmo ? null : part('wake', { icon: land ? 'grain' : air ? 'wind' : 'ripple', name: wkName, cls: 'tr-wake-row', bodyCls: 'tr-more', sw: wkSw, on: wkOn, dim: () => !wkOn(),
      state: () => { const c = cur(); return !wkOn() ? '' : water ? `${pct(c.wsz ?? 1)} · foam ${pct(c.wfo ?? 1)}` : air ? `${trailOf()} · ${pct(c.wake ?? 0.5)}` : pct(c.wake ?? 0.5); },
      body: () => (water ? [
        UI.slider(bindF, { label: 'Size', min: 0.5, max: 1.6, step: 0.01, def: 1, get: () => cur().wsz ?? 1, set: (v) => up({ wsz: v }, 'wsz'), fmt: pct }),
        UI.slider(bindF, { label: 'Height', min: 0, max: 1, step: 0.01, def: 0.5, get: () => cur().wake ?? 0.5, set: (v) => up({ wake: v }, 'wake'), fmt: (v) => (v > 0 ? pct(v * 2) : 'None'), typed: { show: (v) => v * 200, take: (n) => n / 200 } }),
        UI.slider(bindF, { label: 'Foam', min: 0, max: 2, step: 0.01, def: 1, get: () => cur().wfo ?? 1, set: (v) => up({ wfo: v }, 'wfo'), fmt: pct }),
        UI.slider(bindF, { label: 'Width', min: 0, max: 2, step: 0.01, def: 1, get: () => cur().wwd ?? 1, set: (v) => up({ wwd: v }, 'wwd'), fmt: pct }),
        h('div', { class: 'chips' }, h('button', { class: `chip tr-fine${fine ? ' on' : ''}`, 'aria-pressed': String(fine), onclick: () => { ui.trFine = !fine; if (fine && (cur().wox || cur().woy)) up({ wox: 0, woy: 0 }); card.refresh(); } }, 'Fine-tune its place')),
        fine ? UI.slider(bindF, { label: 'X', min: -0.5, max: 0.5, step: 0.01, def: 0, get: () => cur().wox ?? 0, set: (v) => up({ wox: v }, 'wox'), fmt: num, typed: { show: (v) => v * 100, take: (n) => n / 100 } }) : null,
        fine ? UI.slider(bindF, { label: 'Y', min: -0.5, max: 0.5, step: 0.01, def: 0, get: () => cur().woy ?? 0, set: (v) => up({ woy: v }, 'woy'), fmt: num, typed: { show: (v) => v * 100, take: (n) => n / 100 } }) : null,
      ] : land ? [
        UI.slider(bindF, { label: 'Dust', min: 0, max: 1, step: 0.05, def: 0.5, get: () => cur().wake ?? 0.5, set: (v) => up({ wake: v }, 'wake'), fmt: (v) => (v > 0 ? pct(v) : 'None') }),
      ] : [
        h('div', { class: 'chips' }, ...Travel.TRAILS.map((k) => { const b = h('button', { class: 'chip', onclick: () => up({ ttrail: k }) }, k[0].toUpperCase() + k.slice(1)); bindF(() => { const on = trailOf() === k; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); return b; })),
        UI.slider(bindF, { label: 'Trail', min: 0, max: 1, step: 0.05, def: 0.5, get: () => cur().wake ?? 0.5, set: (v) => up({ wake: v }, 'wake'), fmt: (v) => (v > 0 ? pct(v) : 'None') }),
        UI.slider(bindF, { label: 'Trail from', min: -1, max: 1, step: 0.05, def: -0.6, get: () => cur().tfrom ?? -0.6, set: (v) => up({ tfrom: v }, 'tfrom'), fmt: (v) => (v < -0.33 ? 'Back' : v > 0.33 ? 'Front' : 'Middle') }),
      ]) });
    // (18 Dec 2026, Glinn's mock-up, "perfect the way it is") a magic glow round any travel asset: its colour, Strength,
    // Reach and Pulse, what ripples, motes, the light on the hull
    const glOf = () => cur().glow || trWas.glow.get(sel.id) || Travel.GLOW; const glSet = (patch, key) => up({ glow: { ...glOf(), ...patch } }, key ? `gl${key}` : null);
    const glSw = trSwitch('tr-glow-on', 'Glow', (on) => { if (on) up({ glow: { ...glOf() } }); else { if (cur().glow) trWas.glow.set(sel.id, cur().glow); up({ glow: null }); } });
    bindF(() => { glSw.input.checked = !!cur().glow; });
    const glChip = (key, label) => { const b = h('button', { class: 'chip', onclick: () => glSet({ [key]: !glOf()[key] }) }, label); bindF(() => { const on = !!glOf()[key]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); return b; };
    const glow = part('glow', { icon: 'sparkles', name: 'Glow', cls: 'tr-glow-row', bodyCls: 'tr-more tr-glow', sw: glSw, on: () => !!cur().glow, dim: () => !cur().glow,
      state: () => { const g = cur().glow; return g ? `${GLOW_W[g.c] || ''}${g.k && g.k !== 'none' ? ` · ${g.k}` : ''}` : ''; },
      body: () => [
        h('div', { class: 'swatches' }, ...Travel.GLOW_COLOURS.map((c, i) => { const b = h('button', { class: 'swatch', style: `background:${c}`, 'aria-label': GLOW_W[i], 'data-tip': GLOW_W[i], onclick: () => glSet({ c: i }) }); bindF(() => { const on = glOf().c === i; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); return b; })),
        UI.slider(bindF, { label: 'Strength', min: 0, max: 2, step: 0.01, def: 1, get: () => glOf().s, set: (v) => glSet({ s: v }, 's'), fmt: pct }),
        UI.slider(bindF, { label: 'Reach', min: 0.3, max: 2, step: 0.01, def: 1, get: () => glOf().r, set: (v) => glSet({ r: v }, 'r'), fmt: pct }),
        UI.slider(bindF, { label: 'Pulse', min: 0, max: 2, step: 0.01, def: 1, get: () => glOf().p, set: (v) => glSet({ p: v }, 'p'), fmt: pct }),
        seg({ bind: bindF, options: [{ value: 'none', label: 'None' }, { value: 'rings', label: 'Rings' }, { value: 'shimmer', label: 'Shimmer' }, { value: 'both', label: 'Both' }], get: () => glOf().k, set: (v) => glSet({ k: v }) }),
        h('div', { class: 'chips' }, glChip('m', 'Motes'), glChip('rim', 'Lights the hull'))] });
    const body = h('div', { class: 'tr-pop-body' },
      seg({ bind: bindF, label: 'Speed', options: [{ value: 'map', label: 'With the map' }, { value: 'own', label: 'Own' }], get: () => (cur().own > 0 ? 'own' : 'map'), set: (v) => (v === 'own' ? setOwn(ownOf()) : cmd('travel.own', { id: sel.id, own: 0 })) }),
      sel.own > 0 ? stepper({ bind: bindF, name: 'Own speed', label: `Own speed (${U.unit} a round)`, typed: true, min: cell, max: 240 * cell, minusTip: 'Slower', plusTip: 'Faster', get: ownOf, set: setOwn, prev: (v) => v - cell, next: (v) => v + cell, fmt: (v) => String(v) }) : null,
      part('riders', { icon: 'users', name: 'Riders', state: () => String(trAboard(map(), cur())), body: () => {
        const tokens = map().layers.filter((t) => t.role === 'token');
        if (!tokens.length) return [h('span', { class: 'muted' }, 'No tokens on this map')];
        return tokens.map((t) => {
          const aboard = t.ride === sel.id && Travel.rides(t);
          const change = (goes, mount) => {
            const r = view.tokenScreen(t.id); if (!r) return;
            const at = view.toMap(r.x, r.y);
            cmd('travel.layer', { id: t.id, mount, goes, x: at.x, y: at.y });
          };
          const row = h('div', { class: 'tr-row tr-passenger' }, h('span', { class: 'grow ellipsis' }, (t.name || 'Token') + (t.n ? ' ' + t.n : '')),
            btn(aboard ? 'Leave' : 'Board', null, () => change(!aboard, aboard ? null : sel.id), { kind: 'small ghost' }),
            btn('Auto', null, () => change(null, null), { kind: 'small ghost' }));
          row.lastChild.classList.toggle('on', t.goes == null);
          row.onmouseenter = () => view.trHover(t.id); row.onmouseleave = () => view.trHover(sel.id);
          return row;
        });
      } }),
      motion, wake, glow, part('grade', { icon: 'palette', name: 'Look', state: () => '', body: () => [
        ...[['opacity', 'Opacity', 0.1, 1, 1], ['dark', 'Brightness', -1, 1, 0], ['contrast', 'Contrast', -1, 1, 0], ['saturation', 'Saturation', -1, 1, 0], ['hue', 'Hue', -180, 180, 0]].map(([key, label, min, max, def]) => UI.slider(bindF, { label, min, max, def, step: key === 'hue' ? 5 : 0.01, get: () => key === 'dark' ? -(cur().dark || 0) : cur()[key] ?? def, set: (v, k) => up({ [key]: key === 'dark' ? -v : v }, k), fmt: (v) => key === 'hue' ? v + '°' : pct(v) })),
        btn('Reset look', 'arrow-back-up', () => up({ opacity: 1, dark: 0, contrast: 0, saturation: 0, hue: 0 }), { kind: 'small ghost' })
      ] }));
    return h('div', { class: 'fl-card tp-side', role: 'region', 'aria-label': sel.name || 'Asset' },
      trPopHead(h('span', { class: 'tr-th' }, h('img', { src: sel.url, alt: '', draggable: 'false' })), sel.name || 'Asset', null, shut), body,
      h('div', { class: 'tr-tools' },
        h('button', { class: 'icon-btn', 'aria-label': 'Turn 45°', 'data-tip': 'Turn 45°', onclick: () => cmd('layer.update', { id: sel.id, rotation: normAngle((cur().rotation || 0) + 45) }) }, iconEl('rotate-clockwise')),
        h('button', { class: 'icon-btn', 'aria-label': 'Mirror', 'data-tip': 'Mirror', onclick: () => cmd('layer.update', { id: sel.id, flip: !cur().flip }) }, iconEl('flip-vertical')),
        h('button', { class: 'icon-btn', 'aria-label': 'All settings', 'data-tip': 'All settings', onclick: () => { if (ui.tool !== 'asset') setTool('asset'); selectAsset(sel.id); } }, iconEl('adjustments')), // (audit MENU-8: only here the Assets tool)
        h('span', { class: 'grow' }),
        h('button', { class: 'icon-btn', 'aria-label': 'Not a travel asset', 'data-tip': 'Not a travel asset', onclick: () => travelGoes(cur(), false) }, iconEl('sailboat')),
        h('button', { class: 'icon-btn danger', 'aria-label': 'Remove', 'data-tip': 'Remove', onclick: () => undoable('layer.remove', { id: sel.id }) }, iconEl('trash'))));
  }
  function travelPickAt(e, pt) {
    const m = map(); if (!m || !view) return false;
    const list = m.layers.filter((l) => l.role === 'asset'); // (audit TRAVEL-17: a locked one too: being a travel asset does not move it)
    let a = null;
    for (let i = list.length - 1; i >= 0 && !a; i--) if (view.assetSolidAt(list[i].id, e.clientX, e.clientY)) a = list[i]; // (the top one)
    if (!a) return false;
    trPick = false; ui.trSel = a.id;
    if (!a.goes) travelGoes(a, true);
    if (ui.tool !== 'asset') setTool('asset');
    selectAsset(a.id);
    assetPointerDown(e, pt); // (the press goes on as a drag of it)
    if (trCard) trCard.refresh();
    return true;
  }
  // (17 Dec 2026, Glinn) a token left behind on the ground: Catch up to a distance from the table's edge (typed, or 5 ft
  // at a time), or Move to the edge (just inside the table)
  function travelArrowMenu(e) {
    const m = map(); const l = m && m.layers.find((x) => x.id === e.id); if (!l || !view) return;
    const U = Geom.unit(); const cell = U.cell || 5;
    const put = (ft) => { // (ft: how far past the edge; below 0: inside the table)
      const s = view.travelShown(l.id); if (!s) return;
      const at = e.side < 0 ? s.lo - (ft / cell) * s.g : s.hi + (ft / cell) * s.g;
      const q = s.ax ? { x: s.x, y: at } : { x: at, y: s.y };
      cmd('travel.layer', { id: l.id, goes: l.goes === true || l.goes === false ? l.goes : null, x: q.x, y: q.y });
    };
    let ft = e.ft;
    const field = h('input', { type: 'text', class: 'tr-speed', inputmode: 'decimal', 'aria-label': 'Distance', spellcheck: 'false', value: String(ft) });
    const to = (n) => { ft = Math.max(cell, Math.round(n / cell) * cell); field.value = String(ft); put(ft); };
    const typed = () => { const n = Number(String(field.value).replace(',', '.').replace(/[^0-9.]/g, '')); return String(field.value).trim() && Number.isFinite(n) ? n : null; };
    field.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') { ev.preventDefault(); const n = typed(); if (n != null) to(n); UI.closeMenu && UI.closeMenu(); } else if (ev.key === 'Escape') { ev.preventDefault(); field.value = String(ft); UI.closeMenu && UI.closeMenu(); } });
    field.addEventListener('change', () => { const n = typed(); if (n != null && n !== ft) to(n); }); // (audit TRAVEL-24: a typed distance counts without Enter)
    const row = h('div', { class: 'menu-row tr-catch' },
      iconEl('run'), h('span', { class: 'grow' }, 'Catch up'),
      h('button', { class: 'icon-btn', 'aria-label': 'Closer', 'data-tip': 'Closer', onclick: () => { const n = typed(); to((n != null ? n : ft) - cell); } }, iconEl('minus')), field,
      h('button', { class: 'icon-btn', 'aria-label': 'Further', 'data-tip': 'Further', onclick: () => { const n = typed(); to((n != null ? n : ft) + cell); } }, iconEl('plus')), h('span', { class: 'tr-unit' }, `${U.unit} away`));
    UI.openMenu(e.x, e.y, [{ header: `${l.name || 'Token'}${l.n ? ` ${l.n}` : ''}` }, { el: row }, { icon: 'arrows-move', label: 'Move to the edge', action: () => put(-0.5 * cell * (l.size || 1)) }]);
  }
  async function travelSend(patch) {
    if (route && (patch.go || patch.fight)) endRoute();
    if (patch.go || patch.fight) await travelRiders(true);
    return cmd('travel.set', { ...patch, geo: view ? view.travelGeo() : null }); // (17 Dec 2026: for setting the scenery down at a Halt)
  }
  const trSizes = { paint: 3, erase: 3 };
  function trCursor(card, root) {
    const ring = h('div', { class: 'tr-brush-footprint', hidden: true, 'aria-hidden': 'true' });
    const name = h('span'), value = h('b'), size = h('input', { type: 'range', min: 1, max: 10, step: 0.5 });
    const bar = h('label', { class: 'tr-diameter', hidden: true }, name, size, value);
    root.append(bar); document.body.append(ring);
    let pos, mode, scale = 0;
    function hide() { pos = null; ring.hidden = true; }
    function pointer(e) {
      if (!mode || !view?.root.contains(e.target) || e.target.closest('.tp-card,.tr-side')) return hide();
      pos = [e.clientX, e.clientY]; sync();
    }
    const events = new AbortController(), opt = { capture: true, signal: events.signal };
    window.addEventListener('pointermove', pointer, opt);
    window.addEventListener('wheel', () => { if (pos) requestAnimationFrame(sync); }, { ...opt, passive: true });
    window.addEventListener('pointerout', (e) => { if (!e.relatedTarget) hide(); }, opt);
    window.addEventListener('blur', hide, opt);
    card.dropTip = () => { events.abort(); ring.remove(); };
    size.oninput = () => { if (mode) { trSizes[mode] = +size.value; value.textContent = size.value + ' sq'; if (pos) sync(); } };
    function sync() {
      const next = trSizes[trPaint] ? trPaint : null;
      if (mode !== next) {
        mode = next; hide(); bar.hidden = !mode; root.classList.toggle('sizing', !!mode);
        if (mode) {
          name.textContent = mode === 'paint' ? 'Brush size' : 'Eraser size';
          size.value = trSizes[mode]; size.oninput();
          bar.classList.toggle('erase', mode === 'erase'); ring.classList.toggle('erase', mode === 'erase');
        }
      }
      if (mode && +size.value !== trSizes[mode]) { size.value = trSizes[mode]; value.textContent = size.value + ' sq'; }
      if (!pos || !view || !mode) return;
      const px = trSizes[mode] * (grid().size || 1) * view.v.zoom * view.ppi * view.cam.s;
      if (scale !== px) { scale = px; ring.style.width = ring.style.height = px + 'px'; }
      const transform = 'translate3d(' + pos[0] + 'px,' + pos[1] + 'px,0) translate(-50%,-50%)';
      if (pos !== ring.lastPos) { ring.style.transform = transform; ring.lastPos = pos; }
      ring.hidden = false;
    }
    return sync;
  }

  // A single captured frame, repainted only when the target or its look changes.
  function travelStill(card) {
    const root = h('div', { class: 'tr-still-wrap' });
    const sync = trCursor(card, root);
    const box = h('div', { class: 'tr-still', hidden: true });
    root.prepend(box);
    let signature = null;
    card.updateStill = () => {
      sync();
      const spawn = map().spawn || Travel.SPAWN;
      const selected = card.dataset.page === 'assets' && ui.trOpen === 'asset' && ui.trPart === 'grade'
        ? map().layers.find((l) => l.id === ui.trSel && l.goes) : null;
      const items = selected ? [selected] : card.dataset.page === 'spawn' && ui.trOpen === 'grade'
        ? spawn.list.filter((a) => !ui.trGradePath || a.path === ui.trGradePath).slice(0, 6) : [];
      const shown = items.filter((a) => a.url);
      box.hidden = !shown.length; root.hidden = box.hidden && !root.classList.contains('sizing');
      const key = JSON.stringify(shown.map((a) => a.url));
      if (signature !== key) {
        signature = key; box.replaceChildren();
        for (const item of shown) {
          const c = h('canvas', { width: 256, height: 256, 'aria-label': item.name || 'Asset' });
          const img = new Image();
          img.onload = () => {
            if (c.parentElement !== box) return;
            const k = 246 / Math.max(img.naturalWidth, img.naturalHeight);
            const w = img.naturalWidth * k, h = img.naturalHeight * k;
            c.getContext('2d').drawImage(img, (256 - w) / 2, (256 - h) / 2, w, h);
          };
          box.append(c); img.src = item.url;
        }
      }
      shown.forEach((a, i) => {
        const t = selected ? { opacity: a.opacity ?? 1, brightness: -(a.dark || 0), saturation: a.saturation || 0, contrast: a.contrast || 0, hue: a.hue || 0 } : Travel.gradeOf(spawn, a);
        const c = box.children[i]; c.style.filter = Travel.gradeFilter(t); c.style.opacity = t.opacity;
        c.style.transform = selected ? 'rotate(' + (a.rotation || 0) + 'deg) scaleX(' + (a.flip ? -1 : 1) + ')' : '';
      });
    };
    return root;
  }

  function travelGradeCard(bindF, shut, card, dist) {
    const get = () => map().spawn || Travel.SPAWN;
    const active = () => get().list.find((a) => a.path === ui.trGradePath);
    const set = (patch, key) => key ? send(key, 'travel.spawn', patch) : cmd('travel.spawn', patch);
    const row = (name, label, min, max, step, def, fmt) => UI.slider(bindF, { label, min, max, step, def, fmt,
      get: () => dist ? get()[name] ?? def : Travel.grade((active() || get()).grade)[name],
      set: (v, k) => set(dist ? { [name]: v } : { grade: { path: active()?.path ?? null, change: { [name]: v } } }, k) });
    const body = h('div', { class: 'tr-tones stack' });
    if (dist) {
      const u = Geom.unit();
      body.append(seg({ bind: bindF, label: 'Spawn rate', options: [{ value: 'time', label: 'Per minute' }, { value: 'distance', label: 'Per 100 ' + u.unit }],
        get: () => get().every ? 'distance' : 'time', set: (v) => set({ every: v === 'distance' ? 100 / (u.cell || 5) : 0 }) }));
      body.append(row('size', 'Size', 0.3, 2.5, 0.01, 1, pct), row('spread', 'Variation', 0, 1, 0.01, 0.35, pct), row('density', 'Density', 0, 3, 0.05, 1, pct));
      const toggles = h('div', { class: 'chips' });
      for (const [key, label] of [['turn', 'Random turn'], ['shadow', 'Shadow']]) {
        const b = btn(label, null, () => set({ [key]: !get()[key] }), { kind: 'small' });
        bindF(() => { b.classList.toggle('on', !!get()[key]); b.setAttribute('aria-pressed', String(!!get()[key])); }); toggles.append(b);
      }
      body.append(toggles);
      return tpSide('Distribution', shut, body);
    }
    const target = h('div', { class: 'tr-target' });
    const choose = (path) => { ui.trGradePath = path; card.refresh(); };
    target.append(btn('All', 'stack-2', () => choose(null), { kind: 'small' + (!active() ? ' on' : '') }));
    for (const a of get().list) target.append(h('button', { class: 'tr-target-pic' + (active() === a ? ' on' : ''), 'aria-label': a.name, 'data-tip': a.name, onclick: () => choose(a.path) }, h('img', { src: a.url, alt: '' })));
    const subject = h('div', { class: 'tr-grade-focus' }, active() ? h('img', { src: active().url, alt: '' }) : iconEl('trees'), h('b', { class: 'ellipsis' }, active()?.name || 'All spawning assets'));
    bindF(() => { const im = subject.querySelector('img'); if (im) { const t = Travel.gradeOf(get(), active()); im.style.filter = Travel.gradeFilter(t); im.style.opacity = t.opacity; } });
    const signed = (v) => (v > 0 ? '+' : '') + Math.round(v * 100) + '%';
    body.append(target, subject, row('opacity', 'Opacity', 0.1, 1, 0.05, 1, pct), row('brightness', 'Brightness', -1, 1, 0.01, 0, signed), row('contrast', 'Contrast', -1, 1, 0.01, 0, signed), row('saturation', 'Saturation', -1, 1, 0.01, 0, signed), row('hue', 'Hue', -180, 180, 5, 0, (v) => v + '°'), btn('Reset look', 'arrow-back-up', () => set({ grade: { path: active()?.path ?? null, reset: true } }), { kind: 'small ghost', tip: 'Reset only the selected look' }));
    return tpSide('Look', shut, body);
  }
  function travelSpawnPage(card, host) {
    const s = map().spawn || Travel.SPAWN;
    const sig = JSON.stringify([map().id, s.every, s.list.map((a) => [a.path, a.url, a.name]), !!map().bg?.path, !!ui.trTray]);
    if (host.dataset.sig !== sig) {
      host.dataset.sig = sig;
      host.refs = []; const bindF = (f) => { host.refs.push(f); f(); };
      const body = travelSpawnPop(bindF, () => {}, card);
      host.replaceChildren(body);
    }
    for (const f of host.refs) f();
  }
  function trSpawnPick(card, path) {
    ui.trGradePath = path; ui.trOpen = 'grade'; card.refresh();
  }


  function travelCard() {
    if (closeTravelCard()) return;
    closeFloorCard();
    const U = Geom.unit(); const cell = U.cell || 5;
    const sqOf = (tr) => (tr && Number.isFinite(tr.sq) ? tr.sq : 6);
    const go = h('button', { class: 'btn primary tr-go', onclick: () => { const tr = travelOf(); travelSend(travelFight() ? { fight: !(tr && tr.fight) } : { go: !(tr && tr.go) }); } });
    const DIR = [['w', 'arrow-left', 'West'], ['n', 'arrow-up', 'North'], ['s', 'arrow-down', 'South'], ['e', 'arrow-right', 'East']];
    const dirs = h('div', { class: 'seg tr-dirs', role: 'group', 'aria-label': 'Way' }, ...DIR.map(([d, ic, name]) => h('button', { class: 'seg-btn', dataset: { d }, 'aria-label': name, 'data-tip': name, onclick: () => travelSend({ dir: d }) }, iconEl(ic))));
    const field = h('input', { type: 'text', class: 'tr-speed', inputmode: 'decimal', 'aria-label': 'Speed', spellcheck: 'false' });
    const setSpeed = (v) => { const n = clamp(Math.round(v / cell) * cell, 0, 120 * cell); travelSend({ sq: n / cell }); field.value = String(n); };
    field.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); field.blur(); } else if (e.key === 'Escape') { e.preventDefault(); field.value = String(sqOf(travelOf()) * cell); field.blur(); } });
    field.addEventListener('change', () => { const raw = field.value.trim().replace(',', '.'); const n = /^(?:[0-9]+[.]?[0-9]*|[.][0-9]+)$/.test(raw) ? Number(raw) : NaN; if (Number.isFinite(n)) setSpeed(n); else field.value = String(sqOf(travelOf()) * cell); });
    const minus = UI.holdRepeat(h('button', { class: 'icon-btn', 'aria-label': 'Slower', 'data-tip': 'Slower' }, iconEl('minus')), () => setSpeed(sqOf(travelOf()) * cell - cell));
    const plus = UI.holdRepeat(h('button', { class: 'icon-btn', 'aria-label': 'Faster', 'data-tip': 'Faster' }, iconEl('plus')), () => setSpeed(sqOf(travelOf()) * cell + cell));
    const close = h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', 'data-key': 'Esc', onclick: () => closeTravelCard() }, iconEl('x'));
    // (17 Dec 2026, Glinn: "Back to the start") travel ends; everything back where it was before the first Go
    const reset = h('button', { class: 'icon-btn tr-reset', 'aria-label': 'Reset', 'data-tip': 'Reset', onclick: async () => { // (audit MENU-3: one word, the restore icon)
      const m = map(); if (!m || (!m.travel && !m.travelStart)) return;
      if (!(await UI.confirm('Reset the map?', 'Back to before the first Go.', { ok: 'Reset', icon: 'restore' }))) return; // (audit MENU-17: the verb and Cancel)
      endRoute();
      undoable('travel.reset', { mapId: m.id }); // (audit 25 Dec 2026: the map the question was asked on)
    } }, iconEl('restore'));
    const sec = h('div'); const tiles = h('div', { class: 'tr-tiles', role: 'list', 'aria-label': 'Travel assets' });
    // (Glinn, 17 Dec 2026) the map repeats sideways too, across the way it goes: off by default. A strip with only its switch
    const wide = h('input', { type: 'checkbox', role: 'switch', class: 'tr-wide', 'aria-label': 'Repeat sideways' }); wide.addEventListener('change', () => travelSend({ wide: wide.checked }));
    const wideRow = h('label', { class: 'tr-strip plain ctl-toggle tr-wide-row' }, iconEl('repeat'), h('span', { class: 'nm' }, 'Repeat sideways'), wide, h('span', { class: 'switch' }));
    // Flying high and Spawning: a strip each; its switch turns it on right there, a click on it puts its settings out
    const skyOf = () => { const m = map(); return (m && m.sky) || Travel.SKY; };
    const spOf = () => { const m = map(); return (m && m.spawn) || Travel.SPAWN; };
    const openK = (k) => { ui.trOpen = ui.trOpen === k ? null : k; card.refresh(); };
    const nameOf = (list, v) => (list.find((x) => x[0] === v) || [0, ''])[1];
    const skySw = trSwitch('tr-sky', 'Flying high', (on) => cmd('travel.sky', { on }));
    const skyStrip = trStrip({ name: 'Flying high', lead: iconEl('cloud'), sw: skySw, cls: 'tr-sky-row', open: () => openK('fly') });
    const card = h('div', { class: 'fl-card tp-card tr-card tr-lab', role: 'dialog', 'aria-label': 'Travel' });
    const spin = h('div', { class: 'tr-row tr-speed-row' }, h('span', { class: 'ctl-label' }, 'Speed'), h('div', { class: 'stepper' }, minus, field, plus), h('span', { class: 'tr-unit' }, U.unit + ' a round'));
    const speed = h('input', { type: 'range', min: 0, max: 120, step: 1, 'aria-label': 'Travel speed', oninput: (e) => { field.value = String(Number(e.target.value) * cell); }, onchange: (e) => setSpeed(Number(e.target.value) * cell) });
    const edit = h('button', { class: 'btn route-open', onclick: (e) => editRoute(e.currentTarget) }, 'Edit route');
    const ride = h('div', { class: 'tr-page' }, spin, speed, wideRow, skyStrip, edit);
    const spawn = h('div', { class: 'tr-page' }), assets = h('div', { class: 'tr-page' }, sec, tiles, h('div', { class: 'tr-inline' }));
    const pages = { travel: ride, spawn, assets };
    const pickPage = (key) => {
      if (card.dataset.page === key) return;
      card.dataset.page = key; ui.trOpen = null; ui.trTray = false; trPick = false; ui.trPart = null;
      if (view?.trHover) view.trHover(null);
      card.refresh(); body.scrollTop = 0; requestAnimationFrame(placeTravelCard);
    };
    const tabs = h('div', { class: 'tr-rail' }, ...[['travel', 'Travel', 'route'], ['spawn', 'Spawn', 'trees'], ['assets', 'Assets', 'sailboat']].map(([key, name, icon]) =>
      h('button', { class: 'tile', dataset: { page: key }, onclick: () => pickPage(key) }, iconEl(icon), name)));
    const body = h('div', { class: 'tp-body' }, travelStill(card), ride, spawn, assets);
    const head = tpHead('route', 'Travel', reset, close);
    const bar = h('div', { class: 'tr-row tr-drive' }, go, dirs);
    card.append(head, tabs, body, bar); card.dataset.page = 'travel';
    function pageRefresh() {
      const key = card.dataset.page;
      for (const [id, p] of Object.entries(pages)) p.hidden = id !== key;
      for (const t of tabs.children) { const on = t.dataset.page === key; t.classList.toggle('on', on); t.setAttribute('aria-pressed', String(on)); }
      if (key === 'spawn') travelSpawnPage(card, spawn);
      else { const tools = card.querySelector('.tr-spawn-tools'); if (tools) tools.hidden = true; }
      card.classList.toggle('tr-expanded', ui.trOpen === 'asset' || ui.trOpen === 'fly');
      card.classList.toggle('tr-editing', !!ui.trPart && ui.trOpen === 'asset');
      if (document.activeElement !== speed) speed.value = sqOf(travelOf());
      bar.classList.toggle('running', !!travelOf()?.go);
    }
    trCard = card;
    card.refresh = () => {
      const m = map(); if (!m) { closeTravelCard(); return; }
      const tr = m.travel; const fight = travelFight(); const floor = !!editFloor();
      const on = !!(tr && (fight ? tr.fight : tr.go)); // (D6: in a fight Go / Halt says whether the rounds move it)
      reset.disabled = !(tr || m.travelStart);
      edit.disabled = !!floor || !m.bg || !!edit.dataset.busy;
      edit.textContent = route ? 'Done editing' : on ? 'Halt & edit' : 'Edit route';
      wide.checked = !!(tr && tr.wide); wideRow.classList.toggle('is-on', wide.checked);
      const sk = skyOf(); skySw.input.checked = !!sk.on;
      skyStrip.set(ui.trOpen === 'fly', sk.on, sk.on ? (sk.ground === 'gen' ? `${nameOf(Travel.SKY_LANDS, sk.land)} · ${nameOf(Travel.SKY_BIOMES, sk.biome)}` : 'Over the map') : '');
      const sp = spOf();
      // the painted area shows on this screen while Spawning's settings are out; its brush goes with them
      pageRefresh();
      const painted = card.dataset.page === 'spawn' && !!(m.bg && m.bg.path) && sp.area === 'paint';
      if (!painted && trPaint) { trPaint = null; els.stage.classList.remove('tr-painting'); }
      card.updateStill();
      const markZone = painted && !!trPaint;
      if (view && !!view.spawnShow !== markZone) { view.spawnShow = markZone; view.redrawSoon(); }
      travelTiles(card, tiles, sec); // (the strips of the travel assets, and the settings of what is open: travelSide)
      go.replaceChildren(iconEl(on ? 'hand-stop' : 'player-play'), fight ? (on ? 'Pause rounds' : 'Move each round') : (on ? 'Halt' : m.travelStart ? 'Resume' : 'Go'));
      go.classList.toggle('primary', !on); go.disabled = !on && (floor || !sqOf(tr)); // (audit FLOOR-2: Halt stays at hand)
      go.dataset.tip = floor ? 'A floor of a stack does not travel' : !sqOf(tr) ? 'Set a speed' : fight ? (on ? 'Each round moves it' : 'Each round moves it after Go') : '';
      const d = (tr && tr.dir) || 'e';
      for (const b of dirs.children) { b.classList.toggle('on', b.dataset.d === d); b.disabled = floor; }
      if (document.activeElement !== field) field.value = String(Math.round(sqOf(tr) * cell * 100) / 100);
    };
    card.refresh();
    els.stage.append(card);
    placeTravelCard();
    const resize = new ResizeObserver(() => { if (trCard === card) placeTravelCard(); else resize.disconnect(); });
    resize.observe(card); card.watch = resize;
    go.focus();
  }
  // Which tokens stand on something that goes with the map (on the GM screen, where they are drawn now). A token set by
  // its right-click keeps that; the rest ride while they stand on a boat or cart. now: before a Go, else a moment later
  let trRideT = 0;
  function travelRidersSoon() { clearTimeout(trRideT); const m = map(); if (!m || !m.travel || !m.travel.on) return; trRideT = setTimeout(() => travelRiders(false), 120); }
  function travelRiders(now) {
    const m = map(); if (!m || !view || (!now && !(m.travel && m.travel.on))) return null;
    const boats = m.layers.filter((l) => l.role === 'asset' && l.goes).map((l) => l.id); // (audit TRAVEL-5: hidden too: hiding the boat does not throw its riders off) // (17 Dec 2026: by its picture's solid part, not its box)
    const list = [];
    for (const l of m.layers) {
      if (l.role !== 'token' || l.goes === true || l.goes === false) continue;
      const r = view.tokenScreen ? view.tokenScreen(l.id) : null; if (!r) continue;
      const on = boats.find((b) => (view.assetSolidAt ? view.assetSolidAt(b, r.x, r.y) : false)) || false; // (the one it stands on: its own speed takes it along)
      if (String(on || '') === String(l.ride || '')) continue;
      const at = view.toMap(r.x, r.y);
      list.push({ id: l.id, ride: on, x: at.x, y: at.y });
    }
    return list.length ? cmd('travel.ride', { list, geo: view.travelGeo() }) : null;
  }
  // the right-click's choice: goes with the map, stays on the ground (a token also: by where it stands). It stays where it
  // is on the table at that moment
  function travelGoes(l, goes) {
    const r = l.role === 'token' ? view.tokenScreen(l.id) : null;
    const b = l.role === 'asset' ? view.assetRect(l.id) : null;
    const c = r || (b ? { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 } : null);
    const at = c ? view.toMap(c.x, c.y) : null;
    const cmdP = { id: l.id, goes, ...(at ? { x: at.x, y: at.y } : {}) };
    if (l.role === 'asset' && !Travel.rides(l) === !goes) { delete cmdP.x; delete cmdP.y; } // (no change of frame: no new place)
    return cmd('travel.layer', cmdP);
  }

  let mapDropAt = 0; // (YC30) when a map tile was last dropped somewhere it moves to
  function stackOf(m) { if (!m || !m.floor) return [m]; const out = []; for (const c of chapters()) for (const x of c.maps) if (x.floor && x.floor.stack === m.floor.stack) out.push(x); return out; }
  function mapTile(m, i, ch, shown = i) {
    const live = stackOf(m).some((x) => x.id === S.table.liveMapId); // (a stack: on the table when any of its floors is)
    const edit = S.editMapId === m.id;
    const pic = m.bgPath ? `${m.id}|${m.bgPath}` : null;
    const kept = pic && rosterPics && rosterPics.get(pic);
    const thumb = h('span', { class: 'tile-thumb' }, kept ? kept : m.bgPath ? Thumbs.img(m.bgPath, m.bgKind, m.drawn ? (window.ts.fileUrl ? window.ts.fileUrl(m.bgPath) : UI.pathToUrl(m.bgPath)) : null) : iconEl(m.drawn ? 'pencil' : 'map-2')); // (Speed 3, WC3: a drawn map shows its picture itself, as the Map panel does. Its file is new after every edit, and each one got a small picture of its own in the library's cache that nothing ever removed)
    if (m.drawn && m.bgPath) thumb.append(h('span', { class: 'drawn-chip', 'aria-label': 'Drawn map' }, iconEl('pencil'))); // (Beta 3.22)
    if (live) thumb.append(h('span', { class: `tile-badge ${S.table.blackout ? 'black' : ''}` }, S.table.blackout ? 'Blacked out' : 'On the table')); // (YB15: one set of names)
    if (m.missing) thumb.append(h('span', { class: 'tile-badge warn', role: 'button', 'data-tip': 'Find missing files', onclick: async (e) => { e.stopPropagation(); if (S.editMapId !== m.id) await cmd('edit.open', { id: m.id }); openMissing(); } }, 'File missing')); // (YC7: a click on it finds them)
    // snapshots: a camera with how many; click opens its timeline
    const snaps = m.snaps || [];
    if (snaps.length) {
      thumb.append(h('span', { class: 'snap-pill', role: 'button', tabindex: '-1', 'aria-label': `${snaps.length} snapshot${snaps.length === 1 ? '' : 's'} of ${m.name}`,
        'data-tip': `${snaps.length} snapshot${snaps.length === 1 ? '' : 's'}: ${snaps.map((x) => x.name).join(' → ')}. Click: open them`, 'data-tip-side': 'top',
        onclick: (e) => { e.stopPropagation(); Snaps.openFor(m.id); }, ondblclick: (e) => e.stopPropagation() }, iconEl('camera'), String(snaps.length)));
    }
    const tile = h('button', {
      class: `map-tile ${edit ? 'is-edit' : ''} ${live ? 'is-live' : ''}`, role: 'listitem', draggable: 'true',
      'data-tip': m.name, 'data-key': shown < 9 ? `Alt ${shown + 1}` : null, 'data-tip-side': 'top', // (VB12: Alt + the number opens it; the bare number is the Hotbar)
      dataset: { id: m.id, index: String(i), ...(pic ? { pic } : {}) },
      onclick: () => cmd('edit.open', { id: m.id }),
      // (YC3) a double-click only opens it, as one click does: sending stays on T, the prep bar and the menu
      oncontextmenu: (e) => { e.preventDefault(); mapMenu(m, e.clientX, e.clientY); },
      ondragstart: (e) => { e.dataTransfer.setData('application/x-ts-map', m.id); e.dataTransfer.effectAllowed = 'move'; },
    }, thumb, h('span', { class: 'tile-name' }, m.name));
    tile.addEventListener('dragover', (e) => {
      if (![...e.dataTransfer.types].some((t) => t === 'application/x-ts-map' || t === 'application/x-ts-asset')) return;
      // (YR16) the map list lights only for maps: a token or a sound dragged over it is turned away
      const da = UI.DragPic.asset;
      if (da && !e.dataTransfer.types.includes('application/x-ts-map') && (da.role || ROLE_OF_CAT[da.cat]) !== 'map') { tile.classList.remove('drop-before', 'drop-after'); return; }
      e.preventDefault();
      if (da) UI.DragPic.say('New map here');
      const r = tile.getBoundingClientRect();
      tile.classList.toggle('drop-before', e.clientX < r.left + r.width / 2);
      tile.classList.toggle('drop-after', e.clientX >= r.left + r.width / 2);
    });
    tile.addEventListener('dragleave', () => tile.classList.remove('drop-before', 'drop-after'));
    // (YC30) a hurried click that moved a few pixels became a drag and the map did not open: a drag that ends where it began is that click
    let from = null;
    tile.addEventListener('dragstart', (e) => { from = { x: e.clientX, y: e.clientY, t: performance.now() }; });
    tile.addEventListener('dragend', (e) => {
      const f = from; from = null;
      if (!f || performance.now() - mapDropAt < 400 || (!e.clientX && !e.clientY)) return;
      if (Math.hypot(e.clientX - f.x, e.clientY - f.y) < 20 && performance.now() - f.t < 1200) tile.click();
    });
    tile.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const after = tile.classList.contains('drop-after');
      tile.classList.remove('drop-before', 'drop-after');
      const at = ch.maps.map((x, k) => (stackOf(m).includes(x) ? k : -1)).filter((k) => k >= 0); // (Floors: before or after the whole stack, not into it)
      const index = after ? Math.max(...at) + 1 : Math.min(...at);
      const mid = e.dataTransfer.getData('application/x-ts-map');
      if (mid === m.id) return; // (YC30) onto itself: no move; the end of the drag may be a shaky click
      if (mid) { moveMap(mid, ch.id, index); return; }
      const asset = parseAsset(e.dataTransfer);
      if (asset && asset.role === 'map') cmd('map.add', { chapterId: ch.id, path: asset.path, index });
    });
    return tile;
  }

  // (YC4) deleting the map on the table, or one with snapshots, says so in its question; (14 Dec 2026) every other
  // delete asks too, and keeps its Undo toast
  function deleteOk(ids, name) {
    if (ids.includes(S.table.liveMapId)) return UI.confirm(`Delete ${name}?`, ids.length === 1 ? 'It is on the table.' : 'The map on the table is in it.', { ok: 'Delete', icon: 'trash' });
    const n = ids.reduce((a, id) => { const x = chapters().flatMap((c) => c.maps).find((q) => q.id === id); return a + ((x && x.snaps) || []).length; }, 0);
    if (n) return UI.confirm(`Delete ${name}?`, `${n} snapshot${n === 1 ? '' : 's'} go with it.`, { ok: 'Delete', icon: 'trash' });
    return UI.confirm(`Delete ${name}?`, '', { ok: 'Delete', icon: 'trash' }); // (review 14 Dec 2026, Glinn: "Let's add a confirmation to deleting a map": every map delete asks; no line about Ctrl Z: "I don't think we have to add that")
  }
  // (YC26) a chapter with maps asks first, naming how many go; an empty one goes at once (with its Undo toast)
  function chapterDeleteOk(ch) {
    const n = ch.maps.length;
    if (!n) return Promise.resolve(true);
    const live = ch.maps.some((x) => x.id === S.table.liveMapId);
    return UI.confirm(`Delete ${ch.name}?`, `${n} map${n === 1 ? ' goes' : 's go'} with it${live ? ', the one on the table too' : ''}.`, { ok: 'Delete', icon: 'trash' });
  }
  function mapMenu(m, x, y) {
    const ch = chapterOfMap(m.id);
    const others = chapters().filter((c) => c.id !== (ch && ch.id));
    openMenu(x, y, [
      // (YC21) in the order a GM needs: send, its snapshots, then name, picture, copies, chapter, hotbar
      stackOf(m).some((x) => x.id === S.table.liveMapId) ? null : { icon: 'cast', label: 'Send to table', key: 'T', action: () => sendMap(m.id) }, // (YB10: not on the live map)
      { icon: 'camera', label: 'Snapshots', action: async () => { if (S.editMapId !== m.id) await cmd('edit.open', { id: m.id }); Snaps.openFor(m.id); renderRail(); } }, // (YC21: the timeline with Save, also without snapshots yet)
      { icon: 'pencil', label: m.floor ? 'Rename this floor' : 'Rename', action: async () => { const n = await askText(m.floor ? 'Rename this floor' : 'Rename map', m.name); if (n) cmd('map.rename', { id: m.id, name: n }); } },
      // A10 (open point): a new picture for this map, from its thumbnail (grid, fog, tokens and effects stay), as in the Map panel
      m.drawn ? null : { icon: 'photo', label: 'Replace the picture …', action: async () => { if (S.editMapId !== m.id) { await cmd('edit.open', { id: m.id }); } Drawer.open({ filter: 'maps', purpose: 'replace' }); } },
      { icon: 'copy', label: 'Duplicate', action: () => structural('map.duplicate', { id: m.id }) },
      ...others.map((c) => ({ icon: 'book-2', label: `Move to ${c.name}`, action: () => moveMap(m.id, c.id) })), // (audit 25 Dec 2026: moveMap, as the other ways: its toast with Undo, and the open map's bar goes along) (Glinn's rule: one line per chapter, as before; YA9's drop on the chapter button is a second way)
      Hotbar.menuItem({ kind: 'map', ref: m.id, label: m.name, icon: 'map-2' }),
      '-',
      m.floor ? { icon: 'stack-2', label: 'Take out of the floors', action: () => structural('floor.out', { id: m.id }) } : null, // (the floor becomes a map of its own again)
      { icon: 'trash', label: m.floor ? 'Delete this floor' : 'Delete map', danger: true, action: async () => { if (await deleteOk([m.id], m.name)) structural('map.remove', { id: m.id }); } }, // (YC4: asks when it is on the table or has snapshots)
    ].filter(Boolean), { stays: true }); // (opened right after a click on the tile, while its map still loads)
  }

  // (YC25) a map moved to another chapter: a toast says where, with Undo; the open map's bar follows it
  async function moveMap(id, chapterId, index, back) {
    mapDropAt = performance.now(); // (YC30)
    const r = await cmd('map.move', { id, chapterId, index });
    if (!r || !r.ok) return r;
    if (r.chapterId && id === S.editMapId) { ui.viewChapterId = r.chapterId; renderRoster(true); }
    if (r.undo && !back) toast(r.label, { undo: () => moveMap(r.undo.payload.id, r.undo.payload.chapterId, r.undo.payload.index, true) });
    return r;
  }
  // (audit YA9) the chapters a map can move to; the picked one takes it as its last map
  function moveMapMenu(id, x, y, above) {
    const from = chapterOfMap(id);
    const others = chapters().filter((c) => c.id !== (from && from.id));
    if (!others.length) return;
    const items = [{ header: 'Move to' }, ...others.map((c) => ({ icon: 'book-2', label: c.name, action: () => moveMap(id, c.id) }))];
    openMenu(x, above ? y - Math.min(420, items.length * 34) : y, items, { stays: true });
  }

  function chapterMenu(anchor) {
    const ch = viewChapter();
    const r = anchor.getBoundingClientRect();
    const items = [{ header: 'Chapters' }];
    for (const c of chapters()) {
      items.push({ icon: null, label: `${c.name}`, checked: c.id === (ch && ch.id), action: () => {
        ui.viewChapterId = c.id;
        if (c.maps.length) cmd('edit.open', { id: c.maps.some((m) => m.id === S.table.liveMapId) ? S.table.liveMapId : c.maps[0].id });
        else { renderRoster(true); renderEmpty(); } // (audit YA39: the "no maps yet" card, not the other chapter's map)
      } });
    }
    // (YC33) New chapter under the list, then the chapter's own actions; Missing files last, after a line
    items.push('-',
      { icon: 'plus', label: 'New chapter', action: async () => { const n = await askText('Name the new chapter', '', { ok: 'Create chapter', placeholder: 'The ruined chapel' }); if (n) { const res = await cmd('chapter.add', { name: n, after: ch && ch.id }); if (res.ok) ui.viewChapterId = res.id; } } });
    if (ch) {
      items.push(
        { icon: 'pencil', label: `Rename ${ch.name}`, action: async () => { const n = await askText('Rename chapter', ch.name); if (n) cmd('chapter.rename', { id: ch.id, name: n }); } },
        { icon: 'music', label: 'Chapter ambience', disabled: !ch.maps.length || (chapterOfMap(S.editMapId) || {}).id !== ch.id, action: () => { const b = els.rail.querySelector('[data-id="sound"]'); openPop('sound', b); } }, // (YB10: never another chapter's ambience)
        { icon: 'chevron-up', label: 'Move chapter up', disabled: chapters()[0] === ch, action: () => moveChapter(ch.id, -1, r, 'Move chapter up') },
        { icon: 'chevron-down', label: 'Move chapter down', disabled: chapters()[chapters().length - 1] === ch, action: () => moveChapter(ch.id, 1, r, 'Move chapter down') },
        '-',
        { icon: 'trash', label: `Delete ${ch.name}`, danger: true, disabled: chapters().length <= 1, tip: chapters().length <= 1 ? 'A campaign needs at least one chapter' : null, action: async () => { if (await chapterDeleteOk(ch)) structural('chapter.remove', { id: ch.id }); } }); // (YC26) (audit YA39: the greyed line says why)
    }
    const gone = (S && S.campaign && S.campaign.deleted) || []; // (YT7: deleted since the campaign was opened)
    if (gone.length) items.push('-', { header: 'Deleted maps' }, ...gone.map((d) => ({ icon: 'arrow-back-up', label: `Restore ${d.name}`, action: () => structural(`${d.kind}.restore`, { id: d.id }).then((x) => { if (x && x.ok) toast(x.label || 'Restored', { ms: 1800 }); }) })));
    items.push('-', { icon: 'file-search', label: 'Missing files …', action: () => openMissing() });
    openMenu(r.left, r.top, items, { above: r, stays: true }); // (YC33: 8 px above its button, measured)
  }
  // (audit YA8) the menu stays open on Move up / down: the chapter moves on with each click, the line keeps the focus
  async function moveChapter(id, dir, rect, label) {
    const at = () => chapters().findIndex((c) => c.id === id);
    const was = at();
    await cmd('chapter.move', { id, dir });
    for (let i = 0; i < 30 && at() === was; i++) await new Promise((res) => setTimeout(res, 16)); // (the new order is on its way)
    if (document.querySelector('#menu.on')) return; // (another menu opened meanwhile)
    chapterMenu({ getBoundingClientRect: () => rect });
    const lines = [...document.querySelectorAll('#menu.on .menu-item')].filter((x) => !x.disabled);
    const b = lines.find((x) => x.textContent.trim() === label) || lines.find((x) => /^Move chapter/.test(x.textContent.trim())); // (at the end: the other way)
    if (b) b.focus({ preventScroll: true });
  }

  // =====================================================================
  // Top bar (prep vs live, grid matching, aiming), table controls, frame
  // =====================================================================
  // (audit YA39) a map without a picture would put an empty grid on the TV: Send to table waits for one (it stays in its place)
  const noPicSend = (b) => { if (S && S.map && !S.map.bg && !S.map.os) { b.disabled = true; b.dataset.tip = 'Give the map a picture first'; } return b; };
  function renderTopbar() {
    const t = els.topbar;
    // (Speed 9, WI8: it was emptied and built anew on every state, so a press on Send to table that began on the old
    // button and ended on the new one did nothing. Its buttons read what they need when they are pressed, so the bar
    // is built only when what it shows is another thing)
    const sig = JSON.stringify([ui.align ? [!!(S && S.map && Geom.isHex(grid())), ui.align.cells] : 0, ui.momentAim || 0, !!ui.trigPlace, !!ui.trigPick, ui.netPick ? ui.netPick.kind : 0, ui.aimFrom ? [1, ui.spell && ui.spell.name] : 0,
      S && S.map ? [S.map.id, S.map.name, isLive(), S.table && S.table.liveName, !!(S.map.fog && S.map.fog.enabled), !!(S.map.bg || S.map.os)] : 0,
      S && S.table ? [!!S.table.open, !!S.table.blackout, S.table.title || '', S.atlas && S.atlas.on || ''] : 0]); // (YU16: what the players see)
    if (t.dataset.sig === sig) return;
    t.dataset.sig = sig;
    t.innerHTML = '';
    if (ui.align) {
      const hex = S.map && Geom.isHex(grid());
      const cells = h('output', {}, String(ui.align.cells));
      t.append(h('div', { class: 'bar bar-mode' },
        iconEl('ruler-2'),
        h('span', {}, hex ? 'Drag from the centre of a printed hex to the centre of the hex' : 'Drag diagonally from a corner of a printed square across'),
        h('button', { class: 'icon-btn', 'aria-label': 'Fewer', onclick: () => { ui.align.cells = Math.max(1, ui.align.cells - 1); renderTopbar(); } }, iconEl('minus')),
        cells,
        h('button', { class: 'icon-btn', 'aria-label': 'More', onclick: () => { ui.align.cells = Math.min(30, ui.align.cells + 1); renderTopbar(); } }, iconEl('plus')),
        h('span', {}, hex ? 'steps away in a straight row' : 'squares'),
        btn('Cancel', null, stopAlign, { kind: 'ghost', key: 'Esc' })));
      t.classList.add('on');
      return;
    }
    if (ui.momentAim) {
      const d = Moments.BY[ui.momentAim];
      t.append(h('div', { class: 'bar bar-mode' }, iconEl(d ? d.icon : 'target'), h('span', {}, `Click where the ${d ? d.label.toLowerCase() : 'effect'} should go`),
        btn('Cancel', null, () => aimMoment(null), { kind: 'ghost', key: 'Esc' })));
      t.classList.add('on');
      return;
    }
    // UI audit VD5: a trigger waiting for a click on the map says so here, with a way out (it stayed armed however
    // long, with a 2 s toast as its only sign, and took the next click meant for a token)
    if (ui.netPick) { // (6 Dec 2026: the Netrun panel waits for a click on the map)
      t.append(h('div', { class: 'bar bar-mode' }, iconEl('plug-connected'), h('span', {}, ui.netPick.kind === 'runner' ? "Click the runner's token" : 'Click doors, lights, cameras or tokens'),
        btn(ui.netPick.kind === 'runner' ? 'Cancel' : 'Done', null, () => Net.cancel(), { kind: 'ghost', key: 'Esc' })));
      t.classList.add('on');
      return;
    }
    if (ui.trigPlace || ui.trigPick) {
      t.append(h('div', { class: 'bar bar-mode' }, iconEl('bolt'), h('span', {}, ui.trigPlace ? 'Click the map where the trigger\'s mark goes' : 'Click on the map what this step is for'),
        btn(ui.trigPick ? 'Done' : 'Cancel', null, () => endTrigAim(), { kind: 'ghost', key: 'Esc' }))); // (YG40.3: picking says Done, as the panel does)
      t.classList.add('on');
      return;
    }
    if (ui.aimFrom) {
      t.append(h('div', { class: 'bar bar-mode' }, iconEl('wand'), h('span', {}, `Click where ${ui.spell.name} should point`), btn('Cancel', null, () => { ui.aimFrom = null; updateGhost(); renderTopbar(); }, { kind: 'ghost', key: 'Esc' })));
      t.classList.add('on');
      return;
    }
    if (!S || !S.map || isLive()) { t.classList.remove('on'); return; }
    const liveName = S.table.liveName;
    // (YU16.1: the same words as the table status: a blackout, a title, an atlas map or a closed table is what they see)
    const atlasOn = S.atlas && S.atlas.on ? (S.atlas.maps || []).find((x) => x.id === S.atlas.on) : null;
    const tb = S.table;
    const sees = !tb.open ? ' is not on the table. The table is closed.' : tb.blackout ? ' is not on the table. Players see black.' : tb.title ? ` is not on the table. Players see the title ${tb.title}.`
      : atlasOn ? ` is not on the table. Players see ${atlasOn.name}.` : liveName ? ` is not on the table. Players see ${liveName}.` : ' is not on the table yet.';
    t.append(h('div', { class: 'bar bar-prep' },
      iconEl('eye-off'),
      h('span', {}, h('b', {}, S.map.name), sees),
      Hotbar.offer(noPicSend(btn('Send to table', 'cast', () => sendMap(), { kind: 'primary', key: 'T', tip: 'Show this map on the table' })), doHot('send')), // (YS28: the table style's look plays, not always a fade)
      liveName ? btn('Back to the live map', 'arrow-back-up', () => cmd('table.live'), { kind: 'ghost', tip: `Edit ${liveName} again` }) : null,
      // YU1: a map whose fog is off shows all of itself the moment it is sent; the bar says so, with the fog a click away
      S.map.fog && !S.map.fog.enabled ? h('span', { class: 'prep-fog-off' }, iconEl('eye'), 'Fog off: they see all of it') : null,
      S.map.fog && !S.map.fog.enabled ? btn('Fog on', 'cloud-fog', () => cmd('fog.enabled', { enabled: true }), { kind: 'ghost', tip: 'Cover the map before it goes on the table' }) : null));
    t.classList.add('on');
  }

  // D4: Start the fight (Initiative panel, hotbar). Enemies still without a number: it asks to roll them first;
  // Yes (Enter) rolls and starts, No starts as it is
  async function startFight() {
    const go = async (roll) => {
      const x = await cmd('init.start', roll == null ? { ask: true } : { roll });
      if (x && (x.ask || (x.pcs && x.pcs.length))) return ask(x.ask, x.pcs || []);
      if (x && x.ok) toast('Round 1. Next turn: Enter'); else if (x && x.running) toast(x.error, { ms: 1800 }); else if (x && x.error) toast(x.error, { kind: 'error' }); // (YU13)
    };
    // YI3: players without a number are named; "Type them" opens the turn order with the keyboard in the first empty field
    const typeThem = () => {
      TB.openPanel('init');
      let n = 0;
      const look = () => { const f = [...document.querySelectorAll('.fp[data-id="init"] .ini-row.pc .ini-num')].find((x) => x.value === ''); if (f) f.focus(); else if (++n < 20) setTimeout(look, 50); };
      look();
    };
    const ask = (n, pcs) => {
      const names = pcs.length > 1 ? `${pcs.slice(0, -1).join(', ')} and ${pcs[pcs.length - 1]}` : pcs[0];
      const dlg = UI.dialog(n ? 'Roll the remaining enemies?' : 'Start the fight?', h('div', { class: 'stack' },
        n ? h('p', { class: 'hint' }, `${n} ${n === 1 ? 'enemy has' : 'enemies have'} no number yet.`) : null,
        pcs.length ? h('p', { class: 'hint ini-ask-pcs' }, `${names} ${pcs.length === 1 ? 'has' : 'have'} no number.`) : null,
        h('div', { class: 'modal-actions' },
          pcs.length ? h('button', { class: 'btn primary ini-ask-type', onclick: () => { dlg.close(); typeThem(); } }, iconEl('pencil'), 'Type them') : null,
          h('button', { class: 'btn ghost ini-ask-no', onclick: () => { dlg.close(); go(false); } }, n ? 'No, start' : 'Start anyway'),
          n ? h('button', { class: `btn ${pcs.length ? 'ghost' : 'primary'} ini-ask-yes`, onclick: () => { dlg.close(); go(true); } }, iconEl('dice'), 'Roll and start') : null)));
      const first = dlg.el.querySelector('.ini-ask-type') || dlg.el.querySelector('.ini-ask-yes'); if (first) first.focus(); // (Y/n: Enter rolls; with players missing, Enter goes to their fields)
    };
    return go(null);
  }

  // B1: Close sits right under Blackout and Mute; a slip of the mouse would shut the players' window mid-game
  function askCloseTable() {
    const dlg = UI.dialog('Close the table window?', h('div', { class: 'stack' },
      h('p', { class: 'hint' }, 'The players\' TV shows your desktop until you open it again. Blackout (B) only hides the map.'),
      h('div', { class: 'modal-actions' },
        h('button', { class: 'btn tc-close-keep', onclick: () => dlg.close() }, 'Cancel'), // (YT9.1: the way out on the left; YS23.2: always Cancel)
        h('button', { class: 'btn danger tc-close-go', onclick: () => { dlg.close(); cmd('table.close'); } }, iconEl('device-tv'), 'Close')))); // (YT20: also asked from Options → TV, where S may lag)
    const keep = dlg.el.querySelector('.tc-close-keep'); if (keep) keep.focus(); // (Enter right after the click keeps it open)
  }

  function renderTableCtl() {
    const c = els.tctl;
    const t = S.table;
    const atlasOn = S.atlas && S.atlas.on ? S.atlas.maps.find((x) => x.id === S.atlas.on) : null; // (Beta 3.11: a world or regional map lies over the battlemap)
    const status = !t.open ? (t.lost ? 'TV not found' : 'Table closed') : t.blackout ? 'Blacked out' : t.title ? `Title: ${t.title}` : atlasOn ? `On the table: ${atlasOn.name}` : t.loading ? 'Loading on the table …' : t.liveName ? `On the table: ${t.liveName}` : 'Table is dark';
    const cls = !t.open ? 'closed' : t.blackout ? 'black' : t.liveName ? 'live' : 'dark';
    let img = $('#tc-preview', c);
    if (!img) {
      c.innerHTML = '';
      // (YB15) click: a big preview at once; right-click: Options → TV; drag the corner: a bigger or smaller one here
      img = h('img', { id: 'tc-preview', alt: 'What the players see', 'data-tip': 'What the players see. Click: big preview. Right-click: TV settings',
        onclick: () => bigPreview(),
        oncontextmenu: (e) => { e.preventDefault(); App.openOptions('tv'); } });
      const grip = h('span', { class: 'tc-grip', 'data-tip': 'Drag to make the preview bigger or smaller', 'aria-label': 'Preview size' }, iconEl('arrows-diagonal'));
      grip.addEventListener('pointerdown', previewDrag);
      c.append(
        h('div', { class: 'tc-shot' }, img, h('button', { class: 'tc-look', onclick: lookOnce }, 'Look at the TV'), grip, h('span', { class: 'tc-fps', 'data-tip': 'Scene redraws per second on the TV. Idle means no continuous scene effects' }),
          h('button', { class: 'tc-low', hidden: true, 'aria-label': 'Map performance lowered', onclick: () => App.openOptions('perf', 'Map limit') }, iconEl('gauge'))), // (Glinn 26 Dec 2026)
        h('div', { class: 'tc-status' }, h('span', { class: 'dot' }), h('span', { class: 'tc-text ellipsis' }),
          h('button', { class: 'icon-btn small tc-title-off', 'aria-label': 'Take the title off the table', 'data-tip': 'Take the title off the table (sending a map does it too)', onclick: () => cmd('title.show', { on: false }) }, iconEl('x'))),
        h('div', { class: 'tc-btns' },
          Hotbar.offer(h('button', { class: 'btn tc-black', 'data-key': 'B', onclick: () => cmd('table.blackout') }, iconEl('screen-share-off'), h('span', {}, 'Blackout')), doHot('blackout')),
          Hotbar.offer(h('button', { class: 'btn tc-quiet', 'data-key': 'Shift B', onclick: () => cmd('sound.quiet') }, iconEl('volume'), h('span', {}, 'Mute')), doHot('quiet')),
          h('button', { class: 'btn tc-rec', onclick: (e) => recClick(e.currentTarget) }, iconEl('movie'), h('span', {}, 'Record')), // (4 Dec 2026)
          h('button', { class: 'btn tc-open', onclick: () => (S.table.open ? askCloseTable() : cmd('table.toggle')) }, iconEl('device-tv'), h('span', {}, 'Open'))),
        h('div', { class: 'tc-hud' }), // (Beta 3.15: sorted by colour: combat, what is on the TV, the rest; Spotify last)
        h('div', { class: 'tc-moments' }),
        h('div', { class: 'tc-spotify' }));
      setPreviewWidth(previewW, false);
    }
    renderMomentsHud($('.tc-moments', c));
    Spot.renderNow($('.tc-spotify', c));
    Tools.renderHud($('.tc-hud', c));
    c.className = cls;
    $('.tc-text', c).textContent = status;
    $('.tc-title-off', c).hidden = !(t.open && t.title && !t.blackout);
    const black = $('.tc-black', c);
    black.classList.toggle('on', t.blackout);
    black.dataset.tip = !t.open ? 'Open the table first' : t.blackout ? 'Show the table again' : 'Hide the map; dice and countdowns still show'; // (audit YO4; YS3: greyed, the tip says why)
    black.disabled = !t.open;
    black.lastChild.textContent = t.blackout ? 'Show' : 'Blackout'; // (YU14.6: while black the button says what it does; the icon stays)
    const quiet = $('.tc-quiet', c);
    const q = !!(S.sound && S.sound.quiet);
    quiet.disabled = !t.open; // (YB15: greyed, not gone, while the table is closed: the buttons stay put)
    if (quiet.dataset.q !== `${q}${t.open}`) {
      quiet.dataset.q = `${q}${t.open}`;
      quiet.classList.toggle('on', q);
      quiet.replaceChildren(iconEl(q ? 'volume-off' : 'volume'), h('span', {}, q ? 'Unmute' : 'Mute'));
      quiet.dataset.tip = !t.open ? 'Open the table first' : q ? 'Bring the table\'s sound back' : 'Fade all table sound out, for talk out of the game';
    }
    recSync(t);
    const open = $('.tc-open', c);
    open.lastChild.textContent = t.open ? 'Close table' : 'Open table'; // (YU14.6)
    open.dataset.tip = t.open ? 'Close the table window' : 'Open the table window on the TV';
    $('.tc-shot', c).hidden = !t.open; sleepShot();
    { const st = S.settings || {}; const b = $('.tc-low', c); b.hidden = !t.liveMapId || !st.liveQuality || st.liveQuality === (st.quality || 'high'); b.dataset.tip = `Map performance lowered: ${st.liveQuality === 'low' ? 'Low' : 'Medium'}`; }
    if (!$('.fl-col', c) && S && S.editMapId) floorCol(); // (the box built anew: the floor column back into it)
  }

  // ---------- Record a loop of the TV (Glinn, 4 Dec 2026) ----------
  // The TV box's Record: 10, 20 or 30 s of what the TV shows become an MP4 that loops without a jump
  // (main: loop-record.js). While it records, the button counts down and a click stops it.
  let loopNow = null; // { at, of } while recording
  function recSync(t = S && S.table) {
    const b = document.querySelector('#table-ctl .tc-rec'); if (!b || !t) return;
    b.disabled = (!t.open || !!t.blackout) && !loopNow; // (YB15: greyed, not gone, while the table is closed)
    const rec = !!loopNow; const left = rec ? Math.max(0, Math.ceil((loopNow.of || 0) - (loopNow.at || 0))) : 0;
    const sig = rec ? `r${left}` : !t.open ? 'closed' : b.disabled ? 'off' : 'idle'; // (YS3: greyed in a blackout, the tip says why)
    if (b.dataset.sig === sig) return;
    b.dataset.sig = sig;
    b.classList.toggle('on', rec);
    b.replaceChildren(iconEl(rec ? 'player-stop' : 'movie'), h('span', {}, rec ? `${left} s` : 'Record'));
    b.dataset.tip = rec ? 'Recording what the TV shows. Click to stop' : !t.open ? 'Open the table first' : b.disabled ? 'Not during a blackout' : 'Record a loop of what the TV shows, as a video';
  }
  function recClick(btn) {
    if (loopNow) { cmd('loop.cancel'); return; }
    const r = btn.getBoundingClientRect();
    let last = 20; try { last = Number(localStorage.getItem('loopSeconds')) || 20; } catch {}
    openMenu(r.left, r.bottom + 6, [{ header: 'Record a loop' }, ...[10, 20, 30].map((n) => ({ label: `${n} seconds`, checked: n === last, action: () => { try { localStorage.setItem('loopSeconds', String(n)); } catch {} startLoop(n); } }))]); // (YB15: the length used last is ticked)
  }
  async function startLoop(n) {
    const r = await cmd('loop.record', { seconds: n });
    if (!r || !r.ok) toast((r && r.why) || 'Could not record the TV');
  }
  function loopNews(m) {
    loopNow = m && m.state === 'rec' ? m : null;
    if (m && m.state === 'done') toast(`Saved: ${m.name}`, { ms: 10000, action: { label: 'Show in folder', run: () => cmd('loop.reveal', { file: m.file }) } });
    if (m && m.state === 'fail' && m.why !== 'cancelled') toast(`Recording stopped: ${m.why}`, { ms: 7000 });
    recSync();
  }

  // ---------- maps arrive at real size (grid-detect.js) ----------
  async function pinBackground(p) {
    if (p.scale == null || !S || !S.map) { cmd('bg.pin', p); return; }
    const m = S.map; const bg = m.bg;
    const node = view.bgNode;
    let found = GridDetect.fromName(bg && bg.name, p.nw, p.nh);
    if (!found && node) {
      // a video map needs a picture to look at first
      if (node.kind === 'video' && node.el.readyState < 2) await new Promise((r) => { const t = setTimeout(r, 2500); node.el.addEventListener('loadeddata', () => { clearTimeout(t); r(); }, { once: true }); });
      if (view.bgNode === node) found = GridDetect.fromImage(node.el, p.nw, p.nh);
    }
    if (!S.map || S.map.id !== m.id || view.bgNode !== node) return; // the map changed meanwhile: it is pinned there
    if (!found) {
      const r0 = await cmd('bg.pin', p);
      if (!r0 || !r0.ok || r0.lined) return; // (another picture is there meanwhile: it is pinned itself) (Floors: lined up with a floor of the stack, its grid with it)
      // (YC2) no grid found in the name or the picture: say so, and offer Fit (not when a walls file brought the grid)
      const g0 = S.map && S.map.id === m.id ? S.map.grid : null;
      if (g0 && g0.show && !g0.file) toast('Grid not found', { ms: 8000, action: { label: 'Match the grid', run: () => (S.map && S.map.id === m.id ? fitGridNow() : toast('Another map is open now')) } });
      return;
    }
    // one square = one inch on the table at the map's zoom; centred, or from its top left when bigger than the table
    const z = m.view.zoom || 1;
    const sc = 1 / z / found.cell;
    const w = p.nw * sc; const hh = p.nh * sc;
    const tr = view.tableRectInMap();
    const x = round(tr.x + Math.max(0, (tr.w - w) / 2), 4); const y = round(tr.y + Math.max(0, (tr.h - hh) / 2), 4);
    const r1 = await cmd('bg.pin', { mapId: p.mapId, path: p.path, x, y, scale: sc, nw: p.nw, nh: p.nh });
    if (!r1 || !r1.ok || r1.lined) return; // (Floors: lined up with a floor of the stack: its place and grid, no grid of its own, no Real size)
    const g = 1 / z;
    await cmd('grid.update', { mapId: p.mapId, pic: p.path, type: 'square', angle: 0, matched: true, size: round(g, 5), ox: round(x + found.ox * sc, 4), oy: round(y + found.oy * sc, 4) });
    ui.realSize = { mapId: m.id, how: found.how, cols: found.cols, rows: found.rows };
    // (YC32) one short line over the hotbar; the rest in the button's tip
    toast(`Real size: ${found.cols} × ${found.rows} squares`,
      { ms: 8000, action: { label: 'Fit to table instead', tip: `One inch each, ${found.how === 'name' ? 'from the file name' : 'from the grid on the map'}`, run: () => (S.map && S.map.id === m.id ? fitTable() : toast('Another map is open now')) } });
  }

  // ---------- the table preview: three sizes here, and a big floating one ----------
  const PREVIEW_W = [212, 340, 480]; // width of the table controls: small, medium, large
  let previewW = 212;
  try { const v = Number(localStorage.getItem('previewW')); if (PREVIEW_W.includes(v)) previewW = v; } catch {}
  function setPreviewWidth(w, snap = true) {
    const ww = snap ? PREVIEW_W.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a)) : clamp(w, PREVIEW_W[0], PREVIEW_W[PREVIEW_W.length - 1]);
    els.tctl.style.width = `${Math.round(ww)}px`;
    els.tctl.dataset.size = ww <= 230 ? 'small' : ww <= 400 ? 'medium' : 'large';
    if (snap) { previewW = ww; try { localStorage.setItem('previewW', String(ww)); } catch {} }
    sendPreviewSize();
    placeFpsAsk();
    clearOfPop();
  }
  // the picture comes as wide as it is shown (sharper when bigger), and quicker while the big one is open
  // (24 Dec 2026) Potato PC on the GM screen: a click on "Look at the TV" brings one picture, for 15 s
  let lookUntil = 0;
  function lookOnce() {
    lookUntil = Date.now() + 15000; sendPreviewSize(true);
    setTimeout(() => { if (Date.now() >= lookUntil) sleepShot(); }, 15050);
  }
  function sleepShot() { const e = $('.tc-shot', els.tctl); if (e) e.classList.toggle('asleep', !!(S && S.settings && S.settings.dmDetail < 0) && (Date.now() >= lookUntil || e.classList.contains('asleep'))); }
  function sendPreviewSize(now = false) {
    const big = Floats && Floats.isOpen('preview');
    const shown = big ? 960 : (els.tctl.getBoundingClientRect().width || previewW) - 16;
    // (Second Builder, second-conversation-stage: as wide as the small TV in Conversation, and quicker while someone talks)
    const talkW = typeof TalkStage === 'object' && Floats && Floats.isOpen('talk') ? TalkStage.wantWidth() : 0;
    ts.previewSize({ width: Math.round(Math.min(1280, Math.max(shown * (window.devicePixelRatio || 1), talkW))), fast: big || (talkW > 0 && !!(S && S.talk)), on: big || talkW > 0, now: now === true });
  }
  function previewDrag(e) {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const g = e.currentTarget;
    g.setPointerCapture(e.pointerId);
    const x0 = e.clientX; const w0 = els.tctl.getBoundingClientRect().width;
    els.tctl.classList.add('sizing');
    const move = (ev) => setPreviewWidth(w0 + (x0 - ev.clientX), false); // the controls sit at the right: drag left to grow
    const up = (ev) => {
      g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up);
      els.tctl.classList.remove('sizing');
      setPreviewWidth(w0 + (x0 - ev.clientX), true);
      if (Floats) Floats.avoidPreview(); // (B2: a bigger preview pushes the panels it reaches aside)
    };
    g.addEventListener('pointermove', move); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
  }
  // a big preview as a floating panel: drag it anywhere (the second screen of a laptop, say)
  function bigPreview() {
    Floats.show({ id: 'preview', title: 'The table', icon: 'picture-in-picture', build: () => {
      const im = h('img', { class: 'big-preview', alt: 'What the players see', src: lastPreview || '' });
      return h('div', { class: 'stack' }, im);
    } });
    sendPreviewSize();
  }
  // moments that stay until stopped (gas, dread ...): one row under the preview to stop them
  function renderMomentsHud(box) {
    const on = ((S && S.moments) || []).filter((m) => !m.stop && !(Moments.BY[m.id] || {}).dur);
    const sig = on.map((m) => m.key).join();
    if (box.dataset.sig === sig) return;
    const had = new Set((box.dataset.sig || '').split(','));
    box.dataset.sig = sig;
    box.innerHTML = '';
    for (const m of on) {
      const d = Moments.BY[m.id];
      box.append(h('div', { class: `hud-row hud-moment c-pale${had.has(m.key) ? '' : ' arrive'}` }, iconEl(d.icon), h('span', { class: 'grow ellipsis' }, `${d.label} is on`),
        h('button', { class: 'icon-btn', 'aria-label': `Stop ${d.label}`, 'data-tip': `Stop ${d.label}`, onclick: () => cmd('moment.stop', { id: m.key }) }, iconEl('player-stop'))));
    }
  }

  // ---------- library files that moved or were deleted ----------
  // on opening a campaign; 4.6.2: also when you come back to Tablescape (a file renamed in the folder meanwhile) and
  // when a picture can't be loaded. Then it only speaks up for files that went missing since it last said so.
  let toldMissing = new Set(); let toldFor = null; let checking = Promise.resolve();
  function checkMissing(quiet = false) { checking = checking.then(() => checkMissingNow(quiet)).catch(() => {}); return checking; } // one at a time
  async function checkMissingNow(quiet) {
    const list = await ts.app('missing.list');
    if (!Array.isArray(list)) return;
    ui.missingCount = list.length;
    Drawer.renderNav(); // (YR37: the Library's Missing shelf follows)
    const camp = S && S.campaign ? `${S.campaign.id}:${S.campaign.opened}` : null; // (each opening of a campaign tells once)
    if (camp !== toldFor) { toldFor = camp; toldMissing = new Set(); }
    const fresh = list.filter((m) => !toldMissing.has(m.key));
    toldMissing = new Set(list.map((m) => m.key));
    if (!fresh.length) return;
    // 4.10.1: files a map or the music uses are a problem; those only kept on a Ready list (or the Tonight tray) are
    // shortcuts to files deleted from the library on purpose, most likely: a quiet word and one click to tidy up
    const used = fresh.filter((m) => !m.onlyLists); const listed = fresh.filter((m) => m.onlyLists);
    if (used.length) {
      const all = list.filter((m) => !m.onlyLists).length;
      const one = used[0];
      const what = used.length === 1
        ? `Missing: ${one.file}${one.uses && one.uses.length ? ` (${one.uses[0]}${one.uses.length > 1 ? ` and ${one.uses.length - 1} more` : ''})` : ''}`
        : `${used.length} files this campaign uses are missing${all > used.length ? ` (${all} in all)` : ''}`;
      toast(what, { kind: 'error', ms: 10000, action: { label: 'Find them', run: openMissing } });
    }
    if (listed.length) {
      const where = [...new Set(listed.flatMap((m) => m.uses.map((u) => u.replace(/: Ready \((Tokens|Talk)\)$/, ''))))];
      const onWhat = where.length === 1 ? `the Ready list of ${where[0]}` : 'Ready lists';
      toast(`${listed.length === 1 ? `${listed[0].file} is` : `${listed.length} files on ${onWhat} are`} no longer in the library${listed.length === 1 ? ` (on ${onWhat})` : ''}`,
        { ms: 12000, action: { label: 'Take them off', run: () => forgetMissing(listed.map((m) => m.key)) } });
      const el = [...document.querySelectorAll('.toast')].pop(); if (el) el.dataset.missLists = '1'; // (it goes once they are taken off elsewhere)
    }
  }
  // 4.10.1: missing files off the Ready lists and the Tonight tray (with undo: the lists as they were)
  async function forgetMissing(keys) {
    // (bug hunt GM1, 30 Nov 2026: only tokens and portraits were kept here, and Undo then set all four lists: every
    // chapter's Ready handouts and Ready other were emptied by it)
    const before = chapters().map((c) => ({ id: c.id, ready: c.ready ? Object.fromEntries(Ready.KINDS.map((k) => [k, (c.ready[k] || []).map((x) => ({ path: x.path }))])) : null }));
    const r = await ts.app('missing.forget', { keys });
    document.querySelectorAll('.toast[data-miss-lists]').forEach((x) => x.remove());
    if (!r || !r.count) return r;
    toast(`${r.count} taken off the Ready list${r.count === 1 ? '' : 's'}`, { ms: 4000, undo: async () => {
      for (const c of before) if (c.ready) for (const k of Ready.KINDS) if (Array.isArray(c.ready[k])) await cmd('ready.set', { chapterId: c.id, kind: k, items: c.ready[k] });
    } });
    return r;
  }
  let missT = 0;
  const checkMissingSoon = () => { clearTimeout(missT); missT = setTimeout(() => { if (S && S.campaign && S.screen === 'play') checkMissing(true); }, 600); };
  window.addEventListener('focus', checkMissingSoon);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkMissingSoon(); });
  async function openMissing() {
    const dlg = dialog('Missing files', UI.loader('Looking …'), { wide: true });
    const fill = async () => {
      const list = await ts.app('missing.list');
      ui.missingCount = list.length;
      Drawer.renderNav(); // (YR37)
      const keep = dlg.body.scrollTop; // (YR38: the list keeps its place after a fix)
      dlg.body.innerHTML = '';
      if (!list.length) { dlg.body.append(h('div', { class: 'dlg-row ok' }, h('div', { class: 'dlg-title' }, iconEl('check'), 'Every file this campaign uses is where it should be.'))); return; }
      const used = list.filter((m) => !m.onlyLists); const listed = list.filter((m) => m.onlyLists);
      if (used.length) dlg.body.append(h('div', { class: 'hint' }, 'These files were moved, renamed or deleted. Point each one at the file to use instead.'));
      // (YR38) after a folder was renamed: every file found once in the library is fixed with one click
      const sure = list.filter((m) => m.suggest && m.suggest.length === 1);
      if (sure.length > 1) dlg.body.append(h('div', { class: 'dlg-btns' }, h('button', { class: 'btn small primary miss-all', onclick: async () => {
        let n = 0;
        for (const m of sure) { const r = await ts.app('missing.relink', { key: m.key, path: m.suggest[0].path }); if (r && r.ok) n += 1; }
        toast(`${n} file${n === 1 ? '' : 's'} found again`); fill();
      } }, iconEl('check'), `Use all found (${sure.length})`)));
      // 4.10.1: the ones only kept on a Ready list (or the Tonight tray) come after, with a button to take them all off
      const rowFor = (m) => {
        const relink = async (p) => { const r = await ts.app('missing.relink', { key: m.key, path: p }); if (r && r.ok) { toast(`${m.file}: ${r.count} use${r.count === 1 ? '' : 's'} fixed`); fill(); } else if (r && r.error) toast(r.error, { kind: 'error' }); };
        dlg.body.append(h('div', { class: 'dlg-row' },
          h('div', { class: 'dlg-title' }, iconEl('alert-triangle'), h('span', { class: 'ellipsis' }, m.file)),
          h('div', { class: 'dlg-sub' }, `Used for ${m.uses.slice(0, 3).join(', ')}${m.uses.length > 3 ? ` and ${m.uses.length - 3} more` : ''}`),
          h('div', { class: 'dlg-btns' },
            ...m.suggest.map((x) => h('button', { class: 'btn small primary', 'data-tip': x.path, onclick: () => relink(x.path) }, iconEl('check'), `Use ${x.rel || x.path}`)),
            h('button', { class: 'btn small', onclick: () => relink(null) }, iconEl('folder'), 'Find it …'),
            m.onlyLists ? h('button', { class: 'btn small ghost', onclick: async () => { await forgetMissing([m.key]); fill(); } }, iconEl('x'), 'Take it off') : null)));
      };
      for (const m of used) rowFor(m);
      requestAnimationFrame(() => { dlg.body.scrollTop = keep; });
      if (listed.length) {
        dlg.body.append(h('div', { class: 'miss-lists' },
          h('div', { class: 'dlg-title' }, iconEl('bookmarks'), h('span', { class: 'grow' }, `Only on Ready lists (${listed.length})`),
            h('button', { class: 'btn small primary', onclick: async () => { await forgetMissing(listed.map((m) => m.key)); fill(); } }, iconEl('x'), 'Take them all off')),
          h('div', { class: 'hint' }, 'No map uses these; they are only on a Ready list. Take them off, or point one at its new file.')));
        for (const m of listed) rowFor(m);
      }
    };
    fill();
  }

  function placeFrame() {
    if (!S || !S.map) { els.frame.className = ''; return; }
    const r = view.frameRect();
    const sr = els.stage.getBoundingClientRect();
    Object.assign(els.frame.style, { left: `${r.left - sr.left}px`, top: `${r.top - sr.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    const live = isLive();
    const kind = !live ? 'prep' : S.table.blackout ? 'black' : S.table.open ? 'live' : 'closed';
    els.frame.className = `on ${kind}`;
    els.frame.querySelector('.frame-label').textContent = { prep: 'Prep', live: 'On the table', black: 'Blacked out', closed: 'Table closed' }[kind]; // (YB15: the same names everywhere)
  }
  // Beta 3.24 (a test): the TV's frame is grabbed by its tab and moved over the map, as in the Atlas. The map stays
  // where it is on your screen (your view follows the frame), the TV shows the part the frame is moved to.
  function grabFrame(e) {
    if (!S || !S.map || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const tab = e.currentTarget; try { tab.setPointerCapture(e.pointerId); } catch { /* */ }
    const v0 = { ...curView() }; const cam0 = { ...view.cam }; const x0 = e.clientX; const y0 = e.clientY;
    const k = 1 / ((cam0.s || 1) * view.ppi); const key = `frame-${Date.now()}`; let moved = false;
    tab.classList.add('grabbing');
    const mv = (ev) => {
      const dx = ev.clientX - x0; const dy = ev.clientY - y0;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      view.setCamera({ tx: cam0.tx + dx, ty: cam0.ty + dy });
      sendView(key, { x: v0.x - dx * k, y: v0.y - dy * k }, true, true);
    };
    const up = () => {
      tab.removeEventListener('pointermove', mv); tab.removeEventListener('pointerup', up); tab.removeEventListener('pointercancel', up);
      tab.classList.remove('grabbing');
      if (moved) finishView();
    };
    tab.addEventListener('pointermove', mv); tab.addEventListener('pointerup', up); tab.addEventListener('pointercancel', up);
  }

  function renderEmpty() {
    const e = els.empty;
    // (audit YA39) an empty chapter looked at while another chapter's map is open: its "no maps yet" card
    const vc = S && S.campaign && S.map ? viewChapter() : null;
    const mc = vc && chapterOfMap(S.map.id);
    const m = vc && !vc.maps.length && mc && mc.id !== vc.id ? null : S && S.map;
    const gone = !!(m && m.bg && !m.os && !m.broken && view && view.broken.has('bg')); // (YC7: the map's picture is not where it was; a drawn map's is painted again by itself)
    if (!S || !S.campaign || (m && (m.bg || m.os) && !m.broken && !gone)) { e.className = ''; e.innerHTML = ''; return; } // (Beta 3.22: a drawn map has no picture until something is drawn)
    e.className = 'on';
    e.innerHTML = '';
    if (gone) {
      e.append(h('div', { class: 'empty-card broken' },
        h('h2', {}, iconEl('alert-triangle'), ` ${m.bg.name || 'The picture'} ${m.bg.missing ? 'is missing' : 'cannot be shown'}`), // (the file is there, but damaged or of a kind the app cannot play)
        m.bg.missing ? null : h('p', {}, m.bg.kind === 'video' ? 'The video is damaged, or its format does not play here. MP4 (H.264) and WebM do.' : 'The picture is damaged, or not a picture.'),
        h('div', { class: 'ctl-row' },
          m.bg.missing ? btn('Find missing files', 'file-search', () => openMissing(), { kind: 'primary' }) : null,
          btn('Pick another picture', 'photo', () => Drawer.open({ filter: 'maps', purpose: 'replace' })))));
      return;
    }
    if (m && m.broken) { // Beta 1: the map's file could not be read; nothing is written over it until you decide
      e.append(h('div', { class: 'empty-card broken' },
        h('h2', {}, iconEl('alert-triangle'), m.absent ? ' This map\'s file is not there' : ` ${m.name || 'This map'}: its file is damaged`),
        h('p', {}, m.absent ? 'The campaign names this map, but its file is not in the campaign\'s folder. If the folder is still being synced, close the campaign and open it again once the sync is done. Or bring an earlier version of the campaign back, or start this map over.'
          : 'It could not be read (half written, or changed by hand). Bring an earlier version of the campaign back, or start this map over.'),
        h('div', { class: 'ctl-row' },
          btn('Backups', 'history', () => Home.earlier({ id: S.campaign.id, name: S.campaign.name }), { kind: 'primary' }),
          btn('Start it over', 'eraser', () => {
            // (YT9.2: the same question as every other: Enter keeps it, Tab starts at Keep it)
            UI.confirm(m.absent ? 'Start this map over?' : `Start ${m.name} over?`, m.absent ? 'An empty map takes its place. If its file still comes later, it is written over.' : 'The damaged file is written over with an empty map. An earlier version of the campaign can still bring it back.', { ok: 'Start over' })
              .then((yes) => { if (yes) cmd('map.reset', { id: m.id }); });
          }))));
      return;
    }
    e.append(h('div', { class: 'empty-card' },
      h('h2', {}, m ? (m.floor ? 'Pick a picture for this floor' : 'This map has no background yet') : 'This chapter has no maps yet'),
      h('p', {}, m ? 'Pick a map from your library, or drop an image or video file here.' : 'Add the first map for this chapter.'),
      h('div', { class: 'ctl-row' },
        m ? btn('Open library', 'photo', () => Drawer.open({ filter: 'maps', purpose: 'replace' }), { kind: 'primary', key: 'L' })
          : btn('Add map', 'plus', (ev) => addMapMenu(ev && ev.currentTarget, viewChapter() && viewChapter().id), { kind: 'primary' }),
        m ? btn('Choose a file', 'folder', async () => { const mapId = m.id; const r = await ts.library('import', { cat: 'maps' }); if (r && r.ok && r.items[0]) cmd('bg.set', { mapId, path: r.items[0].path }); else if (r && r.error) toast(r.error, { kind: 'error' }); }, { tip: 'Pick a map anywhere on this computer: it is copied into the library' }) : null,
        m ? btn('Draw it', 'pencil', () => drawThisMap(), { kind: 'em-draw', tip: 'Make this a drawn map and draw it' }) : null))); // (YC13)
  }
  // (YC13) the empty map itself becomes a drawn one, and Draw opens on it (no second map left behind)
  async function drawThisMap() {
    const m = S && S.map;
    if (!m) return;
    if (!m.os) { const r = await cmd('os.start', { mapId: m.id }); if (!r || r.ok === false) return; }
    for (let i = 0; i < 40 && !(S.map && S.map.id === m.id && S.map.os); i++) await new Promise((ok) => setTimeout(ok, 50));
    setTool('oldschool');
    openPop('oldschool');
  }
  // (1 Jan 2027, Glinn: "Load UVTT file -> Fill sections based on walls") a map with a picture becomes a drawn one: the
  // picture lies under the drawing where it was, its walls and doors are there, and Draw opens with the bucket in hand
  async function drawOver() {
    const m = S && S.map; const p = m && m.bg && view.bgPlacement(); if (!m || m.os || !p) return;
    if (view.bgTurn()) { toast('Turn the picture back to 0° first', { ms: 2400 }); return; }
    const r = await cmd('os.over', { mapId: m.id, x: p.x, y: p.y, w: p.w }); if (!r || r.ok === false) return;
    for (let i = 0; i < 40 && !(S.map && S.map.id === m.id && S.map.os); i++) await new Promise((ok) => setTimeout(ok, 50));
    if (!(S.map && S.map.os)) return;
    if (ui.os) Object.assign(ui.os, { gTab: false, fx: null, tex: false, tool: 'bucket', lastTerrain: 'bucket' });
    setTool('oldschool'); openPop('oldschool');
    toast('Draw over the map', { undo: () => cmd('history.undo', { mapId: r.mapId, step: r.step }) });
  }

  // =====================================================================
  // Selection card: token, spell area or effect
  // =====================================================================
  const ib = (iconName, label, onclick, o = {}) => h('button', {
    class: `icon-btn ${o.on ? 'on' : ''} ${o.danger ? 'danger' : ''} ${o.cls || ''}`, 'aria-label': label, 'data-tip': o.tip || label, 'data-key': o.key || null, onclick,
  }, iconEl(iconName));
  const cardSep = () => h('span', { class: 'card-sep' });
  // 4.10: Options → Tokens (main: tokenLook)
  const tokSet = () => (S && S.settings && S.settings.tokens) || { pic: Geom.PIC_DEFAULT, card: 'compact', ring: 'thin', snap: true };

  function cardTarget() {
    const many = groupPick();
    if (many) return { kind: 'group', item: { id: 'group' }, many };
    const tok = ui.selected && layer(ui.selected);
    if (tok && tok.role === 'token' && (ui.tool === 'select' || ui.tool === 'token' || ui.pickAny)) return { kind: 'token', item: tok };
    const sm = secOf(ui.selSec); // (8 Dec 2026: a security piece or cover, picked with Select)
    if (sm && (ui.tool === 'select' || ui.pickAny)) return { kind: 'sec', item: sm };
    const mk = Tools.cardTarget();
    if (mk) return mk.item && mk.item.kind === 'sec' ? { kind: 'sec', item: mk.item } : mk;
    if (ui.tool === 'asset' && ui.selAssets.length > 1) {
      const items = ui.selAssets.map(layer).filter(Boolean);
      if (items.length > 1) return { kind: 'assets', item: items[0], items };
    }
    if (ui.tool === 'fx' && ui.selFxs.length > 1) { // (XA7)
      const items = ui.selFxs.map(fxOf).filter(Boolean);
      if (items.length > 1) return { kind: 'fxs', item: items[0], items };
    }
    const sp = spellOf(ui.selSpell);
    if (sp && (ui.tool === 'select' || ui.tool === 'spell' || ui.pickAny)) return { kind: 'spell', item: sp };
    const f = fxOf(ui.selFx);
    if (f && f.preset === 'party' && ui.tool !== 'fx' && ui.tool !== 'party') return { kind: 'party', item: f }; // (5 Dec 2026: the marker's sheet, in Select and every Play tool; the Party panel shows it all already)
    if (f && ui.tool === 'fx') return { kind: 'fx', item: f };
    const a = ui.selAsset && layer(ui.selAsset);
    if (a && ui.tool === 'asset') return { kind: 'asset', item: a };
    return null;
  }
  // The card stays where it opened while only the item's size, turn or look changes, so + or Turn can be
  // clicked again and again. It moves along when the item is moved, the map is panned or zoomed, or
  // something else is selected.
  let cardPin = null; // { key, x, y }
  function cardPinKey(t, sr) {
    const items = t.kind === 'assets' || t.kind === 'fxs' ? t.items : [t.item];
    const ids = items.map((a) => a && a.id).join();
    const pos = items.map((a) => (a && a.x != null ? `${round(a.x, 3)},${round(a.y, 3)}${t.kind === 'asset' ? `,${a.w},${a.stretch || 1},${a.rotation || 0}` : ''}` : '')).join(';'); // (Beta 3.10: a picked asset's card keeps clear of its frame as it is sized, stretched or turned)
    const cam = view && view.cam ? `${round(view.cam.s, 4)},${Math.round(view.cam.tx)},${Math.round(view.cam.ty)}` : '';
    const mv = S.map.view ? `${S.map.view.x},${S.map.view.y},${S.map.view.zoom}` : '';
    return `${t.kind}|${ids}|${pos}|${cam}|${mv}|${Math.round(sr.width)}x${Math.round(sr.height)}|${popId || ''}`;
  }
  let secMarked = null; // (audit YJ15: the security piece picked with Select has the dashed outline on the map)
  function placeCard() {
    const c = els.card;
    const t = S && S.map ? cardTarget() : null;
    const secPick = t && t.kind === 'sec' && (ui.tool === 'select' || ui.pickAny) ? t.item.id : null;
    if (view && view.setSelectedMark && (secPick || (secMarked && view.selectedMark === secMarked))) view.setSelectedMark(secPick);
    secMarked = secPick;
    // Beta 3.68: a picked token has its sheet instead of the toolbar (5 Dec 2026: the party marker too)
    const many = t && t.kind === 'group' ? t.many : null;
    if (view) view.setPicks(many ? many.doors.map((w) => w.id) : [], many ? many.lights.map((f) => view.fxPos(f)) : []);
    placeSheet(t && (many || t.kind === 'token' || t.kind === 'party' || t.kind === 'sec') ? t : null);
    if (!t || many || t.kind === 'token' || t.kind === 'party' || t.kind === 'sec') { c.classList.remove('on'); c.innerHTML = ''; c.dataset.sig = ''; cardPin = null; return; }
    // (an asset's opacity is left out, so its slider in the card isn't rebuilt while it is dragged)
    const sigItem = t.kind === 'assets' ? t.items.map((a) => ({ ...a, opacity: 0, x: 0, y: 0 })) : t.kind === 'fxs' ? t.items.map((a) => ({ ...a, x: 0, y: 0 })) : t.kind === 'asset' ? { ...t.item, opacity: 0 } : t.item;
    const sig = JSON.stringify([t.kind, sigItem]);
    if (c.dataset.sig !== sig) {
      c.dataset.sig = sig;
      c.innerHTML = '';
      c.append(...(t.kind === 'spell' ? spellCard(t.item) : t.kind === 'asset' ? assetCard(t.item)
        : t.kind === 'assets' ? assetsCard(t.items) : t.kind === 'fxs' ? fxsCard(t.items) : t.kind === 'mark' ? Tools.card(t) : fxCard(t.item)));
    }
    const range = c.querySelector('.card-range input');
    if (range && document.activeElement !== range && !range.matches(':active')) range.value = t.item.opacity ?? 1;
    const tr = cardAnchor(t);
    if (!tr) { c.classList.remove('on'); cardPin = null; return; }
    c.classList.add('on');
    const sr = els.stage.getBoundingClientRect();
    const cr = c.getBoundingClientRect();
    const pinKey = cardPinKey(t, sr);
    if (cardPin && cardPin.key === pinKey) {
      c.style.left = `${clamp(cardPin.x, 8, Math.max(8, sr.width - cr.width - 8))}px`;
      c.style.top = `${clamp(cardPin.y, 8, Math.max(8, sr.height - cr.height - 8))}px`;
      return;
    }
    const gap = 10;
    let y = tr.top - sr.top - cr.height - gap;
    if (y < 60) y = tr.bottom - sr.top + gap;
    let x = clamp(tr.left - sr.left + tr.width / 2 - cr.width / 2, 8, sr.width - cr.width - 8);
    y = clamp(y, 8, sr.height - cr.height - 8);
    // keep clear of the table preview in the top right corner and of an open popover
    const tc = els.tctl.getBoundingClientRect();
    if (y < tc.bottom - sr.top + 6 && x + cr.width > tc.left - sr.left - 6) x = Math.max(8, tc.left - sr.left - cr.width - 10);
    if (popId) {
      const pr = els.pop.getBoundingClientRect();
      if (x < pr.right - sr.left + 8 && y + cr.height > pr.top - sr.top && y < pr.bottom - sr.top) x = pr.right - sr.left + 10;
    }
    c.style.left = `${x}px`;
    c.style.top = `${y}px`;
    cardPin = { key: pinKey, x, y };
  }
  function cardAnchor(t) {
    if (t.kind === 'token') return view.tokenPicRect(t.item.id);
    if (t.kind === 'asset') {
      // Beta 3.10: with its frame on, the card keeps clear of the whole frame (it lies turned, and the knob stands above it)
      const f = view.gizmoEl.querySelector(`.sv-gizmo[data-id="${t.item.id}"]`);
      if (!f) return view.assetRect(t.item.id);
      const rs = [f, ...f.querySelectorAll('.sv-grip')].map((x) => x.getBoundingClientRect());
      const l = Math.min(...rs.map((r) => r.left)); const tp = Math.min(...rs.map((r) => r.top));
      const r = Math.max(...rs.map((x) => x.right)); const b = Math.max(...rs.map((x) => x.bottom));
      return { left: l, top: tp, width: r - l, height: b - tp, bottom: b };
    }
    if (t.kind === 'mark') return Tools.cardAnchor(t);
    if (t.kind === 'assets') {
      const rs = t.items.map((a) => view.assetRect(a.id)).filter(Boolean);
      if (!rs.length) return null;
      const l = Math.min(...rs.map((r) => r.left)); const tp = Math.min(...rs.map((r) => r.top));
      const r = Math.max(...rs.map((x) => x.right)); const b = Math.max(...rs.map((x) => x.bottom));
      return { left: l, top: tp, width: r - l, height: b - tp, bottom: b };
    }
    if (t.kind === 'spell') {
      const { tpl } = view.spellGeom(t.item);
      const a = view.mapToScreen(tpl.bbox[0], tpl.bbox[1]); const b = view.mapToScreen(tpl.bbox[2], tpl.bbox[3]);
      return { left: a.x, top: a.y, width: b.x - a.x, height: b.y - a.y, bottom: b.y };
    }
    if (t.kind === 'fxs') { // (XA7: round all their markers)
      const rs = t.items.map((f) => view.handlesEl.querySelector(`.sv-handle[data-id="${f.id}"]`)).filter(Boolean).map((x) => x.getBoundingClientRect());
      if (!rs.length) return null;
      const l = Math.min(...rs.map((r) => r.left)); const tp = Math.min(...rs.map((r) => r.top));
      const r = Math.max(...rs.map((x) => x.right)); const b = Math.max(...rs.map((x) => x.bottom));
      return { left: l, top: tp, width: r - l, height: b - tp, bottom: b };
    }
    if (t.item && t.item.sign) { // (7 Dec 2026: a sign of letters: round its four corners, and clear of its marker above it)
      const P = [0, 2, 4, 6].map((i) => view.mapToScreen(t.item.sign.q[i], t.item.sign.q[i + 1]));
      const l = Math.min(...P.map((p) => p.x)); const tp = Math.min(...P.map((p) => p.y)) - 38; const r = Math.max(...P.map((p) => p.x)); const b = Math.max(...P.map((p) => p.y)) + 8;
      return { left: l, top: tp, width: r - l, height: b - tp, bottom: b };
    }
    const el = view.handlesEl.querySelector(`.sv-handle[data-id="${t.item.id}"]`);
    return el ? el.getBoundingClientRect() : null;
  }
  // (16 Dec 2026, travel maps) a token: rides on what goes with the map (by where it stands), always, or never
  function travelTokMenu(anchor, l) {
    const r = anchor.getBoundingClientRect();
    const now = l.goes === true ? true : l.goes === false ? false : null;
    openMenu(r.left, r.bottom + 6, [{ header: 'Travel' },
      { icon: 'sailboat', checked: now === null, label: 'By where it stands', tip: 'On a boat or cart it goes along', action: () => travelGoes(l, null) },
      { icon: 'route', checked: now === true, label: 'Goes with the map', action: () => travelGoes(l, true) },
      { icon: 'map-pin', checked: now === false, label: 'Stays on the ground', action: () => travelGoes(l, false) }]); // (audit MENU-21, TOKEN-16: the same words as its line in More)
  }
  // a token that changes size keeps sitting on the grid
  const snapFor = (l, size) => { const at = shownAt(l); return Geom.snap(grid(), at.x, at.y, size); }; // (audit TOKEN-2)
  // N5 (open point): Bigger and Smaller step through the D&D sizes (Tiny, Medium, Large, Huge, Gargantuan, then 6 and 8
  // squares) and keep the token on the grid, as the size menu does (half steps left it half a square off)
  const TOKEN_STEPS = () => (rules().squares ? [1, 2, 3, 4, 6, 8] : [0.5, 1, 2, 3, 4, 6, 8]); // (5 Dec 2026: no half square under Cyberpunk RED)
  const onHexes = () => !!(S && S.map && Geom.isHex(grid()));
  const sizeName = (n) => (rules().squares ? (onHexes() ? Geom.hexWord(n) : n === 1 ? 'One square' : `${n} × ${n} squares`) : PlayTools.sizeName(n));
  const sizeShort = (n) => (rules().squares ? String(n) : PlayTools.sizeShort(n));
  function stepSize(l, dir) {
    const cur = l.size || 1;
    const next = dir > 0 ? TOKEN_STEPS().find((v) => v > cur + 1e-6) : [...TOKEN_STEPS()].reverse().find((v) => v < cur - 1e-6);
    if (next == null) return null;
    return cmd('layer.update', { id: l.id, size: next, ...snapFor(l, next) });
  }
  // ---------- token names: rename one or all copies, and the name tag (Off / Only me / Players too) ----------
  const TAG_LOOK = { off: { label: 'No name tag', icon: 'tag', tip: 'Name tag: off' }, gm: { label: 'Name tag: only me', icon: 'tag', tip: 'Name tag on your screen only' }, all: { label: 'Name tag: players see it', icon: 'tag', tip: 'Name tag on the table too (not while the token is hidden)' } };
  const copiesOf = (l) => (map() ? map().layers.filter((x) => x.role === 'token' && x.path === l.path && !x.named) : []);
  async function renameToken(l) {
    const v = await askText(`Rename ${l.name}${l.n ? ` ${l.n}` : ''}`, `${l.name}${l.n ? ` ${l.n}` : ''}`, { ok: 'Rename', placeholder: 'Grimgor the Bold' });
    if (!v) return;
    // a name of its own: out of the numbering (Goblin 3 becomes "Grimgor", not "Grimgor 3")
    cmd('layer.update', { id: l.id, name: v, n: null, named: true, stepLabel: 'Rename' });
  }
  async function renameGroup(l, group) {
    const v = await askText(`Rename all ${group.length} ${l.name}`, l.name, { ok: 'Rename', placeholder: 'Goblin archer' });
    if (!v || v === l.name) return;
    cmd('layer.many', { patches: group.map((x) => ({ id: x.id, name: v })), stepLabel: 'Rename' }); // they keep their numbers
  }
  // =====================================================================
  // Prototype 17: a player's token. Its own toolbar (sight, the light they carry, darkvision, movement, HP) and,
  // from its name, the player panel. What it sees and carries belongs to the character (the whole campaign).
  // =====================================================================
  const pcOf = (l) => (l && S && S.pcTokens && S.pcTokens[l.id]) || null;
  const pcCard = (name) => ((S && S.chars) || []).find((c) => c.name === name) || null;
  // (5 Dec 2026: the carried lights are the ruleset's (fx-data.js RULE_BASE.light.carry, rules-cpred.js: a phone, a headlamp …,
  // in metres there); a character whose light is of another ruleset keeps it, FXDATA.carryOf knows them all)
  const carryList = () => lightRules().carry;
  const carryDef = (k) => (k === 'custom' ? { id: 'custom', label: 'Own light', icon: 'bulb' } : carryList().find((c) => c.id === k) || FXDATA.carryOf(k) || { id: 'none', label: 'None', icon: 'circle-off', bright: 0, dim: 0 });
  const carryKey = (k) => (k === 'custom' || FXDATA.carryOf(k) ? k : 'none');
  const carryTip = (k) => { const d = carryDef(k); return k === 'none' ? 'No light of their own' : k === 'custom' ? 'Their own bright and dim light' : `${d.label}: ${lightWord(d.bright, d.dim)}`; };
  const charSet = (name, patch) => cmd('char.set', { name, patch });
  const menuAt = (e) => { const r = e.currentTarget.getBoundingClientRect(); return [r.left, r.bottom + 6]; };
  // (YD16) an NPC's light chip: the same carried lights as a player's; the token carries a plain light of that kind
  const npcCarryOf = (lit) => { if (!lit) return {}; const L = carryList().filter((d) => d.id !== 'none'); const same = (d) => d.bright === lit.bright && d.dim === lit.dim; return L.find((d) => same(d) && d.id === lit.preset) || L.find(same) || L.find((d) => d.id === lit.preset) || {}; };
  function npcCarry(l, d) {
    const lit = tokenLight(l.id);
    if (d.id === 'none') { if (lit) undoable('fx.remove', { id: lit.id }, 'Light taken away'); return; }
    const own = Fixtures.kindOf('plain', d.id, lightRules()) === d.id; // (a carried light with no plain kind of its own, as Daylight: the steady Light)
    const p = Fixtures.defOf('plain', own ? d.id : Fixtures.kindOf('plain', 'light', lightRules()));
    const look = { preset: p.id, bright: d.bright, dim: d.dim, color: p.color, ...(p.cone ? { cone: p.cone, angle: 0 } : { cone: 0 }) };
    if (lit) { undoable('fx.update', { id: lit.id, ...look }, `${d.label} carried`); return; }
    undoable('fx.add', { kind: 'light', attachTo: l.id, x: l.x, y: l.y, ...look }, `${d.label} carried`);
    if (!map().light.darkness) toast('Shows in the dark', { action: { label: 'Night', run: () => setMood('night') } }); // (YD10.6: a button, not a menu path; YE27: it darkens the map right here)
  }
  // YE6: a player's darkvision on their Sight line, beside their light (as the party marker's sheet has it)
  function dvChip(name, c) {
    const dv = c.dark || 0;
    const tip = dvSwitch() ? 'Sees in the dark or not. Click to change' : 'Darkvision. Click to change';
    return h('button', { class: `ts-chip ${dv > 0 ? 'on' : ''} ts-dv`, 'data-tip': tip, 'aria-label': tip, onclick: (ev) => openMenu(...menuAt(ev), [{ header: `${name} ${dvSwitch() ? 'in the dark' : 'darkvision'}` },
      ...(dvSwitch() ? [[0, 'None'], [FXDATA.DARK_FAR, 'Sees in the dark']] : [[0, 'None'], [60, '60 ft'], [120, '120 ft']]).map(([v, label]) => ({ label, checked: dv === v, action: () => charSet(name, { dark: v }) })),
      '-', { icon: 'id-badge-2', label: 'Character card …', action: () => Characters.openEditor({ state: () => S, name }) }]) },
    iconEl('moon'), h('span', {}, dv ? dvWord(dv) : dvSwitch() ? 'Not in the dark' : 'No darkvision')); // (as on the party's sheet: the moon and "60 ft")
  }

  // (5 Dec 2026: the ruleset's list, fx-data.js CONDS_DND / CONDS_PF2; Pathfinder's valued ones are stored as "Clumsy 2")
  const condsOf = () => FXDATA.condsFor(rules().id);
  const condCls = (x) => `c-${FXDATA.condParts(x).name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`; // (YD27: its family colour; Clumsy 2 as Clumsy)

  // =====================================================================
  // Beta 3.68 (Glinn): the token sheet. It slides out from behind a picked token, at its edge, the same size at any
  // zoom. (17 Dec 2026, Glinn's style A) Two rows: its name, and its parts (a picture and a word each); a click on a part
  // folds out its choices under them, one at a time. A right-click opens the big list beside the token (tokGrid): what
  // is done with this token, and the parts again. The character card holds who a character is (darkvision, how far they
  // see, own light, speed, AC, max HP). Only on this screen.
  // =====================================================================
  // (D1, Glinn 17 Dec 2026: "We can track HP if wanted in the initiative window") no hit points or AC on a token's sheet
  const tokLabel = (l) => `${l.name}${l.n ? ` ${l.n}` : ''}`;
  const entryOf = (l) => (S.init && (S.init.entries || []).find((q) => (q.tokens || []).includes(l.id))) || null;
  function parseHp(t) {
    const s = String(t || '').trim().replace('−', '-'); let m;
    if ((m = s.match(/^([+-])\s*(\d+)$/))) return { delta: (m[1] === '-' ? -1 : 1) * Number(m[2]) };
    if ((m = s.match(/^(\d+)\s*\/\s*(\d+)$/))) return { cur: Number(m[1]), max: Number(m[2]) };
    if ((m = s.match(/^(\d+)$/))) return { cur: Number(m[1]) };
    return null;
  }
  // YD5: a small field in place of a sheet's bar or chip (Enter sets, Esc leaves), as in the turn order
  const HP_TIP = 'HP: type 12, 12/20 (with the maximum), -7 for damage, +5 for healing'; // (the turn order's words, toolbox.js)
  function inlineAsk(anchor, value, o = {}) {
    return new Promise((resolve) => {
      const inp = h('input', { type: 'text', class: 'ts-in', value: value ?? '', placeholder: o.placeholder || '', 'aria-label': o.label || '', 'data-tip': o.tip || null, inputmode: o.numeric ? 'numeric' : null, spellcheck: 'false' });
      let done = false;
      const end = (v) => { if (done) return; done = true; inp.remove(); anchor.style.display = ''; resolve(v); };
      inp.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') { ev.preventDefault(); end(inp.value.trim()); } else if (ev.key === 'Escape') { ev.preventDefault(); end(null); } });
      inp.addEventListener('blur', () => end(null));
      anchor.style.display = 'none'; anchor.after(inp); inp.focus(); inp.select();
    });
  }
  function toggleTurn(l) {
    const e = entryOf(l);
    if (e) return cmd('init.remove', { ids: [e.id] }).then((r) => { if (r && r.ok) toast(r.label, { undo: () => cmd(r.undo.type, r.undo.payload) }); });
    return cmd('init.addToken', { id: l.id }).then((r) => { if (r && r.ok) toast(r.label, { ms: 1800 }); else if (r && r.error) toast(r.error, { kind: 'error' }); });
  }
  // (YI33) the sheet's turn-order chip: its number, whose turn, and Take out last; a token not in it goes in with one click
  function turnMenu(l, anchor) {
    const e = entryOf(l);
    if (!e) { toggleTurn(l); return; }
    const r = anchor.getBoundingClientRect();
    const setNum = async () => {
      const t = anchor.isConnected ? await inlineAsk(anchor, e.init != null ? String(e.init) : '', { placeholder: '12', label: `${tokLabel(l)}: turn order`, tip: 'Its number in the turn order', numeric: true })
        : await askText(`${tokLabel(l)}: turn order`, e.init != null ? String(e.init) : '', { ok: 'Set', placeholder: '12', allowEmpty: true });
      if (t == null) return;
      const n = t.trim() === '' ? null : Math.round(Number(t.trim().replace(',', '.')) * 10) / 10;
      if (n != null && !Number.isFinite(n)) return;
      if (n !== e.init) cmd('init.set', { id: e.id, init: n });
    };
    const running = !!(S.init && S.init.running);
    openMenu(r.left, r.bottom + 4, [{ header: tokLabel(l) },
      { icon: 'hash', label: `Number: ${e.init ?? '–'}`, action: setNum },
      running ? { icon: 'player-play', label: 'Make it their turn', disabled: S.init.turn === e.id, action: () => cmd('init.update', { turn: e.id }) } : null,
      { icon: 'x', label: 'Take out of the turn order', danger: true, action: () => toggleTurn(l) }].filter(Boolean));
  }
  // (YI16) a token marked "Not in fights" stays out of the turn order for good; marking one that is in it takes it out
  function notInFights(l) {
    const on = !l.noFight; const e = entryOf(l);
    cmd('layer.update', { id: l.id, noFight: on, stepLabel: on ? 'Not in fights' : 'In fights' });
    if (on && e && !e.pc && e.tokens.length <= 1) cmd('init.remove', { ids: [e.id] });
  }
  // a player's phone: hand them to one, or take them from it
  const phoneOf = (name) => (((S.players || {}).phones || []).find((d) => d.char === name)) || null;
  function phoneMenu(anchor, name) {
    const v = S.players || {}; const ph = phoneOf(name);
    const free = (v.phones || []).filter((d) => d.char !== name);
    const r = anchor.getBoundingClientRect();
    openMenu(r.right + 6, r.top, [{ header: ph ? `Played on ${ph.name} (${ph.connected ? 'connected' : 'away'})` : `${name}: no phone` }, // (audit YM30: "Hand" is for a token in Player phones)
      ...(ph ? [{ icon: 'user-off', label: 'Take it from the phone', action: () => ts.players('assign', { id: ph.id, name: null }) }] : []),
      ...free.map((d) => ({ icon: 'device-mobile', label: `Move to ${d.name}${d.char ? ` (now ${d.char})` : ''}`, action: () => ts.players('assign', { id: d.id, name }) })),
      ...(!free.length && !ph ? [{ header: 'No phone has joined yet' }] : []),
      '-', { icon: 'device-gamepad-2', label: 'Player phones …', action: () => TB.openPanel('players') }]); // (YV21.2: also with moving on)
  }
  // (Glinn) More drops down out of its line: right under it, as wide as the line past its fade, unrolling downwards
  function openMore(l, anchor, items) {
    // (where the line ends up, also while it is still sliding out: its place in the lines, not its moving picture)
    const host = anchor.parentElement; const hr = host.getBoundingClientRect();
    const r = { left: hr.left + anchor.offsetLeft, top: hr.top + anchor.offsetTop, width: anchor.offsetWidth, bottom: hr.top + anchor.offsetTop + anchor.offsetHeight, right: hr.left + anchor.offsetLeft + anchor.offsetWidth };
    const flip = !!(sheetEl && sheetEl.classList.contains('left')); const FADE = 40;
    openMenu(r.left, r.bottom - 1, items || []); // (the party marker and a security piece; a token has its big list, tokGrid)
    const m = document.getElementById('menu');
    m.style.minWidth = `${Math.round(r.width - FADE)}px`;
    const mr = m.getBoundingClientRect();
    // (Glinn) its right edge in line with the line's (a wider menu reaches further left)
    m.style.left = `${Math.round(clamp((flip ? r.right - FADE : r.right) - mr.width, 4, innerWidth - mr.width - 4))}px`;
    void m.offsetWidth; m.classList.add('drop');
    moreOpenFor = l.id;
  }
  // a second click on More closes it: the menu closes itself on any press outside it, before the click arrives, so
  // whether it was open is noted first (window, capture: before the menu's own listener)
  let moreOpenFor = null; let moreWasOpen = false;
  window.addEventListener('pointerdown', (e) => {
    const on = !!document.querySelector('#menu.on');
    moreWasOpen = on && !!(e.target && e.target.closest && e.target.closest('#token-sheet .ts-more')) && moreOpenFor === sheetFor;
    if (!on) moreOpenFor = null;
  }, true);
  function clickMore(l, anchor, items) {
    if (moreWasOpen) { moreWasOpen = false; moreOpenFor = null; return; }
    openMore(l, anchor, items);
  }
  // (5 Dec 2026, Glinn's mockup) the party marker's sheet: like a token's. Its name (a click opens the Party panel),
  // then the light it carries, its darkvision and the grid lock as chips; More: hide, another party, the panel, remove.
  // In Select and every Play tool, so the Party tool is only needed to put a party down.
  // (YD25) the one eye on the name line of every sheet: token, security piece, party marker
  const hideBtn = (hidden, fn) => h('button', { class: `ts-hide ${hidden ? 'on' : ''}`, 'aria-pressed': String(!!hidden), 'aria-label': hidden ? 'Show to players' : 'Hide from players',
    'data-tip': hidden ? 'Hidden' : 'Seen', 'data-key': 'H', onclick: fn }, iconEl(hidden ? 'eye-off' : 'eye'));
  // (Glinn, 17 Dec 2026: "apply the same menu logic to the Party function") the party marker's sheet as a token's: its
  // name and one row of parts (the light it carries, its darkvision, the grid lock); a click on a part folds out its
  // choices. A right-click opens its big list (partyGrid). In Select and every Play tool, so the Party tool is only
  // needed to put a party down.
  function partyParts(f) {
    const carry = Party.carryOf(f) || 'none'; const C = Party.carries().find((c) => c.id === carry) || { ...carryDef(carry), tip: carryTip(carry) }; // (5 Dec 2026: the ruleset's lights; one of another keeps its name)
    const dv = f.darkvision || 0; const locked = f.snap !== false;
    return [
      { k: 'light', icon: carry === 'none' ? 'flame' : C.icon || 'flame', word: carry === 'none' ? 'Light' : C.label, on: carry !== 'none', tip: C.tip || 'The light they carry' },
      { k: 'vision', icon: 'moon', word: dv ? dvWord(dv) : 'Vision', on: dv > 0, tip: dv ? (dvSwitch() ? 'Sees in the dark' : `Darkvision ${dvWord(dv)}`) : dvSwitch() ? 'Not in the dark' : 'No darkvision' },
      { k: 'lock', icon: locked ? 'lock' : 'lock-open', word: locked ? 'Grid' : 'Free', on: locked, tip: locked ? `Locked to the grid: it jumps from ${cellWord()} to ${cellWord()}. Click to free it` : 'Moves freely. Click to lock it to the grid',
        run: () => { const on = !locked; const patch = { snap: on }; if (on) { const q = Geom.snap(grid(), f.x, f.y, 1); patch.x = round(q.x, 3); patch.y = round(q.y, 3); } cmd('fx.update', { id: f.id, ...patch }); } },
    ];
  }
  function partyFold(f, k) {
    const set = (patch) => cmd('fx.update', { id: f.id, ...patch });
    const tiles = (list, cols = 3) => h('div', { class: 'tsf-tiles', style: `grid-template-columns:repeat(${cols},minmax(0,1fr))` },
      ...list.map((x) => h('button', { class: `tsf-tile ${x.on ? 'on' : ''}`, dataset: { v: String(x.v) }, 'data-tip': x.tip || null, 'aria-pressed': String(!!x.on), onclick: x.run }, iconEl(x.icon), h('span', {}, x.label), x.sub ? h('small', {}, x.sub) : null)));
    const btn = (icon, label, run) => h('button', { class: 'tsf-btn', onclick: run }, iconEl(icon), h('span', {}, label));
    if (k === 'name') return [
      h('button', { class: 'tsf-row tsf-vis', role: 'switch', 'aria-checked': String(!f.hidden), onclick: () => set({ hidden: !f.hidden }) }, h('span', { class: 'grow' }, 'Seen on the map'), h('i', { class: `tsf-sw ${f.hidden ? '' : 'on'}` })),
      h('div', { class: 'tsf-btns' }, btn('pencil', 'Rename …', () => Party.renameParty(f)), btn('plus', 'Another party …', () => { setTool('party'); openPop('party'); Party.arm(true); }), btn('users-group', 'Party panel …', () => { setTool('party'); openPop('party'); }))];
    if (k === 'light') { const carry = Party.carryOf(f) || 'none'; return [tiles(Party.carries().map((c) => ({ v: c.id, icon: c.id === 'none' ? 'circle-off' : c.icon || 'flame', label: c.label, tip: c.tip, on: c.id === carry, run: () => set({ carry: c.id }) })))]; }
    if (k === 'vision') {
      const dv = f.darkvision || 0; const fromCards = Characters.darkvision(S);
      const opts = dvSwitch() ? [[0, 'None', 'eye'], [FXDATA.DARK_FAR, 'Sees in the dark', 'moon']] : [[0, 'None', 'eye'], [30, '30 ft', 'moon'], [60, '60 ft', 'moon'], [90, '90 ft', 'moon'], [120, '120 ft', 'moon'], [300, '300 ft', 'moon']];
      return [tiles(opts.map(([v, label, icon]) => ({ v, icon, label, on: dv === v, run: () => set({ darkvision: v }) })), dvSwitch() ? 2 : 3),
        fromCards && fromCards !== dv ? h('div', { class: 'tsf-btns' }, btn('id-badge-2', `From the character cards: ${dvSwitch() ? 'sees in the dark' : `${fromCards} ft`}`, () => set({ darkvision: fromCards }))) : null];
    }
    return [];
  }
  function partyLines(f) {
    const carry = Party.carryOf(f) || 'none'; const C = Party.carries().find((c) => c.id === carry) || { label: carryDef(carry).label };
    const rests = !!(S.map && Vision.markersIdle(S.map)); // (YE5: player tokens see for themselves: the marker rests)
    const open = foldOf(f); const out = [];
    out.push(h('div', { class: `ts-bar ts-name ${open === 'name' ? 'open' : ''}` }, h('button', { class: 'ts-namebtn', 'data-tip': 'Name, seen or hidden, the Party panel', 'aria-expanded': String(open === 'name'), onclick: () => setFold(f, 'name') },
      h('i', { class: 'ts-dot', style: `background:${f.color || '#ffcf8a'}` }), h('b', {}, f.name || 'Party'), h('small', {}, C.label.toLowerCase())),
    rests ? h('span', { class: 'ts-hidden ts-rests', 'data-tip': 'Player tokens see for themselves on this map' }, 'rests') : null,
    hideBtn(f.hidden, () => cmd('fx.update', { id: f.id, hidden: !f.hidden })))); // (YD25)
    out.push(h('div', { class: `ts-bar ts-parts ${rests ? 'resting' : ''}` }, ...partyParts(f).map((p) => h('button', { class: `ts-part ts-p-${p.k} ${p.on ? 'on' : ''} ${open === p.k ? 'open' : ''}`, 'data-tip': p.tip || null, 'aria-label': p.tip || p.word, 'aria-expanded': p.run ? null : String(open === p.k), onclick: p.run || (() => setFold(f, p.k)) },
      iconEl(p.icon), h('span', {}, p.word)))));
    if (open) out.push(h('div', { class: `ts-bar ts-fold ts-fold-${open}` }, h('div', { class: 'tsf-body' }, ...partyFold(f, open).filter(Boolean))));
    return out;
  }
  // the party marker's right-click: its big list
  function partyGrid(f) {
    closeTokGrid(); closeTokCard();
    const box = view.handlesEl.querySelector(`.sv-handle.party[data-id="${f.id}"]`); // (looked up now: picking it draws the handles anew)
    const foldTo = (k) => () => { selectFx(f.id); sheetHold = null; sheetFold = { id: f.id, k }; placeCard(); };
    const locked = f.snap !== false;
    showGrid(box, f.name || 'Party', [h('i', { class: 'ts-dot', style: `background:${f.color || '#ffcf8a'}` }), h('b', {}, f.name || 'Party')], [
      gridTile('flame', 'Light', foldTo('light')),
      gridTile('moon', 'Vision', foldTo('vision')),
      gridTile(locked ? 'lock-open' : 'lock', locked ? 'Free' : 'Grid', () => { const on = !locked; const patch = { snap: on }; if (on) { const q = Geom.snap(grid(), f.x, f.y, 1); patch.x = round(q.x, 3); patch.y = round(q.y, 3); } cmd('fx.update', { id: f.id, ...patch }); }, { tip: locked ? 'Moves freely' : 'Locked to the grid' }),
      gridTile(f.hidden ? 'eye' : 'eye-off', f.hidden ? 'Show' : 'Hide', () => cmd('fx.update', { id: f.id, hidden: !f.hidden }), { tip: 'Off the map for now: it stops seeing' }),
      gridTile('pencil', 'Rename', () => Party.renameParty(f)), // (YD30)
      gridTile('plus', 'Another party', () => { setTool('party'); openPop('party'); Party.arm(true); }),
      gridTile('users-group', 'Party panel', () => { setTool('party'); openPop('party'); }),
      gridTile('trash', 'Remove', () => { selectFx(null); undoable('fx.remove', { id: f.id }, `${f.name || 'Party'} removed`); }, { danger: true, key: 'Del' })]);
  }
  // (Glinn, 17 Dec 2026: style A of his click-through mock-up) a token's sheet is two rows: its name, and one row of
  // parts, a picture and a word each (what is set now). A click on a part folds out only that part, under its row; a
  // click on the name folds out the name's. A right-click opens the big list (tokGrid), whose parts fold out the same.
  let sheetFold = null; // { id, k }: the part folded out
  const foldOf = (l) => (sheetFold && sheetFold.id === l.id ? sheetFold.k : null);
  function setFold(l, k) { sheetFold = foldOf(l) === k ? null : { id: l.id, k }; placeCard(); }
  const shortSize = (n) => { const s = String(sizeName(n)).split(' / ').pop(); return s.length > 8 ? `${s.slice(0, 4)}.` : s; };
  function sheetParts(l) {
    const pc = pcOf(l); const c = pc ? pcCard(pc) || { name: pc, eye: true, carry: 'none' } : null;
    const carry = pc ? carryKey(c.carry) : null; const lit = pc ? null : tokenLight(l.id); const nd = lit ? npcCarryOf(lit) : null;
    const e = entryOf(l); const list = l.cond || []; const first = list.length ? FXDATA.condParts(list[0]).name : '';
    const mv = pc && ((S.players || {}).moves || {})[pc]; const counting = !!(pc && S.players && S.players.on && mv && mv.moved != null);
    const fl = !!l.fightLook;
    return [
      pc ? { k: 'sight', icon: 'eye-check', word: c.eye ? 'Sight' : 'No sight', on: !!c.eye, tip: c.eye ? 'Sight: reveals the fog by their own eyes' : 'Sight off' } : null,
      { k: 'light', icon: pc ? carryDef(carry).icon : lit ? nd.icon || 'flame' : 'flame', word: pc ? (carry === 'none' ? 'Light' : carryDef(carry).label) : lit ? nd.label || 'Light' : 'Light', on: pc ? carry !== 'none' : !!lit, tip: pc ? carryTip(carry) : lit ? nd.label || 'Carries a light' : 'No light' },
      pc && (c.card || {}).dark !== false ? { k: 'vision', icon: 'moon', word: c.dark ? dvWord(c.dark) : 'Vision', on: (c.dark || 0) > 0, tip: c.dark ? (dvSwitch() ? 'Sees in the dark' : `Darkvision ${dvWord(c.dark)}`) : dvSwitch() ? 'Not in the dark' : 'No darkvision' } : null,
      pc && c.fight ? { k: 'look', icon: fl ? 'swords' : 'user', word: fl ? 'Fight' : 'Normal', on: fl, tip: fl ? 'The fight picture. Click: the normal one' : 'The normal picture. Click: the fight one', run: () => cmd('layer.update', { id: l.id, look: fl ? 'normal' : 'fight', stepLabel: fl ? 'Normal look' : 'Fight look' }) } : null, // (11 Dec 2026, Glinn: a hand switch: one click)
      { k: 'conds', icon: 'tags', word: !list.length ? 'Conditions' : list.length === 1 ? first : `${first} +${list.length - 1}`, cls: list.length ? `ts-cond ${condCls(list[0])}` : '', tip: list.length ? list.join(', ') : 'No conditions' },
      { k: 'size', icon: 'arrows-maximize', word: shortSize(l.size || 1), tip: `Size: ${sizeName(l.size || 1)}` },
      { k: 'turn', icon: 'list-numbers', word: e ? (e.init != null ? `Turn ${e.init}` : 'In turn') : 'Turn', on: !!e, tip: e ? 'In the turn order' : 'Not in the turn order' },
      counting ? { k: 'move', icon: 'walk', word: `${mv.moved}/${mv.speed}`, on: true, tip: `${unit() === 'm' ? 'Metres' : 'Feet'} walked this turn` } : null,
    ].filter(Boolean);
  }
  // what a part folds out
  function foldBody(l, k, anchor) {
    const pc = pcOf(l); const c = pc ? pcCard(pc) || { name: pc, eye: true, carry: 'none' } : null;
    const tiles = (list, cols = 3) => h('div', { class: 'tsf-tiles', style: `grid-template-columns:repeat(${cols},minmax(0,1fr))` },
      ...list.map((t) => h('button', { class: `tsf-tile ${t.on ? 'on' : ''}`, dataset: { v: String(t.v) }, 'data-tip': t.tip || null, 'aria-pressed': String(!!t.on), onclick: t.run }, t.pre || (t.icon ? iconEl(t.icon) : null), h('span', {}, t.label), t.sub ? h('small', {}, t.sub) : null)));
    const sw = (label, on, run, cls = '') => h('button', { class: `tsf-row ${cls}`, role: 'switch', 'aria-checked': String(!!on), onclick: run }, h('span', { class: 'grow' }, label), h('i', { class: `tsf-sw ${on ? 'on' : ''}` }));
    const btn = (icon, label, run, cls = '') => h('button', { class: `tsf-btn ${cls}`, onclick: run }, iconEl(icon), h('span', {}, label));
    const step = (val, down, up, dl, ul) => h('div', { class: 'stepper tsf-step' }, h('button', { class: 'icon-btn', 'aria-label': 'Less', disabled: dl ? '' : null, onclick: down }, iconEl('minus')), h('span', {}, val), h('button', { class: 'icon-btn', 'aria-label': 'More', disabled: ul ? '' : null, onclick: up }, iconEl('plus')));
    const row = (...kids) => h('div', { class: 'tsf-line' }, ...kids);
    if (k === 'name') {
      const group = l.named ? [] : copiesOf(l); const tag = l.tag || 'off';
      const here = (S.chars || []).filter((x) => x.here);
      return [
        sw('Seen on the map', !l.hidden, () => cmd('layer.update', { id: l.id, hidden: !l.hidden }), 'tsf-vis'),
        h('div', { class: 'tsf-cap' }, 'Name tag'),
        tiles(['off', 'gm', 'all'].map((t) => ({ v: t, label: { off: 'Off', gm: 'Only me', all: 'Players too' }[t], on: tag === t, tip: { off: null, gm: 'Under the token on your screen', all: 'On the table as well' }[t], run: () => cmd('layer.update', { id: l.id, tag: t }) }))),
        h('div', { class: 'tsf-btns' }, btn('pencil', group.length > 1 ? `Rename this ${l.name} …` : 'Rename …', () => renameToken(l)),
          group.length > 1 ? btn('users', `Rename all ${group.length} …`, () => renameGroup(l, group)) : null,
          pc ? btn('user-x', 'Not a player token', () => cmd('layer.update', { id: l.id, player: false, stepLabel: 'Not a player token' })) : null),
        // Prototype 17: any token can be a player's (a familiar, a summon, an ally): it sees and carries their light
        !pc && here.length ? h('div', { class: 'tsf-cap' }, 'A player token for') : null,
        !pc && here.length ? tiles(here.map((x) => ({ v: x.name, icon: 'user', label: x.name, run: () => cmd('layer.update', { id: l.id, player: x.name, stepLabel: 'Player token' }) }))) : null,
      ];
    }
    if (k === 'sight') return [sw('Reveals the fog by their own eyes', c.eye, () => charSet(pc, { eye: !c.eye }))];
    if (k === 'light') {
      const carry = pc ? carryKey(c.carry) : null; const lit = pc ? null : tokenLight(l.id);
      const cur = pc ? carry : lit ? npcCarryOf(lit).id : 'none';
      const list = carryList().map((d) => ({ v: d.id, icon: d.id === 'none' ? 'circle-off' : d.icon || 'flame', label: d.id === 'none' ? 'No light' : d.label, sub: d.id === 'none' ? null : lightWord(d.bright, d.dim), on: cur === d.id, run: () => (pc ? charSet(pc, { carry: d.id }) : npcCarry(l, d)) }));
      if (pc) list.push({ v: 'custom', icon: 'bulb', label: 'Own light', sub: lightWord(c.bright ?? 20, c.dim ?? 40), on: carry === 'custom', run: () => charSet(pc, { carry: 'custom' }) });
      return [tiles(list)];
    }
    if (k === 'vision') {
      const dv = c.dark || 0;
      const opts = dvSwitch() ? [[0, 'None', 'eye'], [FXDATA.DARK_FAR, 'Sees in the dark', 'moon']] : [[0, 'None', 'eye'], [30, '30 ft', 'moon'], [60, '60 ft', 'moon'], [90, '90 ft', 'moon'], [120, '120 ft', 'moon'], [300, '300 ft', 'moon']];
      return [h('div', { class: 'tsf-cap' }, dvSwitch() ? 'In the dark' : 'Darkvision'), tiles(opts.map(([v, label, icon]) => ({ v, icon, label, on: dv === v, run: () => charSet(pc, { dark: v }) })), dvSwitch() ? 2 : 3)];
    }
    if (k === 'conds') {
      const box = h('div', { class: 'tc-conds' }); const cp = condPicker(null, l, null, box);
      return [box, (l.cond || []).length ? h('div', { class: 'tsf-btns' }, btn('eraser', 'Clear', () => cp.clear())) : null];
    }
    if (k === 'size') {
      const own = l.pic || 1;
      const base = l.ring ? 1 : Geom.tokenPic(l.size || 1, tokSet().pic, 1);
      const setPic = (x) => cmd('layer.update', { id: l.id, pic: Math.abs(x - 1) < 0.001 ? null : Math.round(x * 100) / 100, stepLabel: 'Picture size' });
      const sizes = rules().sizes.map(([v, label]) => [v, onHexes() && rules().squares ? Geom.hexWord(v) : label]); const most = Math.max(...sizes.map(([v]) => v));
      return [
        tiles(sizes.map(([v, label]) => { const px = Math.round(8 + 22 * Math.sqrt(v / most)); return { v, pre: h('span', { class: 'tsf-sq', style: `width:${px}px;height:${px}px` }), label: shortSize(v), tip: label, on: (l.size || 1) === v, run: () => cmd('layer.update', { id: l.id, size: v, ...snapFor(l, v) }) }; }), Math.min(5, sizes.length)),
        row(h('span', { class: 'grow' }, 'Its picture'), step(`${Math.round(base * own * 100)} %`, () => setPic(Math.max(0.5, own - 0.1)), () => setPic(Math.min(2, own + 0.1)), own <= 0.5 + 1e-6, own >= 2 - 1e-6)),
        ((l.rotation || 0) % 360) ? h('div', { class: 'tsf-btns' }, btn('arrow-back-up', 'Straight', () => cmd('layer.update', { id: l.id, rotation: 0, stepLabel: 'Straight' }))) : null, // (YD29)
      ];
    }
    if (k === 'turn') {
      const e = entryOf(l);
      return [
        e ? row(h('span', { class: 'grow' }, e.init != null ? `In the turn order · ${e.init}` : 'In the turn order'), h('button', { class: 'tsf-btn', onclick: (ev) => turnMenu(l, ev.currentTarget) }, iconEl('list-numbers'), h('span', {}, 'Its turn …')))
          : h('div', { class: 'tsf-btns' }, btn('list-numbers', 'Into the turn order', () => toggleTurn(l), 'primary')),
        e ? h('div', { class: 'tsf-btns' }, btn('x', 'Take it out', () => toggleTurn(l))) : null,
        pc ? null : sw('Never joins a fight by itself', !!l.noFight, () => notInFights(l)), // (YI16: a shopkeeper, a horse)
      ];
    }
    if (k === 'move') {
      const mv = ((S.players || {}).moves || {})[pc] || {};
      return [row(h('span', { class: 'grow' }, `${mv.moved} of ${mv.speed} ${unit()} walked this turn`), h('button', { class: 'tsf-btn', onclick: () => ts.players('resetChar', { name: pc }).then((r) => r && r.ok && toast(`${pc}: counted anew`, { ms: 1600 })) }, iconEl('refresh'), h('span', {}, 'Count anew')))];
    }
    return [];
  }
  function sheetLines(l) {
    const pc = pcOf(l); const c = pc ? pcCard(pc) || { name: pc, eye: true, carry: 'none' } : null;
    const open = foldOf(l); const copies = l.named ? 0 : copiesOf(l).length;
    const fold = (k) => h('div', { class: `ts-bar ts-fold ts-fold-${k}` }, h('div', { class: 'tsf-body' }, ...[].concat(foldBody(l, k)).filter(Boolean)));
    const out = [];
    // 1 the name, its eye; a click on the name folds out the name's part (seen or hidden, the name tag, rename)
    out.push(h('div', { class: `ts-bar ts-name ${open === 'name' ? 'open' : ''}` }, h('button', { class: 'ts-namebtn', 'data-tip': 'Name, name tag, seen or hidden', 'aria-expanded': String(open === 'name'), onclick: () => setFold(l, 'name') },
      pc ? h('i', { class: 'ts-dot', style: c.color ? `background:${c.color}` : '' }) : null, h('b', {}, pc || tokLabel(l)),
      pc ? (c.player ? h('small', {}, c.player) : null) : copies > 1 ? h('small', {}, `of ${copies}`) : null),
    hideBtn(l.hidden, () => cmd('layer.update', { id: l.id, hidden: !l.hidden })))); // (9 Dec 2026, Glinn: one click)
    // 2 the parts
    out.push(h('div', { class: 'ts-bar ts-parts' }, ...sheetParts(l).map((p) => h('button', { class: `ts-part ts-p-${p.k} ${p.on ? 'on' : ''} ${open === p.k ? 'open' : ''} ${p.cls || ''}`, 'data-tip': p.tip || null, 'aria-label': p.tip || p.word, 'aria-expanded': p.run ? null : String(open === p.k), onclick: p.run || (() => setFold(l, p.k)) },
      iconEl(p.icon), h('span', {}, p.word)))));
    if (open) out.push(fold(open)); // (the name's too: every fold comes out under the parts)
    return out;
  }
  // ---------- the right-click: the big list, a picture and a word each ----------
  let gridEl = null;
  const tokGridOpen = () => !!gridEl;
  const gridOff = (e) => { if (gridEl && !gridEl.contains(e.target)) closeTokGrid(); };
  function closeTokGrid() { if (!gridEl) return; gridEl.remove(); gridEl = null; document.removeEventListener('pointerdown', gridOff, true); if (groupPick()) placeCard(); }
  function tokGrid(l) {
    closeTokGrid(); closeTokCard();
    const pc = pcOf(l); const c = pc ? pcCard(pc) || {} : null;
    const at = (r) => ({ isConnected: true, getBoundingClientRect: () => r }); // (the tile is gone when its menu opens: its place stays)
    const foldTo = (k) => () => { soloPick(l.id); sheetHold = null; sheetFold = { id: l.id, k }; placeCard(); };
    const tile = (icon, label, run, o = {}) => h('button', { class: `tg-t ${o.danger ? 'danger' : ''}`, 'data-tip': o.tip || null, 'data-key': o.key || null, disabled: o.disabled ? '' : null, onclick: (ev) => { const r = ev.currentTarget.getBoundingClientRect(); closeTokGrid(); run(at(r)); } }, iconEl(icon), h('span', {}, label));
    const fromItem = (x) => tile(x.icon, x.label, (a) => x.action(a), { disabled: x.disabled, danger: x.danger, tip: x.tip });
    const groups = [
      ['In play', [
        tile('list-numbers', 'Turn order', foldTo('turn')),
        tile('tags', 'Conditions', foldTo('conds')),
        tile('flame', 'Light', foldTo('light')),
        pc && (c.card || {}).dark !== false ? tile('moon', 'Vision', foldTo('vision')) : null,
        pc ? tile('eye-check', 'Sight', foldTo('sight')) : null]],
      ['On the table', [
        tile('target', 'Ping', () => { const p = shownAt(l); ts.ping({ mapId: S.editMapId, x: p.x, y: p.y }); }),
        ...showItems(l).map((x) => tile(x.icon, x.label, () => x.run(), { disabled: x.disabled, tip: x.tip || x.hint })),
        ...floorSend(l, null).filter(Boolean).map((x) => tile(x.icon, x.label.replace(/^To the floor /, 'Floor ').replace(/ …$/, ''), (a) => { if (/Send to floor/.test(x.label)) { const f = floorSend(l, a).find((y) => y && /Send to floor/.test(y.label)); if (f) f.action(); } else x.action(); })),
        travelOf() ? tile('route', 'Travel', (a) => travelTokMenu(a, l)) : null]],
      ['This token', [
        tile('arrows-maximize', 'Size', foldTo('size')),
        l.path && typeof TokenRing === 'object' ? tile('circle-dashed', 'Middle and ring', () => { sheetHold = null; sheetFold = null; placeCard(); ringCard(l); }) : null,
        pc ? null : tile('copy', 'Duplicate', () => duplicateToken(l), { key: 'Ctrl D' }),
        tile('pencil', 'Name', foldTo('name'))]],
      pc ? ['Player', [
        tile('device-mobile', 'Phone', (a) => phoneMenu(a, pc)),
        tile('id-badge-2', 'Character card', () => Characters.openEditor({ state: () => S, name: pc }))]] : null,
    ].filter(Boolean);
    const n = view.nodes && view.nodes.get(l.id); const b = n && (n.box || n.el);
    showGrid(b, tokLabel(l), [pc ? h('i', { class: 'ts-dot', style: c.color ? `background:${c.color}` : '' }) : null, h('b', {}, pc || tokLabel(l))],
      [...groups.flatMap(([, list]) => list.filter(Boolean)), tile('trash', 'Remove', () => removeToken(l.id), { danger: true, key: 'Del' })]); // (YD24; Glinn: in the grid, bottom right, no divider)
  }
  const gridTile = (icon, label, run, o = {}) => h('button', { class: `tg-t ${o.danger ? 'danger' : ''}`, 'data-tip': o.tip || null, 'data-key': o.key || null, disabled: o.disabled ? '' : null,
    onclick: (ev) => { const r = ev.currentTarget.getBoundingClientRect(); closeTokGrid(); run({ isConnected: true, getBoundingClientRect: () => r }); } }, iconEl(icon), h('span', {}, label));
  // the big list beside what was right-clicked (its box on the screen), on the side with room, its top level with it
  function showGrid(b, label, head, tiles) {
    gridEl = h('div', { id: 'tok-grid', class: 'tok-grid', role: 'menu', 'aria-label': label }, h('div', { class: 'tg-head' }, ...head.filter(Boolean)), h('div', { class: 'tg-tiles' }, ...tiles.filter(Boolean)));
    document.body.append(gridEl);
    const r = b ? b.getBoundingClientRect() : { left: innerWidth / 2, right: innerWidth / 2, top: innerHeight / 3 };
    const w = gridEl.offsetWidth; const hh = gridEl.offsetHeight;
    let x = r.right + 10; if (x + w > innerWidth - 8) x = r.left - 10 - w;
    gridEl.style.left = `${Math.round(clamp(x, 8, innerWidth - w - 8))}px`;
    gridEl.style.top = `${Math.round(clamp(r.top - 6, 8, innerHeight - hh - 8))}px`;
    setTimeout(() => document.addEventListener('pointerdown', gridOff, true), 0);
    const f = gridEl.querySelector('.tg-t:not([disabled])'); if (f) f.focus({ preventScroll: true });
  }
  // (Glinn: open only on a click, not when dragging) a token pressed while its sheet is shut keeps it shut until the
  // press ends without moving; a drag leaves it shut (the token stays picked). 5 Dec 2026: a drag shuts an open sheet too
  // (8 Dec 2026, Cyberpunk RED) a security piece, trap or piece of cover (marks of kind 'sec', security.js): picked and
  // dragged with Select (a token on it wins), its sheet like a token's (Glinn: "use the same style of menu as we have for
  // tokens"). Its state, HP and whether the players see it; the dice stay the GM's.
  const SECD = typeof SECURITY_DATA !== 'undefined' ? SECURITY_DATA : null;
  const secOf = (id) => (id && S && S.map ? (S.map.marks || []).find((m) => m.id === id && m.kind === 'sec') : null) || null;
  function secAt(pt) {
    if (typeof Security !== 'object' || !S || !S.map) return null;
    const k = view.cellK(); const list = (S.map.marks || []).filter((m) => m.kind === 'sec');
    for (let i = list.length - 1; i >= 0; i--) { // (the last placed is on top)
      const m = list[i]; const b = Security.box(m, k, Geom.metresPerCell(grid())); const a = (-b.rot * Math.PI) / 180;
      const dx = pt.x - b.cx; const dy = pt.y - b.cy;
      const x = dx * Math.cos(a) - dy * Math.sin(a); const y = dx * Math.sin(a) + dy * Math.cos(a);
      if (Math.abs(x) <= b.w / 2 + 0.05 * k && Math.abs(y) <= b.h / 2 + 0.05 * k) return m;
    }
    return null;
  }
  function selectSec(id) { if (id) dropPicks(); ui.selSec = id || null; placeCard(); }
  // (audit YJ25) a piece's sheet with another tool in hand: like a token's, the tool stays and the next click closes it
  function pickSec(id) {
    if (ui.tool === 'mark') { Tools.selectMark(id); return; }
    ui.pickAny = ui.tool !== 'select';
    if (ui.selected) { ui.selected = null; view.setSelected(null); }
    if (ui.selSpell) selectSpell(null);
    sheetHold = null; selectSec(id);
  }
  async function editSecHp(m, anchor) { // (YD5: typed in the bar, as a token's)
    const d = SECD.of(m.sec) || {};
    const now = `${m.hp ?? ''}${m.hpMax != null ? `/${m.hpMax}` : ''}`;
    const t = anchor ? await inlineAsk(anchor, now, { placeholder: '–', label: `HP of ${d.label || 'Piece'}`, tip: HP_TIP })
      : await askText(`${d.label || 'Piece'}: hit points (${m.hp ?? '–'} / ${m.hpMax ?? '–'})`, '', { ok: 'Set', placeholder: '12, −7, +5 or 12/20' });
    if (t == null || t === '' || t === now) return;
    const v = parseHp(t);
    if (!v) { toast('HP: a number, 12/20, -7 or +5', { kind: 'error', ms: 2200 }); return; }
    const max = 'max' in v && v.max != null ? v.max : m.hpMax ?? 0;
    const cur = 'delta' in v ? (m.hp ?? max) + v.delta : v.cur ?? max;
    cmd('mark.update', { id: m.id, hpMax: max, hp: Math.max(0, Math.min(max, cur)) });
  }
  // a copy of a piece one square to the right, picked (More → Duplicate, Ctrl D)
  function dupSec(m) {
    const k = grid().size || 1;
    return cmd('mark.add', { kind: 'sec', sec: m.sec, x: round(m.x + k, 3), y: round(m.y, 3), a: m.a, hidden: m.hidden, st: m.st, mat: m.mat, thick: m.thick, len: m.len, sz: m.sz, weapon: m.weapon }).then((r) => { if (r && r.selected) selectSec(r.selected); });
  }
  function secMore(m) {
    const d = SECD.of(m.sec) || {}; const set = (patch) => cmd('mark.update', { id: m.id, ...patch });
    return [
      d.weapons ? { icon: 'swords', label: `Weapon: ${(SECD.WEAPONS.find(([w]) => w === m.weapon) || SECD.WEAPONS[0])[1]} …`, action: () => { const r = sheetEl.querySelector('.ts-more').getBoundingClientRect(); openMenu(r.right + 6, r.top, SECD.WEAPONS.map(([w, label]) => ({ label, checked: m.weapon === w, action: () => set({ weapon: w }) }))); } } : null,
      d.group === 'cover' ? { icon: 'stack-2', label: `Material: ${SECD.matOf(m.mat).label} …`, action: () => { const r = sheetEl.querySelector('.ts-more').getBoundingClientRect(); openMenu(r.right + 6, r.top, SECD.MATS.map((x) => ({ label: `${x.label}  ${x.thick} / ${x.thin} HP`, checked: m.mat === x.id, action: () => set({ mat: x.id }) }))); } } : null, // (Glinn's rule: it stays in More too, as well as in its bar, YJ29)
      { icon: 'refresh', label: 'Another piece …', action: () => { const r = sheetEl.querySelector('.ts-more').getBoundingClientRect(); openMenu(r.right + 6, r.top, SECD.pieces.filter((x) => x.group === d.group && !x.veh === !d.veh).map((x) => ({ icon: x.icon, label: x.label, checked: x.id === m.sec, action: () => set({ sec: x.id }) }))); } }, // (YD30: from the name bar)
      { icon: 'target', label: 'Ping', action: () => ts.ping({ mapId: S.editMapId, x: m.x, y: m.y }) },
      { icon: 'copy', label: 'Duplicate', key: 'Ctrl D', action: () => dupSec(m) }, // (YD28: the key too)
      '-', { icon: 'trash', label: 'Remove', danger: true, key: 'Del', action: () => { selectSec(null); undoable('mark.remove', { id: m.id }, `${d.label || 'Piece'} removed`); } },
    ].filter(Boolean);
  }
  // (audit YJ29) Shorter / Longer or Smaller / Bigger with the value between them ("4 m", "×1.6"); each greys at its end
  // (mapstate.js secSet: a beam 0.5 to 12 squares, a size 0.4 to 3)
  function secSize(m, d, ibtn, set) {
    const off = (b) => { b.disabled = true; return b; };
    if (d.beam) {
      const len = m.len ?? d.beam.len;
      return [len <= 0.5 ? off(ibtn('minus', 'Shorter', null)) : ibtn('minus', 'Shorter', () => set({ len: len - 0.5 })),
        h('span', { class: 'ts-read' }, `${Math.round(len * Geom.metresPerCell(grid()) * 10) / 10} m`),
        len >= 12 ? off(ibtn('plus', 'Longer', null)) : ibtn('plus', 'Longer', () => set({ len: len + 0.5 }))];
    }
    const sz = m.sz || 1;
    return [sz <= 0.4 ? off(ibtn('minus', 'Smaller', null)) : ibtn('minus', 'Smaller', () => set({ sz: sz / 1.25 })),
      h('span', { class: 'ts-read' }, `×${Math.round(sz * 10) / 10}`),
      sz >= 3 ? off(ibtn('plus', 'Bigger', null)) : ibtn('plus', 'Bigger', () => set({ sz: sz * 1.25 }))];
  }
  function secLines(m) {
    const d = SECD.of(m.sec) || { label: 'Piece', states: [] };
    const bar = (cls, ...kids) => h('div', { class: `ts-bar ${cls}` }, ...kids.filter(Boolean));
    const ibtn = (icon, tip, fn, o = {}) => h('button', { class: `ts-ib ${o.on ? 'on' : ''} ${o.cls || ''}`, 'data-tip': tip, 'aria-label': tip, onclick: fn }, iconEl(icon));
    const tchip = (icon, text, tip, fn, o = {}) => h('button', { class: `ts-chip ${o.on ? 'on' : ''} ${o.cls || ''}`, 'data-tip': tip, 'aria-label': tip, onclick: fn }, icon ? iconEl(icon) : null, h('span', {}, text));
    const menuAt = (el, items) => { const r = el.getBoundingClientRect(); openMenu(r.left, r.bottom + 4, items); };
    const set = (patch) => cmd('mark.update', { id: m.id, ...patch });
    const cover = d.group === 'cover'; const out = [];
    const sub = cover ? `${d.veh ? 'vehicle · ' : ''}${SECD.matOf(m.mat).label.toLowerCase()} · ${m.thick ? 'thick' : 'thin'}` : d.group === 'trap' ? 'trap' : 'security';
    const dot = m.st === 'hacked' ? '#2ee6ff' : m.st === 'off' || m.st === 'broken' || m.st === 'disarmed' ? '#777' : cover ? '#b9ad96' : '#ff2e3a';
    out.push(bar('ts-name', h('button', { class: 'ts-namebtn', 'data-tip': 'Another piece', onclick: (ev) => menuAt(ev.currentTarget, SECD.pieces.filter((x) => x.group === d.group && !x.veh === !d.veh).map((x) => ({ icon: x.icon, label: x.label, checked: x.id === m.sec, action: () => set({ sec: x.id }) }))) }, // (Glinn's rule: the name stays the Another piece button; More has it too, YD30)
      h('i', { class: 'ts-dot', style: `background:${dot}` }), h('b', {}, d.label), h('small', {}, sub)),
    hideBtn(m.hidden, () => set({ hidden: !m.hidden })))); // (YD25)
    if (d.states && d.states.length) {
      out.push(bar(`ts-sec-st ${d.states.length > 3 ? 'grow' : ''}`, h('div', { class: 'ts-chips' }, ...d.states.map((st) => tchip(null, SECD.STATE[st] || st, SECD.STATE[st] || st, () => set({ st }), { on: m.st === st, cls: `st-${st}` })))));
    } else if (cover) {
      out.push(bar('ts-sec-mat', h('div', { class: 'ts-chips' },
        tchip('stack-2', SECD.matOf(m.mat).label, 'Material. Click to change', (ev) => menuAt(ev.currentTarget, SECD.MATS.map((x) => ({ label: `${x.label}  ${x.thick} / ${x.thin} HP`, checked: m.mat === x.id, action: () => set({ mat: x.id }) })))),
        tchip(null, m.thick ? 'Thick' : 'Thin', m.thick ? 'Thick. Click: thin' : 'Thin. Click: thick', () => set({ thick: !m.thick }), { on: !!m.thick }))));
    }
    if (m.hpMax != null) {
      const p = m.hpMax ? Math.max(0, Math.min(1, (m.hp ?? m.hpMax) / m.hpMax)) : 0;
      out.push(bar('ts-hp', h('button', { class: 'ts-hpbtn', 'data-tip': HP_TIP, onclick: (ev) => editSecHp(m, ev.currentTarget) },
        iconEl(m.hp === 0 ? 'skull' : cover ? 'shield' : 'heart'), h('span', { class: 'ts-hpbar' }, h('i', { style: `width:${Math.round(p * 100)}%` })),
        h('b', {}, `${m.hp ?? '–'}`, h('small', {}, ` / ${m.hpMax}`)))));
    }
    const beam = !!d.beam; const turn = (by) => set({ a: (m.a || 0) + by });
    out.push(bar('ts-quick', h('div', { class: 'ts-acts' },
      ibtn(m.hidden ? 'eye-off' : 'eye', m.hidden ? 'Hidden' : 'Seen', () => set({ hidden: !m.hidden }), { on: m.hidden }),
      d.fire ? (m.st === 'off' || m.st === 'broken' // (audit YJ16: off or broken it cannot fire, and says so; hidden, the shot shows it to the players)
        ? h('button', { class: 'ts-ib ts-fire', 'aria-disabled': 'true', 'data-tip': `Fire: it is ${SECD.STATE[m.st].toLowerCase()}`, 'aria-label': `Fire: it is ${SECD.STATE[m.st].toLowerCase()}` }, iconEl('flame'))
        : ibtn('flame', m.hidden ? 'Fire: shows it and its shot on both screens' : 'Fire: a shot on both screens', () => set(m.hidden ? { fire: true, hidden: false } : { fire: true }), { cls: 'ts-fire' })) : null,
      ibtn('rotate', 'Turn left', () => turn(-45)), ibtn('rotate-clockwise', 'Turn right', () => turn(45)),
      ...secSize(m, d, ibtn, set))));
    out.push(h('button', { class: 'ts-bar ts-more', 'data-tip': 'More', onclick: (ev) => clickMore(m, ev.currentTarget, secMore(m)) }, iconEl('dots'), h('span', {}, 'More'), iconEl('chevron-right')));
    return out;
  }
  // ---------- several things picked with Select (1 Jan 2027, Glinn: a left drag is a box) ----------
  // The tokens are the group of D5 (view.selToks, ui.selected its lead). Doors and lights are kept here; lead: the token
  // that led when they were picked, so they go as soon as something else is picked. show: what the card is about
  let picks = { doors: [], lights: [], lead: null, map: null, show: null };
  const dropPicks = () => { picks = { doors: [], lights: [], lead: null, map: null, show: null }; };
  const PICK_KINDS = ['toks', 'lights', 'doors'];
  const PICK_WORDS = { toks: ['token', 'tokens'], lights: ['light', 'lights'], doors: ['door', 'doors'] };
  const pickWord = (k, n) => `${n} ${PICK_WORDS[k][n === 1 ? 0 : 1]}`;
  function pickedNow() {
    const m = map(); const none = { toks: [], doors: [], lights: [] };
    if (!m || !view) return none;
    const g = view.selToks; const lead = ui.selected || null;
    if (picks.map !== m.id || (lead ? !(g && g.has(lead)) : picks.lead !== null)) { if (picks.map) dropPicks(); } else picks.lead = lead;
    return {
      toks: (g && g.size ? [...g] : lead ? [lead] : []).map(layer).filter((l) => l && l.role === 'token'),
      doors: picks.doors.map((id) => m.walls.find((w) => w.id === id && w.door)).filter(Boolean),
      lights: picks.lights.map(fxOf).filter((f) => f && Fixtures.isLight(f)),
    };
  }
  // what the group's card shows, or null: one token alone has its own sheet
  function groupPick() {
    if (ui.tool !== 'select' || ui.pickAny) return null;
    const p = pickedNow();
    if (p.toks.length < 2 && !p.doors.length && !p.lights.length) return null;
    const kinds = PICK_KINDS.filter((k) => p[k].length);
    return { ...p, kinds, k: kinds.includes(picks.show) ? picks.show : kinds[0] };
  }
  function setPicked(p) {
    const toks = [...new Set(p.toks || [])]; const doors = [...new Set(p.doors || [])]; const lights = [...new Set(p.lights || [])];
    const more = doors.length + lights.length > 0;
    if (ui.selSpell) selectSpell(null);
    if (ui.selSec) selectSec(null);
    if (ui.selFx) selectFx(null);
    const lead = toks.includes(ui.selected) ? ui.selected : toks[0] || null;
    view.setTokenGroup(toks.length > 1 || (more && toks.length) ? toks : []);
    ui.selected = lead; view.setSelected(lead);
    picks = { doors, lights, lead, map: map().id, show: null };
    sheetHold = null; sheetFold = null; placeCard();
    if (popId === 'layers') refreshPop();
  }
  const letPicksGo = () => { dropPicks(); view.setTokenGroup([]); ui.selected = null; view.setSelected(null); placeCard(); };
  function soloPick(id) { if (!groupPick()) return; dropPicks(); view.setTokenGroup([]); ui.selected = id; view.setSelected(id); }
  const pickIds = () => { const p = pickedNow(); return { toks: p.toks.map((l) => l.id), doors: p.doors.map((w) => w.id), lights: p.lights.map((f) => f.id) }; };
  function togglePick(k, id) { const p = pickIds(); p[k] = p[k].includes(id) ? p[k].filter((x) => x !== id) : [...p[k], id]; setPicked(p); }
  // what stands in a box: tokens by their middle, doors whose mark shows, placed lights (not those carried, nor the party's)
  function picksInBox(r) {
    const t = view.trv;
    const inside = (x, y, free) => {
      if (t && !free) { if (!t.ax || t.cross) x = Travel.near(x, r.x + r.w / 2, t.L[0]); if (t.ax || t.cross) y = Travel.near(y, r.y + r.h / 2, t.L[1]); }
      return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    };
    const marks = new Set([...view.wallsEl.querySelectorAll('.sv-door')].map((el) => el.dataset.id));
    return {
      toks: map().layers.filter((l) => { if (l.role !== 'token' || !view.nodes.has(l.id)) return false; const at = shownAt(l); return inside(at.x, at.y, Travel.rides(l)); }).map((l) => l.id),
      doors: map().walls.filter((w) => w.door && marks.has(w.id) && inside((w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2, true)).map((w) => w.id),
      lights: fxInBox(r).filter((id) => Fixtures.isLight(fxOf(id))),
    };
  }
  // the group on the screen, as far as it is in view: the card stands beside it
  function groupBox(g) {
    const rs = [...g.toks.map((l) => { const n = view.nodes.get(l.id); return n && (n.box || n.el); }), ...g.doors.map((w) => view.wallsEl.querySelector(`.sv-door[data-id="${w.id}"]`))].filter(Boolean).map((e) => e.getBoundingClientRect());
    for (const f of g.lights) { const p = view.fxPos(f); const q = view.mapToScreen(p.x, p.y); rs.push({ left: q.x - 18, right: q.x + 18, top: q.y - 18, bottom: q.y + 18 }); }
    if (!rs.length) return null;
    const v = els.stage.getBoundingClientRect();
    const left = clamp(Math.min(...rs.map((r) => r.left)), v.left, v.right); const right = clamp(Math.max(...rs.map((r) => r.right)), v.left, v.right);
    const top = clamp(Math.min(...rs.map((r) => r.top)), v.top, v.bottom); const bottom = clamp(Math.max(...rs.map((r) => r.bottom)), v.top, v.bottom);
    return { getBoundingClientRect: () => ({ left, right, top, bottom, width: right - left, height: bottom - top }) };
  }
  const groupSig = (g) => JSON.stringify(['group', g.k, foldOf({ id: 'group' }), onHexes(), g.toks.map((l) => [l.id, l.name, l.n, !!l.hidden, l.cond, l.size, !!entryOf(l)]), g.doors.map((w) => [w.id, !!w.open, !!w.locked]), g.lights.map((f) => [f.id, f.lit !== false, !!f.hidden])]);
  // one click gives a condition to all of them, or takes it from all when all have it
  function groupConds(toks) {
    const lists = new Map(toks.map((l) => [l.id, [...(l.cond || [])]])); const nameOf = (c) => FXDATA.condParts(c).name; const id = rules().id;
    const had = new Set([...lists.values()].flat().map(nameOf));
    const all = [...had].filter((n) => toks.every((l) => lists.get(l.id).some((c) => nameOf(c) === n)));
    const word = (n) => (FXDATA.condValued(id, n) ? `${n} ${Math.min(...toks.map((l) => FXDATA.condParts(lists.get(l.id).find((c) => nameOf(c) === n)).value || 1))}` : n);
    let now = all.map(word);
    const save = (list, clear) => {
      const gone = clear ? null : now.map(nameOf).filter((n) => !list.some((c) => nameOf(c) === n));
      const set = list.filter((c) => !now.includes(c)); now = [...list];
      const patches = toks.map((l) => {
        const cur = lists.get(l.id); const names = new Set(set.map(nameOf));
        const next = clear ? [] : [...cur.filter((c) => !gone.includes(nameOf(c)) && !names.has(nameOf(c))), ...set];
        lists.set(l.id, next); return { id: l.id, cond: next };
      });
      cmd('layer.many', { patches, stepLabel: 'Conditions' });
    };
    const box = h('div', { class: 'tc-conds' });
    const cp = condPicker(null, { id: 'group', name: pickWord('toks', toks.length), cond: now, some: [...had].filter((n) => !all.includes(n)) }, save, box);
    return [box, had.size ? h('div', { class: 'tsf-btns' }, h('button', { class: 'tsf-btn', onclick: () => cp.clear() }, iconEl('eraser'), h('span', {}, 'Clear'))) : null];
  }
  function groupSizes(toks) {
    const sizes = rules().sizes.map(([v, label]) => [v, onHexes() && rules().squares ? Geom.hexWord(v) : label]); const most = Math.max(...sizes.map(([v]) => v));
    return [h('div', { class: 'tsf-tiles', style: `grid-template-columns:repeat(${Math.min(5, sizes.length)},minmax(0,1fr))` }, ...sizes.map(([v, label]) => {
      const px = Math.round(8 + 22 * Math.sqrt(v / most)); const on = toks.every((l) => (l.size || 1) === v);
      return h('button', { class: `tsf-tile ${on ? 'on' : ''}`, dataset: { v: String(v) }, 'data-tip': label, 'aria-pressed': String(on), onclick: () => cmd('layer.many', { patches: toks.map((l) => ({ id: l.id, size: v, ...snapFor(l, v) })), stepLabel: 'Size' }) },
        h('span', { class: 'tsf-sq', style: `width:${px}px;height:${px}px` }), h('span', {}, shortSize(v)));
    }))];
  }
  function groupTurn(toks) {
    const es = [...new Set(toks.map(entryOf).filter(Boolean))];
    return toks.every(entryOf) ? structural('init.remove', { ids: es.map((e) => e.id) })
      : cmd('init.addToken', { ids: toks.filter((l) => !entryOf(l)).map((l) => l.id) }).then((r) => { if (r && r.ok) toast(r.label, r.undo ? { undo: () => cmd(r.undo.type, r.undo.payload) } : { ms: 1800 }); else if (r && r.error) toast(r.error, { kind: 'error' }); });
  }
  function groupDoors(doors, what) {
    const free = doors.filter((w) => !w.locked); const allLocked = !free.length;
    const list = what === 'open' ? free.filter((w) => !w.open) : what === 'close' ? doors.filter((w) => w.open) : allLocked ? doors : free;
    const kept = what === 'open' ? doors.length - free.length : 0; // (a locked one stays shut)
    if (kept) toast(kept === 1 ? '1 door is locked' : `${kept} doors are locked`, { ms: 1800 });
    if (!list.length) return;
    const patch = what === 'open' ? { open: true } : what === 'close' ? { open: false } : { locked: !allLocked };
    cmd('wall.many', { patches: list.map((w) => ({ id: w.id, ...patch })), stepLabel: `${list.length === 1 ? 'Door' : 'Doors'} ${what === 'open' ? 'opened' : what === 'close' ? 'closed' : allLocked ? 'unlocked' : 'locked'}` });
  }
  const groupLights = (lights, c, patch, stepLabel) => cmd('fx.many', { cmd: c, ids: lights.map((f) => f.id), patch, stepLabel });
  function groupParts(g) {
    const list = g[g.k]; const out = list.every((x) => x.hidden);
    const hide = { k: 'hide', icon: out ? 'eye' : 'eye-off', word: out ? 'Show' : 'Hide', run: toggleSelHidden };
    if (g.k === 'toks') {
      const ids = list.map((l) => l.id);
      return [hide, { k: 'conds', icon: 'tags', word: 'Conditions' }, { k: 'turn', icon: 'list-numbers', word: 'Turn order', on: list.every(entryOf), run: () => groupTurn(list) }, { k: 'size', icon: 'arrows-maximize', word: 'Size' },
        { k: 'remove', icon: 'trash', word: 'Remove', run: () => undoable('layer.removeMany', { ids }) }];
    }
    if (g.k === 'doors') {
      const locked = list.every((w) => w.locked);
      return [{ k: 'open', icon: 'door-enter', word: 'Open', on: list.every((w) => w.open), run: () => groupDoors(list, 'open') }, { k: 'close', icon: 'door', word: 'Close', run: () => groupDoors(list, 'close') },
        { k: 'lock', icon: locked ? 'lock-open' : 'lock', word: locked ? 'Unlock' : 'Lock', on: locked, run: () => groupDoors(list, 'lock') }];
    }
    return [{ k: 'lit', icon: 'bulb', word: 'Light', on: list.every((f) => f.lit !== false), run: () => groupLights(list, 'fx.lit', { on: true }, 'Lights lit') },
      { k: 'out', icon: 'bulb-off', word: 'Put out', on: list.every((f) => f.lit === false), run: () => groupLights(list, 'fx.lit', { on: false }, 'Lights put out') }, hide];
  }
  function groupLines(g) {
    const open = foldOf({ id: 'group' }); const list = g[g.k]; const rest = g.kinds.filter((k) => k !== g.k);
    const out = [h('div', { class: 'ts-bar ts-name' }, h('span', { class: 'ts-namebtn plain' }, h('b', {}, g.k === 'toks' && list.length === 1 ? tokLabel(list[0]) : pickWord(g.k, list.length)))),
      h('div', { class: 'ts-bar ts-parts' }, ...groupParts(g).map((p) => h('button', { class: `ts-part ts-p-${p.k} ${p.on ? 'on' : ''} ${open === p.k ? 'open' : ''}`, 'aria-label': p.word, 'aria-expanded': p.run ? null : String(open === p.k), onclick: p.run || (() => setFold({ id: 'group' }, p.k)) }, iconEl(p.icon), h('span', {}, p.word))))];
    if (g.k === 'toks' && (open === 'conds' || open === 'size')) out.push(h('div', { class: `ts-bar ts-fold ts-fold-${open}` }, h('div', { class: 'tsf-body' }, ...(open === 'conds' ? groupConds(list) : groupSizes(list)).filter(Boolean))));
    if (rest.length) out.push(h('div', { class: 'ts-bar ts-also' }, h('span', {}, 'Also in the box:'), ...rest.map((k) => h('button', { dataset: { k }, onclick: () => { picks.show = k; sheetFold = null; placeCard(); } }, pickWord(k, g[k].length)))));
    return out;
  }
  let sheetEl = null; let sheetFor = null; let slideT = 0; let sheetHold = null; let closeT = 0;
  function placeSheet(t) { // (a token, or the party marker: { kind: 'party', item })
    if (!sheetEl) { sheetEl = h('div', { id: 'token-sheet', 'aria-label': 'Token' }); els.stage.append(sheetEl); }
    const party = !!(t && t.kind === 'party'); const sec = !!(t && t.kind === 'sec'); let l = t ? t.item : null;
    const many = t && t.kind === 'group' ? t.many : null; if (many && tokGridOpen()) l = null; // (the right-click's list of one of them has the room)
    if (l && !many && sheetHold && sheetHold !== l.id) sheetHold = null;
    if (l && sheetHold === l.id) l = null;
    const n = !party && !sec && !many && l && view.nodes && view.nodes.get(l.id);
    const box = many ? l && groupBox(many) : party ? l && view.handlesEl.querySelector(`.sv-handle.party[data-id="${l.id}"]`) : sec ? l && view.annoEl.querySelector(`.sv-mark[data-id="${l.id}"]`) : n && (n.box || n.el);
    if (!l || !box) {
      // (YD10.9) it tucks back quickly (0.2 s, all bars at once) instead of vanishing in one frame; faded by a drag: at once
      const tuck = sheetEl.classList.contains('on') && !sheetEl.classList.contains('moving') && !!sheetEl.querySelector('.ts-bars');
      sheetEl.classList.remove('on', 'slide'); sheetEl.dataset.sig = ''; sheetFor = null;
      sheetFold = null; // (Glinn: it always opens small; a part folded out closes with the sheet)
      if (tuck) { sheetEl.classList.add('closing'); clearTimeout(closeT); closeT = setTimeout(() => { sheetEl.classList.remove('closing'); if (!sheetEl.classList.contains('on')) sheetEl.replaceChildren(); }, 200); }
      else if (!sheetEl.classList.contains('closing')) sheetEl.replaceChildren();
      closeTokCard();
      return;
    }
    if (sheetEl.classList.contains('closing')) { clearTimeout(closeT); sheetEl.classList.remove('closing'); sheetEl.replaceChildren(); }
    const pc = party || sec || many ? null : pcOf(l);
    const sig = many ? groupSig(many) : sec ? JSON.stringify(['sec', { ...l, x: 0, y: 0, fireAt: 0 }]) : party ? JSON.stringify(['party', l, Characters.darkvision(S), !!(S.map && Vision.markersIdle(S.map)), foldOf(l)]) : JSON.stringify([l, pc ? [pcCard(pc), ((S.players || {}).moves || {})[pc], !!(S.players && S.players.on)] : 0, (({ preset, bright, dim } = {}) => [preset, bright, dim])(tokenLight(l.id) || {}), entryOf(l),
      foldOf(l), showItems(l).map((x) => `${x.label}${x.disabled ? '-' : ''}`), l.named ? 0 : copiesOf(l).length, onHexes()]);
    const fresh = sheetFor !== l.id;
    if (sheetEl.dataset.sig !== sig) {
      sheetEl.dataset.sig = sig;
      const bars = h('div', { class: `ts-bars ${fresh ? '' : 'still'}` }, ...(many ? groupLines(many) : sec ? secLines(l) : party ? partyLines(l) : sheetLines(l))); // (a change on the same token: no slide again)
      [...bars.children].forEach((b, i) => b.style.setProperty('--k', i));
      // YD9: a change on the same token keeps the keyboard where it was, and the HP bar drains from where it stood
      const was = fresh ? null : sheetEl.querySelector('.ts-hpbar > i');
      const fo = !fresh && sheetEl.contains(document.activeElement) ? document.activeElement : null;
      const foBar = fo && fo.closest('.ts-bar');
      const foAt = foBar ? [...foBar.querySelectorAll('button, input, [tabindex]')].indexOf(fo) : -1;
      sheetEl.replaceChildren(bars);
      const now = was && bars.querySelector('.ts-hpbar > i');
      if (now && was.style.width !== now.style.width) { const w = now.style.width; now.style.width = was.style.width; void now.offsetWidth; now.style.width = w; }
      if (foBar) {
        const nb = [...bars.children].find((b) => b.className === foBar.className);
        const t = nb && (nb.querySelectorAll('button, input, [tabindex]')[foAt] || nb.querySelector('button, input, [tabindex]'));
        if (t) t.focus({ preventScroll: true });
      }
    }
    // (Glinn: a left and a right click slid out at different speeds: the slide was switched off on the next redraw,
    // which comes sooner after a right-click; it now always runs to its end)
    if (fresh) { sheetEl.classList.remove('slide'); void sheetEl.offsetWidth; sheetEl.classList.add('slide'); clearTimeout(slideT); slideT = setTimeout(() => sheetEl.classList.remove('slide'), 1400); }
    sheetFor = l.id;
    // the lines start at the token's edge (the token itself stays free to click and drag), its name level with its top;
    // on the side with room
    const sr = els.stage.getBoundingClientRect(); const r = box.getBoundingClientRect();
    const cx = r.left - sr.left + r.width / 2; const cy = r.top - sr.top + r.height / 2;
    const T = Math.round(r.width / 2 + 1); const H = Math.round(r.height / 2);
    sheetEl.style.setProperty('--H', `${H}px`);
    sheetEl.classList.add('on'); // (shown before it is measured: a hidden sheet is 0 wide)
    const bars = sheetEl.querySelector('.ts-bars');
    const bw = bars ? bars.offsetWidth : 260; const bh = bars ? bars.offsetHeight : 150;
    // (YD26) the side with room; when neither has (a token at the edge, a big one zoomed in): the side with more,
    // and the bars come over the token as far as needed to stay inside the window
    const roomR = sr.width - 12 - cx - T - bw; const roomL = cx - T - bw - 12;
    const left = roomR < 0 && (roomL >= 0 || roomL > roomR);
    const fit = left ? cx - bw - 12 : sr.width - 12 - bw - cx;
    const least = left ? cx - sr.width + 12 : 12 - cx; // (the bars' own start inside the window too)
    sheetEl.style.setProperty('--T', `${Math.round(Math.max(least, Math.min(T, fit)))}px`);
    sheetEl.classList.toggle('left', left);
    sheetEl.style.left = `${Math.round(cx)}px`;
    sheetEl.style.top = `${Math.round(clamp(cy, H + 8, Math.max(H + 8, sr.height - (bh - H) - 12)))}px`;
    sheetEl.classList.toggle('moving', many ? !!(drag && drag.kind === 'token' && drag.moved) : !!(drag && (drag.kind === 'token' || drag.kind === 'fxmove' || drag.kind === 'secmove') && drag.id === l.id));
    sheetEl.classList.add('on');
    refreshTokCard(); // (audit TOKEN-11: the card beside it follows)
  }
  function spellCard(sp) {
    return [
      h('span', { class: 'card-title ellipsis' }, skinDot(sp.skin), sp.name),
      ib('bolt', rules().areas.one === 'spell' ? 'Cast again' : 'Play again', () => cmd('spell.burst', { id: sp.id }), { tip: 'Play it landing again (with sound)' }),
      ib(sp.muted ? 'volume-off' : 'volume', sp.muted ? 'Silent. Click to play its sound' : 'Plays a sound. Click to keep this one silent', () => cmd('spell.update', { id: sp.id, muted: !sp.muted }), { on: sp.muted }),
      ib('palette', 'Colour', (e) => colorMenu(e.currentTarget, sp.color, (c) => cmd('spell.update', { id: sp.id, color: c }))),
      directional(sp.shape) && !sp.attachTo ? ib('rotate-clockwise', 'Turn 15° (or Ctrl + wheel over it)', () => cmd('spell.update', { id: sp.id, angle: normAngle((sp.angle || 0) + 15) })) : null,
      cardSep(),
      ib('minus', 'One round less', () => cmd('spell.update', { id: sp.id, rounds: sp.rounds == null ? null : Math.max(0, sp.rounds - 1) })),
      h('button', { class: `card-size ${sp.duration ? 'wide' : ''}`, 'data-tip': sp.rounds == null ? 'Start counting rounds' : sp.duration ? `Round ${sp.rounds} of ${sp.duration}. Click to stop counting` : 'Rounds. Click to stop counting', onclick: () => cmd('spell.update', { id: sp.id, rounds: sp.rounds == null ? 1 : null, ...(sp.rounds != null ? { duration: null } : {}) }) }, sp.rounds == null ? '–' : sp.duration ? `${sp.rounds} / ${sp.duration}` : String(sp.rounds)),
      ib('plus', 'One round more', () => cmd('spell.update', { id: sp.id, rounds: (sp.rounds ?? 0) + 1 })),
      ib('clock', sp.duration ? `Lasts ${durText(sp.duration)}. Click to change` : 'How long it lasts (ends by itself on Next round)', (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        openMenu(r.left, r.bottom + 6, DURS.map((d) => ({ icon: null, checked: (sp.duration ?? null) === d, label: durText(d), action: () => cmd('spell.update', { id: sp.id, duration: d, ...(d ? { mode: 'stay' } : {}) }) })));
      }, { on: !!sp.duration }),
      cardSep(),
      ib('hourglass', sp.mode === 'stay' ? 'Stays until removed. Click: Burst' : 'Burst: fades after a few seconds. Click: Stays', () => cmd('spell.update', { id: sp.id, mode: sp.mode === 'stay' ? 'burst' : 'stay' }), { on: sp.mode === 'stay' }),
      ib('grid-4x4', `Players see: ${SQUARES().find(([v]) => v === sp.squares)?.[3] || 'The effect'}`, (e) => { const r = e.currentTarget.getBoundingClientRect(); openMenu(r.left, r.bottom + 6, SQUARES().map(([v, , icon, label]) => ({ icon, label, checked: sp.squares === v, action: () => showSquares(sp, v) }))); }, { on: sp.squares }),
      ib(sp.hidden ? 'eye-off' : 'eye', sp.hidden ? 'Show to players' : 'Hide from players', () => cmd('spell.update', { id: sp.id, hidden: !sp.hidden }), { on: sp.hidden, key: 'H', tip: sp.hidden ? 'Hidden' : 'Seen' }),
      ib('trash', 'Remove', () => undoable('spell.remove', { id: sp.id }), { danger: true, key: 'Del' }),
    ].filter(Boolean);
  }
  function colorMenu(anchor, current, set) {
    const r = anchor.getBoundingClientRect();
    openMenu(r.left, r.bottom + 6, FXDATA.COLORS.map((c) => ({
      icon: c.hex ? 'circle' : 'circle-off', label: c.label, checked: (current || null) === c.hex, action: () => set(c.hex), swatch: c.hex,
    })));
  }
  const normAngle = (a) => { let x = ((a % 360) + 360) % 360; if (x > 180) x -= 360; return Math.round(x * 100) / 100; };
  function soundCard(f) { // (Map sounds)
    return [h('span', { class: 'card-title ellipsis' }, iconEl(SceneView.fxIcon(f)), sndName(f)),
      ib(f.hidden ? 'volume-off' : 'volume', f.hidden ? 'Unmute' : 'Mute', () => cmd('fx.update', { id: f.id, hidden: !f.hidden }), { on: f.hidden, key: 'H' }),
      ib('minus', 'Less far', () => cmd('fx.update', { id: f.id, reach: Math.max(1, Math.round(f.reach) - 1) })),
      h('span', { class: 'card-size wide', 'data-tip': 'How far it is heard' }, sndWord(f.reach)),
      ib('plus', 'Farther', () => cmd('fx.update', { id: f.id, reach: Math.min(40, Math.round(f.reach) + 1) })), cardSep(),
      f.attachTo ? ib('user-circle', 'Carried by a token. Click to leave it here', () => { const p = view.fxPos(f); cmd('fx.update', { id: f.id, attachTo: null, x: p.x, y: p.y }); }, { on: true }) : null,
      ib('copy', 'Duplicate', () => cmd('fx.duplicate', { id: f.id, dx: grid().size, dy: 0 })),
      ib('trash', 'Remove', () => { selectFx(null); undoable('fx.remove', { id: f.id }); }, { danger: true, key: 'Del' })].filter(Boolean);
  }
  function fxCard(f) {
    if (f.kind === 'sound') return soundCard(f);
    const light = Fixtures.isLight(f);
    const out = [h('span', { class: 'card-title ellipsis' }, iconEl(SceneView.fxIcon(f)), fxLabel(f)),
      ib('adjustments-horizontal', 'Colour, strength and more', () => { ui.fxMode = lookGroup(f) || 'place'; if (light) ui.lightTab = 'sources'; else ui.fxFly = true; openPop('fx'); })];
    if (light) { // (Beta 3.54: every light: lit or put out, and its reach)
      out.push(
        ib(f.lit === false ? 'bulb-off' : 'bulb', f.lit === false ? 'Put out. Click to light it' : 'Lit. Click to put it out', () => cmd('fx.lit', { id: f.id, on: f.lit === false }), { on: f.lit !== false }),
        ib('minus', 'Less light', () => cmd('fx.lightSet', { id: f.id, bright: Math.max(5, (f.bright || 5) - 5) })),
        h('span', { class: 'card-size wide', 'data-tip': lightWord(f.bright || 0, f.dim || 0) }, pairWord(f.bright || 0, Math.max(0, (f.dim || 0) - (f.bright || 0)), '+')),
        ib('plus', 'More light', () => cmd('fx.lightSet', { id: f.id, bright: Math.min(LIGHT_REACH_MAX, (f.bright || 0) + 5) })));
    } else if (f.kind === 'emitter') {
      out.push(
        ib('minus', 'Smaller', () => cmd('fx.update', { id: f.id, r: round(Math.max(0.1, f.r / 1.25), 3) })),
        ib('plus', 'Bigger', () => cmd('fx.update', { id: f.id, r: round(Math.min(8, f.r * 1.25), 3) })));
    } else {
      out.push(
        ib('minus', 'Weaker', () => cmd('fx.update', { id: f.id, intensity: round(Math.max(0.1, (f.intensity ?? 1) - 0.2), 2) })),
        ib('plus', 'Stronger', () => cmd('fx.update', { id: f.id, intensity: round(Math.min(2, (f.intensity ?? 1) + 0.2), 2) })));
    }
    out.push(cardSep(),
      f.attachTo ? ib('user-circle', 'Carried by a token. Click to leave it here', () => { const p = view.fxPos(f); cmd('fx.update', { id: f.id, attachTo: null, x: p.x, y: p.y }); }, { on: true }) : null,
      ib(f.hidden ? 'eye-off' : 'eye', f.hidden ? 'Show to players' : 'Hide from players', () => cmd('fx.update', { id: f.id, hidden: !f.hidden }), { on: f.hidden, key: 'H', tip: f.hidden ? 'Hidden' : 'Seen' }),
      ib('trash', 'Remove', () => { selectFx(null); undoable('fx.remove', { id: f.id }); }, { danger: true, key: 'Del' }));
    return out.filter(Boolean);
  }
  // XA7: the card of several picked effects: as one effect's, for all of them; the panel has their "All N"
  function fxsCard(items) {
    const ids = items.map((f) => f.id); const lights = items.every((f) => Fixtures.isLight(f));
    const many = (c, patch) => cmd('fx.many', { cmd: c, ids, patch });
    const hidden = items.every((f) => f.hidden); const out = items.every((f) => f.lit === false);
    return [
      h('span', { class: 'card-title' }, iconEl(lights ? 'bulb' : 'sparkles'), `${items.length} ${lights ? 'lights' : 'effects'}`),
      ib('adjustments-horizontal', lights ? 'Colour, reach and more, for all of them' : 'Strength and more, for all of them', () => openPop('fx')),
      ...(lights ? [
        ib(out ? 'bulb-off' : 'bulb', out ? 'All put out. Click to light them' : 'Click to put them all out', () => many('fx.lit', { on: out }), { on: !out }),
        // (YE30: each light a step smaller or bigger from its own reach, not all set to one)
        ib('minus', 'Less light', () => cmd('fx.many', { cmd: 'fx.lightSet', patches: items.map((f) => ({ id: f.id, bright: Math.max(5, (f.bright || 5) - 5) })) })),
        ib('plus', 'More light', () => cmd('fx.many', { cmd: 'fx.lightSet', patches: items.map((f) => ({ id: f.id, bright: Math.min(LIGHT_REACH_MAX, (f.bright || 0) + 5) })) })),
      ] : []),
      cardSep(),
      ib(hidden ? 'eye-off' : 'eye', hidden ? 'Show to players' : 'Hide from players', () => many('fx.update', { hidden: !hidden }), { on: hidden, key: 'H', tip: hidden ? 'Hidden' : 'Seen' }),
      ib('trash', 'Remove', () => { setFxSelection([]); undoable('fx.many', { cmd: 'fx.remove', ids }); }, { danger: true, key: 'Del' }),
    ];
  }
  // (YD24) a token removed: what it carried (a light, an aura) stays where it stood; the note says so, with a button
  // that takes that away too. (Whether carried lights should simply go with the token is Glinn's to say.)
  async function removeToken(id, label) {
    const l = layer(id); const m = map();
    const left = l && l.role === 'token' && m ? [...m.fx.filter((f) => f.attachTo === id && !f.eye), ...m.spells.filter((s) => s.attachTo === id)] : [];
    if (!left.length) return undoable('layer.remove', { id }, label);
    const r = await cmd('layer.remove', { id });
    if (!r || !r.ok) return r;
    const isSp = (x) => m.spells.includes(x);
    const word = (x) => String(isSp(x) ? x.name : fxLabel(x) || 'light').toLowerCase();
    const fxIds = left.filter((x) => !isSp(x)).map((x) => x.id); const spIds = left.filter(isSp).map((x) => x.id);
    toast(`${label || r.label || 'Removed'}: ${left.length === 1 ? `its ${word(left[0])} stays` : `${left.length} things it carried stay`}`, {
      ms: 7000, undo: () => cmd('history.undo', { mapId: r.mapId, step: r.step }), // (audit 25 Dec 2026: its own step; the button below works on its map)
      action: { label: left.length === 1 ? `Remove the ${word(left[0])} too` : 'Remove them too', run: async () => {
        if (fxIds.length) await cmd('fx.many', { mapId: r.mapId, cmd: 'fx.remove', ids: fxIds });
        for (const sid of spIds) await cmd('spell.remove', { mapId: r.mapId, id: sid });
      } },
    });
    return r;
  }
  // (D5, Glinn 17 Dec 2026) a token (or the picked group) to the floor above or below, on the same spot of the table
  function floorSend(l, anchor) {
    const f = editFloor(); if (!f || !(f.n > 1)) return [];
    const ids = [l.id, ...groupOf(l.id).map((x) => x.id)]; const many = ids.length > 1 ? ` (${ids.length})` : '';
    // (Glinn, 17 Dec 2026) Send to floor …: every floor of the stack, the top one first, this one marked
    const pickFloor = () => {
      const r = anchor && anchor.isConnected ? anchor.getBoundingClientRect() : { left: innerWidth / 2 - 100, bottom: innerHeight / 2 };
      const list = stackOf(S.map).filter(Boolean).sort((a, b) => ((b.floor && b.floor.i) || 0) - ((a.floor && a.floor.i) || 0));
      setTimeout(() => openMenu(r.left, r.bottom - 1, [{ header: `Send to floor${many}` }, ...list.map((m) => ({ icon: 'stairs', label: m.name || 'Floor', checked: m.id === S.editMapId, action: () => { if (m.id !== S.editMapId) go(null, m.id); } }))]), 0);
    };
    const go = (dir, to) => cmd('token.floor', { ids, dir, to }).then((r) => { if (r && r.ok === false) toast(r.error || 'That did not work', { kind: 'error' }); else if (r) toast(r.label, r.undo ? { undo: () => cmd(r.undo.type, r.undo.payload) } : { ms: 2600 }); });
    return [f.i < f.n - 1 ? { icon: 'arrow-bar-up', label: `To the floor above${many}`, action: () => go('up') } : null, f.i > 0 ? { icon: 'arrow-bar-down', label: `To the floor below${many}`, action: () => go('down') } : null, f.n > 2 ? { icon: 'stairs', label: `Send to floor …${many}`, action: pickFloor } : null].filter(Boolean);
  }
  async function duplicateToken(l) {
    const n = Math.max(1, Math.round(Number(l.size) || 1)); const by = onHexes() ? Geom.hexCenter({ ...grid(), ox: 0, oy: 0 }, n, 0) : { x: n * grid().size, y: 0 }; // (4.1: whole hexes)
    const r = await cmd('layer.duplicate', { id: l.id, dx: by.x, dy: by.y }); // (audit TOKEN-8: beside it, as wide as it is: a Large copy no longer overlaps)
    if (r.selected) { ui.selected = r.selected; view.setSelected(r.selected); placeCard(); }
  }
  function selectSpell(id) {
    if (id) dropPicks();
    ui.selSpell = id;
    view.selectSpell(id);
    if (id) { ui.selected = null; view.setSelected(null); }
    placeCard();
  }
  // where a dragged effect lands: a party locked to the grid jumps from square to square
  function fxDropAt(d, pt) {
    const x = pt.x + d.dx; const y = pt.y + d.dy;
    const f = fxOf(d.id);
    if (!f || f.preset !== 'party' || f.snap === false) return { x, y };
    const q = Geom.snap(grid(), x, y, 1);
    return { x: round(q.x, 3), y: round(q.y, 3) };
  }
  // XA7 (second half, 1 Dec 2026): several effects picked on the map with the Select tool of Effects (Shift-click, a
  // box dragged with Shift), as several assets are. One alone is the usual single pick (ui.selFx); two and more are
  // ui.selFxs, with a card "5 lights" and the panel's "All 5"
  function setFxSelection(ids) {
    const list = [...new Set(ids)].filter((id) => fxOf(id));
    if (list.length <= 1) { ui.selFxs = []; selectFx(list[0] || null); return; }
    if (ui.tool === 'fx' && !ui.fxSel) { ui.fxSel = true; syncAreas(); }
    ui.selFx = null; ui.selFxs = list;
    view.selectFxs(list);
    placeCard();
    if (popId === 'fx') openPop('fx');
  }
  const fxPicks = () => (ui.selFxs.length ? ui.selFxs.slice() : ui.selFx ? [ui.selFx] : []);
  const toggleFxPick = (id) => { const cur = fxPicks(); setFxSelection(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]); };
  // what a box picks (Glinn: lights and placed effects, whatever stands on a spot; painted areas only by Shift-click)
  const fxInBox = (r) => [...new Set(view.editEffects().filter((f) => f.kind !== 'region' && !f.attachTo && f.preset !== 'party' && Number.isFinite(f.x) && f.x >= r.x && f.x <= r.x + r.w && f.y >= r.y && f.y <= r.y + r.h).map((f) => f.id))];
  function moveFxs(d, pt, done) {
    const dx = pt.x - d.p0.x; const dy = pt.y - d.p0.y;
    const patches = d.ids.map((id) => ({ id, x: round(d.from[id].x + dx, 4), y: round(d.from[id].y + dy, 4) }));
    if (done) { pending.delete(d.key); cmd('fx.many', { cmd: 'fx.update', patches, coalesce: d.key, final: true }); } else send(d.key, 'fx.many', { cmd: 'fx.update', patches });
  }
  function startFxsMove(id, e, pt) {
    const ids = ui.selFxs.filter((x) => { const g = fxOf(x); return g && !g.attachTo && g.kind !== 'region'; });
    if (!ids.includes(id)) return false;
    const from = Object.fromEntries(ids.map((x) => { const g = fxOf(x); return [x, { x: g.x, y: g.y }]; }));
    drag = { kind: 'fxmovemany', ids, from, p0: pt, sx: e.clientX, sy: e.clientY, moved: false, key: `fxs-${id}-${Date.now()}` };
    return true;
  }
  function selectFx(id) {
    if (id) dropPicks();
    const hadMany = ui.selFxs.length > 0; if (hadMany) ui.selFxs = []; // (one picked: the several let go; the view's selectFx forgets them too)
    const was = fxOf(ui.selFx);
    if (id && ui.tool === 'fx' && !ui.fxSel) { ui.fxSel = true; syncAreas(); } // (Beta 3.66: whatever picks an effect in Effects (Layers, a right-click) is the Select tool)
    ui.selFx = id;
    view.selectFx(id);
    placeCard();
    // the Effects popover shows the options of the selected effect
    const f = fxOf(id);
    if (f && Fixtures.isLight(f) && ui.lightTab !== 'sources') { ui.lightTab = 'sources'; if (ui.fxMode === 'light' && popId === 'fx') { openPop('fx'); return; } }
    if (f && ui.tool === 'fx' && lookGroup(f) && lookGroup(f) !== ui.fxMode) { ui.fxMode = lookGroup(f); if (popId === 'fx') openPop('fx'); else refreshPop(); return; }
    // (Beta 3.60) Elements: the panel is the picked effect's card, or the tiles again; let go, the effect in hand is back
    if (f && ui.tool === 'fx' && DAY.includes(f.preset) && (f.kind === 'emitter' || f.kind === 'region')) ui.dayFly = true; // (review 14 Dec 2026: a daylight picked shows its card)
    if (!f && was && (was.kind === 'emitter' || was.kind === 'region') && DAY.includes(was.preset) && (ui.fxMode === 'place' || ui.fxMode === 'paint')) { const sel = ui.fxSel; armDaylight(was.preset); ui.fxSel = sel; } // (Beta 3.64: a daylight let go: Lights → Daylight stays; bug hunt GM6: and so does Select, or the next click placed a new one)
    else if (!f && was && !Fixtures.isLight(was) && (ui.fxMode === 'place' || ui.fxMode === 'paint') && !(ui.fxMode === 'paint' && ui.region === 'roof')) armElement(ui.fxEl);
    if (popId === 'fx' && (ui.fxMode === 'place' || ui.fxMode === 'paint') && (was ? was.id : null) !== (f ? f.id : null)) { openPop('fx'); return; }
    // (Beta 3.54: the Light panel shows other rows with a light picked: made again when that changes)
    if (ui.fxMode === 'light' && popId === 'fx' && ((was && Fixtures.isLight(was)) || (f && Fixtures.isLight(f))) && (was ? was.id : null) !== (f ? f.id : null)) { openPop('fx'); return; }
    if (hadMany && popId === 'fx') { openPop('fx'); return; } // (XA7: the panel showed the several)
    refreshPop();
  }

  // =====================================================================
  // Radial menu
  // =====================================================================
  // (8 Dec 2026) the wheel's Security: what watches, what shoots, the laser grid, traps, cover and drones
  function secWheel(pt, x, y) {
    if (!SECD) return;
    const add = (sec) => { const q = secSnap(sec, pt); return cmd('mark.add', { kind: 'sec', sec, x: round(q.x, 3), y: round(q.y, 3), a: tacAngle(SECD.of(sec)) }).then((r) => { if (r && r.selected) pickSec(r.selected); }); }; // (YJ24: on the squares; YJ25: its sheet opens, whatever tool is in hand)
    const wheel = (ids, title) => Radial.open(x, y, ids.map((id) => SECD.of(id)).map((d) => ({ icon: d.icon, label: d.label, run: () => add(d.id) })), title);
    const drone = (d) => { const u = new URL(`security/${d.file}.webp`, location.href); placeToken(decodeURIComponent(u.pathname).replace(/^\/([A-Za-z]:)/, '$1'), pt); };
    const vehicles = () => { // (8 Dec 2026: 18 of them: a list, the wrecks under their own heading)
      const row = (d) => ({ icon: d.icon, label: d.label, action: () => add(d.id) });
      const all = SECD.pieces.filter((d) => d.veh);
      openMenu(x, y, [{ header: 'Vehicles' }, ...all.filter((d) => d.veh !== 'wreck').map(row), '-', { header: 'Wrecks' }, ...all.filter((d) => d.veh === 'wreck').map(row)]);
    };
    Radial.open(x, y, [
      { icon: 'device-cctv', label: 'Devices', keep: true, run: () => wheel(['camera', 'dome', 'sensor', 'turret', 'sentry', 'laser'], 'Devices') },
      { icon: 'bomb', label: 'Traps', keep: true, run: () => wheel(['mine', 'claymore', 'tripwire'], 'Traps') },
      { icon: 'wall', label: 'Cover', keep: true, run: () => wheel(SECD.pieces.filter((d) => d.group === 'cover' && !d.veh).map((d) => d.id), 'Cover') },
      { icon: 'car', label: 'Vehicles', run: vehicles },
      { icon: 'spider', label: 'Drones', keep: true, run: () => Radial.open(x, y, SECD.DRONES.map((d) => ({ icon: 'spider', label: d.label, run: () => drone(d) })), 'Drones') },
    ], 'Tactical');
  }
  function openRadial(clientX, clientY, target) {
    const pt = view.toMap(clientX, clientY);
    const markEl = target && target.closest && target.closest('.sv-mark, .sv-note, .sv-text');
    if (markEl && markEl.classList.contains('kind-jack') && Net.radial(markEl.dataset.id, clientX, clientY)) return; // (6 Dec 2026)
    if (markEl && Tools.markRadial(markEl.dataset.id, clientX, clientY)) return;
    const handle = target && target.closest && target.closest('.sv-handle');
    if (handle) {
      const hf = fxOf(handle.dataset.id);
      if (hf && hf.preset === 'party' && ui.tool !== 'fx' && ui.tool !== 'party') { // (YD12; 17 Dec 2026: the party marker's big list, as a token's)
        selectFx(hf.id); sheetHold = hf.id; placeCard(); // (Glinn, 17 Dec 2026: its big list, as a token's; the sheet stays shut)
        partyGrid(hf);
        return;
      }
      fxRadial(hf, clientX, clientY); return;
    }
    { // (8 Dec 2026) a security piece or cover under a right-click, a token not on it: its sheet, with More open
      const onTok = document.elementsFromPoint(clientX, clientY).some((e) => e.classList && e.classList.contains('sv-token'));
      const sm = !onTok ? secAt(pt) : null; // (audit YJ25: under every tool, as a token)
      if (sm) {
        pickSec(sm.id);
        sheetHold = null; placeCard();
        const mb = sheetEl && sheetEl.querySelector('.ts-more');
        if (mb) openMore(sm, mb, secMore(sm));
        return;
      }
    }
    const doorEl = target && target.closest && target.closest('.sv-door');
    if (doorEl && Walls.radial(map().walls.find((w) => w.id === doorEl.dataset.id), clientX, clientY)) return;
    if (ui.tool === 'walls' && Walls.radial(view.wallAtScreen(clientX, clientY, 9), clientX, clientY)) return;
    const assetEl = ui.tool === 'asset' && target && target.closest && target.closest('.sv-asset');
    if (assetEl && layer(assetEl.dataset.id)) { assetRadial(layer(assetEl.dataset.id), clientX, clientY); return; }
    const tokEl = document.elementsFromPoint(clientX, clientY).find((e) => e.classList && e.classList.contains('sv-token'));
    const l = tokEl ? layer(tokEl.dataset.id) : null;
    if (l) { tokenRadial(l, pt, clientX, clientY); return; }
    const label = target && target.closest && target.closest('.sv-spell-label');
    const sid = label ? label.dataset.id : view.spellAt(pt.x, pt.y);
    if (sid) { spellRadial(spellOf(sid), pt, clientX, clientY); return; }
    const roomR = 3 / zoom();
    const area = areaAt(pt); const room = area ? null : roomAt(pt); // a marked area wins over the walled room
    // (9 Dec 2026, Glinn: only what plays on the map: the fog, an area, Ping, the ruler, what is placed, the light; Effect,
    // Send to table and Undo left it) the fog where it was clicked: still covered there, Reveal; open there, Cover
    const fogOp = (mode) => (area ? { icon: mode === 'reveal' ? 'polygon' : 'eye-off', label: `${mode === 'reveal' ? 'Reveal' : 'Cover'} ${area.name}`, run: () => revealRings(area.rings, mode, pt, area.name, area.id) }
      : room ? { icon: mode === 'reveal' ? 'door' : 'eye-off', label: mode === 'reveal' ? 'Reveal room' : 'Cover room', run: () => revealRings(room.rings, mode, pt) }
        : { icon: mode === 'reveal' ? 'eye' : 'eye-off', label: mode === 'reveal' ? 'Reveal here' : 'Cover here', run: () => cmd('fog.op', { mode, shape: 'circle', x: pt.x, y: pt.y, r: roomR }) });
    Radial.open(clientX, clientY, [
      fogOp(view.fogCoveredAt(clientX, clientY) === false ? 'cover' : 'reveal'),
      { icon: spellToolIcon(), label: rules().areas.one === 'spell' ? 'Cast spell' : 'Area', keep: true, run: () => castRadial(pt, clientX, clientY) },
      { icon: 'target', label: 'Ping', run: () => ts.ping({ mapId: S.editMapId, ...pt }) },
      { icon: 'ruler-measure', label: 'Ruler', hint: 'From here to where you click next', run: () => Tools.rulerFrom(pt) },
      { icon: 'map-pin', label: 'Place', keep: true, run: () => placeRadial(pt, clientX, clientY) },
      { icon: 'sun-moon', label: 'Light', keep: true, run: () => moodRadial(clientX, clientY) },
    ], 'Here');
  }
  // (Glinn, 17 Dec 2026, style A) a right-click on a token opens the big list beside it (tokGrid)
  // VA5: the tool in hand stays in hand (Fog went to Select without a word, and the next drag did not paint). With
  // another tool the sheet is like a menu: the next click on the map, or Esc, only closes it.
  function tokenRadial(l) {
    if (ui.selSpell) { ui.selSpell = null; view.selectSpell(null); }
    ui.pickAny = ui.tool !== 'select' && ui.tool !== 'token';
    ui.selected = l.id; view.setSelected(l.id);
    sheetHold = l.id; placeCard(); // (the list alone: the sheet stays shut until a click)
    tokGrid(l);
    if (groupPick()) placeCard();
  }
  const strayPick = () => !!(ui.pickAny && (ui.selected || ui.selSpell || secOf(ui.selSec)));
  function dropStrayPick() {
    ui.pickAny = false;
    ui.selSec = null; // (YJ25)
    if (ui.selected) { ui.selected = null; view.setSelected(null); }
    if (ui.selSpell) { ui.selSpell = null; view.selectSpell(null); }
    placeCard();
  }
  // a token's conditions from a small grid that stays open (several at once); Esc or a click elsewhere closes it
  // (YD14) it opens touching the button that opened it (a rect), on the far side of the sheet from the token
  // (YI23: save given: a turn-order row's own list (rows without a token too); the same grid)
  // ---------- (Glinn, 17 Dec 2026: audit TOKEN-11) a token's choices as one card beside its sheet, in the panel look ----------
  // Conditions, Size, Light, Middle and ring: the head (icon, title, Reset, ?, X), the body built afresh when the token
  // changes; it goes with the sheet (another token, a click on the map), with Esc and with its X
  let tcard = null;
  const tokCardOpen = () => !!tcard;
  function closeTokCard() { if (!tcard) return; const t = tcard; tcard = null; if (t.ring) t.ring.close(); t.el.remove(); }
  function tokCard(l, kind, icon, title, build, reset) {
    const again = tcard && tcard.id === l.id && tcard.kind === kind; closeTokCard(); if (again) return; // (its line again: shut)
    const close = h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', 'data-key': 'Esc', onclick: () => closeTokCard() }, iconEl('x'));
    const rs = reset ? h('button', { class: 'icon-btn', 'aria-label': 'Reset', 'data-tip': 'Reset', onclick: () => { const m = tokOf(); if (m) reset(m); } }, iconEl('restore')) : null;
    const body = h('div', { class: 'tp-body' });
    const el = h('div', { class: `fl-card tp-card ts-card ts-card-${kind}`, role: 'dialog', 'aria-label': title }, tpHead(icon, title, rs, close), body);
    els.stage.append(el);
    tcard = { el, body, id: l.id, kind, build, sig: null };
    refreshTokCard();
  }
  const tokOf = () => (tcard && S && S.map ? S.map.layers.find((x) => x.id === tcard.id) : null);
  function refreshTokCard() {
    if (!tcard) return;
    const l = tokOf();
    if (!l || sheetFor !== tcard.id || !sheetEl || !sheetEl.classList.contains('on')) { closeTokCard(); return; }
    const sig = JSON.stringify([l, tcard.kind === 'light' ? [tokenLight(l.id), pcOf(l) && pcCard(pcOf(l))] : 0]);
    if (tcard.sig !== sig) { tcard.sig = sig; const kids = tcard.build(l, tcard); if (kids) tcard.body.replaceChildren(...[].concat(kids).filter(Boolean)); }
    // beside the sheet's lines, on the side it opens to; the other side when there is no room; inside the window
    const bars = sheetEl.querySelector('.ts-bars'); if (!bars) return;
    const sr = els.stage.getBoundingClientRect(); const b = bars.getBoundingClientRect(); const w = tcard.el.offsetWidth; const hh = tcard.el.offsetHeight;
    let x = sheetEl.classList.contains('left') ? b.left - sr.left - 10 - w : b.right - sr.left + 10;
    if (x + w > sr.width - 8) x = b.left - sr.left - 10 - w; else if (x < 8) x = b.right - sr.left + 10;
    tcard.el.style.left = `${Math.round(clamp(x, 8, Math.max(8, sr.width - w - 8)))}px`;
    tcard.el.style.top = `${Math.round(clamp(b.top - sr.top, 8, Math.max(8, sr.height - hh - 8)))}px`;
  }
  // its bodies
  function ringCard(l) {
    tokCard(l, 'ring', 'circle-dashed', 'Middle and ring', (m, t) => {
      if (t.ringOn) return null; // (built once: it saves as you go)
      t.ringOn = true;
      const box = h('div', { class: 'tc-ring' });
      TokenRing.open({ path: m.path, url: m.fightLook ? null : m.url, kind: m.kind, name: m.name }, { into: box, done: () => closeTokCard() }).then((r) => { if (tcard === t) t.ring = r; else if (r) r.close(); });
      return box;
    });
  }
  function condPicker(at, l, save, into) { // (into: a token card's body, audit TOKEN-11; it returns its Clear)
    const old = document.getElementById('cond-pick');
    if (old) old.remove();
    let list = [...(l.cond || [])];
    // (review 14 Dec 2026) two headings, Debuffs and Buffs, each over its own grid A to Z; a ruleset without buffs: one grid
    const known = condsOf(); const all = [...known, ...new Set(list.map((c) => FXDATA.condParts(c).name).filter((n) => !known.includes(n)))]; // (one left over from the campaign's rules before: it can be taken off here)
    const buffs = all.filter((c) => FXDATA.condBuff(rules().id, c));
    const blocks = buffs.length ? [['Debuffs', all.filter((c) => !buffs.includes(c))], ['Buffs', buffs]] : [[null, all]];
    const grids = blocks.map(() => h('div', { class: 'cond-grid' }));
    const chipsOf = () => grids.flatMap((g) => [...g.children]);
    // (5 Dec 2026: a valued condition (Clumsy, Frightened … under Pathfinder) counts: a tap turns it on at 1, each tap raises it, at 4 a tap turns it off)
    const valued = (c) => FXDATA.condValued(rules().id, c);
    const valueOf = (c) => { const e = list.find((q) => FXDATA.condParts(q).name === c); return e ? (valued(c) ? FXDATA.condParts(e).value || 1 : 1) : 0; };
    const paint = () => { for (const b of chipsOf()) { const v = valueOf(b.dataset.v); b.classList.toggle('on', v > 0); b.classList.toggle('some', !v && !!l.some && l.some.includes(b.dataset.v)); b.setAttribute('aria-pressed', String(v > 0)); const s = b.querySelector('.cond-val'); if (s) s.textContent = v ? String(v) : ''; } };
    blocks.forEach(([, names], i) => { for (const c of names) {
      grids[i].append(h('button', { class: `cond-chip ${condCls(c)}`, dataset: { v: c }, 'data-tip': valued(c) ? 'Click: 1, then 2, 3, 4, then off · Shift + click: one lower' : c.length > 13 ? c : null, onclick: (ev) => {
        const v = valueOf(c); const rest = list.filter((q) => FXDATA.condParts(q).name !== c);
        if (ev.shiftKey && valued(c)) { if (!v) return; list = v > 1 ? [...rest, `${c} ${v - 1}`] : rest; } // (audit YJ12: it drops each turn; 1 goes off)
        else list = !v ? [...list, valued(c) ? `${c} 1` : c] : valued(c) && v < FXDATA.COND_MAX ? [...rest, `${c} ${v + 1}`] : rest;
        paint();
        if (save) save(list); else cmd('layer.update', { id: l.id, cond: list, stepLabel: 'Conditions' });
      } }, c, valued(c) ? h('span', { class: 'cond-val' }) : null));
    } });
    // (YD27) Clear: the token without any
    const clearNow = () => { if (!list.length && !(l.some || []).length) return; list = []; paint(); if (save) { save(list, true); return; } undoable('layer.update', { id: l.id, cond: [], stepLabel: 'Conditions' }, 'Conditions cleared'); };
    if (into) {
      into.replaceChildren(...blocks.flatMap(([head], i) => [head ? h('div', { class: 'cond-sub' }, head) : null, grids[i]]).filter(Boolean));
      paint();
      // the same keys as the floating one: a letter jumps to the next condition with it, Enter or Space sets it
      into.addEventListener('keydown', (ev) => {
        if (ev.ctrlKey || ev.altKey || ev.metaKey) return;
        const chips = chipsOf(); const i0 = chips.indexOf(document.activeElement);
        if (ev.key === 'Enter' || ev.key === ' ') { if (i0 >= 0) { ev.preventDefault(); ev.stopPropagation(); chips[i0].click(); } return; }
        if (/^[a-z]$/i.test(ev.key)) { ev.preventDefault(); ev.stopPropagation(); const k = ev.key.toLowerCase(); const n = chips.length; for (let i = 1; i <= n; i++) { const b = chips[(i0 + i + n) % n]; if (b.dataset.v.toLowerCase().startsWith(k)) { b.focus(); break; } } }
      });
      const first = chipsOf()[0]; if (first) setTimeout(() => { if (into.isConnected && !into.contains(document.activeElement)) first.focus({ preventScroll: true }); }, 0);
      return { clear: clearNow, sync: (m) => { list = [...(m.cond || [])]; paint(); } }; // (built once; the token's list painted in)
    }
    const clear = h('button', { class: 'cond-clear', onclick: clearNow }, 'Clear');
    const box = h('div', { id: 'cond-pick', class: 'cond-pick', role: 'dialog', 'aria-label': `Conditions of ${l.name}` },
      h('div', { class: 'menu-head' }, h('span', { class: 'ellipsis' }, `${l.name}${l.n ? ` ${l.n}` : ''}`), clear),
      ...blocks.flatMap(([head], i) => [head ? h('div', { class: 'cond-sub' }, head) : null, grids[i]]));
    document.body.append(box);
    paint();
    const r = box.getBoundingClientRect();
    const sr = sheetEl && sheetEl.isConnected ? sheetEl.getBoundingClientRect() : at;
    const flip = !!(sheetEl && sheetEl.classList.contains('left')); // (the sheet sits left of its token: the picker goes left too)
    let x = flip ? Math.min(at.left, sr.left) - 4 - r.width : Math.max(at.right, sr.right) + 4;
    if (x + r.width > innerWidth - 4) x = Math.min(at.left, sr.left) - 4 - r.width; else if (x < 4) x = Math.max(at.right, sr.right) + 4;
    box.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
    box.style.top = `${Math.max(4, Math.min(at.top, innerHeight - r.height - 4))}px`;
    const off = (ev) => { if (!box.contains(ev.target)) close(); };
    // (YD27) it takes the keyboard: a letter jumps to the next condition starting with it, Enter or Space sets it
    const key = (ev) => {
      if (ev.key === 'Escape') { ev.stopPropagation(); close(); return; }
      if (ev.ctrlKey || ev.altKey || ev.metaKey) return;
      const chips = chipsOf(); const at = chips.indexOf(document.activeElement);
      if ((ev.key === 'Enter' || ev.key === ' ') && box.contains(document.activeElement)) { ev.preventDefault(); ev.stopPropagation(); document.activeElement.click(); return; }
      if (/^[a-z]$/i.test(ev.key)) {
        ev.preventDefault(); ev.stopPropagation();
        const k = ev.key.toLowerCase(); const n = chips.length;
        for (let i = 1; i <= n; i++) { const b = chips[(at + i + n) % n]; if (b.dataset.v.toLowerCase().startsWith(k)) { b.focus(); break; } }
      }
    };
    function close() { box.remove(); document.removeEventListener('pointerdown', off, true); document.removeEventListener('keydown', key, true); }
    setTimeout(() => { document.addEventListener('pointerdown', off, true); document.addEventListener('keydown', key, true); }, 0);
    const first = chipsOf()[0]; if (first) first.focus({ preventScroll: true });
  }
  // Beta 3.2: show a token to the table (table-show.js): only for the map on the table. While one turns, more join it.
  function showItems(l) {
    if (!S || !S.table) return [];
    if (S.table.liveMapId !== S.editMapId) return [{ icon: 'rotate-360', label: 'Spotlight', disabled: true, tip: 'Only for the map on the table', run: () => {} }]; // (YG41.1: greyed, it says why)
    const sh = S.show && S.show.phase === 'show' && S.show.mapId === S.editMapId ? S.show : null;
    if (sh && sh.ids.includes(l.id)) return [{ icon: 'rotate-360', label: 'Bring back', run: () => cmd('show.end') }];
    const go = (reveal) => cmd('show.start', { id: l.id, reveal }).then((r) => { if (r && !r.ok && r.error) toast(r.error, { kind: 'error' }); });
    const items = [{ icon: 'rotate-360', label: sh ? 'Add to spotlight' : 'Spotlight', hint: sh ? 'Add it to the spotlight on the TV' : 'Big in the middle of the TV', run: () => go(false) }]; // (YG30: not the eye's Show to players)
    if (l.hidden) items.push({ icon: 'eye-check', label: sh ? 'Add and reveal' : 'Spotlight and reveal', run: () => go(true) });
    return items;
  }
  function spellRadial(sp, pt, x, y) {
    ui.pickAny = ui.tool !== 'spell' && ui.tool !== 'select'; // (VA5: the tool stays in hand)
    selectSpell(sp.id);
    // (YI36.1: Burst / Stays as in the card; Glinn's rule: the wheel keeps its order from before the audit night)
    Radial.open(x, y, [
      { icon: 'bolt', label: rules().areas.one === 'spell' ? 'Cast again' : 'Play again', run: () => cmd('spell.burst', { id: sp.id }) },
      { icon: 'plus', label: 'Round +1', run: () => cmd('spell.update', { id: sp.id, rounds: (sp.rounds ?? 0) + 1 }) },
      { icon: sp.hidden ? 'eye' : 'eye-off', label: sp.hidden ? 'Unhide' : 'Hide', run: () => cmd('spell.update', { id: sp.id, hidden: !sp.hidden }) },
      { icon: 'hourglass', label: sp.mode === 'stay' ? 'Burst' : 'Stays', run: () => cmd('spell.update', { id: sp.id, mode: sp.mode === 'stay' ? 'burst' : 'stay' }) },
      { icon: 'trash', label: 'Remove', danger: true, run: () => undoable('spell.remove', { id: sp.id }) },
      (() => { const v = sp.squares === 'only' ? false : sp.squares ? 'only' : true; return { icon: v === false ? 'sparkles' : 'grid-4x4', label: v === 'only' ? `${cellsWord()} only` : v ? `Show ${cellsWord().toLowerCase()}` : 'Show effect', run: () => showSquares(sp, v) }; })(),
      { icon: 'target', label: 'Ping', run: () => ts.ping({ mapId: S.editMapId, ...pt }) },
      { icon: 'minus', label: 'Round −1', disabled: sp.rounds == null, run: () => cmd('spell.update', { id: sp.id, rounds: Math.max(0, (sp.rounds ?? 1) - 1) }) },
    ], sp.name);
  }
  function fxRadial(f, x, y) {
    if (!f) return;
    selectFx(f.id);
    if (f.kind === 'sound') { // (Map sounds)
      const far = (d) => cmd('fx.update', { id: f.id, reach: clamp(Math.round(f.reach) + d, 1, 40) });
      Radial.open(x, y, [{ icon: 'plus', label: 'Farther', run: () => far(2) }, { icon: f.hidden ? 'volume' : 'volume-off', label: f.hidden ? 'Unmute' : 'Mute', run: () => cmd('fx.update', { id: f.id, hidden: !f.hidden }) },
        f.attachTo ? { icon: 'user-circle', label: 'Leave here', run: () => { const p = view.fxPos(f); cmd('fx.update', { id: f.id, attachTo: null, x: p.x, y: p.y }); } } : { icon: 'copy', label: 'Duplicate', run: () => cmd('fx.duplicate', { id: f.id, dx: grid().size, dy: 0 }) },
        { icon: 'trash', label: 'Remove', danger: true, run: () => undoable('fx.remove', { id: f.id }) }, { icon: 'minus', label: 'Less far', run: () => far(-2) }], sndName(f));
      return;
    }
    const light = Fixtures.isLight(f); // (Beta 3.54: every light, its reach and lit or put out)
    Radial.open(x, y, [
      // N9 (open point): the same words and limits as the effect's card: a painted area is Stronger / Weaker, a placed one
      // Bigger / Smaller between 0.1 and 8
      { icon: 'plus', label: light ? 'More light' : f.kind === 'region' ? 'Stronger' : 'Bigger', run: () => (light ? cmd('fx.lightSet', { id: f.id, bright: Math.min(LIGHT_REACH_MAX, (f.bright || 0) + 5) }) : cmd('fx.update', f.kind === 'region' ? { id: f.id, intensity: round(Math.min(2, (f.intensity ?? 1) + 0.2), 2) } : { id: f.id, r: round(Math.min(8, f.r * 1.25), 3) })) },
      { icon: f.hidden ? 'eye' : 'eye-off', label: f.hidden ? 'Show' : 'Hide', run: () => cmd('fx.update', { id: f.id, hidden: !f.hidden }) }, // (YF15: Hide / Show everywhere)
      light ? { icon: f.lit === false ? 'bulb' : 'bulb-off', label: f.lit === false ? 'Light it' : 'Put it out', run: () => cmd('fx.lit', { id: f.id, on: f.lit === false }) } : null,
      f.preset === 'party' ? null : f.attachTo // (YD12: never a second party from the wheel)
        ? { icon: 'user-circle', label: 'Leave here', run: () => { const p = view.fxPos(f); cmd('fx.update', { id: f.id, attachTo: null, x: p.x, y: p.y }); } }
        : { icon: 'copy', label: 'Duplicate', disabled: f.kind === 'region', hint: f.kind === 'region' ? 'Only for placed effects' : null, run: () => cmd('fx.duplicate', { id: f.id, dx: grid().size, dy: 0 }) },
      { icon: 'trash', label: 'Remove', danger: true, run: () => undoable('fx.remove', { id: f.id }) },
      { icon: 'minus', label: light ? 'Less light' : f.kind === 'region' ? 'Weaker' : 'Smaller', run: () => (light ? cmd('fx.lightSet', { id: f.id, bright: Math.max(5, (f.bright || 5) - 5) }) : cmd('fx.update', f.kind === 'region' ? { id: f.id, intensity: round(Math.max(0.1, (f.intensity ?? 1) - 0.2), 2) } : { id: f.id, r: round(Math.max(0.1, f.r / 1.25), 3) })) },
    ].filter(Boolean), fxLabel(f));
  }
  function castRadial(pt, x, y) {
    const A = rules().areas; // (5 Dec 2026: the ruleset's own first seven)
    const mine = ui.recent.filter((n) => SPELLS.find((s) => s.name === n)); // (YJ3: this game's, before the seven are cut)
    const names = [...mine, ...A.recent.filter((n) => !mine.includes(n))].slice(0, 7);
    const items = names.map((n) => SPELLS.find((s) => s.name === n)).filter(Boolean).map((sp) => ({
      icon: skinOf(sp.skin).icon, label: sp.name, cls: `skin-${sp.skin}`, run: () => castAt(sp, pt),
    }));
    items.push({ icon: 'dots', label: `More ${A.many}`, run: () => { tacToAreas(); setTool('spell'); openPop('spell'); } }); // (audit YJ13: always the areas, not the pieces last used)
    Radial.open(x, y, items, A.one === 'spell' ? 'Cast' : 'Area'); // (audit YJ27: Place is the other wheel's name)
  }
  // the chapter's Ready list, ready to drop where the GM right-clicked (Prototype 26: it was the "Tonight" tray)
  const trayItems = () => Ready.all().filter((t) => !t.missing && t.cat !== 'maps');
  // (9 Dec 2026) the wheel's Place: the Ready list and the Library; under Cyberpunk RED Security and a jack-in point too
  function placeRadial(pt, x, y) {
    const cp = rules().id === 'cpred';
    const lib = { icon: 'photo', label: 'Library', stay: true, run: () => Drawer.open({ cat: 'tokens', purpose: 'place', at: pt }) };
    const ready = trayItems().map((t) => ({
      icon: { tokens: 'user', assets: 'trees', overlays: 'sparkles', sounds: 'music', portraits: 'messages', handouts: 'script' }[t.cat] || 'photo', label: t.name,
      // a picture of the thing itself (tokens, assets, portraits, handouts)
      thumb: (t.kind === 'image' || t.kind === 'video') && t.cat !== 'sounds' ? { path: t.path, kind: t.kind } : null,
      run: () => Drawer.useAt(t, pt),
    }));
    const party = Tools.partyMissing().length ? [{ icon: 'users', label: 'The party', hint: 'The ones not on this map, around here', run: () => Tools.placeParty(pt) }] : []; // (YU2)
    if (!cp && !ready.length && !party.length) { Radial.close(); lib.run(); return; }
    Radial.open(x, y, [
      ...party,
      ...(cp ? [{ icon: 'device-cctv', label: 'Tactical', keep: true, stay: true, run: () => secWheel(pt, x, y) }] : []), // (audit YJ27: the rail's name for these pieces)
      ...ready, lib,
      ...(cp ? [{ icon: 'plug-connected', label: 'Netrun here…', run: () => Net.addAt(pt) }] : []),
    ], 'Place');
  }
  // (YF12) a placed element a token can carry, as a light: not what is fixed to the ground or turned to a wall
  const NO_CARRY = new Set(['falls', 'whirl', 'geyser', 'devil', 'shaft', 'window', 'flare', 'glass', 'sunpatch']);
  const carriable = (d) => !!d && !d.light && !d.turn && !NO_CARRY.has(d.id);
  function placeEmitter(d, pt, tok) {
    const L = ui.look;
    if (tok) pt = { x: tok.x, y: tok.y };
    return cmd('fx.add', {
      kind: 'emitter', preset: d.id, x: pt.x, y: pt.y, attachTo: tok ? tok.id : null, r: round(d.r * (L.size || 1) * cellK(), 4), color: L.color || d.color || null,
      intensity: L.intensity, density: L.density, speed: L.speed, flicker: L.flicker,
      bright: d.light ? d.light.bright : 0, dim: d.light ? d.light.dim : 0,
      sat: L.sat ?? (L.color ? 0.7 : 0.25),
      ...(d.turn ? { angle: L.angle ?? defaultAngle(d) } : {}), ...(d.kinds ? { variant: kindOf(d, L.variant) } : {}), ...(d.light && L.wave ? { wave: L.wave } : {}),
      ...(d.spin ? { spin: L.spin === -1 ? -1 : 1, swirl: L.swirl !== false } : {}), // Second Builder (second-water-works)
      ...(d.id === 'shaft' || d.id === 'window' ? { dust: L.dust ?? 1 } : {}),
      ...beastLook(d.id),
      ...(d.id === 'window' ? { shape: L.shape || LOOK_DEFAULT.shape, grid: L.grid || LOOK_DEFAULT.grid, stretch: L.stretch ?? LOOK_DEFAULT.stretch } : {}),
    });
  }
  // Beta 3.15: a right-click while it is open only closes it (it used to open a new one at once); a click on its middle
  // closes it; opened with { modal: true } (the Map table), the click that closes it does nothing else.
  // Wheel overhaul: at most six slots: the first five items (each wheel lists them most important first) and More …,
  // which opens the rest as a plain menu. it.hint: what the middle says while the pointer is on it; it.badge: a number.
  // it.stay: always on the wheel, never folded into More … (as Remove and the like).
  // (9 Dec 2026, Glinn: "a more visually pleasing menu") a ring: each item is a slice of it, the whole slice takes the
  // pointer (a clip-path); an item that opens more (keep) unfolds them as a second ring outside its slice, the first
  // ring stays. From that second ring an item that opens more again opens a new wheel in its place.
  const RADIAL_MAX = 6;
  const RING = { r1: 54, r2: 136, pad: 1.1, o1: 143, o2: 219, span: 30 };
  const Radial = (() => {
    let el = null; let shutAt = -1e9; let modal = false; let center = null; let title0 = ''; let arcFrom = null; let at = { x: 0, y: 0 };
    // the box round one slice, from the wheel's middle (so a click in the middle of the box lands on the slice)
    function box(r1, r2, a0, a1) {
      const pts = [[r1, a0], [r1, a1], [r2, a0], [r2, a1]];
      for (let k = Math.ceil(a0 / 90) * 90; k <= a1; k += 90) pts.push([r2, k]);
      const xs = pts.map(([r, a]) => r * Math.cos(a * D2R)); const ys = pts.map(([r, a]) => r * Math.sin(a * D2R));
      const x0 = Math.floor(Math.min(...xs)) - 2; const y0 = Math.floor(Math.min(...ys)) - 2;
      return { x0, y0, w: Math.ceil(Math.max(...xs)) + 2 - x0, h: Math.ceil(Math.max(...ys)) + 2 - y0 };
    }
    function slice(r1, r2, a0, a1, ox, oy) {
      const P = (r, a) => `${(ox + r * Math.cos(a * D2R)).toFixed(1)} ${(oy + r * Math.sin(a * D2R)).toFixed(1)}`;
      const L = a1 - a0 > 180 ? 1 : 0;
      return `M${P(r2, a0)}A${r2} ${r2} 0 ${L} 1 ${P(r2, a1)}L${P(r1, a1)}A${r1} ${r1} 0 ${L} 0 ${P(r1, a0)}Z`;
    }
    // more than six: the first ones, those that stay, and More … with the rest as a plain menu
    function fold(items, title) {
      if (items.length <= RADIAL_MAX) return items;
      const keepers = [...items.filter((it) => it.stay), ...items.filter((it) => it.danger && !it.stay).slice(0, 1)];
      const top = [...items.filter((it) => !keepers.includes(it)).slice(0, RADIAL_MAX - 1 - keepers.length), ...keepers];
      const rest = items.filter((it) => !top.includes(it));
      return [...items.filter((it) => top.includes(it)), { icon: 'dots', label: 'More …', hint: rest.map((it) => it.label).join(', '), run: () => openMenu(at.x, at.y, [{ header: title }, ...rest.map((it) => ({
        icon: it.icon, label: it.label, danger: it.danger, disabled: it.disabled, checked: /(^|\s)on(\s|$)/.test(it.cls || ''), action: it.run }))]) }];
    }
    function item(it, r1, r2, a0, a1, o) {
      const mid = (a0 + a1) / 2; const rm = (r1 + r2) / 2 + (it.thumb ? 4 : 2);
      const q = box(r1, r2, a0 + RING.pad, a1 - RING.pad); const ox = -q.x0; const oy = -q.y0; // (ox, oy: the wheel's middle, in the box)
      const d = slice(r1, r2, a0 + RING.pad, a1 - RING.pad, ox, oy);
      const b = h('button', {
        class: `radial-item ${o.arc ? 'arc' : ''} ${it.danger ? 'danger' : ''} ${it.cls || ''}`, role: 'menuitem', disabled: it.disabled,
        style: `left:${q.x0}px;top:${q.y0}px;width:${q.w}px;height:${q.h}px;clip-path:path('${d}');transform-origin:${ox}px ${oy}px;--cx:${(ox + rm * Math.cos(mid * D2R)).toFixed(1)}px;--cy:${(oy + rm * Math.sin(mid * D2R)).toFixed(1)}px`,
        onpointerenter: () => { if (center) center.firstChild.textContent = it.hint || it.label; },
        onpointerleave: () => { if (center) center.firstChild.textContent = title0; },
        onclick: () => {
          if (!it.keep) { close(); it.run(); return; }
          if (o.arc) { it.run(); return; } // (from the second ring: a new wheel in its place)
          arcFrom = { b, mid }; try { it.run(); } finally { arcFrom = null; }
        },
      });
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'radial-seg'); svg.setAttribute('width', q.w); svg.setAttribute('height', q.h);
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); svg.append(p);
      b.append(svg, it.thumb ? h('span', { class: 'radial-thumb' }, Thumbs.img(it.thumb.path, it.thumb.kind, null, 'thumb')) : iconEl(it.icon), h('span', {}, it.label));
      if (it.badge) b.append(h('b', { class: 'radial-badge' }, String(it.badge)));
      if (it.thumb) b.classList.add('has-thumb');
      return b;
    }
    // the second ring: what an item of the first unfolds, outside its slice
    function arc(items0, title, from) {
      for (const x of el.querySelectorAll('.radial-item.arc')) x.remove();
      for (const x of el.querySelectorAll('.radial-item.open')) x.classList.remove('open');
      from.b.classList.add('open');
      const items = fold(items0.filter(Boolean), title);
      const n = items.length; const span = Math.min(RING.span, 300 / Math.max(1, n));
      const made = items.map((it, k) => { const a = from.mid + (k - (n - 1) / 2) * span; return item(it, RING.o1, RING.o2, a - span / 2, a + span / 2, { arc: true }); });
      for (const b of made) el.insertBefore(b, center);
      title0 = title; center.firstChild.textContent = title;
      requestAnimationFrame(() => { for (const b of made) b.classList.add('in'); });
    }
    function open(x, y, items0, title, o = {}) {
      if (arcFrom && el) { arc(items0, title, arcFrom); return; }
      if (performance.now() - shutAt < 350) return; // (the right-click that just closed it)
      close();
      modal = !!o.modal; at = { x, y };
      const items = fold(items0.filter(Boolean), title);
      document.body.classList.add('radial-open');
      el = h('div', { id: 'radial', role: 'menu' });
      title0 = title;
      center = h('div', { class: 'radial-center', 'data-tip': 'Close', onclick: () => close() }, h('span', {}, title));
      const n = items.length; const step = 360 / Math.max(1, n);
      items.forEach((it, i) => { const mid = -90 + step * i; el.append(item(it, RING.r1, RING.r2, mid - step / 2, mid + step / 2, {})); });
      el.append(center);
      document.body.append(el);
      const m = RING.o2 + 8;
      el.style.left = `${clamp(x, m, innerWidth - m)}px`;
      el.style.top = `${clamp(y, m, innerHeight - m)}px`;
      requestAnimationFrame(() => el && el.classList.add('on'));
    }
    function close() { if (el) { el.remove(); el = null; } center = null; document.body.classList.remove('radial-open'); }
    document.addEventListener('pointerdown', (e) => {
      if (!el || (e.target.closest && e.target.closest('#radial'))) return;
      const eat = modal && e.button === 0;
      close();
      if (e.button === 2) { shutAt = performance.now(); return; }
      if (!eat) return;
      // (the click that closes it does nothing else: neither this press nor the click that follows it)
      e.stopPropagation(); e.preventDefault();
      const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      document.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => document.removeEventListener('click', stop, true), 500);
    }, true);
    return { open, close, get isOpen() { return !!el; } };
  })();

  // =====================================================================
  // Spell placement
  // =====================================================================
  function snapHalf(g, p) {
    if (Geom.isHex(g)) return Geom.hexPoint(g, p.x, p.y); // (4.1: a middle or a corner; a big token's middle is a corner)
    const { u, v } = Geom.toLocal(g, p.x, p.y);
    const q = g.size / 2;
    return Geom.fromLocal(g, Math.round(u / q) * q, Math.round(v / q) * q);
  }
  // Where a spell starts for a pointer position. 5e: spheres start at a grid intersection.
  function castOrigin(p, alt) {
    const g = grid();
    if (alt) return { x: p.x, y: p.y };
    const s = ui.spell.shape;
    if (s === 'sphere' || s === 'cylinder') return Geom.isHex(g) ? Geom.hexPoint(g, p.x, p.y) : Geom.snap(g, p.x, p.y, 2); // (4.1, Glinn: on hexes a middle or a corner, the nearer)
    if (s === 'cone' || s === 'line') return snapHalf(g, p);
    return { x: p.x, y: p.y };
  }
  const directional = (shape) => shape === 'cone' || shape === 'line' || shape === 'cube';
  function aimAngle(o, p, shift) {
    let a = Math.atan2(p.y - o.y, p.x - o.x) / D2R;
    if (shift) a = Math.round(a / 15) * 15;
    return a;
  }
  // A cube clicked (not dragged) is centred on the click.
  function centredCube(p, angle, alt) {
    const g = grid();
    const c = alt ? p : Geom.snap(g, p.x, p.y, Geom.isHex(g) ? 1 : ui.spell.size / Geom.unit().cell); // (audit 25 Dec 2026: by the ruleset's square: under Cyberpunk RED, 2 m, a 4 m square lay on a cell's middle and covered halves)
    const half = Geom.distToIn(g, ui.spell.size) / 2;
    return { x: c.x - Math.cos(angle * D2R) * half, y: c.y - Math.sin(angle * D2R) * half };
  }
  function tokenUnder(clientX, clientY) {
    const el = document.elementsFromPoint(clientX, clientY).find((e) => e.classList && e.classList.contains('sv-token'));
    return el ? layer(el.dataset.id) : null;
  }
  // The spell as it would be cast from the current pointer state.
  function spellFromPointer(p, o) {
    const s = ui.spell;
    const base = { name: s.name, shape: s.shape, size: s.size, width: s.width, skin: s.skin, mode: s.mode, squares: s.squares, color: s.color || null,
      ...(s.shape === 'cone' && rules().cone === 'quarter' ? { cone: 'quarter' } : {}), ...(s.rank != null && rules().rank ? { rank: s.rank } : {}) }; // (5 Dec 2026: the PF2 cone and rank go with the area)
    if (s.shape === 'aura' && o.token) return { ...base, x: o.token.x, y: o.token.y, attachTo: o.token.id, angle: 0 };
    if (s.shape === 'aura') return null; // (YI28: an aura is cast on a token, never loose on the ground)
    if (o.origin && (o.moved || ui.aimFrom)) {
      const angle = directional(s.shape) ? aimAngle(o.origin, p, o.shift) : 0;
      if (directional(s.shape)) return { ...base, x: o.origin.x, y: o.origin.y, angle };
    }
    if (s.shape === 'cube') { const c = centredCube(p, ui.spellAngle, o.alt); return { ...base, ...c, angle: ui.spellAngle }; }
    const at = castOrigin(p, o.alt);
    return { ...base, x: at.x, y: at.y, angle: directional(s.shape) ? ui.spellAngle : 0 };
  }
  let ghostState = null;
  function updateGhost(p = ghostState && ghostState.p, o = ghostState && ghostState.o) {
    if (ui.tool !== 'spell' || !S || !S.map || !p || tacOn()) { if (view && view.map) view.setGhost(null); return; }
    ghostState = { p, o };
    const sp = spellFromPointer(p, { ...o, origin: ui.aimFrom || (o && o.origin) });
    if (!sp) { view.setGhost(null); return; } // (YI28: an aura beside a token: no ghost)
    if (sp.attachTo) { const t = layer(sp.attachTo); const c = view.travelCorr(t); view.setGhost(sp, { x: t.x + c[0], y: t.y + c[1], size: t.size || 1 }, view.spanOf(t) / 2); } // (c: on a travelling map where it shows)
    else view.setGhost(sp);
  }
  // a screen moment as the spell lands (an explosion for a fireball, holy light for a blessing)
  function impactCtl() {
    const A = rules().areas; const sel = UI.pick({ 'aria-label': `Screen effect when ${A.verbed}`, onchange: (e) => setSpell({ impact: e.target.value || null }) },
      h('option', { value: '' }, 'None'), ...Moments.LIST.filter((d) => d.dur).map((d) => h('option', { value: d.id }, d.label + (d.spot ? '' : ' (whole table)'))));
    bind(() => { if (document.activeElement !== sel) sel.value = ui.spell.impact || ''; });
    return h('label', { class: 'ctl', 'data-tip': `Plays a screen effect where the ${A.one} lands (Toolbox → Screen effects)` }, h('span', { class: 'ctl-label' }, `Screen effect when ${A.verbed}`), sel);
  }
  async function cast(sp) {
    if (directional(sp.shape)) ui.spellAngle = sp.angle;
    const counted = !!(ui.spell.count || ui.spell.duration);
    const r = await cmd('spell.add', { ...sp, ...(counted ? { mode: 'stay' } : {}), rounds: counted ? 1 : null, duration: ui.spell.duration || null, hidden: !!ui.spell.hidden }); // (YI4: an area with rounds stays for them; YI26: placed hidden)
    if (r && r.ok && !ui.spell.hidden && ui.spell.impact && Moments.BY[ui.spell.impact]) {
      const tk = sp.attachTo ? layer(sp.attachTo) : null; const c = tk ? view.travelCorr(tk) : null;
      const tpl = Geom.template(grid(), c ? { ...sp, x: tk.x + c[0], y: tk.y + c[1] } : sp, null, 0);
      cmd('moment.play', { id: ui.spell.impact, x: tpl.cx, y: tpl.cy, mapId: S.editMapId });
    }
    if (r && r.ok) {
      const preset = SPELLS.find((x) => x.name === sp.name);
      if (preset) { ui.recent = [sp.name, ...ui.recent.filter((n) => n !== sp.name)].slice(0, 28); savePrefs(); } // (YJ3: room for every game's seven)
      if (r.selected && ui.tool === 'spell') selectSpell(r.selected);
      // (YU11) a Burst is cast once: back to Select, so the next press on a token moves it instead of a second
      // Fireball; an area that stays (or counts rounds) keeps Spells in hand
      if (ui.tool === 'spell' && !counted && (sp.mode || ui.spell.mode) !== 'stay') setTool('select');
    }
    return r;
  }
  // From the radial menu: round areas land right away, cones and lines wait for a direction.
  function castAt(preset, pt) {
    pickSpell(preset);
    if (directional(preset.shape)) {
      setTool('spell');
      ui.aimFrom = castOrigin(pt, false);
      renderTopbar();
      updateGhost(pt, {});
      return;
    }
    // (YI28: an aura from the wheel goes on the token under its point, or the nearest one)
    const toks = preset.shape === 'aura' ? map().layers.filter((l) => l.role === 'token') : [];
    const token = toks.length ? toks.reduce((a, b) => (Math.hypot(b.x - pt.x, b.y - pt.y) < Math.hypot(a.x - pt.x, a.y - pt.y) ? b : a)) : null;
    const sp = spellFromPointer(pt, { token });
    if (!sp) { toast(`${shapeLabel('aura')}: no token on this map`, { kind: 'error' }); return; }
    cast(sp);
  }

  // =====================================================================
  // The hotbar: using each kind of thing, and whether it is running
  // =====================================================================
  const isSfx = (r) => /^Audio\/SFX\//i.test(r.rel || '') || /\bsfx\b/i.test(r.rel || r.path || '');
  const libItem = (it) => ({ path: it.ref.path, name: it.label, kind: it.ref.kind || 'image', cat: it.ref.cat, url: UI.pathToUrl(it.ref.path) });
  function hotWhat(it) {
    const r = it.ref || {};
    return {
      token: 'pick it up, the next click on the map places it (or drag the slot onto the map)', asset: 'use it as the asset brush (or drag the slot onto the map)',
      portrait: 'into the conversation and out again', handout: 'show it on the table, again to put it away', overlay: 'on this map, again to take it off',
      sound: r.pad ? ((S && S.settings && S.settings.soundPads || {})[r.pad] || {}).loop ? 'loop it on the table, again to stop it' : 'play it on the table' : isSfx(r) ? 'play it once on the table' : 'play it on this map, again to stop it', mood: 'play this Spotify mood, again to pause it',
      moment: 'play it on the table', cue: 'play the cue', wheel: 'spin it on the table', roll: 'roll it on the table', death: 'a death save on the table',
      spell: `${rules().areas.verb} it: the next click on the map`, element: 'take it in hand: the next click or drag on the map makes it', tac: 'take it in hand: the next click on the map places it', trigger: 'play the trigger, again to take it back', weather: 'this weather, again for none', light: 'this light', map: 'send it to the table', panel: 'open or close the panel',
      snap: r === 'next' ? 'the next snapshot of the map on the table' : 'play the snapshot (its transition, onto the table)',
      lights: ({ follow: 'room lights follow the table', room: 'normal room light', off: 'the lamps switch off', release: 'Tablescape lets go of the lamps', dim: 'the lamps 20 % darker', bright: 'the lamps 20 % brighter (while they are off: on again at 20 %)' })[r] || 'this lamp scene (again: back to the table)',
      tool: typeof r === 'string' && (r.includes(':') || (railItem(r) || {}).tool) ? 'switch to this tool (again: its panel)' : 'open or close it',
      door: 'open or close this door',
      do: doValue(r) ? doValue(r).def.what : ({ send: 'send this map to the table', blackout: 'blackout on or off', quiet: 'all table sound out, again to bring it back', next: 'next turn (no fight: next round)', fight: 'fight music on or off',
        strike: 'a lightning flash on the table', 'stop-moments': 'stop the screen effects that are on', 'close-panels': 'close every Toolbox panel that is open', 'floor-up': 'the floor above', 'floor-down': 'the floor below', travel: 'the ground slides on, or halts', grid: 'the grid on or off', fit: 'fit your view to the table', again: 'movement again for every phone', join: 'the players\' join code on the table, again to take it off',
        'fight-start': 'round 1 begins with the first in the list', 'fight-end': 'end the fight', prev: 'back one turn', 'roll-enemies': `d${rules().turn.die} + bonus for every enemy without a number`, 'init-sort': 'highest first',
        'sp-toggle': 'pause Spotify, again to go on', 'sp-next': 'the next song', 'sel-hide': 'hide what is selected, again to show it', 'sel-lock': 'lock the selected assets, again to unlock',
        'sel-dup': 'a copy of the selected token or asset', 'page-next': 'the next page of this hotbar', 'page-prev': 'the page before',
        pause: 'pause every phone, again to go on', storm: 'a storm in the living trees, again: it passes', 'talk-end': 'end the conversation', 'ho-clear': 'put all handouts away' })[r] || '', // (audit 25 Dec 2026: these had no words)
      fog: typeof r === 'object' && r ? 'reveal this marked area' : ({ toggle: 'fog on or off on this map', reveal: 'the fog tool: reveal', cover: 'the fog tool: cover', brush: 'the fog tool with the brush', rect: 'the fog tool with rectangles', lasso: 'the fog tool with the lasso',
        room: 'the fog tool: a room at a click', 'reveal-all': 'reveal the whole map', 'cover-all': 'cover the whole map' })[r] || '',
    }[it.kind] || '';
  }
  function hotLive(it) {
    const r = it.ref || {};
    const m = S && S.map;
    switch (it.kind) {
      case 'token': return ui.tool === 'token' && ui.tok && ui.tok.brush && ui.tok.brush.path === r.path;
      case 'asset': { const tr = Trees.ofPath(r.path); return ui.tool === 'asset' && (tr ? ui.assetTab === 'living' && livingPick().v === tr.v && ui.living.size === tr.size : ui.assetTab === 'library' && !!ui.brush && ui.brush.path === r.path); }
      case 'portrait': return !!(S.talk && S.talk.cast.some((x) => x.path === r.path));
      case 'handout': return (S.handouts || []).some((x) => x.path === r.path);
      case 'trigger': return (S.trigOn || []).includes(r.id); // (XA2: on: the next click takes it back)
      case 'overlay': return !!(m && m.layers.some((l) => l.role === 'overlay' && l.path === r.path));
      case 'sound': if (r.pad) return !!(TB.padPlaying && TB.padPlaying(r.pad)); return !isSfx(r) && !!(m && m.layers.some((l) => l.role === 'audio' && l.path === r.path)); // (YL1: a Soundboard pad lights as the pad does)
      case 'mood': return !!(S.spotify && S.spotify.playingMood === r && S.spotify.now && S.spotify.now.playing);
      case 'moment': return (S.moments || []).some((x) => x.id === r && !x.stop && Moments.alive(x, Date.now()));
      case 'weather': return !!(m && m.weather.name === it.label && m.weather.layers.some((l) => !l.dying));
      case 'light': return !!(m && m.light.mood === r);
      case 'map': return S.table.liveMapId === r;
      case 'panel': return !!(Floats && Floats.isOpen(r));
      case 'lights': { const L = S.lights; if (!L || !L.started || r === 'dim' || r === 'bright') return false; return ['follow', 'room', 'off', 'release'].includes(r) ? L.mode === r : L.mode === 'scene' && L.sceneId === r; }
      case 'spell': return ui.tool === 'spell' && !tacOn() && ui.spell.name === r;
      case 'tac': return ui.tool === 'spell' && tacOn() && ui.tacPiece === r;
      case 'element': return ui.tool === 'fx' && !ui.fxSel && fxGroup() === 'elements' && !!ui.fxEl && elKey(ui.fxEl) === r; // (YF10)
      case 'tool': return toolLive(r);
      case 'door': { const w = m && r && r.map === m.id && (m.walls || []).find((x) => x.id === r.id); return !!(w && (w.door ? w.open : !w.shut)); } // (Beta 3.1: a window, open)
      case 'do': return r === 'blackout' ? !!S.table.blackout : r === 'quiet' ? !!(S.sound && S.sound.quiet) : r === 'fight' ? !!(S.sound && S.sound.fightNow) : r === 'grid' ? !!(m && m.grid.show)
        : r === 'storm' ? !!(m && m.wind && m.wind.storm)
        : r === 'join' ? !!(S.players && S.players.join) // (F1: lit while the join code is on the TV)
        : r === 'pause' ? !!(S.players && S.players.pace === 'paused') // (audit YM22: lit while the phones are paused)
        : r === 'fight-start' ? !!(S.init && S.init.running) // (YU13: lit while the fight is on)
        : r === 'sp-toggle' ? !!(S.spotify && S.spotify.now && S.spotify.now.playing)
        : doValue(r) ? (doValue(r).key === 'timer' ? ownTimer(r) : doValue(r).key === 'break' ? !!S.brk : doValue(r).key === 'dark' ? !!(m && Math.round((m.light.darkness || 0) * 100) === doValue(r).v) : false) : false;
      case 'snap': { const lm = allMaps().find((x) => x.id === S.table.liveMapId); return r !== 'next' && !!(lm && (lm.snaps || []).some((x) => x.id === r && x.at)); }
      case 'fog':
        if (m && r && typeof r === 'object') return r.map === m.id && (m.areas || []).some((x) => x.id === r.area && x.open); // (YE14: an open area lights)
        if (!m || typeof r !== 'string') return false;
        if (r === 'toggle') return !!m.fog.enabled;
        if (r === 'reveal' || r === 'cover') return ui.tool === 'fog' && ui.fogMode === r;
        if (r === 'brush' || r === 'lasso' || r === 'rect' || r === 'room') return ui.tool === 'fog' && ui.fogShape === r;
        return false;
      default: return false;
    }
  }
  // the fog tools on the hotbar (offered in the Fog menu: drag them onto a slot, or right-click)
  const FOG_HOT = {
    toggle: { label: 'Fog on/off', icon: 'cloud-fog' }, reveal: { label: 'Reveal', icon: 'eye' }, cover: { label: 'Cover', icon: 'cloud-fog' },
    brush: { label: 'Fog: brush', icon: 'brush' }, lasso: { label: 'Fog: lasso', icon: 'lasso' }, rect: { label: 'Fog: rectangle', icon: 'square' }, room: { label: 'Fog: room', icon: 'door' },
    'reveal-all': { label: 'Reveal all', icon: 'sun' }, 'cover-all': { label: 'Cover all', icon: 'cloud' },
  };
  const fogHot = (k) => (FOG_HOT[k] ? { kind: 'fog', ref: k, ...FOG_HOT[k] } : null);
  // Prototype 24: tools and single actions on the hotbar. A tool is a rail button (its id) or a map tool of the Toolbox
  // ('point:ping' …): drag it onto a slot or right-click it. Actions: right-click their button, or an empty slot.
  const railItem = (id) => RAIL.flatMap((g) => (g && g.items) || []).find((x) => x.id === id);
  const HOT_RAIL = (it) => it && !it.pin && !['home', 'undo', 'redo', 'build', 'snaps'].includes(it.id);
  const toolHot = (id, label, icon) => ({ kind: 'tool', ref: id, label, icon });
  const mapToolMode = (t) => (t === 'point' ? ui.point && ui.point.mode : t === 'draw' ? ui.draw && ui.draw.mode : t === 'mark' ? (ui.mark && ui.mark.mode === 'counter' ? 'counter' : 'marker') : null);
  function toolLive(r) {
    if (typeof r !== 'string') return false;
    if (r.includes(':')) { const [t, mode] = r.split(':'); return ui.tool === t && mapToolMode(t) === mode; }
    const it = railItem(r);
    if (!it) return false;
    return it.tool ? ui.tool === r : r === 'library' ? !!ui.drawer : popId === r;
  }
  function toolRun(r) {
    if (typeof r !== 'string') return;
    if (r.includes(':')) { // a map tool: the mouse switches to it; pressed again, its panel opens
      const [t, mode] = Tools.normTool(...r.split(':')); // (Third Builder (third-marks-tool): Draw → Text on an old hotbar is Marks → Label)
      if (toolLive(r)) { togglePop(t); return; }
      Tools.setMode(t, mode); setTool(t);
      return;
    }
    const it = railItem(r);
    if (it && HOT_RAIL(it)) railClick(it, railButton(r) || els.rail);
  }
  const HOT_RENAMED = { Moments: 'Screen effects', Talk: 'Conversation', Portraits: 'Conversation', /* (Prototype 30) */ 'Phone & tablet': 'Gamemaster remote', Remote: 'Gamemaster remote', 'Players\' phones': 'Player phones', Characters: 'Character cards', 'Fog brush': 'Fog: brush',
    'Fog rectangle': 'Fog: rectangle', Quiet: 'Mute', 'Stop moments': 'Stop effects', Party: 'Party marker', Sound: 'Ambience', Keys: 'Guide' };
  const DO_HOT = {
    send: { label: 'Send to table', icon: 'cast' }, blackout: { label: 'Blackout', icon: 'screen-share-off' }, quiet: { label: 'Mute', icon: 'volume' },
    next: { label: 'Next turn', icon: 'player-track-next' }, fight: { label: 'Fight music', icon: 'swords' }, strike: { label: 'Lightning strike', icon: 'cloud-storm' },
    'stop-moments': { label: 'Stop effects', icon: 'player-stop' }, grid: { label: 'Grid on/off', icon: 'grid-4x4' }, fit: { label: 'Fit the view', icon: 'zoom-scan' },
    'floor-up': { label: 'Floor up', icon: 'chevron-up' }, 'floor-down': { label: 'Floor down', icon: 'chevron-down' }, // (Floors)
    travel: { label: 'Travel: Go or Halt', icon: 'route' }, // (16 Dec 2026, travel maps)
    'close-panels': { label: 'Close all panels', icon: 'arrows-minimize' }, // (UI audit VH1: every Toolbox panel at once; in the search and for the Hotbar)
    join: { label: 'Join code', icon: 'qrcode' }, // (F1: the players' code on the TV, again: off)
    pause: { label: 'Pause phones', icon: 'player-pause' }, // (audit YM22: the Player phones panel's Paused, in one key)
    storm: { label: 'Storm in the trees', icon: 'tornado' }, // (Beta 3.20: the living trees; again: the storm passes)
    'talk-end': { label: 'End the conversation', icon: 'player-stop' }, 'ho-clear': { label: 'Clear the handouts', icon: 'x' }, // (YN11: for the phone's deck, and the hotbar)
    // fight (the Initiative panel's buttons)
    'fight-start': { label: 'Start the fight', icon: 'swords' }, 'fight-end': { label: 'End the fight', icon: 'player-stop' }, prev: { label: 'Previous turn', icon: 'player-skip-back' },
    'roll-enemies': { label: 'Roll enemies', icon: 'dice' }, 'init-sort': { label: 'Sort initiative', icon: 'sort-descending' },
    // Spotify
    'sp-toggle': { label: 'Spotify play/pause', icon: 'player-play' }, 'sp-next': { label: 'Spotify next song', icon: 'playlist' },
    // what is selected on the map
    'sel-hide': { label: 'Hide/show selected', icon: 'eye-off' }, 'sel-lock': { label: 'Lock/unlock asset', icon: 'lock' }, 'sel-dup': { label: 'Duplicate selected', icon: 'copy' },
    // the hotbar itself
    'page-next': { label: 'Next hotbar page', icon: 'chevron-down' }, 'page-prev': { label: 'Previous hotbar page', icon: 'chevron-up' },
  };
  const DO_GROUPS = [['Table', ['send', 'blackout', 'quiet', 'join', 'pause', 'strike', 'storm', 'stop-moments', 'grid', 'fit', 'close-panels', 'floor-up', 'floor-down', 'travel', 'talk-end', 'ho-clear']], ['Fight', ['fight-start', 'next', 'prev', 'roll-enemies', 'init-sort', 'fight-end', 'fight']],
    ['Selection', ['sel-hide', 'sel-lock', 'sel-dup']], ['Spotify', ['sp-toggle', 'sp-next']], ['Hotbar', ['page-next', 'page-prev']]];
  // H: hide or show what is selected (a token, a marker, assets, a spell area, an effect)
  // VB10: T says what it sent, and takes it back while another map was on the table before
  function sendByKey(quick) {
    if (!S.map) return;
    sendMap(undefined, quick);
  }
  // (audit YO3) every way of sending a map (T, the map bar, a tile's menu, the hotbar) says what it did, with Undo
  // (audit YO19) quick: a plain fade instead of the map cover (Shift+T); the Undo of a send fades back the same way
  function sendMap(id, quick) {
    const target = id || S.editMapId;
    if (!target) return Promise.resolve(null);
    if (target === S.table.liveMapId) { if (S.table.open && S.view && S.view.windowed) cmd('table.open'); toast('Already on the table', { ms: 1400 }); return Promise.resolve(null); } // (YV10: a table window hidden behind comes to the front)
    const before = S.table.liveMapId || null;
    const m = chapters().flatMap((c) => c.maps).find((q) => q.id === target);
    // (YA39) T, the hotbar and a tile's menu as the button: no empty grid on the TV
    if (m && !m.bgPath && !m.missing && !m.drawn && !m.broken) { const error = 'Give the map a picture first'; toast(error, { ms: 2200 }); return Promise.resolve({ ok: false, error }); }
    const name = (target === S.editMapId && S.map && S.map.name) || (m && m.name) || 'This map';
    return cmd('table.send', { id: target, fade: !!quick }).then((r) => {
      if (r && r.ok === false) { if (r.error) toast(r.error, { kind: 'error' }); return r; }
      if (r && r.noParty) { sentNote(r, before ? { undo: () => cmd('table.send', { id: before, fade: true }) } : {}); return r; }
      toast(r && r.dark ? `On the table (blacked out): ${name}. B shows it` : `On the table: ${name}`, before ? { undo: () => cmd('table.send', { id: before, fade: true }) } : { ms: 2200 });
      return r;
    });
  }
  // YV11 (UX audit, 12 Dec 2026): a map sent while the phones move and none of the party's tokens are on it: the GM
  // reads so, with Place the party (the same as Tokens → Party → All here: the next click places them)
  function sentNote(r, o = {}) {
    if (!r || !r.noParty) return r;
    toast(r.label, { ms: 9000, ...o, action: { label: 'Place the party', run: async () => {
      if (S.editMapId !== r.id) { await cmd('edit.open', { id: r.id }); for (let i = 0; i < 60 && S.editMapId !== r.id; i++) await new Promise((k) => setTimeout(k, 25)); }
      Tools.armParty();
    } } });
    return r;
  }
  // VD5: "Put on the map" / "Pick on the map" of a trigger ends (Esc, Cancel, another tool, another map, its panel closed)
  function endTrigAim() {
    if (!ui.trigPlace && !ui.trigPick) return false;
    ui.trigPlace = null; ui.trigPick = null;
    if (Floats) Floats.refresh();
    return true;
  }
  for (const k of ['trigPlace', 'trigPick']) { // (the top bar follows them, whoever sets them)
    let v = ui[k] || null;
    Object.defineProperty(ui, k, { enumerable: true, get: () => v, set: (x) => { const was = !!v; v = x || null; if (was !== !!v) { try { renderTopbar(); } catch { /* (not built yet) */ } } } });
  }
  function toggleSelHidden() {
    const many = groupPick();
    if (many && many.k !== 'toks') { if (many.k === 'doors') return false; const hid = !many.lights.every((f) => f.hidden); groupLights(many.lights, 'fx.update', { hidden: hid }, hid ? 'Lights hidden' : 'Lights shown'); return true; }
    if (ui.selected) { // (YB12: a token shown or hidden says so, with Undo)
      const l = layer(ui.selected); const g = l ? [l, ...groupOf(l.id)] : [];
      if (g.length > 1) { const hid = !g.every((x) => x.hidden); cmd('layer.many', { patches: g.map((x) => ({ id: x.id, hidden: hid })) }).then((r) => { if (r && r.ok) toast(`${g.length} tokens: ${hid ? 'hidden' : 'shown'}`, { undo: () => cmd('history.undo', { mapId: r.mapId, step: r.step }) }); }); } // (Shift-picked together: all of them)
      else if (l) { const hid = !l.hidden; const name = `${l.name || 'Token'}${l.n ? ` ${l.n}` : ''}`; cmd('layer.update', { id: l.id, hidden: hid }).then((r) => { if (r && r.ok) toast(`${name}: ${hid ? 'hidden' : 'shown'}`, { undo: () => cmd('history.undo', { mapId: r.mapId, step: r.step }) }); }); }
    }
    else if (ui.selMark) Tools.toggleSelectedHidden();
    else if (ui.selSec && ui.tool === 'select' && secOf(ui.selSec)) { const m = secOf(ui.selSec); cmd('mark.update', { id: m.id, hidden: !m.hidden }); } // (8 Dec 2026)
    else if (ui.selAssets.length > 1) { const ls = ui.selAssets.map(layer).filter(Boolean); const hid = !ls.every((l) => l.hidden); cmd('layer.many', { patches: ls.map((l) => ({ id: l.id, hidden: hid })) }); }
    else if (ui.selAsset) { const l = layer(ui.selAsset); if (l) cmd('layer.update', { id: l.id, hidden: !l.hidden }); }
    else if (ui.selSpell) { const sp = spellOf(ui.selSpell); if (sp) cmd('spell.update', { id: sp.id, hidden: !sp.hidden }); }
    else if (ui.selFxs.length > 1) { const fs2 = ui.selFxs.map(fxOf).filter(Boolean); cmd('fx.many', { cmd: 'fx.update', ids: fs2.map((f) => f.id), patch: { hidden: !fs2.every((f) => f.hidden) } }); } // (XA7)
    else if (ui.selFx) { const f = fxOf(ui.selFx); if (f) cmd('fx.update', { id: f.id, hidden: !f.hidden }); }
    else return false;
    return true;
  }
  const doHot = (k) => (DO_HOT[k] ? { kind: 'do', ref: k, ...DO_HOT[k] } : null);
  // Prototype 25: one list of everything that can go on the hotbar (right-click a slot → Add … / Change …)
  let hotPickOpen = new Set(['tools', 'maptools']);
  async function hotPicker(at) {
    const KEY = Hotbar.KEYS[at % Hotbar.SLOTS];
    let groups = null; let query = '';
    const rail = RAIL.flatMap((g) => (g && g.items) || []).filter((x) => HOT_RAIL(x)).map((x) => toolHot(x.id, x.label, x.icon));
    const local = [
      { id: 'tools', label: 'Tools', items: rail },
      { id: 'maptools', label: 'Map tools', items: Object.entries(MAP_TOOLS).map(([id, d]) => toolHot(id, d.label, d.icon)) },
      { id: 'panels', label: 'Panels', items: TB.PANELS.map((x) => ({ kind: 'panel', ref: x.id, label: x.label, icon: x.icon })) },
      ...DO_GROUPS.map(([title, keys]) => ({ id: `do-${title}`, label: `Actions: ${title.toLowerCase()}`, items: keys.map(doHot) })),
      { id: 'values', label: 'Actions with a value', items: Object.entries(DO_VALUES).map(([key, d]) => ({ ask: key, label: d.label, icon: d.icon })) },
    ];
    const q = h('input', { type: 'search', placeholder: 'Find …', 'aria-label': 'Find something for the hotbar', spellcheck: 'false' });
    const list = h('div', { class: 'dk-cat-list hp-list' });
    const dlg = dialog(`Hotbar slot ${KEY}`, h('div', { class: 'dk-cat hot-pick' }, q, list)); // (H4: doors and dragging: the Guide's Help, Hotbar)
    const put = async (it) => {
      let item = it;
      if (it.ask) { item = await askDoValue(it.ask); if (!item) return; }
      Hot.setSlot(at, { kind: item.kind, label: item.label, icon: item.icon || null, ref: item.ref ?? null });
      dlg.close();
    };
    const fill = () => {
      const t = query.trim().toLowerCase();
      const all = [...local, ...(groups || [])];
      list.replaceChildren(...all.map((g) => {
        const items = g.items.filter((it) => !t || it.label.toLowerCase().includes(t) || (it.sub || '').toLowerCase().includes(t));
        if (!items.length) return null;
        const d = h('details', { class: 'dk-grp', open: !!t || hotPickOpen.has(g.id) || undefined },
          h('summary', {}, g.label, h('small', {}, String(items.length))),
          h('div', { class: 'dk-items' }, ...items.slice(0, 400).map((it) => h('button', { class: 'dk-item', 'data-tip': it.sub ? `${it.label} (${it.sub})` : it.label, onclick: () => put(it) },
            iconEl(it.icon || Hotbar.ICON[it.kind] || 'square'), h('span', { class: 'ellipsis' }, it.label)))));
        if (!t) d.addEventListener('toggle', () => { if (d.open) hotPickOpen.add(g.id); else hotPickOpen.delete(g.id); });
        return d;
      }).filter(Boolean), groups ? '' : h('p', { class: 'hint' }, 'Loading the library …')); // (replaceChildren would write "null")
    };
    q.addEventListener('input', () => { query = q.value; fill(); });
    fill();
    setTimeout(() => q.focus(), 30);
    try { const r = await window.ts.remote('catalog', { pc: true }); groups = (r && r.groups) || []; } catch { groups = []; }
    if (dlg.el.isConnected) fill();
  }
  // Prototype 25: actions with a value. The ref is 'name:value': timer:300 (seconds), break:10 (minutes), dark:60 and spvol:40 (%)
  const DO_VALUES = {
    timer: { label: 'Countdown …', icon: 'hourglass', ask: 'Countdown: minutes (or 1:30)', start: '5', parse: (t) => { const m = /^(\d+):(\d{1,2})$/.exec(t.trim()); const sec = m ? Number(m[1]) * 60 + Number(m[2]) : Math.round(parseFloat(t.replace(',', '.')) * 60); return sec >= 1 && sec <= 5999 ? sec : null; },
      name: (v) => `Countdown ${v % 60 ? `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}` : `${v / 60} min`}`, what: 'start this countdown on the table, again to stop it' },
    break: { label: 'Break …', icon: 'coffee', ask: 'Break: minutes', start: '10', parse: (t) => { const n = Math.round(parseFloat(t)); return n >= 1 && n <= 180 ? n : null; }, name: (v) => `Break ${v} min`, what: 'start this break, again to end it' },
    dark: { label: 'Darkness …', icon: 'moon', ask: 'Darkness of the map: 0 to 100 %', start: '60', parse: (t) => { const n = Math.round(parseFloat(t)); return n >= 0 && n <= 100 ? n : null; }, name: (v) => `Darkness ${v} %`, what: 'set the map\'s darkness to this' },
    spvol: { label: 'Spotify volume …', icon: 'brand-spotify', ask: 'Spotify volume: 0 to 100 %', start: '40', parse: (t) => { const n = Math.round(parseFloat(t)); return n >= 0 && n <= 100 ? n : null; }, name: (v) => `Spotify ${v} %`, what: 'set Spotify to this volume' },
  };
  // (YG18) a countdown slot keeps how it was set up: timer:300:dramatic:right:1:<label>; an old timer:300 follows the panel
  const doValue = (r) => { const m = typeof r === 'string' && /^([a-z]+):(\d+)(?::(.*))?$/.exec(r); return m && DO_VALUES[m[1]] ? { key: m[1], v: Number(m[2]), def: DO_VALUES[m[1]], more: m[3] || null } : null; };
  const timerOfSlot = ({ v, more }) => {
    if (!more) return { mode: ui.timer.mode, seconds: v, label: '', sound: ui.timer.sound, side: ui.timer.side || 'right' };
    const [mode, side, snd, label] = more.split(':');
    let l = ''; try { l = decodeURIComponent(label || ''); } catch { l = ''; }
    return { mode: mode === 'dramatic' ? 'dramatic' : 'normal', seconds: v, label: l, sound: snd !== '0', side: side || 'right' };
  };
  const hotTimers = new Map(); // slot ref -> the countdown it started
  const ownTimer = (r) => { const t = S && S.timer; if (!t) return false; if (hotTimers.get(r) === t.id) return true; const o = timerOfSlot(doValue(r)); return t.mode === o.mode && (t.label || '') === o.label && t.total === o.seconds; };
  async function askDoValue(key) {
    const def = DO_VALUES[key];
    const t = await askText(def.ask, def.start);
    if (t == null || !String(t).trim()) return null;
    const v = def.parse(String(t));
    if (v == null) { toast('That number does not fit', { kind: 'error' }); return null; }
    return { kind: 'do', ref: key === 'timer' ? `timer:${v}:${ui.timer.mode}:${ui.timer.side || 'right'}:${ui.timer.sound ? 1 : 0}:` : `${key}:${v}`, label: def.name(v), icon: def.icon }; // (YG18: keeps the mode it was made in)
  }
  async function doValueRun(val, ref) {
    const { key, v } = val;
    const m = S && S.map;
    if (key === 'timer') { if (S.timer && ownTimer(ref)) cmd('timer.stop'); else cmd('timer.start', timerOfSlot(val)).then((x) => { if (x && x.id) hotTimers.set(ref, x.id); }); } // (YG18: its own stops, another one is replaced)
    else if (key === 'break') { if (S.brk) cmd('break.end'); else cmd('break.start', { minutes: v }); }
    else if (key === 'dark') { if (m) cmd('light.update', { darkness: v / 100, fade: true, label: `Darkness ${v} %` }); }
    else if (key === 'spvol') { const x = await window.ts.spotify('control', { action: 'volume', volume: v }); if (x && x.error) refuse(x.error, { kind: 'error' }); else window.ts.settings({ spotify: { volume: v } }); }
  }
  // YN1: what a key could not do, said in a plain sentence: toasted here, and handed back to the phone that pressed it
  let hotNo = null;
  const refuse = (msg, o) => { hotNo = msg; toast(msg, o); };
  async function doRun(r) {
    const m = S && S.map;
    const val = doValue(r);
    if (val) { await doValueRun(val, r); return; }
    switch (r) {
      case 'send': { if (isLive()) break; const x = await sendMap(); if (x && x.ok === false && x.error) hotNo = x.error; break; } // (YO3 with YN1: sendMap says it, the phone's key hears the refusal)
      case 'blackout': if (S.table.open) cmd('table.blackout'); else refuse('The table is closed', { ms: 1600 }); break;
      case 'quiet': cmd('sound.quiet'); break;
      case 'next': Tools.nextRound(); break;
      case 'fight': cmd('sound.fight', {}); break;
      case 'strike': cmd('strike.now', {}); toast('Lightning!', { ms: 1200 }); break;
      case 'storm': { if (!m) { refuse('No map is open', { ms: 1600 }); break; } const x = await cmd('wind.storm', {}); if (x && x.label) toast(m.layers.some((l) => l.tree) ? x.label : `${x.label} (this map has no living trees)`, { ms: 1800 }); break; }
      case 'stop-moments': Show.stopAll(); break; // (YG6: with its message and Undo)
      case 'talk-end': cmd('talk.off'); break; // (YN11)
      case 'ho-clear': cmd('handout.hide', {}); break;
      case 'close-panels': if (Floats) Floats.closeAll(); break;
      case 'floor-up': case 'floor-down': if (!editFloor()) refuse('This map has no floors', { ms: 1600 }); else floorGo(r === 'floor-up' ? 'up' : 'down'); break; // (Floors)
      case 'travel': if (editFloor()) refuse('A floor of a stack does not travel', { ms: 1600 }); else { const tr = travelOf(); travelSend(travelFight() ? { fight: !(tr && tr.fight) } : { go: !(tr && tr.go) }); } break; // (travel maps)
      case 'grid': if (m) { cmd('grid.update', { show: !m.grid.show }); toast(m.grid.show ? 'Grid off' : 'Grid on', { ms: 1200 }); } else refuse('No map is open', { ms: 1600 }); break; // (YB12)
      case 'fit': view.fit(); break;
      case 'fight-start': startFight(); break;
      case 'fight-end': await Tools.endFight(); break; // (YI30)
      case 'prev': cmd('init.prev'); break;
      case 'roll-enemies': { const x = await cmd('init.roll', {}); if (x && !x.ok && x.error) refuse(x.error); else if (x && x.ok) toast(x.label, { undo: () => cmd(x.undo.type, x.undo.payload) }); break; }
      case 'init-sort': { const x = await cmd('init.sort'); if (x && x.ok) toast(x.label, { undo: () => cmd(x.undo.type, x.undo.payload) }); break; } // (YI7)
      case 'sp-toggle': { const n = (S.spotify && S.spotify.now) || {}; const x = await (n.playing ? window.ts.spotify('stop', {}) : window.ts.spotify('control', { action: 'resume' })); if (x && x.error) refuse(x.error, { kind: 'error' }); break; }
      case 'sp-next': { const x = await window.ts.spotify('control', { action: 'next' }); if (x && x.error) refuse(x.error, { kind: 'error' }); break; }
      case 'sel-hide': if (!toggleSelHidden()) toast('Select something on the map first', { ms: 1600 }); break;
      case 'sel-lock': {
        const ls = (ui.selAssets.length ? ui.selAssets : ui.selAsset ? [ui.selAsset] : []).map(layer).filter(Boolean);
        if (!ls.length) { toast('Select an asset first', { ms: 1600 }); break; }
        const lock = !ls.every((l) => l.locked);
        cmd('layer.many', { patches: ls.map((l) => ({ id: l.id, locked: lock })) });
        break;
      }
      case 'sel-dup': {
        if (ui.selected) { const l = layer(ui.selected); if (l) await duplicateToken(l); break; }
        if (!ui.selAsset) { toast('Select a token or an asset first', { ms: 1600 }); break; }
        const x = await cmd('layer.duplicate', { id: ui.selAsset, dx: grid().size, dy: 0 });
        if (x && x.selected) selectAsset(x.selected);
        break;
      }
      case 'page-next': Hot.setPage(Hot.page() + 1); break;
      case 'page-prev': Hot.setPage(Hot.page() - 1); break;
      case 'pause': { const on = !(S.players && S.players.pace === 'paused'); await window.ts.players('set', { pace: on ? 'paused' : 'free' }); toast(on ? 'Phones paused' : 'Phones go on', { ms: 1400 }); break; } // (audit YM22)
      case 'join': { // (F1: shows the code, again takes it off; YV1: with moving by phone off it says so, with Switch on)
        const x = await window.ts.players('join', {});
        if (x && x.error) refuse(x.error, { kind: 'error', ms: 4000 });
        else if (x && x.shown && !(S.players && S.players.on)) toast('Phones can\'t move their tokens', { ms: 8000, action: { label: 'Switch on', run: () => window.ts.players('set', { on: true }) } });
        break;
      }

      default: break;
    }
  }
  function fogRun(r) {
    const m = S && S.map;
    if (!m) return;
    if (r && typeof r === 'object') { // a marked area: reveal it; open already, cover it again (YE14, as a door's slot)
      const a = r.map === m.id ? (m.areas || []).find((x) => x.id === r.area) : null;
      if (!a) { const mm = allMaps().find((x) => x.id === r.map); toast(mm && r.map !== m.id ? `That area is on ${mm.name}: open it first` : 'This area is gone', { kind: mm ? null : 'error' }); return; }
      const r0 = a.rings[0]; let x = 0; let y = 0;
      for (let i = 0; i < r0.length; i += 2) { x += r0[i]; y += r0[i + 1]; }
      revealRings(a.rings, a.open ? 'cover' : 'reveal', { x: x / (r0.length / 2), y: y / (r0.length / 2) }, a.name, a.id);
      return;
    }
    if (r === 'toggle') { fogSwitch(!m.fog.enabled, true); return; }
    if (r === 'reveal-all') { revealAll(); return; }
    if (r === 'cover-all') { undoable('fog.base', { base: 'cover' }); return; }
    if (r === 'reveal' || r === 'cover') ui.fogMode = r;
    if (r === 'brush' || r === 'lasso' || r === 'rect' || r === 'room') setFogShape(r);
    setTool('fog');
    toast(`Fog: ${ui.fogMode === 'cover' ? 'cover' : 'reveal'}, ${ui.fogShape === 'rect' ? 'rectangles' : ui.fogShape === 'room' ? 'a room at a click' : ui.fogShape === 'lasso' ? 'lasso' : 'brush'}`, { ms: 1400 });
  }
  // YG4: a roll from the Hotbar or search says its result when it lands (on the TV the reel stops then)
  function rollSaid(x) {
    if (x && x.ok === false && x.error) { toast(x.error, { kind: 'error' }); return x; }
    const o = x && x.ok && !x.again && x.roll;
    if (!o) return x;
    const text = o.kind === 'death' ? `Death save: ${o.value}, ${o.good ? 'success' : 'failure'}`
      : o.kind === 'wheel' ? `${o.title}: ${o.label}`
      : `${o.label}: ${o.total}${o.crit === 'nat20' ? ', natural 20' : o.crit === 'nat1' ? ', natural 1' : ''}`;
    setTimeout(() => toast(text, { ms: 4000 }), Math.max(0, (o.t0 || Date.now()) + (o.reveal || 0) - Date.now()));
    return x;
  }
  async function hotRun(it) {
    const r = it.ref;
    const m = S && S.map;
    const said = rollSaid;
    hotNo = null;
    if (!m && (['token', 'asset', 'overlay', 'weather', 'light', 'tac', 'spell', 'element', 'fog', 'door'].includes(it.kind) || (it.kind === 'tool' && typeof r === 'string' && r.includes(':')) || (it.kind === 'sound' && r && !r.pad && !isSfx(r)))) { toast('No map open', { ms: 1600 }); return; } // (YB14: the hotbar is there before the first map)
    switch (it.kind) {
      case 'token': Tools.setTokenBrush(libItem(it)); break;
      case 'asset': setBrush(libItem(it)); break;
      case 'portrait': await TB.bringIn(libItem(it)); break; // (YK3: like a click in Conversation: never out)
      case 'handout': { const x = await cmd('handout.show', { path: r.path, add: true }); if (x && x.error) toast(x.error, { kind: 'error' }); else if (x && x.ok) toast(x.undo ? x.label : x.shown ? `${it.label} is on the table${x.dark ? ' (blacked out) · B shows it' : ''}` : `${it.label} put away`, x.undo ? { undo: () => cmd(x.undo.type, x.undo.payload) } : { ms: 1800 }); break; } // (YK6: what it swept away comes back with Undo)
      case 'overlay': {
        if (!m) break;
        const l = m.layers.find((y) => y.role === 'overlay' && y.path === r.path);
        if (l) undoable('layer.remove', { id: l.id }, `${it.label} off`); else cmd('layer.add', { path: r.path, role: 'overlay', anchor: anchorFor(it.label) });
        break;
      }
      case 'sound': {
        if (r.pad && TB.playPadKey && TB.playPadKey(r.pad)) break; // (YL1: as the pad: another file, its Loop and volume; again stops a loop)
        if (isSfx(r)) { cmd('sound.play', { path: r.path }); break; }
        if (!m) break;
        const l = m.layers.find((y) => y.role === 'audio' && y.path === r.path);
        if (l) undoable('layer.remove', { id: l.id }, `${it.label} stopped`); else cmd('layer.add', { path: r.path, role: 'audio' });
        break;
      }
      case 'mood': Spot.toggleMood(r); break;
      case 'moment': Show.play(r); break;
      case 'cue': { const cq = Show.cues().find((x) => x.id === r); if (cq) Show.playCue(cq); else refuse('This cue is gone', { kind: 'error' }); break; }
      case 'wheel': said(await cmd('wheel.spin', { id: r })); break;
      case 'roll': said(await cmd('dice.roll', r || {})); break;
      case 'death': said(await cmd('death.roll', {})); break;
      case 'tac': { // (audit YJ6) a Tactical piece in hand, as a click on its tile does; a click on the map places it
        const p = tactical() && typeof r === 'string' ? tacAll().find((x) => x.id === r) : null;
        if (!p) { toast(`${it.label}: not in this game`, { kind: 'error' }); break; }
        tacGo(p.cat, p.id);
        toast(`${it.label}: click on the map to place it`, { ms: 1800 });
        break;
      }
      case 'spell': {
        const sp = SPELLS.find((x) => x.name === r);
        if (!sp && !it.spell) { toast(`Not in ${rules().game || rules().label}`, { kind: 'error' }); break; } // (audit YJ33: nothing picked, so no tool change)
        if (sp) pickSpell(sp); else { tacToAreas(); setSpell(it.spell); }
        if (ui.tool !== 'spell') setTool('spell');
        toast(`${it.label}: click on the map to ${rules().areas.one === 'spell' ? 'cast' : 'place'} it`, { ms: 1800 });
        break;
      }
      case 'element': { // (YF10: as a click on its tile in Effects → Elements: it is in hand)
        const e = FXDATA.ELEMENTS.find((x) => x.key === r);
        if (!e) { toast(`${it.label} is gone`, { kind: 'error' }); break; }
        if (ui.tool !== 'fx') setTool('fx');
        armElement(e); ui.fxSel = false; if (ui.paintShape === 'erase') ui.paintShape = 'box';
        if (ui.selFx || ui.selFxs.length) { ui.selFx = null; ui.selFxs = []; view.selectFx(null); placeCard(); }
        openPop('fx'); updateBrushCursor(); showToolHint();
        break;
      }
      case 'weather':
        if (!m) break;
        if (hotLive(it)) cmd('weather.preset', { name: 'None', layers: [] }); else applyWeather({ label: it.label, layers: Array.isArray(r) ? r : [] });
        break;
      case 'light': setMood(r); break;
      case 'map': { const x = await sendMap(r); if (x && x.ok === false && x.error) hotNo = x.error; break; } // (YO3 with YN1)
      case 'panel': TB.togglePanel(r); break;
      case 'lights': { // Room lights: a mode, or a scene (pressed again while it shows: back to the table)
        if (r === 'dim' || r === 'bright') { // 4.5: −20 % / +20 % (+ while Off: on again at 20 %)
          const x = await window.ts.lights('bright.step', { by: r === 'dim' ? -0.2 : 0.2 });
          if (x && x.error) toast(x.error, { kind: 'error' }); else if (x) toast(`Room lights: ${x.back ? 'on again, ' : ''}${Math.round((x.brightness || 0) * 100)}%`, { ms: 1400 });
          return;
        }
        const L = S.lights;
        const again = L && L.mode === 'scene' && L.sceneId === r;
        const x = await window.ts.lights('mode', ['follow', 'room', 'off', 'release'].includes(r) ? { mode: r } : again ? { mode: 'follow' } : { mode: 'scene', sceneId: r });
        if (x && x.error) toast(x.error, { kind: 'error' }); else toast(again ? 'Room lights: back to the table' : `Room lights: ${it.label}`, { ms: 1400 });
        break;
      }
      case 'snap': await Snaps.go(r === 'next' ? { next: true } : { id: r }); break;
      case 'fog': fogRun(r); break;
      case 'tool': toolRun(r); break;
      case 'do': await doRun(r); break;
      case 'trigger': { // I7: a trigger of a map (it runs on its own map, wherever you are)
        if (!r || !r.id) break;
        await Trig.run(r.id, r.mapId, 'hotbar');
        break;
      }
      case 'door': { // Prototype 25: a door of this map, opened or closed from the hotbar
        if (!S.map || !r || r.map !== S.map.id) { toast(`That ${String(it.label || '').startsWith('Window') ? 'window' : 'door'} is on another map`, { ms: 1800 }); break; }
        if (((S.map.walls || []).find((w) => w.id === r.id) || {}).locked) { refuse('The door is locked', { ms: 1400 }); break; }
        const x = await cmd('wall.door', { id: r.id });
        if (x && x.label) toast(x.label, { ms: 1200 });
        break;
      }
      default: break;
    }
    Hot.render();
    return hotNo; // (YN1: the phone's key shakes and says this; null when it worked)
  }

  // =====================================================================
  // Library drawer (library-drawer.js)
  // =====================================================================
  // Weather-like overlays stay fixed to the table; everything else moves with the map.
  const anchorFor = (name) => (/rain|snow|storm|weather|blizzard|hail|leaves|ash|sleet|wind/i.test(name || '') ? 'table' : 'map');
  function parseAsset(dt) {
    let a = null;
    try { const raw = dt.getData('application/x-ts-asset'); a = raw ? JSON.parse(raw) : null; } catch { return null; }
    if (a && !a.role && a.cat) a.role = ROLE_OF_CAT[a.cat]; // (YR6: a panel's list sends its category only; the drop did nothing)
    return a;
  }
  const ROLE_OF_CAT = { maps: 'map', tokens: 'token', party: 'token', assets: 'asset', overlays: 'overlay', sounds: 'sound', portraits: 'portrait', handouts: 'handout', tiles: 'tile' };
  // o.keep: nothing is picked (Tactical's drones, one after the other); o.rotation: turned so (degrees)
  async function placeToken(path, at, o = {}) {
    const r = await cmd('layer.add', { path, role: 'token', ...Tools.tokenProps(at, path) }); // YD1: as the Tokens tool would place it (YD22: at its own size)
    if (r && r.selected && o.rotation) await cmd('layer.update', { id: r.selected, rotation: normAngle(o.rotation) });
    if (r && r.selected && !o.keep) pickPlaced(r.selected);
    return r;
  }
  // (YD11) a token just placed is picked with its sheet open; the tool in hand stays in hand (as tokenRadial, VA5)
  function pickPlaced(id) {
    if (ui.selSpell) { ui.selSpell = null; view.selectSpell(null); }
    ui.pickAny = ui.tool !== 'select' && ui.tool !== 'token';
    ui.selected = id; view.setSelected(id); placeCard();
  }
  // an asset at a point, at its natural size (256 pixels per square)
  function placeAsset(it, at) {
    return new Promise((resolve) => {
      const url = it.url || UI.pathToUrl(it.path);
      const mapId = S.editMapId; const sq = grid().size; // (audit 25 Dec 2026: the map it was put on: a file that loads slowly landed on the map opened meanwhile)
      const add = (w) => resolve(cmd('layer.add', { mapId, path: it.path, role: 'asset', x: at.x, y: at.y, w: round(clamp((w || 512) / 256, 0.25, 8) * sq, 3) }));
      const tc = Trees.cells(it.path);
      if (tc) add(tc * 256); else if (it.kind === 'video') { const v = document.createElement('video'); v.muted = true; v.preload = 'metadata'; v.onloadedmetadata = () => add(v.videoWidth); v.onerror = () => add(0); v.src = url; } else { const img = new Image(); img.onload = () => add(img.naturalWidth); img.onerror = () => add(0); img.src = url; }
    });
  }
  const Drawer = LibraryDrawer.create({
    ui, get els() { return els; }, cmd, undoable, ready: Ready,
    state: () => S, closePop: () => closePop(), renderRail: () => renderRail(), viewChapter: () => viewChapter(),
    viewCenter: () => viewCenter(), anchorFor, placeToken, tokenSize: (path) => Tools.tokenProps({ x: 0, y: 0 }, path).size, placeAsset, spawnAdd: (it) => spawnAdd(it), setBrush: (it) => setBrush(it), setTokenBrush: (it) => Tools.setTokenBrush(it),
    useTile: (it) => OS.useTile(it), // (Beta 3.22)
    setGround: (it, kind) => setGround(it, kind), // (9 Dec 2026)
    atlasAsset: (it, at) => AtlasP.addAsset(it, at), // Beta 3.12
    talkToggle: (it) => TB.bringIn(it), // (YK3: the Library brings in, never takes out)
    returnTo: (back, key) => returnTo(back, key), soundPicked: (it) => soundPicked(it), // (Map sounds)
    replaceBg: (path) => replaceBg(path), asNewMap: (...a) => asNewMap(...a), // (YC8)
    openMissing: () => openMissing(), // (YR37: the Library's Missing shelf)
    classifyCat: async (p) => { const k = kindOfName(p); return k ? ROLE_CAT[await classify(p, k, p.split(/[\\/]/).pop(), false)] || null : null; }, // (YR20: the Library's drop guesses as the map's)
  });
  // (Glinn 25 Dec 2026) a map picture used on a drawn map becomes a new map of its own, beside it: a drawn map's picture is
  // its drawing's, and it keeps its walls and its grid
  async function asNewMap(mapId, path, name, { more = '', open = true } = {}) {
    const ch = chapterOfMap(mapId); if (!ch) return null;
    const r = await cmd('map.add', { chapterId: ch.id, path, ...(open ? {} : { open: false }) });
    if (r && r.ok) toast(`${name || String(path).split(/[\\/]/).pop()} added as a new map${r.wallsWord ? ` ${r.wallsWord}` : ''}${more}`); else toast((r && r.error) || "That didn't work", { kind: 'error' });
    return { ...(r || { ok: false }), newMap: true };
  }
  // (YC8) a new picture for this map keeps the old one's place and width; another shape may not fit: it says so
  async function replaceBg(path) {
    const m = S && S.map; if (!m) return null;
    if (m.os) return asNewMap(m.id, path);
    const ob = m.bg; const was = ob && ob.nw && ob.nh ? ob.nh / ob.nw : null; const mapId = m.id; const old = view.bgNode;
    const r = await undoable('bg.set', { path, keepBox: true }, 'Background replaced');
    if (!r || r.ok === false || !was) return r;
    for (let i = 0; i < 60; i++) {
      if (!S || S.editMapId !== mapId) return r;
      const n = view.bgNode;
      if (n && n !== old && n.nw && n.nh) {
        if (Math.abs(n.nh / n.nw - was) > 0.02 * was) toast('The picture changed shape: walls and tokens may not fit', { ms: 8000, undo: () => cmd('history.undo', { mapId, step: r.step }) });
        return r;
      }
      await new Promise((res) => setTimeout(res, 150));
    }
    return r;
  }
  // after picking something in the library: the menu that asked for it opens again, the new thing lit for a moment
  function returnTo(back, key) {
    if (back && back.options) { App.openOptions(back.options, key); return; } // 4.3: picked for Options → Sound
    if (!back || !S || !S.map) return;
    if (back.tool && ui.tool !== back.tool) setTool(back.tool);
    ui.flashed = key ? String(key) : null; // the panel may need it while building (an open list)
    if (back.panel) TB.openPanel(back.panel);
    else if (popId !== back.pop) openPop(back.pop); else refreshPop();
    if (key) flashRow(key);
    setTimeout(() => { if (ui.flashed === String(key)) ui.flashed = null; }, 2500);
  }
  function flashRow(key) {
    // the row may only appear (or be rebuilt) when the new state arrives: keep looking for a moment
    const k = String(key);
    const until = performance.now() + 1200;
    let first = true;
    const step = () => {
      const el = [...els.stage.querySelectorAll('#pop [data-flash], .fp [data-flash]')].find((x) => x.dataset.flash === k);
      if (el && !el.classList.contains('flash')) {
        if (first) { el.scrollIntoView({ block: 'nearest' }); first = false; }
        el.classList.add('flash');
        setTimeout(() => el.classList.remove('flash'), 1700);
      }
      if (performance.now() < until) setTimeout(step, 60);
    };
    requestAnimationFrame(step);
  }

  // =====================================================================
  // Play tools (play-tools.js): tokens, point, draw, mark, timer, rounds
  // =====================================================================
  const Tools = PlayTools.create({
    doHot, toolHot, // Prototype 24: actions and tools on the hotbar
    ui, cmd, send, undoable, pending, ready: Ready,
    state: () => S, view: () => view, popId: () => popId,
    ctl: { slider, toggle, seg, tiles, stepper, btn, row, hint, sep, bind, ib, cardSep, sideTabs, popFold, popFoot, flyCard },
    setTool: (t) => setTool(t), openPop: (id) => openPop(id), refreshPop: () => { refreshPop(); renderRail(); }, placeCard: () => placeCard(),
    travelGo: (mapId, on, fight) => (mapId === S.editMapId ? travelSend(fight ? { fight: on } : { go: on }) : cmd('travel.set', { mapId, ...(fight ? { fight: on } : { go: on }) })), // (22 Dec 2026: the row under the preview)
    openPanel: (id) => TB.openPanel(id), renderCtl: () => { if (S) renderTableCtl(); }, // (Beta 3.15: the rows under the preview open the Handout table, and follow the spotlight)
    get Drawer() { return Drawer; }, get Radial() { return Radial; },
    dragging: () => !!drag, updateCursor: () => updateBrushCursor(),
    startTokenDrag: (id, pt) => startTokenDrag(id, pt),
    holdSheet: (id) => { sheetHold = id; }, sheetFor: () => sheetFor, // (YD2, YD3)
    openToolbox: (id) => TB.openPanel(id), tick: () => { if (popTicker) popTicker(); },
    togglePanel: (def) => { Floats.toggle(def); renderRail(); }, showPanel: (def) => { Floats.show(def); renderRail(); }, panelOpen: (id) => !!(Floats && Floats.isOpen(id)), // 4.7: Tokens → List
    // a spot on the map moved to the middle of this screen (a note from the Notes list)
    showPoint: (x, y) => { const p = view.mapToScreen(x, y); const r = els.viewport.getBoundingClientRect(); view.panBy(r.left + r.width / 2 - p.x, r.top + r.height / 2 - p.y); },
  });
  // Talk and the toolbox (toolbox.js)
  let popTicker = null;
  const TB = Toolbox.create({
    doHot, toolHot, // Prototype 24: actions and tools on the hotbar
    get Trig() { return Trig; },
    ui, cmd, state: () => S, ready: ShowReady, ctl: { slider, toggle, seg, tiles, stepper, btn, row, hint, sep, bind, ib, sideTabs, ctlLabel: (t) => h('div', { class: 'ctl-label' }, t) }, // (sideTabs: the groups at the side of the Handouts window)
    condPicker: (x, y, l, save) => condPicker({ left: x, right: x, top: y, bottom: y }, l, save), // (YI23)
    refreshPop: () => { refreshPop(); renderRail(); }, openPop: (id) => openPop(id), closePop: () => closePop(), get Drawer() { return Drawer; }, get Tools() { return Tools; }, get Show() { return Show; }, get Spot() { return Spot; }, get Lights() { return Lights; }, get Remote() { return Remote; }, get Players() { return PlayersP; }, get Atlas() { return AtlasP; }, get Chars() { return Chars; }, get Dice() { return Dice; },
    setTick: (fn) => { popTicker = fn; }, nextTurn: () => Tools.nextRound(), startFight: () => startFight(),
    showPanel: (def) => Floats.show(def), togglePanel: (def) => Floats.toggle(def), panelOpen: (id) => Floats.isOpen(id),
    preview: () => lastPreview, previewSize: () => sendPreviewSize(), // (Second Builder: the small TV in Conversation)
    pins: () => pins, togglePin: (id) => togglePin(id),
    // 4.5: Snapshots live in the Toolbox (Atmosphere, next to Moments)
    snaps: (toggle) => { if (toggle && Floats.isOpen('snaps')) Floats.hide('snaps'); else Snaps.openFor(null); renderRail(); },
    // a map tool from the Toolbox: switch the mouse to it and show its settings
    useTool: (t0, mode0) => { const [t, mode] = Tools.normTool(t0, mode0); Tools.leaveNoteMode(t); Tools.setMode(t, mode); setTool(t); openPop(t); },
    // Prototype 14: Map notes, a tool from the Toolbox (or pinned to the rail): the mouse pins notes, its list opens
    mapNotes: (toggle) => { if (toggle && ui.tool === 'mark' && ui.mark.me) { setTool('select'); closePop(); } else { Tools.noteMode(); setTool('mark'); openPop('mark'); } renderRail(); }, // (Third Builder (third-marks-tool): Marks with Only me)
  });
  // Spotify as a remote (spotify-panel.js): Sound → Spotify, the Spotify panel, what plays under the preview
  const Spot = SpotifyPanel.create({
    ui, state: () => S, ctl: { slider, toggle, seg, tiles, stepper, btn, row, hint, sep, bind, ib },
    refresh: () => { refreshPop(); renderRail(); if (S && S.table) renderTableCtl(); }, settingsLater: (p) => settingsLater(p),
    openPanel: () => TB.openPanel('spotify'), rebuild: () => Floats.rebuild('spotify'),
  });
  // Dice, the wheel of luck, death saves (dice-panel.js), opened from the Toolbox
  const Dice = DicePanel.create({
    ui, cmd, state: () => S, ctl: { slider, toggle, seg, tiles, stepper, btn, row, hint, sep, bind, ib },
    refresh: () => { refreshPop(); renderRail(); }, rebuild: () => Floats.rebuild('dice'),
  });
  // Room lights (lights-panel.js, Beta 3), opened from the Toolbox
  const Lights = LightsPanel.create({
    state: () => S, ctl: { slider, toggle, seg, tiles, stepper, btn, row, hint, sep, bind, ib },
    refresh: () => { refreshPop(); renderRail(); },
  });
  // Characters (characters.js, Beta 4.2), opened from the Toolbox or with Shift + I
  const Chars = Characters.create({
    state: () => S, ctl: { slider, toggle, seg, tiles, stepper, btn, row, hint, sep, bind, ib },
    refresh: () => { refreshPop(); renderRail(); },
  });
  // Phone & tablet (remote-panel.js, Beta 4), opened from the Toolbox
  const Remote = RemotePanel.create({
    state: () => S, ctl: { slider, toggle, seg, tiles, stepper, btn, row, hint, sep, bind, ib },
    refresh: () => { refreshPop(); renderRail(); },
  });
  // The Cartographer (atlas-panel.js, Beta 3.11; a window of its own since 3.12: the Map table), opened from the Toolbox
  const AtlasP = AtlasPanel.create({
    cmd, send, state: () => S, ctl: { slider, toggle, seg, tiles, stepper, btn, row, hint, sep, bind, ib },
    get Drawer() { return Drawer; },
    withBinds: (list, fn) => { const keep = refreshers; refreshers = list; try { return fn(); } finally { refreshers = keep; } }, // (Beta 3.12: the Map table's side changes with its tool)
    get Radial() { return Radial; }, weatherPanel: (o) => weatherPanel(o), // (Beta 3.13: its right-click menu; the battlemap's weather for a world map)
    undoToast: (res) => { if (res && res.undo) toast(res.label || 'Done', { undo: () => cmd(res.undo.type, res.undo.payload) }); }, // (YT10.5: with the arrow, as every Undo)
  });
  // Players' phones (players-panel.js, Prototype 1), opened from the Toolbox
  const PlayersP = PlayersPanel.create({
    doHot, toolHot, // Prototype 24: actions and tools on the hotbar
    // (YV3) a phone's character without a token on the map: its card token in hand (as a click in the Party group); no
    // token picture on the card: the card opens
    placeChar: (name) => { const c = (S.chars || []).find((x) => x.name === name); if (c && c.token) Tools.setTokenBrush({ path: c.token.path, name: c.name, kind: 'image', url: c.token.url }); else Characters.openEditor({ state: () => S, name }); },
    state: () => S, ctl: { slider, toggle, seg, tiles, stepper, btn, row, hint, sep, bind, ib },
    refresh: () => { refreshPop(); renderRail(); },
  });
  // Moments (show-tools.js), opened from the Toolbox; the older cues still play
  const Show = ShowTools.create({
    doHot, toolHot, // Prototype 24: actions and tools on the hotbar
    ui, cmd, state: () => S, get Drawer() { return Drawer; },
    ctl: { slider, toggle, seg, tiles, stepper, btn, row, hint, sep, bind, ib, ctlLabel: (t) => h('div', { class: 'ctl-label' }, t) },
    refresh: () => { refreshPop(); renderRail(); },
    aimMoment: (id) => aimMoment(id),
    momentAim: (id) => momentAimAt(id),
  });
  // Snapshots (snapshots.js): the timeline, opened from Build or from a map's camera badge in the map bar
  // I7 (Glinn): Triggers (triggers.js)
  const Trig = Triggers.create({
    ui, cmd, state: () => S, view: () => view,
    ctl: { slider, toggle, seg, tiles, stepper, btn, row, hint, sep, bind, ib },
    refresh: () => { refreshPop(); renderRail(); if (Floats) Floats.refresh(); },
    hotAdd: (it) => Hot && Hot.add(it),
    hasAlpha: (it) => TB.hasAlpha(it),
    get Drawer() { return Drawer; }, // (YG11: a step's sound or handout is picked in the library)
  });
  const Snaps = Snapshots.create({
    ui, cmd, state: () => S, get Show() { return Show; },
    ctl: { slider, toggle, seg, tiles, stepper, btn, row, hint, sep, bind, ib },
    refresh: () => { refreshPop(); renderRail(); if (Floats) Floats.refresh(); },
    showPanel: (def) => { Floats.show(def); renderRail(); },
    capture: () => captureMap(), flash: (k) => flashRow(k),
  });
  // I3 (Glinn): Command search (search.js): one line at the top of the GM screen; every action goes through what the
  // buttons and the Hotbar use
  const railItems = () => RAIL.flatMap((g) => g.items || []).filter((it) => it.id && it.label && !it.pin && !['build', 'undo', 'redo'].includes(it.id) && !(it.id === 'oldschool' && !(S && S.map && S.map.os))); // (YK25: Handouts on the rail is a panel, found as one; YH29: Draw only on a drawn map, as on the rail)
  const Search = CommandSearch.create({
    state: () => S, cmd, hot: (it) => hotRun(it), live: (it) => hotLive(it), rollSaid,
    selectToken: (id) => {
      if (ui.tool !== 'select' && ui.tool !== 'token') setTool('select');
      ui.selected = id; view.setSelected(id); placeCard();
      // the view goes to it
      const n = view.nodes && view.nodes.get(id); const box = n && (n.box || n.el);
      if (box) { const r = box.getBoundingClientRect(); const v = els.viewport.getBoundingClientRect(); view.panBy(v.left + v.width / 2 - (r.left + r.width / 2), v.top + v.height / 2 - (r.top + r.height / 2)); }
      if (popId === 'layers') refreshPop();
    },
    toggleTurn: (l) => toggleTurn(l),
    removeToken: (l) => removeToken(l.id, `${l.name || 'Token'}${l.n ? ` ${l.n}` : ''} removed`), // (YD24)
    runTrigger: (id) => Trig.run(id, null, 'search'),
    spells: () => SPELLS.all(), areasWord: () => rules().areas.tool, rules: () => rules(), // (5 Dec 2026: 'Spells' or 'Areas'; the review: the ruleset for the search's words)
    armSound: (id) => { setTool('fx'); armSound(id); showToolHint(true); }, // (Map sounds)
    armEffect: (e) => { setTool('fx'); armElement({ kind: e.kind, id: e.id }); openPop('fx'); updateBrushCursor(); showToolHint(true); toast(`${e.label}: ${e.kind === 'region' ? 'paint it on the map' : 'click on the map to place it'}`, { ms: 1800 }); },
    boardPads: () => (TB.boardPads ? TB.boardPads() : []), playPad: (p) => TB.playPad(p),
    place: (x, role) => { const v = els.viewport.getBoundingClientRect(); const pt = view.toMap(v.left + v.width / 2, v.top + v.height / 2); return dropAsset(x.path, x.kind, role, pt, x.name); },
    talk: (x) => TB.bringIn(x), // (YK3)
    libActs: (x) => Drawer.actionsOf(x), ready: Ready, showInLibrary: (x) => Drawer.open({ cat: x.cat, query: x.name }), // (YR19: the Library's own verbs)
    panels: () => TB.PANELS || [], openPanel: (id) => TB.openPanel(id),
    tools: railItems, pressRail: (id) => { const it = railItems().find((x) => x.id === id); const b = els.rail.querySelector(`.rail-btn[data-id="${id}"]`) || { blur() {} }; if (it && !((popId === it.id || (b.classList && b.classList.contains('is-open'))) && (!it.tool || ui.tool === it.id))) railClick(it, b); }, // (audit 25 Dec 2026: Open never closes what is open)
    doActions: () => DO_HOT,
    settings: () => (App.optionSections ? App.optionSections() : []), openSettings: (id, line) => App.openOptions(id, line),
    settingLines: () => (App.settingLines ? App.settingLines() : []), // (UI audit VC3)
  });
  // A long fog (every step the party takes leaves one) is folded into one picture after a quiet moment (2.2):
  // all but the newest steps. The fog looks the same; drawing it, switching it on and sending it get fast again.
  const BAKE_OPS = 250; const BAKE_PTS = 40000; const BAKE_KEEP = 30;
  let bakeT = 0; let baking = false; let bakeHeld = false; // (held: the self-test compares the TV before and after)
  function fogWeight(f) { let n = 0; for (const o of f.ops) { n += o.pts ? o.pts.length : 0; for (const r of o.polys || []) n += r.length; for (const r of o.rings || []) n += r.length; for (const r of o.lit || []) n += r.length; } return n; }
  function maybeBakeFog(m) {
    const f = m.fog;
    if (!f || baking || bakeHeld || f.ops.length <= BAKE_KEEP + 2) return;
    if (f.ops.length < BAKE_OPS && (f.ops.length < 40 || fogWeight(f) < BAKE_PTS)) return;
    clearTimeout(bakeT);
    bakeT = setTimeout(bakeFog, 3000);
  }
  async function bakeFog() {
    const m = S && S.map;
    if (!m || !m.fog || baking) return;
    if (drag || document.body.classList.contains('dragging-hot')) { bakeT = setTimeout(bakeFog, 2000); return; }
    const ops = m.fog.ops; const n = ops.length - BAKE_KEEP;
    if (n < 2) return;
    const mask = view.bakeFog(m.fog, n);
    if (!mask) { bakeT = setTimeout(bakeFog, 1500); return; }
    baking = true;
    try { await cmd('fog.bake', { mapId: m.id, n, first: ops[0].id, last: ops[n - 1].id, mask }); } finally { baking = false; }
  }
  // a picture of the map as the GM sees it (a snapshot's picture): panels, bars and menus out of the way for a moment
  async function captureMap() {
    if (!S || !S.map || !view) return null;
    const fr = view.frameRect(); const vr = els.viewport.getBoundingClientRect();
    const x = Math.max(fr.left, vr.left); const y = Math.max(fr.top, vr.top);
    const w = Math.min(fr.left + fr.width, vr.right) - x; const hh = Math.min(fr.top + fr.height, vr.bottom) - y;
    if (w < 40 || hh < 30) return null;
    document.body.classList.add('capturing');
    try {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return await ts.app('capture', { x, y, w, h: hh });
    } catch { return null; } finally { document.body.classList.remove('capturing'); }
  }
  // the next click on the map plays a moment there
  // I8: a Screen effects pad dragged over the map: a ring where it will play (one that plays over the whole table: none)
  const AIM_SQ = { explosion: 3, gas: 4, holy: 4.5, blood: 1.3, teleport: 1.8, puff: 1.6, rockfall: 1.6, birds: 2, bats: 2 };
  let aimEl = null;
  function momentAimAt(id, x, y) {
    const d = id && Moments.BY[id];
    if (!d || !d.spot || !view || !S || !S.map) { if (aimEl) { aimEl.remove(); aimEl = null; } return; }
    if (!aimEl) { aimEl = h('div', { class: 'mo-aim' }); els.stage.append(aimEl); }
    const a = view.toMap(x, y); const b = view.toMap(x + 100, y);
    const px = 100 / Math.max(1e-6, Math.abs(b.x - a.x)); // screen pixels per map unit
    const look = ((S.settings && S.settings.momentLook) || {})[id] || {};
    const r = (AIM_SQ[id] || 2) * Math.sqrt(look.str || 1) * grid().size * px;
    const sr = els.stage.getBoundingClientRect();
    Object.assign(aimEl.style, { left: `${Math.round(x - sr.left - r)}px`, top: `${Math.round(y - sr.top - r)}px`, width: `${Math.round(2 * r)}px`, height: `${Math.round(2 * r)}px` });
    aimEl.dataset.label = d.label;
  }
  function aimMoment(id) {
    ui.momentAim = id && Moments.BY[id] ? id : null;
    document.body.classList.toggle('aiming', !!ui.momentAim);
    renderTopbar();
  }
  // the Toolbox tools as floating panels; their controls get their own refresh list
  Floats = FloatPanels.create({
    host: () => els.stage,
    withBinds: (list, fn) => { const keep = refreshers; refreshers = list; try { return fn(); } finally { refreshers = keep; } },
    onChange: () => { renderRail(); if (popId === 'toolbox') refreshPop(); sendPreviewSize(); if (Hot) Hot.render(); if (S && S.map) placeCard(); restForMapTable(); if (Floats && !Floats.isOpen('triggers')) endTrigAim(); }, // (Prototype 17: the player toolbar's arrow; VD5)
  });
  // (6 Dec 2026, Cyberpunk RED) netrunning: the jack-in points' panel
  Net = NetrunPanel.create({
    ui, cmd, undoable, toast, openMenu, bind, Radial, state: () => S, tokenUnder,
    showPanel: (def) => { Floats.show(def); renderRail(); }, hidePanel: (id) => { Floats.hide(id); renderRail(); }, refresh: () => { if (Floats) Floats.refresh(); },
    topbar: () => renderTopbar(),
    wallNear: (q) => Vision.wallAt(map(), q.x, q.y, grid().size * 0.5, (w) => !!w.door || w.kind === 'window'),
    lightNear: (q) => { let best = null; let bd = grid().size * 0.8; for (const f of map().fx) { if (f.kind !== 'light') continue; const p = view.fxPos(f); const d = Math.hypot(p.x - q.x, p.y - q.y); if (d < bd) { bd = d; best = f; } } return best; },
  });
  // The hotbar (hotbar.js): the bar itself; what each kind of thing does is here
  Hot = Hotbar.create({
    cmd, state: () => S, run: (it) => hotRun(it), live: (it) => hotLive(it), what: (it) => hotWhat(it),
    pick: (at) => hotPicker(at),
    label: (it) => (['panel', 'tool', 'do', 'fog'].includes(it.kind) && HOT_RENAMED[it.label]) || it.label, // Prototype 24: slots saved before the renames show the new names
    mapItem: (id) => { const m = allMaps().find((x) => x.id === id); return m ? { kind: 'map', ref: id, label: m.name, icon: 'map-2' } : null; },
  });
  // Walls and doors (walls-tool.js)
  // The party (party-tool.js)
  const Party = PartyTool.create({
    ui, cmd, undoable, send, pending, state: () => S, view: () => view,
    ctl: { slider, toggle, seg, tiles, stepper, btn, row, hint, sep, bind, ib },
    refreshPop: () => refreshPop(), reopen: () => { if (popId === 'party') openPop('party'); }, viewCenter: () => viewCenter(), isLive: () => isLive(), // (YE22)
  });
  // Beta 3.22: the Draw tool of Oldschool maps
  const OS = OldschoolTool.create({
    ui, cmd, send, state: () => S, view: () => view,
    ctl: { slider, toggle, seg, tiles, stepper, btn, row, hint, sep, bind, ib },
    refreshPop: () => { refreshPop(); renderRail(); }, openPop: (id) => openPop(id), popOpen: () => popId === 'oldschool', setTool: (t) => setTool(t),
    // (Beta 3.54) Structure → Light: the Light panel of Effects → Light → Light sources, and the next light it sets
    foldTake: () => foldTake(), foldDrop: () => foldDrop(), // (review 14 Dec, point 8: the light's More card)
    roomUnder, placeBeside: (wrap, o) => placeBeside(wrap, o), // (review 14 Dec, second walkthrough: Draw's cards follow the one rule)
    lightPanel: (o) => lightPanel(o), placeLight: (pt) => placeLightAt(pt, null), lightDef: () => ltDef(), lightNext: () => ui.lt, lightTurned: (q) => ltTurned(q),

    openLibrary: () => Drawer.open({ cat: 'tiles', purpose: 'tile', back: { pop: 'oldschool', tool: 'oldschool' } }),
    // (9 Dec 2026) Draw → Ground: the Ground and Drop's Below in one step; a tile or a picture from the Library
    groundSet: (p) => undoable('ground.set', p, 'Ground set'), setGround: (it, kind, extra) => setGround(it, kind, extra),
    matchGround: () => fitGridNow(), // (1 Jan 2027)
    pickGround: (kind) => { ui.groundBelow = 'ground'; Drawer.open({ cat: kind === 'tile' ? 'tiles' : 'maps', purpose: kind === 'tile' ? 'groundTile' : 'groundPic', back: { pop: 'oldschool', tool: 'oldschool' } }); },
    togglePanel: (def) => { Floats.toggle(def); renderRail(); }, panelOpen: (id) => !!(Floats && Floats.isOpen(id)), // (Beta 3.35: Draw → Tiles → List)
    hidePanel: (id) => { if (Floats && Floats.isOpen(id)) { Floats.hide(id); renderRail(); } }, // (YH27: Draw's lists close with Draw)
  });
  const Walls = WallsTool.create({
    ui, cmd, undoable, send, pending, state: () => S, view: () => view, popId: () => popId,
    ctl: { slider, toggle, seg, tiles, stepper, btn, row, hint, sep, bind, ib, sideTabs, popFold, popFoot },
    refreshPop: () => { refreshPop(); renderRail(); }, openPop: (id) => openPop(id), setTool: (t) => setTool(t),
    get Radial() { return Radial; }, viewCenter: () => viewCenter(), hint: () => showToolHint(false),
  });
  // a press on a token: it is picked, its sheet waits for the release (opens on a click, not on a drag), and the drag
  // starts from where it shows (travelling: not where it is kept), with x0, y0 (put back on its square: no undo step) and
  // the picked group (D5). One builder for Select and the Tokens tool (audit TOKEN-14: the two had drifted apart)
  function startTokenDrag(id, pt, e) {
    const l = layer(id);
    if (!l) return null;
    ui.selected = l.id; view.setSelected(l.id);
    if (ui.selSpell) { ui.selSpell = null; view.selectSpell(null); }
    const quiet = !!(e && e.shiftKey); // (Glinn, 17 Dec 2026: a Shift-click picks for the group; no sheet opens)
    if (sheetFor !== l.id || quiet) sheetHold = l.id;
    placeCard();
    if (popId === 'layers') refreshPop();
    const at = shownAt(l);
    const sx = e ? e.clientX : lastPointer ? lastPointer.x : null; const sy = e ? e.clientY : lastPointer ? lastPointer.y : null;
    return { kind: 'token', id: l.id, group: groupDrag(l.id, at), dx: at.x - pt.x, dy: at.y - pt.y, x0: at.x, y0: at.y, size: l.size, sx, sy, moved: false, quiet, key: `tok-${l.id}-${Date.now()}` };
  }

  // =====================================================================
  // Pointer input on the canvas
  // =====================================================================
  // UI audit VI4: one step and one limit per value, whoever changes it (the slider, the card's buttons, the keys).
  // The brush stepped 0.25″ on its slider and 0.5″ with [ ]; an asset grew 20 % on its card and 15 % with ].
  const BRUSH = { min: 0.5, max: 8, step: 0.25 };
  const ASSET_STEP = 1.2;
  const LIGHT_REACH_MAX = 60; // (ft: where a light's Reach slider ends; its + went on beyond it)
  let drag = null;
  let spaceDown = false;
  let lastPointer = null;
  // UI audit VD1: Esc with something in the hand puts it back: nothing of the drag stays, on the map or in Undo. A
  // pointer the system cancels, a lost capture and the window losing focus do the same (they counted as a release).
  // SENT_BY: the drags that send while they move, and where each keeps the key its commands carry.
  const SENT_BY = { token: 'key', map: 'key', fxmove: 'key', spellmove: 'key', assetgrip: 'key', assetmove: 'key', scatter: 'key', markmove: 'key', textmove: 'key', secmove: 'key', erase: 'key', wallend: 'key', wallmove: 'key', partymove: 'key', sign: 'key', fxmovemany: 'key', brush: 'id', gbrush: 'id', pen: 'id', paint: 'sid' }; // (audit 25 Dec 2026: a sign of letters, several lights together and the Grid's brush too)
  function cancelDrag(mapId) { // (audit 25 Dec 2026: mapId, the map it was begun on, when another one is open by now)
    if (!drag) return false;
    const d = drag;
    drag = null; gesture = false;
    document.body.classList.remove('panning');
    hideLanding();
    if (d.kind === 'right' || d.kind === 'pan' || d.kind === 'lpan') return true; // (your view stays where you moved it)
    if (d.raf) cancelAnimationFrame(d.raf);
    if (d.kind === 'lasso') endLasso();
    if (d.rect) d.rect.remove();
    if (d.line) d.line.remove();
    if (d.tint) d.tint.remove();
    try { Tools.cancelDrag(d); Walls.cancelDrag(d); OS.cancelDrag(d); } catch (err) { console.error(`cancel drag: ${err && err.message}`); }
    if (d.kind === 'map') { if (liveView) { clearTimeout(liveView.t); liveView = null; } pv = null; endMove(); }
    if ((d.kind === 'token' || d.kind === 'fxmove') && sheetHold === d.id) sheetHold = null;
    const key = d.hold ? null : d[SENT_BY[d.kind]]; // (a held stroke: nothing of it was sent)
    const mates = d.kind === 'token' ? d.group || [] : []; // (audit 25 Dec 2026: the picked group goes back with its lead: its own places waiting to be sent, and its hold)
    const letGo = () => { if ((d.kind === 'token' || d.kind === 'fxmove') && view) { view.hold(d.id, null); for (const g of mates) view.hold(g.id, null); } };
    if (key) { pending.delete(key); for (const g of mates) pending.delete(`${key}-${g.id}`); ts.cmd('history.cancel', mapId ? { key, mapId } : { key }).then(letGo, letGo); } else letGo();
    if (d.kind === 'cast' && lastPointer && S && S.map) updateGhost(view.toMap(lastPointer.x, lastPointer.y), {});
    updateBrushCursor(); updateAssetGhost();
    return true;
  }
  let brushCursor = null;
  let lastLaser = 0;

  // centre of the table, in map inches
  function viewCenter() { return tableCenterMap(); }

  // UI audit VF5: while the Brush size slider moves, the ring shows in the middle of the map (the pointer is on the
  // slider, so the size was set blind)
  let brushPeek = 0; let brushPeekT = 0;
  function peekBrush() { brushPeek = performance.now() + 1400; updateBrushCursor(); clearTimeout(brushPeekT); brushPeekT = setTimeout(updateBrushCursor, 1500); }
  function updateBrushCursor() {
    updateLightGhost(lastPointer && S && S.map ? view.toMap(lastPointer.x, lastPointer.y) : null, lastPointer && lastPointer.x, lastPointer && lastPointer.y); // (Beta 3.68: and where the next light goes)
    if (!brushCursor) { brushCursor = h('div', { class: 'brush-cursor' }); view.marks.appendChild(brushCursor); }
    let at = lastPointer;
    if (!at && performance.now() < brushPeek) { const vr = els.viewport.getBoundingClientRect(); at = { x: vr.left + vr.width / 2, y: vr.top + vr.height / 2 }; }
    const fog = ui.tool === 'fog' && ui.fogShape === 'brush' && !(drag && drag.kind === 'rect');
    const gridB = ui.tool === 'grid' && ui.gridShape === 'brush' && !(drag && drag.kind === 'grect'); // (11 Dec 2026)
    const fxPaint = ui.tool === 'fx' && ui.fxMode === 'paint' && !ui.fxSel; // (Beta 3.66: no brush with the Select tool)
    const paint = (fxPaint && (ui.paintShape === 'brush' || ui.paintShape === 'erase') && !(drag && drag.kind === 'fxrect')) || (ui.tool === 'asset' && ui.assetMode === 'scatter' && !!activeBrush());
    const show = (fog || paint || gridB) && at && !ui.align && S && S.map;
    brushCursor.style.display = show ? '' : 'none';
    if (!show) return;
    if (brushCursor.parentNode !== view.marks) view.marks.appendChild(brushCursor);
    const p = view.toTable(at.x, at.y);
    const d = (fog ? ui.brushIn : gridB ? ui.gridIn : ui.tool === 'asset' ? ui.scatterIn : ui.paintIn) * view.ppi;
    Object.assign(brushCursor.style, { left: `${p.x * view.ppi}px`, top: `${p.y * view.ppi}px`, width: `${d}px`, height: `${d}px`, borderWidth: `${1.5 / view.cam.s}px` });
    brushCursor.classList.toggle('cover', fog && ui.fogMode === 'cover');
    brushCursor.classList.toggle('paint', paint);
    brushCursor.classList.toggle('erase', (fxPaint && paint && (ui.paintShape === 'erase' || !!(drag && drag.kind === 'paint' && drag.erase))) || (gridB && (drag && drag.kind === 'gbrush' ? drag.mode : ui.gridMode) === 'erase'));
    brushCursor.classList.toggle('soft', gridB && ui.gridSoft > 0);
    if (gridB) brushCursor.classList.toggle('paint', (drag && drag.kind === 'gbrush' ? drag.mode : ui.gridMode) === 'paint');
  }

  // Beta 3.68 (Glinn): Effects → Lights shows where a click puts the next light, as Draw → Light does: a wall light's
  // box on the face of the wall near the pointer (turned to it), a ring where it shines (faint for a wall light with no
  // wall near); just light over a token: a ring round the token, which would carry it. None over a light already there.
  let ltGhost = null;
  function updateLightGhost(pt, clientX, clientY) {
    const NS = 'http://www.w3.org/2000/svg';
    const el = (tag, a) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
    if (!ltGhost) ltGhost = el('svg', { class: 'os-preview lt-ghost' });
    if (ltGhost.parentNode !== view.marks) view.marks.appendChild(ltGhost);
    ltGhost.replaceChildren();
    const m = S && S.map ? map() : null;
    if (pt && m && !ui.align && ui.tool === 'fx' && ui.fxMode === 'sound' && !ui.fxSel && !drag) { // (Map sounds: a ring as far as it is heard)
      const H = sndHand(); const K = sndKind(H.kind); const tok = tokenUnder(clientX, clientY); const at = tok ? { x: tok.x, y: tok.y } : pt;
      const c = view.mapToPx(at.x, at.y); const e = view.mapToPx(at.x + (H.reach ?? K.reach) * cellK(), at.y); const thin = 1.5 / (view.cam.s || 1);
      ltGhost.append(el('circle', { class: 'lt-ghost-ring snd-ghost-ring', cx: c.x, cy: c.y, r: Math.hypot(e.x - c.x, e.y - c.y), fill: 'none', stroke: K.c, 'stroke-width': thin, 'stroke-dasharray': `${thin * 6} ${thin * 4}` }));
      return;
    }
    if (pt && m && !ui.align && ui.tool === 'fx' && ui.fxMode === 'place' && !ui.fxSel && !drag) { // (YF19: a click effect in hand: a ring where and how big it lands, a tick for its facing)
      const d = EMITTERS.find((x) => x.id === ui.emitter); if (!d || !(d.r > 0)) return;
      const tok = carriable(d) ? tokenUnder(clientX, clientY) : null; const at = tok ? { x: tok.x, y: tok.y } : pt;
      const p0 = view.mapToPx(0, 0); const px = view.mapToPx(1, 0); const py = view.mapToPx(0, 1);
      const thin = 1.5 / ((Math.hypot(px.x - p0.x, px.y - p0.y) || 1) * (view.cam.s || 1));
      const root = el('g', { transform: `matrix(${px.x - p0.x} ${px.y - p0.y} ${py.x - p0.x} ${py.y - p0.y} ${p0.x} ${p0.y})` });
      ltGhost.append(root);
      const r = d.r * (ui.look.size || 1) * cellK(); const col = [ui.look.color, d.color].find((c) => /^#[0-9a-f]{6}$/i.test(c || '')) || '#f0b44a';
      root.append(el('circle', { class: 'lt-ghost-ring fx-ghost-ring', cx: at.x, cy: at.y, r, fill: 'none', stroke: col, 'stroke-width': thin, 'stroke-dasharray': `${thin * 6} ${thin * 4}` }));
      if (d.turn || d.cone) {
        const a = ((ui.look.angle ?? defaultAngle(d)) * Math.PI) / 180;
        root.append(el('line', { class: 'fx-ghost-tick', x1: at.x + Math.cos(a) * r * 0.7, y1: at.y + Math.sin(a) * r * 0.7, x2: at.x + Math.cos(a) * (r + thin * 10), y2: at.y + Math.sin(a) * (r + thin * 10), stroke: col, 'stroke-width': thin * 2, 'stroke-linecap': 'round' }));
      }
      return;
    }
    if (!pt || !m || ui.align || ui.tool !== 'fx' || ui.fxMode !== 'light' || ui.lightTab !== 'sources' || ui.fxSel || drag) return;
    if (routeLight(m, pt)) return;
    const d = ltDef(); if (!d) return;
    const s = cellK(); const ORANGE = '#f0b44a';
    const p0 = view.mapToPx(0, 0); const px = view.mapToPx(1, 0); const py = view.mapToPx(0, 1);
    const thin = 1.5 / ((Math.hypot(px.x - p0.x, px.y - p0.y) || 1) * (view.cam.s || 1)); // (1.5 pixels on the screen at any zoom)
    const root = el('g', { transform: `matrix(${px.x - p0.x} ${px.y - p0.y} ${py.x - p0.x} ${py.y - p0.y} ${p0.x} ${p0.y})` });
    ltGhost.append(root);
    const col = (/^#[0-9a-f]{6}$/i.test(ui.lt.color || '') && ui.lt.color) || ORANGE;
    const ring = (x, y, r, faint) => root.append(el('circle', { class: 'lt-ghost-ring', cx: x, cy: y, r, fill: 'none', stroke: col, 'stroke-width': thin, 'stroke-dasharray': `${thin * 6} ${thin * 4}`, opacity: faint ? '0.4' : '1' }));
    const tok = d.group === 'plain' ? tokenUnder(clientX, clientY) : null;
    if (tok) { ring(tok.x, tok.y, view.spanOf(tok) / 2 + thin * 2); return; }
    if (d.group === 'holder') {
      const q = ltTurned(Fixtures.at(m, pt, d.id));
      const w = d.w * s; const hh = d.h * s;
      root.append(el('rect', { class: 'lt-ghost-box', x: q.x - w / 2, y: q.y - hh / 2, width: w, height: hh, fill: 'rgba(240,180,74,0.25)', stroke: ORANGE, 'stroke-width': thin, transform: `rotate(${q.rotation} ${q.x} ${q.y})` }));
      ring(q.x, q.y, s * 0.45, q.free && d.wall != null);
      return;
    }
    ring(pt.x, pt.y, s * 0.45);
  }

  function bindViewport() {
    const vp = els.viewport;
    vp.addEventListener('contextmenu', (e) => e.preventDefault());
    vp.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (!S || !S.map) return;
      const factor = Math.exp(-e.deltaY * 0.0015);
      if (spawnCancel || drag && ['paint', 'fxrect'].includes(drag.kind)) return;
      if (trPaint && (e.ctrlKey || e.metaKey)) {
        if (trSizes[trPaint]) { trSizes[trPaint] = clamp(trSizes[trPaint] + (e.deltaY < 0 ? 0.5 : -0.5), 1, 10); trCard?.refresh(); }
        return;
      }
      if (e.altKey && ui.tool === 'map') { zoomAround(curView().zoom * factor, view.toTable(e.clientX, e.clientY), 'wheel-scale'); return; } // (VA2: only with the Map tool; Alt is "place freely" in the others)
      if (e.ctrlKey || e.metaKey) {
        // UI audit VK3: a pinch on a touchpad arrives as Ctrl + wheel in many small steps. It zooms; only a real notch
        // of a wheel turns or sizes (one pinch spun the token, the spell or the whole map on the TV by 15° a step)
        if (e.deltaY && Math.abs(e.deltaY) < 25) { view.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.012)); return; }
        // UI audit VK4: the brush grows and shrinks a quarter inch a notch, as on its slider (rounding kept it from
        // getting under 0.75″)
        const up = e.deltaY < 0 ? 1 : -1;
        if (ui.tool === 'fog') { ui.brushIn = clamp(ui.brushIn + up * BRUSH.step, BRUSH.min, BRUSH.max); refreshPop(); updateBrushCursor(); return; }
        if (ui.tool === 'grid') { ui.gridIn = clamp(ui.gridIn + up * BRUSH.step, BRUSH.min, BRUSH.max); refreshPop(); updateBrushCursor(); return; } // (11 Dec 2026)
        if (ui.tool === 'oldschool' && OS.brushStep(up)) return; // (UI audit VF5: Draw's own brush)
        if (ui.tool === 'fx' && ui.fxMode === 'paint') { ui.paintIn = clamp(ui.paintIn + up * BRUSH.step, BRUSH.min, BRUSH.max); refreshPop(); updateBrushCursor(); return; }
        // Ctrl + wheel turns things: 15° per notch, 5° with Shift
        const dir = Math.sign(e.deltaY || e.deltaX);
        if (dir && (ui.tool === 'fx' || ui.tool === 'oldschool') && turnLight(e, dir, e.shiftKey ? 5 : 15)) return; // (11 Dec 2026)
        if (dir && (ui.tool === 'spell' || ui.tool === 'select' || ui.tool === 'asset')) { turnWithWheel(e, dir, e.shiftKey ? 5 : 15); return; }
        if (dir && ui.tool === 'fx' && turnFx(e, dir, e.shiftKey ? 5 : 15)) return;
        if (dir && ui.tool === 'map' && S.map.os) return; // (Glinn 25 Dec 2026: a drawn map turns by quarters, in its panel)
        if (dir && ui.tool === 'map' && S.map.bg) { const a = stepTurn(view.bgTurn(), dir, e.shiftKey ? 1 : 15); turnMap(a, 'wheel-turn'); showReadout(e, a); return; }
      }
      view.zoomAt(e.clientX, e.clientY, factor);
    }, { passive: false });

    vp.addEventListener('pointerdown', (e) => {
      if (!S || !S.map) return;
      // no text selection or native drag on the map: either would cancel the pointer mid-stroke
      e.preventDefault();
      if (closingPress === e) { closingPress = null; closedAt = performance.now(); if (strayPick()) dropStrayPick(); return; } // (VA1, VA5)
      const a = document.activeElement;
      if (a && a !== document.body && !vp.contains(a)) a.blur();
      vp.setPointerCapture(e.pointerId);
      if (spawnCancel) return;
      const pt = view.toMap(e.clientX, e.clientY);
      if (e.button === 2) { // (UI audit VG2: what a right-click does is decided when it is let go: a right-drag only moves the view)
        drag = { kind: 'right', x: e.clientX, y: e.clientY, moved: false, target: e.target }; return;
      }
      if (e.button === 1 || (e.button === 0 && spaceDown)) { drag = { kind: 'pan', x: e.clientX, y: e.clientY }; document.body.classList.add('panning'); return; }
      if (e.button !== 0) return;
      if (unavailable() && ['walls', 'fog'].includes(ui.tool)) { routeWarning(); return; }
      if (view.editPaused() && (trPaint || ui.tool === 'fx' || ui.tool === 'asset')) {
        const bounds = view.routeBounds();
        if (bounds && [pt.x, pt.y].some((n, i) => n < bounds[i][0] || n > bounds[i][1])) {
          refuse('Outside the route. Press F to return to the TV frame.', { ms: 1700 }); return;
        }
      }
      if (view.trv && Travel.moving(view.trv.tr) && (trPaint || ['fx', 'asset'].includes(ui.tool))) {
        refuse('Choose Halt & edit in Travel to place scenery.', { ms: 1800 }); return;
      }
      if (Tools.rulerEnd(pt, e.altKey)) return; // (9 Dec 2026: the wheel's Ruler: this click sets its end)
      // I7: a trigger's mark goes down, or a step picks doors, tokens or an area
      if (ui.trigPlace && Trig.placeAt(pt)) return;
      if (ui.netPick && Net.pickAt(e.clientX, e.clientY, pt)) return; // (6 Dec 2026: the runner's token, what a Control Node controls)
      { const jk = e.target.closest && e.target.closest('.sv-mark.kind-jack'); if (jk && ui.tool !== 'mark') { Net.open(jk.dataset.id); return; } }
      if (ui.trigPick && Trig.pickAt(e.clientX, e.clientY, pt, { tokenUnder, areaAt, roomAt, wallNear: (q) => Vision.wallAt(map(), q.x, q.y, grid().size * 0.5, (w) => !!w.door || w.kind === 'window') })) return;
      // a counter's − and + work in every tool
      const cbtn = e.target.closest('.sv-counter-btn');
      if (cbtn) { Tools.counterStep(cbtn.closest('.sv-mark').dataset.id, Number(cbtn.dataset.d)); return; }
      // (17 Dec 2026, Glinn: "clicking on my boat just doesn't do anything") Travel → Add: the asset under the click, by its
      // picture, in any tool and under a token too; it becomes a travel asset, stays picked and can be dragged at once
      if (trPick) { if (strayPick()) dropStrayPick(); if (!travelPickAt(e, pt)) toast('Click an asset', { ms: 1400 }); return; } // (audit TRAVEL-17: a miss does not reach the tool in hand)
      if (trPaint) { if (trPaint === 'box' || trPaint === 'shape') trRegion(e, trPaint); else spawnStroke(pt, e.pointerId); return; } // (18 Dec 2026: the area where things spawn in)
      if (ui.momentAim) {
        const id = ui.momentAim;
        aimMoment(null);
        cmd('moment.play', { id, x: round(pt.x, 3), y: round(pt.y, 3), mapId: S.editMapId }).then((r) => { if (r && r.closed) toast('The table is closed, so only you see it', { ms: 2500 }); });
        return;
      }
      if (ui.align || (ui.tool === 'grid' && ui.gridShape === 'fit' && !ui.fitRest && armFit())) { // (11 Dec 2026: Fit in hand matches again after Esc)
        const line = h('div', { class: 'align-line' });
        view.marks.appendChild(line);
        drag = { kind: 'align', p0: pt, line };
        updateAlign(drag, pt);
        return;
      }
      const label = e.target.closest('.sv-spell-label');
      if (label && (ui.tool === 'select' || ui.tool === 'spell')) { startSpellMove(label.dataset.id, pt, e); return; }
      // Prototype 4: in every Play tool a door's lock asks before it opens, and the party's marker can be dragged
      if (WallsTool.PLAY_TOOLS.includes(ui.tool)) {
        const doorEl = e.target.closest('.sv-door');
        if (doorEl && ui.tool === 'select' && e.shiftKey && map().walls.some((w) => w.id === doorEl.dataset.id && w.door)) { togglePick('doors', doorEl.dataset.id); return; }
        if (doorEl) { Walls.askDoor(doorEl.dataset.id); return; }
        // Beta 3.49: a light asks the same way before it is lit or put out. Beta 3.54: every placed light, and only with
        // the Select tool (a fog stroke, a token or a spell that starts on a torch does its own job)
        const lamp = ui.tool === 'select' && !e.target.closest('.sv-token') ? routeLight(map(), pt) : null;
        if (lamp && e.shiftKey && Fixtures.isLight(lamp)) { togglePick('lights', lamp.id); return; }
        if (lamp) { const lp = view.mapToScreen(lamp.x, lamp.y); Fixtures.askLit(map(), lamp, cmd, lp.x, lp.y); return; } // (YD28: over the light, as the door's ask)
        const pEl = ui.tool !== 'select' && ui.tool !== 'party' ? e.target.closest('.sv-handle.party') : null;
        const pf = pEl && fxOf(pEl.dataset.id);
        if (!pf && ui.tool !== 'select' && ui.tool !== 'party' && ui.tool !== 'fx' && ui.selFx && (fxOf(ui.selFx) || {}).preset === 'party') selectFx(null); // (5 Dec 2026: the marker's sheet goes on a press elsewhere)
        if (pf) {
          if (sheetFor !== pf.id) sheetHold = pf.id;
          const p = view.fxPos(pf);
          drag = { kind: 'fxmove', id: pf.id, dx: p.x - pt.x, dy: p.y - pt.y, attached: !!pf.attachTo, sx: e.clientX, sy: e.clientY, moved: false, key: `fx-${pf.id}-${Date.now()}` };
          return;
        }
      }
      switch (ui.tool) {
        case 'select': {
          // party lights can be dragged along with the group while playing
          const hEl = e.target.closest('.sv-handle');
          if (hEl && fxOf(hEl.dataset.id)) {
            const f = fxOf(hEl.dataset.id);
            if (f.preset === 'party' && sheetFor !== f.id) sheetHold = f.id; // (5 Dec 2026: its sheet opens when the press ends without a drag)
            selectFx(f.id);
            const p = view.fxPos(f);
            drag = { kind: 'fxmove', id: f.id, dx: p.x - pt.x, dy: p.y - pt.y, attached: !!f.attachTo, sx: e.clientX, sy: e.clientY, moved: false, key: `fx-${f.id}-${Date.now()}` };
            break;
          }
          if (ui.selFx) selectFx(null);
          const tokEl = e.target.closest('.sv-token');
          if (tokEl) {
            const l = layer(tokEl.dataset.id);
            if (e.shiftKey && !ui.pickAny) { const out = groupToggle(l); if (out) { ui.selected = out; view.setSelected(out); sheetHold = out; placeCard(); break; } } // (D5; no sheet on a Shift-click)
            drag = startTokenDrag(l.id, pt, e);
            break;
          }
          const sm = secAt(pt); // (8 Dec 2026: a security piece or cover; its sheet opens when the press ends without a drag)
          if (sm) {
            if (ui.selected) { ui.selected = null; view.setSelected(null); }
            if (ui.selSpell) selectSpell(null);
            if (sheetFor !== sm.id) sheetHold = sm.id;
            selectSec(sm.id);
            drag = { kind: 'secmove', id: sm.id, sec: sm.sec, dx: sm.x - pt.x, dy: sm.y - pt.y, sx: e.clientX, sy: e.clientY, moved: false, key: `sec-${sm.id}-${Date.now()}` };
            break;
          }
          if (ui.selSec) selectSec(null);
          const sid = view.spellAt(pt.x, pt.y);
          if (sid) { startSpellMove(sid, pt, e); break; }
          if (!e.shiftKey) { // (Shift: what is picked stays, the box adds to it)
            if (groupPick()) letPicksGo();
            if (ui.selected || ui.selSpell) {
              ui.selected = null; view.setSelected(null);
              selectSpell(null);
              if (popId === 'layers') refreshPop();
            }
          }
          // (1 Jan 2027, Glinn: a left drag on empty map picks what is in its box; the view moves with the right button or
          // Space, VK1 had it here. A finger has no right button: it still moves the view)
          drag = e.pointerType === 'touch' ? { kind: 'lpan', x: e.clientX, y: e.clientY, moved: false } : { kind: 'selbox', x0: pt.x, y0: pt.y, sx: e.clientX, sy: e.clientY, moved: false, add: e.shiftKey };
          break;
        }
        case 'map': {
          const v = curView();
          drag = { kind: 'map', sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y, key: `map-${Date.now()}` };
          break;
        }
        case 'fog': {
          const mode = ui.fogMode;
          if (ui.fogShape === 'area') { addAreaPoint(pt); break; }
          if (ui.fogShape === 'room') {
            const r = roomAt(pt);
            if (!r) { const walls = (map().walls || []).length; toast(walls ? 'No room here: this spot is not closed in by walls and doors.' : 'No walls yet', { ms: 4000, action: walls ? null : { label: 'Draw walls (W)', run: () => { setTool('walls'); if (popId !== 'walls') openPop('walls'); } } }); break; } // (YE16)
            if (e.shiftKey || ui.markRoom) { ui.markRoom = false; markArea(r.rings, `Room ${(map().areas || []).filter((a) => /^Room \d+$/.test(a.name)).length + 1}`); refreshPop(); } else revealRings(r.rings, mode, pt); // (YE16: a room is called Room n; YE25: or after "Mark a room")
            view.setRoomPreview(null);
            break;
          }
          if (ui.fogShape === 'lasso' && !e.shiftKey) { drag = { kind: 'lasso', mode, pts: [pt.x, pt.y], last: pt, rings: [] }; break; }
          if (e.shiftKey || ui.fogShape === 'rect') {
            const pre = h('div', { class: `rect-preview ${mode}` });
            view.marks.appendChild(pre);
            const a = e.altKey ? pt : paintSnap(pt); // (UI audit VF3: the box snaps to half squares; Alt: free)
            drag = { kind: 'rect', mode, x0: a.x, y0: a.y, rect: pre };
            updateRect(drag, a);
          } else {
            drag = { kind: 'brush', id: uid('s'), mode, r: ui.brushIn / 2 / zoom(), buf: [pt.x, pt.y], last: pt };
            if (fogWalls() && Vision.blockers(map()).length) { drag.buf = []; drag.polys = []; fogDabs(drag, pt, true); }
            flushBrush();
          }
          updateBrushCursor();
          break;
        }
        case 'grid': { // (11 Dec 2026) the grid painted off or on: Brush (its Softness), Box, Shape, Room (Alt: the other way)
          if (ui.gridShape === 'fit') { drag = { kind: 'lpan', x: e.clientX, y: e.clientY }; break; } // (YC1: Fit at rest: a drag looks around)
          const mode = gridModeOf(e);
          if (ui.gridShape === 'shape') { if (!ui.areaPts) ui.areaMode = mode; addAreaPoint(pt); break; }
          if (ui.gridShape === 'room') {
            const r = roomAt(pt);
            if (!r) { toast((map().walls || []).length ? 'No room here: this spot is not closed in by walls and doors.' : 'Rooms need walls: draw them with W or load a map with walls.', { ms: 4000 }); break; }
            gridRings(r.rings, mode); view.setRoomPreview(null);
            break;
          }
          if (e.shiftKey || ui.gridShape === 'rect') {
            const pre = h('div', { class: `rect-preview ${mode === 'paint' ? 'reveal' : 'cover'}` });
            view.marks.appendChild(pre);
            const a = pt; // (14 Dec 2026, Glinn: the Grid's Box lies where the mouse is, as an effect's box does; no half squares)
            drag = { kind: 'grect', mode, x0: a.x, y0: a.y, rect: pre };
            updateRect(drag, a);
          } else {
            drag = { kind: 'gbrush', id: uid('g'), mode, r: ui.gridIn / 2 / zoom(), soft: ui.gridSoft || 0, buf: [pt.x, pt.y], last: pt };
            flushGridBrush();
          }
          updateBrushCursor();
          break;
        }
        case 'token': case 'point': case 'draw': case 'mark':
          drag = Tools.pointerDown(e, pt);
          break;
        case 'walls':
          drag = Walls.pointerDown(e, pt);
          break;
        case 'oldschool':
          drag = OS.pointerDown(e, pt);
          break;
        case 'party':
          drag = Party.pointerDown(e, pt);
          break;
        case 'fx':
          fxPointerDown(e, pt);
          break;
        case 'spell': {
          if (tacOn()) { // (Tactical: the piece in hand goes where you click, on another piece too; a token wins)
            const tk = e.target.closest && e.target.closest('.sv-token');
            if (!tk) placeTac(ui.tacPiece, pt, e.altKey);
            break;
          }
          const o = { origin: ui.aimFrom || castOrigin(pt, e.altKey), alt: e.altKey, shift: e.shiftKey, token: ui.spell.shape === 'aura' ? tokenUnder(e.clientX, e.clientY) : null };
          if (ui.spell.shape === 'cube' && !ui.aimFrom) o.origin = e.altKey ? pt : snapHalf(grid(), pt);
          drag = { kind: 'cast', sx: e.clientX, sy: e.clientY, moved: false, o };
          updateGhost(pt, o);
          break;
        }
        case 'asset':
          assetPointerDown(e, pt);
          break;
        default:
      }
    });

    vp.addEventListener('pointermove', (e) => {
      lastPointer = { x: e.clientX, y: e.clientY };
      gesture = !!drag; // (VA6)
      updateBrushCursor();
      if (ui.tool === 'asset' && !dropGhost) updateAssetGhost(); // Beta 1: the preview follows the mouse
      tacGhost(drag ? null : e); // (Tactical: the piece in hand)
      const pt = S && S.map ? view.toMap(e.clientX, e.clientY) : null;
      if (!drag) {
        // UI audit VK2: with Select the pointer shows what a click would take: a token (a hand), a light or a spell area
        if (ui.tool === 'select' && pt) {
          const over = e.target.closest && e.target.closest('.sv-token, .sv-handle') ? 'token' : routeLight(map(), pt) ? 'light' : view.spellAt(pt.x, pt.y) ? 'area' : '';
          if (vp.dataset.over !== over) vp.dataset.over = over;
        } else if (vp.dataset.over) vp.dataset.over = '';
        if (pt && ui.tool === 'spell' && !ui.align) updateGhost(pt, { alt: e.altKey, shift: e.shiftKey, token: ui.spell.shape === 'aura' ? tokenUnder(e.clientX, e.clientY) : null });
        if (pt && !ui.align) { Tools.hover(e, pt); Walls.hover(e, pt); Party.hover(e, pt); OS.hover(e, pt); if (ui.tool === 'fog' || ui.tool === 'grid') fogHover(pt); }
        if (ui.tool === 'fx' && fxPoly && pt) { fxPoly.at = pt; fxPolyDraw(fxPoly, pt); } // (11 Dec 2026: the next side follows the pointer)
        if (ui.tool === 'fx') { const a = pt && !ui.align && !e.target.closest('.sv-handle') ? fxAreaAt(pt, e) : null; setAreaHover(a && a.id !== ui.selFx ? a.id : null); } // (Beta 3.64: the area a click would pick lights up)
        return;
      }
      if (Tools.owns(drag.kind)) { Tools.pointerMove(drag, e, pt); return; }
      if (Walls.owns(drag.kind)) { Walls.pointerMove(drag, e, pt); return; }
      if (OS.owns(drag.kind)) { OS.pointerMove(drag, e, pt); return; }
      if (Party.owns(drag.kind)) { Party.pointerMove(drag, e, pt); return; }
      if (drag.kind === 'right' || drag.kind === 'lpan') {
        if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) { drag.moved = true; document.body.classList.add('panning'); }
        if (drag.moved) { view.panBy(e.clientX - drag.x, e.clientY - drag.y); drag.x = e.clientX; drag.y = e.clientY; }
      } else if (drag.kind === 'pan') {
        view.panBy(e.clientX - drag.x, e.clientY - drag.y);
        drag.x = e.clientX; drag.y = e.clientY;
      } else if (drag.kind === 'token') {
        if (drag.sx == null) { drag.sx = e.clientX; drag.sy = e.clientY; } // (a drag begun by the Tokens tool)
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) drag.moved = true;
        if (drag.moved) { // (VA4: a click is not a move: nothing is sent, no undo step, and a token placed freely stays where it is)
          send(drag.key, 'layer.update', { id: drag.id, x: pt.x + drag.dx, y: pt.y + drag.dy, drag: true }); // (Prototype 14: only the place goes to the TV)
          view.dragLive(drag.id, pt.x + drag.dx, pt.y + drag.dy, false); // (Prototype 23: on your screen the token sticks to the mouse)
          for (const g of drag.group || []) { send(`${drag.key}-${g.id}`, 'layer.update', { id: g.id, x: pt.x + drag.dx + g.ox, y: pt.y + drag.dy + g.oy, drag: true, coalesce: drag.key }); view.dragLive(g.id, pt.x + drag.dx + g.ox, pt.y + drag.dy + g.oy, false); } // (D5)
          showLanding(drag, pt, e.altKey); // (VK9)
        }
      } else if (drag.kind === 'map') {
        // 4.8: one step per screen frame, however many moves the mouse sends (a gaming mouse: up to 1000 a second)
        drag.cx = e.clientX; drag.cy = e.clientY;
        if (!drag.raf) {
          const d = drag;
          d.raf = requestAnimationFrame(() => {
            d.raf = 0;
            if (drag !== d) return;
            sendView(d.key, { x: d.vx + (d.cx - d.sx) / view.cam.s / view.ppi, y: d.vy + (d.cy - d.sy) / view.cam.s / view.ppi }, true);
          });
        }
      } else if (drag.kind === 'rect' || drag.kind === 'grect') {
        updateRect(drag, drag.kind === 'grect' || e.altKey ? pt : paintSnap(pt)); // (VF3: the Fog's box snaps to half squares; the Grid's box is free)
      } else if (drag.kind === 'fxrect') {
        updateFxRect(drag, pt, e.shiftKey);
      } else if (drag.kind === 'align') {
        updateAlign(drag, pt);
      } else if (drag.kind === 'brush' || drag.kind === 'paint' || drag.kind === 'gbrush') {
        // the browser merges fast moves into one event per frame; the merged ones keep strokes smooth
        const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
        for (const ce of evs.length ? evs : [e]) {
          const p = view.toMap(ce.clientX, ce.clientY);
          if (Math.hypot(p.x - drag.last.x, p.y - drag.last.y) < drag.r / 4) continue;
          if (drag.polys) { fogDabs(drag, p); continue; }
          drag.buf.push(p.x, p.y);
          drag.last = p;
        }
        if (drag.kind === 'brush') flushBrush(); else if (drag.kind === 'gbrush') flushGridBrush(); else if (drag.hold) growTint(drag); else flushPaint();
      } else if (drag.kind === 'lasso') { // (25 Dec 2026)
        for (const ce of (e.getCoalescedEvents && e.getCoalescedEvents().length ? e.getCoalescedEvents() : [e])) { const p = view.toMap(ce.clientX, ce.clientY); if (Math.hypot(p.x - drag.last.x, p.y - drag.last.y) < (grid().size || 1) * 0.03) continue; drag.pts.push(p.x, p.y); drag.last = p; }
        growLasso(drag);
      } else if (drag.kind === 'laser') {
        if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) drag.moved = true;
        const now = performance.now();
        if (drag.moved && now - lastLaser > 35) { lastLaser = now; ts.ping({ mapId: S.editMapId, x: pt.x, y: pt.y, kind: 'laser' }); }
      } else if (drag.kind === 'sign') { // (7 Dec 2026: a sign of letters: a corner pulled, or all of it moved)
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) drag.moved = true;
        if (drag.moved) send(drag.key, 'fx.sign', { id: drag.id, q: signAt(drag, pt) });
      } else if (drag.kind === 'secmove') { // (8 Dec 2026)
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) { drag.moved = true; placeCard(); }
        if (drag.moved) { const q = secSnap(drag.sec, { x: pt.x + drag.dx, y: pt.y + drag.dy }, e.altKey); send(drag.key, 'mark.update', { id: drag.id, x: round(q.x, 3), y: round(q.y, 3) }); } // (YJ24)
      } else if (drag.kind === 'fxmove') {
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) drag.moved = true;
        if (drag.moved) { const q = fxDropAt(drag, pt); send(drag.key, 'fx.update', { id: drag.id, x: q.x, y: q.y, ...(drag.attached ? { attachTo: null } : {}) }); }
      } else if (drag.kind === 'spellmove') {
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) drag.moved = true;
        if (drag.moved) { const q = spellSnap(drag.id, { x: pt.x + drag.dx, y: pt.y + drag.dy }, e.altKey); send(drag.key, 'spell.update', { id: drag.id, x: q.x, y: q.y }); } // (VK5)
      } else if (drag.kind === 'cast') {
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 6) drag.moved = true;
        drag.o.shift = e.shiftKey;
        drag.o.moved = drag.moved;
        updateGhost(pt, drag.o);
        if (drag.moved && directional(ui.spell.shape) && drag.o.origin) showReadout(e, aimAngle(drag.o.origin, pt, e.shiftKey));
      } else if (drag.kind === 'assetgrip') {
        gripMove(drag, pt, e, false);
      } else if (drag.kind === 'assetmove') {
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) drag.moved = true;
        if (drag.moved) moveAssets(drag, pt, false);
      } else if (drag.kind === 'selbox') {
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) { drag.moved = true; drag.rect = h('div', { class: 'rect-preview pick' }); view.marks.appendChild(drag.rect); }
        if (drag.moved) updateRect(drag, pt);
      } else if (drag.kind === 'assetbox' || drag.kind === 'fxbox') {
        updateRect(drag, pt);
      } else if (drag.kind === 'fxmovemany') {
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) drag.moved = true;
        if (drag.moved) moveFxs(drag, pt, false);
      } else if (drag.kind === 'scatter') {
        drag.acc += Math.hypot(pt.x - drag.last.x, pt.y - drag.last.y);
        drag.last = pt;
        const gap = Math.max(0.2, (ui.assetTab === 'living' ? livingCells() : ui.assetCells) * grid().size * ui.scatterGap);
        while (drag.acc >= gap) { drag.acc -= gap; scatterAt(pt, drag.key); }
      }
      updateAssetGhost();
    });

    const end = (e) => { gesture = !!drag; try { endDrag(e); } finally { gesture = false; } }; // (VA6: what the release sends belongs to the drag's undo step)
    const endDrag = (e) => {
      if (!drag) return;
      hideLanding();
      const pt = view.toMap(e.clientX, e.clientY);
      const d = drag;
      drag = null;
      document.body.classList.remove('panning');
      if (d.kind === 'map') { // 4.4: the map rests: the whole state follows once (4.8: with the last step the mouse made)
        if (d.raf) { cancelAnimationFrame(d.raf); d.raf = 0; }
        if (d.cx != null) sendView(d.key, { x: d.vx + (d.cx - d.sx) / view.cam.s / view.ppi, y: d.vy + (d.cy - d.sy) / view.cam.s / view.ppi }, true);
        finishView();
      }
      if (d.kind === 'right' && !d.moved && e.type === 'pointerup') {
        if (ui.tool === 'walls' && Walls.chainActive()) Walls.endChain(); // right-click ends a line of walls
        else if (ui.tool === 'oldschool' && OS.rightClick()) { /* (Beta 3.22) right-click closes a shape */ }
        else if (ui.tool === 'fx' && fxPolySettle()) { /* (11 Dec 2026) and a Shape of Paint effect */ }
        else if ((ui.tool === 'grid' || ui.tool === 'fog') && ui.areaPts && finishArea()) { /* (YC16) and a half-drawn Shape of Grid or Fog */ }
        else openRadial(e.clientX, e.clientY, d.target);
      } else if (Tools.owns(d.kind)) Tools.pointerUp(d, e, pt);
      else if (Walls.owns(d.kind)) Walls.pointerUp(d, e, pt);
      else if (OS.owns(d.kind)) OS.pointerUp(d, e, pt);
      else if (Party.owns(d.kind)) Party.pointerUp(d, e, pt);
      else if (d.kind === 'token') {
        pending.delete(d.key);
        if (!d.moved) { // (VA4) a click: the sheet opens, the token stays exactly where it is
          if (e.type === 'pointerup' && !d.quiet && groupPick()) { soloPick(d.id); sheetHold = null; placeCard(); } // (a click on one of several: that one alone)
          if (sheetHold === d.id && e.type === 'pointerup' && !d.quiet) { sheetHold = null; placeCard(); }
          view.hold(d.id, null);
        } else {
          const free = tokSet().snap === false ? !e.altKey : e.altKey; // (4.10: Options → Tokens can turn snapping off; Alt does the other)
          const p = free ? { x: pt.x + d.dx, y: pt.y + d.dy } : dropAt(d, pt);
          view.dragLive(d.id, p.x, p.y, false);
          // (bug hunt GM10, 30 Nov 2026: put back where it was picked up, the move never happened: its undo step goes)
          const hair = onHexes() ? 2e-3 : 1e-6; const back = Number.isFinite(d.x0) && Math.abs(p.x - d.x0) < hair && Math.abs(p.y - d.y0) < hair; // (4.1: a hex's middle is no round number, a place kept is)
          const gs = (d.group || []).map((g) => { pending.delete(`${d.key}-${g.id}`); const q = free ? { x: p.x + g.ox, y: p.y + g.oy } : mateAt(d, g, p); view.dragLive(g.id, q.x, q.y, false); return cmd('layer.update', { id: g.id, x: q.x, y: q.y, coalesce: d.key, final: true }).finally(() => view.hold(g.id, null)); }); // (D5: the group, in the same undo step)
          cmd('layer.update', { id: d.id, x: p.x, y: p.y, coalesce: d.key, final: true }).then(() => Promise.all(gs)).then(() => (back ? cmd('history.cancel', { key: d.key }) : null)).finally(() => view.hold(d.id, null));
          if (sheetFor === 'group') placeCard(); // (several: their card comes back where they are now)
          if (sheetFor === d.id) { sheetHold = d.id; placeCard(); } // (Glinn, 5 Dec 2026: a drag shuts its sheet; the next click opens it again)
        }
      } else if (d.kind === 'rect') {
        d.rect.remove();
        const r = rectOf(d, e.altKey ? pt : paintSnap(pt)); // (VF3)
        if (r.w * zoom() > 0.1 && r.h * zoom() > 0.1) cmd('fog.op', { mode: d.mode, shape: 'rect', ...r });
      } else if (d.kind === 'lasso') {
        growLasso(d, true); endLasso();
        if (d.rings.length && Math.abs(Vision.area(d.rings[0])) > 0.02 * (grid().size || 1) ** 2) { const B = Vision.bboxOf(d.pts); cmd('fog.op', { mode: d.mode, shape: 'poly', rings: d.rings, anim: { x: (B[0] + B[2]) / 2, y: (B[1] + B[3]) / 2 } }); }
      } else if (d.kind === 'brush') {
        flushBrush(d);
      } else if (d.kind === 'gbrush') {
        flushGridBrush(d); updateBrushCursor();
      } else if (d.kind === 'grect') {
        d.rect.remove();
        const r = rectOf(d, pt);
        if (r.w * zoom() > 0.1 && r.h * zoom() > 0.1) gridRings([[r.x, r.y, r.x + r.w, r.y, r.x + r.w, r.y + r.h, r.x, r.y + r.h]], d.mode);
        updateBrushCursor();
      } else if (d.kind === 'fxrect') { // (Beta 3.41) a box or a round of the effect, or of what goes
        const hold = holdsPaint(d.preset, d.erase); // (10 Dec 2026: a cliff's box stays until the cliff shows)
        const r = updateFxRect(d, pt, e.shiftKey);
        if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 3) r.w = r.h = 0; // (review 14 Dec, point 5: unsnapped, a click that shook a pixel would make a speck)
        if (hold && r.w > 0 && r.h > 0) cliffsLoad(d.rect); else d.rect.remove();
        updateBrushCursor();
        if (r.w > 0 && r.h > 0) {
          if (d.erase) cmd('fx.cut', { sid: d.sid, shape: d.round ? 'round' : 'rect', x: r.x, y: r.y, w: r.w, h: r.h, roof: d.preset === 'roof' }); // (YF18)
          else cmd('fx.shape', { id: d.id, preset: d.preset, sid: d.sid, shape: d.round ? 'round' : 'rect', ...r, ...shapeLook(d.preset) }); // (second-water-works)
        }
      } else if (d.kind === 'paint') {
        if (d.waitCliff) cliffsLoad(d.tint);
        else if (d.tint) d.tint.remove();
        flushPaint(d);
        updateBrushCursor();
      } else if (d.kind === 'align') {
        d.line.remove();
        finishAlign(d.p0, pt);
      } else if (d.kind === 'laser' && !d.moved) {
        ts.ping({ mapId: S.editMapId, ...d.pt });
      } else if (d.kind === 'sign') {
        if (d.moved) { pending.delete(d.key); cmd('fx.sign', { id: d.id, q: signAt(d, pt), coalesce: d.key, final: true }); }
        else if (d.next && e.type === 'pointerup') { const a = fxAreaAt(pt, e); if (a && a.id !== ui.selFx) selectFx(a.id); } // (a click on the picked sign: the next area under it, as with any area)
      } else if (d.kind === 'secmove') { // (8 Dec 2026)
        if (d.moved) {
          pending.delete(d.key);
          const q = secSnap(d.sec, { x: pt.x + d.dx, y: pt.y + d.dy }, e.altKey); // (YJ24)
          cmd('mark.update', { id: d.id, x: round(q.x, 3), y: round(q.y, 3), coalesce: d.key });
          if (sheetFor === d.id) sheetHold = d.id; // (a drag shuts its sheet, as a token's)
          placeCard();
        } else if (sheetHold === d.id && e.type === 'pointerup') { sheetHold = null; placeCard(); }
      } else if (d.kind === 'fxmove' && d.moved) {
        pending.delete(d.key);
        const q = fxDropAt(d, pt);
        const f = fxOf(d.id);
        const w = f && f.holder && Fixtures.BY[f.holder] && Fixtures.BY[f.holder].wall != null ? Fixtures.at(map(), q, f.holder) : null; // (Beta 3.54: a wall light dropped near a wall hangs on it, turned to it)
        cmd('fx.update', { id: d.id, x: w ? w.x : q.x, y: w ? w.y : q.y, ...(w ? { rotation: w.rotation, wall: w.wall || null } : {}), coalesce: d.key, final: true, ...(d.attached ? { attachTo: null } : {}) });
        if (sheetFor === d.id) { sheetHold = d.id; placeCard(); } // (5 Dec 2026: a drag shuts the party marker's sheet, as a token's)
      } else if (d.kind === 'fxmove' && !d.moved && e.type === 'pointerup' && (fxOf(d.id) || {}).preset === 'party') { // (5 Dec 2026: a click on the marker, in any Play tool: its sheet)
        if (ui.selFx !== d.id) selectFx(d.id);
        if (sheetHold === d.id) { sheetHold = null; placeCard(); }
      } else if (d.kind === 'spellmove' && d.moved) {
        pending.delete(d.key);
        const q = spellSnap(d.id, { x: pt.x + d.dx, y: pt.y + d.dy }, e.altKey); // (VK5)
        cmd('spell.update', { id: d.id, x: q.x, y: q.y, coalesce: d.key });
      } else if (d.kind === 'assetgrip') {
        gripMove(d, pt, e, true);
      } else if (d.kind === 'assetmove' && d.moved) {
        moveAssets(d, pt, true);
      } else if (d.kind === 'assetbox') {
        d.rect.remove();
        const r = rectOf(d, pt);
        const inside = map().layers.filter((l) => { if (l.role !== 'asset' || l.locked) return false; const at = shownAt(l); const t = view.trv; if (t && !Travel.rides(l)) { if (!t.ax || t.cross) at.x = Travel.near(at.x, r.x + r.w / 2, t.L[0]); if (t.ax || t.cross) at.y = Travel.near(at.y, r.y + r.h / 2, t.L[1]); } return at.x >= r.x && at.x <= r.x + r.w && at.y >= r.y && at.y <= r.y + r.h; }).map((l) => l.id); // (audit TRAVEL-29)
        setAssetSelection([...d.add, ...inside]);
      } else if (d.kind === 'selbox') {
        if (d.moved) { d.rect.remove(); const q = picksInBox(rectOf(d, pt)); const a = d.add ? pickIds() : { toks: [], doors: [], lights: [] }; setPicked({ toks: [...a.toks, ...q.toks], doors: [...a.doors, ...q.doors], lights: [...a.lights, ...q.lights] }); }
      } else if (d.kind === 'fxbox') { // (XA7)
        d.rect.remove();
        setFxSelection([...d.add, ...fxInBox(rectOf(d, pt))]);
      } else if (d.kind === 'fxmovemany' && d.moved) {
        moveFxs(d, pt, true);
      } else if (d.kind === 'cast' && e.type === 'pointerup') {
        d.o.moved = d.moved;
        d.o.shift = e.shiftKey;
        const sp = spellFromPointer(pt, { ...d.o, origin: ui.aimFrom || d.o.origin });
        if (ui.aimFrom) { ui.aimFrom = null; renderTopbar(); }
        if (sp) cast(sp); // (YI28: an aura beside a token: nothing)
        updateGhost(pt, { alt: e.altKey });
      }
      updateBrushCursor();
    };
    vp.addEventListener('pointerup', end);
    vp.addEventListener('pointercancel', () => { cancelDrag(); }); // (VD1: a cancelled pointer is not a release)
    vp.addEventListener('lostpointercapture', () => { cancelDrag(); }); // (after a release there is no drag left: nothing happens)
    vp.addEventListener('pointerleave', () => { lastPointer = null; tacGhost(null); setAreaHover(null); updateBrushCursor(); updateAssetGhost(); Tools.leave(); Walls.leave(); Party.leave(); OS.leave(); if (ui.tool === 'spell' && !ui.aimFrom && !drag) view.setGhost(null); });
    vp.addEventListener('dblclick', (e) => {
      if (performance.now() - closedAt < 600) return; // (VA1: its first click only closed a menu)
      if ((ui.tool === 'fog' && ui.fogShape === 'area') || (ui.tool === 'grid' && ui.gridShape === 'shape')) { finishArea(); return; }
      if (ui.tool === 'oldschool') { OS.dblClick(); return; }
      if (ui.tool === 'fx' && fxPoly) { fxPolyClose(); return; } // (11 Dec 2026)
      if (ui.tool === 'fx' && ui.fxSel && S.map) { // (7 Dec 2026: a double click on a sign of letters: type it again)
        // (the sign under the pointer, also when the first of the two clicks picked the area it lies on)
        const pt = view.toMap(e.clientX, e.clientY); const test = areaTest(); const now = fxOf(ui.selFx);
        const f = now && now.sign && NeonText.inside(now.sign.q, pt.x, pt.y) ? now : test ? view.areasAt(pt.x, pt.y, test).find((x) => x.sign) : null;
        if (f && f.id !== ui.selFx) selectFx(f.id);
        if (f) askText('Neon sign', f.sign.text, { ok: 'Change' }).then((v) => { const text = NeonText.clean(v || ''); const x = fxOf(f.id); if (text && x && x.sign && text !== x.sign.text) cmd('fx.sign', { id: x.id, text }); });
        return;
      }
      if (ui.tool !== 'select' || !S.map) return;
      // VA3: a ping only on empty map. What lies under the pointer is asked of the page, not of the event: the pointer is
      // captured by the map, so the event's target is the map also over a (hidden) token
      const pt = view.toMap(e.clientX, e.clientY);
      if (document.elementsFromPoint(e.clientX, e.clientY).some((el) => el.closest && el.closest('.sv-token, .sv-door, .sv-handle, .sv-spell-label, .sv-mark, .sv-note, .sv-text'))) return;
      if (routeLight(map(), pt)) return;
      ts.ping({ mapId: S.editMapId, ...pt });
    });
  }

  // the asset under a point of the window (Beta 3.10: found by its picture as it lies, which is what takes the pointer)
  function assetElAt(x, y) { for (const el of document.elementsFromPoint(x, y)) { const a = el.closest && el.closest('.sv-asset'); if (a) return a; } return null; }
  // ---------- turning with Ctrl + wheel ----------
  const stepTurn = (a, dir, step) => normAngle(Math.round((a || 0) / step) * step + dir * step);
  // Beta 2: Ctrl + wheel turns a light shaft, arcs or a bullseye lantern (the selected one, or the next one placed)
  function turnFx(e, dir, step) {
    const f = lookTarget();
    const d = lookDef();
    if (!d || !(d.turn || d.cone)) return false;
    const a = stepTurn(f ? f.angle ?? defaultAngle(d) : ui.look.angle ?? defaultAngle(d), dir, step);
    if (f) send(`turn-${f.id}`, 'fx.update', { id: f.id, angle: a }); else { ui.look.angle = a; refreshPop(); updateBrushCursor(); } // (YF19: the ring's tick turns)
    showReadout(e, a);
    return true;
  }
  // 11 Dec 2026 (Glinn: "We need to be able to turn lightsources because they have irregular shapes. Ctrl-Scroll"): in
  // Effects → Lights and with Draw's Light, Ctrl + wheel turns a light with a holder: the one under the pointer, else the
  // one picked, else the next one placed (its preview turns; on a wall the wall still turns it)
  function turnLight(e, dir, step) {
    const m = S && S.map ? map() : null; if (!m) return false;
    const draw = ui.tool === 'oldschool' && ui.os && ui.os.tool === 'light' && !ui.os.gTab;
    const fxl = ui.tool === 'fx' && (ui.fxSel || (ui.fxMode === 'light' && ui.lightTab === 'sources'));
    if (!draw && !fxl) return false;
    const pt = view.toMap(e.clientX, e.clientY);
    const holder = (f) => (f && f.holder ? f : null);
    const f = holder(routeLight(m, pt)) || holder(fxOf(draw ? ui.os.lightSel : ui.selFx));
    if (f) { const a = stepTurn(f.rotation || 0, dir, step); send(`turn-${f.id}`, 'fx.update', { id: f.id, rotation: a }); showReadout(e, a); return true; }
    if (ui.fxSel) return false;
    const d = ltDef(); if (!d || d.group !== 'holder') return false;
    ui.lt.turn = stepTurn(ui.lt.turn || 0, dir, step); saveLt();
    if (draw) OS.redraw(); else updateLightGhost(pt, e.clientX, e.clientY);
    showReadout(e, ui.lt.turn);
    return true;
  }
  function turnWithWheel(e, dir, step) {
    const pt = view.toMap(e.clientX, e.clientY);
    if (ui.tool === 'asset') {
      const el = assetElAt(e.clientX, e.clientY);
      const over = el && layer(el.dataset.id);
      if (ui.selAssets.length > 1 && (!over || ui.selAssets.includes(over.id))) {
        // a selected group turns together, each piece around its own centre
        const items = ui.selAssets.map(layer).filter(Boolean);
        send('turn-many', 'layer.many', { patches: items.map((x) => ({ id: x.id, rotation: stepTurn(x.rotation, dir, step) })) });
        showReadout(e, stepTurn((over || items[0]).rotation, dir, step));
        return;
      }
      const a = over || (ui.selAsset && layer(ui.selAsset));
      if (a) { if (ui.selAsset !== a.id) selectAsset(a.id); send(`turn-${a.id}`, 'layer.update', { id: a.id, rotation: stepTurn(a.rotation, dir, step) }); }
      else if (ui.assetTab === 'living') { const nx = livingNext(); const t = Trees.turnOf(livingPick().v); nx.a = clamp(nx.a + (dir * step * 180) / t, -180, 180); updateAssetGhost(); showReadout(e, Math.round(livingBrush().rot)); return; }
      else { ui.assetRot = stepTurn(ui.assetRot, dir, step); updateAssetGhost(); refreshPop(); }
      showReadout(e, a ? stepTurn(a.rotation, dir, step) : ui.assetRot);
      return;
    }
    // (8 Dec 2026, Glinn) Tactical: the piece in hand turns, its preview with it, and keeps that for the next one
    if (ui.tool === 'spell' && tacOn()) { ui.tacTurn = stepTurn(ui.tacTurn || 0, dir, step); tacGhost(e); showReadout(e, ui.tacTurn); return; }
    // Beta 3.68 (Glinn): with Select, a token under the pointer turns (else a spell area, else the picked token)
    const tk = ui.tool === 'select' ? tokenUnder(e.clientX, e.clientY) : null;
    const turnTok = (l) => { if (ui.selected !== l.id) { ui.selected = l.id; view.setSelected(l.id); placeCard(); } const a = stepTurn(l.rotation || 0, dir, step); send(`turn-${l.id}`, 'layer.update', { id: l.id, rotation: a }); showReadout(e, a); };
    if (tk) { turnTok(tk); return; }
    // (8 Dec 2026, Glinn: Yes) with Select, a placed piece, trap or cover under the pointer turns too
    const sm = ui.tool === 'select' ? secAt(pt) : null;
    if (sm) { if (ui.selSec !== sm.id) selectSec(sm.id); const a = stepTurn(sm.a ?? 90, dir, step); send(`turn-${sm.id}`, 'mark.update', { id: sm.id, a: (a + 360) % 360 }); showReadout(e, (a + 360) % 360); return; }
    // a placed spell area under the pointer (in the spell tool: the selected one)
    const sid = view.spellAt(pt.x, pt.y);
    const target = spellOf(ui.tool === 'select' ? sid : (sid && sid === ui.selSpell ? sid : null));
    if (target && directional(target.shape) && !target.attachTo) {
      if (ui.tool === 'select') selectSpell(target.id);
      const a = stepTurn(target.angle, dir, step);
      send(`turn-${target.id}`, 'spell.update', { id: target.id, angle: a });
      showReadout(e, a);
      return;
    }
    const picked = ui.tool === 'select' && ui.selected && layer(ui.selected);
    if (picked && picked.role === 'token') { turnTok(picked); return; }
    if (ui.tool !== 'spell') return;
    ui.spellAngle = stepTurn(ui.spellAngle, dir, step);
    updateGhost(pt, { alt: e.altKey, shift: false, token: null });
    showReadout(e, ui.spellAngle);
  }
  let readout = null;
  let readoutTimer = null;
  function showReadout(e, angle) {
    if (!readout) readout = h('div', { class: 'aim-readout' });
    if (readout.parentNode !== els.stage) els.stage.append(readout);
    const sr = els.stage.getBoundingClientRect();
    readout.textContent = `${Math.round(angle)}°`;
    readout.style.left = `${e.clientX - sr.left + 18}px`;
    readout.style.top = `${e.clientY - sr.top + 14}px`;
    readout.classList.add('on');
    clearTimeout(readoutTimer);
    readoutTimer = setTimeout(() => readout && readout.classList.remove('on'), 1200);
  }
  function updateReadout() { if (readout && ui.tool !== 'spell' && ui.tool !== 'asset' && ui.tool !== 'select') readout.classList.remove('on'); }

  // UI audit VK5: a standing spell area moved with Select snaps as a cast does (the squares it covers shifted by a
  // slip of the hand); Alt: free
  function spellSnap(id, p, alt) {
    const sp = spellOf(id); const g = grid();
    if (alt || !sp) return p;
    if (sp.shape === 'sphere' || sp.shape === 'cylinder') return Geom.isHex(g) ? Geom.hexPoint(g, p.x, p.y) : Geom.snap(g, p.x, p.y, 2);
    if (sp.shape === 'cone' || sp.shape === 'line' || sp.shape === 'cube') return snapHalf(g, p);
    return p;
  }
  // UI audit VK9: while a token is dragged, the square it will land on and how far that is from where it stood
  let landEl = null;
  // where a token shows on the table now (on a travelling map not where it is kept)
  // (D5, Glinn 17 Dec 2026) Shift-click picks several tokens; they are dragged, nudged and sent to another floor together
  const groupOf = (lead) => { const g = view && view.selToks; if (!g || g.size < 2 || !g.has(lead)) return []; return [...g].filter((id) => id !== lead).map(layer).filter((l) => l && l.role === 'token'); };
  function groupToggle(l) { // → the token to show as picked when l itself left the group
    const sel = ui.selected && layer(ui.selected);
    const g = new Set(view.selToks && view.selToks.size ? view.selToks : sel && sel.role === 'token' ? [sel.id] : []);
    if (g.has(l.id) && g.size > 1) { g.delete(l.id); view.setTokenGroup(g.size > 1 || picks.doors.length || picks.lights.length ? [...g] : []); return [...g][g.size - 1]; }
    g.add(l.id); view.setTokenGroup([...g]); return null;
  }
  const groupDrag = (lead, at) => groupOf(lead).map((o) => { const a = shownAt(o); return { id: o.id, ox: a.x - at.x, oy: a.y - at.y, size: o.size }; });
  // a token one square on (on hexes: Geom.hexStep)
  function nudgeTo(g, at, ax, ay) { const { u, v } = Geom.toLocal(g, at.x, at.y); return Geom.fromLocal(g, u + ax * g.size, v + ay * g.size); }
  // where a dragged token lands, and those picked with it. (4.1) On hexes a group goes a whole number of hexes, all the
  // same way: each to the place nearest to it, two could meet on one hex
  const dropAt = (d, pt) => { const x = pt.x + d.dx; const y = pt.y + d.dy; const g = grid(); if (!onHexes() || !(d.group || []).length || d.x0 == null) return Geom.snap(g, x, y, d.size); const a = Geom.snap(g, d.x0, d.y0, d.size); const v = Geom.hexShift(g, x - d.x0, y - d.y0); return { x: a.x + v.x, y: a.y + v.y }; };
  const mateAt = (d, m, p) => { const g = grid(); if (!onHexes() || d.x0 == null) return Geom.snap(g, p.x + m.ox, p.y + m.oy, m.size); const a = Geom.snap(g, d.x0, d.y0, d.size); const b = Geom.snap(g, d.x0 + m.ox, d.y0 + m.oy, m.size); return { x: b.x + p.x - a.x, y: b.y + p.y - a.y }; };
  function shownAt(l) { const sh = view && view.trv && view.travelShown ? view.travelShown(l.id) : null; return sh ? { x: sh.x, y: sh.y } : { x: l.x, y: l.y }; }
  function showLanding(d, pt, alt) {
    const g = grid();
    if (!g || (g.angle && !Geom.isHex(g))) { hideLanding(); return; }
    const free = tokSet().snap === false ? !alt : alt;
    if (d.x0 == null) { const l = layer(d.id); const at = l ? shownAt(l) : Geom.snap(g, pt.x + d.dx, pt.y + d.dy, d.size); d.x0 = at.x; d.y0 = at.y; }
    const p = free ? { x: pt.x + d.dx, y: pt.y + d.dy } : dropAt(d, pt);
    if (!landEl) landEl = h('div', { class: 'land-square' }, h('span', {}));
    if (landEl.parentNode !== view.marks) view.marks.appendChild(landEl);
    if (Geom.isHex(g)) { landHexes(g, d, p); return; }
    landEl.classList.remove('hexes');
    const side = Math.max(1, Number(d.size) || 1) * g.size; const k = view.ppi * zoom();
    const a = view.mapToPx(p.x - side / 2, p.y - side / 2);
    Object.assign(landEl.style, { display: '', left: `${a.x}px`, top: `${a.y}px`, width: `${side * k}px`, height: `${side * k}px`, borderWidth: `${2 / view.cam.s}px` });
    // (audit TOKEN-6) an even-sized token's middle lies on a corner: both ends half a square in, onto a square's middle
    const ev = !free && (Math.round(Number(d.size) || 1) % 2 === 0) ? g.size / 2 : 0;
    const inr = (q) => { if (!ev) return q; const { u, v } = Geom.toLocal(g, q.x, q.y); return Geom.fromLocal(g, u - ev, v - ev); };
    const m = Geom.measure(g, inr({ x: d.x0, y: d.y0 }), inr(p), (ui.point && ui.point.rule) || rules().diag || 'phb', false); // (5 Dec 2026: PF2 counts diagonals 5-10-5)
    landEl.firstChild.textContent = m.ft ? `${m.ft} ${m.unit}` : '';
    landEl.firstChild.style.fontSize = `${12 / view.cam.s}px`;
  }
  // (4.1) on hexes: the hexes it will take, and how many hexes away they are
  function landHexes(g, d, p) {
    const to = Geom.snap(g, p.x, p.y, d.size); const from = Geom.snap(g, d.x0, d.y0, d.size);
    const L = Geom.hexOutline(g, Geom.hexesOf(g, to.x, to.y, d.size)); const pts = [];
    for (let i = 0; i < L.length; i += 2) pts.push(view.mapToPx(L[i] + p.x - to.x, L[i + 1] + p.y - to.y)); // (placed freely: the same shape round the free place)
    const x0 = Math.min(...pts.map((q) => q.x)); const y0 = Math.min(...pts.map((q) => q.y)); const w = Math.max(...pts.map((q) => q.x)) - x0; const hh = Math.max(...pts.map((q) => q.y)) - y0;
    let svg = landEl.querySelector('svg');
    if (!svg) { svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.append(document.createElementNS('http://www.w3.org/2000/svg', 'path')); landEl.append(svg); }
    landEl.classList.add('hexes');
    Object.assign(landEl.style, { display: '', left: `${x0}px`, top: `${y0}px`, width: `${w}px`, height: `${hh}px`, borderWidth: '' });
    const at = (q) => `${(q.x - x0).toFixed(2)} ${(q.y - y0).toFixed(2)}`;
    svg.firstChild.setAttribute('d', ringPath(pts, at)); svg.firstChild.setAttribute('stroke-width', String(2 / view.cam.s));
    const n = Geom.hexSteps(g, from, to) * Geom.unit().cell;
    landEl.firstChild.textContent = n ? `${n} ${Geom.unit().unit}` : '';
    landEl.firstChild.style.fontSize = `${12 / view.cam.s}px`;
  }
  // sides [a, b, a, b, …] joined end to end into one closed line
  function ringPath(pts, at) {
    const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y); const left = []; for (let i = 0; i < pts.length; i += 2) left.push([pts[i], pts[i + 1]]);
    let [a, b] = left.shift(); let out = `M${at(a)}`;
    while (left.length) { let k = 0; for (let i = 1; i < left.length; i++) if (near(left[i][0], b) < near(left[k][0], b)) k = i; out += `L${at(b)}`; [a, b] = left.splice(k, 1)[0]; }
    return `${out}Z`;
  }
  function hideLanding() { if (landEl) landEl.style.display = 'none'; }
  function startSpellMove(id, pt, e) {
    const sp = spellOf(id);
    if (!sp) return;
    selectSpell(id);
    if (sp.attachTo) return; // auras follow their token
    drag = { kind: 'spellmove', id, dx: sp.x - pt.x, dy: sp.y - pt.y, sx: e.clientX, sy: e.clientY, moved: false, key: `sp-${id}-${Date.now()}` };
  }

  // Beta 3.60: the area new strokes of a painted effect join: one of the same kind and look (the one painted last, if
  // it still fits). Another colour, strength, amount or speed starts a new area by itself ("Start a new area" is gone).
  // (YF4) and only one the new stroke starts in or within a square of: two pools painted apart stay two areas
  function areaFor(preset, lastId, pt) {
    const candidates = view.editEffects();
    const L = ui.look; const near = (a, b) => Math.abs((a ?? 1) - (b ?? 1)) < 0.005;
    const close = (f) => {
      if (!pt) return true;
      const g = (grid() && grid().size) || 1; let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
      for (const st of f.strokes || []) { if (st.cut || !st.pts) continue; const r = st.r || 0; for (let i = 0; i < st.pts.length; i += 2) { x0 = Math.min(x0, st.pts[i] - r); x1 = Math.max(x1, st.pts[i] + r); y0 = Math.min(y0, st.pts[i + 1] - r); y1 = Math.max(y1, st.pts[i + 1] + r); } }
      return x1 >= x0 && pt.x >= x0 - g && pt.x <= x1 + g && pt.y >= y0 - g && pt.y <= y1 + g;
    };
    const fits = (f) => !!f && f.kind === 'region' && f.preset === preset && !f.os && !f.sign && !f.hidden && (f.color || null) === (L.color || null) && near(f.intensity, L.intensity) && near(f.density, L.density) && near(f.speed, L.speed) && (f.variant || null) === kindNext(preset) && (preset !== 'rise' || ((f.rise || 20) === riseNext().rise && (f.face || 'cliff') === riseNext().face && ((f.face || 'cliff') === 'slope' || (f.mat || 'cliff') === riseNext().mat))); // (second-water-works: and of the same kind; 10 Dec 2026: a Rise of the same look)
    const last = fxOf(lastId);
    if (fits(last) && candidates.some((f) => f.id === last.id && close(f))) return last.id;
    const other = candidates.slice().reverse().find((f) => fits(f) && close(f));
    return other ? other.id : uid('r');
  }
  // 7 Dec 2026: a Neon sign of letters. A click with Text asks for the text and lays the sign there, flat, its letters
  // one square high; then it is picked, with its four corners to pull
  async function placeSign(pt) {
    if (view?.editPaused()) { const a = routePoint('fx.add', pt); pt = { x: a.x, y: a.y }; }
    const mapId = S.editMapId;
    const raw = (await askText('Neon sign', '', { ok: 'Place', placeholder: 'OPEN 24 HOURS' })) || '';
    const text = NeonText.clean(raw);
    const know = 'Neon signs know A-Z, 0-9 and . , ! ?'; const lost = NeonText.unknown(raw); // (audit YJ31: say which letters, not silently nothing)
    if (!text) { if (raw.trim()) toast(know, { ms: 4000 }); return; }
    if (S.editMapId !== mapId) return;
    const L = ui.look; const id = uid('r');
    const r = await cmd('fx.sign', { id, text, q: NeonText.flat(text, pt.x, pt.y, grid().size), color: L.color, intensity: L.intensity, density: L.density, speed: L.speed, variant: kindNext('neon'), ...neonLook() });
    placedToast(r && r.ok ? { ...r, selected: id } : r, 'Neon sign', lost.length ? `Neon sign placed without ${lost.join(' ')}. ${know}` : ''); // (YF5: the Text tool stays in hand; Adjust picks it, with its corners)
  }
  // (YF5) after a placement the tool stays in hand: "<Name> placed" with Undo, and Adjust, which picks the new one
  function placedToast(r, name, said) {
    if (!r || !r.ok) return;
    const id = r.selected;
    toast(said || `${name} placed`, { ms: 3000, undo: () => cmd('history.undo', { mapId: r.mapId, step: r.step }), action: id ? { label: 'Adjust', run: () => { if (fxOf(id)) selectFx(id); } } : null });
  }
  // a sign of letters in the hand: one corner (i: 0 – 3; the other three stay) or the whole sign (i: -1)
  const signDrag = (f, e, pt, i) => ({ kind: 'sign', id: f.id, i, q: f.sign.q.slice(), last: f.sign.q.slice(), p0: pt, sx: e.clientX, sy: e.clientY, moved: false, key: `sg-${f.id}-${Date.now()}` });
  function signAt(d, pt) { // its corners with the pointer here; a place the letters cannot lie in (folded, flat as a line) is not taken
    const dx = pt.x - d.p0.x; const dy = pt.y - d.p0.y;
    const q = d.q.map((v, j) => (d.i < 0 || j >> 1 === d.i ? round(v + (j % 2 ? dy : dx), 3) : v));
    if (NeonText.fits(q, grid().size)) d.last = q;
    return d.last;
  }
  function fxPointerDown(e, pt) {
    const hEl = e.target.closest('.sv-handle');
    if (hEl) {
      const f = fxOf(hEl.dataset.id);
      if (!f) return;
      if (e.shiftKey && f.preset !== 'party') { toggleFxPick(f.id); return; } // (XA7)
      if (ui.selFxs.length > 1 && startFxsMove(f.id, e, pt)) return; // (XA7: one of several picked: they move together)
      if (f.sign) { if (ui.selFx !== f.id) selectFx(f.id); drag = signDrag(f, e, pt, hEl.dataset.corner != null ? Number(hEl.dataset.corner) : -1); return; } // (7 Dec 2026: a sign of letters: a corner bends it, its marker moves it)
      selectFx(f.id);
      const p = view.fxPos(f);
      drag = { kind: 'fxmove', id: f.id, dx: p.x - pt.x, dy: p.y - pt.y, attached: !!f.attachTo, sx: e.clientX, sy: e.clientY, moved: false, key: `fx-${f.id}-${Date.now()}` };
      return;
    }
    // Beta 3.54: Light sources: a click on a light (its holder, its flame) picks it, as in Draw; a click beside a
    // picked light lets go of it and places nothing
    // Beta 3.66 (Glinn): picking is the Select tool's alone. There a click on a light's holder or flame picks it (and a
    // drag moves it), a click inside a painted area picks that (3.64), a click beside lets go; nothing is ever made
    if (ui.fxSel) {
      if (fxGroup() === 'sounds') { selectFx(null); return; } // (Map sounds: beside the markers)
      const hit = routeLight(map(), pt);
      // (XA7) Shift: one more picked (or let go), or a box on empty map; one of several picked: they move together
      if (hit && e.shiftKey) { toggleFxPick(hit.id); return; }
      if (hit && ui.selFxs.length > 1 && startFxsMove(hit.id, e, pt)) return;
      if (!hit && e.shiftKey) {
        const a2 = fxAreaAt(pt, e);
        if (a2) { toggleFxPick(a2.id); setAreaHover(null); return; }
        const pre = h('div', { class: 'rect-preview select' });
        view.marks.appendChild(pre);
        drag = { kind: 'fxbox', x0: pt.x, y0: pt.y, rect: pre, add: fxPicks() };
        updateRect(drag, pt);
        return;
      }
      if (hit) { selectFx(hit.id); const p = view.fxPos(hit); drag = { kind: 'fxmove', id: hit.id, dx: p.x - pt.x, dy: p.y - pt.y, attached: false, sx: e.clientX, sy: e.clientY, moved: false, key: `fx-${hit.id}-${Date.now()}` }; return; }
      // (7 Dec 2026) a sign of letters under the pointer: a drag moves it; a click picks as ever (on the picked one: the next under it)
      const cur = fxOf(ui.selFx);
      if (cur && cur.sign && areaTest() && NeonText.inside(cur.sign.q, pt.x, pt.y)) { drag = signDrag(cur, e, pt, -1); drag.next = true; setAreaHover(null); return; }
      const a = fxAreaAt(pt, e);
      if (a && a.id !== ui.selFx) selectFx(a.id); else if (!a) selectFx(null);
      setAreaHover(null);
      if (a && a.sign) drag = signDrag(a, e, pt, -1);
      return;
    }
    if (ui.fxMode === 'sound') placeSound(pt, e);
    else if (ui.fxMode === 'place') {
      const d = EMITTERS.find((x) => x.id === ui.emitter) || PLACE[0];
      const tok = carriable(d) && !e.altKey ? tokenUnder(e.clientX, e.clientY) : null; // (YF12: on a token, it rides along)
      placeEmitter(d, pt, tok).then((r) => placedToast(r, d.label, tok ? `${tok.name || 'The token'} carries ${d.label.toLowerCase()}` : null)); // (a flame from the hotbar still comes this way)
    } else if (ui.fxMode === 'paint') {
      if (ui.paintShape === 'text' && textTool() && !e.altKey) { placeSign(pt); return; } // (7 Dec 2026: a sign of letters)
      const k = `${S.editMapId}:${ui.region}`;
      const erase = ui.paintShape === 'erase' || e.altKey; // (Beta 3.41: Alt erases with the shape in hand)
      if (ui.paintShape === 'shape' && polyTool()) { fxPolyClick(pt, erase); return; } // (11 Dec 2026)
      if (!erase) ui.regionIds[k] = areaFor(ui.region, ui.regionIds[k], pt);
      if (ui.paintShape === 'box' || ui.paintShape === 'round') {
        const round = ui.paintShape === 'round';
        const el = elOf('region', ui.region); const tint = ui.look.color || (REGIONS.find((x) => x.id === ui.region) || {}).color || (el && (FXDATA.FAMILIES.find((x) => x.id === el.family) || {}).color) || null; // (YF14: in the effect's colour)
        const pre = h('div', { class: `rect-preview fx ${round ? 'round' : ''} ${erase ? 'erase' : ''}`, style: tint ? `--fc:${tint}` : null });
        view.marks.appendChild(pre);
        const a = { x: pt.x, y: pt.y }; // (review 14 Dec, point 5: an effect's box starts where the mouse is, not on the grid)
        drag = { kind: 'fxrect', round, erase, id: ui.regionIds[k], preset: ui.region, sid: uid('w'), x0: a.x, y0: a.y, rect: pre, sx: e.clientX, sy: e.clientY };
        updateFxRect(drag, pt, e.shiftKey);
        updateBrushCursor();
        return;
      }
      drag = { kind: 'paint', erase, n: 0, id: ui.regionIds[k], preset: ui.region, sid: uid(erase ? 'e' : 'w'), r: ui.paintIn / 2 / zoom(), buf: [pt.x, pt.y], last: pt, hold: holdsPaint(ui.region, erase) };
      updateBrushCursor();
      // The player screen keeps its last picture until the brush lifts.
      // Only cliffs need the loading indicator after release.
      drag.waitCliff = drag.hold;
      if (!drag.hold && (erase ? view.livingAreas().length : view.livingPreset(ui.region))) drag.hold = true;
      if (drag.hold) strokeTint(drag); else flushPaint();
    } else if (ui.fxMode === 'light' && ui.lightTab === 'sources') { // (Beta 3.54: the next light of the Light panel)
      const d = ltDef();
      const tok = d.group === 'plain' ? tokenUnder(e.clientX, e.clientY) : null;
      if (tok) {
        // (YE30: the old light out and the new one on are one undo step, and the toast undoes it)
        const old = tokenLight(tok.id); const said = `${tok.name} carries a ${d.label.toLowerCase()}`;
        const step = { coalesce: uid('tl'), stepLabel: said };
        (old ? cmd('fx.remove', { id: old.id, ...step }) : Promise.resolve()).then(() => placeLightAt(pt, tok, step)).then((r) => { if (r && r.ok) toast(said, { ms: 1400, undo: () => cmd('history.undo', { mapId: r.mapId, step: r.step }) }); });
      } else {
        placeLightAt(pt, null).then((r) => { if (r && r.ok) toast(r.label || `${d.label} placed`, { ms: 1400, undo: () => cmd('history.undo', { mapId: r.mapId, step: r.step }) }); });
      }
      if (!map().light.darkness && d.group === 'plain') toast('Lights show once the map is dark', { action: { label: 'Night', run: () => setMood('night') } }); // (YE27: the button darkens the map)
    }
  }

  // ---------- assets: stamp, scatter, select ----------
  function setBrush(it) {
    const tr = Trees.ofPath(it.path); // (Beta 3.21: a living tree, from the hotbar: the Living tab picks it)
    if (ui.selAssets && ui.selAssets.length) setAssetSelection([]); // (Beta 3.61: a picked asset is let go: the panel shows what is in hand)
    if (tr) { pickLiving({ v: tr.v, size: tr.size }); if (ui.tool !== 'asset') setTool('asset'); openPop('asset'); return; }
    if (ui.assetTab !== 'library') setAssetTab('library');
    const url = it.url || UI.pathToUrl(it.path);
    ui.brush = { path: it.path, name: it.name, kind: it.kind, url };
    ui.recentBrushes = [ui.brush, ...(ui.recentBrushes || []).filter((b) => b.path !== it.path)].slice(0, 8);
    // default size from the picture, assuming 256 pixels per 5 ft square (the usual for top-down assets)
    const done = (w) => { if (!ui.brush || ui.brush.path !== it.path) return; if (w) ui.assetCells = clamp(Math.round((w / 256) * 4) / 4, 0.25, 8); refreshPop(); updateAssetGhost(); }; // (audit 25 Dec 2026: another asset is in hand by now: a slow file's size came to the one picked after it)
    const tc = Trees.cells(it.path); // (Beta 3.20: a living tree: four, three or two squares for large, medium, small)
    if (tc) { ui.assetCells = tc; refreshPop(); updateAssetGhost(); } else if (it.kind === 'video') {
      const v = document.createElement('video');
      v.muted = true; v.preload = 'metadata';
      v.addEventListener('loadedmetadata', () => done(v.videoWidth), { once: true });
      v.src = url;
    } else { const img = new Image(); img.onload = () => done(img.naturalWidth); img.src = url; }
    if (ui.tool !== 'asset') setTool('asset');
    if (popId !== 'asset') openPop('asset'); else refreshPop();
  }
  // ---------- Beta 3.21: the Living tab (trees, bushes, mushrooms that come with the app) ----------
  function setAssetTab(tab) {
    ui.assetTab = tab === 'living' ? 'living' : 'library';
    try { localStorage.setItem('assetTab', ui.assetTab); } catch {}
  }
  // what is picked, made valid (a kind that exists, a size it has)
  function livingPick() {
    const L = ui.living;
    if (!Trees.variant(L.v)) L.v = Trees.DATA.order[0] || null;
    const has = L.v ? Trees.sizesOf(L.v) : [];
    if (L.size !== 'mixed' && !has.includes(L.size)) L.size = has.includes('large') ? 'large' : has[has.length - 1] || 'large';
    return L;
  }
  function pickLiving(p) {
    setAssetTab('living');
    Object.assign(ui.living, p, 'size' in p ? { scale: 1 } : {});
    rollLiving();
  }
  // the next one: its size (one of the kind's at random when mixed) and its turn (-180 … 180, made to fit the kind on placing)
  function rollLiving() {
    const L = livingPick(); const has = L.v ? Trees.sizesOf(L.v) : [];
    ui.livingNext = { v: L.v, size: L.size === 'mixed' ? has[Math.floor(Math.random() * has.length)] || 'large' : L.size, a: Math.round(Math.random() * 360 - 180) };
    return ui.livingNext;
  }
  function livingNext() {
    const L = livingPick(); const n = ui.livingNext;
    return n && n.v === L.v && (L.size === 'mixed' ? Trees.sizesOf(L.v).includes(n.size) : n.size === L.size) ? n : rollLiving();
  }
  // as a brush: what layer.add gets (the still picture's library name), how many squares, the turn it will have
  function livingBrush(n = livingNext()) {
    const v = Trees.variant(n.v);
    if (!v) return null;
    return { path: Trees.relOf(n.v, n.size), name: `${v.label} ${n.size}`, kind: 'image', url: Trees.stillUrl(n.v, n.size), tree: true,
      cells: Trees.squares(n.v, n.size) * ui.living.scale, a: n.a, rot: (n.a * Trees.turnOf(n.v)) / 180 };
  }
  // the squares of the picked size (for mixed: the middle one), for the slider and the scatter spacing
  function livingCells() {
    const L = livingPick(); if (!L.v) return 3;
    const has = Trees.sizesOf(L.v);
    const sz = L.size === 'mixed' ? (has.includes('medium') ? 'medium' : has[0]) : L.size;
    return Trees.squares(L.v, sz) * L.scale;
  }
  function livingResize(dir) {
    const L = livingPick();
    if (L.size === 'mixed') L.scale = clamp(round(L.scale + dir * 0.1, 2), 0.5, 2);
    else { const sq = Trees.squares(L.v, L.size); L.scale = clamp(Math.round(sq * L.scale * 4 + dir) / 4, 0.25, 8) / sq; }
  }
  const activeBrush = () => (ui.assetTab === 'living' ? livingBrush() : ui.brush);
  const nextLook = () => (ui.assetTab === 'living' ? { ...ui.livingLook, shadow: false, flip: false, stretch: 1 } : ui.assetLook);

  function stampAsset(pt, rotation, scale, key, b = activeBrush()) {
    if (!b) return null;
    const L = nextLook();
    const cells = b.tree ? b.cells : ui.assetCells;
    return cmd('layer.add', { path: b.path, role: 'asset', x: pt.x, y: pt.y, w: round(cells * grid().size * scale, 3), rotation: normAngle(rotation), opacity: L.opacity, dark: L.dark, contrast: L.contrast || 0, saturation: L.saturation || 0, shadow: L.shadow, flip: L.flip, stretch: L.stretch || 1, hue: L.hue || 0, coalesce: key });
  }
  function scatterAt(pt, key) {
    const R = ui.scatterIn / 2 / zoom();
    const a = Math.random() * Math.PI * 2; const d = Math.sqrt(Math.random()) * R;
    const at = { x: pt.x + Math.cos(a) * d, y: pt.y + Math.sin(a) * d };
    const vary = 1 + (Math.random() * 2 - 1) * ui.scatterVary;
    if (ui.assetTab === 'living') { const n = rollLiving(); stampAsset(at, n.a, vary, key, livingBrush(n)); rollLiving(); return; } // (always turned at random)
    const rot = ui.scatterTurn ? Math.random() * 360 : ui.assetRot;
    stampAsset(at, rot, vary, key);
  }
  // one or several selected assets (Shift + click adds one, Shift + drag selects with a box)
  function setAssetSelection(ids) {
    ui.selAssets = [...new Set(ids)];
    ui.selAsset = ui.selAssets.length ? ui.selAssets[ui.selAssets.length - 1] : null;
    view.setSelectedAssets(ui.selAssets);
    placeCard();
    updateAssetGhost();
    if (popId === 'asset') refreshPop();
  }
  function selectAsset(id) { setAssetSelection(id ? [id] : []); }
  function moveAssets(d, pt, done) {
    const dx = pt.x - d.p0.x; const dy = pt.y - d.p0.y;
    const patches = d.ids.map((id) => ({ id, x: round(d.from[id].x + dx, 4), y: round(d.from[id].y + dy, 4) }));
    if (done) {
      pending.delete(d.key);
      if (patches.length === 1) cmd('layer.update', { ...patches[0], coalesce: d.key }); else cmd('layer.many', { patches, coalesce: d.key });
    } else if (patches.length === 1) send(d.key, 'layer.update', patches[0]);
    else send(d.key, 'layer.many', { patches });
  }
  // Beta 3.10: the frame round a picked asset. A side makes it flat or long (the opposite side stays where it is), a
  // corner sizes it (the opposite corner stays, its shape too), the knob turns it (Shift: in steps of 15°).
  const GRIPS = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0], ne: [1, -1], nw: [-1, -1], se: [1, 1], sw: [-1, 1] };
  const STRETCH = [0.05, 20];
  function gripStart(e, pt, gripEl) {
    const frame = gripEl.closest('.sv-gizmo');
    const b = frame && view.assetBox(frame.dataset.id);
    if (!b) return false;
    const g = gripEl.dataset.grip;
    const th = (b.rot * Math.PI) / 180; const ux = { x: Math.cos(th), y: Math.sin(th) }; const uy = { x: -ux.y, y: ux.x };
    const d = { kind: 'assetgrip', id: b.id, g, b, ux, uy, el: gripEl, moved: false, sx: e.clientX, sy: e.clientY, key: `ag-${b.id}-${Date.now()}`, patch: null };
    if (g === 'turn') d.a0 = b.rot - (Math.atan2(pt.y - b.y, pt.x - b.x) * 180) / Math.PI;
    else { const [sx, sy] = GRIPS[g]; const q = { x: (pt.x - b.x) * ux.x + (pt.y - b.y) * ux.y, y: (pt.x - b.x) * uy.x + (pt.y - b.y) * uy.y }; d.off = { x: q.x - (sx * b.w) / 2, y: q.y - (sy * b.h) / 2 }; }
    gripEl.classList.add('on');
    drag = d;
    return true;
  }
  function gripPatch(d, pt, e) {
    const b = d.b;
    if (d.g === 'turn') {
      let a = d.a0 + (Math.atan2(pt.y - b.y, pt.x - b.x) * 180) / Math.PI;
      a = normAngle(e.shiftKey ? Math.round(a / 15) * 15 : Math.round(a));
      showReadout(e, a);
      return { id: b.id, rotation: a };
    }
    const [sx, sy] = GRIPS[d.g];
    const q = { x: (pt.x - b.x) * d.ux.x + (pt.y - b.y) * d.ux.y - d.off.x, y: (pt.x - b.x) * d.uy.x + (pt.y - b.y) * d.uy.y - d.off.y };
    const aspect = b.own / b.w; // the picture's own height for a width of one
    let w = b.w; let hgt = b.h; let cx = 0; let cy = 0; // the new size, and how far its centre moves along its own axes
    if (sx && sy) { // a corner: the same shape, bigger or smaller, the opposite corner stays
      const D = { x: sx * b.w, y: sy * b.h };
      const k = Math.max(0.05 / Math.min(b.w, b.h), ((q.x + D.x / 2) * D.x + (q.y + D.y / 2) * D.y) / (D.x * D.x + D.y * D.y));
      w = b.w * k; hgt = b.h * k; cx = (D.x * (k - 1)) / 2; cy = (D.y * (k - 1)) / 2;
    } else if (sx) { // the left or right side: longer or shorter along its own width, as tall as it was
      w = clamp(sx * q.x + b.w / 2, Math.max(0.05, b.h / (aspect * STRETCH[1])), b.h / (aspect * STRETCH[0]));
      cx = (sx * (w - b.w)) / 2;
    } else { // the top or bottom side: taller or flatter
      hgt = clamp(sy * q.y + b.h / 2, Math.max(0.05, b.own * STRETCH[0]), b.own * STRETCH[1]);
      cy = (sy * (hgt - b.h)) / 2;
    }
    return { id: b.id, x: round(b.x + d.ux.x * cx + d.uy.x * cy, 4), y: round(b.y + d.ux.y * cx + d.uy.y * cy, 4), w: round(w, 3), stretch: round(hgt / (w * aspect), 3) };
  }
  function gripMove(d, pt, e, done) {
    if (!d.moved && !done && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 3) d.moved = true;
    if (d.moved) d.patch = gripPatch(d, pt, e);
    if (done) {
      d.el.classList.remove('on');
      pending.delete(d.key);
      if (d.patch) cmd('layer.update', { ...d.patch, coalesce: d.key });
    } else if (d.patch) send(d.key, 'layer.update', d.patch);
  }
  function assetPointerDown(e, pt) {
    const gripEl = e.target.closest('.sv-grip');
    if (gripEl && gripStart(e, pt, gripEl)) return;
    // (UI audit VK11: the asset under the pointer as the page sees it, also when a token lies on it: the ghost hid as
    // if a click would pick it, and the click stamped a copy)
    const el = e.target.closest('.sv-asset') || assetElAt(e.clientX, e.clientY);
    if (el) {
      const a = layer(el.dataset.id);
      if (!a) return;
      view.routePick = { id: a.id, ...pt }; view.renderGizmo();
      if (e.shiftKey) { setAssetSelection(ui.selAssets.includes(a.id) ? ui.selAssets.filter((x) => x !== a.id) : [...ui.selAssets, a.id]); return; }
      if (!ui.selAssets.includes(a.id)) selectAsset(a.id);
      const ids = ui.selAssets.slice();
      const from = Object.fromEntries(ids.map((id) => { const l = layer(id); return [id, shownAt(l)]; })); // (audit TRAVEL-7: from where it shows)
      drag = { kind: 'assetmove', ids, from, p0: pt, sx: e.clientX, sy: e.clientY, moved: false, key: `as-${a.id}-${Date.now()}` };
      return;
    }
    if (e.shiftKey) {
      const pre = h('div', { class: 'rect-preview select' });
      view.marks.appendChild(pre);
      drag = { kind: 'assetbox', x0: pt.x, y0: pt.y, rect: pre, add: ui.selAssets.slice() };
      updateRect(drag, pt);
      return;
    }
    if (ui.selAssets.length) { selectAsset(null); return; }
    if (ui.assetTab === 'living' && ui.assetMode === 'stamp') { const b = livingBrush(); if (b) { stampAsset(pt, b.a, 1, `stamp-${Date.now()}`, b); rollLiving(); updateAssetGhost(); } return; }
    if (ui.assetTab === 'library' && !ui.brush) { toast('Pick an asset in the library first.'); Drawer.open({ cat: 'assets', purpose: 'brush', back: { pop: 'asset', tool: 'asset' } }); return; }
    if (ui.assetMode === 'stamp') { stampAsset(pt, ui.assetRot, 1, `stamp-${Date.now()}`); return; }
    const key = `scatter-${Date.now()}`;
    drag = { kind: 'scatter', key, last: pt, acc: 0 };
    scatterAt(pt, key);
  }
  // 2.6: what a click (or a drop) will place: the picture itself, a video playing (Second Builder: no longer half see-through)
  let ghost = null; // { el, url, kind, w0: its own width in pixels, bad }
  let dropGhost = null; // a library picture dragged over the map (ui.js DragPic): { asset, x, y } (the mouse)
  function ghostMedia(url, kind) {
    if (ghost && ghost.url === url) return ghost;
    freeGhost();
    const video = kind === 'video';
    const el = document.createElement(video ? 'video' : 'img');
    el.className = 'asset-ghost';
    const g = { el, url, kind, w0: 0, bad: false };
    if (video) {
      Object.assign(el, { muted: true, loop: true, playsInline: true, disablePictureInPicture: true, preload: 'auto' });
      el.addEventListener('loadedmetadata', () => { g.w0 = el.videoWidth; if (ghost === g) updateAssetGhost(); }, { once: true });
    } else {
      el.alt = '';
      el.draggable = false;
      el.addEventListener('load', () => { g.w0 = el.naturalWidth; if (ghost === g) updateAssetGhost(); }, { once: true });
    }
    el.addEventListener('error', () => { g.bad = true; if (ghost === g) updateAssetGhost(); }, { once: true });
    el.src = url;
    ghost = g;
    return g;
  }
  function freeGhost() {
    if (!ghost) return;
    const { el, kind } = ghost;
    ghost = null;
    el.remove();
    if (kind === 'video') { try { el.pause(); el.removeAttribute('src'); el.load(); } catch {} }
  }
  function hideGhost() {
    if (!ghost) return;
    ghost.el.style.display = 'none';
    if (ghost.kind === 'video' && !ghost.el.paused) ghost.el.pause();
  }
  function showGhost(g, css) {
    if (g.el.parentNode !== view.marks) view.marks.appendChild(g.el);
    Object.assign(g.el.style, { display: '', ...css });
    if (g.kind === 'video' && g.el.paused) g.el.play().catch(() => {});
  }
  function updateAssetGhost() {
    if (!view) return;
    if (dropGhost) { placeDropGhost(); return; }
    // (Speed 8, WH3: with another tool in hand there is no ghost to show. It asked the page what lies under the pointer
    // first, on every move of the view and of a drag, and then found the tool was not Assets)
    if (ui.tool !== 'asset') { hideGhost(); return; }
    const hovering = lastPointer && !!assetElAt(lastPointer.x, lastPointer.y);
    const b = ui.tool === 'asset' ? activeBrush() : null;
    const show = b && ui.assetMode === 'stamp' && lastPointer && S && S.map && !ui.selAsset && !hovering && !(drag && drag.kind === 'assetmove');
    if (!show) { hideGhost(); return; }
    const g = ghostMedia(b.url, b.kind);
    if (g.bad) { hideGhost(); return; }
    const p = view.toTable(lastPointer.x, lastPointer.y);
    const w = (b.tree ? b.cells : ui.assetCells) * grid().size * zoom() * view.ppi;
    const L = nextLook(); // (a living tree keeps its shape)
    g.el.classList.remove('is-token');
    showGhost(g, {
      left: `${p.x * view.ppi}px`, top: `${p.y * view.ppi}px`, width: `${w}px`, height: 'auto', opacity: String(L.opacity ?? 1), // (Second Builder: as it will lie, not half see-through)
      transform: `translate(-50%, -50%) rotate(${b.tree ? b.rot : ui.assetRot}deg) scale(${L.flip ? -1 : 1}, ${L.stretch || 1})`, filter: `${L.hue ? `hue-rotate(${L.hue}deg) ` : ''}${L.saturation ? `saturate(${1 + L.saturation}) ` : ''}${L.contrast ? `contrast(${1 + L.contrast}) ` : ''}${L.dark > 0 ? `brightness(${1 - L.dark})` : L.dark < 0 ? `invert(1) brightness(${1 + L.dark}) invert(1)` : ''}`,
    });
  }
  // the size a drop gives it (placeAsset: 256 pixels a square), a token on the square it snaps to (dropAsset)
  function placeDropGhost() {
    const { asset: a, x, y } = dropGhost;
    if (!S || !S.map) { hideGhost(); return; }
    const g = ghostMedia(a.url || UI.pathToUrl(a.path), a.kind);
    const cell = grid().size * zoom() * view.ppi;
    if (a.role === 'token') {
      const m = view.toMap(x, y);
      const as = onHexes() ? Tools.tokenProps({ x: m.x, y: m.y }, a.path) : null; const side = as ? cell * Geom.tokenSpan(grid(), as.size) : cell; // (4.1: on hexes as big as it will be, on its own place)
      const sp = as || Geom.snap(grid(), m.x, m.y, 1);
      const t = view.mapToTable(sp.x, sp.y);
      g.el.classList.add('is-token');
      showGhost(g, { left: `${t.x * view.ppi}px`, top: `${t.y * view.ppi}px`, width: `${side}px`, height: `${side}px`, opacity: '0.5', transform: 'translate(-50%, -50%)', filter: '' });
      return;
    }
    if (!g.w0 && !g.bad) { hideGhost(); return; } // its size is known once it has loaded
    const p = view.toTable(x, y);
    const w = (Trees.cells(a.path) || clamp((g.w0 || 512) / 256, 0.25, 8)) * cell;
    g.el.classList.remove('is-token');
    showGhost(g, { left: `${p.x * view.ppi}px`, top: `${p.y * view.ppi}px`, width: `${w}px`, height: 'auto', opacity: '1', transform: 'translate(-50%, -50%)', filter: '' }); // (Second Builder: an asset as it will lie)
  }
  function opacityRange(list) {
    const input = h('input', { type: 'range', min: 0.1, max: 1, step: 0.05, value: list[0].opacity ?? 1, 'aria-label': 'Opacity' });
    input.addEventListener('input', () => {
      const v = Number(input.value);
      if (list.length === 1) send(`op-${list[0].id}`, 'layer.update', { id: list[0].id, opacity: v });
      else send('op-many', 'layer.many', { patches: list.map((a) => ({ id: a.id, opacity: v })) });
    });
    return h('label', { class: 'card-range', 'data-tip': 'Opacity' }, iconEl('circle-half-2'), input);
  }
  function lockAssets(list) {
    if (!list.length) return;
    const done = list.length === 1 ? cmd('layer.update', { id: list[0].id, locked: true }) : cmd('layer.many', { patches: list.map((a) => ({ id: a.id, locked: true })) }); // (audit 25 Dec 2026: the message comes with the answer, so its Undo knows its own step)
    setAssetSelection([]);
    const mapId = S.editMapId;
    done.then((r) => { if (r && r.ok) toast(`${list.length === 1 ? list[0].name : `${list.length} assets`} locked. Unlock in the Assets panel or in Layers.`, { undo: () => cmd('history.undo', { mapId, step: r.step }), ms: 6000 }); });
  }
  // Prototype 23: where an asset lies: under the effects (the ground), in front of them (Prototype 18), above the tokens
  const ASSET_LEVELS = [
    { id: 'under', label: 'Under the effects', icon: 'stack-2', tip: 'Mist and smoke drift over it (the ground, rugs, furniture)', patch: { front: false, over: false } },
    { id: 'front', label: 'In front of the effects', icon: 'stack-front', tip: 'Mist and smoke stay under it; tokens stand on top', patch: { front: true, over: false } },
    { id: 'over', label: 'Above the tokens', icon: 'trees', tip: 'Tree tops, roofs, bridges. It opens where a token stands under it, on the table and on your screen', patch: { over: true, front: false } },
  ];
  const levelOf = (a) => (a.over ? 'over' : a.front ? 'front' : 'under');
  function levelMenu(e, items) {
    const cur = items.length === 1 ? levelOf(items[0]) : null;
    const x = e.currentTarget ? e.currentTarget.getBoundingClientRect().left : e.clientX;
    const y = e.currentTarget ? e.currentTarget.getBoundingClientRect().bottom + 6 : e.clientY;
    openMenu(x, y, [{ header: items.length === 1 ? 'Level' : `Level of ${items.length} assets` },
      ...ASSET_LEVELS.map((L) => ({ icon: L.icon, checked: cur === L.id, label: L.label, tip: L.tip,
        action: () => (items.length === 1 ? cmd('layer.update', { id: items[0].id, ...L.patch, stepLabel: L.label }) : cmd('layer.many', { patches: items.map((a) => ({ id: a.id, ...L.patch })), stepLabel: L.label })) }))]);
  }
  function assetCard(a) {
    return [
      h('span', { class: 'card-title ellipsis', 'data-tip': a.name }, iconEl('trees'), a.name),
      ib('minus', 'Smaller', () => cmd('layer.update', { id: a.id, w: round(a.w / ASSET_STEP, 3) }), { key: '[' }),
      ib('plus', 'Bigger', () => cmd('layer.update', { id: a.id, w: round(a.w * ASSET_STEP, 3) }), { key: ']' }),
      cardSep(),
      ib('rotate-clockwise', 'Turn 15° (or Ctrl + wheel)', () => cmd('layer.update', { id: a.id, rotation: normAngle((a.rotation || 0) + 15) })),
      a.tree ? ib('arrows-shuffle', 'Another look: a different tree of this kind', () => cmd('layer.reroll', { id: a.id })) // (Beta 3.20: a living tree)
        : ib('flip-vertical', 'Mirror', () => cmd('layer.update', { id: a.id, flip: !a.flip }), { on: a.flip }),
      a.stretch ? ib('restore', 'Back to its own shape (it was made flat or long)', () => cmd('layer.update', { id: a.id, stretch: 1, stepLabel: 'Own shape' })) : null, // Beta 3.10
      a.tree ? null : ib('shadow', a.shadow ? 'Casts a shadow. Click to remove it' : 'Cast a shadow', () => cmd('layer.update', { id: a.id, shadow: !a.shadow }), { on: a.shadow }),
      // 4.8: an animated asset: its frames prepared (light to play), or the video itself (sharp at any size, heavier)
      a.kind === 'video' ? ib('movie', a.asVideo ? 'Plays as a video (sharp, heavier). Click for prepared frames again' : 'Play as a video: sharper for big animations, but heavier', () => setAsVideo(a, !a.asVideo), { on: !!a.asVideo }) : null,
      opacityRange([a]),
      cardSep(),
      ib('copy', 'Duplicate', async () => { const r = await cmd('layer.duplicate', { id: a.id, dx: grid().size, dy: 0 }); if (r.selected) selectAsset(r.selected); }),
      ib('arrow-bar-to-down', 'Send to the back', () => cmd('layer.order', { id: a.id, to: 'back' })),
      ib('stack-front', `${ASSET_LEVELS.find((x) => x.id === levelOf(a)).label}. Click to change`, (e) => levelMenu(e, [a]), { on: levelOf(a) !== 'under' }), // Prototype 18 / 23
      ib('lock', 'Lock it in place (clicks go through it)', () => lockAssets([a])),
      ib(a.hidden ? 'eye-off' : 'eye', a.hidden ? 'Show to players' : 'Hide from players', () => cmd('layer.update', { id: a.id, hidden: !a.hidden }), { on: a.hidden, key: 'H', tip: a.hidden ? 'Hidden' : 'Seen' }),
      ib('trash', 'Remove', () => undoable('layer.remove', { id: a.id }), { danger: true, key: 'Del' }),
    ].filter(Boolean);
  }
  function assetsCard(items) {
    const many = (patch) => cmd('layer.many', { patches: items.map((a) => ({ id: a.id, ...(typeof patch === 'function' ? patch(a) : patch) })) });
    const hidden = items.every((a) => a.hidden);
    return [
      h('span', { class: 'card-title' }, iconEl('trees'), `${items.length} assets`),
      ib('minus', 'Smaller', () => many((a) => ({ w: round(a.w / ASSET_STEP, 3) })), { key: '[' }),
      ib('plus', 'Bigger', () => many((a) => ({ w: round(a.w * ASSET_STEP, 3) })), { key: ']' }),
      cardSep(),
      ib('rotate-clockwise', 'Turn each 15° (or Ctrl + wheel)', () => many((a) => ({ rotation: normAngle((a.rotation || 0) + 15) }))),
      ib('flip-vertical', 'Mirror', () => many((a) => ({ flip: !a.flip }))),
      ib('shadow', 'Shadows on or off', () => many({ shadow: !items.every((a) => a.shadow) }), { on: items.every((a) => a.shadow) }),
      items.some((a) => a.tree) ? ib('arrows-shuffle', 'Another look for the living trees', () => cmd('layer.reroll', { ids: items.filter((a) => a.tree).map((a) => a.id) })) : null,
      ib('stack-front', 'Level: under the effects, in front of them, or above the tokens', (e) => levelMenu(e, items), { on: items.every((a) => levelOf(a) !== 'under') }), // Prototype 18 / 23
      opacityRange(items),
      cardSep(),
      ib('lock', 'Lock them in place', () => lockAssets(items)),
      ib(hidden ? 'eye-off' : 'eye', hidden ? 'Show to players' : 'Hide from players', () => many({ hidden: !hidden }), { on: hidden, key: 'H', tip: hidden ? 'Hidden' : 'Seen' }),
      ib('trash', 'Remove', () => { undoable('layer.removeMany', { ids: items.map((a) => a.id) }); setAssetSelection([]); }, { danger: true, key: 'Del' }),
    ].filter(Boolean);
  }
  // the look of the selected assets, or of the next one you stamp
  // Keep old darkening values. The slider reads positive towards white.
  const assetBrightness = { label: 'Brightness', def: 0, min: -1, max: 1, step: 0.01, fmt: (v) => (v > 0 ? '+' : '') + Math.round(v * 100) + '%' };
  const assetContrast = { ...assetBrightness, label: 'Contrast' };
  const assetSaturation = { ...assetBrightness, label: 'Saturation' };
  function resetAssetLook() {
    const neutral = { opacity: 1, dark: 0, contrast: 0, saturation: 0, hue: 0 };
    const shape = { stretch: 1, flip: false, shadow: false };
    const selected = ui.selAssets.map(layer).filter(Boolean);
    if (selected.length) {
      const patches = selected.map((a) => ({ id: a.id, ...neutral, ...(!a.tree ? shape : {}), rotation: 0 }));
      cmd('layer.many', { patches, stepLabel: 'Reset look' });
    } else {
      if (ui.assetTab === 'living') Object.assign(ui.livingLook, neutral);
      else { Object.assign(ui.assetLook, neutral, shape); ui.assetRot = 0; }
      refreshPop();
      updateAssetGhost();
    }
  }
  const resetAssetButton = () => btn('Reset look', 'rotate', resetAssetLook, { kind: 'small ghost as-reset', tip: 'Look and turn as they were; size and place stay' });
  function assetLookSection(o = {}) {
    const sel = () => ui.selAssets.map(layer).filter(Boolean);
    const head = h('div', { class: 'look-head', hidden: o.head === false });
    bind(() => {
      const list = sel();
      const sig = list.map((a) => a.id).join();
      if (head.dataset.sig === sig && head.childNodes.length) return;
      head.dataset.sig = sig;
      head.innerHTML = '';
      head.append(...[h('span', { class: 'grow' }, list.length ? (list.length === 1 ? UI.wrapName(list[0].name, '', 'b') : h('b', {}, `${list.length} selected`)) : 'Look of the next one you place'),
        list.length ? h('button', { class: 'btn ghost small', onclick: () => setAssetSelection([]) }, iconEl('x'), 'Done') : null].filter(Boolean));
    });
    const next = () => (ui.assetTab === 'living' ? ui.livingLook : ui.assetLook); // (Beta 3.21: each tab its own)
    const get = (k, d) => { const list = sel(); return list.length ? (list[0][k] ?? d) : (next()[k] ?? d); };
    const set = (k, v, key) => {
      const list = sel();
      if (!list.length) { next()[k] = v; updateAssetGhost(); refreshPop(); return; }
      const patches = list.map((a) => ({ id: a.id, [k]: v }));
      if (key) send(key, 'layer.many', { patches }); else cmd('layer.many', { patches });
    };
    const lockBox = h('div', {}, toggle({ label: 'Locked (clicks go through it)', get: () => false, set: (v) => { if (v) lockAssets(sel()); } }));
    const turn = slider({ label: 'Turn', def: 0, min: -180, max: 180, step: 5,
      get: () => { const list = sel(); return list.length ? (list[0].rotation || 0) : ui.assetRot; },
      set: (v, k) => { const list = sel(); if (list.length) send(k, 'layer.many', { patches: list.map((a) => ({ id: a.id, rotation: v })) }); else { ui.assetRot = v; updateAssetGhost(); refreshPop(); } }, fmt: (v) => `${v}°` });
    bind(() => { turn.hidden = !sel().length && ui.assetTab === 'living'; });
    bind(() => { lockBox.hidden = !sel().length; });
    // Beta 3.10: flat or long (also for several at once, and for the next one placed). The slider runs evenly from a
    // quarter to four times the picture's own height, with 100 % in the middle; the frame's sides go further.
    // (Beta 3.20: not for living trees: they keep their shape, are never mirrored and bring their own shadows)
    const shape = h('div', { class: 'stack' },
      slider({ label: 'Height', def: 0, min: -2, max: 2, step: 0.05, get: () => round(Math.log2(clamp(get('stretch', 1) || 1, 0.25, 4)), 2),
        set: (u, k) => set('stretch', Math.abs(u) < 0.04 ? 1 : round(2 ** u, 3), k), fmt: (u) => pct(Math.abs(u) < 0.04 ? 1 : 2 ** u),
        typed: { show: (u) => Math.round((Math.abs(u) < 0.04 ? 1 : 2 ** u) * 100), take: (n) => Math.log2(clamp(n, 25, 400) / 100) } }), // (GM8: typed as the percent it shows)
      toggle({ label: 'Shadow', get: () => get('shadow', false), set: (v) => set('shadow', v) }),
      toggle({ label: 'Mirror', get: () => get('flip', false), set: (v) => set('flip', v) }));
    bind(() => { const list = sel(); shape.hidden = list.length ? list.every((a) => a.tree) : ui.assetTab === 'living'; });
    // Beta 3.21: a selected living tree: another look right here; the next one placed turns at random (no Turn for it)
    const another = row(btn('Another look', 'arrows-shuffle', () => { const ids = sel().filter((a) => a.tree).map((a) => a.id); if (ids.length) cmd('layer.reroll', { ids }); }, { tip: 'A different tree of the same kind' }));
    bind(() => { another.hidden = !sel().some((a) => a.tree); });
    return h('div', { class: `stack ${o.head === false ? 'as-look' : 'look'}` }, head, another,
      slider({ label: 'Opacity', def: 1, min: 0.1, max: 1, step: 0.05, get: () => get('opacity', 1), set: (v, k) => set('opacity', v, k), fmt: pct }),
      slider({ ...assetBrightness, get: () => -get('dark', 0), set: (v, k) => set('dark', -v, k) }),
      slider({ ...assetContrast, get: () => get('contrast', 0), set: (v, k) => set('contrast', v, k) }),
      slider({ ...assetSaturation, get: () => get('saturation', 0), set: (v, k) => set('saturation', v, k) }),
      // Beta 3.10: its colours turned round the colour wheel (a red banner made blue, green leaves made autumn)
      slider({ label: 'Hue', def: 0, min: -180, max: 180, step: 5, get: () => get('hue', 0) || 0, set: (v, k) => set('hue', v, k), fmt: (v) => (v ? `${v > 0 ? '+' : ''}${v}°` : 'Off') }),
      turn,
      shape,
      lockBox);
  }
  // (review 14 Dec 2026, point 17, Glinn: "make a button somewhere that just says 'Special effects', and inside the
  // special effects, we have motion, we have the settings for the motion") the picked assets' one row for it, a fold
  // whose card stands beside the panel. Motion: None or Bob, and Bob's Strength. Not for living trees (they are drawn
  // another way and move in the wind already): the row goes when only trees are picked, and they are left out of it.
  function assetSpecial(sel) {
    const own = () => sel().filter((a) => !a.tree);
    const patch = (q) => own().map((a) => ({ id: a.id, ...q }));
    const motion = seg({ label: 'Motion', cls: 'as-motion', options: [
      { value: 'none', label: 'None', tip: 'It stands still' },
      { value: 'bob', label: 'Bob', tip: 'A gentle rock and drift, as a boat on the water' }],
    get: () => { const l = own(); return l.length && l.every((a) => a.motion === 'bob') ? 'bob' : 'none'; },
    set: (v) => { const ps = patch({ motion: v === 'bob' ? 'bob' : null }); if (ps.length) cmd('layer.many', { patches: ps, stepLabel: v === 'bob' ? 'Bob' : 'Motion off' }); } });
    const strength = slider({ label: 'Strength', def: 0.5, min: 0.1, max: 1, step: 0.05,
      get: () => { const a = own()[0]; const k = a ? Number(a.motionK) : NaN; return Number.isFinite(k) ? k : 0.5; },
      set: (v, k) => { const ps = patch({ motionK: v }); if (ps.length) send(k, 'layer.many', { patches: ps }); }, fmt: pct });
    bind(() => { strength.hidden = !own().some((a) => a.motion === 'bob'); });
    const fxRow = popFold('asFx', 'Special effects', motion, strength);
    const card = foldNow && foldNow.row === fxRow ? foldNow.card : null;
    bind(() => { const no = !own().length; fxRow.hidden = no; if (card) card.hidden = no; });
    return fxRow;
  }
  function setAsVideo(a, on) {
    cmd('layer.update', { id: a.id, asVideo: !!on });
    toast(on ? `${a.name} plays as a video: sharp, but heavier to play` : `${a.name} uses prepared frames again`, { ms: 2600 });
  }
  function assetRadial(a, x, y) {
    selectAsset(a.id);
    Radial.open(x, y, [ // (wheel overhaul: the five most used first; size, mirror, order and video under More …)
      { icon: 'copy', label: 'Duplicate', run: () => cmd('layer.duplicate', { id: a.id, dx: grid().size, dy: 0 }) },
      { icon: 'rotate-clockwise', label: 'Turn 45°', run: () => cmd('layer.update', { id: a.id, rotation: normAngle((a.rotation || 0) + 45) }) },
      { icon: a.hidden ? 'eye' : 'eye-off', label: a.hidden ? 'Unhide' : 'Hide', run: () => cmd('layer.update', { id: a.id, hidden: !a.hidden }) },
      { icon: 'stack-front', label: 'Level …', run: () => levelMenu({ clientX: x, clientY: y }, [a]) }, // Prototype 18 / 23
      { icon: 'trash', label: 'Remove', danger: true, run: () => undoable('layer.remove', { id: a.id }) },
      { icon: 'plus', label: 'Bigger', run: () => cmd('layer.update', { id: a.id, w: round(a.w * ASSET_STEP, 3) }) }, // (YD28: the card's and the keys' step)
      { icon: 'minus', label: 'Smaller', run: () => cmd('layer.update', { id: a.id, w: round(a.w / ASSET_STEP, 3) }) },
      a.tree ? { icon: 'arrows-shuffle', label: 'Another look', run: () => cmd('layer.reroll', { id: a.id }) } : { icon: 'flip-vertical', label: 'Mirror', run: () => cmd('layer.update', { id: a.id, flip: !a.flip }) },
      { icon: 'arrow-bar-to-down', label: 'To back', run: () => cmd('layer.order', { id: a.id, to: 'back' }) },
      (a.goes || travelOf()) ? { icon: 'sailboat', label: a.goes ? 'Not a travel asset' : 'Travel asset', hint: a.goes ? 'In Travel' : 'A boat or cart: it goes with the map', run: () => travelGoes(a, !a.goes) } : null, // (audit MENU-20: only on a map that travels) // (16 Dec 2026, travel maps; 17 Dec: Travel asset, one with Goes with the map)
      a.kind === 'video' ? { icon: 'movie', label: a.asVideo ? 'Prepared frames' : 'Sharp video', run: () => setAsVideo(a, !a.asVideo) } : null, // 4.8
    ].filter(Boolean), a.name);
  }
  // (Beta 3.61) Library and Living stand at the side as groups, Stamp and Scatter beside them. A banner shows the asset
  // in hand; the look of the next one is a card beside the panel. A picked asset turns the panel into its card.
  let assetSides = null;
  // (H6) the library's own assets, for the Assets panel with nothing in hand (not the living trees: their own tab)
  let assetLib = null; let assetLibAt = 0;
  function loadAssetLib() {
    if (Date.now() - assetLibAt < 30000) return;
    assetLibAt = Date.now();
    ts.library('list').then((l) => { assetLib = (l || []).filter((x) => x.cat === 'assets' && !x.tree); if (popId === 'asset') refreshPop(); }).catch(() => {});
  }
  // (22 Dec 2026, the compact panel from the Lab, Glinn's pick) the open card slides out of the panel's edge, below its tabs
  function dockAssetCard() {
    if (!foldNow || foldNow.taken) return;
    foldNow.card.classList.add('docked', 'pop-dock');
    foldNow.card.firstElementChild.classList.add('docked');
  }
  // the picture at the top shows the asset as it will lie on the map: turn, size, colours, shadow, Bob.
  // `selected`: the picked ones (their card); without it the next one placed
  function watchAssetBanner(ban, selected) {
    ban.classList.add('as-large');
    let lastPic; let lastSig;
    function paint() {
      const picked = selected && selected()[0];
      const tree = selected ? !!(picked && picked.tree) : ui.assetTab === 'living';
      const pic = ban.querySelector('img');
      if (!pic || (selected && !picked)) return;
      const look = picked || nextLook();
      const cells = picked ? picked.w / grid().size : tree ? livingCells() : ui.assetCells;
      const angle = (picked ? picked.rotation : tree ? (ui.livingNext?.a || 0) * Trees.turnOf(livingPick().v) / 180 : ui.assetRot) || 0;
      const ratio = (pic.naturalHeight && pic.naturalWidth ? pic.naturalHeight / pic.naturalWidth : 1) * (look.stretch || 1);
      const sig = [angle, cells, ratio, look.flip, look.hue, look.saturation, look.contrast, look.dark, look.opacity, look.shadow, picked?.motion, picked?.motionK].join('/');
      if (pic === lastPic && sig === lastSig) return;
      if (pic !== lastPic) { lastPic = pic; if (!pic.complete) pic.addEventListener('load', paint, { once: true }); }
      lastSig = sig;
      const rad = angle * Math.PI / 180; const c = Math.abs(Math.cos(rad)); const s = Math.abs(Math.sin(rad));
      const fit = tree ? 146 : Math.min(238 / (c + ratio * s), 140 / (s + ratio * c)); // (turned, it still fits the banner)
      const w = fit * clamp(0.67 + 0.11 * Math.log2(Math.max(0.25, cells)), 0.32, 1); // (bigger on the map, bigger here, gently)
      const fx = [];
      if (look.hue) fx.push(`hue-rotate(${look.hue}deg)`);
      if (look.saturation) fx.push(`saturate(${1 + look.saturation})`);
      if (look.contrast) fx.push(`contrast(${1 + look.contrast})`);
      if (look.dark > 0) fx.push(`brightness(${1 - look.dark})`);
      if (look.dark < 0) fx.push(`invert(1) brightness(${1 + look.dark}) invert(1)`); // (towards white)
      if (look.shadow) fx.push('drop-shadow(5px 8px 6px #000b)');
      Object.assign(pic.style, { width: `${w}px`, height: `${w * ratio}px`, opacity: look.opacity ?? 1, filter: fx.join(' ') || 'none',
        transform: `translate(-50%, -50%) rotate(${angle}deg) scaleX(${look.flip ? -1 : 1})` });
      pic.classList.toggle('as-bob', picked?.motion === 'bob');
      pic.style.setProperty('--rock', `${(picked?.motionK ?? 0.5) * 7}deg`);
    }
    bind(paint);
  }
  // the panel with nothing picked: the banner, what to place, its size, Scatter's own sliders, and Look as a card at the side
  function assetBody(ban, gallery, size, scatter, unlock) {
    const look = popFold('asLook', 'Look', assetLookSection({ head: false }));
    if (foldNow && foldNow.key === 'asLook') { const head = foldNow.card.querySelector('.os-fly-head'); head.insertBefore(resetAssetButton(), head.lastElementChild); }
    dockAssetCard();
    watchAssetBanner(ban);
    return h('div', { class: 'stack asset-pop as-compact' }, ban, gallery, h('div', { class: 'stack as-size' }, ...size), scatter, look, unlock);
  }
  function buildAssetPop(o = {}) {
    const sel = () => ui.selAssets.map(layer).filter(Boolean);
    const picked = sel().length > 0;
    if (foldKey() && foldKey() !== (picked ? 'asFx' : 'asLook')) ui.folds.asset = null; // (the other state's card does not stand here)
    const live = ui.assetTab === 'living';
    const sq = (v) => `${v} ${v === 1 ? 'square' : 'squares'}`;
    // (picked or let go while the panel stands: made again)
    bind(() => { if ((sel().length > 0) !== picked && popId === 'asset') setTimeout(() => { if (popId === 'asset' && (sel().length > 0) !== picked) openPop('asset'); }, 0); });
    const groups = sideTabs([
      { value: 'library', label: 'Library', icon: 'photo', tip: 'Your own pictures and animations' },
      { value: 'living', label: 'Living', icon: 'plant', tip: 'Trees, bushes and mushrooms that move in the wind' }],
    () => (picked ? '' : ui.assetTab), (v) => { if (picked) setAssetSelection([]); setAssetTab(v); if (v === 'living') rollLiving(); openPop('asset'); updateBrushCursor(); updateAssetGhost(); }, { groups: true, cls: 'pop-groups as-groups', again: o.again, label: 'Assets' });
    const tools = picked ? null : sideTabs([
      { value: 'stamp', label: 'Stamp', icon: 'pointer', tip: 'One per click' },
      { value: 'scatter', label: 'Scatter', icon: 'spray', tip: 'Drag to paint many, turned and sized at random' }],
    () => ui.assetMode, (v) => { ui.assetMode = v; refreshPop(); updateBrushCursor(); updateAssetGhost(); }, { second: true, cls: 'pop-tools2 as-tools', again: o.again, label: 'How' });
    assetSides = { els: [groups, tools] };
    const cap = h('div', { class: 'cap' });
    const ban = h('div', { class: 'os-prev pop-ban fit as-ban', dataset: { flash: 'brush' } });
    const unlock = h('div', { class: 'ctl-row' });
    bind(() => {
      const locked = map().layers.filter((l) => l.role === 'asset' && l.locked);
      if (unlock.dataset.n === String(locked.length)) return;
      unlock.dataset.n = String(locked.length);
      unlock.innerHTML = '';
      unlock.hidden = !locked.length;
      if (locked.length) unlock.append(h('span', { class: 'grow hint' }, `${locked.length} locked`), btn('Unlock all', 'lock-open', () => { const ls = map().layers.filter((l) => l.role === 'asset' && l.locked); cmd('layer.many', { patches: ls.map((l) => ({ id: l.id, locked: false })) }); }));
    });
    // a picked asset (or several): the panel is its card
    if (picked) {
      bind(() => {
        const list = sel(); if (!list.length) return;
        const sig = list.map((a) => a.id).join();
        if (ban.dataset.sig === sig) return;
        ban.dataset.sig = sig;
        cap.replaceChildren(h('b', { class: 'ellipsis' }, list.length === 1 ? list[0].name : `${list.length} assets`), 'on the map · drag to move');
        ban.replaceChildren(Thumbs.img(list[0].path, list[0].kind), h('span', { class: 'fx-ban-tag' }, 'picked'), cap);
      });
      watchAssetBanner(ban, sel);
      const card = h('div', { class: 'stack asset-pop as-compact' }, ban, assetLookSection({ head: false }), assetSpecial(sel),
        row(btn('All assets', 'arrow-left', () => setAssetSelection([]), { kind: 'small ghost fx-back', tip: 'Let go of it (also Esc, or a click on the empty map)' }), resetAssetButton()), unlock);
      dockAssetCard();
      return card;
    }
    const how = () => (ui.assetMode === 'scatter' ? 'scatter' : 'a stamp');
    const scatterBox = h('div', { class: 'stack as-scatter' },
      slider({ label: 'Brush size', min: 1, max: 12, step: 0.5, get: () => ui.scatterIn, set: (v) => { ui.scatterIn = v; updateBrushCursor(); }, fmt: (v) => `${v}″` }),
      slider({ label: 'Spacing', min: 0.4, max: 3, step: 0.05, get: () => ui.scatterGap, set: (v) => { ui.scatterGap = v; }, fmt: (v) => (v < 0.8 ? 'Dense' : v > 1.8 ? 'Sparse' : 'Normal') }),
      slider({ label: 'Size varies', min: 0, max: 0.6, step: 0.05, get: () => ui.scatterVary, set: (v) => { ui.scatterVary = v; }, fmt: (v) => `±${Math.round(v * 100)}%` }),
      live ? null : toggle({ label: 'Random turn', get: () => ui.scatterTurn, set: (v) => { ui.scatterTurn = v; } })); // (living ones always turn at random)
    bind(() => { scatterBox.hidden = ui.assetMode !== 'scatter'; });
    if (live) {
      livingPick();
      bind(() => {
        const L = livingPick(); const v = Trees.variant(L.v); if (!v) return;
        const has = Trees.sizesOf(L.v); const size = L.size === 'mixed' ? (has.includes('medium') ? 'medium' : has[0]) : L.size;
        const text = [how(), L.size === 'mixed' ? 'mixed sizes' : L.size, sq(round(livingCells() * 4, 0) / 4)].join(' · ');
        const sig = JSON.stringify([L.v, size, text]);
        if (ban.dataset.sig === sig) return;
        ban.dataset.sig = sig;
        cap.replaceChildren(h('b', { class: 'ellipsis' }, v.label), text);
        ban.replaceChildren(h('img', { class: 'pop-ban-pic', src: Trees.stillUrl(L.v, size), alt: '', draggable: false }), cap);
      });
      // the size: Small, Medium, Large (each kind's own squares) or a mix; the slider fine-tunes it
      const sizes = seg({ cls: 'seg-4 living-sizes', options: [
        { value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' }, { value: 'mixed', label: 'Mixed', tip: 'Each one small, medium or large, at random' }],
      get: () => ui.living.size, set: (v) => { if (v !== 'mixed' && !Trees.sizesOf(livingPick().v).includes(v)) return; pickLiving({ size: v }); refreshPop(); updateAssetGhost(); } });
      bind(() => { const has = Trees.sizesOf(livingPick().v); for (const b of sizes.children) { const no = b.dataset.v !== 'mixed' && !has.includes(b.dataset.v); b.disabled = no; b.dataset.tip = no ? 'This kind does not come in that size' : b.dataset.v === 'mixed' ? 'Each one small, medium or large, at random' : ''; } });
      const fine = h('div', {});
      bind(() => {
        const mixed = ui.living.size === 'mixed';
        if (fine.dataset.m === String(mixed) && fine.firstChild) return;
        fine.dataset.m = String(mixed);
        fine.replaceChildren(mixed
          ? slider({ label: 'Scale', min: 0.5, max: 2, step: 0.05, get: () => ui.living.scale, set: (v) => { ui.living.scale = v; updateAssetGhost(); refreshPop(); }, fmt: pct }) // (YF29: Scale, a percent of each one's own size, not squares)
          : slider({ label: 'Size', min: 0.25, max: 8, step: 0.25, get: () => round(livingCells() * 4, 0) / 4,
            set: (v) => { const L = livingPick(); ui.living.scale = v / Trees.squares(L.v, L.size); updateAssetGhost(); refreshPop(); }, fmt: sq }));
      });
      return assetBody(ban, livingPicker(), [sizes, fine], scatterBox, unlock);
    }
    bind(() => {
      const b = ui.brush;
      const text = b ? [how(), sq(ui.assetCells)].join(' · ') : assetLib && assetLib.length ? 'pick one below, or in the Library' : 'pick one from your library'; // (H6: as Tokens says it)
      const sig = JSON.stringify([b && b.path, text]);
      if (ban.dataset.sig === sig) return;
      ban.dataset.sig = sig; ban.dataset.path = b ? b.path : '';
      cap.replaceChildren(h('b', { class: 'ellipsis' }, b ? b.name : 'No asset picked yet'), text);
      ban.replaceChildren(b ? Thumbs.img(b.path, b.kind) : h('span', { class: 'pop-ban-none' }, iconEl('trees')),
        h('span', { class: 'pop-ban-btn' }, btn(b ? 'Change' : 'Pick one', 'photo', () => Drawer.open({ cat: 'assets', purpose: 'brush', back: { pop: 'asset', tool: 'asset' } }), { kind: b ? 'small' : 'small primary', tip: 'Pick an asset from your library' })), cap);
    });
    const recent = h('div', { class: 'brush-recent' });
    // H6 (open point): nothing in hand and nothing used yet: the library's assets right here, one click picks one
    // (instead of a sentence that asks for a pick; Pick one still opens the whole Library)
    loadAssetLib();
    bind(() => {
      const recents = (ui.recentBrushes || []).slice(0, 8);
      const first = !ui.brush && recents.length < 2 && assetLib && assetLib.length ? assetLib.slice(0, 12) : null;
      const list = first || recents;
      const sig = `${first ? 'lib:' : ''}${list.map((b) => b.path).join('|')}${ui.brush ? ui.brush.path : ''}`;
      if (recent.dataset.sig === sig) return;
      recent.dataset.sig = sig;
      recent.innerHTML = '';
      recent.classList.toggle('brush-first', !!first);
      recent.hidden = !first && list.length < 2;
      for (const b of list) recent.append(h('button', { class: `brush-pick ${ui.brush && ui.brush.path === b.path ? 'on' : ''}`, 'data-tip': b.name, 'aria-label': b.name, onclick: () => setBrush(b) }, Thumbs.img(b.path, b.kind)));
    });
    const size = slider({ label: 'Size', min: 0.25, max: 8, step: 0.25, get: () => ui.assetCells, set: (v) => { ui.assetCells = v; updateAssetGhost(); refreshPop(); }, fmt: sq });
    return assetBody(ban, recent, [size], scatterBox, unlock);
  }
  // Beta 3.21: the kinds as picture tiles, by group (Trees, Bushes, Mushrooms); two rows show, the rest scroll
  function livingPicker() {
    const groups = Trees.groups();
    const box = h('div', { class: 'living-pick' });
    for (const g of groups) {
      if (groups.length > 1) box.append(h('div', { class: 'living-group' }, g.name));
      box.append(h('div', { class: 'tiles living-tiles' }, ...g.ids.map((id) => {
        const v = Trees.variant(id); const has = Trees.sizesOf(id);
        return h('button', { class: 'tile', dataset: { v: id }, 'aria-label': v.label, 'data-tip': v.label,
          onclick: () => { pickLiving({ v: id }); refreshPop(); updateAssetGhost(); },
        }, h('img', { src: Trees.stillUrl(id, has.includes('medium') ? 'medium' : has[0]), alt: '', draggable: false }), h('span', {}, v.label));
      })));
    }
    bind(() => { const v = livingPick().v; for (const b of box.querySelectorAll('.tile')) b.classList.toggle('on', b.dataset.v === v); });
    // the picked one in view (it may lie below the first two rows)
    requestAnimationFrame(() => {
      const on = box.querySelector('.tile.on'); if (!on) return;
      const top = on.offsetTop - box.offsetTop; const bot = top + on.offsetHeight;
      if (top < box.scrollTop || bot > box.scrollTop + box.clientHeight) box.scrollTop = Math.max(0, top - 24);
    });
    return box;
  }

  function flushBrush(d = drag) {
    if (d && d.kind === 'brush' && d.polys && d.polys.length) { const polys = d.polys; d.polys = []; cmd('fog.stroke', { id: d.id, mode: d.mode, r: d.r, polys, coalesce: d.id }); return; }
    if (!d || d.kind !== 'brush' || !d.buf.length) return;
    const pts = d.buf;
    d.buf = [];
    cmd('fog.stroke', { id: d.id, mode: d.mode, r: d.r, pts, coalesce: d.id });
  }
  // ---------- (10 Dec 2026) painting cliffs: the stroke is held until the hand lets go ----------
  // Glinn: "Drawing the cliffs feels like it's lagging … We draw -> It shows where we drew -> Once we're done drawing ->
  // It loads everything at once -> Maid running loading 'Drawing cliffs' -> Done. That way it doesn't feel like its
  // lagging but loading." Every piece of a stroke had both windows make the cliffs again (the rim, the walls' field,
  // the full look) while the hand was still moving. A stroke of Rise or Drop, and Erase on a map that has one, now
  // stays here as a tint (strokeTint) and goes out whole at the release; a box or a round keeps its outline. The tint
  // stays until the cliffs show (cliffsLoad), with the running maid when that takes longer than a blink. The TV
  // keeps its picture meanwhile. Brush strokes that rebuild the living map also go out whole.
  const isCliff = (p) => p === 'rise' || p === 'drop';
  const holdsPaint = (preset, erase) => (erase ? !!(map() && (map().fx || []).some((f) => f.kind === 'region' && isCliff(f.preset))) : isCliff(preset));
  function strokeTint(d) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', `stroke-tint${d.erase ? ' erase' : ''}`);
    const path = document.createElementNS(NS, 'path'); path.setAttribute('stroke-width', String(Math.max(1, 2 * d.r * view.ppi * zoom())));
    svg.appendChild(path); view.marks.appendChild(svg);
    d.tint = svg; d.tintD = ''; d.tintN = 0; d.pts = [];
    growTint(d);
  }
  // (the stroke's points are kept in d.pts; d.buf holds what is not yet in the tint)
  function growTint(d) {
    for (let i = 0; i < d.buf.length; i += 2) { const a = view.mapToPx(d.buf[i], d.buf[i + 1]); d.tintD += `${d.tintN++ ? 'L' : 'M'}${a.x.toFixed(1)} ${a.y.toFixed(1)}`; d.pts.push(d.buf[i], d.buf[i + 1]); }
    d.buf = [];
    d.tint.firstChild.setAttribute('d', d.tintN === 1 ? `${d.tintD}h0.01` : d.tintD); // (one point: a dot)
  }
  // the pill of Draw ("Painting the map"), for the cliffs: only when they take longer than a blink
  let cliffPillNow = false; // (the self-test: without the wait)
  const cliffPill = (() => {
    let el = null; let maid = null; let text = null; let showT = 0; let hideT = 0; let k = 0; let on = false;
    const paint = () => el.style.setProperty('--k', k.toFixed(3));
    // (under another pill, or under the tool's hint line, which may come after it)
    const place = () => { if (el) el.classList.toggle('below', [...document.querySelectorAll('.anim-pill:not(.cliff-pill)')].some((x) => !x.hidden) || !!(els && els.hint && els.hint.classList.contains('on'))); };
    const show = () => {
      if (!el) {
        maid = h('img', { class: 'anim-maid', src: 'maid-run.webp', alt: '' }); text = h('span', { class: 'anim-text' });
        el = h('div', { class: 'anim-pill os-pill cliff-pill', role: 'status', 'aria-live': 'polite', hidden: true }, h('span', { class: 'anim-track' }, h('span', { class: 'anim-fill' }), maid), text);
        document.body.appendChild(el);
      }
      clearTimeout(hideT); hideT = 0; place();
      el.classList.remove('done', 'out', 'failed'); if (!maid.src.endsWith('maid-run.webp')) maid.src = 'maid-run.webp';
      text.textContent = 'Drawing cliffs'; paint(); el.hidden = false; on = true;
    };
    const hide = (ms) => { clearTimeout(hideT); hideT = setTimeout(() => { el.classList.add('out'); hideT = setTimeout(() => { el.hidden = true; on = false; el.classList.remove('out', 'done', 'failed'); }, 500); }, ms); };
    return {
      start(wait) { k = 0.3; clearTimeout(showT); if (on) show(); else showT = setTimeout(show, cliffPillNow ? 0 : Math.max(0, wait)); },
      progress(v) { if (on) place(); if (v > k) { k = v; if (on) paint(); } },
      end(ok, failed) {
        clearTimeout(showT); showT = 0;
        if (!on) return;
        if (ok && failed) { k = 1; paint(); el.classList.add('failed'); maid.src = 'maid-worried.webp'; text.textContent = 'Cliffs could not be drawn'; hide(4000); return; } // (YF21: failed or timed out)
        if (ok) { k = 1; paint(); el.classList.add('done'); maid.src = 'maid.webp'; text.textContent = 'Cliffs drawn ✓'; }
        hide(ok ? 900 : 0);
      },
      get shown() { return on; },
      get text() { return on && text ? text.textContent : ''; },
    };
  })();
  // what was painted stays on the map (els: a stroke's tint, a box's outline) until the living layer shows the map with
  // it: first another living map is wanted (keyN: the stroke has arrived; none within 0.6 s: nothing of the engine's
  // changed), then it is read and drawn, the full look too where there is one
  let cliffWait = null;
  function cliffsLoad(el) {
    const n0 = (view.stats.living && view.stats.living.keyN) || 0;
    if (cliffWait) { Object.assign(cliffWait, { n0, t0: performance.now(), seen: false }); cliffWait.els.push(el); return; } // (painted on while it loads: all of it together)
    cliffWait = { els: [el], n0, t0: performance.now(), first: performance.now(), seen: false };
    requestAnimationFrame(cliffsTick);
  }
  function cliffsTick() {
    const w = cliffWait; if (!w) return;
    const st = (view && view.stats.living) || {}; const now = performance.now();
    let done = !view || !S || !S.map; let failed = false;
    if (!w.seen && (st.keyN || 0) !== w.n0) { w.seen = true; cliffPill.start(300 - (now - w.first)); }
    if (!done && !w.seen) done = now - w.t0 > 600;
    else if (!done) {
      const part = (x) => !x || !x.rich || !x.baking; // (the quick look shows the new map at once; the full look when its last strip is in)
      const read = st.state === 'ready' || /^failed/.test(st.state || '') || (!st.on && !st.state);
      cliffPill.progress(read ? 0.7 : 0);
      const ready = read && (!st.drop || (part(st.drop) && part(st.drop.both)));
      failed = /^failed/.test(st.state || '') || (!ready && now - w.t0 > 20000); // (YF21)
      done = ready || now - w.t0 > 20000;
    }
    if (!done) { requestAnimationFrame(cliffsTick); return; }
    cliffWait = null;
    for (const el of w.els) { el.classList.add('out'); setTimeout(() => el.remove(), 300); }
    cliffPill.end(w.seen, failed);
  }
  function flushPaint(d = drag) {
    if (d && d.hold && d.pts) { growTint(d); d.buf = d.pts; d.pts = null; } // (a held stroke: all of it now)
    if (!d || d.kind !== 'paint' || !d.buf.length) return;
    const pts = d.buf;
    d.buf = [];
    const L = ui.look;
    if (d.erase) { // (Beta 3.41) Erase: the stroke goes out in pieces, each beginning where the one before ended
      cmd('fx.cut', { sid: d.sid, n: d.n++, r: d.r, pts: d.tail ? [...d.tail, ...pts] : pts, coalesce: d.sid, roof: d.preset === 'roof' });
      d.tail = pts.slice(-2);
      return;
    }
    cmd('fx.stroke', { id: d.id, preset: d.preset, sid: d.sid, r: d.r, pts, coalesce: d.sid, soft: true, /* (Speed 5, WE1: the new piece of the stroke goes to the windows, not the map) */ color: L.color, intensity: L.intensity, density: L.density, speed: L.speed, variant: kindNext(d.preset), ...beastLook(d.preset), ...(d.preset === 'rise' ? riseNext() : {}), ...(L.spin === -1 && (FXDATA.REGIONS.find((x) => x.id === d.preset) || {}).spin ? { spin: -1 } : {}) }); // (second-water-works: its kind)
  }
  // Beta 3.41: a box snaps to the grid's lines and half squares (a grid that is not turned). Since 14 Dec 2026 (review,
  // point 5; Glinn: "not tied to the grid, so I can accurately place them") only the Fog and Grid boxes: an effect's
  // Box, Round and Shape follow the mouse exactly
  function paintSnap(p) {
    const G = grid(); const st = (G.size || 1) / 2;
    if (G.angle || (G.type && G.type !== 'square')) return { x: p.x, y: p.y };
    return { x: (G.ox || 0) + Math.round((p.x - (G.ox || 0)) / st) * st, y: (G.oy || 0) + Math.round((p.y - (G.oy || 0)) / st) * st };
  }
  // a box or a round of a painted effect, where the mouse is; Shift makes it a square or a circle. Returns the box in
  // map units
  function updateFxRect(d, p, square) {
    const b = p;
    let w = b.x - d.x0; let hh = b.y - d.y0;
    if (square) { const m = Math.max(Math.abs(w), Math.abs(hh)); w = (w < 0 ? -1 : 1) * m; hh = (hh < 0 ? -1 : 1) * m; }
    const r = { x: Math.min(d.x0, d.x0 + w), y: Math.min(d.y0, d.y0 + hh), w: Math.abs(w), h: Math.abs(hh), dx: Math.sign(w) || 1, dy: Math.sign(hh) || 1 }; // (dx, dy: which way it was dragged)
    const a = view.mapToPx(r.x, r.y); const k = view.ppi * zoom();
    Object.assign(d.rect.style, { left: `${a.x}px`, top: `${a.y}px`, width: `${r.w * k}px`, height: `${r.h * k}px`, borderWidth: `${2 / view.cam.s}px` });
    return r;
  }
  // the look a box, a round or a Shape of a painted effect is made with
  function shapeLook(preset) {
    const L = ui.look;
    return { color: L.color, intensity: L.intensity, density: L.density, speed: L.speed, variant: kindNext(preset), ...beastLook(preset), ...(preset === 'rise' ? riseNext() : {}), ...(L.spin === -1 && (FXDATA.REGIONS.find((x) => x.id === preset) || {}).spin ? { spin: -1 } : {}), ...(preset === 'turn' && L.blend != null ? { blend: L.blend } : {}), ...(preset === 'turn' && L.edge != null ? { edge: L.edge } : {}) }; // (review 14 Dec, point 15: a Box's Blend; second walkthrough: its Soft edges)
  }
  // 11 Dec 2026 (Glinn: "we need the shape tool for Drop and Rise"): Shape in Paint effect, as Draw's. A click puts a
  // corner (where the mouse is, since 14 Dec 2026); a click on the first again, Enter, a double click or a right-click closes
  // it; Backspace or Ctrl Z takes the last corner back, Esc lets it go. Alt at the first corner: what it covers goes.
  // Another tool or effect closes it from three corners (fewer: it goes and says why). Until Drop's or Rise's walls
  // show, the closed shape stays as an outline, as a box does.
  let fxPoly = null; // { erase, id, preset, mapId, sid, pts: [x, y, ...], at: the pointer, svg, closed }
  function fxPolyDraw(d, pt) {
    if (d.mapId !== S.editMapId) { if (d === fxPoly) fxPolyCancel(); return; }
    const NS = 'http://www.w3.org/2000/svg';
    const el = (tag, at) => { const x = document.createElementNS(NS, tag); for (const k in at) x.setAttribute(k, String(at[k])); return x; };
    if (!d.svg) d.svg = el('svg', { class: `fx-poly${d.erase ? ' erase' : ''}` });
    if (d.svg.parentNode !== view.marks) view.marks.appendChild(d.svg);
    const q = d.pts.slice(); if (pt && !d.closed) q.push(pt.x, pt.y);
    const px = []; for (let i = 0; i < q.length; i += 2) { const a = view.mapToPx(q[i], q[i + 1]); px.push(`${a.x.toFixed(1)},${a.y.toFixed(1)}`); }
    const w = 2 / ((view.cam && view.cam.s) || 1);
    const kids = [];
    if (px.length >= 3) kids.push(el('polygon', { points: px.join(' ') }));
    kids.push(el('polyline', { points: (d.closed ? [...px, px[0]] : px).join(' '), 'stroke-width': w, 'stroke-dasharray': `${w * 3} ${w * 2}` }));
    if (!d.closed) { const [cx, cy] = px[0].split(',').map(Number); kids.push(el('circle', { cx, cy, r: w * 3 })); } // (the first corner: a click there closes it)
    d.svg.replaceChildren(...kids);
  }
  function fxPolyClick(pt, erase) {
    const q = { x: pt.x, y: pt.y }; // (review 14 Dec, point 5: the corner where the mouse is)
    if (!fxPoly) {
      const k = `${S.editMapId}:${ui.region}`;
      if (!erase) ui.regionIds[k] = areaFor(ui.region, ui.regionIds[k], q);
      fxPoly = { erase, id: ui.regionIds[k], preset: ui.region, mapId: S.editMapId, sid: uid(erase ? 'e' : 'w'), pts: [q.x, q.y], at: pt };
      fxPolyDraw(fxPoly, pt);
      return;
    }
    const P = fxPoly.pts; const n = P.length;
    if (n >= 6 && Math.hypot(q.x - P[0], q.y - P[1]) < (grid().size || 1) * 0.3) { fxPolyClose(); return; }
    if (Math.hypot(q.x - P[n - 2], q.y - P[n - 1]) > (grid().size || 1) * 0.05) P.push(q.x, q.y); // (the second click of a double click puts none, if the hand shook a little too)
    fxPoly.at = pt; fxPolyDraw(fxPoly, pt);
  }
  function fxPolyClose() {
    const d = fxPoly; if (!d) return false;
    fxPoly = null;
    if (d.pts.length < 6 || d.mapId !== S.editMapId) {
      if (d.svg) d.svg.remove();
      if (d.mapId === S.editMapId) toast('A shape needs at least three corners', { ms: 1800 });
      return true;
    }
    if (holdsPaint(d.preset, d.erase)) { d.closed = true; fxPolyDraw(d, null); cliffsLoad(d.svg); } else if (d.svg) d.svg.remove();
    const pts = d.pts.map((v) => round(v, 3));
    if (d.erase) cmd('fx.cut', { sid: d.sid, shape: 'poly', pts, roof: d.preset === 'roof' });
    else cmd('fx.shape', { id: d.id, preset: d.preset, sid: d.sid, shape: 'poly', pts, ...shapeLook(d.preset) });
    updateBrushCursor();
    return true;
  }
  function fxPolyCancel() { if (!fxPoly) return false; if (fxPoly.svg) fxPoly.svg.remove(); fxPoly = null; return true; }
  function fxPolyBack() {
    if (!fxPoly) return false;
    fxPoly.pts.length -= 2;
    if (!fxPoly.pts.length) return fxPolyCancel();
    fxPolyDraw(fxPoly, fxPoly.at); return true;
  }
  const fxPolySettle = () => !!fxPoly && fxPolyClose();
  function rectOf(d, p) { return { x: Math.min(d.x0, p.x), y: Math.min(d.y0, p.y), w: Math.abs(p.x - d.x0), h: Math.abs(p.y - d.y0) }; }
  function updateRect(d, p) {
    const r = rectOf(d, p);
    const a = view.mapToPx(r.x, r.y);
    const k = view.ppi * zoom();
    Object.assign(d.rect.style, { left: `${a.x}px`, top: `${a.y}px`, width: `${r.w * k}px`, height: `${r.h * k}px`, borderWidth: `${2 / view.cam.s}px` });
  }

  // ---------- match the map's printed grid (only the grid changes) ----------
  function startAlign() {
    if (!canMatch()) return;
    closePop();
    ui.align = { cells: (ui.align && ui.align.cells) || 3 };
    document.body.classList.add('aligning');
    renderTopbar();
  }
  function stopAlign() {
    const fit = !!(ui.align && ui.align.fit);
    ui.align = null;
    document.body.classList.remove('aligning');
    view.setGridPreview(null);
    renderTopbar();
    if (fit && popId === 'grid') refreshPop(); // (Fit's step 1 lets go)
  }
  const norm = (a, period) => ((((a + period / 2) % period) + period) % period) - period / 2;
  // Square: the drag is the diagonal of an n×n block. Hex: the drag joins two centres n steps apart.
  function alignGrid(p0, p1, n) {
    const g = grid();
    const len = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x) / D2R;
    if (Geom.isHex(g)) {
      return { ...g, size: len / n, angle: round(norm(ang - (g.type === 'hex-flat' ? 90 : 0), 60), 3), ox: p0.x, oy: p0.y, show: true };
    }
    return { ...g, size: len / (n * Math.SQRT2), angle: round(norm(ang - 45, 90), 3), ox: p0.x, oy: p0.y, show: true };
  }
  function updateAlign(d, pt) {
    const a = view.mapToPx(d.p0.x, d.p0.y); const b = view.mapToPx(pt.x, pt.y);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    Object.assign(d.line.style, { left: `${a.x}px`, top: `${a.y}px`, width: `${len}px`, transform: `rotate(${Math.atan2(b.y - a.y, b.x - a.x)}rad)`, height: `${Math.max(2, 3 / view.cam.s)}px` });
    if (len * view.cam.s > 12) { const q = alignGrid(d.p0, pt, ui.align.cells); view.setGridPreview(groundPic() ? { ...q, angle: 0 } : q); }
  }
  async function finishAlign(p0, p1) {
    const n = ui.align ? ui.align.cells : 3; const alignMap = S.editMapId;
    if (ui.align && ui.align.fit) view.setGridPreview(null); else stopAlign(); // (Fit in hand: it stays, for another try)
    if (Math.hypot(p1.x - p0.x, p1.y - p0.y) * zoom() < 0.2) return;
    const g = alignGrid(p0, p1, n);
    if (groundPic()) {
      const d = groundPic(); const G = grid(); const f = G.size / g.size; // (the printed corner, or hex, goes to the nearest one of the grid)
      const k = Geom.isHex(G) ? (() => { const c = Geom.hexAt(G, p0.x, p0.y); return Geom.hexCenter(G, c.q, c.r); })() : { x: G.ox + Math.round((p0.x - G.ox) / G.size) * G.size, y: G.oy + Math.round((p0.y - G.oy) / G.size) * G.size };
      const r = await cmd('ground.update', { w: round(d.w * f, 4), x: round(k.x - (p0.x - d.x) * f, 4), y: round(k.y - (p0.y - d.y) * f, 4), label: 'Picture matched to the grid', coalesce: `align-${Date.now()}` });
      if (r && r.ok) toast('Picture matched to the grid', { undo: () => cmd('history.undo', { mapId: alignMap, step: r.step }), ms: 8000 });
      return;
    }
    const r = await cmd('grid.update', { type: g.type, size: g.size, angle: g.angle, ox: g.ox, oy: g.oy, show: true, matched: true, coalesce: `align-${Date.now()}` });
    const phys = g.size * zoom();
    toast(`Grid matched${Math.abs(g.angle) > 0.2 ? ` (tilted ${round(g.angle, 1)}°)` : ''}. One cell is ${round(phys, 2)}″ on the table${Math.abs(phys - 1) > 0.05 ? ': use "Scale to 1 inch" for miniatures' : ''}.`, { undo: () => cmd('history.undo', { mapId: alignMap, step: r && r.step }), ms: 8000 }); // (audit 25 Dec 2026: its own step)
  }

  // =====================================================================
  // Drag and drop: library tiles and files from Explorer
  // =====================================================================
  function bindDrops() {
    const vp = els.viewport;
    // 2.6: an asset or a token dragged over the map shows where it lands and how big, half see-through
    UI.DragPic.zone({
      test: (e) => !!(view && view.root.contains(e.target)),
      move: (e, a) => {
        // (YR16) the drag picture says what the drop does: the map's picture goes, or the sound plays here
        const role = a && (a.role || ROLE_OF_CAT[a.cat]);
        if (S && S.map && role === 'map') UI.DragPic.say(S.map.bg ? "Replaces this map's picture" : 'The picture of this map');
        if (S && S.map && role === 'sound') UI.DragPic.say('Plays on this map');
        if (!S || !S.map || !a || (a.role !== 'asset' && a.role !== 'token') || (a.kind !== 'image' && a.kind !== 'video')) return false;
        dropGhost = { asset: a, x: e.clientX, y: e.clientY };
        updateAssetGhost();
        return true;
      },
      leave: () => { if (!dropGhost) return; dropGhost = null; updateAssetGhost(); },
    });
    const onOver = (e) => {
      const types = [...e.dataTransfer.types];
      if (types.includes('application/x-ts-moment')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; momentAimAt(document.body.dataset.momentDrag, e.clientX, e.clientY); return; } // (I8: a Screen effects pad)
      if (types.includes('application/x-ts-asset') || types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; vp.classList.add('drop-ok'); }
    };
    vp.addEventListener('dragover', onOver);
    vp.addEventListener('dragleave', (e) => { vp.classList.remove('drop-ok'); if (!vp.contains(e.relatedTarget)) momentAimAt(null); });
    // UI audit VJ1: the card of a map without a background says "drop an image or video file here", lies over the map
    // and took the drop without doing anything with it: it takes what the map takes
    els.empty.addEventListener('dragover', onOver);
    els.empty.addEventListener('drop', (e) => onDrop(e));
    vp.addEventListener('drop', (e) => onDrop(e));
    const onDrop = async (e) => {
      e.preventDefault();
      vp.classList.remove('drop-ok');
      document.body.classList.remove('dragging-asset');
      if (S && !S.map) { dropNoMap(e); return; } // (YR43: it said nothing)
      if (!S || !S.map) return;
      const pt = view.toMap(e.clientX, e.clientY);
      const mid = e.dataTransfer.getData('application/x-ts-moment');
      if (mid && Moments.BY[mid]) { momentAimAt(null); Show.play(mid, Moments.BY[mid].spot ? { x: round(pt.x, 3), y: round(pt.y, 3), mapId: S.editMapId } : null); return; } // (I8: there, or over the whole table)
      const asset = parseAsset(e.dataTransfer);
      if (asset && asset.role === 'tile') { OS.dropTile(asset, pt); return; } // (Beta 3.22) a floor tile onto a drawn floor
      if (asset) { dropAsset(asset.path, asset.kind, asset.role, pt, asset.name); return; }
      // (VJ1) a map that has no picture yet takes the first picture or video as its background, whatever it is called:
      // "Lighthouse", "Gray Harbor" or "Snowy Pass" became an overlay or a token for a word in their name
      let needBg = !S.map.bg && !S.map.os; // (audit 25 Dec 2026: not a drawn map with nothing drawn yet: its picture is the drawing's, and one dropped there was gone a moment later)
      const drawn = !!S.map.os; const files = [...e.dataTransfer.files];
      const mapId = S.editMapId; // (bug hunt GM4, 30 Nov 2026: the map it was dropped on. A big file takes a while to be copied, and it landed on the map that was open by then)
      for (const f of files) {
        const p = ts.pathForFile(f);
        if (!p) continue;
        const kind = kindOfName(p);
        if (/\.zip$/i.test(p)) { // (a zipped asset pack: whole into Packs, as dropped on the Library)
          const r = await UI.withLoader('Adding to the library …', () => ts.library('import', { files: [p] }), 1500);
          if (!r || !r.ok || r.lost) toast((r && (r.error || r.lost)) || "That didn't work", { kind: 'error' });
          for (const k of (r && r.packs) || []) toast(`Pack: ${k.name}: ${Object.entries(k.counts).map(([c, n]) => `${n} ${n === 1 ? c.replace(/s$/, '') : c}`).join(', ') || 'nothing usable'}. It is in the Library now`, { ms: 5000 });
          continue;
        }
        if (!kind) { toast(`${f.name} cannot be used: Tablescape takes PNG, JPG, WebP, GIF, AVIF, MP4, WebM and sound files.`, { kind: 'error' }); continue; }
        const t0 = performance.now(); // (a damaged picture lay on the map as an empty token; one that is only slow to load is not damaged)
        if (kind === 'image' && !/vtt$/i.test(p) && !(await probe(p, kind)) && performance.now() - t0 < 4000) { toast(`${f.name} is damaged, or not a picture`, { kind: 'error' }); continue; }
        const first = needBg && (kind === 'image' || kind === 'video');
        const role = first ? 'map' : await classify(p, kind, f.name, !needBg); // (audit YB2: a map that has its picture keeps it)
        if (first) needBg = false;
        // a copy goes into the library first, so the map keeps working when the original is moved
        const got = {};
        const lp = await toLibrary(p, role, got);
        if (role === 'map' && drawn) { await asNewMap(mapId, lp, f.name, { more: got.copied ? ` (copied into ${got.where})` : '', open: files.length === 1 }); continue; } // (several files: the others are for the map they were dropped on, so it stays open)
        if (!S || S.editMapId !== mapId) { // another map was opened meanwhile
          if (role === 'map') { cmd('bg.set', { mapId, path: lp }); toast(`${f.name} is the picture of the map it was dropped on`); }
          else toast(`${f.name} is in the library now. It was not placed: another map was opened meanwhile`, { ms: 6000 });
          continue;
        }
        const put = await dropAsset(lp, kind, role, pt, f.name, true);
        // (YB2, YR20) a guess can be wrong: the word names it, its chips turn it into another kind (the library copy moves along)
        if (kind === 'image' || kind === 'video') { const i = role === 'map' ? null : await probe(lp, kind); dropSaid(f.name, lp, kind, role, put, pt, mapId, !!got.copied, !!i && !i.alpha && Math.max(i.w, i.h) >= 1000); }
        else if (got.copied) toast(`${f.name} copied into ${got.where}`, { ms: 3500 });
      }
    };
    // (YR43) with no map open: the first picture or video from the Explorer becomes a new map in the open chapter;
    // anything else says why nothing happened
    async function dropNoMap(e) {
      const ch = viewChapter();
      const files = [...((e.dataTransfer && e.dataTransfer.files) || [])].map((f) => ({ f, p: ts.pathForFile(f) })).filter((x) => x.p);
      const pic = files.find((x) => ['image', 'video'].includes(kindOfName(x.p)));
      if (!ch || !pic) { toast('Open a map first', { ms: 2200 }); return; }
      const got = {};
      const lp = await toLibrary(pic.p, 'map', got);
      const r = await cmd('map.add', { chapterId: ch.id, path: lp });
      if (r && r.ok) toast(`${pic.f.name} added as a new map${got.copied ? ` (copied into ${got.where})` : ''}`); else toast((r && r.error) || "That didn't work", { kind: 'error' });
    }
    // dropping files anywhere else should never navigate the window away
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => e.preventDefault());
  }
  // (25 Dec 2026) Ctrl V: the picture in the clipboard. What it is to be is always asked; a copy goes into the library
  const PASTE_AS = [['map', 'Map', 'map-2'], ['handout', 'Handout', 'script'], ['token', 'Token', 'user'], ['asset', 'Asset', 'box']];
  let pasting = false;
  async function pastePicture() {
    if (pasting || !S || document.querySelector('.modal-back')) return;
    pasting = true;
    try {
      const c = await ts.library('clip').catch(() => { toast("The clipboard can't be read", { kind: 'error' }); return null; });
      if (!c) return;
      if (!c.ok) { toast('No picture to paste', { ms: 1800 }); return; }
      const mapId = S.map ? S.editMapId : null;
      const pt = S.map ? (lastPointer ? view.toMap(lastPointer.x, lastPointer.y) : viewCenter()) : null;
      const as = await new Promise((done) => {
        let said = null;
        const dlg = UI.dialog('Paste the picture as', h('div', { class: 'stack paste-ask' }, h('img', { class: 'paste-pic', alt: '', src: c.url }),
          h('div', { class: 'paste-as' }, PASTE_AS.map(([v, label, icon]) => h('button', { class: 'btn', 'data-as': v, disabled: !mapId && (v === 'token' || v === 'asset') ? '' : null, onclick: () => { said = v; dlg.close(); } }, iconEl(icon), label)))), { onClose: () => done(said) });
        const b = document.querySelector('.paste-as .btn'); if (b) b.focus();
      });
      if (!as) return;
      const got = await ts.library('paste', { cat: ROLE_CAT[as] });
      const it = got && got.ok && got.items[0];
      if (!it) { toast((got && (got.error || got.lost)) || "That didn't work", { kind: 'error' }); return; }
      if (as === 'handout') { toast(`${it.name} is in ${LibraryDrawer.whereOf(it)}`, { ms: 7000, actions: [{ label: 'Show it', run: () => dropAsset(it.path, 'image', 'handout') }] }); return; }
      if (as === 'map') { // the open map's picture when it has none yet, else a new map
        const m = S && S.map; const fill = m && m.id === mapId && !m.bg && !m.os; const ch = viewChapter();
        const r = fill ? await cmd('bg.set', { mapId, path: it.path }) : ch ? await cmd('map.add', { chapterId: ch.id, path: it.path }) : null;
        if (r && r.ok) toast(fill ? `${it.name} is the picture of this map` : `${it.name} added as a new map`); else toast((r && r.error) || "That didn't work", { kind: 'error' });
        return;
      }
      if (!S || S.editMapId !== mapId) { toast(`${it.name} is in the library now. It was not placed: another map was opened meanwhile`, { ms: 6000 }); return; }
      await dropAsset(it.path, 'image', as, pt, it.name);
    } finally { pasting = false; }
  }
  // a file from outside the library: copied into the right folder (a walls file with the same name comes along)
  const ROLE_CAT = { map: 'maps', token: 'tokens', asset: 'assets', overlay: 'overlays', sound: 'sounds', portrait: 'portraits', handout: 'handouts' };
  async function toLibrary(p, role, out) {
    try {
      const r = await ts.library('import', { files: [p], cat: ROLE_CAT[role] || 'maps' });
      if (r && r.ok && r.items[0]) {
        const where = LibraryDrawer.whereOf(r.items[0]); // (YR45: as the Library shows it, Tokens › Goblins)
        if (out) { out.copied = !!r.copied; out.where = where; } else if (r.copied) toast(`${r.items[0].name} copied into ${where}`, { ms: 3500 }); // (YR20: a drop on the map says it in its own word)
        return r.items[0].path;
      }
    } catch {}
    // (UI audit VJ1: this was silent, and the map then showed the file as missing once the original moved)
    toast(`${String(p).split(/[\\/]/).pop()} could not be copied into the library: it is used where it lies`, { kind: 'error' });
    return p;
  }
  // YR20: a picture dropped on the map says what it became; a chip makes it another kind (the copy in the library moves to that folder)
  const DROP_AS = { token: ['a token', 'Token'], asset: ['an asset', 'Asset'], overlay: ['an overlay', 'Overlay'], map: ['the map picture', 'Map picture'] };
  const dropDir = (as, kind) => ({ token: 'Tokens', asset: 'Assets', overlay: 'Effects/Overlays', map: kind === 'video' ? 'Maps/Animated' : 'Maps/Static' })[as];
  // big: large and without see-through parts, so it may well be a map: New map stands first
  function dropSaid(name, path, kind, role, put, pt, mapId, ours, big) {
    if (!DROP_AS[role] || (put && put.newMap)) return;
    const drawn = !!(S && S.map && S.map.id === mapId && S.map.os); // (Glinn 25 Dec 2026: on a drawn map it becomes a new map, never this one's picture)
    // (audit 25 Dec 2026) what the drop did is taken back, and only that: as a map picture it undid the newest step, whatever it was
    const takeBack = async () => {
      if (put && put.selected) { await cmd('layer.remove', { mapId, id: put.selected }); return true; }
      const u = put && put.step ? await cmd('history.undo', { mapId, step: put.step }) : null;
      if (u && (u.ok || u.gone)) return true;
      toast('Other changes came after it: use Undo on the rail', { ms: 4000 }); return false;
    };
    const asMap = async () => {
      const ch = chapterOfMap(mapId); if (!ch) return;
      if (!(await takeBack())) return;
      let p = path;
      if (ours) { const r = await ts.library('move', { path, folder: dropDir('map', kind) }); if (r && r.ok) p = r.path; }
      const r = await cmd('map.add', { chapterId: ch.id, path: p });
      if (r && r.ok) toast(`${name} added as a new map`); else toast((r && r.error) || "That didn't work", { kind: 'error' });
    };
    const turn = (as) => async () => {
      if (!S || S.editMapId !== mapId) return;
      if (!(await takeBack())) return;
      let p = path;
      if (ours) { const r = await ts.library('move', { path, folder: dropDir(as, kind) }); if (r && r.ok) p = r.path; }
      const again = await dropAsset(p, kind, as, pt, name, true);
      dropSaid(name, p, kind, as, again, pt, mapId, ours, big);
    };
    toast(`${name} placed as ${DROP_AS[role][0]}`, { ms: 8000, actions: [...((big || drawn) && role !== 'map' ? [{ label: 'New map', run: asMap }] : []), ...Object.keys(DROP_AS).filter((k) => k !== role && !(drawn && k === 'map')).map((k) => ({ label: DROP_AS[k][1], run: turn(k) }))] });
  }
  // (YR45) "<name> added", with Undo of that very step
  function addedSaid(name, r) {
    if (!r || r.ok === false) return;
    const n = String(name).split(/[\\/]/).pop().replace(/\.[a-z0-9]+$/i, '');
    toast(`${n} added`, { undo: r.step != null ? () => cmd('history.undo', { mapId: r.mapId, step: r.step }) : undefined });
  }
  async function dropAsset(path, kind, role, pt, name, quiet) {
    if (role === 'map' && S.map.os) return asNewMap(S.map.id, path, name);
    if (role === 'map') return S.map.bg ? undoable('bg.set', { path }, 'Background replaced') : cmd('bg.set', { path }); // (audit 25 Dec 2026: with its answer: dropSaid needs the step)
    if (role === 'token') {
      const r = await cmd('layer.add', { path, role: 'token', ...Tools.tokenProps(pt, path) }); // YD1: size, hidden, numbers, snap as the Tokens panel says (YD22: the picture's own size)
      if (r && r.selected) pickPlaced(r.selected); // (YD11)
      if (!quiet) addedSaid(name || path, r); // (YR45)
      return r;
    }
    if (role === 'asset') return placeAsset({ path, kind, name }, pt);
    if (role === 'overlay') {
      const a = anchorFor(name || path);
      const r = await cmd('layer.add', { path, role: 'overlay', anchor: a });
      if (!quiet) addedSaid(name || path, r); // (YR45: one word with Undo, as everywhere)
      return r;
    }
    if (role === 'sound') { const r = await cmd('layer.add', { path, role: 'audio' }); addedSaid(name || path, r); }
    if (role === 'portrait') await TB.bringIn({ path, kind, name }); // (YK3)
    if (role === 'handout') { const r = await cmd('handout.show', { path, add: true }); if (r && r.error) toast(r.error, { kind: 'error' }); else if (r && r.undo) toast(r.label, { undo: () => cmd(r.undo.type, r.undo.payload) }); } // (YK6) // (a text too long is refused with a word)
  }
  function kindOfName(p) {
    const ext = p.slice(p.lastIndexOf('.')).toLowerCase();
    if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif'].includes(ext)) return 'image';
    if (['.webm', '.mp4', '.m4v', '.mov'].includes(ext)) return 'video';
    if (['.mp3', '.ogg', '.opus', '.wav', '.flac', '.m4a'].includes(ext)) return 'audio';
    if (['.md', '.markdown', '.txt'].includes(ext)) return 'text'; // (6 Dec 2026: a text handout)
    return null;
  }
  // Smart default for files dropped from outside the library.
  async function classify(path, kind, name, hasBg) {
    if (kind === 'audio') return 'sound';
    if (kind === 'text') return 'handout';
    // (UI audit VJ1: whole words only: "light" in Lighthouse and "ray" in Gray are no hint)
    const n = ` ${name.toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, ' ')} `;
    if (/ (tokens?|npcs?|monsters?|creatures?|minis?) /.test(n)) return 'token';
    if (/ (overlays?|fx|effects?|rain|snow|fog|mist|dust|embers?|fire|smoke|sparks?|light|rays?|leaves|alpha) /.test(n)) return 'overlay';
    const info = await probe(path, kind);
    if (!info) return kind === 'video' ? 'map' : 'token';
    if (kind === 'video') return info.alpha ? 'overlay' : 'map';
    if (info.alpha) return Math.max(info.w, info.h) <= 1400 ? 'token' : 'overlay';
    return Math.max(info.w, info.h) >= 1000 && !hasBg ? 'map' : 'token'; // (YB2: on a map with a picture, a token; the toast offers "As map")
  }
  function probe(path, kind) {
    return new Promise((resolve) => {
      const url = UI.pathToUrl(path);
      const check = (el, w, hh) => {
        try {
          const c = document.createElement('canvas');
          c.width = 48; c.height = 48;
          const ctx = c.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(el, 0, 0, 48, 48);
          const d = ctx.getImageData(0, 0, 48, 48).data;
          let alpha = false;
          for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { alpha = true; break; }
          resolve({ w, h: hh, alpha });
        } catch { resolve(null); }
      };
      setTimeout(() => resolve(null), 5000);
      if (kind === 'video') {
        const v = document.createElement('video');
        v.muted = true; v.preload = 'auto';
        v.addEventListener('loadeddata', () => check(v, v.videoWidth, v.videoHeight), { once: true });
        v.addEventListener('error', () => resolve(null));
        v.src = url;
      } else {
        const img = new Image();
        img.onload = () => check(img, img.naturalWidth, img.naturalHeight);
        img.onerror = () => resolve(null);
        img.src = url;
      }
    });
  }

  // =====================================================================
  // Keyboard
  // =====================================================================
  function bindKeys() {
    // 4.0.1: a field that takes Enter often lets go of the keyboard (the HP of a goblin, a wheel entry, the spell
    // search); what is typed next for a moment is not a shortcut
    const isField = (x) => x && x.tagName && (/TEXTAREA|SELECT/.test(x.tagName) || (x.tagName === 'INPUT' && !['range', 'checkbox', 'color'].includes(x.type)));
    let typedAt = 0;
    // (only Enter: it may close the field while you keep typing; Esc or a click is leaving on purpose and ends it)
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') typedAt = 0; else if (isField(e.target) && e.key === 'Enter') typedAt = Date.now(); }, true);
    window.addEventListener('pointerdown', () => { typedAt = 0; }, true);
    // YI7: after a click in the Initiative panel, Ctrl Z takes back the last turn-order step (not a map step)
    let inInit = false;
    window.addEventListener('pointerdown', (e) => { inInit = !!(e.target && e.target.closest && e.target.closest('.fp[data-id="init"]')); }, true);
    // UI audit VB1: a button clicked with the mouse lets go of the keyboard afterwards, so Enter is the next turn and never
    // "that button again" (Blackout, Mute, a Hotbar slot, a pad). Reached with the keyboard, a button keeps its Enter.
    const letsGo = (x) => !!x && x !== document.body && !!x.matches && x.matches('button, [role="button"], [role="switch"], [role="tab"], input[type="checkbox"], input[type="radio"], summary');
    const KEEPS = '.modal-back, .snap-keep-back, .tr-back, #menu, .door-ask, #cond-pick, #tok-grid, #radial';
    window.addEventListener('click', (e) => {
      if (e.detail < 1 || document.body.dataset.screen !== 'play') return; // (detail 0: pressed with the keyboard)
      setTimeout(() => {
        const a = document.activeElement;
        if (!letsGo(a) || a.closest(KEEPS)) return;
        const mt = a.closest('.mt'); // (VB5: in the Cartographer the keys stay with it)
        const stage = mt && mt.querySelector('.mt-stage');
        if (stage) stage.focus({ preventScroll: true }); else a.blur();
      }, 0);
    }, true);
    // VB8, VB9: a slider or a dropdown lets go of the keyboard once the mouse has set it (worked with the keys, it keeps
    // them): Ctrl Z, [ ] and the letters work again, and the slider shows what the map has
    const isSetter = (x) => !!x && (x.tagName === 'SELECT' || (x.tagName === 'INPUT' && x.type === 'range'));
    let setterKeyAt = 0;
    window.addEventListener('keydown', (e) => { if (isSetter(e.target)) setterKeyAt = performance.now(); }, true);
    window.addEventListener('change', (e) => {
      const x = e.target;
      if (!isSetter(x) || performance.now() - setterKeyAt < 500) return;
      setTimeout(() => { if (document.activeElement === x) x.blur(); }, 0);
    }, true);
    window.addEventListener('keydown', (e) => {
      if (!S || S.screen !== 'play' || document.body.dataset.screen !== 'play' || document.querySelector('.modal-back:not(.help)')) return;
      if (App.helpOpen()) return; // 4.0.1: the Guide is open: the keys are for it, not for the map behind it
      const a = document.activeElement;
      // where the key went, not what has focus now: a field may already have handled Enter and blurred itself
      const typing = isField(e.target) || isField(a);
      if (e.key === 'Escape') {
        // UI audit, group UI 4: one ladder for Esc, one rung a press
        if (cancelDrag()) return; // (VD1) what is in the hand goes back
        // VD2: in a field Esc only leaves the field (it also closed the open panel or let go of the token). The
        // Library's own search is the way out of the Library: there Esc goes on and closes it.
        if (typing && !(a && a.closest && a.closest('#drawer'))) { if (isField(a)) a.blur(); return; }
        if (Walls.key('escape')) return;
        if (Party.cancel()) return;
        if (ui.areaPts) { cancelArea(); return; }
        if (ui.tool === 'fog' && ui.fogShape === 'area') { setFogShape(ui.fogShapeBefore || 'brush'); return; }
        if (ui.markRoom) { ui.markRoom = false; refreshPop(); return; } // (YE25) // (YE23: with no corners, back to the shape that was in hand)
        if (fxPolyCancel()) return; // (11 Dec 2026: a Shape of Paint effect half clicked goes)
        if (endTrigAim()) return; // (VD5) a trigger waiting for a click on the map
        if (Net.cancel()) return; // (6 Dec 2026) the Netrun panel waiting for a click on the map
        if (trPaint) { spawnCancel?.(); trPaint = null; els.stage.classList.remove('tr-painting'); if (trCard) trCard.refresh(); return; } // (18 Dec 2026: the brush for where things spawn in is put down)
        if (ui.drawer && ui.drawer.purpose === 'spawn') { if (!Drawer.closeLook()) Drawer.cancel(); return; } // (the library open beside the Travel card: it goes first)
        // VD4, YU15.3: an Esc that closes anything leaves the Spotlight on the TV on; it has its own rung below
        if (Radial.isOpen) Radial.close();
        else if (menuOpen()) closeMenu();
        else if (tokGridOpen()) closeTokGrid(); // (the right-click's list)
        else if (tokCardOpen()) closeTokCard(); // (audit TOKEN-11: the card beside the sheet, before the sheet)
        else if (sheetFold && sheetFor === sheetFold.id) { sheetFold = null; placeCard(); } // (a part folded out: Esc folds it back, the sheet stays)
        else if (App.helpOpen()) App.toggleHelp(false);
        else if (ui.momentAim) aimMoment(null);
        else if (ui.align) stopAlign();
        else if (ui.aimFrom) { ui.aimFrom = null; updateGhost(); renderTopbar(); }
        else if (Tools.routeEnd()) { /* (Beta 3.11) the route being drawn ends here */ }
        else if (strayPick()) dropStrayPick(); // (VA5: a sheet opened by right-click with another tool in hand)
        else if (Floats && mouseAt && Floats.at(mouseAt.x, mouseAt.y)) Floats.hide(Floats.at(mouseAt.x, mouseAt.y)); // (UI audit VH1, Glinn: Esc closes a Toolbox panel only while the mouse is over it)
        else if (flCard && flSide) { flCard.depth = false; ui.flSel = null; flCard.refresh(); } // (audit MENU-13: a floor's card goes first, the panel stays)
        else if (trCard && trSide) { if (ui.trOpen === 'asset' && ui.trPart) ui.trPart = null; else ui.trOpen = null; trCard.refresh(); } // (and what the Travel card has put out beside it: Esc puts it back)
        else if (closeFloorCard()) { /* (Floors) the card of the floors closes first */ }
        else if (closeTravelCard()) { /* (travel maps) and the card of travel */ }
        else if (popId === 'spell' && els.pop.querySelector('.sp-dock:not([hidden]):not([inert])')) {
          els.pop.querySelector('.sp-dock:not([hidden]):not([inert])')._dismiss();
        }
        else if (popId === 'grid' && ui.gridCard) gridShowCard(null);
        else if (popId === 'fx' && (ui.selFx || ui.selFxs.length)) selectFx(null); // (VD3: a picked effect is let go first, as its tip says; the panel stays)
        else if (ui.tool === 'oldschool' && ui.os && (ui.os.lightSel && popId === 'oldschool' || ui.os.pick)) { OS.leaveTool(); if (popId === 'oldschool') openPop('oldschool'); } /* (1 Jan 2027: and a picked wall, room, pillar or stairs) */ // (YH18: in Draw too a picked light is let go first; the panel stays)
        else if (popId === 'fx' && (ui.fxFly || ui.wxOpen) && document.querySelector('.fx-fly')) { ui.fxFly = false; ui.wxOpen = null; openPop('fx'); } // (YF15: an open settings card goes first)
        else if (popId && foldNow && els.pop.querySelector('.fold-fly:not(.out)')) foldShut(); // (review 14 Dec, point 8: a fold's card goes first)
        else if (popId) closePop();
        else if (route && !ui.drawer && !ui.selAsset && !ui.selected) endRoute(); // (as its Done)
        else if (ui.drawer && Drawer.closeLook()) { /* (YR1) the big look at a file closes first */ }
        else if (ui.drawer) Drawer.cancel();
        else if (groupPick()) letPicksGo();
        else if (ui.selected) { ui.selected = null; view.setSelected(null); placeCard(); }
        else if (ui.selSpell) selectSpell(null);
        else if (ui.selFx || ui.selFxs.length) selectFx(null);
        else if (ui.selAsset) selectAsset(null);
        else if (ui.selMark) Tools.selectMark(null);
        else if (ui.selSec && ui.tool === 'select' && secOf(ui.selSec)) selectSec(null); // (audit YJ15: its sheet and outline go)
        else if (!typing && Tools.spotOn()) Tools.spotOff(); // (YU15.3: the Spotlight goes only on an Esc that closed nothing else)
        else if (!typing && ui.tool !== 'select') setTool('select'); // N8 (open point): nothing else to close: back to Select (as the Toolbox's tip says)
        if (typing) a.blur();
        return;
      }
      // UI audit VC2: Ctrl K from anywhere, also while the keyboard is in a field (the Library opens with its search focused)
      if (typing && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); Search.focus(); return; }
      if (typing) return;
      if ((e.key === 'PageUp' || e.key === 'PageDown') && !e.ctrlKey && !e.metaKey && !e.altKey && Net.key(e.key === 'PageDown' ? 1 : -1)) { e.preventDefault(); return; } // (6 Dec 2026: the runner a floor down or up)
      if ((e.key === 'PageUp' || e.key === 'PageDown') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && editFloor()) { e.preventDefault(); floorGo(e.key === 'PageUp' ? 'up' : 'down'); return; } // (Floors: up and down a floor)
      if (!e.ctrlKey && !e.metaKey && (e.key.length === 1 || e.key === 'Enter') && Date.now() - typedAt < 900) return;
      let k = e.key.toLowerCase();
      // VB3: a key held a moment too long fires once (Enter skipped fighters, B made Blackout flicker, a number played
      // its Hotbar slot again and again). What is meant to repeat still does.
      if (e.repeat && e.key !== ' ' && !(/^Arrow/.test(e.key) || '[]+-=_'.includes(e.key) || /^Bracket/.test(e.code) || e.key === 'Backspace' || ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')))) {
        if (/^(Tab|Enter|F\d+)$/.test(e.key)) e.preventDefault();
        return;
      }
      // VB4: [ and ] also where they sit on a keyboard that prints something else there (ü and ¨ on a Swiss one), and as
      // printed with AltGr, which arrives as Ctrl + Alt
      const altGr = !!(e.getModifierState && e.getModifierState('AltGraph'));
      const odd = e.key === 'Dead' || (e.key.length === 1 && e.key.charCodeAt(0) > 126);
      const bare = !e.ctrlKey && !e.altKey && !e.metaKey;
      const bracket = e.key === '[' || e.key === ']' ? e.key : odd && bare && e.code === 'BracketLeft' ? '[' : odd && bare && e.code === 'BracketRight' ? ']' : null;
      if (bracket && !ui.drawer) k = bracket;
      if ((e.ctrlKey || e.metaKey) && !(bracket && altGr)) {
        // (UI audit VG1: with something half drawn, Ctrl Z takes back its last corner and nothing else: it used to drop
        // a fog area and undo the fog step before it, on the TV)
        if (k === 'z' && !e.shiftKey && inInit && document.querySelector('.fp[data-id="init"]:not(.hidden)')) { e.preventDefault(); cmd('init.restore', {}).then((r) => { if (r) toast(r.ok ? r.label : r.error || 'Nothing to undo in the turn order', { ms: 2000 }); }); }
        else if (k === 'z' && !e.shiftKey) { e.preventDefault(); if (!(areaBack() || fxPolyBack() || Walls.back() || OS.back())) undoStep('undo'); }
        else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); undoStep('redo'); }
        else if (k === 'd' && ui.selected) { // (YD28: a player's token is there once: no copy)
          e.preventDefault(); const l = layer(ui.selected); const pc = l && pcOf(l);
          if (pc) toast(`${pc} is on the map once: no copy`, { ms: 2000 }); else if (l) duplicateToken(l);
        } else if (k === 'd' && ui.selSec && secOf(ui.selSec)) { e.preventDefault(); dupSec(secOf(ui.selSec)); } // (YD28: a security piece too)
        // I3: Ctrl K: the command search
        else if (k === 'k' && !e.shiftKey && !e.altKey) { e.preventDefault(); Search.focus(); }
        else if (k === 'v' && !e.shiftKey && !e.altKey) { e.preventDefault(); pastePicture(); } // (25 Dec 2026)
        // Ctrl + 1 to 9: the Spotify moods
        else if (/^Digit[1-9]$/.test(e.code) && !e.shiftKey && !e.altKey) { e.preventDefault(); Spot.playNumber(Number(e.code.slice(5))); }
        // I8: Ctrl + Shift + 1 to 9: the starred Soundboard sounds (Alt + 1 to 9 open a map of this chapter, Shift + 1 to 9 the starred screen effects)
        else if (/^Digit[1-9]$/.test(e.code) && e.shiftKey && !e.altKey) { e.preventDefault(); TB.playStarredSound(Number(e.code.slice(5))); }
        return;
      }
      // VB6: the Library is open: what is typed goes into its search. (After a click on a folder the letters were the
      // map's shortcuts: "c" closed the Library and opened Fog, T sent the map, Delete removed the token behind it.)
      if (ui.drawer) {
        if (Drawer.key(e)) { e.preventDefault(); return; } // (YR4: arrows walk the cards and never nudge the token behind; Space looks)
        const box = document.querySelector('#drawer .lib-search');
        const fires = /^(Digit|Numpad)[0-9]$/.test(e.code) || e.code === 'KeyB'; // (YB12: Blackout and the hotbar keys fire also with the Library open)
        if (box && k === 'l' && !e.shiftKey && !e.altKey && (!box.value || Drawer.fresh)) { e.preventDefault(); Drawer.toggle(); return; } // (YR7: L, L opens and closes it)
        if (box && e.key.length === 1 && !e.altKey && !fires) { Drawer.closeLook(); box.focus({ preventScroll: true }); return; } // (the key itself then lands in the field)
        if (e.key === 'Delete' || e.key === 'Backspace' || e.key === 'Enter' || e.key === 'Tab') return;
      }
      if (e.key === ' ') { spaceDown = true; document.body.classList.add('space-held'); e.preventDefault(); return; } // (space-held: the hand shows before the press, UI audit VK10)
      // UI audit VK9: the arrow keys nudge what is picked: a token one square (one undo step for a burst of presses),
      // an asset one pixel (Shift: ten)
      if (/^Arrow/.test(e.key) && S.map && !e.ctrlKey && !e.altKey) {
        const ax = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; const ay = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
        if (Walls.nudge(ax, ay, e.shiftKey)) { e.preventDefault(); return; } // (YC34) a picked wall: half a square, Shift a pixel
        // (YD28) also with another tool in hand, while the token's sheet is open
        const tk = (ui.tool === 'select' || ui.tool === 'token' || ui.pickAny || (sheetFor === ui.selected && sheetEl && sheetEl.classList.contains('on'))) && ui.selected ? layer(ui.selected) : null;
        if (tk && tk.role === 'token') {
          e.preventDefault();
          const g = grid();
          const st = Geom.isHex(g) ? Geom.hexStep(g, shownAt(tk), ax, ay, tk.size) : null; // (4.1: the group goes the way its lead goes)
          for (const x of [tk, ...groupOf(tk.id)]) { const o = shownAt(x); const b = st && Geom.snap(g, o.x, o.y, x.size); const q = st ? { x: b.x + st.dx, y: b.y + st.dy } : nudgeTo(g, o, ax, ay); cmd('layer.update', { id: x.id, x: round(q.x, 4), y: round(q.y, 4), coalesce: `nudge-${tk.id}` }); } // (audit TOKEN-2: from where it shows; D5: the group too, one undo step)
          return;
        }
        // (YD28) a picked party marker walks one square, as a token; (YE32) picked with Select it is the panel's party too
        const pm = ui.selFx && !ui.selFxs.length ? fxOf(ui.selFx) : null;
        if (pm && pm.preset === 'party' && !pm.eye) {
          if (ui.tool === 'select') ui.party.sel = pm.id;
          if (Party.key(e, pm.id)) { e.preventDefault(); return; }
        }
        const as = ui.tool === 'asset' && ui.selAssets.length ? ui.selAssets.map(layer).filter(Boolean) : [];
        if (as.length) {
          e.preventDefault();
          const st = (e.shiftKey ? 10 : 1) / (view.ppi * zoom() * view.cam.s);
          cmd('layer.many', { patches: as.map((x) => ({ id: x.id, x: round(x.x + ax * st, 4), y: round(x.y + ay * st, 4) })), coalesce: 'nudge-assets' });
          return;
        }
        // (YF15) a picked placed effect (or several) as an asset: a pixel, Shift ten; one undo step for a burst
        const fs = ui.tool === 'fx' ? (ui.selFxs.length ? ui.selFxs : ui.selFx ? [ui.selFx] : []).map(fxOf).filter((f) => f && f.kind !== 'region' && !f.attachTo && Number.isFinite(f.x)) : [];
        if (fs.length) {
          e.preventDefault();
          const st = (e.shiftKey ? 10 : 1) / (view.ppi * zoom() * view.cam.s);
          cmd('fx.many', { cmd: 'fx.update', patches: fs.map((f) => ({ id: f.id, x: round(f.x + ax * st, 4), y: round(f.y + ay * st, 4) })), coalesce: 'nudge-fx' });
          return;
        }
      }
      // F1 to F8: the snapshots of the map on the table (or of this one); maps without any: the older cues
      // (VB11: not with Alt or Shift: Alt + F4 played snapshot 4)
      if (/^F[1-8]$/.test(e.key) && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        const n = Number(e.key.slice(1));
        Snaps.playBy({ n }).then((r) => {
          if (r && (r.ok || r.canceled)) return;
          const cq = Show.cues().find((x) => x.slot === n);
          if (cq && r && r.none) Show.playCue(cq);
          else toast(r && r.error ? `${r.error} (Toolbox → Snapshots)` : `No snapshot ${n}`, { ms: 2200 });
        });
        return;
      }
      if (e.key === '/' && !e.ctrlKey && !e.altKey && !/^Digit/.test(e.code)) { e.preventDefault(); Search.focus(); return; } // (I3: the command search)
      // Shift + 1 to 9: the starred moments (+ and − keep sizing a spell, on keyboards where they need Shift)
      if (e.shiftKey && /^Digit[1-9]$/.test(e.code) && !(ui.tool === 'spell' && /^[+\-=_]$/.test(e.key))) {
        e.preventDefault();
        const d = Show.starredList()[Number(e.code.slice(5)) - 1];
        if (d) Show.play(d.id); else toast(`No starred effect ${e.code.slice(5)}`, { ms: 2200 }); // (YB14: short words; the tips tell the rest)
        return;
      }
      if (e.key === 'Tab') { // (YS21: inside a panel, menu or the Library, Tab walks to the next control; on the map it folds the bar)
        if (a && a !== document.body && a.closest && a.closest('#pop, .fp, #menu, .modal, #drawer')) return;
        e.preventDefault(); toggleRoster(); return;
      }
      if (e.key === '?') { App.toggleHelp(); return; }
      // Alt + 1 to 9: a map of this chapter
      if (e.altKey && /^Digit[1-9]$/.test(e.code)) {
        e.preventDefault();
        const ch = viewChapter();
        const m = ch && ch.maps.filter((x) => floorShown(x, ch))[Number(e.code.slice(5)) - 1]; // (the tiles shown: a stack is one)
        if (m) cmd('edit.open', { id: m.id });
        return;
      }
      // 1 to 0: the hotbar (VB4: the number pad too, while it types numbers)
      if (!e.altKey && !e.shiftKey && (/^Digit[0-9]$/.test(e.code) || (/^Numpad[0-9]$/.test(e.code) && /^[0-9]$/.test(e.key)))) {
        e.preventDefault();
        const n = Number(e.code.slice(-1));
        if (Hot) Hot.press(n === 0 ? 9 : n - 1); // (YB14: also before the first map; what needs a map says so)
        return;
      }
      if (!S.map) return;
      // the party walks one square with the arrow keys
      if (ui.tool === 'party' && /^Arrow/.test(e.key)) { if (Party.key(e)) e.preventDefault(); return; }
      if (e.altKey && !bracket) return; // (Alt + a letter is no shortcut of the map: Alt + T sent it, Alt + B blacked out the TV)
      switch (k) {
        case 'v': setTool('select'); closePop(); break;
        case 'u': setTool('party'); if (popId !== 'party') openPop('party'); break;
        case 'm': if (popId !== 'map') openPop('map'); break; // (YC6; Glinn, 22 Dec 2026: only the map's look opens. The Map tool comes from the rail: with it in hand the next drag moved the TV's picture)
        case 'r': ui.fogMode = 'reveal'; setTool('fog'); if (popId !== 'fog') openPop('fog'); break;
        case 'c': ui.fogMode = 'cover'; setTool('fog'); if (popId !== 'fog') openPop('fog'); break;
        case 'e': // (YF22: E again, with Effects open, switches between Select and the effect in hand)
          if (ui.tool === 'fx' && popId === 'fx' && (fxGroup() === 'elements' || fxGroup() === 'lights' || indoors())) { fxPolySettle(); setFxSel(!ui.fxSel); break; }
          setTool('fx'); if (popId !== 'fx') openPop('fx'); break;
        case 'a': setTool('spell'); if (popId !== 'spell') openPop('spell'); break;
        case 's': setTool('asset'); if (popId !== 'asset') openPop('asset'); break;
        case 'p': case 'd': {
          const t = k === 'p' ? 'point' : 'draw';
          if (k === 'p' && e.shiftKey) { if (ui.tool !== 'point') setTool('point'); Tools.setMode('point', 'measure'); if (popId !== 'point') openPop('point'); renderRail(); break; } // (YI29: Shift + P: the ruler in one key)
          if (k === 'p' && ui.tool !== 'point' && ui.point && ui.point.mode === 'spot') Tools.setMode('point', 'ping'); // (YI29: P never opens on the Spotlight)
          if (ui.tool === t) { const name = Tools.cycle(t); renderRail(); if (name) toast(name, { ms: 1200 }); } else { setTool(t); if (popId !== t) openPop(t); }
          break;
        }
        case 'n': setTool('token'); if (popId !== 'token') openPop('token'); break;
        case 'w':
          if (ui.tool === 'walls') { const name = Walls.cycle(); if (name) toast(name, { ms: 1200 }); } else { setTool('walls'); if (popId !== 'walls') openPop('walls'); }
          break;
        case 'y': // YH13 (audit 12 Dec 2026): Draw; pressed again, the next tool of its open group
          if (!S.map.os) { toast('Draw is for drawn maps', { ms: 1600 }); break; }
          if (ui.tool === 'oldschool') { if (drag && OS.owns(drag.kind)) cancelDrag(); if (e.shiftKey) { OS.dipKey(); break; } /* (26 Dec 2026: Shift + Y, the pipette; with a tool that has none: nothing) */ const name = OS.cycle(); if (popId === 'oldschool') openPop('oldschool'); if (name) toast(name, { ms: 1200 }); } else { setTool('oldschool'); if (popId !== 'oldschool') openPop('oldschool'); }
          break;
        case 'o': if (e.shiftKey) { TB.togglePanel('handouts'); renderRail(); } else togglePop('talk'); break; // (YK25: Shift + O, Handouts)
        case 'q': if (popId === 'toolbox') closePop(); else { ui.tb = 'home'; openPop('toolbox'); } break;
        case 'i': TB.togglePanel(e.shiftKey ? 'chars' : 'init'); break;
        case 'x': Tools.tableMarks(); setTool('mark'); if (popId !== 'mark') openPop('mark'); else refreshPop(); break; // (N7)
        case 'j': if (e.shiftKey) { TB.togglePanel('notes'); renderRail(); break; } // (YK25: Shift + J, the Session log)
          Tools.noteMode(); setTool('mark'); if (popId !== 'mark') openPop('mark'); else refreshPop(); break; // (Third Builder (third-marks-tool): a note only you see, in Marks)
        case 'enter':
          if (a && a !== document.body && (a.tagName === 'BUTTON' || a.getAttribute('role') === 'button')) break; // Enter on a focused button (or pad: VB1) presses that, and nothing else
          e.preventDefault();
          if (Walls.key('enter')) break; // ends a line of walls
          if ((ui.tool === 'fog' || ui.tool === 'grid') && finishArea()) break; // ends an area (11 Dec 2026: or the Grid's Shape)
          if (ui.tool === 'fx' && fxPolyClose()) break; // (11 Dec 2026) closes a Shape of Paint effect
          if (e.shiftKey && S.init && S.init.running) { Tools.prevTurn(); break; } // (YI35.2: Shift + Enter goes back one turn)
          if (ui.tool === 'walls' || ui.tool === 'fog' || ui.tool === 'oldschool') { // (VB7: with these in hand Enter finishes what is half drawn; with nothing half drawn it does nothing, not "next turn")
            if (S.init && S.init.running && !enterSaid.has(ui.tool)) { enterSaid.add(ui.tool); toast(`Enter finishes ${{ walls: 'Walls', fog: 'Fog', oldschool: 'Draw' }[ui.tool]} shapes. Next turn: the fight row`, { ms: 3500 }); } // (YI35.1: said once per tool)
            break;
          }
          // (YU15.1) outside a fight, with no rounds counted, the first Enter only asks; a second within 3 s counts
          if (!(S.init && S.init.running) && S.combat && S.combat.n == null && performance.now() - enterAskAt > 3000) { enterAskAt = performance.now(); toast('Count rounds? Enter again', { ms: 3000 }); break; }
          enterAskAt = -1e9;
          Tools.nextRound();
          break;
        case 'l': if (e.shiftKey) Drawer.setFull(!(Drawer.isOpen && Drawer.full)); else Drawer.toggle(); break; // (YR47: Shift L toggles full screen)
        case 'k': togglePop('layers'); break;
        case 'g': // (YC37) Shift + G opens Grid as the other Build panels open on a letter; G shows or hides the grid, and says so
          if (e.shiftKey) { if (ui.tool !== 'grid') pickGrid(); if (popId !== 'grid') openPop('grid'); break; }
          cmd('grid.update', { show: !S.map.grid.show }); toast(S.map.grid.show ? 'Grid off' : 'Grid on', { ms: 1200 });
          break;
        case 'f': if (e.shiftKey && route) routeFit(); else if (e.shiftKey) fitAll(); else view.fit(); break;
        case 't': sendByKey(e.shiftKey); break; // (audit YO19: Shift+T with a quick fade)
        case 'b': if (S.table.open) cmd(e.shiftKey ? 'sound.quiet' : 'table.blackout'); else toast('The table is closed', { ms: 1600 }); break; // (VB10: a word instead of nothing; YL38: Shift + B mutes, beside Blackout's B)
        case '+': case '=': case '-': case '_': {
          const picked = (ui.tool === 'spell' || ui.tool === 'select') && spellOf(ui.selSpell); // (YI32: a picked area grows or shrinks, without sound, along the ruleset's sizes)
          if (picked) { const v = stepIn(SIZES(), picked.size, k === '+' || k === '=' ? 1 : -1); if (v !== picked.size) cmd('spell.update', { id: picked.id, size: v, coalesce: `spell-size-${picked.id}`, stepLabel: 'Size' }).then(() => toast(`${picked.name}: ${Geom.dist(v)}`, { ms: 1000 })); }
          else if (ui.tool === 'spell') setSpell({ size: stepIn(SIZES(), ui.spell.size, k === '+' || k === '=' ? 1 : -1) });
          break;
        }
        case '[': case ']':
          if (ui.tool === 'asset') {
            const a = ui.selAsset && layer(ui.selAsset);
            if (ui.selAssets.length > 1) cmd('layer.many', { patches: ui.selAssets.map(layer).filter(Boolean).map((x) => ({ id: x.id, w: round(x.w * (k === ']' ? ASSET_STEP : 1 / ASSET_STEP), 3) })), coalesce: 'size-many' });
            else if (a) cmd('layer.update', { id: a.id, w: round(a.w * (k === ']' ? ASSET_STEP : 1 / ASSET_STEP), 3), coalesce: `size-${a.id}` });
            else if (ui.assetTab === 'living') { livingResize(k === ']' ? 1 : -1); updateAssetGhost(); }
            else { ui.assetCells = clamp(ui.assetCells + (k === ']' ? 0.25 : -0.25), 0.25, 8); updateAssetGhost(); }
          } else if (ui.tool === 'fx') { // (YF14: what is in hand: a picked effect as its wheel, Place's Size, else the brush)
            const up = k === ']'; const pf = ui.selFx ? fxOf(ui.selFx) : null;
            if (pf && pf.kind === 'sound') cmd('fx.update', { id: pf.id, reach: clamp(Math.round(pf.reach) + (up ? 1 : -1), 1, 40), coalesce: `reach-${pf.id}` }); // (Map sounds)
            else if (!pf && ui.fxMode === 'sound') { const H = sndHand(); H.reach = clamp((H.reach ?? sndKind(H.kind).reach) + (up ? 1 : -1), 1, 40); }
            else if (pf && pf.kind === 'region') cmd('fx.update', { id: pf.id, intensity: round(clamp((pf.intensity ?? 1) + (up ? 0.2 : -0.2), 0.2, 2), 2), coalesce: `str-${pf.id}` });
            else if (pf && pf.kind === 'emitter' && !Fixtures.isLight(pf)) cmd('fx.update', { id: pf.id, r: round(clamp(pf.r * (up ? 1.25 : 0.8), 0.1, 8), 3), coalesce: `size-${pf.id}` });
            else if (!pf && !ui.fxSel && ui.fxMode === 'place') { ui.look.size = round(clamp((ui.look.size || 1) + (up ? 0.1 : -0.1), 0.4, 3), 2); saveLooks(); }
            else ui.paintIn = clamp(ui.paintIn + (up ? BRUSH.step : -BRUSH.step), BRUSH.min, BRUSH.max);
          }
          else if (ui.tool === 'oldschool') { OS.brushStep(k === ']' ? 1 : -1); break; } // (UI audit VF5: in Draw they set Draw's brush; they changed the Fog brush unseen)
          else if (ui.tool === 'grid') ui.gridIn = clamp(ui.gridIn + (k === ']' ? BRUSH.step : -BRUSH.step), BRUSH.min, BRUSH.max); // (11 Dec 2026)
          else if (ui.tool === 'fog') ui.brushIn = clamp(ui.brushIn + (k === ']' ? BRUSH.step : -BRUSH.step), BRUSH.min, BRUSH.max);
          else break; // (YE16: with any other tool in hand they change nothing, not the Fog brush unseen)
          refreshPop(); updateBrushCursor();
          break;
        case 'h': if (toggleSelHidden() === false) toast('Nothing picked to hide', { ms: 1400 }); break; // (VB10)
        case 'delete': case 'backspace':
          if (Walls.key(k)) break;
          if (areaBack()) break;
          if (fxPolyBack()) break; // (11 Dec 2026)
          if ((groupPick() || { k: 'toks' }).k !== 'toks') break; // (the card is about doors or lights: the tokens picked with them stay)
          if (ui.selected && groupOf(ui.selected).length) { const ids = [ui.selected, ...groupOf(ui.selected).map((l) => l.id)]; undoable('layer.removeMany', { ids }); }
          else if (ui.selected) removeToken(ui.selected); // (YD24)
          else if (ui.selMark) Tools.removeSelected();
          else if (ui.selSec && ui.tool === 'select' && secOf(ui.selSec)) { const id = ui.selSec; selectSec(null); undoable('mark.remove', { id }); } // (8 Dec 2026)
          else if (ui.selAssets.length > 1) { undoable('layer.removeMany', { ids: ui.selAssets.slice() }); setAssetSelection([]); }
          else if (ui.selAsset) undoable('layer.remove', { id: ui.selAsset });
          else if (ui.selSpell) undoable('spell.remove', { id: ui.selSpell });
          else if (ui.selFxs.length > 1) { const ids = ui.selFxs.slice(); setFxSelection([]); undoable('fx.many', { cmd: 'fx.remove', ids }); } // (XA7)
          else if (ui.selFx) { const id = ui.selFx; selectFx(null); undoable('fx.remove', { id }); } // (bug hunt GM7, 30 Nov 2026: let go first, as its bin button does, so the effect that was in hand is in hand again)
          else if (k === 'delete' && !e.defaultPrevented) toast('Nothing picked', { ms: 1400 }); // (YT11.5: an answer, as H gives)
          break;
        default:
      }
    });
    window.addEventListener('keyup', (e) => { if (e.key === ' ') { spaceDown = false; document.body.classList.remove('space-held'); } });
    window.addEventListener('blur', () => { spaceDown = false; document.body.classList.remove('space-held'); cancelDrag(); }); // (N4: Space let go in another window: no stuck pan; VD1: nor a token stuck to the mouse)
  }

  // Away from the maps (the campaign page, the start screen) the GM's map stops drawing and its videos pause,
  // so the page stays smooth; back on the maps it plays on.
  let active = true;
  function setActive(on) {
    if (on === active) return;
    active = on;
    if (view) view.setPlaying(on && !mapTable);
  }
  // Beta 3.12: while the Map table (the Cartographer's window) is open, the battlemap behind it rests: nothing of it
  // is drawn or played, so the world map has the computer to itself. Closed, it plays on.
  let mapTable = false;
  function restForMapTable() {
    const shown = !!(Floats && Floats.isOpen('atlas'));
    if (!shown && AtlasP.isOpen()) AtlasP.closed();
    const on = shown && !Floats.isFolded('atlas'); // (audit YP23: folded, the battlemap plays again)
    if (on === mapTable) return;
    mapTable = on;
    if (view) view.setPlaying(active && !on);
  }

  return {
    selectAsset, // (17 Dec 2026: the self-test picks an asset as a click does, for Travel assets' Add)
    loopNews, // (4 Dec 2026: the loop recorder's news)
    askCloseTable, // (YT20.1: Options → TV asks the same question)
    openMissing: () => openMissing(), // (YQ5: Tablescape settings → Table check → Find them)
    _classify: (path, kind, name, hasBg) => classify(path, kind, name, hasBg), // (self-test, YB2: the guess for a file dropped from Explorer)
    _dropAs: async (path, kind, role, name, ours, big) => { const pt = viewCenter(); const put = await dropAsset(path, kind, role, pt, name, true); dropSaid(name, path, kind, role, put, pt, S.editMapId, ours, big); }, // (self-test, YR20: as a file dropped from Explorer)
    helpSections, showToolHint, mount, update, patch, patchStats, setActive, setTool, openPop, closePop, Drawer, view: () => view, ui, state: () => S,
    cliffs: (now) => { if (now != null) cliffPillNow = !!now; return { waiting: cliffWait ? cliffWait.els.length : 0, pill: cliffPill.shown, text: cliffPill.text, tints: document.querySelectorAll('.stroke-tint').length }; }, // (10 Dec 2026, the self-test: a painted cliff being drawn)
    openMissing: () => openMissing(), // (YT11.1: Campaign settings has a Missing files row)
    undoable, openFxRadial: (id, x, y) => fxRadial(fxOf(id), x, y), // (self-test: N1, N9)
    offTable: () => [...offTable().entries()].map(([id, o]) => ({ id, ...o })), fitAll, aimMoment, Show, get TB() { return TB; }, get Floats() { return Floats; }, get Atlas() { return AtlasP; },
    simFps: (r) => { const n = typeof r === 'number' ? r : r.fps; ui.tableFps = n; ui.fpsSimAt = Date.now(); fpsWatch(n, r.hitches || 0, r.heavy || null); }, bigPreview, setPreviewWidth,
    openRadial, startAlign, finishAlign, alignGrid, castAt, cast, spellFromPointer, setSpell, pickSpell, oneInch, fitView, selectFx: (id) => selectFx(id),
    get Snaps() { return Snaps; }, get Trig() { return Trig; }, get Search() { return Search; }, get Hot() { return Hot; }, get OS() { return OS; }, captureMap, hotRun, askDoValue, hotLive: (it) => hotLive(it), pinnable: (id) => !UNPINNED.has(id),
    hotActions: () => Object.keys(DO_HOT).map((k) => doHot(k)), // (for the self-test: every single action)
    holdBake: (on) => { bakeHeld = !!on; if (!on && S && S.map) maybeBakeFog(S.map); },
    tokPref: (k) => Tools.tokPref(k), setTokPref: (k, v) => Tools.setTokPref(k, v), // 4.10: Options → Tokens
  };
})();
