/* Driftpage — boot, routing between home and the editor, page thumbnails,
   global shortcuts, drag-and-drop, install prompt. */

import { $, el, debounce } from './util.js';
import { settings, applyTheme } from './settings.js';
import { store, newDocument } from './store.js';
import { editor } from './editor.js';
import { ink } from './ink.js';
import { toast } from './ui.js';
import { closeMenus, closePopovers } from './menus.js';
import { buildMenuBar, openPalette, refreshToolbar } from './menubar.js';
import { buildLeftRail, buildRightRail, buildDock, initDrawUi, refreshRails } from './drawui.js';
import { buildPanel, openPanel, closePanel } from './panels.js';
import { buildHome, refresh as refreshHome } from './home.js';
import { openIntoDocument } from './files.js';
import { paintStroke } from './brushes.js';
import * as inkcolor from './inkcolor.js';
const { forcePaper, setPaperOverride } = inkcolor;
import * as A from './actions.js';
import { initGrammar } from './grammar.js';

applyTheme();

const view = { current: 'home' };

/* --------------------------------- routing -------------------------------- */
function showView(which) {
  view.current = which;
  document.documentElement.dataset.view = which;
  A.state.view = which;
  if (which === 'home') { refreshHome(); closeMenus(); closePopovers(); }
  else requestAnimationFrame(() => { editor.resizeLayers(); refreshRails(); });
}
document.addEventListener('dp:home', () => showView('home'));
document.addEventListener('dp:editor', () => showView('editor'));

/* ------------------------------ page thumbnails ---------------------------- */
function renderThumbs() {
  const host = document.getElementById('thumbs');
  if (!host) return;
  host.textContent = '';
  store.doc.pages.forEach((p, i) => {
    const c = el('canvas', { class: 'pthumb-canvas', width: '110', height: '150' });
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 110, 150);
    const text = (p.html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    ctx.fillStyle = '#d3d8e2';
    let y = 12, k = 0; const words = text.split(' ');
    while (y < 142 && k < words.length) { ctx.fillRect(8, y, Math.min(94, 20 + (words[k].length * 6) % 74), 2.6); y += 7; k += 2; }
    if (p.ink?.length) {
      ctx.save();
      const s = Math.min(110 / 794, 150 / 1123);
      ctx.scale(s, s);
      forcePaper('light', () => { for (const st of p.ink.slice(0, 600)) paintStroke(ctx, st); });
      ctx.restore();
    }
    const btn = el('button', {
      class: 'pthumb' + (i === editor.active ? ' on' : ''),
      title: 'Page ' + (i + 1),
      onclick: () => editor.focusPage(i),
      oncontextmenu: (e) => {
        e.preventDefault();
        import('./menus.js').then(({ menu }) => menu([
          { label: 'Add a page after this', onClick: () => store.addPage(i + 1) },
          { label: 'Duplicate this page', onClick: () => store.duplicatePage(i) },
          { label: 'Move up', disabled: i === 0, onClick: () => store.movePage(i, i - 1) },
          { label: 'Move down', disabled: i === store.doc.pages.length - 1, onClick: () => store.movePage(i, i + 1) },
          '-',
          { label: 'Delete this page', onClick: () => store.deletePage(i) },
        ], { x: e.clientX, y: e.clientY }));
      },
    }, c, el('span', { class: 'pthumb-num', text: String(i + 1) }));
    host.append(btn);
  });
}
const renderThumbsSoon = debounce(renderThumbs, 240);

/* -------------------------------- shortcuts -------------------------------- */
function shortcuts(e) {
  const meta = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (e.key === 'F7') { e.preventDefault(); import('./grammar.js').then(g => g.openReview()); return; }
  if (meta && key === 'k') { e.preventDefault(); openPalette(); return; }
  if (meta && key === 's') { e.preventDefault(); A.saveDoc(); return; }
  if (meta && key === 'o') { e.preventDefault(); A.importFiles(); return; }
  if (meta && key === 'p') { e.preventDefault(); A.printDoc(); return; }
  if (meta && key === 'h') { e.preventDefault(); A.findReplace(); return; }
  if (meta && key === ',') { e.preventDefault(); openPanel('settings'); return; }
  if (meta && e.shiftKey && key === 'd') { e.preventDefault(); A.toggleMode(); return; }
  if (meta && e.altKey && key === 'n') { e.preventDefault(); A.newDoc('blank'); return; }
  if (meta && key === 'z' && !e.shiftKey) { e.preventDefault(); A.undo(); return; }
  if (meta && (key === 'y' || (key === 'z' && e.shiftKey))) { e.preventDefault(); A.redo(); return; }
  if (meta && (key === '=' || key === '+')) { e.preventDefault(); A.zoomIn(); return; }
  if (meta && key === '-') { e.preventDefault(); A.zoomOut(); return; }
  if (meta && key === '0') { e.preventDefault(); A.setZoom(100); return; }
  if (meta && e.key === 'Enter') { e.preventDefault(); A.insertPageBreak(); return; }
  if (e.key === 'Escape') { closeMenus(); closePopovers(); }
}

