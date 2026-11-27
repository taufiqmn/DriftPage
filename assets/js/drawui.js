/* Driftpage — the drawing workspace furniture.

   Left rail   tools, then your favourite brushes. Expands into the full brush
               library. Double-click (or long-press) a brush for its options,
               the gear opens the full editor, the star pins it to the bar.
   Right rail  object tools (crop, move, shape, auto-smooth, align, order) on
               top, and the colour + brush palette underneath.
   Bottom dock what the pointer puts down: pen, text, image, shape, import —
               plus the pen/mouse switch, page navigation and zoom.
*/

import { el, clamp, debounce } from './util.js';
import { settings, BRUSH_ENGINES, PALETTES, brushDefaults } from './settings.js';
import { store } from './store.js';
import { editor } from './editor.js';
import { ink, SHAPES } from './ink.js';
import { popover, menu, attachMenu, closePopovers } from './menus.js';
import { toast, confirmDialog, promptDialog, dialog } from './ui.js';
import { swatchColor, resolveInk } from './inkcolor.js';
import { brushPreview } from './brushes.js';
import * as A from './actions.js';

let leftRail, rightRail, dock, favBar, libHost, colorHost, brushStrip;

/* ============================== small helpers ============================== */
function iconBtn(icon, title, onClick, { cls = '', id = '' } = {}) {
  const b = el('button', { class: 'rail-btn ' + cls, title, 'aria-label': title, onclick: onClick }, icon);
  if (id) b.id = id;
  return b;
}
function row(label, control, hint) {
  return el('div', { class: 'opt-row' },
    el('label', {}, label), control,
    hint ? el('div', { class: 'hint' , text: hint}) : null);
}
function slider(label, value, min, max, step, onInput, fmt = v => v) {
  const out = el('span', { class: 'opt-val', text: String(fmt(value)) });
  const r = el('input', {
    type: 'range', min, max, step, value: String(value),
    oninput: (e) => { out.textContent = String(fmt(+e.target.value)); onInput(+e.target.value); },
  });
  return el('div', { class: 'opt-row slider' }, el('label', {}, label), el('div', { class: 'srow' }, r, out));
}
function toggle(label, value, onChange, hint) {
  const sw = el('button', { class: 'switch', role: 'switch', 'aria-checked': String(!!value) });
  sw.addEventListener('click', () => {
    const next = sw.getAttribute('aria-checked') !== 'true';
    sw.setAttribute('aria-checked', String(next));
    onChange(next);
  });
  const r = el('div', { class: 'opt-row inline' }, el('label', {}, label), sw);
  return hint ? el('div', {}, r, el('div', { class: 'hint', text: hint })) : r;
}

/* ============================ brush options popover ========================= */
/* Opened by double-clicking a brush, or from the gear. Every parameter the
   engine understands is here, grouped so the common ones come first. */
