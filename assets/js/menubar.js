/* Driftpage — the top chrome: a Word/Google-Docs style menu bar with everything
   sorted into menus, and one formatting toolbar underneath it.

   Tool-specific things (crop, lasso, brush options…) deliberately do NOT live up
   here — they belong to the drawing rails around the page. */

import { $, el, clamp, debounce } from './util.js';
import { settings, ALL_FONTS, FONT_GROUPS, FONT_SIZES, PAGE_SIZES } from './settings.js';
import { store, TEMPLATES } from './store.js';
import { editor } from './editor.js';
import { ink, SHAPES } from './ink.js';
import { menu, attachMenu, popover, closeMenus } from './menus.js';
import { palette, toast } from './ui.js';
import { EXPORT_TARGETS } from './files.js';
import { PALETTES } from './settings.js';
import { swatchColor } from './inkcolor.js';
import * as A from './actions.js';
import { toggleGrammar, openReview } from './grammar.js';

let bar, toolbar, titleInput, saveState;

/* ================================ menu data ================================= */
function fileMenu() {
  return [
    { label: 'New', icon: '📄', submenu: () => [
      { label: 'Blank document', onClick: () => A.newDoc('blank') },
      '-',
      { heading: 'From a template' },
      ...TEMPLATES.filter(t => t.id !== 'blank').map(t => ({ label: t.name, icon: t.icon, onClick: () => A.newDoc(t.id) })),
    ] },
    { label: 'Home — recents and templates', icon: '🏠', onClick: A.showHome },
    { label: 'Open file from this device…', icon: '📂', key: 'Ctrl+O', onClick: A.importFiles },
    '-',
    { label: 'Save', icon: '💾', key: 'Ctrl+S', onClick: A.saveDoc },
    { label: 'Rename…', icon: '✏️', onClick: A.renameDoc },
    { label: 'Make a copy', icon: '⧉', onClick: async () => { const c = await store.duplicate(store.doc.id); if (c) { await A.openDoc(c.id); toast('Copy created', 'ok'); } } },
    { label: 'Move to bin', icon: '🗑', onClick: () => A.deleteDoc() },
    '-',
    { label: 'Download as', icon: '⤓', submenu: () => EXPORT_TARGETS.map(([v, t]) => ({ label: t, onClick: () => A.doExport(v) })) },
    { label: 'Convert documents…', icon: '🔄', onClick: A.openConverter },
    '-',
    { label: 'Page setup…', icon: '📐', onClick: A.pageSetup },
    { label: 'Print', icon: '🖨', key: 'Ctrl+P', onClick: A.printDoc },
  ];
}
function editMenu() {
  return [
    { label: 'Undo', icon: '↶', key: 'Ctrl+Z', disabled: !store.canUndo(), onClick: A.undo },
    { label: 'Redo', icon: '↷', key: 'Ctrl+Y', disabled: !store.canRedo(), onClick: A.redo },
    '-',
    { label: 'Cut', key: 'Ctrl+X', onClick: () => A.fmt('cut') },
    { label: 'Copy', key: 'Ctrl+C', onClick: () => A.fmt('copy') },
    { label: 'Paste', key: 'Ctrl+V', onClick: () => A.fmt('paste') },
    { label: 'Select all', key: 'Ctrl+A', onClick: () => A.fmt('selectAll') },
    '-',
    { label: 'Find and replace…', icon: '🔍', key: 'Ctrl+H', onClick: A.findReplace },
    '-',
    { heading: 'Ink on this page' },
    { label: 'Select all ink', onClick: () => { A.setMode('ink'); A.inkOp('selectAll'); } },
    { label: 'Duplicate selection', key: 'Ctrl+D', onClick: () => A.inkOp('duplicateSelection') },
    { label: 'Delete selection', key: 'Del', onClick: () => A.inkOp('deleteSelection') },
    { label: 'Clear all ink on this page', onClick: A.clearInk },
  ];
}
function viewMenu() {
  const z = editor.zoom;
  return [
    { label: 'Mode', icon: '◰', submenu: () => [
      { label: 'Typing', checked: ink.mode === 'text', onClick: () => A.setMode('text') },
      { label: 'Drawing', checked: ink.mode === 'ink', onClick: () => A.setMode('ink') },
    ] },
    { label: 'Whiteboard (infinite canvas)', icon: '🧑‍🏫', onClick: () => { location.href = './whiteboard.html'; } },
    '-',
    { label: 'Zoom', icon: '🔍', submenu: () => [
      ...[50, 75, 90, 100, 125, 150, 200, 300].map(v => ({ label: v + '%', checked: z === v, onClick: () => A.setZoom(v) })),
      '-',
      { label: 'Fit width', onClick: () => editor.fitWidth() },
      { label: 'Fit page', onClick: () => editor.fitPage() },
    ] },
    { label: 'Theme', icon: '◐', submenu: () => [
      { label: 'Follow the system', checked: settings.get('theme') === 'system', onClick: () => A.setTheme('system') },
      { label: 'Light', checked: settings.get('theme') === 'light', onClick: () => A.setTheme('light') },
      { label: 'Dark', checked: settings.get('theme') === 'dark', onClick: () => A.setTheme('dark') },
      { label: 'Sepia', checked: settings.get('theme') === 'sepia', onClick: () => A.setTheme('sepia') },
      { label: 'High contrast', checked: settings.get('theme') === 'contrast', onClick: () => A.setTheme('contrast') },
      '-',
      { label: 'Dark paper in dark mode', checked: settings.get('darkPaper'), onClick: () => settings.set('darkPaper', !settings.get('darkPaper')) },
      { label: 'Ink follows the theme', checked: settings.get('inkAdapts'), onClick: () => settings.set('inkAdapts', !settings.get('inkAdapts')) },
    ] },
    '-',
    { label: 'Page thumbnails', checked: document.getElementById('sidebar')?.classList.contains('open'), onClick: A.toggleSidebar },
    { label: 'Drawing rails', checked: document.documentElement.dataset.rails !== 'off', onClick: () => toggleRails() },
    { label: 'Rulers', checked: settings.get('showRulers'), onClick: () => settings.set('showRulers', !settings.get('showRulers')) },
    { label: 'Status bar', checked: settings.get('showStatusBar'), onClick: () => settings.set('showStatusBar', !settings.get('showStatusBar')) },
    '-',
    { label: 'Compact layout', checked: settings.get('density') === 'compact', onClick: () => settings.set('density', settings.get('density') === 'compact' ? 'cozy' : 'compact') },
    { label: 'Reduce motion', checked: settings.get('reduceMotion'), onClick: () => settings.set('reduceMotion', !settings.get('reduceMotion')) },
    { label: 'Fullscreen', key: 'F11', onClick: A.toggleFullscreen },
  ];
}
function insertMenu() {
  return [
    { label: 'Image…', icon: '🖼', onClick: A.insertImage },
    { label: 'Table…', icon: '▦', onClick: A.insertTablePrompt },
    { label: 'Link…', icon: '🔗', key: 'Ctrl+K', onClick: A.insertLink },
    { label: 'Symbol…', icon: 'Ω', onClick: A.insertSymbol },
    { label: 'Horizontal line', icon: '―', onClick: A.insertRule },
    '-',
    { label: 'Date', icon: '📅', onClick: A.insertDate },
    { label: 'Time', icon: '🕒', onClick: A.insertTime },
    '-',
    { label: 'Page', icon: '📄', submenu: () => [
      { label: 'Page break here', key: 'Ctrl+Enter', onClick: A.insertPageBreak },
      { label: 'Add page at the end', onClick: () => store.addPage() },
      { label: 'Duplicate this page', onClick: A.duplicatePage },
      { label: 'Delete this page', onClick: A.deletePage },
      '-',
      { label: 'Move page up', onClick: () => A.movePage(-1) },
      { label: 'Move page down', onClick: () => A.movePage(1) },
    ] },
    { label: 'Shape', icon: '⬡', submenu: () => SHAPES.map(([k, label, icon]) => ({ label, icon, onClick: () => A.setTool('shape:' + k) })) },
  ];
}
function formatMenu() {
  return [
    { label: 'Text', icon: 'A', submenu: () => [
      { label: 'Bold', key: 'Ctrl+B', checked: editor.queryState('bold'), onClick: () => A.fmt('bold') },
      { label: 'Italic', key: 'Ctrl+I', checked: editor.queryState('italic'), onClick: () => A.fmt('italic') },
      { label: 'Underline', key: 'Ctrl+U', checked: editor.queryState('underline'), onClick: () => A.fmt('underline') },
      { label: 'Strikethrough', checked: editor.queryState('strikeThrough'), onClick: () => A.fmt('strikeThrough') },
      { label: 'Superscript', onClick: () => A.fmt('superscript') },
      { label: 'Subscript', onClick: () => A.fmt('subscript') },
    ] },
    { label: 'Paragraph styles', icon: '¶', submenu: () => [
      { label: 'Normal text', onClick: () => A.setBlock('p') },
      { label: 'Title', onClick: () => A.setBlock('h1') },
      { label: 'Heading 1', onClick: () => A.setBlock('h2') },
      { label: 'Heading 2', onClick: () => A.setBlock('h3') },
      { label: 'Heading 3', onClick: () => A.setBlock('h4') },
      { label: 'Quote', onClick: () => A.setBlock('blockquote') },
      { label: 'Code block', onClick: () => A.setBlock('pre') },
    ] },
    { label: 'Align', icon: '≡', submenu: () => [
      { label: 'Left', onClick: () => A.fmt('justifyLeft') },
      { label: 'Centre', onClick: () => A.fmt('justifyCenter') },
      { label: 'Right', onClick: () => A.fmt('justifyRight') },
      { label: 'Justified', onClick: () => A.fmt('justifyFull') },
    ] },
    { label: 'Line spacing', icon: '↕', submenu: () => [1, 1.15, 1.5, 1.6, 2, 2.5].map(v => ({
      label: String(v), checked: (store.doc.style.lineHeight || 1.6) === v,
      onClick: () => { store.doc.style.lineHeight = v; store.touch(); editor.applyStyle(); },
    })) },
    { label: 'Lists', icon: '•', submenu: () => [
      { label: 'Bulleted list', onClick: () => A.fmt('insertUnorderedList') },
      { label: 'Numbered list', onClick: () => A.fmt('insertOrderedList') },
      '-',
      { label: 'Increase indent', onClick: () => A.fmt('indent') },
      { label: 'Decrease indent', onClick: () => A.fmt('outdent') },
    ] },
    '-',
    { label: 'Paper style', icon: '▦', submenu: () => [['blank', 'Blank'], ['ruled', 'Ruled lines'], ['grid', 'Grid'], ['dots', 'Dot grid'], ['cornell', 'Cornell notes'], ['music', 'Music staves'], ['iso', 'Isometric']]
      .map(([v, t]) => ({ label: t, checked: store.doc.layout.paper === v, onClick: () => { store.doc.layout.paper = v; store.touch(); editor.render(); } })) },
    { label: 'Page setup…', icon: '📐', onClick: A.pageSetup },
    '-',
    { label: 'Clear formatting', icon: '🧹', onClick: A.clearFormatting },
  ];
}
function drawMenu() {
  const s = settings.all;
  return [
    { label: ink.mode === 'ink' ? 'Back to typing' : 'Start drawing', icon: '✎', key: 'Ctrl+Shift+D', onClick: A.toggleMode },
    '-',
    { label: 'Tools', icon: '🛠', submenu: () => [
      { label: 'Pen', key: 'B', checked: ink.tool === 'draw', onClick: () => A.setTool('draw') },
      { label: 'Eraser', key: 'E', checked: ink.tool === 'eraser', onClick: () => A.setTool('eraser') },
      { label: 'Select', key: 'V', checked: ink.tool === 'select', onClick: () => A.setTool('select') },
      { label: 'Lasso', key: 'L', checked: ink.tool === 'lasso', onClick: () => A.setTool('lasso') },
      { label: 'Move', key: 'M', checked: ink.tool === 'move', onClick: () => A.setTool('move') },
      { label: 'Crop', key: 'C', checked: ink.tool === 'crop', onClick: () => A.setTool('crop') },
      { label: 'Fill a shape', key: 'G', checked: ink.tool === 'fill', onClick: () => A.setTool('fill') },
      { label: 'Pick a colour', key: 'I', checked: ink.tool === 'eyedropper', onClick: () => A.setTool('eyedropper') },
    ] },
    { label: 'Brush library…', icon: '🖌', onClick: () => A.togglePanel('brushes') },
    { label: 'Colours…', icon: '🎨', onClick: () => A.togglePanel('colors') },
    '-',
    { heading: 'Assistance' },
    { label: 'Shape assist', icon: '⬡', submenu: () => assistSub('shapeAssist', 'Straightens lines and closes circles when you lift the pen.') },
    { label: 'Handwriting assist', icon: '✍️', submenu: () => assistSub('handwritingAssist', 'Cleans up wobble in your writing.') },
    { label: 'Baseline straightening', icon: '📏', submenu: () => assistSub('handwritingBaseline', 'Keeps a line of writing from sloping downhill.') },
    { label: 'Live smoothing', icon: '〜', submenu: () => assistSub('liveSmoothing', 'Smooths the line while the pen is moving.') },
    '-',
    { label: 'Tidy up handwriting now', icon: '✨', onClick: () => { A.inkOp('rewriteSelection', 75); toast('Handwriting tidied'); } },
    { label: 'Smooth selected ink', onClick: () => A.inkOp('smoothSelection', .7) },
    { label: 'Snap selection to a shape', onClick: () => A.inkOp('shapifySelection') },
    { label: 'Straighten selection', onClick: () => A.inkOp('straightenSelection') },
    '-',
    { heading: 'Guides' },
    { label: 'Snap to grid', checked: s.snapToGrid, onClick: () => settings.set('snapToGrid', !s.snapToGrid) },
    { label: 'Symmetry', icon: '⧓', submenu: () => [['off', 'Off'], ['vertical', 'Vertical'], ['horizontal', 'Horizontal'], ['quad', 'Four-way'], ['radial', 'Radial']]
      .map(([v, t]) => ({ label: t, checked: s.symmetry === v, onClick: () => settings.set('symmetry', v) })) },
    '-',
    { heading: 'Input' },
    { label: 'Pen and mouse…', icon: '🖱', onClick: () => A.togglePanel('input') },
    { label: 'Mouse draws as a pen', checked: s.mouseDraws, onClick: () => settings.set('mouseDraws', !s.mouseDraws) },
    { label: 'Finger drawing', checked: s.touchDraws, onClick: () => settings.set('touchDraws', !s.touchDraws) },
    { label: 'Palm rejection', checked: s.palmRejection, onClick: () => settings.set('palmRejection', !s.palmRejection) },
  ];
}
function assistSub(key, hint) {
  const cur = settings.get(key);
  const levels = [['Off', 0], ['Gentle', 25], ['Medium', 50], ['Strong', 75], ['Maximum', 100]];
  const slider = el('div', { class: 'menu-slider' },
    el('div', { class: 'hint', text: hint }),
    el('input', {
      type: 'range', min: '0', max: '100', step: '5', value: String(cur),
      oninput: (e) => { settings.set(key, +e.target.value); const o = e.target.parentElement.querySelector('.val'); if (o) o.textContent = e.target.value + '%'; },
    }),
    el('div', { class: 'val', text: cur + '%' }));
  return [
    { custom: slider },
    '-',
    ...levels.map(([label, v]) => ({ label, checked: Math.abs(cur - v) < 6, onClick: () => settings.set(key, v) })),
  ];
}
function toolsMenu() {
  return [
    { label: 'Word count', icon: '🔢', onClick: A.wordCount },
    { label: 'Spellcheck', checked: settings.get('spellcheck'), onClick: A.toggleSpellcheck },
    { label: 'Grammar check', checked: settings.get('grammar'), onClick: toggleGrammar },
    { label: 'Review grammar…', icon: '✎', key: 'F7', onClick: openReview },
    '-',
    { label: 'Command palette', icon: '⌘', key: 'Ctrl+K', onClick: openPalette },
    { label: 'Settings…', icon: '⚙', key: 'Ctrl+,', onClick: () => A.togglePanel('settings') },
    '-',
    { label: 'Autosave', checked: settings.get('autosave'), onClick: () => settings.set('autosave', !settings.get('autosave')) },
    { label: 'Export my settings', onClick: () => {
      const blob = new Blob([settings.export()], { type: 'application/json' });
      const a = el('a', { href: URL.createObjectURL(blob), download: 'driftpage-settings.json' });
      document.body.append(a); a.click(); a.remove();
    } },
  ];
}
function helpMenu() {
  return [
    { label: 'Keyboard shortcuts', icon: '⌨', onClick: A.showShortcuts },
    { label: 'About Driftpage', icon: 'ℹ️', onClick: A.showAbout },
  ];
}

