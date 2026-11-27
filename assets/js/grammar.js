/* Driftpage — grammar checker UI.
   Underlines mistakes in the text layer without touching the document's HTML (it uses the
   CSS Custom Highlight API, so nothing is wrapped or saved), and offers a click-to-fix popup.
   All checking happens in the browser; nothing is sent anywhere. */

import { $, el, debounce } from './util.js';
import { settings } from './settings.js';
import { store } from './store.js';
import { editor } from './editor.js';
import { toast, dialog } from './ui.js';
import { check } from './grammar-rules.js';

const KINDS = {
  spelling: { label: 'Spelling', hl: 'dp-spelling' },
  grammar:  { label: 'Grammar',  hl: 'dp-grammar' },
  punct:    { label: 'Punctuation', hl: 'dp-punct' },
  style:    { label: 'Style',    hl: 'dp-style' },
};
const SKIP = 'code, pre, kbd, samp, a, script, style, [data-nogrammar]';
const BLOCK = 'P, DIV, LI, H1, H2, H3, H4, H5, H6, BLOCKQUOTE, TD, TH, FIGCAPTION';
const supported = typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined';

/* ---- personal dictionary and ignored items (per browser) ---- */
const store_ = {
  load(k) { try { return new Set(JSON.parse(localStorage.getItem(k) || '[]')); } catch { return new Set(); } },
  save(k, set) { try { localStorage.setItem(k, JSON.stringify([...set])); } catch { /* private mode */ } },
};
const dictionary = store_.load('dp.grammar.dict');
const ignored = store_.load('dp.grammar.ignore');
const ignoreKey = (i) => i.id + ':' + i.text.toLowerCase();

const byPage = new Map();      // page index → [issue]
let pop = null;
let pill = null;

/* --------------------------------- scanning -------------------------------- */
function blocksOf(layer) {
  const blocks = new Map();                                   // block element → [{node, start}]
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => n.parentElement?.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    let b = n.parentElement;
    while (b && b !== layer && !BLOCK.includes(b.tagName)) b = b.parentElement;
    b = b || layer;
    if (!blocks.has(b)) blocks.set(b, []);
    blocks.get(b).push(n);
  }
  return blocks;
}

function rangeFor(parts, start, end) {
  let pos = 0, sNode, sOff, eNode, eOff;
  for (const p of parts) {
    const len = p.nodeValue.length;
    if (sNode === undefined && start < pos + len) { sNode = p; sOff = start - pos; }
    if (end <= pos + len) { eNode = p; eOff = end - pos; break; }
    pos += len;
  }
  if (!sNode || !eNode) return null;
  const r = document.createRange();
  r.setStart(sNode, sOff); r.setEnd(eNode, eOff);
  return r;
}

function scanPage(index) {
  const entry = editor.pagesEl.get(index);
  if (!entry) { byPage.delete(index); return; }
  const issues = [];
  for (const parts of blocksOf(entry.text).values()) {
    const text = parts.map(p => p.nodeValue).join('');
    if (!text.trim()) continue;
    for (const r of check(text, { dictionary })) {
      const range = rangeFor(parts, r.start, r.end);
      if (!range) continue;
      const issue = { ...r, text: text.slice(r.start, r.end), range, page: index };
      if (ignored.has(ignoreKey(issue))) continue;
      issues.push(issue);
    }
  }
  byPage.set(index, issues);
}

function paint() {
  if (supported) {
    for (const k of Object.values(KINDS)) {
      const ranges = [];
      if (settings.get('grammar')) for (const list of byPage.values()) for (const i of list) if (KINDS[i.kind].hl === k.hl) ranges.push(i.range);
      if (ranges.length) CSS.highlights.set(k.hl, new Highlight(...ranges)); else CSS.highlights.delete(k.hl);
    }
  }
  updatePill();
}

function allIssues() { return [...byPage.entries()].sort((a, b) => a[0] - b[0]).flatMap(([, l]) => l); }

function scanAll() {
  byPage.clear();
  if (settings.get('grammar')) for (const i of editor.pagesEl.keys()) scanPage(i);
  paint();
}
const scanAllSoon = debounce(scanAll, 200);
const pending = new Set();
const scanPendingSoon = debounce(() => {
  if (settings.get('grammar')) for (const i of pending) scanPage(i);
  pending.clear();
  paint();
}, 550);

