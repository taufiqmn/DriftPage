/* Driftpage — the home screen.

   Opens on a journal-ish view: what you were last working on, a calendar strip
   of your journal entries, templates to start from, and a converter that takes
   any supported file to any supported format without opening it. */

import { el, formatBytes, debounce } from './util.js';
import { settings } from './settings.js';
import { store, TEMPLATES } from './store.js';
import { menu } from './menus.js';
import { toast, confirmDialog, promptDialog } from './ui.js';
import { paintStroke } from './brushes.js';
import { forcePaper } from './inkcolor.js';
import { converterDialog, openIntoDocument, SUPPORTED_IMPORT, EXPORT_TARGETS, convertFile } from './files.js';
import * as A from './actions.js';

let host, docs = [], query = '', filter = 'all', sort = 'recent';

const KIND_META = {
  doc: { icon: '📄', label: 'Document' },
  journal: { icon: '📔', label: 'Journal' },
  notebook: { icon: '📓', label: 'Notebook' },
  sketch: { icon: '🎨', label: 'Sketch' },
};

const when = (ts) => {
  const d = new Date(ts), now = new Date();
  const days = Math.floor((now.setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return 'Today, ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (days === 1) return 'Yesterday, ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  if (days < 365) return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

/* ------------------------------- thumbnails -------------------------------- */
/* Drawn on a small canvas: a hint of the text plus the real ink, always on
   white paper so a dark-mode sketch still reads in the list. */
function thumbFor(doc, w = 150, h = 196) {
  const c = el('canvas', { class: 'thumb', width: String(w * 2), height: String(h * 2) });
  c.style.width = w + 'px'; c.style.height = h + 'px';
  const ctx = c.getContext('2d');
  ctx.scale(2, 2);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  const page = doc.pages?.[0];
  if (!page) return c;

  const layout = doc.layout || {};
  const pw = layout.orientation === 'landscape' ? 1123 : 794;
  const ph = layout.orientation === 'landscape' ? 794 : 1123;
  const s = Math.min(w / pw, h / ph);

  if (layout.paper === 'ruled' || doc.kind === 'journal' || doc.kind === 'notebook') {
    ctx.strokeStyle = '#e4e8f0'; ctx.lineWidth = .5;
    for (let y = 14; y < h; y += 9) { ctx.beginPath(); ctx.moveTo(6, y); ctx.lineTo(w - 6, y); ctx.stroke(); }
  } else if (layout.paper === 'grid') {
    ctx.strokeStyle = '#e8ecf4'; ctx.lineWidth = .5;
    for (let y = 8; y < h; y += 9) { ctx.beginPath(); ctx.moveTo(4, y); ctx.lineTo(w - 4, y); ctx.stroke(); }
    for (let x = 8; x < w; x += 9) { ctx.beginPath(); ctx.moveTo(x, 4); ctx.lineTo(x, h - 4); ctx.stroke(); }
  }

  /* text as grey bars — readable as a shape without rendering real type */
  const text = (page.html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (text) {
    ctx.fillStyle = '#cfd5e0';
    let y = 16, i = 0;
    const words = text.split(' ');
    while (y < h - 12 && i < words.length) {
      const lineLen = Math.min(w - 20, 24 + (words[i].length * 7) % (w - 40));
      ctx.fillRect(10, y, lineLen, 3.2);
      y += 9; i += 2;
    }
  }
  if (page.ink?.length) {
    ctx.save(); ctx.scale(s, s);
    forcePaper('light', () => { for (const st of page.ink.slice(0, 900)) paintStroke(ctx, st); });
    ctx.restore();
  }
  return c;
}

/* --------------------------------- sections -------------------------------- */
function templateSection() {
  const groups = [...new Set(TEMPLATES.map(t => t.group))];
  const wrap = el('section', { class: 'home-sec' },
    el('h2', {}, 'Start something'),
    el('div', { class: 'hint', text: 'Pick a starting point — you can change the paper and layout later.' }));
  for (const g of groups) {
    const strip = el('div', { class: 'tpl-strip' });
    for (const t of TEMPLATES.filter(x => x.group === g)) {
      strip.append(el('button', { class: 'tpl-card', onclick: () => A.newDoc(t.id), title: t.desc },
        el('span', { class: 'tpl-icon', text: t.icon }),
        el('span', { class: 'tpl-name', text: t.name }),
        el('span', { class: 'tpl-desc', text: t.desc })));
    }
    wrap.append(el('div', { class: 'tpl-group' }, el('h3', {}, g), strip));
  }
  return wrap;
}

function journalStrip() {
  const entries = docs.filter(d => d.kind === 'journal').sort((a, b) => b.updatedAt - a.updatedAt);
  const days = 21;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const strip = el('div', { class: 'cal-strip' });
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(today.getTime() - i * 86400000);
    const hit = entries.find(e => new Date(e.updatedAt).toDateString() === day.toDateString());
    strip.append(el('button', {
      class: 'cal-day' + (hit ? ' has' : '') + (i === 0 ? ' today' : ''),
      title: hit ? hit.name : 'No entry on ' + day.toLocaleDateString(),
      onclick: () => hit ? A.openDoc(hit.id) : A.newDoc('journal'),
    },
      el('span', { class: 'cd-dow', text: day.toLocaleDateString(undefined, { weekday: 'narrow' }) }),
      el('span', { class: 'cd-num', text: String(day.getDate()) })));
  }
  const streak = (() => {
    let n = 0;
    for (let i = 0; i < 400; i++) {
      const day = new Date(today.getTime() - i * 86400000);
      if (entries.some(e => new Date(e.updatedAt).toDateString() === day.toDateString())) n++;
      else if (i > 0) break;
    }
    return n;
  })();
  return el('section', { class: 'home-sec journal-sec' },
    el('div', { class: 'row between' },
      el('h2', {}, 'Journal'),
      el('button', { class: 'btn primary', onclick: () => A.newDoc('journal') }, '＋ Today’s entry')),
    el('div', { class: 'hint', text: entries.length ? `${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}${streak > 1 ? ` · ${streak} days in a row` : ''}` : 'No entries yet — the last three weeks are shown below.' }),
    strip);
}

function docCard(d) {
  const meta = KIND_META[d.kind] || KIND_META.doc;
  const card = el('article', { class: 'doc-card' + (d.pinned ? ' pinned' : '') });
  const openIt = () => A.openDoc(d.id);
  card.append(el('button', { class: 'dc-thumb', onclick: openIt, title: 'Open ' + d.name }, thumbFor(d)));
  card.append(el('div', { class: 'dc-body' },
    el('button', { class: 'dc-name', onclick: openIt, text: d.name }),
    el('div', { class: 'dc-meta' },
      el('span', { text: meta.icon + ' ' + meta.label }),
      el('span', { text: '·' }),
      el('span', { text: (d.pages?.length || 1) + (d.pages?.length === 1 ? ' page' : ' pages') }),
      el('span', { text: '·' }),
      el('span', { text: when(d.updatedAt) })),
  ));
  card.append(el('button', {
    class: 'dc-more', title: 'More', onclick: (e) => {
      e.stopPropagation();
      menu([
        { label: 'Open', icon: '📂', onClick: openIt },
        { label: d.pinned ? 'Unpin' : 'Pin to the top', icon: '📌', onClick: async () => { await store.setPinned(d.id, !d.pinned); refresh(); } },
        { label: 'Rename…', icon: '✏️', onClick: async () => { const n = await promptDialog('Name', d.name); if (n) { await store.rename(d.id, n.trim() || d.name); refresh(); } } },
        { label: 'Make a copy', icon: '⧉', onClick: async () => { await store.duplicate(d.id); refresh(); toast('Copy created', 'ok'); } },
        '-',
        { label: 'Download as', icon: '⤓', submenu: () => EXPORT_TARGETS.map(([v, t]) => ({
          label: t, onClick: async () => { const prev = store.doc; store.doc = d; await A.doExport(v); store.doc = prev; },
        })) },
        '-',
        { label: 'Delete', icon: '🗑', onClick: async () => { if (await A.deleteDoc(d.id, d.name)) refresh(); } },
      ], { anchor: e.currentTarget, align: 'end' });
    },
  }, '⋯'));
  return card;
}

function filesSection() {
  const sec = el('section', { class: 'home-sec' });
  const search = el('input', { class: 'sel search', placeholder: 'Search your files…', value: query });
  search.addEventListener('input', debounce(() => { query = search.value; renderGrid(); }, 160));

  const chips = el('div', { class: 'chips' });
  for (const [k, label] of [['all', 'Everything'], ['journal', 'Journal'], ['doc', 'Documents'], ['notebook', 'Notebooks'], ['sketch', 'Sketches'], ['pinned', 'Pinned']]) {
    chips.append(el('button', {
      class: 'chip' + (filter === k ? ' on' : ''),
      onclick: () => { filter = k; renderGrid(); sec.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c.textContent === label)); },
    }, label));
  }
  const sortBtn = el('button', { class: 'btn ghost', onclick: (e) => menu([
    { label: 'Most recent', checked: sort === 'recent', onClick: () => { sort = 'recent'; renderGrid(); } },
    { label: 'Name A–Z', checked: sort === 'name', onClick: () => { sort = 'name'; renderGrid(); } },
    { label: 'Oldest first', checked: sort === 'old', onClick: () => { sort = 'old'; renderGrid(); } },
  ], { anchor: e.currentTarget, align: 'end' }) }, '⇅ Sort');

  const grid = el('div', { class: 'doc-grid', id: 'docGrid' });
  sec.append(
    el('div', { class: 'row between wrap' }, el('h2', {}, 'Your files'), el('div', { class: 'row gap' }, search, sortBtn)),
    chips, grid);

  function renderGrid() {
    const g = document.getElementById('docGrid') || grid;
    g.textContent = '';
    let list = docs.slice();
    if (filter === 'pinned') list = list.filter(d => d.pinned);
    else if (filter !== 'all') list = list.filter(d => (d.kind || 'doc') === filter);
    if (query) {
      const q = query.toLowerCase();
      list = list.filter(d => (d.name || '').toLowerCase().includes(q)
        || (d.pages || []).some(p => (p.html || '').replace(/<[^>]+>/g, ' ').toLowerCase().includes(q)));
    }
    if (sort === 'name') list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    else if (sort === 'old') list.sort((a, b) => a.createdAt - b.createdAt);
    else list.sort((a, b) => b.updatedAt - a.updatedAt);
    list.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));

    if (!list.length) {
      g.append(el('div', { class: 'empty' },
        el('div', { class: 'empty-art', text: '🗒' }),
        el('p', { text: query ? 'Nothing matches that search.' : 'No files yet. Start one above, or drop a document anywhere on this page to bring it in.' })));
      return;
    }
    for (const d of list) g.append(docCard(d));
  }
  renderGrid();
  return sec;
}

