import Papa from 'papaparse';
import { tableFromGrid } from './table';

// ── Whole-graph import ───────────────────────────────────────────────────────
// One paste → a complete graph: any number of datasets (tabs), each split
// into series, with titles, axis labels/units, scales, ranges and chart type.
//
// Three layers, all optional, so plain CSVs still work:
//   1. DIRECTIVE LINES  "#key: value"  — graph settings. "#dataset: Name"
//      starts a new dataset; directives before the first one are defaults
//      for every dataset. Any other "#..." line is a comment.
//   2. HEADER ROW  — columns matched by name in any order:
//      X, X-err, Y, Y-err, Label (text on single points — never a grouping
//      unless the caller passes labelAs: 'series'), Set/Series (splits rows
//      into series), Dataset (splits into datasets/tabs).
//   3. WIDE TABLES — "Time, A, A-err, B" (an x column and one column per
//      series) become one series per column; "<name>-err" columns pair up.
// Header-less rows map positionally: x,y · x,y,±y · x,±x,y,±y (+ text label).
//
// The format guide for LLMs lives in llmFormatGuide.js — keep them in sync.

const ALIASES = {
  x:       ['x', 'xval', 'xvalue', 'time', 't', 'independent', 'category', 'categories', 'cat'],
  xerr:    ['xerr', 'xerror', 'dx', 'errx', 'xuncertainty', 'xunc', 'xe', 'xsigma'],
  y:       ['y', 'yval', 'yvalue', 'value', 'val', 'dependent'],
  yerr:    ['yerr', 'yerror', 'dy', 'erry', 'err', 'error', 'uncertainty', 'unc', 'sigma', 'ye', 'ysigma'],
  label:   ['label', 'labels', 'pointlabel', 'note', 'tag', 'annotation', 'part', 'segment'],
  series:  ['set', 'series', 'seriesname', 'group', 'trace', 'run', 'legend', 'dataseries'],
  dataset: ['dataset', 'datasetname', 'graph', 'plot', 'panel', 'tab'],
};

const ERR_SUFFIX = /(?:[\s_-]*(?:err|error|sigma|sd|std|unc|uncertainty|±))$/i;

export const FIT_VALUES = ['none', 'linear', 'quadratic', 'cubic', 'power', 'exponential', 'inverse'];
export const SHAPE_VALUES = ['circle', 'rect', 'triangle', 'cross', 'crossRot', 'star', 'dash'];

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z]/g, '');
const isNum = (s) => /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(String(s ?? '').trim());
const clean = (s) => String(s ?? '').trim();

/** "Time (s)" → { name: 'Time', unit: 's' } · "Altitude [m]" likewise. */
export function splitUnit(text) {
  const t = clean(text);
  const m = t.match(/^(.*?)\s*[([]\s*([^)\]]*)\s*[)\]]\s*$/);
  return m ? { name: m[1].trim(), unit: m[2].trim() } : { name: t, unit: '' };
}

function fieldFor(header) {
  const n = norm(splitUnit(header).name);
  if (!n) return null;
  for (const [field, list] of Object.entries(ALIASES)) if (list.includes(n)) return field;
  return null;
}

// ── Directives ───────────────────────────────────────────────────────────────
// "#key: value" (or "#key = value"). "##" lines are always comments.
const DIRECTIVE = /^#(?!#)\s*([A-Za-z][A-Za-z _-]*?)\s*[:=]\s*(.*)$/;

const truthy = (v) => /^(on|yes|true|1|show|enabled?)$/i.test(clean(v));

function parseAxis(value) {
  // "Time | s", "Time (s)", or just "Time"
  const [a, b] = String(value).split('|');
  if (b !== undefined) return { label: clean(a), unit: clean(b) };
  const { name, unit } = splitUnit(value);
  return { label: name, unit };
}

function parseRange(value) {
  const parts = String(value).split(/[,;]|\s+to\s+|\.\.|\s+/).map(clean).filter((p, i, arr) => p !== '' || arr.length === 2);
  const [lo = '', hi = ''] = parts;
  return [isNum(lo) ? lo : null, isNum(hi) ? hi : null];
}

function parseSeriesMap(value) {
  // "All sensors = #db6e42"  →  ['All sensors', '#db6e42']
  const i = String(value).lastIndexOf('=');
  if (i === -1) return null;
  return [clean(value.slice(0, i)), clean(value.slice(i + 1))];
}