export function brushOptions(anchor, brushId, { full = false } = {}) {
  const b = settings.brush(brushId);
  if (!b) return;
  const host = el('div', { class: 'brush-pop' });
  const previewWrap = el('div', { class: 'bp-preview' });
  const redrawPreview = debounce(() => {
    previewWrap.textContent = '';
    previewWrap.append(brushPreview(settings.brush(brushId), 230, 48, settings.get('color')));
  }, 40);

  const head = el('div', { class: 'bp-head' },
    el('div', {},
      el('div', { class: 'bp-name', text: b.name }),
      el('div', { class: 'hint', text: BRUSH_ENGINES[b.engine]?.hint || b.engine })),
    el('span', { class: 'spacer' }),
    el('button', {
      class: 'rail-btn small' + (b.favorite ? ' on' : ''), title: b.favorite ? 'Remove from the bar' : 'Pin to the bar',
      onclick: (e) => { settings.toggleFavoriteBrush(brushId); e.currentTarget.classList.toggle('on'); renderFavorites(); },
    }, '★'),
    el('button', { class: 'rail-btn small', title: 'More', onclick: (e) => moreBrushMenu(e.currentTarget, brushId) }, '⋯'),
  );
  host.append(head, previewWrap);
  redrawPreview();

  const set = (patch) => { settings.patchBrush(brushId, patch); redrawPreview(); renderFavorites(); renderLibrary(); };

  /* the four everyone reaches for */
  host.append(el('div', { class: 'bp-group' },
    slider('Size', b.size, 0.4, 120, 0.2, v => set({ size: v }), v => v.toFixed(1) + ' px'),
    slider('Opacity', Math.round(b.opacity * 100), 2, 100, 1, v => set({ opacity: v / 100 }), v => v + '%'),
    slider('Flow', Math.round((b.flow ?? 1) * 100), 5, 100, 1, v => set({ flow: v / 100 }), v => v + '%'),
    slider('Softness', Math.round((1 - (b.hardness ?? .9)) * 100), 0, 100, 1, v => set({ hardness: 1 - v / 100 }), v => v + '%'),
  ));

  /* pressure — "pressing will show the intensity" */
  host.append(el('div', { class: 'bp-group' },
    el('div', { class: 'bp-sub', text: 'Pressure and speed' }),
    slider('Pressure → size', Math.round((b.pressureSize ?? .7) * 100), 0, 100, 1, v => set({ pressureSize: v / 100 }), v => v + '%'),
    slider('Pressure → opacity', Math.round((b.pressureOpacity ?? .15) * 100), 0, 100, 1, v => set({ pressureOpacity: v / 100 }), v => v + '%'),
    slider('Thinnest width', Math.round((b.minSize ?? .35) * 100), 2, 100, 1, v => set({ minSize: v / 100 }), v => v + '%'),
    slider('Speed → thinner', Math.round((b.velocitySize ?? .2) * 100), 0, 100, 1, v => set({ velocitySize: v / 100 }), v => v + '%'),
    slider('Smoothing', Math.round((b.smoothing ?? .55) * 100), 0, 100, 1, v => set({ smoothing: v / 100 }), v => v + '%'),
  ));

  if (full) {
    host.append(el('div', { class: 'bp-group' },
      el('div', { class: 'bp-sub', text: 'Shape of the tip' }),
      slider('Taper in', Math.round((b.taperIn ?? 0) * 100), 0, 50, 1, v => set({ taperIn: v / 100 }), v => v + '%'),
      slider('Taper out', Math.round((b.taperOut ?? 0) * 100), 0, 50, 1, v => set({ taperOut: v / 100 }), v => v + '%'),
      slider('Nib angle', b.angle ?? 0, 0, 180, 1, v => set({ angle: v }), v => v + '°'),
      slider('Nib flatness', Math.round((1 - (b.roundness ?? 1)) * 100), 0, 95, 1, v => set({ roundness: 1 - v / 100 }), v => v + '%'),
    ), el('div', { class: 'bp-group' },
      el('div', { class: 'bp-sub', text: 'Texture' }),
      slider('Grain', Math.round((b.grain ?? 0) * 100), 0, 100, 1, v => set({ grain: v / 100 }), v => v + '%'),
      slider('Scatter', Math.round((b.scatter ?? 0) * 100), 0, 100, 1, v => set({ scatter: v / 100 }), v => v + '%'),
      slider('Jitter', Math.round((b.jitter ?? 0) * 100), 0, 100, 1, v => set({ jitter: v / 100 }), v => v + '%'),
      slider('Dab spacing', Math.round((b.spacing ?? .08) * 100), 1, 300, 1, v => set({ spacing: v / 100 }), v => v + '%'),
      row('Blending', el('select', {
        class: 'sel', onchange: (e) => set({ blend: e.target.value }),
      }, ...[['source-over', 'Normal'], ['multiply', 'Multiply (like a highlighter)'], ['lighter', 'Add light'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['darken', 'Darken'], ['color-burn', 'Burn']]
        .map(([v, t]) => el('option', { value: v, selected: (b.blend || 'source-over') === v }, t)))),
    ));
  } else {
    host.append(el('button', {
      class: 'btn ghost wide', onclick: (e) => { pop.close(); brushOptions(anchor, brushId, { full: true }); },
    }, 'All brush settings…'));
  }

  /* colour: brushes can keep their own, or follow the current ink colour */
  host.append(el('div', { class: 'bp-group' },
    el('div', { class: 'bp-sub', text: 'Colour' }),
    el('div', { class: 'row gap' },
      el('button', {
        class: 'sw big' + (b.color === 'ink' ? ' on' : ''), title: 'Follow the current colour',
        style: { background: swatchColor('ink') },
        onclick: () => set({ color: 'ink' }),
      }),
      el('input', {
        type: 'color', value: b.color === 'ink' ? '#1e88e5' : b.color,
        oninput: (e) => set({ color: e.target.value }),
      }),
      el('span', { class: 'hint', text: b.color === 'ink' ? 'Follows the colour panel' : 'This brush keeps its own colour' })),
  ));

  const pop = popover(anchor, host, { className: 'wide-pop brush-popover', side: 'right' });
  return pop;
}

function moreBrushMenu(anchor, brushId) {
  menu([
    { label: 'Rename…', onClick: async () => { const n = await promptDialog('Brush name', settings.brush(brushId).name); if (n) { settings.patchBrush(brushId, { name: n }); renderLibrary(); renderFavorites(); } } },
    { label: 'Duplicate', onClick: () => { const c = settings.duplicateBrush(brushId); renderLibrary(); if (c) toast('Duplicated as “' + c.name + '”'); } },
    { label: 'Reset to default', onClick: () => { settings.resetBrush(brushId); renderLibrary(); renderFavorites(); toast('Brush reset'); } },
    '-',
    { label: 'Delete brush', onClick: async () => {
      const ok = await confirmDialog('Delete this brush?', { okLabel: 'Delete', danger: true });
      if (ok && settings.removeBrush(brushId)) { renderLibrary(); renderFavorites(); closePopovers(); }
    } },
  ], { anchor });
}

/* ------------------------- press-and-hold intensity dial -------------------- */
/* Holding a brush button brings up a two-axis dial: drag up/down for size,
   left/right for opacity. Lets you set strength without opening a panel. */
function attachHoldDial(btn, brushId) {
  let timer = null, dial = null, start = null, base = null, moved = false;

  const open = (x, y) => {
    const b = settings.brush(brushId);
    base = { size: b.size, opacity: b.opacity };
    dial = el('div', { class: 'hold-dial' },
      el('div', { class: 'hd-size' }), el('div', { class: 'hd-text' }));
    dial.style.left = x + 'px'; dial.style.top = y + 'px';
    document.body.append(dial);
    update(0, 0);
  };
  const update = (dx, dy) => {
    if (!dial) return;
    const size = clamp(base.size * Math.pow(2, -dy / 90), .4, 120);
    const op = clamp(base.opacity + dx / 220, .02, 1);
    settings.patchBrush(brushId, { size: +size.toFixed(2), opacity: +op.toFixed(2) });
    const dot = dial.querySelector('.hd-size');
    const px = clamp(size, 1, 64);
    dot.style.width = dot.style.height = px + 'px';
    dot.style.background = resolveInk(settings.get('color'), { mode: 'adaptive', onDark: false });
    dot.style.opacity = String(op);
    dial.querySelector('.hd-text').textContent = size.toFixed(1) + ' px · ' + Math.round(op * 100) + '%';
  };
  const close = () => {
    clearTimeout(timer); timer = null;
    if (dial) { dial.remove(); dial = null; renderFavorites(); renderLibrary(); }
    start = null;
  };

  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    start = { x: e.clientX, y: e.clientY }; moved = false;
    timer = setTimeout(() => open(e.clientX, e.clientY), 380);
  });
  btn.addEventListener('pointermove', (e) => {
    if (!start) return;
    if (!dial) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) { clearTimeout(timer); timer = null; }
      return;
    }
    moved = true;
    e.preventDefault();
    update(e.clientX - start.x, e.clientY - start.y);
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) {
    btn.addEventListener(ev, () => { const had = !!dial; close(); if (had && moved) toast('Brush adjusted'); });
  }
}

