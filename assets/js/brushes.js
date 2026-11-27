/* Driftpage — brush engine.

   One function paints every brush: `paintStroke(ctx, stroke)`. A stroke carries a
   frozen copy of the brush settings it was drawn with, so editing a brush later
   never rewrites old artwork.

   Grain, scatter and jitter all come from a seeded PRNG keyed to the stroke id,
   so a stroke looks pixel-identical every time it is redrawn — zooming, undo and
   theme switches don't reshuffle the texture. */

import { resolveInk, withAlpha, hexToRgb } from './inkcolor.js';
import { clamp } from './util.js';

/* ----------------------------- seeded randomness ---------------------------- */
function seedFrom(str = '') {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let s = seed || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

/* --------------------------------- geometry --------------------------------- */
/** Centripetal Catmull-Rom resample: gives the path even spacing and soft corners. */
export function resample(points, step = 1.5) {
  if (points.length < 3) return points.slice();
  const out = [points[0]];
  const pt = (i) => points[clamp(i, 0, points.length - 1)];
  let carry = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = pt(i - 1), p1 = pt(i), p2 = pt(i + 1), p3 = pt(i + 2);
    const seg = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const n = Math.max(1, Math.ceil((seg + carry) / step));
    for (let k = 1; k <= n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      out.push({
        x: .5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: .5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
        p: (p1.p ?? .5) + ((p2.p ?? .5) - (p1.p ?? .5)) * t,
        t: (p1.t ?? 0) + ((p2.t ?? 0) - (p1.t ?? 0)) * t,
      });
    }
    carry = 0;
  }
  return out;
}

/** Per-point width for a stroke, honouring pressure, speed and taper. */
export function widthProfile(stroke) {
  const b = stroke.brush;
  const pts = stroke.points;
  const n = pts.length;
  const base = b.size;
  const minR = clamp(b.minSize ?? .35, .02, 1);
  const curve = (v) => Math.pow(clamp(v, 0, 1), 1 + (1 - (b.pressureCurve ?? .6)) * 1.2);

  // speed, normalised and smoothed, so a fast flick thins the line like a real nib
  const speeds = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const dt = Math.max(1, (pts[i].t || 0) - (pts[i - 1].t || 0));
    speeds[i] = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) / dt;
  }
  let maxS = 0; for (const s of speeds) if (s > maxS) maxS = s;
  const smoothSpeed = speeds.map((s, i) => {
    const a = speeds[Math.max(0, i - 2)], c = speeds[Math.min(n - 1, i + 2)];
    return maxS ? ((a + s + c) / 3) / maxS : 0;
  });

  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const pr = curve(pts[i].p ?? .5);
    let f = 1 - (b.pressureSize ?? .7) * (1 - pr);                 // pressure
    f *= 1 - (b.velocitySize ?? .2) * smoothSpeed[i];              // speed
    f = minR + (1 - minR) * clamp(f, 0, 1);

    // taper: ease the first/last stretch of the stroke so it starts and ends like a nib
    const inLen = Math.max(1, Math.round(n * clamp(b.taperIn ?? 0, 0, .5)));
    const outLen = Math.max(1, Math.round(n * clamp(b.taperOut ?? 0, 0, .5)));
    if (b.taperIn && i < inLen) f *= .25 + .75 * Math.sin((i / inLen) * Math.PI / 2);
    if (b.taperOut && i > n - outLen) f *= .2 + .8 * Math.sin(((n - i) / outLen) * Math.PI / 2);

    out[i] = Math.max(.25, base * f);
  }
  return out;
}

/* ---------------------------- ribbon (solid nibs) --------------------------- */
function ribbonPath(pts, widths) {
  const left = [], right = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let nx = -(b.y - a.y), ny = (b.x - a.x);
    const len = Math.hypot(nx, ny) || 1;
    nx /= len; ny /= len;
    const r = widths[i] / 2;
    left.push({ x: pts[i].x + nx * r, y: pts[i].y + ny * r });
    right.push({ x: pts[i].x - nx * r, y: pts[i].y - ny * r });
  }
  const p = new Path2D();
  p.moveTo(left[0].x, left[0].y);
  for (let i = 1; i < left.length; i++) p.lineTo(left[i].x, left[i].y);
  for (let i = right.length - 1; i >= 0; i--) p.lineTo(right[i].x, right[i].y);
  p.closePath();
  return p;
}

/* ------------------------------- dab stamping ------------------------------- */
function walk(pts, widths, spacingRatio, fn) {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    const w = (widths[i] + widths[i - 1]) / 2;
    const step = Math.max(.6, w * Math.max(.02, spacingRatio));
    let t = 0;
    while (acc + (seg - t) >= step) {
      const need = step - acc;
      t += need; acc = 0;
      const k = seg ? t / seg : 0;
      fn({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }, w, Math.atan2(b.y - a.y, b.x - a.x), i);
    }
    acc += seg - t;
  }
  if (pts.length === 1) fn(pts[0], widths[0], 0, 0);
}

