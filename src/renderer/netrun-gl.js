// The NET on the map (6 Dec 2026, Cyberpunk RED; redrawn 7 Dec 2026 after Glinn's tests): one WebGL 2 layer under the
// tokens that draws the map picture as the netrunner's floor shows it. Outside the NET's reach it draws nothing: the
// map shows as it is. Inside, the picture dimmed, its strong shapes as bright lines (found once per map: only shapes
// at least 1.5 squares long, so the floor's dots and tile marks drop out), its fine edges as thin crisp lines (the
// noise), the grid with a brighter line every 5 squares. The reach is a bubble of whole squares round the jack-in
// point and the runner (floors 1-4, a long soft edge), then the whole map. The colour changes part by part (squares of
// the grid: netrun-view.js numbers them); from 7 glitch squares (gone, pushed aside, burnt out); 8 breathes red; on
// 10-12 flowing round shapes show the lines, with skulls in them on 12. What each floor looks like comes from
// NETRUN.look; netrun-view.js says where and when.
'use strict';

const NetGL = (() => {
  const ATTRS = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' };
  const GONE_MS = 4000;
  const MAX_TEX = 4096;
  let ok = null;
  function supported() {
    if (ok !== null) return ok;
    try { const c = document.createElement('canvas'); const gl = c.getContext('webgl2'); ok = !!gl; const x = gl && gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); } catch { ok = false; }
    return ok;
  }
  const VS = `#version 300 es
  layout(location = 0) in vec2 a;
  void main() { gl_Position = vec4(a * 2.0 - 1.0, 0.0, 1.0); }`;
  const FS = `#version 300 es
  precision highp float;
  precision highp int;
  uniform sampler2D uPic;
  uniform sampler2D uStrong;  // the picture's strong shapes (a mask, made once per map)
  uniform sampler2D uCells;   // one dot a grid square: r what a glitch does to it, g its part number (which colour)
  uniform sampler2D uNoiseT;  // 64 x 64 numbers: the flowing shapes are made of them (the view reads the same ones)
  uniform sampler2D uSkull;   // three skulls side by side
  uniform float uHasStrong;
  uniform vec2 uFine;         // the picture's fine edges shown from its 78th to its 96th percentile, as in the mock-ups
  uniform vec2 uTexel;      // one dot of the picture, in uv
  uniform vec2 uSize;       // the canvas, dots
  uniform float uK;         // map units -> dots
  uniform vec2 uEF;         // where map unit 0,0 lies, dots
  uniform vec2 uTurn;       // cos, sin of the picture's turn
  uniform vec2 uC;          // the picture's centre, map units
  uniform vec4 uP;          // the picture: x, y, w, h (map units, unturned)
  uniform vec2 uJack;       // the jack-in point, map units
  uniform vec2 uRun;        // the runner, map units
  uniform float uG;         // a grid square, map units
  uniform float uRad;       // how far the NET reaches, map units
  uniform float uT;         // time, seconds (small: wrapped)
  uniform vec4 uCellR;      // the cells: the first square's column and row, how many columns and rows
  uniform float uInn, uEdge, uNoise, uGrid, uAlarm, uBurst, uAngry, uAlpha;
  uniform float uSh, uAcc;  // the share of parts in the second colour; of parts already pure red
  uniform float uGl, uPush; // glitch squares on; how far a pushed square moves, squares
  uniform float uFlow, uFlowThr, uFlowW; // the flowing shapes: on, where they end, how soft
  uniform vec4 uPulse;      // 12: a ring going out that shows more of the map: x, y, radius (map units), how strong
  uniform float uPulseW;    // its width, map units
  uniform float uWall;      // 12: strands of bits run through the shapes (red to pink, violet patches), sparks at their edges
  uniform vec2 uFlowOff;    // their slow drift
  uniform vec4 uSk[3];      // the skulls: x, y (map units), height (map units), how strong
  uniform vec2 uSkR[3];     // cos, sin of each skull's turn
  uniform vec3 uColA, uColB;
  uniform vec4 uRing;       // a floor change: the ring's radius and half width (map units), which side this pass keeps (1 inside, -1 outside, 0 no ring), its glow
  out vec4 o;
  const vec3 RED = vec3(1.0, 0.18, 0.23);
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float lumAt(vec2 uv) { return dot(texture(uPic, uv).rgb, vec3(0.299, 0.587, 0.114)); }
  float fineAt(vec2 uv, vec2 d) {
    float tl = lumAt(uv + vec2(-d.x, -d.y)), t = lumAt(uv + vec2(0, -d.y)), tr = lumAt(uv + vec2(d.x, -d.y));
    float l = lumAt(uv + vec2(-d.x, 0)), r = lumAt(uv + vec2(d.x, 0));
    float bl = lumAt(uv + vec2(-d.x, d.y)), b = lumAt(uv + vec2(0, d.y)), br = lumAt(uv + vec2(d.x, d.y));
    float gx = -tl - 2.0 * l - bl + tr + 2.0 * r + br;
    float gy = -tl - 2.0 * t - tr + bl + 2.0 * b + br;
    return smoothstep(uFine.x, uFine.y, length(vec2(gx, gy)));
  }
  float gridLine(float u, float w) { float d = min(u, 1.0 - u); return exp(-(d * d) / (w * w)); }
  // the square a point lies in (r: 0 nothing, 1 gone, 2 and 3 pushed right and left, 4 burnt out; g: its part)
  vec4 cellAt(vec2 cf) {
    vec2 c = cf - uCellR.xy;
    if (c.x < 0.0 || c.y < 0.0 || c.x >= uCellR.z || c.y >= uCellR.w) return vec4(0.0, 0.5, 0.0, 0.0);
    return texelFetch(uCells, ivec2(c), 0);
  }
  float vn(vec2 p) {
    ivec2 i = ivec2(floor(p)); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float a = texelFetch(uNoiseT, i & 63, 0).r; float b = texelFetch(uNoiseT, (i + ivec2(1, 0)) & 63, 0).r;
    float c = texelFetch(uNoiseT, (i + ivec2(0, 1)) & 63, 0).r; float d = texelFetch(uNoiseT, (i + ivec2(1, 1)) & 63, 0).r;
    return a + (b - a) * f.x + (c - a) * f.y + (a - b - c + d) * f.x * f.y;
  }
  // the flowing shapes (p: squares from the jack-in point): two sizes of smooth noise, drifting against each other
  float flowAt(vec2 p) { return (vn(p / 6.0 + uFlowOff) + 0.45 * vn(p / 2.5 - uFlowOff * 1.7 + 17.0)) / 1.45; }
  vec4 scene(vec2 m, vec2 dots, float split) {
    vec2 q = m - uC; vec2 u = uC + vec2(q.x * uTurn.x + q.y * uTurn.y, -q.x * uTurn.y + q.y * uTurn.x);
    vec2 uv = (u - uP.xy) / uP.zw;
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0);
    // the bubble: whole squares round the jack-in point and the runner, a long soft edge. Outside it nothing is
    // drawn: the map shows as it is
    vec2 rel = m - uJack;
    vec2 cf = floor(rel / uG);
    vec2 cc = (cf + 0.5) * uG;
    float d = min(length(cc), length(cc + uJack - uRun));
    float z = clamp((uRad - d) / (uG * 6.0), 0.0, 1.0); z = z * z * (3.0 - 2.0 * z);
    if (z <= 0.002) return vec4(0.0);
    vec3 pic = texture(uPic, uv).rgb;
    if (split > 0.0) { pic.r = texture(uPic, uv + vec2(split, 0.0)).r; pic.b = texture(uPic, uv - vec2(split, 0.0)).b; } // (a torn band: its colours split)
    float lum = dot(pic, vec3(0.299, 0.587, 0.114));
    // each part's colour: the first, or (part by part, more each floor) the second, which turns red
    float part = cellAt(cf).g;
    vec3 ecol = part < uSh ? uColB : uColA;
    if (part < uAcc) ecol = RED;
    vec3 col = (lum * 0.55 + pic * 0.45) * uInn * 0.8 + lum * ecol * 0.25 * uInn * (1.0 - uFlow); // (10-12: no tint over the picture, Glinn 7 Dec 2026)
    // 10-12: flowing round shapes show the lines; between them it is dark. No red glow in them any more
    float rev = 1.0; float shape = 1.0; float ring = 0.0;
    if (uFlow > 0.0) {
      shape = smoothstep(uFlowThr - uFlowW, uFlowThr + uFlowW, flowAt(rel / uG)); rev = shape;
      if (uPulse.w > 0.0) { ring = smoothstep(uPulseW, 0.0, abs(length(m - uPulse.xy) - uPulse.z)) * uPulse.w; rev = max(rev, ring); }
      col *= 0.25 + 0.75 * rev;
    }
    if (rev > 0.002) {
      float dotUV = 1.0 / uK / uP.z;
      vec2 dd = vec2(max(uTexel.x, dotUV), max(uTexel.y, dotUV * uP.z / uP.w));
      if (uHasStrong > 0.5 && uEdge > 0.0) {
        float e = texture(uStrong, uv).r;
        vec2 s2 = dd * 2.5;
        float eg = 0.25 * (texture(uStrong, uv + vec2(s2.x, 0)).r + texture(uStrong, uv - vec2(s2.x, 0)).r + texture(uStrong, uv + vec2(0, s2.y)).r + texture(uStrong, uv - vec2(0, s2.y)).r);
        col += ecol * (e * 0.9 + eg * 0.5) * uEdge * rev * (1.0 + ring * 0.8);
      }
      if (uNoise > 0.0) col += ecol * fineAt(uv, dd) * uNoise * rev * (1.0 + ring * 0.8);
      if (uGrid > 0.0) {
        vec2 g1 = fract(rel / uG); vec2 g5 = fract(rel / (uG * 5.0));
        float w1 = 0.9 / uK / uG; float w5 = 1.2 / uK / (uG * 5.0);
        float grd = 0.4 * max(gridLine(g1.x, w1), gridLine(g1.y, w1)) + 0.6 * max(gridLine(g5.x, w5), gridLine(g5.y, w5));
        col += ecol * grd * uGrid * rev * 0.6;
      }
    }
    if (uFlow > 0.0) {
      if (uWall > 0.0 && shape > 0.01) { // strands of bits (0 and 1, sharp) running through the shapes, each at its own pace
        vec2 sp = rel / uG;
        float sx = sp.x / 0.2; float si = floor(sx); float hs = hash(vec2(si, 7.0)); // (a place for a digit: 0.2 by 0.28 squares)
        float by = sp.y / 0.28 + uT * (1.0 + floor(hs * 4.0)) * 0.25 * (hs > 0.5 ? 1.0 : -1.0) + hs * 9.0; // (600 s times the pace is a whole number: the time wraps there)
        float bi = floor(by); vec2 c = (vec2(fract(sx), fract(by)) - 0.5) * vec2(0.2, 0.28); // (in squares)
        float hb = hash(vec2(si * 1.31 + 3.0, bi * 0.73 + 1.0));
        float dot1 = 1.0 / (uK * uG);                   // one screen dot, in squares
        float sw = max(0.009, 0.55 * dot1);             // half the stroke: thin, never thinner than a dot
        float one = smoothstep(sw + dot1, sw, abs(c.x)) * smoothstep(0.1 + dot1, 0.1, abs(c.y));
        vec2 q = abs(c) - vec2(0.038, 0.071);           // a box with round corners, its outline
        float dz = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.02;
        float zero = smoothstep(sw + dot1, sw, abs(dz));
        float glyph = hb < 0.14 ? 0.0 : (hb < 0.57 ? zero : one); // (some places stay empty)
        float lit = smoothstep(0.25, 0.75, vn(vec2(si * 0.31, bi * 0.09) + uFlowOff * 2.0));
        float viol = smoothstep(0.55, 0.8, vn(sp / 9.0 - uFlowOff * 0.8 + 31.0));
        vec3 wc = mix(mix(RED, vec3(1.0, 0.22, 0.72), smoothstep(0.2, 0.9, lit)), vec3(0.38, 0.3, 0.95), viol * 0.75);
        float head = step(0.94, hash(vec2(si * 0.77, bi + floor(uT * 3.0) * 0.13))); // now and then one flares white
        col += (wc * (0.3 + 0.7 * lit) + vec3(1.0, 0.85, 0.9) * head * 0.6) * glyph * shape * uWall * 0.8;
        float rim = shape * (1.0 - shape) * 4.0; // sparks where a shape ends
        col += vec3(1.0, 0.55, 0.85) * step(0.9, hash(floor(sp / 0.0733) + floor(uT * 9.0) * 0.37)) * rim * uWall * 0.7; // (their dots a third of what they were)
      }
      for (int i = 0; i < 3; i++) { // skulls, part of the shapes: the texture goes quiet where one is
        if (uSk[i].w <= 0.0) continue;
        vec2 l = (m - uSk[i].xy) / uSk[i].z; l = vec2(l.x * uSkR[i].x + l.y * uSkR[i].y, -l.x * uSkR[i].y + l.y * uSkR[i].x) + 0.5;
        if (l.x <= 0.0 || l.y <= 0.0 || l.x >= 1.0 || l.y >= 1.0) continue;
        vec2 suv = vec2((l.x + float(i)) / 3.0, l.y);
        float s = texture(uSkull, suv).r; float sil = clamp(textureLod(uSkull, suv, 4.5).r * 5.0, 0.0, 1.0);
        float k = clamp(rev * 1.25 + 0.12, 0.0, 1.0) * uSk[i].w;
        col *= 1.0 - 0.85 * sil * k;
        col += RED * s * k * 0.59 + vec3(1.0, 0.6, 0.6) * s * s * k * 0.16;
      }
    }
    // floor 8: a red breath, strongest at the edges
    if (uAlarm > 0.0) { float v = length(dots / uSize - 0.5); col += RED * (pow(clamp(v * 1.6, 0.0, 1.0), 1.5) * 0.32 + 0.04) * uAlarm; }
    return vec4(col * z, z);
  }
  void main() {
    vec2 dots = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
    // screen tears: bands pushed aside (a glitch, a new floor)
    float amt = clamp(uBurst, 0.0, 1.0);
    float bandY = floor(dots.y / (uSize.y / 46.0));
    float tk = floor(uT * 7.0);
    float torn = step(1.0 - 0.3 * amt, hash(vec2(bandY, tk))) * step(0.001, amt);
    float shift = (hash(vec2(bandY, tk + 3.0)) - 0.5) * uSize.x * 0.07 * amt * torn;
    vec2 m = (dots + vec2(shift, 0.0) - uEF) / uK;
    float split = torn > 0.5 ? uSize.x * 0.004 * (0.5 + amt) / uK / uP.z : 0.0;
    // glitch squares (from floor 7): a square gone, pushed aside with its colours split, or burnt out
    float st = 0.0;
    if (uGl > 0.0) st = floor(cellAt(floor(((dots - uEF) / uK - uJack) / uG)).r * 255.0 + 0.5);
    if (st == 2.0 || st == 3.0) { m.x += (st == 2.0 ? 1.0 : -1.0) * uPush * uG; split = max(split, 0.3 * uG / uP.z); }
    vec4 c = scene(m, dots, split);
    if (c.a <= 0.0) { o = vec4(0.0); return; }
    vec3 col = c.rgb;
    if (st == 1.0) col = uColB * (0.5 + 0.5 * sign(sin(dots.y * 1.6))) * 0.02 * c.a;
    else if (st == 4.0) col = uColB * 0.85 * c.a;
    else if (st >= 2.0) col *= 1.15;
    // a glitch: red bars across
    if (uAngry > 0.0) {
      float b2 = floor(dots.y / (uSize.y / 120.0));
      float k2 = floor(uT * 11.0);
      if (hash(vec2(b2, k2)) > 1.0 - uAngry / 520.0) {
        float x0 = hash(vec2(b2 + 1.0, k2)); float len = 0.08 + 0.3 * hash(vec2(b2, k2 + 5.0));
        float xs = dots.x / uSize.x;
        if (xs > x0 && xs < x0 + len) col = mix(col, RED * c.a, 0.75);
      }
    }
    // a floor change (6 Dec 2026): two passes laid over each other, the floor before outside the ring, the new one
    // inside it, a soft band between them; the ring itself glows in the new floor's colour
    float rk = 1.0;
    if (uRing.z != 0.0) {
      float dr = length((dots - uEF) / uK - uJack);
      float wout = smoothstep(uRing.x - uRing.y, uRing.x + uRing.y, dr);
      rk = uRing.z > 0.0 ? 1.0 - wout : wout;
      if (uRing.z > 0.0) { float q = (dr - uRing.x) / uRing.y; col += (uSh < 0.5 ? uColA : uColB) * c.a * exp(-q * q) * uRing.w; rk = max(rk, exp(-q * q) * 0.5); }
    }
    o = vec4(col * uAlpha * rk, c.a * uAlpha * rk);
  }`;

  // 64 x 64 numbers the flowing shapes are made of; the same ones in the shader (a texture) and here (for the view, which
  // must know where a shape is to show a wall or to seat a skull)
  const NOISE = (() => { const a = new Uint8Array(64 * 64); let s = 20261207; for (let i = 0; i < a.length; i++) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; a[i] = (s >>> 16) & 255; } return a; })();
  const vn = (x, y) => {
    const ix = Math.floor(x); const iy = Math.floor(y); let fx = x - ix; let fy = y - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const at = (i, j) => NOISE[((j & 63) << 6) | (i & 63)] / 255;
    const a = at(ix, iy); const b = at(ix + 1, iy); const c = at(ix, iy + 1); const d = at(ix + 1, iy + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  // the shapes' field at px, py (squares from the jack-in point), drifted by ox, oy: as flowAt in the shader
  const flowAt = (px, py, ox, oy) => (vn(px / 6 + ox, py / 6 + oy) + 0.45 * vn(px / 2.5 - ox * 1.7 + 17, py / 2.5 - oy * 1.7 + 17)) / 1.45;
  // the field's value above which `share` of the screen lies (measured once)
  let flowSorted = null;
  const flowThr = (share) => {
    if (!flowSorted) { const v = []; for (let y = 0; y < 384; y += 1.7) for (let x = 0; x < 384; x += 1.7) v.push(flowAt(x, y, 0, 0)); flowSorted = Float32Array.from(v).sort(); }
    return flowSorted[Math.min(flowSorted.length - 1, Math.max(0, Math.round((1 - share) * (flowSorted.length - 1))))];
  };
  const flowDrift = (t, n) => { const a = (t / 600) * Math.PI * 2 * Math.max(1, Math.round(n || 1)); return [Math.cos(a) * 1.2, Math.sin(a) * 1.2]; }; // (n times round in 600 s, a whole number: t wraps there)
  const FLOW_W = 0.05;
  // how much of a point the shapes show (0 … 1), as the shader's rev
  const flowShow = (px, py, share, t, n) => { const [ox, oy] = flowDrift(t, n); const thr = flowThr(share) + 0.012 * Math.sin((t * Math.PI * 2) / 6); const u = Math.min(1, Math.max(0, (flowAt(px, py, ox, oy) - (thr - FLOW_W)) / (2 * FLOW_W))); return u * u * (3 - 2 * u); };
  // the three skulls (Higgsfield, 7 Dec 2026): grey on black, side by side in one picture
  const SKULLS = ['front', 'scream', 'side'];
  let skullAtlas = null; let skullWait = null;
  function skulls(onReady) {
    if (skullAtlas) return skullAtlas;
    if (!skullWait) {
      skullWait = Promise.all(SKULLS.map((n) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = `net/skull_${n}.webp`; }))).then((ims) => {
        const c = document.createElement('canvas'); c.width = 512 * 3; c.height = 512; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
        ims.forEach((im, i) => { if (!im) return; const k = Math.min(480 / im.width, 480 / im.height); x.drawImage(im, i * 512 + 256 - (im.width * k) / 2, 256 - (im.height * k) / 2, im.width * k, im.height * k); });
        skullAtlas = c; if (onReady) onReady();
      });
    }
    return null;
  }

  // the strong shapes of a picture (lum: luminance 0-255, w x h; sq: a grid square in its dots): smooth a little, Sobel,
  // keep the top 8 %, then only the joined shapes whose box is at least 1.5 squares across. Returns a Uint8Array mask
  function strongMask(lum, w, h, sq) {
    const r = Math.max(1, Math.round(sq * 0.06));
    const box = (src, dst, horiz) => { // a box blur along rows or columns
      const n = horiz ? w : h; const m = horiz ? h : w; const step = horiz ? 1 : w; const line = horiz ? w : 1;
      for (let j = 0; j < m; j++) {
        const o0 = j * line; let acc = 0;
        for (let i = -r; i <= r; i++) acc += src[o0 + Math.min(n - 1, Math.max(0, i)) * step];
        for (let i = 0; i < n; i++) {
          dst[o0 + i * step] = acc / (2 * r + 1);
          acc += src[o0 + Math.min(n - 1, i + r + 1) * step] - src[o0 + Math.max(0, i - r) * step];
        }
      }
    };
    const A = new Float32Array(lum); const B = new Float32Array(w * h);
    box(A, B, true); box(B, A, false); box(A, B, true); box(B, A, false);
    const mag = new Float32Array(w * h); let top = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = -A[i - w - 1] - 2 * A[i - 1] - A[i + w - 1] + A[i - w + 1] + 2 * A[i + 1] + A[i + w + 1];
      const gy = -A[i - w - 1] - 2 * A[i - w] - A[i - w + 1] + A[i + w - 1] + 2 * A[i + w] + A[i + w + 1];
      const v = Math.hypot(gx, gy); mag[i] = v; if (v > top) top = v;
    }
    const BINS = 1024; const hist = new Uint32Array(BINS);
    for (let i = 0; i < mag.length; i++) hist[Math.min(BINS - 1, Math.floor((mag[i] / (top || 1)) * BINS))]++;
    let cut = 0; let acc = 0; const want = mag.length * 0.92;
    for (let i = 0; i < BINS; i++) { acc += hist[i]; if (acc >= want) { cut = ((i + 1) / BINS) * top; break; } }
    const on = new Uint8Array(w * h); for (let i = 0; i < on.length; i++) on[i] = mag[i] > cut ? 1 : 0;
    const out = new Uint8Array(w * h); const seen = new Uint8Array(w * h); const stack = new Int32Array(w * h); const pts = new Int32Array(w * h);
    const need = 1.5 * sq;
    for (let s0 = 0; s0 < on.length; s0++) {
      if (!on[s0] || seen[s0]) continue;
      let sp = 0; let np = 0; stack[sp++] = s0; seen[s0] = 1;
      let x0 = w; let x1 = 0; let y0 = h; let y1 = 0;
      while (sp) {
        const i = stack[--sp]; pts[np++] = i; const x = i % w; const y = (i - x) / w;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx; const yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const k = yy * w + xx; if (on[k] && !seen[k]) { seen[k] = 1; stack[sp++] = k; }
        }
      }
      if (Math.max(x1 - x0, y1 - y0) >= need) for (let q = 0; q < np; q++) out[pts[q]] = 255;
    }
    return out;
  }

  const image = (url) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(`picture ${url}`)); i.src = url; });
  async function bitmapOf(url) {
    const i = await image(url);
    const k = Math.min(1, MAX_TEX / Math.max(i.naturalWidth, i.naturalHeight));
    if (typeof createImageBitmap !== 'function') return i;
    return createImageBitmap(i, { resizeWidth: Math.max(1, Math.round(i.naturalWidth * k)), resizeHeight: Math.max(1, Math.round(i.naturalHeight * k)), resizeQuality: 'high' }).catch(() => i);
  }

  class Layer {
    constructor(el, onChange, onGone) {
      Object.assign(this, { el, onChange, onGone, dead: false, lost: false, goneT: 0, want: '', state: 'off', tex: null, size: [1, 1], video: null, ana: null, strong: null, strongSq: 0 });
      this.gl = el.getContext('webgl2', ATTRS);
      if (!this.gl) throw new Error('no WebGL 2 for the NET');
      this.onLost = (e) => { e.preventDefault(); this.ok = false; this.lost = true; clearTimeout(this.goneT); this.goneT = setTimeout(() => { if (!this.dead && this.lost && this.onGone) this.onGone(); }, GONE_MS); };
      this.back = () => { clearTimeout(this.goneT); this.lost = false; this.start(); const w = this.wantSrc; this.want = ''; if (w) this.source(w); this.onChange(); };
      el.addEventListener('webglcontextlost', this.onLost); el.addEventListener('webglcontextrestored', this.back);
      this.start();
    }
    start() {
      const gl = this.gl;
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
      const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {}; this.prog = p; this.u = (n) => (n in u ? u[n] : (u[n] = gl.getUniformLocation(p, n)));
      this.quad = gl.createVertexArray(); gl.bindVertexArray(this.quad);
      const qb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, qb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
      this.tex = null; this.sTex = null; this.strongSq = 0; this.cTex = null; this.cVer = null; this.nTex = null; this.kTex = null; this.ok = true;
    }
    // the map picture: { key, url } or { key, video } (a video map: its picture each frame)
    source(s) {
      this.wantSrc = s;
      if (!s) { this.want = ''; this.state = 'off'; this.video = null; this.ana = null; return; }
      if (s.key === this.want) return;
      this.want = s.key; this.state = 'loading'; this.video = s.video || null; this.ana = null; this.strongSq = 0;
      if (s.video) { this.state = 'ready'; return; }
      bitmapOf(s.url).then((b) => {
        if (this.dead || this.want !== s.key || !this.ok) { if (b.close) b.close(); return; }
        this.upload(b); this.analyse(b); if (b.close) b.close(); this.state = 'ready'; this.onChange();
      }).catch((err) => { this.state = `failed: ${err && err.message}`; this.onChange(); });
    }
    upload(img) {
      const gl = this.gl;
      if (!this.tex) this.tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.size = [img.videoWidth || img.naturalWidth || img.width || 1, img.videoHeight || img.naturalHeight || img.height || 1];
    }
    // a grey copy of the picture, at most 1400 dots, to find its strong shapes in (once per map and grid size)
    analyse(img) {
      try {
        const w0 = img.width || img.naturalWidth; const h0 = img.height || img.naturalHeight; const k = Math.min(1, 1400 / Math.max(w0, h0));
        const w = Math.max(8, Math.round(w0 * k)); const h = Math.max(8, Math.round(h0 * k));
        const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, w, h);
        const d = x.getImageData(0, 0, w, h).data; const lum = new Float32Array(w * h);
        for (let i = 0; i < lum.length; i++) lum[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
        // the fine edges' 78th and 96th percentile: a busy picture shows no more of them than a calm one
        const hist = new Uint32Array(512); let n = 0;
        for (let y = 1; y < h - 1; y += 2) for (let x0 = 1; x0 < w - 1; x0 += 2) {
          const i = y * w + x0; const L = (dx, dy) => lum[i + dy * w + dx];
          const gx = -L(-1, -1) - 2 * L(-1, 0) - L(-1, 1) + L(1, -1) + 2 * L(1, 0) + L(1, 1);
          const gy = -L(-1, -1) - 2 * L(0, -1) - L(1, -1) + L(-1, 1) + 2 * L(0, 1) + L(1, 1);
          hist[Math.min(511, Math.floor((Math.hypot(gx, gy) / 255) * 128))]++; n++;
        }
        const pct = (p) => { let c = 0; for (let b = 0; b < 512; b++) { c += hist[b]; if (c >= n * p) return (b + 0.5) / 128; } return 4; };
        const lo = Math.max(0.05, pct(0.78)); this.fine = [lo, Math.max(lo + 0.05, pct(0.96))];
        this.ana = { lum, w, h };
      } catch { this.ana = null; }
    }
    // the strong shapes for a grid square of sqFrac of the picture's width (found at about 20 dots a square)
    strongFor(sqFrac) {
      const A = this.ana; if (!A || !(sqFrac > 0)) return false;
      const sq = sqFrac * A.w;
      if (this.sTex && Math.abs(sq - this.strongSq) < 0.5) return true;
      let { lum, w, h } = A; let s = sq;
      const k = Math.min(1, 20 / sq);
      if (k < 0.95) { // (smaller first: a square of about 20 dots)
        const w2 = Math.max(8, Math.round(w * k)); const h2 = Math.max(8, Math.round(h * k)); const l2 = new Float32Array(w2 * h2);
        for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) l2[y * w2 + x] = lum[Math.min(h - 1, Math.floor(y / k)) * w + Math.min(w - 1, Math.floor(x / k))];
        lum = l2; w = w2; h = h2; s = sq * k;
      }
      const t0 = performance.now();
      const mask = strongMask(lum, w, h, s);
      this.strongMs = Math.round(performance.now() - t0);
      const gl = this.gl;
      if (!this.sTex) this.sTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.sTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, mask);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.strongSq = sq; let n = 0; for (let i = 0; i < mask.length; i++) if (mask[i]) n++; this.strongShare = Math.round((n / mask.length) * 1000) / 1000;
      return true;
    }
    clear() { if (!this.ok || this.lost) return; const gl = this.gl; gl.viewport(0, 0, this.el.width, this.el.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); this.drawn = false; }
    // f: { k, E, F, turn, cx, cy, p: {x,y,w,h}, jx, jy, rx, ry, g, rad, t, look, burst, angry, alarm, pulseR, pulseW, alpha,
    //      ring: { look, r, w, glow } while a floor changes: the look before, drawn outside the ring }
    frame(f) {
      if (!this.ok || this.lost || this.state !== 'ready') { this.clear(); return false; }
      const gl = this.gl;
      if (this.video) { if (this.video.readyState < 2) { this.clear(); return false; } this.upload(this.video); }
      if (!this.tex) return false;
      const strong = !this.video && this.strongFor(f.g / f.p.w);
      const W = this.el.width; const H = this.el.height;
      gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.prog); gl.bindVertexArray(this.quad);
      const RG = f.ring && f.ring.look ? f.ring : null; this.passes = 0;
      for (const [L, side] of RG ? [[RG.look, -1], [f.look, 1]] : [[f.look, 0]]) { // (a floor change: the floor before, then the new one added to it)
      gl.uniform4f(this.u('uRing'), RG ? RG.r : 0, RG ? Math.max(1e-3, RG.w) : 1, side, RG ? RG.glow || 0 : 0);
      if (side > 0) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); }
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.uniform1i(this.u('uPic'), 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, strong ? this.sTex : this.tex); gl.uniform1i(this.u('uStrong'), 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1f(this.u('uHasStrong'), strong ? 1 : 0);
      const fn = this.fine || [0.12, 0.5]; gl.uniform2f(this.u('uFine'), fn[0], fn[1]);
      gl.uniform2f(this.u('uTexel'), 1 / this.size[0], 1 / this.size[1]);
      gl.uniform2f(this.u('uSize'), W, H);
      gl.uniform1f(this.u('uK'), f.k); gl.uniform2f(this.u('uEF'), f.E, f.F);
      gl.uniform2f(this.u('uTurn'), Math.cos(f.turn), Math.sin(f.turn)); gl.uniform2f(this.u('uC'), f.cx, f.cy);
      gl.uniform4f(this.u('uP'), f.p.x, f.p.y, f.p.w, f.p.h);
      gl.uniform2f(this.u('uJack'), f.jx, f.jy); gl.uniform2f(this.u('uRun'), f.rx ?? f.jx, f.ry ?? f.jy);
      gl.uniform1f(this.u('uG'), f.g); gl.uniform1f(this.u('uRad'), f.rad);
      gl.uniform1f(this.u('uT'), f.t);
      const flow = L.flow > 0; const drift = flowDrift(f.t, L.drift);
      for (const [n, v] of [['uInn', L.inn], ['uEdge', L.edge], ['uNoise', L.noise], ['uGrid', L.grid], ['uAlarm', f.alarm || 0], ['uBurst', f.burst || 0], ['uAngry', f.angry || 0], ['uAlpha', f.alpha],
        ['uSh', L.sh], ['uAcc', L.accents || 0], ['uGl', L.gl > 0 && f.cells ? 1 : 0], ['uPush', 1.5 + 4 * (L.gl || 0)],
        ['uFlow', flow ? 1 : 0], ['uFlowThr', flow ? flowThr(L.flow) + 0.012 * Math.sin((f.t * Math.PI * 2) / 6) : 0], ['uFlowW', FLOW_W], ['uWall', L.wall || 0], ['uPulseW', f.pulse ? f.pulse.w : 1]]) gl.uniform1f(this.u(n), v);
      gl.uniform4f(this.u('uPulse'), f.pulse ? f.pulse.x : 0, f.pulse ? f.pulse.y : 0, f.pulse ? f.pulse.r : 0, f.pulse ? f.pulse.a : 0);
      gl.uniform2f(this.u('uFlowOff'), drift[0], drift[1]);
      gl.uniform3f(this.u('uColA'), L.colA[0] / 255, L.colA[1] / 255, L.colA[2] / 255);
      gl.uniform3f(this.u('uColB'), L.colB[0] / 255, L.colB[1] / 255, L.colB[2] / 255);
      // the cells: one dot a grid square (which part, what a glitch does to it); sent again only when they change
      const C = f.cells;
      gl.activeTexture(gl.TEXTURE2);
      if (!this.cTex) { this.cTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.cTex); for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST); for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE); this.cVer = null; }
      gl.bindTexture(gl.TEXTURE_2D, this.cTex);
      if (C && C.ver !== this.cVer) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, C.cols, C.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, C.data); this.cVer = C.ver; } else if (!C && this.cVer === null) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 128, 0, 0])); this.cVer = 'none'; }
      gl.uniform1i(this.u('uCells'), 2);
      gl.uniform4f(this.u('uCellR'), C ? C.ox : 0, C ? C.oy : 0, C ? C.cols : 0, C ? C.rows : 0);
      // the noise the shapes are made of
      gl.activeTexture(gl.TEXTURE3);
      if (!this.nTex) { this.nTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.nTex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 64, 64, 0, gl.RED, gl.UNSIGNED_BYTE, NOISE); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST); for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.REPEAT); }
      gl.bindTexture(gl.TEXTURE_2D, this.nTex); gl.uniform1i(this.u('uNoiseT'), 3);
      // the skulls (12): their picture once it has loaded
      gl.activeTexture(gl.TEXTURE4);
      const sk = new Float32Array(12); const skr = new Float32Array(6); let skN = 0;
      if (L.skulls && f.skulls && f.skulls.length) {
        const at = skulls(this.onChange);
        if (at && !this.kTex) { this.kTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.kTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, at); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE); }
        if (this.kTex) for (const k of f.skulls) { const i = k.i; if (!(i >= 0 && i < 3)) continue; sk.set([k.x, k.y, k.h, k.a], i * 4); skr.set([Math.cos(k.rot || 0), Math.sin(k.rot || 0)], i * 2); if (k.a > 0) skN++; }
      }
      gl.bindTexture(gl.TEXTURE_2D, this.kTex || this.nTex); gl.uniform1i(this.u('uSkull'), 4);
      gl.uniform4fv(this.u('uSk'), sk); gl.uniform2fv(this.u('uSkR'), skr); this.skullsDrawn = skN;
      gl.activeTexture(gl.TEXTURE0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); this.passes++;
      if (side > 0) gl.disable(gl.BLEND);
      }
      gl.bindVertexArray(null);
      this.drawn = true;
      return true;
    }
    read(x, y) { const gl = this.gl; const px = new Uint8Array(4); gl.readPixels(Math.round(x), this.el.height - 1 - Math.round(y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return [...px]; }
    destroy() { this.dead = true; clearTimeout(this.goneT); this.el.removeEventListener('webglcontextlost', this.onLost); this.el.removeEventListener('webglcontextrestored', this.back); const x = this.gl.getExtension('WEBGL_lose_context'); if (x) try { x.loseContext(); } catch { /* */ } }
  }
  function layer(el, onChange, onGone) { if (!supported()) return null; try { return new Layer(el, onChange, onGone); } catch (err) { console.error(err); return null; } }
  return { supported, layer, flowShow, flowAt, flowThr, flowDrift, SKULLS };
})();