function toggleRails() {
  const r = document.documentElement;
  r.dataset.rails = r.dataset.rails === 'off' ? 'on' : 'off';
}
export function openPalette() { palette(A.commandList()); }

/* ============================== the font picker ============================= */
function fontPicker(anchor) {
  const search = el('input', { class: 'sel', placeholder: 'Search fonts…', autocomplete: 'off' });
  const list = el('div', { class: 'font-list' });
  const current = store.doc.style.fontFamily;

  const render = () => {
    const q = search.value.trim().toLowerCase();
    list.textContent = '';
    for (const g of FONT_GROUPS) {
      const hits = g.fonts.filter(([name]) => !q || name.toLowerCase().includes(q));
      if (!hits.length) continue;
      list.append(el('div', { class: 'font-group', text: g.group }));
      for (const [name, stack] of hits) {
        list.append(el('button', {
          class: 'font-item' + (stack === current ? ' on' : ''),
          style: { fontFamily: stack },
          onclick: () => {
            store.doc.style.fontFamily = stack;
            store.snapshot('font');
            editor.applyStyle();
            editor.exec('fontName', name);
            refreshToolbar();
            pop.close();
          },
        }, el('span', { class: 'fi-name', text: name }), el('span', { class: 'fi-sample', text: 'Aa ক অ' })));
      }
    }
    if (!list.children.length) list.append(el('div', { class: 'hint', style: { padding: '10px' }, text: 'No font matches that name.' }));
  };
  search.addEventListener('input', render);
  const pop = popover(anchor, el('div', { class: 'font-pop' }, search, list), { className: 'wide-pop' });
  render();
  search.focus();
  return pop;
}

