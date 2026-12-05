/* Driftpage Whiteboard — a separate drawing session on an infinite canvas. */
import { $, el, debounce, clamp, download, readAsDataURL, readAsText } from '../util.js';
import { settings, applyTheme, isDarkTheme } from '../settings.js';
import { TAU, rotatePt, boundsOfPts, unionBox, inPolygon, overlap, resample } from './geom.js';
import { SHAPES, isLine, shapeName } from './shapes.js';
import { newId, bounds, outlines, hit, translate, scale, rotate, cutInk } from './model.js';
import { scribbleTargets } from './scribble.js';
import { drawScene, drawObject, preload, resolve, textHeight, FONT, INK } from './render.js';
import { listBoards, saveBoard, deleteBoard, blankBoard } from './boards.js';
import { ACTIONS, DEFAULT_MAP, keyTrigger, triggerName } from './buttons.js';

/* ------------------------------- preferences ------------------------------- */
const PREF_KEY = 'driftpage.wb.prefs';
const DEFAULTS = {
  color: INK, width: 3, pressure: true, hlColor: '#ffd60a', hlWidth: 18,
  shape: 'rect', fill: '', sw: 2.5, dash: 'solid', eraser: 'stroke', eraserSize: 14,
  textSize: 24, noteColor: '#ffe680',
  scribble: false, scribbleLevel: 'medium', scribbleShapes: true, scribbleWord: true,
  touchDraws: true, map: DEFAULT_MAP,
};
let prefs = structuredClone(DEFAULTS);
try { prefs = { ...prefs, ...JSON.parse(localStorage.getItem(PREF_KEY) || '{}') }; } catch { /* private window */ }
const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch { /* ignore */ } };
const setPref = (k, v) => { prefs[k] = v; savePrefs(); renderChrome(); draw(); };

const COLORS = [INK, '#e03131', '#f76707', '#f59f00', '#2f9e44', '#0c8599', '#1971c2', '#6741d9', '#c2255c', '#868e96', '#ffffff'];
const HL = ['#ffd60a', '#8ce99a', '#74c0fc', '#faa2c1', '#ffa94d'];
const NOTES = ['#ffe680', '#b2f2bb', '#a5d8ff', '#ffc9de', '#ffd8a8', '#e5dbff'];

/* ---------------------------------- state ---------------------------------- */
let board = blankBoard();
let undoStack = [], redoStack = [], selection = new Set(), clipboard = [];
let tool = 'pen', lastDrawTool = 'pen';
let gesture = null, preview = null, laser = [];
let penSeenAt = 0, hover = null;
const held = new Map();       // trigger -> held action
const touches = new Map();
let prevBits = 0, spaceDown = false, learn = null, editing = null, loaded = false;

const dark = () => isDarkTheme();
const canvas = $('#wbCanvas'), ctx = canvas.getContext('2d');
let W = 0, H = 0, DPR = 1;
const cam = () => board.cam;
const toWorld = (sx, sy) => [sx / cam().z + cam().x, sy / cam().z + cam().y];
const toScreen = (wx, wy) => [(wx - cam().x) * cam().z, (wy - cam().y) * cam().z];
const viewBox = () => ({ x: cam().x, y: cam().y, w: W / cam().z, h: H / cam().z });
const selected = () => board.objects.filter(o => selection.has(o.id));
const evPoint = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

/* --------------------------------- storage --------------------------------- */
let dirty = false;
async function flush() {
  if (!dirty || !loaded) return;
  dirty = false;
  board.updatedAt = Date.now();
  try { await saveBoard(board); $('#wbSaved').textContent = 'Saved'; }
  catch { dirty = true; $('#wbSaved').textContent = 'Not saved'; toast('Could not save in this browser. Export the board to keep it.'); }
}
const flushSoon = debounce(flush, 500);
const touchBoard = () => { dirty = true; $('#wbSaved').textContent = 'Saving…'; flushSoon(); };

function commit(objects) {
  undoStack.push(board.objects); if (undoStack.length > 200) undoStack.shift();
  redoStack = []; board.objects = objects; touchBoard(); renderChrome(); draw();
}
function step(from, to) {
  if (!from.length || gesture) return;
  to.push(board.objects); board.objects = from.pop();
  selection = new Set([...selection].filter(id => board.objects.some(o => o.id === id)));
  touchBoard(); renderChrome(); draw();
}
const undo = () => step(undoStack, redoStack);
const redo = () => step(redoStack, undoStack);
const replaceSelected = (fn) => selection.size && commit(board.objects.map(o => selection.has(o.id) ? fn(o) : o));
const add = (...objs) => commit([...board.objects, ...objs]);

/* --------------------------------- drawing --------------------------------- */
let queued = false;
function draw() { if (!queued) { queued = true; requestAnimationFrame(paint); } }

function paintGrid() {
  const kind = board.grid; if (kind === 'plain') return;
  const z = cam().z;
  let g = 32; while (g * z < 18) g *= 4; while (g * z > 96) g /= 2;
  const s = g * z, ox = -((cam().x % g) + g) % g * z, oy = -((cam().y % g) + g) % g * z;
  ctx.fillStyle = ctx.strokeStyle = dark() ? '#ffffff1c' : '#1b1c2022';
  ctx.lineWidth = 1; ctx.beginPath();
  if (kind === 'dots') { for (let x = ox; x < W; x += s) for (let y = oy; y < H; y += s) ctx.rect(x - 1, y - 1, 2, 2); ctx.fill(); return; }
  if (kind === 'grid') for (let x = ox; x < W; x += s) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  for (let y = oy; y < H; y += s) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  ctx.stroke();
}

function selectionBox() { return unionBox(selected().map(bounds)); }
function handles() {
  const b = selectionBox(); if (!b || selected().some(o => o.locked)) return [];
  const [x1, y1] = toScreen(b.x, b.y), [x2, y2] = toScreen(b.x + b.w, b.y + b.h);
  return [['nw', x1, y1], ['ne', x2, y1], ['se', x2, y2], ['sw', x1, y2], ['n', (x1 + x2) / 2, y1], ['s', (x1 + x2) / 2, y2],
    ['w', x1, (y1 + y2) / 2], ['e', x2, (y1 + y2) / 2], ['rot', (x1 + x2) / 2, y1 - 28]];
}

