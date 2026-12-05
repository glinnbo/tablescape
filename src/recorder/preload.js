'use strict';
// The loop recorder's hidden window (4 Dec 2026): it only hears "start" and "cancel" and answers with progress, the
// finished file or why it failed. Nothing else of the app is reachable from it.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('rec', {
  onStart: (cb) => ipcRenderer.on('rec:start', (_e, o) => cb(o)),
  onCancel: (cb) => ipcRenderer.on('rec:cancel', () => cb()),
  progress: (p) => ipcRenderer.send('rec:progress', p),
  done: (bytes, info) => ipcRenderer.send('rec:done', bytes, info),
  fail: (why) => ipcRenderer.send('rec:fail', String(why || 'failed')),
});
