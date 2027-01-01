'use strict';
// Philips Hue Bridge, the square one (API v2), on the home network. Used by roomlights.js.
//   find     mDNS (_hue._tcp); nothing there: Philips' finder on the internet, which only tells the address of a
//            bridge behind the same router. Only when the GM presses Connect.
//   pair     asked once a second until the round button on the bridge is pressed; several bridges: the pressed one
//   trust    the bridge has a certificate of its own (its name is the bridge's number, not the address). The one seen
//            while pairing is remembered, and the key goes to no other one. A new address is found again by it.
//   send     one queue for the whole bridge, about 10 changes a second; the newest wish of a lamp counts
// Nothing here writes an address, the bridge's number or a lamp's name into the log.
const https = require('https');
const tls = require('tls');

const FINDER = 'https://discovery.meethue.com/';
const GAP = 100; // ms between two changes
const MIN_SOFTWARE = 1948086000; // the square bridge knows API v2 from here on
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (code, message) => Object.assign(new Error(message || code), { code });
const isPrivate = (ip) => /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.)[\d.]+$/.test(ip);

// the errors in words a GM can act on
function words(err) {
  const c = (err && err.code) || '';
  if (c === 'HUE_CERT') return 'This is another bridge than the one connected, or it was reset. Press Connect again.';
  if (c === 'HUE_KEY') return 'The bridge no longer knows Tablescape. Press Connect again.';
  if (c === 'HUE_OLD') return 'The bridge needs an update: in the Hue app, Settings → Software update.';
  if (c === 'HUE_ROUND') return 'This is the old round bridge. Tablescape needs the square one.';
  if (c === 'HUE_NONE') return 'No Hue Bridge found. Is it plugged in, on the same network as this PC? Or type its address (Hue app → Settings → My Hue system).';
  if (c === 'HUE_BUTTON') return 'The button was not pressed in time. Press Connect and try again.';
  if (c === 'HUE_NOT') return 'There is no Hue Bridge at that address.';
  return 'The Hue Bridge does not answer. Is it plugged in, on the same network as this PC?';
}

// sRGB to the xy the lamps take
function xyOf(rgb) {
  const [r, g, b] = rgb.map((v) => { const x = Math.min(255, Math.max(0, v)) / 255; return x > 0.04045 ? ((x + 0.055) / 1.055) ** 2.4 : x / 12.92; });
  const X = r * 0.4124 + g * 0.3576 + b * 0.1805; const Y = r * 0.2126 + g * 0.7152 + b * 0.0722; const Z = r * 0.0193 + g * 0.1192 + b * 0.9505;
  const s = X + Y + Z;
  return s < 1e-6 ? { x: 0.3127, y: 0.329 } : { x: Math.round((X / s) * 10000) / 10000, y: Math.round((Y / s) * 10000) / 10000 };
}

// one bridge's connections. pin: the certificate it must have; without one, the one seen is told to `seen`
function connections(pin, seen) {
  const agent = new https.Agent({ keepAlive: true, maxSockets: 2 });
  agent.createConnection = (opt, cb) => { // (the request, with the key in it, is only sent after the certificate was looked at)
    let done = false;
    const s = tls.connect({ host: opt.host, port: opt.port, rejectUnauthorized: false });
    const t = setTimeout(() => end(fail('ETIMEDOUT')), 5000);
    function end(err) { if (done) return; done = true; clearTimeout(t); if (err) { s.destroy(); cb(err); } else cb(null, s); }
    s.on('error', end);
    s.once('secureConnect', () => {
      const fp = (s.getPeerCertificate() || {}).fingerprint256 || '';
      if (!fp || (pin && fp !== pin)) { end(fail('HUE_CERT')); return; }
      if (seen) seen(fp);
      end();
    });
  };
  return agent;
}