function paint() {
  queued = false;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = dark() ? '#15161a' : '#ffffff'; ctx.fillRect(0, 0, W, H);
  paintGrid();
  ctx.save(); ctx.scale(cam().z, cam().z); ctx.translate(-cam().x, -cam().y);
  const objs = preview || board.objects;
  drawScene(ctx, editing ? objs.filter(o => o.id !== editing.id) : objs, viewBox(), dark(), draw);
  if (gesture?.live) drawObject(ctx, gesture.live, dark());
  if (gesture?.lasso) {
    ctx.beginPath(); gesture.lasso.forEach((p, i) => i ? ctx.lineTo(...p) : ctx.moveTo(...p));
    ctx.closePath(); ctx.fillStyle = '#4f7cff1f'; ctx.fill();
    ctx.strokeStyle = '#4f7cff'; ctx.lineWidth = 1.2 / cam().z; ctx.stroke();
  }
  ctx.restore();

  const b = selection.size && !editing && (preview ? unionBox(preview.filter(o => selection.has(o.id)).map(bounds)) : selectionBox());
  if (b) {
    const [x, y] = toScreen(b.x, b.y);
    ctx.strokeStyle = '#4f7cff'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]);
    ctx.strokeRect(x, y, b.w * cam().z, b.h * cam().z); ctx.setLineDash([]);
    if (!preview) for (const [k, hx, hy] of handles()) {
      ctx.beginPath();
      if (k === 'rot') ctx.arc(hx, hy, 7, 0, TAU); else ctx.rect(hx - 5, hy - 5, 10, 10);
      ctx.fillStyle = k === 'rot' ? '#4f7cff' : '#fff'; ctx.fill(); ctx.stroke();
    }
  }
  const now = performance.now();
  laser = laser.filter(p => now - p.t < 900);
  if (laser.length) {
    ctx.lineCap = 'round';
    for (let i = 1; i < laser.length; i++) {
      if (laser[i].start) continue;
      ctx.strokeStyle = `rgba(255,40,70,${1 - (now - laser[i].t) / 900})`; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(...toScreen(laser[i - 1].x, laser[i - 1].y)); ctx.lineTo(...toScreen(laser[i].x, laser[i].y)); ctx.stroke();
    }
    draw();
  }
  if (hover && (gesture?.tool || activeTool(0)) === 'eraser') {
    ctx.beginPath(); ctx.arc(hover[0], hover[1], prefs.eraserSize, 0, TAU);
    ctx.strokeStyle = dark() ? '#fff9' : '#0009'; ctx.lineWidth = 1; ctx.stroke();
  }
}

function resize() {
  DPR = Math.min(3, window.devicePixelRatio || 1);
  W = canvas.clientWidth; H = canvas.clientHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  draw();
}

/* ---------------------------------- camera --------------------------------- */
function zoomAt(factor, sx = W / 2, sy = H / 2) {
  const [wx, wy] = toWorld(sx, sy);
  cam().z = clamp(cam().z * factor, .02, 40);
  cam().x = wx - sx / cam().z; cam().y = wy - sy / cam().z;
  afterCamera();
}
function pan(dx, dy) { cam().x -= dx / cam().z; cam().y -= dy / cam().z; afterCamera(); }
function afterCamera() { $('#wbZoom').textContent = Math.round(cam().z * 100) + '%'; placeEditor(); touchBoard(); draw(); }
function zoomFit() {
  const b = unionBox(board.objects.map(bounds));
  if (!b) { board.cam = { x: -W / 2, y: -H / 2, z: 1 }; return afterCamera(); }
  const z = clamp(Math.min(W / (b.w + 80), (H - 200) / (b.h + 40)), .02, 2);
  board.cam = { z, x: b.x + b.w / 2 - W / 2 / z, y: b.y + b.h / 2 - H / 2 / z };
  afterCamera();
}

/* ---------------------------------- tools ---------------------------------- */
function setTool(t) {
  finishEditing();
  tool = t; if (t === 'pen' || t === 'highlighter') lastDrawTool = t;
  if (t !== 'select') selection.clear();
  renderChrome(); draw();
}
/** The tool the next contact will use, after any held buttons. */
function activeTool(bits) {
  if (bits & 32) { const a = prefs.map['btn:eraser']; if (a?.startsWith('hold:')) return a.slice(5); }
  if (spaceDown) return 'pan';
  const last = [...held.values()].pop();
  return last ? last.slice(5) : tool;
}