/* ================================= left rail =============================== */
const TOOL_BUTTONS = [
  ['draw', '🖊', 'Pen — draw with the current brush (B)'],
  ['eraser', '🧽', 'Eraser (E)'],
  ['select', '⬚', 'Select ink (V)'],
  ['lasso', '✧', 'Lasso select (L)'],
  ['move', '✥', 'Move (M)'],
  ['fill', '🪣', 'Fill a closed shape (G)'],
  ['eyedropper', '💧', 'Pick a colour from the page (I)'],
  ['laser', '🔴', 'Laser pointer — marks fade away'],
];

function renderFavorites() {
  if (!favBar) return;
  favBar.textContent = '';
  const favs = settings.brushes().filter(b => b.favorite);
  if (!favs.length) {
    favBar.append(el('div', { class: 'hint tiny', text: 'Star a brush to keep it here' }));
    return;
  }
  favs.forEach((b, i) => {
    const active = settings.get('activeBrushId') === b.id && ink.tool === 'draw';
    const btn = el('button', {
      class: 'fav-btn' + (active ? ' on' : ''),
      title: `${b.name} · ${b.size.toFixed(1)} px · ${Math.round(b.opacity * 100)}%\nClick to use, double-click for options, hold to adjust${i < 9 ? ` · key ${i + 1}` : ''}`,
      onclick: () => { settings.setActiveBrush(b.id); ink.setTool('draw'); renderFavorites(); renderLibrary(); },
      ondblclick: (e) => { e.preventDefault(); brushOptions(e.currentTarget, b.id); },
      oncontextmenu: (e) => { e.preventDefault(); moreBrushMenu(e.currentTarget, b.id); },
    });
    const dot = el('span', { class: 'fav-dot' });
    const px = clamp(b.size, 3, 22);
    dot.style.width = dot.style.height = px + 'px';
    dot.style.background = resolveInk(b.color === 'ink' ? settings.get('color') : b.color, { mode: 'adaptive', onDark: false });
    dot.style.opacity = String(Math.max(.25, b.opacity));
    btn.append(dot, el('span', { class: 'fav-name', text: b.name }));
    attachHoldDial(btn, b.id);
    favBar.append(btn);
  });
}

function renderLibrary() {
  if (!libHost) return;
  libHost.textContent = '';
  const search = el('input', { class: 'sel', placeholder: 'Search brushes…' });
  const list = el('div', { class: 'brush-list' });
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    list.textContent = '';
    for (const b of settings.brushes()) {
      if (q && !(b.name + ' ' + b.engine).toLowerCase().includes(q)) continue;
      const card = el('div', { class: 'brush-card' + (settings.get('activeBrushId') === b.id ? ' on' : '') });
      const pick = el('button', {
        class: 'bc-pick', title: 'Use ' + b.name + ' — double-click for options',
        onclick: () => { settings.setActiveBrush(b.id); ink.setTool('draw'); renderLibrary(); renderFavorites(); },
        ondblclick: (e) => { e.preventDefault(); brushOptions(e.currentTarget, b.id); },
      },
        el('div', { class: 'bc-top' },
          el('span', { class: 'bc-icon', text: BRUSH_ENGINES[b.engine]?.icon || '🖌' }),
          el('span', { class: 'bc-name', text: b.name }),
          el('span', { class: 'bc-meta', text: b.size.toFixed(1) + 'px' })),
      );
      const prev = el('div', { class: 'bc-prev' });
      prev.append(brushPreview(b, 150, 30, settings.get('color')));
      pick.append(prev);
      attachHoldDial(pick, b.id);
      card.append(pick, el('div', { class: 'bc-side' },
        el('button', { class: 'rail-btn small' + (b.favorite ? ' on' : ''), title: 'Pin to the bar', onclick: () => { settings.toggleFavoriteBrush(b.id); renderLibrary(); renderFavorites(); } }, '★'),
        el('button', { class: 'rail-btn small', title: 'Brush settings', onclick: (e) => brushOptions(e.currentTarget, b.id, { full: true }) }, '⚙'),
      ));
      list.append(card);
    }
    if (!list.children.length) list.append(el('div', { class: 'hint', text: 'No brush matches that.' }));
  };
  search.addEventListener('input', draw);

  const addBtn = el('button', { class: 'btn ghost wide', onclick: (e) => {
    menu(Object.entries(BRUSH_ENGINES).map(([k, v]) => ({
      label: v.label, icon: v.icon,
      onClick: () => { const b = settings.addBrush(k); renderLibrary(); toast('Added ' + b.name); },
    })), { anchor: e.currentTarget });
  } }, '＋ New brush from an engine');

  libHost.append(el('div', { class: 'lib-head' }, el('strong', { text: 'Brushes' }), el('span', { class: 'spacer' }),
    el('span', { class: 'hint tiny', text: settings.brushes().length + ' total' })), search, list, addBtn);
  draw();
}

