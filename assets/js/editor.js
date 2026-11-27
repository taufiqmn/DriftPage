/* Driftpage — the page view: paper, text layer, ink layer, zoom, pagination. */

import { $, $$, el, clamp, debounce } from './util.js';
import { settings, pageGeometry } from './settings.js';
import { store, emptyPage } from './store.js';
import { ink, InkLayer } from './ink.js';
import { toast } from './ui.js';

const MIN_ZOOM = 25, MAX_ZOOM = 400;

class Editor extends EventTarget {
  constructor() {
    super();
    this.zoom = 100;
    this.active = 0;
    this.stage = null;
    this.pagesEl = new Map();
    this._ro = null;
    this.fit = 'none';            // none | width | page
  }
  emit(t, d) { this.dispatchEvent(new CustomEvent(t, { detail: d })); }

  mount(stage) {
    this.stage = stage;
    store.addSyncHook(() => this.flush());
    store.addEventListener('replaced', () => { this.active = 0; this.render(); });
    store.addEventListener('pagesChanged', () => this.render());
    settings.onChange(keys => {
      if (keys.some(k => ['pageSize', 'orientation', 'margin', 'paper', 'ruleSpacing', 'canvasQuality', 'inkUnderText', 'density'].includes(k))) this.render();
      if (keys.some(k => ['fontFamily', 'fontSize', 'lineHeight', 'spellcheck'].includes(k))) this.applyStyle();
    });
    window.addEventListener('resize', debounce(() => { this.applyFit(); this.resizeLayers(); }, 120));
    this.render();
  }

  geo() { return pageGeometry(store.doc.layout || {}); }

  /* ------------------------------- rendering -------------------------------- */
  render() {
    if (!this.stage) return;
    const scroll = this.stage.scrollTop;
    this.stage.textContent = '';
    this.pagesEl.clear();
    ink.reset();

    const g = this.geo();
    const holder = el('div', { class: 'pages', id: 'pages' });
    store.doc.pages.forEach((p, i) => holder.append(this.buildPage(p, i, g)));
    this.stage.append(holder);
    this.applyZoom();
    this.applyStyle();
    requestAnimationFrame(() => {
      this.autoFitIfCramped();
      this.resizeLayers();
      this.stage.scrollTop = scroll;
      this.updateStatus();
    });
    this.emit('render');
  }

  buildPage(page, i, g) {
    const paper = page.paper || g.paper;
    const wrap = el('div', {
      class: 'page', data: { index: String(i), paper },
      style: { width: g.w + 'px', minHeight: g.h + 'px' },
    });
    wrap.style.setProperty('--rule', (page.ruleSpacing || g.ruleSpacing || 32) + 'px');
    wrap.style.setProperty('--pad', g.margin + 'px');

    if (page.bg) wrap.append(el('img', { class: 'page-bg', src: page.bg, alt: '' }));

    const text = el('div', {
      class: 'text-layer',
      contenteditable: 'true',
      spellcheck: String(settings.get('spellcheck')),
      role: 'textbox',
      'aria-multiline': 'true',
      'aria-label': 'Page ' + (i + 1),
      html: page.html || '<p><br></p>',
    });
    const canvas = el('canvas', { class: 'ink-layer' });
    const overlay = el('canvas', { class: 'ink-overlay' });

    const stack = el('div', { class: 'page-stack' + (settings.get('inkUnderText') ? ' ink-under' : '') },
      canvas, overlay, text);
    wrap.append(stack, el('div', { class: 'page-num', text: String(i + 1) }));

    text.addEventListener('focus', () => { this.active = i; this.updateStatus(); this.emit('active', { index: i }); });
    text.addEventListener('input', () => {
      page.html = text.innerHTML;
      store.snapshot('typing', { coalesceMs: 900 });
      this.updateStatus();
      this.autoPaginate(i);
    });
    text.addEventListener('keydown', (e) => this.onTextKey(e, i, text));
    text.addEventListener('paste', (e) => this.onPaste(e));
    wrap.addEventListener('pointerdown', () => { this.active = i; ink.activeIndex = i; this.updateStatus(); }, true);

    this.pagesEl.set(i, { wrap, text, canvas, overlay, stack });
    requestAnimationFrame(() => {
      const layer = new InkLayer(ink, i, canvas, wrap, overlay);
      ink.register(i, layer);
    });
    return wrap;
  }

  applyStyle() {
    const s = store.doc.style || {};
    const root = document.documentElement;
    root.style.setProperty('--doc-font', s.fontFamily || settings.get('fontFamily'));
    root.style.setProperty('--doc-size', (s.fontSize || settings.get('fontSize')) + 'px');
    root.style.setProperty('--doc-lh', String(s.lineHeight || settings.get('lineHeight')));
    for (const { text } of this.pagesEl.values()) text.spellcheck = settings.get('spellcheck');
  }

  resizeLayers() { for (const l of ink.all()) l.resize(); }

