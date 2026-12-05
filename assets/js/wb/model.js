/* Whiteboard — objects, hit testing and transforms.
   Committed objects are never mutated: every edit makes a new object, so undo
   history is just a list of arrays of references. */
import { rotatePt, segDist, boundsOfPts, inPolygon, resample, segsCross } from './geom.js';
import { unitOutlines, isLine } from './shapes.js';

let seq = 0;
export const newId = () => 'o' + Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 5);

const cache = new WeakMap();

/** World-space outlines of an object: [{pts, closed, nofill}] */
export function outlines(o) {
  let c = cache.get(o);
  if (c) return c;
  if (o.type === 'ink') c = [{ pts: o.pts, closed: false }];
  else {
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    const src = o.type === 'shape' ? unitOutlines(o.kind) : unitOutlines('rect');
    c = src.map(l => ({ ...l, pts: l.pts.map(([u, v]) => rotatePt(o.x + u * o.w, o.y + v * o.h, cx, cy, o.rot || 0)) }));
  }
  cache.set(o, c);
  return c;
}

const boxes = new WeakMap();
export function bounds(o) {
  let b = boxes.get(o);
  if (!b) {
    const pad = o.type === 'ink' ? o.w / 2 : o.type === 'shape' ? (o.sw || 2) / 2 : 0;
    boxes.set(o, b = boundsOfPts(outlines(o).flatMap(l => l.pts), pad));
  }
  return b;
}

/** Does the object have a solid surface (picked/erased anywhere inside)? */
export const isSolid = (o) => o.type === 'image' || o.type === 'note' || o.type === 'text' || (o.type === 'shape' && !!o.fill);

export function hit(o, x, y, tol) {
  const b = bounds(o);
  if (x < b.x - tol || y < b.y - tol || x > b.x + b.w + tol || y > b.y + b.h + tol) return false;
  const reach = tol + (o.type === 'ink' ? o.w / 2 : (o.sw || 2) / 2);
  for (const l of outlines(o)) {
    const p = l.pts;
    if (p.length === 1 && Math.hypot(x - p[0][0], y - p[0][1]) <= reach) return true;
    for (let i = 1; i < p.length + (l.closed ? 1 : 0); i++) {
      const a = p[i - 1], c = p[i % p.length];
      if (segDist(x, y, a[0], a[1], c[0], c[1]) <= reach) return true;
    }
    if (isSolid(o) && l.closed && !l.nofill && inPolygon(x, y, p)) return true;
  }
  return false;
}

/** How many separate times a path crosses the object's outline / ink. */
export function crossings(path, o) {
  let n = 0;
  const lines = outlines(o).map(l => ({ closed: l.closed, pts: l.pts }));
  const pb = boundsOfPts(path, o.type === 'ink' ? o.w : 0), ob = bounds(o);
  if (pb.x > ob.x + ob.w || ob.x > pb.x + pb.w || pb.y > ob.y + ob.h || ob.y > pb.y + pb.h) return 0;
  const near = Math.max(2, o.type === 'ink' ? o.w : o.sw || 2);
  /* a dot (the tittle of an i, a decimal point) counts once per pass near it */
  if (ob.w <= near * 2 && ob.h <= near * 2) {
    let inside = false;
    const mx = ob.x + ob.w / 2, my = ob.y + ob.h / 2;
    for (let i = 1; i < path.length; i++) {
      const d = segDist(mx, my, path[i - 1][0], path[i - 1][1], path[i][0], path[i][1]) <= near * 2.5;
      if (d && !inside) n++;
      inside = d;
    }
    return n;
  }
  for (let i = 1; i < path.length; i++) {
    let found = false;
    for (const l of lines) {
      const p = l.pts;
      for (let j = 1; j < p.length + (l.closed ? 1 : 0) && !found; j++) {
        if (segsCross(path[i - 1], path[i], p[j - 1], p[j % p.length])) found = true;
      }
      if (found) break;
    }
    if (found) n++;
  }
  return n;
}

export const translate = (o, dx, dy) => o.type === 'ink'
  ? { ...o, pts: o.pts.map(p => [p[0] + dx, p[1] + dy, p[2]]) }
  : { ...o, x: o.x + dx, y: o.y + dy };

/** Scale about a fixed point (ax, ay). */
export function scale(o, ax, ay, sx, sy) {
  const k = Math.sqrt(Math.abs(sx * sy)) || 1;
  if (o.type === 'ink') return { ...o, w: Math.max(.2, o.w * k), pts: o.pts.map(p => [ax + (p[0] - ax) * sx, ay + (p[1] - ay) * sy, p[2]]) };
  const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
  const ncx = ax + (cx - ax) * sx, ncy = ay + (cy - ay) * sy;
  const turned = o.rot && Math.abs(Math.sin(o.rot)) > .707;
  let w = o.w * (turned ? sy : sx), h = o.h * (turned ? sx : sy);
  if (o.type === 'shape' && isLine(o.kind)) { w = o.w * sx; h = o.h * sy; }
  const out = { ...o, w, h, x: ncx - w / 2, y: ncy - h / 2 };
  if (o.type === 'text' || o.type === 'note') out.size = Math.max(4, o.size * k);
  return out;
}

export function rotate(o, cx, cy, a) {
  if (o.type === 'ink') return { ...o, pts: o.pts.map(p => [...rotatePt(p[0], p[1], cx, cy, a), p[2]]) };
  const [nx, ny] = rotatePt(o.x + o.w / 2, o.y + o.h / 2, cx, cy, a);
  return { ...o, x: nx - o.w / 2, y: ny - o.h / 2, rot: (o.rot || 0) + a };
}

/** Partial eraser: cut the parts of an ink stroke inside the circle.
    Returns null if untouched, otherwise the surviving pieces. */
export function cutInk(o, x, y, r) {
  const reach = r + o.w / 2;
  if (!hit(o, x, y, r)) return null;
  const pts = o.pts.length > 1 ? resample(o.pts, Math.max(.5, r / 3)) : o.pts;
  const pieces = [];
  let run = [];
  for (const p of pts) {
    if (Math.hypot(p[0] - x, p[1] - y) > reach) run.push(p);
    else { if (run.length > 1) pieces.push(run); run = []; }
  }
  if (run.length > 1) pieces.push(run);
  return pieces.map(p => ({ ...o, id: newId(), pts: p }));
}