function gestureFor(t, s, e) {
  const w = toWorld(...s);
  if (t === 'pan') {
    let last = s;
    return { tool: t, move(p) { pan(p[0] - last[0], p[1] - last[1]); last = p; }, end() {} };
  }
  if (t === 'pen' || t === 'highlighter') {
    const hl = t === 'highlighter';
    const usePressure = !hl && prefs.pressure && e.pointerType === 'pen';
    const live = { id: newId(), type: 'ink', hl, pressure: usePressure, color: hl ? prefs.hlColor : prefs.color, w: (hl ? prefs.hlWidth : prefs.width) / cam().z, pts: [[...w, e.pressure || .5]], t: Date.now() };
    return {
      tool: t, live,
      move(p, ev) {
        const q = toWorld(...p), l = live.pts[live.pts.length - 1];
        if (Math.hypot(q[0] - l[0], q[1] - l[1]) * cam().z < .7) return;
        live.pts.push([...q, ev.pressure || l[2]]);
      },
      end() {
        const done = { ...live, pts: live.pts, t: Date.now() };
        if (prefs.scribble && !hl) {
          const gone = new Set(scribbleTargets(done.pts, board.objects, { level: prefs.scribbleLevel, zoom: cam().z, shapes: prefs.scribbleShapes, word: prefs.scribbleWord }));
          if (gone.size) {
            commit(board.objects.filter(o => !gone.has(o)));
            return toast(`Removed ${gone.size} item${gone.size > 1 ? 's' : ''}`, 'Undo', undo);
          }
        }
        add(done);
      },
    };
  }
  if (t === 'eraser') {
    let objs = board.objects, last = w, changed = false;
    const at = ([x, y]) => {
      const r = prefs.eraserSize / cam().z;
      const next = [];
      for (const o of objs) {
        if (o.locked) next.push(o);
        else if (prefs.eraser === 'partial' && o.type === 'ink') {
          const cut = cutInk(o, x, y, r);
          if (cut) { next.push(...cut); changed = true; } else next.push(o);
        } else if (prefs.eraser === 'stroke' && hit(o, x, y, r)) changed = true;
        else next.push(o);
      }
      objs = next; preview = objs;
    };
    at(w);
    return {
      tool: t,
      move(p) { const q = toWorld(...p); for (const s2 of resample([last, q], prefs.eraserSize / cam().z / 2).slice(1)) at(s2); last = q; },
      end() { preview = null; if (changed) commit(objs); },
    };
  }
  if (t === 'laser') {
    laser.push({ x: w[0], y: w[1], t: performance.now(), start: true });
    return { tool: t, move(p) { const q = toWorld(...p); laser.push({ x: q[0], y: q[1], t: performance.now() }); }, end() {} };
  }
  if (t === 'shape') {
    const kind = prefs.shape;
    const base = { id: newId(), type: 'shape', kind, x: w[0], y: w[1], w: 0, h: 0, rot: 0, stroke: prefs.color, fill: isLine(kind) ? '' : prefs.fill, sw: prefs.sw / cam().z, dash: prefs.dash, t: Date.now() };
    const g = {
      tool: t, live: null,
      move(p, ev) {
        let [dx, dy] = toWorld(...p).map((v, i) => v - w[i]);
        if (ev.shiftKey) {
          if (isLine(kind)) { const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * Math.PI / 12, l = Math.hypot(dx, dy); dx = Math.cos(a) * l; dy = Math.sin(a) * l; }
          else { const m = Math.max(Math.abs(dx), Math.abs(dy)); dx = m * Math.sign(dx || 1); dy = m * Math.sign(dy || 1); }
        }
        g.live = isLine(kind) ? { ...base, w: dx, h: dy }
          : { ...base, x: Math.min(w[0], w[0] + dx), y: Math.min(w[1], w[1] + dy), w: Math.abs(dx), h: Math.abs(dy) };
      },
      end() {
        let o = g.live;
        if (!o || Math.hypot(o.w, o.h) * cam().z < 6) {
          const d = 120 / cam().z;
          o = isLine(kind) ? { ...base, w: d, h: 0 } : { ...base, x: w[0] - d / 2, y: w[1] - d / 2, w: d, h: d };
        }
        add(o);
      },
    };
    return g;
  }
  if (t === 'text' || t === 'note') {
    return { tool: t, move() {}, end() {
      const found = [...board.objects].reverse().find(o => (o.type === 'text' || o.type === 'note') && !o.locked && hit(o, w[0], w[1], 4 / cam().z));
      if (found) return startEditing(found);
      const z = cam().z;
      startEditing(t === 'note'
        ? { id: newId(), type: 'note', x: w[0] - 90 / z, y: w[1] - 90 / z, w: 180 / z, h: 180 / z, rot: 0, text: '', size: 18 / z, fill: prefs.noteColor, t: Date.now() }
        : { id: newId(), type: 'text', x: w[0], y: w[1] - prefs.textSize / 2 / z, w: 320 / z, h: prefs.textSize * 1.35 / z, rot: 0, text: '', size: prefs.textSize / z, color: prefs.color, t: Date.now() }, true);
    } };
  }
  return selectGesture(s, w, e, t === 'select' && held.size > 0);
}

function selectGesture(s, w, e, freeform) {
  const base = board.objects;
  const box = selection.size && selectionBox();
  const h = box && handles().find(([, x, y]) => Math.hypot(s[0] - x, s[1] - y) <= (e.pointerType === 'mouse' ? 9 : 16));
  const transform = (fn) => {
    let changed = false;
    return {
      tool: 'select',
      move(p, ev) { const f = fn(toWorld(...p), ev); changed = true; preview = base.map(o => selection.has(o.id) ? f(o) : o); },
      end() { const next = preview; preview = null; if (changed && next) commit(next); else renderChrome(); },
    };
  };
  if (h) {
    const k = h[0], cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    if (k === 'rot') {
      const a0 = Math.atan2(w[1] - cy, w[0] - cx);
      return transform((q, ev) => { let a = Math.atan2(q[1] - cy, q[0] - cx) - a0; if (ev.shiftKey) a = Math.round(a / (Math.PI / 12)) * Math.PI / 12; return o => rotate(o, cx, cy, a); });
    }
    const ax = k.includes('w') ? box.x + box.w : box.x, ay = k.includes('n') ? box.y + box.h : box.y;
    const free = selected().every(o => o.type === 'shape' || o.type === 'ink');
    return transform((q, ev) => {
      let sx = k === 'n' || k === 's' ? 1 : (q[0] - ax) / ((w[0] - ax) || 1);
      let sy = k === 'e' || k === 'w' ? 1 : (q[1] - ay) / ((w[1] - ay) || 1);
      sx = Math.max(.05, sx); sy = Math.max(.05, sy);
      if (k.length === 2 && (!free || ev.shiftKey)) sx = sy = Math.max(sx, sy);
      return o => scale(o, ax, ay, sx, sy);
    });
  }
  const tol = (e.pointerType === 'mouse' ? 5 : 10) / cam().z;
  const inBox = box && w[0] >= box.x && w[0] <= box.x + box.w && w[1] >= box.y && w[1] <= box.y + box.h;
  const target = !freeform && [...base].reverse().find(o => hit(o, w[0], w[1], tol));
  if (target || (inBox && !freeform && !e.shiftKey)) {
    if (target && e.shiftKey) { selection.has(target.id) ? selection.delete(target.id) : selection.add(target.id); }
    else if (target && !selection.has(target.id)) selection = new Set([target.id]);
    renderChrome(); draw();
    if (selected().some(o => o.locked)) return { tool: 'select', move() {}, end() {} };
    return transform((q) => o => translate(o, q[0] - w[0], q[1] - w[1]));
  }
  if (!e.shiftKey) selection.clear();
  renderChrome();
  const g = {
    tool: 'select', lasso: [w],
    move(p) { const q = toWorld(...p); g.lasso = freeform ? [...g.lasso, q] : [w, [q[0], w[1]], q, [w[0], q[1]]]; },
    end() {
      if (g.lasso.length > 2) for (const o of board.objects) {
        if (o.locked) continue;
        const pts = outlines(o).flatMap(l => l.pts);
        if (pts.filter(p => inPolygon(p[0], p[1], g.lasso)).length >= pts.length * .8) selection.add(o.id);
      }
      if (selection.size && tool !== 'select') { tool = 'select'; }
      renderChrome();
    },
  };
  return g;
}

/* ---------------------------------- input ---------------------------------- */
const BITS = [2, 4, 8, 16, 32];
const trig = (bit) => bit === 32 ? 'btn:eraser' : 'btn:' + bit;

