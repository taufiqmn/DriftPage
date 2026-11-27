/* Driftpage — one place where every command lives.
   The menu bar, the command palette and the keyboard shortcuts all call these,
   so a command behaves the same however it was triggered. */

import { el, download, ext } from './util.js';
import { settings, PAGE_SIZES, pageGeometry } from './settings.js';
import { store, newDocument, fromTemplate, TEMPLATES } from './store.js';
import { editor, sanitize } from './editor.js';
import { ink } from './ink.js';
import { toast, dialog, confirmDialog, promptDialog } from './ui.js';
import { EXPORT_TARGETS, exportAs, openIntoDocument, converterDialog, SUPPORTED_IMPORT } from './files.js';

export const state = { view: 'editor' };   // editor | home

/* ------------------------------ navigation -------------------------------- */
export function showHome() { document.dispatchEvent(new CustomEvent('dp:home')); }
export function showEditor() { document.dispatchEvent(new CustomEvent('dp:editor')); }

/* -------------------------------- documents -------------------------------- */
export async function newDoc(templateId = 'blank') {
  if (store.dirty) await store.save();
  const doc = templateId ? fromTemplate(templateId) : newDocument();
  store.setDoc(doc, 'new');
  ink.setMode(doc.mode === 'ink' ? 'ink' : 'text');
  await store.save();
  showEditor();
  editor.render();
  toast('New ' + (TEMPLATES.find(t => t.id === templateId)?.name || 'document').toLowerCase(), 'ok');
}
export async function openDoc(id) {
  if (store.dirty) await store.save();
  await store.open(id);
  ink.setMode(store.doc.mode === 'ink' ? 'ink' : 'text');
  showEditor();
  editor.render();
}
export async function saveDoc() {
  const ok = await store.save();
  toast(ok ? 'Saved' : 'Could not save — storage may be full', ok ? 'ok' : 'warn');
}
export function pickFiles(accept, multiple = true) {
  return new Promise(res => {
    const inp = el('input', { type: 'file', accept, multiple, style: { display: 'none' } });
    inp.addEventListener('change', () => { res([...inp.files]); inp.remove(); });
    document.body.append(inp); inp.click();
  });
}
export async function importFiles() {
  const files = await pickFiles(SUPPORTED_IMPORT.map(e => '.' + e).join(','), true);
  if (!files.length) return;
  for (const f of files) {
    try { await openIntoDocument(f); } catch (e) { toast('Could not open ' + f.name + ': ' + e.message, 'warn', 4200); }
  }
  showEditor();
}
export async function doExport(target) {
  try { await exportAs(target); toast('Exported ' + target.toUpperCase(), 'ok'); }
  catch (e) { toast('Export failed: ' + e.message, 'warn', 4200); }
}
export function openConverter() { converterDialog(); }

export async function renameDoc() {
  const name = await promptDialog('Document name', store.doc.name, { title: 'Rename' });
  if (name == null) return;
  store.doc.name = name.trim() || 'Untitled document';
  store.touch();
  document.dispatchEvent(new CustomEvent('dp:meta'));
}
export async function deleteDoc(id = store.doc.id, name = store.doc.name) {
  if (settings.get('confirmDelete')) {
    const ok = await confirmDialog(`Delete “${name}”? This cannot be undone.`, { title: 'Delete document', okLabel: 'Delete', danger: true });
    if (!ok) return false;
  }
  await store.remove(id);
  try {
    const list = JSON.parse(localStorage.getItem('driftpage.recent') || '[]').filter(r => r.id !== id);
    localStorage.setItem('driftpage.recent', JSON.stringify(list));
  } catch { }
  if (id === store.doc.id) { store.setDoc(newDocument(), 'new'); editor.render(); }
  toast('Deleted', 'ok');
  return true;
}
export function printDoc() {
  store.sync();
  document.body.classList.add('printing');
  setTimeout(() => { window.print(); setTimeout(() => document.body.classList.remove('printing'), 400); }, 60);
}

/* --------------------------------- editing --------------------------------- */
export function undo() { const l = store.undo(); if (l) { editor.render(); toast('Undo: ' + l); } }
export function redo() { const l = store.redo(); if (l) { editor.render(); toast('Redo: ' + l); } }
export const fmt = (cmd, val) => editor.exec(cmd, val);

