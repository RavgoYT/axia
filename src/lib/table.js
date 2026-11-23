// ── Tables ───────────────────────────────────────────────────────────────────
// A dataset with chartType 'table' draws `state.table` instead of a chart:
// a clean comparison grid (row title + subtitle, value + note cells, a
// highlighted column, best-in-row emphasis). One model feeds the on-screen
// editor (TablePanel), the canvas renderer (PNG/PDF/clipboard), CSV/Excel and
// the HTML export, so they never disagree.
//
// table = {
//   corner: '',                       // text in the top-left header cell
//   columns: [{ id, name }],
//   rows: [{ id, title, subtitle, cells: { [colId]: { value, note } } }],
//   highlight: colId | null,          // outlined + tinted column
//   best: 'max' | 'min' | 'off',      // bold + tint the best value per row
//   accent: '#db6e42',                // highlight color
//   grid: 'full' | 'rows',            // all cell borders, or row rules only
// }

let _tid = 0;
export const newTableId = (p = 't') => `${p}${Date.now().toString(36)}${(_tid++).toString(36)}`;

export function defaultTable() {
  const cols = [{ id: newTableId('c'), name: 'Model A' }, { id: newTableId('c'), name: 'Model B' }, { id: newTableId('c'), name: 'Model C' }];
  const cell = (value, note = '') => ({ value, note });
  const row = (title, subtitle, vals) => ({
    id: newTableId('r'), title, subtitle,
    cells: Object.fromEntries(cols.map((c, i) => [c.id, cell(...[].concat(vals[i]))])),
  });
  return {
    corner: '',
    columns: cols,
    rows: [
      row('Accuracy', 'Validation set', ['81.0%', '71.8%', '69.4%']),
      row('Speed', 'Samples per second', ['1,240', '1,910', '860']),
      row('Robustness', 'Shifted data', [['74.2%', 'with augmentation'], ['70.1%', 'with augmentation'], '—']),
    ],
    highlight: cols[0].id,
    best: 'max',
    accent: '#db6e42',
    grid: 'full',
  };
}

/** "67.7% (with tools)" → { value: '67.7%', note: 'with tools' } */
export function parseCellText(text) {
  const t = String(text ?? '').trim();
  const m = t.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
  if (m && m[1] !== '') return { value: m[1].trim(), note: m[2].trim() };
  return { value: t, note: '' };
}
export const cellText = (c) => (c?.note ? `${c.value} (${c.note})` : (c?.value ?? ''));

/** Numeric reading of a cell for best-in-row: "1,846" → 1846, "66.4%" → 66.4, "—" → null. */
export function numberOf(value) {
  const t = String(value ?? '').replace(/[,\s%$€£¥]/g, '').replace(/^[^\d.+-]+/, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i.test(t)) return null;
  const n = parseFloat(t);
  return isFinite(n) ? n : null;
}

/** Which cells are the best in their row (ties all count). */
export function computeTable(table) {
  const t = table || defaultTable();
  const rows = t.rows.map(r => {
    const nums = t.columns.map(c => numberOf(r.cells?.[c.id]?.value));
    let bestSet = new Set();
    if (t.best !== 'off') {
      const valid = nums.filter(n => n !== null);
      if (valid.length > 1) {
        const target = t.best === 'min' ? Math.min(...valid) : Math.max(...valid);
        t.columns.forEach((c, i) => { if (nums[i] === target) bestSet.add(c.id); });
      }
    }
    return { ...r, best: bestSet };
  });
  return { ...t, rows };
}

// ── Colors ───────────────────────────────────────────────────────────────────
const hexRgb = (h) => {
  const s = String(h || '#000').replace('#', '');
  const f = s.length === 3 ? s.split('').map(c => c + c).join('') : s.slice(0, 6);
  return [0, 2, 4].map(i => parseInt(f.slice(i, i + 2), 16) || 0);
};
const toHex = (rgb) => '#' + rgb.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => { const A = hexRgb(a), B = hexRgb(b); return toHex(A.map((v, i) => v + (B[i] - v) * t)); };
const lum = (h) => { const [r, g, b] = hexRgb(h); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };

