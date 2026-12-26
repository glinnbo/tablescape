// The table window: what the players see. Nothing to click, nothing to read.
// Keeps the live map playing, preloads the map the GM is preparing (paused),
// and changes maps under a sweep of ink (or with a crossfade) when a new map is sent.
'use strict';

const Table = (() => {
  const FADE_MS = 800;
  let stage; let black; let calib; let timer; let overlays; let testEl; let dice; let show; let atlas;
  // Sound is played by the sound window (sound-engine.js, its own process); the table only asks it
  // for thunder after a lightning flash and for the countdown's pulses and chimes.
  const events = { strikes: 0, thunders: 0 };
  const views = new Map(); // mapId -> { view, layer }
  const prepStats = { prepKept: 0, prepSet: 0, patches: 0, states: 0 }; // (WE3: states that left the hidden map as it was, and ones that set it up)
  let liveId = null;
  let below = null; // (Floors, first try) the floor below the map on the table (floors.js)
  let last = null;

  function start() {
    document.body.classList.add('table');
    const root = document.getElementById('table-root');
    root.hidden = false;
    stage = document.getElementById('table-stage');
    below = new FloorBelow.Stack(stage);
    black = document.getElementById('table-black');
    calib = document.getElementById('table-calib');
    testEl = document.getElementById('table-test');
    timer = Countdown.mount(document.getElementById('table-timer'));
    overlays = TableOverlays.mount(document.getElementById('table-overlays'));
    show = TableShow.mount(document.getElementById('table-show')); // Beta 3.2: a token shown to the table
    atlas = TableAtlas.mount(document.getElementById('table-atlas'), { onThunder: (f) => thunder(0.5 + Math.random() * 1.6, 0.55 + 0.25 * Math.min(1, f.size || 1)) }); // Beta 3.11: a world or regional map over the battlemap
    // dice, the wheel of luck, death saves (dice-fx.js); their sounds come from the sound window
    dice = DiceFX.mount(document.getElementById('table-dice'), { sound: (name, args) => window.ts.soundEvent({ kind: 'synth', name, args }) });
    window.ts.onEvent(onEvent);
    window.ts.onTableState(apply);
    window.ts.onFog((d) => { SceneView.fogDelta(d, [...views.values()].map((x) => x.view).concat(below ? below.views() : [])); if (below) below.fogOf(d.mapId); });
    window.ts.onDrag((d) => { const v = views.get(d.mapId); if (v) v.view.dragLive(d.id, d.x, d.y, true, d.at); }); // Prototype 14
    window.ts.onPatch((d) => { const v = d.mapId === liveId ? views.get(d.mapId) : null; if (v) { v.view.patch(d.kind, d.items, d.value, d); prepStats.patches++; } }); // (Speed 5, WE1: a thing moved, alone)
    window.ts.onView((d) => { const v = views.get(d.mapId); if (v) v.view.setViewLive(d.view); if (d.mapId === liveId && below && below.on) below.follow(d.view, v ? v.view.cam : null, !!d.stack); /* (Floors: the floor below moves with it; with the table's frame, the whole stack) */ if (atlas) atlas.viewLive(d); }); // 4.4: the map moving
    window.ts.onPing((p) => { const v = views.get(liveId); if (v && p.mapId === liveId) v.view.ping(p); });
    // 4.11.1: the room lights' picture of the table, drawn here when main asks (a capture of the window made it flicker)
    // K5 (open point): the layers (on the graphics card) are composed on a canvas there too, copied once into a small
    // one for reading, and read once: drawing them straight into a read-back canvas stalled the drawing every 0.7 s
    const amb = document.createElement('canvas'); const ambRead = document.createElement('canvas');
    window.ts.onAmbSample(() => {
      const w = 32; const hh = Math.max(8, Math.round((32 * (innerHeight || 9)) / (innerWidth || 16)));
      for (const c of [amb, ambRead]) if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; }
      const g = amb.getContext('2d');
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      g.fillStyle = '#000'; g.fillRect(0, 0, w, hh);
      const lv = views.get(liveId);
      if (atlasId && atlas && !(last && last.blackout)) atlas.sample(g, w, hh); // (Beta 3.12: a world map on the TV colours the room)
      else if (lv && !(last && last.blackout)) {
        lv.view.ambientSample(g, w, hh);
        // the map dimmed behind Talk, a handout or the break screen
        const st = document.getElementById('table-stage');
        if (st && st.classList.contains('soft')) { const dim = Number(st.style.getPropertyValue('--soft-dim')) || 1; if (dim < 1) { g.fillStyle = `rgba(0, 0, 0, ${1 - dim})`; g.fillRect(0, 0, w, hh); } }
      }
      let d = null;
      try {
        const rg = ambRead.getContext('2d', { willReadFrequently: true });
        rg.globalCompositeOperation = 'copy'; rg.drawImage(amb, 0, 0);
        d = rg.getImageData(0, 0, w, hh).data;
      } catch { window.ts.ambFrame(null); return; } // (a picture it may not read)
      const out = new Uint8Array(d.length); // in the order of a screen capture: blue, green, red
      for (let i = 0; i < d.length; i += 4) { out[i] = d[i + 2]; out[i + 1] = d[i + 1]; out[i + 2] = d[i]; out[i + 3] = 255; }
      window.ts.ambFrame({ w, h: hh, data: out });
    });
    SceneView.onResync = apply;
    // (29 Nov 2026) the pictures of the screen effects, before the first effect wants them
    { const go = () => Moments.preload(); if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 3000 }); else setTimeout(go, 1500); }
    window.ts.state().then(apply);
    measureFps();
    // the benchmark (bench.js) asks what the TV shows
    Bench.setStart(() => { const lv = views.get(liveId); if (lv) lv.view.animMeasureStart(); });
    Bench.setInfo(() => { const lv = views.get(liveId); return lv ? { anim: lv.view.animInfo(), motion: lv.view.animMeasureStop(), heavy: heaviest() } : null; });
    addEventListener('resize', () => { if (last) { drawCalibration(last); overlays.set(last, last.view); } });
  }

  function ensureView(map, viewInfo, playing) {
    let v = views.get(map.id);
    if (!v) {
      const layer = document.createElement('div');
      layer.className = 'tv-layer';
      stage.appendChild(layer);
      const view = new SceneView(layer, { gm: false });
      view.playing = playing;
      if (prepMove) view.prepareMove(true); // 4.8
      view.on('render', () => { if (view.map?.id === liveId) { FloorBelow.hole(view, !!(last && last.below)); if (below && below.on) below.camera(view.cam); } }); // (Floors: its holes; the floors below where it lies, also after the window changed size)
      view.on('thunder', (f) => { if (view.map?.id === liveId) thunder(0.5 + Math.random() * 1.6, 0.55 + 0.25 * Math.min(1, f.size || 1)); });
      v = { view, layer };
      views.set(map.id, v);
    }
    // Prepare at this map's own resolution, including the first frame under the cover.
    const level = map.id === last?.prep?.id ? last.prepQuality : last?.quality;
    if (!v.view.map) v.view.setQuality(level, last?.perf);
    if (playing) v.view.retainBackground = true;
    v.view.setView(viewInfo);
    v.view.setMap(map);
    return v;
  }

  // ---- a map change (Glinn, 29 Nov 2026): the cover closes, the new map loads, the cover opens on a map that is ready ----
  // It used to open as soon as the map picture's file had arrived (not decoded, its assets, fog and living layer
  // still on their way), and Ink loaded the new map while it swept in: on a slower PC both the cover and the first
  // moments of the new map stuttered.
  const MAP_WAIT = 8000; // the longest the table stays covered for a map that does not get ready (a file that never loads)
  const CALM_MAX = 1500; // after that, the longest it waits for the TV to draw evenly again
  const changeStats = { runs: 0, ms: 0, ready: null, calm: null, loadedCovered: null, timedOut: 0, settled: null, open: null }; // settled: the state was applied before the cover opened; open: the TV's pictures while it opened
  // a few pictures of the TV in a row without a long gap: what was loaded has been drawn and is with the graphics card
  function calm(max = CALM_MAX, need = 3, limit = 45) {
    const t0 = performance.now(); let last = t0; let good = 0; let n = 0;
    return new Promise((resolve) => {
      const tick = (now) => {
        const gap = now - last; last = now; n++;
        if (n > 1) good = gap <= limit ? good + 1 : 0;
        if (good >= need || now - t0 >= max) resolve({ ms: Math.round(now - t0), frames: n, even: good >= need });
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }
  // The map being prepared is made ready all the way while it waits (SceneView.warm), a moment after it was set up and
  // never while a cover moves: then nothing heavy is left for the change itself.
  let warmT = 0;
  const coverIdle = () => !covering && Ink.debug().phase === 'idle' && (!Look || Look.debug().phase === 'idle');
  function warmSoon(id) {
    clearTimeout(warmT);
    const go = () => {
      const x = views.get(id);
      if (!x || id === liveId || last?.prep?.id !== id) return;
      if (!coverIdle()) { warmT = setTimeout(go, 1200); return; }
      x.view.warm().then((r) => { prepStats.warmed = (prepStats.warmed || 0) + 1; prepStats.warm = { id, ...r }; });
    };
    warmT = setTimeout(go, 500);
  }
  // how evenly the TV draws while the cover opens (the first 450 ms): for the self-test and for whoever measures next
  function watchOpen() {
    const o = { frames: 0, maxGap: 0, over50: 0, done: false }; changeStats.open = o;
    const t0 = performance.now(); let last = t0;
    const tick = (now) => { const gap = now - last; last = now; if (o.frames++) { if (gap > o.maxGap) o.maxGap = Math.round(gap * 10) / 10; if (gap > 50) o.over50++; } if (now - t0 < 450) requestAnimationFrame(tick); else o.done = true; };
    requestAnimationFrame(tick);
  }
  // The cover is shared: a battlemap and the world map may change under it at the same moment, and Options → Try
  // runs it too. It opens when the last of them is done.
  const holds = new Map();
  function closeCover(look, kind, name) { holds.set(look, (holds.get(look) || 0) + 1); return look.cover(kind, name); }
  function openCover(look) { const n = (holds.get(look) || 1) - 1; if (n > 0) { holds.set(look, n); return; } holds.delete(look); look.reveal(); }
  const lookOf = (kind) => (kind === 'ink' ? Ink : (Look || (Look = Looks.makeCover(stage))));
  // the views that are neither wanted on the table nor being prepared go (under a cover: at once, nobody sees it)
  function dropOthers(keepId) {
    for (const [id, x] of views) {
      if (id === keepId) continue;
      x.layer.classList.add('instant'); x.layer.classList.remove('shown', 'fading', 'warm');
      if (!spare(id)) { x.view.destroy(); x.layer.remove(); views.delete(id); } else x.view.setPlaying(false);
    }
  }
  // (audit YO7) waits for a map to be ready; should it take a while, the GM's status says "Loading on the table", and if
  // the TV gives up waiting, the GM reads that it opened without the map picture
  function readyTold(v, id, presenting = false) {
    if (v.view.map && !v.view.map.bg) return v.view.whenReady(1000).then(() => ({ ok: true, ms: 0, missing: [] })); // (Floors: an empty new floor has no picture to wait for, and nothing to complain about)
    let told = false;
    const t = setTimeout(() => { told = true; window.ts.cmd('table.loading', { id, on: true }); }, 600);
    return v.view.whenReady(MAP_WAIT, false, presenting).then((r) => { clearTimeout(t); if (told || !r.ok) window.ts.cmd('table.loading', { id, on: false, timedOut: !r.ok }); return r; });
  }
  // States that arrive while the table is covered are taken in here: the map that opens is the newest one.
  async function coverChange(look, kind) {
    covering = true; changeStats.runs++; changeStats.loadedCovered = null; changeStats.settled = false;
    const ovRoot = document.getElementById('table-overlays');
    ovRoot.classList.add('map-cover'); // (audit YO13) the old map's turn order and handouts fade out while the cover closes
    const t0 = performance.now();
    try {
      // (audit YO6) a cover still opening from the change before finishes first: closing it again at once rebuilt it from
      // the edges, and for a frame the wrong map stood there with no cover at all
      for (let i = 0; i < 80 && look.debug().phase === 'revealing'; i++) await new Promise((k) => setTimeout(k, 50));
      await closeCover(look, kind, last.live ? last.live.name : '');
      for (let turn = 0; turn < 5; turn++) {
        const want = last.live;
        // covered: the old map goes before the new one loads (the TV does not hold both, its memory is free for the new one)
        dropOthers(want ? want.id : null);
        if (!want) break; // (the map was taken off the table meanwhile)
        if (changeStats.loadedCovered === null) changeStats.loadedCovered = look.debug().phase === 'covered';
        const v = ensureView(want, last.view, true);
        v.view.setPlaying(true);
        stage.appendChild(v.layer); // on top
        v.layer.classList.add('instant', 'shown'); // (under the cover: drawn, so its pictures reach the graphics card now)
        const r = await readyTold(v, want.id, true);
        changeStats.ready = r; if (!r.ok) changeStats.timedOut++;
        if (!last.live || last.live.id !== want.id) continue; // (another map was sent meanwhile: that one, under the same cover)
        atlasNow(last, true); // (Beta 3.12: a world map leaves under the same cover)
        // (29 Nov 2026, evening: the newest state is applied here, under the closed cover: the new map's sharpness, its turn
        // order, the map being prepared, what is dropped. It used to be applied the moment the cover began to open.)
        finishApply(last); changeStats.settled = true;
        changeStats.calm = await calm();
        if (last.live && last.live.id === want.id) break;
        changeStats.settled = false;
      }
      if (!changeStats.settled) finishApply(last);
      for (const x of views.values()) x.layer.classList.remove('instant'); // (pictures have passed since the swap: nothing fades)
    } finally {
      covering = false;
      changeStats.ms = Math.round(performance.now() - t0);
      watchOpen();
      ovRoot.classList.remove('map-cover');
      openCover(look); // (nothing else happens now: the opening has the TV to itself)
    }
  }

  // (bug hunt TV2, 30 Nov 2026) every map still shown except the one to keep goes: once the new one has faded in over
  // it, or (soft) fading out itself where nothing comes in its place. Only the map that was live before was sent away,
  // so a second change while the first was still loading left the first map under the new one for good, still playing.
  function fadeOthers(keep, soft = false) {
    for (const [oid, old] of views) {
      if (oid === keep || !old.layer.classList.contains('shown')) continue;
      if (soft) { old.layer.classList.add('fading'); old.layer.classList.remove('shown'); }
      setTimeout(() => {
        old.layer.classList.remove('fading');
        if (oid === liveId || views.get(oid) !== old) return; // (it came back meanwhile, or is gone)
        old.layer.classList.remove('shown');
        if (spare(oid)) { old.view.setPlaying(false); return; }
        old.view.destroy(); old.layer.remove(); views.delete(oid);
      }, FADE_MS + 50);
    }
  }

  // ---- (Floors, 14 Dec 2026; the floor stack, 16 Dec 2026) up or down a floor: the stack moves (FloorBelow.Stack).
  // The floor left is a still of itself from the click on; the floor you arrive on is live and fades in over its still
  // once it shows itself whole. The move starts at the click; only a floor this screen has no still of yet (going up to
  // it for the first time) is waited for, at most 1.5 s, so it does not come in empty.
  let floorBusy = false;
  let floorRun = null; // (one move at a time: a newer one takes over)
  // (16 Dec 2026, Glinn: "going down makes it blink again") the floor last left keeps its view, paused, while you stay in its
  // stack: going back to it, its engine has its Rise built already and nothing is built at the click (a new view held
  // both screens for 0.2 s). spare(id): a view kept although not on the table (the prep or this one)
  let keptFloor = null;
  const spare = (id) => (!!last && !!last.prep && last.prep.id === id) || (id === keptFloor && id !== liveId);
  async function floorChange(s, prevId) {
    const mv = s.floorMove; const up = mv.dir !== 'down'; const id = s.live.id;
    const run = {}; floorRun = run; const mine = () => floorRun === run;
    for (const [oid, o] of views) { // (an older move stopped half way: every other layer goes now)
      if (oid === id || oid === prevId || !o.layer.classList.contains('shown')) continue;
      o.layer.classList.add('instant'); o.layer.classList.remove('shown', 'fading'); o.layer.style.opacity = '';
      if (spare(oid)) o.view.setPlaying(false); else { o.view.destroy(); o.layer.remove(); views.delete(oid); }
    }
    const old = views.get(prevId);
    floorBusy = true;
    let v = null;
    try {
      // the floor left, as it is on the screen now: its floors below seen through its holes
      below.halt(); // (a move still running ends first: the floor left is pictured unscaled)
      const leftMap = old?.view.map;
      const left = old && old.view.map ? FloorBelow.capture(old.view, stage, { cut: below.on || !up }) : null;
      // Release a superseded spare before allocating the next map's full set of canvases.
      if (keptFloor && keptFloor !== id && keptFloor !== prevId && keptFloor !== s.prep?.id) {
        const spareView = views.get(keptFloor);
        if (spareView) { spareView.view.destroy(); spareView.layer.remove(); views.delete(keptFloor); }
        keptFloor = null;
      }
      // On a large display, reuse the live surface after taking the outgoing still.
      if (left && prevId !== id && !views.has(id) && prevId !== s.prep?.id && old.view.W * old.view.H > 4e6 &&
         leftMap?.bg?.kind === 'image' && s.live.bg?.kind === 'image' && !old.view.anyRise(leftMap) && !old.view.anyRise(s.live)) {
        views.delete(prevId); views.set(id, old); keptFloor = null;
      }
      v = ensureView(s.live, s.view, true);
      v.view.setPlaying(true);
      v.layer.classList.add('instant'); v.layer.classList.remove('fading', 'warm');
      stage.appendChild(v.layer); // (over the stack and every other layer)
      let ok = false;
      const ready = readyTold(v, id).then((r) => { changeStats.ready = r; ok = true; return r; });
      const moved = below.move({ up, from: prevId, to: id, left, leftMap, look: mv.look || {}, live: v.layer, after: v.layer,
        mv, screen: 'tv', wait: () => Promise.race([ready, new Promise((resolve) => setTimeout(resolve, 3000))]), ready: () => FloorBelow.riseReady(v.view) });
      // (the stack shows the floor left from now on, in this frame: its own layer goes)
      v.layer.classList.add('shown');
      if (prevId !== id) keptFloor = old?.view.W * old?.view.H > 4e6 && !old.view.anyRise(old.view.map) ? null : prevId; // (the floor left is kept, paused, for the way back: no new view to build at that click)
      if (old && old !== v && prevId !== id) { old.layer.classList.add('instant'); old.layer.classList.remove('shown', 'fading'); old.layer.style.opacity = ''; old.view.setPlaying(false); }
      finishApply(last); // (the stack takes the new floors below at the move's end)
      const how = await moved;
      if (!mine() || how !== 'finished' || liveId !== id) return;
      // Commit visible opacity before the ordinary map fade is enabled again.
      void getComputedStyle(v.layer).opacity;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (liveId === id && !floorBusy) v.layer.classList.remove('instant');
      }));
    } finally {
      if (mine()) {
        floorRun = null; floorBusy = false;
        if (mv.clock) window.ts.cmd('floor.done', { clock: mv.clock, screen: 'tv' });
        if (last) finishApply(last);
      }
    }
  }

  let belowWas = null; // (batch 3, S10: the floor below comes only when it changed)
  async function apply(s) {
    SceneView.mapBudget(s.perf?.mapCache, s.view?.memGB);
    const fresh = s.below && !s.below.same ? s.below : null; // (the floors below, when they came anew)
    if (s.below && s.below.same) { s.below = belowWas && belowWas.map && belowWas.map.id === s.below.id ? belowWas : null; prepStats.belowKept = (prepStats.belowKept || 0) + 1; if (!s.below) SceneView.needResync(); }
    else { belowWas = s.below || null; if (s.below) prepStats.belowSent = (prepStats.belowSent || 0) + 1; }
    // (audit 25 Dec 2026) main sends a map's fog once: a newer state that came while the cover was closing had none any more, and
    // the map opened with the fog this screen remembered from its last time on the table (what was covered since lay open)
    SceneView.keepFog(s.live); SceneView.keepFog(s.prep); if (fresh) for (const m of [fresh.map, ...(fresh.deeper || [])]) SceneView.keepFog(m);
    const titleBefore = !!(last && last.title); // (audit YO10)
    last = s; prepStats.states++;
    Geom.setUnit(FXDATA.rulesOf(s.rules).grid); // (5 Dec 2026, rulesets: 5 ft or 2 m a square)
    document.documentElement.dataset.icons = s.icons === 'plain' ? 'plain' : 'own';
    { const id = FXDATA.rulesOf(s.rules).id; if (document.body.dataset.rules !== id) document.body.dataset.rules = id; } // (7 Dec 2026: the accents follow the game, styles.css body.table[data-rules])
    applyStyles(s.styles); // (Prototype 10: first: a map change and Talk below are drawn in them; before, they used the style picked before)
    // ---- live map ----
    if (s.live) {
      if (s.live.id !== liveId) {
        const prevId = liveId;
        liveId = s.live.id;
        const noMove = () => { if (s.floorMove && s.floorMove.clock) window.ts.cmd('floor.done', { clock: s.floorMove.clock, screen: 'tv' }); }; // (no move between floors here: the GM screen does not wait for it)
        if (covering) { noMove(); return finishApply(s); } // (a change is running under its cover: it takes this map when it gets there)
        // ink: two brush strokes sweep in from both long sides, the maps change underneath, the ink drips away
        // (4.4: or smoke, parchment, embers and the others: table-looks.js)
        const kind = s.transition || 'ink';
        // (audit YO10) the first map after the session's title comes in with the table's look too; the title leaves as the cover closes
        const fromTitle = titleBefore && !s.title;
        if (kind === 'glide' && s.floorMove && prevId && views.has(prevId) && !s.blackout) { floorChange(s, prevId); return; } // (Floors: the zoom between two floors)
        noMove();
        if (kind !== 'fade' && kind !== 'glide' && ((prevId && views.has(prevId)) || (!prevId && fromTitle)) && !s.blackout) { if (fromTitle && overlays) overlays.setTitle(null); coverChange(lookOf(kind), kind); return; }
        // a plain fade (chosen, the first map, or under a blackout): the new map is made ready unseen, then fades in
        const v = ensureView(s.live, s.view, true);
        v.view.setPlaying(true);
        stage.appendChild(v.layer); // on top
        if (!v.layer.classList.contains('shown')) v.layer.classList.add('warm'); // (drawn, all but unseen: its pictures reach the graphics card before it fades in; bug hunt TV2: not a map that is on the TV already, it blinked)
        const r = await readyTold(v, s.live.id, true);
        changeStats.runs++; changeStats.ready = r; changeStats.loadedCovered = null; changeStats.settled = false; if (!r.ok) changeStats.timedOut++;
        if (liveId === s.live.id && !covering) { finishApply(last); changeStats.settled = true; changeStats.calm = await calm(); } // (29 Nov 2026, evening: the state is applied before the fade, not as it begins)
        v.layer.classList.remove('warm');
        if (liveId !== s.live.id || covering) return; // superseded while loading
        watchOpen();
        requestAnimationFrame(() => v.layer.classList.add('shown'));
        fadeOthers(s.live.id);
        return; // (the state was applied before the fade)
      } else if (views.has(s.live.id) || !covering) { // (while a cover closes, the new map waits: it is loaded once the table is covered)
        ensureView(s.live, s.view, true);
      }
    } else if (liveId) {
      const oldId = liveId;
      const old = views.get(oldId);
      liveId = null;
      if (!covering) fadeOthers(oldId, true); // (TV2: a map still shown under the one that was on its way)
      if (old && !covering) {
        old.layer.classList.add('fading');
        old.layer.classList.remove('shown');
        setTimeout(() => {
          old.layer.classList.remove('fading');
          if (liveId === oldId || views.get(oldId) !== old) return;
          if (spare(oldId)) { old.view.setPlaying(false); return; }
          old.view.destroy(); old.layer.remove(); views.delete(oldId);
        }, FADE_MS + 50);
      }
    }

    finishApply(s);
  }
  // ---- Beta 3.12: a world or regional map coming onto the TV, changing or leaving it ----
  // It changes like any map: the table's own map-change animation covers the TV, the maps swap underneath, it clears.
  // (Plain fade chosen, or nothing on the TV yet: it fades in.) While a world map lies there the battlemap under it
  // rests: nothing of it is drawn or played until the world map is taken off.
  const atlasWant = (s) => (s && s.atlas && s.atlas.map ? s.atlas.id : null);
  function rest(on) {
    resting = on;
    document.getElementById('table-root').classList.toggle('atlas-on', on);
    const lv = views.get(liveId); if (lv) lv.view.setPlaying(!on);
  }
  // the swap itself (instant: under a cover, without the fade)
  function atlasNow(s, instant) {
    const want = atlasWant(s);
    if (want === atlasId) { atlas.set(s); return; }
    atlasId = want;
    const root = document.getElementById('table-atlas');
    root.classList.toggle('instant', !!instant);
    if (instant) requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('instant')));
    if (!want) rest(false);
    atlas.set(s);
  }
  async function applyAtlas(s) {
    const want = atlasWant(s);
    if (atlasBusy) return; // (covered in a moment: the newest state is taken then)
    if (want === atlasId) { atlas.set(s); if (resting) { const lv = views.get(liveId); if (lv && lv.view.playing) lv.view.setPlaying(false); } return; }
    // (Beta 3.13) from one world map into another through a place, or back out: the view itself travels (table-atlas.js)
    if (want && atlasId && s.atlas.via && s.atlas.via.at === s.atlas.at) { atlasId = want; atlas.set(s); return; }
    const kind = s.transition || 'ink';
    const shown = !!atlasId || !!(liveId && views.has(liveId));
    if (kind === 'fade' || !shown || s.blackout) {
      atlasNow(s, false);
      if (want) setTimeout(() => { if (atlasId === want && !atlasBusy) rest(true); }, 700); // (once it has faded in)
      return;
    }
    const look = lookOf(kind);
    atlasBusy = true;
    try {
      await closeCover(look, kind, want ? s.atlas.map.name : (s.live ? s.live.name : '')); // (a battlemap changing at the same moment shares the cover: it opens when both are done)
      atlasNow(last, true);
      if (atlasId) { await atlas.ready(4000); rest(true); }
      await calm(); // (the world map, or the battlemap that rested under it, is drawn and with the graphics card)
    } finally { atlasBusy = false; openCover(look); }
    if (atlasWant(last) !== atlasId) applyAtlas(last); // (changed again meanwhile)
  }

  function finishApply(s) {
    if (!s.prep) clearTimeout(warmT);
    // ---- preload the map the GM is preparing (hidden and paused) ----
    // (Speed 5, WE3: "same": its files are as they were, so the hidden view stays as it is. Without a view to keep
    // (it should not happen) the whole state is asked for.)
    if (s.prep && s.prep.same) { if (!views.has(s.prep.id)) SceneView.needResync(); else prepStats.prepKept++; }
    else if (s.prep) {
      const v = ensureView(s.prep, s.view, false);
      prepStats.prepSet++;
      // (15 Dec 2026, night: not during a change of floor. The map the GM has open can be the floor that is being left:
      // hidden here, it was gone for the whole move and the floors under it showed bare; the move hides it at its end)
      if (s.prep.id !== liveId && !floorBusy) { v.view.setPlaying(false); v.layer.classList.remove('shown'); warmSoon(s.prep.id); }
    }

    // ---- drop views that are neither live nor prep ----
    { const stackOf = (m) => (m && m.floor ? m.floor.stack : null); const k = keptFloor && views.get(keptFloor);
      if (keptFloor && (!k || !stackOf(s.live) || stackOf(k.view.map) !== stackOf(s.live))) keptFloor = null; } // (out of the stack: no floor kept)
    for (const [id, v] of views) {
      if (id === liveId || (s.prep && id === s.prep.id) || id === keptFloor) continue;
      if (v.layer.classList.contains('shown') || v.layer.classList.contains('fading')) continue; // still fading out
      v.view.destroy();
      v.layer.remove();
      views.delete(id);
    }

    // (Floors, first try) the floor below shows through the holes of the map on the table
    below.set(s.live && liveId === s.live.id ? s.below : null, s.view, views.has(liveId) ? views.get(liveId).view.cam : null, s.live && s.live.view); // (during a move between floors the stack takes it at the move's end)
    { const lv = views.get(liveId); if (lv && !floorBusy) FloorBelow.hole(lv.view, below.on); } // (during a move between floors the move sets them)
    black.classList.toggle('on', !!s.blackout);
    // (Speed 6, WF6: under a blackout the maps rest once the black has faded in (0.4 s), and go on the moment it lifts)
    if (!!s.blackout !== darkWant) { darkWant = !!s.blackout; clearTimeout(darkT); if (darkWant) darkT = setTimeout(() => { darkNow = true; for (const v of views.values()) v.view.setDark(true); }, 700); else darkNow = false; }
    for (const v of views.values()) v.view.setDark(darkNow);
    black.classList.toggle('one-side', s.seats === 'one');
    setBlackLook(s.blackoutLook || null);
    { // (bug hunt TV6, 30 Nov 2026: a video as the blackout's picture plays while the table is black, and stops once the black has faded)
      const v = black.querySelector('video');
      if (v && s.blackout) { if (v.paused) v.play().catch(() => {}); } else if (v && !v.paused) setTimeout(() => { if (!black.classList.contains('on')) v.pause(); }, 1500);
    }
    const k = Math.min(innerWidth / s.view.world.w, innerHeight / s.view.world.h);
    timer.set(s.timer || null, { on: true, volume: s.sfx ? s.sfx.volume : 0.7 }, { seats: s.seats, tin: s.view.ppi * k, hud: s.hud || 1 });
    overlays.set(s, s.view);
    applyAtlas(s);
    show.set(s.show || null, liveId && views.has(liveId) ? views.get(liveId).view : null);
    dice.set(s.dice || null, { seats: s.seats, hud: s.hud || 1, volume: s.sfx ? s.sfx.volume : 0.7 });
    const density = s.perf?.particles || (s.perf?.tvDetail === 75 && s.quality === 'high' ? 85 : 0);
    FX.setQuality(s.quality, density);
    Moments.setQuality(s.quality, density);
    if (typeof SpellGL === 'object') SpellGL.setOff(s.spellGpu === false); // Second Builder (second-spell-warmup)
    for (const [id, v] of views) { v.view.setQuality(id === s.prep?.id ? s.prepQuality : s.quality, s.perf); v.view.setRoundLook(s.roundLook); v.view.setHud(s.hud || 1, s.seats); v.view.setTokenLook(s.tokens); v.view.setTokCols(s.tokCols); v.view.setMoments(s.moments || [], id === liveId); v.view.setDrawMode(s.animDraw); v.view.setTrails(s.trails || []); v.view.setCursors(s.cursors || []); }
    if (typeof AnimCache === 'object' && s.view) AnimCache.setMemory(s.view.memGB);
    const lvw = views.get(liveId);
    if (lvw) lvw.view.setTurn(s.init ? s.init.glow : [], !!s.init);
    for (const [id, v] of views) v.view.setNet(id === liveId ? s.netrun || null : null); // (6 Dec 2026: the NET, netrun-view.js)
    soundOut(s.soundOut || '');
    drawCalibration(s);
    applyPicture(s.picture);
    drawTestPicture(s.testPicture);
  }

  // ---- the picture of this TV: brightness, contrast, gamma, saturation, warmth, black level (Options → Picture) ----
  // Plain CSS filters while only brightness, contrast and saturation change (cheap for the graphics card);
  // an SVG filter once gamma, warmth or the black level come in.
  let picSig = '';
  function applyPicture(pic) {
    const p = { brightness: 1, contrast: 1, gamma: 1, saturation: 1, warmth: 0, black: 0, ...(pic || {}) };
    const sig = JSON.stringify(p);
    if (sig === picSig) return;
    picSig = sig;
    const root = document.getElementById('table-root');
    const r3 = (v) => Math.round(v * 1000) / 1000;
    const simple = Math.abs(p.gamma - 1) < 0.005 && Math.abs(p.warmth) < 0.005 && Math.abs(p.black) < 0.002;
    if (simple) {
      const f = [];
      if (Math.abs(p.brightness - 1) > 0.002) f.push(`brightness(${r3(p.brightness)})`);
      if (Math.abs(p.contrast - 1) > 0.002) f.push(`contrast(${r3(p.contrast)})`);
      if (Math.abs(p.saturation - 1) > 0.002) f.push(`saturate(${r3(p.saturation)})`);
      root.style.filter = f.join(' ');
      return;
    }
    let svg = document.getElementById('tv-picture-svg');
    if (!svg) {
      svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.id = 'tv-picture-svg';
      svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
      svg.style.position = 'absolute';
      svg.innerHTML = '<filter id="tv-picture" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%">'
        + '<feComponentTransfer class="gam"><feFuncR type="gamma"/><feFuncG type="gamma"/><feFuncB type="gamma"/></feComponentTransfer>'
        + '<feComponentTransfer class="lin"><feFuncR type="linear"/><feFuncG type="linear"/><feFuncB type="linear"/></feComponentTransfer>'
        + '<feColorMatrix type="saturate" values="1"/></filter>';
      document.body.append(svg);
    }
    // gamma first (above 1 lifts the middle tones), then brightness and contrast around the middle, warmth per colour, black level
    const ex = r3(1 / p.gamma);
    for (const f of svg.querySelectorAll('.gam > *')) { f.setAttribute('amplitude', '1'); f.setAttribute('exponent', String(ex)); f.setAttribute('offset', '0'); }
    const gain = { R: 1 + 0.12 * p.warmth, G: 1 + 0.02 * p.warmth, B: 1 - 0.14 * p.warmth };
    for (const f of svg.querySelectorAll('.lin > *')) {
      const ch = f.tagName.slice(-1).toUpperCase();
      f.setAttribute('slope', String(r3(p.brightness * p.contrast * gain[ch])));
      f.setAttribute('intercept', String(r3(0.5 * (1 - p.contrast) + p.black)));
    }
    svg.querySelector('feColorMatrix').setAttribute('values', String(r3(p.saturation)));
    root.style.filter = 'url(#tv-picture)';
  }
  // ---- a test picture to set it by: grey steps, the darkest and brightest steps, colours; or the reference picture ----
  function drawTestPicture(on) {
    if (!on) { if (testEl.classList.contains('on')) { testEl.classList.remove('on'); testEl.innerHTML = ''; delete testEl.dataset.kind; } return; }
    const kind = on === 'reference' ? 'reference' : 'pattern';
    if (testEl.classList.contains('on') && testEl.dataset.kind === kind) return;
    testEl.classList.add('on');
    testEl.dataset.kind = kind;
    if (kind === 'reference') {
      // real maps (dark, fire, deep water, forest), a character, black and white: Options → Picture shows what to look for
      testEl.innerHTML = '<img class="tp-ref" alt="" src="calib/reference.webp">';
      return;
    }
    const grey = (v) => `rgb(${v},${v},${v})`;
    const steps = Array.from({ length: 11 }, (_, i) => Math.round((i / 10) * 255));
    const darks = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12];
    const lights = [88, 90, 92, 94, 95, 96, 97, 98, 99, 100];
    const pc = (n) => Math.round((n / 100) * 255);
    const swatch = (c, label, dark) => `<div class="tp-sw" style="background:${c};color:${dark ? '#000' : '#fff'}"><span>${label}</span></div>`;
    testEl.innerHTML = `
      <div class="tp-row tp-ramp">${steps.map((v, i) => `<div style="background:${grey(v)};color:${v > 140 ? '#000' : '#fff'}"><span>${i * 10}</span></div>`).join('')}</div>
      <div class="tp-row tp-darks">${darks.map((n) => `<div style="background:${grey(pc(n))}"><span>${n}</span></div>`).join('')}</div>
      <div class="tp-row tp-lights">${lights.map((n) => `<div style="background:${grey(pc(n))}"><span>${n}</span></div>`).join('')}</div>
      <div class="tp-row tp-colours">${swatch('#ffffff', 'White', true)}${swatch('#ffff00', 'Yellow', true)}${swatch('#00ffff', 'Cyan', true)}${swatch('#00ff00', 'Green', true)}${swatch('#ff00ff', 'Magenta')}${swatch('#ff0000', 'Red')}${swatch('#0000ff', 'Blue')}</div>
      <div class="tp-row tp-colours">${swatch('#e8d3a9', 'Parchment', true)}${swatch('#c99a7c', 'Skin', true)}${swatch('#8d5a3f', 'Skin', false)}${swatch('#7d7a74', 'Stone')}${swatch('#4f6b35', 'Grass')}${swatch('#2f4f6f', 'Water')}${swatch('#3b2a1e', 'Wood')}</div>
      <div class="tp-text">Darkest row: 0 should be black and 2 just visible. Brightest row: 98 and 100 should still differ.</div>`;
  }

  // ---- frames per second on the TV, every two seconds to the GM (shown under the table preview) ----
  // with the frames that took too long (a visible hitch) and what on the map costs the most
  let fps = 0; let hitches = 0; let callbackHz = 0; let fpsMode = 'hidden';
  function measureFps() {
    let view, id, quality, cap, mode, mark, start, lastDraw, count, gaps, ticks;
    const tick = (now) => {
      const entry = views.get(liveId);
      const v = entry && entry.view;
      // A browser callback is not a drawing. Count at most one completed scene per refresh.
      // Trees and painted surfaces can run alone, or alongside the main effects loop.
      const visible = v && v.playing && !v.dark && !v.dead && entry.layer.classList.contains('shown') &&
        !covering && !resting && !last?.blackout && !last?.title &&
        ((mode && mode !== 'hidden' && v === view && liveId === id) || coverIdle());
      const kind = !visible ? 'hidden' : v.raf ? 'scene' : v.treeRaf ? 'trees' : 'idle';
      const frame = kind === 'trees' ? v.treeFrame : v && v.stats.frames;
      const q = v && v.quality;
      if (v !== view || id !== liveId || quality !== q || cap !== v?.tvFps || mode !== kind) {
        view = v; id = liveId; quality = q; cap = v?.tvFps; mode = kind; mark = frame;
        fpsMode = mode; callbackHz = 0;
        start = lastDraw = now; count = gaps = ticks = fps = hitches = 0;
        try { window.ts.reportFps({ fps: 0, status: 'reset', mapId: id, quality }); } catch {}
      } else ticks++;
      const active = mode === 'scene' || mode === 'trees';
      if (active && mark !== frame) {
        mark = frame; count++;
        if (now - lastDraw > Math.max(50, 1500 / (cap || (q === 'low' ? 30 : 60))) + 1) gaps++;
        lastDraw = now;
      }
      const ms = now - start;
      if (ms >= 2000) {
        fps = Math.round(count * 1000 / ms); hitches = gaps;
        callbackHz = Math.round(ticks * 1000 / ms);
        try { window.ts.reportFps({ fps, hitches, callbacks: callbackHz, status: mode, quality, mapId: id, heavy: active ? heaviest() : null }); } catch {}
        start = now; count = gaps = ticks = 0;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  const WEIGHT = { rain: 2, splash: 1, hail: 1.5, snow: 2, clouds: 2, fog: 2.6, lightning: 0.6, sand: 2.6, ash: 1.5, embers: 1.3, leaves: 1.2, petals: 1.2, fireflies: 1, spores: 1.2 };
  // the thing on the live map that is probably the hardest work for the TV, or null
  function heaviest() {
    const lv = views.get(liveId);
    if (!lv || !lv.view.map) return null;
    const v = lv.view; const m = v.map;
    const c = [];
    const b = v.bgNode;
    if (b && b.kind === 'video' && b.el.videoWidth) { const px = b.el.videoWidth * b.el.videoHeight; c.push([px / 2.07e6 * 2, px > 4e6 ? 'the 4K video map' : 'the video map']); }
    const ov = [...v.overlaysEl.children, ...v.tableOv.children].filter((x) => x.tagName === 'VIDEO').length;
    if (ov) c.push([ov * 1.3, ov === 1 ? 'the video overlay' : `${ov} video overlays`]);
    for (const L of (m.weather && m.weather.layers) || []) {
      if (L.hidden || L.dying) continue;
      const d = FXDATA.WEATHER_TYPES.find((x) => x.id === L.type);
      c.push([(WEIGHT[L.type] || 1) * (L.amount || 1), d ? d.label : 'the weather']);
    }
    const regions = m.fx.filter((f) => f.kind === 'region' && !f.hidden);
    const strokes = regions.reduce((a, f) => a + f.strokes.length, 0);
    if (regions.length) c.push([regions.length * 0.5 + strokes * 0.12, regions.length === 1 ? 'the painted effect' : `${regions.length} painted effects`]);
    const em = m.fx.filter((f) => f.kind === 'emitter' && !f.hidden).length;
    if (em) c.push([em * 0.22, `${em} effects`]);
    if (v.stats.shadowed && m.walls.length) c.push([v.stats.shadowed * (0.4 + m.walls.length / 300), `${v.stats.shadowed} lights with shadows`]);
    const mo = v.myMoments(Date.now()).length;
    if (mo) c.push([mo * 1.2, 'the screen effect']);
    const tr = v.stats.trees; // (Beta 3.20: living trees cost by how much of the table they cover)
    if (tr && tr.drawn) c.push([tr.cover * 2.5, tr.n === 1 ? 'the living tree' : `${tr.n} living trees`]);
    c.sort((a, z) => z[0] - a[0]);
    return c.length && c[0][0] >= 1.5 ? c[0][1] : null;
  }

  let atlasId = null; let atlasBusy = false; let resting = false; // Beta 3.12: the world map on the TV, its change running, the battlemap resting under it
  let Look = null; // 4.4: smoke, parchment, embers (table-looks.js)
  let covering = false; // a map change is running under its cover (coverChange)
  // ---- the ink that sweeps over the table while the map changes ----
  const Ink = (() => {
    let el = null; let phase = 'idle'; let coverP = null; let timer = 0;
    const stats = { runs: 0, covers: 0, reveals: 0 };
    function ensure() {
      if (!el) { el = document.createElement('div'); el.id = 'table-mapink'; stage.after(el); }
      return el;
    }
    // ink drips: thin runs hanging from the edge of a band (they stretch while the ink pulls back)
    function drips(w, hgt, seed) {
      let a = seed >>> 0 || 1;
      const R = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
      const base = hgt * 0.5; const n = Math.round(w / 70);
      let out = '';
      for (let i = 0; i < n; i++) {
        const x = R() * w; const dw = 3 + R() * R() * 14; const len = hgt * (0.12 + R() * 0.3);
        out += `<rect class="mi-drip" x="${(x - dw / 2).toFixed(1)}" y="${(base - len).toFixed(1)}" width="${dw.toFixed(1)}" height="${len.toFixed(1)}" rx="${(dw / 2).toFixed(1)}" style="animation-delay:${(R() * 0.18).toFixed(2)}s"/>`
          + `<circle class="mi-drip" cx="${x.toFixed(1)}" cy="${(base - len).toFixed(1)}" r="${(dw * 0.75).toFixed(1)}" style="animation-delay:${(R() * 0.18).toFixed(2)}s"/>`;
      }
      return `<svg class="mi-drips" width="${w}" height="${hgt}" viewBox="0 0 ${w} ${hgt}">${out}</svg>`;
    }
    function build() {
      // two strokes, each a little over half the table; a solid fill makes sure nothing shows while the maps swap
      const w = innerWidth; const hgt = Math.round(innerHeight * 0.82);
      const seed = 1 + Math.floor(Math.random() * 1e6);
      // (29 Nov 2026, Glinn picked "Ink: brush front") The sweep had a ruler-straight front (a clip that moved), and the
      // browser painted it anew for every frame: half the frames of the other covers. Now a window with a ragged
      // brush front (.mi-win) slides across while what is in it (.mi-in) slides back by as much: the ink stands still
      // on the TV and comes into sight behind the brush, and both movements are the graphics card's.
      const front = (salt) => {
        let a = (seed + salt) >>> 0 || 1; const R = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
        const n = 52; const pts = ['0 0']; let v = R();
        for (let i = 0; i <= n; i++) {
          v = v * 0.5 + R() * 0.5;
          const reach = R() < 0.2 ? 0.55 + R() * 0.45 : R() < 0.12 ? R() * 0.15 : v * 0.7; // bristles that run ahead, dry gaps that lag
          pts.push(`calc(100% - ${(16 * (1 - reach)).toFixed(2)}vh) ${((i / n) * 100).toFixed(2)}%`);
        }
        pts.push('0 100%');
        return `polygon(${pts.join(', ')})`;
      };
      ensure().innerHTML = '<div class="mi-fill"></div>' + ['near', 'far'].map((side, i) => `<div class="mi-band ${side}" style="height:${hgt}px"><div class="mi-win" style="clip-path:${front(i * 977 + 13)}"><div class="mi-in">${drips(w, hgt, seed + i * 31)}${TableOverlays.inkBand(w, hgt, seed + i * 7, { sweep: 0.55, unit: 0.06 })}</div></div></div>`).join('');
    }
    // resolves once the table is fully covered
    function cover() {
      if (phase === 'covering' || phase === 'covered') return coverP;
      clearTimeout(timer);
      build();
      phase = 'covering';
      stats.runs++;
      // (29 Nov 2026) the strokes are laid out and painted first, still unseen ('prep': the window stands off the TV, as
      // at the start of the sweep), and sweep in from the picture after next: the sweep used to stand still for its first moments
      el.className = 'on prep';
      coverP = new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => {
          el.className = 'on in';
          timer = setTimeout(() => { phase = 'covered'; stats.covers++; el.classList.add('full'); resolve(); }, 750);
        }));
      });
      return coverP;
    }
    function reveal() {
      if (phase !== 'covered') return;
      phase = 'revealing';
      el.className = 'on out';
      timer = setTimeout(() => { phase = 'idle'; stats.reveals++; el.className = ''; el.innerHTML = ''; }, 1000);
    }
    return { cover, reveal, debug: () => ({ phase, ...stats }) };
  })();

  // Prototype 7: the table's style. The look and its variant of every part, as data on <body> (styles.css draws them)
  let parchSet = false; let tryingStyle = false;
  function applyStyles(st) {
    if (tryingStyle) return; // a try shows its own for a moment
    const g = (k) => (st && st[k]) || { base: 'ink', variant: null };
    const d = document.body.dataset;
    const want = { vMap: g('map').variant || '', vTalk: g('talk').variant || '', vInit: g('init').variant || '', vRound: g('round').variant || '', lookInit: g('init').base, lookRound: g('round').base };
    for (const k in want) if (d[k] !== want[k]) d[k] = want[k];
    if (st) Looks.warm(Object.values(st).map((x) => x && x.base)); // (Prototype 9: what the style draws with, ready before the first map change; 29 Nov 2026: for every style, and decoded)
    if (!parchSet && (want.lookInit === 'parchment' || want.lookRound === 'parchment')) { parchSet = true; document.body.style.setProperty('--parch', `url(${Looks.parchment(1024, 256)})`); }
  }
  let peekT = 0;
  let prepMove = false; // 4.8: the GM holds the Map tool
  // 4.5: Options → Looks on the TV → Try: the look runs over the map that is there, nothing changes
  let tryStyleT = 0;
  function tryLook(e) {
    events.tries = (events.tries || 0) + 1;
    // (Prototype 7) the style of the try for a moment, should it differ from the one that is set
    if (['map', 'talk', 'init', 'round'].includes(e.what) && e.look !== 'fade') {
      const d = document.body.dataset; const K = e.what[0].toUpperCase() + e.what.slice(1);
      d[`v${K}`] = e.variant || '';
      if (e.what === 'init' || e.what === 'round') { d[`look${K}`] = e.look; if (e.look === 'parchment' && !parchSet) { parchSet = true; document.body.style.setProperty('--parch', `url(${Looks.parchment(1024, 256)})`); } }
      clearTimeout(tryStyleT); tryingStyle = true;
      tryStyleT = setTimeout(() => { tryingStyle = false; if (last) applyStyles(last.styles); }, 4500);
    }
    if (e.what === 'talk') { overlays.tryTalk(e.look, e.size); return; }
    if (e.what === 'init') { overlays.tryInit(); return; } // (Prototype 7) a sample turn order, unless the real one is there
    const v = liveId && views.get(liveId);
    if (!v || covering) return;
    if (e.what === 'round') { v.view.announceRound(last && last.live && last.live.round ? last.live.round.n : 1); return; }
    if (e.look === 'fade') {
      v.layer.classList.remove('shown');
      setTimeout(() => { if (views.get(liveId) === v) v.layer.classList.add('shown'); }, FADE_MS + 150);
      return;
    }
    const look = lookOf(e.look);
    if (look.debug().phase !== 'idle') return;
    closeCover(look, e.look, last && last.live ? last.live.name : '').then(() => setTimeout(() => openCover(look), e.look === 'ink' ? 150 : 350));
  }
  // ---- one-off events: lightning on demand (its thunder comes from the sound window) ----
  function onEvent(e) {
    if (e.kind === 'handout') { if (overlays) overlays.moveHandout(e); return; } // Beta 3.6: a handout dragged in the Handout table
    if (e.kind === 'lookTry') { tryLook(e); return; }
    if (e.kind === 'floorLook') { if (below.on) below.look(e.look); return; } // (Floors: a slider of the floor below in the GM's hand)
    if (e.kind === 'prepMove') { prepMove = !!e.on; for (const x of views.values()) x.view.prepareMove(prepMove); return; } // 4.8
    if (e.kind === 'lookPeek') { // 4.5: the map without its colours while the GM holds the button (never stuck: 15 s at most)
      clearTimeout(peekT);
      for (const x of views.values()) x.view.setPeek(e.on);
      if (e.on) peekT = setTimeout(() => { for (const x of views.values()) x.view.setPeek(false); }, 15000);
      return;
    }
    if (e.kind === 'strike') {
      const v = views.get(liveId);
      if (v) v.view.strike(e.seed);
      events.strikes++;
    }
  }
  // a lightning flash in the weather: thunder follows a moment later
  function thunder(delay, volume) {
    events.thunders++;
    window.ts.soundEvent({ kind: 'thunder', delay, volume });
  }
  // background videos with sound play where the rest of the table's sound plays
  function soundOut(id) {
    for (const v of document.querySelectorAll('video')) if (v.setSinkId && (v.sinkId || '') !== id) v.setSinkId(id).catch(() => {});
  }

  // ---- calibration: a bank-card frame and an inch ruler, drawn at the current scale ----
  function drawCalibration(s) {
    if (!s.calibrating) { calib.classList.remove('on'); calib.innerHTML = ''; return; }
    calib.classList.add('on');
    const k = Math.min(innerWidth / s.view.world.w, innerHeight / s.view.world.h);
    const px = s.view.ppi * k;
    const cw = s.calibrating.cardWidthIn * px;
    const chh = cw * (53.98 / 85.6);
    const squares = Array.from({ length: 6 }, (_, i) => `<span style="width:${px}px;height:${px}px"></span>`).join('');
    // (YO24.2) the words face the far side too when players sit on both
    const far = s.seats === 'one' ? '' : '<div class="calib-text small far">Each square should be one inch</div><div class="calib-text far">Hold a bank card inside the frame</div>';
    calib.innerHTML = `${far}
      <div class="calib-card" style="width:${cw}px;height:${chh}px"></div>
      <div class="calib-text">Hold a bank card inside the frame</div>
      <div class="calib-ruler">${squares}</div>
      <div class="calib-text small">Each square should be one inch</div>`;
  }

  // The blackout: plain black, the campaign's name faintly, or a dark picture; a line of text if the GM set one.
  let blackSig = '';
  function setBlackLook(look) {
    const sig = look ? JSON.stringify([look.style, look.text, look.title, look.pic && look.pic.url]) : blackSig; // keep it while fading out
    if (sig === blackSig) return;
    blackSig = sig;
    black.innerHTML = '';
    black.dataset.style = look.style;
    if (look.style === 'picture' && look.pic) {
      const m = look.pic.kind === 'video' ? Object.assign(document.createElement('video'), { muted: true, loop: true, autoplay: true, src: look.pic.url }) : Object.assign(document.createElement('img'), { alt: '', src: look.pic.url });
      m.className = `blk-pic ${look.pic.builtin ? 'fit' : ''}`;
      // (audit YO21) the picture fades in once it is ready, instead of popping in while it loads
      const ready = () => m.classList.add('ready');
      if (m.tagName === 'VIDEO') m.addEventListener('loadeddata', ready, { once: true }); else if (m.complete && m.naturalWidth) ready(); else { m.addEventListener('load', ready, { once: true }); m.addEventListener('error', ready, { once: true }); }
      black.append(m);
    }
    for (const side of ['near', 'far']) {
      const f = document.createElement('div');
      f.className = `blk-face ${side}`;
      if (look.style === 'title') { const n = document.createElement('div'); n.className = 'blk-title'; n.textContent = look.title || ''; f.append(n); }
      if (look.text) { const t = document.createElement('div'); t.className = 'blk-text'; t.textContent = look.text; f.append(t); }
      black.append(f);
    }
  }

  // Read-only snapshot for the self-test.
  let darkWant = false; let darkNow = false; let darkT = 0;
  function debug() {
    if (!black) return null; // not started yet
    const lv = views.get(liveId);
    const media = (v) => v && { t: v.currentTime, paused: v.paused, readyState: v.readyState };
    return {
      liveId,
      covering, floorBusy, floor: below ? { on: below.on, below: below.mapId, ...FloorBelow.stats, layers: belowWas && belowWas.map ? belowWas.map.layers.map((l) => [l.id, l.x, l.y]) : null } : null, // (Floors, first try)
      dark: !!(lv && lv.view.dark), // (WF6: the live map rests under a blackout)
      prep: { ...prepStats }, frames: lv ? lv.view.stats.frames : 0, // (WE3: for the self-test)
      ink: lv ? { counted: lv.view.osInkShown ? lv.view.osInkShown.size : 0, inked: lv.view.osInk ? lv.view.osInk.size : 0 } : null, // (WI4: drawn things counted as in the picture, and inked)
      dice: dice ? dice.debug() : null,
      views: [...views.keys()],
      shown: [...views.entries()].filter(([, v]) => v.layer.classList.contains('shown')).map(([id]) => id),
      bg: lv && lv.view.bgNode ? media(lv.view.bgNode.el) : null,
      overlays: lv ? [...lv.view.overlaysEl.children, ...lv.view.tableOv.children].map((o) => ({ ...media(o), blend: getComputedStyle(o).mixBlendMode })) : [],
      tokensVisible: lv ? [...lv.view.tokensEl.children].filter((t) => t.style.display !== 'none').length : 0,
      tokensTotal: lv ? lv.view.tokensEl.children.length : 0,
      tags: lv ? [...lv.view.tagsEl.querySelectorAll('.sv-token-tag')].filter((t) => t.style.display !== 'none' && t.parentNode.style.display !== 'none').map((t) => ({ text: t.dataset.name, far: t.dataset.both === '1' })) : [],
      prepPaused: [...views.entries()].filter(([id]) => id !== liveId).map(([, v]) => (v.view.bgNode && v.view.bgNode.kind === 'video' ? v.view.bgNode.el.paused : true)),
      blackout: black.classList.contains('on'),
      blackLook: black.classList.contains('on') ? { style: black.dataset.style || 'black', title: (black.querySelector('.blk-title') || {}).textContent || null, text: (black.querySelector('.blk-text') || {}).textContent || null, pic: !!black.querySelector('.blk-pic') } : null,
      calibrating: calib.classList.contains('on'),
      fogOps: lv && lv.view.map ? lv.view.map.fog.ops.length : 0,
      fx: lv ? { ...lv.view.stats, animating: !!lv.view.raf } : null,
      assets: lv ? [...lv.view.assetsEl.children, ...lv.view.assetsFrontEl.children].filter((el) => el.style.display !== 'none').length : 0,
      trees: lv ? { ...(lv.view.stats.trees || {}), live: Trees.supported(), mask: (lv.view.tcv.over && lv.view.tcv.over.mask) || '' } : null, // (Beta 3.20)
      wxGround: lv ? lv.view.stats.wxGround || null : null, // (11 Dec 2026: the weather lands in Drop's pits, on Rise's tops)
      living: lv ? { ...(lv.view.stats.living || {}), want: lv.view.livingOn(), mask: !!(lv.view.map && lv.view.map.bg && lv.view.map.bg.live), can: Living.supported(), moving: !!lv.view.treeRaf, playing: !!lv.view.playing } : null, // (Beta 3.42: living tiles)
      // 2.3: animated assets drawn from frame sheets, videos still playing, assets resting off the table
      anim: lv ? lv.view.animInfo() : null,
      mapView: lv && lv.view.map ? { ...lv.view.map.view, bg: lv.view.map.bg ? { path: lv.view.map.bg.path, x: lv.view.map.bg.x, y: lv.view.map.bg.y, scale: lv.view.map.bg.scale, rotation: lv.view.map.bg.rotation || 0 } : null, grid: { size: lv.view.map.grid.size, ox: lv.view.map.grid.ox, oy: lv.view.map.grid.oy } } : null,
      // 0.5: numbers on tokens, drawings, markers, ink, round, countdown
      tokenNumbers: lv ? [...lv.view.tokensEl.querySelectorAll('.sv-token')].filter((t) => t.style.display !== 'none').map((t) => t.querySelector('.sv-token-n').textContent).filter(Boolean) : [],
      pens: lv ? lv.view.penSvg.querySelectorAll('g').length : 0,
      texts: lv ? [...lv.view.annoEl.querySelectorAll('.sv-text')].map((t) => t.textContent) : [],
      marks: lv ? [...lv.view.annoEl.querySelectorAll('.sv-mark')].map((m) => m.className.match(/kind-(\w+)/)[1]) : [],
      counters: lv ? [...lv.view.annoEl.querySelectorAll('.sv-mark.kind-counter')].map((m) => `${m.querySelector('.sv-counter-label').textContent}=${m.querySelector('.sv-counter-val').textContent}`) : [],
      notes: lv ? lv.view.notesEl.children.length : 0,
      chalk: lv ? lv.view.chalk.size : 0,
      // what is really on screen, not just in memory
      spot: lv ? !!lv.view.spot && getComputedStyle(lv.view.spotEl).display !== 'none' : false,
      measure: lv && lv.view.measureState && getComputedStyle(lv.view.measureEl).display !== 'none' ? lv.view.measureEl.textContent : null,
      round: lv && lv.view.roundEl.style.display !== 'none' ? lv.view.roundEl.textContent : null,
      timer: timer.debug(),
      // 0.6: talk, handouts, break, initiative, soundboard, lightning
      over: overlays.debug(),
      atlas: atlas ? { ...atlas.debug(), resting, busy: atlasBusy } : null,
      events: { strikes: events.strikes, thunders: events.thunders, tries: events.tries || 0 },
      turnGlow: lv ? lv.view.tokensEl.querySelectorAll('.sv-token.is-turn').length : 0,
      weather: lv ? lv.view.stats.weather : null,
      vision: lv ? lv.view.visionInfo() : null,
      strokeAges: lv && lv.view.map ? lv.view.map.fx.filter((f) => f.kind === 'region').map((f) => [f.preset, f.strokes.map((st) => (st.t0 ? Date.now() - st.t0 : null))]) : null,
      hud: lv ? { scale: lv.view.hud, round: [lv.view.roundEl, lv.view.roundEl2].filter((e) => e.style.display !== 'none' && e.textContent).length, roundPx: parseFloat(lv.view.roundEl.style.fontSize) || 0 } : null,
      // 0.9: where the round sits, its banner, the light now, rooms revealed, the ink between maps
      roundAt: lv ? [lv.view.roundEl, lv.view.roundEl2].map((e) => (e.style.display === 'none' ? null : { x: Math.round(parseFloat(e.style.left)), y: Math.round(parseFloat(e.style.top)) })) : null,
      roundBanner: lv ? lv.view.roundBanners.filter((b) => b.classList.contains('go')).map((b) => b.textContent) : [],
      banners: lv ? lv.view.stats.banners || 0 : 0,
      world: lv ? { w: lv.view.W, h: lv.view.H } : null,
      light: lv && lv.view.map ? { ...Vision.lightNow(lv.view.map.light), drawn: lv.view.stats.darkness, mood: lv.view.map.light.mood || null } : null,
      gridUnder: lv ? lv.view.cv.grid.el.nextElementSibling === lv.view.mapA2 : null,
      mapInk: Ink.debug(), mapLook: Look ? Look.debug() : null, mapChange: { ...changeStats, covering }, liveMap: liveId, liveMoves: lv ? lv.view.stats.liveMoves || 0 : 0, net: lv && lv.view.stats.net ? { ...lv.view.stats.net, ind: [...document.querySelectorAll('.sv-net-ind.on')].length } : null, // (6 Dec 2026) viewLive: !!(lv && lv.view.live), // 4.4
      fps,
      hitches, callbackHz, fpsMode,
      heavy: heaviest(),
      quality: lv ? { level: lv.view.quality, atmoW: lv.view.cv.atmo.el.width, gap: lv.view.frameGap || 0 } : null,
      // 1.3: picture settings, test picture, screen moments
      picture: { filter: document.getElementById('table-root').style.filter, svg: (() => { const f = document.querySelector('#tv-picture .lin feFuncR'); return f ? { slope: Number(f.getAttribute('slope')), intercept: Number(f.getAttribute('intercept')) } : null; })() },
      testPicture: testEl.classList.contains('on') ? (testEl.dataset.kind === 'reference' ? 'reference' : testEl.querySelectorAll('.tp-row > div').length) : 0,
      refLoaded: (() => { const i = testEl.querySelector('.tp-ref'); return i ? i.complete && i.naturalWidth > 0 : null; })(),
      momentPics: Moments.preloaded(), looks: Looks.debug(),
      moments: lv ? { drawn: lv.view.stats.moments || [], transform: lv.view.root.style.transform, filter: lv.view.root.style.filter, frozen: !!lv.view.freezeAt, cover: coverage('moment') } : null,
    };
  }
  // line of sight on the TV: does the party see this point (map inches)?
  function sees(x, y) { const lv = views.get(liveId); return lv ? lv.view.seesPoint(x, y) : null; }
  // how dark the fog is at a map point (0 clear .. 255 covered), from the composed fog canvas
  function fogAt(x, y) {
    const lv = views.get(liveId);
    if (!lv) return null;
    const v = lv.view; const c = v.fogEl;
    const p = v.mapToPx(x, y);
    const d = c.getContext('2d').getImageData(Math.round((p.x + 40) * 0.5), Math.round((p.y + 40) * 0.5), 1, 1).data;
    return d[3];
  }

  // Pixel probe for the self-test: RGBA of a canvas layer of the live map at table pixel (x, y).
  function probe(layer, x, y) {
    const lv = views.get(liveId);
    if (!lv) return null;
    const c = layer === 'fog' ? { el: lv.view.fogEl, res: 0.5, off: lv.view.fogM || 40 } : { ...lv.view.cv[layer], off: 0 }; // (4.8: a wide margin while the Map tool is in hand)
    const d = c.el.getContext('2d').getImageData(Math.round((x + c.off) * c.res), Math.round((y + c.off) * c.res), 1, 1).data;
    return [...d];
  }

  // the same at a point in map inches
  function probeMap(layer, x, y) {
    const lv = views.get(liveId);
    if (!lv) return null;
    const p = lv.view.mapToPx(x, y);
    return probe(layer, p.x, p.y);
  }

  // Share of non-transparent pixels in a canvas layer of the live map (sampled).
  function coverage(layer) {
    const lv = views.get(liveId);
    if (!lv) return 0;
    const el = layer === 'fog' ? lv.view.fogEl : lv.view.cv[layer].el;
    const d = el.getContext('2d').getImageData(0, 0, el.width, el.height).data;
    let n = 0; let hit = 0;
    for (let i = 3; i < d.length; i += 16) { n++; if (d[i] > 8) hit++; }
    return n ? hit / n : 0;
  }

  // self-test: whether the TV shows an effect or light of the live map
  function fxShown(id) { const lv = views.get(liveId); const f = lv && lv.view.map && lv.view.map.fx.find((x) => x.id === id); return f ? lv.view.shown(f) : null; }
  return { start, debug, liveView: () => { const v = views.get(liveId); return v ? v.view : null; }, mapOf: (id) => { const v = views.get(id || liveId); return v ? v.view.map : null; }, probe, probeMap, coverage, sees, fogAt, fxShown, treeProbe: (p) => { const lv = views.get(liveId); if (lv) { lv.view.treeProbe = p; lv.view.redrawSoon(); } return !!lv; }, burn: (on) => overlays && overlays.burn(on), atlasProject: (x, y) => (atlas ? atlas.project(x, y) : null), atlasUnproject: (x, y) => (atlas ? atlas.unproject(x, y) : null) };
})();
window.__table = { gridAt: (x, y, part) => { const v = Table.liveView && Table.liveView(); return v ? v.gridAlphaAt(x, y, part) : -1; }, /* (11 Dec 2026, self-test: the grid's lines round a map point) */ mapOf: (id) => Table.mapOf(id), /* (for the self-test: the map a view holds) */ treeProbe: (p) => Table.treeProbe(p), atlasProject: (x, y) => Table.atlasProject(x, y), atlasUnproject: (x, y) => Table.atlasUnproject(x, y), burn: (on) => Table.burn(on), debug: () => Table.debug(), probe: (l, x, y) => Table.probe(l, x, y), probeMap: (l, x, y) => Table.probeMap(l, x, y), coverage: (l) => Table.coverage(l), sees: (x, y) => Table.sees(x, y), fogAt: (x, y) => Table.fogAt(x, y), fxShown: (id) => Table.fxShown(id) };
