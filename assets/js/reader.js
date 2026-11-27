/* Driftpage — universal document reader (PDF, Word, PowerPoint, Excel, text, Markdown, images) */
import { el, $, $$, ext, clamp, readAsArrayBuffer, readAsText, readAsDataURL, debounce } from './util.js';
import { settings } from './settings.js';
import { toast, dialog } from './ui.js';
import { ensure, openIntoDocument, SUPPORTED_IMPORT, importEpub } from './files.js';
import { sanitize } from './editor.js';

export async function openReader(file) {
  const view = el('div', { class: 'reader-view', tabindex: '0' });
  const pageInfo = el('span', { class: 'hint', text: '' });
  const zoomLabel = el('span', { class: 'hint', text: '100%' });
  let zoom = 1, rotation = 0, invert = settings.get('theme') === 'dark', kind = ext(file.name);
  let pdf = null, renderAll = null;

  const bar = el('div', { class: 'reader-bar' },
    el('b', { text: file.name, style: { maxWidth: '38ch', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }),
    el('span', { class: 'spacer', style: { flex: '1' } }),
    el('button', { class: 'btn icon', title: 'Zoom out', onclick: () => setZoom(zoom - 0.15) }, '－'),
    zoomLabel,
    el('button', { class: 'btn icon', title: 'Zoom in', onclick: () => setZoom(zoom + 0.15) }, '＋'),
    el('button', { class: 'btn', title: 'Fit width', onclick: () => fitWidth() }, 'Fit'),
    el('button', { class: 'btn icon', title: 'Rotate 90°', onclick: () => { rotation = (rotation + 90) % 360; renderAll?.(); } }, '⟳'),
    el('button', { class: 'btn icon', title: 'Invert colours (easy on the eyes)', onclick: (e) => { invert = !invert; view.classList.toggle('invert', invert); e.currentTarget.classList.toggle('on', invert); } }, '◐'),
    el('button', { class: 'btn', title: 'Open in the editor so you can write and draw on it', onclick: async () => { d.close(); await openIntoDocument(file, { mode: 'image' }); } }, '✎ Annotate'),
    pageInfo,
  );
  if (invert) view.classList.add('invert');

  const shell = el('div', { class: 'reader-shell', style: { height: '100%' } }, bar, view);
  const d = dialog({ title: 'Reader', body: shell, wide: true });

  const setZoom = (z) => { zoom = clamp(z, 0.2, 5); zoomLabel.textContent = Math.round(zoom * 100) + '%'; renderAll?.(); };
  const fitWidth = () => {
    const first = view.firstElementChild;
    if (!first) return;
    const natural = pdf ? (pdf._baseWidth || 800) : (first.naturalWidth || first.scrollWidth || 800);
    setZoom((view.clientWidth - 40) / natural);
  };

  try {
    if (kind === 'pdf') {
      const pdfjs = await ensure.pdfjs();
      const data = new Uint8Array(await readAsArrayBuffer(file));
      pdf = await pdfjs.getDocument({ data }).promise;
      const first = await pdf.getPage(1);
      pdf._baseWidth = first.getViewport({ scale: 1 }).width;
      pageInfo.textContent = `${pdf.numPages} pages`;
      renderAll = debounce(async () => {
        view.textContent = '';
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const vp = page.getViewport({ scale: zoom * clamp(window.devicePixelRatio || 1, 1, 2), rotation });
          const canvas = el('canvas', { width: Math.round(vp.width), height: Math.round(vp.height) });
          canvas.style.width = Math.round(vp.width / clamp(window.devicePixelRatio || 1, 1, 2)) + 'px';
          view.append(canvas);
          await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
        }
      }, 60);
      await renderAll();
      setTimeout(fitWidth, 50);
    } else if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'].includes(kind)) {
      const src = await readAsDataURL(file);
      renderAll = () => {
        view.textContent = '';
        const img = el('img', { src, style: { transform: `rotate(${rotation}deg)`, width: (zoom * 100) + '%', maxWidth: 'none' } });
        view.append(img);
      };
      renderAll();
    } else if (kind === 'docx') {
      const mammoth = await ensure.mammoth();
      const res = await mammoth.convertToHtml({ arrayBuffer: await readAsArrayBuffer(file) });
      showSheet(sanitize(res.value));
    } else if (kind === 'pptx') {
      const JSZip = await ensure.jszip();
      const zip = await JSZip.loadAsync(await readAsArrayBuffer(file));
      const names = Object.keys(zip.files).filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n))
        .sort((a, b) => (+a.match(/(\d+)/)[1]) - (+b.match(/(\d+)/)[1]));
      let html = '';
      for (let i = 0; i < names.length; i++) {
        const xml = await zip.file(names[i]).async('string');
        const texts = Array.from(xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)).map(m => m[1]).filter(t => t.trim());
        html += `<h2>Slide ${i + 1}</h2><ul>${texts.map(t => `<li>${t}</li>`).join('')}</ul>`;
      }
      showSheet(html || '<p>No slide text found.</p>');
      pageInfo.textContent = `${names.length} slides`;
    } else if (['xlsx', 'xls', 'csv'].includes(kind)) {
      const XLSX = await ensure.xlsx();
      const wb = XLSX.read(await readAsArrayBuffer(file), { type: 'array' });
      let html = '';
      for (const n of wb.SheetNames) html += `<h2>${n}</h2>` + XLSX.utils.sheet_to_html(wb.Sheets[n]);
      showSheet(html);
      pageInfo.textContent = `${wb.SheetNames.length} sheets`;
    } else if (kind === 'epub') {
      const res = await importEpub(file);
      showSheet(res.pages.map((p, i) => `<section>${p.html}</section>`).join('<hr>'));
      pageInfo.textContent = `${res.pages.length} chapters`;
    } else if (['md', 'markdown'].includes(kind)) {
      const marked = await ensure.marked();
      showSheet(sanitize((marked.parse || marked)(await readAsText(file))));
    } else if (['html', 'htm'].includes(kind)) {
      const t = await readAsText(file);
      const m = t.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
      showSheet(sanitize(m ? m[1] : t));
    } else if (['txt', 'json', 'csv', 'log'].includes(kind)) {
      const t = await readAsText(file);
      showSheet(`<pre style="white-space:pre-wrap">${t.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</pre>`);
    } else {
      showSheet(`<p>No reader for <b>.${kind}</b> yet. Supported: ${SUPPORTED_IMPORT.join(', ')}</p>`);
    }
  } catch (e) {
    console.error(e);
    showSheet(`<p style="color:var(--danger)">Could not open this file: ${e.message}</p>`);
  }

  function showSheet(html) {
    renderAll = () => {
      view.textContent = '';
      const sheet = el('div', { class: 'sheet', html });
      sheet.style.fontSize = (16 * zoom) + 'px';
      view.append(sheet);
    };
    renderAll();
  }

  view.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom(zoom + (e.deltaY > 0 ? -0.1 : 0.1));
  }, { passive: false });
  view.focus();
  return d;
}

export function readerPicker() {
  const input = el('input', { type: 'file', accept: SUPPORTED_IMPORT.map(e => '.' + e).join(','), style: { display: 'none' } });
  input.addEventListener('change', () => { if (input.files[0]) openReader(input.files[0]); });
  document.body.append(input);
  input.click();
  setTimeout(() => input.remove(), 30000);
}