function updateButtons(bits) {
  for (const bit of BITS) {
    const t = trig(bit), now = bits & bit, was = prevBits & bit;
    if (now && !was) {
      const a = prefs.map[t];
      if (a?.startsWith('hold:')) { if (bit !== 32) held.set(t, a); }
      else if (a) perform(a);
      renderChrome();
    } else if (!now && was) { if (held.delete(t)) renderChrome(); }
  }
  prevBits = bits;
}

function inContact(e) {
  const bits = e.buttons;
  if (bits & 1) return true;
  if (bits & 32) return !!prefs.map['btn:eraser']?.startsWith('hold:');
  const heldBit = BITS.some(b => bits & b && held.has(trig(b)));
  if (!heldBit) return false;
  if (e.pointerType !== 'pen') return true;
  return e.pressure > 0 || [...held.values()].pop() === 'hold:pan';
}

function track(e) {
  const s = evPoint(e);
  hover = s;
  if (e.pointerType === 'pen') penSeenAt = Date.now();
  updateButtons(e.type === 'pointercancel' ? 0 : e.buttons);
  const down = e.type !== 'pointercancel' && inContact(e);
  if (down && !gesture) {
    if (e.type === 'pointermove' && !canvas.hasPointerCapture(e.pointerId)) return;   // drag that began on the toolbar
    finishEditing(); closeMenu();
    gesture = gestureFor(activeTool(e.buttons), s, e);
    gesture.pointer = e.pointerId;
  } else if (down && gesture.pointer === e.pointerId) {
    const list = e.getCoalescedEvents?.() || [];
    for (const c of list.length ? list : [e]) gesture.move(evPoint(c), c);
  } else if (!down && gesture?.pointer === e.pointerId) {
    if (e.type === 'pointerup') gesture.move(s, e);
    const g = gesture; gesture = null; g.end(); preview = null;
  }
  draw();
}

let pinch = null;
function touchEvent(e) {
  const s = evPoint(e);
  if (e.type === 'pointerdown') {
    if (Date.now() - penSeenAt < 700 || (gesture && gesture.pointer !== undefined && !touches.has(gesture.pointer))) return;   // palm
    touches.set(e.pointerId, s);
    if (touches.size === 1) {
      finishEditing(); closeMenu();
      gesture = gestureFor(!prefs.touchDraws || (penSeenAt && ['pen', 'highlighter'].includes(tool)) ? 'pan' : activeTool(0), s, e);
      gesture.pointer = e.pointerId;
    } else { gesture = null; preview = null; pinch = null; }
  } else if (touches.has(e.pointerId)) {
    if (e.type === 'pointermove') {
      touches.set(e.pointerId, s);
      if (touches.size >= 2) {
        const [a, b] = [...touches.values()];
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
        if (pinch) { pan(m[0] - pinch.m[0], m[1] - pinch.m[1]); zoomAt(d / pinch.d, ...m); }
        pinch = { m, d };
      } else if (gesture?.pointer === e.pointerId) gesture.move(s, e);
    } else {
      touches.delete(e.pointerId); pinch = null;
      if (gesture?.pointer === e.pointerId) { const g = gesture; gesture = null; if (e.type === 'pointerup') g.end(); preview = null; }
    }
  }
  draw();
}

function onPointer(e) {
  if (e.type === 'pointerdown') { e.preventDefault(); document.activeElement?.blur?.(); try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic */ } }
  if (e.pointerType === 'touch') touchEvent(e); else track(e);
}

function releaseAll() {
  prevBits = 0; spaceDown = false; held.clear(); touches.clear(); pinch = null;
  if (gesture) { gesture = null; preview = null; }
  renderChrome(); draw();
}

/* --------------------------------- actions --------------------------------- */
function perform(a) {
  const t = a.split(':');
  if (t[0] === 'tool') return setTool(t[1]);
  const m = {
    undo, redo, 'toggle:eraser': () => setTool(tool === 'eraser' ? lastDrawTool : 'eraser'),
    'toggle:scribble': () => { setPref('scribble', !prefs.scribble); toast('Ink remove ' + (prefs.scribble ? 'on' : 'off')); },
    nextColor: () => { const k = tool === 'highlighter' ? 'hlColor' : 'color', l = tool === 'highlighter' ? HL : COLORS; setPref(k, l[(l.indexOf(prefs[k]) + 1) % l.length]); },
    bigger: () => resizePen(1.25), smaller: () => resizePen(.8),
    delete: removeSelection,
    backspace: () => selection.size ? removeSelection() : board.objects.length && commit(board.objects.slice(0, -1)),
    duplicate, zoomIn: () => zoomAt(1.2), zoomOut: () => zoomAt(1 / 1.2), zoomFit, zoom100: () => zoomAt(1 / cam().z), image: pickImage,
  };
  m[a]?.();
}
const resizePen = (f) => { const k = tool === 'eraser' ? 'eraserSize' : tool === 'highlighter' ? 'hlWidth' : 'width'; setPref(k, Math.round(clamp(prefs[k] * f, 1, 80) * 10) / 10); };
function removeSelection() {
  if (!selection.size) return;
  const keep = board.objects.filter(o => !selection.has(o.id) || o.locked);
  selection.clear(); commit(keep);
}
function copies(objs, dx, dy) { return objs.map(o => ({ ...translate(o, dx, dy), id: newId(), locked: false, t: Date.now() })); }
function duplicate() { if (!selection.size) return; const c = copies(selected(), 24 / cam().z, 24 / cam().z); selection = new Set(c.map(o => o.id)); add(...c); }
function reorder(front) {
  const a = board.objects.filter(o => selection.has(o.id)), b = board.objects.filter(o => !selection.has(o.id));
  commit(front ? [...b, ...a] : [...a, ...b]);
}

