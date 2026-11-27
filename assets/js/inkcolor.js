/* Driftpage — theme-aware ink colour.

   The problem: you draw a white line in dark mode, switch to light mode, and
   the line vanishes into the paper. Or you write in black on dark paper and
   can't see it at all.

   How this module solves it. Every stroke stores *how* its colour was chosen,
   not just the final pixel value:

     color: 'ink'        → the default writing colour. Resolves to near-black on
                           light paper and near-white on dark paper. Always legible.
     color: '#d6334c',
     mode: 'adaptive'    → a real colour the user picked, remembered together with
                           the paper it was drawn on (`onDark`). If the paper is
                           now the other kind and the colour would disappear into
                           it, its lightness is mirrored so it keeps the same hue
                           and the same contrast. Mid-tone colours are left alone.
     mode: 'fixed'       → never touched. For colours that mean something exact
                           (a brand red, a highlight) the user can lock.

   Nothing is baked into the saved pixels: strokes keep their authored value, so
   switching theme back and forth is lossless either way. */

import { isDarkTheme, settings } from './settings.js';

export const INK_LIGHT = '#17171b';   // ink on light paper
export const INK_DARK = '#f3f4f7';    // ink on dark paper

/* ---------------------------------- conversions --------------------------------- */
export function hexToRgb(hex) {
  let h = String(hex || '').trim().replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  if (h.length === 8) h = h.slice(0, 6);
  const n = parseInt(h || '000000', 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
export const rgbToHex = ({ r, g, b }) =>
  '#' + [r, g, b].map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');

export function rgbToHsl({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0; const l = (max + min) / 2;
  const d = max - min;
  if (d) {
    s = l > .5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0));
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return { h, s, l };
}
export function hslToRgb({ h, s, l }) {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

/* relative luminance, 0 (black) … 1 (white) */
export function luminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); };
  return .2126 * f(r) + .7152 * f(g) + .0722 * f(b);
}
export function contrastRatio(a, b) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + .05) / (Math.min(la, lb) + .05);
}

/* ------------------------------- the main resolver ------------------------------ */
/* Exports and print always go onto white paper, whatever theme the app is in.
   Wrapping the render in forcePaper('light', …) makes every stroke resolve as if
   the page were white, so a note written in dark mode prints as dark ink. */
let forcedPaper = null;
export function forcePaper(which, fn) {
  const prev = forcedPaper;
  forcedPaper = which;
  try { return fn(); } finally { forcedPaper = prev; }
}
/* Same idea, but sticky — used while printing, where the whole page is redrawn
   on white and there is no single call to wrap. */
export function setPaperOverride(which) { forcedPaper = which || null; }

function darkPaperNow() {
  if (forcedPaper) return forcedPaper === 'dark';
  return isDarkTheme() && settings.get('darkPaper');
}

/** Paper colour the ink is sitting on, for the current theme. */
export function paperColor() { return darkPaperNow() ? '#15161a' : '#ffffff'; }

/**
 * What to actually paint with.
 * @param {string} color  'ink' or a hex value
 * @param {object} opts   { mode:'adaptive'|'fixed', onDark:boolean }  how it was authored
 */
export function resolveInk(color, opts = {}) {
  const dark = darkPaperNow();
  if (!color || color === 'ink') return dark ? INK_DARK : INK_LIGHT;

  const hex = String(color);
  if (opts.mode === 'fixed' || !settings.get('inkAdapts')) return hex;

  const authoredOnDark = !!opts.onDark;
  if (authoredOnDark === dark) return hex;          // same kind of paper, nothing to do

  const strength = Math.max(0, Math.min(1, (settings.get('adaptStrength') ?? 100) / 100));
  if (!strength) return hex;

  const paper = dark ? '#15161a' : '#ffffff';
  // Only step in when the colour would be hard to see on the paper it's now on.
  if (contrastRatio(hex, paper) >= 3.2) return hex;

  // Mirror lightness: hue and saturation survive, so a pale blue note written on
  // dark paper becomes a deep blue note on white paper — same colour, still readable.
  const hsl = rgbToHsl(hexToRgb(hex));
  const mirrored = { ...hsl, l: 1 - hsl.l };
  // keep it off the extremes so pure white doesn't become pure black
  mirrored.l = Math.max(.08, Math.min(.92, mirrored.l));
  const out = rgbToHex(hslToRgb(mirrored));
  return strength >= 1 ? out : mixHex(hex, out, strength);
}

export function mixHex(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return rgbToHex({ r: A.r + (B.r - A.r) * t, g: A.g + (B.g - A.g) * t, b: A.b + (B.b - A.b) * t });
}

/** Tag a stroke with how its colour was authored, so it can be resolved later. */
export function authorInk(color) {
  return { color: color || 'ink', colorMode: 'adaptive', onDark: darkPaperNow() };
}

/** Swatch preview colour for UI chips (so 'ink' shows the right dot). */
export function swatchColor(color) { return resolveInk(color, { mode: 'adaptive', onDark: darkPaperNow() }); }

/** rgba() string for a resolved colour plus alpha. */
export function withAlpha(hex, a) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${Math.max(0, Math.min(1, a))})`;
}
