/* Driftpage — ink layers: input routing, drawing, selection, transform, erase.

   One InkLayer per page, each with its own canvas sitting over (or under) the
   text. InkManager owns the current tool, the current brush and the rules that
   decide whether a given pointer is allowed to draw. */

import { uid, clamp, dist, bboxOf, bboxIntersects, pointInPolygon, distToSegment, el } from './util.js';
import { settings, isDarkTheme } from './settings.js';
import { store } from './store.js';
import { paintStroke, widthProfile, resample } from './brushes.js';
import { authorInk, resolveInk, swatchColor } from './inkcolor.js';
import {
  LiveSmoother, recognizeShape, beautifyHandwriting, snapPointToGrid,
  symmetryCopies, autoSmoothStroke, straightenStroke,
} from './assist.js';

export const SHAPES = [
  ['line', 'Line', '╱'], ['arrow', 'Arrow', '→'], ['rect', 'Rectangle', '▭'],
  ['square', 'Square', '◻'], ['ellipse', 'Ellipse', '◯'], ['circle', 'Circle', '●'],
  ['triangle', 'Triangle', '△'], ['diamond', 'Diamond', '◇'], ['star', 'Star', '★'],
  ['hex', 'Hexagon', '⬡'], ['curve', 'Curve', '∼'], ['bracket', 'Brace', '{'],
];

