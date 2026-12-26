'use strict';
// Beta 4: phones and tablets, served by Tablescape itself on the home network. Nothing listens until something needs
// it (F1: a code shown, players moving; main.js wakeRemote), and never while Tablescape settings → This screen is off.
//   GET  /                 the page (src/remote/): the DM's Stream Deck, or the player screen, by the device's role
//   GET  /api/face/<k>?t=  a portrait the state names (only those: nothing else of the computer is served); &w=200 a small one; &face=1 a small one, see-through kept
//   GET  /api/text/<k>?t=  the words of a text handout the state names (gated as the pictures are)
//   POST /api/pair         { key, id, kind, name } → a token for this device; the key says DM or players (two QR codes)
//   GET  /api/events?t=    the state, pushed when it changes (server-sent events; the browser reconnects by itself)
//   POST /api/do           { t, op, arg } → main.js does it (run, init, lights, sound); a player's phone only its token (pick, move, aim, calib, dash, point)
// Only addresses of a home network get in (192.168…, 10…, 172.16–31…, fe80/fc/fd…, this computer).
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif',
  '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.svg': 'image/svg+xml',
};
const FILES = { '/': 'index.html', '/index.html': 'index.html', '/app.js': 'app.js', '/app.css': 'app.css', '/manifest.json': 'manifest.json', '/keepawake.mp4': 'keepawake.mp4' };
const MAX_DEVICES = 16;
const PLAYER_OPS = require('./players').OPS; // (audit PHONE-11: the one list, players.js's; a new op there is let through here too)
const DEFAULT_PORT = 47630;

function privateAddr(a) {
  const s = String(a || '').replace(/^::ffff:/, '');
  if (s === '::1' || s.startsWith('127.')) return true;
  if (/^10\./.test(s) || /^192\.168\./.test(s) || /^169\.254\./.test(s)) return true;
  const m = /^172\.(\d+)\./.exec(s);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true;
  return /^f[cd][0-9a-f]{2}:/i.test(s) || /^fe80:/i.test(s);
}
// this computer's addresses on the home network, the likeliest first (virtual adapters last)
function addresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const x of list || []) {
      if ((x.family !== 'IPv4' && x.family !== 4) || x.internal || !privateAddr(x.address) || x.address.startsWith('169.254.')) continue;
      const virt = /vEthernet|VirtualBox|VMware|Hyper-V|WSL|Loopback|Bluetooth|TAP|Tailscale|ZeroTier|docker|vbox|utun|Npcap/i.test(name);
      out.push({ ip: x.address, name, rank: (virt ? 10 : 0) + (x.address.startsWith('192.168.') ? 0 : x.address.startsWith('10.') ? 1 : 2) });
    }
  }
  return out.sort((a, b) => a.rank - b.rank);
}
const safeEq = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const newToken = () => crypto.randomBytes(18).toString('base64url');

