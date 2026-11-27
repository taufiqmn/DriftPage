/* Driftpage — the settings panel on the right of the window.
   Sections: appearance, ink and theme, input, assistance, document defaults,
   behaviour, storage. `openPanel('input')` jumps straight to a section. */

import { el, formatBytes } from './util.js';
import { settings, DEFAULTS, PAGE_SIZES, ALL_FONTS, applyTheme } from './settings.js';
import { store } from './store.js';
import { editor } from './editor.js';
import { ink } from './ink.js';
import { toast, confirmDialog } from './ui.js';
import { swatchColor, resolveInk, forcePaper } from './inkcolor.js';
import * as A from './actions.js';

let panel, body, titleEl;

const field = (label, control, hint) => el('div', { class: 'opt-row' },
  el('label', {}, label), control, hint ? el('div', { class: 'hint', text: hint }) : null);

function toggle(label, key, hint) {
  const on = !!settings.get(key);
  const sw = el('button', { class: 'switch', role: 'switch', 'aria-checked': String(on) });
  sw.addEventListener('click', () => {
    const next = sw.getAttribute('aria-checked') !== 'true';
    sw.setAttribute('aria-checked', String(next));
    settings.set(key, next);
  });
  return el('div', {}, el('div', { class: 'opt-row inline' }, el('label', {}, label), sw),
    hint ? el('div', { class: 'hint', text: hint }) : null);
}
function range(label, key, min, max, step, fmt = v => v, hint) {
  const v = settings.get(key);
  const out = el('span', { class: 'opt-val', text: String(fmt(v)) });
  const r = el('input', {
    type: 'range', min, max, step, value: String(v),
    oninput: e => { out.textContent = String(fmt(+e.target.value)); settings.set(key, +e.target.value); },
  });
  return el('div', {}, el('div', { class: 'opt-row slider' }, el('label', {}, label), el('div', { class: 'srow' }, r, out)),
    hint ? el('div', { class: 'hint', text: hint }) : null);
}
function select(label, key, options, hint) {
  const s = el('select', { class: 'sel', onchange: e => settings.set(key, e.target.value) });
  for (const o of options) {
    const [v, t] = Array.isArray(o) ? o : [o, o];
    s.append(el('option', { value: v, selected: String(settings.get(key)) === String(v) }, t));
  }
  return field(label, s, hint);
}
const section = (id, title, ...kids) => el('section', { class: 'panel-sec', id: 'sec_' + id },
  el('h3', {}, title), ...kids);

