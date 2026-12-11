// (7 Dec 2026, Glinn: "The Wet floor Settings need to be able to achieve an effect like this" (three photos of wet
// streets at night); the look Asphalt of the approved mock-up) Draw's Wet floor mirrors the lights as glittering wet
// asphalt: one small WebGL program of its own (never added to a big shader: the areas' lesson, it doubled the spell
// shader's build time). scene-view.js drawWetFloor draws the streaks (Neon.wet) into two small canvases, those in the
// standing water (sharp) and those on the damp film round it (broad), each cut to where it lies, at walls and round the
// tokens as before; this program makes the picture of the wet layer (cv.wet) from them:
//   Glow   how bright the mirror is; over about 100 % its middle burns out white
//   Grain  every grain of the ground holds its own glint, most are dark. The share of lit grains follows the light:
//          sparse at a streak's edge, run together in its middle (a fixed share looks like confetti). The grains lie fixed
//          on the map (the view's transform is handed in) and twinkle only while it rains
//   film   the damp film: broad and scattered, with rough spots that never shine
//   rain   the floor's rain rings (the same as living.js draws, at the same moment) brighten and darken the mirror
// No WebGL 2, or its context lost: draw() answers false and the caller draws the plain streaks (the look of before); when
// the context comes back, the program is built again and the views are told.
// Time (CLAUDE.md): only wrapped clocks reach the graphics card (the caller hands t % 6283.2, the floor's own clock and Wobble's).
'use strict';
const WetGlint = (() => {
  const ATTRS = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' };
  const VS = `#version 300 es
layout(location = 0) in vec2 aPos;
void main() { gl_Position = vec4(aPos * 2.0 - 1.0, 0.0, 1.0); }`;
  // (the noise and the rings as living.js has them, so the rings lie where the floor's do)
  const FS = `#version 300 es
precision highp float;
uniform sampler2D uW, uF;  // the streaks in standing water, on the damp film (premultiplied, at half strength: ×2)
uniform sampler2D uC;      // the streaks' narrow middles (white)
uniform vec2 uView;        // the layer, in dots
uniform vec2 uTex;         // a dot of the layer → the streaks' canvases (0 … 1)
uniform vec3 uMap;         // a dot of the layer → map squares: (dot - yz) / x
uniform float uCell;       // one grain, in squares
uniform vec3 uLook;        // Glow, Grain, Damp film
uniform vec4 uRainV;       // the floor's rain rings (how many, 0 … 1.7), the twinkle's time, the rings' time (the floor's), the largest ring (squares)
uniform float uDropStr;    // how strongly the rings shine
uniform float uDrops;      // how many of the floor's spots drip (0 … 0.6; the same rule as living.js)
uniform vec2 uWob;         // (8 Dec 2026) Wobble (0 … 1), its own clock (seconds, wrapped: living.js clock.wob, at Wobble's Speed)
out vec4 o;
float hash(vec2 p) { p = mod(p, 1000.0); p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + 17.1; a *= 0.5; } return s / 0.9375; }
float max3(vec3 c) { return max(c.r, max(c.g, c.b)); }
vec3 soft(vec3 c, float cap) { float m = max3(c); return m < 1e-4 ? c : c * (cap * (1.0 - exp(-m / cap)) / m); } // (as it was while faint, never past cap; its colour kept)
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
vec3 drips(vec2 q, float t, float life, float rmax, float dens) {
  vec3 acc = vec3(0.0); float cs = 2.2; vec2 id0 = floor(q / cs);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 id = id0 + vec2(float(i), float(j));
    if (hash(id * 1.31 + 9.7) > dens) continue;
    vec2 c = (id + 0.2 + 0.6 * vec2(hash(id + 5.1), hash(id * 1.3 + 2.9))) * cs;
    float every = 1.4 + 2.6 * hash(id + 11.3);
    float ph = fract(t / (life * every) + hash(id * 1.7 + 3.7)) * every;
    if (ph >= 1.0) continue;
    vec2 dv = q - c; float dq = length(dv);
    float x = (dq - ph * rmax) / (0.07 * rmax + 0.015);
    float wave = sin(x * 3.1416) * exp(-x * x * 0.8) * (1.0 - ph) * (1.0 - ph) * smoothstep(0.0, 0.06, ph);
    acc += vec3(dv / max(dq, 0.0001), 1.0) * wave;
  }
  return acc;
}
// (8 Dec 2026, Glinn: the mirror itself should ripple) Wobble: the old Neon streets wave sideways and soft rings, in
// squares at q; t Wobble's own clock. The same as living.js mirWob, so the lights' mirror and the map's move together
vec2 mirWob(vec2 q, float t, float wb) {
  float ts = t * 0.35; float Y = q.y + 0.5 * sin(0.41 * q.x + 0.13 * q.y + 1.3) + 0.2 * sin(0.97 * q.x - 0.23 * q.y + 4.1);
  float x = wb * (0.22 * sin(3.0 * Y + 2.1 * ts) + 0.064 * sin(8.4 * Y - 3.3 * ts)); // (its slow swell 2.2 times the old one's, its quick ripple as it was)
  return vec2(x, 0.0) + rings(q, t, 2.4, 5.5, 1.6, 0.35 * wb).xy * 0.15 * wb;
}
void main() {
  vec2 dt = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y);
  vec2 uv = dt * uTex;
  // the mirror bent, read a little aside; the grain and the rain's rings stay where they lie (q below)
  if (uWob.x > 0.001) uv -= mirWob((dt - uMap.yz) / uMap.x, uWob.y, uWob.x) * uMap.x * uTex;
  vec3 mp = texture(uW, uv).rgb * 2.0;
  vec3 mf = uLook.z > 0.001 ? texture(uF, uv).rgb * 2.0 : vec3(0.0);
  if (max3(mp) + max3(mf) < 0.003) { o = vec4(0.0); return; }
  vec2 q = (dt - uMap.yz) / uMap.x;
  float glow = uLook.x; float grain = uLook.y; float rain = uRainV.x;
  // (tuned 7 Dec 2026, Glinn's look at the first pictures) the lights' colours never add up to white: however many
  // overlap, a puddle keeps their colour. White comes only from each streak's own narrow middle (uC), above about
  // 100 % Glow
  float cv = min(1.0, max3(texture(uC, uv).rgb)) * smoothstep(0.0, 0.03, max3(mp) + max3(mf));
  float burn = smoothstep(0.3, 0.9, cv) * clamp((glow - 0.7) / 0.8, 0.0, 1.0);
  vec3 f = soft(mf * 0.75 * glow * uLook.z, 0.85);
  // water is a mirror: the streak's faint skirt hardly shows there, so it stays narrow and the puddle round it dark
  vec3 p = soft(mp * smoothstep(0.03, 0.35, max3(mp)) * 1.1 * glow, 0.8);
  // ... and never brighter than the damp ground round it (water in a joint would glow as a grid)
  if (uLook.z > 0.001) { float cap = max3(f) * 1.15 + 0.06; float pm = max3(p); if (pm > cap) p *= cap / pm; }
  // Grain: per grain one random number; the more light falls on a spot, the more of its grains are lit (most in a
  // streak's middle: each light's mirror reads as one column, dense under it, thinning out down its length)
  vec2 gq = mat2(0.966, 0.259, -0.259, 0.966) * q / uCell;
  vec2 cell = floor(gq); float g = hash(cell); float g2 = hash(floor(gq * 0.515) + 31.0);
  float tw = rain > 0.001 ? mix(1.0, 0.25 + 1.5 * (0.5 + 0.5 * sin(uRainV.y * (3.0 + 5.0 * hash(cell + 2.2)) + 6.283 * hash(cell + 4.4))), min(1.0, rain) * 0.7) : 1.0;
  float pick = 0.6 * g + 0.4 * g2; float br = 0.5 + 0.9 * hash(cell + 7.7);
  float litF = clamp(0.04 + 0.45 * max3(f) + 0.55 * cv, 0.02, 0.9); float litP = clamp(0.12 + 0.6 * max3(p) + 0.35 * cv, 0.02, 0.85); // (never every grain: a lit patch would read flat)
  float sF = smoothstep(1.0 - litF - 0.05, 1.0 - litF + 0.05, pick) * br / pow(litF, 0.45) * tw;
  float sP = smoothstep(1.0 - litP - 0.05, 1.0 - litP + 0.05, pick) * br / pow(litP, 0.45) * tw;
  // rough spots that shine less (the damp film only; never so much that a column breaks into patches)
  float rough = mix(0.4, 1.0, smoothstep(0.415 - mix(0.2, 0.035, grain), 0.415 + mix(0.2, 0.035, grain), fbm(q * 1.9 + 9.1)));
  // (standing water takes some grain too: a clean bar there read as a neon tube)
  vec3 mir = p * mix(1.0, sP, grain * 0.75) + f * rough * mix(0.55, sF, grain);
  // the burnt-out middle: nearly white with a touch of its light's colour, grainy towards its edge
  vec3 hue = (p + f) / max(max3(p + f), 0.001);
  mir = mix(mir, mix(vec3(1.0), hue, 0.3), burn * mix(1.0, 0.25 + 0.75 * step(0.55 - 0.5 * cv, pick), grain * 0.85) * 0.72);
  if ((rain > 0.001 || uDrops > 0.001) && uDropStr > 0.001) { // (a ring's crest catches the light round it, its trough darkens: on black asphalt that is all a ring shows)
    float rm = uRainV.w / 0.3; vec3 r = vec3(0.0);
    if (rain > 0.001) { r = rings(q, uRainV.z, 0.55 * max(1.0, rm), 1.25 * sqrt(rm), uRainV.w, min(rain, 1.0)); if (rain > 1.0) r += rings(q + vec2(17.3, 9.1), uRainV.z, 0.55 * max(1.0, rm), 1.25 * sqrt(rm), uRainV.w, rain - 1.0); }
    if (uDrops > 0.001) r += drips(q, uRainV.z, 1.25 * sqrt(rm), uRainV.w, uDrops);
    float rz = r.z * uDropStr;
    mir = mir * max(0.0, 1.0 + 0.45 * rz) + max(rz, 0.0) * (p + f) * 0.55;
  }
  mir = clamp(mir, 0.0, 1.0);
  o = vec4(mir, max3(mir));
}`;
  const stats = { draws: 0, ms: 0, gpu: 0, built: 0, lost: 0, fails: 0, cell: 0, drop: 0, drops: 0, rain: 0, wob: 0, ups: 0, state: 'idle', timing: false };
  let el = null; let gl = null; let prog = null; let U = null; let vao = null; let tex = [null, null, null]; let held = { who: null, src: [null, null, null] }; let off = false; let state = 'idle'; let lostAt = 0; let lx = null;
  const subs = new Set();
  const tell = () => { for (const f of subs) { try { f(); } catch (err) { console.error(err); } } };
  function build() {
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    prog = p; const u = {}; U = (n) => (n in u ? u[n] : (u[n] = gl.getUniformLocation(p, n)));
    vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
    held = { who: null, src: [null, null, null] }; // (what the textures hold: nothing yet)
    tex = [0, 1, 2].map(() => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; });
    stats.built++;
  }
  // ready to draw (built on first use; false: no WebGL 2 here, switched off, or its context lost for now)
  function ready() {
    if (off) return false;
    if (state === 'ok') return true;
    if (state === 'none' || state === 'lost') return false;
    try {
      el = document.createElement('canvas'); el.width = el.height = 4;
      gl = el.getContext('webgl2', ATTRS);
      if (!gl) { state = 'none'; stats.state = state; return false; }
      lx = gl.getExtension('WEBGL_lose_context');
      el.addEventListener('webglcontextlost', (e) => { e.preventDefault(); state = 'lost'; stats.state = state; stats.lost++; lostAt = performance.now(); prog = null; tell(); });
      el.addEventListener('webglcontextrestored', () => { try { build(); state = 'ok'; } catch (err) { console.error(err); state = 'none'; stats.fails++; } stats.state = state; tell(); });
      build(); state = 'ok';
    } catch (err) { console.error(err); state = 'none'; stats.fails++; }
    stats.state = state;
    return state === 'ok';
  }
  // into ctx (a 2D canvas of w × h dots, drawn as it is, no transform): o = { water, filmC (canvases of half × half dots;
  // filmC may be null), w, h, half: [w2, h2], map: [dots a square, e, f], cell (squares), glow, grain, film (0 … 1), rain, tw, ringT,
  // drop, dropStr, wob (Wobble, 0 … 1), wobT (Wobble's own clock) }. false: not drawn (draw the plain streaks instead)
  function draw(ctx, o) {
    if (!ready() || gl.isContextLost()) return false;
    const t0 = performance.now();
    try {
      if (el.width !== o.w || el.height !== o.h) { el.width = o.w; el.height = o.h; }
      gl.viewport(0, 0, o.w, o.h); gl.disable(gl.BLEND);
      gl.useProgram(prog); gl.bindVertexArray(vao);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      const film = o.film > 0.001 && o.filmC;
      const cores = o.cores || null;
      // (7 Dec 2026) o.fresh: which of the three pictures were drawn anew for this frame (scene-view.js draws one a frame
      // while nothing but time moves). The others are still in their textures from the frames before, unless another view
      // drew in between (o.who) or the textures are new; without o.fresh all three are handed over, as before
      const who = o.who || null; let ups = 0;
      [o.water, film ? o.filmC : o.water, cores || o.water].forEach((c, i) => {
        gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex[i]);
        if (!(i === 0 || (i === 1 && film) || (i === 2 && cores))) return;
        if (o.fresh && !o.fresh[i] && held.who === who && held.src[i] === c) return;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); held.src[i] = c; ups++;
      });
      held.who = who; stats.ups = ups;
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.uniform1i(U('uW'), 0); gl.uniform1i(U('uF'), 1); gl.uniform1i(U('uC'), 2);
      gl.uniform2f(U('uView'), o.w, o.h); gl.uniform2f(U('uTex'), 1 / (2 * o.half[0]), 1 / (2 * o.half[1]));
      gl.uniform3f(U('uMap'), o.map[0], o.map[1], o.map[2]); gl.uniform1f(U('uCell'), o.cell);
      gl.uniform3f(U('uLook'), o.glow, o.grain, film ? o.film : 0);
      gl.uniform4f(U('uRainV'), o.rain || 0, o.tw || 0, o.ringT || 0, o.drop || 0.3); gl.uniform1f(U('uDropStr'), o.dropStr ?? 1); gl.uniform1f(U('uDrops'), o.drops || 0);
      gl.uniform2f(U('uWob'), Math.max(0, Math.min(1, o.wob || 0)), o.wobT || 0); // (8 Dec 2026: Wobble, and its own clock: wrapped, never the raw time)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindVertexArray(null);
      if (stats.timing) { const t1 = performance.now(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); stats.gpu = stats.gpu * 0.8 + (performance.now() - t1) * 0.2; }
      ctx.drawImage(el, 0, 0);
    } catch (err) { console.error(err); stats.fails++; return false; }
    stats.draws++; stats.cell = o.cell; stats.drop = o.drop || 0.3; stats.drops = o.drops || 0; stats.rain = o.rain || 0; stats.wob = o.wob || 0; stats.ms = stats.ms * 0.8 + (performance.now() - t0) * 0.2;
    return true;
  }
  // a view is told when the mirror can be drawn again (its context came back): it draws anew
  const on = (fn) => { subs.add(fn); return () => subs.delete(fn); };
  // the self-test: no WebGL for the mirror (the plain streaks), and a lost context and its return
  const setOff = (v) => { off = !!v; tell(); return off; };
  const lose = () => { if (lx) lx.loseContext(); return !!lx; };
  const restore = () => { if (lx) lx.restoreContext(); return !!lx; };
  return { ready, draw, on, stats, setOff, lose, restore, get state() { return state; }, get lostFor() { return state === 'lost' ? performance.now() - lostAt : 0; } };
})();
