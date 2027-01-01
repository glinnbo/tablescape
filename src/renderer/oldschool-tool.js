// The Draw tool (Beta 3.22) on the GM screen: drawing an Oldschool map on the grid.
//   Room / Round       drag a box (Shift: a square or a circle)
//   Shape              click its corners; click the first one again, double-click, Enter or right-click closes it
//   Brush              paint freely (caves)
//   Erase              a box, a round or a brush that takes floor, walls and pillars away (Alt erases with any tool)
//   Wall               drag a wall line from corner to corner
//   Pillar             click a square
//   Stairs             drag where they go: they climb toward where you drag
//   Door               click a grid line: a door or a secret door there; drag along it: one of any length
//   Window             the same for a window (Beta 3.35: a tool of its own)
//   Tile               (Beta 3.37) another tile on floor that is there, and nothing else (not its level, edge or shape):
//                      click a floor for the whole of it, or paint the tile onto the floors under the brush
//   (Beta 3.28: Corridor, Floor and Pieces are gone; what they made still draws. Beta 3.29: Ground is gone)
// What is drawn is kept in map.os (mapstate.js); the picture is made from it here (oldschool.js) and sent to main,
// which makes it the map's picture and its outlines the walls for sight. gm-play.js hands the pointer to this tool.
'use strict';

const OldschoolTool = (() => {
  const { h, iconEl, toast, clamp, round, askText, openMenu } = UI;
  const ts = window.ts;
  const TOOLS = [
    { id: 'room', label: 'Box', icon: 'square', tip: 'Drag a box (Shift: a square)' }, // (YH33: one name, Box)
    { id: 'shape', label: 'Shape', icon: 'polygon', tip: 'Click the corners; click the first again (or Enter) to close it' },
    { id: 'round', label: 'Round', icon: 'circle', tip: 'Drag a round room (Shift: a circle)' },
    { id: 'brush', label: 'Brush', icon: 'brush', tip: 'Paint freely: caves, rough ground' },
    { id: 'bucket', label: 'Bucket', icon: 'droplet', tip: 'Click a room: its walls say how far the floor goes' }, // (1 Jan 2027)
    { id: 'floor', label: 'Tile', icon: 'color-swatch', tip: 'Another tile on a floor that is there: nothing else changes' },
    { id: 'erase', label: 'Erase', icon: 'eraser', tip: 'Take floor, walls and pillars away (Alt erases with any tool)' },
    { id: 'wall', label: 'Wall', icon: 'wall', tip: 'Drag a wall, or click corner by corner (Enter ends it). Click one that is there to change it' },
    { id: 'pillar', label: 'Pillar', icon: 'square-dashed', tip: 'Click where a pillar goes; click one that is there to change it' },
    { id: 'stairs', label: 'Stairs', icon: 'stairs', tip: 'Drag where they go: they climb toward where you drag. Click some that are there to change them' },
    { id: 'door', label: 'Door', icon: 'door', tip: 'Click a wall or a grid line: a door there; drag along it: a longer one' },
    { id: 'window', label: 'Window', icon: 'window', tip: 'Click a wall or a grid line: a window there; drag along it: a longer one' },
    { id: 'light', label: 'Light', icon: 'flame', tip: 'Click a wall: a torch or a lantern on it, its light in the room. Lamps, candles and a cooking fire go where you click' }, // (Beta 3.49)
  ];
  // Beta 3.28: Corridor, Floor and Pieces left the toolbar (what they made still draws and erases)
  // Beta 3.25: the ground the Ground tool lays (the effects of the same name, with a pool in the picture)
  const GROUNDS = [
    { id: 'water', label: 'Water', icon: 'ripple', color: 'rgba(40,110,125,0.85)' },
    { id: 'lava', label: 'Lava', icon: 'volcano', color: 'rgba(220,80,20,0.9)' },
    { id: 'acid', label: 'Acid', icon: 'flask', color: 'rgba(110,180,40,0.85)' },
    { id: 'darkness', label: 'Magical darkness', icon: 'spiral', color: 'rgba(6,4,10,0.92)' },
    { id: 'swamp', label: 'Swamp', icon: 'plant', color: 'rgba(70,84,40,0.9)' },
  ];
  const AREA_TOOLS = ['room', 'shape', 'round', 'brush'];
  const OWN = new Set(['osbox', 'ospath', 'osbrush', 'osline', 'osstairs', 'osdoor', 'oslight', 'oszap', 'ospick']); // (Beta 3.51: oslight, a picked light dragged)
  const EDGE_LABEL = { walls: 'Walls', rock: 'Rock', ledge: 'Ledge', cliff: 'Cliff', fade: 'Fade' }; // (10 Dec 2026: Drop and Rise are tiles, Effects → Nature, not edges)

  function create(ctx) {
    const { ui, cmd } = ctx;
    const S = () => ctx.state();
    const view = () => ctx.view();
    const map = () => (S() ? S().map : null);
    // (Floors, 15 Dec 2026, Glinn: "I want to draw the floor") a drawn map that is a floor with a floor below: what is not
    // drawn is its hole, so Rock and Cliff stay at its edge (Oldschool: hole). Any other drawn map is made as before
    const holed = (m) => { const c = m && S() && S().campaign; if (!c) return false; for (const ch of c.chapters || []) for (const x of ch.maps || []) if (x.id === m.id) return !!(x.floor && x.floor.i > 0); return false; };
    const forBake = (m) => (holed(m) ? { os: m.os, grid: m.grid, hole: true } : m);
    const c = () => ctx.ctl;
    const first = Oldschool.FLOORS[0];
    const prefs = {
      tool: 'room', snap: 'sq', level: 0, width: 1, brush: 1.5, erase: 'box', edge: 'walls', mats: { ...Oldschool.DEFAULT_MAT }, ews: { ...Oldschool.EDGE_W0 }, // (ews, 1 Jan 2027: how thick a room's walls and rock are, in squares)
     
      rough: 0, /* (XA4: how jagged the brush's edge is, 0 to 1) */ line: { w: 0.5, h: 1, mat: 'stone_wall' }, pillar: { r: 0.25, round: false }, gap: 2, bucketWalls: true, /* (1 Jan 2027: the bucket: openings of so many squares count as shut; the map's own walls are drawn with the floor) */ fillEdge: 'walls', /* (what the bucket's floors end in, as Edge of the Box) */ door: 'door', doorLeaf: 'wood', thruLeaf: 'portcullis', windowLeaf: 'clear', floorMode: 'tile', piece: 'tavern', turn: 0, ground: 'water', groundShape: 'box', mixW: 1.5, mixU: 0.5, mixT: 0.5, floorHow: 'click', fx: null, tint: '', waterTint: '', fxSoft: true, fxShape: 'box', // (Beta 3.43: an effect picked instead of a tile, the grass's colour, its soft edge; 3.46: the water's colour, how the effect is drawn)
      floor: first ? { rel: Oldschool.relOf(first) } : null,
    };
    try { const saved = JSON.parse(localStorage.getItem('osPrefs') || '{}'); if ('mix' in saved && !('mixU' in saved)) { delete saved.mix; delete saved.mixW; } Object.assign(prefs, saved, { mats: { ...prefs.mats, ...(saved.mats || {}) }, ews: { ...prefs.ews, ...(saved.ews || {}) }, line: { ...prefs.line, ...(saved.line || {}) }, pillar: { ...prefs.pillar, ...(saved.pillar || {}) } }); } catch {}
    if (prefs.door === 'window') { prefs.door = 'door'; if (prefs.tool === 'door') prefs.tool = 'window'; } // (Beta 3.35: windows have a tool of their own)
    prefs.floorMode = 'tile'; // (Beta 3.37: the Tile tool changes the tile alone)
    if (prefs.tool === 'floor' && !prefs.tex) { prefs.tex = true; prefs.texShape = 'fill'; } // (Beta 3.49: Tile is the group Texture; whole floor is its Fill)
    if (prefs.floorHow === 'paint') { prefs.floorHow = 'click'; if (prefs.tex) { prefs.texShape = 'brush'; prefs.tool = 'brush'; } }
    if (!TOOLS.some((x) => x.id === prefs.tool)) prefs.tool = 'room';
    if (!Oldschool.EDGES.includes(prefs.edge)) prefs.edge = 'walls'; // (10 Dec 2026: Rise was an edge for a day)
    delete prefs.gTab; delete prefs.fillWhat; // (YH6: Fill begins with Tile) (YH2: Ground is not kept between sessions: Draw opens ready to draw)
    delete prefs.pick; delete prefs.hall; delete prefs.fillFor; if (prefs.doorLeaf === 'portcullis' || prefs.doorLeaf === 'wire') { prefs.thruLeaf = prefs.doorLeaf; prefs.doorLeaf = 'wood'; if (prefs.door !== 'secret') prefs.door = 'thru'; } // (1 Jan 2027: see-through doors have their own leaves)
    ui.os = { ...prefs, poly: null };
    const O = ui.os;
    const save = () => { try { const { poly, lightSel: sel0, gTab, pick: pk0, hall, fillFor, ...keep } = O; void hall; if (fillFor === 'hall') keep.floor = O.roomFloor; void poly; void sel0; void gTab; void pk0; localStorage.setItem('osPrefs', JSON.stringify(keep)); } catch {} };
    let lib = []; // the library's tiles (with their squares)
    let libRev = 0; let hashFor = null; let hashWas = null; // (Speed 3, WC8: the drawing's fingerprint, kept while nothing it depends on changed)
    let libAt = 0;
    async function loadLib(force) {
      if (!force && Date.now() - libAt < 5000) return;
      libAt = Date.now();
      try { lib = (await ts.library('list')).filter((x) => x.cat === 'tiles'); } catch { lib = []; }
      libRev++;
      update(); ctx.refreshPop();
    }

    // ---------- the grid ----------
    const grid = () => (map() ? map().grid : { size: 1, ox: 0, oy: 0 });
    const g = () => grid().size || 1;
    // 4.1 (Glinn, 25 Dec 2026): on a map of hexes what is drawn snaps to the hexes' rows (Hexes: to the lines between two
    // rows, Half: to their middles too) and along a row to the edges and middles of the hexes. Walls stay straight. A
    // cell is then one hex of a row: as wide as a hex, as high as a row. (null: the grid is squares)
    //   flat: hex columns, the rows run down the map; step: along a row; row: from one row to the next
    const hexes = () => { const G = grid(); return map() && Geom.isHex(G) ? { flat: Geom.hexFlat(G), step: g() / 2, row: (g() * Math.sqrt(3)) / 2 } : null; };
    const cellsOf = (v) => `${v} ${hexes() ? (v === 1 ? 'hex' : 'hexes') : v === 1 ? 'square' : 'squares'}`;
    const onRows = (H, p) => { const G = grid(); const x = p.x - G.ox; const y = p.y - G.oy; return H.flat ? [y, x] : [x, y]; }; // (along the rows, across them)
    const offRows = (H, a, b) => { const G = grid(); return { x: round(G.ox + (H.flat ? b : a), 4), y: round(G.oy + (H.flat ? a : b), 4) }; };
    // the lines across the rows that count: between two rows, with Half their middles too
    const rowLine = (H, b) => (O.snap === 'half' ? Math.round(b / (H.row / 2)) * (H.row / 2) : (Math.floor(b / H.row) + 0.5) * H.row);
    // one cell of the grid, across and down
    const cell = () => {
      const H = hexes(); const k = O.snap === 'half' ? 0.5 : 1; if (!H) return { w: g() * k, h: g() * k };
      return H.flat ? { w: H.row * k, h: g() * k } : { w: g() * k, h: H.row * k };
    };
    function snapCorner(p, free) {
      const G = grid(); const s = O.snap === 'half' ? g() / 2 : g();
      if (free || O.snap === 'free') return { x: round(p.x, 3), y: round(p.y, 3) };
      const H = hexes(); if (H) { const [a, b] = onRows(H, p); return offRows(H, Math.round(a / H.step) * H.step, rowLine(H, b)); }
      return { x: round(G.ox + Math.round((p.x - G.ox) / s) * s, 4), y: round(G.oy + Math.round((p.y - G.oy) / s) * s, 4) };
    }
    function snapCenter(p, free) {
      const G = grid(); const s = O.snap === 'half' ? g() / 2 : g();
      if (free || O.snap === 'free') return { x: round(p.x, 3), y: round(p.y, 3) };
      const H = hexes(); if (H) {
        const [a, b] = onRows(H, p);
        if (O.snap === 'half') return offRows(H, (Math.floor(a / H.step) + 0.5) * H.step, (Math.floor(b / (H.row / 2)) + 0.5) * (H.row / 2));
        const r = Math.round(b / H.row); const o = r % 2 ? H.step : 0; // (every other row stands half a hex along)
        return offRows(H, Math.round((a - o) / g()) * g() + o, r * H.row);
      }
      return { x: round(G.ox + (Math.floor((p.x - G.ox) / s) + 0.5) * s, 4), y: round(G.oy + (Math.floor((p.y - G.oy) / s) + 0.5) * s, 4) };
    }
    // Beta 3.35: a pillar of 2, 4, 6 or 8 squares sits on a grid corner, so it covers whole squares; others on a square
    // XA1 (Glinn, 26 Nov 2026): a pillar's size in half squares, with a quarter at the start: 0.25, 0.5, 1, 1.5 … 8
    // (a square is an inch on the table). It was 0.2 to 8 in steps of a tenth: eighty stops
    const PILLAR_SIZES = [0.25, 0.5, ...Array.from({ length: 15 }, (_, i) => 1 + i * 0.5)];
    const pillarStop = (size) => PILLAR_SIZES.reduce((best, v, i) => (Math.abs(v - size) < Math.abs(PILLAR_SIZES[best] - size) ? i : best), 0);
    O.pillar.r = PILLAR_SIZES[pillarStop(O.pillar.r * 2)] / 2; // (a size kept from before goes to the nearest stop)
    const pillarAt = (p, free, r = O.pillar.r) => { const n = r * 2; if (!free && hexes()) return O.snap === 'half' ? snapCorner(p) : snapCenter(p); /* (4.1: in a hex; Half: on its edges too) */ return !free && Math.abs(n - Math.round(n)) < 1e-6 && Math.round(n) % 2 === 0 ? snapCorner(p) : snapCenter(p, free); };
    // a corridor's line runs through square centres (odd widths) or along grid lines (even ones)
    const snapCorr = (p, free) => (free || O.snap === 'free' ? snapCorner(p, true) : O.width % 2 === 1 ? snapCenter(p) : snapCorner(p));

    // ---------- what a new floor gets ----------
    const ownEw = (edge, w) => (Oldschool.EDGE_W0[edge] && Oldschool.edgeStep(edge, w) ? w : null); // (null: as thick as ever; nothing is kept on the room)
    const areaLook = () => ({ ...(ownEw(O.edge, O.ews[O.edge]) ? { ew: O.ews[O.edge] } : {}), tile: O.floor, edge: O.edge, mat: O.edge === 'ledge' ? 'stone_wall' : O.mats[O.edge] || Oldschool.DEFAULT_MAT[O.edge], level: O.level, mixW: O.mixW, mixU: O.mixU, mixT: O.mixT });
    // Beta 3.43: an effect picked instead of a tile (grass, water, lava, shimmer, pulse, ripple). What is drawn then
    // is the effect alone, over the floors that are there. Beta 3.46: the effects are a blue block of their own under
    // Tile, each drawn with a box, round, a shape, a brush, poured over one height (Fill) or taken away (Erase; Alt
    // with the others does that too)
    const FX_SHAPES = [
      { id: 'box', label: 'Box', icon: 'square', tool: 'room', tip: 'Drag a box (Shift: a square · Alt: take the effect away)' },
      { id: 'round', label: 'Round', icon: 'circle', tool: 'round', tip: 'Drag a round patch (Shift: a circle)' },
      { id: 'shape', label: 'Shape', icon: 'polygon', tool: 'shape', tip: 'Click the corners; click the first again (or Enter) to close it' },
      { id: 'brush', label: 'Brush', icon: 'brush', tool: 'brush', tip: 'Paint it on freely' },
      { id: 'fill', label: 'Fill', icon: 'droplet', tool: 'fxfill', tip: 'Click a floor: the effect on all the floor at that height that is joined to it (water fills a pit to its rim)' },
      { id: 'erase', label: 'Erase', icon: 'eraser', tool: 'brush', tip: 'Take effects away; the floor stays' }, // (YH10: with Box, Round or Brush, as Terrain's Erase)
    ];
    const FX_TOOLS = [...AREA_TOOLS, 'fxfill'];
    // Beta 3.49: the tools stand in four groups (Glinn: "tools that create floor and rooms; tools that create objects
    // and functional things; tools that stylize a scene", and Texture as a group of its own). The group's tabs are the
    // first column, its painting tools (or, for Structure, its things) the second. What is painted is picked in the panel.
    // (9 Dec 2026, Glinn: "Move all of the Ground/below functions to a new Foldout above Terrain", "move these to the top
    // of the Ground menu itself") Ground: what lies around the drawing and far below its drops, picked from pictures on
    // top of its panel (no second column); the picked one's own sliders under them (10 Dec 2026: the drops are the Drop
    // tile's, painted on the drawing as on a picture: how deep and the fog are on its card)
    const GROUPS = [
      { id: 'ground', label: 'Ground', icon: 'world', /* (YH31: its own icon, not Layers') */ tip: 'What lies around the drawing and far below it' },
      { id: 'terrain', label: 'Terrain', icon: 'mountain', tip: 'Floors and rooms: make them, raise or lower them, take them away' },
      { id: 'structure', label: 'Structure', icon: 'building-castle', tip: 'What stands on the floor: walls, pillars, stairs, doors, windows, lights' },
      { id: 'texture', label: 'Texture', icon: 'color-swatch', tip: 'Another tile on a floor that is there: nothing else changes' },
      { id: 'style', label: 'Style', icon: 'sparkles', tip: 'Living effects over any floor: grass, water, wet floor, lava, shimmer, pulse, ripple' },
    ];
    const TERRAIN = ['room', 'round', 'shape', 'brush', 'bucket', 'erase']; // (Terrain's painting tools, in the order of the others' shapes)
    // Texture's painting tools: the picked tile laid into the floors under a box, a round, a shape or the brush; Fill
    // gives the whole floor clicked the tile; Erase takes painted textures away (a box dragged over them)
    const TEX_SHAPES = [
      { id: 'box', label: 'Box', icon: 'square', tool: 'room', tip: 'Drag a box: the tile on the floors under it' },
      { id: 'round', label: 'Round', icon: 'circle', tool: 'round', tip: 'Drag a round patch (Shift: a circle)' },
      { id: 'shape', label: 'Shape', icon: 'polygon', tool: 'shape', tip: 'Click the corners; click the first again (or Enter) to close it' },
      { id: 'brush', label: 'Brush', icon: 'brush', tool: 'brush', tip: 'Paint the tile onto the floors under the brush' },
      { id: 'fill', label: 'Fill', icon: 'droplet', tool: 'floor', tip: 'Click a floor: the whole of it gets the tile' },
      { id: 'erase', label: 'Erase', icon: 'eraser', tool: 'room', tip: 'Click a painted texture, or drag over several: they go, the floor stays' },
    ];
    // YH10 (audit 12 Dec 2026): every group's Erase has Box, Round and Brush, one choice for all of them (O.erase)
    // (26 Dec 2026, Glinn: and Shape; it was there with Alt alone, where nobody found it)
    // (27 Dec 2026, Glinn: "another row of indicators for the erase brush shape") they are tabs beside Erase, a third column
    const ERASE_BY = [
      { id: 'box', label: 'Box', icon: 'square', tip: 'Drag a box' },
      { id: 'round', label: 'Round', icon: 'circle', tip: 'Drag a round patch (Shift: a circle)' },
      { id: 'shape', label: 'Shape', icon: 'polygon', tip: 'Click the corners; click the first again (or Enter) to close it' },
      { id: 'brush', label: 'Brush', icon: 'brush', tip: 'Brush over it' },
    ];
    const eraseTool = () => ({ round: 'round', shape: 'shape', brush: 'brush' })[O.erase] || 'room';
    const shapeCut = () => O.erase === 'shape' && (O.tool === 'erase' || (texNow() && texShape() === 'erase') || (!!fxNow() && O.fxShape === 'erase'));
    const shapeTool = (x) => (x.id === 'erase' ? eraseTool() : x.tool);
    // Beta 3.51: a light that is there can be picked with the Light tool (a click on it): then it is dragged, and the
    // panel shows and changes that light. Beta 3.54: a light is one thing (fixtures.js); O.lightSel: its id (not kept
    // between sessions). The panel is the one of Effects → Light → Light sources (gm-play.js lightPanel)
    const lightSel = () => { const m = map(); const f = m && O.lightSel ? (m.fx || []).find((x) => x.id === O.lightSel && Fixtures.isLight(x)) : null; if (!f && O.lightSel) O.lightSel = null; return f || null; };
    const wallLight = (f) => !!(f && f.holder && Fixtures.BY[f.holder] && Fixtures.BY[f.holder].wall != null);
    function removeLight(f) { O.lightSel = null; cmd('fx.remove', { id: f.id }).then((r) => { if (r && r.ok) toast(r.label || 'Light removed', { undo: () => cmd('history.undo', { mapId: r && r.mapId, step: r && r.step }) }); ctx.openPop('oldschool'); drawPreview(); }); }
    // ---------- walls, rooms, pillars and stairs that are there (1 Jan 2027, Glinn: "we have limited resources when editing
    // walls that were placed", after the mock-up draw-walls) ----------
    // With Wall in hand every corner has a dot, as in the Walls tool: a click on it starts a new wall there, a drag moves it
    // with every wall that meets there. A click on a wall picks it (O.pick: its id, not kept between sessions): the panel is
    // that wall's then, and it can be dragged; a room's wall picks the room, and its sides can be dragged. A drag from a wall
    // that is not picked draws a new one, as before. Pillars and stairs the same with their own tool. What goes along with a
    // drag (walls, doors, wall lights) works out oldschool-pick.js; it is made when the button is let go, in one undo step
    const OP = OldschoolPick; const GOLD = '#f0b44a';
    const PICKS = { wall: ['line', 'area'], pillar: ['pillar'], stairs: ['stairs'] };
    const isRoom = (it) => it.kind === 'area' && (it.edge === 'walls' || it.edge === 'rock') && ['rect', 'round', 'poly'].includes(it.shape);
    const pickNow = () => { const m = map(); const it = m && m.os && O.pick && !O.gTab ? m.os.items.find((x) => x.id === O.pick) : null; return it && (PICKS[O.tool] || []).includes(it.kind) ? it : null; };
    let floorWas = null; // (stairs picked: the panel's tile is theirs; the one in hand comes back after)
    function setPick(it) {
      if (O.pick === it.id) return; letGo();
      O.pick = it.id; if (it.kind === 'stairs' && it.tile) { floorWas = O.floor; O.floor = { ...it.tile }; }
      ctx.openPop('oldschool'); drawPreview(lastPt);
    }
    // rebuild: the panel shows what the tool in hand draws again
    function letGo(rebuild) { const had = !!O.pick; O.pick = null; if (floorWas) { O.floor = floorWas; floorWas = null; } if (had && rebuild) { if (ctx.popOpen()) ctx.openPop('oldschool'); drawPreview(lastPt); } return had; }
    // a change to the picked thing (key: a slider's, one undo step for the whole pull)
    function changePick(patch, key) { const it = pickNow(); if (!it) return; if (key) ctx.send(key, 'os.update', { id: it.id, ...patch }); else cmd('os.update', { id: it.id, ...patch }); }
    const pickWord = (it) => ({ line: 'Wall', area: 'Room', pillar: 'Pillar', stairs: 'Stairs' })[it.kind];
    function removePick() {
      const it = pickNow(); if (!it) return; const os = map().os; const left = { ...os, items: os.items.filter((x) => x !== it) };
      const ids = [it.id]; if (it.kind === 'line' || it.kind === 'area') for (const x of os.doors) if (doorOnWall(x) && !doorOnWall(x, left)) ids.push(x.id); // (its doors go with it)
      letGo(true);
      cmd('os.remove', { ids }).then((r) => { if (r && r.ok) toast(`${pickWord(it)} removed`, { undo: () => cmd('history.undo', { mapId: r && r.mapId, step: r && r.step }) }); });
    }
    // one pixel of the screen in map inches; how near to a dot the pointer takes it: 10 pixels, never a third of a square
    const pxIn = () => { const v = view(); const a = v.mapToPx(0, 0); const b = v.mapToPx(1, 0); return 1 / ((Math.hypot(b.x - a.x, b.y - a.y) || 1) * ((v.cam && v.cam.s) || 1)); };
    const reachIn = () => Math.min(10 * pxIn(), g() * 0.3);
    const cutAfter = (i, x, y) => { const m = map(); return m.os.items.some((it, k) => k > i && it.kind === 'cut' && Oldschool.holds(Oldschool.wholeShape(it, m), x, y)); }; // (erased there since)
    // the corners that show: of the walls, and of the rooms where a wall still bends (not one that lies in another floor)
    let dotMemo = null;
    function dots() {
      const m = map(); if (!m || !m.os) return []; const key = `${m.id}|${m.osRev}|${g()}`;
      if (dotMemo && dotMemo.key === key && dotMemo.items === m.os.items.length) return dotMemo.list;
      const seen = new Map(); const e = g() * 0.12;
      m.os.items.forEach((it, i) => {
        if (it.kind !== 'line' && !isRoom(it)) return;
        for (const [x, y] of OP.corners(it)) {
          const k = `${Math.round(x * 200)},${Math.round(y * 200)}`; if (seen.has(k)) continue;
          if (it.kind === 'line') { if (!cutAfter(i, x, y)) seen.set(k, { x, y }); continue; }
          let inn = 0; let out = 0; for (let n = 0; n < 8; n++) { const a = (n + 0.5) * (Math.PI / 4); if (Oldschool.areaAt(m.os, x + e * Math.cos(a), y + e * Math.sin(a)) === it) inn++; else out++; } if (inn && out) seen.set(k, { x, y });
        }
      });
      dotMemo = { key, items: m.os.items.length, list: [...seen.values()] }; return dotMemo.list;
    }
    const nearest = (list, pt, not) => { let best = null; let bd = reachIn(); for (const q of list) { const d = Math.hypot(q.x - pt.x, q.y - pt.y); if (d < bd && !(not && Math.hypot(q.x - not[0], q.y - not[1]) < 2e-3)) { bd = d; best = q; } } return best; };
    const cornerAt = (pt) => { if (O.tool === 'wall') return nearest(dots(), pt); const p = pickNow(); return p && p.kind === 'stairs' ? nearest(OP.corners(p).map(([x, y]) => ({ x, y })), pt) : null; };
    // where a wall's corner goes: onto one that is there, else to the grid
    const wallSnap = (pt, not) => { const q = nearest(dots(), pt, not); return q ? { x: q.x, y: q.y } : snapCorner(pt); };
    const onLineOf = (it, pt) => OP.legs(it).some((l) => OP.onLeg(l, [pt.x, pt.y]).dist <= Math.max((it.w || 0) / 2, 5 * pxIn()));
    // the side of a room whose wall lies under the pointer (the wall stands outside the floor). held: the room is picked, its
    // side counts from a little inside too, and where it has no wall of its own
    function sideAt(it, pt, held) {
      const s = g(); const band = s * Math.min(it.edge === 'rock' ? 0.55 : 1, Oldschool.edgeW(it)); const os = map().os; const e = s * 0.12; const mine = Oldschool.areaAt(os, pt.x, pt.y) === it;
      const ok = (off) => (held ? off <= (mine ? reachIn() : Math.max(band, reachIn())) : !mine && off > s * 0.06 && off <= band);
      const walled = (x, y, nx, ny) => { const A = Oldschool.areaAt(os, x + nx * e, y + ny * e); const B = Oldschool.areaAt(os, x - nx * e, y - ny * e); return (A === it) !== (B === it); };
      if (it.shape === 'round') {
        const a = OP.offRound(it, [pt.x, pt.y]); if (!a || !ok(a.dist)) return null; const [x, y] = OP.at(OP.boxOf(it), a.a); if (!held && !walled(x, y, Math.cos(a.a), Math.sin(a.a))) return null;
        return { i: [1, 2, 3, 0][((Math.round(a.a / (Math.PI / 2)) % 4) + 4) % 4], off: a.dist };
      }
      let best = null;
      OP.legs(it).forEach((l, i) => {
        const o = OP.onLeg(l, [pt.x, pt.y]); const off = Math.abs(o.off); if (o.t < -band || o.t > o.L + band || !ok(off) || (best && best.off <= off)) return;
        const t = Math.max(Math.min(e, o.L / 2), Math.min(o.L - Math.min(e, o.L / 2), o.t)); if (!held && !walled(l[0][0] + o.ux * t, l[0][1] + o.uy * t, -o.uy, o.ux)) return;
        best = { i, off };
      });
      return best;
    }
    // what a click with the tool in hand would pick (the last one drawn lies on top; a wall before a room)
    function pickAt(pt) {
      const m = map(); if (!m || !m.os) return null; const I = m.os.items; const last = (f) => { for (let i = I.length - 1; i >= 0; i--) if (f(I[i], i)) return I[i]; return null; };
      if (O.tool === 'wall') return last((it, i) => it.kind === 'line' && onLineOf(it, pt) && !cutAfter(i, pt.x, pt.y)) || last((it) => isRoom(it) && !!sideAt(it, pt));
      if (O.tool === 'pillar') return last((it, i) => it.kind === 'pillar' && Math.hypot(pt.x - it.pts[0][0], pt.y - it.pts[0][1]) <= it.r * (it.round ? 1 : 1.42) && (it.round || Math.max(Math.abs(pt.x - it.pts[0][0]), Math.abs(pt.y - it.pts[0][1])) <= it.r) && !cutAfter(i, pt.x, pt.y));
      if (O.tool === 'stairs') return last((it, i) => it.kind === 'stairs' && inBox(it, pt) && !cutAfter(i, pt.x, pt.y));
      return null;
    }
    const inBox = (it, pt) => { const [x0, y0, x1, y1] = OP.boxOf(it); return pt.x >= x0 && pt.x <= x1 && pt.y >= y0 && pt.y <= y1; };
    // what a press takes hold of: a dot, or the picked thing itself (null: nothing)
    function holdAt(pt) {
      const pk = pickNow(); const c = cornerAt(pt);
      if (c) { const mine = pk && OP.corners(pk).some((q) => OP.same(q, [c.x, c.y])); return { part: 'corner', at: [c.x, c.y], id: mine ? pk.id : null, only: !!mine && pk.kind === 'line', what: O.tool, slack: 7 }; } // (a picked wall is drawn off a room's corner; the room stays)
      if (O.tool === 'pillar') { const it = pickAt(pt); return it ? { part: 'body', id: it.id, slack: 4, tap: it.id } : null; } // (a pillar moves without being picked first: a drag from it was nothing else)
      if (!pk) return null;
      if (pk.kind === 'area') { const s = sideAt(pk, pt, true); return s ? { part: 'side', id: pk.id, i: s.i, slack: 4 } : null; }
      return (pk.kind === 'stairs' ? inBox(pk, pt) : onLineOf(pk, pt)) ? { part: 'body', id: pk.id, slack: 4 } : null;
    }
    // the press with Wall, Pillar or Stairs in hand (undefined: nothing there, the tool draws as ever)
    function pickDown(e, pt) {
      const hold = holdAt(pt); if (hold) return { kind: 'ospick', ...hold, from: pt, pt, sx: e.clientX, sy: e.clientY, moved: false };
      const hit = pickAt(pt); if (!hit && !pickNow()) return undefined;
      if (O.tool === 'pillar') { letGo(true); return null; } // (as with a light: a click beside a picked one lets go of it)
      const p = O.tool === 'wall' ? wallSnap(pt) : snapCorner(pt); return { kind: O.tool === 'wall' ? 'osline' : 'osstairs', a: p, b: p, start: pt, tap: hit ? hit.id : 'off' };
    }
    const pickTap = (d) => { const it = d.tap === 'off' ? null : map().os.items.find((x) => x.id === d.tap); if (it) setPick(it); else letGo(true); };
    // where the drag would put it: d for OldschoolPick.plan, and what that gives
    function planOf(d, straight) {
      const m = map(); const os = m.os; const s = g(); const pt = d.pt; const it = d.id && os.items.find((x) => x.id === d.id); if (d.id && !it) return null; let q;
      if (d.part === 'corner') {
        q = d.what === 'stairs' ? snapCorner(pt) : wallSnap(pt, d.at);
        if (straight && d.what !== 'stairs') { const w = os.items.find((x) => x.kind === 'line' && (!d.only || x.id === d.id) && x.pts.some((z) => OP.same(z, d.at))); if (w) { const k = w.pts.findIndex((z) => OP.same(z, d.at)); const n = w.pts[k ? k - 1 : 1]; q = wallTo({ x: n[0], y: n[1] }, pt, true); } } // (Shift: straight, seen from the corner before)
        d.to = [q.x, q.y];
      } else if (d.part === 'side') { q = snapCorner(pt); d.to = [q.x, q.y]; }
      else {
        const C = it.kind === 'pillar' ? it.pts : OP.corners(it); const a = C.reduce((b, c2) => (Math.hypot(c2[0] - d.from.x, c2[1] - d.from.y) < Math.hypot(b[0] - d.from.x, b[1] - d.from.y) ? c2 : b)); // (the corner nearest to the hand goes to the grid, the rest with it)
        const w = { x: a[0] + pt.x - d.from.x, y: a[1] + pt.y - d.from.y }; q = it.kind === 'pillar' ? pillarAt(w, false, it.r / s) : snapCorner(w); d.dx = q.x - a[0]; d.dy = q.y - a[1];
      }
      const key = `${m.osRev}|${d.to}|${d.dx}|${d.dy}`; if (d.key === key) return d.plan; d.key = key;
      const c1 = cell(); const min = O.snap === 'free' ? { w: s / 2, h: s / 2 } : c1;
      return (d.plan = OP.plan(os, d, { g: s, min, lights: (m.fx || []).filter((f) => wallLight(f) && f.wall) }));
    }
    function pickUp(d) {
      if (!d.moved) {
        if (d.tap) { pickTap(d); return; }
        if (d.part === 'corner' && d.what === 'wall') { const was = letGo(); O.poly = { pts: [[...d.at]], line: true }; if (was && ctx.popOpen()) ctx.openPop('oldschool'); drawPreview(lastPt); } // (a click on a dot: a new wall from there)
        return;
      }
      const P = planOf(d, shiftOn); if (!P) return; const it = d.id && map().os.items.find((x) => x.id === d.id); const room = P.items.find((x) => x.kind === 'area');
      const label = d.part === 'body' ? `${pickWord(it)} moved` : d.what === 'stairs' ? 'Stairs changed' : room && (d.part === 'side' || !P.items.some((x) => x.kind === 'line')) ? 'Room changed' : 'Wall changed';
      const at = Date.now(); const wait = [...P.items.map((x) => (x.kind === 'area' ? { ...x, at, rim: true } : { ...x, at })), ...P.doors.map((q) => ({ kind: 'door', ...q, at }))]; pending.push(...wait);
      if (d.tap && it) setPick(it);
      cmd('os.move', { items: P.items.map((x) => ({ id: x.id, pts: x.pts })), doors: P.doors, gone: P.gone, lights: P.lights, label }).then((r) => { if (r && r.tooBig) { tooBig(r.tooBig, wait); return; } if (r && r.ok) toast(r.label || label, { undo: () => cmd('history.undo', { mapId: r && r.mapId, step: r && r.step }) }); });
    }
    // what stands beside the pointer: how large the room is, how long the wall's stretches at that corner are
    function pickSize(d) {
      const P = d.moved && d.plan; if (!P || d.part === 'body') return '';
      const b = P.items.find((x) => OP.isBox(x) && (!d.id || x.id === d.id)); if (b) return boxText({ x: b.pts[0][0], y: b.pts[0][1] }, { x: b.pts[1][0], y: b.pts[1][1] });
      if (d.part !== 'corner') return ''; const w = P.items.find((x) => x.kind === 'line' && (!d.only || x.id === d.id)); if (!w) return '';
      const C = OP.corners(w); const k = C.findIndex((q) => Math.hypot(q[0] - d.to[0], q[1] - d.to[1]) < 3e-3); if (k < 0) return ''; const ring = OP.isRing(w); const o = (i) => (ring ? C[(i + C.length) % C.length] : C[i]);
      return [o(k - 1), o(k + 1)].filter(Boolean).map((q) => lenText({ x: q[0], y: q[1] }, { x: d.to[0], y: d.to[1] })).filter(Boolean).join(' · ');
    }
    // the hand over what can be dragged
    const pickHand = (pt) => !!pt && !altHeld && !O.poly && !!PICKS[O.tool] && !!holdAt(pt);
    let dotEls = null; let rimNo = 0; let dotsOf = '';
    function drawPicks(root, defs, pt, d, hair) {
      const px = hair / 1.5; const s = g(); const m = map(); if (!PICKS[O.tool]) return;
      const dot = (x, y, on) => el('circle', { class: `os-dot${on ? ' on' : ''}`, cx: x, cy: y, r: px * (on ? 6 : 4), fill: on ? GOLD : '#0d1720', stroke: on ? '#1b1206' : '#8fd3ff', 'stroke-width': px * 1.5 });
      const pill = (x, y, a) => el('rect', { class: 'os-side', x: x - px * 11, y: y - px * 4, width: px * 22, height: px * 8, rx: px * 4, fill: GOLD, stroke: '#1b1206', 'stroke-width': px * 1.5, transform: `rotate(${a} ${x} ${y})` });
      // the line round a thing: a room's along its floor, a wall's round its stones (cut out with a mask, so the wall shows)
      const rim = (it, k = 2) => {
        if (it.kind !== 'line') return shapeEl(it, it.kind === 'area' ? 'none' : 'rgba(240,180,74,0.14)', { class: 'os-rim', stroke: GOLD, 'stroke-width': px * k });
        const xs = it.pts.map((q) => q[0]); const ys = it.pts.map((q) => q[1]); const pad = it.w * 3 + px * 20; const B = { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, width: Math.max(...xs) - Math.min(...xs) + 2 * pad, height: Math.max(...ys) - Math.min(...ys) + 2 * pad };
        const id = `os-rim-${++rimNo}`; const mk = el('mask', { id, maskUnits: 'userSpaceOnUse', ...B }); mk.append(el('rect', { ...B, fill: '#fff' }), shapeEl(it, '#000')); defs.append(mk);
        const r = shapeEl({ ...it, w: it.w + px * 2 * k }, GOLD); const G1 = el('g', { class: 'os-rim', mask: `url(#${id})` }); G1.append(r); return G1;
      };
      const handles = (it) => {
        if (it.kind === 'area') { if (it.shape === 'round') { const b = OP.boxOf(it); for (let i = 0; i < 4; i++) { const [x, y] = OP.at(b, (i * Math.PI) / 2); root.append(pill(x, y, i % 2 ? 0 : 90)); } } else for (const [a, b] of OP.legs(it)) root.append(pill((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI)); }
        for (const [x, y] of OP.corners(it)) root.append(dot(x, y, true));
      };
      const pk = pickNow(); const plan = d && d.kind === 'ospick' && d.moved ? d.plan : null; const going = new Set(plan ? plan.items.map((x) => x.id) : []);
      if (plan) {
        for (const it of m.os.items) if (going.has(it.id)) root.append(it.kind === 'area' ? shapeEl(it, 'none', { stroke: GOLD, 'stroke-width': px * 1.5, 'stroke-dasharray': `${px * 6} ${px * 5}`, opacity: '0.6' }) : shapeEl(it, 'rgba(10,10,12,0.5)')); // (where it was)
        for (const q of m.os.doors) if (plan.gone.includes(q.id)) root.append(el('line', { class: 'os-doorgone', x1: q.x1, y1: q.y1, x2: q.x2, y2: q.y2, stroke: 'rgba(10,10,12,0.7)', 'stroke-width': s * 0.3 }));
        for (const it of plan.items) { if (it.kind !== 'area') root.append(shapeEl(it, 'rgba(140,135,128,0.92)')); const r = rim(it); if (r) root.append(r); }
        for (const q of plan.doors) root.append(shapeEl({ kind: 'door', ...q }));
      }
      if (O.tool === 'wall' && s / px >= 10) { // (every corner; kept while nothing changed: a big drawing has hundreds)
        const key = `${m.id}|${m.osRev}|${m.os.items.length}|${hair}`; if (!dotEls || dotEls.key !== key) { const G1 = el('g', { class: 'os-dots' }); for (const q of dots()) G1.append(dot(q.x, q.y, false)); dotEls = { key, G1 }; }
        root.append(dotEls.G1);
      }
      if (pk && !going.has(pk.id)) { const r = rim(pk); if (r) root.append(r); handles(pk); } else if (pk) for (const it of plan.items) if (it.id === pk.id) handles(it);
      if (plan && d.part === 'corner' && !pk) { const q = plan.items.flatMap((it) => OP.corners(it)).find((z) => OP.same(z, d.to, 3e-3)); if (q) root.append(dot(q[0], q[1], true)); }
      if (pt && !d && !altHeld) { // what a click would take
        const c1 = cornerAt(pt);
        if (c1) root.append(el('circle', { class: 'os-dot-ring', cx: c1.x, cy: c1.y, r: px * 11, fill: 'rgba(240,180,74,0.18)', stroke: GOLD, 'stroke-width': px * 1.5 }), dot(c1.x, c1.y, true));
        else if (!O.poly) { const hit = pickAt(pt); if (hit && hit !== pk) { const r = rim(hit, 1.5); if (r) { r.setAttribute('opacity', '0.6'); root.append(r); } } }
      }
    }
    const texShape = () => (TEX_SHAPES.some((x) => x.id === O.texShape) ? O.texShape : 'fill');
    const texNow = () => !!O.tex && !O.fx && (AREA_TOOLS.includes(O.tool) || O.tool === 'floor');
    const groupNow = () => (O.gTab ? 'ground' : fxNow() ? 'style' : texNow() ? 'texture' : PARTS.includes(O.tool) ? 'structure' : 'terrain');
    // YH27 (audit 12 Dec 2026): Draw's floating lists close when Draw is left or another group is picked (a click in a
    // list left open changed something unseen)
    const DRAW_LISTS = ['ostiles', 'osgtiles', 'osmats', 'osrockmats', 'oslinemats'];
    function closeLists() { if (ctx.hidePanel) for (const id of DRAW_LISTS) ctx.hidePanel(id); }
    function pickGroup(id) {
      settle(); // (VG3)
      if (id !== groupNow()) closeLists(); // (YH27)
      O.gTab = id === 'ground'; if (O.gTab) return; // (the tool in hand stays: it is back with its group)
      if (id === 'style') { O.tex = false; O.fx = Oldschool.LIVE_FX.some((x) => x.id === O.lastFx) ? O.lastFx : Oldschool.LIVE_FX[0].id; O.tool = shapeTool(FX_SHAPES.find((x) => x.id === O.fxShape) || FX_SHAPES[0]); }
      else if (id === 'texture') { O.fx = null; O.tex = true; O.tool = shapeTool(TEX_SHAPES.find((x) => x.id === texShape())); }
      else if (id === 'structure') { O.fx = null; O.tex = false; O.tool = PARTS.includes(O.lastPart) ? O.lastPart : 'wall'; }
      else { O.fx = null; O.tex = false; O.tool = TERRAIN.includes(O.lastTerrain) ? O.lastTerrain : 'room'; }
    }
    const fxNow = () => (O.fx && FX_TOOLS.includes(O.tool) && Oldschool.LIVE_FX.some((x) => x.id === O.fx) ? O.fx : null);
    // YH32: the hint line in Texture and Style says what their picked tab does (null: the tool's own hint)
    const SHAPE_HINTS = {
      fx: { box: 'Drag a box · Shift: square · Alt: erase', round: 'Drag a round patch · Shift: circle · Alt: erase', shape: 'Click the corners · Enter or a click on the first closes it', brush: 'Paint it on · Alt: erase', fill: 'Click a floor: the effect over all of that height', erase: 'Go over effects: they go, the floor stays' },
      tex: { box: 'Drag a box: the tile on the floors under it · Alt: erase', round: 'Drag a round patch · Shift: circle · Alt: erase', shape: 'Click the corners · Enter or a click on the first closes it', brush: 'Paint the tile on · Alt: erase', fill: 'Click a floor: the whole of it gets the tile · Alt: erase', erase: 'Click a painted texture, or go over several: they go, the floor stays' },
    };
    const shapeHint = () => (O.gTab ? null : pickNow() ? `${({ line: 'Drag it, an end or a corner', area: 'Drag a side or a corner', pillar: 'Drag it', stairs: 'Drag it or a corner' })[pickNow().kind]} · Delete: remove it · Esc: let go` : dipNow() ? 'Click a floor to pick up its look · Esc: let go' : shapeCut() ? SHAPE_HINTS.tex.shape : fxNow() ? SHAPE_HINTS.fx[O.fxShape] || null : texNow() ? SHAPE_HINTS.tex[texShape()] || null : null);
    const fxInfo = (id) => Oldschool.LIVE_FX.find((x) => x.id === id) || null;
    const fxColor = (id) => (id === 'none' ? 'rgba(10,10,12,0.5)' : (fxInfo(id) || { color: 'rgba(255,255,255,0.4)' }).color);
    const fxTint = (fx) => (fx === 'grass' ? O.tint : fx === 'water' ? O.waterTint : '') || '';
    const made = (geo, cut) => {
      const fx = fxNow();
      const whole = !fx && wholeNow(geo.shape, cut) ? { whole: true } : {};
      if (!fx && texNow()) return cut ? { kind: 'texcut', ...geo } : { kind: 'paint', ...geo, ...whole, tile: O.floor, mixW: O.mixW, mixU: O.mixU, mixT: O.mixT }; // (Beta 3.49: Texture with every shape)
      if (fx) return { kind: 'live', ...geo, fx: cut ? 'none' : fx, ...(!cut && /^#[0-9a-f]{6}$/.test(fxTint(fx)) ? { tint: fxTint(fx) } : {}), mixW: O.fxSoft === false || geo.shape === 'fill' ? 0 : 1.5 };
      return { kind: cut ? 'cut' : 'area', ...geo, ...whole, ...(cut ? {} : areaLook()) };
    };
    // (26 Dec 2026, Glinn) Whole hexes: a sharp edge goes round the hexes instead of through them (a soft one has no line)
    // (the Brush has its own on and off, O.wholeBrush: whole hexes chosen for boxes do not change how it paints)
    const wholeNow = (shape, cut) => !!((shape === 'brush' ? O.wholeBrush : O.whole) && hexes() && ['rect', 'round', 'poly', 'brush'].includes(shape) && (cut || !O.mixW));
    // 26 Nov 2026: a drawn map has a maximum size (mapstate OS_MAX). What would pass it is not added: its outline
    // leaves the preview and a short message says why.
    // YH32: whether a texture or an effect drawn touches a floor at all (its points, and its box walked at half a square)
    function onFloor(item) {
      const pts = item.pts || []; if (!pts.length) return true;
      if (pts.some(([x, y]) => Oldschool.shownFloor(map(), x, y))) return true;
      if (item.shape === 'fill') return false;
      const r = item.r || 0; const xs = pts.map((q) => q[0]); const ys = pts.map((q) => q[1]);
      const x0 = Math.min(...xs) - r, x1 = Math.max(...xs) + r, y0 = Math.min(...ys) - r, y1 = Math.max(...ys) + r;
      const st = Math.max(g() / 2, (x1 - x0) / 40, (y1 - y0) / 40);
      for (let y = y0; y <= y1 + 1e-6; y += st) for (let x = x0; x <= x1 + 1e-6; x += st) if (Oldschool.shownFloor(map(), x, y)) return true;
      return false;
    }
    function tooBig(n, waiting) {
      count.refused++;
      const gone = new Set((waiting || []).filter(Boolean));
      if (gone.size) { pending = pending.filter((x) => !gone.has(x)); drawPreview(); }
      toast(`A drawn map can be ${n} × ${n} squares at most`, { kind: 'error', ms: 4000 });
    }
    function add(item, label, step = null) {
      if (!map() || !map().os) return;
      if ((item.kind === 'paint' || (item.kind === 'live' && item.fx !== 'none')) && !onFloor(item)) { toast('No floor here', { ms: 1400 }); drawPreview(); return Promise.resolve(null); } // (YH32: a tile or an effect over nothing: it would not show)
      if (item.kind === 'texcut') { dropTex(texHits(item)); drawPreview(); return Promise.resolve(null); } // (Texture → Erase: nothing is added)
      const wait = item.shape !== 'fill' ? { ...item, at: Date.now() } : null; // (a poured effect has no outline to show until the picture knows where it ran)
      if (wait) pending.push(wait);
      else if (item.kind === 'live' && item.pts && item.pts[0]) { // YH26 (audit 12 Dec 2026): a Fill has no outline: a short pulse of its colour where it was clicked
        pulses.push({ x: item.pts[0][0], y: item.pts[0][1], color: fxColor(item.fx), at: Date.now() });
        setTimeout(() => { pulses = pulses.filter((q) => Date.now() - q.at < PULSE_MS); drawPreview(lastPt, lastD); }, PULSE_MS + 30);
      }
      drawPreview();
      return cmd('os.add', step ? { item, coalesce: step } : { item }).then((r) => { if (r && r.tooBig) { tooBig(r.tooBig, [wait]); return r; } if (r && r.ok && label !== false) toast(label || r.label || 'Drawn', { undo: () => cmd('history.undo', { mapId: r && r.mapId, step: r && r.step }) }); return r; });
    }

    // ---------- the bucket (1 Jan 2027, Glinn: "a terrain bucket tool that works based on walls") ----------
    // What closes a room are the map's walls for sight: its own (from a file, or drawn by hand in Walls) and the drawing's.
    // rooms.js finds the rooms; the floor is a shape along the walls, and the map's own walls round it are drawn with it
    // (the Wall tool's material, thickness and height), since in a drawing two floors side by side have no wall between them
    let roomsOf = null; let roomsFrom = []; let roomsSig = ''; let roomsIs = null; let showAll = false;
    const isWall = (w) => w.kind !== 'invisible';
    const ownWalls = () => map().walls.filter((w) => !w.os && isWall(w));
    function roomsNow() {
      const m = map(); if (!m || !m.os) return null;
      if (roomsOf && roomsOf.w === m.walls && roomsOf.i === m.os.items && roomsOf.gap === O.gap) return roomsIs;
      roomsOf = { w: m.walls, i: m.os.items, gap: O.gap };
      const plan = planNow(); const s = g(); const rock = m.os.items.some((it) => it.kind === 'area' && it.edge === 'rock');
      // (the walls for sight that the drawing made of those walls lie a little beside them, rock's half a square: the walls themselves count)
      const made = (w) => w.os && !w.door && plan.length && [0.2, 0.5, 0.8].filter((t) => nearSeg(plan, w.x1 + (w.x2 - w.x1) * t, w.y1 + (w.y2 - w.y1) * t, (rock ? 0.75 : 0.3) * s)).length > 1;
      roomsFrom = m.walls.filter((w) => isWall(w) && !made(w)); const walls = roomsFrom.map((w) => ({ c: [w.x1, w.y1, w.x2, w.y2], door: w.door || w.kind === 'window' ? 1 : 0 }));
      for (const c of plan) walls.push({ c: c.slice(0, 4), door: 0 });
      if (m.os.sight === false) for (const it of m.os.items) if (it.kind === 'line') for (const [a, b] of OP.legs(it)) walls.push({ c: [...a, ...b], door: 0 }); // (the drawing makes no walls for sight: its wall lines themselves)
      const sig = JSON.stringify([m.id, g(), O.gap, walls.map((w) => [w.c, w.door])]);
      if (sig !== roomsSig) { roomsSig = sig; roomsIs = Rooms.find({ walls, size: g(), gap: O.gap }); }
      return roomsIs;
    }
    const segDist = ([x1, y1, x2, y2], x, y) => { const ex = x2 - x1; const ey = y2 - y1; const t = Math.max(0, Math.min(1, ((x - x1) * ex + (y - y1) * ey) / (ex * ex + ey * ey || 1))); return Math.hypot(x - x1 - ex * t, y - y1 - ey * t); };
    const inPoly = (P, x, y) => { let on = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if (P[i][1] > y !== P[j][1] > y && x < ((P[j][0] - P[i][0]) * (y - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) on = !on; return on; };
    const nearSeg = (list, x, y, d) => list.some((c) => Math.min(c[0], c[2]) - d < x && Math.max(c[0], c[2]) + d > x && Math.min(c[1], c[3]) - d < y && Math.max(c[1], c[3]) + d > y && segDist(c, x, y) < d);
    // the map's own walls that are drawn now (os.plan), as far as what was drawn for them still stands: a wall line, a
    // pillar, a door, the rim of rock. So the same rooms are found again after they are filled, whatever edge they got
    const pillarSides = (it) => { const [[x, y]] = it.pts; const d = it.r; return [[x - d, y - d, x + d, y - d], [x + d, y - d, x + d, y + d], [x + d, y + d, x - d, y + d], [x - d, y + d, x - d, y - d]]; };
    function planNow() {
      const m = map(); const P = m.os.plan || []; if (!P.length) return []; const s = g(); const up = [];
      for (const it of m.os.items) {
        if (it.kind === 'line') for (const [a, b] of OP.legs(it)) up.push([...a, ...b]);
        else if (it.kind === 'pillar') up.push(...pillarSides(it)); else if (it.kind === 'area' && it.edge === 'rock' && it.shape === 'poly') it.pts.forEach((p, i) => up.push([...p, ...it.pts[(i + 1) % it.pts.length]]));
      }
      for (const d of m.os.doors) up.push([d.x1, d.y1, d.x2, d.y2]);
      return P.flatMap(([x1, y1, x2, y2]) => { const L = Math.hypot(x2 - x1, y2 - y1); const n = Math.max(1, Math.ceil((L / s) * 4)); const out = []; let from = -1;
        for (let i = 0; i <= n; i++) { const t = (i + 0.5) / n; const on = i < n && nearSeg(up, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, 0.5 * s); if (on && from < 0) from = i; if (!on && from >= 0) { out.push([x1 + ((x2 - x1) * from) / n, y1 + ((y2 - y1) * from) / n, x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n]); from = -1; } }
        return out; });
    }
    const roomHas = (r) => { // is there a floor in it already (half of it or more)
      const R = roomsNow(); const xs = r.pts.map((q) => q[0]); const ys = r.pts.map((q) => q[1]); const x0 = Math.min(...xs); const y0 = Math.min(...ys); const w = Math.max(...xs) - x0; const h1 = Math.max(...ys) - y0; let n = 0; let on = 0;
      for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const x = x0 + (w * (i + 0.5)) / 8; const y = y0 + (h1 * (j + 0.5)) / 8; if (R.at(x, y) !== r) continue; n++; if (Oldschool.shownFloor(map(), x, y)) on++; }
      return n > 0 && on * 2 >= n;
    };
    // what Fill all fills: no scraps, no block that nothing leads into (unless nothing leads into any), no floor laid already
    const realRooms = () => { const R = roomsNow(); if (!R) return []; const big = R.rooms.filter((r) => r.area >= (r.door ? 0.5 : 3)); const led = big.filter((r) => r.open); return led.length ? led : big; };
    const allRooms = () => realRooms().filter((r) => !roomHas(r));
    const fillEdge = () => (Oldschool.EDGES.includes(O.fillEdge) ? O.fillEdge : 'walls'); const between = () => fillEdge() === 'walls' || O.bucketWalls !== false;
    const floorFor = (r) => (r.hall ? (O.fillFor === 'hall' ? O.floor : O.hall || O.floor) : O.fillFor === 'hall' ? O.roomFloor : O.floor);
    // Each floor ends in the Edge picked. Walls: the map's own walls round it are drawn. Any other: between two rooms a wall is
    // drawn all the same (rock has no room there); outside, rock takes the walls' place, and a ledge, a cliff or a fade
    // stop no sight, so there the map's own walls stay for it
    function bucketFill(list, one) {
      const R = roomsNow(); const m = map(); const s = g(); const E = fillEdge(); const own = ownWalls(); const ids = new Set(list.map((r) => r.id)); const real = new Set([...ids, ...realRooms().map((r) => r.id)]);
      const look = { edge: E === 'walls' ? 'ledge' : E, mat: E === 'rock' || E === 'cliff' ? O.mats[E] || Oldschool.DEFAULT_MAT[E] : 'stone_wall', ...(E === 'rock' && ownEw(E, O.ews[E]) ? { ew: O.ews[E] } : {}) };
      const items = list.map((r) => ({ kind: 'area', shape: 'poly', pts: r.pts, tile: one ? O.floor : floorFor(r), ...look, level: O.level, mixW: 0 }));
      // (its own floor from before in the same room: as large, and lying in it)
      const size = (P) => Math.abs(P.reduce((a, p, i) => { const q = P[(i + 1) % P.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
      const fills = (P, r) => { const k = size(P) / (size(r.pts) || 1); if (k < 0.85 || k > 1.18) return false; const xs = P.map((q) => q[0]); const ys = P.map((q) => q[1]); const x0 = Math.min(...xs); const y0 = Math.min(...ys); const w = Math.max(...xs) - x0; const h1 = Math.max(...ys) - y0; let n = 0; let on = 0;
        for (let j = 0; j < 12; j++) for (let i = 0; i < 12; i++) { const x = x0 + (w * (i + 0.5)) / 12; const y = y0 + (h1 * (j + 0.5)) / 12; if (!inPoly(P, x, y)) continue; n++; if (R.at(x, y) === r) on++; } return n > 0 && on >= n * 0.85; };
      const old = m.os.items.filter((it) => it.kind === 'area' && it.shape === 'poly' && list.some((r) => fills(it.pts, r))); const drop = old.map((it) => it.id);
      // (is there a room on both sides here)
      const both = (c, t) => { const [x1, y1, x2, y2] = c; const L = Math.hypot(x2 - x1, y2 - y1) || 1; const nx = (-(y2 - y1) / L) * s; const ny = ((x2 - x1) / L) * s; const x = x1 + (x2 - x1) * t; const y = y1 + (y2 - y1) * t; return [1, -1].every((d) => [0.22, 0.34].some((o) => real.has(R.side(x + nx * o * d, y + ny * o * d)))); };
      const split = (c, a, b) => { // [{ a, b, in: between two rooms }]
        if (E === 'walls') return [{ a, b, in: true }]; const L = Math.hypot(c[2] - c[0], c[3] - c[1]) / s; const n = Math.max(1, Math.ceil((b - a) * L * 6)); const out = [];
        for (let i = 0; i < n; i++) { const on = both(c, a + ((b - a) * (i + 0.5)) / n); const z = out[out.length - 1]; if (z && z.in === on) z.n++; else out.push({ in: on, n: 1 }); }
        for (let i = 0; i < out.length; i++) if (out.length > 1 && out[i].n < 3) { const z = out[i ? i - 1 : 1]; z.n += out[i].n; out.splice(i, 1); i = -1; } // (a wall that ends on it hides a bit of the other side)
        let at = 0; return out.map((q) => { const r = { a: a + ((b - a) * at) / n, b: a + ((b - a) * (at + q.n)) / n, in: q.in }; at += q.n; return r; });
      };
      // (1 Jan 2027: a pillar of the map's, free or half in a wall, is drawn as a pillar)
      const mine = new Set(own); const posts = !between() ? [] : R.pillars.map((p) => ({ ...p, walls: p.walls.map((i) => roomsFrom[i]) })).filter((p) => p.r > 0 && p.walls.every((w) => mine.has(w)) && [...Array(16).keys()].some((k) => { const t = (k * Math.PI) / 8; const q = (p.round ? p.r : p.r * 1.42) + 0.15 * s; return ids.has(R.side(p.x + Math.cos(t) * q, p.y + Math.sin(t) * q)); }));
      const ofPost = new Set(posts.flatMap((p) => p.walls.map((w) => w.id))); const ws = own.map((w) => ({ c: [w.x1, w.y1, w.x2, w.y2], door: w.door || w.kind === 'window' ? 1 : 0 }));
      const at2 = ([x1, y1, x2, y2], a, b) => [x1 + (x2 - x1) * a, y1 + (y2 - y1) * a, x1 + (x2 - x1) * b, y1 + (y2 - y1) * b]; const take = []; const segs = []; const back = [];
      for (const q of Rooms.border(R, [...ids], ws)) {
        const id = own[q.i].id; const { c, door } = ws[q.i]; if (ofPost.has(id)) continue;
        for (const p of door ? [{ a: 0, b: 1, in: E === 'walls' || both(c, 0.5) }] : split(c, q.a, q.b)) { if (!(p.in ? between() : E === 'rock')) continue; take.push({ id, a: p.a, b: p.b }); if (p.in) segs.push(at2(c, p.a, p.b)); }
      }
      if (E !== 'rock' && old.some((it) => it.edge === 'rock')) { // (it ended in rock: the walls the rock stood for come back, drawn or for sight)
        const P = planNow().map((c) => ({ c, door: 0 })); const has = m.os.items.flatMap((it) => (it.kind === 'line' ? OP.legs(it).map(([a, b]) => [...a, ...b]) : it.kind === 'pillar' ? pillarSides(it) : [])); for (const d of m.os.doors) has.push([d.x1, d.y1, d.x2, d.y2]);
        for (const q of Rooms.border(R, [...ids], P)) for (const p of split(P[q.i].c, q.a, q.b)) { const c = at2(P[q.i].c, p.a, p.b); if (!nearSeg(has, (c[0] + c[2]) / 2, (c[1] + c[3]) / 2, 0.3 * s)) (E === 'walls' ? segs : back).push(c); }
      }
      const lines = Rooms.chains(segs, s).map((P) => { const ring = P.length > 3 && Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 0.02 * s; return { kind: 'line', pts: OP.tidy(ring ? P.slice(0, -1) : P, ring), w: O.line.w * s, h: O.line.h, mat: O.line.mat }; }).filter((it) => it.pts.length > 1);
      for (const p of posts) lines.push({ kind: 'pillar', pts: [[round(p.x, 3), round(p.y, 3)]], r: round(p.r, 3), round: p.round, mat: O.line.mat });
      const at = Date.now(); const wait = [...items, ...lines].map((x) => ({ ...x, at })); pending.push(...wait); drawPreview(lastPt);
      return cmd('os.fill', { items, lines, take: [...take, ...[...ofPost].map((id) => ({ id, a: 0, b: 1 }))], drop, back }).then((r) => {
        if (r && r.tooBig) { tooBig(r.tooBig, wait); return r; }
        if (r && r.ok) toast(r.label || 'Floor filled', { undo: () => cmd('history.undo', { mapId: r.mapId, step: r.step }) });
        return r;
      });
    }
    function bucketAt(pt) { const R = roomsNow(); const r = R && R.at(pt.x, pt.y); if (!r) { toast(R && R.rooms.length ? 'No closed room here' : 'No rooms: the map has no walls that close one', { ms: 1800 }); return; } bucketFill([r], true); }
    function bucketAll() { const L = allRooms(); showAll = false; if (!L.length) { const R = roomsNow(); toast(R && R.rooms.length ? 'Every room has a floor' : 'No rooms: the map has no walls that close one', { ms: 1800 }); drawPreview(); return Promise.resolve(null); } return bucketFill(L); }

    // ---------- the pointer ----------
    function pointerDown(e, pt) {
      const m = map(); if (!m || !m.os || O.gTab) return null; // (Ground: nothing to draw)
      if (dipNow()) { dipPick(pt); return null; } // (26 Dec 2026: the pipette)
      if (Date.now() - dipped < 450) return null; // (the second press of a double click with it: it drew)
      // YH12 (audit 12 Dec 2026, Glinn: Alt erases in every tab): with Wall, Pillar, Stairs, Door, Window or Light in
      // hand Alt takes those away (a click: the one there; a drag: those whose middle lies in the box); free placing
      // is Free in the snap row (Alt placed freely with some of them)
      if (e.altKey && PARTS.includes(O.tool)) return { kind: 'oszap', a: pt, b: pt };
      if (PICKS[O.tool] && !O.poly) { const d = pickDown(e, pt); if (d !== undefined) return d; } // (1 Jan 2027: what is there is picked and dragged)
      const free = false;
      const cut = O.tool === 'erase' || (e.altKey && (AREA_TOOLS.includes(O.tool) || (O.tool === 'floor' && texNow()))) || (!!fxNow() && O.fxShape === 'erase') || (texNow() && texShape() === 'erase'); // (3.46: an effect's own Erase; 3.49: Texture's)
      const t = O.tool;
      if (t === 'fxfill') { if (fxNow()) add(made({ shape: 'fill', pts: [[round(pt.x, 3), round(pt.y, 3)]] }, e.altKey)); return null; } // (3.46: poured over one height)
      if (t === 'shape' || (t === 'erase' && O.erase === 'shape')) {
        const p = snapCorner(pt);
        if (!O.poly) { O.poly = { pts: [[p.x, p.y]], cut }; drawPreview(pt); return null; }
        const [fx, fy] = O.poly.pts[0];
        if (O.poly.pts.length >= 3 && Math.hypot(p.x - fx, p.y - fy) < g() * 0.3) { closePoly(); return null; }
        const [lx, ly] = O.poly.pts[O.poly.pts.length - 1];
        if (Math.hypot(p.x - lx, p.y - ly) > 1e-3) O.poly.pts.push([p.x, p.y]);
        drawPreview(pt);
        return null;
      }
      if (t === 'floor' && cut) { const p = snapCorner(pt); return { kind: 'osbox', a: p, b: p, shape: 'rect', cut, start: pt }; } // (YH12: Texture → Fill with Alt: the painted textures in that square go)
      if (t === 'floor' && O.floorHow === 'paint') return { kind: 'osbrush', pts: [[round(pt.x, 3), round(pt.y, 3)]], paint: true, r: (O.brush * g()) / 2 }; // (Beta 3.26)
      if (t === 'floor') { repaint(pt); return null; }
      if (t === 'light') { // (Beta 3.49) a light: a wall light on the wall's face, the others where clicked
        // (Beta 3.51) a click on one that is there picks it and may drag it; a click beside a picked one lets go of it
        const hit = Fixtures.under(m, pt);
        if (hit) { const was = O.lightSel; O.lightSel = hit.id; if (was !== hit.id) ctx.openPop('oldschool'); drawPreview(pt); return { kind: 'oslight', id: hit.id, from: pt, pt, moved: false }; }
        if (lightSel()) { O.lightSel = null; ctx.openPop('oldschool'); drawPreview(pt); return null; }
        const d = ctx.lightDef();
        ctx.placeLight(pt).then((r) => { if (r && r.ok) toast(r.label || `${d.label} placed`, { undo: () => cmd('history.undo', { mapId: r && r.mapId, step: r && r.step }) }); });
        return null;
      }
      if (t === 'bucket') { bucketAt(pt); return null; }
      if (t === 'pillar') { const p = pillarAt(pt, false); add({ kind: 'pillar', pts: [[p.x, p.y]], r: O.pillar.r * g(), round: O.pillar.round, mat: O.line.mat }); return null; }
      if (t === 'door' || t === 'window') { const on = doorAt(pt); const d = { kind: 'osdoor', a: pt, b: pt, ...(on ? { door: on.id } : {}) }; if (on) { lastD = d; drawPreview(pt, d); } return d; } // (26 Dec 2026: door, the one under the press: a drag moves it) // (Beta 3.33: a click, or a drag along a grid line)
      if (t === 'piece') { stamp(pt); return null; }
      if (t === 'corridor' && !cut) { const p = snapCorr(pt); return { kind: 'ospath', pts: [[p.x, p.y]], cut }; }
      if (t === 'ground' && O.groundShape === 'brush') return { kind: 'osbrush', pts: [[round(pt.x, 3), round(pt.y, 3)]], ground: O.ground, r: (O.brush * g()) / 2 };
      if (t === 'ground') { const p = snapCorner(pt, free); return { kind: 'osbox', a: p, b: p, shape: O.groundShape === 'round' ? 'round' : 'rect', ground: O.ground, start: pt }; }
      if (t === 'brush' || (t === 'erase' && O.erase === 'brush')) return { kind: 'osbrush', pts: [[round(pt.x, 3), round(pt.y, 3)]], cut, r: (O.brush * g()) / 2 };
      if (t === 'wall') { if (O.poly && O.poly.line) return wallCorner(O.poly, e, pt); const p = wallSnap(pt); return { kind: 'osline', a: p, b: p, start: pt }; }
      if (t === 'stairs') { const p = snapCorner(pt); return { kind: 'osstairs', a: p, b: p }; }
      // room, round, erase box/round, and a corridor erased
      const p = snapCorner(pt, free);
      const shape = t === 'round' || (t === 'erase' && O.erase === 'round') ? 'round' : 'rect';
      return { kind: 'osbox', a: p, b: p, shape, cut, start: pt };
    }
    function pointerMove(d, e, pt) {
      lastPt = pt; // (27 Dec 2026: a change in mid-drag or after it draws the preview where the pointer is, not where it was pressed)
      if (d.kind === 'oslight') { d.pt = pt; if (Math.hypot(pt.x - d.from.x, pt.y - d.from.y) > g() * 0.12) d.moved = true; lastD = d; drawPreview(pt, d); return; } // (Beta 3.51: a picked light dragged)
      if (d.kind === 'ospick') { // (1 Jan 2027)
        d.pt = pt; if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > d.slack) d.moved = true; if (!d.moved) return;
        shiftOn = !!e.shiftKey; planOf(d, shiftOn); lastD = d; drawPreview(pt, d); return;
      }
      if (d.kind === 'osdoor' || d.kind === 'oszap') { d.b = pt; if (d.door && Math.hypot(pt.x - d.a.x, pt.y - d.a.y) >= g() / 3) d.went = true; lastD = d; drawPreview(pt, d); return; }
      if (d.kind === 'osbox' || d.kind === 'osstairs') {
        let b = snapCorner(pt);
        if (e.shiftKey && d.kind === 'osbox') { const s = Math.max(Math.abs(b.x - d.a.x), Math.abs(b.y - d.a.y)); b = { x: d.a.x + Math.sign(b.x - d.a.x || 1) * s, y: d.a.y + Math.sign(b.y - d.a.y || 1) * s }; if (d.shape === 'rect' && hexes()) b = snapCorner(b); }
        d.b = b;
        d.pt = { x: pt.x, y: pt.y }; // (review 14 Dec, point 6: the way they climb follows the mouse)
      } else if (d.kind === 'osline') {
        d.b = wallTo(d.a, pt, e.shiftKey); d.pt = { x: pt.x, y: pt.y };
      } else if (d.kind === 'ospath') {
        const q = snapCorr(pt); const [lx, ly] = d.pts[d.pts.length - 1];
        if (Math.abs(q.x - lx) > 1e-4 || Math.abs(q.y - ly) > 1e-4) {
          // along the grid: a corner where it turns
          if (Math.abs(q.x - lx) > 1e-4 && Math.abs(q.y - ly) > 1e-4) {
            const prev = d.pts.length > 1 ? d.pts[d.pts.length - 2] : null;
            const horiz = prev ? Math.abs(prev[1] - ly) < 1e-4 : Math.abs(q.x - lx) >= Math.abs(q.y - ly);
            d.pts.push(horiz ? [q.x, ly] : [lx, q.y]);
          }
          d.pts.push([q.x, q.y]);
          d.pts = straighten(d.pts);
        }
      } else if (d.kind === 'osbrush') {
        // (26 Dec 2026: the browser merges quick moves into one event a frame; the merged ones keep the stroke round)
        const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
        for (const p of evs.length > 1 ? evs.map((q) => view().toMap(q.clientX, q.clientY)) : [pt]) {
          const [lx, ly] = d.pts[d.pts.length - 1];
          if (Math.hypot(p.x - lx, p.y - ly) >= g() * 0.2) d.pts.push([round(p.x, 3), round(p.y, 3)]);
        }
      }
      lastD = d;
      drawPreview(pt, d);
    }
    // Review 14 Dec 2026, point 6 (Glinn: "following the mouse will be enough"): the way stairs climb is the unsnapped
    // pull of the mouse from the snapped start corner, not the longer side of the snapped box, so a 2 x 2 can point up
    // or down. Further down than across: down; an exact diagonal stays sideways. The preview and the let go share it.
    function stairDir(d) {
      const p = d.pt || d.b; const px = p.x - d.a.x; const py = p.y - d.a.y;
      return Math.abs(px) >= Math.abs(py) ? (px >= 0 ? 0 : 2) : (py >= 0 ? 1 : 3);
    }
    function pointerUp(d) {
      lastD = null;
      const m = map(); if (!m || !m.os) return;
      if (d.kind === 'oslight') { // (Beta 3.51) dropped: a wall light on the wall there, turned to it; the others where dropped
        const f = lightSel();
        if (f && d.moved) { const q = wallLight(f) ? Fixtures.at(m, d.pt, f.holder) : { x: round(d.pt.x, 3), y: round(d.pt.y, 3) }; cmd('fx.update', { id: f.id, x: q.x, y: q.y, ...(wallLight(f) ? { rotation: q.rotation, wall: q.wall || null } : {}) }); }
        drawPreview(); return;
      }
      if (d.kind === 'oszap') { zap(d); drawPreview(); return; } // (YH12)
      if (d.kind === 'ospick') { pickUp(d); drawPreview(lastPt); return; }
      if (d.kind === 'osstairs' && d.tap) { const p = d.pt || d.start; if (Math.hypot(p.x - d.start.x, p.y - d.start.y) < g() * 0.15) { pickTap(d); return; } letGo(true); }
      if (d.kind === 'osdoor' && d.went) { moveDoor(d); drawPreview(); return; } // (also dragged back to where it was: that is no click)
      if (d.cut && texNow() && clickOf(d)) { dropTex(texUnder(clickOf(d))); drawPreview(); return; } // (26 Dec 2026: a click takes the patch under the pointer)
      if (d.kind === 'osbrush') { d.pts = strokeOf(d); if (d.pts.length > STROKE_MAX) toast('This stroke is too long for one piece: its end is left out', { kind: 'error' }); }
      if (d.kind === 'osdoor') { // (Beta 3.33) a click: a door of one square, or the one there goes; a drag: any length
        const tap = Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y) < g() / 3; const seg = doorFor(d.a, tap ? d.a : d.b);
        if (!seg) placeDoor(d.a);
        else if (seg.wall && tap) { // (a click on a wall off the grid: a door there, or the one there goes)
          const old = doorUnder(d.a, seg);
          if (old) swapDoor(old);
          else if (seg.full) toast('No room for a door here', { ms: 1400 });
          else putDoor(seg);
        } else if (seg.wall || doorOnWall(seg)) putDoor(seg);
        else noWall(); // (YH20: a drag along a grid line with no wall under it)
        drawPreview(); return;
      }
      if (d.kind === 'osbox') {
        let { a, b } = boxOf(d);
        if (Math.abs(b.x - a.x) < 1e-4 || Math.abs(b.y - a.y) < 1e-4) { // a click: one square
          const c0 = snapCenter(d.start); const s = cell();
          a = { x: c0.x - s.w / 2, y: c0.y - s.h / 2 }; b = { x: c0.x + s.w / 2, y: c0.y + s.h / 2 };
        }
        if (d.ground) { add({ kind: 'ground', shape: d.shape, pts: [[a.x, a.y], [b.x, b.y]], preset: d.ground }); drawPreview(); return; }
        const item = made({ shape: d.shape, pts: [[a.x, a.y], [b.x, b.y]] }, d.cut);
        // (bug hunt DR2, 30 Nov 2026: one undo step for an erase and the doors that go with it. They were two, and
        // the first Ctrl+Z brought back a door standing on nothing)
        const step = item.kind === 'cut' ? `os-erase-${Date.now()}` : null;
        add(item, item.kind === 'cut' ? 'Erased' : null, step);
        if (item.kind === 'cut') dropDoorsIn(item, step);
      } else if (d.kind === 'ospath') {
        add(made({ shape: 'path', pts: d.pts, r: (O.width * g()) / 2 }, d.cut));
      } else if (d.kind === 'osbrush' && d.paint && fxNow()) { // (Beta 3.43) an effect brushed on
        add(made({ shape: 'brush', pts: d.pts, r: d.r }, false));
      } else if (d.kind === 'osbrush' && d.paint) { // (Beta 3.26) the picked floor painted into the floors under the brush
        add({ kind: 'paint', shape: 'brush', pts: d.pts, r: d.r, tile: O.floor, mixW: O.mixW, mixU: O.mixU, mixT: O.mixT }); // (Beta 3.38: its soft edge as wide as Blending says)
      } else if (d.kind === 'osbrush' && d.ground) {
        add({ kind: 'ground', shape: 'brush', pts: d.pts, r: d.r, preset: d.ground });
      } else if (d.kind === 'osbrush') {
        { const item = made({ shape: 'brush', pts: d.pts, r: d.r, ...(O.tool === 'brush' && O.rough > 0 && groupNow() === 'terrain' && !wholeNow('brush', d.cut) ? { rough: O.rough } : {}) }, d.cut); const step = item.kind === 'cut' ? `os-erase-${Date.now()}` : null; add(item, item.kind === 'cut' ? 'Erased' : null, step); if (step) dropDoorsIn(item, step); } // (YH19: the doors it crosses go with it, one undo step) // (XA4: the Brush's jagged edge, also when Alt erases with it; YH16: only Terrain's Brush, where its slider is)
      } else if (d.kind === 'osline') {
        const p = d.pt || d.start; const tap = Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y) < g() * 0.25 || Math.hypot(p.x - d.start.x, p.y - d.start.y) < g() * 0.15; // (a click whose hand shook over the middle of a cell is a click)
        if (d.chain) { if (O.poly === d.chain && !tap) { if (atFirst(d.chain, d.b)) { closePoly(true); return; } d.chain.pts.push([d.b.x, d.b.y]); } drawPreview(p); return; } // (a drag in mid-chain: one stretch more)
        if (tap && d.tap) { pickTap(d); return; } // (a click on a wall picks it, one beside a picked one lets go of it)
        if (d.tap) letGo(true);
        if (tap) { O.poly = { pts: [[d.a.x, d.a.y]], line: true }; drawPreview(p); return; }
        addWall([[d.a.x, d.a.y], [d.b.x, d.b.y]]);
      } else if (d.kind === 'osstairs') {
        let { a, b } = O.snap === 'free' ? boxOf(d) : d;
        const dx = b.x - a.x; const dy = b.y - a.y;
        if (Math.abs(dx) < 1e-4 || Math.abs(dy) < 1e-4) { // at least one square across
          const H = hexes(); const w = H && H.flat ? H.row : g(); const h2 = H && !H.flat ? H.row : g();
          if (Math.abs(dx) < 1e-4) b = { x: a.x + w, y: b.y };
          if (Math.abs(dy) < 1e-4) b = { x: b.x, y: a.y + h2 };
        }
        const dir = stairDir(d);
        add({ kind: 'stairs', pts: [[a.x, a.y], [b.x, b.y]], dir, mat: O.line.mat, tile: O.floor }); // (Beta 3.29: in the picked floor)
      }
      drawPreview();
    }
    // (26 Dec 2026) the box a drag gives: drawn along one line it is one cell wide, to the side the pointer is on (it was
    // one cell at its start); a click that shook (snap Free: a speck of a room) is a click
    function boxOf(d) {
      let { a, b } = d; const s = g(); const w = Math.abs(b.x - a.x); const hh = Math.abs(b.y - a.y);
      if (O.snap === 'free') return w < s * 0.25 && hh < s * 0.25 ? { a, b: a } : { a, b };
      if ((w < 1e-4) === (hh < 1e-4) || !d.pt) return { a, b };
      const c = cell(); const p = { x: d.pt.x < a.x ? a.x - c.w : a.x + c.w, y: d.pt.y < a.y ? a.y - c.h : a.y + c.h };
      b = w < 1e-4 ? { x: round(p.x, 4), y: b.y } : { x: b.x, y: round(p.y, 4) };
      return { a, b };
    }
    const owns = (k) => OWN.has(k);
    let polyShut = 0;
    // 26 Dec 2026 (Glinn's list): walls in one go. A click with Wall in hand starts a chain (O.poly with line: true, so
    // Enter, Esc, Backspace, right-click and double-click are the Shape's), each further click is a corner, a click on
    // the first one closes the ring. One thing with all its corners, one undo step; a closed one ends where it began
    function wallTo(a, pt, straight) {
      if (!straight) return wallSnap(pt); const b = snapCorner(pt);
      return Math.abs(b.x - a.x) > Math.abs(b.y - a.y) ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
    }
    const lastOf = (P) => { const [x, y] = P.pts[P.pts.length - 1]; return { x, y }; };
    const atFirst = (P, q) => P.pts.length >= 3 && Math.hypot(q.x - P.pts[0][0], q.y - P.pts[0][1]) < g() * 0.3;
    function wallCorner(P, e, pt) {
      const q = wallTo(lastOf(P), pt, e.shiftKey);
      if (atFirst(P, q)) { closePoly(true); return null; }
      const near = (r) => Math.hypot(q.x - r[0], q.y - r[1]) < g() * 0.1;
      if (!near(P.pts[P.pts.length - 1]) && !(P.pts.length === 2 && near(P.pts[0]))) P.pts.push([q.x, q.y]); // (not back over the only stretch)
      drawPreview(pt);
      const a = lastOf(P); return { kind: 'osline', a, b: a, start: pt, chain: P };
    }
    function addWall(pts, ring) {
      const P = OP.tidy(pts, ring); // (a corner clicked in a straight run is none: the picture puts a pillar at every bend)
      if (P.length >= 2) add({ kind: 'line', pts: P, w: O.line.w * g(), h: O.line.h, mat: O.line.mat });
      drawPreview();
    }
    function closePoly(ring) {
      const P = O.poly; O.poly = null; polyShut = Date.now();
      if (P && P.line) { addWall(P.pts, ring); return; }
      if (!P || P.pts.length < 3) { drawPreview(); return; }
      const item = made({ shape: 'poly', pts: P.pts }, P.cut);
      const step = item.kind === 'cut' ? `os-erase-${Date.now()}` : null; // (YH19: the doors in it go with it, one undo step)
      add(item, item.kind === 'cut' ? 'Erased' : null, step);
      if (step) dropDoorsIn(item, step);
      drawPreview();
    }
    function cancel() { setDip(false); letGo(true); if (O.poly) { O.poly = null; drawPreview(); return true; } return false; }
    // UI audit VG1: the last corner of a half-drawn shape goes (Backspace, Delete, Ctrl Z)
    function back() { if (!O.poly) return false; O.poly.pts.pop(); if (!O.poly.pts.length) O.poly = null; drawPreview(); return true; }
    // UI audit VG3: another tool, tab or kind with a shape half drawn: from three corners it is closed (as Enter
    // does); with fewer it goes and says why (it used to go without a word)
    function settle() {
      setDip(false); letGo();
      if (!O.poly) return false;
      if (O.poly.pts.length >= (O.poly.line ? 2 : 3)) closePoly();
      else { const line = O.poly.line; O.poly = null; drawPreview(); toast(line ? 'A wall needs at least two corners' : 'A shape needs at least three corners', { ms: 1800 }); }
      return true;
    }
    // UI audit VF5: [ ], Ctrl + wheel: the Brush's size, while the Brush is in hand
    function brushStep(dir) {
      if (!(O.tool === 'brush' || (O.tool === 'erase' && O.erase === 'brush') || (O.tool === 'floor' && O.floorHow === 'paint') || (O.tool === 'ground' && O.groundShape === 'brush'))) return false;
      O.brush = Math.max(0.5, Math.min(6, (Number(O.brush) || 1) + (dir > 0 ? 0.5 : -0.5)));
      save(); ctx.refreshPop(); drawPreview();
      return true;
    }
    // Beta 3.68 (Glinn): out of Draw: a picked light is let go and its rings go with it (they stayed on the map)
    // YH13 (audit 12 Dec 2026): Draw's letter pressed again: the next tool of the open group (as its second column
    // lists them); returns its name for a short word (null in Ground, which has none)
    function cycle() {
      const grp = groupNow(); if (grp === 'ground') return null;
      settle();
      const step = (list, i) => list[(Math.max(-1, i) + 1) % list.length];
      if (grp === 'texture') { const x = step(TEX_SHAPES, TEX_SHAPES.findIndex((y) => y.id === texShape())); O.texShape = x.id; O.tool = shapeTool(x); O.floorHow = 'click'; save(); drawPreview(); return `Texture: ${x.label}`; }
      if (grp === 'style') { const x = step(FX_SHAPES, FX_SHAPES.findIndex((y) => y.id === O.fxShape)); O.fxShape = x.id; O.tool = shapeTool(x); save(); drawPreview(); return `Style: ${x.label}`; }
      const ids = grp === 'structure' ? TOOLS.filter((t) => PARTS.includes(t.id)).map((t) => t.id) : TERRAIN;
      const id = step(ids, ids.indexOf(O.tool)); const t = TOOLS.find((x) => x.id === id);
      O.gTab = false; O.fx = null; O.tex = false; O.tool = id; if (grp === 'structure') O.lastPart = id; else O.lastTerrain = id;
      save(); drawPreview();
      return id === 'room' ? 'Box' : t.label;
    }
    function leaveTool() { setDip(false); letGo(); if (O.lightSel) { O.lightSel = null; save(); } drawPreview(); }
    // Enter closes a shape, Esc drops it, Backspace takes its last corner back
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && ui.tool === 'oldschool' && dipNow()) { const t1 = e.target; if (t1 && (t1.tagName === 'INPUT' || t1.tagName === 'TEXTAREA' || t1.isContentEditable)) return; e.preventDefault(); e.stopImmediatePropagation(); setDip(false); return; } // (before a shape half drawn: that one stays)
      if (ui.tool === 'oldschool' && O.tool === 'light' && !O.poly && (e.key === 'Delete' || e.key === 'Backspace')) { // (Beta 3.51: the picked light goes)
        const t0 = e.target; if (t0 && (t0.tagName === 'INPUT' || t0.tagName === 'TEXTAREA' || t0.isContentEditable)) return;
        const l = lightSel(); if (l) { e.preventDefault(); e.stopImmediatePropagation(); removeLight(l); }
        return;
      }
      if (ui.tool === 'oldschool' && !O.poly && (e.key === 'Delete' || e.key === 'Backspace') && pickNow()) { // (1 Jan 2027: the picked wall, room, pillar or stairs)
        const t0 = e.target; if (t0 && (t0.tagName === 'INPUT' && t0.type !== 'range' || t0.tagName === 'TEXTAREA' || t0.isContentEditable)) return;
        e.preventDefault(); e.stopImmediatePropagation(); removePick(); return;
      }
      if (ui.tool !== 'oldschool' || !O.poly) return;
      const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); closePoly(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancel(); }
      else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); e.stopImmediatePropagation(); back(); } // (VG1: Delete too)
    }, true);
    function rightClick() { if (dipNow()) { setDip(false); return true; } if (O.poly) { closePoly(); return true; } return false; }
    function dblClick() {
      if (Date.now() - dipped < 900) return true; // (with the pipette: a shape half drawn stays as it is)
      if (O.poly && O.poly.pts.length === 1 && Date.now() - polyShut < 600) return cancel(); // (audit 25 Dec 2026: a double click on the first corner: its first click closed the shape, the second began a new one there)
      if (O.poly && O.poly.pts.length >= (O.poly.line ? 2 : 3)) { closePoly(); return true; } return false;
    }

    // a straight run of points has no corners in between
    function straighten(pts) {
      const out = [];
      for (const p of pts) {
        out.push(p);
        while (out.length >= 3) {
          const [a, b, c2] = out.slice(-3);
          const cross = (b[0] - a[0]) * (c2[1] - a[1]) - (b[1] - a[1]) * (c2[0] - a[0]);
          if (Math.abs(cross) < 1e-6) out.splice(out.length - 2, 1); else break;
        }
      }
      return out;
    }
    // Speed 3 (WC4): a stroke kept a point every fifth of a square whatever its width, and the thinning could remove
    // none of them (it dropped points closer than a twentieth). Now the points a stroke's shape does not need go: one
    // that lies within tol of the line between its neighbours (Ramer, Douglas, Peucker), tol the larger of a twentieth
    // of a square and a tenth of the brush's half width. A stroke that is still too long for a map says so.
    const STROKE_MAX = 4000; // (what a map keeps of one stroke: mapstate ptsOf)
    function simplifyPts(pts, tol, r = 0) {
      if (pts.length < 3) return pts;
      const near = [pts[0]];
      for (let i = 1; i < pts.length - 1; i++) { const [x, y] = near[near.length - 1]; if (Math.hypot(pts[i][0] - x, pts[i][1] - y) >= tol) near.push(pts[i]); }
      near.push(pts[pts.length - 1]);
      const eps = Math.max(tol, r * 0.1);
      const keep = new Uint8Array(near.length); keep[0] = keep[near.length - 1] = 1;
      const todo = [[0, near.length - 1]];
      while (todo.length) {
        const [a, b] = todo.pop(); if (b - a < 2) continue;
        const [ax, ay] = near[a]; const [bx, by] = near[b]; const dx = bx - ax; const dy = by - ay; const L2 = dx * dx + dy * dy;
        let worst = 0; let at = -1;
        for (let i = a + 1; i < b; i++) {
          const [px, py] = near[i];
          const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0;
          const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
          if (d > worst) { worst = d; at = i; }
        }
        if (worst > eps) { keep[at] = 1; todo.push([a, at], [at, b]); }
      }
      const out = near.filter((_, i) => keep[i]);
      if (out.length > STROKE_MAX) toast('This stroke is too long for one piece: its end is left out', { kind: 'error' });
      return out;
    }
    // 26 Dec 2026 (Glinn): a quick stroke came out with corners: its points lie far apart. The way between two such points is
    // a curve through them (Catmull-Rom, centripetal: no loops, no overshoot); points close together stay as they are. Then
    // it is thinned as before, a stretch of forty points at a time, so that what was painted already does not move and
    // the preview shows exactly what is kept.
    const STRETCH = 40;
    function rounded(P, a, b) { // (from point a to point b)
      const far = g() * 0.4; const out = [P[a]];
      for (let i = a; i < b; i++) {
        const p1 = P[i]; const p2 = P[i + 1]; const L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
        if (L > far) {
          const p0 = P[i - 1] || [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]]; const p3 = P[i + 2] || [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];
          const t1 = Math.sqrt(Math.hypot(p1[0] - p0[0], p1[1] - p0[1])); const t2 = t1 + Math.sqrt(L); const t3 = t2 + Math.sqrt(Math.hypot(p3[0] - p2[0], p3[1] - p2[1]));
          const mix = (A, B, ta, tb, t) => { const k = tb > ta ? (t - ta) / (tb - ta) : 0; return [A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k]; };
          const n = Math.min(24, Math.ceil(L / (g() * 0.2)));
          for (let j = 1; j < n; j++) {
            const t = t1 + ((t2 - t1) * j) / n; const A1 = mix(p0, p1, 0, t1, t); const A2 = mix(p1, p2, t1, t2, t); const A3 = mix(p2, p3, t2, t3, t);
            const q = mix(mix(A1, A2, 0, t2, t), mix(A2, A3, t1, t3, t), t1, t2, t); out.push([round(q[0], 3), round(q[1], 3)]);
          }
        }
        out.push(p2);
      }
      return out;
    }
    function strokeOf(d) {
      const P = d.pts; if (P.length < 3) return P;
      const part = (a, b) => simplifyPts(rounded(P, a, b), g() * 0.05, Math.min(d.r, g())); // (a big brush no coarser than one of two squares: its corners came back)
      const join = (A, B) => { // (a point between two stretches of one straight line goes)
        if (A.length < 2 || B.length < 2) return [...A, ...B.slice(1)];
        const a = A[A.length - 2]; const m = B[0]; const b = B[1]; const dx = b[0] - a[0]; const dy = b[1] - a[1]; const L = Math.hypot(dx, dy);
        const between = (m[0] - a[0]) * (b[0] - m[0]) + (m[1] - a[1]) * (b[1] - m[1]) > 0; return [...(L && between && Math.abs(dx * (m[1] - a[1]) - dy * (m[0] - a[0])) / L < 0.002 ? A.slice(0, -1) : A), ...B.slice(1)];
      };
      const K = d.kept = d.kept || { n: 0, pts: [P[0]] };
      for (; K.n + STRETCH + 1 < P.length; K.n += STRETCH) K.pts = join(K.pts, part(K.n, K.n + STRETCH)); // (its last curve needs the point after it)
      return join(K.pts, part(K.n, P.length - 1));
    }
    // the Floor tool: the floor clicked gets the picked tile (and/or the edge)
    function repaint(pt) {
      const it = Oldschool.shownFloor(map(), pt.x, pt.y);
      if (!it) { toast('No floor here', { ms: 1400 }); return; }
      const L = areaLook();
      const fc = L.face ? { face: L.face } : {}; // (9 Dec 2026: a drop's Edge)
      const mode = O.fillWhat === 'edge' || O.fillWhat === 'level' ? O.fillWhat : O.floorMode; // (YH6: Fill → Edge or Height)
      const patch = mode === 'level' ? { level: L.level } : mode === 'edge' ? { edge: L.edge, mat: L.mat, ew: L.ew || null, ...fc } : mode === 'both' ? { tile: L.tile, edge: L.edge, mat: L.mat, ew: L.ew || null, ...fc } : { tile: L.tile, mixW: L.mixW, mixU: L.mixU, mixT: L.mixT }; // (Beta 3.38: its blending with it)
      cmd('os.update', { id: it.id, ...patch }).then((r) => { if (r && r.ok) toast(mode === 'level' ? 'New height' : mode === 'edge' ? 'New edge' : 'New floor', { undo: () => cmd('history.undo', { mapId: r && r.mapId, step: r && r.step }) }); });
    }
    // 26 Dec 2026 (Glinn's idea 2): the pipette. Matching an older room meant finding four settings again; now a click on a
    // floor takes what the tool in hand lays: in Terrain its tile, edge, wall, height and blending; in Texture the tile
    // and blending the eye sees there, a painted patch before the floor under it (Fill on Edge or Height: that one). It
    // puts itself away; nothing on the map changes
    let dip = false; let dipped = 0; // (dipped: when it last took a look)
    const dipCan = () => !O.gTab && !fxNow() && (texNow() ? texShape() !== 'erase' : AREA_TOOLS.includes(O.tool) || O.tool === 'bucket');
    const dipNow = () => { if (dip && !dipCan()) setDip(false, true); return dip; };
    function setDip(on, quiet) {
      if (dip === !!on) return;
      dip = !!on; document.body.classList.toggle('os-dip', dip);
      if (!quiet) { ctx.refreshPop(); drawPreview(lastPt); }
    }
    function dipKey() { if (!map() || !map().os || !dipCan()) return false; setDip(!dip); return true; } // (Shift Y; its button is on the panel's picture)
    const dipWhat = () => (!texNow() ? 'all' : texShape() === 'fill' && ['edge', 'level'].includes(O.fillWhat) ? O.fillWhat : 'tile');
    const dipAt = (pt) => (dipWhat() === 'tile' && Oldschool.shownPaint(map(), pt.x, pt.y)) || Oldschool.shownFloor(map(), pt.x, pt.y);
    function dipPick(pt) {
      const it = dipAt(pt); const what = dipWhat();
      if (!it) { toast('No floor here', { ms: 1400 }); return; }
      if (what === 'all' || what === 'tile') { // (a tile that has left the library: the one in hand stays)
        const f = it.tile && allFloors().find((x) => (it.tile.rel && x.rel === it.tile.rel) || (it.tile.path && x.path === it.tile.path));
        if (f) { O.floor = f.rel ? { rel: f.rel } : { path: f.path }; rememberTile(O.floor); }
        else { toast('Its tile is missing', { ms: 1800 }); if (what === 'tile') return; }
        for (const k of ['mixW', 'mixU', 'mixT']) if (Number.isFinite(it[k])) O[k] = it[k];
      }
      if (what === 'all' || what === 'edge') { O.edge = it.edge; if (O.mats[it.edge] && it.mat) O.mats[it.edge] = it.mat; if (O.ews[it.edge]) O.ews[it.edge] = Oldschool.edgeW(it); }
      if (what === 'all' || what === 'level') O.level = it.level || 0;
      dipped = Date.now(); save(); setDip(false, true);
      if (ctx.popOpen()) ctx.openPop('oldschool'); else ctx.refreshPop(); // (another edge has other walls to choose from)
      drawPreview(pt);
    }
    // Beta 3.23: a ready-made piece, centred on the pointer, its corner on the grid (oldschool-pieces.js)
    function pieceAt(pt) {
      const p = OldschoolPieces.BY[O.piece] || OldschoolPieces.LIST[0];
      const sz = OldschoolPieces.sizeOf(p, O.turn || 0); const G = grid(); const s = g();
      const x0 = G.ox + Math.round((pt.x - (sz.w * s) / 2 - G.ox) / s) * s; const y0 = G.oy + Math.round((pt.y - (sz.h * s) / 2 - G.oy) / s) * s;
      return { p, ...OldschoolPieces.build(p, { x0, y0, g: s, q: O.turn || 0, look: areaLook(), defaultMat: (e) => O.mats[e] || Oldschool.DEFAULT_MAT[e] }), x0, y0 };
    }
    function stamp(pt) {
      const P = pieceAt(pt);
      const at = Date.now();
      pending.push(...P.items.map((it) => ({ ...it, at })), ...P.doors.map((d) => ({ kind: 'door', ...d, at })));
      drawPreview(pt);
      cmd('os.add', { items: P.items, doors: P.doors }).then((r) => { if (r && r.tooBig) { tooBig(r.tooBig, pending.filter((x) => x.at === at)); return; } if (r && r.ok) toast(`${P.p.label} placed`, { undo: () => cmd('history.undo', { mapId: r && r.mapId, step: r && r.step }) }); });
    }
    function turnPiece() { O.turn = ((O.turn || 0) + 1) % 4; save(); drawPreview(lastPt); }
    // Beta 3.40: doors and windows on any wall, not only on grid lines: the slanted side of a Shape, a round room's
    // wall, a slanted wall line, a room drawn off the grid (Half, Free). The wall nearest to the pointer within reach
    // (a wall on a grid line is left to the grid, as before: where one is nearer, it wins); null: none there
    function wallAt(pt) {
      const m = map(); if (!m || !m.os) return null;
      const s = g(); const G = grid(); const all = []; const hex = !!hexes(); // (4.1: on hexes every wall is one of these)
      const onLine = (v, o) => !hex && Math.abs((v - o) / s - Math.round((v - o) / s)) < 0.02;
      const seg = (ax, ay, bx, by, reach, cut) => {
        const lx = bx - ax; const ly = by - ay; const L = Math.hypot(lx, ly); if (L < s * 0.3) return;
        const onGrid = (Math.abs(lx) < s * 0.02 && onLine(ax, G.ox)) || (Math.abs(ly) < s * 0.02 && onLine(ay, G.oy));
        const t = ((pt.x - ax) * lx + (pt.y - ay) * ly) / L; const slack = onGrid ? 0 : s * 0.25; if (t < -slack || t > L + slack) return;
        const dist = Math.abs((pt.x - ax) * ly - (pt.y - ay) * lx) / L; if (dist > reach) return;
        if (onGrid && cut) return;
        all.push(onGrid ? { dist, grid: true } : { dist, ax, ay, ux: lx / L, uy: ly / L, L, t: Math.max(0, Math.min(L, t)), cut, strict: cut || (hex && O.snap !== 'free' && (Math.abs(lx) < s * 0.02 || Math.abs(ly) < s * 0.02)) });
      };
      for (const it of m.os.items) {
        if (it.kind === 'line') { for (let i = 0; i + 1 < it.pts.length; i++) seg(it.pts[i][0], it.pts[i][1], it.pts[i + 1][0], it.pts[i + 1][1], (it.w || s * 0.5) / 2 + s * 0.25); continue; }
        if (it.kind === 'cut' && it.shape === 'rect') { // (26 Dec 2026: the edge an Erase made is a wall too)
          const [[x0, y0], [x1, y1]] = it.pts; const c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
          c.forEach((q, i) => { const n = c[(i + 1) % 4]; seg(q[0], q[1], n[0], n[1], s * 0.6, true); });
          continue;
        }
        if (it.kind === 'cut' && it.shape === 'poly') { it.pts.forEach((q, i) => { const n = it.pts[(i + 1) % it.pts.length]; seg(q[0], q[1], n[0], n[1], s * 0.6, true); }); continue; } // (and a Shape's)
        if (it.kind !== 'area') continue;
        if (it.shape === 'poly') it.pts.forEach((q, i) => { const n = it.pts[(i + 1) % it.pts.length]; seg(q[0], q[1], n[0], n[1], s * 0.6); });
        else if (it.shape === 'rect') {
          const [[x0, y0], [x1, y1]] = it.pts; const c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
          c.forEach((q, i) => { const n = c[(i + 1) % 4]; seg(q[0], q[1], n[0], n[1], s * 0.6); });
        } else if (it.shape === 'round') {
          const [[x0, y0], [x1, y1]] = it.pts; const cx = (x0 + x1) / 2; const cy = (y0 + y1) / 2; const rx = Math.abs(x1 - x0) / 2; const ry = Math.abs(y1 - y0) / 2;
          if (rx < s * 0.6 || ry < s * 0.6) continue;
          const a = Math.atan2((pt.y - cy) / ry, (pt.x - cx) / rx);
          const dist = Math.hypot(pt.x - (cx + rx * Math.cos(a)), pt.y - (cy + ry * Math.sin(a)));
          if (dist <= s * 0.6) all.push({ dist, round: { cx, cy, rx, ry, a } });
        }
      }
      // (26 Dec 2026) the nearest that is still there: where the wall was erased there is none
      for (const w of all.sort((a, b) => a.dist - b.dist)) { if (w.grid) return null; const q = wallDoor(w, pt, null); if (wallThere(q, w.strict) && (!w.cut || [0.1, 0.9].every((t) => floorBeside(q, t)))) return w; } // (cut: the Erase's box may reach past the floor)
      return null;
    }
    // is there still a wall under this door? strict: as on the grid (doorOnWall); else any floor beside it will do (a
    // passage drawn well into a round room keeps its door)
    function wallThere(q, strict) {
      if (doorOnWall(q)) return true; if (strict) return false;
      return floorBeside(q, 0.5);
    }
    function floorBeside(q, t) { // (t: how far along the door)
      const L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1) || 1; const nx = (-(q.y2 - q.y1) / L) * g() * 0.25; const ny = ((q.x2 - q.x1) / L) * g() * 0.25; const mx = q.x1 + (q.x2 - q.x1) * t; const my = q.y1 + (q.y2 - q.y1) * t;
      return !!(Oldschool.areaAt(map().os, mx + nx, my + ny) || Oldschool.areaAt(map().os, mx - nx, my - ny));
    }
    // the door on that wall: one square where a click went, or from a to b along it. It moves in half steps counted from
    // the wall's middle, so a door can sit in the middle of a wall of any length; on a round wall the steps go round
    // from its four sides, and the door is the chord there, never so long that it would leave the wall
    // (4.1) where a door lies on a line along the rows (inRow) or across them, from u to v on it: a click takes one hex
    // (across the rows: one row), a drag every half hex or row it passes
    const G0 = () => grid();
    function hexSpan(H, inRow, u, v, drag) {
      const lo = Math.min(u, v); const hi = Math.max(u, v); const half = O.snap === 'half';
      if (inRow) {
        if (!drag) { const c = Math.round(lo / H.step) * H.step; return [c - H.step, c + H.step]; }
        const a = Math.round(lo / H.step) * H.step; const b = Math.round(hi / H.step) * H.step; const min = half ? H.step : 2 * H.step;
        return b - a < min - 1e-6 ? [a, a + min] : [a, b];
      }
      if (!drag) { const st = half ? H.row / 2 : H.row; const c = Math.round(lo / st) * st; return [c - H.row / 2, c + H.row / 2]; }
      const st = half ? H.row / 2 : H.row; const o = half ? 0 : H.row / 2;
      const a = Math.floor((lo - o) / st + 0.2) * st + o; const b = Math.ceil((hi - o) / st - 0.2) * st + o;
      return [a, Math.max(b, a + st)];
    }
    // (4.1) a door where no straight wall is found (the edge of a brushed floor): on the line of the hexes' rows, or
    // across them, that has a wall and is nearest; none has: the nearest
    function hexDoor(H, a, b) {
      const drag = !!b; const [a1, b1] = onRows(H, a); const [a2, b2] = drag ? onRows(H, b) : [a1, b1];
      const put = (inRow) => {
        const line = inRow ? (Math.floor(b1 / H.row) + 0.5) * H.row : Math.round(a1 / H.step) * H.step;
        const q = inRow ? hexSpan(H, true, a1, a2, drag) : hexSpan(H, false, b1, b2, drag);
        const p = inRow ? offRows(H, q[0], line) : offRows(H, line, q[0]); const e = inRow ? offRows(H, q[1], line) : offRows(H, line, q[1]);
        const seg = { x1: p.x, y1: p.y, x2: e.x, y2: e.y };
        return { seg, far: Math.abs((inRow ? b1 : a1) - line), on: doorOnWall(seg) };
      };
      if (drag) return put(Math.abs(a2 - a1) >= Math.abs(b2 - b1)).seg;
      return [put(true), put(false)].sort((x, y) => y.on - x.on || x.far - y.far)[0].seg;
    }
    // the door a click gives on the grid: on the line nearest to it, one cell long
    function gridDoor(pt) {
      const H = hexes(); if (H) return hexDoor(H, pt, null);
      const G = grid(); const s = g(); const u = (pt.x - G.ox) / s; const v = (pt.y - G.oy) / s;
      if (Math.abs(u - Math.round(u)) <= Math.abs(v - Math.round(v))) { const x = G.ox + Math.round(u) * s; const y0 = G.oy + Math.floor(v) * s; return { x1: x, y1: y0, x2: x, y2: y0 + s }; }
      const y = G.oy + Math.round(v) * s; const x0 = G.ox + Math.floor(u) * s; return { x1: x0, y1: y, x2: x0 + s, y2: y };
    }
    function wallDoor(w, a, b) {
      const s = g(); const st = O.snap === 'half' ? s / 2 : s;
      const drag = b && Math.hypot(b.x - a.x, b.y - a.y) >= s / 3;
      if (w.round) {
        const { cx, cy, rx, ry } = w.round; const r = (rx + ry) / 2;
        const at = (q) => Math.atan2((q.y - cy) / ry, (q.x - cx) / rx);
        const cap = 2 * Math.sqrt(2 * r * 0.12 * s); // (its middle stays within 0.12 squares of the wall)
        let ang = w.round.a; let len = Math.min(s, cap);
        if (drag) { const a0 = at(a); let da = at(b) - a0; da = Math.atan2(Math.sin(da), Math.cos(da)); ang = a0 + da / 2; len = Math.min(cap, Math.max(st, 2 * r * Math.sin(Math.min(Math.PI / 2, Math.abs(da) / 2)))); }
        else { const step = (2 * Math.PI) / (Math.max(1, Math.round((2 * Math.PI * r) / (st / 2) / 8)) * 8); ang = Math.round(ang / step) * step; }
        const h = Math.asin(Math.min(1, len / 2 / r));
        return { x1: cx + rx * Math.cos(ang - h), y1: cy + ry * Math.sin(ang - h), x2: cx + rx * Math.cos(ang + h), y2: cy + ry * Math.sin(ang + h) };
      }
      let t0; let t1; const h = st / 2; const mid = w.L / 2;
      const H = hexes(); const down = Math.abs(w.ux) < 0.01; const along = !!H && O.snap !== 'free' && (down || Math.abs(w.uy) < 0.01);
      if (along) { // (4.1) a wall along the rows or across them: the door sits at a hex of the rows beside it, one hex wide
        const sgn = down ? Math.sign(w.uy) : Math.sign(w.ux); const from = down ? w.ay - G0().oy : w.ax - G0().ox; // (from the grid's origin)
        const tb = drag ? Math.max(0, Math.min(w.L, (b.x - w.ax) * w.ux + (b.y - w.ay) * w.uy)) : w.t;
        const q = hexSpan(H, down === H.flat, from + sgn * Math.min(w.t, tb), from + sgn * Math.max(w.t, tb), drag);
        t0 = Math.min((q[0] - from) * sgn, (q[1] - from) * sgn); t1 = Math.max((q[0] - from) * sgn, (q[1] - from) * sgn);
      } else if (drag) {
        const tb = Math.max(0, Math.min(w.L, (b.x - w.ax) * w.ux + (b.y - w.ay) * w.uy));
        t0 = mid + Math.round((Math.min(w.t, tb) - mid) / h) * h; t1 = mid + Math.round((Math.max(w.t, tb) - mid) / h) * h;
        if (t1 - t0 < st) { const c = (t0 + t1) / 2; t0 = c - st / 2; t1 = c + st / 2; }
      } else { const c = mid + Math.round((w.t - mid) / h) * h; t0 = c - s / 2; t1 = c + s / 2; }
      if (t1 > w.L) { t0 -= t1 - w.L; t1 = w.L; } // (it stays on the wall)
      if (t0 < 0) { t1 = Math.min(w.L, t1 - t0); t0 = 0; }
      return { x1: w.ax + w.ux * t0, y1: w.ay + w.uy * t0, x2: w.ax + w.ux * t1, y2: w.ay + w.uy * t1 };
    }
    // the door a click or a drag gives: on a wall off the grid if one is there, else on the grid line as before (null: a
    // click on the grid, which placeDoor takes)
    function doorFor(a, b) {
      const w = wallAt(a); if (!w) return doorSeg(a, b);
      return { ...(b && Math.hypot(b.x - a.x, b.y - a.y) >= g() / 3 ? wallDoor(w, a, b) : besideDoor(w, a)), wall: true };
    }
    // (26 Dec 2026) the door of a click on a wall off the grid. Just past the end of another it would lie over that one:
    // it moves on along the wall to where it is free (full: there is no room)
    function besideDoor(w, a) {
      const q = wallDoor(w, a, null); const s = g(); const taken = (x) => map().os.doors.filter((d) => overDoor(x, d));
      const hit = taken(q); if (!hit.length || doorUnder(a, q)) return q;
      const ux = (q.x2 - q.x1) / Math.hypot(q.x2 - q.x1, q.y2 - q.y1); const uy = (q.y2 - q.y1) / Math.hypot(q.x2 - q.x1, q.y2 - q.y1);
      const away = ((a.x - (hit[0].x1 + hit[0].x2) / 2) * ux + (a.y - (hit[0].y1 + hit[0].y2) / 2) * uy) < 0 ? -1 : 1;
      for (let k = 1; k <= 5; k++) {
        const p = { x: a.x + ux * away * s * 0.25 * k, y: a.y + uy * away * s * 0.25 * k }; const v = wallAt(p); if (!v) break;
        const n = wallDoor(v, p, null); if (!alongDoor(q, n)) break; if (!taken(n).length) return n;
      }
      return { ...q, full: true };
    }
    // YH20 (audit 12 Dec 2026): a door on a grid line only where there is a wall: a floor's edge (floor on one side, none
    // or another floor on the other: two rooms side by side may share a door) or a wall line along it. Not in the middle
    // of one floor, not in empty space. A long one needs a wall under one of its squares.
    const onLine = (it, q) => { const mx = (q.x1 + q.x2) / 2; const my = (q.y1 + q.y2) / 2; return it.pts.some(([bx, by], j) => { if (!j) return false; const [ax, ay] = it.pts[j - 1]; const wx = bx - ax; const wy = by - ay; const W2 = wx * wx + wy * wy; const u = W2 ? Math.max(0, Math.min(1, ((mx - ax) * wx + (my - ay) * wy) / W2)) : 0; return Math.hypot(mx - ax - wx * u, my - ay - wy * u) <= (it.w || g() * 0.5) / 2 + g() * 0.1; }); };
    function doorOnWall(q, os = map() && map().os) {
      const m = { os }; if (!os) return false;
      const s = g(); const lx = q.x2 - q.x1; const ly = q.y2 - q.y1; const L = Math.hypot(lx, ly); if (L < 1e-6) return false;
      const ux = lx / L; const uy = ly / L; const nx = -uy * s * 0.25; const ny = ux * s * 0.25;
      const n = Math.max(1, Math.round(L / s));
      for (let i = 0; i < n; i++) {
        const t = ((i + 0.5) / n) * L; const mx = q.x1 + ux * t; const my = q.y1 + uy * t;
        if (Oldschool.areaAt(m.os, mx + nx, my + ny) !== Oldschool.areaAt(m.os, mx - nx, my - ny)) return true;
        for (const it of m.os.items) {
          if (it.kind !== 'line') continue;
          for (let j = 0; j + 1 < it.pts.length; j++) {
            const [ax, ay] = it.pts[j]; const [bx, by] = it.pts[j + 1]; const wx = bx - ax; const wy = by - ay; const W2 = wx * wx + wy * wy;
            const u = W2 ? Math.max(0, Math.min(1, ((mx - ax) * wx + (my - ay) * wy) / W2)) : 0;
            if (Math.hypot(mx - ax - wx * u, my - ay - wy * u) <= (it.w || s * 0.5) / 2 + s * 0.1) return true;
          }
        }
      }
      return false;
    }
    const noWall = () => toast('No wall here', { ms: 1400 });
    // (26 Dec 2026) how two doors lie on one wall: null (another line), or from where to where d lies along q, map inches
    const DOOR_OVER = 0.05; // (squares: less is only side by side)
    function alongDoor(q, d) {
      const lx = q.x2 - q.x1; const ly = q.y2 - q.y1; const L = Math.hypot(lx, ly) || 1; const ux = lx / L; const uy = ly / L; const dx = d.x2 - d.x1; const dy = d.y2 - d.y1;
      if (Math.abs(dx * ux + dy * uy) < 0.7 * Math.hypot(dx, dy)) return null; // (round the corner)
      const mx = (d.x1 + d.x2) / 2 - q.x1; const my = (d.y1 + d.y2) / 2 - q.y1; if (Math.abs(mx * uy - my * ux) > g() * 0.3) return null;
      const a = (d.x1 - q.x1) * ux + (d.y1 - q.y1) * uy; const b = (d.x2 - q.x1) * ux + (d.y2 - q.y1) * uy;
      return [Math.min(a, b), Math.max(a, b), L];
    }
    const overDoor = (q, d) => { const s = alongDoor(q, d); return !!s && Math.min(s[1], s[2]) - Math.max(s[0], 0) > DOOR_OVER * g(); };
    // the door of any length a click hits, on the wall the new one (q) would sit on: a click beside it is another door
    function doorUnder(pt, q) {
      const L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1) || 1; const t = ((pt.x - q.x1) * (q.x2 - q.x1) + (pt.y - q.y1) * (q.y2 - q.y1)) / L;
      const hit = map().os.doors.filter((d) => { const s = alongDoor(q, d); return s && t >= s[0] && t <= s[1]; });
      // (a cell already full of a door, clicked past its ends by a hair: that one)
      return hit[0] || map().os.doors.find((d) => Math.hypot((d.x1 + d.x2) / 2 - (q.x1 + q.x2) / 2, (d.y1 + d.y2) / 2 - (q.y1 + q.y2) / 2) < g() * 0.2) || null;
    }
    // a door on the grid line nearest to the click, one square long
    function placeDoor(pt) {
      const { x1, y1, x2, y2 } = gridDoor(pt);
      // a door already there: it goes (a click again takes it away)
      const old = doorUnder(pt, { x1, y1, x2, y2 });
      if (old) { swapDoor(old); return; }
      if (!doorOnWall({ x1, y1, x2, y2 })) { noWall(); return; } // (YH20)
      putDoor({ x1, y1, x2, y2 });
    }
    // 26 Dec 2026 (Glinn's idea 5): a door that is there dragged along its wall. It keeps its length, look, state and id, stops
    // where a new one would (Squares or Hexes, Half), at the wall's ends and before other doors. The pointer over another
    // wall takes it there; away from any wall it stays where it was
    const doorAt = (pt) => { const w = wallAt(pt); return doorUnder(pt, w ? wallDoor(w, pt, null) : gridDoor(pt)); }; // (the one a click would take)
    // the line a door goes on, w a wall off the grid, else the grid's line through d. at(p): how far along a point lies,
    // off(p): how far beside; q(t): the door there (t: its start; on a round wall the angle of its middle); from + n * step:
    // where it may stop; ends: the first and last place on the wall; unit: as long as a click makes one there
    function doorLine(w, d, len) {
      const s = g(); const G = grid(); const H = hexes(); const half = O.snap === 'half'; const st = half ? s / 2 : s;
      if (w && w.round) {
        const { cx, cy, rx, ry } = w.round; const r = (rx + ry) / 2; const P = (a) => [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; const cap = 2 * Math.sqrt(2 * r * 0.12 * s); // (cap, step: as wallDoor)
        const at = (p) => Math.atan2((p.y - cy) / ry, (p.x - cx) / rx);
        return { round: true, unit: Math.min(s, cap), max: cap, from: 0, step: (2 * Math.PI) / (Math.max(1, Math.round((2 * Math.PI * r) / (st / 2) / 8)) * 8), at,
          off: (p) => { const [x, y] = P(at(p)); return Math.hypot(p.x - x, p.y - y); },
          q: (a) => { let k = Math.asin(Math.min(1, len / 2 / r)); let e; for (let i = 0; i < 4; i++) { e = [...P(a - k), ...P(a + k)]; k = Math.min(1.5, (k * len) / (Math.hypot(e[2] - e[0], e[3] - e[1]) || len)); } return { x1: e[0], y1: e[1], x2: e[2], y2: e[3] }; } }; // (as long on an oval's flat side as on its tip)
      }
      const L = w ? w.L : Math.hypot(d.x2 - d.x1, d.y2 - d.y1) || 1; let [ax, ay, ux, uy] = w ? [w.ax, w.ay, w.ux, w.uy] : [d.x1, d.y1, (d.x2 - d.x1) / L, (d.y2 - d.y1) / L];
      const down = Math.abs(ux) < 0.01; const level = Math.abs(uy) < 0.01; if (down ? uy < 0 : ux < 0) { ax += ux * L; ay += uy * L; ux = -ux; uy = -uy; }
      const o = (G.ox - ax) * ux + (G.oy - ay) * uy; let from = 0; let step = st / 2; let unit = s;
      if (H && (down || level) && (!w || O.snap !== 'free')) { const inRow = down === H.flat; step = inRow ? H.step : half ? H.row / 2 : H.row; from = o + (inRow || half ? 0 : H.row / 2); unit = inRow ? s : H.row; } // (as hexSpan)
      else if (w) from = L / 2; // (counted from the wall's middle, as wallDoor)
      else if (!H && (down || level)) { from = o; step = st; }
      return { from, step, unit, max: w ? L : Infinity, ends: w ? [0, L - len] : null, at: (p) => (p.x - ax) * ux + (p.y - ay) * uy, off: (p) => Math.abs((p.x - ax) * uy - (p.y - ay) * ux),
        q: (t, l = len) => ({ x1: ax + ux * t, y1: ay + uy * t, x2: ax + ux * (t + l), y2: ay + uy * (t + l) }) };
    }
    // how much of a door has a wall under it, 0 to 1, looked at every quarter of a square and close to its ends (loose: a
    // floor beside it will do, as wallThere)
    function wallShare(q, loose) {
      const s = g(); const os = map().os; const L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1) || 1; const ux = (q.x2 - q.x1) / L; const uy = (q.y2 - q.y1) / L;
      const e = Math.min(0.06 * s, L / 4); const n = Math.max(2, Math.ceil(L / (s * 0.25))); const lines = os.items.filter((it) => it.kind === 'line'); let k = 0;
      const wall = (x, y) => {
        for (const o of [0.25 * s, 0.03 * s]) { const A = Oldschool.areaAt(os, x - uy * o, y + ux * o); const B = Oldschool.areaAt(os, x + uy * o, y - ux * o); if (loose ? A || B : A !== B) return true; }
        return lines.some((it) => it.pts.some(([bx, by], j) => { if (!j) return false; const [ax, ay] = it.pts[j - 1]; const l = Math.hypot(bx - ax, by - ay); if (!l) return false; const u = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l; return u > -0.02 * s && u < l + 0.02 * s && Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / l <= (it.w || s * 0.5) / 2 + s * 0.1; }));
      };
      for (let i = 0; i <= n; i++) { const t = e + ((L - 2 * e) * i) / n; if (wall(q.x1 + ux * t, q.y1 + uy * t)) k++; }
      return k / (n + 1);
    }
    // where the dragged door would land with the pointer at pt: its ends, ok (false: nowhere), same (where it was); null: it is gone
    function slideDoor(d, pt) {
      const s = g(); const old = map().os.doors.find((x) => x.id === d.door); if (!old) return null;
      if (!d.run || d.run.rev !== map().osRev) { // (rev: the drawing changed under the held door, by Undo for one)
        const len = Math.hypot(old.x2 - old.x1, old.y2 - old.y1) || 1; const mid = { x: (old.x1 + old.x2) / 2, y: (old.y1 + old.y2) / 2 };
        const w = wallAt(mid); const mine = w && (w.round || Math.abs(w.ux * (old.y2 - old.y1) - w.uy * (old.x2 - old.x1)) < 0.05 * len) ? w : null;
        const R = doorLine(mine, old, len); const loose = !wallShare(old, false);
        d.run = { rev: map().osRev, R, len, loose, share: wallShare(old, loose), t0: R.round ? R.at(mid) : Math.min(R.at({ x: old.x1, y: old.y1 }), R.at({ x: old.x2, y: old.y2 })), others: map().os.doors.filter((x) => x.id !== old.id && !overDoor(old, x)), seen: new Map() };
      }
      const { R, len, loose, share, t0, others, seen } = d.run;
      const turned = (q) => ((q.x2 - q.x1) * (old.x2 - old.x1) + (q.y2 - q.y1) * (old.y2 - old.y1) < 0 ? { x1: q.x2, y1: q.y2, x2: q.x1, y2: q.y1 } : q); // (it opens to the side it did)
      const off = R.off(pt);
      if (off > s * 0.75) { const q = otherWall(d.run, old, pt); if (q.ok || off > s * 1.5) return { ...q, ...turned(q) }; }
      let by = R.at(pt) - R.at(d.a); if (R.round) by = Math.atan2(Math.sin(by), Math.cos(by));
      const goal = Math.round((t0 + by - R.from) / R.step); const to = R.from + goal * R.step; const E = 1e-3 * (R.round ? 1 : s); const dir = Math.abs(to - t0) < E ? 0 : Math.sign(to - t0);
      // step by step, so that it stops at the first thing in its way (seen: every stop is looked at once in a drag)
      const free = (a, b) => { const k = `${dir}|${b.toFixed(4)}`; if (!seen.has(k)) { const q = R.q(b); const all = R.round ? q : R.q(Math.min(a, b), len + Math.abs(b - a)); seen.set(k, !others.some((x) => overDoor(all, x)) && wallShare(share > 0.99 ? all : q, loose) >= share - 1e-6); } return seen.get(k); };
      let at = t0; let shut = false;
      if (dir) for (let n = dir > 0 ? Math.ceil((t0 + E - R.from) / R.step) : Math.floor((t0 - E - R.from) / R.step); dir * (goal - n) >= 0; n += dir) { const t = R.from + n * R.step; if (!free(at, t)) { shut = true; break; } at = t; }
      if (shut && R.ends && R.max >= len) { const t = R.ends[dir > 0 ? 1 : 0]; if (dir * (t - at) > E && free(at, t)) at = t; } // (a wall of an odd length: right to its end)
      return at === t0 ? { x1: old.x1, y1: old.y1, x2: old.x2, y2: old.y2, ok: true, same: true } : { ...turned(R.q(at)), ok: true };
    }
    // the light round a door that can be dragged; stronger while it is held (away from any wall it lights where it would stay)
    const doorGlow = (q, on) => el('line', { x1: q.x1, y1: q.y1, x2: q.x2, y2: q.y2, class: 'os-doorglow', stroke: '#f0b44a', 'stroke-width': g() * (on ? 0.5 : 0.36), 'stroke-linecap': 'round', opacity: on ? '0.45' : '0.3' });
    // the dragged door on the wall under the pointer, another than its own (one as long as a click makes it there stays so)
    function otherWall(run, old, pt) {
      const s = g(); const w = wallAt(pt); const g0 = w ? null : gridDoor(pt);
      let N = doorLine(w, g0, run.len); const len = Math.abs(run.len - run.R.unit) < 0.02 * s ? N.unit : run.len; N = doorLine(w, g0, len);
      let t = N.from + Math.round((N.at(pt) - (N.round ? 0 : len / 2) - N.from) / N.step) * N.step; if (N.ends) t = Math.max(0, Math.min(N.ends[1], t));
      const q = N.q(t); const wall = len <= N.max + 1e-3 && (wallShare(q, false) > 0.99 || (!!w && !w.strict && wallShare(q, true) > 0.99)); const full = wall && map().os.doors.some((x) => x.id !== old.id && overDoor(q, x));
      return { ...q, ok: wall && !full, full };
    }
    function moveDoor(d) {
      const q = slideDoor(d, d.b); if (!q || q.same) return;
      if (!q.ok) { if (q.full) toast('No room for a door here', { ms: 1400 }); else noWall(); return; }
      const p = { x1: round(q.x1, 4), y1: round(q.y1, 4), x2: round(q.x2, 4), y2: round(q.y2, 4) };
      pending.push({ kind: 'door', ...p, at: Date.now() }); drawPreview();
      cmd('os.door', { id: d.door, ...p }).then((r) => { if (r && r.ok) toast(r.label || 'Door moved', { undo: () => cmd('history.undo', { mapId: r && r.mapId, step: r && r.step }) }); });
    }
    // YH15 (audit 12 Dec 2026): a click on a door, window or secret door that is there: the same kind and look goes; another
    // takes its place (a window clicked with Door in hand became nothing, with the word "Door removed")
    const doorWord = (d) => (d.kind === 'window' ? 'window' : d.door === 2 ? 'secret door' : 'door');
    const leafPick = (t = O.tool) => (t === 'window' ? O.windowLeaf : O.door === 'thru' ? O.thruLeaf : O.doorLeaf); // (1 Jan 2027: see-through doors are a kind of their own, with their own leaves)
    const leafNow = () => { const win = O.tool === 'window'; const leaf = !win && O.door === 'secret' ? null : leafPick(); return leaf && leaf !== 'wood' && leaf !== 'clear' ? leaf : null; };
    function swapDoor(old) {
      const mine = O.tool === 'window' ? 'window' : O.door === 'secret' ? 'secret door' : 'door';
      const was = doorWord(old); const cap = (w) => w[0].toUpperCase() + w.slice(1);
      if (was === mine && (old.leaf || null) === leafNow()) { cmd('os.remove', { id: old.id }).then((r) => { if (r && r.ok) toast(`${cap(was)} removed`, { undo: () => cmd('history.undo', { mapId: r && r.mapId, step: r && r.step }) }); }); return; }
      putDoor({ x1: old.x1, y1: old.y1, x2: old.x2, y2: old.y2 }, was === mine ? `${cap(mine)} changed` : `${cap(mine)} in place of the ${was}`);
    }
    // Beta 3.33: a drag along a grid line: the door covers the squares (or half squares) it passes, on the line nearest to
    // where it started; null for a click (shorter than a third of a square)
    function doorSeg(a, b) {
      const G = grid(); const s = g(); const st = O.snap === 'half' ? s / 2 : s;
      if (Math.hypot(b.x - a.x, b.y - a.y) < s / 3) return null;
      const H = hexes(); if (H) return hexDoor(H, a, b);
      const horiz = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
      const lo = (v, o) => o + Math.floor((v - o) / st + 1e-6) * st; const hi = (v, o) => o + Math.ceil((v - o) / st - 1e-6) * st;
      if (horiz) {
        const y = G.oy + Math.round((a.y - G.oy) / s) * s; let x1 = lo(Math.min(a.x, b.x), G.ox); let x2 = hi(Math.max(a.x, b.x), G.ox);
        if (x2 - x1 < st) x2 = x1 + st;
        return { x1, y1: y, x2, y2: y };
      }
      const x = G.ox + Math.round((a.x - G.ox) / s) * s; let y1 = lo(Math.min(a.y, b.y), G.oy); let y2 = hi(Math.max(a.y, b.y), G.oy);
      if (y2 - y1 < st) y2 = y1 + st;
      return { x1: x, y1, x2: x, y2 };
    }
    function putDoor({ x1, y1, x2, y2 }, label = null) {
      const win = O.tool === 'window'; const secret = !win && O.door === 'secret';
      const leaf = secret ? null : leafPick();
      const p = { x1: round(x1, 4), y1: round(y1, 4), x2: round(x2, 4), y2: round(y2, 4), door: secret ? 2 : 1, ...(win ? { kind: 'window' } : {}), ...(leaf && leaf !== 'wood' && leaf !== 'clear' ? { leaf } : {}) };
      // (doors it lies over go: a new door replaces them)
      const over = map().os.doors.filter((d) => overDoor({ x1, y1, x2, y2 }, d));
      pending.push({ kind: 'door', ...p, at: Date.now() }); drawPreview();
      cmd('os.door', { ...p, ...(over.length ? { replace: over.map((d) => d.id) } : {}) }).then((r) => { if (r && r.ok) toast(label || r.label || 'Door added', { undo: () => cmd('history.undo', { mapId: r && r.mapId, step: r && r.step }) }); });
    }
    // Beta 3.49, Texture → Erase: the painted textures whose middle lies in what was dragged go (the floor keeps its own tile)
    // YH10 (audit 12 Dec 2026): what lies in the box, the round or under the brush, as dragged (it was the box around any
    // of them); the same test shows the patches that would go in orange while dragging
    function texHits(item) {
      const P = item.pts; const xs0 = P.map((q) => q[0]); const ys0 = P.map((q) => q[1]);
      const x0 = Math.min(...xs0); const x1 = Math.max(...xs0); const y0 = Math.min(...ys0); const y1 = Math.max(...ys0);
      const cx = (x0 + x1) / 2; const cy = (y0 + y1) / 2; const rx = (x1 - x0) / 2; const ry = (y1 - y0) / 2;
      const seg = (mx, my, a, b) => { const lx = b[0] - a[0]; const ly = b[1] - a[1]; const L2 = lx * lx + ly * ly; const u = L2 ? Math.max(0, Math.min(1, ((mx - a[0]) * lx + (my - a[1]) * ly) / L2)) : 0; return Math.hypot(mx - a[0] - lx * u, my - a[1] - ly * u); };
      const inPoly = (mx, my) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i]; const [xj, yj] = P[j]; if ((yi > my) !== (yj > my) && mx < ((xj - xi) * (my - yi)) / (yj - yi) + xi) c = !c; } return c; };
      const inside = item.shape === 'brush' || item.shape === 'path' ? (mx, my) => P.some((q, i) => seg(mx, my, P[Math.max(0, i - 1)], q) <= (item.r || 0))
        : item.shape === 'round' ? (mx, my) => rx > 0 && ry > 0 && ((mx - cx) / rx) ** 2 + ((my - cy) / ry) ** 2 <= 1
          : item.shape === 'poly' ? inPoly : (mx, my) => mx >= x0 && mx <= x1 && my >= y0 && my <= y1;
      const out = [];
      for (const it of map().os.items) if (it.kind === 'paint') { const xs = it.pts.map((q) => q[0]); const ys = it.pts.map((q) => q[1]); if (inside((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2)) out.push(it); }
      return out;
    }
    // 26 Dec 2026 (Glinn): a click takes the one patch under the pointer, whatever its shape and the shape of the Erase
    // (it went only when its middle lay in the clicked square). clickOf: where, or null after a drag
    const clickOf = (d) => { if (d.kind === 'osbrush') return d.pts.length === 1 ? { x: d.pts[0][0], y: d.pts[0][1] } : null; if (d.kind !== 'osbox' || !d.start) return null; const { a, b } = boxOf(d); return Math.abs(b.x - a.x) < 1e-4 && Math.abs(b.y - a.y) < 1e-4 ? d.start : null; };
    const texUnder = (p) => { const it = Oldschool.shownPaint(map(), p.x, p.y); return it ? [it] : []; };
    function dropTex(hits) {
      const ids = hits.map((it) => it.id);
      if (!ids.length) { toast('No painted texture here', { ms: 1400 }); return; }
      cmd('os.remove', { ids }).then((r) => { if (r && r.ok) toast(ids.length === 1 ? 'Painted texture removed' : `${ids.length} painted textures removed`, { undo: () => cmd('history.undo', { mapId: r && r.mapId, step: r && r.step }) }); });
    }
    // YH12: what Alt takes with a Structure tool in hand: the things of that tool under a click, or whose middle lies
    // in the box dragged
    function zapHits(d) {
      const m = map(); const s = g(); const t = O.tool;
      const x0 = Math.min(d.a.x, d.b.x); const x1 = Math.max(d.a.x, d.b.x); const y0 = Math.min(d.a.y, d.b.y); const y1 = Math.max(d.a.y, d.b.y);
      const click = x1 - x0 < s / 3 && y1 - y0 < s / 3; const R = s * 0.4;
      const segD = (ax, ay, bx, by) => { const lx = bx - ax; const ly = by - ay; const L2 = lx * lx + ly * ly; const u = L2 ? Math.max(0, Math.min(1, ((d.a.x - ax) * lx + (d.a.y - ay) * ly) / L2)) : 0; return Math.hypot(d.a.x - ax - lx * u, d.a.y - ay - ly * u); };
      const inBox = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
      if (t === 'light') {
        if (click) { const f = Fixtures.under(m, d.a); return f ? [{ fx: f }] : []; }
        return (m.fx || []).filter((f) => Fixtures.isLight(f) && inBox(f.x, f.y)).map((f) => ({ fx: f }));
      }
      if (t === 'door' || t === 'window') {
        const mine = m.os.doors.filter((x) => (x.kind === 'window') === (t === 'window'));
        if (click) { const q = mine.map((x) => [x, segD(x.x1, x.y1, x.x2, x.y2)]).filter((q2) => q2[1] < s * 0.6).sort((p2, q2) => p2[1] - q2[1])[0]; return q ? [{ door: q[0] }] : []; }
        return mine.filter((x) => inBox((x.x1 + x.x2) / 2, (x.y1 + x.y2) / 2)).map((x) => ({ door: x }));
      }
      const kind = t === 'wall' ? 'line' : t; const out = [];
      for (const it of m.os.items) {
        if (it.kind !== kind) continue;
        const P = it.pts; let near; let mx; let my;
        if (kind === 'line') { // (audit 25 Dec 2026: every stretch of a bent line, not only its first)
          const mid = (i) => [(P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2]; const legs = P.slice(1).map((q, i) => i);
          near = legs.some((i) => segD(P[i][0], P[i][1], P[i + 1][0], P[i + 1][1]) < (it.w || 0) / 2 + R * 0.5); [mx, my] = mid(legs.find((i) => inBox(...mid(i))) || 0);
        }
        else if (kind === 'pillar') { near = Math.hypot(d.a.x - P[0][0], d.a.y - P[0][1]) < (it.r || 0) + R * 0.5; [mx, my] = P[0]; }
        else { const bx0 = Math.min(P[0][0], P[1][0]); const bx1 = Math.max(P[0][0], P[1][0]); const by0 = Math.min(P[0][1], P[1][1]); const by1 = Math.max(P[0][1], P[1][1]); near = d.a.x >= bx0 && d.a.x <= bx1 && d.a.y >= by0 && d.a.y <= by1; mx = (bx0 + bx1) / 2; my = (by0 + by1) / 2; }
        if (click ? near : inBox(mx, my)) out.push({ item: it });
      }
      return click ? out.slice(-1) : out;
    }
    function zap(d) {
      const hits = zapHits(d);
      const word = { wall: 'wall', pillar: 'pillar', stairs: 'stairs', door: 'door', window: 'window', light: 'light' }[O.tool] || 'thing';
      if (!hits.length) { toast(`No ${word} here`, { ms: 1400 }); return; }
      const step = `os-zap-${Date.now()}`; const ids = hits.filter((x) => !x.fx).map((x) => (x.item || x.door).id);
      // (26 Dec 2026: the doors in a wall go with it: they stood in the open and still shut off the sight)
      if (O.tool === 'wall') { const left = { ...map().os, items: map().os.items.filter((it) => !ids.includes(it.id)) }; for (const x of map().os.doors) if (hits.some((q) => q.item && onLine(q.item, x)) && !doorOnWall(x, left)) ids.push(x.id); }
      if (hits.some((x) => x.fx && x.fx.id === O.lightSel)) O.lightSel = null;
      const said = (r) => { if (r && r.ok) toast(hits.length === 1 ? `${word[0].toUpperCase()}${word.slice(1)} removed` : `${hits.length} ${word === 'stairs' ? 'stairs' : `${word}s`} removed`, { undo: () => cmd('history.undo', { mapId: r && r.mapId, step: r && r.step }) }); };
      const all = [...(ids.length ? [cmd('os.remove', { ids, coalesce: step })] : []), ...hits.filter((x) => x.fx).map((x) => cmd('fx.remove', { id: x.fx.id, coalesce: step }))];
      Promise.all(all).then((rs) => said(rs.find((r) => r && r.ok)));
    }
    // erasing a box or a round takes the doors in it away too (YH19: a brush or a shape erased takes its doors too)
    function dropDoorsIn(item, step = null) {
      const as = Oldschool.wholeShape(item, map()); // (26 Dec 2026: with whole hexes the doors in those, not in what was drawn; E: one on their line goes too)
      const inHexes = as.rings ? (mx, my) => { const E = g() * 0.002; return [[0, 0], [E, E], [-E, E], [E, -E], [-E, -E]].some(([x, y]) => Oldschool.holds(as, mx + x, my + y)); } : null;
      if (item.shape === 'brush' || item.shape === 'poly') {
        const P = item.pts; const r = item.r || 0;
        const nearLine = (mx, my) => P.some((q, i) => { const [ax, ay] = q; const [bx, by] = P[Math.min(i + 1, P.length - 1)]; const lx = bx - ax; const ly = by - ay; const L2 = lx * lx + ly * ly; const u = L2 ? Math.max(0, Math.min(1, ((mx - ax) * lx + (my - ay) * ly) / L2)) : 0; return Math.hypot(mx - ax - lx * u, my - ay - ly * u) <= r; });
        const inPoly = (mx, my) => { let o = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i]; const [xj, yj] = P[j]; if ((yi > my) !== (yj > my) && mx < ((xj - xi) * (my - yi)) / (yj - yi) + xi) o = !o; } return o; };
        const hit = inHexes || (item.shape === 'brush' ? nearLine : inPoly);
        const ids = map().os.doors.filter((d) => hit((d.x1 + d.x2) / 2, (d.y1 + d.y2) / 2)).map((d) => d.id);
        if (ids.length) cmd('os.remove', step ? { ids, coalesce: step } : { ids });
        return;
      }
      const [[ax, ay], [bx, by]] = item.pts;
      const x0 = Math.min(ax, bx); const x1 = Math.max(ax, bx); const y0 = Math.min(ay, by); const y1 = Math.max(ay, by);
      const E = 0.002; const inBox = (mx, my) => mx >= x0 - E && mx <= x1 + E && my >= y0 - E && my <= y1 + E; // (26 Dec 2026: E, a door is kept to a thousandth, the box to a ten-thousandth: one on its edge could stay)
      // (bug hunt DR4, 30 Nov 2026: a round erase takes what lies in the round, not in the box around it; and a
      // brushed texture is no longer taken whole because the middle of its box lies in the erased place: a ring's middle
      // is its hole. A texture that is covered completely still goes, in the main process.)
      const cx = (x0 + x1) / 2; const cy = (y0 + y1) / 2; const rx = (x1 - x0) / 2; const ry = (y1 - y0) / 2;
      const inCut = item.shape === 'round' && rx > 0 && ry > 0 ? (mx, my) => ((mx - cx) / rx) ** 2 + ((my - cy) / ry) ** 2 <= 1 : inBox;
      const ids = map().os.doors.filter((d) => (inHexes || inCut)((d.x1 + d.x2) / 2, (d.y1 + d.y2) / 2)).map((d) => d.id);
      // (Beta 3.25) and the ground whose middle is in it
      for (const it of map().os.items) if (it.kind === 'ground') { const xs = it.pts.map((q) => q[0]); const ys = it.pts.map((q) => q[1]); if (inCut((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2)) ids.push(it.id); }
      if (ids.length) cmd('os.remove', step ? { ids, coalesce: step } : { ids });
    }

    // ---------- what is being drawn (and what was just drawn, until its picture comes) ----------
    let owedT = 0; let svg = null; let pending = []; let pendOn = null; let lastBg = null; let pulses = []; const PULSE_MS = 600; // (YH26)
    const NS = 'http://www.w3.org/2000/svg';
    const el = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v); return e; };
    function patternFor(defs, ref) {
      const t = Oldschool.tileInfo(ref, lib); if (!t) return '#77736c';
      const at = Oldschool.svgPattern(t, map() || {}, g());
      const key = `${t.url}@${t.squares}@${t.off}@${at.patternTransform || ''}`; let hsh = 0x811c9dc5;
      for (let i = 0; i < key.length; i++) hsh = Math.imul(hsh ^ key.charCodeAt(i), 16777619);
      const id = `osp-${(hsh >>> 0).toString(36)}-${key.length}`;
      if (!defs.querySelector(`#${id}`)) {
        const p = el('pattern', { id, patternUnits: 'userSpaceOnUse', ...at });
        p.append(el('image', { href: t.url, x: 0, y: 0, width: at.width, height: at.height, preserveAspectRatio: 'none' }));
        defs.append(p);
      }
      return `url(#${id})`;
    }
    // YH14 (audit 12 Dec 2026): while the sun dial or a shadow slider is turned, a quick hint moves with it: a big
    // arrow the way the light falls and the shadows of walls and pillars; the real paint follows when it is let go
    let sunHint = null; let sunHintT = 0;
    function showSunHint(v, ms = 0) { clearTimeout(sunHintT); sunHint = v ? { ...(sunHint || {}), ...v } : null; if (sunHint && ms) sunHintT = setTimeout(() => showSunHint(null), ms); drawPreview(); }
    function hintSun(root, m) {
      const os = m.os; const s = g(); const P = os.items.flatMap((it) => it.pts || []);
      const SH = Oldschool.shadowOf(os); const sun = sunHint.sun ?? os.sun ?? 135; const len = sunHint.len ?? SH.len;
      const a = (sun * Math.PI) / 180; const dx = -Math.cos(a); const dy = Math.sin(a); // (the way the light goes: from the sun's side across)
      const xs = P.map((q) => q[0]); const ys = P.map((q) => q[1]);
      const cx = P.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : grid().ox + 10 * s; const cy = P.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : grid().oy + 10 * s;
      const L = Math.max(3 * s, P.length ? Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 0.35 : 4 * s);
      const sh = len * 2 * s; const SHADE = 'rgba(8,6,14,0.45)'; const GOLD = '#f0b44a';
      const g2 = el('g', { class: 'os-sunhint', 'pointer-events': 'none' });
      if (sh > 0) for (const it of os.items) {
        if (it.kind === 'line') for (let i = 1; i < it.pts.length; i++) { const [x1, y1] = it.pts[i - 1]; const [x2, y2] = it.pts[i]; const k = sh * (it.h || 1); g2.append(el('polygon', { points: [[x1, y1], [x2, y2], [x2 + dx * k, y2 + dy * k], [x1 + dx * k, y1 + dy * k]].map((q) => q.join(',')).join(' '), fill: SHADE })); }
        else if (it.kind === 'pillar') { const [[x, y]] = it.pts; g2.append(el('line', { x1: x, y1: y, x2: x + dx * sh, y2: y + dy * sh, stroke: SHADE, 'stroke-width': it.r * 2, 'stroke-linecap': it.round ? 'round' : 'butt' })); }
      }
      const x0 = cx - dx * L; const y0 = cy - dy * L; const x1 = cx + dx * L; const y1 = cy + dy * L; const hw = s * 0.6;
      g2.append(el('line', { x1: x0, y1: y0, x2: x1 - dx * hw, y2: y1 - dy * hw, stroke: GOLD, 'stroke-width': s * 0.22, 'stroke-linecap': 'round', opacity: '0.9' }),
        el('polygon', { points: [[x1, y1], [x1 - dx * hw * 1.6 - dy * hw, y1 - dy * hw * 1.6 + dx * hw], [x1 - dx * hw * 1.6 + dy * hw, y1 - dy * hw * 1.6 - dx * hw]].map((q) => q.join(',')).join(' '), fill: GOLD, opacity: '0.9' }),
        el('circle', { cx: x0, cy: y0, r: s * 0.7, fill: 'rgba(255,214,120,0.9)', stroke: GOLD, 'stroke-width': s * 0.1 }));
      root.append(g2);
    }
    function shapeEl(it, fill, extra) {
      if (it.whole && Oldschool.canWhole(it)) it = Oldschool.wholeShape(it, map());
      const P = it.pts;
      if (it.rings) { let d2 = ''; let i = 0; for (const n of it.rings) { for (let j = 0; j < n; j++, i++) d2 += `${j ? 'L' : 'M'}${P[i][0]} ${P[i][1]}`; d2 += 'Z'; } return el('path', { d: d2, fill, ...extra }); }
      if (it.shape === 'rect' || it.kind === 'stairs') { const [[ax, ay], [bx, by]] = P; return el('rect', { x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay), fill, ...extra }); }
      if (it.shape === 'round') { const [[ax, ay], [bx, by]] = P; return el('ellipse', { cx: (ax + bx) / 2, cy: (ay + by) / 2, rx: Math.abs(bx - ax) / 2, ry: Math.abs(by - ay) / 2, fill, ...extra }); }
      if (it.shape === 'poly') return el('polygon', { points: P.map((q) => q.join(',')).join(' '), fill, ...extra });
      if (it.shape === 'path' || it.shape === 'brush' || it.kind === 'line') {
        const pts = P.length === 1 ? [...P, [P[0][0] + 0.001, P[0][1]]] : P;
        const w = it.kind === 'line' ? it.w : it.r * 2;
        if (it.kind === 'line' && Oldschool.isRing(it)) return el('polygon', { points: P.slice(1).map((q) => q.join(',')).join(' '), fill: 'none', stroke: fill, 'stroke-width': w, 'stroke-linejoin': 'miter', 'stroke-miterlimit': Oldschool.MITER, ...extra });
        return el('polyline', { points: pts.map((q) => q.join(',')).join(' '), fill: 'none', stroke: fill, 'stroke-width': w, 'stroke-linecap': it.shape === 'brush' ? 'round' : 'square', 'stroke-linejoin': it.shape === 'brush' ? 'round' : 'miter', ...(it.kind === 'line' ? { 'stroke-miterlimit': Oldschool.MITER } : {}), ...extra });
      }
      if (it.kind === 'pillar') { const [[x, y]] = P; return it.round ? el('circle', { cx: x, cy: y, r: it.r, fill, ...extra }) : el('rect', { x: x - it.r, y: y - it.r, width: it.r * 2, height: it.r * 2, fill, ...extra }); }
      if (it.kind === 'door') return el('line', { x1: it.x1, y1: it.y1, x2: it.x2, y2: it.y2, stroke: '#8a5d34', 'stroke-width': g() * 0.2, ...extra });
      return null;
    }
    const groundColor = (id) => (GROUNDS.find((x) => x.id === id) || GROUNDS[0]).color;
    // 27 Dec 2026 (Glinn: nothing showed that a door is held): the hands of the Walls tool: open over a door that can be
    // dragged, closed while it is held. The door there, or null; it is lit in the preview
    function doorHand(pt, d) {
      const on = ui.tool === 'oldschool' && map() && map().os && !dipNow() ? d ? d.kind === 'osdoor' && d.door && map().os.doors.find((x) => x.id === d.door) : pt && (O.tool === 'door' || O.tool === 'window') && !altHeld && doorAt(pt) : null;
      const own = ui.tool === 'oldschool' && !!map() && !!map().os && !dipNow() && (d ? d.kind === 'ospick' && d.moved : pickHand(pt)); // (1 Jan 2027: a wall, a dot, a room's side)
      document.body.classList.toggle('os-grab', (!!on || own) && !d); document.body.classList.toggle('os-held', (!!on || own) && !!d); return on || null;
    }
    function drawPreview(pt, d) {
      if (O.gTab) { pt = null; d = null; } // (Ground: no tool on the map)
      const held = doorHand(pt, d);
      const v = view(); if (!v || !v.marks) return;
      if (!svg) { svg = el('svg', { class: 'os-preview' }); }
      if (svg.parentNode !== v.marks) v.marks.appendChild(svg);
      svg.replaceChildren(); if (sizeEl) sizeEl.hidden = true;
      const m = map();
      if (!m || !m.os || (ui.tool !== 'oldschool' && !pending.length)) return;
      const p0 = v.mapToPx(0, 0); const px = v.mapToPx(1, 0); const py = v.mapToPx(0, 1);
      const defs = el('defs'); svg.append(defs);
      const root = el('g', { transform: `matrix(${px.x - p0.x} ${px.y - p0.y} ${py.x - p0.x} ${py.y - p0.y} ${p0.x} ${p0.y})` });
      svg.append(root);
      const thin = (0.06 * g()).toFixed(4);
      // (Beta 3.68, Glinn: the light previews' lines were too thick) a hair: 1.5 pixels on the screen at any zoom
      const hair = Math.max(1e-4, 1.5 / ((Math.hypot(px.x - p0.x, px.y - p0.y) || 1) * ((v.cam && v.cam.s) || 1)));
      const fillNow = () => (fxNow() ? fxColor(fxNow()) : patternFor(defs, O.floor));
      if (ui.tool === 'oldschool' && O.tool === 'light') { // (Beta 3.51) the picked light: a ring, its reach, and where a drag would put it
        const sl = lightSel();
        if (sl) {
          const s2 = g(); const f = sl; const dd = sl.holder ? Fixtures.BY[sl.holder] : null; const GOLD = '#f0b44a';
          const drag = d && d.kind === 'oslight' && d.moved ? (wallLight(sl) ? Fixtures.at(m, d.pt, sl.holder) : { x: d.pt.x, y: d.pt.y, rotation: sl.rotation || 0 }) : null;
          const q = drag || { x: sl.x, y: sl.y, rotation: sl.rotation || 0 };
          if (drag && dd) root.append(el('rect', { x: q.x - (dd.w * s2) / 2, y: q.y - (dd.h * s2) / 2, width: dd.w * s2, height: dd.h * s2, fill: 'rgba(240,180,74,0.25)', stroke: GOLD, 'stroke-width': hair, transform: `rotate(${q.rotation} ${q.x} ${q.y})` }));
          root.append(el('circle', { class: 'os-lightsel', cx: q.x, cy: q.y, r: s2 * 0.32, fill: 'rgba(240,180,74,0.16)', stroke: GOLD, 'stroke-width': hair * 1.4 }),
            el('circle', { class: 'os-lightreach', cx: q.x, cy: q.y, r: (((f && f.dim) || 40) / 5) * s2, fill: 'none', stroke: (f && f.color) || GOLD, 'stroke-width': hair, 'stroke-dasharray': `${hair * 6} ${hair * 4}`, opacity: '0.7' }));
        }
      }
      const lit = (list) => { for (const it of list) { const e2 = it.shape === 'brush' && !Oldschool.canWhole(it) ? shapeEl(it, '#f0b44a', { class: 'os-lit', opacity: '0.45' }) : shapeEl(it, 'rgba(240,180,74,0.22)', { class: 'os-lit', stroke: '#f0b44a', 'stroke-width': thin * 1.6 }); if (e2) root.append(e2); } };
      const look = (it) => (it.kind === 'live' ? fxColor(it.fx) : it.kind === 'texcut' ? 'rgba(240,180,74,0.12)' : it.kind === 'cut' ? 'rgba(10,10,12,0.85)' : it.kind === 'ground' ? groundColor(it.preset) : it.kind === 'line' || it.kind === 'pillar' || (it.kind === 'stairs' && !it.tile) ? 'rgba(140,135,128,0.95)' : patternFor(defs, it.tile));
      for (const it of pending) { const e2 = it.rim ? shapeEl(it, 'none', { stroke: GOLD, 'stroke-width': hair * 1.3 }) : shapeEl(it, look(it), { opacity: '0.95' }); if (e2) root.append(e2); }
      for (const q of pulses) { const c2 = el('circle', { class: 'os-pulse', cx: q.x, cy: q.y, r: g() * 0.9, fill: q.color }); c2.style.animationDelay = `-${Math.min(PULSE_MS, Date.now() - q.at)}ms`; root.append(c2); } // (YH26: it goes on where it was when the preview is drawn again)
      if (ui.tool === 'oldschool' && sunHint) hintSun(root, m); // (YH14)
      // the one being drawn
      if (ui.tool !== 'oldschool') return;
      // XA3 (Glinn, 26 Nov 2026): a drawn map can be 300 × 300 squares. A faint frame shows how far this drawing may
      // still reach: far out while the drawing is small, and exactly 300 × 300 once it is that large. Your screen only
      { const fr = reach(m); if (fr) {
        const dash = `${(hair * 8).toFixed(4)} ${(hair * 6).toFixed(4)}`;
        // (5 Dec 2026, Glinn: "laggy when zoomed in") only the parts of the frame that are on the screen. The dashes are
        // 1.5 pixels at any zoom, and the browser laid out tens of thousands of them along an outline that lies almost
        // entirely off the screen, on every move of the mouse: 6 frames a second at zoom 8, 10 at zoom 4
        const vr = v.root.getBoundingClientRect(); const cs = [v.toMap(vr.left, vr.top), v.toMap(vr.right, vr.top), v.toMap(vr.right, vr.bottom), v.toMap(vr.left, vr.bottom)];
        const pad = hair * 20; const bx0 = Math.min(...cs.map((q) => q.x)) - pad; const bx1 = Math.max(...cs.map((q) => q.x)) + pad; const by0 = Math.min(...cs.map((q) => q.y)) - pad; const by1 = Math.max(...cs.map((q) => q.y)) + pad;
        const seg = (ax, ay, bx, by) => { // (the part of a side that lies within the screen's box)
          const x0 = Math.max(Math.min(ax, bx), bx0); const x1 = Math.min(Math.max(ax, bx), bx1); const y0 = Math.max(Math.min(ay, by), by0); const y1 = Math.min(Math.max(ay, by), by1);
          return x0 <= x1 && y0 <= y1 ? `M${x0.toFixed(3)} ${y0.toFixed(3)}L${x1.toFixed(3)} ${y1.toFixed(3)}` : '';
        };
        const dd = seg(fr.x, fr.y, fr.x + fr.w, fr.y) + seg(fr.x + fr.w, fr.y, fr.x + fr.w, fr.y + fr.h) + seg(fr.x, fr.y + fr.h, fr.x + fr.w, fr.y + fr.h) + seg(fr.x, fr.y, fr.x, fr.y + fr.h);
        root.append(el('path', { class: 'os-reach', d: dd, 'data-frame': `${fr.x} ${fr.y} ${fr.w} ${fr.h}`, fill: 'none', stroke: 'rgba(244,232,206,0.42)', 'stroke-width': (hair * 1.2).toFixed(4), 'stroke-dasharray': dash, 'pointer-events': 'none' }));
        const word = el('text', { class: 'os-reach-word', x: fr.x + hair * 7, y: fr.y + hair * 15, 'font-size': (hair * 8.5).toFixed(4), fill: 'rgba(244,232,206,0.55)', 'pointer-events': 'none' });
        word.textContent = `${Oldschool.MAX_SQUARES} × ${Oldschool.MAX_SQUARES} squares`;
        root.append(word);
      } }
      if (showAll && O.tool === 'bucket' && !O.gTab) for (const r of allRooms()) root.append(el('polygon', { class: 'os-room', points: r.pts.map((q) => q.join(',')).join(' '), fill: patternFor(defs, floorFor(r)), 'fill-opacity': '0.8', stroke: GOLD, 'stroke-width': hair * 1.6 })); // (over the button: what it fills)
      if (dipNow()) { // (26 Dec 2026) the pipette: the floor or the painted patch a click takes, nothing of the tool in hand
        const it = pt && dipAt(pt); const line = it && (it.shape === 'path' || it.shape === 'brush');
        const e2 = it && shapeEl(it, line ? '#f0b44a' : 'rgba(240,180,74,0.22)', line ? { class: 'os-dipat', opacity: '0.45' } : { class: 'os-dipat', stroke: '#f0b44a', 'stroke-width': thin * 1.6 }); if (e2) root.append(e2);
        pt = null;
      }
      // Beta 3.24: the grid line is hidden, so the squares show around the pointer (fading out), and what a click or a
      // drag would make shows before it is made: its corner, the corridor's width, the brush, the floor that changes
      if (pt) {
        const G = grid(); const s = g(); const R = 3.5 * s; const cx = pt.x; const cy = pt.y;
        const rg = el('radialGradient', { id: 'os-fade-g' });
        rg.append(el('stop', { offset: '0', 'stop-color': '#fff', 'stop-opacity': '1' }), el('stop', { offset: '0.5', 'stop-color': '#fff', 'stop-opacity': '0.65' }), el('stop', { offset: '1', 'stop-color': '#fff', 'stop-opacity': '0' }));
        const mk = el('mask', { id: 'os-fade', maskUnits: 'userSpaceOnUse', x: cx - R, y: cy - R, width: 2 * R, height: 2 * R });
        mk.append(el('circle', { cx, cy, r: R, fill: 'url(#os-fade-g)' }));
        defs.append(rg, mk);
        let dp = '';
        const H = hexes();
        if (H) Geom.eachCell({ ...G, type: H.flat ? 'hex-flat' : 'hex-pointy', angle: 0 }, cx - R, cy - R, cx + R, cy + R, (q) => { for (let i = 0; i < 12; i += 2) dp += `${i ? 'L' : 'M'}${q.poly[i].toFixed(4)} ${q.poly[i + 1].toFixed(4)}`; dp += 'Z'; }); // (4.1)
        else for (let x = G.ox + Math.ceil((cx - R - G.ox) / s) * s; x <= cx + R; x += s) dp += `M${x.toFixed(4)} ${(cy - R).toFixed(4)}V${(cy + R).toFixed(4)}`;
        if (!H) for (let y = G.oy + Math.ceil((cy - R - G.oy) / s) * s; y <= cy + R; y += s) dp += `M${(cx - R).toFixed(4)} ${y.toFixed(4)}H${(cx + R).toFixed(4)}`;
        root.append(el('path', { d: dp, fill: 'none', stroke: 'rgba(244,232,206,0.6)', 'stroke-width': (thin * 0.55).toFixed(4), mask: 'url(#os-fade)' }));
        if (!d) {
          const t = O.tool; const ORANGE = '#f0b44a';
          const cross = (q, r = 0.22) => root.append(el('path', { d: `M${q.x - s * r} ${q.y}H${q.x + s * r}M${q.x} ${q.y - s * r}V${q.y + s * r}`, stroke: ORANGE, 'stroke-width': thin, 'stroke-linecap': 'round' }), el('circle', { cx: q.x, cy: q.y, r: s * 0.06, fill: ORANGE }));
          if (t === 'corridor') {
            const q = snapCorr(pt); const w = O.width * s;
            root.append(el('rect', { x: q.x - w / 2, y: q.y - w / 2, width: w, height: w, fill: patternFor(defs, O.floor), opacity: '0.6' }), el('rect', { x: q.x - w / 2, y: q.y - w / 2, width: w, height: w, fill: 'none', stroke: ORANGE, 'stroke-width': thin, 'stroke-dasharray': `${thin * 3} ${thin * 2}` }));
          } else if (t === 'brush' || (t === 'erase' && O.erase === 'brush') || (t === 'ground' && O.groundShape === 'brush') || (t === 'floor' && O.floorHow === 'paint')) {
            const r = (O.brush * s) / 2;
            const ers = (texNow() && (texShape() === 'erase' || altHeld)) || (!!fxNow() && O.fxShape === 'erase'); // (YH10)
            // (26 Dec 2026: with whole hexes those a click would fill)
            const cut = t === 'erase'; const dot = (cut || t === 'brush') && !fxNow() && !(ers && texNow()) && wholeNow('brush', cut) ? Oldschool.wholeShape({ kind: cut ? 'cut' : texNow() ? 'paint' : 'area', shape: 'brush', pts: [[pt.x, pt.y]], r, whole: true, edge: O.edge }, m) : null;
            if (dot && dot.rings) root.append(shapeEl(dot, cut ? 'rgba(10,10,12,0.55)' : fillNow(), { class: 'os-hexdot', opacity: cut ? '0.8' : '0.55' }));
            root.append(el('circle', { cx: pt.x, cy: pt.y, r, fill: dot && dot.rings ? 'none' : ers && texNow() ? 'rgba(240,180,74,0.12)' : t === 'erase' || ers ? 'rgba(10,10,12,0.55)' : t === 'ground' ? groundColor(O.ground) : fillNow(), opacity: t === 'brush' ? '0.55' : '0.8' }), el('circle', { cx: pt.x, cy: pt.y, r, fill: 'none', stroke: ORANGE, 'stroke-width': thin }));
          } else if (t === 'light') { // (Beta 3.49: where it would sit: its box on the wall's face, a ring where it shines)
            const dd = ctx.lightDef(); const q = lightSel() || Fixtures.under(m, pt) ? null : dd.group === 'holder' ? ctx.lightTurned(Fixtures.at(m, pt, dd.id)) : { x: pt.x, y: pt.y, rotation: 0 }; // (3.51: none while one is picked or under the pointer; 11 Dec 2026: turned as Ctrl + wheel turned it)
            if (q) {
              const col = (ctx.lightNext().color || '') || ORANGE;
              if (dd.group === 'holder') { const w = dd.w * s; const hh = dd.h * s; root.append(el('rect', { x: q.x - w / 2, y: q.y - hh / 2, width: w, height: hh, fill: 'rgba(240,180,74,0.25)', stroke: ORANGE, 'stroke-width': hair, transform: `rotate(${q.rotation} ${q.x} ${q.y})` })); }
              root.append(el('circle', { cx: q.x, cy: q.y, r: s * 0.45, fill: 'none', stroke: col, 'stroke-width': hair, 'stroke-dasharray': `${hair * 6} ${hair * 4}`, opacity: q.free && dd.wall != null ? '0.4' : '1' }));
            }
          } else if (t === 'wall') {
            const q = O.poly && O.poly.line ? wallTo(lastOf(O.poly), pt, shiftOn) : !altHeld && (pickNow() || cornerAt(pt) || pickAt(pt)) ? null : snapCorner(pt); if (q) root.append(el('circle', { cx: q.x, cy: q.y, r: (O.line.w * s) / 2, fill: 'rgba(140,135,128,0.8)' })); if (q) cross(q);
          } else if (t === 'floor') {
            const a = Oldschool.shownFloor(m, pt.x, pt.y);
            if (a && O.floorMode !== 'edge' && O.fillWhat !== 'edge' && O.fillWhat !== 'level') { const e2 = shapeEl(a, fillNow(), { opacity: '0.6' }); if (e2) root.append(e2); }
            if (a && a.shape !== 'path' && a.shape !== 'brush') { const e3 = shapeEl(a, 'none', { stroke: ORANGE, 'stroke-width': thin * 1.4, 'stroke-dasharray': `${thin * 3} ${thin * 2}` }); if (e3) root.append(e3); }
          } else if (t === 'bucket') {
            const R = roomsNow(); const r = R && R.at(pt.x, pt.y); if (r) root.append(el('polygon', { class: 'os-room', points: r.pts.map((q) => q.join(',')).join(' '), fill: fillNow(), 'fill-opacity': '0.8', stroke: GOLD, 'stroke-width': hair * 1.6, 'stroke-linejoin': 'round' }));
          } else if ((['room', 'round', 'shape', 'stairs', 'ground'].includes(t) && !(t === 'stairs' && !altHeld && (pickNow() || pickAt(pt)))) || (t === 'erase' && O.erase !== 'brush')) cross(snapCorner(pt));
        }
      }
      drawPicks(root, defs, pt, d, hair); // (1 Jan 2027: the dots, the picked thing and its handles)
      // (26 Dec 2026) Texture → Erase, or Alt with its other shapes: the patch a click would take
      if (pt && !d && texNow() && (texShape() === 'erase' || altHeld) && O.tool !== 'shape') lit(texUnder(pt));
      let cur = null;
      if (d && d.kind === 'osbox') cur = { kind: d.ground ? 'ground' : d.cut ? 'cut' : 'area', shape: d.shape, pts: ((q) => [[q.a.x, q.a.y], [q.b.x, q.b.y]])(boxOf(d)), tile: O.floor, preset: d.ground };
      else if (d && d.kind === 'ospath') cur = { kind: d.cut ? 'cut' : 'area', shape: 'path', pts: d.pts, r: (O.width * g()) / 2, tile: O.floor };
      else if (d && d.kind === 'osbrush') cur = { kind: d.ground ? 'ground' : d.cut ? 'cut' : 'area', shape: 'brush', pts: strokeOf(d), r: d.r, tile: O.floor, preset: d.ground };
      if (cur && (d.kind === 'osbox' || (d.kind === 'osbrush' && !d.paint)) && !fxNow() && !d.ground && !(d.cut && texNow()) && wholeNow(cur.shape, d.cut)) cur = { ...cur, whole: true, ...(texNow() ? { kind: 'paint' } : { edge: O.edge }) };
      if (cur && fxNow() && (cur.kind === 'area' || cur.kind === 'cut')) cur = { ...cur, kind: 'live', fx: cur.kind === 'cut' ? 'none' : fxNow() };
      if (cur && cur.kind === 'cut' && texNow()) { // (YH10: Texture → Erase: nothing dark; the patches that would go in orange)
        lit(clickOf(d) ? texUnder(clickOf(d)) : texHits(cur));
        cur = { ...cur, kind: 'texcut' };
      }
      if (d && d.kind === 'osline' && !d.chain) cur = { kind: 'line', pts: [[d.a.x, d.a.y], [d.b.x, d.b.y]], w: O.line.w * g() };
      else if (d && d.kind === 'osstairs') cur = { kind: 'stairs', pts: [[d.a.x, d.a.y], [d.b.x, d.b.y]], tile: O.floor };
      else if (d && d.kind === 'oszap') { // (YH12) Alt with a Structure tool: the box, and in orange what would go
        const x0 = Math.min(d.a.x, d.b.x); const y0 = Math.min(d.a.y, d.b.y); const w = Math.abs(d.b.x - d.a.x); const hh = Math.abs(d.b.y - d.a.y);
        if (w >= g() / 3 || hh >= g() / 3) root.append(el('rect', { x: x0, y: y0, width: w, height: hh, fill: 'rgba(240,180,74,0.08)', stroke: '#f0b44a', 'stroke-width': thin, 'stroke-dasharray': `${thin * 3} ${thin * 2}` }));
        for (const x of zapHits(d)) {
          if (x.door) root.append(el('line', { x1: x.door.x1, y1: x.door.y1, x2: x.door.x2, y2: x.door.y2, stroke: '#f0b44a', 'stroke-width': g() * 0.24, 'stroke-linecap': 'round', opacity: '0.8' }));
          else if (x.fx) root.append(el('circle', { cx: x.fx.x, cy: x.fx.y, r: g() * 0.4, fill: 'rgba(240,180,74,0.3)', stroke: '#f0b44a', 'stroke-width': thin }));
          else { const e2 = x.item.kind === 'line' ? shapeEl(x.item, '#f0b44a', { opacity: '0.8' }) : shapeEl(x.item, 'rgba(240,180,74,0.35)', { stroke: '#f0b44a', 'stroke-width': thin }); if (e2) root.append(e2); }
        }
      } else if (d && d.kind === 'osdoor') { const q = d.went ? slideDoor(d, d.b) : held || doorFor(d.a, d.b); if (held) root.append(doorGlow(d.went && q && q.ok ? q : held, true)); if (q) root.append(el('line', { x1: q.x1, y1: q.y1, x2: q.x2, y2: q.y2, stroke: (d.went ? q.ok : held || q.wall || doorOnWall(q)) ? '#f0b44a' : 'rgba(160,160,160,0.6)', 'stroke-width': g() * 0.18, 'stroke-linecap': 'round', ...(d.went ? { class: 'os-doormove' } : {}) })); }
      if (cur && cur.whole && cur.shape === 'brush') cur = Oldschool.wholeShape(cur, m); // (its hexes, or with walls round it the stroke)
      if (cur && (cur.kind === 'line' || cur.shape === 'path' || cur.shape === 'brush')) {
        // (Beta 3.28) a stroke shows at its real width while dragging, with an orange rim (it used to vanish)
        const w = cur.kind === 'line' ? cur.w : cur.r * 2;
        const rim = shapeEl(cur, '#f0b44a', { opacity: '0.95', 'stroke-width': w + thin * 2.4 }); if (rim) root.append(rim);
        const body = shapeEl(cur, look(cur), { opacity: cur.kind === 'cut' ? '0.85' : '0.95' }); if (body) root.append(body);
      } else if (cur) { const e2 = shapeEl(cur, look(cur), { opacity: cur.kind === 'cut' ? '0.7' : '0.9', stroke: '#f0b44a', 'stroke-width': thin, 'stroke-dasharray': `${thin * 3} ${thin * 2}` }); if (e2) root.append(e2); }
      if (d && d.kind === 'osstairs') { // YH28 (audit 12 Dec 2026): the steps and an arrow toward the top, by the rule pointerUp uses
        const s = g(); const dx = d.b.x - d.a.x; const dy = d.b.y - d.a.y;
        const dir = stairDir(d);
        const H = hexes(); const bx = Math.abs(dx) < 1e-4 ? d.a.x + (H && H.flat ? H.row : s) : d.b.x; const by = Math.abs(dy) < 1e-4 ? d.a.y + (H && !H.flat ? H.row : s) : d.b.y;
        const x0 = Math.min(d.a.x, bx); const x1 = Math.max(d.a.x, bx); const y0 = Math.min(d.a.y, by); const y1 = Math.max(d.a.y, by);
        const along = dir % 2 === 0; const L = along ? x1 - x0 : y1 - y0; const n = Math.max(3, Math.round(L / (s * 0.34)));
        const steps = el('g', { stroke: '#f0b44a', 'stroke-width': thin, opacity: '0.8' });
        for (let i = 1; i < n; i++) { const t2 = i / n; steps.append(along ? el('line', { x1: x0 + L * t2, y1: y0, x2: x0 + L * t2, y2: y1 }) : el('line', { x1: x0, y1: y0 + L * t2, x2: x1, y2: y0 + L * t2 })); }
        const cx = (x0 + x1) / 2; const cy = (y0 + y1) / 2; const ux = [1, 0, -1, 0][dir]; const uy = [0, 1, 0, -1][dir];
        const half = L * 0.32; const hd = Math.min(s * 0.3, L * 0.25); const tx = cx + ux * half; const ty = cy + uy * half;
        const arrow = el('path', { class: 'os-stairs-arrow', 'data-dir': dir, d: `M${cx - ux * half} ${cy - uy * half}L${tx} ${ty}M${tx - ux * hd - uy * hd} ${ty - uy * hd + ux * hd}L${tx} ${ty}L${tx - ux * hd + uy * hd} ${ty - uy * hd - ux * hd}`, fill: 'none', stroke: '#f0b44a', 'stroke-width': thin * 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
        root.append(steps, arrow);
      }
      const side = O.poly && (d && d.chain ? d.b : pt ? (O.poly.line ? wallTo(lastOf(O.poly), pt, shiftOn) : snapCorner(pt)) : null); // (where the running side ends)
      if (O.poly && O.poly.line) { // (26 Dec 2026) the walls clicked so far and the running stretch, as wide as they will be
        const closes = !!side && atFirst(O.poly, side); const [fx, fy] = O.poly.pts[0];
        const it = { kind: 'line', pts: side ? [...O.poly.pts, closes ? [fx, fy] : [side.x, side.y]] : O.poly.pts, w: O.line.w * g() };
        root.append(shapeEl(it, '#f0b44a', { opacity: '0.95', 'stroke-width': it.w + thin * 2.4 }), shapeEl(it, look(it), { opacity: '0.95' }));
        root.append(el('circle', { cx: fx, cy: fy, r: g() * (closes ? 0.24 : 0.15), fill: '#f0b44a' }));
        if (closes) root.append(el('circle', { class: 'os-close-ring', cx: fx, cy: fy, r: g() * 0.4, fill: 'none', stroke: '#f0b44a', 'stroke-width': thin }));
      } else if (O.poly) {
        // (YH15: within reach of the first corner, as the click tests it, the line snaps to it and the corner grows: the
        // next click closes the shape)
        const [f0x, f0y] = O.poly.pts[0]; const q0 = pt ? snapCorner(pt) : null;
        const closes = !!q0 && O.poly.pts.length >= 3 && Math.hypot(q0.x - f0x, q0.y - f0y) < g() * 0.3;
        const pts = [...O.poly.pts]; if (q0) pts.push(closes ? [f0x, f0y] : [q0.x, q0.y]);
        if (O.poly.cut && texNow() && pts.length >= 3) lit(texHits({ shape: 'poly', pts })); // (26 Dec 2026: what would go, as with Box)
        if (pts.length >= 3) root.append(el('polygon', { points: pts.map((q) => q.join(',')).join(' '), fill: fxNow() ? fxColor(O.poly.cut ? 'none' : fxNow()) : O.poly.cut && texNow() ? 'rgba(240,180,74,0.12)' : O.poly.cut ? 'rgba(10,10,12,0.7)' : patternFor(defs, O.floor), opacity: '0.85' }));
        root.append(el('polyline', { points: pts.map((q) => q.join(',')).join(' '), fill: 'none', stroke: '#f0b44a', 'stroke-width': thin }));
        const [fx, fy] = O.poly.pts[0];
        root.append(el('circle', { cx: fx, cy: fy, r: g() * (closes ? 0.24 : 0.15), fill: '#f0b44a' }));
        if (closes) root.append(el('circle', { class: 'os-close-ring', cx: fx, cy: fy, r: g() * 0.4, fill: 'none', stroke: '#f0b44a', 'stroke-width': thin }));
      }
      sizeChip(v, sizeOf(d, side), (d && d.pt) || pt);
      // the piece a click would stamp
      if (pt && !d && O.tool === 'piece' && typeof OldschoolPieces === 'object') {
        const P = pieceAt(pt);
        for (const it of P.items) { const e2 = shapeEl(it, look(it), { opacity: '0.7' }); if (e2) root.append(e2); }
        for (const dd of P.doors) root.append(shapeEl({ kind: 'door', ...dd }, null, { opacity: '0.9' }));
        root.append(el('rect', { x: P.x0, y: P.y0, width: P.w * g(), height: P.h * g(), fill: 'none', stroke: '#f0b44a', 'stroke-width': thin, 'stroke-dasharray': `${thin * 3} ${thin * 2}` }));
      }
      // where a click would go (pillars and doors)
      if (held && !d) root.append(doorGlow(held, false));
      if (pt && (!d || (d.kind === 'osdoor' && !held && !d.went && !doorFor(d.a, d.b))) && (O.tool === 'pillar' || O.tool === 'door' || O.tool === 'window')) {
        let d0 = null;
        if (O.tool === 'pillar') { if (!altHeld && (pickNow() || pickAt(pt))) { /* (one there, or one picked: a click places none) */ } else { const q = pillarAt(pt); root.append(shapeEl({ kind: 'pillar', pts: [[q.x, q.y]], r: O.pillar.r * g(), round: O.pillar.round }, 'rgba(240,180,74,0.5)')); } }
        else if ((d0 = wallAt(pt))) { // (Beta 3.40: on a wall off the grid)
          const q = besideDoor(d0, pt);
          root.append(el('line', { x1: q.x1, y1: q.y1, x2: q.x2, y2: q.y2, stroke: q.full ? 'rgba(160,160,160,0.6)' : '#f0b44a', 'stroke-width': g() * 0.18, 'stroke-linecap': 'round' }));
        } else {
          const q = gridDoor(pt); const ok = doorOnWall(q); // (YH20: grey away from walls)
          root.append(el('line', { x1: q.x1, y1: q.y1, x2: q.x2, y2: q.y2, stroke: ok ? '#f0b44a' : 'rgba(160,160,160,0.6)', 'stroke-width': g() * 0.18, 'stroke-linecap': 'round' }));
        }
      }
    }
    // 26 Dec 2026 (Glinn's list): the size beside the pointer while something is dragged, in cells: across × down as it lies
    // on the screen; a wall and the running side of a Shape: how long. On your screen only (the preview is)
    let sizeEl = null; let shiftOn = false;
    const cellNo = (n) => (O.snap === 'free' ? n.toFixed(1) : String(round(n, 1)));
    function sizeOf(d, side) {
      if (d && (d.kind === 'osbox' || d.kind === 'osstairs')) {
        const { a, b } = d.kind === 'osbox' || O.snap === 'free' ? boxOf(d) : d;
        return boxText(a, b, d.kind === 'osstairs');
      }
      if (d && d.kind === 'ospick') return pickSize(d); // (1 Jan 2027)
      const from = d && d.kind === 'osline' ? d.a : side ? lastOf(O.poly) : null; const to = d && d.kind === 'osline' ? d.b : side; if (!from || !to) return '';
      return lenText(from, to);
    }
    const cellSize = () => { const s = g(); const H = hexes(); return [H && H.flat ? H.row : s, H && !H.flat ? H.row : s]; }; // (a cell: a hex wide, a row high)
    function boxText(a, b, whole) { // (whole: at least one cell each way, as stairs are made: pointerUp)
      const [ux, uy] = cellSize(); let w = Math.abs(b.x - a.x) / ux; let hh = Math.abs(b.y - a.y) / uy; if (w < 1e-3 && hh < 1e-3) return ''; // (a click)
      if (whole) { w = w < 1e-3 ? 1 : w; hh = hh < 1e-3 ? 1 : hh; }
      const v = view(); const o = v.mapToPx(0, 0); const x = v.mapToPx(1, 0); if (Math.abs(x.y - o.y) > Math.abs(x.x - o.x)) [w, hh] = [hh, w]; // (the map lies a quarter turned)
      return `${cellNo(w)} × ${cellNo(hh)}`;
    }
    function lenText(from, to) {
      const s = g(); const [ux, uy] = cellSize(); const dx = Math.abs(to.x - from.x); const dy = Math.abs(to.y - from.y); const L = Math.hypot(dx, dy); if (L < s * 0.05) return '';
      return cellNo(dx < 1e-3 ? dy / uy : dy < 1e-3 ? dx / ux : L / s); // (across the hexes' rows it counts rows, as a box does)
    }
    function sizeChip(v, text, at) {
      if (!text || !at) return;
      if (!sizeEl) sizeEl = h('div', { class: 'os-size' }); if (sizeEl.parentNode !== v.marks) v.marks.append(sizeEl);
      const p = v.mapToPx(at.x, at.y); sizeEl.textContent = text; sizeEl.hidden = false; sizeEl.style.left = `${p.x}px`; sizeEl.style.top = `${p.y}px`;
      // (right of the pointer and under it; near the window's edge on its other side)
      sizeEl.classList.remove('left', 'up'); const r = sizeEl.getBoundingClientRect(); const R = v.root.getBoundingClientRect(); sizeEl.classList.toggle('left', r.right > R.right - 4); sizeEl.classList.toggle('up', r.bottom > R.bottom - 4);
    }
    let lastPt = null; let lastD = null;
    let altHeld = false; const alt = (e) => { const now = !!e.altKey; if (now === altHeld) return; altHeld = now; if (lastPt && !lastD && ui.tool === 'oldschool' && (texNow() || O.tool === 'door' || O.tool === 'window' || PICKS[O.tool])) drawPreview(lastPt); }; // (26 Dec 2026: Alt pressed over a texture lights up what a click would take)
    for (const ev of ['keydown', 'keyup']) window.addEventListener(ev, alt, true);
    // Speed 1 (WA4): is the hand still at it? A mouse button held anywhere (a shape, the sun dial, a slider), a
    // half-drawn shape, or the pointer moved over the map with Draw in hand a moment ago
    let btnHeld = false; let movedAt = 0; let warmed = false; let lastCamp; let restT = 0;
    window.addEventListener('pointerdown', () => { btnHeld = true; }, true);
    for (const ev of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(ev, () => { btnHeld = false; }, true);
    let stirAt = 0; for (const ev of ['pointermove', 'wheel', 'keydown']) window.addEventListener(ev, () => { stirAt = Date.now(); }, { capture: true, passive: true }); // (Glinn 25 Dec 2026: anything done anywhere, for laterRun)
    function hover(e, pt) { lastPt = pt; shiftOn = !!(e && e.shiftKey); altHeld = !!(e && e.altKey); if (ui.tool === 'oldschool') { movedAt = Date.now(); drawPreview(pt); } } // (Beta 3.24: every tool shows where it would draw)
    function leave() { lastPt = null; if (ui.tool === 'oldschool') drawPreview(); }
    // the view moved or zoomed: the preview follows
    function redraw() { if (svg && (ui.tool === 'oldschool' || pending.length)) drawPreview(lastPt, lastD); }
    // XA3: the frame a drawing may still reach to. What counts is what mapstate.js counts (osSpan): floors, grounds,
    // walls, pillars and stairs with their width; not Erase, not effects. Worked out once per state of the drawing
    let reachOf = null; let reachIs = null;
    function reach(m) {
      if (!m || !m.os) return null;
      if (reachOf === m.os.items) return reachIs;
      reachOf = m.os.items; reachIs = null;
      let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
      for (const it of m.os.items) {
        if (!it || it.kind === 'cut' || it.kind === 'live' || !it.pts) continue;
        const pad = it.kind === 'line' ? (it.w || 0) / 2 : it.kind === 'pillar' ? (it.r || 0) : it.shape === 'path' || it.shape === 'brush' ? (it.r || 0) : 0;
        for (const [x, y] of it.pts) { if (x - pad < x0) x0 = x - pad; if (y - pad < y0) y0 = y - pad; if (x + pad > x1) x1 = x + pad; if (y + pad > y1) y1 = y + pad; }
      }
      if (x1 < x0) return null; // (nothing drawn yet: no frame)
      const M = Oldschool.MAX_SQUARES * g();
      // (a drawing from before the maximum may be larger than it: then the frame is what it covers now)
      const lo = (a, b) => Math.min(a, b - M); const span = (a, b) => Math.max(b - a, 2 * M - (b - a));
      reachIs = { x: lo(x0, x1), y: lo(y0, y1), w: span(x0, x1), h: span(y0, y1) };
      return reachIs;
    }

    // ---------- Beta 3.32: how far the picture is, in a pill at the top (the one of the prepared animations: the maid runs
    // along). Only when it takes a while: on a quick machine it never shows.
    const pill = (() => {
      let el = null; let maid = null; let text = null; let tryBtn = null; let showT = 0; let hideT = 0; let k = 0; let on = false;
      const build = () => {
        maid = h('img', { class: 'anim-maid', src: 'maid-run.webp', alt: '' });
        text = h('span', { class: 'anim-text' });
        tryBtn = h('button', { class: 'btn small', hidden: true, onclick: () => retry() }, 'Try again'); // (YH3: the picture failed: the pill stays and offers this)
        el = h('div', { class: 'anim-pill os-pill', role: 'status', 'aria-live': 'polite', hidden: true }, h('span', { class: 'anim-track' }, h('span', { class: 'anim-fill' }), maid), text, tryBtn);
        document.body.appendChild(el);
      };
      const paint = () => { el.style.setProperty('--k', k.toFixed(3)); text.textContent = `Painting the map ${Math.round(k * 100)} %`; };
      const show = () => {
        if (!el) build();
        clearTimeout(hideT); hideT = 0;
        const anim = document.querySelector('.anim-pill:not(.os-pill)');
        el.classList.toggle('below', !!(anim && !anim.hidden)); // (under the animations' pill, when that shows too)
        el.classList.remove('done', 'out', 'failed'); tryBtn.hidden = true; if (!maid.src.endsWith('maid-run.webp')) maid.src = 'maid-run.webp';
        paint(); el.hidden = false; on = true;
      };
      return {
        start() { k = 0; clearTimeout(showT); if (Oldschool.noPill) return; if (on || Oldschool.pillNow) show(); else showT = setTimeout(show, 700); }, // (pillNow: the self-test, without the wait)
        progress(v) { k = Math.max(k, v); if (on) paint(); },
        end(ok) {
          clearTimeout(showT); showT = 0;
          if (!ok && !Oldschool.noPill) { // (YH3: a failed picture is said where he looks, and can be tried again; the pill stays until then)
            show(); clearTimeout(hideT); hideT = 0;
            el.classList.add('failed'); maid.src = 'maid-worried.webp'; text.textContent = 'The map could not be painted'; tryBtn.hidden = false;
            return;
          }
          if (!on) return;
          el.classList.remove('failed'); tryBtn.hidden = true;
          k = 1; paint();
          if (ok) { el.classList.add('done'); maid.src = 'maid.webp'; text.textContent = 'Map painted ✓'; }
          clearTimeout(hideT);
          hideT = setTimeout(() => { el.classList.add('out'); hideT = setTimeout(() => { el.hidden = true; on = false; el.classList.remove('out', 'done'); }, 500); }, ok ? 900 : 0);
        },
        // (Glinn, 26 Nov 2026: "very often stuck at 94 %") no picture is being made right now and the next one waits
        // for the hand to rest: the pill goes without a tick, and comes back when that picture takes a while
        rest() {
          clearTimeout(showT); showT = 0;
          if (!on) return;
          clearTimeout(hideT);
          hideT = setTimeout(() => { el.classList.add('out'); hideT = setTimeout(() => { el.hidden = true; on = false; el.classList.remove('out', 'done'); }, 500); }, 400);
        },
        get shown() { return on; },
      };
    })();

    // ---------- making the picture ----------
    let baking = false; let again = false; let timer = 0; let status = 'idle'; let lastErr = null;
    let bakingFor = null; let bakingOn = null; let staleNow = false; let failed = null; let dueAt = 0; let shownFrom = 0;
    const count = { started: 0, sent: 0, dropped: 0, again: 0, refused: 0 }; // (for the self-test; refused: things not added because the map would be too large)
    // Speed 1 (WA4): the picture is made 0.3 s after the last change, but not while the hand is still at it: making it
    // holds the screen for a moment, and that came exactly while the next room was being drawn. A held button or a
    // half-drawn shape puts it off for up to 20 s, a pointer moving over the map for up to 4 s. What was drawn stays on
    // screen as its outline meanwhile.
    function arm() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = 0;
        const waited = Date.now() - dueAt;
        const busy = btnHeld || O.poly ? waited < 20000 : ui.tool === 'oldschool' && Date.now() - movedAt < 250 && waited < 4000;
        if (busy) arm(); else { dueAt = 0; bake(); }
      }, 320);
    }
    // ---------- the picture of a map that is not open (Glinn 25 Dec 2026) ----------
    // A map left before its picture was done kept the old one, on the TV too, until it was opened again; and a drawn map on
    // the table that has none stayed empty. They are painted now, one at a time, when the hand rests and the open map owes
    // nothing: it always goes first, and one of these is given up for it and made again later. No pill and no word for them.
    const later = new Map(); let laterT = 0; let laterAt = 0; let laterCamp = null; let openWas = null; let liveWas = null; const laterFailed = new Set();
    function leaving(m) {
      const s = S(); const camp = s && s.campaign ? s.campaign.id : null;
      if (camp !== laterCamp) { laterCamp = camp; later.clear(); laterFailed.clear(); openWas = null; liveWas = null; if (baking && !(m && m.id === bakingOn)) staleNow = true; }
      if (!camp) return;
      const id = m ? m.id : null;
      if (openWas && openWas.id !== id && openWas.os) { // a drawn map was left
        if (chaptersHave(openWas.id)) later.set(openWas.id, 'left');
        clearTimeout(timer); timer = 0; dueAt = 0; again = false;
        if (baking && bakingOn === openWas.id) { status = 'idle'; pill.rest(); } // (its picture goes on being made)
      }
      openWas = m ? { id, os: !!m.os } : null;
      const live = (s.table && s.table.liveMapId) || null;
      if (live !== liveWas) { // the table shows another map: is it, or a floor of its stack, a drawn one without its picture?
        liveWas = live; const all = (s.campaign.chapters || []).flatMap((c) => c.maps || []); const on = all.find((x) => x.id === live);
        for (const x of on ? all : []) if (x.drawn && (x === on || (on.floor && x.floor && x.floor.stack === on.floor.stack && (!x.bgPath || x.missing))) && !later.has(x.id)) later.set(x.id, 'table');
      }
      if (id) later.delete(id);
      if (later.size) laterArm();
    }
    const chaptersHave = (id) => (S().campaign.chapters || []).some((c) => (c.maps || []).some((x) => x.id === id));
    function laterArm() { if (!laterT) { if (!laterAt) laterAt = Date.now(); laterT = setTimeout(() => { laterT = 0; laterRun().catch((err) => console.error(err)); }, 1200); } }
    const openOwes = () => baking || !!timer || !!dueAt;
    async function laterRun() {
      if (!later.size) { laterAt = 0; return; }
      if (openOwes() || btnHeld || O.poly || (Date.now() - stirAt < 700 && Date.now() - laterAt < 6000)) { laterArm(); return; }
      laterAt = 0;
      if (!libRev) await loadLib();
      const [id, why] = later.entries().next().value; const camp = laterCamp;
      const x = await ts.app('os.map', { mapId: id });
      if (x && x.os.items.some(unknownTile)) await loadLib();
      if (camp !== laterCamp || !later.has(id)) { if (later.size) laterArm(); return; } // (opened meanwhile, or another campaign)
      if (openOwes()) { laterArm(); return; }
      later.delete(id);
      if (x && (why === 'left' || x.owes)) {
        const want = Oldschool.aside(() => { sharpnessOf(x); x.sharpness = Oldschool.sharpNow(); return Oldschool.hash(forBake(x), lib); });
        const has = x.bg && !x.bg.missing && !x.bg.rotation ? x.bg.os : (Oldschool.bounds(x.os) ? null : want);
        if (has !== want && !laterFailed.has(want)) await bake(x);
      }
      if (later.size) laterArm();
    }
    const unknownTile = (it) => (it.tile && !Oldschool.tileInfo(it.tile, []) && !lib.some((x) => (it.tile.rel && x.rel === it.tile.rel) || (it.tile.path && x.path === it.tile.path))) || (typeof it.mat === 'string' && it.mat.startsWith('own:') && !ownOf(it.mat));
    function update() {
      const m = map();
      leaving(m);
      if (O.pick && !(m && m.os && m.os.items.some((x) => x.id === O.pick))) letGo(true); // (1 Jan 2027: the picked wall is gone: erased, undone, or another map)
      { const k = m && m.os ? `${m.id}|${m.osRev}|${m.os.items.length}` : ''; if (k !== dotsOf) { dotsOf = k; if (ui.tool === 'oldschool' && PICKS[O.tool]) redraw(); } } // (and the dots stand on the corners as they are now)
      const bgKey = m && m.bg ? `${m.bg.path}|${m.bg.os}` : '';
      // (audit 25 Dec 2026: the outlines that wait for their picture belong to the map they were drawn on: they showed on the next one opened)
      // (Glinn 25 Dec 2026: and to the way it lay: they stayed where they were when the map was turned)
      const on = m ? `${m.id}${m.os && m.os.turn ? `|${m.os.turn.q},${m.os.turn.x},${m.os.turn.y}` : ''}` : null;
      if (on !== pendOn) { pendOn = on; lastPt = null; /* (a place on the other map) */ if (pending.length || pulses.length) { pending = []; pulses = []; drawPreview(); } }
      // (a new picture is there: what it was made from is in it; what was drawn after its making began stays as an outline)
      if (bgKey !== lastBg) { lastBg = bgKey; if (pending.length) { pending = pending.filter((x) => x.at > shownFrom); drawPreview(); } }
      // (Speed 3, WC1: no drawn map open for a while: what Draw keeps for speed is let go, and the window's unused pictures)
      if (!m || !m.os) {
        if (svg) svg.replaceChildren(); doorHand(null);
        if (failed && pill.shown && !baking) { failed = null; lastErr = null; pill.rest(); } // (YH3: another map is open: the failure note of the drawn one goes)
        if (!restT && warmed) restT = setTimeout(() => { restT = 0; const n = map(); if (baking || (n && n.os)) return; Oldschool.rest(); warmed = false; if (window.ts && window.ts.freeMemory) window.ts.freeMemory(); }, Oldschool.restAfter);
        return;
      }
      if (restT) { clearTimeout(restT); restT = 0; }
      if (ui.tool === 'oldschool' || pending.length) drawPreview(lastPt, lastD); // (27 Dec 2026: with the pointer: what lay under it went out with every change until the mouse moved)
      // a tile of the library not known yet (or its squares): the library is read again first
      // (audit 25 Dec 2026: and once before the first picture is asked for. The grid the GM gave one of the app's own floors stands in that
      // list too: without it the picture was made again at every start, with the floor's first grid, until Draw was opened)
      if (!libRev) { loadLib(); return; }
      gridKind(); // (4.1)
      if (m.os.items.some(unknownTile)) loadLib();
      // (Speed 2, WB8: the store of mixing masks, up to 96 MB, was never emptied: it is let go with the campaign)
      { const camp = S() && S().campaign ? S().campaign.id : null; if (camp !== lastCamp) { if (lastCamp !== undefined && !baking) Oldschool.forgetKept(); lastCamp = camp; } }
      // (Speed 2, WB6: a drawn map is open: the graphics programs are handed over now, in a quiet moment, not with the first picture)
      if (!warmed) { warmed = true; (window.requestIdleCallback || setTimeout)(() => { try { Oldschool.warm(); } catch (err) { console.error(err); } }, { timeout: 2000 }); }
      sharpnessOf(m);
      // (Speed 3, WC8: worked out only when the drawing, the grid, the library's tiles or the sharpness is another one)
      const sig = m.osRev ? `${m.id}|${m.osRev}|${m.grid.size},${m.grid.ox},${m.grid.oy},${m.grid.type},${m.grid.angle || 0}|${libRev}|${Oldschool.keySig()}|${holed(m) ? 1 : 0}` : null;
      const want = sig && sig === hashFor ? hashWas : Oldschool.hash(forBake(m), lib);
      hashFor = sig; hashWas = want;
      if (baking && bakingOn === m.id && want !== bakingFor) staleNow = true; // (Speed 1, WA5: the picture being made is for a drawing that is gone)
      // (bug hunt DR1, 30 Nov 2026: "nothing to paint", not "nothing in it". A drawing that holds only an erasure or
      // an effect has no picture and never will; it was asked for again with every state, three times a second)
      // (Glinn 25 Dec 2026: a picture that still lies turned is the one of before the turn: painted anew)
      const has = m.bg && !m.bg.missing && !m.bg.rotation ? m.bg.os : (Oldschool.bounds(m.os) ? null : want);
      if (has === want) {
        clearTimeout(timer); timer = 0; dueAt = 0; // (a timer set by an earlier change made a picture of an unchanged drawing)
        // (Glinn, 26 Nov 2026: stuck at 94 % with everything there. A state that came while the picture was being made
        // asked for it once more; when that picture then arrived, this line dropped the request and nobody put the
        // pill away. It stood at the last number it had been told, 94 %, until the next change of the drawing)
        if (!baking && pill.shown) pill.end(true);
        if (pending.length && !baking) { const n = pending.length; pending = pending.filter((x) => Date.now() - x.at < 500); if (pending.length !== n) drawPreview(); if (pending.length) { clearTimeout(owedT); owedT = setTimeout(update, 520); } } // (the picture is the drawing: no outline is owed, e.g. after Undo; 26 Dec 2026: one too young to tell is looked at again)
        if (status !== 'idle') { status = 'idle'; ctx.refreshPop(); }
        return;
      }
      if (want === failed) return; // (Speed 1, WA9: this very drawing could not be made into a picture: tried again when it changes, not on every state)
      if (baking && want === bakingFor) return; // (its picture is being made this very moment: nothing more to ask for)
      if (baking && bakingOn !== m.id) staleNow = true; // (the picture of a map that is not open makes way)
      if (!dueAt) dueAt = Date.now();
      arm();
    }
    function sharpnessOf(m) {
      sharpFromTv(m);
      // (Speed 1, WA2: the dots a square the picture has are kept while they are near enough)
      Oldschool.setHas(m.bg && m.bg.os && m.bg.scale > 0 && !m.bg.missing ? { P: Math.round((m.grid.size || 1) / m.bg.scale), sharpP: m.bg.sharp ? m.bg.sharp.P : 0 } : null);
    }
    // Beta 3.25: the sharp tiles get as many dots a square as the TV shows (a quarter more, for a closer look on this
    // screen): the square's size on the table × the TV's dots an inch
    function sharpFromTv(m) {
      const v = S() && S().view; if (!v || !v.ppi) return;
      const zoom = (m.view && m.view.zoom) || 1;
      Oldschool.setSharp((m.grid.size || 1) * zoom * v.ppi * (v.dpr || 1) * 1.25, m.bg && m.bg.sharp ? m.bg.sharp.P : 0); // (Speed 1, WA3: in steps, and what the picture has is kept while it is near enough)
    }
    function retry() { failed = null; lastErr = null; ctx.refreshPop(); bake(); } // (YH3: the same drawing once more)
    // x: a map that is not open (laterRun); none: the open one
    async function bake(x) {
      if (baking) { again = true; return; }
      const m = x || map(); if (!m || !m.os) return;
      const mapId = m.id; const open = () => !!(map() && map().id === mapId); // (the GM may open another map while it is made: then no word of it, and what waits on the screen is not its)
      baking = true; bakingOn = mapId; warmed = true; if (!x) { status = 'busy'; ctx.refreshPop(); }
      const camp = laterCamp; const sharpness = x ? x.sharpness : Oldschool.sharpNow(); // (the open map's changes with the map that is opened)
      const make = (have) => Oldschool.aside(() => Oldschool.bake(snap, lib, m.bg && m.bg.sharp, (v) => { if (open()) pill.progress(v * 0.97); }, { stale: () => staleNow, have }), sharpness); // (the last 3 %: handing it over and saving)
      const snap = structuredClone({ os: m.os, grid: m.grid, ...(holed(m) ? { hole: true } : {}) });
      const want = Oldschool.aside(() => Oldschool.hash(snap, lib), sharpness);
      bakingFor = want; staleNow = false; const began = Date.now(); count.started++;
      if (!x) pill.start(); let ok = false; let sent = false;
      try {
        // (Speed 1, WA8) tiles of an earlier state of this drawing that are still on the disk (the last undo steps' are kept there)
        let have = null; try { have = new Set(await ts.app('os.tiles', { mapId })); } catch { have = null; }
        let r = await make(have);
        // (Speed 3, WC10: the graphics card failed and the picture came out flat: made once more before one is kept)
        if (r && r.flat && !staleNow) { count.again = (count.again || 0) + 1; r = await make(have); }
        if (!staleNow) { // (WA5: a picture of a drawing that is gone is not saved or shown)
          if (open()) shownFrom = began; sent = true; count.sent++;
          const data = r.blob ? new Uint8Array(await r.blob.arrayBuffer()) : null;
          // (Beta 3.25) the sharp tiles: new ones with their picture, kept ones by their key alone
          const sharp = r.sharp ? { P: r.sharp.P, ts: r.sharp.ts, tiles: await Promise.all(r.sharp.tiles.map(async (t) => ({ c: t.c, r: t.r, h: t.h, jpg: !!(t.blob && t.jpg), data: t.blob ? new Uint8Array(await t.blob.arrayBuffer()) : null }))) } : null;
          const live = r.live ? new Uint8Array(await r.live.arrayBuffer()) : null; // (Beta 3.42: where its living tiles lie)
          const kept = await ts.cmd('os.baked', { mapId, rev: m.osRev || 0, hash: want, empty: !!r.empty, data, sharp, live, ids: [...snap.os.items.map((x) => x.id), ...snap.os.doors.map((x) => x.id)], x: r.x, y: r.y, scale: r.scale, nw: r.nw, nh: r.nh, walls: r.walls });
          if (kept && kept.stale) { sent = false; count.dropped++; if (!open()) staleNow = true; else if (map().osRev !== m.osRev) again = true; } // (the drawing changed on its way there: made again, now or when the change arrives here)
          if (kept && kept.ok === false && kept.error) { sent = false; throw new Error(kept.error); } // (audit 25 Dec 2026: it could not be saved, a full disk say: the pill said Map painted, the outlines went, and it was painted again with every state)
        }
        ok = true; if (open()) { lastErr = null; failed = null; }
      } catch (err) {
        if (err && err.stale) { ok = true; count.dropped++; } // (given up for the next one)
        else { console.error(err); laterFailed.add(want); if (open()) { lastErr = String(err && err.message || err); failed = want; } }
      }
      if (!again && open()) pill.end(ok); // (another change waits: the pill goes on with it)
      baking = false; bakingFor = null; bakingOn = null; status = 'idle';
      if (staleNow && !open() && camp === laterCamp && laterCamp && chaptersHave(mapId)) later.set(mapId, 'left'); // (it made way for the open map: made again later)
      // (Speed 9, WI6: an outline goes when the picture that holds its shape was sent. It went by age: a shape drawn
      // while a picture was being made vanished until the next one.)
      if (sent && open()) pending = pending.filter((x) => x.at > began);
      drawPreview(lastPt, lastD);
      ctx.refreshPop();
      if (again) { again = false; update(); if (!timer && !baking) pill.end(ok || !open()); else if (!baking) pill.rest(); } // (nothing left to make after all; or the next one waits for the hand to rest)
      else if (!sent && ok && open()) update(); // (26 Dec 2026: a picture given up after Undo: the undone shape's outline stayed on the map)
      if (later.size) laterArm();
    }

    // ---------- tiles: the squares a tile spans, set once ----------
    async function pickTile(it) {
      if (!it) return;
      if (!it.builtin && !it.squares) { const r = await adjustGrid(it, { first: true }); if (!r) return; Object.assign(it, r); }
      const hadFx = !!O.fx; // (Beta 3.43: a tile picked puts the effect down; the panel shows heights and edges again)
      O.floor = { rel: it.rel, ...(it.rel ? {} : { path: it.path }) }; O.fx = null; rememberTile(O.floor); save();
      { const p = pickNow(); if (p && p.kind === 'stairs') changePick({ tile: O.floor }); } // (1 Jan 2027: the picked stairs get it)
      if (hadFx) ctx.openPop('oldschool'); else ctx.refreshPop();
      drawPreview();
    }
    // Beta 3.24: a tile's grid (any floor: right-click it → Adjust grid; your own the first time it is used). Like the
    // map's Grid: how many squares across, and the lines shifted onto its joints (drag them, or the sliders).
    // Resolves { squares, off } or null.
    function adjustGrid(it, { first = false } = {}) {
      return new Promise((resolve) => {
        const info = Oldschool.tileInfo(it.builtin ? { rel: it.rel } : { rel: it.rel, path: it.path }, lib) || {};
        let n = it.squares || info.squares || 4; let off = [...(it.off || info.off || [0, 0])]; let done = false;
        const S = 360;
        const cv = h('canvas', { class: 'os-tilegrid', width: S * 2, height: S * 2, 'aria-label': 'The tile with its grid: drag the lines onto its joints' });
        const img = new Image();
        const out = h('b', {});
        const sx = h('input', { type: 'range', min: 0, max: 1, step: 0.005, 'aria-label': 'Shift sideways' }); const ox = h('output');
        const sy = h('input', { type: 'range', min: 0, max: 1, step: 0.005, 'aria-label': 'Shift up / down' }); const oy = h('output');
        const paint = () => {
          const g2 = cv.getContext('2d'); const W = S * 2;
          g2.clearRect(0, 0, W, W);
          if (img.naturalWidth) g2.drawImage(img, 0, 0, W, W);
          const cell = W / n;
          const lines = (stroke, w) => {
            g2.strokeStyle = stroke; g2.lineWidth = w; g2.beginPath();
            for (let i = -1; i <= n + 1; i++) {
              const x = Math.round((off[0] + i) * cell) + 0.5; const y = Math.round((off[1] + i) * cell) + 0.5;
              if (x >= 0 && x <= W) { g2.moveTo(x, 0); g2.lineTo(x, W); }
              if (y >= 0 && y <= W) { g2.moveTo(0, y); g2.lineTo(W, y); }
            }
            g2.stroke();
          };
          lines('rgba(0,0,0,0.55)', 5); lines('rgba(240,180,74,0.95)', 2.2);
          out.textContent = `${n} × ${n} squares`;
          sx.value = off[0]; sy.value = off[1];
          ox.textContent = `${Math.round(off[0] * 100)}%`; oy.textContent = `${Math.round(off[1] * 100)}%`;
        };
        img.onload = () => {
          if (first && !it.squares) {
            try { const gd = typeof GridDetect === 'object' ? GridDetect.fromImage(img, img.naturalWidth, img.naturalHeight) : null; if (gd && gd.cell) n = clamp(Math.round((img.naturalWidth / gd.cell) * 2) / 2, 1, 30); } catch { /* */ }
            try { off = Oldschool.findJoints(img, n); } catch { /* */ }
          }
          paint();
        };
        img.src = it.url || UI.pathToUrl(it.path);
        const step = (dv) => { n = clamp(n + dv, 1, 30); paint(); };
        sx.addEventListener('input', () => { off[0] = Number(sx.value); paint(); });
        sy.addEventListener('input', () => { off[1] = Number(sy.value); paint(); });
        for (const [r, o] of [[sx, ox], [sy, oy]]) UI.rangeKit(r, o, { fmt: (v) => `${Math.round(v * 100)}%` }); // (YS9: the number typed, as every slider)
        // drag on the tile: the lines follow the pointer
        let drag = null;
        cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, off: [...off] }; });
        cv.addEventListener('pointermove', (e) => {
          if (!drag) return;
          const r = cv.getBoundingClientRect(); const cell = r.width / n;
          off = [0, 1].map((i) => ((((drag.off[i] + ((i ? e.clientY - drag.y : e.clientX - drag.x) / cell)) % 1) + 1) % 1));
          paint();
        });
        cv.addEventListener('pointerup', () => { drag = null; });
        const find = () => { if (img.naturalWidth) { off = Oldschool.findJoints(img, n); paint(); } };
        const save = async () => {
          done = true;
          await ts.library('tileSquares', it.builtin ? { rel: it.rel, squares: n, off } : { path: it.path, squares: n, off });
          libAt = 0; await loadLib(true);
          dlg.close(); ctx.refreshPop(); update();
          if (!first) toast(`${it.name}: its grid is set`, { ms: 1800 });
          resolve({ squares: n, off });
        };
        const reset = async () => {
          done = true;
          await ts.library('tileSquares', { rel: it.rel, squares: null });
          libAt = 0; await loadLib(true);
          dlg.close(); ctx.refreshPop(); update();
          resolve(null);
        };
        const ctl = (label, input, o) => h('label', { class: 'ctl ctl-slider' }, h('span', { class: 'ctl-label' }, label), input, o);
        const body = h('div', { class: 'stack os-squares' },
          cv,
          h('div', { class: 'row' }, h('span', { class: 'ctl-label' }, 'Squares across'), h('span', { class: 'grow' }),
            h('button', { class: 'btn', 'aria-label': 'Fewer squares', onclick: () => step(-0.5) }, iconEl('minus')), out,
            h('button', { class: 'btn', 'aria-label': 'More squares', onclick: () => step(0.5) }, iconEl('plus'))),
          ctl('Shift sideways', sx, ox), ctl('Shift up / down', sy, oy),
          h('div', { class: 'row' },
            h('button', { class: 'btn', 'data-tip': 'Tablescape looks for the joints', onclick: find }, iconEl('focus-2'), 'Find the joints'),
            it.builtin && it.adjusted ? h('button', { class: 'btn ghost', 'data-tip': 'As it came with Tablescape', onclick: reset }, iconEl('restore'), 'Reset') : null, // (YS27: one word)
            h('span', { class: 'grow' }),
            h('button', { class: 'btn primary', onclick: save }, first ? 'Use it' : 'Save')));
        const dlg = UI.dialog(`${it.name}: its grid`, body, { onClose: () => { if (!done) resolve(null); } });
      });
    }

    // ---------- the panel ----------
    // Beta 3.35 (Glinn's order): the tools; the choices of the tool picked (buttons first, each tool only what it uses);
    // its tiles (the last 8 used, List … for all of them); its sliders; at the bottom the map's own settings.
    const tileKey = (x) => (x ? x.rel || x.path : null);
    // the floor tiles: those of the app, then those of the library
    // (4.1, Glinn: "Hex floors first, then those without blocks; the square ones under More") on a map of hexes: the floors
    // of hexes, those without blocks and the GM's own; what has square blocks comes last (more). On squares the hexes do
    // (27 Dec 2026: a floor that has a version of hexes shows squares, also where it counts as one without blocks: Meadow)
    const fits = (f, hex) => (hex ? !!(f.hex || (f.plain && !Oldschool.twinOf(f, true))) : !f.hex);
    function floorList() {
      const hex = !!hexes(); const all = allFloors(); const app = all.filter((x) => x.builtin);
      const rank = (x) => (!fits(x, hex) ? 2 : hex && !x.hex ? 1 : 0);
      return [0, 1, 2].flatMap((n) => [...app.filter((x) => rank(x) === n).map((x) => ({ ...x, rank: n, more: n === 2 })), ...(n === 1 ? all.filter((x) => !x.builtin).map((x) => ({ ...x, rank: hex ? 1 : 0 })) : [])]);
    }
    const allFloors = () => [...Oldschool.FLOORS.map((f, i) => {
      const rel = Oldschool.relOf(f); const o = lib.find((x) => x.builtin && x.rel === rel);
      return { rel, name: f.label, url: Oldschool.tileInfo({ rel }).small, big: Oldschool.tileInfo({ rel }).url, builtin: true, squares: (o && o.squares) || f.squares, off: (o && o.off) || f.off || [0, 0], adjusted: !!(o && o.adjusted), nr: i + 1, ...(f.hex ? { hex: f.hex } : {}), ...(f.plain ? { plain: true } : {}) };
    }), ...lib.filter((x) => !x.builtin)];
    // the last five used, one row (25 Nov 2026; it was eight in two rows): a pick among them keeps their places; one
    // from the list takes the oldest one's place
    // XA5 (Glinn, 26 Nov 2026): the row shows the four used last and a "+" that opens all of them (it was five and a
    // wide button "List …" under them)
    const TILE_ROW = 4;
    const moreTile = (cls, label, tip, open) => h('button', { class: `tile os-plus ${cls}`, 'aria-label': label, 'data-tip': tip, onclick: open }, iconEl('plus'));
    const secLabel = (text) => h('div', { class: 'ctl-label os-sec' }, text); // (the panel's headings: larger, to be read at a glance)
    // (4.1) the map is one of hexes now, or of squares again: the tile in hand changes to its own version there, and the
    // row of tiles used last is the one of that kind of grid. 27 Dec 2026 (Glinn: square floors in the row on hexes): looked at
    // on every map opened, and the row kept from before is looked through as well. A floor of the other kind picked from
    // "+" → More on this map stays in hand
    let kindOf = '';
    function gridKind() {
      const m = map(); if (!m || !m.os) return; const hex = !!hexes(); if (kindOf === `${m.id}|${hex}`) return; kindOf = `${m.id}|${hex}`;
      const by = new Map(allFloors().map((x) => [tileKey(x), x]));
      const other = (ref) => { const f = by.get(tileKey(ref)); return Oldschool.twinOf(ref, hex) || (f && (!f.builtin || fits(f, hex)) ? ref : null); };
      const was = JSON.stringify([O.recentTiles, O.floor, !!O.onHex]); const row = O.recentTiles || []; const first = Oldschool.FLOORS.find((f) => !!f.hex === hex);
      const swap = !!O.onHex !== hex; const seen = new Set();
      O.recentTiles = ((swap && O.otherTiles) || row).map(other).filter((x) => x && !seen.has(tileKey(x)) && seen.add(tileKey(x))); if (swap) O.otherTiles = row; O.onHex = hex;
      O.floor = (O.floor && other(O.floor)) || { rel: Oldschool.relOf(first) };
      if (JSON.stringify([O.recentTiles, O.floor, !!O.onHex]) !== was) { save(); ctx.refreshPop(); }
    }
    function recentTiles() {
      const all = floorList(); const by = new Map(all.map((x) => [tileKey(x), x]));
      let keys = (O.recentTiles || []).map(tileKey).filter((k) => by.has(k) && (!by.get(k).more || k === tileKey(O.floor))); // (more: of the other kind of grid; only while it is in hand)
      if (O.floor && by.has(tileKey(O.floor)) && !keys.includes(tileKey(O.floor))) keys.unshift(tileKey(O.floor));
      for (const it of all) { if (keys.length >= TILE_ROW) break; if (!keys.includes(tileKey(it))) keys.push(tileKey(it)); }
      if (O.floor && keys.indexOf(tileKey(O.floor)) >= TILE_ROW) keys = [tileKey(O.floor), ...keys.filter((k) => k !== tileKey(O.floor))]; // (a row kept from when it was longer: the tile in hand stays in it)
      keys = keys.slice(0, TILE_ROW);
      if (JSON.stringify(keys) !== JSON.stringify((O.recentTiles || []).map(tileKey))) { O.recentTiles = keys.map((k) => { const it = by.get(k); return it.rel ? { rel: it.rel } : { path: it.path }; }); save(); }
      return keys.map((k) => by.get(k));
    }
    // YH15 (audit 12 Dec 2026): a tile (or wall) picked from "+" takes the place of the one used least lately; the
    // others stay where they are (it pushed them all one place right). O.usedAt: when each was picked last
    function used(k) { const u = { ...(O.usedAt || {}), [k]: Date.now() }; const keys = Object.keys(u); if (keys.length > 80) for (const x of keys.sort((a, b) => u[a] - u[b]).slice(0, keys.length - 80)) delete u[x]; O.usedAt = u; }
    const lruIn = (keys) => { let at = keys.length - 1; let best = Infinity; keys.forEach((k, i) => { const t = (O.usedAt || {})[k] || 0; if (t <= best) { best = t; at = i; } }); return at; };
    function rememberTile(ref) {
      const k = tileKey(ref); const list = O.recentTiles || []; used(`t:${k}`);
      const entry = ref.rel ? { rel: ref.rel } : { path: ref.path };
      if (!list.some((x) => tileKey(x) === k)) O.recentTiles = list.length < TILE_ROW ? [...list, entry] : list.map((x, i, all) => (i === lruIn(all.map((y) => `t:${tileKey(y)}`)) ? entry : x));
      save();
    }
    const gridMenu = (e, it) => { e.preventDefault(); e.stopPropagation(); if (it.hex) return; /* (4.1: its hexes are the grid's) */ UI.openMenu(e.clientX, e.clientY, [{ icon: 'grid-4x4', label: 'Adjust grid', action: () => adjustGrid(it.builtin ? { ...it, url: it.big } : it) }]); };
    // Beta 3.38: a tile's colour, for sorting the list by it: greys first (dark to light), then round the colour wheel.
    // Read from its small picture the first time it is asked for, and kept
    const tints = new Map(); let tintTimer = 0;
    try { for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem('osTileTints') || '{}'))) tints.set(k, v); } catch {}
    function tintOf(it) {
      const url = it.thumb || it.url; if (!url) return null;
      if (tints.has(url)) return tints.get(url);
      tints.set(url, null); // (asked for)
      const img = new Image();
      img.onload = () => {
        try {
          const N = 16; const cv = document.createElement('canvas'); cv.width = cv.height = N;
          const g2 = cv.getContext('2d', { willReadFrequently: true }); g2.drawImage(img, 0, 0, N, N);
          const d = g2.getImageData(0, 0, N, N).data; let r = 0; let gr = 0; let b = 0;
          for (let i = 0; i < d.length; i += 4) { r += d[i]; gr += d[i + 1]; b += d[i + 2]; }
          r /= N * N * 255; gr /= N * N * 255; b /= N * N * 255;
          const mx = Math.max(r, gr, b); const mn = Math.min(r, gr, b); const sat = mx ? (mx - mn) / mx : 0;
          let hue = 0;
          if (mx > mn) { hue = mx === r ? ((gr - b) / (mx - mn) + 6) % 6 : mx === gr ? (b - r) / (mx - mn) + 2 : (r - gr) / (mx - mn) + 4; hue /= 6; }
          tints.set(url, sat < 0.12 ? [0, 0, round(mx, 3)] : [1, Math.round(hue * 12) % 12, round(mx, 3)]);
          const keep = {}; for (const [k, v] of tints) if (v) keep[k] = v;
          try { localStorage.setItem('osTileTints', JSON.stringify(keep)); } catch {}
        } catch { tints.set(url, [2, 0, 0]); } // (a picture that cannot be read: at the end)
        clearTimeout(tintTimer); tintTimer = setTimeout(() => ctx.refreshPop(), 60);
      };
      img.onerror = () => { tints.set(url, [2, 0, 0]); };
      img.src = url;
      return null;
    }
    const byName = (a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true, sensitivity: 'base' });
    const TILE_SORTS = [
      { id: 'name', label: 'Name', tip: 'A to Z', cmp: byName },
      { id: 'colour', label: 'Colour', tip: 'Greys first, then round the colour wheel', cmp: (a, b) => { const x = tintOf(a) || [3, 0, 0]; const y = tintOf(b) || [3, 0, 0]; return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || byName(a, b); } },
      { id: 'newest', label: 'Newest', tip: 'The newest first: yours by the day they came, then the app\'s', cmp: (a, b) => (b._when || 0) - (a._when || 0) || byName(a, b) },
    ];
    // Tiles → List …: every tile (the app's in their folder, yours in theirs); click: draw with it
    // (YH23: Ground's "+" opens this list too, as its own panel: o.id, o.title, o.pick, o.on)
    const tileListDef = (o = {}) => ({
      id: o.id || 'ostiles', title: o.title || 'Floor tiles', icon: 'layout-grid', overPreview: true, // (YH27: says what it picks for)
      tips: [o.pick ? 'Click a tile: the ground takes it.' : 'Click a tile to draw with it.', 'Right-click a tile: Adjust grid (how many squares it spans, where its joints lie).'],
      build: () => {
        loadLib();
        // (_when: for Newest. Your own by their file's day; the app's after them, the ones that came last first)
        const items = () => floorList().filter((it) => !(o.pick && it.hex)).map((it) => ({ ...it, src: it, _rank: it.rank, _apart: it.more, path: it.builtin ? `tile:${it.rel}` : it.path, kind: 'image', thumb: it.builtin ? it.url : it.thumb || it.url, _when: it.builtin ? it.nr : it.mtime || 0, ...(it.builtin ? { _dirs: [it.more ? (it.hex ? 'Hexes' : 'More') : 'Tablescape'] } : {}) }));
        // (Speed 2, WB10: once for each state, not once for each tile of the list)
        let onMapFor = null; let onMapSet = new Set();
        const onMap = () => { const os = (map() && map().os) || null; if (os !== onMapFor) { onMapFor = os; onMapSet = new Set((os ? os.items : []).map((x) => tileKey(x.tile)).filter(Boolean)); } return onMapSet; };
        const recent = () => new Set((O.recentTiles || []).map(tileKey));
        return PickList.build({
          bind: c().bind, items, rootLabel: 'Tiles', memKey: 'ostiles', sorts: TILE_SORTS,
          pathOf: (it) => it._dirs || PickList.pathOf(it), shortName: (it) => it.name,
          shelves: [{ id: 'map', label: 'On this map', icon: 'map-2', has: (it) => onMap().has(tileKey(it.src)) }, { id: 'recent', label: 'Recent', icon: 'clock', has: (it) => recent().has(tileKey(it.src)) }],
          pick: (it) => (o.pick ? o.pick(it.src) : pickTile(it.src)),
          state: (it) => ({ on: o.on ? o.on(it.src) : tileKey(O.floor) === tileKey(it.src), tip: `${it.name}${it.squares && !it.hex ? ` (${it.squares} × ${it.squares} squares)` : ''}` }),
          menu: (e, it) => gridMenu(e, it.src),
          empty: 'No tiles yet.',
          foot: [c().btn('Add from PC', 'folder-plus', async () => { const r = await ts.library('import', { cat: 'tiles' }); if (r && r.ok) { libAt = 0; await loadLib(true); toast(`${r.items.length} tile${r.items.length === 1 ? '' : 's'} added`, { ms: 2000 }); } else if (r && r.error) toast(r.error, { kind: 'error' }); }, { kind: 'small', tip: 'Copy pictures from anywhere on this PC into Tiles' }),
            c().btn('Library …', 'books', () => ctx.openLibrary(), { kind: 'small ghost os-more', tip: 'The library\'s Tiles section' })],
        });
      },
    });
    // ---------- Beta 3.37: the menu made new (Glinn's sketch, with pictures) ----------
    // The tools are tabs on the panel's right edge. The panel shows a picture of what is about to be drawn, then the
    // picked tool's choices (height and edge as little drawings) and its tiles. The map's own settings open from a
    // button at the bottom.
    // Beta 3.38: Room's parts (Wall, Pillar, Stairs, Door, Window) come out in a second column, in blue, while Room or
    // one of them is picked. Heights stack: Lower and Higher step a level each, the middle shows it and puts it back.
    // How floors meet is picked from four looks (Blending); a small button opens the three sliders in a card.
    let sides = null; let flyOpen = null; // (the card beside the tabs: 'map' the map's settings, 'blend' the sliders)
    let lastTool = null; let lastSecond = null; // (the tool the panel was built for last, and which blue block stood open: what is new slides out from behind the panel)
    let partsEl = null; // (YH8: the second column of the last build, which slides back when another group is picked)
    let byEl = null; let lastBy = null; // (Erase's own column of the last build, and which of it was on)
    let shownFly = null; let flyEl = null; // (Beta 3.41: the card shown at the last build, so a new one slides out and a closed one slides back)
    const osNow = () => (map() && map().os) || null; // (the panel may be asked to refresh while another map comes up)
    const PARTS = ['wall', 'pillar', 'stairs', 'door', 'window', 'light'];
    const LEVEL_MAX = 3; // (what a map keeps: three down to three up)
    const LOOKS = [{ id: 'sharp', label: 'Sharp', mixW: 0, mixU: 0, mixT: 0 }, { id: 'soft', label: 'Soft', mixW: 1.5, mixU: 0, mixT: 0 }, { id: 'natural', label: 'Natural', mixW: 1.5, mixU: 0.5, mixT: 0.5 }, { id: 'tiled', label: 'Tiled', mixW: 1.5, mixU: 0.5, mixT: 1 }];
    const lookNow = () => { const L = LOOKS.find((l) => (l.mixW === 0 ? O.mixW === 0 : l.mixW === O.mixW && l.mixU === O.mixU && l.mixT === O.mixT)); return L ? L.id : ''; };
    const levelWord = (n) => (n ? `${Math.abs(n)} level${Math.abs(n) === 1 ? '' : 's'} ${n > 0 ? 'up' : 'down'}` : 'floor level');
    const around = () => sides;
    const cssUrl = (u) => `url("${String(u || '').replace(/["\\\n]/g, (ch) => encodeURIComponent(ch))}")`;
    const bgOf = (u, px) => (u ? `${cssUrl(u)} 0 0 / ${px}px ${px}px` : '#3a3a3a');
    // (9 Dec 2026) "own:" and the library's rel: one of the GM's own tiles (a drop's walls may be made of any tile)
    const ownOf = (id) => { const rel = String(id).slice(4); return lib.find((x) => x.rel === rel || x.path === rel) || null; };
    const matOf = (id) => (String(id).startsWith('own:') ? { id, label: (ownOf(id) || {}).name || 'Own tile', own: ownOf(id) } : Oldschool.DATA.tiles.find((x) => x.id === id) || Oldschool.DATA.tiles.find((x) => x.id === 'stone_wall'));
    const KIT_IDS = Oldschool.WALLKITS.map((x) => x.id); // (25 Nov 2026: the wall kits, after the three walls there were)
    const matUrl = (id) => { const t = matOf(id); if ('own' in t) return t.own ? t.own.thumb || t.own.url || '' : ''; return new URL(`tiles/${t.small}`, document.baseURI).href; };
    // (9 Dec 2026, Glinn: "use tile textures (floors) as walls/edges too. Why set limits") what a drop's walls may be made
    // of: the walls (not the see-through fences), every floor, the GM's own tiles; in the list's folders
    const FENCES = new Set(Oldschool.WALLKITS.filter((x) => x.fence).map((x) => x.id));
    // (11 Dec 2026, Glinn's fronts) and the sets of fronts: pictures of a building's whole front, one for each building
    const FRONT_IDS = Oldschool.DATA.tiles.filter((x) => x.kind === 'fronts').map((x) => x.id);
    const DROP_WALL_IDS = [...FRONT_IDS, 'stone_wall', 'dark_stone_wall', 'hedge', 'rock', 'cliff', ...KIT_IDS.filter((id) => !FENCES.has(id))];
    const dropIds = () => anyIds(DROP_WALL_IDS);
    const dropFolder = (id) => (String(id).startsWith('own:') ? 'Your tiles' : Oldschool.FLOORS.some((x) => x.id === id) ? 'Floors' : FRONT_IDS.includes(id) ? 'Buildings' : 'Walls');
    // (9 Dec 2026, "then Draw") the walls, rock, cliffs, wall lines and pillars too: their own first, then every floor and
    // the GM's own tiles
    const anyIds = (first) => [...first, ...Oldschool.FLOORS.map((x) => x.id), ...lib.filter((x) => !x.builtin && (x.rel || x.path)).map((x) => `own:${x.rel || x.path}`)];
    const FACE_LABEL = { building: 'Building', wall: 'Wall', cliff: 'Cliff', plain: 'Plain', slope: 'Slope' };
    // a drop's Edge: what its walls going down are (a picture of each). (10 Dec 2026) A rise's also Slope: a bank of its
    // own ground all round it, for hills
    function faceRow(get, set, rise) {
      return picks({ cls: 'os-faces', options: () => Oldschool.DROP_FACES.filter((f) => rise || f !== 'slope').map((f) => ({ value: f, label: FACE_LABEL[f], art: h('span', { class: 'os-art os-face' }, h('img', { src: new URL(`tiles/drop/${f}.webp`, document.baseURI).href, alt: '', draggable: false })) })), get, set });
    }
    const doorUrl = (n) => new URL(`doors/${n}.png`, document.baseURI).href;
    const tileNow = () => { const all = floorList(); const k = tileKey(O.floor); return all.find((x) => tileKey(x) === k) || all[0]; };
    const tileUrl = (it) => (it ? (it.builtin ? it.url : it.thumb || it.url) : '');
    // a little drawing of a floor's corner with its edge and height (the panel's picture, and the edge buttons)
    function floorArt({ edge, mat, tile, level = 0, shape = 'rect', ts = 22 }) {
      const band = h('i', { class: 'band' }); const fl = h('i', { class: 'fl' });
      if (edge === 'walls' || edge === 'rock' || edge === 'cliff') band.style.background = bgOf(matUrl(mat || Oldschool.DEFAULT_MAT[edge]), ts * 2.6);
      fl.style.background = bgOf(tile, ts * 2.6);
      return h('span', { class: `os-art e-${edge} l-${level < 0 ? 'lo' : level > 0 ? 'hi' : 'mid'} s-${shape}` }, band, fl);
    }
    const LEAF_ART = { wood: ['leaf_wood_middle', 'Wooden door'], metal: ['leaf_metal_middle', 'Iron door'], stone: ['leaf_stone_middle', 'Stone door'], portcullis: ['portcullis_middle', 'Portcullis'], wire: ['leaf_wire_middle', 'Wire gate'],
      clear: ['glass_clear_middle', 'Glass window'], leaded: ['glass_leaded_middle', 'Leaded window'], stained: ['glass_stained_middle', 'Stained glass'], shutter: ['shutter_wood_middle', 'Shutters'], bars: ['window_bars_middle', 'Window bars'] };
    // the picture at the top: what the picked tool is about to draw
    let lastPrevCard = null; // (YH31)
    function previewCard() {
      const { bind } = c();
      const card = h('div', { class: 'os-prev' });
      bind(() => {
        const t = O.tool; const tl = tileNow(); const tu = tileUrl(tl);
        const fx = fxNow();
        const sig = JSON.stringify([t, tileKey(O.floor), tu, O.edge, O.mats, O.ews, O.level, O.line, O.pillar, O.door, O.doorLeaf, O.thruLeaf, O.windowLeaf, O.fillEdge, O.bucketWalls, O.floorHow, fx, O.tint, O.waterTint, O.fxSoft, O.fxShape, O.tex, O.texShape, ctx.lightNext(), pickNow(), O.lightSel, (() => { const f = lightSel(); return f ? f.lit !== false : null; })()]);
        if (card.dataset.sig === sig) return; card.dataset.sig = sig;
        let art; let name; let sub;
        const ground = (cls, ...kids) => { const a = h('span', { class: `os-art a-${cls}` }, ...kids.filter(Boolean)); a.style.background = bgOf(tu, 78); return a; };
        if (fx) { // (Beta 3.43) an effect: drawn over the floors that are there
          const F = fxInfo(fx); const own = fxTint(fx);
          const wash = h('i', { class: 'fxwash' }); wash.style.background = own ? `${own}99` : F.color;
          art = ground('fx', wash, iconEl(F.icon));
          const how = { box: 'a box', round: 'round', shape: 'a shape', brush: 'brushed on', fill: 'poured over one height', erase: 'taken away' }[O.fxShape] || 'a box';
          name = O.fxShape === 'erase' ? `${F.label}: erase` : F.label; sub = `${how} · over any floor${fx === 'grass' && !own ? ' · the floor\'s colour' : ''}`;
        } else if (texNow()) { // (Beta 3.49)
          const how = { box: 'a box', round: 'round', shape: 'a shape', brush: 'brushed on', fill: 'on the whole floor clicked', erase: 'painted textures taken away' }[texShape()];
          art = ground('tile'); name = texShape() === 'erase' ? 'Texture: erase' : tl ? tl.name : 'Texture'; sub = texShape() === 'erase' ? how : `${how} · on the floor that is there`;
        } else if (AREA_TOOLS.includes(t)) {
          art = floorArt({ edge: O.edge, mat: O.mats[O.edge], tile: tu, level: O.level, shape: t === 'round' ? 'round' : t === 'brush' ? 'brush' : 'rect', ts: 30 });
          name = tl ? tl.name : 'Floor';
          const m = matOf(O.mats[O.edge] || Oldschool.DEFAULT_MAT[O.edge]).label.toLowerCase();
          const thick = O.edge === 'walls' ? ['thin ', '', 'thick '][Oldschool.edgeStep('walls', O.ews.walls) + 1] : '';
          sub = `${{ walls: `${thick}${m} walls`, rock: `in ${m}`, ledge: 'a ledge', cliff: 'a cliff', fade: 'fading out' }[O.edge]} · ${levelWord(O.level)}`;
        } else if (t === 'bucket') {
          art = floorArt({ edge: fillEdge(), mat: fillEdge() === 'walls' ? O.line.mat : O.mats[fillEdge()], tile: tu, level: O.level, shape: 'rect', ts: 30 });
          name = tl ? tl.name : 'Floor'; sub = `fills a room \u00b7 ${levelWord(O.level)}`;
        } else if (t === 'floor') {
          art = ground('tile'); name = tl ? tl.name : 'Tile'; sub = O.floorHow === 'paint' ? 'painted onto the floor' : 'on the whole floor';
        } else if (t === 'stairs') {
          const st = h('i', { class: 'st' }); st.style.background = `repeating-linear-gradient(90deg, rgba(0,0,0,0.55) 0 3px, rgba(0,0,0,0.3) 3px 9px, rgba(255,244,228,0.14) 9px 22px), ${bgOf(tu, 78)}`;
          art = ground('stairs', st); name = tl ? tl.name : 'Stairs'; sub = pickNow() ? 'picked · stairs' : 'stairs'; // (YH33: the name and what makes it differ; how to draw it is the hint's)
        } else if (t === 'wall') {
          const p = pickNow(); const room = p && p.kind === 'area'; const L = !p || room ? { ...O.line, ...(room ? { w: p.edge === 'walls' ? Oldschool.edgeW(p) : 0.5, h: 1, mat: p.mat } : {}) } : { mat: p.mat, h: p.h, w: p.w / g() };
          const w = h('i', { class: 'strip' }); w.style.background = bgOf(matUrl(L.mat), 84); w.style.height = `${L.w < 0.37 ? 10 : L.w > 0.75 ? 34 : 19}px`; if (L.h < 1) w.classList.add('low');
          art = ground('wall', w); name = room ? 'Room' : `${matOf(L.mat).label} wall`; sub = `${p ? 'picked · ' : ''}${L.w < 0.37 ? 'thin' : L.w > 0.75 ? 'thick' : 'normal'} · ${L.h < 1 ? 'low' : 'full height'}`;
          if (room) { const size = OP.isBox(p) ? boxText({ x: p.pts[0][0], y: p.pts[0][1] }, { x: p.pts[1][0], y: p.pts[1][1] }) : ''; const word = matOf(p.mat).label.toLowerCase(); sub = `picked · ${p.edge === 'rock' ? `in ${word}` : `${word} walls`}${size ? ` · ${size}` : ''}`; }
        } else if (t === 'pillar') {
          const p = pickNow(); const Q = p ? { r: p.r / g(), round: p.round, mat: p.mat } : { ...O.pillar, mat: O.line.mat };
          const d = Math.round(Math.min(50, 14 + Q.r * 2 * 12)); const b = h('i', { class: `blk${Q.round ? ' round' : ''}` }); b.style.background = bgOf(matUrl(Q.mat), 84); b.style.width = b.style.height = `${d}px`;
          art = ground('pillar', b); name = `${matOf(Q.mat).label} pillar`; sub = `${p ? 'picked · ' : ''}${Q.round ? 'round' : 'square'} · ${cellsOf(round(Q.r * 2, 2))}`;
        } else if (t === 'light') { // (Beta 3.49)
          const sl = lightSel(); const nx = ctx.lightNext();
          const dd = sl ? Fixtures.defOfLight(sl) : ctx.lightDef(); // (Beta 3.54: a holder's picture, or a flame's or a light's icon)
          const pic = h('i', { class: dd.thumb ? 'lt' : 'lt ic' }, dd.thumb ? null : iconEl(dd.icon));
          if (dd.thumb) pic.style.background = `${cssUrl(dd.thumb)} center / contain no-repeat`;
          art = ground('light', pic); name = dd.label;
          sub = sl ? `picked · ${sl.lit !== false ? 'lit' : 'unlit'}` : `${nx.lit === false ? 'unlit' : 'lit'} · ${dd.wall != null ? 'on a wall' : 'where you click'}`; // (Beta 3.51: the one picked)
        } else if (t === 'door' || t === 'window') {
          const secret = t === 'door' && O.door === 'secret'; const leaf = leafPick(t); const [img, label] = LEAF_ART[leaf] || LEAF_ART.wood;
          const wl = h('i', { class: `wl${secret ? ' whole' : ''}` }); wl.style.background = bgOf(matUrl('stone_wall'), 84);
          const lf = h('i', { class: `leaf${t === 'window' ? ' win' : ''}` }); lf.style.backgroundImage = cssUrl(doorUrl(img));
          art = ground('door', wl, secret ? null : lf); name = secret ? 'Secret door' : label; sub = secret ? 'the wall shows whole' : t === 'window' ? 'blocks walking, not sight' : O.door === 'thru' ? 'see-through, opens and shuts' : 'opens and shuts';
        } else { card.hidden = true; return; }
        card.hidden = false;
        let olds = [...card.children].filter((x) => !x.classList.contains('os-prev-old')); // (YH31: a short soft fade from the picture before, also from the card of the panel built before)
        if (!olds.length && lastPrevCard && lastPrevCard !== card && !lastPrevCard.isConnected && !lastPrevCard.hidden && lastPrevCard.dataset.sig !== card.dataset.sig) olds = [...lastPrevCard.children].filter((x) => !x.classList.contains('os-prev-old'));
        lastPrevCard = card;
        card.replaceChildren(art, h('div', { class: 'cap' }, h('b', {}, name), sub));
        if (olds.length) { const ghost = h('div', { class: 'os-prev-old' }, ...olds); card.append(ghost); setTimeout(() => ghost.remove(), 140); }
      });
      return card;
    }
    // (26 Dec 2026) the pipette stands on the picture's corner: no row of its own
    function dipCard(card) {
      if (!dipCan()) return card;
      const b = h('button', { class: 'icon-btn os-dip-btn', 'aria-label': 'Pick up a floor\'s look', 'data-tip': 'Pick up a floor\'s look (Shift Y)', onclick: () => setDip(!dip) }, iconEl('color-picker'));
      c().bind(() => { b.classList.toggle('on', dipNow()); b.setAttribute('aria-pressed', String(dip)); });
      return h('div', { class: 'os-prevbox' }, card, b);
    }
    // YH30 (audit 12 Dec 2026): door and window kinds as pictures of their leaves (the ones the preview card shows)
    function leafPicks(cls, list, get, set) {
      const art = (v) => { const a = h('span', { class: 'os-art os-leafart' }); a.style.backgroundImage = cssUrl(doorUrl((LEAF_ART[v] || LEAF_ART.wood)[0])); return a; };
      return picks({ cls: `os-leaves ${cls}`, options: () => list.map(([value, label]) => ({ value, label, art: art(value) })), get, set });
    }
    // a row of choices as little drawings
    function picks({ cls, options, get, set, sig }) {
      const { bind } = c();
      const row = h('div', { class: `os-picks ${cls || ''}`, role: 'radiogroup' });
      bind(() => {
        const s2 = sig ? sig() : '';
        if (row.dataset.sig !== s2 || !row.children.length) {
          row.dataset.sig = s2;
          row.replaceChildren(...options().map((o) => h('button', { class: 'os-pick', role: 'radio', dataset: { v: String(o.value) }, 'aria-label': o.label, onclick: () => set(o.value) }, o.art, h('span', {}, o.label))));
        }
        for (const b of row.children) { const on = b.dataset.v === String(get()); b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); }
      });
      return row;
    }
    const levelArt = (d) => { const NS = 'http://www.w3.org/2000/svg'; const sv = document.createElementNS(NS, 'svg'); sv.setAttribute('viewBox', '0 0 40 22'); sv.setAttribute('class', 'os-h'); const pa = document.createElementNS(NS, 'path'); pa.setAttribute('d', d); sv.append(pa); return sv; };
    // a slider with words at its ends; what it is set to shows while the pointer is on it
    function wordSlider({ name, lo, hi, min, max, step, get, set, fmt }) {
      const { bind } = c();
      const input = h('input', { type: 'range', min, max, step, 'aria-label': name });
      const out = h('output');
      const show = () => { out.textContent = fmt(Number(input.value)); };
      input.addEventListener('input', () => { show(); set(Number(input.value)); });
      bind(() => { const v = get(); if (v == null) return; if (document.activeElement !== input) input.value = v; show(); });
      return h('label', { class: 'ctl os-ws' }, h('span', { class: 'ctl-label' }, name), out, h('span', { class: 'os-ws-row' }, h('span', {}, lo), input, h('span', {}, hi)));
    }
    // a look of how floors meet, as a little picture: this tile running into another one
    function lookArt(id, a, b) {
      const MASK = { sharp: 'linear-gradient(90deg,#000 50%,transparent 50%)', soft: 'linear-gradient(90deg,#000 20%,transparent 80%)',
        natural: 'radial-gradient(circle at 22% 28%,#000 34%,transparent 52%),radial-gradient(circle at 36% 80%,#000 30%,transparent 48%),linear-gradient(90deg,#000 30%,transparent 64%)',
        tiled: 'linear-gradient(#000,#000) 0 0/62% 34% no-repeat,linear-gradient(#000,#000) 0 34%/38% 33% no-repeat,linear-gradient(#000,#000) 0 67%/72% 33% no-repeat' }[id];
      const under = h('i'); under.style.background = bgOf(b || a, 30); under.style.filter = 'brightness(0.42)'; // (the other floor, darker, so the line between them shows whatever the two tiles)
      const over = h('i'); over.style.background = bgOf(a, 30); over.style.webkitMaskImage = MASK; over.style.maskImage = MASK;
      return h('span', { class: 'os-art os-look' }, under, over);
    }
    // (9 Dec 2026) Draw → Ground. Its nine pictures say what lies around the drawing and far below a Drop painted on it
    // (Drop's Below with it, in one step): the drawing itself, dark, a tile, a picture, or a scene that moves. Under them the
    // picked one's own: the tile (the four used last, "+" all of them) and its size; the picture and its size; the
    // scene's slider (Traffic, Waves, Heat, Wind). (10 Dec 2026: how deep and the fog are on the Drop tile's card alone)
    const GROUND_PICKS = [['drawing', 'None'], ['tile', 'Tile'], ['picture', 'Picture'], ['streets', 'Streets'], ['sea', 'Sea'], ['lava', 'Lava'], ['clouds', 'Clouds'], ['dark', 'Dark'], ['void', 'Void']]; // (YH31: None first, Dark beside Void)
    const SCENES = ['streets', 'sea', 'lava', 'clouds', 'void'];
    const groundNow = () => {
      const m = map(); const gd = m && m.ground; const b = (m && m.live && m.live.drop && m.live.drop.below) || 'map';
      if (gd) return gd.kind === 'scene' ? gd.scene : gd.kind === 'picture' ? 'picture' : 'tile';
      return SCENES.includes(b) ? b : b === 'dark' ? 'dark' : 'drawing'; // (a map from before: Below alone said it)
    };
    const squareTile = (it) => { const t = it && it.hex ? Oldschool.twinOf(it, false) : null; return t ? floorList().find((x) => x.rel === t.rel) || it : it; };
    const libTile = (it) => (it && (it.path ? it : lib.find((x) => x.builtin && x.rel === it.rel))) || null;
    function groundPanel() {
      const { slider, bind } = c();
      const gd = () => map() && map().ground;
      const day = () => { const l = map() && map().light; return !(l && (Number(l.darkness) || 0) > 0.4); };
      const pickPic = () => ctx.pickGround('picture');
      const choose = (v) => {
        if (v === 'drawing' || v === 'dark') ctx.groundSet({ path: null, below: v === 'dark' ? 'dark' : 'map' });
        else if (SCENES.includes(v)) ctx.groundSet({ scene: v, below: 'ground' });
        else if (v === 'tile') { if (groundNow() !== 'tile') { const it = libTile(squareTile(tileNow())); if (it) ctx.setGround(it, 'tile', { below: 'ground' }); else ctx.pickGround('tile'); } }
        else if (v === 'picture' && groundNow() !== 'picture') pickPic();
      };
      const picOf = (v) => {
        const d = gd();
        if (v === 'tile') return d && d.kind === 'tile' && d.url && !d.missing ? d.url : tileUrl(squareTile(tileNow()));
        if (v === 'picture') return d && d.kind === 'picture' && d.url && !d.missing ? d.url : scenePic('ground');
        return scenePic(v === 'drawing' ? 'map' : v, day());
      };
      const grid = h('div', { class: 'wet-presets os-ground', role: 'radiogroup', 'aria-label': 'Ground' }, ...GROUND_PICKS.map(([v, label]) => h('button', { class: 'wet-preset', dataset: { v }, role: 'radio', 'aria-label': label, onclick: () => choose(v) }, h('img', { alt: '', draggable: 'false' }), h('span', {}, label))));
      // the tile: the four used last (Floor's), "+" for all of them
      const tileBox = h('div', { class: 'tiles os-floors os-gtiles' });
      // (YH23: "+" opens the same picture list as the Floor's; a pick is the ground's tile)
      const groundList = () => tileListDef({ id: 'osgtiles', title: 'Ground tiles', pick: (it) => { const x = libTile(it); if (x) ctx.setGround(x, 'tile', { below: 'ground' }); }, on: (it) => { const d = gd(); return !!d && d.kind === 'tile' && (d.rel || d.path) === (it.rel || it.path); } });
      const plus = moreTile('os-gtile-list', 'All tiles', 'All tiles: the app\'s and your own', () => ctx.togglePanel(groundList()));
      bind(() => plus.classList.toggle('on', !!ctx.panelOpen('osgtiles')));
      const paintTiles = () => {
        const list = recentTiles().map(squareTile).filter((x, i, all) => x && all.findIndex((y) => y && tileKey(y) === tileKey(x)) === i); const sig = list.map(tileKey).join('|'); // (26 Dec 2026: the ground is laid in squares: no floors of hexes)
        if (tileBox.dataset.sig !== sig) {
          tileBox.dataset.sig = sig;
          tileBox.replaceChildren(...list.map((it) => h('button', { class: 'tile', dataset: { v: it.rel || it.path }, 'data-tip': it.name, 'aria-label': it.name,
            onclick: () => { const x = libTile(it); if (x) ctx.setGround(x, 'tile', { below: 'ground' }); } }, h('img', { src: tileUrl(it), alt: '', draggable: false }), h('span', {}, it.name))), plus);
        }
        const d = gd(); const cur = d && d.kind === 'tile' ? d.rel || d.path : '';
        for (const b of tileBox.querySelectorAll('.tile[data-v]')) b.classList.toggle('on', b.dataset.v === cur);
      };
      bind(paintTiles);
      // the picture: its name, another one
      const picName = h('span', { class: 'ellipsis hint grow' });
      const picRow = h('div', { class: 'row os-gpic' }, picName, c().btn('Match grid', 'ruler-2', () => ctx.matchGround(), { kind: 'small os-gmatch', tip: 'Drag across the grid printed on the picture: it is moved and scaled onto the map\'s grid' }), c().btn('Another …', 'photo', pickPic, { kind: 'small', tip: 'Another picture from the Library' }));
      // a tile's or a picture's size: squares one repeat is across (a picture grows about the middle of the table)
      const gsz = () => { const G = map() && map().grid; return G && G.size > 0 ? G.size : 1; };
      const size = slider({ label: 'Size', min: -1, max: 7, step: 0.01, typed: false, get: () => (gd() && gd().kind !== 'scene' ? Math.log2(gd().w / gsz()) : null),
        set: (v, k) => {
          const d = gd(); if (!d || d.kind === 'scene') return; const w = 2 ** v * gsz();
          if (d.kind !== 'picture') { ctx.send(k, 'ground.update', { w: round(w, 4) }); return; }
          const tr = ctx.view().tableRectInMap(); const cx = tr.x + tr.w / 2; const cy = tr.y + tr.h / 2; const f = w / d.w;
          ctx.send(k, 'ground.update', { w: round(w, 4), x: round(cx - (cx - d.x) * f, 4), y: round(cy - (cy - d.y) * f, 4) });
        },
        fmt: (v) => `${round(2 ** v, 1)} squares` });
      // a scene's own slider
      const busy = slider({ label: 'Traffic', min: 0, max: 1, step: 0.05, get: () => (gd() && gd().kind === 'scene' ? gd().busy : null), set: (v, k) => ctx.send(k, 'ground.update', { busy: v }), fmt: (v) => `${Math.round(v * 100)} %` });
      const busyL = busy.querySelector('.ctl-label');
      const looks = sceneLooks(c(), gd, (k, set) => ctx.send(k, 'ground.update', set), (set) => cmd('ground.update', set)); // (10 Dec 2026: People, Time, Brightness, Night)
      let shape = null;
      bind(() => {
        const now = groundNow(); const d = gd();
        for (const b of grid.children) {
          const on = b.dataset.v === now; b.classList.toggle('on', on); b.setAttribute('aria-checked', on);
          const im = b.querySelector('img'); const src = picOf(b.dataset.v); if (im.getAttribute('src') !== src) im.setAttribute('src', src);
        }
        const nm = d && d.kind === 'picture' ? (d.missing ? 'file missing' : d.name || '') : ''; if (picName.textContent !== nm) picName.textContent = nm;
        const bl = SCENE_BUSY[now] || ''; if (bl && busyL.textContent !== bl) { busyL.textContent = bl; busy.querySelector('input').setAttribute('aria-label', bl); }
        const sig = [now === 'tile', now === 'picture', !!bl && !!d, now === 'tile' || now === 'picture', d && d.kind === 'scene' ? d.scene : ''].join();
        tileBox.hidden = now !== 'tile'; picRow.hidden = now !== 'picture'; busy.hidden = !bl || !d; size.hidden = !(d && (now === 'tile' || now === 'picture'));
        if (shape !== null && shape !== sig) ctx.openPop('oldschool'); // (rows more or less: the panel is fitted again)
        shape = sig;
      });
      return [secLabel('Ground'), grid, tileBox, picRow, size, busy, ...looks];
    }
    function buildPop(opts) {
      const { slider, toggle, seg, btn, sep, bind } = c();
      const again = !!(opts && opts.again);
      loadLib();
      const m = map();
      sides = null;
      if (!m || !m.os) return h('div', { class: 'stack' }, c().hint('Draw works on drawn maps: Add map → Drawn map.'));
      const upd = () => { save(); ctx.refreshPop(); };
      // Beta 3.49: two columns of tabs. The first has the four groups; the second the picked group's painting tools
      // (Terrain, Texture, Style) or its things (Structure). A tab's data-v: g-<group>, a tool's id, tx-<shape>, fxs-<shape>.
      const fx = fxNow(); const tex = texNow(); const group = groupNow();
      const go = () => { save(); ctx.openPop('oldschool'); drawPreview(); }; // (an open card stays while it still fits: Blending with a tool that blends, an effect's card with an effect)
      const tile = (v, label, icon, tip, run, extra = {}) => h('button', { class: 'tile', dataset: { v, ...extra }, 'data-tip': tip, 'aria-label': label, onclick: run }, iconEl(icon), h('span', {}, label));
      const groups = h('div', { class: 'os-tools os-tabs os-groups' }, ...GROUPS.map((G) => tile(`g-${G.id}`, G.label, G.icon, G.tip, () => { if (groupNow() === G.id) return; pickGroup(G.id); go(); }, { g: G.id })));
      const toolTab = (t) => tile(t.id, t.id === 'room' ? 'Box' : t.label, t.icon, t.tip, () => { settle(); O.gTab = false; O.tool = t.id; O.fx = null; O.tex = false; if (PARTS.includes(t.id)) O.lastPart = t.id; else O.lastTerrain = t.id; go(); });
      const second = group === 'ground' ? [] : group === 'terrain' ? TERRAIN.map((id) => toolTab(TOOLS.find((x) => x.id === id)))
        : group === 'structure' ? TOOLS.filter((t) => PARTS.includes(t.id)).map(toolTab)
          : group === 'texture' ? TEX_SHAPES.map((x) => tile(`tx-${x.id}`, x.label, x.icon, x.tip, () => { settle(); O.texShape = x.id; O.tool = shapeTool(x); O.floorHow = 'click'; go(); }))
            : FX_SHAPES.map((x) => tile(`fxs-${x.id}`, x.label, x.icon, x.tip, () => { settle(); O.fxShape = x.id; O.tool = shapeTool(x); go(); }));
      const parts = h('div', { class: `os-tools os-tabs os-tabs2 g-${group}`, hidden: !second.length }, ...second);
      const tools = groups;
      const toolKey = group === 'texture' ? `tx-${texShape()}` : group === 'style' ? `fxs-${FX_SHAPES.some((x) => x.id === O.fxShape) ? O.fxShape : 'box'}` : O.tool; // (what is marked in the second column)
      // the tabs come out from behind the panel when it opens, one after the other; a group's tools from behind the
      // groups when it is picked; a tab picked comes out a little further
      const hadParts = again && lastSecond === group;
      [...tools.children].forEach((b, i) => b.style.setProperty('--i', String(i)));
      [...parts.children].forEach((b, i) => b.style.setProperty('--i', String(i + (again ? 0 : 3))));
      if (!again) tools.classList.add('slide');
      if (!hadParts) parts.classList.add('slide');
      // YH8 (audit 12 Dec 2026): another group picked: its old tools slide back behind the groups, quickly, and the new ones follow
      let partsGone = null;
      if (again && !hadParts && partsEl && partsEl.children.length) { partsGone = partsEl; partsGone.classList.remove('slide'); partsGone.classList.add('out'); for (const b of partsGone.children) b.classList.remove('pick'); partsGone.inert = true; setTimeout(() => partsGone.remove(), 180); if (second.length) parts.classList.add('after-out'); }
      partsEl = parts;
      if (again && hadParts && lastTool !== toolKey) { const b = [...parts.children].find((x) => x.dataset.v === toolKey); if (b) b.classList.add('pick'); }
      lastTool = toolKey; lastSecond = group;
      bind(() => {
        for (const b of tools.children) { const open = b.dataset.g === group; b.classList.toggle('open', open); const G = GROUPS.find((x) => `g-${x.id}` === b.dataset.v); if (open) b.removeAttribute('data-tip'); else if (G) b.setAttribute('data-tip', G.tip); } // (YH31: no tip over the open group: it covered what was just changed)
        for (const b of parts.children) b.classList.toggle('on', b.dataset.v === toolKey);
      });
      // Erase picked: its four ways in a third column, out from behind the second, the first of them beside Erase
      const erasing = group === 'texture' ? texShape() === 'erase' : group === 'style' ? O.fxShape === 'erase' : group === 'terrain' && O.tool === 'erase';
      const by = erasing ? h('div', { class: `os-tools os-tabs os-tabs3 g-${group}`, role: 'group', 'aria-label': 'Erase with' }, ...ERASE_BY.map((x) => tile(`er-${x.id}`, x.label, x.icon, x.tip, () => { if (O.erase === x.id) return; settle(); O.erase = x.id; if (fx || tex) O.tool = eraseTool(); go(); }))) : null;
      const hadBy = again && hadParts && !!byEl; let byGone = null;
      if (by) {
        const on = ERASE_BY.some((x) => x.id === O.erase) ? O.erase : 'box';
        [...by.children].forEach((b, i) => { b.style.setProperty('--i', String(i)); b.classList.toggle('on', b.dataset.v === `er-${on}`); b.setAttribute('aria-pressed', String(b.dataset.v === `er-${on}`)); if (hadBy && lastBy !== on && b.dataset.v === `er-${on}`) b.classList.add('pick'); });
        if (!hadBy) by.classList.add('slide'); if (!hadParts) by.classList.add('after-parts'); // (after its Erase tab is out)
        lastBy = on;
        by._place = () => { // (lower than there is room for: as high as it takes)
          const er = parts.lastElementChild; const pop = by.parentNode; if (!er || !pop) return;
          by.style.top = `${Math.max(8, Math.min(parts.offsetTop + er.offsetTop, ctx.roomUnder ? ctx.roomUnder() - by.offsetHeight : Infinity))}px`;
        };
      }
      if (again && byEl && !(by && hadParts)) { byGone = byEl; byGone._place = null; byGone.classList.remove('slide', 'after-parts'); byGone.classList.add('out'); for (const b of byGone.children) b.classList.remove('pick'); byGone.inert = true; const gone = byGone; setTimeout(() => gone.remove(), 180); } // (Erase left: the old column slides back)
      byEl = by;
      const t = O.tool;
      const area = !fx && !tex && AREA_TOOLS.includes(t); // (an effect picked: its own few choices, see fxPanel)
      const fillWhat = tex && texShape() === 'fill' && ['edge', 'level'].includes(O.fillWhat) ? O.fillWhat : 'tile'; const refit = fillWhat !== 'tile'; // (YH6: Texture → Fill changes a floor's tile, its edge or its height)
      const choices = []; const after = [];
      const snap3 = () => seg({ options: [{ value: 'sq', label: hexes() ? 'Hexes' : 'Squares' }, { value: 'half', label: 'Half' }, { value: 'free', label: 'Free' }], get: () => O.snap, set: (v) => { O.snap = v; save(); } });
      const snapRow = (cut, row = snap3(), key = 'whole') => { // (26 Dec 2026) on hexes with the button beside it: sharp edges go round whole hexes
        if (!hexes()) return row;
        const b = h('button', { class: 'icon-btn os-whole', 'aria-label': 'Whole hexes', onclick: () => { if (b.getAttribute('aria-disabled') === 'true') return; O[key] = !O[key]; save(); ctx.refreshPop(); drawPreview(); } }, iconEl('hexagon'));
        bind(() => { const soft = !cut && O.mixW > 0; b.classList.toggle('on', !!O[key] && !soft); b.setAttribute('aria-pressed', String(!!O[key] && !soft)); b.setAttribute('aria-disabled', String(soft)); b.dataset.tip = soft ? 'Whole hexes: with Blending on Sharp' : 'Whole hexes at sharp edges'; });
        return h('div', { class: 'row os-snaprow' }, row, b);
      };
      const fillWhatSeg = () => seg({ options: [{ value: 'tile', label: 'Tile' }, { value: 'edge', label: 'Edge' }, { value: 'level', label: 'Height' }], get: () => fillWhat, set: (v) => { O.fillWhat = v; ctx.openPop('oldschool'); } }); // (YH6)
      const snap2 = () => seg({ options: [{ value: 'sq', label: hexes() ? 'Hexes' : 'Squares' }, { value: 'half', label: 'Half' }], get: () => (O.snap === 'half' ? 'half' : 'sq'), set: (v) => { O.snap = v; save(); } });
      const brush = () => wordSlider({ name: 'Brush', lo: 'small', hi: 'big', min: 0.5, max: 6, step: 0.5, get: () => O.brush, set: (v) => { O.brush = v; save(); }, fmt: (v) => cellsOf(v) });
      const brushRow = (cut) => snapRow(cut, brush(), 'wholeBrush'); // (its size, and the button beside it)
      const pct = (v) => (v ? `${Math.round(v * 100)} %` : 'none');
      const blendSliders = () => [
        wordSlider({ name: 'Mix width', lo: 'sharp', hi: 'soft', min: 0, max: 3, step: 0.5, get: () => O.mixW, set: (v) => { O.mixW = v; upd(); }, fmt: (v) => (v ? cellsOf(v) : 'off') }),
        wordSlider({ name: 'Uneven', lo: 'straight', hi: 'wild', min: 0, max: 1, step: 0.05, get: () => O.mixU, set: (v) => { O.mixU = v; upd(); }, fmt: pct }),
        wordSlider({ name: 'Tiled', lo: 'smooth', hi: 'stone by stone', min: 0, max: 1, step: 0.05, get: () => O.mixT, set: (v) => { O.mixT = v; upd(); }, fmt: pct })];
      // Blending: four looks to pick from; the small button opens the sliders (Beta 3.40: at any height: a floor blends
      // with the floors at its own height)
      let usesBlend = false;
      const blending = () => {
        usesBlend = true;
        const other = () => { const cur = tileKey(O.floor); const o2 = recentTiles().find((x) => tileKey(x) !== cur); return o2 ? tileUrl(o2) : ''; };
        const fine = h('button', { class: `icon-btn os-fine${flyOpen === 'blend' ? ' on' : ''}`, 'aria-label': 'Blending: fine-tune', 'data-tip': 'Fine-tune: width, uneven, tiled', onclick: () => { flyOpen = flyOpen === 'blend' ? null : 'blend'; ctx.openPop('oldschool'); } }, iconEl('adjustments-horizontal'));
        const row = picks({ cls: 'os-looks', sig: () => `${tileUrl(tileNow())}|${other()}`,
          options: () => LOOKS.map((l) => ({ value: l.id, label: l.label, art: lookArt(l.id, tileUrl(tileNow()), other()) })),
          get: lookNow, set: (v) => { const l = LOOKS.find((x) => x.id === v); O.mixW = l.mixW; if (l.mixW) { O.mixU = l.mixU; O.mixT = l.mixT; } upd(); } });
        const box = h('div', { class: 'stack os-blend' }, h('div', { class: 'os-hd' }, h('span', { class: 'ctl-label os-sec' }, 'Blending'), fine), row);
        return box;
      };
      // (1 Jan 2027) with a wall, a room, a pillar or stairs picked the same rows show and change that one; lineNow: its look, or what is drawn next
      const pk = pickNow(); const WIDTHS = [0.25, 0.5, 1];
      const lineNow = () => { const p = pickNow(); return !p ? O.line : { mat: p.mat, h: p.kind === 'line' && p.h < 1 ? 0.4 : 1, w: p.kind === 'line' ? WIDTHS.reduce((a, b) => (Math.abs(b * g() - p.w) < Math.abs(a * g() - p.w) ? b : a)) : O.line.w }; };
      const setLine = (k, v) => { if (!pickNow()) { O.line[k] = v; upd(); } else changePick({ [k]: k === 'w' ? v * g() : v }); };
      // (1 Jan 2027) a room's walls: the Wall tool's three; its rock: a slider over the thicknesses there are
      const edgeThick = (E, get, set) => {
        const L = Oldschool.EDGE_W[E]; const at = () => L.indexOf(Oldschool.edgeW({ edge: E, ew: get() }));
        const el1 = E === 'walls' ? seg({ options: ['Thin', 'Normal', 'Thick'].map((label, i) => ({ value: L[i], label })), get: () => L[at()], set: (v) => set(Number(v)) })
          : wordSlider({ name: 'Thickness', lo: 'thin', hi: 'thick', min: 0, max: L.length - 1, step: 1, get: at, set: (i) => set(L[i]), fmt: (i) => cellsOf(L[i]) });
        el1.classList.add('os-thick'); return el1;
      };
      const edgeRow = (key) => picks({ cls: 'os-edges', sig: () => `${tileKey(O.floor)}|${tileUrl(tileNow())}|${JSON.stringify(O.mats)}`,
        options: () => Oldschool.EDGES.map((e) => ({ value: e, label: EDGE_LABEL[e], art: floorArt({ edge: e, mat: O.mats[e], tile: tileUrl(tileNow()) }) })),
        get: () => O[key], set: (v) => { O[key] = v; save(); ctx.openPop('oldschool'); } });
      const edgeMatOf = (edge) => { const E = edge(); const el1 = h('div', { class: 'stack os-edgemat os-under-edge' }, secLabel('Made of'), matPicker(() => O.mats[E], (v) => { O.mats[E] = v; upd(); }, E === 'walls' ? anyIds(['stone_wall', 'dark_stone_wall', 'hedge', ...KIT_IDS]) : anyIds(['rock', 'cliff', 'stone_wall', 'dark_stone_wall', ...KIT_IDS]), E === 'walls' ? 'osmats' : 'osrockmats', dropFolder)); bind(() => { el1.hidden = edge() === 'ledge' || edge() === 'fade'; }); return el1; };
      const levelRow = () => { // (Beta 3.38) heights stack: Lower and Higher step one level, the middle shows the level and puts it back
          const step = (d) => { const n = Math.max(-LEVEL_MAX, Math.min(LEVEL_MAX, (O.level || 0) + d)); if (n === (O.level || 0)) return; O.level = n; upd(); };
          const lo = h('button', { class: 'os-pick', dataset: { v: 'lower' }, 'aria-label': 'Lower', 'data-tip': 'One level lower', onclick: () => step(-1) }, levelArt('M3 7H13V17H27V7H37'), h('span', {}, 'Lower'));
          const hi = h('button', { class: 'os-pick', dataset: { v: 'higher' }, 'aria-label': 'Higher', 'data-tip': 'One level higher', onclick: () => step(1) }, levelArt('M3 17H13V7H27V17H37'), h('span', {}, 'Higher'));
          const word = h('span'); const mid = h('button', { class: 'os-pick on os-level-now', dataset: { v: 'now' }, onclick: () => { if (O.level) { O.level = 0; upd(); } } });
          bind(() => {
            const n = O.level || 0; const y = round(12 - n * 2.8, 1);
            mid.replaceChildren(levelArt(n ? `M3 12H12V${y}H28V12H37` : 'M3 12H37'), word);
            word.textContent = n ? `${n > 0 ? '+' : '\u2212'}${Math.abs(n)}` : 'Floor';
            mid.dataset.level = String(n); mid.setAttribute('aria-label', n ? `${levelWord(n)}: back to floor level` : 'Floor level');
            if (n) mid.dataset.tip = 'Back to floor level'; else delete mid.dataset.tip;
            // (YH15: greyed with a reason: a disabled button showed no tip)
            for (const [b, end, tip] of [[lo, n <= -LEVEL_MAX, 'One level lower'], [hi, n >= LEVEL_MAX, 'One level higher']]) { b.setAttribute('aria-disabled', String(end)); b.dataset.tip = end ? 'Three levels is the most' : tip; }
          });
          return h('div', { class: 'os-picks os-level' }, lo, mid, hi);
      };
      const madeOf = () => [secLabel('Made of'), matPicker(() => lineNow().mat, (v) => setLine('mat', v), anyIds(['stone_wall', 'dark_stone_wall', 'hedge', 'rock', 'cliff', ...KIT_IDS]), 'oslinemats', dropFolder)];
      if (group === 'ground') choices.push(...groundPanel());
      else if (fx) { // (Beta 3.46) an effect: how it is drawn, its colour, its edge; its sliders on a card of its own
        const shapeNow = () => (FX_SHAPES.some((x) => x.id === O.fxShape) ? O.fxShape : 'box');
        // (Beta 3.49: what gets painted is picked here, a tile each; how it is painted are the tabs)
        // (Beta 3.65: the pictures of Effects → Elements, so that one effect looks the same in both menus)
        const chip = (f) => { const pic = typeof FxThumbs === 'object' ? FxThumbs.img('region', f.pic || f.id, { w: 72, h: 72, zoom: 0.8 }) : null; const a2 = h('span', { class: `os-art os-fxart${pic ? ' pic' : ''}` }, pic || iconEl(f.icon)); if (!pic) a2.style.background = f.color; return a2; };
        const kinds = picks({ cls: 'os-fx os-fxkinds', options: () => Oldschool.LIVE_FX.map((f) => ({ value: `fx-${f.id}`, label: f.label, art: chip(f) })), get: () => `fx-${fx}`,
          set: (v) => { O.fx = v.slice(3); O.lastFx = O.fx; save(); ctx.openPop('oldschool'); drawPreview(); } }); // (an open card shows the newly picked effect's sliders)
        for (const b2 of kinds.children) { const f = fxInfo(String(b2.dataset.v || '').slice(3)); if (f) b2.dataset.tip = f.tip; }
        // YH25 (audit 12 Dec 2026): Living effects switched off in Map settings: Style says so, with a way to turn them on
        const liveOff = h('div', { class: 'row os-liveoff' }, h('span', { class: 'grow hint' }, 'Living effects are off'), btn('Turn on', 'player-play', () => cmd('live.set', { on: true }), { kind: 'small' }));
        bind(() => { liveOff.hidden = ((map() && map().live) || {}).on !== false; });
        choices.push(liveOff, kinds);
        const sh = shapeNow();
        if (sh === 'box' || sh === 'round' || sh === 'shape' || (sh === 'erase' && O.erase !== 'brush')) choices.push(snap3());
        if (sh === 'brush' || (sh === 'erase' && O.erase === 'brush')) choices.push(brush());
        if (fx === 'grass' || fx === 'water') { // a colour of its own for what is drawn next (each patch keeps its colour)
          const key = fx === 'grass' ? 'tint' : 'waterTint'; const plain = fx === 'grass' ? 'Floor\'s' : 'Teal';
          const inp = UI.colour({ class: 'os-fxcolor', value: O[key] || (fx === 'grass' ? '#5c8a34' : '#57a0aa'), 'aria-label': `${fxInfo(fx).label}: its own colour`, 'data-tip': 'Pick the colour (the picker can also take one from the screen)' });
          inp.addEventListener('input', () => { O[key] = inp.value.toLowerCase(); upd(); });
          const row = h('div', { class: 'row os-fxtint' }, h('span', { class: 'ctl-label' }, fx === 'grass' ? 'Blades' : 'Water'), // (YH32: what the colour is for)
            seg({ options: [{ value: '', label: plain }, { value: 'own', label: 'Own' }], get: () => (O[key] ? 'own' : ''), set: (v) => { O[key] = v ? inp.value.toLowerCase() : ''; upd(); } }), inp);
          bind(() => { inp.disabled = !O[key]; });
          choices.push(row);
        }
        if (sh !== 'fill') choices.push(seg({ options: [{ value: 'soft', label: 'Soft edge' }, { value: 'sharp', label: 'Sharp edge' }], get: () => (O.fxSoft === false ? 'sharp' : 'soft'), set: (v) => { O.fxSoft = v !== 'sharp'; save(); } }));
        after.push(btn(`${fxInfo(fx).label} settings`, 'adjustments-horizontal', () => { flyOpen = flyOpen === 'fx' ? null : 'fx'; ctx.openPop('oldschool'); }, { kind: `wide os-fxset${flyOpen === 'fx' ? ' on' : ''}`, tip: `How all the ${fxInfo(fx).label.toLowerCase()} on this map looks and moves` }));
      } else if (area || refit) { // (YH6: Fill → Edge or Height: these rows, for a floor that is there)
        if (refit) choices.push(fillWhatSeg());
        if (!refit || fillWhat === 'level') choices.push(levelRow());
        if (!refit) choices.push(t === 'brush' ? snap3() : snapRow());
        const edgeFrom = choices.length;
        choices.push(secLabel('Edge'));
        choices.push(edgeRow('edge'), edgeMatOf(() => O.edge));
        if (O.edge === 'walls' || O.edge === 'rock') { const E = O.edge; choices.push(edgeThick(E, () => O.ews[E], (v) => { O.ews[E] = v; upd(); })); } // (1 Jan 2027, Glinn: how thick the walls or the rock are)
        if (refit && fillWhat !== 'edge') choices.length = edgeFrom; // (YH6: Fill → Height: no Edge rows)
        if (t === 'brush') after.push(brushRow());
        // XA4 (Glinn, 26 Nov 2026): the brush's edge, from smooth to jagged as a cave's wall (Glinn's rule: on its own row under Brush size, as before)
        if (t === 'brush') { const rough = wordSlider({ name: 'Rough', lo: 'smooth', hi: 'jagged', min: 0, max: 1, step: 0.05, get: () => O.rough || 0, set: (v) => { O.rough = v; save(); }, fmt: (v) => (v ? `${Math.round(v * 100)} %` : 'smooth') }); bind(() => { rough.hidden = wholeNow('brush'); }); after.push(rough); } // (whole hexes have no jagged edge)
        if (!refit) after.push(blending());
      } else if (tex) { // (Beta 3.37) the tile alone; Beta 3.49: with every painting tool
        const sh = texShape();
        if (sh === 'fill') choices.push(fillWhatSeg()); // (YH6)
        if (sh === 'box' || sh === 'round' || sh === 'shape') choices.push(snapRow()); else if (sh === 'erase' && O.erase !== 'brush') choices.push(snap3());
        if (sh === 'brush') after.push(brushRow()); else if (sh === 'erase' && O.erase === 'brush') after.push(brush());
        if (sh !== 'erase') after.push(blending()); // (Beta 3.38: every way blends as the looks say)
      } else if (t === 'bucket') { // (1 Jan 2027)
        choices.push(levelRow());
        choices.push(wordSlider({ name: 'Fill gaps', lo: 'none', hi: 'wide', min: 0, max: 4, step: 1, get: () => O.gap, set: (v) => { O.gap = v; upd(); drawPreview(); }, fmt: (v) => (v ? `up to ${cellsOf(v)}` : 'doors only') }));
        const E = fillEdge(); const thick = [{ value: 0.25, label: 'Thin' }, { value: 0.5, label: 'Normal' }, { value: 1, label: 'Thick' }];
        choices.push(secLabel('Edge'), edgeRow('fillEdge')); // (1 Jan 2027, Glinn: the same edges as Box)
        if (E === 'walls') choices.push(...madeOf(), seg({ options: thick, get: () => O.line.w, set: (v) => { O.line.w = Number(v); upd(); } }));
        else {
          choices.push(edgeMatOf(() => E)); if (E === 'rock') choices.push(edgeThick(E, () => O.ews[E], (v) => { O.ews[E] = v; upd(); }));
          choices.push(secLabel('Walls between rooms'), seg({ options: [{ value: 0, label: 'None' }, ...thick], get: () => (O.bucketWalls === false ? 0 : O.line.w), set: (v) => { O.bucketWalls = Number(v) > 0; if (Number(v)) O.line.w = Number(v); upd(); } }));
        }
        after.push(seg({ options: [{ value: 'room', label: 'Rooms' }, { value: 'hall', label: 'Halls' }], get: () => (O.fillFor === 'hall' ? 'hall' : 'room'), set: (v) => {
          if (v === (O.fillFor || 'room')) return; if (v === 'hall') { O.roomFloor = O.floor; O.floor = O.hall || O.floor; } else { O.hall = O.floor; O.floor = O.roomFloor || O.floor; } O.fillFor = v; upd(); drawPreview(); } }));
        const all = btn('Fill all', 'droplet', () => bucketAll(), { kind: 'wide os-fill-all', tip: 'A floor in every room that has none' });
        all.addEventListener('mouseenter', () => { showAll = true; drawPreview(); }); all.addEventListener('mouseleave', () => { showAll = false; drawPreview(); });
        after.push(all);
      } else if (t === 'erase') {
        if (O.erase === 'brush') after.push(brushRow(true)); else choices.push(snapRow(true));
      } else if (t === 'wall') {
        if (pk && pk.kind === 'area') choices.push(edgeThick(pk.edge, () => { const p = pickNow(); return p && p.ew; }, (v) => changePick({ ew: ownEw(pk.edge, v) }, pk.edge === 'rock' ? 'os-pick-ew' : null)));
        if (!pk || pk.kind === 'line') { // (a room's walls have one height)
          choices.push(seg({ options: [{ value: 0.25, label: 'Thin' }, { value: 0.5, label: 'Normal' }, { value: 1, label: 'Thick' }], get: () => lineNow().w, set: (v) => setLine('w', Number(v)) }));
          choices.push(seg({ options: [{ value: 0.4, label: 'Low' }, { value: 1, label: 'Full height' }], get: () => lineNow().h, set: (v) => setLine('h', Number(v)) }));
        }
        choices.push(snap3(), ...madeOf());
      } else if (t === 'pillar') {
        choices.push(seg({ options: [{ value: false, label: 'Square', icon: 'square' }, { value: true, label: 'Round', icon: 'circle' }], get: () => !!(pickNow() || O.pillar).round, set: (v) => { const on = v === true || v === 'true'; if (pickNow()) changePick({ round: on }); else { O.pillar.round = on; upd(); } } }));
        choices.push(snap3(), ...madeOf());
        // (Beta 3.35: up to 8 squares; 2, 4, 6 and 8 sit on a grid corner)
        // (XA1: the slider walks the stops; what it holds is the stop's number)
        after.push(wordSlider({ name: 'Size', lo: 'small', hi: 'big', min: 0, max: PILLAR_SIZES.length - 1, step: 1, get: () => pillarStop(pickNow() ? (pickNow().r / g()) * 2 : O.pillar.r * 2), set: (i) => { if (pickNow()) changePick({ r: (PILLAR_SIZES[i] / 2) * g() }, 'os-pick-size'); else { O.pillar.r = PILLAR_SIZES[i] / 2; upd(); } }, fmt: (i) => { const v = PILLAR_SIZES[i]; return cellsOf(v); } }));
      } else if (t === 'stairs') {
        choices.push(snap3(), ...madeOf()); // (YH21: what their sides are made of shows, as for Wall and Pillar)
      } else if (t === 'door') {
        choices.push(seg({ options: [{ value: 'door', label: 'Door', icon: 'door' }, { value: 'thru', label: 'See-through', icon: 'grid-4x4' }, { value: 'secret', label: 'Secret', icon: 'eye-off' }], get: () => (O.door === 'secret' || O.door === 'thru' ? O.door : 'door'), set: (v) => { O.door = v; save(); ctx.openPop('oldschool'); } }));
        const leafSeg = O.door === 'thru' ? leafPicks('os-leaf', [['portcullis', 'Portcullis'], ['wire', 'Wire']], () => O.thruLeaf, (v) => { O.thruLeaf = v; upd(); }) : leafPicks('os-leaf', [['wood', 'Wood'], ['metal', 'Iron'], ['stone', 'Stone']], () => O.doorLeaf, (v) => { O.doorLeaf = v; upd(); }); // (YH30: pictures of the leaves, as Edge's)
        bind(() => { leafSeg.hidden = O.door === 'secret'; });
        choices.push(leafSeg, snap2());
      } else if (t === 'light') { // (Beta 3.49) which light, lit or not, the colour of its light
        // (Beta 3.51) with a light picked the same rows show and change that light: no kinds then, and Remove.
        // (Beta 3.54) the panel of Effects → Light → Light sources: Holder, Flame or Just light, and More
        const sel = lightSel();
        choices.push(...ctx.lightPanel({ picked: () => lightSel(), rebuild: () => ctx.openPop('oldschool'), changed: () => drawPreview() }));
        if (sel) after.push(btn('Remove', 'trash', () => { const f = lightSel(); if (f) removeLight(f); }, { kind: 'wide os-light-remove', tip: 'Take this light away (Delete)' }));
      } else if (t === 'window') {
        choices.push(leafPicks('os-leaf', [['clear', 'Glass'], ['leaded', 'Leaded'], ['stained', 'Stained'], ['shutter', 'Shutters'], ['bars', 'Bars']], () => O.windowLeaf, (v) => { O.windowLeaf = v; upd(); })); // (YH30)
        choices.push(snap2());
      }
      if (pk) after.push(h('div', { class: 'row os-pickrow' }, pk.kind === 'stairs' ? btn('Turn', 'rotate-clockwise', () => { const p = pickNow(); if (p) changePick({ dir: (p.dir + 1) % 4 }); }, { kind: 'grow os-pick-turn', tip: 'They climb a quarter further round' }) : null,
        btn('Remove', 'trash', () => removePick(), { kind: 'grow os-pick-remove', tip: pk.kind === 'area' ? 'Take this room away, its floor too (Delete)' : pk.kind === 'line' ? 'Take this wall away, its doors too (Delete)' : 'Take it away (Delete)' })));
      // its tiles: the four used last and a "+" for all of them (XA5; Beta 3.35: the last 8 and a button List …)
      const usesTiles = !fx && !O.gTab && !refit && (area || t === 'bucket' || t === 'stairs' || (tex && texShape() !== 'erase'));
      const floorBox = h('div', { class: 'tiles os-floors' });
      const paintFloors = () => {
        const list = recentTiles();
        const sig = list.map((x) => `${tileKey(x)}:${x.squares}:${x.off}`).join('|');
        if (floorBox.dataset.sig !== sig) {
          floorBox.dataset.sig = sig;
          floorBox.replaceChildren(...list.map((it) => h('button', {
            class: 'tile', dataset: { v: tileKey(it) }, 'data-tip': `${it.name}${it.squares && !it.hex ? ` (${it.squares} × ${it.squares} squares)` : ''}`, 'aria-label': it.name,
            onclick: () => pickTile(it), oncontextmenu: (e) => gridMenu(e, it), // (Beta 3.24) right-click: its grid
          }, h('img', { src: it.builtin ? it.url : it.thumb || it.url, alt: '', draggable: false }), h('span', {}, it.name),
          // (YH15: on the picked tile a small grid button, as its right-click)
          it.hex ? null : h('em', { class: 'os-tile-grid', role: 'button', 'aria-label': `${it.name}: adjust grid`, 'data-tip': 'Adjust grid', onclick: (e) => { e.stopPropagation(); adjustGrid(it.builtin ? { ...it, url: it.big } : it); } }, iconEl('grid-4x4')))), listBtn);
        }
        const cur = fxNow() ? '' : tileKey(O.floor); // (an effect picked: no tile is)
        for (const b of floorBox.querySelectorAll('.tile[data-v]')) b.classList.toggle('on', b.dataset.v === cur);
      };
      const listBtn = moreTile('os-tile-list', 'All floors', 'All floors: the app\'s and your own', () => ctx.togglePanel(tileListDef())); // (YH22: All floors, the walls' "+" All walls)
      if (usesTiles) { bind(paintFloors); bind(() => listBtn.classList.toggle('on', !!ctx.panelOpen('ostiles'))); }
      // the map's own settings, behind their button (the light's dial, how long the shadows are, shadows all around)
      let fly = null;
      if (flyOpen === 'blend' && !usesBlend) flyOpen = null; // (a tool without blending: its card goes)
      if (flyOpen === 'blend') {
        fly = h('div', { class: 'os-fly os-fly-blend stack' },
          h('div', { class: 'os-fly-head' }, h('b', {}, 'Blending'), h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', onclick: () => { flyOpen = null; ctx.openPop('oldschool'); } }, iconEl('x'))),
          ...blendSliders());
      }
      const liveNow = () => (map() && map().live) || {};
      if (flyOpen === 'fx' && !fx) flyOpen = null; // (no effect picked: its card goes)
      if (flyOpen === 'fx') { // (Beta 3.46) one kind of effect's own settings, for all of it on this map
        const F = fxInfo(fx); const now = () => liveNow()[fx] || {};
        const pct1 = (v) => `${Math.round(v * 100)} %`;
        const sl = (label, f, min, max, tip) => { const el = slider({ label, min, max, step: 0.05, get: () => (map() && now()[f] != null ? now()[f] : null), set: (v, k) => ctx.send(k || `live-${fx}-${f}`, 'live.set', { fx, set: { [f]: v } }), fmt: pct1 }); if (tip) el.dataset.tip = tip; return el; };
        const rows = [];
        if (fx === 'grass') {
          const col = UI.colour({ class: 'os-fxcolor', value: now().growColor || '#5c8a34', 'aria-label': 'The floor colour grass grows on', 'data-tip': 'The floor colour it grows on (the picker can take it from the screen)' });
          col.addEventListener('input', () => ctx.send('live-grass-growColor', 'live.set', { fx, set: { growColor: col.value.toLowerCase() } }));
          const range = sl('Range', 'range', 0.05, 1, 'How close to that colour the floor must be');
          const pick = h('div', { class: 'row os-fxtint' }, h('span', { class: 'ctl-label grow' }, 'Grows where the floor is'), col);
          bind(() => { const on = now().grow === 'colour'; pick.hidden = !on; range.hidden = !on; });
          rows.push(sl('Amount', 'amount', 0, 1.5), sl('Length', 'length', 0.3, 5), sl('Thickness', 'thick', 0.5, 6), sl('Calm', 'calm', 0, 1, 'How much grass still shows where no gust is passing'), sl('Colour variety', 'vary', 0, 2),
            h('div', { class: 'ctl-label' }, 'Grows on'),
            seg({ options: [{ value: 'all', label: 'All' }, { value: 'bright', label: 'Bright' }, { value: 'dark', label: 'Dark' }, { value: 'colour', label: 'Colour' }], get: () => now().grow || 'all', set: (v) => cmd('live.set', { fx, set: { grow: v } }) }),
            pick, range);
        } else if (fx === 'water') rows.push(sl('Transparency', 'clear', 0, 1), sl('Speed', 'speed', 0.3, 2.5));
        else if (fx === 'wet') rows.push(wetCard(c(), now, (k, set) => ctx.send(k, 'live.set', { fx, set }), (set) => cmd('live.set', { fx, set }), () => ctx.openPop('oldschool'), { looks: () => (S().settings || {}).wetLooks || [] })); // (6 Dec 2026: how much of the floor floods; 7 Dec 2026: its presets and More)
        else if (fx === 'lava') rows.push(sl('Glow', 'glow', 0, 2), sl('Embers', 'embers', 0, 2), sl('Heat shimmer', 'heat', 0, 1), sl('Speed', 'speed', 0.3, 2.5), sl('Picks up', 'range', 0, 1, 'How much of the floor counts as red-hot'));
        else rows.push(sl('Intensity', 'power', 0, 2), sl('Speed', 'speed', 0.3, 2.5), sl('Picks up', 'range', 0, 1, 'How bright and strong a colour must be to shine: further right picks up more'));
        fly = h('div', { class: 'os-fly os-fly-fx stack' },
          h('div', { class: 'os-fly-head' }, h('b', {}, F.label), h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', onclick: () => { flyOpen = null; ctx.openPop('oldschool'); } }, iconEl('x'))),
          ...rows);
      }
      if (flyOpen === 'map') {
        const pctOff = (v) => (v > 0 ? `${Math.round(v * 100)} %` : 'off');
        fly = h('div', { class: 'os-fly stack' },
          h('div', { class: 'os-fly-head' }, h('b', {}, 'Map settings'), h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', onclick: () => { flyOpen = null; ctx.openPop('oldschool'); } }, iconEl('x'))),
          sunDial(),
          slider({ label: 'Shadow length', min: 0, max: 1, step: 0.05, get: () => (osNow() ? Oldschool.shadowOf(osNow()).len : null), set: (v, k) => { showSunHint({ len: v }, 800); ctx.send(k || 'os-shlen', 'os.set', { shadowLen: v }); }, fmt: pctOff }), // (YH14: the hint while it is turned)
          slider({ label: 'Shadows all around', min: 0, max: 1, step: 0.05, get: () => (osNow() ? Oldschool.shadowOf(osNow()).all : null), set: (v, k) => ctx.send(k || 'os-shall', 'os.set', { shadowAll: v }), fmt: pctOff }),
          toggle({ label: 'Walls for sight follow the drawing', get: () => !osNow() || osNow().sight !== false, set: (v) => cmd('os.set', { sight: v }) }),
          // (Glinn, 26 Nov 2026) how much of the rock (or of a wall's top) behind a wall in sight the fog uncovers
          slider({ label: 'Rock behind walls', min: 0, max: 4, step: 0.5, get: () => (map() && map().vision ? map().vision.rock ?? Vision.ROCK : null), set: (v, k) => ctx.send(k || 'os-rock', 'vision.update', { rock: v }), fmt: (v) => (v > 0 ? cellsOf(v) : 'off') }),
          // (Beta 3.42) what moves on the map: on or off (3.46: each effect's sliders are on its own card)
          toggle({ label: 'Living effects', get: () => liveNow().on !== false, set: (v) => cmd('live.set', { on: v }) }),
          h('div', { class: 'row' }, btn('Clear', 'trash', async () => { if (!osNow() || !(osNow().items.length || (osNow().doors || []).length)) return; const mapId = map().id; if (!(await UI.confirm('Clear the whole drawing?', null, { ok: 'Clear', icon: 'trash' }))) return; const r = await cmd('os.clear', { mapId }); /* (audit 25 Dec 2026: the map that was asked about) */ if (r && r.ok) toast('Drawing cleared', { undo: () => cmd('history.undo', { mapId: r && r.mapId, step: r && r.step }) }); }, { kind: 'small danger', tip: 'Take everything drawn away (undo brings it back)' }))); // (YT11.3: it looks dangerous)
      }
      // (review 14 Dec 2026, point 8) a fold's card (the light's More) stands where these cards stand, one at a time
      if (fly) ctx.foldDrop(); else fly = ctx.foldTake();
      const flyKey = flyOpen || (fly ? 'fold' : null);
      const mapBtn = btn('Map settings', 'sun', () => { flyOpen = flyOpen === 'map' ? null : 'map'; ctx.openPop('oldschool'); }, { kind: `small os-mapbtn${flyOpen === 'map' ? ' on' : ''}`, tip: 'Where the light comes from, the shadows, walls for sight, Clear' });
      const note = h('span', { class: 'grow hint' });
      const retryBtn = btn('Try again', null, () => retry(), { kind: 'small' }); // (YH3)
      bind(() => { const o = osNow(); note.textContent = !o ? '' : lastErr ? 'The map could not be painted (the log: Guide → Report a problem)' : o.items.length ? '' : O.tool === 'bucket' && !O.gTab ? 'Click a room to start' : 'Draw a box to start'; retryBtn.hidden = !o || !lastErr; });
      // Beta 3.41: the card slides out from behind the panel like the tabs (when it opens, or with the panel), and back
      // behind it when it is closed. (Beta 3.42) It stands in a frame that is cut at the panel's edge and does not
      // move, and only the card moves in it: before, the cut moved with the card and could land inside the panel
      const wrap = fly ? h('div', { class: `os-flywrap${by ? ' past-by' : second.length ? ' past-parts' : ''}` }, fly) : null; // (past-parts: beyond the second column of tabs; past-by: beyond Erase's)
      const slideIn = !!fly && (!again || shownFly !== flyKey);
      let leaving = null;
      if (!fly && again && shownFly && flyEl && flyEl.parentNode) { leaving = flyEl.parentNode; flyEl.classList.remove('slide'); flyEl.classList.add('out'); const gone = leaving; setTimeout(() => gone.remove(), 240); }
      shownFly = flyKey; flyEl = fly;
      sides = {
        els: [tools, partsGone, parts, byGone, by, wrap, leaving],
        after: () => { // (the card beside its button where the panel is tall enough, else from the top)
          if (by) by._place();
          const pop = tools.parentNode; if (!pop) return;
          if (!fly) { // (a card sliding back keeps the panel's corner as it was until it is gone)
            const was = !!(leaving && leaving.classList.contains('docked')); pop.classList.toggle('os-docked', was);
            if (was) setTimeout(() => { if (!flyEl) pop.classList.remove('os-docked'); }, 240);
            return;
          }
          wrap._place = sides.after; // (review 14 Dec, second walkthrough: placed again when the panel's height changes)
          // (review 14 Dec, second walkthrough) a card taller than the panel: the one rule of the cards beside a panel
          // (ctx.placeBeside): bottom flush with the panel's, reaching above it, never above the top bar; it used to
          // start at the panel's top and hang below it
          const tall = pop.offsetHeight >= fly.offsetHeight; if (tall) { wrap.style.bottom = '0'; wrap.style.top = 'auto'; } else ctx.placeBeside(wrap);
          // Beta 3.41: where it fits under the tabs it lines up with the panel, joined to its edge like a drawer pulled
          // out of it; a panel too short for that keeps the card beside the tabs
          const tabsEnd = Math.max(0, ...[tools, parts, by].filter(Boolean).map((el) => el.offsetTop + el.offsetHeight));
          const docked = tall && pop.offsetHeight - fly.offsetHeight >= tabsEnd + 8;
          wrap.classList.toggle('docked', docked); fly.classList.toggle('docked', docked); pop.classList.toggle('os-docked', docked);
          if (slideIn) fly.classList.add('slide'); // (only now: how far it has to come is known)
        },
      };
      return h('div', { class: 'stack os-stack', 'data-g': group || '' }, ...(group === 'ground' ? [] : [dipCard(previewCard())]), ...choices, // (YH4: os-stack: a little closer, so every panel fits a laptop) // (Ground: nothing to draw, no picture of it)
        ...(usesTiles ? [secLabel(group === 'texture' ? 'Tile' : 'Floor'), floorBox] : []), // (YH33: in Texture it is the tile)
        ...after,
        h('div', { class: 'row os-status' }, note, retryBtn, mapBtn));
    }
    // Beta 3.35: where the light comes from, as a dial: drag the sun round it (9 Dec 2026: sunDialOf, shared with Drop's card)
    function sunDial() {
      sunHintTo = (v, ms) => showSunHint(v, ms);
      return sunDialOf(c().bind, () => (map() && map().os ? map().os.sun ?? 135 : 135), (key, v) => ctx.send(key, 'os.set', { sun: v }));
    }
    // (25 Nov 2026) With the fifteen wall kits there are 18 walls to pick from. More than one row of five: the panel
    // shows those used last (a pick among them keeps their places) and a "+" opens them all, as the floors do
    // (XA5: four and the "+"; it was five and a button List …).
    const MAT_ROW = 4;
    // YH22, YH27 (audit 12 Dec 2026): Draw's own Made of lists: what their "+" says and what their list is called
    const MAT_LISTS = { osmats: { plus: 'All walls', title: 'Walls made of' }, osrockmats: { plus: 'All rock', title: 'Rock made of' }, oslinemats: { plus: 'All walls', title: 'Wall line made of' } };
    // (each Made of keeps its own five: walls, rock and cliffs, wall lines)
    const matMem = (listId) => (O.recentMats && !Array.isArray(O.recentMats) && Array.isArray(O.recentMats[listId]) ? O.recentMats[listId] : []);
    function recentMats(ids, cur, listId) {
      const keys = matMem(listId).filter((id) => ids.includes(id));
      if (cur && ids.includes(cur) && !keys.includes(cur)) keys.unshift(cur);
      for (const id of ids) { if (keys.length >= MAT_ROW) break; if (!keys.includes(id)) keys.push(id); }
      if (cur && keys.indexOf(cur) >= MAT_ROW) return [cur, ...keys.filter((id) => id !== cur)].slice(0, MAT_ROW); // (a row kept from when it was longer)
      return keys.slice(0, MAT_ROW);
    }
    function rememberMat(ids, id, listId) {
      used(`m:${listId}:${id}`);
      const row = recentMats(ids, null, listId);
      if (row.includes(id)) { save(); return; }
      const at = lruIn(row.map((x) => `m:${listId}:${x}`)); // (YH15: in the place of the one used least lately)
      O.recentMats = { ...(O.recentMats && !Array.isArray(O.recentMats) ? O.recentMats : {}), [listId]: row.length < MAT_ROW ? [...row, id] : row.map((x, i) => (i === at ? id : x)) }; save();
    }
    function matPicker(get, set, ids, listId, folderOf) {
      const { bind, btn } = c();
      const many = !!listId && ids.length > MAT_ROW + 1; // (five fit in the row without a "+")
      const tileOf = (id) => { const t = matOf(id); return h('button', { class: 'tile', dataset: { v: id }, 'aria-label': t.label, 'data-tip': t.label, onclick: () => { if (listId) used(`m:${listId}:${id}`); set(id); paintM(); } }, h('img', { src: matUrl(id), alt: '', draggable: false }), h('span', {}, t.label)); };
      const box = h('div', { class: 'tiles living-tiles os-mats' });
      const paintM = () => {
        const show = many ? recentMats(ids, get(), listId) : ids;
        if (box.dataset.sig !== show.join('|')) { box.dataset.sig = show.join('|'); box.replaceChildren(...show.map(tileOf), ...(listBtn ? [listBtn] : [])); }
        for (const b of box.querySelectorAll('.tile[data-v]')) b.classList.toggle('on', b.dataset.v === get());
      };
      let listBtn = null;
      if (!many) { bind(paintM); return box; }
      const def = () => ({
        id: listId, title: MAT_LISTS[listId] ? MAT_LISTS[listId].title : 'Made of', icon: 'layout-grid', // (YH27)
        build: () => PickList.build({
          bind: c().bind, rootLabel: 'All', memKey: listId, pathOf: (it) => (folderOf ? [folderOf(it.id)] : []), shortName: (it) => it.name,
          sorts: TILE_SORTS.filter((x) => x.id !== 'newest'), shelves: [{ id: 'recent', label: 'Recent', icon: 'clock', has: (it) => recentMats(ids, get(), listId).includes(it.id) }], // (YH15: as the Tiles list)
          items: () => ids.map((id) => ({ id, name: matOf(id).label, path: `mat:${id}`, kind: 'image', thumb: matUrl(id) })),
          pick: (it) => { rememberMat(ids, it.id, listId); set(it.id); paintM(); },
          state: (it) => ({ on: get() === it.id, tip: it.name }),
        }),
      });
      const plus = MAT_LISTS[listId] ? MAT_LISTS[listId].plus : folderOf ? 'All tiles' : 'All walls'; // (YH22)
      listBtn = moreTile('os-mat-list', plus, plus, () => ctx.togglePanel(def()));
      bind(paintM);
      bind(() => listBtn.classList.toggle('on', !!ctx.panelOpen(listId)));
      return h('div', { class: 'stack os-matpick' }, box);
    }
    // a tile picked in the library (purpose 'tile')
    function useTile(it) { O.gTab = false; pickTile({ ...it }); ctx.setTool('oldschool'); ctx.openPop('oldschool'); }
    // a tile dragged from the library onto the map: it becomes the floor to draw with, and the floor it lands on gets it
    async function dropTile(a, pt) {
      if (!map() || !map().os) { toast('Tiles are floors for drawn maps: Add map → Drawn map', { ms: 3200 }); return; }
      const mapId = map().id; // (audit 25 Dec 2026: the floor of the map it was dropped on; another may be open once the squares are given)
      await loadLib(true);
      const it = lib.find((x) => x.path === a.path);
      if (!it) return;
      await pickTile({ ...it });
      if (!O.floor || (O.floor.rel || O.floor.path) !== (it.rel || it.path)) return; // (the squares were not given)
      if (!map() || map().id !== mapId || !map().os) return;
      const at = Oldschool.shownFloor(map(), pt.x, pt.y);
      if (at) cmd('os.update', { mapId, id: at.id, tile: O.floor }).then((r) => { if (r && r.ok) toast(`${it.name} on that floor`, { undo: () => cmd('history.undo', { mapId: r && r.mapId, step: r && r.step }) }); });
      if (ui.tool !== 'oldschool') ctx.setTool('oldschool');
      ctx.openPop('oldschool');
    }

    const hashOf = (m) => Oldschool.hash(m, lib); // (for the self-test)
    // (Beta 3.28: Pieces left, so the wheel is the map's again)
    const wheel = () => false;
    const cancelDrag = (d) => { if (owns(d.kind)) { lastD = null; drawPreview(); } }; // (UI audit VD1: Esc in mid-drag: what was being drawn goes)
    // (9 Dec 2026) a picture map's Drop: the Edge and Made of of its walls (the map's own), for its card in Effects
    // (10 Dec 2026, Glinn: the Rise tile on a picture map) a painted Rise's Height, its walls and what they are made of
    // (hidden for a Slope: the map's own ground goes on down its bank), and where the sun is (the map's, as Drop's)
    const riseLooks = (now, set, sun, word) => {
      loadLib();
      const { seg, bind } = c();
      const made = h('div', { class: 'stack os-edgemat' }, secLabel('Made of'), matPicker(() => now().mat || 'cliff', (v) => set({ mat: v }), dropIds(), 'osdropmats', dropFolder));
      bind(() => { made.hidden = (now().face || 'cliff') === 'slope'; });
      return [secLabel('Height'), seg({ cls: 'os-riseft', options: Oldschool.RISE_FT.map((f) => ({ value: f, label: word ? word(f) : `${f} ft` })), get: () => now().rise || 20, set: (v) => set({ rise: v }) }),
        secLabel('Walls'), faceRow(() => now().face || 'cliff', (v) => set({ face: v }), true), made, ...(sun ? [sunDialOf(bind, sun.get, sun.send)] : [])];
    };
    const dropLooks = (now, set) => (loadLib(), [secLabel('Walls'), faceRow(() => now().face || 'building', (v) => set({ face: v })), secLabel('Made of'), matPicker(() => now().mat || 'concrete_slabs', (v) => set({ mat: v }), dropIds(), 'osdropmats', dropFolder)]);
    return { bucket: { rooms: roomsNow, all: allRooms, fill: bucketAll }, shutFly: () => { flyOpen = null; }, shapeHint, dropLooks, riseLooks, pill, hashOf, wheel, owns, cancelDrag, back, settle, closeLists, brushStep, cycle, dipKey, pointerDown, pointerMove, pointerUp, hover, leave, redraw, update, buildPop, around, cancel, leaveTool, rightClick, dblClick, useTile, dropTile, loadLib, simplifyPts, get busy() { return baking; }, get debug() { return { pill: pill.shown, baking, due: !!timer, stale: staleNow, failed: !!failed, pending: pending.length, held: btnHeld, ...count }; }, TOOLS };
  }
  // (7 Dec 2026, Glinn: "Now we need it to be customizable … from over the top (almost mirror) to transparent and barely
  // visible") The Wet floor's card, the same in Draw and in Effects → Paint: four presets, Amount, and under More what
  // it mirrors, Reflection, Transparency, Ripples and their speed. A preset sets the four values (not what it mirrors);
  // a slider moved after it leaves none marked. One for the whole map (map.live.wet), as Draw's other cards.
  //   c: the panel's controls (slider, seg, bind); now(): map.live.wet; send(key, set): while a slider is dragged;
  //   cmd(set): once; folded(): More was opened or closed (Draw places its card again: it grew or shrank)
  // (7 Dec 2026, Glinn: a wet street at night) the street's settings: Dark ground and Damp film (the water), Glow, Grain,
  // Broken, Streak length and width (the lights' mirror), Drop size and strength (the rain's rings). The four presets
  // set them back to these (Damp after Asphalt is Damp again); Asphalt is the look Glinn picked in the mock-up
  // (8 Dec 2026, Neon rain and Wet floor separated) Moving bands (bands) is part of a look; Drops (drip) is not set by the
  // five looks (a floor drips or it does not, whatever it looks like), but a look of one's own keeps it
  // (8 Dec 2026) Wobble (mwob) too: a look sets it back to still, and its Speed (mwsp) to 1×
  const WET_NEW = { dark: 0, film: 0, glow: 1, grain: 0, broken: 0, len: 1, width: 1, drop: 0.3, dropStr: 1, bands: 0.6, mwob: 0, mwsp: 1 };
  const WET_PRESETS = [
    { id: 'damp', label: 'Damp', v: { amount: 0.3, refl: 0.25, clear: 0.6, ripple: 0, ...WET_NEW } },
    { id: 'puddles', label: 'Puddles', v: { amount: 0.5, refl: 0.4, clear: 0.55, ripple: 0.15, ...WET_NEW } },
    { id: 'flooded', label: 'Flooded', v: { amount: 0.85, refl: 0.5, clear: 0.35, ripple: 0.3, ...WET_NEW } },
    { id: 'mirror', label: 'Mirror', v: { amount: 0.7, refl: 0.95, clear: 0.08, ripple: 0.05, ...WET_NEW } },
    { id: 'asphalt', label: 'Asphalt', v: { amount: 0.34, refl: 0.4, clear: 0.55, ripple: 0, dark: 0.88, film: 1, glow: 1.5, grain: 0.9, broken: 0, len: 2.2, width: 2.1, drop: 0.3, dropStr: 1, bands: 0.6, mwob: 0, mwsp: 1 } },
  ];
  const WET_DEF = { amount: 0.5, refl: 0.4, clear: 0.55, ripple: 0, speed: 1, ...WET_NEW, drip: 0 }; // (mapstate.js LIVE_SPEC: the look before the card)
  const wetPreset = (o) => { const v = (k) => (o && o[k] != null ? o[k] : WET_DEF[k]); const p = WET_PRESETS.find((q) => Object.entries(q.v).every(([k, x]) => Math.abs(v(k) - x) < 0.005)); return p ? p.id : ''; };
  // (7 Dec 2026, Glinn: "we have so many sliders and settings now that it makes it confusing … consolidate it and make
  // it more user friendly without loosing the different styles") The card has four main sliders, each with its own
  // details under a small arrow, one open at a time: Water (Amount; Layout, Damp film, Ripples, Ripple speed),
  // Reflection (Reflects, Transparency, Dark ground), Glow (Streaks, Moving bands, Streak length and width, Grain,
  // Broken), Drops (8 Dec 2026: the floor's own, from a few spots that drip to heavy rain, whatever the weather; Drop
  // size, Drop strength). Every value is the one it was (map.live.wet): only the card is laid
  // out anew. Under the looks, the GM's own (settings.wetLooks, kept as the weather's own mixes are): "+" keeps the
  // card's values under a name, for any map. A look of one's own sets all of them but Layout, which is the map's
  //   opts.lies (Effects → Paint only): a function, true where the map has a square grid: Water then has Layout: Grid
  //   (the water along the grid, as a drawn floor's tiles) or Puddles; opts.looks(): the GM's own looks
  let wetOpen = ''; // (the group whose details are open: kept while the app runs, in both places)
  const WET_STR = { sees: 'map', color: '#46c85a', streaks: 'down' };
  const WET_KEYS = [...Object.keys(WET_DEF), ...Object.keys(WET_STR)]; // (what a look of one's own keeps)
  const WET_OWN_MAX = 12;
  const wetVal = (o, k) => (o && o[k] != null ? o[k] : k in WET_STR ? WET_STR[k] : WET_DEF[k]);
  // the card shows this look of one's own (its colour counts only where it mirrors a colour)
  const wetIs = (o, v) => !!v && WET_KEYS.every((k) => { const x = v[k]; if (x == null) return true; if (typeof x === 'number') return Math.abs(Number(wetVal(o, k)) - x) < 0.005; return k === 'color' && wetVal(o, 'sees') !== 'colour' ? true : wetVal(o, k) === x; });
  const wetThumb = (v) => (wetVal(v, 'grain') >= 0.3 || wetVal(v, 'dark') >= 0.5 ? 'asphalt' : `own:${[wetVal(v, 'amount'), wetVal(v, 'refl'), wetVal(v, 'clear')].join(',')}`); // (its small picture: a dark street, or water as much, as mirroring and as clear as it is)
  // Beta 3.35: where the light comes from, as a dial: drag the sun round it. get(): the angle (degrees, 0 the right, 90
  // above); send(key, v): a new 5° step (the key: one undo step for one drag)
  let sunHintTo = null; // (YH14: the open Draw tool's hint, while the dial is turned)
  function sunDialOf(bind, get, send) {
    const NAMES = ['the right', 'top right', 'above', 'top left', 'the left', 'bottom left', 'below', 'bottom right'];
    const knob = h('span', { class: 'os-sun-knob' }, iconEl('sun'));
    const dial = h('div', { class: 'os-sun-dial', role: 'slider', tabindex: '0', 'aria-label': 'Light from', 'data-tip': 'Drag the sun round' }, h('i', { class: 'os-sun-hub' }), knob);
    const out = h('output');
    const key = `os-sun-${Math.random().toString(36).slice(2, 6)}`;
    let held = null; let keyT = 0; // (while it is dragged: the angle shown, before the map has it)
    const paint = () => {
      const v = held ?? get(); const a = (v * Math.PI) / 180; const R = 25;
      knob.style.transform = `translate(${(Math.cos(a) * R).toFixed(1)}px, ${(-Math.sin(a) * R).toFixed(1)}px)`;
      out.textContent = NAMES[Math.round(v / 45) % 8]; dial.setAttribute('aria-valuenow', String(v));
    };
    // (Speed 1, WA6: only a new 5° step is sent: every mouse move on the dial sent the same value again, each a full state)
    const setSun = (v) => { v = (((Math.round(v / 5) * 5) % 360) + 360) % 360; if (v === (held ?? get())) return; held = v; paint(); if (sunHintTo) sunHintTo({ sun: v }); send(key, v); };
    const from = (e) => { const r = dial.getBoundingClientRect(); setSun((Math.atan2(-(e.clientY - (r.top + r.height / 2)), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI); };
    dial.addEventListener('pointerdown', (e) => { e.preventDefault(); clearTimeout(keyT); dial.setPointerCapture(e.pointerId); if (sunHintTo) sunHintTo({ sun: held ?? get() }); from(e); dial.onpointermove = from; });
    const done = () => { dial.onpointermove = null; held = null; if (sunHintTo) sunHintTo(null); };
    dial.addEventListener('pointerup', done); dial.addEventListener('pointercancel', done);
    // (YH34: all arrow keys, Shift for 45°, Home back to the start)
    dial.addEventListener('keydown', (e) => { const back = e.key === 'ArrowLeft' || e.key === 'ArrowDown', on = e.key === 'ArrowRight' || e.key === 'ArrowUp'; if (!back && !on && e.key !== 'Home') return; e.preventDefault(); setSun(e.key === 'Home' ? 135 : (held ?? get()) + (back ? 1 : -1) * (e.shiftKey ? 45 : 15)); clearTimeout(keyT); keyT = setTimeout(() => { held = null; paint(); }, 600); if (sunHintTo) sunHintTo({}, 900); }); // (held a moment: a second key counts on from the first, also before the map has it)
    bind(paint);
    return h('div', { class: 'ctl os-sun-row' }, h('span', { class: 'ctl-label' }, 'Light from'), dial, out);
  }
  // (9 Dec 2026, Glinn: battlemaps very high up) Drop's card, in Effects → Paint (10 Dec 2026: Draw has none any more):
  // how deep (storeys), what the walls are (opts.looks: their Edge and Made of), what lies below, the fog. (9 Dec 2026, Glinn: "remove the gulls and make the fog more customizable", "premade Grounds") Below
  // as pictures, the moving scenes among them; the scene's own slider (Traffic, Waves, Heat, Wind; none in the void);
  // the fog's details under a small arrow, as the Wet floor's: its colour, how deep, how many layers, how fast it drifts.
  //   opts.folded(): the card grew or shrank (the panel is fitted again); opts.ground(): the map's Ground (its picture
  //   shows on Ground)
  const DROP_BELOW = [['map', 'Map'], ['ground', 'Ground'], ['dark', 'Dark'], ['streets', 'Streets'], ['sea', 'Sea'], ['lava', 'Lava'], ['clouds', 'Clouds'], ['void', 'Void']];
  const SCENE_BUSY = { streets: 'Traffic', sea: 'Waves', lava: 'Heat', clouds: 'Wind' };
  const DROP_FOGC = [['auto', 'Auto', 'linear-gradient(135deg, #7c6f9e, #c86aa8 55%, #4fb6c8)'], ['mist', 'Mist', '#dfe3ea'], ['smog', 'Smog', '#9c8661'], ['toxic', 'Toxic', '#74c84a'], ['ember', 'Ember', '#c0603a'], ['neon', 'Neon', '#8a6fd6']];
  const scenePic = (v, day) => `below/${v === 'streets' && day ? 'streets-day' : v}.webp`;
  let dropFogOpen = false; // (its details open: kept while the app runs, in both places)
  let dropLifeOpen = false; // (11 Dec 2026: Life's details, the same)
  // (10 Dec 2026, Glinn: people in the streets; "the floor is quite bright ... maybe we have a darken option") a scene's
  // own settings under its slider, the same in Map settings and in Draw → Ground: People (Streets), Time (not Lava or
  // the Void), Brightness, Night (Streets: Neon or Town; none set: Neon in a Cyberpunk RED game). gd(): the map's Ground;
  // send(k, set) while a slider moves, cmd(set) for a click
  const SCENE_TIME = [['auto', 'As the scene'], ['dawn', 'Dawn'], ['day', 'Day'], ['dusk', 'Dusk'], ['night', 'Night']]; // (YF17: As the scene, and Dawn)
  function sceneLooks(c, gd, send, cmd) {
    const { slider, seg, bind } = c;
    const sc = () => { const d = gd(); return d && d.kind === 'scene' ? d : null; };
    const pct = (v) => `${Math.round(v * 100)} %`;
    const people = slider({ label: 'People', min: 0, max: 1, step: 0.05, get: () => (sc() ? sc().people ?? 0.4 : null), set: (v, k) => send(k || 'ground-people', { people: v }), fmt: pct });
    const time = seg({ label: 'Time', cls: 'scene-time seg-wrap', options: SCENE_TIME.map(([value, label]) => ({ value, label })), get: () => (sc() && sc().time) || 'auto', set: (v) => cmd({ time: v }) });
    const bright = slider({ label: 'Brightness', min: 0.2, max: 1.5, step: 0.05, get: () => (sc() ? sc().bright ?? 1 : null), set: (v, k) => send(k || 'ground-bright', { bright: v }), fmt: pct });
    const nite = seg({ label: 'City lights', cls: 'scene-nite', options: [{ value: 'neon', label: 'Neon' }, { value: 'town', label: 'Town' }], get: () => (sc() && sc().nite) || (document.body.dataset.rules === 'cpred' ? 'neon' : 'town'), set: (v) => cmd({ nite: v }) });
    for (const [el, cls] of [[people, 'scene-people'], [bright, 'scene-bright']]) el.classList.add(cls);
    bind(() => { const s = sc(); const v = s ? s.scene : ''; people.hidden = v !== 'streets'; nite.hidden = v !== 'streets'; time.hidden = !s || v === 'void' || v === 'lava'; bright.hidden = !s; });
    return [people, time, bright, nite];
  }
  function dropCard(c, now, send, cmd, opts) {
    const { slider, seg, bind } = c; const O = opts || {};
    const pct1 = (v) => `${Math.round(v * 100)} %`;
    const val = (f, d) => (now()[f] != null ? now()[f] : d);
    const sl = (label, f, d, min = 0, max = 1, fmt = pct1, aria) => slider({ label, aria, min, max, step: 0.05, get: () => val(f, d), set: (v, k) => send(k || `live-drop-${f}`, { [f]: v }), fmt });
    const below = h('div', { class: 'wet-presets drop-below', role: 'radiogroup', 'aria-label': 'Below' }, ...DROP_BELOW.map(([v, label]) => h('button', { class: 'wet-preset', dataset: { v }, role: 'radio', 'aria-label': label, onclick: () => cmd({ below: v }) }, h('img', { src: scenePic(v), alt: '', draggable: 'false' }), h('span', {}, label))));
    const gImg = below.querySelector('[data-v="ground"] img');
    const busy = sl('Traffic', 'busy', 0.7); const busyL = busy.querySelector('.ctl-label');
    // (11 Dec 2026, Glinn: "Add an option to toggle 'alive'. It turns the static tiled image into a slightly blury, light
    // flickering scene") Below Map: Alive, and its Life while it is
    const aliveIn = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Alive', onchange: (e) => cmd({ alive: e.target.checked }) });
    const alive = h('label', { class: 'ctl ctl-toggle drop-alive' }, h('span', { class: 'ctl-label' }, 'Alive'), aliveIn, h('span', { class: 'switch' }));
    // (11 Dec 2026, Glinn: "lights moving all over the screen for nightcity ... Maybe some more sliders") Life's details
    // under its arrow: what moves (Traffic, Speed), how its lights live (Flicker, Glow), the air (Haze, Blur), searchlights
    const life = sl('Life', 'life', 0.5); life.classList.add('wet-main');
    const lifeDet = h('div', { class: 'wet-det stack' },
      sl('Traffic', 'traffic', 0.5, 0, 1, pct1, 'Alive: traffic'), sl('Speed', 'speed', 1, 0.25, 3, pct1, 'Alive: speed'),
      sl('Flicker', 'flicker', 0.5), sl('Glow', 'glow', 1, 0, 2), sl('Haze', 'haze', 1, 0, 2), sl('Blur', 'blur', 1, 0, 2), sl('Beams', 'beams', 0.5));
    const lifeChev = h('button', { class: 'wet-chev', 'aria-label': 'Life: its details', onclick: () => { dropLifeOpen = !dropLifeOpen; paintLife(); if (O.folded) O.folded(); } });
    const lifeGrp = h('div', { class: 'wet-grp drop-life' }, h('div', { class: 'wet-head' }, life, lifeChev), lifeDet);
    const paintLife = () => { lifeGrp.classList.toggle('open', dropLifeOpen); lifeDet.hidden = !dropLifeOpen; lifeChev.replaceChildren(iconEl(dropLifeOpen ? 'chevron-up' : 'chevron-down')); lifeChev.setAttribute('aria-expanded', dropLifeOpen); };
    paintLife();
    let shown = null;
    bind(() => {
      const b = now().below || 'map';
      for (const x of below.children) { const on = x.dataset.v === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); }
      const noG = !!(O.picture && O.picture()); if (gImg.parentNode.hidden !== noG) gImg.parentNode.hidden = noG; // (11 Dec 2026: a picture map has no Ground)
      const gd = O.ground ? O.ground() : null; // (Ground: the map's own, if it has one)
      const src = gd && gd.kind === 'scene' ? scenePic(gd.scene, true) : gd && gd.url && !gd.missing ? gd.url : scenePic('ground');
      if (gImg.getAttribute('src') !== src) gImg.setAttribute('src', src);
      const name = SCENE_BUSY[b] || ''; busy.hidden = !name;
      if (name) { busyL.textContent = name; busy.querySelector('input').setAttribute('aria-label', name); }
      const al = b === 'map' && now().alive === true; alive.hidden = b !== 'map'; lifeGrp.hidden = !al; aliveIn.checked = al;
      const rows = `${!!name}|${b === 'map'}|${al}`; // (a row more or less: the card is fitted again)
      if (shown !== null && shown !== rows && O.folded) O.folded();
      shown = rows;
    });
    // the fog, and its details under the arrow
    const fogM = sl('Fog', 'fog', 0.5); fogM.classList.add('wet-main');
    const fogCs = h('div', { class: 'drop-fogc', role: 'radiogroup', 'aria-label': 'Fog colour' }, ...DROP_FOGC.map(([v, label, bg]) => h('button', { class: 'drop-fogsw', dataset: { v }, role: 'radio', 'aria-label': label, onclick: () => cmd({ fogC: v }) }, h('i', { style: `background:${bg}` }), h('span', {}, label))));
    bind(() => { const v = now().fogC || 'auto'; for (const x of fogCs.children) { const on = x.dataset.v === v; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); } });
    const det = h('div', { class: 'wet-det stack' }, fogCs,
      sl('Depth', 'fogD', 0.35, 0.05, 0.95, (v) => (v < 0.3 ? 'High' : v < 0.62 ? 'Middle' : 'Low'), 'Fog depth'),
      seg({ label: 'Layers', cls: 'drop-layers', options: [1, 2, 3].map((n) => ({ value: n, label: String(n) })), get: () => Math.round(val('fogN', 1)), set: (v) => cmd({ fogN: v }) }),
      sl('Drift', 'fogV', 1, 0, 2, pct1, 'Fog drift'));
    const chev = h('button', { class: 'wet-chev', 'aria-label': 'Fog: its details', onclick: () => { dropFogOpen = !dropFogOpen; paint(); if (O.folded) O.folded(); } });
    const grp = h('div', { class: 'wet-grp drop-fog' }, h('div', { class: 'wet-head' }, fogM, chev), det);
    const paint = () => { grp.classList.toggle('open', dropFogOpen); det.hidden = !dropFogOpen; chev.replaceChildren(iconEl(dropFogOpen ? 'chevron-up' : 'chevron-down')); chev.setAttribute('aria-expanded', dropFogOpen); };
    paint();
    return h('div', { class: 'stack drop-card' },
      slider({ label: 'Height', min: 1, max: 40, step: 1, get: () => (now().height != null ? now().height : 8), set: (v, k) => send(k || 'live-drop-height', { height: v }), fmt: (v) => (Math.round(v) === 1 ? '1 storey' : `${Math.round(v)} storeys`) }),
      ...(O.looks || []),
      ...(O.sun ? [sunDialOf(c.bind, O.sun.get, O.sun.send)] : []), // (9 Dec 2026, Glinn: the walls in the sun; in Draw, Map settings has it)
      h('div', { class: 'ctl-label' }, 'Below'), below, busy, alive, lifeGrp, grp);
  }
  function wetCard(c, now, send, cmd, folded, opts) {
    const { slider, seg, bind } = c; const O = opts || {};
    const pct1 = (v) => `${Math.round(v * 100)} %`;
    const val = (f) => (now()[f] != null ? now()[f] : WET_DEF[f]);
    const sl = (label, f, min, max, fmt = pct1, aria) => slider({ label, aria, min, max, step: 0.05, get: () => val(f), set: (v, k) => send(k || `live-wet-${f}`, { [f]: v }), fmt });
    const times = (v) => `${Math.round(v * 100) / 100}×`;
    // (8 Dec 2026, Glinn: "Add a Speed slider for the wobble") Wobble's own Speed, right under it, only while it wobbles
    // (a row more or less: the card is fitted again, but not under a slider being dragged, Wobble itself: Draw builds its
    // panel anew for it. Then when it is let go)
    const wobSp = sl('Speed', 'mwsp', 0.2, 3, times, 'Wobble speed'); let wobOn = null; let refitDue = false;
    const refit = () => {
      if (!folded || refitDue) return;
      const a = document.activeElement;
      if (a && a.type === 'range' && a.closest('.wet-card')) { refitDue = true; a.addEventListener('change', () => { refitDue = false; folded(); }, { once: true }); } else folded();
    };
    bind(() => { const on = val('mwob') > 0.001; if (on === wobOn) return; const first = wobOn === null; wobOn = on; wobSp.hidden = !on; if (!first) refit(); });
    const pic = (variant) => (typeof FxThumbs === 'object' ? FxThumbs.img('region', 'wet', { variant, w: 64, h: 40, zoom: 3.5 }) : null);
    const pre = h('div', { class: 'wet-presets', role: 'radiogroup', 'aria-label': 'Wet floor' }, ...WET_PRESETS.map((p) => h('button', { class: 'wet-preset', dataset: { v: p.id }, role: 'radio', 'aria-label': p.label, onclick: () => cmd({ ...p.v }) }, pic(p.id), h('span', {}, p.label))));
    // the GM's own looks: a second row of them, and "+" at its end
    const looks = () => (O.looks ? O.looks() || [] : []).filter((l) => l && l.name && l.v);
    const keep = (list) => ts.settings({ wetLooks: list });
    const named = async (title, was, ok) => String((await askText(title, was, { ok, placeholder: 'Neon alley' })) || '').replace(/\s+/g, ' ').trim().slice(0, 18);
    const add = h('button', { class: 'wet-preset add', 'aria-label': 'Keep this look', 'data-tip': 'Keep this look for other maps', onclick: async () => {
      if (looks().length >= WET_OWN_MAX) { toast(`${WET_OWN_MAX} looks of your own are the most. Right-click one to delete it.`); return; }
      const name = await named('Name this look', '', 'Save');
      if (!name) return;
      const v = Object.fromEntries(WET_KEYS.map((k) => [k, wetVal(now(), k)]));
      await keep([...looks().filter((l) => l.name !== name), { name, v }]);
      toast(`${name} saved with your looks`);
    } }, iconEl('plus'));
    const ownTile = (l) => h('button', { class: 'wet-preset own', dataset: { v: `own:${l.name}` }, role: 'radio', 'aria-label': l.name, 'data-tip': 'Your own look. Right-click to rename or delete it', onclick: () => cmd({ mwob: 0, mwsp: 1, ...l.v }), // (a look kept before Wobble or its Speed was there: still, at 1×)
      oncontextmenu: (e) => { e.preventDefault(); openMenu(e.clientX, e.clientY, [{ header: l.name },
        { icon: 'pencil', label: 'Rename …', action: async () => { const n = await named('Rename this look', l.name, 'Rename'); if (n && n !== l.name) keep(looks().filter((x) => x.name !== n).map((x) => (x.name === l.name ? { ...x, name: n } : x))); } },
        { icon: 'trash', label: 'Delete this look', danger: true, action: () => { const before = looks().slice(); keep(before.filter((x) => x.name !== l.name)); toast(`${l.name} deleted`, { undo: () => keep(before) }); } }]); } },
    pic(wetThumb(l.v)), h('span', {}, l.name));
    const own = h('div', { class: 'wet-own', role: 'radiogroup', 'aria-label': 'Your own looks' }, add);
    let ownSig = null;
    bind(() => {
      const L = looks(); const sig = JSON.stringify(L);
      if (sig !== ownSig) { const first = ownSig === null; ownSig = sig; own.replaceChildren(...L.map(ownTile), add); if (!first && folded) folded(); } // (a row more or less: the card grew or shrank)
      const o = now(); const on = wetPreset(o);
      for (const b of pre.children) { b.classList.toggle('on', b.dataset.v === on); b.setAttribute('aria-checked', b.dataset.v === on); }
      for (const b of own.children) { if (b === add) continue; const l = L.find((x) => `own:${x.name}` === b.dataset.v); const m = !!l && wetIs(o, l.v); b.classList.toggle('on', m); b.setAttribute('aria-checked', m); }
    });
    const col = UI.colour({ class: 'os-fxcolor wet-color', value: now().color || '#46c85a', 'aria-label': 'The colour it mirrors' });
    col.addEventListener('input', () => send('live-wet-color', { color: col.value.toLowerCase() }));
    bind(() => { col.hidden = now().sees !== 'colour'; if (document.activeElement !== col && now().color) col.value = now().color; });
    const lies = O.lies ? [h('div', { class: 'ctl-label wet-lies-l' }, 'Layout'), h('div', { class: 'row wet-lies' }, seg({ options: [{ value: 'grid', label: 'Grid' }, { value: 'puddles', label: 'Puddles' }], get: () => now().lies || 'grid', set: (v) => cmd({ lies: v }) }))] : [];
    if (lies.length) bind(() => { const on = !!O.lies(); for (const e of lies) e.hidden = !on; });
    // a main slider, the arrow that opens its details, and the details
    const grp = (id, main, det) => {
      main.classList.add('wet-main');
      const chev = h('button', { class: 'wet-chev', 'aria-label': `${main.querySelector('.ctl-label').textContent}: its details`, onclick: () => { wetOpen = wetOpen === id ? '' : id; paint(); if (folded) folded(); } });
      const box = h('div', { class: 'wet-det stack' }, ...det);
      return { id, chev, box, el: h('div', { class: 'wet-grp', dataset: { g: id } }, h('div', { class: 'wet-head' }, main, chev), box) };
    };
    const groups = [
      grp('water', sl('Water', 'amount', 0, 1), [...lies, sl('Damp film', 'film', 0, 1), sl('Ripples', 'ripple', 0, 1), sl('Ripple speed', 'speed', 0.3, 2.5, times)]),
      grp('refl', sl('Reflection', 'refl', 0, 1), [h('div', { class: 'ctl-label' }, 'Reflects'),
        h('div', { class: 'row wet-sees' }, seg({ options: [{ value: 'map', label: 'Map' }, { value: 'lights', label: 'Lights' }, { value: 'colour', label: 'Colour' }], get: () => now().sees || 'map', set: (v) => cmd({ sees: v }) }), col),
        sl('Transparency', 'clear', 0, 1), sl('Dark ground', 'dark', 0, 1), sl('Wobble', 'mwob', 0, 1), wobSp]), // (8 Dec 2026: the mirror ripples, the floor stays sharp; its Speed)
      grp('glow', sl('Glow', 'glow', 0, 2), [h('div', { class: 'ctl-label' }, 'Streaks'),
        h('div', { class: 'row wet-dir' }, seg({ options: [{ value: 'down', label: 'Down' }, { value: 'both', label: 'Both ways' }, { value: 'round', label: 'Round' }], get: () => now().streaks || 'down', set: (v) => cmd({ streaks: v }) })),
        sl('Moving bands', 'bands', 0, 1), sl('Streak length', 'len', 0.5, 3), sl('Streak width', 'width', 0.5, 2.5), sl('Grain', 'grain', 0, 1), sl('Broken', 'broken', 0, 1)]),
      grp('drops', sl('Drops', 'drip', 0, 1, (v) => (v < 0.025 ? 'None' : v < 0.175 ? 'A few drips' : v < 0.325 ? 'Drips' : v < 0.525 ? 'Light rain' : v < 0.825 ? 'Rain' : 'Heavy rain')), [sl('Drop size', 'drop', 0.15, 0.9, (v) => (FXDATA.current().grid.unit === 'm' ? `${Math.round(v * 20) / 10} m` : `${Math.round(v * 50) / 10} ft`)), sl('Drop strength', 'dropStr', 0, 2)]),
    ];
    const paint = () => { for (const g of groups) { const on = wetOpen === g.id; g.el.classList.toggle('open', on); g.box.hidden = !on; g.chev.replaceChildren(iconEl(on ? 'chevron-up' : 'chevron-down')); g.chev.setAttribute('aria-expanded', on); } };
    paint();
    return h('div', { class: 'stack wet-card' }, pre, own, ...groups.map((g) => g.el));
  }
  return { create, wetCard, dropCard, sceneLooks, scenePic, WET_PRESETS, wetPreset, wetIs };
})();