/** Palette for a table on a given background, from the graph's colors. */
export function tableColors(bg, label, accent) {
  const dark = lum(bg) < 0.5;
  const ink = dark ? '#ecebe6' : '#1d1c1a';
  return {
    bg, ink,
    muted: label || (dark ? '#a3a39e' : '#5d5c58'),
    rule: mix(bg, ink, dark ? 0.55 : 0.85),
    accent: accent || '#db6e42',
    accentTint: mix(bg, accent || '#db6e42', dark ? 0.32 : 0.34),
    bestTint: mix(bg, ink, dark ? 0.16 : 0.13),
  };
}

// ── Spreadsheet / CSV → table ────────────────────────────────────────────────
const SUBTITLE_HEADERS = ['subtitle', 'sub', 'detail', 'details', 'description', 'benchmark', 'source', 'notes', 'note'];

/**
 * First row = column names (its first cell is the corner text). First column
 * = row titles. A second column named Subtitle / Benchmark / Detail… becomes
 * the gray line under each row title. Cells may carry "(note)".
 */
export function tableFromGrid(grid) {
  const rows = (grid || []).map(r => r.map(c => String(c ?? '').trim())).filter(r => r.some(c => c !== ''));
  if (rows.length < 2 || rows[0].length < 2) return null;
  const head = rows[0];
  const hasSub = head.length > 2 && SUBTITLE_HEADERS.includes(head[1].toLowerCase().replace(/[^a-z]/g, ''));
  const start = hasSub ? 2 : 1;
  const columns = head.slice(start).map(name => ({ id: newTableId('c'), name }));
  return {
    ...defaultTable(),
    corner: head[0] && !/^(row|rows|name|metric|category)$/i.test(head[0]) ? head[0] : '',
    columns,
    rows: rows.slice(1).map(r => ({
      id: newTableId('r'),
      title: r[0] || '',
      subtitle: hasSub ? (r[1] || '') : '',
      cells: Object.fromEntries(columns.map((c, i) => [c.id, parseCellText(r[start + i] ?? '')])),
    })),
    highlight: null,
  };
}

/** Tab/CSV text (what Excel and Google Sheets put on the clipboard) → grid. */
export function gridFromText(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n').filter(l => l.trim() !== '');
  const tabs = lines.some(l => l.includes('\t'));
  if (tabs) return lines.map(l => l.split('\t'));
  // simple CSV with quotes
  return lines.map(l => {
    const out = []; let cur = ''; let q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',' || ch === ';') { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  });
}

/**
 * Pivot another dataset into a table: each distinct x (category) becomes a
 * row, each series a column, y the value and ±y the note.
 */
export function tableFromSlice(slice) {
  const series = (slice?.series || []).filter(s => s.visible !== false);
  if (!series.length) return null;
  const columns = series.map(s => ({ id: newTableId('c'), name: s.name }));
  const order = [];
  const seen = new Set();
  series.forEach(s => s.rows.forEach(r => { const k = String(r.x ?? '').trim(); if (k !== '' && !seen.has(k)) { seen.add(k); order.push(k); } }));
  const unit = slice.yUnit ? (slice.yUnit === '%' ? '%' : ` ${slice.yUnit}`) : '';
  return {
    ...defaultTable(),
    corner: slice.xLabel && slice.xLabel !== 'X axis' ? slice.xLabel : '',
    columns,
    rows: order.map(k => ({
      id: newTableId('r'),
      title: k,
      subtitle: '',
      cells: Object.fromEntries(series.map((s, i) => {
        const r = s.rows.find(rr => String(rr.x ?? '').trim() === k);
        const y = r && String(r.y ?? '').trim();
        const e = r && String(r.yerr ?? '').trim();
        return [columns[i].id, { value: y ? `${y}${unit}` : '—', note: e ? `± ${e}${unit}` : '' }];
      })),
    })),
    highlight: null,
  };
}

