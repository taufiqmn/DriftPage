/* Whiteboard — the shape library. Every shape is described in a unit square
   (0..1) and stretched to the object's box, so resizing never distorts the
   outline width. Returns a list of {pts, closed} outlines. */
import { TAU } from './geom.js';

const poly = (pts, closed = true) => [{ pts, closed }];
const arc = (cx, cy, rx, ry, a0, a1, n = 48) => Array.from({ length: n + 1 }, (_, i) => {
  const a = a0 + (a1 - a0) * i / n; return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry];
});
const regular = (n, start = -Math.PI / 2) => {
  const p = arc(0, 0, 1, 1, start, start + TAU, n).slice(0, n);
  const xs = p.map(q => q[0]), ys = p.map(q => q[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
  return p.map(([x, y]) => [(x - x0) / w, (y - y0) / h]);
};
const star = (n, inner) => {
  const p = [];
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? inner : .5, a = -Math.PI / 2 + i * Math.PI / n;
    p.push([.5 + Math.cos(a) * r, .5 + Math.sin(a) * r]);
  }
  return p;
};
const roundRect = (r = .16) => [
  ...arc(1 - r, r, r, r, -Math.PI / 2, 0, 8), ...arc(1 - r, 1 - r, r, r, 0, Math.PI / 2, 8),
  ...arc(r, 1 - r, r, r, Math.PI / 2, Math.PI, 8), ...arc(r, r, r, r, Math.PI, Math.PI * 1.5, 8),
];
const heart = () => Array.from({ length: 64 }, (_, i) => {
  const t = i / 64 * TAU;
  const x = 16 * Math.sin(t) ** 3;
  const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
  return [(x + 16) / 32, (11.9 - y) / 28.9];
});
const cloud = () => [
  ...arc(.24, .62, .24, .26, Math.PI * .5, Math.PI * 1.45, 16),
  ...arc(.40, .34, .22, .28, Math.PI * 1.02, Math.PI * 1.72, 14),
  ...arc(.66, .36, .21, .27, Math.PI * 1.3, Math.PI * 2.02, 14),
  ...arc(.77, .64, .23, .25, Math.PI * 1.6, Math.PI * 2.5, 18),
];

export const SHAPES = [
  ['line', 'Line', null], ['arrow', 'Arrow', null], ['darrow', 'Double arrow', null],
  ['rect', 'Rectangle', () => poly([[0, 0], [1, 0], [1, 1], [0, 1]])],
  ['roundrect', 'Rounded box', () => poly(roundRect())],
  ['ellipse', 'Ellipse / circle', () => poly(arc(.5, .5, .5, .5, 0, TAU, 72).slice(0, 72))],
  ['triangle', 'Triangle', () => poly([[.5, 0], [1, 1], [0, 1]])],
  ['rtriangle', 'Right triangle', () => poly([[0, 0], [1, 1], [0, 1]])],
  ['diamond', 'Diamond', () => poly([[.5, 0], [1, .5], [.5, 1], [0, .5]])],
  ['parallelogram', 'Parallelogram', () => poly([[.25, 0], [1, 0], [.75, 1], [0, 1]])],
  ['trapezoid', 'Trapezoid', () => poly([[.22, 0], [.78, 0], [1, 1], [0, 1]])],
  ['pentagon', 'Pentagon', () => poly(regular(5))],
  ['hexagon', 'Hexagon', () => poly(regular(6, 0))],
  ['heptagon', 'Heptagon', () => poly(regular(7))],
  ['octagon', 'Octagon', () => poly(regular(8, Math.PI / 8))],
  ['star', 'Star', () => poly(star(5, .2))],
  ['star6', '6-point star', () => poly(star(6, .28))],
  ['burst', 'Burst', () => poly(star(12, .36))],
  ['plus', 'Plus', () => poly([[.33, 0], [.67, 0], [.67, .33], [1, .33], [1, .67], [.67, .67], [.67, 1], [.33, 1], [.33, .67], [0, .67], [0, .33], [.33, .33]])],
  ['blockarrow', 'Block arrow', () => poly([[0, .28], [.6, .28], [.6, 0], [1, .5], [.6, 1], [.6, .72], [0, .72]])],
  ['chevron', 'Chevron', () => poly([[0, 0], [.68, 0], [1, .5], [.68, 1], [0, 1], [.32, .5]])],
  ['semicircle', 'Semicircle', () => poly(arc(.5, 1, .5, 1, Math.PI, TAU, 48))],
  ['heart', 'Heart', () => poly(heart())],
  ['cloud', 'Cloud', () => poly(cloud())],
  ['bubble', 'Speech bubble', () => poly([[0, 0], [1, 0], [1, .72], [.45, .72], [.18, 1], [.24, .72], [0, .72]])],
  ['cylinder', 'Cylinder', () => [
    { pts: [...arc(.5, .15, .5, .15, Math.PI, TAU, 24), ...arc(.5, .85, .5, .15, 0, Math.PI, 24)], closed: true },
    { pts: arc(.5, .15, .5, .15, 0, Math.PI, 24), closed: false, nofill: true },
  ]],
  ['cube', 'Cube', () => [
    { pts: [[0, .25], [.25, 0], [1, 0], [1, .75], [.75, 1], [0, 1]], closed: true },
    { pts: [[0, .25], [.75, .25], [.75, 1]], closed: false, nofill: true },
    { pts: [[.75, .25], [1, 0]], closed: false, nofill: true },
  ]],
  ['pyramid', 'Pyramid', () => [
    { pts: [[.5, 0], [1, .75], [.62, 1], [0, .75]], closed: true },
    { pts: [[.5, 0], [.62, 1]], closed: false, nofill: true },
  ]],
  ['axes', 'Axes (x / y)', () => [
    { pts: [[0, .5], [1, .5]], closed: false }, { pts: [[.5, 0], [.5, 1]], closed: false },
    { pts: [[.96, .47], [1, .5], [.96, .53]], closed: false }, { pts: [[.47, .04], [.5, 0], [.53, .04]], closed: false },
  ]],
];
const BY_ID = new Map(SHAPES.map(s => [s[0], s]));
export const isLine = (k) => k === 'line' || k === 'arrow' || k === 'darrow';

export function unitOutlines(kind) {
  if (isLine(kind)) return [{ pts: [[0, 0], [1, 1]], closed: false }];
  return (BY_ID.get(kind) || BY_ID.get('rect'))[2]();
}
export const shapeName = (k) => BY_ID.get(k)?.[1] || k;
