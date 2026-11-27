/* Driftpage — document model, IndexedDB persistence, undo/redo, templates. */
import { uid } from './util.js';
import { settings } from './settings.js';

const DB_NAME = 'driftpage';
const DB_VER = 1;
let dbp = null;

function db() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    if (!('indexedDB' in window)) return rej(new Error('IndexedDB unavailable'));
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains('docs')) {
        const s = d.createObjectStore('docs', { keyPath: 'id' });
        s.createIndex('updatedAt', 'updatedAt');
        s.createIndex('kind', 'kind');
      }
      if (!d.objectStoreNames.contains('assets')) d.createObjectStore('assets', { keyPath: 'id' });
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
  return dbp;
}
async function tx(storeName, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(storeName, mode);
    const s = t.objectStore(storeName);
    let out;
    try { out = fn(s); } catch (e) { rej(e); return; }
    t.oncomplete = () => res(out && out.result !== undefined ? out.result : out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

/* `hard: true` marks a page boundary the user or an imported file asked for.
   Auto-pagination never pulls content across one and never deletes such a page. */
export function emptyPage(hard = false, patch = {}) {
  return { id: uid('pg'), html: '<p><br></p>', ink: [], bg: null, hard, ...patch };
}

/* ------------------------------- templates ---------------------------------- */
export const TEMPLATES = [
  {
    id: 'blank', name: 'Blank document', icon: '📄', group: 'Documents',
    desc: 'An empty page in your default font.',
    build: () => ({ paper: 'blank' }),
  },
  {
    id: 'journal', name: 'Journal entry', icon: '📔', group: 'Journal',
    desc: 'Dated entry with a mood line and room to write.',
    build: () => {
      const d = new Date();
      const date = d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      return {
        kind: 'journal', paper: 'ruled',
        name: 'Journal — ' + d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }),
        html: `<h1>${date}</h1><p><em>How today felt:</em> </p><p><br></p><p><br></p>`,
      };
    },
  },
  {
    id: 'daily', name: 'Daily log', icon: '✅', group: 'Journal',
    desc: 'Top three tasks, notes, and a line for tomorrow.',
    build: () => ({
      kind: 'journal', paper: 'dots',
      html: `<h2>Today</h2><ul><li>&nbsp;</li><li>&nbsp;</li><li>&nbsp;</li></ul><h2>Notes</h2><p><br></p><h2>For tomorrow</h2><p><br></p>`,
    }),
  },
  {
    id: 'gratitude', name: 'Gratitude page', icon: '🌿', group: 'Journal',
    desc: 'Three good things and one thing to let go of.',
    build: () => ({
      kind: 'journal', paper: 'ruled',
      html: `<h2>Three good things</h2><ol><li>&nbsp;</li><li>&nbsp;</li><li>&nbsp;</li></ol><h2>Letting go of</h2><p><br></p>`,
    }),
  },
  {
    id: 'meeting', name: 'Meeting notes', icon: '🗂', group: 'Documents',
    desc: 'Attendees, agenda, decisions, actions.',
    build: () => ({
      html: `<h1>Meeting notes</h1><p><strong>Date:</strong> ${new Date().toLocaleDateString()}<br><strong>Present:</strong> </p><h2>Agenda</h2><ul><li>&nbsp;</li></ul><h2>Decisions</h2><ul><li>&nbsp;</li></ul><h2>Actions</h2><ul><li>&nbsp;</li></ul>`,
    }),
  },
  {
    id: 'letter', name: 'Letter', icon: '✉️', group: 'Documents',
    desc: 'Formal letter with address block and sign-off.',
    build: () => ({
      html: `<p>Your name<br>Your address</p><p>${new Date().toLocaleDateString()}</p><p>Recipient name<br>Recipient address</p><p>Dear …,</p><p><br></p><p>Yours sincerely,</p><p><br></p><p>Your name</p>`,
    }),
  },
  {
    id: 'essay', name: 'Essay', icon: '🎓', group: 'Study',
    desc: 'Title, introduction, body, conclusion, references.',
    build: () => ({
      html: `<h1>Title</h1><h2>Introduction</h2><p><br></p><h2>Body</h2><p><br></p><h2>Conclusion</h2><p><br></p><h2>References</h2><p><br></p>`,
    }),
  },
  {
    id: 'cornell', name: 'Cornell notes', icon: '📝', group: 'Study',
    desc: 'Cue column, notes column, summary strip.',
    build: () => ({ paper: 'cornell', html: `<p><br></p>` }),
  },
  {
    id: 'lined', name: 'Lined notebook', icon: '📓', group: 'Handwriting',
    desc: 'Ruled paper, pen mode on, for writing by hand.',
    build: () => ({ kind: 'notebook', paper: 'ruled', mode: 'ink', html: '<p><br></p>' }),
  },
  {
    id: 'grid', name: 'Grid notebook', icon: '▦', group: 'Handwriting',
    desc: 'Squared paper for diagrams and maths.',
    build: () => ({ kind: 'notebook', paper: 'grid', mode: 'ink', html: '<p><br></p>' }),
  },
  {
    id: 'sketch', name: 'Sketchbook', icon: '🎨', group: 'Drawing',
    desc: 'Blank landscape page with the drawing rails open.',
    build: () => ({ kind: 'sketch', paper: 'blank', orientation: 'landscape', mode: 'ink', html: '' }),
  },
  {
    id: 'storyboard', name: 'Storyboard', icon: '🎬', group: 'Drawing',
    desc: 'Six frames to draw shots in, with caption lines.',
    build: () => ({
      kind: 'sketch', paper: 'blank', orientation: 'landscape', mode: 'ink',
      html: `<table style="width:100%;border-collapse:collapse">${Array.from({ length: 2 }, () =>
        `<tr>${Array.from({ length: 3 }, () => '<td style="border:1px solid #bbb;height:150px;vertical-align:top"></td>').join('')}</tr>` +
        `<tr>${Array.from({ length: 3 }, () => '<td style="border:1px solid #ddd;height:40px;font-size:12px">&nbsp;</td>').join('')}</tr>`).join('')}</table>`,
    }),
  },
  {
    id: 'iso', name: 'Isometric sheet', icon: '⬡', group: 'Drawing',
    desc: 'Triangular grid for perspective sketching.',
    build: () => ({ kind: 'sketch', paper: 'iso', mode: 'ink', html: '' }),
  },
  {
    id: 'music', name: 'Music staves', icon: '🎼', group: 'Drawing',
    desc: 'Blank five-line staves to write notation on.',
    build: () => ({ kind: 'sketch', paper: 'music', mode: 'ink', html: '' }),
  },
  {
    id: 'resume', name: 'Resume', icon: '💼', group: 'Documents',
    desc: 'Name, summary, experience, education, skills.',
    build: () => ({
      html: `<h1>Your name</h1><p>City · email · phone · linkedin.com/in/you</p><h2>Summary</h2><p><br></p><h2>Experience</h2><p><strong>Role — Company</strong><br><em>Dates</em></p><ul><li>&nbsp;</li></ul><h2>Education</h2><p><br></p><h2>Skills</h2><p><br></p>`,
    }),
  },
];

