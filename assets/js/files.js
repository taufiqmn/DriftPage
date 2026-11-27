/* Driftpage — universal import, export and file conversion */
import { el, $, $$, uid, ext, download, readAsArrayBuffer, readAsText, readAsDataURL, formatBytes, loadScript, loadModule, clamp } from './util.js';
import { settings, pageGeometry, PAGE_SIZES } from './settings.js';
import { store, emptyPage } from './store.js';
import { editor, sanitize } from './editor.js';
import { paintStroke } from './brushes.js';
import { resolveInk, forcePaper } from './inkcolor.js';
import { toast, dialog, confirmDialog } from './ui.js';

/* Absolute vendor URL: a relative dynamic import() would resolve against
   assets/js/ instead of the page, which breaks the pdf.js module load. */
const V = new URL('./vendor/', document.baseURI).href;
const ensure = {
  jszip: () => loadScript(V + 'jszip.min.js').then(() => window.JSZip),
  mammoth: () => loadScript(V + 'mammoth.min.js').then(() => window.mammoth),
  xlsx: () => loadScript(V + 'xlsx.min.js').then(() => window.XLSX),
  marked: () => loadScript(V + 'marked.min.js').then(() => window.marked),
  jspdf: () => loadScript(V + 'jspdf.umd.min.js').then(() => window.jspdf),
  html2canvas: () => loadScript(V + 'html2canvas.min.js').then(() => window.html2canvas),
  docx: () => loadScript(V + 'docx.umd.js').then(() => window.docx),
  pdfjs: async () => {
    const mod = await loadModule(V + 'pdf.min.mjs');
    mod.GlobalWorkerOptions.workerSrc = V + 'pdf.worker.min.mjs';
    return mod;
  },
};

export const SUPPORTED_IMPORT = ['docx', 'pdf', 'pptx', 'xlsx', 'xls', 'csv', 'txt', 'md', 'markdown', 'html', 'htm', 'rtf', 'json', 'epub', 'inkw', 'dpage', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'];
export const EXPORT_TARGETS = [
  ['pdf', 'PDF (.pdf)'],
  ['docx', 'Word (.docx)'],
  ['html', 'Web page (.html)'],
  ['md', 'Markdown (.md)'],
  ['txt', 'Plain text (.txt)'],
  ['xlsx', 'Spreadsheet (.xlsx)'],
  ['png', 'Images (.png per page)'],
  ['dpage', 'Driftpage project (.dpage)'],
];

/* ============================================================
   IMPORT  — every importer returns { pages, layout?, name }
   ============================================================ */
export async function parseFile(file, opts = {}) {
  const e = ext(file.name);
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'].includes(e)) return importImage(file);
  switch (e) {
    case 'docx': return importDocx(file);
    case 'pdf': return importPdf(file, opts);
    case 'pptx': return importPptx(file);
    case 'xlsx': case 'xls': case 'csv': return importSheet(file);
    case 'md': case 'markdown': return importMarkdown(file);
    case 'html': case 'htm': return importHtml(file);
    case 'txt': case 'json': return importText(file);
    case 'rtf': return importRtf(file);
    case 'epub': return importEpub(file);
    case 'inkw': case 'dpage': return importProject(file);
    default: throw new Error(`Unsupported file type: .${e}`);
  }
}

const htmlToPages = (html) => [{ ...emptyPage(), html: sanitize(html) || '<p><br></p>' }];

async function importDocx(file) {
  const mammoth = await ensure.mammoth();
  const buf = await readAsArrayBuffer(file);
  const res = await mammoth.convertToHtml({ arrayBuffer: buf }, {
    styleMap: ['p[style-name=\'Title\'] => h1:fresh', 'p[style-name=\'Subtitle\'] => h2:fresh'],
  });
  const warnings = (res.messages || []).filter(m => m.type === 'warning').length;
  if (warnings) console.info(`docx import: ${warnings} style warning(s)`);
  return { pages: htmlToPages(res.value), name: file.name.replace(/\.docx$/i, '') };
}

async function importMarkdown(file) {
  const marked = await ensure.marked();
  const txt = await readAsText(file);
  const html = (marked.parse || marked)(txt);
  return { pages: htmlToPages(html), name: file.name.replace(/\.(md|markdown)$/i, '') };
}
async function importHtml(file) {
  const txt = await readAsText(file);
  const m = txt.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  return { pages: htmlToPages(m ? m[1] : txt), name: file.name.replace(/\.html?$/i, '') };
}
async function importText(file) {
  const txt = await readAsText(file);
  const html = txt.split(/\r?\n\r?\n/).map(p => `<p>${escapeText(p).replace(/\r?\n/g, '<br>')}</p>`).join('');
  return { pages: htmlToPages(html), name: file.name.replace(/\.[^.]+$/, '') };
}
async function importRtf(file) {
  // minimal RTF: strip control words, keep paragraph breaks (full RTF needs a real parser)
  const raw = await readAsText(file);
  const text = raw
    .replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\par[d]?/g, '\n')
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/[{}]/g, '')
    .trim();
  const html = text.split(/\n+/).map(p => `<p>${escapeText(p)}</p>`).join('');
  return { pages: htmlToPages(html), name: file.name.replace(/\.rtf$/i, ''), note: 'RTF import keeps text only' };
}
async function importImage(file) {
  const src = await readAsDataURL(file);
  const page = { ...emptyPage(), html: `<p><img src="${src}" style="width:100%"></p>` };
  return { pages: [page], name: file.name.replace(/\.[^.]+$/, '') };
}
async function importSheet(file) {
  const XLSX = await ensure.xlsx();
  const buf = await readAsArrayBuffer(file);
  const wb = XLSX.read(buf, { type: 'array' });
  let html = '';
  for (const name of wb.SheetNames) {
    html += `<h2>${escapeText(name)}</h2>` + XLSX.utils.sheet_to_html(wb.Sheets[name], { id: 'sh_' + uid() });
  }
  return { pages: htmlToPages(html), name: file.name.replace(/\.[^.]+$/, '') };
}

