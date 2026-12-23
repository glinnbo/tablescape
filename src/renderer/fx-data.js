// Catalogue of effect looks and spell presets.
// Spell names and areas are from the D&D 5e System Reference Document 5.1 (CC BY 4.0).
'use strict';

const FXDATA = (() => {
  // Damage-type looks. c = main colour, l = highlight, d = dark tone
  const SKINS = {
    fire: { label: 'Fire', c: '#ff7a1f', l: '#ffd36b', d: '#7a1d05', icon: 'flame' },
    cold: { label: 'Cold', c: '#8fd3ff', l: '#ffffff', d: '#1d4f7a', icon: 'snowflake' },
    lightning: { label: 'Lightning', c: '#7fb6ff', l: '#ffffff', d: '#1b2a6b', icon: 'bolt' },
    thunder: { label: 'Thunder', c: '#a9b8d6', l: '#eef3ff', d: '#2f3a52', icon: 'wave-sine' },
    acid: { label: 'Acid', c: '#8be04e', l: '#e4ffb0', d: '#2c5a10', icon: 'droplet' },
    poison: { label: 'Poison', c: '#a4c43a', l: '#e9f59a', d: '#3a4a10', icon: 'skull' },
    necrotic: { label: 'Necrotic', c: '#7d4bb3', l: '#c6a4f0', d: '#140a22', icon: 'ghost' },
    radiant: { label: 'Radiant', c: '#ffd45c', l: '#fffbe0', d: '#8a5a00', icon: 'sun' },
    force: { label: 'Force', c: '#6f8cff', l: '#d6deff', d: '#1d2766', icon: 'hexagon' },
    psychic: { label: 'Psychic', c: '#e25fd0', l: '#ffc6f5', d: '#4a0f44', icon: 'brain' },
    cloud: { label: 'Cloud', c: '#c9ccd2', l: '#ffffff', d: '#50555e', icon: 'cloud' },
    nature: { label: 'Nature', c: '#59b04a', l: '#c8f0a0', d: '#1d4214', icon: 'leaf' },
    darkness: { label: 'Darkness', c: '#22182e', l: '#6d4a9a', d: '#000000', icon: 'moon' },
    arcane: { label: 'Arcane', c: '#a888ff', l: '#efe6ff', d: '#2b1d5c', icon: 'sparkles' },
    // Beta 2
    water: { label: 'Water', c: '#3f9fe0', l: '#e6f7ff', d: '#0c3557', icon: 'ripple' },
    earth: { label: 'Earth', c: '#9a7a52', l: '#e2cfa8', d: '#3a2a18', icon: 'mountain' },
    swarm: { label: 'Swarm', c: '#3a3528', l: '#a69a72', d: '#0e0c08', icon: 'bug' },
    // 5 Dec 2026: the Pathfinder 2e Remaster's damage names, each a label over a look above (look: whose drawing, colours
    // and sound it uses). Only shown under the pf2 ruleset (RULES.pf2.skins); a spell placed with one keeps it anywhere
    electricity: { label: 'Electricity', c: '#7fb6ff', l: '#ffffff', d: '#1b2a6b', icon: 'bolt', look: 'lightning' },
    sonic: { label: 'Sonic', c: '#a9b8d6', l: '#eef3ff', d: '#2f3a52', icon: 'wave-sine', look: 'thunder' },
    mental: { label: 'Mental', c: '#e25fd0', l: '#ffc6f5', d: '#4a0f44', icon: 'brain', look: 'psychic' },
    spirit: { label: 'Spirit', c: '#a888ff', l: '#efe6ff', d: '#2b1d5c', icon: 'sparkles', look: 'arcane' },
    vitality: { label: 'Vitality', c: '#ffd45c', l: '#fffbe0', d: '#8a5a00', icon: 'sun', look: 'radiant' },
    void: { label: 'Void', c: '#7d4bb3', l: '#c6a4f0', d: '#140a22', icon: 'ghost', look: 'necrotic' },
    physical: { label: 'Physical', c: '#9a7a52', l: '#e2cfa8', d: '#3a2a18', icon: 'mountain', look: 'earth' },
    // (YF11) Web and Grease drawn as the Elements' webs and oil slick (fx.js spellGround); they sound as their look
    web: { label: 'Web', c: '#e9ecf2', l: '#ffffff', d: '#4a4e56', icon: 'spider', look: 'nature', ground: 'web' },
    grease: { label: 'Grease', c: '#3a2c1e', l: '#c9a86a', d: '#0d0a08', icon: 'droplet-half-2', look: 'acid', ground: 'oil' },
    // 6 Dec 2026: grenades and an EMP for Cyberpunk RED, drawn by grenades.js (cp: only in its Areas tool, not among the
    // spell looks of the other games)
    frag: { label: 'Frag', c: '#ff8a3a', l: '#ffe2b0', d: '#2a1208', icon: 'bomb', cp: true },
    flashbang: { label: 'Flashbang', c: '#e8f0ff', l: '#ffffff', d: '#5a6a80', icon: 'flare', cp: true },
    smoke: { label: 'Smoke', c: '#8a8f98', l: '#d8dce2', d: '#3a3e45', icon: 'mist', cp: true },
    emp: { label: 'EMP', c: '#73bfff', l: '#d6ecff', d: '#12305a', icon: 'waves-electricity', cp: true },
    // 7 Dec 2026: the other eleven areas of Cyberpunk RED, drawn by grenades.js (their fields by spell-gl.js) after
    // Glinn's approved mock-ups; l is the outline's colour in them
    autofire: { label: 'Autofire', c: '#ff7a3a', l: '#ff8246', d: '#2a1208', icon: 'crosshair', cp: true },
    suppress: { label: 'Suppressive fire', c: '#ffc428', l: '#ffc428', d: '#3a2a08', icon: 'alert-triangle', cp: true },
    shotgun: { label: 'Shotgun', c: '#ffcf7a', l: '#ffe2a0', d: '#3a2a12', icon: 'cone', cp: true },
    flamer: { label: 'Flamethrower', c: '#ff7a1e', l: '#ff9632', d: '#2a0e04', icon: 'flame', cp: true },
    burnground: { label: 'Burning ground', c: '#ff6a1e', l: '#ff7832', d: '#1e0c06', icon: 'campfire', cp: true },
    incendiary: { label: 'Incendiary', c: '#ff8a3a', l: '#ffecd2', d: '#2a1208', icon: 'meteor', cp: true },
    charge: { label: 'Explosive charge', c: '#ffb050', l: '#ffcd82', d: '#2a1a08', icon: 'package', cp: true },
    teargas: { label: 'Tear gas', c: '#e6e0b0', l: '#f0ecc8', d: '#5a5638', icon: 'haze', cp: true },
    poisongas: { label: 'Poison gas', c: '#8cbc2a', l: '#afe13c', d: '#2a3a0a', icon: 'biohazard', cp: true },
    acidspill: { label: 'Acid spill', c: '#5ad23a', l: '#78ff50', d: '#14400a', icon: 'droplets', cp: true },
    sonicblast: { label: 'Sonic blast', c: '#b49cff', l: '#cdb9ff', d: '#2a2048', icon: 'volume-3', cp: true },
  };
  // the look a skin is drawn (and sounded) as: its own, or the one it is a name over
  const lookOf = (skin) => (SKINS[skin] && SKINS[skin].look) || (SKINS[skin] ? skin : 'arcane');
  // the looks a ruleset offers, in its order (the 2014 and 2024 games: the seventeen without a `look`)
  const skinsFor = (rules) => { const r = rulesOf(rules); const ids = r.skins || Object.keys(SKINS).filter((k) => !SKINS[k].look && !SKINS[k].cp); return ids.map((k) => [k, SKINS[k]]); };

  // YI27: the spell level of the 5e presets (0: a cantrip), shown in the list ("1st · 15 ft cone"); the list goes by level, the breaths last
  const LEVEL_5E = {
    'Burning Hands': 1, Thunderwave: 1, 'Fog Cloud': 1, 'Faerie Fire': 1, Entangle: 1, Grease: 1, Sleep: 1, 'Color Spray': 1,
    Darkness: 2, Shatter: 2, Silence: 2, 'Spike Growth': 2, Web: 2, Moonbeam: 2, 'Cloud of Daggers': 2, 'Calm Emotions': 2, 'Gust of Wind': 2, 'Dragon\'s Breath': 2, 'Zone of Truth': 2, 'Pass without Trace': 2,
    Fireball: 3, 'Lightning Bolt': 3, 'Call Lightning': 3, 'Spirit Guardians': 3, 'Hunger of Hadar': 3, 'Sleet Storm': 3, 'Stinking Cloud': 3, 'Hypnotic Pattern': 3, 'Tidal Wave': 3, 'Erupting Earth': 3, Daylight: 3, Fear: 3, 'Magic Circle': 3, 'Wind Wall': 3, Slow: 3, 'Tiny Hut': 3,
    'Ice Storm': 4, 'Wall of Fire': 4, 'Black Tentacles': 4, 'Watery Sphere': 4, 'Aura of Life': 4, Confusion: 4, 'Conjure Minor Elementals': 4, 'Conjure Woodland Beings': 4, 'Guardian of Faith': 4, 'Vitriolic Sphere': 4,
    Cloudkill: 5, 'Cone of Cold': 5, 'Flame Strike': 5, 'Insect Plague': 5, 'Antilife Shell': 5, Maelstrom: 5, 'Wall of Force': 5, 'Mass Cure Wounds': 5,
    'Circle of Death': 6, Sunbeam: 6, 'Wall of Ice': 6, 'Blade Barrier': 6, 'Globe of Invulnerability': 6, 'Wall of Thorns': 6, 'Freezing Sphere': 6,
    'Delayed Blast Fireball': 7, 'Conjure Celestial': 7, Forcecage: 7, 'Prismatic Spray': 7, 'Reverse Gravity': 7,
    'Incendiary Cloud': 8, Sunburst: 8, Earthquake: 8, 'Antimagic Field': 8, 'Holy Aura': 8,
    'Meteor Swarm': 9, 'Prismatic Wall': 9, Weird: 9, 'Acid Splash': 0,
  };
  const byLevel = (a, b) => (a.level ?? 99) - (b.level ?? 99); // (a stable sort: the old order within a level)
  const levelLabel = (n) => (n == null ? '' : n === 0 ? 'Cantrip' : `${n}${['', 'st', 'nd', 'rd'][n] || 'th'}`);
  // shape: sphere | cylinder | cone | line | cube | aura ; size in feet ; mode: burst | stay
  const SPELLS = [
    ['Burning Hands', 'cone', 15, 'fire', 'burst'],
    ['Thunderwave', 'cube', 15, 'thunder', 'burst'],
    ['Fog Cloud', 'sphere', 20, 'cloud', 'stay'],
    ['Faerie Fire', 'cube', 20, 'arcane', 'stay'],
    ['Entangle', 'cube', 20, 'nature', 'stay'],
    ['Grease', 'cube', 10, 'grease', 'stay'],
    ['Darkness', 'sphere', 15, 'darkness', 'stay'],
    ['Shatter', 'sphere', 10, 'thunder', 'burst'],
    ['Silence', 'sphere', 20, 'force', 'stay'],
    ['Spike Growth', 'sphere', 20, 'nature', 'stay'],
    ['Web', 'cube', 20, 'web', 'stay'],
    ['Moonbeam', 'cylinder', 5, 'radiant', 'stay'],
    ['Cloud of Daggers', 'cube', 5, 'force', 'stay'],
    ['Calm Emotions', 'sphere', 20, 'psychic', 'burst'],
    ['Gust of Wind', 'line', 60, 'cloud', 'stay', 10],
    ['Fireball', 'sphere', 20, 'fire', 'burst'],
    ['Lightning Bolt', 'line', 100, 'lightning', 'burst', 5],
    ['Call Lightning', 'cylinder', 5, 'lightning', 'burst'],
    ['Spirit Guardians', 'aura', 15, 'radiant', 'stay'],
    ['Hunger of Hadar', 'sphere', 20, 'darkness', 'stay'],
    ['Sleet Storm', 'cylinder', 40, 'cold', 'stay'],
    ['Stinking Cloud', 'sphere', 20, 'poison', 'stay'],
    ['Hypnotic Pattern', 'cube', 30, 'psychic', 'burst'],
    ['Ice Storm', 'cylinder', 20, 'cold', 'burst'],
    ['Wall of Fire', 'line', 60, 'fire', 'stay', 1],
    ['Black Tentacles', 'cube', 20, 'necrotic', 'stay'],
    ['Cloudkill', 'sphere', 20, 'poison', 'stay'],
    ['Cone of Cold', 'cone', 60, 'cold', 'burst'],
    ['Flame Strike', 'cylinder', 10, 'fire', 'burst'],
    ['Insect Plague', 'sphere', 20, 'swarm', 'stay'],
    ['Antilife Shell', 'aura', 10, 'force', 'stay'],
    ['Circle of Death', 'sphere', 60, 'necrotic', 'burst'],
    ['Sunbeam', 'line', 60, 'radiant', 'burst', 5],
    ['Delayed Blast Fireball', 'sphere', 20, 'fire', 'stay'],
    ['Incendiary Cloud', 'sphere', 20, 'fire', 'stay'],
    ['Sunburst', 'sphere', 60, 'radiant', 'burst'],
    ['Meteor Swarm', 'sphere', 40, 'fire', 'burst'],
    // Beta 2: water, earth and walls
    ['Watery Sphere', 'sphere', 5, 'water', 'stay'],
    ['Tidal Wave', 'line', 30, 'water', 'burst', 10],
    ['Maelstrom', 'cylinder', 30, 'water', 'stay'],
    ['Erupting Earth', 'cube', 20, 'earth', 'burst'],
    ['Earthquake', 'cylinder', 100, 'earth', 'stay'],
    ['Wall of Ice', 'line', 100, 'cold', 'stay', 1],
    ['Wall of Force', 'line', 100, 'force', 'stay', 1],
    ['Fire breath (young dragon)', 'cone', 30, 'fire', 'burst'],
    ['Cold breath (young dragon)', 'cone', 30, 'cold', 'burst'],
    ['Lightning breath (young dragon)', 'line', 60, 'lightning', 'burst', 5],
    ['Poison breath (young dragon)', 'cone', 30, 'poison', 'burst'],
    ['Acid breath (young dragon)', 'line', 30, 'acid', 'burst', 5],
  ].map(([name, shape, size, skin, mode, width]) => ({ name, shape, size, skin, mode, width: width || 5, ...(name in LEVEL_5E ? { level: LEVEL_5E[name] } : {}) })).sort(byLevel);

  // 5 Dec 2026: the rulesets a campaign can play by (Campaign settings → Rules). The same engine; what a ruleset changes
  // is listed here and read where it matters (the spell presets, the names of the aura shape and of inspiration, the
  // notice). 'dnd2014' is the game Tablescape grew up with: everything stays as it was without a choice.
  // What a ruleset may set (missing: the 5e way):
  //   aura, sphere   the names of the shape on a token and of the round shape (PF2: Emanation, Burst)
  //   shapes         the shapes the Spells tool offers (PF2: no cube, no cylinder; a cylinder is a burst)
  //   cone           'quarter': the PF2 cone, a quarter circle (geom.js template); else as wide as it is long
  //   rank           true: the presets carry a rank (cantrip, 1–10), shown and searched
  //   skins          the damage looks offered, in order (SKINS; the Remaster names are labels over the 5e looks)
  //   diag           the ruler's diagonals: 'phb' (every one 5 ft) or 'dmg' (5-10-5)
  //   sizes          the token size menu ([cells, name]); game: the menu's heading
  //   card           the character card: insp (the star's name, null: none), hero (Hero Points), ds (death saves),
  //                  exh (exhaustion), passives (which of pp, ins, inv), pp (the Perception field's name)
  //   conds, valued  the condition list, and which of them carry a value (PF2: Clumsy 1 … 4)
  //   grid, move, areas, card, turn, dice   see RULE_BASE below (the cell and unit, the phones' movement, the Spells
  //                  tool's words and looks, the card's fields, the turn order's die, the Dice panel); a ruleset's own
  //                  object fills in only what it names, the rest stays the 5e way (Cyberpunk RED: rules-cpred.js)
  // 5 Dec 2026: the conditions a token can carry, by ruleset (RULES.conds); scene-view.js COND_FX draws them. Pathfinder's
  // valued ones (Clumsy 1 … 4) are stored as the name and its value in one string, "Clumsy 2" (condParts takes it apart)
  // (review 14 Dec 2026, Glinn: "a lot of buffs that don't have a condition") the list, A to Z, and which of it are buffs:
  // the conditions picker shows them under two headings, Debuffs and Buffs (a ruleset without buffs: one list, no headings)
  const CONDS_DND = ['Blessed', 'Blinded', 'Burning', 'Charmed', 'Concentrating', 'Cursed', 'Deafened', 'Dodging', 'Enlarged', 'Exhausted', 'Flying',
    'Frightened', 'Grappled', 'Hasted', 'Heroic', 'Hexed', 'Hidden', 'Incapacitated', 'Inspired', 'Invisible', 'Marked', 'Paralyzed', 'Petrified',
    'Poisoned', 'Prone', 'Protected', 'Rage', 'Restrained', 'Shielded', 'Sleeping', 'Slowed', 'Stunned', 'Unconscious']; // (Rage: Glinn, 11 Dec 2026; Sleeping: the review of 14 Dec 2026)
  const BUFFS_DND = ['Blessed', 'Concentrating', 'Dodging', 'Enlarged', 'Flying', 'Hasted', 'Heroic', 'Hidden', 'Inspired', 'Invisible', 'Protected', 'Rage', 'Shielded'];
  const BUFFS_PF2 = ['Concealed', 'Hidden', 'Invisible', 'Quickened', 'Rage'];
  // (14 Dec 2026, Glinn: "only the things the player does himself") self: what a player may switch on his own token from the phone;
  // the rest (debuffs and the like) the GM sets. A ruleset without a self list: every condition, as before
  const SELF_DND = ['Concentrating', 'Rage', 'Dodging', 'Hidden', 'Flying', 'Shielded', 'Invisible', 'Heroic', 'Prone', 'Enlarged'];
  const SELF_PF2 = ['Rage', 'Hidden', 'Prone'];
  const CONDS_PF2 = ['Blinded', 'Clumsy', 'Concealed', 'Confused', 'Controlled', 'Dazzled', 'Deafened', 'Doomed', 'Drained', 'Dying', 'Enfeebled',
    'Fascinated', 'Fatigued', 'Fleeing', 'Frightened', 'Grabbed', 'Hidden', 'Immobilized', 'Invisible', 'Off-Guard', 'Paralyzed', 'Persistent Damage',
    'Petrified', 'Prone', 'Quickened', 'Rage', 'Restrained', 'Sickened', 'Slowed', 'Stunned', 'Stupefied', 'Unconscious', 'Wounded'];
  const COND_VALUED = ['Clumsy', 'Doomed', 'Drained', 'Dying', 'Enfeebled', 'Frightened', 'Sickened', 'Slowed', 'Stunned', 'Stupefied', 'Wounded'];
  const COND_MAX = 4;
  const condParts = (c) => { const m = /^(.+?) (\d{1,2})$/.exec(String(c)); return m ? { name: m[1], value: Number(m[2]) } : { name: String(c), value: 0 }; };
  const SIZES_5E = [[0.5, 'Tiny'], [1, 'Small / Medium'], [2, 'Large'], [3, 'Huge'], [4, 'Gargantuan']];
  const CARD_5E = { ac: 'AC', acTip: 'Armour class', insp: 'Inspiration', hero: null, ds: true, exh: true, passives: ['pp', 'ins', 'inv'], pp: 'Passive Perception', dark: true, langs: 'Common, Elvish, Thieves\' cant' }; // (langs: the card editor's example)
  const condsFor = (rules) => rulesOf(rules).conds;
  const condValued = (rules, name) => (rulesOf(rules).valued || []).includes(name);
  const condBuff = (rules, name) => (rulesOf(rules).buffs || []).includes(condParts(name).name); // (a ruleset names its buffs; the rest are debuffs)
  const condSelf = (rules) => { const R = rules && typeof rules === 'object' ? rules : rulesOf(rules); const all = R.conds || []; return Array.isArray(R.self) ? all.filter((c) => R.self.includes(c)) : all.slice(); }; // (the phone's switches, in the list's order)
  // (Cyberpunk RED, 5 Dec 2026: its table lives in rules-cpred.js, loaded before this file; the main process requires it)
  const CPRED = typeof RULES_CPRED !== 'undefined' ? RULES_CPRED : (typeof require === 'function' ? require('./rules-cpred') : null);
  const RULES = {
    dnd2014: { id: 'dnd2014', label: 'D&D 5e (2014)', short: '2014', srd: 'SRD 5.1', aura: 'Aura', insp: 'Inspiration' },
    dnd2024: { id: 'dnd2024', label: 'D&D 5e (2024)', short: '2024', srd: 'SRD 5.2.1', aura: 'Emanation', insp: 'Heroic Inspiration', card: { insp: 'Heroic Inspiration' } },
    // 5 Dec 2026: Pathfinder 2e Remaster and Starfinder 2e (one engine; ORC licence, notice in NOTICE.txt and Guide → About)
    pf2: { id: 'pf2', label: 'Pathfinder 2e / Starfinder 2e', short: 'PF2', srd: 'Pathfinder Player Core', game: 'Pathfinder 2e', aura: 'Emanation', sphere: 'Burst', insp: 'Hero Points',
      shapes: ['sphere', 'cone', 'line', 'aura'], cone: 'quarter', rank: true,
      skins: ['fire', 'cold', 'electricity', 'sonic', 'acid', 'poison', 'void', 'vitality', 'spirit', 'mental', 'force', 'physical', 'cloud', 'nature', 'darkness', 'arcane', 'water', 'earth', 'swarm'],
      diag: 'dmg', sizes: [...SIZES_5E, [6, 'Gargantuan, larger']], // (audit YJ32: six distinct names)
      card: { insp: null, hero: 'Hero Points', ds: false, exh: false, passives: ['pp'], pp: 'Perception', dark: 'switch' }, conds: CONDS_PF2, valued: COND_VALUED, buffs: BUFFS_PF2, self: SELF_PF2,
      areas: { recent: ['Fireball', 'Breathe Fire', 'Lightning Bolt', 'Darkness', 'Mist', 'Noise Blast', 'Bless'] }, // (audit YJ11: the wheel's seven are this game's own)
      // (5 Dec 2026, the review) no advantage and no death-save reel (Dying is a condition); darkvision has no range in this game: one
      // switch, as under Cyberpunk RED (low-light vision needs nothing: dim light shows as far as bright light does here); no 5e extra moves
      dice: { adv: false, explode: null, death: false }, turn: { bonus: 'Perception', tie: 'foe' } }, // (audit YJ32: PF2 rolls Perception for the turn order)
    ...(CPRED ? { cpred: CPRED.rules } : {}),
  };
  // What every ruleset has unless it says otherwise (the 5e game as Tablescape grew up with it): the grid's cell and
  // unit with the steps of the size steppers; the movement rule (diag: 'dmg' every second diagonal costs double, 'one'
  // a diagonal is one square; stat: the card holds a stat times the cell
  // instead of a speed).
  const RULE_BASE = {
    grid: { cell: 5, unit: 'ft', sizes: [5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 120, 150, 200, 300], widths: [1, 5, 10, 15, 20, 30] },
    move: { diag: 'dmg', stat: null, statDefault: 0 }, // (audit YJ32: no second move or extra moves on the phones since 12 Dec)
    aura: 'Aura', sphere: 'Sphere', insp: 'Inspiration', game: 'D&D 5e', diag: 'phb', // (the shapes' names, the star's, the size menu's heading, the ruler's diagonals)
    // the Spells tool: its name, its words, its looks (null: every skin with its own name) and the radial menu's first seven
    areas: { tool: 'Spells', one: 'spell', many: 'spells', verb: 'cast', verbed: 'cast', find: 'Find a spell: fireball, cone, cold…', tip: 'Spells: spheres, cones, lines, cubes and auras', looks: null,
      recent: ['Fireball', 'Burning Hands', 'Thunderwave', 'Lightning Bolt', 'Fog Cloud', 'Spirit Guardians', 'Darkness'] },
    // the character card's fields (characters.js, the phone), the token size menu ([cells, name]; squares: no names, n × n),
    // the turn order's die and its bonus' name, and the Dice panel (two-d20 advantage, an exploding lone die, the death-save reel)
    card: CARD_5E,
    sizes: SIZES_5E, squares: false,
    turn: { die: 20, bonus: 'Initiative bonus', foe: 'Goblin', foes: ['Goblins', 'Wolves', 'A dragon'] }, // (foe, foes: the examples in the enemy dialog and the wheel)
    // (5 Dec 2026, the review) Effects → Elements under this game: a family's name, an element's name and tip by its key
    // (r:id a region, e:id an emitter), and the group's tip. FXDATA.setRules(id) tells which game is on (the labels are getters).
    elements: { families: {}, labels: {}, tips: {}, tip: 'What sits on the map: water, fire, mist, magic, blood …', more: ['r:traffic', 'r:neon'] }, // (YF25 more: tiles this game hardly needs, under the gallery's More)
    // (8 Dec 2026, Glinn: the weather list was too mixed) Effects → Scene shows this game's weather mixes first (WEATHER
    // ids, in this order); the rest and the GM's own mixes wait under More. The world map's weather shows them all
    weather: ['none', 'rain', 'storm', 'snow', 'blizzard', 'fog', 'sand', 'volcanic', 'autumn', 'blossoms', 'night', 'underwater', 'heat', 'gale'],
    dice: { adv: true, explode: null, death: true },
    // the conditions a token or a fighter can carry (the markers: scene-view.js COND_FX)
    conds: CONDS_DND, valued: [], buffs: BUFFS_DND, self: SELF_DND,
    // 5 Dec 2026: the lights. carry: what the party or a token carries (party-tool.js, gm-play.js lightMenu; bright and dim in
    // feet, the engine's unit: a square is 5 ft; tip: the words before the reach). holders, flames, plain: the ids Effects →
    // Lights offers (light-data.js, EMITTERS with a light, LIGHTS; fixtures.js kinds). The card's darkvision is card.dark:
    // true a range in feet, 'switch' one switch, "Sees in the dark" (DARK_FAR below), false none.
    light: {
      carry: [
        { id: 'none', label: 'None', icon: 'circle-off', bright: 0, dim: 0 },
        { id: 'candle', label: 'Candle', icon: 'candle', bright: 5, dim: 10 },
        { id: 'torch', label: 'Torch', icon: 'flame', bright: 20, dim: 40 },
        { id: 'lantern', label: 'Lantern', icon: 'lamp', bright: 30, dim: 60, tip: 'Hooded lantern' },
        { id: 'light', label: 'Light', icon: 'sparkles', bright: 20, dim: 40, tip: 'The Light cantrip' },
        { id: 'daylight', label: 'Daylight', icon: 'sun', bright: 60, dim: 120, tip: 'The Daylight spell' },
      ],
      holders: ['wall_torch', 'wall_lantern', 'lamp_post', 'street_lamp', 'candles', 'cooking_fire'],
      flames: ['torch', 'campfire', 'candle'],
      plain: ['candle', 'torch', 'lantern', 'light', 'moon', 'bullseye'],
      first: 'torch', // what a new party carries
    },
  };
  const plain = (v) => v && typeof v === 'object' && !Array.isArray(v);
  for (const r of Object.values(RULES)) for (const [k, v] of Object.entries(RULE_BASE)) { if (!(k in r)) r[k] = v; else if (plain(v) && plain(r[k])) r[k] = { ...v, ...r[k] }; } // (a ruleset's grid, move, card … names only what differs)
  const rulesOf = (id) => RULES[id] || RULES.dnd2014;
  let CUR = 'dnd2014'; const setRules = (id) => { CUR = rulesOf(id).id; }; const cur = () => RULES[CUR]; // (the game on: gm-play.js update() sets it)
  const areaWord = (n = 2) => { const w = cur().areas.one === 'spell' ? 'spell area' : 'area'; return n === 1 ? w : `${w}s`; }; // ('spell areas' under D&D and Pathfinder, 'areas' under Cyberpunk RED)
  const elName = (key, label) => cur().elements.labels[key] || label; const elTip = (key, tip) => cur().elements.tips[key] || tip || null;
  // every carried light of every ruleset, by id (mapstate.js partyFields, main.js CARRY_KEYS, the chips): a character
  // keeps the light it carries across a change of rules, and its reach still counts
  const CARRIES = {};
  for (const r of Object.values(RULES)) for (const c of r.light.carry) if (!CARRIES[c.id]) CARRIES[c.id] = c;
  const carryOf = (id) => CARRIES[id] || null;
  const DARK_FAR = 1000; // ft: "Sees in the dark" (card.dark 'switch': a cybereye under Cyberpunk RED): darkvision as far as a map goes
  // The 2024 list (SRD 5.2.1, CC BY 4.0): the 2014 presets with the areas the 2024 rules changed, less the spells the
  // 2024 game does not have, plus the area spells the SRD 5.2.1 holds and the 5.1 list did not. 'aura' is the Emanation.
  const SPELLS_2024_CHANGED = { 'Sleet Storm': { size: 20 } }; // (2014: a 40 ft radius)
  const SPELLS_2024_GONE = ['Watery Sphere', 'Tidal Wave', 'Maelstrom', 'Erupting Earth']; // (not in the 2024 game)
  const SPELLS_2024_NEW = [
    ['Acid Splash', 'sphere', 5, 'acid', 'burst'],
    ['Sleep', 'sphere', 5, 'psychic', 'stay'],
    ['Color Spray', 'cone', 15, 'arcane', 'burst'],
    ['Dragon\'s Breath', 'cone', 15, 'fire', 'burst'],
    ['Zone of Truth', 'sphere', 15, 'arcane', 'stay'],
    ['Daylight', 'sphere', 60, 'radiant', 'stay'],
    ['Fear', 'cone', 30, 'psychic', 'burst'],
    ['Magic Circle', 'cylinder', 10, 'arcane', 'stay'],
    ['Pass without Trace', 'aura', 30, 'nature', 'stay'],
    ['Wind Wall', 'line', 50, 'cloud', 'stay', 1],
    ['Aura of Life', 'aura', 30, 'radiant', 'stay'],
    ['Confusion', 'sphere', 10, 'psychic', 'stay'],
    ['Conjure Minor Elementals', 'aura', 15, 'arcane', 'stay'],
    ['Conjure Woodland Beings', 'aura', 10, 'nature', 'stay'],
    ['Guardian of Faith', 'cylinder', 10, 'radiant', 'stay'],
    ['Vitriolic Sphere', 'sphere', 20, 'acid', 'burst'],
    ['Conjure Celestial', 'cylinder', 10, 'radiant', 'stay'],
    ['Mass Cure Wounds', 'sphere', 30, 'radiant', 'burst'],
    ['Antimagic Field', 'aura', 10, 'arcane', 'stay'],
    ['Blade Barrier', 'line', 100, 'force', 'stay', 5],
    ['Globe of Invulnerability', 'aura', 10, 'force', 'stay'],
    ['Wall of Thorns', 'line', 60, 'nature', 'stay', 5],
    ['Freezing Sphere', 'sphere', 60, 'cold', 'burst'],
    ['Forcecage', 'cube', 20, 'force', 'stay'],
    ['Prismatic Spray', 'cone', 60, 'arcane', 'burst'],
    ['Reverse Gravity', 'cylinder', 50, 'force', 'stay'],
    ['Holy Aura', 'aura', 30, 'radiant', 'stay'],
    ['Prismatic Wall', 'line', 90, 'arcane', 'stay', 1],
    ['Weird', 'sphere', 30, 'psychic', 'stay'],
    ['Slow', 'cube', 40, 'arcane', 'stay'],
    ['Tiny Hut', 'aura', 10, 'force', 'stay'],
  ].map(([name, shape, size, skin, mode, width]) => ({ name, shape, size, skin, mode, width: width || 5, ...(name in LEVEL_5E ? { level: LEVEL_5E[name] } : {}) }));
  const SPELLS_2024 = [
    ...SPELLS.filter((s) => !SPELLS_2024_GONE.includes(s.name)).map((s) => (SPELLS_2024_CHANGED[s.name] ? { ...s, ...SPELLS_2024_CHANGED[s.name] } : s)),
    ...SPELLS_2024_NEW,
  ].sort(byLevel); // (YI27: the new ones among the others by level, the breaths last)
  // 5 Dec 2026: the Pathfinder 2e list: the area spells of the Pathfinder Player Core (Paizo, 2023, ORC licence): names,
  // areas and ranks (0: a cantrip). A burst is a sphere from a grid corner, an emanation the aura on a token; the PF2 cone
  // is a quarter circle (RULES.pf2.cone), a line 5 ft wide. The looks are the Remaster's damage names (SKINS).
  const SPELLS_PF2 = [
    ['Caustic Blast', 'sphere', 5, 'acid', 'burst', 0],
    ['Detect Magic', 'aura', 30, 'arcane', 'stay', 0],
    ['Bane', 'aura', 10, 'mental', 'stay', 1],
    ['Bless', 'aura', 15, 'spirit', 'stay', 1],
    ['Breathe Fire', 'cone', 15, 'fire', 'burst', 1],
    ['Dizzying Colors', 'cone', 15, 'arcane', 'burst', 1],
    ['Grim Tendrils', 'line', 30, 'void', 'burst', 1],
    ['Gust of Wind', 'line', 60, 'cloud', 'stay', 1],
    ['Illusory Object', 'sphere', 20, 'arcane', 'stay', 1],
    ['Pummeling Rubble', 'cone', 15, 'physical', 'burst', 1],
    ['Sleep', 'sphere', 5, 'mental', 'burst', 1],
    ['Calm', 'sphere', 10, 'mental', 'stay', 2],
    ['Darkness', 'sphere', 20, 'darkness', 'stay', 2],
    ['Entangling Flora', 'sphere', 20, 'nature', 'stay', 2],
    ['Mist', 'sphere', 20, 'cloud', 'stay', 2],
    ['Noise Blast', 'sphere', 10, 'sonic', 'burst', 2],
    ['Revealing Light', 'sphere', 10, 'arcane', 'stay', 2],
    ['Fireball', 'sphere', 20, 'fire', 'burst', 3],
    ['Hypnotize', 'sphere', 10, 'mental', 'stay', 3],
    ['Lightning Bolt', 'line', 120, 'electricity', 'burst', 3],
    ['Ring of Truth', 'sphere', 20, 'arcane', 'stay', 3],
    ['Dispelling Globe', 'sphere', 10, 'force', 'stay', 4],
    ['Divine Wrath', 'sphere', 20, 'spirit', 'burst', 4],
    ['Hydraulic Torrent', 'line', 60, 'water', 'burst', 4],
    ['Divine Immolation', 'sphere', 20, 'fire', 'burst', 5],
    ['Howling Blizzard', 'cone', 60, 'cold', 'burst', 5],
    ['Invoke Spirits', 'sphere', 10, 'void', 'stay', 5],
    ['Slither', 'sphere', 20, 'poison', 'stay', 5],
    ['Synaptic Pulse', 'aura', 30, 'mental', 'burst', 5],
    ['Toxic Cloud', 'sphere', 20, 'poison', 'stay', 5],
    ['Wave of Despair', 'cone', 30, 'mental', 'burst', 5],
    ['Blessed Boundary', 'sphere', 60, 'force', 'stay', 6],
    ['Field of Life', 'sphere', 20, 'vitality', 'stay', 6],
    ['Phantasmal Calamity', 'sphere', 30, 'mental', 'burst', 6],
    ['Repulsion', 'aura', 40, 'force', 'stay', 6],
    ['Tangling Creepers', 'sphere', 40, 'nature', 'stay', 6],
    ['Vampiric Exsanguination', 'cone', 30, 'void', 'burst', 6],
    ['Vibrant Pattern', 'sphere', 10, 'arcane', 'stay', 6],
    ['Wall of Force', 'line', 50, 'force', 'stay', 6, 1],
    ['Divine Decree', 'aura', 40, 'spirit', 'burst', 7],
    ['Eclipse Burst', 'sphere', 60, 'void', 'burst', 7],
    ['Sunburst', 'sphere', 60, 'fire', 'burst', 7],
    ['Volcanic Eruption', 'sphere', 5, 'fire', 'burst', 7],
    ['Arctic Rift', 'line', 120, 'cold', 'burst', 8],
    ['Earthquake', 'sphere', 60, 'earth', 'stay', 8],
    ['Punishing Winds', 'sphere', 30, 'cloud', 'stay', 8],
    ['Detonate Magic', 'aura', 5, 'force', 'burst', 9],
    ['Massacre', 'line', 60, 'void', 'burst', 9],
    ['Overwhelming Presence', 'sphere', 40, 'mental', 'burst', 9],
    ['Wails of the Damned', 'aura', 40, 'void', 'burst', 9],
    ['Cataclysm', 'sphere', 60, 'fire', 'burst', 10],
  ].map(([name, shape, size, skin, mode, rank, width]) => ({ name, shape, size, skin, mode, width: width || 5, rank }));
  // the presets of the Spells (or Areas) tool: a ruleset's own list (Cyberpunk RED), else the SRD list it plays by
  const spellsFor = (rules) => { const R = rulesOf(rules); return R.presets || (R.id === 'pf2' ? SPELLS_PF2 : R.id === 'dnd2024' ? SPELLS_2024 : SPELLS); };
  const rankLabel = (rank) => (rank == null ? '' : rank === 0 ? 'Cantrip' : `Rank ${rank}`);
  // the looks the tool offers, [id, skin]: a ruleset's own names over the engine's looks (Cyberpunk RED: Ballistic, Explosive …),
  // else the skins it lists (PF2: the Remaster's names), else every look
  const looksFor = (rules) => { const L = rulesOf(rules).areas.looks; return L ? L.map(([id, label]) => [id, { ...(SKINS[id] || SKINS.arcane), label }]) : skinsFor(rules); };

  const SHAPES = [
    { id: 'sphere', label: 'Sphere', icon: 'circle', sizeLabel: 'Radius' },
    { id: 'cone', label: 'Cone', icon: 'triangle', sizeLabel: 'Length' },
    { id: 'line', label: 'Line', icon: 'line', sizeLabel: 'Length' },
    { id: 'cube', label: 'Cube', icon: 'square', sizeLabel: 'Side' },
    { id: 'cylinder', label: 'Cylinder', icon: 'circle-dashed', sizeLabel: 'Radius' },
    { id: 'aura', label: 'Aura on a token', icon: 'user-circle', sizeLabel: 'Radius' },
  ];

  // Atmosphere you place with a click (they belong to the map)
  const EMITTERS = [
    { id: 'torch', label: 'Torch', icon: 'flame', r: 0.6, light: { bright: 20, dim: 40 } },
    { id: 'campfire', label: 'Campfire', icon: 'campfire', r: 1.2, light: { bright: 20, dim: 40 } },
    { id: 'candle', label: 'Candles', icon: 'candle', r: 0.35, light: { bright: 5, dim: 10 } },
    { id: 'glow', get label() { return elName('e:glow', 'Magic glow'); }, icon: 'sparkles', r: 1, color: '#7fa8ff' },
    // 5 Dec 2026: the flames of Cyberpunk RED (rules-cpred.js light.flames): a fire in a steel drum, an open fire, a glow
    // that gives light (a tube, a panel). fx.js draws them as the campfire and the glow; not in ELEMENTS (Effects → Lights only)
    { id: 'barrel', label: 'Burning barrel', icon: 'barrel', r: 0.5, light: { bright: 15, dim: 30 } },
    { id: 'fire', label: 'Fire', icon: 'campfire', r: 1.2, light: { bright: 20, dim: 40 } },
    { id: 'lightglow', label: 'Glow', icon: 'bulb', r: 0.8, color: '#9fe4ff', light: { bright: 10, dim: 20 } },
    { id: 'smoke', label: 'Smoke', icon: 'cloud', r: 1 },
    { id: 'steam', label: 'Steam', icon: 'droplet', r: 0.8 },
    { id: 'sparkles', label: 'Sparkles', icon: 'star', r: 1.2, color: '#ffe9a8' },
    { id: 'fireflies', label: 'Fireflies', icon: 'bug', r: 2 },
    // Beta 2. turn: can be turned (the slider, Ctrl + wheel); kinds: a choice of what it is
    { id: 'runes', get label() { return elName('e:runes', 'Rune circle'); }, icon: 'alphabet-runes', r: 1.5, color: '#7fb2ff', get tip() { return elTip('e:runes', 'A ring of runes turning slowly: summoning circle, teleport circle, glyph'); } },
    { id: 'portal', get label() { return elName('e:portal', 'Portal'); }, icon: 'galaxy', r: 1.4, color: '#a070ff', tip: 'A swirling rift that throws sparks from its rim' },
    { id: 'shaft', label: 'Light shaft', icon: 'window', r: 1, turn: true, tip: 'A beam of light through a window or a hole, dust floating in it. It lights a dark map' },
    { id: 'arcs', label: 'Crackling arcs', icon: 'waves-electricity', r: 1.5, turn: true, color: '#9fc8ff', tip: 'Electricity jumping between two ends: traps, machines. Size sets how far apart' },
    // (15 Dec 2026, Glinn: "Remove that as a draw effect and make a placeable effect from it") Live wires, placed: it was a painted glow (zap)
    { id: 'wire', label: 'Live wires', icon: 'bolt', r: 1, color: '#9fc8ff', tip: 'A loose cable or a broken machine: a small discharge now and then, its sparks lie on the floor a moment and glow away' },
    { id: 'vent', label: 'Vent', icon: 'cloud-up', r: 0.9, kinds: [['steam', 'Steam'], ['gas', 'Gas'], ['fire', 'Fire']], tip: 'Bursts every few seconds: a steam vent, a gas vent, a fire trap' },
    { id: 'falls', label: 'Falling water', icon: 'fountain', r: 1.1, tip: 'Where water lands: splash rings, spray and mist (the foot of a waterfall, a fountain, a dripping ceiling)' },
    // Second Builder (second-water-works): drawn by creatures.js. spin: which way it turns; swirl: the map's own water turns too
    { id: 'whirl', label: 'Whirlpool', icon: 'spiral', r: 1.5, kinds: [['whirlpool', 'Whirlpool'], ['maelstrom', 'Maelstrom']], kindsLabel: 'Kind', spin: true, tip: 'Foam spiralling into a dark middle; the map\'s own water turns with it' },
    { id: 'geyser', label: 'Geyser', icon: 'ripple-up', r: 1, tip: 'A pool that bubbles, builds up and erupts now and then (Speed: how often)' },
    // Second Builder (second-birds): fly: drawn on the fly layer, above the tree tops (creatures.js)
    { id: 'devil', label: 'Dust devil', icon: 'tornado', r: 0.8, fly: true, kinds: [['dust', 'Dust'], ['ash', 'Ash'], ['leaves', 'Leaves']], kindsLabel: 'Kind', noColor: true, tip: 'A little whirl of dust that comes now and then, wanders round its spot and leans with the wind. Calm air: rare' }, // (second-sun-sand-gears)
    { id: 'circling', label: 'Circling birds', icon: 'feather', r: 4.5, fly: true, kinds: [['vultures', 'Vultures'], ['eagle', 'Eagle'], ['gulls', 'Gulls'], ['crows', 'Crows']], kindsLabel: 'Kind', noColor: true, tip: 'Birds circling high over a spot. Size: the circle; Amount: how many' },
    // Second Builder (second-bats-insects): on the fly layer too
    { id: 'bats', label: 'Bat stream', icon: 'bat', r: 1.5, fly: true, turn: true, kinds: [['stream', 'Stream from here'], ['flutter', 'Flutter round a spot']], kindsLabel: 'Kind', noColor: true, tip: 'Now and then a ribbon of bats pours out the way it faces (a cave mouth at dusk). For bats in the air all the time: Bats' }, // (Beta 3.66: Bats themselves are painted now; this is the click effect it was, the stream first)
    { id: 'insects', label: 'Insects', icon: 'butterfly', r: 1.5, fly: true, kinds: [['butterflies', 'Butterflies'], ['bees', 'Bees'], ['dragonflies', 'Dragonflies'], ['moths', 'Moths'], ['flies', 'Flies']], kindsLabel: 'Kind', colorKinds: ['butterflies'], tip: 'Butterflies over a meadow, bees at the flowers, dragonflies over water, moths by a lamp, flies over carrion. Size: where they keep to' },
    // 4.9: sunlight through a window: the bright patch on the floor with the shadows of its bars, dust in the air above it
    { id: 'window', label: 'Window light', icon: 'sun-low', r: 1, turn: true, tip: 'Sunlight through a window falling on the floor: the shadows of its bars, dust in the beam. Pick the window\'s shape and its bars; it lights a dark map' },
    // (review 14 Dec 2026, Glinn: more kinds of daylight) placed with a click in Lights → Daylight; they brighten the map
    // itself (daylight.js). sun: one of them. Lens flare's kinds are its colour, Stained glass's its colours
    { id: 'flare', label: 'Lens flare', icon: 'sparkle', r: 1, sun: true, noColor: true, kinds: [['sun', 'Sun'], ['white', 'White'], ['cool', 'Cool'], ['violet', 'Violet']], kindsLabel: 'Colour', tip: 'A glint on its spot: sun on water or metal, a crystal, a lighthouse lamp' },
    { id: 'glass', label: 'Stained glass', icon: 'building-church', r: 1, turn: true, sun: true, noColor: true, kinds: [['cathedral', 'Cathedral'], ['wizard', 'Wizard tower'], ['autumn', 'Autumn']], kindsLabel: 'Colours', tip: 'A church or wizard-tower window thrown in colours on the floor' },
    { id: 'sunpatch', label: 'Sun patch', icon: 'sun-high', r: 1.5, sun: true, noColor: true, tip: 'A plain warm pool of sun: a hole in the roof, a clearing' },
  ];
  // Atmosphere you paint over an area
  // 4.9: the window light's shapes (w × h in effect sizes: across, and how far it reaches before it is stretched) and its bars
  const WINDOW_SHAPES = [
    { id: 'square', label: 'Square', w: 1.6, h: 1.6 },
    { id: 'tall', label: 'Tall', w: 1.2, h: 2.1 },
    { id: 'wide', label: 'Wide', w: 2.4, h: 1.3 },
    { id: 'arched', label: 'Arched', w: 1.3, h: 2.2 },
    { id: 'round', label: 'Round', w: 1.7, h: 1.7 },
    { id: 'gothic', label: 'Gothic', w: 1.3, h: 2.4 },
  ];
  const WINDOW_GRIDS = [
    { id: 'none', label: 'None', cols: 1, rows: 1 },
    { id: 'cross', label: 'Cross', cols: 2, rows: 2 },
    { id: '2x3', label: '2 × 3', cols: 2, rows: 3 },
    { id: '3x4', label: '3 × 4', cols: 3, rows: 4 },
    { id: 'small', label: 'Small panes', short: 'Small', cols: 4, rows: 6, thin: true },
    { id: 'diamond', label: 'Diamond panes', short: 'Diamond', diamond: true, thin: true },
  ];

  const REGIONS = [
    { id: 'water', label: 'Water', icon: 'ripple', tip: 'The map under it becomes the bed of moving water: a pond in the picture ripples, a floor becomes a pool' }, // (Beta 3.65: drawn by the engine (living.js) over a still map picture with a graphics card: `engine`; else the net of light fx.js draws)
    { id: 'current', label: 'River current', icon: 'wave-sine', tip: 'Flowing water: it runs the way you paint the stroke' },
    // Second Builder (second-water-works): drawn by creatures.js
    { id: 'rapids', label: 'Rapids', icon: 'wave-saw-tool', tip: 'Whitewater: paint it the way the river flows. Amount: how many rocks break it' },
    { id: 'bubbling', label: 'Bubbling pool', icon: 'bubble', kinds: [['mud', 'Mud'], ['bog', 'Bog'], ['spring', 'Hot spring'], ['tar', 'Tar']], kindsLabel: 'Kind', tip: 'Bubbles that swell and pop on the map\'s own mud or pool. Over 100 % Strength it brings its own colour' },
    // Second Builder (second-ground-life): painted creatures (creatures.js)
    { id: 'fish', label: 'Fish', icon: 'fish', kinds: [['small', 'Small fish'], ['koi', 'Koi'], ['trout', 'Trout (river)'], ['eels', 'Eels'], ['shadow', 'Big shadow']], kindsLabel: 'Kind', tip: 'Fish under the surface: paint them where the water is. No water of its own. Trout face against the way you paint' },
    { id: 'birdflight', label: 'Circling birds', icon: 'feather', noColor: true, kinds: [['vultures', 'Vultures'], ['eagle', 'Eagle'], ['gulls', 'Gulls'], ['crows', 'Crows']], kindsLabel: 'Kind', tip: 'Birds over what you paint, in loops and wide bends; a thin stroke: along it and back. Amount: how many' }, // C14 (Glinn): Circling birds → How they fly → Over an area
    { id: 'batflight', label: 'Bats', icon: 'bat', noColor: true, tip: 'Bats in the air over what you paint, in calm wide bends. Amount: how many' }, // (Beta 3.66, Glinn: bats over a larger area, less nervous. On the fly layer)
    { id: 'critters', label: 'Critters', icon: 'paw', kinds: [['rats', 'Rats'], ['mice', 'Mice'], ['roaches', 'Roaches'], ['spiders', 'Spiders'], ['lizards', 'Lizards']], kindsLabel: 'Kind', tip: 'A wide area: they scurry about in it. A thin stroke (a wall, a gutter): they run along it and vanish at its ends' },
    { id: 'crowd', label: 'Crowd', icon: 'users-group', kinds: [['walking', 'Walking'], ['ink', 'Ink']], kindsLabel: 'Look', noColor: true, tip: 'Dark silhouettes of people that come and go. They walk the way you paint' }, // (Crowd, 6 Dec 2026)
    { id: 'traffic', label: 'Traffic', icon: 'car', noColor: true, tip: 'Cars drive along what you paint, the way you paint it. A token on the road stops them' }, // (Traffic, 8 Dec 2026: traffic.js)
    { id: 'neon', label: 'Neon sign', icon: 'sign-right', kinds: [['steady', 'Steady'], ['faulty', 'Flickering']], kindsLabel: 'Look', tip: 'What you paint glows as a neon tube and lights the map around it. A Box makes a frame, a Round a ring, Text a sign of letters' }, // (6 Dec 2026, neon.js; 7 Dec: Text, neon-text.js)
    { id: 'surf', label: 'Surf', icon: 'beach', tip: 'Paint the sea: waves of foam roll in to the edge of what you painted' },
    { id: 'blood', label: 'Blood', icon: 'droplet', tip: 'Pools and splatter; a fresh stroke spreads out for a moment' },
    { id: 'acid', label: 'Acid', icon: 'flask', tip: 'A green pool that bubbles and fumes' },
    { id: 'darkness', get label() { return elName('r:darkness', 'Magical darkness'); }, icon: 'spiral', tip: 'Inky, slowly turning, almost opaque' },
    { id: 'mist', label: 'Mist', icon: 'cloud-fog' },
    { id: 'lava', label: 'Lava', icon: 'volcano', tip: 'Molten rock that glows; it lights a dark map' },
    // Beta 3.65: drawn by the engine only (living.js): they light up the map picture itself, so they have no colour of
    // their own and show nothing without a graphics card. live: the engine's name for it
    { id: 'ember', label: 'Ember glow', icon: 'flare', live: 'lava', noColor: true, tip: 'What is red-hot in the map picture glows, pulses and throws embers: for lava and fire that are painted in the map' },
    { id: 'shimmer', label: 'Shimmer', icon: 'sparkles', live: 'shimmer', noColor: true, tip: 'Bright spots in the map picture shine, each in its own rhythm: crystals, runes, glowing moss' },
    { id: 'pulse', label: 'Pulse', icon: 'activity-heartbeat', live: 'pulse', noColor: true, tip: 'Bright spots in the map picture shine and breathe together' },
    { id: 'ripple', label: 'Ripple', icon: 'target', live: 'ripple', noColor: true, tip: 'Bright spots in the map picture light up in rings that run outward from the middle of what you paint' },
    // (15 Dec 2026, Glinn: more of the kind of Ember glow) they react to what glows in the map picture as well; their
    // colour (Glow smoke, Wisps, Live wires, Void tendrils) is the map's setting on their card, Auto by default
    { id: 'gsmoke', label: 'Glow smoke', icon: 'cloud', live: 'gsmoke', noColor: true, tip: 'Pale smoke in the glow\'s colour rises off what glows in the map picture and drifts with the wind' },
    { id: 'wisps', label: 'Wisps', icon: 'bubble', live: 'wisps', noColor: true, tip: 'Small soft lights are born on what glows in the map picture, float a little way and fade' },
    { id: 'firelight', label: 'Firelight', icon: 'campfire', live: 'firelight', noColor: true, tip: 'Fires, torches and lit windows in the map picture throw a flickering warm light on the floor round them' },
    { id: 'flicker', label: 'Neon flicker', icon: 'bulb', live: 'flicker', noColor: true, tip: 'Signs and screens in the map picture stutter now and then, with a halo in their own colour' },
    { id: 'void', label: 'Void tendrils', icon: 'ripple', live: 'void', noColor: true, tip: 'Thin dark tendrils stir along what glows, reach out and pull back. Rarely an eye opens' },
    { id: 'wet', label: 'Wet floor', icon: 'droplet-half-2', live: 'wet', noColor: true, tip: 'Shallow water in the low places of the map picture, from damp to a mirror; the lights mirror in it' }, // (7 Dec 2026: Draw's Wet floor on a picture map)
    { id: 'drop', label: 'Drop', icon: 'arrow-bar-to-down', live: 'drop', noColor: true, tip: 'Paint where the ground falls away: walls go down from the roofs to a street far below' }, // (9 Dec 2026, Glinn: battlemaps very high up)
    { id: 'rise', label: 'Rise', icon: 'arrow-bar-to-up', live: 'rise', noColor: true, tip: 'Paint ground that stands up: a plateau, a crag or a hill, with its walls and its shadow' }, // (10 Dec 2026, Glinn: "a cliff upwards option … so we can make plateaus")
    { id: 'swamp', label: 'Swamp', icon: 'plant' },
    { id: 'dust', label: 'Dust', icon: 'grain' },
    // Beta 2
    { id: 'ice', label: 'Ice', icon: 'iceberg', tip: 'A frozen surface with cracks, a glint sliding over it' },
    { id: 'burning', label: 'Burning ground', icon: 'flame', tip: 'Flames across the area, embers, charred edges; it lights a dark map' },
    { id: 'web', label: 'Webs', icon: 'spider', tip: 'Strands strung across the area, swaying a little' },
    { id: 'glow', label: 'Glowing ground', icon: 'sparkles-2', get tip() { return elTip('r:glow', 'Soft light from below with slow motes, in any colour: hallowed, cursed, a fairy ring, glowing fungus'); } },
    { id: 'grass', label: 'Grass', icon: 'wheat', tip: 'Blades that wave in the map\'s wind, in the colour of the map under them or one you pick' }, // (Beta 3.58: living blades, as on Oldschool maps; the waves of light only without a graphics card)
    // Beta 3.1: the map itself moves where it is painted (tree tops, reeds, banners); no colour of its own
    // Beta 3.1: where it is painted the weather stays off (indoors, caves); not seen on the TV
    { id: 'roof', label: 'Roof', icon: 'umbrella', tip: 'Paint over houses and caves: rain, snow and the other weather stay off there. Not seen on the table', noColor: true, still: true },
    { id: 'sway', label: 'Sway', icon: 'wind', tip: 'Paint over tree tops, reeds or banners: the map itself sways there, the way you paint the stroke', noColor: true },
    // Second Builder (second-sun-sand-gears)
    { id: 'turn', label: 'Turning parts', icon: 'rotate-clockwise', kinds: [['steady', 'Steady'], ['windmill', 'Windmill'], ['ticking', 'Ticking']], kindsLabel: 'Kind', spin: true, noBrush: true, noColor: true, tip: 'Draw a Round over windmill sails, a wheel or a gear: the map turns there. A Box rolls it the way you drag (a conveyor, a mill race). Windmill follows the wind' },
    // (review 14 Dec 2026) Sun through leaves and God rays: painted in Lights → Daylight; they brighten the map itself
    // (daylight.js). An old area of the kind Rays draws as God rays
    { id: 'leafsun', label: 'Sun through leaves', icon: 'trees', sun: true, noColor: true, kinds: [['sunlight', 'Sunlight'], ['moonlight', 'Moonlight']], kindsLabel: 'Kind', tip: 'The shadow of branches swaying in the wind' }, // (14 Dec 2026, Glinn: the real shadow of a canopy, his approved mock-up 25c; daylight.js)
    { id: 'dapple', label: 'Dappled light', icon: 'leaf', sun: true, noColor: true, kinds: [['sunlight', 'Sunlight'], ['moonlight', 'Moonlight']], kindsLabel: 'Kind', tip: 'Soft spots of light, swaying gently' }, // (14 Dec 2026, Glinn: these spots stay as a kind of their own, "Dappled light"; Sun through leaves is to be the real shadow of leaves)
    { id: 'godrays', label: 'God rays', icon: 'sunrise', sun: true, noColor: true, turn: true, tip: 'Wide soft beams over a big area: a clearing, a hall with a broken roof' },
    { id: 'drift', label: 'Drifting sand', icon: 'wind', kinds: [['sand', 'Sand'], ['snow', 'Snow'], ['ash', 'Ash']], kindsLabel: 'Kind', tip: 'Low streamers sliding over dunes the way the wind blows (the way you paint when the air is calm), puffs off the crests' },
    { id: 'oil', label: 'Oil', icon: 'droplet-half-2', tip: 'A dark slick with a rainbow sheen. Its card can set it alight' },
  ];
  // Weather covers the whole table, above the fog
  // Weather layers. dir: where things move to, in degrees on the table (0 = right, 90 = towards the bottom edge).
  const WEATHER_TYPES = [
    { id: 'rain', label: 'Rain', icon: 'cloud-rain', dir: 100, color: '#b9cdeb' },
    { id: 'splash', label: 'Splashes', icon: 'ripple', dir: 90, color: '#d5e4f7', still: true },
    { id: 'hail', label: 'Hail', icon: 'grain', dir: 95, color: '#f2f6ff' },
    { id: 'snow', label: 'Snow', icon: 'snowflake', dir: 95, color: '#ffffff' },
    { id: 'clouds', label: 'Cloud shadows', icon: 'cloud', dir: 15, color: '#000000' },
    { id: 'fog', label: 'Fog banks', icon: 'mist', dir: 10, color: '#cfd6dc' },
    { id: 'lightning', label: 'Lightning', icon: 'bolt', dir: 0, color: '#e6eeff', still: true },
    { id: 'sand', label: 'Sandstorm', icon: 'wind', dir: 0, color: '#d9b77a' },
    { id: 'ash', label: 'Ash', icon: 'flame', dir: 95, color: '#a9a39b' },
    { id: 'embers', label: 'Embers', icon: 'sparkles', dir: 270, color: '#ff8f2e' },
    { id: 'leaves', label: 'Leaves', icon: 'leaf', dir: 20, color: null },
    { id: 'petals', label: 'Petals', icon: 'flower', dir: 25, color: null },
    { id: 'fireflies', label: 'Fireflies', icon: 'bulb', dir: 0, color: '#d6ff7a', still: true },
    { id: 'spores', label: 'Spores', icon: 'plant', dir: 300, color: '#dcf2c8' },
    // Beta 2
    { id: 'caustics', label: 'Underwater light', icon: 'ripple-down', dir: 30, color: '#bfefff', nogust: true },
    { id: 'bubbles', label: 'Bubbles', icon: 'bubble', dir: 270, color: '#e6f8ff', still: true },
    { id: 'wind', label: 'Wind streaks', icon: 'wind', dir: 10, color: '#ffffff' },
    { id: 'haze', label: 'Heat shimmer', icon: 'haze', dir: 270, color: '#ffd9a0', nogust: true },
    // Second Builder (second-birds): sky: drawn on the fly layer (creatures.js), not under Indoors; a flock now and then
    { id: 'birds', label: 'Birds', icon: 'feather', dir: 200, color: null, sky: true, nogust: true, noColor: true, kinds: [['small', 'Small birds'], ['crows', 'Crows'], ['gulls', 'Gulls'], ['doves', 'Doves'], ['geese', 'Geese'], ['bats', 'Bat flock']] }, // (YF16: Wind streaks, Bat flock: Wind and Bats each named two things)
    // Second Builder (second-sun-sand-gears): drawn on the fly layer (creatures.js); rolls with the map's wind, none in calm air
    { id: 'tumble', label: 'Tumbleweeds', icon: 'circle-dotted', dir: 0, color: null, sky: true, nogust: true, noColor: true },
    // 8 Dec 2026: Neon fog, the lights of the map in thick air: haze, a faint streak below, lens flares (neon.js fog;
    // drawn on the map, scene-view.js drawWet). It was Wet ground (6 Dec), which mirrored the lights in the street: that
    // is Draw's Wet floor alone now
    { id: 'neon', label: 'Neon haze', icon: 'mist', dir: 90, color: null, still: true, nogust: true, noColor: true },
  ];
  // Ready-made mixes (the GM can save their own)
  const WEATHER = [
    { id: 'none', label: 'None', icon: 'circle-off', layers: [] },
    { id: 'rain', label: 'Rain', icon: 'cloud-rain', layers: [{ type: 'rain' }, { type: 'splash', amount: 0.6 }] },
    { id: 'storm', label: 'Thunderstorm', icon: 'cloud-storm', layers: [{ type: 'rain', amount: 1.7, opacity: 1, speed: 1.3, gust: 0.6 }, { type: 'splash', amount: 1.2 }, { type: 'clouds', opacity: 0.85 }, { type: 'lightning' }] }, // (7 Dec 2026: Rain starts at 50 % opacity (mapstate.js WEATHER_OPACITY); a storm keeps its full rain)
    { id: 'snow', label: 'Snow', icon: 'snowflake', layers: [{ type: 'snow' }] },
    { id: 'blizzard', label: 'Blizzard', icon: 'tornado', layers: [{ type: 'snow', amount: 2.2, speed: 2.2, gust: 0.8, dir: 25 }, { type: 'fog', amount: 0.9, opacity: 0.7, speed: 2, dir: 25 }, { type: 'clouds', amount: 0.6, opacity: 0.6 }] },
    { id: 'fog', label: 'Foggy morning', icon: 'mist', layers: [{ type: 'fog', amount: 1.3 }, { type: 'clouds', amount: 0.4, opacity: 0.5 }] },
    { id: 'sand', label: 'Sandstorm', icon: 'wind', layers: [{ type: 'sand', amount: 1.6, gust: 0.7 }, { type: 'fog', amount: 0.9, opacity: 0.55, color: '#c9a46a', speed: 3, dir: 0 }] },
    { id: 'volcanic', label: 'Volcanic ash', icon: 'flame', layers: [{ type: 'ash', amount: 1.3 }, { type: 'embers', amount: 0.8 }, { type: 'clouds', amount: 0.8, color: '#2a1408' }] },
    { id: 'autumn', label: 'Autumn', icon: 'leaf', layers: [{ type: 'leaves' }, { type: 'clouds', amount: 0.5, opacity: 0.6 }] },
    { id: 'blossoms', label: 'Blossoms', icon: 'flower', layers: [{ type: 'petals' }, { type: 'spores', amount: 0.6 }] },
    { id: 'night', label: 'Fireflies', icon: 'bulb', layers: [{ type: 'fireflies' }, { type: 'fog', amount: 0.5, opacity: 0.5 }] },
    // Beta 2
    { id: 'underwater', label: 'Underwater', icon: 'scuba-mask', layers: [{ type: 'caustics' }, { type: 'bubbles', amount: 0.7 }, { type: 'fog', amount: 0.8, opacity: 0.45, color: '#1d5f8a', speed: 0.5 }, { type: 'spores', amount: 0.5, color: '#cfeee8' }] },
    { id: 'heat', label: 'Desert heat', icon: 'haze', layers: [{ type: 'haze' }, { type: 'wind', amount: 0.5, color: '#f3dcae' }] },
    { id: 'gale', label: 'Gale', icon: 'wind', layers: [{ type: 'wind', amount: 1.6, speed: 1.4, gust: 0.7 }, { type: 'leaves', amount: 0.5, speed: 1.6 }, { type: 'clouds', amount: 0.5, opacity: 0.5, speed: 2 }] },
    { id: 'neonfog', label: 'Neon fog', icon: 'mist', layers: [{ type: 'fog', amount: 0.6, opacity: 0.4 }, { type: 'neon' }] }, // (8 Dec 2026; it was Neon rain, with rain and a wet street)
  ];
  const LIGHTS = [
    { id: 'candle', label: 'Candle', bright: 5, dim: 10, color: '#ffc36e' },
    { id: 'torch', label: 'Torch', bright: 20, dim: 40, color: '#ffb45a' },
    { id: 'lantern', label: 'Lantern', bright: 30, dim: 60, color: '#ffd28a' },
    { id: 'light', label: 'Light cantrip', bright: 20, dim: 40, color: '#fff6e0' },
    { id: 'moon', label: 'Moonlight', bright: 30, dim: 60, color: '#b8c8ff' },
    // Beta 2: a cone of light (5e: 60 ft bright, 60 more dim), turned with the slider or Ctrl + wheel; carried, it faces the way the token does
    { id: 'bullseye', label: 'Bullseye lantern', bright: 60, dim: 120, color: '#ffd28a', cone: 53 },
    // 5 Dec 2026: the lights of Cyberpunk RED (rules-cpred.js light.plain, light.carry): the same feet as its carried
    // lights, in our own round metres there (2 m a square: 5 ft is 2 m)
    { id: 'phone', label: 'Phone', bright: 5, dim: 10, color: '#cfe4ff' },
    { id: 'headlamp', label: 'Headlamp', bright: 15, dim: 30, color: '#f2f6ff' },
    { id: 'flashlight', label: 'Flashlight', bright: 25, dim: 50, color: '#fff6e4' },
    { id: 'worklight', label: 'Work light', bright: 50, dim: 100, color: '#fff1c4' },
    { id: 'headlights', label: 'Headlights', bright: 75, dim: 150, color: '#eef4ff' },
    // a light without a token that the GM drags along with the group (also movable with the select tool)
    { id: 'party', label: 'Party light', bright: 30, dim: 60, color: '#ffcf8a' },
  ];
  // colour choices for effects and spells (null = the effect's own colours)
  const COLORS = [
    { id: null, label: 'Own colours', hex: null },
    { id: 'fire', label: 'Fire', hex: '#ff8a2a' },
    { id: 'hellfire', label: 'Hellfire green', hex: '#5cff74' },
    { id: 'arcane', label: 'Arcane blue', hex: '#5f9dff' },
    { id: 'shadow', label: 'Shadow purple', hex: '#9b5cff' },
    { id: 'blood', label: 'Blood red', hex: '#ff3344' },
    { id: 'frost', label: 'Frost', hex: '#bfe8ff' },
    { id: 'gold', label: 'Holy gold', hex: '#ffd45c' },
    { id: 'ghost', label: 'Ghost white', hex: '#eef4ff' },
  ];
  // colour of the darkness itself
  const TINTS = [
    { id: 'black', label: 'Black', hex: '#03040a' },
    { id: 'night', label: 'Night blue', hex: '#0a1634' },
    { id: 'underdark', label: 'Underdark', hex: '#1b0a2a' },
    { id: 'swamp', label: 'Murky green', hex: '#07160d' },
    { id: 'dawn', label: 'Dawn violet', hex: '#3a1d48' }, // (YE31: Dawn's and Dusk's own colours, so after either one a swatch is lit)
    { id: 'dusk', label: 'Dusk amber', hex: '#5c2c08' },
    // (review 14 Dec 2026, second walkthrough, Glinn: "add two or three more colors so the whole line is set": nine and
    // Any colour fill Map light's row; each as dark as Dawn violet or darker, so a lit area still stands out)
    { id: 'blood', label: 'Blood red', hex: '#3a0a0c' },
    { id: 'deep', label: 'Deep sea', hex: '#04222c' },
    { id: 'ash', label: 'Ash grey', hex: '#1e1f24' },
  ];

  // (review 14 Dec 2026, second walkthrough, Glinn: "I want it just to be a default that it just comes in over two
  // seconds") new weather and a change of the map's light come in over these seconds; there is no setting any more
  const CHANGE_S = 2;
  // the light of a whole scene (it comes in over CHANGE_S)
  const MOODS = [
    { id: 'day', label: 'Day', icon: 'sun', darkness: 0, tint: '#03040a', tip: 'Full daylight' },
    { id: 'dawn', label: 'Dawn', icon: 'sunrise', darkness: 0.32, tint: '#3a1d48', tip: 'A cool, violet morning light' },
    { id: 'dusk', label: 'Dusk', icon: 'sunset', darkness: 0.45, tint: '#5c2c08', tip: 'Warm, fading evening light' },
    { id: 'night', label: 'Night', icon: 'moon', darkness: 0.74, tint: '#0a1634', tip: 'Moonlit night: lights and torches stand out' },
    { id: 'cave', label: 'Cave', icon: 'mountain', darkness: 0.92, tint: '#03040a', tip: 'Underground: only what is lit can be seen' },
  ];

  // How far a weather layer's wind has carried things by t (seconds after TBASE, the windows' animation time), per
  // unit of a particle's own speed: x, y along the wind and s, the distance. When the speed or the direction changes,
  // the map keeps an anchor (anc: { at (ms), x, y, s } where it was at that moment) and travel goes on from there,
  // so nothing jumps. Shared with the main process (mapstate.js), which sets the anchors.
  const TBASE = 1.7e9;
  const SPEED_MAX = 10;
  function wxTravel(L, t) {
    const def = WEATHER_TYPES.find((x) => x.id === L.type) || {};
    const sp = Math.min(SPEED_MAX, Math.max(0.05, Number(L.speed ?? 1) || 1));
    const a = ((L.dir ?? def.dir ?? 90) * Math.PI) / 180;
    const A = L.anc && Number.isFinite(L.anc.at) ? L.anc : null;
    const dt = A ? t - (A.at / 1000 - TBASE) : t;
    return { x: (A ? A.x : 0) + Math.cos(a) * sp * dt, y: (A ? A.y : 0) + Math.sin(a) * sp * dt, s: (A ? A.s : 0) + sp * dt };
  }

  // M2 (open point): an effect's own clock: the time times its Speed, without a jump when Speed changes. The map keeps
  // an anchor (panc: { at (ms), p: its clock at that moment }) and the clock runs on from there at the new Speed.
  // (Time times a Speed that moves jumps by millions of seconds with each step of the slider: animation rule 1.)
  function phaseT(o, t) {
    const sp = Number(o && o.speed != null ? o.speed : 1); const v = Number.isFinite(sp) ? sp : 1;
    const A = o && o.panc && Number.isFinite(o.panc.at) && Number.isFinite(o.panc.p) ? o.panc : null;
    return A ? A.p + v * (t - (A.at / 1000 - TBASE)) : v * t;
  }
  // the anchor to keep when o's Speed changes now (main process: mapstate.js)
  const phaseAnchor = (o, nowMs) => ({ at: Math.round(nowMs), p: phaseT(o, Math.round(nowMs) / 1000 - TBASE) });

  // Crowd (6 Dec 2026, Glinn): his settings are a crowd's 1× now. Per look, what Size of the people, Strength, Amount
  // and Speed at 1× stand for (crowd.js multiplies by them), and the defaults of its own settings. A crowd painted
  // since carries cv: CROWD.ver; an older one is rewritten once when its map opens (mapstate.js crowdUpgrade), so it
  // looks as it did. (dens stays a power of two: the number of people comes out exactly as before.)
  const CROWD = {
    ver: 2,
    base: { walking: { size: 1.2, I: 0.6, dens: 2, speed: 0.65 }, ink: { size: 1.2, I: 1, dens: 2, speed: 1.3 } },
    fps: 30, shade: 0.4, hop: 1, fade: 2.5, murmur: 1,
    old: { fps: 12, hop: 4, fade: 1.8 }, // (what a crowd from before drew with when they were not set)
  };
  const crowdBase = (f) => CROWD.base[f && f.variant === 'ink' ? 'ink' : 'walking'];

  // Beta 3.54: what counts as a light. A light is one effect: a light of the app with its holder (an emitter with
  // .holder), a flame that gives light (Torch, Campfire, Candles), or just light (kind 'light', which a token can carry).
  // lit: false = put out (its holder still shows); hidden = not on the TV. Other emitters (a glow, a light shaft) are not.
  const FLAMES = EMITTERS.filter((d) => d.light);
  const isLight = (f) => !!f && (f.kind === 'light' || (f.kind === 'emitter' && (!!f.holder || FLAMES.some((d) => d.id === f.preset))));
  const givesLight = (f) => !!f && (f.kind === 'light' || (f.kind === 'emitter' && f.bright > 0)) && f.lit !== false;

  // Beta 3.60 (Glinn): Effects → Elements: what sits on the map, sorted by what it is and never by how it is put down
  // (the effect knows: an emitter is clicked, a region is dragged or painted). Each stands in one family; the order
  // here is the order of the tiles. Roof is not among them: it is Scene → Indoors.
  const FAMILIES = [ // (8 Dec 2026, Glinn: All · Elements · Nature · Life · Magic; were Water, Fire, Nature, Animals, Magic, Battle)
    { id: 'elements', label: 'Elements', color: '#5aa9e6' }, // water, fire, acid, oil, blood
    { id: 'nature', label: 'Nature', color: '#7dc46a' },
    { id: 'life', label: 'Life', color: '#d9a35a' }, // all that lives and moves: animals, people, cars
    { id: 'magic', get label() { return cur().elements.families.magic || 'Magic'; }, color: '#b07cff' },
  ];
  const ELEMENTS = [
    ['region', 'drop', 'nature'], // (9 Dec 2026: Drop, where the ground falls away; YF14: first, they were below the fold)
    ['region', 'rise', 'nature'], // (10 Dec 2026: Rise, ground that stands up)
    ['region', 'water', 'elements'], ['region', 'wet', 'elements'], ['region', 'current', 'elements'], ['region', 'surf', 'elements'], ['region', 'swamp', 'elements'], ['region', 'ice', 'elements'], ['emitter', 'falls', 'elements'], ['region', 'rapids', 'elements'], ['emitter', 'whirl', 'elements'], ['region', 'bubbling', 'elements'], ['emitter', 'geyser', 'elements'], // (second-water-works; 7 Dec 2026: Wet floor beside Water)
    ['region', 'lava', 'elements'], ['region', 'ember', 'elements'], ['region', 'firelight', 'elements'], ['region', 'burning', 'elements'], ['emitter', 'vent', 'elements'], ['emitter', 'smoke', 'elements'], ['emitter', 'steam', 'elements'],
    ['region', 'acid', 'elements'], ['region', 'oil', 'elements'], ['region', 'blood', 'elements'], ['emitter', 'wire', 'elements'], // (8 Dec 2026: were Battle)
    ['region', 'mist', 'nature'], ['region', 'dust', 'nature'], ['region', 'grass', 'nature'], ['region', 'sway', 'nature'], ['region', 'turn', 'nature'], ['region', 'drift', 'nature'], ['emitter', 'devil', 'nature'], // (Beta 3.63, Glinn: Sun through leaves ('dapple') has no tile here: as white laid over the map it read as mist. Review 14 Dec 2026: it is in Lights → Daylight, brightening the map itself, daylight.js)
    // (second-sun-sand-gears: Turning parts after Sway; Sun through leaves, Drifting sand, Dust devil)
    ['region', 'fish', 'life'], // (second-ground-life)
    ['emitter', 'circling', 'life'], // (second-birds)
    ['region', 'batflight', 'life'], ['emitter', 'bats', 'life'], ['region', 'critters', 'life'], ['region', 'crowd', 'life'], ['region', 'traffic', 'life'], ['emitter', 'insects', 'life'], // (second-bats-insects; second-ground-life: Critters)
    ['emitter', 'fireflies', 'life'], ['region', 'web', 'life'], // (8 Dec 2026: Fireflies were Nature, Webs Battle)
    ['region', 'glow', 'magic'], ['region', 'neon', 'magic'], ['region', 'darkness', 'magic'], ['emitter', 'glow', 'magic'], ['emitter', 'sparkles', 'magic'], ['emitter', 'runes', 'magic'], ['emitter', 'portal', 'magic'], ['emitter', 'arcs', 'magic'], ['region', 'shimmer', 'magic'], ['region', 'pulse', 'magic'], ['region', 'ripple', 'magic'], ['region', 'gsmoke', 'magic'], ['region', 'wisps', 'magic'], ['region', 'flicker', 'magic'], ['region', 'void', 'magic'], // (Beta 3.65: the map's own light, drawn by the engine)
  ].map(([kind, id, family]) => { const d = (kind === 'region' ? REGIONS : EMITTERS).find((x) => x.id === id); return { key: `${kind === 'region' ? 'r' : 'e'}:${id}`, kind, id, family, get label() { return d.label; }, icon: d.icon, get tip() { return d.tip || null; }, live: d.live || null }; });
  // I8: a spell look's built-in sound (made anew as .wav; Lightning and Arcane keep their old .ogg, Glinn)
  const SPELL_OGG = new Set(['lightning', 'arcane']);
  const SPELL_FILE = { frag: 'moment-explosion.wav', flashbang: 'thunder.wav', smoke: 'moment-gas.wav', emp: 'lightning.ogg' }; // (6 Dec 2026: the grenades borrow sounds the app has)
  // (7 Dec 2026, Glinn: "For now make them by code") the other eleven have a sound each, made by scripts/make-area-sfx.js: area-<look>.wav
  for (const k of ['autofire', 'suppress', 'shotgun', 'flamer', 'burnground', 'incendiary', 'charge', 'teargas', 'poisongas', 'acidspill', 'sonicblast']) SPELL_FILE[k] = `area-${k}.wav`;
  const spellSound = (skin) => { const k = lookOf(skin); return SPELL_FILE[k] ? `sfx/${SPELL_FILE[k]}` : `sfx/${k}.${SPELL_OGG.has(k) ? 'ogg' : 'wav'}`; }; // (a Remaster name sounds as its look)
  // (6 Dec 2026, Glinn: "Bang - pfssss") every grenade lands with a bang first; its own sound follows `after` ms later.
  // grenade-bang.wav is the first 0.8 s of moment-explosion.wav, faded out. When the look's own sound already is the
  // explosion (the Frag), that is the bang: nothing plays it twice.
  const BANG_AFTER = { frag: 120, flashbang: 120, smoke: 350, emp: 120 };
  const spellBang = (skin, url) => { const k = lookOf(skin); if (BANG_AFTER[k] == null) return null; return /(^|\/)moment-explosion\.wav$/.test(String(url || spellSound(k))) ? null : { url: 'sfx/grenade-bang.wav', after: BANG_AFTER[k] }; };
  return { CHANGE_S, spellSound, spellBang, SKINS, lookOf, skinsFor, looksFor, SPELLS, SPELLS_2024, SPELLS_PF2, spellsFor, rankLabel, levelLabel, RULES, rulesOf, setRules, current: cur, areaWord, CARRIES, carryOf, DARK_FAR, condsFor, condValued, condBuff, condSelf, condParts, COND_MAX, SHAPES, EMITTERS, FLAMES, isLight, givesLight, WINDOW_SHAPES, WINDOW_GRIDS, REGIONS, WEATHER, WEATHER_TYPES, LIGHTS, COLORS, TINTS, MOODS, TBASE, SPEED_MAX, wxTravel, phaseT, phaseAnchor, CROWD, crowdBase, FAMILIES, ELEMENTS };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FXDATA;
