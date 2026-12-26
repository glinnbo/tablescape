// Living trees, the light version (24 Dec 2026, Glinn's comparison films, notes/mockups/cheap-effects): at 50 % and 25 %.
// The real engine (tree-wind.js) draws each tree once, standing still, into two small pictures: its crown and its shadow
// on the ground. After that a frame is two textures a tree: the shadow, and the crown on a grid of 20 by 20 cells whose
// corners sway (the top more than the rim, the branches turn a little, waves of leaves run downwind). Nothing is worked
// out for each pixel. The wind is the engine's own; how a tree sways in it is worked out here (sway), an even to and fro.
//
// A tree whose pictures are not taken yet is drawn by the engine; a few are taken each frame. While the zoom changes, the
// old pictures are stretched and taken anew once it rests.
'use strict';

const TreeLite = (() => {
  const N = 20; const PAD = 1.45; const SHARP = 1.25; // cells a side; a picture's width in tree sizes; its pixels per canvas pixel
  const SHOTS = 4; const REST = 250; // (trees taken a frame; ms the zoom must have rested)
  const LEAN = 0.04; // (how far a storm holds the top over, in tree sizes: with the sway under a tenth, one picture smears when it is bent further)
  const SLOW = 1.4; // (a sway takes this much longer than the engine's own)
  const TAU = Math.PI * 2; const wrap = (x) => ((x % TAU) + TAU) % TAU; // (the shader gets no big numbers)
  const VS = `
attribute vec2 aP;                        // -1..1 across the picture
uniform vec4 uView;                       // map to clip: scale xy, move xy
uniform vec2 uC; uniform float uHalf, uR; // tree centre, half the picture's width, crown radius (map units)
uniform vec2 uTop, uRim;                  // how far the top and the rim are pushed (map units)
uniform vec2 uTurn;                       // turn at the top, turn at the rim (rad)
uniform vec4 uBr;                         // branches: amount, 3 phases
uniform vec4 uRu;                         // leaves: amount (map units), 3 phases (drift downwind)
uniform vec2 uSeed; uniform float uK, uLight;
varying vec2 vUv; varying float vL;
void main(){
  vec2 l = aP*uHalf; float d = length(l), r = clamp(d/uR, 0.0, 1.0);
  float hgt = 1.0 - smoothstep(0.0, 0.8, r);                 // 1 at the top of the crown, 0 at its rim
  float phi = d > 0.0001*uR ? atan(l.y, l.x) : 0.0;
  float br = sin(2.0*phi + uBr.y)*0.5 + sin(3.0*phi - uBr.z)*0.35 + sin(5.0*phi + uBr.w)*0.25;
  float th = mix(uTurn.y, uTurn.x, hgt) + uBr.x*br*smoothstep(0.12, 1.0, r);
  float c = cos(th), s = sin(th);
  vec2 q = vec2(c*l.x - s*l.y, s*l.x + c*l.y);
  vec2 p = l*uK + uSeed;                                     // three waves running downwind
  float a = sin(dot(p, vec2(2.3, 1.0)) - uRu.y), b = sin(dot(p, vec2(-1.3, 2.9)) - uRu.z), e = sin(dot(p, vec2(3.2, -2.4)) - uRu.w);
  q += uRu.x*(0.35 + 0.65*r*r)*vec2(a*0.6 + e*0.4, b*0.6 - e*0.4);
  q += mix(uRim, uTop, hgt);
  vL = 1.0 + uLight*(b*0.5 + e*0.5);
  vUv = vec2(aP.x, -aP.y)*0.5 + 0.5;
  gl_Position = vec4((uC + q)*uView.xy + uView.zw, 0.0, 1.0);
}`;
  const FS = `precision mediump float; uniform sampler2D uT; varying vec2 vUv; varying float vL;
void main(){ vec4 c = texture2D(uT, vUv); gl_FragColor = vec4(min(c.rgb*vL, vec3(c.a)), c.a); }`;
  const NAMES = ['uView', 'uC', 'uHalf', 'uR', 'uTop', 'uRim', 'uTurn', 'uBr', 'uRu', 'uSeed', 'uK', 'uLight', 'uT'];
  const CALM = { dir: 0, strength: 0, lean: 0, branches: 0, rustle: 0 };

  // how far the top and the rim are pushed now (map units). (Glinn 26 Dec 2026: "make it a more gradual sway") The engine's
  // springs, cut off at a limit, held the tree over for seconds and let it snap back. Here: held over a little by a strong
  // wind, and one even sine round that; a gust running downwind only makes it a little wider. No limit is ever met.
  function sway(tw, v, t) {
    const s = v.sway; const W = tw.wind; const a = (W.dir * Math.PI) / 180; const wx = Math.cos(a); const wy = Math.sin(a);
    const T = tw.time; const ph = (t.seed || 0) * 5.3 - (t.x * wx + t.y * wy) / 9; // (further downwind: later)
    const w = TAU / (s.period * SLOW); const amp = t.size * s.topAmplitude * Math.min(W.strength, 2.6) * (0.85 + 0.15 * Math.sin(T * 0.5 + ph * 0.6));
    const held = (LEAN * t.size * v.lean.top) / 0.425; const L = tw._lean;
    const at = (k, lag) => {
      const along = amp * k * Math.sin(w * T + ph - lag); const across = amp * k * s.cross * Math.sin(w * 0.62 * T + ph * 1.3 + 1.1 - lag);
      return { x: L.x * held * k + wx * along - wy * across, y: L.y * held * k + wy * along + wx * across };
    };
    return { top: at(1, 0.35), rim: at(0.2, 0) };
  }

  class Lite {
    constructor(gl) {
      this.gl = gl; this.stills = new Map(); this.taken = 0; this.drawn = 0; this.k = 0; this.kAt = 0;
      const p = this.prog = gl.createProgram();
      for (const [t, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
        const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s); gl.deleteShader(s);
      }
      gl.bindAttribLocation(p, 0, 'aP'); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      this.U = {}; for (const n of NAMES) this.U[n] = gl.getUniformLocation(p, n);
      const v = [-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]; const x = (i) => (i / N) * 2 - 1; // (first the plain square for the shadow)
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) v.push(x(i), x(j), x(i + 1), x(j), x(i), x(j + 1), x(i), x(j + 1), x(i + 1), x(j), x(i + 1), x(j + 1));
      this.buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    }
    // one picture of a tree by the engine, standing still. only: 'crown' (with the shadows its layers cast on each
    // other) or 'ground' (its shadow on the ground)
    shoot(tw, t, side, only) {
      const gl = this.gl; const px = Math.min(2048, Math.max(16, Math.ceil(side)));
      const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, px, px, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b);
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.viewport(0, 0, px, px); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      const was = { wind: tw.wind, shadows: tw.shadows, _springs: tw._springs, only: tw.only };
      tw.wind = CALM; tw._springs = new Map(); tw.only = only;
      if (only === 'crown') tw.shadows = was.shadows === true;
      const z = px / (t.size * PAD);
      try { tw.draw([t], { width: px, height: px, matrix: [z, 0, 0, z, px / 2 - t.x * z, px / 2 - t.y * z] }); }
      finally { Object.assign(tw, was); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb); }
      return tex;
    }
    toss(s) { this.gl.deleteTexture(s.crown); if (s.shade) this.gl.deleteTexture(s.shade); }
    // the pictures of these trees, as far as they are not there or no longer right. (audit 25 Dec 2026: only of the trees on
    // the table and half a table round it: zoomed in on a forest every tree of the map took up to 20 MB of the graphics card)
    take(tw, trees, k, W, H, m) {
      const now = performance.now(); if (Math.abs(k - this.k) > 1e-6 * k) { this.k = k; this.kAt = now; }
      const rested = now - this.kAt > REST; const map = JSON.stringify([tw.look, tw.shadows]); let left = SHOTS;
      const near = (t) => { const X = t.x * k + m[4]; const Y = t.y * k + m[5]; const far = t.size * k * 0.8; return X > -far - W / 2 && Y > -far - H / 2 && X < W * 1.5 + far && Y < H * 1.5 + far; };
      trees = trees.filter(near); const here = new Set(trees.map((t) => t.id));
      for (const [id, s] of this.stills) if (!here.has(id)) { this.toss(s); this.stills.delete(id); }
      for (const t of trees) {
        if (!left) break;
        if (!tw.variants.has(t.variant)) continue;
        const key = [t.variant, t.base, t.seed, t.rotation, t.opacity, t.hue, t.bright, t.contrast, t.saturation, map].join('|');
        const side = t.size * PAD * k; const s = this.stills.get(t.id);
        if (s && s.key === key && (Math.abs(side - s.side) < 0.02 * s.side || !rested)) continue;
        this.stills.set(t.id, { key, side, crown: this.shoot(tw, t, side * SHARP, 'crown'), shade: tw.shadows ? this.shoot(tw, t, side * 0.5, 'ground') : null });
        if (s) this.toss(s);
        this.taken++; left--;
      }
    }
    bind(W, H, m) {
      const gl = this.gl; const U = this.U;
      gl.useProgram(this.prog); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(U.uT, 0);
      gl.uniform4f(U.uView, (m[0] * 2) / W, (-m[0] * 2) / H, (m[4] * 2) / W - 1, 1 - (m[5] * 2) / H);
    }
    // the trees in their order; the canvas is cleared and the engine has moved its wind on (Level.frame)
    draw(tw, trees, { width: W, height: H, matrix: m }) {
      const gl = this.gl; const k = m[0];
      this.take(tw, trees, k, W, H, m);
      gl.viewport(0, 0, W, H); this.drawn = 0; let mine = false;
      const wind = tw.wind; const a = (wind.dir * Math.PI) / 180;
      for (const t of trees) {
        const v = tw.variants.get(t.variant); if (!v) continue;
        const X = t.x * k + m[4]; const Y = t.y * k + m[5]; const far = t.size * k * 0.8; if (X < -far || Y < -far || X > W + far || Y > H + far) continue;
        const s = this.stills.get(t.id);
        if (!s) { tw.draw([t], { width: W, height: H, matrix: m }); mine = false; continue; }
        if (!mine) { this.bind(W, H, m); mine = true; }
        this.one(tw, v, t, s, wind, a); this.drawn++;
      }
    }
    one(tw, v, t, s, wind, a) {
      const gl = this.gl; const U = this.U;
      const fp = tw.footprintSlot(t, v); const top = tw.layerMotion(t, v, v.layers.length - 1); const rim = tw.layerMotion(t, v, fp);
      const S = sway(tw, v, t); const rx = S.rim.x; const ry = S.rim.y; // (of the engine's motion only its turning)
      // a gust runs over the map downwind: a tree further along gets it later (gustT is summed up, never time times a rate)
      const g = tw.gustT * 0.45 - (t.x * Math.cos(a) + t.y * Math.sin(a)) / 9;
      const gust = 0.75 + 0.6 * (0.5 + 0.5 * Math.sin((g * TAU) / 2.6) * Math.sin((g * TAU) / 4.3 + 1));
      const sd = t.seed || 0; const seed = sd * 5.3;
      gl.uniform2f(U.uC, t.x, t.y); gl.uniform1f(U.uHalf, (t.size * PAD) / 2); gl.uniform1f(U.uR, t.size * 0.53);
      if (s.shade) {
        gl.bindTexture(gl.TEXTURE_2D, s.shade);
        gl.uniform2f(U.uTop, rx * 0.6, ry * 0.6); gl.uniform2f(U.uRim, rx * 0.6, ry * 0.6); gl.uniform2f(U.uTurn, rim.rot, rim.rot);
        gl.uniform4f(U.uBr, 0, 0, 0, 0); gl.uniform4f(U.uRu, 0, 0, 0, 0); gl.uniform1f(U.uLight, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
      gl.bindTexture(gl.TEXTURE_2D, s.crown);
      gl.uniform2f(U.uTop, S.top.x, S.top.y); gl.uniform2f(U.uRim, rx, ry); gl.uniform2f(U.uTurn, top.rot, rim.rot);
      const bt = tw.branchT; const amt = v.branches.sectorTurn * wind.branches * (0.45 + 0.55 * Math.min(wind.strength, 2)) * 0.7 * gust;
      gl.uniform4f(U.uBr, amt, wrap(bt * 0.9 + seed), wrap(bt * 1.3 + seed * 1.7), wrap(bt * 1.9 + seed * 2.3));
      const o = tw.rustleOff; const f = v.rustle.scale * 0.35 * v.layers[fp].w; // (waves across the crown)
      gl.uniform4f(U.uRu, v.rustle.amount * t.size * wind.rustle * (0.4 + 0.6 * Math.min(wind.strength, 1.5)) * 0.6 * gust,
        wrap(o.x * 2.3 + o.y), wrap(o.x * -1.3 + o.y * 2.9 + 1.1), wrap(o.x * 3.2 + o.y * -2.4 + 2.7));
      gl.uniform2f(U.uSeed, wrap(sd * 97), wrap(sd * 61)); gl.uniform1f(U.uK, f / t.size); gl.uniform1f(U.uLight, v.rustle.light * wind.rustle * 0.35);
      gl.drawArrays(gl.TRIANGLES, 6, N * N * 6);
    }
    clear() { for (const s of this.stills.values()) this.toss(s); this.stills.clear(); }
    free() { this.clear(); this.gl.deleteBuffer(this.buf); this.gl.deleteProgram(this.prog); }
  }
  return { Lite, sway };
})();
if (typeof window !== 'undefined') window.TreeLite = TreeLite;
