// The library: a two-pane drawer (or full screen) with big categories, smart
// shelves, your folders (4.11: a tree, a path, folder cards), search by name and folder, map variants stacked into one card,
// a display that suits each kind of file, and the shelf with the chapter's Ready list.
'use strict';

const LibraryDrawer = (() => {
  const { h, iconEl, $, toast, openMenu, Thumbs } = UI;

  const CATS = [
    { id: 'all', label: 'All', icon: 'layout-grid' },
    { id: 'maps', label: 'Maps', icon: 'map-2' },
    { id: 'tokens', label: 'Tokens', icon: 'user' },
    { id: 'assets', label: 'Assets', icon: 'trees' },
    { id: 'overlays', label: 'Overlays', icon: 'sparkles' },
    { id: 'sounds', label: 'Sounds', icon: 'music' },
    { id: 'portraits', label: 'Portraits', icon: 'messages' },
    { id: 'party', label: 'Party', icon: 'users-group' }, // 4.7: the players' characters
    { id: 'handouts', label: 'Handouts', icon: 'script' },
    { id: 'tiles', label: 'Tiles', icon: 'color-swatch' }, // Beta 3.22: floors for Oldschool maps
  ];
  const SHELVES = [
    { id: 'fav', label: 'Starred', icon: 'star' }, // (YD18: one name everywhere)
    { id: 'recent', label: 'Recent', icon: 'clock' },
    { id: 'campaign', label: 'This campaign', icon: 'book-2' },
    { id: 'fits', label: 'Fits this map', icon: 'wand' },
    { id: 'packs', label: 'Packs', icon: 'package' }, // (YR15: each pack in one place, its files under kind headings)
  ];
  const CAT_LABEL = Object.fromEntries(CATS.map((c) => [c.id, c.label]));
  const CAT_ICON = Object.fromEntries(CATS.map((c) => [c.id, c.icon]));
  const ROLE = { maps: 'map', tokens: 'token', assets: 'asset', overlays: 'overlay', sounds: 'sound', portraits: 'portrait', party: 'token', handouts: 'handout', tiles: 'tile' };

  // ---------- words, tags and variants ----------
  const STOP = new Set(('the and of a an with by for in on at to from maps map tokens token assets asset props prop effects effect ' +
    'overlays overlay audio sounds sound packs pack static animated gridless grid nogrid hd uhd png jpg jpeg webp webm mp4 ogg mp3 wav ' +
    'final copy version ver free patreon alpha loop').split(' '));
  // (audit 25 Dec 2026: letters of every script, and an umlaut as a Mac writes it, o and dots: "höhle" did not find such a Höhle, and a word in Cyrillic filtered nothing)
  const lower = (s) => String(s || '').normalize('NFC').toLowerCase();
  const GAP = /[^\p{L}\p{N}]+/u;
  function words(str) {
    return lower(String(str).replace(/([a-z])([A-Z])/g, '$1 $2')).split(GAP)
      .filter((w) => w.length > 2 && !/^\d+$/.test(w) && !/^\d+x\d+$/.test(w) && !/^\d+px$/.test(w) && !STOP.has(w));
  }
  function tagsOf(it) {
    if (!it._tags) it._tags = [...new Set(words(it.rel.replace(/\.[^.]+$/, '')))];
    return it._tags;
  }
  const VARIANT_WORDS = new Set(('day night dawn dusk evening morning noon midnight rain rainy storm stormy snow snowy winter summer autumn fall ' +
    'spring fog foggy mist misty dark light lit unlit torchlit torchlight lanterns flooded flood dry burning burned burnt fire ruined destroyed ' +
    'intact blood bloody clean dirty empty furnished alt alternate variant var open closed frozen ice lava sunny cloudy overcast moonlit ' +
    'underwater daytime nighttime grid gridless nogrid').split(' '));
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  function variantOf(it) {
    if (it._var) return it._var;
    const ws = it.name.replace(/([a-z])([A-Z])/g, '$1 $2').normalize('NFC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean); // (audit 25 Dec 2026: letters of every script. An umlaut counted as a gap: "Möller" and "Müller" were one card, and of names in Cyrillic only the number was left)
    const isVar = (w) => VARIANT_WORDS.has(w) || /^v\d+$/.test(w);
    const base = ws.filter((w) => !isVar(w)).join(' ');
    const vars = ws.filter(isVar);
    it._var = { base, label: vars.length ? cap(vars.join(' ')) : 'Base' };
    return it._var;
  }
  // maps that only differ by day / night / rain / grid... become one card
  // YR33: only within one folder (Static and Animated count as one), and a one-word rest ("Ice Cave", "Fire Cave" → "cave")
  // only when the names start alike: "Ice Cave" and "Fire Cave" in two folders were one card called "Cave"
  const firstWord = (it) => it.name.replace(/([a-z])([A-Z])/g, '$1 $2').normalize('NFC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)[0] || '';
  function stackMaps(list) {
    const grouped = [];
    const byKey = new Map();
    for (const it of list) {
      const v = variantOf(it);
      if (!v.base) { grouped.push({ items: [it] }); continue; }
      const key = `${it.pack || ''}|${foldersOf(it).join('/')}|${v.base}`;
      let st = byKey.get(key);
      if (!st) { st = { items: [] }; byKey.set(key, st); grouped.push(st); }
      st.items.push(it);
    }
    const out = [];
    for (const st of grouped) {
      const one = st.items.length > 1 && !variantOf(st.items[0]).base.includes(' ');
      if (one && !st.items.every((x) => firstWord(x) === firstWord(st.items[0]))) for (const x of st.items) out.push({ items: [x] });
      else out.push(st);
    }
    for (const st of out) st.items.sort((a, b) => (variantOf(a).label === 'Base' ? -1 : variantOf(b).label === 'Base' ? 1 : variantOf(a).label.localeCompare(variantOf(b).label)));
    // the same map as a still picture and as a video (e.g. a Dungeon Alchemist export): tell them apart
    for (const st of out) {
      const seen = new Map();
      for (const it of st.items) seen.set(variantOf(it).label, (seen.get(variantOf(it).label) || 0) + 1);
      for (const it of st.items) {
        const v = variantOf(it);
        if (seen.get(v.label) > 1 && !v.split) {
          const anim = it.kind === 'video';
          v.label = v.label === 'Base' ? (anim ? 'Animated' : 'Still') : `${v.label} (${anim ? 'animated' : 'still'})`;
          v.split = true;
        }
      }
    }
    return out;
  }
  // 4.11: an item's folders below its category's own folder: Tokens/Oterians/Fleet Chaplain/x.png → ['Oterians', 'Fleet Chaplain'].
  // Maps: Static and Animated are not folders of their own (variants of one map often live in both); a pack is a folder
  // each category's own folder in the library (and a level inside it that only sorts: Maps/Static, Effects/Overlays)
  const CAT_ROOT = { maps: ['Maps'], tokens: ['Tokens'], assets: ['Assets', 'Props'], overlays: ['Effects'], portraits: ['Portraits'], party: ['Party'], handouts: ['Handouts'], sounds: ['Audio'], tiles: ['Tiles'] };
  const CAT_SKIP = { maps: /^(static|animated)$/i, overlays: /^overlays$/i };
  function foldersOf(it) {
    if (it._dirs) return it._dirs;
    const parts = String(it.rel || '').split('/');
    if (it.pack) it._dirs = [`Pack: ${it.pack}`, ...parts.slice(2, -1)];
    else {
      let from = (CAT_ROOT[it.cat] || []).includes(parts[0]) ? 1 : 0; // (a folder of its own beside them keeps its name)
      if (from && CAT_SKIP[it.cat] && CAT_SKIP[it.cat].test(parts[1] || '') && parts.length > 2) from = 2;
      it._dirs = parts.slice(from, -1);
    }
    return it._dirs;
  }
  const dirKey = (dirs) => dirs.join('/');
  // 4.11: inside its folder a file's name without the folder's name: Archivist-Surveyor_3 in Archivist-Surveyor → "3"
  const escRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function shortName(it) {
    if (it._short !== undefined) return it._short;
    const dirs = foldersOf(it);
    const last = String(dirs[dirs.length - 1] || '').replace(/^Pack: /, '');
    const ws = last.split(/[^A-Za-z0-9äöüÄÖÜéèàçß]+/).filter(Boolean);
    let out = it.name;
    if (ws.length) {
      const m = it.name.match(new RegExp(`^[\\s_.\\-]*${ws.map(escRe).join('[\\s_.\\-]*')}[\\s_.\\-]*`, 'i'));
      if (m) { const rest = it.name.slice(m[0].length).replace(/_/g, ' ').trim(); if (rest) out = rest; }
    }
    it._short = out;
    return out;
  }

  function create(ctx) {
    const { ui, cmd, undoable } = ctx;
    const D = () => ctx.els.drawer;
    const S = () => ctx.state();
    let items = [];
    let loaded = false;
    let limit = 160;
    let fresh = false; // (YR3, YR7) nothing typed into the search since the Library opened
    let look = null; // (YR1) the big look at one file
    const lib =ui.lib || (ui.lib = { cat: 'all', shelf: null, query: '', tags: [], kind: null, full: false });
    // 4.11: the folder each category was left in (kept between sessions), the folders opened in the tree, everything inside at once
    if (!lib.folders) { try { lib.folders = JSON.parse(localStorage.getItem('libFolders') || '{}') || {}; } catch { lib.folders = {}; } }
    if (!lib.open) lib.open = {};
    if (!lib.scroll) lib.scroll = {}; // (YR27: where the list was left, per category, folder and search)
    const viewKey = () => `${lib.shelf || lib.cat}|${folderNow()}|${String(lib.query || '').trim()}|${lib.deep ? 1 : 0}|${lib.kind || ''}`;
    const folderNow = () => (lib.cat !== 'all' && !lib.shelf ? lib.folders[lib.cat] || '' : '');
    function goFolder(cat, key) {
      lib.cat = cat; lib.shelf = null; lib.tags = []; lib.deep = false;
      lib.folders[cat] = key || '';
      try { localStorage.setItem('libFolders', JSON.stringify(lib.folders)); } catch {}
      // the tree opens down to it
      const segs = (key || '').split('/').filter(Boolean);
      const open = lib.open[cat] || (lib.open[cat] = new Set());
      for (let i = 1; i <= segs.length; i++) open.add(segs.slice(0, i).join('/'));
      limit = 160;
      render(); // (YR27: each folder comes back where it was left)
    }

    // ---------- open / close ----------
    async function open(opts = {}) {
      ctx.closePop();
      const cat = opts.cat || opts.filter;
      // back: the menu that sent us here ({ pop, tool }); after picking (or Cancel) it opens again
      ui.drawer = { purpose: opts.purpose || null, at: opts.at || null, chapterId: opts.chapterId || null, index: opts.index, back: opts.back || null };
      if (cat) { lib.cat = cat === 'packs' ? 'all' : cat; lib.shelf = cat === 'packs' ? 'packs' : null; lib.tags = []; lib.kind = null; }
      if ('full' in opts) lib.full = !!opts.full;
      if (opts.purpose) lib.query = ''; // (YR3: a pick starts with a clean search)
      if (typeof opts.query === 'string') lib.query = opts.query; // (YR19: Ctrl K's "Show in the Library")
      fresh = true;
      limit = 160;
      ctx.renderRail();
      build();
      D().classList.add('on');
      await reload();
      // 4.11: picking a sound for something opens the folder for it (Ambience, Music, SFX) when there is one
      const p = opts.purpose || '';
      const nat = p === 'ambience' || p === 'mapSound' || p === 'placeSound' ? 'Ambience' : p === 'fight' ? 'Music' : p.startsWith('sfx:') || p.startsWith('moment:') || p.startsWith('trigger:sound:') ? 'SFX' : null;
      if (nat && lib.cat === 'sounds' && nodeAt('sounds', nat)) goFolder('sounds', nat);
      // YR7: the keyboard waits on the drawer, not in its search: a second L closes it; another letter goes into the search
      const a = document.activeElement;
      if (!(a && a.closest && a.closest('#drawer'))) { D().tabIndex = -1; D().focus({ preventScroll: true }); }
    }
    function close() {
      closeLook();
      ui.drawer = null;
      picked.clear();
      // (YS26.1) it slides back behind the rail as the rail panels do (an empty box of its look; the Library is closed at once)
      const d = D();
      if (d.classList.contains('on') && !d.classList.contains('full') && d.offsetHeight && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const g = h('div', { class: 'pop-leave', 'aria-hidden': 'true' });
        Object.assign(g.style, { left: `${d.offsetLeft}px`, top: `${d.offsetTop}px`, width: `${d.offsetWidth}px`, height: `${d.offsetHeight}px`, borderRadius: '0', zIndex: '25' });
        d.after(g); const gone = () => g.remove(); g.addEventListener('animationend', gone); setTimeout(gone, 400);
      }
      d.classList.remove('on', 'full');
      stopPreview();
      ctx.renderRail();
    }
    function toggle() { if (ui.drawer) cancel(); else open({}); }
    // picked: back to the menu that opened the library, with the new thing lit for a moment
    function done(key) {
      const back = ui.drawer && ui.drawer.back;
      close();
      if (back) ctx.returnTo(back, key);
    }
    // Cancel or Esc: back to that menu without picking anything
    function cancel() { done(null); }
    async function reload() {
      // (Beta 3.21: the living trees are picked in the Assets panel's Living tab; here only for the Cartographer's maps)
      const lt = !!(ui.drawer && ui.drawer.purpose === 'atlasAsset');
      items = (await window.ts.library('list')).filter((it) => lt || !(it.builtin && it.tree));
      trees.clear();
      loaded = true;
      render();
    }
    // YR29: the Refresh button and the window's focus coming back (after files were copied in the Explorer): what is
    // new flashes; the button says when nothing is
    let refreshing = false;
    async function refresh(say) {
      if (!ui.drawer || !loaded || refreshing) return;
      refreshing = true;
      try {
        const lt = !!(ui.drawer && ui.drawer.purpose === 'atlasAsset');
        const list = (await window.ts.library('list', { sure: !!say })).filter((it) => lt || !(it.builtin && it.tree));
        if (!ui.drawer) return;
        const had = new Set(items.map((x) => x.path));
        const added = list.filter((x) => !had.has(x.path));
        if (!added.length && list.length === items.length) { if (say) toast('Nothing new', { ms: 1600 }); return; }
        items = list; trees.clear(); render();
        if (added.length) flashTiles(added.map((x) => x.path));
        else if (say) toast('Nothing new', { ms: 1600 });
      } finally { refreshing = false; }
    }
    window.addEventListener('focus', () => { if (ui.drawer) refresh(false); });
    if (window.ts.onEvent) window.ts.onEvent((e) => { if (e && e.kind === 'library' && e.action === 'list' && ui.drawer) refresh(false); }); // (Glinn 25 Dec 2026: the library was walked again in the background and something differs)
    // 4.11: the folders of a category, with how many files each holds (its subfolders' too) and a few to show on its card
    const trees = new Map();
    function treeOf(cat) {
      if (trees.has(cat)) return trees.get(cat);
      const root = { name: '', key: '', kids: new Map(), n: 0, own: 0, sample: [] };
      for (const it of items) {
        if (it.cat !== cat) continue;
        let node = root; root.n++;
        for (const d of foldersOf(it)) {
          let k = node.kids.get(d);
          if (!k) { k = { name: d, key: node.key ? `${node.key}/${d}` : d, kids: new Map(), n: 0, own: 0, sample: [], pack: d.startsWith('Pack: ') }; node.kids.set(d, k); }
          k.n++;
          if (k.sample.length < 4 && it.kind !== 'audio') k.sample.push(it);
          node = k;
        }
        node.own++;
      }
      trees.set(cat, root);
      return root;
    }
    function nodeAt(cat, key) {
      let node = treeOf(cat);
      for (const seg of (key || '').split('/').filter(Boolean)) { node = node.kids.get(seg); if (!node) return null; }
      return node;
    }
    const sortKids = (node) => [...node.kids.values()].sort((a, b) => (a.pack - b.pack) || a.name.localeCompare(b.name, undefined, { numeric: true }));

    const PURPOSE = {
      newMap: 'Pick a map to add it to this chapter',
      atlasMap: 'Pick the picture of the world or regional map', // Beta 3.11: the Cartographer
      atlasAsset: 'Pick what should lie on the world map', // Beta 3.12: the Map table
      replace: 'Pick a new background for this map',
      place: 'Pick what to place where you clicked',
      ambience: 'Pick the ambience for this chapter',
      brush: 'Pick an asset to place on the map',
      spawn: 'Pick the assets that spawn in',
      tokenBrush: 'Pick a token, then click the map to drop it (again and again)',
      mapSound: 'Pick a sound to play while this map is on the table',
      fight: 'Pick the fight music for this chapter',
      talk: 'Pick a portrait to bring into the conversation',
      addToken: 'Pick a token to put in the middle of the map',
      tile: 'Pick a floor tile to draw with',
      groundTile: 'Pick a tile for the ground under the map',
      groundPic: 'Pick a picture for the ground under the map',
    };
    const purposeText = (p) => (p && p.startsWith('sfx:') ? `Pick a sound for ${(FXDATA.SKINS[p.slice(4)] || {}).label || ''} ${FXDATA.current().areas.many}`
      : p && p.startsWith('moment:') ? `Pick a sound for the ${((Moments.BY[p.slice(7)] || {}).label || 'screen effect').toLowerCase()}`
      : p && p.startsWith('trigger:') ? `Pick a ${p.startsWith('trigger:sound:') ? 'sound' : 'handout'} for the trigger`
      : p && p.startsWith('atlasBg:') ? PURPOSE.replace : p && p.startsWith('atlasLead:') ? PURPOSE.atlasMap : PURPOSE[p]); // (YG11; YP5: a new picture for a world map; YP11)
    // which section new files from the PC belong to, for what is being picked
    const catFor = (p) => {
      if (!p) return null;
      if (p === 'newMap' || p === 'replace' || p === 'atlasMap' || p === 'groundPic' || p.startsWith('atlasBg:') || p.startsWith('atlasLead:')) return 'maps';
      if (p === 'groundTile') return 'tiles';
      if (p === 'place' || p === 'addToken' || p === 'tokenBrush') return 'tokens';
      if (p === 'brush' || p === 'atlasAsset' || p === 'spawn') return 'assets';
      if (p === 'talk') return 'portraits';
      if (p === 'tile') return 'tiles';
      if (p === 'ambience' || p === 'mapSound' || p === 'placeSound' || p === 'fight' || p.startsWith('sfx:') || p.startsWith('moment:') || p.startsWith('trigger:sound:')) return 'sounds';
      if (p.startsWith('trigger:handout:')) return 'handouts';
      return null;
    };

    // where the open folder lies in the library, as a path from its root (null: no folder is open)
    function folderRel() {
      const key = folderNow();
      if (!key) return null;
      const want = key.split('/').length;
      for (const it of items) {
        if (it.cat !== lib.cat || !it.rel) continue;
        const f = foldersOf(it);
        if (f.length < want || f.slice(0, want).join('/') !== key) continue;
        const dirs = String(it.rel).split('/').slice(0, -1);
        if (dirs.length < f.length - want) continue;
        return dirs.slice(0, dirs.length - (f.length - want)).join('/') || null;
      }
      return null;
    }
    // a small question as a menu, at the Add button or where files were dropped (at: { x, y }) → the value picked, or null
    function askAt(header, rows, at) {
      return new Promise((resolve) => {
        const b = $('.lib-add', D());
        const r = b ? b.getBoundingClientRect() : { left: 200, bottom: 80 };
        let said = false;
        const say = (v) => { if (said) return; said = true; clearInterval(watch); resolve(v); };
        UI.openMenu(at ? at.x : r.left, at ? at.y : r.bottom + 4, [{ header }, ...rows.map((o) => ({ icon: o.icon, label: o.label, action: () => say(o.id) }))]);
        const watch = setInterval(() => { if (!UI.menuOpen()) setTimeout(() => say(null), 80); }, 150);
      });
    }
    // what kind of thing the files are, asked at the Add button (YR31: also at a drop, with Party and Tiles)
    const askKind = (at, pack = true) => askAt('What are they?', [...CATS.filter((c) => c.id !== 'all'),
      ...(pack ? [{ id: 'packFolder', icon: 'package', label: 'A whole folder (pack)' }] : [])], at); // (YR13)
    // YR30: sounds go to Ambience, Music or the Soundboard's own folder, as the GM says
    const askSound = (at) => askAt('What are they?', [{ id: 'Audio/Ambience', icon: 'book-2', label: 'Ambience' }, { id: 'Audio/Music', icon: 'music', label: 'Music' },
      { id: 'Audio/SFX', icon: 'player-play', label: 'Sound effect' }], at);
    // ---------- Add from PC: files from anywhere are copied into the library, then used ----------
    async function addFromPc(files, at) {
      const d = ui.drawer || {};
      let cat = catFor(d.purpose) || (lib.cat !== 'all' ? lib.cat : null);
      if (!cat && files && files.length && ctx.classifyCat) { // (YR20: files dropped on the Library are guessed as on the map, when they all agree)
        const cats = await Promise.all(files.map((f) => ctx.classifyCat(f).catch(() => null)));
        if (cats[0] && cats.every((c) => c === cats[0])) cat = cats[0];
        // YR31: pictures and videos the guess does not agree on are asked about, as at the Add button (they went to Maps);
        // a folder or a zip still goes whole into Packs
        else if (cats.every(Boolean) && !files.every((f) => /\.(mp3|ogg|opus|wav|flac|m4a)$/i.test(f))) { cat = await askKind(at, false); if (!cat) return null; }
      }
      if (!cat && files && files.length) cat = files.every((f) => /\.(mp3|ogg|opus|wav|flac|m4a)$/i.test(f)) ? 'sounds' : 'maps';
      // UI audit VJ3: in "All" the button asks what the files are (they all went to Maps); inside a folder they land
      // in that folder (inside "Tokens › Goblins" they landed in Tokens)
      if (!cat && !files) { cat = await askKind(); if (!cat) return null; }
      let folder = d.purpose === 'ambience' || d.purpose === 'mapSound' || d.purpose === 'placeSound' ? 'Audio/Ambience' : d.purpose === 'fight' ? 'Audio/Music' : (!d.purpose && cat === lib.cat ? folderRel() : null); // (YR30: a map's sound is an ambience)
      if (cat === 'sounds' && !folder && !d.purpose) { folder = await askSound(at); if (!folder) return null; } // (YR30: music landed on the Soundboard)
      const r = await UI.withLoader('Adding to the library …', () => window.ts.library('import', { files: files || undefined, cat: cat || 'maps', folder }), 1500); // (UI audit VJ7: big files take a while)
      if (!r || !r.ok) { if (r && r.error) toast(r.error, { kind: 'error' }); return null; }
      if (r.lost) toast(r.lost, { kind: 'error' });
      await reload();
      // YR13: a folder or a zipped pack went whole into Packs: what came in, by kind
      for (const p of r.packs || []) {
        const parts = CATS.filter((c) => p.counts[c.id]).map((c) => `${p.counts[c.id]} ${c.label}`);
        toast(`Pack: ${p.name}: ${parts.length ? parts.join(', ') : 'nothing usable'}`);
      }
      if (!r.items.length) { renderNav(); renderMain(); return null; }
      const got = r.items.map((x) => items.find((i) => i.path === x.path) || x);
      const where = got[0] ? whereOf(got[0]) : ''; // (YR45: as the Library shows it, Tokens › Goblins)
      toast(r.copied ? `${got.length === 1 ? got[0].name : `${got.length} files`} copied into ${where || 'the library'}${r.walls ? ' (with walls)' : ''}` : `${got.length === 1 ? got[0].name : `${got.length} files`} already in the library`);
      if (d.purpose && ui.drawer !== d) return got; // (audit 25 Dec 2026: Esc while the files were copied: nothing is picked any more; the file was used as at a plain click, a new map or a sound on the table)
      if (d.purpose === 'newMap') {
        for (const it of got.filter((x) => x.cat === 'maps')) await cmd('map.add', { chapterId: d.chapterId || (ctx.viewChapter() || {}).id, path: it.path, index: d.index });
        done(null);
      } else if (d.purpose === 'atlasMap') {
        for (const it of got.filter((x) => x.cat === 'maps')) await cmd('atlas.add', { path: it.path });
        done(null);
      } else if (d.purpose && d.purpose.startsWith('atlasLead:') && got[0]) { use(got.find((x) => x.cat === 'maps') || got[0]);
      } else if (d.purpose && got[0]) use(got[0]);
      else flashTiles(got.map((x) => x.path));
      return got;
    }
    function flashTiles(paths, stay) { // (stay: the card was just clicked, so it is in view: the list does not move)
      requestAnimationFrame(() => {
        for (const el of D().querySelectorAll('.lt')) if (paths.includes(el.dataset.path)) { el.classList.add('flash'); if (!stay) el.scrollIntoView({ block: 'nearest' }); setTimeout(() => el.classList.remove('flash'), 1700); }
      });
    }
    // files dragged in from Explorer onto the library
    function bindFileDrop(box) {
      box.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; box.classList.add('drop-files'); } });
      box.addEventListener('dragleave', (e) => { if (!box.contains(e.relatedTarget)) box.classList.remove('drop-files'); });
      box.addEventListener('drop', (e) => {
        if (![...e.dataTransfer.types].includes('Files')) return;
        e.preventDefault(); e.stopPropagation();
        box.classList.remove('drop-files');
        const files = [...e.dataTransfer.files].map((f) => window.ts.pathForFile(f)).filter(Boolean);
        if (files.length) addFromPc(files, { x: e.clientX, y: e.clientY });
      });
    }

    // ---------- skeleton ----------
    let typeT = null;
    function build() {
      const d = D();
      look = null;
      d.innerHTML = '';
      d.classList.toggle('full', lib.full);
      const input = h('input', { class: 'lib-search', type: 'search', placeholder: 'Search: cave night goblin', value: lib.query, 'aria-label': 'Search the library', spellcheck: 'false' });
      // YR26: the list follows the typing a moment later (each letter rebuilt every picture)
      const typed = () => { clearTimeout(typeT); typeT = null; renderMain(); renderNav(); };
      input.addEventListener('input', () => { fresh = false; lib.query = input.value; limit = 160; clearTimeout(typeT); typeT = setTimeout(typed, 120); });
      input.addEventListener('focus', () => { if (fresh) input.select(); }); // (YR3: the first key after opening replaces an old search)
      input.addEventListener('keydown', (e) => { if (e.key === 'Escape' && input.value) { e.stopPropagation(); input.value = ''; lib.query = ''; typed(); } });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && typeT) typed(); if (e.key === 'Enter' && firstHit) { e.preventDefault(); e.stopPropagation(); press(firstHit); } }); // (YR12: Enter takes the best match)
      d.append(...[
        h('div', { class: 'drawer-head' }, iconEl('photo'), h('span', { class: 'pop-title' }, 'Library'), UI.helpTip('Library'), input, // (YR49: a "?" like every panel)
          h('button', { class: 'btn small lib-add', 'aria-label': 'Add from PC', 'data-tip': 'Add files from this computer (or drop them here)', onclick: () => addFromPc() }, iconEl('folder-plus'), 'Add from PC'),
          h('button', { class: 'icon-btn', 'aria-label': 'Refresh', 'data-tip': 'Look for new files', onclick: () => refresh(true) }, iconEl('refresh')),
          h('button', { class: 'icon-btn', 'aria-label': 'Library folder', 'data-tip': 'Open the library folder', onclick: () => window.ts.library('open') }, iconEl('folder')),
          h('button', { class: 'icon-btn lib-full-btn', 'aria-label': 'Full screen', 'data-tip': lib.full ? 'Back to the side' : 'Full screen', 'data-key': 'Shift L', onclick: () => setFull(!lib.full) }, iconEl(lib.full ? 'arrows-minimize' : 'arrows-maximize')),
          h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', 'data-key': 'Esc', onclick: cancel }, iconEl('x'))),
        ui.drawer && ui.drawer.purpose ? h('div', { class: 'drawer-purpose' }, h('span', { class: 'grow' }, purposeText(ui.drawer.purpose)),
          h('button', { class: 'btn small ghost drawer-cancel', 'data-key': 'Esc', onclick: cancel }, iconEl('arrow-back-up'), 'Cancel')) : null, // (YR47: Cancel in every pick)
        h('div', { class: 'lib-body' }, h('nav', { class: 'lib-nav', 'aria-label': 'Library sections' }), h('div', { class: 'lib-main' }, h('div', { class: 'lib-chips' }), h('div', { class: 'lib-content' }))),
        h('div', { class: 'lib-tray' })].filter(Boolean));
      const content = $('.lib-content', d);
      content.addEventListener('scroll', () => { if (loaded && !restoring) lib.scroll[viewKey()] = content.scrollTop; }, { passive: true });
      bindTrayDrop($('.lib-tray', d));
      if (!d.dataset.fileDrop) { d.dataset.fileDrop = '1'; bindFileDrop(d); }
    }
    function render() { if (!ui.drawer) return; renderNav(); renderMain(); renderTray(); renderPicks(); }
    // (YR47) Shift L and the button: full screen and back to the side
    function setFull(on) { if (!ui.drawer) { open({ full: on }); return; } lib.full = !!on; build(); render(); }

    // ---------- scope: which items are we looking at ----------
    const inCat = (it, cat) => cat === 'all' || it.cat === cat;
    function shelfItems(id) {
      if (id === 'fav') return items.filter((it) => it.fav);
      if (id === 'recent') return items.filter((it) => it.recent >= 0).sort((a, b) => a.recent - b.recent);
      if (id === 'campaign') return items.filter((it) => it.inCampaign);
      if (id === 'fits') return fits();
      if (id === 'packs') return items.filter((it) => it.pack);
      return items;
    }
    // things that share words with the map being edited (its name, chapter, background)
    function fits() {
      const s = S();
      if (!s || !s.map) return [];
      const ch = s.campaign && s.campaign.chapters.find((c) => c.maps.some((m) => m.id === s.map.id));
      const ctxWords = new Set([...words(s.map.name), ...(ch ? words(ch.name) : []), ...(s.map.bg ? words((s.map.bg.rel || s.map.bg.name || '').replace(/\.[^.]+$/, '')) : [])]);
      if (!ctxWords.size) return [];
      return items.map((it) => ({ it, score: tagsOf(it).filter((w) => ctxWords.has(w)).length }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || (b.it.fav - a.it.fav) || ((a.it.recent < 0 ? 99 : a.it.recent) - (b.it.recent < 0 ? 99 : b.it.recent)))
        .map((x) => x.it);
    }
    function matches(it) {
      // (UI audit VJ2: what was typed is what is looked for. Words under three letters, numbers and common words were
      // dropped from the search: "go" showed everything, "42" and "map" never filtered)
      const q = lower(lib.query).split(GAP).filter(Boolean);
      if (q.length) { const t = tagsOf(it); const n = lower(it.name); const where = lower(it.rel); if (!q.every((w) => n.includes(w) || t.some((x) => x.startsWith(w)) || (w.length > 2 && where.includes(w)))) return false; }
      if (lib.tags.length && !lib.tags.every((w) => tagsOf(it).includes(w))) return false;
      if (lib.kind && it.kind !== lib.kind) return false;
      return true;
    }
    // YR12: how well a file's name fits the search: the whole name, the name's start, a word's start, anywhere
    let firstHit = null;
    function hitScore(it, q) {
      const n = lower(it.name); const ws = q.split(GAP).filter(Boolean);
      if (!ws.length) return 0;
      if (n === q) return 4;
      if (n.startsWith(q)) return 3;
      const nw = n.split(GAP).filter(Boolean);
      if (ws.every((w) => nw.some((x) => x.startsWith(w)))) return 2;
      return ws.every((w) => n.includes(w)) ? 1 : 0;
    }
    const scopeItems = () => (lib.shelf ? shelfItems(lib.shelf) : items).filter((it) => inCat(it, lib.cat));

    // ---------- navigation ----------
    function renderNav() {
      const nav = $('.lib-nav', D());
      if (!nav) return;
      nav.innerHTML = '';
      const navBtn = (o, active, count, onclick) => h('button', { class: `lib-nav-btn ${active ? 'on' : ''} ${count === 0 && o.id !== 'all' ? 'empty' : ''}`, onclick, 'aria-pressed': String(active) },
        iconEl(o.icon), h('span', { class: 'grow' }, o.label), h('b', {}, count == null ? '' : String(count)));
      for (const c of CATS) {
        const n = c.id === 'all' ? items.length : items.filter((it) => it.cat === c.id).length;
        const here = !lib.shelf && lib.cat === c.id;
        // 4.11: a click on the open category goes back to its top; another category opens where it was left
        nav.append(navBtn(c, here && !folderNow(), loaded ? n : null, () => { lib.kind = null; if (here) goFolder(c.id, ''); else { const k = lib.folders[c.id] || ''; goFolder(c.id, loaded && k && !nodeAt(c.id, k) ? '' : k); } }));
        if (here && c.id !== 'all' && loaded) nav.append(folderTree(c.id));
      }
      nav.append(h('div', { class: 'lib-nav-sep' }, 'Shelves'));
      for (const sh of SHELVES) {
        const n = shelfItems(sh.id).length;
        nav.append(navBtn(sh, lib.shelf === sh.id, loaded ? n : null, () => { lib.shelf = sh.id; lib.cat = 'all'; lib.tags = []; lib.kind = null; limit = 160; render(); }));
      }
      // (YR37) files the campaign uses that moved or went: the same Missing files list as the chapter menu's
      const miss = ui.missingCount || 0;
      if (miss && ctx.openMissing) nav.append(h('button', { class: 'lib-nav-btn lib-nav-miss', onclick: () => ctx.openMissing() }, iconEl('file-search'), h('span', { class: 'grow' }, 'Missing'), h('b', {}, String(miss))));
    }
    function renderNavSoon() { if (ui.drawer) renderNav(); }

    // 4.11: the folders of the open category as a tree (opened down to where you are)
    function folderTree(cat) {
      const box = h('div', { class: 'lib-tree' });
      const cur = folderNow();
      const open = lib.open[cat] || (lib.open[cat] = new Set());
      const add = (node, depth) => {
        for (const k of sortKids(node)) {
          const has = k.kids.size > 0;
          const isOpen = open.has(k.key) || cur === k.key || cur.startsWith(`${k.key}/`);
          const row = h('div', { class: `lib-tree-row ${cur === k.key ? 'on' : ''}`, style: `--d:${depth}`, role: 'button', tabindex: '0', /* (YS26.2: no path drawn as a key cap) */ 'data-tip-side': 'right',
            onpointerover: (e) => { const n = e.currentTarget.querySelector('.grow'); if (n && n.scrollWidth > n.clientWidth + 1) e.currentTarget.dataset.tip = k.key.replace(/\//g, ' › ').replace(/Pack: /g, ''); else delete e.currentTarget.dataset.tip; }, // (YR47: a tip only when the name is cut)
            onclick: () => goFolder(cat, k.key), onkeydown: (e) => { if (e.key === 'Enter') goFolder(cat, k.key); } },
          has ? h('button', { class: `lib-tree-tw ${isOpen ? 'open' : ''}`, 'aria-label': isOpen ? 'Fold' : 'Unfold', onclick: (e) => { e.stopPropagation(); if (isOpen) { open.delete(k.key); if (cur.startsWith(`${k.key}/`)) goFolder(cat, k.key); else renderNav(); } else { open.add(k.key); renderNav(); } } }, iconEl('chevron-right')) : h('span', { class: 'lib-tree-tw none' }),
          iconEl(k.pack ? 'package' : 'folder'), h('span', { class: 'grow' }, k.pack ? k.name.slice(6) : k.name), h('b', {}, String(k.n)));
          box.append(row);
          if (has && isOpen) add(k, depth + 1);
        }
      };
      add(treeOf(cat), 0);
      return box;
    }

    // ---------- chips: animated or still (4.11: the word tags are gone; folders and search find things) ----------
    function renderChips(scope) {
      const box = $('.lib-chips', D());
      box.innerHTML = '';
      const chip = (label, on, onclick, icon) => h('button', { class: `chip ${on ? 'on' : ''}`, onclick }, icon ? iconEl(icon) : null, label);
      if (lib.shelf === 'recent' && shelfItems('recent').length) box.append(chip('Clear', false, () => forgetRecent(shelfItems('recent')), 'x')); // (YR45)
      if (lib.cat === 'maps' || lib.cat === 'overlays') {
        box.append(chip('Animated', lib.kind === 'video', () => { lib.kind = lib.kind === 'video' ? null : 'video'; renderMain(); }, 'player-play'),
          chip('Still', lib.kind === 'image', () => { lib.kind = lib.kind === 'image' ? null : 'image'; renderMain(); }, 'photo'));
      }
      box.hidden = !box.children.length;
    }

    // ---------- content ----------
    let restoring = false;
    function renderMain() {
      fillMain();
      const c = $('.lib-content', D());
      if (!c || !loaded) return;
      restoring = true; c.scrollTop = lib.scroll[viewKey()] || 0; // (YR27)
      requestAnimationFrame(() => { restoring = false; });
    }
    function fillMain() {
      durQueue.length = 0; // (audit 25 Dec 2026: the rows drawn before are gone: their lengths were still read first, one file after the other)
      const content = $('.lib-content', D());
      if (!content) return;
      content.innerHTML = '';
      stopHoverVideos();
      firstHit = null;
      if (!loaded) { content.append(UI.loader('Reading your library …')); return; }
      const scope = scopeItems();
      renderChips(scope);
      const list = scope.filter(matches);
      const overview = lib.cat === 'all' && !lib.shelf && !lib.query.trim() && !lib.tags.length;
      if (overview) { renderOverview(content); return; }
      if (!list.length) {
        // YR25: the way out: the hits in the rest of the library, Clear search; an empty category: Add from PC first
        const searching = !!(lib.query || lib.tags.length);
        const narrow = lib.cat !== 'all' || !!lib.shelf;
        const where = lib.shelf ? (SHELVES.find((x) => x.id === lib.shelf) || {}).label : CAT_LABEL[lib.cat];
        const elsewhere = searching && narrow ? items.filter(matches).length : 0;
        const clear = () => { lib.query = ''; lib.tags = []; const inp = $('.lib-search', D()); if (inp) inp.value = ''; renderMain(); renderNav(); };
        content.append(h('div', { class: 'drawer-empty' },
          h('p', {}, searching ? (narrow ? `Nothing in ${where}.` : 'Nothing matches.') : lib.shelf === 'fav' ? 'Star things to keep them here.' : lib.shelf === 'fits' ? 'Nothing shares a word with this map yet.' : 'Nothing here yet.'),
          elsewhere ? h('button', { class: 'btn primary', onclick: () => { lib.cat = 'all'; lib.shelf = null; lib.kind = null; limit = 160; render(); } }, iconEl('search'), `${elsewhere} in all the library`) : null,
          searching ? h('button', { class: 'btn', onclick: clear }, iconEl('x'), 'Clear search') : null,
          searching || lib.shelf ? null : h('button', { class: 'btn primary', onclick: () => addFromPc() }, iconEl('folder-plus'), 'Add from PC'),
          searching || lib.shelf ? null : h('button', { class: 'btn', onclick: () => window.ts.library('open') }, iconEl('folder'), 'Open the library folder')));
        return;
      }
      // 4.11: a category without a search: its folders, browsed (a path, the subfolders as cards, the files in this one)
      const q = lib.query.trim();
      if (lib.cat !== 'all' && !lib.shelf && !q) { renderFolder(content, list); return; }
      if (lib.shelf === 'packs' && !q) { renderPacks(content, list); return; }
      // a search (or a shelf): headings by folder (a click goes there); in All by category and folder
      // YR12: the best matches first, in a row of their own; Enter in the search takes the first
      const ql = q.toLowerCase();
      const best = ql ? list.map((it) => ({ it, s: hitScore(it, ql) })).filter((x) => x.s >= 2)
        .sort((a, b) => b.s - a.s || a.it.name.length - b.it.name.length).slice(0, 6).map((x) => x.it) : [];
      if (best.length) {
        content.append(h('div', { class: 'lib-group lib-best' }, iconEl('search'), 'Best', h('span', {}, String(best.length))));
        content.append(tilesFor(best, false, false));
      }
      const inBest = new Set(best);
      const groups = new Map();
      for (const it of list) {
        if (inBest.has(it)) continue; // (each file once: the best ones only in their row)
        const key = q || lib.cat !== 'all' ? `${it.cat}|${dirKey(foldersOf(it))}` : it.cat;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(it);
      }
      const keys = [...groups.keys()];
      const catIdx = (k) => CATS.findIndex((c) => c.id === k.split('|')[0]);
      keys.sort((a, b) => catIdx(a) - catIdx(b) || (q ? 0 : a.localeCompare(b, undefined, { numeric: true })));
      let shown = 0;
      for (const key of keys) {
        if (shown >= limit) break;
        const g = groups.get(key).slice(0, Math.max(0, limit - shown));
        shown += g.length;
        const [cat, dk] = key.split('|');
        if (dk == null) content.append(h('div', { class: 'lib-group' }, iconEl(CAT_ICON[cat]), CAT_LABEL[cat], h('span', {}, String(groups.get(key).length))));
        else {
          const path = [lib.cat === 'all' ? CAT_LABEL[cat] : null, ...dk.split('/').filter(Boolean)].filter(Boolean);
          content.append(h('button', { class: 'lib-group lib-group-go', 'data-tip': 'Open this folder', onclick: () => { lib.query = ''; const inp = $('.lib-search', D()); if (inp) inp.value = ''; goFolder(cat, dk); } },
            iconEl(lib.cat === 'all' ? CAT_ICON[cat] : 'folder'), path.length ? path.join(' › ') : CAT_LABEL[cat], h('span', {}, String(groups.get(key).length))));
        }
        content.append(tilesFor(g, false, dk != null && dk !== ''));
      }
      if (list.length - best.length > shown) content.append(h('button', { class: 'btn wide', onclick: () => { limit += 400; renderMain(); } }, `Show ${list.length - best.length - shown} more`));
      firstHit = q ? best[0] || (groups.get(keys[0]) || [])[0] || null : null;
    }
    // YR15: the Packs shelf: one heading per pack, its files under kind headings (a click on one opens that folder)
    function renderPacks(content, list) {
      const packs = new Map();
      for (const it of list) { if (!packs.has(it.pack)) packs.set(it.pack, []); packs.get(it.pack).push(it); }
      let shown = 0;
      for (const name of [...packs.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
        if (shown >= limit) break;
        const all = packs.get(name);
        content.append(h('div', { class: 'lib-group lib-pack-head' }, iconEl('package'), name, h('span', {}, String(all.length))));
        for (const c of CATS) {
          const g = all.filter((it) => it.cat === c.id);
          if (!g.length || shown >= limit) continue;
          const part = g.slice(0, Math.max(0, limit - shown)); shown += part.length;
          content.append(h('button', { class: 'lib-group lib-group-go lib-pack-kind', 'data-tip': 'Open this folder', onclick: () => goFolder(c.id, `Pack: ${name}`) }, iconEl(c.icon), c.label, h('span', {}, String(g.length))));
          content.append(tilesFor(part, false, true));
        }
      }
      if (list.length > shown) content.append(h('button', { class: 'btn wide', onclick: () => { limit += 400; renderMain(); } }, `Show ${list.length - shown} more`));
    }
    // 4.11: one folder of a category: where you are (each step a link back), its subfolders as cards with a few of
    // their files, then its own files; "All N inside" shows everything below it under folder headings
    function renderFolder(content, list) {
      const cat = lib.cat;
      let key = folderNow();
      let node = nodeAt(cat, key);
      if (!node) { key = ''; node = treeOf(cat); }
      const segs = key.split('/').filter(Boolean);
      const crumbs = h('div', { class: 'lib-crumbs' }, // (YR47: its own name; lib-path is a settings field's style)
        h('button', { class: `lib-crumb ${segs.length ? '' : 'on'}`, onclick: () => goFolder(cat, '') }, iconEl(CAT_ICON[cat]), CAT_LABEL[cat]),
        ...segs.flatMap((sg, i) => [iconEl('chevron-right', 'lib-crumb-sep'), h('button', { class: `lib-crumb ${i === segs.length - 1 ? 'on' : ''}`, onclick: () => goFolder(cat, segs.slice(0, i + 1).join('/')) }, sg.replace(/^Pack: /, ''))]),
        node.kids.size ? h('button', { class: `chip lib-deep ${lib.deep ? 'on' : ''}`, 'data-tip': lib.deep ? 'Back to the folders' : 'Every file in here and in its folders, under headings',
          onclick: () => { lib.deep = !lib.deep; limit = 160; renderMain(); } }, iconEl(lib.deep ? 'folder' : 'layout-grid'), lib.deep ? 'Folders' : `All ${node.n} inside`) : null);
      content.append(crumbs);
      const below = list.filter((it) => { const d = foldersOf(it); return segs.every((sg, i) => d[i] === sg); });
      if (lib.deep && node.kids.size) {
        const groups = new Map();
        for (const it of below) { const k = dirKey(foldersOf(it)); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
        let shown = 0;
        for (const k of [...groups.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
          if (shown >= limit) break;
          const g = groups.get(k).slice(0, Math.max(0, limit - shown)); shown += g.length;
          const rest = k.split('/').slice(segs.length).filter(Boolean);
          content.append(h('button', { class: 'lib-group lib-group-go', 'data-tip': 'Open this folder', onclick: () => goFolder(cat, k) }, iconEl('folder'), rest.length ? rest.join(' › ').replace(/Pack: /g, '') : 'In this folder', h('span', {}, String(groups.get(k).length))));
          content.append(tilesFor(g, false, true));
        }
        if (below.length > shown) content.append(h('button', { class: 'btn wide', onclick: () => { limit += 400; renderMain(); } }, `Show ${below.length - shown} more`));
        return;
      }
      const kids = sortKids(node);
      if (kids.length) content.append(h('div', { class: `lib-folders ${cat === 'sounds' ? 'lf-rows' : ''}` }, ...kids.map((k) => folderCard(cat, k)))); // (YR46: sound folders as compact rows)
      const own = below.filter((it) => foldersOf(it).length === segs.length);
      if (own.length) {
        if (kids.length) content.append(h('div', { class: 'lib-group' }, iconEl('folder'), segs.length ? `In ${segs[segs.length - 1].replace(/^Pack: /, '')}` : `In ${CAT_LABEL[cat]}`, h('span', {}, String(own.length))));
        content.append(tilesFor(own.slice(0, limit), false, segs.length > 0));
        if (own.length > limit) content.append(h('button', { class: 'btn wide', onclick: () => { limit += 400; renderMain(); } }, `Show ${own.length - limit} more`));
      } else if (!kids.length) content.append(h('div', { class: 'drawer-empty' }, h('p', {}, lib.kind ? 'Nothing like that in here.' : 'Nothing in this folder.')));
    }
    function folderCard(cat, node) {
      const pics = node.sample.slice(0, 4);
      const go = () => goFolder(cat, node.key);
      const el = h('div', { class: 'lf-card', role: 'button', tabindex: '0', 'aria-label': `Folder ${node.name}`, onclick: go, onkeydown: (e) => { if (e.key === 'Enter') go(); } },
        cat === 'sounds' ? null : h('span', { class: `lf-mosaic n${pics.length}` }, ...(pics.length ? pics.map((it) => h('span', { class: `lf-pic ${cat === 'tokens' || cat === 'party' ? 'round' : ''}` }, Thumbs.img(it.path, it.kind, it.thumb))) : [iconEl(cat === 'sounds' ? 'music' : 'folder')])),
        h('span', { class: 'lf-name' }, iconEl(node.pack ? 'package' : 'folder'), h('span', { class: 'ellipsis' }, node.pack ? node.name.slice(6) : node.name), h('b', {}, String(node.n))));
      // drop library files onto it? (not yet): the card is a way in
      return el;
    }
    // "All" without a search: shelves first, then a row of each category
    function renderOverview(content) {
      const row = (title, icon, list, more) => {
        if (!list.length) return;
        content.append(h('div', { class: 'lib-group' }, iconEl(icon), title, h('span', {}, String(list.length)),
          more ? h('button', { class: 'lib-more', onclick: more }, 'All', iconEl('chevron-right')) : null));
        content.append(tilesFor(list.slice(0, lib.full ? 24 : 12), true));
      };
      requestAnimationFrame(() => { // (YR47) as many tiles as fill one line
        for (const g of content.querySelectorAll('.lib-tiles.compact .lib-grid:not(.g-sounds)')) {
          const cols = getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length;
          if (cols > 0) while (g.children.length > cols) g.lastElementChild.remove();
        }
      });
      // (YR47) the usual things first; each row one whole line of tiles
      row('Recent', 'clock', shelfItems('recent'), () => { lib.shelf = 'recent'; render(); });
      row('Starred', 'star', shelfItems('fav'), () => { lib.shelf = 'fav'; render(); });
      row('This campaign', 'book-2', shelfItems('campaign'), () => { lib.shelf = 'campaign'; render(); });
      row('Fits this map', 'wand', fits(), () => { lib.shelf = 'fits'; render(); });
      for (const c of CATS.slice(1)) row(c.label, c.icon, items.filter((it) => it.cat === c.id), () => goFolder(c.id, '')); // (YR47: the top of the category)
      if (!items.length) content.append(h('div', { class: 'drawer-empty' }, h('p', {}, 'Your library is empty.'), h('button', { class: 'btn', onclick: () => window.ts.library('open') }, iconEl('folder'), 'Open the library folder')));
    }

    // tiles for a mixed or single-category list; maps become variant stacks
    function tilesFor(list, compact, short) {
      const wrap = h('div', { class: `lib-tiles ${compact ? 'compact' : ''}` });
      const runs = [];
      for (const it of list) {
        const last = runs[runs.length - 1];
        if (last && last.cat === it.cat) last.items.push(it); else runs.push({ cat: it.cat, items: [it] });
      }
      for (const r of runs) {
        const grid = h('div', { class: `lib-grid g-${r.cat}` });
        if (r.cat === 'maps') for (const st of stackMaps(r.items)) grid.append(mapCard(st));
        else if (r.cat === 'sounds') for (const it of r.items) grid.append(soundRow(it, short));
        else for (const it of r.items) grid.append(tile(it, short));
        wrap.append(grid);
      }
      return wrap;
    }

    // ---------- tiles ----------
    // 2.2: Ctrl-click tokens and portraits to pick several, then put them on this chapter's Ready list at once
    const picked = new Map(); // path -> item
    let shrunk = false; // (YR47) full screen stepped aside for a drag
    function togglePick(it, el) {
      if (picked.has(it.path)) picked.delete(it.path); else picked.set(it.path, it);
      for (const x of D().querySelectorAll('.lt.lt-tokens, .lt.lt-portraits')) if (x.dataset.path === it.path) x.classList.toggle('picked', picked.has(it.path)); // (it may show twice)
      el.classList.toggle('picked', picked.has(it.path));
      renderPicks();
    }
    function renderPicks() {
      const d = D();
      let bar = $('.lib-picks', d);
      if (!picked.size) { if (bar) bar.remove(); return; }
      if (!bar) { bar = h('div', { class: 'lib-picks' }); const body = $('.lib-body', d); if (body) body.before(bar); else d.append(bar); }
      const ch = ctx.ready.chapter();
      bar.replaceChildren(h('span', { class: 'grow' }, `${picked.size} picked`),
        h('button', { class: 'btn small primary', disabled: !ch, 'data-tip': ch ? null : 'Open a map first', onclick: async () => {
          const list = [...picked.values()];
          for (const kind of ctx.ready.KINDS) { const these = list.filter((x) => ctx.ready.kindOf(x.cat) === kind && x.cat !== 'maps'); if (these.length) await ctx.ready.add(kind, these); }
          clearPicks();
        } }, iconEl('checklist'), h('span', {}, `Ready for ${ch ? ch.name : 'this chapter'}`)),
        h('button', { class: 'btn small ghost', onclick: clearPicks }, 'Clear'));
    }
    function clearPicks() {
      picked.clear();
      for (const el of D().querySelectorAll('.lt.picked')) el.classList.remove('picked');
      renderPicks();
    }
    function common(el, it) {
      el.draggable = true;
      el.dataset.path = it.path;
      if (!el._lt) el._lt = it; // (YR1, YR4: what Space and the arrows find on a focused card)
      if (ui.drawer && ui.drawer.purpose && !actionFor(it, ui.drawer.purpose)) el.classList.add('lt-off'); // (YR2: cannot answer the pick)
      if (it.cat !== 'maps') { // (Prototype 26: anything but a map can go on the Ready list)
        if (picked.has(it.path)) el.classList.add('picked');
        // a Ctrl-click picks it (instead of using it)
        el.addEventListener('click', (e) => { if (e.ctrlKey || e.metaKey) { e.stopImmediatePropagation(); e.preventDefault(); togglePick(it, el); } }, true);
      }
      // (YR46) the tip names where it lies, under the tile, and only when its name is cut short
      el.addEventListener('pointerover', () => {
        const n = el.querySelector('.lt-name');
        if (n && n.scrollWidth > n.clientWidth + 1) el.dataset.tip = [...foldersOf(it), it.name].join(' › ').replace(/Pack: /g, '');
        else delete el.dataset.tip;
      });
      el.addEventListener('dragstart', (e) => {
        const a = { path: it.path, kind: it.kind, role: ROLE[it.cat], name: it.name, cat: it.cat };
        e.dataTransfer.setData('application/x-ts-asset', JSON.stringify(a));
        e.dataTransfer.effectAllowed = 'copy';
        UI.DragPic.start(e, a, el); // 2.6: the map shows it half see-through, true size
        document.body.classList.add('dragging-asset');
        if (lib.full) { lib.full = false; shrunk = true; setTimeout(() => D().classList.remove('full'), 0); } // (YR47: full screen steps aside so the map takes the drop)
      });
      el.addEventListener('dragend', () => { document.body.classList.remove('dragging-asset'); if (shrunk) { shrunk = false; if (ui.drawer) { build(); render(); } } });
      el.addEventListener('contextmenu', (e) => { e.preventDefault(); itemMenu(it, e.clientX, e.clientY); });
      return el;
    }
    const star = (it) => h('button', {
      class: `lib-star ${it.fav ? 'on' : ''}`, dataset: { path: it.path }, 'aria-label': it.fav ? 'Unstar' : 'Star', 'data-tip': it.fav ? 'Starred. Click to unstar' : 'Star',
      onclick: (e) => { e.stopPropagation(); setFav(it, !it.fav); },
    }, iconEl('star', it.fav ? 'fill' : ''));
    function thumbBox(it, cls) {
      const box = h('span', { class: `lt-thumb ${cls || ''}` }, it.kind === 'audio' ? iconEl('music') : Thumbs.img(it.path, it.kind, it.thumb));
      if (it.kind === 'video') {
        box.append(h('span', { class: 'lt-badge' }, iconEl('player-play')));
        hoverPlay(box, it);
      }
      if (it.walls) box.append(h('span', { class: 'lt-walls', 'data-tip': 'Comes with walls and doors' }, iconEl('wall')));
      return box;
    }
    // H1 (open point): the same tick as in the panels' lists: on the chapter's Ready list, or off it again
    function readyTick(it) {
      const ch = ctx.ready.chapter();
      if (!ch) return null;
      const on = !!ctx.ready.kindWith(it.path);
      return h('button', { class: `pl-tick lt-tick ${on ? 'on' : ''}`, dataset: { path: it.path }, 'aria-label': `Ready for ${ch.name}: ${it.name}`, 'data-tip': `Ready for ${ch.name}`,
        onclick: (e) => { e.stopPropagation(); if (ctx.ready.kindWith(it.path)) trayRemove(it.path); else trayAdd(it); } }, iconEl('check'));
    }
    function tile(it, short) {
      const weather = it.cat === 'overlays' && ctx.anchorFor(it.name) === 'table';
      const el = h('div', { class: `lt lt-${it.cat}`, role: 'button', tabindex: '0', onclick: () => press(it), onkeydown: (e) => { if (e.key === 'Enter' && e.target === el) press(it); } },
        thumbBox(it, it.cat === 'assets' || it.cat === 'portraits' || it.cat === 'handouts' ? 'checker' : ''),
        h('span', { class: 'lt-name' }, short ? shortName(it) : it.name), // (4.11: inside its folder, without the folder's name)
        weather ? h('span', { class: 'lt-tag' }, 'Weather') : null,
        star(it), readyTick(it));
      return common(el, it);
    }
    function mapCard(st) {
      const s = S();
      const cur = s && s.map && s.map.bg ? s.map.bg.path : null;
      const isCur = st.items.some((x) => x.path === cur);
      let it = st.items.find((x) => x.path === cur) || st.items[0];
      const el = h('div', { class: `lt lt-maps ${isCur ? 'is-current' : ''}`, role: 'button', tabindex: '0' });
      const fill = () => {
        el._lt = it;
        el.innerHTML = '';
        el.append(thumbBox(it), h('span', { class: 'lt-name' }, st.items[0].name)); // (YR33: the card keeps the real name)
        if (isCur) el.append(h('span', { class: 'lt-tag cur' }, 'This map'));
        if (st.items.length > 1) {
          el.append(h('span', { class: 'lt-variants' }, ...st.items.map((v) => h('button', {
            class: `lt-var ${v === it ? 'on' : ''}`, 'data-tip': isCur ? `Show ${variantOf(v).label} on this map (grid and fog stay)` : `${variantOf(v).label}`,
            onclick: (e) => { e.stopPropagation(); if (isCur && v.path !== cur) { useVariant(v); return; } it = v; fill(); },
          }, variantOf(v).label))));
        }
        el.append(star(it));
      };
      fill();
      el.addEventListener('click', () => press(it));
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === el) press(it); });
      return common(el, it);
    }
    function soundRow(it, short) {
      const play = h('button', { class: 'icon-btn lt-play', 'aria-label': `Listen to ${it.name}`, 'data-tip': 'Listen', onclick: (e) => { e.stopPropagation(); togglePreview(it, play); } }, iconEl('player-play'));
      const dur = h('span', { class: 'lt-dur' }, durations.has(it.path) ? fmtDur(durations.get(it.path)) : '');
      if (!durations.has(it.path)) queueDuration(it, dur);
      const folder = short ? '' : foldersOf(it).join(' › ').replace(/Pack: /g, ''); // (4.11: a heading names it already)
      const el = h('div', { class: 'lt lt-sounds', role: 'button', tabindex: '0', onclick: () => press(it), onkeydown: (e) => { if (e.key === 'Enter' && e.target === el) press(it); } },
        play, h('span', { class: 'lt-name grow' }, short ? shortName(it) : it.name), folder ? h('span', { class: 'lt-folder' }, folder) : null, dur, star(it));
      if (preview && preview.path === it.path) { play.replaceChildren(iconEl('player-pause')); play.classList.add('on'); preview.btn = play; } // (YR46: a redrawn list keeps the pause look)
      return common(el, it);
    }

    // ---------- previews ----------
    let hoverVideos = [];
    // (YR35) the preview starts after a short rest on the tile and fades in over the still,
    // so sweeping the mouse across a row loads nothing and never flashes black
    function hoverPlay(box, it) {
      let v = null, wait = 0;
      box.addEventListener('pointerenter', () => {
        if (v || wait) return;
        wait = setTimeout(() => {
          wait = 0;
          if (!box.isConnected) return;
          v = document.createElement('video');
          v.muted = true; v.loop = true; v.playsInline = true; v.className = 'lt-video';
          v.addEventListener('playing', () => v && v.classList.add('on'), { once: true });
          v.src = UI.pathToUrl(it.path);
          v.play().catch(() => {});
          box.append(v);
          hoverVideos.push(v);
        }, 350);
      });
      box.addEventListener('pointerleave', () => {
        clearTimeout(wait); wait = 0;
        if (v) { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); v = null; }
      });
    }
    function stopHoverVideos() { for (const v of hoverVideos) { v.pause(); v.removeAttribute('src'); } hoverVideos = []; }
    let preview = null;
    function togglePreview(it, btnEl) {
      if (preview && preview.path === it.path) { stopPreview(); return; }
      stopPreview();
      const a = new Audio(UI.pathToUrl(it.path));
      a.volume = 0.8 * (ts.testVolume ?? 1); // (the self-test plays quietly)
      a.play().catch(() => {});
      a.addEventListener('ended', stopPreview);
      preview = { path: it.path, audio: a, btn: btnEl };
      btnEl.innerHTML = '';
      btnEl.append(iconEl('player-pause'));
      btnEl.classList.add('on');
    }
    function stopPreview() {
      if (!preview) return;
      preview.audio.pause();
      if (preview.btn) { preview.btn.innerHTML = ''; preview.btn.append(iconEl('player-play')); preview.btn.classList.remove('on'); }
      preview = null;
    }
    const durations = new Map();
    const durQueue = [];
    let durBusy = false;
    const fmtDur = (s) => { if (!Number.isFinite(s)) return ''; const n = Math.round(s); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; }; // (audit 25 Dec 2026: 119.7 s read "1:60")
    function queueDuration(it, el) { durQueue.push({ it, el }); pumpDur(); }
    function pumpDur() {
      if (durBusy || !durQueue.length) return;
      durBusy = true;
      const { it, el } = durQueue.shift();
      const a = new Audio();
      a.preload = 'metadata';
      const done = () => { durations.set(it.path, a.duration); if (el.isConnected) el.textContent = fmtDur(a.duration); a.removeAttribute('src'); durBusy = false; pumpDur(); };
      a.addEventListener('loadedmetadata', done, { once: true });
      a.addEventListener('error', () => { durBusy = false; pumpDur(); }, { once: true });
      a.src = UI.pathToUrl(it.path);
    }

    // ---------- favourites, recent ----------
    async function setFav(it, on) {
      await window.ts.library('fav', { path: it.path, on });
      it.fav = on;
      // YR26: only the star itself and the counts change (it rebuilt every picture)
      for (const b of D().querySelectorAll('.lib-star')) if (b.dataset.path === it.path) b.replaceWith(star(it));
      renderNav();
    }
    // (YR45) Recent can be cleared here, one file or the whole shelf
    async function forgetRecent(list) {
      const paths = list.map((x) => x.path);
      await window.ts.library('forget', { paths });
      for (const x of items) if (paths.includes(x.path)) x.recent = -1;
      const left = items.filter((x) => x.recent >= 0).sort((a, b) => a.recent - b.recent);
      left.forEach((x, i) => { x.recent = i; });
      render();
    }
    function touch(it) {
      window.ts.library('touch', it.path);
      const r = it.recent;
      for (const x of items) if (x.recent >= 0 && (r < 0 || x.recent < r)) x.recent++;
      it.recent = 0;
    }

    // ---------- context menu ----------
    // ---------- UI audit VJ3: rename, move and delete a file of the library ----------
    // (Glinn, 25 Nov 2026: the open campaign follows a rename or a move; Delete goes to the Windows bin and asks first
    // when the open campaign uses the file. All of it happens in the main process: library.js, main.js.)
    // where a folder of a category lies in the library, from its root ("Tokens/Goblins"); a folder that exists for
    // pictures and for videos (Maps/Static, Maps/Animated): the one for this kind of file first
    function relOfFolder(cat, key, kind) {
      const want = key.split('/').length;
      let other = null;
      for (const x of items) {
        if (x.cat !== cat || !x.rel || x.builtin) continue;
        const f = foldersOf(x);
        if (f.length < want || f.slice(0, want).join('/') !== key) continue;
        const dirs = String(x.rel).split('/').slice(0, -1);
        const rel = dirs.slice(0, dirs.length - (f.length - want)).join('/');
        if (!rel) continue;
        if (x.kind === kind) return rel;
        other = other || rel;
      }
      return other;
    }
    // the category's own folder this file lies in ("Tokens", "Maps/Static", a pack's folder)
    const ownRoot = (it) => { const dirs = String(it.rel || '').split('/').slice(0, -1); return (it.pack ? dirs.slice(0, 2) : dirs.slice(0, Math.max(1, dirs.length - foldersOf(it).length))).join('/') || null; };
    const hereOf = (it) => String(it.rel || '').split('/').slice(0, -1).join('/');
    const libFail = (r) => toast((r && r.error) || "That didn't work", { kind: 'error', ms: 4000 });
    async function renameItem(it) {
      const n = await UI.askText('Name of the file', it.name, { ok: 'Rename' });
      if (!n || n.trim() === it.name) return;
      const r = await window.ts.library('rename', { path: it.path, name: n });
      if (!r || !r.ok) { libFail(r); return; }
      if (r.same) return; // (Glinn 25 Dec 2026: only its ending was typed behind the name)
      await reload();
      toast(`Renamed to ${r.name}`, { undo: async () => { const b = await window.ts.library('rename', { path: r.path, name: it.name, exact: true }); if (!b || !b.ok) libFail(b); await reload(); } });
    }
    function moveItem(it, x, y) {
      const root = ownRoot(it); const here = hereOf(it);
      const go = async (folder, newFolder) => {
        const r = await window.ts.library('move', { path: it.path, folder, newFolder });
        if (!r || !r.ok) { libFail(r); return; }
        await reload();
        if (r.same) return;
        toast(`${it.name} moved to ${r.folder.replace(/\//g, ' › ')}`, { undo: async () => { const b = await window.ts.library('move', { path: r.path, folder: here }); if (!b || !b.ok) libFail(b); await reload(); } });
      };
      const rows = [];
      const add = (node) => { for (const k of sortKids(node)) { const rel = relOfFolder(it.cat, k.key, it.kind); if (rel) rows.push({ find: true, icon: 'folder', label: k.key.replace(/\//g, ' › '), checked: rel === here, action: () => { if (rel !== here) go(rel); } }); add(k); } };
      add(treeOf(it.cat));
      const cat = CATS.find((c) => c.id === it.cat) || { label: 'Library', icon: 'folder' };
      // (Glinn 25 Dec 2026: every folder; it stopped at 80 and said nothing. More than a handful: a field on top narrows them)
      openMenu(x, y, [{ header: 'Move to' },
        ...(root ? [{ find: true, icon: cat.icon, label: it.pack ? `Pack: ${it.pack}` : cat.label, checked: root === here, action: () => { if (root !== here) go(root); } }] : []),
        ...rows, '-',
        { icon: 'folder-plus', label: 'New folder …', action: async () => { const n = await UI.askText('Name of the new folder', '', { ok: 'Move there' }); if (n) go(root || here, n); } },
        ...otherKinds(it, go)], rows.length > 12 ? { find: 'Find a folder' } : {});
    }
    // YR14: a file sorted into the wrong kind (a pack's names fooled the sorting) moves into another kind's own folder;
    // a pack's file keeps its pack's name as the folder there
    const KIND_DIR = { maps: (k) => (k === 'video' ? 'Maps/Animated' : 'Maps/Static'), tokens: () => 'Tokens', assets: () => 'Assets', overlays: () => 'Effects/Overlays', portraits: () => 'Portraits', party: () => 'Party', handouts: () => 'Handouts', tiles: () => 'Tiles' };
    function otherKinds(it, go) {
      if (it.builtin || it.kind === 'audio' || it.kind === 'text') return [];
      const cats = CATS.filter((c) => KIND_DIR[c.id] && c.id !== it.cat && !(c.id === 'tiles' && it.kind !== 'image'));
      if (!cats.length) return [];
      return [{ header: 'Another kind' }, ...cats.map((c) => ({ icon: c.icon, label: c.label, action: () => (it.pack ? go(KIND_DIR[c.id](it.kind), it.pack) : go(KIND_DIR[c.id](it.kind))) }))];
    }
    async function deleteItem(it) {
      let r = await window.ts.library('trash', { path: it.path });
      if (r && r.ask) {
        const ok = await UI.confirm(`Delete ${it.name}?`, `This campaign uses it: ${r.uses.join('; ')}${r.more ? ` and ${r.more} more` : ''}. It goes to the Windows bin, and the campaign will list it under Missing files.`, { ok: 'Delete', danger: true });
        if (!ok) return;
        r = await window.ts.library('trash', { path: it.path, sure: true });
      }
      if (!r || !r.ok) { libFail(r); return; }
      await reload();
      // YR10: Undo brings it back to its folder, with its star (it goes on to the Windows bin at the next start)
      const fav = !!it.fav;
      toast(`${r.name} deleted`, { ms: 6000, undo: r.held ? async () => {
        const b = await window.ts.library('untrash', { id: r.held });
        if (!b || !b.ok) { libFail(b); return; }
        if (fav) await window.ts.library('fav', { path: b.path, on: true });
        await reload();
      } : null });
    }

    // what a file of each kind can do: the first lines of its right-click menu, and the buttons of its big look (YR1)
    function actionsOf(it) {
      const ch = ctx.viewChapter();
      const noMap = !(S() && S().map); // (YR45: what needs an open map is grey without one, and says why)
      const drawn = !noMap && !!S().map.os; // (Glinn 25 Dec 2026: a drawn map's picture is its drawing's: only New map from this)
      const needMap = noMap ? { disabled: true, tip: 'Open a map first' } : {};
      return {
        maps: [
          { icon: 'plus', label: 'New map from this', action: () => use(it, 'newMap') },
          ...(drawn ? [] : [{ icon: 'refresh', label: 'Background of this map', action: () => use(it, 'replace'), ...needMap }, { icon: 'arrows-shuffle', label: 'Show as variant', tip: noMap ? 'Open a map first' : 'Keeps grid and fog', disabled: noMap, action: () => useVariant(it) }]),
        ],
        tokens: [{ icon: 'user', label: 'Place in the middle', action: () => use(it, 'token') }], // (YR5: a click picks it up)
        // YR23: a Party picture is a token too, and can become a character's map token
        party: [{ icon: 'user', label: 'Place as token', action: () => use(it, 'token') },
          ...(it.kind === 'image' ? ((S() && S().chars) || []).map((c) => ({ icon: 'users-group', label: `Give to ${c.name}`, action: async () => { await cmd('char.set', { name: c.name, patch: { token: it.path } }); toast(`${it.name} is ${c.name}'s map token`); } })) : [])],
        tiles: [{ icon: 'color-swatch', label: 'Draw with this', action: () => use(it, 'tile') }],
        assets: [
          { icon: 'trees', label: 'Use as asset brush', action: () => use(it, 'brush') },
          ...(it.builtin ? [] : [{ icon: 'user', label: 'Place as token', action: () => use(it, 'token') }]), // (Beta 3.20: a living tree is no token)
        ],
        overlays: [
          { icon: 'sparkles', label: 'Overlay that moves with the map', action: () => use(it, 'overlay', 'map') },
          { icon: 'cloud-rain', label: 'Weather overlay', tip: 'Fixed to the table', action: () => use(it, 'overlay', 'table') },
        ],
        portraits: [{ icon: 'messages', label: 'Bring into the conversation', action: () => use(it, 'talk') }],
        handouts: [{ icon: 'script', label: 'Show on the table', action: () => use(it, 'handout') }],
        sounds: [
          { icon: 'player-play', label: 'Play once', tip: 'On the table, as the Soundboard does', action: () => cmd('sound.play', { path: it.path }) },
          { icon: 'music', label: 'Add to this map', action: () => use(it, 'sound'), ...needMap },
          { icon: 'book-2', label: `Ambience for ${ch ? ch.name : 'this chapter'}`, action: () => use(it, 'ambience') },
        ],
      }[it.cat] || [];
    }
    function itemMenu(it, x, y) {
      const inTray = trayList().some((t) => t.path === it.path);
      const base = actionsOf(it);
      const hot = Hotbar.fromAsset({ path: it.path, kind: it.kind, cat: it.cat, name: it.name });
      const ringRow = (it.cat === 'tokens' || it.cat === 'party') && (it.kind === 'image' || it.kind === 'video') && typeof TokenRing === 'object' ? [{ icon: 'circle-dashed', label: 'Middle and ring …', action: () => TokenRing.open(it) }] : []; // (review 14 Dec, point 21)
      openMenu(x, y, [...base, ...ringRow, ...(base.length || ringRow.length ? ['-'] : []), // (YR23: no bare line on top)
        ...(hot ? [Hotbar.menuItem(hot)] : []),
        // Prototype 26: one Ready list per chapter for anything (it was Ready for tokens and portraits, and the Tonight tray)
        ...(it.cat !== 'maps' ? [{ icon: 'checklist', label: inTray ? 'Take off the Ready list' : `Ready for ${(ctx.ready.chapter() || {}).name || 'this chapter'}`, action: () => (inTray ? trayRemove(it.path) : trayAdd(it)) }] : []),
        { icon: 'star', label: it.fav ? 'Unstar' : 'Star', action: () => setFav(it, !it.fav) },
        ...(it.recent >= 0 ? [{ icon: 'clock', label: 'Remove from recent', action: () => forgetRecent([it]) }] : []), // (YR45)
        // (what comes with the app has no folder of yours, and cannot be renamed, moved or deleted)
        ...(it.builtin ? [] : [{ icon: 'folder', label: 'Show in folder', action: () => window.ts.library('reveal', it.path) }, '-',
          { icon: 'pencil', label: 'Rename …', action: () => renameItem(it) },
          { icon: 'arrow-right', label: 'Move to …', action: () => setTimeout(() => moveItem(it, x, y), 60) },
          { icon: 'trash', label: 'Delete …', danger: true, action: () => deleteItem(it) }])]);
    }

    // ---------- using things ----------
    function actionFor(it, purpose) {
      const c = it.cat;
      if (purpose === 'newMap' || purpose === 'replace' || purpose === 'atlasMap') return c === 'maps' ? purpose : null;
      const tok = c === 'tokens' || c === 'party'; // (YR23: Party pictures are tokens too)
      if (purpose === 'place') return tok ? 'token' : c === 'assets' ? 'assetAt' : null;
      if (purpose === 'ambience') return c === 'sounds' ? 'ambience' : null;
      if (purpose && purpose.startsWith('sfx:')) return c === 'sounds' ? 'sfx' : null;
      if (purpose && purpose.startsWith('moment:')) return c === 'sounds' ? 'momentSound' : null;
      if (purpose && purpose.startsWith('trigger:')) return c === (purpose.startsWith('trigger:sound:') ? 'sounds' : 'handouts') ? 'trigStep' : null; // (YG11)
      if (purpose === 'brush') return c === 'assets' ? 'brush' : null;
      if (purpose === 'spawn') return c === 'assets' && it.kind === 'image' ? 'spawn' : null; // (18 Dec 2026: terrain that spawns in: still pictures)
      if (purpose === 'tile') return c === 'tiles' ? 'tile' : null; // (Beta 3.22)
      if (purpose === 'groundTile') return c === 'tiles' ? 'groundTile' : null; // (9 Dec 2026: the Ground under the map)
      if (purpose === 'groundPic') return c === 'maps' && it.kind === 'image' ? 'groundPic' : null;
      if (purpose === 'atlasAsset') return c === 'assets' ? 'atlasAsset' : null;
      if (purpose && purpose.startsWith('atlasBg:')) return c === 'maps' ? 'atlasBg' : null; // (YP5)
      if (purpose && purpose.startsWith('atlasLead:')) return c === 'maps' ? 'atlasLead' : null; // (YP11)
      if (purpose === 'tokenBrush') return tok ? 'tokenBrush' : null;
      if (purpose === 'mapSound') return c === 'sounds' ? 'sound' : null;
      if (purpose === 'placeSound') return c === 'sounds' ? 'placeSound' : null; // (Map sounds)
      if (purpose === 'fight') return c === 'sounds' ? 'fight' : null;
      if (purpose === 'talk') return c === 'portraits' ? 'talk' : null;
      if (purpose === 'addToken') return tok ? 'token' : null;
      // YR5: a click on a token picks it up, whatever tool is in hand (as in Tokens → All tokens); the next map click places it
      if (!purpose && tok) return 'tokenBrush';
      return null;
    }
    // (YR40) the nearest square around a point that no token stands on (rings outwards, nearest first)
    let justPut = []; // (clicked a moment ago and not on this screen yet: on a busy PC the next click put its token on the same square)
    function freeNear(m, at, path) {
      justPut = justPut.filter((x) => Date.now() - x.t < 1500);
      const g = m.grid; const toks = [...(m.layers || []).filter((l) => l.role === 'token'), ...justPut.filter((x) => x.map === m.id)];
      if (!g || !g.size || !toks.length) return at;
      if (Geom.isHex(g)) return Geom.hexFree(g, at, ctx.tokenSize(path), toks)[0] || at; // (4.1)
      const c = Geom.snap(g, at.x, at.y, 1); const o = Geom.toLocal(g, c.x, c.y);
      const taken = (p) => toks.some((l) => { const r = g.size * Math.max(1, Number(l.size) || 1) / 2; return Math.abs(l.x - p.x) < r && Math.abs(l.y - p.y) < r; });
      for (let ring = 0; ring <= 12; ring++) {
        const cells = [];
        for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) if (Math.max(Math.abs(i), Math.abs(j)) === ring) cells.push([i, j]);
        cells.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
        for (const [i, j] of cells) { const q = Geom.fromLocal(g, o.u + i * g.size, o.v + j * g.size); const p = Geom.snap(g, q.x, q.y, 1); if (!taken(p)) return p; }
      }
      return at;
    }
    async function use(it, as, anchor) {
      const d = ui.drawer || {};
      const s = S();
      // (UI audit VJ4, Glinn: a plain click on a sound plays it once; "Add to this map" is in its right-click menu)
      // YR2: during a pick, what cannot answer it does nothing big: a short word instead
      if (d.purpose && !as && !actionFor(it, d.purpose)) { toast(pickWord(d.purpose), { ms: 1800 }); return; }
      const action = as || actionFor(it, d.purpose) || { maps: 'newMap', tokens: 'token', assets: 'brush', overlays: 'overlay', sounds: 'once', portraits: 'talk', handouts: 'handout', tiles: 'tile' }[it.cat];
      const ch = ctx.viewChapter();
      touch(it);
      const back = d.back && d.purpose ? d.back : null; // opened from a menu to pick one thing
      // P4 (open point): what needs an open map says so (it did nothing); what failed says why (it said "added")
      const noMap = () => { toast('Open a map first', { ms: 2200 }); };
      const failed = (r) => { toast((r && r.error) || "That didn't work", { kind: 'error', ms: 3000 }); };
      switch (action) {
        case 'newMap': {
          const r = await cmd('map.add', { chapterId: d.chapterId || (ch && ch.id), path: it.path, index: d.index });
          if (r && r.ok) { toast(`${it.name} added as a new map${r.wallsWord ? ` ${r.wallsWord}` : ''}`); done(null); } else failed(r); // (YC34)
          break;
        }
        case 'atlasMap': { // (Beta 3.11) a world or regional map for the campaign's atlas
          const r = await cmd('atlas.add', { path: it.path });
          if (r && r.ok) { toast(`${it.name} added to the atlas`); done(null); } else failed(r);
          break;
        }
        case 'atlasBg': { // (YP5) a new picture for a world or regional map, where the old one lay
          const r = await cmd('bg.set', { mapId: d.purpose.slice(8), path: it.path, keepBox: true });
          if (r && r.ok) { toast(`${it.name} is the map's picture now`); done(null); } else failed(r);
          break;
        }
        case 'atlasLead': { // (audit YP11) a new map for the atlas, added in the background; the place leads to it
          const [mapId, placeId] = d.purpose.slice(10).split(':');
          const r = await cmd('atlas.add', { path: it.path, open: false });
          if (!r || !r.ok) { failed(r); break; }
          await cmd('mark.update', { mapId, id: placeId, to: r.id });
          toast(`${it.name} added to the atlas`); done(null);
          break;
        }
        case 'atlasAsset': // (Beta 3.12) onto the world map the Map table works on
          await ctx.atlasAsset(it, d.at || null); done(null);
          break;
        case 'replace':
          if (s.map) { const w = ctx.replaceBg(it.path); done('bg'); await w; } else noMap(); // (YC8: where the old one lay)
          break;
        case 'token': {
          if (!s.map) { noMap(); break; }
          const placeAt = d.purpose === 'place' && d.at;
          const same = (s.map.layers || []).filter((l) => l.role === 'token' && l.path === it.path).length;
          const at = placeAt || freeNear(s.map, ctx.viewCenter(), it.path); // (YR40: a second one goes beside the first, not on it)
          if (!placeAt && at) justPut.push({ map: s.map.id, x: at.x, y: at.y, size: Geom.isHex(s.map.grid) ? ctx.tokenSize(it.path) : 1, t: Date.now() });
          const r = await ctx.placeToken(it.path, at);
          if (r && r.ok && !placeAt) toast(`${it.name}${same ? ` ${same + 1}` : ''} placed`, { ms: 2600, undo: r.step != null ? () => cmd('history.undo', { mapId: r.mapId, step: r.step }) : undefined });
          if (d.purpose === 'place' || back) done(null);
          break;
        }
        case 'assetAt':
          if (s.map) { await ctx.placeAsset(it, d.at || ctx.viewCenter()); close(); } else noMap();
          break;
        case 'brush':
          done(null);
          ctx.setBrush(it);
          break;
        case 'spawn': { // (18 Dec 2026) one more for the list of what spawns in; the library stays open for the next
          if (!s.map) { noMap(); break; }
          const r = await ctx.spawnAdd(it);
          if (r && r.ok === false) failed(r); else toast(`${it.name} spawns in`, { ms: 1600 });
          break;
        }
        case 'groundTile': case 'groundPic': // (9 Dec 2026) the Ground under the map: a tile or a picture, repeated
          if (!s.map) { noMap(); break; }
          await ctx.setGround(it, action === 'groundTile' ? 'tile' : 'picture');
          done('ground');
          break;
        case 'tile': // (Beta 3.22) a floor tile for the Draw tool of an Oldschool map
          if (!s.map || !s.map.os) { toast('Tiles are floors for drawn maps: Add map → Drawn map', { ms: 3200 }); break; }
          done(null);
          ctx.useTile(it);
          break;
        case 'placeSound':
          done(null);
          ctx.soundPicked(it);
          break;
        case 'tokenBrush':
          close();
          ctx.setTokenBrush(it);
          break;
        case 'talk':
          await ctx.talkToggle(it);
          if (back) done(it.path);
          break;
        case 'handout': {
          const r = await cmd('handout.show', { path: it.path, add: true });
          if (r && r.error) toast(r.error, { kind: 'error' }); else if (r && r.ok) toast(r.undo ? r.label : r.shown ? (r.dark ? `${it.name} is on the table (blacked out) · B shows it` : `${it.name} is on the table (click it again to put it away)`) : `${it.name} put away`, r.undo ? { undo: () => cmd(r.undo.type, r.undo.payload) } : undefined); // (YK6)
          break;
        }
        case 'overlay': {
          if (!s.map) { noMap(); break; }
          const a = anchor || ctx.anchorFor(it.name);
          const r = await cmd('layer.add', { path: it.path, role: 'overlay', anchor: a });
          if (r && r.ok) toast(a === 'table' ? `${it.name} covers the whole table` : `${it.name} added`, { undo: r.step != null ? () => cmd('history.undo', { mapId: r.mapId, step: r.step }) : undefined }); else failed(r); // (YR45: with Undo, as a sound)
          break;
        }
        case 'once': {
          const r = await cmd('sound.play', { path: it.path });
          if (r && r.ok) toast(r.closed ? `${it.name}: the table is closed, so only you hear it` : `${it.name} plays once on the table`, { ms: 2200 }); else failed(r);
          break;
        }
        case 'sound': {
          if (!s.map) { noMap(); break; }
          const r = await cmd('layer.add', { path: it.path, role: 'audio' });
          if (!(r && r.ok)) { failed(r); break; }
          toast(`${it.name} plays while this map is on the table`, { undo: () => cmd('history.undo', { mapId: r.mapId, step: r.step }) });
          if (back) done(r && r.selected);
          break;
        }
        case 'ambience':
          if (ch) { await cmd('chapter.ambience', { id: ch.id, path: it.path }); toast(`${it.name} is the ambience for ${ch.name}`); done('ambience'); } else toast('Open a chapter first', { ms: 2200 }); // (YR45)
          break;
        case 'fight':
          if (ch) { await cmd('chapter.fight', { id: ch.id, path: it.path }); toast(`${it.name} plays when a fight starts in ${ch.name}`); done('fight'); } else toast('Open a chapter first', { ms: 2200 }); // (YR45)
          break;
        case 'trigStep': { // (YG11) a trigger's Sound or Handout step: purpose trigger:<kind>:<step>:<trigger id>
          const [, kind, n, ...rest] = d.purpose.split(':'); const id = rest.join(':'); const i = Number(n);
          const tr = ((s && s.map && s.map.triggers) || []).find((x) => x.id === id);
          if (!tr || !tr.steps[i] || tr.steps[i].kind !== kind) { toast('This step is gone', { kind: 'error', ms: 2200 }); done(null); break; }
          await cmd('trigger.update', { id, steps: tr.steps.map((x, j) => (j === i ? { ...x, path: it.path, name: it.name, ...(kind === 'handout' ? { lay: null } : {}) } : x)) });
          if (kind === 'handout') await cmd('trigger.look', { id, i });
          done(null);
          break;
        }
        case 'momentSound': {
          const id = d.purpose.slice(7);
          await window.ts.settings({ momentSound: { id, path: it.path } });
          toast(`${(Moments.BY[id] || {}).label || 'The screen effect'} now plays ${it.name}`);
          done(`moment:${id}`);
          break;
        }
        case 'sfx': {
          const skin = d.purpose.slice(4);
          await window.ts.settings({ sfxFor: { skin, path: it.path } });
          toast(`${(FXDATA.SKINS[skin] || {}).label || skin} ${FXDATA.current().areas.many} now play ${it.name}`);
          done(`sfx:${skin}`);
          break;
        }
        default:
      }
      // (YR41) one rule: what needs the map next (a map, an asset or tile in hand, a pick) closes the Library;
      // what is done at once stays, and its card flashes to say it was done
      if (ui.drawer && !d.purpose && ['token', 'overlay', 'once', 'handout', 'talk', 'sound'].includes(action)) flashTiles([it.path], true);
    }
    const pickWord = (p) => (p === 'place' ? 'Pick a token or an asset' : p === 'groundPic' ? 'Pick a picture from Maps'
      : { maps: 'Pick a map', tokens: 'Pick a token', assets: 'Pick an asset', portraits: 'Pick a portrait', tiles: 'Pick a tile', sounds: 'Pick a sound', handouts: 'Pick a handout' }[catFor(p)] || 'Pick one that fits');

    // ---------- YR1, YR9: a click while browsing looks first ----------
    // (Glinn, 13 Dec 2026: a click looks, only a named button sends to the TV.) A map, a handout, a portrait or an
    // overlay opens big with its own buttons; Space opens any focused card so; Esc, Space or a click beside it closes it.
    const LOOK_FIRST = new Set(['maps', 'handouts', 'portraits', 'overlays']);
    function press(it) {
      if (!(ui.drawer && ui.drawer.purpose) && LOOK_FIRST.has(it.cat)) openLook(it);
      else use(it);
    }
    function openLook(it) {
      closeLook();
      const url = UI.pathToUrl(it.path);
      const pic = it.kind === 'image' ? h('img', { src: url, alt: '' })
        : it.kind === 'video' ? h('video', { src: url, muted: true, loop: true, autoplay: true, playsInline: true })
          : it.kind === 'audio' ? iconEl('music') : Thumbs.img(it.path, it.kind, it.thumb);
      if (pic.tagName === 'VIDEO') { pic.muted = true; pic.play().catch(() => {}); }
      const acts = actionsOf(it);
      const btns = acts.map((a, i) => h('button', { class: `btn small ${i ? '' : 'primary'}`, onclick: () => { closeLook(); a.action(); } }, iconEl(a.icon), a.label));
      if (it.kind === 'audio') { const play = h('button', { class: 'btn small', onclick: () => togglePreview(it, play) }, iconEl('player-play')); btns.unshift(play); }
      const box = h('div', { class: `lib-look-box ${it.cat === 'portraits' || it.cat === 'handouts' ? 'checker' : ''}` },
        h('div', { class: 'lib-look-pic' }, pic),
        h('div', { class: 'lib-look-bar' }, h('span', { class: 'lib-look-name grow' }, it.name),
          h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', 'data-key': 'Esc', onclick: () => closeLook() }, iconEl('x'))),
        btns.length ? h('div', { class: 'lib-look-acts' }, ...btns) : null);
      look = h('div', { class: 'lib-look', role: 'dialog', 'aria-label': it.name, onclick: (e) => { if (e.target === look) closeLook(); } }, box);
      look._lt = it;
      look._from = document.activeElement;
      D().append(look);
      (btns.find((b) => b.classList.contains('primary')) || box.querySelector('button')).focus({ preventScroll: true });
    }
    // → true when a big look was open
    function closeLook() {
      if (!look) return false;
      const el = look; look = null;
      const v = el.querySelector('video'); if (v) { v.pause(); v.removeAttribute('src'); v.load(); }
      if (preview && el.contains(preview.btn)) stopPreview();
      el.remove();
      const from = el._from;
      if (from && from.isConnected && from.closest && from.closest('#drawer')) from.focus({ preventScroll: true }); else if (ui.drawer) D().focus({ preventScroll: true });
      return true;
    }

    // ---------- YR4, YR7: keys while the Library is open (gm-play asks first) → true when handled ----------
    function key(e) {
      if (!ui.drawer || e.ctrlKey || e.metaKey || e.altKey) return false;
      const a = document.activeElement;
      const card = a && a.closest && a.closest('#drawer .lt');
      if (e.key === ' ') {
        if (look) { closeLook(); return true; }
        if (card && card._lt) { openLook(card._lt); return true; }
        return false;
      }
      if (!/^Arrow(Left|Right|Up|Down)$/.test(e.key)) return false;
      if (look) return true; // (arrows never reach the map behind the Library)
      const all = [...D().querySelectorAll('.lib-content .lt')].filter((x) => x.offsetParent);
      if (!all.length) return true;
      let to = null;
      if (!card || !all.includes(card)) to = all[0];
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') to = all[all.indexOf(card) + (e.key === 'ArrowRight' ? 1 : -1)] || card;
      else {
        // up or down: the card in the next row whose middle lies nearest
        const r = card.getBoundingClientRect(); const cx = r.left + r.width / 2; const down = e.key === 'ArrowDown';
        let best = null; let bd = Infinity;
        for (const x of all) {
          if (x === card) continue;
          const q = x.getBoundingClientRect();
          const dy = down ? q.top - (r.bottom - 2) : (r.top + 2) - q.bottom;
          if (dy < 0) continue;
          const d = dy * 1000 + Math.abs(q.left + q.width / 2 - cx);
          if (d < bd) { bd = d; best = x; }
        }
        to = best || card;
      }
      to.focus({ preventScroll: true });
      to.scrollIntoView({ block: 'nearest' });
      return true;
    }

    async function useVariant(it) {
      const s = S();
      if (!s.map) { toast('Open a map first', { ms: 2200 }); return; } // (YR45: it did nothing)
      touch(it);
      if (s.map.os) { await ctx.asNewMap(s.map.id, it.path, it.name); return; } // (Glinn 25 Dec 2026)
      await undoable('bg.set', { path: it.path, keep: true }, `${variantOf(it).label} shown`);
      render();
    }
    // from the radial Ready ring: drop it where the GM right-clicked
    async function useAt(t, pt) {
      const it = items.find((x) => x.path === t.path) || { ...t, url: UI.pathToUrl(t.path) };
      if (t.cat === 'tokens') return ctx.placeToken(t.path, pt);
      if (t.cat === 'assets') return ctx.placeAsset(it, pt);
      if (t.cat === 'overlays') { const r = await cmd('layer.add', { path: t.path, role: 'overlay', anchor: ctx.anchorFor(t.name) }); if (r && r.ok) toast(`${t.name} added`, { undo: r.step != null ? () => cmd('history.undo', { mapId: r.mapId, step: r.step }) : undefined }); return r; } // (YR45)
      if (t.cat === 'sounds') { await cmd('layer.add', { path: t.path, role: 'audio' }); toast(`${t.name} plays while this map is on the table`); }
      if (t.cat === 'portraits') return ctx.talkToggle(it);
      if (t.cat === 'handouts') return cmd('handout.show', { path: t.path, add: true }).then((r) => { if (r && r.error) toast(r.error, { kind: 'error' }); else if (r && r.undo) toast(r.label, { undo: () => cmd(r.undo.type, r.undo.payload) }); return r; }); // (YK6)
      return null;
    }

    // ---------- the shelf: the chapter's Ready list (Prototype 26: it was the "Tonight" tray) ----------
    const trayList = () => ctx.ready.all();
    function trayAdd(it) {
      if (!ctx.ready.chapter()) { toast('Open a map first: the Ready list belongs to its chapter', { kind: 'error' }); return; }
      ctx.ready.add(ctx.ready.kindOf(it.cat), [{ path: it.path, name: it.name }]);
    }
    function trayRemove(p) { const k = ctx.ready.kindWith(p); if (k) ctx.ready.remove(k, p); }
    function renderTray() {
      const box = $('.lib-tray', D());
      if (!box) return;
      box.innerHTML = '';
      const list = trayList();
      traySig = JSON.stringify(list.map((x) => x.path));
      const ch = ctx.ready.chapter();
      // H1: the chapter's one Ready list, named so (the panels show their part of it)
      box.append(h('span', { class: 'lib-tray-label', 'data-tip': 'Tokens, portraits, handouts and the rest, ready for this chapter. Ctrl-click to pick several' }, iconEl('checklist'), ch ? `Ready for ${ch.name}` : 'Ready'));
      for (const b of D().querySelectorAll('.lt-tick')) b.classList.toggle('on', !!ctx.ready.kindWith(b.dataset.path)); // (the ticks follow the list)
      const strip = h('div', { class: 'lib-tray-strip' });
      for (const t of list) {
        const it = items.find((x) => x.path === t.path) || t;
        // (YR46) a missing file says so, and a click looks for it by name
        const find = () => { lib.query = t.name || ''; lib.cat = 'all'; lib.shelf = null; lib.tags = []; lib.kind = null; /* (audit 25 Dec 2026: a chip left on, Animated, hid what was looked for) */ const inp = $('.lib-search', D()); if (inp) inp.value = lib.query; render(); };
        const el = h('button', {
          class: `tray-slot ${t.missing ? 'missing' : ''}`, 'data-tip': t.missing ? `Missing: ${t.name}. Click to find it` : t.name, 'aria-label': t.missing ? `Missing: ${t.name}` : t.name,
          // (YS18: a right-click opens a menu; it took the picture off the list at once)
          onclick: () => (t.missing ? find() : use(it)), oncontextmenu: (e) => { e.preventDefault(); openMenu(e.clientX, e.clientY, [{ header: t.name }, { icon: 'x', label: 'Take off the Ready list', action: () => trayRemove(t.path) }]); },
        }, t.kind === 'audio' ? iconEl('music') : Thumbs.img(t.path, t.kind, it.thumb));
        strip.append(el);
      }
      // (YR46) the "+" puts the Ctrl-picked files on the list, or says how to fill it
      strip.append(h('button', { class: 'tray-slot add', 'aria-label': 'Add to the Ready list', 'data-tip': 'Tick a file, or drop one here',
        onclick: async () => {
          if (!picked.size) { toast('Tick a file, or drop one here', { ms: 2200 }); return; }
          const list = [...picked.values()];
          for (const kind of ctx.ready.KINDS) { const these = list.filter((x) => ctx.ready.kindOf(x.cat) === kind && x.cat !== 'maps'); if (these.length) await ctx.ready.add(kind, these); }
          clearPicks();
        } }, iconEl('plus')));
      box.append(strip); // (H1: how to fill and use it is behind the Library's "?")
    }
    function bindTrayDrop(box) {
      box.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('application/x-ts-asset')) { e.preventDefault(); box.classList.add('drop-ok'); } });
      box.addEventListener('dragleave', () => box.classList.remove('drop-ok'));
      box.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        box.classList.remove('drop-ok');
        document.body.classList.remove('dragging-asset');
        try { const a = JSON.parse(e.dataTransfer.getData('application/x-ts-asset')); const it = items.find((x) => x.path === a.path); if (it) trayAdd(it); } catch {}
      });
    }

    // called on every state change: only redraw what changed
    let ctxSig = '';
    let traySig = '';
    function refreshPurpose() {
      const s = S();
      const sig = s && s.map ? `${s.map.id}|${s.map.bg && s.map.bg.path}|${s.map.name}` : '';
      if (sig !== ctxSig) { ctxSig = sig; render(); return; }
      const t = JSON.stringify(trayList().map((x) => x.path));
      if (t !== traySig) renderTray();
    }
    return { open, close, cancel, toggle, setFull, get full() { return lib.full; }, use, useAt, actionsOf, refreshPurpose, render, renderNav: renderNavSoon, addFromPc, togglePreview, stopPreview, key, closeLook, openLook, get fresh() { return fresh; }, get lookOpen() { return !!look; }, get isOpen() { return !!ui.drawer; }, get items() { return items; } };
  }

  // (YR45) where a file lies, as the Library shows it: "Tokens › Goblins" (not "Maps/Static")
  const whereOf = (it) => [CAT_LABEL[it.cat] || '', ...foldersOf(it)].filter(Boolean).join(' › ').replace(/Pack: /g, '');
  return { create, variantOf, tagsOf, stackMaps, foldersOf, shortName, whereOf };
})();