/* --------------------------------- converter -------------------------------- */
function converterSection() {
  const drop = el('div', { class: 'conv-drop' },
    el('div', { class: 'cd-icon', text: '🔄' }),
    el('div', {}, el('strong', {}, 'Convert a document'),
      el('div', { class: 'hint', text: 'Word, PDF, PowerPoint, Excel, CSV, Markdown, HTML, RTF, EPUB, images → PDF, Word, HTML, Markdown, text, images or a spreadsheet. Everything is converted on this device.' })),
    el('span', { class: 'spacer' }),
    el('button', { class: 'btn primary', onclick: () => converterDialog() }, 'Choose files…'));

  const quick = el('div', { class: 'conv-quick' });
  for (const [from, to, label] of [['pdf', 'docx', 'PDF → Word'], ['docx', 'pdf', 'Word → PDF'], ['md', 'docx', 'Markdown → Word'], ['xlsx', 'csv', 'Excel → CSV'], ['html', 'pdf', 'HTML → PDF'], ['pptx', 'pdf', 'Slides → PDF']]) {
    quick.append(el('button', { class: 'chip', onclick: () => converterDialog({ target: to }) }, label));
  }

  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', async (e) => {
    e.preventDefault(); drop.classList.remove('over');
    const files = [...(e.dataTransfer?.files || [])];
    if (files.length) converterDialog({ files });
  });

  return el('section', { class: 'home-sec' },
    el('h2', {}, 'Convert'),
    drop, quick);
}

