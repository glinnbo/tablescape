#!/usr/bin/env node
// Builds src/renderer/icons.js from Tabler Icons (MIT) so the app ships only
// the ~60 icons it uses, inline, with no font or network dependency.
//   node scripts/build-icons.js
const fs = require('fs');
const path = require('path');

const NAMES = [
  'cpu', 'book', 'lifebuoy', 'package', // Beta 1: draw benchmark, guide, report a problem
  'alphabet-runes', 'galaxy', 'window', 'waves-electricity', 'cloud-up', 'fountain', 'iceberg', 'spider', 'sparkles-2', 'wheat', 'droplet-half-2', 'volcano',
  'ripple-down', 'bubble', 'haze', 'scuba-mask', 'cone', 'sparkle', 'bulb-off', 'meteor', 'ripple-up', 'mountain', // Beta 2: effects
  'wifi', 'router', 'stars', 'key', // Beta 3: room lights
  'armchair', 'arrow-up', 'power', // Beta 3.3: room lights setup
  'device-mobile', 'device-tablet', 'qrcode', 'layout-board', 'access-point', 'wifi-off', 'drag-drop', 'hand-click', 'pointer-off', 'arrows-diagonal-2', // Beta 4: phone & tablet
  'user-question', 'screen-share', 'cards', 'presentation', // Beta 4.1: the deck editor, the player screen
  'id-badge-2', 'ear', 'language', 'color-swatch', // Beta 4.2: the character cards
  'pinned-off', // 4.3: panels on the rail
  'user-x', 'stack-front', 'cloud-down', // Prototype 17/18/20: not a player token, an asset in front of the effects
  'device-desktop', // 4.3: Options → This screen
  'home', 'pointer', 'arrows-move', 'cloud-fog', 'target', 'photo', 'stack-2', 'grid-4x4', 'volume', 'volume-off', 'movie',
  'device-tv', 'help', 'eye', 'eye-off', 'trash', 'copy', 'rotate-clockwise', 'plus', 'minus', 'x', 'chevron-down',
  'chevron-up', 'chevron-left', 'chevron-right', 'player-play', 'cast', 'arrow-back-up', 'arrow-forward-up',
  'maximize', 'brush', 'square', 'circle', 'settings', 'folder', 'search', 'dots', 'pencil', 'map-2', 'dice-5',
  'music', 'sparkles', 'user', 'arrow-bar-to-up', 'credit-card', 'grip-vertical', 'check', 'alert-triangle',
  'screen-share-off', 'keyboard', 'focus-2', 'arrows-maximize', 'ruler-2', 'wand', 'book-2', 'map-pin', 'refresh',
  'layout-grid', 'player-pause', 'circle-dashed', 'square-dashed',
  'snowflake', 'bolt', 'wave-sine', 'droplet', 'skull', 'ghost', 'sun', 'hexagon', 'brain', 'cloud', 'leaf', 'moon',
  'triangle', 'line', 'user-circle', 'campfire', 'candle', 'star', 'bug', 'ripple', 'plant', 'grain', 'circle-off',
  'cloud-rain', 'cloud-storm', 'flame', 'lock', 'lock-open', 'eraser', 'bulb', 'hexagons', 'rotate-2', 'hourglass',
  'ruler-measure', 'zoom-in',
  'users', 'trees', 'adjustments-horizontal', 'palette', 'clock', 'bookmark', 'bookmarks', 'tag', 'arrows-minimize',
  'flip-vertical', 'arrow-bar-to-down', 'spray', 'rotate', 'circle-half-2', 'gauge', 'resize', 'arrows-shuffle',
  'category', 'star-off', 'box', 'building-castle', 'volume-3', 'chess-rook',
  'user-plus', 'scribble', 'ballpen', 'typography', 'circle-number-1', 'plus-minus', 'note', 'trending-up', 'trending-down',
  'heartbeat', 'player-stop', 'player-track-next', 'swords', 'tools', 'shadow',
  'messages', 'briefcase', 'list-numbers', 'coffee', 'window-off', 'umbrella', 'rotate-360', 'brand-github', 'route', 'world', 'message', 'backpack', 'flag', 'arrow-down', 'building-community', 'tower', 'anchor', 'sailboat', 'tent', 'beer', 'building-church', 'building-monument', 'building-bridge', 'pick', 'diamond', 'exclamation-mark', 'crown', 'key', 'building-store', 'door', 'eraser', 'hand-grab', 'pencil', 'typography', 'cloud-rain', 'sun', 'cloud-storm', 'snowflake', 'mist', 'focus-centered', 'device-tv', 'arrows-maximize', 'zoom-in', 'zoom-out', 'speakerphone', 'script', 'flip-horizontal', 'user-check', 'player-skip-back',
  'player-skip-forward', 'arrow-left', 'arrow-right', 'device-floppy', 'tornado', 'mist', 'wind', 'flower',
  'wall', 'door', 'door-enter', 'border-outer', 'vector', 'file-import', 'eye-check',
  'beach', 'flask', 'spiral', 'app-window',
  'helmet', 'sun-high', 'lamp-2', 'car', 'barrel', 'line-dashed', 'sign-right', // 5 Dec 2026: the lights of Cyberpunk RED (a headlamp, a flashlight, a work light, headlights, a burning barrel, a neon strip; 6 Dec: Neon sign)
  'notes', 'clock-edit', 'file-export', 'sunrise', 'sunset', 'mountain', 'polygon', 'building-arch', 'transition-right', 'drag-drop-2', 'sun-moon', 'hand-move',
  'file-search', 'history', 'clipboard-copy', 'circle-check', 'info-circle', 'restore',
  'sun-low', // 4.9: window light
  'color-picker', // YS11: the colour panel's pipette
  // 1.3: off-table items, Build pin, picture settings, moments, cues, add from PC, big preview
  'pin', 'pinned', 'focus-centered', 'zoom-scan', 'brightness', 'contrast', 'temperature', 'color-filter', 'adjustments',
  'wave-saw-tool', 'biohazard', 'droplets', 'bomb', 'activity-heartbeat', 'sun-high', 'clock-pause', 'dragon', 'confetti', 'flare',
  'keyframes', 'folder-plus', 'picture-in-picture', 'arrows-diagonal',
  // 1.4: the party, Spotify
  'users-group', 'brand-spotify', 'playlist', 'playlist-add', 'heart', 'disc', 'link', 'unlink', 'external-link', 'magnet', 'walk',
  'device-speaker', 'devices', 'music-search', 'list', 'logout', 'player-track-prev', 'repeat', 'volume-2', 'eye-bolt', 'lamp', 'moon-stars',
  // 1.5: dice
  'dice', 'chart-pie', 'heart-broken', 'target-arrow',
  'user-off', 'file-alert', 'calendar', 'circle-x', 'checklist',
  // 1.9: initiative, tables for the wheel
  'sort-descending', 'shield', 'column-insert-right', 'table-import', 'table-export', 'clipboard-text', 'users-minus', 'hash', 'tags', 'table', 'books',
  // 2.1: snapshots, fog on the hotbar
  'camera', 'download', 'cloud-off', 'send',
  // 4.5: the room lights a little darker or brighter
  'brightness-up', 'brightness-down',
  // Prototype 1: the players' phones move their tokens
  'run', 'device-gamepad-2', 'hand-stop', 'user-edit', 'compass',
  'stairs', // Beta 3.22: Oldschool maps
  'feather', // Second Builder (second-birds): Birds, Circling birds, Birds take flight
  'bat', 'butterfly', // Second Builder (second-bats-insects): Bats, Bat swarm, Insects
  'fish', 'paw', // Second Builder (second-ground-life): Fish, Critters
  'circle-dotted', // Second Builder (second-sun-sand-gears): Tumbleweeds
  'topology-star', 'file-text', 'git-fork', 'plug-connected', 'plug-connected-x', // 6 Dec 2026: netrunning (Cyberpunk RED)
  'device-cctv', 'crosshair', 'radar', // 7 Dec 2026: the security devices the NET shows
  'truck', 'motorbike', 'plane', 'car-crash', // 8 Dec 2026: vehicles (Cyberpunk RED cover)
  'pentagram', 'pray', 'arrows-left-right', 'medal', 'shield-heart', 'shield-check', 'bone', // 14 Dec 2026: the phones' icons of the new buffs and debuffs, Cyberpunk RED's injuries
  'lasso', 'grid-dots', 'arrow-bar-up', 'arrow-bar-down', 'shoe', // 25 Dec 2026: the Fog lasso, a spell area's Squares, a token to another floor, footsteps
];