export function setBlock(tag) { editor.exec('formatBlock', tag); }
export function clearFormatting() {
  editor.exec('removeFormat');
  editor.exec('formatBlock', 'p');
}
export async function insertLink() {
  const url = await promptDialog('Link address', 'https://', { title: 'Insert link' });
  if (!url) return;
  editor.exec('createLink', url);
}
export async function insertImage() {
  const [f] = await pickFiles('image/*', false);
  if (!f) return;
  const r = new FileReader();
  r.onload = () => editor.insertHtml(`<img src="${r.result}" style="max-width:100%">`);
  r.readAsDataURL(f);
}
export function insertTable(rows = 3, cols = 3) {
  const cell = '<td style="border:1px solid var(--line);padding:6px;min-width:60px">&nbsp;</td>';
  const html = `<table style="border-collapse:collapse;width:100%">${Array.from({ length: rows }, () => `<tr>${cell.repeat(cols)}</tr>`).join('')}</table><p><br></p>`;
  editor.insertHtml(html);
}
export async function insertTablePrompt() {
  const rows = el('input', { class: 'sel', type: 'number', value: '3', min: '1', max: '30', style: { width: '80px' } });
  const cols = el('input', { class: 'sel', type: 'number', value: '3', min: '1', max: '12', style: { width: '80px' } });
  dialog({
    title: 'Insert table',
    body: el('div', { class: 'grid2' },
      el('div', { class: 'field' }, el('label', {}, 'Rows'), rows),
      el('div', { class: 'field' }, el('label', {}, 'Columns'), cols)),
    actions: [{ label: 'Cancel' }, { label: 'Insert', kind: 'primary', onClick: () => insertTable(+rows.value || 3, +cols.value || 3) }],
  });
}
export function insertRule() { editor.insertHtml('<hr>'); }
export function insertDate() { editor.insertHtml(new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })); }
export function insertTime() { editor.insertHtml(new Date().toLocaleTimeString()); }
export function insertPageBreak() { editor.insertPageBreak(); }
export function insertSymbol() {
  const chars = '→ ← ↑ ↓ ⇒ ⇔ ± × ÷ ≈ ≠ ≤ ≥ ∞ ∑ ∏ √ ∫ ∂ ° µ α β γ δ θ λ π σ φ ω • ‣ – — “ ” ‘ ’ € £ ¥ ₹ ৳ © ® ™ § ¶ ✓ ✗ ★ ☆ ♥ ☺'.split(' ');
  const grid = el('div', { class: 'symbol-grid' });
  const d = dialog({ title: 'Insert symbol', body: grid });
  for (const c of chars) grid.append(el('button', { class: 'sym', text: c, onclick: () => { editor.insertHtml(c); d.close('pick'); } }));
}

/* ---------------------------------- view ----------------------------------- */
export function setTheme(t) { settings.set('theme', t); }
export function cycleTheme() {
  const order = ['light', 'dark', 'sepia', 'contrast', 'system'];
  const cur = settings.get('theme');
  settings.set('theme', order[(order.indexOf(cur) + 1) % order.length]);
  toast('Theme: ' + settings.get('theme'));
}
export function setZoom(z) { editor.setZoom(z); }
export function zoomIn() { editor.zoomBy(settings.get('zoomStep')); }
export function zoomOut() { editor.zoomBy(-settings.get('zoomStep')); }
export function toggleSidebar() { document.getElementById('sidebar')?.classList.toggle('open'); }
export function togglePanel(which) { document.dispatchEvent(new CustomEvent('dp:panel', { detail: { which } })); }
export function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => toast('Fullscreen was blocked', 'warn'));
}
export function setMode(mode) {
  ink.setMode(mode);
  store.doc.mode = mode;
  store.touch();
}
export function toggleMode() { setMode(ink.mode === 'ink' ? 'text' : 'ink'); }

