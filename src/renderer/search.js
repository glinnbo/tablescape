// I3 (Glinn): Command search. One line always at the top of the GM screen (Ctrl K or / from anywhere): type a few
// letters, Enter, done. It finds what is on this map (tokens), the campaign (maps, chapters, triggers, snapshots), the
// library (tokens, assets, portraits, handouts, sounds), spells, effects, weather, the time of day, screen effects,
// Soundboard sounds, panels, tools, the table's actions and the settings; and it understands dice (2d6+3) and times
// (5 min). Each line has one thing it does on Enter; Tab picks another (a goblin: Select, Show to the players, Into the
// turn order, Remove). Order: this map first, then the campaign, then the rest; what was used lately comes higher.
// Every action goes through what the buttons and the Hotbar use (ctx.*), so the search does exactly what they do.
'use strict';

const CommandSearch = (() => {
  const { h, iconEl, Thumbs } = UI;
  const RECENT_KEY = 'ts.search.recent';
  const PER_GROUP = 3; const MAX_ROWS = 12;
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const niceName = (n) => String(n).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();

  // ---------- what a few letters say: dice and times ----------
  function parseDice(q) {
    const m = /^(\d{0,2})\s*d\s*(\d{1,3})\s*(?:([+-])\s*(\d{1,3}))?$/i.exec(q.trim());
    if (!m) return null;
    const n = Math.max(1, Math.min(12, Number(m[1] || 1))); // (audit 25 Dec 2026: 12 dice are the most the table rolls, 99:59 its longest countdown: the row says what comes)
    const sides = Number(m[2]);
    if (![4, 6, 8, 10, 12, 20, 100].includes(sides)) return null;
    const bonus = m[3] ? (m[3] === '-' ? -1 : 1) * Number(m[4]) : 0;
    return { n, sides, bonus, text: `${n}d${sides}${bonus ? ` ${bonus > 0 ? '+' : '−'} ${Math.abs(bonus)}` : ''}` };
  }
  function parseTime(q) {
    const t = q.trim().toLowerCase();
    let m = /^(\d{1,3}):(\d{2})$/.exec(t);
    if (m) return Math.min(5999, Number(m[1]) * 60 + Number(m[2]));
    m = /^(\d{1,4}(?:[.,]\d+)?)\s*(m|min|mins|minute|minutes|s|sec|secs|second|seconds|h|hour|hours)$/.exec(t);
    if (!m) return null;
    const v = Number(m[1].replace(',', '.')); const u = m[2][0];
    const s = Math.round(u === 'h' ? v * 3600 : u === 'm' ? v * 60 : v);
    return s >= 1 && s <= 6 * 3600 ? Math.min(5999, s) : null;
  }
  const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  function create(ctx) {
    const S = () => ctx.state();
    let lib = []; let libAt = 0;
    async function loadLib() {
      if (Date.now() - libAt < 4000) return;
      libAt = Date.now();
      try { lib = await window.ts.library('list'); } catch { lib = []; }
      fresh();
      if (open) render();
    }
    if (window.ts.onEvent) window.ts.onEvent((e) => { if (e && e.kind === 'library' && libAt) { libAt = 0; if (open) loadLib(); } }); // (YR18: the Library changed: at once)
    // ---------- what was used lately (on this computer) ----------
    // (UI audit VC3: read once per opening, not for every line on every key)
    let recentNow = null;
    const recent = () => { if (!recentNow) { try { const r = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); recentNow = Array.isArray(r) ? r : []; } catch { recentNow = []; } } return recentNow; };
    function remember(key) { const r = [key, ...recent().filter((k) => k !== key)].slice(0, 30); recentNow = r; try { localStorage.setItem(RECENT_KEY, JSON.stringify(r)); } catch { /* full */ } }
    // UI audit VC3: the list of everything is made once per opening (it was made again on every key, every arrow and
    // every line the mouse passed), and what a text finds is kept until the text changes
    let itemsNow = null; let foundFor = null; let foundNow = null;
    const fresh = () => { itemsNow = null; foundFor = null; foundNow = null; recentNow = null; };
    const allItems = () => itemsNow || (itemsNow = items());
    const found = (q) => { if (foundFor !== q || !foundNow) { foundNow = results(q); foundFor = q; } return foundNow; };

    // ---------- everything it can find, each with what it does ----------
    const act = (label, run) => ({ label, run });
    // (Glinn 25 Dec 2026: what is on already says "Take off", as Enter then does) looked up each time the line is drawn; one that changed since the word was read does nothing
    const swap = (it, word, off = 'Take off', run = () => ctx.hot(it)) => { const on = !!ctx.live(it); return act(on ? off : word, () => (!!ctx.live(it) === on ? run() : null)); };
    let made = 0; // (for the self-test: how often the list was made)
    function items() {
      made++;
      const s = S(); const out = [];
      const put = (o) => { out.push(o); return o; };
      if (!s) return out;
      const m = s.map; const camp = s.campaign;
      // tokens on this map
      if (m) {
        for (const l of m.layers || []) {
          if (l.role !== 'token') continue;
          const label = `${l.name || 'Token'}${l.n ? ` ${l.n}` : ''}`;
          put({ key: `tok:${l.id}`, group: 'On this map', rank: 0, label, sub: `${m.name}${l.hidden ? ' · hidden from the players' : ''}`, thumb: l.path, thumbKind: l.kind === 'video' ? 'video' : 'image', round: true,
            acts: [act('Select', () => ctx.selectToken(l.id)), act(l.hidden ? 'Show to the players' : 'Hide from the players', () => { const hid = !l.hidden; return ctx.cmd('layer.update', { id: l.id, hidden: hid }).then((r) => { if (r && r.ok) UI.toast(`${label}: ${hid ? 'hidden' : 'shown'}`, { undo: () => ctx.cmd('history.undo', { mapId: r.mapId, step: r.step }) }); return r; }); }),
              act('Turn order', () => ctx.toggleTurn(l)), act('Remove', () => ctx.removeToken(l))] });
        }
        for (const tr of m.triggers || []) put({ key: `trg:${tr.id}`, group: 'On this map', rank: 0.5, label: tr.name, sub: `Trigger · ${tr.steps.length} step${tr.steps.length === 1 ? '' : 's'}`, icon: 'bolt', acts: [act('Run', () => ctx.runTrigger(tr.id))] });
        for (const sn of m.snaps || []) put({ key: `snap:${sn.id}`, group: 'On this map', rank: 0.6, label: sn.name, sub: 'Snapshot', icon: 'camera', acts: [act('Play', () => ctx.hot({ kind: 'snap', ref: sn.id, label: sn.name }))] });
      }
      // the campaign: chapters and maps
      if (camp) {
        const liveId = s.table && s.table.liveMapId;
        for (const ch of camp.chapters || []) {
          if ((ch.maps || []).length) put({ key: `ch:${ch.id}`, group: 'Campaign', rank: 1, label: ch.name, sub: `Chapter · ${ch.maps.length} map${ch.maps.length === 1 ? '' : 's'}`, icon: 'book', acts: [act('Go to', () => ctx.cmd('edit.open', { id: ch.maps[0].id }))] });
          for (const mp of ch.maps || []) {
            put({ key: `map:${mp.id}`, group: 'Campaign', rank: 1, label: mp.name, sub: `Map · ${mp.floor ? `Floor ${mp.floor.i + 1} of ${mp.floor.n}` : ch.name}${mp.id === liveId ? ' · on the table' : ''}`, icon: 'map-2',
              acts: [act('Go to', () => ctx.cmd('edit.open', { id: mp.id })), act('Send to the table', () => ctx.hot({ kind: 'map', ref: mp.id, label: mp.name }))] });
          }
        }
      }
      // spells
      for (const sp of ctx.spells()) put({ key: `spell:${sp.name}`, group: ctx.areasWord ? ctx.areasWord() : 'Spells', rank: 2, label: sp.name, sub: `${sp.rank != null ? `${FXDATA.rankLabel(sp.rank)} · ` : ''}${Geom.dist(sp.size)} ${sp.shape === 'sphere' && sp.rank != null ? 'burst' : sp.shape === 'aura' && sp.rank != null ? 'emanation' : sp.shape} · ${(FXDATA.SKINS[sp.skin] || {}).label || sp.skin}`, icon: (FXDATA.SKINS[sp.skin] || {}).icon || 'wand', acts: [act('Cast', () => ctx.hot({ kind: 'spell', ref: sp.name, label: sp.name }))] });
      // effects, weather, the time of day
      if (m) {
        for (const e of FXDATA.ELEMENTS || []) {
          if (!e.label || !(e.kind === 'region' || e.kind === 'emitter')) continue;
          put({ key: `fx:${e.kind}:${e.id}`, group: 'Effects', rank: 2.5, label: e.label, sub: `Effects · ${e.kind === 'region' ? 'you paint it' : 'you place it'}`, icon: e.icon || 'flame', acts: [act(e.kind === 'region' ? 'Paint' : 'Place', () => ctx.armEffect(e))] });
        }
        for (const k of Hearing.KINDS) if (!k.effect) put({ key: `snd:${k.id}`, group: 'Effects', rank: 2.55, label: `${k.label} sound`, sub: 'Effects · Sounds', icon: k.icon, acts: [act('Place', () => ctx.armSound(k.id))] }); // (Map sounds)
        for (const w of FXDATA.WEATHER || []) if (w.id !== 'none') put({ key: `wx:${w.id}`, group: 'Effects', rank: 2.4, label: w.label, sub: 'Weather · this map', icon: w.icon || 'cloud', get acts() { return [swap({ kind: 'weather', ref: w.layers || [], label: w.label }, 'Set')]; } });
        for (const md of FXDATA.MOODS || []) put({ key: `mood:${md.id}`, group: 'Effects', rank: 2.3, label: md.label, sub: 'Time of day · this map', icon: md.icon || 'sun', acts: [act('Set', () => ctx.hot({ kind: 'light', ref: md.id, label: md.label }))] });
      }
      // screen effects, Soundboard sounds
      for (const d of Moments.LIST) put({ key: `mo:${d.id}`, group: 'Screen effects', rank: 2.6, label: d.label, sub: `Screen effect${d.dur ? '' : ' · until stopped'}`, icon: d.icon, acts: [act('Play', () => ctx.hot({ kind: 'moment', ref: d.id, label: d.label }))] });
      for (const p of ctx.boardPads()) put({ key: `pad:${p.key}`, group: 'Sounds', rank: 2.7, label: p.name, fav: p.fav, sub: `Soundboard${p.files.length > 1 ? ` · one of ${p.files.length}` : ''}`, icon: 'volume', get acts() { return [swap({ kind: 'sound', ref: { pad: p.key }, label: p.name }, 'Play', 'Stop', () => ctx.playPad(p))]; } });
      // the library
      const LIB = { maps: ['Maps', 'New map from this', (x) => ctx.libActs(x)[0].action()], tokens: ['Tokens', 'Place', (x) => ctx.place(x, 'token')], assets: ['Assets', 'Place', (x) => ctx.place(x, 'asset')],
        portraits: ['Portraits', 'Into the Conversation', (x) => ctx.talk(x)], handouts: ['Handouts', 'Show on the table', (x) => ctx.cmd('handout.show', { path: x.path, add: true }).then((r) => { if (r && r.error) UI.toast(r.error, { kind: 'error' }); else if (r && r.undo) UI.toast(r.label, { undo: () => ctx.cmd(r.undo.type, r.undo.payload) }); return r; })], // (YK6)
        overlays: ['Overlays', 'On this map', (x) => ctx.hot({ kind: 'overlay', ref: { path: x.path, kind: x.kind, cat: x.cat }, label: niceName(x.name) })],
        sounds: ['Sounds', 'Play on this map', (x) => ctx.hot({ kind: 'sound', ref: { path: x.path, kind: 'audio', cat: 'sounds' }, label: niceName(x.name) })] };
      // YR19: the Library's own verbs (Tab: the others, its Ready list, Show in the Library); what needs a map is greyed, not left out
      const ch = ctx.ready && ctx.ready.chapter();
      for (const x of lib) {
        const L = LIB[x.cat];
        if (!L || (x.cat === 'sounds' && /^Audio\/SFX\//i.test(x.rel))) continue; // (Audio/SFX: the Soundboard's pads above)
        const off = (x.cat === 'tokens' || x.cat === 'assets' || x.cat === 'overlays') && !m;
        const own = ctx.libActs ? ctx.libActs(x).map((a) => act(a.label.replace(/ \(.*\)$/, ''), a.action)) : [];
        const hot = x.cat === 'overlays' ? { kind: 'overlay', ref: { path: x.path, kind: x.kind, cat: x.cat }, label: niceName(x.name) } : x.cat === 'sounds' ? { kind: 'sound', ref: { path: x.path, kind: 'audio', cat: 'sounds' }, label: niceName(x.name) } : null; // (on this map already: Take off comes first)
        const base = [...(own.length ? own : [act(L[1], () => L[2](x))]),
          ...(ch && x.cat !== 'maps' ? [act(`Ready for ${ch.name}`, () => ctx.ready.add(ctx.ready.kindOf(x.cat), [{ path: x.path, name: niceName(x.name) }]))] : []),
          ...(ctx.showInLibrary ? [act('Show in the Library', () => ctx.showInLibrary(x))] : [])];
        put({ key: `lib:${x.rel || x.path}`, group: 'Library', rank: 4, label: niceName(x.name), off, fav: !!x.fav, sub: off ? `${L[0]} · Open a map first` : `${L[0]}${x.rel ? ` · ${x.rel.split('/').slice(1, -1).join(' / ') || L[0]}` : ''}`.replace(/ · (\w+)$/, (a, b) => (b === L[0] ? '' : a)),
          thumb: x.kind === 'image' ? x.path : null, round: x.cat === 'tokens', icon: x.cat === 'sounds' ? 'volume' : x.cat === 'portraits' ? 'user' : x.cat === 'handouts' ? 'script' : x.cat === 'maps' ? 'map-2' : 'photo', get acts() { return hot && ctx.live(hot) ? [swap(hot, ''), ...base] : base; } });
      }
      // YR19: the party, each hero once: placed in the middle of the map, or picked when already there
      for (const c of s.chars || []) {
        if (!c.here || !c.token) continue;
        const own = [c.token, c.fight].filter(Boolean).map((t) => String(t.path || '').replace(/\//g, '\\').toLowerCase());
        const on = m && (m.layers || []).find((l) => l.role === 'token' && own.includes(String(l.path || '').replace(/\//g, '\\').toLowerCase()));
        if (on) continue; // (on this map: its line is above, with Select)
        put({ key: `party:${c.id || c.name}`, group: 'Party', rank: 1.5, label: c.name, sub: m ? 'Party' : 'Party · Open a map first', off: !m, thumb: c.token.path, round: true,
          acts: [act('Place in the middle', () => ctx.place({ path: c.token.path, kind: 'image', name: c.name }, 'token'))] });
      }
      // panels, tools, the table's actions, settings
      for (const p of ctx.panels()) put({ key: `panel:${p.id}`, group: 'Panels and tools', rank: 3, label: p.label, sub: 'Panel', icon: p.icon, acts: [act('Open', () => ctx.openPanel(p.id))] });
      for (const t of ctx.tools()) put({ key: `tool:${t.id}`, group: 'Panels and tools', rank: 3, label: t.label, sub: 'Tool', icon: t.icon, hotkey: t.key, acts: [act('Open', () => ctx.pressRail(t.id))] }); // (YB13: its key shows)
      for (const [k, d] of Object.entries(ctx.doActions())) put({ key: `do:${k}`, group: 'Panels and tools', rank: 3.2, label: d.label, sub: 'On the table', icon: d.icon, acts: [act('Do it', () => ctx.hot({ kind: 'do', ref: k, label: d.label }))] });
      for (const o of ctx.settings()) put({ key: `set:${o.id}`, group: 'Settings', rank: 5, label: o.title || o.label, sub: `Settings${o.scope === 'camp' ? ' · this campaign' : ''}`, icon: o.icon || 'settings', acts: [act('Open', () => ctx.openSettings(o.id))] });
      // (UI audit VC3) and every single setting: its section opens and the line lights up
      for (const o of (ctx.settingLines ? ctx.settingLines() : [])) put({ key: `setl:${o.id}:${o.label}`, group: 'Settings', rank: 5.3, label: o.label, sub: `${o.scope === 'camp' ? 'Campaign settings' : 'Tablescape settings'} · ${o.section}`, icon: o.icon || 'settings', acts: [act('Open', () => ctx.openSettings(o.id, o.label))] });
      return out;
    }

    // ---------- how well a line fits what is typed ----------
    // (Speed 4, WD8: each name was made plain three times for every key typed)
    const plain = new Map();
    const normOf = (v) => { const k = String(v || ''); let n = plain.get(k); if (n === undefined) { if (plain.size > 30000) plain.clear(); n = norm(k); plain.set(k, n); } return n; };
    function score(it, q) {
      const L = normOf(it.label); const sub = normOf(it.sub);
      const words = q.split(' ').filter(Boolean);
      let sc = 0;
      for (const w of words) {
        let best = 0;
        if (L === w) best = 100; else if (L.startsWith(w)) best = 80;
        else if (` ${L}`.includes(` ${w}`)) best = 62; else if (L.includes(w)) best = 42;
        else if (` ${sub}`.includes(` ${w}`)) best = 18;
        if (!best) return 0;
        sc += best;
      }
      sc /= words.length;
      if (L === q) sc += 30;
      sc -= it.rank * 4;
      if (it.fav) sc += 10; // (YR19: starred things first)
      const r = recent().indexOf(it.key); if (r >= 0) sc += 14 - Math.min(10, r);
      return sc;
    }
    function results(qRaw) {
      const q = norm(qRaw);
      const rows = [];
      const dice = parseDice(qRaw);
      if (dice) rows.push({ key: 'dice', group: '', label: `Roll ${dice.text}`, sub: 'On the table, with the dice', icon: 'dice', acts: [act('Roll', () => ctx.cmd('dice.roll', { pool: { [dice.sides]: dice.n }, bonus: dice.bonus }).then((x) => (ctx.rollSaid ? ctx.rollSaid(x) : x)))] }); // (YG4: the result as a message)
      const secs = parseTime(qRaw);
      if (secs) rows.push({ key: 'timer', group: '', label: `Countdown ${clock(secs)}`, sub: 'On the table', icon: 'hourglass', acts: [act('Start', () => ctx.cmd('timer.start', { seconds: secs }))] });
      if (!q) return { lead: rows, groups: [] }; // (UI audit VC2: "-" or "_" alone is no text to look for; the plain list made the drawing throw)
      const all = allItems().map((it) => ({ it, sc: score(it, q) })).filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc);
      const groups = new Map();
      for (const { it, sc } of all) { if (!groups.has(it.group)) groups.set(it.group, { best: sc, list: [] }); groups.get(it.group).list.push(it); }
      return { lead: rows, groups: [...groups.entries()].sort((a, b) => b[1].best - a[1].best) };
    }

    // ---------- the bar ----------
    let open = false; let active = 0; let alt = 0; let rowsNow = []; let expanded = new Set();
    const input = h('input', { type: 'text', class: 'ck-input', placeholder: 'Find or do anything …', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Find or do anything' });
    const kbd = h('span', { class: 'ck-kbd' }, 'Ctrl K');
    const list = h('div', { class: 'ck-list', role: 'listbox', hidden: true });
    const bar = h('div', { id: 'cmdk', class: 'ck' }, h('label', { class: 'ck-bar' }, iconEl('search'), input, kbd), list);
    // (YB13: moving the mouse or the arrows only moves the highlight; the list is built again only when the words, the results or Tab change)
    let rowEls = [];
    function dress(i, on) {
      const r = rowEls[i]; const it = rowsNow[i]; if (!r) return;
      r.classList.toggle('on', on); r.setAttribute('aria-selected', String(on));
      if (r._verb) r._verb.textContent = `${it.acts[on ? alt : 0].label}${on ? ' ⏎' : ''}`;
      if (r._alts) { r._alts.remove(); r._alts = null; }
      if (on && it.acts && it.acts.length > 1) {
        r._alts = h('div', { class: 'ck-alts' }, 'Tab', ...it.acts.map((a, k) => h('button', { class: k === alt ? 'on' : '', onmousedown: (e) => e.preventDefault(), onclick: () => run(i, k) }, a.label)));
        r.after(r._alts);
      }
    }
    function mark(i, scroll) {
      if (i === active || !rowEls[i]) return;
      const was = active; active = i; alt = 0;
      dress(was, false); dress(i, true);
      if (scroll) rowEls[i].scrollIntoView({ block: 'nearest' });
    }
    function render() {
      const q = input.value;
      list.replaceChildren(); rowsNow = []; rowEls = [];
      const row = (it, hl) => {
        const i = rowsNow.length; rowsNow.push({ ...it, src: it }); // (its words as they are now; src: to see whether they changed, sync)
        it = rowsNow[i];
        const pic = it.thumb ? Thumbs.img(it.thumb, it.thumbKind || 'image', null, 'ck-pic') : iconEl(it.icon || 'search'); // (VC3: the small copy, not the original file)
        const label = hl ? highlight(it.label, hl) : [it.label];
        const verb = it.acts && it.acts.length ? h('span', { class: 'ck-verb' }) : null;
        const r = h('div', { class: `ck-row ${it.off ? 'off' : ''}`, role: 'option', 'aria-selected': 'false', dataset: { key: it.key },
          onmousemove: () => mark(i), onmousedown: (e) => e.preventDefault(), onclick: () => run(i, 0) },
        h('span', { class: `ck-ic ${it.round ? 'round' : ''}` }, pic), h('div', { class: 'ck-txt' }, h('b', {}, ...label), it.sub ? h('small', {}, it.sub) : null),
        verb ? h('span', { class: 'ck-end' }, it.hotkey ? h('kbd', { class: 'ck-key' }, it.hotkey) : null, verb) : null);
        r._verb = verb;
        list.append(r); rowEls.push(r);
        dress(i, i === active);
      };
      if (!q.trim()) {
        // (review 14 Dec 2026, Glinn: "The search bar should just be a search bar, nothing else") an empty bar shows
        // nothing: no "Just now", no "Try" lines
      } else {
        const res = found(q);
        for (const it of res.lead) row(it);
        let n = rowsNow.length;
        for (const [g, { list: its }] of res.groups) {
          if (n >= MAX_ROWS) break;
          list.append(h('div', { class: 'ck-grp' }, g));
          const show = expanded.has(g) ? its.slice(0, MAX_ROWS) : its.slice(0, PER_GROUP);
          for (const it of show) { row(it, norm(q)); n++; }
          if (its.length > show.length) {
            const more = its.slice(show.length);
            list.append(h('button', { class: 'ck-more', onmousedown: (e) => e.preventDefault(), onclick: () => { expanded.add(g); render(); } }, `and ${more.length} more: ${more.slice(0, 3).map((x) => x.label).join(', ')}${more.length > 3 ? ' …' : ''}`));
          }
        }
        if (!rowsNow.length) list.append(h('div', { class: 'ck-none' }, `Nothing called "${q.trim()}".`));
      }
      if (active >= rowsNow.length) { const a = Math.max(0, rowsNow.length - 1); if (a !== active) { active = a; alt = 0; dress(a, true); } }
      list.append(h('div', { class: 'ck-foot' }, h('span', {}, h('b', {}, '↑ ↓'), ' pick'), h('span', {}, h('b', {}, '⏎'), ' do it'), h('span', {}, h('b', {}, 'Tab'), ' other things to do'), h('span', {}, h('b', {}, 'Esc'), ' back to the map')));
      list.hidden = !open;
      const on = list.querySelector('.ck-row.on'); if (on) on.scrollIntoView({ block: 'nearest' });
    }
    // (Glinn 25 Dec 2026) a new state while the list is open: a weather, overlay or sound that came on or went off meanwhile gets its right word
    const words = (it) => (it.acts || []).map((a) => a.label).join('|');
    function sync() { if (open && rowsNow.some((r) => words(r) !== words(r.src))) { alt = 0; render(); } }
    // the letters typed, marked in the name
    function highlight(label, q) {
      const L = norm(label); const words = q.split(' ').filter(Boolean).sort((a, b) => b.length - a.length);
      const mark = new Array(label.length).fill(false);
      for (const w of words) { const i = L.indexOf(w); if (i >= 0 && L.length === label.length) for (let k = i; k < i + w.length; k++) mark[k] = true; }
      const out = []; let cur = ''; let curOn = false;
      for (let i = 0; i < label.length; i++) { if (mark[i] !== curOn && cur) { out.push(curOn ? h('u', {}, cur) : cur); cur = ''; } curOn = mark[i]; cur += label[i]; }
      if (cur) out.push(curOn ? h('u', {}, cur) : cur);
      return out;
    }
    async function run(i, k) {
      const it = rowsNow[i];
      if (!it || !it.acts || !it.acts[k]) return;
      if (it.off && k === 0) { UI.toast('Open a map first', { ms: 2000 }); return; } // (YR19: greyed, it needs a map; Tab's other things still work)
      remember(it.key);
      close(true);
      try { await it.acts[k].run(); } catch (e) { UI.toast(`${it.label}: ${(e && e.message) || 'that did not work'}`, { kind: 'error' }); }
    }
    function openIt() {
      if (open) return;
      open = true; active = 0; alt = 0; expanded = new Set();
      fresh();
      bar.classList.add('on'); kbd.textContent = 'Esc';
      loadLib(); render();
    }
    function close(clear) {
      open = false; bar.classList.remove('on'); kbd.textContent = 'Ctrl K'; list.hidden = true;
      if (clear) input.value = '';
      if (document.activeElement === input) input.blur();
    }
    input.addEventListener('focus', openIt);
    input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) close(false); }, 120));
    input.addEventListener('input', () => { active = 0; alt = 0; expanded = new Set(); render(); });
    input.addEventListener('keydown', (e) => {
      e.stopPropagation(); // typing here is for the search, not for the map's keys
      const n = rowsNow.length;
      if (e.key === 'Escape') { e.preventDefault(); close(true); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); if (n) mark((active + 1) % n, true); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); if (n) mark((active - 1 + n) % n, true); return; }
      if (e.key === 'Tab') { e.preventDefault(); const it = rowsNow[active]; if (it && it.acts && it.acts.length > 1) { alt = (alt + (e.shiftKey ? -1 : 1) + it.acts.length) % it.acts.length; dress(active, true); } return; }
      if (e.key === 'Enter') { e.preventDefault(); run(active, alt); }
    });
    function focus() { input.focus(); input.select(); }
    return { el: bar, focus, close, sync, isOpen: () => open, _made: () => made, _results: (q) => { fresh(); const r = results(q); return r.lead ? [...r.lead, ...r.groups.flatMap(([, g]) => g.list)].map((x) => ({ key: x.key, label: x.label, group: x.group, acts: (x.acts || []).map((a) => a.label) })) : r.map((x) => ({ key: x.key, label: x.label, acts: x.acts.map((a) => a.label) })); }, _loadLib: async () => { libAt = 0; await loadLib(); }, parseDice, parseTime };
  }
  return { create, parseDice, parseTime };
})();
