// Netrunning (6 Dec 2026, Cyberpunk RED): what a jack-in point's floors look and sound like. Shared by the main
// process (the sound, the phones) and the windows (the GM's panel, the TV's NET layer: netrun-gl.js draws the map,
// scene-view.js drawNet the rest). Only what the table sees: no DV, no REZ, no stats (Glinn, 6 Dec 2026).
// The looks and sounds go by the floor's number (7 Dec 2026): see look() and sound().
'use strict';

const NETRUN = (() => {
  const FLOORS = [
    { id: 'empty', label: 'Empty', icon: 'square-dashed' },
    { id: 'password', label: 'Password', icon: 'lock' },
    { id: 'file', label: 'File', icon: 'file-text' },
    { id: 'control', label: 'Control Node', icon: 'topology-star' },
    { id: 'ice', label: 'Black ICE', icon: 'skull' },
  ];
  // the kinds of Black ICE, the figure each is drawn as, and its numbers for the GM (7 Dec 2026): PER, SPD, ATK, DEF, REZ.
  // The numbers were written down from memory, not from the book: Glinn checks them (the GM screen only, never the table)
  const ICE = [
    ['asp', 'Asp', 'serpent', [4, 6, 2, 2, 15]], ['giant', 'Giant', 'giant', [2, 2, 8, 4, 25]], ['hellhound', 'Hellhound', 'hound', [6, 6, 6, 2, 20]], ['kraken', 'Kraken', 'serpent', [6, 2, 8, 4, 30]],
    ['liche', 'Liche', 'giant', [8, 2, 6, 2, 25]], ['raven', 'Raven', 'swarm', [6, 4, 4, 2, 15]], ['sabertooth', 'Sabertooth', 'hound', [8, 6, 6, 2, 25]], ['scorpion', 'Scorpion', 'hound', [2, 6, 2, 2, 15]],
    ['skunk', 'Skunk', 'hound', [2, 4, 4, 2, 10]], ['wisp', 'Wisp', 'swarm', [4, 4, 4, 2, 15]], ['dragon', 'Dragon', 'serpent', [6, 4, 6, 6, 30]], ['killer', 'Killer', 'giant', [4, 8, 6, 2, 20]],
  ].map(([id, label, shape, stat]) => ({ id, label, shape, stat }));
  // how hard an architecture is: the DV of its passwords, files and control nodes
  const DIFF = [{ id: 'basic', label: 'Basic', dv: 6 }, { id: 'standard', label: 'Standard', dv: 8 }, { id: 'uncommon', label: 'Uncommon', dv: 10 }, { id: 'advanced', label: 'Advanced', dv: 12 }];
  const diffOf = (id) => DIFF.find((x) => x.id === id) || DIFF[1];
  const floorOf = (id) => FLOORS.find((f) => f.id === id) || FLOORS[0];
  const iceOf = (id) => ICE.find((x) => x.id === id) || ICE[2];
  const CYAN = [79, 214, 255]; const PINK = [255, 80, 210]; const RED = [255, 46, 58];
  const YEL = [255, 214, 70]; const MAG = [255, 50, 190]; const ALLY = [90, 255, 170];
  const mixC = (p, q, t) => p.map((v, i) => Math.round(v + (q[i] - v) * t));
  // 7 Dec 2026 (Glinn, after testing, twice): every floor has its own look by its number, whatever the run's length (a
  // run of 6 floors ends on the floor-6 look). 1-4: a bubble round the point and the runner, the map outside it
  // untouched; from 3 the colour changes part by part (magenta squares and lines among the blue), 5 half and half, on 6
  // the magenta turns red with the first pure red, 7 only bits of blue left, 8 all red with the alarm. From 7 glitch
  // squares: whole segments of the map missing, wilder each floor to 10. 10-12 calm and evil: flowing round shapes show
  // the map's red texture, black between them; 12 the darkest, skulls in the shapes.
  //   zone: the bubble's radius in squares (99: everywhere); inn: how bright the picture stays inside;
  //   edge: the picture's strong shapes; noise: its fine edges (crisp); grid: the grid;
  //   sh: the share of parts in the second colour; toR: how far that colour has turned from magenta to red;
  //   accents: the share of parts already pure red (6); pings: rings from the objects (2: pink and yellow);
  //   alarm: the red breath (8); gl: glitch squares (the share of the map they take), step: seconds a square stays;
  //   flow: the share of the screen the flowing shapes show (10-12; no red glow in them, only the lines); skulls: 12;
  //   fade: how bright the walls stay
  const FL = {
    1: { zone: 12, inn: 0.5, edge: 0.45, noise: 0.5, grid: 0.35, sh: 0, toR: 0, pings: 0 },
    2: { zone: 18, inn: 0.46, edge: 0.5, noise: 0.6, grid: 0.4, sh: 0, toR: 0, pings: 1 },
    3: { zone: 26, inn: 0.42, edge: 0.55, noise: 0.7, grid: 0.45, sh: 0.12, toR: 0, pings: 2 },
    4: { zone: 38, inn: 0.38, edge: 0.55, noise: 0.75, grid: 0.45, sh: 0.3, toR: 0, pings: 2 },
    5: { zone: 99, inn: 0.3, edge: 0.5, noise: 0.8, grid: 0.4, sh: 0.5, toR: 0, pings: 1 },
    6: { zone: 99, inn: 0.26, edge: 0.5, noise: 0.8, grid: 0.38, sh: 0.68, toR: 0.6, pings: 0, accents: 0.1 },
    7: { zone: 99, inn: 0.22, edge: 0.5, noise: 0.8, grid: 0.35, sh: 0.88, toR: 0.92, pings: 0, gl: 0.07, step: 1.6 },
    8: { zone: 99, inn: 0.2, edge: 0.5, noise: 0.85, grid: 0.32, sh: 0.96, toR: 1, pings: 0, gl: 0.13, step: 1.2 },
    9: { zone: 99, inn: 0.17, edge: 0.5, noise: 0.85, grid: 0.28, sh: 1, toR: 1, pings: 0, gl: 0.22, step: 0.9 },
    10: { zone: 99, inn: 0.1, edge: 0.45, noise: 0.8, grid: 0.15, sh: 1, toR: 1, pings: 0, gl: 0.3, step: 0.7, flow: 0.56, fade: 0.55, uneven: 1, freeze: 1, drift: 2 },
    11: { zone: 99, inn: 0.05, edge: 0.4, noise: 0.75, grid: 0, sh: 1, toR: 1, pings: 0, gl: 0.09, step: 0.9, uneven: 1, tear: 0.55, flow: 0.4, fade: 0.32, drift: 4 },
    12: { zone: 99, inn: 0, edge: 0.4, noise: 0.75, grid: 0, sh: 1, toR: 1, pings: 0, flow: 0.27, fade: 0.32, skulls: 1, drift: 8, wall: 1, pulse: 1, errors: 1 },
  };
  // how floor f of n looks (n only caps f). colA: the first colour (blue); colB: the one that takes over, turning red;
  // acc: the floor's main colour (walls by default, traces, rings, the indicator); depth: 0 on floor 1 … 1 on floor 12
  function look(f, n) {
    f = Math.max(1, Math.min(n || 12, 12, f | 0));
    const L = FL[f]; const colB = mixC(MAG, RED, L.toR);
    return { fade: 1, alarm: 0, accents: 0, gl: 0, step: 1, flow: 0, skulls: 0, uneven: 0, freeze: 0, tear: 0, drift: 1, wall: 0, pulse: 0, errors: 0, ...L, f, depth: (f - 1) / 11, colA: CYAN, colB, acc: L.sh < 0.5 ? CYAN : colB, deep: f >= 5 };
  }
  // how the table sounds on floor f (7 Dec 2026, Glinn): the music and the map's sounds go behind a wall, muffled more
  // each floor (lp: the cut-off in Hz) until only the bass comes through on floor 6; 7-10 creepy techno with the
  // muffled music at a tenth; the high data beeps only from floor 11, quiet; 12 only whispers and the bass undertone.
  // map: the music and map sounds; hum, beeps, drone, techno, whisper: the NET's loops (techno and whisper only when
  // their files are there)
  const SOUND = {
    1: { map: 0.9, lp: 12000, hum: 0.35 }, 2: { map: 0.8, lp: 5000, hum: 0.45 }, 3: { map: 0.7, lp: 2200, hum: 0.5 },
    4: { map: 0.6, lp: 1000, hum: 0.5 }, 5: { map: 0.5, lp: 450, hum: 0.45, drone: 0.15 }, 6: { map: 0.45, lp: 180, hum: 0.4, drone: 0.3 },
    7: { map: 0.1, lp: 180, hum: 0.2, drone: 0.4, techno: 0.5 }, 8: { map: 0.1, lp: 180, hum: 0.2, drone: 0.4, techno: 0.7 },
    9: { map: 0.1, lp: 180, hum: 0.2, drone: 0.4, technodeep: 0.6 }, 10: { map: 0.1, lp: 180, hum: 0.2, drone: 0.4, technodeep: 0.5 }, // (the slower, creepier techno)
    11: { map: 0, lp: 150, hum: 0.1, drone: 0.5, beeps: 0.15, whisper: 0.15 }, 12: { map: 0, lp: 150, drone: 0.6, whisper: 0.5 },
  };
  function sound(f, n) {
    f = Math.max(1, Math.min(n || 12, 12, f | 0));
    return { hum: 0, beeps: 0, drone: 0, techno: 0, technodeep: 0, whisper: 0, ...SOUND[f] };
  }
  // what the players may know of a jack-in point's floors: a floor not yet seen nor reached is "?"
  // (7 Dec 2026: several runners: a floor any of them has reached. Only what the table shows goes out: no DV, no REZ,
  // no state, and never the handout of a file)
  function shown(m) {
    const deep = Math.max(m.floor || 1, ...(Array.isArray(m.runners) ? m.runners.map((r) => r.floor || 1) : []));
    return (m.floors || []).map((x, i) => {
      if (!(x.seen || i < deep)) return { k: '?', br: x.br };
      const o = { k: x.k }; for (const key of ['ice', 'dead', 'deadAt', 'links', 'br', 'seen']) if (key in x) o[key] = x[key];
      return o;
    });
  }
  return { FLOORS, ICE, DIFF, diffOf, floorOf, iceOf, look, sound, shown, CYAN, PINK, RED, YEL, MAG, ALLY };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = NETRUN;