/* ----------------------------------- text ---------------------------------- */
function startEditing(o, fresh = false) {
  finishEditing();
  const ta = el('textarea', { class: 'wb-edit', spellcheck: 'false', 'aria-label': 'Text' });
  ta.value = o.text;
  editing = { id: o.id, o, fresh, ta };
  $('#wbStage').append(ta); placeEditor();
  ta.addEventListener('blur', () => finishEditing());
  ta.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) finishEditing(); });
  setTimeout(() => ta.focus(), 0); draw();
}
function placeEditor() {
  if (!editing) return;
  const { o, ta } = editing, z = cam().z, [x, y] = toScreen(o.x, o.y), note = o.type === 'note';
  Object.assign(ta.style, {
    left: x + 'px', top: y + 'px', width: o.w * z + 'px', height: Math.max(o.h * z, o.size * z * 3) + 'px',
    fontSize: o.size * z + 'px', fontFamily: FONT, padding: note ? o.size * .7 * z + 'px' : '0',
    background: note ? o.fill : 'transparent', color: note ? '#1b1c20' : resolve(o.color, dark()),
    transform: `rotate(${o.rot || 0}rad)`,
  });
}
function finishEditing() {
  if (!editing) return;
  const { o, fresh, ta } = editing; editing = null;
  const text = ta.value.replace(/\s+$/, ''); ta.remove();
  const next = { ...o, text };
  if (next.type === 'text') next.h = textHeight(next); else next.h = Math.max(o.h, textHeight(next));
  if (fresh) { if (text) add(next); }
  else if (!text && o.type === 'text') commit(board.objects.filter(x => x.id !== o.id));
  else if (text !== o.text) commit(board.objects.map(x => x.id === o.id ? next : x));
  draw();
}

/* ---------------------------------- images --------------------------------- */
async function addImage(file, at) {
  try {
    let src = await readAsDataURL(file);
    const im = new Image(); im.src = src; await im.decode();
    let w = im.naturalWidth || 400, h = im.naturalHeight || 300;
    const big = Math.max(w, h);
    if (big > 2400 || file.type === 'image/svg+xml') {
      const k = Math.min(1, 2400 / big), c = el('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      src = c.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', .9); w = c.width; h = c.height;
    }
    const fit = Math.min(1, W * .6 / w, H * .6 / h) / cam().z;
    const [cx, cy] = toWorld(...(at || [W / 2, H / 2]));
    const o = { id: newId(), type: 'image', src, x: cx - w * fit / 2, y: cy - h * fit / 2, w: w * fit, h: h * fit, rot: 0, t: Date.now() };
    setTool('select'); selection = new Set([o.id]); add(o);
  } catch { toast('That image could not be read'); }
}
const addImages = (files, at) => [...files].filter(f => f.type.startsWith('image/')).forEach((f, i) => addImage(f, at && [at[0] + i * 30, at[1] + i * 30]));
function pickImage() {
  const i = el('input', { type: 'file', accept: 'image/*', multiple: true });
  i.onchange = () => addImages(i.files); i.click();
}

/* ---------------------------------- export --------------------------------- */
const fileName = (e) => (board.name.replace(/[^\p{L}\p{M}\p{N} _-]+/gu, '').trim() || 'board') + e;
async function exportPng() {
  const b = unionBox(board.objects.map(bounds));
  if (!b) return toast('The board is empty');
  await preload(board.objects);
  const pad = 40, k = Math.min(2 * cam().z, 8000 / (b.w + pad * 2), 8000 / (b.h + pad * 2), Math.sqrt(32e6 / ((b.w + pad * 2) * (b.h + pad * 2))));
  const c = el('canvas'); c.width = Math.ceil((b.w + pad * 2) * k); c.height = Math.ceil((b.h + pad * 2) * k);
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.scale(k, k); x.translate(pad - b.x, pad - b.y); drawScene(x, board.objects, null, false);
  c.toBlob(blob => blob && download(blob, fileName('.png')), 'image/png');
}
const exportBoard = () => download(new Blob([JSON.stringify({ format: 'driftpage-board', version: 1, board })], { type: 'application/json' }), fileName('.dpboard'));
function validObject(o) {
  const n = Number.isFinite;
  if (o?.type === 'ink') return Array.isArray(o.pts) && o.pts.length > 0 && o.pts.every(p => n(p?.[0]) && n(p?.[1])) && n(o.w);
  if (!['shape', 'image', 'text', 'note'].includes(o?.type) || ![o.x, o.y, o.w, o.h].every(n)) return false;
  if (o.type === 'image') return typeof o.src === 'string' && o.src.startsWith('data:image/');   // never fetch remote URLs
  return o.type === 'shape' || n(o.size);
}
function importBoard() {
  const i = el('input', { type: 'file', accept: '.dpboard,.json' });
  i.onchange = async () => {
    try {
      const data = JSON.parse(await readAsText(i.files[0]));
      if (data.format !== 'driftpage-board' || !Array.isArray(data.board.objects)) throw 0;
      await openBoard({ ...blankBoard(String(data.board.name || 'Imported board')), objects: data.board.objects.filter(validObject).map(o => ({ ...o, id: newId() })), grid: data.board.grid || 'dots' });
      touchBoard(); zoomFit();
    } catch { toast('That is not a Driftpage board file'); }
  };
  i.click();
}

/* ---------------------------------- boards --------------------------------- */
async function openBoard(b) {
  finishEditing(); await flush();
  board = b; board.cam ||= { x: 0, y: 0, z: 1 }; undoStack = []; redoStack = []; selection.clear(); gesture = preview = null;
  try { localStorage.setItem('driftpage.wb.last', b.id); } catch { /* ignore */ }
  $('#wbName').value = b.name; $('#wbZoom').textContent = Math.round(b.cam.z * 100) + '%';
  renderChrome(); draw();
}
async function newBoard() { const b = blankBoard(); b.cam = { x: -W / 2, y: -H / 2, z: 1 }; await openBoard(b); touchBoard(); }
async function boardsMenu(anchor) {
  await flush();
  let all = []; try { all = await listBoards(); } catch { /* storage off */ }
  openMenu(anchor, [
    ['＋ New board', newBoard], ['⤒ Import a board file…', importBoard], null,
    ...all.map(b => [(b.id === board.id ? '● ' : '') + b.name, () => b.id !== board.id && openBoard(b)]), null,
    ['🗑 Delete this board', async () => {
      if (!confirm(`Delete "${board.name}"? This cannot be undone.`)) return;
      const id = board.id; dirty = false; flushSoon.cancel(); await deleteBoard(id);
      const rest = await listBoards(); dirty = false; rest.length ? openBoard(rest[0]) : newBoard();
    }],
  ]);
}