function buildBody() {
  body.textContent = '';

  body.append(section('appearance', 'Appearance',
    select('Theme', 'theme', [['system', 'Follow the system'], ['light', 'Light'], ['dark', 'Dark'], ['sepia', 'Sepia'], ['contrast', 'High contrast']]),
    field('Accent colour', el('input', { type: 'color', value: settings.get('accent'), oninput: e => settings.set('accent', e.target.value) })),
    range('Interface size', 'uiScale', 80, 130, 1, v => v + '%'),
    select('Layout', 'density', [['cozy', 'Comfortable'], ['compact', 'Compact']]),
    toggle('Rulers', 'showRulers'),
    toggle('Status bar', 'showStatusBar'),
    toggle('Reduce motion', 'reduceMotion'),
  ));

  body.append(section('ink', 'Ink and dark mode',
    toggle('Dark paper in dark mode', 'darkPaper', 'Off keeps the page white at night, like a real sheet of paper under a lamp.'),
    toggle('Ink follows the theme', 'inkAdapts', 'A light-coloured note written at night turns into the same colour darkened when you switch to light mode, so it never disappears into the page. Exports and printing always use dark ink on white paper.'),
    range('How far ink shifts', 'adaptStrength', 0, 100, 5, v => v + '%'),
    el('div', { class: 'ink-demo', id: 'inkDemo' }),
  ));

  body.append(section('input', 'Pen, mouse and touch',
    el('div', { class: 'callout', text: 'Right now: ' + ink.inputStatus() }),
    select('Who may draw', 'inputMode', [
      ['auto', 'Work it out automatically'],
      ['penOnly', 'Pen only — the mouse selects and pans'],
      ['mouseAsPen', 'Mouse draws like a pen'],
    ], 'Automatic means: if you have never used a stylus here, the mouse draws. The moment a stylus touches the screen the mouse goes back to selecting, so your hand on the mouse cannot leave marks.'),
    toggle('Mouse draws when no pen is present', 'mouseDraws'),
    toggle('Draw with a finger', 'touchDraws'),
    toggle('Ignore my palm while writing', 'palmRejection', 'Touches are ignored for a moment after the pen was last down.'),
    toggle('Pen button erases', 'eraserButton'),
    toggle('Pressure sensitivity', 'pressure'),
    range('Pressure response', 'pressureCurve', 0, 100, 5, v => v + '%', 'Low keeps the line even; high makes a light touch much thinner.'),
    toggle('Show the brush ring under the cursor', 'hoverPreview'),
    select('Canvas sharpness', 'canvasQuality', [['auto', 'Match the screen'], ['1x', 'Standard — faster'], ['2x', 'High — sharper']]),
  ));

  body.append(section('assist', 'Drawing and handwriting help',
    range('Shape assist', 'shapeAssist', 0, 100, 5, v => v + '%', 'When you lift the pen, a rough line, box or circle is replaced by a clean one. Higher means it steps in on sloppier drawings.'),
    range('Handwriting assist', 'handwritingAssist', 0, 100, 5, v => v + '%', 'Smooths the shake out of letters after each stroke without changing what you wrote. Turn it up if your handwriting feels wobbly, down if it feels like it is being redrawn for you.'),
    range('Baseline straightening', 'handwritingBaseline', 0, 100, 5, v => v + '%', 'Stops a line of writing from sloping downhill.'),
    range('Live smoothing', 'liveSmoothing', 0, 100, 5, v => v + '%', 'Applied while the pen moves. High values feel smoother but trail slightly behind the tip.'),
    toggle('Snap to grid', 'snapToGrid'),
    range('Grid step', 'gridStep', 8, 96, 2, v => v + ' px'),
    select('Symmetry', 'symmetry', [['off', 'Off'], ['vertical', 'Vertical'], ['horizontal', 'Horizontal'], ['quad', 'Four-way'], ['radial', 'Radial']]),
    range('Radial sections', 'symmetryCount', 2, 24, 1),
    el('div', { class: 'row gap' },
      el('button', { class: 'btn ghost', onclick: () => { A.inkOp('rewriteSelection', 75); toast('Tidied'); } }, 'Tidy this page now'),
      el('button', { class: 'btn ghost', onclick: () => settings.patch({ shapeAssist: 55, handwritingAssist: 35, handwritingBaseline: 40, liveSmoothing: 55 }) }, 'Reset help')),
  ));

  body.append(section('brushes', 'Brushes',
    el('div', { class: 'hint', text: 'The full library lives in the left rail — open it with the » button, double-click any brush for its settings, hold one to change size and opacity by dragging.' }),
    el('div', { class: 'row gap' },
      el('button', { class: 'btn', onclick: () => { document.getElementById('leftRail')?.classList.add('wide'); import('./drawui.js').then(m => m.refreshRails()); closePanel(); } }, 'Open brush library'),
      el('button', { class: 'btn ghost', onclick: async () => {
        if (await confirmDialog('Put every brush back to its default settings?', { okLabel: 'Reset all' })) {
          for (const b of settings.brushes()) settings.resetBrush(b.id);
          toast('Brushes reset');
        }
      } }, 'Reset all brushes')),
    range('Eraser size', 'eraserSize', 4, 160, 1, v => v + ' px'),
    select('Eraser removes', 'eraserMode', [['area', 'Just the part you rub over'], ['stroke', 'The whole stroke']]),
    toggle('Draw underneath the text', 'inkUnderText'),
  ));

  body.append(section('document', 'New document defaults',
    select('Paper size', 'pageSize', Object.entries(PAGE_SIZES).map(([k, v]) => [k, v.label])),
    select('Orientation', 'orientation', [['portrait', 'Portrait'], ['landscape', 'Landscape']]),
    select('Paper style', 'paper', [['blank', 'Blank'], ['ruled', 'Ruled lines'], ['grid', 'Grid'], ['dots', 'Dot grid'], ['cornell', 'Cornell notes'], ['music', 'Music staves'], ['iso', 'Isometric']]),
    range('Margin', 'margin', 0, 160, 4, v => v + ' px'),
    range('Line spacing on ruled paper', 'ruleSpacing', 16, 72, 2, v => v + ' px'),
    select('Default font', 'fontFamily', ALL_FONTS.map(f => [f.stack, f.name])),
    range('Default text size', 'fontSize', 8, 48, 1, v => v + ' px'),
    select('Start in', 'defaultMode', [['text', 'Typing'], ['ink', 'Drawing']]),
    select('When Driftpage opens', 'startScreen', [['home', 'The home screen'], ['lastDoc', 'What I had open'], ['blank', 'A blank page']]),
    el('button', { class: 'btn ghost', onclick: A.pageSetup }, 'Change this document instead…'),
  ));

  body.append(section('behaviour', 'Behaviour',
    toggle('Autosave', 'autosave'),
    range('Autosave every', 'autosaveInterval', 1, 30, 1, v => v + ' s'),
    toggle('Spellcheck', 'spellcheck'),
    toggle('Grammar check', 'grammar'),
    toggle('Ask before deleting', 'confirmDelete'),
    range('Zoom step', 'zoomStep', 5, 50, 5, v => v + '%'),
    select('PDFs open as', 'pdfImportMode', [['ask', 'Ask me'], ['image', 'Pictures of the pages'], ['text', 'Editable text']]),
    range('Files on the home screen', 'recentLimit', 6, 60, 2),
  ));

  const storage = el('div', { class: 'hint', text: 'Checking storage…' });
  navigator.storage?.estimate?.().then(e => {
    storage.textContent = `Using ${formatBytes(e.usage || 0)} of about ${formatBytes(e.quota || 0)} available in this browser.`;
  }).catch(() => { storage.textContent = 'This browser does not report how much storage is in use.'; });

  body.append(section('storage', 'Storage and reset',
    storage,
    el('div', { class: 'row gap wrap' },
      el('button', { class: 'btn ghost', onclick: () => {
        const blob = new Blob([settings.export()], { type: 'application/json' });
        const a = el('a', { href: URL.createObjectURL(blob), download: 'driftpage-settings.json' });
        document.body.append(a); a.click(); a.remove();
      } }, 'Export settings'),
      el('button', { class: 'btn ghost', onclick: () => A.pickFiles('application/json', false).then(async ([f]) => {
        if (!f) return;
        try { settings.import(await f.text()); applyTheme(); buildBody(); toast('Settings restored', 'ok'); }
        catch { toast('That file could not be read', 'warn'); }
      }) }, 'Import settings'),
      el('button', { class: 'btn ghost danger', onclick: async () => {
        if (await confirmDialog('Put every setting back to its default? Your documents are not touched.', { okLabel: 'Reset', danger: true })) {
          settings.reset(); applyTheme(); buildBody(); editor.render(); toast('Settings reset');
        }
      } }, 'Reset all settings')),
    el('div', { class: 'hint', text: 'Documents live in this browser’s storage. Clearing site data in your browser removes them, so export anything you want to keep.' }),
  ));

  drawInkDemo();
}

