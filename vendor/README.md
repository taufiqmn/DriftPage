# Bundled third-party libraries

Vendored (not CDN) so the app works offline and nothing is requested from another
server at runtime. Each is loaded lazily — only when a feature needs it.

| File | Library | Version | Licence | Used for |
|---|---|---|---|---|
| pdf.min.mjs, pdf.worker.min.mjs | Mozilla pdf.js | 4.8.69 | Apache-2.0 | reading and importing PDF |
| mammoth.min.js | mammoth.js | 1.8.0 | BSD-2-Clause | DOCX → HTML import |
| docx.umd.js | docx | 9.0.3 | MIT | DOCX export |
| jspdf.umd.min.js | jsPDF | 2.5.2 | MIT | PDF export |
| html2canvas.min.js | html2canvas | 1.4.1 | MIT | rendering pages for PDF/PNG export |
| xlsx.min.js | SheetJS (xlsx), `core` build | 0.18.5 | Apache-2.0 | XLSX/CSV read and write (the `core` build omits the legacy codepage tables, so a very old `.xls` in a non-Latin encoding may not decode perfectly) |
| jszip.min.js | JSZip | 3.10.1 | MIT or GPL-3.0 | PPTX/EPUB/.inkw archives |
| marked.min.js | marked | 14.1.3 | MIT | Markdown rendering |

Replacing one is a drop-in: keep the file name, or edit the `ensure` map at the top of
`assets/js/files.js`.
