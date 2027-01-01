#!/usr/bin/env python3
"""Make the loops of the Map sounds (Effects → Sounds): src/renderer/sfx/loop_<kind>.ogg.

Everything is synthesised here, from noise and sines: no recordings, no samples, no licences. One exception: Tavern
lays its mugs over the app's own crowd_murmur.ogg (made with Higgsfield), which the Crowd plays as it is.
Each loop is made as a circle: noise is shaped over the whole length at once (by FFT), single sounds that run past
the end come in again at the start, and so does the echo. So there is no seam to hide, and the app plays the files
as they are (sound-engine.js, bake).

Usage: python scripts/make_loops.py [--out=dir] [kind ...]     (needs numpy and ffmpeg)
"""
import os
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np

SR = 44100
TAU = 2 * np.pi


class Loop:
    """A circle of sound: sec seconds long, with its own dice."""

    def __init__(self, sec, seed):
        self.n = int(SR * sec)
        self.sec = sec
        self.r = np.random.default_rng(seed)
        self.f = np.fft.rfftfreq(self.n, 1 / SR)
        self.t = np.arange(self.n) / SR

    def zero(self):
        return np.zeros(self.n)

    def noise(self, lo, hi, tilt=0.0, soft=None):
        """Noise between lo and hi Hz, tilt in dB an octave, loudness 1. Its edges run out gently, as in nature, so
        layers leave no hole between them; soft: a steep edge instead, so many octaves wide."""
        f = np.maximum(self.f, 1e-3)
        o = np.log2(f)
        if soft:
            a = 1 / (1 + np.exp(-(o - np.log2(lo)) / soft * 4)) / (1 + np.exp(np.minimum(60, (o - np.log2(hi)) / soft * 4)))
        else:
            a = 1 / (1 + (lo / f) ** 2.5) / (1 + (f / hi) ** 2.2)
        a = a * 10 ** (tilt * (o - np.log2(np.sqrt(lo * hi))) / 20)
        a[0] = 0
        x = np.fft.irfft(a * (self.r.standard_normal(len(f)) + 1j * self.r.standard_normal(len(f))), self.n)
        return x / (np.std(x) + 1e-12)

    def slow(self, hz, depth=1.0):
        """A curve that wanders about hz times a second, mean 0, spread depth."""
        f = self.f
        a = np.exp(-(f / hz) ** 2)
        a[0] = 0
        x = np.fft.irfft(a * (self.r.standard_normal(len(f)) + 1j * self.r.standard_normal(len(f))), self.n)
        return depth * x / (np.std(x) + 1e-12)

    def put(self, out, at, g, gain=1.0):
        """Lay a short sound on the circle at this second; what runs past the end comes in at the start."""
        i = int(at * SR) % self.n
        g = g[: self.n]
        k = min(len(g), self.n - i)
        out[i:i + k] += gain * g[:k]
        if k < len(g):
            out[: len(g) - k] += gain * g[k:]

    def times(self, rate):
        """Moments by chance, rate a second."""
        return self.r.uniform(0, self.sec, self.r.poisson(rate * self.sec))

    def spread(self, count, jitter=0.35):
        """Moments about evenly apart, each off by chance."""
        s = self.sec / count
        return (np.arange(count) + 0.5 + self.r.uniform(-jitter, jitter, count)) * s

    def room(self, x, sec, lo=120, hi=5000, pre=0.0, early=0):
        """The echo of a place: fades to nothing in about sec seconds."""
        m = min(self.n, int(SR * (sec * 1.2 + pre)))
        t = np.arange(m) / SR
        ir = self.r.standard_normal(m) * np.exp(-6.9 * np.maximum(0, t - pre) / sec) * (t >= pre)
        for _ in range(early):
            ir[int(SR * (pre + self.r.uniform(0.008, 0.09)))] += self.r.uniform(6, 16) * self.r.choice([-1, 1])
        full = np.zeros(self.n)
        full[:m] = ir
        H = np.fft.rfft(full)
        f = np.maximum(self.f, 1e-3)
        H *= 1 / np.sqrt(1 + (lo / f) ** 4) / np.sqrt(1 + (f / hi) ** 3)
        y = np.fft.irfft(np.fft.rfft(x) * H, self.n)
        return y * (np.std(x) / (np.std(y) + 1e-12))

    def eq(self, x, lo=None, hi=None, order=2):
        f = np.maximum(self.f, 1e-3)
        H = np.ones(len(f))
        if lo:
            H = H / np.sqrt(1 + (lo / f) ** (2 * order))
        if hi:
            H = H / np.sqrt(1 + (f / hi) ** (2 * order))
        return np.fft.irfft(np.fft.rfft(x) * H, self.n)


def up(x):
    return np.exp(x)


def db(v):
    return 10 ** (v / 20)


