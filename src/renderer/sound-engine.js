// The sound window: everything the table hears, played in a hidden window of its own (its own
// process), so drawing lots of effects on the TV can't make the sound stutter.
// Two outputs, each its own audio context and so its own speaker:
//   ambience and music:  chapter ambience and the map's own sounds (looping with a crossfade at the
//                        loop point), fight music (while it plays, the ambience dips)
//   effects:             soundboard, spell sounds, thunder, the countdown's pulses and chimes
// Fades, crossfades, ducking (the ambience dips while an effect plays) and Quiet are gain ramps
// scheduled in the audio engine itself, so they stay smooth whatever else the computer is doing.
'use strict';

const SoundEngine = (() => {
  const ctx = new AudioContext({ latencyHint: 'playback' }); // ambience and music
  const fxCtx = new AudioContext({ latencyHint: 'interactive' }); // effects, as soon as they are asked for
  const bus = (to) => { const g = to.context.createGain(); g.connect(to); return g; };
  // (the self-test plays quietly: one more step before the speakers, so every gain the app sets and the test reads
  // stays what it is. ts.testVolume is 1 outside the self-test: nothing is put in the way then)
  const TEST_VOL = window.ts && typeof window.ts.testVolume === 'number' ? window.ts.testVolume : 1;
  const out = (c) => { if (TEST_VOL >= 1) return c.destination; const g = c.createGain(); g.gain.value = TEST_VOL; g.connect(c.destination); return g; };
  const master = bus(out(ctx)); // Quiet fades this to silence (and fxMaster)
  const duck = bus(master); // dips while an effect plays
  // (7 Dec 2026) the wall: deeper in the NET the table's sounds come as through a wall, only the bass at floor 6
  const wall = ctx.createBiquadFilter(); wall.type = 'lowpass'; wall.frequency.value = 20000; wall.Q.value = 0.5; wall.connect(duck);
  const world = bus(wall); // (6 Dec 2026) the table's own sounds: quieter each floor a netrunner goes down the NET
  const music = bus(world); // ambience and the map's sounds
  const fightBus = bus(world); // fight music
  const netBus = bus(duck); // (6 Dec 2026) the NET's own loops: hum, beeps, drone, Black ICE
  const fxMaster = bus(out(fxCtx));
  const sfxBus = bus(fxMaster);
  const synth = Synth.make(fxCtx, sfxBus);
  let musicSynth = null; // only for Test on the ambience speaker
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, Number(v) || 0));
  const r2 = (v) => Math.round(v * 100) / 100;
  const nameOf = (url) => { try { return decodeURIComponent(String(url).split('/').pop()); } catch { return String(url); } };
  const wake = () => { for (const c of [ctx, fxCtx]) if (c.state === 'suspended') c.resume().catch(() => {}); };
  let S = null;
  const errors = [];
  // a sound file that cannot be played: the GM is told, or its row and its pad say it plays
  const bad = (url, key = null) => { errors.push(nameOf(url)); try { window.ts.soundEvent({ kind: 'bad', name: nameOf(url), key }); } catch {} };
  const played = { net: [], board: [], spells: [], spellsOk: [], src: [], asked: [], thunders: 0, synth: {}, ducks: 0, tests: { music: 0, fx: 0 } };

  // move a gain to a value over some seconds, starting from wherever it is right now
  // (anchored at now: a ramp otherwise starts from the last scheduled point, which may be long past)
  // YL23: along a quarter sine, not a straight line: rising as sin, falling as 1 − cos, so a sound fading in over one
  // fading out keeps the same loudness (sin² + cos² = 1: no dip at a loop point) and a fade-out is heard from its start
  // instead of hanging on and dropping at the end
  function ramp(param, value, secs, c = ctx) {
    const t = c.currentTime;
    const v = param.value;
    const d = Math.max(0.02, secs);
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(t); else param.cancelScheduledValues(t);
    param.setValueAtTime(v, t);
    if (Math.abs(value - v) < 1e-4) return;
    const up = value > v; const n = 48; const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * Math.PI / 2; curve[i] = v + (value - v) * (up ? Math.sin(x) : 1 - Math.cos(x)); }
    curve[n - 1] = value;
    try { param.setValueCurveAtTime(curve, t + 0.005, d); } catch { param.linearRampToValueAtTime(value, t + d); }
  }

  // ---------- looping sounds ----------
  // Fades in, fades out when it ends, and crossfades its own loop point, so a track that was not
  // made to loop neither clicks nor cuts off. Two players take turns.
  const looping = new Set(); // every track still sounding, checked a few times a second for its loop point
  class Track {
    constructor(key, url, out, { volume = 0.6, muted = false, fade = 2, seamless = false } = {}) {
      Object.assign(this, { key, url, fade, seamless, voices: [], stopped: false, volume: clamp(volume), muted: !!muted });
      looping.add(this);
      this.out = ctx.createGain();
      this.out.gain.value = this.level();
      this.out.connect(out);
      this.voice();
    }
    level() { return this.muted ? 0 : this.volume; }
    set(volume, muted) {
      const v = clamp(volume); const m = !!muted;
      if (v === this.volume && m === this.muted) return;
      this.volume = v; this.muted = m;
      ramp(this.out.gain, this.level(), 0.3);
    }
    voice() {
      const el = new Audio();
      el.preload = 'auto';
      el.src = this.url;
      const g = ctx.createGain();
      g.gain.value = 0;
      ctx.createMediaElementSource(el).connect(g).connect(this.out);
      const v = { el, g, live: true, handing: false };
      this.voices.push(v);
      // a short sound (or one whose length is unknown) simply loops
      el.addEventListener('loadedmetadata', () => { if (this.seamless || !(el.duration > this.fade * 3)) el.loop = true; }); // (a sound made to loop loops as it is)
      el.addEventListener('playing', () => {
        if (!v.live || this.stopped) return;
        ramp(g.gain, 1, this.fade);
        for (const o of this.voices) if (o !== v && o.live) this.retire(o, this.fade); // the one before fades out underneath
      }, { once: true });
      el.addEventListener('error', () => { if (!v.live) return; bad(this.url); }, { once: true });
      wake();
      el.play().catch(() => {});
      return v;
    }
    retire(v, secs) {
      v.live = false;
      ramp(v.g.gain, 0, secs);
      setTimeout(() => this.drop(v), (secs + 0.3) * 1000);
    }
    drop(v) {
      v.el.pause();
      v.el.removeAttribute('src');
      v.el.load();
      v.g.disconnect();
      this.voices = this.voices.filter((x) => x !== v);
    }
    // a few times a second: shortly before the end, the next round starts underneath and takes over
    check() {
      if (this.stopped) return;
      const cur = this.voices[this.voices.length - 1];
      if (!cur || cur.handing || cur.el.loop || !(cur.el.duration > this.fade * 3)) return;
      if (cur.el.currentTime >= cur.el.duration - this.fade - 0.6) { cur.handing = true; this.voice(); }
    }
    stop(secs = this.fade) {
      if (this.stopped) return;
      this.stopped = true;
      for (const v of this.voices) if (v.live) this.retire(v, secs);
      setTimeout(() => { this.out.disconnect(); looping.delete(this); }, (secs + 0.6) * 1000);
    }
    info() {
      const v = this.voices[this.voices.length - 1];
      return {
        key: this.key, name: nameOf(this.url), volume: this.volume, muted: this.muted, voices: this.voices.length,
        t: v ? r2(v.el.currentTime) : 0, playing: !!v && !v.el.paused && v.el.readyState >= 2, gain: v ? r2(v.g.gain.value) : 0, out: r2(this.out.gain.value),
      };
    }
  }

  // ---------- ducking: the ambience and fight music dip while an effect plays ----------
  let ducking = 0;
  function duckStart() {
    if (!S || S.duck === false) return () => {};
    ducking++;
    played.ducks++;
    if (ducking === 1) ramp(duck.gain, 0.35, 0.12);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      ducking = Math.max(0, ducking - 1);
      setTimeout(() => { if (!ducking) ramp(duck.gain, 1, 0.9); }, 250);
    };
  }

  // ---------- sounds played once: soundboard, spells, thunder ----------
  const board = new Set();
  function playOnce(url, volume, { onPlaying, isBoard = false, loop = false, key = null } = {}) {
    wake();
    const el = new Audio();
    el.src = url;
    el.loop = !!loop; // (I8: a Soundboard pad set to Loop plays on until it is clicked again)
    const g = fxCtx.createGain();
    g.gain.value = clamp(volume);
    fxCtx.createMediaElementSource(el).connect(g).connect(sfxBus);
    const it = { el, g, key };
    let release = null;
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      if (release) release();
      board.delete(it);
      setTimeout(() => { el.removeAttribute('src'); el.load(); g.disconnect(); }, 100);
    };
    el.addEventListener('playing', () => { if (!loop) release = duckStart(); if (onPlaying) onPlaying(el); }, { once: true }); // (a looping pad is part of the scene: no dip)
    el.addEventListener('ended', end, { once: true });
    el.addEventListener('error', () => { if (!ended) bad(url, key); end(); }, { once: true });
    if (isBoard) board.add(it);
    el.play().catch(end);
    it.end = end;
    return it;
  }
  function stopBoard(key = null) {
    for (const it of [...board]) { if (key && it.key !== key) continue; ramp(it.g.gain, 0, 0.25, fxCtx); setTimeout(() => { it.el.pause(); it.end(); }, 300); }
  }

  // a short sound when a spell is cast (or cast again) on the live map
  const heard = new Map(); // spell id -> t0 of the cast already heard
  let soundsFor = null;
  function spellSounds(s) {
    const spells = s.spells || [];
    const fresh = soundsFor !== s.mapId; // a new live map: its spells are already there, stay quiet
    soundsFor = s.mapId;
    const now = Date.now();
    for (const sp of spells) {
      if (heard.get(sp.id) === sp.t0) continue;
      heard.set(sp.id, sp.t0);
      if (fresh || !s.open || sp.hidden || sp.muted || s.blackout || !s.sfx || !s.sfx.on || now - sp.t0 > 2500) continue;
      const skin = FXDATA.lookOf(typeof RULES_CPRED === 'object' && RULES_CPRED.lookOf ? RULES_CPRED.lookOf(sp) : sp.skin); // (5 Dec 2026: a Remaster damage name sounds as its look; 7 Dec 2026: a Cyberpunk RED area placed before sounds as its new look, as it is drawn)
      const url = (s.sfx.map && s.sfx.map[skin]) || FXDATA.spellSound(skin); // the GM can give a look its own sound file
      played.spells.push(sp.skin);
      const vol = s.sfx.volume ?? 0.7;
      const own = () => { played.asked.push({ skin: sp.skin, file: nameOf(url), at: Date.now() }); playOnce(url, vol, { onPlaying: () => { played.spellsOk.push(sp.skin); played.src.push(nameOf(url)); } }); };
      if (played.asked.length > 200) played.asked.splice(0, 100);
      const bang = FXDATA.spellBang ? FXDATA.spellBang(skin, url) : null; // (6 Dec 2026: a grenade lands with a bang, its own sound a moment later)
      if (bang) {
        played.asked.push({ skin: sp.skin, file: nameOf(bang.url), at: Date.now() });
        playOnce(bang.url, vol, { onPlaying: () => { played.src.push(nameOf(bang.url)); } });
        setTimeout(own, bang.after);
      } else own();
    }
    for (const id of heard.keys()) if (!spells.some((x) => x.id === id)) heard.delete(id);
  }

  // (6 Dec 2026) the NET's short sounds: jacking in and out, a new floor, Black ICE breaking; each once, when it is new
  const netHeard = new Set();
  let netFirst = true;
  function netSounds(s) {
    const N = s.netrun;
    const now = Date.now();
    for (const h of (N && N.hits) || []) {
      if (netHeard.has(h.key)) continue;
      netHeard.add(h.key);
      if (netFirst || !s.open || s.blackout || !s.sfx || !s.sfx.on || now - h.t > 2500) continue;
      played.net.push(h.sfx);
      playOnce(`sfx/net_${h.sfx}.ogg`, (s.sfx.volume ?? 0.7) * (h.sfx === 'floor' ? 0.8 : 1));
    }
    netFirst = false;
    if (netHeard.size > 400) netHeard.clear();
  }

  // ---------- where the sound comes out: one speaker for ambience and music, one for effects ----------
  const outs = { music: { c: ctx, want: null, now: '', error: null }, fx: { c: fxCtx, want: null, now: '', error: null } };
  // (audit 25 Dec 2026) gone: it is not in the list of speakers any more (setSinkId with the id it has already says yes at once, so a
  // speaker pulled out was never noticed). And only the newest call counts: a speaker coming back sends several devicechange in
  // a row, and an early one failing late put the sound on the default speaker with nothing said
  async function setDevice(which, id, gone = false) {
    const o = outs[which];
    if (id === o.want) return;
    o.want = id;
    if (!o.c.setSinkId) return;
    const mine = o.n = (o.n || 0) + 1;
    try { if (gone) throw new Error('not connected'); await o.c.setSinkId(id || ''); if (mine !== o.n) return; o.now = id || ''; o.error = null; } catch (e) {
      if (mine !== o.n) return;
      // not connected (the TV is off, the speaker not paired): the system's default until it shows up
      o.error = String((e && e.message) || e);
      try { await o.c.setSinkId(''); } catch {}
      if (mine !== o.n) return;
      o.now = '';
    }
    tellLost();
  }
  // YL5: the GM screen says so while a chosen speaker is not connected (main keeps it in the state)
  let lostSig = '';
  function tellLost() {
    const lost = { music: !!outs.music.error, fx: !!outs.fx.error };
    const sig = JSON.stringify(lost);
    if (sig === lostSig) return;
    lostSig = sig;
    try { window.ts.soundEvent({ kind: 'device', lost }); } catch {}
  }
  let changeN = 0;
  navigator.mediaDevices?.addEventListener?.('devicechange', async () => {
    const n = ++changeN; const there = (await devices()).map((d) => d.id).filter(Boolean);
    if (n !== changeN) return;
    for (const [which, o] of Object.entries(outs)) { const w = o.want; o.want = null; setDevice(which, w || '', !!w && there.length > 0 && !there.includes(w)); }
  });
  async function devices() {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      return all.filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications')
        .map((d, i) => ({ id: d.deviceId, label: d.label || `Speaker ${i + 1}` }));
    } catch { return []; }
  }

  // ---------- state from the main process ----------
  const tracks = new Map(); // key -> Track
  let quietNow = null; let fightNow = null; let worldNow = null; let wallNow = 20000; let netWas = false;
  function apply(s) {
    if (!s) return;
    S = s;
    wake();
    setDevice('music', s.device || '');
    setDevice('fx', s.fxDevice ?? s.device ?? '');
    if (!!s.quiet !== quietNow) {
      quietNow = !!s.quiet;
      ramp(master.gain, quietNow ? 0 : 1, quietNow ? 1.2 : 1.5);
      ramp(fxMaster.gain, quietNow ? 0 : 1, quietNow ? 1.2 : 1.5, fxCtx);
    }
    // the ambience waits underneath: quietly while fight music plays, at the GM's level while Spotify plays
    const fighting = !!(s.open && s.fight);
    const under = fighting ? 0.15 : s.open && s.spotify != null ? s.spotify : 1;
    if (under !== fightNow) { fightNow = under; ramp(music.gain, under, under < 1 ? 2.5 : 3); }
    const N = s.open && s.netrun && s.netrun.on ? s.netrun : null; // (6 Dec 2026) the runner's turn in the NET
    const wv = N ? clamp(N.map) : 1;
    // (7 Dec 2026, Glinn: "more immediate") into the NET and out of it at once; from floor to floor a little slower
    const flip = !!N !== netWas; netWas = !!N; const quick = flip ? 0.25 : 0.9;
    if (wv !== worldNow) { worldNow = wv; ramp(world.gain, wv, quick); }
    const lp = N && N.lp ? Math.min(20000, Math.max(60, Number(N.lp) || 20000)) : 20000;
    if (lp !== wallNow) { wallNow = lp; wall.frequency.cancelScheduledValues(ctx.currentTime); wall.frequency.setTargetAtTime(lp, ctx.currentTime, flip ? 0.06 : 0.3); }
    // the looping sounds that should play now
    const want = new Map();
    if (s.open) {
      if (s.ambience) want.set(`amb:${s.ambience.key}`, { url: s.ambience.url, volume: s.ambience.volume, out: music });
      for (const m of s.mapSounds || []) want.set(`map:${s.mapId}:${m.id}`, { url: m.url, volume: m.volume, muted: m.muted, out: music });
      if (s.fight) want.set(`fight:${s.fight.key}`, { url: s.fight.url, volume: s.fight.volume, out: fightBus, fade: 2.5 });
      if (N) {
        for (const k of ['hum', 'beeps', 'drone', 'techno', 'technodeep', 'whisper']) if (N[k] > 0) want.set(`net:${k}`, { url: `sfx/net_${k}.ogg`, volume: N[k], out: netBus, fade: flip ? 0.3 : 1.2, seamless: true });
        if (N.ice) want.set('net:iceidle', { url: 'sfx/net_iceidle.ogg', volume: 0.55, out: netBus, fade: 0.8, seamless: true });
      }
      if (s.crowd > 0 && s.sfx && s.sfx.on !== false) want.set('crowd', { url: 'sfx/crowd_murmur.ogg', volume: s.crowd, out: music, fade: 2.5, seamless: true }); // (Crowd, 6 Dec 2026: a painted crowd murmurs, with the map's sounds)
      if (s.traffic > 0 && s.sfx && s.sfx.on !== false) want.set('traffic', { url: 'sfx/traffic_hum.ogg', volume: s.traffic, out: music, fade: 2.5, seamless: true }); // (Traffic, 8 Dec 2026: the engines of painted traffic)
    }
    for (const [k, t] of tracks) {
      const w = want.get(k);
      if (!w || w.url !== t.url) { t.stop(k.startsWith('fight:') ? 3 : k.startsWith('net:') ? (flip ? 0.35 : 1.2) : 2); tracks.delete(k); }
    }
    for (const [k, w] of want) {
      const t = tracks.get(k);
      if (t) t.set(w.volume, w.muted);
      else tracks.set(k, new Track(k, w.url, w.out, w));
    }
    spellSounds(s);
    netSounds(s);
  }
  function onEvent(e) {
    if (!e) return;
    if (e.kind === 'sound') playOnce(e.url, e.volume ?? 0.8, { isBoard: true, loop: !!e.loop, key: e.key || null, onPlaying: () => played.board.push(e.name) });
    else if (e.kind === 'stop') stopBoard();
    else if (e.kind === 'stopone') { if (e.key) stopBoard(e.key); } // (I8: one pad's sound)
    else if (e.kind === 'padvol') { for (const it of board) if (it.key === e.key) ramp(it.g.gain, clamp(e.volume), 0.15, fxCtx); } // (YL9: its volume moved while it plays)
    else if (e.kind === 'thunder') setTimeout(() => playOnce('sfx/thunder-roll.wav', e.volume ?? 0.7, { onPlaying: () => { played.thunders++; } }), clamp(e.delay, 0, 5) * 1000);
    else if (e.kind === 'test') { // Test: a chime on one of the two speakers
      const which = e.which === 'fx' ? 'fx' : 'music';
      wake();
      if (which === 'fx') synth.chime(0.7);
      else { if (!musicSynth) musicSynth = Synth.make(ctx, master); musicSynth.chime(0.7); }
      played.tests[which]++;
    } else if (e.kind === 'synth' && Synth.NAMES.includes(e.name)) {
      synth[e.name](...(Array.isArray(e.args) ? e.args : []));
      played.synth[e.name] = (played.synth[e.name] || 0) + 1;
    }
  }
  setInterval(() => { for (const t of looping) t.check(); }, 150);

  // read-only snapshot for the self-test
  function debug() {
    return {
      state: ctx.state, fxState: fxCtx.state, ducking,
      device: outs.music.now, deviceError: outs.music.error, fxDevice: outs.fx.now, fxDeviceError: outs.fx.error,
      testVolume: TEST_VOL, gains: { master: r2(master.gain.value), fx: r2(fxMaster.gain.value), duck: r2(duck.gain.value), music: r2(music.gain.value), fight: r2(fightBus.gain.value), world: r2(world.gain.value), net: r2(netBus.gain.value), lp: wallNow }, net: played.net.slice(), crowd: tracks.has('crowd') ? r2(tracks.get('crowd').volume ?? 0) : 0, traffic: tracks.has('traffic') ? r2(tracks.get('traffic').volume ?? 0) : 0,
      tracks: [...tracks.values()].map((t) => t.info()),
      board: played.board.slice(), boardNow: [...board].map((it) => ({ key: it.key, loop: it.el.loop, vol: r2(it.g.gain.value) })), spells: played.spells.slice(), spellsOk: played.spellsOk.slice(), src: played.src.slice(), asked: played.asked.slice(-40), thunders: played.thunders, synth: { ...played.synth }, ducks: played.ducks, tests: { ...played.tests },
      errors: errors.slice(),
    };
  }

  window.ts.onSoundState(apply);
  window.ts.onSoundEvent(onEvent);
  window.ts.state().then(apply);
  // _test: the looping player on its own, for the self-test
  return { debug, devices, apply, onEvent, _test: { Track, music } };
})();