/* --------------------------------- mounting -------------------------------- */
function mount() {
  buildMenuBar(document.getElementById('menubar'));
  buildLeftRail(document.getElementById('leftRail'));
  buildRightRail(document.getElementById('rightRail'));
  buildDock(document.getElementById('dock'));
  buildPanel(document.getElementById('panel'));
  buildHome(document.getElementById('home'));
  initDrawUi();
  initGrammar();
  editor.mount(document.getElementById('stage'));

  renderThumbs();
  store.addEventListener('pagesChanged', renderThumbs);
  store.addEventListener('replaced', renderThumbs);
  store.addEventListener('saved', renderThumbsSoon);
  editor.addEventListener('active', () => {
    document.querySelectorAll('.pthumb').forEach((n, i) => n.classList.toggle('on', i === editor.active));
  });
  ink.addEventListener('stroke', renderThumbsSoon);

  document.addEventListener('keydown', shortcuts);
  document.getElementById('btnSidebar')?.addEventListener('click', A.toggleSidebar);
  document.getElementById('addPage')?.addEventListener('click', () => store.addPage());

  /* Alt+drag pans the page from anywhere */
  document.getElementById('stage')?.addEventListener('pointerdown', (e) => {
    if (e.altKey) { e.preventDefault(); ink.startPan(e); }
  });
  /* Ctrl+wheel zooms, like every other editor */
  document.getElementById('stage')?.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    editor.zoomBy(e.deltaY > 0 ? -10 : 10);
  }, { passive: false });

  /* drop a file onto the editor to bring it in */
  const stage = document.getElementById('stage');
  stage?.addEventListener('dragover', e => { e.preventDefault(); stage.classList.add('dropping'); });
  stage?.addEventListener('dragleave', () => stage.classList.remove('dropping'));
  stage?.addEventListener('drop', async (e) => {
    e.preventDefault(); stage.classList.remove('dropping');
    for (const f of [...(e.dataTransfer?.files || [])]) {
      try { await openIntoDocument(f); } catch (err) { toast('Could not open ' + f.name, 'warn'); }
    }
  });

  /* printing always goes onto white paper: redraw the ink as light-mode ink
     first, then put it back afterwards */
  const redrawAll = () => { for (const l of ink.all()) { l.unfreeze(); l.redraw(); } };
  window.addEventListener('beforeprint', () => { setPaperOverride('light'); redrawAll(); });
  window.addEventListener('afterprint', () => { setPaperOverride(null); redrawAll(); });

  window.addEventListener('beforeunload', (e) => {
    if (!store.dirty) return;
    store.save();
  });
  settings.onChange((keys) => { if (keys.some(k => ['theme', 'accent', 'uiScale', 'density', 'reduceMotion', 'showRulers', 'showStatusBar', 'darkPaper'].includes(k))) applyTheme(); });
}

/* --------------------------------- start up -------------------------------- */
async function start() {
  mount();
  const start = settings.get('startScreen');
  const recent = store.recent();
  if (start === 'lastDoc' && recent[0]) {
    try { await store.open(recent[0].id); showView('editor'); editor.render(); }
    catch { showView('home'); }
  } else if (start === 'blank') {
    store.setDoc(newDocument(), 'new'); showView('editor'); editor.render();
  } else {
    showView('home');
  }
  ink.setMode(store.doc.mode === 'ink' ? 'ink' : 'text');
  refreshToolbar();
  editor.updateStatus();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./service-worker.js').catch(() => { });
  }
}

let installEvent = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); installEvent = e;
  const b = document.getElementById('btnInstall');
  if (!b) return;
  b.hidden = false;
  b.onclick = async () => { b.hidden = true; installEvent?.prompt(); installEvent = null; };
});

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();

/* exposed for the console and for the Electron wrapper's menus */
window.Driftpage = { store, editor, ink, settings, actions: A, showView };
/* colour helpers, handy in the console and used by the test suite */
window.__ic = inkcolor;