def tt(sec):
    return np.arange(max(8, int(SR * sec))) / SR


def edge(x, a=0.002, b=0.01):
    """No click at either end of a short sound."""
    n = len(x)
    i = min(n // 2, int(a * SR) + 1)
    j = min(n // 2, int(b * SR) + 1)
    x = x.copy()
    x[:i] *= 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, i))
    x[n - j:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, j))
    return x


def shaped(r, n, bands):
    """A short piece of noise with humps: bands = [(Hz, width in Hz, gain)]."""
    m = max(256, n)
    f = np.fft.rfftfreq(m, 1 / SR)
    a = np.zeros(len(f))
    for c, w, g in bands:
        a += g / (1 + ((f - c) / (w / 2)) ** 2)
    x = np.fft.irfft(a * (r.standard_normal(len(f)) + 1j * r.standard_normal(len(f))), m)[:n]
    return x / (np.std(x) + 1e-12)


# ---------- small sounds ----------
def crackle(r, big=0.0):
    """One snap of burning wood: a few milliseconds of noise, a big one with a knock under it."""
    d = r.uniform(0.0006, 0.003) * (1 + 3 * big)
    t = tt(d * 9)
    c = np.exp(r.uniform(np.log(900), np.log(6500))) * (1 - 0.55 * big)
    x = shaped(r, len(t), [(c, c * 0.7, 1), (c * 2.1, c, 0.35)]) * np.exp(-t / d)
    x[:3] *= [0.3, 0.7, 1]
    if big > 0.3:
        t2 = tt(0.05)
        y = np.sin(TAU * r.uniform(170, 420) * t2 * (1 - 1.5 * t2)) * np.exp(-t2 / 0.009) * 1.3 * big
        y[: len(x)] += x[: len(y)]
        x = y
    return x


def crackles(L, rate, clusters):
    out = L.zero()
    r = L.r
    for a in L.times(rate):
        L.put(out, a, crackle(r), min(6, 0.5 * r.pareto(2.0) + 0.12))
    for a in L.times(clusters):
        L.put(out, a, crackle(r, r.uniform(0.4, 1)), r.uniform(1.6, 4))
        for _ in range(r.integers(4, 18)):
            L.put(out, a + r.exponential(0.11), crackle(r), r.uniform(0.2, 1.4))
    return out


def bubble(r, f0, rise=0.1, slow=1.0):
    """A bubble in water (Minnaert): a sine that fades and climbs a little."""
    rad = 3.0 / f0
    d = (0.13 / rad + 0.0072 * rad ** -1.5) / slow
    t = tt(min(0.35, 7 / d))
    return edge(np.sin(TAU * f0 * t * (1 + rise * d * t * 0.5)) * np.exp(-d * t), 0.0008, 0.004)


def bubbles(L, rate, lo, hi, rise=0.1, amp=1.3, ring=1.0, dull=0.6):
    out = L.zero()
    r = L.r
    swell = up(L.slow(0.9, 0.5))
    for a in L.times(rate):
        f0 = np.exp(r.uniform(np.log(lo), np.log(hi)))
        L.put(out, a, bubble(r, f0, rise * r.uniform(0.2, 2), ring), (lo / f0) ** dull * r.uniform(0.15, 1) ** amp * swell[int(a * SR) % L.n])
    return out


def metal(r, base, parts, decay, bright=1.0, sec=None):
    """Struck metal: partials that are no clean chord, the high ones gone first."""
    t = tt(sec or decay * 5)
    x = np.zeros(len(t))
    for k, (q, g) in enumerate(parts):
        f = base * q * r.uniform(0.995, 1.005)
        if f > 16000:
            continue
        d = decay / (1 + 0.45 * k)
        for off in (0, r.uniform(1, 5)):  # (each partial is a pair close together: it shimmers)
            x += g * bright ** k * np.sin(TAU * (f + off) * t + r.uniform(0, TAU)) * np.exp(-t / d)
    n = min(len(t), int(0.02 * SR))
    hit = shaped(r, n, [(base * 2.5, base * 3, 1), (7000, 6000, 0.6)]) * np.exp(-t[:n] / 0.0025)
    x[:n] += 1.6 * hit
    return edge(x, 0.0004, 0.05)


def thud(r, f=90, d=0.07, dirt=0.5):
    t = tt(d * 7)
    x = np.sin(TAU * f * (t + 0.012 * (1 - np.exp(-t / 0.012)))) * np.exp(-t / d)
    x += dirt * shaped(r, len(t), [(f * 4, f * 6, 1)]) * np.exp(-t / (d * 0.3))
    return edge(x, 0.0015, 0.02)


# ---------- voices ----------
VOWELS = [(730, 1090, 2440), (570, 840, 2410), (440, 1020, 2240), (300, 870, 2240), (530, 1840, 2480), (390, 1990, 2550), (270, 2290, 3010), (660, 1720, 2410), (500, 1500, 2500)]


