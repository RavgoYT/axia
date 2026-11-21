# graphtool

A scientifically accurate graphing tool for research and lab use. Built with React + Vite, Chart.js, and PapaParse.

---

## Stack

| Layer | Choice | Why |
|---|---|---|
| Framework | React + Vite (JS) | Component model maps naturally to series cards, sidebar panels, chart |
| Charting | Chart.js | Mature, flexible, custom plugin API for error bars and overlays |
| State | React context + useReducer | Lightweight, no boilerplate, fits the app's data shape cleanly |
| Math / Fitting | Custom (src/lib/math.js) | Full control over WLS/OLS, easy to extend with new fit types |
| CSV Import | PapaParse | Best-in-class browser CSV parsing, handles messy instrument exports |
| Zoom/Pan | chartjs-plugin-zoom + hammerjs | Scroll-to-zoom, drag-to-pan, double-click to reset |
| Styling | CSS custom properties (design tokens) | Dark-first, consistent, easy to theme |
| Build/Deploy | Vite → Vercel or Cloudflare Pages | Zero-config, CDN, free at reasonable scale |

---

## Getting Started

npm install
npm run dev       # dev server at localhost:5173
npm run build     # production build to /dist
npm run preview   # preview production build

---

## What's In (v1)

- Multi-series scatter plot with Chart.js
- Custom HSV color picker with alpha, hex input, presets
- Error bars (x and y) via custom Chart.js plugin
- Weighted least squares (WLS) linear regression — auto-uses 1/sigma^2 weights when y-errors present, falls back to OLS
- Fit result cards: slope +/- uncertainty, intercept +/- uncertainty, R^2, n, WLS/OLS tag
- Point shape selector per series: circle, square, triangle, cross, X, star, dash
- Fit toggle per series: Linear or None
- Log/linear scale toggle per axis (x and y independently)
- Manual axis range overrides (min/max) per axis
- Scroll-to-zoom + drag-to-pan (double-click to reset)
- CSV file upload per series via PapaParse
- Paste import from Excel/Sheets, auto-detects columns
- Whole-graph import (menu → Import data, home → import data, ⌘K): one paste or file creates every dataset, series, title, subtitle, axis label/unit, scale and range. `#key: value` lines set options, a `Set` (or `Series`) column splits series while `Label` is always text on single points (a switch in the dialog can split on it instead), `#dataset:` splits tabs; plain and wide CSVs work too. Format + LLM prompt: `LLM_IMPORT_FORMAT.md` (also "copy LLM format guide" in the dialog)
- Large-data handling: point labels are opt-in and stay off above 300 labels, row tables show 100 rows at a time, dense series draw error as a shaded band, long lines are decimated, and series over 1,500 points draw only what is on screen (one point per ~2px cell), reloading detail on zoom/pan
- View-aware drawing: marker size, connect-the-dots and error display follow on-screen point spacing (recomputed on zoom/pan). Crowded x-sorted series draw as a plain line; error bars appear once points are ~12px apart, otherwise a shaded band only where it is wider than ~2.5px. Per-series *line style* (solid/dashed/dotted) and *draw on top* keep reference lines like Truth visible over overlapping series (`#style:` / `#ontop:`). Overrides: per-series *draw as* (auto/points/line/both) and per-graph *error bars* (auto/bars/band/off); import directives `#draw:` / `#errors:`
- Figure style: outlined markers (dark ink ring; point labels and key dots in the same ink, *markers* setting to switch back to flat dots), 2.5px lines, sans-serif tick numbers in the label color, darker axis lines, no vertical gridlines on new graphs
- Smarter axes: log axes spanning a decade or more label only 1-2-5; the y axis ends just above the data instead of on an empty round tick; the axis break starts the y axis at the first round tick under the data (or your y min) with a cut in the axis line and "0" below it
- Step lines per series (*line shape*: straight/step, `#line:` / `#step:`) for interval measurements — one row per measurement; x/y *tick step* settings (`#xstep:` / `#ystep:`); markers on the plot edge draw whole instead of half-clipped
- Key can sit above the plot (right-aligned), below it, or float in a corner — `#legend: top`
- Interactive HTML export thins dense series to what its fixed-size chart can show (dense error bars become a band), so large graphs export small and open fast
- Style profiles (top of the sidebar): save a graph's look (colors, gridlines, type sizes, title alignment, key placement, markers, error bars, point labels, axis break) under a name, apply it to any graph, update/rename/delete it, and star the one new graphs and imports start with. "Axia default" is built in. Stored in this browser (`graphtool:styleProfiles`) and included in *backup library* files; restoring merges them in (never overwrites yours) and skips graphs/profiles you already have
- Storage: graphs live in IndexedDB, gzip-compressed (the gallery index stays in localStorage); older localStorage saves move over automatically when opened
- Grid color, background color, axis label color, grid thickness
- Title, axis labels, units
- PNG export with title and legend overlay
- Pending-change indicator dot

