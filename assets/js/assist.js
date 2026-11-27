/* Driftpage — drawing and handwriting assistance.

   Three separate helpers, each with its own intensity so you can have a lot of
   one and none of another:

   1. Live smoothing — while the pen is down. A "pulled string" filter: the drawn
      point chases the real pointer instead of following it exactly, which removes
      the shake without the lag feeling of a heavy average.

   2. Shape assist — when you lift the pen, if what you drew is close enough to a
      line, arrow, rectangle, ellipse, triangle or polygon, it is replaced by the
      clean version. Intensity decides how close "close enough" is; at 0 nothing
      is ever replaced.

   3. Handwriting assist — the fix for "my handwriting feels off". It simplifies
      the path, re-fits a smooth curve through it, damps curvature spikes (the
      wobble you get from a slow hand) and optionally straightens the baseline
      drift so a line of writing doesn't slope downhill. Intensity is continuous:
      at low values it only removes jitter, at high values letters get noticeably
      rounder and more even. */

import { clamp, dist, bboxOf, distToSegment } from './util.js';
import { resample } from './brushes.js';

/* ----------------------------- 1. live smoothing ---------------------------- */
export class LiveSmoother {
  constructor(strength = 55) { this.set(strength); this.pt = null; }
  set(strength) {
    const s = clamp(strength / 100, 0, 1);
    // follow factor: 1 = no smoothing, ~0.12 = very heavy
    this.follow = 1 - s * 0.88;
    this.strength = s;
  }
  reset(pt) { this.pt = pt ? { ...pt } : null; return this.pt; }
  push(pt) {
    if (!this.pt) return this.reset(pt);
    const f = this.follow;
    this.pt = {
      ...pt,
      x: this.pt.x + (pt.x - this.pt.x) * f,
      y: this.pt.y + (pt.y - this.pt.y) * f,
      // pressure is smoothed harder; raw pressure is noisy on most digitisers
      p: (this.pt.p ?? pt.p ?? .5) + ((pt.p ?? .5) - (this.pt.p ?? pt.p ?? .5)) * Math.min(1, f * 1.6),
    };
    return this.pt;
  }
}

/* ------------------------------ 2. shape assist ----------------------------- */
function rdp(points, eps) {
  if (points.length < 3) return points.slice();
  let maxD = 0, idx = 0;
  const a = points[0], b = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const d = distToSegment(points[i], a, b);
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD <= eps) return [a, b];
  return [...rdp(points.slice(0, idx + 1), eps).slice(0, -1), ...rdp(points.slice(idx), eps)];
}
export { rdp };

/** How many times the stroke turns back on itself by more than ~50°. */
function countReversals(pts) {
  if (pts.length < 6) return 0;
  const step = Math.max(1, Math.floor(pts.length / 48));
  let prev = null, turns = 0, run = 0, opp = 0;
  for (let i = step; i < pts.length; i += step) {
    const a = Math.atan2(pts[i].y - pts[i - step].y, pts[i].x - pts[i - step].x);
    if (prev !== null) {
      let d = a - prev;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      if (run === 0 || Math.sign(d) === Math.sign(run)) {
        run += d;
        opp *= 0.5;                 // a stray wobble against the sweep decays away
      } else {
        opp += d;
        // only a sustained turn the other way counts: an arc drawn by a shaky
        // hand jitters both ways without ever really reversing
        if (Math.abs(opp) > 1.1) { turns++; run = opp; opp = 0; }
      }
    }
    prev = a;
  }
  return turns;
}

const pathLength = (pts) => {
  let L = 0; for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]); return L;
};
const lerpPts = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => ({
  x: a.x + (b.x - a.x) * (i / n), y: a.y + (b.y - a.y) * (i / n), p: .6, t: i * 8,
}));

function polyFrom(corners, closed, per = 14) {
  const out = [];
  const list = closed ? [...corners, corners[0]] : corners;
  for (let i = 1; i < list.length; i++) out.push(...lerpPts(list[i - 1], list[i], per).slice(i === 1 ? 0 : 1));
  return out.map((p, i) => ({ ...p, t: i * 8 }));
}
function ellipsePts(cx, cy, rx, ry, rot = 0, n = 72) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = Math.cos(a) * rx, y = Math.sin(a) * ry;
    out.push({ x: cx + x * Math.cos(rot) - y * Math.sin(rot), y: cy + x * Math.sin(rot) + y * Math.cos(rot), p: .6, t: i * 8 });
  }
  return out;
}

