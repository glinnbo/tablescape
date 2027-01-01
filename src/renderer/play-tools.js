// Play tools on the GM screen:
//   Tokens  drop NPCs with a click: numbered copies, 5e sizes, hidden if you like
//   Point   ping, laser pointer, spotlight, ruler
//   Sketch  chalk (fades), pen (stays with the map), eraser (the tool is still called 'draw' inside)
//   Marks   pins, crosses, numbers (each can say something), labels, counters; on the table or only for the GM
//           (Third Builder, third-marks-tool: Text from Draw and the Map notes joined the Marker tool)
//   Timer   countdowns on the TV, normal or dramatic
//   and the round counter ("Next round" moves spell areas and counters along).
// gm-play.js owns the canvas input; it hands the pointer to these tools and asks them for popovers and cards.
'use strict';

const PlayTools = (() => {
  const { h, iconEl, $, toast, openMenu, askText, Thumbs, clamp, round } = UI;
  const ts = window.ts;

  const SIZES = [
    { id: 'tiny', label: 'Tiny', short: 'T', cells: 0.5 },
    { id: 'small', label: 'Small', short: 'S', cells: 1 }, // (Glinn's rule: the Small and Medium buttons both stay; the readouts below name the one size Small / Medium, YD31)
    { id: 'medium', label: 'Medium', short: 'M', cells: 1 },
    { id: 'large', label: 'Large', short: 'L', cells: 2 },
    { id: 'huge', label: 'Huge', short: 'H', cells: 3 },
    { id: 'garg', label: 'Gargantuan', short: 'G', cells: 4 },
  ];
  const sizeName = (cells) => ({ 0.5: 'Tiny', 1: 'Small / Medium', 2: 'Large', 3: 'Huge', 4: 'Gargantuan' }[cells] || `${cells} cells`);
  const sizeShort = (cells) => ({ 0.5: 'T', 1: 'S/M', 2: 'L', 3: 'H', 4: 'G' }[cells] || String(cells)); // 4.10: the compact toolbar
  const INK = [
    { hex: '#ffffff', label: 'White chalk' }, { hex: '#e3963e', label: 'Torch' }, { hex: '#e4675e', label: 'Red' },
    { hex: '#f2d14b', label: 'Yellow' }, { hex: '#5cc382', label: 'Green' }, { hex: '#6fb4ff', label: 'Blue' },
    { hex: '#b98cff', label: 'Violet' }, { hex: '#17181c', label: 'Black' },
  ];
  const WIDTHS = [{ id: 'thin', in: 0.05, label: 'Thin' }, { id: 'mid', in: 0.1, label: 'Medium' }, { id: 'thick', in: 0.22, label: 'Thick' }];
  const TEXT_SIZES = [{ id: 's', in: 0.32, label: 'Small' }, { id: 'm', in: 0.5, label: 'Medium' }, { id: 'l', in: 0.85, label: 'Large' }];
  const TIMES = [10, 30, 60, 120, 300, 600];
  const POINT_MODES = ['ping', 'laser', 'spot', 'measure'];
  const DRAW_MODES = ['chalk', 'pen', 'erase']; // (Third Builder (third-marks-tool): Text moved to Marks)

  function create(ctx) {
    const { ui, cmd, send, undoable } = ctx;
    const S = () => ctx.state();
    const view = () => ctx.view();
    const map = () => (S() ? S().map : null);
    const grid = () => map().grid;
    const zoom = () => map().view.zoom;
    const c = () => ctx.ctl;
    const uid = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

    // ---------- preferences (remembered between sessions) ----------
    const prefs = {
      tok: { brush: null, size: 'medium', hidden: false, number: true, tag: 'off', recent: [], sizes: {}, sizeDef: null }, // (YD22: sizes, the last size of each picture; sizeDef, a new picture's: Options → Tokens)
      point: { mode: 'ping', spotR: 7, spotDim: 0.85, rule: null, ring: true, share: true }, // (YI37.1: rule null: the ruleset's own diagonals, until the GM picks one)
      draw: { mode: 'chalk', color: '#ffffff', width: 'mid', textSize: 'm' },
      mark: { mode: 'marker', shape: 'pin', color: '#e3963e', label: 'Counter', value: 3, auto: null, text: '', me: false, ink: '#ffffff' }, // (Third Builder (third-marks-tool): text, me = Only me, ink = a label's colour)
      timer: { mode: 'dramatic', seconds: 30, label: '', sound: true, side: 'right' },
    };
    try {
      const p = JSON.parse(localStorage.getItem('playPrefs') || 'null');
      if (p) for (const k of Object.keys(prefs)) if (p[k]) Object.assign(prefs[k], p[k]);
      // 2.2: notes have their own tool (Build → Notes); a new counter only moves on Next round when ticked
      if (prefs.mark.mode === 'note') prefs.mark.mode = 'marker';
      if (prefs.draw.mode === 'text') { prefs.draw.mode = 'chalk'; prefs.mark.mode = 'label'; } // (Third Builder (third-marks-tool): Text is a kind of mark now)
      if (localStorage.getItem('markAuto22') !== '1') { prefs.mark.auto = null; localStorage.setItem('markAuto22', '1'); }
      // Prototype 30: new tokens come without a name tag (a choice remembered from Beta 4.7 kept showing names); Options → Tokens → New tokens still sets it
      if (localStorage.getItem('tokTagOff30') !== '1') { prefs.tok.tag = 'off'; localStorage.setItem('tokTagOff30', '1'); }
    } catch {}
    if (!prefs.tok.sizeDef) prefs.tok.sizeDef = prefs.tok.size || 'medium'; // (YD22: until Options sets it, the size there was the one size for all)
    if (!prefs.tok.sizes || typeof prefs.tok.sizes !== 'object') prefs.tok.sizes = {};
    if (prefs.point.rule === 'phb' && !prefs.point.ruleSet) prefs.point.rule = null; // (YI37.1: the old default, never picked: the ruleset decides)
    if (prefs.mark.byJ) { prefs.mark.me = false; prefs.mark.byJ = false; } // (UI audit VF6: J's "Only me" does not come back with the next start)
    Object.assign(ui, prefs, { selMark: null });
    const ruleNow = () => ui.point.rule || (S() && FXDATA.rulesOf(S().settings && S().settings.rules).diag) || 'phb'; // (YI37.1)
    let ruleTold = null;
    const tellRuler = () => { try { if (!S() && !ui.point.rule) return; const rule = ruleNow(); if (window.ts && window.ts.players && rule !== ruleTold) { ruleTold = rule; window.ts.players('ruler', { rule }); } } catch { /* */ } }; // (12 Dec 2026: the phones' Aim measures as the ruler does)
    tellRuler();
    let pickedByHand = false; // (VF6) the picked mark was picked by a click on it, not just placed
    // 4.10: Options → Tokens
    const tokSet = () => { const st = S(); return (st && st.settings && st.settings.tokens) || { pic: Geom.PIC_DEFAULT, snap: true }; };
    const snapOn = () => tokSet().snap !== false;
    const save = () => { try { localStorage.setItem('playPrefs', JSON.stringify(Object.fromEntries(Object.keys(prefs).map((k) => [k, ui[k]])))); } catch {} };

    // Beta 3.11: on a world or regional map (the atlas) the Mark tool also sets places and draws routes
    const onAtlas = () => { const st = S(); return !!(st && st.atlas && st.atlas.maps.some((x) => x.id === st.editMapId)); };
    const markMode = () => (ui.mark.mode === 'counter' ? 'counter' : ui.mark.mode === 'label' ? 'label' : onAtlas() && (ui.mark.mode === 'place' || ui.mark.mode === 'route') ? ui.mark.mode : 'marker');
    let routeId = null; // the route being drawn: every click adds a point
    const routeNow = () => (routeId && map() ? map().marks.find((m) => m.id === routeId && m.kind === 'route') || null : null);
    function routeEnd() { if (!routeId) return false; const id = routeId; routeId = null; if (map() && map().marks.some((m) => m.id === id)) selectMark(id); ctx.refreshPop(); return true; } // (picked once it is done: its card would lie in the way of the next click)
    let lastDown = { t: -1e9, x: 0, y: 0 }; // (audit 25 Dec 2026: a pointer event does not count clicks (e.detail is 0), as in the Map table)
    async function routeClick(pt, e) {
      const twice = e.timeStamp - lastDown.t < 400 && Math.hypot(e.clientX - lastDown.x, e.clientY - lastDown.y) < 6;
      lastDown = twice ? { t: -1e9, x: 0, y: 0 } : { t: e.timeStamp, x: e.clientX, y: e.clientY };
      if (twice) { routeEnd(); return; } // (a double click ends it)
      const at = e.altKey ? pt : Geom.snap(grid(), pt.x, pt.y, 1);
      const r = routeNow();
      if (r) { cmd('mark.route', { id: r.id, x: at.x, y: at.y, coalesce: `route-${r.id}` }); return; }
      const res = await cmd('mark.add', { kind: 'route', x: at.x, y: at.y, color: ui.mark.color });
      if (res && res.selected) { routeId = res.selected; if (ui.selMark) selectMark(null); ctx.refreshPop(); }
    }
    const markOf = (id) => (map() && id ? map().marks.find((m) => m.id === id) || map().draw.find((d) => d.id === id && d.kind === 'text') || null : null);
    const isText = (m) => m && m.kind === 'text';
    function selectMark(id) {
      ui.selMark = id;
      view().setSelectedMark(id);
      ctx.placeCard();
    }
    // Third Builder (third-marks-tool): one Marks tool. What the next click places (a kind) and who sees it (On the table / Only me)
    const KINDS = [
      { id: 'pin', label: 'Pin', icon: 'map-pin', tip: 'A pin; it can say something' },
      { id: 'x', label: 'Cross', icon: 'x', tip: 'A cross; it can say something' },
      { id: 'dot', label: 'Number', icon: 'circle-number-1', tip: 'Numbered: 1, 2, 3 …; it can say something' },
      { id: 'label', label: 'Label', icon: 'typography', tip: 'Words on the map' },
      { id: 'counter', label: 'Counter', icon: 'plus-minus', tip: 'A number that counts, e.g. rounds until the ritual completes' }];
    const ATLAS_KINDS = [
      { id: 'place', label: 'Place', icon: 'flag', tip: 'A named place: it can lead to a regional map, and bring a note or a handout' },
      { id: 'route', label: 'Route', icon: 'route', tip: 'A path from click to click; its length shows in its label' }];
    const markKind = () => { const m = markMode(); return m === 'marker' ? (['pin', 'x', 'dot'].includes(ui.mark.shape) ? ui.mark.shape : 'pin') : m; };
    function setMarkKind(v) {
      if (v !== 'route') routeEnd();
      if (['pin', 'x', 'dot'].includes(v)) { ui.mark.mode = 'marker'; ui.mark.shape = v; } else ui.mark.mode = v;
      save(); ctx.refreshPop();
    }
    function noteMode() { routeEnd(); ui.mark.mode = 'label'; ui.mark.me = true; ui.mark.byJ = true; save(); } // (J: a note only you see)
    // N7 (open point): X after J: marks go on the table again (J's "only me" stayed for every mark after it)
    function tableMarks() { if (ui.mark.byJ) { ui.mark.me = false; ui.mark.byJ = false; save(); } }
    // old names still on a hotbar or the rail: Draw → Text and Map notes open Marks
    // (UI audit VF6: Marks opened by its tile, the Hotbar or the search: J's "Only me" is over, as with X)
    const leaveNoteMode = (t) => { if (t === 'mark') tableMarks(); };
    const normTool = (t, mode) => (t === 'draw' && mode === 'text' ? ['mark', 'label'] : t === 'notes' ? ['mark', 'label'] : [t, mode]);
    const isMe = (m) => m.kind === 'note' || !!m.hidden;
    // who sees it: hidden for the others; a label for Only me becomes a note, and a note on the table a label (mapstate)
    async function setWho(m, me) {
      const r = await cmd(isText(m) ? 'draw.update' : 'mark.update', { id: m.id, hidden: me, ...(isText(m) ? { asNote: me } : m.kind === 'note' ? { asLabel: !me } : {}) });
      if (r && r.selected && ui.selMark === m.id) selectMark(r.selected);
    }
    const markName = (m) => (isText(m) || m.kind === 'note' ? m.text : m.kind === 'counter' ? `${m.label}: ${m.value}` : m.kind === 'dot' ? (m.text ? `${m.n} · ${m.text}` : `Number ${m.n}`)
      : m.kind === 'place' ? m.title : m.kind === 'route' ? (m.title || 'Route') : (m.text || (m.kind === 'x' ? 'Cross' : 'Pin')));
    const markIcon = (m) => (isText(m) ? 'typography' : { pin: 'map-pin', x: 'x', dot: 'circle-number-1', counter: 'plus-minus', note: 'note', place: 'flag', route: 'route' }[m.kind] || 'map-pin');
    const allMarks = () => (map() ? [...map().marks.filter((m) => onAtlas() || (m.kind !== 'place' && m.kind !== 'route')), ...map().draw.filter((d) => d.kind === 'text')] : []);
    let markTextEl = null; // the Text box of the Marks panel (emptied once its words are on the map)
    const swatchRow = (get, set, list = INK) => {
      const wrap = h('div', { class: 'swatches color-row' });
      for (const col of list) wrap.append(h('button', { class: 'swatch', style: `background:${col.hex}`, dataset: { v: col.hex }, 'aria-label': col.label, 'data-tip': col.label, onclick: () => set(col.hex) }));
      const pick = UI.colour({ 'aria-label': 'Any colour', oninput: (e) => set(e.target.value) });
      const box = h('label', { class: 'swatch pick', 'data-tip': 'Any colour' }, iconEl('palette'), pick);
      wrap.append(box);
      c().bind(() => {
        const v = get();
        let preset = false;
        for (const b of wrap.querySelectorAll('button.swatch')) { const on = b.dataset.v === v; b.classList.toggle('on', on); preset = preset || on; }
        box.classList.toggle('on', !preset);
        box.style.background = preset ? '' : v;
      });
      return h('div', { class: 'ctl' }, h('span', { class: 'ctl-label' }, 'Colour'), wrap);
    };

    // =====================================================================
    // Tokens
    // =====================================================================
    let libTokens = []; let libAt = 0;
    async function loadLibTokens() {
      if (Date.now() - libAt < 3000) return; // (4.7: the List window asks often)
      libAt = Date.now();
      try { libTokens = (await ts.library('list')).filter((it) => it.cat === 'tokens'); } catch { libTokens = []; }
      ctx.refreshPop();
    }
    if (ts.onEvent) ts.onEvent((e) => { if (e && e.kind === 'library' && libAt) { libAt = 0; loadLibTokens(); } }); // (YR18: the Library changed: at once)
    const tokenCells = (id = ui.tok.size) => (SIZES.find((x) => x.id === id) || SIZES[2]).cells;
    // (YD22) the size follows the token in hand: each picture keeps the size it was last placed at; a new one the Options' size
    const sizeFor = (p) => (p && ui.tok.sizes[p]) || ui.tok.sizeDef || 'medium';
    const keepSize = (p) => { if (!p) return; delete ui.tok.sizes[p]; ui.tok.sizes[p] = ui.tok.size; const ks = Object.keys(ui.tok.sizes); for (const k of ks.slice(0, Math.max(0, ks.length - 300))) delete ui.tok.sizes[k]; };
    function setTokenBrush(it) {
      partyArmed = false;
      ui.tok.size = sizeFor(it.path);
      const url = it.url || UI.pathToUrl(it.path);
      ui.tok.brush = { path: it.path, name: it.name, kind: it.kind || 'image', url };
      ui.tok.recent = [ui.tok.brush, ...(ui.tok.recent || []).filter((b) => b.path !== it.path)].slice(0, 8);
      save();
      if (ui.tool !== 'token') ctx.setTool('token');
      ctx.openPop('token');
      updateGhost();
    }
    // (25 Dec 2026) a token without a picture: a coloured disc, numbered by itself. The name is for the next ones placed
    let plainName = '';
    function setPlain(hex) {
      partyArmed = false;
      if (!(ui.tok.brush && ui.tok.brush.plain)) ui.tok.size = sizeFor('plain');
      ui.tok.brush = { plain: hex, path: 'plain', name: PlainTokens.labelOf(hex), kind: 'image', url: PlainTokens.url(hex) };
      save();
      if (ui.tool !== 'token') ctx.setTool('token');
      ctx.openPop('token');
      updateGhost();
    }
    const plainNext = (hex) => PlainTokens.next(map() && map().layers, hex);
    const plainWho = (hex) => `${plainName || PlainTokens.labelOf(hex)} ${plainNext(hex)}`;
    // YD4 (UX audit, 12 Dec 2026): a hero's token goes on the map once. A character's token on this map: one with the
    // picture of its card's Map token (or its Fight picture), as main's charTokOwner finds it
    const normPath = (p) => String(p || '').replace(/\//g, '\\').toLowerCase();
    const charOfTok = (path) => { const n = normPath(path); return n ? (S().chars || []).find((c) => [c.token, c.fight].some((x) => x && normPath(x.path) === n)) || null : null; };
    const tokOfChar = (ch) => { const m = map(); if (!m || !ch) return null; const own = [ch.token, ch.fight].filter(Boolean).map((x) => normPath(x.path)); return m.layers.find((l) => l.role === 'token' && l.player !== false && own.includes(normPath(l.path))) || null; };
    const onMapTok = (path) => tokOfChar(charOfTok(path));
    // YU2 (UX audit, 12 Dec 2026): All here: the next click places the party (the characters here tonight, those not on
    // this map yet) in a cluster around it, one undo step. The map's wheel (Place → The party) places it at once.
    let partyArmed = false;
    const partyMissing = () => (S().chars || []).filter((c) => c.here && c.token && !tokOfChar(c));
    function armParty() {
      if (!map()) return false;
      if (!partyMissing().length) { toast((S().chars || []).some((c) => c.here && c.token) ? 'The party is all on this map' : 'No party tokens yet: they come from the character cards', { ms: 2200 }); return false; }
      partyArmed = true;
      ui.tok.group = 'party';
      if (ui.tool !== 'token') ctx.setTool('token');
      ctx.openPop('token');
      updateGhost();
      return true;
    }
    const onHex = () => !!(map() && Geom.isHex(grid())); // (4.1)
    // free squares around a spot, nearest first: none under a token
    function freeCells(pt, n) {
      const g = grid(); if (Geom.isHex(g)) { const V0 = view(); return Geom.hexFree(g, pt, 1, map().layers.filter((l) => l.role === 'token').map((l) => ({ ...((V0 && V0.trv && V0.travelShown && V0.travelShown(l.id)) || { x: l.x, y: l.y }), size: l.size })), n); } // (4.1)
      const s = g.size; const c0 = Geom.snap(g, pt.x, pt.y, 1); const a0 = Geom.toLocal(g, c0.x, c0.y);
      const V = view(); const toks = map().layers.filter((l) => l.role === 'token').map((l) => { const sh = V && V.trv && V.travelShown ? V.travelShown(l.id) : null; const p = sh || l; return { a: Geom.toLocal(g, p.x, p.y), r: ((l.size || 1) * s) / 2 }; }); // (audit TOKEN-2: where they show)
      const taken = (a) => toks.some((q) => Math.abs(q.a.u - a.u) < q.r + s * 0.45 && Math.abs(q.a.v - a.v) < q.r + s * 0.45); // (the square overlaps the token's)
      const seen = new Set(); const out = [];
      for (let ring = 0; ring <= 8 && out.length < n; ring++) {
        const cand = [];
        for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
          const w = Geom.fromLocal(g, a0.u + i * s, a0.v + j * s); const p = Geom.snap(g, w.x, w.y, 1);
          const k = `${Math.round(p.x * 1000)},${Math.round(p.y * 1000)}`;
          if (seen.has(k)) continue;
          seen.add(k); cand.push(p);
        }
        cand.sort((p, q) => Math.hypot(p.x - c0.x, p.y - c0.y) - Math.hypot(q.x - c0.x, q.y - c0.y));
        for (const p of cand) { if (out.length >= n) break; const a = Geom.toLocal(g, p.x, p.y); if (!taken(a)) { out.push(p); toks.push({ a, r: s / 2 }); } }
      }
      return out;
    }
    async function placeParty(pt) {
      partyArmed = false;
      const list = partyMissing();
      if (!map() || !list.length) { updateGhost(); ctx.refreshPop(); return null; }
      const at = freeCells(pt, list.length);
      const key = `party-${Date.now()}`; const mapId = S().editMapId;
      const hidden = !!ui.tok.hidden; // (Glinn 25 Dec 2026: Place hidden counts for the party too)
      let n = 0; let added = 0; let step = null; const back = [];
      for (let i = 0; i < list.length && i < at.length; i++) {
        // (Glinn, 17 Dec 2026: one token a hero on a stack) one on another floor comes here instead of a second one
        const h = await cmd('hero.here', { path: list[i].token.path, x: at[i].x, y: at[i].y, hide: hidden });
        if (h && h.moved) { n += 1; if (h.undo) back.push(h.undo); continue; }
        const r = await cmd('layer.add', { path: list[i].token.path, role: 'token', x: at[i].x, y: at[i].y, size: 1, hidden, tag: ui.tok.tag || 'off', coalesce: key, held: true, stepLabel: 'The party' });
        if (r && r.ok) { n += 1; added += 1; step = r.step; }
      }
      updateGhost(); ctx.refreshPop();
      if (n) toast(n === list.length ? `The party is here${hidden ? ', hidden' : ''}` : `${n} of ${list.length} placed${hidden ? ' hidden' : ''}: no more free ${onHex() ? 'hexes' : 'squares'}`, { ms: 2600, undo: async () => { let r = added ? await cmd('history.undo', { mapId, step }) : null; for (const u of back) { const q = await cmd(u.type, u.payload); if (!r) r = q; } return r; } }); // (audit 25 Dec 2026: its own step; it took back whatever was newest, or only sent the last hero back to their floor)
      return n;
    }
    // 4.7: the small panel shows the party's tokens and this chapter's Ready list; List … opens every token in a window of its own
    function tokenSources() {
      const groups = [];
      const party = (S().chars || []).filter((c) => c.here && c.token).map((c) => ({ path: c.token.path, name: c.name, kind: 'image', url: c.token.url }));
      if (party.length) groups.push(['The party', party, { party: true }]);
      const ch = ctx.ready.chapter();
      // (4.10.1: a token deleted from the library stays visible here, greyed, so its ✕ can take it off)
      if (ch) groups.push([`Ready · ${ch.name}`, ctx.ready.list('tokens').filter((t) => !party.some((x) => x.path === t.path)), { ready: true }]);
      return groups;
    }
    async function clearRecent() {
      const paths = [...(ui.tok.recent || []).map((b) => b.path), ...libTokens.filter((t) => t.recent >= 0).map((t) => t.path)];
      ui.tok.recent = [];
      save();
      for (const t of libTokens) if (paths.includes(t.path)) t.recent = -1;
      await ts.library('forget', { paths });
      ctx.refreshPop();
    }
    // Tokens → List: every token in the library; click: pick it up (the next click on the map places it), tick: ready
    const tokListDef = () => ({
      id: 'toklist', title: 'All tokens', icon: 'user-plus',
      tips: ['Click a token to pick it up: the next click on the map places it.', 'The tick puts it on this chapter\'s Ready list, or takes it off.',
        'The party\'s tokens come from their cards (Party folder).'],
      build: () => {
        loadLibTokens();
        const recentPaths = () => new Set((ui.tok.recent || []).map((b) => b.path));
        // (Speed 8, WH2: once for each state of the map, not once for each line of the list four times a second)
        let onMapFor = null; let onMapSet = new Set();
        const onMap = () => { const ls = map() ? map().layers : null; if (ls !== onMapFor) { onMapFor = ls; onMapSet = new Set(ls ? ls.filter((l) => l.role === 'token').map((l) => l.path) : []); } return onMapSet; };
        return PickList.build({
          bind: c().bind, round: true,
          items: () => libTokens,
          pathOf: PickList.pathOf, shortName: PickList.shortName, rootLabel: 'Tokens', memKey: 'tokens', // (4.11: its folders, all of them)
          shelves: [{ id: 'map', label: 'On this map', icon: 'map-2', has: (it) => onMap().has(it.path) }, { id: 'fav', label: 'Starred', icon: 'star', has: (it) => !!it.fav },
            { id: 'recent', label: 'Recent', icon: 'clock', has: (it) => it.recent >= 0 || recentPaths().has(it.path) }],
          pick: (it) => setTokenBrush(it),
          state: (it) => ({ on: !!(ui.tok.brush && ui.tok.brush.path === it.path), tip: `${it.name}: click to pick it up` }),
          ready: { chapter: () => ctx.ready.chapter(), has: (p) => ctx.ready.list('tokens').some((x) => x.path === p), toggle: (it, on) => (on ? ctx.ready.add('tokens', [{ path: it.path, name: it.name }]) : ctx.ready.remove('tokens', it.path)) },
          onFav: () => ctx.refreshPop(), // (YD18, YR42: the star the Starred group speaks of is drawn by PickList for every list with a Starred shelf)
          dragCat: 'tokens',
          empty: 'No tokens yet. Put PNG or WEBP tokens into the Tokens folder of your library.',
          foot: [c().btn('Add from PC', 'folder-plus', async () => { const r = await ts.library('import', { cat: 'tokens' }); if (r && r.ok) { libAt = 0; loadLibTokens(); toast(`${r.items.length} token${r.items.length === 1 ? '' : 's'} added`, { ms: 2000 }); } else if (r && r.error) toast(r.error, { kind: 'error' }); }, { kind: 'small', tip: 'Copy pictures from anywhere on this PC into Tokens' }),
            c().btn('Forget the recent ones', 'clock', () => clearRecent(), { kind: 'small ghost' })],
        });
      },
    });
    // (Beta 3.61) four groups stand at the panel's side: Ready (this chapter's), Party, Recent, Starred. A banner shows
    // the token in hand, the group's tokens lie in one tray; every token with its folders is in All tokens (the List)
    const TOK_GROUPS = [
      { value: 'ready', label: 'Ready', icon: 'checklist', tip: 'The tokens you ticked for this chapter' },
      { value: 'party', label: 'Party', icon: 'users', tip: 'The party\'s own tokens, from their cards' },
      { value: 'recent', label: 'Recent', icon: 'clock', tip: 'The tokens you picked last' },
      { value: 'starred', label: 'Starred', icon: 'star', tip: 'The tokens you starred in All tokens' },
      { value: 'plain', label: 'Plain', icon: 'circle-number-1', tip: 'A coloured disc with a number, no picture needed' }]; // (audit TOKEN-12, Glinn 17 Dec 2026: one All, the All tokens window with its folders; the side group All is gone)
    function tokenGroup(id) {
      if (id === 'party') return (S().chars || []).filter((c) => c.here && c.token).map((c) => ({ path: c.token.path, name: c.name, kind: 'image', url: c.token.url }));
      if (id === 'ready') return ctx.ready.chapter() ? ctx.ready.list('tokens') : [];
      if (id === 'starred') return libTokens.filter((t) => t.fav);
      if (id === 'all') return libTokens;
      if (id === 'plain') return [];
      const mine = ui.tok.recent || []; const has = new Set(mine.map((b) => b.path));
      return [...mine, ...libTokens.filter((t) => t.recent >= 0 && !has.has(t.path)).sort((x, y) => x.recent - y.recent)].slice(0, 15);
    }
    let tokSides = null;
    function buildTokenPop(o = {}) {
      loadLibTokens();
      // (opened afresh: the first group that has tokens, so the tray is never empty where another one has some)
      if (!TOK_GROUPS.some((g) => g.value === ui.tok.group)) ui.tok.group = 'ready';
      if (!o.again && ui.tok.group !== 'plain' && !tokenGroup(ui.tok.group).length) ui.tok.group = (TOK_GROUPS.find((g) => tokenGroup(g.value).length) || { value: ui.tok.group }).value;
      tokSides = { els: [c().sideTabs(TOK_GROUPS, () => ui.tok.group, (v) => { ui.tok.group = v; ctx.refreshPop(); }, { groups: true, cls: 'pop-groups tok-groups', again: o.again, label: 'Tokens' })] };
      const strip = h('div', { class: 'tok-strip' });
      c().bind(() => {
        const g = ui.tok.group; const ch = ctx.ready.chapter();
        // H1 (open point): nothing ready yet: every token instead, with the tick that gets one ready (no dead end)
        const own = tokenGroup(g);
        if (g === 'plain') { // (25 Dec 2026)
          const hex = ui.tok.brush && !partyArmed ? ui.tok.brush.plain : null;
          const sig = JSON.stringify(['plain', hex]);
          if (strip.dataset.sig === sig) return;
          const was = $('.tok-plain-name', strip);
          if (was && strip.dataset.sig.startsWith('["plain"')) { for (const b of strip.querySelectorAll('.tok-pick')) { const on = b.dataset.hex === hex; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); } strip.dataset.sig = sig; return; } // (the name being typed stays)
          strip.dataset.sig = sig;
          strip.replaceChildren(h('div', { class: 'tok-group' }, h('span', { class: 'grow ellipsis' }, 'Plain')),
            h('div', { class: 'tok-row' }, PlainTokens.COLORS.map((c0) => h('button', { class: `tok-pick ${c0.hex === hex ? 'on' : ''}`, 'data-hex': c0.hex, 'aria-label': c0.label, 'aria-pressed': String(c0.hex === hex), onclick: () => setPlain(c0.hex) },
              h('img', { class: 'thumb loaded', alt: '', src: PlainTokens.url(c0.hex) }), h('span', { class: 'tok-name' }, c0.label)))),
            h('input', { type: 'text', class: 'tok-plain-name', value: plainName, maxlength: '60', placeholder: 'Name (optional)', 'aria-label': 'Name', spellcheck: 'false', oninput: (e) => { plainName = e.target.value.trim(); }, onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); } }));
          return;
        }
        const showAll = g === 'ready' && !own.length && !!ch && libTokens.length > 0;
        const ready = g === 'ready' && !showAll;
        const list = showAll ? libTokens : own;
        const rdy = new Set(ch ? ctx.ready.list('tokens').map((x) => x.path) : []);
        const party = g === 'party';
        const onMap = new Set(party ? list.filter((x) => onMapTok(x.path)).map((x) => x.path) : []);
        const sig = JSON.stringify([g, showAll, ch && ch.name, list.length, list.slice(0, 48).map((x) => [x.path, !!x.missing, rdy.has(x.path), onMap.has(x.path)]), ui.tok.brush && ui.tok.brush.path, partyArmed]);
        if (strip.dataset.sig === sig) return;
        strip.dataset.sig = sig;
        strip.innerHTML = '';
        const title = showAll ? 'All tokens' : ready ? (ch ? `Ready · ${ch.name}` : 'Ready') : g === 'party' ? 'The party' : g === 'recent' ? 'Recent' : g === 'all' ? 'All tokens' : 'Starred'; // (R5: one name: the side tab says Starred)
        strip.append(h('div', { class: 'tok-group' }, h('span', { class: 'grow ellipsis' }, title),
          ready && list.length ? h('button', { class: 'tg-clear', 'data-tip': 'Empty this chapter\'s Ready list', onclick: () => ctx.ready.clear('tokens') }, 'Clear') : null,
          party && list.length ? h('button', { class: `tg-clear tg-all ${partyArmed ? 'on' : ''}`, disabled: onMap.size >= list.length, 'data-tip': onMap.size >= list.length ? 'All of them are on this map' : 'The next click places the ones not on this map', onclick: () => { if (partyArmed) { partyArmed = false; updateGhost(); ctx.refreshPop(); } else armParty(); } }, 'All here') : null));
        const row = h('div', { class: `tok-row ${ready ? 'ready-row' : ''}` });
        // the tick (a span: the token itself is a button), as in All tokens
        const tick = (it) => (ch && !it.missing ? h('span', { class: `pl-tick ${rdy.has(it.path) ? 'on' : ''}`, role: 'button', 'aria-label': `Ready for ${ch.name}: ${it.name}`, 'data-tip': rdy.has(it.path) ? `Ready for ${ch.name}: click to take it off` : `Get it ready for ${ch.name}`,
          onclick: (e) => { e.stopPropagation(); if (rdy.has(it.path)) ctx.ready.remove('tokens', it.path); else ctx.ready.add('tokens', [{ path: it.path, name: it.name }]); } }, iconEl('check')) : null);
        for (const it of list.slice(0, 48)) {
          row.append(h('button', {
            class: `tok-pick ${!partyArmed && ui.tok.brush && ui.tok.brush.path === it.path ? 'on' : ''} ${it.missing ? 'missing' : ''} ${onMap.has(it.path) ? 'is-on-map' : ''}`, 'data-tip': it.missing ? `${it.name}: no longer in the library (✕ takes it off)` : onMap.has(it.path) ? `${it.name}: on the map. Click, then the map: they move there` : it.name, 'aria-label': it.name,
            onclick: () => (it.missing ? toast(`${it.name} is no longer in the library: ✕ takes it off the Ready list`, { ms: 3500 }) : setTokenBrush(it)),
          }, it.missing ? h('span', { class: 'miss-thumb' }, iconEl('alert-triangle')) : Thumbs.img(it.path, it.kind, it.thumb), h('span', { class: 'tok-name' }, it.name), // (YD31: on two lines)
          ready ? h('span', { class: 'ready-x', role: 'button', tabindex: '0', 'aria-label': `Take ${it.name} off the Ready list`, 'data-tip': 'Take it off the Ready list', onclick: (e) => { e.stopPropagation(); ctx.ready.remove('tokens', it.path); },
            onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); ctx.ready.remove('tokens', it.path); } } }, iconEl('x')) : tick(it), // (YS24.3: reached by Tab too)
          onMap.has(it.path) ? h('span', { class: 'tok-onmap', 'aria-label': 'On the map' }, iconEl('map-pin')) : null));
        }
        // (YD31) more than the tray shows: a last tile says how many, and opens All tokens
        if (list.length > 48) row.append(h('button', { class: 'tok-pick tok-more', 'data-tip': 'All tokens', onclick: () => { if (!ctx.panelOpen('toklist')) ctx.togglePanel(tokListDef()); } }, h('span', { class: 'tok-more-n' }, `+${list.length - 48}`), h('span', { class: 'tok-name' }, 'more')));
        if (!list.length) row.append(h('p', { class: `hint tok-empty ${ready ? 'ready-empty' : ''}` }, ready ? 'No tokens yet: All tokens → Add from PC' : g === 'party' ? 'No party tokens yet: they come from the character cards' : g === 'recent' ? 'No token picked yet: All tokens has every one' : g === 'all' ? 'No tokens yet: All tokens → Add from PC' : 'Nothing starred yet: the star in All tokens'));
        if (ready && ch) ctx.ready.drop(row, 'tokens');
        strip.append(row);
      });
      const listBtn = c().btn('All tokens', 'layout-grid', () => ctx.togglePanel(tokListDef()), { kind: 'small tok-all', tip: 'Every token, by folder: click one to pick it up, tick it to have it ready here' });
      c().bind(() => listBtn.classList.toggle('on', !!ctx.panelOpen('toklist')));
      // the banner: what the next click on the map places
      const cap = h('div', { class: 'cap' });
      const ban = h('div', { class: 'os-prev pop-ban tok-ban' });
      c().bind(() => {
        const b = ui.tok.brush; const sz = SIZES.find((x) => x.id === ui.tok.size) || SIZES[2]; const size = FXDATA.current().squares && sz.cells >= 1 ? onHex() ? Geom.hexWord(sz.cells) : `${sz.cells} × ${sz.cells}` : sizeName(sz.cells); // (5 Dec 2026, the review: squares under Cyberpunk RED; YD31: one name for 1 × 1, Small / Medium)
        const n = partyArmed ? partyMissing().length : 0;
        const moves = !partyArmed && b && onMapTok(b.path); // (YD4: a hero already on the map moves there)
        const text = partyArmed ? `a click places ${n}${ui.tok.hidden ? ' · hidden' : ''}` : moves ? 'a click moves them' : b ? ['a click', size, ui.tok.hidden ? 'hidden' : null].filter(Boolean).join(' · ') : 'pick one below, or in All tokens';
        const who = b && (b.plain ? plainWho(b.plain) : b.name);
        const sig = JSON.stringify([partyArmed, b && b.path, b && b.plain, who, text, !!ui.tok.hidden]);
        if (ban.dataset.sig === sig) return;
        ban.dataset.sig = sig; ban.dataset.path = !partyArmed && b ? b.path : '';
        cap.replaceChildren(h('b', { class: 'ellipsis' }, partyArmed ? 'All here' : b ? who : 'No token in hand'), text);
        // (YU17.2) Place hidden one click away, on the banner (the switch under More stays)
        const hid = !!ui.tok.hidden;
        const eye = h('span', { class: 'pop-ban-btn' }, h('button', { class: `btn small tok-hide-eye ${hid ? 'on' : ''}`, 'aria-label': 'Place hidden', 'aria-pressed': String(hid), 'data-tip': hid ? 'Placed hidden: the players don\'t see it yet. Click to place it seen' : 'Place hidden',
          onclick: () => { ui.tok.hidden = !ui.tok.hidden; save(); ctx.refreshPop(); updateGhost(); } }, iconEl(hid ? 'eye-off' : 'eye')));
        ban.replaceChildren(partyArmed ? h('span', { class: 'pop-ban-none' }, iconEl('users')) : b && b.plain ? h('img', { class: 'thumb loaded', alt: '', src: PlainTokens.url(b.plain, plainNext(b.plain)) }) : b ? Thumbs.img(b.path, b.kind) : h('span', { class: 'pop-ban-none' }, iconEl('user')), eye, cap);
      });
      const count = h('span', { class: 'grow hint' });
      c().bind(() => { const n = map() ? map().layers.filter((l) => l.role === 'token').length : 0; count.textContent = n ? `${n} token${n === 1 ? '' : 's'} on this map` : 'No tokens on this map yet'; });
      // (4.1) the sizes, named again when the map's cells change between squares and hexes
      let paintSize = null; const sizeSeg = () => c().seg({ label: 'Size', cls: 'seg-sizes named', options: SIZES.map((x) => ({ value: x.id, label: x.id === 'garg' ? 'Garg.' : x.label, tip: `${x.label}: ${onHex() ? Geom.hexWord(x.cells) : x.cells === 0.5 ? 'half a square' : `${x.cells} × ${x.cells} squares`}` })),
          // (5 Dec 2026) under a ruleset without size names (Cyberpunk RED): squares, one to four, no half
          ...(FXDATA.rulesOf(S().settings && S().settings.rules).squares ? { label: onHex() ? 'Hexes' : 'Squares', options: SIZES.filter((x) => x.cells >= 1).map((x) => ({ value: x.id, label: onHex() ? Geom.hexWord(x.cells).split(' ')[0] : `${x.cells} × ${x.cells}`, tip: onHex() ? (x.cells === 1 ? 'One hex' : `A vehicle or a big thing: ${Geom.hexWord(x.cells)}`) : x.cells === 1 ? 'One square' : `A vehicle or a big thing: ${x.cells} × ${x.cells} squares` })) } : {}),
          bind: (f) => { paintSize = f; f(); }, get: () => (FXDATA.rulesOf(S().settings && S().settings.rules).squares && ['tiny', 'small'].includes(ui.tok.size) ? 'medium' : ui.tok.size), set: (v) => { ui.tok.size = v; if (ui.tok.brush) keepSize(ui.tok.brush.path); save(); ctx.refreshPop(); updateGhost(); } });
      const sizeRow = h('div', {}); c().bind(() => { const k = onHex() ? 'hex' : 'sq'; if (sizeRow.dataset.k !== k) { sizeRow.dataset.k = k; sizeRow.replaceChildren(sizeSeg()); } else paintSize(); });
      return h('div', { class: 'stack tok-pop' },
        ban, strip, sizeRow,
        c().popFold('tokMore', 'More', // (audit TOKEN-12: Place hidden only as the banner's eye)
          // (YD19) the next token's name tag (the pref Options → Tokens → New tokens sets); all tokens on the map have a line of their own
          c().seg({ label: 'Name tag', cls: 'tag-next', options: [{ value: 'off', label: 'Off' }, { value: 'gm', label: 'Only me', tip: 'Under the token on your screen' }, { value: 'all', label: 'Players too', tip: 'On the table as well (not while the token is hidden)' }],
            get: () => ui.tok.tag || 'off', set: (v) => { ui.tok.tag = v; save(); ctx.refreshPop(); } }),
          allTags()),
        c().popFoot(count, listBtn));
    }
    // all tokens on this map at once: no name tags, mine only, or for the players too (one undo step)
    function allTags() {
      const set = (t) => {
        const list = map() ? map().layers.filter((l) => l.role === 'token') : [];
        if (!list.length) { toast('No tokens on this map yet.'); return; }
        cmd('layer.many', { patches: list.map((l) => ({ id: l.id, tag: t })), stepLabel: 'Name tags' });
        toast(t === 'off' ? 'Name tags off on this map' : t === 'gm' ? 'Name tags on your screen' : 'Name tags on the table too', { ms: 1800 });
      };
      return h('div', { class: 'ctl', 'data-tip': 'For all tokens on this map at once' }, h('span', { class: 'ctl-label' }, 'All on this map'), // (YD19: Name tag above is the next token's) // Third Builder (third-small-labels): D2, say what Off turns off
        h('div', { class: 'ctl-row tag-all' }, c().btn('Off', null, () => set('off'), { kind: 'small' }), c().btn('Only me', null, () => set('gm'), { kind: 'small' }), c().btn('Players too', null, () => set('all'), { kind: 'small' })));
    }
    // YD1: what a new token gets from the Tokens panel (size, hidden, numbers, snap), however it comes onto the map
    function tokenProps(pt, path) {
      const cells = tokenCells(path && !(ui.tok.brush && ui.tok.brush.path === path) ? sizeFor(path) : ui.tok.size); // (YD22: a token not in hand, dropped or from the Library: its own size)
      const p = snapOn() ? Geom.snap(grid(), pt.x, pt.y, cells) : pt; // (4.10: Options → Tokens can turn snapping off)
      return { x: p.x, y: p.y, size: cells, hidden: !!ui.tok.hidden, number: ui.tok.number, tag: ui.tok.tag || 'off' };
    }
    async function placeToken(pt) {
      if (partyArmed) { await placeParty(pt); return; }
      const b = ui.tok.brush;
      if (!b) { toast('Pick a token first.'); ctx.showPanel(tokListDef()); return; } // (N6: opens All tokens, never shuts it)
      if (b.plain) { // (25 Dec 2026)
        const r = await cmd('layer.add', { plain: b.plain, role: 'token', ...tokenProps(pt), ...(plainName ? { name: plainName } : {}) });
        if (r && r.ok) { keepSize('plain'); save(); ui.selected = r.selected; view().setSelected(r.selected); ctx.holdSheet(r.selected); ctx.placeCard(); updateGhost(); }
        return;
      }
      const was = onMapTok(b.path);
      if (was) { // YD4: a hero's token goes on the map once: the one there moves to the click
        const q = snapOn() ? Geom.snap(grid(), pt.x, pt.y, was.size || 1) : pt;
        const r = await cmd('layer.update', { id: was.id, x: q.x, y: q.y });
        if (r && r.ok !== false) { ui.selected = was.id; view().setSelected(was.id); ctx.holdSheet(was.id); ctx.placeCard(); }
        return;
      }
      if (charOfTok(b.path)) { // (Glinn, 17 Dec 2026: one token a hero on a stack) theirs on another floor comes here
        const q = tokenProps(pt, b.path); const h = await cmd('hero.here', { path: b.path, x: q.x, y: q.y });
        if (h && h.moved) { ui.selected = h.id; view().setSelected(h.id); ctx.holdSheet(h.id); ctx.placeCard(); toast(h.label, h.undo ? { undo: () => cmd(h.undo.type, h.undo.payload) } : { ms: 2600 }); return; }
      }
      const r = await cmd('layer.add', { path: b.path, role: 'token', ...tokenProps(pt) });
      if (r && r.ok) {
        keepSize(b.path); // (YD22)
        ui.tok.recent = [b, ...(ui.tok.recent || []).filter((x) => x.path !== b.path)].slice(0, 8);
        save();
        ui.selected = r.selected;
        view().setSelected(r.selected);
        ctx.holdSheet(r.selected); // YD2: only its ring; the sheet opens when it is clicked, so the next click places the next one
        ctx.placeCard();
        window.ts.library('touch', b.path);
      }
    }
    // a faint copy of the token under the pointer
    let ghost = null;
    let lastPt = null;
    function updateGhost(e) {
      if (e) lastPt = { x: e.clientX, y: e.clientY };
      const v = view();
      if (!v) return;
      if (!ghost) ghost = h('img', { class: 'token-ghost', alt: '' });
      const b = ui.tok.brush;
      const overToken = lastPt && document.elementsFromPoint(lastPt.x, lastPt.y).some((x) => x.classList && x.classList.contains('sv-token'));
      const show = ui.tool === 'token' && b && !partyArmed && lastPt && map() && !overToken && !ctx.dragging();
      if (!show) { ghost.style.display = 'none'; return; }
      if (ghost.parentNode !== v.marks) v.marks.append(ghost);
      const url = b.plain ? PlainTokens.url(b.plain, plainNext(b.plain)) : b.url;
      if (ghost.dataset.src !== url) { ghost.src = b.kind === 'video' ? '' : url; ghost.dataset.src = url; }
      const cells = tokenCells();
      const m = v.toMap(lastPt.x, lastPt.y);
      const p = snapOn() ? Geom.snap(grid(), m.x, m.y, cells) : m;
      const at = v.mapToPx(p.x, p.y);
      const d = Geom.tokenSpan(grid(), cells) * grid().size * zoom() * v.ppi * Geom.tokenPic(cells, tokSet().pic, 1); // (4.10: as big as its picture will be)
      Object.assign(ghost.style, { display: '', left: `${at.x}px`, top: `${at.y}px`, width: `${d}px`, height: `${d}px` });
      ghost.classList.toggle('hidden-tok', ui.tok.hidden);
    }

    // =====================================================================
    // Point: ping, laser, spotlight, ruler
    // =====================================================================
    let lastSend = 0;
    let spotLast = null;
    let spotTimer = 0;
    function sendSpot(pt) {
      const fresh = !spotLast;
      spotLast = { mapId: S().editMapId, kind: 'spot', x: pt.x, y: pt.y, r: ui.point.spotR, dim: ui.point.spotDim };
      ts.ping(spotLast);
      if (fresh && ctx.renderCtl) ctx.renderCtl(); // (Beta 3.15: its row under the preview)
      if (!spotTimer) spotTimer = setInterval(() => { if (spotLast) ts.ping(spotLast); }, 1000); // keep it alive while the pointer rests
    }
    function spotOff() {
      if (!spotLast) return;
      ts.ping({ mapId: spotLast.mapId, kind: 'spot', off: true });
      spotLast = null;
      clearInterval(spotTimer); spotTimer = 0;
      if (ctx.renderCtl) ctx.renderCtl();
    }
    function measureMsg(a, b, free, done) {
      tellRuler();
      const m = Geom.measure(grid(), a, b, ruleNow(), free);
      // (Beta 3.11: a map whose grid cells stand for something, "1 day of travel", measures in that)
      const label = grid().unit ? Geom.unitLabel(grid(), Math.round(m.cells * 10) / 10) : `${ruleNow() === 'real' && !Geom.isHex(grid()) ? '≈ ' : ''}${m.ft} ${m.unit}`;
      return { mapId: S().editMapId, kind: 'measure', a: m.a, b: m.b, ft: m.ft, label, ring: ui.point.ring, done: !!done, shared: !!ui.point.share }; // (YI37.3: shared: the GM's label shows an eye)
    }
    function showMeasure(msg) {
      if (ui.point.share || msg.off) ts.ping(msg); else view().measureIn(msg);
    }
    // (9 Dec 2026) Ruler on the map's wheel: it measures from where the wheel was opened to the pointer, whatever tool is
    // in hand; the next click sets its end, Esc takes it away
    let armed = null;
    function rulerFrom(pt) {
      rulerEnd(null);
      const key = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); ev.preventDefault(); rulerEnd(null); } };
      armed = { a: pt, key, mapId: S().editMapId };
      document.addEventListener('keydown', key, true);
      document.body.classList.add('ruler-armed');
      showMeasure(measureMsg(pt, pt, false, false));
    }
    function rulerEnd(pt, alt) {
      if (!armed) return false;
      const { a, key, mapId } = armed; armed = null;
      document.removeEventListener('keydown', key, true);
      document.body.classList.remove('ruler-armed');
      showMeasure(pt ? measureMsg(a, pt, !!alt, true) : { mapId, kind: 'measure', off: true }); // (audit 25 Dec 2026: taken off the map it was begun on, also when another one is open)
      return true;
    }
    function buildPointPop() {
      const opts = h('div', { class: 'stack' });
      c().bind(() => {
        const mode = `${ui.point.mode}${onHex() ? '|hex' : ''}`; if (opts.dataset.mode === mode) return;
        opts.dataset.mode = mode;
        opts.innerHTML = '';
        if (ui.point.mode === 'spot') {
          opts.append(
            c().slider({ label: 'Size of the light', min: 2, max: 24, step: 0.5, get: () => ui.point.spotR, set: (v) => { ui.point.spotR = v; save(); }, fmt: (v) => `${v}″` }),
            c().slider({ label: 'Darkness around it', min: 0.3, max: 0.97, step: 0.01, get: () => ui.point.spotDim, set: (v) => { ui.point.spotDim = v; save(); }, fmt: (v) => `${Math.round(v * 100)}%` }));
        } else if (ui.point.mode === 'measure') {
          opts.append(
            onHex() ? '' : c().seg({ label: 'Diagonals (ruler)', options: (({ cell: C, unit: u }) => [{ value: 'phb', label: `${C} ${u}`, tip: `Every square counts ${C} ${u}, also diagonally` }, { value: 'dmg', label: `${C}-${2 * C}-${C}`, tip: `Every second diagonal counts ${2 * C} ${u}` }, { value: 'real', label: 'Straight', tip: 'Straight-line distance' }])(Geom.unit()), // (5 Dec 2026, rulesets: 5 ft or 2 m a square; 9 Dec 2026, Glinn: no book titles of Wizards of the Coast on screen)
              get: () => ruleNow(), set: (v) => { ui.point.rule = v; ui.point.ruleSet = true; save(); tellRuler(); ctx.refreshPop(); } }),
            c().toggle({ label: 'Show a range ring around the start', get: () => ui.point.ring, set: (v) => { ui.point.ring = v; save(); } }),
            c().toggle({ label: 'Players see the ruler', get: () => ui.point.share, set: (v) => { ui.point.share = v; save(); } }));
        }
      });
      return h('div', { class: 'stack' },
        c().tiles([
          { id: 'ping', label: 'Ping', icon: 'target', tip: 'Click to ping, drag for a laser' },
          { id: 'laser', label: 'Laser', icon: 'pointer', tip: 'A red dot that follows the mouse' },
          { id: 'spot', label: 'Spotlight', icon: 'focus-2', tip: 'Darken the table except around the mouse' },
          { id: 'measure', label: 'Ruler', icon: 'ruler-measure', tip: `Measure in ${FXDATA.current().grid.unit === 'm' ? 'metres' : 'feet'}` }], () => ui.point.mode, (v) => setPointMode(v)),
        opts);
    }
    function setPointMode(v) {
      if (ui.point.mode === 'spot' && v !== 'spot') spotOff();
      ui.point.mode = v;
      save();
      document.body.dataset.pointMode = v;
      ctx.refreshPop();
    }

    // =====================================================================
    // Draw: chalk, pen, eraser (labels are in Marks)
    // =====================================================================
    const widthIn = () => (WIDTHS.find((w) => w.id === ui.draw.width) || WIDTHS[1]).in;
    const textIn = () => (TEXT_SIZES.find((w) => w.id === ui.draw.textSize) || TEXT_SIZES[1]).in;
    function buildDrawPop() { // (Third Builder (third-marks-tool): Sketch: Chalk, Pen, Erase; labels are in Marks)
      const extra = h('div', { class: 'stack' });
      c().bind(() => {
        if (extra.dataset.mode === ui.draw.mode) return;
        extra.dataset.mode = ui.draw.mode;
        extra.innerHTML = '';
        const m = ui.draw.mode;
        if (m === 'chalk' || m === 'pen') {
          extra.append(c().seg({ label: 'Line', options: WIDTHS.map((w) => ({ value: w.id, label: w.label })), get: () => ui.draw.width, set: (v) => { ui.draw.width = v; save(); } }));
        }
      });
      const count = h('span', { class: 'grow hint' });
      c().bind(() => { const n = map().draw.filter((d) => d.kind === 'pen').length; count.textContent = n ? `${n} line${n === 1 ? '' : 's'} on this map` : 'No lines on this map'; });
      return h('div', { class: 'stack' },
        c().tiles([
          { id: 'chalk', label: 'Chalk', icon: 'scribble', tip: 'Fades after a few seconds' },
          { id: 'pen', label: 'Pen', icon: 'ballpen', tip: 'Stays on the map' },
          { id: 'erase', label: 'Erase', icon: 'eraser', tip: 'Erase pen lines' }], () => ui.draw.mode, (v) => { ui.draw.mode = v; save(); ctx.refreshPop(); ctx.updateCursor(); }),
        swatchRow(() => ui.draw.color, (v) => { ui.draw.color = v; save(); ctx.refreshPop(); }),
        extra,
        c().sep(),
        c().row(count, c().btn('Clear', 'trash', () => undoable('draw.clear', { kinds: ['pen'] }), { kind: 'danger', tip: 'Remove every pen line from this map' })));
    }
    function flushChalk(d, end) {
      if (!d.buf.length && !end) return;
      ts.ping({ mapId: S().editMapId, kind: 'chalk', id: d.id, pts: d.buf, color: d.color, w: d.w, end: !!end });
      d.buf = [];
    }
    function flushPen(d) {
      if (!d.buf.length) return;
      const pts = d.buf;
      d.buf = [];
      cmd('draw.stroke', { id: d.id, color: d.color, w: d.w, pts, coalesce: d.id, soft: true }); // (Speed 5, WE1: only the new piece goes to the windows)
    }
    // pen lines the eraser touched on its way from a to b, in map inches (Third Builder (third-marks-tool): labels are no longer erased here)
    function drawAt(a, b, clientX, clientY) {
      const hits = [];
      const tol = 0.16 / zoom();
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const n = Math.max(1, Math.ceil(len / (tol / 2)));
      const samples = Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }));
      for (const d of map().draw) {
        if (d.kind !== 'pen') continue;
        const r = d.w / 2 + tol;
        let hit = false;
        for (let i = 0; i + 1 < d.pts.length && !hit; i += 2) {
          const x1 = d.pts[i]; const y1 = d.pts[i + 1];
          const x2 = i + 3 < d.pts.length ? d.pts[i + 2] : x1; const y2 = i + 3 < d.pts.length ? d.pts[i + 3] : y1;
          for (const p of samples) if (segDist(p.x, p.y, x1, y1, x2, y2) <= r) { hit = true; break; }
        }
        if (hit) hits.push(d.id);
      }
      return hits;
    }
    async function editText(d) {
      const text = await askText('Change the label', d.text, { ok: 'Save' });
      if (text == null) return;
      if (!text.trim()) undoable('draw.remove', { id: d.id }, 'Label removed');
      else cmd('draw.update', { id: d.id, text: text.trim() });
    }

    // =====================================================================
    // Marks (Toolbox, X; J: a note only you see). Third Builder (third-marks-tool): pins, crosses, numbers, labels, counters
    // (and places and routes on a world map) in one tool, one list, one Clear
    // =====================================================================
    function buildMarkPop() {
      const kinds = h('div', {});
      c().bind(() => {
        const atlas = onAtlas();
        if (kinds.dataset.atlas === String(atlas)) return;
        kinds.dataset.atlas = String(atlas);
        const t = c().tiles(atlas ? [...KINDS, ...ATLAS_KINDS] : KINDS, markKind, setMarkKind);
        t.classList.add('mk-kinds');
        kinds.replaceChildren(t);
      });
      const extra = h('div', { class: 'stack' });
      c().bind(() => {
        const k = markKind();
        const sig = `${k}|${ui.mark.auto}|${routeNow() ? 1 : 0}`;
        if (extra.dataset.sig === sig) return;
        extra.dataset.sig = sig;
        extra.innerHTML = '';
        markTextEl = null;
        if (k === 'pin' || k === 'x' || k === 'dot' || k === 'label') {
          markTextEl = h('input', { type: 'text', value: ui.mark.text || '', maxlength: k === 'label' ? '200' : '80', 'aria-label': 'Text',
            placeholder: k === 'label' ? 'The old well (or type it after the click)' : 'Old well, Trap … (or nothing)', oninput: (e) => { ui.mark.text = e.target.value; save(); } });
          extra.append(h('label', { class: 'ctl' }, h('span', { class: 'ctl-label' }, 'Text'), markTextEl));
        }
        if (k === 'label') extra.append(c().seg({ label: 'Text size', options: TEXT_SIZES.map((w) => ({ value: w.id, label: w.label })), get: () => ui.draw.textSize, set: (v) => { ui.draw.textSize = v; save(); } }));
        if (k === 'counter') {
          const name = h('input', { type: 'text', value: ui.mark.label, placeholder: 'Ritual, Reinforcements, Torches …', 'aria-label': 'Counter name', oninput: (e) => { ui.mark.label = e.target.value; save(); } });
          extra.append(...[
            h('label', { class: 'ctl' }, h('span', { class: 'ctl-label' }, 'Name'), name),
            c().stepper({ name: 'Start', label: 'Starts at', get: () => ui.mark.value, prev: (v) => v - 1, next: (v) => v + 1, set: (v) => { ui.mark.value = Math.round(v); save(); ctx.refreshPop(); }, fmt: (v) => String(v), typed: true }), // (YS19)
            c().toggle({ label: 'Moves on Next round', get: () => !!ui.mark.auto, set: (v) => { ui.mark.auto = v ? 'down' : null; save(); ctx.refreshPop(); } }),
            ui.mark.auto ? c().seg({ options: [{ value: 'down', label: 'Count down', icon: 'trending-down' }, { value: 'up', label: 'Count up', icon: 'trending-up' }],
              get: () => ui.mark.auto, set: (v) => { ui.mark.auto = v; save(); ctx.refreshPop(); } }) : null].filter(Boolean)); // (append would write "null")
        }
        if (k === 'route') {
          extra.append(c().row(c().btn('Finish the route', 'check', () => routeEnd(), { kind: routeNow() ? 'primary' : 'ghost', tip: 'Also: double click, or Esc' }),
            c().btn('One point back', 'arrow-back-up', () => { const r = routeNow(); if (r) cmd('mark.route', { id: r.id, back: true }); }, { kind: 'ghost' })));
        }
        extra.append(k === 'label' ? swatchRow(() => ui.mark.ink || '#ffffff', (v) => { ui.mark.ink = v; save(); ctx.refreshPop(); })
          : swatchRow(() => ui.mark.color, (v) => { ui.mark.color = v; save(); ctx.refreshPop(); }));
      });
      const who = c().seg({ cls: 'mk-who', options: [
        { value: 'table', label: 'On the table', icon: 'device-tv', tip: 'The players see the next mark' },
        { value: 'me', label: 'Only me', icon: 'eye-off', tip: 'Only on your screen, never on the TV (J)' }],
      get: () => (ui.mark.me ? 'me' : 'table'), set: (v) => { ui.mark.me = v === 'me'; ui.mark.byJ = false; save(); ctx.refreshPop(); } });
      const list = h('div', { class: 'mk-list' });
      c().bind(() => {
        const items = allMarks();
        const sig = JSON.stringify([items.map((m) => [m.id, markName(m), isMe(m), m.color]), ui.selMark]);
        if (list.dataset.sig === sig) return;
        list.dataset.sig = sig;
        list.innerHTML = '';
        if (!items.length) { list.append(c().hint('Nothing marked on this map yet.')); return; }
        for (const m of items) {
          const me = isMe(m);
          list.append(h('div', { class: `mk-row ${me ? 'me' : ''} ${ui.selMark === m.id ? 'on' : ''}`, dataset: { flash: m.id, id: m.id } },
            h('span', { class: 'mk-ico', style: `color:${m.kind === 'note' ? '#e2b44f' : m.color || '#ffffff'}` }, iconEl(markIcon(m))),
            h('button', { class: 'mk-text', 'data-tip': 'Show it on the map', onclick: () => { selectMark(m.id); pickedByHand = true; if (ctx.showPoint) ctx.showPoint(m.x, m.y); } }, markName(m)),
            c().ib(me ? 'eye-off' : 'eye', me ? 'Only you see it. Click: on the table' : 'On the table. Click: only you', () => setWho(m, !me), { on: me }),
            c().ib('trash', 'Remove', () => { undoable(isText(m) ? 'draw.remove' : 'mark.remove', { id: m.id }); if (ui.selMark === m.id) selectMark(null); }, { danger: true })));
        }
      });
      const count = h('span', { class: 'grow hint' });
      // (UI audit VF6: Clear takes what is on the table; your own notes and "Only me" marks stay, and go by a second
      // Clear once nothing else is left)
      const clear = c().btn('Clear', 'trash', () => {
        const onTable = allMarks().some((m) => !isMe(m));
        undoable('mark.clear', { kinds: ['pin', 'x', 'dot', 'counter', 'note'], labels: true, shown: onTable }, onTable ? 'The table\'s marks cleared' : 'Your notes cleared'); selectMark(null);
      }, { kind: 'danger', tip: 'Remove the marks and labels on the table. Yours ("Only me") stay: Clear once more takes them too (Ctrl + Z brings them back)' });
      c().bind(() => {
        const all = allMarks(); const me = all.filter(isMe).length;
        count.textContent = all.length ? `${all.length} mark${all.length === 1 ? '' : 's'}${me ? ` · ${me} only for you` : ''}` : 'No marks on this map';
        const mine = !!all.length && me === all.length; // (YB16: only your own notes are left: the button says so)
        const word = mine ? 'Clear my notes' : 'Clear'; if (clear.lastChild.textContent !== word) clear.lastChild.textContent = word;
        clear.classList.toggle('mk-clear-mine', mine);
      });
      return h('div', { class: 'stack' },
        kinds,
        extra,
        who,
        c().sep(),
        h('span', { class: 'ctl-label' }, 'On this map'),
        list,
        c().row(count, clear));
    }
    async function placeMark(pt, mode = markMode()) {
      const m = ui.mark;
      const hidden = !!m.me;
      const said = String(m.text || '').trim();
      const used = () => { if (!said) return; m.text = ''; save(); if (markTextEl) markTextEl.value = ''; }; // (the words went on the map; the next mark starts empty)
      let p = null;
      if (mode === 'note') { // (an old hotbar item or key)
        const text = await askText('Note (only you see it)', '', { ok: 'Pin note', placeholder: 'Silver key opens this door' });
        if (!text) return;
        p = { kind: 'note', text, color: '#e2b44f' };
      } else if (mode === 'label') {
        const text = said || await askText(hidden ? 'Note (only you see it)' : 'Write on the map', '', { ok: hidden ? 'Pin note' : 'Place label', placeholder: hidden ? 'Silver key opens this door' : 'The old well' });
        if (!text) return;
        used();
        const r = hidden ? await cmd('mark.add', { kind: 'note', text, x: pt.x, y: pt.y, color: '#e2b44f', size: textIn(), ink: m.ink || '#ffffff' })
          : await cmd('draw.add', { x: pt.x, y: pt.y, text, color: m.ink || '#ffffff', size: textIn() });
        if (r && r.selected) selectMark(r.selected);
        return;
      } else if (mode === 'counter') p = { kind: 'counter', label: (m.label || 'Counter').trim() || 'Counter', value: m.value, auto: m.auto || null, color: m.color, hidden };
      else if (mode === 'place') {
        const title = await askText('Name the place', '', { ok: 'Place it', placeholder: 'Kintsugi' });
        if (!title) return;
        p = { kind: 'place', title, color: m.color, hidden };
      } else { p = { kind: ['pin', 'x', 'dot'].includes(m.shape) ? m.shape : 'pin', color: m.color, text: said || undefined, hidden }; used(); }
      const r = await cmd('mark.add', { ...p, x: pt.x, y: pt.y });
      if (r && r.selected) { selectMark(r.selected); pickedByHand = false; }
    }
    function counterStep(id, d) {
      const m = map().marks.find((x) => x.id === id);
      if (m) cmd('mark.update', { id, value: m.value + d, coalesce: `count-${id}` });
    }

    // =====================================================================
    // Pointer input (called by gm-play)
    // =====================================================================
    const OWN = new Set(['chalk', 'pen', 'erase', 'measure', 'markmove', 'textmove', 'tokenTool']);
    function pointerDown(e, pt) {
      const t = ui.tool;
      if (t === 'token') {
        const tokEl = e.target.closest('.sv-token');
        if (tokEl) return ctx.startTokenDrag(tokEl.dataset.id, pt);
        if (ui.selected) {
          const open = ctx.sheetFor() === ui.selected; // YD3: a click beside an open sheet only closes it; the next click places
          ui.selected = null; view().setSelected(null); ctx.placeCard();
          if (open) return null;
        }
        placeToken(pt);
        return null;
      }
      if (t === 'point') {
        const m = ui.point.mode;
        if (m === 'measure') {
          const msg = measureMsg(pt, pt, e.altKey, false);
          showMeasure(msg);
          return { kind: 'measure', a: pt, mapId: S().editMapId };
        }
        if (m === 'spot') { sendSpot(pt); return null; }
        return { kind: 'laser', x: e.clientX, y: e.clientY, moved: false, pt };
      }
      if (t === 'draw') {
        const m = ui.draw.mode; // (Third Builder (third-marks-tool): labels are picked and moved in Marks now)
        if (ui.selMark) selectMark(null);
        if (m === 'chalk') {
          const d = { kind: 'chalk', id: uid('c'), color: ui.draw.color, w: widthIn() * 1.4, buf: [pt.x, pt.y], last: pt, r: 0.05 / zoom() };
          flushChalk(d);
          return d;
        }
        if (m === 'pen') {
          const d = { kind: 'pen', id: uid('p'), color: ui.draw.color, w: round(widthIn() / zoom(), 4), buf: [pt.x, pt.y], last: pt, r: 0.04 / zoom() };
          flushPen(d);
          return d;
        }
        const d = { kind: 'erase', key: `erase-${Date.now()}`, gone: new Set(), last: pt };
        eraseAt(d, pt, e);
        return d;
      }
      if (t === 'mark') {
        const textEl = e.target.closest('.sv-text'); // (Third Builder (third-marks-tool): a label is a mark now)
        if (textEl) {
          const d = markOf(textEl.dataset.id);
          if (!d) return null;
          selectMark(d.id); pickedByHand = true;
          return { kind: 'textmove', id: d.id, dx: d.x - pt.x, dy: d.y - pt.y, sx: e.clientX, sy: e.clientY, moved: false, key: `tx-${d.id}-${Date.now()}` };
        }
        const el = e.target.closest('.sv-mark, .sv-note');
        if (el) {
          const m = markOf(el.dataset.id);
          if (!m) return null;
          selectMark(m.id); pickedByHand = true;
          return { kind: 'markmove', id: m.id, dx: m.x - pt.x, dy: m.y - pt.y, sx: e.clientX, sy: e.clientY, moved: false, key: `mk-${m.id}-${Date.now()}` };
        }
        if (t === 'mark' && markMode() === 'route') { routeClick(pt, e); return null; } // (Beta 3.11)
        // UI audit VF6: a mark you picked (by a click on it, or in the list) is let go by a click beside it, and nothing
        // is placed. The mark just placed is no such pick: the next click places the next one, as before.
        if (ui.selMark && pickedByHand) { selectMark(null); return null; }
        placeMark(pt, markMode());
        return null;
      }
      return null;
    }
    function eraseAt(d, pt, e) {
      const ids = drawAt(d.last || pt, pt, e.clientX, e.clientY).filter((id) => !d.gone.has(id));
      d.last = pt;
      if (!ids.length) return;
      for (const id of ids) d.gone.add(id);
      cmd('draw.remove', { ids, coalesce: d.key });
    }
    function pointerMove(d, e, pt) {
      if (d.kind === 'chalk' || d.kind === 'pen') {
        const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
        for (const ce of evs.length ? evs : [e]) {
          const p = view().toMap(ce.clientX, ce.clientY);
          if (Math.hypot(p.x - d.last.x, p.y - d.last.y) < d.r) continue;
          d.buf.push(round(p.x, 3), round(p.y, 3));
          d.last = p;
        }
        const now = performance.now();
        if (d.kind === 'chalk') { if (now - lastSend > 30) { lastSend = now; flushChalk(d); } } else flushPen(d);
      } else if (d.kind === 'erase') {
        eraseAt(d, pt, e);
      } else if (d.kind === 'measure') {
        // at most one update every 30 ms; the newest position always follows, also when the mouse stops (it used to stay one step behind)
        const now = performance.now();
        const alt = e.altKey;
        const send = () => { lastSend = performance.now(); showMeasure(measureMsg(d.a, pt, alt, false)); };
        clearTimeout(d.sendT);
        if (now - lastSend > 30) send(); else d.sendT = setTimeout(send, 32);
      } else if (d.kind === 'markmove' || d.kind === 'textmove') {
        if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 4) d.moved = true;
        if (d.moved) send(d.key, d.kind === 'markmove' ? 'mark.update' : 'draw.update', { id: d.id, x: pt.x + d.dx, y: pt.y + d.dy });
      }
    }
    function pointerUp(d, e, pt) {
      if (d.kind === 'chalk') flushChalk(d, true);
      else if (d.kind === 'pen') flushPen(d);
      else if (d.kind === 'measure') { clearTimeout(d.sendT); showMeasure(measureMsg(d.a, pt, e.altKey, true)); }
      else if ((d.kind === 'markmove' || d.kind === 'textmove') && d.moved) {
        ctx.pending.delete(d.key);
        cmd(d.kind === 'markmove' ? 'mark.update' : 'draw.update', { id: d.id, x: pt.x + d.dx, y: pt.y + d.dy, coalesce: d.key });
      }
    }
    // the pointer moves over the map with no button held
    function hover(e, pt) {
      if (armed && pt) { const now = performance.now(); if (now - lastSend > 30) { lastSend = now; showMeasure(measureMsg(armed.a, pt, e.altKey, false)); } return; }
      if (ui.tool === 'token') updateGhost(e);
      if (ui.tool !== 'point' || !pt) return;
      const now = performance.now();
      if (ui.point.mode === 'spot' && now - lastSend > 35) { lastSend = now; sendSpot(pt); }
      if (ui.point.mode === 'laser' && now - lastSend > 35) { lastSend = now; ts.ping({ mapId: S().editMapId, x: pt.x, y: pt.y, kind: 'laser' }); }
    }
    function leave() {
      lastPt = null;
      updateGhost();
      spotOff();
    }
    function toolChanged(t) {
      if (t !== 'token') partyArmed = false;
      if (t !== 'point') spotOff();
      if (t !== 'mark' && ui.selMark) { ui.selMark = null; view().setSelectedMark(null); } // (Third Builder (third-marks-tool): labels belong to Marks)
      if (t !== 'mark') routeId = null;
      document.body.dataset.pointMode = ui.point.mode;
      document.body.dataset.drawMode = ui.draw.mode;
      updateGhost();
    }
    // P and D pressed again step through their modes
    function setMode(t, v) {
      if (t === 'point') { setPointMode(v); return; }
      if (t === 'mark') { // (Third Builder (third-marks-tool): also a kind: pin, x, dot, label)
        if (v !== 'route') routeId = null;
        if (['pin', 'x', 'dot'].includes(v)) { ui.mark.mode = 'marker'; ui.mark.shape = v; } else ui.mark.mode = ['counter', 'place', 'route', 'label'].includes(v) ? v : 'marker';
        save(); ctx.refreshPop(); return;
      }
      if (t === 'draw') { if (!DRAW_MODES.includes(v)) return; ui.draw.mode = v; save(); document.body.dataset.drawMode = v; ctx.refreshPop(); if (ctx.updateCursor) ctx.updateCursor(); }
    }
    function cycle(t) {
      if (t === 'point') { const ring = POINT_MODES.filter((m) => m !== 'spot'); setPointMode(ring[(ring.indexOf(ui.point.mode) + 1) % ring.length]); return { ping: 'Ping', laser: 'Laser pointer', spot: 'Spotlight', measure: 'Ruler' }[ui.point.mode]; } // (YI29: P again never passes the Spotlight, which darkens the TV)
      if (t === 'draw') { ui.draw.mode = DRAW_MODES[(DRAW_MODES.indexOf(ui.draw.mode) + 1) % DRAW_MODES.length]; save(); document.body.dataset.drawMode = ui.draw.mode; ctx.refreshPop(); return { chalk: 'Chalk', pen: 'Pen', erase: 'Eraser' }[ui.draw.mode]; }
      return null;
    }

    // =====================================================================
    // Card for a selected marker, counter, note or label
    // =====================================================================
    function cardTarget() {
      const m = markOf(ui.selMark);
      if (!m) return null;
      if (ui.tool !== 'mark') return null; // (Third Builder (third-marks-tool): labels too)
      return { kind: 'mark', item: m };
    }
    function cardAnchor(t) {
      const v = view();
      const el = v.annoEl.querySelector(`[data-id="${t.item.id}"]`) || v.notesEl.querySelector(`[data-id="${t.item.id}"]`);
      return el ? el.getBoundingClientRect() : null;
    }
    function colorMenu(anchor, set) {
      const r = anchor.getBoundingClientRect();
      openMenu(r.left, r.bottom + 6, INK.map((col) => ({ icon: 'circle', label: col.label, swatch: col.hex, action: () => set(col.hex) })));
    }
    function card(t) {
      const m = t.item;
      const { ib, cardSep } = c();
      const upd = (patch) => cmd(isText(m) ? 'draw.update' : 'mark.update', { id: m.id, ...patch });
      const remove = () => { undoable(isText(m) ? 'draw.remove' : 'mark.remove', { id: m.id }); selectMark(null); };
      const hide = ib(isMe(m) ? 'eye-off' : 'eye', isMe(m) ? 'Only you see it. Click: on the table' : 'On the table. Click: only you', () => setWho(m, !isMe(m)), { on: isMe(m), key: 'H' }); // (Third Builder (third-marks-tool))
      const del = ib('trash', 'Remove', remove, { danger: true, key: 'Del' });
      const col = ib('palette', 'Colour', (e) => colorMenu(e.currentTarget, (hex) => upd({ color: hex })));
      if (isText(m)) {
        return [h('span', { class: 'card-title ellipsis' }, iconEl('typography'), m.text),
          ib('pencil', 'Change the text', () => editText(m)),
          ib('minus', 'Smaller', () => upd({ size: round(Math.max(0.15, m.size / 1.25), 3) })),
          ib('plus', 'Bigger', () => upd({ size: round(Math.min(4, m.size * 1.25), 3) })),
          col, cardSep(), hide, del];
      }
      if (m.kind === 'note') {
        return [h('span', { class: 'card-title ellipsis' }, iconEl('note'), 'Note (only you)'),
          ib('pencil', 'Edit the note', async () => { const text = await askText('Note (only you see it)', m.text, { ok: 'Save' }); if (text != null) upd({ text }); }), cardSep(), hide, del]; // (Third Builder (third-marks-tool): the eye puts it on the table as a label)
      }
      if (m.kind === 'counter') {
        const auto = m.auto === 'down' ? 'trending-down' : m.auto === 'up' ? 'trending-up' : 'minus';
        return [h('span', { class: 'card-title ellipsis' }, iconEl('plus-minus'), m.label),
          ib('pencil', 'Rename', async () => { const n = await askText('Name the counter', m.label, { ok: 'Save' }); if (n) upd({ label: n }); }),
          ib('minus', 'One less', () => counterStep(m.id, -1)),
          h('span', { class: 'card-size' }, String(m.value)),
          ib('plus', 'One more', () => counterStep(m.id, 1)),
          ib(auto, m.auto === 'down' ? 'Counts down on Next round. Click to change' : m.auto === 'up' ? 'Counts up on Next round. Click to change' : 'Ignores Next round. Click to change',
            () => upd({ auto: m.auto === 'down' ? 'up' : m.auto === 'up' ? null : 'down' }), { on: !!m.auto }),
          col, cardSep(), hide, del];
      }
      if (m.kind === 'place') { // (Beta 3.11) a place on a world or regional map
        const st = S(); const A = (st && st.atlas) || { maps: [] };
        const dest = m.to ? A.maps.find((x) => x.id === m.to) : null;
        const others = A.maps.filter((x) => x.id !== st.editMapId);
        const onTv = A.on === st.editMapId;
        const leadMenu = (e) => { const r = e.currentTarget.getBoundingClientRect(); openMenu(r.left, r.bottom + 6, [
          ...others.map((x) => ({ icon: 'map-2', checked: x.id === m.to, label: x.name, action: () => upd({ to: x.id }) })),
          ...(others.length ? [] : [{ icon: 'info-circle', label: 'No other map in the atlas yet', disabled: true }]),
          ...(m.to ? ['-', { icon: 'x', label: 'Leads nowhere', action: () => upd({ to: null }) }] : [])]); };
        const hoMenu = async (e) => {
          const r = e.currentTarget.getBoundingClientRect();
          let list = []; try { list = (await ts.library('list')).filter((x) => x.cat === 'handouts'); } catch {}
          openMenu(r.left, r.bottom + 6, [
            ...list.map((x) => ({ icon: 'script', checked: !!(m.ho && m.ho.path === x.path), label: x.name, action: () => upd({ ho: { path: x.path, name: x.name } }) })),
            ...(list.length ? [] : [{ icon: 'info-circle', label: 'No handouts in the library yet', disabled: true }]),
            ...(m.ho ? ['-', { icon: 'x', label: 'No handout', action: () => upd({ ho: null }) }] : [])]);
        };
        const out = [h('span', { class: 'card-title ellipsis' }, iconEl('flag'), m.title),
          ib('pencil', 'Rename', async () => { const n = await askText('Name the place', m.title, { ok: 'Save' }); if (n) upd({ title: n }); }),
          ib('typography', m.sub ? `Line under the name: ${m.sub}` : 'A line under the name', async () => { const n = await askText('The line under the name (empty: none)', m.sub || '', { ok: 'Save', placeholder: 'Capital of the Ashen Coasts', allowEmpty: true }); if (n != null) upd({ sub: n }); }, { on: !!m.sub }),
          col, cardSep(),
          ib('map-2', dest ? `Leads to ${dest.name}. Click to change` : 'Lead to a regional map', leadMenu, { on: !!dest }),
          ib('note', m.note ? 'Its note. Click to change' : 'Give it a note', async () => { const n = await askText('The note the table can read (empty: none)', m.note || '', { ok: 'Save', allowEmpty: true }); if (n != null) upd({ note: n }); }, { on: !!m.note }),
          ib('script', m.ho ? `Its handout: ${m.ho.name}. Click to change` : 'Give it a handout', hoMenu, { on: !!m.ho })];
        const acts = [];
        if (dest) acts.push(c().btn(`Open ${dest.name}`, 'door-enter', () => cmd('atlas.show', { id: dest.id }), { kind: 'small primary', tip: 'The TV flies into this map' }));
        if (m.note) acts.push(ib('message', onTv ? (A.note === m.id ? 'Its note is on the TV. Click to put it away' : 'Show its note on the TV') : 'Its note shows once this map is on the TV', () => cmd('atlas.note', { id: m.id }), { on: A.note === m.id }));
        if (m.ho) acts.push(ib('cast', 'Show its handout on the table', () => cmd('handout.show', { path: m.ho.path, add: true })));
        if (acts.length) out.push(cardSep(), ...acts);
        out.push(cardSep(), hide, del);
        return out;
      }
      if (m.kind === 'route') {
        return [h('span', { class: 'card-title ellipsis' }, iconEl('route'), m.title || Geom.routeLabel(grid(), m) || 'Route'),
          ib('pencil', 'Name it', async () => { const n = await askText('Name the route (empty: none)', m.title || '', { ok: 'Save', placeholder: 'The pilgrim road', allowEmpty: true }); if (n != null) upd({ title: n }); }),
          ib('route', 'Draw on: every click adds a point', () => { routeId = m.id; ui.mark.mode = 'route'; save(); ctx.refreshPop(); }, { on: routeId === m.id }),
          ib('arrow-back-up', 'One point back', () => cmd('mark.route', { id: m.id, back: true })),
          col, cardSep(), hide, del];
      }
      const name = markName(m); // (Third Builder (third-marks-tool): what it says, if anything)
      const out = [h('span', { class: 'card-title ellipsis' }, iconEl(m.kind === 'x' ? 'x' : m.kind === 'dot' ? 'circle-number-1' : 'map-pin'), name),
        ib('pencil', m.text ? 'Change what it says' : 'Make it say something', async () => { const n = await askText('What it says (empty: nothing)', m.text || '', { ok: 'Save', placeholder: 'Old well, Trap …', allowEmpty: true }); if (n != null) upd({ text: n }); })];
      if (m.kind === 'dot') out.push(ib('minus', 'Lower number', () => upd({ n: Math.max(0, (m.n || 1) - 1) })), ib('plus', 'Higher number', () => upd({ n: (m.n || 0) + 1 })));
      out.push(col, cardSep(), hide, del);
      return out;
    }
    function markRadial(id, x, y) {
      const m = markOf(id);
      if (!m || m.kind === 'sec') return false; // (8 Dec 2026: a security piece opens its sheet's More, gm-play openRadial)
      selectMark(m.id);
      const upd = (patch) => cmd(isText(m) ? 'draw.update' : 'mark.update', { id: m.id, ...patch });
      const items = [
        { icon: isMe(m) ? 'eye' : 'eye-off', label: isMe(m) ? 'On the table' : 'Only me', run: () => setWho(m, !isMe(m)) }, // (Third Builder (third-marks-tool))
        { icon: 'trash', label: 'Remove', danger: true, run: () => { undoable(isText(m) ? 'draw.remove' : 'mark.remove', { id: m.id }); selectMark(null); } },
        { icon: 'target', label: 'Ping', run: () => ts.ping({ mapId: S().editMapId, x: m.x, y: m.y }) },
      ];
      if (m.kind === 'counter') items.unshift({ icon: 'plus', label: '+1', run: () => counterStep(m.id, 1) }, { icon: 'minus', label: '−1', run: () => counterStep(m.id, -1) });
      if (isText(m)) items.unshift({ icon: 'pencil', label: 'Edit', run: () => editText(m) });
      if (m.kind === 'note') items.unshift({ icon: 'pencil', label: 'Edit', run: async () => { const text = await askText('Note (only you see it)', m.text, { ok: 'Save' }); if (text != null) upd({ text }); } });
      if (m.kind === 'pin' || m.kind === 'x' || m.kind === 'dot') items.unshift({ icon: 'pencil', label: 'Text', run: async () => { const n = await askText('What it says (empty: nothing)', m.text || '', { ok: 'Save', allowEmpty: true }); if (n != null) upd({ text: n }); } }); // (Third Builder (third-marks-tool))
      if (m.kind === 'place' && m.to) items.unshift({ icon: 'door-enter', label: 'Open', run: () => cmd('atlas.show', { id: m.to }) });
      ctx.Radial.open(x, y, items, isText(m) ? 'Label' : m.kind === 'counter' ? m.label : m.kind === 'note' ? 'Note' : m.kind === 'place' ? m.title : m.kind === 'route' ? 'Route' : m.kind === 'sec' ? 'Security' : 'Marker');
      return true;
    }
    function removeSelected() {
      const m = markOf(ui.selMark);
      if (!m) return false;
      undoable(isText(m) ? 'draw.remove' : 'mark.remove', { id: m.id });
      selectMark(null);
      return true;
    }
    function toggleSelectedHidden() {
      const m = markOf(ui.selMark);
      if (!m) return false;
      setWho(m, !isMe(m)); // (Third Builder (third-marks-tool): a label goes to Only me as a note, a note to the table as a label)
      return true;
    }

    // =====================================================================
    // Countdown timer
    // =====================================================================
    const timer = () => S() && S().timer;
    const leftSecs = (t) => Math.ceil(Countdown.leftMs(t) / 1000);
    const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    // 10 s steps up to 2 min, 30 s steps up to 10 min, then whole minutes
    const stepTime = (v, d) => { const ref = d > 0 ? v : v - 1; const st = ref < 120 ? 10 : ref < 600 ? 30 : 60; return clamp(v + d * st, 5, 5940); };
    function buildTimerPop() {
      const setup = h('div', { class: 'stack' });
      const running = h('div', { class: 'stack timer-running' });
      const chips = h('div', { class: 'chips' }, ...TIMES.map((s) => h('button', { class: 'chip', dataset: { v: String(s) }, onclick: () => { ui.timer.seconds = s; save(); ctx.refreshPop(); } }, s < 60 ? `${s} s` : `${s / 60} min`)));
      c().bind(() => { for (const b of chips.children) b.classList.toggle('on', Number(b.dataset.v) === ui.timer.seconds); });
      const label = h('input', { type: 'text', value: ui.timer.label, placeholder: 'What happens at zero? (optional)', 'aria-label': 'Label', oninput: (e) => { ui.timer.label = e.target.value; save(); }, onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); startTimer(); } } }); // (YG38: Enter starts it)
      setup.append(
        c().seg({ options: [{ value: 'normal', label: 'Normal', icon: 'clock', tip: 'A round dial at a short end or in the middle of the TV' }, { value: 'dramatic', label: 'Dramatic', icon: 'heartbeat', tip: 'A big number in the middle, a pulse every second that gets deeper' }],
          get: () => ui.timer.mode, set: (v) => { ui.timer.mode = v; save(); ctx.refreshPop(); } }),
        chips,
        c().stepper({ name: 'Time', label: 'Time', get: () => ui.timer.seconds, prev: (v) => stepTime(v, -1), next: (v) => stepTime(v, 1), set: (v) => { ui.timer.seconds = v; save(); ctx.refreshPop(); }, fmt: clock, typed: c().stepper.time }), // (YS19: 1:30, or minutes)
        h('label', { class: 'ctl' }, h('span', { class: 'ctl-label' }, 'Label on the table'), label),
        (() => {
          const box = h('div', {}, c().seg({ label: 'Dial at', options: [{ value: 'left', label: 'Left', icon: 'arrow-left' }, { value: 'center', label: 'Middle', icon: 'circle' }, { value: 'right', label: 'Right', icon: 'arrow-right' }], get: () => ui.timer.side || 'right', set: (v) => { ui.timer.side = v; save(); ctx.refreshPop(); } }));
          c().bind(() => { box.hidden = ui.timer.mode !== 'normal'; });
          return box;
        })(),
        c().toggle({ label: 'Sound', get: () => ui.timer.sound, set: (v) => { ui.timer.sound = v; save(); } }),
        c().row(
          Hotbar.offer(c().btn('Start', 'player-play', startTimer, { kind: 'primary', tip: 'Start the countdown on the table' }), () => ({ kind: 'do', icon: 'hourglass', // (YG18: drag it onto the hotbar to keep this countdown as it is set up)
            ref: `timer:${ui.timer.seconds}:${ui.timer.mode}:${ui.timer.side || 'right'}:${ui.timer.sound ? 1 : 0}:${encodeURIComponent(ui.timer.label.trim().slice(0, 80))}`,
            label: ui.timer.label.trim() ? `${ui.timer.label.trim().slice(0, 30)} ${clock(ui.timer.seconds)}` : `Countdown ${clock(ui.timer.seconds)}` })),
          c().btn('Listen', 'volume', () => (ui.timer.mode === 'dramatic' ? Countdown.demo((S().settings && S().settings.sfxVolume) ?? 0.7) : Countdown.chime((S().settings && S().settings.sfxVolume) ?? 0.7)), { tip: ui.timer.mode === 'dramatic' ? 'Hear how the pulse darkens towards zero (here, not on the table)' : 'Hear the chime (here, not on the table)' })));
      const big = h('div', { class: 'timer-big' });
      const sub = h('div', { class: 'hint' });
      const pauseBtn = c().btn('Pause', 'player-pause', () => cmd(timer() && timer().endsAt ? 'timer.pause' : 'timer.resume'));
      // a running dial can move too
      const sideSeg = c().seg({ label: 'Dial at', options: [{ value: 'left', label: 'Left', icon: 'arrow-left' }, { value: 'center', label: 'Middle', icon: 'circle' }, { value: 'right', label: 'Right', icon: 'arrow-right' }], // (YG38: short, one line)
        get: () => (timer() && timer().side) || 'right', set: (v) => { ui.timer.side = v; save(); cmd('timer.side', { side: v }); } });
      running.append(big, sub, sideSeg,
        c().row(pauseBtn, c().btn('+10 s', null, () => cmd('timer.add', { seconds: 10 })), c().btn('+1 min', null, () => cmd('timer.add', { seconds: 60 }))),
        c().row(c().btn('−10 s', null, () => cmd('timer.add', { seconds: -10 })), c().btn('−1 min', null, () => cmd('timer.add', { seconds: -60 }))), // (YG16: time off too)
        c().btn('Stop', 'player-stop', stopTimer, { kind: 'wide danger' }));
      const paint = () => {
        const t = timer();
        setup.hidden = !!t;
        running.hidden = !t;
        if (!t) return;
        const s = leftSecs(t);
        big.textContent = s > 0 ? clock(s) : 'Time!';
        big.classList.toggle('dramatic', t.mode === 'dramatic');
        sideSeg.hidden = t.mode !== 'normal';
        sub.textContent = `${t.mode === 'dramatic' ? 'Dramatic' : 'Normal'} timer${t.label ? `: ${t.label}` : ''}${t.endsAt ? '' : ' (paused)'}`;
        const st = t.endsAt ? 'run' : 'paused';
        if (pauseBtn.dataset.st !== st) {
          pauseBtn.dataset.st = st;
          pauseBtn.lastChild.textContent = t.endsAt ? 'Pause' : 'Resume';
          pauseBtn.firstChild.replaceWith(iconEl(t.endsAt ? 'player-pause' : 'player-play'));
        }
      };
      c().bind(paint);
      popTick = paint;
      return h('div', { class: 'stack' }, setup, running);
    }
    let popTick = null;
    function stopTimer() { // (YG17: with Undo)
      cmd('timer.stop').then((r) => { if (r && r.undo) toast(r.label, { undo: () => cmd(r.undo.type, r.undo.payload) }); });
    }
    function startTimer() {
      cmd('timer.start', { mode: ui.timer.mode, seconds: ui.timer.seconds, label: ui.timer.label.trim(), sound: ui.timer.sound, side: ui.timer.side || 'right' });
    }

    // =====================================================================
    // HUD rows under the table preview: round counter and running timer
    // =====================================================================
    // YI30: End the fight; areas still on the fight map are offered for clearing in the same message (one undo step)
    function endFight() {
      return cmd('init.end').then((r) => {
        if (!r || !r.ok) return r;
        const clear = r.areas ? [{ label: 'Clear the areas', run: () => cmd('spell.clear', { mapId: r.mapId, lasting: true }).then((x) => { if (x && x.ok) toast(x.label || 'Cleared', { undo: () => cmd('history.undo', { mapId: r.mapId, step: x.step }) }); }) }] : null;
        toast(r.areas ? `${r.label}. ${r.areas} ${FXDATA.areaWord(r.areas)} still on the map` : r.label, { undo: () => cmd(r.undo.type, r.undo.payload), actions: clear, ms: r.areas ? 8000 : undefined });
        return r;
      });
    }
    // (YI35: back one turn, from Shift + Enter or the fight row; on the first turn it stays and says so)
    function prevTurn() {
      cmd('init.prev').then((r) => { if (r && !r.ok && r.error) toast(r.error, { ms: 1800 }); else if (r && r.ok && r.label) toast(r.label, { ms: 1600 }); });
    }
    function nextRound() {
      if (S() && S().init && S().init.running) { // in a fight, Enter moves to the next turn (and the next round after the last one)
        cmd('init.next').then((r) => { if (r && r.ok && (r.round || (r.ended && r.ended.length))) toast(r.label, { undo: () => cmd('init.prev'), ms: 3500 }); }); // (YI21: Undo puts back the round and whose turn it was) (audit 25 Dec 2026: also said when an area ends on a turn in the middle of the round: it went without a word)
        return;
      }
      const cb = S() && S().combat;
      if (!cb) return;
      if (cb.n == null) { cmd('round.set', { mapId: cb.mapId, n: 1 }).then((r) => r && r.ok && toast('Round 1. Next round: Enter', { undo: () => cmd('history.undo', { mapId: cb.mapId, step: r.step }) })); return; }
      cmd('round.next', { mapId: cb.mapId }).then((r) => {
        if (r && r.ok) toast(r.label, { undo: () => cmd('history.undo', { mapId: cb.mapId, step: r.step }), ms: r.ended && r.ended.length ? 7000 : undefined }); // (YI19.9: Undo messages stay the usual 5 s)
      });
    }
    // Beta 3.15: every row has a colour (red: combat; green: what lies on the TV: a world map, handouts, a conversation;
    // pale orange: the rest), they are sorted by it, and a row that has just come is brighter for a moment. New rows:
    // the fight, a world map on the TV, several handouts, the spotlight, the join code, tokens shown to the table.
    let hudKeys = new Set();
    function renderHud(box) {
      const s = S();
      const cb = s.combat;
      const t = s.timer;
      const I = s.init;
      const talk = s.talk;
      const fight = !!(I && I.running);
      const A = s.atlas; const world = A && A.on ? A.maps.find((x) => x.id === A.on) : null;
      const hos = s.handouts || [];
      const sh = s.show && s.show.phase === 'show' ? s.show : null;
      const join = s.players && s.players.join ? s.players : null;
      const unit = fight && I.cur >= 0 ? I.units[I.cur] : null;
      const downPc = unit && FXDATA.rulesOf((s.settings || {}).rules).dice.death !== false ? ((I.entries || []).find((e) => unit.ids.includes(e.id) && e.pc && e.down) || null) : null; // (YI18: a downed player's turn: their death save)
      const mix = (s.sound && s.sound.mix) || []; const quiet = !!(s.sound && s.sound.quiet);
      const run = s.onTv || null; const pads = (s.settings || {}).soundPads || {};
      const lost = s.sound && s.sound.lost; // (YL5: a chosen speaker is not connected)
      const loops = [...new Set((s.board || []).filter((b) => b.loop && b.key).map((b) => b.key))]; // (YL2: looping Soundboard pads)
      const sig = JSON.stringify([lost, loops.map((k) => [k, (pads[k] || {}).vol]), mix, run, cb, t && [t.id, t.mode, !!t.endsAt], fight && [unit && unit.name, I.cur, downPc && downPc.name], talk && talk.cast.map((x) => x.name), hos.map((x) => x.path), s.brk && s.brk.id,
        world && [world.id, world.name, A.world], sh && sh.ids, !!spotLast, !!join, quiet, s.dice && s.dice.id]);
      if (box.dataset.sig !== sig) {
        box.dataset.sig = sig;
        // (audit YB4) the rows stay put: each is built new, then an old row of the same kind takes over its texts and
        // actions in place (the Next button under the mouse stays the same button, its tip stays); a row that ends fades out
        const keys = new Set();
        const rows = [];
        const add = (key, colour, cls, ...kids) => { keys.add(key); rows.push(h('div', { class: `hud-row ${cls} c-${colour}${hudKeys.has(key) ? '' : ' arrive'}`, dataset: { hud: key } }, ...kids.filter(Boolean))); };
        const ib = (ic, label, tip, run) => { const b = h('button', { class: 'icon-btn', 'aria-label': label, 'data-tip': tip, onclick(e) { this.__run(e); } }, iconEl(ic)); b.__run = run; return b; };
        // a sound's row: its speaker mutes it, its name opens where it lives, a small slider
        const sound = (key, cls, o) => {
          let vol = null;
          if (o.volume != null) {
            vol = h('input', { type: 'range', class: 'hud-vol', min: 0, max: 180, step: 1, value: UI.volPos(o.volume), 'aria-label': `Volume of ${o.name}`, 'data-tip': UI.volText(o.volume), 'aria-valuetext': UI.volText(o.volume), // (as the Sound panel's: room at the quiet end)
              oninput() { const v = UI.volAt(this.value); this.dataset.tip = UI.volText(v); this.setAttribute('aria-valuetext', UI.volText(v)); this.__held = performance.now(); this.__run(v, false); }, onchange() { this.__run(UI.volAt(this.value), true); } });
            vol.__run = o.set;
          }
          const off = !!o.muted || quiet;
          add(key, 'green', `hud-sound ${cls}${off ? ' muted' : ''}`,
            o.mute ? ib(off ? 'volume-off' : 'volume', o.muted ? `Unmute ${o.name}` : `Mute ${o.name}`, quiet && !o.muted ? 'The table is muted' : o.muted ? 'Unmute' : 'Mute', o.mute) : iconEl(o.icon),
            h('span', { class: 'grow ellipsis', role: 'button', dataset: { from: o.kind }, 'data-tip': `${o.name}: ${o.from}${off ? ' (muted)' : ''}`, onclick: o.open }, o.name),
            vol, o.stop ? ib('x', 'Stop it', o.stopTip, o.stop) : null);
        };
        // ---- red: combat
        if (fight) {
          add('fight', 'red', 'hud-fight', iconEl('swords'),
            // (two short lines: the box is narrow, and whose turn it is must stay readable)
            h('span', { class: 'grow hud-fight-text', role: 'button', onclick: () => ctx.openPop('init'), 'data-tip': `The fight${cb && cb.n != null ? `: round ${cb.n}` : ''}${unit ? `, ${unit.name}'s turn` : ''}` },
              h('small', {}, cb && cb.n != null ? `Round ${cb.n}` : 'Fight'), h('span', { class: 'ellipsis' }, unit ? unit.name : '')), // (YI22: a click opens the turn order)
            h('button', { class: 'icon-btn hud-end', 'aria-label': 'End the fight', 'data-tip': 'End the fight (it can be brought back)', onclick: () => endFight() }, iconEl('player-stop')), // (YI2: apart from Next, in red; YI30. Glinn's rule: it stays where it was, after the round text)
            downPc ? h('button', { class: 'btn small hud-death', 'data-tip': `${downPc.name}'s death save: a d20 reel on the table`, onclick: () => cmd('death.roll', { name: downPc.name }).then((r) => { if (r && !r.ok && r.error) toast(r.error, { kind: 'error' }); }) }, iconEl('heart-broken'), 'Death save') : null, // (YI18; the card is ticked by hand)
            ib('player-skip-back', 'Back one turn', 'Back one turn (Shift + Enter)', prevTurn), // (YI35.2: away from End, beside Next)
            h('button', { class: 'btn primary small hud-next', 'data-tip': 'Next turn', 'data-key': 'Enter', onclick: nextRound }, 'Next', iconEl('player-track-next')));
        }
        // YL5: the sound went to this PC because a chosen speaker is not connected: said as long as it lasts
        if (lost) {
          const st = s.settings || {};
          const which = lost.music ? 'music' : 'fx';
          const names = [...new Set([lost.music ? st.soundOutLabel || 'The chosen speaker' : null, lost.fx ? st.fxOutLabel || st.soundOutLabel || 'The chosen speaker' : null].filter(Boolean))];
          add('lost', 'red', 'hud-lost', iconEl('volume-off'),
            h('span', { class: 'grow ellipsis', 'data-tip': `Sound plays on this PC: ${names.join(' and ')} ${names.length > 1 ? 'are' : 'is'} not connected` }, `${names.join(', ')} not connected`),
            h('button', { class: 'btn small', 'data-tip': 'Plays a chime on the chosen speaker', onclick: () => ts.sound('test', { which }) }, 'Test'));
        }
        // 2.2: no "Count rounds" button here (Enter starts counting); while rounds are counted outside a fight, this row shows the round
        if (cb && !fight && cb.n != null) {
          add('round', 'red', 'hud-round',
            h('span', { class: 'grow hud-label', 'data-tip': cb.show ? `Round ${cb.n}, shown on the table` : `Round ${cb.n}, hidden from players` }, h('small', { class: 'hud-r' }, 'Round'), ' ', h('b', {}, String(cb.n)), cb.show ? null : iconEl('eye-off', 'hud-hid')),
            ib('drag-drop-2', 'Round badge', 'Where and how big the round shows on the table', () => ctx.openPop('round')),
            ib('x', 'Stop counting', 'Stop counting rounds', () => cmd('round.set', { mapId: cb.mapId, n: null })),
            Hotbar.offer(h('button', { class: 'btn primary small hud-next', 'data-tip': `Next round: counts ${FXDATA.areaWord()} and counters along`, 'data-key': 'Enter', onclick: nextRound }, 'Next', iconEl('player-track-next')), ctx.doHot('next')));
        }
        // ---- green: what lies on the TV
        if (world) {
          // (a regional map is left the way the Map table's Zoom out leaves it: to the map whose place leads here, the world map first)
          const lead = A.maps.filter((x) => x.id !== world.id && (x.to || []).includes(world.id));
          const back = world.id === A.world ? null : (lead.find((x) => x.id === A.world) || lead[0] || A.maps.find((x) => x.id === A.world && x.id !== world.id) || null);
          add('atlas', 'green', 'hud-atlas', iconEl('world'), h('button', { class: 'grow ellipsis hud-open', 'data-tip': `Open ${world.name} in the Cartographer`, onclick: () => { ctx.openPanel('atlas'); cmd('atlas.open', { id: world.id }); } }, world.name), // (audit YP15: the name opens it in the Cartographer)
            back ? ib('zoom-out', 'Zoom out', `Zoom out to ${back.name}`, () => cmd('atlas.show', { id: back.id, via: 'out' })) : null,
            ib('player-stop', 'Take off the TV', 'Take this map off the TV: the battlemap is there again', () => cmd('atlas.hide'))); // (audit YP31: the Cartographer's words and icon)
        }
        if (hos.length > 1) {
          add('handouts', 'green', 'hud-handout', iconEl('script'), h('span', { class: 'grow ellipsis', 'data-tip': hos.map((x) => x.name).join(', ') }, `${hos.length} handouts`),
            ib('script', 'Handouts', 'Open Handouts', () => ctx.openPanel('handouts')),
            ib('x', 'Put them all away', 'Put all handouts away', () => cmd('handout.hide').then((r) => { if (r && r.undo) toast(r.label, { undo: () => cmd(r.undo.type, r.undo.payload) }); }))); // (YK6)
        } else if (s.handout) {
          add('handouts', 'green', 'hud-handout', iconEl('script'), h('span', { class: 'grow ellipsis' }, s.handout.name),
            ib('script', 'Handouts', 'Open Handouts', () => ctx.openPanel('handouts')), // (YB15: Open also with one shown)
            ib('x', 'Put it away', 'Put the handout away', () => cmd('handout.hide').then((r) => { if (r && r.undo) toast(r.label, { undo: () => cmd(r.undo.type, r.undo.payload) }); }))); // (YK6)
        }
        if (talk) {
          add('talk', 'green', 'hud-talk', iconEl('messages'),
            h('span', { class: 'grow ellipsis', 'data-tip': talk.cast.length ? talk.cast.map((x) => x.name).reverse().join(', ') : null }, talk.cast.length ? talk.cast[talk.cast.length - 1].name : 'Conversation: nobody on stage yet'), // (YU14.7: the speaker only; all of them in the tip)
            ib('user-circle', 'Conversation', 'Choose portraits', () => ctx.openPop('talk')),
            ib('player-stop', 'End the conversation', 'End the conversation', () => TalkStage.endTalk(cmd)));
        }
        // (22 Dec 2026) the table's map travels: Go or Halt
        if (run && run.travel) {
          const T = run.travel;
          add('travel', 'green', 'hud-travel', iconEl('route'), h('span', { class: 'grow ellipsis', 'data-tip': T.fight ? 'In a fight each round moves it' : null }, T.on ? 'On the way' : 'Travel'),
            h('button', { class: `btn small${T.on ? '' : ' primary'}`, 'data-tip': T.on ? 'Halt the travelling map' : 'Go: the map travels on', onclick() { this.__run(); } }, iconEl(T.on ? 'hand-stop' : 'player-play'), T.on ? 'Halt' : 'Go'));
          rows[rows.length - 1].lastChild.__run = () => ctx.travelGo(run.mapId, !T.on, T.fight);
        }
        // F6 (open point), 22 Dec 2026 (Glinn: with a small volume slider, the crowd's and the effects' noises too): a row for
        // each sound that goes on (main: tableMix). Its speaker mutes it, a click on its name opens Ambience
        for (const m of mix) {
          const mapId = run && run.mapId; const amb = () => ctx.openPop('sound');
          sound(`snd:${m.k}`, '', { name: m.name, kind: m.kind, volume: m.volume, muted: m.muted, icon: 'swords', open: amb,
            from: { map: 'this map\'s sound', video: 'this map\'s video', chapter: 'the chapter\'s ambience', fight: 'the fight music', crowd: 'the crowds on this map', traffic: 'the traffic on this map', placed: 'the sounds placed on this map' }[m.kind],
            mute: m.kind === 'map' ? () => cmd('layer.update', { mapId, id: m.id, muted: !m.muted })
              : m.kind === 'video' ? () => cmd('sound.video', { mapId, muted: !m.muted })
                : m.kind === 'chapter' ? () => cmd('chapter.mute', { id: m.chapterId, on: !m.muted })
                  : m.kind === 'placed' ? () => cmd('hear.set', { mapId, muted: !m.muted })
                  : m.kind === 'fight' ? null : () => cmd('fx.murmur', { mapId, which: m.k, muted: !m.muted }),
            set: (v) => (m.kind === 'map' ? ctx.send(`tsnd-${m.id}`, 'layer.update', { mapId, id: m.id, volume: v })
              : m.kind === 'video' ? ctx.send('tbg-vol', 'sound.video', { mapId, volume: v })
                : m.kind === 'chapter' ? ctx.send('tamb', 'chapter.ambience', { id: m.chapterId, volume: v })
                  : m.kind === 'placed' ? ctx.send('thear', 'hear.set', { mapId, vol: v })
                  : m.kind === 'fight' ? ctx.send('tfight', 'chapter.fight', { id: m.chapterId, volume: v })
                    : ctx.send(`mm-${m.k}`, 'fx.murmur', { mapId, which: m.k, volume: v })),
            stopTip: 'Stop the fight music', stop: m.kind === 'fight' && m.byHand ? () => cmd('sound.fight', { on: false }) : null });
        }
        // YL2: a looping Soundboard pad plays on after its panel is closed: a row each; ✕ stops it, its name opens the Soundboard
        for (const key of loops) {
          const name = String(key).split('/').pop(); const set = pads[key] || {};
          sound(`loop:${key}`, 'hud-loops', { name, kind: 'loop', from: 'loops on the Soundboard', icon: 'repeat', volume: set.vol ?? 1, open: () => ctx.openPanel('sound'),
            set: (v, done) => { cmd('sound.vol', { key, vol: v }); if (done) ts.settings({ soundPad: { key, pad: { ...((S().settings.soundPads || {})[key] || {}), vol: v } } }); },
            stopTip: 'Stop this loop', stop: () => cmd('sound.stopone', { key }) });
        }
        // (22 Dec 2026) the areas that count rounds on the table's map, the one that ends first on top
        if (run && run.areas.length) {
          const show = run.areas.length > 5 ? run.areas.slice(0, 4) : run.areas;
          for (const a of show) {
            const time = a.left == null ? `Round ${a.round}` : a.left === 1 ? 'Last round' : `${a.left} rounds left`;
            add(`area:${a.id}`, 'pale', `hud-area${a.left === 1 ? ' last' : ''}`, iconEl(a.hidden ? 'eye-off' : 'hourglass'),
              h('span', { class: 'grow hud-area-t', 'data-tip': `${a.name}: ${time.toLowerCase()}${a.hidden ? ', hidden from the players' : ''}` }, h('span', { class: 'ellipsis' }, a.name), h('small', {}, time)),
              ib('x', `End ${a.name}`, 'End it now', () => ctx.undoable('spell.remove', { mapId: run.mapId, id: a.id }, `${a.name} ended`)));
          }
          const more = run.areas.slice(show.length);
          if (more.length) add('areas', 'pale', 'hud-area', iconEl('hourglass'), h('span', { class: 'grow ellipsis', 'data-tip': more.map((a) => a.name).join(', ') }, `${more.length} more`));
        }
        // ---- pale orange: the rest
        if (sh) {
          const live = s.map && s.map.id === sh.mapId ? s.map : null;
          const names = sh.ids.map((id) => { const l = live && live.layers.find((x) => x.id === id); return l ? `${l.name || 'Token'}${l.n ? ` ${l.n}` : ''}` : null; }).filter(Boolean);
          add('show', 'pale', 'hud-show', iconEl('users'), h('span', { class: 'grow ellipsis' }, `Shown: ${names.length ? names.join(', ') : `${sh.ids.length} token${sh.ids.length === 1 ? '' : 's'}`}`),
            ib('x', 'Put them back', 'Back to the map', () => cmd('show.end')));
        }
        if (spotLast) {
          add('spot', 'pale', 'hud-spot', iconEl('focus-2'), h('span', { class: 'grow ellipsis' }, 'Spotlight is on'),
            ib('x', 'Spotlight off', 'Take the spotlight off the table', () => spotOff()));
        }
        if (join) {
          add('join', 'pale', 'hud-join', iconEl('qrcode'), h('span', { class: 'grow ellipsis', 'data-tip': 'The join code is on the table' }, 'Join code ', h('b', { class: 'hud-join-t' })), // (YU14.7: short, so its time is not cut)
            ib('x', 'Take the code off the table', 'Take the join code off the table', () => ts.players('join', { on: false })));
        }
        if (s.brk) {
          add('brk', 'pale', 'hud-break', iconEl('coffee'), h('span', {}, 'Break'), h('b', { class: 'hud-brk grow' }),
            ib('player-stop', 'End the break', 'End the break', () => cmd('break.end')));
        }
        const dc = s.dice;
        if (dc) { // (YG21: a roll on the TV can be cleared from here, wherever it was rolled)
          const what = dc.kind === 'dice' ? dc.label : dc.kind === 'wheel' ? dc.title : dc.name ? `${dc.name}: death save` : 'Death save';
          add('dice', 'pale', 'hud-dice', iconEl(dc.kind === 'wheel' ? 'chart-pie' : dc.kind === 'death' ? 'heart-broken' : 'dice'), h('span', { class: 'grow ellipsis' }, `${what || ''} → `, h('b', { class: 'hud-dice-res' })),
            ib('x', 'Take it off the table', 'Take the roll off the table', () => cmd('dice.clear', {})));
        }
        if (t) {
          const stop = ib('player-stop', 'Stop', 'Stop and remove it from the table', stopTimer); stop.classList.add('hud-stop'); // (YG17: apart from Pause, with Undo; it stays at the end of its row, where it was)
          add('timer', 'pale', `hud-timer ${t.mode}`, iconEl(t.mode === 'dramatic' ? 'heartbeat' : 'clock'), h('b', { class: 'hud-time grow' }),
            ib(t.endsAt ? 'player-pause' : 'player-play', t.endsAt ? 'Pause' : 'Resume', t.endsAt ? 'Pause the countdown' : 'Resume', () => cmd(t.endsAt ? 'timer.pause' : 'timer.resume')), stop);
        }
        hudKeys = keys;
        const was = new Map([...box.children].filter((r) => r.dataset.hud && !r.classList.contains('leave')).map((r) => [r.dataset.hud, r]));
        let at = box.firstChild;
        for (const row of rows) {
          const old = was.get(row.dataset.hud);
          const glow = old && old.classList.contains('arrive'); // (a row still arriving keeps its glow when it changes)
          const el = old && hudSync(old, row) ? old : row;
          if (el === old) { was.delete(row.dataset.hud); if (glow) old.classList.add('arrive'); }
          while (at && at !== el && at.classList && at.classList.contains('leave')) at = at.nextSibling;
          if (at === el) at = at.nextSibling; else box.insertBefore(el, at);
        }
        for (const r of was.values()) { r.classList.add('leave'); r.classList.remove('arrive'); setTimeout(() => r.remove(), 160); }
      }
      tickHud(box);
    }
    // YB4: make a (old) like b (new) in place: texts, attributes, the icon buttons' actions; a part that differs in kind is swapped
    function hudSync(a, b) {
      if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) return false;
      if (a.nodeType === 3) { if (a.data !== b.data) a.data = b.data; return true; }
      if (a.nodeType !== 1) return false;
      if (a.namespaceURI !== b.namespaceURI || a.nodeName === 'svg') return a.isEqualNode(b);
      for (const at of [...a.attributes]) if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
      for (const at of [...b.attributes]) if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
      if (b.__run) a.__run = b.__run;
      if (a.type === 'range' && a.value !== b.value && performance.now() - (a.__held || -1e9) > 500) a.value = b.value; // (never the one in the hand)
      const ak = [...a.childNodes]; const bk = [...b.childNodes];
      if (ak.length !== bk.length) { a.replaceChildren(...bk); return true; }
      ak.forEach((x, i) => { if (!hudSync(x, bk[i])) a.replaceChild(bk[i], x); });
      return true;
    }
    let hudTimer = 0;
    function tickHud(box) {
      const t = S() && S().timer;
      const out = box.querySelector('.hud-time');
      if (out && t) { const s = leftSecs(t); out.textContent = s > 0 ? clock(s) : 'Time!'; }
      const b = S() && S().brk;
      const brkOut = box.querySelector('.hud-brk');
      if (brkOut && b) { const s = Math.ceil(Math.max(0, b.endsAt - Date.now()) / 1000); brkOut.textContent = s > 0 ? clock(s) : 'Time!'; }
      const j = S() && S().players && S().players.join ? S().players.joinUntil : null; // (the join code leaves the TV by itself)
      const joinOut = box.querySelector('.hud-join-t');
      if (joinOut && j) joinOut.textContent = clock(Math.ceil(Math.max(0, j - Date.now()) / 1000));
      const dc = S() && S().dice;
      const diceOut = box.querySelector('.hud-dice-res');
      if (diceOut && dc) { const res = Date.now() < dc.t0 + (dc.reveal || 0) ? '…' : String(dc.kind === 'dice' ? dc.total : dc.kind === 'wheel' ? dc.label : dc.value); if (diceOut.textContent !== res) diceOut.textContent = res; }
      const inPop = ctx.popId() === 'timer' || ctx.popId() === 'toolbox';
      if (popTick && inPop) popTick();
      if (inPop && ctx.tick) ctx.tick();
      if ((t || b || j || dc) && !hudTimer) hudTimer = setInterval(() => tickHud(box), 250);
      if (!t && !b && !j && !dc && hudTimer) { clearInterval(hudTimer); hudTimer = 0; if (popTick && inPop) popTick(); if (inPop && ctx.tick) ctx.tick(); }
    }

    function update() {
      if (ui.selMark && !markOf(ui.selMark)) { ui.selMark = null; view().setSelectedMark(null); }
      tellRuler(); // (YI37.1: another ruleset: the phones' Aim follows, when the GM never picked the diagonals)
    }

    document.body.dataset.pointMode = ui.point.mode;
    document.body.dataset.drawMode = ui.draw.mode;

    return {
      buildTokenPop, tokenAround: () => tokSides, buildPointPop, buildDrawPop, buildMarkPop, buildTimerPop, noteMode, tableMarks, normTool, markKind, // (Third Builder (third-marks-tool): no Map notes panel; noteMode for J, normTool for old hotbar items)
      pointerDown, pointerMove, pointerUp, hover, leave, toolChanged, cycle, setMode, owns: (k) => OWN.has(k), leaveNoteMode, rulerFrom, rulerEnd, get rulerOn() { return !!armed; },
      cancelDrag: (d) => { if (!OWN.has(d.kind)) return; clearTimeout(d.sendT); if (d.kind === 'chalk') flushChalk(d, true); else if (d.kind === 'measure') showMeasure({ mapId: d.mapId, kind: 'measure', off: true }); }, // (audit 25 Dec 2026: a ruler dropped with Esc stayed on the TV until the next one)
      cardTarget, cardAnchor, card, markRadial, removeSelected, toggleSelectedHidden, selectMark, routeEnd, onAtlas,
      setTokenBrush, placeToken, tokenProps, placeParty, armParty, partyMissing, get partyArmed() { return partyArmed; }, counterStep, nextRound, prevTurn, endFight, renderHud, update, spotOff, spotOn: () => !!spotLast, sizeName, SIZES,
      // 4.10: Options → Tokens sets what new tokens get (size, hidden, numbers, name tag)
      tokPref: (k) => (k === 'size' ? ui.tok.sizeDef : ui.tok[k]), setTokPref: (k, v) => { ui.tok[k] = v; if (k === 'size') ui.tok.sizeDef = v; save(); ctx.refreshPop(); updateGhost(); }, // (YD22: Options' Size: a new picture's)
    };
  }

  function segDist(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1; const dy = y2 - y1;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2)) : 0;
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  return { create, SIZES, sizeName, sizeShort };
})();
