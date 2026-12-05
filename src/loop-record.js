'use strict';
// Record a loop of the TV (Glinn, 4 Dec 2026): what is on the TV becomes an MP4 that loops without a jump. The GM
// starts it from the TV box (10, 20 or 30 s); a hidden window (src/recorder) captures the TV window, encodes it with
// the graphics card and blends its ends; the file goes to Videos\Tablescape, named after the map.
// It stops (and keeps nothing) when the map on the TV changes, the table goes black or closes.
const { BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');
const fs = require('fs');

const PAGE = path.join(__dirname, 'recorder', 'index.html');
const PRELOAD = path.join(__dirname, 'recorder', 'preload.js');

module.exports = function createLoopRecorder({ folder, tell, log }) {
  let win = null; let job = null;

  ipcMain.on('rec:progress', (e, p) => { if (job && win && e.sender === win.webContents) { job.at = p.at; tell({ state: 'rec', at: p.at, of: p.of, name: job.name }); } });
  ipcMain.on('rec:fail', (e, why) => { if (job && win && e.sender === win.webContents) finish({ state: 'fail', why: job.stopWhy || why }); });
  ipcMain.on('rec:done', (e, bytes, info) => {
    if (!job || !win || e.sender !== win.webContents) return;
    try {
      const dir = folder(); fs.mkdirSync(dir, { recursive: true });
      const file = freeName(dir, `${safe(job.name)} – loop ${job.seconds} s`);
      fs.writeFileSync(file, Buffer.from(bytes));
      log(`loop recorded: ${path.basename(file)} ${info.w}x${info.h} ${info.frames && info.frames.out} frames, ${info.hw}`);
      finish({ state: 'done', file, name: path.basename(file), info });
    } catch (err) { finish({ state: 'fail', why: `could not save the video (${err.message})` }); }
  });

  function finish(msg) {
    const j = job; job = null;
    if (win && !win.isDestroyed()) win.destroy();
    win = null;
    if (j) { clearTimeout(j.limit); tell({ ...msg, name: msg.name || j.name }); }
  }
  const safe = (s) => String(s || 'Map').replace(/[\\/:*?"<>|]+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 80) || 'Map';
  function freeName(dir, base) {
    let f = path.join(dir, `${base}.mp4`);
    for (let i = 2; fs.existsSync(f); i++) f = path.join(dir, `${base} (${i}).mp4`);
    return f;
  }

  return {
    busy: () => !!job,
    // tv: the TV window; seconds: 10, 20 or 30; name: what is on the TV
    start({ tv, seconds, name }) {
      if (job) return { ok: false, why: 'already recording' };
      if (!tv || tv.isDestroyed() || tv.isMinimized()) return { ok: false, why: 'the table is not open' };
      const s = [10, 20, 30].includes(Number(seconds)) ? Number(seconds) : Math.max(3, Math.min(60, Number(seconds) || 20));
      const b = tv.getContentBounds(); const k = screen.getDisplayMatching(tv.getBounds()).scaleFactor || 1;
      job = { name: name || 'Map', seconds: s, at: 0 };
      win = new BrowserWindow({ show: false, width: 240, height: 120, skipTaskbar: true, title: 'Tablescape recorder', webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } });
      win.webContents.on('render-process-gone', () => finish({ state: 'fail', why: 'the recorder stopped' }));
      win.webContents.on('did-finish-load', () => {
        if (!job || !win) return;
        win.webContents.send('rec:start', { sourceId: tv.getMediaSourceId(), seconds: s, w: Math.round(b.width * k), h: Math.round(b.height * k), fps: 30 });
      });
      win.loadFile(PAGE);
      job.limit = setTimeout(() => { if (job) { job.stopWhy = 'it took too long'; cancel(); } }, (s + 40) * 1000);
      tell({ state: 'rec', at: 0, of: s + 2, name: job.name });
      return { ok: true, seconds: s };
    },
    cancel,
  };
  function cancel(why) {
    if (!job) return false;
    if (why) job.stopWhy = why;
    if (win && !win.isDestroyed()) win.webContents.send('rec:cancel');
    // (if the recorder does not answer, it is closed after a moment)
    const j = job; setTimeout(() => { if (job === j) finish({ state: 'fail', why: j.stopWhy || 'cancelled' }); }, 3000);
    return true;
  }
};
