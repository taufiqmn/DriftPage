/* Driftpage — settings store (localStorage). Everything the user can tune. */
const KEY = 'driftpage.settings.v2';

export const PAGE_SIZES = {
  A4: { w: 794, h: 1123, label: 'A4 · 210×297 mm' },
  A5: { w: 559, h: 794, label: 'A5 · 148×210 mm' },
  A3: { w: 1123, h: 1587, label: 'A3 · 297×420 mm' },
  Letter: { w: 816, h: 1056, label: 'Letter · 8.5×11 in' },
  Legal: { w: 816, h: 1344, label: 'Legal · 8.5×14 in' },
  Tabloid: { w: 1056, h: 1632, label: 'Tabloid · 11×17 in' },
  Square: { w: 900, h: 900, label: 'Square · 1:1' },
  Screen: { w: 1280, h: 720, label: 'Screen · 16:9' },
};

/* Fonts: grouped so the picker can show them like Word's font list.
   Every family falls back through a generic so nothing renders blank. */
export const FONT_GROUPS = [
  {
    group: 'Sans serif', fonts: [
      ['Inter', "Inter, 'Segoe UI', system-ui, sans-serif"],
      ['System UI', "system-ui, -apple-system, 'Segoe UI', sans-serif"],
      ['Arial', "Arial, Helvetica, sans-serif"],
      ['Helvetica', "Helvetica, Arial, sans-serif"],
      ['Verdana', "Verdana, Geneva, sans-serif"],
      ['Tahoma', "Tahoma, Verdana, sans-serif"],
      ['Trebuchet MS', "'Trebuchet MS', Tahoma, sans-serif"],
      ['Segoe UI', "'Segoe UI', system-ui, sans-serif"],
      ['Roboto', "Roboto, system-ui, sans-serif"],
      ['Open Sans', "'Open Sans', system-ui, sans-serif"],
      ['Lato', "Lato, system-ui, sans-serif"],
      ['Montserrat', "Montserrat, system-ui, sans-serif"],
      ['Poppins', "Poppins, system-ui, sans-serif"],
      ['Nunito', "Nunito, system-ui, sans-serif"],
      ['Calibri', "Calibri, Carlito, system-ui, sans-serif"],
      ['Futura', "Futura, 'Century Gothic', sans-serif"],
      ['Century Gothic', "'Century Gothic', Futura, sans-serif"],
      ['Franklin Gothic', "'Franklin Gothic Medium', Arial, sans-serif"],
      ['Gill Sans', "'Gill Sans', 'Gill Sans MT', sans-serif"],
      ['Optima', "Optima, Candara, sans-serif"],
      ['Candara', "Candara, Optima, sans-serif"],
      ['Impact', "Impact, Haettenschweiler, sans-serif"],
      ['Oswald', "Oswald, Impact, sans-serif"],
    ],
  },
  {
    group: 'Serif', fonts: [
      ['Times New Roman', "'Times New Roman', Times, serif"],
      ['Georgia', "Georgia, 'Times New Roman', serif"],
      ['Garamond', "Garamond, 'EB Garamond', serif"],
      ['EB Garamond', "'EB Garamond', Garamond, serif"],
      ['Merriweather', "Merriweather, Georgia, serif"],
      ['Playfair Display', "'Playfair Display', Georgia, serif"],
      ['Libre Baskerville', "'Libre Baskerville', Georgia, serif"],
      ['Cambria', "Cambria, Caladea, Georgia, serif"],
      ['Book Antiqua', "'Book Antiqua', Palatino, serif"],
      ['Palatino', "Palatino, 'Palatino Linotype', serif"],
      ['Baskerville', "Baskerville, 'Baskerville Old Face', serif"],
      ['Bookman', "'Bookman Old Style', Bookman, serif"],
      ['Rockwell', "Rockwell, 'Courier New', serif"],
      ['Constantia', "Constantia, Georgia, serif"],
    ],
  },
  {
    group: 'Monospace', fonts: [
      ['Courier New', "'Courier New', Courier, monospace"],
      ['Consolas', "Consolas, 'Courier New', monospace"],
      ['JetBrains Mono', "'JetBrains Mono', Consolas, monospace"],
      ['Source Code Pro', "'Source Code Pro', Consolas, monospace"],
      ['Monaco', "Monaco, Consolas, monospace"],
      ['Menlo', "Menlo, Monaco, monospace"],
      ['Lucida Console', "'Lucida Console', Monaco, monospace"],
    ],
  },
  {
    group: 'Handwriting & display', fonts: [
      ['Comic Sans MS', "'Comic Sans MS', 'Comic Neue', cursive"],
      ['Caveat', "Caveat, 'Comic Sans MS', cursive"],
      ['Patrick Hand', "'Patrick Hand', 'Comic Sans MS', cursive"],
      ['Indie Flower', "'Indie Flower', cursive"],
      ['Dancing Script', "'Dancing Script', cursive"],
      ['Pacifico', "Pacifico, cursive"],
      ['Brush Script MT', "'Brush Script MT', cursive"],
      ['Lucida Handwriting', "'Lucida Handwriting', cursive"],
      ['Segoe Script', "'Segoe Script', cursive"],
      ['Papyrus', "Papyrus, fantasy"],
    ],
  },
  {
    group: 'Bangla & Indic', fonts: [
      ['Noto Sans Bengali', "'Noto Sans Bengali', 'Nirmala UI', 'Kalpurush', sans-serif"],
      ['Noto Serif Bengali', "'Noto Serif Bengali', 'Nirmala UI', serif"],
      ['Kalpurush', "Kalpurush, 'Noto Sans Bengali', sans-serif"],
      ['SolaimanLipi', "SolaimanLipi, 'Noto Sans Bengali', sans-serif"],
      ['Siyam Rupali', "'Siyam Rupali', 'Noto Sans Bengali', sans-serif"],
      ['Hind Siliguri', "'Hind Siliguri', 'Noto Sans Bengali', sans-serif"],
      ['Nirmala UI', "'Nirmala UI', 'Noto Sans Bengali', sans-serif"],
      ['Noto Sans Devanagari', "'Noto Sans Devanagari', 'Nirmala UI', sans-serif"],
      ['Noto Sans Arabic', "'Noto Sans Arabic', 'Segoe UI', sans-serif"],
      ['Amiri', "Amiri, 'Traditional Arabic', serif"],
    ],
  },
];
export const ALL_FONTS = FONT_GROUPS.flatMap(g => g.fonts.map(([name, stack]) => ({ name, stack, group: g.group })));
export const FONT_SIZES = [6, 7, 8, 9, 10, 10.5, 11, 12, 13, 14, 16, 18, 20, 22, 24, 28, 32, 36, 40, 44, 48, 54, 60, 72, 96, 120, 144];

