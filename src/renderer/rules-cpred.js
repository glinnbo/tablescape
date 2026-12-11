// The Cyberpunk RED ruleset (5 Dec 2026): what the table does differently when a campaign plays by it
// (Campaign settings → Rules). Everything here is in our own words: R. Talsorian's Homebrew Content Policy allows a
// free, unofficial app like this one, but no text may be copied from the books. Numbers from the rules (cover HP, range
// bands, DVs) may be used so the screen shows them right (8 Dec 2026, Glinn); the app never replaces the book: no rules
// text, no tables to read in place of it. Loaded before fx-data.js, which puts
// `rules` into RULES as 'cpred'; the main process requires it.
'use strict';

const RULES_CPRED = (() => {
  // The grid: one square is 2 m. Every area size, the ruler and the phones' movement count in metres.
  const grid = { cell: 2, unit: 'm', sizes: [2, 4, 5, 6, 8, 10, 12, 16, 20, 30, 40, 50, 60, 80, 100], widths: [1, 2, 4, 6] };
  // Movement: the character's MOVE stat times 2 m a turn; Run is the second move (the same again); a diagonal step
  // is one square like any other.
  const move = { diag: 'one', second: 'Run', secondDone: 'Ran', times: 1, stat: 'MOVE', statDefault: 4 };

  // The Areas tool (the Spells tool under this ruleset): there are no spells, so the presets are the things that fill
  // squares in a gunfight: grenades, charges, a flamethrower's cone, a shotgun's spread, a line of autofire, smoke and
  // gas, an EMP. [name, shape, size in m, look, burst or stay, width in m]. The sizes are our own round numbers on the
  // 2 m grid (the GM changes them with + and −).
  const AREAS = [
    ['Grenade', 'sphere', 5, 'frag', 'burst'], // (6 Dec 2026: Frag, Flashbang, Smoke, EMP drawn by grenades.js)
    ['Flashbang', 'sphere', 5, 'flashbang', 'burst'],
    ['Incendiary grenade', 'sphere', 5, 'incendiary', 'stay'], // (7 Dec 2026: the other eleven drawn by grenades.js too; WAS: what they borrowed before)
    ['Smoke grenade', 'sphere', 5, 'smoke', 'stay'],
    ['Tear gas', 'sphere', 5, 'teargas', 'stay'],
    ['Poison gas', 'sphere', 6, 'poisongas', 'stay'],
    ['Explosive charge', 'cube', 6, 'charge', 'burst'],
    ['Flamethrower', 'cone', 8, 'flamer', 'burst'],
    ['Burning ground', 'cube', 4, 'burnground', 'stay'],
    ['Shotgun spread', 'cone', 6, 'shotgun', 'burst'],
    ['Autofire', 'line', 30, 'autofire', 'burst', 2],
    ['Suppressive fire', 'line', 20, 'suppress', 'stay', 4],
    ['EMP', 'sphere', 10, 'emp', 'burst'],
    ['Sonic blast', 'sphere', 6, 'sonicblast', 'burst'],
    ['Acid spill', 'cube', 4, 'acidspill', 'stay'],
  ].map(([name, shape, size, skin, mode, width]) => ({ name, shape, size, skin, mode, width: width || grid.cell }));
  // 7 Dec 2026: the fantasy look each of the eleven borrowed until then. An area placed before keeps that look in the map
  // and in snapshots; it is drawn in its new one (fx.js spell(), lookOf) when its name and old look are the preset's
  const WAS = { 'Incendiary grenade': 'fire', 'Tear gas': 'poison', 'Poison gas': 'poison', 'Explosive charge': 'radiant', Flamethrower: 'fire', 'Burning ground': 'fire',
    'Shotgun spread': 'earth', Autofire: 'earth', 'Suppressive fire': 'earth', 'Sonic blast': 'thunder', 'Acid spill': 'acid' };
  const NOW = Object.fromEntries(AREAS.map((p) => [p.name, p.skin]));
  const lookOf = (sp) => (sp && WAS[sp.name] && WAS[sp.name] === sp.skin ? NOW[sp.name] : sp && sp.skin);
  // the damage looks: names of this game over the looks the engine has (fx-data.js SKINS). (7 Dec 2026: the eleven
  // looks of its own instead of the fantasy ones they borrowed; Electric still borrows Lightning)
  const looks = [['autofire', 'Autofire'], ['suppress', 'Suppressive'], ['shotgun', 'Shotgun'], ['flamer', 'Flamer'], ['burnground', 'Burning'], ['incendiary', 'Incendiary'], ['charge', 'Explosive'],
    ['frag', 'Frag'], ['flashbang', 'Flashbang'], ['smoke', 'Smoke'], ['teargas', 'Tear gas'], ['poisongas', 'Poison gas'], ['acidspill', 'Acid'], ['sonicblast', 'Sonic'], ['lightning', 'Electric'], ['emp', 'EMP']];
  const areas = { tool: 'Areas', one: 'area', many: 'areas', verb: 'place', verbed: 'placed', find: 'Find an area: grenade, cone, fire…', tip: 'Areas: bursts, cones, lines and squares',
    looks, recent: ['Grenade', 'Flamethrower', 'Autofire', 'Smoke grenade', 'Tear gas', 'EMP', 'Explosive charge'] };
  // (8 Dec 2026, Glinn) the Areas tool is Tactical: the areas and every piece of the map (gm-play.js TAC)
  const tactical = { tool: 'Tactical', tip: 'Areas, devices, traps, cover, vehicles, drones and jack-in points' };

  // The conditions (5 Dec 2026, mock-up approved): states and critical injuries in our own words. Six keep the D&D drawing
  // (scene-view.js COND_FX); the rest are drawn here in the same way: a 100 x 100 box over the token, the token a circle
  // of r 36 at 50 50, `on`: classes on the token (styles.css .cd-*). scene-view.js folds condFx into COND_FX.
  const conds = ['Blinded', 'Deafened', 'Grappled', 'Prone', 'Stunned', 'Unconscious', 'Suppressed', 'On fire', 'Seriously wounded', 'Mortally wounded',
    'Broken arm', 'Broken leg', 'Broken ribs', 'Lost arm', 'Lost leg', 'Lost eye', 'Concussion', 'Whiplash', 'Shrapnel'];
  const P = (a, r = 36) => [50 + r * Math.cos((a * Math.PI) / 180), 50 + r * Math.sin((a * Math.PI) / 180)].map((v) => +v.toFixed(1));
  const f1 = (v) => +v.toFixed(1);

  // a bone: shaft along x from -L to L, knobs at both ends; `crack` draws the break in the middle; `half` keeps only the left half (a stump)
  const bone = (L, { crack = false, half = false } = {}) => {
    const knob = (x) => `<circle cx="${x}" cy="-2.6" r="2.7" fill="#f1ead8" stroke="#6b5a3e" stroke-width="0.6"/><circle cx="${x}" cy="2.6" r="2.7" fill="#f1ead8" stroke="#6b5a3e" stroke-width="0.6"/>`;
    if (half) {
      return `<rect x="${-L}" y="-2.4" width="${L - 1}" height="4.8" rx="1" fill="#f1ead8" stroke="#6b5a3e" stroke-width="0.6"/>${knob(-L)}`
        + `<path d="M-1 -3.2 l1.6 1.4 -1.6 1.6 1.8 1.4 -1.4 1.8 1.2 1" fill="none" stroke="#c8231c" stroke-width="1.5" stroke-linecap="round"/>`
        + `<path d="M1 -2.4 H${L} M1 2.4 H${L}" fill="none" stroke="#f1ead8" stroke-width="1.1" stroke-dasharray="1.8 2" opacity="0.6"/><circle cx="${L}" cy="-2.6" r="2.7" fill="none" stroke="#f1ead8" stroke-width="1" stroke-dasharray="1.8 2" opacity="0.6"/><circle cx="${L}" cy="2.6" r="2.7" fill="none" stroke="#f1ead8" stroke-width="1" stroke-dasharray="1.8 2" opacity="0.6"/>`;
    }
    return `<rect x="${-L}" y="-2.4" width="${2 * L}" height="4.8" rx="2.4" fill="#f1ead8" stroke="#6b5a3e" stroke-width="0.6"/>${knob(-L)}${knob(L)}`
      + (crack ? `<path d="M-1.5 -3 l1.6 1.6 -1.8 1.4 2 1.4 -1.8 1.6 1.4 1" fill="none" stroke="#5a1a14" stroke-width="1.1" stroke-linecap="round"/>` : '');
  };
  // a flicking red pain star (the Paralyzed bolt's flick)
  const pain = (x, y, d = 0, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><path class="cd-bolt" style="--d:${d}s" d="M0 -6 l1.2 4 4 -1.6 -3 3 3 3 -4 -1.6 -1.2 4 -1.2 -4 -4 1.6 3 -3 -3 -3 4 1.6z" fill="#ff5a4a" stroke="#6a1410" stroke-width="0.6" filter="url(#cd-glow)"/></g>`;
  const drop = (x, y, d, fill = '#c8231c', stroke = '#5a0a08') => `<g transform="translate(${x} ${y})"><path class="cd-drop" style="--d:${d}s" d="M0 -3 q3 4 3 6 a3 3 0 0 1 -6 0 q0 -2 3 -6z" fill="${fill}" stroke="${stroke}" stroke-width="0.5"/></g>`;
  const flame = (a, h, d) => { const [x, y] = P(a, 35); const w = h * 0.42; return `<g transform="translate(${x} ${y})"><path class="cd-flame" style="--d:${d}s" d="M${-w} 2 q${-w * 0.3} ${-h * 0.5} ${w * 0.35} ${-h} q${w * 0.1} ${h * 0.35} ${w * 0.55} ${h * 0.2} q${w * 0.3} ${-h * 0.45} ${w * 0.15} ${-h * 0.55} q${w * 1.1} ${h * 0.55} ${w * 0.35} ${h * 1.35} q${-w * 0.5} ${h * 0.25} ${-w * 1.3} ${h * 0.05}z" fill="#ff7d1a" stroke="#ffd36a" stroke-width="0.7" filter="url(#cd-glow)"/><path class="cd-flame" style="--d:${d + 0.3}s" d="M${-w * 0.45} 1 q${-w * 0.1} ${-h * 0.35} ${w * 0.4} ${-h * 0.55} q${w * 0.55} ${h * 0.3} ${w * 0.1} ${h * 0.6}z" fill="#ffe36b" opacity="0.9"/></g>`; };
  const tracer = (x, y, a, d) => `<g transform="translate(${x} ${y}) rotate(${a})"><rect class="cd-tracer" style="--d:${d}s" x="-7" y="-0.9" width="14" height="1.8" rx="0.9" fill="#ffcf5e" filter="url(#cd-glow)"/></g>`;

  const condFx = {
    // states
    Suppressed: { on: ['cd-dim'], inner: tracer(22, 18, -28, 0) + tracer(58, 8, -28, 0.4) + tracer(86, 30, -28, 0.8) + tracer(12, 48, -28, 1.2) + tracer(74, 58, -28, 1.6)
      + '<circle cx="14" cy="80" r="3" fill="rgba(200,190,170,0.5)" filter="url(#cd-blur)"/><circle cx="9" cy="75" r="2" fill="rgba(200,190,170,0.5)" filter="url(#cd-blur)"/><circle cx="86" cy="82" r="3" fill="rgba(200,190,170,0.5)" filter="url(#cd-blur)"/><circle cx="91" cy="77" r="2" fill="rgba(200,190,170,0.5)" filter="url(#cd-blur)"/>' },
    'On fire': { on: ['cd-warm'], inner: '<circle cx="50" cy="50" r="36.5" fill="rgba(255,120,30,0.22)"/>' + flame(150, 16, 0) + flame(118, 20, 0.5) + flame(90, 15, 0.2) + flame(62, 22, 0.8) + flame(30, 17, 0.35)
      + '<ellipse class="cd-rise" style="--d:0s" cx="34" cy="24" rx="3" ry="3.6" fill="rgba(90,84,80,0.7)" filter="url(#cd-blur)"/><ellipse class="cd-rise" style="--d:0.8s" cx="58" cy="18" rx="3.6" ry="4" fill="rgba(90,84,80,0.7)" filter="url(#cd-blur)"/><ellipse class="cd-rise" style="--d:1.6s" cx="72" cy="28" rx="2.6" ry="3" fill="rgba(90,84,80,0.7)" filter="url(#cd-blur)"/>' },
    'Seriously wounded': { on: [], inner: '<circle class="cd-beat" cx="50" cy="50" r="37.5" fill="none" stroke="#e23a2a" stroke-width="2" filter="url(#cd-glow)"/>' + drop(28, 72, 0) + drop(70, 66, 1.3) + drop(50, 80, 0.7) },
    'Mortally wounded': { on: ['cd-dark'], inner: '<circle cx="50" cy="50" r="36.5" fill="rgba(120,0,12,0.45)"/><circle cx="50" cy="50" r="37.5" fill="none" stroke="#7a0e0e" stroke-width="2"/>'
      + '<path d="M8 66 H92" stroke="rgba(0,0,0,0.5)" stroke-width="4" stroke-linecap="round"/><polyline class="cd-ecg" points="8,66 27,66 31,66 34,57 37,77 40,66 49,66 54,66 57,60 59,71 62,66 92,66" fill="none" stroke="#ff4d4d" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" filter="url(#cd-glow)"/>' + drop(24, 40, 0.4) + drop(76, 36, 1.5) },
    // injuries
    'Broken arm': { on: [], inner: `<g transform="translate(22 52) rotate(-62)">${bone(11, { crack: true })}</g>` + pain(31, 42, 0, 0.8) },
    'Broken leg': { on: [], inner: `<g transform="translate(70 74) rotate(-80)">${bone(11, { crack: true })}</g>` + pain(80, 66, 0.3, 0.8) },
    'Broken ribs': { on: [], inner: '<path d="M36 48 q14 -7 28 0 M36 56 q14 -7 28 0 M36 64 q14 -7 28 0" fill="none" stroke="#f1ead8" stroke-width="2.6" stroke-linecap="round"/><path d="M36 48 q14 -7 28 0 M36 56 q14 -7 28 0 M36 64 q14 -7 28 0" fill="none" stroke="#6b5a3e" stroke-width="0.6" stroke-linecap="round" opacity="0.6"/><path d="M50 51 l1.4 1.6 -1.6 1.4 1.8 1.6" fill="none" stroke="#5a1a14" stroke-width="1.1" stroke-linecap="round"/>' + pain(66, 46, 0.2, 0.8) },
    'Lost arm': { on: [], inner: `<g transform="translate(22 52) rotate(-62)">${bone(11, { half: true })}</g>` + drop(30, 62, 0) + drop(22, 70, 1.1) },
    'Lost leg': { on: [], inner: `<g transform="translate(70 74) rotate(-80)">${bone(11, { half: true })}</g>` + drop(78, 78, 0.5) + drop(66, 86, 1.4) },
    'Lost eye': { on: [], inner: '<path d="M50 46 L17 41 M68 46 L84 38" stroke="#15110d" stroke-width="1.6" stroke-linecap="round"/><path d="M50 45 q9 -4 18 0 q-1 12 -9 12 q-8 0 -9 -12z" fill="#15110d" stroke="#4a3f33" stroke-width="0.8"/>' },
    Concussion: { on: ['cd-wobble'], inner: '<path d="M16 30 Q50 19 84 30 L84 39 Q50 28 16 39 Z" fill="#efe6d4" stroke="#9c8d74" stroke-width="0.8"/><path d="M16 30 Q50 19 84 30" fill="none" stroke="#fff8ea" stroke-width="0.7" opacity="0.7"/><ellipse cx="62" cy="30" rx="3.8" ry="2.6" fill="#c8231c" opacity="0.9"/><ellipse cx="61" cy="29.4" rx="1.6" ry="1" fill="#e85a4a" opacity="0.8"/>'
    },
    Whiplash: { on: [], inner: '<path d="M19 60 Q50 92 81 60" fill="none" stroke="#d9d4c8" stroke-width="7.5" stroke-linecap="round"/><path d="M19 60 Q50 92 81 60" fill="none" stroke="#8f8a80" stroke-width="0.8" stroke-linecap="round" opacity="0.8"/><path d="M22 64 Q50 86 78 64" fill="none" stroke="#b9b3a6" stroke-width="1" opacity="0.7"/><rect x="47" y="70.5" width="6" height="8" rx="1.2" fill="#4c5560" stroke="#2a3038" stroke-width="0.5"/>' + pain(18, 50, 0, 0.75) + pain(82, 50, 0.6, 0.75) },
    Shrapnel: { on: [], inner: '<ellipse cx="66" cy="62" rx="9" ry="6" fill="rgba(160,20,20,0.55)" filter="url(#cd-blur)"/><g transform="translate(66 60) rotate(-35)"><polygon points="-14,-1.5 -2,-4 10,-2 14,0 10,2.5 -1,4 -8,1.5" fill="#9aa3ad" stroke="#3d444b" stroke-width="0.7"/><path d="M-11 -1 L9 -0.8" stroke="#e3e9ee" stroke-width="0.7" opacity="0.8"/></g>' + drop(58, 70, 0) + drop(76, 68, 0.9) + drop(70, 78, 1.6) },
  };

  // The lights (5 Dec 2026, Glinn): what a character carries, in our own round metres (as far dim again as bright), kept in
  // the engine's feet (a square is 5 ft there, 2 m here: m = ft / 5 × 2, so 5 ft reads as 2 m); the holders of Effects →
  // Lights (light-data.js: the street lamp and the lamp post of the D&D set, and six of this game), its flames and its
  // plain lights (fx-data.js EMITTERS, LIGHTS)
  const light = {
    carry: [
      { id: 'none', label: 'None', icon: 'circle-off', bright: 0, dim: 0 },
      { id: 'phone', label: 'Phone', icon: 'device-mobile', bright: 5, dim: 10 },
      { id: 'headlamp', label: 'Headlamp', icon: 'helmet', bright: 15, dim: 30 },
      { id: 'flashlight', label: 'Flashlight', icon: 'sun-high', bright: 25, dim: 50 },
      { id: 'worklight', label: 'Work light', icon: 'lamp-2', bright: 50, dim: 100 },
      { id: 'headlights', label: 'Headlights', icon: 'car', bright: 75, dim: 150 },
    ],
    holders: ['street_lamp', 'lamp_post', 'neon_strip', 'floodlight', 'burning_barrel', 'work_lamp', 'screen_glow', 'emergency_light'],
    flames: ['barrel', 'fire', 'lightglow'],
    plain: ['phone', 'headlamp', 'flashlight', 'worklight', 'headlights'],
    first: 'flashlight',
  };

  const rules = {
    id: 'cpred', label: 'Cyberpunk RED', short: 'RED', srd: null, aura: 'Aura', insp: null,
    tip: 'Squares of 2 m, MOVE and Run on the phones, an Areas tool instead of Spells. Unofficial content under R. Talsorian Games\' Homebrew Content Policy.',
    grid, move, areas, tactical, presets: AREAS, conds, light,
    // the character card: SP (the armour's stopping power) where D&D has AC; no passives, exhaustion or death saves; one
    // switch, "Sees in the dark" (a cybereye, IR), where D&D has darkvision in feet
    card: { ac: 'SP', acTip: 'Stopping power', insp: null, hero: null, exh: false, ds: false, passives: [], dark: 'switch', langs: 'Streetslang, Japanese' },
    // tokens: everyone is one square; a vehicle is a size in squares, not a size name
    sizes: [[1, 'One square'], [2, '2 × 2 squares'], [3, '3 × 3 squares'], [4, '4 × 4 squares'], [6, '6 × 6 squares']], squares: true, game: 'Cyberpunk RED',
    // the turn order: a d10 and the REF stat
    turn: { die: 10, bonus: 'REF', foe: 'Booster', foes: ['Boosters', 'Cops', 'A drone'] },
    // (the review, 5 Dec 2026) Effects → Elements: no magic in this game. The family is Glow & energy; three elements get plain names
    elements: { families: { magic: 'Glow & energy' }, labels: { 'e:glow': 'Glow', 'e:runes': 'Hazard ring', 'e:portal': 'Gateway', 'r:darkness': 'Blackout' },
      tips: { 'e:runes': 'A ring of warning signs turning slowly: a hazard zone, a landing pad', 'r:glow': 'Soft light from below with slow motes, in any colour: floor lighting, a chemical spill, glowing fungus' },
      tip: 'What sits on the map: water, fire, mist, glow, blood …' },
    // (8 Dec 2026) Effects → Scene: this game's weather first (fx-data.js WEATHER ids); Snow, Sandstorm and the rest under More
    weather: ['none', 'rain', 'storm', 'fog', 'neonfog', 'gale', 'heat'],
    // the Dice panel: no advantage; a lone d10 explodes (a 10 rolls again and adds, a 1 rolls again and takes off); no death-save reel
    dice: { adv: false, explode: 10, death: false },
  };
  return { rules, AREAS, condFx, WAS, lookOf };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = RULES_CPRED;
