#!/usr/bin/env node
// The code map: find and read Tablescape's code without opening whole files. Only on this PC, nothing installed,
// nothing sent anywhere, no index file: every call reads src/ afresh (about a third of a second).
//
//   node scripts/code-map.js files [text]            every code file under src/: lines, size, main object, what it is for
//   node scripts/code-map.js symbols <file> [text]   the file's functions, methods, objects and switch cases, with lines
//   node scripts/code-map.js show [file] <name>      one function (or a case, an object) with line numbers
//   node scripts/code-map.js show <file> <a>-<b>     these lines; show <file> <line>: the function round that line
//   node scripts/code-map.js find <name> [file]      every place a name is used: file:line, what it is in, the part round it
//   node scripts/code-map.js check                   files the scanner cannot read cleanly (brackets that do not pair)
//
//   --all      symbols: also the small nested ones; show: a long function to its end; find: no limit
//   --full     do not cut long lines            --width=N  cut lines at N characters (show 200, find 160)
//   --lines=N  show: at most N lines (120)      --depth=N  symbols: N levels deep
//   --code     find: not in comments            --tests    find, files: src/tests as well
//
// There is no parser here (none is installed): the scanner blanks comments, strings, templates and regular expressions,
// pairs the brackets, and then looks for the ways this code declares things. A file's `symbols` is a good map, not a proof.
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');

// What a file is for, where its opening comment does not say it well (the first nine were CLAUDE.md's code map table until 15 Dec 2026).
const ABOUT = {
  'src/renderer/gm-play.js': 'GM screen: tools, panels (buildFxPop, sceneRows, elementRows, lightPanel), the Select tool (ui.fxSel)',
  'src/renderer/scene-view.js': 'The layers of the map on both screens; drawFly, drawAtmo, drawLiving, layoutLayers',
  'src/renderer/pic-levels.js': 'GM screen: a big map picture in smaller sizes and tiles, so that zooming does not unpack the whole file again',
  'src/renderer/living.js': 'The one engine (WebGL): water, lava, grass, glows on the map picture',
  'src/renderer/wake-gl.js': 'Travel maps: the wake on the graphics card, a wave field behind each travel asset on the water',
  'src/renderer/sky-gl.js': 'Flying high: the land far below, clouds, haze and the far shadow of what flies; a travel asset\'s magic glow; on the graphics card',
  'src/renderer/creatures.js': 'Ambient life: birds, bats, fish, critters, whirlpool, dust devil; tours (tourOf, lanes, walker)',
  'src/renderer/fx.js': 'Effects: drawing (atmosphere, lights, weather, spell looks); stateless, a function of time',
  'src/renderer/fx-data.js': 'Effects: the list of effects and tiles',
  'src/renderer/fx-thumbs.js': 'Effects: tile pictures',
  'src/renderer/oldschool.js': 'The Draw editor',
  'src/renderer/rooms.js': 'Draw → Bucket: the rooms that walls make, openings counted as shut (geometry only)',
  'src/renderer/oldschool-pick.js': 'Draw: what goes along when a wall, a corner or a room\'s side is dragged (geometry only)',
  'src/renderer/guide.js': "Help and What's new (NEWS)",
  'src/renderer/boot.js': 'Loaded first in every window: the splash; wraps rotate() so big angles stay exact',
  'src/main.js': 'Main process: windows, settings, campaigns, the commands from the GM screen (switch in the cmd handler), IPC, self-test host',
  'src/preload.js': 'The bridge window.ts: what a window may ask the main process',
  'src/campaigns.js': 'Campaign storage: Library/Campaigns/<Name>/campaign.json and maps/<id>.json, write-then-rename',
  'src/fogpoint.js': 'Is a point of the map revealed to the players? (for the route of the phones\' cursor)',
  'src/players.js': 'The players move their own tokens from their phones: the main process\'s side',
  'src/recorder/index.html': 'The loop recorder\'s hidden window',
  'src/remote/index.html': 'The page a phone or tablet loads',
  'src/renderer/index.html': 'The page of the GM window and of the TV: loads every renderer script, in order',
  'src/renderer/sound.html': 'The hidden sound window',
  'src/renderer/styles.css': 'Every style of the GM screen and the TV',
  'src/renderer/daylight.js': 'Effects → Lights → Daylight: the kinds that brighten the map itself (layer cv.sun, color-dodge)',
  'src/renderer/wet-glint.js': 'Draw\'s Wet floor: the lights mirrored as glittering wet asphalt, one small WebGL program (cv.wet)',
  'src/renderer/search.js': 'Command search: the line at the top of the GM screen (Ctrl K or /)',
  'src/renderer/triggers.js': 'Triggers: a named list of steps a click runs (map.triggers; run by main.js trigger.run)',
  'src/renderer/streets.js': 'Streets far below (Drop): straight streets along the grid, with moving traffic',
  'src/renderer/traffic.js': 'Traffic: cars seen from above that drive along a painted road (Elements → Life)',
  'src/renderer/token-ring.js': 'A token\'s own middle and ring, kept per picture in the Library (TokenRing.find)',
  'src/renderer/talk-stage.js': 'The small TV at the top of the Conversation window',
  'src/renderer/talk-layout.js': 'Where the portraits of a conversation stand, for the TV and the Conversation window alike',
  'src/renderer/portrait-fx.js': 'How a portrait looks in a conversation: Bloodied, Shaded, Hidden',
  'src/renderer/spell-gl.js': 'Spell areas drawn by the graphics card',
  'src/renderer/tree-wind.js': 'The engine of the living trees: layered top-down trees that move in the wind (WebGL)',
  'src/renderer/neon.js': 'Neon: the painted Neon sign, and the lights\' mirror in a wet floor (Neon.wet)',
  'src/renderer/play-tools.js': 'Play tools on the GM screen: Tokens, Point, Sketch, Marks, Timer',
  'src/renderer/table-looks.js': 'The looks of a map change and of Talk: Smoke, Parchment, Embers, Stone and more',
  'src/renderer/pick-list.js': 'The big list to pick from, in a floating window: Talk → List, Tokens → List',
  'src/renderer/security.js': 'Cyberpunk RED: the security pieces, traps and cover on the map (data: security-data.js)',
  'src/renderer/fixtures.js': 'Lights you place: holder, flame or plain light, each one effect (FXDATA.isLight)',
  'src/renderer/toolbox.js': 'GM side of Talk mode and the Toolbox (panels: Initiative, Countdown, Soundboard, Break, Notes)',
  'src/renderer/icons.js': 'The icons (generated by scripts/build-icons.js from Tabler Icons)',
  'src/renderer/light-data.js': 'The lights that come with the app: picture, size and the effect that burns on each',
};