function softDab(ctx, x, y, r, color, alpha, hardness) {
  const h = clamp(hardness ?? .8, 0, 1);
  if (h > .96) {
    ctx.fillStyle = withAlpha(color, alpha);
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    return;
  }
  const g = ctx.createRadialGradient(x, y, Math.max(0.01, r * h * 0.9), x, y, Math.max(r, 0.1));
  g.addColorStop(0, withAlpha(color, alpha));
  g.addColorStop(1, withAlpha(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

/* ------------------------------- main painter -------------------------------- */
export function paintStroke(ctx, stroke, { live = false } = {}) {
  const b = stroke.brush || {};
  const pts = stroke.points;
  if (!pts || !pts.length) return;

  const color = resolveInk(stroke.color, { mode: stroke.colorMode, onDark: stroke.onDark });
  const widths = stroke._w || widthProfile(stroke);
  const rand = rng(seedFrom(stroke.id || 'x') + (b.engine || '').length);

  ctx.save();
  ctx.globalCompositeOperation = b.engine === 'eraser' ? 'destination-out' : (b.blend || 'source-over');
  const A = clamp((b.opacity ?? 1) * (b.flow ?? 1), 0.01, 1);

  /* a filled region traced from a closed shape (the bucket tool) */
  if (stroke.fillShape) {
    ctx.globalAlpha = A;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    return;
  }

  switch (b.engine) {
    case 'pen':
    case 'fountain':
    case 'brush':
    case 'marker':
    case 'eraser': {
      ctx.fillStyle = b.engine === 'eraser' ? '#000' : color;
      ctx.globalAlpha = b.engine === 'eraser' ? 1 : A;
      if (pts.length === 1) {
        ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, widths[0] / 2, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fill(ribbonPath(pts, widths));
        // round the ends so short taps and stroke joins don't look chopped
        ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, widths[0] / 2, 0, Math.PI * 2); ctx.fill();
        const L = pts.length - 1;
        ctx.beginPath(); ctx.arc(pts[L].x, pts[L].y, widths[L] / 2, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }

    case 'highlighter': {
      // one flat pass so overlaps inside a single stroke don't darken
      ctx.globalAlpha = A;
      ctx.strokeStyle = color;
      ctx.lineWidth = b.size;
      ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      if (pts.length === 1) ctx.lineTo(pts[0].x + .1, pts[0].y);
      ctx.stroke();
      break;
    }

    case 'calligraphy': {
      ctx.globalAlpha = A;
      ctx.fillStyle = color;
      const ang = (b.angle || 0) * Math.PI / 180;
      const round = clamp(b.roundness ?? .15, .05, 1);
      walk(pts, widths, b.spacing || .06, (p, w) => {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(ang);
        ctx.beginPath(); ctx.ellipse(0, 0, w / 2, (w / 2) * round, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      });
      break;
    }

    case 'pencil':
    case 'charcoal':
    case 'chalk':
    case 'crayon': {
      const grain = clamp(b.grain ?? .6, 0, 1);
      const scatter = b.scatter ?? 0;
      const dabs = b.engine === 'pencil' ? 2 : 3;
      ctx.globalAlpha = 1;
      walk(pts, widths, b.spacing || .05, (p, w, _a, i) => {
        const pr = pts[Math.min(i, pts.length - 1)].p ?? .5;
        for (let k = 0; k < dabs; k++) {
          if (rand() < grain * .45) continue;                 // skipped dabs make the tooth of the paper
          const ox = (rand() - .5) * w * (scatter + grain * .8);
          const oy = (rand() - .5) * w * (scatter + grain * .8);
          const r = (w / 2) * (0.45 + rand() * 0.6);
          const a = A * (0.25 + rand() * 0.55) * (1 - (b.pressureOpacity ?? .4) * (1 - pr));
          softDab(ctx, p.x + ox, p.y + oy, r, color, a, b.hardness);
        }
      });
      break;
    }

    case 'airbrush': {
      ctx.globalAlpha = 1;
      walk(pts, widths, b.spacing || .05, (p, w, _a, i) => {
        const pr = pts[Math.min(i, pts.length - 1)].p ?? .5;
        const a = A * (0.1 + 0.5 * pr);
        softDab(ctx, p.x, p.y, w / 2, color, a, b.hardness ?? .08);
      });
      break;
    }

    case 'watercolor': {
      ctx.globalAlpha = 1;
      walk(pts, widths, b.spacing || .12, (p, w) => {
        const wob = 1 + (rand() - .5) * .5;
        softDab(ctx, p.x + (rand() - .5) * w * .2, p.y + (rand() - .5) * w * .2, (w / 2) * wob, color, A * (.5 + rand() * .5), b.hardness ?? .25);
      });
      break;
    }

    case 'oil': {
      ctx.globalAlpha = 1;
      const bristles = 6;
      const offs = Array.from({ length: bristles }, () => (rand() - .5));
      walk(pts, widths, b.spacing || .04, (p, w, ang) => {
        const nx = -Math.sin(ang), ny = Math.cos(ang);
        for (let k = 0; k < bristles; k++) {
          const d = offs[k] * w;
          softDab(ctx, p.x + nx * d, p.y + ny * d, Math.max(.4, w / bristles * .9), color, A * (.35 + Math.abs(offs[k]) * .5), b.hardness ?? .6);
        }
      });
      break;
    }

    case 'neon': {
      ctx.globalAlpha = 1;
      ctx.lineJoin = ctx.lineCap = 'round';
      const { r, g, bl } = (() => { const c = hexToRgb(color); return { r: c.r, g: c.g, bl: c.b }; })();
      for (const [mult, alpha] of [[3.4, .10], [2.2, .16], [1.3, .3]]) {
        ctx.strokeStyle = `rgba(${r},${g},${bl},${alpha})`;
        ctx.lineWidth = b.size * mult;
        ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
      ctx.strokeStyle = '#fff';
      ctx.globalAlpha = Math.min(1, A);
      ctx.lineWidth = Math.max(1, b.size * .45);
      ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
      ctx.globalCompositeOperation = 'source-atop';
      break;
    }

    case 'laser': {
      ctx.globalAlpha = 1;
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.shadowColor = color; ctx.shadowBlur = 14;
      ctx.strokeStyle = color; ctx.lineWidth = b.size;
      ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke(); ctx.shadowBlur = 0;
      break;
    }

    case 'dots': {
      ctx.globalAlpha = A; ctx.fillStyle = color;
      walk(pts, widths, Math.max(.4, b.spacing || 1.6), (p, w) => {
        const r = (w / 2) * (1 + (rand() - .5) * (b.jitter || 0));
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(.3, r), 0, Math.PI * 2); ctx.fill();
      });
      break;
    }

    case 'pattern': {
      ctx.globalAlpha = A; ctx.fillStyle = color; ctx.strokeStyle = color;
      walk(pts, widths, Math.max(.4, b.spacing || 1.2), (p, w, ang) => {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(ang + (rand() - .5) * (b.jitter || 0) * 3);
        const r = w / 2;
        ctx.beginPath();
        for (let k = 0; k < 5; k++) {           // small five-point star stamp
          const a1 = (k / 5) * Math.PI * 2 - Math.PI / 2;
          const a2 = a1 + Math.PI / 5;
          ctx.lineTo(Math.cos(a1) * r, Math.sin(a1) * r);
          ctx.lineTo(Math.cos(a2) * r * .45, Math.sin(a2) * r * .45);
        }
        ctx.closePath(); ctx.fill(); ctx.restore();
      });
      break;
    }

    case 'smudge': {
      // real smudge: read what is already on the canvas and drag it along the path
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      const strength = clamp(b.opacity ?? .5, .05, 1);
      let prev = null;
      walk(pts, widths, Math.max(.25, b.spacing || .3), (p, w) => {
        const r = Math.max(2, w / 2);
        if (prev) {
          try {
            ctx.save();
            ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.clip();
            ctx.globalAlpha = strength * .5;
            ctx.drawImage(ctx.canvas, prev.x - p.x, prev.y - p.y);
            ctx.restore();
          } catch { /* tainted canvas — skip */ }
        }
        prev = p;
      });
      break;
    }

    default: {
      ctx.fillStyle = color; ctx.globalAlpha = A;
      ctx.fill(ribbonPath(pts, widths));
    }
  }
  ctx.restore();
}

/** Small preview of a brush, for the rails and the brush library. */
export function brushPreview(brush, w = 120, h = 34, colorOverride) {
  const c = document.createElement('canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = w * dpr; c.height = h * dpr;
  c.style.width = w + 'px'; c.style.height = h + 'px';
  const ctx = c.getContext('2d');
  ctx.scale(dpr, dpr);
  const pts = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    pts.push({
      x: 6 + t * (w - 12),
      y: h / 2 + Math.sin(t * Math.PI * 1.6) * (h / 4.2),
      p: .15 + .85 * Math.sin(t * Math.PI),
      t: i * 12,
    });
  }
  const stroke = {
    id: 'prev_' + (brush.id || brush.engine),
    brush: { ...brush, size: Math.min(brush.size, h * .55) },
    color: colorOverride || brush.color, colorMode: 'adaptive', onDark: false,
    points: pts,
  };
  // previews live in UI chrome, so resolve against the current theme directly
  stroke.onDark = document.documentElement.dataset.theme === 'dark' || document.documentElement.dataset.theme === 'contrast';
  if (brush.engine === 'eraser') {
    ctx.fillStyle = 'rgba(128,128,128,.35)';
    ctx.fillRect(0, 0, w, h);
  }
  paintStroke(ctx, stroke);
  return c;
}