def breath(r, sec, kind):
    """What is said without the voice: s, sh, f, h, t."""
    t = tt(sec)
    b = {'s': [(6300, 2600, 1), (8800, 3000, 0.5)], 'sh': [(3100, 1500, 1), (5200, 2400, 0.5)], 'f': [(4200, 7000, 0.6)], 'h': [(1300, 1400, 0.7), (2700, 1500, 0.4)], 't': [(4300, 3800, 1)]}[kind]
    e = np.exp(-t / 0.011) if kind == 't' else np.sin(np.pi * t / t[-1])
    return edge(shaped(r, len(t), b) * e, 0.002 if kind == 't' else 0.012, 0.012)


# ---------- birds ----------
def whistle(notes, harm=0.12):
    """A bird's phrase: notes = [(seconds, Hz at the start, Hz at the end, loudness, pause, trill Hz, trill depth)]."""
    bits = []
    for d, f0, f1, g, gap, tr, dep in notes:
        t = tt(d)
        u = t / d
        f = f0 * (f1 / f0) ** u * (1 + dep * np.sin(TAU * tr * t))
        ph = TAU * np.cumsum(f) / SR
        x = (np.sin(ph) + harm * np.sin(2 * ph)) * np.sin(np.pi * u) ** 0.6 * g
        bits += [edge(x, 0.004, 0.008), np.zeros(int(gap * SR))]
    return np.concatenate(bits)


def bird(r, kind):
    if kind == 'tit':  # tea-cher, tea-cher
        a, b = r.uniform(4700, 5100), r.uniform(3500, 3800)
        return whistle([(0.1, a, a * 0.97, 0.8, 0.03, 0, 0), (0.14, b, b * 0.98, 1, 0.07, 0, 0)] * int(r.integers(3, 6)))
    if kind == 'warbler':  # down the stairs, then a flourish
        f = r.uniform(5400, 6000)
        n = [(0.07, f * 0.965 ** i * 1.12, f * 0.965 ** i * 0.9, 0.4 + 0.05 * i, 0.035, 0, 0) for i in range(12)]
        return whistle(n + [(0.16, 3300, 4600, 1, 0.02, 28, 0.05), (0.2, 4300, 2700, 0.9, 0, 0, 0)])
    if kind == 'blackbird':  # slow, like a flute, a squeak at the end
        n = [(r.uniform(0.12, 0.34), r.uniform(1700, 2700), r.uniform(1700, 2700), 1, r.uniform(0.02, 0.09), r.choice([0, 9, 14]), 0.02) for _ in range(int(r.integers(4, 7)))]
        return whistle(n + [(0.05, 5200, 6800, 0.3, 0.02, 0, 0), (0.07, 6100, 4700, 0.3, 0, 0, 0)], 0.2)
    if kind == 'sparrow':
        return whistle([(r.uniform(0.05, 0.09), r.uniform(3200, 3900), r.uniform(4300, 5200), 0.8, r.uniform(0.12, 0.3), 0, 0) for _ in range(int(r.integers(3, 8)))], 0.3)
    if kind == 'trill':
        f = r.uniform(3900, 4700)
        return whistle([(0.035, f * 1.18, f * 0.86, 0.3 + 0.5 * min(1, i / 8), 0.022, 0, 0) for i in range(int(r.integers(16, 30)))])
    return whistle([(0.2, 660, 640, 1, 0.16, 0, 0), (0.28, 525, 515, 0.9, 0, 0, 0)], 0.06)  # cuckoo


# ---------- the loops ----------
def rough_air(L, lo, hi, hz, depth, tilt=-3):
    return L.noise(lo, hi, tilt) * up(L.slow(hz, depth))


def burn(L, lo, hi, tilt, flutter=0.1):
    """The breath of a fire: each part of it swells by itself and slowly, so it does not flap like cloth."""
    return L.noise(lo, hi, tilt) * up(L.slow(0.5, 0.2) + L.slow(1.7, 0.12) + L.slow(4, flutter))


def campfire():
    L = Loop(34, 101)
    x = 0.1 * burn(L, 90, 240, -3) + 0.1 * burn(L, 200, 520, -3) + 0.06 * burn(L, 450, 1500, -4, 0.07) + 0.03 * burn(L, 2200, 9000, -3, 0.05)
    c = crackles(L, 9, 0.55)
    return 0.3 * x + 0.62 * c + 0.12 * L.room(c, 0.35, 200, 4000)  # (Glinn: the breath at 30 %)


def torch():
    L = Loop(32, 102)
    x = 0.15 * burn(L, 100, 300, -3, 0.16) + 0.14 * burn(L, 260, 700, -3, 0.16) + 0.08 * burn(L, 600, 1900, -4, 0.12) + 0.035 * burn(L, 2400, 9000, -3, 0.08)
    c = crackles(L, 8, 0.45)
    return 0.3 * x + 0.78 * c + 0.1 * L.room(c, 0.3, 250, 5000)