/* ---------------------------------- chrome --------------------------------- */
let menuEl = null;
function closeMenu() { menuEl?.remove(); menuEl = null; }
function popup(anchor, node) {
  closeMenu(); menuEl = node; document.body.append(node);
  const r = anchor.getBoundingClientRect(), m = node.getBoundingClientRect();
  node.style.left = clamp(r.left, 8, innerWidth - m.width - 8) + 'px';
  node.style.top = (r.top > innerHeight / 2 ? Math.max(8, r.top - m.height - 8) : r.bottom + 6) + 'px';
}
function openMenu(anchor, items) {
  popup(anchor, el('div', { class: 'wb-menu' }, items.map(i => i
    ? el('button', { onclick: () => { closeMenu(); i[1](); } }, i[0]) : el('hr'))));
}
let toastTimer;
function toast(msg, action, fn) {
  const t = $('#wbToast'); t.textContent = ''; t.append(msg);
  if (action) t.append(el('button', { onclick: () => { t.hidden = true; fn(); } }, action));
  t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, 3200);
}

const btn = (label, title, onclick, on = false, cls = '') => el('button', { class: 'wb-btn ' + cls + (on ? ' on' : ''), title, 'aria-label': title, 'aria-pressed': on ? 'true' : null, onclick }, label);
const swatches = (list, current, pick, custom = true) => {
  const row = el('div', { class: 'wb-swatches' }, list.map(c => el('button', {
    class: 'wb-sw' + (c === current ? ' on' : ''), title: c === INK ? 'Default ink' : c, 'aria-label': c,
    style: { background: resolve(c, dark()) }, onclick: () => pick(c),
  })));
  if (custom) row.append(el('input', { type: 'color', class: 'wb-color', title: 'Any colour', value: /^#[0-9a-f]{6}$/i.test(current) ? current : '#4f7cff', onchange: (e) => pick(e.target.value) }));
  return row;
};
const slider = (label, key, min, max, stepv = .5) => el('label', { class: 'wb-slider' }, label,
  el('input', { type: 'range', min, max, step: stepv, value: prefs[key], oninput: (e) => { prefs[key] = +e.target.value; savePrefs(); draw(); } }));

function shapeIcon(kind) {
  const c = el('canvas', { width: 52, height: 44 });
  drawObject(c.getContext('2d'), { type: 'shape', kind, x: 8, y: isLine(kind) ? 36 : 7, w: 36, h: isLine(kind) ? -28 : 30, stroke: INK, fill: '', sw: 2.5 }, dark());
  return c;
}
function shapePicker(anchor) {
  popup(anchor, el('div', { class: 'wb-menu wb-shapes' }, SHAPES.map(([k, name]) =>
    el('button', { title: name, 'aria-label': name, class: k === prefs.shape ? 'on' : '', onclick: () => { closeMenu(); setPref('shape', k); } }, shapeIcon(k)))));
}

const TOOLS = [['select', '⬚', 'Select (V)'], ['pan', '✋', 'Hand (H)'], ['pen', '🖊', 'Pen (P)'], ['highlighter', '🖍', 'Highlighter (M)'],
  ['eraser', '🧽', 'Eraser (E)'], ['shape', '◇', 'Shapes (S)'], ['text', 'T', 'Text (T)'], ['note', '🗒', 'Sticky note (N)'], ['image', '🖼', 'Image (I)'], ['laser', '🔴', 'Laser (L)']];

function renderChrome() {
  const shown = held.size || spaceDown ? activeTool(0) : tool;
  const dock = $('#wbTools'); dock.textContent = '';
  for (const [id, icon, title] of TOOLS) dock.append(btn(icon, title, () => id === 'image' ? pickImage() : setTool(id), shown === id));
  $('#wbUndo').disabled = !undoStack.length; $('#wbRedo').disabled = !redoStack.length;
  $('#wbScribble').classList.toggle('on', prefs.scribble);
  $('#wbScribble').setAttribute('aria-pressed', prefs.scribble);

  const o = $('#wbOptions'); o.textContent = '';
  const seg = (key, list) => el('div', { class: 'wb-seg' }, list.map(([v, l]) => btn(l, l, () => setPref(key, v), prefs[key] === v, 'text')));
  if (selection.size) {
    const sel = selected();
    o.append(
      swatches(COLORS, null, c => replaceSelected(x => x.type === 'shape' ? { ...x, stroke: c } : x.type === 'note' ? { ...x, fill: c === INK ? prefs.noteColor : c } : x.type === 'image' ? x : { ...x, color: c })),
      ...(sel.some(x => x.type === 'shape') ? [btn('Fill ▾', 'Fill colour', (e) => popup(e.currentTarget, el('div', { class: 'wb-menu' },
        btn('No fill', 'No fill', () => { closeMenu(); replaceSelected(x => x.type === 'shape' ? { ...x, fill: '' } : x); }, false, 'text'),
        swatches(COLORS.concat(NOTES), null, c => { closeMenu(); replaceSelected(x => x.type === 'shape' && !isLine(x.kind) ? { ...x, fill: c } : x); }))), false, 'text')] : []),
      btn('⧉', 'Duplicate (Ctrl+D)', duplicate), btn('⤒', 'Bring to front', () => reorder(true)), btn('⤓', 'Send to back', () => reorder(false)),
      btn(sel.every(x => x.locked) ? '🔒' : '🔓', 'Lock / unlock', () => { const l = !sel.every(x => x.locked); replaceSelected(x => ({ ...x, locked: l })); }),
      btn('🗑', 'Delete (Del)', removeSelection));
  } else if (tool === 'pen') {
    o.append(swatches(COLORS, prefs.color, c => setPref('color', c)), slider('Size', 'width', 1, 40), btn('Pressure', 'Pen pressure changes thickness', () => setPref('pressure', !prefs.pressure), prefs.pressure, 'text'));
  } else if (tool === 'highlighter') {
    o.append(swatches(HL, prefs.hlColor, c => setPref('hlColor', c)), slider('Size', 'hlWidth', 6, 60));
  } else if (tool === 'eraser') {
    o.append(seg('eraser', [['stroke', 'Whole item'], ['partial', 'Only what I touch']]), slider('Size', 'eraserSize', 4, 60),
      btn('Clear all ink', 'Remove every pen and highlighter stroke', () => { const keep = board.objects.filter(x => x.type !== 'ink' || x.locked); if (keep.length < board.objects.length) { commit(keep); toast('All ink removed', 'Undo', undo); } }, false, 'text'));
  } else if (tool === 'shape') {
    o.append(btn(shapeName(prefs.shape) + ' ▾', 'Choose a shape', (e) => shapePicker(e.currentTarget), false, 'text'),
      swatches(COLORS, prefs.color, c => setPref('color', c)),
      btn(prefs.fill ? 'Filled ▾' : 'No fill ▾', 'Fill colour', (e) => popup(e.currentTarget, el('div', { class: 'wb-menu' },
        btn('No fill', 'No fill', () => { closeMenu(); setPref('fill', ''); }, !prefs.fill, 'text'),
        swatches(COLORS.concat(NOTES), prefs.fill, c => { closeMenu(); setPref('fill', c); }))), false, 'text'),
      slider('Line', 'sw', 1, 20), seg('dash', [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']]));
  } else if (tool === 'text') o.append(swatches(COLORS, prefs.color, c => setPref('color', c)), slider('Size', 'textSize', 10, 96, 1));
  else if (tool === 'note') o.append(swatches(NOTES, prefs.noteColor, c => setPref('noteColor', c), false));
  o.hidden = !o.children.length;
  canvas.dataset.tool = shown;
}

/* ------------------------------ settings panel ----------------------------- */
function renderPanel() {
  const p = $('#wbPanel'); p.textContent = '';
  const check = (key, label) => el('label', { class: 'wb-check' }, el('input', { type: 'checkbox', checked: prefs[key], onchange: (e) => { setPref(key, e.target.checked); } }), label);
  const select = (value, onchange, options) => {
    const s = el('select', { onchange: (e) => onchange(e.target.value) }, options.map(([v, l]) => el('option', { value: v }, l)));
    s.value = value; return s;
  };
  const rows = Object.entries(prefs.map).map(([t, a]) => el('div', { class: 'wb-map' },
    el('span', {}, triggerName(t)),
    select(a, (v) => { prefs.map = { ...prefs.map, [t]: v }; savePrefs(); releaseAll(); }, ACTIONS),
    btn('✕', 'Remove this binding', () => { const m = { ...prefs.map }; delete m[t]; prefs.map = m; savePrefs(); releaseAll(); renderPanel(); })));
  const pad = el('button', { class: 'wb-learn' + (learn ? ' on' : '') }, learn ? 'Now press the pen button over this box, or a tablet key…' : '＋ Add a button: click here, then press it');
  const learned = (t) => {
    learn = null; releaseAll();
    if (!prefs.map[t]) { prefs.map = { ...prefs.map, [t]: 'none' }; savePrefs(); }
    renderPanel(); toast(triggerName(t) + ' detected. Choose what it does.');
  };
  const sense = (e) => {
    if (!learn) { if (e.type === 'pointerdown' && e.button === 0) { learn = learned; renderPanel(); } return; }
    const bit = BITS.find(b => e.buttons & b);
    if (bit) { e.preventDefault(); learned(trig(bit)); }
    else if (e.type === 'pointerdown' && e.button === 0 && e.pointerType === 'mouse') { learn = null; renderPanel(); }
  };
  pad.addEventListener('pointerdown', sense); pad.addEventListener('pointermove', sense);
  p.append(
    el('div', { class: 'wb-panel-head' }, el('strong', {}, 'Pen and ink'), btn('✕', 'Close', togglePanel)),
    el('h3', {}, 'Ink remove'),
    check('scribble', 'Scribble over something to delete it'),
    el('label', { class: 'wb-check' }, 'Sensitivity', select(prefs.scribbleLevel, v => setPref('scribbleLevel', v), [['high', 'High: a short zig-zag'], ['medium', 'Medium'], ['low', 'Low: scribble more']])),
    check('scribbleWord', 'Remove the whole word, not just the strokes crossed'),
    check('scribbleShapes', 'Also remove shapes, text, notes and images'),
    el('h3', {}, 'Pen, tablet and mouse buttons'),
    el('p', {}, 'In your tablet driver, set a pen side button to right-click or middle-click, or to any keyboard shortcut. Express keys work the same way. Then choose what each one does here.'),
    ...rows, pad,
    btn('Reset buttons to defaults', 'Reset buttons', () => { prefs.map = { ...DEFAULT_MAP }; savePrefs(); releaseAll(); renderPanel(); }, false, 'text'),
    el('h3', {}, 'Touch'),
    check('touchDraws', 'One finger uses the current tool (two fingers always pan and zoom)'));
}
function togglePanel() { const p = $('#wbPanel'); p.hidden = !p.hidden; learn = null; if (!p.hidden) renderPanel(); }

/* --------------------------------- keyboard -------------------------------- */
const heldCodes = new Map();
let pendingMod = null;
function onKey(e) {
  if (learn) {
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Escape') { learn = null; return renderPanel(); }
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) pendingMod = keyTrigger(e); else { pendingMod = null; learn(keyTrigger(e)); }
    return;
  }
  if (e.target.closest?.('input:not([type=range]):not([type=checkbox]), textarea, select')) return;
  const t = keyTrigger(e), a = prefs.map[t];
  if (a && a !== 'none') {
    e.preventDefault();
    if (a.startsWith('hold:')) { if (!e.repeat) { held.set(t, a); heldCodes.set(e.code || e.key, t); renderChrome(); } }
    else perform(a);
    return;
  }
  if (a === 'none') return;
  const k = e.key.toLowerCase(), meta = e.ctrlKey || e.metaKey;
  if (k === ' ') { e.preventDefault(); if (!spaceDown) { spaceDown = true; renderChrome(); } return; }
  let run;
  if (meta) run = { z: e.shiftKey ? redo : undo, y: redo, d: duplicate, a: () => { setTool('select'); selection = new Set(board.objects.filter(o => !o.locked).map(o => o.id)); renderChrome(); draw(); }, s: () => { dirty = true; flush(); }, '=': () => zoomAt(1.2), '+': () => zoomAt(1.2), '-': () => zoomAt(1 / 1.2), 0: () => zoomAt(1 / cam().z) }[k];
  else if (!e.altKey) run = {
    v: () => setTool('select'), h: () => setTool('pan'), p: () => setTool('pen'), b: () => setTool('pen'), m: () => setTool('highlighter'), e: () => setTool('eraser'),
    s: () => setTool('shape'), t: () => setTool('text'), n: () => setTool('note'), l: () => setTool('laser'), i: pickImage, r: () => perform('toggle:scribble'),
    delete: removeSelection, '[': () => resizePen(.8), ']': () => resizePen(1.25), 1: zoomFit,
    escape: () => { selection.clear(); closeMenu(); renderChrome(); draw(); },
  }[k];
  if (!run && selection.size && k.startsWith('arrow') && !selected().some(o => o.locked)) {
    const d = (e.shiftKey ? 10 : 1) / cam().z, v = { arrowleft: [-d, 0], arrowright: [d, 0], arrowup: [0, -d], arrowdown: [0, d] }[k];
    run = () => replaceSelected(o => translate(o, ...v));
  }
  if (run) { e.preventDefault(); run(); }
}
function onKeyUp(e) {
  if (learn && pendingMod) { const t = pendingMod; pendingMod = null; return learn(t); }
  if (e.key === ' ') { spaceDown = false; renderChrome(); }
  const t = heldCodes.get(e.code || e.key);
  if (t) { heldCodes.delete(e.code || e.key); held.delete(t); renderChrome(); draw(); }
}

/* --------------------------------- mounting -------------------------------- */
function mount() {
  applyTheme();
  const top = $('#wbActions');
  top.append(
    Object.assign(btn('↶', 'Undo (Ctrl+Z)', undo), { id: 'wbUndo' }), Object.assign(btn('↷', 'Redo (Ctrl+Y)', redo), { id: 'wbRedo' }),
    Object.assign(btn('〰 Ink remove', 'Scribble over things to delete them (R)', () => perform('toggle:scribble'), false, 'text'), { id: 'wbScribble' }),
    btn('🎛 Pen buttons', 'Pen buttons and ink remove settings', togglePanel, false, 'text'),
    btn('▦', 'Background', (e) => openMenu(e.currentTarget, [['plain', 'Plain'], ['dots', 'Dots'], ['grid', 'Grid'], ['lines', 'Ruled lines']].map(([v, l]) => [(board.grid === v ? '● ' : '') + l, () => { board.grid = v; touchBoard(); draw(); }]))),
    btn('◐', 'Light / dark', () => { settings.set('theme', dark() ? 'light' : 'dark'); applyTheme(); renderChrome(); placeEditor(); draw(); }),
    btn('⤓', 'Export', (e) => openMenu(e.currentTarget, [['Picture (PNG)', exportPng], ['Board file (.dpboard)', exportBoard]])));
  $('#wbBoards').addEventListener('click', (e) => boardsMenu(e.currentTarget));
  $('#wbName').addEventListener('change', (e) => { board.name = e.target.value.trim() || 'Untitled board'; e.target.value = board.name; touchBoard(); });
  $('#wbZoomOut').onclick = () => zoomAt(1 / 1.2); $('#wbZoomIn').onclick = () => zoomAt(1.2);
  $('#wbZoom').onclick = () => zoomAt(1 / cam().z); $('#wbFit').onclick = zoomFit;

  for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) canvas.addEventListener(t, onPointer);
  canvas.addEventListener('pointerleave', () => { if (!gesture) { hover = null; if (prevBits) updateButtons(0); draw(); } });
  /* side buttons must not open menus or navigate away */
  for (const t of ['contextmenu']) document.addEventListener(t, e => { if (!e.target.closest('input, textarea')) e.preventDefault(); });
  for (const t of ['mousedown', 'mouseup', 'auxclick']) window.addEventListener(t, e => { if (e.button === 1 || e.button > 2) e.preventDefault(); }, true);
  canvas.addEventListener('dblclick', (e) => {
    if (tool !== 'select') return;
    const w = toWorld(...evPoint(e));
    const o = [...board.objects].reverse().find(x => (x.type === 'text' || x.type === 'note') && !x.locked && hit(x, w[0], w[1], 4 / cam().z));
    if (o) startEditing(o);
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 32 : 1;
    if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-clamp(e.deltaY * unit, -60, 60) * .006), ...evPoint(e));
    else if (e.shiftKey && !e.deltaX) pan(-e.deltaY * unit, 0);
    else pan(-e.deltaX * unit, -e.deltaY * unit);
  }, { passive: false });
  const stage = $('#wbStage');
  stage.addEventListener('dragover', e => e.preventDefault());
  stage.addEventListener('drop', e => { e.preventDefault(); addImages(e.dataTransfer.files, evPoint(e)); });
  document.addEventListener('paste', (e) => {
    if (e.target.closest?.('input, textarea')) return;
    const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
    const text = e.clipboardData?.getData('text/plain') || '';
    e.preventDefault();
    if (files.length) return addImages(files);
    if (text.startsWith('driftpage-clip:') && clipboard.length) {
      const b = unionBox(clipboard.map(bounds)), [cx, cy] = toWorld(...(hover || [W / 2, H / 2]));
      const c = copies(clipboard, cx - b.x - b.w / 2, cy - b.y - b.h / 2);
      setTool('select'); selection = new Set(c.map(o => o.id)); return add(...c);
    }
    if (text.trim()) {
      const [x, y] = toWorld(W / 2 - 160, H / 2 - 20), z = cam().z;
      const o = { id: newId(), type: 'text', x, y, w: 320 / z, h: 0, rot: 0, text: text.slice(0, 20000), size: prefs.textSize / z, color: prefs.color, t: Date.now() };
      o.h = textHeight(o); add(o);
    }
  });
  const copy = (e, cut) => {
    if (e.target.closest?.('input, textarea') || !selection.size) return;
    e.preventDefault(); clipboard = selected(); e.clipboardData.setData('text/plain', 'driftpage-clip:' + clipboard.length);
    if (cut) removeSelection();
  };
  document.addEventListener('copy', e => copy(e, false)); document.addEventListener('cut', e => copy(e, true));
  document.addEventListener('keydown', onKey); document.addEventListener('keyup', onKeyUp);
  document.addEventListener('pointerdown', e => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); }, true);
  window.addEventListener('blur', releaseAll);
  window.addEventListener('resize', resize);
  window.addEventListener('pagehide', () => { finishEditing(); flush(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  document.addEventListener('dp:theme', draw);
}

async function start() {
  mount(); resize();
  let b;
  try {
    const all = await listBoards();
    let last = null; try { last = localStorage.getItem('driftpage.wb.last'); } catch { /* ignore */ }
    b = all.find(x => x.id === last) || all[0];
  } catch { toast('Storage is unavailable, so export your board to keep it'); }
  if (!b) { b = blankBoard('My whiteboard'); b.cam = { x: -W / 2, y: -H / 2, z: 1 }; }
  await openBoard(b); loaded = true;
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./service-worker.js').catch(() => { });
}
window.Whiteboard = { get board() { return board; }, get prefs() { return prefs; }, get tool() { return tool; }, setTool, setPref, perform, zoomFit };
start();