export function newDocument(name = 'Untitled document', opts = {}) {
  const s = settings.all;
  const t = opts.template || {};
  return {
    id: uid('doc'),
    name: t.name || name,
    kind: t.kind || opts.kind || 'doc',       // doc | journal | notebook | sketch
    tags: opts.tags || [],
    pinned: false,
    mode: t.mode || s.defaultMode,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    layout: {
      pageSize: t.pageSize || s.pageSize,
      orientation: t.orientation || s.orientation,
      margin: t.margin ?? s.margin,
      paper: t.paper || s.paper,
      ruleSpacing: t.ruleSpacing ?? s.ruleSpacing,
    },
    style: { fontFamily: s.fontFamily, fontSize: s.fontSize, lineHeight: s.lineHeight },
    pages: [emptyPage(false, { html: t.html ?? '<p><br></p>' })],
  };
}

export function fromTemplate(id) {
  const t = TEMPLATES.find(x => x.id === id) || TEMPLATES[0];
  const spec = t.build() || {};
  const doc = newDocument(spec.name || t.name, { template: spec });
  doc.templateId = t.id;
  return doc;
}

class Store extends EventTarget {
  constructor() {
    super();
    this.doc = newDocument();
    this.past = [];
    this.future = [];
    this.limit = 90;
    this.dirty = false;
    this._syncHooks = new Set();
    this._saveTimer = null;
  }
  addSyncHook(fn) { this._syncHooks.add(fn); return () => this._syncHooks.delete(fn); }
  sync() { for (const fn of this._syncHooks) { try { fn(); } catch (e) { console.error(e); } } }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  clone(doc = this.doc) {
    try { return structuredClone(doc); } catch { return JSON.parse(JSON.stringify(doc)); }
  }

  /* ---------------------------- undo / redo ----------------------------- */
  snapshot(label = 'edit', { coalesceMs = 0 } = {}) {
    this.sync();
    const now = Date.now();
    const last = this.past[this.past.length - 1];
    if (last && coalesceMs && last.label === label && now - last.at < coalesceMs) {
      last.at = now; this.touch(); return;
    }
    this.past.push({ label, at: now, doc: this.clone() });
    if (this.past.length > this.limit) this.past.shift();
    this.future.length = 0;
    this.touch();
    this.emit('history');
  }
  canUndo() { return this.past.length > 0; }
  canRedo() { return this.future.length > 0; }
  undoLabel() { return this.past[this.past.length - 1]?.label || ''; }
  redoLabel() { return this.future[this.future.length - 1]?.label || ''; }
  undo() {
    if (!this.past.length) return false;
    this.sync();
    const entry = this.past.pop();
    this.future.push({ label: entry.label, at: Date.now(), doc: this.clone() });
    this.doc = entry.doc;
    this.emit('replaced', { reason: 'undo', label: entry.label });
    this.emit('history'); this.touch();
    return entry.label;
  }
  redo() {
    if (!this.future.length) return false;
    this.sync();
    const entry = this.future.pop();
    this.past.push({ label: entry.label, at: Date.now(), doc: this.clone() });
    this.doc = entry.doc;
    this.emit('replaced', { reason: 'redo', label: entry.label });
    this.emit('history'); this.touch();
    return entry.label;
  }
  clearHistory() { this.past.length = 0; this.future.length = 0; this.emit('history'); }

