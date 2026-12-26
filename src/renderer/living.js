/*
 * Living effects on Oldschool maps (Beta 3.42; 3.43: drawn over any floor instead of belonging to a tile).
 *
 * The picture of an Oldschool map comes with a small map of where effects were drawn (oldschool.js, four parts side by
 * side: a = red water, green lava, blue grass; b = red glow; c = the glow's rhythm and a ripple's rings; d = the colour
 * picked for the grass). One see-through WebGL 2 canvas right above the map picture draws
 *   water  the bed (the map picture itself) seen through moving water: it wobbles, gets darker and bluer away from the
 *          bank, light ripples run over it, a faint line lies at the bank. The shadows baked into the picture stay.
 *          (Beta 3.65) A whirlpool that swirls the water turns the bed about its middle
 *   lava   only light: what is red-hot in the picture pulses and flickers, and its glow spills on what is near. The
 *          floor itself is not drawn again, so it stays as sharp as the tiles around it
 *   glow   only light as well: bright, saturated colours of any hue, and pale spots brighter than the floor around
 *          them (white crystals), shine and bloom. Three rhythms: each spot on its
 *          own (glow), all of the map breathing together (pulse), rings running out from the middle of what was
 *          drawn (ripple)
 *   wet    (6 Dec 2026) Wet floor: shallow, still water in the floor's joints and its low tiles (oldschool.js wetMask
 *          works out where; the Amount card moves the water line here). The floor a little darker and bluer under
 *          it, a thin pale rim, a soft glint drifting slowly; no waves run over it.
 *          (7 Dec 2026, Glinn) its card: Reflection (how strongly it mirrors), Transparency (how much of the floor shows
 *          through), Ripples (slow rings and a wobble that bend what it shows) at their speed, and what it mirrors: the
 *          map's own colours softened, only the lights (a dark mirror; scene-view draws their streaks), or one colour.
 *          The defaults are the look it had before. Rain on the map rings it. Painted in Effects → Paint on a picture
 *          map it lies in the picture's low places (paint(): puddles, as a floor without joints in Draw)
 *   grass  blades, each a flat shape of its own rooted at one spot (Glinn's sketch): seen from above an upright blade
 *          is a dot; the wind lays it over, so it shows its length, swings a little about the wind's direction and is
 *          the more opaque the more it leans. Its colour is the floor's under its root, or the colour picked for it
 * with the map's wind, the same the living trees are in (trees.js). No graphics card: nothing is drawn, the map shows
 * as it is.
 * Beta 3.58 (Glinn): grass painted in Effects → Paint grows the same blades on any map, a picture map too. paint()
 * draws its strokes into a living map of the same kind here, in the window (no bake); on an Oldschool map over the
 * baked one.
 */
'use strict';
const Living = (() => {
  // WI2 (26 Nov 2026): the noise repeats every 1000 steps of its grid (hash: mod). Water, lava and grass slide through
  // it with the time, and the graphics card counts with 32 bits: after an hour the grid numbers were so large that
  // times 456.21 they had no fraction left, and the fine ripples of water and the heat over lava turned into stripes
  // (measured: the heat's detail across was 4.0 at the start, 1.8 after two hours, 0 after twelve). 1000 times 123.34
  // and times 456.21 are whole numbers, so every value is the one it was meant to be: only the rounding is gone. The repeat is
  // 1000 steps of each layer of the noise: some fifty squares for the finest, hundreds for the others.
  const CLOCK_MAX = 43200; // seconds
  // (15 Dec 2026) the six new lights of the map's own and their code in the living map (c's green is 36 × it, its blue 255)
  const NEW_FX = { gsmoke: 0, wisps: 1, firelight: 2, flicker: 3, zap: 4, void: 5 };
  // (6 Dec 2026) Wet floor: its Amount (0 to 1, 0.5 the default) as how far the water line is raised (see wetMask in oldschool.js)
  const wetLift = (S) => { const v = Number(S && S.wet && S.wet.amount); const a = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.5; return a < 0.5 ? -0.2 + a * 0.52 : 0.06 + (a - 0.5) * 0.28; }; // (the middle a little above the mask's own line: at -0.2 … 0 … 0.2 the default was hard to see on a dark floor, 7 Dec 2026)
  // (8 Dec 2026, Glinn: "Allow drops and ripples even when rain is not on. Allow 'Amounts' of drops so we could use it in
  // a cave as well with leaking pipes") Drops, a wet floor's own slider (map.live.wet.drip, 0 … 1), whatever the weather.
  // Up to about a third: a few spots that drip, always the same ones (drip: how many of the spots, 0 … 0.6). From there
  // on rain rings everywhere as well (rain: how many, 0 … 1.7; 1 is the rain of before at its full Amount)
  const wetDrops = (v) => { const d = Math.min(1, Math.max(0, Number(v) || 0)); return { drip: Math.min(0.6, 1.75 * d), rain: d <= 0.3 ? 0 : 1.7 * ((d - 0.3) / 0.7) ** 1.3 }; };
  const NOISE = `
float hash(vec2 p) { p = mod(p, 1000.0); p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + 17.1; a *= 0.5; } return s / 0.9375; }`;
  // ---- the picture where water or lava lies (a quad over the map picture; map units → canvas dots by uMat)
  const PVS = `#version 300 es
layout(location = 0) in vec2 aPos;
uniform vec4 uTileSpan;
uniform vec4 uRect; uniform mat3 uMat; uniform vec2 uView; uniform float uG;
out vec2 vUV; out vec2 vQ;
void main() {
  vUV = aPos + mix(uTileSpan.xy, uTileSpan.zw, aPos); vec2 p = uRect.xy + vUV * uRect.zw; vQ = p / uG;
  vec2 c = (uMat * vec3(p, 1.0)).xy;
  gl_Position = vec4(c.x / uView.x * 2.0 - 1.0, 1.0 - c.y / uView.y * 2.0, 0.0, 1.0);
}`;
  const PFS = `#version 300 es
precision highp float;
uniform sampler2D uPic, uA, uB, uC, uD;
uniform int uOnly; // (24 Dec 2026, the light version) 1: only the dots that hold a magic glow and nothing else, 2: all the others
uniform vec4 uRect; uniform float uG;
uniform vec2 uPicSize;   // the picture, in dots
uniform float uP, uPm;   // dots a square: of the picture, of the living map
uniform float uT, uRipMax;
uniform vec2 uWind;      // where the wind blows to, times its strength
// (Beta 3.46) each kind of effect has its own settings (the cards in Draw)
uniform int uWaterDetail;
uniform vec2 uWater;     // how clear (0 dyed … 1 almost clear), its own time
uniform vec2 uWet;       // (6 Dec 2026) Wet floor: how far its water line is raised (Amount), its own time
uniform vec4 uWetLook;   // (7 Dec 2026) Wet floor: reflection, transparency, ripples (0 … 1), what it mirrors (0 the map, 1 the lights, 2 a colour)
uniform vec3 uWetCol;    // the colour it mirrors (Colour)
uniform float uRain;     // (8 Dec 2026) Drops, the wet floor's own: how many rain rings (0 … 1.7; over 1 a second set beside the first)
uniform sampler2D uGlow;  // (7 Dec 2026) the map's own lights: its bright, colourful spots, blurred (makeGlow below)
uniform float uGlowK;    // how strongly they stand in the wet floor (0: no such picture)
uniform float uWetDrops; // (8 Dec 2026) Drops: how many of its spots drip (0 … 0.6 of them)
uniform vec4 uWetMore;   // (7 Dec 2026, a wet street at night) Dark ground, Damp film (0 … 1), the rain's largest ring (squares), how strongly the rings bend and shine
uniform vec2 uWetWob;    // (8 Dec 2026) Wobble (0 … 1): the mirror ripples, the floor seen through the water does not; its own clock (clock.wob, at its Speed)
uniform vec4 uLava;      // glow, embers, heat, pick-up range
uniform float uLavaT;
uniform vec3 uRiseC;     // (review 14 Dec 2026, point 14) the eye over the TV's middle, in squares (the picture unturned) and its height; 0 high: none
uniform vec3 uGPow, uGTime, uGRange; // shimmer, pulse, ripple: intensity, its own time, pick-up range
// (Beta 3.65) whirlpools that swirl the water: where (map units), how wide, how far the bed is twisted at the eye
// (radians, signed). The bed is read twisted about the middle, as creatures.js twists the map picture itself
// (Beta 3.66: one steady twist; two turning copies faded into each other pulsed)
uniform vec4 uWh[4]; uniform int uWhN;
uniform mat3 uLook; uniform vec3 uLookOff; // the map's colours (Build → Map), as a colour matrix: on what covers the floor whole, on the light its linear part only
// (15 Dec 2026, Glinn: "more effects of the kind Ember glow") six more that react to the map's own lights: Glow smoke,
// Wisps, Firelight, Neon flicker, Live wires, Void tendrils (their code in c: blue 255, green 36 × which, see paint()).
// What glows in the picture is found once on the processor (makeKeys): uK1 r: in Glow smoke's colour, g: in Wisps',
// b: fires (warm and bright), a: which neon light a place belongs to (or lies nearest); uK2 rgb: the lights' colour
// times how much they are lights (neon, and what Ripple's floor light comes from), a: where Shimmer's glints are born.
// uVc, uZc: one void root and one spark anchor in each cell of the picture (r, g where in it; b: there is one)
uniform sampler2D uK1, uK2, uVc, uZc;
uniform float uKd;           // uK1's and uK2's dots a square
uniform vec4 uNPow, uNTime, uNRange; // Glow smoke, Wisps, Firelight, Neon flicker: strength (0: none on the map), own time, pick-up range
uniform vec4 uNHue;          // Glow smoke's and Wisps' colour as a hue (-1: nothing glows), Wisps' Amount, Firelight's Radius (1: as it was; Night is gone, 15 Dec 2026)
// (15 Dec 2026, Glinn: "it is not actually light") uLitOnly 1: only the light of Firelight, Wisps, Neon flicker and Live
// wires, for the canvas over the real darkness (scene-view dropGlow, 'lgl'); uWiR: Wisps' Radius, the pool each throws (squares)
uniform int uLitOnly; uniform float uWiR;
uniform vec3 uSmC, uWiC;     // Glow smoke's and Wisps' colour
uniform float uSmWind;       // (15 Dec 2026) Glow smoke: 1 with the wind (as it was), 0 without: it rises toward the eye
uniform vec2 uSmOff, uSmDir; uniform float uSmLen; // (uSmLen: the tail, squares, by the wind's strength) // how far the smoke has drifted (noise units, wrapped at 1000: the noise repeats there), where it drifts to
uniform vec2 uGX;            // Shimmer's Glints, Ripple's Floor light (0: as before)
uniform vec4 uZap;           // Live wires: how often, Sparks, on (0: none on the map), its cell (squares)
uniform vec3 uZapC; uniform float uZapT;
uniform vec4 uVoid;          // Void tendrils: Reach, Eyes, on, its cell (squares)
uniform vec3 uVoidC; uniform float uVoidT, uVoidA; // (its colour, own time, Amount)
in vec2 vUV; in vec2 vQ; out vec4 o;
${NOISE}
float lum(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
float max3(vec3 c) { return max(c.r, max(c.g, c.b)); }
// how red-hot a colour is; the range: how much of the floor counts (0.5 as it always was)
float hot(vec3 c, float range) { return clamp((c.r - 1.25 * c.b - mix(0.38, 0.02, range)) * 2.4, 0.0, 1.0); }
// how much a colour is one that shines: bright and saturated (any hue), or bright without colour: white crystals,
// pale runes. (Glinn, 27 Nov 2026: on a picture map Pulse and Ripple lit nothing, the white crystals stayed dark; a
// colour had to be almost pure white to count.) around: how bright the floor is around it (see below). A pale spot
// clearly brighter than that shines; a floor that is pale all over does not, nor the rim of a pale floor
float shine(vec3 c, float around, float range) {
  float mx = max3(c); float mn = min(c.r, min(c.g, c.b)); float sat = (mx - mn) / max(mx, 0.001);
  float s0 = mix(0.56, 0.08, range); float b0 = mix(0.58, 0.10, range);
  float colour = smoothstep(s0, s0 + 0.36, sat) * smoothstep(b0, b0 + 0.38, mx);
  float white = smoothstep(mix(0.90, 0.62, range), 0.97, mx);
  float pop = smoothstep(mix(0.20, 0.06, range), mix(0.36, 0.20, range), lum(c) - around) * smoothstep(mix(0.55, 0.30, range), mix(0.80, 0.60, range), mx);
  return max(colour, 0.85 * max(white, pop));
}
// embers: sparks that leave the hot places and drift with the wind, each alive for a moment
vec3 embers(vec2 q, float t, float range) {
  vec3 acc = vec3(0.0);
  for (int L = 0; L < 2; L++) {
    float cs = L == 0 ? 0.5 : 0.31; float fl = float(L);
    vec2 id0 = floor(q / cs);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 id = id0 + vec2(float(i), float(j));
      float r1 = hash(id + fl * 17.0), r2 = hash(id * 1.7 + 3.1 + fl), r3 = hash(id * 2.3 + 9.7);
      float life = 1.5 + 2.4 * r3;
      float clock = t / life + r1; float ph = fract(clock); float gen = floor(clock);
      vec2 rr = vec2(hash(id + gen * 0.37 + fl), hash(id * 1.3 + gen * 0.71));
      vec2 p0 = (id + 0.15 + 0.7 * rr) * cs;                                      // where it leaves the lava
      vec2 way = uWind * (0.35 + 0.5 * rr.y) + (rr - 0.5) * 0.55;                   // downwind, and a little anywhere
      vec2 p = p0 + way * ph * (0.5 + 0.9 * r2) + vec2(sin(ph * 9.0 + r2 * 6.28), cos(ph * 7.0 + r1 * 6.28)) * 0.035;
      // (point 14) and up toward the eye over the TV's middle: seen pushed outward and a little bigger (tall: up to 1.5
      // squares); in calm air (uWind 0) outward only
      float zk = uRiseC.z > 0.0 ? uRiseC.z / (uRiseC.z - ph * (0.6 + 0.9 * r2)) : 1.0;
      p = uRiseC.xy + (p - uRiseC.xy) * zk;
      float size = 0.05 * (0.6 + 0.8 * r1) * (1.0 - 0.5 * ph) * zk; float dq = length(q - p);
      float sp = (smoothstep(size, 0.0, dq) + 0.3 * smoothstep(size * 3.2, 0.0, dq)) * smoothstep(0.0, 0.07, ph) * (1.0 - ph) * (1.0 - ph) * step(0.25, r2); // (a bright core and a little glow round it)
      if (sp > 0.002) {
        vec2 ub = (p0 * uG - uRect.xy) / uRect.zw;
        float hb = hot(textureLod(uPic, ub, log2(max(1.0, 0.1 * uP))).rgb, range) * textureLod(uA, ub, 1.0).g;
        acc += mix(vec3(1.0, 0.45, 0.10), vec3(1.0, 0.85, 0.45), (1.0 - ph) * r1) * sp * smoothstep(0.08, 0.5, hb) * 2.0;
      }
    }
  }
  return acc;
}
// (7 Dec 2026) rings on a wet floor: in cells of cs squares one ring at a time, each born at its own moment somewhere
// in its cell, widening to rmax squares in life seconds and fading; dens: how many cells have one. xy: which way it
// bends the picture there (squares), z: how much it lights or shades it
vec3 rings(vec2 q, float t, float cs, float life, float rmax, float dens) {
  vec3 acc = vec3(0.0); vec2 id0 = floor(q / cs);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 id = id0 + vec2(float(i), float(j));
    float clock = t / life + hash(id * 1.7 + 3.7); float ph = fract(clock); float gen = floor(clock);
    if (hash(id + gen * 0.61 + 1.3) > dens) continue;
    vec2 c = (id + 0.15 + 0.7 * vec2(hash(id + gen * 0.37 + 5.1), hash(id * 1.3 + gen * 0.71))) * cs;
    vec2 dv = q - c; float dq = length(dv);
    float x = (dq - ph * rmax) / (0.07 * rmax + 0.015);
    float wave = sin(x * 3.1416) * exp(-x * x * 0.8) * (1.0 - ph) * (1.0 - ph) * smoothstep(0.0, 0.06, ph);
    acc += vec3(dv / max(dq, 0.0001), 1.0) * wave;
  }
  return acc;
}
// (8 Dec 2026, Glinn: the mirror itself should ripple) Wobble: the old Neon streets wave sideways and soft rings, in
// squares at q (xy), and how much a ring lights or shades the mirror there (z); t Wobble's own clock (clock.wob). The same as
// wet-glint.js mirWob, so the map's mirror and the lights' in that program move together (the plain streaks, Neon.wet,
// have the same swell at each light's own phase)
vec3 mirWob(vec2 q, float t, float wb) {
  float ts = t * 0.35; float Y = q.y + 0.5 * sin(0.41 * q.x + 0.13 * q.y + 1.3) + 0.2 * sin(0.97 * q.x - 0.23 * q.y + 4.1);
  float x = wb * (0.22 * sin(3.0 * Y + 2.1 * ts) + 0.064 * sin(8.4 * Y - 3.3 * ts)); // (its slow swell 2.2 times the old one's, its quick ripple as it was)
  vec3 r = rings(q, t, 2.4, 5.5, 1.6, 0.35 * wb);
  return vec3(x + r.x * 0.15 * wb, r.y * 0.15 * wb, r.z * wb);
}
// (8 Dec 2026) drips: spots that drip, always the same ones (a leaking pipe, a cave's roof). In cells of 2.2 squares
// a spot in dens of them, each at its own pace with a pause between two drops; a ring as rings() makes it
vec3 drips(vec2 q, float t, float life, float rmax, float dens) {
  vec3 acc = vec3(0.0); float cs = 2.2; vec2 id0 = floor(q / cs);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 id = id0 + vec2(float(i), float(j));
    if (hash(id * 1.31 + 9.7) > dens) continue;
    vec2 c = (id + 0.2 + 0.6 * vec2(hash(id + 5.1), hash(id * 1.3 + 2.9))) * cs;
    float every = 1.4 + 2.6 * hash(id + 11.3); // (a drop every 1.4 to 4 lives of a ring)
    float ph = fract(t / (life * every) + hash(id * 1.7 + 3.7)) * every;
    if (ph >= 1.0) continue;
    vec2 dv = q - c; float dq = length(dv);
    float x = (dq - ph * rmax) / (0.07 * rmax + 0.015);
    float wave = sin(x * 3.1416) * exp(-x * x * 0.8) * (1.0 - ph) * (1.0 - ph) * smoothstep(0.0, 0.06, ph);
    acc += vec3(dv / max(dq, 0.0001), 1.0) * wave;
  }
  return acc;
}
// ---- (15 Dec 2026) the six new lights. Places in the picture's own squares (from its corner); uvAt: such a place in it
vec2 uvAt(vec2 qp) { return qp * uG / uRect.zw; }
float lodK(float r) { return log2(max(1.0, r * uKd)); } // (the level of uK1, uK2 that is about r squares across)
vec3 hsv3(vec3 c) { float mx = max3(c), mn = min(c.r, min(c.g, c.b)), d = mx - mn; float h = 0.0;
  if (d > 1e-4) { if (mx == c.r) h = mod((c.g - c.b) / d, 6.0); else if (mx == c.g) h = (c.b - c.r) / d + 2.0; else h = (c.r - c.g) / d + 4.0; h /= 6.0; }
  return vec3(fract(h), mx > 1e-4 ? d / mx : 0.0, mx); }
float hdist(float a, float b) { float d = abs(a - b); return min(d, 1.0 - d); }
// what glows in one colour (as makeKeys); warm and bright (a painted fire); any strong bright colour (a sign)
float glowOf(vec3 c, float hue, float R) { if (hue < 0.0) return 0.0; vec3 h = hsv3(c); float w = mix(0.05, 0.15, R); float s0 = mix(0.50, 0.22, R), b0 = mix(0.62, 0.30, R);
  return (1.0 - smoothstep(w * 0.55, w, hdist(h.x, hue))) * smoothstep(s0, s0 + 0.25, h.y) * smoothstep(b0, b0 + 0.28, h.z); }
float warmOf(vec3 c, float R) { vec3 h = hsv3(c); float b0 = mix(0.80, 0.52, R); return (1.0 - smoothstep(0.075, 0.115, hdist(h.x, 0.075))) * smoothstep(0.40, 0.62, h.y) * smoothstep(b0, b0 + 0.18, h.z); }
float neonOf(vec3 c, float R) { vec3 h = hsv3(c); float s0 = mix(0.72, 0.52, R), b0 = mix(0.78, 0.62, R); // (15 Dec 2026: Picks up reaches less far down: below that it was light on the floor)
  return smoothstep(s0, s0 + 0.18, h.y) * smoothstep(b0, b0 + 0.18, h.z); }
// a noise that repeats exactly every 1000 of its units (the octaves double): the smoke's drift wraps there unseen
float pfbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.0 + vec2(17.0, 31.0); a *= 0.5; } return s / 0.9375; }
// (15 Dec 2026) Neon flicker: how far one light (its number in uK1.a) is on now: now and then a burst of stutter
float neonOn(float rid, float t) {
  float tt = t * (0.7 + 0.6 * rid);
  float burst = step(0.74, hash(vec2(rid * 97.0 + 3.0, floor(tt * 0.5))));
  float stut = hash(vec2(rid * 53.0 + 1.0, floor(tt * 14.0))) > 0.38 ? 1.0 : 0.15;
  return mix(1.0, stut, burst) * (0.94 + 0.06 * sin(t * 61.0 + rid * 6.28));
}
float kw(float r, float c) { return 1.0 - smoothstep(0.05, 0.07, abs(r - c)); }
// Shimmer's glints: little stars that flash on what shines, each for a moment (the mock-up's, in squares). Where
// one could be born is read only when its light would reach this dot
vec3 glints(vec2 q, float t) {
  vec3 acc = vec3(0.0);
  for (int L = 0; L < 2; L++) {
    float cs = L == 0 ? 0.5 : 0.32; float fl = float(L);
    vec2 id0 = floor(q / cs);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 id = id0 + vec2(float(i), float(j));
      float r1 = hash(id + fl * 11.0), r2 = hash(id * 1.9 + 4.3 + fl), r3 = hash(id * 2.7 + 1.7);
      float life = 0.7 + 1.6 * r3; float clock = t / life + r1; float ph = fract(clock); float gen = floor(clock);
      if (hash(id + gen * 0.53) < 0.45) continue; // (not every moment)
      vec2 rr = vec2(hash(id + gen * 0.37 + fl), hash(id * 1.3 + gen * 0.71));
      vec2 p = (id + 0.2 + 0.6 * rr) * cs;
      float tw = pow(sin(ph * 3.14159), 3.0);
      vec2 d = abs(q - p); float s = 0.035 + 0.03 * r2; float ray = 0.15 + 0.17 * r1;
      float v = (exp(-dot(d, d) / (s * s)) * 1.4 + (exp(-d.x / ray) * exp(-d.y / (s * 0.45)) + exp(-d.y / ray) * exp(-d.x / (s * 0.45))) * 0.9) * tw;
      if (v < 0.004) continue;
      acc += vec3(v * smoothstep(0.3, 0.6, textureLod(uK2, uvAt(p), lodK(0.1)).a));
    }
  }
  return acc;
}
// Wisps: small soft lights born on what glows (in their colour), floating a little way and fading
vec3 wispsAt(vec2 q, float t, float amt, out vec3 pool) {
  vec3 acc = vec3(0.0); pool = vec3(0.0); float pr = uLitOnly == 1 ? uWiR : 0.0;
  for (int L = 0; L < 2; L++) {
    float cs = L == 0 ? 1.6 : 1.1; float fl = float(L);
    vec2 id0 = floor(q / cs);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 id = id0 + vec2(float(i), float(j));
      if (hash(id * 0.71 + 5.3 + fl) > 0.25 + 0.75 * amt) continue; // (Amount: in how many cells)
      float r1 = hash(id + fl * 17.0), r2 = hash(id * 1.7 + 3.1 + fl), r3 = hash(id * 2.3 + 9.7);
      float life = 4.0 + 5.0 * r3; float clock = t / life + r1; float ph = fract(clock); float gen = floor(clock);
      vec2 rr = vec2(hash(id + gen * 0.37 + fl), hash(id * 1.3 + gen * 0.71));
      vec2 p0 = (id + 0.15 + 0.7 * rr) * cs;
      vec2 p = p0 + (rr - 0.5) * 0.9 * ph + vec2(sin(ph * 9.4 + r2 * 6.28), cos(ph * 6.9 + r1 * 6.28)) * 0.18;
      float s = 0.06 + 0.05 * r2; vec2 d = q - p; float d2 = dot(d, d); float far = 60.0 * s * s;
      if (d2 > max(far, 9.0 * pr * pr)) continue;
      float fade = smoothstep(0.0, 0.14, ph) * smoothstep(1.0, 0.55, ph);
      vec2 u0 = uvAt(p0); float born = max(textureLod(uK1, u0, lodK(0.25)).g, textureLod(uK1, u0, lodK(0.8)).g);
      float fl = 0.72 + 0.28 * sin(t * 3.1 + r1 * 40.0);
      if (pr > 0.001) pool += uWiC * exp(-d2 / (2.0 * pr * pr)) * fade * smoothstep(0.12, 0.45, born) * fl; // (the little light it throws on the floor)
      if (d2 > far) continue;
      float g = exp(-d2 / (2.0 * s * s)) + 0.30 * exp(-d2 / (2.0 * s * s * 12.0)) * (1.0 - d2 / far);
      acc += mix(uWiC, vec3(1.0), 0.45 * exp(-d2 / (s * s))) * g * fade * smoothstep(0.12, 0.45, born) * fl;
    }
  }
  return acc;
}
// Live wires: in each cell (uZap.w squares) an anchor (uZc: on what is bright there, else anywhere painted). Quiet for
// a while, then up to three discharges close together: a jagged arc from the anchor to a place a little away for a
// few frames, a small flash on the floor round it, sparks that fly off and die. fl: the floor's brightness here
vec3 zapAt(vec2 q, float t, float fl) {
  vec3 acc = vec3(0.0); float C = uZap.w; ivec2 n = textureSize(uZc, 0);
  vec2 id0 = floor(q / C);
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec2 id = id0 + vec2(float(i), float(j)); ivec2 ii = ivec2(id);
    if (ii.x < 0 || ii.y < 0 || ii.x >= n.x || ii.y >= n.y) continue;
    vec4 cz = texelFetch(uZc, ii, 0); if (cz.b < 0.5) continue;
    vec2 A = (id + cz.rg) * C;
    if (length(q - A) > 4.4) continue;
    float r0 = hash(id * 1.37 + 2.1);
    float W = 2.5 + 3.5 * r0; float wc = t / W + r0; float wn = floor(wc); float ws = fract(wc) * W; // (a window of its own length; seconds into it)
    if (hash(id + wn * 0.71 + 4.4) > 0.08 + 0.62 * uZap.x * (0.6 + 0.4 * cz.a)) continue; // (How often: how many windows have a burst; bright anchors a little more)
    float nk = 1.0 + floor(hash(id * 3.1 + wn * 0.29) * 2.99);                               // (one to three discharges)
    float st = hash(id * 2.3 + wn * 0.37) * max(0.1, W - nk * 0.3 - 0.4);
    float k = floor((ws - st) / 0.3); if (k < 0.0 || k >= nk) continue;
    float e = ws - st - k * 0.3 - 0.05 * hash(id + wn + k * 5.0);                            // (seconds into this one)
    if (e < 0.0 || e > 0.29) continue;
    float sd = wn * 1.3 + k * 3.7;
    float a = hash(id + sd) * 6.2832; float len = 1.3 + 1.9 * hash(id * 1.9 + sd); // (15 Dec 2026, second round: twice as long)
    vec2 B = A + vec2(cos(a), sin(a)) * len; vec2 B2 = A + vec2(cos(a + 2.1), sin(a + 2.1)) * len;
    // where it strikes: the brighter of two places, and inside what was painted
    if (lum(textureLod(uPic, uvAt(B2), log2(max(1.0, 0.25 * uP))).rgb) > lum(textureLod(uPic, uvAt(B), log2(max(1.0, 0.25 * uP))).rgb) + 0.08) B = B2;
    if (texture(uB, uvAt(B)).r < 0.3) B = mix(A, B, 0.4);
    float I = e < 0.13 ? sqrt(1.0 - e / 0.13) * (0.55 + 0.45 * step(0.3, hash(id + floor(t * 40.0) * 0.17))) : 0.0; // (it flickers while it lasts)
    if (I > 0.0) {
      // the arc: seven points between, shaken sideways (anew some thirty times a second), the middle the most
      vec2 ax = B - A; float L = length(ax); vec2 nv = vec2(-ax.y, ax.x) / max(L, 1e-3); float fr = floor(t * 30.0);
      float dmin = 1e3; vec2 prev = A;
      for (int m = 1; m <= 7; m++) {
        float u = float(m) / 7.0;
        vec2 pt = m == 7 ? B : A + ax * u + nv * (hash(id * 1.1 + vec2(float(m) * 3.3, fr * 0.37)) - 0.5) * 0.5 * L * sin(u * 3.1416);
        vec2 pa = q - prev, ba = pt - prev; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
        dmin = min(dmin, length(pa - ba * h)); prev = pt;
      }
      acc += (mix(uZapC, vec3(1.0), 0.7 * exp(-dmin * dmin / 0.0009)) * exp(-dmin * dmin / 0.0028) * 2.2 + uZapC * exp(-dmin / 0.18) * 0.55) * I;
      vec2 M = (A + B) * 0.5; float dm = length(q - M);
      acc += uZapC * exp(-dm * dm / 1.8) * (fl * 1.6 + 0.05) * I;              // (the flash on the floor round it)
    }
    // sparks: thrown off where it struck, slowing, fading
    if (uZap.y > 0.001 && e < 0.28) {
      vec2 P0 = hash(id * 4.7 + sd) > 0.5 ? B : A;
      float ns = 3.0 + 6.0 * min(uZap.y, 1.5);
      for (int s = 0; s < 12; s++) {
        if (float(s) >= ns) break;
        float h1 = hash(id + vec2(sd, float(s) * 1.7)), h2 = hash(id * 1.3 + vec2(float(s) * 2.9, sd));
        vec2 v = vec2(cos(h1 * 6.2832), sin(h1 * 6.2832)) * (1.4 + 2.4 * h2);
        float e1 = e * (1.0 - 1.2 * e); float e0 = max(0.0, e - 0.025) * (1.0 - 1.2 * max(0.0, e - 0.025));
        vec2 s1 = P0 + v * e1; vec2 s0 = P0 + v * e0;
        vec2 pa = q - s0, ba = s1 - s0; float hh = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
        float ds = length(pa - ba * hh);
        acc += mix(vec3(1.0, 0.85, 0.5), uZapC, 0.35) * exp(-ds * ds / 0.0007) * pow(1.0 - e / 0.28, 2.0) * min(uZap.y, 1.5) * 1.6;
      }
    }
  }
  return acc;
}
// Void tendrils: (15 Dec 2026, third round, Glinn: "a lot more smaller tendrils that are more hazy, harder to see ...
// an ambient effect") small tufts all along what glows: in each cell (uVoid.w squares) at most one root (uVc: r, g
// where in it; b how strongly it glows there, 0: none), Amount (uVoidA) and that strength saying whether it holds one.
// Each tuft two to four thin arms of dark smoke that grow out, writhe and pull back, each at its own slow pace; see-
// through, soft-edged, fading to nothing at the tip, a faint vein of the glow's colour inside. Rarely a small dim eye
// opens at a root. out: rgb the colour (premultiplied), a how much it covers
vec4 voidAt(vec2 q, float t) {
  vec3 P = vec3(0.0); float A = 0.0;
  float C = uVoid.w; ivec2 n = textureSize(uVc, 0);
  vec2 id0 = floor(q / C);
  float Lmax = 0.55 + 1.35 * uVoid.x;                                   // (the longest arm, squares: 1.36 at the default Reach, 1.9 at the most)
  float reachC = Lmax * 1.2 + 0.25;                                     // (how far a tuft can show from its root)
  int k = int(ceil((uOnly == 1 ? Lmax * 1.15 : reachC) / C)); float dens = 0.15 + 0.85 * uVoidA;      // (Amount: how many of the cells that may hold one do)
  for (int j = -3; j <= 3; j++) for (int i = -3; i <= 3; i++) {
    if (abs(i) > k || abs(j) > k) continue;
    vec2 id = id0 + vec2(float(i), float(j)); ivec2 ii = ivec2(id);
    if (ii.x < 0 || ii.y < 0 || ii.x >= n.x || ii.y >= n.y) continue;
    vec4 cv = texelFetch(uVc, ii, 0); float wg = cv.b; if (wg < 0.02) continue;
    if (hash(id * 0.731 + 1.93) > dens * (0.45 + 0.55 * wg)) continue;
    vec2 R = (id + cv.rg) * C; vec2 dR = q - R; float dr = length(dR);
    if (dr > reachC) continue;
    float sz = 0.55 + 0.45 * wg;                                        // (where it glows only faintly: smaller, fainter)
    // a faint smudge of smoke at the root, breathing
    A += 0.07 * sz * exp(-dr * dr / 0.05) * (0.75 + 0.25 * sin(t * 0.6 + hash(id) * 6.28)) * (1.0 - A);
    float nt = 2.0 + floor(hash(id * 4.3 + 0.7) * (0.5 + 2.49 * wg));
    for (int m = 0; m < 4; m++) {
      float fm = float(m); if (fm >= nt) break;
      float s = hash(id * 1.7 + fm * 5.3);
      float per = 7.0 + 6.0 * hash(id * 2.9 + fm); float c = t / per + s; float cn = floor(c); float f = fract(c);
      float grow = smoothstep(0.0, 0.38, f) * (1.0 - smoothstep(0.68, 0.98, f)); // (out, writhing, back; a moment gone)
      float L = Lmax * (0.35 + 0.65 * hash(id + cn * 0.53 + fm * 2.1)) * sz * grow;
      if (L < 0.06) continue;
      float a = fm * 6.2832 / nt + (hash(id + cn * 0.37 + fm) - 0.5) * 3.0 / nt + 0.35 * sin(t * 0.17 + s * 6.0);
      vec2 dv = vec2(cos(a), sin(a)); vec2 pv = vec2(-dv.y, dv.x);
      float u = dot(dR, dv) / L; float v = dot(dR, pv);
      if (u < -0.3 || u > 1.15 || abs(v) > 0.5 * L + 0.3) continue;
      float uc = clamp(u, 0.0, 1.0);
      // its middle line: a slow wave that runs out along it, growing toward the tip, and a slow bend
      float w1 = uc * 5.0 - t * 0.55 + s * 6.28; float bend = (hash(id * 3.3 + cn + fm) - 0.5) * 0.9 + 0.3 * sin(t * 0.23 + s * 4.0);
      float off = L * (0.16 * sin(w1) * uc + bend * uc * uc);
      float dOff = 0.16 * (5.0 * cos(w1) * uc + sin(w1)) + 2.0 * bend * uc;
      float dd = (v - off) / sqrt(1.0 + dOff * dOff);
      float hw = (0.045 + 0.055 * L / Lmax) * (1.0 - 0.75 * uc) + 0.01;      // (thin, to a fine tip)
      float x = dd / hw; float x2 = x * x;
      float fade = pow(1.0 - uc, 0.75) * smoothstep(-0.3, 0.0, u) * (1.0 - smoothstep(1.0, 1.1, u)); // (to nothing at the tip)
      // smoky: its body comes and goes along it, a haze round it
      float smoke = 0.55 + 0.45 * vn(vec2(uc * L * 4.0 - t * 0.5, s * 40.0 + fm));
      float body = (exp(-x2 * 1.6) * 0.8 * smoke + exp(-x2 * 0.15) * 0.16) * fade * sz;
      if (body < 0.003) continue;
      vec3 col = vec3(0.02, 0.012, 0.03);
      P = P * (1.0 - body) + col * body; A = A + body * (1.0 - A);
      float vein = exp(-x2 * 9.0) * pow(0.5 + 0.5 * sin(uc * 7.0 - t * 1.4 + s * 6.0), 4.0) * fade * (0.4 + 0.6 * uc);
      P += uVoidC * vein * 0.42 * sz;                                       // (a faint vein of the glow inside, a pulse running out)
    }
    // an eye: rarely, at a root that glows well; small and dim
    if (uVoid.y > 0.001 && wg > 0.3) {
      float E = 14.0; float ec = t / E + hash(id * 5.1 + 1.7); float en = floor(ec); float es = fract(ec) * E;
      if (hash(id + en * 0.91 + 3.3) < 0.1 * uVoid.y + 0.25 * uVoid.y * uVoid.y && es < 4.0) {
        float open = smoothstep(0.0, 0.8, es) * (1.0 - smoothstep(3.2, 4.0, es)) * (1.0 - 0.95 * smoothstep(0.08, 0.0, abs(es - 2.0)));
        vec2 e = dR / 0.14;
        float ex = e.x; float hh = 0.42 * open * (1.0 - ex * ex);
        if (abs(ex) < 1.0 && abs(e.y) < hh + 0.05) {
          float look = 0.45 * sin(es * 1.3 + hash(id + en) * 6.0);
          float di = length(e - vec2(look * 0.4, 0.0));
          vec3 ecol = vec3(0.30, 0.28, 0.18) * (0.6 + 0.4 * (1.0 - abs(e.y) / max(hh, 1e-3)));   // (a dim, sickly white)
          ecol = mix(ecol, uVoidC * 0.55 + 0.04, smoothstep(0.34, 0.26, di));                // (its iris, in the glow's colour)
          ecol = mix(ecol, vec3(0.0), smoothstep(0.1, 0.05, abs(e.x - look * 0.4)) * step(di, 0.3)); // (a slit)
          float ea = smoothstep(0.0, 0.08, hh - abs(e.y)) * 0.7;
          P = P * (1.0 - ea) + ecol * ea; A = A + ea * (1.0 - A);
        }
      }
    }
  }
  return vec4(P, A);
}
void main() {
  vec4 m = texture(uA, vUV);
  float near = textureLod(uA, vUV, log2(max(1.0, 0.9 * uPm))).g; // (lava near here)
  float gs = texture(uB, vUV).r;
  float wv = texture(uC, vUV).r; // (Wet floor: how far under its water line, 0.5 at the line; 0 dry)
  if (m.r + m.g + near + gs + wv < 0.004) discard;
  if (uOnly > 0 && (gs > 0.003 && m.r + m.g + near + wv < 0.004) != (uOnly == 1)) discard;
  if (uLitOnly == 1 && gs <= 0.003 && m.g + near <= 0.003) discard; // (15 Dec 2026: the light pass, only where the lights may be; 16 Dec: Ember glow's too)
  vec4 pic = texture(uPic, vUV);
  vec3 col = pic.rgb; vec2 q = vQ; vec2 px = vUV * uPicSize;
  float cover = 0.0; float dark = 0.0; vec3 add = vec3(0.0);
  vec3 lit = vec3(0.0); // (15 Dec 2026: of add, what is light: for uLitOnly)
  if (m.r > 0.003) { // water: the bed drawn again, moving
    float t = uWater.y;
    float depth = smoothstep(0.5, 1.0, textureLod(uA, vUV, log2(max(1.0, 0.6 * uPm))).r); // (far from the bank)
    vec2 wob;
    if (uWaterDetail == 2) wob = vec2(fbm(q * 2.2 + vec2(t * 0.33, t * 0.26)) - 0.5, fbm(q * 2.2 + vec2(-t * 0.29, t * 0.38) + 7.3) - 0.5);
    else {
      vec2 a = q * 2.2 + vec2(t * 0.33, t * 0.26);
      vec2 b = q * 2.2 + vec2(-t * 0.29, t * 0.38) + 7.3;
      wob = vec2(vn(a), vn(b));
      if (uWaterDetail == 1) wob = mix(wob, vec2(vn(a * 2.03 + 17.1), vn(b * 2.03 + 17.1)), 0.33333);
      wob = (wob - 0.5) * (uWaterDetail == 1 ? 0.84 : 0.63);
    }
    vec2 off = wob * (0.05 + 0.08 * depth) * uP;
    float there = texture(uA, (px + off) / uPicSize).r;
    vec3 bedPic = texture(uPic, (px + off) / uPicSize).rgb;
    vec2 pm = uRect.xy + vUV * uRect.zw;
    for (int i = 0; i < 4; i++) {
      if (i >= uWhN) break;
      vec2 d = pm - uWh[i].xy; float qq = length(d) / max(uWh[i].z, 0.0001);
      if (qq < 1.0) {
        float a1 = -uWh[i].w * pow(1.0 - qq, 1.6) / (qq + 0.25) * 0.25;
        vec2 p1 = uWh[i].xy + vec2(d.x * cos(a1) - d.y * sin(a1), d.x * sin(a1) + d.y * cos(a1));
        vec3 b1 = texture(uPic, (p1 - uRect.xy) / uRect.zw + off / uPicSize).rgb;
        bedPic = mix(bedPic, b1, 1.0 - smoothstep(0.7, 1.0, qq));
      }
    }
    vec3 bed = mix(col, bedPic, there);
    // its colour: the one picked for this water, or the usual teal; the picked one mostly as a hue (a dark colour
    // gives a darker water, but not a black one)
    vec3 C = texture(uD, vUV).rgb;
    C = C.r + C.g + C.b < 0.09 ? vec3(0.34, 0.60, 0.66) : mix(C / max(max3(C), 0.05) * 0.66, C, 0.35);
    vec3 w = bed * mix(mix(vec3(1.0), C, 0.3), C, depth);
    w = mix(w, C * 0.35 * (0.4 + lum(bed)), 0.22 * depth);
    w = mix(bed, w, 1.0 - 0.92 * uWater.x);                                      // (how clear it is)
    float c1 = 1.0 - abs(2.0 * vn(q * 3.0 + wob * 0.9 + vec2(t * 0.21, t * 0.14)) - 1.0);
    float c2 = 1.0 - abs(2.0 * vn(q * 4.1 - wob * 0.7 - vec2(t * 0.16, -t * 0.2) + 11.0) - 1.0);
    w *= 1.0 + pow(c1 * c2, 2.6) * 1.5 * (1.0 - 0.45 * depth);
    if (uWaterDetail != 0) w += vec3(0.07, 0.10, 0.11) * smoothstep(0.52, 0.8, fbm(q * 0.8 + vec2(t * 0.07, -t * 0.05))) * (0.25 + lum(bed));
    float shore = smoothstep(0.2, 0.02, depth) * (0.55 + 0.45 * sin(depth * 46.0 - t * 1.7 + (uWaterDetail == 2 ? fbm(q * 2.6) : vn(q * 2.6)) * 7.0));
    w += vec3(0.16, 0.18, 0.17) * shore * (0.3 + lum(bed));
    col = w; cover = m.r;
  } else if (wv > 0.004) { // (6 Dec 2026) Wet floor: shallow water. The floor is not moved, only darkened
    float d = wv * 1.2 - 0.6 + uWet.x;
    float Dk = uWetMore.x; float Fm = uWetMore.y;
    float al = smoothstep(-0.012 - 0.04 * Fm, 0.045 + 0.11 * Fm, d); // (7 Dec 2026: with a damp film round it the water's edge is softer)
    if (al > 0.002) {
      float t = uWet.y; float R = uWetLook.x; float Tr = uWetLook.y; float Rp = uWetLook.z; float sees = uWetLook.w;
      // (7 Dec 2026) Ripples: a gentle wobble and slow rings bend what it shows; Drops ring it, whatever Ripples is.
      // Both 0: nothing is bent (still, as before)
      vec2 bend = vec2(0.0); float ring = 0.0;
      if (Rp > 0.001) {
        vec2 wob = vec2(fbm(q * 2.2 + vec2(t * 0.33, t * 0.26)) - 0.5, fbm(q * 2.2 + vec2(-t * 0.29, t * 0.38) + 7.3) - 0.5);
        vec3 r1 = rings(q, t, 1.7, 4.6, 1.15, 0.2 + 0.6 * Rp);
        bend += wob * 0.1 * Rp + r1.xy * 0.045 * Rp; ring += r1.z * 0.55 * Rp;
      }
      // (7 Dec 2026) Drop size: the largest ring (0.3 squares as before); bigger ones are fewer and slower. Drop strength:
      // how far they bend and how much they shine
      // (8 Dec 2026, Glinn: "Allow drops and ripples even when rain is not on") the floor's own Drops, whatever the
      // weather: a few spots that drip, and from about a third of the slider rain rings everywhere as well
      if (uRain > 0.001 || uWetDrops > 0.001) {
        float rm = uWetMore.z / 0.3; vec3 r2 = vec3(0.0);
        if (uRain > 0.001) { r2 = rings(q, uT, 0.55 * max(1.0, rm), 1.25 * sqrt(rm), uWetMore.z, min(uRain, 1.0)); if (uRain > 1.0) r2 += rings(q + vec2(17.3, 9.1), uT, 0.55 * max(1.0, rm), 1.25 * sqrt(rm), uWetMore.z, uRain - 1.0); }
        if (uWetDrops > 0.001) r2 += drips(q, uT, 1.25 * sqrt(rm), uWetMore.z, uWetDrops);
        bend += r2.xy * 0.022 * uWetMore.w * (0.5 + 0.5 * rm); ring += r2.z * 0.8 * uWetMore.w;
      }
      vec2 uvB = vUV + bend * uP / uPicSize;
      vec3 fl = Rp > 0.001 || uRain > 0.001 || uWetDrops > 0.001 ? texture(uPic, uvB).rgb : pic.rgb;
      vec3 wide = textureLod(uPic, uvB, log2(max(1.0, 0.5 * uP))).rgb;                    // (the map softened, about half a square)
      // (8 Dec 2026) Wobble: what it mirrors (the map softened, the map's own lights) is read a little aside and its
      // rings light and shade it; the floor seen through the water stays where it is. 0: nothing changes
      vec3 mw = vec3(0.0); vec3 wideM = wide; vec2 uvM = uvB;
      if (uWetWob.x > 0.001) { mw = mirWob(q, uWetWob.y, uWetWob.x); uvM = uvB - mw.xy * uP / uPicSize; wideM = textureLod(uPic, uvM, log2(max(1.0, 0.5 * uP))).rgb; }
      // Transparency: body 1 at the default (55 %), 0 at 100 % (the floor as it is), 2.2 at 0 (the floor hidden);
      // Reflection: rr 1 at the default (40 %), 2.5 at 100 %. At both defaults this is the look of 6 Dec
      float body = clamp((1.0 - Tr) / 0.45, 0.0, 2.2223); float b1 = min(body, 1.0); float b2 = clamp((body - 1.0) / 1.2223, 0.0, 1.0);
      float rr = R / 0.4; float r1 = min(rr, 1.0);
      vec3 hue = vec3(0.76, 0.94, 1.14); vec3 off = vec3(0.012, 0.04, 0.07);           // Map: the sky's blue (as in the picture Glinn approved)
      if (sees > 1.5) { hue = mix(vec3(1.0), uWetCol / max(max3(uWetCol), 0.05), 0.85); off = uWetCol * 0.08; } // Colour
      else if (sees > 0.5) { hue = vec3(0.6, 0.64, 0.7); off = vec3(0.0); }                                // Lights: a dark mirror
      vec3 tint = mix(vec3(1.0), hue, r1 * mix(0.2, 1.0, b1));                         // (the hue the stronger, the more water there is to see)
      vec3 w = fl * mix(1.0, 0.54, b1) * tint + off * r1 * b1;                            // the floor through the water: darker, in its hue
      w = mix(w, wide * 0.26 * tint + off * r1, b2);                                     // less transparent: the floor sinks into the murk
      // what it mirrors, the more the higher Reflection is over its default: Map: the map's own colours softened and a
      // little brighter, the sky in them; Lights: next to black (their streaks are drawn over it); Colour: that colour,
      // as bright as the map is there
      float F = smoothstep(0.4, 1.0, R) * 0.92;
      vec3 sky = sees > 1.5 ? uWetCol * (0.3 + 0.8 * lum(wideM)) : sees > 0.5 ? vec3(0.01, 0.014, 0.02) : wideM * 1.08 + vec3(0.05, 0.065, 0.08);
      sky *= max(0.0, 1.0 + 0.35 * mw.z);
      w = mix(w, sky, F);
      w *= 1.0 - 0.8 * Dk;                                                               // (7 Dec 2026) Dark ground: near black, its detail still there
      // (7 Dec 2026, Glinn: "I'd like to make it so these bright and colorful spots are reflected ... That way the
      // colors are REALLY from the map") the map's own lights stand in the water as light: added, as strong as
      // Reflection, bent by the ripples and the rain, and before the rings so their crests and troughs shade it. With
      // Map and with Lights; not with Colour, which is one colour
      // (plainly added it lay on the floor as flat, milky paint near a strong sign: now it follows the floor's own
      // light and dark, levels off towards its colour, and never covers more than what is left to white)
      if (uGlowK > 0.001 && sees < 1.5) {
        float tx = clamp(lum(fl) / max(lum(wide), 0.02), 0.35, 1.7);
        vec3 gw = texture(uGlow, uvM).rgb * (0.6 * uGlowK * rr) * mix(1.0, tx, 0.65) * max(0.0, 1.0 + 0.35 * mw.z);
        gw = 1.0 - exp(-gw);
        w += gw * (1.0 - clamp(w, 0.0, 1.0));
      }
      float rim = smoothstep(-0.012, 0.008, d) * (1.0 - smoothstep(0.008, 0.05, d));      // a thin pale line where it ends
      w += vec3(0.24, 0.28, 0.31) * rim * (0.3 + 0.6 * lum(fl)) * clamp(0.25 + 0.75 * rr, 0.0, 1.4) * mix(0.3, 1.0, b1) * (1.0 - 0.6 * Dk) * (1.0 - 0.8 * Fm);
      vec2 qm = q - mw.xy;                                                               // (the sky is mirrored too: Wobble bends it as the map)
      float gl = smoothstep(0.58, 0.86, fbm(qm * 0.55 + vec2(t * 0.031, -t * 0.019)));    // the sky's glint, drifting slowly
      gl *= (0.55 + 0.45 * vn(qm * 2.3 + vec2(-t * 0.05, t * 0.04))) * max(0.0, 1.0 + 0.35 * mw.z);
      w += vec3(0.13, 0.16, 0.19) * gl * (0.3 + lum(fl)) * rr * (sees > 0.5 && sees < 1.5 ? 1.0 - F : 1.0) * (1.0 - 0.7 * Dk);
      w *= 1.0 + 0.5 * ring * (0.4 + 0.6 * max(r1, F));                                  // the rings' crests catch the light, their troughs shade
      w += max(ring, 0.0) * vec3(0.05, 0.06, 0.075) * Dk;                                // (on a dark ground a crest catches a little light of its own, or no ring shows)
      col = max(w, 0.0); cover = al;
    }
    // (7 Dec 2026) Damp film: round the standing water, inside what was painted, the ground is darker too
    float fw = Fm * (1.0 - al) * smoothstep(-0.62, -0.08, d);
    if (fw > 0.002) dark = max(dark, fw * mix(0.1, 0.45, Dk));
  }
  // lava: light only, on the floor as it is (it stays sharp)
  float lt = uLavaT;
  float pulse = 0.5 + 0.5 * sin(lt * 0.8 + fbm(q * 0.7) * 9.0);
  if (m.g > 0.003) {
    float e = hot(pic.rgb, uLava.w);
    float bright = smoothstep(0.3, 0.95, max3(pic.rgb));                           // (the brighter the floor, the more it glows)
    float flick = fbm(q * 2.6 + vec2(lt * 0.11, lt * 0.42));
    float crawl = smoothstep(0.25, 0.75, fbm(q * 1.4 + vec2(lt * 0.06, -lt * 0.05))); // (the heat wanders slowly through it)
    float k = pulse * flick * (0.55 + 0.9 * crawl);
    vec3 g1 = pic.rgb * e * (0.12 + 0.85 * k) + vec3(1.0, 0.42, 0.06) * e * e * 0.42 * k;
    g1 += vec3(1.0, 0.58, 0.16) * e * bright * bright * (0.30 + 0.55 * k);        // white-hot where the floor is bright
    vec3 wide = textureLod(uPic, vUV, log2(max(1.0, 0.3 * uP))).rgb; float we = hot(wide, uLava.w);
    g1 += vec3(1.0, 0.40, 0.08) * we * (0.14 + 0.22 * pulse);                     // its light spills from the hot parts
    add += g1 * m.g * uLava.x; lit += g1 * m.g * uLava.x; // (15 Dec 2026: in the dark it stays lit, uLitOnly)
    // heat: a shimmer of light running over it. The floor is not bent (that would draw it again, softer)
    float hz;
    if (uRiseC.z > 0.0) { // (point 14: the heat runs outward from the TV's middle, as it rises toward the eye over it; two
      // samples round the middle, each without its seam where it is used: the bands are not cut anywhere)
      vec2 dr = q - uRiseC.xy; float rq = length(dr) + 1e-4; float rad = rq * 2.3 - lt * 0.9; float wv = sin(rq * 3.1 + lt * 1.3) * 0.45;
      float hA = fbm(vec2(rq * atan(dr.y, dr.x) * 5.0 + wv, rad)); float hB = fbm(vec2(rq * atan(-dr.y, -dr.x) * 5.0 + wv + 17.0, rad));
      hz = mix(hB, hA, smoothstep(-0.3, 0.3, dr.x / rq)) - 0.5;
    } else hz = fbm(vec2(q.x * 5.0 + sin(q.y * 3.1 + lt * 1.3) * 0.45, q.y * 2.3 - lt * 0.9)) - 0.5;
    float hk = uLava.z * m.g * (0.25 + 0.75 * max(e, we));
    add += pic.rgb * max(hz, 0.0) * 0.6 * hk; dark += max(-hz, 0.0) * 0.4 * hk;
  }
  { vec3 sp = vec3(1.0, 0.36, 0.06) * near * (0.10 + 0.12 * pulse) * (1.0 - 0.7 * m.g) * uLava.x; add += sp; } // (not in the dark's light: over a wide Ember area it was an orange wash over all)
  if (near > 0.01 && uLava.y > 0.0) { vec3 em = embers(q, lt, uLava.w) * uLava.y * smoothstep(0.01, 0.12, near); add += em; lit += em; }
  // shimmer, pulse, ripple: light only; which of them from the living map
  float veil = 0.0; // (15 Dec 2026: what lies over the map as a layer of its own: smoke, a tendril, an eye)
  vec3 cm = texture(uC, vUV).rgb;
  vec2 qp = vUV * uRect.zw / uG; // (the picture's own squares, from its corner)
  if (gs > 0.003 && cm.b > cm.g + 0.006) { // (15 Dec 2026) the six new ones: which by green over blue (an edge's softness keeps it)
    float rk = cm.g / max(cm.b, 0.004);
    vec4 wN = vec4(kw(rk, 0.0), kw(rk, 0.1412), kw(rk, 0.2824), kw(rk, 0.4235)) * gs;
    vec2 wE = vec2(kw(rk, 0.5647), kw(rk, 0.7059)) * gs;
    if (wN.x > 0.003 && uNPow.x > 0.0) { // Glow smoke: pale smoke in the glow's colour rises off what glows and drifts with the wind; the glow breathes
      float S = uNPow.x * wN.x; float t = uNTime.x;
      float nr = textureLod(uK1, vUV, lodK(0.45)).r;
      float body, al;
      if (uSmWind > 0.5) {
        // (15 Dec 2026, Glinn's drawing: a plume) the wind carries it: tight to the glow upwind, a tail downwind as long as
        // the wind is strong (uSmLen squares), which breaks into ragged tongues at its end. What a dot gets: the glow
        // under it, a little blurred, and the glow upwind of it along the tail, more blurred and weaker the further
        // (Glinn: "at the maximum ... no smoke at the top left") the stronger the wind, the more the near smoke is pushed
        // off the glow's lee side: its blur no longer reaches upwind, past the glow's own edge
        float sw = smoothstep(0.6, 4.6, uSmLen);
        float near = textureLod(uK1, uvAt(qp - uSmDir * 0.4 * sw), lodK(0.35)).r * 1.3 + textureLod(uK1, uvAt(qp - uSmDir * 0.9 * sw), lodK(0.8)).r * 0.5;
        float iso = textureLod(uK1, vUV, lodK(1.8)).r * 2.0 * (1.0 - smoothstep(0.6, 2.4, uSmLen)); // (a calm wind: the even band as before)
        float tr = 0.0, td = 0.0;
        for (int k = 0; k < 6; k++) {
          float f = (float(k) + 0.6) / 6.0; float d = uSmLen * f; float r = 0.35 + 0.28 * d;
          float v = textureLod(uK1, uvAt(qp - uSmDir * d), lodK(r)).r * (0.6 + 1.7 * r) * (1.0 - 0.3 * f); // (a blurred thin glow is weak: as much smoke further down the tail)
          tr += v; td += v * f;
        }
        float tf = td / max(tr, 0.001); // (how far up the tail this dot's smoke came from: its end is ragged)
        float src = clamp((near + iso + tr * 0.75) * 1.2, 0.0, 1.0);
        vec2 p = qp * 0.55 - uSmOff;
        float warp = pfbm(p + vec2(t * 0.04, 5.0));
        body = pfbm(p + 2.8 * warp) * 0.8 + pfbm(p * 2.0 + 3.0 * warp + vec2(11.0, t * 0.06)) * 0.38;
        al = clamp(smoothstep(0.30 + 0.12 * tf, 0.66 + 0.04 * tf, body) * smoothstep(0.02, 0.30, src) * S * 0.92, 0.0, 0.92);
      } else {
        // (15 Dec 2026, Glinn: "without wind ... outwards to the screen, just like the other smoke effects") no wind: it
        // rises toward the eye, as fx.js smoke() does with the table's eye: seen from above each wave leaves the glow,
        // swells outward on every side, thins and fades; two waves, half a life apart, each with smoke of its own
        float sx = textureLod(uK1, uvAt(qp + vec2(0.7, 0.0)), lodK(1.6)).r - textureLod(uK1, uvAt(qp - vec2(0.7, 0.0)), lodK(1.6)).r;
        float sy = textureLod(uK1, uvAt(qp + vec2(0.0, 0.7)), lodK(1.6)).r - textureLod(uK1, uvAt(qp - vec2(0.0, 0.7)), lodK(1.6)).r;
        vec2 outv = -vec2(sx, sy) / (length(vec2(sx, sy)) + 0.04); // (away from the glow)
        body = 0.0; al = 0.0;
        // (15 Dec 2026, Glinn: "it fades in and out ... almost like a pulsing") three waves a third of a life apart, and
        // each place a step of its own in them (a slow noise of where it is): smoke leaves the glow all the time, no beat
        float pofs = pfbm(qp * 0.35 + vec2(41.0, 17.0)) * 7.0; // (spread wide: no beat left in the sum)
        for (int L = 0; L < 3; L++) {
          float c = t * 0.11 + float(L) / 3.0 + pofs; float ph = fract(c); float gen = floor(c);
          float sw = textureLod(uK1, vUV, lodK(0.5 + 2.6 * ph)).r * (1.6 + 3.2 * ph) + textureLod(uK1, vUV, lodK(0.5)).r * (1.0 - ph);
          sw = clamp(sw * 1.4, 0.0, 1.0);
          vec2 p = qp * 0.55 + vec2(hash(vec2(gen, float(L) + 3.0)), hash(vec2(float(L) + 7.0, gen))) * 400.0 - outv * ph * 1.1;
          float warp = pfbm(p + vec2(t * 0.04, 5.0));
          float b = pfbm(p + 2.8 * warp) * 0.8 + pfbm(p * 2.0 + 3.0 * warp + vec2(11.0, t * 0.06)) * 0.38;
          float fade = smoothstep(0.0, 0.22, ph) * (1.0 - smoothstep(0.5, 1.0, ph)) * (1.0 - 0.3 * ph);
          float a = smoothstep(0.30, 0.66, b) * smoothstep(0.02, 0.30, sw) * fade * 0.8; // (three waves now: about as dense as two were)
          body = max(body, b * fade); al = al + a * (1.0 - al);
        }
        al = clamp(al * S * 0.92, 0.0, 0.92);
      }
      vec3 sc = mix(vec3(0.44, 0.50, 0.45), uSmC, 0.45) * (0.34 + 0.5 * smoothstep(0.45, 0.85, body) + 0.9 * min(nr * 1.5, 1.0));
      add += sc * al; veil = veil + al * (1.0 - veil);
      float br = 0.5 + 0.5 * sin(t * 0.9);
      add += pic.rgb * glowOf(pic.rgb, uNHue.x, uNRange.x) * (0.15 + 0.55 * br) * S + uSmC * nr * (0.05 + 0.12 * br) * S;
    }
    if (wN.y > 0.003 && uNPow.y > 0.0) { // Wisps
      float S = uNPow.y * wN.y; float t = uNTime.y;
      vec3 wpool; vec3 wl = wispsAt(qp, t, uNHue.z, wpool) * 1.25 * S;
      add += wl; lit += wl + pic.rgb * wpool * 0.9 * S + wpool * 0.02 * S;
      add += pic.rgb * glowOf(pic.rgb, uNHue.y, uNRange.y) * (0.12 + 0.10 * sin(t * 1.1 + qp.x * 0.3)) * S;
      add += uWiC * textureLod(uK1, vUV, lodK(0.4)).g * 0.07 * S;
    }
    if (wN.z > 0.003 && uNPow.z > 0.0) { // Firelight: a flickering warm pool round what burns in the picture (15 Dec 2026: Night is gone; the real darkness has it lit, uLitOnly)
      float S = uNPow.z * wN.z; float t = uNTime.z; float Rf = uNHue.w; // (Radius: 1 as it was)
      float w0 = warmOf(pic.rgb, uNRange.z);
      float pool = textureLod(uK1, vUV, lodK(0.5 * Rf)).b * 1.6 + textureLod(uK1, vUV, lodK(1.5 * Rf)).b * 4.5 + textureLod(uK1, vUV, lodK(3.5 * Rf)).b * 9.0 + textureLod(uK1, vUV, lodK(7.0 * Rf)).b * 12.0;
      pool = 1.6 * (1.0 - exp(-pool * 1.5));
      vec3 tint = vec3(1.0, 0.60, 0.27) * 1.5;
      float fl = 0.70 + 0.42 * vn(vec2(t * 7.0, 3.0) + qp * 0.12) * vn(vec2(t * 3.1, 9.0) + qp * 0.06) + 0.10 * sin(t * 23.0 + qp.x * 0.3);
      vec3 fa = (pic.rgb * tint * pool * fl * 1.15 + tint * pool * fl * 0.03 + pic.rgb * w0 * max(fl - 0.7, 0.0) * 1.2) * S;
      add += fa; lit += pic.rgb * w0 * fl * S; // (in the dark: the fire itself; 15 Dec 2026: its pool is the soft light now, softLight, no hard edge)
    }
    if (wN.w > 0.003 && uNPow.w > 0.0) { // Neon flicker: each light stutters now and then on its own, with its halo; sparks while it is out
      float S = uNPow.w * wN.w; float t = uNTime.w;
      float n0 = neonOf(pic.rgb, uNRange.w);
      n0 *= 0.03 + 0.97 * smoothstep(0.06, 0.2, lum(pic.rgb) - lum(textureLod(uPic, vUV, log2(max(1.0, 0.35 * uP))).rgb)); // (15 Dec 2026: a sign stands out; soft light on the floor only a little) // (15 Dec 2026: a sign stands out; soft light on the floor only a little)
      // (15 Dec 2026) which light a dot belongs to, read from the four nearest dots of uK1 as they are (never a blend of
      // two numbers: that was a third light) and how far on each of them is now, blended between them: no blocks, no specks
      ivec2 kn = textureSize(uK1, 0); vec2 kp = vUV * vec2(kn) - 0.5; ivec2 k0 = ivec2(floor(kp)); vec2 kf = fract(kp);
      float o00 = neonOn(texelFetch(uK1, clamp(k0, ivec2(0), kn - 1), 0).a, t), o10 = neonOn(texelFetch(uK1, clamp(k0 + ivec2(1, 0), ivec2(0), kn - 1), 0).a, t);
      float o01 = neonOn(texelFetch(uK1, clamp(k0 + ivec2(0, 1), ivec2(0), kn - 1), 0).a, t), o11 = neonOn(texelFetch(uK1, clamp(k0 + ivec2(1, 1), ivec2(0), kn - 1), 0).a, t);
      float on = mix(mix(o00, o10, kf.x), mix(o01, o11, kf.x), kf.y);
      vec3 halo = textureLod(uK2, vUV, lodK(1.0)).rgb * 0.9 + textureLod(uK2, vUV, lodK(2.2)).rgb * 1.3; // (15 Dec 2026: no small blur: it filled a sign's inside to a blob)
      dark = max(dark, n0 * (1.0 - on) * 0.72 * min(wN.w, 1.0));
      halo = halo / (1.0 + max3(halo));
      halo *= 1.0 - 0.7 * min(1.0, max3(textureLod(uK2, vUV, lodK(0.3)).rgb) * 3.0); // (15 Dec 2026, his alley map: the halo round a sign, not over it: a sign of many tubes was filled to a blob)                                     // (never to white, however much glows)
      vec3 na = pic.rgb * n0 * on * 0.4 * (1.0 - max3(pic.rgb)) * S + halo * (1.0 - pic.rgb) * on * 0.75 * (1.0 - 0.8 * n0) * (0.6 + 0.4 * S); // (15 Dec 2026: the halo as light on the picture, 'screen': what is bright already takes little) // (Strength: the halo grows, never to white) // (15 Dec 2026: the sign itself a little brighter, its halo round it: not over it, which washed it out)
      add += na; lit += na + pic.rgb * n0 * on * 0.6 * S;
      if (on < 0.5) {
        vec2 c = floor(qp * 5.0); float fr = floor(t * 24.0);
        vec2 sp = (c + 0.2 + 0.6 * vec2(hash(c + fr * 0.13), hash(c * 1.7 + fr * 0.29))) / 5.0;
        float ok = step(0.93, hash(c * 0.7 + fr * 0.071 + 1.3));
        add += vec3(1.0, 0.95, 0.8) * ok * smoothstep(0.035, 0.0, length(qp - sp)) * 2.0 * S * step(0.04, lum(halo));
      }
    }
    if (wE.x > 0.003 && uZap.z > 0.0) { vec3 za = zapAt(qp, uZapT, lum(pic.rgb)) * wE.x; add += za; lit += za; }
    if (wE.y > 0.003 && uVoid.z > 0.0) { // Void tendrils: thin dark smoke over the floor (no pool round them: 15 Dec 2026, third round)
      vec4 vt = voidAt(qp, uVoidT);
      float va = vt.a * min(wE.y, 1.0);
      add = add * (1.0 - va) + vt.rgb * min(wE.y, 1.0); veil = veil + va * (1.0 - veil);
    }
  } else if (gs > 0.003) {
    float wP = smoothstep(0.45, 0.55, cm.g); float wR = smoothstep(0.8, 0.9, cm.g);
    vec3 w3 = vec3(1.0 - wP, wP - wR, wR);
    float own = mix(0.5 + 0.5 * sin(uGTime.x * 0.9 + fbm(q * 0.6) * 10.0), fbm(q * 1.3 + vec2(uGTime.x * 0.12, -uGTime.x * 0.09)), 0.35);
    float beat = 0.5 - 0.5 * cos(uGTime.y * 1.2566); beat = beat * beat * (3.0 - 2.0 * beat); // (in and out once in five seconds)
    float d = cm.b * uRipMax + (fbm(q * 1.1) - 0.5) * 0.35;
    float ring = pow(0.5 + 0.5 * cos(6.2832 * (d / 3.0 - uGTime.z / 3.2)), 3.0);              // (rings three squares apart, about a square a second)
    float r = dot(w3, vec3(own, beat, ring)); float pw = dot(w3, uGPow); float rg = dot(w3, uGRange);
    vec3 wide = textureLod(uPic, vUV, log2(max(1.0, 0.22 * uP))).rgb;                         // (its light a little beyond itself)
    // how bright it is around: the floor two thirds of a square away on four sides, the second darkest of them. Around a
    // crystal all four are darker, beside a vein of quartz two; on the rim of a pale floor only one (it does not shine)
    vec2 st = 0.67 * uP / uPicSize; float lv = log2(max(1.0, 0.15 * uP));
    float s1 = lum(textureLod(uPic, vUV + vec2(st.x, 0.0), lv).rgb); float s2 = lum(textureLod(uPic, vUV - vec2(st.x, 0.0), lv).rgb);
    float s3 = lum(textureLod(uPic, vUV + vec2(0.0, st.y), lv).rgb); float s4 = lum(textureLod(uPic, vUV - vec2(0.0, st.y), lv).rgb);
    float around = min(max(min(s1, s2), min(s3, s4)), min(max(s1, s2), max(s3, s4)));
    vec3 ga = (pic.rgb * shine(pic.rgb, around, rg) * (0.15 + 0.95 * r) + wide * shine(wide, around, rg) * (0.07 + 0.42 * r)) * gs * pw;
    add += ga; lit += ga * 1.6; // (15 Dec 2026, Glinn: Shimmer on a dark map showed on his screen, not on the TV: Shimmer, Pulse, Ripple light the dark too)
    // (15 Dec 2026) Shimmer's Glints: a sheen that travels over what shines, a fine sparkle on it, star glints. 0: as before
    if (uGX.x > 0.001 && w3.x > 0.003) {
      float Gl = uGX.x * w3.x * gs * uGPow.x; float ts = uGTime.x;
      float s0 = shine(pic.rgb, around, uGRange.x);
      float sheen = pow(0.5 + 0.5 * sin((qp.x * 0.8 + qp.y) * 1.1 - ts * 0.9 + 2.0 * fbm(qp * 0.35)), 10.0);
      vec3 tn = mix(pic.rgb / max(max3(pic.rgb), 0.05), vec3(1.0), 0.5);
      float micro = pow(vn(qp * 16.0 + vec2(ts * 1.3)) * vn(qp * 12.0 - vec2(ts * 1.1) + 9.0), 2.0);
      vec3 gg = (pic.rgb * s0 * 0.95 * sheen + tn * s0 * micro * 2.2) * Gl + glints(qp, ts) * mix(tn, vec3(1.0), 0.5) * Gl;
      add += gg; lit += gg;
    }
    // (15 Dec 2026) Ripple's Floor light: the light of what glows spills onto the floor round it, running out with the rings
    if (uGX.y > 0.001 && w3.z > 0.003) {
      vec3 Lw = textureLod(uK2, vUV, lodK(0.6)).rgb + textureLod(uK2, vUV, lodK(1.5)).rgb * 1.5 + textureLod(uK2, vUV, lodK(3.2)).rgb * 2.2;
      vec3 fl = Lw * (lum(pic.rgb) * 2.6 + 0.05) * (0.2 + 0.8 * ring) * 1.6 * uGX.y * w3.z * gs * uGPow.z;
      add += fl; lit += fl;
    }
  }
  if (uLitOnly == 1) { lit *= max(smoothstep(0.3, 0.85, textureLod(uB, vUV, log2(max(1.0, 1.2 * uPm))).r), step(0.003, m.g + near)); vec3 lc = max(uLook * lit, 0.0); // (soft toward the painted area's rim: no hard edge in the dark)
    float la = clamp(max3(lc), 0.0, 1.0); o = vec4(min(lc, vec3(la)) * pic.a, la * pic.a); return; }
  float a = max(cover, dark * (1.0 - cover));
  a = a + veil * (1.0 - a);
  // (5 Dec 2026) the look is taken here, not as a CSS filter on the canvas: a filter un-premultiplies the canvas first,
  // which clamps colour to alpha, and the light (colour with next to no alpha) went to nothing under any look
  vec3 rgb = max(uLook * (col * cover + add) + uLookOff * cover, 0.0);
  o = vec4(rgb * pic.a, a * pic.a);
}`;
  // ---- (9 Dec 2026, Glinn: battlemaps very high up, "a map where you jump from roof to roof") Drop: where it is painted
  // (b's green) the ground falls away. One looks down from straight above the middle of the TV (uVP), so it is right
  // from every side of the table: a point d squares down shows at uVP + (p - uVP) / (1 + d / uHc), uHc how high above
  // the roofs one looks from. Each dot follows its line of sight down: the first roof it meets below shows its wall
  // there (storeys, windows, stone, rock, darker and hazier the deeper), none: the ground at the bottom (the map picture
  // itself there, smaller, as a street far below; or darkness, or clouds). Fog drifts on the way down (DFOG). uD = depth /
  // uHc: how much smaller the bottom shows. (9 Dec 2026, Glinn: "remove the gulls") the gulls that circled below the roofs
  // are gone: birds are Life's Circling birds
  // (9 Dec 2026, Glinn: "make the fog more customizable") the fog: up to three layers (uFogL: how far down each is, the
  // deepest first; lo, hi: only those between), the deepest drawn first, each only where the line of sight goes deeper than it; each drifts its own
  // way at the fog's own clock (uFogT: its Drift is a rate of its own, added up, never the time times a rate) and slowly
  // changes as it goes (the third side of the noise picture, uN3). Its colour (uFogC; uFogAuto: from the map's colours, as
  // it was), what of it shines by itself (uFogG, uFogGC; uFogNeon: pink and cyan by turns, over neon streets).
  // T: how much of what lies behind shows through; F: the fog over it; E: of that, what shines (for the night's glow)
  const DFOG = `
uniform float uFog, uFogT, uFogG; uniform vec3 uFogL; uniform int uFogN, uFogAuto, uFogNeon; uniform vec3 uFogC, uFogGC;
uniform mediump sampler3D uN3;
float fn3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return textureLod(uN3, (i + f + 0.5) / 64.0, 0.0).r; }
float ff3(vec3 p) { return (0.5 * fn3(p) + 0.25 * fn3(p * 2.03 + 17.1) + 0.125 * fn3(p * 4.12 + 51.8)) / 0.875; }
void fogOf(vec2 p, float hitT, vec3 avg, float lo, float hi, out float T, out vec3 F, out vec3 E) {
  T = 1.0; F = vec3(0.0); E = vec3(0.0);
  if (uFog < 0.01) return;
  vec3 fc = uFogAuto == 1 ? mix(vec3(0.62, 0.62, 0.66), clamp(avg * 1.8, 0.0, 1.0), 0.35) : uFogC;
  float A = uFog * (uFogN == 1 ? 1.0 : uFogN == 2 ? 0.85 : 0.72);
  for (int k = 0; k < 3; k++) {
    if (k >= uFogN) break;
    float tL = uFogL[k]; if (hitT <= tL || tL <= lo || tL > hi) continue;
    float i = float(k);
    vec2 Fq = (uVP + (p - uVP) * (1.0 + tL * uD)) / uG + uStone;
    float an = i * 2.4; vec2 dr = vec2(cos(an) * 0.9 - sin(an) * 0.35, sin(an) * 0.9 + cos(an) * 0.35) * uFogT * (1.0 + 0.35 * i);
    float nf = ff3(vec3(Fq / 6.5 + dr * 0.08 + i * 7.3, uFogT * 0.015 + i * 11.0)) * 0.72 + ff3(vec3(Fq / 2.4 - dr * 0.12 + i * 3.1, uFogT * 0.03 + i * 5.0)) * 0.28;
    float fa = smoothstep(mix(0.62, 0.3, A), mix(0.9, 0.68, A), nf) * mix(0.45, 0.85, A);
    vec3 gc = uFogNeon == 1 ? mix(vec3(1.0, 0.3, 0.75), vec3(0.3, 0.85, 1.0), smoothstep(0.35, 0.65, fn3(vec3(Fq / 5.0 + 2.0, i * 3.0 + uFogT * 0.01)))) : uFogGC;
    vec3 gw = gc * uFogG * (0.3 + 0.7 * tL) * (0.5 + 0.5 * nf);
    F = F * (1.0 - fa) + (fc + gw) * fa; E = E * (1.0 - fa) + gw * fa; T *= 1.0 - fa;
  }
}`;
  // (10 Dec 2026, Glinn: "The top Textures are blurry") a rise's top is the map picture there, enlarged toward the eye.
  // A drawn map's picture has half the dots a square of what the screen shows (at most 40: oldschool.js, "the base"),
  // and its sharp tiles lie over it as pictures of the page: the ground was sharp and the top was not. Now the tiles
  // under the rises are on the graphics card too (sharpOf: uSh, a layer each; uShL: which layer a tile has, in a window
  // of 8 x 8 tiles from uShO; uShT: the grid's origin in tiles, a tile's squares, how many there are), and a top takes
  // its picture from them; where one is not there (yet), from the picture as before. uS: the place in the picture;
  // sx, sy: how fast it runs across the screen (a tile's seam has no jump in them)
  const PERIODIC = `
uniform vec2 uStone; // whole-tile shift in squares, never applied to the eye or masks
uniform vec2 uRepeat;
vec2 tileUV(vec2 uv) { return mix(uv, fract(uv), uRepeat); }
`;
  const SHARP = `
uniform mediump sampler2DArray uSh; uniform vec4 uShT; uniform ivec2 uShO; uniform int uShL[64];
vec3 picAt(vec2 uS, vec2 sx, vec2 sy) {
  uS = tileUV(uS);
  if (uShT.w > 0.5) {
    vec2 k = uRect.zw / (uG * uShT.z); vec2 tq = (uS * uRect.zw + uRect.xy) / (uG * uShT.z) - uShT.xy;
    ivec2 ti = ivec2(floor(tq)) - uShO;
    if (ti.x >= 0 && ti.y >= 0 && ti.x < 8 && ti.y < 8) {
      int L = uShL[ti.x + ti.y * 8];
      if (L >= 0) {
        vec4 c = textureGrad(uSh, vec3(fract(tq), float(L)), sx * k, sy * k);
        if (c.a > 0.996) return c.rgb;
        return mix(textureGrad(uPic, uS, sx, sy).rgb, c.rgb, c.a); // (a tile with nothing drawn in a part of it)
      }
    }
  }
  return textureGrad(uPic, uS, sx, sy).rgb;
}`;
  const DFS = `#version 300 es
precision highp float;
uniform sampler2D uPic, uB;
uniform vec4 uRect; uniform float uG;
uniform vec2 uVP;        // straight under the eye: the middle of the TV (map units, in the picture unturned)
uniform float uD;        // the depth over the eye's height
uniform float uZ;        // the depth, squares
uniform mediump sampler2DArray uWallT; // (9 Dec 2026) the walls' pictures, a layer for each place (0: the Drop card's; a painted Rise says its place in b's blue)
uniform vec4 uSlot2[8]; uniform int uRise; // (10 Dec 2026) Rise: each place as high as its uSlot2's y (squares); the ground at the foot is the map's own
uniform sampler2D uSlp; uniform int uSlpOn; // (10 Dec 2026) Rise: squares to the nearest rise whose Edge is Slope (r), its place (g)
uniform vec4 uSlot[8]; uniform int uSlotN; // each place: how many squares its picture spans; its Edge (0 a building, 1 a wall, 2 a cliff, 3 the tile alone, 4 a slope); 1 water, 2 lava; 1 when its picture is there
uniform int uBelow;      // 0 the map picture, 1 darkness, 2 clouds, 3 the Ground alone
uniform sampler2D uGround; uniform vec4 uGr; uniform int uHasG; // (9 Dec 2026) the map's Ground: where one repeat starts and how big it is (map units); 0: none
uniform float uT;        // the drop's own clock (seconds)
uniform int uSteps;
uniform mat3 uLook; uniform vec3 uLookOff;
in vec2 vUV; in vec2 vQ; out vec4 o;
${NOISE}
${PERIODIC}
${SHARP}
vec2 uvOf(vec2 p) { return (p - uRect.xy) / uRect.zw; }
// (9 Dec 2026) a cliff's face at al along it (the map's own x or y, squares) and z down: its picture, its layers
// wandering, ledges catching the light, cracks
vec3 cliffFace(float al, float z, float wS, int wk, bool pic, vec3 ec) {
  vec2 wuv = vec2(al, z) / wS; wuv.y += (fbm(vec2(al * 0.3, z * 0.15)) - 0.5) * 0.5;
  vec3 col = pic ? texture(uWallT, vec3(wuv, float(wk))).rgb : mix(vec3(0.4, 0.39, 0.38), ec, 0.5) * (0.82 + 0.3 * fbm(vec2(al * 1.3, z * 0.6)));
  float n1 = fbm(vec2(al * 0.3, z * 0.9));
  col *= 0.72 + 0.5 * n1;
  float led = 1.0 - smoothstep(0.0, 0.07, abs(fract(z * 0.28 + n1 * 0.9) - 0.5));
  col = mix(col, col * 1.45 + 0.04, led * 0.55);
  col *= 1.0 - 0.5 * (1.0 - smoothstep(0.0, 0.05, abs(vn(vec2(al * 1.4, z * 0.35)) - 0.5))) * step(0.42, fbm(vec2(al * 0.5, z * 0.25)));
  return col;
}
// how open the ground is at a point (1: it falls away; 0: a roof). Beyond the picture: open
float openAt(vec2 p) { vec2 u = tileUV(uvOf(p)); if (u.x < 0.0 || u.y < 0.0 || u.x > 1.0 || u.y > 1.0) return 1.0; return textureLod(uB, u, 0.0).g; }
// (10 Dec 2026, Glinn: "the top floats") Rise: how high the ground stands at p (squares): a rise's place's height, and
// a slope's bank round it (its crest as high as the rise, round at its crest and its foot)
float riseH(vec2 p) {
  float h = 0.0;
  if (openAt(p) < 0.5) { int k = int(floor(textureLod(uB, tileUV(uvOf(p)), 0.0).b * 255.0 / 32.0 + 0.5)); if (k < 0 || k >= uSlotN) k = 0; h = uSlot2[k].y; }
  if (uSlpOn == 1) {
    vec2 u = tileUV(uvOf(p)); ivec2 sz = textureSize(uSlp, 0);
    float r = textureLod(uSlp, u, 0.0).r; int k = int(texelFetch(uSlp, clamp(ivec2(floor(u * vec2(sz))), ivec2(0), sz - ivec2(1)), 0).g + 0.5);
    if (k > 0 && k < uSlotN) { float hs = uSlot2[k].y; float bw = clamp(hs * 0.9, 0.8, 6.0); if (r < bw) h = max(h, r <= 0.0 ? hs : hs * (1.0 - smoothstep(0.0, 1.0, r / bw))); }
  }
  return h;
}
// solid at p, t of the way down: a roof. (10 Dec 2026) Rise: t of the way from the highest rise's top down to the ground,
// where the ground stands that high
bool solidAt(vec2 p, float t) {
  if (uRise == 1) { float h = riseH(p); return h > 0.0 && h >= uZ * (1.0 - t); } // (22 Dec 2026: height 0 is no roof: at the end of the way the quick look laid ground over everything)
  return openAt(p) < 0.5;
}
${DFOG}
void main() {
  vec2 p = uRect.xy + vUV * uRect.zw;
  if (uRise == 1) p = uVP + (p - uVP) / (1.0 + uD); // (10 Dec 2026: Rise: from the highest top's plane; the line of sight reaches the ground where this dot is)
  float m0 = textureGrad(uB, tileUV(vUV), dFdx(vUV), dFdy(vUV)).g;
  vec2 uG0 = uvOf(uVP + (p - uVP) * (1.0 + uD)); vec2 gx = dFdx(uG0), gy = dFdy(uG0); // (the ground's picture: how fast it runs, for its sharpness)
  vec2 gq = (uVP + (p - uVP) * (1.0 + uD) + uStone * uG - uGr.xy) / uGr.zw; vec2 qx = dFdx(gq), qy = dFdy(gq); // (the same for the Ground)
  if (m0 < 0.02 && uRise == 0) discard;
  float g = uG;
  // down the line of sight to the first roof
  float hitT = 2.0; float t0 = 0.0;
  for (int i = 1; i <= 64; i++) {
    if (i > uSteps) break;
    float t = float(i) / float(uSteps);
    if (solidAt(uVP + (p - uVP) * (1.0 + t * uD), t)) {
      float a = t0; float b = t;
      for (int j = 0; j < 6; j++) { float m = 0.5 * (a + b); if (solidAt(uVP + (p - uVP) * (1.0 + m * uD), m)) b = m; else a = m; }
      hitT = b; break;
    }
    t0 = t;
  }
  vec2 uS = uvOf(uVP + (p - uVP) * (1.0 + min(hitT, 1.0) * uD)); vec2 sx = dFdx(uS), sy = dFdy(uS); // (10 Dec 2026: a rise's top: the picture there, how fast it runs)
  if (uRise == 1 && hitT > 1.0) discard; // (10 Dec 2026: Rise: the ground is the map's own)
  bool gOnly = uBelow == 3 && uHasG == 1;
  vec3 avg = gOnly ? textureLod(uGround, vec2(0.5), 14.0).rgb : textureLod(uPic, vec2(0.5), 14.0).rgb; // (the whole picture's colour)
  vec3 hz = uBelow == 2 ? mix(vec3(0.78, 0.82, 0.9), avg, 0.15) : uBelow == 1 ? vec3(0.008, 0.008, 0.012) : mix(avg * 0.3, vec3(0.035, 0.035, 0.06), 0.55);
  vec3 col;
  if (hitT <= 1.0 && uRise == 1 && uZ * (1.0 - hitT) >= riseH(uVP + (p - uVP) * (1.0 + hitT * uD)) - 0.06) {
    // (10 Dec 2026, Glinn: "the top floats") a rise's top or a slope's bank: the map picture there, standing up toward
    // the eye; a bank lit as it faces
    vec2 H = uVP + (p - uVP) * (1.0 + hitT * uD);
    col = picAt(uS, sx, sy);
    vec2 e = vec2(0.15 * g, 0.0); vec2 sl = vec2(riseH(H + e) - riseH(H - e), riseH(H + e.yx) - riseH(H - e.yx)) / 0.3;
    col *= 1.0 + 0.35 * clamp(dot(sl, vec2(0.6, 0.8)) / (1.0 + length(sl)), -1.0, 1.0);
  } else if (hitT <= 1.0) {
    // a wall: which way it faces (towards the open), along it and how far down (squares)
    vec2 H = uVP + (p - uVP) * (1.0 + hitT * uD);
    float e = 0.35 * g;
    vec2 n = vec2(openAt(H + vec2(e, 0.0)) - openAt(H - vec2(e, 0.0)), openAt(H + vec2(0.0, e)) - openAt(H - vec2(0.0, e)));
    n = length(n) > 0.001 ? normalize(n) : normalize(p - uVP + vec2(1e-4));
    if (abs(n.x) > 0.92) n = vec2(sign(n.x), 0.0); else if (abs(n.y) > 0.92) n = vec2(0.0, sign(n.y));
    float al = dot(H / g + uStone, vec2(-n.y, n.x)); float z = hitT * uZ;
    vec3 ec = textureLod(uPic, tileUV(uvOf(H - n * 0.45 * g)), 3.0).rgb; // (the roof's own colour at its edge: walls whose picture has not come yet)
    // (9 Dec 2026, Glinn: "use tile textures (floors) as walls/edges too") which place's walls: their picture, laid at
    // the tile's own size along the wall and down it; then their Edge
    float sb = textureLod(uB, tileUV(uvOf(H - n * 0.3 * g)), 0.0).b;
    int wk = int(floor(sb * 255.0 / 32.0 + 0.5)); if (wk < 0 || wk >= uSlotN) wk = 0;
    vec4 ws = uSlot[0]; for (int i = 1; i < 8; i++) if (i == wk) ws = uSlot[i];
    // (10 Dec 2026) how far down its own top: a rise's wall from its top; under Drop a rise's wall going on down into a pit
    // from the ground (Rise's pass draws it above), its courses running on
    float hL = hitT; z = uRise == 1 ? z - (uZ - uSlot2[wk].y) : z + uSlot2[wk].y;
    int wf = int(ws.y + 0.5); int wq = int(ws.z + 0.5); float wS = max(0.25, ws.x);
    vec2 wuv = vec2(al, z) / wS;
    if (wq > 0) wuv = vec2(al / wS, z / (wS * 3.0) - uT * (wq == 1 ? 0.35 : 0.08)); // (water and lava fall: drawn out, moving down)
    col = ws.w > 0.5 ? texture(uWallT, vec3(wuv, float(wk))).rgb : mix(vec3(0.4, 0.39, 0.38), ec, 0.5) * (0.82 + 0.3 * fbm(vec2(al * 1.3, z * 0.6)));
    if (wf == 2 && wq == 0) { // (9 Dec 2026: a cliff laid along the map's x and y, not the wall's own way: no grain where it winds)
      vec2 bw = pow(abs(n) + 1e-3, vec2(4.0)); bw /= bw.x + bw.y;
      col = bw.x * cliffFace(H.y / g + uStone.y, z, wS, wk, ws.w > 0.5, ec) + bw.y * cliffFace(H.x / g + uStone.x, z, wS, wk, ws.w > 0.5, ec);
    }
    if (wq == 1) { // water: white where it breaks, most at the lip
      float fo = fbm(vec2(al * 1.6, z * 0.25 - uT * 1.2));
      col = mix(col, vec3(0.88, 0.93, 0.97), smoothstep(0.55, 0.8, fo) * 0.55 + 0.35 * (1.0 - smoothstep(0.0, 0.5, z)));
    } else if (wq == 2) col *= 1.15; // (lava glows)
    else if (wf == 0) { // a building: a slab at every storey, windows in bays, a few lit
      vec2 cl = vec2(al / 1.5, z / 2.0); vec2 f = fract(cl); vec2 id = floor(cl);
      col *= 1.0 - 0.4 * (1.0 - smoothstep(0.0, 0.05, f.y));
      float win = smoothstep(0.2, 0.24, f.x) * (1.0 - smoothstep(0.76, 0.8, f.x)) * smoothstep(0.3, 0.34, f.y) * (1.0 - smoothstep(0.8, 0.84, f.y)) * step(0.7, z);
      float h = hash(id + 7.3); float lit = step(0.93, h);
      vec3 lc = h > 0.992 ? vec3(0.3, 0.9, 1.0) : h > 0.986 ? vec3(1.0, 0.35, 0.8) : vec3(1.0, 0.76, 0.42);
      vec3 glass = mix(vec3(0.04, 0.05, 0.07), vec3(0.15, 0.19, 0.25), fbm(vec2(al * 0.25, z * 0.08)));
      col = mix(col, mix(glass, lc * 0.95, lit), win);
      col *= 1.0 - 0.35 * win * (1.0 - smoothstep(0.34, 0.42, f.y)); // (the lintel's shade)
    } else if (wf == 1) { // a wall: a string course now and then, arrow slits, damp further down
      float fz = fract(z / 4.0);
      col *= 1.0 + 0.22 * (1.0 - smoothstep(0.0, 0.025, fz)) - 0.3 * smoothstep(0.025, 0.035, fz) * (1.0 - smoothstep(0.035, 0.07, fz));
      vec2 sl = vec2(al / 3.0, z / 4.0); vec2 fs = fract(sl) - vec2(0.5, 0.55);
      float slit = (1.0 - smoothstep(0.03, 0.045, abs(fs.x))) * (1.0 - smoothstep(0.12, 0.15, abs(fs.y))) * step(1.0, z) * step(0.3, hash(floor(sl) + 1.7));
      col = mix(col, vec3(0.02), slit);
      col *= mix(1.0, 0.8, smoothstep(0.3, 1.0, hL));
    }
    col *= 0.76 + 0.24 * dot(n, normalize(vec2(-0.6, -0.8))); // (lit from the top left)
    col += vec3(0.1) * (1.0 - smoothstep(0.0, 0.22, z)); // (the lip)
    if (uRise == 0) {
      col *= mix(1.0, wq == 2 ? 0.7 : uBelow == 2 ? 0.75 : 0.22, pow(hL, 0.75));
      col = mix(col, hz, smoothstep(0.05, 1.0, hL) * (uBelow == 2 ? 0.7 : wq == 2 ? 0.25 : 0.5));
    }
  } else {
    // the bottom
    vec2 G = uVP + (p - uVP) * (1.0 + uD);
    if (uBelow == 0 || uBelow == 3) {
      uG0 = tileUV(uG0);
      vec2 m2 = mod(uG0, 2.0); vec2 um = 1.0 - abs(m2 - 1.0); // (beyond the picture: the picture mirrored; with a Ground: the Ground)
      float out_ = clamp(max(max(-uG0.x, uG0.x - 1.0), max(-uG0.y, uG0.y - 1.0)) * 8.0, 0.0, 1.0);
      vec4 pc = textureGrad(uPic, um, gx, gy);
      if (uHasG == 1) { vec3 gc = textureGrad(uGround, gq, qx, qy).rgb; col = gOnly ? gc : mix(gc, pc.rgb, pc.a * (1.0 - out_)); out_ = 0.0; }
      else col = pc.rgb;
      col *= mix(1.0, 0.45, smoothstep(0.0, 1.2, uD));
      col = mix(col, hz, 0.2 + 0.35 * smoothstep(0.0, 1.5, uD) + 0.4 * out_);
    } else if (uBelow == 1) col = hz;
    else {
      float c1 = fbm((G / g + uStone) / 9.0 + vec2(uT * 0.004, uT * 0.0025)); float c2 = fbm((G / g + uStone) / 3.5 - vec2(uT * 0.006, 0.0));
      col = mix(vec3(0.5, 0.58, 0.72), vec3(0.96, 0.97, 1.0), smoothstep(0.38, 0.72, c1 * 0.7 + c2 * 0.3));
      col = mix(col, hz, 0.25);
    }
  }
  // the fog's layers
  float fT; vec3 fF, fE; fogOf(p, hitT, avg, -1.0, 2.0, fT, fF, fE);
  col = col * fT + fF;
  float a = uRise == 1 ? 1.0 : smoothstep(0.3, 0.6, m0);
  o = vec4(max(uLook * col + uLookOff, 0.0) * a, a);
}`;
  // ---- (9 Dec 2026, Glinn: "The Building facades are boring. The cliffs look flat. Think hard about how to make that
  // better") Drop's walls, the full look (notes/drop-looks-2026-12-09.md). What is solid: the roofs' distance field (uSdf,
  // made in dropField: squares to the nearest roof, below zero inside one; the room the open place has there; the nearest
  // roof's number, each block its own; its place, what its walls are made of) less how far the walls grow out at that
  // depth: a building's cornice and setbacks, a cliff's bulges, ribs, hollows and the hard layers that stand out as
  // ledges. Lit by the sun (its shadows down the street, and those of what stands out of a facade), the sky the street lets
  // in and the sunny wall across; at night the street's lights from below, lit windows and neon. Too heavy for every
  // frame: drawn once into two pictures (DBS, a strip a frame), each frame then adds what moves (DCS)
  const DROP_COMMON = `
uniform sampler2D uPic, uB, uSdf;
uniform vec4 uRect; uniform float uG;
uniform vec2 uVP; uniform float uD, uZ;
uniform mediump sampler2DArray uWallT;
uniform vec4 uSlot[8]; uniform vec4 uSlot2[8]; uniform int uSlotN; // (uSlot2: each place's style: 0 a city's mix, 1 metal and neon, 2 an old town)
// (11 Dec 2026, Glinn's fronts) style 3: pictures of a building's whole front, a layer for each; in its fourth value what
// of it glows at night. uFront: how many squares it spans, its cells across and down (which windows are lit together),
// how many of its own lights are off; uFront2: where its first cell begins (a share of the picture)
uniform mediump sampler2DArray uFrontT; uniform vec4 uFront[6]; uniform vec4 uFront2[6]; uniform int uFrontN;
uniform int uBelow; uniform sampler2D uGround; uniform vec4 uGr; uniform int uHasG;
uniform float uT;
uniform vec3 uSun, uSunC, uSkyC; uniform float uNight; // toward the sun (z: down), the sun's light and the sky's; how much it is night
uniform vec4 uHazeC; uniform vec3 uUp; // (9 Dec 2026) a moving scene's haze (a: 1 when it has one), the light it sends up the walls
uniform float uAtGround; // (9 Dec 2026) 1: the scene is the Ground, at the map's own scale (the sea: fewer whitecaps)
uniform float uShade; // (10 Dec 2026) how strong the shade is where a wall meets the ground (1; 0: none)
uniform int uRise; // (10 Dec 2026) 1: Rise: the floors stand up out of the ground, each place as high as its uSlot2's y (squares); the ground at their foot stays on its squares
in vec2 vUV; in vec2 vQ;
${NOISE}
${PERIODIC}
vec2 uvOf(vec2 p) { return (p - uRect.xy) / uRect.zw; }
vec2 uvQ(vec2 Q) { return (Q * uG - uRect.xy) / uRect.zw; } // (Q: squares on the map)
vec4 fieldAt(vec2 Q) { return textureLod(uSdf, uvQ(Q), 0.0); }
vec2 idAt(vec2 Q) { ivec2 sz = textureSize(uSdf, 0); return texelFetch(uSdf, clamp(ivec2(floor(tileUV(uvQ(Q)) * vec2(sz))), ivec2(0), sz - ivec2(1)), 0).ba; }
int slotK(float v) { int k = int(v + 0.5); return k < 0 || k >= uSlotN ? 0 : k; }
// (10 Dec 2026) Rise: a place whose Edge is Slope (a bank of its own ground, all round it), and how wide its bank is
bool slopeK(int k) { return uRise == 1 && int(uSlot[k].y + 0.5) == 4; }
float bankW(float h) { return clamp(h * 0.9, 0.8, 6.0); }
float bankY(float u) { return 1.0 - smoothstep(0.0, 1.0, u); } // (how high a bank is u of the way down it: round at its crest and its foot)
vec3 hazeOf(vec3 avg) { if (uHazeC.a > 0.5) return uHazeC.rgb; return uBelow == 2 ? mix(vec3(0.78, 0.82, 0.9), avg, 0.15) : uBelow == 1 ? vec3(0.008, 0.008, 0.012) : mix(avg * 0.3, vec3(0.035, 0.035, 0.06), 0.55); }
`;
  // Picture 0: the wall's colour (where water or lava falls and at the bottom: the light there, half) and how far down
  // (high byte); 1: how far down (low byte), what it is (0 a wall, ½ water or lava falling, 1 the bottom), how much glows
  const DBS = `#version 300 es
precision highp float;
${DROP_COMMON}
uniform int uSteps;
// (uOne: 1. The loops' ends come from the program's inputs, so the graphics card's builder keeps them loops: spelled out
// each look at the walls' shape a copy of it, the build took more than ten seconds)
uniform int uOne;
uniform mediump sampler3D uN3; // (noise, 64 a side, repeating: one look-up where it took eight sums)
uniform sampler2D uSlp; uniform int uSlpOn; // (10 Dec 2026) Rise: squares to the nearest rise whose Edge is Slope (r), its place (g)
// One target avoids a second shader build on the first MRT draw on Windows.
// Keep both former RGBA8 values per pixel, one in each byte of each channel.
layout(location = 0) out highp uvec4 baked;
void storeBake(vec4 color, vec4 detail) {
  highp uvec4 hi = uvec4(roundEven(clamp(color, 0.0, 1.0) * 255.0));
  highp uvec4 lo = uvec4(roundEven(clamp(detail, 0.0, 1.0) * 255.0));
  baked = (hi << 8u) | lo;
}
vec2 slopeAt(vec2 Q) {
  if (uSlpOn == 0) return vec2(99.0, 0.0);
  ivec2 sz = textureSize(uSlp, 0);
  return vec2(textureLod(uSlp, uvQ(Q), 0.0).r, texelFetch(uSlp, clamp(ivec2(floor(tileUV(uvQ(Q)) * vec2(sz))), ivec2(0), sz - ivec2(1)), 0).g);
}
// (10 Dec 2026) Rise: how high a slope's bank stands at Q (squares; 0 off it)
float bankAt(vec2 Q) { vec2 sp = slopeAt(Q); if (sp.y < 0.5) return 0.0; float hs = uSlot2[slotK(sp.y)].y; float bw = bankW(hs); return sp.x <= 0.0 ? hs : sp.x < bw ? hs * bankY(sp.x / bw) : 0.0; }
float vn3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return textureLod(uN3, (i + f + 0.5) / 64.0, 0.0).r; }
float fbm3(vec3 p) { return (0.5 * vn3(p) + 0.25 * vn3(p * 2.03 + 17.1) + 0.125 * vn3(p * 4.1209 + 51.813)) / 0.875; }
float tvn(vec2 p) { return vn3(vec3(p, 7.0)); }
float tfbm(vec2 p) { return (0.5 * tvn(p) + 0.25 * tvn(p * 2.03 + 17.1) + 0.125 * tvn(p * 4.1209 + 51.813) + 0.0625 * tvn(p * 8.3654 + 122.28)) / 0.9375; }
const vec3 SHC[4] = vec3[4](vec3(0.22, 0.38, 0.26), vec3(0.2, 0.3, 0.45), vec3(0.42, 0.28, 0.18), vec3(0.5, 0.2, 0.17));
float hb(float b, float k) { return hash(vec2(b * 1.731 + k * 3.7, k * 17.3 + b * 0.113 + 0.5)); }
// a building: a cornice under the roof's edge; on some blocks the lower storeys stand out wider (setbacks)
float growB(float zs, float lab) {
  float g = 0.17 * smoothstep(0.12, 0.2, zs) * (1.0 - smoothstep(0.36, 0.44, zs));
  float h = hb(lab, 1.3);
  if (h > 0.55) {
    float s1 = 4.0 + floor(h * 7.0); g += 0.8 * smoothstep(s1 - 0.08, s1 + 0.08, zs);
    if (h > 0.75) { float s2 = s1 + 6.0 + floor(hb(lab, 2.7) * 8.0); g += 0.6 * smoothstep(s2 - 0.08, s2 + 0.08, zs); }
  }
  return g;
}
// a cliff: bulges and hollows (overhangs), ribs and gullies running down, hard layers that stand out as ledges here and
// there; fn: the fine grain too (for the light, not the shape)
float growC(vec2 q, float zs, float fn) {
  float amp = smoothstep(0.0, 1.0, zs);
  float big = (fbm3(vec3(q * 0.3, zs * 0.09)) - 0.5) * 3.0;
  float rib = (fbm3(vec3(q * 0.85, zs * 0.11) + 5.0) - 0.5) * 1.4;
  float lz = zs * 0.24 + big * 0.3; float f = fract(lz);
  float hard = smoothstep(0.45, 0.75, vn3(vec3(q * 0.22, floor(lz) * 1.7)));
  float lay = 0.5 * hard * smoothstep(0.0, 0.06, f) * (1.0 - smoothstep(0.3, 0.9, f));
  float g = big + rib + lay;
  if (fn > 0.5) g += (vn3(vec3(q * 4.0, zs * 1.4)) - 0.5) * 0.22 + (vn3(vec3(q * 11.0, zs * 5.0)) - 0.5) * 0.06;
  return amp * g;
}
// (10 Dec 2026) a rise's cliff: its foot on its outline, leaning back toward its top (more here, less there along it,
// so it runs in ribs), steep near the top, a slope of scree at its foot. Nothing overhangs (an overhang threw a black band
// under the top's edge); fn: the fine grain too, for the light
float growR(vec2 q, float zs, float h, float fn) {
  float u = clamp(1.0 - zs / max(h, 0.5), 0.0, 1.0);
  float L = min(0.6, 0.15 * h) * (0.45 + 1.1 * fbm3(vec3(q * 0.7, 3.0)));
  float g = -L * u * (2.0 - u);
  if (fn > 0.5) g += u * ((vn3(vec3(q * 4.0, zs * 1.4)) - 0.5) * 0.22 + (vn3(vec3(q * 11.0, zs * 5.0)) - 0.5) * 0.06);
  return g;
}
// (9 Dec 2026, Glinn: "the cliff edges are extremely grainy") a cliff's stone at al along it and z down: its picture, the
// bands, lichen, damp streaks, cracks. al is the map's own x or y (see the cliff below), so it runs on where the wall turns;
// gA, gB: how fast al and z run from dot to dot
vec3 cliffAlb(float al, float z, vec2 gA, vec2 gB, vec4 ws, int wk, vec3 ec, float idx) {
  float gm = max(length(gA), length(gB)); if (gm > 6.0) { gA *= 6.0 / gm; gB *= 6.0 / gm; }
  float wS = max(0.25, ws.x);
  vec2 wuv = vec2(al, z) / wS; wuv.y += (tfbm(vec2(al * 0.3, z * 0.15)) - 0.5) * 0.5;
  vec3 alb = ws.w > 0.5 ? textureGrad(uWallT, vec3(wuv, float(wk)), gA / wS, gB / wS).rgb : mix(vec3(0.4, 0.39, 0.38), ec, 0.5);
  float band = tvn(vec2(z * 0.45 + tfbm(vec2(al * 0.1, z * 0.05)) * 2.0, 3.0 + mod(idx, 97.0)));
  alb *= mix(vec3(1.08, 1.0, 0.9), vec3(0.88, 0.93, 1.02), band);
  alb = mix(alb, vec3(0.74, 0.74, 0.62), smoothstep(0.66, 0.8, tfbm(vec2(al * 2.2, z * 2.2) + 5.0)) * 0.35);
  alb *= 1.0 - 0.32 * smoothstep(0.5, 0.75, tfbm(vec2(al * 1.4, z * 0.1) + 11.0)) * smoothstep(1.0, 4.0, z);
  alb *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.05, abs(tvn(vec2(al * 1.4, z * 0.35)) - 0.5))) * step(0.42, tfbm(vec2(al * 0.5, z * 0.25)));
  float detail = 1.0 - smoothstep(0.055, 0.22, gm);
  float vein = tvn(vec2(al * 2.8, z * 7.0 + band * 3.0));
  alb *= 1.0 + detail * (vein - 0.5) * 0.26;
  return alb;
}
// (10 Dec 2026, Glinn: "the top floats") Rise: what is solid (below zero, squares), z down from the highest top (uZ above
// the ground): a rise from its own top down to the ground, its walls grown out as their look says; a slope's bank a ramp
// round it (half the height over it: less than the distance). A rise of another height touching it: small steps over it
float FzR(vec2 Q, float z, float fn) {
  float y = uZ - z; float d = 60.0;
  if (uSlpOn == 1) { vec2 sp = slopeAt(Q); if (sp.y > 0.5) { float hs = uSlot2[slotK(sp.y)].y; float bw = bankW(hs); d = sp.x >= bw ? max(sp.x - bw, y - hs) : (y - (sp.x <= 0.0 ? hs : hs * bankY(sp.x / bw))) * 0.5; } }
  vec4 f = fieldAt(Q);
  if (f.r > 4.0) return min(d, f.r - 3.0);
  vec2 id = idAt(Q); int k = slotK(id.y);
  if (slopeK(k)) return f.r <= 0.0 ? d : min(d, f.r);
  float h = uSlot2[k].y;
  if (y > h) return min(d, f.r > 0.0 ? f.r : min(y - h, 0.5));
  // (its foot on its outline, on its squares: a building only its cornice, a cliff leaning back)
  float g = 0.0; vec4 sl = uSlot[k];
  if (sl.z < 0.5) { int wf = int(sl.y + 0.5); float zs = h - y; if (wf == 0) g = min(growB(zs, id.x), 0.17); else if (wf == 2) g = growR(Q + uStone, zs, h, fn); }
  if (g > 0.0) g = min(g, max(f.g - 0.6, 0.0) * 0.6);
  return min(d, f.r - g);
}
// what is solid: below zero (squares; Q on the map, z down from the roofs). Out only as far as the room there lets (a
// lane stays open); water and lava, a castle wall and a plain tile go straight down
float Fz(vec2 Q, float z, float fn) {
  if (uRise == 1) return FzR(Q, z, fn);
  vec4 f = fieldAt(Q);
  if (f.r > 4.0) return f.r - 3.0; // (far from every wall: nothing grows out that far)
  vec2 id = idAt(Q); vec4 sl = uSlot[slotK(id.y)];
  float g = 0.0;
  if (sl.z < 0.5) { int wf = int(sl.y + 0.5); float zs = max(z, 0.0); if (wf == 0) g = growB(zs, id.x); else if (wf == 2) g = growC(Q + uStone, zs, fn); }
  if (g > 0.0) g = min(g, max(f.g - 0.6, 0.0) * 0.6);
  return f.r - g;
}
// (10 Dec 2026) Rise: the ground at Q, y0 high (squares): 1 in the sun, 0 in a rise's shadow. Toward the sun, as high as
// the light is there: a rise (or a slope's bank) standing higher throws its shadow here; soft where the light passes close
float riseSun(vec2 Q, float y0, vec3 L) {
  float lh = length(L.xy); if (lh < 1e-3 || L.z >= 0.0) return 1.0;
  vec2 dir = L.xy / lh; float tn = max(-L.z, 0.05) / lh;
  float s = 0.06; float res = 1.0;
  for (int i = 0; i < 64 * uOne; i++) {
    float y = y0 + s * tn; if (y > uZ) break;
    vec2 X = Q + dir * s; vec4 f = fieldAt(X);
    if (f.r < 7.0) {
      int k = slotK(idAt(X).y); float h = uSlot2[k].y;
      float hh = f.r <= 0.0 ? h : 0.0;
      vec2 sp = slopeAt(X); float st = 1.0;
      if (sp.y > 0.5 && sp.x > 0.0) { float hs = uSlot2[slotK(sp.y)].y; float bw = bankW(hs); if (sp.x < bw) { hh = max(hh, hs * bankY(sp.x / bw)); st = 0.25; } }
      if (hh > y) return 0.0;
      if (hh > 0.0) res = min(res, 5.0 * (y - hh) / s);
      if (f.r > 0.0 && h > y && !slopeK(k)) res = min(res, 3.0 * f.r / s);
      s += clamp(abs(f.r) * 0.7, 0.08, st);
    } else s += 1.0;
  }
  return smoothstep(0.0, 1.0, res);
}
// a building's look: storey height, bay width, kind (0 windows in the wall, 1 bands of windows, 2 glass, 3 an old town's
// with shutters), how many windows are lit
vec4 styleOf(float bs, int sty) {
  float r = hb(bs, 2.9);
  float k = sty == 3 ? 0.0 : sty == 1 ? (r < 0.8 ? 0.0 : 1.0) : sty == 2 ? (r < 0.6 ? 3.0 : 0.0) : (r < 0.3 ? 0.0 : r < 0.55 ? 1.0 : r < 0.8 ? 2.0 : 3.0);
  float sH = k == 3.0 ? 2.4 : 1.9 + 0.5 * hb(bs, 4.1);
  float bW = k == 2.0 ? 1.1 : k == 3.0 ? 1.8 : 1.35 + 0.7 * hb(bs, 5.3);
  return vec4(sH, bW, k, mix(0.05, 0.55, uNight));
}
// a facade at (along, down) in squares: its shape (how far each part stands out of the wall, in squares; facG), then
// its colours and what glows (facC). The shape is looked at again for the light (a step along, a step down, toward the sun)
struct Fa { float h, top, fsl, win, frame, shut, sill, slab, rail, ac, fe, sgc, sgn, pipe, hw, bh, dx; vec2 f, id; vec3 sc; vec4 wr; };
Fa facG(vec2 c, vec4 st, float bs, int sty) {
  Fa a; a.top = 0.0; a.fsl = 0.0; a.win = 0.0; a.frame = 0.0; a.shut = 0.0; a.sill = 0.0; a.slab = 0.0; a.rail = 0.0; a.ac = 0.0; a.fe = 0.0; a.sgc = 0.0; a.sgn = 0.0; a.pipe = 0.0; a.hw = 0.0; a.dx = 0.0;
  a.f = vec2(0.0); a.id = vec2(0.0); a.sc = vec3(0.0); a.wr = vec4(0.0);
  float sH = st.x, bW = st.y; int ty = int(st.z + 0.5);
  float zs = c.y;
  a.bh = hb(bs, 7.7);
  a.h = 0.17 * smoothstep(0.12, 0.2, zs) * (1.0 - smoothstep(0.36, 0.44, zs)); // (the cornice)
  if (zs < 0.5) {
    a.top = 1.0;
    if (ty == 3 || sty == 0) a.h += 0.05 * step(0.5, fract(c.x * 3.0)) * step(0.44, zs) * (1.0 - step(0.5, zs)); // (dentils)
    return a;
  }
  if (sty == 3) return a; // (11 Dec 2026: a front's picture: its windows and balconies are painted, the wall is flat)
  vec2 cc = vec2(c.x / bW, (zs - 0.5) / sH); vec2 f = fract(cc); vec2 id = floor(cc); a.f = f; a.id = id;
  float hw = hash(id + bs * 13.1); a.hw = hw;
  if (ty != 2) { a.fsl = 1.0 - smoothstep(0.05, 0.08, f.y); a.h += 0.05 * a.fsl; } // (the floor's slab)
  a.pipe = 1.0 - step(0.035, abs(fract(cc.x / 3.0 + a.bh) - 0.5) * 3.0 * bW);
  vec4 wr = ty == 0 ? vec4(0.24, 0.3, 0.76, 0.76) : ty == 1 ? vec4(-1.0, 0.3, 2.0, 0.72) : ty == 2 ? vec4(-1.0, 0.22, 2.0, 2.0) : vec4(0.32, 0.24, 0.68, 0.82);
  a.wr = wr;
  vec2 ps = vec2(f.x * bW, f.y * sH);
  float dW = min(min(f.x - wr.x, wr.z - f.x) * bW, min(f.y - wr.y, wr.w - f.y) * sH);
  if (ty == 3) { float r = (wr.z - wr.x) * 0.5 * bW; vec2 ac = vec2((wr.x + wr.z) * 0.5 * bW, wr.y * sH + r); if (ps.y < ac.y) dW = min(r - length(ps - ac), min(f.x - wr.x, wr.z - f.x) * bW); }
  if (ty == 1) dW = min(dW, abs(fract(f.x * 2.0) - 0.5) * bW * 0.5 - 0.035 + 0.25 * bW);
  if (ty == 2) dW = min(min(dW, abs(f.x - 0.5) * bW - 0.02), min(f.x, 1.0 - f.x) * bW - 0.025);
  a.win = step(0.0, dW);
  a.frame = a.win * (1.0 - step(0.045, dW));
  a.h += -0.12 * a.win * step(0.045, dW) + 0.03 * a.frame;
  if (ty == 3) { // (an old town's shutters beside the window, some closed)
    float sx = step(wr.x - 0.16, f.x) * step(f.x, wr.x) + step(wr.z, f.x) * step(f.x, wr.z + 0.16);
    float sy = step(wr.y + 0.1, f.y) * step(f.y, wr.w);
    a.shut = max(sx * sy, step(0.78, hw) * a.win * step(wr.y + 0.1, f.y));
    a.h += 0.03 * a.shut;
  }
  if (ty == 0 || ty == 3) { a.sill = step(wr.x - 0.05, f.x) * step(f.x, wr.z + 0.05) * step(wr.w, f.y) * step(f.y, wr.w + 0.035 / sH * 2.0); a.h += 0.08 * a.sill; }
  // balconies, air conditioners, fire escapes, neon (some buildings)
  float balc = (sty == 1 ? step(0.35, a.bh) : step(0.62, a.bh)) * step(0.5, mod(id.x + id.y, 2.0) + (sty == 1 ? 1.0 : 0.0)) * step(1.0, id.y) * step(float(ty), 1.0);
  a.slab = balc * step(0.05, f.x) * step(f.x, 0.95) * step(0.86, f.y) * step(f.y, 0.93);
  a.rail = balc * step(0.05, f.x) * step(f.x, 0.95) * step(0.62, f.y) * step(f.y, 0.86) * max(step(0.75, fract(f.x * bW * 7.0)), step(f.y, 0.65));
  a.ac = (1.0 - balc) * step(ty == 0 ? 0.55 : 2.0, fract(hw * 5.3)) * step(0.34, f.x) * step(f.x, 0.62) * step(0.8, f.y) * step(f.y, 0.95) * step(1.0, id.y) * (sty == 1 || a.bh > 0.3 ? 1.0 : 0.0);
  float pair = mod(id.x + floor(a.bh * 9.0), 5.0);
  if (sty == 1 && a.bh > 0.25 && pair < 2.0 && id.y >= 1.0) {
    float u = (pair + f.x) * 0.5; float v = fract(f.y - 0.9);
    float plat = step(0.88, f.y) * step(f.y, 0.93);
    float st2 = abs(u - (mod(id.y, 2.0) < 0.5 ? 0.12 + 0.76 * v : 0.88 - 0.76 * v)) * 2.0 * bW < 0.12 ? 1.0 : 0.0;
    float rl = step(0.68, f.y) * step(f.y, 0.88) * max(step(0.82, fract(u * bW * 2.0 * 5.0)), step(f.y, 0.71));
    a.fe = max(max(plat, st2 * step(0.08, v) * step(v, 0.95)), rl);
  }
  if (sty == 1 && mod(id.x + floor(bs * 7.0) * 3.0, 7.0) == 3.0 && id.y >= 1.0 && id.y <= 4.0) {
    float hs = hash(vec2(id.x, bs * 50.0) + 4.4);
    a.sc = hs < 0.3 ? vec3(1.0, 0.25, 0.7) : hs < 0.55 ? vec3(0.25, 0.9, 1.0) : hs < 0.8 ? vec3(1.0, 0.65, 0.2) : vec3(0.5, 1.0, 0.4);
    a.dx = abs(f.x - 0.5) * bW; a.sgc = 1.0;
    a.sgn = step(a.dx, 0.22) * step(id.y + f.y, 4.6) * step(1.25, id.y + f.y);
  }
  a.h += 0.32 * max(a.slab, a.rail) + 0.28 * a.ac + 0.55 * a.fe + 0.5 * a.sgn + 0.08 * a.pipe;
  return a;
}
void facC(Fa g, vec2 c, vec4 st, float bs, int sty, inout vec3 alb, inout vec3 emi) {
  float sH = st.x, bW = st.y; int ty = int(st.z + 0.5);
  float zs = c.y; vec2 f = g.f; vec2 id = g.id; float hw = g.hw; vec4 wr = g.wr;
  if (g.top > 0.5) { alb *= 1.15 - 0.3 * smoothstep(0.38, 0.5, zs); return; }
  if (sty == 3) return;
  alb *= 1.0 + 0.1 * g.fsl;
  if (g.sgc > 0.5) emi += g.sc * 0.22 * exp(-max(g.dx - 0.22, 0.0) * 3.5) * step(1.0, id.y + f.y) * step(id.y + f.y, 4.9) * (1.0 - g.sgn);
  if (g.win > 0.5 && g.frame < 0.5 && g.shut < 0.5) {
    float refl = tfbm(vec2(c.x * 0.12 + g.bh * 7.0, zs * 0.045 + f.x * 0.2));
    vec3 glass = mix(vec3(0.05, 0.06, 0.07), vec3(0.5, 0.58, 0.68), refl * (1.0 - 0.45 * fract(f.y)) * (ty == 2 ? 1.2 : 1.0) * (1.0 - 0.6 * uNight));
    if (ty == 2) glass = mix(glass, vec3(0.16, 0.3, 0.34), 0.35);
    float cur = step(0.5, hw) * step(f.y, wr.y + (min(wr.w, 1.0) - wr.y) * (0.25 + 0.55 * fract(hw * 7.0)));
    glass = mix(glass, mix(vec3(0.66, 0.6, 0.5), vec3(0.5, 0.52, 0.56), fract(hw * 13.0)) * 0.6, cur * 0.8);
    float lit = step(1.0 - st.w, fract(hw * 31.7)) * step(1.0, id.y + (sty == 1 ? 1.0 : 0.0));
    vec3 lc = fract(hw * 57.0) > 0.85 ? vec3(0.45, 0.7, 1.0) : vec3(1.0, 0.7, 0.38);
    if (sty == 1 && fract(hw * 91.0) > 0.88) lc = fract(hw * 17.0) > 0.5 ? vec3(1.0, 0.3, 0.75) : vec3(0.3, 0.95, 1.0);
    alb = glass;
    emi += lc * lit * (0.55 + 0.3 * cur + 0.25 * (1.0 - (f.y - wr.y) / max(wr.w - wr.y, 0.1))) * mix(0.6, 0.85, uNight);
  }
  if (g.frame > 0.5) alb = ty == 3 ? vec3(0.82, 0.8, 0.74) : ty == 2 ? vec3(0.22, 0.24, 0.26) : alb * 0.55 + 0.04;
  if (g.shut > 0.5) alb = SHC[int(min(g.bh * 4.0, 3.0))] * (0.85 + 0.25 * step(0.5, fract(f.y * sH * 9.0)));
  if (g.sill > 0.5) alb = alb * 1.25 + 0.05;
  if (ty == 2 && g.win < 0.5 && g.frame < 0.5) alb = mix(alb, vec3(0.18, 0.2, 0.23), 0.5); // (the glass tower's spandrels)
  if (g.slab > 0.5) alb = vec3(0.62, 0.6, 0.57) * (alb * 0.5 + 0.5);
  if (g.rail > 0.5 || g.fe > 0.5) alb = vec3(0.09, 0.085, 0.08);
  if (g.ac > 0.5) alb = vec3(0.68, 0.69, 0.68) * (0.8 + 0.2 * step(0.5, fract(f.x * bW * 14.0)));
  if (g.pipe > 0.5 && g.win < 0.5) alb *= 0.55;
  if (g.sgn > 0.5) { float letter = step(0.35, hash(floor(vec2(f.x * bW * 4.0, (id.y + f.y) * 6.0)) + bs * 50.0)); alb = vec3(0.05); emi += g.sc * (step(0.17, abs(f.x - 0.5) * bW) > 0.5 ? 1.3 : 0.35 + 0.9 * letter) * mix(0.6, 1.0, uNight); }
  if (ty != 2) { float st3 = (1.0 - smoothstep(0.0, 0.5, abs(f.x - 0.5) / max((wr.z - wr.x) * 0.5, 0.2))) * step(wr.w, f.y) * smoothstep(0.35, 0.75, tfbm(vec2(c.x * 5.0, zs * 0.5))); alb *= 1.0 - 0.3 * st3 * (1.0 - g.win); } // (dirt run down from the sills)
  alb *= 0.86 + 0.14 * tfbm(vec2(c.x * 2.2, zs * 0.1) + g.bh * 9.0);
}
void main() {
  vec2 p = uRect.xy + vUV * uRect.zw;
  if (uRise == 1) p = uVP + (p - uVP) / (1.0 + uD); // (10 Dec 2026: Rise: from the highest top's plane; the line of sight reaches the ground where this dot is)
  float m0 = textureGrad(uB, tileUV(vUV), dFdx(vUV), dFdy(vUV)).g;
  vec2 P2 = p / uG; vec2 vp = uVP / uG; vec2 dir = (P2 - vp) * uD; float rd = length(dir);
  // (10 Dec 2026) one walk, one look at the walls' shape a turn. Every place in this program the shape was looked at
  // from was a copy of all of it for the graphics card's builder: six copies, and the first drawing after an update
  // held the card for half a minute. Now in turn (ph): down the line of sight to the first wall (0: in steps as long as
  // the walls are far; 1: should they run out, a last look at the bottom; 2: halved seven times down to it), then what
  // was met; a wall's slope (3: six looks round it), the room before it (4), toward the sun (5: 1 lit, 0 in shadow, soft
  // at its edge), how much sky the wall sees (6: the street's width there)
  vec3 L = uSun; vec2 Gp = P2 + dir; float Zb = uZ;
  float hitT = 2.0; float hT = 1.0; vec2 H = Gp; float z = uZ;
  bool surf = false; vec4 fS = vec4(9.0); int kS = 0; bool wall = false;
  vec3 N = vec3(0.0, 0.0, -1.0); vec2 nh0 = vec2(1.0, 0.0);
  float fA = 0.0; float svL = 1.0; float skW = 30.0;
  if (m0 >= 0.3 || uRise == 1) { // (10 Dec 2026: 0.3, where the walls begin to show: below it the roof's shade)
    float t = 0.0; float tp = 0.0; float a = 0.0; float b = 0.0; int ph = 0; int nb = 0;
    vec3 gN = vec3(0.0); vec3 sP = vec3(0.0); vec3 aP = vec3(0.0); float ss = 0.15; float sres = 1.0; float sks = 0.3;
    for (int i = 0; i < uSteps + 80 * uOne; i++) {
      float tq = ph == 0 ? t : ph == 1 ? 1.0 : 0.5 * (a + b);
      vec3 o = nb == 0 ? vec3(1.0, 0.0, 0.0) : nb == 1 ? vec3(-1.0, 0.0, 0.0) : nb == 2 ? vec3(0.0, 1.0, 0.0) : nb == 3 ? vec3(0.0, -1.0, 0.0) : nb == 4 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 0.0, -1.0);
      vec3 X = ph <= 2 ? vec3(P2 + dir * tq, tq * uZ) : ph == 3 ? vec3(H + o.xy * 0.04, max(z + o.z * 0.04, 0.0)) : ph == 4 ? aP : ph == 5 ? sP + L * ss : vec3(H + nh0 * sks, z);
      bool end = false; // (this part of the walk is over)
      if (ph == 5 && (X.z <= 0.0 || nb >= 48)) { svL = smoothstep(0.0, 1.0, sres); end = true; }
      else {
        float f = Fz(X.xy, X.z, ph == 3 ? 1.0 : 0.0);
        if (ph == 0) {
          if (f <= 0.0) { a = tp; b = t; ph = 2; continue; }
          if (t >= 1.0) end = true;
          else {
            tp = t;
            float dm = (t * uZ < 0.6 ? 0.08 : 0.4) / max(uZ, 1.0);
            t = min(1.0, t + clamp(f * 0.55 / (rd * 1.6 + uZ * 1.3 + 0.001), dm, 1.0 / 30.0));
            if (i >= uSteps - 1) { if (t >= 1.0) end = true; else ph = 1; }
          }
        } else if (ph == 1) {
          if (f > 0.0) end = true; else { a = t; b = 1.0; ph = 2; } // (the steps ran out: a wall before the bottom)
        } else if (ph == 2) {
          if (f <= 0.0) b = tq; else a = tq;
          if (++nb >= 7) { hitT = b; end = true; }
        } else if (ph == 3) {
          gN += o * f; if (++nb >= 6) end = true;
        } else if (ph == 4) { fA = f; end = true; }
        else if (ph == 5) {
          if (f < 0.0) { svL = 0.0; end = true; } else { sres = min(sres, 4.0 * f / ss); ss += clamp(f * 0.7, 0.12, 3.0); nb++; }
        } else {
          if (f < 0.0) { skW = sks; end = true; } else { sks *= 2.0; if (++nb >= 8) end = true; }
        }
      }
      if (!end) continue;
      nb = 0;
      if (ph <= 2) { // what was met: a wall; or (Rise) a rise's top or a slope's bank, where the ground stands that high; or the bottom
        hT = min(hitT, 1.0); H = P2 + dir * hT; z = hT * uZ;
        if (uRise == 1 && hitT <= 1.0) { fS = fieldAt(H); kS = slotK(idAt(H).y); float hS = max(bankAt(H), fS.r < 0.3 && !slopeK(kS) ? uSlot2[kS].y : 0.0); surf = hS > 0.0 && uZ - z >= hS - 0.06; }
        wall = hitT <= 1.0 && !surf;
        if (wall) ph = 3;
        else if (uRise == 0) { sP = vec3(Gp, Zb - 0.05); aP = vec3(Gp, Zb); ph = 4; } // (the bottom: the room there, its sun)
        else break;
      } else if (ph == 3) {
        N = normalize(gN + vec3(1e-6)); nh0 = normalize(N.xy + vec2(1e-5));
        sP = vec3(H, z) + N * 0.06; aP = vec3(H + N.xy * 0.5, z - N.z * 0.5); ph = 4;
      } else if (ph == 4) { if (wall && dot(N, L) < -0.35) { svL = 0.0; ph = 6; } else ph = 5; } // (a wall turned away from the sun: no walk toward it)
      else if (ph == 5) { if (wall) ph = 6; else break; }
      else break;
    }
  }
  vec2 Hx = dFdx(H), Hy = dFdy(H); float zx = dFdx(z), zy = dFdy(z); // (from dot to dot: how sharp the walls' pictures are)
  vec2 P2x = dFdx(P2), P2y = dFdy(P2); // (10 Dec 2026: and the ground's, for a slope's bank)
  if (m0 < 0.3 && uRise == 0) {
    // (10 Dec 2026, Glinn: "more shading so it looks more realistic") the roof beside a Drop's rim: darker toward its
    // edge, as ground that rounds off there; a line at the edge itself. One look at the field, and only in this drawing
    float fr = fieldAt(P2).r; float dr = max(-fr, 0.0); float soft = exp(-dr / 0.4);
    if (uShade * soft < 0.047 && m0 < 0.02) discard;
    // (its edge toward the sun catches the light, the one turned away is dark: two looks more, in this narrow band only)
    vec2 gR = vec2(fieldAt(P2 + vec2(0.15, 0.0)).r - fr, fieldAt(P2 + vec2(0.0, 0.15)).r - fr);
    float sf = dot(normalize(gR + vec2(1e-5)), normalize(uSun.xy + vec2(1e-5))); float line = exp(-dr / 0.1);
    float e = 0.22 * soft * (1.0 - 0.6 * max(sf, 0.0)) + line * (0.17 * (1.0 - abs(sf)) + 0.51 * max(-sf, 0.0) - 0.2 * max(sf, 0.0) * (1.0 - uNight));
    e *= smoothstep(0.0, 0.07, dr) * (1.0 - smoothstep(0.05, 0.3, m0)); // (none at the very edge, and fading out to where the walls begin to show: nothing ends in a step)
    storeBake(vec4(vec3((1.0 - uShade * e) * 0.5), 0.0), vec4(0.0, 1.0, 0.0, 1.0)); return; // (its depth 0: by that the next program knows the roof from the bottom)
  }
  vec3 avg = uBelow == 3 && uHasG == 1 ? textureLod(uGround, vec2(0.5), 14.0).rgb : textureLod(uPic, vec2(0.5), 14.0).rgb;
  vec3 hz = hazeOf(avg);
  vec3 col = vec3(0.0); float kind = 0.0; float glow = 0.0; float cov = 1.0; // (cov: how much of the dot a slope's bank covers)
  vec3 Nb = N; float up = 0.0;
  vec3 alb = vec3(1.0); vec3 emi = vec3(0.0); float fsh = 1.0;
  float hL = hitT; float zw = z; // (10 Dec 2026: zw, how far down its own top: a rise's wall from its top; under Drop a rise's wall going on down into a pit from the ground, its courses running on)
  bool rockFace = false;
  if (wall) {
    vec2 nh = nh0;
    vec4 F0 = fieldAt(H); vec2 id = idAt(H); int wk = slotK(id.y); vec4 ws = uSlot[wk]; int sty = int(uSlot2[wk].x + 0.5);
    zw = uRise == 1 ? z - (uZ - uSlot2[wk].y) : z + uSlot2[wk].y;
    int wf = int(ws.y + 0.5); int wq = int(ws.z + 0.5); float wS = max(0.25, ws.x);
    vec2 Hr = H - nh0 * max(F0.r, 0.0); // (the roof's edge nearest)
    up = smoothstep(0.35, 0.75, -N.z); // (facing up: a terrace, a ledge)
    vec3 topC = textureLod(uPic, tileUV(uvQ(Hr * 2.0 - H - nh0 * 0.3)), 0.5).rgb; // (the roof's own floor, as if it went on)
    vec3 ec = textureLod(uPic, tileUV(uvQ(Hr - nh0 * 0.45)), 3.0).rgb; // (its colour: walls whose picture has not come yet)
    if (wf != 2) { if (abs(nh.x) > 0.8) nh = vec2(sign(nh.x), 0.0); else if (abs(nh.y) > 0.8) nh = vec2(0.0, sign(nh.y)); }
    vec2 tg = vec2(-nh.y, nh.x); float al0 = dot(H + uStone, tg);
    vec2 gA = vec2(dot(Hx, tg), zx), gB = vec2(dot(Hy, tg), zy); float gm = max(length(gA), length(gB)); if (gm > 6.0) { gA *= 6.0 / gm; gB *= 6.0 / gm; } // (where the wall turns from dot to dot: not a smear)
    if (wq > 0) kind = 0.5; // (water or lava falling: its picture moves, drawn each frame; here only the light)
    else if (wf == 0) { // a building: each block's cells their own building
      float cl = 6.0 + 6.0 * hb(id.x, 4.4);
      float bs = hash(floor((Hr + uStone + hb(id.x, 5.5) * 9.0) / cl) + id.x * 0.37);
      float al = al0 + hb(bs, 8.8) * 11.0;
      vec3 tint = mix(vec3(1.0), 0.78 + 0.44 * vec3(hb(bs, 1.1), hb(bs, 2.2), hb(bs, 3.3)), sty == 3 ? 0.7 : 0.45);
      vec4 st = styleOf(bs, sty);
      vec3 wt;
      if (sty == 3) {
        // (11 Dec 2026, Glinn: "Wall fronts for the buildings … more futuristic and diverse buildings") a picture of a
        // whole front, another for each building, from under the cornice down (the cornice in the front's own colour).
        // At night: its own lights (what is bright in it) in their own colours, some of them off; its dark panes lit
        // as the drawn windows are, those of a cell together
        int fk = int(min(hb(bs, 6.6) * float(uFrontN), float(uFrontN) - 1.0)); vec4 fq = uFront[fk];
        if (zw < 0.5) wt = textureLod(uFrontT, vec3(0.5, 0.5, float(fk)), 12.0).rgb;
        else {
          vec2 fuv = vec2(al, zw - 0.5) / fq.x;
          vec4 fp = textureGrad(uFrontT, vec3(fuv, float(fk)), gA / fq.x, gB / fq.x); wt = fp.rgb;
          float hw = hash(floor((fuv - uFront2[fk].xy) * fq.yz) + bs * 13.1);
          vec3 lc = fract(hw * 57.0) > 0.85 ? vec3(0.45, 0.7, 1.0) : vec3(1.0, 0.7, 0.38);
          if (fract(hw * 91.0) > 0.88) lc = fract(hw * 17.0) > 0.5 ? vec3(1.0, 0.3, 0.75) : vec3(0.3, 0.95, 1.0);
          emi += fp.a * mix(lc * step(1.0 - st.w, fract(hw * 31.7)) * (0.45 + 1.3 * dot(wt, vec3(0.3, 0.59, 0.11))) * mix(0.6, 0.85, uNight),
            wt * step(fq.w, fract(hw * 43.3)) * mix(0.25, 1.5, uNight), smoothstep(0.4, 0.62, max(wt.r, max(wt.g, wt.b))));
        }
      } else wt = ws.w > 0.5 ? textureGrad(uWallT, vec3(vec2(al, zw) / wS, float(wk)), gA / wS, gB / wS).rgb : mix(vec3(0.4, 0.39, 0.38), ec, 0.5);
      alb = wt * tint;
      // the wall's shape there and its colours; then its relief for the light (a step along, a step down) and the
      // shadows of what stands out, sills, balconies, the cornice, on the wall (toward the sun): the shape looked at
      // again, all in one loop (10 Dec 2026: the first look too: one copy of the shape for the card's builder, not two)
      vec3 n3 = vec3(nh, 0.0), t3 = vec3(tg, 0.0);
      float ln = dot(L, n3); vec2 k = vec2(dot(L, t3), L.z) / max(ln, 0.05); bool shd = ln > 0.05 && up < 0.5;
      float h0 = 0.0, hx = 0.0, hy = 0.0;
      for (int s = -1; s < 6 * uOne; s++) {
        if (s >= 2 && !shd) break;
        float dd = s == 2 ? 0.05 : s == 3 ? 0.12 : s == 4 ? 0.25 : 0.45;
        vec2 o = s < 0 ? vec2(0.0) : s == 0 ? vec2(0.02, 0.0) : s == 1 ? vec2(0.0, 0.02) : k * dd;
        Fa g = facG(vec2(al, zw) + o, st, bs, sty); float hh = g.h;
        if (s < 0) { h0 = hh; hx = hh; hy = hh; facC(g, vec2(al, zw), st, bs, sty, alb, emi); }
        else if (s == 0) hx = hh; else if (s == 1) hy = hh; else if (hh > h0 + dd) fsh = min(fsh, 0.25);
      }
      if (up < 0.5) Nb = normalize(n3 - t3 * clamp((hx - h0) / 0.02, -4.0, 4.0) - vec3(0.0, 0.0, 1.0) * clamp((hy - h0) / 0.02, -4.0, 4.0));
      alb = mix(alb, topC * 0.85, up); emi *= 1.0 - up;
    } else if (wf == 2) { // a cliff: the stone's bands, lichen, damp streaks, cracks; the floor above on its ledges
      // (9 Dec 2026) not along the wall's own way: on a winding rim that turns with the wall, so the picture raced past
      // from dot to dot (grain). Laid along the map's y where the wall faces x, along x where it faces y, blended between
      rockFace = true;
      vec2 bw = pow(abs(nh0) + 1e-3, vec2(4.0)); bw /= bw.x + bw.y;
      vec3 ca = vec3(0.0); // (10 Dec 2026: in a loop: one copy of the stone for the card's builder)
      for (int c = 0; c < 2 * uOne; c++) ca += (c == 0 ? bw.x : bw.y) * cliffAlb(c == 0 ? H.y + uStone.y : H.x + uStone.x, zw, vec2(c == 0 ? Hx.y : Hx.x, zx), vec2(c == 0 ? Hy.y : Hy.x, zy), ws, wk, ec, id.x);
      alb = ca;
      alb = mix(alb, topC * 0.9, up);
    } else { // a wall (string courses, arrow slits), or the tile alone
      alb = ws.w > 0.5 ? textureGrad(uWallT, vec3(vec2(al0, zw) / wS, float(wk)), gA / wS, gB / wS).rgb : mix(vec3(0.4, 0.39, 0.38), ec, 0.5) * (0.82 + 0.3 * tfbm(vec2(al0 * 1.3, zw * 0.6)));
      if (wf == 1) {
        float fz = fract(zw / 4.0);
        alb *= 1.0 + 0.22 * (1.0 - smoothstep(0.0, 0.025, fz)) - 0.3 * smoothstep(0.025, 0.035, fz) * (1.0 - smoothstep(0.035, 0.07, fz));
        vec2 sl = vec2(al0 / 3.0, zw / 4.0); vec2 fs = fract(sl) - vec2(0.5, 0.55);
        alb = mix(alb, vec3(0.02), (1.0 - smoothstep(0.03, 0.045, abs(fs.x))) * (1.0 - smoothstep(0.12, 0.15, abs(fs.y))) * step(1.0, zw) * step(0.3, hash(floor(sl) + 1.7)));
      }
    }
  }
  // the light: the sun (and its shadow) and what stands near, looked at once for a wall or for the bottom
  float sv = wall ? (dot(Nb, L) > 0.0 ? svL : 0.0) : uRise == 1 ? 1.0 : svL;
  float s2 = uRise == 1 && !wall ? riseSun(surf ? H : Gp, surf ? uZ - z + 0.03 : 0.02, L) : 1.0; // (10 Dec 2026: Rise: a top, a bank or the ground in the sun or a rise's shadow; asked in one place)
  if (wall) {
    // the sky the street lets in, the sunny wall across; at night the street's lights
    float sky = mix(clamp(atan(skW, max(z, 1.0)) / 1.5708, 0.0, 1.0), 1.0, up);
    float ao = clamp(fA / 0.5, 0.35, 1.0);
    float sunF = dot(nh0, normalize(L.xy + vec2(1e-5))); float away = max(-sunF, 0.0);
    // (10 Dec 2026, Glinn: "more shading so it looks more realistic") where a wall meets the ground: a rise's wall darker
    // toward its foot; any wall darker right under its top's edge where it faces away from the sun, and in its hollows;
    // less of the sky on it (it sees half of it). All from what is looked up here already
    float foot = uRise == 1 ? exp(-max(uZ - z, 0.0) / 0.5) : 0.0;
    float under = exp(-max(zw, 0.0) / 0.2) * (1.0 - up);
    float wsh = (1.0 - uShade * 0.85 * foot) * (1.0 - uShade * 0.65 * under * (1.0 - 0.8 * max(sunF, 0.0))) * mix(1.0, 0.15 + 0.85 * ao, uShade);
    vec3 light = uSunC * max(dot(Nb, L), 0.0) * sv * fsh + uSkyC * (0.42 + 0.85 * sky) * (0.8 + 0.2 * max(-Nb.z, 0.0)) * ao * mix(1.0, 0.56, uShade * (1.0 - up))
      + uSunC * 0.22 * away * (1.0 - up) * (1.0 - 0.6 * hL) * (1.0 - uNight)
      + vec3(1.0, 0.62, 0.35) * 0.5 * uNight * smoothstep(0.1, 1.0, hL) * float(1 - uRise);
    if (rockFace) light += uSkyC * (0.105 * ao * (1.0 - up) * (1.0 - uNight));
    if (kind > 0.25) col = light * wsh * 0.5;
    else {
      vec3 upl = alb * uUp * smoothstep(0.05, 1.0, hL) * (1.0 - up * 0.4); // (9 Dec 2026: light from below: lava, the street's lamps)
      col = alb * light * wsh + emi;
      col += vec3(0.06) * (1.0 - smoothstep(0.0, 0.22, zw)) * (1.0 - uNight) * mix(1.0, 4.1 * max(sunF, 0.0) - 0.7, uShade); // (the lip; 10 Dec 2026: bright only where the edge faces the sun)
      if (uBelow == 1) col *= mix(1.0, 0.25, pow(hL, 0.75)); // (down into the dark)
      float hzk = uRise == 1 ? 0.0 : smoothstep(0.15, 1.0, hL) * (uBelow == 2 ? 0.6 : 0.42); // (10 Dec 2026: a rise's foot is no deeper than the ground: no haze)
      col = mix(col, hz, hzk) + upl * (1.0 - hzk * 0.5);
      glow = clamp(dot(emi + upl, vec3(0.3, 0.59, 0.11)) / max(dot(col, vec3(0.3, 0.59, 0.11)), 0.02), 0.0, 1.0);
    }
  } else if (uRise == 1 && surf) {
    // (10 Dec 2026, Glinn: "the top floats") a rise's top or a slope's bank: the map picture there, standing up toward the
    // eye, drawn each frame; here only its light: in the sun or the shadow of a higher rise, a bank as it faces
    kind = 0.8;
    vec2 e = vec2(0.12, 0.0); vec2 sl = vec2(bankAt(H + e.xy) - bankAt(H - e.xy), bankAt(H + e.yx) - bankAt(H - e.yx)) / 0.24;
    vec3 Nk = normalize(vec3(-sl * (1.0 + 0.4 * (tfbm((H + uStone) * 1.3) - 0.5)) * mix(1.0, 3.2, uShade), -1.0)); // (a bank: out and up, in lumps; 10 Dec 2026: steeper for the light, so its sides shade)
    vec3 full = uSunC * max(-L.z, 0.0) + uSkyC * 1.2 + uSunC * 0.15 * (1.0 - uNight); // (open ground in the sun: as the map looks)
    vec3 light = uSunC * max(dot(Nk, L), 0.0) * s2 + uSkyC * (1.0 + 0.2 * -Nk.z) + uSunC * 0.15 * (1.0 - uNight);
    // (10 Dec 2026) a bank darker toward its foot, where it meets the ground
    vec2 spk = slopeAt(H); float bwk = bankW(uSlot2[slotK(spk.y)].y);
    float bft = spk.y > 0.5 && spk.x > 0.0 && spk.x < bwk * 1.1 && dot(sl, sl) > 1e-4 ? smoothstep(0.45, 1.0, spk.x / bwk) : 0.0; // (only on a bank: a flat top is not one)
    // (and a top's edge: bright where it faces the sun, dark where it is turned away, as stone that rounds off there.
    // It is what sets a top apart from the ground on a dark floor, where a shadow does not show)
    float bev = 0.0;
    if (fS.r <= 0.0 && fS.r > -1.3 && !slopeK(kS)) {
      vec4 sT = uSlot[kS]; // (a cliff's top stands back from its foot by as much as it leans: growR)
      float eD = max(-(fS.r + (sT.z < 0.5 && int(sT.y + 0.5) == 2 ? min(0.6, 0.15 * uSlot2[kS].y) * (0.45 + 1.1 * fbm3(vec3((H + uStone) * 0.7, 3.0))) : 0.0)), 0.0);
      if (eD < 0.2) {
        vec2 gT = vec2(fieldAt(H + vec2(0.15, 0.0)).r - fS.r, fieldAt(H + vec2(0.0, 0.15)).r - fS.r);
        float sf = dot(normalize(gT + vec2(1e-5)), normalize(L.xy + vec2(1e-5)));
        bev = (1.0 - smoothstep(0.0, 0.16, eD)) * (sf > 0.0 ? 0.41 * sf * (1.0 - uNight) : 0.54 * sf);
      }
    }
    col = clamp(light / max(full, vec3(0.05)), 0.0, 1.2) * (1.0 - uShade * 0.51 * bft) * (1.0 + uShade * bev) * 0.5;
  } else if (uRise == 1) {
    // (10 Dec 2026) Rise: the ground is the map itself, on its own squares: here only how much sun reaches it (each frame
    // lays the shadow over it), a little darker close under a rise and at a bank's foot
    kind = 1.0;
    vec4 f = fieldAt(Gp); vec2 sp = slopeAt(Gp); float bw = bankW(uSlot2[slotK(sp.y)].y);
    vec3 full = uSunC * max(-L.z, 0.0) + uSkyC * 1.2 + uSunC * 0.15 * (1.0 - uNight);
    float ao = mix(0.72, 1.0, smoothstep(0.0, 1.1, f.r)) * mix(0.85, 1.0, smoothstep(0.0, 0.8, sp.x - bw));
    vec3 light = uSunC * max(-L.z, 0.0) * s2 + uSkyC * 1.2 * ao + uSunC * 0.15 * (1.0 - uNight);
    // (10 Dec 2026, Glinn: "more shading so it looks more realistic") the ground where a wall stands on it: dark in a
    // narrow band at the wall's foot, a soft wide shade round it, both reaching as far as the wall is high; the same at
    // a bank's foot, fainter. From the field looked up above (and whose wall it is: one look more, near a wall only)
    float ct = 0.0;
    if (f.r < 3.5) { int kN = slotK(idAt(Gp).y); float hN = slopeK(kN) ? 0.0 : uSlot2[kN].y; float dn = max(f.r, 0.0) / clamp(hN * 0.45, 0.35, 1.0); ct = hN > 0.0 ? 0.85 * exp(-dn / 0.16) + 0.58 * exp(-dn / 0.8) : 0.0;
      if (ct > 0.034) { vec2 gG = vec2(fieldAt(Gp + vec2(0.2, 0.0)).r - f.r, fieldAt(Gp + vec2(0.0, 0.2)).r - f.r); ct *= 1.0 - 0.45 * max(dot(normalize(gG + vec2(1e-5)), normalize(L.xy + vec2(1e-5))), 0.0); } // (less on a wall's sunny side: two looks more, near a wall only)
    }
    if (sp.y > 0.5) ct = max(ct, 0.61 * exp(-max(sp.x - bw, 0.0) / 0.3));
    col = clamp(light / max(full, vec3(0.05)), 0.0, 1.0) * max(1.0 - uShade * ct, 0.0) * 0.5;
  } else {
    // the bottom: its light (in the sun or the walls' shadow, the sky between them); its picture is drawn each frame
    kind = 1.0;
    float dB = fA;
    float sky = clamp(atan(max(dB, 0.0) * 2.0 + 1.0, Zb) / 1.5708, 0.0, 1.0);
    vec3 night = vec3(1.0, 0.62, 0.35) * 0.35 * uNight;
    vec3 light = uSunC * (-L.z) * sv + uSkyC * (0.4 + 0.8 * sky) * (0.55 + 0.45 * smoothstep(0.0, 1.5, dB)) + uSunC * 0.15 * (1.0 - uNight) + night;
    vec3 full = uSunC * (-L.z) + uSkyC * 1.2 + uSunC * 0.15 * (1.0 - uNight) + night; // (open ground in the sun: as the map looks)
    col = min(0.5 + 0.5 * light / max(full, vec3(0.05)), vec3(1.2)) * 0.5; // (in the walls' shadow still half as bright: a battlemap down there)
  }
  float h16 = floor(clamp(hitT, 0.0, 1.0) * 65535.0 + 0.5); float hi = floor(h16 / 256.0);
  storeBake(vec4(col, hi / 255.0), vec4((h16 - hi * 256.0) / 255.0, kind, glow, cov));
}`;
  // (9 Dec 2026, Glinn: "premade Grounds (moving traffic in neon city would be one of my most wanted)") what moves far
  // below (uScene: 1 the streets, 2 the sea, 3 lava, 4 clouds, 5 the void), drawn each frame in the light the drawing
  // found there (Lb). uBusy: the scene's own slider (Traffic: how many cars, streets.js; Waves; Heat; Wind is a clock of
  // its own, uWindT). em: what shines by itself (for the night's glow). The streets: their plan (uPlan: asphalt, white
  // and yellow paint; uLamp: the street lamps' light; where each lies: origin and 1 / size, squares), the cars in cells of
  // uCarG.z squares (uCarB: two dots each, where and heading; kind, length, width, braking), their pictures (uCars, four
  // by three, the front down, the AV last; uCarW: each one's width of its cell). The AVs (uFly: where, heading; uFlyA: how far down, how long)
  const DSCN = `
uniform vec4 uStreetRect;
uniform int uScene; uniform float uBusy, uWindT; uniform int uNeon;
uniform sampler2D uPlan, uLamp; uniform vec4 uPlanR, uLampR;
uniform highp sampler2D uCarB; uniform vec4 uCarG; uniform ivec2 uCarN;
uniform sampler2D uCars; uniform float uCarLod, uAvLod; uniform float uCarW[9];
uniform vec4 uFly[2]; uniform vec2 uFlyA[2]; uniform int uFlyN;
// (10 Dec 2026) the walkers: in cells of uPplG.z squares (uPplB: two dots each, where and heading; look + 1, step, how
// much there, how tall), their pictures (uPpl: Crowd's walkers, 16 looks down, 8 steps across, 1.5 squares each, the
// front down); uShv: a person's shadow on the ground, squares a square of height (0: none)
uniform highp sampler2D uPplB; uniform vec4 uPplG; uniform ivec2 uPplN; uniform sampler2D uPpl; uniform float uPplLod; uniform vec2 uShv;
float tn(vec2 p) { return fn3(vec3(p, 3.0)); }
float tf(vec2 p) { return ff3(vec3(p, 5.0)); }
// the cars round q (squares, at the bottom): their colour (premultiplied), their lights added to lt
vec4 carsAt(vec2 q, inout vec3 lt, bool lights) {
  vec4 body = vec4(0.0);
  ivec2 cell = ivec2(floor((q - uCarG.xy) / uCarG.z));
  if (cell.x < 0 || cell.y < 0 || cell.x >= uCarN.x || cell.y >= uCarN.y) return body;
  for (int k = 0; k < 6; k++) {
    ivec2 tc = ivec2((cell.x * 6 + k) * 2, cell.y);
    vec4 B = texelFetch(uCarB, tc + ivec2(1, 0), 0);
    if (B.x < 0.5) break;
    vec4 A = texelFetch(uCarB, tc, 0);
    vec2 d = q - A.xy; float u = dot(d, A.zw); float v = dot(d, vec2(-A.w, A.z));
    float L = B.y, W = B.z; int ty = int(B.x - 0.5);
    if (abs(u) < L * 0.5 && abs(v) < W * 0.5) {
      vec4 c = textureLod(uCars, vec2((float(ty % 4) + 0.5 - (v / W) * uCarW[ty]) / 4.0, (float(ty / 4) + 0.5 + u / L) / 3.0), uCarLod); // (the pictures: the front down)
      if (c.a > body.a) body = c;
    }
    vec2 d2 = vec2(u + L * 0.5 - 0.08, abs(v) - W * 0.33); float tl = exp(-dot(d2, d2) / 0.007);
    if (lights) {
      vec2 d1 = vec2(u - (L * 0.5 - 0.12), abs(v) - W * 0.3); float hl = exp(-dot(d1, d1) / 0.012);
      float pool = exp(-pow((u - L * 0.5 - 1.7) / 1.5, 2.0)) * exp(-v * v / 0.45) * smoothstep(L * 0.5 - 0.2, L * 0.5 + 0.5, u);
      float tg = exp(-pow((u + L * 0.5 + 0.4) / 0.6, 2.0)) * exp(-v * v / (W * W * 0.3)) * step(u, -L * 0.5 + 0.1);
      lt += vec3(1.0, 0.95, 0.85) * (hl * 2.0 + pool * 0.14) + vec3(1.0, 0.07, 0.04) * (tl * 1.6 + tg * 0.12) * (1.0 + 1.2 * B.w);
    } else lt += vec3(1.0, 0.1, 0.05) * tl * 0.9 * B.w; // (braking, by day)
  }
  return body;
}
// the walkers round q: their colour (premultiplied); their shadows' darkness into shd
vec4 peopleAt(vec2 q, inout float shd) {
  vec4 body = vec4(0.0);
  ivec2 cell = ivec2(floor((q - uPplG.xy) / uPplG.z));
  if (cell.x < 0 || cell.y < 0 || cell.x >= uPplN.x || cell.y >= uPplN.y) return body;
  bool sun = dot(uShv, uShv) > 1e-4;
  for (int k = 0; k < 8; k++) {
    ivec2 tc = ivec2((cell.x * 8 + k) * 2, cell.y);
    vec4 B = texelFetch(uPplB, tc + ivec2(1, 0), 0);
    if (B.x < 0.5) break;
    vec4 A = texelFetch(uPplB, tc, 0);
    vec2 d = q - A.xy; float u = dot(d, A.zw); float v = dot(d, vec2(-A.w, A.z));
    if (abs(u) < 0.75 && abs(v) < 0.75) {
      vec4 c = textureLod(uPpl, vec2((B.y + 0.5 - v / 1.5) / 8.0, (B.x - 0.5 + u / 1.5) / 16.0), uPplLod) * B.z;
      if (c.a > body.a) body = c;
    }
    if (sun) { vec2 s2 = uShv * B.w; float t = clamp(dot(d, s2) / dot(s2, s2), 0.0, 1.0); float e = length(d - s2 * t); shd = max(shd, (1.0 - smoothstep(0.05, 0.15 + 0.05 * t, e)) * (1.0 - 0.5 * t) * B.z); }
  }
  return body;
}
// the streets: asphalt, pavements, markings, crossings; by day the cars' shadows; at night the street lamps, the shops'
// light, head and tail lights; in a cyber city neon on the wet asphalt
vec3 streetsAt(vec2 q, vec3 Lb, float sv, float ds, inout vec3 em) {
  vec4 pl = texture(uPlan, (q - uPlanR.xy) * uPlanR.zw);
  float road = pl.r; bool night = uNight > 0.5; bool neon = uNeon == 1;
  float an = 0.82 + 0.3 * tn(q * 7.0) + 0.18 * (tf(q * 0.6) - 0.5);
  an *= 1.0 - 0.18 * smoothstep(0.6, 0.66, tf(q * 0.35 + 4.0)) + 0.1 * smoothstep(0.62, 0.7, tf(q * 0.5 + 9.0));
  an *= 1.0 - 0.4 * (1.0 - smoothstep(0.0, 0.035, abs(tn(q * 1.3) - 0.5))) * step(0.55, tf(q * 0.8 + 2.0));
  vec3 asph = vec3(0.17, 0.175, 0.18) * an * (neon ? 0.7 : 1.0);
  vec2 jq = fract(q * 1.5); float joint = 1.0 - (1.0 - smoothstep(0.0, 0.04, min(jq.x, jq.y))) * 0.18;
  vec3 walk = vec3(0.34, 0.335, 0.32) * (0.88 + 0.12 * tn(q * 2.5)) * joint * (neon ? 0.75 : 1.0);
  vec3 base = mix(walk, asph, road);
  base = mix(base, vec3(0.66), (1.0 - abs(road * 2.0 - 1.0)) * 0.7); // (the kerb)
  base = mix(base, vec3(night ? 0.5 : 0.8), pl.g * 0.75); base = mix(base, vec3(0.78, 0.62, 0.18) * (night ? 0.7 : 1.0), pl.b * 0.85); // (10 Dec 2026: the paint not so bright at night)
  vec3 lt = vec3(0.0);
  vec4 car = carsAt(q, lt, night);
  vec3 col = base * Lb;
  if (!night) { vec3 l2 = vec3(0.0); vec4 sh = carsAt(q + uSun.xy / max(-uSun.z, 0.25) * 0.9, l2, false); col *= 1.0 - 0.55 * sh.a * sv; }
  vec3 ll = vec3(0.0);
  if (night) {
    ll += texture(uLamp, (q - uLampR.xy) * uLampR.zw).rgb * (neon ? 1.1 : 1.5); // (a town's warm lamps a little stronger: they are its only light)
    float sh = hash(floor(q / 3.5) + 0.5); // (the shops' windows at the foot of the walls)
    vec3 sc = sh < 0.3 ? vec3(0.0) : sh < 0.6 ? vec3(1.0, 0.72, 0.42) : neon ? (sh < 0.8 ? vec3(1.0, 0.3, 0.75) : vec3(0.3, 0.9, 1.0)) : vec3(0.95, 0.85, 0.7);
    ll += sc * exp(-ds * 1.3) * 0.9 * (1.0 - road);
    ll += neon ? vec3(0.6, 0.48, 0.7) * 0.42 : vec3(0.55, 0.48, 0.4) * 0.18; // (the glow of a city at night: signs, windows)
  }
  vec3 eG = base * ll * 1.3;
  if (night && neon) eG += road * (vec3(1.0, 0.3, 0.75) * 0.1 * smoothstep(0.55, 0.8, tf(q * 0.55 + 3.0)) + vec3(0.25, 0.85, 1.0) * 0.09 * smoothstep(0.6, 0.85, tf(q * 0.8 + 9.0)));
  col = col * (1.0 - car.a) + car.rgb * Lb * 1.1;
  float psh = 0.0; vec4 pp = peopleAt(q, psh); // (10 Dec 2026: the people, over the cars' shadows, their own on the ground)
  col *= 1.0 - 0.42 * psh * sv * (1.0 - car.a);
  col = col * (1.0 - pp.a) + pp.rgb * Lb * 1.1;
  em += (eG * (1.0 - car.a) + car.rgb * ll * 1.1) * (1.0 - pp.a) + pp.rgb * ll * 1.1 + lt;
  return col;
}
vec2 outN(vec2 q) { float e = 0.3; return normalize(vec2(sceneField(q + vec2(e, 0.0)) - sceneField(q - vec2(e, 0.0)), sceneField(q + vec2(0.0, e)) - sceneField(q - vec2(0.0, e))) + vec2(1e-5)); }
// (the Ground's city) a roof between its streets: inside how far (squares), its parapet, the boxes on it; at night a few lit
vec3 roofAt(vec2 q, vec3 Lb, float inner, inout vec3 em) {
  vec3 c = vec3(0.29, 0.29, 0.3) * (0.85 + 0.25 * tn(q * 0.9) + 0.12 * (tf(q * 0.15) - 0.5));
  c = mix(c, vec3(0.4, 0.39, 0.38), 1.0 - smoothstep(0.25, 0.4, inner)); // (the parapet)
  c *= 1.0 - 0.35 * smoothstep(0.38, 0.45, inner) * (1.0 - smoothstep(0.45, 1.0, inner)); // (its shadow)
  vec2 cell = floor(q / 3.0); float h = hash(cell + 17.0);
  if (h > 0.5 && -sceneField((cell + 0.5) * 3.0) > 2.4) { // (whole boxes only, clear of the parapet)
    vec2 f = fract(q / 3.0) - 0.5; vec2 sz = vec2(0.16 + 0.16 * hash(cell + 3.0), 0.12 + 0.14 * hash(cell + 5.0)); vec2 b = abs(f) - sz;
    float box = 1.0 - smoothstep(0.0, 0.025, max(b.x, b.y)); float sh = 1.0 - smoothstep(0.0, 0.05, max(abs(f.x - 0.05) - sz.x, abs(f.y - 0.05) - sz.y));
    c *= 1.0 - 0.4 * sh * (1.0 - box); c = mix(c, vec3(0.47, 0.47, 0.49) * (0.85 + 0.15 * step(f.y, f.x)), box);
    if (uNight > 0.5 && h > 0.8) { // (a neon rim round some; in a plain town a lit skylight)
      float rim = box * (1.0 - smoothstep(0.012, 0.035, -max(b.x, b.y)));
      float sky = 1.0 - smoothstep(0.0, 0.02, max(abs(f.x) - sz.x * 0.45, abs(f.y) - sz.y * 0.45));
      em += uNeon == 1 ? (h > 0.9 ? vec3(1.0, 0.3, 0.75) : vec3(0.3, 0.9, 1.0)) * (rim * 1.2 + box * 0.04) : vec3(1.0, 0.75, 0.45) * sky * 0.6;
    }
  }
  return c * Lb;
}
// (10 Dec 2026, Glinn: "rework the water. The quality is not good enough") the sea, seen from high above. Two swells
// from the open side, their crests sharp and in groups, bending in to the shore (slower over the shallows); the water
// teal over the shallows at the rock's foot, dark rock under it, deep blue further out. Foam is lace: the lines between
// the cells of a cell pattern (cellN), all white where the swell runs up the rock (more on the weather side), webs and
// then threads further out, carried forward on each crest and back in each trough; whitecaps trail behind the crests
// that break (Waves). The sun in glints on the faces turned to it, not in sheets. No rings round a rock: the foam at
// its foot comes and goes with the swell that reaches it
highp vec2 cellH(highp ivec2 c) {
  highp uvec2 v = uvec2(c);
  v = v * 1664525u + 1013904223u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u;
  return vec2(v) * (1.0 / 4294967296.0);
}
// a cell pattern: how far the nearest cell's dot is, and how much further the next (0: on the line between two cells)
vec2 cellN(vec2 p, float t) {
  vec2 ip = floor(p); vec2 fp = p - ip; float d1 = 8.0; float d2 = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j)); vec2 o = cellH(ivec2(ip + g));
    o = 0.5 + 0.4 * sin(t * (0.6 + 0.8 * o.yx) + 6.2831 * o);
    vec2 r = g + o - fp; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  d1 = sqrt(d1); return vec2(d1, sqrt(d2) - d1);
}
vec3 seaAt(vec2 q0, float ds0, vec3 Lb, float sv, inout vec3 em) {
  float sc = 1.0 + 0.3 * uAtGround; vec2 q = q0 * sc; // (the Ground: at the map's own scale, all of it finer and calmer)
  float W = (0.25 + 0.95 * uBusy) * (1.0 - 0.25 * uAtGround); // how rough (Waves)
  float ds = ds0 * sc; float dsr = max(0.0, ds + (tn(q * 1.3 + 21.0) - 0.5) * 0.9 + (tn(q * 3.7 + 5.0) - 0.5) * 0.35); // (the shore's reach: ragged)
  float near = exp(-ds * 0.45);
  // the swells, and short waves on them
  vec2 d1 = vec2(-0.8, -0.6); vec2 p1 = vec2(0.6, -0.8); vec2 d2 = vec2(-0.26, -0.966); vec2 d3 = vec2(-0.94, -0.34); vec2 p3 = vec2(0.34, -0.94);
  float wn = tf(q * 0.16 + vec2(uT * 0.012, 3.1)) - 0.5 + (tn(q * 0.5 + vec2(17.0, uT * 0.02)) - 0.5) * 0.3;
  float grp = tf(vec2(dot(q, d1) * 0.09 - uT * 0.03, dot(q, p1) * 0.3 + 11.0)); // (groups along a crest)
  float ph1 = dot(q, d1) * 1.15 - uT * 0.9 + wn * 4.0 - near * 2.4;
  float ph2 = dot(q, d2) * 2.05 - uT * 1.35 - wn * 3.0 - near * 1.6 + 1.7;
  float s1 = 0.5 + 0.5 * sin(ph1); float s2 = 0.5 + 0.5 * sin(ph2); 
  float c1 = s1 * s1 * s1; float a1 = (0.2 + 1.5 * smoothstep(0.3, 0.72, grp)) * (1.0 - 0.35 * near); // (some crests high, some gone)
  vec2 q3 = vec2(dot(q, d3) * 3.6 - uT * 1.1, dot(q, p3) * 1.05 + wn * 2.0); // (short waves: each crest a few squares long)
  float w3 = tn(q3 + vec2(0.3, 0.0)) - tn(q3);
  vec2 rip = vec2(tn(q * 2.6 + vec2(uT * 0.35, 0.0)), tn(q * 2.6 + vec2(5.3, uT * 0.3))) - 0.5;
  vec2 slope = (d1 * (1.725 * s1 * s1 * cos(ph1)) * a1 * 0.34 + d2 * (2.05 * s2 * cos(ph2)) * 0.15 + d3 * w3 * (1.3 - 0.7 * uAtGround) + rip * 0.45) * W;
  // the water: teal over the shallows, deep blue further out, dark rock under the shallows (seen through the waves)
  float dep = ds * (0.65 + 0.7 * tf(q * 0.22 + 7.7));
  vec3 wc = mix(vec3(0.09, 0.5, 0.47), vec3(0.03, 0.22, 0.32), smoothstep(0.0, 3.4, dep));
  wc = mix(wc, vec3(0.012, 0.07, 0.145), smoothstep(2.2, 9.0, dep));
  wc *= 0.84 + 0.32 * tf(q * 0.07 + 19.0);
  if (ds < 5.0) {
    float rk = smoothstep(0.42, 0.66, tf((q + slope * 0.4) * 0.8 + 31.7)) * (1.0 - smoothstep(0.3, 4.6, ds));
    wc = mix(wc, wc * vec3(0.3, 0.4, 0.42), rk * 0.8);
  }
  float tilt = dot(slope, -uSun.xy);
  vec3 col = wc * Lb * (0.95 + 1.15 * clamp(tilt, -0.4, 0.7));
  col += vec3(0.05, 0.16, 0.15) * Lb * (c1 * a1 * W * 0.3) + uSkyC * 0.035; // (light through a crest; the sky on the water)
  // the sun: a soft sheen on the faces turned to it, and glints
  vec2 rip2 = vec2(tn(q * 6.5 + vec2(-uT * 0.5, 2.0)), tn(q * 6.5 + vec2(8.1, uT * 0.45))) - 0.5;
  vec3 Hs = normalize(uSun + vec3(0.0, 0.0, -1.0));
  vec3 N = normalize(vec3(-(slope * 0.7 + rip2 * 0.8 * W), -1.0));
  float nh = max(dot(N, Hs), 0.0);
  float tw = smoothstep(0.6, 0.9, tn(q * 9.0 + vec2(uT * 0.9, -uT * 0.7)));
  em += uSunC * (pow(nh, 300.0) * tw * 1.2 + pow(nh, 30.0) * 0.06) * sv * (1.0 - uNight) + vec3(0.2, 0.26, 0.36) * pow(nh, 30.0) * 0.1 * uNight; // (at night the moon's sheen)
  // foam: how much. At the rock; a ragged fringe further out; behind the crests that break (in the shallows, and where
  // the swell is high)
  vec2 qf = q + d1 * (0.22 * W * a1) * sin(ph1) + vec2(uT * 0.02, -uT * 0.012);
  float dens = 0.0; float expo = 1.0;
  if (ds < 8.0) {
    vec2 n = outN(q0 - uStone);
    expo = mix(1.0, 0.5 + 0.65 * smoothstep(-0.5, 0.8, -dot(n, d1)), exp(-ds * 0.5));
    float surge = 0.5 + 0.5 * sin(ph1 + 1.1);
    dens = exp(-dsr / ((0.3 + 0.8 * surge * W) * expo)) * (1.3 - 0.55 * uAtGround); // (the Ground: lace along the map's edge, no white line)
    float fringe = (1.0 - smoothstep(0.4, 3.4 + 3.0 * W, dsr)) * smoothstep(0.3, 0.7, tf(qf * 0.35 + vec2(40.0, 40.0 + uT * 0.02))) * (0.25 + 0.3 * W);
    dens = max(dens, fringe);
  }
  float u = fract((1.5708 - ph1) / 6.2832); // (0 on a crest, rising behind it)
  float brk = max(smoothstep(1.25, 1.6, a1 * W) * (1.0 - near), smoothstep(0.3, 0.75, near) * expo * (0.3 + 0.5 * W) * (0.4 + grp));
  dens = max(dens, brk * (exp(-u * 5.0) + exp(-(1.0 - u) * 50.0)) * 0.8);
  float foam = 0.0; float thick = 0.0; float halo = 0.0;
  if (dens > 0.012) {
    // lace: white with round holes (round each cell's dot), the holes growing as the foam thins, until threads are left
    vec2 wq = qf + (vec2(tf(qf * 0.6 + 2.0), tf(qf * 0.6 + 9.0)) - 0.5) * 1.6; // (torn)
    vec2 ca = cellN(wq * 1.1, uT * 0.45); vec2 cb = cellN(wq * 2.9 + 13.0, uT * 0.7);
    float tear = 0.8 + 0.4 * tn(wq * 1.7 + 4.0);
    float pt = min(ca.x * 1.25, cb.x * 1.5 + 0.25) * tear;
    float r = (1.0 - dens) * 0.98;
    foam = smoothstep(r - 0.03, r + 0.055, pt); halo = smoothstep(r - 0.4, r + 0.05, pt);
    thick = smoothstep(0.5, 1.1, dens);
    foam *= 0.86 + 0.14 * tn(wq * 5.0 + 1.0);
  }
  col = mix(col, vec3(0.36, 0.7, 0.68) * Lb, max(smoothstep(0.0, 0.9, dens) * 0.4, halo * 0.5)); // (the water milky under and round the foam)
  vec3 fc = vec3(0.93, 0.965, 0.98) * (Lb * (0.7 + 0.18 * thick + 0.25 * clamp(tilt, -0.3, 0.5)) + 0.08);
  return mix(col, fc, foam * (0.8 + 0.2 * thick));
}
// lava: crust drifting on the glow (Heat: less crust, more glow)
vec3 lavaAt(vec2 q, float ds, vec3 Lb, inout vec3 em) {
  vec2 lq = q + vec2(uT * 0.05, -uT * 0.2);
  float plate = tf(lq * 0.45) * 0.7 + tf(lq * 1.5 + 3.0) * 0.3 - (1.0 - smoothstep(0.0, 1.8, ds)) * 0.18;
  float th = 0.4 - 0.12 * (uBusy - 0.5);
  float crust = smoothstep(th - 0.03, th + 0.03, plate);
  float heat = (1.0 - crust) * (0.55 + 0.45 * tf(lq * 2.4 + vec2(0.0, uT * 0.35)));
  float edge = smoothstep(th - 0.07, th, plate) * (1.0 - smoothstep(th + 0.01, th + 0.1, plate));
  vec3 hot = mix(vec3(0.7, 0.09, 0.01), vec3(1.0, 0.6, 0.16), heat * heat);
  em += (hot * (1.0 - crust) * 1.35 + vec3(1.0, 0.3, 0.04) * edge * 0.4 + vec3(1.0, 0.25, 0.03) * 0.12) * (0.6 + 0.8 * uBusy);
  return vec3(0.07, 0.05, 0.045) * Lb * crust * (0.8 + 0.4 * tn(lq * 5.0));
}
// clouds far below, lit from above, the deep sky between them (Wind: how fast they drift)
float cloudH(vec2 cq) { return tf(cq) * 0.62 + tf(cq * 2.3 + 5.0) * 0.26 + tf(cq * 6.1 + 9.0) * 0.12; }
vec3 cloudsAt(vec2 q, float sv) {
  vec2 cq = q * 0.055 + vec2(uWindT * 0.02, uWindT * 0.006);
  float h = cloudH(cq); float cov = smoothstep(0.4, 0.6, h); float e = 0.012;
  float hx0 = cloudH(cq + vec2(e, 0.0)); float hy0 = cloudH(cq + vec2(0.0, e));
  float hx = smoothstep(0.4, 0.6, hx0) * (0.4 + hx0); float hy = smoothstep(0.4, 0.6, hy0) * (0.4 + hy0); float h0 = cov * (0.4 + h);
  vec3 N = normalize(vec3(-(hx - h0) / e * 0.05, -(hy - h0) / e * 0.05, -1.0));
  float dif = max(dot(N, uSun), 0.0);
  vec3 cc = mix(vec3(0.62, 0.64, 0.74), vec3(1.0, 0.99, 0.97), smoothstep(0.45, 0.8, h));
  vec3 lit = cc * (uSkyC * 0.7 + uSunC * dif * 0.85 * (0.6 + 0.4 * sv));
  vec3 deep = vec3(0.22, 0.3, 0.48) * (0.8 + 0.4 * tf(q * 0.02 + 3.0));
  return mix(deep, lit, cov);
}
// the void: stars and slow nebulae, nothing to stand on
vec3 voidAt(vec2 q, inout vec3 em) {
  vec2 vq = q + vec2(uT * 0.06, uT * 0.025);
  float n = tf(vq * 0.08); float n2 = tf(vq * 0.15 + 9.0);
  em += vec3(0.3, 0.07, 0.4) * smoothstep(0.42, 0.85, n) * 0.75 + vec3(0.04, 0.28, 0.38) * smoothstep(0.55, 0.9, n2) * 0.6;
  for (int l = 0; l < 2; l++) {
    float sc = l == 0 ? 1.2 : 3.0; vec2 g = vq * sc; vec2 cell = floor(g); float r = hash(cell + float(l) * 31.0);
    if (r > (l == 0 ? 0.88 : 0.75)) {
      vec2 pos = cell + 0.2 + 0.6 * vec2(hash(cell + 3.1), hash(cell + 7.7)); float d = length(g - pos);
      float tw = 0.65 + 0.35 * sin(uT * (2.0 + 3.0 * r) + r * 40.0);
      em += mix(vec3(0.8, 0.88, 1.0), vec3(1.0, 0.85, 0.7), hash(cell + 5.0)) * smoothstep(l == 0 ? 0.1 : 0.07, 0.0, d) * tw * (l == 0 ? 2.4 : 1.1);
    }
  }
  return vec3(0.0);
}
// an AV over the streets, as far down as it flies: its colour (premultiplied), its lights added to em
vec4 flyerAt(vec2 p, int j, inout vec3 em, vec3 Lb) {
  vec4 f = uFly[j]; float tA = uFlyA[j].x; float L = uFlyA[j].y; float W = L * uCarW[8];
  vec2 Q = (uVP + (p - uVP) * (1.0 + tA * uD)) / uG;
  vec2 span = uStreetRect.zw / uG;
  vec2 d = Q - f.xy; d -= uRepeat * span * floor(d / max(span, vec2(0.0001)) + 0.5); float u = dot(d, f.zw); float v = dot(d, vec2(-f.w, f.z));
  vec4 o = vec4(0.0);
  if (abs(u) < L * 0.5 && abs(v) < W * 0.5) { o = textureLod(uCars, vec2((0.5 - (v / W) * uCarW[8]) / 4.0, (2.5 + u / L) / 3.0), uAvLod); o.rgb *= Lb; }
  float bl = step(fract(uT * 0.8 + float(j) * 0.37), 0.07);
  vec2 g1 = vec2(u + L * 0.05, v - W * 0.45); vec2 g2 = vec2(u + L * 0.05, v + W * 0.45); vec2 g3 = vec2(u + L * 0.46, v);
  em += vec3(1.0, 0.1, 0.08) * exp(-dot(g1, g1) / 0.03) * 1.6 + vec3(0.1, 1.0, 0.3) * exp(-dot(g2, g2) / 0.03) * 1.6 + vec3(1.0) * exp(-dot(g3, g3) / 0.04) * bl * 3.0;
  if (uNight > 0.5) for (int k = 0; k < 4; k++) { vec2 fc = vec2((k < 2 ? 0.27 : -0.27) * L, (k % 2 == 0 ? 0.32 : -0.32) * W); vec2 e = vec2(u, v) - fc; em += vec3(0.35, 0.75, 1.0) * (exp(-dot(e, e) / 0.15) * 0.45 + exp(-dot(e, e) / 1.6) * 0.1); }
  return o;
}`;
  // each frame: the walls as drawn (smoothed between the drawing's dots), water and lava falling and the bottom drawn
  // anew in the light the drawing found there (9 Dec 2026: or a moving scene, DSCN), the fog and the AVs. uGlowOnly: only what glows (lit windows, neon),
  // for the canvas over the night's darkness (scene-view dropGlow)
  const DCS = `#version 300 es
precision highp float;
${DROP_COMMON}
uniform highp usampler2D uBake;
vec4 bakeColor(highp uvec4 v) { return vec4(v >> 8u) / 255.0; }
vec4 bakeDetail(highp uvec4 v) { return vec4(v & 255u) / 255.0; }
 uniform vec2 uBakeK; // the drawing's dots a canvas dot
uniform int uStale; uniform mat3 uOldM; uniform vec3 uOld; // (10 Dec 2026) the drawing is of another view: map units to its dots; its eye and its D
uniform mat3 uLook; uniform vec3 uLookOff; uniform int uGlowOnly;
uniform sampler2D uLit; uniform vec4 uAlive; // (11 Dec 2026) Below Map, alive: the picture's lights (makeLights); x: Life (0: not alive), y: how soft it is down there, z: Glow, w: Haze
uniform vec4 uAlive2; // (11 Dec 2026) and x: Flicker (1: as it first was), y: Traffic, z: Beams, w: the traffic's clock (it runs at Speed)
out vec4 o;
${DFOG}
${SHARP}
float sceneField(vec2 q) { return fieldAt(q).r; }
${DSCN}
// (11 Dec 2026, Glinn: "Add an option to toggle 'alive'. It turns the static tiled image into a slightly blury, light
// flickering scene") how bright a light of the picture is now (0: off, 1: as painted) and its tint (x below 0: red, a
// blinker). k: its byte (makeLights), cell: which copy of the picture (0, 0: the map itself; the mirrored ones round it
// live their own way), t: Drop's clock. Each light's pace is its own and never changes (CLAUDE.md: no rate that moves
// times the time)
float hA(float n) { n = mod(n, 9973.0); return fract(sin(n * 12.9898 + 4.1414) * 43758.5453); }
float aliveAt(float k, vec2 cell, float t, out vec3 tint) {
  tint = vec3(1.0); float f = uAlive2.x; // (Flicker: 0 calm, 1 as it first was, 2 restless)
  float s1 = hA(k * 1.731 + cell.x * 17.13 + cell.y * 31.71); float s2 = hA(s1 * 91.3 + 7.7);
  if (k < 90.5) return 1.0 - 0.06 * f + 0.06 * f * sin(t * (0.15 + 0.25 * s2) + s1 * 6.2832); // a big one: it breathes, slowly
  if (k < 170.5) { // steady: it breathes; in a copy one in five is off
    if ((cell.x != 0.0 || cell.y != 0.0) && s2 < 0.2) return 0.0;
    return 1.0 - 0.08 * f + 0.08 * f * sin(t * (0.25 + 0.5 * s2) + s1 * 6.2832);
  }
  if (k < 210.5) { // a window: on for a while, off for a while (20 to 60 s round)
    float x = fract(t / (20.0 + 40.0 * s2) + s1); float e = 0.55 + 0.3 * s1;
    return smoothstep(0.0, 0.01, x) * (1.0 - smoothstep(e, e + 0.01, x));
  }
  if (k < 235.5) { // neon: a buzz, now and then out for a blink, and a fit of flicker about every half minute
    float r = hA(floor(t * 9.0 + s1 * 50.0) * 0.137 + s2 * 11.0);
    float fit = step(fract(t / (25.0 + 30.0 * s2) + s1), 0.06 * f);
    return (r < min(0.9, mix(0.03, 0.45, fit) * f * f) ? 0.08 : 1.0) * (1.0 - 0.1 * f + 0.1 * f * hA(floor(t * 31.0) + s1 * 3.0));
  }
  if (k < 250.5) { // a sign: it pulses, its colour wanders
    tint = mix(vec3(1.0), 0.6 + 0.4 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + t * (0.02 + 0.04 * s1) + s2)), 0.7 * min(f, 1.0));
    float a = 0.45 * f; return max(0.0, 1.0 - a + a * sin(t * (0.4 + 0.8 * s2) + s1 * 6.2832));
  }
  float x = fract(t / (1.6 + 1.2 * s2) + s1); tint = vec3(-1.0); // a red blinker: a short flash every two seconds or so
  return mix(1.0, smoothstep(0.0, 0.02, x) * (1.0 - smoothstep(0.07, 0.1, x)), min(f, 1.0));
}
// (11 Dec 2026, Glinn: "Can we have some lights moving all over the screen for nightcity. To kind hint at cars. or
// flying cars") what moves in an alive map's air and streets. Each one's pace is its own and never changes; Speed makes
// their clock run faster (uAlive2.w), not their pace (CLAUDE.md: no rate that moves times the time).
// A lit street of the picture (makeLights: 46–90): cars in lanes a third of a square apart, each lane its own way, white
// lights ahead and red behind. q: squares at the bottom; dir: along the street; pq: squares a screen dot; tr: Traffic
// (11 Dec 2026, Glinn: "50% should be displaying what is now 5% (way less trafic needs to be possible)") Traffic's
// slider (s, 0 … 1) to how busy (x: as the slider was before, from 0.05 at a half to 1 at the top) and how many of
// those there are (y: from a half down to none, evenly)
vec2 trafficOf(float s) { return vec2(0.05 + 1.9 * max(0.0, s - 0.5), clamp(s * 2.0, 0.0, 1.0)); }
vec3 streetCars(vec2 q, vec2 dir, float pq, float T, float ts) {
  vec2 tt = trafficOf(ts); float tr = tt.x;
  float a = dot(q, dir); float c = dot(q, vec2(-dir.y, dir.x));
  float LW = 0.32; float li = floor(c / LW); float v = c - (li + 0.5) * LW;
  float sg = mod(li, 2.0) < 0.5 ? 1.0 : -1.0; float sp = 1.2 + 1.0 * hA(li * 7.31 + 3.3);
  float s = a * sg - sp * T; float CS = 0.9 + 1.4 * (1.0 - tr); float ci = floor(s / CS);
  if (hA(ci * 1.37 + li * 91.7 + 0.5) > (0.2 + 0.7 * tr) * tt.y) return vec3(0.0);
  float u = s - (ci + 0.5 + (hA(ci * 3.1 + li * 5.7) - 0.5) * 0.3) * CS; // (from the car's middle, ahead positive)
  float w2 = 0.0009 + 0.3 * pq * pq; float k2 = 0.0009 / w2; // (a light 0.03 of a square, never under a dot)
  vec2 h1 = vec2(u - 0.1, abs(v) - 0.04); vec2 t1 = vec2(u + 0.1, abs(v) - 0.04);
  return vec3(1.0, 0.95, 0.85) * exp(-dot(h1, h1) / w2) * k2 * 1.6 + vec3(1.0, 0.1, 0.05) * exp(-dot(t1, t1) / w2) * k2 * 1.2;
}
// the air traffic: one stream of lanes at a level (fl), qq.x across them, qq.y along; ax: which way (its own lanes).
// Small craft: white lights ahead, red behind, now and then a strobe. pq: squares a screen dot
vec3 laneAt(vec2 qq, float fl, float ax, float tr, float th, float pq) {
  float sd = fl * 3.1 + ax * 17.0;
  float LS = 2.4 - 0.3 * fl; float lx = qq.x / LS + sd * 0.37; float li = floor(lx);
  float hl = hA(li * 4.7 + sd * 31.3); float on = 0.35 + 0.6 * tr; if (hl > on) return vec3(0.0); // (a lane at all)
  float v = (fract(lx) - 0.5 - (hA(li * 2.3 + sd * 7.1) - 0.5) * 0.5) * LS; // (across, from the lane's line)
  float sg = hl < on * 0.5 ? 1.0 : -1.0; float sp = 2.5 + 3.5 * hA(li * 9.1 + sd * 3.7); // (which way; squares a second)
  float s = qq.y * sg - sp * uAlive2.w; float CS = 2.6 + 2.6 * (1.0 - tr) + 1.5 * hA(li * 5.3 + sd); float ci = floor(s / CS);
  float hc = hA(ci * 1.37 + li * 91.7 + sd * 13.3); if (hc > (0.2 + 0.6 * tr) * th) return vec3(0.0); // (a craft in this stretch; th: fewer below a half)
  float u = s - (ci + 0.5 + (hA(ci * 3.1 + li * 5.7 + sd) - 0.5) * 0.6) * CS; // (from its middle, ahead positive)
  float w2 = 0.0012 + 0.3 * pq * pq; float k2 = 0.0012 / w2; // (a light 0.035 of a square, never under a dot)
  vec2 h1 = vec2(u - 0.14, abs(v) - 0.05); vec2 t1 = vec2(u + 0.14, abs(v) - 0.05); vec2 m1 = vec2(u, v);
  float sb = step(fract(uT * (0.6 + 0.5 * hc) + hc * 7.0), 0.04) * step(0.5, hA(hc * 17.0));
  float ahead = exp(-pow((u - 0.42) / 0.2, 2.0)) * exp(-v * v / 0.008) * 0.06 * uNight; // (the light it throws ahead)
  return vec3(0.85, 0.92, 1.0) * (exp(-dot(h1, h1) / w2) * k2 * 1.4 + ahead) + vec3(1.0, 0.12, 0.06) * exp(-dot(t1, t1) / w2) * k2 * 1.1
    + vec3(1.0) * exp(-dot(m1, m1) / w2) * k2 * sb * 1.5;
}
// three levels between the top and the bottom (how far down: 0.8, 0.62, 0.45); at each the craft fly the way the gap
// runs there (from the field: walls left and right, along y; above and below, along x; at a crossing both ways). Only
// where nothing nearer stands (hitT). pw: map units a screen dot at the top
vec3 airAt(vec2 p, float hitT, float pw) {
  vec3 e = vec3(0.0); if (uAlive2.y <= 0.0) return e; vec2 tt = trafficOf(uAlive2.y); float tr = tt.x;
  float I = 0.25 + 0.75 * uNight;
  for (int l = 0; l < 3; l++) {
    float fl = float(l); float tA = l == 0 ? 0.8 : l == 1 ? 0.62 : 0.45;
    if (hitT <= tA) continue;
    float sc = 1.0 + tA * uD; vec2 Q = (uVP + (p - uVP) * sc) / uG; // (squares, at that level)
    vec2 g = abs(vec2(fieldAt(Q + vec2(0.5, 0.0)).r - fieldAt(Q - vec2(0.5, 0.0)).r, fieldAt(Q + vec2(0.0, 0.5)).r - fieldAt(Q - vec2(0.0, 0.5)).r));
    float ry = (g.x + 0.02) / (g.x + g.y + 0.04); float wy = smoothstep(0.15, 0.45, ry); float wx = smoothstep(0.15, 0.45, 1.0 - ry);
    float pq = pw * sc / uG; vec3 c = vec3(0.0);
    Q += uStone; // traffic lanes use route coordinates after sampling the local wall gradient
    if (wy > 0.0) c += laneAt(Q, fl, 0.0, tr, tt.y, pq) * wy;
    if (wx > 0.0) c += laneAt(Q.yx, fl, 1.0, tr, tt.y, pq) * wx;
    e += c * I * (0.75 + 0.125 * fl);
  }
  return e;
}
// searchlights at night: from the bottom, one in some of the cells of 20 squares round the eye, each sweeping to and fro
// at its own pace, rising to a third of the way up, fading up the beam. uAlive2.z: Beams (how many, how bright)
vec3 beamsAt(vec2 p, float hitT) {
  float bm = uAlive2.z * smoothstep(0.3, 0.8, uNight); if (bm <= 0.0) return vec3(0.0);
  float sum = 0.0; vec2 c0 = floor((uVP / uG + uStone) / 16.0); float w0 = 0.18 * uG / (1.0 + uD);
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec2 cc = c0 + vec2(float(i), float(j)); float h1 = hA(cc.x * 12.9 + cc.y * 78.2 + 5.0);
    if (h1 > 0.25 + 0.45 * uAlive2.z) continue;
    float h2 = hA(h1 * 37.0 + 1.0); float h3 = hA(h2 * 53.0 + 2.0); float h4 = hA(h3 * 71.0 + 3.0);
    vec2 O = (cc + 0.15 + 0.7 * vec2(h2, h3)) * 16.0 - uStone; // (squares, on the bottom)
    float an = h4 * 6.2832 + 0.9 * sin(uT * (0.12 + 0.2 * h2) + h3 * 6.2832);
    float Lh = 9.0 + 4.0 * sin(uT * (0.07 + 0.1 * h3) + h4 * 6.2832);
    vec2 A = uVP + (O * uG - uVP) / (1.0 + uD); vec2 B = uVP + ((O + vec2(cos(an), sin(an)) * Lh) * uG - uVP) / (1.0 + 0.3 * uD);
    vec2 ab = B - A; float t = clamp(dot(p - A, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
    if (hitT <= 1.0 - 0.7 * t) continue; // (a wall stands before it)
    float w = mix(w0, 2.0 * uG / (1.0 + 0.3 * uD), t); vec2 dd = p - A - ab * t;
    sum += exp(-dot(dd, dd) / (w * w)) * (1.0 - smoothstep(0.55, 1.0, t)) * (0.4 + 0.6 * (1.0 - t)) * sqrt(w0 / w);
  }
  return vec3(0.7, 0.82, 1.0) * sum * bm * 0.8;
}
void main() {
  vec2 p = uRect.xy + vUV * uRect.zw;
  if (uRise == 1) p = uVP + (p - uVP) / (1.0 + uD); // (10 Dec 2026: Rise: from the highest top's plane, as the drawing)
  float m0 = textureGrad(uB, tileUV(vUV), dFdx(vUV), dFdy(vUV)).g;
  vec2 uG0 = uvOf(uVP + (p - uVP) * (1.0 + uD)); vec2 gx = dFdx(uG0), gy = dFdy(uG0);
  vec2 gq = (uVP + (p - uVP) * (1.0 + uD) + uStone * uG - uGr.xy) / uGr.zw; vec2 qx = dFdx(gq), qy = dFdy(gq);
  float pw = max(length(dFdx(p)), length(dFdy(p))); // (11 Dec 2026: map units a screen dot, at the top)
  ivec2 bsz = textureSize(uBake, 0); vec2 bc = gl_FragCoord.xy * uBakeK;
  if (uStale == 1) {
    // (10 Dec 2026, Glinn: "Jittery when moving") the drawing kept from the view before, while the one of this view is
    // drawn: where what this dot shows was in it. That hangs on how deep it lies, which the drawing itself says: from a
    // first guess (Drop: the top; Rise: the ground), twice over
    float ts = uRise == 1 ? 1.0 : 0.0;
    for (int i = 0; i < 3; i++) {
      vec2 Hm = p + (p - uVP) * uD * ts;
      vec2 pO = (Hm + uOld.xy * uOld.z * ts) / (1.0 + uOld.z * ts);
      if (uRise == 1) pO = uOld.xy + (pO - uOld.xy) * (1.0 + uOld.z);
      bc = (uOldM * vec3(pO, 1.0)).xy;
      if (i == 2) break;
      ivec2 q = clamp(ivec2(floor(bc)), ivec2(0), bsz - ivec2(1)); highp uvec4 pixel = texelFetch(uBake, q, 0); vec4 q1 = bakeDetail(pixel); float qa = bakeColor(pixel).a;
      ts = q1.g > 0.9 && (uRise == 1 || qa > 0.5) ? 1.0 : min(1.0, (floor(qa * 255.0 + 0.5) * 256.0 + floor(q1.r * 255.0 + 0.5)) / 65535.0); // (10 Dec 2026: the roof beside a rim is at the top: its depth is 0)
    }
  }
  ivec2 bn = clamp(ivec2(floor(bc)), ivec2(0), bsz - ivec2(1));
  highp uvec4 pixel = texelFetch(uBake, bn, 0); vec4 c0 = bakeColor(pixel); vec4 c1 = bakeDetail(pixel);
  float kind = c1.g;
  bool roofT = uRise == 0 && kind > 0.9 && c0.a < 0.5; // (10 Dec 2026: the roof beside a Drop's rim: its shade)
  float hitT = kind > 0.9 ? 2.0 : (floor(c0.a * 255.0 + 0.5) * 256.0 + floor(c1.r * 255.0 + 0.5)) / 65535.0;
  vec2 P2 = p / uG; vec2 vp = uVP / uG; float hT = min(hitT, 1.0);
  vec2 H = P2 + (P2 - vp) * uD * hT; float z = hT * uZ;
  vec2 Hx = dFdx(H), Hy = dFdy(H); float zx = dFdx(z), zy = dFdy(z);
  if (uRise == 0 && (m0 < 0.3) != roofT) discard; // (the roof where the drawing has none of it, or the pit where it has the roof: nothing)
  vec2 uS = uvQ(H); vec2 sx = dFdx(uS), sy = dFdy(uS); // (10 Dec 2026: a rise's top: the picture there, how fast it runs)
  if (kind > 0.9 && (uRise == 1 || roofT)) { // (10 Dec 2026) Rise: the ground is the map itself: only a rise's shadow, laid over it; and the roof beside a Drop's rim: its shade
    if (uGlowOnly == 1) { o = vec4(0.0); return; }
    vec2 b = bc - 0.5; ivec2 b0 = ivec2(floor(b)); vec2 bf = b - vec2(b0); float ls = 0.0; float wsum = 0.0;
    for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
      ivec2 c = clamp(b0 + ivec2(i, j), ivec2(0), bsz - ivec2(1));
      highp uvec4 pixel = texelFetch(uBake, c, 0); vec4 t0 = bakeColor(pixel);
      if (bakeDetail(pixel).g > 0.9 && (uRise == 1 || t0.a < 0.5)) { float w = (i == 1 ? bf.x : 1.0 - bf.x) * (j == 1 ? bf.y : 1.0 - bf.y) + 1e-4; ls += dot(t0.rgb, vec3(0.3, 0.59, 0.11)) * 2.0 * w; wsum += w; }
    }
    float lr = wsum > 0.0 ? ls / wsum : 1.0; float sa = clamp(1.0 - lr, 0.0, 0.85);
    o = vec4(max(uLook * (vec3(0.012, 0.02, 0.04) * sa + vec3(1.0, 0.95, 0.85) * max(lr - 1.0, 0.0) * 0.55), 0.0), sa); return; // (10 Dec 2026: more than the map's own light: a rim's edge in the sun, laid on as light)
  }
  if (uRise == 1 && kind > 0.7) { // (10 Dec 2026, Glinn: "the top floats") a rise's top or a slope's bank: the map picture there, standing up, in the light the drawing found
    if (uGlowOnly == 1) { o = vec4(0.0); return; }
    vec2 b = bc - 0.5; ivec2 b0 = ivec2(floor(b)); vec2 bf = b - vec2(b0); vec3 ls = vec3(0.0); float wsum = 0.0;
    for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
      ivec2 c = clamp(b0 + ivec2(i, j), ivec2(0), bsz - ivec2(1)); highp uvec4 pixel = texelFetch(uBake, c, 0); float kc = bakeDetail(pixel).g;
      if (kc > 0.7 && kc < 0.9) { float w = (i == 1 ? bf.x : 1.0 - bf.x) * (j == 1 ? bf.y : 1.0 - bf.y) + 1e-4; ls += bakeColor(pixel).rgb * w; wsum += w; }
    }
    vec3 lt = (wsum > 0.0 ? ls / wsum : c0.rgb) * 2.0;
    vec3 tc = picAt(uS, sx, sy) * lt; // (10 Dec 2026: from the drawing's sharp tiles where they are)
    o = vec4(max(uLook * tc + uLookOff, 0.0), 1.0); return;
  }
  bool gOnly = uBelow == 3 && uHasG == 1;
  vec3 avg = gOnly ? textureLod(uGround, vec2(0.5), 14.0).rgb : textureLod(uPic, vec2(0.5), 14.0).rgb;
  vec3 hz = hazeOf(avg);
  vec3 col; float glow = 0.0; vec3 emi = vec3(0.0); float cov = 1.0; // (emi: what shines by itself at the bottom; cov: a slope's bank, fading at its foot)
  if (kind < 0.25) {
    vec2 b = bc - 0.5; ivec2 b0 = ivec2(floor(b)); vec2 bf = b - vec2(b0); vec3 acc = vec3(0.0); float ga = 0.0; float cv = 0.0; float wsum = 0.0;
    for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
      ivec2 c = clamp(b0 + ivec2(i, j), ivec2(0), bsz - ivec2(1)); highp uvec4 pixel = texelFetch(uBake, c, 0); vec4 a1 = bakeDetail(pixel);
      if (a1.g < 0.25) {
        vec4 sample0 = bakeColor(pixel);
        float w = (i == 1 ? bf.x : 1.0 - bf.x) * (j == 1 ? bf.y : 1.0 - bf.y) + 1e-4;
        // Suppress bleeding between overlapping ledges while retaining smooth sloping faces.
        float dz = abs((sample0.a - c0.a) * 256.0 + a1.r - c1.r) * (uZ / 257.0);
        w *= 1.0 - 0.92 * smoothstep(0.32, 1.25, dz);
        acc += sample0.rgb * w; ga += a1.b * w; cv += a1.a * w; wsum += w;
      }
    }
    col = wsum > 0.0 ? acc / wsum : c0.rgb; glow = wsum > 0.0 ? ga / wsum : c1.b; cov = wsum > 0.0 ? cv / wsum : c1.a;
  } else if (kind < 0.75) {
    // water or lava falling: its picture, moving down, in the light the drawing found there
    vec2 e = vec2(0.3, 0.0);
    vec2 n = vec2(fieldAt(H + e.xy).r - fieldAt(H - e.xy).r, fieldAt(H + e.yx).r - fieldAt(H - e.yx).r);
    n = length(n) > 0.001 ? normalize(n) : normalize(P2 - vp + vec2(1e-4));
    if (abs(n.x) > 0.92) n = vec2(sign(n.x), 0.0); else if (abs(n.y) > 0.92) n = vec2(0.0, sign(n.y));
    vec2 tg = vec2(-n.y, n.x); float al = dot(H + uStone, tg);
    int wk = slotK(idAt(H).y); vec4 ws = uSlot[wk]; int wq = int(ws.z + 0.5); float wS = max(0.25, ws.x);
    vec2 wuv = vec2(al / wS, z / (wS * 3.0) - fract(uT * (wq == 1 ? 0.35 : 0.08)));
    col = ws.w > 0.5 ? textureGrad(uWallT, vec3(wuv, float(wk)), vec2(dot(Hx, tg), zx / 3.0) / wS, vec2(dot(Hy, tg), zy / 3.0) / wS).rgb : vec3(0.3, 0.45, 0.55);
    vec3 lt = c0.rgb * 2.0;
    if (wq == 1) { float fo = fbm(vec2(al * 1.6, z * 0.25 - uT * 1.2)); col = mix(col, vec3(0.88, 0.93, 0.97), smoothstep(0.55, 0.8, fo) * 0.55 + 0.35 * (1.0 - smoothstep(0.0, 0.5, z))); col *= lt; }
    else col *= max(lt, vec3(0.9)) * 1.15; // (lava glows)
    col = mix(col, hz, smoothstep(0.15, 1.0, hitT) * (wq == 2 ? 0.25 : uBelow == 2 ? 0.6 : 0.42));
  } else {
    // the bottom, in its light
    vec2 G = uVP + (p - uVP) * (1.0 + uD); vec3 lt = c0.rgb * 2.0;
    if (uScene > 0) {
      vec2 q = G / uG; vec3 Lb = lt * 1.55; float sv = clamp((dot(lt, vec3(0.3, 0.59, 0.11)) - 0.62) / 0.33, 0.0, 1.0); float ds = max(fieldAt(q).r, 0.0);
      if (uScene == 1) col = streetsAt((uRect.xy + tileUV(uvQ(q)) * uRect.zw) / uG, Lb, sv, ds, emi);
      else if (uScene == 2) col = seaAt(q + uStone, ds, Lb, sv, emi);
      else if (uScene == 3) col = lavaAt(q + uStone, ds, Lb, emi);
      else if (uScene == 4) col = cloudsAt(q + uStone, sv);
      else col = voidAt(q + uStone, emi);
      float hk = uScene == 4 ? 0.0 : 0.08 + 0.22 * smoothstep(0.0, 1.5, uD);
      col = mix(col, hz, hk); emi *= 1.0 - hk * 0.6; col += emi;
    } else if (uBelow == 0 || uBelow == 3) {
      // (11 Dec 2026) alive: warm air bends the picture a little (slow noise, more over its lights), it is softer the
      // deeper it lies, and its lights live (aliveAt), each copy round the map its own way and a little tinted
      bool alive = uAlive.x > 0.0 && !gOnly; vec2 uw = uG0; float sf = 1.0;
      if (alive) {
        vec2 q = G / uG + uStone; float tA = uT * 0.35;
        float heat = dot(textureGrad(uLit, 1.0 - abs(mod(tileUV(uG0), 2.0) - 1.0), gx * 8.0, gy * 8.0).rgb, vec3(0.33));
        vec2 wv = vec2(fn3(vec3(q * 1.3, tA)), fn3(vec3(q * 1.3 + 23.7, tA + 11.3))) - 0.5;
        uw = uvOf(G + wv * uG * uAlive.x * uAlive.w * (0.05 + 0.12 * heat)); sf = uAlive.y; // (Haze: how much the air bends it)
      }
      uG0 = tileUV(uG0);
      vec2 m2 = mod(tileUV(uw), 2.0); vec2 um = 1.0 - abs(m2 - 1.0); // (beyond the picture: the picture mirrored; with a Ground: the Ground)
      float out_ = clamp(max(max(-uG0.x, uG0.x - 1.0), max(-uG0.y, uG0.y - 1.0)) * 8.0, 0.0, 1.0);
      vec4 pc = textureGrad(uPic, um, gx * sf, gy * sf);
      if (alive) {
        float life = uAlive.x; vec2 cl = floor(uG0); ivec2 ls = textureSize(uLit, 0);
        float kb = floor(texelFetch(uLit, clamp(ivec2(um * vec2(ls)), ivec2(0), ls - ivec2(1)), 0).a * 255.0 + 0.5);
        vec3 lc = textureGrad(uLit, um, gx, gy).rgb; float lk = max(lc.r, max(lc.g, lc.b)); // (the light here: its colour times how much it is one)
        vec3 tint; float on = kb > 0.5 ? aliveAt(kb, cl, uT, tint) : 1.0;
        if (cl.x != 0.0 || cl.y != 0.0) pc.rgb *= 1.0 + (vec3(hA(cl.x * 3.1 + cl.y * 7.7), hA(cl.x * 5.3 + cl.y * 2.9 + 1.0), hA(cl.x * 1.7 + cl.y * 4.3 + 2.0)) - 0.5) * 0.08 * life;
        vec3 lp = pc.rgb * lk; float gw = uAlive.z; // (the light as painted; Glow: how much they shine)
        pc.rgb *= 1.0 - lk * (1.0 - on) * (0.25 + 0.65 * uNight); // (off: as dark as what lies round it)
        emi += (tint.x < 0.0 ? vec3(1.0, 0.08, 0.04) * lk : lp * tint) * on * life * gw * (0.2 + 0.6 * uNight); // (on: it shines as painted through the dark, at night more)
        emi += pc.rgb * smoothstep(0.1, 0.55, dot(pc.rgb, vec3(0.3, 0.59, 0.11))) * life * gw * uNight * 0.5; // (at night what is bright in the picture shines a little too: the lights sit in a lit city, not on black)
        emi += textureGrad(uLit, um, gx * 10.0, gy * 10.0).rgb * life * gw * (0.5 + 0.5 * gw) * uNight * (0.12 + 0.03 * sin(uT * 0.7 + dot(cl, vec2(1.7, 2.3)))); // (and their halo)
        if (kb > 45.5 && kb < 90.5 && uAlive2.y > 0.0) { // (a lit street: cars along it; the way it runs mirrored with the copy)
          float an = (kb - 46.0) / 44.0 * 3.14159265; vec2 mg = mod(uG0, 2.0);
          vec2 dir = vec2(cos(an) * (mg.x < 1.0 ? 1.0 : -1.0), sin(an) * (mg.y < 1.0 ? 1.0 : -1.0));
          emi += streetCars(G / uG + uStone, dir, pw * (1.0 + uD) / uG, uAlive2.w, uAlive2.y) * smoothstep(0.04, 0.25, lk) * (0.5 + 0.5 * gw) * (0.3 + 0.7 * uNight);
        }
      }
      if (uHasG == 1) { vec3 gc = textureGrad(uGround, gq, qx, qy).rgb; col = gOnly ? gc : mix(gc, pc.rgb, pc.a * (1.0 - out_)); out_ = 0.0; }
      else col = pc.rgb;
      col *= lt * mix(1.0, 0.75, smoothstep(0.0, 1.2, uD));
      float hk = 0.12 + 0.3 * smoothstep(0.0, 1.5, uD) + 0.4 * out_;
      col = mix(col, hz, hk); emi *= 1.0 - hk * 0.6; col += emi;
    } else if (uBelow == 1) col = hz;
    else {
      float k1 = fbm((G / uG + uStone) / 9.0 + vec2(uT * 0.004, uT * 0.0025)); float k2 = fbm((G / uG + uStone) / 3.5 - vec2(uT * 0.006, 0.0));
      col = mix(vec3(0.5, 0.58, 0.72), vec3(0.96, 0.97, 1.0), smoothstep(0.38, 0.72, k1 * 0.7 + k2 * 0.3));
      col *= mix(vec3(1.0), lt, 0.6);
      col = mix(col, hz, 0.25);
    }
  }
  // what floats between, the deepest first: the fog's layers below the AVs, the AVs (9 Dec 2026: over a cyber city's
  // streets), the layers above. gc: what shines, for the night's glow
  vec3 gc = kind < 0.25 ? col * glow : emi;
  float fT; vec3 fF, fE; fogOf(p, hitT, avg, 0.37, 2.0, fT, fF, fE);
  col = col * fT + fF; gc = gc * fT + fE;
  vec3 La = uSunC * 0.5 + uSkyC * 0.6;
  if (uAlive.x > 0.0) { vec3 ea = (airAt(p, hitT, pw) + beamsAt(p, hitT)) * (0.5 + 0.5 * uAlive.z); col += ea; gc += ea; } // (11 Dec 2026: alive: the air traffic and the searchlights)
  for (int j = 0; j < 2; j++) {
    if (j >= uFlyN) break; if (hitT <= uFlyA[j].x) continue;
    vec3 e2 = vec3(0.0); vec4 fo = flyerAt(p, j, e2, La);
    col = col * (1.0 - fo.a) + fo.rgb + e2; gc = gc * (1.0 - fo.a) + e2;
  }
  fogOf(p, hitT, avg, -1.0, 0.37, fT, fF, fE);
  col = col * fT + fF; gc = gc * fT + fE;
  float a = (uRise == 1 ? 1.0 : smoothstep(0.3, 0.9, m0)) * cov; // (10 Dec 2026: to 0.9, before 0.6: a softer edge. The walls are dark under the rim now, and the mask's steps showed against a bright floor)
  if (uGlowOnly == 1) { o = vec4(max(uLook * gc, 0.0) * a, a); return; }
  o = vec4(max(uLook * col + uLookOff, 0.0) * a, a);
}`;
  // (9 Dec 2026, Glinn: "premade Grounds") the Ground's scene, under and around the map, flat: the same scenes as Drop's
  // far below (DSCN), where the map picture is not (uPicR: where it lies). uGF: how far from the map (squares; a drawn
  // map: from its floors), and in the Ground's city whether a spot is a roof (g), two cells a square (uGFR: where it
  // lies, squares, and 1 / its size). uRect here: the view
  const GFS = `#version 300 es
precision highp float;
${DROP_COMMON}
uniform mat3 uLook; uniform vec3 uLookOff; uniform int uGlowOnly; uniform float uBright; // (10 Dec 2026: Brightness, of what is lit)
uniform vec4 uPicR; uniform sampler2D uGF; uniform vec4 uGFR;
out vec4 o;
${DFOG}
float sceneField(vec2 q) { q = mix(q, (uPicR.xy + tileUV((q*uG-uPicR.xy)/uPicR.zw)*uPicR.zw)/uG, uRepeat); return texture(uGF, (q - uGFR.xy) * uGFR.zw).r; }
${DSCN}
void main() {
  vec2 p = uRect.xy + vUV * uRect.zw; vec2 q = p / uG;
  vec2 puv = tileUV((p - uPicR.xy) / uPicR.zw);
  float pa = puv.x >= 0.0 && puv.y >= 0.0 && puv.x <= 1.0 && puv.y <= 1.0 ? textureGrad(uPic, puv, dFdx(p)/uPicR.zw, dFdy(p)/uPicR.zw).a : 0.0;
  float a = 1.0 - smoothstep(0.45, 0.95, pa);
  if (a < 0.004) discard;
  q = mix(q, (uPicR.xy + puv * uPicR.zw) / uG, uRepeat);
  vec4 gf = texture(uGF, (q - uGFR.xy) * uGFR.zw); float ds = max(gf.r, 0.0);
  vec3 lt = (uSunC * max(-uSun.z, 0.0) + uSkyC * 0.5) * 0.62; vec3 Lb = lt * 1.55;
  vec3 em = vec3(0.0); vec3 col;
  if (uScene == 1) col = gf.g > 0.5 ? roofAt(q, Lb, -gf.r, em) : streetsAt(q, Lb, 1.0, ds, em);
  else if (uScene == 2) col = seaAt(p / uG + uStone, ds, Lb, 1.0, em);
  else if (uScene == 3) col = lavaAt(p / uG + uStone, ds, Lb, em);
  else if (uScene == 4) { // (the map's shadow on the clouds below it)
    col = cloudsAt(p / uG + uStone, 1.0) * 0.9;
    float sh = 1.0 - smoothstep(-0.6, 2.2, sceneField(q + uSun.xy / max(-uSun.z, 0.35) * 2.5)); // (soft: from how far the map is)
    col *= 1.0 - 0.4 * sh * (1.0 - uNight);
  }
  else col = voidAt(p / uG + uStone, em);
  if (uScene == 1) { // (past the city's edge it goes on in the haze)
    vec2 lo = uGFR.xy; vec2 hi = uGFR.xy + 1.0 / uGFR.zw; vec2 dd = min(q - lo, hi - q); float inG = smoothstep(0.0, 8.0, min(dd.x, dd.y));
    vec3 hz = uNight > 0.5 ? (uNeon == 1 ? vec3(0.045, 0.025, 0.07) : vec3(0.04, 0.035, 0.03)) : uSkyC * 0.45 + uSunC * max(-uSun.z, 0.0) * 0.15;
    col = mix(hz, col, inG); em *= inG;
  }
  col *= uBright; // (what shines stays as bright)
  col += em;
  vec3 La = uSunC * 0.5 + uSkyC * 0.6;
  for (int j = 0; j < 2; j++) {
    if (j >= uFlyN) break;
    vec3 e2 = vec3(0.0); vec4 fo = flyerAt(p, j, e2, La);
    col = col * (1.0 - fo.a) + fo.rgb + e2; em = em * (1.0 - fo.a) + e2;
  }
  if (uGlowOnly == 1) { o = vec4(max(uLook * em, 0.0) * a, a); return; }
  o = vec4(max(uLook * col + uLookOff, 0.0) * a, a);
}`;
  // ---- the blades
  const BVS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aUV;    // along the blade 0..1, across it -1..1
layout(location = 1) in vec2 aRoot;  // where it stands, map units
layout(location = 2) in vec4 aRnd;
layout(location = 3) in vec4 aCol;   // its colour, and how long this kind of grass is (below zero: a colour of its own, see show)
uniform mat3 uMat; uniform vec2 uView, uWind;
uniform float uG, uT, uGustT, uWindS, uLen, uWide, uCalm, uVary, uMaxA, uDot;
out vec3 vCol; out float vA, vLean; out vec2 vUV;
${NOISE}
void main() {
  vec2 q = aRoot / uG;
  float along = dot(q, uWind), across = dot(q, vec2(-uWind.y, uWind.x));
  float g = smoothstep(0.36, 0.66, fbm(vec2(along * 0.26 - uGustT * 0.5, across * 0.2)));       // gusts and lulls, running downwind
  float fine = vn(vec2(along * 2.4 - uGustT * 2.4, across * 1.7));
  float gust = (0.04 + 0.96 * g * (0.5 + 0.5 * fine)) * uWindS * 1.25 * mix(0.7, 1.15, aRnd.x);
  // (Beta 3.46) between the gusts the grass does not vanish: some blades stay up a little, more of them in a
  // stronger wind (Glinn: nothing at all between the gusts is too hard a contrast)
  float calm = uCalm * clamp(uWindS / 1.5, 0.25, 1.0) * mix(0.3, 1.0, aRnd.w);
  float lean = clamp(max(gust, calm), 0.0, 1.0);
  // (Beta 3.43) grass in a colour of its own (wheat on a meadow) is a field one must always see: it never lies quite
  // unseen, as blades in the floor's own colour do when the wind drops
  float show = mix(lean, max(lean, 0.5), step(aCol.a, 0.0));
  float L = abs(aCol.a) * uLen * mix(0.7, 1.3, aRnd.y) * (0.10 + 0.90 * show);                  // stretch
  float wa = atan(uWind.y, uWind.x) + (aRnd.z - 0.5) * 0.9 + 0.32 * sin(uT * (2.2 + 2.5 * aRnd.w) + aRnd.x * 40.0) * (0.35 + 0.65 * lean); // sway
  float a0 = aRnd.z * 6.2832;                                                                    // (upright: it points anywhere)
  vec2 dir = normalize(mix(vec2(cos(a0), sin(a0)), vec2(cos(wa), sin(wa)), smoothstep(0.02, 0.45, lean)));
  float u = aUV.x; float leaf = 2.3 * pow(u, 0.4) * pow(1.0 - u, 1.1);                           // (widest near the root, a long tip)
  float w = uWide * mix(0.8, 1.25, aRnd.y) * leaf;
  float fat = max(w, 0.75 * uDot * leaf); float keep = w / max(fat, 1e-6);                      // (never under a dot and a half wide: fainter then)
  vec2 p = aRoot + dir * (u * L) + vec2(-dir.y, dir.x) * (aUV.y * fat + (aRnd.w > 0.5 ? 1.0 : -1.0) * 0.22 * L * u * u);
  vec2 c = (uMat * vec3(p, 1.0)).xy;
  gl_Position = vec4(c.x / uView.x * 2.0 - 1.0, 1.0 - c.y / uView.y * 2.0, 0.0, 1.0);
  // (Colour variety: lighter and darker, yellower and bluer. XA10: up to 100 % as it was; above that the colours swing
  // four times as far by 200 % and the bright blades get brighter, while the darkest blade stays as dark as at 100 %)
  float v1 = min(uVary, 1.0), vx = max(uVary - 1.0, 0.0);
  float br = mix(1.0 - 0.6 * v1, 1.0 + 0.6 * v1 + 0.3 * vx, aRnd.x);
  vec3 tint = max(vec3(0.15), vec3(1.0) + (vec3(1.14, 1.0, 0.78) - 1.0) * ((aRnd.z - 0.5) * 1.6 * v1 * (1.0 + 3.0 * vx)));
  vCol = aCol.rgb * br * tint; vLean = lean; vUV = aUV;
  vA = (0.03 + 0.97 * smoothstep(0.04, 0.6, show)) * uMaxA * mix(1.0, keep, 0.6);                // the more wind, the more it shows
}`;
  const BFS = `#version 300 es
precision highp float;
in vec3 vCol; in float vA, vLean; in vec2 vUV; out vec4 o;
uniform mat3 uLook; uniform vec3 uLookOff;
void main() {
  float a = vA * (1.0 - smoothstep(0.5, 1.0, abs(vUV.y)));
  vec3 c = max(uLook * (vCol * mix(0.68, 1.0, vUV.x) * (1.0 + 0.38 * vLean * vUV.x)) + uLookOff, 0.0);
  o = vec4(c * a, a);
}`;
  function sameGrass(was, md, td) {
    for (let i = 0; i < md.length; i += 4) {
      if (was.md[i + 2] !== md[i + 2]) return false;
      if (md[i + 2] < 40) continue;
      // Water and lava can cover grass. A tint can also change its colour.
      if (was.md[i] !== md[i] || was.md[i + 1] !== md[i + 1]
          || was.td[i] !== td[i] || was.td[i + 1] !== td[i + 1] || was.td[i + 2] !== td[i + 2]) return false;
    }
    return true;
  }
  // (WC2) is the floor under the grass (md: blue) the same in both pictures? A picture made again differs a little
  // everywhere (it is packed anew), so a dot counts only when it is clearly another colour, and a few may
  function sameFloor(a, b, md) {
    if (!a || !b || a.length !== b.length) return false;
    let grass = 0; let off = 0;
    for (let i = 0; i < md.length; i += 4) {
      if (md[i + 2] <= 40) continue;
      grass++;
      if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 36) off++;
    }
    return off <= Math.max(4, grass * 0.002);
  }
  const stats = { made: 0, kept: 0, grown: 0, bladesKept: 0, lost: 0, ms: {} }; // (for the self-test: living maps read anew or kept, grass grown or kept, contexts lost)
  const GONE_MS = 4000; // a lost context not given back in this time: the layer is made anew
  const SEG = 6; // (a blade: six pieces along it)
  const TALL = 630; const SHORT = 225; const MAX = 600000; // blades a square at the most (Grass at its top; fewer where the grass thins out at a soft edge), and on a map
  const ATTRS = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' };
  const supported = () => typeof Trees === 'object' && Trees.supported();
  const image = (url) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(`picture ${url}`)); i.src = url; });
  // (WC2) a drawn map's picture and its living map as the graphics card takes them at once: unpacked beforehand, off
  // the screen's own thread, with their colours as they are. A picture element was unpacked again at its first use,
  // on the spot: 30 ms to send it to the card and 30 ms to read its colours, for a 40 x 30 map. The layer lets
  // them go as soon as it has taken what it needs (source)
  const bitmap = (url) => image(url).then((i) => (typeof createImageBitmap === 'function' ? createImageBitmap(i, { premultiplyAlpha: 'none' }).catch(() => i) : i));
  // (Beta 3.65: the map picture is asked for again at every stroke painted: the one last loaded is kept, so the layer
  // can tell that it is the same picture and need not send it to the graphics card again)
  let lastPic = null;
  const picture = (url) => { if (lastPic && lastPic.url === url) return lastPic.p; const p = image(url); lastPic = { url, p }; p.catch(() => { if (lastPic && lastPic.url === url) lastPic = null; }); return p; };
  const sizeOf = (x) => [x.naturalWidth || x.videoWidth || x.width || 0, x.naturalHeight || x.videoHeight || x.height || 0]; // (a picture, a video or a canvas)
  // a picture or video on the page, once it can be drawn
  const ready = (el) => new Promise((res, rej) => {
    if (!el) { rej(new Error('no map picture')); return; }
    const ok = () => (el.tagName === 'VIDEO' ? el.readyState >= 2 && el.videoWidth > 0 : el.complete && el.naturalWidth > 0);
    if (ok()) { res(el); return; }
    const done = () => { clearTimeout(t); el.removeEventListener('load', done); el.removeEventListener('loadeddata', done); if (ok()) res(el); else rej(new Error('the map picture did not load')); };
    const t = setTimeout(done, 10000);
    el.addEventListener('load', done); el.addEventListener('loadeddata', done);
  });
  const plane = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return { c, g: c.getContext('2d', { willReadFrequently: true }) }; };
  // Beta 3.58: the grass areas painted in Effects → Paint as a living map (a b over c d, as oldschool.js bakes it):
  // a = blue where the grass stands (its edge soft, so the blades thin out and get shorter there), d = the colour picked
  // for an area (black: the map's own colour under it). Every area is drawn on its own first, so that its Erase strokes
  // take away only its own grass.
  //   o: { pic (the map picture: a url, or an img or video on the page), baked (an Oldschool map's living map: a url,
  //        or null), regions [{ strokes, color }], x, y, w, h (where the picture lies, map units), g (a square), P,
  //        turn (degrees the picture is turned about its centre: the strokes, which lie on the table, are drawn into
  //        the picture's own space; 5 Dec 2026) }
  // → a promise of { pic, mask, P } (P: the picture's dots a square)
  // (7 Dec 2026, Glinn's sketch: the map → "a blurred version where the bright colored parts are made more visible" → both
  // together) The map's own lights: a small picture of the map (10 dots a square, at most 384 across) in which a dot
  // counts by how much brighter it is than what lies round it (over 6 squares), how bright it is at all and how
  // colourful; nothing counts where the surroundings are bright themselves (a map by day stays as it is). That, blurred
  // over 1.3 squares and 1.6 times as far up and down, and moved 0.6 squares down the picture (as a light's streak runs
  // towards the viewer), times 3.2: what a wet floor at Reflection 40 % adds to itself. The boost comes before the blur:
  // a small sign averaged with the dark round it first would be gone. All in numbers with fractions, so nothing is cut
  // off or stepped before the last line. (The picture's own down: a turned picture's glow turns with it.)
  function makeGlow(pic, pw, ph, P) {
    const sqx = pw / Math.max(1, P); const sqy = ph / Math.max(1, P);
    const d = Math.max(2, Math.min(10, 384 / Math.max(1, sqx, sqy))); // (dots a square; at 14 and 512 it took 68 ms on the alley map)
    const w = Math.max(4, Math.round(sqx * d)); const h = Math.max(4, Math.round(sqy * d)); const n = w * h;
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(pic, 0, 0, w, h);
    const im = g.getImageData(0, 0, w, h); const px = im.data;
    // a blur: two runs of a box, across and down (a soft hill about as wide as the box's half; three runs took half as long again)
    const box = (a, r, across) => { const out = new Float32Array(n); const len = across ? w : h; const lines = across ? h : w; const step = across ? 1 : w; const win = 2 * r + 1;
      for (let l = 0; l < lines; l++) { const o0 = across ? l * w : l; let s = 0; for (let i = -r; i <= r; i++) s += a[o0 + Math.min(len - 1, Math.max(0, i)) * step];
        for (let i = 0; i < len; i++) { out[o0 + i * step] = s / win; s += a[o0 + Math.min(len - 1, i + r + 1) * step] - a[o0 + Math.max(0, i - r) * step]; } }
      return out; };
    const blur = (a, rx, ry) => { let o = a; for (let k = 0; k < 2; k++) { if (rx >= 1) o = box(o, rx, true); if (ry >= 1) o = box(o, ry, false); } return o; };
    const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const lumA = new Float32Array(n); for (let i = 0; i < n; i++) lumA[i] = (0.3 * px[i * 4] + 0.59 * px[i * 4 + 1] + 0.11 * px[i * 4 + 2]) / 255;
    const ra = Math.max(1, Math.round(6 * d)); const around = blur(lumA, ra, ra);
    const R = new Float32Array(n); const G = new Float32Array(n); const B = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const r = px[i * 4] / 255; const gg = px[i * 4 + 1] / 255; const b = px[i * 4 + 2] / 255;
      const mx = Math.max(r, gg, b); const sat = mx > 0 ? (mx - Math.min(r, gg, b)) / mx : 0; const al = around[i];
      const k = ss(0, 0.3, mx - 1.3 * al) * ss(0.3, 0.75, mx) * (0.3 + 1.4 * sat) * (1 - ss(0.45, 0.8, al));
      R[i] = r * k; G[i] = gg * k; B[i] = b * k;
    }
    const rx = Math.max(1, Math.round(1.3 * d)); const ry = Math.max(1, Math.round(1.3 * 1.6 * d)); const down = Math.round(0.6 * d);
    const Rb = blur(R, rx, ry); const Gb = blur(G, rx, ry); const Bb = blur(B, rx, ry);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; const j = Math.max(0, y - down) * w + x;
      px[i * 4] = Math.min(255, Rb[j] * 3.2 * 255); px[i * 4 + 1] = Math.min(255, Gb[j] * 3.2 * 255); px[i * 4 + 2] = Math.min(255, Bb[j] * 3.2 * 255); px[i * 4 + 3] = 255; }
    g.putImageData(im, 0, 0);
    return c;
  }
  // (11 Dec 2026, Glinn: "Add an option to toggle 'alive'. It turns the static tiled image into a slightly blury, light
  // flickering scene") Below Map, alive: the picture's own lights, found once (as makeGlow finds them for the wet floor):
  // a dot counts by how much brighter it is than what lies round it (over 4 squares), how bright and how colourful it is;
  // nothing counts where its surroundings are bright themselves (a pale roof by day is no light). Dots that touch are one
  // light, and each gets a byte (alpha) that says how it lives (DCS aliveAt):
  //   1–90 one over 1½ squares (a lit street, a shining puddle on a roof): it only breathes, and never goes off.
  //     1–45: a patch; 46–90: a lit street, long and narrow (three squares or more, its length over 2½ times its width):
  //     which way it runs, 0 to 180 degrees in 44 steps (cars flow along it, DCS streetAt)
  //   91–170 steady (it breathes), 171–210 a window (on and off, slowly), 211–235 neon (a buzz, drop-outs),
  //   236–250 a sign (it pulses, its colour shifts), 251–255 a red blinker (small lights only)
  // Colourful lights are more often neon or signs, white and warm ones windows. RGB: the light's colour at its brightest, times how much it is a
  // light. The same picture gives the same lights on both screens (seed). → { data (RGBA, the top row first), w, h, n }
  function blurF(a, w, h, rx, ry) {
    const n = w * h;
    const box = (src, r, across) => { const out = new Float32Array(n); const len = across ? w : h; const lines = across ? h : w; const step = across ? 1 : w; const win = 2 * r + 1;
      for (let l = 0; l < lines; l++) { const o0 = across ? l * w : l; let s = 0; for (let i = -r; i <= r; i++) s += src[o0 + Math.min(len - 1, Math.max(0, i)) * step];
        for (let i = 0; i < len; i++) { out[o0 + i * step] = s / win; s += src[o0 + Math.min(len - 1, i + r + 1) * step] - src[o0 + Math.max(0, i - r) * step]; } }
      return out; };
    let o = a; for (let k = 0; k < 2; k++) { if (rx >= 1) o = box(o, rx, true); if (ry >= 1) o = box(o, ry, false); } return o;
  }
  // (15 Dec 2026, Glinn: "more effects of the kind Ember glow") what the six new lights, Shimmer's Glints and Ripple's
  // Floor light react to, found on the processor once for a picture and a setting (not at every frame). keyPixels: the
  // picture small (d dots a square, at most 640 dots across) as hue, saturation, brightness
  const ssJ = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const hdJ = (a, b) => { const d = Math.abs(a - b); return Math.min(d, 1 - d); };
  function hsvOf(r, g, b) { const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const d = mx - mn; let h = 0; if (d > 1e-4) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h /= 6; if (h < 0) h += 1; } return [h, mx > 1e-4 ? d / mx : 0, mx]; }
  function hsvRgb(h, s, v) { const f = (n) => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)]; }
  function keyPixels(pic, pw, ph, P) {
    const sqx = pw / Math.max(1, P); const sqy = ph / Math.max(1, P);
    const d = Math.max(3, Math.min(12, 640 / Math.max(1, sqx, sqy)));
    const w = Math.max(4, Math.round(sqx * d)); const h = Math.max(4, Math.round(sqy * d)); const n = w * h;
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(pic, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data; c.width = c.height = 0;
    const H = new Float32Array(n); const S = new Float32Array(n); const V = new Float32Array(n); const L = new Float32Array(n);
    for (let i = 0; i < n; i++) { const r = px[i * 4] / 255; const gg = px[i * 4 + 1] / 255; const b = px[i * 4 + 2] / 255; const [hh, ss, vv] = hsvOf(r, gg, b); H[i] = hh; S[i] = ss; V[i] = vv; L[i] = 0.3 * r + 0.59 * gg + 0.11 * b; }
    return { w, h, d: w / sqx, px, H, S, V, L, auto: undefined };
  }
  // the map's strongest glowing colour, found by itself (the mock-up's autoKey): a histogram of the hues of what is
  // strongly coloured and bright, the strong and bright counting most. -1: nothing glows
  function autoHue(K) {
    if (K.auto !== undefined) return K.auto;
    const bins = new Float64Array(48); const n = K.H.length;
    for (let i = 0; i < n; i++) { const s = K.S[i]; const v = K.V[i]; if (s > 0.45 && v > 0.55) bins[Math.floor(K.H[i] * 48) % 48] += s * s * v * v * v; }
    let best = 0; let bi = 0; for (let k = 0; k < 48; k++) { const sum = bins[(k + 47) % 48] * 0.6 + bins[k] + bins[(k + 1) % 48] * 0.6; if (sum > best) { best = sum; bi = k; } }
    K.auto = best > n * 0.0004 ? (bi + 0.5) / 48 : -1;
    return K.auto;
  }
  // (15 Dec 2026, third round) for Void tendrils, where autoHue finds nothing: a faint glow (a dim rune circle) found the
  // same way with lower bars; -1 still when nothing is coloured at all
  function autoHueFaint(K) {
    if (K.autoF !== undefined) return K.autoF;
    const bins = new Float64Array(48); const n = K.H.length;
    for (let i = 0; i < n; i++) { const s = K.S[i]; const v = K.V[i]; if (s > 0.3 && v > 0.32) bins[Math.floor(K.H[i] * 48) % 48] += s * s * v * v * v; }
    let best = 0; let bi = 0; for (let k = 0; k < 48; k++) { const sum = bins[(k + 47) % 48] * 0.6 + bins[k] + bins[(k + 1) % 48] * 0.6; if (sum > best) { best = sum; bi = k; } }
    K.autoF = best > n * 0.0004 ? (bi + 0.5) / 48 : -1;
    return K.autoF;
  }
  // as glowOf, warmOf, neonOf and shine in the shader
  const glowJ = (K, i, hue, R) => { if (hue < 0) return 0; const w = 0.05 + 0.10 * R; const s0 = 0.50 - 0.28 * R; const b0 = 0.62 - 0.32 * R; return (1 - ssJ(w * 0.55, w, hdJ(K.H[i], hue))) * ssJ(s0, s0 + 0.25, K.S[i]) * ssJ(b0, b0 + 0.28, K.V[i]); };
  const warmJ = (K, i, R) => { const b0 = 0.80 - 0.28 * R; return (1 - ssJ(0.075, 0.115, hdJ(K.H[i], 0.075))) * ssJ(0.40, 0.62, K.S[i]) * ssJ(b0, b0 + 0.18, K.V[i]); };
  const neonJ = (K, i, R) => { const s0 = 0.72 - 0.2 * R; const b0 = 0.78 - 0.16 * R; return ssJ(s0, s0 + 0.18, K.S[i]) * ssJ(b0, b0 + 0.18, K.V[i]); };
  const shineJ = (K, i, around, R) => {
    const mx = K.V[i]; const s0 = 0.56 - 0.48 * R; const b0 = 0.58 - 0.48 * R;
    const colour = ssJ(s0, s0 + 0.36, K.S[i]) * ssJ(b0, b0 + 0.38, mx); const white = ssJ(0.90 - 0.28 * R, 0.97, mx);
    const pop = ssJ(0.20 - 0.14 * R, 0.36 - 0.16 * R, K.L[i] - around) * ssJ(0.55 - 0.25 * R, 0.80 - 0.20 * R, mx);
    return Math.max(colour, 0.85 * Math.max(white, pop));
  };
  // o: { smoke, wisps: { hue, range } | null, fire, flick, glint, floor: range | null, void: { hue, range } | null,
  // zap: range | null, code: the living map's new kinds (1 + which) at cw × ch }. → { k1, k2 (RGBA, K's size), vc, zc
  // ({ w, h, data }: a cell each) }
  const VOID_CELL = 0.8; const ZAP_CELL = 2.5; // squares
  function makeKeys(K, o) {
    const { w, h } = K; const n = w * h; const k1 = new Uint8Array(n * 4); let k2 = null; let warm = 0;
    const b8 = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
    for (let i = 0; i < n; i++) {
      if (o.smoke) k1[i * 4] = b8(glowJ(K, i, o.smoke.hue, o.smoke.range));
      if (o.wisps) k1[i * 4 + 1] = b8(glowJ(K, i, o.wisps.hue, o.wisps.range));
      if (o.fire != null) { const v = warmJ(K, i, o.fire); k1[i * 4 + 2] = b8(v); if (v > warm) warm = v; }
    }
    let neon = null;
    if (o.flick != null) { // each light (dots of a sign that touch) its own number, and every dot that of the nearest light
      neon = new Float32Array(n); for (let i = 0; i < n; i++) neon[i] = neonJ(K, i, o.flick);
      // (15 Dec 2026, Glinn, Picks up high: the light on the floor blew out) a sign stands out from what is round it; light
      // lying soft and wide on a surface (a pool, a reflection) counts only a little, as the shader's neon
      { const rA = Math.max(1, Math.round(0.35 * K.d)); const ar = blurF(K.L, w, h, rA, rA); for (let i = 0; i < n; i++) neon[i] *= 0.03 + 0.97 * ssJ(0.06, 0.2, K.L[i] - ar[i]); } // (15 Dec 2026, his alley map: stricter, a pool on the floor is smooth, a tube is not)
      // (15 Dec 2026, Glinn: "the neon flickers are broken") a sign's strokes that lie close together are one light: what
      // glows, widened a little, is labelled (one sign was many lights, each stuttering its own way, in blocks)
      const rB = Math.max(1, Math.round(0.4 * K.d)); const m0 = new Uint8Array(n); for (let i = 0; i < n; i++) m0[i] = neon[i] >= 0.3 ? 1 : 0;
      const m1 = new Uint8Array(n); const nb = new Uint8Array(n); // (what glows, grown by rB dots each way: across, then down)
      for (let y = 0; y < h; y++) { let last = -1e9; for (let x = 0; x < w; x++) { if (m0[y * w + x]) last = x; if (x - last <= rB) m1[y * w + x] = 1; } last = 1e9; for (let x = w - 1; x >= 0; x--) { if (m0[y * w + x]) last = x; if (last - x <= rB) m1[y * w + x] = 1; } }
      for (let x = 0; x < w; x++) { let last = -1e9; for (let y = 0; y < h; y++) { if (m1[y * w + x]) last = y; if (y - last <= rB) nb[y * w + x] = 1; } last = 1e9; for (let y = h - 1; y >= 0; y--) { if (m1[y * w + x]) last = y; if (last - y <= rB) nb[y * w + x] = 1; } }
      const lit = (i) => nb[i] === 1;
      const lab = new Int32Array(n).fill(-1); const stack = new Int32Array(n); const ids = []; const src = new Uint8Array(n);
      for (let i0 = 0; i0 < n; i0++) {
        if (lab[i0] >= 0 || !lit(i0)) continue;
        const id = ids.length; ids.push(1 + Math.floor(rhash(id * 7 + 3, id * 13 + 5) * 254)); let top = 0; stack[top++] = i0; lab[i0] = id;
        while (top) { const i = stack[--top]; src[i] = 1; const x = i % w; const y = (i - x) / w;
          for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) if (j >= 0 && lab[j] < 0 && lit(j)) { lab[j] = id; stack[top++] = j; } }
      }
      if (ids.length) { const { f } = edt2(src, w, h); for (let i = 0; i < n; i++) k1[i * 4 + 3] = ids[lab[f[i]]]; }
    }
    if (o.glint != null || o.floor != null || neon) {
      k2 = new Uint8Array(n * 4);
      let around = null;
      if (o.glint != null || o.floor != null) { // how bright the floor is around: two thirds of a square away on four sides, the second darkest (as the shader)
        const r = Math.max(1, Math.round(0.15 * K.d)); const bl = blurF(K.L, w, h, r, r); const st = Math.max(1, Math.round(0.67 * K.d)); around = new Float32Array(n);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const s1 = bl[y * w + Math.min(w - 1, x + st)]; const s2 = bl[y * w + Math.max(0, x - st)]; const s3 = bl[Math.min(h - 1, y + st) * w + x]; const s4 = bl[Math.max(0, y - st) * w + x];
          around[y * w + x] = Math.min(Math.max(Math.min(s1, s2), Math.min(s3, s4)), Math.min(Math.max(s1, s2), Math.max(s3, s4)));
        }
      }
      for (let i = 0; i < n; i++) {
        // (a faint shine gives no light: a floor pale all over is a little 'white' everywhere, and summed up it lit itself)
        let l = neon ? neon[i] : 0; if (o.floor != null) { const v = shineJ(K, i, around[i], o.floor); l = Math.max(l, v * ssJ(0.15, 0.45, v)); }
        k2[i * 4] = Math.round(K.px[i * 4] * l); k2[i * 4 + 1] = Math.round(K.px[i * 4 + 1] * l); k2[i * 4 + 2] = Math.round(K.px[i * 4 + 2] * l);
        k2[i * 4 + 3] = o.glint != null ? b8(((v) => v * ssJ(0.15, 0.45, v))(shineJ(K, i, around[i], o.glint))) : 0;
      }
    }
    // a root, an anchor in each cell: the best place of what was painted with it (code)
    const cells = (C, want, score) => {
      const cw = Math.max(1, Math.ceil(w / (C * K.d))); const chh = Math.max(1, Math.ceil(h / (C * K.d)));
      const best = new Float32Array(cw * chh).fill(-1); const at = new Int32Array(cw * chh); const cnt = new Int32Array(cw * chh);
      for (let y = 0; y < h; y++) {
        const ly = Math.min(o.ch - 1, Math.floor(((y + 0.5) / h) * o.ch)); const cy = Math.min(chh - 1, Math.floor(y / (C * K.d)));
        for (let x = 0; x < w; x++) {
          const lx = Math.min(o.cw - 1, Math.floor(((x + 0.5) / w) * o.cw)); if (o.code[ly * o.cw + lx] !== want) continue;
          const c = cy * cw + Math.min(cw - 1, Math.floor(x / (C * K.d))); const i = y * w + x; const s = score(i) + 0.04 * rhash(x, y);
          cnt[c]++; if (s > best[c]) { best[c] = s; at[c] = i; }
        }
      }
      const data = new Uint8Array(cw * chh * 4);
      for (let c = 0; c < cw * chh; c++) {
        if (cnt[c] < 2) continue; const i = at[c]; const x = i % w; const y = (i - x) / w; const cx = c % cw; const cy = (c - cx) / cw;
        data[c * 4] = b8(Math.min(0.999, ((x + 0.5) / K.d - cx * C) / C)); data[c * 4 + 1] = b8(Math.min(0.999, ((y + 0.5) / K.d - cy * C) / C)); data[c * 4 + 2] = 255; data[c * 4 + 3] = b8(Math.min(1, best[c]));
      }
      return { w: cw, h: chh, data };
    };
    // (15 Dec 2026, third round) the roots of Void tendrils: a place in each small cell, how strongly it glows there
    // (b: 0 none). What glows brightly first; with Picks up toward its end dimmer places of the colour too and at last a
    // little everywhere it was painted. Only where nothing painted with it glows: the darkest places
    let vc = null;
    if (o.void) {
      const R = o.void.range; const rb = Math.max(1, Math.round(0.3 * K.d));
      const ga = new Float32Array(n); const gd = new Float32Array(n);
      for (let i = 0; i < n; i++) { ga[i] = glowJ(K, i, o.void.hue, R); gd[i] = glowJ(K, i, o.void.hue, 0.6 + 1.2 * R); }
      const gb = blurF(ga, w, h, rb, rb); const gdb = blurF(gd, w, h, rb, rb);
      const dimK = 0.45 + 0.4 * ssJ(0.45, 1, R); const base = 0.25 * ssJ(0.7, 1, R);
      const g = cells(VOID_CELL, NEW_FX.void + 1, (i) => Math.max(Math.min(1, gb[i] * 3.5), dimK * Math.min(1, gdb[i] * 1.6), base));
      // (how strongly a cell glows, against the cell that glows the most: a thin glowing line is found as well as a big one)
      let top = 0; for (let c = 0; c < g.w * g.h; c++) if (g.data[c * 4 + 2]) top = Math.max(top, g.data[c * 4 + 3] / 255);
      const glowing = top > 0.12;
      const r = glowing ? g : cells(VOID_CELL, NEW_FX.void + 1, (i) => ssJ(0.5, 0.95, 1 - K.V[i]) + 0.04 * ssJ(0.7, 1, R));
      const k0 = glowing ? 1 / top : 1;
      for (let c = 0; c < r.w * r.h; c++) if (r.data[c * 4 + 2]) r.data[c * 4 + 2] = b8(ssJ(0.12, 0.6, (r.data[c * 4 + 3] / 255) * k0));
      vc = r;
    }
    const zc = o.zap != null ? cells(ZAP_CELL, NEW_FX.zap + 1, (i) => { const b0 = 0.85 - 0.4 * o.zap; return ssJ(b0, b0 + 0.25, K.V[i]) * (0.6 + 0.4 * K.S[i]); }) : null; // (what is bright)
    return { k1, k2, vc, zc, warm };
  }
  // (15 Dec 2026, Glinn: "The glow has weird sqare boarders and edges. it's not smooth. Brighter softer light need so to be
  // possible … The softer the edges the better", his pictures made with placed lights) the soft light the glows throw in
  // the dark: where an effect is painted and the picture glows for it, a pool as a placed light's, as bright as Light and
  // as far as Reach, fading out with no edge and not held to the painted area. Made small (at most 320 dots across) once
  // for a picture and its settings: its amount (img: the darkness is lifted by it) and its colour (tint), a steady layer
  // and one for fire, which flickers. list: [{ kind | lava, light, D (squares), resp(i), fire }]
  function makeSoft(K, km, list) {
    const { w, h } = K; const q = Math.max(1, Math.ceil(w / 320)); const lw = Math.ceil(w / q); const lh = Math.ceil(h / q); const n = lw * lh; const d = K.d / q;
    const kx = km.w / w; const ky = km.h / h; const out = [];
    for (const fire of [false, true]) {
      let T = null; // (what is left of the dark, and the colour summed by amount)
      for (const e of list) {
        if (!!e.fire !== fire) continue;
        // the strongest of each cell, and where it is
        const src = new Float32Array(n); const at = new Int32Array(n).fill(-1); let any = false;
        for (let y = 0; y < h; y++) {
          const my = Math.min(km.h - 1, Math.floor((y + 0.5) * ky)) * km.w; const ly = Math.floor(y / q) * lw;
          for (let x = 0; x < w; x++) {
            const c = km.a[my + Math.min(km.w - 1, Math.floor((x + 0.5) * kx))];
            if (!(e.lava ? c & 16 : (c & 15) === e.kind)) continue;
            const i = y * w + x; const v = e.resp(i); const j = ly + Math.floor(x / q);
            if (v > src[j]) { src[j] = v; at[j] = i; any = true; }
          }
        }
        if (!any) continue;
        const r0 = Math.max(1, Math.round(0.12 * d)); const sm = blurF(src, lw, lh, r0, r0); // (a lone speck counts little)
        const mark = new Uint8Array(n); let cnt = 0; for (let j = 0; j < n; j++) if (src[j] > 0.2) { mark[j] = 1; cnt++; }
        if (!cnt) continue;
        const { d: d2, f } = edt2(mark, lw, lh); const D = Math.max(2, e.D * d); const D2 = D * D;
        const A = new Float32Array(n); const R = new Float32Array(n); const G = new Float32Array(n); const B = new Float32Array(n);
        for (let j = 0; j < n; j++) {
          const t2 = d2[j] / D2; if (t2 >= 1) continue; const u = 1 - ssJ(0.3, 1, Math.sqrt(t2)); const s0 = f[j]; // (full near what glows, as a placed light's bright part, then fading out softly)
          const a = e.light * u * (0.55 + 0.45 * ssJ(0.03, 0.3, sm[s0]) * ssJ(0.2, 0.7, src[s0]));
          const i = at[s0]; let r = K.px[i * 4]; let g = K.px[i * 4 + 1]; let b = K.px[i * 4 + 2]; const mx = Math.max(r, g, b, 1); r /= mx; g /= mx; b /= mx;
          A[j] = a; R[j] = r * a; G[j] = g * a; B[j] = b * a;
        }
        const rs = Math.max(1, Math.round(0.12 * D)); const As = blurF(A, lw, lh, rs, rs); const Rs = blurF(R, lw, lh, rs, rs); const Gs = blurF(G, lw, lh, rs, rs); const Bs = blurF(B, lw, lh, rs, rs);
        if (!T) { T = { left: new Float32Array(n).fill(1), r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), sum: new Float32Array(n) }; }
        for (let j = 0; j < n; j++) { const a = Math.min(1, As[j]); if (a <= 0.001) continue; T.left[j] *= 1 - a; T.r[j] += Rs[j]; T.g[j] += Gs[j]; T.b[j] += Bs[j]; T.sum[j] += As[j]; }
      }
      if (!T) continue;
      const mk = () => { const c = document.createElement('canvas'); c.width = lw; c.height = lh; return c; };
      const img = mk(); const tint = mk(); const gi = img.getContext('2d'); const gt = tint.getContext('2d');
      const di = gi.createImageData(lw, lh); const dt = gt.createImageData(lw, lh); let top = 0;
      for (let j = 0; j < n; j++) {
        const a = 1 - T.left[j]; if (a <= 0.002) continue; const v = Math.round(a * 255); if (a > top) top = a; const k = 255 / Math.max(1e-4, T.sum[j]);
        di.data[j * 4] = di.data[j * 4 + 1] = di.data[j * 4 + 2] = 255; di.data[j * 4 + 3] = v;
        dt.data[j * 4] = Math.min(255, Math.round(T.r[j] * k)); dt.data[j * 4 + 1] = Math.min(255, Math.round(T.g[j] * k)); dt.data[j * 4 + 2] = Math.min(255, Math.round(T.b[j] * k)); dt.data[j * 4 + 3] = v;
      }
      gi.putImageData(di, 0, 0); gt.putImageData(dt, 0, 0);
      out.push({ img, tint, fire, top: Math.round(top * 100) / 100 });
    }
    return out;
  }
  function makeLights(pic, pw, ph, P, seed) {
    const sqx = pw / Math.max(1, P); const sqy = ph / Math.max(1, P);
    const d = Math.max(2, Math.min(8, 768 / Math.max(1, sqx, sqy))); // (dots a square)
    const w = Math.max(4, Math.round(sqx * d)); const h = Math.max(4, Math.round(sqy * d)); const n = w * h;
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(pic, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data; c.width = c.height = 0;
    const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const lum = new Float32Array(n); for (let i = 0; i < n; i++) lum[i] = (0.3 * px[i * 4] + 0.59 * px[i * 4 + 1] + 0.11 * px[i * 4 + 2]) / 255;
    const ra = Math.max(1, Math.round(4 * d)); const around = blurF(lum, w, h, ra, ra);
    const K = new Float32Array(n); const sat = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const r = px[i * 4] / 255; const gg = px[i * 4 + 1] / 255; const b = px[i * 4 + 2] / 255;
      const mx = Math.max(r, gg, b); const st = mx > 0 ? (mx - Math.min(r, gg, b)) / mx : 0; const al = around[i];
      K[i] = Math.min(1, ss(0.02, 0.22, mx - 1.25 * al) * ss(0.3, 0.7, mx) * (0.45 + 1.2 * st) * (1 - ss(0.5, 0.85, al))); sat[i] = st;
    }
    // the lights: dots over 0.06 that touch (their soft rims with them, so a light goes off whole); one under 0.2 at its brightest is none
    const lab = new Int32Array(n).fill(-1); const stack = new Int32Array(n); const comps = []; const T = 0.06;
    for (let i0 = 0; i0 < n; i0++) {
      if (lab[i0] >= 0 || K[i0] <= T) continue;
      const id = comps.length; let top = 0; stack[top++] = i0; lab[i0] = id; let size = 0; let kMax = 0; let sk = 0; let kk = 0;
      let mx = 0; let my = 0; let mxx = 0; let myy = 0; let mxy = 0; // (its spread: which way it runs, how long and narrow)
      while (top) {
        const i = stack[--top]; size++; const k = K[i]; if (k > kMax) kMax = k; sk += sat[i] * k; kk += k; const x = i % w;
        const y = (i - x) / w; mx += x; my += y; mxx += x * x; myy += y * y; mxy += x * y;
        if (x > 0 && lab[i - 1] < 0 && K[i - 1] > T) { lab[i - 1] = id; stack[top++] = i - 1; }
        if (x < w - 1 && lab[i + 1] < 0 && K[i + 1] > T) { lab[i + 1] = id; stack[top++] = i + 1; }
        if (i >= w && lab[i - w] < 0 && K[i - w] > T) { lab[i - w] = id; stack[top++] = i - w; }
        if (i < n - w && lab[i + w] < 0 && K[i + w] > T) { lab[i + w] = id; stack[top++] = i + w; }
      }
      const ax = mx / size; const ay = my / size; const cxx = mxx / size - ax * ax; const cyy = myy / size - ay * ay; const cxy = mxy / size - ax * ay;
      const tr = (cxx + cyy) / 2; const dd = Math.sqrt(Math.max(0, ((cxx - cyy) / 2) ** 2 + cxy * cxy)); const l1 = tr + dd; const l2 = Math.max(1e-6, tr - dd);
      const along = Math.sqrt(12 * l1) / d; // (squares: as long as a strip with this spread)
      comps.push({ size, kMax, sat: kk > 0 ? sk / kk : 0, street: along >= 3 && l1 / l2 >= 6.25, ang: 0.5 * Math.atan2(2 * cxy, cxx - cyy) });
    }
    let rs = (seed >>> 0) || 1; // (mulberry32: the same lights from the same picture)
    const rnd = () => { rs = (rs + 0x6D2B79F5) >>> 0; let t = rs; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const pick = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
    const byteOf = (cp) => {
      const r = rnd();
      if (cp.size > 1.5 * d * d) { if (!cp.street) return pick(1, 45); const a = ((cp.ang % Math.PI) + Math.PI) % Math.PI; return 46 + Math.min(44, Math.round((a / Math.PI) * 44)); }
      if (cp.size <= 0.2 * d * d && r < 0.06) return pick(251, 255);
      if (cp.sat > 0.45) return r < 0.32 ? pick(211, 235) : r < 0.5 ? pick(236, 250) : r < 0.62 ? pick(171, 210) : pick(91, 170);
      return r < 0.2 ? pick(171, 210) : r < 0.23 ? pick(211, 235) : pick(91, 170);
    };
    const bytes = comps.map((cp) => (cp.kMax < 0.2 ? 0 : byteOf(cp)));
    const out = new Uint8Array(n * 4); let lights = 0; let streets = 0;
    for (const [j, b] of bytes.entries()) { if (b) lights++; if (b >= 46 && b <= 90 && comps[j].street) streets++; }
    for (let i = 0; i < n; i++) {
      const id = lab[i]; if (id < 0) continue; const b = bytes[id]; if (!b) continue;
      const r = px[i * 4]; const gg = px[i * 4 + 1]; const bb = px[i * 4 + 2]; const k = (K[i] * 255) / Math.max(r, gg, bb, 1);
      out[i * 4] = Math.min(255, Math.round(r * k)); out[i * 4 + 1] = Math.min(255, Math.round(gg * k)); out[i * 4 + 2] = Math.min(255, Math.round(bb * k)); out[i * 4 + 3] = b;
    }
    return { data: out, w, h, n: lights, d, streets };
  }
  // (9 Dec 2026, Glinn: "When we draw cliffs on regular maps with the 'drop' effect, make the edges uneven and jagged so
  // it looks more like a cliff") a painted Drop whose Edge is Cliff: its rim pushed out and in, up to RAG squares, by noise
  // in the map's own squares, so it is the same on both screens. (Glinn, the same day: "the cliff edges are extremely
  // grainy") Only shapes the walls' field can hold (8 cells a square): bays a few squares long, spurs, a wobble of a
  // square; no teeth finer than that. Then slivers thinner than about half a square and specks under a square go (each
  // would be a little wall of its own: glitter). A Drop or a hole under four squares stays as painted, and two Drops
  // painted apart stay apart (a strip of floor where they would meet).
  // (10 Dec 2026, Glinn: "I can't really accurately paint the cliff shapes I want because the edge is too random …
  // Follow the drawn line more closely. But add in some more harder edges along with the rounded ones"; of three rims
  // shown he took the rugged one) The bays went (they took the rim up to 1.8 squares from the painted line, 0.4 on
  // average). Now the rim stays within RAG squares of it (0.2 on average), in straight runs that step in and out with
  // hard corners (flats, below), and a little wobble for the rounded ones. A strip is never cut through and a gap never
  // closed: the push is at most 0.6 of the room there is (roomAt). The corners live only because the cleaning blur is
  // small now and the walls' field takes a cliff's distance from these dots (dropField).
  // one: the area just drawn (green); k: dots a map unit
  const RAG = 0.55;
  // the parts of M that are v, each its number (-1: not v), and how many dots each has
  function partsOf(M, W, H, v) {
    const N = W * H; const lab = new Int32Array(N).fill(-1); const st = new Int32Array(N); const sizes = [];
    for (let c0 = 0; c0 < N; c0++) {
      if (M[c0] !== v || lab[c0] >= 0) continue;
      const L = sizes.length; let sp = 0; let n = 0; st[sp++] = c0; lab[c0] = L;
      while (sp) {
        const c = st[--sp]; n++; const x = c % W;
        if (x > 0 && M[c - 1] === v && lab[c - 1] < 0) { lab[c - 1] = L; st[sp++] = c - 1; }
        if (x < W - 1 && M[c + 1] === v && lab[c + 1] < 0) { lab[c + 1] = L; st[sp++] = c + 1; }
        if (c >= W && M[c - W] === v && lab[c - W] < 0) { lab[c - W] = L; st[sp++] = c - W; }
        if (c + W < N && M[c + W] === v && lab[c + W] < 0) { lab[c + W] = L; st[sp++] = c + W; }
      }
      sizes.push(n);
    }
    return { lab, sizes };
  }
  // (10 Dec 2026, Glinn: "It's laggy to draw cliffs right now") worked out in the painting's own box only, and as far
  // round it as the rim can reach (RAG squares out, and the blur), not over the whole map: measured 40 ms a cliff
  // on a small map and 200 on a big one, at every piece of a stroke. A part that reaches a side of that box which is
  // not a side of the map goes on beyond it, so it is never a small one. Returns the box ({ x, y, w, h }, dots; null:
  // nothing painted)
  function ragged(one, W0, H0, k, o) {
    const img = one.g.getImageData(0, 0, W0, H0); const px = img.data;
    let bx0 = W0; let by0 = H0; let bx1 = -1; let by1 = -1;
    for (let j = 0; j < H0; j++) { const row = j * W0 * 4 + 1; let a = -1; let b = -1; for (let i = 0; i < W0; i++) if (px[row + i * 4] > 127) { if (a < 0) a = i; b = i; } if (a >= 0) { if (a < bx0) bx0 = a; if (b > bx1) bx1 = b; if (j < by0) by0 = j; by1 = j; } }
    if (bx1 < 0) return null;
    const S = k * o.g; // (dots a square)
    const mg = Math.ceil((RAG + 0.2) * S) + 2;
    const X0 = Math.max(0, bx0 - mg); const Y0 = Math.max(0, by0 - mg); const X1 = Math.min(W0, bx1 + 1 + mg); const Y1 = Math.min(H0, by1 + 1 + mg);
    const W = X1 - X0; const H = Y1 - Y0; const N = W * H;
    const R = new Uint8Array(N); const notR = new Uint8Array(N);
    for (let j = 0; j < H; j++) { const row = ((j + Y0) * W0 + X0) * 4 + 1; for (let i = 0; i < W; i++) { if (px[row + i * 4] > 127) R[j * W + i] = 1; else notR[j * W + i] = 1; } }
    const cutL = X0 > 0; const cutT = Y0 > 0; const cutR = X1 < W0; const cutB = Y1 < H0;
    const goesOn = (lab, n) => {
      const on = new Uint8Array(n); const mark = (c) => { if (lab[c] >= 0) on[lab[c]] = 1; };
      if (cutT) for (let i = 0; i < W; i++) mark(i);
      if (cutB) for (let i = 0; i < W; i++) mark((H - 1) * W + i);
      if (cutL) for (let j = 0; j < H; j++) mark(j * W);
      if (cutR) for (let j = 0; j < H; j++) mark(j * W + W - 1);
      return on;
    };
    const keep = new Uint8Array(N); // (a Drop or a hole under four squares: as painted)
    let own = null; // (each painted Drop its number)
    for (const v of [1, 0]) { const { lab, sizes } = partsOf(R, W, H, v); if (v) own = lab; const on = goesOn(lab, sizes.length); for (let c = 0; c < N; c++) if (lab[c] >= 0 && !on[lab[c]] && sizes[lab[c]] < 4 * S * S) keep[c] = 1; }
    const eo = edt2(R, W, H); const dOut = eo.d; const ei = edt2(notR, W, H); const dIn = ei.d;
    const A = RAG * S; // (dots)
    const hs = (x, y) => { let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
    const vn = (x, y) => { const i = Math.floor(x); const j = Math.floor(y); const u = x - i; const v = y - j; const su = u * u * (3 - 2 * u); const sv = v * v * (3 - 2 * v); const a = hs(i, j); const b = hs(i + 1, j); const c = hs(i, j + 1); const d = hs(i + 1, j + 1); return (a + (b - a) * su) * (1 - sv) + (c + (d - c) * su) * sv; };
    // flats: the map in cells of `size` squares (each round a spot of its own), every cell pushed in or out by its own
    // amount (sparse: most not at all, some a full step), with a straight ramp `w` squares wide where two meet. Along a
    // painted line that makes runs beside it, and where the cell changes a chamfer or a step with hard corners
    const flats = (size, w, seed, sparse) => {
      const mem = new Map(); // (a cell's spot and its push, worked out once: [x, y, v])
      const cell = (cx, cy) => {
        const key = (cx + 32768) * 65536 + (cy + 32768); let e = mem.get(key);
        if (!e) { let v = hs(cx * 7 + 11 + seed, cy * 7 + 13) * 2 - 1; if (sparse) v = Math.abs(v) > 0.62 ? Math.sign(v) : 0; e = [cx + 0.15 + 0.7 * hs(cx * 7 + seed, cy * 7 + 1), cy + 0.15 + 0.7 * hs(cx * 7 + 3, cy * 7 + seed + 5), v]; mem.set(key, e); }
        return e;
      };
      let lx = NaN; let ly = NaN; const nb = new Array(9); // (the nine cells round the last dot: the next dot is mostly among them)
      return (x, y) => {
        const gx = x / size; const gy = y / size; const ix = Math.floor(gx); const iy = Math.floor(gy);
        if (ix !== lx || iy !== ly) { lx = ix; ly = iy; let q = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) nb[q++] = cell(ix + a, iy + b); }
        let d1 = 1e18; let d2 = 1e18; let v1 = 0; let v2 = 0;
        for (let q = 0; q < 9; q++) { const e = nb[q]; const dx = gx - e[0]; const dy = gy - e[1]; const d = dx * dx + dy * dy; if (d < d1) { d2 = d1; v2 = v1; d1 = d; v1 = e[2]; } else if (d < d2) { d2 = d; v2 = e[2]; } }
        const t = Math.min(1, ((Math.sqrt(d2) - Math.sqrt(d1)) * size) / w);
        return v1 * (0.5 + 0.5 * t) + v2 * (0.5 - 0.5 * t);
      };
    };
    // -1 … 1: the runs (2 squares), the steps (under a square, a few), a wobble (1.3 squares: the rounded ones)
    const runs = flats(2.1, 0.3, 0, false); const steps = flats(0.85, 0.18, 40, true);
    const rag = (x, y) => runs(x, y) * 0.62 + steps(x, y) * 0.45 + (vn(x / 1.3 + 9.1, y / 1.3 + 3.3) - 0.5) * 0.3;
    // how much room the place has that the rim is pushed into at dot c (D, F: its distance to the other side and the
    // nearest dot there): the largest distance on the way in, four steps, as far as 1.8 pushes. Beyond the box: all of it
    const roomAt = (c, i, j, D, F) => {
      const f = F[c]; let dx = i - (f % W); let dy = j - Math.floor(f / W); const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      let m = Math.sqrt(D[c]);
      for (let st = 1; st <= 4; st++) {
        const x = Math.round(i + dx * st * 0.45 * A); const y = Math.round(j + dy * st * 0.45 * A);
        if (x < 0 || y < 0 || x >= W || y >= H) return 1e9;
        const v = Math.sqrt(D[y * W + x]); if (v > m) m = v;
      }
      return m;
    };
    const M = R.slice();
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const c = j * W + i; if (keep[c]) continue;
      const sd = R[c] ? Math.sqrt(dIn[c]) - 0.5 : 0.5 - Math.sqrt(dOut[c]);
      if (sd > A || sd < -A) continue;
      const n = Math.max(-1, Math.min(1, rag(((i + X0 + 0.5) / k + o.x) / o.g, ((j + Y0 + 0.5) / k + o.y) / o.g)));
      if (R[c] ? n >= 0 : n <= 0) continue; // (pushed the way it lies already: as painted)
      const a = Math.min(A, 0.6 * (R[c] ? roomAt(c, i, j, dIn, ei.f) : roomAt(c, i, j, dOut, eo.f)));
      const rimX = o.repeat?.[0] ? Math.min(i + X0, W0 - 1 - i - X0) : S;
      const rimY = o.repeat?.[1] ? Math.min(j + Y0, H0 - 1 - j - Y0) : S;
      const fade = Math.min(1, Math.min(rimX, rimY) / Math.max(1, S));
      M[c] = sd + n * a * fade > 0 ? 1 : 0;
    }
    // where two Drops' rims would meet beyond the painting: floor, 0.4 squares each side of the line between them
    const whose = (c) => { const f = eo.f[c]; return f >= 0 ? own[f] : -1; };
    const seam = new Uint8Array(N); let seams = false;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const c = j * W + i; if (R[c] || !M[c]) continue; const a = whose(c);
      if ((i + 1 < W && M[c + 1] && !R[c + 1] && whose(c + 1) !== a) || (j + 1 < H && M[c + W] && !R[c + W] && whose(c + W) !== a)) { seam[c] = 1; seams = true; }
    }
    if (seams) { const ds = edt2(seam, W, H).d; const r2 = (0.4 * S) ** 2; for (let c = 0; c < N; c++) if (!R[c] && ds[c] <= r2) M[c] = 0; }
    // slivers thinner than about a fifth of a square: a soft blur (0.09 squares each way: more would round the corners
    // away), then on or off again
    const r = Math.max(1, Math.round(0.09 * S)); const Bx = new Float32Array(N); const n2 = 2 * r + 1;
    for (let j = 0; j < H; j++) { let acc = 0; const row = j * W; for (let i = -r; i < W; i++) { if (i + r < W) acc += M[row + i + r]; if (i - r - 1 >= 0) acc -= M[row + i - r - 1]; if (i >= 0) Bx[row + i] = acc; } }
    for (let i = 0; i < W; i++) { let acc = 0; for (let j = -r; j < H; j++) { if (j + r < H) acc += Bx[(j + r) * W + i]; if (j - r - 1 >= 0) acc -= Bx[(j - r - 1) * W + i]; if (j >= 0) { const c = j * W + i; if (!keep[c]) M[c] = acc > (n2 * n2) / 2 ? 1 : 0; } } }
    // specks under a square: little rocks left in the drop, little holes in the floor
    for (const v of [0, 1]) {
      const { lab, sizes } = partsOf(M, W, H, v); const kept = goesOn(lab, sizes.length);
      for (let c = 0; c < N; c++) if (lab[c] >= 0 && keep[c]) kept[lab[c]] = 1;
      for (let c = 0; c < N; c++) { const L = lab[c]; if (L >= 0 && !kept[L] && sizes[L] < S * S) M[c] = 1 - v; }
    }
    // (the self-test: how far the rim has gone from the painted line at the most, squares)
    let far = 0; for (let c = 0; c < N; c++) if (M[c] !== R[c]) { const v = R[c] ? Math.sqrt(dIn[c]) : Math.sqrt(dOut[c]); if (v > far) far = v; }
    stats.ragFar = Math.round((far / S) * 100) / 100;
    // (its alpha too: a dot pushed out beyond the painting was see-through, so the rim only ever bit in and the painted
    // box stayed a box)
    if (o.repeat?.some(Boolean)) {
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        if ((o.repeat[0] && (i + X0 === 0 || i + X0 === W0 - 1)) || (o.repeat[1] && (j + Y0 === 0 || j + Y0 === H0 - 1))) M[j * W + i] = R[j * W + i];
      }
    }
    for (let j = 0; j < H; j++) { const row = ((j + Y0) * W0 + X0) * 4; for (let i = 0; i < W; i++) { const v = M[j * W + i] ? 255 : 0; px[row + i * 4 + 1] = v; px[row + i * 4 + 3] = v; } }
    one.g.putImageData(img, 0, 0, X0, Y0, W, H);
    return { x: X0, y: Y0, w: W, h: H };
  }
  // (10 Dec 2026) an area's ragged rim, kept until its strokes or the map's place change: a stroke painted on one area
  // leaves the others as they are (every cliff was worked out again at every piece of a stroke, in both windows). The
  // last ones used, 60 million dots at the most
  const ragMem = new Map(); let ragDots = 0; const sigMem = new WeakMap();
  const sigOf = (S) => {
    let e = sigMem.get(S); if (e) return e;
    let a = 17; let b = 5381; let n = 0;
    for (const st of S) {
      const q = st.pts || []; n += q.length;
      for (const v0 of [st.cut ? 1 : 0, st.poly ? 1 : 0, st.nm ? 1 : 0, (st.r || 0) * 1000, q.length]) { const v = Math.round(v0); a = (Math.imul(a, 31) + v) | 0; b = Math.imul(b, 33) ^ v; }
      for (let i = 0; i < q.length; i++) { const v = Math.round(q[i] * 1000); a = (Math.imul(a, 31) + v) | 0; b = Math.imul(b, 33) ^ v; }
    }
    e = `${S.length}:${n}:${a}:${b}`; sigMem.set(S, e); return e;
  };
  // one area in green with its ragged rim on `one`: from memory, or drawn (draw) and worked out
  function cliffRim(one, W, H, k, o, f, draw) {
    const key = `${o.repeat || 0}|${sigOf(f.strokes || [])}|${W}|${H}|${[o.x, o.y, o.w, o.h, o.g, o.turn || 0].join(',')}`;
    const e = ragMem.get(key);
    if (e) {
      ragMem.delete(key); ragMem.set(key, e); stats.ragKept = (stats.ragKept || 0) + 1;
      const g = one.g; g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.filter = 'none'; g.clearRect(0, 0, W, H);
      if (e.img) g.putImageData(e.img, e.x, e.y);
      return;
    }
    draw(); const t0 = performance.now(); const box = ragged(one, W, H, k, o);
    stats.ragMade = (stats.ragMade || 0) + 1; stats.ms.rag = Math.round((performance.now() - t0) * 10) / 10;
    const n = box ? box.w * box.h : 0;
    if (n > 3e7) return; // (too big to keep)
    ragMem.set(key, box ? { x: box.x, y: box.y, img: one.g.getImageData(box.x, box.y, box.w, box.h), n } : { img: null, n: 0 }); ragDots += n;
    for (const [k0, v] of ragMem) { if (ragDots <= 6e7 && ragMem.size <= 64) break; if (k0 === key) continue; ragMem.delete(k0); ragDots -= v.n; }
  }
  // Keep the expensive blurred strokes from the last paint in this window.
  // The canvas stores just one region before mixing it with the others.
  let softMasks = [];
  // A scheduler yield can resume before the compositor gets a frame.
  const paintFrame = () => new Promise((resolve) => {
    const timer = setTimeout(resolve, 50);
    requestAnimationFrame(() => { clearTimeout(timer); setTimeout(resolve, 0); });
  });
  const paintTurn = () => typeof scheduler !== 'undefined' && scheduler.yield
    ? scheduler.yield() : new Promise((resolve) => setTimeout(resolve, 0));
  async function paint(o) {
    if (!(typeof FX === 'object' && FX.drawStrokes)) throw new Error('no painted strokes');
    const tP = performance.now();
    let pic; let P = o.P; let W; let H; let base = null;
    if (o.baked) {
      [pic, base] = await Promise.all([typeof o.pic === 'string' ? picture(o.pic) : ready(o.pic), image(o.baked)]);
      W = base.naturalWidth >> 1; H = base.naturalHeight >> 1;
    } else {
      const src = typeof o.pic === 'string' ? await picture(o.pic) : await ready(o.pic);
      const sqx = o.w / o.g; const sqy = o.h / o.g;
      const Pm = Math.max(4, Math.min(24, 2048 / Math.max(1, sqx), 2048 / Math.max(1, sqy))); // (dots a square: enough for blades, at most 2048 across)
      W = Math.max(8, Math.round(sqx * Pm)); H = Math.max(8, Math.round(sqy * Pm));
      // (Beta 3.65: water draws the map picture again, moving, so it needs the picture as sharp as it is (at most
      // 4096 dots across); the blades only read its colours and do with the small one)
      const sharp = (o.regions || []).some((f) => f.fx && f.fx !== 'grass');
      const [sw, sh] = sizeOf(src);
      if (sharp && sw > 0 && sh > 0) {
        const fit = Math.min(1, 4096 / Math.max(sw, sh));
        const vid = src.tagName === 'VIDEO';
        if (!vid && fit >= 1) pic = src;
        else if (!vid && lastPic && lastPic.of === src && lastPic.big) pic = lastPic.big; // (made smaller once)
        else { const big = plane(Math.round(sw * fit), Math.round(sh * fit)); big.g.drawImage(src, 0, 0, big.c.width, big.c.height); pic = big.c; if (!vid && lastPic && typeof o.pic === 'string' && lastPic.url === o.pic) { lastPic.of = src; lastPic.big = big.c; } }
        P = sizeOf(pic)[0] / sqx;
      } else { const small = plane(W, H); small.g.drawImage(src, 0, 0, W, H); pic = small.c; P = W / sqx; }
    }
    if (W < 1 || H < 1) throw new Error('the living map is empty');
    const M = plane(W * 2, H * 2); M.g.fillStyle = '#000'; M.g.fillRect(0, 0, W * 2, H * 2);
    if (base) M.g.drawImage(base, 0, 0);
    const k = W / o.w; const soft = 0.35 * o.g; const one = plane(W, H);
    // one area in one colour: blur: with a soft edge; grow: how far beyond its strokes (map units)
    const previous = softMasks;
    const nextMasks = [];
    softMasks = nextMasks;
    const limit = Math.min(16, Math.floor(4194304 / (W * H))); // at most 16 MiB per window
    const draw = (f, col, blur, grow = blur ? -soft * 0.5 : 0) => {
      const g = one.g;
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.filter = 'none'; g.clearRect(0, 0, W, H);
      let strokes = f.strokes || [];
      let save = null;
      if (blur && nextMasks.length < limit && strokes.length) {
        const key = JSON.stringify([W, H, o.x, o.y, o.w, o.h, o.g, o.turn, col, grow]);
        const old = previous[nextMasks.length];
        // Compare actual coordinates, including cuts and repeated copies. Undo,
        // reorder and edits inside an old stroke must never reuse a changed prefix.
        const same = old && old.key === key && strokes.length >= old.n && strokes.length <= old.n + 16
          && JSON.stringify(strokes.slice(0, old.n)) === old.points;
        if (same) {
          nextMasks.push(old);
          g.drawImage(old.canvas, 0, 0);
          if (strokes.length === old.n) return;
          strokes = strokes.slice(old.n);
        } else {
          save = { key, n: strokes.length, points: JSON.stringify(strokes) };
        }
      }
      g.filter = blur ? `blur(${Math.max(0.5, soft * k).toFixed(1)}px)` : 'none';
      g.setTransform(k, 0, 0, k, -o.x * k, -o.y * k);
      if (o.turn) { const cx = o.x + o.w / 2; const cy = o.y + o.h / 2; g.translate(cx, cy); g.rotate((-o.turn * Math.PI) / 180); g.translate(-cx, -cy); }
      g.fillStyle = col; g.strokeStyle = col; g.lineCap = 'round'; g.lineJoin = 'round';
      const finish = () => {
        if (save) {
          const copy = plane(W, H);
          copy.g.drawImage(one.c, 0, 0);
          nextMasks.push({ ...save, canvas: copy.c });
        }
        g.filter = 'none'; g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over';
      };
      if (!blur || strokes.length <= 16) {
        FX.drawStrokes(g, strokes, grow);
        finish();
        return;
      }
      // A canvas can queue every blur until the next drawImage. Finish a small
      // batch at a time so a long history does not hold up the next frame.
      const batch = async () => {
        const list = structuredClone(strokes);
        for (let i = 0; i < list.length; i += 16) {
          FX.drawStrokes(g, list.slice(i, i + 16), grow);
          g.getImageData(0, 0, 1, 1);
          await paintTurn();
          if (o.wanted && !o.wanted()) throw new Error('a newer one is wanted'); // (fast edits: the old ones do not hold up the last)
        }
        finish();
      };
      return batch();
    };
    const tint = (f) => (/^#[0-9a-f]{6}$/i.test(String(f.color || '')) ? f.color : '#000000');
    const put = (x, y, op) => { M.g.globalCompositeOperation = op; M.g.drawImage(one.c, x, y); };
    // (Beta 3.65: every surface the engine draws can be painted: f.fx 'grass' (as before), 'water', 'lava' (Ember
    // glow), 'shimmer', 'pulse', 'ripple'; the four parts as oldschool.js bakes them; 7 Dec 2026: 'wet', see below)
    const wets = [];
    for (const f of o.regions || []) {
      const fx = f.fx || 'grass';
      if (fx === 'wet') wets.push(f);
      else if (fx === 'grass') { await draw(f, '#0000ff', true); put(0, 0, 'lighter'); draw(f, tint(f), false); put(W, H, 'source-over'); }
      else if (fx === 'water') { await draw(f, '#ff0000', true); put(0, 0, 'lighter'); draw(f, tint(f), false, soft * 0.5); put(W, H, 'source-over'); }
      else if (fx === 'lava') { await draw(f, '#00ff00', true); put(0, 0, 'lighter'); }
      else if (fx === 'drop') { if (f.cliff) cliffRim(one, W, H, k, o, f, () => draw(f, '#00ff00', false)); else draw(f, '#00ff00', false); put(W, 0, 'lighter'); } // (9 Dec 2026: Drop, in b's green; its Edge a cliff: a ragged rim)
      else if (fx === 'shimmer' || fx === 'pulse' || fx === 'ripple') {
        await draw(f, '#ff0000', true); put(W, 0, 'lighter');
        let style = fx === 'pulse' ? 'rgb(0,170,0)' : 'rgb(0,85,0)';
        if (fx === 'ripple') { // rings from the middle of what was painted
          let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
          for (const st of f.strokes || []) { if (st.cut || st.nm) continue; for (let i = 0; i + 1 < st.pts.length; i += 2) { x0 = Math.min(x0, st.pts[i]); x1 = Math.max(x1, st.pts[i]); y0 = Math.min(y0, st.pts[i + 1]); y1 = Math.max(y1, st.pts[i + 1]); } }
          const mx = (x0 + x1) / 2; const my = (y0 + y1) / 2;
          style = one.g.createRadialGradient(mx, my, 0, mx, my, 16 * o.g); style.addColorStop(0, 'rgb(0,255,0)'); style.addColorStop(1, 'rgb(0,255,255)');
        }
        draw(f, style, false, soft * 0.5); put(0, H, 'source-over');
      } else if (NEW_FX[fx] != null) { // (15 Dec 2026) the six new ones: b's red as the glows', c's blue full and its green 36 × which (green over blue tells which, also at a soft edge)
        await draw(f, '#ff0000', true); put(W, 0, 'lighter');
        draw(f, `rgb(0,${36 * NEW_FX[fx]},255)`, false, soft * 0.5); put(0, H, 'source-over');
      }
    }
    if (wets.length) await puddles(wets, o, W, H, k, draw, one, M);
    // (10 Dec 2026, Glinn: the Rise tile) painted Rises: the ground stands up there. As Draw's (oldschool.js dropPaint):
    // b's green open everywhere but on the rises, b's blue each rise's place (32 × place). Its Edge a cliff: a ragged rim
    // (10 Dec 2026, Glinn: "I cannot use rise and drop together") with a Drop painted too, the ground stays where it is
    // and falls away where Drop says; a rise is ground that stands up, also where it was painted over a Drop. (10 Dec
    // 2026) dropToo: a drawing's Drop floors (in the baked map): under a rise b's blue is the rise's place, not the floor's
    const rises = (o.regions || []).filter((f) => f.fx === 'rise');
    if (rises.length) {
      const both = (o.regions || []).some((f) => f.fx === 'drop');
      const G = plane(W, H); const B = plane(W, H);
      for (const f of rises) {
        if (f.cliff) cliffRim(one, W, H, k, o, f, () => draw(f, '#00ff00', false)); else draw(f, '#00ff00', false);
        G.g.globalCompositeOperation = 'lighter'; G.g.drawImage(one.c, 0, 0);
        one.g.globalCompositeOperation = 'source-in'; one.g.fillStyle = `rgb(0,0,${Math.min(7, Math.max(0, f.slot | 0)) * 32})`; one.g.fillRect(0, 0, W, H);
        B.g.globalCompositeOperation = 'source-over'; B.g.drawImage(one.c, 0, 0);
      }
      if (both) { // (b's green and blue times 1 but on the rises: white less the rises' green and blue)
        const C = plane(W, H); C.g.drawImage(G.c, 0, 0); C.g.globalCompositeOperation = 'source-in'; C.g.fillStyle = '#00ffff'; C.g.fillRect(0, 0, W, H);
        const N = plane(W, H); N.g.fillStyle = '#ffffff'; N.g.fillRect(0, 0, W, H); N.g.globalCompositeOperation = 'difference'; N.g.drawImage(C.c, 0, 0);
        M.g.globalCompositeOperation = 'multiply'; M.g.drawImage(N.c, W, 0); N.c.width = N.c.height = 0; C.c.width = C.c.height = 0;
      } else {
        M.g.globalCompositeOperation = 'lighter'; M.g.fillStyle = '#00ff00'; M.g.fillRect(W, 0, W, H);
        M.g.globalCompositeOperation = 'difference'; M.g.drawImage(G.c, W, 0);
      }
      M.g.globalCompositeOperation = 'lighter'; M.g.drawImage(B.c, W, 0);
      G.c.width = G.c.height = 0; B.c.width = B.c.height = 0;
    }
    M.g.globalCompositeOperation = 'source-over';
    one.c.width = one.c.height = 0;
    stats.ms.paint = Math.round((performance.now() - tP) * 10) / 10; stats.paints = (stats.paints || 0) + 1;
    if (performance.now() - tP > 12) await paintFrame();
    return { pic, mask: M.c, P };
  }

  // (7 Dec 2026, Glinn) a Wet floor painted on a picture map: the app knows no joints in a picture, so the water lies in
  // its low places only, as oldschool.js wetMask does for a floor without joints (earth, concrete): puddles of soft
  // noise, its level low at the painted rim and high in its middle, a slow wave so they cluster. Written into c's red
  // as Draw bakes it (0.5 + depth / 1.2; 0 dry whatever the Amount), so the shader, Amount and the lights' mirror
  // (wetMask) are the same for both. The noise lies in the picture's own squares, so a picture moved keeps its puddles
  const rhash = (ix, iy) => { let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const vq = (x, y) => { const i = Math.floor(x); const j = Math.floor(y); let fx = x - i; let fy = y - j; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); const a = rhash(i, j); const b = rhash(i + 1, j); const c = rhash(i, j + 1); const d = rhash(i + 1, j + 1); return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy; };
  // (7 Dec 2026, Glinn: "Why is the visual different on drawn maps and regular maps?", "we want to have the water
  // follow the grid") With o.wetGrid (the map's square grid: { ox, oy, size, angle, on }) and on, the water lies as on a
  // drawn floor of tiles one square each (oldschool.js wetMaskOf, the same numbers): every square its own height, about
  // one in six clearly lower (it floods), the grid's lines as grooves, deep here and hardly there. The grid lies on the
  // table, so a turned picture and a turned grid are both counted in. on false (the card's Puddles), a hex grid or
  // none: the puddles of before.
  const wetStats = { made: 0, ms: 0, dots: 0, grid: false, line: 0, mid: 0 }; // (the self-test: how long it took; whether along the grid; how deep on the grid's lines and in the squares' middles, 0 … 255)
  const h2w = (x, y) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
  async function puddles(list, o, W, H, k, draw, one, M) {
    const t0 = performance.now();
    const S = plane(W, H); const Pm = k * o.g; // (the living map's dots a square)
    for (const f of list) { await draw(f, '#ffffff', true); S.g.globalCompositeOperation = 'lighten'; S.g.drawImage(one.c, 0, 0); }
    const B = plane(W, H); B.g.filter = `blur(${Math.max(0.5, 0.6 * Pm).toFixed(1)}px)`; B.g.drawImage(S.c, 0, 0); B.g.filter = 'none'; // (how deep inside what was painted)
    const sd = S.g.getImageData(0, 0, W, H).data; const bd = B.g.getImageData(0, 0, W, H).data;
    // a dot of the living map → the grid's squares: the picture's own place, turned as the picture is, then into the grid
    const G = o.wetGrid && o.wetGrid.size > 0 ? o.wetGrid : null; const onGrid = !!(G && G.on); let TA = null; let DQ = Pm;
    if (G) {
      const th = ((o.turn || 0) * Math.PI) / 180; const ct = Math.cos(th); const st = Math.sin(th); const cx = o.x + o.w / 2; const cy = o.y + o.h / 2;
      const ag = (-(G.angle || 0) * Math.PI) / 180; const cg = Math.cos(ag); const sg = Math.sin(ag);
      const at = (U, V) => { const dx = o.x + U / k - cx; const dy = o.y + V / k - cy; const tx = cx + dx * ct - dy * st - (G.ox || 0); const ty = cy + dx * st + dy * ct - (G.oy || 0); return [(tx * cg - ty * sg) / G.size, (tx * sg + ty * cg) / G.size]; };
      const p0 = at(0, 0); const pu = at(1, 0); const pv = at(0, 1);
      TA = [p0[0], pu[0] - p0[0], pv[0] - p0[0], p0[1], pu[1] - p0[1], pv[1] - p0[1]]; DQ = k * G.size;
    }
    const JS = 0.085; const minW = 0.6 / Math.max(1, DQ); // (a groove never thinner than about a dot of the living map)
    let ltx = NaN; let lty = NaN; let off0 = 0; let ca = 0; let sa = 0; let lean = 0;
    const tileNums = (tx, ty) => { // a square's own numbers (as oldschool.js)
      if (tx === ltx && ty === lty) return; ltx = tx; lty = ty;
      const r1 = h2w(tx + 5.37, ty + 3.71); const r2 = h2w(tx + 2.91, ty + 6.17); const r3 = h2w(tx + 7.13, ty + 1.29); const r4 = h2w(tx + 4.55, ty + 8.43);
      off0 = r3 < 0.17 ? -(0.2 + 0.36 * r1) : (r1 - 0.5) * 0.12; const ang = r2 * 6.2832; ca = Math.cos(ang); sa = Math.sin(ang); lean = 0.04 + 0.2 * r4;
    };
    let nLine = 0; let sLine = 0; let nMid = 0; let sMid = 0;
    let x0 = W; let y0 = H; let x1 = -1; let y1 = -1;
    for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) if (sd[(v * W + u) * 4 + 3] > 1) { if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v; }
    if (x1 >= x0) {
      const bw = x1 - x0 + 1; const bh = y1 - y0 + 1; const img = new ImageData(bw, bh); const o8 = img.data;
      const ss = (a0, b0, x) => { const t = Math.min(1, Math.max(0, (x - a0) / (b0 - a0))); return t * t * (3 - 2 * t); };
      for (let v = 0; v < bh; v++) {
        const Y = (y0 + v + 0.5) / Pm;
        for (let u = 0; u < bw; u++) {
          const i = (y0 + v) * W + x0 + u; const j = (v * bw + u) * 4; o8[j + 3] = 255;
          const sv = sd[i * 4 + 3] / 255; if (sv < 0.004) continue;
          const X = (x0 + u + 0.5) / Pm; // (in the picture's own squares, from its corner)
          let tu = 0; let tv = 0; let du = 1; let dv = 1;
          if (TA) { tu = TA[0] + TA[1] * (x0 + u + 0.5) + TA[2] * (y0 + v + 0.5); tv = TA[3] + TA[4] * (x0 + u + 0.5) + TA[5] * (y0 + v + 0.5); du = Math.abs(tu - Math.round(tu)); dv = Math.abs(tv - Math.round(tv)); }
          let wave; let h;
          if (onGrid) { // the grid's squares as tiles, its lines as the grooves between them
            wave = (vq(tu / 2.4 + 3.1, tv / 2.4 + 7.7) - 0.5) * 2 + (vq(tu / 0.9 + 1.3, tv / 0.9 + 4.2) - 0.5) * 0.6;
            const tx = Math.floor(tu); const ty = Math.floor(tv); const mu = tu - tx - 0.5; const mv = tv - ty - 0.5;
            tileNums(tx, ty);
            const de = 0.5 - Math.max(Math.abs(mu), Math.abs(mv));
            const blob = (vq(tu / 0.42 + 5.1, tv / 0.42 + 2.3) - 0.5) * 0.22 + (vq(tu / 0.16 + 1.1, tv / 0.16 + 8.3) - 0.5) * 0.05;
            const hT = 0.2 + wave * 0.13 + off0 + (mu * ca + mv * sa) * lean + 0.2 * ss(0, 0.34, de) + blob;
            let gr = 0;
            if (du < 0.35) { const ru = Math.round(tu); const s1 = ss(0.25, 0.72, vq(ru * 7.3 + 1.7, tv / 1.1 + ru * 3.1)); if (s1 > 0) gr = s1 * Math.exp(-((du / Math.max(minW, JS * (0.7 + 0.9 * vq(ru * 3.3, tv / 1.7)))) ** 2)); }
            if (dv < 0.35) { const rv = Math.round(tv); const s2 = ss(0.25, 0.72, vq(tu / 1.1 + rv * 3.1, rv * 7.3 + 1.7)); if (s2 > 0) gr = Math.max(gr, s2 * Math.exp(-((dv / Math.max(minW, JS * (0.7 + 0.9 * vq(tu / 1.7, rv * 3.3)))) ** 2))); }
            const hJ = 0.3 + wave * 0.13 - 0.62 * gr;
            h = Math.min(hT, hJ + (1 - gr) * 0.5);
          } else {
            wave = (vq(X / 2.4 + 3.1, Y / 2.4 + 7.7) - 0.5) * 2 + (vq(X / 0.9 + 1.3, Y / 0.9 + 4.2) - 0.5) * 0.6;
            h = 0.27 + wave * 0.16 + (vq(X / 0.9 + 3.7, Y / 0.9 + 1.9) - 0.5) * 0.5 + (vq(X / 0.33 + 7.1, Y / 0.33 + 2.2) - 0.5) * 0.1;
          }
          const f = Math.min(1, Math.max(0, ss(0.42, 0.97, bd[i * 4 + 3] / 255) + wave * 0.12));
          const d = -0.32 + 0.45 * f ** 0.8 - h - 0.8 * (1 - Math.min(1, f / 0.08)) - 0.8 * (1 - sv);
          o8[j] = Math.round(Math.min(1, Math.max(0, 0.5 + d / 1.2)) * 255);
          if (TA && sv > 0.95 && f > 0.9) { const dl = Math.min(du, dv); if (dl < 0.05) { nLine++; sLine += o8[j]; } else if (dl > 0.3) { nMid++; sMid += o8[j]; } }
        }
      }
      const T = plane(bw, bh); T.g.putImageData(img, 0, 0);
      M.g.globalCompositeOperation = 'lighten'; M.g.drawImage(T.c, x0, H + y0); // (c's red; its green and blue, the glows', stay)
      T.c.width = T.c.height = 0; wetStats.dots = bw * bh;
    }
    for (const x of [S, B]) x.c.width = x.c.height = 0;
    wetStats.made++; wetStats.ms = Math.round(performance.now() - t0); wetStats.grid = onGrid; wetStats.line = nLine ? Math.round(sLine / nLine) : 0; wetStats.mid = nMid ? Math.round(sMid / nMid) : 0;
  }

  // (9 Dec 2026) the squared distance from each cell to the nearest source cell (src 1), and which one it is (its index):
  // Felzenszwalb and Huttenlocher, down the columns, then along the rows
  function edt2(src, w, h, rx = false, ry = false) {
    const INF = 1e12; const N = w * h; const g = new Float64Array(N); const fy = new Int32Array(N);
    const n = Math.max(rx ? 3 * w : w, ry ? 3 * h : h); const f = new Float64Array(n); const d = new Float64Array(n); const v = new Int32Array(n); const z = new Float64Array(n + 1); const at = new Int32Array(n);
    const run = (len) => {
      let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
      for (let q = 1; q < len; q++) {
        let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
        while (s <= z[k]) { k--; s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
        k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
      }
      k = 0;
      for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; const r = q - v[k]; d[q] = r * r + f[v[k]]; at[q] = v[k]; }
    };
    function sweep(len, repeat) {
      if (!repeat) { run(len); return; }
      f.copyWithin(len, 0, len); f.copyWithin(2 * len, 0, len);
      run(3 * len);
      for (let i = 0; i < len; i++) { d[i] = d[len + i]; at[i] = at[len + i] % len; }
    }
    for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = src[y * w + x] ? 0 : INF; sweep(h, ry); for (let y = 0; y < h; y++) { g[y * w + x] = d[y]; fy[y * w + x] = at[y]; } }
    const out = new Float32Array(N); const ft = new Int32Array(N);
    for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = g[y * w + x]; sweep(w, rx); for (let x = 0; x < w; x++) { out[y * w + x] = d[x]; const xs = at[x]; ft[y * w + x] = fy[y * w + xs] * w + xs; } }
    return { d: out, f: ft };
  }
  // (9 Dec 2026) the largest value within r cells (a square round each cell): along the rows, then down the columns
  function maxFilter(a, w, h, r, rx = false, ry = false) {
    const tmp = new Float32Array(w * h); const out = new Float32Array(w * h); const dq = new Int32Array(Math.max(w, h) + 2 * r); const val = new Float32Array(Math.max(w, h) + 2 * r);
    const line = (size, read, write, periodic) => {
      const pad = periodic ? Math.min(size, r) : 0;
      const len = size + 2 * pad;
      for (let i = 0; i < len; i++) val[i] = read(pad ? (i + size - pad) % size : i);
      let hd = 0; let tl = 0;
      for (let i = 0; i < len + r; i++) {
        if (i < len) { while (tl > hd && val[dq[tl - 1]] <= val[i]) tl--; dq[tl++] = i; }
        const c = i - r; if (c < 0) continue;
        while (dq[hd] < c - r) hd++;
        if (c >= pad && c < pad + size) write(c - pad, val[dq[hd]]);
      }
    };
    for (let y = 0; y < h; y++) line(w, (i) => a[y * w + i], (i, v) => { tmp[y * w + i] = v; }, rx);
    for (let x = 0; x < w; x++) line(h, (i) => tmp[i * w + x], (i, v) => { out[i * w + x] = v; }, ry);
    return out;
  }
  // (9 Dec 2026) the drop's light: toward the sun (Draw's Sun: degrees, 135 the top left; z down), its colour and the
  // sky's, how much of night. From the scene's light, the one it goes to (not each step of its fading): Dawn and Dusk
  // a low sun, warmer; Night and Cave the moon
  function dropLight(sunDeg, dark, mood) {
    const nt = Math.min(1, Math.max(0, ((Number(dark) || 0) - 0.3) / 0.4));
    const low = mood === 'dawn' || mood === 'dusk';
    const el = ((low ? 20 : 48) * Math.PI) / 180; const a = ((Number.isFinite(Number(sunDeg)) && sunDeg !== null && sunDeg !== '' ? Number(sunDeg) : 135) * Math.PI) / 180;
    const day = mood === 'dusk' ? [1.0, 0.72, 0.48] : mood === 'dawn' ? [1.0, 0.8, 0.72] : [1.0, 0.92, 0.78]; const k = low ? 1.45 : 1.65;
    const r3 = (x) => Math.round(x * 1000) / 1000;
    return {
      sun: [Math.cos(el) * Math.cos(a), -Math.cos(el) * Math.sin(a), -Math.sin(el)].map(r3),
      // (at night the scene's darkness lies over the walls as over the map: they keep a moon's light of their own, not
      // darkened twice)
      sunC: day.map((c, i) => r3(c * k * (1 - nt) + [0.5, 0.58, 0.8][i] * 0.95 * nt)),
      skyC: [0.46, 0.53, 0.66].map((c, i) => r3(c * (1 - nt) + [0.4, 0.42, 0.58][i] * nt)),
      night: r3(nt),
    };
  }
  // (9 Dec 2026, Glinn: "make the fog more customizable") Drop's fog: its colour (c, by day: the scene's darkness lies
  // over it at night) and what of it shines (g, in gc). Auto: from what lies below (over the map, from the map's colours,
  // as it was). Lava below and neon streets at night light any fog from below; Toxic and Ember shine by themselves
  // (10 Dec 2026) Drop's drawing while the view moves: the sizes it can have, each way (dropRich picks the biggest the
  // card draws in time; HALF: where nothing is known of the card yet), and how long the view stands still before the
  // full one is drawn (ms)
  const SOFT = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.33, 0.25]; const HALF = 5; const REST = 120;
  const DSCENES = { streets: 1, sea: 2, lava: 3, clouds: 4, void: 5 }; // (9 Dec 2026: what moves far below, DSCN)
  const FOGS = { mist: { c: [0.9, 0.92, 0.96] }, smog: { c: [0.62, 0.53, 0.38] }, toxic: { c: [0.45, 0.8, 0.28], g: 0.45, gc: [0.4, 1, 0.2] }, ember: { c: [0.42, 0.24, 0.17], g: 0.7, gc: [1, 0.38, 0.08] }, neon: { c: [0.55, 0.5, 0.75], g: 0.9, gc: [1, 0.4, 0.8], neon: true } };
  function dropFog(kind, below, night, cyber) {
    const neonSt = below === 'streets' && cyber && night > 0.5;
    let f = FOGS[kind];
    if (!f) {
      f = below === 'dark' ? { c: [0.3, 0.3, 0.34] } : below === 'streets' ? (neonSt ? FOGS.neon : { c: [0.6, 0.58, 0.55] }) : below === 'sea' ? { c: [0.86, 0.9, 0.93] } : below === 'lava' ? { c: [0.32, 0.28, 0.27] }
        : below === 'clouds' ? { c: [0.94, 0.95, 0.98] } : below === 'void' ? { c: [0.5, 0.35, 0.7], g: 0.5, gc: [0.5, 0.25, 0.8] } : { auto: true, c: [0.62, 0.62, 0.66] };
    }
    const out = { auto: !!f.auto, c: f.c, g: f.g || 0, gc: f.gc || [1, 1, 1], neon: !!f.neon };
    if (below === 'lava' && out.g < 1.1) { out.g = 1.1; out.gc = [1, 0.35, 0.08]; out.neon = false; } // (lit from below)
    else if (neonSt && !out.neon && out.g < 0.9) { out.g = 0.9; out.neon = true; }
    return out;
  }
  let dropSeen = false; const dropWasUsed = () => { try { return dropSeen || localStorage.getItem('ts.dropUsed') === '1'; } catch { return dropSeen; } }; // (10 Dec 2026: Drop or Rise was shown on this PC before)
  // Losing a context can wait for its shaders to finish linking. Keep at most one
  // retired context here, and only while its main programs are still being built.
  let retired = null;
  function releaseLayer(gl, ext, programs) {
    const x = gl.getExtension('WEBGL_lose_context');
    if (!x) return;
    let timer;
    const end = performance.now() + 8000;
    const release = () => {
      clearTimeout(timer);
      if (retired === release) retired = null;
      try { x.loseContext(); } catch { /* already lost */ }
    };
    const check = () => {
      if (!ext || gl.isContextLost() || performance.now() >= end ||
          programs.every((p) => gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR))) {
        release();
        return;
      }
      if (retired && retired !== release) retired();
      retired = release;
      timer = setTimeout(check, 50);
    };
    check();
  }
  class Layer {
    // onGone: the context was lost and not given back within a few seconds (the view then makes a new layer)
    constructor(el, onChange, onGone) {
      // (10 Dec 2026) dirty: something of the layer's own changed since its last frame (a picture loaded, a strip drawn)
      this.el = el; this.onChange = () => { this.dirty = true; onChange(); }; this.onGone = onGone || null; this.dead = false; this.lost = false; this.goneT = 0; this.drawn = false; this.src = null; this.want = ''; this.time = 0; this.gustT = 0; this.n = 0; this.hold = 20000; this.goT = 0; this.needs = ''; /* (letSoon) */ this.kinds = { water: false, lava: false, grass: false, glow: false, drop: false };
      this.clock = { water: 0, wet: 0, lava: 0, shimmer: 0, pulse: 0, ripple: 0, wob: 0, drop: 0, fog: 0, wind: 0, traffic: 0, gsmoke: 0, wisps: 0, firelight: 0, flicker: 0, zap: 0, void: 0 }; this.smOff = [0, 0]; this.data = null; this.growKey = ''; this.growAt = 0; // (Beta 3.46: each effect at its own speed; the grass grown by its card's rule)
      this.gl = el.getContext('webgl2', ATTRS);
      if (!this.gl) throw new Error('no WebGL 2 for the living tiles');
      // (5 Dec 2026) lost: the view is told at once (Water and grass fall back to their old drawing); given back: as
      // before; not given back in GONE_MS (too many contexts in the window, and they stay): onGone
      this.onLost = (e) => { e.preventDefault(); this.ok = false; this.lost = true; stats.lost++; clearTimeout(this.goneT); this.goneT = setTimeout(() => { if (!this.dead && this.lost && this.onGone) this.onGone(); }, GONE_MS); this.onChange(); };
      this.back = () => { clearTimeout(this.goneT); this.lost = false; this.start(); const w = this.wantSrc; this.want = ''; if (w) this.source(w); this.onChange(); };
      el.addEventListener('webglcontextlost', this.onLost); el.addEventListener('webglcontextrestored', this.back);
      this.start();
    }
    start() {
      const gl = this.gl; const tS0 = performance.now();
      this.ground = null; this.walls = null; this.fronts = null; // (a new start: the Ground's texture and the walls' pictures are loaded again)
      this.litT = null; this.litOf = -1; // (11 Dec 2026: and an alive map's lights)
      this.sharp = null; this.shNone = null; this.shU = null; // (10 Dec 2026: and a drawing's sharp tiles under the rises)
      if (this.gbuild) clearTimeout(this.gbuild.poll);
      this.gsp = null; this.gbuild = null; this.cAtlas = null; this.pAtlas = null; this.gField = null; this.stNet = null; this.gNet = null; this.riseSt = null; this.dropSub = null; /* (audit 25 Dec 2026: Rise's own state held textures of the lost context, and Rise stayed away until a restart) */ // (and the Ground's scene: its program, its cars and people, its streets)
      // (audit YB1) the three programs are built in the graphics process's own time, as Drop's are: asked for at once,
      // the first living map of the evening held the GM screen still for about one and a half seconds. Until they are
      // ready (mainProgs) the layer draws nothing and the map shows at once
      const ext = gl.getExtension('KHR_parallel_shader_compile');
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!ext && !gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
      const prog = (vs, fs) => { const p = gl.createProgram(); const f = sh(gl.FRAGMENT_SHADER, fs); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, f); gl.linkProgram(p); if (!ext && !gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); const u = {}; return { p, f, u: (n) => (n in u ? u[n] : (u[n] = gl.getUniformLocation(p, n))) }; };
      this.pp = prog(PVS, PFS); this.bp = prog(BVS, BFS); this.dp = prog(PVS, DFS); // (9 Dec 2026: Drop)
      this.mbuild = ext ? { ext, poll: 0 } : null; this.progFail = null;
      // (9 Dec 2026) Drop's full look: drawn once (bkp), then each frame (dcp). Built only once a Drop shows, and in the
      // graphics process's own time (dropProgs): built at once it held the screen still for seconds. Until then, or
      // should it not build, the simple look shows
      this.bakeZero = new Uint32Array(4); this.bkp = null; this.dcp = null; this.dbuild = null; this.dnoise = null;
      this.sdf = null; this.dcache = null; this.dbake = null; this.glowWant = false; this.glowDraw = null;
      this.fences = new Set(); this.bkUsed = false; this.still = false; this.sig = ''; this.tqx = undefined; this.tqUsed = false; this.layT = null; this.layT2 = null; this.cliffPart = null; this.glowPart = null; this.surfPart = null; this.lp = null; this.partKey = '';
      // (10 Dec 2026) where Drop or Rise was used before: its programs built ahead, in the graphics process's own time,
      // so the first one shown has its full look at once (a map that has one starts them sooner, SceneView.drawLiving)
      clearTimeout(this.warmT); this.warmT = dropWasUsed() ? setTimeout(() => { if (!this.dead && this.ok && !this.lost) try { this.dropProgs(true); } catch (err) { console.error(err); } }, 1500) : 0;
      this.quad = gl.createVertexArray(); gl.bindVertexArray(this.quad);
      const qb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, qb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
      this.tex = [null, null, null, null, null]; this.picOf = null; this.blades = null; this.ok = true; this.growKey = '';
      this.kt = [null, null, null, null]; this.keyKey = ''; this.keyAt = 0; this.blank = null; // (15 Dec 2026: the new lights' pictures, made again on a new context)
      stats.ms.start = Math.round(performance.now() - tS0);
    }
    // what to show: { key, pic, mask (urls), x, y, w, h (where the picture lies, map units), g (a square, map units), P (the picture's dots a square) }
    // (Beta 3.58) or { key, make, x, y, w, h, g, P }: make() gives a promise of { pic, mask, P } (paint(): painted grass)
    source(s) {
      this.wantSrc = s;
      if (this.progFail) { this.state = this.progFail; return; } // (YB1: its programs did not build: it stays failed)
      if (!s) { this.want = ''; this.src = null; this.state = 'off'; this.free(); this.letSoon(); return; }
      if (s.key === this.want) { if (this.src && !s.make) Object.assign(this.src, { x: s.x, y: s.y, w: s.w, h: s.h, g: s.g, P: s.P }); return; }
      this.want = s.key; this.state = 'loading';
      const keeps = !s.make && !!s.maskKey && s.maskKey === this.maskKey && !!this.kept && !!this.tex[1]; // (WC2: the same living map: no need to read its picture again)
      const got = s.make ? s.make(() => !this.dead && this.want === s.key) : Promise.all([bitmap(s.pic), keeps ? null : bitmap(s.mask)]).then(([pic, mask]) => ({ pic, mask, P: s.P }));
      got.then(({ pic, mask, P }) => {
        const letGo = () => { if (s.make) return; for (const b of [pic, mask]) if (b && typeof b.close === 'function') { if (this.picOf === b) this.picOf = null; b.close(); } }; // (ours alone: what they hold is freed now)
        if (this.dead || this.want !== s.key || !this.ok) { letGo(); return; }
        try { this.load({ ...s, P }, pic, mask); this.state = 'ready'; } catch (err) { console.error(err); this.src = null; this.state = `failed: ${err && err.message}`; }
        this.letSoon();
        letGo();
        this.onChange();
      }, (err) => {
        if (this.dead || this.want !== s.key) return; // (MP7: an older request that failed late says nothing about the one that is wanted now)
        console.error(err); this.state = `failed: ${err && err.message}`;
        if (s.make) setTimeout(() => { if (this.want === s.key) this.want = ''; }, 3000); // (a video not playing yet: try again)
      });
    }
    // Q2 (open point): a map without living effects: its textures (the map picture with its mip levels and four masks),
    // its blades and the numbers read from them leave the graphics card and memory (they stayed for the whole session)
    free() {
      const gl = this.gl;
      if (!gl || !this.ok) return;
      for (const t of this.tex || []) if (t) gl.deleteTexture(t);
      if (this.glowTex) { gl.deleteTexture(this.glowTex); this.glowTex = null; } this.glowCv = null;
      for (const t of this.kt || []) if (t) gl.deleteTexture(t); this.kt = [null, null, null, null]; this.keyKey = ''; this.keyPx = null; this.codeMap = null; // (15 Dec 2026)
      if (this.litT) { gl.deleteTexture(this.litT.t); this.litT = null; this.litOf = -1; }
      this.dropFree();
      this.tex = [null, null, null, null, null]; this.picOf = null; this.data = null; this.growKey = ''; this.maskKey = null; this.kept = null; this.wetPot = null; this.wetMem = null; this.wetMem2 = null; this.dropPot = null; this.gAlpha = null;
      if (this.blades) { gl.deleteVertexArray(this.blades.vao); gl.deleteBuffer(this.blades.vb); gl.deleteBuffer(this.blades.ib); this.blades = null; }
      this.n = 0;
    }
    // (Glinn 25 Dec 2026: the pictures of Drop's walls and fronts, the Ground's and the kept drawings stayed on the graphics
    // card for the rest of the evening, about 150 MB on a 4K screen) some 20 seconds after the map this layer shows does not need
    // them any more they go. Asked at every map and every new picture of one; the clock starts anew only when what is
    // needed changes, so drawing on a map does not put it off. The files stay loaded: a Drop that comes back has its walls
    // in its first frame
    letSoon() {
      const K = (this.src && this.kinds) || {}; const needs = `${K.drop ? 'drop' : ''}|${K.glow ? 'glow' : ''}`;
      if (needs === this.needs) return;
      this.needs = needs; clearTimeout(this.goT); this.goT = setTimeout(() => this.letUnused(), this.hold);
    }
    letUnused() {
      this.goT = 0; const gl = this.gl;
      if (this.dead || !this.ok || this.lost || gl.isContextLost()) return; // (a lost context took them along)
      if (this.state === 'loading') { this.goT = setTimeout(() => this.letUnused(), 2000); return; } // (a map is just coming: it may need them)
      const K = (this.src && this.kinds) || {};
      if (!K.glow) this.partGone('glowPart');
      if (K.drop) return;
      this.partsGone();
      const Wd = this.walls; if (Wd && Wd.t) { gl.deleteTexture(Wd.t); Wd.t = null; Wd.key = null; Wd.have = []; }
      const Fd = this.fronts; if (Fd && Fd.t) { gl.deleteTexture(Fd.t); Fd.t = null; Fd.key = null; Fd.ok = false; }
      const G = this.ground; if (G && G.t) { gl.deleteTexture(G.t); G.t = null; }
      if (this.litT) { gl.deleteTexture(this.litT.t); this.litT = null; this.litOf = -1; }
      this.dropBufFree(this.dcache, this.dbake); this.dcache = null; this.dbake = null;
      const F = this.sdf; if (F && F.t) gl.deleteTexture(F.t); if (F && F.t2) gl.deleteTexture(F.t2); this.sdf = null;
      this.riseFree();
      const N = this.stNet; if (N) for (const t of [N.tp, N.tl, N.tb, N.tw]) if (t) gl.deleteTexture(t); this.stNet = null;
      if (!this.groundOn) { this.glowDraw = null; this.glowWant = false; } // (a Ground's scene has its own)
      stats.let = (stats.let || 0) + 1;
    }
    load(s, pic, mask) {
      const gl = this.gl;
      const most = gl.getParameter(gl.MAX_TEXTURE_SIZE); // (a map picture larger than the graphics card takes goes to it smaller; it stayed black)
      const fit = (img) => { const [w, h] = sizeOf(img); const k = most / Math.max(w, h); if (!(k < 1)) return img; const c = document.createElement('canvas'); c.width = Math.max(1, Math.floor(w * k)); c.height = Math.max(1, Math.floor(h * k)); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height); return c; };
      const up = (unit, img, old, mips) => {
        if (old) gl.deleteTexture(old);
        const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fit(img));
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        if (mips) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); } else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        return t;
      };
      const [pw, ph] = sizeOf(pic);
      const same = pic === this.picOf && this.tex[0] && pic.tagName !== 'VIDEO'; // (the same picture as before: it is on the graphics card already)
      const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return { c, g: c.getContext('2d', { willReadFrequently: true }) }; };
      // Speed 3 (Open Point WC2): a drawn map's picture is new after every edit, and with it everything here was made
      // again: four mask pictures sent to the graphics card, three read back, and every blade of grass grown anew
      // (measured: 150 to 200 ms in each window for a 40 x 30 map, also for a pillar far from the grass). Now, when the
      // living map is the one this layer has (s.maskKey), only the new picture goes to the card; and the blades stay
      // where the floor under the grass looks the same as before
      const keeps = !!s.maskKey && s.maskKey === this.maskKey && !!this.kept && !!this.tex[1];
      let W; let H; let kinds; let md = null; let td = null;
      if (keeps) {
        ({ W, H, kinds } = this.kept); md = this.data && this.data.md; td = this.data && this.data.td;
        const t0 = performance.now(); this.tex[0] = same ? this.tex[0] : up(0, pic, this.tex[0], true); stats.ms.up = Math.round(performance.now() - t0);
        stats.kept++;
      } else {
        // the living map's four parts (a b over c d), each a picture of its own (so that none bleeds into its neighbour)
        const [mw, mh] = sizeOf(mask);
        W = mw >> 1; H = mh >> 1;
        if (W < 1 || H < 1) throw new Error('the living map is empty');
        const part = (n) => { const x = canvasOf(W, H); x.g.drawImage(mask, (n % 2) * W, Math.floor(n / 2) * H, W, H, 0, 0, W, H); return x; };
        const A = part(0); const B = part(1); const C = part(2); const D = part(3);
        this.tex = [same ? this.tex[0] : up(0, pic, this.tex[0], true), up(1, A.c, this.tex[1], true), up(2, B.c, this.tex[2], true), up(3, C.c, this.tex[3], false), up(4, D.c, this.tex[4], false)];
        // read once: what kinds there are; kept for the blades (they are grown again when the grass's rule changes)
        md = A.g.getImageData(0, 0, W, H).data; const bd = B.g.getImageData(0, 0, W, H).data; td = D.g.getImageData(0, 0, W, H).data; const cd = C.g.getImageData(0, 0, W, H).data;
        for (const x of [A, B, C, D]) x.c.width = x.c.height = 0;
        kinds = { water: false, lava: false, grass: false, glow: false, wet: false, drop: false };
        for (let i = 0; i < md.length; i += 4 * 7) { if (md[i] > 40) kinds.water = true; if (md[i + 1] > 40) kinds.lava = true; if (md[i + 2] > 40) kinds.grass = true; if (bd[i] > 40) kinds.glow = true; if (cd[i] > 8) kinds.wet = true; if (bd[i + 1] > 40) kinds.drop = true; }
        if (!kinds.drop) for (let i = 1; i < bd.length; i += 4) if (bd[i] > 40) { kinds.drop = true; break; }
        // (9 Dec 2026) where the ground falls away, kept for Drop's walls (dropField)
        this.dropPot = kinds.drop ? (() => { const a = new Uint8Array(W * H); for (let i = 0; i < a.length; i++) a[i] = bd[i * 4 + 1]; return a; })() : null;
        this.dropSlot = kinds.drop ? (() => { const a = new Uint8Array(W * H); let any = false; for (let i = 0; i < a.length; i++) { a[i] = bd[i * 4 + 2]; if (a[i]) any = true; } return any ? a : null; })() : null; // (9 Dec 2026: each drawn floor's place, for dropField)
        // (6 Dec 2026) the wet floor's water lines, kept for its mirror of the lights (wetMask)
        if (!kinds.wet) for (let i = 0; i < cd.length; i += 4) if (cd[i] > 8) { kinds.wet = true; break; }
        this.wetPot = kinds.wet ? (() => { const a = new Uint8Array(W * H); for (let i = 0; i < a.length; i++) a[i] = cd[i * 4]; return a; })() : null; this.wetMem = null; this.wetMem2 = null;
        // (15 Dec 2026) which of the glows: the six new ones (c's blue over its green), Shimmer, Pulse, Ripple; for Live
        // wires and Void tendrils where each lies (codeMap: 1 + which), for their anchors and roots
        if (kinds.glow) {
          const NK = ['gsmoke', 'wisps', 'firelight', 'flicker', 'zap', 'void']; let code = null;
          for (let i = 0, p = 0; i < cd.length; i += 4, p++) {
            if (bd[i] <= 40) continue; const g = cd[i + 1]; const b = cd[i + 2];
            if (b > g + 1 && b > 40) { const w = Math.min(5, Math.max(0, Math.round((g / b) / 0.1412))); kinds[NK[w]] = true; if (w >= 4) { if (!code) code = new Uint8Array(W * H); code[p] = w + 1; } }
            else if (g > 40) { if (g < 127) kinds.shim = true; else if (g < 212) kinds.pulse = true; else kinds.rip = true; }
          }
          this.codeMap = code ? { code, w: W, h: H } : null;
        } else this.codeMap = null;
        // (15 Dec 2026) which glow is painted where, for their soft light (softLight): 2 Shimmer, 3 Pulse, 4 Ripple, 5 and up
        // the six new ones; 16 added: Ember glow
        { const km = new Uint8Array(W * H); let any = false;
          for (let i = 0, q = 0; i < cd.length; i += 4, q++) {
            let k = 0;
            if (bd[i] > 40) { const g = cd[i + 1]; const b = cd[i + 2]; if (b > g + 1 && b > 40) k = 5 + Math.min(5, Math.max(0, Math.round((g / b) / 0.1412))); else if (g > 40) k = g < 127 ? 2 : g < 212 ? 3 : 4; }
            if (md[i + 1] > 40) k |= 16;
            if (k) { km[q] = k; any = true; }
          }
          this.kindMap = any ? { a: km, w: W, h: H, n: (this.kindN = (this.kindN || 0) + 1) } : null; }
        stats.made++;
      }
      if (!same) this.picN = (this.picN || 0) + 1; // (9 Dec 2026: Drop's walls take colours from it)
      // (9 Dec 2026) a Ground scene: where the map picture is (its alpha, up to two cells a square), for groundField
      if (s.ground && pic.tagName !== 'VIDEO') {
        if (!same || !this.gAlpha) {
          const sqx = s.w / s.g; const sqy = s.h / s.g; const k = Math.min(2, 1024 / Math.max(1, sqx), 1024 / Math.max(1, sqy));
          const gw = Math.max(2, Math.round(sqx * k)); const gh = Math.max(2, Math.round(sqy * k));
          const A = canvasOf(gw, gh); A.g.drawImage(pic, 0, 0, gw, gh); const ad = A.g.getImageData(0, 0, gw, gh).data; A.c.width = A.c.height = 0;
          const a = new Uint8Array(gw * gh); for (let i = 0; i < a.length; i++) a[i] = ad[i * 4 + 3];
          this.gAlpha = { w: gw, h: gh, a, n: (this.gAlpha ? this.gAlpha.n : 0) + 1 };
        }
      } else this.gAlpha = null;
      this.picOf = pic;
      const Pm = (s.P * W) / pw; // the map's dots a square
      this.kinds = kinds;
      // (15 Dec 2026) the picture small, for what the new lights, Glints and Floor light react to (made again for another picture)
      const wantKeys = ['gsmoke', 'wisps', 'firelight', 'flicker', 'zap', 'void', 'shim', 'rip', 'pulse', 'lava'].some((x) => kinds[x]) && pic.tagName !== 'VIDEO';
      if (wantKeys) { if (!same || !this.keyPx) { const t0 = performance.now(); this.keyPx = keyPixels(pic, pw, ph, s.P); this.keyPx.n = this.picN || 0; this.keyKey = ''; stats.ms.keyPx = Math.round(performance.now() - t0); } }
      else this.keyPx = null;
      this.keyKey = ''; // (what they found is looked for again: the painted areas may have changed)
      // (7 Dec 2026) the map's own lights, for a wet floor to mirror: made when the picture is another one (a video's
      // picture changes all the time: none)
      if (kinds.wet && pic.tagName !== 'VIDEO') {
        if (!same || !this.glowTex) { const t0 = performance.now(); const c = makeGlow(pic, pw, ph, s.P); this.glowTex = up(5, c, this.glowTex, false); this.glowCv = c; stats.ms.glow = Math.round(performance.now() - t0); stats.glows = (stats.glows || 0) + 1; }
      } else if (this.glowTex) { gl.deleteTexture(this.glowTex); this.glowTex = null; this.glowCv = null; }
      const prior = this.src;
      this.src = { ...s, pw, ph, Pm };
      this.maskKey = s.maskKey || null; this.kept = { W, H, kinds };
      if (!kinds.grass) { this.data = null; this.growKey = ''; this.grow(this.lastGrass || {}); return; }
      // A stroke elsewhere leaves these blades and their floor picture in place.
      const last = this.data;
      if (same && s.make && prior && prior.make && last && last.W === W && last.H === H && last.Pm === Pm
          && prior.x === s.x && prior.y === s.y && prior.w === s.w && prior.h === s.h && this.blades && sameGrass(last, md, td)) {
        this.data = { ...last, md, td };
        stats.bladesKept++;
        return;
      }
      // the floor's colours at the living map's size: what the blades take theirs from
      const t1 = performance.now(); const F = canvasOf(W, H); F.g.drawImage(pic, 0, 0, W, H); const pd = F.g.getImageData(0, 0, W, H).data; F.c.width = F.c.height = 0; stats.ms.read = Math.round(performance.now() - t1); stats.ms.size = [W, H, pw, ph];
      const was = this.data;
      const t2 = performance.now(); const sf = keeps && was && was.Pm === Pm && this.blades && sameFloor(was.pd, pd, md); stats.ms.cmp = Math.round(performance.now() - t2);
      if (sf) { stats.bladesKept++; return; } // (the blades as they stand)
      this.data = { W, H, md, pd, td, Pm };
      this.growKey = ''; this.grow(this.lastGrass || {});
      stats.grown++;
    }
    // The blades. Where they stand and how long they are follows the grass card's "Grows on" (Beta 3.46, Glinn):
    //   all     everywhere the effect was drawn
    //   bright  most and longest where the floor is brightest, least where it is darkest (measured near by, so each
    //           tile is judged against itself)
    //   dark    the other way round
    //   colour  where the floor is close to a colour picked from it (Range: how close)
    grow(G) {
      const gl = this.gl; const s = this.src; const D = this.data;
      const rule = ['bright', 'dark', 'colour'].includes(G.grow) ? G.grow : 'all';
      this.growKey = `${rule}|${rule === 'colour' ? `${G.growColor}|${G.range}` : ''}`; this.growAt = performance.now();
      if (this.blades) { gl.deleteVertexArray(this.blades.vao); gl.deleteBuffer(this.blades.vb); gl.deleteBuffer(this.blades.ib); this.blades = null; }
      this.n = 0;
      if (!D || !s) return;
      const { W, H, md, pd, td, Pm } = D;
      const sqx = Math.ceil(W / Pm); const sqy = Math.ceil(H / Pm);
      const lumAt = (k) => (pd[k] * 0.3 + pd[k + 1] * 0.59 + pd[k + 2] * 0.11) / 255;
      // bright / dark: the darkest and brightest of the floor under the grass, in fields of three squares
      const CELL = 3; const cx = Math.ceil(sqx / CELL) + 1; const cy = Math.ceil(sqy / CELL) + 1; let lo = null; let hi = null;
      if (rule === 'bright' || rule === 'dark') {
        lo = new Float32Array(cx * cy).fill(-1); hi = new Float32Array(cx * cy);
        const step = Math.max(1, Math.round(Pm / 10)); const hist = new Uint32Array(32);
        for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
          hist.fill(0); let n = 0;
          const x0 = Math.max(0, Math.round((i - 0.5) * CELL * Pm)); const x1 = Math.min(W, Math.round((i + 0.5) * CELL * Pm)); const y0 = Math.max(0, Math.round((j - 0.5) * CELL * Pm)); const y1 = Math.min(H, Math.round((j + 0.5) * CELL * Pm));
          for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) { const k = (y * W + x) * 4; if (md[k + 2] > 40 && pd[k + 3] > 128) { hist[Math.min(31, Math.floor(lumAt(k) * 32))]++; n++; } }
          if (n < 12) continue;
          let a = 0; let c = 0; while (a < 31 && c + hist[a] < n * 0.08) c += hist[a++];
          let b = 31; c = 0; while (b > 0 && c + hist[b] < n * 0.08) c += hist[b--];
          lo[j * cx + i] = a / 32; hi[j * cx + i] = (b + 1) / 32;
        }
      }
      const span = (fx, fy) => { // (the darkest and brightest near a spot, between the fields around it)
        const u = fx / CELL; const v = fy / CELL; const i0 = Math.floor(u); const j0 = Math.floor(v); let a = 0; let b = 0; let wsum = 0;
        for (let dj = 0; dj <= 1; dj++) for (let di = 0; di <= 1; di++) {
          const i = Math.min(cx - 1, i0 + di); const j = Math.min(cy - 1, j0 + dj); const q = j * cx + i; if (lo[q] < 0) continue;
          const w = (di ? u - i0 : 1 - (u - i0)) * (dj ? v - j0 : 1 - (v - j0)) + 1e-3; a += lo[q] * w; b += hi[q] * w; wsum += w;
        }
        return wsum ? [a / wsum, b / wsum] : [0, 1];
      };
      const hex = /^#[0-9a-f]{6}$/.test(String(G.growColor || '')) ? G.growColor : '#5c8a34';
      const tc = [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
      const range = Math.min(1, Math.max(0.05, Number(G.range) || 0.5));
      let grassSq = 0; // (how many squares of grass, roughly: to stay under the most blades a map may have)
      for (let y = 0; y < sqy; y++) for (let x = 0; x < sqx; x++) { const k = (Math.min(H - 1, Math.round((y + 0.5) * Pm)) * W + Math.min(W - 1, Math.round((x + 0.5) * Pm))) * 4; if (md[k + 2] > 40) grassSq += md[k + 2] > 190 ? 1 : SHORT / TALL; }
      const thin = Math.min(1, MAX / Math.max(1, grassSq * TALL));
      let seed = 12345; const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      const out = [];
      for (let sy = 0; sy < sqy; sy++) for (let sx = 0; sx < sqx; sx++) {
        const kc = (Math.min(H - 1, Math.round((sy + 0.5) * Pm)) * W + Math.min(W - 1, Math.round((sx + 0.5) * Pm))) * 4;
        // (a square without grass at its middle and corners is skipped quickly)
        const probe = (fx, fy) => md[(Math.min(H - 1, Math.max(0, Math.round((sy + fy) * Pm))) * W + Math.min(W - 1, Math.max(0, Math.round((sx + fx) * Pm)))) * 4 + 2] > 40;
        if (!(md[kc + 2] > 40 || probe(0.1, 0.1) || probe(0.9, 0.1) || probe(0.1, 0.9) || probe(0.9, 0.9))) continue;
        const n = Math.round(TALL * thin);
        for (let i = 0; i < n; i++) {
          const fx = sx + rnd(); const fy = sy + rnd(); const r0 = rnd(); const r1 = rnd(); const r2 = rnd(); const r3 = rnd(); const r4 = rnd();
          const x = Math.min(W - 2, Math.max(1, Math.round(fx * Pm))); const y = Math.min(H - 2, Math.max(1, Math.round(fy * Pm))); const k = (y * W + x) * 4;
          const b = md[k + 2]; if (b < 40 || md[k] > 8 || md[k + 1] > 8 || pd[k + 3] < 128) continue; // (grass, and a floor under it: none in the void)
          let len = b / 255; if (len < 0.75 && i >= n * (SHORT / TALL)) continue; // (short grass: fewer)
          let cr = 0; let cg = 0; let cb = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const j = ((y + dy) * W + x + dx) * 4; cr += pd[j]; cg += pd[j + 1]; cb += pd[j + 2]; }
          cr /= 2295; cg /= 2295; cb /= 2295;
          // where the grass's rule wants it: most and longest where it fits best, a little even where it fits least
          let fit = 1;
          if (rule === 'bright' || rule === 'dark') { const [a, z] = span(fx, fy); const t = Math.min(1, Math.max(0, (cr * 0.3 + cg * 0.59 + cb * 0.11 - a) / Math.max(0.05, z - a))); fit = rule === 'bright' ? t : 1 - t; }
          else if (rule === 'colour') { const d = Math.sqrt(0.3 * (cr - tc[0]) ** 2 + 0.59 * (cg - tc[1]) ** 2 + 0.11 * (cb - tc[2]) ** 2); const t = Math.min(1, Math.max(0, (d - 0.3 * range) / (0.3 * range))); fit = 1 - t * t * (3 - 2 * t); }
          if (rule !== 'all') { if (r4 > 0.05 + 0.95 * fit * fit) continue; len *= 0.4 + 0.6 * fit; }
          // its colour: the floor's under it, or the one picked for this grass, lighter and darker with the floor
          const own = td[k] + td[k + 1] + td[k + 2] > 24;
          if (own) { const l = 0.55 + 0.9 * (cr * 0.3 + cg * 0.59 + cb * 0.11); cr = (td[k] / 255) * l; cg = (td[k + 1] / 255) * l; cb = (td[k + 2] / 255) * l; } else { cr *= 1.1; cg *= 1.12; cb *= 1.05; }
          out.push(s.x + (fx / sqx) * (sqx * Pm / W) * s.w, s.y + (fy / sqy) * (sqy * Pm / H) * s.h, r0, r1, r2, r3, Math.min(1, cr), Math.min(1, cg), Math.min(1, cb), own ? -len : len);
        }
      }
      // (in no order, so that drawing fewer of them thins the grass evenly)
      const N = out.length / 10; const arr = new Float32Array(out);
      for (let i = N - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); for (let c = 0; c < 10; c++) { const t = arr[i * 10 + c]; arr[i * 10 + c] = arr[j * 10 + c]; arr[j * 10 + c] = t; } }
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const strip = []; for (let i = 0; i <= SEG; i++) strip.push(i / SEG, -1, i / SEG, 1);
      const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(strip), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      const ib = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ib); gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
      const at = (l, n, o) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 40, o); gl.vertexAttribDivisor(l, 1); };
      at(1, 2, 0); at(2, 4, 8); at(3, 4, 24);
      gl.bindVertexArray(null);
      this.blades = { vao, vb, ib, n: N };
      this.n = N;
    }
    // one frame. wind: { dir (degrees, where it blows to), strength }; matrix: map units → canvas dots, [k, e, f]
    // (a scale and a shift) or [a, b, c, d, e, f] as a canvas setTransform takes it (5 Dec 2026: the map picture may
    // be turned: the layer draws it turned the same way, instead of staying off);
    // set: the map's settings for what moves (map.live: grass, water, lava, shimmer, pulse, ripple); few: fewer
    // blades (Effects quality Low); look: the map's colours as scene-view's lookOf gives them (20 numbers, a 4×5 colour
    // matrix) or null (5 Dec 2026: taken in the shaders; a CSS filter on the canvas wiped the light). (8 Dec 2026: the
    // weather's rain is no longer handed over: a wet floor has Drops of its own, set.wet.drip)
    // (15 Dec 2026) the six new lights, Shimmer's Glints and Ripple's Floor light: what they react to (made again when the
    // picture, the painted areas or a setting it depends on change; while a slider is dragged at most every 150 ms) and
    // their uniforms. Effects not on the map: strength 0, nothing found, nothing drawn
    // (15 Dec 2026) the glows' soft light for the view's darkness (makeSoft), or null (no darkness, none painted, Light 0).
    // Made again when the picture, what is painted or a setting it depends on changes (a slider dragged: every 150 ms at
    // the most). → { n (another one: counts up), x, y, w, h (the picture, in map units), layers: [{ img, tint, fire }] }
    softLight(set, dark) {
      const K = this.keyPx; const km = this.kindMap; const sc = this.src;
      if (!((dark || 0) > 0.02) || !K || !km || !sc || stats.softOff) { this.soft = null; this.softKey = ''; return null; }
      const S = set || {}; const num = (o, k, d, a, b) => { const v = o && Number(o[k]); return Number.isFinite(v) && o[k] != null ? Math.min(b, Math.max(a, v)) : d; };
      const r2 = (v) => Math.round(v * 50) / 50; const kd = this.kinds || {};
      const hueOf = (o) => { const c = /^#[0-9a-f]{6}$/i.test(String((o && o.color) || '')) ? [1, 3, 5].map((i) => parseInt(o.color.slice(i, i + 2), 16) / 255) : null; return c ? hsvOf(c[0], c[1], c[2])[0] : autoHue(K); };
      const list = [];
      const add = (on, fx, kind, dl, dr, more) => { if (!on) return; const o = S[fx]; const light = r2(num(o, 'light', dl, 0, 1)); if (light <= 0.004) return; list.push({ fx, kind, light, D: r2(0.5 + 11.5 * num(o, 'reach', dr, 0, 1)), range: r2(num(o, 'range', 0.5, 0, 1)), ...more }); };
      add(kd.lava, 'lava', 0, 0.4, 0.3, { lava: true });
      add(kd.shim, 'shimmer', 2, 0.35, 0.3); add(kd.pulse, 'pulse', 3, 0.35, 0.3); add(kd.rip, 'ripple', 4, 0.35, 0.3);
      add(kd.gsmoke, 'gsmoke', 5, 0.25, 0.15, { hue: kd.gsmoke ? r2(hueOf(S.gsmoke)) : 0 }); add(kd.wisps, 'wisps', 6, 0.35, 0.3, { hue: kd.wisps ? r2(hueOf(S.wisps)) : 0 });
      add(kd.firelight, 'firelight', 7, 0.6, 0.4, { fire: true }); add(kd.flicker, 'flicker', 8, 0.35, 0.3);
      if (!list.length) { this.soft = null; this.softKey = ''; return null; }
      const key = JSON.stringify([K.n, km.n, list]);
      if (key === this.softKey) return this.soft;
      if (this.softKey && performance.now() - (this.softAt || 0) < 150) return this.soft;
      this.softKey = key; this.softAt = performance.now();
      const t0 = performance.now(); const n = K.w * K.h;
      const around = () => { // (how bright the floor is around, as makeKeys has it for Glints and Floor light)
        if (K.ar) return K.ar; const { w, h } = K; const r = Math.max(1, Math.round(0.15 * K.d)); const bl = blurF(K.L, w, h, r, r); const st = Math.max(1, Math.round(0.67 * K.d)); const ar = new Float32Array(n);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s1 = bl[y * w + Math.min(w - 1, x + st)]; const s2 = bl[y * w + Math.max(0, x - st)]; const s3 = bl[Math.min(h - 1, y + st) * w + x]; const s4 = bl[Math.max(0, y - st) * w + x]; ar[y * w + x] = Math.min(Math.max(Math.min(s1, s2), Math.min(s3, s4)), Math.min(Math.max(s1, s2), Math.max(s3, s4))); }
        return (K.ar = ar); };
      const wide = () => { if (K.wd) return K.wd; const r = Math.max(1, Math.round(0.35 * K.d)); return (K.wd = blurF(K.L, K.w, K.h, r, r)); }; // (for a sign: what is round it)
      for (const e of list) {
        const R = e.range;
        if (e.lava) e.resp = (i) => Math.max(0, Math.min(1, (K.px[i * 4] / 255 - 1.25 * (K.px[i * 4 + 2] / 255) - (0.38 - 0.36 * R)) * 2.4));
        else if (e.kind >= 2 && e.kind <= 4) { const ar = around(); e.resp = (i) => shineJ(K, i, ar[i], R); }
        else if (e.kind === 5 || e.kind === 6) { const hue = hueOf(S[e.fx]); e.resp = (i) => glowJ(K, i, hue, R); }
        else if (e.kind === 7) e.resp = (i) => warmJ(K, i, R);
        else { const wd = wide(); e.resp = (i) => neonJ(K, i, R) * (0.03 + 0.97 * ssJ(0.06, 0.2, K.L[i] - wd[i])); }
      }
      const layers = makeSoft(K, km, list);
      this.softN = (this.softN || 0) + 1;
      this.soft = layers.length ? { n: this.softN, x: sc.x, y: sc.y, w: sc.w, h: sc.h, layers } : null;
      stats.soft = { ms: Math.round(performance.now() - t0), made: this.softN, layers: layers.map((l) => [l.fire ? 'fire' : 'steady', l.top, l.img.width, l.img.height]), list: list.map((e) => [e.fx, e.light, e.D]) };
      return this.soft;
    }
    newLights(P, S, num, a) {
      const gl = this.gl; const kd = this.kinds || {}; const K = this.keyPx;
      const hex = (v) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16) / 255) : null);
      // a colour: Auto (the map's strongest glowing colour) or the one picked; its hue for what reacts, its colour to draw in
      const colourOf = (o, none) => { const c = hex(o && o.color); if (c) { const m = Math.max(c[0], c[1], c[2], 0.05); return { hue: hsvOf(c[0], c[1], c[2])[0], rgb: c.map((x) => x / m) }; } const h = K ? autoHue(K) : -1; return { hue: h, rgb: h >= 0 ? hsvRgb(h, 0.78, 1) : none }; };
      const r2 = (v) => Math.round(v * 50) / 50;
      const sm = kd.gsmoke ? colourOf(S.gsmoke, [0.6, 0.65, 0.6]) : null; const wi = kd.wisps ? colourOf(S.wisps, [0.85, 0.9, 1]) : null;
      const zc = kd.zap ? (hex(S.zap && S.zap.color) ? colourOf(S.zap) : { hue: -1, rgb: [0.72, 0.86, 1] }) : null; // (Live wires: Auto is a pale blue-white)
      let vc = kd.void ? colourOf(S.void, [0.62, 0.3, 1]) : null;
      if (vc && vc.hue < 0 && K && !hex(S.void && S.void.color)) { const h = autoHueFaint(K); if (h >= 0) vc = { hue: h, rgb: hsvRgb(h, 0.78, 1) }; } // (a faint glow: its tendrils on it)
      const glint = kd.shim ? num(S.shimmer, 'glint', 0.6, 0, 1) : 0; const floor = kd.rip ? num(S.ripple, 'floor', 0.5, 0, 1) : 0;
      const o = K ? {
        smoke: sm ? { hue: sm.hue, range: r2(num(S.gsmoke, 'range', 0.5, 0, 1)) } : null, wisps: wi ? { hue: wi.hue, range: r2(num(S.wisps, 'range', 0.5, 0, 1)) } : null,
        fire: kd.firelight ? r2(num(S.firelight, 'range', 0.5, 0, 1)) : null, flick: kd.flicker ? r2(num(S.flicker, 'range', 0.5, 0, 1)) : null,
        glint: glint > 0 ? r2(num(S.shimmer, 'range', 0.5, 0, 1)) : null, floor: floor > 0 ? r2(num(S.ripple, 'range', 0.5, 0, 1)) : null,
        void: vc && this.codeMap ? { hue: vc.hue, range: r2(num(S.void, 'range', 0.5, 0, 1)) } : null, zap: zc && this.codeMap ? r2(num(S.zap, 'range', 0.5, 0, 1)) : null,
      } : null;
      const key = o ? JSON.stringify([K.n, o]) : '';
      if (key !== this.keyKey && (!this.keyKey || performance.now() - this.keyAt > 150)) {
        this.keyKey = key; this.keyAt = performance.now();
        for (const t of this.kt) if (t) gl.deleteTexture(t); this.kt = [null, null, null, null];
        const any = o && (o.smoke || o.wisps || o.fire != null || o.flick != null || o.glint != null || o.floor != null || o.void || o.zap != null);
        if (any) {
          const t0 = performance.now(); const r = makeKeys(K, { ...o, ...(this.codeMap ? { code: this.codeMap.code, cw: this.codeMap.w, ch: this.codeMap.h } : {}) });
          const mk = (unit, w, h, data, mips) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mips ? gl.LINEAR : gl.NEAREST);
            if (mips) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); } else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
            return t; };
          this.kt = [mk(6, K.w, K.h, r.k1, true), r.k2 ? mk(7, K.w, K.h, r.k2, true) : null, r.vc ? mk(8, r.vc.w, r.vc.h, r.vc.data, false) : null, r.zc ? mk(9, r.zc.w, r.zc.h, r.zc.data, false) : null];
          this.warmAny = r.warm; stats.keys = { ms: Math.round(performance.now() - t0), made: ((stats.keys && stats.keys.made) || 0) + 1, auto: K ? autoHue(K) : -1, size: [K.w, K.h], roots: r.vc ? Math.round(r.vc.data.filter((x, i) => i % 4 === 2 && x).length) : 0, vw: r.vc ? Math.round(r.vc.data.reduce((a, x, i) => a + (i % 4 === 2 && x ? 0.45 + 0.55 * (x / 255) : 0), 0)) : 0, anchors: r.zc ? r.zc.data.filter((x, i) => i % 4 === 2 && x).length : 0 };
        }
      }
      if (!this.blank) { this.blank = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + 6); gl.bindTexture(gl.TEXTURE_2D, this.blank); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); }
      for (let i = 0; i < 4; i++) { gl.activeTexture(gl.TEXTURE0 + 6 + i); gl.bindTexture(gl.TEXTURE_2D, this.kt[i] || this.blank); }
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(P.u('uK1'), 6); gl.uniform1i(P.u('uK2'), 7); gl.uniform1i(P.u('uVc'), 8); gl.uniform1i(P.u('uZc'), 9);
      const on = !!this.kt[0]; const pw = (fx, k) => (on && kd[fx] ? num(S[fx], 'power', 1, 0, 2) : 0) * (k == null ? 1 : k);
      gl.uniform1f(P.u('uKd'), K ? K.d : 1);
      gl.uniform4f(P.u('uNPow'), sm && sm.hue >= 0 ? pw('gsmoke') : 0, wi && wi.hue >= 0 ? pw('wisps') : 0, pw('firelight'), pw('flicker'));
      gl.uniform4f(P.u('uNTime'), this.clock.gsmoke, this.clock.wisps, this.clock.firelight, this.clock.flicker);
      gl.uniform4f(P.u('uNRange'), num(S.gsmoke, 'range', 0.5, 0, 1), num(S.wisps, 'range', 0.5, 0, 1), num(S.firelight, 'range', 0.5, 0, 1), num(S.flicker, 'range', 0.5, 0, 1));
      gl.uniform4f(P.u('uNHue'), sm ? sm.hue : -1, wi ? wi.hue : -1, num(S.wisps, 'amount', 0.5, 0, 1), 0.32 + 1.7 * num(S.firelight, 'reach', 0.4, 0, 1)); // (15 Dec 2026: the pool's size follows Reach; at its default the size it had)
      gl.uniform1f(P.u('uWiR'), 0); // (15 Dec 2026, Glinn: "weird sqare boarders": the wisps' pools were cut at their cells; their light is softLight's now)
      gl.uniform3fv(P.u('uSmC'), sm ? sm.rgb : [0, 0, 0]); gl.uniform3fv(P.u('uWiC'), wi ? wi.rgb : [0, 0, 0]);
      gl.uniform1f(P.u('uSmWind'), num(S.gsmoke, 'wind', 1, 0, 1) >= 0.5 ? 1 : 0); gl.uniform2f(P.u('uSmOff'), this.smOff[0], this.smOff[1]); gl.uniform2f(P.u('uSmDir'), Math.cos(a), Math.sin(a)); gl.uniform1f(P.u('uSmLen'), 0.3 + 1.6 * Math.min(3, Math.max(0, (this.windNow && this.windNow.strength) || 0)));
      gl.uniform2f(P.u('uGX'), on && this.kt[1] ? glint : 0, on && this.kt[1] ? floor : 0);
      gl.uniform4f(P.u('uZap'), num(S.zap, 'often', 0.5, 0, 1), num(S.zap, 'sparks', 1, 0, 2), zc && this.kt[3] ? 1 : 0, ZAP_CELL); gl.uniform3fv(P.u('uZapC'), zc ? zc.rgb : [0, 0, 0]); gl.uniform1f(P.u('uZapT'), this.clock.zap);
      gl.uniform4f(P.u('uVoid'), num(S.void, 'reach', 0.6, 0, 1), num(S.void, 'eyes', 0.25, 0, 1), vc && this.kt[2] ? 1 : 0, VOID_CELL); gl.uniform3fv(P.u('uVoidC'), vc ? vc.rgb : [0, 0, 0]); gl.uniform1f(P.u('uVoidT'), this.clock.void); gl.uniform1f(P.u('uVoidA'), num(S.void, 'amount', 0.6, 0, 1));
      // (with one of the new ones on the map, Shimmer, Pulse and Ripple light only where they are painted: the soft rim
      // of the new ones' areas reads as Shimmer's)
      if (['gsmoke', 'wisps', 'firelight', 'flicker', 'zap', 'void'].some((x) => kd[x])) gl.uniform3f(P.u('uGPow'), kd.shim ? num(S.shimmer, 'power', 1, 0, 2) : 0, kd.pulse ? num(S.pulse, 'power', 1, 0, 2) : 0, kd.rip ? num(S.ripple, 'power', 1, 0, 2) : 0);
    }
    frame({ dt, wind, matrix, copies, set, quality = 'high', few, whirls, look, grainOn, drop, force, sharp, dark, parts = 0, glows = 0 }) { // (grainOn: the wet floor's Grain while its mirror is drawn by wet-glint.js, which then shows the map's lights as glitter)
      this.windNow = wind; // (the smoke's plume reads its strength, newLights)
      if (stats.freeze) dt = 0; // (15 Dec 2026, the self-test: every clock stands, so two frames can be compared. 16 Dec: its own name; stats.still counts the frames not drawn, and the first of those stopped every clock)
      const gl = this.gl; const s = this.src;
      if (!this.ok || gl.isContextLost()) return false;
      if (!this.mainProgs()) return false; // (YB1: still being built)
      // (10 Dec 2026, Glinn: "run effortlessly on low end systems") nothing in the last frame moved (a Rise; a Drop
      // without fog, a scene below or falling water) and nothing else is asked for than it showed: the picture on the
      // screen stays, nothing is drawn. force: the self-test reads the layer's dots right after its frame
      // (24 Dec 2026, the light version: to a thousandth. A travelling map that was halted creeps on by millionths of a dot for a while)
      const asked = () => JSON.stringify([matrix, copies || 0, set, quality, few, look, grainOn, drop, (whirls || []).length, this.el.width, this.el.height, !!this.richOff, sharp && !stats.sharpOff ? sharp.key : 0], parts ? (k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v) : undefined);
      const sig = this.drawn && !force && !stats.timing ? asked() : '';
      if (sig && this.still && !this.dirty && sig === this.sig) { stats.still = (stats.still || 0) + 1; return true; }
      const news = this.dirty;
      this.sig = sig; this.dirty = false; this.still = false;
      const tf = stats.timing ? performance.now() : 0; // (7 Dec 2026, the self-test: how long a frame takes, the graphics card's part too)
      const S = set || {}; const num = (o, k, d, a, b) => { const v = o && Number(o[k]); return Number.isFinite(v) && o[k] != null ? Math.min(b, Math.max(a, v)) : d; };
      const G = S.grass || {}; const Wt = S.water || {}; const Lv = S.lava || {};
      const storm = Math.min(1, Math.max(0, ((wind.strength || 0) - 1) / 1.5));
      // (WI2: the clocks start anew after twelve hours on one map, so they stay exact for the graphics card however
      // long the app runs: once in that time what moves is, for one picture, somewhere else)
      const wrap = (v) => (v >= CLOCK_MAX ? v - CLOCK_MAX : v);
      this.time = wrap(this.time + dt); this.gustT = wrap(this.gustT + dt * (1 + 0.7 * storm));
      for (const fx of ['water', 'wet', 'lava', 'shimmer', 'pulse', 'ripple']) this.clock[fx] = wrap(this.clock[fx] + dt * num(S[fx], 'speed', 1, 0.2, 3));
      // (8 Dec 2026, Glinn: "Add a Speed slider for the wobble") the wet floor's Wobble has a clock of its own, at its own
      // Speed (1×: as the floor's at Ripple speed 1×, the pace it had); the mirror's wave in wet-glint.js and Neon.wet
      // takes it from here, so they move together. Ripples, bands and drops stay on clock.wet
      this.clock.wob = wrap(this.clock.wob + dt * num(S.wet, 'mwsp', 1, 0.2, 3));
      // (15 Dec 2026) the six new lights, each at its own Speed (Live wires at its own pace); the smoke's drift: where the
      // wind took it, added up (a wind that turns or blows harder moves it on from where it is), wrapped where its noise repeats
      for (const fx of ['gsmoke', 'wisps', 'firelight', 'flicker', 'void']) this.clock[fx] = wrap(this.clock[fx] + dt * num(S[fx], 'speed', 1, 0.2, 3));
      this.clock.zap = wrap(this.clock.zap + dt);
      if (this.kinds && this.kinds.gsmoke && num(S.gsmoke, 'wind', 1, 0, 1) >= 0.5) { const aw = ((wind.dir || 0) * Math.PI) / 180; const v = dt * num(S.gsmoke, 'speed', 1, 0.2, 3) * Math.max(0.35, Math.min(1.6, (wind.strength || 0) * 0.6)) * 0.6 * 0.55; this.smOff[0] = (this.smOff[0] + Math.cos(aw) * v) % 1000; this.smOff[1] = (this.smOff[1] + Math.sin(aw) * v) % 1000; }
      const deep = drop && drop.calm ? 0 : dt; // (24 Dec 2026, the TV at 25 %: what moves far down in a Drop stands still, its fog at a moment that shows some)
      this.clock.drop = wrap(this.clock.drop + deep);
      this.clock.fog = drop && drop.calm ? 0 : wrap(this.clock.fog + dt * num(S.drop, 'fogV', 1, 0, 2)); // (9 Dec 2026: Drop's fog at its own Drift)
      // the grass's rule changed: it grows again (not at every step of a slider)
      this.lastGrass = G;
      if (s && this.data) { const rule = ['bright', 'dark', 'colour'].includes(G.grow) ? G.grow : 'all'; const key = `${rule}|${rule === 'colour' ? `${G.growColor}|${G.range}` : ''}`; if (key !== this.growKey && performance.now() - this.growAt > 250) this.grow(G); }
      gl.viewport(0, 0, this.el.width, this.el.height);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      this.drawn = true;
      if (!s) return false;
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (let i = 0; i < 5; i++) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, this.tex[i]); }
      gl.activeTexture(gl.TEXTURE0 + 5); gl.bindTexture(gl.TEXTURE_2D, this.glowTex || this.tex[0]);
      // (9 Dec 2026) Drop at night: what glows of its walls (lit windows, neon), drawn alone first and handed to the view
      // for its canvas over the darkness (dropGlow); then this frame as ever
      if (this.glowWant && this.glowDraw && this.onDropGlow && (this.groundOn || (this.dbake && (this.dbake.front || this.dbake.soft)))) {
        this.glowWant = false;
        try { const r = this.glowDraw(); this.onDropGlow(this.el, r); this.glowOut = true; } catch (err) { console.error(err); }
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      const M = matrix.length === 3 ? [matrix[0], 0, 0, matrix[0], matrix[1], matrix[2]] : matrix;
      const k = Math.hypot(M[0], M[1]); const m3 = new Float32Array([M[0], M[1], 0, M[2], M[3], 0, M[4], M[5], 1]); // (column-major mat3)
      // (17 Dec 2026, travel maps) the map picture lies more than once, side by side: the water, glows and grass on each
      // copy (o: map inches from the first)
      const offs = Array.isArray(copies) && copies.length > 1 ? copies : null;
      const mAt = (o) => new Float32Array([M[0], M[1], 0, M[2], M[3], 0, M[4] + M[0] * o[0] + M[2] * o[1], M[5] + M[1] * o[0] + M[3] * o[1], 1]);
      const each = (u, draw, eye = null) => { if (!offs) { draw(); return; } for (const o of offs) { gl.uniformMatrix3fv(u, false, mAt(o)); if (eye && drop && drop.eye > 0 && s.g > 0) gl.uniform3f(eye, (drop.x - o[0]) / s.g, (drop.y - o[1]) / s.g, drop.eye / s.g); draw(); } gl.uniformMatrix3fv(u, false, m3); }; // (audit 25 Dec 2026: the table's eye as each copy sees it, as drawDepth has it: embers and heat ran out from a spot a whole map away)
      const a = ((wind.dir || 0) * Math.PI) / 180;
      const Lk = look && look.length >= 15 ? look : null; // (column-major mat3 of the colour rows; the offsets apart)
      const lookM = Lk ? new Float32Array([Lk[0], Lk[5], Lk[10], Lk[1], Lk[6], Lk[11], Lk[2], Lk[7], Lk[12]]) : new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
      const lookOff = Lk ? [Lk[4], Lk[9], Lk[14]] : [0, 0, 0];
      // (9 Dec 2026) the Ground's scene round the map (with Drop: far below, in its pass)
      this.dropDt = deep;
      const setMain = (litOnly, only = 0) => { // (the water, lava, glows program's settings; litOnly: the light pass, 15 Dec 2026)
        const P = this.pp; gl.useProgram(P.p); gl.bindVertexArray(this.quad);
        gl.uniform4f(P.u('uRect'), s.x, s.y, s.w, s.h); gl.uniformMatrix3fv(P.u('uMat'), false, m3); gl.uniform2f(P.u('uView'), this.el.width, this.el.height);
        gl.uniform1f(P.u('uG'), s.g); gl.uniform1i(P.u('uPic'), 0); gl.uniform1i(P.u('uA'), 1); gl.uniform1i(P.u('uB'), 2); gl.uniform1i(P.u('uC'), 3); gl.uniform1i(P.u('uD'), 4); gl.uniform2f(P.u('uPicSize'), s.pw, s.ph);
        gl.uniform1f(P.u('uP'), s.P); gl.uniform1f(P.u('uPm'), s.Pm); gl.uniform1f(P.u('uT'), this.time); gl.uniform1f(P.u('uRipMax'), s.ripMax || 16);
        const ws = Math.min(1.6, (wind.strength || 0) * 0.6); gl.uniform2f(P.u('uWind'), Math.cos(a) * ws, Math.sin(a) * ws);
        gl.uniform1i(P.u('uWaterDetail'), quality === 'low' ? 0 : quality === 'medium' ? 1 : 2);
        gl.uniform2f(P.u('uWater'), num(Wt, 'clear', 0.25, 0, 1), this.clock.water);
        gl.uniform2f(P.u('uWet'), wetLift(S), this.clock.wet);
        const Wf = S.wet || {}; gl.uniform4f(P.u('uWetLook'), num(Wf, 'refl', 0.4, 0, 1), num(Wf, 'clear', 0.55, 0, 1), num(Wf, 'ripple', 0, 0, 1), { lights: 1, colour: 2 }[Wf.sees] || 0); // (7 Dec 2026)
        const wc = /^#[0-9a-f]{6}$/i.test(String(Wf.color || '')) ? Wf.color : '#46c85a'; gl.uniform3f(P.u('uWetCol'), parseInt(wc.slice(1, 3), 16) / 255, parseInt(wc.slice(3, 5), 16) / 255, parseInt(wc.slice(5, 7), 16) / 255);
        const dr = wetDrops(num(Wf, 'drip', 0, 0, 1)); gl.uniform1f(P.u('uRain'), dr.rain); gl.uniform2f(P.u('uWetWob'), num(Wf, 'mwob', 0, 0, 1), this.clock.wob); // (8 Dec 2026: Wobble, by its own clock)
        gl.uniform4f(P.u('uWetMore'), num(Wf, 'dark', 0, 0, 1), num(Wf, 'film', 0, 0, 1), num(Wf, 'drop', 0.3, 0.15, 0.9), num(Wf, 'dropStr', 1, 0, 2)); gl.uniform1f(P.u('uWetDrops'), dr.drip); gl.uniform1i(P.u('uGlow'), 5); gl.uniform1f(P.u('uGlowK'), this.glowTex ? Math.max(0, 1 - 0.85 * Math.max(0, Math.min(1, grainOn || 0))) : 0); // (7 Dec 2026)
        // (Beta 3.65) whirlpools: [{ x, y, r, twist }], four at the most
        const wh = (whirls || []).slice(0, 4); const w4 = new Float32Array(16);
        wh.forEach((q, i) => { w4.set([q.x, q.y, q.r, q.twist], i * 4); });
        gl.uniform4fv(P.u('uWh'), w4); gl.uniform1i(P.u('uWhN'), wh.length);
        gl.uniform4f(P.u('uLava'), num(Lv, 'glow', 1, 0, 2), num(Lv, 'embers', 1, 0, 2), num(Lv, 'heat', 0.5, 0, 1), num(Lv, 'range', 0.5, 0, 1)); gl.uniform1f(P.u('uLavaT'), this.clock.lava);
        if (drop && drop.eye > 0 && s.g > 0) gl.uniform3f(P.u('uRiseC'), drop.x / s.g, drop.y / s.g, drop.eye / s.g); else gl.uniform3f(P.u('uRiseC'), 0, 0, 0); // (point 14: the table's eye, in squares)
        gl.uniform3f(P.u('uGPow'), num(S.shimmer, 'power', 1, 0, 2), num(S.pulse, 'power', 1, 0, 2), num(S.ripple, 'power', 1, 0, 2));
        gl.uniform3f(P.u('uGTime'), this.clock.shimmer, this.clock.pulse, this.clock.ripple);
        gl.uniform3f(P.u('uGRange'), num(S.shimmer, 'range', 0.5, 0, 1), num(S.pulse, 'range', 0.5, 0, 1), num(S.ripple, 'range', 0.5, 0, 1));
        this.newLights(P, S, num, a); // (15 Dec 2026)
        gl.uniform1i(P.u('uLitOnly'), litOnly); gl.uniform1i(P.u('uOnly'), only);
        gl.uniformMatrix3fv(P.u('uLook'), false, lookM); gl.uniform3fv(P.u('uLookOff'), lookOff);
      };
      // (15 Dec 2026, Glinn: Firelight and Wisps "not actually light") where the map is dark, the light of Firelight, Wisps,
      // Neon flicker and Live wires drawn alone, at half the size, and handed to the view for its canvas over the darkness
      // (as Drop's lit windows: scene-view dropGlow); then this frame as ever. Not dark, or none of them: nothing more
      const kd0 = this.kinds || {};
      if ((dark || 0) > 0.08 && this.onLitGlow && ((kd0.glow && (kd0.firelight || kd0.wisps || kd0.flicker || kd0.zap) && this.kt && this.kt[0]) || (!stats.litOld && (kd0.lava || (kd0.glow && (kd0.shim || kd0.pulse || kd0.rip)))))) { // (15 Dec 2026: and Shimmer, Pulse, Ripple, Ember glow; stats.litOld: the self-test, as yesterday)
        const w2 = Math.max(1, Math.round(this.el.width / 2)); const h2 = Math.max(1, Math.round(this.el.height / 2));
        gl.viewport(0, 0, w2, h2); setMain(1); each(this.pp.u('uMat'), () => gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4), this.pp.u('uRiseC')); gl.viewport(0, 0, this.el.width, this.el.height);
        try { this.onLitGlow(this.el, { w: w2, h: h2 }); this.litOut = true; } catch (err) { console.error(err); }
        gl.clear(gl.COLOR_BUFFER_BIT);
      } else if (this.litOut) { this.litOut = false; if (this.onLitGlow) try { this.onLitGlow(null); } catch (err) { console.error(err); } }
      const gS = drop && drop.ground && drop.ground.kind === 'scene' && !(this.kinds.drop && !drop.rise) ? drop.ground : null; // (10 Dec 2026: with Rise the Ground stays round the map)
      this.groundOn = !!(gS && this.gAlpha && this.groundPass(s, gS, drop, m3, lookM, lookOff, num));
      if (!this.groundOn) this.groundInfo = null;
      this.shU = this.sharpOf(this.kinds.drop && drop && (drop.rise || drop.both) ? sharp : null); // (10 Dec 2026: a drawing's sharp tiles, for a rise's top)
      const cliffs = () => this.dropPass(s, S.drop || {}, { ...drop, quality }, m3, few, lookM, lookOff, num); // (9 Dec 2026)
      // (24 Dec 2026, the light version) parts: how fine the water and glows are against the canvas, which cliffs keep
      // sharp. They are drawn small in a corner of it and laid out from there, and cliffs that stand still over them are
      // drawn once and kept (keepCliffs). Not over a moving Ground: it is on the canvas already
      const apart = parts > 0 && !!(this.kinds.drop && drop) && !this.groundOn;
      if (!apart) this.partsGone();
      const kept = apart && this.keepCliffs(sig || asked(), news, cliffs);
      if (this.kinds.water || this.kinds.lava || this.kinds.glow || this.kinds.wet) {
        // (24 Dec 2026) glows: how fine the magic glows alone are against the canvas (they cost many times what water does
        // a dot): drawn small in the corner as well, laid out with what else there is. Not over a moving Ground
        const soft = glows > 0 && glows < 1 && !!this.kinds.glow && !this.groundOn; const rest = !soft || this.kinds.water || this.kinds.lava || this.kinds.wet;
        if (soft) {
          const gk = glows * (this.kinds.void ? 0.7 : 1); // (Void tendrils cost the most by far)
          const w1 = Math.max(1, Math.round(this.el.width * gk)); const h1 = Math.max(1, Math.round(this.el.height * gk));
          gl.viewport(0, 0, w1, h1); setMain(0, 1); each(this.pp.u('uMat'), () => gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4), this.pp.u('uRiseC')); this.takePart('glowPart', w1, h1);
          stats.glowPart = (stats.glowPart || 0) + 1;
        } else this.partGone('glowPart');
        const small = apart && parts < 1; const w2 = Math.max(1, Math.round(this.el.width * parts)); const h2 = Math.max(1, Math.round(this.el.height * parts));
        if (rest) {
          if (small) gl.viewport(0, 0, w2, h2);
          setMain(0, soft ? 2 : 0); each(this.pp.u('uMat'), () => gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4), this.pp.u('uRiseC'));
          if (small) { this.takePart('surfPart', w2, h2); this.layPart(this.surfPart); }
        }
        if (soft) this.layPart(this.glowPart);
      }
      if (kept) this.layPart(this.cliffPart);
      else if (this.kinds.drop && drop) cliffs();
      else if (!this.groundOn) this.glowGone();
      let shown = 0;
      if (this.kinds.grass && this.blades && this.blades.n) {
        const B = this.bp; gl.useProgram(B.p); gl.bindVertexArray(this.blades.vao);
        shown = Math.round(this.blades.n * (num(G, 'amount', 1, 0, 1.5) / 1.5) * (few ? 0.38 : quality === 'medium' ? 0.72 : 1));
        gl.uniformMatrix3fv(B.u('uMat'), false, m3); gl.uniform2f(B.u('uView'), this.el.width, this.el.height); gl.uniform2f(B.u('uWind'), Math.cos(a), Math.sin(a));
        gl.uniform1f(B.u('uG'), s.g); gl.uniform1f(B.u('uT'), this.time); gl.uniform1f(B.u('uGustT'), this.gustT); gl.uniform1f(B.u('uWindS'), wind.strength || 0);
        gl.uniform1f(B.u('uLen'), 0.3 * s.g * num(G, 'length', 1, 0.2, 5)); gl.uniform1f(B.u('uWide'), 0.013 * (few ? 1.32 : quality === 'medium' ? 1.12 : 1) * s.g * num(G, 'thick', 1, 0.5, 6)); // (Beta 3.58: Thickness)
        gl.uniform1f(B.u('uCalm'), num(G, 'calm', 0.35, 0, 1)); gl.uniform1f(B.u('uVary'), num(G, 'vary', 0.3, 0, 2)); gl.uniform1f(B.u('uMaxA'), 0.8); gl.uniform1f(B.u('uDot'), 1 / k);
        gl.uniformMatrix3fv(B.u('uLook'), false, lookM); gl.uniform3fv(B.u('uLookOff'), lookOff);
        if (shown) each(B.u('uMat'), () => gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEG + 1) * 2, shown));
      }
      gl.bindVertexArray(null); gl.disable(gl.BLEND);
      this.shown = shown;
      this.still = !this.groundOn && !(this.kinds.water || this.kinds.lava || this.kinds.glow || this.kinds.wet) && !shown && (!(this.kinds.drop && drop) || !!this.dropStill) && !this.glowWant;
      if (stats.timing) { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); (stats.frames = stats.frames || []).push(performance.now() - tf); if (stats.frames.length > 240) stats.frames.shift(); } // (reading a dot waits for the card to finish)
      return true;
    }
    // (24 Dec 2026, the light version) the cliffs as a picture of their own, taken on the clear canvas from the second
    // frame that asks for the same (key) when nothing of them moves (dropStill). false: they are drawn this frame, as ever
    keepCliffs(key, news, cliffs) {
      const same = key === this.partKey && !news; this.partKey = key;
      if (same && this.cliffPart && this.cliffPart.on) return true;
      if (this.cliffPart) this.cliffPart.on = false;
      if (!same || !this.dropStill) return false;
      cliffs(); this.takePart('cliffPart', this.el.width, this.el.height);
      stats.cliffKept = (stats.cliffKept || 0) + 1;
      return (this.cliffPart.on = !!this.dropStill);
    }
    // the canvas's lower left corner as a picture (slot), the canvas clear again; and such a picture laid over all of it
    takePart(slot, w, h) {
      const gl = this.gl; let T = this[slot]; gl.activeTexture(gl.TEXTURE0 + 9);
      if (!T || T.w !== w || T.h !== h) {
        if (T) gl.deleteTexture(T.t);
        T = this[slot] = { t: gl.createTexture(), w, h, on: false }; gl.bindTexture(gl.TEXTURE_2D, T.t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      }
      gl.bindTexture(gl.TEXTURE_2D, T.t); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, w, h);
      gl.viewport(0, 0, this.el.width, this.el.height); gl.clear(gl.COLOR_BUFFER_BIT);
    }
    layPart(T) {
      const gl = this.gl;
      if (!this.lp) {
        const p = gl.createProgram();
        for (const [type, src] of [[gl.VERTEX_SHADER, '#version 300 es\nlayout(location = 0) in vec2 aPos; out vec2 vUV; void main() { vUV = aPos; gl_Position = vec4(aPos * 2.0 - 1.0, 0.0, 1.0); }'], [gl.FRAGMENT_SHADER, '#version 300 es\nprecision mediump float; uniform sampler2D uPart; in highp vec2 vUV; out vec4 o; void main() { o = texture(uPart, vUV); }']]) { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); gl.attachShader(p, x); }
        gl.linkProgram(p); this.lp = { p, u: gl.getUniformLocation(p, 'uPart') };
      }
      gl.useProgram(this.lp.p); gl.bindVertexArray(this.quad); gl.uniform1i(this.lp.u, 9);
      gl.activeTexture(gl.TEXTURE0 + 9); gl.bindTexture(gl.TEXTURE_2D, T.t); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    partGone(k) { if (this[k]) { this.gl.deleteTexture(this[k].t); this[k] = null; } }
    partsGone() { this.partGone('cliffPart'); this.partGone('surfPart'); this.partKey = ''; }
    // (9 Dec 2026) Drop. drop: { x, y } the middle of the TV (map units, the picture unturned), span: the TV's width (map
    // units). Height in storeys of two squares; one looks down from the height the TV's width is seen from at about 60°,
    // so a TV zoomed in looks down more steeply, as one would from closer. sun: where the light comes from (degrees, as
    // Draw's Sun); dark, mood: the scene's light (Dusk and Night light the windows)
    // (10 Dec 2026, Glinn: "I cannot use rise and drop together") drop.both: Drop's pass first (a rise a floor at the top
    // like any other, its walls going on down into a pit at its foot), then Rise's over it (sub 2): the rises stand up
    // over the ground and the pits alike. Rise's pass has a mask of its own (riseState), and its own field, pictures and
    // drawing, swapped in for it
    drawDepth(P, V, old = null) {
      const gl = this.gl;
      if (!V.offsets) { gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); return; }
      const translate = (m, x, y) => [...m.slice(0, 6), m[6] + m[0] * x + m[3] * y, m[7] + m[1] * x + m[4] * y, 1];
      for (const [x, y] of V.offsets) {
        gl.uniformMatrix3fv(P.u('uMat'), false, translate(V.m3, x, y));
        gl.uniform2f(P.u('uVP'), V.x - x, V.y - y);
        if (old?.stale) {
          gl.uniformMatrix3fv(P.u('uOldM'), false, translate(old.oldM, x, y));
          gl.uniform3f(P.u('uOld'), old.old.x - x, old.old.y - y, old.old.D);
        }
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    dropPass(s, Dr, drop, m3, few, lookM, lookOff, num, sub = 0) {
      const gl = this.gl;
      if (!sub && drop.both) {
        this.dropPass(s, Dr, { ...drop, both: false, rise: false }, m3, few, lookM, lookOff, num, 1);
        const info = this.dropInfo; const R = this.riseState(drop.walls || []);
        if (R) {
          const keys = ['dropPot', 'dropSlot', 'sdf', 'dcache', 'dbake']; const swap = () => { for (const k of keys) { const v = this[k]; this[k] = R[k]; R[k] = v; } };
          swap(); gl.activeTexture(gl.TEXTURE0 + 2); gl.bindTexture(gl.TEXTURE_2D, R.t);
          try { this.dropPass(s, Dr, { ...drop, both: false, rise: true }, m3, few, lookM, lookOff, num, 2); } finally { swap(); gl.activeTexture(gl.TEXTURE0 + 2); gl.bindTexture(gl.TEXTURE_2D, this.tex[2]); }
          if (info) info.both = this.dropSub || null;
        } else if (info) info.both = null;
        this.dropInfo = info;
        return;
      }
      if (!sub && this.riseSt) this.riseFree();
      // (10 Dec 2026) Rise: as deep as the highest rise; nothing below but the map itself (no Ground, scene or fog there)
      const rise = !!drop.rise;
      // (10 Dec 2026, Glinn: "the top floats") Rise: the ground is what the screen shows, on its squares; the eye Hc over it.
      // Drawn from the highest top's plane (Z up) down to the ground, so seen from there: D = Z / (Hc - Z); the eye at
      // least two and a half times as high as the highest rise
      const Z = rise ? Math.max(1, ...(drop.walls || []).map((w) => (w && w.h > 0 ? w.h : 0))) : 2 * num(Dr, 'height', 8, 1, 40); const Hc = Math.max(4, (0.87 * (drop.span || 40 * s.g)) / s.g);
      const Dg = Math.min(0.4, Z / Hc); const D = rise ? Dg / (1 - Dg) : Math.min(2.5, Z / Hc);
      const W = this.wallsOf(drop.walls || []); // (9 Dec 2026: what the walls are made of, on unit 7)
      // (9 Dec 2026) the map's Ground, far below: where one repeat starts and how big it is
      const gd = rise ? null : drop.ground; const gr = gd && gd.kind !== 'scene' ? this.groundOf(gd) : null; gl.activeTexture(gl.TEXTURE0 + 6); gl.bindTexture(gl.TEXTURE_2D, gr ? gr.t : this.tex[0]);
      // (9 Dec 2026, Glinn: "premade Grounds (moving traffic in neon city would be one of my most wanted)") what moves
      // far below: Below's own, or the map's Ground when that is a scene. busy: its slider (Traffic, Waves, Heat, Wind).
      // Its haze (how the walls fade into it) and the light it sends up them (lava's and the street's lamps' at night shine)
      const Lt = dropLight(drop.sun, drop.dark, drop.mood);
      const cyber = (drop.walls || []).some((w) => w && (w.style === 'cyber' || w.style === 'fronts'));
      const gS = gd && gd.kind === 'scene' ? gd : null;
      const scName = rise ? '' : DSCENES[Dr.below] ? Dr.below : Dr.below === 'ground' && gS && DSCENES[gS.scene] ? gS.scene : '';
      const scn = DSCENES[scName] || 0; const busy = scName === Dr.below ? num(Dr, 'busy', 0.7, 0, 1) : num(gS, 'busy', 0.7, 0, 1);
      const below = rise ? 0 : scn === 4 ? 2 : scn === 5 ? 1 : scn ? 0 : { dark: 1, ground: 3 }[Dr.below] || 0;
      const nightOn = Lt.night > 0.5; const dayK = 1 - Lt.night;
      const SH = scn === 1 ? (nightOn ? (cyber ? [[0.035, 0.018, 0.055], [0.6, 0.42, 0.55]] : [[0.05, 0.04, 0.035], [0.5, 0.36, 0.22]]) : [[0.1, 0.11, 0.13], [0, 0, 0]])
        : scn === 2 ? [[0.06, 0.13, 0.15], [0.03 * dayK, 0.07 * dayK, 0.07 * dayK]] : scn === 3 ? [[0.24, 0.055, 0.012], [2.6, 0.85, 0.16]]
          : scn === 4 ? [[0.8, 0.76, 0.8], [0.22 * dayK, 0.2 * dayK, 0.2 * dayK]] : scn === 5 ? [[0.04, 0.012, 0.07], [0.18, 0.08, 0.25]] : [[0, 0, 0], [0, 0, 0]];
      // (10 Dec 2026) the view: where the map lies on the canvas, the eye and D. A drawing spread over several frames
      // keeps the one it began with (V)
      const view = { quality: drop.quality, stone: drop.stone || [0, 0], offsets: drop.offsets, span: drop.tiles || [0, 0, 0, 0], repeat: drop.repeat || [0, 0], m3: Array.from(m3), vw: this.el.width, vh: this.el.height, x: drop.x, y: drop.y, D, rect: [s.x, s.y, s.w, s.h] };
      if (!dropSeen) { dropSeen = true; try { localStorage.setItem('ts.dropUsed', '1'); } catch { /* (no store: built when first shown) */ } }
      const common = (P, V = view) => {
        gl.uniform4f(P.u('uRect'), V.rect[0], V.rect[1], V.rect[2], V.rect[3]); gl.uniformMatrix3fv(P.u('uMat'), false, V.m3); gl.uniform2f(P.u('uView'), V.vw, V.vh); gl.uniform1f(P.u('uG'), s.g);
        gl.uniform4fv(P.u('uTileSpan'), V.span);
        gl.uniform4fv(P.u('uStreetRect'), V.rect);
        gl.uniform2fv(P.u('uStone'), V.stone);
        gl.uniform2fv(P.u('uRepeat'), V.repeat);
        gl.uniform1i(P.u('uPic'), 0); gl.uniform1i(P.u('uB'), 2); gl.uniform2f(P.u('uVP'), V.x, V.y); gl.uniform1f(P.u('uD'), V.D); gl.uniform1f(P.u('uZ'), Z);
        gl.uniform1i(P.u('uBelow'), below); gl.uniform1i(P.u('uRise'), rise ? 1 : 0); gl.uniform1i(P.u('uWallT'), 7); gl.uniform4fv(P.u('uSlot'), W.u); gl.uniform4fv(P.u('uSlot2'), W.u2); gl.uniform1i(P.u('uSlotN'), W.n);
        gl.uniform1i(P.u('uFrontT'), 14); gl.uniform4fv(P.u('uFront'), W.fronts.u); gl.uniform4fv(P.u('uFront2'), W.fronts.u2); gl.uniform1i(P.u('uFrontN'), W.fronts.n);
        gl.uniform1i(P.u('uGround'), 6); gl.uniform1i(P.u('uHasG'), gr ? 1 : 0); gl.uniform4f(P.u('uGr'), gr ? gd.x : 0, gr ? gd.y : 0, gr ? gd.w : 1, gr ? (gd.w * gr.h) / gr.w : 1);
        gl.uniform1f(P.u('uT'), this.clock.drop); gl.uniform1i(P.u('uSdf'), 8);
        const Sh = this.shU; gl.uniform1i(P.u('uSh'), 16); gl.uniform4f(P.u('uShT'), Sh ? Sh.T[0] : 0, Sh ? Sh.T[1] : 0, Sh ? Sh.T[2] : 1, Sh ? Sh.n : 0);
        if (Sh) { gl.uniform2i(P.u('uShO'), Sh.O[0], Sh.O[1]); gl.uniform1iv(P.u('uShL[0]'), Sh.L); }
        gl.uniform3fv(P.u('uSun'), Lt.sun); gl.uniform3fv(P.u('uSunC'), Lt.sunC); gl.uniform3fv(P.u('uSkyC'), Lt.skyC); gl.uniform1f(P.u('uNight'), Lt.night); gl.uniform1f(P.u('uShade'), stats.shade == null ? 1 : stats.shade);
        gl.uniform4f(P.u('uHazeC'), SH[0][0], SH[0][1], SH[0][2], scn ? 1 : 0); gl.uniform3fv(P.u('uUp'), SH[1]);
      };
      this.passN = sub ? 2 : 1; // (Drop and Rise on one map: two drawings a frame, half the room each, dropRich)
      const show = this.dropRich(s, few, W, Z, below, Lt, common, view, drop.walls || [], [scn, SH, rise]); const rich = !!show;
      // (11 Dec 2026, Glinn: "Add an option to toggle 'alive'") Below Map, alive: its lights (aliveLit), Life, how soft
      const life = !rise && !scn && (Dr.below || 'map') === 'map' && Dr.alive === true ? num(Dr, 'life', 0.5, 0, 1) : 0;
      const AL = rich && life > 0 ? this.aliveLit() : null;
      const dt = Math.min(0.1, Math.max(0, this.dropDt || 0));
      if (sub !== 2) { this.clock.wind = this.clock.wind + dt * (0.3 + 2 * busy); if (this.clock.wind >= CLOCK_MAX) this.clock.wind -= CLOCK_MAX; }
      // (11 Dec 2026, Glinn: "lights moving all over the screen for nightcity ... Maybe some more sliders") alive's details:
      // Traffic (the air's craft, the cars on the picture's lit streets, and the big AVs over the gaps: one from about 63 %,
      // two from about 84 %), their Speed (a clock of their own), Flicker, Glow, Haze, Blur, Beams (searchlights at night)
      // (Traffic's slider: a half is what 5 % was before; below it fewer, down to none: trafficOf in the shader)
      const aT = AL ? num(Dr, 'traffic', 0.5, 0, 1) : 0; const aSp = num(Dr, 'speed', 1, 0.25, 3);
      const aBusy = aT > 0 ? 0.05 + 1.9 * Math.max(0, aT - 0.5) : 0;
      const aFly = AL ? (aBusy >= 0.7 ? 2 : aBusy >= 0.3 ? 1 : 0) : 0;
      if (sub !== 2 && AL) { this.clock.traffic = (this.clock.traffic || 0) + dt * aSp; if (this.clock.traffic >= CLOCK_MAX) this.clock.traffic -= CLOCK_MAX; }
      const pot = this.dropPot; const kept = this.kept;
      const St = rich && (scn === 1 || aFly > 0) ? this.streets('stNet', pot, () => {
        // (the painted gaps, two cells a square)
        if (!kept || !(s.g > 0)) return null;
        const { W, H } = kept; const sqx = s.w / s.g; const sqy = s.h / s.g;
        const w0 = Math.max(4, Math.round(sqx * 2)); const cs = sqx / w0; const h0 = Math.max(4, Math.round(sqy / cs));
        const open = new Uint8Array(w0 * h0);
        for (let j = 0; j < h0; j++) for (let i = 0; i < w0; i++) {
          let o = 0;
          for (let bb = 0; bb < 3; bb++) { const y = Math.min(H - 1, Math.floor(((j + (bb + 0.5) / 3) / h0) * H)); for (let aa = 0; aa < 3; aa++) if (pot[y * W + Math.min(W - 1, Math.floor(((i + (aa + 0.5) / 3) / w0) * W))] > 127) o++; }
          open[j * w0 + i] = o >= 5 ? 1 : 0;
        }
        return Streets.buildGrid(open, w0, h0, cs, s.x / s.g, s.y / s.g); // (9 Dec 2026: straight along the grid)
      }, scn === 1 ? dt : dt * aSp, scn === 1 ? busy : 0, scn === 1 ? (cyber ? 2 : 0) : aFly, nightOn && cyber, Math.hypot(m3[0], m3[1]) * s.g, D) : null; // (11 Dec 2026: alive: only the AVs, no cars on the streets)
      // (9 Dec 2026, Glinn: "make the fog more customizable") the fog: how much, its layers (how far down each is, the
      // deepest first), its colour and what of it shines (dropFog)
      const fog = rise ? 0 : num(Dr, 'fog', 0.5, 0, 1); const fN = Math.round(num(Dr, 'fogN', 1, 1, 3)); const fD = num(Dr, 'fogD', 0.35, 0.05, 0.95);
      const fL = [[fD], [fD - 0.12, fD + 0.12], [fD - 0.22, fD, fD + 0.22]][fN - 1].map((v) => Math.min(0.97, Math.max(0.04, v))).sort((a, b) => b - a);
      const FC = dropFog(Dr.fogC, scName || Dr.below, Lt.night, cyber);
      const draw = (glowOnly, k = 1) => {
        const P = rich ? this.dcp : this.dp; gl.useProgram(P.p); gl.bindVertexArray(this.quad); common(P);
        if (rich) {
          const C = this.dcache; gl.activeTexture(gl.TEXTURE0 + 9); gl.bindTexture(gl.TEXTURE_2D, show.buf.t0);
          gl.uniform1i(P.u('uStale'), show.stale ? 1 : 0);
          if (show.stale) { gl.uniformMatrix3fv(P.u('uOldM'), false, show.oldM); gl.uniform3f(P.u('uOld'), show.old.x, show.old.y, show.old.D); }
          gl.uniform1i(P.u('uBake'), 9); gl.uniform2f(P.u('uBakeK'), (show.w || C.w) / (this.el.width * k), (show.h || C.h) / (this.el.height * k)); gl.uniform1i(P.u('uGlowOnly'), glowOnly ? 1 : 0); // (10 Dec 2026: the small drawing of a move has its own size. 11 Dec 2026: the glow's switch had slipped into this comment)
          gl.activeTexture(gl.TEXTURE0 + 17); gl.bindTexture(gl.TEXTURE_2D, AL ? AL.t : this.tex[0]); gl.uniform1i(P.u('uLit'), 17);
          gl.uniform4f(P.u('uAlive'), AL ? life : 0, 1 + life * (0.4 + 0.9 * Math.min(1, D / 1.5)) * num(Dr, 'blur', 1, 0, 2), num(Dr, 'glow', 1, 0, 2), num(Dr, 'haze', 1, 0, 2));
          gl.uniform4f(P.u('uAlive2'), num(Dr, 'flicker', 0.5, 0, 1) * 2, aT, AL ? num(Dr, 'beams', 0.5, 0, 1) : 0, this.clock.traffic || 0);
          gl.uniform1i(P.u('uScene'), scn); gl.uniform1f(P.u('uBusy'), busy); gl.uniform1f(P.u('uWindT'), this.clock.wind); gl.uniform1i(P.u('uNeon'), cyber && nightOn ? 1 : 0);
          const T0 = this.tex[0]; const SX = St || {};
          [[12, SX.cars], [13, SX.bins], [14, SX.plan], [15, SX.lamp]].forEach(([u, t]) => { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, t || T0); });
          gl.uniform1i(P.u('uCars'), 12); gl.uniform1i(P.u('uCarB'), 13); gl.uniform1i(P.u('uPlan'), 14); gl.uniform1i(P.u('uLamp'), 15);
          gl.uniform1i(P.u('uPpl'), 12); gl.uniform1i(P.u('uPplB'), 13); gl.uniform2i(P.u('uPplN'), 0, 0); // (10 Dec 2026: no walkers far below; their samplers on 2D units)
          if (St) {
            gl.uniform4fv(P.u('uPlanR'), St.planR); gl.uniform4fv(P.u('uLampR'), St.lampR); gl.uniform4fv(P.u('uCarG'), St.carG); gl.uniform2i(P.u('uCarN'), St.carN[0], St.carN[1]);
            gl.uniform1f(P.u('uCarLod'), St.lod); gl.uniform1f(P.u('uAvLod'), St.avLod); gl.uniform1fv(P.u('uCarW'), St.carW);
            gl.uniform4fv(P.u('uFly'), St.fly); gl.uniform2fv(P.u('uFlyA'), St.flyA); gl.uniform1i(P.u('uFlyN'), St.flyN);
          } else { gl.uniform2i(P.u('uCarN'), 0, 0); gl.uniform1i(P.u('uFlyN'), 0); }
        } else {
          gl.uniform1i(P.u('uSteps'), few ? 24 : 44);
          const F = this.sdf; gl.activeTexture(gl.TEXTURE0 + 13); gl.bindTexture(gl.TEXTURE_2D, (F && F.t2) || this.tex[0]); gl.uniform1i(P.u('uSlp'), 13); gl.uniform1i(P.u('uSlpOn'), F && F.t2 ? 1 : 0); // (10 Dec 2026: a rise's slope, in the quick look too)
        }
        gl.uniform1f(P.u('uFog'), fog); gl.uniform1f(P.u('uFogT'), this.clock.fog); gl.uniform3f(P.u('uFogL'), fL[0], fL[1] ?? -1, fL[2] ?? -1); gl.uniform1i(P.u('uFogN'), fN);
        gl.uniform1i(P.u('uFogAuto'), FC.auto ? 1 : 0); gl.uniform3fv(P.u('uFogC'), FC.c); gl.uniform1f(P.u('uFogG'), FC.g); gl.uniform3fv(P.u('uFogGC'), FC.gc); gl.uniform1i(P.u('uFogNeon'), FC.neon ? 1 : 0);
        gl.activeTexture(gl.TEXTURE0 + 11); gl.bindTexture(gl.TEXTURE_3D, this.dropNoise()); gl.uniform1i(P.u('uN3'), 11);
        gl.uniformMatrix3fv(P.u('uLook'), false, lookM); gl.uniform3fv(P.u('uLookOff'), lookOff);
        this.drawDepth(P, view, show);
      };
      // (10 Dec 2026, night) what the lay-out takes the card, by the card's clock: taken off the room a move's drawing has (dropRich)
      const lk = sub === 2 ? 'layT2' : 'layT'; const LT = this[lk] || (this[lk] = { tq: [], costs: [], cost: 0 });
      this.gpuRead(LT, 0); this.gpuTimed(LT, 1, () => draw(false));
      // (at night: what glows, for the canvas over the darkness: again when the drawing, the fog or the map's colours change.
      // 9 Dec 2026: what shines and moves (a glowing fog) anew each frame, at half the size: a glow is soft)
      const B = this.dbake;
      const calm = !!drop.calm;
      const moves = !calm && ((fog > 0.01 && FC.g > 0) || scn === 1 || scn === 3 || scn === 5 || !!AL); // (the scenes far below: cars, lava, stars; 11 Dec 2026: an alive map's lights)
      if (sub === 2) { /* (10 Dec 2026: Rise's pass over Drop's: the glow at night is Drop's) */ } else if (rich && Lt.night > 0.02 && this.onDropGlow) {
        if (moves) {
          B.glowKey = 'moving'; this.glowWant = true;
          this.glowDraw = () => {
            const w2 = Math.max(1, Math.round(this.el.width / 2)); const h2 = Math.max(1, Math.round(this.el.height / 2));
            gl.viewport(0, 0, w2, h2); draw(true, w2 / this.el.width); gl.viewport(0, 0, this.el.width, this.el.height);
            return { w: w2, h: h2 };
          };
        } else {
          const gk = `${show.key}|${fog}|${fL.join(',')}|${JSON.stringify(FC)}|${Array.from(lookM).join(',')}|${scn}${calm ? JSON.stringify(Dr) : ''}`;
          if (B.glowKey !== gk) { B.glowKey = gk; this.glowWant = true; this.ask(); }
          this.glowDraw = () => { draw(true); return null; };
        }
      } else { this.glowDraw = null; this.glowWant = false; this.glowGone(); if (B) B.glowKey = ''; }
      // (10 Dec 2026) nothing of it moves: the full look, of this view, without fog, a scene below or falling water (frame)
      const stillNow = rich && !!B && B.cur && (calm || (!(fog > 0.01) && !scn && !AL && !Array.from(W.u).some((v, i) => i % 4 === 2 && v > 0.5)));
      this.dropStill = sub === 2 ? !!this.dropStill && stillNow : stillNow;
      const F = this.sdf;
      this[sub === 2 ? 'dropSub' : 'dropInfo'] = { D: Math.round(D * 1000) / 1000, Z, rise, scene: scName || null, busy, alive: AL ? { life, lights: AL.n, streets: AL.streets || 0, traffic: aT, fly: St && !scn ? St.flyN : 0 } : null, streets: St ? St.info : null, fog: { n: fN, at: fL.map((v) => Math.round(v * 100) / 100), c: FC.auto ? 'auto' : FC.c, glow: FC.g, neon: !!FC.neon }, glowMoves: !!(rich && Lt.night > 0.02 && moves), ground: !!gr, walls: W.n, wallPics: W.pics, fronts: W.fronts.ok ? W.fronts.n : 0, rich, baking: !!(B && !B.cur && (B.ck || B.soft)), stale: !!(show && show.stale), soft: show && show.soft ? [show.w, show.h] : null, softN: B ? B.sN || 0 : 0, softQ: show && show.soft && this.dcache ? Math.round((show.w / this.dcache.w) * 100) / 100 : show ? 1 : 0, fullMs: B ? Math.round((B.fullMs || 0) * 100) / 100 : 0, gpuMs: B ? B.gpuMs || 0 : 0, room: B ? Math.round((B.room || 0) * 100) / 100 : 0, pace: Math.round((this.pace || 0) * 100) / 100, layMs: Math.round((((this.layT && this.layT.cost) || 0) + (this.passN > 1 ? (this.layT2 && this.layT2.cost) || 0 : 0)) * 100) / 100, late: B ? B.lateN || 0 : 0, clock: !!this.tqx, fast: !!(B && B.fast), bakeMs: B ? B.ms || 0 : 0, bakes: B ? B.count || 0 : 0, rows: B ? B.n : 0, row: B ? B.row : 0, calls: B ? B.calls || 0 : 0, stripMs: B ? B.stripMs || 0 : 0, size: this.dcache ? [this.dcache.w, this.dcache.h] : null, field: F ? { w: F.w, h: F.h, k: Math.round(F.k * 100) / 100, ms: F.ms, blocks: F.blocks } : null, night: Lt.night, sun: Lt.sun, glow: !!this.glowOut, failed: stats.dropFailed || null };
    }
    // (11 Dec 2026) an alive map's lights (makeLights) on unit 17, made again when the picture is another one; a video: none
    aliveLit() {
      const gl = this.gl; const pic = this.picOf; const s = this.src;
      if (!pic || !s || pic.tagName === 'VIDEO') return null;
      if (this.litT && this.litOf === this.picN) return this.litT;
      const t0 = performance.now();
      const L = makeLights(pic, s.pw, s.ph, s.P, Math.round(s.pw) * 7919 + Math.round(s.ph));
      const t = this.litT ? this.litT.t : gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + 17); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, L.w, L.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, L.data);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.litT = { t, w: L.w, h: L.h, n: L.n, d: L.d, streets: L.streets }; this.litOf = this.picN;
      stats.alive = { lights: L.n, streets: L.streets, size: [L.w, L.h], ms: Math.round(performance.now() - t0), made: ((stats.alive && stats.alive.made) || 0) + 1 };
      return this.litT;
    }
    // a frame soon (the drawing goes on a strip a frame, also when nothing else moves)
    ask() { if (this.asked || this.dead) return; this.asked = true; requestAnimationFrame(() => { this.asked = false; if (!this.dead) this.onChange(); }); }
    glowGone() { if (!this.glowOut) return; this.glowOut = false; if (this.onDropGlow) try { this.onDropGlow(null); } catch (err) { console.error(err); } }
    // (9 Dec 2026, Glinn: "moving traffic in neon city") streets (streets.js): their network (again when what it is made
    // from changes: of), its plan and lamps as pictures (units 14, 15; again when the city turns neon), the cars a step on
    // each frame (their cells on unit 13), their pictures (unit 12). slot: whose (stNet: Drop's, far below, from the painted
    // gaps; gNet: the Ground's, round the map); mk: the network, made. neon: the lamps' colours; pxSq: screen dots a square
    // (D: how much smaller far below). What the shader needs, or null while there are no streets
    streets(slot, of, mk, dt, busy, flyN, neon, pxSq, D, people, shv) {
      if (typeof Streets !== 'object') return null;
      const gl = this.gl;
      let N = this[slot];
      if (!N || N.of !== of) {
        if (N) for (const t of [N.tp, N.tl, N.tb, N.tw]) if (t) gl.deleteTexture(t); // (audit 25 Dec 2026: the walkers' too)
        N = this[slot] = { of, net: null };
        try { N.net = of ? mk() : null; } catch (err) { console.error(err); N.net = null; }
        if (N.net) { const T = this.clock.drop; for (let k = 0; k < 40; k++) Streets.step(N.net, 0.25, T - 10 + k * 0.25, busy, 0, people || 0); }
      }
      const net = N.net; if (!net) return null;
      const tex2 = (t, w, h, fmt, type, px, f) => {
        gl.activeTexture(gl.TEXTURE0 + 13); const x = t || gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, fmt, w, h, 0, fmt === gl.RGBA32F ? gl.RGBA : gl.RGBA, type, px);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f === 'mip' ? gl.LINEAR_MIPMAP_LINEAR : f || gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f === 'mip' ? gl.LINEAR : f || gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (f === 'mip') gl.generateMipmap(gl.TEXTURE_2D);
        return x;
      };
      if (N.neon !== neon || !N.tp) {
        N.neon = neon; const t0 = performance.now(); const pl = Streets.plan(net, neon);
        N.tp = tex2(N.tp, pl.w, pl.h, gl.RGBA8, gl.UNSIGNED_BYTE, pl.px, 'mip'); N.tl = tex2(N.tl, pl.lw, pl.lh, gl.RGBA8, gl.UNSIGNED_BYTE, pl.lpx);
        const kk = Math.min(pl.w / net.w, pl.h / net.h); N.planR = [net.ox, net.oy, kk / pl.w, kk / pl.h]; N.lampR = [net.ox, net.oy, 4 / pl.lw, 4 / pl.lh];
        N.planMs = Math.round(performance.now() - t0); N.lamps = pl.lamps;
      }
      Streets.step(net, dt, this.clock.drop, busy, flyN, people || 0);
      const P = N.pk = Streets.pack(net, N.pk);
      // (10 Dec 2026) the walkers: their cells on unit 10, their pictures (unit 9)
      let PP = null;
      if (net.ppl && net.ppl.length) {
        PP = N.pp = Streets.packPeople(net, N.pp, shv);
        if (N.tw && N.tww === PP.tw && N.twh === PP.th) { gl.activeTexture(gl.TEXTURE0 + 10); gl.bindTexture(gl.TEXTURE_2D, N.tw); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PP.tw, PP.th, gl.RGBA, gl.FLOAT, PP.data); }
        else { if (N.tw) gl.deleteTexture(N.tw); N.tw = tex2(null, PP.tw, PP.th, gl.RGBA32F, gl.FLOAT, PP.data, gl.NEAREST); N.tww = PP.tw; N.twh = PP.th; }
      }
      if (N.tb && N.tbw === P.tw && N.tbh === P.th) { gl.activeTexture(gl.TEXTURE0 + 13); gl.bindTexture(gl.TEXTURE_2D, N.tb); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, P.tw, P.th, gl.RGBA, gl.FLOAT, P.data); }
      else { if (N.tb) gl.deleteTexture(N.tb); N.tb = tex2(null, P.tw, P.th, gl.RGBA32F, gl.FLOAT, P.data, gl.NEAREST); N.tbw = P.tw; N.tbh = P.th; }
      const A = this.carAtlas();
      // how sharp the cars' pictures are drawn: about one dot of the picture a dot of the screen (512 dots a car)
      const lodOf = (sc) => Math.max(0, Math.log2((512 / 3.3) / Math.max(1e-3, pxSq / sc)));
      const fly = new Float32Array(8); const flyA = new Float32Array(4);
      P.fly.slice(0, 2).forEach((f, j) => { fly.set(f.slice(0, 4), j * 4); flyA.set([f[4], f[5]], j * 2); });
      return {
        cars: A.t, bins: N.tb, plan: N.tp, lamp: N.tl, planR: N.planR, lampR: N.lampR, carG: [net.ox, net.oy, Streets.BIN, 0], carN: [P.bw, P.bh],
        lod: lodOf(1 + D), avLod: lodOf(1 + 0.37 * D), carW: A.w, fly, flyA, flyN: Math.min(2, P.fly.length),
        ppl: PP ? { bins: N.tw, pics: this.pplAtlas().t, G: [net.ox, net.oy, Streets.BINW, 0], N: [PP.bw, PP.bh], lod: Math.min(2.5, Math.max(0, Math.log2((96 / Streets.CELL) / Math.max(1e-3, pxSq / (1 + D))))) } : null,
        info: { streets: net.ST.length, lanes: net.lanes.length, crossings: net.N.filter((n) => n.cross).length, cars: P.count, fly: P.fly.length, ms: net.ms, planMs: N.planMs, lamps: N.lamps, pics: A.ok, ...(net.pplStat ? { people: PP ? PP.count : 0, peopleWant: net.pplStat.want, waiting: net.pplStat.waiting, crossing: net.pplStat.crossing, peoplePics: !!(this.pAtlas && this.pAtlas.ok) } : {}) },
      };
    }
    // (9 Dec 2026, Glinn: "premade Grounds") the Ground's scene, drawn over the whole view where the map picture is not.
    // At night what shines of it (lamps, cars, lava, stars) goes over the darkness as Drop's does. false: not (yet)
    groundPass(s, gS, drop, m3, lookM, lookOff, num) {
      const gl = this.gl; const scn = DSCENES[gS.scene] || 0;
      if (!scn || !this.groundProg()) return false;
      // the view, in the picture's own map units
      const a = m3[0]; const b = m3[1]; const c = m3[3]; const d = m3[4]; const e = m3[6]; const f = m3[7]; const det = a * d - b * c || 1e-9;
      const X = []; const Y = [];
      for (const [px, py] of [[0, 0], [this.el.width, 0], [0, this.el.height], [this.el.width, this.el.height]]) { X.push((d * (px - e) - c * (py - f)) / det); Y.push((-b * (px - e) + a * (py - f)) / det); }
      const vx = Math.min(...X); const vy = Math.min(...Y); const vw = Math.max(...X) - vx; const vh = Math.max(...Y) - vy;
      const need = Math.max(drop.repeat?.[0] ? 0 : Math.max(s.x - vx, vx + vw - s.x - s.w), drop.repeat?.[1] ? 0 : Math.max(s.y - vy, vy + vh - s.y - s.h)) / s.g; // (squares the view reaches past the map)
      const F = this.groundField(s, scn === 1, need); if (!F) return false;
      // (10 Dec 2026, Glinn: "if I have a night map, the floor is too bright") Time: the scene's light (auto), or day,
      // dusk or night whatever it is. Night: neon or a town's warm lamps (none set: neon in a Cyberpunk RED game)
      const tm = gS.time; const L0 = dropLight(drop.sun, drop.dark, drop.mood);
      const Lt = tm === 'day' ? dropLight(drop.sun, 0, 'day') : tm === 'dawn' ? dropLight(drop.sun, 0.3, 'dawn') : tm === 'dusk' ? dropLight(drop.sun, 0.3, 'dusk') : tm === 'night' ? dropLight(drop.sun, 1, 'night') : L0;
      const nightOn = Lt.night > 0.5; const busy = num(gS, 'busy', 0.7, 0, 1); const neon = nightOn && (gS.nite ? gS.nite === 'neon' : !!drop.cyber);
      const dt = Math.min(0.1, Math.max(0, this.dropDt || 0));
      this.clock.wind = this.clock.wind + dt * (0.3 + 2 * busy); if (this.clock.wind >= CLOCK_MAX) this.clock.wind -= CLOCK_MAX;
      // (10 Dec 2026, Glinn: people walking in the streets) People: how many; a person's shadow by day (from its feet, away
      // from the sun, at most 2.2 squares a square of height)
      const people = scn === 1 ? num(gS, 'people', 0.4, 0, 1) : 0;
      const sl = Math.max(-Lt.sun[2], 0.25); let shv = Lt.night > 0.5 ? [0, 0] : [-Lt.sun[0] / sl, -Lt.sun[1] / sl]; const shl = Math.hypot(shv[0], shv[1]); if (shl > 2.2) shv = shv.map((v) => (v * 2.2) / shl); shv = shv.map((v) => v * 1.1);
      const St = scn === 1 ? this.streets('gNet', F, () => Streets.build(F.open, F.w, F.h, F.cs, F.ox, F.oy), dt, busy, neon ? 2 : 0, neon, Math.hypot(m3[0], m3[1]) * s.g, 0, people, shv) : null;
      const P = this.gsp;
      const draw = (glowOnly) => {
        gl.useProgram(P.p); gl.bindVertexArray(this.quad);
        gl.uniform4f(P.u('uRect'), vx, vy, vw, vh); gl.uniformMatrix3fv(P.u('uMat'), false, m3); gl.uniform2f(P.u('uView'), this.el.width, this.el.height); gl.uniform1f(P.u('uG'), s.g);
        gl.uniform2fv(P.u('uRepeat'), drop.repeat || [0, 0]);
        gl.uniform2fv(P.u('uStone'), drop.stone || [0, 0]);
        gl.uniform4f(P.u('uStreetRect'), s.x, s.y, s.w, s.h);
        gl.uniform1i(P.u('uPic'), 0); gl.uniform4f(P.u('uPicR'), s.x, s.y, s.w, s.h); gl.uniform2f(P.u('uVP'), 0, 0); gl.uniform1f(P.u('uD'), 0);
        gl.activeTexture(gl.TEXTURE0 + 8); gl.bindTexture(gl.TEXTURE_2D, F.t); gl.uniform1i(P.u('uGF'), 8); gl.uniform1i(P.u('uSdf'), 8); gl.uniform4f(P.u('uGFR'), F.ox, F.oy, 1 / (F.w * F.cs), 1 / (F.h * F.cs));
        gl.activeTexture(gl.TEXTURE0 + 11); gl.bindTexture(gl.TEXTURE_3D, this.dropNoise()); gl.uniform1i(P.u('uN3'), 11);
        gl.uniform1f(P.u('uT'), this.clock.drop); gl.uniform3fv(P.u('uSun'), Lt.sun); gl.uniform3fv(P.u('uSunC'), Lt.sunC); gl.uniform3fv(P.u('uSkyC'), Lt.skyC); gl.uniform1f(P.u('uNight'), Lt.night); gl.uniform1f(P.u('uShade'), stats.shade == null ? 1 : stats.shade);
        gl.uniform1i(P.u('uScene'), scn); gl.uniform1f(P.u('uBusy'), busy); gl.uniform1f(P.u('uWindT'), this.clock.wind); gl.uniform1i(P.u('uNeon'), neon ? 1 : 0); gl.uniform1i(P.u('uGlowOnly'), glowOnly ? 1 : 0); gl.uniform1f(P.u('uAtGround'), 1); gl.uniform1f(P.u('uBright'), num(gS, 'bright', 1, 0.2, 1.5));
        const T0 = this.tex[0]; const SX = St || {};
        [[12, SX.cars], [13, SX.bins], [14, SX.plan], [15, SX.lamp]].forEach(([u, t]) => { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, t || T0); });
        gl.uniform1i(P.u('uCars'), 12); gl.uniform1i(P.u('uCarB'), 13); gl.uniform1i(P.u('uPlan'), 14); gl.uniform1i(P.u('uLamp'), 15);
        if (St) {
          gl.uniform4fv(P.u('uPlanR'), St.planR); gl.uniform4fv(P.u('uLampR'), St.lampR); gl.uniform4fv(P.u('uCarG'), St.carG); gl.uniform2i(P.u('uCarN'), St.carN[0], St.carN[1]);
          gl.uniform1f(P.u('uCarLod'), St.lod); gl.uniform1f(P.u('uAvLod'), St.avLod); gl.uniform1fv(P.u('uCarW'), St.carW);
          gl.uniform4fv(P.u('uFly'), St.fly); gl.uniform2fv(P.u('uFlyA'), St.flyA); gl.uniform1i(P.u('uFlyN'), St.flyN);
        } else { gl.uniform2i(P.u('uCarN'), 0, 0); gl.uniform1i(P.u('uFlyN'), 0); }
        const W = St && St.ppl; // (10 Dec 2026: the walkers)
        [[9, W && W.pics], [10, W && W.bins]].forEach(([u, t]) => { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, t || T0); });
        gl.uniform1i(P.u('uPpl'), 9); gl.uniform1i(P.u('uPplB'), 10);
        if (W) { gl.uniform4fv(P.u('uPplG'), W.G); gl.uniform2i(P.u('uPplN'), W.N[0], W.N[1]); gl.uniform1f(P.u('uPplLod'), W.lod); gl.uniform2fv(P.u('uShv'), shv); } else gl.uniform2i(P.u('uPplN'), 0, 0);
        gl.uniformMatrix3fv(P.u('uLook'), false, lookM); gl.uniform3fv(P.u('uLookOff'), lookOff);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      };
      draw(false);
      // (at night what shines, each frame at half the size, for the canvas over the darkness)
      if (Lt.night > 0.02 && L0.night > 0.02 && this.onDropGlow && scn !== 2 && scn !== 4) { // (over the darkness only where it is dark: a Night set on a map in daylight has no darkness to shine through)
        this.glowWant = true;
        this.glowDraw = () => {
          const w2 = Math.max(1, Math.round(this.el.width / 2)); const h2 = Math.max(1, Math.round(this.el.height / 2));
          gl.viewport(0, 0, w2, h2); draw(true); gl.viewport(0, 0, this.el.width, this.el.height);
          return { w: w2, h: h2 };
        };
      } else { this.glowDraw = null; this.glowWant = false; this.glowGone(); }
      this.groundInfo = { scene: gS.scene, busy, night: Lt.night, time: tm || 'auto', neon, bright: num(gS, 'bright', 1, 0.2, 1.5), streets: St ? St.info : null, field: [F.w, F.h, F.ms, F.mg], glow: !!this.glowOut };
      return true;
    }
    // (YB1) the layer's own three programs ready? Asks for a frame again while they are being built; one that did not
    // build: the layer is failed, and the map is drawn as without the engine
    mainProgs() {
      const Bd = this.mbuild;
      if (!Bd) return true;
      const gl = this.gl; const all = [this.pp, this.bp, this.dp];
      if (!all.every((x) => gl.getProgramParameter(x.p, Bd.ext.COMPLETION_STATUS_KHR))) { if (!Bd.poll) Bd.poll = setTimeout(() => { Bd.poll = 0; this.ask(); }, 50); return false; }
      this.mbuild = null;
      const bad = all.find((x) => !gl.getProgramParameter(x.p, gl.LINK_STATUS));
      if (bad) { const why = String(gl.getShaderInfoLog(bad.f) || gl.getProgramInfoLog(bad.p) || 'did not build').slice(0, 400); console.error(why); this.ok = false; this.state = this.progFail = `failed: ${why}`; this.onChange(); return false; }
      return true;
    }
    // the Ground's program, built in the graphics process's own time as Drop's are (dropProgs). true: ready
    groundProg() {
      if (this.gsp) return true;
      const gl = this.gl; let Bd = this.gbuild;
      if (Bd && Bd.failed) return false;
      if (!Bd) {
        const ext = gl.getExtension('KHR_parallel_shader_compile');
        const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); return x; };
        const p = gl.createProgram(); const fs = sh(gl.FRAGMENT_SHADER, GFS); gl.attachShader(p, sh(gl.VERTEX_SHADER, PVS)); gl.attachShader(p, fs); gl.linkProgram(p);
        Bd = this.gbuild = { ext, p, fs, failed: false };
      }
      if (Bd.ext && !gl.getProgramParameter(Bd.p, Bd.ext.COMPLETION_STATUS_KHR)) { if (!Bd.poll) Bd.poll = setTimeout(() => { Bd.poll = 0; this.ask(); }, 60); return false; }
      if (!gl.getProgramParameter(Bd.p, gl.LINK_STATUS)) { Bd.failed = true; stats.groundFailed = String(gl.getShaderInfoLog(Bd.fs) || gl.getProgramInfoLog(Bd.p) || 'did not build').slice(0, 400); console.error(stats.groundFailed); return false; }
      const u = {}; this.gsp = { p: Bd.p, u: (n) => (n in u ? u[n] : (u[n] = gl.getUniformLocation(Bd.p, n))) };
      return true;
    }
    // the Ground's field (see GFS): two cells a square, MG squares round the map (as far as the view reaches past it, 26
    // to 62; made again only when the view needs more). Streets: a city round what is drawn of the map (B: its box), a
    // street round that box (RW wide) and one every PER squares beyond it, blocks of buildings between; inside the box
    // where the map is not, pavement. open: what is not a roof; lanes: the streets, for their network (streets.js)
    groundField(s, city, need) {
      const G = this.gAlpha; if (!G || !(s.g > 0)) return null;
      const key = `${G.n}|${city ? 1 : 0}|${[s.x, s.y, s.w, s.h, s.g].map((v) => Math.round(v * 1000)).join(',')}`;
      const MG = Math.min(62, Math.max(26, Math.ceil(((need || 0) + 10) / 12) * 12 + 2));
      if (this.gField && this.gField.key === key && this.gField.mg >= MG) return this.gField;
      const gl = this.gl; if (this.gField && this.gField.t) gl.deleteTexture(this.gField.t);
      this.gField = null;
      const t0 = performance.now(); const cs = 0.5; const RW = 7; const PER = 24;
      const X0 = s.x / s.g; const Y0 = s.y / s.g; const X1 = X0 + s.w / s.g; const Y1 = Y0 + s.h / s.g;
      const ox = X0 - MG; const oy = Y0 - MG; const w = Math.ceil((X1 - X0 + 2 * MG) / cs); const h = Math.ceil((Y1 - Y0 + 2 * MG) / cs); const N = w * h;
      const mapC = new Uint8Array(N); let any = false;
      for (let j = 0; j < h; j++) {
        const v = (oy + (j + 0.5) * cs - Y0) / (Y1 - Y0); if (v < 0 || v >= 1) continue; const gy = Math.min(G.h - 1, Math.floor(v * G.h));
        for (let i = 0; i < w; i++) { const u = (ox + (i + 0.5) * cs - X0) / (X1 - X0); if (u < 0 || u >= 1) continue; if (G.a[gy * G.w + Math.min(G.w - 1, Math.floor(u * G.w))] >= 128) { mapC[j * w + i] = 1; any = true; } }
      }
      let B = [X0, Y0, X1, Y1];
      if (any) { B = [1e9, 1e9, -1e9, -1e9]; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (mapC[j * w + i]) { const x = ox + i * cs; const y = oy + j * cs; B = [Math.min(B[0], x), Math.min(B[1], y), Math.max(B[2], x + cs), Math.max(B[3], y + cs)]; } }
      const md = (x, y) => ((x % y) + y) % y;
      const open = new Uint8Array(N); const lanes = city ? new Uint8Array(N) : null;
      for (let j = 0; j < h; j++) {
        const y = oy + (j + 0.5) * cs; const inY = y >= B[1] && y <= B[3]; const row = y < B[1] ? md(B[1] - y, PER) < RW : y > B[3] ? md(y - B[3], PER) < RW : false;
        for (let i = 0; i < w; i++) {
          const c = j * w + i; if (mapC[c]) continue;
          if (!city) { open[c] = 1; continue; }
          const x = ox + (i + 0.5) * cs; const inX = x >= B[0] && x <= B[2]; const col = x < B[0] ? md(B[0] - x, PER) < RW : x > B[2] ? md(x - B[2], PER) < RW : false;
          if ((inX && inY) || row || col) open[c] = 1;
          if (!(inX && inY) && (row || col)) lanes[c] = 1;
        }
      }
      const closed = new Uint8Array(N); for (let c = 0; c < N; c++) closed[c] = open[c] ? 0 : 1;
      const dO = edt2(closed, w, h).d; const dI = edt2(open, w, h).d;
      const data = new Float32Array(N * 2);
      for (let c = 0; c < N; c++) { data[c * 2] = open[c] ? Math.min(60, Math.sqrt(dO[c]) * cs - 0.25) : -Math.min(60, Math.sqrt(dI[c]) * cs - 0.25); data[c * 2 + 1] = !open[c] && !mapC[c] ? 1 : 0; }
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + 8); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, w, h, 0, gl.RG, gl.FLOAT, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.gField = { key, mg: MG, t, w, h, cs, ox, oy, open: lanes, ms: Math.round(performance.now() - t0) };
      return this.gField;
    }
    // the cars' pictures, four by three cells of 512 dots (the front down, each in the middle of its cell), the AV last; w: how
    // wide each is of its cell. Loaded once; until then no bodies (their lights show)
    carAtlas() {
      if (this.cAtlas) return this.cAtlas;
      const gl = this.gl; const A = this.cAtlas = { t: null, w: new Float32Array(9).fill(0.5), ok: false };
      A.t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + 12); gl.bindTexture(gl.TEXTURE_2D, A.t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      const names = Streets.CARS.map((c) => c[0]).concat([Streets.AV[0]]);
      Promise.all(names.map((n) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = `security/${n}.webp`; }))).then((ims) => {
        if (this.dead || !this.gl || gl.isContextLost()) return;
        const c = document.createElement('canvas'); c.width = 2048; c.height = 1536; const g = c.getContext('2d');
        ims.forEach((im, i) => {
          if (!im) return; const sc = 512 / Math.max(im.naturalWidth, im.naturalHeight); const w = im.naturalWidth * sc; const h = im.naturalHeight * sc;
          g.drawImage(im, (i % 4) * 512 + (512 - w) / 2, Math.floor(i / 4) * 512 + (512 - h) / 2, w, h);
          A.w[i] = w / 512; if (i < 8) Streets.WIDTH[i] = (w / 512) * (512 / h);
        });
        gl.activeTexture(gl.TEXTURE0 + 12); gl.bindTexture(gl.TEXTURE_2D, A.t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        A.ok = ims.every(Boolean); this.ask();
      });
      return A;
    }
    // (10 Dec 2026) the walkers' pictures: Crowd's Walking people (crowd.js), seen from straight above, the front down;
    // LOOKS of them down (each its own build, coat, pack, bag; now and then an umbrella or a child), FRAMES steps across,
    // CELL squares a picture, 96 dots (each look's height in Streets.TALL, for its shadow)
    pplAtlas() {
      if (this.pAtlas) return this.pAtlas;
      const gl = this.gl; const A = this.pAtlas = { t: gl.createTexture(), ok: false };
      const C = 96; const F = Streets.FRAMES; const N = Streets.LOOKS;
      const c = document.createElement('canvas'); c.width = F * C; c.height = N * C; const g = c.getContext('2d');
      if (typeof Crowd === 'object' && Crowd.traits && Crowd._paint) {
        const h01 = (n) => { let x = Math.imul(n | 0, 0x9e3779b1) ^ 0x5bd1e995; x ^= x >>> 15; x = Math.imul(x, 0x2c1b3c6d); x ^= x >>> 12; return (x >>> 0) / 4294967296; };
        try {
          for (let j = 0; j < N; j++) {
            const V = Crowd.traits((i) => h01(j * 977 + i * 131 + 17), 0); Streets.TALL[j] = V.tall;
            for (let f = 0; f < F; f++) Crowd._paint(g, [{ x: (f + 0.5) * C, y: (j + 0.5) * C, ang: Math.PI / 2, k: (C / Streets.CELL) * V.tall, sw: Math.sin((f / F) * Math.PI * 2), gest: false, a: 1, V }], 0, 1, 1);
          }
          A.ok = true;
        } catch (err) { console.error(err); }
      }
      gl.activeTexture(gl.TEXTURE0 + 9); gl.bindTexture(gl.TEXTURE_2D, A.t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return A;
    }
    // (9 Dec 2026) noise for Drop's walls, 64 a side and repeating, as a picture: one look-up where it took eight sums
    dropNoise() {
      if (this.dnoise) return this.dnoise;
      const gl = this.gl; const n = 64; const d = new Uint8Array(n * n * n); let x = 0x9e3779b9;
      for (let i = 0; i < d.length; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; d[i] = (x >>> 0) & 255; }
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + 11); gl.bindTexture(gl.TEXTURE_3D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, n, n, n, 0, gl.RED, gl.UNSIGNED_BYTE, d); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      this.dnoise = t; return t;
    }
    // Drop's two programs, built in the graphics process's own time (KHR_parallel_shader_compile; asking for the status
    // before they are done would wait for them). true: ready
    dropProgs(quiet) {
      if (this.bkp && this.dcp) return true;
      const gl = this.gl; let Bd = this.dbuild;
      if (Bd && Bd.failed) return false;
      if (!Bd) {
        const ext = gl.getExtension('KHR_parallel_shader_compile');
        const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); return x; };
        const one = (fs) => { const p = gl.createProgram(); const f = sh(gl.FRAGMENT_SHADER, fs); gl.attachShader(p, sh(gl.VERTEX_SHADER, PVS)); gl.attachShader(p, f); gl.linkProgram(p); return { p, f }; };
        Bd = this.dbuild = { ext, t0: performance.now(), b: one(DBS), c: one(DCS), failed: false };
      }
      if (Bd.ext && !(gl.getProgramParameter(Bd.b.p, Bd.ext.COMPLETION_STATUS_KHR) && gl.getProgramParameter(Bd.c.p, Bd.ext.COMPLETION_STATUS_KHR))) {
        if (!Bd.poll && !quiet) Bd.poll = setTimeout(() => { Bd.poll = 0; this.ask(); }, 60);
        return false;
      }
      for (const o of [Bd.b, Bd.c]) {
        if (!gl.getProgramParameter(o.p, gl.LINK_STATUS)) {
          Bd.failed = true; stats.dropFailed = String(gl.getShaderInfoLog(o.f) || gl.getProgramInfoLog(o.p) || 'did not build').slice(0, 400); console.error(stats.dropFailed);
          return false;
        }
      }
      const wrap = (p) => { const u = {}; return { p, u: (n) => (n in u ? u[n] : (u[n] = gl.getUniformLocation(p, n))) }; };
      this.bkp = wrap(Bd.b.p); this.dcp = wrap(Bd.c.p); stats.dropBuildMs = Math.round(performance.now() - Bd.t0);
      return true;
    }
    // (10 Dec 2026, Glinn: "Jittery when moving", "perfectly smooth ... on low end systems") Drop's full look is drawn
    // into a picture and kept (dropCache); each frame only lays it out (DCS). Drawn anew when the view, the walls, the
    // sun, the night or the map change.
    // (10 Dec 2026, later, Glinn: "the wall load in parts and rearange during moving") A drawing that was late for a
    // view that had moved was shown as the last one, moved to where its parts now are (uStale): streaks where it had
    // nothing (what had just come into view), and walls that jumped when the new one came. Now every frame of a move has
    // a drawing of its own view:
    // - at the biggest size the card draws in time (SOFT: all of it, down to a quarter of it each way), into a small
    //   picture of its own (dropSoft). The lay-out smooths between its dots; what the lay-out draws itself (the bottom,
    //   the fog, the roofs) stays sharp.
    //   (10 Dec 2026, night, Glinn: "slightly blurry during movement": it was a half where a card like his draws all
    //   of it in 2 to 3 ms.) In time: within 45 % of the time between two frames of this screen (paceAsk), less
    //   what the lay-out takes; how long all of it takes by the card's own clock (gpuTimed), looked at again at every
    //   frame of the move. And a step softer for a minute when a drawing is not drawn by the next frame;
    // - once the view has stood still for REST ms: the full one, a strip a frame, while the small one shows; it shows
    //   from the frame its last strip is sent on. A move lets go of it.
    // The map or its light changing under a view that stands still, as before: the full one anew, at once where the
    // card is quick, else a strip a frame into a second picture while the one before shows.
    // Never more than one strip on the card: the next is sent when a fence behind the last says it is drawn (asked each
    // frame and by a timer: nothing waits for the card. Before, a dot was read back after every strip, and the window
    // stood still as long as the card took, 11 s at the programs' first use after an update).
    // The last drawing moved (uStale) is left only where there is no room for the small picture (stats.noSoft: the
    // self-test's way to it). Returns what to lay out ({ buf, w, h, soft, stale, old, oldM, key }), or null: the simple look
    dropRich(s, few, W, Z, below, Lt, common, view, walls, xk) {
      const gl = this.gl;
      if (this.richOff || !this.dropProgs()) return null;
      const F = this.dropField(s, walls, view.repeat); if (!F) return null;
      gl.activeTexture(gl.TEXTURE0 + 8); gl.bindTexture(gl.TEXTURE_2D, F.t);
      const cw = this.el.width; const ch = this.el.height; const sc = Math.min(1, Math.sqrt((few ? 1.2e6 : view.quality === 'medium' ? 2.4e6 : 4.2e6) / Math.max(1, cw * ch)));
      const C = this.dropCache(Math.max(1, Math.round(cw * sc)), Math.max(1, Math.round(ch * sc)));
      if (!C || !C.ok) { this.richOff = true; return null; }
      const r4 = (x) => Math.round(x * 1e4) / 1e4;
      // what a drawing is of: the map, its walls and its light (ck); the view (vk)
      const ck = JSON.stringify([view.repeat, C.w, C.h, cw, ch, view.rect.map(r4), r4(s.g), Z, below, W.key, Array.from(W.u2), Lt, few, F.n, this.picN, xk]);
      const vk = JSON.stringify([view.stone, view.offsets, view.span, view.m3.map(r4), r4(view.x), r4(view.y), r4(view.D)]);
      const B = this.dbake || (this.dbake = { n: 8, count: 0, calls: 0, rate: 0, avg: 0, front: null, fck: '', fvk: '', fview: null, to: null, ck: '', vk: '', par: null, row: 0, sync: null, cur: false, fast: false, glowKey: '', soft: false, sKey: '', sW: 0, sN: 0, sSync: null, notch: HALF, cap: 0, capT: 0, slow: 0, ep: false, moveT: 0, restT: 0, tq: [], costs: [], cost: 0, sizeT: 0, lateN: 0 });
      B.h = C.h; B.goal = few ? 6 : 10;
      if (B.sync) this.fenceCheck(B);
      this.paceAsk(); this.gpuRead(B, 0.04 * C.w * C.h);
      // (a look kept from Rise cannot stand in for Drop's, nor Drop's for Rise's: one map turning into the other)
      if (B.front && (B.frise !== !!xk[2] || String(B.fview?.repeat) !== String(view.repeat))) { B.front = null; B.fck = ''; B.sKey = ''; }
      const fresh = () => !!B.front && B.fck === ck && B.fvk === vk;
      const now = performance.now();
      // the drawing itself: rows y0 to y1 of a picture of w by h dots, of the view V
      const bake = (to, w, h, y0, y1, V) => {
        const P = this.bkp; gl.useProgram(P.p); gl.bindVertexArray(this.quad); common(P, V);
        gl.uniform1i(P.u('uSteps'), few ? 90 : 200);
        gl.uniform1i(P.u('uOne'), 1); gl.activeTexture(gl.TEXTURE0 + 11); gl.bindTexture(gl.TEXTURE_3D, this.dropNoise()); gl.uniform1i(P.u('uN3'), 11);
        gl.activeTexture(gl.TEXTURE0 + 13); gl.bindTexture(gl.TEXTURE_2D, F.t2 || this.tex[0]); gl.uniform1i(P.u('uSlp'), 13); gl.uniform1i(P.u('uSlpOn'), F.t2 ? 1 : 0); // (10 Dec 2026: a rise's slope)
        gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb); gl.viewport(0, 0, w, h); gl.disable(gl.BLEND);
        if (y0 === 0) { gl.clearBufferuiv(gl.COLOR, 0, this.bakeZero); } // (what the last drawing left: gone)
        gl.enable(gl.SCISSOR_TEST); gl.scissor(0, y0, w, y1 - y0);
        const times = Math.max(1, Math.min(12, Math.round(stats.bakeTimes || 1))); // (stats.bakeTimes, the self-test: a card so many times slower)
        this.gpuTimed(B, w * (y1 - y0), () => { for (let i = 0; i < times; i++) this.drawDepth(P, V); });
        gl.disable(gl.SCISSOR_TEST); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cw, ch); gl.enable(gl.BLEND);
      };
      // all of the full one is sent: the card draws it before what is sent after it, so it shows from this frame on
      const done = () => {
        B.front = B.to; B.fck = B.ck; B.fvk = B.vk; B.fview = B.par; B.frise = !!xk[2]; B.to = null;
        B.ms = Math.round(performance.now() - B.t0); B.count++; stats.dropBakes = (stats.dropBakes || 0) + 1;
      };
      // the next rows of the full one under way, a fence behind them: as many as take the card about 10 ms (few: 6), from
      // what the strips before took; all: every row at once
      const strip = (all) => {
        const y1 = all ? C.h : Math.min(C.h, B.row + Math.max(2, stats.bakeRows ? Math.min(stats.bakeRows, B.n) : B.n));
        bake(B.to, C.w, C.h, B.row, y1, B.par);
        B.out = y1 - B.row; B.row = y1; B.calls++; B.looks = 0;
        B.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); B.tOut = performance.now(); gl.flush();
        if (B.row >= C.h) done();
        if (B.sync) this.fenceWatch(B); else this.ask();
      };
      // the move is over: the view came to rest and its full look is there, or nothing of a move was drawn for 0.3 s (where
      // all of it is drawn at every step the full look is there at once, and no frame follows to say so)
      if (B.ep && now - B.moveT >= REST && (fresh() || now - B.moveT >= 300)) B.ep = false;
      // the view is not the kept full look's, or there is none: the moving way
      let soft = null; let q = 1;
      const moving = !stats.noSoft && !C.noSoft && !fresh() && !(B.front && B.fvk === vk);
      if (moving) {
        if (B.to && (B.ck !== ck || B.vk !== vk)) B.to = null; // (a full one under way for another view or map: let go)
        // at what size: the biggest the card draws in the room it has. Of the time between two frames (pace) 45 % are
        // the card's for the walls and the lay-out together (Low: 35 %; measured at 144 frames a second: drawings of
        // 2.7 ms cost no frame, of 3.75 ms they did); what the lay-out takes goes off, and Drop and Rise on one map
        // share the rest. What all of it takes (fullMs) by the card's own clock (gpuTimed),
        // else by the fences; not known yet (or stats.bakeRows, the self-test's slow card): a half
        const fullMs = stats.bakeRows ? 0 : B.cost > 0 ? B.cost * C.w * C.h : Math.max(B.rate, B.avg) * C.h;
        const pace = this.pace || 8; const lay = ((this.layT && this.layT.cost) || 0) + (this.passN > 1 ? (this.layT2 && this.layT2.cost) || 0 : 0);
        const room = Math.max(0.15 * pace, (stats.softShare > 0 ? stats.softShare : few ? 0.35 : 0.45) * pace - lay) / (this.passN || 1);
        const fits = (i, k) => SOFT[i] * SOFT[i] * fullMs <= room * k;
        const best = () => { const i = SOFT.findIndex((v, j) => fits(j, 1)); return i < 0 ? SOFT.length - 1 : i; };
        B.fullMs = fullMs; B.room = room;
        if (!B.ep) { // a move begins. Softer than the card's clock says for a minute after a drawing was late (cap)
          B.ep = true; B.slow = 0; B.sizeT = now;
          if (B.cap > 0 && now - B.capT > 60000) { B.cap--; B.capT = now; }
          B.notch = Math.max(fullMs > 0 ? best() : HALF, B.cap);
        } else if (fullMs > 0) {
          // on the way, from the drawings just made: softer at once where one takes a tenth more than there is room for;
          // sharper where a bigger size has room to spare, and not within 0.4 s of the last change
          if (!fits(B.notch, 1.1) && B.notch < SOFT.length - 1) { B.notch = Math.max(best(), B.notch + 1); B.sizeT = now; }
          else if (B.notch > B.cap && now - B.sizeT > 400 && fits(B.notch - 1, 0.85)) { B.notch = Math.max(B.cap, SOFT.findIndex((v, j) => fits(j, 0.85))); B.sizeT = now; }
        }
        if (B.slow >= 3 && B.notch < SOFT.length - 1) { B.notch++; B.cap = B.notch; B.capT = now; B.slow = 0; B.sizeT = now; }
        q = stats.softScale > 0 ? Math.min(1, Math.max(0.2, stats.softScale)) : SOFT[B.notch];
        if (q < 1) { soft = this.dropSoft(C, q); if (!soft) C.noSoft = true; }
      }
      if (moving && q >= 1) {
        // the card draws all of it within a frame: the full one at once, into the kept one's own picture (the walls lean
        // live, as sharp as at rest). Not drawn by the next frame: counted (slow), and no second fence behind it
        B.to = B.front || C.bufs[0]; B.ck = ck; B.vk = vk; B.par = view; B.row = 0; B.t0 = now; B.fast = true; B.moveT = now;
        if (B.sync) { B.slow++; B.lateN++; bake(B.to, C.w, C.h, 0, C.h, view); B.calls++; gl.flush(); done(); } else { B.slow = Math.max(0, B.slow - 0.25); strip(true); }
      } else if (moving && soft) {
        const sKey = `${ck}|${vk}`;
        if (B.sKey !== sKey || B.sW !== soft.w) {
          // this view's small drawing, all of it, now. The one before not drawn yet: counted (slow)
          if (B.sSync) { let r = 0; try { r = gl.clientWaitSync(B.sSync, 0, 0); } catch { r = 0; } if (r !== gl.TIMEOUT_EXPIRED) { try { gl.deleteSync(B.sSync); } catch { /* (the context went) */ } B.sSync = null; } }
          const late = !!B.sSync; B.slow = late ? B.slow + 1 : Math.max(0, B.slow - 0.25); if (late) B.lateN++;
          bake(soft.buf, soft.w, soft.h, 0, soft.h, view);
          if (!late) B.sSync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          B.sKey = sKey; B.sW = soft.w; B.sN++; B.moveT = now; B.fast = false; stats.softBakes = (stats.softBakes || 0) + 1;
          clearTimeout(B.restT); B.restT = setTimeout(() => { B.restT = 0; if (!this.dead) this.ask(); }, REST + 8); // (a frame when the view has stood still)
        } else if (!B.sync) {
          if (!B.to && now - B.moveT >= REST) { // the view stands still: the full one, from the top (the kept one is of another view: into its picture)
            B.ck = ck; B.vk = vk; B.par = view; B.row = 0; B.t0 = now; B.fast = false;
            B.to = B.front || C.bufs[0]; B.front = null; B.fck = ''; B.fvk = '';
          }
          if (B.to) strip(false);
        }
        B.cur = fresh();
        if (!B.cur) { B.soft = true; return { buf: soft.buf, w: soft.w, h: soft.h, soft: true, stale: false, key: `soft|${sKey}|${soft.w}|${B.sN}` }; }
      } else {
        // one under way for another map or light, or for a view far from this one: let go, this one from the top
        if (B.to && (B.ck !== ck || (B.vk !== vk && this.viewFar(B.par, view)))) B.to = null;
        if (!B.sync) {
          if (!B.to && !fresh()) {
            B.ck = ck; B.vk = vk; B.par = view; B.row = 0; B.t0 = now;
            B.fast = !stats.bakeRows && !!B.front && B.rate > 0 && B.rate * C.h <= (few ? 5 : 8); // (stats.bakeRows, the self-test: a slow card, so many rows a strip)
            B.to = B.fast || !B.front ? B.front || C.bufs[0] : this.dropOther(C, B.front);
            if (!B.to) { B.front = null; B.to = C.bufs[0]; } // (no room for a second picture: into the one there is)
          }
          if (B.to) strip(B.fast);
        }
      }
      B.cur = fresh(); B.soft = false;
      if (!B.front) return null;
      const key = `${B.fck}|${B.fvk}|${B.count}`;
      if (B.fvk === vk) return { buf: B.front, stale: false, key };
      if (this.viewFar(B.fview, view)) return null; // (a jump: little of the kept look would be on the screen)
      // the kept look's own view: map units to its dots (as gl_FragCoord counts them: from the bottom)
      const o = B.fview; const kx = C.w / o.vw; const ky = C.h / o.vh; const m = o.m3;
      return { buf: B.front, stale: true, old: o, oldM: [m[0] * kx, -m[1] * ky, 0, m[3] * kx, -m[4] * ky, 0, m[6] * kx, C.h - m[7] * ky, 1], key: `${key}|${vk}` };
    }
    // the small picture a move is drawn into: q of the full one each way (kept with the full ones, freed with them)
    dropSoft(C, q) {
      const gl = this.gl; const w = Math.max(1, Math.round(C.w * q)); const h = Math.max(1, Math.round(C.h * q));
      const S = C.soft;
      if (S && S.w === w && S.h === h) return S;
      if (S) { gl.deleteFramebuffer(S.buf.fb); gl.deleteTexture(S.buf.t0); C.soft = null; }
      const b = this.dropBuf(w, h);
      if (!b.ok) { gl.deleteFramebuffer(b.fb); gl.deleteTexture(b.t0); return null; }
      return (C.soft = { w, h, buf: b });
    }
    // (10 Dec 2026, night, Glinn: "slightly blurry during movement") what a drawing takes the card, by the card's own
    // clock (a timer query round the draw call; the fences only say the most it can have taken). The answer comes a
    // frame or two later (gpuRead): ms a dot, the middle one of the last five (another window's work can fall into one).
    // No such clock on this card: nothing timed, and the fences' word is taken
    gpuTimed(B, dots, fn) {
      const gl = this.gl;
      if (this.tqx === undefined) { try { this.tqx = gl.getExtension('EXT_disjoint_timer_query_webgl2') || null; } catch { this.tqx = null; } }
      const X = this.tqx;
      if (!X || !B.tq || B.tq.length >= 4) { fn(); return; }
      const q = gl.createQuery(); gl.beginQuery(X.TIME_ELAPSED_EXT, q);
      try { fn(); } finally { gl.endQuery(X.TIME_ELAPSED_EXT); }
      B.tq.push({ q, dots });
    }
    gpuRead(B, least) {
      const gl = this.gl; const X = this.tqx; const L = B.tq;
      if (!X || !L || !L.length) return;
      let bad = false; try { bad = !!gl.getParameter(X.GPU_DISJOINT_EXT); } catch { bad = true; }
      while (L.length && gl.getQueryParameter(L[0].q, gl.QUERY_RESULT_AVAILABLE)) {
        const o = L.shift(); const ms = gl.getQueryParameter(o.q, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(o.q);
        if (!this.tqUsed) { this.tqUsed = true; continue; } // (the programs' first use builds them on the card: not counted)
        if (bad || !(ms > 0) || ms > 500 || o.dots < least) continue;
        B.costs.push(ms / o.dots); if (B.costs.length > 5) B.costs.shift();
        B.cost = B.costs.slice().sort((a, b) => a - b)[B.costs.length >> 1]; B.gpuMs = Math.round(ms * 100) / 100;
      }
    }
    // the screen's pace: ms between two frames, the least of twenty in a row, asked again every five seconds while a
    // Drop is drawn. A slower pace is believed only when the quicker one was not seen for a minute (a card that is
    // behind makes every frame late), and never slower than 60 a second
    paceAsk() {
      if (this.paceOn || this.dead || (this.paceT && performance.now() - this.paceT < 5000)) return;
      this.paceOn = true; let n = 0; let last = 0; let least = 1e9;
      const step = (ts) => {
        if (this.dead) { this.paceOn = false; return; }
        if (last && ts - last > 2) least = Math.min(least, ts - last);
        last = ts;
        if (++n < 21) { requestAnimationFrame(step); return; }
        const now = performance.now(); this.paceOn = false; this.paceT = now;
        if (!(least < 100)) return;
        const v = Math.min(16.7, Math.max(4, least));
        if (this.pace && v <= this.pace * 1.1) { this.pace = Math.min(this.pace, v); this.paceSeen = now; } else if (!this.pace || now - (this.paceSeen || 0) > 60000) { this.pace = v; this.paceSeen = now; }
      };
      requestAnimationFrame(step);
    }
    // two views too far apart for one's drawing to stand in for the other's: zoomed by more than a third, turned, or
    // the map moved by more than a third of the canvas
    viewFar(a, b) {
      if (!a || !b || a.vw !== b.vw || a.vh !== b.vh) return true;
      const sa = Math.hypot(a.m3[0], a.m3[1]); const sb = Math.hypot(b.m3[0], b.m3[1]);
      if (!(sa > 0 && sb > 0) || sa / sb > 1.35 || sb / sa > 1.35) return true;
      if (Math.abs(a.m3[0] * b.m3[1] - a.m3[1] * b.m3[0]) / (sa * sb) > 0.02) return true;
      const at = (v) => [v.m3[0] * b.x + v.m3[3] * b.y + v.m3[6], v.m3[1] * b.x + v.m3[4] * b.y + v.m3[7]];
      const p = at(a); const q = at(b);
      return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.35 * Math.min(b.vw, b.vh);
    }
    // the fence behind a strip: true once the card has drawn it. How long it took says how many rows the next gets
    // (the programs' first use builds them on the card: not counted). The time is the most it can have taken: the
    // page looks only every millisecond or two, and not at all while busy with its own frame. So a row's time (rate)
    // goes down at once when a strip was done sooner, and up only a quarter at a time, and only from a strip of full
    // length that was still being drawn at an earlier look (sure). Done before anyone looked: four times the rows next
    fenceCheck(B) {
      const gl = this.gl; if (!B.sync) return true;
      let r = 0; try { r = gl.clientWaitSync(B.sync, 0, 0); } catch { r = 0; }
      if (r === gl.TIMEOUT_EXPIRED) { B.looks = (B.looks || 0) + 1; return false; }
      try { gl.deleteSync(B.sync); } catch { /* (the context went) */ }
      B.sync = null;
      const ms = Math.max(0.5, performance.now() - B.tOut); B.stripMs = Math.round(ms * 10) / 10;
      if (!this.bkUsed) { this.bkUsed = true; stats.dropFirstMs = Math.round(ms); B.looks = 0; return true; }
      if (ms > 500) return true; // (the card was held up by something else: no measure of a strip)
      const per = ms / Math.max(1, B.out); const sure = B.looks > 0;
      if (B.out >= 0.25 * (B.h || 1)) B.avg = B.avg ? B.avg * 0.8 + per * 0.2 : per; // (10 Dec 2026: what a big strip takes as a rule: the size while the view moves, dropRich)
      if (!B.rate || per < B.rate) B.rate = per; else if (sure && B.out >= 0.5 * B.n) B.rate = Math.min(per, B.rate * 1.25);
      B.n = Math.max(2, Math.min(B.h || 1e5, Math.max(Math.round(B.goal / B.rate), sure ? 0 : B.out * 4)));
      return true;
    }
    // asks the fences between the frames too, so a strip's time is known to a millisecond or two and the next frame
    // comes as soon as there is more to do
    fenceWatch(B) {
      this.fences.add(B);
      if (this.fenceT) return;
      const tick = () => {
        this.fenceT = 0; if (this.dead) return;
        let more = false; let left = false;
        for (const b of this.fences) { if (!b.sync || this.fenceCheck(b)) { this.fences.delete(b); if (b.to || !b.cur) more = true; } else left = true; }
        if (more) this.ask();
        if (left) this.fenceT = setTimeout(tick, 1);
      };
      this.fenceT = setTimeout(tick, 0);
    }
    // the pictures Drop's full look is drawn into (one RGBA16UI each, as big as the canvas or smaller: at most about
    // 4 million dots). One to begin with; the second (dropOther) only where a drawing takes more than a frame
    dropBuf(w, h) {
      const gl = this.gl;
      const mk = () => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + 9); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16UI, w, h); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
      const t0 = mk(); const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t0, 0);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { t0, fb, ok };
    }
    dropBufFree(C, B) {
      const gl = this.gl; if (!gl) return;
      if (C) for (const b of C.soft ? [...C.bufs, C.soft.buf] : C.bufs) { gl.deleteFramebuffer(b.fb); gl.deleteTexture(b.t0); }
      if (C) C.soft = null;
      if (B) { for (const k of ['sync', 'sSync']) { if (B[k]) try { gl.deleteSync(B[k]); } catch { /* (the context went) */ } B[k] = null; } clearTimeout(B.restT); B.restT = 0; if (B.tq) { for (const o of B.tq) try { gl.deleteQuery(o.q); } catch { /* (the context went) */ } B.tq = []; } B.front = null; B.to = null; B.fck = ''; B.ck = ''; B.cur = false; B.soft = false; B.sKey = ''; if (this.fences) this.fences.delete(B); }
    }
    dropCache(w, h) {
      let C = this.dcache;
      if (C && C.w === w && C.h === h) return C;
      this.dropBufFree(C, this.dbake);
      const b = this.dropBuf(w, h);
      C = this.dcache = { w, h, bufs: [b], ok: b.ok };
      return C;
    }
    dropOther(C, cur) {
      if (C.bufs.length < 2) { const b = this.dropBuf(C.w, C.h); if (!b.ok) { const gl = this.gl; gl.deleteFramebuffer(b.fb); gl.deleteTexture(b.t0); return null; } C.bufs.push(b); }
      return C.bufs[0] === cur ? C.bufs[1] : C.bufs[0];
    }
    dropFree() {
      const gl = this.gl; const F = this.sdf;
      this.dropBufFree(this.dcache, this.dbake);
      if (F && F.t) gl.deleteTexture(F.t);
      if (F && F.t2) gl.deleteTexture(F.t2);
      this.riseFree();
      this.dcache = null; this.sdf = null; this.dbake = null; this.dropSlot = null; this.glowDraw = null; this.glowWant = false; this.glowGone();
      for (const k of ['stNet', 'gNet']) { const N = this[k]; if (N) for (const t of [N.tp, N.tl, N.tb, N.tw]) if (t) gl.deleteTexture(t); this[k] = null; }
      if (this.gField && this.gField.t) gl.deleteTexture(this.gField.t); this.gField = null;
    }
    // (10 Dec 2026, Glinn: Drop and Rise together) Rise's own mask for its pass over Drop's, from Drop's: b's green open
    // but on a rise (a place with a height), b's blue its place. Made again when the map or the places' heights change;
    // null: no rise is there
    riseState(walls) {
      const pot = this.dropPot; const sl = this.dropSlot; const K = this.kept;
      if (!pot || !sl || !K) return null;
      const hs = []; for (let i = 0; i < 8; i++) hs.push(walls[i] && walls[i].h > 0 ? 1 : 0);
      const key = hs.join('');
      const R = this.riseSt || (this.riseSt = { dropPot: null, dropSlot: null, sdf: null, dcache: null, dbake: null, of: null, key: '', t: null });
      if (R.of === pot && R.key === key) return R.t ? R : null;
      const { W, H } = K; const N = W * H; const rp = new Uint8Array(N); const rs = new Uint8Array(N); const px = new Uint8Array(N * 4); let any = false;
      for (let i = 0; i < N; i++) {
        const on = hs[Math.min(7, Math.floor(sl[i] / 32 + 0.5))] === 1 && pot[i] < 128;
        rp[i] = on ? pot[i] : 255; rs[i] = on ? sl[i] : 0; if (on) any = true;
        px[i * 4 + 1] = rp[i]; px[i * 4 + 2] = rs[i]; px[i * 4 + 3] = 255;
      }
      const gl = this.gl; if (R.t) gl.deleteTexture(R.t);
      R.of = pot; R.key = key; R.t = null; R.dropPot = rp; R.dropSlot = any ? rs : null;
      if (!any) return null;
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + 2); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_2D, this.tex[2]);
      R.t = t;
      return R;
    }
    riseFree() {
      const R = this.riseSt; if (!R) return;
      const gl = this.gl; const F = R.sdf;
      if (gl) {
        this.dropBufFree(R.dcache, R.dbake);
        if (F && F.t) gl.deleteTexture(F.t);
        if (F && F.t2) gl.deleteTexture(F.t2);
        if (R.t) gl.deleteTexture(R.t);
      }
      this.riseSt = null; this.dropSub = null;
    }
    // (10 Dec 2026) how far each dot of the living map is from the nearest roof's rim (dots; below zero: inside a roof),
    // in the box of the cliffs' rims and mg dots round it: { x, y, w, h, d } (null: no cliff's rim). One pass: the
    // distance to the roofs' outermost dots, half a dot off for the rim between the dots
    fineCliff(pot, sl, W, H, cl, mg, rx, ry) {
      const t0 = performance.now(); const isC = (q) => cl[sl ? Math.min(7, Math.floor(sl[q] / 32 + 0.5)) : 0] === '1';
      const edge = new Uint8Array(W * H); let x0 = W; let y0 = H; let x1 = -1; let y1 = -1;
      for (let j = 0; j < H; j++) {
        const row = j * W;
        for (let i = 0; i < W; i++) {
          const q = row + i; if (pot[q] > 127) continue;
          if ((rx && ((i === 0 && pot[q + W - 1] > 127) || (i === W - 1 && pot[q - W + 1] > 127))) || (ry && ((j === 0 && pot[q + W * (H - 1)] > 127) || (j === H - 1 && pot[i] > 127))) || (i > 0 && pot[q - 1] > 127) || (i < W - 1 && pot[q + 1] > 127) || (j > 0 && pot[q - W] > 127) || (j < H - 1 && pot[q + W] > 127)) {
            edge[q] = 1;
            if (isC(q)) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j; }
          }
        }
      }
      if (x1 < 0) return null;
      x0 = Math.max(0, x0 - mg); y0 = Math.max(0, y0 - mg); x1 = Math.min(W - 1, x1 + mg); y1 = Math.min(H - 1, y1 + mg);
      const w = x1 - x0 + 1; const h = y1 - y0 + 1; const src = new Uint8Array(w * h);
      for (let j = 0; j < h; j++) { const a = (j + y0) * W + x0; src.set(edge.subarray(a, a + w), j * w); }
      const e = edt2(src, w, h, rx && w === W, ry && h === H).d; const d = new Float32Array(w * h);
      for (let j = 0; j < h; j++) { const a = (j + y0) * W + x0; for (let i = 0; i < w; i++) { const v = Math.sqrt(e[j * w + i]); d[j * w + i] = pot[a + i] > 127 ? v - 0.5 : -(v + 0.5); } }
      stats.ms.fineCliff = Math.round((performance.now() - t0) * 10) / 10; stats.fineCliff = [w, h];
      return { x: x0, y: y0, w, h, d };
    }
    // (9 Dec 2026) the roofs' distance field for Drop's walls (DBS), made again when the living map changes: k cells a
    // square (up to 8); in each, how far the nearest roof is (squares; below zero: how far inside one), how much room the
    // open place has round it (the largest distance within three squares: walls grow out only where there is room), the
    // nearest roof's number (each block of roofs its own buildings) and its place (b's blue: a drawn floor's walls)
    dropField(s, walls, repeat = [0, 0]) {
      const F = this.sdf;
      // (9 Dec 2026) which places' walls are cliffs: their distance is smoothed (below)
      const cl = (walls || []).slice(0, 8).map((w) => (w && w.face === 'cliff' ? 1 : w && w.face === 'slope' && w.h > 0 ? 2 : 0)).join(''); // (10 Dec 2026: 2, a rise's slope)
      const [rx, ry] = repeat; const wrap = rx + 2 * ry;
      if (F && F.of === this.dropPot && F.cl === cl && F.wrap === wrap) return F;
      if (F && F.t) this.gl.deleteTexture(F.t);
      if (F && F.t2) this.gl.deleteTexture(F.t2);
      this.sdf = null;
      const pot = this.dropPot; if (!pot || !this.kept || !s || !(s.Pm > 0)) return null;
      const t0 = performance.now();
      const { W, H } = this.kept; const sqx = W / s.Pm; const sqy = H / s.Pm;
      const k = Math.max(2, Math.min(8, s.Pm, Math.sqrt(6e5 / Math.max(1, sqx * sqy))));
      const w = Math.max(4, Math.round(sqx * k)); const h = Math.max(4, Math.round(sqy * k)); const N = w * h;
      const open = new Uint8Array(N); const roof = new Uint8Array(N); const slot = new Uint8Array(N); const sl = this.dropSlot;
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
          let o = 0; let sb = 0;
          for (let bb = 0; bb < 3; bb++) {
            const y = Math.min(H - 1, Math.floor(((j + (bb + 0.5) / 3) / h) * H));
            for (let aa = 0; aa < 3; aa++) { const q = y * W + Math.min(W - 1, Math.floor(((i + (aa + 0.5) / 3) / w) * W)); if (pot[q] > 127) o++; else if (sl && sl[q] > sb) sb = sl[q]; }
          }
          const c = j * w + i; open[c] = o >= 5 ? 1 : 0; roof[c] = 1 - open[c]; slot[c] = Math.min(7, Math.floor(sb / 32 + 0.5));
        }
      }
      // the blocks of roofs, each its number
      const lab = new Int32Array(N).fill(-1); const st = new Int32Array(N); let L = 0;
      for (let c0 = 0; c0 < N; c0++) {
        if (open[c0] || lab[c0] >= 0) continue;
        let sp = 0; st[sp++] = c0; lab[c0] = L;
        while (sp) {
          const c = st[--sp]; const x = c % w;
          // Connected walls share a material and lighting identity across a tile boundary.
          if (rx && (x === 0 || x === w - 1)) {
            const q = c + (x === 0 ? w - 1 : 1 - w);
            if (!open[q] && lab[q] < 0) { lab[q] = L; st[sp++] = q; }
          }
          if (ry && (c < w || c >= N - w)) {
            const q = c + (c < w ? N - w : w - N);
            if (!open[q] && lab[q] < 0) { lab[q] = L; st[sp++] = q; }
          }
          if (x > 0 && !open[c - 1] && lab[c - 1] < 0) { lab[c - 1] = L; st[sp++] = c - 1; }
          if (x < w - 1 && !open[c + 1] && lab[c + 1] < 0) { lab[c + 1] = L; st[sp++] = c + 1; }
          if (c >= w && !open[c - w] && lab[c - w] < 0) { lab[c - w] = L; st[sp++] = c - w; }
          if (c + w < N && !open[c + w] && lab[c + w] < 0) { lab[c + w] = L; st[sp++] = c + w; }
        }
        L++;
      }
      const out = edt2(roof, w, h, rx, ry); const inn = edt2(open, w, h, rx, ry);
      const sd = new Float32Array(N);
      for (let c = 0; c < N; c++) sd[c] = open[c] ? Math.sqrt(out.d[c]) - 0.5 : -(Math.sqrt(inn.d[c]) - 0.5);
      // (9 Dec 2026, Glinn: "the cliff edges are extremely grainy") the distance comes in steps of a cell, so along a
      // wall that wanders the way it faces jumps from cell to cell, and its light and picture with it. A cliff's is
      // smoothed (a 3 × 3 blur, twice: a straight wall stays where it is); a building keeps its sharp corners
      // (10 Dec 2026, Glinn: "add in some more harder edges along with the rounded ones") that blur rounds a corner
      // over a third of a square: the rim's steps and chamfers would be gone. Where the living map has dots to spare
      // (1.5 a cell and more: 3 on all but huge maps), a cliff's distance comes from those dots instead (fineCliff):
      // smooth along a wall without a blur, and a corner stays a corner
      const isCl = (c) => { const f = open[c] ? out.f[c] : c; return f >= 0 && f < N && !open[f] && cl[slot[f]] === '1'; };
      const fine = cl.includes('1') && W / w >= 1.5 ? this.fineCliff(pot, sl, W, H, cl, Math.ceil(2.5 * s.Pm), rx, ry) : null;
      if (fine) {
        const n = Math.min(4, Math.max(1, Math.round(W / w))); const kk = w / W; const far = 2 * k;
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
          const c = j * w + i; const a0 = Math.abs(sd[c]); if (a0 >= far || !isCl(c)) continue;
          // (the mean over the cell's own dots: a slanting wall's stairs, a dot high, are gone)
          let t = 0; let m = 0;
          for (let b = 0; b < n; b++) {
            const y = Math.floor(((j + (b + 0.5) / n) / h) * H) - fine.y; if (y < 0 || y >= fine.h) continue;
            for (let a = 0; a < n; a++) { const x = Math.floor(((i + (a + 0.5) / n) / w) * W) - fine.x; if (x < 0 || x >= fine.w) continue; t += fine.d[y * fine.w + x]; m++; }
          }
          if (m < n * n) continue;
          const u = Math.min(1, Math.max(0, (a0 - 1.5 * k) / (0.5 * k))); const mix = u * u * (3 - 2 * u); // (beyond two squares: as before)
          sd[c] = (t / m) * kk * (1 - mix) + sd[c] * mix;
        }
      } else if (cl.includes('1')) {
        let a = sd; const b = new Float32Array(N);
        for (let pass = 0; pass < 2; pass++) {
          const nx = new Float32Array(N);
          for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let t = 0; for (let di = -1; di <= 1; di++) t += a[j * w + (rx ? (i + di + w) % w : Math.min(w - 1, Math.max(0, i + di)))]; b[j * w + i] = t / 3; }
          for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let t = 0; for (let dj = -1; dj <= 1; dj++) t += b[(ry ? (j + dj + h) % h : Math.min(h - 1, Math.max(0, j + dj))) * w + i]; nx[j * w + i] = t / 3; }
          a = nx;
        }
        for (let c = 0; c < N; c++) if (isCl(c) && Math.abs(sd[c]) < 6) sd[c] = a[c];
      }
      const room = maxFilter(sd.map((v) => Math.max(0, v)), w, h, Math.max(1, Math.round(3 * k)), rx, ry);
      const data = new Float32Array(N * 4);
      for (let c = 0; c < N; c++) {
        const f = open[c] ? out.f[c] : c; const ok = f >= 0 && f < N && !open[f];
        data[c * 4] = Math.max(-60, Math.min(60, sd[c] / k)); data[c * 4 + 1] = Math.min(60, room[c] / k);
        data[c * 4 + 2] = ok ? lab[f] % 2048 : 0; data[c * 4 + 3] = ok ? slot[f] : 0;
      }
      const gl = this.gl; const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + 8); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.FLOAT, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, rx ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, ry ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      // (10 Dec 2026) Rise: squares to the nearest rise whose Edge is Slope, and its place: its bank lies all round it, also
      // where another rise is nearer (unit 13, in the drawing of the full look)
      let t2 = null;
      if (cl.includes('2')) {
        const sr = new Uint8Array(N); for (let c = 0; c < N; c++) sr[c] = !open[c] && cl[slot[c]] === '2' ? 1 : 0;
        const so = edt2(sr, w, h, rx, ry); const d2 = new Float32Array(N * 4);
        for (let c = 0; c < N; c++) { const f = so.f[c]; const ok = f >= 0 && f < N && sr[f]; d2[c * 4] = ok ? (sr[c] ? -0.5 : Math.sqrt(so.d[c]) - 0.5) / k : 60; d2[c * 4 + 1] = ok ? slot[f] : 0; }
        t2 = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + 13); gl.bindTexture(gl.TEXTURE_2D, t2);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.FLOAT, d2);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, rx ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, ry ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      }
      this.sdfN = (this.sdfN || 0) + 1;
      this.sdf = { wrap, of: pot, cl, t, t2, w, h, k, n: this.sdfN, ms: Math.round(performance.now() - t0), blocks: L };
      return this.sdf;
    }
    // (10 Dec 2026, Glinn: "The top Textures are blurry") a drawn map's sharp tiles under the rises, on unit 16: a layer
    // each, L dots a side (the tile's own, or halved while the screen shows fewer: scene-view sharpFor), with smaller
    // copies of itself for a view from afar. sh: { key, L, ts (squares a tile), ox, oy (the grid's origin, squares),
    // tiles: [{ c, r, h, img }] } or null. A tile's picture is unpacked off the page's own time (createImageBitmap),
    // then sent, three a frame at most; it is used once its smaller copies are made. One that is not wanted any more
    // leaves its layer to the next. When the layers have to be made anew (other dots a side after a zoom, more tiles
    // than there is room for), the old ones stay on the tops until the new ones have their tiles (prev), four seconds
    // at most: nothing turns soft for a moment. And when no tiles are handed in for a while (the TV zoomed: the tiles are
    // drawn anew with other dots, which takes seconds), the ones that were there stay for 20 seconds. sh.n: how many
    // tiles are wanted once all have come (room is made for those at once, not as they come). Gives what the shader
    // needs (SHARP), or null: the picture as before.
    // another map: none of the tiles that were there are its own
    sharpDrop() { const S = this.sharp; if (!S || this.gl.isContextLost()) { this.sharp = null; this.shU = null; return; } for (const X of [S.prev, S]) if (X) { this.gl.deleteTexture(X.t); for (const x of X.todo) x.bmp.close(); X.todo = []; X.gone = true; } this.sharp = null; this.shU = null; stats.sharp = null; }
    sharpOf(sh) {
      const gl = this.gl; let S = this.sharp;
      const bind = (t) => { gl.activeTexture(gl.TEXTURE0 + 16); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); };
      const free = (X) => { if (!X) return; gl.deleteTexture(X.t); for (const x of X.todo) x.bmp.close(); X.todo = []; X.gone = true; };
      const none = () => { // (a program that reads the layers needs some there: one empty dot)
        if (!this.shNone) { this.shNone = gl.createTexture(); bind(this.shNone); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, 1, 1, 1); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST); } else bind(this.shNone);
        return null;
      };
      const want = sh && sh.tiles && sh.L > 0 && !stats.sharpOff && typeof createImageBitmap === 'function' ? sh.tiles.slice(0, 64) : []; // (stats.sharpOff: the look before, to compare)
      if (!want.length) {
        const use = S && !stats.sharpOff ? S.prev || S : null;
        if (use && use.u && performance.now() - S.seen < 20000) { bind(use.t); stats.sharp = { ...(stats.sharp || {}), kept: true }; return use.u; } // (none for now: what was there stays a while)
        if (S) { free(S.prev); free(S); this.sharp = null; }
        stats.sharp = null; return none();
      }
      const fmt = `${sh.L}|${sh.ts}|${sh.ox}|${sh.oy}`; let prev = null;
      const room = Math.min(64, Math.max(want.length, sh.n || 0));
      if (S && (S.fmt !== fmt || S.cap < room)) { // (made anew; what it shows stays meanwhile)
        if (S.u && !S.prev) { prev = S; for (const x of S.todo) x.bmp.close(); S.todo = []; } else { prev = S.prev; S.prev = null; free(S); }
        S = this.sharp = null;
      }
      if (!S) {
        const cap = Math.min(64, room + Math.max(2, Math.ceil(room / 4))); const L = sh.L;
        const t = gl.createTexture(); bind(t);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1 + Math.floor(Math.log2(L)), gl.RGBA8, L, L, cap);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        S = this.sharp = { fmt, t, L, cap, ts: sh.ts, ox: sh.ox, oy: sh.oy, at: new Map(), free: Array.from({ length: cap }, (_, i) => cap - 1 - i), todo: [], sent: [], made: 0, u: null, prev, born: performance.now(), seen: 0, gone: false };
        stats.sharpMade = (stats.sharpMade || 0) + 1;
      } else bind(S.t);
      S.seen = performance.now(); const keys = new Set();
      for (const tl of want) {
        const key = `${tl.c},${tl.r}`; keys.add(key);
        let e = S.at.get(key);
        if (e && (e.h === tl.h || e.next === tl.h || (e.failAt && performance.now() - e.failAt < 3000))) continue; // (there, or coming, or it could not be unpacked a moment ago)
        if (!e) { if (!S.free.length) continue; e = { c: tl.c, r: tl.r, layer: S.free.pop(), h: null, next: null }; S.at.set(key, e); }
        const h = tl.h; e.next = h; const S0 = S; const e0 = e;
        createImageBitmap(tl.img, { premultiplyAlpha: 'none', resizeWidth: S.L, resizeHeight: S.L, resizeQuality: 'high' })
          .then((bmp) => { if (this.dead || S0.gone || this.sharp !== S0 || S0.at.get(key) !== e0 || e0.next !== h) { bmp.close(); return; } S0.todo.push({ e: e0, h, bmp }); this.onChange(); })
          .catch(() => { if (e0.next === h) { e0.next = null; e0.failAt = performance.now(); } });
      }
      for (const [key, e] of S.at) if (!keys.has(key)) { S.at.delete(key); S.free.push(e.layer); S.todo = S.todo.filter((x) => { if (x.e !== e) return true; x.bmp.close(); return false; }); S.sent = S.sent.filter((x) => x.e !== e); }
      // what has come: to the card; then the smaller copies of all, and those tiles count
      if (S.todo.length) {
        const t0 = performance.now(); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        for (const x of S.todo.splice(0, 3)) { gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, x.e.layer, S.L, S.L, 1, gl.RGBA, gl.UNSIGNED_BYTE, x.bmp); x.bmp.close(); S.sent.push(x); } // (a tile drawn anew keeps showing: its smaller copies are the old ones for a frame or two)
        if (!S.todo.length) { gl.generateMipmap(gl.TEXTURE_2D_ARRAY); for (const x of S.sent) if (x.e.next === x.h) { x.e.h = x.h; x.e.next = null; } S.made += S.sent.length; S.sent = []; }
        stats.ms.sharp = Math.round(performance.now() - t0);
        if (S.todo.length) this.onChange(); // (more to send: with the next frame)
      }
      const ok = [...S.at.values()].filter((e) => e.h !== null);
      if (ok.length) {
        const c0 = Math.min(...ok.map((e) => e.c)); const r0 = Math.min(...ok.map((e) => e.r)); const Lr = new Int32Array(64).fill(-1);
        for (const e of ok) { const i = e.c - c0; const j = e.r - r0; if (i < 8 && j < 8) Lr[i + j * 8] = e.layer; }
        S.u = { n: ok.length, T: [S.ox / S.ts, S.oy / S.ts, S.ts], O: [c0, r0], L: Lr };
      } else S.u = null;
      if (S.prev && (ok.length >= [...S.at.keys()].length || performance.now() - S.born > 4000)) { free(S.prev); S.prev = null; }
      const mbOf = (X) => (X ? (X.cap * X.L * X.L * 4 * 4) / 3 / 1e6 : 0);
      stats.sharp = { n: ok.length, want: want.length, L: S.L, cap: S.cap, made: S.made, old: !!S.prev, mb: Math.round(mbOf(S) + mbOf(S.prev)) };
      const use = S.prev || S; if (use !== S) bind(use.t);
      return use.u;
    }
    // (9 Dec 2026, Glinn: "use tile textures (floors) as walls/edges too") the walls' pictures: one layer for each place
    // (0: the Drop card's), 1024 dots a side, the tile squeezed to it (it repeats as the tile does); a wall's run (four
    // squares by half a square) laid in courses, each moved by half a run. Made again when the places or a picture change.
    // walls: [{ url, squares, face, liquid, kit, gain }]
    wallsOf(walls) {
      const gl = this.gl; const want = walls.slice(0, 8);
      const Wd = this.walls || (this.walls = { key: null, t: null, have: [], pics: new Map() });
      for (const w of want) {
        if (!w || !w.url || Wd.pics.has(w.url)) continue;
        Wd.pics.set(w.url, null); const img = new Image();
        img.onload = () => { if (this.walls !== Wd || this.dead) return; Wd.pics.set(w.url, img); Wd.key = null; this.onChange(); };
        img.onerror = () => { if (this.walls === Wd) Wd.pics.set(w.url, false); };
        img.src = w.url;
      }
      const key = JSON.stringify(want.map((w) => (w && w.url ? [w.url, !!w.kit, w.gain || 1, !!Wd.pics.get(w.url)] : null)));
      if (Wd.key !== key || !Wd.t) {
        Wd.key = key;
        if (Wd.t) gl.deleteTexture(Wd.t);
        const n = Math.max(1, want.length); const N = 1024;
        const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + 7); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1 + Math.floor(Math.log2(N)), gl.RGBA8, N, N, n);
        const cv = document.createElement('canvas'); cv.width = cv.height = N; const cg = cv.getContext('2d');
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        Wd.have = want.map((w, i) => {
          const img = w && w.url ? Wd.pics.get(w.url) : null; if (!img) return false;
          cg.globalCompositeOperation = 'source-over'; cg.fillStyle = '#000'; cg.fillRect(0, 0, N, N); cg.imageSmoothingQuality = 'high';
          if (w.kit) {
            const ch = N / 8;
            for (let r = 0; r < 8; r++) { const o = (r % 2) * (N / 2); cg.drawImage(img, -o, r * ch, N, ch); cg.drawImage(img, N - o, r * ch, N, ch); }
            if (w.gain > 0 && w.gain < 1) { cg.fillStyle = `rgba(0,0,0,${(1 - w.gain).toFixed(3)})`; cg.fillRect(0, 0, N, N); }
          } else cg.drawImage(img, 0, 0, N, N);
          gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, N, N, 1, gl.RGBA, gl.UNSIGNED_BYTE, cv);
          return true;
        });
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        const an = gl.getExtension('EXT_texture_filter_anisotropic'); // (9 Dec 2026: walls seen at a slant, sharp but not glittering)
        if (an) gl.texParameterf(gl.TEXTURE_2D_ARRAY, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
        gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
        cv.width = cv.height = 0;
        Wd.t = t;
      }
      gl.activeTexture(gl.TEXTURE0 + 7); gl.bindTexture(gl.TEXTURE_2D_ARRAY, Wd.t);
      const rise = walls.some((w) => w && w.h > 0); // (10 Dec 2026: Rise: each place's height, squares; a Slope only there, else a cliff)
      // (11 Dec 2026) a place whose walls are a Building's, made of a set of fronts: style 3 once its pictures are there
      const fset = want.find((w) => w && w.fronts && w.face === 'building'); const F = this.frontsOf(fset ? fset.fronts : null);
      const FACE = { building: 0, wall: 1, cliff: 2, plain: 3, slope: rise ? 4 : 2 }; const STYLE = { city: 0, cyber: 1, old: 2, fronts: F.ok ? 3 : 1 }; const u = new Float32Array(32); const u2 = new Float32Array(32);
      for (let i = 0; i < 8; i++) { const w = want[i]; u.set([w && w.squares > 0 ? w.squares : 4, w && w.face in FACE ? FACE[w.face] : 0, w ? w.liquid || 0 : 0, Wd.have[i] ? 1 : 0], i * 4); u2[i * 4] = w && w.style in STYLE ? STYLE[w.style] : 0; u2[i * 4 + 1] = w && w.h > 0 ? w.h : 0; if (w && w.org) { u2[i * 4 + 2] = w.org[0]; u2[i * 4 + 3] = w.org[1]; } }
      return { u, u2, n: Math.max(1, want.length), pics: Wd.have.filter(Boolean).length, key: `${Wd.key}|${Array.from(u).join(',')}|${F.key}`, fronts: F };
    }
    // (11 Dec 2026, Glinn: "Wall fronts for the buildings … more futuristic and diverse buildings") a set of fronts,
    // pictures of a building's whole front: a layer for each on unit 14, 1024 dots a side, and in its fourth value what
    // of it glows at night (the front's glow picture; none: nothing glows). Each building takes one of them (the walls'
    // program, style 3). Not ready until all of them have come: the walls are drawn again then.
    // fr: [{ url, glow, squares, cells: [across, down], off: [x, y], dark }]; nothing: a layer of nothing, so that the
    // unit is never empty
    frontsOf(fr) {
      const gl = this.gl; const list = (fr || []).slice(0, 6);
      const Fd = this.fronts || (this.fronts = { key: null, t: null, ok: false, pics: new Map() });
      const urls = list.flatMap((f) => [f.url, f.glow]).filter(Boolean);
      for (const url of urls) {
        if (Fd.pics.has(url)) continue;
        Fd.pics.set(url, null); const img = new Image();
        img.onload = () => { if (this.fronts !== Fd || this.dead) return; Fd.pics.set(url, img); this.onChange(); };
        img.onerror = () => { if (this.fronts === Fd && !this.dead) { Fd.pics.set(url, false); this.onChange(); } };
        img.src = url;
      }
      const ready = list.length > 0 && list.every((f) => Fd.pics.get(f.url) && (!f.glow || Fd.pics.get(f.glow) != null));
      const key = ready ? urls.join('|') : '';
      if (Fd.key !== key || !Fd.t) {
        Fd.key = key; Fd.ok = ready;
        if (Fd.t) gl.deleteTexture(Fd.t);
        const N = ready ? 1024 : 1;
        const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + 14); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1 + Math.floor(Math.log2(N)), gl.RGBA8, N, N, ready ? list.length : 1);
        if (ready) {
          const cv = document.createElement('canvas'); cv.width = cv.height = N; const cg = cv.getContext('2d', { willReadFrequently: true }); cg.imageSmoothingQuality = 'high';
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
          list.forEach((f, i) => {
            const gp = f.glow ? Fd.pics.get(f.glow) : null; let ga = null;
            if (gp) { cg.drawImage(gp, 0, 0, N, N); ga = cg.getImageData(0, 0, N, N).data; }
            cg.drawImage(Fd.pics.get(f.url), 0, 0, N, N); const d = cg.getImageData(0, 0, N, N).data;
            for (let p = 0; p < d.length; p += 4) d[p + 3] = ga ? ga[p] : 0;
            gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, N, N, 1, gl.RGBA, gl.UNSIGNED_BYTE, d);
          });
          cv.width = cv.height = 0;
        }
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        const an = gl.getExtension('EXT_texture_filter_anisotropic');
        if (an) gl.texParameterf(gl.TEXTURE_2D_ARRAY, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
        gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
        Fd.t = t;
      }
      gl.activeTexture(gl.TEXTURE0 + 14); gl.bindTexture(gl.TEXTURE_2D_ARRAY, Fd.t);
      const u = new Float32Array(24); const u2 = new Float32Array(24);
      if (Fd.ok) list.forEach((f, i) => { const c = f.cells || [4, 4]; const o = f.off || [0, 0]; u.set([f.squares > 0 ? f.squares : 6, c[0] || 4, c[1] || 4, f.dark || 0], i * 4); u2.set([o[0] || 0, o[1] || 0, 0, 0], i * 4); });
      return { ok: Fd.ok, n: Fd.ok ? list.length : 1, u, u2, key: Fd.key };
    }
    // (9 Dec 2026) the map's Ground as a texture that repeats (null until its picture has loaded; then it draws again)
    groundOf(gd) {
      const url = gd && gd.url && gd.w > 0 ? gd.url : null;
      const G = this.ground;
      if (G && G.url === url) { if (!G.t && G.img) this.groundUp(G); return G.t ? G : null; }
      if (G && G.t && this.gl) this.gl.deleteTexture(G.t);
      this.ground = url ? { url, img: null, t: null, w: 1, h: 1 } : null;
      if (!url) return null;
      const me = this.ground; const img = new Image();
      img.onload = () => {
        if (this.ground !== me || this.dead) return;
        me.img = img; this.onChange(); // (sent to the card by the next frame that wants it: groundUp)
      };
      img.src = url;
      return null;
    }
    // its picture to the graphics card, on unit 6: when it has loaded, and again after it was let go (letUnused)
    groundUp(G) {
      const gl = this.gl; const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + 6); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, G.img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      G.t = t; G.w = G.img.naturalWidth || 1; G.h = G.img.naturalHeight || 1;
    }
    clear() {
      if (!this.drawn || !this.ok || this.gl.isContextLost()) return;
      this.gl.viewport(0, 0, this.el.width, this.el.height); this.gl.clearColor(0, 0, 0, 0); this.gl.clear(this.gl.COLOR_BUFFER_BIT);
      this.drawn = false;
    }
    // (6 Dec 2026) the wet floor as a picture over the map picture's place (src x, y, w, h): opaque where its water
    // stands at this Amount, for scene-view's mirror of the lights (Neon.wet). Made again when the Amount changes
    wetMask(set) {
      const s = this.src; if (!s || !this.wetPot || !this.kept) return null;
      const A = wetLift(set || {}); const { W, H } = this.kept;
      if (this.wetMem && this.wetMem.A === A && this.wetMem.W === W) return this.wetMem;
      const c = this.wetMem && this.wetMem.W === W && this.wetMem.H === H ? this.wetMem.c : document.createElement('canvas'); c.width = W; c.height = H;
      const g = c.getContext('2d'); const img = g.createImageData(W, H); const p = this.wetPot; let n = 0;
      for (let i = 0; i < p.length; i++) { if (!p[i]) continue; const t = Math.min(1, Math.max(0, ((p[i] / 255) * 1.2 - 0.6 + A + 0.012) / 0.057)); if (t <= 0) continue; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255; img.data[i * 4 + 3] = Math.round(t * t * (3 - 2 * t) * 255); n++; }
      g.putImageData(img, 0, 0);
      this.wetMem = { A, W, H, c, n };
      return this.wetMem;
    }
    // (7 Dec 2026, a wet street at night) for the lights' mirror drawn with grain or a damp film (scene-view
    // drawWetFloor): the standing water with the softer edge the shader gives it under a film (water), and the damp film
    // round it inside what was painted (film: near half of it stays over the water, so the two run into each other)
    wetMasks(set) {
      const s = this.src; if (!s || !this.wetPot || !this.kept) return null;
      const A = wetLift(set || {}); const fv = Number(set && set.wet && set.wet.film); const F = Number.isFinite(fv) ? Math.min(1, Math.max(0, fv)) : 0; const { W, H } = this.kept;
      const m = this.wetMem2;
      if (m && m.A === A && m.F === F && m.W === W && m.H === H) return m;
      const mk = (old) => { const c = old || document.createElement('canvas'); c.width = W; c.height = H; return c; };
      const cw = mk(m && m.W === W && m.H === H ? m.water : null); const cf = mk(m && m.W === W && m.H === H ? m.film : null);
      const iw = new ImageData(W, H); const iff = new ImageData(W, H); const p = this.wetPot; let n = 0;
      const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
      const a0 = -0.012 - 0.04 * F; const a1 = 0.045 + 0.11 * F;
      for (let i = 0; i < p.length; i++) {
        if (!p[i]) continue;
        const d = (p[i] / 255) * 1.2 - 0.6 + A; const al = ss(a0, a1, d); const fl = F * (1 - 0.55 * al) * ss(-0.62, -0.08, d);
        if (al > 0) { iw.data[i * 4] = iw.data[i * 4 + 1] = iw.data[i * 4 + 2] = 255; iw.data[i * 4 + 3] = Math.round(al * 255); }
        if (fl > 0) { iff.data[i * 4] = iff.data[i * 4 + 1] = iff.data[i * 4 + 2] = 255; iff.data[i * 4 + 3] = Math.round(fl * 255); }
        if (al > 0.01 || fl > 0.01) n++;
      }
      cw.getContext('2d').putImageData(iw, 0, 0); cf.getContext('2d').putImageData(iff, 0, 0);
      this.wetMem2 = { A, F, W, H, water: cw, film: cf, n };
      return this.wetMem2;
    }
    // the colour at a canvas dot, right after frame() (the self-test)
    read(x, y) { const px = new Uint8Array(4); try { this.gl.readPixels(Math.round(x), Math.round(this.el.height - 1 - y), 1, 1, this.gl.RGBA, this.gl.UNSIGNED_BYTE, px); } catch { return null; } return [...px]; }
    destroy() {
      if (this.dead) return;
      this.dead = true;
      clearTimeout(this.goneT); clearTimeout(this.fenceT); clearTimeout(this.goT);
      if (this.mbuild) clearTimeout(this.mbuild.poll);
      this.el.removeEventListener('webglcontextlost', this.onLost);
      this.el.removeEventListener('webglcontextrestored', this.back);
      const Bd = this.dbuild; const cliffs = Bd && !Bd.failed && !this.bkp ? [Bd.b.p, Bd.c.p] : []; // (still being built)
      if (Bd) clearTimeout(Bd.poll); clearTimeout(this.warmT);
      releaseLayer(this.gl, (this.mbuild && this.mbuild.ext) || (cliffs.length ? Bd.ext : null), [...(this.mbuild ? [this.pp.p, this.bp.p, this.dp.p] : []), ...cliffs]);
    }
  }
  // null where it cannot be drawn (the map then shows as it is)
  function layer(el, onChange, onGone) { if (!supported()) return null; try { return new Layer(el, onChange, onGone); } catch (err) { console.error(err); return null; } }
  // (24 Dec 2026) the engine's programs are built once ahead, on a canvas nobody sees: the graphics card needs about five
  // seconds for them, once in every run of the app, and the first Water, lava or Rise of an evening came that late. After it
  // both windows get them at once. Built in the graphics process's own time: no picture comes late (measured)
  let warmed = false;
  function warm() {
    if (warmed || !supported()) return; warmed = true;
    const L = layer(document.createElement('canvas'), () => {}, () => {}); if (!L) return;
    const t0 = performance.now(); clearTimeout(L.warmT);
    const look = () => { if (!L.dead && !L.lost && L.mbuild && performance.now() - t0 < 60000 && !L.mainProgs() && L.ok) { setTimeout(look, 200); return; } stats.warmMs = Math.round(performance.now() - t0); L.destroy(); };
    look();
  }
  return { supported, layer, warm, paint, stats, NOISE, CLOCK_MAX, wetLift, wetDrops, wetStats, makeGlow }; // (NOISE, CLOCK_MAX, wetStats, makeGlow: for the self-test)
})();