/**
 * Try to replace a freehand stroke with a clean shape.
 * @returns {{points:Array, kind:string}|null}
 */
export function recognizeShape(points, intensity = 55) {
  const I = clamp(intensity / 100, 0, 1);
  if (!I || points.length < 6) return null;

  const bb = bboxOf(points);
  const w = bb.x2 - bb.x1, h = bb.y2 - bb.y1;
  const diag = Math.hypot(w, h);
  if (diag < 18) return null;

  // tolerance grows with intensity: a sloppier drawing still snaps at high settings
  /* Writing is full of small direction reversals; a drawn shape is not. If the
     stroke keeps changing its mind, it is handwriting and must be left alone —
     otherwise a wavy word gets "helpfully" flattened into a straight line. */
  const reversals = countReversals(points);
  if (reversals > 2) return null;

  const tol = diag * (0.035 + 0.075 * I);
  const first = points[0], last = points[points.length - 1];
  const closed = dist(first, last) < diag * (0.12 + 0.18 * I);
  const corners = rdp(points, tol);

  /* --- straight line --- */
  if (!closed && corners.length === 2) {
    // a line has to be genuinely straight, not merely straight-ish at this
    // tolerance: measure the real deviation against a much tighter bar
    let maxDev = 0;
    for (const p of points) maxDev = Math.max(maxDev, distToSegment(p, first, last));
    const straightEnough = maxDev <= diag * (0.012 + 0.03 * I);
    if (straightEnough && reversals <= 1) return { points: lerpPts(first, last, 24), kind: 'line' };
    return null;
  }

  /* --- arrow: a long stroke whose tail doubles back twice near the end --- */
  if (!closed && corners.length >= 4 && corners.length <= 6) {
    const shaftEnd = corners[corners.length - 3];
    const tipDist = dist(shaftEnd, last);
    // the shaft has to be a straight run, or a wavy scribble that happens to
    // end with a flick would be turned into an arrow
    const shaftCut = points.findIndex(p => dist(p, shaftEnd) < tol);
    const shaft = points.slice(0, shaftCut > 2 ? shaftCut : points.length - 2);
    let shaftDev = 0;
    for (const p of shaft) shaftDev = Math.max(shaftDev, distToSegment(p, first, shaftEnd));
    const shaftStraight = shaft.length > 2 && shaftDev < diag * 0.06;
    if (shaftStraight && tipDist < diag * 0.45 && dist(first, shaftEnd) > diag * 0.45) {
      const dir = Math.atan2(shaftEnd.y - first.y, shaftEnd.x - first.x);
      const head = Math.max(10, diag * 0.16);
      const p1 = { x: shaftEnd.x - Math.cos(dir - 0.42) * head, y: shaftEnd.y - Math.sin(dir - 0.42) * head, p: .6 };
      const p2 = { x: shaftEnd.x - Math.cos(dir + 0.42) * head, y: shaftEnd.y - Math.sin(dir + 0.42) * head, p: .6 };
      return {
        points: [...lerpPts(first, shaftEnd, 20), ...lerpPts(shaftEnd, p1, 6), ...lerpPts(p1, shaftEnd, 6), ...lerpPts(shaftEnd, p2, 6)]
          .map((p, i) => ({ ...p, t: i * 8 })),
        kind: 'arrow',
      };
    }
  }

  if (!closed) return null;

  /* --- circle / ellipse: distance from centre stays roughly constant --- */
  const cx = (bb.x1 + bb.x2) / 2, cy = (bb.y1 + bb.y2) / 2;
  const rx = w / 2, ry = h / 2;
  let ellErr = 0;
  for (const p of points) {
    const k = Math.hypot((p.x - cx) / (rx || 1), (p.y - cy) / (ry || 1));
    ellErr += Math.abs(k - 1);
  }
  ellErr /= points.length;
  if (ellErr < 0.09 + 0.1 * I) {
    const near = Math.abs(w - h) < Math.max(w, h) * (0.1 + 0.14 * I);
    const r = (rx + ry) / 2;
    return near
      ? { points: ellipsePts(cx, cy, r, r), kind: 'circle' }
      : { points: ellipsePts(cx, cy, rx, ry), kind: 'ellipse' };
  }

  /* --- polygon by corner count (closed shapes get one corner duplicated) --- */
  const cs = corners.slice(0, -1);
  if (cs.length === 3) return { points: polyFrom(cs, true), kind: 'triangle' };
  if (cs.length === 4) {
    // square it up if the corners are near-axis-aligned
    const axis = cs.every(c => Math.min(Math.abs(c.x - bb.x1), Math.abs(c.x - bb.x2)) < tol * 1.6
      && Math.min(Math.abs(c.y - bb.y1), Math.abs(c.y - bb.y2)) < tol * 1.6);
    if (axis) {
      const sq = Math.abs(w - h) < Math.max(w, h) * (0.08 + 0.12 * I);
      const s = (w + h) / 2;
      const x2 = sq ? bb.x1 + s : bb.x2, y2 = sq ? bb.y1 + s : bb.y2;
      return {
        points: polyFrom([{ x: bb.x1, y: bb.y1 }, { x: x2, y: bb.y1 }, { x: x2, y: y2 }, { x: bb.x1, y: y2 }], true),
        kind: sq ? 'square' : 'rectangle',
      };
    }
    return { points: polyFrom(cs, true), kind: 'quad' };
  }
  if (cs.length === 5 || cs.length === 6) return { points: polyFrom(cs, true), kind: 'polygon' };

  return null;
}

