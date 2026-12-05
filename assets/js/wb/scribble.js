/* Whiteboard — "ink remove": scribble back and forth over something to delete
   it. A stroke counts as a scribble when it keeps reversing direction and packs
   a long path into a small area; it only deletes when it also crosses something
   repeatedly, so ordinary writing in empty space is left alone. */
import { resample, boundsOfPts, inPolygon, overlap } from './geom.js';
import { bounds, crossings, outlines, isSolid } from './model.js';

export const LEVELS = {
  high: { reversals: 3, density: 2.2, cross: 2 },
  medium: { reversals: 4, density: 2.8, cross: 2 },
  low: { reversals: 6, density: 3.6, cross: 3 },
};

/** Number of times the path turns back, measured along the best of 8 axes. */
export function reversals(path, minTravel) {
  let best = 0;
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 8, c = Math.cos(a), s = Math.sin(a);
    let dir = 0, ext = path[0][0] * c + path[0][1] * s, n = 0;
    for (const p of path) {
      const v = p[0] * c + p[1] * s;
      if (dir === 0) { if (Math.abs(v - ext) > minTravel) { dir = Math.sign(v - ext); ext = v; } }
      else if ((v - ext) * dir > 0) ext = v;
      else if ((ext - v) * dir > minTravel) { dir = -dir; ext = v; n++; }
    }
    if (n > best) best = n;
  }
  return best;
}

export function isScribble(pts, level = 'medium', zoom = 1) {
  if (pts.length < 8) return false;
  const L = LEVELS[level] || LEVELS.medium;
  const b = boundsOfPts(pts), diag = Math.hypot(b.w, b.h);
  if (diag * zoom < 14) return false;
  const path = resample(pts, Math.max(1.5 / zoom, diag / 120));
  let len = 0;
  for (let i = 1; i < path.length; i++) len += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  return len / diag >= L.density && reversals(path, Math.max(6 / zoom, diag * .22)) >= L.reversals;
}

/**
 * Which objects does this scribble remove?
 * opts: { level, zoom, shapes (also remove shapes/text/images), word (grow to
 *         the whole word/group of writing) }
 */
export function scribbleTargets(pts, objects, opts) {
  if (!isScribble(pts, opts.level, opts.zoom)) return [];
  const L = LEVELS[opts.level] || LEVELS.medium;
  const sb = boundsOfPts(pts);
  const path = resample(pts, 3 / opts.zoom);
  const found = new Set();
  for (const o of objects) {
    if (o.locked || !overlap(sb, bounds(o))) continue;
    if (o.type !== 'ink' && !opts.shapes) continue;
    const n = crossings(path, o);
    if (o.type === 'ink') {
      /* either crossed repeatedly, or small enough to be buried in the scribble */
      const b = bounds(o);
      const buried = n >= 1 && b.x >= sb.x && b.y >= sb.y && b.x + b.w <= sb.x + sb.w && b.y + b.h <= sb.y + sb.h;
      if (n >= L.cross || buried) found.add(o);
    } else if (isSolid(o)) {
      /* a big picture is only removed when the scribble really covers it, so
         shading a corner of a photo doesn't throw the photo away */
      const b = bounds(o);
      const w = Math.max(0, Math.min(sb.x + sb.w, b.x + b.w) - Math.max(sb.x, b.x));
      const h = Math.max(0, Math.min(sb.y + sb.h, b.y + b.h) - Math.max(sb.y, b.y));
      const poly = outlines(o)[0].pts;
      if ((w * h) / Math.max(1, b.w * b.h) >= .4 && path.some(p => inPolygon(p[0], p[1], poly))) found.add(o);
    } else if (n >= L.cross + 1) found.add(o);
  }
  if (opts.word) growWord(found, objects);
  return [...found];
}

/* Writing is made of many strokes. Starting from the ones that were crossed,
   pull in strokes written right next to them at about the same time. */
function growWord(found, objects) {
  const ink = objects.filter(o => o.type === 'ink' && !o.hl && !o.locked);
  const queue = [...found].filter(o => o.type === 'ink' && !o.hl);
  while (queue.length) {
    const a = queue.pop(), ab = bounds(a);
    for (const o of ink) {
      if (found.has(o) || Math.abs((o.t || 0) - (a.t || 0)) > 2500) continue;
      const b = bounds(o);
      const size = Math.max(10, Math.min(60, Math.max(ab.h, b.h)));
      const gx = Math.max(0, Math.max(ab.x, b.x) - Math.min(ab.x + ab.w, b.x + b.w));
      const gy = Math.max(0, Math.max(ab.y, b.y) - Math.min(ab.y + ab.h, b.y + b.h));
      if (gx <= size * .55 && gy <= size * .3) { found.add(o); queue.push(o); }
    }
  }
}