export async function importPdf(file, { mode } = {}) {
  const pdfjs = await ensure.pdfjs();
  const data = new Uint8Array(await readAsArrayBuffer(file));
  const pdf = await pdfjs.getDocument({ data }).promise;
  mode = mode || settings.get('pdfImportMode');
  if (mode === 'ask') mode = await askPdfMode();
  const pages = [];
  let layout = null;

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    if (i === 1) layout = { pageSize: 'Custom', w: Math.round(vp.width), h: Math.round(vp.height), margin: 0, paper: 'blank' };
    if (mode === 'image') {
      const scale = clamp(1400 / vp.width, 1, 2.2);
      const v2 = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(v2.width); canvas.height = Math.round(v2.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: v2 }).promise;
      pages.push({ ...emptyPage(true), html: '<p><br></p>', bg: canvas.toDataURL('image/jpeg', 0.86) });
    } else {
      const tc = await page.getTextContent();
      pages.push({ ...emptyPage(true), html: textItemsToHtml(tc.items) });
    }
  }
  return {
    pages: pages.length ? pages : [emptyPage()],
    layout: mode === 'image' ? layout : null,
    name: file.name.replace(/\.pdf$/i, ''),
    note: mode === 'image' ? 'Pages kept as images — write and draw on top' : 'Text extracted; original layout is not preserved',
  };
}

function textItemsToHtml(items) {
  // group text items into lines by their y position, then into paragraphs by line gaps
  const lines = [];
  let cur = null;
  for (const it of items) {
    if (!it.str) continue;
    const y = Math.round(it.transform[5]);
    if (!cur || Math.abs(cur.y - y) > 3) { cur = { y, parts: [] }; lines.push(cur); }
    cur.parts.push(it.str);
  }
  const out = [];
  let para = [];
  let prevY = null;
  for (const l of lines) {
    const text = l.parts.join('').replace(/\s+/g, ' ').trim();
    const gap = prevY === null ? 0 : Math.abs(prevY - l.y);
    if (!text) { if (para.length) { out.push(para.join(' ')); para = []; } prevY = l.y; continue; }
    if (gap > 22 && para.length) { out.push(para.join(' ')); para = []; }
    para.push(text);
    prevY = l.y;
  }
  if (para.length) out.push(para.join(' '));
  return out.map(p => `<p>${escapeText(p)}</p>`).join('') || '<p><br></p>';
}

function askPdfMode() {
  return new Promise(res => {
    let done = false;
    dialog({
      title: 'How should this PDF come in?',
      body: el('div', { class: 'grid2' },
        el('div', { class: 'card' }, el('b', {}, 'Keep layout (image)'), el('div', { class: 'hint', text: 'Each page becomes a picture you can annotate with the pen. Perfect fidelity, text is not editable.' })),
        el('div', { class: 'card' }, el('b', {}, 'Editable text'), el('div', { class: 'hint', text: 'Text is extracted into editable paragraphs. Fonts, columns and exact positions are lost.' })),
      ),
      actions: [
        { label: 'Keep layout (image)', onClick: () => { done = true; res('image'); } },
        { label: 'Editable text', kind: 'primary', onClick: () => { done = true; res('text'); } },
      ],
      onClose: () => { if (!done) res('image'); },
    });
  });
}