export function buildLeftRail(host) {
  leftRail = host;
  host.textContent = '';
  host.append(el('div', { class: 'rail-top' },
    el('button', {
      class: 'rail-btn expand', title: 'Show the brush library',
      onclick: () => { host.classList.toggle('wide'); if (host.classList.contains('wide')) renderLibrary(); },
    }, '»')));

  const tools = el('div', { class: 'rail-tools' });
  for (const [tool, icon, title] of TOOL_BUTTONS) {
    const b = iconBtn(icon, title, () => { A.setTool(tool === 'laser' ? 'draw' : tool); if (tool === 'laser') useLaser(); refreshRails(); }, { cls: 'tool', id: 'tool_' + tool });
    b.dataset.tool = tool;
    if (tool === 'draw') {
      b.addEventListener('dblclick', (e) => { e.preventDefault(); brushOptions(e.currentTarget, settings.get('activeBrushId')); });
      b.append(el('span', {
        class: 'gear', title: 'Brush settings',
        onclick: (e) => { e.stopPropagation(); brushOptions(e.currentTarget.parentElement, settings.get('activeBrushId'), { full: true }); },
      }, '⚙'));
      attachHoldDial(b, settings.get('activeBrushId'));
    }
    if (tool === 'eraser') {
      b.addEventListener('dblclick', (e) => { e.preventDefault(); eraserOptions(e.currentTarget); });
    }
    tools.append(b);
  }
  /* shapes get their own flyout so the rail stays short */
  const shapeBtn = iconBtn('⬡', 'Shapes — pick one, then drag on the page', null, { cls: 'tool', id: 'tool_shape' });
  attachMenu(shapeBtn, () => SHAPES.map(([k, label, icon]) => ({
    label, icon, checked: ink.tool === 'shape:' + k,
    onClick: () => { A.setTool('shape:' + k); refreshRails(); },
  })), { side: 'right' });
  tools.append(shapeBtn);
  const cropBtn = iconBtn('⬓', 'Crop ink (C)', null, { cls: 'tool', id: 'tool_crop' });
  attachMenu(cropBtn, () => [
    { label: 'Rectangular crop', checked: ink.cropShape === 'rect', onClick: () => { ink.cropShape = 'rect'; A.setTool('crop'); refreshRails(); } },
    { label: 'Circular crop', checked: ink.cropShape === 'circle', onClick: () => { ink.cropShape = 'circle'; A.setTool('crop'); refreshRails(); } },
  ], { side: 'right' });
  tools.append(cropBtn);
  host.append(tools);

  favBar = el('div', { class: 'fav-bar' });
  host.append(el('div', { class: 'rail-sep' }), favBar);
  libHost = el('div', { class: 'rail-lib' });
  host.append(libHost);
  renderFavorites();
  refreshRails();
}

function useLaser() {
  const laser = settings.brushes().find(b => b.engine === 'laser') || settings.addBrush('laser');
  settings.setActiveBrush(laser.id);
  ink.setTool('draw');
  renderFavorites();
}

function eraserOptions(anchor) {
  const host = el('div', { class: 'brush-pop' });
  host.append(el('div', { class: 'bp-name', text: 'Eraser' }),
    slider('Size', settings.get('eraserSize'), 4, 160, 1, v => settings.set('eraserSize', v), v => v + ' px'),
    el('div', { class: 'bp-sub', text: 'What it removes' }),
    ...[['area', 'Just the part you rub over'], ['stroke', 'The whole stroke you touch'], ['page', 'Everything on the page']]
      .map(([v, label]) => el('button', {
        class: 'pop-row' + (settings.get('eraserMode') === v ? ' on' : ''),
        onclick: () => {
          if (v === 'page') { A.clearInk(); return; }
          settings.set('eraserMode', v); host.querySelectorAll('.pop-row').forEach(n => n.classList.remove('on'));
        },
      }, label)));
  popover(anchor, host, { side: 'right' });
}