/* ---------------- colour library (lots of swatches, by palette) --------------- */
export const PALETTES = [
  { name: 'Ink & grey', colors: ['#000000', '#17171b', '#2b2b31', '#3f3f46', '#52525b', '#6b7280', '#8b8b96', '#a1a1aa', '#c4c4cc', '#d9d9e0', '#efeff3', '#ffffff'] },
  { name: 'Classic', colors: ['#c62828', '#d6334c', '#e53935', '#f4511e', '#fb8c00', '#f9a825', '#fdd835', '#c0ca33', '#7cb342', '#2e7d32', '#1f8f5f', '#00897b'] },
  { name: 'Cool', colors: ['#00acc1', '#0097a7', '#039be5', '#1e88e5', '#3949ab', '#4f7cff', '#5e35b1', '#7e57c2', '#8e24aa', '#ab47bc', '#d81b60', '#ec407a'] },
  { name: 'Pastel', colors: ['#ffd1dc', '#ffe0b2', '#fff9c4', '#e6ee9c', '#c8e6c9', '#b2dfdb', '#b3e5fc', '#c5cae9', '#d1c4e9', '#f8bbd0', '#ffccbc', '#f0e6d2'] },
  { name: 'Earth', colors: ['#3e2723', '#4e342e', '#5d4037', '#6d4c41', '#795548', '#8d6e63', '#a1887f', '#bcaaa4', '#8c7853', '#a98c5b', '#c2a878', '#e0cfa9'] },
  { name: 'Neon', colors: ['#ff0054', '#ff2d95', '#ff6ec7', '#b100ff', '#6c00ff', '#00e5ff', '#00ffc8', '#39ff14', '#c6ff00', '#ffe600', '#ff9100', '#ff3d00'] },
  { name: 'Highlighter', colors: ['#ffd84d', '#ffe566', '#b2ff59', '#69f0ae', '#80d8ff', '#82b1ff', '#b388ff', '#ff80ab', '#ff8a80', '#ffab40', '#e6ee9c', '#ccff90'] },
];