/** Apply one directive to a settings object. Returns a warning string or null. */
function applyDirective(settings, rawKey, value) {
  const key = norm(rawKey);
  const v = clean(value);
  switch (key) {
    case 'title': case 'header': case 'heading': settings.chartTitle = v; return null;
    case 'subtitle': case 'subheader': case 'subheading': case 'description': case 'caption':
      settings.chartSubtitle = v; return null;
    case 'x': case 'xaxis': { const a = parseAxis(v); settings.xLabel = a.label; settings.xUnit = a.unit; return null; }
    case 'y': case 'yaxis': { const a = parseAxis(v); settings.yLabel = a.label; settings.yUnit = a.unit; return null; }
    case 'xlabel': settings.xLabel = v; return null;
    case 'ylabel': settings.yLabel = v; return null;
    case 'xunit': settings.xUnit = v; return null;
    case 'yunit': settings.yUnit = v; return null;
    case 'xscale': case 'yscale': {
      const val = /^log/i.test(v) ? 'logarithmic' : 'linear';
      settings[key === 'xscale' ? 'xScaleType' : 'yScaleType'] = val; return null;
    }
    case 'xrange': { [settings.xMin, settings.xMax] = parseRange(v); return null; }
    case 'yrange': { [settings.yMin, settings.yMax] = parseRange(v); return null; }
    case 'xmin': settings.xMin = isNum(v) ? v : null; return null;
    case 'xmax': settings.xMax = isNum(v) ? v : null; return null;
    case 'ymin': settings.yMin = isNum(v) ? v : null; return null;
    case 'ymax': settings.yMax = isNum(v) ? v : null; return null;
    case 'chart': case 'type': case 'charttype': {
      const t = v.toLowerCase();
      if (/^(line|lines|connected)/.test(t)) settings.chartType = 'line';
      else if (/^(scatter|points?|dots?)/.test(t)) settings.chartType = 'scatter';
      else if (/^(bars?|column)/.test(t)) settings.chartType = 'bar';
      else if (/^table/.test(t)) settings.chartType = 'table';
      else return `unknown chart type "${v}" (use line, scatter, bar or table)`;
      return null;
    }
    case 'fit': {
      const f = v.toLowerCase();
      if (!FIT_VALUES.includes(f)) return `unknown fit "${v}" (use ${FIT_VALUES.join(', ')})`;
      settings.fitType = f; return null;
    }
    case 'labels': case 'pointlabels': settings.pointLabels = truthy(v); return null;
    case 'axisbreak': settings.xyAxisBreak = truthy(v); return null;
    case 'xtickunit': settings.xTickUnit = truthy(v); return null;
    case 'ytickunit': settings.yTickUnit = truthy(v); return null;
    case 'color': case 'colour': {
      const m = parseSeriesMap(v);
      if (!m || !/^#?[0-9a-f]{6}$/i.test(m[1])) return `could not read color "${v}" (use: Series name = #rrggbb)`;
      settings.colors = { ...(settings.colors || {}), [m[0]]: m[1].startsWith('#') ? m[1] : '#' + m[1] };
      return null;
    }
    case 'shape': case 'marker': {
      const m = parseSeriesMap(v);
      const shape = m && SHAPE_VALUES.find(s => s.toLowerCase() === m[1].toLowerCase());
      if (!shape) return `could not read shape "${v}" (use: Series name = ${SHAPE_VALUES.join('|')})`;
      settings.shapes = { ...(settings.shapes || {}), [m[0]]: shape };
      return null;
    }
    case 'errors': case 'errorbars': case 'error': {
      const e = v.toLowerCase();
      if (!['auto', 'bars', 'band', 'off'].includes(e)) return `unknown error display "${v}" (use auto, bars, band or off)`;
      settings.errorBars = e; return null;
    }
    case 'draw': case 'drawas': {
      // "#draw: line" (every series) or "#draw: Fable 5 = both" (one series)
      const ok = ['auto', 'points', 'line', 'both'];
      const m = parseSeriesMap(v);
      const val = (m ? m[1] : v).toLowerCase().replace('points + line', 'both');
      if (!ok.includes(val)) return `could not read draw mode "${v}" (use auto, points, line or both)`;
      if (m) settings.draws = { ...(settings.draws || {}), [m[0]]: val };
      else settings.drawAll = val;
      return null;
    }
    case 'style': case 'linestyle': case 'dash': {
      // "#style: Truth = dashed"
      const m = parseSeriesMap(v);
      const val = m && m[1].toLowerCase();
      if (!m || !['solid', 'dashed', 'dotted'].includes(val)) return `could not read line style "${v}" (use: Series name = solid|dashed|dotted)`;
      settings.styles = { ...(settings.styles || {}), [m[0]]: val };
      return null;
    }
    case 'line': case 'lineshape': case 'step': case 'stepped': {
      // "#line: step" (every series) · "#line: Fable 5.2 = step" · "#step: A, B"
      if (key === 'step' || key === 'stepped') {
        settings.stepList = [...(settings.stepList || []), ...v.split(/[,;]/).map(clean).filter(Boolean)];
        return null;
      }
      const m = parseSeriesMap(v);
      const val = (m ? m[1] : v).toLowerCase();
      if (!['straight', 'step'].includes(val)) return `could not read line shape "${v}" (use straight or step)`;
      if (m) settings.shapesLine = { ...(settings.shapesLine || {}), [m[0]]: val };
      else settings.lineAll = val;
      return null;
    }
    case 'bars': case 'barmode': {
      const m = v.toLowerCase();
      if (!['grouped', 'stacked'].includes(m)) return `use "#bars: grouped" or "#bars: stacked"`;
      settings.bar = { ...(settings.bar || {}), groupMode: m }; return null;
    }
    case 'orientation': {
      const m = v.toLowerCase();
      if (!['vertical', 'horizontal'].includes(m)) return `use "#orientation: vertical" or "#orientation: horizontal"`;
      settings.bar = { ...(settings.bar || {}), orientation: m }; return null;
    }
    case 'values': case 'valuelabels': settings.bar = { ...(settings.bar || {}), valueLabels: truthy(v) }; return null;
    case 'barcolors': case 'colorby': {
      const m = v.toLowerCase();
      if (!['series', 'category'].includes(m)) return `use "#barcolors: series" or "#barcolors: category"`;
      settings.bar = { ...(settings.bar || {}), colorMode: m }; return null;
    }
    // table options
    case 'highlight': settings.tableHighlight = v; return null;
    case 'best': {
      const m = v.toLowerCase();
      const map = { max: 'max', higher: 'max', high: 'max', min: 'min', lower: 'min', low: 'min', off: 'off', none: 'off' };
      if (!map[m]) return `use "#best: higher", "#best: lower" or "#best: off"`;
      settings.tableBest = map[m]; return null;
    }
    case 'accent': {
      if (!/^#?[0-9a-f]{6}$/i.test(v)) return `accent must be a hex color like #db6e42`;
      settings.tableAccent = v.startsWith('#') ? v : '#' + v; return null;
    }
    case 'lines': case 'grid': {
      const m = v.toLowerCase();
      if (!/^(full|rows)/.test(m)) return `use "#lines: full" or "#lines: rows"`;
      settings.tableGrid = m.startsWith('rows') ? 'rows' : 'full'; return null;
    }
    case 'xstep': case 'ystep': {
      if (!isNum(v) || parseFloat(v) <= 0) return `tick step must be a positive number, got "${v}"`;
      settings[key === 'xstep' ? 'xStep' : 'yStep'] = v; return null;
    }
    case 'ontop': case 'top': case 'front': {
      settings.onTop = [...(settings.onTop || []), ...v.split(/[,;]/).map(clean).filter(Boolean)];
      return null;
    }
    case 'hide': case 'hidden': {
      settings.hidden = [...(settings.hidden || []), ...v.split(/[,;]/).map(clean).filter(Boolean)];
      return null;
    }
    case 'legend': {
      const pos = v.toLowerCase();
      const ok = ['top', 'bottom', 'top-right', 'bottom-right', 'bottom-left', 'top-left', 'hidden'];
      if (!ok.includes(pos)) return `unknown legend position "${v}"`;
      settings.legendPosition = pos; return null;
    }
    default:
      return `ignored unknown setting "#${rawKey}"`;
  }
}

// ── Table → series ───────────────────────────────────────────────────────────
function cellsOf(lines) {
  if (!lines.length) return [];
  const res = Papa.parse(lines.join('\n'), { skipEmptyLines: 'greedy' });
  return res.data.map(r => r.map(clean));
}

function looksLikeHeader(cells) {
  const nonEmpty = cells.filter(c => c !== '');
  return nonEmpty.length > 0 && nonEmpty.some(c => !isNum(c));
}

const row = (x, xerr, y, yerr, label) => ({ x, xerr: xerr || '', y, yerr: yerr || '', label: label || '' });

/**
 * Turn one block's cells into { groups: Map(dataset → Map(series → rows)),
 * guessedAxes } using the header (or a fallback header from a previous block).
 */
function tableToGroups(cells, inheritedHeader, opts = {}) {
  let header = null;
  let body = cells;
  // Bars: the category column is text, so a row is a header when its VALUE
  // column (2nd cell) isn't a number, or when it names a known column.
  const isHeader = opts.bar
    ? (r) => r.length > 1 && (!isNum(r[1]) || r.some(c => fieldFor(c)))
    : looksLikeHeader;
  const okX = opts.bar ? (x) => clean(x) !== '' : isNum;
  if (cells.length && isHeader(cells[0])) { header = cells[0]; body = cells.slice(1); }
  else if (inheritedHeader) header = inheritedHeader;

  const groups = new Map(); // datasetKey → Map(seriesName → rows[])
  const add = (ds, se, r) => {
    if (!groups.has(ds)) groups.set(ds, new Map());
    const g = groups.get(ds);
    if (!g.has(se)) g.set(se, []);
    g.get(se).push(r);
  };
  const axes = {};

  if (!header) {
    // Positional: numeric prefix + optional trailing text label.
    body.forEach(cells => {
      if (opts.bar) {
        // category, value[, ±err][, part]
        if (cells.length < 2 || !okX(cells[0]) || !isNum(cells[1])) return;
        add('', '', row(cells[0], '', cells[1], isNum(cells[2]) ? cells[2] : '', isNum(cells[2]) ? cells[3] : cells[2]));
        return;
      }
      const nums = [];
      let k = 0;
      while (k < cells.length && (isNum(cells[k]) || cells[k] === '')) { if (cells[k] !== '') nums.push(cells[k]); k++; }
      const label = cells.slice(k).filter(Boolean).join(' ');
      if (nums.length < 2) return;
      if (nums.length === 2) add('', '', row(nums[0], '', nums[1], '', label));
      else if (nums.length === 3) add('', '', row(nums[0], '', nums[1], nums[2], label));
      else add('', '', row(nums[0], nums[1], nums[2], nums[3], label));
    });
    return { groups, header: null, axes, labelInfo: { present: false } };
  }

  // Map columns by name.
  const col = {};
  header.forEach((h, i) => {
    const f = fieldFor(h);
    if (f && col[f] === undefined) col[f] = i;
  });

  // Label = text on individual points ("med", "high"), never a grouping,
  // unless the person flips the import dialog's switch (opts.labelAs ===
  // 'series'). We only REPORT when it looks like a grouping column (a few
  // names repeated on every row) so the dialog can suggest the switch.
  const labelInfo = { present: false, looksLikeGroups: false, distinct: 0 };
  if (col.series === undefined && col.label !== undefined) {
    const vals = body.map(c => c[col.label] ?? '');
    const distinct = new Set(vals.filter(Boolean));
    labelInfo.present = true;
    labelInfo.distinct = distinct.size;
    labelInfo.looksLikeGroups = vals.length > 0 && !vals.includes('') &&
      distinct.size > 1 && distinct.size <= 50 && vals.length >= distinct.size * 5;
    if (opts.labelAs === 'series') {
      col.series = col.label;
      delete col.label;
    }
  }

  const xName = splitUnit(header[col.x ?? 0]);
  if (norm(xName.name) !== 'x' && xName.name) { axes.xLabel = xName.name; axes.xUnit = xName.unit; }

  // No column literally called y? Look at the remaining columns: pair up
  // "<name>-err" columns with their base, and if only ONE value column is
  // left, it is y (long format, e.g. "Time, Altitude, Altitude-err, Series").
  const xIdx = col.x ?? 0;
  const errOf = new Map();
  let seriesCols = [];
  if (col.y === undefined) {
    const used = new Set([xIdx, col.xerr, col.yerr, col.label, col.series, col.dataset].filter(i => i !== undefined));
    header.forEach((h, i) => {
      const hn = splitUnit(h).name;
      if (used.has(i) || !ERR_SUFFIX.test(hn)) return;
      const base = norm(hn.replace(ERR_SUFFIX, ''));
      const target = header.findIndex((h2, j) => {
        const n2 = splitUnit(h2).name;
        return j !== i && !used.has(j) && !ERR_SUFFIX.test(n2) && norm(n2) === base;
      });
      if (target !== -1) { errOf.set(target, i); used.add(i); }
    });
    seriesCols = header.map((_, i) => i).filter(i => !used.has(i) && header[i] !== '');
    if (seriesCols.length === 1) {
      col.y = seriesCols[0];
      if (col.yerr === undefined && errOf.has(col.y)) col.yerr = errOf.get(col.y);
    }
  }

  // "<y name>-err" (e.g. "Value-err", "Altitude sigma") is y's error column
  // even when that name isn't one of the fixed aliases.
  if (col.y !== undefined && col.yerr === undefined) {
    const yn = norm(splitUnit(header[col.y]).name);
    const e = header.findIndex((h, i) => i !== col.y && ERR_SUFFIX.test(splitUnit(h).name)
      && norm(splitUnit(h).name.replace(ERR_SUFFIX, '')) === yn);
    if (e !== -1) col.yerr = e;
  }

  if (col.y !== undefined) {
    // LONG format: one y column; Series / Dataset columns split rows.
    if (col.x === undefined) col.x = header.findIndex((_, i) => !Object.values(col).includes(i));
    const yName = splitUnit(header[col.y]);
    if (norm(yName.name) !== 'y' && yName.name) { axes.yLabel = yName.name; axes.yUnit = yName.unit; }
    body.forEach(c => {
      const x = c[col.x], y = c[col.y];
      if (!okX(x) || !isNum(y)) return;
      const pick = (f) => (col[f] !== undefined && isNum(c[col[f]]) ? c[col[f]] : '');
      add(col.dataset !== undefined ? c[col.dataset] : '',
          col.series !== undefined ? c[col.series] : '',
          row(x, pick('xerr'), y, pick('yerr'), col.label !== undefined ? c[col.label] : ''));
    });
    return { groups, header, axes, labelInfo };
  }

  // WIDE format: an x column, then one column per series (+ "<name>-err").
  body.forEach(c => {
    const x = c[xIdx];
    if (!okX(x)) return;
    const xe = col.xerr !== undefined && isNum(c[col.xerr]) ? c[col.xerr] : '';
    seriesCols.forEach(i => {
      if (!isNum(c[i])) return;
      const e = errOf.has(i) && isNum(c[errOf.get(i)]) ? c[errOf.get(i)] : '';
      add(col.dataset !== undefined ? c[col.dataset] : '', splitUnit(header[i]).name || `Column ${i + 1}`,
          row(x, xe, c[i], e, col.label !== undefined ? c[col.label] : ''));
    });
  });
  return { groups, header, axes, labelInfo };
}

/**
 * parseGraphText — the whole-graph importer.
 * @returns {{ datasets: Array<{name, settings, series: Array<{name, color?, shape?, visible, fitType, rows}>}>,
 *            warnings: string[], graph: {legendPosition?} }}
 */
export function parseGraphText(text, opts = {}) {
  const warnings = [];
  const defaults = {};
  const blocks = [];
  let cur = null;

  String(text ?? '').split(/\r?\n/).forEach((line, ln) => {
    const t = line.trim();
    if (t.startsWith('#')) {
      const m = t.match(DIRECTIVE);
      if (!m) return; // plain comment
      if (norm(m[1]) === 'dataset' || norm(m[1]) === 'graph' || norm(m[1]) === 'tab') {
        cur = { name: clean(m[2]), settings: {}, lines: [] };
        blocks.push(cur);
        return;
      }
      const w = applyDirective(cur ? cur.settings : defaults, m[1], m[2]);
      if (w) warnings.push(`line ${ln + 1}: ${w}`);
      return;
    }
    if (!t) return;
    if (!cur) { cur = { name: '', settings: {}, lines: [] }; blocks.push(cur); }
    cur.lines.push(line);
  });

  const datasets = [];
  let lastHeader = null;
  // Summed over all blocks: is there a Label column (and no Series/Set
  // column) that the dialog could offer to split on?
  const labelColumn = { present: false, looksLikeGroups: false };
  blocks.forEach(b => {
    const cells = cellsOf(b.lines);
    // Table blocks: first row = columns, first column = rows (see lib/table.js)
    if ((b.settings.chartType || defaults.chartType) === 'table') {
      const base = { ...defaults, ...b.settings };
      const table = tableFromGrid(cells);
      if (!table) { warnings.push(`table "${b.name || datasets.length + 1}": needs a header row and at least one row`); return; }
      if (base.tableBest) table.best = base.tableBest;
      if (base.tableAccent) table.accent = base.tableAccent;
      if (base.tableGrid) table.grid = base.tableGrid;
      if (base.tableHighlight) {
        const col = table.columns.find(c => c.name.toLowerCase() === String(base.tableHighlight).toLowerCase());
        if (col) table.highlight = col.id; else warnings.push(`#highlight: no column named "${base.tableHighlight}"`);
      }
      const settings = { chartType: 'table', table };
      ['chartTitle', 'chartSubtitle'].forEach(k => { if (base[k]) settings[k] = base[k]; });
      datasets.push({ name: b.name || base.chartTitle || `Table ${datasets.length + 1}`, settings, series: [] });
      return;
    }
    const isBar = (b.settings.chartType || defaults.chartType) === 'bar';
    const { groups, header, axes, labelInfo } = tableToGroups(cells, lastHeader, { ...opts, bar: isBar });
    if (labelInfo?.present) {
      labelColumn.present = true;
      labelColumn.looksLikeGroups ||= labelInfo.looksLikeGroups;
    }
    if (header) lastHeader = header;
    const base = { ...axes, ...defaults, ...b.settings };
    if (groups.size === 0) {
      if (b.lines.length) warnings.push(`dataset "${b.name || datasets.length + 1}": no numeric rows found`);
      return;
    }
    groups.forEach((seriesMap, dsKey) => {
      const name = dsKey ? (b.name ? `${b.name} · ${dsKey}` : dsKey) : (b.name || `Dataset ${datasets.length + 1}`);
      const series = [];
      seriesMap.forEach((rows, sName) => {
        const sn = sName || (seriesMap.size === 1 && base.yLabel ? base.yLabel : `Series ${series.length + 1}`);
        series.push({
          name: sn,
          color: base.colors?.[sn] || null,
          shape: base.shapes?.[sn] || null,
          drawAs: base.draws?.[sn] || base.drawAll || 'auto',
          lineStyle: base.styles?.[sn] || 'solid',
          lineShape: base.shapesLine?.[sn] || ((base.stepList || []).includes(sn) ? 'step' : base.lineAll || 'straight'),
          onTop: (base.onTop || []).includes(sn),
          visible: !(base.hidden || []).includes(sn),
          fitType: base.fitType || 'none',
          rows,
        });
      });
      // Line charts for time-series-like data (sorted x, plenty of points);
      // points for everything else. An explicit #chart wins.
      const autoType = !isBar && series.every(s => s.rows.length >= 20 && s.rows.every((r, i, a) => i === 0 || parseFloat(r.x) >= parseFloat(a[i - 1].x)))
        ? 'line' : 'scatter';
      const settings = { chartType: autoType, ...base };
      delete settings.colors; delete settings.shapes; delete settings.draws; delete settings.drawAll; delete settings.styles; delete settings.onTop; delete settings.shapesLine; delete settings.lineAll; delete settings.stepList; delete settings.hidden; delete settings.fitType; delete settings.legendPosition;
      datasets.push({ name, settings, series });
    });
  });

  const legendPosition = defaults.legendPosition || blocks.find(b => b.settings.legendPosition)?.settings.legendPosition;
  return { datasets, warnings, labelColumn, graph: legendPosition ? { legendPosition } : {} };
}

/** Short human summary for the import dialog preview. */
export function summarizeImport(parsed) {
  return parsed.datasets.map(d => ({
    name: d.name,
    title: d.settings.chartTitle || '',
    subtitle: d.settings.chartSubtitle || '',
    axes: `${d.settings.xLabel || 'x'}${d.settings.xUnit ? ` (${d.settings.xUnit})` : ''} → ${d.settings.yLabel || 'y'}${d.settings.yUnit ? ` (${d.settings.yUnit})` : ''}`,
    chartType: d.settings.chartType,
    series: d.settings.chartType === 'table'
      ? d.settings.table.columns.map(c => ({ name: c.name, n: d.settings.table.rows.length, hasErr: false }))
      : d.series.map(s => ({ name: s.name, n: s.rows.length, hasErr: s.rows.some(r => r.yerr !== '' || r.xerr !== '') })),
  }));
}