/* ================================ right rail =============================== */
const OBJECT_TOOLS = () => [
  { icon: '⬓', label: 'Crop', run: () => { A.setTool('crop'); } },
  { icon: '✥', label: 'Move', run: () => A.setTool('move') },
  { icon: '⬚', label: 'Select', run: () => A.setTool('select') },
  { icon: '⬡', label: 'Shape', menu: () => SHAPES.map(([k, label, icon]) => ({ label, icon, onClick: () => A.setTool('shape:' + k) })) },
  { icon: '〜', label: 'Auto-smooth', run: () => { A.inkOp('smoothSelection', .7); toast('Smoothed'); }, menu: () => [
    { label: 'Light smoothing', onClick: () => A.inkOp('smoothSelection', .35) },
    { label: 'Medium smoothing', onClick: () => A.inkOp('smoothSelection', .6) },
    { label: 'Heavy smoothing', onClick: () => A.inkOp('smoothSelection', .9) },
    '-',
    { label: 'Tidy handwriting', onClick: () => A.inkOp('rewriteSelection', 75) },
    { label: 'Snap to a clean shape', onClick: () => A.inkOp('shapifySelection') },
    { label: 'Straighten', onClick: () => A.inkOp('straightenSelection') },
  ] },
  { icon: '⤢', label: 'Resize', menu: () => [
    { label: 'Bigger (+10%)', onClick: () => A.inkOp('scaleSelection', 1.1) },
    { label: 'Smaller (−10%)', onClick: () => A.inkOp('scaleSelection', 0.9) },
    { label: 'Double', onClick: () => A.inkOp('scaleSelection', 2) },
    { label: 'Half', onClick: () => A.inkOp('scaleSelection', 0.5) },
  ] },
  { icon: '⟳', label: 'Rotate & flip', menu: () => [
    { label: 'Rotate 90° right', onClick: () => A.inkOp('rotateSelection', 90) },
    { label: 'Rotate 90° left', onClick: () => A.inkOp('rotateSelection', -90) },
    { label: 'Rotate 15°', onClick: () => A.inkOp('rotateSelection', 15) },
    '-',
    { label: 'Flip across', onClick: () => A.inkOp('flipSelection', 'x') },
    { label: 'Flip down', onClick: () => A.inkOp('flipSelection', 'y') },
  ] },
  { icon: '≡', label: 'Align', menu: () => [
    { label: 'Left edges', onClick: () => A.inkOp('alignSelection', 'left') },
    { label: 'Right edges', onClick: () => A.inkOp('alignSelection', 'right') },
    { label: 'Top edges', onClick: () => A.inkOp('alignSelection', 'top') },
    { label: 'Bottom edges', onClick: () => A.inkOp('alignSelection', 'bottom') },
    { label: 'Centre across', onClick: () => A.inkOp('alignSelection', 'centerX') },
    { label: 'Centre down', onClick: () => A.inkOp('alignSelection', 'centerY') },
  ] },
  { icon: '⧉', label: 'Arrange', menu: () => [
    { label: 'Bring to front', onClick: () => A.inkOp('orderSelection', 'front') },
    { label: 'Send to back', onClick: () => A.inkOp('orderSelection', 'back') },
    '-',
    { label: 'Duplicate', onClick: () => A.inkOp('duplicateSelection') },
    { label: 'Delete', onClick: () => A.inkOp('deleteSelection') },
  ] },
  { icon: '⧓', label: 'Guides', menu: () => [
    { label: 'Snap to grid', checked: settings.get('snapToGrid'), onClick: () => settings.set('snapToGrid', !settings.get('snapToGrid')) },
    { heading: 'Symmetry' },
    ...[['off', 'Off'], ['vertical', 'Vertical'], ['horizontal', 'Horizontal'], ['quad', 'Four-way'], ['radial', 'Radial']]
      .map(([v, t]) => ({ label: t, checked: settings.get('symmetry') === v, onClick: () => settings.set('symmetry', v) })),
  ] },
];

function renderColors() {
  if (!colorHost) return;
  colorHost.textContent = '';
  const cur = settings.get('color');

  const head = el('div', { class: 'lib-head' }, el('strong', { text: 'Colour' }), el('span', { class: 'spacer' }),
    el('button', { class: 'rail-btn small', title: 'Pick from the page', onclick: () => A.setTool('eyedropper') }, '💧'));
  colorHost.append(head);

  const current = el('div', { class: 'cur-color' },
    el('span', { class: 'sw big', style: { background: swatchColor(cur) } }),
    el('span', {}, el('div', { class: 'cc-name', text: cur === 'ink' ? 'Default ink' : cur }),
      el('div', { class: 'hint tiny', text: cur === 'ink' ? 'Dark on light paper, light on dark' : 'Fixed colour' })));
  colorHost.append(current);

  const grid = (colors, label) => {
    const g = el('div', { class: 'swatches' });
    for (const c of colors) {
      g.append(el('button', {
        class: 'sw' + (c === cur ? ' on' : ''), title: c + ' · right-click to pin',
        style: { background: c },
        onclick: () => { settings.useColor(c); renderColors(); renderFavorites(); },
        oncontextmenu: (e) => { e.preventDefault(); settings.toggleFavoriteColor(c); renderColors(); },
      }));
    }
    return el('div', { class: 'sw-block' }, el('div', { class: 'pop-sub', text: label }), g);
  };

  colorHost.append(el('button', {
    class: 'pop-row' + (cur === 'ink' ? ' on' : ''),
    onclick: () => { settings.useColor('ink'); renderColors(); },
  }, el('span', { class: 'sw', style: { background: swatchColor('ink') } }), el('span', { text: 'Default ink' })));

  const favs = settings.get('favoriteColors');
  if (favs.length) colorHost.append(grid(favs, 'Favourites'));
  colorHost.append(grid(settings.get('recentColors'), 'Recent'));
  for (const p of PALETTES) colorHost.append(grid(p.colors, p.name));

  const picker = el('input', { type: 'color', value: cur === 'ink' ? '#1e88e5' : cur, oninput: (e) => { settings.useColor(e.target.value); renderColors(); } });
  colorHost.append(el('div', { class: 'sw-block' }, el('div', { class: 'pop-sub', text: 'Custom' }),
    el('div', { class: 'row gap' }, picker,
      el('button', { class: 'btn ghost', onclick: () => { settings.toggleFavoriteColor(settings.get('color')); renderColors(); } }, '★ Pin this'))));
}