export async function importPptx(file) {
  const JSZip = await ensure.jszip();
  const zip = await JSZip.loadAsync(await readAsArrayBuffer(file));
  const slideNames = Object.keys(zip.files)
    .filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => (+a.match(/(\d+)/)[1]) - (+b.match(/(\d+)/)[1]));
  const pages = [];
  for (const n of slideNames) {
    const xml = await zip.file(n).async('string');
    const texts = Array.from(xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)).map(m => decodeXml(m[1])).filter(t => t.trim());
    const title = texts.shift() || 'Slide';
    const body = texts.length ? '<ul>' + texts.map(t => `<li>${escapeText(t)}</li>`).join('') + '</ul>' : '';
    pages.push({ ...emptyPage(true), html: `<h1>${escapeText(title)}</h1>${body}` });
  }
  return {
    pages: pages.length ? pages : [emptyPage()],
    layout: { pageSize: 'Screen', orientation: 'portrait', margin: 56, paper: 'blank' },
    name: file.name.replace(/\.pptx$/i, ''),
    note: 'Slide text imported; shapes, images and animations are not',
  };
}

export async function importEpub(file) {
  const JSZip = await ensure.jszip();
  const zip = await JSZip.loadAsync(await readAsArrayBuffer(file));
  const container = await zip.file('META-INF/container.xml')?.async('string');
  if (!container) throw new Error('Not a valid EPUB (no container.xml)');
  const opfPath = container.match(/full-path="([^"]+)"/)?.[1];
  if (!opfPath) throw new Error('Not a valid EPUB (no package file)');
  const baseDir = opfPath.includes('/') ? opfPath.replace(/\/[^/]+$/, '/') : '';
  const opf = await zip.file(opfPath).async('string');
  const manifest = {};
  for (const m of opf.matchAll(/<item\b[^>]*\/?>/g)) {
    const id = m[0].match(/id="([^"]+)"/)?.[1];
    const href = m[0].match(/href="([^"]+)"/)?.[1];
    const type = m[0].match(/media-type="([^"]+)"/)?.[1] || '';
    if (id && href) manifest[id] = { href: baseDir + href.replace(/^\.\//, ''), type };
  }
  const spine = Array.from(opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/g)).map(m => manifest[m[1]]).filter(Boolean);
  const title = decodeXml(opf.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/)?.[1] || file.name.replace(/\.epub$/i, ''));

  // images referenced by the chapters, inlined so the document stays self-contained
  const imageCache = new Map();
  const inlineImages = async (html, chapterDir) => {
    const srcs = Array.from(html.matchAll(/(?:src|xlink:href)="([^"]+)"/g)).map(m => m[1]);
    for (const src of srcs) {
      if (/^(data:|https?:)/i.test(src)) continue;
      const resolved = normalisePath(chapterDir + src);
      if (!imageCache.has(resolved)) {
        const f = zip.file(resolved);
        if (!f) { imageCache.set(resolved, null); continue; }
        const b64 = await f.async('base64');
        const mime = resolved.match(/\.png$/i) ? 'image/png' : resolved.match(/\.svg$/i) ? 'image/svg+xml' : resolved.match(/\.gif$/i) ? 'image/gif' : 'image/jpeg';
        imageCache.set(resolved, `data:${mime};base64,${b64}`);
      }
      const data = imageCache.get(resolved);
      if (data) html = html.split(`"${src}"`).join(`"${data}"`);
    }
    return html;
  };

  const pages = [];
  for (const item of spine) {
    if (item.type && !/x?html/.test(item.type)) continue;
    const f = zip.file(item.href);
    if (!f) continue;
    let xhtml = await f.async('string');
    const body = xhtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] || xhtml;
    const chapterDir = item.href.includes('/') ? item.href.replace(/[^/]+$/, '') : '';
    const withImages = await inlineImages(body, chapterDir);
    pages.push({ ...emptyPage(true), html: sanitize(withImages) || '<p><br></p>' });
  }
  return {
    pages: pages.length ? pages : [emptyPage()],
    name: title,
    note: `EPUB imported as ${pages.length} chapter page(s); it will reflow into paper pages`,
  };
}
function normalisePath(p) {
  const out = [];
  for (const part of p.split('/')) {
    if (part === '.' || part === '') continue;
    if (part === '..') out.pop(); else out.push(part);
  }
  return out.join('/');
}

