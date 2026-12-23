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
  // Movement: the character's MOVE stat times 2 m a turn; a diagonal step is one square like any other.
  const move = { diag: 'one', stat: 'MOVE', statDefault: 4 };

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
  // (audit YJ28: one name each, the same as fx-data.js SKINS and the presets)
  const looks = [['autofire', 'Autofire'], ['suppress', 'Suppressive fire'], ['shotgun', 'Shotgun'], ['flamer', 'Flamethrower'], ['burnground', 'Burning ground'], ['incendiary', 'Incendiary'], ['charge', 'Explosive charge'],
    ['frag', 'Frag'], ['flashbang', 'Flashbang'], ['smoke', 'Smoke'], ['teargas', 'Tear gas'], ['poisongas', 'Poison gas'], ['acidspill', 'Acid spill'], ['sonicblast', 'Sonic blast'], ['lightning', 'Electric'], ['emp', 'EMP']];
  const areas = { tool: 'Areas', one: 'area', many: 'areas', verb: 'place', verbed: 'placed', find: 'Find an area: grenade, cone, fire…', tip: 'Areas: bursts, cones, lines and squares',
    looks, recent: ['Grenade', 'Flamethrower', 'Autofire', 'Smoke grenade', 'Tear gas', 'EMP', 'Explosive charge'] };
  // (8 Dec 2026, Glinn) the Areas tool is Tactical: the areas and every piece of the map (gm-play.js TAC)
  const tactical = { tool: 'Tactical', icon: 'tool-tactical', tip: 'Areas, devices, traps, cover, vehicles, drones and jack-in points' };

  // The conditions (5 Dec 2026, mock-up approved): states and critical injuries in our own words. Six keep the D&D drawing
  // (scene-view.js COND_FX); the rest are drawn here in the same way: a 100 x 100 box over the token, the token a circle
  // of r 36 at 50 50, `on`: classes on the token (styles.css .cd-*). scene-view.js folds condFx into COND_FX.
  const conds = ['Blinded', 'Deafened', 'Grappled', 'Prone', 'Stunned', 'Unconscious', 'Suppressed', 'On fire', 'Seriously wounded', 'Mortally wounded',
    'Broken arm', 'Broken leg', 'Broken ribs', 'Lost arm', 'Lost leg', 'Lost eye', 'Concussion', 'Whiplash', 'Shrapnel'];
  const P = (a, r = 36) => [50 + r * Math.cos((a * Math.PI) / 180), 50 + r * Math.sin((a * Math.PI) / 180)].map((v) => +v.toFixed(1));
  const f1 = (v) => +v.toFixed(1);

  const drop = (x, y, d, fill = '#c8231c', stroke = '#5a0a08') => `<g transform="translate(${x} ${y})"><path class="cd-drop" style="--d:${d}s" d="M0 -3 q3 4 3 6 a3 3 0 0 1 -6 0 q0 -2 3 -6z" fill="${fill}" stroke="${stroke}" stroke-width="0.5"/></g>`;
  // (review 14 Dec 2026, second pass) a drop of blood running down from (x, y) by len (and dx sideways), slowly, again and again
  const bleed = (x, y, len, d, dx = 0) => `<g transform="translate(${x} ${y})"><path class="cd-bleed" style="--d:${d}s;--l:${len}px;--dx:${dx}px" d="M0 -2.2 q1.7 2.4 1.7 3.6 a1.7 1.7 0 0 1 -3.4 0 q0 -1.2 1.7 -3.6z" fill="url(#cd-blood)"/></g>`;
  // Lost eye's crossed-out eye (Glinn: "the cross out should be part of the look"): an open eye, softly shaded, over the painted
  // closed one, w wide at (x, y), and two rough blood-red slashes over it with a darker edge
  const xeye = (x, y, w) => { const k = w / 20; const slash = (r) => `<g transform="rotate(${r})"><path d="M-11.6 -1.5 L-6 -2 L-1 -1.3 L4 -2.1 L11.4 -1.2 L12 0.3 L11 1.5 L5 1.9 L-0.5 1.2 L-6.5 2.1 L-11.8 1.3 L-12.4 -0.2Z" fill="#4a0306" opacity="0.85"/><path d="M-11 -0.9 L-6 -1.3 L-1 -0.7 L4 -1.4 L10.8 -0.6 L11.3 0.3 L10.4 0.9 L5 1.2 L-0.5 0.6 L-6.5 1.4 L-11.2 0.8 L-11.7 -0.1Z" fill="url(#cd-xslash)"/></g>`;
    return `<g transform="translate(${x} ${y}) scale(${k.toFixed(3)})"><path d="M-10.6 0 Q0 -8.6 10.6 0 Q0 8.6 -10.6 0Z" fill="rgba(40,20,14,0.55)"/><path d="M-10 0 Q0 -7.8 10 0 Q0 7.8 -10 0Z" fill="url(#cd-eyewhite)"/><circle r="3.6" fill="url(#cd-iris)"/><circle r="1.5" fill="#0a0604"/><circle cx="-1.1" cy="-1.2" r="0.7" fill="#fff" opacity="0.85"/><path d="M-10 0 Q0 -7.8 10 0" fill="none" stroke="rgba(30,14,10,0.6)" stroke-width="0.7"/>${slash(38)}${slash(-38)}</g>`; };
  const flame = (a, h, d) => { const [x, y] = P(a, 35); const w = h * 0.42; return `<g transform="translate(${x} ${y})"><path class="cd-flame" style="--d:${d}s" d="M${-w} 2 q${-w * 0.3} ${-h * 0.5} ${w * 0.35} ${-h} q${w * 0.1} ${h * 0.35} ${w * 0.55} ${h * 0.2} q${w * 0.3} ${-h * 0.45} ${w * 0.15} ${-h * 0.55} q${w * 1.1} ${h * 0.55} ${w * 0.35} ${h * 1.35} q${-w * 0.5} ${h * 0.25} ${-w * 1.3} ${h * 0.05}z" fill="#ff7d1a" stroke="#ffd36a" stroke-width="0.7" filter="url(#cd-glow)"/><path class="cd-flame" style="--d:${d + 0.3}s" d="M${-w * 0.45} 1 q${-w * 0.1} ${-h * 0.35} ${w * 0.4} ${-h * 0.55} q${w * 0.55} ${h * 0.3} ${w * 0.1} ${h * 0.6}z" fill="#ffe36b" opacity="0.9"/></g>`; };
  // (review 14 Dec 2026, Glinn: "make the bullets better, and just faster and better animated") a tracer: a bright head, a long
  // fading tail and a soft glow (gradients in scene-view.js COND_DEFS), crossing the token fast, then a pause
  const tracer = (x, y, a, d) => `<g transform="translate(${x} ${y}) rotate(${a})"><g class="cd-tracer" style="--d:${d}s"><rect x="-16" y="-1.6" width="17" height="3.2" rx="1.6" fill="url(#cd-trace)" opacity="0.35"/><rect x="-14" y="-0.5" width="14.6" height="1" rx="0.5" fill="url(#cd-trace)"/><circle r="1.9" fill="url(#cd-muzz)"/></g></g>`;
  // (review 14 Dec 2026) soft blood: a drop that falls (cd-drop), a run of blood that creeps down from a wound (cd-ooze), a glass splinter in its own blood
  const bdrop = (x, y, d) => `<g transform="translate(${x} ${y})"><path class="cd-drop" style="--d:${d}s" d="M0 -3.2 q2.6 3.6 2.6 5.6 a2.6 2.6 0 0 1 -5.2 0 q0 -2 2.6 -5.6z" fill="url(#cd-blood)"/></g>`;
  const ooze = (x, y, h, d) => `<path class="cd-ooze" style="--d:${d}s" d="M${x - 0.9} ${y} q0.5 ${h * 0.6} 0.3 ${h} a0.9 0.9 0 0 0 1.4 0 q-0.2 ${-h * 0.4} 0.3 ${-h}z" fill="url(#cd-bleed)"/>`;
  const shard = (x, y, a, s) => `<g transform="translate(${x} ${y}) rotate(${a}) scale(${s})"><ellipse cx="1" cy="1.2" rx="7.5" ry="3.4" fill="url(#cd-gore)" opacity="0.7"/><polygon points="-10,-0.6 -3,-2.6 6,-1.4 9.5,0.3 5,1.8 -4,1.6" fill="url(#cd-glass)" stroke="rgba(24,34,44,0.55)" stroke-width="0.35"/><path d="M-8 -0.7 L5 -1.1" stroke="#ffffff" stroke-width="0.5" opacity="0.8"/></g>`;
  // (review 14 Dec 2026, Whiplash: "two or three segments of a spine, and some red area in between") a vertebra seen from the side
  const vert = (y, extra = '') => `<g transform="translate(0 ${y})${extra}"><path d="M-3.6 -1.6 Q-6.5 -2.2 -10 -0.9 Q-10.8 0.2 -10 1 Q-6.5 1.6 -3.6 1.4 Z M3.6 -1.6 Q6.5 -2.2 10 -0.9 Q10.8 0.2 10 1 Q6.5 1.6 3.6 1.4 Z" fill="url(#cd-bone)"/><rect x="-4.6" y="-3" width="9.2" height="6" rx="2.2" fill="url(#cd-bone)"/><path d="M-3.6 -2.4 Q0 -3.2 3.6 -2.4" fill="none" stroke="#fffaf0" stroke-width="0.5" opacity="0.8"/><path d="M-3.8 2.5 Q0 3.2 3.8 2.5" fill="none" stroke="#6e5f44" stroke-width="0.5" opacity="0.7"/></g>`; // (seen from the front: the body and its two side wings)

  const condFx = {
    // states
    Suppressed: { on: ['cd-dim'], inner: [[20, 22, 0], [50, 10, -0.31], [80, 30, -0.12], [16, 50, -0.47], [62, 46, -0.22], [40, 70, -0.4], [84, 62, -0.05]].map(([x, y, d]) => tracer(x, y, -24, d)).join('') },
    'On fire': { on: ['cd-warm'], inner: '<circle cx="50" cy="50" r="36.5" fill="rgba(255,120,30,0.22)"/>' + flame(150, 16, 0) + flame(118, 20, 0.5) + flame(90, 15, 0.2) + flame(62, 22, 0.8) + flame(30, 17, 0.35)
      + '<ellipse class="cd-rise" style="--d:0s" cx="34" cy="24" rx="3" ry="3.6" fill="rgba(90,84,80,0.7)" filter="url(#cd-blur)"/><ellipse class="cd-rise" style="--d:0.8s" cx="58" cy="18" rx="3.6" ry="4" fill="rgba(90,84,80,0.7)" filter="url(#cd-blur)"/><ellipse class="cd-rise" style="--d:1.6s" cx="72" cy="28" rx="2.6" ry="3" fill="rgba(90,84,80,0.7)" filter="url(#cd-blur)"/>' },
    'Seriously wounded': { on: [], inner: '<circle class="cd-beat" cx="50" cy="50" r="37.5" fill="none" stroke="#e23a2a" stroke-width="2" filter="url(#cd-glow)"/>' + drop(28, 72, 0) + drop(70, 66, 1.3) + drop(50, 80, 0.7) },
    'Mortally wounded': { on: ['cd-dark'], inner: '<circle cx="50" cy="50" r="36.5" fill="rgba(120,0,12,0.25)"/><circle cx="50" cy="50" r="37.5" fill="none" stroke="#7a0e0e" stroke-width="2"/>'
      + '<path d="M8 66 H92" stroke="rgba(0,0,0,0.5)" stroke-width="4" stroke-linecap="round"/><polyline class="cd-ecg" points="8,66 27,66 31,66 34,57 37,77 40,66 49,66 54,66 57,60 59,71 62,66 92,66" fill="none" stroke="#ff4d4d" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" filter="url(#cd-glow)"/>' + drop(24, 40, 0.4) + drop(76, 36, 1.5) },
    // injuries (review 14 Dec 2026, Glinn: "we just need a good picture"): painted pictures (looks/conds/*.webp, cut from the
    // pictures he approved). Second pass: placed as he showed in Photoshop (r = the token's radius, 36): the limbs and bones
    // hang over the rim at the bottom and sides, the bones with a soft shadow baked in; the brain small at the top left, the
    // lost eye at the top right (an open eye crossed out over it, his words: "the cross out should be part of the look"),
    // the ribs inside the rim with the top and the middle cut away; the red he painted under three of them falls as drops
    'Broken arm': { on: [], inner: '<image href="looks/conds/broken-arm.webp" x="49.7" y="35.6" width="38.4" height="54.1"/>' },
    'Broken leg': { on: [], inner: '<image href="looks/conds/broken-leg.webp" x="7.5" y="52.5" width="44.7" height="38.9"/>' },
    'Broken ribs': { on: [], inner: '<image href="looks/conds/broken-ribs.webp" x="19" y="32" width="61.9" height="50.3"/>' + bleed(64.4, 57.2, 28.8, 0) + bleed(68, 68, 18, -1.5) }, // (only the outer curves: the right side crisp, the left ghostly; the face free)
    'Lost arm': { on: [], inner: '<image href="looks/conds/lost-arm.webp" x="11.5" y="47.9" width="39.6" height="39.8"/>' },
    'Lost leg': { on: [], inner: '<image href="looks/conds/lost-leg.webp" x="44.6" y="45.7" width="43.9" height="43.2"/>' }, // (mirrored: the stump at the right rim)
    'Lost eye': { on: [], inner: '<image href="looks/conds/lost-eye.webp" x="52.8" y="13.1" width="34" height="36.4"/>' + xeye(69.8, 32, 19.8) + bleed(66.2, 41, 23.4, -0.9, 5.4) },
    Concussion: { on: ['cd-wobble'], inner: '<image href="looks/conds/concussion.webp" x="14" y="7.6" width="33.1" height="30.8"/>' + bleed(17.6, 33.8, 28.8, -0.4) + bleed(26.6, 42.8, 19.8, -2) }, // (small, over the rim; its lower right fades into the picture)
    Whiplash: { on: [], inner: `<g transform="translate(50 63) scale(1.25)"><ellipse class="cd-throb" cx="0" cy="4.6" rx="12" ry="5" fill="url(#cd-hurt)"/>${vert(0, ' translate(2 0) rotate(-10)')}<path d="M-3.6 4.6 l1.6 0.9 1.4 -0.8 1.6 0.9 1.5 -0.7" fill="none" stroke="#5a0a0a" stroke-width="0.6" stroke-linecap="round" opacity="0.85"/>${vert(9.2)}<ellipse cx="0" cy="13.5" rx="3.9" ry="0.9" fill="#d9cdb4" opacity="0.75"/>${vert(17.8)}</g>` },
    Shrapnel: { on: [], inner: [[64, 58, -35, 1], [34, 40, 28, 0.8], [71, 31, -62, 0.7], [30, 67, 40, 0.75], [52, 77, -12, 0.65], [80, 48, -80, 0.55]].map(([x, y, a, k]) => shard(x, y, a, k)).join('')
      + ooze(64, 60, 9, -0.4) + ooze(34, 42, 8, -1.6) + ooze(30, 69, 7, -2.5) + ooze(53, 79, 6, -1) + bdrop(62, 72, 0) + bdrop(36, 54, 0.7) + bdrop(74, 64, 1.3) + bdrop(28, 80, 0.4) + bdrop(50, 88, 1.8) },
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
    tip: 'Squares of 2 m, the phones count MOVE × 2 m, an Areas tool instead of Spells. Unofficial content under R. Talsorian Games\' Homebrew Content Policy.',
    grid, move, areas, tactical, presets: AREAS, conds, buffs: [], self: ['Prone'], light, // (buffs: none, 14 Dec 2026: states and injuries, one list without headings; self: what a player sets from the phone)
    // the character card: SP (the armour's stopping power) where D&D has AC; no passives, exhaustion or death saves; one
    // switch, "Sees in the dark" (a cybereye, IR), where D&D has darkvision in feet
    card: { ac: 'SP', acTip: 'Stopping power', insp: null, hero: null, exh: false, ds: false, passives: [], dark: 'switch', langs: 'Streetslang, Japanese' },
    // tokens: everyone is one square; a vehicle is a size in squares, not a size name
    sizes: [[1, 'One square'], [2, '2 × 2 squares'], [3, '3 × 3 squares'], [4, '4 × 4 squares'], [6, '6 × 6 squares']], squares: true, game: 'Cyberpunk RED',
    // the turn order: a d10 and the REF stat
    turn: { die: 10, bonus: 'REF', foe: 'Booster', foes: ['Boosters', 'Cops', 'A drone'] },
    // (the review, 5 Dec 2026) Effects → Elements: no magic in this game. The family is Glow & energy; three elements get plain names
    elements: { more: [], families: { magic: 'Glow & energy' }, labels: { 'e:glow': 'Glow', 'e:runes': 'Hazard ring', 'e:portal': 'Gateway', 'r:darkness': 'Power cut' },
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