function renderBrushStrip() {
  if (!brushStrip) return;
  brushStrip.textContent = '';
  const favs = settings.brushes().filter(b => b.favorite);
  brushStrip.append(el('div', { class: 'pop-sub', text: 'Pinned brushes' }));
  const strip = el('div', { class: 'strip' });
  for (const b of favs) {
    const btn = el('button', {
      class: 'strip-btn' + (settings.get('activeBrushId') === b.id ? ' on' : ''),
      title: b.name + ' — double-click for options',
      onclick: () => { settings.setActiveBrush(b.id); ink.setTool('draw'); refreshRails(); },
      ondblclick: (e) => { e.preventDefault(); brushOptions(e.currentTarget, b.id); },
    });
    btn.append(brushPreview(b, 64, 24, settings.get('color')));
    attachHoldDial(btn, b.id);
    strip.append(btn);
  }
  if (!favs.length) strip.append(el('div', { class: 'hint tiny', text: 'Star brushes to collect them here' }));
  brushStrip.append(strip);
}

export function buildRightRail(host) {
  rightRail = host;
  host.textContent = '';
  host.append(el('div', { class: 'rail-top' },
    el('button', {
      class: 'rail-btn expand', title: 'Show colours and brushes',
      onclick: () => { host.classList.toggle('wide'); if (host.classList.contains('wide')) { renderColors(); renderBrushStrip(); } },
    }, '«')));

  const tools = el('div', { class: 'rail-tools' });
  for (const t of OBJECT_TOOLS()) {
    const b = iconBtn(t.icon, t.label, t.run || null, { cls: 'tool' });
    if (t.menu) attachMenu(b, t.menu, { side: 'left' });
    tools.append(b);
  }
  host.append(tools, el('div', { class: 'rail-sep' }));

  /* quick colour chips always visible, even when the rail is narrow */
  const quick = el('div', { class: 'quick-colors', id: 'quickColors' });
  host.append(quick);

  const wide = el('div', { class: 'rail-wide' });
  colorHost = el('div', { class: 'color-host' });
  brushStrip = el('div', { class: 'brush-strip' });
  wide.append(colorHost, brushStrip);
  host.append(wide);
  renderQuickColors();
  renderColors(); renderBrushStrip();
}

function renderQuickColors() {
  const quick = document.getElementById('quickColors');
  if (!quick) return;
  quick.textContent = '';
  const cur = settings.get('color');
  const list = ['ink', ...settings.get('favoriteColors').filter(c => c !== 'ink')].slice(0, 9);
  for (const c of list) {
    quick.append(el('button', {
      class: 'sw' + (c === cur ? ' on' : ''), title: c === 'ink' ? 'Default ink' : c,
      style: { background: swatchColor(c) },
      onclick: () => { settings.useColor(c); refreshRails(); },
    }));
  }
  quick.append(el('button', {
    class: 'sw more', title: 'More colours',
    onclick: (e) => {
      import('./menubar.js').then(({ colorPopover }) => colorPopover(e.currentTarget, {
        value: settings.get('color'), title: 'Ink colour',
        onPick: (c) => { settings.useColor(c); refreshRails(); },
      }));
    },
  }, '＋'));
}

/* ================================ bottom dock ============================== */
const DOCK_MODES = [
  ['pen', '🖊', 'Pen', () => { A.setMode('ink'); ink.setTool('draw'); }],
  ['text', '⌨', 'Text', () => A.setMode('text')],
  ['shape', '⬡', 'Shape', () => A.setTool('shape:rect')],
  ['image', '🖼', 'Image', () => A.insertImage()],
  ['import', '📂', 'Import', () => A.importFiles()],
  ['pan', '✋', 'Pan', () => { A.setMode('ink'); ink.setTool('move'); }],
];

