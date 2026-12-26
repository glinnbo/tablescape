// The wake on the graphics card (17 Dec 2026, Glinn's wake mock-up 3, notes/mockups/wake). A real wave field round each
// thing that moves on the water: a travel asset on a water motion, a token on painted water. The rule (Glinn): the waves
// are made by the shown shape of the thing, the way it moves and how fast. Its shape (the picture's own outline, a
// token's disc) presses the water where it comes and lets it fall back where it leaves; only that change makes waves,
// so a thing at rest leaves the water still, unless it bobs: then it sends out faint rings. The waves run out by the
// wave equation at the Width's speed: slower than the thing they fall behind it in a V (the slower, the narrower), a
// slow thing makes rings. The water is uneven (the waves run a little faster here, slower there), so the crests bend
// and break up. Foam forms behind and on the back sides, as much as the thing is fast through the water, rides off with
// the water, drifts with the waves and thins into threads and specks over two or three seconds.
//
// (17 Dec 2026, Glinn: "no matter what setting, nothing ripples; take the demo as example") The water is the mock-up's,
// number for number: its outline (as sharp), its push, its waves' speed a step, its calm under the hull, its light. The
// mock-up's boat goes 90 texels a second through the water and its waves 55; only at that pace does its water throw a
// V (measured: at half the pace the waves are a quarter as high, at a quarter gone). A boat on a map goes its own pace
// (Glinn's: 34 texels a second), so each field keeps THE WATER'S OWN TIME (pace): it runs as fast as makes the thing go
// the mock-up's 90 through it, so any speed leaves the mock-up's V. A thing slower than a fifth of that (at rest, on a
// slow current) has its water's time at a fifth, and waves that slow down with it (to three tenths), so a slow thing
// still leaves a small V and a bobbing one rings. The foam fades by the clock on the wall, whatever the water's time.
//
// It lies over the water as it is (the map, the engine's water, the water effects): light and shade of the waves and
// the foam, nothing of the water below drawn again. A thing that lies on painted water makes waves only where water is
// painted (the view's picture of it, wakeWater): the mock-up's waves are high enough to be seen running up the banks. The light on it follows the map's: white by day, warm at dusk, dim
// and cool at night.
//
// One layer per view (a WebGL 2 canvas over the table, under the travel assets). Each thing keeps its own field: two
// half-float textures in a box that lies on the ground, turned to the way (a travel asset: the travel's way; a token:
// the map's axes). The box follows its thing by whole texels, so the waves stay where they were made on the ground.
// A view whose graphics card cannot (no WebGL 2, no float textures) or that is set to Low draws the wake as before
// (scene-view drawWake: puffs of foam on a canvas).
'use strict';

