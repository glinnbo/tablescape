// Portraits (NPCs on the TV) and the home screen
'use strict';

module.exports = (area) => {
  area.title('Conversation and the home screen');
  area.before(async (K) => {
    await K.openDemo(); await K.send();
    // (the Conversation window opens on its Ready group: the demo's portraits are ready for the chapter)
    const ch = K.store.cur.meta.chapters[0];
    K.handle('ready.set', { chapterId: ch.id, kind: 'portraits', items: K.lib('portraits').map((x) => ({ path: x.path, name: x.name })) });
    await K.g(`localStorage.removeItem('talkGroup')`);
  });

  const talk = async (t) => ((await t.tvDebug()).over || {}).talk;
  const faces = (t) => t.lib('portraits');

  area.quick('O opens Conversation; a portrait clicked there rises on the TV, clicked again it leaves', async (t) => {
    t.gm().webContents.focus();
    await t.key('O');
    // (Second Builder, second-conversation-stage: Conversation is a window of its own, with the small TV)
    await t.until(() => t.g(`!!document.querySelector('.fp[data-id="talk"] .cs-stage')`), 3000, 'the Conversation window after O');
    t.eq(await t.g(`document.querySelector('.fp[data-id="talk"] .fp-title').textContent`), 'Conversation', 'its title');
    const p = faces(t)[0];
    t.ok(p, 'the library has a portrait');
    const r = await t.cmd('talk.toggle', { path: p.path });
    t.ok(r.ok, 'the portrait comes in', r);
    t.eq(t.state.talk.cast.map((c) => c.path), [p.path], 'who is on the TV');
    await t.until(async () => !!(await talk(t)), 5000, 'the portrait on the TV');
    await t.cmd('talk.toggle', { path: p.path });
    await t.cmd('talk.off', {});
    await t.until(async () => !(await talk(t)), 5000, 'the portrait to leave the TV');
    await t.key('O');
    await t.until(() => t.g(`!document.querySelector('.fp[data-id="talk"]')`), 3000, 'O again closes it');
  });

  // Second Builder (second-conversation-stage; second-conversation-rework, Glinn 21 Nov 2026): portraits may be as tall
  // as wanted, over the far band and the far side's copies, also in the middle; their feet stay in their band
  area.quick('both sides: a tall portrait reaches over the far band (in front of it), in the middle too; never below its band', async (t) => {
    const p = faces(t)[0];
    t.eq(t.settings.seats || 'both', 'both', 'players on both sides');
    if (t.state.talk) await t.cmd('talk.off', {});
    await t.cmd('talk.size', { path: p.path, scale: 2 });
    await t.g(`window.ts.settings({ talk: { size: 0.46, pos: 1 } })`);
    const look = () => t.t(`(() => { const n = [...document.querySelectorAll('.tv-talk .talk-npc:not(.out)')]; const z = (sel) => +getComputedStyle(document.querySelector(sel)).zIndex;
      const fr = document.querySelector('.talk-layer.inkf.near .talk-ink-front'); const base = document.querySelector('.talk-layer.inkl.near .talk-ink');
      return { n: n.length, far: n.filter((x) => x.closest('.far')).length, hs: n.map((x) => x.getBoundingClientRect().height), bottoms: n.filter((x) => !x.closest('.far')).map((x) => x.getBoundingClientRect().bottom), H: innerHeight, cast: z('.talk-layer.castl.far'), ink: z('.talk-layer.inkl.near'), front: z('.talk-layer.inkf.near'),
        clipFront: fr ? fr.style.clipPath : '', clipBase: base ? base.style.clipPath : '' }; })()`);
    try {
      await t.cmd('talk.toggle', { path: p.path });
      const r = await t.until(async () => { const x = await look(); return x.n === 2 && x.hs.every((hh) => hh > 50) && x; }, 5000, 'the portrait on both sides');
      t.eq(r.far, 1, 'one copy for the far side');
      t.ok(r.hs.every((hh) => hh > r.H * 0.87) && Math.abs(r.hs[0] - r.hs[1]) < 2, 'standing at the side: taller than the room between the bands, both the same', r);
      t.ok(r.cast > r.ink && r.front > r.cast, 'the portraits over the bands; each band\'s own copy over its own portraits\' feet', r);
      t.ok(/polygon/.test(r.clipFront) && /polygon/.test(r.clipBase), 'the band cut in two: in front where the portraits stand, behind elsewhere', r);
      await t.g(`window.ts.settings({ talk: { pos: 0.5 } })`);
      await t.sleep(900); // (it glides there)
      const m = await look();
      t.ok(m.hs.every((hh) => hh > m.H * 0.87), 'in the middle too: as tall (the near and the far copy may cover each other)', m);
      // (Glinn) down too: a nudge down sinks it behind its band, on the TV as well; up to 500 %
      const before = (await look()).bottoms[0];
      const o = await t.cmd('talk.offset', { path: p.path, x: 0, y: -0.3 });
      t.eq(o.y, -0.3, 'a nudge down is kept');
      await t.until(async () => (await look()).bottoms[0] > before + 20, 3000, 'the TV shows it lower');
      t.eq((await t.cmd('talk.offset', { path: p.path, x: 0, y: -2 })).y, -0.8, 'down to 80 % of its height');
      await t.cmd('talk.size', { path: p.path, scale: 5.5 });
      t.eq(t.settings.portraitSize[p.path], 5, 'up to 500 %');
    } finally {
      await t.cmd('talk.off', {});
      await t.cmd('talk.size', { path: p.path, scale: 1 });
      await t.cmd('talk.offset', { path: p.path, x: 0, y: 0 });
      await t.g(`window.ts.settings({ talk: { size: 0.34, pos: 1 } })`);
    }
  });

  // review 14 Dec 2026, point 1 (Glinn: a portrait moved sideways cut through the band at the bottom): every frame while
  // it moves, each near portrait's box lies inside its band's front copy, on the TV (where it glides there and sinks
  // away when it leaves) and on the small TV (while dragged); afterwards the front copy is cut to the portraits again
  area.quick('review 14 Dec: a portrait moved sideways, or leaving, never shows through its band (TV and small TV, every frame)', async (t) => {
    const list = faces(t);
    t.ok(list.length >= 2, 'two portraits in the library', list.length);
    // in a window, for ms: the widest stretch of a near portrait (inside the stage) that the front copy's clip leaves out
    const watch = (stageSel, npcSel, frontSel, ms) => `(() => new Promise((res) => {
      const st = document.querySelector(${JSON.stringify(stageSel)}); const R = st.getBoundingClientRect(); const S = { left: R.left + st.clientLeft, width: st.clientWidth };
      const t0 = performance.now(); let worst = 0; let at = null; let frames = 0;
      const step = () => {
        frames++;
        const fr = document.querySelector(${JSON.stringify(frontSel)}); const nums = [...((fr && fr.style.clipPath) || '').matchAll(/(-?[\\d.]+)px/g)].map((m) => +m[1]);
        const rects = []; for (let i = 0; i + 3 < nums.length; i += 4) rects.push([nums[i], nums[i + 2]]); rects.sort((u, v) => u[0] - v[0]);
        for (const n of document.querySelectorAll(${JSON.stringify(npcSel)})) {
          const r = n.getBoundingClientRect(); const a = Math.max(0, r.left - S.left); const b = Math.min(S.width, r.right - S.left);
          if (b <= a) continue;
          let un = 0; let x = a;
          for (const [p, q] of rects) { if (q <= x) continue; if (p > x) un += Math.min(p, b) - x; x = Math.max(x, q); if (x >= b) break; }
          if (x < b) un += b - x;
          if (un > worst) { worst = un; at = { ms: Math.round(performance.now() - t0), a: Math.round(a), b: Math.round(b), rects }; }
        }
        if (performance.now() - t0 < ${ms}) requestAnimationFrame(step); else res({ worst, at, frames, rects });
      };
      requestAnimationFrame(step);
    }))()`;
    const TVN = '.tv-talk .talk-layer.castl.near .talk-npc';
    const tvWatch = (ms, sel = `${TVN}:not(.out)`) => t.t(watch('.tv-talk', sel, '.tv-talk .talk-layer.inkf.near .talk-ink-front', ms));
    const SMALL = ['.fp[data-id="talk"] .cs-stage', '.fp[data-id="talk"] .cs-layer.cs-cast.near .cs-npc', '.fp[data-id="talk"] .cs-layer.cs-front.near'];
    if (t.state.talk) await t.cmd('talk.off', {});
    await t.g(`window.ts.settings({ talk: { size: 0.34, pos: 0.5, look: 'forest' } })`);
    t.gm().webContents.focus();
    if (!(await t.g(`!!document.querySelector('.fp[data-id="talk"]')`))) await t.key('O');
    await t.until(() => t.g(`!!document.querySelector('.fp[data-id="talk"] .cs-stage')`), 3000, 'the window');
    try {
      for (const p of list.slice(0, 2)) await t.cmd('talk.toggle', { path: p.path });
      await t.until(async () => (await t.t(`document.querySelectorAll('${TVN}:not(.out)').length`)) === 2, 5000, 'two on the TV');
      await t.sleep(1500);
      // the TV: the one behind nudged sideways (as the small TV sends it when let go), then all of them (where they stand)
      for (const x of [0.6, -0.4, 0]) {
        const w = tvWatch(800);
        await t.cmd('talk.offset', { path: list[0].path, x, y: 0 });
        const r = await w;
        t.ok(r.frames > 10 && r.worst <= 0.5, `TV: the one behind moved to ${x}: covered by its band every frame`, r);
      }
      for (const pos of [0.1, 0.9]) {
        const w = tvWatch(800);
        await t.g(`window.ts.settings({ talk: { pos: ${pos} } })`);
        const r = await w;
        t.ok(r.worst <= 0.5, `TV: where they stand moved to ${pos}: covered every frame`, r);
      }
      // afterwards the front copy is cut to the portraits again, no wider
      await t.sleep(700);
      const fit = await t.t(`(() => { const fr = document.querySelector('.tv-talk .talk-layer.inkf.near .talk-ink-front');
        const spans = [...document.querySelectorAll('${TVN}:not(.out)')].map((n) => { const a = parseFloat(n.style.left) + (parseFloat(n.style.translate) || 0); return [a, a + parseFloat(n.style.width)]; });
        return { now: fr.style.clipPath, want: TalkLayout.clips(spans, innerWidth).front }; })()`);
      t.eq(fit.now, fit.want, 'once there, the front copy is cut to the portraits again');
      // one leaves: it sinks away behind the band, never over it
      const w = tvWatch(900, TVN);
      await t.cmd('talk.toggle', { path: list[0].path, out: true });
      const lv = await w;
      t.ok(lv.worst <= 0.5, 'TV: one taken out sinks behind its band', lv);
      await t.cmd('talk.toggle', { path: list[0].path });
      await t.until(async () => (await t.t(`document.querySelectorAll('${TVN}:not(.out)').length`)) === 2, 5000, 'back on the TV');
      // the small TV: the one behind dragged sideways in steps, every step covered
      await t.until(() => t.g(`document.querySelectorAll('.fp[data-id="talk"] .cs-frame').length === 2`), 3000, 'two frames');
      const drag = await t.g(`(async () => {
        const f = [...document.querySelectorAll('.fp[data-id="talk"] .cs-frame')].find((x) => x.dataset.path === ${JSON.stringify(list[1].path)});
        const r = f.getBoundingClientRect(); const x0 = r.left + r.width / 2; const y0 = r.top + r.height / 2;
        const o = (x) => ({ bubbles: true, clientX: x, clientY: y0, button: 0, pointerId: 1 });
        f.setPointerCapture = () => {};
        f.dispatchEvent(new PointerEvent('pointerdown', o(x0)));
        const out = [];
        for (let k = 1; k <= 10; k++) { f.dispatchEvent(new PointerEvent('pointermove', o(x0 - k * 11))); out.push((await ${watch(...SMALL, 40)}).worst); }
        f.dispatchEvent(new PointerEvent('pointerup', o(x0 - 110)));
        return out;
      })()`);
      t.ok(drag.length === 10 && drag.every((x) => x <= 0.5), 'small TV: dragged sideways, covered at every step', drag);
    } finally {
      await t.cmd('talk.off', {});
      for (const p of list.slice(0, 2)) await t.cmd('talk.offset', { path: p.path, x: 0, y: 0 });
      await t.g(`window.ts.settings({ talk: { size: 0.34, pos: 1, look: 'ink' } })`);
    }
  });

  area.quick('five portraits stand there at most: a sixth sends the oldest out', async (t) => {
    if (t.state.talk) await t.cmd('talk.off', {});
    const pics = [...faces(t), ...['tokens', 'maps', 'assets'].flatMap((c) => t.lib(c).filter((x) => x.kind === 'image'))].slice(0, 6); // (the demo has two portraits: other pictures of the library stand in)
    t.eq(pics.length, 6, 'six pictures to bring in');
    try {
      for (const x of pics) await t.cmd('talk.toggle', { path: x.path });
      t.eq(t.state.talk.cast.map((c) => c.path), pics.slice(1).map((x) => x.path), 'the five newest; the first one stepped out');
      // (audit YK14) Undo: the same five as before, each where it stood, the same one speaking
      await t.cmd('talk.toggle', { path: pics[0].path });
      const r = t.handle('talk.toggle', { path: pics[1].path });
      t.ok(r.undo && r.undo.type === 'talk.restore', 'a sixth: an Undo', r);
      t.handle(r.undo.type, r.undo.payload);
      t.eq(t.state.talk.cast.map((c) => c.path), [...pics.slice(2), pics[0]].map((x) => x.path), 'Undo: the same five, the same speaker');
      // taken out of the middle, Undo puts it back in the middle
      const mid = t.state.talk.cast[2].path; const order = t.state.talk.cast.map((c) => c.path);
      const o = t.handle('talk.toggle', { path: mid, out: true });
      t.ok(o.undo && /taken out \(Conversation\)/.test(o.label), 'taken out: a word with Undo', o);
      t.handle(o.undo.type, o.undo.payload);
      t.eq(t.state.talk.cast.map((c) => c.path), order, 'Undo: back where it stood');
    } finally { await t.cmd('talk.off', {}); }
  });

  // Second Builder (second-conversation-stage): the Conversation window. A click brings a portrait in and lets it speak,
  // never takes it out; ✕ and Delete do. The small TV lays them out as the TV does, the speaker drags sideways
  area.quick('Conversation window: a click brings in and lets speak, never takes out; ✕ and Delete do; the small TV matches the TV', async (t) => {
    const list = faces(t);
    t.ok(list.length >= 2, 'two portraits in the library', list.length);
    if (t.state.talk) await t.cmd('talk.off', {});
    await t.g(`App && Play; TalkStage.pick(null)`);
    t.gm().webContents.focus();
    if (!(await t.g(`!!document.querySelector('.fp[data-id="talk"]')`))) await t.key('O');
    await t.until(() => t.g(`!!document.querySelector('.fp[data-id="talk"] .cs-stage')`), 3000, 'the window');
    const click = (path) => t.g(`(() => { const el = [...document.querySelectorAll('.fp[data-id="talk"] .talk-pick')].find((x) => x.dataset.flash === ${JSON.stringify(path)}); if (el) el.click(); return !!el; })()`);
    const cast = () => (t.state.talk ? t.state.talk.cast.map((c) => c.path) : []);
    try {
      t.ok(!(await t.g(`!!document.querySelector('.fp[data-id="talk"] .btn.primary')`)), 'no Start button: the first portrait starts it');
      t.ok(await click(list[0].path), 'the first portrait in the window');
      await t.until(() => cast().length === 1, 3000, 'it comes in');
      await click(list[0].path); await t.sleep(400);
      t.eq(cast(), [list[0].path], 'clicked again while speaking: it stays');
      await click(list[1].path);
      await t.until(() => cast().length === 2, 3000, 'the second comes in');
      t.eq(cast()[1], list[1].path, 'and speaks');
      // the small TV: a frame on each, as the TV lays them out
      await t.until(() => t.g(`document.querySelectorAll('.fp[data-id="talk"] .cs-frame').length === 2`), 3000, 'two frames on the small TV');
      // T2 (open point): waits until each frame matches its portrait on the TV (a fixed 1.8 s before)
      const near = (a, b) => Math.abs(a - b) < 0.03;
      let g = null; let tv = null;
      const match = async () => { g = await t.g(`(() => { const st = document.querySelector('.fp[data-id="talk"] .cs-stage').getBoundingClientRect(); return [...document.querySelectorAll('.fp[data-id="talk"] .cs-frame')].map((f) => { const r = f.getBoundingClientRect(); return { p: f.dataset.path, x: (r.left - st.left) / st.width, w: r.width / st.width, h: r.height / st.height }; }); })()`); tv = await t.t(`(() => [...document.querySelectorAll('.tv-talk .talk-layer.castl.near .talk-npc:not(.out)')].map((n) => { const r = n.getBoundingClientRect(); return { p: n.dataset.src, x: r.left / innerWidth, w: r.width / innerWidth, h: r.height / innerHeight }; }))()`); return tv.length === 2 && g.every((f, i) => tv[i] && near(f.x, tv[i].x) && near(f.w, tv[i].w) && near(f.h, tv[i].h)); };
      await t.until(match, 5000, 'the frames to match the TV').catch(() => {});
      const pairs = g.map((f, i) => [f, tv[i]]);
      t.ok(tv.length === 2 && pairs.every(([f, v]) => v && near(f.x, v.x) && near(f.w, v.w) && near(f.h, v.h)), 'each frame where its portrait stands on the TV', { g, tv });
      // YK27: a click on the one behind picks it (the bar shows it) but does not let it speak; Speaks in the bar does
      await t.g(`(() => { const f = [...document.querySelectorAll('.fp[data-id="talk"] .cs-frame')].find((x) => x.dataset.path === ${JSON.stringify(list[0].path)}); const r = f.getBoundingClientRect(); const o = { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, pointerId: 1 };
        f.dispatchEvent(new PointerEvent('pointerdown', o)); f.dispatchEvent(new PointerEvent('pointerup', o)); })()`);
      await t.until(() => t.g(`!!document.querySelector('.fp[data-id="talk"] .cs-picked [data-k="speak"]')`), 3000, 'the bar to show the one behind, with Speaks');
      t.eq(cast()[1], list[1].path, 'a click on the one behind does not change the speaker');
      await t.g(`document.querySelector('.fp[data-id="talk"] .cs-picked [data-k="speak"]').click()`);
      await t.until(() => cast()[1] === list[0].path, 3000, 'Speaks to bring the picked one forward');
      // (Second Builder (second-conversation-rework)) the small TV is drawn: the map blurred, the bands, the portraits
      // (near and far); it asks for no picture of the TV
      const drawn = await t.g(`(() => { const st = document.querySelector('.fp[data-id="talk"] .cs-stage'); return { tv: st.querySelectorAll('img.cs-tv').length, bg: st.querySelectorAll('.cs-bg-img').length, bands: st.querySelectorAll('.cs-layer:not([hidden]) .cs-band').length, npcs: st.querySelectorAll('.cs-layer:not([hidden]) .cs-npc').length, want: TalkStage.wantWidth() }; })()`);
      t.eq(drawn, { tv: 0, bg: 1, bands: 4, npcs: 4, want: 0 }, 'drawn: the map, both sides\' bands (each in two parts) and portraits; no picture of the TV asked for');
      // Shift + drag moves them all (22 Dec 2026): the small TV follows at once, the TV only when let go
      const pos0 = (t.settings.talk || {}).pos;
      const frontLeft = () => t.g(`document.querySelector('.fp[data-id="talk"] .cs-frame.front').getBoundingClientRect().left`);
      const l0 = await frontLeft();
      await t.g(`(() => { const f = [...document.querySelectorAll('.fp[data-id="talk"] .cs-frame')].find((x) => x.classList.contains('front')); const r = f.getBoundingClientRect(); window.__o = (dx) => ({ bubbles: true, clientX: r.left + r.width / 2 + dx, clientY: r.top + r.height / 2, button: 0, pointerId: 1, shiftKey: true }); window.__f = f;
        f.dispatchEvent(new PointerEvent('pointerdown', __o(0))); for (let k = 1; k <= 8; k++) f.dispatchEvent(new PointerEvent('pointermove', __o(-k * 12))); })()`);
      await t.sleep(400);
      t.ok((await frontLeft()) < l0 - 40, 'while dragging: the small TV follows');
      t.eq((t.settings.talk || {}).pos, pos0, 'and the TV not yet');
      await t.g(`__f.dispatchEvent(new PointerEvent('pointerup', __o(-96)))`);
      await t.until(() => (t.settings.talk || {}).pos < (pos0 == null ? 1 : pos0) - 0.05, 3000, 'let go: the TV has it, they stand further left');
      // (22 Dec 2026, Glinn: "The square makes it kinda hard. I keep grabbing multiple ones") with the real mouse: only
      // the figure takes hold, not its empty square; only the grabbed one moves, any way
      const spots = await t.g(`(async () => { const st = document.querySelector('.fp[data-id="talk"] .cs-stage'); const out = {}; const box = st.getBoundingClientRect();
        for (const f of st.querySelectorAll('.cs-frame')) { const r = f.getBoundingClientRect(); const front = f.classList.contains('front'); let on = null, off = null;
          for (let j = 2; j < 20 && !(on && off); j++) for (let i = 2; i < 19; i++) { const x = r.left + r.width * i / 20, y = r.top + r.height * j / 20; if (y < box.top + 24 || y > box.bottom - 30 || x < box.left + 4 || x > box.right - 60) continue;
            st.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: y })); const h = st.querySelector('.cs-frame.hot'); if (h === f && !on) on = [x, y]; if (!h && !off) off = [x, y]; }
          out[front ? 'front' : 'back'] = { on, off, p: f.dataset.path }; }
        return out; })()`);
      t.ok(spots.front.on && spots.back.on && spots.front.off, 'a figure to grab on each, and an empty part of the square', spots);
      const offs = () => JSON.stringify([(t.settings.portraitOffset || {})[spots.front.p] || null, (t.settings.portraitOffset || {})[spots.back.p] || null, (t.settings.talk || {}).pos]);
      const o0 = offs(); const P2 = (q) => ({ x: Math.round(q[0]), y: Math.round(q[1]) });
      await t.drag(P2(spots.front.off), { x: Math.round(spots.front.off[0]) - 40, y: Math.round(spots.front.off[1]) - 20 }); await t.sleep(300);
      t.eq(offs(), o0, 'beside the figure nothing is grabbed');
      await t.drag(P2(spots.front.on), { x: Math.round(spots.front.on[0]) - 40, y: Math.round(spots.front.on[1]) - 20 });
      await t.until(() => { const v = (t.settings.portraitOffset || {})[spots.front.p]; return v && v.x < 0 && v.y > 0; }, 3000, 'the speaker alone moves, left and up in one go');
      t.eq([(t.settings.portraitOffset || {})[spots.back.p] || null, (t.settings.talk || {}).pos], [JSON.parse(o0)[1], JSON.parse(o0)[2]], 'the other one and where they stand stay as they were');
      await t.cmd('talk.offset', { path: spots.front.p, x: 0, y: 0 }); await t.sleep(300);
      // a top corner: the size, the same way
      const sz0 = ((t.settings.portraitSize || {})[cast()[1]]) || 1;
      await t.g(`(() => { const hd = document.querySelector('.fp[data-id="talk"] .cs-frame.front .cs-h.tr'); const f = hd.closest('.cs-frame'); const r = hd.getBoundingClientRect(); window.__o = (dy) => ({ bubbles: true, clientX: r.left + 4, clientY: r.top + 4 + dy, button: 0, pointerId: 1 }); window.__f = f;
        hd.dispatchEvent(new PointerEvent('pointerdown', __o(0))); for (let k = 1; k <= 6; k++) f.dispatchEvent(new PointerEvent('pointermove', __o(-k * 8))); })()`);
      await t.sleep(300);
      t.ok(/%/.test(await t.g(`(document.querySelector('.fp[data-id="talk"] .cs-frame.front .cs-size:not([hidden])') || {}).textContent || ''`)), 'while pulling: how big it gets');
      t.eq(((t.settings.portraitSize || {})[cast()[1]]) || 1, sz0, 'the TV not yet');
      await t.g(`__f.dispatchEvent(new PointerEvent('pointerup', __o(-48)))`);
      await t.until(() => (((t.settings.portraitSize || {})[cast()[1]]) || 1) > sz0 + 0.1, 3000, 'let go: bigger on the TV');
      await t.cmd('talk.size', { path: cast()[1], scale: 1 });
      // the window's own corner: narrower, the small TV never wider than the window and in the TV's shape (review 14 Dec,
      // second walkthrough: as wide as the window only where the window is high enough), the thumbnails keep their size
      const box = () => t.g(`(() => { const fp = document.querySelector('.fp[data-id="talk"]'); const s = fp.querySelector('.cs-stage').getBoundingClientRect(); const b = fp.querySelector('.cs-tv').getBoundingClientRect(); return { w: fp.getBoundingClientRect().width, st: s.width, sh: s.height, bw: b.width, th: fp.querySelector('.talk-pick').getBoundingClientRect().width }; })()`);
      const b0 = await box();
      const cr = await t.rect('.fp[data-id="talk"] .cs-corner');
      await t.drag({ x: cr.cx, y: cr.cy }, { x: cr.cx - 80, y: cr.cy });
      const b1 = await box();
      t.ok(Math.abs(b1.w - (b0.w - 80)) < 4 && b1.st <= b1.bw + 1 && b1.st <= b0.st + 1 && Math.abs(b1.st / b1.sh - 16 / 9) < 0.03, 'the window narrower by as much; the small TV inside it, no wider, in the TV\'s shape', { b0, b1 });
      t.eq(Math.round(b1.th), Math.round(b0.th), 'the thumbnails the same size');
      await t.drag({ x: cr.cx - 80, y: cr.cy }, { x: cr.cx, y: cr.cy });
      await t.g(`localStorage.removeItem(TalkStage.KEY_H); TalkStage.fit()`); // (the height as it comes again, for the checks after this one)
      // ✕ on the picked one, then Delete
      await t.g(`document.querySelector('.fp[data-id="talk"] .cs-frame.picked .cs-x').click()`);
      await t.until(() => cast().length === 1, 3000, '✕ takes it out');
      await t.until(() => t.g(`document.querySelectorAll('.fp[data-id="talk"] .cs-frame').length === 1`), 3000, 'the small TV to follow');
      await t.g(`(() => { const st = document.querySelector('.fp[data-id="talk"] .cs-stage'); st.focus(); st.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })); })()`);
      await t.until(() => cast().length === 0, 3000, 'Delete takes the last one out');
    } finally {
      await t.cmd('talk.off', {});
      await t.g(`window.ts.settings({ talk: { pos: 1 } })`);
    }
  });

  area.quick('Conversation ⚙: the speaker\'s name on the band for every look; a JPG portrait\'s top edge fades', async (t) => {
    const p = faces(t)[0];
    if (t.state.talk) await t.cmd('talk.off', {});
    if (!(await t.g(`!!document.querySelector('.fp[data-id="talk"]')`))) { t.gm().webContents.focus(); await t.key('O'); }
    await t.until(() => t.g(`!!document.querySelector('.fp[data-id="talk"] .cs-gear')`), 3000, 'the ⚙ in the title bar');
    // YK20: the box opens over the window as a popover; the shelf below the small TV does not move
    const shelfY = () => t.g(`Math.round(document.querySelector('.fp[data-id="talk"] .cs-panel > .cs-gear-box + *').getBoundingClientRect().top)`);
    const y0 = await shelfY();
    await t.g(`document.querySelector('.fp[data-id="talk"] .cs-gear').click()`);
    t.ok(await t.g(`!document.querySelector('.fp[data-id="talk"] .cs-gear-box').hidden`), '⚙ opens the look settings');
    t.eq(await shelfY(), y0, 'the shelf stays put while ⚙ is open');
    // (Ink first, then Dirty parchment, the look a new Tablescape starts with)
    const talk0 = (t.settings.looks || {}).talk || 'style';
    await t.g(`window.ts.settings({ talk: { names: true }, looks: { talk: 'ink' } })`);
    await t.until(() => (t.settings.looks || {}).talk === 'ink', 3000, 'Ink for Conversation');
    try {
      await t.cmd('talk.toggle', { path: p.path });
      const nm = await t.until(() => t.t(`(() => { const n = document.querySelector('.talk-layer.inkf.near .talk-speaker'); return n && !n.hidden && n.textContent; })()`), 5000, 'the name on the band');
      t.eq(nm, p.name.replace(/[_-]+/g, ' '), 'the speaker\'s name');
      t.near(await shelfY(), y0, 2, 'YK28: the shelf stays put when the first portrait comes in');
      // YK1: Hidden keeps the name off the TV and the small TV; Hidden off brings it back
      await t.cmd('talk.fx', { path: p.path, hidden: true });
      await t.until(() => t.t(`(() => { const n = document.querySelector('.talk-layer.inkf.near .talk-speaker'); return !n || n.hidden || !n.textContent; })()`), 5000, 'no name while Hidden');
      t.ok(await t.g(`(() => { const n = document.querySelector('.fp[data-id="talk"] .cs-speaker'); return !n || n.hidden; })()`), 'no name on the small TV while Hidden');
      await t.cmd('talk.fx', { path: p.path, hidden: false });
      await t.until(() => t.t(`(() => { const n = document.querySelector('.talk-layer.inkf.near .talk-speaker'); return n && !n.hidden && n.textContent; })()`), 5000, 'the name again once Hidden is off');
      const mask = await t.t(`(() => { const w = document.createElement('div'); w.className = 'talk-npc opaque'; const i = document.createElement('img'); w.append(i); document.body.append(w); const m = getComputedStyle(i).maskImage || getComputedStyle(i).webkitMaskImage; w.remove(); return m; })()`);
      t.ok(/linear-gradient/.test(mask) && /radial-gradient/.test(mask), 'a portrait without transparency: the oval and a fade at the top', mask);
      // YK17: on Dirty parchment (a new Tablescape's look) the name shows too, in dark ink, on the TV and the small TV
      await t.g(`window.ts.settings({ looks: { talk: 'old' } })`);
      await t.until(() => t.t(`(() => { const n = document.querySelector('.talk-layer.inkf.near .talk-speaker'); return n && !n.hidden && n.classList.contains('parch') && n.textContent; })()`), 5000, 'the name on the parchment band');
      await t.until(() => t.g(`(() => { const n = document.querySelector('.fp[data-id="talk"] .cs-speaker'); return !!n && !n.hidden && n.classList.contains('parch'); })()`), 5000, 'the name on the small TV on parchment');
    } finally {
      await t.cmd('talk.fx', { path: p.path, reset: true });
      await t.cmd('talk.off', {});
      await t.g(`window.ts.settings({ talk: { names: false }, looks: { talk: ${JSON.stringify(talk0)} } })`);
      await t.g(`(() => { const b = document.querySelector('.fp[data-id="talk"] .cs-gear'); if (b && b.classList.contains('on')) b.click(); })()`);
    }
  });

  // Second Builder: a portrait's looks (Bloodied, Shaded, Hidden), drawn into its picture on the TV; they stack
  // (blood, then the shade, then the silhouette), and when Hidden goes off the old picture fades slowly over the new one
  const tvPixels = (t) => t.t(`(() => {
    const f = [...document.querySelectorAll('.tv-talk .talk-side.near ~ .talk-layer.castl.near .talk-npc:not(.out) img, .tv-talk .talk-layer.castl.near .talk-npc:not(.out) img')][0];
    if (!f || !f.naturalWidth) return null;
    const draw = (im) => { const c = document.createElement('canvas'); c.width = 120; c.height = Math.round(120 * im.naturalHeight / im.naturalWidth); const g = c.getContext('2d'); g.drawImage(im, 0, 0, c.width, c.height); return g.getImageData(0, 0, c.width, c.height).data; };
    return new Promise((res) => { const o = new Image(); o.onerror = () => res(null); o.onload = () => {
      if (!f.naturalWidth || !f.naturalHeight || !o.naturalHeight) { res(null); return; } // (Second Builder, second-bloodied-darken: a picture swapping in)
      const a = draw(o); const b = draw(f); const n = Math.min(a.length, b.length);
      let red0 = 0; let red1 = 0; let on = 0; let lum0 = 0; let lum1 = 0; let topOn = 0; let top0 = 0; let top1 = 0; let most = 0;
      const rows = n / 4 / 120; let first = -1;
      for (let i = 0; i < n; i += 4) { if (a[i + 3] > 200) { first = Math.floor(i / 4 / 120); break; } }
      for (let i = 0; i < n; i += 4) {
        if (a[i + 3] < 200) continue; on++;
        const L0 = a[i] + a[i + 1] + a[i + 2]; const L1 = b[i] + b[i + 1] + b[i + 2];
        lum0 += L0; lum1 += L1; most = Math.max(most, L1);
        if (a[i] > 1.7 * a[i + 1] && a[i] > 1.7 * a[i + 2] && a[i] > 60) red0++;
        if (b[i] > 1.7 * b[i + 1] && b[i] > 1.7 * b[i + 2] && b[i] > 60) red1++;
        const row = Math.floor(i / 4 / 120);
        if (row >= first && row < first + rows * 0.06) { topOn++; top0 += L0; top1 += L1; }
      }
      res({ on, red0: red0 / on, red1: red1 / on, lum: lum1 / Math.max(1, lum0), top: top1 / Math.max(1, top0), most });
    }; o.src = f.closest('.talk-npc').dataset.src; });
  })()`);
  // Second Builder (second-bloodied-darken): Glinn's splats and hand-made spray, blended with Darken (blood never makes
  // the picture lighter, so no shine), coming in by stages: at 30 % only the upper third, from 70 % the spray below
  // bug hunt TV4 (30 Nov 2026): both sides of the table asked at the same moment, and the picture was made twice
  area.quick('a portrait look asked for twice at the same moment is made once', async (t) => {
    const r = await t.t(`(async () => { const c = document.createElement('canvas'); c.width = 120; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#d8d2c8'; g.fillRect(10, 10, 100, 180);
      const u = c.toDataURL(); const fx = { bloodOn: true, blood: 0.5 };
      const [a, b] = await Promise.all([PortraitFx.url(u, fx, { seed: 'twice' }), PortraitFx.url(u, fx, { seed: 'twice' })]);
      const again = await PortraitFx.url(u, fx, { seed: 'twice' });
      return [a === b, /^blob:/.test(a), again === a]; })()`);
    t.eq(r, [true, true, true], 'the same picture for both askers, a made one, and kept for the next');
  });

  area.quick('Bloodied: blended with Darken (never lighter), by stages: the upper third first, the spray below from 70 %', async (t) => {
    const r = await t.t(`(async () => {
      const c = document.createElement('canvas'); c.width = 300; c.height = 600;
      const g = c.getContext('2d'); g.fillStyle = '#d8d2c8'; g.fillRect(40, 20, 220, 560); // (a light figure on transparency)
      const src = g.getImageData(0, 0, 300, 600).data;
      const measure = async (amount) => {
        const out = await PortraitFx.compose(c, { bloodOn: true, blood: amount }, { seed: 'stages' });
        const d = out.getContext('2d').getImageData(0, 0, 300, 600).data;
        let up = 0; let low = 0; let upN = 0; let lowN = 0; let lighter = 0;
        for (let y = 20; y < 580; y++) for (let x = 40; x < 260; x++) {
          const i = (y * 300 + x) * 4; const red = d[i] > d[i + 1] * 1.6 && d[i] > 60 ? 1 : 0;
          if (y < 20 + 560 / 3) { up += red; upN++; } else { low += red; lowN++; }
          if (d[i] > src[i] + 2 || d[i + 1] > src[i + 1] + 2 || d[i + 2] > src[i + 2] + 2) lighter++;
        }
        return { up: up / upN, low: low / lowN, lighter };
      };
      return { a30: await measure(0.3), a70: await measure(0.7), a100: await measure(1) };
    })()`);
    t.ok(r.a30.up > 0.03, 'at 30 % blood on the upper third', r.a30);
    t.ok(r.a30.low < r.a30.up * 0.35, 'at 30 % hardly any below (the spray comes later)', r.a30);
    t.ok(r.a70.low > r.a30.low + 0.03, 'at 70 % the spray over the lower two thirds', r.a70);
    t.ok(r.a100.up >= r.a70.up && r.a100.low >= r.a70.low * 0.95, 'at 100 % at least as much', r.a100);
    t.eq(r.a30.lighter + r.a70.lighter + r.a100.lighter, 0, 'no pixel lighter than the portrait (Darken: no shine)');
  });

  area.quick('looks: Bloodied, Shaded and Hidden stack on the TV; Hidden off fades the figure in', async (t) => {
    const p = faces(t)[0];
    const looks = async () => { const x = await talk(t); return x && x.looks && x.looks[0]; };
    if (t.state.talk) await t.cmd('talk.off', {});
    try {
      t.ok((await t.cmd('talk.fx', { path: p.path, bloodOn: true, blood: 0.8 })).ok, 'Bloodied at 80 %');
      t.eq(t.settings.portraitFx[p.path], { bloodOn: true, blood: 0.8 }, 'kept for this portrait');
      await t.cmd('talk.toggle', { path: p.path });
      await t.until(async () => { const l = await looks(); return l && l.composed && l.blood === 0.8; }, 8000, 'the bloodied picture on the TV');
      await t.sleep(1600); // (its entry animation)
      // (Second Builder, second-bloodied-darken: each look waits for its picture on the TV: swapping it in can take a moment)
      const seen = (ok, what) => t.until(async () => { const x = await tvPixels(t); return x && ok(x) ? x : null; }, 4000, what).catch(() => tvPixels(t));
      const b = await seen((x) => x.red1 > x.red0 + 0.04, 'the bloodied picture');
      t.ok(b && b.red1 > b.red0 + 0.04, 'clearly more blood red on the figure than in the portrait itself', b);
      await t.shot(t.tv(), 'looks-bloodied');
      await t.cmd('talk.fx', { path: p.path, shadeOn: true, shade: 0.6 });
      await t.until(async () => { const l = await looks(); return l && l.shade === 0.6 && !l.veil; }, 6000, 'shaded as well');
      const s = await seen((x) => x.top < 0.75, 'the shaded picture');
      t.ok(s && s.top < 0.75 && s.red1 > s.red0, 'the top of the head darker, the blood still there', s);
      await t.shot(t.tv(), 'looks-bloodied-shaded');
      await t.cmd('talk.fx', { path: p.path, hidden: true });
      await t.until(async () => { const l = await looks(); return l && l.hidden && !l.veil; }, 6000, 'hidden');
      const k = await seen((x) => x.most < 40, 'the silhouette');
      t.ok(k && k.most < 40, 'only a black silhouette: no light pixel left on the figure', k);
      await t.shot(t.tv(), 'looks-hidden');
      await t.cmd('talk.fx', { path: p.path, hidden: false });
      await t.until(async () => { const l = await looks(); return l && !l.hidden && l.veil; }, 3000, 'the dark picture lying over the new one');
      await t.sleep(700);
      t.ok((await looks()).veil, 'still fading after 0.7 s (a slow reveal)');
      await t.until(async () => { const l = await looks(); return l && !l.veil; }, 3000, 'the reveal to finish');
      await t.cmd('talk.fx', { path: p.path, reset: true });
      t.ok(!(t.settings.portraitFx || {})[p.path], 'Clear: nothing kept for it');
      await t.until(async () => { const l = await looks(); return l && !l.composed; }, 6000, 'the plain portrait again');
    } finally {
      await t.cmd('talk.off', {});
      await t.cmd('talk.fx', { path: p.path, reset: true });
    }
  });

  // Second Builder (second-conversation-rework): no right-click popup; on a thumbnail, the eye brings a portrait in
  // Hidden (the TV never shows it uncovered), and one on the TV shows a big ✕ that takes it off
  area.quick('thumbnails: the eye brings a portrait in Hidden, the big ✕ takes it off; no right-click popup', async (t) => {
    const p = faces(t)[0];
    if (t.state.talk) await t.cmd('talk.off', {});
    try {
      if (!(await t.g(`!!document.querySelector('.fp[data-id="talk"]')`))) { t.gm().webContents.focus(); await t.key('O'); }
      const sel = `.fp[data-id="talk"] .talk-pick[data-flash=${JSON.stringify(p.path)}]`;
      await t.until(() => t.count(`${sel} .talk-hidden-in`), 4000, 'the portrait with its eye');
      await t.rightClickSel(sel);
      await t.sleep(300);
      t.eq(await t.count('.talk-sizepop'), 0, 'a right-click opens nothing');
      t.eq(await t.count(`${sel} .talk-off`), 0, 'not on the TV: no ✕');
      await t.g(`document.querySelector(${JSON.stringify(`${sel} .talk-hidden-in`)}).click()`);
      await t.until(() => t.state.talk && t.state.talk.cast.some((c) => c.path === p.path), 3000, 'it comes in');
      t.eq((t.settings.portraitFx[p.path] || {}).hidden, true, 'Hidden');
      await t.until(async () => { const x = await talk(t); return x && x.looks && x.looks[0] && x.looks[0].hidden; }, 6000, 'hidden on the TV');
      await t.until(() => t.count(`${sel} .talk-off`), 3000, 'on the TV: its ✕');
      t.eq(await t.count(`${sel} .talk-hidden-in`), 0, 'and no eye');
      let k = 0; // (the list is drawn again as the TV answers: hover once more until it stays)
      const x = await t.until(async () => { const th = await t.rect(sel); await t.mouse('mouseMove', th.cx + (k++ % 2), th.cy); await t.sleep(200);
        const v = await t.g(`(() => { const b = document.querySelector(${JSON.stringify(`${sel} .talk-off`)}); const r = b.getBoundingClientRect(); return { op: +getComputedStyle(b).opacity, w: r.width }; })()`); return v.op > 0.9 && v; }, 4000, 'the ✕ on hover').catch(() => ({ op: 0, w: 0 }));
      t.ok(x.op > 0.9 && x.w >= 30, 'hovered: a big ✕', x);
      await t.shot(t.gm(), 'thumb-take-off');
      await t.g(`document.querySelector(${JSON.stringify(`${sel} .talk-off`)}).click()`);
      await t.until(() => !t.state.talk || !t.state.talk.cast.some((c) => c.path === p.path), 3000, 'the ✕ takes it off');
    } finally {
      await t.cmd('talk.off', {});
      await t.cmd('talk.fx', { path: p.path, reset: true });
    }
  });

  // Beta 3.56 (Glinn): the small TV green while it runs, End in its corner, no count; the party's tokens on its edge
  area.quick('Beta 3.56: green while it runs, End in its corner, no count; the party\'s tokens on the small TV\'s edge bring in their cut-out (greyed without one)', async (t) => {
    const p = faces(t)[0];
    const party0 = [...((t.store.cur && t.store.cur.meta.party) || [])];
    if (t.state.talk) await t.cmd('talk.off', {});
    t.handle('party.set', { names: ['Mira', 'Thorin'] });
    t.handle('char.set', { name: 'Mira', patch: { token: t.pic('tokens', /Hero/i), sprite: p.path, color: '#6cc3ff' } });
    t.handle('char.set', { name: 'Thorin', patch: { token: t.pic('tokens', /Goblin/i), sprite: null, color: '#ffb35c' } }); // (YU5: emptied by hand, the cut-out stays empty)
    const W = '.fp[data-id="talk"]';
    try {
      if (!(await t.g(`!!document.querySelector('${W}')`))) { t.gm().webContents.focus(); await t.key('O'); }
      await t.until(() => t.count(`${W} .cs-pc`).then((n) => n === 2), 4000, 'the party\'s two tokens');
      const look = () => t.g(`(() => { const w = document.querySelector('${W}'); const st = w.querySelector('.cs-stage'); const end = w.querySelector('.cs-end'); const pcs = [...w.querySelectorAll('.cs-pc')];
        const sr = st.getBoundingClientRect(); const pr = pcs[0].getBoundingClientRect();
        return { live: st.classList.contains('live'), end: !!end && !end.hidden, status: w.querySelectorAll('.cs-status, .cs-count, .cs-dot').length, on: pcs.map((x) => [x.dataset.name, [...x.classList].join(' ')]), onEdge: pr.top < sr.bottom && pr.bottom > sr.bottom }; })()`);
      let v = await look();
      t.ok(!v.live && !v.end && v.status === 0, 'no conversation: no green, no End, no count', v);
      t.ok(v.onEdge, 'the tokens sit on the small TV\'s bottom edge', v);
      t.ok(/\boff\b/.test(v.on.find((x) => x[0] === 'Thorin')[1]) && !/\boff\b/.test(v.on.find((x) => x[0] === 'Mira')[1]), 'Thorin greyed (no cut-out), Mira not', v.on);
      await t.clickSel(`${W} .cs-pc[data-name="Mira"]`);
      await t.until(() => t.state.talk && t.state.talk.cast.some((c) => c.path === p.path), 3000, 'Mira\'s cut-out comes in');
      await t.until(async () => { v = await look(); return v.live && v.end; }, 3000, 'green, with End');
      await t.until(async () => /\bspeak\b/.test((await look()).on.find((x) => x[0] === 'Mira')[1]), 3000, 'her token lit: speaking');
      await t.clickSel(`${W} .cs-pc[data-name="Thorin"]`); await t.sleep(300);
      t.eq(t.state.talk.cast.length, 1, 'Thorin without a cut-out brings in nothing');
      await t.clickSel(`${W} .cs-end`);
      await t.until(() => !t.state.talk, 3000, 'End ends it');
      await t.until(async () => !(await look()).live, 3000, 'no longer green');
    } finally {
      if (t.state.talk) await t.cmd('talk.off', {});
      t.handle('party.set', { names: party0 });
    }
  });

  // YU5: one picture per character is enough: the first chosen fills the cut-out and the map token, which follow it
  area.quick('YU5: a card with only a portrait gives the character a token and a cut-out (not greyed in Conversation)', async (t) => {
    const [p, q] = faces(t);
    const party0 = [...((t.store.cur && t.store.cur.meta.party) || [])];
    if (t.state.talk) await t.cmd('talk.off', {});
    t.handle('party.set', { names: ['Mira', 'Thorin'] });
    t.handle('char.set', { name: 'Thorin', patch: { portrait: null, sprite: null, token: null } });
    t.handle('char.set', { name: 'Thorin', patch: { portrait: p.path } });
    const ch = () => (t.store.cur.meta.characters || {}).Thorin || {};
    const W = '.fp[data-id="talk"]';
    try {
      t.ok(ch().token && ch().sprite && ch().token.path === ch().portrait.path && ch().sprite.path === ch().portrait.path, 'token and cut-out are the portrait', ch());
      t.eq(ch().same, { sprite: 'portrait', token: 'portrait' }, 'marked as the same as the portrait');
      t.handle('char.set', { name: 'Thorin', patch: { portrait: q.path } });
      t.ok(ch().token.path === q.path && ch().sprite.path === q.path, 'another portrait: the copies follow');
      if (!(await t.g(`!!document.querySelector('${W}')`))) { t.gm().webContents.focus(); await t.key('O'); }
      await t.until(() => t.g(`(() => { const x = document.querySelector('${W} .cs-pc[data-name="Thorin"]'); return !!x && !x.classList.contains('off'); })()`), 4000, 'Thorin on the small TV\'s edge, not greyed');
      t.handle('char.set', { name: 'Thorin', patch: { token: t.pic('tokens', /Goblin/i) } });
      t.ok(!(ch().same || {}).token && (ch().same || {}).sprite === 'portrait', 'a token chosen by hand is its own');
      t.handle('char.set', { name: 'Thorin', patch: { portrait: null } });
      t.ok(!ch().sprite && ch().token, 'the portrait removed: its copy goes, the own token stays');
    } finally {
      t.handle('char.set', { name: 'Thorin', patch: { portrait: null, sprite: null, token: null } });
      t.handle('party.set', { names: party0 });
    }
  });

  // XA12 (Glinn, 13 Dec 2026: "Clicking a player icon again takes them off the conversation"): a party token clicked
  // while its cut-out is on the TV takes it out, as Take out does; one that stands behind the speaker too
  area.quick('XA12: a party token clicked twice is out of the cast (behind the speaker too); the last one out as Take out', async (t) => {
    const [p, q] = faces(t);
    const party0 = [...((t.store.cur && t.store.cur.meta.party) || [])];
    if (t.state.talk) await t.cmd('talk.off', {});
    t.handle('party.set', { names: ['Mira', 'Thorin'] });
    t.handle('char.set', { name: 'Mira', patch: { token: t.pic('tokens', /Hero/i), sprite: p.path } });
    t.handle('char.set', { name: 'Thorin', patch: { token: t.pic('tokens', /Goblin/i), sprite: q.path } });
    const W = '.fp[data-id="talk"]';
    const has = (path) => !!(t.state.talk && t.state.talk.cast.some((c) => c.path === path));
    try {
      if (!(await t.g(`!!document.querySelector('${W}')`))) { t.gm().webContents.focus(); await t.key('O'); }
      await t.until(() => t.count(`${W} .cs-pc`).then((n) => n === 2), 4000, 'the party\'s two tokens');
      await t.clickSel(`${W} .cs-pc[data-name="Mira"]`);
      await t.until(() => has(p.path), 3000, 'Mira comes in');
      await t.clickSel(`${W} .cs-pc[data-name="Thorin"]`);
      await t.until(() => has(q.path), 3000, 'Thorin comes in and speaks');
      await t.until(() => t.g(`(document.querySelector('${W} .cs-pc[data-name="Mira"]') || {}).dataset?.tip || ''`).then((x) => /take out/.test(x)), 3000, 'her token says a click takes her out');
      await t.shot(t.gm(), 'xa12-two-in');
      await t.clickSel(`${W} .cs-pc[data-name="Mira"]`);
      await t.until(() => !has(p.path), 3000, 'Mira, behind the speaker, clicked again: out');
      t.ok(has(q.path), 'Thorin stays');
      await t.clickSel(`${W} .cs-pc[data-name="Thorin"]`);
      await t.until(() => !has(q.path), 3000, 'Thorin, the last one, clicked again: out');
      const after = t.state.talk ? { on: true, cast: t.state.talk.cast.length } : { on: false };
      // the same end as Take out: bring him in again and take him out with the command Take out sends
      await t.clickSel(`${W} .cs-pc[data-name="Thorin"]`);
      await t.until(() => has(q.path), 3000, 'Thorin in again');
      await t.cmd('talk.toggle', { path: q.path, out: true });
      const viaTakeOut = t.state.talk ? { on: true, cast: t.state.talk.cast.length } : { on: false };
      t.eq(after, viaTakeOut, 'the last one out ends as Take out ends', [after, viaTakeOut]);
    } finally {
      if (t.state.talk) await t.cmd('talk.off', {});
      t.handle('party.set', { names: party0 });
    }
  });

  // Second Builder (second-conversation-sliders): four smooth upright sliders (Height, Size, Blood, Shade), no words
  // beside them; while one moves only the small TV follows (the bar is not drawn anew under your hand), let go: the TV
  area.quick('the bar: Height, Size, Blood and Shade as smooth upright sliders without words; the TV gets each when let go; Ctrl + wheel sizes too', async (t) => {
    const p = faces(t)[0];
    const W = '.fp[data-id="talk"]';
    if (t.state.talk) await t.cmd('talk.off', {});
    try {
      if (!(await t.g(`!!document.querySelector('${W}')`))) { t.gm().webContents.focus(); await t.key('O'); }
      await t.cmd('talk.toggle', { path: p.path });
      await t.until(() => t.count(`${W} .cs-blood input`).then((n) => n === 1), 4000, 'the bar with its sliders');
      const fx = () => (t.settings.portraitFx || {})[p.path] || {};
      t.eq(await t.g(`[...document.querySelectorAll('${W} .cs-picked .cs-vs-l')].map((x) => x.textContent)`), ['Height', 'Size', 'Blood', 'Shade'], 'four sliders, in this order');
      t.eq(await t.g(`[...document.querySelectorAll('${W} .cs-picked input[type=range]')].map((i) => [i.min, i.max, i.step])`), [['0', '1000', '1'], ['0', '1000', '1'], ['0', '1000', '1'], ['0', '1000', '1']], 'smooth: a thousand steps each');
      const words = await t.g(`document.querySelector('${W} .cs-picked').textContent`);
      t.ok(!/%|Soaked|Heavy|Light|Clean/.test(words) && !(await t.count(`${W} .cs-ticks`)), 'no notch names, no percent', words);
      // while it moves: the same slider stays in the hand, the TV waits; let go: the TV has it
      const move = (cls, v) => t.g(`(() => { const i = document.querySelector('${W} ${cls} input'); window.__in = i; i.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); i.value = ${v}; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      const letGo = (cls) => t.g(`(() => { const i = document.querySelector('${W} ${cls} input'); i.dispatchEvent(new Event('change', { bubbles: true })); i.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); return true; })()`);
      const same = (cls) => t.g(`document.querySelector('${W} ${cls} input') === window.__in`);
      await move('.cs-blood', 650);
      await t.sleep(500);
      t.ok(!fx().bloodOn, 'Blood moving: the TV not yet');
      t.ok(await same('.cs-blood'), 'and the slider is still the one in the hand');
      t.eq(await t.g(`(() => { const v = document.querySelector('${W} .cs-blood .cs-vs-v'); return v && !v.hidden ? v.textContent : ''; })()`), '65 %', 'YK21: its value shows while held');
      const red = await t.until(() => t.g(`(() => { const cv = document.querySelector('${W} .cs-layer.cs-cast.near .cs-npc canvas'); if (!cv || cv.classList.contains('blank')) return 0; const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let n = 0; for (let k = 0; k < d.length; k += 16) if (d[k + 3] > 200 && d[k] > 1.7 * d[k + 1] && d[k] > 1.7 * d[k + 2] && d[k] > 60) n++; return n; })()`), 4000, 'the blood on the small TV');
      t.ok(red > 10, 'the small TV shows the blood already', red);
      await letGo('.cs-blood');
      await t.until(() => fx().blood === 0.65 && fx().bloodOn === true, 3000, 'let go: 65 % on the TV');
      t.ok(await t.g(`document.querySelector('${W} .cs-blood .cs-vs-v').hidden`), 'let go: the value goes');
      // YK21: a double-click puts Blood back to 0
      await t.g(`document.querySelector('${W} .cs-blood input').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
      await t.until(() => !fx().bloodOn, 3000, 'a double-click: Blood back to 0');
      await move('.cs-blood', 650); await letGo('.cs-blood');
      await t.until(() => fx().blood === 0.65 && fx().bloodOn === true, 3000, 'Blood again');
      await move('.cs-shade', 1000); await letGo('.cs-shade');
      await t.until(() => fx().shade === 1 && fx().shadeOn === true, 3000, 'Shade 100 %');
      // at 100 % the head is black: the top of the figure has no light left
      const top = await t.g(`(async () => { const im = await new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = ${JSON.stringify(p.url)}; });
        const c = await PortraitFx.compose(im, { shadeOn: true, shade: 1 }, {}); const g = c.getContext('2d'); const d = g.getImageData(0, 0, c.width, c.height).data;
        let y0 = -1; for (let y = 0; y < c.height && y0 < 0; y++) for (let x = 0; x < c.width; x += 2) if (d[(y * c.width + x) * 4 + 3] > 200) { y0 = y; break; }
        let max = 0; const y1 = y0 + Math.round(c.height * 0.12); for (let y = y0; y < y1; y++) for (let x = 0; x < c.width; x++) { const k = (y * c.width + x) * 4; if (d[k + 3] > 200) max = Math.max(max, d[k], d[k + 1], d[k + 2]); } return max; })()`);
      t.ok(top <= 6, 'the head black at 100 %', top);
      // Height: raised 40 % (the slider's middle is where it stands); Size: 200 % (finer near 100 %)
      const frameBottom = () => t.g(`document.querySelector('${W} .cs-frame').getBoundingClientRect().bottom`);
      const b0 = await frameBottom();
      await move('.cs-height', 750);
      await t.sleep(300);
      t.ok((await frameBottom()) < b0 - 10, 'Height moving: the small TV raises it');
      t.ok(!((t.settings.portraitOffset || {})[p.path]), 'the TV not yet');
      await letGo('.cs-height');
      await t.until(() => ((t.settings.portraitOffset || {})[p.path] || {}).y === 0.4, 3000, 'let go: raised 40 % on the TV');
      const u2 = Math.round((Math.log(2 / 0.3) / Math.log(5 / 0.3)) * 1000);
      await move('.cs-size-s', u2);
      await t.until(async () => /200 %/.test(await t.g(`(document.querySelector('${W} .cs-frame .cs-size:not([hidden])') || {}).textContent || ''`)), 2000, '200 % shown on the small TV');
      t.eq(((t.settings.portraitSize || {})[p.path]) || 1, 1, 'the TV not yet');
      await letGo('.cs-size-s');
      await t.until(() => Math.abs(((t.settings.portraitSize || {})[p.path] || 1) - 2) < 0.011, 3000, 'let go: 200 % on the TV');
      await t.cmd('talk.size', { path: p.path, scale: 1 });
      await t.cmd('talk.offset', { path: p.path, x: 0, y: 0 });
      await t.clickText(`${W} .cs-picked .cs-look`, 'Hidden');
      await t.until(() => fx().hidden === true, 3000, 'Hidden');
      // Ctrl + wheel: the small TV at once, the TV once the wheel rests; the Size slider follows
      await t.until(() => Math.abs((((t.settings.portraitSize || {})[p.path]) || 1) - 1) < 0.001, 3000, 'the size back to 100 %');
      await t.sleep(1700); // (T2 checked: this one waits out the small TV's own memory of the last drag, 1.5 s: a timer with nothing to watch)
      const sz0 = ((t.settings.portraitSize || {})[p.path]) || 1;
      await t.g(`(() => { const st = document.querySelector('${W} .cs-stage'); const r = st.getBoundingClientRect(); for (let k = 0; k < 3; k++) st.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -100, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 })); })()`);
      await t.until(async () => /115 %/.test(await t.g(`(document.querySelector('${W} .cs-frame .cs-size:not([hidden])') || {}).textContent || ''`)), 2000, 'the size shown on the small TV');
      t.eq(((t.settings.portraitSize || {})[p.path]) || 1, sz0, 'the TV not yet');
      await t.until(() => Math.abs((((t.settings.portraitSize || {})[p.path]) || 1) - (sz0 + 0.15)) < 0.001, 3000, 'once it rests: 115 % on the TV');
      const uWant = Math.round((Math.log(1.15 / 0.3) / Math.log(5 / 0.3)) * 1000);
      await t.until(async () => Math.abs(Number(await t.g(`document.querySelector('${W} .cs-size-s input').value`)) - uWant) <= 2, 3000, 'the Size slider follows');
    } finally {
      await t.cmd('talk.off', {});
      await t.cmd('talk.fx', { path: p.path, reset: true });
      await t.cmd('talk.size', { path: p.path, scale: 1 });
      await t.cmd('talk.offset', { path: p.path, x: 0, y: 0 });
    }
  });

  // Glinn, 30 Nov 2026: the groups stand at the window's side (Ready, Spoke today, All), as in Handouts and Tokens. The
  // chips over the row and the Library window are gone; All has the folders, the search and From this PC
  area.quick('Conversation: Ready, Spoke today and All stand at the window\'s side; one row that does not wrap; All has the search and From this PC; no second window', async (t) => {
    const W = '.fp[data-id="talk"]';
    if (t.state.talk) await t.cmd('talk.off', {});
    t.state.talkSeen = []; t.handle('handout.hide', {}); // (and the state goes round)
    if (!(await t.g(`!!document.querySelector('${W}')`))) { t.gm().webContents.focus(); await t.key('O'); }
    await t.until(() => t.rect(`${W} > .cs-tabs`), 4000, 'the groups');
    const group = async (v) => { await t.g(`document.querySelector('${W} > .cs-tabs [data-v="${v}"]').click()`); await t.sleep(250); };
    t.eq(await t.g(`[...document.querySelectorAll('${W} > .cs-tabs .tile span')].map((e) => e.textContent)`), ['Ready', 'Spoke today', 'All'], 'Ready, Spoke today, All (the party stands on the small TV\'s edge)');
    const fp = await t.rect(W); const tabs = await t.rect(`${W} > .cs-tabs`);
    t.ok(tabs.x >= fp.x + fp.w - 3 || tabs.x + tabs.w <= fp.x + 3, 'at the window\'s side, not in it', [fp, tabs]);
    t.eq([await t.count(`${W} .cs-chip`), await t.count(`${W} .cs-lib`)], [0, 0], 'no chips and no Library button any more');
    await group('ready');
    const ch = t.store.cur.meta.chapters[0];
    const v = await t.g(`(() => { const w = document.querySelector('${W}'); const row = w.querySelector('.cs-one'); const cs = getComputedStyle(row);
      return { title: w.querySelector('.cs-strip .tok-group span').textContent, wrap: cs.flexWrap, ox: cs.overflowX, n: row.querySelectorAll('.talk-pick').length, tops: [...row.querySelectorAll('.talk-pick')].map((x) => Math.round(x.getBoundingClientRect().top)) }; })()`);
    t.eq(v.title, `Ready · ${ch.name}`, 'the shelf says whose Ready list it is');
    t.ok(v.n >= 2 && v.wrap === 'nowrap' && v.ox === 'auto' && new Set(v.tops).size <= 1, 'one row that scrolls sideways', v);
    t.ok((await t.count(`${W} .cs-one .talk-pick .talk-mirror`)) >= 2, 'Mirror on the Ready thumbnails too (YK8)');
    // Spoke today: who was in a conversation this session, the newest first
    await group('seen');
    await t.until(() => t.findText(`${W} .cs-strip .hint`, 'Nobody has spoken yet today'), 3000, 'nobody yet: it says so');
    const list = faces(t);
    await t.cmd('talk.toggle', { path: list[0].path, alpha: true }); await t.cmd('talk.toggle', { path: list[1].path, alpha: true });
    await t.until(async () => (await t.g(`[...document.querySelectorAll('${W} .cs-one .talk-pick .talk-name')].map((e) => e.textContent)`)).join('|') === [list[1].name, list[0].name].join('|'), 4000, 'both under Spoke today, the newest first');
    await t.cmd('talk.off', {});
    t.eq((await t.g('Play.state().talkSeen')).length, 2, 'they stay there after the conversation ended');
    // All: the library's portraits, with the search, the Ready tick and From this PC
    await group('all');
    await t.until(() => t.rect(`${W} .cs-all input[type="search"]`), 3000, 'the search of All');
    t.ok(await t.findText(`${W} .cs-all .btn`, 'Add from PC'), 'Add from PC is there');
    t.ok((await t.count(`${W} .cs-all .pl-it`)) >= 2 && (await t.count(`${W} .cs-all .pl-it .pl-tick`)) >= 2, 'every portrait, each with its Ready tick');
    // YK8: the same buttons as in Ready: the eye (or the ✕ on the TV) and Mirror
    t.ok((await t.count(`${W} .cs-all .pl-it .talk-hidden-in`)) >= 2 && (await t.count(`${W} .cs-all .pl-it .talk-mirror`)) >= 2, 'each with the eye and Mirror, as in Ready');
    t.eq(await t.g(`document.querySelector('${W} .cs-one').hidden`), true, 'the row makes room for it');
    const one = await t.g(`(() => { const g = document.querySelector('${W} .cs-all .pl-grid'); const cs = getComputedStyle(g); return { wrap: cs.flexWrap, ox: cs.overflowX, tops: [...g.querySelectorAll('.pl-it')].map((x) => Math.round(x.getBoundingClientRect().top)) }; })()`);
    t.ok(one.wrap === 'nowrap' && one.ox === 'auto' && new Set(one.tops).size === 1, 'All is one row as well (Glinn, 30 Nov 2026; again 14 Dec)', one);
    await t.g(`[...document.querySelectorAll('${W} .cs-all .pl-it')].find((e) => e.getAttribute('aria-label') === ${JSON.stringify(list[0].name)}).click()`);
    await t.until(() => !!t.state.talk && t.state.talk.cast.some((c) => c.path === list[0].path), 3000, 'a click in All brings a portrait in');
    await t.cmd('talk.off', {});
    t.eq((await t.panels()).filter((p) => p.id === 'talklist').length, 0, 'no second window');
    await group('ready');
  });

  // Review 14 Dec, second walkthrough (Glinn: "I can't just drag it down. It's always tied to the aspect ratio of the
  // preview picture … I cannot see the portraits at the bottom"; "the scroll bar doesn't do anything"; then "we want one
  // row"): the window's height is its own and decides the small TV's size (in the TV's shape, centred, as wide as the
  // window at the most); the one row of portraits always shows; only the row scrolls, sideways
  area.quick('Conversation: shorter shrinks the small TV, taller grows it up to the window\'s width and no further; the one row always shows; one scroll box; at 1440 × 900 and 1280 × 720 the row shows', async (t) => {
    const W = '.fp[data-id="talk"]';
    const win = t.gm(); const max = win.isMaximized(); const was = win.getContentSize();
    const size = async (w, hh) => { win.setContentSize(w, hh); await t.sleep(500); const ih = await t.g('innerHeight'); if (ih !== hh) { win.setContentSize(Math.round((w * hh) / ih), Math.round((hh * hh) / ih)); await t.sleep(500); } await t.settle(); await t.sleep(300); };
    const look = () => t.g(`(() => { const fp = document.querySelector('${W}'); const b = fp.querySelector(':scope > .fp-body'); const r = fp.getBoundingClientRect();
      const st = fp.querySelector('.cs-stage').getBoundingClientRect(); const tv = fp.querySelector('.cs-tv').getBoundingClientRect(); const gEl = fp.querySelector('.cs-all .pl-grid'); const g = gEl.getBoundingClientRect(); const cs = getComputedStyle(gEl);
      const it = fp.querySelector('.cs-all .pl-it').getBoundingClientRect(); const sr = fp.querySelector('.cs-all input[type="search"]').getBoundingClientRect(); const cr = fp.querySelector('.cs-corner').getBoundingClientRect(); const tb = fp.querySelector(':scope > .cs-tabs').getBoundingClientRect();
      const vp = document.getElementById('viewport').getBoundingClientRect(); const bar = fp.querySelector('.cs-picked'); const br = bar && bar.offsetHeight ? bar.getBoundingClientRect() : null;
      return { fw: Math.round(r.width), fh: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), sw: Math.round(st.width), sh: Math.round(st.height), sl: Math.round(st.left - tv.left), sr: Math.round(tv.right - st.right), tvw: Math.round(tv.width),
        gh: Math.round(g.height), gbot: Math.round(g.bottom), ih: Math.round(it.height), itTop: Math.round(it.top), itBot: Math.round(it.bottom), search: [Math.round(sr.top), Math.round(sr.bottom)], card: br ? Math.round(br.bottom) : null, corner: Math.round(cr.bottom), tabs: [Math.round(tb.left), Math.round(tb.right), Math.round(tb.top), Math.round(tb.bottom)],
        wrap: cs.flexWrap, oy: cs.overflowY, body: [b.scrollHeight, b.clientHeight], screen: Math.round(Math.min(innerHeight, vp.bottom)), cramped: fp.classList.contains('cs-cramped') }; })()`);
    const corner = async (dy) => { const cr = await t.rect(`${W} .cs-corner`); await t.drag({ x: cr.cx, y: cr.cy }, { x: cr.cx, y: cr.cy + dy }); await t.sleep(300); };
    const tidy = (a, what) => {
      t.ok(a.body[0] <= a.body[1] + 1, `${what}: the window's body does not scroll`, a);
      t.ok(a.wrap === 'nowrap' && a.oy === 'hidden' && a.itTop >= a.top && a.itBot <= a.gbot + 1 && a.gbot <= a.bottom && a.search[1] <= a.bottom && (a.card == null || a.card <= a.bottom), `${what}: the one row, the search and the card inside the window`, a);
      t.ok(a.bottom <= a.screen + 1 && a.corner <= a.screen + 1, `${what}: nothing below the map area or off the screen`, a);
      t.ok(Math.abs(a.sw / a.sh - 16 / 9) < 0.03 && a.sw <= a.tvw + 1 && Math.abs(a.sl - a.sr) <= 2, `${what}: the small TV in the TV's shape, inside the window, centred`, a);
      t.ok((a.tabs[0] >= a.right - 3 || a.tabs[1] <= a.left + 3) && a.tabs[3] <= a.bottom + 1 && a.tabs[2] >= a.top, `${what}: Ready, Spoke today and All still at the window's side`, a);
    };
    if (t.state.talk) await t.cmd('talk.off', {});
    try {
      if (max) { win.unmaximize(); await t.sleep(300); }
      await size(1440, 1200);
      if (!(await t.g(`!!document.querySelector('${W}')`))) { win.webContents.focus(); await t.key('O'); }
      await t.until(() => t.rect(`${W} > .cs-tabs`), 4000, 'the window');
      await t.g(`document.querySelector('${W} > .cs-tabs [data-v="all"]').click()`);
      await t.until(() => t.count(`${W} .cs-all .pl-it`).then((n) => n >= 2), 3000, 'All with its portraits');
      // a narrow window, high on the screen: room for the small TV at its full width
      await t.g(`localStorage.setItem(TalkStage.KEY_W, '420'); localStorage.removeItem(TalkStage.KEY_H); document.querySelector('${W}').style.top = '12px'; TalkStage.fit()`); await t.sleep(400);
      const a0 = await look();
      t.ok(a0.sw >= a0.tvw - 2 && !a0.cramped, 'as it comes: the small TV as wide as the window', a0);
      tidy(a0, 'as it comes');
      // no taller than that: the small TV is as wide as it gets
      await corner(120);
      const a1 = await look();
      t.ok(a1.fh <= a0.fh + 2 && Math.abs(a1.sw - a0.sw) <= 1, 'dragged taller: it stays as it was (the small TV already as wide as the window)', { a0, a1 });
      // shorter: the small TV gives way, the row stays
      await corner(-50);
      const a2 = await look();
      t.ok(Math.abs(a2.fh - (a0.fh - 50)) <= 4 && a2.sw < a0.sw - 20 && Math.abs(a2.gh - a0.gh) <= 2, 'shorter by 50 px: the small TV smaller, the row as it was', { a0, a2 });
      tidy(a2, 'shorter');
      t.eq(await t.g(`Number(localStorage.getItem(TalkStage.KEY_H))`), a2.fh, 'the height is remembered');
      // taller again: the small TV grows back
      await corner(30);
      const a3 = await look();
      t.ok(Math.abs(a3.fh - (a2.fh + 30)) <= 4 && a3.sw > a2.sw + 20 && Math.abs(a3.gh - a0.gh) <= 2, 'taller by 30 px: the small TV bigger, the row as it was', { a2, a3 });
      // as short as it goes: the bar, a small TV of 240 px and the row
      await corner(-500);
      const a4 = await look();
      t.ok(a4.sw >= 236 && a4.sw <= 246 && a4.fh < a3.fh, 'at its smallest: a small TV of about 240 px, the row below', a4);
      tidy(a4, 'smallest');
      // the row's own scroll bar moves what is seen (more portraits than room: copies for the moment)
      const sc = await t.g(`(() => { const fp = document.querySelector('${W}'); const g = fp.querySelector('.cs-all .pl-grid'); const one = g.querySelector('.pl-it'); const extra = [];
        for (let i = 0; i < 60 && g.scrollWidth <= g.clientWidth + 300; i++) { const c = one.cloneNode(true); c.dataset.copy = String(i); g.append(c); extra.push(c); }
        const r = fp.getBoundingClientRect(); const gr = g.getBoundingClientRect(); const lo = Math.max(r.left, gr.left) - 1; const hi = Math.min(r.right, gr.right) + 1;
        const seen = () => [...g.querySelectorAll('.pl-it')].map((x, i) => { const q = x.getBoundingClientRect(); return q.left >= lo && q.right <= hi ? i : -1; }).filter((i) => i >= 0).join(',');
        const before = seen(); g.scrollLeft += 200; const after = seen(); const left = g.scrollLeft; g.scrollLeft = 0; extra.forEach((x) => x.remove()); return { before, after, left, sh: g.scrollHeight, ch: g.clientHeight }; })()`);
      t.ok(sc.left > 0 && sc.before !== sc.after && sc.after.length > 0 && sc.sh <= sc.ch + 1, 'scrolling the row sideways changes which portraits show; nothing to scroll up or down', sc);
      // low screens: as it comes, the row of portraits is inside the window without any dragging
      for (const [w, hh] of [[1440, 900], [1280, 720]]) {
        await size(w, hh);
        await t.g(`localStorage.removeItem(TalkStage.KEY_W); localStorage.removeItem(TalkStage.KEY_H); TalkStage.fit()`); await t.sleep(400);
        tidy(await look(), `${w} × ${hh}`);
      }
    } finally {
      await t.g(`localStorage.removeItem(TalkStage.KEY_W); localStorage.removeItem(TalkStage.KEY_H); TalkStage.fit()`);
      win.setContentSize(was[0], was[1]); if (max) win.maximize(); await t.sleep(500); await t.settle();
      await t.g(`(() => { const b = document.querySelector('${W} > .cs-tabs [data-v="ready"]'); if (b) b.click(); })()`);
    }
  });

  area.deep('two portraits stand together; ending the talk clears the TV', async (t) => {
    const list = faces(t);
    t.ok(list.length >= 2, 'the library has two portraits', list.length);
    await t.cmd('talk.toggle', { path: list[0].path });
    await t.cmd('talk.toggle', { path: list[1].path });
    t.eq(t.state.talk.cast.length, 2, 'portraits on the TV');
    await t.until(async () => { const x = await talk(t); return x && JSON.stringify(x).length > 10; }, 5000, 'the talk on the TV');
    const r = await t.cmd('talk.off', {});
    t.ok(!t.state.talk, 'the talk is over');
    await t.until(async () => !(await talk(t)), 5000, 'the TV to be clear');
    // YK2: End can be undone: the same two, in the same order, the same speaker
    t.ok(r.undo && r.undo.type === 'talk.restore', 'End leaves an Undo', r);
    t.ok((await t.cmd(r.undo.type, r.undo.payload)).ok, 'Undo');
    t.eq(t.state.talk && t.state.talk.cast.map((c) => c.path), [list[0].path, list[1].path], 'the same cast in the same order');
    await t.cmd('talk.off', {});
  });

  area.deep('portraits need the table: from the home screen the app says so instead of showing one', async (t) => {
    t.handle('campaign.page');
    await t.until(() => t.state.screen === 'campaign', 4000, 'the home screen');
    const r = t.handle('talk.toggle', { path: faces(t)[0].path });
    t.ok(r.ok === false && /Start the table first/.test(r.error || ''), 'the app says to start the table first', r);
    await t.openDemo();
  });

  area.deep('the home screen: a player marked as not here today is left out of the turn order', async (t) => {
    await t.cmd('party.set', { names: ['Ayla', 'Bo', 'Cy'] });
    await t.cmd('party.away', { name: 'Cy', away: true });
    t.has(t.store.cur.meta.away || [], 'Cy', 'who is away');
    if (t.state.init) t.handle('init.clear', {});
    await t.cmd('init.prepare', {});
    t.eq(t.state.init.entries.filter((e) => e.pc).map((e) => e.name).sort(), ['Ayla', 'Bo'], 'the players in the turn order');
    await t.cmd('party.away', { name: 'Cy', away: false });
    t.handle('init.clear', {});
  });

  area.deep('Start session opens the maps and shows the title on the TV; the home screen lists the party', async (t) => {
    await t.cmd('party.set', { names: ['Ayla', 'Bo'] });
    t.handle('campaign.page');
    await t.until(() => t.g(`document.body.dataset.screen === 'campaign'`), 4000, 'the home screen');
    const text = await t.g(`document.body.textContent`);
    t.ok(/Ayla/.test(text) && /Bo/.test(text), 'the page names the players');
    const r = await t.cmd('session.start', {});
    t.ok(r.ok !== false, 'the session starts', r);
    await t.until(() => t.state.screen === 'play', 4000, 'the maps');
    t.ok(!!t.state.session, 'a session runs');
    await t.until(() => t.tv() && !t.tv().webContents.isLoading(), 8000, 'the TV window');
    t.hookAll();
    await t.until(async () => { const d = await t.tvDebug(); return d && d.over && d.over.title && d.over.title.shown; }, 8000, 'the title on the TV');
    await t.send();
    await t.until(async () => { const d = await t.tvDebug(); return !(d.over.title && d.over.title.shown); }, 6000, 'the first map to take the title away');
  });
};