export function buildDock(host) {
  dock = host;
  host.textContent = '';

  const left = el('div', { class: 'dock-group' });
  for (const [id, icon, label, run] of DOCK_MODES) {
    left.append(el('button', { class: 'dock-btn', id: 'dock_' + id, title: label, onclick: () => { run(); refreshRails(); } },
      el('span', { class: 'di', text: icon }), el('span', { class: 'dl', text: label })));
  }

  /* the pen/mouse switch the user asked for, right where it is needed */
  const inputBtn = el('button', { class: 'dock-btn wide', id: 'dockInput', title: 'How pointers are treated' },
    el('span', { class: 'di', text: '🖱' }), el('span', { class: 'dl', id: 'dockInputLabel', text: 'Input' }));
  attachMenu(inputBtn, () => [
    { heading: 'Who may draw' },
    { label: 'Work it out automatically', checked: settings.get('inputMode') === 'auto', onClick: () => settings.set('inputMode', 'auto') },
    { label: 'Pen only — the mouse selects', checked: settings.get('inputMode') === 'penOnly', onClick: () => settings.set('inputMode', 'penOnly') },
    { label: 'Mouse draws like a pen', checked: settings.get('inputMode') === 'mouseAsPen', onClick: () => settings.set('inputMode', 'mouseAsPen') },
    '-',
    { label: 'Mouse draws when no pen is present', checked: settings.get('mouseDraws'), onClick: () => settings.set('mouseDraws', !settings.get('mouseDraws')) },
    { label: 'Draw with a finger', checked: settings.get('touchDraws'), onClick: () => settings.set('touchDraws', !settings.get('touchDraws')) },
    { label: 'Ignore my palm while writing', checked: settings.get('palmRejection'), onClick: () => settings.set('palmRejection', !settings.get('palmRejection')) },
    { label: 'Pen button erases', checked: settings.get('eraserButton'), onClick: () => settings.set('eraserButton', !settings.get('eraserButton')) },
    '-',
    { label: 'Pressure sensitivity', checked: settings.get('pressure'), onClick: () => settings.set('pressure', !settings.get('pressure')) },
    { label: 'Show the brush ring under the cursor', checked: settings.get('hoverPreview'), onClick: () => settings.set('hoverPreview', !settings.get('hoverPreview')) },
    '-',
    { label: 'More input settings…', onClick: () => A.togglePanel('input') },
  ], { align: 'end' });

  const assistBtn = el('button', { class: 'dock-btn wide', title: 'Drawing and handwriting help' },
    el('span', { class: 'di', text: '✨' }), el('span', { class: 'dl', text: 'Assist' }));
  attachMenu(assistBtn, () => [
    { heading: 'Assistance' },
    { label: `Shape assist — ${settings.get('shapeAssist')}%`, submenu: () => assistLevels('shapeAssist') },
    { label: `Handwriting assist — ${settings.get('handwritingAssist')}%`, submenu: () => assistLevels('handwritingAssist') },
    { label: `Baseline straightening — ${settings.get('handwritingBaseline')}%`, submenu: () => assistLevels('handwritingBaseline') },
    { label: `Live smoothing — ${settings.get('liveSmoothing')}%`, submenu: () => assistLevels('liveSmoothing') },
    '-',
    { label: 'Tidy up what I just wrote', onClick: () => A.inkOp('rewriteSelection', 75) },
    { label: 'Assistance settings…', onClick: () => A.togglePanel('assist') },
  ], { align: 'end' });

  const pages = el('div', { class: 'dock-group pages-group' },
    el('button', { class: 'dock-btn small', title: 'Previous page', onclick: () => editor.focusPage(Math.max(0, editor.active - 1)) }, '‹'),
    el('span', { class: 'dock-page', id: 'dockPage', text: '1 / 1' }),
    el('button', { class: 'dock-btn small', title: 'Next page', onclick: () => editor.focusPage(Math.min(store.doc.pages.length - 1, editor.active + 1)) }, '›'),
    el('button', { class: 'dock-btn small', title: 'Add a page', onclick: A.addPage }, '＋'),
  );
  const zoom = el('div', { class: 'dock-group' },
    el('button', { class: 'dock-btn small', title: 'Zoom out', onclick: A.zoomOut }, '－'),
    el('span', { class: 'dock-page', id: 'dockZoom', text: '100%' }),
    el('button', { class: 'dock-btn small', title: 'Zoom in', onclick: A.zoomIn }, '＋'),
  );

  host.append(left, el('span', { class: 'spacer' }), assistBtn, inputBtn, pages, zoom);
  refreshDock();
}
function assistLevels(key) {
  const cur = settings.get(key);
  return [['Off', 0], ['Gentle', 25], ['Medium', 50], ['Strong', 75], ['Maximum', 100]]
    .map(([label, v]) => ({ label: `${label} (${v}%)`, checked: Math.abs(cur - v) < 6, onClick: () => settings.set(key, v) }));
}

function refreshDock() {
  const set = (id, on) => document.getElementById(id)?.classList.toggle('on', on);
  set('dock_pen', ink.mode === 'ink' && ink.tool === 'draw');
  set('dock_text', ink.mode === 'text');
  set('dock_shape', ink.tool.startsWith('shape:'));
  set('dock_pan', ink.tool === 'move');
  const lab = document.getElementById('dockInputLabel');
  if (lab) lab.textContent = ink.inputStatus();
  const dp = document.getElementById('dockPage');
  if (dp) dp.textContent = `${editor.active + 1} / ${store.doc.pages.length}`;
  const dz = document.getElementById('dockZoom');
  if (dz) dz.textContent = editor.zoom + '%';
}

