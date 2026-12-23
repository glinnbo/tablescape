// Flying high (18 Dec 2026, Glinn's mock-up notes/mockups/flying): the map seen from far above. One picture of the
// table, under the travel assets: a land drawn here (or the map's own picture left as it is), the clouds' shadows on
// it, the far shadow of what flies, haze, and two layers of cloud that hang at fixed heights and fall away below as
// the party rises. A thin cloud over the deck now and then lies on a canvas of its own, above the tokens.
//
// The same picture carries the magic glow round a travel asset (18 Dec 2026, the mock-up's second tab; it shows with
// or without Flying high): a halo that hugs the hull's own outline and breathes, rings that leave the hull at each
// pulse, a shimmer that bends what lies below, motes; the light on the hull's edge goes on the canvas above.
//
// The eye is CAM above what flies; the ground lies H = 5 x height further down. Something at the share a of the way up
// looks f = (CAM + H) / (CAM + H (1 - a)) times bigger than the ground and slides past that much faster. A shadow that
// falls the depth D below the eye is CAM / D the size of what throws it and runs off along the sun's way.
//
// Every pattern is a function of the place on the ground alone (the clouds' drift: of the wall clock), so the GM
// screen and the TV show the same land and the same clouds without a word between them, and a place looks the same on
// the way back.
//
// The numbers stay small (CLAUDE.md "Animation"): the place on the ground is taken modulo T squares in the page, in
// doubles, and every noise repeats after T: its lattice is hashed modulo its own whole period, and from one octave to
// the next the lattice is turned and grown by a whole-number matrix, which keeps that period. No raw time reaches the
// card: each drift is wrapped at its noise's period first.
'use strict';

