// A text handout (6 Dec 2026, Glinn): a .md or .txt file shown as text on the TV and on the players' phones.
// Our own small Markdown, made safe on purpose: headings, paragraphs, bold, italic, struck, lists (bulleted and
// numbered, nested by indent), blockquotes, tables, a rule, inline code and code blocks. Everything else is text:
// every character of the file is escaped, the only tags are the few written here, a link shows its words and goes
// nowhere, a picture shows its alt words and loads nothing. The title is the first heading (never the file's name:
// that is the GM's own label and often a spoiler, and it must not reach the TV or the phones).
'use strict';

const MAX_BYTES = 200 * 1024; // (a larger file is refused: a handout, not a book)

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// ---------- inline: code spans, then escaped text with emphasis ----------
const PUNCT = '\\`*_{}[]()#+-.!>~|';
function inline(src) {
  const out = [];
  // a backslash keeps the next punctuation as it is: kept aside as a private character, put back escaped at the end
  const kept = [];
  let s = String(src).replace(/\\(.)/g, (m, c) => (PUNCT.includes(c) ? (kept.push(c), `\uE000${kept.length - 1}\uE001`) : m));
  // code spans first: what is inside them is only escaped
  const re = /(`+)([\s\S]*?[^`])\1(?!`)/g;
  let at = 0; let m;
  while ((m = re.exec(s))) {
    out.push(emph(s.slice(at, m.index)));
    out.push(`<code>${esc(m[2].trim())}</code>`);
    at = m.index + m[0].length;
  }
  out.push(emph(s.slice(at)));
  return out.join('').replace(/\uE000(\d+)\uE001/g, (x, i) => esc(kept[Number(i)]));
}
// (22 Dec 2026) a wiki link of a note ([[Place]], [[Place|its words]], [[Place#part]]): its words; ![[a file]]: nothing
const wiki = (s) => s.replace(/!\[\[[^\]]*\]\]/g, '').replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2').replace(/\[\[([^\]#]*)(?:#[^\]]*)?\]\]/g, '$1');
function emph(s) {
  let t = wiki(esc(s));
  t = t.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1'); // a picture: its words only, nothing is loaded
  t = t.replace(/\[([^\]]+)\]\((?:[^)(]|\([^)]*\))*\)/g, '$1'); // a link: its words only, it goes nowhere
  t = t.replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1');
  t = t.replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '<b>$2</b>');
  t = t.replace(/(^|[^*\w])\*(?=[^\s*])([^*]*?[^\s*])\*(?!\*)/g, '$1<i>$2</i>');
  t = t.replace(/(^|[^_\w])_(?=[^\s_])([^_]*?[^\s_])_(?![_\w])/g, '$1<i>$2</i>');
  t = t.replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<s>$1</s>');
  t = t.replace(/ {2,}\n|\\\n/g, '<br>');
  return t;
}
// the plain words of a line (for the title): no marks, nothing escaped (the clients set it as text)
function plain(s) {
  const kept = [];
  let t = String(s).replace(/\\(.)/g, (m, c) => (kept.push(c), `\uE000${kept.length - 1}\uE001`));
  t = wiki(t).replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*|__|~~|`/g, '')
    .replace(/(^|[^\w*])[*_](?=\S)/g, '$1').replace(/(\S)[*_](?=[^\w*]|$)/g, '$1');
  return t.replace(/\uE000(\d+)\uE001/g, (x, i) => kept[Number(i)]).replace(/\s+/g, ' ').trim();
}