/* ============================== selection chip ============================= */
/* A small floating bar over a selection, so the common actions are at hand. */
let selChip;
function showSelectionChip(layer, count) {
  selChip?.remove(); selChip = null;
  if (!count) return;
  const bb = layer.selectionBBox();
  if (!bb) return;
  const r = layer.canvas.getBoundingClientRect();
  const scale = r.width / (layer.canvas.clientWidth || r.width);
  selChip = el('div', { class: 'sel-chip' },
    el('span', { class: 'hint tiny', text: count + ' selected' }),
    el('button', { class: 'rail-btn small', title: 'Smooth', onclick: () => layer.smoothSelection(.7) }, '〜'),
    el('button', { class: 'rail-btn small', title: 'Snap to shape', onclick: () => layer.shapifySelection() }, '⬡'),
    el('button', { class: 'rail-btn small', title: 'Colour', onclick: (e) => {
      import('./menubar.js').then(({ colorPopover }) => colorPopover(e.currentTarget, {
        value: settings.get('color'), title: 'Recolour selection',
        onPick: (c) => layer.restyleSelection({ color: c }),
      }));
    } }, '🎨'),
    el('button', { class: 'rail-btn small', title: 'Duplicate', onclick: () => layer.duplicateSelection() }, '⧉'),
    el('button', { class: 'rail-btn small', title: 'Delete', onclick: () => layer.deleteSelection() }, '🗑'),
  );
  document.body.append(selChip);
  const x = r.left + bb.x1 * scale;
  const y = r.top + bb.y1 * scale - 44;
  selChip.style.left = clamp(x, 8, innerWidth - selChip.offsetWidth - 8) + 'px';
  selChip.style.top = Math.max(8, y) + 'px';
}

/* ============================= crop confirmation =========================== */
function showCropChip(layer) {
  selChip?.remove();
  const r = layer.canvas.getBoundingClientRect();
  selChip = el('div', { class: 'sel-chip' },
    el('span', { class: 'hint tiny', text: 'Crop:' }),
    el('button', { class: 'btn primary small', onclick: () => { layer.applyCrop('inside'); selChip?.remove(); } }, 'Keep inside'),
    el('button', { class: 'btn ghost small', onclick: () => { layer.applyCrop('outside'); selChip?.remove(); } }, 'Keep outside'),
    el('button', { class: 'btn ghost small', onclick: () => { layer.cancelCrop(); selChip?.remove(); } }, 'Cancel'),
  );
  document.body.append(selChip);
  selChip.style.left = clamp(r.left + 20, 8, innerWidth - 300) + 'px';
  selChip.style.top = Math.max(8, r.top + 16) + 'px';
}

/* ================================== wiring ================================= */
export function refreshRails() {
  for (const b of document.querySelectorAll('.rail-btn.tool')) {
    const t = b.dataset.tool;
    if (!t) continue;
    b.classList.toggle('on', ink.tool === t || (t === 'draw' && ink.tool === 'draw'));
  }
  document.getElementById('tool_shape')?.classList.toggle('on', ink.tool.startsWith('shape:'));
  document.getElementById('tool_crop')?.classList.toggle('on', ink.tool === 'crop');
  renderFavorites();
  renderQuickColors();
  refreshDock();
}

export function initDrawUi() {
  ink.addEventListener('tool', refreshRails);
  ink.addEventListener('mode', refreshRails);
  ink.addEventListener('input', refreshDock);
  ink.addEventListener('selection', (e) => showSelectionChip(e.detail.layer, e.detail.count));
  ink.addEventListener('crop', (e) => showCropChip(e.detail.layer));
  ink.addEventListener('pick', (e) => { if (e.detail.color) { toast('Picked ' + e.detail.color); refreshRails(); } else toast('Nothing to pick there'); });
  ink.addEventListener('fillmiss', () => toast('Tap inside a closed shape to fill it', 'warn'));
  editor.addEventListener('zoom', refreshDock);
  editor.addEventListener('active', refreshDock);
  editor.addEventListener('render', refreshDock);
  settings.onChange((keys) => {
    if (keys.some(k => ['brushes', 'activeBrushId', 'color', 'recentColors', 'favoriteColors'].includes(k))) {
      renderFavorites(); renderQuickColors(); renderColors(); renderBrushStrip(); renderLibrary();
    }
    if (keys.some(k => ['inputMode', 'mouseDraws', 'touchDraws'].includes(k))) { refreshDock(); editor.updateStatus(); }
  });
  document.addEventListener('dp:theme', () => { renderFavorites(); renderQuickColors(); renderColors(); renderBrushStrip(); });

  /* brush size with [ and ], favourites with 1…9 */
  document.addEventListener('keydown', (e) => {
    if (ink.mode !== 'ink') return;
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || document.activeElement?.isContentEditable) return;
    const b = settings.activeBrush();
    if (e.key === '[') { settings.patchBrush(b.id, { size: Math.max(.4, +(b.size * .85).toFixed(2)) }); toast('Size ' + settings.brush(b.id).size.toFixed(1)); }
    if (e.key === ']') { settings.patchBrush(b.id, { size: Math.min(120, +(b.size * 1.18).toFixed(2)) }); toast('Size ' + settings.brush(b.id).size.toFixed(1)); }
    if (/^[1-9]$/.test(e.key)) {
      const favs = settings.brushes().filter(x => x.favorite);
      const pick = favs[+e.key - 1];
      if (pick) { settings.setActiveBrush(pick.id); ink.setTool('draw'); refreshRails(); toast(pick.name); }
    }
  });
}
