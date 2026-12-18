#!/usr/bin/env node
// One look at the app, and the start-up check. Starts the app as the self-test does (its own empty data folder, the
// windows on the second screen, the sound at 20 %), brings it to a named state, writes one still and closes.
//
//   node scripts/look.js start                 the start-up check: the app starts, the demo map opens on the GM screen
//                                              and on the TV, nothing reports an error. No picture.
//   node scripts/look.js                       a still of the TV with the demo map as it opens
//   node scripts/look.js --map="C:\…\Map.png"  a new map with this picture (an absolute path; the file is only read)
//
//   --do="type key=value …"   a command first, as K.cmd sends it; may be given several times. @map is the id of the
//                             map that is open. The values are JSON where they parse (1, true, [1,2]), else text.
//                             --do='type {"a":1}' works too.          --do="light.update mapId=@map darkness=1"
//   --steps=file.js           a file of your own for more: module.exports = async (K) => { … } (K: src/tests/kit.js).
//                             It runs after the --do commands; K.shot(K.tv(), 'name') in it writes a still more.
//   --gm                      a still of the GM screen too
//   --name=fog                how the stills are called: fog-tv.png, fog-gm.png (by itself: look)
//   --wait=600                milliseconds between the last step and the still (motion needs its time)
//   --volume=20               how loud, in percent
//
// The stills are written to selftest-out/look/. Exit 1 when the app reported an error (its windows' consoles, the
// main process, the app's log) or a step failed.
'use strict';
const path = require('path');
const fs = require('fs');

const root = path.join(__dirname, '..');

// ---------- inside the app (src/main.js starts this file through TS_SCRIPT) ----------
exports.run = async (env) => {
  const o = JSON.parse(process.env.TS_LOOK || '{}');
  const kit = require('../src/tests/kit');
  const { sleep } = kit;
  const t0 = Date.now();
  const report = { done: false, problem: null, errors: [], stills: [], windows: {}, ms: {} };
  const save = () => { try { fs.writeFileSync(path.join(o.dir, 'look.json'), JSON.stringify(report, null, 1)); } catch {} };
  const mark = (k) => { report.ms[k] = Date.now() - t0; };
  let K = null;
  try {
    K = await kit.make(env, o.out);
    K.hookAll(); // (from the first line a window writes: a file that does not parse says so while the page loads)
    // the GM screen has started. An error while it loads is the answer already: no waiting 20 s for a page that never comes
    // (a window that reported an error and is not there 2.5 s later will not come: no waiting out the whole time for it)
    const orStop = (job, what) => {
      let over = false; let seen = 0;
      const watch = (async () => { while (!over) { if (K.errors.length && !seen) seen = Date.now(); if (seen && Date.now() - seen > 2500) throw new Error(what); await sleep(80); } })();
      return Promise.race([job, watch]).finally(() => { over = true; });
    };
    await orStop(K.until(async () => { const w = K.gm(); return w && !w.webContents.isLoading() && await K.js(w, 'window.__tsReady === true'); }, 20000, 'the GM screen to start'), 'the GM screen did not start');
    await K.g(`window.ts.settings({ fpsWatch: false })`);
    mark('gm');
    if (o.start && K.errors.length) throw new Error('an error while the GM screen loaded');

    await K.openDemo();
    if (o.map) {
      const id = await K.newMap(path.basename(o.map, path.extname(o.map)), { blank: true });
      K.handle('bg.set', { mapId: id, path: o.map });
      await K.until(() => { const m = K.store.map(id); return m.bg && m.bg.path && (m.bg.scale != null || m.bg.span); }, 15000, 'the map picture to be placed');
    }
    const sent = K.send(); K.hookAll(); // (the TV's window is there from this moment: its first lines count too)
    await orStop(sent, 'the TV did not start');
    mark('tv');

    const mapId = () => K.state.editMapId;
    const fill = (v) => (v === '@map' ? mapId() : Array.isArray(v) ? v.map(fill) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)])) : v);
    for (const d of o.do || []) {
      const r = await K.cmd(d.type, fill(d.p));
      if (r && r.error) throw new Error(`${d.type}: ${r.error}`);
    }
    if (o.steps) await require(path.resolve(o.steps))(K);
    if (o.do && o.do.length || o.steps) mark('steps');

    if (!o.start) {
      // the TV has finished changing maps, and its pictures are there
      await K.until(() => K.t(`(() => { const d = window.__table.debug(); return d.mapInk.phase === 'idle' && !d.mapChange.covering && [...document.querySelectorAll('.tv-layer.shown img')].every((i) => i.complete); })()`), 10000, 'the TV to come to rest').catch(() => {});
      await sleep(o.wait);
      for (const [w, tag] of [[K.tv(), 'tv'], ...(o.gm ? [[K.gm(), 'gm']] : [])]) {
        await K.shot(w, `${o.name}-${tag}`);
        report.stills.push(path.join(o.out, `${o.name}-${tag}.png`));
      }
      mark('still');
    } else await sleep(400);
    const W = K.W();
    for (const k of ['gm', 'player', 'sound']) report.windows[k] = !!(W[k] && !W[k].isDestroyed() && !W[k].webContents.isCrashed());
    if (!report.windows.gm || !report.windows.player) throw new Error('a window is missing');
    const bad = await K.badText().catch(() => []);
    if (bad.length) throw new Error(`"null", "undefined" or "NaN" on screen: ${bad[0]}`);
    report.done = true;
  } catch (e) {
    report.problem = String((e && e.message) || e).split('\n')[0].slice(0, 500);
    if (K && !o.start) { await K.shot(K.gm(), `${o.name}-failed-gm`).then(() => report.stills.push(path.join(o.out, `${o.name}-failed-gm.png`))).catch(() => {}); }
  }
  if (K) report.errors = K.errors.map((x) => ({ where: x.where, text: String(x.text).split('\n')[0].slice(0, 400) }));
  mark('end');
  save();
  env.app.exit(0);
};

