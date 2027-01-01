// A pretend Hue Bridge for the self-test: HTTPS on this PC, a certificate made anew each time (no key in the repo),
// the button, three devices (a colour lamp, a white lamp, a smart plug) and "too many commands" on demand.
'use strict';
const https = require('https');
const crypto = require('crypto');

// ---- a self-signed certificate, by hand
const der = (tag, ...parts) => { const b = Buffer.concat(parts); const n = b.length; return Buffer.concat([Buffer.from(n < 128 ? [tag, n] : n < 256 ? [tag, 0x81, n] : [tag, 0x82, n >> 8, n & 255]), b]); };
function certFor(cn) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const alg = der(0x30, der(0x06, Buffer.from([0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02]))); // ecdsa-with-SHA256
  const name = der(0x30, der(0x31, der(0x30, der(0x06, Buffer.from([0x55, 0x04, 0x03])), der(0x0c, Buffer.from(cn)))));
  const day = (s) => der(0x17, Buffer.from(s));
  const serial = crypto.randomBytes(8); serial[0] = (serial[0] & 0x7f) | 1;
  const tbs = der(0x30, der(0xa0, der(0x02, Buffer.from([2]))), der(0x02, serial), alg, name, der(0x30, day('170101000000Z'), day('380119000000Z')), name, publicKey.export({ type: 'spki', format: 'der' }));
  const sig = crypto.sign('sha256', tbs, privateKey);
  const cert = der(0x30, tbs, alg, der(0x03, Buffer.from([0]), sig));
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: `-----BEGIN CERTIFICATE-----\n${cert.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n` };
}

exports.pretendBridge = async ({ port = 0 } = {}) => {
  const number = crypto.randomBytes(8).toString('hex');
  const id = () => crypto.randomUUID();
  const mk = (name, more) => ({ id: id(), owner: { rid: id(), rtype: 'device' }, metadata: { name }, on: { on: true }, changes: 0, ...more });
  const ct = (mirek) => ({ mirek, mirek_valid: true, mirek_schema: { mirek_minimum: 153, mirek_maximum: 500 } });
  const col = mk('Hue color lamp 1', { dimming: { brightness: 62 }, color_temperature: ct(366), color: { xy: { x: 0.45, y: 0.41 } } });
  const white = mk('Ceiling', { on: { on: false }, dimming: { brightness: 40 }, color_temperature: { ...ct(454), mirek_schema: { mirek_minimum: 153, mirek_maximum: 454 } } });
  const plug = mk('Coffee', {});
  const lights = [col, white, plug];
  const B = { number, key: crypto.randomBytes(20).toString('hex'), software: '1967054020', pressed: false, asked: 0, busy: 0, puts: [], keys: [], plug: plug.id, lamp: (x) => lights.find((l) => l.id === x) };
  const tlsOf = certFor(number);
  let server = null;
  const answer = (req, body) => {
    const key = req.headers['hue-application-key']; if (key) B.keys.push(key);
    if (req.method === 'GET' && req.url === '/api/config') return [200, { name: 'Hue Bridge', bridgeid: number.toUpperCase(), modelid: 'BSB002', swversion: B.software }];
    if (req.method === 'POST' && req.url === '/api') return [200, [B.pressed ? { success: { username: B.key } } : { error: { type: 101, address: '', description: 'link button not pressed' } }]];
    if (key !== B.key) return [403, { errors: [{ description: 'unauthorized' }], data: [] }];
    const m = /^\/clip\/v2\/resource\/(\w+)(?:\/([\w-]+))?$/.exec(req.url);
    if (!m) return [404, {}];
    if (req.method === 'GET') return [200, { errors: [], data: m[1] === 'light' ? lights : m[1] === 'zigbee_connectivity' ? lights.map((l) => ({ id: id(), owner: l.owner, status: 'connected' })) : m[1] === 'room' ? [[col, 'Living room'], [white, 'Bedroom'], [plug, 'Kitchen']].map(([l, name]) => ({ id: id(), metadata: { name }, children: [l.owner] })) : [] }];
    const L = B.lamp(m[2]);
    if (req.method !== 'PUT' || m[1] !== 'light' || !L) return [404, {}];
    B.puts.push({ id: L.id, at: Date.now(), body });
    if (B.busy > 0) { B.busy--; return [429, {}]; }
    L.changes++;
    if (body.on) L.on.on = body.on.on;
    if (body.dimming && L.dimming) L.dimming.brightness = body.dimming.brightness;
    if (body.color && L.color) { L.color.xy = body.color.xy; L.color_temperature.mirek_valid = false; }
    if (body.color_temperature) Object.assign(L.color_temperature, { mirek: body.color_temperature.mirek, mirek_valid: true });
    return [200, { errors: [], data: [{ rid: L.id, rtype: 'light' }] }];
  };
  B.start = (p) => new Promise((resolve, reject) => {
    server = https.createServer(tlsOf, (req, res) => {
      const parts = []; req.on('data', (d) => parts.push(d));
      req.on('end', () => { let b = null; try { b = JSON.parse(Buffer.concat(parts).toString()); } catch {} const [code, j] = answer(req, b); res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); });
    });
    server.on('error', reject);
    server.on('connection', () => { B.asked++; });
    server.listen(p, '127.0.0.1', () => { B.port = server.address().port; B.host = `127.0.0.1:${B.port}`; resolve(); });
  });
  B.stop = () => new Promise((resolve) => { if (!server) { resolve(); return; } const s = server; server = null; s.close(() => resolve()); s.closeAllConnections(); });
  await B.start(port);
  return B;
};
