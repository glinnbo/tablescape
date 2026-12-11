// Cyberpunk RED: the security pieces, traps and cover a GM places on the map (8 Dec 2026, Glinn: "Cyberpunk red
// functional assets. What are things that cpred uses that are connected to rules? … decide which one should be placable
// on a battlemap"). They are marks of kind 'sec' (mapstate.js); `sec` is one of the ids below. Pictures: made on
// Higgsfield, cut by scripts/make_security.py into renderer/security/<file>.webp. Drawn by scene-view.js drawSec.
//
// group: security (a Control Node can run it, the NET shows it), trap (hidden on the floor), cover (stops bullets).
// m: the picture's long side in metres, real size (8 Dec 2026, Glinn: "Rules + Grid = Scale"); on the map it is m / the
// metres of one square (Geom.metresPerCell: the map's One square, else the game's), devices and traps never below a
// third of a square (Glinn: so they can be seen and clicked; they blink). cone: what it watches or covers,
// { spread (degrees; 360 a circle), range (squares) }, cut by the walls like a light. beam: a line from the piece in
// its direction, { len (squares, the default), n (beams side by side), kind: 'laser' | 'wire' }.
// hp: hit points when placed (turrets and the laser grid: 20, the Laser Grid of the core rules; cover: its material).
// states: what its sheet offers; the first is how it is placed. look: 'up' the picture's front faces up (turned by a),
// else down. hidden: placed hidden from the players (revealed on its sheet).
//
// Cover HP is the core rules' table (thick / thin): steel 50/25, stone 40/20, bulletproof glass 30/15, concrete 25/10,
// wood 20/5, plaster, foam and plastic 15/0 (thin: no cover at all).
'use strict';
const SECURITY_DATA = (() => {
  const SEC = ['on', 'off', 'hacked', 'broken'];
  const TRAP = ['armed', 'disarmed'];
  const pieces = [
    { id: 'camera', label: 'Camera', file: 'camera-wall', group: 'security', icon: 'device-cctv', m: 0.4, cone: { spread: 60, range: 10 }, states: SEC, hidden: true, front: 'down' },
    { id: 'dome', label: 'Dome camera', file: 'camera-dome', group: 'security', icon: 'eye', m: 0.3, cone: { spread: 360, range: 6 }, states: SEC, hidden: true },
    { id: 'turret', label: 'Turret', file: 'turret-ceiling', group: 'security', icon: 'crosshair', m: 1.0, cone: { spread: 90, range: 10 }, hp: 20, states: SEC, hidden: true, fire: true, front: 'down', weapons: true },
    { id: 'sentry', label: 'Sentry gun', file: 'turret-sentry', group: 'security', icon: 'target', m: 1.4, cone: { spread: 120, range: 8 }, hp: 20, states: SEC, hidden: true, fire: true, front: 'down', weapons: true },
    { id: 'laser', label: 'Laser grid', file: 'laser-post', group: 'security', icon: 'line-dashed', m: 0.3, beam: { len: 2, n: 4, kind: 'laser' }, hp: 20, states: SEC, hidden: true },
    { id: 'sensor', label: 'Motion sensor', file: 'sensor', group: 'security', icon: 'radar', m: 0.2, cone: { spread: 100, range: 4 }, states: SEC, hidden: true, front: 'down' },
    { id: 'mine', label: 'Mine', file: 'mine', group: 'trap', icon: 'bomb', m: 0.3, states: TRAP, hidden: true },
    { id: 'claymore', label: 'Directional mine', file: 'mine-directional', group: 'trap', icon: 'triangle', m: 0.25, cone: { spread: 60, range: 2 }, states: TRAP, hidden: true, front: 'down' },
    { id: 'tripwire', label: 'Tripwire', file: 'tripwire', group: 'trap', icon: 'line', m: 0.3, beam: { len: 2, n: 1, kind: 'wire' }, states: TRAP, hidden: true },
    { id: 'barrier', label: 'Concrete barrier', file: 'barrier', group: 'cover', icon: 'wall', m: 3.0, mat: 'concrete', thick: true },
    { id: 'pillar', label: 'Concrete pillar', file: 'pillar', group: 'cover', icon: 'square', m: 0.8, mat: 'concrete', thick: true },
    { id: 'crate', label: 'Steel crate', file: 'crate-steel', group: 'cover', icon: 'box', m: 1.2, mat: 'steel', thick: false },
    { id: 'crates', label: 'Wooden crates', file: 'crates-wood', group: 'cover', icon: 'package', m: 1.8, mat: 'wood', thick: true },
    // (9 Dec 2026, Glinn: drove backwards in Traffic) faces: 'up': this picture's front faces up; the others' down
    { id: 'car', label: 'Car', file: 'car', group: 'cover', veh: true, icon: 'car', m: 4.6, mat: 'steel', thick: false, faces: 'up' },
    { id: 'dumpster', label: 'Dumpster', file: 'dumpster', group: 'cover', icon: 'trash', m: 1.9, mat: 'steel', thick: false },
    { id: 'vending', label: 'Vending machine', file: 'vending', group: 'cover', icon: 'device-desktop', m: 1.0, mat: 'steel', thick: false },
    { id: 'glass', label: 'Bulletproof glass', file: 'glass', group: 'cover', icon: 'window', m: 2.0, mat: 'glass', thick: true },
    { id: 'barricade', label: 'Steel barricade', file: 'barricade', group: 'cover', icon: 'shield', m: 2.4, mat: 'steel', thick: true },
    { id: 'table', label: 'Table on its side', file: 'table', group: 'cover', icon: 'table', m: 1.6, mat: 'wood', thick: false },
    // (8 Dec 2026, Glinn: "vehicle variation, inspired by cp2077 … all top down, some destroyed") cover too: steel, thin (an
    // armoured one thick). veh: true, or 'wreck'. Their own list: Security → Vehicles
    { id: 'hatch', label: 'Hatchback', file: 'veh-hatch', group: 'cover', veh: true, icon: 'car', m: 4.0, mat: 'steel', thick: false },
    { id: 'coupe', label: 'Sports coupe', file: 'veh-coupe', group: 'cover', veh: true, icon: 'car', m: 4.5, mat: 'steel', thick: false },
    { id: 'muscle', label: 'Muscle car', file: 'veh-muscle', group: 'cover', veh: true, icon: 'car', m: 5.0, mat: 'steel', thick: false },
    { id: 'exec', label: 'Armoured sedan', file: 'veh-exec', group: 'cover', veh: true, icon: 'car', m: 5.4, mat: 'steel', thick: true },
    { id: 'patrol', label: 'Patrol car', file: 'veh-patrol', group: 'cover', veh: true, icon: 'car', m: 4.9, mat: 'steel', thick: false },
    { id: 'taxi', label: 'Taxi', file: 'veh-taxi', group: 'cover', veh: true, icon: 'car', m: 4.6, mat: 'steel', thick: false },
    { id: 'pickup', label: 'Nomad pickup', file: 'veh-pickup', group: 'cover', veh: true, icon: 'truck', m: 5.6, mat: 'steel', thick: false },
    { id: 'van', label: 'Delivery van', file: 'veh-van', group: 'cover', veh: true, icon: 'truck', m: 5.8, mat: 'steel', thick: false },
    { id: 'bike', label: 'Motorcycle', file: 'veh-bike', group: 'cover', veh: true, icon: 'motorbike', m: 2.2, mat: 'steel', thick: false },
    { id: 'apc', label: 'Armoured transport', file: 'veh-apc', group: 'cover', veh: true, icon: 'truck', m: 7.5, mat: 'steel', thick: true },
    { id: 'av', label: 'Landed AV', file: 'veh-av', group: 'cover', veh: true, icon: 'plane', m: 10, mat: 'steel', thick: true },
    { id: 'w-burnt', label: 'Burned-out sedan', file: 'veh-w-burnt', group: 'cover', veh: 'wreck', icon: 'car-crash', m: 4.8, mat: 'steel', thick: false },
    { id: 'w-crash', label: 'Crashed sports car', file: 'veh-w-crash', group: 'cover', veh: 'wreck', icon: 'car-crash', m: 4.6, mat: 'steel', thick: false },
    { id: 'w-flip', label: 'Flipped car', file: 'veh-w-flip', group: 'cover', veh: 'wreck', icon: 'car-crash', m: 4.6, mat: 'steel', thick: false },
    { id: 'w-van', label: 'Burned-out van', file: 'veh-w-van', group: 'cover', veh: 'wreck', icon: 'car-crash', m: 5.8, mat: 'steel', thick: false },
    { id: 'w-patrol', label: 'Shot-up patrol car', file: 'veh-w-patrol', group: 'cover', veh: 'wreck', icon: 'car-crash', m: 4.9, mat: 'steel', thick: false },
    { id: 'w-bike', label: 'Crashed motorcycle', file: 'veh-w-bike', group: 'cover', veh: 'wreck', icon: 'car-crash', m: 2.2, mat: 'steel', thick: false },
  ];
  const MATS = [
    { id: 'steel', label: 'Steel', thick: 50, thin: 25 },
    { id: 'stone', label: 'Stone', thick: 40, thin: 20 },
    { id: 'glass', label: 'Bulletproof glass', thick: 30, thin: 15 },
    { id: 'concrete', label: 'Concrete', thick: 25, thin: 10 },
    { id: 'wood', label: 'Wood', thick: 20, thin: 5 },
    { id: 'plaster', label: 'Plaster, foam, plastic', thick: 15, thin: 0 },
  ];
  const STATE = { on: 'On', off: 'Off', hacked: 'Hacked', broken: 'Broken', armed: 'Armed', disarmed: 'Disarmed' };
  const WEAPONS = [['ar', 'Assault rifle'], ['smg', 'Heavy SMG'], ['flamer', 'Flamethrower'], ['dart', 'Dartgun'], ['pistol', 'Very heavy pistol']];
  // the drones: tokens (the library's Tokens/Cyberpunk drones), not pieces: they move and fight
  const DRONES = [{ file: 'drone-quad', label: 'Security drone', m: 0.8 }, { file: 'drone-spider', label: 'Spider drone', m: 0.7 }, { file: 'drone-heavy', label: 'Combat drone', m: 1.2 }];
  const byId = new Map(pieces.map((p) => [p.id, p]));
  // a piece's long side in squares where one square is mps metres (devices and traps: at least a third of a square)
  const MIN = 1 / 3;
  // (8 Dec 2026, Glinn: "The cars are too small right now increse their size from 2 squares to 3") vehicles are drawn
  // VEH times their real length, as battle maps draw them: a car about 3 squares at 2 m. Traffic's cars too (traffic.js)
  const VEH = 1.3;
  const metres = (p) => (p ? (p.m || 1) * (p.veh ? VEH : 1) : 1); // (as drawn)
  const sq = (p, mps = 2) => (p ? Math.max(p.group === 'cover' ? 0 : MIN, metres(p) / (Number(mps) > 0 ? Number(mps) : 2)) : 1);
  const of = (id) => byId.get(id) || null;
  const matOf = (id) => MATS.find((m) => m.id === id) || MATS[0];
  // the HP of cover of a material, thick or thin
  const coverHp = (mat, thick) => { const m = matOf(mat); return thick ? m.thick : m.thin; };
  // what it has when placed: { st, hp, hpMax, mat, thick, hidden, len }
  function fresh(id) {
    const p = of(id); if (!p) return null;
    const o = { hidden: !!p.hidden };
    if (p.states) o.st = p.states[0];
    if (p.group === 'cover') { o.mat = p.mat; o.thick = !!p.thick; o.hp = o.hpMax = coverHp(p.mat, p.thick); }
    else if (p.hp) { o.hp = o.hpMax = p.hp; }
    if (p.beam) o.len = p.beam.len;
    if (p.weapons) o.weapon = 'ar';
    return o;
  }
  // what a Control Node can run and the NET shows (cover and traps are not wired)
  const wired = (id) => { const p = of(id); return !!(p && p.group === 'security'); };
  return { pieces, MATS, STATE, WEAPONS, DRONES, of, matOf, coverHp, fresh, wired, sq, MIN, VEH, metres, ids: pieces.map((p) => p.id) };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = SECURITY_DATA;
