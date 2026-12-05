/* Whiteboard — drawing objects onto a 2D context in world coordinates. */
import { outlines, bounds } from './model.js';
import { isLine } from './shapes.js';
import { TAU, overlap } from './geom.js';

export const INK = 'ink';
export const resolve = (c, dark) => c === INK ? (dark ? '#f3f4f7' : '#17171b') : c;

const images = new Map();
export function imageFor(src, onload) {
  let im = images.get(src);
  if (!im) {
    im = new Image(); images.set(src, im);
    im.onload = () => onload?.();
    im.src = src;
  }
  return im.complete && im.naturalWidth ? im : null;
}
export const preload = (objects) => Promise.all(objects.filter(o => o.type === 'image').map(o => new Promise(done => {
  if (imageFor(o.src)) return done();
  const im = images.get(o.src);
  im.addEventListener('load', done, { once: true }); im.addEventListener('error', done, { once: true });
})));

function trace(ctx, l) {
  ctx.beginPath();
  l.pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
  if (l.closed) ctx.closePath();
}

function drawInk(ctx, o, color) {
  const p = o.pts;
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineCap = ctx.lineJoin = 'round';
  if (p.length === 1) { ctx.beginPath(); ctx.arc(p[0][0], p[0][1], o.w / 2, 0, TAU); ctx.fill(); return; }
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (o.hl || !o.pressure) {
    /* one path, so a translucent highlighter doesn't darken at the joints */
    ctx.lineWidth = o.w; ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]);
    for (let i = 1; i < p.length - 1; i++) { const m = mid(p[i], p[i + 1]); ctx.quadraticCurveTo(p[i][0], p[i][1], m[0], m[1]); }
    ctx.lineTo(p[p.length - 1][0], p[p.length - 1][1]); ctx.stroke(); return;
  }
  let from = p[0];
  for (let i = 1; i < p.length; i++) {
    const to = i < p.length - 1 ? mid(p[i], p[i + 1]) : p[i];
    ctx.lineWidth = Math.max(.3, o.w * (.25 + 1.5 * (p[i][2] ?? .5)));
    ctx.beginPath(); ctx.moveTo(from[0], from[1]); ctx.quadraticCurveTo(p[i][0], p[i][1], to[0], to[1]); ctx.stroke();
    from = to;
  }
}

function head(ctx, from, to, size) {
  const a = Math.atan2(to[1] - from[1], to[0] - from[0]);
  ctx.beginPath();
  ctx.moveTo(to[0] - size * Math.cos(a - .45), to[1] - size * Math.sin(a - .45));
  ctx.lineTo(to[0], to[1]);
  ctx.lineTo(to[0] - size * Math.cos(a + .45), to[1] - size * Math.sin(a + .45));
  ctx.stroke();
}

function wrap(ctx, text, width) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      if (line && ctx.measureText(line + word).width > width && word.trim()) { out.push(line.trimEnd()); line = ''; }
      line += word;
      while (ctx.measureText(line).width > width && line.length > 1) {
        let n = line.length - 1;
        while (n > 1 && ctx.measureText(line.slice(0, n)).width > width) n--;
        out.push(line.slice(0, n)); line = line.slice(n);
      }
    }
    out.push(line);
  }
  return out;
}

export const FONT = "'Hind Siliguri', 'Noto Sans Bengali', Inter, 'Segoe UI', system-ui, sans-serif";

export function drawObject(ctx, o, dark, onload) {
  ctx.save();
  ctx.globalAlpha *= o.alpha ?? 1;
  if (o.type === 'ink') {
    if (o.hl) ctx.globalAlpha *= .38;
    drawInk(ctx, o, resolve(o.color, dark));
  } else if (o.type === 'shape') {
    ctx.lineWidth = o.sw; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (o.dash === 'dashed') ctx.setLineDash([o.sw * 3.5, o.sw * 2.5]);
    if (o.dash === 'dotted') ctx.setLineDash([.1, o.sw * 2.2]);
    ctx.strokeStyle = resolve(o.stroke, dark);
    for (const l of outlines(o)) {
      trace(ctx, l);
      if (o.fill && l.closed && !l.nofill) { ctx.fillStyle = resolve(o.fill, dark); ctx.fill(); }
      ctx.stroke();
    }
    if (isLine(o.kind) && o.kind !== 'line') {
      const [a, b] = outlines(o)[0].pts, size = Math.max(10, o.sw * 4);
      ctx.setLineDash([]);
      head(ctx, a, b, size); if (o.kind === 'darrow') head(ctx, b, a, size);
    }
  } else {
    ctx.translate(o.x + o.w / 2, o.y + o.h / 2); ctx.rotate(o.rot || 0); ctx.translate(-o.w / 2, -o.h / 2);
    if (o.type === 'image') {
      const im = imageFor(o.src, onload);
      if (im) ctx.drawImage(im, 0, 0, o.w, o.h);
      else { ctx.fillStyle = '#8883'; ctx.fillRect(0, 0, o.w, o.h); }
    } else {
      const note = o.type === 'note';
      if (note) {
        ctx.shadowColor = '#0003'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 4;
        ctx.fillStyle = o.fill; ctx.fillRect(0, 0, o.w, o.h);
        ctx.shadowColor = 'transparent';
      }
      const pad = note ? o.size * .7 : 0;
      ctx.fillStyle = note ? '#1b1c20' : resolve(o.color, dark);
      ctx.font = `${o.size}px ${FONT}`; ctx.textBaseline = 'top';
      if (note) { ctx.beginPath(); ctx.rect(0, 0, o.w, o.h); ctx.clip(); }
      wrap(ctx, o.text, o.w - pad * 2).forEach((l, i) => ctx.fillText(l, pad, pad + i * o.size * 1.35));
    }
  }
  ctx.restore();
}

export function textHeight(o) {
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = `${o.size}px ${FONT}`;
  const pad = o.type === 'note' ? o.size * .7 : 0;
  return wrap(ctx, o.text, o.w - pad * 2).length * o.size * 1.35 + pad * 2;
}

export function drawScene(ctx, objects, view, dark, onload) {
  const vis = view && { x: view.x - 40, y: view.y - 40, w: view.w + 80, h: view.h + 80 };
  for (const o of objects) if (!vis || overlap(bounds(o), vis)) drawObject(ctx, o, dark, onload);
}
