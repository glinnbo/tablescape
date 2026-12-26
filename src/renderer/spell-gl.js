/*
 * Second Builder (second-spell-looks): spell areas drawn by the graphics card.
 *
 * Each damage type (FXDATA.SKINS) has its own look in a fragment shader: flames that roll and lick out of the
 * area, frost that grows in crystals, branching bolts, a pressure wave with dust, a bubbling pool, rolling gas
 * with light and shadow, a miasma with wisps, beams of light, a shimmering field, a psychic swirl, thick fog,
 * vines and thorns, inky darkness, an arcane nebula, water with caustics and foam, broken ground and dust, a
 * swarm of insects. FX.spell (fx.js) draws a spell's area with it when it can, at the spell layer's own pixels,
 * and keeps drawing the outline, the squares and the selection itself. No graphics card: the old drawing.
 *
 * Two passes for every spell, both onto the 2D spell layer:
 *   body   what lies on the map and hides it (smoke, frost, water, vines), drawn normally
 *   light  what glows (flames, bolts, beams, sparks), added on top ('lighter'), so it lights the map under it
 * The skin's three colours come in as uniforms, so a colour the GM picks for a spell works here too.
 */
'use strict';
const SpellGL = (() => {
  const SKIN_IDS = { fire: 0, cold: 1, lightning: 2, thunder: 3, acid: 4, poison: 5, necrotic: 6, radiant: 7, force: 8, psychic: 9, cloud: 10, nature: 11, darkness: 12, arcane: 13, water: 14, earth: 15, swarm: 16,
    flamer: 17, burnground: 18, incendiary: 19, charge: 20, teargas: 21, poisongas: 21, acidspill: 22, sonicblast: 23 }; // (7 Dec 2026: the fields of Cyberpunk RED's areas, drawn for grenades.js)

  const VS = `#version 300 es
layout(location = 0) in vec2 aPos;
uniform vec4 uBox; // x, y, w, h in map units
out vec2 vP;
void main() { vP = uBox.xy + aPos * uBox.zw; gl_Position = vec4(aPos.x * 2.0 - 1.0, 1.0 - aPos.y * 2.0, 0.0, 1.0); }`;

  const FS = `#version 300 es
precision highp float;
in vec2 vP; out vec4 o;
uniform int uSkin, uKind, uN, uPass, uBurst, uShape, uQuarter; // uShape: 0 round, 1 cone, 2 line, 3 cube; uQuarter: the cone is a quarter circle (PF2)
uniform vec3 uCirc; uniform vec2 uPoly[4];
uniform vec2 uO, uDir;      // the point of origin; the way it points (cone, line, cube)
uniform float uCell;        // map units a 5 ft square
uniform float uT, uAge, uLevel, uA, uLen; // seconds (running), seconds since cast, how strong now, alpha, length (squares)
uniform vec3 uC, uL, uD;    // the skin's colours: main, light, dark
uniform vec2 uSeed;
uniform vec3 uEye;          // (review 14 Dec 2026, point 14) the eye over the TV's middle, in squares: x, y, its height; 0 high: none (a tile)
const float TAU = 6.2831853;

// ---------- noise ----------
// (bug hunt FX3, 30 Nov 2026) The looks slide their noise along with the time (up to four hours of it), and this
// hash multiplied those coordinates by 123 and 456: after about an hour a 32-bit number had no digits left behind the
// point, and the fine noise turned into streaks and blocks (Earth stopped shaking, Lightning stopped flickering).
// This one multiplies by a tenth: it has its digits for the whole four hours.
float h1(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 h2(vec2 p) { float n = h1(p); return vec2(n, h1(p + n + 19.19)); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.7; a *= 0.5; } return s / 0.96875; }
float fbm3(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 3; i++) { s += a * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.1; a *= 0.5; } return s / 0.875; }
float ridge(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * (1.0 - abs(vn(p) * 2.0 - 1.0)); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 5.3; a *= 0.5; } return s / 0.9375; }
// cells: x nearest, y second nearest, zw the nearest cell's id
vec4 vor(vec2 p, float jit) {
  vec2 i = floor(p), f = fract(p); float d1 = 9.0, d2 = 9.0; vec2 id = vec2(0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y); vec2 c = g + 0.5 + (h2(i + g) - 0.5) * jit; float d = length(c - f);
    if (d < d1) { d2 = d1; d1 = d; id = i + g; } else if (d < d2) d2 = d;
  }
  return vec4(d1, d2, id);
}
float sat(float x) { return clamp(x, 0.0, 1.0); }
vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }

// ---------- the area ----------
float sdPoly(vec2 p) {
  float d = 1e9; float s = 1.0;
  for (int i = 0; i < 4; i++) {
    if (i >= uN) break;
    int j = i == 0 ? uN - 1 : i - 1;
    vec2 a = uPoly[i], b = uPoly[j];
    vec2 e = b - a, w = p - a;
    vec2 q = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    d = min(d, dot(q, q));
    bvec3 c = bvec3(p.y >= a.y, p.y < b.y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s = -s;
  }
  return s * sqrt(d);
}
// 5 Dec 2026: a quarter circle from the caster (the PF2 cone): the signed distance to a pie slice of 90° along uDir
float sdQuarter(vec2 p) {
  vec2 q = p - uO; q = vec2(q.x * uDir.x + q.y * uDir.y, -q.x * uDir.y + q.y * uDir.x); // along, across
  q = vec2(abs(q.y), q.x); // the slice's axis along +y, mirrored
  float r = uLen * uCell; vec2 c = vec2(0.70710678, 0.70710678); // half-angle 45°
  float l = length(q) - r;
  float m = length(q - c * clamp(dot(q, c), 0.0, r));
  return max(l, m * sign(c.y * q.x - c.x * q.y));
}
float sdArea(vec2 p) { return uKind == 0 ? length(p - uCirc.xy) - uCirc.z : uQuarter == 1 ? sdQuarter(p) : sdPoly(p); }

// ---------- shared pieces ----------
vec3 ramp3(float x, vec3 a, vec3 b, vec3 c) { return x < 0.5 ? mix(a, b, x * 2.0) : mix(b, c, x * 2.0 - 1.0); }
// rolling gas: density 0..1 and how it is lit (light from the top left)
vec2 gas(vec2 p, vec2 flow, float t, float scale) {
  vec2 q = p * scale + uSeed;
  vec2 w = vec2(fbm3(q * 0.7 + flow * t * 0.6), fbm3(q * 0.7 + vec2(4.1, 2.7) - flow.yx * t * 0.5));
  vec2 r = q + 1.6 * w + flow * t;
  float n = fbm(r);
  float n2 = fbm(r + vec2(0.18, 0.18));
  return vec2(n, sat(0.5 + (n - n2) * 4.0));
}
// sparks: points in cells that twinkle; returns brightness
float sparkle(vec2 p, float scale, float t, float speed, float sharp) {
  vec2 q = p * scale; vec2 i = floor(q), f = fract(q);
  vec2 r = h2(i + uSeed * 3.0);
  vec2 c = 0.2 + 0.6 * r;
  float tw = pow(sat(sin(t * speed * (0.6 + r.x) + r.y * TAU)), sharp);
  float d = length(f - c);
  return tw * smoothstep(0.12, 0.0, d) + tw * 0.35 * smoothstep(0.32, 0.0, d);
}
// insects / embers: points that wander round their cell
float specks(vec2 p, float scale, float t, float wander, float size, out float glint) {
  vec2 q = p * scale; vec2 i = floor(q); float best = 0.0; glint = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = i + vec2(x, y); vec2 r = h2(g + uSeed);
    vec2 c = g + 0.5 + wander * vec2(sin(t * (2.0 + 3.0 * r.x) + r.y * 9.0) + 0.5 * sin(t * 7.3 * r.y + r.x * 4.0), cos(t * (1.7 + 3.0 * r.y) + r.x * 7.0) + 0.5 * cos(t * 6.1 * r.x));
    vec2 d = q - c;
    float a = t * 9.0 * (r.x - 0.5) + r.y * 6.0; d = rot(d, a);
    float e = length(d * vec2(1.0, 1.8));
    float v = smoothstep(size, size * 0.3, e);
    best = max(best, v);
    glint = max(glint, v * pow(sat(sin(t * 31.0 * (0.7 + r.x) + r.y * 20.0)), 8.0));
  }
  return best;
}

// light on a height field h (in squares of height), from the top left: screen derivatives turned into map slopes
float shade(float h, vec2 p, float k) {
  vec2 dp = vec2(dFdx(p.x), dFdy(p.y));
  vec2 g = vec2(dFdx(h) / (abs(dp.x) > 1e-6 ? dp.x : 1e-6), dFdy(h) / (abs(dp.y) > 1e-6 ? dp.y : 1e-6));
  vec3 n = normalize(vec3(-g * k, 1.0));
  return dot(n, normalize(vec3(-0.6, -0.7, 0.9)));
}
float glossOf(float h, vec2 p, float k, float sharp) {
  vec2 dp = vec2(dFdx(p.x), dFdy(p.y));
  vec2 g = vec2(dFdx(h) / (abs(dp.x) > 1e-6 ? dp.x : 1e-6), dFdy(h) / (abs(dp.y) > 1e-6 ? dp.y : 1e-6));
  vec3 n = normalize(vec3(-g * k, 1.0));
  vec3 hv = normalize(normalize(vec3(-0.6, -0.7, 0.9)) + vec3(0.0, 0.0, 1.0));
  return pow(sat(dot(n, hv)), sharp);
}
// a flow map: the same pattern carried along v (squares a cycle) without ever tearing; f(q) is sampled twice
#define FLOW2(F, P, V, T, RATE) (mix(F((P) - (V) * fract((T) * (RATE))), F((P) - (V) * fract((T) * (RATE) + 0.5) + 3.7), abs(1.0 - 2.0 * fract((T) * (RATE)))))

struct Look { vec4 body; vec3 light; };

// The coordinates every look gets:
//   p    map position in squares (moves with the map, so the pattern stays put)
//   r    distance from the point of origin, squares;  rc: from the middle (round areas), squares
//   al   along the way it points (cones, lines, cubes), squares from the origin; ac: across it
//   ed   how far inside the edge, squares (0 at the edge)
//   R    the area's size in squares (radius, or length)

float flameN(vec2 q) {
  float t = uT;
  vec2 w = vec2(fbm3(q * 0.9 + vec2(0.0, t * 0.35)), fbm3(q * 0.9 + vec2(5.2, 1.3) - vec2(t * 0.3, 0.0)));
  float n = fbm(q * 2.0 + 2.8 * w + vec2(t * 0.25, -t * 0.4));
  float n2 = fbm(q * 4.4 + 3.4 * w - vec2(-t * 0.6, t * 0.9) + 9.0);
  float tongues = pow(ridge(q * 1.5 + 2.0 * w + vec2(0.0, t * 0.3)), 2.0);
  return n * 0.62 + n2 * 0.3 + tongues * 0.4 - 0.16;
}
Look fire(vec2 p, float r, float al, float ed, float R, float t, float age) {
  Look L;
  vec2 c = uShape == 0 ? uCirc.xy / uCell : uO / uCell;
  vec2 v = uShape == 0 ? (p - c) * 0.45 : uDir * max(1.5, R * 0.35); // flames pour outwards / away from the caster
  vec2 q = p * 1.1 + uSeed;
  float heat = FLOW2(flameN, q, v * 1.1, t, 0.32);
  float core = uShape == 0 ? 1.0 - sat(r / max(R, 0.5)) : 1.0 - sat(abs(al / max(R, 0.5) - 0.4) * 1.3);
  heat += 0.16 * core - 0.04 + (uShape == 1 ? 0.08 : 0.0);
  heat *= 0.55 + 0.45 * sat(ed / max(0.25, R * 0.12)); // (the edge fades over a share of the area, so a small cone burns too)
  // the cast: a wall of flame runs out from the caster, bright, then settles
  float front = R * 1.15 * sat(age / 0.45);
  float d0 = uShape == 0 ? r : al;
  float arrived = smoothstep(front + 0.6, front - 0.4, d0);
  float flash = exp(-age * 2.6) * smoothstep(1.4, 0.0, abs(d0 - front)) * 1.3 + exp(-age * 3.5) * 0.5;
  heat = heat * arrived + flash * 0.45 * arrived;
  heat *= 0.45 + 0.55 * uLevel;
  vec3 col = mix(uD * 0.3, uD, smoothstep(0.3, 0.44, heat));
  col = mix(col, uC, smoothstep(0.44, 0.6, heat));
  col = mix(col, uL, smoothstep(0.6, 0.76, heat));
  col = mix(col, vec3(1.0, 0.98, 0.92), smoothstep(0.8, 0.98, heat));
  float glow = smoothstep(0.3, 0.62, heat);
  L.light = col * glow * 1.2 + uC * 0.12 * smoothstep(0.15, 0.45, heat) * arrived;
  // charred ground and smoke between the flames
  float soot = sat(0.35 + 0.55 * fbm3(p * 1.3 + 3.0) - glow * 0.6) * arrived * smoothstep(-0.2, 0.6, ed);
  L.body = vec4(vec3(0.05, 0.03, 0.02), soot * 0.7 * (0.5 + 0.5 * uLevel));
  float gl; float em = specks(p - v * fract(t * 0.32) * 1.4, 2.2, t, 0.3, 0.07, gl);
  L.light += mix(uL, vec3(1.0, 0.9, 0.6), 0.5) * em * 1.8 * (0.4 + gl) * arrived * (0.3 + 0.7 * uLevel);
  return L;
}

Look cold(vec2 p, float r, float al, float ed, float R, float t, float age) {
  Look L;
  bool stream = uShape == 1 || uShape == 2;
  // frost grows out from the caster when cast
  float d0 = uShape == 0 ? r : al;
  float grow = smoothstep(R * 1.2 * sat(age / 0.8) + 0.5, R * 1.2 * sat(age / 0.8) - 0.8, d0);
  // crystals: cells with bright edges, at two sizes, and feathery frost along them
  vec4 c1 = vor(p * 2.6 + uSeed, 1.0); vec4 c2 = vor(p * 7.0 + uSeed * 2.0, 1.0);
  float edge1 = smoothstep(0.08, 0.0, c1.y - c1.x); float edge2 = smoothstep(0.06, 0.0, c2.y - c2.x);
  float feather = ridge(p * 9.0 + c1.zw * 3.0);
  float frost = sat(0.35 + 0.65 * fbm(p * 1.4 + uSeed)) * grow;
  float crystal = (edge1 * 0.8 + edge2 * 0.45 + pow(feather, 4.0) * 0.6) * frost;
  vec3 ice = mix(uD, uC, 0.7);
  float a = frost * (0.28 + 0.18 * fbm3(p * 3.0)) + crystal * 0.45;
  vec3 col = mix(ice, vec3(0.93, 0.97, 1.0), sat(crystal * 1.2 + 0.1));
  // cold mist drifting (along the cone / line, round and about in a sphere)
  vec2 flow = stream ? uDir * 1.6 : vec2(0.25, 0.12);
  vec2 g = gas(p, flow, t, stream ? 0.9 : 0.55);
  float mist = smoothstep(0.38, 0.85, g.x) * (stream ? 0.85 : 0.5) * (0.5 + 0.5 * uLevel);
  if (stream) mist *= grow;
  vec3 mcol = mix(uC * 0.65 + 0.25, vec3(0.97, 0.99, 1.0), g.y);
  L.body.rgb = mix(col, mcol, mist / max(0.001, a + mist));
  L.body.a = sat(a + mist * 0.75) * sat(ed * 2.0 + 0.3);
  L.body.rgb *= 1.0; // straight colour
  // glints on the ice, a cold glow at the cast
  float sp = sparkle(p, 3.5, t, 2.2, 6.0) * frost;
  L.light = vec3(0.85, 0.95, 1.0) * sp * 1.3 + uC * 0.25 * exp(-age * 1.5) * grow;
  return L;
}

// distance to a jagged bolt along x (lateral y), bolt from 0 to len; seed changes it
float boltDist(vec2 q, float len, float seed, float amp) {
  float x = clamp(q.x, 0.0, len);
  float off = (fbm3(vec2(x * 0.9, seed)) - 0.5) * amp * 2.0 + (vn(vec2(x * 4.0, seed + 3.0)) - 0.5) * amp * 0.35;
  float taper = smoothstep(0.0, 0.6, x) * smoothstep(len, len - 0.6, x);
  float dx = q.x - x;
  return length(vec2(dx, q.y - off * taper));
}
Look lightning(vec2 p, float r, float al, float ac, float ed, float R, float t, float age) {
  Look L;
  float k = floor(t * 13.0); float flick = step(0.22, h1(vec2(k, uSeed.x))) ;
  float strike = exp(-age * 3.0);
  float on = max(flick, step(age, 0.5)) * (0.45 + 0.55 * uLevel);
  float core = 0.0, halo = 0.0;
  vec2 lp = vec2(al, ac);
  if (uShape == 2) { // a line: the bolt runs its whole length, branches fork off it
    float d = boltDist(lp, uLen, k * 1.7 + uSeed.y, 0.55);
    core += exp(-d * 18.0); halo += exp(-d * 3.2);
    for (int b = 0; b < 3; b++) {
      float fb = float(b);
      float x0 = uLen * (0.2 + 0.25 * fb + 0.1 * h1(vec2(k, fb)));
      float side = h1(vec2(fb, k + 7.0)) < 0.5 ? -1.0 : 1.0;
      vec2 q = rot(lp - vec2(x0, (fbm3(vec2(x0 * 0.9, k * 1.7 + uSeed.y)) - 0.5) * 1.1), side * 0.55);
      float bd = boltDist(q, 1.4 + 1.6 * h1(vec2(fb, k)), k + fb * 13.0, 0.35);
      core += exp(-bd * 26.0) * 0.7; halo += exp(-bd * 5.0) * 0.4;
    }
  } else { // bolts from the middle (or the caster) out in every direction
    vec2 c = uShape == 0 ? uCirc.xy / uCell : uO / uCell;
    vec2 d = p - c; float rr = length(d); float an = atan(d.y, d.x);
    for (int b = 0; b < 6; b++) {
      float fb = float(b);
      float a0 = (fb + h1(vec2(fb, k))) * TAU / 6.0;
      if (uShape != 0) a0 = atan(uDir.y, uDir.x) + (h1(vec2(fb, k)) - 0.5) * 0.9;
      vec2 q = rot(d, -a0);
      float len = R * (0.55 + 0.45 * h1(vec2(fb, k + 3.0)));
      float bd = boltDist(q, len, k * 2.3 + fb * 7.0, 0.45);
      core += exp(-bd * 22.0); halo += exp(-bd * 4.0) * 0.6;
    }
    core += exp(-rr * 3.0) * (0.6 + 2.0 * strike); halo += exp(-rr * 0.8) * (0.4 + strike);
  }
  // scorched ground, crackling all over
  float crackle = pow(ridge(p * 3.0 + vec2(k * 0.37, k * 0.11)), 6.0);
  L.body = vec4(vec3(0.05, 0.05, 0.08), (0.18 + 0.2 * fbm3(p * 2.0)) * sat(ed * 2.0));
  L.light = (vec3(1.0) * core * 1.6 + uL * core * 0.5 + uC * halo * 0.55) * on + uC * crackle * 0.35 * (0.4 + 0.6 * flick) + uL * strike * 0.5;
  return L;
}

Look thunder(vec2 p, float r, float ed, float R, float t, float age) {
  Look L;
  // rings of pressure run out from the origin: a bright leading edge, a dark trough behind it
  float bright = 0.0, dark = 0.0;
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float ph = uBurst == 1 && age < 1.4 ? sat(age / 0.9 - fk * 0.18) : fract(t * 0.45 + fk / 3.0);
    float front = ph * R * 1.1;
    float x = r - front;
    float fade = (1.0 - ph) * (uBurst == 1 && age < 1.4 ? 1.4 : 0.6);
    bright += exp(-x * x * 18.0) * fade;
    dark += exp(-(x + 0.45) * (x + 0.45) * 7.0) * fade;
  }
  // dust thrown up and blown outwards
  vec2 out2 = normalize(p - uO / uCell + 1e-4);
  vec2 g = gas(p - out2 * t * 0.25, vec2(0.0), t, 1.1);
  float dust = smoothstep(0.42, 0.8, g.x) * (0.35 + 0.65 * exp(-age * 0.6)) * (0.4 + 0.6 * uLevel);
  vec3 dcol = mix(vec3(0.32, 0.3, 0.28), vec3(0.72, 0.7, 0.66), g.y);
  float gl; float deb = specks(p - out2 * sat(age) * 1.2, 4.5, t, 0.08, 0.1, gl) * exp(-age * 0.8);
  L.body = vec4(mix(dcol, vec3(0.05, 0.06, 0.08), sat(dark * 0.7)), sat(dust * 0.5 + dark * 0.28 + deb * 0.8) * sat(ed * 2.0 + 0.2));
  L.light = mix(uL, vec3(1.0), 0.4) * bright * 0.55 + uC * exp(-age * 4.0) * 0.4;
  return L;
}

float acidH(vec2 q) { return fbm3(q * 0.9 + vec2(uT * 0.05, -uT * 0.04)); }
Look acid(vec2 p, float ed, float t, float age) {
  Look L;
  vec2 q = p * 1.2 + uSeed;
  float n = acidH(q);
  // bubbles rise, swell and pop; they are domes on the surface
  vec4 cb = vor(p * 2.6 + uSeed, 0.9);
  float ph = fract(t * (0.3 + 0.45 * h1(cb.zw)) + h1(cb.zw + 3.0));
  float br = (0.08 + 0.26 * ph) * h1(cb.zw + 7.0);
  float live = step(ph, 0.93) * step(0.35, h1(cb.zw + 11.0));
  float dome = sqrt(sat(1.0 - pow(cb.x / max(br, 1e-3), 2.0))) * live;
  float pop = smoothstep(0.93, 1.0, ph) * smoothstep(0.05, 0.0, abs(cb.x - (0.05 + (ph - 0.93) * 5.0))) * step(0.35, h1(cb.zw + 11.0));
  float hgt = n * 0.25 + dome * br * 1.2;
  float lit = shade(hgt, p, 0.8);
  float gloss = glossOf(hgt, p, 0.8, 90.0);
  float spread = smoothstep(-0.2, 0.5, ed) * sat(age / 0.5 + 0.2);
  float depth = sat(ed * 0.5) * (0.6 + 0.4 * n);
  vec2 sw = q * 0.8 + vec2(fbm3(q * 0.6 + t * 0.04), fbm3(q * 0.6 + 4.0 - t * 0.03)) * 2.0;
  float swirl = fbm(sw);
  vec3 liquid = mix(uC * 0.95, uD * 0.7, sat(depth * 0.9 + 0.1 + (swirl - 0.5) * 0.9));
  float scum = smoothstep(0.58, 0.8, fbm(sw * 1.7 + 2.0)) + dome * 0.4;          // (pale froth drifting on it)
  liquid = mix(liquid, mix(uL, vec3(0.95, 1.0, 0.8), 0.3), sat(scum) * 0.55);
  float sheen = pow(1.0 - abs(fbm3(sw * 1.3 + t * 0.05) * 2.0 - 1.0), 5.0) * 0.12; // (an oily glint in streaks)
  liquid *= 0.8 + 0.35 * lit;
  liquid = mix(liquid, mix(uC, uL, 0.4), dome * 0.25);
  float rim = smoothstep(0.3, 0.0, ed) * smoothstep(-0.05, 0.08, ed);
  liquid = mix(liquid, uD * 0.3, rim * 0.6);
  vec2 g = gas(p, vec2(0.08, -0.12), t, 0.8);
  float fume = smoothstep(0.58, 0.92, g.x) * 0.3;
  liquid = mix(liquid, mix(uC, uL, g.y), fume);
  L.body = vec4(liquid, (0.55 + 0.3 * depth) * spread);
  L.light = (vec3(0.9, 1.0, 0.85) * (gloss * 0.6 + sheen * 0.35) + uL * pop * 0.7) * spread + uC * 0.07 * spread;
  return L;
}

Look cloudy(vec2 p, float ed, float R, float t, float age, vec2 flow, float thick, vec3 lo, vec3 hi, vec3 dk, float scale) {
  Look L;
  vec2 g = gas(p, flow, t, scale);
  vec2 g2 = gas(p * 1.9 + 3.0, flow * 1.3, t, scale);
  float dens = sat((g.x * 0.75 + g2.x * 0.35 - 0.3) * 1.9);
  float grow = sat(age / 0.9 + 0.15);
  dens *= smoothstep(-0.1, 0.9 * grow + 0.2, ed + (g.x - 0.5) * 0.8);
  vec3 col = mix(lo, hi, g.y);
  col = mix(col, dk, sat((0.55 - g2.x) * 1.5) * 0.5);
  L.body = vec4(col, sat(dens * thick + thick * 0.22 * smoothstep(0.0, 0.6, ed)));
  L.light = vec3(0.0);
  return L;
}

float wispN(vec2 w) { float n = fbm3(w + vec2(fbm3(w * 0.7 + uT * 0.08), 0.0) * 1.5); return smoothstep(0.08, 0.0, abs(n - 0.5)) * smoothstep(0.3, 0.7, fbm3(w * 0.5 + 3.0)); }
Look necrotic(vec2 p, float r, float ed, float R, float t, float age) {
  vec2 c = uShape == 0 ? uCirc.xy / uCell : uO / uCell;
  Look L = cloudy(p, ed, R, t, age, vec2(0.03, -0.05), 0.78, uD * 0.55 + 0.015, uC * 0.6, vec3(0.0), 0.7);
  // the ground withers: dark veins creep through it
  vec2 wq = p * 1.1 + uSeed + 0.5 * vec2(fbm3(p * 0.9), fbm3(p * 0.9 + 4.0));
  float vein = smoothstep(0.04, 0.0, abs(fbm(wq) - 0.5)) * smoothstep(0.0, 0.6, ed);
  // pale wisps of life, drawn in towards the middle
  float wisp = FLOW2(wispN, p * 0.9 + uSeed, (c - p) * 0.3, t, 0.18);
  L.body.rgb = mix(L.body.rgb, vec3(0.015, 0.0, 0.02), vein * 0.85);
  L.body.a = max(L.body.a, vein * 0.75);
  float pulse = 0.55 + 0.45 * sin(t * 1.1 + r * 0.7);
  L.light = mix(uC, uL, 0.6) * wisp * 0.4 * (0.5 + 0.5 * uLevel) + uC * vein * 0.18 * pulse + uC * 0.35 * exp(-age * 2.0);
  return L;
}

Look radiant(vec2 p, float r, float al, float ac, float ed, float R, float t, float age) {
  Look L;
  vec2 c = uShape == 0 ? uCirc.xy / uCell : uO / uCell;
  vec2 d = p - c; float rr = length(d); float an = atan(d.y, d.x);
  float base, rays;
  if (uShape == 2) { // a beam: brightest down its middle, light streaming along it
    base = exp(-ac * ac * 2.0) * 1.0 + 0.3;
    rays = pow(fbm3(vec2(al * 0.5 - t * 1.6, ac * 2.5)), 2.0) * 1.4;
  } else {
    float rn = rr / max(R, 0.5);
    base = exp(-rn * rn * 3.0) * 1.15 + 0.3 * (1.0 - rn);
    vec2 ua = vec2(cos(an), sin(an));
    float a1 = fbm3(ua * 3.0 + vec2(t * 0.12, -t * 0.09));
    float a2 = fbm3(ua * 6.5 + vec2(-t * 0.08, t * 0.1) + 4.0);
    rays = pow(sat(a1 * 0.75 + a2 * 0.55 - 0.32), 2.2) * 2.4 * (1.0 - rn * 0.55);
  }
  // a few big motes drifting up through the light, softly. (Point 14) With the table's eye they rise toward it: each of
  // two layers lifts its motes from the ground up to 2.5 squares over a round, seen pushed out from the TV's middle and
  // bigger, and fades out as its twin (half a round behind) fades in; t is the spell's own small time (rule 2)
  float m1, m2;
  if (uEye.z > 0.0) {
    m1 = 0.0; m2 = 0.0;
    for (int j = 0; j < 2; j++) {
      float u = t * 0.06 + float(j) * 0.5; float q = fract(u); float cy = mod(floor(u), 61.0);
      vec2 g = uEye.xy + (p - uEye.xy) * (1.0 - q * 2.5 / uEye.z) + vec2(cy * 3.7, cy * 5.3); // (the ground spot under p)
      float w = sin(3.14159265 * q);
      m1 += sparkle(g, 1.6, t, 1.2, 2.0) * w;
      m2 += sparkle(g * 1.3 + vec2(4.0, 0.0), 1.6, t, 1.7, 2.0) * 0.7 * w;
    }
  } else {
    m1 = sparkle(p + vec2(0.0, t * 0.15), 1.6, t, 1.2, 2.0);
    m2 = sparkle(p * 1.3 + vec2(4.0, t * 0.1), 1.6, t, 1.7, 2.0) * 0.7;
  }
  float shim = 0.88 + 0.12 * sin(t * 1.7 + fbm3(p * 1.5) * 6.0);
  float castF = exp(-age * 2.0);
  vec3 warm = mix(uC, uL, 0.55);
  L.light = (warm * base * 0.75 + uL * rays * 0.55) * shim * (0.55 + 0.45 * uLevel) + uL * (m1 + m2) * 0.45 + vec3(1.0, 0.98, 0.9) * castF * 1.0 * exp(-rr * 0.35);
  L.light *= sat(ed * 1.8 + 0.1);
  L.body = vec4(uL, 0.1 * sat(ed * 2.0));
  return L;
}

float hexEdge(vec2 p) {
  vec2 s = vec2(1.0, 1.7320508);
  vec2 a = mod(p, s) - s * 0.5; vec2 b = mod(p - s * 0.5, s) - s * 0.5;
  vec2 g = dot(a, a) < dot(b, b) ? a : b;
  vec2 ab = abs(g);
  float d = max(dot(ab, s * 0.5), ab.x);
  return 0.5 - d;
}
Look force(vec2 p, float r, float ed, float R, float t, float age) {
  Look L;
  vec2 warp = vec2(fbm3(p * 0.8 + t * 0.2), fbm3(p * 0.8 + 3.0 - t * 0.2)) - 0.5;
  float hx = hexEdge((p + warp * 0.3) * 1.6);
  float line = smoothstep(0.05, 0.0, hx);
  float wave = 0.5 + 0.5 * sin(r * 2.4 - t * 3.0);
  float ripple = exp(-pow(r - fract(age * 0.35 + t * 0.12) * R * 1.3, 2.0) * 2.0);
  float rim = exp(-ed * 2.2);
  float castF = exp(-age * 2.5);
  float shimmer = fbm(p * 2.0 + vec2(t * 0.4, -t * 0.3));
  vec3 c = mix(uC, uL, 0.35);
  L.light = c * (line * (0.18 + 0.4 * wave * shimmer + 0.6 * ripple) + rim * 0.55 + shimmer * 0.08) * (0.5 + 0.5 * uLevel) + uL * castF * 0.7;
  L.body = vec4(mix(uD, uC, 0.5), (0.12 + 0.1 * shimmer) * sat(ed * 3.0));
  return L;
}

Look psychic(vec2 p, float r, float ed, float R, float t, float age) {
  Look L;
  vec2 c = uShape == 0 ? uCirc.xy / uCell : uO / uCell;
  vec2 d = p - c; float rr = length(d) + 1e-3; float an = atan(d.y, d.x);
  vec2 w = vec2(fbm3(p * 0.9 + t * 0.15), fbm3(p * 0.9 + 5.0 - t * 0.12));
  float sp = sin(an * 3.0 + log(rr) * 5.0 - t * 1.6 + w.x * 5.0);
  float sp2 = sin(an * 5.0 - log(rr) * 7.0 + t * 1.1 + w.y * 6.0);
  float bands = pow(0.5 + 0.5 * sp, 6.0) + pow(0.5 + 0.5 * sp2, 8.0) * 0.6;
  float pulse = pow(0.5 + 0.5 * sin(rr * 2.0 - t * 2.4), 4.0);
  float neur = pow(ridge(p * 2.2 + w * 2.0 + t * 0.1), 5.0);
  float castF = exp(-age * 2.0);
  L.light = (mix(uC, uL, bands * 0.5) * bands * 0.45 + uL * neur * 0.6 + uC * pulse * 0.18) * (0.5 + 0.5 * uLevel) + uL * castF * 0.6;
  L.light *= sat(ed * 2.0 + 0.1);
  L.body = vec4(uD, (0.22 + 0.15 * w.x) * sat(ed * 2.0));
  return L;
}

// one layer of vines: the lines where a noise crosses a level are long winding curves; each is a round stem
vec2 vines(vec2 q, float w, float lev) {
  float n = fbm3(q);
  float g = length(vec2(dFdx(n), dFdy(n))) / max(1e-5, length(vec2(dFdx(q.x), dFdy(q.y)))); // (how fast the noise changes, to keep the stems the same width)
  float d = abs(n - lev) / max(g, 0.05);
  float stem = sat(1.0 - d / w);
  return vec2(sqrt(stem), d);
}
Look nature(vec2 p, float ed, float t, float age) {
  Look L;
  float grow = sat(age / 1.2);
  vec2 sway = vec2(sin(t * 0.7 + p.y * 0.6), cos(t * 0.6 + p.x * 0.5)) * 0.03;
  vec2 q = p + sway + uSeed;
  // three tangles of vines, from thick to thin, one over the other
  vec2 a1 = vines(q * 0.55, 0.11, 0.5);
  vec2 a2 = vines(rot(q, 1.3) * 0.8 + 7.0, 0.075, 0.45);
  vec2 a3 = vines(rot(q, 2.4) * 1.1 + 13.0, 0.05, 0.55);
  vec2 a4 = vines(rot(q, 0.7) * 1.4 + 21.0, 0.04, 0.5);
  float h = max(max(a1.x * 0.3, a2.x * 0.22), max(a3.x * 0.16, a4.x * 0.12));
  float stem = step(0.001, h);
  // leaves on the stems: pointed ovals, each turned its own way
  vec4 c = vor(q * 4.0, 1.0);
  vec2 cellP = q * 4.0 - (c.zw + 0.5 + (h2(c.zw) - 0.5));
  vec2 lq = rot(cellP, h1(c.zw + 4.0) * TAU);
  float leafShape = 1.0 - (abs(lq.y) * 3.2 + pow(abs(lq.x), 1.4) * 2.6);
  float nearStem = smoothstep(0.35, 0.0, min(min(a1.y, a2.y), min(a3.y, a4.y)) * 0.6);
  float leaf = smoothstep(0.0, 0.15, leafShape) * nearStem * step(0.3, h1(c.zw + 9.0));
  float lh = leaf * (0.1 + 0.15 * sat(leafShape));
  float hgt = max(h, lh);
  float lit = shade(hgt, p, 0.9);
  float thorn = smoothstep(0.06, 0.0, vor(q * 9.0, 1.0).x) * step(0.2, h) * smoothstep(0.0, 0.5, ed);
  vec3 stemC = mix(uD * 0.75, mix(uC, uD, 0.35), sat(h * 3.0));
  vec3 leafC = mix(uD, uC, 0.5 + 0.5 * h1(c.zw + 2.0));
  vec3 col = (lh > h ? leafC : stemC) * (0.45 + 0.75 * sat(lit));
  col = mix(col, mix(uL, vec3(0.85, 0.8, 0.6), 0.5), thorn * 0.8);
  float plant = sat(max(stem, leaf));
  float ground = (0.3 + 0.25 * fbm3(q * 0.8)) * smoothstep(-0.1, 0.5, ed); // (trampled, shadowed ground under it)
  L.body = vec4(mix(uD * 0.3, col, plant), sat(plant * 0.97 + ground) * grow * smoothstep(-0.1, 0.4, ed + 0.15));
  L.light = vec3(0.0);
  return L;
}

Look darkness(vec2 p, float r, float ed, float R, float t, float age) {
  Look L;
  vec2 c = uShape == 0 ? uCirc.xy / uCell : uO / uCell;
  vec2 d = p - c; float rr = length(d);
  vec2 q = rot(d, t * 0.05 + 0.4 / (0.6 + rr * 0.3)) + uSeed;
  float n = fbm(q * 0.8 + vec2(t * 0.06, 0.0));
  float tendril = fbm(q * 2.2 - t * 0.1);
  float edge = smoothstep(-0.15, 0.9, ed + (tendril - 0.5) * 1.1);
  float grow = sat(age / 0.6 + 0.1);
  edge *= smoothstep(R * grow + 0.5, R * grow - 0.8, uShape == 0 ? rr : 0.0);
  vec3 col = mix(vec3(0.0), uD + uC * 0.25, smoothstep(0.55, 0.85, n) * 0.6);
  L.body = vec4(col, sat(edge * (0.9 + 0.08 * n)));
  float glint = pow(1.0 - abs(fbm(q * 1.6 + t * 0.07) * 2.0 - 1.0), 18.0);
  L.light = uL * glint * 0.25 * edge;
  return L;
}

Look arcane(vec2 p, float r, float ed, float R, float t, float age) {
  Look L;
  vec2 g = gas(p, vec2(0.05, -0.08), t, 0.7);
  vec2 g2 = gas(p * 1.7 + 9.0, vec2(-0.06, 0.03), t, 0.9);
  float neb = smoothstep(0.35, 0.9, g.x * 0.7 + g2.x * 0.5);
  float filaments = pow(ridge(p * 1.3 + g.xy * 2.0), 6.0);
  float stars = sparkle(p, 4.0, t, 2.0, 5.0) + sparkle(p * 1.6 + 2.0, 4.0, t, 3.1, 7.0) * 0.7;
  float rim = exp(-ed * 3.0);
  float castF = exp(-age * 2.0);
  vec3 c = mix(uC, uL, g2.y * 0.6);
  L.light = (c * neb * 0.45 + uL * filaments * 0.5 + uC * rim * 0.35) * (0.5 + 0.5 * uLevel) + vec3(1.0, 0.97, 1.0) * stars * 1.1 + uL * castF * 0.6;
  L.light *= sat(ed * 3.0 + 0.2);
  L.body = vec4(uD, (0.18 + 0.25 * neb) * sat(ed * 2.0));
  return L;
}

float waveH(vec2 q) { return fbm3(q * 0.7) * 0.7 + fbm3(q * 1.6 + 4.0) * 0.3; }
float foamN(vec2 q) { return fbm(q * 2.2 + 5.0); }
Look water(vec2 p, float r, float al, float ed, float R, float t, float age) {
  Look L;
  vec2 c = uShape == 0 ? uCirc.xy / uCell : uO / uCell;
  vec2 d = p - c; float rr = length(d);
  // a whirl (round) or a surge away from the caster: the surface is carried along without tearing
  vec2 v = uShape == 0 ? vec2(-d.y, d.x) * (1.2 / (0.6 + rr * 0.25)) - d * 0.12 : uDir * 3.0;
  vec2 q = p + uSeed;
  float hw = FLOW2(waveH, q, v, t, 0.25);
  float fn = FLOW2(foamN, q, v, t, 0.25);
  float crest = uShape == 0 ? 0.0 : pow(0.5 + 0.5 * sin(al * 2.0 - t * 4.0 + hw * 3.0), 8.0);
  float lit = shade(hw * 0.3, p, 1.0);
  float gloss = glossOf(hw * 0.3, p, 1.0, 70.0);
  vec4 v1 = vor(q * 1.8 + vec2(t * 0.12, 0.0), 1.0);
  vec4 v2 = vor(q * 2.5 - vec2(0.0, t * 0.1) + 3.0, 1.0);
  float caus = pow(smoothstep(0.32, 0.0, v1.y - v1.x), 2.0) * 0.6 + pow(smoothstep(0.28, 0.0, v2.y - v2.x), 2.0) * 0.4;
  float foam = smoothstep(0.6, 0.78, fn + crest * 0.45) * 0.9 + smoothstep(0.4, 0.0, ed) * smoothstep(0.45, 0.65, fn) * 0.8;
  if (uShape == 0) foam *= 0.6 + 0.6 * smoothstep(R * 0.2, R * 0.8, rr);
  float depth = uShape == 0 ? sat(1.0 - rr / max(R, 0.5)) * 0.7 + sat(ed * 0.4) * 0.3 : sat(ed * 0.6);
  float spread = sat(age / 0.6 + 0.1);
  vec3 wcol = mix(mix(uC, uL, 0.15), uD, depth * 0.85);
  wcol *= 0.8 + 0.35 * lit;
  L.body = vec4(mix(wcol, vec3(0.93, 0.97, 1.0), sat(foam)), (0.48 + 0.35 * depth + 0.35 * sat(foam)) * spread * sat(ed * 3.0 + 0.3));
  L.light = (uL * caus * 0.22 * (1.0 - depth * 0.6) + vec3(1.0) * gloss * 0.45) * spread;
  return L;
}

Look earth(vec2 p, float r, float ed, float R, float t, float age) {
  Look L;
  float shake = uBurst == 1 ? exp(-age * 2.0) : 0.35 * (0.5 + 0.5 * sin(t * 13.0));
  vec2 j = (h2(vec2(floor(t * 20.0), 1.0)) - 0.5) * 0.05 * shake;
  vec2 q = p + j + uSeed;
  vec2 wq = q + 0.35 * vec2(fbm3(q * 1.3), fbm3(q * 1.3 + 5.0)); // (jagged, not polygons)
  vec4 c = vor(wq * 1.2, 1.0);
  float gap = c.y - c.x;
  float rise = sat(age / 0.35);
  // each slab heaves up by its own amount and tilts; the edges are broken off; the cracks are deep
  vec2 tilt = (h2(c.zw) - 0.5) * 0.5;
  float slab = (0.15 + 0.3 * h1(c.zw + 3.0)) * rise * (uBurst == 1 ? 0.6 + 0.4 * exp(-age * 0.6) : 1.0);
  float bevel = smoothstep(0.0, 0.18, gap);
  float hgt = (slab + dot(wq * 1.2 - (c.zw + 0.5), tilt) * 0.25) * bevel + fbm(q * 3.0) * 0.05;
  float lit = shade(hgt, p, 1.3);
  float crack = 1.0 - smoothstep(0.0, 0.07, gap);
  vec3 ground = mix(uD, uC, 0.35 + 0.4 * fbm3(q * 2.6)) * (0.6 + 0.65 * sat(lit));
  vec3 col = mix(ground, uD * 0.12, crack);
  // rubble thrown up, dust
  float gl; float rub = specks(p, 3.0, 0.0, 0.0, 0.2, gl);
  col = mix(col, mix(uD, uL, 0.45) * (0.7 + 0.3 * lit), rub * 0.7);
  vec2 g = gas(p, vec2(0.15, -0.1), t, 0.8);
  float dust = smoothstep(0.45, 0.85, g.x) * (uBurst == 1 ? 0.2 + 0.6 * exp(-age * 0.5) : 0.3);
  col = mix(col, mix(uC, uL, 0.3 + 0.5 * g.y), dust);
  float a = (0.75 + 0.25 * crack) * rise * sat(ed * 2.5 + 0.2);
  L.body = vec4(col, sat(a + dust * 0.4));
  L.light = vec3(0.0);
  return L;
}

Look swarm(vec2 p, float ed, float R, float t, float age) {
  Look L;
  vec2 flow = vec2(sin(t * 0.3), cos(t * 0.23)) * 0.4;
  vec2 g = gas(p, vec2(0.12, 0.05), t * 1.5, 0.6);
  float thick = smoothstep(0.25, 0.7, g.x) * sat(ed * 1.5 + 0.2);
  float g1, g2, g3;
  float b1 = specks(p + flow, 4.2, t * 1.3, 0.55, 0.26, g1);
  float b2 = specks(p * 1.2 - flow + 3.0, 4.2, t * 1.6, 0.6, 0.24, g2);
  float b3 = specks(p * 0.85 + flow * 0.5 + 7.0, 4.2, t * 1.1, 0.5, 0.28, g3);
  float bugs = max(max(b1, b2 * step(0.3, thick)), b3 * step(0.12, thick)) * sat(thick * 2.0 + 0.2);
  float shadow = thick * 0.45;
  L.body = vec4(uD, sat(bugs * 0.95 + shadow) * sat(age / 0.6 + 0.1));
  L.light = uL * (g1 + g2 + g3) * 0.45 * thick;
  return L;
}

// ---------- Cyberpunk RED (7 Dec 2026, Glinn's approved mock-ups) ----------
// The fields of eight of its areas: grenades.js draws the rest of each look (what flies, what lies about) over them.
// They work in metres along the area (lv: x along the way it points from the origin, y across; pm: the map in metres;
// edm: metres inside the edge); u: seconds since it was placed. uX: x its length (a circle's radius), y its half width,
// z a cone's half width a metre along, w which gas (1: poison). Written after the code that drew the mock-ups
// (notes/mockups/areas-cpred), number for number where it could be. They are a program of their own (CPONLY): in the one big
// program they doubled its build (51 s to 100 s in the self-test), and the start screen waits for that one
#ifdef CPONLY
uniform vec4 uX;
float ss(float a, float b, float x) { float k = sat((x - a) / (b - a)); return k * k * (3.0 - 2.0 * k); } // (either way round)
vec3 fireRGB(float h) { h = max(h, 0.0); return vec3(min(1.0, h * 1.9), sat(h * 1.6 - 0.45), sat(h * 2.2 - 1.5)); }
vec4 over(vec4 a, vec4 b) { float o = a.a + b.a * (1.0 - a.a); return o < 1e-4 ? vec4(0.0) : vec4((a.rgb * a.a + b.rgb * b.a * (1.0 - a.a)) / o, o); }
float glowF(float d) { return d < 0.4 ? mix(1.0, 0.45, d / 0.4) : max(0.0, mix(0.45, 0.0, (d - 0.4) / 0.6)); } // (the mock-ups' soft glow, d: 1 at its edge)
vec2 cpS(float k) { return uSeed * 1.3 + vec2(k * 7.31, k * 3.17); }
vec2 cpMid() { return uShape == 0 ? vec2(0.0) : vec2(uX.x * 0.5, 0.0); }

Look cpFlamer(vec2 pm, vec2 lv, float edm, float t, float u) {
  Look L; L.light = vec3(0.0);
  float Lm = max(uX.x, 0.5); float a = uShape == 0 ? length(lv) : lv.x; float c = uShape == 0 ? 0.0 : lv.y;
  float hw = uShape == 1 ? max(a, 0.05) * uX.z : max(uX.y, 0.3);
  float rel = uShape == 0 ? a / Lm * 0.8 : abs(c) / (hw + 0.2);
  // the scorch: dark streaks along the way it points, browner in places; it stays
  float n0 = fbm(vec2(a / 2.4, c / 0.32) + cpS(40.0));
  float al = ss(0.25, 1.1, u) * ss(-0.05, 0.14, edm) * ss(0.3, 1.5, a) * (0.4 + 0.5 * ss(0.4, 0.7, n0));
  float br = ss(0.55, 0.75, n0) * ss(0.6, 0.9, abs(c) / (a * 0.5 + 0.05));
  L.body = br > 0.3 ? vec4(vec3(72.0, 48.0, 28.0) / 255.0, al * 0.7) : vec4(vec3(8.0, 6.0, 5.0) / 255.0, al);
  // burning puddles left behind, cooling to red embers
  float pa = ss(0.6, 1.3, u) * (1.0 - 0.75 * ss(3.0, 12.0, u));
  if (pa > 0.0) {
    float n = fbm3(lv / 0.22 + vec2(t * 0.9, -t * 0.7) + cpS(3.0)); float best = 0.0;
    for (int i = 0; i < 8; i++) {
      float fi = float(i); float ax = Lm * (0.3 + 0.65 * h1(vec2(fi, 3.0) + uSeed));
      vec2 c0 = vec2(ax, (h1(vec2(fi, 5.0) + uSeed) - 0.5) * (uShape == 1 ? ax * uX.z * 2.0 : 2.0 * hw) * 0.8);
      float pr = 0.18 + 0.25 * h1(vec2(fi, 7.0) + uSeed);
      best = max(best, ss(1.4, 0.3, length(lv - c0) / pr + (n - 0.5) * 0.9));
    }
    float h = pa * best * (0.4 + 0.8 * n);
    L.light += fireRGB(h) * ss(0.03, 0.35, h);
  }
  // the jet: a thin hot core, then a rolling body that blooms, out to a front that runs to the end in a third of a second
  float fa = u < 1.15 ? 1.0 : max(0.0, 1.0 - (u - 1.15) / 0.45);
  float front = Lm * min(1.0, u / 0.32);
  if (fa > 0.0 && a > 0.0 && a < front + 0.1) {
    float n = fbm(vec2((a - u * 9.0) / 1.3, c / 0.85) + cpS(0.0)); float n2 = fbm(vec2((a - u * 15.0) / 0.5, c / 0.4) + cpS(7.0));
    float bloom = ss(0.3, 2.6, a);
    float body = ss(1.0, 0.45, rel + (n - 0.5) * 0.9) * bloom * ss(front, front - 1.2, a);
    float h = min(0.78, body * (0.3 + 2.0 * n * n2) * (1.0 - 0.3 * a / Lm));
    float jw = c / (0.1 + 0.035 * a);
    h = max(h, exp(-jw * jw) * ss(front, front - 0.4, a) * (1.0 - 0.55 * bloom) * 1.05) * fa;
    // black smoke where the fire ends
    float ns = fbm(vec2(a - u * 5.0, c) + cpS(3.0));
    float w = max(ss(0.62 * Lm, Lm, a), 0.7 * ss(0.75, 1.0, rel) * ss(0.35 * Lm, 0.7 * Lm, a));
    float smoke = ss(0.2, 0.6, u) * fa * w * ss(0.38, 0.72, ns) * ss(-0.09, 0.14, edm) * ss(front, front - 1.5, a);
    L.light += fireRGB(h) * ss(0.03, 0.4, h) * (0.55 + 0.45 * ss(0.2, 0.6, n2)) * (1.0 - 0.62 * smoke);
    L.body = over(vec4(vec3(22.0, 17.0, 15.0) / 255.0, 0.62 * smoke), L.body);
  }
  // sparks glowing in the char after, and the fire's warm light on the ground
  float ea = ss(0.8, 1.4, u) * (1.0 - ss(3.0, 14.0, u));
  if (ea > 0.0) { float h = ea * ss(0.72, 0.9, fbm3(lv / 0.12 + cpS(50.0))) * ss(0.45, 0.7, n0) * ss(0.3, 1.5, a); L.light += vec3(1.0, (110.0 + 60.0 * h) / 255.0, 0.12) * h; }
  L.light += vec3(1.0, 0.43, 0.12) * 0.38 * fa * ss(0.0, 0.1, u) * glowF(length(lv - vec2(0.55 * Lm, 0.0)) / (0.95 * Lm));
  return L;
}

Look cpBurn(vec2 pm, vec2 lv, float edm, float t, float u) {
  Look L;
  vec2 mid = cpMid(); float far = uShape == 0 ? uX.x : length(vec2(uX.x * 0.5, uX.y));
  float n = fbm(pm / 0.5 + vec2(t * 0.55, -t * 0.4) + cpS(1.0));
  // it catches from the middle out in under a second
  float k = ss(0.0, 0.9, u); float reach = ss(k * 1.3 * far + 0.2, k * 1.3 * far - 0.6, length(lv - mid) + (n - 0.5) * 0.8);
  float v = fbm3(pm / 0.7 + cpS(0.0));
  L.body = vec4(vec3(16.0, 11.0, 8.0) / 255.0, ss(-0.045, 0.09, edm) * (0.45 + 0.45 * ss(0.35, 0.65, v)) * reach);
  float n2 = fbm3(pm / 0.2 + vec2(-t * 1.6, t * 1.2) + cpS(2.0));
  float h = ss(0.46, 0.74, n) * (0.35 + 0.8 * n2) * ss(0.0, 0.15, edm) * 0.95 * reach;
  float gr = 0.95 * (uShape == 0 ? uX.x * 1.4 : max(uX.x, 2.0 * uX.y));
  L.light = fireRGB(h * 0.95) * (200.0 / 255.0) * ss(0.03, 0.3, h) + vec3(1.0, 0.35, 0.08) * 0.32 * glowF(length(lv - mid) / gr) * reach + fireRGB(0.6) * 0.3 * exp(-u * 4.0) * reach;
  return L;
}

Look cpIncend(vec2 pm, vec2 lv, float edm, float t, float u) {
  Look L;
  vec2 mid = cpMid(); float R0 = uShape == 0 ? uX.x : max(uX.y, 0.5);
  vec2 dv = lv - mid; float d = length(dv) / R0; float th = atan(dv.y, dv.x + 1e-5);
  // a spattered burn mark: the thermite splashed out from the middle (in a third of a second)
  float ray = fbm3(vec2(cos(th), sin(th)) * 3.0 + 20.0 + cpS(4.0));
  float sp = (0.5 + 0.5 * pow(ray, 1.5) + (fbm3(pm / 0.7 + cpS(0.0)) - 0.5) * 0.5) * ss(0.0, 0.35, u) - d;
  L.body = vec4(vec3(16.0, 11.0, 9.0) / 255.0, 0.7 * ss(-0.05, 0.12, sp));
  // low flames on the splash, patchy, with dark gaps between
  float fl = fbm(pm / 0.3 + vec2(t * 0.9, -t * 0.7) + cpS(1.0));
  float h = sp > 0.0 ? ss(0.0, 0.1, sp) * ss(0.42, 0.72, fl) * (0.45 + 0.35 * (1.0 - d)) : 0.0;
  L.light = fireRGB(h) * ss(0.03, 0.3, h) + vec3(1.0, 0.47, 0.16) * 0.22 * glowF(d / 1.2) * ss(0.0, 0.2, u);
  return L;
}

Look cpCharge(vec2 pm, vec2 lv, float edm, float t, float u) {
  Look L; L.light = vec3(0.0);
  float hs = uShape == 0 ? uX.x : uX.x * 0.5; vec2 dv = lv - cpMid(); float d = length(dv); float th = atan(dv.y, dv.x + 1e-5);
  // the scorch: a ragged star, dark in the middle, brown round it
  float spk = fbm3(vec2(cos(th), sin(th)) * 2.2 + 9.0 + cpS(1.0));
  float lim = hs * (0.35 + 0.55 * pow(spk, 1.6));
  float v = fbm3(pm / 0.35 + cpS(2.0)); float on = ss(0.06, 0.14, u);
  float a1 = ss(lim, lim * 0.3, d) * (0.6 + 0.4 * v) * on; float a2 = ss(lim * 1.45, lim * 0.85, d) * 0.4 * (0.5 + 0.5 * v) * on;
  L.body = a1 >= a2 ? vec4(vec3(9.0, 7.0, 6.0) / 255.0, 0.92 * a1) : vec4(vec3(78.0, 52.0, 30.0) / 255.0, a2);
  // dust thrown up, settling to a thin haze
  float da = ss(0.12, 0.8, u) * (1.0 - 0.5 * ss(3.0, 10.0, u));
  L.body = over(vec4(vec3(128.0, 116.0, 98.0) / 255.0, 0.6 * da * ss(-0.6, 0.8, edm) * ss(0.32, 0.7, fbm(pm + vec2(t * 0.25, -t * 0.1) + cpS(5.0)))), L.body);
  // the fireball, and the flash that fills the area for a moment
  float fb = ss(0.0, 0.05, u) * (1.0 - ss(0.2, 0.8, u));
  if (fb > 0.01) { float rf = hs * (0.45 + 0.6 * ss(0.0, 0.3, u)); float nf = fbm(pm / 0.45 + vec2(u * 2.0, 0.0) + cpS(6.0)); float h = fb * ss(1.15, 0.2, d / rf + (nf - 0.5) * 0.7) * (0.6 + 0.8 * nf); L.light += fireRGB(h * 1.2) * ss(0.02, 0.35, h); }
  L.light += vec3(1.0, 0.96, 0.88) * 0.55 * (1.0 - ss(0.0, 0.14, u));
  return L;
}

Look cpGas(vec2 pm, vec2 lv, float edm, float t, float u) {
  Look L; L.light = vec3(0.0); L.body = vec4(0.0);
  bool poison = uX.w > 0.5;
  // how deep its middle lies, and how far in this point is (0 in the middle, 1 at the edge)
  float R0 = uShape == 0 ? uX.x : uShape == 1 ? max(0.5, uX.x * uX.z / (1.0 + uX.z)) : max(0.5, min(uX.y, uX.x * 0.5));
  vec2 mid = uShape == 1 ? vec2(uX.x * 0.62, 0.0) : cpMid();
  float d0 = uShape == 0 ? length(lv) / R0 : 1.0 - edm / R0;
  float sw = 1.0 - exp(-u / (poison ? 1.6 : 0.85)); // (it swells out from the can)
  float d = d0 / max(sw, 0.01);
  if (d > 1.0) return L;
  float tw = t * 0.05; vec2 q = rot(lv - mid, tw); float px = q.x, py = q.y; // (it turns slowly)
  if (!poison) {
    // tear gas: light, billowy, pale yellow-white, lit from one side
    float b = fbm(vec2(px / 1.5 + t * 0.15, py / 1.5 - t * 0.1) + cpS(0.0)); float b2 = fbm(vec2(px / 0.6 - t * 0.2, py / 0.6) + cpS(1.0));
    float bo = fbm(vec2((px + 0.3) / 1.5 + t * 0.15, (py + 0.3) / 1.5 - t * 0.1) + cpS(0.0));
    float dens = ss(0.36, 0.7, b * 0.72 + b2 * 0.28 + 0.1 * (1.0 - d)) * ss(1.0, 0.93, d + (b - 0.5) * 0.08);
    float li = sat(0.6 + (b - bo) * 6.0);
    L.body = vec4(mix(vec3(176.0, 168.0, 112.0), vec3(255.0, 251.0, 212.0), li) / 255.0, 0.16 * ss(1.0, 0.97, d) + 0.55 * dens); // (it fills its circle to the edge, as in the mock-up)
  } else {
    // poison gas: heavy, a flat murky green sheet, fingers creeping at its rim, slow
    float b = fbm(vec2(px / 2.2 + t * 0.05, py / 2.2 + t * 0.03) + cpS(0.0)); float bo = fbm(vec2((px + 0.35) / 2.2 + t * 0.05, (py + 0.35) / 2.2 + t * 0.03) + cpS(0.0));
    float th = atan(py, px + 1e-5); float fing = fbm3(vec2(cos(th), sin(th)) * 4.0 + 30.0 + vec2(t * 0.04, 0.0) + cpS(5.0));
    float rim = d + (fing - 0.5) * ss(0.35, 0.9, d);
    float mask = ss(1.0, 0.86, rim) * ss(1.0, 0.985, d);
    float fine = fbm3(vec2(px / 0.5 - t * 0.08, py / 0.5) + cpS(2.0));
    float dens = sat(0.45 + 0.5 * ss(0.3, 0.7, b) + 0.25 * (fine - 0.5));
    float li = sat(0.35 + (b - bo) * 5.0 + 0.3 * (fine - 0.5));
    L.body = vec4(mix(vec3(52.0, 74.0, 14.0), vec3(188.0, 214.0, 52.0), li) / 255.0, mask * (0.26 + 0.34 * dens));
    L.light = vec3(150.0, 200.0, 40.0) / 255.0 * 0.12 * glowF(d / 0.95) * sw; // (a faint chemical sheen, so it reads on a dark map)
  }
  return L;
}

float cpAcidH(vec2 pm, float t) { return fbm3(pm / 0.9 + vec2(t * 0.2, -t * 0.15) + cpS(7.0)); }
Look cpAcid(vec2 pm, vec2 lv, float edm, float t, float u) {
  Look L; L.light = vec3(0.0);
  float hs = uShape == 0 ? uX.x : max(0.3, min(uX.y, uX.x * 0.5)); vec2 dv = lv - cpMid();
  // the pool: a blob that spreads out in a second, rounder than the square; a pale etched ring round it
  float pf = 0.78 - (0.5 * max(abs(dv.x), abs(dv.y)) / hs + 0.5 * length(dv) / hs) + (fbm3(pm / 1.1 + cpS(0.0)) - 0.5) * 0.5 + (fbm3(pm / 0.3 + cpS(1.0)) - 0.5) * 0.08 - (1.0 - ss(0.0, 1.2, u)) * 0.9;
  vec4 body = vec4(0.0);
  if (pf <= 0.0) { float a = ss(-0.3, -0.01, pf) * ss(0.0, 0.1, edm) * (0.25 + 0.75 * ss(0.45, 0.7, fbm3(pm / 0.15 + cpS(4.0)))) * ss(0.6, 2.0, u); body = vec4(vec3(168.0, 186.0, 140.0) / 255.0, 0.42 * a); }
  if (pf >= -0.01) {
    // glossy, darker where deep, a bright meniscus; glints move on it
    float m = ss(-0.01, 0.03, pf); float depth = ss(0.0, 0.3, pf); float rim = ss(0.08, 0.0, pf);
    float h0 = cpAcidH(pm, t); float gx = cpAcidH(pm + vec2(0.136, 0.0), t) - h0; float gy = cpAcidH(pm + vec2(0.0, 0.136), t) - h0;
    float spec = pow(sat(0.5 + (-gx - gy) * 3.2), 9.0) * depth * 0.8;
    vec3 c = vec3(30.0 + 70.0 * rim + 200.0 * spec, 125.0 - 35.0 * depth + 110.0 * rim + 120.0 * spec, 20.0 + 25.0 * rim + 170.0 * spec) / 255.0;
    body = over(vec4(clamp(c, 0.0, 1.0), sat(m * (0.55 + 0.25 * rim + 0.35 * spec))), body);
    L.light = vec3(100.0, 255.0, 50.0) / 255.0 * (0.28 * ss(0.06, 0.0, abs(pf - 0.01)) + 0.08 * ss(0.0, 0.1, pf));
  }
  L.body = body;
  return L;
}

Look cpSonic(vec2 pm, vec2 lv, float edm, float t, float u) {
  Look L; L.light = vec3(0.0);
  float R0 = max(uX.x, 0.5); float front = u * R0 / 0.42; float d = length(lv);
  // dust lifted just behind the front as it runs out, then collected at the edge
  float a = front > 0.0 ? ss(front, front - 0.5, d) * ss(front - 2.4, front - 0.8, d) * (1.0 - ss(0.4, 1.2, u)) * 0.55 : 0.0;
  float sc = max(0.3, R0 / 6.0);
  a = max(a, ss(0.4, 1.4, u) * ss(1.7 * sc, 0.18 * sc, edm) * ss(0.0, 0.18 * sc, edm) * 0.55) * ss(0.3, 0.7, fbm3(pm / 0.5 + cpS(2.0)));
  L.body = vec4(vec3(165.0, 150.0, 135.0) / 255.0, a);
  return L;
}

#endif
void main() {
  float d = sdArea(vP);              // map units, < 0 inside
  if (d > 0.02 * uCell) discard;
  vec2 p = vP / uCell;
  float ed = -d / uCell;             // squares inside the edge
  vec2 c0 = uKind == 0 ? uCirc.xy : uO;
  float r = length(vP - uO) / uCell;
  float R = uKind == 0 ? uCirc.z / uCell : uLen;
  vec2 rel = (vP - uO) / uCell;
  float al = uShape == 0 ? r : dot(rel, uDir);
  float ac = uShape == 0 ? 0.0 : dot(rel, vec2(-uDir.y, uDir.x));
  float t = uT; float age = uAge;
  Look L;
#ifndef CPONLY
#if GROUP == 0
  if (uSkin == 0) L = fire(p, r, al, ed, R, t, age);
  else if (uSkin == 1) L = cold(p, r, al, ed, R, t, age);
  else if (uSkin == 2) L = lightning(p, r, al, ac, ed, R, t, age);
  else L = thunder(p, r, ed, R, t, age);
#elif GROUP == 1
  if (uSkin == 4) L = acid(p, ed, t, age);
  else if (uSkin == 5) L = cloudy(p, ed, R, t, age, vec2(0.1, -0.06), 0.66, mix(uD, uC, 0.5), uL * 0.9 + uC * 0.15, uD * 0.6, 0.7);
  else if (uSkin == 6) L = necrotic(p, r, ed, R, t, age);
  else L = radiant(p, r, al, ac, ed, R, t, age);
#elif GROUP == 2
  if (uSkin == 8) L = force(p, r, ed, R, t, age);
  else if (uSkin == 9) L = psychic(p, r, ed, R, t, age);
  else if (uSkin == 10) L = cloudy(p, ed, R, t, age, (uShape == 2 ? uDir * 1.4 : vec2(0.07, -0.04)), 0.85, mix(uD, uC, 0.75), vec3(0.98), uD, 0.6);
  else L = nature(p, ed, t, age);
#elif GROUP == 3
  if (uSkin == 12) L = darkness(p, r, ed, R, t, age);
  else if (uSkin == 13) L = arcane(p, r, ed, R, t, age);
  else if (uSkin == 14) L = water(p, r, al, ed, R, t, age);
  else if (uSkin == 15) L = earth(p, r, ed, R, t, age);
  else L = swarm(p, ed, R, t, age);
#endif
  float inside = smoothstep(-0.02, 0.18, ed);
#else
  { // (7 Dec 2026: Cyberpunk RED's areas, in metres along the area)
    vec2 lv = vec2(dot(rel, uDir), dot(rel, vec2(-uDir.y, uDir.x))) * 2.0; vec2 pm = p * 2.0; float edm = ed * 2.0;
    if (uSkin == 17) L = cpFlamer(pm, lv, edm, t, age);
    else if (uSkin == 18) L = cpBurn(pm, lv, edm, t, age);
    else if (uSkin == 19) L = cpIncend(pm, lv, edm, t, age);
    else if (uSkin == 20) L = cpCharge(pm, lv, edm, t, age);
    else if (uSkin == 21) L = cpGas(pm, lv, edm, t, age);
    else if (uSkin == 22) L = cpAcid(pm, lv, edm, t, age);
    else L = cpSonic(pm, lv, edm, t, age);
  }
  float inside = smoothstep(-0.02, 0.05, ed); // (they reach their edge, as in the mock-ups)
#endif
  if (uPass == 0) {
    float a = sat(L.body.a) * inside * uA;
    o = vec4(L.body.rgb, a);
  } else {
    vec3 e = max(L.light, 0.0) * inside * uA;
    float m = max(max(e.r, e.g), max(e.b, 1e-4));
    o = vec4(e / m, min(1.0, m)); // (straight alpha: drawn with 'lighter' it adds e, up to white)
  }
}`;

  const stats = { drawn: 0, px: 0, why: '' };
  let gl = null; let groups = []; let canvas = null; let buf = null;
  // Second Builder (second-spell-warmup): the program is built without making the window wait. Built on the first
  // spell, on Windows it held the GM window for about ten seconds (DirectX translates this big program slowly). Now
  // warm() starts it while the start screen shows (KHR_parallel_shader_compile: the graphics process builds it, the
  // window goes on); until it is ready every spell is drawn the old way. Software graphics, no WebGL 2, a graphics
  // card too slow for it (timed once when built) or the GM's switch in Options → Performance: the old drawing.
  // state: idle → building → ready, or slow / off / failed (all three: the old drawing)
  let state = 'idle'; let soft = false; let off = false; let ext = null; let t0 = 0; let pollT = 0;
  // (7 Dec 2026) Cyberpunk RED's fields: a second program, built once the first is (cp: its gl, program, uniforms, state)
  const cp = { gl: null, prog: null, U: null, fsh: null, state: 'idle', ms: 0, why: '' };
  const FS_CP = FS.replace('#version 300 es\n', '#version 300 es\n#define CPONLY 1\n');
  // Four smaller programs keep the first draw from blocking both screens.
  // Skins 0 to 3, 4 to 7, 8 to 11 and 12 to 16. Cyberpunk stays separate.
  const which = (id) => (id >= 17 ? cp : groups[Math.min(3, id >> 2)]);
  let renderer = ''; let waiters = [];
  const info = { buildMs: 0, testMs: 0, parallel: false };
  const SOFTWARE = /swiftshader|llvmpipe|software|basic render|softpipe/i; // (as trees.js)
  let slowTries = 0; let againT = 0; const TEST = { waits: [5000, 15000, 45000], fakeSlow: 0, follow: true }; // (follow: the TV takes the GM screen's verdict, see done()) // (waits: when a "too slow" is timed again; fakeSlow: the self-test, so many timings come out slow)
  const SLOW_MS = 40; // three looks, each at the most pixels a spell takes (both passes): slower than this, the old drawing
  const role = /role=table/.test(location.search) ? 'table' : 'gm';
  const note = (text) => { try { if (window.ts && window.ts.app) window.ts.app('note', { text: `[${role}] spells: ${text}` }).catch(() => {}); } catch { /* */ } };
  // the GM screen tells the main process how far its build is: the TV waits for it (see the end of this file)
  const report = () => { if (role !== 'gm') return; try { if (window.ts && window.ts.app) window.ts.app('spells', { state }).catch(() => {}); } catch { /* */ } };
  function settle() { report(); const w = waiters; waiters = []; for (const f of w) f(status()); }
  function quit(next, why) {
    clearTimeout(pollT);
    state = next; stats.why = String(why || '').slice(0, 300);
    if (next !== 'slow') { gl = null; groups = []; } // (slow: the program stays, Try again times it once more)
    note(`the old drawing (${stats.why})${next === 'slow' && slowTries < TEST.waits.length ? '; timed again shortly' : ''}`);
    settle();
    // Glinn's log, 26 Nov 2026: twice the TV found an RTX 4080 "too slow" (45 and 284 ms a spell, 2 to 6 ms on other
    // days) and drew the spells the old way all session. It is timed the moment the window opens, and that is when the
    // map's pictures go to the graphics card and a drawn map may be painted: the card was busy, not slow. So a verdict
    // of "too slow" is not final at once: it is timed again after 5, 15 and 45 seconds, and the first time it passes
    // the spells are drawn by the card. Nothing waits for that (the old drawing shows meanwhile).
    if (next === 'slow' && slowTries < TEST.waits.length) {
      clearTimeout(againT);
      againT = setTimeout(() => { if (state === 'slow' && gl && !off) { state = 'building'; report(); timeIt(); } }, TEST.waits[slowTries++]);
    }
  }
  function begin() {
    if (state !== 'idle') return;
    try {
      canvas = document.createElement('canvas');
      canvas.width = 256; canvas.height = 256;
      gl = canvas.getContext('webgl2', { premultipliedAlpha: false, alpha: true, antialias: false, preserveDrawingBuffer: true, depth: false, stencil: false, failIfMajorPerformanceCaveat: !soft });
      if (!gl) { quit('off', 'no WebGL 2 with a graphics card'); return; }
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      renderer = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      if (!soft && SOFTWARE.test(renderer)) { quit('off', `software graphics: ${renderer}`); return; }
      ext = gl.getExtension('KHR_parallel_shader_compile'); info.parallel = !!ext;
      const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); return x; };
      t0 = performance.now();
      const vertex = sh(gl.VERTEX_SHADER, VS);
      groups = [0, 1, 2, 3].map((id) => {
        const prog = gl.createProgram();
        const fsh = sh(gl.FRAGMENT_SHADER, FS.replace('#version 300 es\n', '#version 300 es\n#define GROUP ' + id + '\n'));
        gl.attachShader(prog, vertex); gl.attachShader(prog, fsh);
        gl.linkProgram(prog);
        return { prog, fsh, U: {} };
      });
      canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); quit('failed', 'the graphics card reset'); });
      state = 'building'; report();
      pollT = setTimeout(poll, ext ? 50 : 0); // (without the extension the first status waits for the build: once, here)
    } catch (err) { quit('failed', (err && err.message) || err); }
  }
  const NAMES = ['uBox', 'uSkin', 'uKind', 'uN', 'uPass', 'uBurst', 'uShape', 'uQuarter', 'uCirc', 'uPoly', 'uO', 'uDir', 'uCell', 'uT', 'uAge', 'uLevel', 'uA', 'uLen', 'uC', 'uL', 'uD', 'uSeed', 'uEye'];
  function poll() {
    if (state !== 'building' || !gl) return;
    if (ext && groups.some(({ prog }) => !gl.getProgramParameter(prog, ext.COMPLETION_STATUS_KHR))) { pollT = setTimeout(poll, 50); return; }
    try {
      for (const { prog, fsh, U } of groups) {
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getShaderInfoLog(fsh) || gl.getProgramInfoLog(prog) || 'the program did not build');
        for (const n of NAMES) U[n] = gl.getUniformLocation(prog, n);
      }
      buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
      info.buildMs = Math.round(performance.now() - t0);
      buildCP();
      timeIt();
    } catch (err) { quit('failed', (err && err.message) || err); }
  }
  function buildCP() {
    try {
      const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); return x; };
      const p = gl.createProgram(); const a = performance.now(); let f;
      gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, (f = sh(gl.FRAGMENT_SHADER, FS_CP))); gl.linkProgram(p);
      Object.assign(cp, { gl, prog: p, U: null, fsh: f, state: 'building', why: '' });
      const look = () => {
        if (cp.gl !== gl || cp.prog !== p) return;
        if (ext && !gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR)) { setTimeout(look, 50); return; }
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { cp.state = 'failed'; cp.why = gl.getShaderInfoLog(f) || gl.getProgramInfoLog(p) || 'did not build'; return; }
        cp.U = {}; for (const n of [...NAMES, 'uX']) cp.U[n] = gl.getUniformLocation(p, n);
        cp.ms = Math.round(performance.now() - a); cp.state = 'ready';
      };
      setTimeout(look, ext ? 50 : 0);
    } catch (err) { cp.state = 'failed'; cp.why = String((err && err.message) || err); }
  }
  // how long this graphics card takes: three looks, the fastest of two runs each, at a quarter of the most pixels a
  // spell takes (times four). One draw a turn, so the window never waits long even on a very slow card; a first look
  // far too slow ends it at once. (Not on the self-test's software graphics: always slow, they still check the drawing.)
  function timeIt() {
    const side = Math.floor(Math.sqrt(MAXPX / 4)); const px = new Uint8Array(4);
    const skins = [SKIN_IDS.fire ?? 0, SKIN_IDS.cloud ?? 10, SKIN_IDS.water ?? 14];
    const runs = [0, 0, 1, 1, 2, 2]; const best = [Infinity, Infinity, Infinity]; let i = 0;
    const ready = (extra) => {
      state = 'ready'; stats.why = ''; slowTries = 0; clearTimeout(againT);
      note(`drawn by the graphics card (built in ${info.buildMs} ms${info.parallel ? ' in the background' : ''}, ${soft ? 'not timed' : `${info.testMs} ms a spell`}; ${renderer})${extra ? `; ${extra}` : ''}`);
      settle();
    };
    const done = (ms) => {
      if (TEST.fakeSlow > 0) { TEST.fakeSlow--; ms = 999; }
      info.testMs = Math.round(ms * 10) / 10;
      if (ms > SLOW_MS) {
        // Glinn, 27 Nov 2026 (his laptop and TV): the GM screen drew the spells by the graphics card, the TV the old
        // way. Both windows draw on the same graphics card (one graphics process for the whole app), and a spell is
        // drawn at a capped size whatever the screen. But the TV is timed while it paints the map for the table, so
        // its own timing comes out slow on a laptop where the GM screen's did not. The GM screen's verdict counts for
        // the TV too: only when that one is "too slow" as well does the TV draw the old way.
        if (role === 'table' && TEST.follow) {
          const asked = window.ts && window.ts.app ? window.ts.app('spells').catch(() => null) : Promise.resolve(null);
          asked.then((gm) => {
            if (state !== 'building') return;
            if (gm === 'ready') ready(`the TV's own timing (${info.testMs} ms) was taken while it painted the table; the GM screen draws them on this card`);
            else quit('slow', `this graphics card is too slow for it: ${info.testMs} ms a spell`);
          });
          return;
        }
        quit('slow', `this graphics card is too slow for it: ${info.testMs} ms a spell`); return;
      }
      ready();
    };
    if (soft) { done(0); return; }
    let warmGroup = 0;
    const step = () => {
      if (state !== 'building' || !gl) return;
      try {
        // The first draw can still cost much more than a spell. Warm each
        // program on its own turn and let the window keep drawing while it finishes.
        if (warmGroup < groups.length) {
          const skin = warmGroup++ * 4;
          const { prog, U } = which(skin);
          setTest(skin, prog, U);
          paint(64, 64, prog, U);
          const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          if (!fence) throw new Error('could not start the spell timing');
          gl.flush();
          const check = () => {
            if (state !== 'building' || !gl) return;
            const result = gl.clientWaitSync(fence, 0, 0);
            if (result === gl.TIMEOUT_EXPIRED) { pollT = setTimeout(check, 8); return; }
            gl.deleteSync(fence);
            if (result === gl.WAIT_FAILED) { quit('failed', 'could not finish the spell timing'); return; }
            step();
          };
          pollT = setTimeout(check, 8);
          return;
        }
        const k = runs[i++];
        const skin = skins[k];
        const { prog, U } = which(skin);
        setTest(skin, prog, U);
        const a = performance.now();
        paint(side, side, prog, U);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // (waits until the card is done)
        best[k] = Math.min(best[k], (performance.now() - a) * 4);
        if (best[k] > SLOW_MS * 3) { done(best[k]); return; }
        if (i < runs.length) { pollT = setTimeout(step, 0); return; }
        done(Math.max(...best));
      } catch (err) { quit('failed', (err && err.message) || err); }
    };
    step();
  }
  function setTest(skin, prog, U) {
    gl.useProgram(prog);
    gl.uniform4f(U.uBox, 0, 0, 10, 10); gl.uniform1i(U.uSkin, skin); gl.uniform1i(U.uKind, 0); gl.uniform1i(U.uShape, 0); gl.uniform1i(U.uBurst, 0);
    gl.uniform3f(U.uCirc, 5, 5, 5); gl.uniform1i(U.uN, 0); gl.uniform1i(U.uQuarter, 0); gl.uniform2f(U.uO, 5, 5); gl.uniform2f(U.uDir, 1, 0); gl.uniform1f(U.uCell, 1); gl.uniform1f(U.uLen, 5);
    gl.uniform1f(U.uT, 12.3); gl.uniform1f(U.uAge, 4); gl.uniform1f(U.uLevel, 1); gl.uniform1f(U.uA, 1);
    gl.uniform3f(U.uC, 1, 0.5, 0.15); gl.uniform3f(U.uL, 1, 0.85, 0.5); gl.uniform3f(U.uD, 0.3, 0.08, 0.02); gl.uniform2f(U.uSeed, 1.37, 2.11);
  }
  // both passes side by side: body on the left, light on the right (W × H each)
  function paint(W, H, pg, u) {
    if (canvas.width < 2 * W || canvas.height < H) { canvas.width = Math.max(canvas.width, 2 * W); canvas.height = Math.max(canvas.height, H); }
    gl.useProgram(pg);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.viewport(0, 0, W, H);
    gl.uniform1i(u.uPass, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.viewport(W, 0, W, H);
    gl.uniform1i(u.uPass, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
  function status() { return { state, why: stats.why, renderer, buildMs: info.buildMs, testMs: info.testMs, parallel: info.parallel, off, cp: cp.gl === gl ? cp.state : 'idle', cpMs: cp.ms, cpWhy: cp.why }; }
  // (7 Dec 2026) and until Cyberpunk's program is built too (tests)
  const warmCP = () => warm().then(() => new Promise((res) => { const k = () => (cp.gl === gl && cp.state === 'building' ? setTimeout(k, 100) : res(status())); k(); }));
  // start building (if not yet) and wait until it is ready or given up
  function warm() {
    begin();
    if (state !== 'building') return Promise.resolve(status());
    return new Promise((res) => waiters.push(res));
  }
  // Options → Performance: time it once more (after "too slow"), or try again after a failure
  function retry() {
    if (state === 'slow' && gl) { clearTimeout(againT); slowTries = 0; state = 'building'; timeIt(); return warm(); } // (asked by hand: it gets its three more tries again)
    if (state === 'building') return warm();
    clearTimeout(againT); slowTries = 0;
    state = 'idle'; gl = null; groups = [];
    return warm();
  }
  const rgb = (hex) => { const n = parseInt(String(hex).slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
  const MAXPX = 700000; // (the most pixels one spell takes; bigger ones are drawn coarser and scaled: they are soft anyway)

  // ctx: the 2D spell layer, in map units (its transform); sp: the spell; tpl: Geom.template; sk: skinOf(sp)
  // env: FX.envelope; opts.cell: map units a square
  function draw(ctx, sp, tpl, sk, env, now, opts = {}) {
    if (!(sp.skin in SKIN_IDS) && sp.skin) { /* unknown look: arcane */ }
    if (off) return false;
    if (state === 'idle') begin(); // (Second Builder, second-spell-warmup: never waits for the build)
    if (state !== 'ready') return false;
    const id = SKIN_IDS[FXDATA.lookOf(sp.skin)] ?? 13;
    if (id >= 17 && !(cp.gl === gl && cp.state === 'ready')) return false; // (Cyberpunk's: until their program is built, grenades.js draws them without it)
    const { prog: pg, U } = which(id);
    const m = ctx.getTransform();
    const k = Math.hypot(m.a, m.b); // layer pixels a map unit
    const cell = opts.cell || cellOf(sp, tpl);
    const pad = 0.05 * cell;
    const x0 = tpl.bbox[0] - pad; const y0 = tpl.bbox[1] - pad; const w = tpl.bbox[2] - tpl.bbox[0] + 2 * pad; const hgt = tpl.bbox[3] - tpl.bbox[1] + 2 * pad;
    // Effects quality: High at the layer's own pixels, Medium and Low coarser (the looks are soft, the outline stays sharp)
    const q = opts.quality || 1; const lin = q >= 1 ? 1 : q >= 0.7 ? 0.8 : 0.6;
    let W = Math.max(2, Math.ceil(w * k * lin)); let H = Math.max(2, Math.ceil(hgt * k * lin));
    const over = (W * H) / MAXPX;
    if (over > 1) { const f = Math.sqrt(over); W = Math.ceil(W / f); H = Math.ceil(H / f); }
    gl.useProgram(pg);
    const shape = { sphere: 0, cylinder: 0, aura: 0, cone: 1, line: 2, cube: 3 }[sp.shape] ?? 0;
    const a = ((sp.angle || 0) * Math.PI) / 180;
    gl.uniform4f(U.uBox, x0, y0, w, hgt);
    gl.uniform1i(U.uSkin, id); // (5 Dec 2026: a Remaster name is drawn as its look)
    gl.uniform1i(U.uKind, tpl.kind === 'circle' ? 0 : 1);
    gl.uniform1i(U.uShape, shape);
    gl.uniform1i(U.uQuarter, tpl.quarter ? 1 : 0); // (the PF2 cone: the polygon is an arc of many points; the mask is the slice itself)
    gl.uniform1i(U.uBurst, sp.mode === 'burst' ? 1 : 0);
    if (tpl.kind === 'circle') { gl.uniform3f(U.uCirc, tpl.cx, tpl.cy, tpl.R); gl.uniform1i(U.uN, 0); } else {
      const n = Math.min(4, tpl.poly.length / 2);
      const P = new Float32Array(8); for (let i = 0; i < n * 2; i++) P[i] = tpl.poly[i];
      gl.uniform2fv(U.uPoly, P); gl.uniform1i(U.uN, n); gl.uniform3f(U.uCirc, tpl.cx, tpl.cy, 0);
    }
    gl.uniform2f(U.uO, tpl.origin.x, tpl.origin.y);
    gl.uniform2f(U.uDir, Math.cos(a), Math.sin(a));
    gl.uniform1f(U.uCell, cell);
    const lenSq = tpl.kind === 'circle' ? tpl.R / cell : (sp.size / Geom.unit().cell); // (audit 25 Dec 2026: in squares of the ruleset: under Cyberpunk RED, 2 m, a line's bolt stopped after two fifths of it)
    gl.uniform1f(U.uLen, lenSq);
    gl.uniform1f(U.uT, ((now - (sp.t0 || 0)) / 1000) % 14400 + 7.3); // (M4: a spell's time from its own start, wrapped every four hours: still exact to a millisecond as a 32-bit number; an hour made a long-lasting spell jump once an hour)
    gl.uniform1f(U.uAge, env.tb < 1000 ? env.tb : 1000 + ((env.tb - 1000) % (200 / 7))); // (FX3: the age too stays a small number. Only one look still reads it that late: Force's ripple, fract(age * 0.35 + …), which 200 / 7 seconds leave where it was)
    gl.uniform1f(U.uLevel, env.level);
    gl.uniform1f(U.uA, 1);
    const [c, l, d] = [rgb(sk.c), rgb(sk.l), rgb(sk.d)];
    gl.uniform3f(U.uC, ...c); gl.uniform3f(U.uL, ...l); gl.uniform3f(U.uD, ...d);
    const s = opts.seed || 0;
    gl.uniform2f(U.uSeed, (s % 97) * 1.37, (s % 89) * 2.11);
    { const E = typeof FX === 'object' && FX.riseEye ? FX.riseEye() : null; if (E) gl.uniform3f(U.uEye, E.cx / cell, E.cy / cell, E.eye / cell); else gl.uniform3f(U.uEye, 0, 0, 0); } // (point 14: the table's eye, in squares)
    const X = opts.x; gl.uniform4f(U.uX, X ? X[0] : 0, X ? X[1] : 0, X ? X[2] : 0, X ? X[3] : 0); // (7 Dec 2026: the size of a Cyberpunk RED area, grenades.js)
    const alpha = opts.alpha ?? 1;
    // both passes side by side in one picture, handed to the 2D layer once (what costs most is that hand-over)
    const put = (sx, op) => {
      ctx.save();
      ctx.globalCompositeOperation = op;
      ctx.globalAlpha = alpha;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(canvas, sx, canvas.height - H, W, H, x0, y0, w, hgt);
      ctx.restore();
    };
    paint(W, H, pg, U);
    put(0, 'source-over');
    put(W, 'lighter');
    stats.drawn++; stats.px = W * H;
    return true;
  }
  // a square's size from the spell itself (when the caller does not say): its size in the game's unit (5 ft or 2 m a
  // square, Geom.unit) against its template
  function cellOf(sp, tpl) {
    const C = Geom.unit().cell;
    const ft = Math.max(C, sp.size || C);
    if (tpl.kind === 'circle') return sp.shape === 'aura' ? (tpl.R / (ft / C + 0.5)) : tpl.R / (ft / C);
    const P = tpl.poly; const L = Math.hypot(P[2] - P[0], P[3] - P[1]);
    if (sp.shape === 'cone') return Math.hypot((P[2] + P[4]) / 2 - P[0], (P[3] + P[5]) / 2 - P[1]) / (ft / C);
    return L / (ft / C);
  }
  const supported = () => { begin(); return state === 'ready'; }; // (never waits: warm() does)
  // Second Builder (second-spell-warmup): the GM's switch; tests on software graphics (as Trees.allowSoft)
  const setOff = (v) => { off = !!v; };
  const allowSoft = (v) => { soft = !!v; if (soft && state === 'off') { state = 'idle'; gl = null; groups = []; } return soft; };
  return { draw, supported, stats, SKIN_IDS, cellOf, warm, warmCP, retry, status, setOff, allowSoft, TEST };
})();
// Second Builder (second-spell-warmup): build it from the start, in the background (the start screen waits for it)
// The TV builds the program only once the GM screen's build is over. A build from nothing takes ~20 s on Windows;
// the GM and the TV both building it at the start doubled that, and a TV window closed while its build still ran
// left the next one frozen (invisible, not loading) until the graphics process was done with it. Built once, the
// program is in the graphics process's cache, and the TV's own build takes ~0.1 s. Until then: the old drawing.
if (/role=table/.test(location.search)) {
  const t0 = Date.now();
  const wait = async () => {
    let gm = 'idle'; try { gm = await window.ts.app('spells'); } catch { /* */ }
    if ((gm === 'idle' || gm === 'building') && Date.now() - t0 < 90000) { setTimeout(wait, 1000); return; }
    SpellGL.warm();
  };
  setTimeout(wait, 0);
} else if (!/role=sound/.test(location.search)) setTimeout(() => SpellGL.warm(), 0);
