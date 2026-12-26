// Beta 4.6: a campaign as one file (main: transfer.js)
//   Export…   on a campaign's menu (start screen, campaign page): Share as an adventure or Full copy, the whole
//             campaign or one chapter, how big it gets; then where to save it
//   Import    the start screen's "Import a campaign" tile, or a .tablescape file double-clicked
//   progress  the little maid runs inside a ring that fills up; Cancel stops it and leaves nothing half done
'use strict';

const TransferUI = (() => {
  const { h, iconEl, toast, dialog } = UI;
  const T = (a, p) => window.ts.transfer(a, p);
  const size = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const KINDS = [
    { id: 'adventure', label: 'Share as an adventure', icon: 'book', text: 'As you prepared it, for another GM: fog covered again, nothing from your sessions; your players and session log stay here.' },
    { id: 'full', label: 'Full copy', icon: 'copy', text: 'Everything as it is now, fog and session log included: for another PC of yours, or to keep.' },
  ];

  // ---------- the ring with the maid ----------
  let ring = null;
  let exporting = '';
  function showRing(title, canHide) {
    closeRing();
    const R = 54; const C = 2 * Math.PI * R;
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 128 128'); svg.setAttribute('class', 'tr-ring');
    const track = document.createElementNS(NS, 'circle'); const arc = document.createElementNS(NS, 'circle');
    for (const c of [track, arc]) { c.setAttribute('cx', '64'); c.setAttribute('cy', '64'); c.setAttribute('r', String(R)); }
    track.setAttribute('class', 'tr-track'); arc.setAttribute('class', 'tr-arc');
    arc.style.strokeDasharray = `${C}`; arc.style.strokeDashoffset = `${C}`;
    svg.append(track, arc);
    const maid = h('img', { class: 'tr-maid', src: 'maid-run.webp', alt: '' });
    const pct = h('div', { class: 'tr-pct' }, '0%');
    const line = h('div', { class: 'tr-line faint' }, 'Getting ready …');
    const file = h('div', { class: 'tr-file faint' });
    // (Glinn, 26 Nov 2026) a second bar: what has really reached the drive. A USB stick can be a minute behind
    const diskFill = h('i'); const diskText = h('span', { class: 'faint' });
    const disk = h('div', { class: 'tr-disk', hidden: true }, h('div', { class: 'tr-disk-bar' }, diskFill), diskText);
    const cancel = h('button', { class: 'btn', onclick: () => { cancel.disabled = true; cancel.textContent = 'Stopping …'; T('cancel'); } }, 'Cancel');
    // (audit YA13) Hide: the ring shrinks to a small pill and the GM works on; a click on it brings the ring back
    const actions = h('div', { class: 'tr-actions' }, cancel, canHide ? h('button', { class: 'btn ghost tr-hide', onclick: hideRing }, 'Hide') : null);
    const titleEl = h('h2', { class: 'tr-title' }, title);
    const box = h('div', { class: 'modal tr-box', role: 'dialog', 'aria-label': title }, titleEl, h('div', { class: 'tr-circle' }, svg, maid), pct, line, file, disk, actions);
    const back = h('div', { class: 'modal-back tr-back' }, box);
    document.body.append(back);
    // (audit YA40) Esc: Cancel while it runs, Done when it is done
    const onKey = (e) => {
      if (e.key !== 'Escape' || !ring || ring.chip || ring.back.hidden || document.querySelector('.modal-back:not(.tr-back)')) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const btns = [...ring.actions.querySelectorAll('button')];
      const b = ring.back.classList.contains('done') ? btns.find((x) => x.textContent.trim() === 'Done') : btns.find((x) => x.textContent.trim() === 'Cancel');
      if (b && !b.disabled) b.click();
    };
    window.addEventListener('keydown', onKey, true);
    ring = { back, arc, C, maid, pct, line, file, actions, titleEl, verb: title, disk, diskFill, diskText, onKey };
    return ring;
  }
  function closeRing() { if (ring) { window.removeEventListener('keydown', ring.onKey, true); ring.back.remove(); if (ring.chip) ring.chip.remove(); ring = null; } }
  const ringHidden = () => !!(ring && ring.chip);
  function hideRing() {
    if (!ring || ring.chip) return;
    const fill = h('span', { class: 'anim-fill' }); const text = h('span', { class: 'anim-text' }, `Exporting ${Math.floor((ring.k || 0) * 100)}%`);
    const chip = h('div', { class: 'anim-pill tr-chip', role: 'button', tabindex: '0', 'aria-label': ring.verb, 'data-tip': ring.verb, onclick: showBack, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); showBack(); } } },
      h('span', { class: 'anim-track' }, fill, h('img', { class: 'anim-maid', src: 'maid-run.webp', alt: '' })), text);
    chip.style.setProperty('--k', String(ring.k || 0));
    ring.chip = chip; ring.chipText = text;
    ring.back.hidden = true;
    document.body.append(chip);
  }
  function showBack() { if (!ring || !ring.chip) return; ring.chip.remove(); ring.chip = null; ring.back.hidden = false; }
  function onProgress(e) {
    if (!ring || ring.back.classList.contains('done')) return; // (a late progress line must not cover the result)
    const k = e.totalBytes > 0 ? Math.min(1, e.bytes / e.totalBytes) : e.total ? e.done / e.total : 0;
    ring.arc.style.strokeDashoffset = `${ring.C * (1 - k)}`;
    ring.pct.textContent = `${Math.floor(k * 100)}%`;
    ring.k = k;
    if (ring.chip) { ring.chip.style.setProperty('--k', k.toFixed(3)); ring.chipText.textContent = `Exporting ${Math.floor(k * 100)}%`; }
    ring.line.textContent = `${Math.min(e.done + 1, e.total)} of ${plural(e.total, 'file', 'files')} · ${size(e.bytes)} of ${size(e.totalBytes || 0)}`;
    ring.file.textContent = e.phase === 'finish' ? 'Writing to the drive …' : e.name ? String(e.name).split('/').pop() : ''; // (the files are in; a slow drive can take a while more)
    if (e.onDisk != null && e.totalBytes > 0) {
      const d = Math.min(1, e.onDisk / e.totalBytes);
      ring.disk.hidden = false; ring.diskFill.style.width = `${(d * 100).toFixed(1)}%`;
      ring.diskText.textContent = `On the drive: ${size(Math.min(e.onDisk, e.totalBytes))} of ${size(e.totalBytes)}`;
    }
  }
  // done: she stands still, the ring is full, buttons for what comes next
  function ringDone(title, text, buttons) {
    if (!ring) return;
    ring.arc.style.strokeDashoffset = '0';
    ring.back.classList.add('done');
    ring.maid.src = 'maid.webp';
    ring.pct.replaceChildren(iconEl('check'));
    ring.titleEl.textContent = title;
    ring.line.textContent = text;
    ring.file.textContent = '';
    ring.disk.hidden = true;
    ring.actions.replaceChildren(...buttons);
  }

  // (audit YA25) one export or import at a time: a second one waits, and the running one's ring stays
  const busy = () => { if (!ring || ring.back.classList.contains('done')) return false; toast('Wait for the one running to finish', { ms: 3000 }); return true; };

  // ---------- export ----------
  async function exportDialog(c, was) {
    let kind = (was && was.kind) || 'adventure'; let chapterId = (was && was.chapterId) || '';
    const kinds = h('div', { class: 'tr-kinds' });
    const chapterSel = UI.pick({ class: 'tr-chapter', 'aria-label': 'What to export', onchange: () => { chapterId = chapterSel.value; refresh(); } });
    const sum = h('div', { class: 'tr-sum' }, UI.loader('Counting …'));
    const go = h('button', { class: 'btn primary', disabled: true, onclick: () => run() }, iconEl('file-export'), 'Export …');
    const dlg = dialog(`Export ${c.name}`, h('div', { class: 'stack tr-export' },
      kinds,
      h('label', { class: 'ctl' }, h('span', { class: 'ctl-label' }, 'What'), chapterSel),
      sum,
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn ghost', onclick: () => dlg.close() }, 'Cancel'), go)), { wide: true });
    const drawKinds = () => kinds.replaceChildren(...KINDS.map((k) => h('button', { class: `tr-kind ${k.id === kind ? 'on' : ''}`, onclick: () => { kind = k.id; drawKinds(); refresh(); } },
      iconEl(k.icon), h('b', {}, k.label), h('span', {}, k.text))));
    drawKinds();
    let seq = 0; let filled = false;
    async function refresh() {
      const my = ++seq;
      go.disabled = true;
      const r = await T('plan', { id: c.id, kind, chapterId: chapterId || null });
      if (my !== seq) return;
      if (!r || !r.ok) { sum.replaceChildren(h('p', { class: 'danger-text' }, (r && r.error) || 'That did not work.')); return; }
      if (!filled) {
        filled = true;
        chapterSel.append(h('option', { value: '' }, `The whole campaign (${plural(r.chapters.length, 'chapter', 'chapters')})`),
          ...r.chapters.map((ch) => h('option', { value: ch.id }, `Chapter: ${ch.name} (${plural(ch.maps, 'map', 'maps')})`)));
        chapterSel.value = chapterId;
        chapterSel.disabled = r.chapters.length < 2; // (audit YA23: with one chapter there is nothing to choose)
      }
      sum.replaceChildren(...[
        h('div', { class: 'tr-sum-line' }, iconEl('package'), h('span', {}, `${plural(r.maps, 'map', 'maps')} · ${plural(r.files, 'file', 'files')} · about ${size(r.bytes)}`)),
        // (Glinn 25 Dec 2026: a map whose file is damaged or not synced yet was left out without a word)
        r.lost && r.lost.length ? h('div', { class: 'tr-sum-line warn' }, iconEl('alert-triangle'), h('span', { 'data-tip': r.lost.slice(0, 12).join('\n') }, `${plural(r.lost.length, 'map stays', 'maps stay')} out: ${r.lost.length === 1 ? 'its file' : 'their files'} can't be read`)) : null,
        r.lost && r.lost.length ? h('div', { class: 'tr-miss faint tr-lost' }, `${r.lost.slice(0, 5).join(', ')}${r.lost.length > 5 ? ` and ${r.lost.length - 5} more` : ''}`) : null,
        r.missing.length ? h('div', { class: 'tr-sum-line warn' }, iconEl('alert-triangle'), h('span', { 'data-tip': r.missing.slice(0, 12).join('\n') }, `${plural(r.missing.length, 'file is', 'files are')} missing and stay${r.missing.length === 1 ? 's' : ''} out`)) : null,
        r.missing.length ? h('div', { class: 'tr-miss faint' }, `${r.missing.slice(0, 5).join(', ')}${r.missing.length > 5 ? ` and ${r.missing.length - 5} more` : ''}`) : null].filter(Boolean)); // (audit YA23: the names in sight, not only in a tip)
      go.disabled = false;
    }
    refresh();
    async function run() {
      if (busy()) return;
      dlg.close();
      exporting = c.name;
      const r = await T('export', { id: c.id, kind, chapterId: chapterId || null });
      if (r && r.cancelled) { const had = !!ring; closeRing(); if (had) toast('Stopped: nothing was kept', { ms: 2200 }); else exportDialog(c, { kind, chapterId }); return; } // (audit YA24: Cancel in the save window: back to the same choices)
      if (!r || !r.ok) { closeRing(); toast((r && r.error) || 'The export did not work.', { kind: 'error' }); return; }
      if (ringHidden()) { closeRing(); toast(`Exported · ${r.name}`, { ms: 9000, action: { label: 'Show the file', run: () => T('reveal', { file: r.file }) } }); return; } // (YA13: hidden, it ends with a word)
      ringDone('Exported', `${r.name} · ${size(r.bytes)}`, [
        h('button', { class: 'btn', onclick: () => T('reveal', { file: r.file }) }, iconEl('folder'), 'Show the file'),
        h('button', { class: 'btn primary', onclick: closeRing }, 'Done')]);
    }
  }

  // ---------- import ----------
  async function importPick() {
    if (busy()) return;
    const info = await T('pick');
    if (!info || info.cancelled) return;
    if (!info.ok) { toast(info.error || 'That file can\'t be read.', { kind: 'error' }); return; }
    importDialog(info);
  }
  async function importFile(file) {
    if (busy()) return;
    const info = await T('inspect', { file });
    if (!info || !info.ok) { toast((info && info.error) || 'That file can\'t be read.', { kind: 'error' }); return; }
    importDialog(info);
  }
  let asking = null; // (the same file double-clicked twice: one question, not two on top of each other)
  function importDialog(info) {
    if (asking) asking.close();
    const kind = KINDS.find((k) => k.id === info.kind) || KINDS[1];
    const go = h('button', { class: 'btn primary', onclick: () => run() }, iconEl('file-import'), 'Import');
    const dlg = asking = dialog(`Import ${info.name}`, h('div', { class: 'stack tr-import' },
      h('div', { class: 'tr-sum-line' }, iconEl(kind.icon), h('span', {}, info.kind === 'adventure' ? 'An adventure, as it was prepared' : 'A full copy, as it was played')),
      h('div', { class: 'tr-sum-line' }, iconEl('package'), h('span', {}, `${plural(info.maps || 0, 'map', 'maps')} · ${plural(info.files, 'file', 'files')} · ${size(info.bytes)}`)),
      info.have ? h('div', { class: 'tr-sum-line faint' }, iconEl('check'), h('span', {}, `${plural(info.have, 'file looks', 'files look')} like ${info.have === 1 ? 'one' : 'ones'} in your library already: the same ones are used, not copied twice`)) : null,
      h('p', { class: 'faint' }, 'The files go into your library, the campaign appears next to your others.'),
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn ghost', onclick: () => dlg.close() }, 'Cancel'), go)));
    async function run() {
      if (busy()) return;
      dlg.close();
      showRing(`Unpacking ${info.name}`);
      imported(await T('import', { file: info.file }));
    }
  }
  // Beta 3.17: Options → Library → Add the demo campaigns (the ones a new install starts with; 4.0: two)
  async function importDemo() {
    if (ring) return;
    showRing('Unpacking the demo campaigns');
    imported(await T('demo'));
  }
  function imported(r) {
    if (r && r.cancelled) { closeRing(); toast('Stopped: nothing was kept', { ms: 2200 }); return; }
    if (!r || !r.ok) { closeRing(); toast((r && r.error) || 'The import did not work.', { kind: 'error' }); return; }
    const notes = [plural(r.maps, 'map', 'maps'), plural(r.files, 'file', 'files')];
    if (r.reused) notes.push(`${r.reused} ${r.reused === 1 ? 'was' : 'were'} already in your library`);
    if (r.renamed) notes.push(`${r.renamed} renamed (a different file had the name)`);
    ringDone('Imported', `${r.name} · ${notes.join(' · ')}`, [
      h('button', { class: 'btn', onclick: () => { closeRing(); Home.show(r.id); } }, 'Done'),
      h('button', { class: 'btn primary', onclick: () => { closeRing(); Home.openCampaign(r.id); } }, 'Open it')]); // (audit YA16: it ended a running session without the question)
    Home.show(r.id); // (audit YA40: the imported campaign is picked and scrolled into view)
  }

  function start() {
    // a campaign file dropped anywhere in the window: as a double click on it
    window.addEventListener('drop', (e) => {
      const f = [...((e.dataTransfer && e.dataTransfer.files) || [])].find((x) => /\.tablescape$/i.test(x.name));
      if (!f) return;
      e.preventDefault(); e.stopPropagation();
      importFile(window.ts.pathForFile(f));
    }, true);
    window.ts.onEvent((e) => {
      if (!e) return;
      if (e.kind === 'transfer') { if (!ring && e.what === 'export') showRing(`Packing ${exporting}`, true); onProgress(e); }
      if (e.kind === 'importFile' && e.file) importFile(e.file);
    });
    T('pending').then((r) => { if (r && r.file) importFile(r.file); }).catch(() => {});
  }
  return { start, exportDialog, importPick, importFile, importDemo };
})();