// ---------------------------------------------------------------- the scanner

const RE_WORDS = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
const RE_PREV = new Set(Array.from('(,=:[!&|?{};+-*%<>~^', (c) => c.charCodeAt(0)));
const idc = (c) => (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 95 || c === 36 || c > 127;
const isWs = (c) => c === 32 || c === 9 || c === 10 || c === 13;

// One pass over the text. Gives back
//   code   the text with comments, strings, templates and regular expressions blanked (same length, line breaks kept;
//          the quotes stay, a regular expression's slashes become quotes)
//   kind   per character: 0 code, 1 comment, 2 string or template text, 3 regular expression
//   match  per bracket: where its partner is (-1: none)
//   nest   per character: how many brackets are open there
function lex(src) {
  const n = src.length;
  const out = new Uint16Array(n);
  const kind = new Uint8Array(n);
  const match = new Int32Array(n).fill(-1);
  const nest = new Uint8Array(n);
  const stack = []; // where the open brackets are; ~position for a template's ${
  let bad = 0; let prev = 0; let word = ''; let i = 0;
  const depth = () => (stack.length > 255 ? 255 : stack.length);
  const blank = (a, b, k) => { const d = depth(); if (b > n) b = n; for (let j = a; j < b; j++) { const c = src.charCodeAt(j); out[j] = c === 10 || c === 13 ? c : 32; kind[j] = k; nest[j] = d; } };
  const tpl = (j) => { // template text from j on; gives back where code goes on (after the ` or after a ${)
    const a = j;
    while (j < n) {
      const c = src.charCodeAt(j);
      if (c === 92) { j += 2; continue; }
      if (c === 96) { blank(a, j, 2); out[j] = 96; kind[j] = 2; nest[j] = depth(); prev = 34; return j + 1; }
      if (c === 36 && src.charCodeAt(j + 1) === 123) { blank(a, j + 1, 2); out[j + 1] = 123; nest[j + 1] = depth(); stack.push(~(j + 1)); prev = 123; return j + 2; }
      j++;
    }
    blank(a, n, 2); bad++; return n;
  };
  while (i < n) {
    const c = src.charCodeAt(i);
    const d = depth();
    if (isWs(c)) { out[i] = c; nest[i] = d; i++; continue; }
    if (c === 47) { // a slash: a comment, a regular expression or a division
      const c2 = src.charCodeAt(i + 1);
      if (c2 === 47) { let j = src.indexOf('\n', i); if (j < 0) j = n; blank(i, j, 1); i = j; continue; }
      if (c2 === 42) { let j = src.indexOf('*/', i + 2); j = j < 0 ? n : j + 2; blank(i, j, 1); i = j; continue; }
      if (prev === 0 || RE_PREV.has(prev) || (prev === 1 && RE_WORDS.has(word))) {
        let j = i + 1; let cls = false; let ok = false;
        while (j < n) {
          const r = src.charCodeAt(j);
          if (r === 10 || r === 13) break;
          if (r === 92) { j += 2; continue; }
          if (r === 91) cls = true; else if (r === 93) cls = false; else if (r === 47 && !cls) { ok = true; break; }
          j++;
        }
        if (ok) { blank(i, j + 1, 3); out[i] = 34; out[j] = 34; prev = 34; i = j + 1; continue; }
      }
      out[i] = c; nest[i] = d; prev = c; i++; continue;
    }
    if (c === 39 || c === 34) {
      let j = i + 1;
      while (j < n) { const r = src.charCodeAt(j); if (r === 92) { j += 2; continue; } if (r === c || r === 10) break; j++; }
      if (j > n) j = n;
      blank(i, j, 2); out[i] = c;
      if (j < n && src.charCodeAt(j) === c) { out[j] = c; kind[j] = 2; nest[j] = d; j++; }
      prev = 34; i = j; continue;
    }
    if (c === 96) { out[i] = 96; kind[i] = 2; nest[i] = d; i = tpl(i + 1); continue; }
    if (c === 40 || c === 91 || c === 123) { stack.push(i); out[i] = c; nest[i] = d; prev = c; i++; continue; }
    if (c === 41 || c === 93 || c === 125) {
      out[i] = c;
      if (!stack.length) { bad++; prev = c; i++; continue; }
      let o = stack.pop(); const t = o < 0; if (t) o = ~o;
      match[o] = i; match[i] = o; nest[i] = depth();
      if (src.charCodeAt(o) + (c === 41 ? 1 : 2) !== c) bad++;
      if (t && c === 125) { i = tpl(i + 1); continue; }
      prev = c; i++; continue;
    }
    if (idc(c)) {
      let j = i + 1; while (j < n && idc(src.charCodeAt(j))) j++;
      for (let k = i; k < j; k++) { out[k] = src.charCodeAt(k); nest[k] = d; }
      word = src.slice(i, j); prev = 1; i = j; continue;
    }
    out[i] = c; nest[i] = d; prev = c; i++;
  }
  bad += stack.length;
  const code = Buffer.from(out.buffer, out.byteOffset, out.byteLength).toString('utf16le');
  return { code, kind, match, nest, bad };
}

const NOT_A_METHOD = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'with', 'return', 'typeof', 'await', 'new', 'do', 'else', 'try', 'finally', 'throw', 'delete', 'void', 'yield', 'in', 'of', 'instanceof', 'case', 'super', 'default']);
const MODIFIERS = new Set(['async', 'static', 'get', 'set']);
const CONT_PREV = new Set(Array.from('=+-*/%&|^?:<>!~.,(', (c) => c)); // a line that ends so goes on
const CONT_NEXT = new Set(Array.from('.?:+-*/%&|^=<>', (c) => c)); // a line that starts so belongs to the one before