/* --------------------------------- one layer -------------------------------- */
export class InkLayer {
  constructor(manager, index, canvas, wrap, overlay) {
    this.m = manager;
    this.index = index;
    this.canvas = canvas;
    this.wrap = wrap;
    this.overlay = overlay;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true });
    this.octx = overlay ? overlay.getContext('2d') : null;
    this.live = null;
    this.smoother = new LiveSmoother(settings.get('liveSmoothing'));
    this.selection = new Set();
    this.lassoPath = null;
    this.marquee = null;
    this.shapeDraft = null;
    this.cropRegion = null;
    this.moveStart = null;
    this.transform = null;
    this.hover = null;
    this._frozen = null;
    this._raf = 0;
    this.bind();
    this.resize();
  }
  get page() { return store.doc.pages[this.index]; }
  get strokes() { return (this.page && (this.page.ink ||= [])) || []; }

  dpr() {
    const q = settings.get('canvasQuality');
    if (q === '1x') return 1;
    if (q === '2x') return 2;
    return Math.min(2, window.devicePixelRatio || 1);
  }
  size() { return { w: this.canvas.clientWidth || this.wrap.clientWidth, h: this.canvas.clientHeight || this.wrap.clientHeight }; }

  resize() {
    const { w, h } = this.size();
    if (!w || !h) return;
    const d = this.dpr();
    for (const c of [this.canvas, this.overlay]) {
      if (!c) continue;
      if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) {
        c.width = Math.round(w * d); c.height = Math.round(h * d);
      }
    }
    this.ctx.setTransform(d, 0, 0, d, 0, 0);
    if (this.octx) this.octx.setTransform(d, 0, 0, d, 0, 0);
    this.redraw();
  }
  clearCanvas(ctx = this.ctx) {
    const d = this.dpr();
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.restore(); ctx.setTransform(d, 0, 0, d, 0, 0);
  }

  /* Freeze finished ink to a bitmap so the live stroke only repaints itself. */
  freeze() {
    const c = document.createElement('canvas');
    c.width = this.canvas.width; c.height = this.canvas.height;
    c.getContext('2d').drawImage(this.canvas, 0, 0);
    this._frozen = c;
  }
  unfreeze() { this._frozen = null; }

  redraw() {
    this.clearCanvas();
    if (this._frozen) {
      this.ctx.save(); this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.drawImage(this._frozen, 0, 0); this.ctx.restore();
      const d = this.dpr(); this.ctx.setTransform(d, 0, 0, d, 0, 0);
    } else {
      for (const s of this.strokes) paintStroke(this.ctx, s);
    }
    if (this.live) {
      paintStroke(this.ctx, this.live, { live: true });
      for (const copy of this.live._mirrors || []) paintStroke(this.ctx, { ...this.live, id: this.live.id + '_m', points: copy }, { live: true });
    }
    this.drawDecorations();
  }

  /** Marquee, lasso, selection box, crop region, shape draft, hover ring. */
  drawDecorations() {
    if (!this.octx) return;
    const ctx = this.octx;
    this.clearCanvas(ctx);
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#4f7cff';

    if (this.shapeDraft) {
      ctx.save();
      ctx.globalAlpha = .9;
      paintStroke(ctx, this.shapeDraft, { live: true });
      ctx.restore();
    }
    if (this.marquee) {
      const { a, b } = this.marquee;
      ctx.save();
      ctx.strokeStyle = accent; ctx.fillStyle = accent + '18';
      ctx.lineWidth = 1; ctx.setLineDash([5, 4]);
      ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      ctx.restore();
    }
    if (this.lassoPath && this.lassoPath.length > 1) {
      ctx.save();
      ctx.strokeStyle = accent; ctx.lineWidth = 1.4; ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(this.lassoPath[0].x, this.lassoPath[0].y);
      for (const p of this.lassoPath.slice(1)) ctx.lineTo(p.x, p.y);
      ctx.closePath(); ctx.stroke();
      ctx.fillStyle = accent + '14'; ctx.fill();
      ctx.restore();
    }
    if (this.cropRegion) {
      const r = this.cropRegion;
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,.34)';
      ctx.fillRect(0, 0, this.size().w, this.size().h);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      if (r.shape === 'circle') ctx.arc(r.cx, r.cy, r.r, 0, Math.PI * 2);
      else ctx.rect(r.x, r.y, r.w, r.h);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]);
      ctx.beginPath();
      if (r.shape === 'circle') ctx.arc(r.cx, r.cy, r.r, 0, Math.PI * 2);
      else ctx.rect(r.x, r.y, r.w, r.h);
      ctx.stroke();
      ctx.restore();
    }
    if (this.selection.size) {
      const bb = this.selectionBBox();
      if (bb) {
        ctx.save();
        ctx.strokeStyle = accent; ctx.lineWidth = 1.2; ctx.setLineDash([4, 3]);
        ctx.strokeRect(bb.x1 - 6, bb.y1 - 6, bb.x2 - bb.x1 + 12, bb.y2 - bb.y1 + 12);
        ctx.setLineDash([]);
        ctx.fillStyle = '#fff'; ctx.strokeStyle = accent;
        for (const [hx, hy] of [[bb.x1 - 6, bb.y1 - 6], [bb.x2 + 6, bb.y1 - 6], [bb.x1 - 6, bb.y2 + 6], [bb.x2 + 6, bb.y2 + 6]]) {
          ctx.beginPath(); ctx.rect(hx - 4, hy - 4, 8, 8); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
      }
    }
    if (this.hover && settings.get('hoverPreview') && this.m.toolIsBrush()) {
      const b = this.m.brush();
      ctx.save();
      ctx.strokeStyle = b.engine === 'eraser' ? '#ff5a5f' : accent;
      ctx.globalAlpha = .75; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(this.hover.x, this.hover.y, Math.max(2, (b.engine === 'eraser' ? settings.get('eraserSize') : b.size) / 2), 0, Math.PI * 2);
      ctx.stroke(); ctx.restore();
    }
    if (settings.get('symmetry') !== 'off' && this.m.mode === 'ink') {
      const { w, h } = this.size();
      ctx.save(); ctx.strokeStyle = accent + '55'; ctx.setLineDash([8, 6]); ctx.lineWidth = 1;
      const mode = settings.get('symmetry');
      if (mode === 'vertical' || mode === 'quad' || mode === 'radial') { ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.stroke(); }
      if (mode === 'horizontal' || mode === 'quad' || mode === 'radial') { ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke(); }
      ctx.restore();
    }
  }

  selectionBBox(sel = this.strokes.filter(s => this.selection.has(s.id))) {
    if (!sel.length) return null;
    let bb = null;
    for (const s of sel) {
      const b = bboxOf(s.points);
      const pad = (s.brush?.size || 2) / 2 + 1;
      const e = { x1: b.x1 - pad, y1: b.y1 - pad, x2: b.x2 + pad, y2: b.y2 + pad };
      bb = bb ? { x1: Math.min(bb.x1, e.x1), y1: Math.min(bb.y1, e.y1), x2: Math.max(bb.x2, e.x2), y2: Math.max(bb.y2, e.y2) } : e;
    }
    return bb;
  }

  toLocal(e) {
    const r = this.canvas.getBoundingClientRect();
    const sx = (this.canvas.clientWidth || r.width) / r.width;
    const sy = (this.canvas.clientHeight || r.height) / r.height;
    let pt = {
      x: (e.clientX - r.left) * sx,
      y: (e.clientY - r.top) * sy,
      p: this.pressureOf(e),
      t: e.timeStamp || performance.now(),
      pointerType: e.pointerType,
    };
    if (settings.get('snapToGrid')) pt = snapPointToGrid(pt, settings.get('gridStep'));
    return pt;
  }

  pressureOf(e) {
    if (!settings.get('pressure')) return .6;
    if (e.pointerType === 'pen') {
      // many pens report 0 while hovering and exactly 0.5 when they can't measure
      const p = e.pressure;
      if (p > 0 && p !== 0.5) return clamp(p, .02, 1);
      return .5;
    }
    if (e.pointerType === 'touch' && e.pressure > 0 && e.pressure !== .5) return clamp(e.pressure, .05, 1);
    // mouse has no pressure; the engine's velocity response gives the line life
    return .55;
  }

  /* ------------------------------ event plumbing ---------------------------- */
  bind() {
    const c = this.overlay || this.canvas;
    c.addEventListener('pointerdown', e => this.onDown(e));
    c.addEventListener('pointermove', e => this.onMove(e));
    c.addEventListener('pointerup', e => this.onUp(e));
    c.addEventListener('pointercancel', e => this.onUp(e, true));
    c.addEventListener('pointerleave', () => { this.hover = null; this.drawDecorations(); });
    c.addEventListener('contextmenu', e => { if (this.m.mode === 'ink') e.preventDefault(); });
  }

  onDown(e) {
    if (this.m.mode !== 'ink') return;
    const verdict = this.m.acceptPointer(e);
    if (verdict === 'pan') { this.m.startPan(e); return; }
    if (!verdict) return;
    e.preventDefault();
    try { (this.overlay || this.canvas).setPointerCapture(e.pointerId); } catch { }
    this.m.focusLayer(this);
    const pt = this.toLocal(e);
    const tool = this.m.effectiveTool(e);
    this.activePointer = e.pointerId;
    this.activeTool = tool;

    if (tool === 'eyedropper') { this.pickColor(pt); this.activePointer = null; return; }

    if (tool === 'select' || tool === 'lasso') {
      const hit = this.hitTest(pt, 8);
      if (hit && this.selection.has(hit.id)) { this.startMove(pt); return; }
      if (hit && !e.shiftKey) { this.selection = new Set([hit.id]); this.m.selectionChanged(this); this.redraw(); this.startMove(pt); return; }
      if (!e.shiftKey) this.selection.clear();
      if (tool === 'lasso') this.lassoPath = [pt]; else this.marquee = { a: pt, b: pt };
      this.redraw(); return;
    }
    if (tool === 'move') { this.startMove(pt); return; }
    if (tool === 'crop') {
      this.cropRegion = { shape: this.m.cropShape, x: pt.x, y: pt.y, w: 0, h: 0, cx: pt.x, cy: pt.y, r: 0, _a: pt };
      this.drawDecorations(); return;
    }
    if (tool.startsWith('shape:')) {
      this.shapeStart = pt;
      this.shapeDraft = this.makeStroke([pt]);
      this.drawDecorations(); return;
    }
    if (tool === 'fill') { this.floodHint(pt); this.activePointer = null; return; }

    /* --- a brush stroke --- */
    const brush = tool === 'eraser' ? this.m.eraserBrush() : this.m.brush();
    if (brush.engine === 'eraser' && settings.get('eraserMode') === 'stroke') {
      this.eraseStrokeAt(pt); return;
    }
    this.smoother.set(settings.get('liveSmoothing'));
    const first = this.smoother.reset(pt);
    this.live = this.makeStroke([first], brush);
    this.freeze();
    this.redraw();
  }

  onMove(e) {
    if (this.m.mode !== 'ink') return;
    if (this.activePointer == null) {
      if (settings.get('hoverPreview') && this.m.toolIsBrush()) { this.hover = this.toLocal(e); this.drawDecorations(); }
      return;
    }
    if (e.pointerId !== this.activePointer) return;
    e.preventDefault();
    const raw = this.toLocal(e);
    const tool = this.activeTool;

    if (this.moveStart) { this.doMove(raw); return; }
    if (this.marquee) { this.marquee.b = raw; this.drawDecorations(); return; }
    if (this.lassoPath) { this.lassoPath.push(raw); this.drawDecorations(); return; }
    if (this.cropRegion) {
      const a = this.cropRegion._a;
      if (this.cropRegion.shape === 'circle') {
        this.cropRegion.cx = (a.x + raw.x) / 2; this.cropRegion.cy = (a.y + raw.y) / 2;
        this.cropRegion.r = Math.max(4, dist(a, raw) / 2);
      } else {
        this.cropRegion.x = Math.min(a.x, raw.x); this.cropRegion.y = Math.min(a.y, raw.y);
        this.cropRegion.w = Math.abs(raw.x - a.x); this.cropRegion.h = Math.abs(raw.y - a.y);
      }
      this.drawDecorations(); return;
    }
    if (this.shapeDraft && this.shapeStart) {
      this.shapeDraft.points = this.buildShape(tool.slice(6), this.shapeStart, raw, e.shiftKey);
      this.drawDecorations(); return;
    }
    if (!this.live) return;

    // coalesced events give a much denser, smoother path on fast strokes
    const events = (e.getCoalescedEvents && e.getCoalescedEvents().length) ? e.getCoalescedEvents() : [e];
    for (const ev of events) {
      const p = this.smoother.push(this.toLocal(ev));
      const last = this.live.points[this.live.points.length - 1];
      if (!last || dist(last, p) >= .55) this.live.points.push({ ...p });
    }
    this.live._w = null;
    this.live._w = widthProfile(this.live);
    if (settings.get('symmetry') !== 'off') {
      this.live._mirrors = symmetryCopies(this.live.points, settings.get('symmetry'), settings.get('symmetryCount'), this.size());
    }
    if (!this._raf) this._raf = requestAnimationFrame(() => { this._raf = 0; this.redraw(); });
  }

  onUp(e, cancelled = false) {
    if (this.activePointer != null && e.pointerId !== this.activePointer) return;
    this.activePointer = null;
    try { (this.overlay || this.canvas).releasePointerCapture(e.pointerId); } catch { }

    if (this.moveStart) { this.endMove(); return; }
    if (this.marquee) {
      const { a, b } = this.marquee; this.marquee = null;
      if (!cancelled) this.selectInBox(a, b);
      this.redraw(); return;
    }
    if (this.lassoPath) {
      const poly = this.lassoPath; this.lassoPath = null;
      if (!cancelled && poly.length > 2) this.selectInPolygon(poly);
      this.redraw(); return;
    }
    if (this.cropRegion) {
      const r = this.cropRegion;
      const big = r.shape === 'circle' ? r.r > 6 : (r.w > 8 && r.h > 8);
      if (cancelled || !big) { this.cropRegion = null; this.drawDecorations(); }
      else this.m.showCropActions(this);
      return;
    }
    if (this.shapeDraft) {
      const draft = this.shapeDraft;
      this.shapeDraft = null; this.shapeStart = null;
      if (!cancelled && draft.points.length > 1) {
        store.snapshot('shape');
        this.strokes.push(draft);
        this.unfreeze();
      }
      this.redraw(); store.touch(); return;
    }
    if (!this.live) return;

    const s = this.live;
    this.live = null;
    this.unfreeze();

    if (cancelled || s.points.length === 0) { this.redraw(); return; }

    if (s.brush.engine === 'laser') { this.flashLaser(s); this.redraw(); return; }

    /* assistance happens here, once, on lift */
    if (s.points.length > 3 && s.brush.engine !== 'eraser') {
      const shaped = recognizeShape(s.points, settings.get('shapeAssist'));
      if (shaped) {
        s.points = shaped.points;
        s.assisted = shaped.kind;
      } else {
        s.points = beautifyHandwriting(s.points, {
          intensity: settings.get('handwritingAssist'),
          baseline: settings.get('handwritingBaseline'),
        });
      }
    }
    s._w = null;

    store.snapshot('ink', { coalesceMs: 650 });
    if (s.brush.engine === 'eraser' && settings.get('eraserMode') === 'area') {
      this.eraseWithStroke(s);
    } else {
      this.strokes.push(s);
      for (const copy of symmetryCopies(s.points, settings.get('symmetry'), settings.get('symmetryCount'), this.size())) {
        this.strokes.push({ ...s, id: uid('st'), points: copy, _w: null });
      }
    }
    store.touch();
    this.redraw();
    this.m.emit('stroke', { layer: this, stroke: s });
  }

  makeStroke(points, brush = this.m.brush()) {
    const authored = authorInk(brush.color === 'ink' ? settings.get('color') : brush.color);
    return {
      id: uid('st'),
      brush: { ...brush },
      ...authored,
      points: points.map(p => ({ ...p })),
    };
  }

  flashLaser(s) {
    // laser marks are never saved; fade them off the overlay
    let a = 1;
    const tick = () => {
      if (!this.octx) return;
      this.clearCanvas(this.octx);
      this.octx.save(); this.octx.globalAlpha = a;
      paintStroke(this.octx, s, { live: true });
      this.octx.restore();
      a -= .06;
      if (a > 0) requestAnimationFrame(tick); else this.drawDecorations();
    };
    tick();
  }

  /* ------------------------------ hit testing ------------------------------- */
  hitTest(pt, tol = 6) {
    for (let i = this.strokes.length - 1; i >= 0; i--) {
      const s = this.strokes[i];
      const t = tol + (s.brush?.size || 2) / 2;
      const bb = bboxOf(s.points);
      if (pt.x < bb.x1 - t || pt.x > bb.x2 + t || pt.y < bb.y1 - t || pt.y > bb.y2 + t) continue;
      if (s.points.length === 1) { if (dist(pt, s.points[0]) <= t) return s; continue; }
      for (let k = 1; k < s.points.length; k++) {
        if (distToSegment(pt, s.points[k - 1], s.points[k]) <= t) return s;
      }
    }
    return null;
  }

  selectInBox(a, b) {
    const box = { x1: Math.min(a.x, b.x), y1: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y) };
    for (const s of this.strokes) if (bboxIntersects(bboxOf(s.points), box)) this.selection.add(s.id);
    this.m.selectionChanged(this);
  }
  selectInPolygon(poly) {
    for (const s of this.strokes) {
      const inside = s.points.some(p => pointInPolygon(p, poly));
      if (inside) this.selection.add(s.id);
    }
    this.m.selectionChanged(this);
  }
  selectAll() { this.selection = new Set(this.strokes.map(s => s.id)); this.m.selectionChanged(this); this.redraw(); }
  clearSelection() { if (!this.selection.size) return; this.selection.clear(); this.m.selectionChanged(this); this.redraw(); }
  selected() { return this.strokes.filter(s => this.selection.has(s.id)); }

  /* ------------------------------- transforms -------------------------------- */
  startMove(pt) { this.moveStart = pt; this.moveLast = pt; store.snapshot('move ink'); }
  doMove(pt) {
    if (!this.moveStart) return;
    const dx = pt.x - this.moveLast.x, dy = pt.y - this.moveLast.y;
    this.moveLast = pt;
    this.translateSelection(dx, dy);
  }
  endMove() { this.moveStart = null; store.touch(); this.m.selectionChanged(this); this.redraw(); }

  translateSelection(dx, dy) {
    const sel = this.selected().length ? this.selected() : this.strokes;
    for (const s of sel) { for (const p of s.points) { p.x += dx; p.y += dy; } s._w = null; }
    this.redraw();
  }
  scaleSelection(factor) {
    const sel = this.selected(); if (!sel.length) return;
    const bb = this.selectionBBox(sel);
    const cx = (bb.x1 + bb.x2) / 2, cy = (bb.y1 + bb.y2) / 2;
    store.snapshot('scale ink');
    for (const s of sel) {
      for (const p of s.points) { p.x = cx + (p.x - cx) * factor; p.y = cy + (p.y - cy) * factor; }
      s.brush = { ...s.brush, size: Math.max(.4, s.brush.size * factor) };
      s._w = null;
    }
    store.touch(); this.redraw();
  }
  rotateSelection(deg) {
    const sel = this.selected(); if (!sel.length) return;
    const bb = this.selectionBBox(sel);
    const cx = (bb.x1 + bb.x2) / 2, cy = (bb.y1 + bb.y2) / 2;
    const a = deg * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
    store.snapshot('rotate ink');
    for (const s of sel) {
      for (const p of s.points) {
        const dx = p.x - cx, dy = p.y - cy;
        p.x = cx + dx * cos - dy * sin; p.y = cy + dx * sin + dy * cos;
      }
      s._w = null;
    }
    store.touch(); this.redraw();
  }
  flipSelection(axis = 'x') {
    const sel = this.selected(); if (!sel.length) return;
    const bb = this.selectionBBox(sel);
    const cx = (bb.x1 + bb.x2) / 2, cy = (bb.y1 + bb.y2) / 2;
    store.snapshot('flip ink');
    for (const s of sel) {
      for (const p of s.points) { if (axis === 'x') p.x = 2 * cx - p.x; else p.y = 2 * cy - p.y; }
      s._w = null;
    }
    store.touch(); this.redraw();
  }
  duplicateSelection() {
    const sel = this.selected(); if (!sel.length) return;
    store.snapshot('duplicate ink');
    const copies = sel.map(s => ({ ...s, id: uid('st'), points: s.points.map(p => ({ ...p, x: p.x + 16, y: p.y + 16 })), _w: null }));
    this.strokes.push(...copies);
    this.selection = new Set(copies.map(c => c.id));
    store.touch(); this.m.selectionChanged(this); this.redraw();
  }
  deleteSelection() {
    if (!this.selection.size) return false;
    store.snapshot('delete ink');
    this.page.ink = this.strokes.filter(s => !this.selection.has(s.id));
    this.selection.clear();
    store.touch(); this.m.selectionChanged(this); this.redraw();
    return true;
  }
  restyleSelection(patch) {
    const sel = this.selected(); if (!sel.length) return;
    store.snapshot('restyle ink');
    for (const s of sel) {
      if (patch.color !== undefined) Object.assign(s, authorInk(patch.color));
      const { color, ...rest } = patch;
      if (Object.keys(rest).length) s.brush = { ...s.brush, ...rest };
      s._w = null;
    }
    store.touch(); this.redraw();
  }
  orderSelection(dir) {
    const sel = this.selection; if (!sel.size) return;
    store.snapshot('reorder ink');
    const keep = this.strokes.filter(s => !sel.has(s.id));
    const move = this.strokes.filter(s => sel.has(s.id));
    this.page.ink = dir === 'front' ? [...keep, ...move] : [...move, ...keep];
    store.touch(); this.redraw();
  }
  smoothSelection(amount = .6) {
    const sel = this.selected().length ? this.selected() : this.strokes;
    if (!sel.length) return;
    store.snapshot('smooth ink');
    for (const s of sel) { s.points = autoSmoothStroke(s.points, amount); s._w = null; }
    store.touch(); this.redraw();
  }
  straightenSelection() {
    const sel = this.selected(); if (!sel.length) return;
    store.snapshot('straighten ink');
    for (const s of sel) { s.points = straightenStroke(s.points); s._w = null; }
    store.touch(); this.redraw();
  }
  shapifySelection() {
    const sel = this.selected(); if (!sel.length) return;
    store.snapshot('snap to shape');
    for (const s of sel) {
      const r = recognizeShape(s.points, 100);
      if (r) { s.points = r.points; s.assisted = r.kind; s._w = null; }
    }
    store.touch(); this.redraw();
  }
  rewriteSelection(intensity = 70) {
    const sel = this.selected().length ? this.selected() : this.strokes;
    if (!sel.length) return;
    store.snapshot('tidy handwriting');
    for (const s of sel) {
      s.points = beautifyHandwriting(s.points, { intensity, baseline: settings.get('handwritingBaseline') });
      s._w = null;
    }
    store.touch(); this.redraw();
  }
  alignSelection(how) {
    const sel = this.selected(); if (sel.length < 2) return;
    const bb = this.selectionBBox(sel);
    store.snapshot('align ink');
    for (const s of sel) {
      const b = bboxOf(s.points);
      let dx = 0, dy = 0;
      if (how === 'left') dx = bb.x1 - b.x1;
      if (how === 'right') dx = bb.x2 - b.x2;
      if (how === 'top') dy = bb.y1 - b.y1;
      if (how === 'bottom') dy = bb.y2 - b.y2;
      if (how === 'centerX') dx = (bb.x1 + bb.x2) / 2 - (b.x1 + b.x2) / 2;
      if (how === 'centerY') dy = (bb.y1 + bb.y2) / 2 - (b.y1 + b.y2) / 2;
      for (const p of s.points) { p.x += dx; p.y += dy; }
      s._w = null;
    }
    store.touch(); this.redraw();
  }

  copySelection() {
    const sel = this.selected(); if (!sel.length) return 0;
    this.m.clipboard = sel.map(s => JSON.parse(JSON.stringify(s)));
    return sel.length;
  }
  pasteClipboard(offset = 18) {
    const cb = this.m.clipboard; if (!cb?.length) return 0;
    store.snapshot('paste ink');
    const copies = cb.map(s => ({ ...s, id: uid('st'), points: s.points.map(p => ({ ...p, x: p.x + offset, y: p.y + offset })), _w: null }));
    this.strokes.push(...copies);
    this.selection = new Set(copies.map(c => c.id));
    store.touch(); this.m.selectionChanged(this); this.redraw();
    return copies.length;
  }

  /* --------------------------------- erasing -------------------------------- */
  eraseStrokeAt(pt) {
    const hit = this.hitTest(pt, settings.get('eraserSize') / 2);
    if (!hit) return;
    store.snapshot('erase', { coalesceMs: 700 });
    this.page.ink = this.strokes.filter(s => s.id !== hit.id);
    store.touch(); this.redraw();
  }
  /** Area eraser: cut the parts of each stroke that fall inside the eraser path. */
  eraseWithStroke(eraser) {
    const r = Math.max(2, eraser.brush.size / 2);
    const ebb = bboxOf(eraser.points);
    const pad = { x1: ebb.x1 - r, y1: ebb.y1 - r, x2: ebb.x2 + r, y2: ebb.y2 + r };
    const next = [];
    for (const s of this.strokes) {
      if (!bboxIntersects(bboxOf(s.points), pad)) { next.push(s); continue; }
      const keep = [];
      let run = [];
      for (const p of s.points) {
        let inside = false;
        for (let k = 0; k < eraser.points.length && !inside; k++) {
          const a = eraser.points[k === 0 ? 0 : k - 1], b = eraser.points[k];
          if (distToSegment(p, a, b) <= r + (s.brush?.size || 2) / 4) inside = true;
        }
        if (inside) { if (run.length > 1) keep.push(run); run = []; }
        else run.push(p);
      }
      if (run.length > 1) keep.push(run);
      if (!keep.length) continue;
      if (keep.length === 1 && keep[0].length === s.points.length) { next.push(s); continue; }
      for (const seg of keep) next.push({ ...s, id: uid('st'), points: seg, _w: null });
    }
    this.page.ink = next;
  }
  clearInk() {
    if (!this.strokes.length) return false;
    store.snapshot('clear ink');
    this.page.ink = [];
    this.selection.clear();
    store.touch(); this.redraw();
    return true;
  }

  /* --------------------------------- cropping -------------------------------- */
  applyCrop(keep = 'inside') {
    const r = this.cropRegion; if (!r) return;
    store.snapshot('crop ink');
    const inside = (p) => r.shape === 'circle'
      ? Math.hypot(p.x - r.cx, p.y - r.cy) <= r.r
      : (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h);
    const next = [];
    for (const s of this.strokes) {
      let run = []; const keeps = [];
      for (const p of s.points) {
        const io = inside(p);
        const wanted = keep === 'inside' ? io : !io;
        if (wanted) run.push(p);
        else { if (run.length > 1) keeps.push(run); run = []; }
      }
      if (run.length > 1) keeps.push(run);
      for (const seg of keeps) next.push({ ...s, id: uid('st'), points: seg, _w: null });
    }
    this.page.ink = next;
    this.cropRegion = null;
    this.selection.clear();
    store.touch(); this.redraw();
  }
  cancelCrop() { this.cropRegion = null; this.drawDecorations(); }

  /* ---------------------------- colour picking ------------------------------ */
  pickColor(pt) {
    try {
      const d = this.dpr();
      const data = this.ctx.getImageData(Math.round(pt.x * d), Math.round(pt.y * d), 1, 1).data;
      if (data[3] < 10) { this.m.emit('pick', { color: null }); return; }
      const hex = '#' + [data[0], data[1], data[2]].map(v => v.toString(16).padStart(2, '0')).join('');
      settings.useColor(hex);
      this.m.emit('pick', { color: hex });
    } catch { /* cross-origin image on the page */ }
  }
  floodHint(pt) {
    // A true flood fill on vector ink is ambiguous; fill the closed shape under
    // the pointer by stamping a filled copy of its path behind it.
    const hit = this.hitTest(pt, 10);
    if (!hit || hit.points.length < 6) { this.m.emit('fillmiss'); return; }
    store.snapshot('fill shape');
    const fill = {
      ...hit, id: uid('st'),
      brush: { ...hit.brush, engine: 'fillpoly', size: 1, opacity: 1 },
      fillShape: true,
      ...authorInk(settings.get('color')),
      points: hit.points.map(p => ({ ...p })),
      _w: null,
    };
    this.page.ink.unshift(fill);
    store.touch(); this.redraw();
  }

  /* --------------------------------- shapes --------------------------------- */
  buildShape(kind, a, b, constrain = false) {
    let x1 = a.x, y1 = a.y, x2 = b.x, y2 = b.y;
    if (constrain) {
      const s = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
      x2 = x1 + Math.sign(x2 - x1 || 1) * s;
      y2 = y1 + Math.sign(y2 - y1 || 1) * s;
    }
    const L = Math.min(x1, x2), T = Math.min(y1, y2), W = Math.abs(x2 - x1), H = Math.abs(y2 - y1);
    const cx = L + W / 2, cy = T + H / 2;
    const P = (x, y) => ({ x, y, p: .65, t: 0 });
    const chain = (pts, close) => {
      const out = [];
      const list = close ? [...pts, pts[0]] : pts;
      for (let i = 1; i < list.length; i++) {
        const A = list[i - 1], B = list[i];
        for (let k = 0; k <= 12; k++) out.push(P(A.x + (B.x - A.x) * k / 12, A.y + (B.y - A.y) * k / 12));
      }
      return out.map((p, i) => ({ ...p, t: i * 8 }));
    };
    const ell = (rx, ry) => Array.from({ length: 73 }, (_, i) => {
      const t = (i / 72) * Math.PI * 2;
      return { x: cx + Math.cos(t) * rx, y: cy + Math.sin(t) * ry, p: .65, t: i * 8 };
    });

    switch (kind) {
      case 'line': return chain([P(x1, y1), P(x2, y2)]);
      case 'arrow': {
        const dir = Math.atan2(y2 - y1, x2 - x1);
        const head = Math.max(10, Math.hypot(W, H) * .18);
        return [
          ...chain([P(x1, y1), P(x2, y2)]),
          ...chain([P(x2, y2), P(x2 - Math.cos(dir - .42) * head, y2 - Math.sin(dir - .42) * head)]),
          ...chain([P(x2, y2), P(x2 - Math.cos(dir + .42) * head, y2 - Math.sin(dir + .42) * head)]),
        ].map((p, i) => ({ ...p, t: i * 6 }));
      }
      case 'rect': case 'square': return chain([P(L, T), P(L + W, T), P(L + W, T + H), P(L, T + H)], true);
      case 'ellipse': return ell(W / 2, H / 2);
      case 'circle': { const r = Math.max(W, H) / 2; return ell(r, r); }
      case 'triangle': return chain([P(cx, T), P(L + W, T + H), P(L, T + H)], true);
      case 'diamond': return chain([P(cx, T), P(L + W, cy), P(cx, T + H), P(L, cy)], true);
      case 'star': {
        const pts = [];
        for (let i = 0; i < 10; i++) {
          const a2 = (i / 10) * Math.PI * 2 - Math.PI / 2;
          const r = i % 2 ? Math.min(W, H) / 4.6 : Math.min(W, H) / 2;
          pts.push(P(cx + Math.cos(a2) * r, cy + Math.sin(a2) * r * (H / Math.max(1, Math.min(W, H)))));
        }
        return chain(pts, true);
      }
      case 'hex': {
        const pts = [];
        for (let i = 0; i < 6; i++) { const a2 = (i / 6) * Math.PI * 2 - Math.PI / 2; pts.push(P(cx + Math.cos(a2) * W / 2, cy + Math.sin(a2) * H / 2)); }
        return chain(pts, true);
      }
      case 'curve': {
        const out = [];
        for (let i = 0; i <= 40; i++) {
          const t = i / 40;
          out.push({ x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t - Math.sin(t * Math.PI) * H * .5, p: .65, t: i * 8 });
        }
        return out;
      }
      case 'bracket': {
        const out = [];
        for (let i = 0; i <= 48; i++) {
          const t = i / 48;
          const bow = Math.sin(t * Math.PI) * W * .5;
          out.push({ x: L + bow, y: T + H * t, p: .65, t: i * 8 });
        }
        return out;
      }
      default: return chain([P(x1, y1), P(x2, y2)]);
    }
  }

  toDataURL() { return (this.strokes.length || this.live) ? this.canvas.toDataURL('image/png') : null; }
  renderTo(ctx, scale = 1) {
    ctx.save(); ctx.scale(scale, scale);
    for (const s of this.strokes) paintStroke(ctx, s);
    ctx.restore();
  }
}