/* ============================== colour picker ============================== */
export function colorPopover(anchor, { value, onPick, title = 'Colour', allowInk = true } = {}) {
  const host = el('div', { class: 'color-pop' });
  host.append(el('div', { class: 'pop-title', text: title }));

  const chips = (colors, label) => {
    const grid = el('div', { class: 'swatches' });
    for (const c of colors) {
      grid.append(el('button', {
        class: 'sw' + (c === value ? ' on' : ''), title: c,
        style: { background: c },
        onclick: () => { onPick(c); pop.close(); },
        oncontextmenu: (e) => { e.preventDefault(); settings.toggleFavoriteColor(c); toast(settings.get('favoriteColors').includes(c) ? 'Added to favourites' : 'Removed from favourites'); },
      }));
    }
    return el('div', {}, label ? el('div', { class: 'pop-sub', text: label }) : null, grid);
  };

  if (allowInk) {
    host.append(el('button', {
      class: 'pop-row' + (value === 'ink' ? ' on' : ''),
      onclick: () => { onPick('ink'); pop.close(); },
    }, el('span', { class: 'sw', style: { background: swatchColor('ink') } }), el('span', { text: 'Default ink — follows light/dark' })));
  }
  const favs = settings.get('favoriteColors');
  if (favs.length) host.append(chips(favs, 'Favourites · right-click any swatch to pin'));
  const rec = settings.get('recentColors');
  if (rec.length) host.append(chips(rec, 'Recent'));
  for (const p of PALETTES) host.append(chips(p.colors, p.name));

  const custom = el('input', { type: 'color', value: (value && value !== 'ink') ? value : '#1e88e5' });
  const hexIn = el('input', { class: 'sel hex', value: (value && value !== 'ink') ? value : '#1e88e5', maxlength: '7' });
  custom.addEventListener('input', () => { hexIn.value = custom.value; });
  hexIn.addEventListener('change', () => { if (/^#[0-9a-f]{6}$/i.test(hexIn.value)) custom.value = hexIn.value; });
  host.append(el('div', { class: 'pop-sub', text: 'Custom' }),
    el('div', { class: 'row gap' }, custom, hexIn,
      el('button', { class: 'btn primary', onclick: () => { onPick(custom.value); pop.close(); } }, 'Use')));

  const pop = popover(anchor, host, { className: 'wide-pop' });
  return pop;
}

/* ================================= building ================================ */
export function buildMenuBar(host) {
  bar = host;
  host.textContent = '';

  /* --- row 1: identity, menus, title, right-hand controls --- */
  const row1 = el('div', { class: 'bar-row chrome' });
  row1.append(
    el('button', { class: 'btn icon only-sm', title: 'Page thumbnails', onclick: A.toggleSidebar }, '☰'),
    el('button', { class: 'brand', title: 'Home', onclick: A.showHome },
      el('span', { class: 'logo', text: 'D' }), el('span', { class: 'brand-name hide-sm', text: 'Driftpage' })),
  );
  const menus = el('nav', { class: 'menus', role: 'menubar' });
  const defs = [
    ['File', fileMenu], ['Edit', editMenu], ['View', viewMenu], ['Insert', insertMenu],
    ['Format', formatMenu], ['Draw', drawMenu], ['Tools', toolsMenu], ['Help', helpMenu],
  ];
  for (const [label, build] of defs) {
    const b = el('button', { class: 'menu-btn', role: 'menuitem', text: label });
    attachMenu(b, build);
    menus.append(b);
  }
  row1.append(menus);

  titleInput = el('input', {
    class: 'doc-title', value: store.doc.name, 'aria-label': 'Document name', autocomplete: 'off',
    oninput: debounce(() => { store.doc.name = titleInput.value.trim() || 'Untitled document'; store.touch(); }, 350),
  });
  saveState = el('span', { class: 'save-state hide-sm', text: 'Ready' });
  row1.append(titleInput, el('span', { class: 'spacer' }), saveState);

  const modeBtn = el('button', { class: 'btn mode-btn', id: 'btnMode', onclick: A.toggleMode });
  const themeBtn = el('button', { class: 'btn icon', title: 'Theme', onclick: A.cycleTheme }, '◐');
  const setBtn = el('button', { class: 'btn icon', title: 'Settings', onclick: () => A.togglePanel('settings') }, '⚙');
  const palBtn = el('button', { class: 'btn icon hide-sm', title: 'Command palette (Ctrl+K)', onclick: openPalette }, '⌘');
  const installBtn = el('button', { class: 'btn primary', id: 'btnInstall', hidden: true }, '⤓ Install');
  row1.append(palBtn, modeBtn, themeBtn, setBtn, installBtn);

  /* --- row 2: the formatting toolbar --- */
  toolbar = el('div', { class: 'bar-row toolbar', id: 'toolbar' });
  host.append(row1, toolbar);
  buildToolbar();
  refreshMode();

  store.addEventListener('saved', () => { saveState.textContent = 'All changes saved'; saveState.dataset.state = 'saved'; });
  store.addEventListener('dirty', () => { saveState.textContent = 'Editing…'; saveState.dataset.state = 'dirty'; });
  store.addEventListener('saveerror', () => { saveState.textContent = 'Could not save'; saveState.dataset.state = 'error'; });
  store.addEventListener('replaced', () => { titleInput.value = store.doc.name; refreshToolbar(); });
  document.addEventListener('dp:meta', () => { titleInput.value = store.doc.name; });
  ink.addEventListener('mode', refreshMode);
  settings.onChange(() => refreshToolbar());
  editor.addEventListener('format', () => refreshToolbar());
  editor.addEventListener('active', () => refreshToolbar());
  document.addEventListener('selectionchange', debounce(() => refreshToolbar(), 180));
}

let fontBtn, sizeIn, styleBtn, zoomSel;

function buildToolbar() {
  const T = toolbar;
  T.textContent = '';
  const group = (...kids) => el('div', { class: 'tgroup' }, ...kids);
  const btn = (label, title, onclick, cls = '') =>
    el('button', { class: 'tb ' + cls, title, onclick, 'aria-label': title }, label);

  /* history + print + clear */
  T.append(group(
    btn('↶', 'Undo (Ctrl+Z)', A.undo, 'undoBtn'),
    btn('↷', 'Redo (Ctrl+Y)', A.redo, 'redoBtn'),
    btn('🖨', 'Print (Ctrl+P)', A.printDoc),
    btn('🧹', 'Clear formatting', A.clearFormatting),
  ));

  /* zoom */
  zoomSel = el('select', { class: 'tb sel zoom', title: 'Zoom', onchange: (e) => {
    const v = e.target.value;
    if (v === 'width') editor.fitWidth();
    else if (v === 'page') editor.fitPage();
    else A.setZoom(+v);
  } },
    ...[50, 75, 90, 100, 125, 150, 200].map(v => el('option', { value: String(v), selected: v === editor.zoom }, v + '%')),
    el('option', { value: 'width' }, 'Fit width'),
    el('option', { value: 'page' }, 'Fit page'));
  T.append(group(zoomSel));

  /* paragraph style */
  styleBtn = el('button', { class: 'tb wide', title: 'Paragraph style' }, 'Normal text');
  attachMenu(styleBtn, () => [
    { label: 'Normal text', onClick: () => A.setBlock('p') },
    { label: 'Title', onClick: () => A.setBlock('h1') },
    { label: 'Heading 1', onClick: () => A.setBlock('h2') },
    { label: 'Heading 2', onClick: () => A.setBlock('h3') },
    { label: 'Heading 3', onClick: () => A.setBlock('h4') },
    { label: 'Quote', onClick: () => A.setBlock('blockquote') },
    { label: 'Code', onClick: () => A.setBlock('pre') },
  ]);

  /* font family + size */
  fontBtn = el('button', { class: 'tb wide font-btn', title: 'Font' }, 'Inter');
  fontBtn.addEventListener('click', () => fontPicker(fontBtn));

  sizeIn = el('input', { class: 'tb size', type: 'text', value: String(store.doc.style.fontSize || 16), title: 'Font size', inputmode: 'decimal' });
  const applySize = (v) => {
    const n = clamp(parseFloat(v) || 16, 4, 400);
    store.doc.style.fontSize = n;
    store.snapshot('font size');
    editor.applyStyle();
    sizeIn.value = String(n);
  };
  sizeIn.addEventListener('change', () => applySize(sizeIn.value));
  sizeIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); applySize(sizeIn.value); } });
  const sizeMenuBtn = el('button', { class: 'tb narrow', title: 'Pick a size' }, '▾');
  attachMenu(sizeMenuBtn, () => FONT_SIZES.map(v => ({ label: String(v), checked: (store.doc.style.fontSize || 16) === v, onClick: () => applySize(v) })));
  T.append(group(styleBtn), group(fontBtn,
    btn('－', 'Smaller', () => applySize((parseFloat(sizeIn.value) || 16) - 1), 'narrow'),
    sizeIn,
    btn('＋', 'Larger', () => applySize((parseFloat(sizeIn.value) || 16) + 1), 'narrow'),
    sizeMenuBtn));

  /* character formatting */
  const bBtn = btn('B', 'Bold (Ctrl+B)', () => { A.fmt('bold'); refreshToolbar(); }, 'b');
  const iBtn = btn('I', 'Italic (Ctrl+I)', () => { A.fmt('italic'); refreshToolbar(); }, 'i');
  const uBtn = btn('U', 'Underline (Ctrl+U)', () => { A.fmt('underline'); refreshToolbar(); }, 'u');
  const sBtn = btn('S', 'Strikethrough', () => { A.fmt('strikeThrough'); refreshToolbar(); }, 's');
  const textColorBtn = el('button', { class: 'tb color-btn', title: 'Text colour' },
    el('span', { text: 'A' }), el('span', { class: 'color-bar', id: 'textColorBar' }));
  textColorBtn.addEventListener('click', () => colorPopover(textColorBtn, {
    title: 'Text colour', allowInk: false,
    onPick: (c) => { document.getElementById('textColorBar').style.background = c; A.fmt('foreColor', c); },
  }));
  const hiliteBtn = el('button', { class: 'tb color-btn', title: 'Highlight colour' },
    el('span', { text: '🖍' }), el('span', { class: 'color-bar', id: 'hiliteBar', style: { background: '#ffd84d' } }));
  hiliteBtn.addEventListener('click', () => colorPopover(hiliteBtn, {
    title: 'Highlight', allowInk: false,
    onPick: (c) => { document.getElementById('hiliteBar').style.background = c; A.fmt('hiliteColor', c) || A.fmt('backColor', c); },
  }));
  T.append(group(bBtn, iBtn, uBtn, sBtn, textColorBtn, hiliteBtn));

  /* paragraph controls */
  const alignBtn = el('button', { class: 'tb', title: 'Align' }, '≡');
  attachMenu(alignBtn, () => [
    { label: 'Left', onClick: () => A.fmt('justifyLeft') },
    { label: 'Centre', onClick: () => A.fmt('justifyCenter') },
    { label: 'Right', onClick: () => A.fmt('justifyRight') },
    { label: 'Justified', onClick: () => A.fmt('justifyFull') },
  ]);
  const spacingBtn = el('button', { class: 'tb', title: 'Line spacing' }, '↕');
  attachMenu(spacingBtn, () => [1, 1.15, 1.5, 1.6, 2, 2.5].map(v => ({
    label: String(v), checked: (store.doc.style.lineHeight || 1.6) === v,
    onClick: () => { store.doc.style.lineHeight = v; store.touch(); editor.applyStyle(); },
  })));
  T.append(group(
    alignBtn, spacingBtn,
    btn('•', 'Bulleted list', () => A.fmt('insertUnorderedList')),
    btn('1.', 'Numbered list', () => A.fmt('insertOrderedList')),
    btn('⇤', 'Decrease indent', () => A.fmt('outdent')),
    btn('⇥', 'Increase indent', () => A.fmt('indent')),
  ));

  /* insert shortcuts */
  T.append(group(
    btn('🔗', 'Insert link (Ctrl+K)', A.insertLink),
    btn('🖼', 'Insert image', A.insertImage),
    btn('▦', 'Insert table', A.insertTablePrompt),
    btn('Ω', 'Insert symbol', A.insertSymbol),
  ));

  /* the one drawing control that belongs up here: the mode switch */
  const drawBtn = el('button', { class: 'tb accent', title: 'Typing ↔ drawing (Ctrl+Shift+D)', onclick: A.toggleMode }, '✎ Draw');
  drawBtn.id = 'tbDraw';
  T.append(el('span', { class: 'spacer' }), group(drawBtn));
  refreshToolbar();
}