/* --------------------------- 3. handwriting assist -------------------------- */
/** Mean absolute turn angle, a decent proxy for "is this writing or a shape". */
function wobbliness(pts) {
  if (pts.length < 5) return 0;
  let sum = 0, n = 0;
  for (let i = 2; i < pts.length; i++) {
    const a1 = Math.atan2(pts[i - 1].y - pts[i - 2].y, pts[i - 1].x - pts[i - 2].x);
    const a2 = Math.atan2(pts[i].y - pts[i - 1].y, pts[i].x - pts[i - 1].x);
    let d = a2 - a1;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    sum += Math.abs(d); n++;
  }
  return n ? sum / n : 0;
}

/** Damp sudden curvature changes without flattening real corners. */
function dampCurvature(pts, amount) {
  if (pts.length < 5 || amount <= 0) return pts;
  const out = pts.map(p => ({ ...p }));
  const passes = 1 + Math.round(amount * 3);
  for (let pass = 0; pass < passes; pass++) {
    for (let i = 2; i < out.length - 2; i++) {
      const prev = out[i - 1], next = out[i + 1];
      const midX = (prev.x + next.x) / 2, midY = (prev.y + next.y) / 2;
      // how sharp is this point? keep deliberate corners, smooth the shivers
      const sharp = Math.hypot(out[i].x - midX, out[i].y - midY);
      const localLen = (dist(prev, out[i]) + dist(out[i], next)) / 2 || 1;
      const ratio = clamp(sharp / (localLen * 1.5), 0, 1);
      const k = amount * 0.55 * (1 - ratio * 0.65);
      out[i].x += (midX - out[i].x) * k;
      out[i].y += (midY - out[i].y) * k;
    }
  }
  return out;
}

/** Rotate the stroke slightly so a line of writing sits level. */
function levelBaseline(pts, amount) {
  if (pts.length < 8 || amount <= 0) return pts;
  const bb = bboxOf(pts);
  const w = bb.x2 - bb.x1, h = bb.y2 - bb.y1;
  if (w < h * 1.4) return pts;                 // a tall stroke is a letter, not a line
  // least-squares fit through the lower edge of the stroke (its baseline)
  const bins = 12, lows = [];
  for (let i = 0; i < bins; i++) {
    const x1 = bb.x1 + (w * i) / bins, x2 = bb.x1 + (w * (i + 1)) / bins;
    let best = null;
    for (const p of pts) if (p.x >= x1 && p.x <= x2 && (!best || p.y > best.y)) best = p;
    if (best) lows.push(best);
  }
  if (lows.length < 4) return pts;
  const n = lows.length;
  const mx = lows.reduce((s, p) => s + p.x, 0) / n;
  const my = lows.reduce((s, p) => s + p.y, 0) / n;
  let num = 0, den = 0;
  for (const p of lows) { num += (p.x - mx) * (p.y - my); den += (p.x - mx) ** 2; }
  const slope = den ? num / den : 0;
  const ang = Math.atan(slope) * amount;        // only correct part of the slope
  if (Math.abs(ang) < 0.004) return pts;
  const cos = Math.cos(-ang), sin = Math.sin(-ang);
  return pts.map(p => {
    const dx = p.x - mx, dy = p.y - my;
    return { ...p, x: mx + dx * cos - dy * sin, y: my + dx * sin + dy * cos };
  });
}