/** Rows of plain cells for CSV / Excel export. */
export function tableToGrid(table) {
  const t = table || defaultTable();
  const hasSub = t.rows.some(r => r.subtitle);
  const head = [t.corner || '', ...(hasSub ? ['Subtitle'] : []), ...t.columns.map(c => c.name)];
  return [head, ...t.rows.map(r => [r.title, ...(hasSub ? [r.subtitle || ''] : []), ...t.columns.map(c => cellText(r.cells?.[c.id]))])];
}

// ── Canvas renderer (exports) ────────────────────────────────────────────────
const FONT = "Inter, system-ui, -apple-system, sans-serif";

/**
 * Draw the table on its own canvas at `scale`× (for crisp exports). Sizes
 * mirror the on-screen TablePanel. Returns the canvas; `canvas._scale` tells
 * the export composer the pixel ratio.
 */
export function drawTableCanvas(table, colors, { scale = 2, base = 15 } = {}) {
  const t = computeTable(table);
  const C = colors;
  const px = (v) => v * scale;
  const fTitle = `600 ${px(base)}px ${FONT}`;
  const fSub = `400 ${px(base - 1)}px ${FONT}`;
  const fVal = (bold) => `${bold ? 700 : 400} ${px(base)}px ${FONT}`;
  const fNote = `400 ${px(base - 3)}px ${FONT}`;
  const PADX = px(18), PADY = px(16), LINE = px(base * 1.45), NOTE = px((base - 3) * 1.5);
  const meas = document.createElement('canvas').getContext('2d');
  const w = (font, s) => { meas.font = font; return meas.measureText(String(s ?? '')).width; };

  // column widths
  const headW = Math.max(px(150), w(fTitle, t.corner), ...t.rows.map(r => Math.max(w(fTitle, r.title), w(fSub, r.subtitle)))) + PADX * 2;
  const colW = t.columns.map(c => Math.max(px(110), w(fTitle, c.name), ...t.rows.map(r => {
    const cell = r.cells?.[c.id] || {};
    return Math.max(w(fVal(true), cell.value || '—'), w(fNote, cell.note));
  })) + PADX * 2);
  const hasSub = t.rows.some(r => r.subtitle);
  const headerH = PADY * 2 + LINE;
  const rowH = t.rows.map(r => {
    const anyNote = t.columns.some(c => r.cells?.[c.id]?.note);
    return PADY * 2 + Math.max(LINE + (hasSub ? LINE : 0), LINE + (anyNote ? NOTE : 0));
  });
  const W = headW + colW.reduce((a, b) => a + b, 0);
  const H = headerH + rowH.reduce((a, b) => a + b, 0);
  const lw = Math.max(1, scale);
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(W + lw * 4); cv.height = Math.ceil(H + lw * 4);
  cv._scale = scale;
  const ctx = cv.getContext('2d');
  ctx.translate(lw * 2, lw * 2);
  ctx.fillStyle = C.bg; ctx.fillRect(-lw * 2, -lw * 2, cv.width, cv.height);
  ctx.textBaseline = 'top';

  const xs = [0, headW]; colW.forEach(cw => xs.push(xs[xs.length - 1] + cw));
  const ys = [0, headerH]; rowH.forEach(rh => ys.push(ys[ys.length - 1] + rh));
  const hiIdx = t.columns.findIndex(c => c.id === t.highlight);

  // tints
  t.rows.forEach((r, ri) => t.columns.forEach((c, ci) => {
    if (!r.best.has(c.id)) return;
    ctx.fillStyle = ci === hiIdx ? C.accentTint : C.bestTint;
    ctx.fillRect(xs[ci + 1], ys[ri + 1], colW[ci], rowH[ri]);
  }));

  // rules
  ctx.strokeStyle = C.rule; ctx.lineWidth = lw;
  ctx.beginPath();
  if (t.grid === 'full') {
    ys.forEach(y => { ctx.moveTo(0, y); ctx.lineTo(W, y); });
    xs.forEach(x => { ctx.moveTo(x, 0); ctx.lineTo(x, H); });
  } else {
    ys.slice(1).forEach(y => { ctx.moveTo(0, y); ctx.lineTo(W, y); });
  }
  ctx.stroke();

  // text
  const text = (s, x, y, font, color) => { ctx.font = font; ctx.fillStyle = color; ctx.fillText(String(s ?? ''), x, y); };
  text(t.corner, PADX, PADY, fTitle, C.ink);
  t.columns.forEach((c, ci) => text(c.name, xs[ci + 1] + PADX, PADY, fTitle, C.ink));
  t.rows.forEach((r, ri) => {
    const y = ys[ri + 1] + PADY;
    text(r.title, PADX, y, fTitle, C.ink);
    if (r.subtitle) text(r.subtitle, PADX, y + LINE, fSub, C.muted);
    t.columns.forEach((c, ci) => {
      const cell = r.cells?.[c.id] || {};
      const v = cell.value === '' || cell.value === undefined ? '—' : cell.value;
      text(v, xs[ci + 1] + PADX, y, fVal(r.best.has(c.id)), C.ink);
      if (cell.note) text(cell.note, xs[ci + 1] + PADX, y + LINE, fNote, C.muted);
    });
  });

  // highlighted column outline, drawn last so it sits over the grid
  if (hiIdx >= 0) {
    const hw = Math.max(2, 1.5 * scale);
    ctx.strokeStyle = C.accent; ctx.lineWidth = hw;
    ctx.strokeRect(xs[hiIdx + 1], 0, colW[hiIdx], H);
  }
  return cv;
}

