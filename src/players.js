// Prototype 1: the players move their own tokens from their phones.
// A phone that scanned the players' code picks a character of the party; its token on the live map then
// follows the stick: push and let go, one square (while pushing, the TV shows an arrow and the landing square),
// Dash in a fight, a ping on the TV. The phone's "up" is turned by the seat the player chose (calib: the TV's top
// edge glows while they point the stick at it). Prototype 6: no turning and no doors from the phone any more. The rules live here, in the main process; the phone only asks (remote.js → main.js →
// run()), and what it may do right now comes back in its state (forPhone()). The DM's panel (players-panel.js)
// reads view() and sets things with action().
//   a step    can't cross a wall or a closed door (vision.js knows them), can't land on another token that shows
//             (a GM-hidden one would give itself away), can't leave the map picture. (Glinn, 12 Dec 2026) In a fight a
//             player passes through the other players' tokens; Settings → Tokens on the table → "Tokens pass through each
//             other": every token through every token, in and out of fights
//   pace      free, or paused by the DM
//   a fight   (a turn order is running, shown on the TV or not; on another map on the TV: none) only on your turn. (Glinn, 12 Dec 2026) The stick steers a
//             ghost; back onto its path's square before takes a step off, Undo one; Move walks the path (never ending on
//             another token). No limits: a count of the turn's feet against the card's speed, every second diagonal 10 ft
//             (5-10-5) or every square the same (Settings → Tokens on the table → Diagonals); the squares walked leave a trace
//   speed     the character card's (Movement), 30 ft without one: only the counter's yardstick
//   vision    the token gets an eye of its own: a party light carried by it with the character card's darkvision
//   (Glinn, 12 Dec 2026, the phone in a fight, round 2)
//   cursor    on your turn the stick's circle becomes a touchpad: the thumb slides a cursor over the table (op 'slide',
//             relative, turned by the seat); the ghost goes there by the shortest way the app finds itself (route():
//             the diagonal rule in force, round walls, closed doors and tokens that block, as a step; a token the GM hid
//             is not there for it; with the map's fog on only through squares the table shows revealed). A tap pins the
//             way (op 'pin'); Undo takes the last pin, then the ghost. The way is the same plan the stick makes.
//   aim       the same pad: a thin line from the token to the cursor and its length by the ruler's rule; nothing moves
//   end turn  op 'end' on your own turn: the turn order moves on as the GM's Next (the GM's switch selfEnd)
//   conditions op 'cond': the player's own token's conditions on and off, as the GM sets them (the GM's switch selfCond)
'use strict';

const Vision = require('./renderer/vision');
const Geom = require('./renderer/geom');
const FXDATA = require('./renderer/fx-data'); // (5 Dec 2026: the ruleset's unit and movement rule)
const Fog = require('./fogpoint');
const Travel = require('./renderer/travel'); // (audit PHONE-1) // (12 Dec 2026: is a square revealed to the players? the cursor's route goes only there)

const DIRS = { n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0], nw: [-1, -1] };
const DEFAULTS = { on: false, pace: 'free', pings: true, eyes: true, speed: 30, trace: true, selfEnd: true, selfCond: true }; // (12 Dec 2026: the players end their own turn, set their own conditions) // (12 Dec 2026: no rest between steps any more)
const CARRIES = Object.keys(FXDATA.CARRIES); // (5 Dec 2026: every ruleset's carried lights; the panel's menu offers the campaign's, carriesOf)
const OPS = ['pick', 'unpick', 'move', 'aim', 'calib', 'point', 'look', 'turn', 'undo', 'go', 'cursor', 'slide', 'pin', 'end', 'cond']; // ('point': the Ping button; "ping" is remote.js's own "are you there"; 11 Dec 2026: 'look', 'turn')

// do two segments cross (parallel ones never do: a path along a wall is not through it)
function cross(ax, ay, bx, by, cx, cy, dx, dy) {
  const r = [bx - ax, by - ay]; const s = [dx - cx, dy - cy];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-9) return false;
  const qp = [cx - ax, cy - ay];
  const t = (qp[0] * s[1] - qp[1] * s[0]) / den;
  const u = (qp[0] * r[1] - qp[1] * r[0]) / den;
  return t > -1e-9 && t < 1 + 1e-9 && u > -1e-9 && u < 1 + 1e-9;
}