/* ------------------------------ brush library -------------------------------- */
/* Each brush is a set of defaults. The user can edit any of them, favourite
   them, and keep several of the same engine with different settings. */
export const BRUSH_ENGINES = {
  pen: { label: 'Ballpoint pen', icon: '🖊', hint: 'Even line, light pressure response' },
  fountain: { label: 'Fountain pen', icon: '✒️', hint: 'Width follows speed and pressure' },
  calligraphy: { label: 'Calligraphy', icon: '🖌', hint: 'Chisel nib at a fixed angle' },
  pencil: { label: 'Pencil', icon: '✏️', hint: 'Grainy, builds up when you go over it' },
  marker: { label: 'Marker', icon: '🖍', hint: 'Flat opaque felt tip' },
  brush: { label: 'Brush pen', icon: '🖌', hint: 'Soft tapered strokes' },
  watercolor: { label: 'Watercolour', icon: '💧', hint: 'Translucent wash that layers' },
  airbrush: { label: 'Airbrush', icon: '🌫', hint: 'Soft sprayed edge' },
  crayon: { label: 'Crayon', icon: '🖍', hint: 'Waxy, patchy coverage' },
  charcoal: { label: 'Charcoal', icon: '🪨', hint: 'Dry, heavy grain' },
  chalk: { label: 'Chalk', icon: '🧂', hint: 'Dusty edge, good on dark paper' },
  oil: { label: 'Oil / impasto', icon: '🎨', hint: 'Thick bristle streaks' },
  neon: { label: 'Neon glow', icon: '💡', hint: 'Bright core with a halo' },
  dots: { label: 'Dotted', icon: '⋯', hint: 'Spaced dots along the path' },
  pattern: { label: 'Stamp', icon: '✳️', hint: 'Repeats a small shape' },
  highlighter: { label: 'Highlighter', icon: '🟡', hint: 'Multiplies over text' },
  smudge: { label: 'Smudge', icon: '👆', hint: 'Pushes colour that is already there' },
  eraser: { label: 'Eraser', icon: '🧽', hint: 'Removes ink' },
  laser: { label: 'Laser pointer', icon: '🔴', hint: 'Fades away, never saved' },
};

