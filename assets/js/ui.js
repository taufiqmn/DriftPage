/* Driftpage — toasts, dialogs, context menus, command palette */
import { $, el } from './util.js';

let toastHost;
export function toast(msg, kind = '', ms = 2600) {
  if (!toastHost) { toastHost = el('div', { class: 'toasts' }); document.body.append(toastHost); }
  const t = el('div', { class: 'toast ' + kind, text: msg });
  toastHost.append(t);
  setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, ms);
  return t;
}

/* ---------- dialog ---------- */
export function dialog({ title, body, actions = [], wide = false, onClose, closeOnScrim = true }) {
  const scrim = el('div', { class: 'scrim' });
  const box = el('div', { class: 'dialog' + (wide ? ' wide' : '') });
  const bodyEl = el('div', { class: 'dialog-body' });
  if (typeof body === 'string') bodyEl.innerHTML = body; else if (body) bodyEl.append(body);

  const close = (reason) => {
    scrim.remove();
    document.removeEventListener('keydown', onKey, true);
    onClose?.(reason);
  };
  const onKey = (e) => {
    if (!scrim.isConnected) { close('detached'); return; }   // never leak the listener
    if (e.key === 'Escape') { e.stopPropagation(); close('escape'); }
  };
  document.addEventListener('keydown', onKey, true);

  const foot = el('div', { class: 'dialog-foot' });
  for (const a of actions) {
    foot.append(el('button', {
      class: 'btn ' + (a.kind || 'ghost'),
      onclick: async () => { const keep = await a.onClick?.(bodyEl, close); if (!keep) close('action'); },
    }, a.label));
  }
  box.append(
    el('div', { class: 'dialog-head' }, title || '', el('span', { class: 'spacer' }),
      el('button', { class: 'btn icon', title: 'Close (Esc)', onclick: () => close('x') }, '✕')),
    bodyEl,
    actions.length ? foot : null,
  );
  scrim.append(box);
  scrim.addEventListener('pointerdown', (e) => { if (closeOnScrim && e.target === scrim) close('scrim'); });
  document.body.append(scrim);
  return { scrim, box, body: bodyEl, close };
}

export function confirmDialog(message, { title = 'Please confirm', okLabel = 'OK', danger = false } = {}) {
  return new Promise((res) => {
    let done = false;
    dialog({
      title,
      body: el('div', { class: 'hint', style: { fontSize: '13.5px' }, text: message }),
      actions: [
        { label: 'Cancel', onClick: () => { done = true; res(false); } },
        { label: okLabel, kind: danger ? 'primary danger' : 'primary', onClick: () => { done = true; res(true); } },
      ],
      onClose: () => { if (!done) res(false); },
    });
  });
}

export function promptDialog(label, value = '', { title = 'Enter value', okLabel = 'OK' } = {}) {
  return new Promise((res) => {
    let done = false;
    const input = el('input', { class: 'sel', value, style: { width: '100%' } });
    const d = dialog({
      title,
      body: el('div', { class: 'field' }, el('label', {}, label), input),
      actions: [
        { label: 'Cancel', onClick: () => { done = true; res(null); } },
        { label: okLabel, kind: 'primary', onClick: () => { done = true; res(input.value); } },
      ],
      onClose: () => { if (!done) res(null); },
    });
    input.focus(); input.select();
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { done = true; res(input.value); d.close('enter'); } });
  });
}

/* ---------- context / dropdown menu ---------- */
let openMenu = null;
export function menu(items, { x, y, anchor } = {}) {
  closeMenu();
  const m = el('div', { class: 'menu', role: 'menu' });
  for (const it of items) {
    if (!it) continue;
    if (it === '-' || it.sep) { m.append(el('div', { class: 'sep' })); continue; }
    const b = el('button', { role: 'menuitem', disabled: it.disabled || false, onclick: (e) => { e.stopPropagation(); closeMenu(); it.onClick?.(); } },
      el('span', { style: { width: '18px', textAlign: 'center' }, text: it.icon || '' }),
      el('span', {}, it.label),
      it.key ? el('span', { class: 'k', text: it.key }) : null);
    if (it.checked) b.style.fontWeight = '650';
    m.append(b);
  }
  document.body.append(m);
  const r = m.getBoundingClientRect();
  let px = x, py = y;
  if (anchor) {
    const a = anchor.getBoundingClientRect();
    px = a.left; py = a.bottom + 4;
  }
  px = Math.min(px ?? 10, innerWidth - r.width - 8);
  py = Math.min(py ?? 10, innerHeight - r.height - 8);
  m.style.left = Math.max(6, px) + 'px';
  m.style.top = Math.max(6, py) + 'px';
  openMenu = m;
  setTimeout(() => {
    document.addEventListener('pointerdown', onDoc, true);
    document.addEventListener('keydown', onKey, true);
  }, 0);
  return m;
}
function onDoc(e) { if (openMenu && !openMenu.contains(e.target)) closeMenu(); }
function onKey(e) { if (e.key === 'Escape') closeMenu(); }
export function closeMenu() {
  if (!openMenu) return;
  openMenu.remove(); openMenu = null;
  document.removeEventListener('pointerdown', onDoc, true);
  document.removeEventListener('keydown', onKey, true);
}