const dir = path.join(__dirname, '..', 'node_modules', '@tabler', 'icons', 'icons', 'outline');
const out = {};
for (const n of NAMES) {
  const svg = fs.readFileSync(path.join(dir, `${n}.svg`), 'utf8');
  const body = svg
    .replace(/^[\s\S]*?<svg[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '')
    .replace(/<path stroke="none" d="M0 0h24v24H0z" fill="none"\s*\/>/, '')
    .replace(/\s*\n\s*/g, '')
    .trim();
  out[n] = body;
}
// Beta 3.0: the official Discord and Ko-fi logos (filled, in their brand colours) for the links to the community and
// the tip jar, from Simple Icons (CC0; the logos stay the trademarks of Discord and Ko-fi, used here to link to them).
const BRANDS = { 'logo-discord': 'discord', 'logo-kofi': 'kofi' };
const brands = {};
const siDir = path.join(__dirname, '..', 'node_modules', 'simple-icons', 'icons');
for (const [name, slug] of Object.entries(BRANDS)) {
  const svg = fs.readFileSync(path.join(siDir, `${slug}.svg`), 'utf8');
  const d = /<path d="([^"]+)"/.exec(svg);
  if (!d) throw new Error(`no path in ${slug}.svg`);
  brands[name] = d[1];
}
// (22 Dec 2026) the app's own look: the coloured part of each icon, worked out from scripts/icons-two-tone.js
const { TONE, OWN } = require('./icons-two-tone.js');
const SIZE = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7 };
function linesOf(body) { // the single lines of an icon, each with absolute numbers
  const all = []; const r = (v) => String(Math.round(v * 100) / 100);
  for (const [, d] of body.matchAll(/<path\b[^>]*?\bd="([^"]*)"/g)) {
    let x = 0; let y = 0; let sx = 0; let sy = 0; let cur = null;
    const begin = () => { cur = { d: `M${r(x)} ${r(y)}`, end: false }; all.push(cur); sx = x; sy = y; };
    for (const [, c, text] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
      const k0 = c.toLowerCase(); const rel = c === k0; const nums = []; let rest = text;
      if (k0 === 'z') { cur.d += 'z'; cur.end = true; x = sx; y = sy; continue; }
      while (rest.trim()) {
        const flag = k0 === 'a' && [3, 4].includes(nums.length % 7); // (an arc's two flags may stand without a space)
        const m = rest.match(flag ? /^[\s,]*([01])/ : /^[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/);
        if (!m) throw new Error(`cannot read ${d}`);
        nums.push(Number(m[1])); rest = rest.slice(m[0].length);
      }
      for (let i = 0; i < nums.length; i += SIZE[k0]) {
        const a = nums.slice(i, i + SIZE[k0]);
        if (k0 === 'm' && i === 0) { x = rel ? x + a[0] : a[0]; y = rel ? y + a[1] : a[1]; begin(); continue; }
        const k = k0 === 'm' ? 'l' : k0; if (cur.end) begin();
        if (rel) { if (k === 'h') a[0] += x; else if (k === 'v') a[0] += y; else if (k === 'a') { a[5] += x; a[6] += y; } else for (let j = 0; j < a.length; j += 2) { a[j] += x; a[j + 1] += y; } }
        if (k === 'h') x = a[0]; else if (k === 'v') y = a[0]; else { x = a[a.length - 2]; y = a[a.length - 1]; }
        cur.d += k.toUpperCase() + a.map(r).join(' ');
      }
    }
  }
  return all.map((l) => l.d);
}
if (process.argv[2] === '--lines') { linesOf(out[process.argv[3]] || '').forEach((d, i) => console.log(i, d)); process.exit(); }
const tone = {};
for (const [name, parts] of Object.entries(TONE)) {
  if (!out[name]) throw new Error(`icons-two-tone.js: no icon ${name}`);
  const L = linesOf(out[name]); const fill = []; const line = [];
  for (const p of parts) {
    if (typeof p === 'string' && p[0] === 'M') { fill.push(p); continue; }
    const d = L[Number(String(p).replace('s', ''))]; if (!d) throw new Error(`icons-two-tone.js: ${name} has no line ${p}`);
    (typeof p === 'string' ? line : fill).push(d);
  }
  tone[name] = [fill.join(''), line.join('')];
}
for (const [name, o] of Object.entries(OWN)) if (!out[o.was || name]) throw new Error(`icons-two-tone.js: no old look for ${name}`);
const list = (o) => JSON.stringify(o, null, 0).replace(/(\]|\}),"/g, '$1,\n  "').replace(/^\{/, '{\n  ').replace(/\}$/, '\n}');
const version = require(path.join(__dirname, '..', 'node_modules', '@tabler', 'icons', 'package.json')).version;
const js = `// Generated by scripts/build-icons.js from Tabler Icons ${version} (MIT, https://tabler.io/icons) and two logos from Simple Icons (CC0). Do not edit.
'use strict';
const ICON_PATHS = ${JSON.stringify(out, null, 0).replace(/","/g, '",\n  "').replace(/^\{/, '{\n  ').replace(/\}$/, '\n}')};
const ICON_BRANDS = ${JSON.stringify(brands, null, 0).replace(/","/g, '",\n  "').replace(/^\{/, '{\n  ').replace(/\}$/, '\n}')};
// the own look (scripts/icons-two-tone.js): the coloured part [shape, line], and the ones drawn by hand. styles.css shows
// one look or the other (html[data-icons="plain"]: the old one), and the picture of the game on (.fa, .cy)
const ICON_TONE = ${list(tone)};
const ICON_OWN = ${list(OWN)};
function icon(name, cls = '') {
  if (ICON_BRANDS[name]) return \`<svg class="i ib \${name} \${cls}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="\${ICON_BRANDS[name]}"/></svg>\`;
  const own = ICON_OWN[name]; let body = ICON_PATHS[(own && own.was) || name] || ICON_PATHS.help;
  if (own) {
    const look = (o, k) => \`<g class="in\${k}"><path class="tn" fill-rule="evenodd" d="\${o.f}"/><path d="\${o.o}"/></g>\`;
    body = \`<g class="io">\${body}</g>\${look(own, own.c ? ' fa' : '')}\${own.c ? look(own.c, ' cy') : ''}\`;
  } else {
    const t = ICON_TONE[name];
    if (t) body = (t[0] ? \`<path class="tn" d="\${t[0]}"/>\` : '') + body + (t[1] ? \`<path class="ts" d="\${t[1]}"/>\` : '');
  }
  return \`<svg class="i \${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">\${body}</svg>\`;
}
`;
fs.writeFileSync(path.join(__dirname, '..', 'src', 'renderer', 'icons.js'), js);
console.log(`icons.js: ${NAMES.length} icons, ${js.length} bytes`);