/* -------------------------------- page setup -------------------------------- */
export function pageSetup() {
  const L = store.doc.layout;
  const size = el('select', { class: 'sel' }, ...Object.entries(PAGE_SIZES).map(([k, v]) => el('option', { value: k, selected: k === L.pageSize }, v.label)));
  const orient = el('select', { class: 'sel' },
    el('option', { value: 'portrait', selected: L.orientation === 'portrait' }, 'Portrait'),
    el('option', { value: 'landscape', selected: L.orientation === 'landscape' }, 'Landscape'));
  const paper = el('select', { class: 'sel' }, ...[['blank', 'Blank'], ['ruled', 'Ruled lines'], ['grid', 'Grid'], ['dots', 'Dot grid'], ['cornell', 'Cornell notes'], ['music', 'Music staves'], ['iso', 'Isometric']]
    .map(([v, t]) => el('option', { value: v, selected: L.paper === v }, t)));
  const margin = el('input', { class: 'sel', type: 'number', min: '0', max: '200', value: String(L.margin) });
  const rule = el('input', { class: 'sel', type: 'number', min: '12', max: '80', value: String(L.ruleSpacing || 32) });
  dialog({
    title: 'Page setup',
    body: el('div', { class: 'grid2' },
      el('div', { class: 'field' }, el('label', {}, 'Paper size'), size),
      el('div', { class: 'field' }, el('label', {}, 'Orientation'), orient),
      el('div', { class: 'field' }, el('label', {}, 'Paper style'), paper),
      el('div', { class: 'field' }, el('label', {}, 'Margin (px)'), margin),
      el('div', { class: 'field' }, el('label', {}, 'Line spacing (px)'), rule),
      el('div', { class: 'hint', text: 'Applies to this document. Set the defaults for new documents in Settings.' })),
    actions: [{ label: 'Cancel' }, {
      label: 'Apply', kind: 'primary', onClick: () => {
        store.snapshot('page setup');
        Object.assign(store.doc.layout, {
          pageSize: size.value, orientation: orient.value, paper: paper.value,
          margin: +margin.value || 0, ruleSpacing: +rule.value || 32,
        });
        store.touch(); editor.render();
      },
    }],
  });
}

/* --------------------------------- pages ----------------------------------- */
export function addPage() { store.addPage(editor.active + 1); }
export function deletePage() {
  if (!store.deletePage(editor.active)) toast('A document needs at least one page', 'warn');
}
export function duplicatePage() { store.duplicatePage(editor.active); }
export function movePage(dir) { store.movePage(editor.active, editor.active + dir); }

/* ---------------------------------- ink ------------------------------------ */
export function setTool(t) { setMode('ink'); ink.setTool(t); }
export function inkOp(op, ...args) {
  const l = ink.activeLayer();
  if (!l) return;
  if (typeof l[op] === 'function') l[op](...args);
}
export function clearInk() { if (!inkLayerHas()) return toast('Nothing drawn on this page'); inkOp('clearInk'); }
function inkLayerHas() { const l = ink.activeLayer(); return l && l.strokes.length; }

/* --------------------------------- tools ----------------------------------- */
export function wordCount() {
  const s = editor.stats();
  dialog({
    title: 'Word count',
    body: el('div', { class: 'kv' },
      ...[['Words', s.words], ['Characters', s.chars], ['Pages', s.pages], ['Ink strokes', s.strokes], ['Reading time', s.minutes + ' min']]
        .map(([k, v]) => el('div', { class: 'kv-row' }, el('span', { text: k }), el('strong', { text: String(v) })))),
  });
}
export function toggleSpellcheck() { settings.set('spellcheck', !settings.get('spellcheck')); }

