import { createContext, useContext, useReducer, useCallback } from 'react';
import { num } from './lib/math';

// ── Palettes ─────────────────────────────────────────────────────────────────
// Standalone accent cycle — one distinct hue per item. Used for the default
// series color rotation AND for per-category bar coloring (single bars).
// The first four are the core brand accents; the rest are a muted extension
// so datasets with more than four categories/series stop repeating so soon.
export const STANDALONE_ACCENTS = [
  '#cecec6', // lattice (neutral first — matches the reference bar charts,
             // where the "baseline" category reads as quiet gray)
  '#52ac7e', // julep
  '#e2a439', // dutch-orange
  '#db6e42', // bonfire-night
  '#cacccf', // whisper-of-smoke
  '#7a7a7c', // millennial-grey
  '#b2c1d8', // spindle
  '#586d9c', // moonshade
  '#aa92a5', // garden-flower
  '#7e97b7', // denim-tradition
  '#977d9d', // mixed-berries
  '#899c8f', // mossleaf
  '#9a8476', // almond-frost
];

// ── Grouped-bar color families ───────────────────────────────────────────────
// Each family is one hue walked dark → light. `pair` is the original
// hand-tuned two-shade split (kept exactly as before, so an existing
// 2-member group doesn't visually shift) — used whenever a group has exactly
// 2 members. `ramp` is an optional longer hand-picked sequence for families
// where a simple dark/light split isn't enough once a group grows past two;
// families without one get a synthesized ramp (see shadesForFamily).
const COLOR_FAMILIES = [
  { pair: ['#cecec6', '#f5f4ee'] },                                       // lattice / morning-snow
  { pair: ['#bf892e', '#f1ca78'] },                                       // gordal-olive / pastel-de-nata
  { pair: ['#418b67', '#79c8a3'] },                                       // illuminati-green / gem-silica
  {
    pair: ['#b65732', '#e39e7f'],                                         // renga-brick / pecos-spice
    ramp: ['#833c22', '#d86a42', '#e6ac94', '#eecebf', '#fbf9f5'],        // dusky-orange → bonfire-night → ageless-beauty → peach-blossom-red → unbleached
  },
];

// Kept for any external reader expecting the old two-shade-per-family shape.
export const PAIRED_ACCENTS = COLOR_FAMILIES.map(f => f.pair);