/** Static HTML for the standalone export (inline styles, no editing). */
export function tableHTML(table, colors) {
  const t = computeTable(table);
  const C = colors;
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const hi = t.highlight;
  const border = t.grid === 'full' ? `1px solid ${C.rule}` : 'none';
  const rowRule = `1px solid ${C.rule}`;
  const td = (extra = '') => `padding:16px 18px;vertical-align:top;border-left:${border};border-right:${border};border-bottom:${rowRule};${extra}`;
  const hiCol = (id) => (id === hi ? `box-shadow:inset 2px 0 0 ${C.accent},inset -2px 0 0 ${C.accent};` : '');
  let h = `<table style="border-collapse:collapse;font-family:Inter,system-ui,sans-serif;font-size:15px;color:${C.ink};background:${C.bg}">`;
  h += `<tr><th style="${td('text-align:left;font-weight:600;border-top:' + rowRule)}">${esc(t.corner)}</th>`;
  t.columns.forEach(c => { h += `<th style="${td(`text-align:left;font-weight:600;border-top:${id(c) === hi ? `2px solid ${C.accent}` : rowRule};${hiCol(c.id)}`)}">${esc(c.name)}</th>`; });
  h += '</tr>';
  t.rows.forEach((r, ri) => {
    h += `<tr><td style="${td()}"><div style="font-weight:600">${esc(r.title)}</div>${r.subtitle ? `<div style="color:${C.muted}">${esc(r.subtitle)}</div>` : ''}</td>`;
    t.columns.forEach(c => {
      const cell = r.cells?.[c.id] || {};
      const best = r.best.has(c.id);
      const bg = best ? `background:${c.id === hi ? C.accentTint : C.bestTint};` : '';
      const last = ri === t.rows.length - 1 && c.id === hi ? `border-bottom:2px solid ${C.accent};` : '';
      h += `<td style="${td(bg + hiCol(c.id) + last)}"><div style="font-weight:${best ? 700 : 400}">${esc(cell.value || '—')}</div>${cell.note ? `<div style="font-size:12px;color:${C.muted}">${esc(cell.note)}</div>` : ''}</td>`;
    });
    h += '</tr>';
  });
  return h + '</table>';
  function id(c) { return c.id; }
}