def waterfall():
    L = Loop(30, 103)
    x = 0.5 * rough_air(L, 50, 240, 2.5, 0.22, -3) + 0.62 * rough_air(L, 200, 1200, 4, 0.14, -2.5) + 0.42 * rough_air(L, 1000, 4500, 6, 0.1, -3) + 0.2 * rough_air(L, 4000, 13000, 3, 0.12, -3)
    splash = L.zero()
    for a in L.times(7):
        t = tt(0.3)
        L.put(splash, a, edge(shaped(L.r, len(t), [(L.r.uniform(500, 1800), 1500, 1)]) * (t / 0.05) * np.exp(1 - t / 0.05), 0.01, 0.05), L.r.uniform(0.2, 0.7))
    return x + 0.24 * splash + 0.12 * bubbles(L, 110, 350, 1800)


def river():
    L = Loop(36, 104)
    b = bubbles(L, 165, 630, 3700, 0.15, 2.1, 1.5, 0.48)
    low = bubbles(L, 19, 300, 690, 0.09, 1.5, 1.2)
    x = 0.13 * rough_air(L, 250, 1300, 1.5, 0.3, -4) + 0.07 * rough_air(L, 1500, 7000, 2.5, 0.3, -5) + 0.06 * rough_air(L, 60, 250, 1, 0.3)
    return x + 0.71 * b + 0.4 * low + 0.15 * L.room(b + low, 0.4, 320, 5900)


def sea():
    L = Loop(52, 105)
    r = L.r
    lo, mid, hi, far = L.noise(45, 260, -4), L.noise(250, 1300, -4), L.noise(1500, 9000, -4), L.noise(80, 700, -5)
    A, B, C = L.zero(), L.zero(), L.zero()
    for a in L.spread(7, 0.22):  # one wave: it swells, breaks, and the foam runs out and draws back
        g = r.uniform(0.6, 1.15)
        t = tt(11)
        rise = r.uniform(1.9, 2.8)
        brk = np.where(t < rise, (t / rise) ** 3, 0)
        L.put(A, a - rise, brk + np.where(t >= rise, np.exp(-(t - rise) / 1.1), 0), g)
        L.put(B, a - rise + 0.15, brk ** 1.5 + np.where(t >= rise, np.exp(-(t - rise) / 1.5), 0), g)
        L.put(C, a - rise + 0.5, brk ** 2 * 0.8 + np.where(t >= rise, 0.8 * np.exp(-(t - rise) / 2.3) + 0.22 * np.exp(-((t - rise - 4.2) / 1.2) ** 2), 0), g)
    fizz = bubbles(L, 90, 1200, 5000) * C
    return 0.18 * far * up(L.slow(0.3, 0.3)) + 0.75 * lo * (A + 0.08) + 0.6 * mid * (B + 0.05) * up(L.slow(7, 0.12)) + 0.36 * hi * (C + 0.05) * up(L.slow(5, 0.1)) + 0.25 * fizz


def drops(L, rate, near):
    """Rain: a thousand small ticks, and the near ones that fall on leaf, stone and puddle."""
    out = L.zero()
    r = L.r
    bank = []
    for _ in range(90):
        t = tt(0.016)
        c = np.exp(r.uniform(np.log(1800), np.log(9500)))
        bank.append(edge(shaped(r, len(t), [(c, c * 0.5, 1)]) * np.exp(-t / r.uniform(0.0008, 0.003)), 0.0003, 0.004))
    for a in L.times(rate):
        L.put(out, a, bank[r.integers(90)], 0.15 + 0.3 * min(5, r.pareto(2.6)))
    for a in L.times(near):
        if r.random() < 0.45:
            L.put(out, a, bubble(r, r.uniform(900, 3200), 0.3, 1.6), r.uniform(0.2, 0.9))
        else:
            L.put(out, a, thud(r, r.uniform(260, 700), 0.008, 1.2), r.uniform(0.2, 0.8))
    return out


def rain():
    L = Loop(32, 106)
    x = 0.3 * rough_air(L, 500, 3000, 0.5, 0.12, -3) + 0.3 * rough_air(L, 2500, 12000, 0.7, 0.12, -3) + 0.1 * rough_air(L, 90, 450, 0.6, 0.2)
    return x + 0.8 * drops(L, 420, 16)