function create(o) {
  // o: { store, state, settings: () => settings, save, handle, charOf, charFile, charTokOwner, initInfo, fightHere: (mapId) => bool, faceUrl, faceFor, ping, calib, devices: () => [...], connected: (dev) => bool, log }
  const S = () => { const s = o.settings(); if (!s.players || typeof s.players !== 'object') s.players = {}; return s.players; };
  const opt = () => { const P = { ...DEFAULTS, ...S() }; P.pace = P.pace === 'paused' ? 'paused' : 'free'; return P; }; // (12 Dec 2026: Movement, the group pace, is gone)
  // 5 Dec 2026 (rulesets): the game's unit (5 ft or 2 m a square) and its movement rule (fx-data.js RULES.grid, .move)
  const R = () => (o.rules ? o.rules() : { grid: { cell: 5, unit: 'ft' }, move: { diag: 'dmg', stat: null, statDefault: 0 } });
  const cell = () => R().grid.cell;
  const mem = new Map(); // device id → { lastStep, pingAt, aimAt, actAt, aiming, handed: { mapId, id } }
  const M = (dev) => { let m = mem.get(dev.id); if (!m) { m = { lastStep: 0, pingAt: 0, aimAt: 0, actAt: 0, aiming: false, handed: dev.handed && dev.handed.id ? { mapId: dev.handed.mapId, id: dev.handed.id } : null }; mem.set(dev.id, m); } return m; };
  // (audit YM30) a handed token is kept on the device record too: it stays handed after a restart
  const unhand = (dev) => { M(dev).handed = null; delete dev.handed; };
  // Prototype 3: what a turn allows belongs to the character, not to the phone (a second phone is no second turn)
  const turns = new Map(); // character → { turnKey, used, diag, trail, plan, walking }
  // (used: the feet walked this turn; diag: its diagonal steps; trail: the squares walked, { mapId, id (token), pts: [{ x, y, ft }] };
  // plan: the ghost, { mapId, id, x0, y0 (where the token stood), hx, hy (its square), pts: [{ x, y, d (diagonal) }] })
  const T = (name) => { let t = turns.get(name); if (!t) { t = { turnKey: null, used: 0, diag: 0, trail: null, plan: null, walking: false }; turns.set(name, t); } return t; };
  // (Glinn, 12 Dec 2026) Settings → Tokens on the table: the phones' diagonal rule (else the ruleset's) and passing through
  const TK = () => o.settings().tokens || {};
  const diagRule = () => (['dmg', 'one'].includes(TK().diag) ? TK().diag : R().move.diag);
  const passAll = () => TK().pass === true;
  const changed = () => { if (o.changed) o.changed(); };
  // (audit YM6) what a phone shows of its token goes to the GM screen only while the GM hides that token: a sneaking
  // rogue's thumb never shows the table where they are
  const hiddenTok = (id) => { const map = live(); const l = id && map ? map.layers.find((q) => q.id === id) : null; return !!(l && l.hidden); };
  const ping = (msg) => o.ping(hiddenTok(msg.id) && !msg.off && !(msg.kind === 'aim' && !msg.to) ? { ...msg, gmOnly: true } : msg); // (what clears a mark goes everywhere)
  const same = (a, b) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;
  // UI audit VE8: a character is taken while its phone is connected. A phone that left (a dead battery, a new phone)
  // keeps its character until another phone picks it: that pick goes through at once (it waited a minute before).
  const open = () => !!o.store.cur; // (UI audit VE1: no campaign open is no reason to forget who a phone is)
  // UI audit VE6: what a phone is called: the name the GM gave it, else its character's ("Mira's iPhone"), else the browser's
  const labelOf = (d) => (d.named || !d.char ? d.name : `${d.char} · ${d.name}`); // (audit YM30: "Mira · Anna's iPhone", not "Mira's Anna's iPhone")
  const CLOSED = { ok: false, why: 'closed', error: 'The GM has no campaign open yet' };
  const live = () => shownMap(o.state.liveMapId ? o.store.map(o.state.liveMapId) : null);
  // (audit PHONE-1) a travel map that goes: every token where it shows on the table now, not where it is kept, so a step,
  // a block, the aim, the cursor and a ping start from there (layer.update takes a place on the table: mapstate.travelMoved)
  function shownMap(m) {
    if (!m || !Travel.active(m.travel)) return m;
    const g = (m.grid && m.grid.size) || 1; const now = Date.now();
    const layers = m.layers.map((l) => {
      if (l.role !== 'token' || !Number.isFinite(l.x)) return l;
      const d = Travel.tokOff(l, m.travel, m.layers, now);
      return d[0] || d[1] ? { ...l, x: l.x + d[0] * g, y: l.y + d[1] * g } : l;
    });
    return { ...m, layers };
  }
  const party = () => { const c = o.store.cur; if (!c) return []; const away = new Set(c.meta.away || []); return (c.meta.party || []).filter((n) => !away.has(n)); };
  const holders = () => o.devices().filter((d) => d.role === 'player' && d.char);
  const holderOf = (name, butDev) => holders().find((d) => d.char === name && (!butDev || d.id !== butDev.id)) || null;

  // ---------- the token a phone drives ----------
  function tokensOf(map, name) {
    return (map.layers || []).filter((l) => l.role === 'token' && (o.ownerOf ? o.ownerOf(l) : o.charTokOwner(l, true)) === name); // (Prototype 17: also a token the DM made theirs)
  }
  function tokenOf(dev, map = live()) {
    if (!map || !dev.char) return null;
    const m = M(dev);
    if (m.handed && m.handed.mapId === map.id) {
      const t = map.layers.find((l) => l.id === m.handed.id && l.role === 'token');
      if (!t) unhand(dev); // (the token is gone)
      else {
        // (audit YM10) a handed token with its own place in the turn order: on the character's own turn the phone moves the character
        const F = fight();
        if (!(F && F.ownToks.includes(t.id) && !F.toks.includes(t.id) && F.pcs.includes(dev.char))) return t;
      }
    }
    const list = tokensOf(map, dev.char);
    return list.find((t) => !t.hidden) || list[0] || null;
  }
  // (audit PHONE-14) the token stayed on another floor of the stack on the table: which one
  function floorWord(dev, map) {
    const f = o.floorsOf ? o.floorsOf(map.id) : null; if (!f || !dev.char) return null;
    const i = f.indexOf(map.id);
    for (const [j, id] of f.entries()) {
      const m = id !== map.id && o.store.map(id); if (!m || !tokensOf(m, dev.char).length) continue;
      const n = Math.abs(i - j); const way = j < i ? 'below' : 'above';
      return n === 1 ? `Your token is on the floor ${way}` : `Your token is ${n} floors ${way}`;
    }
    return null;
  }
  const tokName = (t) => `${t.name}${t.n ? ` ${t.n}` : ''}`;

  // ---------- the fight: whose turn, how far they still may go ----------
  // Prototype 6: a fight is a turn order that is running, whether the TV shows it or not
  // (Glinn 25 Dec 2026: only on its own map and that map's floors: on another map on the TV the players move as without a
  // fight. any: wherever it is, for the squares walked on the GM screen)
  function fight(any = false) {
    const I = o.initInfo(true);
    if (!I || !I.running || I.cur < 0) return null;
    if (!any && o.fightHere && !o.fightHere(I.mapId)) return null;
    const unit = I.units[I.cur];
    if (!unit) return null;
    const ents = I.entries.filter((e) => unit.ids.includes(e.id));
    const pcs = ents.filter((e) => e.pc).map((e) => e.name);
    // (audit YM10) the tokens of whose turn it is, and every token with an entry of its own (a wolf handed to a phone)
    const toks = ents.flatMap((e) => e.tokens || []); const ownToks = I.entries.flatMap((e) => (e.pc ? [] : e.tokens || []));
    // (12 Dec 2026) who comes next, for "You're next": the next unit the GM's Next would give the turn to (those out of the
    // fight skipped, as Next does), the hidden ones skipped as if they were not in the list: nothing of them shows
    const byId = new Map(I.entries.map((e) => [e.id, e]));
    let next = [];
    for (let k = 1; k < I.units.length; k++) {
      const u = I.units[(I.cur + k) % I.units.length];
      const es = u.ids.map((id) => byId.get(id)).filter(Boolean);
      if (u.out || !es.length || es.every((e) => (e.hidden || e.unseen) && !e.pc)) continue; // (audit 25 Dec 2026: nor one under the fog, whom the TV's turn order leaves out too: no "You're next" meant that somebody was there)
      next = es.filter((e) => e.pc).map((e) => e.name);
      break;
    }
    // (who: a player by name; anyone else as the players' screen names it, "??" for one they have not met, never the DM's own name)
    return { key: `${I.turn}:${(o.combatRound && o.combatRound()) ?? ''}`, who: pcs.length ? pcs.join(' and ') : (o.turnName ? o.turnName() : 'someone else'), pcs, toks, ownToks, next, mapId: I.mapId };
  }
  // the character card's speed (the counter's yardstick; 12 Dec 2026: no extra moves any more)
  // (5 Dec 2026, Cyberpunk RED: the card holds a MOVE stat instead; a turn is MOVE times 2 m, a card without one walks 4 squares)
  const speedOf = (name) => {
    if (String(name).startsWith('#')) return R().move.stat ? R().move.statDefault * cell() : 30; // (audit YM10: a handed token of its own: no card, the default)
    const ch = o.charOf(name) || {}; const mv = R().move;
    if (mv.stat) { const n = Number(ch.move); return (n >= 1 ? n : mv.statDefault) * cell(); }
    const v = Number(ch.speed); return v >= 5 ? v : 30; // (P3: a card without a speed walks 30 ft; the campaign speed of before F4 no longer counts)
  };
  // (Glinn, 12 Dec 2026: no limits, only a count) this character's turn: the feet walked, its diagonals, the squares
  // walked, the ghost; all of it anew when a new turn begins (a ghost not walked is dropped with it)
  function turnOf(name, F) {
    const m = T(name);
    if (m.turnKey !== F.key) { dropped(name, m); m.turnKey = F.key; m.used = 0; m.diag = 0; m.trail = null; m.plan = null; }
    return m;
  }
  // (audit YM14) a ghost the turn left behind: dropped, as before, but the GM is told (the phone says "Path dropped" itself)
  function dropped(name, m) {
    if (!m.plan || !m.plan.pts || !m.plan.pts.length || m.walking) return;
    m.plan = null;
    const who = String(name).startsWith('#') ? (() => { const id = String(name).slice(1); const map = live(); const t = map && map.layers.find((l) => l.id === id); return t ? tokName(t) : null; })() : name;
    if (o.say) o.say(who ? `${who}'s path was not walked` : 'A path was not walked');
  }
  // a step's feet: one square, or under 5-10-5 two for every second diagonal of the turn (n: the turn's diagonals before it)
  const stepCost = (diagonal, n) => (diagonal && diagRule() === 'dmg' && n % 2 === 1 ? 2 : 1) * cell();
  // the ghost of this turn, if the token still stands where it stood when the ghost set out (the GM may have dragged it)
  function planOf(name, map, tok, F) {
    const m = turnOf(name, F); const P = m.plan;
    if (!P) return null;
    if (!map || !tok || P.mapId !== map.id || P.id !== tok.id || !same({ x: P.x0, y: P.y0 }, tok)) {
      if (map && tok && P.mapId === map.id && P.id === tok.id) m.movedBy = (m.movedBy || 0) + 1; // (audit YV8.6: the token was moved under the ghost: the phone says so)
      m.plan = null; return null;
    }
    return P;
  }
  const planFt = (m, P) => { let n = m.diag; let ft = 0; for (const p of P.pts) { ft += stepCost(p.d, n); if (p.d) n += 1; } return ft; };
  // the token the ghost would stop on (Move waits until it walks on), and how the phone names it (never a DM token's name)
  function stopOf(map, tok, P) {
    if (!P || !P.pts.length) return null;
    const e = P.pts[P.pts.length - 1];
    return tokenAt(map, map.grid, tok, Geom.toLocal(map.grid, e.x, e.y));
  }
  // (audit PHONE-2) one square of a laid path, checked again as things are now (a door closed, a monster stepped in):
  // target()'s answer for the way from a to b; a leg it cannot name (not one square) passes
  function legOf(map, tok, a, b, F) {
    const g = map.grid; const s = g.size || 1; const A = Geom.toLocal(g, a.x, a.y); const B = Geom.toLocal(g, b.x, b.y);
    const di = Math.round((B.u - A.u) / s); const dj = Math.round((B.v - A.v) / s);
    if (Geom.isHex(g)) return Math.abs(Math.hypot(b.x - a.x, b.y - a.y) - s) < 0.05 * s ? reach(map, tok, a, { x: b.x, y: b.y }, F, false) : { ok: true };
    return Math.max(Math.abs(di), Math.abs(dj)) === 1 ? reach(map, tok, a, { x: b.x, y: b.y }, F, !!(di && dj)) : { ok: true };
  }
  function pathBlock(map, tok, P, F) {
    let a = { x: P.hx, y: P.hy };
    for (const p of P.pts) { const t = legOf(map, tok, a, p, F); if (!t.ok) return t; a = p; }
    return null;
  }
  const stopText = (other) => { const who = o.charTokOwner(other, true); return `${who || 'Someone'} stands there: walk on`; };

  // ---------- what blocks a step ----------
  function footprint(g, u, v, cells, inset) {
    const half = (cells * g.size) / 2 - inset;
    return [[u - half, v - half], [u + half, v - half], [u + half, v + half], [u - half, v + half]];
  }
  // (17 Dec 2026, travel maps) once the ground has moved, the phones go by the table as the TV shows it: no walls, no
  // fog, no end of the picture (it repeats on); a step is a square on the table, on the ground or on the boat
  const travels = (map) => !!(map && map.travel && map.travel.on);
  const NO_WALLS = new Float64Array(0);
  const feetOf = (map) => (travels(map) ? NO_WALLS : Vision.movers(map));
  // (26 Dec 2026, on hexes) the middles of the hexes a token takes, from its own middle. Glinn: a token may stand on a hex a
  // wall cuts as long as the hex's middle is inside; so every one of its hexes' middles has to get through
  const hexMids = (g, p, cells) => Geom.hexesOf(g, p.x, p.y, cells).map((c) => { const m = Geom.hexCenter(g, c.q, c.r); return [m.x - p.x, m.y - p.y]; });
  const offLine = (x, y, x1, y1, x2, y2) => { const dx = x2 - x1; const dy = y2 - y1; const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(x - x1 - t * dx, y - y1 - t * dy); };
  function wallAcross(g, p, q, mids, segs) {
    const E = 0.02 * g.size; const dx = q.x - p.x; const dy = q.y - p.y; const k = E / (Math.hypot(dx, dy) || 1);
    for (const [mx, my] of mids) for (let i = 0; i < segs.length; i += 4) {
      // (a middle on the wall itself is not inside; a token the GM put on one may walk off it, to either side)
      if (offLine(q.x + mx, q.y + my, segs[i], segs[i + 1], segs[i + 2], segs[i + 3]) < E) return true;
      if (cross(p.x + mx + dx * k, p.y + my + dy * k, q.x + mx, q.y + my, segs[i], segs[i + 1], segs[i + 2], segs[i + 3])) return true;
    }
    return false;
  }
  function wallBetween(map, g, a, b, cells, segs = feetOf(map), mids = null) { // (Prototype 14: windows and invisible walls stop feet too)
    if (!segs.length) return false;
    if (Geom.isHex(g)) { const p = Geom.fromLocal(g, a.u, a.v); return wallAcross(g, p, Geom.fromLocal(g, b.u, b.v), mids || hexMids(g, p, cells), segs); }
    const A = footprint(g, a.u, a.v, cells, 0.3 * g.size); const B = footprint(g, b.u, b.v, cells, 0.3 * g.size);
    const paths = [[Geom.fromLocal(g, a.u, a.v), Geom.fromLocal(g, b.u, b.v)]];
    for (let i = 0; i < 4; i++) paths.push([Geom.fromLocal(g, A[i][0], A[i][1]), Geom.fromLocal(g, B[i][0], B[i][1])]);
    for (const [p, q] of paths) {
      for (let i = 0; i < segs.length; i += 4) if (cross(p.x, p.y, q.x, q.y, segs[i], segs[i + 1], segs[i + 2], segs[i + 3])) return true;
    }
    return false;
  }
  function tokenAt(map, g, tok, b) {
    const s = g.size;
    const hb = (tok.size || 1) * s / 2 - 0.1 * s;
    // (a GM's token wholly under the fog is not there either: a red arrow or "Someone is in the way" gave it away)
    const seen = seenOf(map);
    // (1 Jan 2027: nor one on explored ground that nobody sees right now, which the TV leaves out)
    const mine = (l) => !!(o.ownerOf ? o.ownerOf(l) : o.charTokOwner(l, true)); let out = null;
    const unseen = (l) => (out || (out = Vision.outOfSight(map, mine))).has(l.id);
    const covered = (l, r) => !!seen && !mine(l) && (unseen(l) || ![[0, 0], [-r, -r], [r, -r], [r, r], [-r, r]].some(([x, y]) => seen(l.x + x, l.y + y)));
    if (Geom.isHex(g)) { // (no hex of the one is a hex of the other)
      const at = Geom.fromLocal(g, b.u, b.v); const w = Geom.tokenSpan(g, tok.size || 1); let own = null;
      for (const l of map.layers) {
        if (l.role !== 'token' || l.id === tok.id || l.hidden) continue;
        const wl = Geom.tokenSpan(g, l.size || 1);
        if (Math.hypot(l.x - at.x, l.y - at.y) > ((w + wl) / 2 + 1.2) * s) continue;
        if (!own) own = new Set(Geom.hexesOf(g, at.x, at.y, tok.size || 1).map((c) => `${c.q},${c.r}`));
        if (Geom.hexesOf(g, l.x, l.y, l.size || 1).some((c) => own.has(`${c.q},${c.r}`)) && !covered(l, (wl / 2 - 0.15) * s)) return l;
      }
      return null;
    }
    for (const l of map.layers) {
      if (l.role !== 'token' || l.id === tok.id || l.hidden) continue;
      const p = Geom.toLocal(g, l.x, l.y);
      const hl = (l.size || 1) * s / 2 - 0.1 * s;
      if (Math.abs(p.u - b.u) < hb + hl && Math.abs(p.v - b.v) < hb + hl && !covered(l, hl)) return l;
    }
    return null;
  }
  function offMap(map, x, y) {
    const bg = map.bg;
    if (!bg || (bg.rotation || 0) % 360 !== 0 || travels(map)) return false;
    const w = bg.span || (bg.scale != null && bg.nw ? bg.nw * bg.scale : 0);
    if (!w || !bg.nw || !bg.nh) return false;
    const hgt = bg.nh * (w / bg.nw);
    const x0 = bg.x || 0; const y0 = bg.y || 0;
    return x < x0 || y < y0 || x > x0 + w || y > y0 + hgt;
  }

  // a token another may pass through: in a fight the other players' tokens; with "Tokens pass through each other" any
  const passes = (other, F) => passAll() || (!!F && party().includes((o.ownerOf ? o.ownerOf(other) : o.charTokOwner(other, true)) || ''));
  // where a step would land, and whether it may: { to, ok, error } (from: the ghost's square in a fight, else the token's)
  function target(map, tok, dir, from = null, F = null) {
    const d = Object.hasOwn(DIRS, dir) ? DIRS[dir] : null; // (bug hunt PH1, 30 Nov 2026: "constructor" was a way too, and led to no place at all)
    if (!d) return { ok: false, error: 'Which way?' };
    const g = map.grid; const s = g.size || 1;
    const cells = tok.size || 1;
    const p0 = from ? { x: from.x, y: from.y } : Geom.snap(g, tok.x, tok.y, cells);
    if (Geom.isHex(g)) return reach(map, tok, p0, Geom.hexGo(g, p0, dir, cells), F, false);
    const v = turned(g, d[0] * s, d[1] * s);
    return reach(map, tok, p0, { x: p0.x + v.x, y: p0.y + v.y }, F, !!(d[0] && d[1]));
  }
  // a way on the table (x right, y down) as the grid lies there: turned with a slanted grid, by 45 degrees at most (on hexes
  // 15). (26 Dec 2026: a map turned by a quarter turns its grid by 90 degrees: up on the phone went to the side)
  function turned(g, x, y) {
    const a0 = g.angle || 0; const a = (Geom.isHex(g) ? Geom.hexUpright(g).angle : a0 - 90 * Math.round(a0 / 90)) * Math.PI / 180;
    return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) };
  }
  // may the token go from p0 to the place beside it?
  function reach(map, tok, p0, to, F, diagonal) {
    const g = map.grid; const cells = tok.size || 1; const a0 = Geom.toLocal(g, p0.x, p0.y); const b0 = Geom.toLocal(g, to.x, to.y);
    if (offMap(map, to.x, to.y)) return { ok: false, to, error: 'The map ends here' };
    if (wallBetween(map, g, a0, b0, cells)) return { ok: false, to, error: 'A wall is in the way' };
    const other = tokenAt(map, g, tok, b0);
    if (other && !passes(other, F)) { const who = o.charTokOwner(other, true); return { ok: false, to, error: who ? `${who} is standing there` : 'Someone is in the way' }; } // (no names of the DM's tokens)
    return { ok: true, to, from: p0, diagonal };
  }
  // ---------- (Glinn, 12 Dec 2026) the cursor's route ----------
  // The shortest way from a square through the pins to the cursor's square, step by step as the stick would go (eight
  // ways; a step is refused for the same reasons target() refuses it). Costs under 5-10-5 depend on how many diagonals
  // came before, so the search runs on (square, parity); with pins it runs on (leg, square, parity) and a pin's square
  // leads on to the next leg, so the whole way is the shortest one, not leg by leg. A* with a lower bound per leg; it gives
  // up after ROUTE_CAP squares taken from the queue (a way that long is no way). Squares the players have not seen are not
  // there for it when the map's fog is on (fogpoint.js), and a token the GM hid is not there either (tokenAt skips it).
  const ROUTE_CAP = 25000; const ROUTE_FAR = 80; // (squares taken from the queue; how far from the start a way may wander)
  const fogMemo = new Map(); // map id → { sig, seen }
  function seenOf(map) {
    const f = map.fog || {};
    if (!f.enabled || travels(map)) return null;
    const ops = f.ops || []; const last = ops[ops.length - 1];
    const sig = `${f.base}|${ops.length}|${last ? last.id : ''}|${last ? (last.pts || last.polys || []).length : 0}`; // (audit 25 Dec 2026: polys, the brush that stops at walls: its stroke grew on and the way still went round it)
    const m = fogMemo.get(map.id);
    if (m && m.sig === sig) return m.seen;
    const seen = Fog.make(map, o.maskOf || null);
    fogMemo.set(map.id, { sig, seen });
    return seen;
  }
  function wallIndex(map, g) {
    const segs = feetOf(map); const B = (g.size || 1) * 2; const cells = new Map();
    for (let i = 0; i < segs.length; i += 4) {
      const x0 = Math.floor(Math.min(segs[i], segs[i + 2]) / B); const x1 = Math.floor(Math.max(segs[i], segs[i + 2]) / B);
      const y0 = Math.floor(Math.min(segs[i + 1], segs[i + 3]) / B); const y1 = Math.floor(Math.max(segs[i + 1], segs[i + 3]) / B);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 4000) continue; // (a wall that long: never; kept out of the index rather than slowing every step)
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = `${x},${y}`; let a = cells.get(k); if (!a) cells.set(k, a = []); a.push(i); }
    }
    // the walls near a box of the map, as one flat list like Vision.movers
    return (bx0, by0, bx1, by1) => {
      const out = []; const had = new Set();
      for (let x = Math.floor(bx0 / B); x <= Math.floor(bx1 / B); x++) for (let y = Math.floor(by0 / B); y <= Math.floor(by1 / B); y++) {
        for (const i of cells.get(`${x},${y}`) || []) if (!had.has(i)) { had.add(i); out.push(segs[i], segs[i + 1], segs[i + 2], segs[i + 3]); }
      }
      return out;
    };
  }
  const DIR_LIST = Object.values(DIRS);
  const HEX_LIST = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, -1], [-1, 1]]; // (steps along the grid's two axes, geom.js hexBasis)
  // from: { x, y } the square it starts on (its centre, token-sized); par: diagonals before it, odd or even; goals: the
  // squares to reach in order. → { ok, pts: [{ x, y, d }], why }
  function route(map, tok, F, from, par0, goals) {
    const g = map.grid; const s = g.size || 1; const cells = tok.size || 1;
    // (26 Dec 2026) on hexes the same search with six ways, all alike: counted from the start's place, so that a big token
    // keeps to its own kind of corner
    const hex = Geom.isHex(g); const G0 = hex ? { ...g, ox: from.x, oy: from.y } : null; const mids = hex ? hexMids(g, from, cells) : null; const LIST = hex ? HEX_LIST : DIR_LIST;
    const dmg = !hex && diagRule() === 'dmg';
    const seen = seenOf(map);
    const near = wallIndex(map, g);
    const a0 = Geom.toLocal(g, from.x, from.y);
    const loc = (i, j) => { if (!hex) return { u: a0.u + i * s, v: a0.v + j * s }; const c = Geom.hexCenter(G0, i, j); return Geom.toLocal(g, c.x, c.y); };
    const ij = (p) => { if (hex) { const c = Geom.hexAt(G0, p.x, p.y); return [c.q, c.r]; } const l = Geom.toLocal(g, p.x, p.y); return [Math.round((l.u - a0.u) / s), Math.round((l.v - a0.v) / s)]; };
    const G = goals.map(ij);
    const okSq = new Map(); // "i,j" → may stand there (seen, on the map, no token that blocks)
    const stand = (i, j) => {
      const k = `${i},${j}`;
      if (okSq.has(k)) return okSq.get(k);
      const L = loc(i, j); const p = Geom.fromLocal(g, L.u, L.v);
      let ok = Math.abs(i) <= ROUTE_FAR && Math.abs(j) <= ROUTE_FAR && !offMap(map, p.x, p.y) && (!seen || seen(p.x, p.y));
      if (ok) { const other = tokenAt(map, g, tok, L); if (other && !passes(other, F)) ok = false; }
      okSq.set(k, ok);
      return ok;
    };
    for (const [i, j] of G) {
      if (stand(i, j) || (i === 0 && j === 0)) continue;
      const L = loc(i, j); const p = Geom.fromLocal(g, L.u, L.v);
      return { ok: false, pts: [], why: seen && !seen(p.x, p.y) ? 'covered' : 'blocked' };
    }
    const stepMemo = new Map();
    const canStep = (i, j, n) => {
      const k = `${i},${j},${n}`;
      if (stepMemo.has(k)) return stepMemo.get(k);
      const d = LIST[n]; const A = loc(i, j); const Bq = loc(i + d[0], j + d[1]);
      let ok = stand(i + d[0], j + d[1]);
      if (ok) {
        const pa = Geom.fromLocal(g, A.u, A.v); const pb = Geom.fromLocal(g, Bq.u, Bq.v); const r = cells * s;
        const segs = near(Math.min(pa.x, pb.x) - r, Math.min(pa.y, pb.y) - r, Math.max(pa.x, pb.x) + r, Math.max(pa.y, pb.y) + r);
        ok = !wallBetween(map, g, A, Bq, cells, segs, mids);
      }
      stepMemo.set(k, ok);
      return ok;
    };
    // cost in cells (5-10-5: a diagonal costs 1, or 2 when an odd number came before); a hair more for a diagonal, so a
    // way of equal length keeps to straight lines
    const lower = (a, b) => { if (hex) { const q = b[0] - a[0]; const r = b[1] - a[1]; return Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)); } const du = Math.abs(a[0] - b[0]); const dv = Math.abs(a[1] - b[1]); const dg = Math.min(du, dv); return Math.max(du, dv) + (dmg ? Math.floor(dg / 2) : 0); };
    const rest = G.map((_, k) => G.slice(k + 1).reduce((t, q, m) => t + lower(G[k + m], q), 0)); // (from goal k to the last one)
    // (on hexes many ways are equally short: the one closest to the straight line of its leg)
    const stray = (leg, i, j) => { const A = leg ? G[leg - 1] : [0, 0]; const B = G[leg]; const a = Geom.hexCenter(G0, A[0], A[1]); const b = Geom.hexCenter(G0, B[0], B[1]); const p = Geom.hexCenter(G0, i, j); return offLine(p.x, p.y, a.x, a.y, b.x, b.y) / s; };
    const h = (leg, i, j) => lower([i, j], G[leg]) + rest[leg];
    const heap = []; // [f, g, key, leg, i, j, par]
    const push = (e) => { heap.push(e); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
    const pop = () => { const top = heap[0]; const last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1; const r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
    const best = new Map(); const prev = new Map();
    const P0 = dmg ? par0 % 2 : 0;
    // a leg whose goal is where it stands is done at once
    let leg0 = 0; while (leg0 < G.length && G[leg0][0] === 0 && G[leg0][1] === 0) leg0 += 1;
    if (leg0 >= G.length) return { ok: true, pts: [] };
    const k0 = `${leg0}|0|0|${P0}`;
    best.set(k0, 0); push([h(leg0, 0, 0), 0, k0, leg0, 0, 0, P0]);
    let taken = 0; let end = null;
    while (heap.length) {
      const [, gc, key, leg, i, j, par] = pop();
      if (gc > (best.get(key) ?? Infinity) + 1e-9) continue;
      if (++taken > ROUTE_CAP) return { ok: false, pts: [], why: 'far' };
      if (leg === G.length - 1 && i === G[leg][0] && j === G[leg][1]) { end = key; break; }
      for (let n = 0; n < LIST.length; n++) {
        if (!canStep(i, j, n)) continue;
        const d = LIST[n]; const diag = !hex && !!(d[0] && d[1]);
        const ni = i + d[0]; const nj = j + d[1];
        const np = dmg && diag ? 1 - par : par;
        const c = (diag ? (dmg && par === 1 ? 2 : 1) + 0.001 : hex ? 1 + 0.0005 * Math.min(20, stray(leg, ni, nj)) : 1);
        let nl = leg; while (nl < G.length - 1 && ni === G[nl][0] && nj === G[nl][1]) nl += 1; // (a pin's square: on to the next leg)
        const nk = `${nl}|${ni}|${nj}|${np}`;
        const ng = gc + c;
        if (ng < (best.get(nk) ?? Infinity) - 1e-9) { best.set(nk, ng); prev.set(nk, [key, diag]); push([ng + h(nl, ni, nj), ng, nk, nl, ni, nj, np]); }
      }
    }
    if (!end) return { ok: false, pts: [], why: 'none' };
    const out = [];
    for (let k = end; prev.has(k);) {
      const [pk, diag] = prev.get(k); const [, i, j] = k.split('|').map(Number);
      const L = loc(i, j); const p = Geom.fromLocal(g, L.u, L.v);
      out.push({ x: p.x, y: p.y, d: diag });
      k = pk;
    }
    return { ok: true, pts: out.reverse() };
  }

  const aimMsg = (map, tok, dev, t, from = tok) => ({ kind: 'aim', mapId: map.id, id: tok.id, x: from.x, y: from.y, to: t ? t.to || null : null, ok: !!(t && t.ok), cells: tok.size || 1, color: (o.charOf(dev.char) || {}).color || null });

  // (audit YM10) whose turn counts for this phone's token: the character's, or "#<token id>" for a handed token that has
  // its own entry in the turn order (a wolf: its own turn, its own count)
  const turnKeyOf = (dev, tok, F) => { const h = M(dev).handed; return h && tok && h.id === tok.id && F && F.ownToks.includes(tok.id) ? `#${tok.id}` : dev.char; };
  const mineIn = (key, F) => (String(key).startsWith('#') ? F.toks.includes(key.slice(1)) : F.pcs.includes(key));
  // ---------- may this phone move right now? ----------
  function allowed(dev, map, tok) {
    const P = opt();
    if (!P.on) return { ok: false, why: 'off', error: 'Moving is off' };
    if (o.state.atlas) return { ok: false, why: 'world', error: 'The world map is on the table' }; // (YP2: nothing moves unseen under it)
    if (!map) return { ok: false, why: 'noMap', error: 'Nothing is on the table yet' };
    if (!tok) return { ok: false, why: 'noToken', error: floorWord(dev, map) || 'Your token is not on this map' };
    if (P.pace === 'paused') return { ok: false, why: 'paused', error: 'Paused by the GM' };
    // (audit YV13) a dark table, a break or the session's title on the TV pause the phones too (a preview on the GM screen does not)
    if (o.state.blackout && !o.state.blackoutPreview) return { ok: false, why: 'paused', error: 'The table is dark' };
    if (o.state.brk && !o.state.brk.preview) return { ok: false, why: 'paused', error: 'Break' };
    if (o.state.title && !o.state.title.preview) return { ok: false, why: 'paused', error: 'The session\'s title is on the table' };
    const F = fight();
    if (F) {
      // (audit YM10) a handed token with its own entry moves on its own turn, counted under its own key
      const me = turnKeyOf(dev, tok, F);
      const F2 = { ...F, me };
      if (!mineIn(me, F)) return { ok: false, why: 'turn', error: `Not your turn: ${F.who}`, F: F2 };
      return { ok: true, F: F2 };
    }
    return { ok: true };
  }

  // ---------- the eye ----------
  // Prototype 17: every player token's eye is kept by main.js (syncEyes), phone or not; a token handed to a phone is
  // that player's too while the phone holds it
  function heldBy(mapId, tokenId) {
    for (const d of holders()) { const m = M(d); if (m.handed && m.handed.mapId === mapId && m.handed.id === tokenId) return d.char; }
    return null;
  }

  // the arrow and the landing square of one phone on the TV
  function showAim(dev, dir, n) {
    const map = live(); const tok = tokenOf(dev, map);
    if (!map || !tok || !dev.char) return;
    const m = M(dev);
    const can = allowed(dev, map, tok);
    // (audit YM3) a phone that may not move draws nothing on the TV: no red arrow from a fidgeting thumb on another's turn
    if (!can.ok) { if (m.aiming) { m.aiming = false; ping(aimMsg(map, tok, dev, null)); } return; }
    m.aimAt = Date.now(); m.aiming = true; m.aimN = n || 0;
    const P = can.F ? planOf(can.F.me, map, tok, can.F) : null;
    const from = P && P.pts.length ? P.pts[P.pts.length - 1] : null;
    const t = target(map, tok, dir, from, can.F);
    ping(aimMsg(map, tok, dev, t, from || tok));
  }

  // ---------- (Glinn, 12 Dec 2026) the cursor and Aim ----------
  // A phone's cursor (M(dev).cur): { mode 'cursor' | 'aim', key (the turn it belongs to), mapId, id (the token), x, y (map
  // inches, where the thumb has slid it; the ring stands on the square under it), pins: [{ x, y }], base (the stick's
  // ghost steps from before the cursor came on: the way goes on from their end), noway, seq (counts up with every change:
  // the windows keep the newest of what comes by ping and by state) }. Its ring goes to the windows by ping at once; the
  // route and the state at most every ROUTE_MS while the thumb moves, and once when it lifts.
  const ROUTE_MS = 125;
  let curSeq = 0;
  // the place under a point. On hexes a whole number of hexes from where the token stands: a big one keeps to its kind of corner
  function sqOf(map, tok, p) {
    const g = map.grid; if (!Geom.isHex(g)) return Geom.snap(g, p.x, p.y, tok.size || 1);
    const o = Geom.snap(g, tok.x, tok.y, tok.size || 1); const w = Geom.hexShift(g, p.x - o.x, p.y - o.y); return { x: o.x + w.x, y: o.y + w.y };
  }
  function curOf(dev, map = live(), tok = tokenOf(dev, map)) {
    const m = M(dev); const C = m.cur;
    if (!C) return null;
    if (!map || !tok || C.mapId !== map.id || C.id !== tok.id || !opt().on) { m.cur = null; return null; }
    if (C.mode === 'aim' && ['paused', 'world'].includes(allowed(dev, map, tok).why)) { m.cur = null; return null; } // (audit 25 Dec 2026: Paused, a dark table, a break: the Aim line goes too, see PHONE-8 below)
    if (C.mode === 'cursor') { const can = allowed(dev, map, tok); if (!can.ok || !can.F || can.F.key !== C.key) { m.cur = null; return null; } }
    return C;
  }
  // the ruler's diagonal rule (the GM screen tells it, play-tools.js; else the ruleset's) and a distance by it
  const rulerRule = () => { const r = S().ruler; return ['phb', 'dmg', 'real'].includes(r) ? r : (R().diag || 'phb'); };
  function aimText(map, tok, C) {
    const g = map.grid; const s = g.size || 1;
    if (Geom.isHex(g)) return `${Geom.hexSteps(g, sqOf(map, tok, tok), sqOf(map, tok, C)) * cell()} ${R().grid.unit}`; // (audit 25 Dec 2026: hexes counted as the ruler counts them, not as squares; 4.1: from place to place of its size)
    const A = sqOf(map, tok, tok); const Bq = sqOf(map, tok, C);
    const a = Geom.toLocal(g, A.x, A.y); const b = Geom.toLocal(g, Bq.x, Bq.y);
    const du = Math.abs(b.u - a.u) / s; const dv = Math.abs(b.v - a.v) / s; const rule = rulerRule();
    let n;
    if (rule === 'real') n = Math.round(Math.hypot(du, dv) * cell());
    else { const nu = Math.round(du); const nv = Math.round(dv); const dg = Math.min(nu, nv); n = (Math.max(nu, nv) + (rule === 'dmg' ? Math.floor(dg / 2) : 0)) * cell(); }
    return `${n} ${R().grid.unit}`;
  }
  function curMsg(dev, map, tok, C) {
    const sq = sqOf(map, tok, C);
    const seen = seenOf(map);
    const fresh = C.at && same(C.at, sq); // (the last route went to this square)
    const ok = C.mode === 'aim' || (fresh ? !C.noway : !seen || seen(sq.x, sq.y));
    return { kind: 'cursor', mapId: map.id, id: tok.id, seq: C.seq, mode: C.mode, x: sq.x, y: sq.y, cells: tok.size || 1, ok, color: (o.charOf(dev.char) || {}).color || null,
      pins: C.mode === 'cursor' ? C.pins.map((p) => ({ x: p.x, y: p.y })) : [], from: C.mode === 'aim' ? sqOf(map, tok, tok) : null, text: C.mode === 'aim' ? aimText(map, tok, C) : null };
  }
  // the way to the cursor, anew: the stick's steps, then the shortest way through the pins to the cursor's square
  function reroute(dev, map, tok, C) {
    const can = allowed(dev, map, tok);
    if (!can.ok || !can.F) return;
    const tn = turnOf(can.F.me, can.F);
    if (tn.walking) return;
    let P = planOf(can.F.me, map, tok, can.F);
    if (!P && C.base.length) C.base = []; // (the GM dragged the token: the stick's steps are gone)
    const h0 = sqOf(map, tok, tok);
    const start = C.base.length ? C.base[C.base.length - 1] : h0;
    const goal = sqOf(map, tok, C);
    const r = route(map, tok, can.F, start, tn.diag + C.base.filter((p) => p.d).length, [...C.pins, goal]);
    C.noway = !r.ok; C.at = goal;
    const pts = C.base.concat(r.ok ? r.pts : []);
    if (!pts.length) tn.plan = null;
    else { if (!P) P = tn.plan = { mapId: map.id, id: tok.id, x0: tok.x, y0: tok.y, hx: h0.x, hy: h0.y, pts: [] }; P.pts = pts.map((p) => ({ x: p.x, y: p.y, d: !!p.d })); }
  }
  function curWork(dev) {
    const map = live(); const tok = tokenOf(dev, map); const C = curOf(dev, map, tok);
    if (C && C.mode === 'cursor') reroute(dev, map, tok, C);
    if (C) ping(curMsg(dev, map, tok, C));
    changed();
  }
  // at most every ROUTE_MS while the thumb moves; now: at once (the thumb lifted, a pin)
  function curSoon(dev, now) {
    const m = M(dev); const t = Date.now();
    if (now || t - (m.rAt || 0) >= ROUTE_MS) { clearTimeout(m.rT); m.rT = null; curWork(dev); m.rAt = Date.now(); return; } // (the pause counts from when the way was found: a long search never follows on the last)
    if (!m.rT) m.rT = setTimeout(() => { m.rT = null; curWork(dev); m.rAt = Date.now(); }, ROUTE_MS - (t - m.rAt));
  }
  // where the cursor may go: the map's picture (or, without one, a good way round the token)
  function curClamp(map, tok, p) {
    const bg = map.bg; const w = bg && (bg.span || (bg.scale != null && bg.nw ? bg.nw * bg.scale : 0));
    if (bg && w && bg.nw && bg.nh && !((bg.rotation || 0) % 360) && !travels(map)) {
      const hgt = bg.nh * (w / bg.nw); const x0 = bg.x || 0; const y0 = bg.y || 0;
      return { x: Math.min(x0 + w, Math.max(x0, p.x)), y: Math.min(y0 + hgt, Math.max(y0, p.y)) };
    }
    const far = ROUTE_FAR * (map.grid.size || 1);
    return { x: Math.min(tok.x + far, Math.max(tok.x - far, p.x)), y: Math.min(tok.y + far, Math.max(tok.y - far, p.y)) };
  }
  // (Glinn 25 Dec 2026) an Aim line goes with its phone: at once when the phone left or was forgotten, AWAY_MS after its line
  // closed otherwise (a short drop-out of the Wi-Fi does not show). A phone back with Aim still on shows it again.
  // lines(): main.js calls it whenever a phone comes or goes
  const AWAY_MS = 2500;
  const devOf = (id) => o.devices().find((d) => d.id === id) || null;
  const lineOff = (C) => ping({ kind: 'cursor', mapId: C.mapId, id: C.id, off: true, seq: ++curSeq });
  function awaySoon(id, m) {
    if (m.awayT) return;
    m.awayT = setTimeout(() => {
      m.awayT = null;
      const C = m.cur; const dev = devOf(id);
      if (!C || C.mode !== 'aim' || C.away || !dev || o.connected(dev)) return;
      if (Date.now() - (m.heard || 0) < AWAY_MS) { awaySoon(id, m); return; } // (its slides still come in)
      C.away = true; lineOff(C); changed();
    }, AWAY_MS);
  }
  function lines() {
    let hit = false;
    for (const [id, m] of mem) {
      const C = m.cur; if (!C || C.mode !== 'aim') continue;
      const dev = devOf(id);
      if (!dev) { m.cur = null; lineOff(C); hit = true; } else if (!o.connected(dev)) { if (!C.away) awaySoon(id, m); } else {
        clearTimeout(m.awayT); m.awayT = null;
        if (C.away) { C.away = false; C.seq = ++curSeq; const map = live(); const tok = tokenOf(dev, map); if (curOf(dev, map, tok)) ping(curMsg(dev, map, tok, C)); hit = true; }
      }
    }
    if (hit) changed();
  }
  // the cursor's ops (cursor, slide, pin; Undo in cursor mode): → a result, or null when the op is not one of them
  function curRun(op, a, dev, map, tok) {
    const m = M(dev);
    if (op === 'cursor') {
      if (!map || !tok) return { ok: false, error: 'Your token is not on this map' };
      const was = curOf(dev, map, tok);
      const mode = ['cursor', 'aim'].includes(a.mode) ? a.mode : null;
      if (!mode) {
        if (was) { m.cur = null; ping({ kind: 'cursor', mapId: map.id, id: tok.id, off: true, seq: ++curSeq }); changed(); }
        return { ok: true };
      }
      let key = null; let base = []; let at = sqOf(map, tok, tok);
      if (mode === 'cursor') {
        const can = allowed(dev, map, tok);
        if (!can.ok) return { ok: false, error: can.error, why: can.why };
        if (!can.F) return { ok: false, error: 'The cursor is for a fight' };
        const tn = turnOf(can.F.me, can.F);
        if (tn.walking) return { ok: false, error: 'Walking …' };
        key = can.F.key;
        const P = planOf(can.F.me, map, tok, can.F);
        if (P && P.pts.length) { base = P.pts.map((p) => ({ x: p.x, y: p.y, d: !!p.d })); at = base[base.length - 1]; } // (the stick's ghost: the cursor goes on from its end)
      }
      m.cur = { mode, key, mapId: map.id, id: tok.id, x: at.x, y: at.y, pins: [], base, noway: false, at: { x: at.x, y: at.y }, seq: ++curSeq };
      ping(curMsg(dev, map, tok, m.cur));
      changed();
      return { ok: true };
    }
    if (op === 'slide') {
      const C = curOf(dev, map, tok);
      if (!C) return { ok: false, error: 'Tap Cursor or Aim first' };
      const num = (v) => Math.max(-8, Math.min(8, Number(v) || 0)); // (squares, turned to the table by the phone)
      const g = map.grid; const s = g.size || 1;
      const v = turned(g, num(a.dx) * s, num(a.dy) * s);
      const p = curClamp(map, tok, { x: C.x + v.x, y: C.y + v.y });
      C.x = p.x; C.y = p.y; C.seq = ++curSeq;
      ping(curMsg(dev, map, tok, C));
      curSoon(dev, !!a.end);
      return { ok: true };
    }
    if (op === 'pin') {
      const C = curOf(dev, map, tok);
      if (!C || C.mode !== 'cursor') return { ok: false, error: 'Tap Cursor first' };
      const sq = sqOf(map, tok, C);
      const last = C.pins[C.pins.length - 1];
      if (!last || !same(last, sq)) {
        if (C.pins.length >= 12) return { ok: false, error: 'Twelve pins at most' };
        C.pins.push({ x: sq.x, y: sq.y });
      }
      C.seq = ++curSeq; C.at = null;
      curSoon(dev, true);
      return { ok: true, pins: C.pins.length };
    }
    if (op === 'undo') { // in cursor mode: the last pin; with none, the ghost (the cursor back on the token)
      const C = curOf(dev, map, tok);
      if (!C || C.mode !== 'cursor') return null;
      const can = allowed(dev, map, tok);
      if (!can.ok || !can.F) return { ok: false, error: can.error || 'Not in a fight', why: can.why };
      const tn = turnOf(can.F.me, can.F);
      if (tn.walking) return { ok: false, error: 'Walking …' };
      if (C.pins.length && !a.all) { C.pins.pop(); C.seq = ++curSeq; C.at = null; curSoon(dev, true); return { ok: true, pins: C.pins.length }; }
      C.pins = []; // (audit YM12: a long press on Undo clears it all)
      tn.plan = null; C.base = []; C.noway = false;
      const h0 = sqOf(map, tok, tok); C.x = h0.x; C.y = h0.y; C.at = h0; C.seq = ++curSeq;
      ping(curMsg(dev, map, tok, C));
      changed();
      return { ok: true, left: 0 };
    }
    return null;
  }

  // ---------- what a phone does ----------
  async function run(op, a, dev) {
    if (!OPS.includes(op)) return { ok: false, error: 'Tablescape doesn\'t know that (an older version?)' };
    const P = opt();
    // UI audit VE1: with no campaign open nothing moves, and nobody loses their character over it
    if (!open() && op !== 'unpick' && !(op === 'calib' && !a.on) && !(op === 'aim' && !a.dir)) return CLOSED;
    // Prototype 3: switched off means off for everything a phone does on the table (leaving and letting go still work)
    // (Beta 3.7: saying who you are works without it too: a table with miniatures still sends handouts to single players)
    if (!P.on && op !== 'pick' && op !== 'unpick' && !(op === 'calib' && !a.on) && !(op === 'aim' && !a.dir)) return { ok: false, why: 'off', error: 'Moving is off' };
    if (op === 'pick') {
      const name = String(a.name || '');
      if (!party().includes(name)) return { ok: false, error: 'That character is not in the party' };
      const other = holderOf(name, dev);
      if (other && o.connected(other)) return { ok: false, error: `${name} is already on ${other.named ? other.name : 'another phone'}` };
      if (other) { // (a phone that left: its character is free, UI audit VE8)
        delete other.char; unhand(other);
        // (bug hunt, 30 Nov 2026; Glinn: a word on the GM screen. The phone that takes a character over also sees what the Party bag holds for that character alone)
        if (o.say) o.say(`${dev.name || 'A phone'} is ${name} now. ${other.name || 'Another phone'} held ${name} before: Player phones can change it back.`);
      }
      if (dev.char !== name) unhand(dev); // (also a phone that left and came back: it still moved the token handed to it before)
      dev.char = name;
      o.save();
      return { ok: true };
    }
    if (op === 'unpick') { delete dev.char; unhand(dev); o.save(); return { ok: true }; }
    if (op === 'calib' && !a.on && !dev.char) { o.calib(false, dev); return { ok: true }; } // (audit 25 Dec 2026: "Change character" on the seat screen: the TV's edge glowed on for up to 45 s)
    if (!dev.char) return { ok: false, error: 'Pick your character first' };
    if (open() && !party().includes(dev.char)) { delete dev.char; o.save(); return { ok: false, error: 'Pick your character again' }; } // (left the party, or away tonight)
    const map = live();
    const tok = tokenOf(dev, map);
    if (op === 'calib') { // (audit YV7: the seat set is kept with the character: a new phone for it starts with it)
      const deg = Number(a.seat);
      if (!a.on && a.seat != null && Number.isFinite(deg)) { const s = S(); s.seats = { ...(s.seats || {}), [dev.char]: ((Math.round(deg) % 360) + 360) % 360 }; o.save(); }
      o.calib(!!a.on, dev); return { ok: true };
    } // the TV's top edge glows while this phone finds its seat (counted per phone, UI audit VE8)
    // (audit PHONE-8) the world map, Paused, a dark table, a break or the title: nothing of the phone's reaches the table
    // (Ping, Aim, the turn, the fight picture, the conditions), as no step does
    if (['point', 'cond', 'look', 'turn'].includes(op) || (op === 'aim' && a.dir) || (op === 'cursor' && a.mode)) { // (audit 25 Dec 2026: the Aim line is 'cursor' with the mode aim; 'aim' is only the stick's arrow)
      const can = allowed(dev, map, tok);
      if (!can.ok && (can.why === 'paused' || can.why === 'world')) return op === 'aim' ? { ok: true } : { ok: false, error: can.error, why: can.why };
    }
    if (op === 'point') {
      if (!map || !tok) return { ok: false, error: 'Your token is not on this map' };
      if (!P.pings) return { ok: false, error: 'The GM switched pings off' };
      const m = M(dev); const now = Date.now();
      if (now - m.pingAt < 1200) return { ok: true };
      m.pingAt = now;
      const C = curOf(dev, map, tok); const at = C ? sqOf(map, tok, C) : tok; // (12 Dec 2026: with the cursor or Aim on, at the cursor's square)
      ping({ mapId: map.id, x: at.x, y: at.y, kind: 'ping', phone: true, id: tok.id });
      return { ok: true };
    }
    // (Glinn, 12 Dec 2026) the cursor, Aim, a pin, and Undo while the cursor is on
    if (['cursor', 'slide', 'pin', 'undo'].includes(op)) {
      const m = M(dev); m.heard = Date.now(); if (op === 'slide' && m.cur) m.cur.away = false; // (it is heard: its line shows, also before the phone's own line is back)
      const r = curRun(op, a, dev, map, tok);
      if (m.cur && m.cur.mode === 'aim' && !o.connected(dev)) awaySoon(dev.id, m);
      if (r) return r;
    }
    // (Glinn, 12 Dec 2026) End turn: the player's own turn ends, the turn order moves on as with the GM's Next
    if (op === 'end') {
      if (P.selfEnd === false) return { ok: false, error: 'The GM ends the turns' };
      const F = fight();
      if (!F) return { ok: false, error: 'No fight is on' };
      const me = turnKeyOf(dev, tok, F);
      if (!mineIn(me, F)) return { ok: false, error: `Not your turn: ${F.who}`, why: 'turn' };
      if (turnOf(me, F).walking) return { ok: false, error: 'Walking …' };
      const r = o.handle('init.next', {});
      return r && r.ok !== false ? { ok: true } : { ok: false, error: 'The turn order did not move' };
    }
    // (Glinn, 12 Dec 2026) the player's own conditions, on the token as when the GM sets them (the turn order, an undo step)
    if (op === 'cond') {
      if (P.selfCond === false) return { ok: false, error: 'The GM sets the conditions' };
      if (!map || !tok) return { ok: false, error: 'Your token is not on this map' };
      const name = String(a.name || '');
      if (!(R().conds || []).includes(name)) return { ok: false, error: 'Which condition?' };
      if (!FXDATA.condSelf(R()).includes(name)) return { ok: false, error: 'The GM sets that one' }; // (14 Dec 2026, Glinn: the player sets only what he does himself, on and off)
      const had = tok.cond || []; const nameOf = (c) => FXDATA.condParts(c).name;
      const on = a.on == null ? !had.some((c) => nameOf(c) === name) : !!a.on;
      const rest = had.filter((c) => nameOf(c) !== name);
      const list = on ? [...rest, (R().valued || []).includes(name) ? `${name} 1` : name] : rest;
      if (on && list.length > 12) return { ok: false, error: 'Twelve conditions at most' };
      { const m = M(dev); const now = Date.now(); m.condN = (m.condN || []).filter((x) => now - x < 5000); if (m.condN.length >= 10) return { ok: false, error: 'One at a time' }; m.condN.push(now); } // (audit PHONE-8: each is an undo step for the GM: ten in 5 s at most)
      const r = o.handle('layer.update', { mapId: map.id, id: tok.id, cond: list, stepLabel: 'Conditions' });
      return r && r.ok !== false ? { ok: true, on } : { ok: false, error: 'That did not work' };
    }
    // (Glinn, 11 Dec 2026) the player's own token: its fight picture on and off, and a quarter turn. Any time, like Ping;
    // no undo step for the GM (a phone's step makes none either)
    if (op === 'look' || op === 'turn') {
      if (!map || !tok) return { ok: false, error: 'Your token is not on this map' };
      if (op === 'turn') {
        let r = (Number(tok.rotation) || 0) + 90; if (r > 180) r -= 360; // (the GM's Turn runs from -180 to 180)
        o.handle('layer.update', { mapId: map.id, id: tok.id, rotation: r, final: true, noHistory: true, byPhone: true });
        return { ok: true, rotation: r };
      }
      const L = o.fightOf ? o.fightOf(dev.char, map, tok) : null;
      if (!L) return { ok: false, error: 'Your character card has no fight picture' };
      o.handle('layer.update', { mapId: map.id, id: tok.id, look: L.on ? 'normal' : 'fight', final: true, noHistory: true, byPhone: true });
      return { ok: true, on: !L.on };
    }
    if (op === 'aim') { // the stick is pushed (or let go without a step): the TV shows where it would land
      if (!map || !tok) return { ok: true };
      const m = M(dev); const now = Date.now();
      // UI audit VE7: n is the phone's own clock when it sent this. An aim older than the last step or let-go was still
      // on its way and would stay on the map: it is dropped. (A phone page without n: nothing for 300 ms after a step.)
      const n = Number(a.n) || 0;
      clearTimeout(m.aimT); m.aimT = null;
      if (!a.dir) { if (n) m.cutN = n; if (m.aiming) { m.aiming = false; ping(aimMsg(map, tok, dev, null)); } return { ok: true }; }
      if (n ? (m.cutN && n < m.cutN && m.cutN - n < 10000) : now < (m.noAimUntil || 0)) return { ok: true };
      // (not more than one every 60 ms; the last one that came too soon is shown when the 60 ms are over: it was dropped,
      // and the arrow stood still until the phone said it again 1.5 s later)
      const wait = 60 - (now - m.aimAt);
      if (wait > 0) { m.aimT = setTimeout(() => { m.aimT = null; showAim(dev, a.dir, n); }, wait); return { ok: true }; }
      showAim(dev, a.dir, n);
      return { ok: true };
    }
    // (Glinn, 12 Dec 2026) in a fight: Undo takes the ghost's last step back; Move walks its path
    if (op === 'undo' || op === 'go') {
      const can = allowed(dev, map, tok);
      if (!can.ok) return { ok: false, error: can.error, why: can.why };
      if (!can.F) return { ok: false, error: 'Not in a fight' };
      const tn = turnOf(can.F.me, can.F);
      if (tn.walking) return { ok: false, error: 'Walking …' };
      { const m = M(dev); if (m.rT) { clearTimeout(m.rT); m.rT = null; m.rAt = Date.now(); curWork(dev); } } // (a route still waiting: it first)
      const P = planOf(can.F.me, map, tok, can.F);
      if (!P || !P.pts.length) return { ok: false, error: curOf(dev, map, tok) ? 'No way there' : 'No path yet', why: curOf(dev, map, tok) ? 'noway' : null };
      if (op === 'undo') { if (a.all) P.pts.length = 0; else P.pts.pop(); changed(); return { ok: true, left: P.pts.length }; } // (audit YM12: all: a long press)
      const C = curOf(dev, map, tok);
      if (C && C.mode === 'cursor' && C.noway) return { ok: false, error: 'No way there', why: 'noway' };
      const stop = stopOf(map, tok, P);
      if (stop) return { ok: false, error: stopText(stop), why: 'stop' };
      const bl = pathBlock(map, tok, P, can.F); // (audit PHONE-2: the path as it is now)
      if (bl) { if (bl.to) ping({ kind: 'bump', mapId: map.id, id: tok.id, ghost: true, to: { x: bl.to.x, y: bl.to.y } }); return { ok: false, error: `No way there: ${bl.error.toLowerCase()}`, why: 'noway' }; }
      if (C) { C.base = []; C.pins = []; C.seq = ++curSeq; }
      walk(dev, map, tok, can.F, tn, P);
      return { ok: true, steps: P.pts.length };
    }
    // ----- a step (in a fight: the ghost's) -----
    const m = M(dev); const now = Date.now();
    const sentN = Number(a.n) || 0;
    clearTimeout(m.aimT); m.aimT = null;
    if (sentN) m.cutN = sentN;
    if (m.aiming && !(sentN && m.aimN > sentN)) { m.aiming = false; if (map && tok) ping(aimMsg(map, tok, dev, null)); } // (an aim sent after this step stays)
    if (now - m.lastStep < 140) return { ok: true, skipped: true }; // (a finger that drums)
    const can = allowed(dev, map, tok);
    if (!can.ok) return { ok: false, error: can.error, why: can.why };
    const tn = can.F ? turnOf(can.F.me, can.F) : null;
    if (tn && tn.walking) return { ok: false, error: 'Walking …' };
    if (curOf(dev, map, tok)) return { ok: true, skipped: true }; // (12 Dec 2026: the pad is out, not the stick)
    const P0 = can.F ? planOf(can.F.me, map, tok, can.F) : null;
    const from = P0 && P0.pts.length ? P0.pts[P0.pts.length - 1] : null;
    const t = target(map, tok, a.dir, from, can.F);
    if (!t.ok) {
      // (Glinn, 11 Dec 2026) a wall, a door, another token or the map's edge: the token (in a fight its ghost) bumps into
      // it on the TV and the GM screen, so the table sees "no further" (a way that is none has no place to bump toward)
      if (t.to) ping({ kind: 'bump', mapId: map.id, id: tok.id, ghost: !!from, to: { x: t.to.x, y: t.to.y } });
      return { ok: false, error: t.error };
    }
    m.lastStep = now; m.noAimUntil = now + 300;
    if (can.F) {
      // (Glinn, 12 Dec 2026) the ghost steps; the token stays. Back onto the path's square before: that step comes off
      const P = P0 || (tn.plan = { mapId: map.id, id: tok.id, x0: tok.x, y0: tok.y, hx: t.from.x, hy: t.from.y, pts: [] });
      const back = P.pts.length >= 2 ? P.pts[P.pts.length - 2] : P.pts.length === 1 ? { x: P.hx, y: P.hy } : null;
      if (back && same(back, t.to)) P.pts.pop(); else P.pts.push({ x: t.to.x, y: t.to.y, d: !!t.diagonal });
      changed();
      return { ok: true, ghost: true, x: t.to.x, y: t.to.y };
    }
    ping({ kind: 'slide', mapId: map.id, id: tok.id, path: [{ x: tok.x, y: tok.y }, { x: t.to.x, y: t.to.y }], ms: 300, ease: 'out' }); // (the screens slide it there instead of jumping)
    o.handle('layer.update', { mapId: map.id, id: tok.id, x: t.to.x, y: t.to.y, final: true, noHistory: true, byPhone: true });
    return { ok: true, x: t.to.x, y: t.to.y };
  }

  // Move: the token walks the ghost's path, a square every WALK ms (its sight opens the fog on the way). (Glinn, 23 Dec
  // 2026: "the token jumps") The screens get the whole path at the start and glide the token along it in one motion; sent
  // square by square it stood still at each one until the next came. A walk that ends early says stop. Every square counts: one cell, or two for every second diagonal of the turn under 5-10-5 (fx-data.js RULES.move.diag,
  // or Settings → Tokens on the table → Diagonals; the ruler on the GM screen keeps RULES.diag). The squares walked are the
  // turn's trace. The GM dragging the token meanwhile, another map or the next turn: the walk stops where it is.
  const WALK = 170;
  function walk(dev, map, tok, F, tn, P) {
    tn.plan = null; tn.walking = true;
    const pts = P.pts.slice(); let i = 0; let last = { x: tok.x, y: tok.y }; const t0 = Date.now();
    const stop = () => { if (i) ping({ kind: 'slide', mapId: map.id, id: tok.id, stop: true }); tn.walking = false; changed(); };
    if (!tn.trail || tn.trail.mapId !== map.id || tn.trail.id !== tok.id) tn.trail = { mapId: map.id, id: tok.id, pts: [{ x: P.hx, y: P.hy, ft: tn.used }] };
    const step = () => {
      const cur = live(); const l = cur && cur.id === map.id ? cur.layers.find((q) => q.id === tok.id) : null;
      const F2 = fight();
      if (!l || !same(l, last) || !F2 || F2.key !== F.key) { stop(); return; }
      // (audit PHONE-2) paused, a blackout or a break, or the next square closed meanwhile: it stops where it stands
      const can = allowed(dev, cur, l);
      const nx = pts[i]; const t = can.ok && nx ? legOf(cur, l, last, nx, F2) : null;
      if (!can.ok || (t && !t.ok)) { if (t && t.to) ping({ kind: 'bump', mapId: map.id, id: tok.id, to: { x: t.to.x, y: t.to.y } }); stop(); return; }
      if (!i) ping({ kind: 'slide', mapId: map.id, id: tok.id, path: [last, ...pts].map((q) => ({ x: q.x, y: q.y })), ms: Math.max(300, pts.length * WALK) });
      const p = pts[i++];
      tn.used += stepCost(p.d, tn.diag);
      if (p.d) tn.diag += 1;
      tn.trail.pts.push({ x: p.x, y: p.y, ft: tn.used });
      if (i >= pts.length) { tn.walking = false; const C = M(dev).cur; if (C && C.mode === 'cursor') setTimeout(() => curSoon(dev, true), 0); } // (the cursor goes on from where the token stands now)
      o.handle('layer.update', { mapId: map.id, id: tok.id, x: p.x, y: p.y, final: true, noHistory: true, byPhone: true });
      last = { x: p.x, y: p.y };
      if (i < pts.length) setTimeout(step, Math.max(0, t0 + i * WALK - Date.now())); else changed(); // (by the clock: a slow square is caught up)
    };
    step();
  }

  // ---------- the phone's state ----------
  function forPhone(dev) {
    const P = opt();
    const map = live();
    const tok = tokenOf(dev, map);
    const face = (n) => o.faceUrl(o.faceFor({ name: n, pc: true, tokens: [] }, o.state.liveMapId));
    const col = (n) => (o.charOf(n) || {}).color || null;
    // UI audit VE1: no campaign open: the phone waits and stays who it is (back at Home every phone lost its character)
    if (!open()) return { on: !!P.on, chars: [], me: null, closed: true, mine: dev.char || null };
    const chars = party().map((n) => { const hd = holderOf(n, dev); return { name: n, color: col(n), face: face(n), taken: hd && o.connected(hd) ? (hd.named ? hd.name : 'another phone') : null, asleep: hd && !o.connected(hd) && Date.now() - (hd.seen || 0) < 5 * 60e3 ? (hd.named ? hd.name : 'another phone') : null }; }); // (audit PHONE-5: a phone that locked a moment ago still holds it, until a tap takes it over)
    const out = { on: !!P.on, chars, me: null };
    if (!dev.char) return out;
    if (!party().includes(dev.char)) { delete dev.char; o.save(); return out; } // (left the party, or away tonight)
    const can = allowed(dev, map, tok);
    const F = can.F || fight(); // (audit YM2: the fight shows on every phone, whatever stops this one from moving)
    out.me = {
      name: dev.char, color: col(dev.char), face: face(dev.char), seat: (S().seats || {})[dev.char] ?? null, // (audit YV7)
      token: tok ? { id: tok.id, hidden: !!tok.hidden, handed: M(dev).handed && M(dev).handed.id === tok.id ? tokName(tok) : null } : null, // (audit YM12: "You move Wolf")
      look: tok && o.fightOf ? o.fightOf(dev.char, map, tok) : null, // (11 Dec 2026: the Fight button: { on, pic }, only with a fight picture on the card)
      // (12 Dec 2026) the token's conditions (the chips under the name); the ruleset's list to switch them, when the GM lets them
      conds: tok ? (tok.cond || []).slice() : [], condList: tok && P.selfCond !== false ? FXDATA.condSelf(R()) : null, // (14 Dec 2026: only what the player does himself; the GM's show as chips)
      cursor: (() => { const C = curOf(dev, map, tok); return C ? { mode: C.mode, ok: C.mode === 'aim' || !C.noway, pins: C.pins.length, text: C.mode === 'aim' ? aimText(map, tok, C) : null } : null; })(),
      hex: map && Geom.isHex(map.grid) ? (Geom.hexFlat(map.grid) ? 'cols' : 'rows') : null, // (26 Dec 2026: the stick has six ways then)
      can: can.ok, why: can.ok ? null : can.why, error: can.ok ? null : can.error,
      fight: F ? fightFor(F.me || turnKeyOf(dev, tok, F), F, map, tok) : null,
      fightAway: F ? null : (fight(true) || {}).key || null, // (the turn's key while the fight runs on a map that is not on the TV: a path laid before is kept)
      rules: { pings: P.pings, unit: R().grid.unit, step: cell() }, // (5 Dec 2026: the phone reads no settings: the unit and one square's worth travel here; the second move's name rides in fight.again)
    };
    return out;
  }

  // (Glinn, 12 Dec 2026) a fight on the phone: whose turn; on your own the count (walked and the ghost's path, against the
  // card's speed) and the ghost: out or not, and whose square it would stop on
  function fightFor(name, F, map, tok) {
    const mine = mineIn(name, F);
    const out = { mine, who: F.who, key: F.key, next: !mine && (F.next || []).includes(name) }; // (12 Dec 2026: "You're next")
    if (!mine) return out;
    out.canEnd = opt().selfEnd !== false; // (the End turn corner)
    const tn = turnOf(name, F); const P = map && tok ? planOf(name, map, tok, F) : null;
    const ghost = !!(P && P.pts.length); const plan = ghost ? planFt(tn, P) : 0; const stop = ghost ? stopOf(map, tok, P) : null;
    return { ...out, used: tn.used, plan, total: tn.used + plan, speed: speedOf(name), ghost, stop: stop ? stopText(stop) : null, walking: !!tn.walking, moved: tn.movedBy || 0 };
  }

  // ---------- the DM's panel ----------
  function view() {
    const P = opt();
    const map = live();
    const col = (n) => (o.charOf(n) || {}).color || null;
    const phones = o.devices().filter((d) => d.role === 'player').map((d) => {
      const tok = tokenOf(d, map);
      const can = d.char ? allowed(d, map, tok) : null;
      const F = d.char ? fight() : null; let moved = F && F.pcs.includes(d.char) ? turnOf(d.char, F).used : null;
      if (moved != null && map && tok) { const Pl = planOf(d.char, map, tok, F); if (Pl && Pl.pts.length) moved += planFt(turnOf(d.char, F), Pl); } // (audit YM30: walked and planned, as the ghost's tag)
      return { moved, speed: d.char ? speedOf(d.char) : null, id: d.id, name: labelOf(d), own: d.name, kind: d.kind, connected: o.connected(d), char: d.char || null, color: d.char ? col(d.char) : null, carry: d.char && o.sightOf ? o.sightOf(d.char).carry : 'none',
        token: tok ? { id: tok.id, name: tokName(tok), handed: !!M(d).handed } : null, can: can ? can.ok : false, why: can && !can.ok ? can.why : null, lastStep: M(d).lastStep || 0 };
    });
    const tokens = map ? map.layers.filter((l) => l.role === 'token').map((l) => ({ id: l.id, name: tokName(l), hidden: !!l.hidden, owner: o.ownerOf ? o.ownerOf(l) : o.charTokOwner(l, true) })) : [];
    // Prototype 17: the player menu: how far each character walked this turn in a fight (12 Dec 2026: no limits), their speed
    const F = fight();
    const moves = Object.fromEntries(party().map((n) => [n, { speed: speedOf(n), moved: F && F.pcs.includes(n) ? turnOf(n, F).used : null }]));
    return { ...P, map: map ? map.name : null, fight: !!fight(), phones, party: party().map((n) => ({ name: n, color: col(n), holder: holderOf(n) ? labelOf(holderOf(n)) : null, holderId: (holderOf(n) || {}).id || null })), tokens, carries: o.rules ? o.rules().light.carry.map((c) => c.id) : CARRIES, moves };
  }
  async function action(a, p = {}) {
    const dev = p.id ? o.devices().find((d) => d.id === p.id) : null;
    switch (a) {
      case 'set': {
        const s = S();
        if ('on' in p) s.on = !!p.on;
        if ('pace' in p) s.pace = p.pace === 'paused' ? 'paused' : 'free';
        for (const k of ['pings', 'eyes', 'trace', 'selfEnd', 'selfCond']) if (k in p) s[k] = !!p[k];
        for (const k of ['fightTurns', 'doors', 'diagonals', 'turning', 'rest']) delete s[k]; // (Prototype 6: gone; 12 Dec 2026: the rest)
        // (P3: no campaign speed any more: a player's speed is on their card, 30 ft without one)
        o.save();
        return { ok: true };
      }
      case 'assign': {
        if (!dev) return { ok: false, error: 'No such phone' };
        const name = p.name ? String(p.name) : null;
        unhand(dev);
        // (audit YM30) taken from another phone: said, so the panel can offer Undo
        let from = null;
        if (name) { const other = holderOf(name, dev); if (other) { from = { id: other.id, name: labelOf(other) }; delete other.char; unhand(other); } dev.char = name; } else delete dev.char;
        o.save();
        return from ? { ok: true, from } : { ok: true };
      }
      case 'hand': { // any token of the live map for this phone (null: its character's own again)
        if (!dev) return { ok: false, error: 'No such phone' };
        if (!dev.char) return { ok: false, error: 'This phone has no character yet' };
        const map = live(); if (!map) return { ok: false, error: 'Nothing is on the table' };
        const t = p.tokenId ? map.layers.find((l) => l.id === p.tokenId && l.role === 'token') : null;
        M(dev).handed = t ? { mapId: map.id, id: t.id } : null;
        if (t) dev.handed = { mapId: map.id, id: t.id }; else delete dev.handed;
        o.save();
        return { ok: true };
      }
      case 'carry': { // (Prototype 17: the light belongs to the character)
        if (!dev || !dev.char) return { ok: false, error: 'No such phone' };
        return o.charSet(dev.char, { carry: CARRIES.includes(p.carry) ? p.carry : 'none' });
      }
      // Prototype 14: from a player token's right-click menu: its eye on or off, the light it carries, a fresh turn
      case 'eye': { // (Prototype 17: per character, kept by main.js)
        const name = String(p.name || ''); if (!name) return { ok: false };
        return o.charSet(name, { eye: !!p.on });
      }
      case 'carryChar': return o.charSet(String(p.name || ''), { carry: CARRIES.includes(p.carry) ? p.carry : 'none' });
      case 'ruler': { // (12 Dec 2026) the GM screen's ruler rule, for the phones' Aim (play-tools.js tells it when it changes)
        const r = ['phb', 'dmg', 'real'].includes(p.rule) ? p.rule : null;
        const s = S(); if (s.ruler !== r) { s.ruler = r; o.save(); }
        return { ok: true };
      }
      case 'resetChar': { // Prototype 17: the player menu: count this character's turn anew (12 Dec 2026: no limits, a count)
        const name = String(p.name || ''); if (!name) return { ok: false };
        const m = T(name); m.used = 0; m.diag = 0; m.trail = null; m.plan = null;
        changed();
        return { ok: true };
      }
      case 'reset': { // the same from the phone's row in the panel
        if (!dev) return { ok: false, error: 'No such phone' };
        if (dev.char) { const m = T(dev.char); m.used = 0; m.diag = 0; m.trail = null; m.plan = null; }
        changed();
        return { ok: true };
      }
      default: return { ok: false };
    }
  }
  function follow() {} // (Prototype 17: main.js keeps every player token's eye)

  // Prototype 6: the squares walked this turn, for the TV and the GM's map: [{ mapId, id (token), color, total, speed, unit,
  // pts: [{ x, y, ft }], ghost: { pts: [{ x, y }], stop } | null }] (only the turn that is running has one). (Glinn, 12 Dec
  // 2026) with the ghost's path and the count, walked and planned, against the speed; the dots only with the trace on
  function trails(tv = false) { // (tv: for the TV, without the GM's hidden tokens, audit YM6)
    const F = fight(true);
    if (!tv) for (const [n, m] of turns) if (!F || m.turnKey !== F.key) dropped(n, m); // (audit YM14: the turn moved on)
    if (!opt().on) return [];
    if (!F) return [];
    const map = live();
    const out = [];
    for (const name of [...F.pcs, ...F.toks.filter((id) => F.ownToks.includes(id)).map((id) => `#${id}`)]) { // (audit YM10: a handed token's own turn too)
      const t = turns.get(name);
      if (!t || t.turnKey !== F.key) continue;
      const tok = map && t.plan && t.plan.mapId === map.id ? map.layers.find((l) => l.id === t.plan.id) : null;
      const P = tok ? planOf(name, map, tok, F) : null;
      const ghost = P && P.pts.length ? { pts: P.pts.map((p) => ({ x: p.x, y: p.y })), stop: !!stopOf(map, tok, P) } : null;
      const walked = t.trail && t.trail.pts.length >= 2 ? t.trail : null;
      if (!ghost && !walked) continue;
      const at = ghost ? P : walked;
      if (tv && hiddenTok(at.id)) continue;
      const cn = name.startsWith('#') ? heldBy(at.mapId, at.id) : name;
      out.push({ mapId: at.mapId, id: at.id, color: (cn && (o.charOf(cn) || {}).color) || null, total: t.used + (ghost ? planFt(t, P) : 0), speed: speedOf(name), unit: R().grid.unit, pts: walked && opt().trace ? walked.pts : [], ghost });
    }
    return out;
  }

  // (Glinn, 12 Dec 2026) the phones' cursors on the live map, for the TV and the GM's map: [{ id (the token), seq, mode,
  // x, y, cells, ok, color, pins, from, text }] (the same as their pings; a window keeps the newer of the two)
  function cursors(tv = false) {
    const map = live(); if (!map || !opt().on) return [];
    const out = [];
    for (const d of holders()) { const tok = tokenOf(d, map); const C = curOf(d, map, tok); if (C && !C.away && !(tv && tok.hidden)) out.push(curMsg(d, map, tok, C)); }
    return out;
  }

  return { run, forPhone, view, action, follow, trails, cursors, lines, heldBy, route: (...a) => route(...a), OPS, DEFAULTS, ROUTE_CAP };
}

module.exports = { create, OPS, DEFAULTS };
