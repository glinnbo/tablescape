// Takes what is private out of a problem report and out of Copy log (24 Dec 2026, Glinn): reports are posted in a public
// Discord channel. Names become "Campaign 1", "Map 3", "Phone 1", files "file-4.png", the same in every file of one
// report, so what happened can still be followed. Ids stay (they are random), so do the app's own files in an error.
//   make({ home, user, host, app: [folders], library, names: [[kind, name]], ids: [] }) → { text(log), data(object, opts), name(kind, v), file(path) }
// In doubt a text is taken out: a new setting or log line that holds a name should not need a rule here.
'use strict';

const { pathToFileURL } = require('url');

const EXT = 'png|jpe?g|webp|gif|avif|bmp|svg|webm|mp4|m4v|mov|mp3|ogg|opus|wav|flac|m4a|dd2vtt|uvtt|df2vtt|tablescape|zip|pdf|md|markdown|txt|json|db';
const HAS_EXT = new RegExp(`\\.(?:${EXT})\\b`, 'i');
const FILE_NAME = new RegExp(`[^\\n:;,"'()|<>\\u0001\\u0002]{1,160}?\\.(?:${EXT})\\b`, 'gi');
const HEAD = /^(\d{4}-\d\d-\d\dT[\d:.]+Z \[\w+\] )(.*)$/;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const OWN_FILES = /^(campaign|settings|library|benchmarks|package)\.json$/i;