async function importProject(file) {
  const JSZip = await ensure.jszip();
  try {
    const zip = await JSZip.loadAsync(await readAsArrayBuffer(file));
    const f = zip.file('document.json');
    if (!f) throw new Error('not a zip project');
    const doc = JSON.parse(await f.async('string'));
    return { doc, name: doc.name };
  } catch {
    const doc = JSON.parse(await readAsText(file));
    return { doc, name: doc.name || 'Imported project' };
  }
}

/* load a parsed result into the live document */
export async function openIntoDocument(file, opts = {}) {
  const res = await parseFile(file, opts);
  if (res.doc) { store.setDoc(res.doc, 'import'); editor.render(); toast('Project opened', 'ok'); return res; }
  const append = opts.append && store.doc.pages.some(p => p.html.replace(/<[^>]+>/g, '').trim() || p.ink?.length);
  store.snapshot('import');
  if (append) store.doc.pages.push(...res.pages);
  else {
    store.doc.pages = res.pages;
    store.doc.name = res.name || store.doc.name;
    if (res.layout) store.doc.layout = { ...store.doc.layout, ...res.layout };
  }
  editor.render();
  editor.reflow();
  store.touch();
  toast(res.note ? `Imported — ${res.note}` : `Imported ${file.name}`, 'ok', 4200);
  return res;
}

/* ============================================================
   OFFSCREEN RENDER — used by PDF / PNG / DOCX export
   ============================================================ */
export function buildOffscreen(doc = store.doc, { scale = 2 } = {}) {
  const layout = doc.layout || {};
  const g = layout.pageSize === 'Custom' && layout.w
    ? { w: layout.w, h: layout.h, margin: layout.margin ?? 0, paper: layout.paper || 'blank' }
    : pageGeometry(layout);
  const host = el('div', {
    style: {
      position: 'fixed', left: '-100000px', top: '0', background: '#ffffff', zIndex: '-1',
      width: g.w + 'px',
    },
  });
  const style = doc.style || {};
  const pageEls = doc.pages.map((p, i) => {
    const wrap = el('div', {
      class: 'page-wrap',
      style: {
        width: g.w + 'px', height: g.h + 'px', position: 'relative', background: '#ffffff',
        color: '#111', overflow: 'hidden', boxShadow: 'none', border: 'none',
      },
    });
    if (p.bg) wrap.append(el('img', { src: p.bg, style: { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'contain' } }));
    const text = el('div', {
      class: 'page-text',
      style: {
        position: 'absolute', inset: '0', padding: `${g.margin * 0.72}px ${g.margin}px`,
        fontFamily: style.fontFamily || settings.get('fontFamily'),
        fontSize: (style.fontSize || settings.get('fontSize')) + 'px',
        lineHeight: style.lineHeight || settings.get('lineHeight'),
        color: '#111', overflow: 'hidden', whiteSpace: 'pre-wrap', wordWrap: 'break-word',
      },
      html: p.html || '',
    });
    wrap.append(text);
    if (p.ink?.length) {
      const c = el('canvas', { width: g.w * scale, height: g.h * scale, style: { position: 'absolute', inset: '0', width: g.w + 'px', height: g.h + 'px' } });
      const ctx = c.getContext('2d');
      ctx.scale(scale, scale);
      // exports go onto white paper, so resolve ink as light-mode ink
      forcePaper('light', () => { for (const st of p.ink) paintStroke(ctx, st); });
      wrap.append(c);
    }
    host.append(wrap);
    return wrap;
  });
  document.body.append(host);
  return { host, pageEls, geom: g, dispose: () => host.remove() };
}

/* ============================================================
   EXPORT
   ============================================================ */