/**
 * Clean up a handwriting stroke.
 * @param {Array} points
 * @param {object} o  { intensity 0-100, baseline 0-100, shapeLike:boolean }
 */
export function beautifyHandwriting(points, { intensity = 35, baseline = 40 } = {}) {
  const I = clamp(intensity / 100, 0, 1);
  if (!I || points.length < 5) return points;

  const wob = wobbliness(points);
  const bb = bboxOf(points);
  const diag = Math.hypot(bb.x2 - bb.x1, bb.y2 - bb.y1) || 1;

  // 1. drop the points that carry no information (digitiser noise)
  const eps = diag * 0.004 * (0.5 + I);
  let out = rdp(points, eps);
  if (out.length < 3) out = points.slice();

  // 2. re-fit a smooth curve through what's left, evenly spaced
  out = resample(out, Math.max(1, diag * 0.012));

  // 3. damp the wobble. Writing (lots of small turns) gets more help than a
  //    deliberate long curve, which we leave nearly alone.
  const writingLike = clamp(wob / 0.55, 0, 1);
  out = dampCurvature(out, I * (0.45 + 0.55 * writingLike));

  // 4. level the line so it stops sloping downhill
  out = levelBaseline(out, clamp(baseline / 100, 0, 1) * I);

  // carry the original pressure/time stamps across by nearest position
  return out.map((p, i) => ({
    ...p,
    p: p.p ?? points[Math.min(i, points.length - 1)].p ?? .5,
    t: p.t ?? points[Math.min(i, points.length - 1)].t ?? i * 8,
  }));
}

/* ------------------------------- helpers ----------------------------------- */
export function snapPointToGrid(pt, step) {
  if (!step) return pt;
  return { ...pt, x: Math.round(pt.x / step) * step, y: Math.round(pt.y / step) * step };
}

/** Mirror a stroke's points for symmetry drawing. Returns extra point arrays. */
export function symmetryCopies(points, mode, count, size) {
  if (!mode || mode === 'off' || !points.length) return [];
  const cx = size.w / 2, cy = size.h / 2;
  const mirX = pts => pts.map(p => ({ ...p, x: 2 * cx - p.x }));
  const mirY = pts => pts.map(p => ({ ...p, y: 2 * cy - p.y }));
  if (mode === 'vertical') return [mirX(points)];
  if (mode === 'horizontal') return [mirY(points)];
  if (mode === 'quad') return [mirX(points), mirY(points), mirY(mirX(points))];
  if (mode === 'radial') {
    const n = clamp(count || 6, 2, 24);
    const out = [];
    for (let i = 1; i < n; i++) {
      const a = (i / n) * Math.PI * 2, cos = Math.cos(a), sin = Math.sin(a);
      out.push(points.map(p => {
        const dx = p.x - cx, dy = p.y - cy;
        return { ...p, x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
      }));
    }
    return out;
  }
  return [];
}

/** Straighten / smooth an existing stroke on demand (right-rail tools). */
export function autoSmoothStroke(points, amount = 0.6) {
  if (points.length < 4) return points;
  const bb = bboxOf(points);
  const diag = Math.hypot(bb.x2 - bb.x1, bb.y2 - bb.y1) || 1;
  let out = rdp(points, diag * 0.006 * amount);
  out = resample(out, Math.max(1, diag * 0.01));
  return dampCurvature(out, clamp(amount, 0, 1));
}
export function straightenStroke(points) {
  if (points.length < 2) return points;
  return lerpPts(points[0], points[points.length - 1], 24);
}