function createRemote(o) {
  const faceFiles = new Map(); // (audit 25 Dec 2026) key → file, for every address ever given out: only faces (below) says what may be fetched, and by whom
  const cfg = () => o.cfg();
  const log = o.log || (() => {});
  let server = null; let port = null; let err = null; let boundTo = null;
  const clients = new Set(); // { dev, res, last }
  const fails = new Map(); // address → times of wrong codes
  const pairs = new Map(); // address → times a new device was made
  // L1/L2 (open points): the pictures the phones' states name right now: key → { file, devs (the ids of the devices
  // whose last state named it) }. Rebuilt with every update to all phones, so a handout taken back (or shown to one
  // player only) can't be fetched by anyone else, or again. Only pictures inside the library are served (o.servable).
  const faces = new Map();
  const forgotten = new Map(); // (P5) id → { dev, at }: a device just forgotten, for Undo (kept in memory only)
  let faceDev = null; let faceSeen = null; // (while a state is built: for which device; which keys the update named)
  if (!cfg().key) { cfg().key = newToken(); o.save(); }
  if (!cfg().playerKey) { cfg().playerKey = newToken(); o.save(); }
  if (!cfg().textKey) { cfg().textKey = newToken(); o.save(); } // (Glinn 25 Dec 2026: in the address of a text handout, so that nobody can try file names against it)
  const devs = () => { if (!Array.isArray(cfg().devices)) cfg().devices = []; return cfg().devices; };
  // (the party screen in a window of this PC is gone: its own pass, kept here before, signs in nothing any more)
  if (cfg().localToken) { delete cfg().localToken; o.save(); }
  const devBy = (t) => { if (!t) return null; return devs().find((d) => safeEq(d.token, t)) || null; };
  let ipCache = { at: 0, list: [] };
  const ips = () => {
    if (o.testIp) return [{ ip: o.testIp, name: 'test', rank: 0 }]; // (the self-test's computer has no home network)
    if (Date.now() - ipCache.at > 5000) ipCache = { at: Date.now(), list: addresses() };
    return ipCache.list;
  };

  // ------------------------------------------------------------------ the server
  const wantHost = () => o.host || '0.0.0.0'; // (U2: no loopback-only server any more: it was the party screen's; off is no server at all)
  let waiters = [];
  function settle() { const w = waiters; waiters = []; for (const f of w) f(); }
  function ensure() {
    const want = !!cfg().on;
    if (!want) { stop(); return; }
    if (server && boundTo === wantHost()) return;
    if (server) stop(true);
    start();
  }
  function start() {
    err = null;
    const host = wantHost();
    const first = Number(o.port || cfg().port) || DEFAULT_PORT; // (cfg().port: where an older version settled; the icons point there)
    let tryPort = first;
    let tries = 0;
    const srv = http.createServer(onRequest);
    srv.keepAliveTimeout = 30000;
    srv.on('error', (e) => {
      if (server !== srv) return;
      if (e.code === 'EADDRINUSE' && tries < 9) { tries += 1; tryPort += 1; setTimeout(() => { if (server === srv) srv.listen(tryPort, host); }, 50); return; }
      err = e.code === 'EADDRINUSE' ? 'Another program uses the port' : e.code === 'EACCES' ? 'Windows did not allow Tablescape to listen on the network' : e.message;
      log(`remote: ${e.message}`);
      server = null; port = null; boundTo = null; settle(); o.onChange();
    });
    srv.on('listening', () => { if (server !== srv) return; port = srv.address().port; if (tries) log(`remote: port ${first} busy, using ${port} for now`); /* (4.2.2) not kept: the next start tries the usual port again */ ipCache.at = 0; settle(); o.onChange(); });
    server = srv; boundTo = host;
    srv.listen(tryPort, host);
  }
  function stop(quiet = false) {
    for (const c of clients) { try { c.res.end(); } catch {} }
    clients.clear();
    if (server) { try { server.close(); if (server.closeAllConnections) server.closeAllConnections(); } catch {} }
    server = null; port = null; boundTo = null;
    if (tickT) { clearInterval(tickT); tickT = null; }
    if (!quiet) o.onChange();
  }

  function send(res, code, obj) {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
  }
  function onRequest(req, res) {
    if (!privateAddr(req.socket.remoteAddress)) { res.writeHead(403); res.end(); return; }
    let u;
    try { u = new URL(req.url, 'http://tablescape'); } catch { res.writeHead(400); res.end(); return; }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (u.pathname.startsWith('/api/')) {
      api(req, res, u).catch((e) => { log(`remote api: ${e.stack || e}`); try { send(res, 500, { ok: false, error: 'Something went wrong in Tablescape' }); } catch {} });
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
    let file = null;
    const p = u.pathname;
    if (FILES[p]) file = path.join(o.dir, FILES[p]);
    else if (p === '/icons.js') file = o.icons;
    else if (p === '/icon.png') file = o.appIcon;
    else if (/^\/fonts\/[a-z0-9-]+\.woff2$/.test(p)) file = path.join(o.fonts, p.slice(7));
    if (!file) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not here'); return; }
    serveFile(req, res, file, `"${o.label}`, 'no-cache');
  }
  function serveFile(req, res, file, tagBase, cache) {
    fs.readFile(file, (e, buf) => {
      if (e) { res.writeHead(404); res.end(); return; }
      const tag = `${tagBase}-${buf.length}"`;
      if (req.headers['if-none-match'] === tag) { res.writeHead(304, { ETag: tag }); res.end(); return; }
      const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
      // (4.2.2) a part of the file (iPhone and iPad only play a video from a server that answers this)
      const rg = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (rg && (rg[1] || rg[2])) {
        const len = buf.length;
        const a = rg[1] === '' ? Math.max(0, len - Number(rg[2])) : Number(rg[1]);
        const b = rg[1] !== '' && rg[2] !== '' ? Math.min(Number(rg[2]), len - 1) : len - 1;
        if (!(a <= b && a < len)) { res.writeHead(416, { 'Content-Range': `bytes */${len}` }); res.end(); return; }
        res.writeHead(206, { 'Content-Type': type, 'Cache-Control': cache, ETag: tag, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${a}-${b}/${len}`, 'Content-Length': b - a + 1 });
        res.end(req.method === 'HEAD' ? undefined : buf.subarray(a, b + 1));
        return;
      }
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache, ETag: tag, 'Accept-Ranges': 'bytes' });
      res.end(req.method === 'HEAD' ? undefined : buf);
    });
  }
  function readBody(req, limit) {
    return new Promise((resolve) => {
      const parts = []; let n = 0; let over = false;
      req.on('data', (d) => { n += d.length; if (n > limit) { over = true; req.destroy(); } else parts.push(d); });
      req.on('end', () => { if (over) { resolve(null); return; } try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}')); } catch { resolve({}); } });
      req.on('error', () => resolve(null));
    });
  }
  const thumbs = new Map(); // "file|w" → { sig (size and time of the file), w, buf }
  async function thumbOf(file, want) {
    const w = want <= 120 ? 120 : want <= 240 ? 240 : 400; // (a few sizes only)
    let st; try { st = await fs.promises.stat(file); } catch { return null; }
    const sig = `${st.size.toString(36)}${Math.round(st.mtimeMs).toString(36)}`;
    const k = `${file}|${w}`; const had = thumbs.get(k);
    if (had && had.sig === sig) return had;
    let buf = null; try { buf = await o.thumb(file, w); } catch { buf = null; }
    if (!buf) return null;
    const v = { sig, w, buf };
    thumbs.set(k, v);
    if (thumbs.size > 400) thumbs.delete(thumbs.keys().next().value);
    return v;
  }
  async function api(req, res, u) {
    if (u.pathname === '/api/events' && req.method === 'GET') { events(req, res, u); return; }
    const tm = /^\/api\/text\/(t[A-Za-z0-9_-]{8,40})$/.exec(u.pathname);
    if (tm && req.method === 'GET') { // (Glinn 25 Dec 2026: a text handout's words, once per phone and correction; only for a device whose state names it right now)
      const d = devBy(u.searchParams.get('t')); const e = faces.get(tm[1]);
      const T = d && e && e.devs.has(d.id) && o.text ? o.text(e.file) : null;
      send(res, T ? 200 : 404, T ? { ok: true, rev: T.rev, html: T.html } : { ok: false });
      return;
    }
    const fm = /^\/api\/face\/([A-Za-z0-9_-]{8,40})$/.exec(u.pathname);
    if (fm && req.method === 'GET') {
      const d = devBy(u.searchParams.get('t')); const e = faces.get(fm[1]);
      const file = d && e && e.devs.has(d.id) && (!o.servable || o.servable(e.file)) ? e.file : null;
      if (!file) { res.writeHead(404, { 'Cache-Control': 'no-store' }); res.end(); return; }
      // (audit YM11) ?w=200: a small picture for a tile (made once per file and size; asked again each time, like the full one)
      const w = Number(u.searchParams.get('w')) || 0;
      const rp = o.ringPic ? o.ringPic(file, w) : null; // (review 14 Dec, point 21: a token picture with its own ring: cut to it)
      if (rp) {
        const tag = `"f${fm[1]}-r${rp.sig}-w${w}"`;
        if (req.headers['if-none-match'] === tag) { res.writeHead(304, { ETag: tag }); res.end(); return; }
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-cache', ETag: tag });
        res.end(req.method === 'HEAD' ? undefined : rp.buf);
        return;
      }
      // (Glinn 25 Dec 2026) a face: small, with its see-through edges; one that moves or can't be made small goes out as it is
      if (w && o.face && u.searchParams.get('face')) {
        const fp = await o.face(file).catch(() => null);
        if (fp) {
          const tag = `"f${fm[1]}-s${fp.sig}-${fp.buf.length}"`;
          if (req.headers['if-none-match'] === tag) { res.writeHead(304, { ETag: tag }); res.end(); return; }
          res.writeHead(200, { 'Content-Type': fp.type, 'Cache-Control': 'private, no-cache', ETag: tag });
          res.end(fp.buf);
          return;
        }
      } else if (w && o.thumb && !/\.mp4$/i.test(file)) {
        const th = await thumbOf(file, w);
        if (th) {
          const tag = `"f${fm[1]}-w${th.w}-${th.sig}"`;
          if (req.headers['if-none-match'] === tag) { res.writeHead(304, { ETag: tag }); res.end(); return; }
          res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-cache', ETag: tag });
          res.end(req.method === 'HEAD' ? undefined : th.buf);
          return;
        }
      }
      serveFile(req, res, file, `"f${fm[1]}`, 'private, no-cache'); // (asked again each time: a picture taken back is gone)
      return;
    }
    if (req.method !== 'POST') { send(res, 405, { ok: false }); return; }
    const body = await readBody(req, 64 * 1024);
    if (!body) { send(res, 413, { ok: false, error: 'Too big' }); return; }
    if (u.pathname === '/api/pair') { pair(res, body, req.socket.remoteAddress); return; }
    if (u.pathname === '/api/do') {
      const d = devBy(body.t);
      if (!d) { send(res, 401, { ok: false, error: 'This device is not connected to Tablescape any more' }); return; }
      d.seen = Date.now();
      const op = String(body.op || '');
      const arg = body.arg && typeof body.arg === 'object' ? body.arg : {};
      if (op === 'ping') { send(res, 200, { ok: true }); return; }
      if (op === 'leave') { cfg().devices = devs().filter((x) => x !== d); drop(d); o.save(); o.onChange(); send(res, 200, { ok: true }); return; }
      if (d.role !== 'dm' && !PLAYER_OPS.includes(op)) { send(res, 403, { ok: false, error: 'A player\'s phone can\'t do that' }); return; } // (Prototype 1: a player's phone moves its token)
      if (op === 'deck') { if (arg.deck === 'phone' || arg.deck === 'tablet') d.deck = arg.deck; else delete d.deck; o.save(); o.onChange(); changed(); send(res, 200, { ok: true }); return; } // (audit YN17: the GM's device picks its deck itself, as the PC's list does)
      const r = await o.run(op, arg, d);
      changed();
      send(res, 200, r || { ok: true });
      return;
    }
    send(res, 404, { ok: false });
  }

  // ------------------------------------------------------------------ devices
  function pair(res, b, addr) {
    const now = Date.now();
    const f = (fails.get(addr) || []).filter((t) => now - t < 600000);
    if (f.length >= 10) { send(res, 429, { ok: false, error: 'Too many wrong codes: wait 10 minutes' }); return; }
    const role = b.key && safeEq(b.key, cfg().key) ? 'dm' : b.key && safeEq(b.key, cfg().playerKey) ? 'player' : null;
    if (!role) {
      f.push(now); fails.set(addr, f);
      send(res, 403, { ok: false, old: true, error: 'This code is old. Players: ask the GM for the join code. The GM\'s own: Toolbox → Gamemaster remote.' }); // (UI audit VE11: no panel is called "Remote")
      return;
    }
    const id = `${String(b.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || newToken()}${role === 'player' ? '-p' : ''}`;
    let d = devs().find((x) => x.id === id);
    if (!d) {
      const kind = b.kind === 'tablet' ? 'tablet' : 'phone';
      // Prototype 3: new devices from one address are counted (a phone that pairs again and again fills the list)
      const made = (pairs.get(addr) || []).filter((t) => now - t < 600000);
      if (made.length >= 8) { send(res, 429, { ok: false, error: 'Too many new devices from here: wait 10 minutes' }); return; }
      made.push(now); pairs.set(addr, made);
      if (devs().length >= MAX_DEVICES) {
        // full: the one that makes room is not connected, and a player's code never pushes out a DM's device
        const live = (x) => [...clients].some((c) => c.dev === x);
        const gone = devs().filter((x) => !live(x) && (role === 'dm' || x.role === 'player')).sort((x, y) => (x.seen || 0) - (y.seen || 0))[0];
        if (!gone) { send(res, 429, { ok: false, error: role === 'player' ? 'Tablescape has all its devices connected: ask the GM to forget one' : 'Tablescape has all its devices connected: forget one under Toolbox → Gamemaster remote' }); return; }
        drop(gone); cfg().devices = devs().filter((x) => x !== gone);
      }
      d = { id, token: newToken(), name: String(b.name || (kind === 'tablet' ? 'Tablet' : 'Phone')).slice(0, 40), kind, role, added: now, seen: now };
      devs().push(d);
    }
    d.seen = now;
    o.save(); o.onChange();
    send(res, 200, { ok: true, token: d.token, role: d.role });
  }
  function drop(d) {
    for (const c of [...clients]) if (c.dev === d) { try { c.res.end(); } catch {} clients.delete(c); }
  }

  // ------------------------------------------------------------------ the state, pushed
  // (audit 25 Dec 2026) a phone asleep in a pocket keeps its line open but takes nothing: every state and ping of the
  // evening was kept in memory for it. With this much waiting it gets no more; once it reads again, the newest state.
  const full = (c) => c.res.writableLength > 256 * 1024;
  function pushOne(c) {
    let s;
    faceDev = c.dev;
    try { s = JSON.stringify(o.state(c.dev)); } catch (e) { log(`remote state: ${e.message}`); return; } finally { faceDev = null; }
    // (bug hunt MA6, 30 Nov 2026) a device may fetch the pictures its own state names. They used to be noted while
    // the state was built, but the part all devices share is built once and kept (main.js remoteBase): only the first
    // device of the round was noted, and the GM's phone showed letters for portraits once a player's phone came first.
    for (const m of s.matchAll(/\/api\/(?:face|text)\/([A-Za-z0-9_-]{8,40})/g)) {
      let e = faces.get(m[1]);
      if (!e) { if (!faceFiles.has(m[1])) continue; faces.set(m[1], e = { file: faceFiles.get(m[1]), devs: new Set() }); } // (audit 25 Dec 2026: forgotten while no phone's state named it, but main.js keeps the shared part of the state up to 10 s with its address in it: a phone that came back got a 404 and showed letters)
      e.devs.add(c.dev.id);
      if (faceSeen) { if (!faceSeen.has(m[1])) faceSeen.set(m[1], new Set()); faceSeen.get(m[1]).add(c.dev.id); }
    }
    if (s === c.last || full(c)) return;
    c.last = s;
    c.res.write(`data: ${s}\n\n`);
  }
  let pushT = null;
  // every phone's state anew; then the pictures no state names any more are forgotten
  function pushAll() {
    const seen = new Map(); faceSeen = seen;
    try { for (const c of clients) pushOne(c); } finally { faceSeen = null; }
    for (const [k, e] of faces) { const ds = seen.get(k); if (!ds) faces.delete(k); else e.devs = ds; }
  }
  function changed() {
    if (!clients.size || pushT) return;
    pushT = setTimeout(() => { pushT = null; pushAll(); }, 120);
  }
  let tickT = null; let ticks = 0;
  function tick() {
    if (tickT) return;
    tickT = setInterval(() => {
      if (!clients.size) { clearInterval(tickT); tickT = null; return; }
      ticks += 1;
      pushAll();
      if (ticks % 5 === 0) for (const c of clients) if (!full(c)) c.res.write('event: ping\ndata: 1\n\n'); // moments end on their own; the ping keeps routers from closing the line, and tells the page the line still works
    }, 1000);
  }
  function events(req, res, u) {
    const d = devBy(u.searchParams.get('t'));
    if (!d) { res.writeHead(401, { 'Content-Type': 'text/plain' }); res.end('not paired'); return; }
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    req.socket.setNoDelay(true);
    req.socket.setKeepAlive(true, 20000);
    const c = { dev: d, res, last: '' };
    clients.add(c);
    // (audit YN22) the address the GM's devices use (a home-screen icon keeps it): when this PC listens elsewhere, the panel says so
    const host = String(req.headers.host || '').slice(0, 64);
    if (d.role !== 'player' && host && !/^(127\.|localhost|\[::1\])/i.test(host) && host !== cfg().dmHost) { cfg().dmHost = host; o.save(); }
    d.seen = Date.now();
    res.write('retry: 1500\n\n');
    // (Glinn 25 Dec 2026: a page from before says no v: it does not know to fetch a text's words. Another label makes it load itself again)
    res.write(`event: hello\ndata: ${JSON.stringify({ role: d.role, device: { id: d.id, name: d.name, kind: d.kind }, label: u.searchParams.get('v') ? o.label : `${o.label} ` })}\n\n`);
    pushOne(c);
    req.on('close', () => { clients.delete(c); if (!clients.size) faces.clear(); d.seen = Date.now(); o.onChange(); }); // (bug hunt PH5, 30 Nov 2026: the last phone gone: no picture may be fetched any more. The list is only made anew while a phone is connected, so a handout taken back meanwhile stayed fetchable) // (seen: when it left; it keeps its character until another phone picks it)
    o.onChange(); // the panel shows it connected
    tick();
  }
  // a portrait named in the state: its address (the file itself is only served while it is named)
  function faceUrl(file) {
    if (!file) return null;
    const k = crypto.createHash('sha1').update(String(file)).digest('base64url').slice(0, 16);
    faceFiles.set(k, String(file));
    if (!faces.has(k)) faces.set(k, { file: String(file), devs: new Set() }); // (which devices may fetch it: pushOne, from the state each one is sent)
    return `/api/face/${k}`;
  }

  // a text handout named in the state: the address of its words. The same for the same file, also when the GM corrects it
  function textUrl(file) {
    if (!file) return null;
    const k = `t${crypto.createHash('sha1').update(`${cfg().textKey}|${file}`).digest('base64url').slice(0, 16)}`;
    faceFiles.set(k, String(file));
    if (!faces.has(k)) faces.set(k, { file: String(file), devs: new Set() });
    return `/api/text/${k}`;
  }

  // ------------------------------------------------------------------ the Toolbox panel
  // UI audit VE11: the network the GM picked ("Doesn't open? Another network of this PC") comes first for every code:
  // the GM's own, the players', the join card on the TV. (Only the GM's card used it; the TV kept the first address.)
  const order = () => { const l = ips(); const i = l.findIndex((x) => x.ip === cfg().addr); return i > 0 ? [l[i], ...l.slice(0, i), ...l.slice(i + 1)] : l; };
  function view() {
    const urls = port ? order().map((x) => `http://${x.ip}:${port}`) : [];
    return {
      on: !!cfg().on, running: !!(server && port), error: err, port, urls,
      moved: !!(port && urls.length && cfg().dmHost && devs().some((d) => d.role !== 'player') && !urls.includes(`http://${cfg().dmHost}`)), // (YN22)
      keyRev: `${String(cfg().key || '').slice(0, 4)}${String(cfg().playerKey || '').slice(0, 4)}`,
      devices: devs().map((d) => ({ id: d.id, name: d.name, kind: d.kind, deck: d.deck || null, role: d.role || 'dm', added: d.added, seen: d.seen, connected: [...clients].some((c) => c.dev === d) })),
    };
  }
  function qrSvg(text) {
    const qr = require('qrcode-generator');
    const q = qr(0, 'M');
    q.addData(text);
    q.make();
    return q.createSvgTag({ cellSize: 4, margin: 3, scalable: true });
  }
  async function action(a, p = {}) {
    switch (a) {
      case 'set':
        if ('on' in p) { cfg().on = !!p.on; o.save(); ensure(); }
        return { ok: true };
      case 'qr': {
        const v = view();
        const base = (p.url && v.urls.includes(p.url)) ? p.url : v.urls[0];
        if (!v.running || !base) return { ok: false, error: v.running ? 'No home network found on this computer' : 'Switch it on first' };
        const url = `${base}/#k=${p.role === 'player' ? cfg().playerKey : cfg().key}`;
        return { ok: true, url, base, svg: qrSvg(url) };
      }
      case 'addr': { // which of this PC's networks the codes point at
        const x = ips().find((y) => p.url === `http://${y.ip}:${port}`);
        if (!x) return { ok: false };
        cfg().addr = x.ip; o.save();
        return { ok: true };
      }
      case 'newKey':
        if (p.role === 'player') cfg().playerKey = newToken(); else cfg().key = newToken();
        o.save();
        return { ok: true };
      case 'forget': {
        const d = devs().find((x) => x.id === p.id);
        if (d) { cfg().devices = devs().filter((x) => x !== d); drop(d); o.save(); forgotten.set(d.id, { dev: d, at: Date.now() }); }
        return { ok: true, name: d ? d.name : null, back: d ? d.id : null }; // (P5: Undo brings it back for a while)
      }
      case 'unforget': { // Undo of Forget: the device as it was, its pass working again (only a device forgotten minutes ago)
        const d = forgotten.get(p.id);
        if (!d || Date.now() - d.at > 10 * 60e3 || devs().some((x) => x.id === d.dev.id)) return { ok: false };
        if (d.dev.char && devs().some((x) => x.char === d.dev.char)) delete d.dev.char; // (audit 25 Dec 2026: another phone picked that character meanwhile: one character, one phone)
        forgotten.delete(p.id); cfg().devices = [...devs(), d.dev]; o.save();
        return { ok: true };
      }
      case 'deckOf': { // 4.2: which deck a device shows (phone, tablet; none: by its size)
        const d = devs().find((x) => x.id === p.id);
        if (d) { if (p.deck === 'phone' || p.deck === 'tablet') d.deck = p.deck; else delete d.deck; o.save(); changed(); }
        return { ok: true };
      }
      case 'rename': {
        const d = devs().find((x) => x.id === p.id);
        if (d && String(p.name || '').trim()) { d.name = String(p.name).trim().slice(0, 40); d.named = true; o.save(); changed(); } // (named: the GM's own word for it, UI audit VE6)
        return { ok: true };
      }
      default: return { ok: false };
    }
  }
  const connected = (d) => !!d && [...clients].some((c) => c.dev === d || c.dev.id === d.id);
  return { start: ensure, stop: () => stop(true), view, action, changed, faceUrl, textUrl, connected, get running() { return !!server; } };
}

module.exports = createRemote;
module.exports.privateAddr = privateAddr;