// The ways this code declares things, looked for in the blanked text.
function findSymbols(src, L) {
  const { code, match, nest } = L; const n = code.length;
  const syms = []; const taken = new Set();
  const at = (i) => code.charCodeAt(i);
  const ws = (i) => { while (i < n && isWs(at(i))) i++; return i; };
  const back = (i) => { while (i >= 0 && isWs(at(i))) i--; return i; };
  const wordAt = (i, w) => code.startsWith(w, i) && !idc(at(i + w.length)) && (i === 0 || !idc(at(i - 1)));
  const add = (kind, name, start, end, nameAt, sig) => { if (end >= start) syms.push({ kind, name, start, end, nameAt, sig }); };

  // Where an expression that starts at i ends: at a ; or a , outside its brackets, at the bracket that closes what it
  // is in, or at a line break after which nothing carries on.
  const exprEnd = (i) => {
    let j = i;
    while (j < n) {
      const c = code[j];
      if (c === '(' || c === '[' || c === '{') { const m = match[j]; if (m < 0) return j; j = m + 1; continue; }
      if (c === ')' || c === ']' || c === '}') return back(j - 1);
      if (c === '`') { // a template: to the ` that closes it (its ${…} are paired brackets)
        j++; while (j < n && code[j] !== '`') j = code[j] === '{' && match[j] >= 0 ? match[j] + 1 : j + 1;
        j++; continue;
      }
      if (c === ';') return j;
      if (c === ',') return back(j - 1);
      if (c === '\n') {
        const p = back(j - 1); const q = ws(j);
        if (q >= n) return p;
        if (!(p >= i && CONT_PREV.has(code[p])) && !CONT_NEXT.has(code[q])) return p;
      }
      j++;
    }
    return n - 1;
  };

  // Is the thing at i a function (function …, an arrow)? Then its parameters and where it ends.
  const fnAt = (i) => {
    let j = ws(i);
    if (wordAt(j, 'async')) j = ws(j + 5);
    if (wordAt(j, 'function')) {
      const kw = j; j = ws(j + 8); if (code[j] === '*') j = ws(j + 1);
      const own = j; while (idc(at(j))) j++; const ownName = code.slice(own, j); j = ws(j);
      if (code[j] !== '(') return null; const p = match[j]; if (p < 0) return null;
      const b = ws(p + 1); if (code[b] !== '{' || match[b] < 0) return null;
      return { params: src.slice(j, p + 1), end: match[b], kw, own: ownName ? own : -1, ownName };
    }
    let p; let params;
    if (code[j] === '(') { p = match[j]; if (p < 0) return null; params = src.slice(j, p + 1); p++; }
    else if (idc(at(j)) && !(at(j) >= 48 && at(j) <= 57)) { p = j; while (idc(at(p))) p++; params = '(' + src.slice(j, p) + ')'; }
    else return null;
    const a = ws(p); if (!code.startsWith('=>', a)) return null;
    const b = ws(a + 2);
    return { params, end: code[b] === '{' && match[b] >= 0 ? match[b] : exprEnd(b), kw: -1 };
  };
  const lineCount = (a, b) => { let k = 1; for (let j = code.indexOf('\n', a); j >= 0 && j < b; j = code.indexOf('\n', j + 1)) k++; return k; };
  let m;

  // const name = …: a function, or data (kept when it stands at the top of the file, or is a big object in a closure)
  const reVar = /\b(const|let|var)\s+([A-Za-z_$][\w$]*)\s*=(?![=>])\s*/g;
  while ((m = reVar.exec(code))) {
    const i0 = m.index + m[0].length; const name = m[2];
    const nameAt = m.index + m[0].indexOf(name, m[1].length);
    const f = fnAt(i0);
    if (f) { add('function', name, m.index, f.end, nameAt, name + f.params); if (f.kw >= 0) taken.add(f.kw); continue; }
    const end = exprEnd(i0);
    const top = nest[m.index] === 0;
    const big = lineCount(i0, end) >= 5;
    if ((top && !code.startsWith('require', i0)) || big) {
      const eol = src.indexOf('\n', i0); const first = src.slice(i0, Math.min(end + 1, eol < 0 ? n : eol)).trim();
      add('const', name, m.index, end, nameAt, `${m[1]} ${name} = ${first.length > 36 ? first.slice(0, 36) + '…' : first}`);
    }
  }
  // name: (a) => …   name: function …   'a:b': (p) => …   in an object
  const reProp = /(?:([A-Za-z_$][\w$]*)|(['"])( *)\2)\s*:(?!:)\s*/g;
  while ((m = reProp.exec(code))) {
    const q = back(m.index - 1); if (q < 0 || (code[q] !== '{' && code[q] !== ',')) continue;
    const name = m[1] || src.slice(m.index + 1, m.index + 1 + m[3].length);
    if (!name || NOT_A_METHOD.has(name)) continue;
    const f = fnAt(m.index + m[0].length); if (!f) continue;
    add('method', name, m.index, f.end, m[1] ? m.index : m.index + 1, name + f.params); if (f.kw >= 0) taken.add(f.kw);
  }
  // a.b.name = function … or an arrow
  const reMember = /(?<![\w$.])([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+)\s*=(?![=>])\s*/g;
  while ((m = reMember.exec(code))) {
    const f = fnAt(m.index + m[0].length); if (!f) continue;
    const dot = m[1].lastIndexOf('.');
    if (f.ownName) add('function', f.ownName, m.index, f.end, f.own, `${m[1]} = ${f.ownName}${f.params}`);
    else add('function', m[1].slice(dot + 1), m.index, f.end, m.index + dot + 1, m[1] + f.params); if (f.kw >= 0) taken.add(f.kw);
  }
  // ipcMain.handle('name', (e) => …): what the main process answers
  const reHandler = /\b(ipcMain|ipcRenderer|app|autoUpdater)\.(handle|on|once)\(\s*(['"])( *)\3\s*,\s*/g;
  while ((m = reHandler.exec(code))) {
    const f = fnAt(m.index + m[0].length); if (!f) continue;
    const s = code.indexOf(m[3], m.index) + 1; const name = src.slice(s, s + m[4].length);
    add('handler', name, m.index, f.end, s, `${m[1]}.${m[2]} '${name}' ${f.params}`); if (f.kw >= 0) taken.add(f.kw);
  }
  // function name(…) {
  const reFn = /\b(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/g;
  while ((m = reFn.exec(code))) {
    const kw = code.indexOf('function', m.index); if (taken.has(kw)) continue;
    const o = m.index + m[0].length - 1; const p = match[o]; if (p < 0) continue;
    const b = ws(p + 1); if (code[b] !== '{' || match[b] < 0) continue;
    add('function', m[1], m.index, match[b], back(o - 1) - m[1].length + 1, m[1] + src.slice(o, p + 1));
  }
  // class Name {
  const reClass = /\bclass\s+([A-Za-z_$][\w$]*)(?:\s+extends\s+[\w$.]+)?\s*\{/g;
  while ((m = reClass.exec(code))) {
    const b = m.index + m[0].length - 1; if (match[b] < 0) continue;
    add('class', m[1], m.index, match[b], m.index + m[0].indexOf(m[1], 5), src.slice(m.index, b).trim());
  }
  // name(…) { in a class or an object
  const reMethod = /\)\s*\{/g;
  while ((m = reMethod.exec(code))) {
    const c = m.index; const o = match[c]; if (o < 0) continue;
    const e = back(o - 1); if (e < 0 || !idc(at(e))) continue;
    let s = e; while (s > 0 && idc(at(s - 1))) s--;
    const name = code.slice(s, e + 1); if (NOT_A_METHOD.has(name) || (at(s) >= 48 && at(s) <= 57)) continue;
    let st = s;
    for (;;) {
      const q = back(st - 1); if (q < 0) break;
      if (code[q] === '*') { st = q; continue; }
      if (idc(at(q))) { let w = q; while (w > 0 && idc(at(w - 1))) w--; if (MODIFIERS.has(code.slice(w, q + 1))) { st = w; continue; } }
      break;
    }
    const q = back(st - 1); if (q >= 0 && !'{,;}'.includes(code[q])) continue;
    const b = c + m[0].length - 1; if (match[b] < 0) continue;
    add('method', name, st, match[b], s, code.slice(st, s) + name + src.slice(o, c + 1));
  }
  // switch (x) { case 'name': … }: each case can be asked for by its name
  const reSwitch = /\bswitch\s*\(/g;
  while ((m = reSwitch.exec(code))) {
    const o = m.index + m[0].length - 1; const p = match[o]; if (p < 0) continue;
    const b = ws(p + 1); if (code[b] !== '{' || match[b] < 0) continue;
    const e = match[b]; const lvl = nest[b] + 1;
    const marks = []; // every case and default of this switch itself
    const reCase = /\b(case|default)\b/g; reCase.lastIndex = b; let k;
    while ((k = reCase.exec(code)) && k.index < e) {
      if (nest[k.index] !== lvl || code[k.index - 1] === '.') continue;
      const colon = (() => { let j = k.index + k[0].length; while (j < e) { const ch = code[j]; if (ch === '(' || ch === '[' || ch === '{') { j = match[j] < 0 ? e : match[j] + 1; continue; } if (ch === ':') return j; j++; } return -1; })();
      if (colon < 0) continue;
      const lab = /^case\s*(['"])( *)\1\s*:$/.exec(code.slice(k.index, colon + 1));
      const ns = lab ? code.indexOf(lab[1], k.index) + 1 : -1;
      marks.push({ at: k.index, colon, name: lab ? src.slice(ns, ns + lab[2].length) : null, nameAt: ns });
      reCase.lastIndex = colon + 1;
    }
    const cases = [];
    for (let j = marks.length - 1; j >= 0; j--) {
      const mk = marks[j]; const next = marks[j + 1];
      mk.end = next ? (ws(mk.colon + 1) >= next.at ? next.end : back(next.at - 1)) : back(e - 1); // labels in a row share what follows
      if (mk.name != null) cases.unshift(mk);
    }
    if (cases.length < 3) continue;
    const sw = { kind: 'switch', name: `switch ${src.slice(o, p + 1).replace(/\s+/g, ' ')}`, start: m.index, end: e, nameAt: -1, cases: [] };
    sw.sig = sw.name.length > 60 ? sw.name.slice(0, 60) + '…' : sw.name;
    syms.push(sw);
    for (const mk of cases) { const s = { kind: 'case', name: mk.name, start: mk.at, end: mk.end, nameAt: mk.nameAt, sig: `case '${mk.name}'`, of: sw }; sw.cases.push(s); syms.push(s); }
  }

  // one thing found twice: keep the first; then who is inside whom
  const seen = new Set(); const list = [];
  for (const s of syms) { const key = s.kind === 'case' || s.kind === 'switch' ? `${s.kind}${s.start}` : `n${s.nameAt}`; if (seen.has(key)) continue; seen.add(key); list.push(s); }
  list.sort((a, b) => a.start - b.start || b.end - a.end);
  const open = [];
  for (const s of list) {
    while (open.length && open[open.length - 1].end < s.start) open.pop();
    s.parent = open.length ? open[open.length - 1] : null;
    s.level = 0; for (let p = s.parent; p; p = p.parent) if (p.kind !== 'switch' && p.kind !== 'case') s.level++;
    open.push(s);
  }
  return list;
}

// ---------------------------------------------------------------- files

const CODE_EXT = new Set(['.js', '.html', '.css']);
function walk(dir, tests, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.isDirectory() - b.isDirectory() || (a.name < b.name ? -1 : 1))) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) { if (!tests && abs === path.join(SRC, 'tests')) continue; walk(abs, tests, out); }
    else if (CODE_EXT.has(path.extname(e.name))) out.push(path.relative(ROOT, abs).replace(/\\/g, '/'));
  }
  return out;
}

const cache = new Map();
function load(rel) {
  if (cache.has(rel)) return cache.get(rel);
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const starts = [0]; for (let i = src.indexOf('\n'); i >= 0; i = src.indexOf('\n', i + 1)) starts.push(i + 1);
  const f = { rel, src, starts, count: Math.max(1, starts.length - (src.endsWith('\n') ? 1 : 0)), js: rel.endsWith('.js'), syms: null, L: null };
  f.lineOf = (off) => { let a = 0; let b = starts.length - 1; while (a < b) { const mid = (a + b + 1) >> 1; if (starts[mid] <= off) a = mid; else b = mid - 1; } return a + 1; };
  f.lineText = (ln) => { const a = starts[ln - 1]; let b = ln < starts.length ? starts[ln] - 1 : src.length; if (src.charCodeAt(b - 1) === 13) b--; return [a, b]; };
  cache.set(rel, f);
  return f;
}
function scan(rel) {
  const f = load(rel);
  if (f.syms) return f;
  if (!f.js) { f.syms = []; return f; }
  f.L = lex(f.src); f.syms = findSymbols(f.src, f.L);
  for (const s of f.syms) { s.line = f.lineOf(s.start); s.endLine = f.lineOf(s.end); }
  return f;
}

function resolveFile(arg) {
  const direct = arg.replace(/\\/g, '/').replace(/^\.\//, '');
  if (fs.existsSync(path.join(ROOT, direct)) && fs.statSync(path.join(ROOT, direct)).isFile()) return direct;
  const all = walk(SRC, true);
  const hit = (want) => all.filter((r) => r === want || r.endsWith('/' + want));
  let c = hit(direct); if (!c.length && !path.extname(direct)) c = hit(direct + '.js');
  if (c.length > 1) { const shallow = c.filter((r) => !r.startsWith('src/tests/')); if (shallow.length) c = shallow; }
  if (c.length === 1) return c[0];
  if (!c.length) {
    const near = all.filter((r) => path.basename(r).includes(path.basename(direct, '.js'))).slice(0, 8);
    fail(`No file "${arg}" under src/.${near.length ? ' Close: ' + near.join(', ') : ''}`);
  }
  fail(`"${arg}" is more than one file: ${c.join(', ')}`);
}

// ---------------------------------------------------------------- printing

const lines = [];
const say = (s = '') => lines.push(s);
function fail(msg) { process.stderr.write(msg + '\n'); process.exit(1); }
const cut = (s, w) => (w && s.length > w ? `${s.slice(0, w)} …(+${s.length - w})` : s);
const sigOf = (s, w = 70) => { const t = s.sig.replace(/\s+/g, ' '); return t.length > w ? t.slice(0, w) + '…' : t; };
const span = (s) => (s.line === s.endLine ? `${s.line}` : `${s.line}-${s.endLine}`);
const holder = (s) => { for (let p = s.parent; p; p = p.parent) if (p.kind !== 'switch') return p; return null; };

function opening(src) {
  let s = src.replace(/^﻿/, '').replace(/^#!.*\n/, '').replace(/^\s*['"]use strict['"];?\s*/, '').trimStart();
  let text = '';
  if (s.startsWith('//')) { const got = []; for (const ln of s.split('\n')) { const t = ln.trim(); if (!t.startsWith('//')) break; got.push(t.replace(/^\/\/+\s?/, '')); } text = got.join(' '); }
  else if (s.startsWith('/*')) { const e = s.indexOf('*/'); text = s.slice(2, e < 0 ? 400 : e).split('\n').map((ln) => ln.replace(/^\s*\*+\s?/, '')).join(' '); }
  else if (s.startsWith('<!--')) { const e = s.indexOf('-->'); text = s.slice(4, e < 0 ? 400 : e); }
  text = text.replace(/\s+/g, ' ').trim()
    .replace(/\s*\((?:[^()]*\b20\d\d\b[^()]*|(?:Beta|Prototype) [^()]*|\d+\.\d+)\)/g, '') // (Beta 3.42), (6 Dec 2026, Glinn)
    .replace(/^(?:(?:Beta |Prototype )?[\d.]+|I\d+ \(Glinn\)|(?:Second|Third) Builder \([^)]*\)):\s*/, '').trim();
  const rest = text.slice(25).search(/\. /); // the first sentence
  if (rest >= 0) text = text.slice(0, 25 + rest);
  return text.charAt(0).toUpperCase() + text.slice(1).replace(/[.:]$/, '');
}

function mainObject(f) {
  const total = f.count;
  const tops = f.syms.filter((s) => !s.parent && (s.kind === 'const' || s.kind === 'class'));
  return tops.filter((s) => s.endLine - s.line + 1 >= Math.max(20, total * 0.1)).slice(0, 3).map((s) => s.name).join(', ');
}

// ---------------------------------------------------------------- commands

function cmdFiles(args, opt) {
  const want = (args[0] || '').toLowerCase();
  let dir = null; let shown = 0;
  for (const rel of walk(SRC, opt.tests)) {
    const f = scan(rel);
    const about = ABOUT[rel] || opening(f.src) || '';
    const obj = f.js ? mainObject(f) : '';
    if (want && !`${rel} ${obj} ${about}`.toLowerCase().includes(want)) continue;
    const d = path.posix.dirname(rel); if (d !== dir) { dir = d; say(`${d}/`); }
    const kb = Math.max(1, Math.round(Buffer.byteLength(f.src) / 1024));
    say(`  ${path.posix.basename(rel)}  ${f.count} L  ${kb} KB${obj ? `  [${obj}]` : ''}  ${cut(about, opt.full ? 0 : opt.width || 120)}`);
    shown++;
  }
  if (!shown) say(`No file matches "${args[0]}".`);
}

function cmdSymbols(args, opt) {
  if (!args[0]) fail('symbols <file> [text]');
  const f = scan(resolveFile(args[0]));
  if (!f.js) fail(`${f.rel}: only .js files have symbols. Use find, or show ${f.rel} <a>-<b>.`);
  const want = (args[1] || '').toLowerCase();
  const maxLevel = opt.depth != null ? opt.depth - 1 : Infinity;
  say(`${f.rel}  ${f.count} lines${f.L.bad ? `  (${f.L.bad} brackets do not pair: read with care)` : ''}`);
  let hidden = 0; let shown = 0; const vis = [];
  for (const s of f.syms) {
    if (s.kind === 'case') continue;
    if (want) { // (the text "switch" lists every switch with all its cases)
      if (s.kind === 'switch') { const hit = s.sig.toLowerCase().includes(want) ? s.cases : s.cases.filter((c) => c.name.toLowerCase().includes(want)); if (hit.length) { const h = holder(s); say(`${span(s)}  ${sigOf(s)}${h ? `  in ${h.name}` : ''}: ${hit.map((c) => `${c.name} ${c.line}`).join(', ')}`); shown++; } continue; }
      if (!s.name.toLowerCase().includes(want)) continue;
      const h = holder(s); say(`${span(s)}  ${sigOf(s)}${h ? `  in ${h.name}` : ''}`); shown++; continue;
    }
    if (s.level > maxLevel) { hidden++; continue; }
    // without --all: what is nested in a function and short is left out (the helpers of one function)
    if (!opt.all && opt.depth == null) {
      const h = holder(s);
      if (h && (h.hidden || (s.kind !== 'switch' && s.level >= 2 && s.endLine - s.line < 8 && h.kind !== 'class' && h.kind !== 'const'))) { s.hidden = true; hidden++; continue; }
    }
    vis.push(s); shown++;
  }
  const oneLine = (s) => s.kind !== 'switch' && s.line === s.endLine;
  for (let i = 0; i < vis.length; i++) {
    const s = vis[i]; const pad = '  '.repeat(Math.min(s.level, 6));
    if (!opt.all && oneLine(s)) { // three or more one-liners in a row: one line, the names and where
      let j = i; while (j < vis.length && oneLine(vis[j]) && vis[j].parent === s.parent) j++;
      if (j - i >= 3) { say(`${pad}${vis.slice(i, j).map((x) => `${x.name} ${x.line}`).join(', ')}`); i = j - 1; continue; }
    }
    if (s.kind === 'switch') say(`${pad}${span(s)}  ${sigOf(s)}: ${s.cases.map((c) => `${c.name} ${c.line}`).join(', ')}`);
    else say(`${pad}${span(s)}  ${sigOf(s)}`);
  }
  if (want && !shown) say(`Nothing named like "${args[1]}".`);
  if (hidden) say(`(${hidden} small nested ones not listed: --all, or symbols ${path.posix.basename(f.rel)} <text>)`);
}

function printLines(f, a, b, opt, from = -1, to = -1) {
  const w = opt.full ? 0 : opt.width || 200;
  for (let ln = a; ln <= b; ln++) {
    let [s, e] = f.lineText(ln); let pre = ''; let post = '';
    if (ln === a && from > s && f.src.slice(s, from).trim()) { s = from; pre = '… '; } // the function starts in the middle of a line
    if (ln === b && to >= 0 && e - (to + 1) > 40) { e = to + 1; post = ' …'; }
    say(`${ln}  ${pre}${cut(f.src.slice(s, e), w)}${post}`);
  }
}

function printSym(f, s, opt) {
  const h = holder(s); const total = s.endLine - s.line + 1;
  say(`${f.rel}:${span(s)}  ${sigOf(s, 100)}${h ? `  in ${h.kind === 'case' ? `case '${h.name}'` : h.name}` : ''}  (${total} line${total > 1 ? 's' : ''})`);
  // the comment right above it belongs to it
  let top = s.line;
  if (!f.src.slice(f.lineText(s.line)[0], s.start).trim()) {
    while (top > 1 && s.line - top < 6) { const [a, b] = f.lineText(top - 1); const t = f.src.slice(a, b); const k = a + (t.length - t.trimStart().length); if (!t.trim() || f.L.kind[k] !== 1) break; top--; }
  }
  if (top < s.line) printLines(f, top, s.line - 1, opt);
  const max = opt.all ? Infinity : opt.lines || 120;
  if (total <= max) { printLines(f, s.line, s.endLine, opt, s.start, s.end); return; }
  const last = s.line + max - 1;
  printLines(f, s.line, last, opt, s.start, -1);
  const inside = f.syms.filter((x) => x.start > s.start && x.end <= s.end && x.line > last && x.kind !== 'switch' && (x.kind === 'case' || x.endLine - x.line >= 3)).slice(0, 30);
  say(`… ${s.endLine - last} more lines, to ${s.endLine}.${inside.length ? ` Further in: ${inside.map((x) => `${x.name} ${x.line}`).join(', ')}.` : ''} All of it: --all. A part: show ${path.posix.basename(f.rel)} <a>-<b>`);
}

function cmdShow(args, opt) {
  if (!args.length) fail('show [file] <name>   or   show <file> <a>-<b>   or   show <file> <line>');
  if (args.length === 1) { // a name, wherever it is
    const name = args[0].split('.').pop(); let n = 0;
    for (const rel of walk(SRC, opt.tests)) {
      if (!rel.endsWith('.js') || !load(rel).src.includes(name)) continue;
      const f = scan(rel);
      for (const s of f.syms) if (s.name === name && s.kind !== 'switch') { if (n++) say(); printSym(f, s, opt); }
    }
    if (!n) say(`Nothing is declared as "${name}" under src/. Try: find ${name}`);
    return;
  }
  const f = scan(resolveFile(args[0])); const what = args[1];
  const range = /^(\d+)(?:-(\d+))?$/.exec(what);
  if (range) {
    const a = Math.max(1, +range[1]);
    if (range[2]) { printLines(f, a, Math.min(f.count, Math.max(a, +range[2])), opt); return; }
    if (a > f.count) fail(`${f.rel} has ${f.count} lines.`);
    const off = f.starts[a - 1]; const end = f.lineText(a)[1];
    const round = f.syms.filter((s) => s.kind !== 'switch' && s.start <= end && s.end >= off).sort((x, y) => (x.end - x.start) - (y.end - y.start))[0];
    if (round) printSym(f, round, opt); else printLines(f, Math.max(1, a - 5), Math.min(f.count, a + 20), opt);
    return;
  }
  const name = what.replace(/^['"]|['"]$/g, '');
  let hits = f.syms.filter((s) => s.name === name && s.kind !== 'switch');
  if (!hits.length && name.includes('.')) hits = f.syms.filter((s) => s.name === name.split('.').pop() && s.kind !== 'switch');
  if (!hits.length) {
    const near = f.syms.filter((s) => s.kind !== 'switch' && s.name.toLowerCase().includes(name.toLowerCase())).slice(0, 20);
    say(`Nothing is declared as "${name}" in ${f.rel}.${near.length ? ` Close: ${near.map((s) => `${s.name} ${s.line}`).join(', ')}` : ` Try: find ${name}`}`);
    return;
  }
  hits.forEach((s, i) => { if (i) say(); printSym(f, s, opt); });
}

function cmdFind(args, opt) {
  if (!args[0]) fail('find <name> [file]');
  const term = args[0];
  const esc = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`${idc(term.charCodeAt(0)) ? '(?<![\\w$])' : ''}${esc}${idc(term.charCodeAt(term.length - 1)) ? '(?![\\w$])' : ''}`, 'g');
  const files = args[1] ? [resolveFile(args[1])] : walk(SRC, opt.tests);
  const w = opt.full ? 0 : opt.width || 160;
  const hits = []; const ORDER = { def: 0, use: 1, str: 2, cmt: 3 };
  files.forEach((rel, fi) => {
    if (!load(rel).src.includes(term)) return;
    const f = scan(rel); const defs = new Set(f.syms.map((s) => s.nameAt));
    let m; let lastLn = -1; let lastCol = -1; let lastHit = null;
    re.lastIndex = 0;
    while ((m = re.exec(f.src))) {
      const off = m.index; const ln = f.lineOf(off); const [a, b] = f.lineText(ln); const col = off - a;
      if (ln === lastLn && w && col - lastCol < w * 0.6) { lastHit.more++; continue; } // already in the part shown
      const k = f.L ? f.L.kind[off] : 0;
      const cls = k === 1 ? 'cmt' : k ? 'str' : defs.has(off) ? 'def' : 'use';
      // what it is in: the smallest function (and case) round it
      let fn = null; let cs = null;
      for (const s of f.syms) {
        if (s.start > off) break;
        if (s.end < off || s.nameAt === off || s.kind === 'switch') continue;
        if (s.kind === 'case') cs = s; else if (s.kind !== 'const' || !fn || s.start > fn.start) { fn = s; if (cs && cs.start < s.start) cs = null; }
      }
      const where = fn ? `${fn.name}${cs && cs.start > fn.start ? ` '${cs.name}'` : ''}` : cs ? `'${cs.name}'` : '';
      let text;
      if (!w || b - a <= w) text = f.src.slice(a, b).trim();
      else { const s0 = Math.max(a, Math.min(off - Math.round(w * 0.35), b - w)); const e0 = Math.min(b, s0 + w); text = `${s0 > a ? '…' : ''}${f.src.slice(s0, e0).trim()}${e0 < b ? '…' : ''}`; }
      lastHit = { rel, fi, ln, off, cls, where, text, more: 0 }; lastLn = ln; lastCol = col;
      hits.push(lastHit);
    }
  });
  const shown = hits.filter((h) => !(opt.code && h.cls === 'cmt'));
  if (!shown.length) { say(`"${term}" is nowhere${args[1] ? ` in ${files[0]}` : ' under src/'}${opt.tests ? '' : ' (src/tests not searched: --tests)'}.`); return; }
  shown.sort((x, y) => ORDER[x.cls] - ORDER[y.cls] || x.fi - y.fi || x.off - y.off);
  const count = (c) => shown.filter((h) => h.cls === c).length;
  const nFiles = new Set(shown.map((h) => h.rel)).size;
  say(`${term}: ${count('def')} declared, ${count('use')} used, ${count('str')} in strings, ${count('cmt')} in comments; ${nFiles} file${nFiles > 1 ? 's' : ''}`);
  const max = opt.all ? Infinity : opt.lines || 60;
  for (const h of shown.slice(0, max)) say(`${h.rel}:${h.ln}  ${h.cls}${h.where ? `  in ${h.where}` : ''}  | ${h.text}${h.more ? `  (+${h.more} more on this line)` : ''}`);
  if (shown.length > max) {
    const rest = new Map(); for (const h of shown.slice(max)) rest.set(h.rel, (rest.get(h.rel) || 0) + 1);
    say(`… ${shown.length - max} more: ${[...rest].map(([r, c]) => `${path.posix.basename(r)} ${c}`).join(', ')}. All: --all. Narrower: find ${term} <file>, --code`);
  }
}

function cmdCheck(args, opt) {
  let n = 0; let total = 0; const t0 = Date.now();
  for (const rel of walk(SRC, opt.tests)) {
    if (!rel.endsWith('.js')) continue;
    const f = scan(rel); n++; total += f.syms.length;
    if (f.L.bad) say(`${rel}: ${f.L.bad} brackets do not pair`);
  }
  say(`${n} files, ${total} symbols, ${Date.now() - t0} ms`);
}

// ---------------------------------------------------------------- start

const HELP = `node scripts/code-map.js <command>
  files [text]            every code file under src/: lines, size, main object, what it is for
  symbols <file> [text]   functions, methods, objects and switch cases of a file, with lines
  show [file] <name>      one function, case or object with line numbers (long lines cut at 200)
  show <file> <a>-<b>     these lines;  show <file> <line>: the function round that line
  find <name> [file]      every place a name is used: file:line, what it is in, the part of the line round it
  check                   files the scanner cannot read cleanly
  --all  --full  --width=N  --lines=N  --depth=N  --code  --tests`;

function main() {
  const opt = {}; const args = [];
  for (const a of process.argv.slice(2)) {
    const m = /^--([a-z]+)(?:=(.*))?$/.exec(a);
    if (m) opt[m[1]] = m[2] == null ? true : /^\d+$/.test(m[2]) ? +m[2] : m[2]; else args.push(a);
  }
  const cmd = args.shift();
  const run = { files: cmdFiles, symbols: cmdSymbols, show: cmdShow, find: cmdFind, check: cmdCheck }[cmd];
  if (!run) { console.log(HELP); return; }
  run(args, opt);
  process.stdout.on('error', () => {});
  process.stdout.write(lines.join('\n') + '\n');
}

main();