const WakeGL = (() => {
  const FW = 512; const FH = 320; // (a box's field, texels; a boat's hull is at most 125 long in it, as the mock-up's)
  const RATE = 240; // (simulation steps a second of the water's own time)
  const PAD = 1.5; // (a picture's outline has room round it, for the foam's halo)
  const BEND_K = 11; // (how far a wave's slope bends the map under it, texels: the mock-up's)
  const MASK_LONG = 208; const MASK_PX = 1.65; // (an outline's long side, px; the mock-up's outline px a texel: a finer one is read from its smaller copies)
  // the water's own time. V0: the texels a second (of the water's time) a thing goes to leave the mock-up's V; K0: the
  // slowest the water's time runs against the wall's; CMIN: the least the waves slow down with a slow thing; REST: how
  // much harder a thing pushes that only rocks; FALL: how slowly the pace falls when the thing slows (seconds); CALM: the
  // water round a thing at rest calms in about this many seconds by the wall's clock (its own time runs slowly then:
  // the wake it left as it stopped would stand there for a quarter of a minute)
  const K = { V0: 90, K0: 0.2, CMIN: 0.3, REST: 1.5, FALL: 3, CALM: 8 };
  // sp: how fast it goes through the water (texels a second, by the wall's clock); width: its Width (0..2); was: what
  // this gave last time for the same thing, dt seconds ago. Gives the water's pace (clock), the waves' speed (cw, texels
  // a second of the water's time; cq: its share of the Width's speed) and how much the thing is at rest (0..1). The pace
  // rises at once and falls slowly: the wake a thing leaves as it stops runs out at its own speed and is gone in a few
  // seconds, instead of standing there in slow motion
  function pace(sp, width, was, dt) {
    const fall = was && was.clock ? Math.exp(-Math.max(0, dt) / K.FALL) : 0;
    const clock = Math.min(2, Math.max(K.K0, sp / K.V0, fall ? was.clock * fall : 0));
    const q = Math.min(1, sp / clock / K.V0);
    const cq = Math.max(K.CMIN, q, fall ? was.cq * fall : 0);
    return { clock, cq, cw: (20 + 35 * width) * cq, rest: 1 - Math.min(1, Math.max(0, (q - 0.15) / 0.45)) };
  }

  // the light version (24 Dec 2026, Glinn's comparison films, at 50 % and 25 %): S: a field of half the texels a side; r:
  // a quarter of the steps; res: the canvases at half the dots; fps: its pictures a second. What is measured in texels or
  // a step in the shaders goes by S and r, so its waves are as high, as wide and as fast; bow: the coarse field loses
  // most of a boat's bow wave, so its front half pushes harder (set by eye). The boxes come in the full field's texels
  const FULL = { S: 1, r: 1, res: 1, fps: 0, bow: 1 }; const LITE = { S: 2, r: 4, res: 0.5, fps: 30, bow: 2.2 };

  const VS_SIM = `#version 300 es
in vec2 aP; void main() { gl_Position = vec4(aP, 0.0, 1.0); }`;
  // the picture of a box: where it lies on the screen (its corner and its two sides, in screen pixels)
  const VS_OUT = `#version 300 es
in vec2 aP; uniform vec2 uO, uU, uV, uRes; out vec2 vUv;
void main() { vUv = aP * 0.5 + 0.5; vec2 s = uO + uU * vUv.x + uV * vUv.y; gl_Position = vec4(s.x / uRes.x * 2.0 - 1.0, 1.0 - s.y / uRes.y * 2.0, 0.0, 1.0); }`;

  // the three shaders for a field Q
  function shaders(Q) {
  const { S, r } = Q; const SW = FW / S; const SH = FH / S;
  const f = (x) => { const t = String(+x.toPrecision(7)); return /[.e]/.test(t) ? t : `${t}.0`; };
  // a brake on a step is a spring too (it takes from the height and from the speed): with fewer steps the two grow apart
  const calm = `(${f(r * r)} * h + ${f(r)} * (hn - h))`;
  const push = ` * ${f(r)}` + (Q.bow === 1 ? '' : ` * (uDisc > 0.5 ? 1.0 : mix(1.0, ${f(Q.bow)}, smoothstep(0.0, 0.5, dot(normalize(loc(p, uNow) + 1e-4), uDir))))`);
  // r: the height now, g: a step ago, b: foam
  const SIM = `#version 300 es
precision highp float;
uniform sampler2D uS, uM; uniform ivec2 uShift; uniform vec2 uWS;
uniform vec4 uNow, uPrev; uniform vec2 uHalf, uHalfP, uDir; uniform float uFlip, uDisc;
uniform float uC2, uDamp, uHeight, uFoam, uSpeed, uT, uBoost, uLod, uFade;
out vec4 o;
const int SW = ${SW}; const int SH = ${SH};
vec4 at(ivec2 p) { ivec2 q = p + uShift; if (q.x < 0 || q.y < 0 || q.x >= SW || q.y >= SH) return vec4(0.0); return texelFetch(uS, q, 0); }
vec4 atF(vec2 p) { vec2 q = p + vec2(uShift); if (q.x < 0.0 || q.y < 0.0 || q.x >= float(SW) || q.y >= float(SH)) return vec4(0.0); return texture(uS, q / vec2(SW, SH)); }
float hsh(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hsh(mod(i, 997.0)), hsh(mod(i + vec2(1, 0), 997.0)), f.x), mix(hsh(mod(i + vec2(0, 1), 997.0)), hsh(mod(i + vec2(1, 1), 997.0)), f.x), f.y); }
// the shape it shows, turned and placed (T: its middle, its turn): the picture's outline, or a token's disc. lod 2: a
// soft halo round it
vec2 loc(vec2 p, vec4 T) { vec2 d = p - T.xy; float c = cos(T.z), s = sin(T.z); return vec2(c * d.x + s * d.y, -s * d.x + c * d.y); }
float shapeAt(vec2 p, vec4 T, vec2 hf, float lod) {
  vec2 l = loc(p, T);
  if (uDisc > 0.5) { float r = hf.x; float d = length(l); return lod > 0.0 ? 1.0 - smoothstep(r, r * 1.6, d) : 1.0 - smoothstep(r - 1.0, r + 1.0, d); }
  vec2 uv = l / (2.0 * hf * ${PAD}) + 0.5; if (uFlip > 0.5) uv.x = 1.0 - uv.x;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return 0.0; return textureLod(uM, uv, lod + uLod).a; }
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy); vec2 p = vec2(ip) + 0.5;
  vec2 wp = (p + uWS) * ${f(S)}; // (where on the water itself: it stays with the ground)
  vec4 s = at(ip); float h = s.r, hp = s.g;
  float e = at(ip + ivec2(1, 0)).r, w = at(ip - ivec2(1, 0)).r, n = at(ip + ivec2(0, 1)).r, so = at(ip - ivec2(0, 1)).r;
  float lap = e + w + n + so - 4.0 * h;
  // uneven water: the waves run a little faster here, slower there, so the crests bend and break up
  float cv = 0.6 + 0.8 * (vn(wp / 21.0) * 0.6 + vn(wp / 7.5 + 7.0) * 0.4);
  float hn = 2.0 * h - hp + uC2 * cv * lap;
  hn -= (1.0 - uDamp) * ${calm}; // (uDamp: one full step's)
  hn = mix(hn, (e + w + n + so) * 0.25, ${f(0.003 * r)}); // (the finest ripples die first)
  // the shape: where it comes the water is pushed aside, where it leaves the water falls back; only the change makes waves
  float mN = shapeAt(p, uNow, uHalf, 0.0), mP = shapeAt(p, uPrev, uHalfP, 0.0);
  // (uBoost: a thing that only rocks pushes harder, K.REST)
  hn += (mP - mN) * uHeight * uBoost${push} * (0.75 + 0.5 * vn(wp / 5.0 + uT * 0.7));
  hn -= mN * 0.03 * ${calm}; // (under the hull the water is calm)
  // foam: it rides on the water, pushed along by the waves (down their slopes), stirred by a slow swirl; it spreads and thins
  vec2 g = vec2(e - w, n - so);
  float sa = 6.2832 * vn(wp / 45.0 + uT * 0.06);
  vec2 v = clamp(-g * (${f((0.18 * r) / S / S)} / max(uHeight, 0.02)) + vec2(cos(sa), sin(sa)) * ${f((0.012 * r) / S)}, ${f((-0.35 * r) / S)}, ${f((0.35 * r) / S)});
  float fb = atF(p - v).b;
  float fa = (at(ip + ivec2(1, 0)).b + at(ip - ivec2(1, 0)).b + at(ip + ivec2(0, 1)).b + at(ip - ivec2(0, 1)).b) * 0.25;
  fb = mix(fb, fa, ${f((0.02 * r) / S / S)});
  // new foam: behind the shape most, on its back sides some, a touch at the bow; as much as it is fast through the water
  vec2 l = loc(p, uNow);
  float halo = max(shapeAt(p, uNow, uHalf, ${f(3 - S)}), shapeAt(p, uNow, uHalf, ${f(4 - S)}) * 0.8);
  float rim = smoothstep(0.04, 0.3, halo) * (1.0 - smoothstep(0.25, 0.55, mN));
  float ahead = dot(normalize(l + 1e-4), uDir);
  float gen = rim * (smoothstep(0.35, 0.95, -ahead) + smoothstep(0.05, 0.45, -ahead) * (1.0 - smoothstep(0.6, 0.95, -ahead)) * 0.5 + smoothstep(0.6, 0.95, ahead) * 0.08) * smoothstep(0.1, 0.9, uSpeed) * ${f(0.05 * r)};
  gen += smoothstep(${f(1.5 * S)}, ${f(3 * S)}, length(g) / max(uHeight, 0.02)) * ${f(0.004 * r)}; // (and on crests grown steep)
  float f = fb * uFade + gen * uFoam * (0.5 + hsh(floor(wp) + floor(uT * 7.0)));
  // the box's edges take the waves away
  float edge = smoothstep(0.0, ${f(10 / S)}, p.x) * smoothstep(0.0, ${f(10 / S)}, float(SW) - p.x) * smoothstep(0.0, ${f(10 / S)}, p.y) * smoothstep(0.0, ${f(10 / S)}, float(SH) - p.y);
  o = vec4(hn * mix(${f(0.97 ** r)}, 1.0, edge), h * mix(${f(0.97 ** r)}, 1.0, edge), clamp(f, 0.0, 1.4), 0.0);
}`;

  // the picture: the waves' light and shade and the lace of foam, over the water as it is (premultiplied: nothing where
  // the water is calm)
  const OUT = `#version 300 es
precision highp float;
in vec2 vUv; uniform sampler2D uS; uniform float uK; // (uK: how far the time is past the last step but one, 0..1)
uniform vec2 uWS; uniform float uT, uAng, uA; uniform vec3 uSun; uniform float uDark; uniform vec4 uEdge;
uniform sampler2D uW; uniform vec2 uW0, uWu, uWv; uniform float uClip; // (the painted water: its picture, where the box lies on it, how much it holds the waves)
out vec4 o;
const vec2 SS = vec2(${SW}.0, ${SH}.0);
float hash(vec2 p) { p = mod(p, 1000.0); p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + 17.1; a *= 0.5; } return s / 0.9375; }
void over(inout vec4 c, vec3 col, float a) { a = clamp(a, 0.0, 1.0); c = vec4(col * a + c.rgb * (1.0 - a), a + c.a * (1.0 - a)); }
float ht(vec2 p) { vec2 q = texture(uS, p / SS).rg; return mix(q.g, q.r, uK); }
void main() {
  vec2 sp = vUv * SS;
  vec4 s = texture(uS, sp / SS);
  float hx = ht(sp + vec2(1.0, 0.0)) - ht(sp - vec2(1.0, 0.0));
  float hy = ht(sp + vec2(0.0, 1.0)) - ht(sp - vec2(0.0, 1.0));
  float ca = cos(uAng), sa = sin(uAng);
  vec2 slope = vec2(ca * hx - sa * hy, sa * hx + ca * hy) * ${f(0.9 / S)}; // (turned as the box lies on the screen; the mock-up's 0.9)
  vec2 world = (sp + uWS) * ${f(S)};
  // the mock-up's light, from the top left: faces turned away go dark (what lies under them, by up to 0.45), faces
  // turned to it catch the light (added on top, so alpha stays the shade's), a faint sheen where the water moves
  vec2 L = normalize(vec2(-0.6, -0.8)); float lit = dot(slope, L);
  vec4 c = vec4(uSun * (pow(clamp(lit * 1.6, 0.0, 1.0), 1.4) * 0.55 + smoothstep(0.02, 0.12, length(slope)) * 0.04), clamp(-lit * 2.0, 0.0, 0.45));
  // foam: lace whose holes grow as it thins, until threads and specks are left; bent by the waves, drifting
  float f = s.b;
  if (f > 0.01) {
    vec2 q = (world + slope * 7.0) * 0.18;
    float lace = fbm(q + vec2(uT * 0.13, uT * 0.05)) * 0.65 + fbm(q * 3.1 + 7.0 - vec2(uT * 0.2, uT * 0.31)) * 0.35;
    float fc = min(sqrt(min(f, 1.0)), 0.82); float a = smoothstep(0.98 - fc * 0.62, 1.02 - fc * 0.48, lace) * min(1.0, f * 4.0);
    over(c, mix(vec3(0.93, 0.95, 0.95), uSun, 0.15) * (1.0 - uDark * 0.6), a * 0.9);
  }
  // the box's edges: the wake thins out to them (uEdge: how far in from the back, the front, the two sides)
  float edge = smoothstep(0.0, uEdge.x, vUv.x) * smoothstep(1.0, 1.0 - uEdge.y, vUv.x) * smoothstep(0.0, uEdge.z, vUv.y) * smoothstep(1.0, 1.0 - uEdge.w, vUv.y);
  float wet = mix(1.0, textureLod(uW, uW0 + sp.x * uWu + sp.y * uWv, 2.0).a, uClip); // (its soft copy: the waves thin out to the bank)
  o = c * edge * uA * wet;
}`;

  // (17 Dec 2026, Glinn: "make it like the demo") the map under the water, bent by the waves: how much brighter or darker
  // the map picture is where a wave tilts the view (looked at a little aside, down its slope) than straight down. It
  // goes on a canvas of its own set to overlay (0.5: nothing changes), so whatever lies on the map there (painted water
  // too) brightens and darkens with the stones below as the waves pass. Boxes over each other multiply.
  const BEND = `#version 300 es
precision highp float;
in vec2 vUv; uniform sampler2D uS, uG; uniform float uK;
uniform vec2 uUv0, uDu, uDv, uRep; uniform float uBend, uA; uniform vec4 uEdge;
uniform sampler2D uW; uniform vec2 uW0, uWu, uWv; uniform float uClip;
out vec4 o;
const vec2 SS = vec2(${SW}.0, ${SH}.0);
float ht(vec2 p) { vec2 q = texture(uS, p / SS).rg; return mix(q.g, q.r, uK); }
void main() {
  vec2 sp = vUv * SS;
  float hx = ht(sp + vec2(1.0, 0.0)) - ht(sp - vec2(1.0, 0.0));
  float hy = ht(sp + vec2(0.0, 1.0)) - ht(sp - vec2(0.0, 1.0));
  vec2 uv = uUv0 + sp.x * uDu + sp.y * uDv;
  vec2 off = (hx * uDu + hy * uDv) * uBend;
  float inside = 1.0;
  if (uRep.x < 0.5 && (uv.x < 0.0 || uv.x > 1.0)) inside = 0.0;
  if (uRep.y < 0.5 && (uv.y < 0.0 || uv.y > 1.0)) inside = 0.0;
  float la = dot(texture(uG, uv).rgb, vec3(0.3, 0.59, 0.11)); float lb = dot(texture(uG, uv + off).rgb, vec3(0.3, 0.59, 0.11));
  float k = clamp((lb + 0.03) / (la + 0.03), 0.4, 1.8);
  float edge = smoothstep(0.0, uEdge.x, vUv.x) * smoothstep(1.0, 1.0 - uEdge.y, vUv.x) * smoothstep(0.0, uEdge.z, vUv.y) * smoothstep(1.0, 1.0 - uEdge.w, vUv.y);
  float wet = mix(1.0, textureLod(uW, uW0 + sp.x * uWu + sp.y * uWv, 2.0).a, uClip);
  o = vec4(vec3(mix(1.0, k, edge * uA * inside * wet) * 0.5), 1.0); // (halved: the blend doubles it, a colour over 1 would be cut)
}`;
  return { SIM, OUT, BEND };
  }

  // one view's layer: its canvas (the view's), its context, a field for each thing that makes waves now, and the
  // outline of each picture
  class Layer {
    constructor(el, onGone, lite) {
      const Q = this.Q = lite ? LITE : FULL; this.SW = FW / Q.S; this.SH = FH / Q.S; this.RATE = RATE / Q.r; this.wait = 0; this.next = 0;
      this.el = el; this.dead = false; this.F = new Map(); this.masks = new Map();
      const gl = el.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false });
      if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('WakeGL: no WebGL 2 with float textures');
      this.gl = gl;
      this.onLost = (e) => { e.preventDefault(); this.dead = true; clearTimeout(this.groundT); this.F.clear(); this.masks.clear(); if (onGone) onGone(); };
      el.addEventListener('webglcontextlost', this.onLost);
      this.parallel = gl.getExtension('KHR_parallel_shader_compile');
      this.onGone = onGone;
      const { SIM, OUT, BEND } = shaders(Q); this.pSim = this.prog(VS_SIM, SIM); this.pOut = this.prog(VS_OUT, OUT); this.pBend = this.prog(VS_OUT, BEND);
      // the bent map: a canvas of its own under this one, set to overlay (the view puts it in its place: bendEl)
      this.bendEl = document.createElement('canvas'); this.bendEl.className = el.className; this.bendEl.style.mixBlendMode = 'overlay';
      this.grounds = new Map(); this.bent = false;
      this.hold = 20000; this.groundAt = 0; this.groundT = 0; // (how long the map's picture stays after the last wave: letGround)
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      this.none = this.tex1(); // (a disc's: no picture)
    }
    prog(vs, fs) {
      const gl = this.gl; const p = gl.createProgram();
      for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const sh = gl.createShader(t); gl.shaderSource(sh, src); gl.compileShader(sh);
        if (!this.parallel && !gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
        gl.attachShader(p, sh);
      }
      gl.bindAttribLocation(p, 0, 'aP'); gl.linkProgram(p);
      return this.parallel ? { p } : this.uniforms(p);
    }
    uniforms(p) {
      const gl = this.gl;
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const U = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); U[a.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, a.name); }
      return { p, U };
    }
    tex1() { const gl = this.gl; const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); return t; }
    // a picture's outline: its alpha, softened by a pixel as the mock-up's (softer, and the water gives way under the
    // slow edge instead of making waves: three pixels made them a third as high), with room round it for the halo; its
    // long side MASK_LONG px, whichever side that is. A picture that cannot be read (not loaded, or not ours to read):
    // an oval of its shape. px: its width in the outline, for how fine it is against the field
    mask(img, w, h) {
      const key = img ? img.currentSrc || img.src : `oval${Math.round((20 * h) / Math.max(1e-3, w))}`;
      let m = this.masks.get(key); if (m && (m.ok || !img || !(img.complete && img.naturalWidth > 0))) return m; // (audit 25 Dec 2026: its oval is kept until the picture is there; a missing picture made a new texture every frame)
      const gl = this.gl; const tall = h >= w; const sh = Math.max(8, Math.round(MASK_LONG * Math.min(w, h) / Math.max(1e-3, Math.max(w, h))));
      const bw = tall ? sh : MASK_LONG; const bh = tall ? MASK_LONG : sh;
      const c = document.createElement('canvas'); c.width = Math.round(bw * PAD); c.height = Math.round(bh * PAD); const x = c.getContext('2d');
      x.filter = 'blur(1px)';
      const ok = img && img.complete && img.naturalWidth > 0;
      if (ok) x.drawImage(img, (c.width - bw) / 2, (c.height - bh) / 2, bw, bh);
      else { x.fillStyle = '#fff'; x.beginPath(); x.ellipse(c.width / 2, c.height / 2, bw / 2, bh / 2, 0, 0, Math.PI * 2); x.fill(); }
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); } catch { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255])); }
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.generateMipmap(gl.TEXTURE_2D);
      if (m) gl.deleteTexture(m.t); m = { t, ok, px: bw }; this.masks.set(key, m); // (one not loaded yet is read again once it is there)
      return m;
    }
    // the map picture, for the bent map: mipmapped, repeating (travel maps: its copies); one that cannot be read: none
    groundTex(img) {
      const key = img.currentSrc || img.src; if (this.grounds.has(key)) return this.grounds.get(key);
      if (!img.complete || !img.naturalWidth) return null;
      const gl = this.gl; let t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); } catch { gl.deleteTexture(t); t = null; }
      if (t) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
        gl.generateMipmap(gl.TEXTURE_2D);
      }
      for (const [k, x] of this.grounds) if (k !== key) { if (x) gl.deleteTexture(x); this.grounds.delete(k); } // (one map picture at a time)
      this.grounds.set(key, t); return t;
    }
    // (Glinn 25 Dec 2026: the map's picture in full stayed on the graphics card for good, about 350 MB at 8192 x 8192) some
    // 20 seconds after the last wave it goes, the next wave takes it again. One clock that looks when it is due: waves
    // that come and go every few seconds keep the picture. ms: until it looks again
    letGround(ms = this.hold) {
      if (this.groundT) return;
      this.groundT = setTimeout(() => {
        this.groundT = 0; if (this.dead || !this.grounds.size) return;
        const left = this.hold - (performance.now() - this.groundAt); if (left > 0) { this.letGround(left); return; }
        for (const x of this.grounds.values()) if (x) this.gl.deleteTexture(x); this.grounds.clear();
      }, Math.max(20, ms));
    }
    // the painted water's picture (scene-view wakeWater: { cv, ver, x, y, w, h, rep }), sent anew when it was made anew
    waterTex(w) {
      if (!w || !w.cv) return null; const gl = this.gl; const K = this.waterT || (this.waterT = { t: null, ver: null });
      if (K.t && K.ver === w.ver) return K.t;
      if (!K.t) K.t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, K.t);
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, w.cv); } catch { return null; }
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w.rep[0] ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, w.rep[1] ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      gl.generateMipmap(gl.TEXTURE_2D); K.ver = w.ver; return K.t;
    }
    // where a box's field lies on a picture on the ground (R: { x, y, w, h (map inches), rep: [x, y] (it repeats that
    // way) }): its corner and its two sides, as shares of the picture. The box gives tex (map inches a texel), gd (its
    // way on the ground) and fo (how far the water has run: the waves ride on it). A whole number of pictures is taken
    // off here: the ground of a long journey is far too far for a 32-bit number
    lieOn(R, b, F) {
      const d = b.gd; const q = [-d[1], d[0]]; const fo = b.fo || [0, 0];
      const gx = b.tex * (F.A[0] * d[0] + F.A[1] * q[0]) + fo[0]; const gy = b.tex * (F.A[0] * d[1] + F.A[1] * q[1]) + fo[1];
      let u0 = (gx - R.x) / R.w; let v0 = (gy - R.y) / R.h;
      if (R.rep[0]) u0 -= Math.floor(u0); if (R.rep[1]) v0 -= Math.floor(v0);
      return [u0, v0, (b.tex * d[0]) / R.w, (b.tex * d[1]) / R.h, (b.tex * q[0]) / R.w, (b.tex * q[1]) / R.h];
    }
    // (for a pass: the painted water for this box, on unit 2)
    wetFor(P, water, Wt, b, F) {
      const gl = this.gl; const cl = Wt && b.tex && b.gd ? Math.min(1, Math.max(0, b.clip || 0)) : 0;
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, cl ? Wt : this.none); gl.uniform1i(P.uW, 2); gl.uniform1f(P.uClip, cl);
      if (cl) { const m = this.lieOn(water, b, F); gl.uniform2f(P.uW0, m[0], m[1]); gl.uniform2f(P.uWu, m[2], m[3]); gl.uniform2f(P.uWv, m[4], m[5]); }
    }
    field() {
      const { SW, SH } = this;
      const gl = this.gl; const f = { t: [], fb: [], cur: 0, acc: 0, alive: null };
      for (let i = 0; i < 2; i++) {
        const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, SW, SH, 0, gl.RGBA, gl.HALF_FLOAT, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); f.t.push(t); f.fb.push(fb);
      }
      return f;
    }
    drop(f) { const gl = this.gl; for (const t of f.t) gl.deleteTexture(t); for (const fb of f.fb) gl.deleteFramebuffer(fb); }
    wipe(f) { const gl = this.gl; gl.clearColor(0, 0, 0, 0); for (const fb of f.fb) { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.clear(gl.COLOR_BUFFER_BIT); } }
    // boxes: [{ id, key (a new key starts the field anew: its texel or its way changed), at: [u, p] (where the thing is
    // on the ground, texels along the box's way and across it), sit: [x, y] (where in the box it sits, texels; as it
    // changes the box slides over the ground and the water stays), rot
    // (its picture's turn in the box), half: [w/2, h/2] (texels; a disc: [r, r]), img (its picture, or null: a disc),
    // flip, vel: [u, p] (its speed through the water, texels a second), clock (the water's pace against the wall's
    // clock), rest (0..1: how much it is at rest), cw (the waves' speed, texels a second of the water's time: pace()), boost, height, foam, edge (how far in
    // the wake thins out: from the back, the front, the sides), stir (it rocks), a (0..1: how much shows), S: [x, y]
    // (the thing on the screen, px), tp (screen px a texel), ang (the box's way on the screen, radians) }].
    // A box may give clip (0..1: how much the painted water holds its waves; water: its picture).
    // light: { sun: [r, g, b], dark }. dt: seconds since the last; t: the time.
    // Gives whether any field still moves (the view keeps drawing while one does)
    frame(boxes, W, H, dt, t, light, ground, water) {
      if (this.dead) return false;
      const gl = this.gl; const el = this.el; const { Q, SW, SH, RATE: rate } = this;
      if (this.parallel) {
        // Keep asking for a frame until the first wake can draw without waiting on the driver.
        if (gl.isContextLost()) return false;
        const programs = [this.pSim, this.pOut, this.pBend];
        if (!programs.every((q) => gl.getProgramParameter(q.p, this.parallel.COMPLETION_STATUS_KHR))) return true;
        this.parallel = null;
        try {
          for (const q of programs) q.U = this.uniforms(q.p).U;
        } catch (err) {
          console.error(err); this.destroy(); if (this.onGone) this.onGone();
          return false;
        }
      }
      if (Q.fps) { // (between two of its pictures the last one stays)
        this.wait += dt; const now = performance.now(); const gap = 1000 / Q.fps;
        if (now < this.next - 4) return true;
        this.next = now - this.next < gap ? this.next + gap : now + gap; dt = Math.min(0.1, this.wait); this.wait = 0;
      }
      const cssW = `${W}px`; const cssH = `${H}px`; W = Math.max(1, Math.round(W * Q.res)); H = Math.max(1, Math.round(H * Q.res));
      if (el.width !== W || el.height !== H || el.style.width !== cssW || el.style.height !== cssH) { el.width = W; el.height = H; el.style.width = cssW; el.style.height = cssH; }
      if (Q.S !== 1) {
        const part = (a) => [a[0] / Q.S, a[1] / Q.S];
        boxes = boxes.map((b) => ({ ...b, at: part(b.at), sit: part(b.sit), half: part(b.half), vel: part(b.vel), cw: b.cw / Q.S, tex: b.tex * Q.S, tp: b.tp * Q.S * Q.res, S: [b.S[0] * Q.res, b.S[1] * Q.res] }));
      }
      const slow = 0.5 / Q.S;
      const seen = new Set(); let busy = false; const draws = [];
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      const sun = (light && light.sun) || [0.92, 0.96, 1]; const dark = (light && light.dark) || 0;
      for (const b of boxes) {
        seen.add(b.id);
        let F = this.F.get(b.id);
        if (F && F.key !== b.key) { this.drop(F); F = null; }
        if (!F) { F = this.field(); F.key = b.key; this.F.set(b.id, F); }
        const anc = (at) => [Math.round(at[0] - b.sit[0]), Math.round(at[1] - b.sit[1])]; // (the box's corner on the ground: whole texels)
        if (!F.at || Math.abs(b.at[0] - F.at[0]) > SW / 3 || Math.abs(b.at[1] - F.at[1]) > SH / 3) { F.at = b.at.slice(); F.A = anc(b.at); F.T = null; } // (new, or carried far at once: the field moves there whole)
        // how long since it last stirred the water (the wall's clock): after 5 s its water fades from the picture, after
        // 9 it is wiped and rests (nothing run, nothing drawn) until the thing stirs again
        const sp = Math.hypot(b.vel[0], b.vel[1]);
        if (sp > slow || b.stir || F.alive == null) F.alive = t;
        const idle = t - F.alive;
        if (idle >= 9) { if (!F.calm) { this.wipe(F); F.calm = true; } F.at = b.at.slice(); F.A = anc(b.at); F.T = null; F.acc = 0; continue; }
        F.calm = false; busy = true;
        const pic = b.img === null ? null : this.mask(b.img, b.half[0], b.half[1]);
        const U = this.pSim.U; gl.viewport(0, 0, SW, SH); gl.useProgram(this.pSim.p);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, pic ? pic.t : this.none); gl.uniform1i(U.uM, 1);
        gl.uniform1f(U.uDisc, pic ? 0 : 1); gl.uniform1f(U.uFlip, b.flip ? 1 : 0);
        gl.uniform1f(U.uLod, pic ? Math.max(0, Math.log2(pic.px / Math.max(1, 2 * b.half[0]) / MASK_PX)) : 0); // (an outline finer than the mock-up's: its smaller copy)
        const clock = Math.min(2, Math.max(0.02, b.clock || 1));
        const c = b.cw / rate; gl.uniform1f(U.uC2, Math.min(0.3, c * c)); gl.uniform1f(U.uDamp, Math.exp(-1 / (RATE * 3.5) - (b.rest || 0) / (RATE * clock * K.CALM)));
        // (c² at most 0.3: with the uneven water's 1.4 it stays under 0.5, where the waves would blow up)
        gl.uniform1f(U.uHeight, b.height); gl.uniform1f(U.uFoam, b.foam); gl.uniform1f(U.uBoost, b.boost || 1);
        gl.uniform1f(U.uFade, Math.pow(0.9966, Q.r / clock)); // (the foam fades by the wall's clock: gone in two or three seconds)
        gl.uniform1f(U.uSpeed, sp / clock / Math.max(1e-3, b.cw));
        // its way through the water, in its picture's own frame (for where the foam forms)
        const cr = Math.cos(b.rot); const sr = Math.sin(b.rot);
        gl.uniform2f(U.uDir, sp > slow ? (cr * b.vel[0] + sr * b.vel[1]) / sp : 0, sp > slow ? (-sr * b.vel[0] + cr * b.vel[1]) / sp : 0);
        // (25 Dec 2026, Glinn: the ripples jittered) round a slow thing the water takes only 48 steps a second (12 in the
        // light version), so some pictures got a step and some none: what is drawn lies between the last two steps (uK)
        F.acc += dt * rate * clock; let n = Math.floor(F.acc); F.acc -= n; n = Math.min(n, 12); const st = F.st || 0; // (st: the water's own time, seconds)
        const T1 = { at: b.at, rot: b.rot, half: b.half }; const T0 = F.T || T1;
        for (let i = 0; i < n; i++) {
          const k = (i + 1) / n; const k0 = i / n; const L = (a, z, q) => a + (z - a) * q;
          const at = [L(T0.at[0], T1.at[0], k), L(T0.at[1], T1.at[1], k)]; const at0 = [L(T0.at[0], T1.at[0], k0), L(T0.at[1], T1.at[1], k0)];
          const A = anc(at); const sh = [A[0] - F.A[0], A[1] - F.A[1]]; F.A = A;
          gl.uniform2i(U.uShift, sh[0], sh[1]); gl.uniform2f(U.uWS, A[0] % 9973, A[1] % 9973); gl.uniform1f(U.uT, (st % 1000) + i / rate);
          gl.uniform4f(U.uNow, at[0] - A[0], at[1] - A[1], L(T0.rot, T1.rot, k), 0); gl.uniform4f(U.uPrev, at0[0] - A[0], at0[1] - A[1], L(T0.rot, T1.rot, k0), 0);
          gl.uniform2f(U.uHalf, L(T0.half[0], T1.half[0], k), L(T0.half[1], T1.half[1], k)); gl.uniform2f(U.uHalfP, L(T0.half[0], T1.half[0], k0), L(T0.half[1], T1.half[1], k0));
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, F.t[F.cur]); gl.uniform1i(U.uS, 0);
          gl.bindFramebuffer(gl.FRAMEBUFFER, F.fb[1 - F.cur]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); F.cur = 1 - F.cur;
        }
        if (n) { F.T = T1; F.at = b.at.slice(); F.st = st + n / rate; }
        // its picture, where the box lies on the screen: its corner from where the thing is in it
        const ca = Math.cos(b.ang); const sa = Math.sin(b.ang); const u = [ca, sa]; const pp = [-sa, ca];
        const ix = b.at[0] - F.A[0]; const iy = b.at[1] - F.A[1];
        const O = [b.S[0] - (u[0] * ix + pp[0] * iy) * b.tp, b.S[1] - (u[1] * ix + pp[1] * iy) * b.tp];
        const fade = 1 - Math.min(1, Math.max(0, (idle - 5) / 4));
        draws.push({ b, F, O, U: [u[0] * SW * b.tp, u[1] * SW * b.tp], V: [pp[0] * SH * b.tp, pp[1] * SH * b.tp], a: (b.a ?? 1) * fade * fade * (3 - 2 * fade), E: b.edge || [0.25, 0.04, 0.2, 0.2] });
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
      const Wt = this.waterTex(water);
      this.bendPass(draws, W, H, ground, water, Wt);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      // the waves' light and shade, and the foam
      gl.useProgram(this.pOut.p); const V = this.pOut.U;
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const { b, F, O, U, V: Vv, a, E } of draws) {
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, F.t[F.cur]); gl.uniform1i(V.uS, 0); gl.uniform1f(V.uK, F.acc);
        gl.uniform2f(V.uO, O[0], O[1]); gl.uniform2f(V.uU, U[0], U[1]); gl.uniform2f(V.uV, Vv[0], Vv[1]); gl.uniform2f(V.uRes, W, H);
        gl.uniform2f(V.uWS, F.A[0] % 9973, F.A[1] % 9973); gl.uniform1f(V.uT, t % 1000); gl.uniform1f(V.uAng, b.ang); gl.uniform1f(V.uA, a); gl.uniform4f(V.uEdge, E[0], E[1], E[2], E[3]);
        this.wetFor(V, water, Wt, b, F);
        gl.uniform3f(V.uSun, sun[0], sun[1], sun[2]); gl.uniform1f(V.uDark, dark);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.disable(gl.BLEND);
      for (const [id, F] of this.F) if (!seen.has(id)) { this.drop(F); this.F.delete(id); } // (a thing that left: its field goes)
      return busy;
    }
    // the bent map, drawn here, then copied to its overlay canvas (only the part the boxes cover). ground: { img, x, y,
    // w, h (the map picture on the ground, map inches), rep: [x, y] (it repeats that way: travel) }; a box gives tex
    // (map inches a texel), gd (its way on the ground) and fo (how far the water has run: the waves ride on it)
    bendPass(draws, W, H, ground, water, Wt) {
      const gl = this.gl; const be = this.bendEl;
      if (be.width !== W || be.height !== H || be.style.width !== this.el.style.width || be.style.height !== this.el.style.height) { be.width = W; be.height = H; be.style.width = this.el.style.width; be.style.height = this.el.style.height; this.bent = true; }
      const G = draws.length && ground && ground.img && ground.img.tagName === 'IMG' ? this.groundTex(ground.img) : null; // (only for waves: a boat at rest does not hold the picture)
      if (G) { this.groundAt = performance.now(); this.letGround(); }
      const ctx = be.getContext('2d');
      if (!G || !draws.length) { if (this.bent) { ctx.clearRect(0, 0, W, H); this.bent = false; } return; }
      gl.clearColor(0.5, 0.5, 0.5, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.pBend.p); const P = this.pBend.U;
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.DST_COLOR, gl.SRC_COLOR, gl.ZERO, gl.ONE); // (2 · src · dst: each box multiplies)
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, G); gl.uniform1i(P.uG, 1);
      let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
      for (const { b, F, O, U, V, a, E } of draws) {
        if (!b.tex || !b.gd) continue;
        const m = this.lieOn(ground, b, F);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, F.t[F.cur]); gl.uniform1i(P.uS, 0); gl.uniform1f(P.uK, F.acc);
        gl.uniform2f(P.uO, O[0], O[1]); gl.uniform2f(P.uU, U[0], U[1]); gl.uniform2f(P.uV, V[0], V[1]); gl.uniform2f(P.uRes, W, H);
        gl.uniform2f(P.uUv0, m[0], m[1]); gl.uniform2f(P.uDu, m[2], m[3]); gl.uniform2f(P.uDv, m[4], m[5]);
        this.wetFor(P, water, Wt, b, F);
        gl.uniform2f(P.uRep, ground.rep[0] ? 1 : 0, ground.rep[1] ? 1 : 0); gl.uniform1f(P.uBend, BEND_K / this.Q.S / this.Q.S); gl.uniform1f(P.uA, a); gl.uniform4f(P.uEdge, E[0], E[1], E[2], E[3]);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        for (const c of [O, [O[0] + U[0], O[1] + U[1]], [O[0] + V[0], O[1] + V[1]], [O[0] + U[0] + V[0], O[1] + U[1] + V[1]]]) { x0 = Math.min(x0, c[0]); y0 = Math.min(y0, c[1]); x1 = Math.max(x1, c[0]); y1 = Math.max(y1, c[1]); }
      }
      gl.disable(gl.BLEND);
      ctx.clearRect(0, 0, W, H); this.bent = x1 > x0;
      x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(W, Math.ceil(x1)); y1 = Math.min(H, Math.ceil(y1));
      if (x1 > x0 && y1 > y0) ctx.drawImage(this.el, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
    }
    clear() { if (this.dead) return; this.wait = 0; this.next = 0; const gl = this.gl; if (this.bent) { this.bendEl.getContext('2d').clearRect(0, 0, this.bendEl.width, this.bendEl.height); this.bent = false; } for (const F of this.F.values()) this.drop(F); this.F.clear(); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    destroy() { this.clear(); this.dead = true; clearTimeout(this.groundT); this.groundT = 0; this.el.removeEventListener('webglcontextlost', this.onLost); const x = this.gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
  }
  let can = null;
  function supported() {
    if (can != null) return can;
    try { const c = document.createElement('canvas'); const gl = c.getContext('webgl2'); can = !!(gl && gl.getExtension('EXT_color_buffer_float')); const x = gl && gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); } catch { can = false; }
    return can;
  }
  function layer(el, onGone, lite) { if (!supported()) return null; try { return new Layer(el, onGone, lite); } catch (err) { console.error(err); return null; } }
  return { supported, layer, pace, K, SW: FW, SH: FH, RATE };
})();
if (typeof window !== 'undefined') window.WakeGL = WakeGL;