function hexToRgbArr(hex) {
  const c = String(hex).replace('#', '');
  return [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)];
}
function rgbArrToHex([r, g, b]) {
  const h = (n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');
  return '#' + h(r) + h(g) + h(b);
}
// Straight-line RGB interpolation — every anchor pair here is already the
// same hue family, so there's no hue wraparound to worry about.
function lerpHex(aHex, bHex, t) {
  const a = hexToRgbArr(aHex), b = hexToRgbArr(bHex);
  return rgbArrToHex(a.map((v, i) => v + (b[i] - v) * t));
}
// Pick `count` evenly-spaced entries out of a longer stop list, keeping the
// first and last stop so the extremes of a ramp are always represented.
function evenSample(arr, count) {
  if (count <= 1) return [arr[0]];
  const out = [];
  for (let i = 0; i < count; i++) out.push(arr[Math.round((i * (arr.length - 1)) / (count - 1))]);
  return out;
}

/**
 * shadesForFamily — `count` hex colors, dark → light, for a group of
 * `count` bars sharing one category slot. `familyIndex` is the category's
 * position (same index that already picks a STANDALONE_ACCENTS entry), so
 * every category still gets its own hue even once bars are grouped.
 */
export function shadesForFamily(familyIndex, count) {
  const family = COLOR_FAMILIES[((familyIndex % COLOR_FAMILIES.length) + COLOR_FAMILIES.length) % COLOR_FAMILIES.length];
  const n = Math.max(1, count);
  if (n <= 2) return family.pair.slice(0, n);
  const ramp = family.ramp && family.ramp.length >= n ? family.ramp : family.pair;
  return shadesFromRamp(ramp, n);
}

// Given ANY ramp (2+ hex stops, dark → light), return exactly `count`
// colors: sampled evenly if the ramp already has enough stops, or
// interpolated between its two ends if it doesn't.
function shadesFromRamp(ramp, count) {
  const n = Math.max(1, count);
  if (n === 1) return [ramp[0]];
  if (ramp.length >= n) return evenSample(ramp, n);
  return Array.from({ length: n }, (_, i) => lerpHex(ramp[0], ramp[ramp.length - 1], i / (n - 1)));
}

// ── Part/segment palette ─────────────────────────────────────────────────────
// Dedicated ramp for "parts" — multiple named rows sharing one category
// within a single series, always stacked (see math.js buildBarModel). Unlike
// the per-category families above (which deliberately vary hue by category
// position), a part's color needs to stay CONSISTENT across every category
// it appears in — "Critical" should be the same color in every month, not a
// different hue per month — so this is one ramp, not four.
const PART_RAMP = ['#7a4029', '#c9704b', '#dead98', '#e9d0be']; // burnished-russet → red-damask → shy-time → cream-of-mushroom
export function shadesForParts(count) {
  return shadesFromRamp(PART_RAMP, count);
}

// Neutral dark→light ramp for legend "role" swatches: a grouped-bar legend
// chip indicates a member's POSITION in its group, not its real per-category
// color (which varies by category), so a plain grayscale ramp reads clearly
// no matter which hue family a given category landed on.
const NEUTRAL_RAMP = ['#2c2c2b', '#585856', '#7e7e7a', '#a3a39e', '#cecec6'];
export function neutralShades(count) {
  const n = Math.max(1, count);
  return n === 1 ? [NEUTRAL_RAMP[0]] : evenSample(NEUTRAL_RAMP, n);
}

// Default series color cycle — leads with the brand's standalone accent set,
// then extends into the paired accent hues, then the muted EXTRACTED set,
// before any color repeats.
const PALETTE = [
  '#db6e42', // bonfire-night
  '#52ac7e', // julep
  '#e2a439', // dutch-orange
  '#91918d', // cloud-medium (neutral, reads well against the warm accents)
  '#bf892e', // gordal-olive
  '#79c8a3', // gem-silica
  '#b65732', // renga-brick
  '#61aaf2', // focus blue
  '#cacccf', // whisper-of-smoke
  '#7a7a7c', // millennial-grey
  '#b2c1d8', // spindle
  '#586d9c', // moonshade
  '#aa92a5', // garden-flower
  '#7e97b7', // denim-tradition
  '#977d9d', // mixed-berries
  '#899c8f', // mossleaf
  '#9a8476', // almond-frost
];
let _paletteIdx = 0;
let _seriesId = 0;
let _datasetId = 0;
let _extraId = 0;

export function nextDatasetId() { return `d${++_datasetId}_${Date.now().toString(36)}`; }

// Per-UI-theme defaults for the chart's own appearance fields. Used so that
// toggling light/dark mode also updates a graph's look IF the graph is still
// sitting at the "unmodified" default for the theme it was on — custom
// colors a person has actually picked are left alone.
export const THEME_CHART_DEFAULTS = {
  dark:  { chartBgColor: '#191919', chartLineHex: '#666663', chartAxisLabelHex: '#bfbfba' },
  light: { chartBgColor: '#ffffff', chartLineHex: '#e5e4df', chartAxisLabelHex: '#666663' },
};

// Computes the chart's *effective* background/grid/label colors for the
// current UI theme, purely from data already in hand — no store dispatch,
// no waiting a render cycle (see original rationale: the chart must never
// lag a beat behind the rest of the UI when light/dark flips).
export function resolveChartColors(state, theme) {
  const other = theme === 'dark' ? 'light' : 'dark';
  const od = THEME_CHART_DEFAULTS[other];
  const cd = THEME_CHART_DEFAULTS[theme];
  const atOtherDefault =
    state.chartBgColor === od.chartBgColor &&
    state.chartLineHex === od.chartLineHex &&
    state.chartAxisLabelHex === od.chartAxisLabelHex;
  return atOtherDefault
    ? cd
    : { chartBgColor: state.chartBgColor, chartLineHex: state.chartLineHex, chartAxisLabelHex: state.chartAxisLabelHex };
}

export function nextColor() {
  const c = PALETTE[_paletteIdx % PALETTE.length];
  _paletteIdx++;
  return c;
}

// nextColorFor — palette pick per GRAPH rather than per app session. "Add
// series" hands out a color this graph isn't using yet; the old module-level
// counter drifted with every graph/dataset ever created in the session, so a
// fresh series could start anywhere in the cycle. With 17 colors now in the
// pool (vs. the original 8), always handing out the same next-in-line color
// made every fresh graph look identical for its first several series — so
// the pick among currently-unused colors is randomized instead of a fixed
// walk, falling back to a simple modulo once every color is in use.
export function nextColorFor(seriesList = []) {
  const used = new Set(seriesList.map(s => String(s.color || '').toLowerCase()));
  const free = PALETTE.filter(c => !used.has(c.toLowerCase()));
  if (free.length > 0) return free[Math.floor(Math.random() * free.length)];
  return PALETTE[seriesList.length % PALETTE.length];
}

// Brand palette for the color picker's curated row — deliberately just the
// original 8, not the full auto-assignment PALETTE above. The picker's
// "brand" row is meant to stay a small, memorable set; the extra muted
// colors are for automatic variety on datasets with many items, not for
// hand-picking, so they'd only crowd the popover as 17 cramped chips.
export const BRAND_COLORS = PALETTE.slice(0, 8);

export function makeSeries(name, color, rows = []) {
  return {
    id: _seriesId++,
    name,
    color,
    expanded: false,
    visible: true,
    pointShape: 'circle',
    drawAs: 'auto',         // 'auto' | 'points' | 'line' | 'both' — see math.js viewStyle
    lineStyle: 'solid',     // 'solid' | 'dashed' | 'dotted'
    lineShape: 'straight',  // 'straight' | 'step' (hold the value, jump at the next point)
    onTop: false,           // draw this series above the others (e.g. a Truth reference)
    fitType: 'linear',
    // pairWith: id of the *leader* series this one is grouped under in bar
    // charts (null = standalone). The leader renders the dark shade of the
    // paired palette; this series renders the light shade beside it.
    pairWith: null,
    rows: rows.map(r => ({
      x: r[0] ?? '',
      xerr: r[1] ?? '',
      y: r[2] ?? '',
      yerr: r[3] ?? '',
      label: r[4] ?? '',
    })),
  };
}

// Fields that belong to ONE dataset (the tab-switchable slice). Everything
// data-ish lives here; appearance (bg/grid/label colors, grid thickness) and
// legend position deliberately do NOT — they're graph-level, so switching
// tabs keeps the card visually "the same card" (reference image 3).
export const DATASET_KEYS = [
  'series', 'chartTitle', 'chartSubtitle',
  'xLabel', 'yLabel', 'xUnit', 'yUnit',
  'xTickUnit', 'yTickUnit',
  'xScaleType', 'yScaleType',
  'xMin', 'xMax', 'yMin', 'yMax',
  'xyAxisBreak',
  'chartType', 'bar',
  'pointLabels', 'errorBars', 'xStep', 'yStep',
  'table', 'code',
];

// Keys never persisted into a saved graph blob (session/meta state).
const VOLATILE_KEYS = ['screen', 'currentGraphId'];

export function defaultBarOptions() {
  return {
    widthPct: 0.72,      // Chart.js barPercentage — bar thickness within its slot
    groupPct: 0.78,      // Chart.js categoryPercentage — slot width within the category
    orientation: 'vertical', // 'vertical' | 'horizontal'
    valueLabels: true,   // print the value above each bar (reference images 2 & 3)
    axisBreak: false,    // jagged squiggle at the value-axis base (image 1 pattern)
    colorMode: 'category', // 'category' (per-category hues, ref style) | 'series'
    groupMode: 'grouped', // 'grouped' (side-by-side, default) | 'stacked' (a group's
                           // members overlap into one bar, dark→light bottom→top)
    categorySort: 'none', // 'none' (author order) | 'alpha' | 'numeric'
    colorOverrides: {},   // { 'cat:<category>' | 'part:<label>': hex } — manual
                           // pins on top of the auto-picked colors (see math.js
                           // buildBarModel for the key scheme)
  };
}

// Default type scale for everything drawn on/around the chart. Each value is
// user-adjustable (sidebar → graph → typography) and travels with the graph,
// so exports and the on-screen card always agree.
export const DEFAULT_FONT_SIZES = {
  title: 21,     // chart title, px
  subtitle: 13,  // chart subtitle, px
  axis: 12,      // axis header ("Mass (g)"), px
  tick: 10,      // tick numerals, px
};

function baseGraphFields() {
  return {
    chartTitle: '',
    chartSubtitle: '',
    xLabel: 'X axis',
    yLabel: 'Y axis',
    xUnit: '',
    yUnit: '',
    xTickUnit: false,       // print the unit on every x tick ("$4", "12 mo")
    yTickUnit: false,
    xScaleType: 'linear',   // 'linear' | 'logarithmic'
    yScaleType: 'linear',
    xMin: null, xMax: null,
    yMin: null, yMax: null,
    xyAxisBreak: false,     // truncated-baseline marker for scatter/line
    // Draw each point's text label on the chart. Off by default: label
    // placement is collision-checked against every other label/point/line,
    // so it is also force-disabled above POINT_LABEL_CAP labels (ChartPanel).
    pointLabels: false,
    // 'auto' | 'bars' | 'band' | 'off' — auto picks per view (math.js viewStyle)
    errorBars: 'auto',
    table: null,            // chartType 'table': the table model (lib/table.js), made on first use
    code: null,             // chartType 'code': the snippet + its options (lib/codeImage.js), made on first use
    xStep: null,            // tick spacing overrides (e.g. 6 for hours); null = auto
    yStep: null,
    chartType: 'scatter',   // 'scatter' | 'line' | 'bar' | 'table' | 'code'
    bar: defaultBarOptions(),
    // Graph-level (shared across datasets):
    chartBgColor: THEME_CHART_DEFAULTS.light.chartBgColor,
    chartLineHex: THEME_CHART_DEFAULTS.light.chartLineHex,
    chartAxisLabelHex: THEME_CHART_DEFAULTS.light.chartAxisLabelHex,
    chartGridThickness: 1,
    // Gridline visibility, in on-screen orientation terms (not x/y scale
    // names, which flip between vertical/horizontal bar orientation) —
    // horizontal = the lines running left-right (normally from the value
    // axis), vertical = lines running top-bottom (normally from the x/
    // category axis). Graph-level like the rest of this block: not in
    // DATASET_KEYS, so it stays put when switching dataset tabs.
    gridLines: { horizontal: true, vertical: false },
    // 'outlined' (bigger markers with a dark ink ring; labels + key in the
    // same ink) | 'flat' (the original small solid dots)
    markerStyle: 'outlined',
    titleAlign: 'left',       // 'left' | 'center' | 'right' — title + subtitle
    fontSizes: { ...DEFAULT_FONT_SIZES },
    legendPosition: 'bottom', // 'bottom' | 'top-right' | 'bottom-right' | 'bottom-left' | 'top-left' | 'hidden'
    // Custom key entries beyond the per-series swatches — e.g. a blue→red
    // gradient labelled "Temperature". [{ id, kind:'swatch'|'gradient',
    // label, color, from, to }]
    legendExtras: [],
    viewMode: 'plot',         // 'plot' | 'data'
  };
}

function buildDefaultSeries() {
  const s1 = makeSeries('Increasing', nextColor(), [
    [50,'',2.5,0.2],[70,'',3.5,0.2],[80,'',4.1,0.1],[85,'',5,0.5],[100,'',5.5,0.2],
    [115,'',6.5,0.5],[130,'',7,0.2],[150,'',7.5,0.5],[200,'',9,0.5],
    [250,'',10.5,0.2],[300,'',11.5,0.5],[350,'',13,0.2],[400,'',13.5,0.5],
    [450,'',14,0.2],[500,'',14.5,0.5],[550,'',15,0.2],
  ]);
  const s2 = makeSeries('Decreasing', nextColor(), [
    [50,0.5,3,''],[100,0.3,6,''],[200,0.5,8.5,''],[300,0.5,11.5,''],[500,0.5,14,''],[550,0.2,15,''],
  ]);
  s1.expanded = true;
  return [s1, s2];
}

// Every fresh state starts with exactly one dataset descriptor whose
// snapshot is null — meaning "the live flat fields ARE this dataset".
// Inactive datasets carry their fields in `snapshot`.
function withDatasetShell(fields) {
  const id = nextDatasetId();
  return {
    ...fields,
    datasets: [{ id, name: 'Dataset 1', snapshot: null }],
    activeDatasetId: id,
    screen: 'home',         // /home gallery is the front door (roadmap §5);
                            // rekeySeries flips any loaded state to 'editor'
    currentGraphId: null,   // library id when opened from /home (enables autosave)
  };
}

export function createDefaultState() {
  return withDatasetShell({
    ...baseGraphFields(),
    series: buildDefaultSeries(),
    chartTitle: 'Mass vs. Fringe Shift',
    xLabel: 'Mass',
    yLabel: 'Fringe shift, n',
    xUnit: 'g',
  });
}

export function createBlankState() {
  const s = makeSeries('Series 1', nextColorFor([]), [['','','',''],['','','',''],['','','','']]);
  s.expanded = true;
  return withDatasetShell({ ...baseGraphFields(), series: [s] });
}

// ── Dataset swap helpers ─────────────────────────────────────────────────────
// snapshotOf: capture the live dataset slice from flat state.
export function snapshotOf(state) {
  const snap = {};
  DATASET_KEYS.forEach(k => { snap[k] = state[k]; });
  return snap;
}

// packState: fold the live flat fields back into the active dataset entry so
// the whole graph (all tabs) serializes as one self-contained object. This is
// the ONLY shape that ever hits disk/localStorage/URL/export.
export function packState(state) {
  const out = { ...state };
  VOLATILE_KEYS.forEach(k => { delete out[k]; });
  out.datasets = state.datasets.map(d =>
    d.id === state.activeDatasetId ? { ...d, snapshot: snapshotOf(state) } : d
  );
  return out;
}

// unpackState: inverse of packState — hoist the active dataset's snapshot to
// the flat top level (where every component reads it) and null it out in the
// descriptor list.
function unpackState(packed) {
  const active = packed.datasets.find(d => d.id === packed.activeDatasetId) || packed.datasets[0];
  const flat = { ...packed, ...(active.snapshot || {}) };
  flat.activeDatasetId = active.id;
  flat.datasets = packed.datasets.map(d => d.id === active.id ? { ...d, snapshot: null } : d);
  return flat;
}

// ── Migration / rekeying ─────────────────────────────────────────────────────
// Re-assigns fresh internal series IDs to a loaded/imported state so they
// never collide with IDs generated later in this session, and backfills every
// field added in later versions (bar options, pairWith, datasets shell,
// legendPosition, ...) for older saved projects.
function rekeySeriesList(list, idMap) {
  return (list || []).map(s => {
    const nid = _seriesId++;
    idMap.set(s.id, nid);
    return {
      visible: true,
      pairWith: null,
      ...s,
      id: nid,
      rows: (s.rows || []).map(r => ({ label: '', ...r })),
    };
  }).map(s => ({
    // Second pass: remap pairWith through the same id map so pairs survive
    // import (an unmapped pairWith means the partner was deleted → clear).
    ...s,
    pairWith: s.pairWith !== null && idMap.has(s.pairWith) ? idMap.get(s.pairWith) : null,
  }));
}

export function rekeySeries(raw) {
  // Backfill pre-dataset projects into the single-dataset shell.
  let state = {
    ...baseGraphFields(),
    ...raw,
    bar: { ...defaultBarOptions(), ...(raw.bar || {}) },
    // Later-version fields need deep-merged defaults so an old blob never
    // leaves holes components would trip on:
    fontSizes: { ...DEFAULT_FONT_SIZES, ...(raw.fontSizes || {}) },
    legendExtras: Array.isArray(raw.legendExtras) ? raw.legendExtras : [],
  };
  // The pre-v0.3 'inline' legend lived in the card header — OUTSIDE the
  // exported image. Its successor is the in-image row under the plot.
  if (state.legendPosition === 'inline' || !state.legendPosition) state.legendPosition = 'bottom';
  if (!Array.isArray(state.datasets) || state.datasets.length === 0) {
    const id = nextDatasetId();
    state.datasets = [{ id, name: 'Dataset 1', snapshot: null }];
    state.activeDatasetId = id;
  }
  state = unpackState(state);

  // Rekey the live series…
  const idMap = new Map();
  state.series = rekeySeriesList(state.series, idMap);
  // …and every inactive snapshot's series (each snapshot is an independent
  // id space so a fresh map per snapshot is correct).
  state.datasets = state.datasets.map(d => {
    if (!d.snapshot) return d;
    const m = new Map();
    return {
      ...d,
      snapshot: {
        ...snapshotDefaults(),
        ...d.snapshot,
        bar: { ...defaultBarOptions(), ...(d.snapshot.bar || {}) },
        series: rekeySeriesList(d.snapshot.series, m),
      },
    };
  });

  // Session meta always resets on load.
  state.screen = 'editor';
  if (!('currentGraphId' in state) || state.currentGraphId === undefined) state.currentGraphId = null;
  return state;
}

function snapshotDefaults() {
  const b = baseGraphFields();
  const snap = {};
  DATASET_KEYS.forEach(k => { snap[k] = b[k]; });
  snap.series = [];
  return snap;
}

// ── Style profiles ───────────────────────────────────────────────────────────
// A profile is a graph's LOOK, reusable across projects (lib/profiles.js
// stores them). Graph-level keys apply once; per-dataset keys apply to every
// tab. Never data, titles, axis names, units, ranges or chart type.
export const STYLE_GRAPH_KEYS = [
  'chartBgColor', 'chartLineHex', 'chartAxisLabelHex', 'chartGridThickness',
  'gridLines', 'titleAlign', 'fontSizes', 'legendPosition', 'markerStyle',
];
export const STYLE_SLICE_KEYS = ['errorBars', 'pointLabels', 'xyAxisBreak'];
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/** The built-in "Axia default" look = the app's own defaults. */
export function axiaDefaultStyle() {
  const b = baseGraphFields();
  const out = {};
  [...STYLE_GRAPH_KEYS, ...STYLE_SLICE_KEYS].forEach(k => { out[k] = clone(b[k]); });
  return out;
}

/** The current graph's look (per-dataset keys read from the open tab). */
export function extractStyle(state) {
  const out = {};
  [...STYLE_GRAPH_KEYS, ...STYLE_SLICE_KEYS].forEach(k => { out[k] = clone(state[k]); });
  return out;
}

/** Apply a look to a flat (unpacked) state: every tab gets the per-dataset keys. */
export function withStyle(state, settings, profileId = null) {
  const out = { ...state, styleProfileId: profileId };
  STYLE_GRAPH_KEYS.forEach(k => { if (k in settings) out[k] = clone(settings[k]); });
  const slice = {};
  STYLE_SLICE_KEYS.forEach(k => { if (k in settings) slice[k] = clone(settings[k]); });
  Object.assign(out, slice);
  out.datasets = (state.datasets || []).map(d => (d.snapshot ? { ...d, snapshot: { ...d.snapshot, ...clone(slice) } } : d));
  return out;
}

// ── Whole-graph import (lib/graphImport.js → store shape) ────────────────────
// Turns parseGraphText() output into dataset descriptors whose snapshots hold
// the full per-dataset slice. Used both for "new graph from import" and for
// appending the imported tabs to the open graph.
function importedDatasets(parsed, style = null) {
  const sliceStyle = {};
  if (style) STYLE_SLICE_KEYS.forEach(k => { if (k in style) sliceStyle[k] = clone(style[k]); });
  return parsed.datasets.map(d => {
    const list = [];
    d.series.forEach(s => {
      const ser = makeSeries(s.name, s.color || nextColorFor(list));
      ser.rows = s.rows.map(r => ({ ...r }));
      ser.fitType = s.fitType || 'none';
      ser.visible = s.visible !== false;
      if (s.shape) ser.pointShape = s.shape;
      if (s.drawAs) ser.drawAs = s.drawAs;
      if (s.lineStyle) ser.lineStyle = s.lineStyle;
      if (s.lineShape) ser.lineShape = s.lineShape;
      if (s.onTop) ser.onTop = true;
      list.push(ser);
    });
    if (list.length) list[0].expanded = true;
    return {
      id: nextDatasetId(),
      name: d.name,
      snapshot: {
        ...snapshotDefaults(), ...sliceStyle, ...d.settings,
        bar: { ...defaultBarOptions(), ...(d.settings.bar || {}) }, // partial #bars/#orientation… merge onto defaults
        series: list,
      },
    };
  });
}

/** Packed-state shape (feed through rekeySeries before LOAD_STATE). */
export function createStateFromImport(parsed, style = null, styleProfileId = null) {
  const descriptors = importedDatasets(parsed, style);
  const first = descriptors[0].snapshot;
  const graphStyle = {};
  if (style) STYLE_GRAPH_KEYS.forEach(k => { if (k in style) graphStyle[k] = clone(style[k]); });
  return {
    ...baseGraphFields(),
    ...graphStyle,
    styleProfileId,
    ...first,
    ...(parsed.graph || {}),
    datasets: descriptors,
    activeDatasetId: descriptors[0].id,
  };
}

const initialState = createDefaultState();

// ── Reducer ──────────────────────────────────────────────────────────────────
function reducer(state, action) {
  switch (action.type) {
    case 'SET': return { ...state, [action.key]: action.value };
    case 'SET_MANY': return { ...state, ...action.patch };
    case 'SET_BAR': return { ...state, bar: { ...state.bar, ...action.patch } };
    case 'ADD_SERIES': {
      // Color comes from the graph's OWN series list, not a session counter:
      // series #3 in every graph gets palette color #3, deleted colors are
      // reclaimed, and duplicated graphs stay deterministic.
      const s = makeSeries('New series', nextColorFor(state.series), [['','','',''],['','','',''],['','','','']]);
      s.expanded = true;
      return { ...state, series: [...state.series, s] };
    }

    // ── Legend extras (custom key entries: swatches & gradient ranges) ──
    case 'ADD_LEGEND_EXTRA': {
      const extra = {
        id: 'le' + (++_extraId) + '_' + Date.now().toString(36),
        kind: action.kind === 'gradient' ? 'gradient' : 'swatch',
        label: action.label ?? (action.kind === 'gradient' ? 'Range' : 'Label'),
        color: action.color || nextColorFor(state.series),
        from: action.from || '#61aaf2',
        to: action.to || '#db6e42',
      };
      return { ...state, legendExtras: [...(state.legendExtras || []), extra] };
    }
    case 'UPDATE_LEGEND_EXTRA':
      return {
        ...state,
        legendExtras: (state.legendExtras || []).map(e => e.id === action.id ? { ...e, ...action.patch } : e),
      };
    case 'DELETE_LEGEND_EXTRA':
      return {
        ...state,
        legendExtras: (state.legendExtras || []).filter(e => e.id !== action.id),
      };
    case 'DELETE_SERIES':
      return {
        ...state,
        series: state.series
          .filter(s => s.id !== action.id)
          // Orphaned pair references would silently break grouped rendering,
          // so sever them at the source of truth.
          .map(s => s.pairWith === action.id ? { ...s, pairWith: null } : s),
      };
    case 'DUPLICATE_SERIES': {
      const idx = state.series.findIndex(s => s.id === action.id);
      if (idx === -1) return state;
      const orig = state.series[idx];
      const copy = {
        ...orig,
        id: _seriesId++,
        name: `${orig.name} (copy)`,
        pairWith: null, // a copy shouldn't silently join the original's group
        rows: orig.rows.map(r => ({ ...r })),
      };
      const series = [...state.series];
      series.splice(idx + 1, 0, copy);
      return { ...state, series };
    }
    case 'SET_BAR_COLOR_OVERRIDE': {
      // action: { key, hex } — hex === null clears the override, reverting
      // that category/part back to its algorithmic color.
      const overrides = { ...(state.bar.colorOverrides || {}) };
      if (action.hex === null) delete overrides[action.key];
      else overrides[action.key] = action.hex;
      return { ...state, bar: { ...state.bar, colorOverrides: overrides } };
    }
    case 'PAIR_SERIES': {
      // action: { id (the follower), leaderId | null }
      // Hygiene enforced here rather than in the UI so imports/palette
      // commands can't create cycles: a follower has exactly one leader, and
      // a leader is itself never a follower. Multiple series CAN follow the
      // same leader now — a group isn't capped at two — so no exclusivity
      // eviction here anymore.
      const { id, leaderId } = action;
      if (leaderId === id) return state;
      return {
        ...state,
        series: state.series.map(s => {
          if (s.id === id) return { ...s, pairWith: leaderId ?? null };
          if (leaderId !== null && s.id === leaderId) return { ...s, pairWith: null }; // leader can't also follow
          return s;
        }),
      };
    }
    case 'ADD_GROUP_MEMBER': {
      // One-click "duplicate the leader's categories into a new member of
      // this group" — the manual path (add a series, then set "group with")
      // still works, but this is the ergonomic version, mirroring what
      // duplicating a series already does.
      const { leaderId } = action;
      const leader = state.series.find(s => s.id === leaderId);
      if (!leader) return state;
      const memberCount = state.series.filter(s => s.pairWith === leaderId).length + 1;
      const copy = makeSeries(
        `${leader.name} ${memberCount + 1}`,
        nextColorFor(state.series),
        leader.rows.map(r => [r.x, '', '', ''])
      );
      copy.pairWith = leaderId;
      copy.expanded = true;
      // Insert right after the leader's last existing member so the sidebar
      // list stays visually grouped.
      let insertIdx = state.series.findIndex(s => s.id === leaderId);
      state.series.forEach((s, i) => { if (s.pairWith === leaderId && i > insertIdx) insertIdx = i; });
      const series = [...state.series];
      series.splice(insertIdx + 1, 0, copy);
      return { ...state, series };
    }
    case 'SORT_ROWS': {
      const { id, key, dir } = action; // key: 'x' | 'y', dir: 'asc' | 'desc'
      return {
        ...state,
        series: state.series.map(s => {
          if (s.id !== id) return s;
          const rows = [...s.rows].sort((a, b) => {
            const av = num(a[key]), bv = num(b[key]);
            if (av === null && bv === null) return 0;
            if (av === null) return 1;
            if (bv === null) return -1;
            return dir === 'desc' ? bv - av : av - bv;
          });
          return { ...s, rows };
        }),
      };
    }
    case 'UPDATE_SERIES':
      return {
        ...state,
        series: state.series.map(s => s.id === action.id ? { ...s, ...action.patch } : s),
      };
    case 'UPDATE_ROW':
      return {
        ...state,
        series: state.series.map(s => {
          if (s.id !== action.seriesId) return s;
          const rows = s.rows.map((r, i) => i === action.rowIdx ? { ...r, [action.key]: action.value } : r);
          return { ...s, rows };
        }),
      };
    case 'ADD_ROW':
      return {
        ...state,
        series: state.series.map(s => s.id === action.id
          ? { ...s, rows: [...s.rows, { x:'', xerr:'', y:'', yerr:'', label:'' }] }
          : s),
      };
    case 'ADD_PART_ROW':
      // Bar mode only: append a row pre-filled with the LAST row's category
      // so adding another segment to that category doesn't mean retyping
      // it — the person just fills in a part name and value.
      return {
        ...state,
        series: state.series.map(s => {
          if (s.id !== action.id) return s;
          const lastCat = s.rows.length > 0 ? s.rows[s.rows.length - 1].x : '';
          return { ...s, rows: [...s.rows, { x: lastCat, xerr: '', y: '', yerr: '', label: '' }] };
        }),
      };
    case 'DELETE_ROW':
      return {
        ...state,
        series: state.series.map(s => s.id === action.seriesId
          ? { ...s, rows: s.rows.filter((_, i) => i !== action.rowIdx) }
          : s),
      };
    case 'SPLIT_IMPORT': {
      // Per-series paste that holds several sets: this series takes the
      // first set (and its name), the others become new series right after.
      const idx = state.series.findIndex(s => s.id === action.id);
      if (idx === -1 || !action.groups?.length) return state;
      const [first, ...rest] = action.groups;
      const series = [...state.series];
      series[idx] = { ...series[idx], name: first.name || series[idx].name, rows: first.rows.map(r => ({ ...r })) };
      const added = [];
      rest.forEach(g => {
        const ns = makeSeries(g.name, nextColorFor([...series, ...added]));
        ns.rows = g.rows.map(r => ({ ...r }));
        ns.fitType = series[idx].fitType;
        added.push(ns);
      });
      series.splice(idx + 1, 0, ...added);
      return { ...state, series };
    }
    case 'IMPORT_ROWS':
      return {
        ...state,
        series: state.series.map(s => s.id === action.id ? { ...s, rows: action.rows } : s),
      };

    // ── Datasets (roadmap item 5) ──
    case 'ADD_DATASET': {
      // Snapshot the current live slice into its descriptor, then either
      // duplicate it (default — tabs usually compare variants of the same
      // shape, per image 3) or start blank.
      const stashed = state.datasets.map(d =>
        d.id === state.activeDatasetId ? { ...d, snapshot: snapshotOf(state) } : d
      );
      const id = nextDatasetId();
      const name = action.name || `Dataset ${state.datasets.length + 1}`;
      let fresh;
      if (action.blank) {
        const s = makeSeries('Series 1', nextColorFor([]), [['','','',''],['','','',''],['','','','']]);
        s.expanded = true;
        fresh = { ...snapshotDefaults(), series: [s], chartType: state.chartType, bar: { ...state.bar } };
      } else {
        // Deep-copy the live slice with fresh series ids so edits diverge.
        const m = new Map();
        fresh = { ...snapshotOf(state), series: rekeySeriesList(state.series.map(s => ({ ...s, rows: s.rows.map(r => ({ ...r })) })), m) };
      }
      return {
        ...state,
        ...fresh,
        datasets: [...stashed, { id, name, snapshot: null }],
        activeDatasetId: id,
      };
    }
    case 'SWITCH_DATASET': {
      if (action.id === state.activeDatasetId) return state;
      const target = state.datasets.find(d => d.id === action.id);
      if (!target || !target.snapshot) return state;
      return {
        ...state,
        ...target.snapshot,
        datasets: state.datasets.map(d => {
          if (d.id === state.activeDatasetId) return { ...d, snapshot: snapshotOf(state) };
          if (d.id === action.id) return { ...d, snapshot: null };
          return d;
        }),
        activeDatasetId: action.id,
      };
    }
    case 'RENAME_DATASET':
      return {
        ...state,
        datasets: state.datasets.map(d => d.id === action.id ? { ...d, name: action.name } : d),
      };
    case 'DELETE_DATASET': {
      if (state.datasets.length <= 1) return state; // a graph always has one dataset
      const remaining = state.datasets.filter(d => d.id !== action.id);
      if (action.id !== state.activeDatasetId) return { ...state, datasets: remaining };
      // Deleting the live tab: promote the first remaining snapshot to flat.
      const next = remaining[0];
      return {
        ...state,
        ...next.snapshot,
        datasets: remaining.map(d => d.id === next.id ? { ...d, snapshot: null } : d),
        activeDatasetId: next.id,
      };
    }

    case 'APPLY_STYLE':
      return withStyle(state, action.settings, action.profileId ?? null);

    case 'APPEND_IMPORTED_DATASETS': {
      // Stash the live tab, append the imported tabs, open the first of them.
      const added = importedDatasets(action.parsed);
      if (!added.length) return state;
      const stashed = state.datasets.map(d =>
        d.id === state.activeDatasetId ? { ...d, snapshot: snapshotOf(state) } : d
      );
      const first = added[0];
      return {
        ...state,
        ...first.snapshot,
        datasets: [...stashed, { ...first, snapshot: null }, ...added.slice(1)],
        activeDatasetId: first.id,
      };
    }

    case 'LOAD_STATE':
      return action.state;
    default:
      return state;
  }
}

const StoreContext = createContext(null);

export function StoreProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const set = useCallback((key, value) => dispatch({ type: 'SET', key, value }), []);
  const setMany = useCallback((patch) => dispatch({ type: 'SET_MANY', patch }), []);
  return (
    <StoreContext.Provider value={{ state, dispatch, set, setMany }}>
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  return useContext(StoreContext);
}