// lines of our own log that hold a name without quotes: [before, name, after], and what the name is
const LINES = [
  [/^(backup [\d-]+ \S+(?: \(\d+\))? of )(.+)()$/, 'Campaign'],
  [/^(\d+ map file\(s\) of )(.+)( could not be read)/, 'Campaign'],
  [/^(campaign (?:restored from Recently deleted|deleted for good|deleted \(in Recently deleted\)): )(.+?)((?:-\d{13})?)$/, 'Campaign'],
  [/^(demo: )(.+)(, \d+ maps, \d+ files)$/, 'Campaign'],
  [/^(import ".*": )(.+)(, \d+ files \()/, 'Campaign'],
  [/^(ready: .* Ready list of )(.+)()$/, 'Chapter'],
  [/^(trigger )(.+?)(, (?:step \w+|taking back): )/, 'Trigger'],
  [/^(library: pack )(.+?)( added \(|: )/, 'Pack'],
  [/^(library move: Campaigns\/)([^/]+)(\/(?:maps\/)?[^/]+\.json: )/, 'Campaign'], // (audit 25 Dec 2026: an apostrophe in it left half of the name standing)
  [/^(loop recorded: )(.+)( \d+x\d+ )/, 'Recording'],
  [/^(roomlights ikea )(.+?)(: )/, 'Lamp'],
];

function make({ home = '', user = '', host = '', app = [], library = '', names = [], ids = [] } = {}) {
  const known = new Map(); // a name, in small letters → its stand-in
  const count = {};
  const norm = (s) => String(s).trim().toLowerCase();
  function name(kind, v) {
    const k = norm(v);
    if (!k) return '';
    if (!known.has(k)) { count[kind] = (count[kind] || 0) + 1; known.set(k, `${kind} ${count[kind]}`); }
    return known.get(k);
  }
  const files = new Map(); let nFiles = 0; let nFolders = 0;
  const keepId = new Set(ids.map(norm));
  // a path or a file name → "file-3.png"; the same file has the same number, whichever way its path is written
  function file(p) {
    let s = String(p);
    if (/^file:/i.test(s) || /%[0-9a-f]{2}/i.test(s)) { try { s = decodeURIComponent(s.replace(/[?#].*$/, '')); } catch { /* as it is */ } }
    const base = s.replace(/[\\/]+$/, '').split(/[\\/]/).pop().trim();
    const m = /^(.*)\.([a-z0-9]{1,10})$/i.exec(base);
    if (m && (OWN_FILES.test(base) || keepId.has(norm(m[1])))) return base;
    const k = norm(base);
    if (!files.has(k)) files.set(k, m ? `file-${++nFiles}.${m[2].toLowerCase()}` : `(folder ${++nFolders})`);
    return files.get(k);
  }
  for (const [kind, v] of names) if (v) name(kind, v);

  // names that are in the text without quotes. Short ones would hit ordinary words
  const listed = [...new Set(names.map((x) => String(x[1] || '').trim()).filter((s) => s.length >= 3))].sort((a, b) => b.length - a.length);
  const LISTED = listed.length ? new RegExp(`(?<![\\w.-])(?:${listed.map(esc).join('|')})(?![\\w-]|\\.\\w)`, 'gi') : null;
  const people = [...new Set([user, String(home).split(/[\\/]/).pop(), host].map((s) => String(s || '').trim()).filter((s) => s.length >= 3))];
  const PEOPLE = people.length ? new RegExp(`(?<![\\w-])(?:${people.map(esc).join('|')})(?![\\w-])`, 'g') : null;
  // the app's own folder, as a path, with / and as an address
  const roots = app.filter(Boolean).flatMap((d) => { const u = pathToFileURL(d).href; return [u, d, d.replace(/\\/g, '/')]; }).sort((a, b) => b.length - a.length);
  const APP = roots.length ? new RegExp(`(?:${roots.map(esc).join('|')})(?=[\\\\/])([^\\s'")<>]*)`, 'gi') : null;

  const LIB = library ? new RegExp(`${esc(library.replace(/[\\/]+$/, ''))}(?![\\\\/\\w])`, 'gi') : null; // (the folder itself; a file in it is a path like any other)

  const plain = (s) => s
    .replace(/\b(?:10|127|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){2,3}\b(?!\.\d)/g, (m) => (m.split('.').length === 4 && !m.startsWith('127.') ? '(address)' : m))
    .replace(/\b(?:fe80|f[cd][0-9a-f]{2}|2[0-9a-f]{3}):(?:[0-9a-f]{0,4}:){1,6}[0-9a-f]{0,4}(?:%\w+)?/gi, '(address)')
    .replace(/\b(?:[0-9a-f]{2}[:-]){5,7}[0-9a-f]{2}\b/gi, '(device)')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/gi, '(mail)');

  function message(line) {
    const kept = [];
    const keep = (s) => { kept.push(s); return `\u0001${kept.length - 1}\u0002`; };
    let s = line.replace(/[\u0001\u0002]/g, '');
    if (APP) s = s.replace(APP, (m, rest) => keep(`(app)${rest}`));
    if (LIB) s = s.replace(LIB, () => keep('(library)'));
    for (const [re, kind] of LINES) s = s.replace(re, (m, a, n, b) => `${a}${keep(name(kind, n))}${b}`);
    // whole paths: in quotes (a name may hold an apostrophe), as an address, or bare
    s = s.replace(/'((?:[a-z]:[\\/]|\\\\)[^\n]*?)'(?=\s->|\s*$|[,;:)\]])/gi, (m, p) => keep(`'${file(p)}'`));
    s = s.replace(/"((?:[a-z]:[\\/]|\\\\)[^"\n]*)"/gi, (m, p) => keep(`"${file(p)}"`));
    s = s.replace(/file:\/\/[^\s'")<>]+/gi, (m) => { const at = /(?::\d+){1,2}$/.exec(m); return keep(file(at ? m.slice(0, at.index) : m) + (at ? at[0] : '')); });
    s = s.replace(/(?<![\w])(?:[a-z]:[\\/]|\\\\(?=\w))(?:[^\\/:*?"<>|\n\u0001]*[\\/])*(?:[^\\/:*?"<>|\n\u0001]*?\.[a-z0-9]{1,10}(?![\w.])|[^\\/:*?"<>|\n\u0001]*?(?= -> |: |, |$)|[^\\/\s:*?"<>|\u0001]*)/gi, (m) => keep(file(m)));
    // anything in quotes: a name or a piece of somebody's file (the keys, dates and numbers of a JSON piece stay)
    s = s.replace(/"([^"\n]*)"/g, (m, q, at, all) => {
      if (/^[\d:. -]*$/.test(q) || /^\u0001\d+\u0002$/.test(q)) return m;
      if (/[{,]\s*$/.test(all.slice(0, at)) && /^\s*:/.test(all.slice(at + m.length)) && /^[a-z]\w*$/i.test(q)) return m;
      return keep(`"${HAS_EXT.test(q) ? file(q) : name('name', q)}"`);
    });
    if (HAS_EXT.test(s)) s = s.replace(FILE_NAME, (m) => { const lead = /^\s*/.exec(m)[0]; return lead + keep(file(m)); });
    if (LISTED) s = s.replace(LISTED, (m) => keep(name('name', m)));
    s = plain(s);
    if (PEOPLE) s = s.replace(PEOPLE, '(user)');
    for (let i = 0; i < 3 && s.includes('\u0001'); i++) s = s.replace(/\u0001(\d+)\u0002/g, (m, n) => kept[n]);
    return s;
  }
  const text = (t) => String(t).split('\n').map((l) => { const cr = l.endsWith('\r') ? '\r' : ''; const b = cr ? l.slice(0, -1) : l; const m = HEAD.exec(b); return (m ? m[1] + message(m[2]) : message(b)) + cr; }).join('\n');

  // an object (settings, benchmarks): words of the app stay ("high", "ink", an id, a colour), everything else goes
  const NAMED = /(?:label|name|names|room|title|text|note|dir|path|file|root|url|noeye|player|owner)$/i;
  const ADDRESS = /^(?:host|addr|address|ip)$/i;
  const LISTS = /^(?:soundPads|portrait[A-Z]\w*)$/; // (their keys are the GM's own files)
  const WORD = /^(?:[a-z][\w-]{0,31}|#[0-9a-f]{3,8}|\d[\d.:TZ-]*|\(removed\))$/;
  const isPath = (v) => /[\\/]/.test(v) || HAS_EXT.test(v);
  function data(v, { keep = [], named = {} } = {}) {
    const go = (x, key) => {
      if (Array.isArray(x)) return x.map((y) => go(y, key));
      if (x && typeof x === 'object') {
        return Object.fromEntries(Object.entries(x).map(([k, y]) => {
          let nk = k;
          if (/^(?:gv|ik|hu):/.test(k)) nk = name('Lamp', k);
          else if (isPath(k)) nk = file(k);
          else if (LISTS.test(key) || !/^[\w-]{1,40}$/.test(k)) nk = name('name', k);
          return [nk, go(y, k)];
        }));
      }
      if (typeof x !== 'string' || !x || x === '(removed)' || keep.includes(key)) return x;
      if (ADDRESS.test(key)) return '(address)';
      if (named[key]) return name(named[key], x);
      if (isPath(x)) return file(x);
      if (NAMED.test(key) || !WORD.test(x) || known.has(norm(x))) return name('name', x);
      return x;
    };
    return go(v, '');
  }
  return { text, data, name, file };
}
module.exports = { make };
