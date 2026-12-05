# Driftpage

A writing and drawing workspace that runs entirely in your browser. Documents,
journals, notebooks and sketches live side by side; nothing is uploaded anywhere.

Serve the folder, then open it in a browser:

```bash
./serve.sh           # or: python3 -m http.server 8080
#   → http://localhost:8080
```

Double-clicking `index.html` will not work: browsers block JavaScript modules
loaded over `file://`, so it has to come from a server — any static one will
do, local or hosted.

Installing it (the ⤓ Install button, or your browser's install option) gives it
its own window and makes it work offline.

---

## What is where

**The top bar** is a menu bar in the style of Word and Google Docs: **File,
Edit, View, Insert, Format, Draw, Tools, Help**. Everything the app can do is
sorted into those menus. Under it sits a single formatting toolbar — undo,
zoom, paragraph style, font, size, bold/italic/underline, colour, highlight,
alignment, spacing, lists, indent, link, image, table, symbol.

The font picker carries 60+ families grouped into sans, serif, monospace,
handwriting and **Bangla & Indic** (Noto Sans Bengali, Kalpurush, SolaimanLipi,
Siyam Rupali, Hind Siliguri and more), and it is searchable.

Drawing tools are **not** in the top bar. They live in the rails around the
page, where your hand already is.

**Left rail — the pen side.** Tools down the side (pen, eraser, select, lasso,
move, fill, eyedropper, laser, shapes, crop), then the brushes you have pinned.
Press **»** to widen it into the full brush library with live previews.

* **Click** a brush to use it.
* **Double-click** a brush for its options.
* **Press and hold** a brush, then drag — up/down for size, left/right for
  opacity. A dial follows your finger.
* The **gear** on the pen opens every setting that brush has.
* The **★** pins a brush to the bar.

**Right rail — the object side.** Crop, move, select, shapes, auto-smooth,
resize, rotate and flip, align, arrange, guides and symmetry. Press **«** to
widen it into the colour panel: favourites, recents and seven full palettes
(about 95 swatches), plus a custom picker. Right-click any swatch to pin it.

**Bottom dock.** What the pointer puts down — Pen, Text, Shape, Image, Import,
Pan — plus the assist menu, the pen/mouse switch, page navigation and zoom.

**Home screen.** A greeting, a 21-day journal strip with your entries marked,
your files with thumbnails, search, filters and pinning, 15 templates to start
from, and the converter.

---

## Whiteboard

A separate drawing session (`whiteboard.html`, or the **Whiteboard** button on
the home screen) on an infinite canvas: pen with pressure, highlighter, 30
shapes, text, sticky notes, images (pick, paste or drop), lasso, lock, layers,
PNG and board-file export. Boards autosave in this browser.

**Ink remove** (`R`) deletes whatever you scribble back and forth over.

**Pen buttons** maps pen side buttons, the pen's eraser end, tablet express keys
and mouse buttons to actions. A browser only sees what the tablet driver sends,
so set the driver to send a click or a keyboard shortcut for each button.

---

## Brushes

Nineteen to begin with, every one of them editable, duplicable and removable:
ballpoint, fountain, calligraphy, pencil, marker, brush pen, watercolour,
airbrush, crayon, charcoal, chalk, oil, neon, dotted, stamp, highlighter,
smudge, eraser, laser.

Each one exposes size, opacity, flow, softness, pressure→size, pressure→opacity,
thinnest width, speed→thinner, smoothing, taper in/out, nib angle, nib flatness,
grain, scatter, jitter, dab spacing, blending mode and colour. A brush can keep
its own colour or follow the colour panel.

---

## Pen and mouse are separate

Under **Draw ▸ Pen and mouse**, or the switch in the dock:

* **Automatic** — if no stylus has ever touched this device, the mouse draws.
  The moment a stylus is used, the mouse goes back to selecting and panning, so
  a hand resting on the mouse can't leave marks.
* **Pen only** — the mouse selects and pans, never draws.
* **Mouse draws like a pen** — force it on, stylus or not.

Finger drawing, palm rejection, the pen's barrel button as an eraser, pressure
sensitivity and the hover ring each have their own switch.

---

## Assistance

Four separate strengths, each 0–100%, in **Draw ▸ Assistance** or the dock's
**Assist** menu:

* **Live smoothing** — while the pen moves. A pulled-string filter: the line
  follows your hand without the shake. High values feel smoother but trail the
  tip slightly.
* **Handwriting assist** — the fix for *"my handwriting feels off"*. On lift,
  the stroke is simplified, re-fitted as a smooth curve, and its curvature
  spikes are damped — deliberate corners survive, shivers don't.
* **Baseline straightening** — stops a line of writing sloping downhill.
* **Shape assist** — a rough line, arrow, box, circle, triangle or polygon
  becomes the clean version. It deliberately refuses to touch anything that
  turns back on itself more than twice, so wavy handwriting is never flattened
  into a line.

You can also apply them after the fact: *Tidy up handwriting*, *Smooth*,
*Snap to a shape*, *Straighten* on any selection.

---

## Dark mode and ink

The thing that usually goes wrong: you write in white at night, switch to light
mode, and the writing disappears into the page.

Driftpage stores *how* each stroke's colour was chosen, not just its final
value:

* **Default ink** resolves to near-black on light paper and near-white on dark
  paper. Always legible, both ways.
* **A colour you picked** is remembered together with the paper it was drawn
  on. If the paper changes to the other kind and the colour would vanish into
  it, its lightness is mirrored — same hue, same contrast. A pale yellow note
  written at night becomes a deep amber on white. Mid-tones are left alone.
* **Exports and printing** always resolve against white paper, whatever theme
  you are in, so a document written in dark mode prints as dark ink on white.

Nothing is baked into the saved stroke, so switching back and forth is
lossless. Strength is adjustable, and the whole behaviour can be switched off
(**View ▸ Theme ▸ Ink follows the theme**). *Dark paper in dark mode* can also
be turned off if you prefer a white sheet at night.

---

## Converting documents

On the home screen, or **File ▸ Convert documents**.

In: DOCX, PDF, PPTX, XLSX, XLS, CSV, TXT, MD, HTML, RTF, JSON, EPUB, images,
and `.dpage` projects.
Out: PDF, Word, HTML, Markdown, plain text, PNG pages, XLSX, and `.dpage`.

Batch conversion runs on this device — no file is uploaded. Scanned PDFs have
no text layer, so "extract text" returns nothing for them; use "keep layout"
instead.

---

## Keyboard

| | |
|---|---|
| `Ctrl+K` | Command palette |
| `Ctrl+S` / `Ctrl+O` / `Ctrl+P` | Save / open / print |
| `Ctrl+Z` / `Ctrl+Y` | Undo / redo |
| `Ctrl+Shift+D` | Typing ↔ drawing |
| `B E V L M C I G` | Pen, eraser, select, lasso, move, crop, eyedropper, fill |
| `[` `]` | Brush smaller / larger |
| `1`…`9` | Pinned brushes |
| `Ctrl+Enter` | Page break |
| `Alt+drag`, middle-drag | Pan · `Ctrl+wheel` zoom |

---

## Files

```
index.html              the shell
assets/css/app.css      every theme in one stylesheet
assets/js/
  app.js                boot, routing, shortcuts
  settings.js           settings, fonts, palettes, brush defaults
  store.js              documents, pages, undo, IndexedDB, templates
  inkcolor.js           theme-aware ink resolution
  brushes.js            the brush engine
  assist.js             smoothing, shape and handwriting assistance
  ink.js                ink layers, input routing, selection, transforms
  editor.js             pages, paper, text layer, pagination, zoom
  menus.js              menus and popovers
  menubar.js            menu bar and formatting toolbar
  drawui.js             rails, dock, brush options, colour panel
  panels.js             settings panel
  home.js               home screen and journal
  actions.js            every command, in one place
  files.js              import, export, conversion
  ui.js                 toasts, dialogs, command palette
vendor/                 pdf.js, mammoth, docx, xlsx, jsPDF, JSZip, marked
electron/               desktop wrapper (npm i && npm start)
```

Documents live in this browser's IndexedDB. Clearing site data removes them, so
export anything you want to keep (**File ▸ Download as**).

---

## Grammar & spelling check

Mistakes are underlined as you type — red for spelling, blue for grammar, purple for
punctuation, amber for style. **Click** an underlined word for a popup with the suggested fix
(or press **Alt+Enter** to apply the first suggestion). **Tools → Review grammar…** (or **F7**, or
the "✎ N suggestions" pill in the status bar) lists every issue with *Fix* / *Ignore* and a
*Fix all* button. Switch it off under **Tools → Grammar check** or in Settings.

It runs entirely in the browser with a built-in rule set (`assets/js/grammar-rules.js`) — your
text is never uploaded. It catches common misspellings, missing apostrophes, a/an, repeated
words, subject–verb agreement, their/there/they're, its/it's, then/than, sentence-initial
capitals and spacing/punctuation slips. English only; Bangla text is left alone.

## Deploying (Vercel)

No build step: Vercel serves the repository root as a static site (`vercel.json`).
