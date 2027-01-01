// Characters (Beta 4.2): a card for each player character, filled in once on the campaign page, GM only.
//   card     who plays it, portrait, Talk sprite, map token (and its fight picture), colour, AC, max HP, passive Perception,
//            Insight, Investigation, darkvision and other senses, languages, notes (Characters.openEditor)
//   panel    Toolbox → Characters (Shift + I): the party at a glance, live from the turn order: HP, conditions;
//            inspiration, exhaustion, death saves; a passive check (DC 15: who notices it)
//   elsewhere the turn order (AC, HP; the character's token joins its line), the player screen and
//            the Stream Deck (portrait, colour), Talk (the party's sprites first), the Party tool (darkvision)
// main.js keeps them (meta.characters, charSet); S().chars is what the GM screen sees.
'use strict';

const Characters = (() => {
  const { h, iconEl, toast, dialog } = UI;
  const ts = window.ts;
  const PASSIVES = [['pp', 'Perception'], ['ins', 'Insight'], ['inv', 'Investigation']];
  const set = (name, patch, live = false) => ts.cmd('char.set', { name, patch, live });
  const dash = (v) => (v == null || v === '' ? '–' : String(v));
  const initialOf = (n) => (String(n || '?').trim()[0] || '?').toUpperCase();
  const face = (c, cls) => (c.face ? h('img', { class: cls, src: c.face, alt: '', draggable: false }) : h('div', { class: `${cls} ch-initial`, style: c.color ? `--cc:${c.color}` : '' }, initialOf(c.name)));

  // ---------------------------------------------------------------- a picture from the library
  // YD8: the same browser as Tokens → All tokens: folders (one per category first), search, Starred and Recent, a count
  const CAT_NAME = { party: 'Party', portraits: 'Portraits', tokens: 'Tokens', maps: 'Maps', handouts: 'Handouts', assets: 'Assets', tiles: 'Tiles' };
  async function pickImage(title, cats, o = {}) { // (o.video: moving maps too; o.cls: the window's own look)
    const all = ((await ts.library()) || []).filter((x) => cats.includes(x.cat) && (x.kind === 'image' || (o.video && x.kind === 'video')))
      .sort((a, b) => (a.cat === b.cat ? a.name.localeCompare(b.name) : cats.indexOf(a.cat) - cats.indexOf(b.cat)));
    return new Promise((resolve) => {
      let done = false;
      const take = (x) => { done = true; d.close(); resolve(x.path); };
      const list = PickList.build({
        bind: (fn) => fn(), round: cats[0] === 'party' && cats.includes('tokens') && !cats.includes('portraits'),
        items: () => all,
        pathOf: (it) => (cats.length > 1 ? [CAT_NAME[it.cat] || it.cat, ...PickList.pathOf(it)] : PickList.pathOf(it)),
        shortName: PickList.shortName, rootLabel: 'All', memKey: `charpic-${cats.join('-')}`,
        shelves: [{ id: 'fav', label: 'Starred', icon: 'star', has: (it) => !!it.fav }, { id: 'recent', label: 'Recent', icon: 'clock', has: (it) => it.recent >= 0 }],
        pick: take,
        empty: `Nothing in the library yet (${cats.map((c) => CAT_NAME[c] || c).join(', ')})`,
      });
      // 4.2.1: a picture from anywhere on this PC: it is copied into the library (Portraits or Tokens) and taken
      const fromPc = h('button', { class: 'btn', onclick: async () => {
        const r = await ts.library('import', { cat: cats[0] });
        if (!r || !r.ok || !r.items || !r.items.length) { if (r && r.error) toast(r.error, { kind: 'error' }); return; }
        done = true; d.close(); resolve(r.items[0].path);
        toast(`${r.items[0].name} is in your library now${r.copied ? ' (copied)' : ''}`, { ms: 2400 });
      } }, iconEl('folder'), 'From this PC …');
      const top = list.querySelector('.pl-top'); if (top) top.append(fromPc); // (beside the search, where it was)
      const d = dialog(title, h('div', { class: 'stack ch-pick' }, list), { wide: true, onClose: () => { if (!done) resolve(null); } });
      d.el.classList.add('ch-pick-dlg'); if (o.cls) d.el.classList.add(o.cls);
      const q = list.querySelector('input[type="search"]'); if (q) q.focus();
    });
  }

  // 4.7: the party's pictures that are still in Portraits or Tokens: one click moves them into the Party folder
  function gatherNote(S, after) {
    const n = (S() && S().partyLoose) || 0;
    if (!n) return null;
    return h('div', { class: 'ch-gather' }, iconEl('users-group'), h('span', { class: 'grow' }, `${n} of the party's pictures ${n === 1 ? 'is' : 'are'} not in the Party folder yet`),
      h('button', { class: 'btn small', 'data-tip': 'Moves them into the library\'s Party folder', onclick: async (e) => {
        e.currentTarget.disabled = true;
        const r = await ts.cmd('party.gather');
        if (r && r.ok) toast(`${r.moved} picture${r.moved === 1 ? '' : 's'} moved into Party${r.failed ? ` (${r.failed} could not be moved)` : ''}`, { ms: 3000 });
        else toast((r && r.error) || 'That did not work.', { kind: 'error' });
        if (after) setTimeout(after, 250);
      } }, iconEl('folder'), 'Move them into Party'));
  }

  // ---------------------------------------------------------------- the card (campaign page → Players)
  function openEditor(o) {
    const S = () => o.state();
    const chars = () => S().chars || [];
    let name = o.name || (chars()[0] && chars()[0].name);
    if (!name) { toast('Add a player first (home screen → Players)'); return null; }
    const body = h('div', { class: 'ch-ed' });
    const d = dialog('Character card', body, { wide: true });
    d.el.classList.add('ch-dlg');
    const cur = () => chars().find((c) => c.name === name) || { name };
    const K = () => cur().card || {}; // (5 Dec 2026: the card's fields under the campaign's ruleset, from main.js cardRules: SP for AC, a MOVE stat, no passives … under Cyberpunk RED)
    const field = (label, input, hint, tip) => h('label', { class: 'ch-f' }, h('span', tip ? { 'data-tip': tip } : {}, label), input, hint ? h('small', {}, hint) : null); // (YD33: under a field only its unit; the rest is the label's tip)
    const num = (key, value, min, max, ph = '') => {
      const i = h('input', { type: 'number', min, max, value: value ?? '', placeholder: ph, 'aria-label': key });
      i.addEventListener('change', () => set(name, { [key]: i.value === '' ? null : Number(i.value) }));
      return i;
    };
    // (5 Dec 2026: under Cyberpunk RED the card speaks metres; the engine keeps feet, a square 5 ft there and 2 m here, so
    // m = ft / 5 × 2 and a metre typed is 2.5 ft; the darkvision there is one switch, "Sees in the dark", FXDATA.DARK_FAR)
    const metres = () => K().unit === 'm';
    const unitShort = () => (metres() ? 'm' : 'ft'); // (YD33)
    const mOf = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? v : Math.round(Number(v) / 2.5));
    const dist = (key, value, min, max, ph = '') => {
      if (!metres()) return num(key, value, min, max, ph);
      const i = h('input', { type: 'number', min: mOf(min), max: mOf(max), value: mOf(value) ?? '', placeholder: mOf(ph), 'aria-label': key });
      i.addEventListener('change', () => set(name, { [key]: i.value === '' ? null : Math.round(Number(i.value) * 2.5) }));
      return i;
    };
    const sw = (key, on, value) => { // one switch: on keeps value, off nothing
      const i = h('input', { type: 'checkbox', role: 'switch', 'aria-label': key }); i.checked = !!on;
      i.addEventListener('change', () => set(name, { [key]: i.checked ? value : null }));
      return h('span', { class: 'ctl-toggle ch-sw' }, i, h('span', { class: 'switch' }));
    };
    const text = (key, value, ph, max) => {
      const i = h('input', { type: 'text', value: value || '', placeholder: ph, maxLength: max, spellcheck: 'false', 'aria-label': key });
      i.addEventListener('change', () => set(name, { [key]: i.value }));
      return i;
    };
    const carrySel = (c) => { // (YD20)
      const L = FXDATA.rulesOf(S().settings && S().settings.rules).light.carry;
      const cur0 = c.carry || 'none';
      const opts = [...L.map((x) => [x.id, x.id === 'none' ? 'No light' : x.label]), ['custom', 'Own light']];
      if (!opts.some(([v]) => v === cur0)) opts.push([cur0, (FXDATA.carryOf(cur0) || {}).label || cur0]); // (one of another ruleset keeps its name)
      const s = UI.pick({ 'aria-label': 'Carries', class: 'ch-carry' }, ...opts.map(([v, l]) => h('option', { value: v }, l))); // (YS10: the app's own list)
      s.value = cur0;
      s.addEventListener('change', async () => { await set(name, { carry: s.value }); setTimeout(draw, 150); });
      return s;
    };
    async function choosePic(key, label, cats) {
      const p = await pickImage(`${label} for ${name}`, cats);
      if (p) { await set(name, { [key]: p }); setTimeout(draw, 150); }
    }
    // (YT21.2) a picture taken off the card: a toast with Undo puts it back
    async function removePic(key, label) {
      const v = cur()[key];
      await set(name, { [key]: null }); setTimeout(draw, 150);
      if (v && v.path) toast(`${label} removed`, { undo: async () => { await set(name, { [key]: v.path }); setTimeout(draw, 150); } });
    }
    // YU5: a slot filled from another one's picture says so
    const sameAs = (c, key) => { const src = c.same && c.same[key]; return src ? `Same as ${src === 'portrait' ? 'Portrait' : src === 'sprite' ? 'Cut-out' : 'Map token'}` : ''; };
    function picSlot(key, label, cats, hint) {
      const c = cur(); const v = c[key];
      return h('div', { class: 'ch-pic' },
        h('div', { class: `ch-pic-img ${key}` }, v ? h('img', { src: v.url, alt: '' }) : iconEl(key === 'token' ? 'circle-dashed' : 'user')),
        h('div', { class: 'ch-pic-txt' }, h('b', { 'data-tip': hint }, label), v ? h('small', {}, sameAs(c, key) || v.path.split(/[\\/]/).pop()) : null, // (YD33: what it is for, a tip)
          h('div', { class: 'ctl-row' }, h('button', { class: 'btn small', onclick: () => choosePic(key, label, cats) }, iconEl('photo'), 'Choose …'),
            v ? h('button', { class: 'btn small ghost', 'aria-label': `Take the ${label} away`, 'data-tip': `Take the ${label} away`, onclick: async () => { // (YS23.4: it says what it clears, and Undo brings it back)
              const was = v.path; await set(name, { [key]: null }); setTimeout(draw, 150);
              UI.toast(`${label} taken away`, { undo: async () => { await set(name, { [key]: was }); setTimeout(draw, 150); return { what: label }; } });
            } }, iconEl('x')) : null)));
    }
    // (11 Dec 2026, Glinn: "a second token option in the character card", menu A) the Map token's two looks side by side:
    // Normal, and Fight, which the screens show while the fight runs (main.js tokLooks). A click on one chooses it
    function tokSlot() {
      const c = cur();
      const look = (key, label, tip) => {
        const v = c[key];
        return h('figure', { class: `ch-look ${key}` },
          h('button', { class: `ch-look-pic ${v ? '' : 'empty'}`, 'data-tip': tip, 'aria-label': `${label}: choose a picture`, onclick: () => choosePic(key, key === 'fight' ? 'Fight token' : 'Map token', ['party', 'tokens']) },
            v ? h('img', { src: v.url, alt: '' }) : iconEl(key === 'fight' ? 'plus' : 'circle-dashed')),
          // (Glinn, 14 Dec 2026: "add the option to set the tokens inside the character card … where we have the normal token and the fighting token") each picture's own middle and ring, the same pop-up as in the Library
          v && typeof TokenRing === 'object' ? h('button', { class: 'ch-look-ring', 'data-tip': 'Middle and ring', 'aria-label': `${label}: middle and ring`, onclick: () => TokenRing.open({ path: v.path, url: v.url, kind: /\.(webm|mp4|m4v|mov|ogv)$/i.test(v.path) ? 'video' : 'image', name: label }) }, iconEl('circle-dashed')) : null,
          v ? h('button', { class: 'ch-look-x', 'data-tip': 'Remove', 'aria-label': `Remove the ${label.toLowerCase()} picture`, onclick: () => removePic(key, key === 'fight' ? 'Fight token' : 'Map token') }, iconEl('x')) : null,
          h('figcaption', {}, label));
      };
      return h('div', { class: 'ch-pic ch-pic-tok' },
        h('div', { class: 'ch-looks' }, look('token', 'Normal', c.token ? sameAs(c, 'token') || c.token.path.split(/[\\/]/).pop() : 'Choose the map token'), look('fight', 'Fight', c.fight ? `${c.fight.path.split(/[\\/]/).pop()}: from Start fight to its end` : 'A picture for the fight: from Start fight to its end')),
        h('div', { class: 'ch-pic-txt' }, h('b', { 'data-tip': 'On the map it joins this character\'s turn' }, 'Map token'))); // (YD33)
    }
    function draw() {
      const c = cur();
      const pick = UI.pick({ 'aria-label': 'Character' }, ...chars().map((x) => h('option', { value: x.name, selected: x.name === name }, x.name)));
      pick.addEventListener('change', () => { name = pick.value; draw(); });
      const col = UI.colour({ value: c.color || '#e3963e', 'aria-label': 'Colour' });
      col.addEventListener('change', () => set(name, { color: col.value }));
      const notes = h('textarea', { rows: 4, placeholder: 'Class and level, hooks, secrets … (only you see them)', maxLength: 4000, spellcheck: 'true', 'aria-label': 'Notes' }, c.notes || '');
      notes.addEventListener('change', () => set(name, { notes: notes.value }));
      body.replaceChildren(...[gatherNote(S, draw),
        h('div', { class: 'ch-top' }, face(c, 'ch-big'), h('div', { class: 'ch-top-txt' }, h('div', { class: 'ctl-row' }, pick), // (H4: "only for you" is behind the panel's "?" and in the notes' placeholder)
          h('div', { class: 'ch-row' }, field('Played by', text('player', c.player, 'Marco', 40)), field('Colour', h('div', { class: 'ctl-row' }, col, c.color ? h('button', { class: 'btn small ghost', onclick: async () => { await set(name, { color: null }); setTimeout(draw, 150); } }, 'None') : null), null, 'Phones, cards')))),
        h('div', { class: 'ch-sec' }, h('h3', {}, 'Pictures'), h('div', { class: 'ch-pics' },
          picSlot('portrait', 'Portrait', ['party', 'portraits', 'tokens'], 'Turn order, phones, button deck'), // 4.7: the Party folder first
          picSlot('sprite', 'Cut-out', ['party', 'portraits'], 'Stands in a Conversation on the table'),
          tokSlot())), // (11 Dec 2026: Normal and Fight)
        h('div', { class: 'ch-cols' },
          h('div', { class: 'ch-sec' }, h('h3', {}, 'Combat'), h('div', { class: 'ch-row' }, field(K().ac || 'AC', num('ac', c.ac, 0, 60)), field('Max HP', num('hp', c.maxHp, 1, 999)))), // (5 Dec 2026, the review: Combat, a word every game has)
          // (5 Dec 2026: the ruleset's: 5e the three passives; PF2 Perception alone, the modifier; Cyberpunk RED none)
          (() => { const R = FXDATA.rulesOf(S().settings && S().settings.rules).card; const ps = PASSIVES.filter(([k]) => R.passives.includes(k)); return ps.length ? h('div', { class: 'ch-sec' }, h('h3', {}, ps.length > 1 ? 'Passives' : R.pp), h('div', { class: 'ch-row' }, ...ps.map(([k, l]) => field(ps.length > 1 ? l : 'DC (10 + the modifier)', num(k, c[k], 0, 60))))) : null; })()),
        h('div', { class: 'ch-cols' },
          h('div', { class: 'ch-sec' }, h('h3', {}, 'Senses'), h('div', { class: 'ch-row' }, K().dark === false ? null : K().dark === 'switch' ? field('Sees in the dark', sw('dark', c.dark > 0, FXDATA.DARK_FAR)) : field('Darkvision', dist('dark', c.dark, 0, 300, '0'), unitShort(), 'The Party marker takes it'),
            field('How far they see', dist('sight', c.sight || null, 0, 600, 'to the walls'), unitShort()), field('Other senses', text('senses', c.senses, metres() ? 'Thermal sight, radar' : 'Blindsight 10 ft', 200)))), // (Beta 3.68: from the player panel, which is gone)
          h('div', { class: 'ch-sec' }, h('h3', {}, 'Languages'), text('languages', c.languages, K().langs || 'Common, Elvish, Thieves\' cant', 200))),
        // Beta 3.68: their own light (the token sheet's light chip → Own light), from the player panel, which is gone
        // (YD20) what they carry, as the sheet's light chip sets it; Bright and Dim only count for Own light, so only it shows them
        h('div', { class: 'ch-sec' }, h('h3', {}, 'Light'), h('div', { class: 'ch-row' }, field('Carries', carrySel(c)),
          c.carry === 'custom' ? field('Bright', dist('bright', c.bright ?? 20, 0, 120, '20'), unitShort()) : null, c.carry === 'custom' ? field('Dim to', dist('dim', c.dim ?? 40, 0, 240, '40'), unitShort()) : null)),
        // Prototype 8: for the players' phones: how far they walk in a turn (12 Dec 2026: the yardstick of their count; no extra moves)
        h('div', { class: 'ch-sec' }, h('h3', {}, 'Movement'), h('div', { class: 'ch-row ch-move' },
          K().stat ? field(K().stat, num('move', c.move, 1, 20, '4'), 'squares', `Squares of ${K().cell} ${K().unit} a turn, on the phone`) // (5 Dec 2026: the MOVE stat under Cyberpunk RED; Run is the same again)
            : field('Speed', num('speed', c.speed, 5, 120, '30'), 'ft', 'Feet a turn, on the phone'))), // (F4: empty: 30 ft, grey; P3: the old campaign speed no longer counts)
        h('div', { class: 'ch-sec' }, h('h3', {}, 'Notes'), notes)].filter(Boolean));
    }
    draw();
    return d;
  }

  // ---------------------------------------------------------------- Toolbox → Characters (Shift + I)
  function create(ctx) {
    const S = () => ctx.state();
    const check = { on: false, kind: 'pp', dc: 15 };
    const cardOf = () => FXDATA.rulesOf(S().settings && S().settings.rules).card; // (5 Dec 2026: what the ruleset's card holds: fx-data.js RULES.card)
    function trackers(c, compact) {
      const R = cardOf();
      const insp = R.insp || 'Inspiration'; // (5 Dec 2026: the 2024 rules' name; PF2 has Hero Points instead)
      const star = R.insp ? h('button', { class: `ch-star ${c.insp ? 'on' : ''}`, 'aria-label': `${insp} ${c.insp ? 'on' : 'off'}`, 'data-tip': c.insp ? `${insp} (click: used)` : `No ${insp.toLowerCase()} (click: give it)`, onclick: () => set(c.name, { insp: !c.insp }, true) }, iconEl('star')) : null;
      const hero = R.hero ? h('span', { class: `ch-exh ch-hero ${c.hero ? 'on' : ''}`, 'data-tip': `${R.hero} (up to 3)` },
        h('button', { class: 'icon-btn', 'aria-label': `Fewer ${R.hero}`, disabled: !c.hero, onclick: () => set(c.name, { hero: c.hero - 1 }, true) }, iconEl('minus')),
        h('span', {}, iconEl('star'), ` ${c.hero || 0}`),
        h('button', { class: 'icon-btn', 'aria-label': `More ${R.hero}`, disabled: c.hero >= 3, onclick: () => set(c.name, { hero: (c.hero || 0) + 1 }, true) }, iconEl('plus'))) : null;
      const exh = R.exh ? h('span', { class: `ch-exh ${c.exh ? 'on' : ''}`, 'data-tip': 'Exhaustion' },
        h('button', { class: 'icon-btn', 'aria-label': 'Less exhaustion', disabled: !c.exh, onclick: () => set(c.name, { exh: c.exh - 1 }, true) }, iconEl('minus')),
        h('span', {}, `Exh. ${c.exh}`),
        h('button', { class: 'icon-btn', 'aria-label': 'More exhaustion', disabled: c.exh >= 6, onclick: () => set(c.name, { exh: c.exh + 1 }, true) }, iconEl('plus'))) : null;
      const showDs = R.ds && (c.down || c.ds.s || c.ds.f);
      const tick = (kind, i) => h('button', { class: `ch-ds ${kind} ${c.ds[kind] > i ? 'on' : ''}`, 'aria-label': `${kind === 's' ? 'Success' : 'Failure'} ${i + 1}`,
        onclick: () => set(c.name, { ds: { ...c.ds, [kind]: c.ds[kind] > i ? i : i + 1 } }, true) });
      const ds = showDs ? h('span', { class: 'ch-dss', 'data-tip': 'Death saves: successes, failures (click to tick)' }, iconEl('heart'), tick('s', 0), tick('s', 1), tick('s', 2), h('i', { class: 'sep' }), iconEl('skull'), tick('f', 0), tick('f', 1), tick('f', 2),
        h('button', { class: 'link-btn', onclick: () => { const was = { ...c.ds }; set(c.name, { ds: { s: 0, f: 0 } }, true); toast('Death saves cleared', { undo: () => { set(c.name, { ds: was }, true); } }); } }, 'Clear')) : null; // (YT21.2: with Undo)
      return h('div', { class: `ch-track ${compact ? 'compact' : ''}` }, star, hero, exh, ds);
    }
    function cardEl(c) {
      const hp = c.hp ? `${dash(c.hp.cur)} / ${dash(c.hp.max)}` : c.maxHp ? `${c.maxHp}` : '–';
      const K = c.card || cardOf(); // (5 Dec 2026: what the ruleset's card holds (main.js cardRules adds the MOVE stat and the unit): SP for AC, a MOVE stat, Perception alone under PF2, none under Cyberpunk RED)
      const pass = PASSIVES.filter(([k]) => K.passives.includes(k)).map(([k, l]) => {
        const v = c[k];
        const hit = check.on && check.kind === k && v != null ? (v >= check.dc ? 'yes' : 'no') : '';
        return h('span', { class: `ch-pass ${check.on && check.kind === k ? 'chk' : ''} ${hit}` }, h('small', {}, l === 'Perception' ? 'Perc.' : l === 'Insight' ? 'Ins.' : 'Inv.'), h('b', {}, dash(v)), hit ? iconEl(hit === 'yes' ? 'check' : 'x') : null);
      });
      const notes = c.notes ? h('details', { class: 'ch-notes' }, h('summary', {}, 'Notes'), h('p', {}, c.notes)) : null;
      return h('div', { class: `ch-card ${c.down ? 'down' : ''}`, style: c.color ? `--cc:${c.color}` : '' },
        h('div', { class: 'ch-head' }, face(c, 'ch-face'),
          h('div', { class: 'grow ch-who' }, h('b', {}, c.name), c.player ? h('small', {}, c.player) : null),
          h('span', { class: 'ch-ac', 'data-tip': K.acTip || 'Armour class' }, iconEl('shield'), K.ac && K.ac !== 'AC' ? h('small', {}, K.ac) : null, h('b', {}, dash(c.ac))),
          h('span', { class: `ch-hp ${c.down ? 'zero' : ''}`, 'data-tip': c.hp ? 'HP now (from the turn order)' : 'Max HP' }, iconEl('heart'), h('b', {}, hp)),
          h('button', { class: 'icon-btn', 'aria-label': `Card of ${c.name}`, 'data-tip': 'Edit the card', onclick: () => openEditor({ state: S, name: c.name }) }, iconEl('pencil'))),
        h('div', { class: 'ch-line' }, ...pass, c.dark && K.dark !== false ? h('span', { class: 'ch-sense' }, iconEl('eye'), K.dark === 'switch' ? 'Sees in the dark' : `${c.dark} ft`) : null, // (5 Dec 2026: one switch under Cyberpunk RED)
          K.stat ? h('span', { class: 'ch-sense', 'data-tip': `${K.stat}: squares of ${K.cell} ${K.unit} a turn` }, iconEl('walk'), `${K.stat} ${dash(c.move)}`) : c.speed ? h('span', { class: 'ch-sense', 'data-tip': 'Speed' }, iconEl('walk'), `${c.speed} ft`) : null, c.senses ? h('span', { class: 'ch-sense' }, iconEl('ear'), c.senses) : null),
        c.languages ? h('div', { class: 'ch-lang' }, iconEl('language'), c.languages) : null,
        c.cond.length ? h('div', { class: 'ch-cond' }, ...c.cond.map((x) => h('span', {}, x))) : null,
        trackers(c), notes);
    }
    function buildPanel() {
      const kinds = h('div', { class: 'seg seg-3' });
      const dc = h('input', { type: 'number', min: 1, max: 40, value: check.dc, 'aria-label': 'DC' });
      const onBtn = h('button', { class: 'btn small' });
      const list = h('div', { class: 'ch-list' });
      const away = h('div', { class: 'ch-away' });
      const redraw = () => { list.dataset.sig = ''; ctx.refresh(); };
      // (YV12) a late player is marked here from the map screen, with Undo (the cards themselves: Character cards …)
      const hereNow = async (name) => { const r = await ts.cmd('party.away', { name, away: false }); if (r && r.ok) toast(`${name} is here today`, { undo: () => ts.cmd('party.away', { name, away: true }) }); };
      dc.addEventListener('input', () => { check.dc = Math.max(1, Math.min(40, Number(dc.value) || 0)); check.on = true; redraw(); });
      ctx.ctl.bind(() => {
        // (Speed 9, WI8: both were built anew four times a second: a press that began on the old one and ended on the new did nothing)
        const ks = PASSIVES.filter(([k]) => cardOf().passives.includes(k)); if (ks.length && !ks.some(([k]) => k === check.kind)) check.kind = ks[0][0]; // (5 Dec 2026: PF2 has Perception alone)
        if (kinds.dataset.sig !== `${check.kind}/${ks.length}`) { kinds.dataset.sig = `${check.kind}/${ks.length}`; kinds.classList.toggle('seg-3', ks.length === 3); kinds.replaceChildren(...ks.map(([k, l]) => h('button', { class: `seg-btn ${check.kind === k ? 'on' : ''}`, onclick: () => { check.kind = k; check.on = true; redraw(); } }, h('span', {}, l)))); }
        if (onBtn.dataset.sig !== String(!!check.on)) { onBtn.dataset.sig = String(!!check.on); onBtn.replaceChildren(iconEl(check.on ? 'x' : 'eye-check'), check.on ? 'Done' : 'Check'); }
        onBtn.onclick = () => { check.on = !check.on; redraw(); };
        const cs = S().chars || [];
        const sig = JSON.stringify([cs, check]);
        if (list.dataset.sig === sig) return;
        list.dataset.sig = sig;
        const here = cs.filter((c) => c.here);
        // (YT11.4: short words and a button that goes there)
        const toPlayers = () => ts.cmd('campaign.page').then(() => { let n = 0; const go = () => { if (document.body.dataset.screen === 'campaign' || ++n > 20) Home.drawer('players'); else setTimeout(go, 50); }; go(); });
        list.replaceChildren(...(here.length ? here.map(cardEl) : [h('div', { class: 'ctl-row ch-empty' }, h('p', { class: 'hint grow' }, cs.length ? 'Nobody here today' : 'No players yet'), h('button', { class: 'btn small', onclick: toPlayers }, iconEl('users'), 'Players'))]));
        const gone = cs.filter((c) => !c.here);
        away.replaceChildren(...(gone.length ? [h('span', { class: 'hint' }, 'Not here today: '), ...gone.map((c) => h('button', { class: 'link-btn', 'data-tip': 'Here today after all', onclick: () => hereNow(c.name) }, c.name))] : []));
        if (check.on) {
          const k = PASSIVES.find(([x]) => x === check.kind);
          const yes = here.filter((c) => c[check.kind] != null && c[check.kind] >= check.dc).map((c) => c.name);
          list.prepend(h('p', { class: 'ch-verdict' }, yes.length ? `${k[1]} ${check.dc}: ${yes.join(', ')} notice${yes.length === 1 ? 's' : ''} it.` : `${k[1]} ${check.dc}: nobody notices it.`));
        }
      });
      const gather = h('div');
      ctx.ctl.bind(() => { const n = (S() && S().partyLoose) || 0; if (gather.dataset.n === String(n)) return; gather.dataset.n = String(n); gather.replaceChildren(...[gatherNote(S)].filter(Boolean)); });
      return h('div', { class: 'stack ch-panel' },
        gather,
        !FXDATA.rulesOf(S().settings && S().settings.rules).card.passives.length ? null : h('div', { class: 'ch-check' }, h('span', { class: 'ctl-label' }, 'Passive check'), kinds, h('label', { class: 'ch-dc' }, 'DC', dc), onBtn), // (5 Dec 2026: no passives under Cyberpunk RED)
        list, away,
        ctx.ctl.row(ctx.ctl.btn('Character cards …', 'id-badge-2', () => openEditor({ state: S }), { kind: 'small', tip: 'Fill in or change the cards (also on the home screen → Players)' })));
    }
    return { buildPanel };
  }

  // Talk: the party's sprites (or portraits) first
  function talkItems(S) {
    return (S.chars || []).filter((c) => c.here && (c.sprite || c.portrait)).map((c) => { const p = c.sprite || c.portrait; return { path: p.path, name: c.name, kind: 'image', url: p.url }; });
  }
  // the Party tool: the best darkvision of those here today
  function darkvision(S) {
    const v = (S.chars || []).filter((c) => c.here && c.dark).map((c) => c.dark);
    return v.length ? Math.max(...v) : 0;
  }
  return { create, openEditor, pickImage, talkItems, darkvision };
})();