def gale(L, lo, hi, hum, hz=0.16):
    """Wind: noise through a hollow whose pitch climbs with each gust."""
    gust = L.slow(hz, 1.0) + 0.35 * L.slow(hz * 5, 1.0)
    gust = (gust - gust.min()) / (gust.max() - gust.min())
    c = np.log2(lo) + (np.log2(hi) - np.log2(lo)) * gust
    out = L.zero()
    for o in np.arange(np.log2(lo) - 0.6, np.log2(hi) + 0.6, 0.16):
        f = 2 ** o
        out += L.noise(f * 0.95, f * 1.05, 0, 0.12) * np.exp(-((o - c) / 0.2) ** 2)
    air = L.noise(70, 700, -4) * (0.25 + gust) + 0.3 * L.noise(900, 5000, -5) * gust ** 2
    return hum * out * (0.1 + gust ** 1.4) + 0.5 * air, gust


def wind():
    L = Loop(44, 107)
    a, _ = gale(L, 260, 720, 0.55)
    b, _ = gale(L, 520, 1250, 0.16, 0.2)
    return a + 0.5 * b


def thunder(L, far):
    r = L.r
    sec = 9
    t = tt(sec)
    e = np.zeros(len(t))
    for _ in range(int(r.integers(9, 15))):  # (the sound of the bolt's near and far ends comes in one after the other)
        a = r.exponential(1.5)
        e += np.where(t > a, r.uniform(0.3, 1) * np.exp(-a / 2.4) * (1 - np.exp(-np.maximum(0, t - a) / 0.03)) * np.exp(-np.maximum(0, t - a) / r.uniform(0.25, 0.9)), 0)
    n = r.standard_normal(len(t))
    f = np.fft.rfftfreq(len(t), 1 / SR)
    cut = 130 if far else 260
    y = np.fft.irfft(np.fft.rfft(n) * (f > 22) / (1 + (f / cut) ** 2), len(t))
    x = y / np.std(y) * e
    if not far:
        k = int(0.5 * SR)
        x[:k] += 0.5 * shaped(r, k, [(900, 1600, 1)]) * np.exp(-t[:k] / 0.09)
    return edge(x, 0.02, 1.0)


def storm():
    L = Loop(56, 108)
    g, gust = gale(L, 240, 620, 0.4, 0.14)
    sheet = 0.34 * L.noise(450, 3000, -3) + 0.3 * L.noise(2500, 12000, -4) + 0.12 * L.noise(80, 400, -3)
    x = 0.55 * g + sheet * (0.55 + 0.6 * gust) + 0.5 * drops(L, 380, 12)
    for a, far, v in ((7, True, 0.9), (24, False, 1.5), (43, True, 1.1)):
        L.put(x, a, thunder(L, far), v)
    return x


def leaves(L, k=1.0):
    """A light air in the trees: no gusts, no rattle."""
    return k * up(L.slow(0.1, 0.35) + L.slow(0.5, 0.15)) * (L.noise(1300, 5500, -5) + 0.4 * L.noise(250, 1000, -5))


def stirs(L, k=1.0):
    """The leaves at night: they stir now and then, each time differently, and then it is all but still."""
    g = np.zeros(L.n)
    for a in L.spread(7, 0.45):
        d = L.r.uniform(2.5, 7.5)
        t = tt(d)
        L.put(g, a, np.sin(np.pi * (t / d) ** L.r.uniform(0.6, 1.3)) ** 2, L.r.uniform(0.15, 1) ** 1.3)
    return k * (0.02 + g) * up(L.slow(2.2, 0.4)) * (L.noise(1500, 6500, -4) * up(L.slow(9, 0.2)) + 0.4 * L.noise(250, 1100, -5))


def forestday():
    L = Loop(54, 109)
    r = L.r
    near, far = L.zero(), L.zero()
    for kind, n, v, box in (('tit', 4, 0.5, near), ('warbler', 4, 0.5, near), ('blackbird', 6, 0.75, near), ('sparrow', 6, 0.3, near), ('trill', 4, 0.3, near), ('tit', 4, 0.35, far), ('blackbird', 6, 0.4, far), ('warbler', 4, 0.3, far), ('sparrow', 6, 0.25, far)):
        for a in L.spread(n, 0.42):
            L.put(box, a + r.uniform(0, 5), bird(r, kind), v * r.uniform(0.55, 1))
    for a in (12.0, 13.5, 15.0):
        L.put(far, a, bird(r, 'cuckoo'), 0.3)
    return leaves(L, 0.022) + 0.5 * near + 0.45 * L.room(near, 1.3, 500, 5000) + 0.9 * L.room(far, 1.9, 400, 3500) + 0.3 * far


