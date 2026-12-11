#!/usr/bin/env node
// Make the sounds of the eleven Cyberpunk RED areas (7 Dec 2026, Glinn: "For now make them by code").
// Everything is synthesised from noise and sines, so there are no licensing questions, and nothing is installed:
// plain Node. Each sound is one shot, played once as the area is placed (sound-engine.js spellSounds).
//
//   node scripts/make-area-sfx.js [output dir]            (default: src/renderer/sfx, files area-<look>.wav)
//   node scripts/make-area-sfx.js --preview=<file.wav>    (all eleven in a row, 0.6 s apart, for listening)
//
// The numbers are seeded: the same script makes the same files.
'use strict';
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const PREVIEW = (args.find((a) => a.startsWith('--preview=')) || '').slice(10);
const OUT = args.find((a) => !a.startsWith('--')) || path.join(__dirname, '..', 'src', 'renderer', 'sfx');
const SR = 44100;

// ---------- the small toolbox ----------
let seed = 20261207;
const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const uni = (a, b) => a + (b - a) * rnd();
const N = (sec) => Math.round(SR * sec);
const buf = (sec) => new Float64Array(N(sec));
const noise = (sec) => { const x = buf(sec); for (let i = 0; i < x.length; i++) x[i] = (rnd() + rnd() + rnd() - 1.5) * 2; return x; }; // about unit loudness
const peakOf = (x) => { let p = 0; for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i])); return p; };
const brown = (sec) => { const x = buf(sec); let b = 0; for (let i = 0; i < x.length; i++) { b = 0.985 * b + (rnd() * 2 - 1); x[i] = b; } const p = peakOf(x) || 1; for (let i = 0; i < x.length; i++) x[i] /= p; return x; };

// one RBJ biquad; lp and hp run it twice (24 dB an octave)
function biquad(x, type, f, q = 0.707) {
  const w = (2 * Math.PI * Math.min(f, SR * 0.45)) / SR;
  const c = Math.cos(w), al = Math.sin(w) / (2 * q);
  let b0, b1, b2;
  if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; } else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; } else { b0 = al; b1 = 0; b2 = -al; }
  const a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
  return y;
}
const lp = (x, f) => biquad(biquad(x, 'lp', f), 'lp', f);
const hp = (x, f) => biquad(biquad(x, 'hp', f), 'hp', f);
const band = (x, lo, hi) => hp(lp(x, hi), lo);
// a band-pass whose centre moves: fAt(seconds) -> Hz (a state-variable filter, stable while it moves)
function sweepBP(x, fAt, q = 1) {
  const y = new Float64Array(x.length);
  const k = 1 / q;
  let ic1 = 0, ic2 = 0;
  for (let i = 0; i < x.length; i++) {
    const g = Math.tan((Math.PI * Math.min(fAt(i / SR), SR * 0.4)) / SR);
    const a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2;
    const v3 = x[i] - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3;
    ic1 = 2 * v1 - ic1; ic2 = 2 * v2 - ic2;
    y[i] = v1 * k;
  }
  return y;
}
const glide = (f0, f1, over) => (t) => f0 * (f1 / f0) ** Math.min(1, t / over);
// rise in `attack`, stay for `hold`, then die away with the time constant `decay`
const env = (t, attack, decay, hold = 0) => (t < 0 ? 0 : Math.min(1, t / Math.max(attack, 1e-4)) * (t < attack + hold ? 1 : Math.exp(-(t - attack - hold) / Math.max(decay, 1e-4))));
const shape = (x, fn) => { for (let i = 0; i < x.length; i++) x[i] *= fn(i / SR); return x; };
const add = (dst, src, at = 0, gain = 1) => { const o = N(at); const n = Math.min(src.length, dst.length - o); for (let i = 0; i < n; i++) dst[o + i] += src[i] * gain; return dst; };
// a sine whose pitch moves: fAt(seconds) -> Hz
const tone = (sec, fAt) => { const x = buf(sec); let ph = 0; for (let i = 0; i < x.length; i++) { ph += (2 * Math.PI * fAt(i / SR)) / SR; x[i] = Math.sin(ph); } return x; };
const ping = (f, decay, sec = decay * 7) => shape(tone(sec, () => f), (t) => env(t, 0.0006, decay));
// a slow, uneven wobble between -1 and 1
const lfo = (sec, hz) => { const x = lp(noise(sec), hz); const p = peakOf(x) || 1; for (let i = 0; i < x.length; i++) x[i] /= p; return x; };
// many tiny bursts: crackling, sparks, grit
function crackles(sec, rate, lo, hi, decay) {
  const x = buf(sec);
  const L = N(decay * 7);
  for (let n = 0; n < rate * sec; n++) { const p = Math.floor(rnd() * Math.max(1, x.length - L)); const a = uni(0.3, 1); for (let i = 0; i < L; i++) x[p + i] += (rnd() * 2 - 1) * Math.exp(-i / (SR * decay)) * a; }
  return band(x, lo, hi);
}
// one shot of a gun: the crack, the thump under it and the body of the bang
function shot(o) {
  const x = buf(o.sec);
  const cr = band(noise(o.sec), o.crackLo, o.crackHi), bd = lp(noise(o.sec), o.bodyHi), th = tone(o.sec, glide(o.f0, o.f1, o.thumpDecay));
  for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] = cr[i] * env(t, 0.0008, o.crackDecay) * o.crack + th[i] * env(t, 0.002, o.thumpDecay) * o.thump + bd[i] * env(t, 0.003, o.bodyDecay) * o.body; }
  return x;
}