  /* --------------------------------- zoom ----------------------------------- */
  applyZoom() {
    const holder = $('#pages', this.stage);
    if (holder) holder.style.setProperty('--zoom', (this.zoom / 100).toFixed(3));
    this.updateStatus();
  }
  /* On a narrow screen an A4 page at 100% is wider than the window, so unless
     the user has chosen a zoom themselves, fit it to the width once. */
  autoFitIfCramped() {
    if (this.userZoomed || this.fit !== 'none' || !this.stage) return;
    const g = this.geo();
    if (this.stage.clientWidth && this.stage.clientWidth < g.w + 48) this.fitWidth();
  }

  setZoom(z, { fit = 'none' } = {}) {
    this.userZoomed = true;
    this.fit = fit;
    this.zoom = clamp(Math.round(z), MIN_ZOOM, MAX_ZOOM);
    this.applyZoom();
    requestAnimationFrame(() => this.resizeLayers());
    this.emit('zoom', { zoom: this.zoom });
  }
  zoomBy(delta) { this.setZoom(this.zoom + delta); }
  applyFit() {
    if (this.fit === 'none' || !this.stage) return;
    const g = this.geo();
    const availW = this.stage.clientWidth - 64;
    const availH = this.stage.clientHeight - 64;
    const z = this.fit === 'width' ? (availW / g.w) * 100 : Math.min(availW / g.w, availH / g.h) * 100;
    this.zoom = clamp(Math.round(z), MIN_ZOOM, MAX_ZOOM);
    this.applyZoom();
    requestAnimationFrame(() => this.resizeLayers());
  }
  fitWidth() { this.fit = 'width'; this.applyFit(); }
  fitPage() { this.fit = 'page'; this.applyFit(); }