export function brushDefaults(engine) {
  const base = {
    id: null, name: BRUSH_ENGINES[engine]?.label || engine, engine,
    color: 'ink',           // 'ink' = theme-aware default, else hex
    size: 3, minSize: 0.35, // minSize is a ratio of size at lowest pressure
    opacity: 1, flow: 1, hardness: 0.9,
    spacing: 0.08,          // dab spacing as a ratio of size
    jitter: 0, scatter: 0, grain: 0,
    angle: 0, roundness: 1,
    taperIn: 0.25, taperOut: 0.35,
    pressureSize: 0.7, pressureOpacity: 0.15,
    velocitySize: 0.2, tilt: 0,
    smoothing: 0.55, blend: 'source-over',
    favorite: false, locked: false,
  };
  const per = {
    pen: { size: 2.4, hardness: 1, pressureSize: 0.45, velocitySize: 0.1, taperIn: .12, taperOut: .18 },
    fountain: { size: 3.4, minSize: .18, pressureSize: .85, velocitySize: .55, taperIn: .35, taperOut: .55 },
    calligraphy: { size: 7, minSize: .9, angle: 40, roundness: .12, pressureSize: .25, taperIn: 0, taperOut: 0 },
    pencil: { size: 2.2, grain: .6, hardness: .55, opacity: .92, pressureOpacity: .5, spacing: .05 },
    marker: { size: 6, hardness: 1, opacity: .95, minSize: .8, pressureSize: .15, taperIn: 0, taperOut: 0 },
    brush: { size: 6, minSize: .12, pressureSize: .9, taperIn: .45, taperOut: .6, hardness: .75 },
    watercolor: { size: 20, opacity: .22, hardness: .25, flow: .5, blend: 'multiply', grain: .25, spacing: .12 },
    airbrush: { size: 22, opacity: .35, hardness: .08, flow: .35, spacing: .05, pressureOpacity: .6 },
    crayon: { size: 7, grain: .85, hardness: .4, opacity: .9, spacing: .06, scatter: .25 },
    charcoal: { size: 9, grain: .95, hardness: .3, opacity: .85, scatter: .35, spacing: .05 },
    chalk: { size: 8, grain: .8, hardness: .35, opacity: .8, scatter: .3 },
    oil: { size: 12, grain: .5, hardness: .6, opacity: 1, scatter: .18, spacing: .04 },
    neon: { size: 4, hardness: 1, opacity: 1, color: '#00e5ff', blend: 'lighter' },
    dots: { size: 4, spacing: 1.6, hardness: 1, taperIn: 0, taperOut: 0 },
    pattern: { size: 10, spacing: 1.2, hardness: 1 },
    highlighter: { size: 18, opacity: .35, hardness: 1, blend: 'multiply', minSize: 1, pressureSize: 0, taperIn: 0, taperOut: 0, color: '#ffd84d' },
    smudge: { size: 18, opacity: .5, hardness: .2, pressureSize: .4 },
    eraser: { size: 20, hardness: .9, opacity: 1, pressureSize: .3 },
    laser: { size: 5, color: '#ff2d55', hardness: 1, blend: 'lighter' },
  };
  return { ...base, ...(per[engine] || {}) };
}

function seedBrushes() {
  const mk = (engine, patch = {}) => ({ ...brushDefaults(engine), id: 'br_' + engine + '_' + Math.random().toString(36).slice(2, 7), ...patch });
  return [
    mk('pen', { name: 'Pen', favorite: true }),
    mk('pencil', { name: 'Pencil', favorite: true }),
    mk('fountain', { name: 'Fountain', favorite: true }),
    mk('marker', { name: 'Marker' }),
    mk('brush', { name: 'Brush pen' }),
    mk('calligraphy', { name: 'Calligraphy' }),
    mk('highlighter', { name: 'Highlighter', favorite: true }),
    mk('watercolor', { name: 'Watercolour' }),
    mk('airbrush', { name: 'Airbrush' }),
    mk('crayon', { name: 'Crayon' }),
    mk('charcoal', { name: 'Charcoal' }),
    mk('chalk', { name: 'Chalk' }),
    mk('oil', { name: 'Oil' }),
    mk('neon', { name: 'Neon' }),
    mk('dots', { name: 'Dotted' }),
    mk('pattern', { name: 'Stamp' }),
    mk('smudge', { name: 'Smudge' }),
    mk('eraser', { name: 'Eraser', favorite: true }),
    mk('laser', { name: 'Laser' }),
  ];
}