def forestnight():
    L = Loop(60, 110)
    r = L.r
    x = L.zero()
    for f, per, pulses, rate, v in ((4350, 0.62, 3, 31, 0.5), (4700, 0.71, 4, 34, 0.26), (4050, 0.56, 3, 29, 0.2), (5200, 0.83, 5, 40, 0.12)):
        n = round(L.sec / per)  # (a whole number of chirps, so each cricket stays in step over the seam)
        on = L.slow(0.07, 1) > -1.1
        for i in range(n):
            a = (i + r.uniform(-0.03, 0.03)) * L.sec / n
            if not on[int(a * SR) % L.n]:
                continue
            for p in range(pulses):
                t = tt(0.6 / rate)
                L.put(x, a + p / rate, np.sin(TAU * f * t * (1 - 0.3 * t)) * np.sin(np.pi * t / t[-1]) ** 1.3, v * (0.6 + 0.4 * p / pulses))
    far = L.noise(3900, 6300, 0, 0.15) * (0.6 + 0.4 * np.sin(TAU * round(23 * L.sec) / L.sec * L.t)) * up(L.slow(0.15, 0.3))  # (all the others, far off)
    owl = L.zero()
    for a, v in ((9, 1), (41, 0.7)):
        for o, d, f0, f1 in ((0, 0.42, 385, 372), (1.25, 0.14, 375, 380), (1.5, 0.14, 380, 378), (1.78, 0.75, 392, 360)):
            t = tt(d)
            L.put(owl, a + o, edge((np.sin(TAU * (f0 * t + (f1 - f0) * t * t / (2 * d))) + 0.12 * np.sin(2 * TAU * f0 * t)) * np.sin(np.pi * t / d) ** 0.5 * (1 + 0.06 * np.sin(TAU * 13 * t)), 0.04, 0.08), v)
    return 0.6 * x + 0.12 * L.room(x, 0.8, 1500, 7000) + 0.04 * far + stirs(L, 0.045) + 0.012 * L.noise(90, 400, -4) + 0.13 * owl + 0.24 * L.room(owl, 2.2, 200, 1500)


def drip(r, f):
    d = bubble(r, f, 0.22, 2.4)
    t = tt(0.006)
    tick = edge(shaped(r, len(t), [(4200, 4000, 1)]) * np.exp(-t / 0.001), 0.0002, 0.002)
    out = np.zeros(int(0.018 * SR) + len(d))
    out[: len(tick)] += 0.25 * tick
    out[-len(d):] += d
    return out


def cave():
    L = Loop(46, 111)
    r = L.r
    d = L.zero()
    spots = [(r.uniform(650, 2100), r.uniform(0.35, 1)) for _ in range(6)]
    for f, v in spots:  # each place drips in its own slow time
        for a in L.spread(int(r.integers(4, 9)), 0.2):
            L.put(d, a, drip(r, f * r.uniform(0.96, 1.05)), v * r.uniform(0.7, 1))
            if r.random() < 0.3:
                L.put(d, a + r.uniform(0.09, 0.2), drip(r, f * r.uniform(1.15, 1.4)), 0.4 * v)
    air = 0.016 * rough_air(L, 80, 260, 0.2, 0.35, -3) + 0.01 * rough_air(L, 250, 900, 0.3, 0.4, -5)
    return 0.55 * d + 0.5 * L.room(d, 3.6, 250, 4200, 0.03, 6) + air + 0.012 * bubbles(L, 14, 700, 2400)


def whispers():
    L = Loop(42, 112)
    r = L.r
    x = L.zero()
    for who in range(5):
        a = r.uniform(0, L.sec)
        end = a + L.sec - 2
        size = r.uniform(0.95, 1.2)
        g = r.uniform(0.45, 1)
        while a < end:
            for i in range(int(r.integers(4, 12))):
                v, w = VOWELS[r.integers(9)], VOWELS[r.integers(9)]
                if r.random() < 0.7:
                    k = r.choice(['s', 'sh', 'f', 't', 'h'], p=[0.34, 0.2, 0.12, 0.24, 0.1])
                    d = 0.04 if k == 't' else r.uniform(0.07, 0.17)
                    L.put(x, a, breath(r, d, k), g * r.uniform(0.35, 0.75))
                    a += d * 0.8
                d = r.uniform(0.09, 0.2)
                t = tt(d)
                u = np.sin(np.pi * t / d) ** 0.8
                one, two = (shaped(r, len(t), [(q[0] * size, 190, 0.35), (q[1] * size, 220, 1), (q[2] * size, 380, 0.75), (3700 * size, 900, 0.3)]) for q in (v, w))
                L.put(x, a, edge((one * (1 - t / d) + two * t / d) * u, 0.01, 0.02), g * 0.62)
                a += d * 0.9
            a += r.uniform(0.5, 2.6)
    back = L.room(x[::-1], 2.6, 500, 6000)  # (the same voices backwards, far behind)
    dark = 0.05 * rough_air(L, 60, 240, 0.2, 0.4)
    return 0.8 * x + 0.3 * L.room(x, 1.8, 400, 6000) + 0.32 * back + dark


def clink(r):
    return metal(r, r.uniform(1900, 3300), [(1, 1), (2.32, 0.6), (4.25, 0.35), (6.6, 0.2)], r.uniform(0.05, 0.13), 0.9)