export async function exportAs(target, doc = store.doc, { filename } = {}) {
  store.sync();
  const base = (filename || doc.name || 'document').replace(/[\\/:*?"<>|]+/g, '_');
  switch (target) {
    case 'pdf': return exportPdf(doc, base);
    case 'docx': return exportDocx(doc, base);
    case 'html': return exportHtml(doc, base);
    case 'md': return exportMarkdown(doc, base);
    case 'txt': return exportTxt(doc, base);
    case 'xlsx': return exportXlsx(doc, base);
    case 'png': return exportPng(doc, base);
    case 'dpage': return exportProject(doc, base);
    case 'print': window.print(); return null;
    default: throw new Error('Unknown export target: ' + target);
  }
}

export async function exportPdf(doc, base) {
  const [{ jsPDF }, html2canvas] = await Promise.all([ensure.jspdf(), ensure.html2canvas()]);
  const off = buildOffscreen(doc, { scale: 2 });
  try {
    const { w, h } = off.geom;
    const pdf = new jsPDF({ orientation: w > h ? 'landscape' : 'portrait', unit: 'px', format: [w, h], compress: true });
    for (let i = 0; i < off.pageEls.length; i++) {
      const canvas = await html2canvas(off.pageEls[i], { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false });
      const img = canvas.toDataURL('image/jpeg', 0.92);
      if (i) pdf.addPage([w, h], w > h ? 'landscape' : 'portrait');
      pdf.addImage(img, 'JPEG', 0, 0, w, h);
    }
    const blob = pdf.output('blob');
    download(blob, base + '.pdf');
    return blob;
  } finally { off.dispose(); }
}

export async function exportPng(doc, base) {
  const html2canvas = await ensure.html2canvas();
  const off = buildOffscreen(doc, { scale: 2 });
  try {
    const blobs = [];
    for (const pageEl of off.pageEls) {
      const canvas = await html2canvas(pageEl, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false });
      blobs.push(await new Promise(r => canvas.toBlob(r, 'image/png')));
    }
    if (blobs.length === 1) { download(blobs[0], base + '.png'); return blobs[0]; }
    const JSZip = await ensure.jszip();
    const zip = new JSZip();
    blobs.forEach((b, i) => zip.file(`${base}-page-${String(i + 1).padStart(2, '0')}.png`, b));
    const out = await zip.generateAsync({ type: 'blob' });
    download(out, base + '-pages.zip');
    return out;
  } finally { off.dispose(); }
}

export async function exportDocx(doc, base) {
  const d = await ensure.docx();
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, ImageRun, Table, TableRow, TableCell, WidthType, AlignmentType } = d;
  const children = [];
  for (let pi = 0; pi < doc.pages.length; pi++) {
    const page = doc.pages[pi];
    const tpl = document.createElement('div');
    tpl.innerHTML = page.html || '';
    for (const node of Array.from(tpl.children)) children.push(...nodeToDocx(node, d));
    if (page.ink?.length || page.bg) {
      const img = await inkPageToPngBytes(page, doc);
      if (img) children.push(new Paragraph({ children: [new ImageRun({ data: img.bytes, transformation: { width: img.w, height: img.h } })] }));
    }
    if (pi < doc.pages.length - 1) children.push(new Paragraph({ children: [], pageBreakBefore: true }));
  }
  const docx = new Document({ sections: [{ properties: {}, children: children.length ? children : [new Paragraph('')] }] });
  const blob = await Packer.toBlob(docx);
  download(blob, base + '.docx');
  return blob;
}

function nodeToDocx(node, d) {
  const { Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType } = d;
  const tag = node.tagName?.toLowerCase();
  const runs = (n) => Array.from(n.childNodes).flatMap(ch => {
    if (ch.nodeType === 3) return [new TextRun({ text: ch.textContent })];
    if (ch.nodeType !== 1) return [];
    const t = ch.tagName.toLowerCase();
    const style = ch.getAttribute?.('style') || '';
    const bold = t === 'b' || t === 'strong' || /font-weight:\s*(bold|[6-9]00)/.test(style);
    const italics = t === 'i' || t === 'em' || /font-style:\s*italic/.test(style);
    const underline = t === 'u' || /text-decoration:[^;]*underline/.test(style) ? {} : undefined;
    const strike = t === 's' || t === 'strike' || /line-through/.test(style);
    const colorM = style.match(/(?:^|[^-])color:\s*([^;]+)/);
    const color = colorM ? cssColorToHex(colorM[1]) : undefined;
    const text = ch.textContent || '';
    if (!text.trim() && t !== 'br') return [];
    if (t === 'br') return [new TextRun({ break: 1 })];
    return [new TextRun({ text, bold, italics, underline, strike, color })];
  });
  switch (tag) {
    case 'h1': return [new Paragraph({ children: runs(node), heading: HeadingLevel.HEADING_1 })];
    case 'h2': return [new Paragraph({ children: runs(node), heading: HeadingLevel.HEADING_2 })];
    case 'h3': return [new Paragraph({ children: runs(node), heading: HeadingLevel.HEADING_3 })];
    case 'h4': case 'h5': case 'h6': return [new Paragraph({ children: runs(node), heading: HeadingLevel.HEADING_4 })];
    case 'blockquote': return [new Paragraph({ children: runs(node), indent: { left: 480 }, style: 'IntenseQuote' })];
    case 'pre': return [new Paragraph({ children: [new TextRun({ text: node.textContent, font: 'Consolas' })] })];
    case 'ul': case 'ol': return Array.from(node.children).map(li => new Paragraph({
      children: runs(li),
      bullet: tag === 'ul' ? { level: 0 } : undefined,
      numbering: tag === 'ol' ? { reference: 'iw-num', level: 0 } : undefined,
    }));
    case 'hr': return [new Paragraph({ text: '', border: { bottom: { color: 'auto', space: 1, style: 'single', size: 6 } } })];
    case 'table': {
      const rows = Array.from(node.querySelectorAll('tr')).map(tr => new TableRow({
        children: Array.from(tr.children).map(td => new TableCell({ children: [new Paragraph({ children: runs(td) })] })),
      }));
      return rows.length ? [new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } })] : [];
    }
    default: {
      const text = node.textContent || '';
      if (!text.trim() && !node.querySelector?.('img')) return [new Paragraph('')];
      return [new Paragraph({ children: runs(node) })];
    }
  }
}