export const DEFAULTS = {
  /* appearance */
  theme: 'system',             // system | light | dark | sepia | contrast
  accent: '#4f7cff',
  uiScale: 100,
  density: 'cozy',             // cozy | compact
  reduceMotion: false,
  showRulers: false,
  showStatusBar: true,
  showGuides: true,
  darkPaper: true,             // in dark mode, paper is dark too (off = always white paper)

  /* ink colour behaviour — this is what keeps dark-mode drawing readable in light mode */
  inkAdapts: true,             // flip near-black/near-white ink with the theme
  adaptStrength: 100,          // 0 = never flip, 100 = full flip

  /* document defaults */
  pageSize: 'A4',
  orientation: 'portrait',
  margin: 72,
  paper: 'blank',              // blank | ruled | grid | dots | cornell | music | iso
  ruleSpacing: 32,
  fontFamily: "Inter, 'Segoe UI', system-ui, sans-serif",
  fontSize: 16,
  lineHeight: 1.6,
  spellcheck: true,
  grammar: true,               // offline grammar & spelling suggestions (see grammar.js)

  /* input routing */
  inputMode: 'auto',           // auto | penOnly | mouseAsPen
  mouseDraws: true,            // when no stylus present, the mouse draws
  touchDraws: true,
  palmRejection: true,
  eraserButton: true,          // pen's barrel/eraser button erases
  hoverPreview: true,

  /* assist */
  shapeAssist: 55,             // 0 off .. 100 aggressive
  handwritingAssist: 35,       // beautify handwriting after each stroke
  handwritingBaseline: 40,     // straighten drift along the writing line
  liveSmoothing: 55,           // pulled-string smoothing while drawing
  snapToGrid: false,
  gridStep: 24,
  symmetry: 'off',             // off | vertical | horizontal | quad | radial
  symmetryCount: 6,

  /* pen engine */
  pressure: true,
  pressureCurve: 60,
  eraserMode: 'area',          // area | stroke | page
  eraserSize: 20,
  canvasQuality: 'auto',
  inkUnderText: false,

  /* brushes */
  brushes: seedBrushes(),
  activeBrushId: null,
  recentColors: ['#17171b', '#d6334c', '#1e88e5', '#1f8f5f', '#f9a825'],
  favoriteColors: ['#17171b', '#d6334c', '#1e88e5', '#ffd84d'],
  color: 'ink',

  /* behaviour */
  autosave: true,
  autosaveInterval: 4,
  zoomStep: 10,
  defaultMode: 'text',
  confirmDelete: true,
  pdfImportMode: 'ask',
  recentLimit: 24,
  startScreen: 'home',         // home | lastDoc | blank
};

let state = load();
function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    const merged = { ...DEFAULTS, ...raw };
    if (!Array.isArray(merged.brushes) || !merged.brushes.length) merged.brushes = seedBrushes();
    merged.brushes = merged.brushes.map(b => ({ ...brushDefaults(b.engine || 'pen'), ...b }));
    if (!merged.activeBrushId || !merged.brushes.some(b => b.id === merged.activeBrushId)) merged.activeBrushId = merged.brushes[0].id;
    return merged;
  } catch {
    const d = { ...DEFAULTS, brushes: seedBrushes() };
    d.activeBrushId = d.brushes[0].id; return d;
  }
}