  /* ------------------------------ text editing ------------------------------- */
  flush() {
    for (const [i, refs] of this.pagesEl) {
      const p = store.doc.pages[i];
      if (p && refs.text) p.html = refs.text.innerHTML;
    }
  }
  focusPage(i, { toStart = false } = {}) {
    const refs = this.pagesEl.get(i); if (!refs) return;
    refs.text.focus();
    const sel = getSelection(); if (!sel) return;
    const r = document.createRange();
    r.selectNodeContents(refs.text); r.collapse(toStart);
    sel.removeAllRanges(); sel.addRange(r);
    refs.wrap.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  onTextKey(e, i, text) {
    if (e.key === 'Tab') {
      e.preventDefault();
      document.execCommand('insertHTML', false, '&nbsp;&nbsp;&nbsp;&nbsp;');
      return;
    }
    if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); this.insertPageBreak(i); return; }
    if (e.key === 'ArrowDown' || e.key === 'PageDown') {
      const sel = getSelection();
      if (sel?.focusNode && this.atEdge(text, 'end') && i < store.doc.pages.length - 1) { e.preventDefault(); this.focusPage(i + 1, { toStart: true }); }
    }
    if (e.key === 'ArrowUp' || e.key === 'PageUp') {
      if (this.atEdge(text, 'start') && i > 0) { e.preventDefault(); this.focusPage(i - 1); }
    }
    if (e.key === 'Backspace' && this.isEmpty(text) && i > 0) {
      e.preventDefault(); store.deletePage(i); requestAnimationFrame(() => this.focusPage(Math.max(0, i - 1)));
    }
  }
  atEdge(text, which) {
    const sel = getSelection(); if (!sel || !sel.rangeCount) return false;
    const r = sel.getRangeAt(0).cloneRange();
    const probe = document.createRange();
    probe.selectNodeContents(text);
    if (which === 'start') { probe.setEnd(r.startContainer, r.startOffset); return probe.toString().trim() === ''; }
    probe.setStart(r.endContainer, r.endOffset); return probe.toString().trim() === '';
  }
  isEmpty(text) { return !text.textContent.trim() && !text.querySelector('img,table,hr'); }

  onPaste(e) {
    const html = e.clipboardData?.getData('text/html');
    const plain = e.clipboardData?.getData('text/plain');
    const files = [...(e.clipboardData?.files || [])];
    if (files.length && files[0].type.startsWith('image/')) {
      e.preventDefault();
      const r = new FileReader();
      r.onload = () => this.insertHtml(`<img src="${r.result}" style="max-width:100%">`);
      r.readAsDataURL(files[0]);
      return;
    }
    if (html) {
      e.preventDefault();
      // keep structure, drop scripts, styles and remote classes
      const clean = html
        .replace(/<\/?(script|style|meta|link)[^>]*>/gi, '')
        .replace(/ on[a-z]+="[^"]*"/gi, '')
        .replace(/ class="[^"]*"/gi, '');
      this.insertHtml(clean);
      return;
    }
    if (plain && /\n/.test(plain)) {
      e.preventDefault();
      this.insertHtml(plain.split(/\n{2,}/).map(p => '<p>' + p.replace(/\n/g, '<br>') + '</p>').join(''));
    }
  }

  insertHtml(html) {
    const refs = this.pagesEl.get(this.active);
    refs?.text.focus();
    document.execCommand('insertHTML', false, html);
    store.snapshot('insert');
    this.updateStatus();
    this.autoPaginate(this.active);
  }
  exec(cmd, value = null) {
    const refs = this.pagesEl.get(this.active);
    if (!refs) return;
    if (document.activeElement !== refs.text && !refs.text.contains(document.activeElement)) refs.text.focus();
    try { document.execCommand('styleWithCSS', false, true); } catch { }
    document.execCommand(cmd, false, value);
    store.snapshot(cmd, { coalesceMs: 400 });
    this.emit('format');
    this.updateStatus();
  }
  queryState(cmd) { try { return document.queryCommandState(cmd); } catch { return false; } }
  queryValue(cmd) { try { return document.queryCommandValue(cmd); } catch { return ''; } }

  insertPageBreak(i = this.active) {
    store.addPage(i + 1);
    requestAnimationFrame(() => this.focusPage(i + 1, { toStart: true }));
  }

  /* --------------------------- auto pagination ------------------------------ */
  /* When typing overflows the page box, push the trailing blocks onto the next
     page. Never crosses a hard break, so imported page structure survives. */
  autoPaginate = debounce((i) => {
    const refs = this.pagesEl.get(i);
    if (!refs) return;
    const g = this.geo();
    const inner = g.h - g.margin * 2;
    const text = refs.text;
    if (text.scrollHeight <= inner + 4) return;

    /* Work out what has to move first. Only then touch the model — otherwise a
       page that overflows by a single un-splittable block would leave a blank
       page behind in the document that the view never renders. */
    const moved = [];
    let guard = 0;
    while (text.scrollHeight > inner + 4 && text.children.length > 1 && guard++ < 400) {
      const last = text.lastElementChild;
      moved.unshift(last.outerHTML);
      last.remove();
    }
    if (!moved.length) return;

    let next = store.doc.pages[i + 1];
    if (!next || next.hard) {
      store.doc.pages.splice(i + 1, 0, emptyPage(false));
      next = store.doc.pages[i + 1];
    }
    store.doc.pages[i].html = text.innerHTML;
    next.html = moved.join('') + (next.html === '<p><br></p>' ? '' : next.html);
    store.touch();
    const caretWasAtEnd = this.atEdge(text, 'end');
    this.render();
    if (caretWasAtEnd) requestAnimationFrame(() => this.focusPage(i + 1, { toStart: true }));
  }, 400);

  /* -------------------------------- status ---------------------------------- */
  stats() {
    let words = 0, chars = 0;
    for (const p of store.doc.pages) {
      const txt = (p.html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
      const w = txt.trim().split(/\s+/).filter(Boolean);
      words += w.length; chars += txt.replace(/\s+/g, ' ').trim().length;
    }
    const strokes = store.doc.pages.reduce((n, p) => n + (p.ink?.length || 0), 0);
    return { words, chars, strokes, pages: store.doc.pages.length, minutes: Math.max(1, Math.round(words / 220)) };
  }
  updateStatus = debounce(() => {
    const s = this.stats();
    const set = (id, v) => { const n = document.getElementById(id); if (n) n.textContent = v; };
    set('stPage', `Page ${this.active + 1} / ${s.pages}`);
    set('stWords', `${s.words} words`);
    set('stReading', `${s.minutes} min read`);
    set('stZoom', this.zoom + '%');
    set('stMode', ink.mode === 'ink' ? 'Drawing' : 'Typing');
    set('stPen', ink.inputStatus());
    this.emit('status', s);
  }, 90);
}

export const editor = new Editor();

/* Re-flow every page after a bulk change (import, paper change, page resize). */
Editor.prototype.reflow = function reflow() {
  for (let i = 0; i < store.doc.pages.length; i++) this.autoPaginate.flush?.(i);
  this.render();
};

/* Strip anything executable or remote out of imported / pasted HTML before it
   goes into a contenteditable page. Keeps structure and inline styling. */
export function sanitize(html = '') {
  const doc = new DOMParser().parseFromString('<div id="root">' + html + '</div>', 'text/html');
  const root = doc.getElementById('root');
  if (!root) return '';
  root.querySelectorAll('script,style,iframe,object,embed,link,meta,form,input,button,noscript').forEach(n => n.remove());
  for (const n of root.querySelectorAll('*')) {
    for (const a of [...n.attributes]) {
      const name = a.name.toLowerCase();
      const val = (a.value || '').trim();
      if (name.startsWith('on')) { n.removeAttribute(a.name); continue; }
      if (name === 'class' || name === 'id') { n.removeAttribute(a.name); continue; }
      if ((name === 'href' || name === 'src') && /^\s*javascript:/i.test(val)) { n.removeAttribute(a.name); continue; }
      if (name === 'style' && /expression\(|url\(\s*javascript/i.test(val)) n.removeAttribute(a.name);
    }
  }
  return root.innerHTML;
}