// ---------- blocks ----------
const isRule = (l) => /^ {0,3}([-*_])( *\1){2,} *$/.test(l);
const heading = (l) => /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(l);
const fence = (l) => /^ {0,3}(`{3,}|~{3,})/.exec(l);
const quote = (l) => /^ {0,3}> ?/.test(l);
const item = (l) => /^( *)([-*+]|\d{1,9}[.)])[ \t]+(.*)$/.exec(l);
const blank = (l) => /^\s*$/.test(l);
const cells = (l) => { let s = l.trim(); if (s.startsWith('|')) s = s.slice(1); if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1); return s.split(/(?<!\\)\|/).map((c) => c.trim()); };
const tableSep = (l) => /^ *\|? *:?-+:? *(\| *:?-+:? *)*\|? *$/.test(l) && l.includes('-');

function blocks(lines, ctx) {
  const html = [];
  let i = 0;
  const para = [];
  const flush = () => { if (para.length) { html.push(`<p>${inline(para.join('\n'))}</p>`); para.length = 0; } };
  while (i < lines.length) {
    const l = lines[i];
    if (blank(l)) { flush(); i++; continue; }
    const f = fence(l);
    if (f) {
      flush();
      const body = []; i++;
      while (i < lines.length && !new RegExp(`^ {0,3}${f[1][0] === '`' ? '`' : '~'}{${f[1].length},}\\s*$`).test(lines[i])) body.push(lines[i++]);
      i++;
      html.push(`<pre>${esc(body.join('\n'))}</pre>`);
      continue;
    }
    const hd = heading(l);
    if (hd) {
      flush();
      const n = hd[1].length; const words = hd[2] || '';
      if (ctx.title === null && plain(words)) ctx.title = plain(words);
      html.push(`<h${n}>${inline(words)}</h${n}>`);
      i++; continue;
    }
    // a line of === or --- under a paragraph: the paragraph is a heading
    if (para.length && /^ {0,3}(=+|-+) *$/.test(l)) {
      const n = l.trim()[0] === '=' ? 1 : 2; const words = para.join(' ');
      para.length = 0;
      if (ctx.title === null && plain(words)) ctx.title = plain(words);
      html.push(`<h${n}>${inline(words)}</h${n}>`);
      i++; continue;
    }
    if (isRule(l)) { flush(); html.push('<hr>'); i++; continue; }
    if (quote(l)) {
      flush();
      const inner = [];
      while (i < lines.length && (quote(lines[i]) || (!blank(lines[i]) && inner.length && !blank(inner[inner.length - 1]) && !heading(lines[i]) && !item(lines[i])))) inner.push(lines[i++].replace(/^ {0,3}> ?/, ''));
      html.push(`<blockquote>${blocks(inner, ctx)}</blockquote>`);
      continue;
    }
    if (l.includes('|') && i + 1 < lines.length && tableSep(lines[i + 1]) && !para.length) {
      const head = cells(l);
      const align = cells(lines[i + 1]).map((c) => (/^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : ''));
      i += 2;
      const rows = [];
      while (i < lines.length && !blank(lines[i]) && lines[i].includes('|')) rows.push(cells(lines[i++]));
      const td = (tag, c, k) => `<${tag}${align[k] ? ` class="${align[k]}"` : ''}>${inline(c)}</${tag}>`;
      html.push(`<table><thead><tr>${head.map((c, k) => td('th', c, k)).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${head.map((x, k) => td('td', r[k] || '', k)).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    const it = item(l);
    if (it) { flush(); const r = list(lines, i, ctx); html.push(r.html); i = r.next; continue; }
    para.push(l.replace(/^ {1,3}/, ''));
    i++;
  }
  flush();
  return html.join('');
}
// a list: its items, each with what is indented under it (more lines, a list inside)
function list(lines, i, ctx) {
  const first = item(lines[i]);
  const ind = first[1].length; const ordered = /\d/.test(first[2]);
  const start = ordered ? parseInt(first[2], 10) : 1;
  const items = [];
  while (i < lines.length) {
    const m = item(lines[i]);
    if (!m || m[1].length !== ind || /\d/.test(m[2]) !== ordered) break;
    const body = [m[3]]; i++;
    while (i < lines.length) {
      const l = lines[i];
      if (blank(l)) { if (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1]) && (lines[i + 1].match(/^ */)[0].length > ind)) { body.push(''); i++; continue; } break; }
      const sub = item(l);
      if (sub && sub[1].length <= ind) break;
      if (!sub && !/^\s/.test(l) && (heading(l) || quote(l) || isRule(l) || fence(l))) break;
      body.push(l.replace(new RegExp(`^ {0,${ind + 4}}`), ''));
      i++;
    }
    // one line: the words alone; more: blocks of their own (a list inside, a second paragraph)
    const inner = body.length === 1 || !body.slice(1).some((x) => item(x) || blank(x)) ? inline(body.join('\n')) : blocks(body, ctx).replace(/^<p>([\s\S]*?)<\/p>/, '$1');
    items.push(`<li>${inner}</li>`);
  }
  const tag = ordered ? 'ol' : 'ul';
  return { html: `<${tag}${ordered && start !== 1 ? ` start="${start}"` : ''}>${items.join('')}</${tag}>`, next: i };
}

// the file's text → { html, title }. kind: 'md' or 'txt' (plain paragraphs, every line kept)
function render(text, kind = 'md') {
  const src = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
  if (kind === 'txt') {
    const html = src.split(/\n\s*\n/).map((p) => p.replace(/^\n+|\n+$/g, '')).filter((p) => p.trim()).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
    return { html, title: '' };
  }
  // (22 Dec 2026, Glinn's notes as handouts) the block of a note's properties at its top (type, tags, where it came from)
  // and its hidden comments (%% … %%) are the GM's own: they go to no TV and no phone
  const body = src.replace(/^\s*---[ \t]*\n(?=[ \t]*[\w"'-][^\n:]*:(?:[ \t]|\n))(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\n|$)/, '')
    .replace(/(^ {0,3}(`{3,}|~{3,})[\s\S]*?^ {0,3}\2[^\n]*$)|%%[\s\S]*?%%/gm, (m, code) => code || '');
  const ctx = { title: null };
  const html = blocks(body.split('\n'), ctx);
  return { html, title: ctx.title || '' };
}
const kindOf = (file) => (/\.txt$/i.test(String(file)) ? 'txt' : 'md');

module.exports = { render, kindOf, esc, MAX_BYTES };
