// Things laid over the whole TV, above the map:
//   Talk       NPC portraits rising out of an ink band (one band per long side of the table)
//   Handout    a letter or picture shown large
//   Break      a break screen with a calm countdown dial (its label, a line of text, the map blurred, a picture or dark)
//   Initiative the turn order as a thin ribbon along the long edges
//   Title      the session's title when it starts (the campaign's name, "Session 13"), until the first map
// With players on both long sides everything appears twice, the far copy turned 180°.
'use strict';

const TableOverlays = (() => {
  const SVGNS = 'http://www.w3.org/2000/svg';
  const el = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
  const r3 = (v) => Math.round(v * 10) / 10;

  // a small seeded random generator, so both sides get the same brush stroke
  function rnd(seed) {
    let a = seed >>> 0 || 1;
    return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  }

  // A ragged ink band along the bottom edge, w x hgt pixels, with spatter above its top edge.
  // 4.5: more like real ink: a rougher, bleeding edge with a faint grey halo, tongues flung up by the brush,
  // blots that land one after another along the sweep with droplets flying out of them, thin flung streaks,
  // and a wet shine along the edge and on the blots. o.sweep: how long the band takes to sweep in (s).
  function inkBand(w, hgt, seed, o = {}) {
    const R = rnd(seed);
    const sweep = o.sweep ?? 0.5;
    const top = hgt * 0.32;
    const u = Math.max(4, Math.min(hgt * (o.unit ?? 0.06), 60)); // the size of one blot
    // the edge: a slow wave, rounded bulges where the ink pooled, a little bristle roughness; drawn as smooth curves
    const ph1 = R() * 6.3; const ph2 = R() * 6.3; const f1 = 1.5 + R() * 1.5; const f2 = 9 + R() * 6;
    const edge = [];
    const step = 9; const n = Math.ceil((w + 40) / step);
    let jit = 0;
    for (let i = 0; i <= n; i++) {
      const x = i * step - 20; const t = x / w;
      jit = jit * 0.7 + (R() - 0.5) * hgt * 0.014;
      let y = top + Math.sin(t * Math.PI * f1 + ph1) * hgt * 0.045 - Math.abs(Math.sin(t * Math.PI * f2 + ph2)) * hgt * 0.035 + jit;
      if (R() < 0.04) y += R() * hgt * 0.04; // a dry notch
      edge.push([x, y]);
    }
    const curve = (pts, dy = 0) => {
      let p = `M${r3(pts[0][0])} ${r3(pts[0][1] + dy)}`;
      for (let k = 1; k < pts.length - 1; k++) p += ` Q${r3(pts[k][0])} ${r3(pts[k][1] + dy)} ${r3((pts[k][0] + pts[k + 1][0]) / 2)} ${r3((pts[k][1] + pts[k + 1][1]) / 2 + dy)}`;
      const L = pts[pts.length - 1];
      return `${p} L${r3(L[0])} ${r3(L[1] + dy)}`;
    };
    const edgeLine = curve(edge);
    const d = `M-20 ${hgt + 20} L-20 ${r3(edge[0][1])} ${edgeLine.slice(edgeLine.indexOf(' ') + 1).replace(/^[^QL]*/, '')} L${w + 20} ${hgt + 20} Z`;
    const yAt = (x) => { const k = Math.max(0, Math.min(edge.length - 1, Math.round((x + 20) / step))); return edge[k][1]; };
    const delayAt = (x, extra = 0) => ((x / w) * sweep + extra).toFixed(2);
    // fingers of ink splashed up off the edge (wide at the foot, a round tip), often with a drop just past the tip
    let tongues = '';
    const nt = Math.round(w / 85);
    for (let i = 0; i < nt; i++) {
      const x = R() * w; const y0 = yAt(x) + 3;
      const L = hgt * (0.025 + R() * R() * 0.11) + u * 0.3; const lean = (R() - 0.5) * L * 0.7; const bw = u * (0.22 + R() * 0.3); const tw = bw * (0.32 + R() * 0.2);
      const tx = x + lean; const ty = y0 - L;
      tongues += `<path d="M${r3(x - bw * 1.6)} ${r3(y0)} C${r3(x - bw * 0.6)} ${r3(y0)} ${r3(tx - tw)} ${r3(ty + L * 0.45)} ${r3(tx - tw)} ${r3(ty)} A${r3(tw)} ${r3(tw)} 0 0 1 ${r3(tx + tw)} ${r3(ty)} C${r3(tx + tw)} ${r3(ty + L * 0.45)} ${r3(x + bw * 0.6)} ${r3(y0)} ${r3(x + bw * 1.6)} ${r3(y0)} Z"/>`;
      if (R() < 0.6) tongues += `<circle cx="${r3(tx + lean * 0.2)}" cy="${r3(ty - tw - u * (0.12 + R() * 0.35))}" r="${r3(tw * (0.6 + R() * 0.5))}"/>`;
    }
    // blots: an uneven round splash with droplets thrown out of it and a long drop or two
    const blob = (cx, cy, r) => {
      const k = 18 + Math.floor(R() * 8); const pts = [];
      let wob = 0;
      for (let i = 0; i < k; i++) {
        const a = (i / k) * Math.PI * 2;
        wob = wob * 0.5 + (R() - 0.5) * 0.35;
        let rr = r * (0.88 + wob);
        if (R() < 0.18) rr = r * (1.25 + R() * 0.45); // a little splash point on the rim
        pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
      }
      const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      let p = `M${r3(mid(pts[k - 1], pts[0])[0])} ${r3(mid(pts[k - 1], pts[0])[1])}`;
      for (let i = 0; i < k; i++) { const m = mid(pts[i], pts[(i + 1) % k]); p += ` Q${r3(pts[i][0])} ${r3(pts[i][1])} ${r3(m[0])} ${r3(m[1])}`; }
      return `${p} Z`;
    };
    let splats = '';
    const nb = Math.max(4, Math.round(w / (o.every ?? 110)));
    for (let i = 0; i < nb; i++) {
      const x = ((i + 0.15 + R() * 0.7) / nb) * w; const ey = yAt(x);
      const r = u * (0.35 + R() * R() * 1.1);
      const cy = ey - r * (0.2 + R() * 1.6) - (R() < 0.3 ? hgt * R() * 0.25 : 0);
      const del = delayAt(x, 0.05 + R() * 0.06);
      let sats = '';
      const ns = 4 + Math.floor(R() * 8);
      for (let j = 0; j < ns; j++) {
        const a = -Math.PI * (0.05 + R() * 0.9) + (R() < 0.25 ? Math.PI : 0); // mostly upward and sideways
        const dist = r * (1.25 + R() * R() * 2.6); const sr = r * (0.06 + R() * R() * 0.3);
        const sx = x + Math.cos(a) * dist; const sy = cy + Math.sin(a) * dist;
        const fx = -Math.cos(a) * dist * 0.85; const fy = -Math.sin(a) * dist * 0.85;
        if (R() < 0.3) { // a long drop, stretched the way it flew (an ellipse drawn as two arcs: CSS transforms would undo a rotate())
          const len = sr * (2.2 + R() * 2.5); const deg = (a * 180) / Math.PI; const ca = Math.cos(a) * len; const sa = Math.sin(a) * len;
          const e = `${r3(len)} ${r3(sr * 0.75)} ${r3(deg)} 0 1`;
          sats += `<path class="sat" d="M${r3(sx - ca)} ${r3(sy - sa)} A${e} ${r3(sx + ca)} ${r3(sy + sa)} A${e} ${r3(sx - ca)} ${r3(sy - sa)} Z" style="--fx:${r3(fx)}px;--fy:${r3(fy)}px;animation-delay:${del}s"/>`;
        } else sats += `<circle class="sat" cx="${r3(sx)}" cy="${r3(sy)}" r="${r3(sr)}" style="--fx:${r3(fx)}px;--fy:${r3(fy)}px;animation-delay:${del}s"/>`;
      }
      splats += `<g class="splat-g"><circle class="halo" cx="${r3(x)}" cy="${r3(cy)}" r="${r3(r * 1.25)}" style="animation-delay:${del}s"/><path class="splat" d="${blob(x, cy, r)}" style="animation-delay:${del}s"/>${sats}`
        + `<ellipse class="gloss" cx="${r3(x - r * 0.3)}" cy="${r3(cy - r * 0.32)}" rx="${r3(r * 0.32)}" ry="${r3(r * 0.16)}" transform="rotate(-30 ${r3(x - r * 0.3)} ${r3(cy - r * 0.32)})" style="animation-delay:${del}s"/></g>`;
    }
    // thin streaks flung up and away from the edge, ending in a drop
    let flung = '';
    const nf = Math.round(w / 140);
    for (let i = 0; i < nf; i++) {
      const x = R() * w; const y0 = yAt(x) - 2;
      const a = -Math.PI / 2 + (R() - 0.5) * 1.6; const L = hgt * (0.15 + R() * 0.35);
      const x1 = x + Math.cos(a) * L; const y1 = y0 + Math.sin(a) * L; const wd = 0.6 + R() * u * 0.08;
      const cx = x + Math.cos(a) * L * 0.5 + (R() - 0.5) * L * 0.25; const cy2 = y0 + Math.sin(a) * L * 0.5;
      const del = delayAt(x, 0.08 + R() * 0.1);
      flung += `<path class="fling" pathLength="1" d="M${r3(x)} ${r3(y0)} Q${r3(cx)} ${r3(cy2)} ${r3(x1)} ${r3(y1)}" stroke-width="${r3(wd)}" style="animation-delay:${del}s"/>`
        + `<circle class="fling-dot" cx="${r3(x1)}" cy="${r3(y1)}" r="${r3(wd * (1.3 + R()))}" style="animation-delay:${del}s"/>`;
    }
    // dry-brush streaks inside the band
    let streaks = '';
    for (let i = 0; i < 30; i++) {
      const sy = top + hgt * 0.1 + R() * hgt * 0.55;
      const sx = R() * w; const len = 60 + R() * 260;
      streaks += `<path d="M${r3(sx)} ${r3(sy)} l${r3(len)} ${r3((R() - 0.5) * 6)}" stroke="rgba(255,255,255,${(0.02 + R() * 0.035).toFixed(3)})" stroke-width="${r3(1 + R() * 3)}" />`;
    }
    // the wet shine just inside the edge, in pieces
    let sheen = '';
    for (let k = 1; k < edge.length - 5;) {
      const len = 4 + Math.floor(R() * 12);
      if (R() < 0.55) sheen += `<path d="${curve(edge.slice(k, k + len), 3 + hgt * 0.01)}" stroke-width="${r3(1 + R() * 1.6)}"/>`;
      k += len + Math.floor(R() * 8);
    }
    // spatter: drops thrown up by the brush; they fall back into the band
    let drops = '';
    const nd = Math.round(w / 45);
    for (let i = 0; i < nd; i++) {
      const dx = R() * w; const rr = 1.2 + R() * R() * u * 0.22;
      const dy = top - hgt * (0.12 + R() * 0.6);
      drops += `<circle class="drop" cx="${r3(dx)}" cy="${r3(dy)}" r="${r3(rr)}" style="animation-delay:${delayAt(dx, R() * 0.12)}s;--fall:${r3(top - dy + hgt * 0.15)}px" />`;
    }
    return `<svg xmlns="${SVGNS}" width="${w}" height="${hgt}" viewBox="0 0 ${w} ${hgt}" class="ink-svg">`
      + `<g class="ink-halo"><path d="${edgeLine}" stroke-width="${r3(u * 1.1)}"/><path d="${edgeLine}" stroke-width="${r3(u * 0.7)}"/><path d="${edgeLine}" stroke-width="${r3(u * 0.35)}"/></g>`
      + `<path d="${d}" class="ink" /><g class="ink-tongues">${tongues}</g>${streaks}<g class="ink-sheen">${sheen}</g>`
      + `<g class="ink-flung">${flung}</g><g class="splats">${splats}</g><g class="drops">${drops}</g></svg>`;
  }

  function mount(root) {
    const stage = document.getElementById('table-stage');
    const talkEl = el('div', 'tv-talk');
    // Beta 3.19: three layers for both sides: what stands behind, the portraits, the bands. A tall portrait reaches into
    // the other side's band; the bands now lie over both sides' portraits alike (the near side's used to stand over
    // the far band while the far side's went under the near band)
    const layer = (s, kind, child) => { const l = el('div', `talk-layer ${kind} ${s}`); l.append(child); return l; };
    const sides = ['near', 'far'].map((s) => {
      const side = el('div', `talk-side ${s}`);
      const back = el('div', 'talk-back'); // Prototype 27: what stands behind the portraits (the forest's tall trees)
      side.append(back);
      // Second Builder (second-conversation-stage): the band is drawn twice, cut apart: under the portraits everywhere
      // except where this side's portraits stand, and in front of them just there (their feet rise out of it). So a
      // tall portrait reaches over the far side's band, away from the players who look at it (Glinn, 21 Nov 2026).
      // name: the speaker's name on the band, for every look (Conversation → ⚙ → Show the name)
      const front = el('div', 'talk-ink talk-ink-front'); const name = el('div', 'talk-speaker'); const fr = el('div', 'talk-front');
      fr.append(front, name);
      return { s, side, back, cast: el('div', 'talk-cast'), ink: el('div', 'talk-ink'), front, name, fr, nodes: new Map() };
    });
    const spanEl = el('div', 'talk-span'); // (Glinn, 30 Nov 2026) what runs across the whole screen, under both sides (Deep dungeon: its chains)
    talkEl.append(spanEl, ...sides.map((x) => x.side), ...sides.map((x) => layer(x.s, 'castl', x.cast)), ...sides.map((x) => layer(x.s, 'inkl', x.ink)), ...sides.map((x) => layer(x.s, 'inkf', x.fr)));
    const handoutEl = el('div', 'tv-handout');
    const hItems = new Map(); // Prototype 26: several handouts at once; path → { el, faces: [{ f, img }], one, data }
    const breakEl = el('div', 'tv-break');
    const dial = Countdown.makeDial('break');
    const brkPic = el('div', 'brk-pic');
    const brkNotes = ['near', 'far'].map((x) => el('div', `brk-note ${x}`));
    breakEl.append(brkPic, el('div', 'brk-veil'), dial.el, ...brkNotes);
    // the session's title
    const titleEl = el('div', 'tv-title');
    const ttlBg = el('div', 'ttl-bg');
    const ttlFaces = ['near', 'far'].map((x) => {
      const f = el('div', `ttl-face ${x}`);
      const name = el('h1', 'ttl-name'); const rule = el('div', 'ttl-rule'); const sub = el('div', 'ttl-sub');
      f.append(name, rule, sub);
      titleEl.append(f);
      return { f, name, sub };
    });
    titleEl.prepend(ttlBg, el('div', 'ttl-veil'));
    // Prototype 1: the players' QR code, one for each long side
    const joinEl = el('div', 'tv-join');
    const jFaces = ['near', 'far'].map((s) => { const f = el('div', `jn-face ${s}`); const card = el('div', 'jn-card'); const qr = el('div', 'jn-qr'); const t = el('div', 'jn-text'); card.append(qr, t); f.append(card); joinEl.append(f); return { f, qr, t }; });
    let joinSig = '';
    function setJoin(j) {
      joinEl.classList.toggle('on', !!j);
      if (!j) { joinSig = ''; return; }
      const sig = `${j.url}|${j.svg.length}|${j.msg || ''}|${JSON.stringify(j.party || [])}`;
      if (sig === joinSig) return;
      joinSig = sig;
      // (F1: no address on the card: the GM has it in Player phones; the GM's message, e.g. the Wi-Fi, line by line)
      const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
      const lines = String(j.msg || '').split('\n').filter(Boolean);
      const msg = lines.length ? `<div class="jn-msg">${lines.map((l) => `<i>${esc(l)}</i>`).join('')}</div>` : '';
      // (audit YM7) the party's faces under it, lit once a phone holds that character
      const P = Array.isArray(j.party) ? j.party : [];
      const party = P.length ? `<div class="jn-party">${P.map((p) => `<i class="jn-pc${p.held ? ' held' : ''}" data-name="${esc(p.name)}" style="${p.color ? `--pcc:${esc(p.color)}` : ''}">${p.face ? `<img src="${esc(p.face)}" alt="">` : `<span>${esc((p.name.trim()[0] || '?').toUpperCase())}</span>`}</i>`).join('')}</div>` : '';
      for (const f of jFaces) { f.qr.innerHTML = j.svg; f.t.innerHTML = `<b>Scan to join</b>${party}${msg}`; } // (audit YO21: "Scan to join" only)
    }
    const calibEl = el('div', 'tv-calib'); // Prototype 2
    const initEl = el('div', 'tv-init');
    const ribs = ['near', 'far'].map((s) => { const r = el('div', `init-side ${s}`); const bar = el('div', 'init-rib'); r.append(bar); initEl.append(r); return bar; });
    // a sample of the TV's text and panels while the GM changes their size
    const sampleEl = el('div', 'tv-sample');
    const sDial = Countdown.makeDial('sample');
    sDial.update(0.62, '1:30', 'Sample', '#eadcbc');
    const sRibs = ['near', 'far'].map((s) => {
      const r = el('div', `init-side ${s}`); const bar = el('div', 'init-rib');
      bar.innerHTML = '<span class="rib-round">Round 2</span><span class="rib-name cur">Goblin ×3</span><span class="rib-name">Mira</span><span class="rib-name">Thorin</span>';
      r.append(bar); sampleEl.append(r); return bar;
    });
    const sRounds = ['near', 'far'].map((s) => { const b = el('div', `sample-round ${s}`); b.innerHTML = '<span>Round</span><b>2</b>'; sampleEl.append(b); return b; });
    sampleEl.append(sDial.el);
    // Beta 3.16: handouts lie under everything else here (the portraits of both sides, their band, the turn order):
    // first in the list, and a layer of their own (.tv-handout in styles.css), so that none of them climbs over a portrait
    root.append(handoutEl, talkEl, breakEl, joinEl, calibEl, initEl, titleEl, sampleEl);

    let talk = null; let talkId = null; let inkKey = '';
    let handout = null; let brk = null; let brkTimer = 0; let brkChimed = null; let brkPicUrl = null;
    let title = null; let titleOut = 0; let titleWait = null;
    let geom = { W: innerWidth, H: innerHeight, tin: 50 };
    let seats = 'both';
    const stats = { talkIn: 0, inkDrawn: 0, fxSet: 0 };

    // ---------- talk ----------
    // 4.5: Options → Try: the band of a look, on its own for a moment (not while someone really talks)
    let trying = 0;
    function tryTalk(look, size) {
      if (talk && !trying) return;
      clearTimeout(trying);
      setTalk({ id: `try-${look}`, look, size: size || 0.34, cast: [], blur: 0 });
      trying = setTimeout(() => { trying = 0; if (talk && String(talk.id).startsWith('try-')) setTalk(null); }, 2600);
    }
    function setTalk(t) {
      if (!t) {
        if (talk) {
          talk = null;
          for (const s of sides) { for (const [path, n] of s.nodes) { leave(n); s.nodes.delete(path); } s.spanAt = null; s.sweep = null; clearTimeout(s.sweepT); }
          talkEl.classList.add('leaving');
          setTimeout(() => { if (!talk) { talkEl.classList.remove('on', 'leaving'); for (const s of sides) { s.ink.innerHTML = ''; s.front.innerHTML = ''; s.name.textContent = ''; s.back.innerHTML = ''; } inkKey = ''; } }, 1350); // (bug hunt TV5, 30 Nov 2026: the band's fade takes 1.3 s; it popped away at about a fifth)
        }
        return;
      }
      if (t.id !== talkId) { talkId = t.id; inkKey = ''; }
      talk = t;
      talkEl.classList.remove('leaving');
      talkEl.classList.add('on');
      // 4.4: the look (ink, smoke, parchment, embers): its band and how the portraits come and go
      const LOOKS = ['ink', 'smoke', 'parchment', 'embers', 'stone', 'meadow', 'city', 'winter', 'sand', 'dungeon', 'necro', 'forest', 'neon', 'glitch', 'data', 'lockdown', 'crime', 'corp']; // (Prototype 9: stone, meadow, city; 10: winter, sand; 27: dungeon, necro, forest; 5 Dec 2026: Cyberpunk)
      const look = LOOKS.includes(t.look) ? t.look : 'ink';
      for (const k of LOOKS) talkEl.classList.toggle(`look-${k}`, k === look);
      talkEl.style.setProperty('--talk-h', `${Math.round(t.size * geom.H)}px`);
      drawInk();
      for (const s of sides) {
        const want = new Set(t.cast.map((c) => c.path));
        for (const [path, n] of s.nodes) if (!want.has(path)) { leave(n); s.nodes.delete(path); }
        t.cast.forEach((c) => {
          let n = s.nodes.get(c.path);
          if (!n) {
            n = { wrap: el('div', 'talk-npc'), img: el('img'), c, fxKey: null };
            n.img.alt = '';
            n.img.addEventListener('load', () => layout(), { once: true });
            n.wrap.append(n.img);
            s.cast.append(n.wrap);
            s.nodes.set(c.path, n);
            stats.talkIn++;
          }
          n.c = c;
          n.wrap.dataset.src = c.url;
          n.wrap.classList.toggle('opaque', !c.alpha);
          n.img.style.transform = c.mirror ? 'scaleX(-1)' : '';
          if (n.veil) n.veil.style.transform = n.img.style.transform;
          setLooks(n, c);
        });
      }
      layout();
    }
    // Second Builder: Bloodied, Shaded, Hidden (portrait-fx.js) are drawn into the picture the <img> shows. A portrait
    // with a look waits for its picture before it shows anything (a hidden one must never flash in uncovered). When the
    // looks change while it stands there, the old picture lies over the new one for a moment and fades: slowly (1.5 s)
    // when Hidden goes off, so the figure comes out of the dark
    function setLooks(n, c) {
      const key = PortraitFx.keyOf(c.url, c.fx, !c.alpha);
      if (key === n.fxKey) return;
      const was = n.fxKey; const wasHidden = !!(n.fxOn && n.fxOn.hidden);
      n.fxKey = key; n.fxOn = PortraitFx.norm(c.fx);
      const mine = ++fxTurn;
      n.turn = mine;
      Promise.resolve(PortraitFx.url(c.url, c.fx, { opaque: !c.alpha, seed: c.path })).catch(() => c.url).then((src) => {
        if (n.turn !== mine || !n.wrap.isConnected) return;
        if (was && n.img.complete && n.img.naturalWidth) veil(n, wasHidden && !n.fxOn.hidden ? 1500 : 450);
        n.img.src = src;
        stats.fxSet++;
      });
    }
    let fxTurn = 0;
    function veil(n, ms) {
      if (n.veil) n.veil.remove();
      const v = el('canvas', 'talk-veil');
      v.width = n.img.naturalWidth; v.height = n.img.naturalHeight;
      v.getContext('2d').drawImage(n.img, 0, 0);
      v.style.transform = n.img.style.transform;
      v.style.transition = `opacity ${ms}ms ease`;
      n.wrap.append(v); n.veil = v;
      const go = () => requestAnimationFrame(() => requestAnimationFrame(() => { v.style.opacity = '0'; }));
      if (n.img.complete) go(); n.img.addEventListener('load', go, { once: true });
      setTimeout(() => { v.remove(); if (n.veil === v) n.veil = null; }, ms + 120);
    }
    function leave(n) {
      n.wrap.classList.add('out');
      setTimeout(() => n.wrap.remove(), 1000); // (TV5: the longest leave, Necrotic's, takes a second)
    }
    // the newest stands in front at the anchor; earlier ones step back beside it (Second Builder,
    // second-conversation-stage: worked out by talk-layout.js, which the small TV in the Conversation window uses too)
    function layout() {
      if (!talk) return;
      for (const s of sides) {
        const list = talk.cast.map((c) => s.nodes.get(c.path)).filter(Boolean);
        const L = TalkLayout.compute({ W: geom.W, H: geom.H, size: talk.size, pos: talk.pos, anchor: talk.anchor,
          items: list.map((n) => ({ aspect: n.img.naturalWidth ? n.img.naturalWidth / n.img.naturalHeight : 0, scale: (n.c && n.c.scale) || 1, offset: (n.c && n.c.offset) || null })) });
        const pos = L.items.map((b) => b.left); const widths = L.items.map((b) => b.width);
        list.forEach((n, i) => {
          const b = L.items[i];
          Object.assign(n.wrap.style, { left: `${Math.round(b.left)}px`, width: `${Math.round(b.width)}px`, height: `${b.height}px`, zIndex: String(10 + i), translate: b.dx || b.dy ? `${Math.round(b.dx)}px ${Math.round(b.dy)}px` : '' });
          n.wrap.classList.toggle('back', !b.front);
        });
        cutBand(s, list.map((n) => n.c.path), L.items);
        // the speaker's name on the band (YK17: on the parchment too, in dark ink on the paper)
        const f = list[list.length - 1];
        // (YK1: a speaker brought in Hidden keeps their name to themselves until Hidden is off)
        const veiled = !!(f && f.c && PortraitFx.norm(f.c.fx).hidden);
        const nm = talk.names && f && f.c && f.c.name && !veiled ? String(f.c.name).replace(/[_-]+/g, ' ') : '';
        if (s.name.textContent !== nm) s.name.textContent = nm;
        s.name.hidden = !nm;
        s.name.classList.toggle('parch', talk.look === 'parchment');
        if (f && nm) { const b = L.items[list.length - 1]; s.name.style.left = `${Math.round(b.left + b.dx + b.width / 2)}px`; s.name.style.bottom = `${Math.round((parseFloat(s.ink.style.height) || geom.H * 0.14) * 0.42)}px`; }
      }
    }
    // Second Builder (second-conversation-stage): the band under the portraits everywhere but where this side's portraits
    // stand, and its copy in front of them just there; each part of the band is drawn once
    // (review 14 Dec 2026, point 1) a portrait glides to a new place or size (0.45 s) and sinks away when it leaves
    // (up to 1 s), while the cut would jump at once: the front copy also covers, for that long, all the way from where
    // it stood to where it goes (Glinn saw a portrait moved sideways cut through the band). The spans are the pixels
    // the portraits are drawn at (left, nudge and width rounded as their style is)
    function cutBand(s, paths, items) {
      const now = performance.now();
      const at = new Map(paths.map((p, i) => { const b = items[i]; const a = Math.round(b.left) + Math.round(b.dx); return [p, [a, a + Math.round(b.width)]]; }));
      const sweep = s.sweep || (s.sweep = new Map());
      for (const [p, v] of sweep) if (v.until <= now) sweep.delete(p);
      for (const [p, old] of s.spanAt || []) {
        const sp = at.get(p);
        if (sp && sp[0] === old[0] && sp[1] === old[1]) continue;
        const from = sweep.has(p) ? sweep.get(p).span : old;
        sweep.set(p, sp ? { span: [Math.min(from[0], sp[0]), Math.max(from[1], sp[1])], until: now + 520 } : { span: from, until: now + 1050 });
      }
      s.spanAt = at;
      const spans = [...at.values(), ...[...sweep.values()].map((v) => v.span)];
      clearTimeout(s.sweepT);
      if (sweep.size) s.sweepT = setTimeout(layout, Math.max(16, Math.min(...[...sweep.values()].map((v) => v.until)) - now + 5));
      const c = TalkLayout.clips(spans, geom.W); // (second-conversation-rework: worked out in talk-layout.js, the small TV cuts its bands the same way)
      s.front.style.clipPath = c.front;
      s.ink.style.clipPath = c.base;
    }
    function drawInk() {
      const look = talk && ['smoke', 'parchment', 'embers', 'stone', 'meadow', 'city', 'winter', 'sand', 'dungeon', 'necro', 'forest', 'neon', 'glitch', 'data', 'lockdown', 'crime', 'corp'].includes(talk.look) ? talk.look : 'ink';
      const hgt = Math.round(geom.H * (TalkLayout.BAND_H[look] || 0.2)); // (YK18: one table with the small TV)
      const key = `${talkId}|${geom.W}x${hgt}|${look}|${document.body.dataset.vTalk || ''}`; // (Prototype 9: Autumn's leaves differ)
      if (key === inkKey) return;
      inkKey = key;
      const seed = [...String(talkId)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
      const svg = look === 'ink' ? inkBand(geom.W, hgt, seed, { sweep: 0.45, unit: 0.1, every: 95 }) : Looks.talkBand(look, geom.W, hgt, seed);
      for (const s of sides) {
        s.ink.innerHTML = svg;
        s.front.innerHTML = svg; s.front.style.height = `${hgt}px`; s.front.classList.remove('in'); void s.front.offsetWidth; s.front.classList.add('in'); // (Second Builder: the copy in front of the feet)
        s.back.innerHTML = Looks.talkBack(look, geom.W, Math.round((talk ? talk.size : 0.4) * geom.H * 1.45), seed) || '';
        s.back.classList.remove('in'); void s.back.offsetWidth; s.back.classList.add('in');
        s.ink.style.height = `${hgt}px`;
        s.ink.classList.remove('in'); void s.ink.offsetWidth; s.ink.classList.add('in');
      }
      spanEl.innerHTML = (Looks.talkSpan && Looks.talkSpan(look, geom.W, geom.H, seed)) || '';
      spanEl.classList.remove('in'); void spanEl.offsetWidth; spanEl.classList.add('in');
      stats.inkDrawn++;
    }

    // ---------- handouts ----------
    // Beta 3.6: up to ten at once, each one copy lying as its layout says: x, y (its middle, from the TV's top left),
    // size (its longer side as a part of the TV's short side) and rot (any angle). The last in the list lies on top.
    // A handout burns in out of glowing embers and burns away from its edges inward, in the table style's colour
    // (burnHandout). While the GM drags one in the Handout table, its place comes as a small message (moveHandout).
    // (6 Dec 2026) a text handout (hd.text) comes with a key instead of its path (its file's name stays on the GM's
    // screen) and is drawn by MdHandout in its look; it fades in and out (the fire burns pictures)
    const hoId = (hd) => hd.key || hd.path;
    let hoSnapUntil = 0; // (YK29: while the GM drags or the window is resized, no glide)
    function setHandouts(list) {
      list = list || [];
      const keep = new Set(list.map(hoId));
      for (const [p, it] of hItems) if (!keep.has(p) && !it.leaving) burnAway(it);
      list.forEach((hd, i) => {
        let it = hItems.get(hoId(hd));
        if (it && it.leaving) { dropHandout(it); it = null; } // (shown again while it still burnt away)
        if (!it && hd.text && typeof MdHandout === 'object') {
          const box = el('div', 'ho-item ho-text');
          const f = el('div', 'ho-one');
          const md = MdHandout.make(hd);
          f.append(md.el); box.append(f);
          it = { path: hoId(hd), el: box, f, img: null, md, faces: [{ f, img: null }], data: hd, shown: false };
          hItems.set(it.path, it);
          handoutEl.append(box);
          const born = it;
          f.style.opacity = '0';
          md.onLayout = () => { if (hItems.get(born.path) !== born) return; placeOne(born); if (!born.shown && !born.leaving) { born.shown = true; f.style.opacity = ''; fadeHandout(born, true); } };
        }
        if (it && it.md) it.md.set(hd);
        if (!it) {
          const box = el('div', 'ho-item');
          const f = el('div', 'ho-one'); const img = el('img'); img.alt = ''; img.draggable = false;
          img.style.visibility = 'hidden'; // (unseen until its fire shows it: it is loaded, then decoded, then it burns in)
          f.append(img); box.append(f);
          it = { path: hd.path, el: box, f, img, faces: [{ f, img }], data: hd, shown: false };
          hItems.set(hd.path, it);
          handoutEl.append(box);
          const born = it;
          // (29 Nov 2026: decoded first. The fire draws the picture on the graphics card; one not decoded yet was
          // decoded in the fire's first frame, which then came late)
          img.onload = () => { const go = () => { if (hItems.get(born.path) !== born) return; placeOne(born); if (!born.shown && !born.leaving) { born.shown = true; burnHandout(born, true); } }; if (img.decode) img.decode().then(go, go); else go(); };
          img.src = hd.url;
        }
        it.data = hd;
        it.el.style.zIndex = String(i + 1);
      });
      handout = list.length ? list[list.length - 1] : null;
      handoutEl.classList.toggle('on', hItems.size > 0);
      placeHandouts();
    }
    function dropHandout(it) {
      if (it.stop) it.stop();
      it.el.remove();
      if (hItems.get(it.path) === it) hItems.delete(it.path);
      handoutEl.classList.toggle('on', hItems.size > 0);
    }
    function burnAway(it) {
      it.leaving = true;
      if (it.md) { if (!it.shown) dropHandout(it); else fadeHandout(it, false, () => dropHandout(it)); return; } // (a text fades)
      if (!it.shown || !it.img.naturalWidth) { dropHandout(it); return; } // (never seen: nothing to burn)
      burnHandout(it, false, () => dropHandout(it));
    }
    function placeOne(it) {
      const d = it.data;
      if (!d) return;
      const W = handoutEl.clientWidth || window.innerWidth; const H = handoutEl.clientHeight || window.innerHeight;
      const L = (d.size || 0.7) * Math.min(W, H);
      const a = it.md ? it.md.w0 / it.md.h0 : it.img.naturalWidth && it.img.naturalHeight ? it.img.naturalWidth / it.img.naturalHeight : 1;
      const w = a >= 1 ? L : L * a; const h = a >= 1 ? L / a : L;
      it.w = w; it.h = h;
      it.f.classList.toggle('glide', !!it.shown && !it.leaving && Date.now() > hoSnapUntil); // (YK29: turned, sized or spread it glides, as portraits do; dragged it follows at once)
      if (it.md) it.md.fit(w, h); else { it.img.style.width = `${w}px`; it.img.style.height = `${h}px`; }
      it.f.style.left = `${(d.x ?? 0.5) * 100}%`; it.f.style.top = `${(d.y ?? 0.5) * 100}%`;
      it.f.style.transform = `translate(-50%, -50%) rotate(${d.rot || 0}deg)`;
      if (it.fit) it.fit();
    }
    function placeHandouts() { for (const it of hItems.values()) placeOne(it); }
    function moveHandout(e) {
      const it = hItems.get(e.path);
      if (!it || it.leaving || !e.lay) return;
      hoSnapUntil = Date.now() + 400;
      it.data = { ...it.data, ...e.lay };
      placeOne(it);
    }
    window.addEventListener('resize', () => { hoSnapUntil = Date.now() + 400; placeHandouts(); });

    // the fire's colours for each table style: [the hot front, the glow behind it]
    const BURN = {
      ink: ['#f2f2ff', '#8d8da6'], blood: ['#ffb0a0', '#d0202a'], smoke: ['#ffffff', '#b9bcc4'], arcane: ['#ecd8ff', '#9a5cf0'],
      parchment: ['#fff0c8', '#e8a84a'], old: ['#f6dca0', '#b98236'], embers: ['#ffe696', '#ff7a1e'], witchfire: ['#dff2ff', '#46a8ff'],
      stone: ['#fff1d8', '#c9a878'], ice: ['#f2fcff', '#7fd4ff'], meadow: ['#f0ffc0', '#9fd84a'], autumn: ['#ffe0a0', '#f0822a'],
      city: ['#fff0b0', '#e0a830'], slums: ['#ffd9a8', '#b8763a'], winter: ['#ffffff', '#bfe0ff'], christmas: ['#fff2c0', '#ff5a3c'],
      sand: ['#fff2c0', '#f0b850'], ash: ['#ffd9b0', '#ff5a22'], dungeon: ['#ffe2b0', '#ff9c40'], necro: ['#e2ffd8', '#58f06a'],
      bloodcrypt: ['#ffc0b0', '#ff3030'], forest: ['#e8ffc0', '#7fd04a'], jungle: ['#d8ffd0', '#2fe86a'],
      // (audit YK15) the six Cyberpunk styles in their own colours (were grey sparks)
      neon: ['#ffe3f8', '#ff3fc8'], glitch: ['#e6ffff', '#00e8ff'], data: ['#eafffb', '#39f0ff'], lockdown: ['#fff6c8', '#f0c000'], crime: ['#fff0b8', '#f2b800'], corp: ['#f6d98a', '#c9a24a'],
    };
    const rgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
    let burnStyle = 'ink';
    // Beta 3.7: the burn is drawn by the graphics card (WebGL), at the handout's full sharpness and without a stutter
    // (before, a small burn map was worked out in JavaScript every frame and the picture was drawn at reduced size).
    // A handout burning in forms from its middle out of glowing embers; burning away, the fire eats it from its edges
    // inward. For every spot a burn time T: the distance from the edge plus noise, so the front is ragged; uP runs
    // over T. Ahead of the front the paper chars, the front glows in the table style's colours, embers glint behind it.
    const BURN_MS = 1300; // (the paper is gone after about a second; the last embers fade in the rest)
    const BURN_VS = `#version 300 es
in vec2 aPos; uniform vec2 uSize; out vec2 vPx;
void main() { vPx = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5) * uSize; gl_Position = vec4(aPos, 0.0, 1.0); }`;
    const BURN_FS = `#version 300 es
precision highp float;
in vec2 vPx; out vec4 o;
uniform sampler2D uTex; uniform vec2 uSize; uniform float uPad; uniform float uP; uniform float uTime; uniform float uSeed;
uniform vec3 uHot; uniform vec3 uGlow;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21) + uSeed); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y); }
float fbm(vec2 p) { return vnoise(p) * 0.5 + vnoise(p * 2.1 + 7.3) * 0.3 + vnoise(p * 4.3 + 1.7) * 0.2; }
void main() {
  vec2 pic = uSize - 2.0 * uPad;        // the picture, in pixels
  vec2 m = vPx - uPad;                  // from its top left
  vec2 q = m / pic;
  float S = min(pic.x, pic.y);
  float edge = min(min(m.x, pic.x - m.x), min(m.y, pic.y - m.y)) / (S * 0.5); // 0 at the edge, 1 in the middle, below 0 outside
  float T = clamp(edge, -0.3, 1.0) * 0.7 + fbm(m / S * 5.0) * 0.42 - 0.08;
  float e = uP - T;                     // how long ago the fire came by here (below 0: not yet)
  bool inside = q.x >= 0.0 && q.x <= 1.0 && q.y >= 0.0 && q.y <= 1.0;
  vec4 tex = inside ? texture(uTex, q) : vec4(0.0);
  float aa = max(fwidth(e) * 1.2, 0.0012);
  float paper = 1.0 - smoothstep(-aa, aa, e);
  float charred = smoothstep(-0.1, 0.0, e);
  vec3 rgb = tex.rgb * mix(1.0, 0.05, charred * charred) * paper;
  float a = tex.a * paper;
  // the fire shows where there is (or was) paper, with a little halo round the picture
  float there = texture(uTex, clamp(q, 0.0, 1.0)).a * exp(-max(0.0, -edge) * S * 0.5 / (0.012 * S));
  float heat = e < 0.0 ? exp(e / 0.018) * 0.85 : (e < 0.045 ? 1.0 : pow(1.0 - clamp((e - 0.045) / 0.17, 0.0, 1.0), 2.0));
  vec3 fire = mix(uGlow, uHot, clamp(heat * 1.5 - 0.5, 0.0, 1.0)) * heat;
  // embers left behind: small glints that flicker and die
  vec2 g = m / (S * 0.011);
  float h1 = hash(floor(g));
  float life = 1.0 - clamp(e / 0.4, 0.0, 1.0);
  float ember = step(0.9, h1) * step(0.0, e) * life * life * smoothstep(0.45, 0.08, length(fract(g) - 0.5)) * (0.65 + 0.35 * sin(uTime * 28.0 + h1 * 40.0));
  fire += uHot * ember;
  float fa = clamp(max(heat, ember), 0.0, 1.0) * there;
  o = vec4(rgb + fire * there, a + (1.0 - a) * fa * 0.9);
}`;
    // A burn canvas with its compiled fire. Compiling the fire takes a moment (on a slow PC a noticeable one), so the
    // canvases are kept and used again, and the first ones are made ahead of time, right after the TV has started:
    // a handout then starts to burn at once.
    const burnPool = []; let burnMs = 0;
    function burnMake() {
      const t0 = performance.now();
      const cv = el('canvas', 'ho-burn');
      cv.width = 16; cv.height = 16;
      const gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
      if (!gl) return null;
      const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x) || 'shader'); return x; };
      const pr = gl.createProgram();
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, BURN_VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, BURN_FS));
      gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr) || 'link');
      gl.useProgram(pr);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(pr, 'aPos');
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      const u = {}; for (const n of ['uTex', 'uSize', 'uPad', 'uP', 'uTime', 'uSeed', 'uHot', 'uGlow']) u[n] = gl.getUniformLocation(pr, n);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform1i(u.uTex, 0);
      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 0);
      // one small frame now: the graphics driver finishes its part of the compiling here, not in the first frame of a burn
      gl.viewport(0, 0, 16, 16);
      gl.uniform2f(u.uSize, 16, 16); gl.uniform1f(u.uPad, 1); gl.uniform1f(u.uP, 0.5);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.finish();
      burnMs = Math.round(performance.now() - t0);
      return { cv, gl, u };
    }
    function burnTake() {
      while (burnPool.length) { const G = burnPool.pop(); if (!G.gl.isContextLost()) return G; }
      return burnMake();
    }
    function burnGive(G) {
      G.cv.remove();
      // Q2 (open point): back in the pool without the handout's picture (up to 4096 x 4096 on the graphics card each),
      // and at most three kept (ten before)
      if (burnPool.length < 3 && !G.gl.isContextLost()) {
        const gl = G.gl; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        G.cv.width = 16; G.cv.height = 16; burnPool.push(G); return;
      }
      const lose = G.gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
    }
    let burnOn = true; // (the self-test switches the fire off where it only wants to see handouts come and go)
    function burnWarm(n) {
      if (burnFailed || !burnOn) return;
      try { while (burnPool.length < n) { const G = burnMake(); if (!G) { burnFailed = true; return; } burnPool.push(G); } } catch (err) { burnFailed = true; console.warn(`handout burn: ${err && err.message ? err.message : err}`); }
    }
    setTimeout(() => burnWarm(2), 1500);
    let burnFailed = false; // (once it failed on this PC, don't try every time)
    // without WebGL (or if it fails): the handout simply fades
    function fadeHandout(it, into, done) {
      const a = it.f.animate([{ opacity: into ? 0 : 1 }, { opacity: into ? 1 : 0 }], { duration: it.md ? 600 : 350, easing: 'ease', fill: 'forwards' });
      if (it.img) it.img.style.visibility = '';
      it.stop = () => { a.cancel(); it.stop = null; };
      a.onfinish = () => { it.stop = null; if (into) a.cancel(); if (done) done(); };
    }
    function burnHandout(it, into, done) {
      if (it.stop) it.stop();
      if (burnFailed || !burnOn) { fadeHandout(it, into, done); return; }
      const [hot, glow] = (BURN[burnStyle] || BURN.ink).map((c) => rgb(c).map((v) => v / 255));
      let G = null; let cv = null; let raf = 0; let over = false; let cw = 0; let ch = 0; let padPx = 0;
      const size = () => { // (its size may change while it burns: dragged in the Handout table, or the window resized)
        const w = Math.max(8, it.w || 8); const h = Math.max(8, it.h || 8); const pad = Math.round(Math.max(w, h) * 0.05);
        const k = Math.min(window.devicePixelRatio || 1, 4096 / (Math.max(w, h) + pad * 2), Math.sqrt(9e6 / ((w + pad * 2) * (h + pad * 2))));
        const nw = Math.max(2, Math.round((w + pad * 2) * k)); const nh = Math.max(2, Math.round((h + pad * 2) * k));
        cw = nw; ch = nh; padPx = pad * k;
        if (!cv) return;
        if (cv.width !== nw || cv.height !== nh) { cv.width = nw; cv.height = nh; }
        Object.assign(cv.style, { width: `${w + pad * 2}px`, height: `${h + pad * 2}px`, left: `${-pad}px`, top: `${-pad}px` });
      };
      const end = () => {
        if (over) return;
        over = true;
        cancelAnimationFrame(raf);
        if (G) burnGive(G);
        it.f.classList.remove('burning');
        it.stop = null; it.fit = null;
        if (into) it.img.style.visibility = '';
      };
      it.stop = end;
      if (into) it.img.style.visibility = 'hidden'; // (until its fire is ready)
      it.f.classList.add('burning');
      const fail = (err) => { burnFailed = true; console.warn(`handout burn: ${err && err.message ? err.message : err}`); end(); fadeHandout(it, into, done); };
      size();
      // the picture as a texture, no bigger than it is drawn
      const nat = { w: it.img.naturalWidth, h: it.img.naturalHeight };
      const want = Math.min(1, (Math.max(cw, ch) * 1.0) / Math.max(nat.w, nat.h), 4096 / Math.max(nat.w, nat.h));
      const opts = { premultiplyAlpha: 'premultiply' };
      if (want < 1) Object.assign(opts, { resizeWidth: Math.max(1, Math.round(nat.w * want)), resizeHeight: Math.max(1, Math.round(nat.h * want)), resizeQuality: 'high' });
      createImageBitmap(it.img, opts).then((bmp) => {
        if (over) { bmp.close(); return; }
        try {
          G = burnTake();
          if (!G) throw new Error('no WebGL');
          cv = G.cv;
          const { gl, u } = G;
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
          bmp.close();
          gl.uniform3f(u.uHot, hot[0], hot[1], hot[2]); gl.uniform3f(u.uGlow, glow[0], glow[1], glow[2]);
          gl.uniform1f(u.uSeed, Math.random() * 10);
          size();
          it.fit = size;
          it.f.append(cv);
          let t0 = 0; let first = true;
          const frame = (now) => {
            if (over) return;
            if (!t0) t0 = now; // (the clock starts with the first frame drawn)
            const hold = window.__burnHold; // (the self-test stops the fire at one moment to look at it)
            const t = typeof hold === 'number' ? hold : Math.min(1, (now - t0) / BURN_MS);
            size();
            gl.viewport(0, 0, cw, ch);
            gl.uniform2f(u.uSize, cw, ch); gl.uniform1f(u.uPad, padPx); gl.uniform1f(u.uTime, (now - t0) / 1000);
            gl.uniform1f(u.uP, -0.2 + (into ? 1 - t : t) * 1.65); // burning away: the front runs inward; burning in: the same film backwards
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
            if (first) { first = false; it.img.style.visibility = 'hidden'; } // (the fire has taken over the picture)
            if (t >= 1 && typeof hold !== 'number') { end(); if (done) done(); return; }
            raf = requestAnimationFrame(frame);
          };
          raf = requestAnimationFrame(frame);
        } catch (err) { fail(err); }
      }).catch(fail);
    }

    // ---------- break ----------
    function setBreak(b) {
      brk = b;
      clearInterval(brkTimer); brkTimer = 0;
      if (!b) { // (bug hunt TV6, 30 Nov 2026: a video as its picture stops once the break has faded out; it went on decoding unseen)
        breakEl.classList.remove('on');
        const v = brkPic.querySelector('video'); if (v) setTimeout(() => { if (!brk) v.pause(); }, 1500);
        return;
      }
      const look = b.look || { label: 'Break', text: '', bg: 'map', pic: null };
      breakEl.dataset.bg = look.bg;
      const url = look.bg === 'picture' && look.pic ? look.pic.url : null;
      if (url !== brkPicUrl) { brkPicUrl = url; brkPic.replaceChildren(...(url ? [media(look.pic)] : [])); }
      { const v = brkPic.querySelector('video'); if (v && v.paused) v.play().catch(() => {}); } // (TV6: it was stopped after the break before)
      // (its picture first, see whenShown; a break that is on already stays on)
      if (breakEl.classList.contains('on') || !url) breakEl.classList.add('on');
      else whenShown(brkPic.firstChild).then(() => { if (brk) breakEl.classList.add('on'); });
      for (const n of brkNotes) n.textContent = look.text || '';
      const tick = () => {
        if (!brk) return;
        const ms = Math.max(0, brk.endsAt - Date.now());
        const secs = Math.ceil(ms / 1000);
        dial.update(secs > 0 ? ms / 1000 / brk.total : 0, secs > 0 ? Countdown.clock(secs) : 'Time', look.label || 'Break', secs > 0 ? '#eadcbc' : 'var(--torch)'); // (7 Dec 2026: "Time" in the game's accent)
        if (secs === 0 && brkChimed !== brk.id) { brkChimed = brk.id; Countdown.chime(0.6); }
      };
      tick();
      brkTimer = setInterval(tick, 250);
    }

    // a picture or a looping, silent video, filling the screen
    function media(pic) {
      if (pic.kind === 'video') { const v = el('video'); v.src = pic.url; v.muted = true; v.loop = true; v.autoplay = true; v.playsInline = true; v.play().catch(() => {}); return v; }
      const i = el('img'); i.alt = ''; i.decoding = 'async'; i.src = pic.url; if (pic.builtin) i.classList.add('fit'); return i;
    }
    // (29 Nov 2026) a screen with a picture comes in once that picture can be shown (loaded and decoded; a video: its
    // first picture), or after `ms`: the break screen and the title used to fade in empty and the picture popped in
    function whenShown(m, ms = 1500) {
      return new Promise((resolve) => {
        if (!m) { resolve(); return; }
        let over = false; const end = () => { if (!over) { over = true; clearTimeout(t); resolve(); } };
        const t = setTimeout(end, ms);
        if (m.tagName === 'VIDEO') { if (m.readyState >= 2) end(); else { m.addEventListener('loadeddata', end, { once: true }); m.addEventListener('error', end, { once: true }); } return; }
        const go = () => { if (m.naturalWidth && m.decode) m.decode().then(end, end); else end(); };
        if (m.complete) go(); else { m.addEventListener('load', go, { once: true }); m.addEventListener('error', end, { once: true }); }
      });
    }

    // ---------- the session's title ----------
    function setTitle(t) {
      if (!t) {
        if (title) {
          title = null;
          titleEl.classList.add('leaving');
          clearTimeout(titleOut);
          titleOut = setTimeout(() => { if (!title) { titleEl.classList.remove('on', 'leaving'); ttlBg.innerHTML = ''; } }, 1300);
        }
        return;
      }
      const fresh = !title || title.id !== t.id;
      const picChanged = !title || (title.pic && title.pic.url) !== (t.pic && t.pic.url);
      title = t;
      clearTimeout(titleOut);
      titleEl.classList.remove('leaving');
      if (picChanged) ttlBg.replaceChildren(...(t.pic ? [media(t.pic)] : []));
      titleEl.classList.toggle('has-pic', !!t.pic);
      for (const f of ttlFaces) { f.name.textContent = t.title; f.sub.textContent = t.sub || ''; f.sub.hidden = !t.sub; }
      if (fresh) {
        titleEl.classList.remove('on'); void titleEl.offsetWidth;
        titleWait = t.pic ? t.id : null; // (its picture first, see whenShown)
        if (t.pic) whenShown(ttlBg.firstChild).then(() => { if (title && title.id === t.id && titleWait === t.id) { titleWait = null; titleEl.classList.add('on'); } });
      }
      if (!titleWait) titleEl.classList.add('on');
    }

    // ---------- initiative ribbon ----------
    let initSig = '';
    // Prototype 7: Options → Looks → Try: a sample turn order for a moment (the real one already shows the look)
    let tryingInit = 0; let lastInit = [null, null];
    function tryInit() {
      if (initEl.classList.contains('on') && !tryingInit) return;
      clearTimeout(tryingInit);
      setInit({ list: [{ name: 'Mira', cur: true, pc: true }, { name: 'Goblin' }, { name: 'Thorin', pc: true }, { name: 'Ogre' }, { name: 'Sela', pc: true }] }, 2);
      tryingInit = setTimeout(() => { tryingInit = 0; setInit(lastInit[0], lastInit[1]); }, 3500);
    }
    function setInit(I, round) {
      const on = !!(I && I.list.length);
      initEl.classList.toggle('on', on);
      if (!on) { initSig = ''; return; }
      const sig = JSON.stringify([I.list, round]);
      if (sig === initSig) return;
      initSig = sig;
      const cur = Math.max(0, I.list.findIndex((e) => e.cur));
      const order = [...I.list.slice(cur), ...I.list.slice(0, cur)];
      // YI15: each name glides from where it stood (a third of a second); the one that went round to the end fades in there
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const keyed = (list) => { const n = new Map(); return list.map((e) => { const k = `${e.pc ? 'p' : 'f'}:${e.name}`; const i = n.get(k) || 0; n.set(k, i + 1); return `${k}#${i}`; }); };
      const keys = keyed(order);
      for (const bar of ribs) {
        const was = new Map();
        if (!calm && bar.isConnected && bar.offsetParent) for (const s of bar.querySelectorAll('.rib-name')) if (s.dataset.k) was.set(s.dataset.k, s.offsetLeft);
        bar.innerHTML = '';
        if (round != null) { const r = el('span', 'rib-round'); r.textContent = `Round ${round}`; bar.append(r); }
        order.forEach((e, i) => {
          if (e.wrap && i > 0) bar.append(el('span', 'rib-div')); // (audit YO20: where this round ends)
          const s = el('span', `rib-name ${e.cur ? 'cur' : ''} ${e.pc ? 'pc' : ''}`);
          s.textContent = e.name;
          s.dataset.k = keys[i];
          bar.append(s);
        });
        // YI20.2: a ribbon too long for the TV ends with whole names and "+3", not a name cut at the edge
        const names = [...bar.querySelectorAll('.rib-name')]; let cut = 0; let more = null;
        while (bar.scrollWidth > bar.clientWidth + 1 && names.length - cut > 1) {
          const gone = names[names.length - 1 - cut]; const pd = gone.previousElementSibling;
          gone.remove(); cut++;
          if (pd && pd.classList.contains('rib-div')) pd.remove();
          if (!more) { more = el('span', 'rib-more'); bar.append(more); }
          more.textContent = `+${cut}`;
        }
        if (!was.size) continue;
        for (const s of bar.querySelectorAll('.rib-name')) {
          const x0 = was.get(s.dataset.k);
          const fade = () => s.animate([{ opacity: 0 }, { opacity: getComputedStyle(s).opacity }], { duration: 330, easing: 'ease-out' });
          if (x0 == null) { fade(); continue; }
          const dx = x0 - s.offsetLeft;
          if (dx < -1) fade(); // (went round to the end: fades in there)
          else if (dx > 1) s.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 330, easing: 'ease-out' });
        }
      }
    }

    // ---------- everything at once, from the table state ----------
    function set(s, view) {
      if ((s.seats === 'one' ? 'one' : 'both') !== seats) { seats = s.seats === 'one' ? 'one' : 'both'; if (talk) layout(); }
      root.classList.toggle('one-side', seats === 'one');
      if (view) {
        const k = Math.min(innerWidth / view.world.w, innerHeight / view.world.h);
        geom = { W: innerWidth, H: innerHeight, tin: view.ppi * k };
        root.style.setProperty('--tin', `${geom.tin}px`);
      }
      root.style.setProperty('--hud', String(s.hud || 1));
      sampleEl.classList.toggle('on', !!s.hudSample);
      document.body.classList.toggle('hud-sampling', !!s.hudSample);
      // (audit YO15) the sample badge sits where the round badge is placed, at its size (the far copy mirrored)
      const rl = s.roundLook || {}; const rx = rl.x ?? 0.07; const ry = rl.y ?? 0.07;
      sRounds.forEach((b, i) => {
        b.style.fontSize = `${Math.round(geom.tin * 0.55 * (s.hud || 1) * (rl.size || 1) * 100) / 100}px`;
        b.style.left = `${(i ? 1 - rx : rx) * 100}%`; b.style.top = `${(i ? 1 - ry : ry) * 100}%`;
      });
      if (!(trying && !s.talk)) { if (s.talk) trying = 0; setTalk(s.talk || null); }
      burnStyle = s.handoutStyle || 'ink';
      setHandouts(s.handouts || (s.handout ? [s.handout] : []));
      setJoin(s.join || null);
      calibEl.classList.toggle('on', !!s.calib);
      setBreak(s.brk || null);
      setTitle(s.title || null);
      const live = s.live;
      // 4.6.3: the round in the turn order unless Options → Looks puts it only on the badge (or nowhere), or the players don't see it
      const rm = (s.roundLook && s.roundLook.mode) || 'auto';
      lastInit = [s.init, live && live.round && live.round.show !== false && ['auto', 'both', 'order'].includes(rm) ? live.round.n : null];
      if (!tryingInit) setInit(lastInit[0], lastInit[1]);
      root.classList.toggle('talk-on', !!s.talk);
      // the map softens behind talk, handouts and the break screen
      const soft = s.brk ? { blur: 10, dim: s.brk.look && s.brk.look.bg !== 'map' ? 0.2 : 0.45 } : s.handout ? { blur: 6, dim: 0.6 } : s.join ? { blur: 4, dim: 0.5 } : s.talk ? { blur: 1 + 7 * (s.talk.blur ?? 0.5), dim: 1 - 0.3 * (s.talk.blur ?? 0.5) } : null;
      // (24 Dec 2026, the light versions) at 50 % and less the map is only darkened, a little more: the blur was made anew
      // for every picture, over the whole TV
      const back = s.perf && s.perf.backdrop; // (by hand: Options → Performance → Advanced)
      const plain = back === 'dim' || (back !== 'blur' && (((s.perf && s.perf.tvDetail) ?? 100) <= 50 || (s.quality || 'high') !== 'high'));
      stage.classList.toggle('plain', plain);
      stage.classList.toggle('soft', !!soft);
      if (soft) {
        const k = geom.tin / 50;
        stage.style.setProperty('--soft-blur', `${r3(soft.blur * k)}px`);
        stage.style.setProperty('--soft-dim', (plain ? soft.dim * 0.8 : soft.dim).toFixed(3));
      }
    }
    addEventListener('resize', () => { geom.W = innerWidth; geom.H = innerHeight; if (talk) { drawInk(); layout(); } });

    function debug() {
      const vis = (x) => getComputedStyle(x).display !== 'none' && getComputedStyle(x).visibility !== 'hidden';
      return {
        talk: talk ? {
          sides: sides.filter((s) => vis(s.side)).length, npcs: sides[0].cast.querySelectorAll('.talk-npc:not(.out)').length,
          front: (() => { const f = [...sides[0].cast.querySelectorAll('.talk-npc:not(.out):not(.back)')][0]; return f ? (f.dataset.src || f.querySelector('img').src).split('/').pop() : null; })(), // (Second Builder: a portrait with looks shows a composed picture; this is still its own file)
          looks: [...sides[0].nodes.values()].filter((n) => !n.wrap.classList.contains('out')).map((n) => ({ path: n.c.path, ...(n.fxOn || {}), composed: n.img.src.startsWith('blob:'), shown: !!n.img.getAttribute('src'), veil: !!n.veil })), fxSet: stats.fxSet,
          ink: !!sides[0].ink.querySelector('.ink'), drops: sides[0].ink.querySelectorAll('.drop').length, opaque: sides[0].cast.querySelectorAll('.talk-npc.opaque').length,
          mirrored: sides[0].cast.querySelectorAll('.talk-npc img[style*="scaleX(-1)"]').length,
        } : null,
        handout: handout ? (() => { const all = [...hItems.values()].filter((it) => !it.leaving); return { name: handout.name, count: all.length, faces: all.filter((it) => vis(it.f)).length, loaded: !!all.length && (all[0].md ? all[0].shown : all[0].img.complete && all[0].img.naturalWidth > 0),
          texts: all.filter((it) => it.md).map((it) => ({ key: it.path, ...it.md.info(), shown: it.shown })), // (6 Dec 2026)
          burning: [...hItems.values()].filter((it) => it.stop).length, style: burnStyle, fire: BURN[burnStyle] || BURN.ink, gl: !burnFailed && burnOn, compiled: burnMs, ready: burnPool.length }; })() : null,
        brk: brk ? { text: dial.el.querySelector('.tt-time').textContent, faces: [...dial.el.querySelectorAll('.tt-face')].filter(vis).length,
          label: dial.el.querySelector('.tt-label').textContent, note: brkNotes[0].textContent, bg: breakEl.dataset.bg, pic: !!brkPic.firstChild } : null,
        title: title ? { title: ttlFaces[0].name.textContent, sub: ttlFaces[0].sub.textContent, faces: ttlFaces.filter((f) => vis(f.f)).length, pic: !!ttlBg.firstChild, shown: vis(titleEl) } : null,
        init: initEl.classList.contains('on') ? { near: ribs[0].textContent, far: vis(ribs[1].parentNode) } : null,
        sample: sampleEl.classList.contains('on') ? { dial: Math.round(sDial.el.getBoundingClientRect().width), rib: Math.round(parseFloat(getComputedStyle(sRibs[0]).fontSize)), sides: [...sampleEl.querySelectorAll('.init-side')].filter(vis).length } : null,
        soft: stage.classList.contains('soft') ? stage.style.getPropertyValue('--soft-blur') : null,
        ...stats,
      };
    }
    return { set, setTitle, debug, tryTalk, tryInit, moveHandout, burn: (on) => { burnOn = !!on; if (burnOn) burnWarm(1); } };
  }

  return { mount, inkBand };
})();