async function inkPageToPngBytes(page, doc) {
  const layout = doc.layout || {};
  const g = layout.pageSize === 'Custom' && layout.w ? { w: layout.w, h: layout.h } : pageGeometry(layout);
  const c = document.createElement('canvas');
  c.width = g.w; c.height = g.h;
  const ctx = c.getContext('2d');
  if (page.bg) {
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = page.bg; });
      ctx.drawImage(img, 0, 0, g.w, g.h);
    } catch { /* ignore */ }
  }
  forcePaper('light', () => { for (const st of page.ink || []) paintStroke(ctx, st); });
  const url = c.toDataURL('image/png');
  const bytes = Uint8Array.from(atob(url.split(',')[1]), ch => ch.charCodeAt(0));
  const maxW = 600;
  const scale = Math.min(1, maxW / g.w);
  return { bytes, w: Math.round(g.w * scale), h: Math.round(g.h * scale) };
}

export async function exportXlsx(doc, base) {
  const XLSX = await ensure.xlsx();
  const wb = XLSX.utils.book_new();
  let sheetCount = 0;
  const holder = document.createElement('div');
  doc.pages.forEach((p, pi) => {
    holder.innerHTML = p.html || '';
    const tables = Array.from(holder.querySelectorAll('table'));
    tables.forEach((t, ti) => {
      const ws = XLSX.utils.table_to_sheet(t);
      XLSX.utils.book_append_sheet(wb, ws, `P${pi + 1}_Table${ti + 1}`.slice(0, 31));
      sheetCount++;
    });
  });
  if (!sheetCount) {
    // no tables: one row per block so the text is still usable in a spreadsheet
    const rows = [];
    doc.pages.forEach((p, pi) => {
      holder.innerHTML = p.html || '';
      Array.from(holder.children).forEach(ch => {
        const text = (ch.innerText || '').trim();
        if (text) rows.push({ Page: pi + 1, Style: ch.tagName.toLowerCase(), Text: text });
      });
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{ Page: 1, Style: 'p', Text: '' }]), 'Document');
  }
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  download(blob, base + '.xlsx');
  return blob;
}

export function exportHtml(doc, base) {
  const layout = doc.layout || {};
  const g = layout.pageSize === 'Custom' && layout.w ? { w: layout.w, h: layout.h, margin: layout.margin ?? 0 } : pageGeometry(layout);
  const style = doc.style || {};
  const pages = doc.pages.map((p, i) => {
    const inkImg = p.ink?.length ? inkToSvg(p.ink, g) : '';
    const bg = p.bg ? `<img class="bg" src="${p.bg}" alt="">` : '';
    return `<section class="pg">${bg}<div class="tx">${p.html || ''}</div>${inkImg}</section>`;
  }).join('\n');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeText(doc.name || 'Document')}</title>