/* ------------------------------ layer manager ------------------------------- */
class InkManager extends EventTarget {
  constructor() {
    super();
    this.layers = new Map();
    this.tool = 'draw';          // draw | eraser | select | lasso | move | crop | shape:<kind> | fill | eyedropper
    this.cropShape = 'rect';
    this.mode = 'text';          // text | ink
    this.activeIndex = 0;
    this.clipboard = null;
    this.stylusSeen = false;
    this.lastInput = 'mouse';
    this.penDownAt = 0;
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'pen') { this.stylusSeen = true; this.penDownAt = Date.now(); }
      if (e.pointerType !== this.lastInput) { this.lastInput = e.pointerType; this.emit('input', { type: e.pointerType }); }
    }, true);
    document.addEventListener('keydown', e => this.onKey(e));
    document.addEventListener('dp:theme', () => { for (const l of this.layers.values()) { l.unfreeze(); l.redraw(); } });
    settings.onChange(keys => {
      if (keys.some(k => ['canvasQuality', 'symmetry', 'symmetryCount', 'inkAdapts', 'adaptStrength', 'darkPaper'].includes(k))) {
        for (const l of this.layers.values()) { l.unfreeze(); l.resize(); }
      }
    });
  }
  emit(t, d) { this.dispatchEvent(new CustomEvent(t, { detail: d })); }

  reset() { this.layers.clear(); }
  register(index, layer) { this.layers.set(index, layer); }
  layer(i = this.activeIndex) { return this.layers.get(i); }
  activeLayer() { return this.layers.get(this.activeIndex) || this.layers.values().next().value; }
  focusLayer(l) { if (this.activeIndex !== l.index) { this.activeIndex = l.index; this.emit('focus', { index: l.index }); } }
  all() { return [...this.layers.values()]; }

  setMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    document.documentElement.dataset.mode = mode;
    if (mode === 'text') for (const l of this.layers.values()) l.clearSelection();
    this.emit('mode', { mode });
  }
  setTool(tool) {
    this.tool = tool;
    if (tool !== 'select' && tool !== 'lasso' && tool !== 'move') {
      for (const l of this.layers.values()) l.clearSelection();
    }
    if (this.mode !== 'ink' && tool !== 'text') this.setMode('ink');
    this.emit('tool', { tool });
    for (const l of this.layers.values()) l.drawDecorations();
  }
  toolIsBrush() { return this.tool === 'draw' || this.tool === 'eraser'; }
  brush() {
    const b = settings.activeBrush();
    const color = settings.get('color');
    return { ...b, color: b.color === 'ink' ? color : b.color };
  }
  eraserBrush() {
    const custom = settings.brushes().find(b => b.engine === 'eraser');
    return { ...(custom || {}), engine: 'eraser', size: settings.get('eraserSize'), opacity: 1, hardness: .95, color: 'ink' };
  }

  /** Which tool does this pointer actually drive right now? */
  effectiveTool(e) {
    if (settings.get('eraserButton') && e.pointerType === 'pen' && (e.buttons & 32 || e.button === 5)) return 'eraser';
    if (e.pointerType === 'pen' && (e.buttons & 2)) return 'eraser';         // barrel button
    if (this.tool === 'draw' && this.brush().engine === 'eraser') return 'eraser';
    return this.tool;
  }

  /**
   * Decide whether a pointer may draw.
   * @returns false | true | 'pan'
   */
  acceptPointer(e) {
    const mode = settings.get('inputMode');
    const type = e.pointerType;

    if (type === 'pen') {
      if (e.pressure === 0 && e.buttons === 0) return false;                 // hover only
      return true;                                                           // a stylus always draws
    }
    if (type === 'mouse') {
      if (e.button === 1) return 'pan';                                      // middle drag pans
      if (e.button !== 0) return false;
      if (mode === 'penOnly') return false;
      if (mode === 'mouseAsPen') return true;
      // auto: once a stylus has been used in this session the mouse stops drawing,
      // unless the user has explicitly asked for the mouse to act as a pen.
      if (!settings.get('mouseDraws')) return false;
      if (this.stylusSeen && Date.now() - this.penDownAt < 5 * 60 * 1000) return false;
      return true;
    }
    if (type === 'touch') {
      if (mode === 'penOnly') return 'pan';
      if (settings.get('palmRejection') && this.stylusSeen && Date.now() - this.penDownAt < 2500) return false;
      if (!settings.get('touchDraws')) return 'pan';
      return true;
    }
    return false;
  }

  /** Human-readable description of the current routing, for the status bar. */
  inputStatus() {
    const mode = settings.get('inputMode');
    if (mode === 'penOnly') return 'Pen only';
    if (mode === 'mouseAsPen') return 'Mouse draws';
    if (this.stylusSeen) return settings.get('mouseDraws') ? 'Pen + mouse' : 'Pen draws';
    return settings.get('mouseDraws') ? 'Mouse draws' : 'Pen only (no pen found)';
  }

  startPan(e) {
    const stage = document.getElementById('stage');
    if (!stage) return;
    const sx = stage.scrollLeft, sy = stage.scrollTop, x0 = e.clientX, y0 = e.clientY;
    const move = (ev) => { stage.scrollLeft = sx - (ev.clientX - x0); stage.scrollTop = sy - (ev.clientY - y0); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }

  selectionChanged(layer) { this.emit('selection', { layer, count: layer.selection.size }); }
  showCropActions(layer) { this.emit('crop', { layer }); }

  onKey(e) {
    if (this.mode !== 'ink') return;
    const l = this.activeLayer(); if (!l) return;
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || document.activeElement?.isContentEditable) return;
    const meta = e.ctrlKey || e.metaKey;
    if (meta && e.key.toLowerCase() === 'a') { e.preventDefault(); l.selectAll(); return; }
    if (meta && e.key.toLowerCase() === 'c') { if (l.copySelection()) e.preventDefault(); return; }
    if (meta && e.key.toLowerCase() === 'v') { if (l.pasteClipboard()) e.preventDefault(); return; }
    if (meta && e.key.toLowerCase() === 'd') { e.preventDefault(); l.duplicateSelection(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { if (l.deleteSelection()) e.preventDefault(); return; }
    if (e.key === 'Escape') { l.clearSelection(); l.cancelCrop(); return; }
    const step = e.shiftKey ? 10 : 1;
    if (l.selection.size) {
      if (e.key === 'ArrowLeft') { e.preventDefault(); store.snapshot('nudge'); l.translateSelection(-step, 0); }
      if (e.key === 'ArrowRight') { e.preventDefault(); store.snapshot('nudge'); l.translateSelection(step, 0); }
      if (e.key === 'ArrowUp') { e.preventDefault(); store.snapshot('nudge'); l.translateSelection(0, -step); }
      if (e.key === 'ArrowDown') { e.preventDefault(); store.snapshot('nudge'); l.translateSelection(0, step); }
    }
    // single-key tool shortcuts, like most drawing apps
    const keys = { b: 'draw', e: 'eraser', v: 'select', l: 'lasso', m: 'move', c: 'crop', i: 'eyedropper', g: 'fill' };
    if (!meta && keys[e.key.toLowerCase()]) { this.setTool(keys[e.key.toLowerCase()]); }
  }
}

export const ink = new InkManager();
export { paintStroke, resolveInk, swatchColor };