// ---------- the eleven ----------
// Autofire: a short SMG burst, the street's answer, casings on concrete
function autofire() {
  const sec = 2.1, x = buf(sec);
  let t = 0.02;
  for (let n = 0; n < 9; n++) {
    add(x, shot({ sec: 0.3, crackLo: 700, crackHi: 8000, crackDecay: 0.02, f0: 190, f1: 70, thumpDecay: 0.045, bodyHi: 1400, bodyDecay: 0.055, crack: 1, thump: 0.9, body: 0.8 }), t, uni(0.82, 1));
    t += 0.068 + uni(-0.004, 0.004);
  }
  add(x, shape(lp(noise(1.2), 900), (u) => env(u, 0.02, 0.3) * 0.22), t - 0.03);
  for (let n = 0; n < 7; n++) { const at = t + uni(0.12, 0.85), f = uni(3800, 6400), a = uni(0.12, 0.26); add(x, ping(f, 0.03), at, a); add(x, ping(f * 1.03, 0.022), at + uni(0.05, 0.09), a * 0.5); }
  return x;
}
// Suppressive fire: a heavier gun that does not stop, two ricochets
function suppress() {
  const sec = 3.5, x = buf(sec);
  let t = 0.02;
  while (t < 2.5) {
    add(x, shot({ sec: 0.45, crackLo: 400, crackHi: 6500, crackDecay: 0.028, f0: 140, f1: 50, thumpDecay: 0.07, bodyHi: 900, bodyDecay: 0.1, crack: 0.95, thump: 1.1, body: 1 }), t, uni(0.78, 1));
    t += 0.1 + uni(-0.006, 0.006);
  }
  for (const at of [0.93, 1.97]) { const f0 = uni(2800, 3600); add(x, shape(tone(0.5, (u) => f0 * (0.32 / 1) ** Math.min(1, u / 0.4) * (1 + 0.02 * Math.sin(2 * Math.PI * 38 * u))), (u) => env(u, 0.004, 0.11) * 0.2), at); }
  add(x, shape(lp(brown(1.1), 500), (u) => env(u, 0.02, 0.35) * 0.9), t - 0.05);
  return x;
}
// Shotgun: one wide boom, then the pump: ch-chk
function shotgun() {
  const sec = 1.9, x = buf(sec);
  add(x, shot({ sec: 1.1, crackLo: 300, crackHi: 6000, crackDecay: 0.05, f0: 130, f1: 38, thumpDecay: 0.2, bodyHi: 1100, bodyDecay: 0.26, crack: 1.1, thump: 1.2, body: 1.3 }), 0.02);
  add(x, shape(lp(noise(1.2), 500), (u) => env(u, 0.03, 0.4) * 0.25), 0.06);
  const clack = (f, a) => { const c = buf(0.2); add(c, shape(band(noise(0.2), 700, 3600), (u) => env(u, 0.0008, 0.016)), 0, 1); add(c, ping(f, 0.028), 0, 0.5); add(c, ping(f * 2.3, 0.014), 0, 0.3); for (let i = 0; i < c.length; i++) c[i] *= a; return c; };
  add(x, clack(1250, 0.42), 0.88);
  add(x, shape(band(noise(0.14), 1500, 5000), (u) => Math.sin((Math.PI * u) / 0.14) ** 2 * 0.07), 0.9);
  add(x, clack(1080, 0.52), 1.05);
  return x;
}
// Flamethrower: the igniter clicks, fuel rushes out and roars, then it lets go
function flamer() {
  const sec = 3.2, x = buf(sec);
  const body = (u) => env(u, 0.18, 0.5, 1.5);
  add(x, ping(2400, 0.008), 0.01, 0.25);
  add(x, shape(band(noise(0.05), 1500, 6000), (u) => env(u, 0.0008, 0.008) * 0.3), 0.01);
  add(x, shape(sweepBP(noise(3.1), glide(250, 1300, 0.5), 0.9), (u) => body(u) * 1.2), 0.06);
  const fl = lfo(3.1, 14);
  const roar = lp(brown(3.1), 350);
  for (let i = 0; i < roar.length; i++) roar[i] *= (1 + 0.35 * fl[i]) * body(i / SR) * 2.2;
  add(x, roar, 0.06);
  add(x, shape(band(noise(3.1), 4000, 9500), (u) => body(u) * 0.11), 0.06);
  add(x, shape(crackles(3.1, 22, 1500, 6000, 0.004), (u) => body(u) * 0.35), 0.06);
  return x;
}
// Burning ground: it catches with a soft fwoomp, then burns and crackles
function burnground() {
  const sec = 3.8, x = buf(sec);
  const body = (u) => env(u, 0.25, 0.6, 2.2);
  add(x, shape(tone(0.6, glide(90, 45, 0.3)), (u) => env(u, 0.03, 0.22) * 0.8), 0.01);
  add(x, shape(sweepBP(noise(0.7), glide(200, 700, 0.3), 0.9), (u) => env(u, 0.04, 0.26) * 0.9), 0.01);
  const f1 = lfo(3.7, 9), f2 = lfo(3.7, 17);
  const bed = lp(brown(3.7), 500), mid = band(noise(3.7), 500, 2500);
  for (let i = 0; i < bed.length; i++) { const e = body(i / SR); bed[i] = bed[i] * (1 + 0.4 * f1[i]) * e * 1.8 + mid[i] * (1 + 0.5 * f2[i]) * e * 0.16; }
  add(x, bed, 0.08);
  add(x, shape(crackles(3.7, 28, 1500, 7000, 0.004), (u) => body(u) * 0.55), 0.08);
  for (let n = 0; n < 7; n++) add(x, shape(band(noise(0.1), 600, 3000), (u) => env(u, 0.0008, 0.011)), uni(0.35, 3), uni(0.25, 0.5));
  return x;
}
// Incendiary grenade: a sharp pop, a flare of flame, then thermite spitting sparks
function incendiary() {
  const sec = 3.4, x = buf(sec);
  const body = (u) => env(u, 0.15, 0.7, 1.6);
  add(x, shot({ sec: 0.5, crackLo: 500, crackHi: 7000, crackDecay: 0.03, f0: 240, f1: 80, thumpDecay: 0.09, bodyHi: 1500, bodyDecay: 0.1, crack: 1, thump: 1, body: 0.8 }), 0.02);
  add(x, shape(sweepBP(noise(1.2), glide(400, 2500, 0.35), 1), (u) => env(u, 0.08, 0.4) * 0.7), 0.08);
  const sp = lfo(3.2, 30);
  const siz = hp(noise(3.2), 3500);
  for (let i = 0; i < siz.length; i++) siz[i] *= (0.55 + 0.45 * Math.abs(sp[i])) * body(i / SR) * 0.4;
  add(x, siz, 0.12);
  add(x, shape(crackles(3.2, 90, 3000, 11000, 0.002), (u) => body(u) * 0.75), 0.12);
  add(x, shape(lp(brown(3.2), 300), (u) => body(u) * 1), 0.12);
  return x;
}
// Explosive charge: a deep blast you feel first, its echo off the walls, rubble coming down
function charge() {
  const sec = 3.6, x = buf(sec);
  add(x, shape(band(noise(0.4), 300, 7000), (u) => env(u, 0.001, 0.04) * 1.2), 0.02);
  add(x, shape(tone(3.4, glide(75, 24, 0.9)), (u) => env(u, 0.004, 1.05) * 1.8), 0.02);
  add(x, shape(tone(1.2, glide(120, 40, 0.3)), (u) => env(u, 0.003, 0.32) * 0.9), 0.02);
  add(x, shape(lp(brown(3.4), 700), (u) => env(u, 0.008, 0.75) * 3), 0.02);
  add(x, shape(lp(noise(1), 300), (u) => env(u, 0.004, 0.2) * 0.8), 0.13);
  add(x, shape(crackles(3.3, 45, 400, 3500, 0.008), (u) => Math.min(1, Math.max(0, (u - 0.2) / 0.3)) * Math.exp(-Math.max(0, u - 0.2) / 0.95) * 0.9), 0.02);
  for (let n = 0; n < 11; n++) { const at = uni(0.4, 2.3); add(x, ping(uni(120, 300), 0.03), at, uni(0.2, 0.6) * Math.exp(-at / 1.4)); }
  return x;
}
// Tear gas: the canister pops and clinks, then sprays
function teargas() {
  const sec = 3.6, x = buf(sec);
  const body = (u) => env(u, 0.12, 1, 1.2);
  add(x, shape(tone(0.3, glide(320, 110, 0.05)), (u) => env(u, 0.002, 0.05) * 0.9), 0.01);
  add(x, shape(band(noise(0.15), 800, 5000), (u) => env(u, 0.0008, 0.02) * 0.9), 0.01);
  add(x, ping(2100, 0.02), 0.03, 0.2);
  add(x, ping(3400, 0.016), 0.03, 0.12);
  const wob = lfo(3.5, 5);
  const hiss = sweepBP(noise(3.5), glide(6000, 3200, 2.5), 0.7), air = band(noise(3.5), 2500, 9000);
  for (let i = 0; i < hiss.length; i++) hiss[i] = (hiss[i] + air[i] * 0.5) * (1 + 0.15 * wob[i]) * body(i / SR) * 0.6;
  add(x, hiss, 0.08);
  return x;
}
// Poison gas: a canister rolls and opens: a low, slow hiss with something wet under it
function poisongas() {
  const sec = 3.8, x = buf(sec);
  const body = (u) => env(u, 0.6, 1, 1.2);
  add(x, ping(1500, 0.05), 0.01, 0.22);
  add(x, ping(2250, 0.04), 0.01, 0.12);
  add(x, ping(420, 0.12), 0.02, 0.3);
  const wob = lfo(3.6, 3);
  const hiss = band(noise(3.6), 500, 2600), top = band(noise(3.6), 3000, 7000), gur = band(noise(3.6), 90, 380);
  for (let i = 0; i < hiss.length; i++) { const u = i / SR, e = body(u); hiss[i] = (hiss[i] * 0.8 + top[i] * 0.15) * (1 + 0.2 * wob[i]) * e + gur[i] * (0.5 + 0.5 * Math.sin(2 * Math.PI * 6.5 * u + 2 * wob[i])) * e * 1.6 + Math.sin(2 * Math.PI * 62 * u) * e * 0.2; }
  add(x, hiss, 0.15);
  return x;
}
// Acid spill: a splash, then it fizzes and bubbles
function acidspill() {
  const sec = 3.2, x = buf(sec);
  const body = (u) => env(u, 0.2, 0.8, 1.3);
  add(x, shape(sweepBP(noise(0.8), glide(1800, 350, 0.3), 0.8), (u) => env(u, 0.006, 0.2) * 1.2), 0.01);
  add(x, shape(lp(noise(0.5), 250), (u) => env(u, 0.004, 0.12) * 0.6), 0.01);
  const wob = lfo(3, 23);
  const fizz = band(noise(3), 3000, 10000);
  for (let i = 0; i < fizz.length; i++) { const u = i / SR; fizz[i] *= (0.6 + 0.4 * Math.sin(2 * Math.PI * 11 * u)) * (1 + 0.3 * wob[i]) * body(u) * 0.4; }
  add(x, fizz, 0.15);
  for (let n = 0; n < 34; n++) { const at = uni(0.2, 2.6), f0 = uni(280, 900); add(x, shape(tone(0.09, (u) => f0 * (1 + 22 * u)), (u) => env(u, 0.002, 0.016)), at, uni(0.15, 0.5) * Math.exp(-at / 2)); }
  return x;
}
// Sonic blast: a thump in the chest, the wave going out, and the ears ringing after
function sonicblast() {
  const sec = 3.2, x = buf(sec);
  add(x, shape(tone(1.6, glide(85, 32, 0.25)), (u) => env(u, 0.003, 0.4) * 1.6), 0.02);
  add(x, shape(lp(noise(1), 220), (u) => env(u, 0.004, 0.22) * 1), 0.02);
  add(x, shape(tone(0.8, glide(1400, 180, 0.3)), (u) => env(u, 0.004, 0.14) * 0.35), 0.02);
  add(x, shape(sweepBP(noise(1), glide(2500, 300, 0.35), 1), (u) => env(u, 0.005, 0.2) * 0.6), 0.02);
  const ring = buf(3);
  for (let i = 0; i < ring.length; i++) { const u = i / SR; ring[i] = (Math.sin(2 * Math.PI * 2380 * u) + Math.sin(2 * Math.PI * 2393 * u) + 0.3 * Math.sin(2 * Math.PI * 4760 * u)) * env(u, 0.25, 0.9, 0.3) * 0.045; }
  add(x, ring, 0.12);
  add(x, shape(lp(brown(2.6), 150), (u) => env(u, 0.3, 0.8, 0.5) * 0.9), 0.1);
  return x;
}