// ---------- from the command line ----------
if (require.main === module) {
  const { spawn } = require('child_process');
  const argv = process.argv.slice(2);
  const arg = (k) => { const a = argv.find((x) => x === `--${k}` || x.startsWith(`--${k}=`)); return a ? (a.includes('=') ? a.slice(a.indexOf('=') + 1) : true) : null; };
  const all = (k) => argv.filter((x) => x.startsWith(`--${k}=`)).map((x) => x.slice(k.length + 3));
  const words = argv.filter((x) => !x.startsWith('--'));
  const fail = (msg) => { console.error(msg); process.exit(1); };
  if (arg('help') || words.some((w) => !['start', 'demo'].includes(w))) { console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 21).map((l) => l.replace(/^\/\/ ?/, '')).join('\n')); process.exit(arg('help') ? 0 : 1); }

  const value = (v) => { try { return JSON.parse(v); } catch { return v; } };
  const command = (s) => {
    const i = s.search(/\s/);
    const type = i < 0 ? s : s.slice(0, i);
    const rest = i < 0 ? '' : s.slice(i).trim();
    if (!rest) return { type, p: {} };
    if (rest.startsWith('{')) { try { return { type, p: JSON.parse(rest) }; } catch (e) { fail(`--do="${s}": the JSON does not parse (${e.message})`); } }
    const p = {};
    for (const part of rest.match(/[^\s=]+=(?:"[^"]*"|\S*)/g) || []) { const j = part.indexOf('='); p[part.slice(0, j)] = value(part.slice(j + 1).replace(/^"(.*)"$/, '$1')); }
    return { type, p };
  };

  const dir = path.join(root, 'selftest-out', 'look');
  const run = path.join(dir, 'run'); // the app's own data folder for this look: emptied each time
  const map = arg('map') ? path.resolve(String(arg('map'))) : null;
  const steps = arg('steps') ? path.resolve(String(arg('steps'))) : null;
  if (map && !fs.existsSync(map)) fail(`No such picture: ${map}`);
  if (steps && !fs.existsSync(steps)) fail(`No such file: ${steps}`);
  const o = {
    start: words.includes('start'), dir: run, out: dir, map, steps, do: all('do').map(command), gm: !!arg('gm'),
    name: String(arg('name') || 'look').replace(/[^\w.-]+/g, '-'), wait: Number.isFinite(Number(arg('wait'))) && arg('wait') !== null ? Number(arg('wait')) : 600,
  };
  const volume = (() => { const v = arg('volume') === null ? 20 : Number(arg('volume')); return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) / 100 : 0.2; })();
  const LIMIT = 90000;

  fs.rmSync(run, { recursive: true, force: true });
  fs.mkdirSync(run, { recursive: true });
  // (the phones' port: one below the self-test's areas, so a look can run beside one)
  const env = { ...process.env, TS_TEST_DIR: run, TS_SCRIPT: __filename, TS_LOOK: JSON.stringify(o), TS_REMOTE_IP: '127.0.0.1', TS_REMOTE_PORT: '47799', TS_TEST_VOLUME: String(volume) };
  const t0 = Date.now();
  const p = spawn(process.env.TS_APP || require('electron'), process.env.TS_APP ? [] : ['.'], { cwd: root, env, stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  p.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
  const timer = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, LIMIT);
  p.on('error', (e) => fail(`The app did not start: ${e.message}`));
  p.on('exit', () => {
    clearTimeout(timer);
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    let r = null;
    try { r = JSON.parse(fs.readFileSync(path.join(run, 'look.json'), 'utf8')); } catch {}
    // what the app wrote into its own log as an error (the windows' errors are there too: listed once)
    let logged = [];
    try { logged = fs.readFileSync(path.join(run, 'userData', 'logs', 'tablescape.log'), 'utf8').split('\n').filter((l) => / \[error\] /.test(l)).map((l) => l.slice(l.indexOf('[error] ') + 8).slice(0, 400)); } catch {}
    const errors = r ? r.errors.map((x) => `${x.where}: ${x.text}`) : [];
    for (const l of logged) { const bare = l.replace(/^\[\w+\] /, ''); if (!errors.some((x) => x.includes(bare.slice(0, 120)))) errors.push(`log: ${l}`); }
    const uniq = [...new Set(errors)];
    const lines = [];
    if (!r) {
      lines.push(Date.now() - t0 >= LIMIT - 500 ? `✗ Stopped after ${LIMIT / 1000} s: the app did not finish.` : '✗ The app did not start.');
      const own = stderr.split('\n').filter((l) => l.trim() && !/^\[\d+:\d+\/|DevTools|GPU|gpu/.test(l)).slice(0, 12);
      lines.push(...own.map((l) => `    ${l}`));
    } else {
      const ok = r.done && !uniq.length;
      const ms = r.ms || {};
      const times = `${secs} s (GM screen ${((ms.gm || 0) / 1000).toFixed(1)} s, TV ${((ms.tv || 0) / 1000).toFixed(1)} s)`;
      if (o.start) lines.push(ok ? `✓ The app starts cleanly: GM screen, TV${r.windows.sound ? ', sound' : ''} open, no errors. ${times}` : `✗ The app does not start cleanly. ${secs} s`);
      else lines.push(ok ? `✓ ${times}` : `✗ ${r.done ? 'The app reported an error' : 'Not finished'}. ${secs} s`);
      if (r.problem) lines.push(`    ${r.problem}`);
      for (const s of r.stills) lines.push(`  ${path.relative(root, s).replace(/\\/g, '/')}`);
    }
    for (const e of uniq.slice(0, 12)) lines.push(`    error: ${e}`);
    if (uniq.length > 12) lines.push(`    … and ${uniq.length - 12} more`);
    console.log(lines.join('\n'));
    process.exit(r && r.done && !uniq.length ? 0 : 1);
  });
}
