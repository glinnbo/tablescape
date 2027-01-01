// Toolbox → Room lights (Beta 3.3): the control panel for the evening.
//   modes    Table (ambience from the TV, effects) / Scene / Room light / Off (4.4: switched off) / Let go (back as they were);
//            each can go on the hotbar
//   sliders  Brightness (4.5: with −20 % / +20 % buttons, also for the hotbar and the phone), Effects (0: none)
//   scenes   light scenes of your own: click to show, right-click to change, rename, delete or put on the hotbar
//   lamps    the groups (folded away); Setup … (lights-setup.js) and Fine-tuning … (Test and tune, below)
// main.js / roomlights.js do the talking; S().lights is what they know.
'use strict';

const LightsPanel = (() => {
  const { h, iconEl, toast, dialog, openMenu } = UI;
  const KIND = { lan: ['wifi', 'Govee on your network'], cloud: ['cloud', 'Govee cloud (about a second late, no flashes)'], ikea: ['router', 'IKEA gateway (fades, no flashes)'], hue: ['router', 'Hue Bridge (fades, one flash)'] };

  function create(ctx) {
    const S = () => ctx.state();
    const c = () => ctx.ctl;
    const L = () => S().lights || { lamps: [], lan: {}, cloud: {}, ikea: {}, hue: {} };
    const act = async (a, p) => { const r = await window.ts.lights(a, p); if (r && r.error) toast(r.error, { kind: 'error', ms: 5000 }); ctx.refresh(); return r; };

    const Setup = LightsSetup.create({ state: () => ctx.state(), refresh: () => ctx.refresh(), ctl: ctx.ctl, openTune: () => openTune() });
    const MODES = [
      { id: 'follow', label: 'Table', icon: 'device-tv', tip: 'Ambience follows the TV, Effects flash with the game' },
      { id: 'scene', label: 'Scene', icon: 'palette', tip: 'A lamp scene of your own (pick one below); Effects still flash' },
      { id: 'room', label: 'Room', icon: 'bulb', tip: 'Normal warm light, no effects' },
      { id: 'off', label: 'Off', icon: 'bulb-off', tip: 'All lamps off (pick another mode to light them again)' },
      { id: 'release', label: 'As before', icon: 'power', tip: 'The lamps go back to how they were before the game' }, // (YE33: was "Let go")
    ]; // (YL36: short labels, each on one line)
    function buildPanel() {
      act('start'); // the first opening starts it (nothing on the network before)
      // nothing set up yet: one big button
      const first = h('div', { class: 'rl-first' },
        iconEl('bulb'), h('b', {}, 'Lamps around the table'), // (YE33: title and button only)
        c().btn('Set up room lights', 'wand', () => Setup.openSetup(), { kind: 'primary wide' }));
      const main = h('div', { class: 'stack' });
      c().bind(() => { const v = L(); const none = !(v.lamps || []).length && !v.setupDone; first.hidden = !none; main.hidden = none; });

      // the four modes (each one can go on the hotbar)
      const modes = h('div', { class: 'rl-modes' }, ...MODES.map((m) => {
        const b = h('button', { class: 'rl-mode', dataset: { m: m.id }, 'data-tip': m.tip, onclick: () => {
          if (m.id === 'scene') { const v = L(); const sc = (v.scenes || []).find((x) => x.id === v.lastScene) || (v.scenes || [])[0]; if (sc) act('mode', { mode: 'scene', sceneId: sc.id }); else Setup.openScene(); return; }
          act('mode', { mode: m.id });
        } }, iconEl(m.icon), h('span', {}, m.label));
        return m.id === 'scene' ? b : Hotbar.offer(b, { kind: 'lights', ref: m.id, label: m.id === 'follow' ? 'Lights: table' : m.id === 'room' ? 'Room light' : m.id === 'release' ? 'Lights: as before' : 'Lights off', icon: m.icon });
      }));
      c().bind(() => { const md = L().mode; for (const b of modes.children) b.classList.toggle('on', b.dataset.m === md); });
      // YL26: the lamps cannot be reached (a lost gateway, a port in use, a refused key, lamps that do not answer): a line under the modes says so
      const warnText = h('span', { class: 'grow' });
      const warn = h('div', { class: 'rl-note rl-warn', hidden: true }, iconEl('alert-triangle'), warnText,
        c().btn('Setup …', 'wand', () => Setup.openSetup('connect'), { kind: 'small' }));
      c().bind(() => {
        const v = L(); const lamps = v.lamps || [];
        const has = (k) => lamps.some((x) => x.kind === k);
        const bad = ['ikea', 'hue', 'lan', 'cloud'].map((k) => v[k] || {}).find((x) => x.state === 'error');
        const off = lamps.filter((x) => !x.online).length;
        const t = !v.started || !lamps.length ? '' : bad ? (bad.msg || 'The lamps cannot be reached')
          : has('lan') && (v.lan || {}).state === 'none' ? 'No Govee lamp answered'
            : off ? `${lamps.length - off} of ${lamps.length} lamps answer` : '';
        warn.hidden = !t; if (warnText.textContent !== t) warnText.textContent = t;
      });

      // the scenes: click one to show it; right-click to change, rename, delete or put it on the hotbar
      const scenes = h('div', { class: 'rl-scenes' });
      c().bind(() => {
        const v = L();
        const sig = JSON.stringify([v.scenes, v.sceneId, v.mode]);
        if (scenes.dataset.sig === sig) return;
        scenes.dataset.sig = sig;
        scenes.replaceChildren(...(v.scenes || []).map((x) => {
          const item = { kind: 'lights', ref: x.id, label: x.name, icon: 'palette' };
          // (YE33: a click on the lit scene keeps it; its small x goes back to Table)
          const lit = v.sceneId === x.id && L().mode === 'scene';
          const el = Hotbar.offer(h('button', { class: `rl-scene ${v.sceneId === x.id ? 'on' : ''}`, 'data-tip': lit ? `${x.name}: showing. Right-click for more` : `${x.name}: click to show it, right-click for more`, onclick: () => { if (!lit) act('mode', { mode: 'scene', sceneId: x.id }); },
            oncontextmenu: (e) => { e.preventDefault(); menu(e.clientX, e.clientY); } },
          h('span', { class: 'rl-dots' }, ...(x.colors.length ? x.colors : ['#555']).map((cl) => h('i', { style: `background:${cl}` }))), h('span', { class: 'ellipsis' }, x.name),
          lit ? h('span', { class: 'rl-off', role: 'button', 'aria-label': `${x.name} off: back to Table`, 'data-tip': 'Back to Table', onclick: (e) => { e.stopPropagation(); act('mode', { mode: 'follow' }); } }, iconEl('x')) : null,
          h('span', { class: 'rl-more', role: 'button', 'aria-label': `More for ${x.name}`, onclick: (e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); menu(r.left, r.bottom + 4); } }, iconEl('dots'))), item, { menu: false }); // (YL6: ⋯ on hover, the same as a right-click)
          function menu(mx, my) { UI.openMenu(mx, my, [
              { icon: 'pencil', label: 'Change the scene', action: () => Setup.openScene(x.id) },
              { icon: 'pencil', label: 'Rename', action: async () => { const n = await UI.askText('Rename the scene', x.name, { ok: 'Rename' }); if (n) act('scene.rename', { id: x.id, name: n }); } },
              Hotbar.menuItem(item),
              { icon: 'trash', label: 'Delete', action: async () => { const r = await act('scene.delete', { id: x.id }); if (r && r.ok && r.scene) toast(`${x.name} deleted`, { undo: () => act('scene.restore', { scene: r.scene, index: r.index }) }); } }, // (P5: with an Undo)
            ]); }
          return el;
        }), h('button', { class: 'rl-scene rl-scene-new', 'data-tip': 'Give the lamps colours by hand and keep them as a scene', onclick: () => Setup.openScene() }, iconEl('plus'), h('span', {}, 'New scene')));
      });

      // the lamps and their groups (folded away)
      const groups = h('div');
      c().bind(() => {
        const v = L();
        const sig = JSON.stringify([(v.lamps || []).map((x) => [x.id, x.name, x.fx, x.amb, x.online]), v.ambience]);
        if (groups.dataset.sig === sig) return;
        groups.dataset.sig = sig;
        groups.replaceChildren(Setup.groupsEl(v));
      });
      // (YL29: a switch, always shown, instead of a note that said so only when Setup had it on)
      const flashNote = c().toggle({ label: 'No flashing', tip: 'Effects are soft swells', get: () => L().noFlash, set: (x) => act('set', { noFlash: x }) });

      // YL39: Brightness greyed while Off or As before, Effects also in Room light (they do nothing there); the row's tip says why
      const brightSl = c().slider({ label: 'Brightness', def: 1, min: 0.05, max: 1, step: 0.05, get: () => L().brightness, set: (x) => brightSoon({ brightness: x }), fmt: (x) => `${Math.round(x * 100)}%` });
      const fxSl = c().slider({ label: 'Effects', def: 1, min: 0, max: 1, step: 0.05, get: () => L().fxStrength, set: (x) => fxSoon({ fxStrength: x }), fmt: (x) => (x < 0.02 ? 'Off' : `${Math.round(x * 100)}%`) });
      const brightRow = h('div', { class: 'rl-bright' }, brightSl);
      const fxRow = h('div', {}, fxSl);
      const grey = (row, sl, off, tip) => { sl.classList.toggle('ctl-grey', off); for (const i of sl.querySelectorAll('input')) i.disabled = off; if (off) row.dataset.tip = tip; else delete row.dataset.tip; };
      c().bind(() => {
        const md = L().mode;
        const why = md === 'off' ? 'The lamps are off' : md === 'release' ? 'The lamps are as before' : 'No effects in Room light';
        grey(brightRow, brightSl, md === 'off' || md === 'release', why);
        grey(fxRow, fxSl, md === 'off' || md === 'release' || md === 'room', why);
      });
      brightRow.append(
        // 4.5: one press, a little darker or brighter (also on the hotbar and the phone)
        ...[['dim', 'brightness-down', '−20%', 'A little darker: −20 %'], ['bright', 'brightness-up', '+20%', 'A little brighter: +20 % (while the lamps are off: on again at 20 %)']].map(([ref, ic, lab, tip]) =>
          Hotbar.offer(h('button', { class: 'btn small rl-step', dataset: { ref }, 'data-tip': tip, 'aria-label': tip, onclick: () => act('bright.step', { by: ref === 'dim' ? -0.2 : 0.2 }) }, iconEl(ic), h('span', {}, lab)),
            { kind: 'lights', ref, label: ref === 'dim' ? 'Lights −20%' : 'Lights +20%', icon: ic })));
      main.append(
        modes, warn,
        brightRow,
        fxRow,
        flashNote,
        h('div', { class: 'ctl-label' }, 'Lamp scenes'), scenes,
        h('details', { class: 'rl-connect' }, h('summary', {}, 'Lamps and groups'), groups),
        c().row(c().btn('Setup …', 'wand', () => Setup.openSetup(), { kind: 'small', tip: 'Find and connect lamps, place them in the room, groups, try it' }),
          c().btn('Fine-tuning …', 'adjustments', () => openTune(), { kind: 'small ghost', tip: 'Light colours, each effect on or off, lamps by hand' })));
      return h('div', { class: 'stack rl-panel' }, first, main);
    }

    // =====================================================================
    // Test and tune: a window to set each lamp by hand, give each mood its own colour and try every effect.
    // Lamps set by hand stay so until "Back to the game" or until the window closes.
    // =====================================================================
    const later = (fn, ms = 120) => { let t = 0; let last = null; return (...a) => { last = a; if (t) return; t = setTimeout(() => { t = 0; fn(...last); }, ms); }; };
    // (UI audit VI2: the panel's two sliders called the lamps on every step of a drag; now at most eight times a second, as fine-tuning does)
    const brightSoon = later((p) => act('set', p));
    const fxSoon = later((p) => act('set', p));
    let tuneTab = 'lamps';
    const fxLabel = (f) => (f.id === 'nat20' && FXDATA.current().turn.die !== 20 ? 'Critical' : f.label); // (YL13: as Setup says it)
    function openTune() {
      const body = h('div', { class: 'rl-tune' });
      const tabs = h('div', { class: 'seg rl-tabs', role: 'tablist' });
      const pane = h('div', { class: 'rl-pane' });
      body.append(tabs, pane);
      let T = null;
      const load = async () => { const r = await window.ts.lights('tune'); T = r && r.tune; draw(); };
      const call = async (a, p, reload = false) => { const r = await window.ts.lights(a, p); if (r && r.error) toast(r.error, { kind: 'error' }); if (reload) await load(); return r; };
      function drawTabs() {
        tabs.replaceChildren(...[['lamps', 'Lamps', 'bulb'], ['moods', 'Light', 'moon'], ['effects', 'Effects', 'bolt']].map(([id, label, ic]) =>
          h('button', { class: `seg-btn ${tuneTab === id ? 'on' : ''}`, role: 'tab', 'aria-selected': String(tuneTab === id), onclick: () => { if (tuneTab === id) return; tuneTab = id; draw(); pane.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' }); } }, iconEl(ic), h('span', {}, label)))); // (YL13: a short fade)
      }
      const slider = (label, min, max, value, onInput, fmt = (v) => `${v}%`, def = null) => {
        const out = h('output', {}, fmt(value));
        const input = h('input', { type: 'range', min, max, step: 1, value, 'aria-label': label });
        input.addEventListener('input', () => { out.textContent = fmt(Number(input.value)); onInput(Number(input.value)); });
        const kit = UI.rangeKit(input, out, { fmt, label, def }); // (YS9, YS15: the number typed and the default back, as every slider)
        return h('label', { class: `rl-sl${kit.back ? ' has-def' : ''}` }, h('span', {}, label), input, out, kit.back);
      };
      function lampsTab() {
        const ls = T.lampsFull || [];
        if (!ls.length) return [h('div', { class: 'ctl-row' }, h('p', { class: 'hint grow' }, 'No lamps yet'), h('button', { class: 'btn small', onclick: () => Setup.openSetup() }, iconEl('bulb'), 'Room lights'))]; // (YT11.4: a button that goes there)
        return [ // (H4: what the sliders do is behind Room lights' "?")
          ...ls.map((x) => {
            const send = later((p) => call('hold', { id: x.id, ...p }));
            const on = h('input', { type: 'checkbox', role: 'switch', checked: x.on, 'aria-label': `${x.name} on` });
            on.addEventListener('change', () => { call('hold', { id: x.id, on: on.checked }); x.on = on.checked; x.held = true; back.hidden = false; }); // (YE33: written into T, so another tab and back shows it)
            const col = UI.colour({ value: x.rgb, 'aria-label': `Colour of ${x.name}` });
            const back = h('button', { class: 'btn small ghost', hidden: !x.held, onclick: async () => { await call('release', { id: x.id }, true); back.hidden = true; } }, iconEl('arrow-back-up'), 'Back to the game');
            col.addEventListener('input', () => { send({ rgb: col.value }); x.rgb = col.value; x.held = true; back.hidden = false; });
            const lim = later((p) => call('lamp', { id: x.id, ...p }), 250);
            return h('div', { class: `rl-trow ${x.online ? '' : 'off'}` },
              h('div', { class: 'rl-thead' },
                h('b', { class: 'ellipsis' }, x.name), h('small', {}, `${x.sku || ''} · ${[x.fx ? 'Effects' : null, x.amb ? 'Ambience' : null].filter(Boolean).join(' + ') || 'not used'}`),
                h('span', { class: 'grow' }), back,
                h('label', { class: 'ctl-toggle rl-sw' }, on, h('span', { class: 'switch' }))),
              h('div', { class: 'rl-tgrid' },
                h('label', { class: 'rl-col' }, h('span', {}, 'Colour'), col),
                slider('Brightness', 1, 100, x.bri, (v) => { send({ bri: v }); x.bri = v; x.held = true; back.hidden = false; }),
                slider('Brightest', 5, 100, x.max, (v) => { lim({ max: v }); x.max = v; }, undefined, 100),
                slider('Darkest', 1, 60, x.min, (v) => { lim({ min: v }); x.min = v; }, undefined, 1),
                null));
          }),
          h('div', { class: 'ctl-row' }, h('span', { class: 'grow' }), c().btn('All back to the game', 'arrow-back-up', () => call('release', {}, true), { kind: 'small' })),
        ];
      }
      function moodsTab() {
        const tod = L().ambience !== 'mood' ? ['day', 'dawn', 'dusk', 'night', 'cave'] : []; // YL27: with Colours on the TV these five count only while the table is closed
        return [ // (H4: behind "?")
          tod.length ? h('p', { class: 'hint rl-mood-note' }, 'Day to Cave: used with Light colours (Setup → Groups)') : null,
          h('div', { class: 'rl-moods' }, ...(T.looks || []).map((m) => {
            const save = later((p) => call('look', { id: m.id, ...p }), 200);
            const col = UI.colour({ value: m.rgb, 'aria-label': `Colour for ${m.label}` });
            const reset = h('button', { class: 'icon-btn', hidden: !m.custom, 'aria-label': `${m.label}: back to the automatic colour`, 'data-tip': 'Back to the automatic colour', onclick: async () => { await call('look', { id: m.id, reset: true }, true); } }, iconEl('rotate-2'));
            col.addEventListener('input', () => { save({ rgb: col.value }); m.rgb = col.value; m.custom = true; reset.hidden = false; });
            const row = h('div', { class: `rl-mood ${T.preview === m.id ? 'on' : ''} ${tod.includes(m.id) ? 'dim' : ''}`, dataset: { id: m.id } },
              h('b', {}, m.label), col,
              slider('Brightness', 1, 100, m.bri, (v) => { save({ bri: v }); m.bri = v; m.custom = true; reset.hidden = false; }), // (YL13: it has a name)
              c().btn('Try', 'player-play', () => { call('preview', { id: m.id }); tried(row); }, { kind: 'small' }), reset);
            return row;
          })),
        ].filter(Boolean);
      }
      // YL13: the tried mood's row lights for its 8 s, a thin bar running down
      let triedT = 0;
      function tried(row) {
        for (const r of pane.querySelectorAll('.rl-mood')) r.classList.remove('on', 'trying');
        void row.offsetWidth; row.classList.add('on', 'trying');
        clearTimeout(triedT); triedT = setTimeout(() => { row.classList.remove('on', 'trying'); }, 8000);
      }
      function effectsTab() {
        const spells = Object.entries(FXDATA.SKINS).slice(0, 8);
        return [ // (H4: behind "?")
          h('div', { class: 'rl-fx' }, ...(T.effects || []).map((f) => {
            const sw = h('input', { type: 'checkbox', role: 'switch', checked: f.on, 'aria-label': `${f.label} in the game` });
            sw.addEventListener('change', () => { call('fx', { id: f.id, on: sw.checked }); f.on = sw.checked; });
            const tryIt = f.id === 'spell'
              ? h('div', { class: 'rl-spells' }, ...spells.map(([id, sk]) => h('button', { class: 'rl-sk', style: `--c:${sk.c}`, 'data-tip': `Try: ${sk.label}`, 'aria-label': `Try ${sk.label}`, onclick: () => call('try', { fx: 'spell', color: sk.c }) })))
              : c().btn('Try', 'player-play', () => call('try', { fx: f.id }), { kind: 'small' });
            return h('div', { class: 'rl-fxrow' }, h('b', {}, fxLabel(f)), tryIt, h('label', { class: 'ctl-toggle rl-sw' }, sw, h('span', { class: 'switch' })));
          })),
        ];
      }
      const hint = (t) => h('p', { class: 'hint' }, t);
      function draw() {
        drawTabs();
        if (!T) { pane.replaceChildren(UI.loader('Asking the lamps …')); return; }
        pane.replaceChildren(...(tuneTab === 'lamps' ? lampsTab() : tuneTab === 'moods' ? moodsTab() : effectsTab()));
      }
      draw();
      load();
      dialog('Room lights: fine-tuning', body, { wide: true, onClose: () => { window.ts.lights('release', {}); } });
    }
    return { buildPanel };
  }
  return { create };
})();