function ask(agent, host, method, path, { key, body } = {}) {
  const m = /^([^:]+)(?::(\d+))?$/.exec(String(host).trim());
  if (!m) return Promise.reject(fail('HUE_NOT'));
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const headers = { ...(key ? { 'hue-application-key': key } : {}), ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}) };
    const req = https.request({ agent, host: m[1], port: Number(m[2]) || 443, method, path, headers }, (res) => {
      const parts = []; let n = 0;
      res.on('data', (d) => { n += d.length; if (n > 8e6) req.destroy(fail('HUE_NOT')); else parts.push(d); });
      res.on('end', () => { clearTimeout(t); let j = null; try { j = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch {} resolve({ status: res.statusCode, json: j }); });
      res.on('error', (e) => { clearTimeout(t); reject(e); });
    });
    const t = setTimeout(() => req.destroy(fail('ETIMEDOUT')), 7000);
    req.on('error', (e) => { clearTimeout(t); reject(e); });
    req.end(data);
  });
}

// every bridge that answers on the home network: [{ host, model }]
function findLocal(ms) {
  return new Promise((resolve) => {
    const found = new Map(); let mdns = null; let over = false;
    const end = () => { if (over) return; over = true; try { mdns.destroy(); } catch {} resolve([...found.values()]); };
    try {
      mdns = require('mdns-server')({ reuseAddr: true, loopback: false, noInit: true });
      const NAME = '_hue._tcp.local';
      mdns.on('response', (r) => {
        const all = [...(r.answers || []), ...(r.additionals || [])];
        if (!all.some((a) => String(a.name).toLowerCase().endsWith(NAME))) return;
        const txt = all.filter((a) => a.type === 'TXT').map((a) => [].concat(a.data).map((x) => x.toString('latin1')).join(' ')).join(' ');
        const model = (/modelid=(\w+)/i.exec(txt) || [])[1] || '';
        for (const a of all) if (a.type === 'A') found.set(a.data, { host: a.data, model });
      });
      mdns.on('ready', () => mdns.query([{ name: NAME, type: 'PTR' }]));
      mdns.on('error', end);
      mdns.initServer();
    } catch { end(); return; }
    setTimeout(end, ms);
  });
}
async function findOnline(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
    const j = await r.json();
    return (Array.isArray(j) ? j : []).map((x) => String(x.internalipaddress || '')).filter(isPrivate).map((host) => ({ host, model: '' }));
  } catch { return []; }
}