/* ---------- command palette ---------- */
export function palette(commands) {
  const input = el('input', { placeholder: 'Type a command…  (e.g. pen, export pdf, dark mode)', 'aria-label': 'Command search' });
  const results = el('div', { class: 'results' });
  const box = el('div', { class: 'dialog palette', style: { width: 'min(620px, 96vw)' } }, input, results);
  const scrim = el('div', { class: 'scrim' }, box);
  let idx = 0, shown = [];

  const render = () => {
    const q = input.value.trim().toLowerCase();
    shown = (q ? commands.filter(c => (c.label + ' ' + (c.group || '') + ' ' + (c.keywords || '')).toLowerCase().includes(q)) : commands).slice(0, 60);
    idx = Math.min(idx, Math.max(0, shown.length - 1));
    results.textContent = '';
    shown.forEach((c, i) => {
      results.append(el('button', { class: i === idx ? 'on' : '', onclick: () => run(c) },
        el('span', { style: { width: '20px' }, text: c.icon || '›' }),
        el('span', {}, c.label),
        el('span', { class: 'k', style: { marginLeft: 'auto' }, text: c.key || c.group || '' })));
    });
    if (!shown.length) results.append(el('div', { class: 'hint', style: { padding: '12px' }, text: 'No matching command' }));
  };
  const close = () => { scrim.remove(); document.removeEventListener('keydown', key, true); };
  const run = (c) => { close(); setTimeout(() => c.run?.(), 0); };
  const key = (e) => {
    if (!scrim.isConnected) { close(); return; }             // never leak the listener
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(idx + 1, shown.length - 1); render(); results.children[idx]?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(idx - 1, 0); render(); results.children[idx]?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); if (shown[idx]) run(shown[idx]); }
  };
  input.addEventListener('input', () => { idx = 0; render(); });
  document.addEventListener('keydown', key, true);
  scrim.addEventListener('pointerdown', e => { if (e.target === scrim) close(); });
  document.body.append(scrim);
  render(); input.focus();
}

/* small helpers for building panels */
export function switchRow(label, checked, onChange, hint) {
  const sw = el('button', { class: 'switch', role: 'switch', 'aria-checked': String(!!checked) });
  sw.addEventListener('click', () => {
    const next = sw.getAttribute('aria-checked') !== 'true';
    sw.setAttribute('aria-checked', String(next)); onChange(next);
  });
  const row = el('div', { class: 'field row' }, el('label', {}, label), sw);
  return hint ? el('div', { class: 'field' }, row, el('div', { class: 'hint', text: hint })) : row;
}
export function selectRow(label, options, value, onChange) {
  const sel = el('select', { class: 'sel', onchange: e => onChange(e.target.value) });
  for (const o of options) {
    const [v, t] = Array.isArray(o) ? o : [o, o];
    sel.append(el('option', { value: v, selected: String(v) === String(value) }, t));
  }
  return el('div', { class: 'field' }, el('label', {}, label), sel);
}
export function rangeRow(label, min, max, step, value, onChange, fmt = v => v) {
  const out = el('span', { text: fmt(value), style: { minWidth: '34px', textAlign: 'right' } });
  const r = el('input', {
    type: 'range', min, max, step, value,
    oninput: e => { out.textContent = fmt(+e.target.value); onChange(+e.target.value); },
  });
  return el('div', { class: 'field' }, el('label', {}, label), el('div', { class: 'slider-wrap' }, r, out));
}
export function colorRow(label, value, onChange) {
  const c = el('input', { type: 'color', value, oninput: e => onChange(e.target.value) });
  return el('div', { class: 'field row' }, el('label', {}, label), c);
}
