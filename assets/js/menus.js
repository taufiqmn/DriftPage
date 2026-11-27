/* Driftpage — dropdown menus with submenus, and anchored popovers.

   Menu item shapes:
     { label, icon, key, onClick, checked, disabled, submenu:[…] }
     '-'  or  { sep:true }                     a divider
     { heading:'Text' }                        a small section label
*/

import { el } from './util.js';

const stack = [];     // open menu elements, innermost last
let popovers = [];

function closeFrom(depth) {
  while (stack.length > depth) {
    const m = stack.pop();
    m.remove();
  }
  if (!stack.length) {
    document.removeEventListener('pointerdown', onDoc, true);
    document.removeEventListener('keydown', onKey, true);
    document.querySelectorAll('.menu-btn.on').forEach(b => b.classList.remove('on'));
  }
}
export function closeMenus() { closeFrom(0); }
function onDoc(e) {
  if (stack.some(m => m.contains(e.target))) return;
  if (e.target.closest?.('.menu-btn')) return;
  closeMenus();
}
function onKey(e) {
  if (e.key === 'Escape') { e.stopPropagation(); closeFrom(stack.length - 1); }
}

function place(node, { x, y, anchor, align = 'start', side = 'bottom' }) {
  node.style.visibility = 'hidden';
  document.body.append(node);
  const r = node.getBoundingClientRect();
  let px = x ?? 8, py = y ?? 8;
  if (anchor) {
    const a = anchor.getBoundingClientRect();
    if (side === 'right') { px = a.right + 2; py = a.top - 4; }
    else if (side === 'left') { px = a.left - r.width - 2; py = a.top - 4; }
    else { px = align === 'end' ? a.right - r.width : a.left; py = a.bottom + 4; }
    if (side === 'bottom' && py + r.height > innerHeight - 8) py = Math.max(8, a.top - r.height - 4);
    if (side === 'right' && px + r.width > innerWidth - 8) px = Math.max(8, a.left - r.width - 2);
  }
  px = Math.min(Math.max(6, px), Math.max(6, innerWidth - r.width - 6));
  py = Math.min(Math.max(6, py), Math.max(6, innerHeight - r.height - 6));
  node.style.left = px + 'px';
  node.style.top = py + 'px';
  node.style.visibility = '';
  return node;
}

export function menu(items, opts = {}) {
  const depth = opts._depth || 0;
  closeFrom(depth);
  const m = el('div', { class: 'menu', role: 'menu' });
  let openTimer = null;

  for (const it of items) {
    if (!it) continue;
    if (it === '-' || it.sep) { m.append(el('div', { class: 'sep' })); continue; }
    if (it.heading) { m.append(el('div', { class: 'menu-heading', text: it.heading })); continue; }
    if (it.custom) { m.append(it.custom); continue; }

    const b = el('button', {
      role: 'menuitem', class: (it.checked ? 'checked ' : '') + (it.submenu ? 'has-sub' : ''),
      disabled: it.disabled || false,
      onclick: (e) => {
        e.stopPropagation();
        if (it.submenu) { openSub(b, it); return; }
        if (it.keepOpen) { it.onClick?.(); return; }
        closeMenus(); it.onClick?.();
      },
      onpointerenter: () => {
        clearTimeout(openTimer);
        if (it.submenu) openTimer = setTimeout(() => openSub(b, it), 90);
        else closeFrom(depth + 1);
      },
    },
      el('span', { class: 'mi-check', text: it.checked ? '✓' : (it.icon || '') }),
      el('span', { class: 'mi-label', text: it.label }),
      it.submenu ? el('span', { class: 'mi-key', text: '›' }) : (it.key ? el('span', { class: 'mi-key', text: it.key }) : null),
    );
    m.append(b);
  }

  function openSub(btn, it) {
    closeFrom(depth + 1);
    const sub = menu(typeof it.submenu === 'function' ? it.submenu() : it.submenu, { anchor: btn, side: 'right', _depth: depth + 1 });
    return sub;
  }

  place(m, opts);
  stack.push(m);
  if (stack.length === 1) {
    setTimeout(() => {
      document.addEventListener('pointerdown', onDoc, true);
      document.addEventListener('keydown', onKey, true);
    }, 0);
  }
  return m;
}

/* ------------------------------- popovers ---------------------------------- */
/** A free-form panel anchored to an element (brush options, colour picker…). */
export function popover(anchor, content, { align = 'start', side = 'bottom', className = '', onClose, modalish = true } = {}) {
  closePopovers();
  const p = el('div', { class: 'popover ' + className });
  if (typeof content === 'function') content = content();
  if (typeof content === 'string') p.innerHTML = content; else p.append(content);
  place(p, { anchor, align, side });

  const close = () => {
    p.remove();
    popovers = popovers.filter(x => x.node !== p);
    document.removeEventListener('pointerdown', doc, true);
    document.removeEventListener('keydown', key, true);
    onClose?.();
  };
  const doc = (e) => {
    if (p.contains(e.target) || anchor?.contains?.(e.target)) return;
    if (e.target.closest?.('.popover,.menu')) return;
    if (modalish) close();
  };
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  setTimeout(() => {
    document.addEventListener('pointerdown', doc, true);
    document.addEventListener('keydown', key, true);
  }, 0);
  popovers.push({ node: p, close });
  p.close = close;
  return p;
}
export function closePopovers() { for (const { close } of [...popovers]) close(); }

/** Wire a button so it toggles a dropdown instead of stacking them up. */
export function attachMenu(btn, buildItems, opts = {}) {
  btn.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    const wasOpen = btn.classList.contains('on');
    closeMenus();
    if (wasOpen) return;
    btn.classList.add('on');
    menu(typeof buildItems === 'function' ? buildItems() : buildItems, { anchor: btn, ...opts });
  });
  btn.addEventListener('pointerenter', () => {
    // once one menu in the bar is open, hovering the others switches to them
    if (document.querySelector('.menu-btn.on') && !btn.classList.contains('on')) btn.click();
  });
  return btn;
}