// o: { log, onState(state, msg), onLamps(list), local, finder, pace }   (the self-test: local false, finder '', pace 0.2: looks
//    after the bridge five times as often; the speed of the changes stays)
function createHue(o) {
  let cur = null; // { host, key, cert, agent, ok, tries, next }
  let pairing = 0; // the number of the running attempt (another one, or Cancel, ends it)
  const urgent = new Map(); const queue = new Map(); // lamp id -> { body, done: [] }
  let sending = false; let errAt = 0;
  const note = (what, err) => { if (Date.now() - errAt < 30000) return; errAt = Date.now(); o.log(`roomlights hue ${what}: ${err.code || err.message}`); };
  const local = (ms) => (o.local === false ? Promise.resolve([]) : findLocal(ms));

  // ---- pairing. Gives { host, key, certKey } (to be kept) or throws
  async function pair(typed) {
    const me = ++pairing;
    const gone = () => me !== pairing;
    o.onState('searching', 'Looking for the bridge …');
    let list = typed ? [{ host: String(typed).trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, ''), model: '' }] : await local(3000);
    if (gone()) throw fail('HUE_CANCEL');
    if (!list.length && !typed && o.finder !== '') list = await findOnline(o.finder || FINDER);
    if (gone()) throw fail('HUE_CANCEL');
    if (!list.length) throw fail('HUE_NONE');
    const agents = [];
    try {
      const good = []; let why = null;
      await Promise.all(list.map(async (b) => {
        try {
          if (b.model === 'BSB001') throw fail('HUE_ROUND');
          const agent = connections(null, (fp) => { b.cert = fp; }); agents.push(agent);
          const { json } = await ask(agent, b.host, 'GET', '/api/config');
          if (!json || !json.bridgeid) throw fail('HUE_NOT');
          if (json.modelid === 'BSB002' && Number(json.swversion) < MIN_SOFTWARE) throw fail('HUE_OLD');
          o.log(`roomlights hue: a bridge answers, model ${String(json.modelid).slice(0, 12)}, software ${String(json.swversion).slice(0, 16)}`);
          // (from here on only this very bridge is spoken to)
          b.agent = connections(b.cert); agents.push(b.agent);
          good.push(b);
        } catch (err) { why = err; }
      }));
      if (gone()) throw fail('HUE_CANCEL');
      if (!good.length) throw why;
      o.onState('press', 'Now press the round button on the bridge');
      const until = Date.now() + (o.pressMs || 60000);
      while (Date.now() < until) {
        for (const b of good) {
          let r = null;
          try { r = await ask(b.agent, b.host, 'POST', '/api', { body: { devicetype: 'tablescape#pc' } }); } catch (err) { why = err; }
          const x = r && Array.isArray(r.json) ? r.json[0] : null;
          if (x && x.success && x.success.username) {
            if (gone()) throw fail('HUE_CANCEL');
            pairing++;
            return { host: b.host, key: String(x.success.username), certKey: b.cert };
          }
        }
        await wait(1000);
        if (gone()) throw fail('HUE_CANCEL');
      }
      throw fail('HUE_BUTTON');
    } finally { for (const a of agents) a.destroy(); if (me === pairing) pairing++; }
  }

  // ---- the connection of the evening
  function end() { if (cur) { clearTimeout(cur.next); cur.agent.destroy(); } cur = null; drop(); }
  function drop() { for (const q of [urgent, queue]) { for (const x of q.values()) for (const d of x.done) d(); q.clear(); } }
  async function connect(c) {
    end();
    const me = { host: c.host, key: c.key, cert: c.certKey, agent: connections(c.certKey), ok: false, tries: 0, next: null, saved: c };
    cur = me;
    o.onState('searching', 'Connecting …');
    await poll(me);
    return me === cur && me.ok;
  }
  async function get(me, kind) {
    const r = await ask(me.agent, me.host, 'GET', `/clip/v2/resource/${kind}`, { key: me.key });
    if (r.status === 401 || r.status === 403) throw fail('HUE_KEY');
    if (r.status === 404) throw fail('HUE_OLD');
    if (r.status === 429 || r.status === 503) throw fail('HUE_BUSY');
    if (!r.json || !Array.isArray(r.json.data)) throw fail('HUE_NOT');
    return r.json.data;
  }
  // the lamps as they are now, every 20 s (one switched off at the wall, one renamed, the bridge gone)
  async function poll(me) {
    clearTimeout(me.next);
    if (me !== cur) return;
    try {
      const lights = await get(me, 'light');
      const zig = await get(me, 'zigbee_connectivity').catch(() => []);
      const rooms = await get(me, 'room').catch(() => []);
      if (me !== cur) return;
      const away = new Set(zig.filter((z) => z.owner && z.status && z.status !== 'connected').map((z) => z.owner.rid));
      const roomOf = new Map();
      for (const r of rooms) for (const ch of r.children || []) roomOf.set(ch.rid, (r.metadata || {}).name || '');
      const first = !me.ok;
      me.ok = true; me.tries = 0; me.why = '';
      const list = lights.filter((x) => x && x.id && x.on && x.dimming).map((x) => { // (a smart plug has no dimming: never switched by the game)
        const dev = (x.owner || {}).rid; const ct = x.color_temperature; const sch = (ct || {}).mirek_schema || {};
        return {
          id: x.id, name: (x.metadata || {}).name || 'Hue lamp', room: roomOf.get(dev) || '', online: !away.has(dev),
          spectrum: x.color ? 'rgb' : ct ? 'white' : 'none', ct: !!ct, mirek: [sch.mirek_minimum || 153, sch.mirek_maximum || 500],
          now: { on: !!x.on.on, bri: x.dimming.brightness ?? 80, xy: x.color ? x.color.xy : null, mirek: ct && ct.mirek_valid !== false ? ct.mirek || null : null },
        };
      });
      if (first) { o.log(`roomlights hue: connected, ${list.length} lamps`); o.onState('ok', list.length ? '' : 'Connected, but the bridge has no lamps. Add them in the Hue app first.'); }
      o.onLamps(list, first);
      later(me, () => poll(me), 20000);
    } catch (err) {
      if (me !== cur) return;
      if (err.code !== 'HUE_BUSY') lost(me, err);
      later(me, () => again(me), me.ok ? 5000 : Math.min(60000, 5000 * me.tries));
    }
  }
  const later = (me, fn, ms) => { clearTimeout(me.next); me.next = setTimeout(fn, ms * (o.pace || 1)); };
  function lost(me, err) {
    me.tries++;
    if (me.ok || me.why !== words(err)) { me.why = words(err); note('lost', err); drop(); o.onState('error', me.why); } // (said again only when the reason is another one)
    me.ok = false;
  }
  // not there any more: the router may have given it another address (the certificate tells that it is the same bridge)
  async function again(me) {
    if (me !== cur) return;
    if (!me.ok && me.tries > 1) {
      for (const b of await local(2500)) {
        if (me !== cur) return;
        if (b.host === me.host) continue;
        try { await ask(me.agent, b.host, 'GET', '/api/config'); me.host = b.host; me.saved.host = b.host; if (o.onHost) o.onHost(); break; } catch {}
      }
    }
    await poll(me);
  }

  // ---- changes
  function set(id, body, now = false) {
    if (!cur || !cur.ok) return Promise.resolve();
    return new Promise((done) => {
      const was = queue.get(id) || urgent.get(id);
      const x = { body, done: [...(was ? was.done : []), done] };
      if (now) { queue.delete(id); urgent.set(id, x); } else { urgent.delete(id); queue.set(id, x); }
      pump();
    });
  }
  async function pump() {
    if (sending) return;
    sending = true;
    try {
      let slow = 0;
      while (cur && cur.ok && (urgent.size || queue.size)) {
        const me = cur; const q = urgent.size ? urgent : queue;
        const [id, x] = q.entries().next().value;
        q.delete(id);
        const t0 = Date.now();
        try {
          const r = await ask(me.agent, me.host, 'PUT', `/clip/v2/resource/light/${encodeURIComponent(id)}`, { key: me.key, body: x.body });
          if (r.status === 401 || r.status === 403) throw fail('HUE_KEY');
          if ((r.status === 429 || r.status === 503) && slow < 8) { // too many: wait, then again, unless the lamp has a newer wish
            slow++;
            const newer = urgent.get(id) || queue.get(id);
            if (newer) newer.done.push(...x.done); else if (me === cur && me.ok) queue.set(id, x); else for (const d of x.done) d();
            await wait(250 * slow);
            continue;
          }
          slow = 0;
          if (r.status >= 400) note('change', fail(`HTTP ${r.status}`));
        } catch (err) {
          for (const d of x.done) d();
          if (me === cur && me.ok) { lost(me, err); later(me, () => again(me), 3000); }
          continue;
        }
        for (const d of x.done) d();
        await wait(Math.max(0, GAP - (Date.now() - t0)));
      }
    } finally { sending = false; }
  }

  return { pair, cancel: () => { pairing++; }, pairing: () => pairing, connect, end, set, ok: () => !!(cur && cur.ok), refresh: () => (cur && cur.ok ? poll(cur) : Promise.resolve()) };
}

module.exports = { createHue, words, xyOf };