const listeners = new Set();
export const settings = {
  get all() { return state; },
  get(k) { return state[k]; },
  set(k, v) { if (state[k] === v) return v; state[k] = v; save(); emit([k]); return v; },
  patch(obj) {
    const keys = Object.keys(obj).filter(k => state[k] !== obj[k]);
    if (!keys.length) return;
    Object.assign(state, obj); save(); emit(keys);
  },
  reset() { const d = { ...DEFAULTS, brushes: seedBrushes() }; d.activeBrushId = d.brushes[0].id; state = d; save(); emit(Object.keys(d)); },
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  export() { return JSON.stringify(state, null, 2); },
  import(json) { const o = typeof json === 'string' ? JSON.parse(json) : json; state = { ...DEFAULTS, ...o }; save(); emit(Object.keys(state)); },

  /* ---- brushes ---- */
  brushes() { return state.brushes; },
  brush(id = state.activeBrushId) { return state.brushes.find(b => b.id === id) || state.brushes[0]; },
  activeBrush() { return this.brush(state.activeBrushId); },
  setActiveBrush(id) { if (state.brushes.some(b => b.id === id)) { state.activeBrushId = id; save(); emit(['activeBrushId']); } },
  patchBrush(id, patch) {
    const b = state.brushes.find(x => x.id === id); if (!b) return;
    Object.assign(b, patch); save(); emit(['brushes']);
  },
  addBrush(engine, patch = {}) {
    const b = { ...brushDefaults(engine), id: 'br_' + engine + '_' + Math.random().toString(36).slice(2, 7), ...patch };
    state.brushes.push(b); save(); emit(['brushes']); return b;
  },
  duplicateBrush(id) {
    const b = this.brush(id); if (!b) return;
    const copy = { ...b, id: 'br_' + b.engine + '_' + Math.random().toString(36).slice(2, 7), name: b.name + ' copy', favorite: false };
    state.brushes.push(copy); save(); emit(['brushes']); return copy;
  },
  removeBrush(id) {
    if (state.brushes.length <= 1) return false;
    state.brushes = state.brushes.filter(b => b.id !== id);
    if (state.activeBrushId === id) state.activeBrushId = state.brushes[0].id;
    save(); emit(['brushes', 'activeBrushId']); return true;
  },
  toggleFavoriteBrush(id) { const b = this.brush(id); if (!b) return; b.favorite = !b.favorite; save(); emit(['brushes']); },
  resetBrush(id) { const b = this.brush(id); if (!b) return; Object.assign(b, brushDefaults(b.engine), { id: b.id, name: b.name, favorite: b.favorite }); save(); emit(['brushes']); },

  /* ---- colours ---- */
  useColor(hex) {
    if (!hex || hex === 'ink') { state.color = 'ink'; save(); emit(['color']); return; }
    state.color = hex;
    state.recentColors = [hex, ...state.recentColors.filter(c => c !== hex)].slice(0, 18);
    save(); emit(['color', 'recentColors']);
  },
  toggleFavoriteColor(hex) {
    const has = state.favoriteColors.includes(hex);
    state.favoriteColors = has ? state.favoriteColors.filter(c => c !== hex) : [...state.favoriteColors, hex].slice(0, 24);
    save(); emit(['favoriteColors']);
  },
};

function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* quota / private mode */ } }
function emit(keys) { for (const fn of listeners) { try { fn(keys, state); } catch (e) { console.error(e); } } }

export function pageGeometry(override = {}) {
  const s = { ...state, ...override };
  const base = PAGE_SIZES[s.pageSize] || PAGE_SIZES.A4;
  const w = s.orientation === 'landscape' ? base.h : base.w;
  const h = s.orientation === 'landscape' ? base.w : base.h;
  return { w, h, margin: s.margin, paper: s.paper, ruleSpacing: s.ruleSpacing };
}

export function resolvedTheme() {
  let t = state.theme;
  if (t === 'system') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  return t;
}
export function isDarkTheme() { const t = resolvedTheme(); return t === 'dark' || t === 'contrast'; }

export function applyTheme() {
  const root = document.documentElement;
  root.dataset.theme = resolvedTheme();
  root.style.setProperty('--accent', state.accent);
  root.style.setProperty('--ui-scale', (state.uiScale / 100).toFixed(2));
  root.dataset.reduceMotion = state.reduceMotion ? 'on' : 'off';
  root.dataset.rulers = state.showRulers ? 'on' : 'off';
  root.dataset.statusbar = state.showStatusBar ? 'on' : 'off';
  root.dataset.density = state.density;
  root.dataset.darkPaper = state.darkPaper ? 'on' : 'off';
  document.dispatchEvent(new CustomEvent('dp:theme', { detail: { theme: resolvedTheme() } }));
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (state.theme === 'system') applyTheme(); });
