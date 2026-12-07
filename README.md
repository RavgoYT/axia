![Beautiful Charts](showcase/midnight.png)

# Axia

**A graphing tool for lab reports, research and anything else that deserves a better figure than Excel's defaults.**

![Axia editor](showcase/editor.png)

I got tired of using Python scripts or Excel just to make ugly graphs and linearizations. Every lab report turned into twenty minutes of fighting matplotlib or clicking through chart menus, and the result still looked rough. So I built Axia: paste your data, get a clean, publication-style figure with real error bars and real fits, and export it.

There's no server and no account. The "backend" is your browser. Graphs are compressed and saved to IndexedDB, so your whole library stays on your machine and survives reloads, and you can back all of it up to a single file whenever you want.

---

## What it does

- **One paste, whole graph.** Paste a CSV (or have an LLM write one) and Axia builds every tab, series, title, subtitle, axis label, unit, scale and range from it. `#key: value` lines set options, a `Set` column splits series, and plain or wide CSVs work too. Coming from Excel or Google Sheets, you can just copy the cells and paste them in, or save the sheet as CSV (Excel: *File → Save As → CSV*, Sheets: *File → Download → .csv*) and drop the file in. There's also a [format guide](LLM_IMPORT_FORMAT.md) you can hand straight to an LLM, and a button in the import dialog that copies it.
- **Real fitting.** Linear, quadratic, cubic, power, exponential and inverse (y = a/x + b) fits. Weighted least squares kicks in automatically when you have y-errors (falls back to OLS when you don't), with slope/intercept uncertainties, R² and reduced χ² on every fit card.
- **Error bars that know when to show up.** Bars once points are far enough apart to read them, a shaded band when the data is dense, and nothing at all when the band would be thinner than a couple pixels and just make the line look fuzzy. It all re-decides as you zoom.
- **Handles big data.** A 64,000-row flight log imports in about 3 seconds. Dense series only draw what's actually visible (about one point per 2px), and the detail loads back in as you zoom or pan, so the editor stays responsive.
- **Figures that look designed.** Outlined markers, point labels in the same ink, 1-2-5 ticks on log axes, an axis break that cuts out empty space down to zero, step lines for interval measurements, dashed reference lines you can pin on top, and lines that never draw over points.
- **Style profiles.** Save a graph's whole look (colors, gridlines, type sizes, key placement, markers, error display) under a name, apply it to any graph, and star the one new graphs start with. "Axia default" is built in.
- **Bar charts too.** Grouped or stacked, vertical or horizontal, value labels, error bars that stay readable inside and outside the bar.
- **Exports.** PNG, PDF, clipboard, CSV, Excel (with fit results), a standalone interactive HTML file, and share links that carry the whole graph in the URL.

<p align="center">
  <img src="showcase/sidebar.png" alt="Axia sidebar: style profile picker, graph styling and color key" width="380">
</p>

---

## Gallery

All exported straight from Axia. The first two are single pastes of the files in [`examples/`](examples/) plus a style profile.

![Grouped bar chart with error bars, Risograph profile](showcase/bar-chart.png)

![Accuracy vs. training compute: log scale, labels, key beside the title](showcase/accuracy-vs-compute.png)

![Dark bar chart: 40 measurements with error bars and value labels](showcase/midnight.png)

---

## How it works

The part I'm most proud of isn't the charts, it's everything underneath them.

### Storage (IndexedDB, no server)

- **Two layers.** A tiny index (titles, thumbnails, sizes, edit times) lives in `localStorage` so the home screen paints instantly. The graphs themselves live in **IndexedDB**, which gets a share of free disk (hundreds of MB or more) instead of localStorage's ~5 MB.
- **Compressed on the way in.** Rows are packed into arrays, then the whole graph is gzipped with the browser's native `CompressionStream` and stored as binary. The 64k-row flight graph went from 1.7 MB to 474 KB.
- **Ordered writes.** Each graph has its own write queue, so a slow autosave can never land on top of a newer one, and reads wait for pending writes.
- **Edit times that mean something.** Every save hashes the graph's content (ignoring view-only stuff like which tab is open), so "edited 5m ago" only moves when something actually changed, and unchanged saves skip the write entirely.
- **Migration and backups.** Graphs saved by older versions in localStorage move into IndexedDB the first time they're opened. *Backup library* writes everything (graphs and style profiles) to one JSON file, and restoring merges it in without overwriting or duplicating anything you already have.

### Rendering

- **Level of detail.** Series over 1,500 points keep their full data off to the side and draw only the points inside the current view, deduplicated to one per screen cell. Zoom, pan or resize and it re-picks. Auto axis ranges still come from the full data, so "reset zoom" always goes back to the true view.
- **View-aware styling.** Marker size, connect-the-dots and error display are recomputed from how far apart points are *on screen*, not from how many rows there are. Crowded series turn into clean lines on their own.
- **Layering.** Every series is split into a line layer and a point layer, and all lines draw before any points, so a line never crosses over a marker.
- **Axis planning.** One shared function decides ranges, tick steps and the axis break, so the editor and every export always agree.

### Import pipeline

The importer reads `#key: value` directives, matches header columns by name in any order (`X`, `Y-err`, `Set`, `Label`, or your own names like `Altitude (m)` and `Altitude-err`), handles long and wide tables, splits tabs and series, and reports anything it couldn't read instead of failing silently.

---

## Stack

<!-- stack table coming back soon, in a new format -->

---

## Getting started

```bash
npm install
npm run dev       # landing site at localhost:5173, the app at localhost:5173/app/
npm run build     # production build to /dist
npm run preview   # preview the production build
```

Then try one of the examples: open the app (`/app/`), hit **import data** on the home screen, and choose a file from [`examples/`](examples/):

| File | What it shows |
|---|---|
| `minutes-to-a-figure.csv` | Grouped bar chart with error bars |
| `accuracy-vs-compute.csv` | Multi-series log-scale chart with labels and an axis break |
| `showcase-profiles.json` | Two style profiles (Lab report, Risograph). Load it with **restore backup** |

---

## Project structure

```
index.html                   Landing site (plain HTML/CSS/JS in site/)
app/index.html               The app's entry, served at /app/
site/                        Landing styles, script and images
src/
  App.jsx                    Shell, actions, autosave
  store.jsx                  State (context + useReducer), style profiles, import → state
  components/
    ChartPanel.jsx           Chart.js canvas, level of detail, view-aware styling, zoom/pan
    Sidebar.jsx              Graph, axes, key and series controls
    StyleProfiles.jsx        Profile picker at the top of the sidebar
    SeriesCard.jsx           One series: data table, color, shape, fit, draw style
    GraphImportDialog.jsx    One-paste import with live preview
    HomeGallery.jsx          Library, backup and restore
    ChartLegend.jsx          In-image key (editable in place)
    DataView.jsx             Full-width data tables
  lib/
    storage.js               IndexedDB + gzip, write queues, content hashing, backups
    graphImport.js           CSV/directive parser
    math.js                  Fits, axis planning, level of detail, Chart.js plugins
    exporters.js             PNG/PDF/HTML/CSV/Excel export, share links
    profiles.js              Style profile storage
    labelLayout.js           Collision-aware point label placement
    llmFormatGuide.js        The import format, written for LLMs
examples/                    Sample data and style profiles
showcase/                    README images
```

---

## Roadmap

- [ ] Gaussian and Lorentzian fits (peaks, resonance curves)
- [ ] Custom fit functions: type an expression, fit it with Levenberg–Marquardt
- [ ] Residuals panel under the chart
- [ ] Confidence bands around fit lines
- [ ] Reference lines and shaded regions (like "resumed at 18 h")
- [ ] Secondary y axis
- [ ] Undo / redo
- [ ] SVG and LaTeX (pgfplots) export
- [ ] Histogram mode
- [ ] Side-by-side panels with linked axes
- [ ] Mobile layout