export async function findReplace() {
  const find = el('input', { class: 'sel', placeholder: 'Find' });
  const rep = el('input', { class: 'sel', placeholder: 'Replace with' });
  const count = el('div', { class: 'hint' });
  const run = (all) => {
    const q = find.value;
    if (!q) return;
    store.snapshot('replace');
    let n = 0;
    const needle = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(needle, all ? 'gi' : 'i');
    for (const p of store.doc.pages) {
      // only touch text nodes, so tags and inline styling survive
      const host = document.createElement('div');
      host.innerHTML = p.html || '';
      const walk = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walk.nextNode()) nodes.push(walk.currentNode);
      for (const t of nodes) {
        if (!re.test(t.nodeValue)) continue;
        t.nodeValue = t.nodeValue.replace(all ? new RegExp(needle, 'gi') : re, () => { n++; return rep.value; });
        if (!all && n) break;
      }
      p.html = host.innerHTML;
      if (!all && n) break;
    }
    store.touch(); editor.render();
    count.textContent = n ? `Replaced ${n} occurrence${n === 1 ? '' : 's'}.` : 'No match found.';
  };
  dialog({
    title: 'Find and replace',
    body: el('div', {}, el('div', { class: 'field' }, el('label', {}, 'Find'), find), el('div', { class: 'field' }, el('label', {}, 'Replace'), rep), count),
    actions: [{ label: 'Close' }, { label: 'Replace once', onClick: () => { run(false); return true; } }, { label: 'Replace all', kind: 'primary', onClick: () => { run(true); return true; } }],
  });
  find.focus();
}

/* ------------------------------ command list ------------------------------- */
/* Used by the command palette and the shortcut table. */
export function commandList() {
  const C = (label, run, opts = {}) => ({ label, run, ...opts });
  return [
    C('Home — recent files and templates', showHome, { group: 'Go', icon: '🏠' }),
    C('New blank document', () => newDoc('blank'), { group: 'File', icon: '📄', key: 'Ctrl+Alt+N' }),
    ...TEMPLATES.map(t => C('New from template: ' + t.name, () => newDoc(t.id), { group: 'File', icon: t.icon })),
    C('Open file from this device…', importFiles, { group: 'File', icon: '📂', key: 'Ctrl+O' }),
    C('Save', saveDoc, { group: 'File', icon: '💾', key: 'Ctrl+S' }),
    C('Rename document', renameDoc, { group: 'File', icon: '✏️' }),
    C('Print', printDoc, { group: 'File', icon: '🖨', key: 'Ctrl+P' }),
    C('Convert documents…', openConverter, { group: 'File', icon: '🔄' }),
    ...EXPORT_TARGETS.map(([v, t]) => C('Export as ' + t, () => doExport(v), { group: 'File', icon: '⤓' })),
    C('Page setup', pageSetup, { group: 'File', icon: '📐' }),

    C('Undo', undo, { group: 'Edit', icon: '↶', key: 'Ctrl+Z' }),
    C('Redo', redo, { group: 'Edit', icon: '↷', key: 'Ctrl+Y' }),
    C('Find and replace', findReplace, { group: 'Edit', icon: '🔍', key: 'Ctrl+H' }),
    C('Clear formatting', clearFormatting, { group: 'Format', icon: '🧹' }),
    C('Bold', () => fmt('bold'), { group: 'Format', icon: 'B', key: 'Ctrl+B' }),
    C('Italic', () => fmt('italic'), { group: 'Format', icon: 'I', key: 'Ctrl+I' }),
    C('Underline', () => fmt('underline'), { group: 'Format', icon: 'U', key: 'Ctrl+U' }),
    C('Bulleted list', () => fmt('insertUnorderedList'), { group: 'Format', icon: '•' }),
    C('Numbered list', () => fmt('insertOrderedList'), { group: 'Format', icon: '1.' }),

    C('Insert image', insertImage, { group: 'Insert', icon: '🖼' }),
    C('Insert table', insertTablePrompt, { group: 'Insert', icon: '▦' }),
    C('Insert link', insertLink, { group: 'Insert', icon: '🔗', key: 'Ctrl+K' }),
    C('Insert symbol', insertSymbol, { group: 'Insert', icon: 'Ω' }),
    C('Insert page break', insertPageBreak, { group: 'Insert', icon: '⤓', key: 'Ctrl+Enter' }),
    C('Insert date', insertDate, { group: 'Insert', icon: '📅' }),

    C('Switch between typing and drawing', toggleMode, { group: 'Draw', icon: '✎', key: 'Ctrl+Shift+D' }),
    C('Pen', () => setTool('draw'), { group: 'Draw', icon: '🖊', key: 'B' }),
    C('Eraser', () => setTool('eraser'), { group: 'Draw', icon: '🧽', key: 'E' }),
    C('Select ink', () => setTool('select'), { group: 'Draw', icon: '⬚', key: 'V' }),
    C('Lasso', () => setTool('lasso'), { group: 'Draw', icon: '✧', key: 'L' }),
    C('Crop ink', () => setTool('crop'), { group: 'Draw', icon: '⬓', key: 'C' }),
    C('Eyedropper', () => setTool('eyedropper'), { group: 'Draw', icon: '💧', key: 'I' }),
    C('Tidy up handwriting on this page', () => inkOp('rewriteSelection', 75), { group: 'Draw', icon: '✍️' }),
    C('Smooth selected ink', () => inkOp('smoothSelection', .7), { group: 'Draw', icon: '〜' }),
    C('Snap selection to a clean shape', () => inkOp('shapifySelection'), { group: 'Draw', icon: '⬡' }),
    C('Clear all ink on this page', clearInk, { group: 'Draw', icon: '🗑' }),
    C('Brush library', () => togglePanel('brushes'), { group: 'Draw', icon: '🖌' }),
    C('Colours', () => togglePanel('colors'), { group: 'Draw', icon: '🎨' }),

    C('Zoom in', zoomIn, { group: 'View', icon: '＋', key: 'Ctrl+=' }),
    C('Zoom out', zoomOut, { group: 'View', icon: '－', key: 'Ctrl+-' }),
    C('Fit width', () => editor.fitWidth(), { group: 'View', icon: '↔' }),
    C('Fit page', () => editor.fitPage(), { group: 'View', icon: '⛶' }),
    C('Cycle theme', cycleTheme, { group: 'View', icon: '◐' }),
    C('Light mode', () => setTheme('light'), { group: 'View', icon: '☀' }),
    C('Dark mode', () => setTheme('dark'), { group: 'View', icon: '🌙' }),
    C('Fullscreen', toggleFullscreen, { group: 'View', icon: '⛶', key: 'F11' }),
    C('Word count', wordCount, { group: 'Tools', icon: '🔢' }),
    C('Review grammar and spelling', () => import('./grammar.js').then(g => g.openReview()), { group: 'Tools', icon: '✎', key: 'F7' }),
    C('Toggle grammar check', () => import('./grammar.js').then(g => g.toggleGrammar()), { group: 'Tools', icon: '✓' }),
    C('Settings', () => togglePanel('settings'), { group: 'Tools', icon: '⚙', key: 'Ctrl+,' }),
    C('Keyboard shortcuts', showShortcuts, { group: 'Help', icon: '⌨' }),
    C('About Driftpage', showAbout, { group: 'Help', icon: 'ℹ️' }),
  ];
}