  /* ---------------------------- persistence ----------------------------- */
  touch() {
    this.doc.updatedAt = Date.now();
    this.dirty = true;
    this.emit('dirty');
    this.scheduleSave();
  }
  scheduleSave() {
    if (!settings.get('autosave')) return;
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.save().catch(e => console.warn('autosave failed', e)),
      Math.max(1, settings.get('autosaveInterval')) * 1000);
  }
  async save() {
    this.sync();
    try {
      await tx('docs', 'readwrite', s => s.put(this.clone()));
      this.dirty = false;
      this.emit('saved', { at: Date.now() });
      this.pushRecent();
      return true;
    } catch (e) { this.emit('saveerror', { error: e }); return false; }
  }
  async list() {
    try {
      const d = await db();
      return await new Promise((res, rej) => {
        const req = d.transaction('docs', 'readonly').objectStore('docs').getAll();
        req.onsuccess = () => res((req.result || []).sort((a, b) => b.updatedAt - a.updatedAt));
        req.onerror = () => rej(req.error);
      });
    } catch { return []; }
  }
  async get(id) {
    const d = await db();
    return new Promise((res, rej) => {
      const req = d.transaction('docs', 'readonly').objectStore('docs').get(id);
      req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error);
    });
  }
  async open(id) {
    const doc = await this.get(id);
    if (!doc) throw new Error('Document not found');
    this.setDoc(doc, 'open');
    return doc;
  }
  async put(doc) { await tx('docs', 'readwrite', s => s.put(doc)); this.emit('listchanged'); }
  async remove(id) { await tx('docs', 'readwrite', s => s.delete(id)); this.emit('listchanged'); }
  async duplicate(id) {
    const doc = await this.get(id); if (!doc) return null;
    const copy = this.clone(doc);
    copy.id = uid('doc'); copy.name = doc.name + ' (copy)';
    copy.createdAt = copy.updatedAt = Date.now(); copy.pinned = false;
    await this.put(copy); return copy;
  }
  async setPinned(id, pinned) {
    const doc = await this.get(id); if (!doc) return;
    doc.pinned = !!pinned; await this.put(doc);
    if (this.doc.id === id) this.doc.pinned = !!pinned;
  }
  async rename(id, name) {
    const doc = await this.get(id); if (!doc) return;
    doc.name = name; doc.updatedAt = Date.now(); await this.put(doc);
    if (this.doc.id === id) { this.doc.name = name; this.emit('meta'); }
  }
  setDoc(doc, reason = 'set') {
    this.doc = doc;
    this.clearHistory();
    this.dirty = false;
    this.emit('replaced', { reason });
  }
  pushRecent() {
    try {
      const key = 'driftpage.recent';
      const list = JSON.parse(localStorage.getItem(key) || '[]').filter(r => r.id !== this.doc.id);
      list.unshift({ id: this.doc.id, name: this.doc.name, kind: this.doc.kind, at: Date.now(), pages: this.doc.pages.length });
      localStorage.setItem(key, JSON.stringify(list.slice(0, settings.get('recentLimit'))));
    } catch { /* ignore */ }
  }
  recent() { try { return JSON.parse(localStorage.getItem('driftpage.recent') || '[]'); } catch { return []; } }

  /* ------------------------------- pages -------------------------------- */
  page(i) { return this.doc.pages[i]; }
  addPage(at = this.doc.pages.length) {
    this.snapshot('add page');
    this.doc.pages.splice(at, 0, emptyPage(true));
    this.emit('pagesChanged', { at });
  }
  deletePage(i) {
    if (this.doc.pages.length <= 1) return false;
    this.snapshot('delete page');
    this.doc.pages.splice(i, 1);
    this.emit('pagesChanged', { at: i });
    return true;
  }
  movePage(from, to) {
    if (from === to || to < 0 || to >= this.doc.pages.length) return;
    this.snapshot('move page');
    const [p] = this.doc.pages.splice(from, 1);
    this.doc.pages.splice(to, 0, p);
    this.emit('pagesChanged', { at: Math.min(from, to) });
  }
  duplicatePage(i) {
    const p = this.doc.pages[i]; if (!p) return;
    this.snapshot('duplicate page');
    const copy = this.clone(p); copy.id = uid('pg'); copy.hard = true;
    copy.ink = (copy.ink || []).map(s => ({ ...s, id: uid('st') }));
    this.doc.pages.splice(i + 1, 0, copy);
    this.emit('pagesChanged', { at: i + 1 });
  }
}

export const store = new Store();