/* ---------------------------------- shell ---------------------------------- */
export function buildHome(hostEl) {
  host = hostEl;
  refresh();
  /* dropping a file anywhere on the home screen opens it */
  host.addEventListener('dragover', e => { e.preventDefault(); host.classList.add('dropping'); });
  host.addEventListener('dragleave', () => host.classList.remove('dropping'));
  host.addEventListener('drop', async (e) => {
    e.preventDefault(); host.classList.remove('dropping');
    const files = [...(e.dataTransfer?.files || [])];
    for (const f of files) {
      try { await openIntoDocument(f); A.showEditor(); }
      catch (err) { toast('Could not open ' + f.name, 'warn'); }
    }
  });
}

export async function refresh() {
  if (!host) return;
  docs = await store.list();
  host.textContent = '';
  const last = docs[0];
  host.append(
    el('header', { class: 'home-head' },
      el('div', {},
        el('h1', {}, greeting()),
        el('div', { class: 'hint', text: new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) })),
      el('span', { class: 'spacer' }),
      last ? el('button', { class: 'btn ghost', onclick: () => A.openDoc(last.id) }, '↩ Back to “' + trim(last.name) + '”') : null,
      el('button', { class: 'btn', onclick: A.importFiles }, '📂 Open a file'),
      el('a', { class: 'btn', href: './whiteboard.html', title: 'A separate drawing session on an infinite canvas' }, '🧑‍🏫 Whiteboard'),
      el('button', { class: 'btn primary', onclick: () => A.newDoc('blank') }, '＋ New document'),
    ),
    journalStrip(),
    filesSection(),
    templateSection(),
    converterSection(),
    el('footer', { class: 'home-foot' },
      el('span', { class: 'hint', text: 'Driftpage keeps everything in this browser. Nothing is uploaded.' }),
      el('span', { class: 'spacer' }),
      el('button', { class: 'btn ghost', onclick: () => A.togglePanel('settings') }, '⚙ Settings'),
      el('button', { class: 'btn ghost', onclick: A.showShortcuts }, '⌨ Shortcuts')),
  );
}
const trim = (s = '', n = 22) => s.length > n ? s.slice(0, n - 1) + '…' : s;
function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'Still up?';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  if (h < 22) return 'Good evening';
  return 'Good night';
}