def murmur(L):
    """The app's own crowd (src/renderer/sfx/crowd_murmur.ogg), laid round the circle as often as it fits."""
    f = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "renderer", "sfx", "crowd_murmur.ogg")
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", f, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, "<f4").astype(float)
    k = int(1.5 * SR)
    n = len(x) - k
    u = np.linspace(0, np.pi / 2, k)
    one = x[:n].copy()
    one[:k] = x[:k] * np.sin(u) + x[n:] * np.cos(u)
    return np.tile(one, 2)


def tavern():
    L = Loop(51, 114)
    r = L.r
    b = murmur(L)[: L.n]
    things = L.zero()
    for a in L.times(0.55):  # mugs and glasses
        for i in range(int(r.integers(1, 4))):
            L.put(things, a + i * r.uniform(0.07, 0.2), clink(r), r.uniform(0.25, 0.8))
    for a in L.times(0.5):  # a mug set down, a step, a chair
        L.put(things, a, thud(r, r.uniform(110, 210), 0.035, 0.9), r.uniform(0.7, 1.7))
    return 0.85 * b / np.std(b) + 0.75 * things + 0.4 * L.room(things, 0.6, 140, 3800, 0.008, 10)


def forge():
    L = Loop(40, 116)
    r = L.r
    hits = L.zero()
    ring = [(1, 1), (2.47, 0.75), (3.36, 0.5), (4.71, 0.5), (6.13, 0.3), (7.9, 0.2)]
    for start, n in ((1.0, 8), (14.2, 7), (27.0, 8)):  # three heats on the anvil
        a = start
        for i in range(n):
            g = r.uniform(0.75, 1)
            L.put(hits, a, metal(r, 1180, ring, 0.34, 0.9), 0.55 * g)
            L.put(hits, a, thud(r, 145, 0.045, 1.3), 1.5 * g)
            if r.random() < 0.55:  # the hammer bounces
                L.put(hits, a + 0.24, metal(r, 1180, ring, 0.2, 0.8), 0.17 * g)
            a += r.uniform(0.93, 1.06)
    bell = L.zero()
    for a in (9.9, 12.0, 22.3, 24.5, 36.2, 38.2):  # the bellows: out, and back
        t = tt(1.5)
        L.put(bell, a, np.sin(np.pi * t / 1.5) ** 1.4, 1)
        L.put(bell, a + 1.3, np.sin(np.pi * tt(0.7) / 0.7) ** 2, 0.3)
    fire = 0.16 * L.noise(50, 300, -4) * up(L.slow(5, 0.3)) * (1 + 1.6 * bell) + 0.05 * L.noise(300, 1600, -4) * (1 + 3.6 * bell)
    hiss = L.zero()
    t = tt(3.4)
    L.put(hiss, 35.0 - 0.6, edge((1 - np.exp(-t / 0.04)) * np.exp(-t / 0.95), 0.01, 0.4), 1)  # into the water
    steam = 0.34 * hiss * L.noise(2200, 10000, -3) * up(L.slow(16, 0.35)) + 0.35 * hiss * bubbles(L, 70, 300, 1100)
    return hits + 0.25 * L.room(hits, 0.9, 200, 5000, 0.01, 6) + fire + 0.17 * crackles(L, 7, 0.3) + steam


def machines():
    L = Loop(32, 117)
    r = L.r
    x = L.zero()
    for f, g in ((50, 1), (100, 0.55), (150, 0.4), (200, 0.14), (300, 0.12), (450, 0.05)):
        k = round(f * L.sec) / L.sec  # (a whole number of swings in the loop)
        x += g * np.sin(TAU * k * L.t + r.uniform(0, TAU)) * (1 + 0.12 * L.slow(0.5))
    n = 40  # a stroke each 0.8 s, two knocks and a breath of steam
    st, steam, gear = L.zero(), L.zero(), L.zero()
    for i in range(n):
        a = i * L.sec / n
        L.put(st, a, thud(r, 72, 0.07, 0.8), r.uniform(0.9, 1.05))
        L.put(st, a + 0.4, thud(r, 105, 0.045, 1.0), r.uniform(0.5, 0.62))
        L.put(st, a + 0.41, metal(r, 620, [(1, 1), (2.7, 0.5), (4.4, 0.3)], 0.05, 0.8), 0.13)
        t = tt(0.34)
        L.put(steam, a + 0.1, edge((1 - np.exp(-t / 0.02)) * np.exp(-t / 0.1), 0.01, 0.05), 1)
        for j in range(8):
            L.put(gear, a + j * 0.1, metal(r, 1500 if j % 2 else 1750, [(1, 1), (2.3, 0.5)], 0.011, 0.8), r.uniform(0.5, 1))
    return 0.1 * L.eq(x, 90, None, 1) + 0.62 * L.eq(st, 95, None, 1) + 0.13 * steam * L.noise(1800, 8000, -3) + 0.06 * gear + 0.09 * rough_air(L, 90, 700, 0.5, 0.15, -3) + 0.18 * L.room(st + 0.1 * gear, 1.1, 90, 2500, 0.01, 6)