export function refreshToolbar() {
  if (!toolbar) return;
  const st = (cls, cmd) => {
    const n = toolbar.querySelector('.tb.' + cls);
    if (n) n.classList.toggle('on', editor.queryState(cmd));
  };
  st('b', 'bold'); st('i', 'italic'); st('u', 'underline'); st('s', 'strikeThrough');
  const u = toolbar.querySelector('.undoBtn'), r = toolbar.querySelector('.redoBtn');
  if (u) u.disabled = !store.canUndo();
  if (r) r.disabled = !store.canRedo();
  if (sizeIn) sizeIn.value = String(store.doc.style.fontSize || 16);
  if (zoomSel) {
    const v = String(editor.zoom);
    let opt = [...zoomSel.options].find(o => o.value === v);
    if (!opt) {
      // a fitted zoom lands on an arbitrary number; show it rather than lying
      let custom = zoomSel.querySelector('option[data-custom]');
      if (!custom) { custom = el('option', { 'data-custom': '' }); zoomSel.prepend(custom); }
      custom.value = v; custom.textContent = v + '%';
      opt = custom;
    }
    zoomSel.value = opt.value;
  }
  if (fontBtn) {
    const stack = store.doc.style.fontFamily;
    const hit = ALL_FONTS.find(f => f.stack === stack);
    fontBtn.textContent = hit ? hit.name : (stack || '').split(',')[0].replace(/['"]/g, '') || 'Font';
    fontBtn.style.fontFamily = stack;
  }
  if (styleBtn) {
    const b = (editor.queryValue('formatBlock') || 'p').toLowerCase();
    styleBtn.textContent = { p: 'Normal text', div: 'Normal text', h1: 'Title', h2: 'Heading 1', h3: 'Heading 2', h4: 'Heading 3', blockquote: 'Quote', pre: 'Code' }[b] || 'Normal text';
  }
}

function refreshMode() {
  const m = ink.mode;
  const b = document.getElementById('btnMode');
  if (b) { b.textContent = m === 'ink' ? '✎ Drawing' : '⌨ Typing'; b.classList.toggle('on', m === 'ink'); }
  const d = document.getElementById('tbDraw');
  if (d) { d.textContent = m === 'ink' ? '⌨ Type' : '✎ Draw'; d.classList.toggle('on', m === 'ink'); }
  document.documentElement.dataset.mode = m;
  editor.updateStatus();
}

export function setSaveState(text, state) {
  if (!saveState) return;
  saveState.textContent = text;
  if (state) saveState.dataset.state = state;
}
