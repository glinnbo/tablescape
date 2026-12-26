// How busy this PC is: the graphics card and the processor, all programs together (Glinn, 26 Dec 2026: the live display
// on the Performance page). Only while that page is open: it asks every two seconds, and when it stops asking, this stops.
// The graphics card's load comes from Windows' own counters (as in the Task Manager: its busiest 3D engine), read by one
// PowerShell that runs along: a new one for each reading cost more than what it measured.
'use strict';
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const LAST = 7000; // ms without being asked: the page is gone
let timer = null; let child = null; let asked = 0; let gpu = null; let cpu = null; let was = null;

const script = (pid) => [
  "$q = 'SELECT Name, UtilizationPercentage FROM Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine WHERE Name LIKE ''%engtype_3D'''",
  'while ($true) {',
  "  try { $h = @{}; foreach ($r in (Get-CimInstance -Query $q -ErrorAction Stop)) { if ($r.Name -match 'luid_.+$') { $h[$matches[0]] += [int]$r.UtilizationPercentage } }",
  '    if ($h.Count) { [Console]::Out.WriteLine([int]($h.Values | Measure-Object -Maximum).Maximum) } else { [Console]::Out.WriteLine(-1) } }',
  '  catch { [Console]::Out.WriteLine(-1) }',
  '  Start-Sleep -Seconds 2',
  `  if (-not (Get-Process -Id ${pid} -ErrorAction SilentlyContinue)) { break }`, // (the app gone without a word: this goes too)
  '}'
].join('\n');

function cpuNow() {
  let idle = 0; let all = 0;
  for (const c of os.cpus()) for (const [k, v] of Object.entries(c.times)) { all += v; if (k === 'idle') idle += v; }
  const p = was; was = { idle, all };
  return p && all > p.all ? Math.round(100 * (1 - (idle - p.idle) / (all - p.all))) : cpu;
}
function start() {
  gpu = cpu = was = null; cpuNow();
  timer = setInterval(() => { if (Date.now() - asked > LAST) stop(); else cpu = cpuNow(); }, 1500);
  if (process.platform !== 'win32') return;
  try {
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const c = child = spawn(exe, ['-NoProfile', '-NonInteractive', '-Command', script(process.pid)], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let rest = '';
    c.stdout.on('data', (d) => { const l = (rest + d).split(/\r?\n/); rest = l.pop(); for (const x of l) if (/^-?\d+$/.test(x.trim()) && c === child) gpu = Number(x) < 0 ? null : Math.min(100, Number(x)); });
    c.on('error', () => { if (c === child) { child = null; gpu = null; } }); c.on('exit', () => { if (c === child) { child = null; gpu = null; } });
  } catch { child = null; }
}
function stop() { clearInterval(timer); timer = null; const c = child; child = null; if (c) try { c.kill(); } catch { /* gone already */ } }
// { gpu, cpu } in percent, null while not known
function read() { asked = Date.now(); if (!timer) start(); return { gpu, cpu }; }

module.exports = { read, stop, on: () => !!timer };