def dread():
    L = Loop(56, 118)
    r = L.r
    x = L.zero()
    for f, g, hz in ((36.7, 1, 0.05), (36.95, 0.9, 0.05), (55.1, 0.7, 0.07), (58.4, 0.5, 0.05), (73.6, 0.45, 0.08), (110.4, 0.24, 0.1), (116.9, 0.2, 0.08), (165.2, 0.1, 0.1), (233.5, 0.06, 0.08)):
        k = round(f * L.sec) / L.sec
        wob = 0.25 * np.sin(TAU * round(r.uniform(0.05, 0.2) * L.sec) / L.sec * L.t + r.uniform(0, TAU))
        ph = TAU * k * L.t + wob
        x += g * sum(np.sin(h * ph) / h ** 0.75 * (1 + 0.8 * L.slow(hz, 0.5)) for h in range(1, 9)) * up(L.slow(hz, 0.5))  # (rich enough for a small speaker)
    high = L.zero()
    for f in (739.9, 783.9, 1108.7, 1174.6):  # two notes that do not get on, from far away
        k = round(f * L.sec) / L.sec
        high += np.sin(TAU * k * L.t + 0.6 * np.sin(TAU * round(4.3 * L.sec) / L.sec * L.t)) * np.maximum(0, L.slow(0.07, 1)) ** 1.5
    moan, _ = gale(L, 150, 340, 0.6, 0.08)
    boom = L.zero()
    for a in (6, 25, 44):
        t = tt(4)
        L.put(boom, a, edge(np.sin(TAU * (31 * t + 9 * (1 - np.exp(-t / 0.15)))) * np.exp(-t / 1.1), 0.03, 0.5), 1)
    return 0.17 * L.eq(x, 90, 700, 1) + 0.1 * L.room(high, 3.5, 300, 3000) + 0.28 * L.room(moan, 2.5, 90, 1200) + 0.55 * boom + 0.3 * L.room(boom, 3, 40, 300)


KINDS = dict(campfire=campfire, torch=torch, waterfall=waterfall, river=river, sea=sea, rain=rain, storm=storm, wind=wind, forestday=forestday, forestnight=forestnight, cave=cave, whispers=whispers, tavern=tavern, forge=forge, machines=machines, dread=dread)
QUIET = dict(campfire=0.70, torch=0.65, forestday=0.74, forestnight=0.93)  # (as loud as their embers, birds and crickets were before the noise behind them went down)
LOUD = 0.1    # every loop as loud as the next, measured as a small speaker plays it (the app plays them as they are)
PEAK = 0.85


def loudness(x):
    """How loud it is on a TV's speakers: the bass counts little, the treble a bit more."""
    f = np.maximum(np.fft.rfftfreq(len(x), 1 / SR), 1e-3)
    return np.std(np.fft.irfft(np.fft.rfft(x) / (1 + (150 / f) ** 2) * (1 + 0.4 / (1 + (1500 / f) ** 2)), len(x)))


def finish(x, level=1.0):
    """No rumble nobody hears, all at the same loudness, the peaks rounded off."""
    f = np.fft.rfftfreq(len(x), 1 / SR)
    x = np.fft.irfft(np.fft.rfft(x) / np.sqrt(1 + (38 / np.maximum(f, 1e-3)) ** 8), len(x))
    k = PEAK * 0.55
    for _ in range(6):
        x = x * LOUD * level / loudness(x)
        y = np.abs(x)
        x = np.where(y > k, np.sign(x) * (k + (PEAK - k) * np.tanh((y - k) / (PEAK - k))), x)
    return x


def make(job):
    name, out = job
    x = finish(KINDS[name](), QUIET.get(name, 1))
    file = os.path.join(out, f"loop_{name}.ogg")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-map_metadata", "-1", "-c:a", "libvorbis", "-q:a", "4", file], input=x.astype("<f4").tobytes(), check=True)
    return name, len(x) / SR, os.path.getsize(file), float(np.max(np.abs(x)))


if __name__ == "__main__":
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "renderer", "sfx")
    pick = []
    for a in sys.argv[1:]:
        if a.startswith("--out="):
            out = a[6:]
        else:
            pick.append(a)
    os.makedirs(out, exist_ok=True)
    with ProcessPoolExecutor(max_workers=min(6, os.cpu_count() or 2)) as ex:
        for name, sec, size, peak in ex.map(make, [(k, out) for k in (pick or KINDS)]):
            print(f"{name:12} {sec:5.1f} s  {size // 1024:4} KB  peak {peak:.2f}")