export function showShortcuts() {
  const rows = [
    ['Ctrl+S', 'Save'], ['Ctrl+O', 'Open a file'], ['Ctrl+P', 'Print'],
    ['Ctrl+Z / Ctrl+Y', 'Undo / redo'], ['Ctrl+K', 'Command palette'], ['Ctrl+H', 'Find and replace'],
    ['Ctrl+B / I / U', 'Bold / italic / underline'], ['Ctrl+Enter', 'Page break'],
    ['Ctrl+Shift+D', 'Typing ↔ drawing'], ['Ctrl+= / Ctrl+-', 'Zoom'],
    ['B / E / V / L', 'Pen / eraser / select / lasso'], ['C / I / G', 'Crop / eyedropper / fill'],
    ['[ / ]', 'Brush smaller / larger'], ['1…9', 'Pick a favourite brush'],
    ['Alt+drag', 'Pan the page'], ['Delete', 'Delete selected ink'],
    ['Ctrl+D', 'Duplicate selected ink'], ['Arrow keys', 'Nudge selection'],
  ];
  dialog({
    title: 'Keyboard shortcuts',
    body: el('div', { class: 'kv' }, ...rows.map(([k, v]) => el('div', { class: 'kv-row' }, el('kbd', { text: k }), el('span', { text: v })))),
    wide: true,
  });
}
export function showAbout() {
  dialog({
    title: 'Driftpage',
    body: el('div', {},
      el('p', { text: 'A writing and drawing workspace that runs entirely in your browser. Documents, journals, notebooks and sketches live side by side, and nothing leaves this device.' }),
      el('p', { class: 'hint', text: 'Version 2.0 · offline-capable · installable as an app' })),
  });
}