/* A tiny live sample so the ink/theme setting is obvious rather than abstract. */
function drawInkDemo() {
  const host = document.getElementById('inkDemo');
  if (!host) return;
  host.textContent = '';
  for (const [label, bg] of [['On white paper', '#ffffff'], ['On dark paper', '#15161a']]) {
    const tile = el('div', { class: 'demo-tile', style: { background: bg } });
    const onDark = bg !== '#ffffff';
    // a swatch written on dark paper, shown as it resolves on each paper
    for (const c of ['ink', '#ffe566', '#8fd3ff', '#d6334c']) {
      const dot = el('span', { class: 'demo-dot' });
      dot.style.background = forcePaper(onDark ? 'dark' : 'light',
        () => resolveInk(c, { mode: 'adaptive', onDark: true }));
      tile.append(dot);
    }
    host.append(el('div', { class: 'demo-wrap' }, tile, el('div', { class: 'hint tiny', text: label })));
  }
}

/* --------------------------------- shell ---------------------------------- */
export function buildPanel(hostEl) {
  panel = hostEl;
  panel.textContent = '';
  titleEl = el('span', { id: 'panelTitle', text: 'Settings' });
  body = el('div', { class: 'panel-body', id: 'panelBody' });
  panel.append(
    el('div', { class: 'panel-head' }, titleEl, el('span', { class: 'spacer' }),
      el('button', { class: 'btn icon', title: 'Close', onclick: closePanel }, '✕')),
    body);
  buildBody();
  settings.onChange((keys) => {
    if (keys.some(k => ['theme', 'darkPaper', 'inkAdapts', 'adaptStrength'].includes(k))) drawInkDemo();
  });
  document.addEventListener('dp:panel', (e) => openPanel(e.detail?.which));
}

export function openPanel(which = 'settings') {
  if (!panel) return;
  if (which === 'brushes') { document.getElementById('leftRail')?.classList.add('wide'); import('./drawui.js').then(m => m.refreshRails()); }
  if (which === 'colors') { document.getElementById('rightRail')?.classList.add('wide'); import('./drawui.js').then(m => m.refreshRails()); }
  panel.removeAttribute('hidden');
  panel.classList.add('open');
  const target = document.getElementById('sec_' + which);
  if (target) {
    requestAnimationFrame(() => target.scrollIntoView({ block: 'start', behavior: 'smooth' }));
    target.classList.add('flash');
    setTimeout(() => target.classList.remove('flash'), 1200);
  }
}
export function closePanel() {
  panel?.classList.remove('open');
  if (innerWidth > 1100) panel?.setAttribute('hidden', '');
  else panel?.setAttribute('hidden', '');
}
