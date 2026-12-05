/* Whiteboard — pen, tablet and mouse button mapping.

   A browser sees a pen tablet's buttons as whatever the tablet driver sends:
   a side button usually arrives as right- or middle-click, the pen's tail as an
   eraser, and express keys as keyboard shortcuts. So every one of those is a
   "trigger" that can be bound to any action, and new ones are learned by
   pressing them. */

export const ACTIONS = [
  ['none', 'Do nothing'],
  ['hold:eraser', 'Eraser (while held)', true],
  ['hold:pan', 'Pan the board (while held)', true],
  ['hold:select', 'Lasso select (while held)', true],
  ['hold:laser', 'Laser pointer (while held)', true],
  ['hold:highlighter', 'Highlighter (while held)', true],
  ['undo', 'Undo'], ['redo', 'Redo'],
  ['toggle:eraser', 'Switch pen ⇄ eraser'],
  ['tool:pen', 'Pen'], ['tool:highlighter', 'Highlighter'], ['tool:eraser', 'Eraser'],
  ['tool:select', 'Select'], ['tool:pan', 'Hand (pan)'], ['tool:shape', 'Shapes'], ['tool:text', 'Text'],
  ['nextColor', 'Next colour'], ['bigger', 'Thicker pen'], ['smaller', 'Thinner pen'],
  ['toggle:scribble', 'Ink remove on / off'], ['delete', 'Delete selection'],
  ['backspace', 'Remove selection, or last item'], ['duplicate', 'Duplicate selection'],
  ['zoomIn', 'Zoom in'], ['zoomOut', 'Zoom out'], ['zoomFit', 'Show everything'], ['zoom100', 'Zoom 100%'],
  ['image', 'Insert image'],
];

export const BUTTON_NAMES = {
  'btn:eraser': 'Pen tail / eraser end',
  'btn:2': 'Pen side button (right-click)',
  'btn:4': 'Pen side button (middle-click)',
  'btn:8': 'Back button',
  'btn:16': 'Forward button',
  'key:backspace': 'Backspace key',
};

export const DEFAULT_MAP = {
  'btn:eraser': 'hold:eraser',
  'btn:2': 'hold:eraser',
  'btn:4': 'hold:pan',
  'btn:8': 'undo',
  'btn:16': 'redo',
  'key:backspace': 'backspace',
};

export function keyTrigger(e) {
  const k = e.key === ' ' ? 'space' : e.key.toLowerCase();
  const mods = [(e.ctrlKey || e.metaKey) && 'ctrl', e.altKey && 'alt', e.shiftKey && 'shift'].filter(Boolean);
  if (['control', 'shift', 'alt', 'meta'].includes(k)) return 'key:' + (k === 'control' || k === 'meta' ? 'ctrl' : k);
  return 'key:' + [...mods, k].join('+');
}

export const triggerName = (t) => BUTTON_NAMES[t]
  || (t.startsWith('key:') ? 'Key ' + t.slice(4).split('+').map(s => s[0].toUpperCase() + s.slice(1)).join(' + ') : t);
