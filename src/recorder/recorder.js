'use strict';
// Record a loop of the TV (Glinn, 4 Dec 2026). This hidden window captures the TV window as Windows shows it, encodes
// it with Chromium's own encoder (the graphics card's where it has one: WebCodecs) and writes an MP4 (mp4-muxer).
//
// The loop: it records the length asked for plus BLEND seconds. The first BLEND seconds are kept aside (encoded, then
// decoded again at the end); the video itself starts after them, and its last BLEND seconds are blended from what was
// recorded then into those first seconds. So the video's last picture flows into its first: a player that loops it
// shows no jump.
//
// Frames come from the capture whenever the TV changes; the video has a steady 30 a second: each tick takes the newest
// picture (a still TV gives the same picture again).
(() => {
  const R = window.rec;
  const BLEND = 2; // seconds
  let job = null;
  R.onStart((o) => {
    if (job) { R.fail('already recording'); return; }
    job = { cancel: false };
    run(o, job).catch((err) => R.fail(job && job.cancel ? 'cancelled' : (err && err.message) || String(err))).finally(() => { job = null; });
  });
  R.onCancel(() => { if (job) job.cancel = true; });

  // the codec for a size: H.264 High at the level the size needs
  const avcFor = (w, h) => (w * h <= 921600 ? 'avc1.64001f' : w * h <= 2228224 ? 'avc1.640028' : 'avc1.640033');
  async function configFor(w, h, fps) {
    const base = { codec: avcFor(w, h), width: w, height: h, framerate: fps, bitrate: Math.round(w * h * fps * 0.15), latencyMode: 'realtime', avc: { format: 'avc' } };
    for (const hardwareAcceleration of ['prefer-hardware', 'no-preference']) {
      const cfg = { ...base, hardwareAcceleration };
      try { const s = await VideoEncoder.isConfigSupported(cfg); if (s.supported) return cfg; } catch { /* */ }
    }
    return null;
  }

  async function run(o, me) {
    const T = Math.max(3, Number(o.seconds) || 20); const F = Math.min(BLEND, T / 3); const fps = o.fps || 30;
    const tick = 1e6 / fps; // µs
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: o.sourceId, maxWidth: o.w || 3840, maxHeight: o.h || 2160, maxFrameRate: fps } } });
    const track = stream.getVideoTracks()[0];
    const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
    let enc = null; let first = null; let muxer = null; let target = null; let canvas = null; let ctx = null;
    let W = 0; let H = 0; let scale = 1; let hw = '';
    const firstChunks = []; let firstCfg = null; let failure = null;
    const fail = (e) => { failure = failure || e; };
    let dec = null; const decoded = []; let fed = 0; let flushed = false; let wake = null;
    let prev = null; let t0 = null; let next = 0; let k = 0; let lastKey = -1e9; let lastSaid = 0;
    let yuv = null; // the blend's planes: [live, kept, out] (blendOf)
    const end = (T + F) * 1e6; const frames = { kept: 0, out: 0, blended: 0 };
    try {
      for (;;) {
        if (me.cancel) throw new Error('cancelled');
        if (failure) throw failure;
        const { value: frame, done } = await reader.read();
        if (done) throw new Error('the TV stopped sending pictures');
        if (t0 == null) {
          t0 = frame.timestamp;
          // the size: the TV's own, made even; past what the encoder takes, the largest that fits into 1080p
          const fw = frame.displayWidth; const fh = frame.displayHeight;
          let cfg = await configFor(fw & ~1, fh & ~1, fps);
          if (!cfg) { scale = Math.min(1, 1920 / fw, 1080 / fh); cfg = await configFor(Math.round(fw * scale) & ~1, Math.round(fh * scale) & ~1, fps); }
          if (!cfg) throw new Error('no video encoder on this computer');
          W = cfg.width; H = cfg.height; hw = cfg.hardwareAcceleration;
          target = new Mp4Muxer.ArrayBufferTarget();
          muxer = new Mp4Muxer.Muxer({ target, video: { codec: 'avc', width: W, height: H, frameRate: fps }, fastStart: 'in-memory', firstTimestampBehavior: 'offset' });
          enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: fail });
          enc.configure(cfg);
          first = new VideoEncoder({ output: (chunk, meta) => { firstChunks.push(chunk); if (meta && meta.decoderConfig) firstCfg = meta.decoderConfig; }, error: fail });
          first.configure(cfg);
          canvas = new OffscreenCanvas(W, H); ctx = canvas.getContext('2d', { alpha: false });
        }
        const t = frame.timestamp - t0;
        // every tick up to this picture shows the picture before it
        if (prev) while (next < t && next < end) { await emit(prev, next); next = ++k * tick; }
        if (prev) prev.close();
        prev = frame;
        if (next >= end) break;
        if (t - lastSaid > 400000) { lastSaid = t; R.progress({ at: Math.min(T + F, t / 1e6), of: T + F }); }
      }
      await enc.flush();
      muxer.finalize();
      R.done(new Uint8Array(target.buffer), { w: W, h: H, fps, seconds: T, blend: F, hw, frames });
    } finally {
      try { reader.cancel(); } catch { /* */ }
      track.stop();
      if (prev) try { prev.close(); } catch { /* */ }
      for (const f of decoded) try { f.close(); } catch { /* */ }
      for (const c of [enc, first, dec]) if (c && c.state !== 'closed') try { c.close(); } catch { /* */ }
    }

    // a picture at the TV's size, or drawn smaller; or the blend of two pictures
    function frameOf(src, at, over, a) {
      if (scale === 1 && !over) return new VideoFrame(src, { timestamp: at, duration: tick });
      ctx.globalAlpha = 1; ctx.drawImage(src, 0, 0, W, H);
      if (over) { ctx.globalAlpha = a; ctx.drawImage(over, 0, 0, W, H); ctx.globalAlpha = 1; }
      return new VideoFrame(canvas, { timestamp: at, duration: tick });
    }
    // (14 Dec 2026) The blend at the TV's size is made in the pictures' own form (Y, U, V), not on the canvas: the plain
    // pictures go to the encoder as they come, and a picture that went through RGB came back a little lighter and
    // shifted in colour. On a lit map that was a jump where the blend began and at the loop's seam.
    async function planes(f, into) { // the frame's Y, U and V planes, packed as I420 at W x H; false: a form not handled here
      const fmt = f.format;
      if (!['I420', 'I420A', 'NV12'].includes(fmt)) return false;
      const raw = new Uint8Array(f.allocationSize({ rect: { x: 0, y: 0, width: W, height: H } }));
      const L = await f.copyTo(raw, { rect: { x: 0, y: 0, width: W, height: H } });
      const cw = W >> 1; const ch = H >> 1; const u0 = W * H; const v0 = u0 + cw * ch;
      for (let y = 0; y < H; y++) into.set(raw.subarray(L[0].offset + y * L[0].stride, L[0].offset + y * L[0].stride + W), y * W);
      if (fmt === 'NV12') {
        for (let y = 0; y < ch; y++) { const r = L[1].offset + y * L[1].stride; const o = y * cw; for (let x = 0; x < cw; x++) { into[u0 + o + x] = raw[r + 2 * x]; into[v0 + o + x] = raw[r + 2 * x + 1]; } }
      } else {
        for (let y = 0; y < ch; y++) { into.set(raw.subarray(L[1].offset + y * L[1].stride, L[1].offset + y * L[1].stride + cw), u0 + y * cw); into.set(raw.subarray(L[2].offset + y * L[2].stride, L[2].offset + y * L[2].stride + cw), v0 + y * cw); }
      }
      return true;
    }
    async function blendOf(src, at, over, a) {
      if (scale === 1) {
        if (!yuv) { const n = W * H * 3 / 2; yuv = [new Uint8Array(n), new Uint8Array(n), new Uint8Array(n)]; }
        const [p, q, o] = yuv;
        if ((await planes(src, p)) && (await planes(over, q))) {
          const b = 1 - a;
          for (let i = 0; i < o.length; i++) o[i] = p[i] * b + q[i] * a + 0.5;
          return new VideoFrame(o, { format: 'I420', codedWidth: W, codedHeight: H, timestamp: at, duration: tick, colorSpace: src.colorSpace ? src.colorSpace.toJSON() : undefined });
        }
      }
      return frameOf(src, at, over, a);
    }
    async function room(e) { while (e.encodeQueueSize > 6) await new Promise((r) => e.addEventListener('dequeue', r, { once: true })); }
    async function emit(src, at) {
      if (at < F * 1e6) { // the first seconds: kept aside for the blend at the end
        await room(first);
        const f = frameOf(src, at); first.encode(f, { keyFrame: frames.kept === 0 }); f.close(); frames.kept++;
        return;
      }
      if (at >= T * 1e6 && first.state !== 'closed' && !dec) await startDecode();
      await room(enc);
      const outAt = at - F * 1e6;
      let f;
      if (at < T * 1e6) f = frameOf(src, outAt);
      else { const a = (at - T * 1e6) / (F * 1e6); const kept = await keptAt(at - T * 1e6); f = await blendOf(src, outAt, kept, a); frames.blended++; }
      const key = outAt - lastKey >= 2e6; if (key) lastKey = outAt;
      enc.encode(f, { keyFrame: key }); f.close(); frames.out++;
    }
    async function startDecode() {
      await first.flush(); first.close();
      if (!firstCfg || !firstChunks.length) throw new Error('the first seconds were not recorded');
      dec = new VideoDecoder({ output: (f) => { decoded.push(f); if (wake) { wake(); wake = null; } }, error: fail });
      dec.configure(firstCfg);
      feed();
    }
    function feed() {
      while (fed < firstChunks.length && decoded.length + dec.decodeQueueSize < 6) dec.decode(firstChunks[fed++]);
      if (fed >= firstChunks.length && !flushed) { flushed = true; dec.flush().then(() => { if (wake) { wake(); wake = null; } }).catch(fail); }
    }
    // the kept picture for a moment of the first seconds: the last one at or before it
    async function keptAt(at) {
      for (;;) {
        while (decoded.length > 1 && decoded[1].timestamp <= at) decoded.shift().close();
        feed();
        const last = flushed && dec.decodeQueueSize === 0 && fed >= firstChunks.length;
        if (decoded.length && (decoded.length > 1 || decoded[0].timestamp > at || last)) return decoded[0];
        if (last && !decoded.length) throw new Error('the first seconds could not be read back');
        if (failure) throw failure;
        await new Promise((r) => { wake = r; setTimeout(r, 50); });
      }
    }
  }
})();