<style>
  :root{color-scheme:light dark}
  body{margin:0;background:#edeff3;font-family:${style.fontFamily || 'system-ui, sans-serif'}}
  @media (prefers-color-scheme:dark){body{background:#15171c}}
  .pg{position:relative;width:${g.w}px;height:${g.h}px;margin:24px auto;background:#fff;color:#111;box-shadow:0 8px 24px rgba(0,0,0,.18);overflow:hidden}
  .pg .bg{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
  .pg .tx{position:absolute;inset:0;padding:${g.margin * 0.72}px ${g.margin}px;font-size:${style.fontSize || 16}px;line-height:${style.lineHeight || 1.6};white-space:pre-wrap;word-wrap:break-word}
  .pg svg{position:absolute;inset:0}
  .pg img{max-width:100%}
  table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:5px 8px}
  @media print{body{background:#fff}.pg{margin:0;box-shadow:none;page-break-after:always}}
</style></head><body>
${pages}
</body></html>`;
  const blob = new Blob([html], { type: 'text/html' });
  download(blob, base + '.html');
  return blob;
}

export function inkToSvg(strokes, g) {
  return forcePaper('light', () => inkToSvgInner(strokes, g));
}
function inkToSvgInner(strokes, g) {
  const paths = (strokes || []).map(st => {
    const pts = st.points || st.pts || [];
    if (!pts.length) return '';
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const b = st.brush || {};
    const w = (b.size || st.size || 2).toFixed(1);
    const op = (b.opacity ?? st.opacity ?? 1).toFixed(2);
    const stroke = resolveInk(st.color, { mode: st.colorMode, onDark: st.onDark });
    const multiply = (b.blend === 'multiply' || b.engine === 'highlighter');
    const extra = multiply ? ' style="mix-blend-mode:multiply"' : '';
    if (st.fillShape) return `<path d="${d}Z" fill="${stroke}" opacity="${op}"/>`;
    return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}"${extra}/>`;
  }).join('');
  return `<svg width="${g.w}" height="${g.h}" viewBox="0 0 ${g.w} ${g.h}" xmlns="http://www.w3.org/2000/svg">${paths}</svg>`;
}

export function exportMarkdown(doc, base) {
  const md = doc.pages.map(p => htmlToMarkdown(p.html || '')).join('\n\n---\n\n');
  const blob = new Blob([md], { type: 'text/markdown' });
  download(blob, base + '.md');
  return blob;
}
export function exportTxt(doc, base) {
  const tmp = document.createElement('div');
  const txt = doc.pages.map(p => { tmp.innerHTML = p.html || ''; return tmp.innerText; }).join('\n\n');
  const blob = new Blob([txt], { type: 'text/plain' });
  download(blob, base + '.txt');
  return blob;
}
export async function exportProject(doc, base) {
  const JSZip = await ensure.jszip();
  const zip = new JSZip();
  zip.file('document.json', JSON.stringify(doc));
  zip.file('README.txt', 'Driftpage project file. Open it with File ▸ Open in Driftpage.');
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  download(blob, base + '.dpage');
  return blob;
}

function htmlToMarkdown(html) {
  const d = document.createElement('div');
  d.innerHTML = html;
  const walk = (node) => {
    if (node.nodeType === 3) return node.textContent;
    if (node.nodeType !== 1) return '';
    const t = node.tagName.toLowerCase();
    const inner = Array.from(node.childNodes).map(walk).join('');
    switch (t) {
      case 'h1': return `\n# ${inner}\n`;
      case 'h2': return `\n## ${inner}\n`;
      case 'h3': return `\n### ${inner}\n`;
      case 'h4': return `\n#### ${inner}\n`;
      case 'b': case 'strong': return `**${inner}**`;
      case 'i': case 'em': return `*${inner}*`;
      case 'code': return '`' + inner + '`';
      case 'pre': return `\n\`\`\`\n${node.textContent}\n\`\`\`\n`;
      case 'blockquote': return `\n> ${inner.trim()}\n`;
      case 'li': return `- ${inner}\n`;
      case 'ul': case 'ol': return `\n${inner}\n`;
      case 'br': return '  \n';
      case 'hr': return '\n---\n';
      case 'a': return `[${inner}](${node.getAttribute('href') || ''})`;
      case 'img': return `![](${node.getAttribute('src') || ''})`;
      case 'table': {
        const rows = Array.from(node.querySelectorAll('tr'));
        if (!rows.length) return '';
        const cells = r => Array.from(r.children).map(c => c.innerText.trim());
        const head = cells(rows[0]);
        let out = `\n| ${head.join(' | ')} |\n| ${head.map(() => '---').join(' | ')} |\n`;
        rows.slice(1).forEach(r => { out += `| ${cells(r).join(' | ')} |\n`; });
        return out + '\n';
      }
      case 'p': case 'div': return `\n${inner}\n`;
      default: return inner;
    }
  };
  return Array.from(d.childNodes).map(walk).join('').replace(/\n{3,}/g, '\n\n').trim();
}

/* ============================================================
   STANDALONE CONVERTER (batch, does not touch the open document)
   ============================================================ */
export async function convertFile(file, target, opts = {}) {
  const parsed = await parseFile(file, { mode: opts.pdfMode || 'image' });
  const doc = parsed.doc || {
    id: uid('doc'), name: parsed.name || file.name, createdAt: Date.now(), updatedAt: Date.now(),
    layout: { ...(store.doc.layout || {}), ...(parsed.layout || {}) },
    style: { ...store.doc.style },
    pages: parsed.pages,
  };
  const base = (parsed.name || file.name).replace(/\.[^.]+$/, '');
  return exportAs(target, doc, { filename: base });
}

export function converterDialog({ files: preset = [], target: presetTarget = null } = {}) {
  const list = el('div', { class: 'filelist' });
  const files = [];
  const targetSel = el('select', { class: 'sel' }, ...EXPORT_TARGETS.filter(([v]) => v !== 'dpage')
    .map(([v, t]) => el('option', { value: v, selected: v === presetTarget }, t)));
  const pdfModeSel = el('select', { class: 'sel' },
    el('option', { value: 'image' }, 'PDF input: keep layout (image)'),
    el('option', { value: 'text' }, 'PDF input: extract text'));
  const input = el('input', { type: 'file', multiple: true, accept: SUPPORTED_IMPORT.map(e => '.' + e).join(','), style: { display: 'none' } });
  const zone = el('div', { class: 'dropzone' }, 'Drop files here, or click to choose — DOCX, PDF, PPTX, XLSX, CSV, TXT, MD, HTML, RTF, EPUB, images');

  const rows = new Map();
  const addFiles = (fl) => {
    for (const f of fl) {
      if (!SUPPORTED_IMPORT.includes(ext(f.name))) { toast(`Skipped ${f.name} — unsupported`, 'err'); continue; }
      files.push(f);
      const st = el('span', { class: 'st', text: 'ready' });
      const row = el('div', { class: 'filerow' }, el('span', { text: '📄' }), el('span', { class: 'nm', text: f.name }), el('span', { class: 'st', text: formatBytes(f.size) }), st);
      rows.set(f, st);
      list.append(row);
    }
  };
  zone.addEventListener('click', () => input.click());
  input.addEventListener('change', () => addFiles(input.files));
  zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('hot'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('hot'));
  zone.addEventListener('drop', e => { e.preventDefault(); zone.classList.remove('hot'); addFiles(e.dataTransfer.files); });

  if (preset.length) setTimeout(() => addFiles(preset), 0);

  dialog({
    title: 'Convert files',
    body: el('div', { style: { display: 'grid', gap: '12px' } },
      zone, input,
      el('div', { class: 'grid2' },
        el('div', { class: 'field' }, el('label', {}, 'Convert to'), targetSel),
        el('div', { class: 'field' }, el('label', {}, 'PDF handling'), pdfModeSel)),
      list,
      el('div', { class: 'hint', text: 'Conversion runs entirely in your browser — no file ever leaves this device. Scanned PDFs have no text layer, so "extract text" returns nothing for them.' }),
    ),
    actions: [
      { label: 'Close' },
      {
        label: 'Convert', kind: 'primary', onClick: async (body, close) => {
          if (!files.length) { toast('Add at least one file', 'err'); return true; }
          const target = targetSel.value;
          for (const f of files) {
            const st = rows.get(f);
            try {
              st.textContent = 'converting…';
              await convertFile(f, target, { pdfMode: pdfModeSel.value });
              st.textContent = '✓ downloaded';
              st.style.color = 'var(--ok)';
            } catch (e) {
              console.error(e);
              st.textContent = '✗ ' + (e.message || 'failed');
              st.style.color = 'var(--danger)';
            }
          }
          return true; // keep the dialog open so the user can see the results
        },
      },
    ],
  });
}

/* ---------- tiny helpers ---------- */
function escapeText(s = '') { return String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }
function decodeXml(s = '') { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&apos;/g, "'"); }
function cssColorToHex(c) {
  c = c.trim();
  const m = c.match(/^#?([0-9a-f]{6})$/i);
  if (m) return m[1].toUpperCase();
  const rgb = c.match(/rgba?\(([^)]+)\)/);
  if (rgb) {
    const [r, g, b] = rgb[1].split(',').map(n => clamp(parseInt(n, 10) || 0, 0, 255));
    return [r, g, b].map(n => n.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  return undefined;
}
export { ensure };