const SOUNDS = { autofire, suppress, shotgun, flamer, burnground, incendiary, charge, teargas, poisongas, acidspill, sonicblast };

// ---------- out ----------
// the same loudness for each (as the spell sounds: about -16 dB, the peaks pressed softly under 0.89)
function finish(x) {
  const n = x.length, a = N(0.005), z = N(0.2);
  for (let i = 0; i < a; i++) x[i] *= i / a;
  for (let i = 0; i < z; i++) x[n - 1 - i] *= i / z;
  const pk = peakOf(x);
  let ss = 0, c = 0;
  for (let i = 0; i < n; i++) if (Math.abs(x[i]) > 1e-4 * pk) { ss += x[i] * x[i]; c++; }
  let g = 10 ** (-16 / 20) / Math.max(1e-9, Math.sqrt(ss / Math.max(1, c)));
  if (pk * g > 2.2) g = 2.2 / pk; // a few hard cracks must not be crushed flat for the sake of a quiet tail
  for (let i = 0; i < n; i++) x[i] = Math.tanh((x[i] * g) / 0.89) * 0.89;
  return x;
}
function wav(x) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2);
  return b;
}
const all = [];
if (!PREVIEW) fs.mkdirSync(OUT, { recursive: true });
for (const [name, fn] of Object.entries(SOUNDS)) {
  const x = finish(fn());
  let ss = 0; for (let i = 0; i < x.length; i++) ss += x[i] * x[i];
  const bars = []; const step = N(0.2);
  for (let i = 0; i < x.length; i += step) { let p = 0; for (let j = i; j < Math.min(x.length, i + step); j++) p = Math.max(p, Math.abs(x[j])); bars.push(' .:-=+*#%@'[Math.min(9, Math.floor(p * 11))]); }
  console.log(`${name.padEnd(11)} ${(x.length / SR).toFixed(1)} s  peak ${peakOf(x).toFixed(2)}  ${(10 * Math.log10(ss / x.length)).toFixed(1)} dB  |${bars.join('')}|`);
  if (PREVIEW) { all.push(x, buf(0.6)); } else fs.writeFileSync(path.join(OUT, `area-${name}.wav`), wav(x));
}
if (PREVIEW) { const n = all.reduce((s, x) => s + x.length, 0); const x = new Float64Array(n); let o = 0; for (const p of all) { x.set(p, o); o += p.length; } fs.writeFileSync(PREVIEW, wav(x)); console.log('preview:', PREVIEW, (n / SR).toFixed(0) + ' s'); }