---

## Roadmap / To-Do

### HIGH PRIORITY — Curve Fitting

- [ ] Polynomial fit (quadratic, cubic, nth-degree)
- [ ] Power law fit (y = a*x^b)
- [ ] Exponential fit (y = a*e^bx)
- [ ] Gaussian fit — peak analysis, spectroscopy
- [ ] Lorentzian / Cauchy fit — resonance curves
- [ ] Custom fit function — user types expression, parsed with mathjs, optimized with ml-levenberg-marquardt
- [ ] Chi-squared and reduced chi-squared alongside R^2
- [ ] Fit parameter uncertainties for all fit types
- [ ] Residuals panel — optional second chart showing residuals vs x
- [ ] Weighted fits for all fit types

### MEDIUM — Stats & Analysis

- [ ] Descriptive stats panel per series: mean, median, std dev, SEM, min, max
- [ ] Propagated uncertainty display
- [ ] Outlier detection — Grubbs test or IQR, highlight suspected outliers
- [ ] Correlation matrix for multi-series datasets
- [ ] Moving average overlay (configurable window)
- [ ] Confidence interval bands around fit lines
- [ ] Peak/valley detection with auto-labels

### MEDIUM — Chart.js Features

- [ ] Histogram mode — auto-bin into bar chart for frequency distributions
- [ ] Bubble chart — encode third variable as point radius
- [ ] Stepped line interpolation — for digital signals
- [ ] chartjs-plugin-annotation — reference lines, threshold bands, region highlights
- [ ] chartjs-plugin-datalabels — label individual points
- [ ] Secondary Y axis — dual-axis plots
- [ ] Reverse axis option
- [ ] Tick count and format control — scientific notation toggle, sig figs

### EXPORT & OUTPUT

- [ ] SVG export — vector, publication-quality
- [ ] PDF export
- [ ] CSV export — all series data + fit results
- [ ] LaTeX figure code output (pgfplots/tikz) for papers
- [ ] Copy chart to clipboard
- [ ] Figure size presets — journal column width standards (Nature, ACS, etc.)
- [ ] Light mode

### DATA INPUT & MANAGEMENT

- [ ] Undo/redo (Ctrl+Z / Ctrl+Y)
- [ ] Sort rows by x or y
- [ ] Per-row outlier flag — exclude from fit without deleting
- [ ] Duplicate series
- [ ] Series visibility toggle (hide/show without deleting)
- [ ] Drag-to-reorder series in sidebar
- [ ] Import from URL — fetch CSV from public URL
- [ ] Virtual scrolling for data table when n > 500

### FUTURE / NICE-TO-HAVE

- [ ] Persistence — save/load graphs (localStorage or Supabase)
- [ ] Shareable links — URL-encoded state (like Desmos)
- [ ] Multi-panel layout — side-by-side subplots with linked axes
- [ ] Inset zoom window
- [ ] Free-text annotations and arrow markup on chart
- [ ] Keyboard shortcuts (Enter to add row, Tab to next series, etc.)
- [ ] Mobile responsive layout

---

## Project Structure

src/
  components/
    ChartPanel.jsx     - Chart.js canvas, zoom/pan, error bars, PNG export
    FitCards.jsx       - Fit result cards below chart
    Sidebar.jsx        - All controls: appearance, axes, series list
    SeriesCard.jsx     - Expandable series: data table, color, shape, fit
    ColorPicker.jsx    - Custom HSV picker with alpha, presets
  lib/
    math.js            - linFit (WLS/OLS), fmt, tickFormatter, parseImportText,
                         errorBarPlugin, POINT_SHAPES, hexToRgba
  store.jsx            - App state: React context + useReducer
  App.jsx              - Shell layout, topbar, pending dot
  global.css           - Design tokens + all global styles
  main.jsx             - Entry point

---

## Dev Notes

- All fitting logic lives in src/lib/math.js — add new fit types here, wire up in SeriesCard and ChartPanel
- State shape is in store.jsx — add new fields to initialState and handle in reducer
- Chart rebuilds are debounced 250ms in App.jsx — ChartPanel only re-renders when debouncedState changes
- CSS uses custom properties for all colors/spacing — no Tailwind, easy to theme
- chartjs-plugin-zoom requires hammerjs as a peer dep for touch — already installed