/* --------------------------------- status pill ----------------------------- */
function updatePill() {
  if (!pill) return;
  const on = settings.get('grammar');
  const n = on ? allIssues().length : 0;
  pill.hidden = !on;
  pill.textContent = n ? `✎ ${n} suggestion${n === 1 ? '' : 's'}` : '✓ Grammar';
  pill.classList.toggle('has-issues', n > 0);
  pill.title = n ? 'Review grammar suggestions' : 'No grammar issues found';
}

/* ------------------------------ fixing & popup ------------------------------ */
function applyFix(issue, replacement) {
  const text = editor.pagesEl.get(issue.page)?.text;
  if (!text) return;
  closePop();
  text.focus({ preventScroll: true });
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(issue.range);
  // execCommand keeps the browser's undo stack (Ctrl+Z restores the mistake) and fires `input` so the page saves.
  let done = false;
  try { done = replacement === '' ? document.execCommand('delete') : document.execCommand('insertText', false, replacement); } catch { /* fall through */ }
  if (!done) {
    issue.range.deleteContents();
    if (replacement) issue.range.insertNode(document.createTextNode(replacement));
    text.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

function ignoreIssue(issue, always = false) {
  if (always && issue.kind === 'spelling') { dictionary.add(issue.text.toLowerCase()); store_.save('dp.grammar.dict', dictionary); }
  else { ignored.add(ignoreKey(issue)); store_.save('dp.grammar.ignore', ignored); }
  closePop();
  scanAll();
}

function closePop() { pop?.remove(); pop = null; }

function showPop(issue) {
  closePop();
  const rect = issue.range.getBoundingClientRect();
  if (!rect.width && !rect.height) return;
  const k = KINDS[issue.kind];
  pop = el('div', { class: 'gc-pop', role: 'dialog', 'aria-label': 'Grammar suggestion', data: { kind: issue.kind } },
    el('div', { class: 'gc-head' }, el('span', { class: 'gc-dot' }), el('strong', { text: k.label })),
    el('div', { class: 'gc-msg', text: issue.message }),
    el('div', { class: 'gc-sugg' },
      issue.suggestions.length
        ? issue.suggestions.map(s => el('button', { class: 'gc-fix', onclick: () => applyFix(issue, s) }, s === '' ? 'Remove' : s === ' ' ? '␣ (one space)' : s))
        : el('span', { class: 'gc-none', text: 'No automatic fix — edit it by hand.' })),
    el('div', { class: 'gc-foot' },
      el('button', { class: 'gc-link', onclick: () => ignoreIssue(issue) }, 'Ignore'),
      issue.kind === 'spelling' ? el('button', { class: 'gc-link', onclick: () => ignoreIssue(issue, true) }, 'Add to dictionary') : null));
  document.body.append(pop);
  const w = pop.offsetWidth, h = pop.offsetHeight;
  let x = Math.min(Math.max(8, rect.left), innerWidth - w - 8);
  let y = rect.bottom + 8;
  if (y + h > innerHeight - 8) y = Math.max(8, rect.top - h - 8);
  Object.assign(pop.style, { left: x + 'px', top: y + 'px' });
  pop.querySelector('.gc-fix')?.focus({ preventScroll: true });
}

function issueAtCaret() {
  const sel = getSelection();
  if (!sel.rangeCount || !sel.isCollapsed) return null;
  const { startContainer: node, startOffset: off } = sel.getRangeAt(0);
  const list = [...byPage.values()].flat();
  return list.find(i => {
    try {
      return i.range.comparePoint(node, off) === 0 || (i.range.isPointInRange(node, off));
    } catch { return false; }
  }) || null;
}

/* ------------------------------ review dialog ------------------------------ */
export function openReview() {
  if (!settings.get('grammar')) { toast('Grammar check is switched off (Tools → Grammar check)'); return; }
  scanAll();
  const issues = allIssues();
  const body = el('div', { class: 'gc-review' });
  const draw = () => {
    body.textContent = '';
    const list = allIssues();
    if (!list.length) { body.append(el('div', { class: 'gc-clean', text: '✓ No grammar or spelling suggestions. Nice writing!' })); return; }
    list.forEach((i) => {
      const ctxNode = i.range.startContainer.nodeValue || '';
      const from = Math.max(0, i.range.startOffset - 24), to = Math.min(ctxNode.length, i.range.endOffset + 24);
      const before = ctxNode.slice(from, i.range.startOffset), after = ctxNode.slice(i.range.endOffset, to);
      const row = el('div', { class: 'gc-row', data: { kind: i.kind } },
        el('div', { class: 'gc-row-main' },
          el('div', { class: 'gc-ctx' }, (from > 0 ? '…' : '') + before, el('mark', { text: i.text }), after + (to < ctxNode.length ? '…' : '')),
          el('div', { class: 'gc-row-msg', text: `Page ${i.page + 1} · ${KINDS[i.kind].label} — ${i.message}` })),
        el('div', { class: 'gc-row-act' },
          i.suggestions[0] !== undefined ? el('button', { class: 'btn primary', onclick: () => { applyFix(i, i.suggestions[0]); setTimeout(() => { scanAll(); draw(); }, 30); } },
            i.suggestions[0] === '' ? 'Remove' : i.suggestions[0] === ' ' ? 'Fix' : i.suggestions[0]) : null,
          el('button', { class: 'btn ghost', onclick: () => { ignoreIssue(i); draw(); } }, 'Ignore')));
      body.append(row);
    });
  };
  draw();
  dialog({
    title: issues.length ? `Grammar & spelling — ${issues.length} suggestion${issues.length === 1 ? '' : 's'}` : 'Grammar & spelling',
    body, wide: true,
    actions: [
      { label: 'Fix all', kind: 'primary', onClick: () => { fixAll(); return false; } },
      { label: 'Close' },
    ],
  });
  function fixAll() {
    let guard = 0, fixed = 0;
    const tried = new Set();
    for (;;) {
      scanAll();
      const next = allIssues().find(i => i.suggestions.length && !tried.has(i.page + ignoreKey(i) + i.range.startOffset));
      if (!next || guard++ > 400) break;
      tried.add(next.page + ignoreKey(next) + next.range.startOffset);
      applyFix(next, next.suggestions[0]); fixed++;
    }
    scanAll(); draw();
    toast(fixed ? `Applied ${fixed} fix${fixed === 1 ? '' : 'es'}` : 'Nothing to fix automatically');
  }
}

/* --------------------------------- wiring ---------------------------------- */
export function toggleGrammar() { settings.set('grammar', !settings.get('grammar')); }

export function initGrammar() {
  pill = el('button', { class: 'pill gc-pill', id: 'stGrammar', onclick: openReview, hidden: true }, '✓ Grammar');
  $('#stMode')?.before(pill);

  editor.addEventListener('render', () => { closePop(); scanAllSoon(); });
  store.addEventListener('replaced', scanAllSoon);

  document.addEventListener('input', (e) => {
    const layer = e.target?.closest?.('.text-layer');
    if (!layer) return;
    closePop();
    const idx = [...editor.pagesEl.entries()].find(([, v]) => v.text === layer)?.[0];
    if (idx !== undefined) { pending.add(idx); scanPendingSoon(); }
  }, true);

  // open the suggestion popup when the caret lands in (or you click on) a highlighted range
  document.addEventListener('click', (e) => {
    if (pop && pop.contains(e.target)) return;
    if (!e.target.closest?.('.text-layer')) { closePop(); return; }
    if (!settings.get('grammar')) return;
    setTimeout(() => { const i = issueAtCaret(); if (i) showPop(i); else closePop(); }, 0);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePop();
    // Alt+Enter: fix the issue under the caret with its first suggestion
    if (e.altKey && e.key === 'Enter' && settings.get('grammar')) {
      const i = issueAtCaret();
      if (i) { e.preventDefault(); i.suggestions.length ? applyFix(i, i.suggestions[0]) : showPop(i); }
    }
  }, true);
  document.addEventListener('scroll', closePop, true);
  window.addEventListener('resize', closePop);

  settings.onChange((keys) => { if (keys.includes('grammar')) { closePop(); scanAll(); } });
  if (!supported) toast('Your browser can’t underline text inline — use Tools → Review grammar instead.', '', 5000);
  scanAllSoon();
}