const SkyGL = (() => {
  const T = 16384; // (squares: the land and the clouds repeat after this far)
  const CAM = 2.2; // (how far above what flies the eye is)
  const TAU = Math.PI * 2;
  // each noise's period in cells of its own lattice (its scale is that over T; the mock-up's scales, to the nearest whole period)
  const P0 = 1393; // (the land's heights: 0.085 a square)
  const PER = { warp: 836, wood: 4597, farm: 2647, snow: 12537, town: 5990, sea: 18022, grain: 44237, roof: 73728, c1: 4424, c1b: 16369, c2: 2949, c2b: 10911, wisp: 4096 };
  const f8 = (x) => { const s = x.toFixed(8); return s.includes('.') ? s : `${s}.0`; };
  const sOf = (p) => f8(p / T); const kOf = (p, base) => f8(p / base);
  const MASK_LONG = 768; // (the picture of what flies, for its shadow: the table and half of it again, this many px long)
  const MASK_ROOM = 1.5;
  // the magic glow (the mock-up's measures): a glowing thing's long side is 5.2 of its own units, its outline's field
  // has 3.2 units of room round the picture at 36 px a unit, its own picture (for the light on its edge) 96 px a unit
  const G_UNIT = 5.2; const G_PAD = 3.2; const G_K = 36; const G_HK = 96; const G_M = 4; const G_MAX = 3;
  const hex3 = (c) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(c || '')); const n = m ? parseInt(m[1], 16) : 0x62b8ff; return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
  // how far each cell is from the nearest set one (8SSEDT, two sweeps), in cells
  function edt(set, w, h) {
    const INF = 1e6; const dx = new Float32Array(w * h); const dy = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) { dx[i] = set[i] ? 0 : INF; dy[i] = dx[i]; }
    const cmp = (i, x, y, ox, oy) => { const xx = x + ox; const yy = y + oy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) return; const j = yy * w + xx; if (dx[j] >= INF) return; const cx = dx[j] + ox; const cy = dy[j] + oy; if (cx * cx + cy * cy < dx[i] * dx[i] + dy[i] * dy[i]) { dx[i] = cx; dy[i] = cy; } };
    for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) { const i = y * w + x; cmp(i, x, y, -1, 0); cmp(i, x, y, 0, -1); cmp(i, x, y, -1, -1); cmp(i, x, y, 1, -1); } for (let x = w - 1; x >= 0; x--) cmp(y * w + x, x, y, 1, 0); }
    for (let y = h - 1; y >= 0; y--) { for (let x = w - 1; x >= 0; x--) { const i = y * w + x; cmp(i, x, y, 1, 0); cmp(i, x, y, 0, 1); cmp(i, x, y, -1, 1); cmp(i, x, y, 1, 1); } for (let x = 0; x < w; x++) cmp(y * w + x, x, y, -1, 0); }
    const o = new Float32Array(w * h); for (let i = 0; i < w * h; i++) o[i] = Math.hypot(dx[i], dy[i]); return o;
  }

  const VS = `#version 300 es
in vec2 aP; void main() { gl_Position = vec4(aP, 0.0, 1.0); }`;
  const FS = `#version 300 es
precision highp float; precision highp int;
uniform vec2 uRes; uniform float uPps;   // the picture (px) and a square in it
uniform vec2 uC;                         // the ground under the table's middle (squares, modulo T)
uniform float uHeight, uCover, uGen, uSea, uSpan, uRelief, uNight, uSh;
uniform int uPass;                       // 0: what lies below; 1: the thin cloud over the deck
uniform vec2 uSun; uniform float uSunLow;
uniform vec3 uOn;                        // haze, far shadow, clouds
uniform vec3 uLight, uCloudTint, uHazeCol;
uniform vec2 uD1, uD2, uD3;              // how far each cloud layer has drifted
uniform sampler2D uMask; uniform vec2 uMaskSz; uniform float uLod; // what flies: its picture's box (squares), how fine
uniform uint uSeed;
uniform float uStorm;                    // dark clouds for bad weather (0 to 1)
uniform vec3 uBio[10]; uniform vec4 uBioK; // the land's colours: shallows, deep, surf, beach, lowland, wood, two fields, rock, peak; more wood, how much farmland, where the peaks begin, lava
uniform int uGn;                         // the glows, three at the most
uniform vec4 uGPose[3];                  // its middle (squares from the table's middle), its turn, its unit (squares: a 5.2th of its length)
uniform vec4 uGBox[3];                   // the outline field's box (units), mirrored (-1) or not (1)
uniform vec3 uGCol[3];
uniform vec4 uGPar[3];                   // strength, reach, the pulse's phase, the rings' phase
uniform vec4 uGOpt[3];                   // rings, shimmer, motes, light on the hull
uniform vec4 uGPic[3];                   // the hull picture's box (units), how fine to read it
uniform sampler2D uSdf0, uSdf1, uSdf2;   // how far from each hull (units; under 0: inside)
uniform sampler2D uHull0, uHull1, uHull2; // each hull's own picture
uniform float uSky;                      // Flying high is on (else only the glows)
uniform float uWob, uMote, uWisp;        // the rings' wobble and the motes' clock (wrapped); the thin cloud on
uniform sampler2D uPic; uniform vec4 uPicUv; uniform vec3 uPicOn; // the map's own picture: where the table's middle lies in it and a square's step; there, repeats along x, along y
uniform vec4 uClip; uniform float uFar;      // where the map's own picture ends (squares from the middle); how big what flies is against the mock-up's ship
out vec4 o;
const float CAM = ${f8(CAM)};
float hsh(ivec2 i, int per) {
  uvec2 u = uvec2(i + per * 64) % uint(per);
  uint h = u.x * 0x85ebca6bu + u.y * 0xc2b2ae35u + uSeed * 0x9e3779b9u;
  h ^= h >> 15; h *= 0x2c1b3c6du; h ^= h >> 12; h *= 0x297a2d39u; h ^= h >> 15;
  return float(h >> 8) * (1.0 / 16777216.0);
}
float vn(vec2 p, int per) { vec2 f0 = floor(p); ivec2 i = ivec2(f0); vec2 f = p - f0; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hsh(i, per), hsh(i + ivec2(1, 0), per), f.x), mix(hsh(i + ivec2(0, 1), per), hsh(i + ivec2(1, 1), per), f.x), f.y); }
const mat2 M2 = mat2(2.0, 1.0, -1.0, 2.0); // (whole numbers: turned 27 degrees and 2.24 times finer, and the period holds)
// soft: the finest octaves fade (haze)
float fbm(vec2 p, int per, int oct, float soft) { float a = 0.5, s = 0.0, n = 0.0;
  for (int i = 0; i < 6; i++) { if (i >= oct) break; float w = a * (i >= 3 ? 1.0 - soft * 0.8 : 1.0); s += w * vn(p, per); n += w; p = M2 * p + 11.3; a *= 0.5; }
  return s / n; }
// the land far below, as a map painted from high up would show it: coast, woods, a quilt of fields, towns, hills
vec3 ground(vec2 g, float soft) {
  vec2 q = g * ${sOf(P0)}; q += 0.5 * vec2(fbm(q * ${kOf(PER.warp, P0)} + 3.0, ${PER.warp}, 3, 0.0), fbm(q * ${kOf(PER.warp, P0)} + 9.0, ${PER.warp}, 3, 0.0));
  const float e = 0.04;
  float h = fbm(q, ${P0}, 5, soft), hx = fbm(q + vec2(e, 0.0), ${P0}, 5, soft), hy = fbm(q + vec2(0.0, e), ${P0}, 5, soft);
  vec2 gr = vec2(hx - h, hy - h) / e;
  vec3 c; vec3 em = vec3(0.0);
  if (h < uSea) {
    float d = (uSea - h) / 0.2;
    c = mix(uBio[0], uBio[1], smoothstep(0.0, 0.5, d));
    c += 0.03 * (vn(g * ${sOf(PER.sea)} + vec2(uSh, 0.0), ${PER.sea}) - 0.5) * (1.0 - soft);
    c = mix(c, uBio[2], smoothstep(0.035, 0.0, d) * 0.6);
  } else {
    float el = clamp((h - uSea) / uSpan, 0.0, 1.0);
    float fo = smoothstep(0.45, 0.58, fbm(q * ${kOf(PER.wood, P0)} + 5.0, ${PER.wood}, 4, soft) + uBioK.x);
    float low = smoothstep(0.05, 0.12, el) * (1.0 - smoothstep(0.34, 0.46, el));
    c = mix(uBio[3], uBio[4], smoothstep(0.02, 0.08, el));
    float farm = low * (1.0 - fo) * smoothstep(0.46, 0.58, vn(q * ${kOf(PER.farm, P0)} + 3.0, ${PER.farm})) * uBioK.y;
    vec2 fq = mat2(19.0, 8.0, -8.0, 19.0) * g / 16.0; float fh = hsh(ivec2(floor(fq)), 1024); vec2 fe = abs(fract(fq) - 0.5);
    c = mix(c, mix(uBio[6], uBio[7], fh) * (1.0 - 0.25 * smoothstep(0.42, 0.5, max(fe.x, fe.y))), 0.7 * farm * (1.0 - soft * 0.5));
    c = mix(c, uBio[5], fo * smoothstep(0.04, 0.1, el) * (1.0 - smoothstep(0.5, 0.64, el)));
    c = mix(c, uBio[8], smoothstep(0.5, 0.68, el));
    float pk = smoothstep(uBioK.z, uBioK.z + 0.1, el + 0.06 * vn(q * ${kOf(PER.snow, P0)}, ${PER.snow}));
    c = mix(c, uBio[9], pk);
    c *= 0.95 + 0.1 * vn(g * ${sOf(PER.grain)}, ${PER.grain});
    c *= clamp(0.84 + dot(gr, uSun) * uRelief * (0.25 + 1.2 * smoothstep(0.2, 0.7, el)), 0.42, 1.4);
    float town = farm * smoothstep(0.55, 0.75, vn(q * ${kOf(PER.town, P0)} + 40.0, ${PER.town}));
    ivec2 ti = ivec2(floor(g * ${sOf(PER.roof)})); float sp = step(0.5, hsh(ti + 9, ${PER.roof})) * town;
    c = mix(c, vec3(0.72, 0.50, 0.40), sp * 0.85);
    em = vec3(1.0, 0.74, 0.38) * sp * uNight * (0.5 + 0.5 * hsh(ti + 2, ${PER.roof}));
    if (uBioK.w > 0.0) { // (lava: glowing veins in the dark rock of the heights, along the lines of a noise)
      float lv = uBioK.w * smoothstep(uBioK.z - 0.2, uBioK.z + 0.05, el) * (1.0 - smoothstep(0.0, 0.06, abs(vn(q * ${kOf(PER.town, P0)} + 17.0, ${PER.town}) - 0.5)));
      c = mix(c, vec3(0.30, 0.07, 0.03), lv); em += vec3(1.0, 0.40, 0.07) * lv * (0.7 + 0.5 * vn(g * ${sOf(PER.grain)} + 7.0, ${PER.grain})); }
  }
  return c * uLight + em;
}
float cloudD(vec2 q, int per, float k, int perb) { return fbm(q, per, 4, 0.0) + (fbm(q * k + 4.0, perb, 3, 0.0) - 0.5) * 0.2; }
float cloudA(vec2 q, float cover, int per, float k, int perb) { float th = mix(0.68, 0.45, cover); return smoothstep(th, th + 0.1, cloudD(q, per, k, perb)); }
// a cloud seen from above: its light (the side to the sun bright, its thick middle a little grey) and how thick
vec2 cloudL(vec2 q, float cover, int per, float k, int perb) { float d = cloudD(q, per, k, perb); float th = mix(0.68, 0.45, cover); float a = smoothstep(th, th + 0.1, d);
  float d2 = cloudD(q - uSun * 0.16, per, k, perb); return vec2(clamp(0.9 + (d - d2) * 4.2, 0.5, 1.14) * (1.0 - mix(0.12, 0.45, uStorm) * smoothstep(th + 0.1, th + 0.3, d)), a); }
// the shadow of what flies on something below: smaller (s) and off to the side (off) the further down
float shadowAt(vec2 p, vec2 off, float s, float lod) { vec2 uv = ((p - off) / s) / uMaskSz + 0.5;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return 0.0; return textureLod(uMask, uv, max(0.0, lod + uLod)).a; }
float lum(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
// a place in a glowing thing's own frame (units; its picture's axes)
vec2 gLocal(int i, vec2 p) { vec2 q = p - uGPose[i].xy; float c = cos(uGPose[i].z), s = sin(uGPose[i].z); vec2 l = vec2(c * q.x + s * q.y, -s * q.x + c * q.y) / uGPose[i].w; l.x *= uGBox[i].z; return l; }
float sdfTex(int i, vec2 uv) { if (i == 0) return textureLod(uSdf0, uv, 0.0).r; if (i == 1) return textureLod(uSdf1, uv, 0.0).r; return textureLod(uSdf2, uv, 0.0).r; }
float hullA(int i, vec2 l) { vec2 uv = l / uGPic[i].xy + 0.5; float lod = uGPic[i].z; if (i == 0) return textureLod(uHull0, uv, lod).a; if (i == 1) return textureLod(uHull1, uv, lod).a; return textureLod(uHull2, uv, lod).a; }
// how far outside the hull (units; under 0: inside)
float sdfAt(int i, vec2 l) { vec2 uv = l / uGBox[i].xy + 0.5; vec2 cl = clamp(uv, 0.0, 1.0); return sdfTex(i, cl) + length((uv - cl) * uGBox[i].xy); }
// what lies below at p (squares from the table's middle): the land or only what the height adds, the shadows, haze, the clouds
void below(vec2 p, float H, float dg, inout vec3 c, inout float A) {
  float hz = uOn.x * (1.0 - exp(-H * 0.32)) * 0.46;
  if (uGen > 0.5) { c = ground(p + uC, hz); A = 1.0; }
  const float c1 = 0.2, c2 = 0.5;   // where the two cloud layers hang (on Height)
  float v1 = uOn.z * smoothstep(c1 + 0.02, c1 + 0.14, uHeight), v2 = uOn.z * smoothstep(c2 + 0.02, c2 + 0.14, uHeight);
  float a1 = clamp(c1 / max(uHeight, 0.001), 0.0, 1.0), a2 = clamp(c2 / max(uHeight, 0.001), 0.0, 1.0);
  float gS = CAM / dg;              // how small things on the ground look against what flies
  // the clouds' shadows on the land (their own size there, not the clouds' on the screen: they hang nearer)
  float sh = 0.0;
  if (v1 > 0.0) sh = max(sh, v1 * cloudA((p - uSun * H * a1 * uSunLow * gS * 3.0 + uC) * ${sOf(PER.c1)} + uD1, uCover, ${PER.c1}, ${kOf(PER.c1b, PER.c1)}, ${PER.c1b}));
  if (v2 > 0.0) sh = max(sh, v2 * cloudA((p - uSun * H * a2 * uSunLow * gS * 3.0 + uC) * ${sOf(PER.c2)} + uD2, uCover * 0.8, ${PER.c2}, ${kOf(PER.c2b, PER.c2)}, ${PER.c2b}));
  float k = (1.0 - mix(0.42, 0.6, uStorm) * sh) * (1.0 - 0.2 * uStorm * uOn.z);
  // the far shadow of what flies, on the land: much smaller than on the clouds, the land is far further down (Glinn,
  // 18 Dec 2026); just above the ground it is still the flyer's size
  if (uOn.y > 0.0) { float sm = mix(1.0, 0.36, smoothstep(0.0, 0.35, uHeight));
    k *= 1.0 - uOn.y * (0.62 - 0.2 * uHeight) * shadowAt(p, uSun * H * uSunLow * gS * 3.0 * uFar, gS * sm, 1.0 + 2.0 * uHeight - log2(sm)); }
  c *= k; A = 1.0 - k * (1.0 - A);
  c = uHazeCol * hz + c * (1.0 - hz); A = hz + A * (1.0 - hz);
  // the low layer, then the high one: nearer, so bigger and faster than the land
  if (v1 > 0.0) { float dl = CAM + H * (1.0 - a1); float f = dg / dl; vec2 kk = cloudL((p / f + uC) * ${sOf(PER.c1)} + uD1, uCover, ${PER.c1}, ${kOf(PER.c1b, PER.c1)}, ${PER.c1b});
    float lt = smoothstep(0.55, 1.1, kk.x); vec3 cc = uCloudTint * mix(mix(vec3(0.62, 0.68, 0.82), vec3(1.06), lt), mix(vec3(0.08, 0.09, 0.12), vec3(0.34, 0.36, 0.42), lt), uStorm); float s = CAM / dl; cc *= 1.0 - uOn.y * 0.4 * shadowAt(p, uSun * H * (1.0 - a1) * uSunLow * s * 3.0 * uFar, s, 1.0 + 2.0 * uHeight * (1.0 - a1));
    cc = mix(cc, uHazeCol, hz * (1.0 - a1) * 0.7); float a = kk.y * v1 * mix(0.94, 0.985, uStorm); c = cc * a + c * (1.0 - a); A = a + A * (1.0 - a); }
  if (v2 > 0.0) { float dl = CAM + H * (1.0 - a2); float f = dg / dl; vec2 kk = cloudL((p / f + uC) * ${sOf(PER.c2)} + uD2, uCover * 0.8, ${PER.c2}, ${kOf(PER.c2b, PER.c2)}, ${PER.c2b});
    float lt = smoothstep(0.55, 1.1, kk.x); vec3 cc = uCloudTint * mix(mix(vec3(0.64, 0.70, 0.84), vec3(1.08), lt), mix(vec3(0.10, 0.11, 0.14), vec3(0.39, 0.41, 0.47), lt), uStorm); float s = CAM / dl; cc *= 1.0 - uOn.y * 0.45 * shadowAt(p, uSun * H * (1.0 - a2) * uSunLow * s * 3.0 * uFar, s, 0.8 + 1.6 * uHeight * (1.0 - a2));
    cc = mix(cc, uHazeCol, hz * (1.0 - a2) * 0.5); float a = kk.y * v2 * mix(0.96, 0.99, uStorm); c = cc * a + c * (1.0 - a); A = a + A * (1.0 - a); }
  c = min(c, vec3(A));
}
void main() {
  vec2 fc = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 p = (fc - 0.5 * uRes) / uPps; // (squares from the table's middle: the eye is over it)
  float H = uHeight * 5.0; float dg = CAM + H;
  bool inPic = !(p.x < uClip.x || p.y < uClip.y || p.x > uClip.z || p.y > uClip.w);
  // the glows: how far from each hull, where its rings are, and how its shimmer bends what lies below
  float gd[3]; float gsd[3]; float gph[3]; float gfall[3]; vec2 gloc[3]; vec2 bend = vec2(0.0);
  for (int i = 0; i < 3; i++) {
    gd[i] = 1e3; gsd[i] = 1e3; gph[i] = 0.0; gfall[i] = 0.0; gloc[i] = vec2(0.0);
    if (i >= uGn) continue;
    vec2 l = gLocal(i, p); gloc[i] = l; float reach = uGPar[i].y;
    vec2 far = abs(l) - uGBox[i].xy * 0.5; if (max(far.x, far.y) > 4.0 * reach + 1.0) continue; // (too far off to show)
    float sd = sdfAt(i, l); float d = max(sd, 0.0);
    float lam = 0.5 + 0.4 * reach; float wob = vn(l * 1.3 + uWob, 64) - 0.5;
    float ph = (d + wob * 0.34) / lam - uGPar[i].w; float fall = exp(-d / (0.95 * reach + 0.05));
    gd[i] = d; gsd[i] = sd; gph[i] = ph; gfall[i] = fall;
    if (uGOpt[i].y > 0.0 && uPass == 0) { const float e = 0.07; vec2 gr = vec2(sdfAt(i, l + vec2(e, 0.0)) - sdfAt(i, l - vec2(e, 0.0)), sdfAt(i, l + vec2(0.0, e)) - sdfAt(i, l - vec2(0.0, e)));
      gr = gr / max(length(gr), 1e-4); gr.x *= uGBox[i].z; float cs = cos(uGPose[i].z), sn = sin(uGPose[i].z); gr = vec2(cs * gr.x - sn * gr.y, sn * gr.x + cs * gr.y);
      bend += gr * sin(6.2832 * ph) * 0.16 * uGPose[i].w * min(uGPar[i].x, 1.5) * fall * smoothstep(0.0, 0.25, d); }
  }
  if (uPass == 1) { // the canvas above the tokens: a thin cloud over the deck now and then, the glow's light on the hull's edge
    vec3 c = vec3(0.0); float A = 0.0;
    if (uWisp > 0.0 && uSky > 0.5 && inPic) { float f = dg / (CAM - 0.7); vec2 q = (p / f + uC) * vec2(${sOf(8192)}, ${sOf(20480)}) + uD3;
      float a = smoothstep(0.52, 0.85, fbm(q, ${PER.wisp}, 4, 0.0)) * 0.5; c = uCloudTint * mix(1.02, 0.42, uStorm) * a; A = a; }
    for (int i = 0; i < 3; i++) { if (i >= uGn || uGOpt[i].w <= 0.0 || gsd[i] > 0.2) continue;
      float pulse = 0.5 + 0.5 * sin(uGPar[i].z);
      c += uGCol[i] * hullA(i, gloc[i]) * uGPar[i].x * exp(min(gsd[i], 0.0) / 0.11) * (0.35 + 0.45 * pulse); }
    o = vec4(min(c, vec3(1.0)), A); return;
  }
  vec3 c = vec3(0.0); float A = 0.0; // (over the map's own picture: only what the height adds)
  // the map's own picture under a shimmer: as much brighter or darker as the picture a little aside is (the wake's way)
  if (uGen < 0.5 && uPicOn.x > 0.5 && dot(bend, bend) > 1e-7) {
    vec2 uv = uPicUv.xy + p * uPicUv.zw;
    if ((uPicOn.y > 0.5 || (uv.x > 0.0 && uv.x < 1.0)) && (uPicOn.z > 0.5 || (uv.y > 0.0 && uv.y < 1.0))) {
      float la = lum(textureLod(uPic, uv, 1.0).rgb); float lb = lum(textureLod(uPic, uv - bend * uPicUv.zw, 1.0).rgb); float kq = clamp((lb + 0.03) / (la + 0.03), 0.4, 1.8);
      if (kq < 1.0) A = 1.0 - kq; else { float a = clamp(la * (kq - 1.0) / (1.0 - la + 0.08), 0.0, 0.7); c = vec3(a); A = a; } }
  }
  if (uSky > 0.5 && inPic) below(p - bend, H, dg, c, A);
  // the glows' light: the halo, the rings, the motes
  for (int i = 0; i < 3; i++) { if (i >= uGn || gd[i] > 900.0) continue;
    float d = gd[i]; float reach = uGPar[i].y; float str = uGPar[i].x; float pulse = 0.5 + 0.5 * sin(uGPar[i].z);
    float halo = exp(-d / (0.4 * reach + 0.03)) * (0.45 + 0.55 * pulse);
    float ring = pow(0.5 + 0.5 * cos(6.2832 * gph[i]), 5.0) * gfall[i] * smoothstep(0.03, 0.3, d) * uGOpt[i].x * (0.65 + 0.35 * pulse);
    float m = 0.0;
    if (uGOpt[i].z > 0.0) { for (int j = 0; j < 2; j++) { vec2 q = gloc[i] * (4.0 + 3.0 * float(j)) + 17.0 * float(j); vec2 f0 = floor(q); ivec2 ii = ivec2(f0); vec2 f = q - f0; float h1 = hsh(ii + 3, 4096), h2 = hsh(ii + 7, 4096);
        float life = fract(uMote * (2.0 + floor(h2 * 2.999)) + h1); vec2 cc = vec2(0.3 + 0.4 * h1, 0.3 + 0.4 * h2) + (life - 0.5) * 0.3 * vec2(cos(h1 * 6.2832), sin(h1 * 6.2832));
        m += smoothstep(0.1, 0.0, length(f - cc)) * sin(life * 3.1416) * step(0.5, hsh(ii + 1, 4096)); }
      m *= exp(-d / (0.6 * reach + 0.05)); }
    float gA = (halo * 0.9 + ring * 0.6) * str; float mx = clamp(gA * 0.85, 0.0, 0.92);
    c = uGCol[i] * 1.05 * mx + c * (1.0 - mx); A = mx + A * (1.0 - mx);
    c += uGCol[i] * (gA * 0.45 + m * 1.2 * min(str, 1.4)); // (light added on top: more colour than cover)
  }
  o = vec4(min(c, vec3(1.0)), A);
}`;

  // the mock-up's three lights, and between them by how dark the map is. The map's own darkness lies over this layer
  // too, so the night here is cool, not dark
  const LOOKS = [
    { sun: [0.62, 0.78], low: 0.75, light: [1, 1, 1], cloud: [1, 1, 1], haze: [0.68, 0.78, 0.88], relief: 2.2 },
    { sun: [0.86, 0.5], low: 1.5, light: [1.02, 0.82, 0.66], cloud: [1.0, 0.88, 0.8], haze: [0.84, 0.7, 0.66], relief: 3.2 },
    { sun: [0.5, 0.86], low: 0.8, light: [0.78, 0.86, 1], cloud: [0.8, 0.86, 1], haze: [0.5, 0.58, 0.78], relief: 1.6 },
  ];
  // the landmasses (map.sky.land): coast, islands, mountains, inland (a lake now and then), open sea (an islet now and
  // then): where the sea ends, how high the land goes
  const SEA = [0.5, 0.57, 0.41, 0.27, 0.66]; const SPAN = [0.42, 0.34, 0.25, 0.55, 0.3];
  // the biomes (map.sky.biome): green, desert, snow, jungle, volcanic. c: shallows, deep, surf, beach, lowland, wood,
  // two fields, rock, peak; k: more wood, how much farmland (and towns), where the peaks begin, lava
  const BIOMES = [
    { c: [[0.20, 0.56, 0.58], [0.04, 0.17, 0.33], [0.82, 0.92, 0.88], [0.80, 0.74, 0.55], [0.38, 0.52, 0.25], [0.13, 0.29, 0.15], [0.46, 0.57, 0.26], [0.74, 0.65, 0.36], [0.48, 0.45, 0.41], [0.94, 0.96, 0.98]], k: [0, 1, 0.76, 0] },
    { c: [[0.22, 0.60, 0.60], [0.05, 0.20, 0.36], [0.90, 0.94, 0.88], [0.93, 0.84, 0.62], [0.86, 0.71, 0.45], [0.70, 0.52, 0.32], [0.50, 0.60, 0.28], [0.80, 0.68, 0.42], [0.66, 0.46, 0.34], [0.84, 0.70, 0.56]], k: [-0.04, 0.3, 0.8, 0] },
    { c: [[0.36, 0.62, 0.70], [0.06, 0.18, 0.30], [0.92, 0.96, 0.99], [0.66, 0.70, 0.74], [0.82, 0.87, 0.93], [0.17, 0.30, 0.30], [0.74, 0.80, 0.88], [0.64, 0.71, 0.79], [0.50, 0.54, 0.61], [0.99, 0.99, 1.0]], k: [0.02, 0.35, 0.6, 0] },
    { c: [[0.16, 0.62, 0.52], [0.03, 0.21, 0.30], [0.84, 0.94, 0.86], [0.88, 0.82, 0.62], [0.27, 0.52, 0.20], [0.06, 0.27, 0.11], [0.36, 0.56, 0.20], [0.58, 0.62, 0.26], [0.40, 0.43, 0.36], [0.62, 0.64, 0.58]], k: [0.06, 0.35, 0.82, 0] },
    { c: [[0.17, 0.36, 0.42], [0.03, 0.10, 0.17], [0.66, 0.70, 0.68], [0.15, 0.14, 0.15], [0.31, 0.28, 0.27], [0.12, 0.11, 0.12], [0.40, 0.33, 0.28], [0.48, 0.42, 0.37], [0.21, 0.18, 0.18], [0.12, 0.10, 0.10]], k: [0, 0.15, 0.55, 1] },
  ];
  const STORM_HAZE = [0.36, 0.39, 0.45];
  const sm = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
  function lookAt(dark) {
    const night = sm(0.5, 0.85, dark); const dusk = sm(0.08, 0.35, dark) * (1 - night); const day = Math.max(0, 1 - dusk - night);
    const w = [day, dusk, night]; const out = { night };
    for (const key of ['sun', 'light', 'cloud', 'haze']) out[key] = LOOKS[0][key].map((_, i) => LOOKS.reduce((s, L, j) => s + L[key][i] * w[j], 0));
    for (const key of ['low', 'relief']) out[key] = LOOKS.reduce((s, L, j) => s + L[key] * w[j], 0);
    const n = Math.hypot(out.sun[0], out.sun[1]) || 1; out.sun = [out.sun[0] / n, out.sun[1] / n];
    return out;
  }
  const wrap = (x, per) => ((x % per) + per) % per;
  const NO_SKY = { h: 0, cover: 0, ground: 'map', land: 0, biome: 0, seed: 0, haze: false, shadow: false, wisps: false, storm: false };

  class Layer {
    constructor(el, onGone, onReady) {
      this.el = el; this.dead = false;
      const gl = el.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false });
      if (!gl) throw new Error('SkyGL: no WebGL 2');
      this.gl = gl;
      this.onLost = (e) => { e.preventDefault(); this.dead = true; if (onGone) onGone(); };
      el.addEventListener('webglcontextlost', this.onLost);
      const ext = gl.getExtension('KHR_parallel_shader_compile');
      const p = gl.createProgram();
      for (const [t, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
        const sh = gl.createShader(t); gl.shaderSource(sh, src); gl.compileShader(sh);
        if (!ext && !gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
        gl.attachShader(p, sh);
      }
      gl.bindAttribLocation(p, 0, 'aP'); gl.linkProgram(p);
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      this.tMask = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.tMask);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      this.maskCv = document.createElement('canvas'); this.maskSig = ''; this.bad = new Set(); this.maskPx = 1;
      // the thin cloud over the deck: a canvas of its own, above the tokens (the view puts it in its place)
      this.wispEl = document.createElement('canvas'); this.wispEl.className = 'sv-sky sv-sky-wisp'; this.wisped = false;
      // the glows: each hull's outline field and picture, its pulse's and rings' clocks; the map's own picture
      this.hulls = new Map(); this.gPh = new Map(); this.gT = null; this.tick = 0; this.pics = new Map();
      this.tNone = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.tNone); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      // Looking up uniforms while the program is linking can stop both windows.
      const finish = () => {
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
        this.p = p; this.U = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
        for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); this.U[a.name] = gl.getUniformLocation(p, a.name); }
        this.pending = false;
      };
      if (!ext) { finish(); return; }
      this.pending = true;
      const poll = () => {
        if (this.dead) return;
        if (!gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR)) { this.poll = setTimeout(poll, 32); return; }
        try { finish(); } catch (err) {
          console.error(err); this.destroy(); if (onGone) onGone(); return;
        }
        if (onReady) onReady();
      };
      this.poll = setTimeout(poll, 0);
    }
    // a glowing thing's outline field (how far from its hull, in its own units; under 0 inside) and its picture, made
    // once for a picture and its shape (g: { img, src, w, h }). A picture that is not ours to read: an oval
    hull(g) {
      const key = `${g.src}|${(g.w / Math.max(1e-6, g.h)).toFixed(3)}`; let e = this.hulls.get(key);
      if (e) { e.used = ++this.tick; return e; }
      const img = g.img; if (img && img.tagName === 'IMG' && !(img.complete && img.naturalWidth > 0)) return null; // (not loaded yet)
      const long = Math.max(g.w, g.h, 1e-6); const pw = (G_UNIT * g.w) / long; const ph = (G_UNIT * g.h) / long;
      const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
      const paint = (c, x, y, w, h, oval) => { const q = c.getContext('2d', { willReadFrequently: true }); if (oval) { q.fillStyle = '#000'; q.beginPath(); q.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, TAU); q.fill(); } else q.drawImage(img, x, y, w, h); return q; };
      const bw = pw + 2 * G_PAD; const bh = ph + 2 * G_PAD; const w = Math.round(bw * G_K); const h = Math.round(bh * G_K);
      let oval = !img || this.bad.has(g.src); let a = null;
      for (let go = 0; go < 2 && !a; go++) { // (a canvas that took a picture not ours stays shut: a new one for the oval)
        try { a = paint(mk(w, h), G_PAD * G_K, G_PAD * G_K, pw * G_K, ph * G_K, oval).getImageData(0, 0, w, h).data; } catch { a = null; this.bad.add(g.src); oval = true; }
      }
      if (!a) return null;
      const ins = new Uint8Array(w * h); const out = new Uint8Array(w * h); let any = 0;
      for (let i = 0; i < w * h; i++) { const on = a[i * 4 + 3] > 127 ? 1 : 0; ins[i] = on; out[i] = 1 - on; any += on; }
      if (!any) return null;
      const dOut = edt(ins, w, h); const dIn = edt(out, w, h); const sd = new Float32Array(w * h); for (let i = 0; i < w * h; i++) sd[i] = (dOut[i] - dIn[i]) / G_K;
      const gl = this.gl; const lin = (min) => { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); };
      const tS = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tS); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, w, h, 0, gl.RED, gl.FLOAT, sd); lin(gl.LINEAR);
      // its own picture, a clear rim round it (beyond its edge: nothing)
      const iw = Math.max(2, Math.round(pw * G_HK)); const ih = Math.max(2, Math.round(ph * G_HK)); const hc = mk(iw + 2 * G_M, ih + 2 * G_M); paint(hc, G_M, G_M, iw, ih, oval);
      const tH = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tH);
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, hc); } catch { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); }
      lin(gl.LINEAR_MIPMAP_LINEAR); gl.generateMipmap(gl.TEXTURE_2D);
      e = { tS, tH, box: [bw, bh], pic: [(pw * hc.width) / iw, (ph * hc.height) / ih], px: hc.width, used: ++this.tick };
      this.hulls.set(key, e);
      if (this.hulls.size > 6) { let old = null; for (const [k, x] of this.hulls) if (!old || x.used < old[1].used) old = [k, x]; gl.deleteTexture(old[1].tS); gl.deleteTexture(old[1].tH); this.hulls.delete(old[0]); }
      return e;
    }
    // the map's own picture, small (a shimmer only asks how bright it is a little aside); one at a time
    picTex(img) {
      const key = img.currentSrc || img.src; if (this.pics.has(key)) return this.pics.get(key);
      if (!img.complete || !img.naturalWidth) return null;
      const gl = this.gl; const k = Math.min(1, 2048 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.max(2, Math.round(img.naturalWidth * k)); c.height = Math.max(2, Math.round(img.naturalHeight * k));
      let t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      try { c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); } catch { gl.deleteTexture(t); t = null; }
      if (t) { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT); gl.generateMipmap(gl.TEXTURE_2D); }
      for (const [k2, x] of this.pics) if (k2 !== key) { if (x) gl.deleteTexture(x); this.pics.delete(k2); }
      this.pics.set(key, t); return t;
    }
    // the picture of what flies, for its far shadow: each picture where it lies on the table (flyers: { img, x, y, w, h,
    // rot, flip }, table px, its middle), drawn small; only when one of them has moved. One that cannot be read: an oval
    mask(flyers, W, H) {
      const sig = `${Math.round(W)}x${Math.round(H)}|${flyers.map((f) => `${f.key}:${f.x.toFixed(1)},${f.y.toFixed(1)},${f.w.toFixed(1)},${f.h.toFixed(1)},${f.rot.toFixed(3)},${f.flip ? 1 : 0},${f.img && f.img.complete && f.img.naturalWidth ? 1 : 0}`).join(';')}`;
      if (sig === this.maskSig) return;
      this.maskSig = sig;
      const gl = this.gl; const c = this.maskCv; const k = MASK_LONG / (Math.max(W, H) * MASK_ROOM);
      const cw = Math.max(2, Math.round(W * MASK_ROOM * k)); const ch = Math.max(2, Math.round(H * MASK_ROOM * k));
      if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
      this.maskPx = k;
      const draw = () => {
        const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cw, ch);
        for (const f of flyers) {
          x.setTransform(k, 0, 0, k, (W * (MASK_ROOM - 1) / 2) * k, (H * (MASK_ROOM - 1) / 2) * k);
          x.translate(f.x, f.y); x.rotate(f.rot); if (f.flip) x.scale(-1, 1);
          const src = f.img ? f.img.currentSrc || f.img.src : '';
          if (f.img && f.img.complete && f.img.naturalWidth > 0 && !this.bad.has(src)) x.drawImage(f.img, -f.w / 2, -f.h / 2, f.w, f.h);
          else { x.fillStyle = '#000'; x.beginPath(); x.ellipse(0, 0, f.w / 2, f.h / 2, 0, 0, TAU); x.fill(); }
        }
      };
      draw();
      gl.bindTexture(gl.TEXTURE_2D, this.tMask);
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); } catch { // (a picture that is not ours to read: ovals for all of them)
        for (const f of flyers) if (f.img) this.bad.add(f.img.currentSrc || f.img.src);
        this.maskCv = document.createElement('canvas'); this.maskCv.width = cw; this.maskCv.height = ch; this.maskSig = ''; this.mask(flyers, W, H); return;
      }
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    // one picture. o: W, H (the table, px), pps (px a square), c (the ground under the table's middle, squares: the
    // place on the map and how far the party has come), t (s), sky (map.sky), dark (the map's darkness), flyers, long
    // (the picture's long side at the most, px), clip (where the map's own picture ends: x0, y0, x1, y1, squares from
    // the table's middle; none: everywhere). sky: none, only the glows. glows: what glows ({ key, img, src, x, y, w, h,
    // rot, flip (table px, its middle, as it lies now), col, str, reach, pulse, rings, shim, motes, rim }, three at the
    // most); pic: the map's own picture for a shimmer ({ img, u0, v0 (the table's middle in it), du, dv (a square), rep })
    // The far shadow runs off as far as what flies is long (the mock-up's ship was 8.4 squares: a hull twice as long
    // would else hide its own shadow)
    frame(o) {
      if (this.dead || this.pending) return;
      const gl = this.gl; const U = this.U; const s = o.sky || NO_SKY; const el = this.el;
      const k = Math.min(1, (o.long || 1600) / Math.max(1, o.W, o.H));
      const w = Math.max(2, Math.round(o.W * k)); const h = Math.max(2, Math.round(o.H * k));
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
      const L = lookAt(o.dark || 0); const pps = o.pps * k;
      const far = s.shadow && o.flyers.length > 0;
      if (far) this.mask(o.flyers, o.W, o.H);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.disable(gl.BLEND); gl.useProgram(this.p);
      gl.uniform2f(U.uC, wrap(o.c[0], T), wrap(o.c[1], T));
      gl.uniform1f(U.uHeight, s.h); gl.uniform1f(U.uCover, s.cover); gl.uniform1f(U.uGen, s.ground === 'gen' ? 1 : 0);
      gl.uniform1f(U.uSea, SEA[s.land] ?? SEA[0]); gl.uniform1f(U.uSpan, SPAN[s.land] ?? SPAN[0]); gl.uniform1f(U.uRelief, L.relief);
      gl.uniform1f(U.uNight, L.night); gl.uniform1f(U.uSh, wrap(o.t * 0.05, PER.sea));
      gl.uniform2f(U.uSun, L.sun[0], L.sun[1]); gl.uniform1f(U.uSunLow, L.low);
      gl.uniform3f(U.uOn, s.haze ? 1 : 0, far ? 1 : 0, s.cover > 0.005 ? 1 : 0);
      const st = s.storm ? 1 : 0; const hz = L.haze.map((x, i) => x + (STORM_HAZE[i] * (0.55 + 0.45 * (1 - L.night)) - x) * 0.7 * st);
      gl.uniform3f(U.uLight, ...L.light); gl.uniform3f(U.uCloudTint, ...L.cloud); gl.uniform3f(U.uHazeCol, ...hz); gl.uniform1f(U.uStorm, st);
      const B = BIOMES[s.biome] || BIOMES[0]; gl.uniform3fv(U['uBio[0]'], B.c.flat()); gl.uniform4f(U.uBioK, ...B.k);
      gl.uniform2f(U.uD1, wrap(o.t * 0.012, PER.c1), wrap(o.t * 0.004, PER.c1));
      gl.uniform2f(U.uD2, wrap(3 + o.t * 0.02, PER.c2), wrap(7 - o.t * 0.005, PER.c2));
      gl.uniform2f(U.uD3, wrap(9 + o.t * 0.05, PER.wisp), 2);
      gl.uniform1ui(U.uSeed, (s.seed >>> 0) + 1);
      const cl = o.clip || [-1e6, -1e6, 1e6, 1e6]; gl.uniform4f(U.uClip, cl[0], cl[1], cl[2], cl[3]);
      gl.uniform1f(U.uFar, Math.min(4, Math.max(0.6, o.flyers.reduce((a, f) => Math.max(a, f.w, f.h), 0) / o.pps / 8.4)));
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tMask); gl.uniform1i(U.uMask, 0);
      gl.uniform2f(U.uMaskSz, (o.W * MASK_ROOM) / o.pps, (o.H * MASK_ROOM) / o.pps);
      gl.uniform1f(U.uLod, Math.log2(Math.max(1e-3, (this.maskPx * o.pps) / 84))); // (the mock-up's ship was 84 px a square)
      gl.uniform1f(U.uSky, o.sky ? 1 : 0); gl.uniform1f(U.uWisp, s.wisps ? 1 : 0);
      // the glows: each one's place, its field and picture, its clocks (added up step by step: a Pulse that changes
      // never multiplies the time)
      const G = []; for (const g of (o.glows || []).slice(0, G_MAX)) { const e = this.hull(g); if (e) G.push([g, e]); }
      const dt = Math.min(0.1, Math.max(0, o.t - (this.gT == null ? o.t : this.gT))); this.gT = o.t;
      const pose = new Float32Array(12); const box = new Float32Array(12); const gpic = new Float32Array(12); const par = new Float32Array(12); const opt = new Float32Array(12); const col = new Float32Array(9);
      let rim = false;
      G.forEach(([g, e], i) => {
        let ph = this.gPh.get(g.key); if (!ph) { ph = { p: 0, r: 0 }; if (this.gPh.size > 32) this.gPh.clear(); this.gPh.set(g.key, ph); }
        const pf = 0.3 * g.pulse; ph.p = (ph.p + dt * TAU * pf) % TAU; ph.r = (ph.r + dt * pf) % 64;
        const unit = Math.max(g.w, g.h) / o.pps / G_UNIT;
        pose.set([(g.x - o.W / 2) / o.pps, (g.y - o.H / 2) / o.pps, g.rot, unit], i * 4);
        box.set([e.box[0], e.box[1], g.flip ? -1 : 1, 0], i * 4);
        gpic.set([e.pic[0], e.pic[1], Math.max(0, Math.log2(e.px / Math.max(1, e.pic[0] * unit * pps * 0.5))), 0], i * 4);
        par.set([g.str * (1 + 0.15 * L.night), g.reach, ph.p, ph.r], i * 4);
        opt.set([g.rings ? 1 : 0, g.shim ? 1 : 0, g.motes ? 1 : 0, g.rim ? 1 : 0], i * 4); col.set(hex3(g.col), i * 3);
        if (g.rim) rim = true;
        gl.activeTexture(gl.TEXTURE1 + i); gl.bindTexture(gl.TEXTURE_2D, e.tS); gl.activeTexture(gl.TEXTURE5 + i); gl.bindTexture(gl.TEXTURE_2D, e.tH);
      });
      for (let i = G.length; i < G_MAX; i++) { gl.activeTexture(gl.TEXTURE1 + i); gl.bindTexture(gl.TEXTURE_2D, this.tNone); gl.activeTexture(gl.TEXTURE5 + i); gl.bindTexture(gl.TEXTURE_2D, this.tNone); }
      gl.uniform1i(U.uGn, G.length); gl.uniform4fv(U['uGPose[0]'], pose); gl.uniform4fv(U['uGBox[0]'], box); gl.uniform4fv(U['uGPic[0]'], gpic); gl.uniform4fv(U['uGPar[0]'], par); gl.uniform4fv(U['uGOpt[0]'], opt); gl.uniform3fv(U['uGCol[0]'], col);
      gl.uniform1i(U.uSdf0, 1); gl.uniform1i(U.uSdf1, 2); gl.uniform1i(U.uSdf2, 3); gl.uniform1i(U.uHull0, 5); gl.uniform1i(U.uHull1, 6); gl.uniform1i(U.uHull2, 7);
      gl.uniform1f(U.uWob, wrap(o.t * 0.21, 64)); gl.uniform1f(U.uMote, wrap(o.t * 0.11, 1));
      const P = o.pic && G.some(([g]) => g.shim) ? o.pic : null; const tP = P ? this.picTex(P.img) : null;
      gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, tP || this.tNone); gl.uniform1i(U.uPic, 4);
      gl.uniform3f(U.uPicOn, tP ? 1 : 0, P && P.rep[0] ? 1 : 0, P && P.rep[1] ? 1 : 0);
      if (tP) gl.uniform4f(U.uPicUv, P.rep[0] ? wrap(P.u0, 1) : P.u0, P.rep[1] ? wrap(P.v0, 1) : P.v0, P.du, P.dv); // (along the way it repeats: only where in the picture, never how many pictures the party has come)
      this.glowN = G.length;
      gl.clearColor(0, 0, 0, 0);
      // the canvas above the tokens first (the thin cloud, a glow's light on its hull), at half the size, and copied to
      // it; then what lies below
      const we = this.wispEl;
      if (s.wisps || rim) {
        const ww = Math.max(2, w >> 1); const wh = Math.max(2, h >> 1);
        if (we.width !== ww || we.height !== wh) { we.width = ww; we.height = wh; }
        gl.viewport(0, 0, ww, wh); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform1i(U.uPass, 1); gl.uniform2f(U.uRes, ww, wh); gl.uniform1f(U.uPps, pps * (ww / w));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        const x = we.getContext('2d'); x.globalCompositeOperation = 'copy'; x.drawImage(el, 0, h - wh, ww, wh, 0, 0, ww, wh); this.wisped = true;
      } else if (this.wisped) { we.getContext('2d').clearRect(0, 0, we.width, we.height); this.wisped = false; }
      gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1i(U.uPass, 0); gl.uniform2f(U.uRes, w, h); gl.uniform1f(U.uPps, pps);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      this.drawn = true;
    }
    clear() {
      if (this.dead || !this.drawn) return; const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); this.drawn = false;
      if (this.wisped) { this.wispEl.getContext('2d').clearRect(0, 0, this.wispEl.width, this.wispEl.height); this.wisped = false; }
    }
    destroy() { clearTimeout(this.poll); this.clear(); for (const e of this.hulls.values()) { this.gl.deleteTexture(e.tS); this.gl.deleteTexture(e.tH); } this.hulls.clear(); this.dead = true; this.el.removeEventListener('webglcontextlost', this.onLost); const x = this.gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
  }
  let can = null;
  function supported() {
    if (can != null) return can;
    try { const c = document.createElement('canvas'); const gl = c.getContext('webgl2'); can = !!gl; const x = gl && gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); } catch { can = false; }
    return can;
  }
  function layer(el, onGone, onReady) { if (!supported()) return null; try { return new Layer(el, onGone, onReady); } catch (err) { console.error(err); return null; } }
  return { supported, layer, lookAt, T, CAM };
})();
if (typeof window !== 'undefined') window.SkyGL = SkyGL;
