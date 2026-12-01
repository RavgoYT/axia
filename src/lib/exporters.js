// ── Export & interop pipeline ────────────────────────────────────────────────
// One module owns every way a graph leaves the app:
//   composeExportCanvas — shared raster composition: title/subtitle (honoring
//     alignment + adjustable sizes) + chart + IN-IMAGE legend (series chips,
//     custom swatches, gradient ranges) + fit ISLANDS under the plot. PNG,
//     PDF, clipboard copy all draw from this single source.
//   exportPng / exportPdf / copyChartImage — raster consumers.
//   exportCsv / exportXlsx — tabular data (+ fit results sheet for XLSX).
//   encodeShareUrl / decodeShareHash — sharing: whole graph in the URL
//     fragment. v2 codec = schema-aware compaction (defaults dropped, short
//     keys, rows as numeric tuples) *then* deflate-raw — typically 3–6×
//     shorter links than deflate alone. v1 links still decode.
//   exportStandaloneHtml — one self-contained interactive .html file whose
//     text/legend colors are derived from the ACTUAL card background (the old
//     template hard-coded near-black text, which vanished on dark exports).
//
// The PDF is hand-assembled (no jsPDF dependency): a single-page PDF 1.4
// wrapping the composed canvas as an image XObject — FlateDecode raw RGB
// when CompressionStream is available (lossless, print-grade), DCTDecode
// JPEG fallback otherwise.

import * as XLSX from 'xlsx';
import { computeFit, fmt, buildBarModel, POINT_LABEL_CAP, viewStyle, isXSorted, dashFor, chartInk, axisPlan } from './math';
import { drawTableCanvas, tableColors, tableToGrid, tableHTML } from './table';
import { drawCodeCanvas, codeColors, codeFontSize, codeExtension, defaultCode } from './codeImage';
import {
  resolveChartColors, packState, STANDALONE_ACCENTS, shadesForFamily, shadesForParts, neutralShades,
  DATASET_KEYS, DEFAULT_FONT_SIZES,
} from '../store';

// ── Contrast helpers ─────────────────────────────────────────────────────────
// Everything drawn ON the chart background must pick its ink from the
// background's own luminance — never from the UI theme — so a dark chart
// exported from light mode (or vice versa) stays readable.
function relLuminance(hex) {
  const h = String(hex || '#ffffff').replace('#', '');
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  const [r, g, b] = [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16) / 255);
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
export function isDarkBg(hex) { return relLuminance(hex) < 0.35; }

// WCAG contrast ratio between two colors: 1 (same) to 21 (black on white)
function contrast(a, b) {
  const [hi, lo] = [relLuminance(a), relLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Ink set for drawing on a given background. */
function inkFor(bgHex, axisLabelHex) {
  const dark = isDarkBg(bgHex);
  const fallbackMuted = dark ? '#bfbfba' : '#666663';
  // The label color is a user pick and can end up nearly the same as the
  // background (a dark-gray label left over on a dark card made the exported
  // subtitle vanish). Under 4.5:1, the usual minimum for small text, use the
  // readable default for this background instead.
  const muted = axisLabelHex && contrast(axisLabelHex, bgHex) >= 4.5 ? axisLabelHex : fallbackMuted;
  return {
    dark,
    text:    dark ? '#fafaf7' : '#191919',                    // titles, values
    muted,                                                    // subtitle, labels, params
    faint:   dark ? 'rgba(255,255,255,0.45)' : 'rgba(25,25,25,0.45)',
    border:  dark ? 'rgba(255,255,255,0.16)' : 'rgba(25,25,25,0.14)',
    isleBg:  dark ? 'rgba(255,255,255,0.055)' : 'rgba(25,25,25,0.045)',
  };
}

// ── Legend items (shared between on-screen legend and exports) ──────────────
// In bar/category color mode the series color is meaningless (hue encodes
// the CATEGORY), so legend chips show the group's shade ROLE instead: a
// group's members share one neutral dark→light ramp indicating leader vs.
// each follower's position, rather than any single real per-category hex.
export function legendItemsFor(slice) {
  if (slice.chartType === 'table' || slice.chartType === 'code') return []; // tables carry their own headers; code has none
  const visible = slice.series.filter(s => s.visible !== false);
  if (slice.chartType !== 'bar' || slice.bar?.colorMode === 'series') {
    return visible.map(s => ({
      id: s.id, name: s.name, color: s.color,
      // dashed/dotted series get a line chip instead of a dot in every key
      dash: s.lineStyle && s.lineStyle !== 'solid' ? s.lineStyle : null,
    }));
  }
  const ids = new Set(visible.map(s => s.id));
  const roleColor = new Map(); // seriesId -> role-indicator hex
  visible.forEach(s => {
    if (s.pairWith !== null && ids.has(s.pairWith)) return; // resolved via its leader below
    const followers = visible.filter(f => f.pairWith === s.id);
    if (followers.length === 0) return;
    const members = [s, ...followers];
    const shades = neutralShades(members.length);
    members.forEach((m, i) => roleColor.set(m.id, shades[i]));
  });
  return visible.map(s => {
    const roled = roleColor.get(s.id);
    return roled
      ? { id: s.id, name: s.name, color: roled, shadeChip: true }
      : { id: s.id, name: s.name, color: s.color };
  });
}

/** Fit summaries for a slice — one entry per series with an active fit.
 *  Used by the export islands AND the standalone HTML so both render the
 *  same numbers the on-screen islands show. Empty when fitting is off. */
export function fitSummariesFor(slice) {
  if (slice.chartType === 'bar') return [];
  const out = [];
  (slice.series || []).forEach(s => {
    if (s.visible === false || !s.fitType || s.fitType === 'none') return;
    const fit = computeFit(s.rows, s.fitType);
    if (!fit.valid) return;
    const params = (fit.paramNames || []).map((nm, i) => {
      const err = fit.paramErrs?.[i];
      const v = fit.params?.[i];
      if (v === undefined || v === null) return null;
      return `${nm} ${err !== null && err !== undefined ? `${fmt(v)} ± ${fmt(err)}` : fmt(v)}`;
    }).filter(Boolean);
    params.push(`r² ${fmt(fit.r2, 5)}`);
    if (fit.redChi2 !== null && fit.redChi2 !== undefined) params.push(`χ²ᵣ ${fmt(fit.redChi2, 4)}`);
    params.push(`n = ${fit.n}`);
    if (fit.weighted !== undefined) params.push(fit.weighted ? 'WLS' : 'OLS');
    out.push({
      name: s.name,
      color: s.color,
      params: params.join('   '),
      equation: fit.equation ? fit.equation(slice.xLabel, slice.yLabel) : '',
    });
  });
  return out;
}

// ── Filename helper ──────────────────────────────────────────────────────────
function baseName(state) {
  return (state.chartTitle || 'graph').replace(/[^a-z0-9_-]/gi, '_') || 'graph';
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a); a.click();
  document.body.removeChild(a); URL.revokeObjectURL(url);
}

// ── Shared raster composition ────────────────────────────────────────────────
/**
 * composeExportCanvas — title + subtitle + live chart canvas + in-image
 * legend + fit islands on one offscreen canvas. Returns null when no chart
 * canvas is mounted (data view or /home), so callers toast instead of
 * exporting a blank.
 *
 * Layout (in canvas px, everything font-ish scaled by the live canvas's
 * device-pixel ratio so exported type matches on-screen point sizes):
 *   ┌──────────────────────────────┐
 *   │  title / subtitle (aligned)  │
 *   │  ┌────────── chart ───────┐  │
 *   │  └────────────────────────┘  │
 *   │        ● A   ● B   ▮▮ range  │   ← legend strip ('bottom') / boxed
 *   │  ┌─ fit isle ┐ ┌─ fit isle ┐ │   ← only when fits exist
 *   │  └───────────┘ └───────────┘ │
 *   └──────────────────────────────┘
 */
export function composeExportCanvas(state, theme = 'light') {
  const { chartBgColor, chartAxisLabelHex } = resolveChartColors(state, theme);
  // A table tab exports its own drawn table in place of the chart canvas.
  // …and a code tab its own drawn code panel, at the width it has on screen.
  const codeWrap = document.querySelector('#codeCanvasWrap');
  const canvas = state.chartType === 'table'
    ? drawTableCanvas(state.table, tableColors(chartBgColor, chartAxisLabelHex, state.table?.accent),
        { scale: 2, base: ((state.fontSizes || {}).axis || 12) + 3 })
    : state.chartType === 'code'
    ? ((state.code?.text || '').trim()
        ? drawCodeCanvas(state.code, codeColors(chartBgColor, chartAxisLabelHex, state.code?.accent), {
            scale: 3, fontSize: codeFontSize(state.fontSizes), minWidth: codeWrap ? codeWrap.clientWidth : 0,
          })
        : null)
    : document.querySelector('#chartCanvasWrap canvas');
  if (!canvas || !canvas.width) return null;

  const ink = inkFor(chartBgColor, chartAxisLabelHex);
  const fs = { ...DEFAULT_FONT_SIZES, ...(state.fontSizes || {}) };
  const align = state.titleAlign || 'left';

  // Device-pixel scale of the live canvas: export type sizes track the
  // user's chosen px sizes 1:1 with what they see on screen.
  const rect = canvas.getBoundingClientRect();
  const scale = canvas._scale || (rect.width > 0 ? canvas.width / rect.width : (window.devicePixelRatio || 1));
  const px = (v) => Math.round(v * scale);

  const items = legendItemsFor(state);
  const extras = (state.legendExtras || []);
  const legendPos = state.legendPosition || 'bottom';
  const showLegend = state.chartType !== 'code' && legendPos !== 'hidden' && (items.length + extras.length) > 0;
  const stripTop = legendPos === 'top';
  const floating = showLegend && legendPos !== 'bottom' && !stripTop;
  const ringInk = state.chartType !== 'bar' && (state.markerStyle || 'outlined') === 'outlined'
    ? chartInk(chartBgColor).marker : null;
  const fits = fitSummariesFor(state);

  const titleText = state.chartTitle || 'Graph';
  const subtitleText = state.chartSubtitle || '';

  const MARGIN = px(24), RADIUS = px(10);
  const titlePx = px(fs.title), subPx = px(fs.subtitle);
  const TITLE_H = Math.round(titlePx * 1.4) + (subtitleText ? Math.round(subPx * 1.6) : 0) + px(6);

  // Measure pass needs a context before the final canvas exists.
  const meas = document.createElement('canvas').getContext('2d');

  // Legend strip layout (bottom mode): wrap entries into centered lines.
  const legendFontPx = px(11.5);
  let legendLines = [];
  let LEGEND_H = 0;
  // Key "above plot": try the title band first — right of the title and
  // subtitle (left of them for right-aligned titles), sitting on the subtitle
  // line. Falls back to its own strip when it would need more than 2 lines.
  let keyInTitle = false;
  if (showLegend && stripTop && align !== 'center') {
    meas.font = `700 ${titlePx}px Inter, sans-serif`;
    let textW = meas.measureText(titleText).width;
    if (subtitleText) {
      meas.font = `italic 400 ${subPx}px 'Source Serif 4', Georgia, serif`;
      textW = Math.max(textW, meas.measureText(subtitleText).width);
    }
    const room = canvas.width - textW - px(32);
    if (room > canvas.width * 0.2) {
      const trial = layoutLegendLines(meas, items.map(it => ({ ...it, ring: ringInk })), extras, legendFontPx, room);
      if (trial.length <= 2) { legendLines = trial; keyInTitle = true; }
    }
  }
  if (showLegend && !floating && !keyInTitle) {
    legendLines = layoutLegendLines(meas, items.map(it => ({ ...it, ring: ringInk })), extras, legendFontPx, canvas.width - px(8));
    LEGEND_H = legendLines.length * Math.round(legendFontPx * 2.1) + px(6);
  }

  // Fit islands layout.
  const isleLayout = fits.length
    ? layoutFitIsles(meas, fits, canvas.width, px)
    : { height: 0, cards: [] };
  const ISLES_H = isleLayout.height ? isleLayout.height + px(10) : 0;

  const W = canvas.width + MARGIN * 2;
  const H = MARGIN * 2 + TITLE_H + canvas.height + LEGEND_H + ISLES_H;

  const off = document.createElement('canvas');
  off.width = W; off.height = H;
  const octx = off.getContext('2d');

  octx.fillStyle = chartBgColor;
  octx.beginPath();
  octx.roundRect(0, 0, W, H, RADIUS);
  octx.fill();

  // ── Title + subtitle, honoring alignment ──
  const anchorX = align === 'center' ? W / 2 : align === 'right' ? W - MARGIN : MARGIN;
  octx.textAlign = align;
  octx.textBaseline = 'alphabetic';
  octx.fillStyle = ink.text;
  octx.font = `700 ${titlePx}px Inter, sans-serif`;
  octx.fillText(titleText, anchorX, MARGIN + titlePx);
  if (subtitleText) {
    octx.fillStyle = ink.muted;
    octx.font = `italic 400 ${subPx}px 'Source Serif 4', Georgia, serif`;
    octx.fillText(subtitleText, anchorX, MARGIN + titlePx + Math.round(subPx * 1.45));
  }

  // ── Chart raster (pushed down when the key sits above the plot) ──
  const chartTop = MARGIN + TITLE_H + (stripTop ? LEGEND_H : 0);
  octx.drawImage(canvas, MARGIN, chartTop);

  // ── Legend ──
  if (showLegend) {
    if (keyInTitle) {
      const lineH = Math.round(legendFontPx * 2.1);
      // bottom line of the key centered on the subtitle (or title) line
      const lastCy = subtitleText ? MARGIN + titlePx + Math.round(subPx * 1.45) - subPx * 0.35 : MARGIN + titlePx * 0.62;
      const keyTop = lastCy - lineH * (legendLines.length - 0.5);
      if (align === 'right') drawLegendLines(octx, legendLines, MARGIN + px(4), keyTop, legendFontPx, ink, px, 'left');
      else drawLegendLines(octx, legendLines, W - MARGIN - px(4), keyTop, legendFontPx, ink, px, 'right');
    } else if (stripTop) {
      drawLegendLines(octx, legendLines, W - MARGIN - px(4), MARGIN + TITLE_H - px(2), legendFontPx, ink, px, 'right');
    } else if (!floating) {
      drawLegendLines(octx, legendLines, W / 2, chartTop + canvas.height + px(4), legendFontPx, ink, px);
    } else {
      drawLegendBox(octx, items, extras, legendPos, {
        x: MARGIN, y: chartTop, w: canvas.width, h: canvas.height,
      }, chartBgColor, ink, px);
    }
  }

  // ── Fit islands ──
  if (fits.length) {
    drawFitIsles(octx, isleLayout, MARGIN, chartTop + canvas.height + (stripTop ? 0 : LEGEND_H) + px(8), ink, px);
  }

  return off;
}

// One legend "token" = chip + text; chips are a dot (series/swatch) or a
// gradient ramp (range entries). Lines wrap greedily and center as a block.
function legendTokens(items, extras) {
  return [
    ...items.map(it => ({ kind: it.dash ? 'dash' : 'dot', dash: it.dash, ring: it.ring, color: it.color, name: it.name })),
    ...extras.map(ex => ex.kind === 'gradient'
      ? { kind: 'ramp', from: ex.from, to: ex.to, name: ex.label || 'range' }
      : { kind: 'dot', color: ex.color, name: ex.label || 'label' }),
  ];
}

function layoutLegendLines(ctx, items, extras, fontPx, maxW) {
  const GAP = fontPx * 1.6, DTG = fontPx * 0.6;
  ctx.font = `400 ${fontPx}px Inter, sans-serif`;
  const tokens = legendTokens(items, extras).map(t => {
    const chipW = t.kind === 'ramp' ? fontPx * 2.4 : t.kind === 'dash' ? fontPx * 1.9 : fontPx * 0.9;
    return { ...t, w: chipW + DTG + ctx.measureText(t.name).width, chipW };
  });
  const lines = [[]];
  let lineW = 0;
  tokens.forEach(t => {
    const addW = t.w + (lines[lines.length - 1].length ? GAP : 0);
    if (lineW + addW > maxW && lines[lines.length - 1].length) {
      lines.push([t]); lineW = t.w;
    } else {
      lines[lines.length - 1].push(t); lineW += addW;
    }
  });
  lines.forEach(line => { line.totalW = line.reduce((a, t, i) => a + t.w + (i ? GAP : 0), 0); });
  lines.GAP = GAP; lines.DTG = DTG;
  return lines;
}

function drawChip(ctx, t, x, cy, fontPx) {
  if (t.kind === 'ramp') {
    const w = t.chipW, h = fontPx * 0.75, r = h / 2;
    const g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, t.from); g.addColorStop(1, t.to);
    ctx.beginPath();
    ctx.roundRect(x, cy - h / 2, w, h, r);
    ctx.fillStyle = g;
    ctx.fill();
  } else if (t.kind === 'dash') {
    ctx.save();
    ctx.beginPath();
    ctx.strokeStyle = t.color;
    ctx.lineWidth = Math.max(2, fontPx * 0.16);
    ctx.lineCap = t.dash === 'dotted' ? 'round' : 'butt';
    const u = fontPx / 12;
    ctx.setLineDash(t.dash === 'dotted' ? [0.1, 4 * u] : [6 * u, 3.5 * u]);
    ctx.moveTo(x, cy); ctx.lineTo(x + t.chipW, cy);
    ctx.stroke();
    ctx.restore();
  } else {
    const r = t.chipW / 2;
    ctx.beginPath();
    ctx.arc(x + r, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = t.color;
    ctx.fill();
    if (t.ring) { ctx.strokeStyle = t.ring; ctx.lineWidth = Math.max(1.5, fontPx * 0.12); ctx.stroke(); }
  }
}

function drawLegendLines(ctx, lines, anchorX, top, fontPx, ink, px, align = 'center') {
  const lineH = Math.round(fontPx * 2.1);
  ctx.font = `400 ${fontPx}px Inter, sans-serif`;
  ctx.textBaseline = 'middle';
  lines.forEach((line, li) => {
    const cy = top + lineH * li + lineH / 2;
    let x = align === 'right' ? anchorX - line.totalW : align === 'left' ? anchorX : anchorX - line.totalW / 2;
    line.forEach(t => {
      drawChip(ctx, t, x, cy, fontPx);
      x += t.chipW + lines.DTG;
      ctx.fillStyle = ink.muted;
      ctx.textAlign = 'left';
      ctx.fillText(t.name, x, cy);
      x += ctx.measureText(t.name).width + lines.GAP;
    });
  });
}

function drawLegendBox(ctx, items, extras, position, chartRect, bg, ink, px) {
  const fontPx = px(11.5);
  const PAD = px(11), LINE = Math.round(fontPx * 1.75), INSET = px(14);
  ctx.font = `400 ${fontPx}px Inter, sans-serif`;
  const tokens = legendTokens(items, extras).map(t => ({
    ...t, chipW: t.kind === 'ramp' ? fontPx * 2.4 : t.kind === 'dash' ? fontPx * 1.9 : fontPx * 0.9,
  }));
  const w = Math.max(...tokens.map(t => t.chipW + fontPx * 0.6 + ctx.measureText(t.name).width)) + PAD * 2;
  const h = tokens.length * LINE + PAD * 2 - px(4);
  const right = position.includes('right');
  const bottom = position.includes('bottom');
  const x = right ? chartRect.x + chartRect.w - w - INSET : chartRect.x + INSET;
  const y = bottom ? chartRect.y + chartRect.h - h - INSET : chartRect.y + INSET;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, px(7));
  ctx.fillStyle = bg;
  ctx.globalAlpha = 0.94;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = ink.border;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.textBaseline = 'middle';
  tokens.forEach((t, i) => {
    const cy = y + PAD + i * LINE + LINE / 2 - px(3);
    drawChip(ctx, t, x + PAD, cy, fontPx);
    ctx.fillStyle = ink.muted;
    ctx.textAlign = 'left';
    ctx.fillText(t.name, x + PAD + t.chipW + fontPx * 0.6, cy);
  });
  ctx.restore();
}

// ── Fit islands (export twin of the on-screen cards) ─────────────────────────
function wrapText(ctx, text, maxW) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  words.forEach(w => {
    const trial = cur ? cur + ' ' + w : w;
    if (ctx.measureText(trial).width > maxW && cur) { lines.push(cur); cur = w; }
    else cur = trial;
  });
  if (cur) lines.push(cur);
  return lines;
}

function layoutFitIsles(ctx, fits, chartW, px) {
  const cols = Math.min(2, fits.length);
  const GAP = px(8);
  const cardW = (chartW - GAP * (cols - 1)) / cols;
  const PAD = px(12);
  const nameFont = `600 ${px(11.5)}px Inter, sans-serif`;
  const monoFont = `400 ${px(10)}px 'IBM Plex Mono', monospace`;
  const lineH = px(15);

  const cards = fits.map(f => {
    ctx.font = monoFont;
    const paramLines = wrapText(ctx, f.params, cardW - PAD * 2);
    const eqLines = f.equation ? wrapText(ctx, f.equation, cardW - PAD * 2) : [];
    const h = PAD * 2 + px(16) + (paramLines.length + eqLines.length) * lineH;
    return { f, paramLines, eqLines, h };
  });

  // Row heights: each row is as tall as its tallest card.
  const rows = [];
  for (let i = 0; i < cards.length; i += cols) rows.push(cards.slice(i, i + cols));
  let y = 0;
  rows.forEach(row => {
    const rowH = Math.max(...row.map(c => c.h));
    row.forEach((c, ci) => {
      c.x = ci * (cardW + GAP);
      c.y = y;
      c.w = cardW;
      c.rowH = rowH;
    });
    y += rowH + GAP;
  });
  return { cards, height: y ? y - GAP : 0, fonts: { nameFont, monoFont, lineH, PAD } };
}

function drawFitIsles(ctx, layout, left, top, ink, px) {
  const { cards, fonts } = layout;
  cards.forEach(c => {
    const x = left + c.x, y = top + c.y;
    ctx.beginPath();
    ctx.roundRect(x, y, c.w, c.rowH, px(8));
    ctx.fillStyle = ink.isleBg;
    ctx.fill();
    ctx.strokeStyle = ink.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    // head: dot + series name
    const PAD = fonts.PAD;
    ctx.beginPath();
    ctx.arc(x + PAD + px(4), y + PAD + px(4), px(4), 0, Math.PI * 2);
    ctx.fillStyle = c.f.color;
    ctx.fill();
    ctx.font = fonts.nameFont;
    ctx.fillStyle = ink.text;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(c.f.name, x + PAD + px(14), y + PAD + px(4));

    // body: params (muted) then equation (fainter)
    ctx.font = fonts.monoFont;
    let ty = y + PAD + px(16) + fonts.lineH / 2;
    ctx.fillStyle = ink.muted;
    c.paramLines.forEach(line => { ctx.fillText(line, x + PAD, ty); ty += fonts.lineH; });
    ctx.fillStyle = ink.faint;
    c.eqLines.forEach(line => { ctx.fillText(line, x + PAD, ty); ty += fonts.lineH; });
  });
}

// ── PNG ──────────────────────────────────────────────────────────────────────
export function exportPng(state, theme = 'light') {
  const off = composeExportCanvas(state, theme);
  if (!off) return false;
  off.toBlob(blob => downloadBlob(blob, baseName(state) + '.png'), 'image/png');
  return true;
}

// ── Clipboard copy ───────────────────────────────────────────────────────────
export async function copyChartImage(state, theme = 'light') {
  const off = composeExportCanvas(state, theme);
  if (!off) return false;
  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') return false;
  const blob = await new Promise(res => off.toBlob(res, 'image/png'));
  if (!blob) return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}

// ── PDF ──────────────────────────────────────────────────────────────────────
// Minimal single-page PDF 1.4. Layout: one image XObject painted over the
// full page via `q W 0 0 H 0 0 cm /Im0 Do Q`. Page size = canvas px / 2 in
// points, i.e. the raster lands at 144 DPI — crisp for print while keeping
// the MediaBox at a sane document size.
async function deflateZlib(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  // 'deflate' (RFC 1950 zlib wrapper) is exactly what PDF FlateDecode expects.
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function exportPdf(state, theme = 'light') {
  const off = composeExportCanvas(state, theme);
  if (!off) return false;
  const w = off.width, h = off.height;

  let imgBytes, filter;
  const rgbaData = off.getContext('2d').getImageData(0, 0, w, h).data;
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0, j = 0; i < rgbaData.length; i += 4, j += 3) {
    rgb[j] = rgbaData[i]; rgb[j + 1] = rgbaData[i + 1]; rgb[j + 2] = rgbaData[i + 2];
  }
  const flated = await deflateZlib(rgb);
  if (flated) {
    imgBytes = flated; filter = 'FlateDecode';
  } else {
    const jpegBlob = await new Promise(res => off.toBlob(res, 'image/jpeg', 0.95));
    imgBytes = new Uint8Array(await jpegBlob.arrayBuffer());
    filter = 'DCTDecode';
  }

  const pageW = (w / 2).toFixed(2), pageH = (h / 2).toFixed(2);
  const content = `q ${pageW} 0 0 ${pageH} 0 0 cm /Im0 Do Q`;

  // Byte-accurate assembly: xref offsets must point at the exact byte where
  // each "N 0 obj" begins, so the builder tracks a running position.
  const enc = new TextEncoder();
  const chunks = [];
  let pos = 0;
  const offsets = {};
  const push = (u8) => { chunks.push(u8); pos += u8.length; };
  const pushStr = (s) => push(enc.encode(s));
  const beginObj = (n, dict) => { offsets[n] = pos; pushStr(`${n} 0 obj\n${dict}\n`); };
  const endObj = () => pushStr('endobj\n');

  pushStr('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));

  beginObj(1, '<< /Type /Catalog /Pages 2 0 R >>'); endObj();
  beginObj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'); endObj();
  beginObj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`); endObj();

  offsets[4] = pos;
  pushStr(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /${filter} /Length ${imgBytes.length} >>\nstream\n`);
  push(imgBytes);
  pushStr('\nendstream\nendobj\n');

  const contentBytes = enc.encode(content);
  offsets[5] = pos;
  pushStr(`5 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
  push(contentBytes);
  pushStr('\nendstream\nendobj\n');

  const xrefPos = pos;
  let xref = 'xref\n0 6\n0000000000 65535 f \n';
  for (let n = 1; n <= 5; n++) xref += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  pushStr(xref);
  pushStr(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);

  downloadBlob(new Blob(chunks, { type: 'application/pdf' }), baseName(state) + '.pdf');
  return true;
}

// ── CSV ──────────────────────────────────────────────────────────────────────
function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportCsv(state) {
  // a code tab's "data" is its source, so it downloads as a source file
  if (state.chartType === 'code') {
    const code = { ...defaultCode(), ...(state.code || {}) };
    downloadBlob(new Blob([code.text], { type: 'text/plain' }), baseName(state) + '.' + codeExtension(code));
    return true;
  }
  if (state.chartType === 'table') {
    const lines = tableToGrid(state.table).map(r => r.map(csvEscape).join(','));
    downloadBlob(new Blob([lines.join('\n')], { type: 'text/csv' }), baseName(state) + '.csv');
    return true;
  }
  const isBar = state.chartType === 'bar';
  const header = ['series', isBar ? 'category' : 'x', 'xerr', 'y', 'yerr', 'label'];
  const lines = [header.join(',')];
  state.series.forEach(s => {
    s.rows.forEach(r => {
      if (r.x === '' && r.y === '') return; // skip fully-empty scratch rows
      lines.push([s.name, r.x, r.xerr, r.y, r.yerr, r.label || ''].map(csvEscape).join(','));
    });
  });
  downloadBlob(new Blob([lines.join('\n')], { type: 'text/csv' }), baseName(state) + '.csv');
  return true;
}

// ── XLSX ─────────────────────────────────────────────────────────────────────
function sheetNameFor(raw, used) {
  let name = String(raw).replace(/[[\]:*?/\\]/g, ' ').trim() || 'Sheet';
  name = name.slice(0, 28);
  let candidate = name, n = 2;
  while (used.has(candidate.toLowerCase())) candidate = `${name} ${n++}`.slice(0, 31);
  used.add(candidate.toLowerCase());
  return candidate;
}

export function exportXlsx(state) {
  const packed = packState(state);
  const wb = XLSX.utils.book_new();
  const used = new Set();
  const fitRows = [['dataset', 'series', 'fit type', 'parameters', 'r²', 'χ²ᵣ', 'points']];

  packed.datasets.forEach(d => {
    const slice = d.snapshot;
    if (!slice) return;
    const isBar = slice.chartType === 'bar';
    const multi = packed.datasets.length > 1;
    if (slice.chartType === 'code') {
      const aoa = [['line', 'code'], ...String(slice.code?.text || '').split('\n').map((l, i) => [i + 1, l])];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), sheetNameFor(d.name || 'Code', used));
      return;
    }
    if (slice.chartType === 'table') {
      const aoa = tableToGrid(slice.table).map(r => r.map(v => { const n = Number(String(v).replace(/,/g, '')); return String(v).trim() !== '' && isFinite(n) ? n : v; }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), sheetNameFor(d.name || 'Table', used));
      return;
    }
    slice.series.forEach(s => {
      const aoa = [[isBar ? 'category' : 'x', 'xerr', 'y', 'yerr', 'label']];
      s.rows.forEach(r => {
        if (r.x === '' && r.y === '') return;
        const maybeNum = (v) => { const n = parseFloat(v); return isFinite(n) && String(v).trim() !== '' ? n : (v ?? ''); };
        aoa.push([isBar ? r.x : maybeNum(r.x), maybeNum(r.xerr), maybeNum(r.y), maybeNum(r.yerr), r.label || '']);
      });
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      XLSX.utils.book_append_sheet(wb, ws, sheetNameFor(multi ? `${d.name} - ${s.name}` : s.name, used));

      if (!isBar && s.fitType && s.fitType !== 'none') {
        const fit = computeFit(s.rows, s.fitType);
        if (fit.valid) {
          const params = (fit.paramNames || []).map((nm, i) => {
            const err = fit.paramErrs?.[i];
            return `${nm} = ${fmt(fit.params?.[i])}${err !== null && err !== undefined ? ` ± ${fmt(err)}` : ''}`;
          }).join('; ');
          fitRows.push([d.name, s.name, s.fitType, params, fit.r2, fit.redChi2 ?? '', fit.n]);
        }
      }
    });
  });

  if (fitRows.length > 1) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(fitRows), sheetNameFor('Fit Results', used));
  }
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  downloadBlob(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), baseName(state) + '.xlsx');
  return true;
}

// ── Share URL codec ──────────────────────────────────────────────────────────
// Fragment forms (never sent to any server):
//   #g=c.<b64url(deflate-raw(compact-json))>   v2 — schema-aware compaction
//   #g=d.<b64url(deflate-raw(json))>           v1 — still decoded
//   #g=j.<b64url(json)>                        no-CompressionStream fallback
//
// The v2 compaction is where the "strong" in strong compression comes from:
// deflate can't remove information, but WE can — defaults are dropped
// entirely, long keys become 1–2 chars, and rows collapse from
// {"x":"50","xerr":"","y":"2.5","yerr":"0.2","label":""} (48 chars) to
// [50,0,2.5,.2]-style numeric tuples. Deflate then squeezes what's left.
// Measured on the sample graph this takes the fragment from ~1.5k chars to
// ~350 — and the ratio improves as graphs grow.

function bytesToB64Url(bytes) {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64UrlToBytes(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Short-key dictionaries. Only fields that DIFFER from defaults are emitted;
// decode expands keys and lets store.rekeySeries backfill everything else.
const GRAPH_KEYMAP = {
  chartBgColor: 'bg', chartLineHex: 'ln', chartAxisLabelHex: 'lb',
  chartGridThickness: 'gt', titleAlign: 'ta', fontSizes: 'fz',
  legendPosition: 'lp', legendExtras: 'le', viewMode: 'vm', markerStyle: 'ms',
};
const SLICE_KEYMAP = {
  chartTitle: 't', chartSubtitle: 'st',
  xLabel: 'xl', yLabel: 'yl', xUnit: 'xu', yUnit: 'yu',
  xTickUnit: 'xt', yTickUnit: 'yt',
  xScaleType: 'xs', yScaleType: 'ys',
  xMin: 'x0', xMax: 'x1', yMin: 'y0', yMax: 'y1',
  xyAxisBreak: 'ab', chartType: 'ct', bar: 'b', pointLabels: 'pl', errorBars: 'eb', xStep: 'xp', yStep: 'yp',
};
const invert = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [v, k]));
const GRAPH_KEYMAP_INV = invert(GRAPH_KEYMAP);
const SLICE_KEYMAP_INV = invert(SLICE_KEYMAP);

const deepEq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// A cell round-trips as a number iff String(Number(v)) === trimmed input —
// otherwise keep the exact string (leading zeros, category names, "1e3"…).
function packCell(v) {
  const s = String(v ?? '');
  if (s.trim() === '') return '';
  const n = Number(s);
  return (isFinite(n) && String(n) === s.trim()) ? n : s;
}

function packRow(r) {
  const tuple = [packCell(r.x), packCell(r.xerr), packCell(r.y), packCell(r.yerr), String(r.label ?? '')];
  while (tuple.length && (tuple[tuple.length - 1] === '' || tuple[tuple.length - 1] === undefined)) tuple.pop();
  return tuple;
}

function unpackRow(t) {
  const g = (i) => (t[i] === undefined || t[i] === null) ? '' : String(t[i]);
  return { x: g(0), xerr: g(1), y: g(2), yerr: g(3), label: g(4) };
}

function packSeries(list) {
  const idIndex = new Map(list.map((s, i) => [s.id, i]));
  return list.map(s => {
    const o = { n: s.name, c: s.color, r: (s.rows || []).map(packRow) };
    if (s.pointShape && s.pointShape !== 'circle') o.sh = s.pointShape;
    if (s.fitType && s.fitType !== 'linear') o.f = s.fitType;
    if (s.drawAs && s.drawAs !== 'auto') o.d = s.drawAs;
    if (s.lineStyle && s.lineStyle !== 'solid') o.ls = s.lineStyle;
    if (s.onTop) o.t = 1;
    if (s.lineShape === 'step') o.st = 1;
    if (s.visible === false) o.h = 1;
    if (s.pairWith !== null && idIndex.has(s.pairWith)) o.p = idIndex.get(s.pairWith);
    return o;
  });
}

function unpackSeries(list) {
  // Temporary sequential ids; rekeySeries reassigns them safely on load.
  return (list || []).map((o, i) => ({
    id: i,
    name: o.n ?? `Series ${i + 1}`,
    color: o.c ?? '#91918d',
    expanded: false,
    visible: o.h ? false : true,
    pointShape: o.sh || 'circle',
    fitType: o.f || 'linear',
    drawAs: o.d || 'auto',
    lineStyle: o.ls || 'solid',
    onTop: !!o.t,
    lineShape: o.st ? 'step' : 'straight',
    pairWith: (o.p === undefined || o.p === null) ? null : o.p, // index → id (same value pre-rekey)
    rows: (o.r || []).map(unpackRow),
  }));
}

function packSlice(slice, defaults) {
  const out = {};
  DATASET_KEYS.forEach(k => {
    if (k === 'series') return;
    if (!deepEq(slice[k], defaults[k])) out[SLICE_KEYMAP[k] || k] = slice[k];
  });
  // bar sub-object: diff against its own defaults
  if (out.b) {
    const bd = defaults.bar || {};
    const diff = {};
    Object.entries(slice.bar || {}).forEach(([k, v]) => { if (!deepEq(v, bd[k])) diff[k] = v; });
    if (Object.keys(diff).length) out.b = diff; else delete out.b;
  }
  out.s = packSeries(slice.series || []);
  return out;
}

function unpackSlice(c) {
  const out = {};
  Object.entries(c).forEach(([k, v]) => {
    if (k === 's') return;
    out[SLICE_KEYMAP_INV[k] || k] = v;
  });
  out.series = unpackSeries(c.s);
  return out;
}

/** packed state → compact wire object (v2). */
export function compactState(packed, defaults) {
  const c = { v: 2 };
  Object.entries(GRAPH_KEYMAP).forEach(([k, short]) => {
    if (!deepEq(packed[k], defaults[k])) c[short] = packed[k];
  });
  const activeIdx = Math.max(0, packed.datasets.findIndex(d => d.id === packed.activeDatasetId));
  c.a = activeIdx || undefined;
  c.ds = packed.datasets.map(d => {
    const entry = { d: packSlice(d.snapshot, defaults) };
    if (d.name && !/^Dataset \d+$/.test(d.name)) entry.n = d.name;
    return entry;
  });
  return c;
}

/** compact wire object → packed-like state (rekeySeries finishes the job). */
export function expandCompact(c) {
  const out = {};
  Object.entries(c).forEach(([k, v]) => {
    if (k === 'ds' || k === 'a' || k === 'v') return;
    out[GRAPH_KEYMAP_INV[k] || k] = v;
  });
  out.datasets = (c.ds || []).map((entry, i) => ({
    id: `d_share_${i}`,
    name: entry.n || `Dataset ${i + 1}`,
    snapshot: unpackSlice(entry.d || {}),
  }));
  out.activeDatasetId = out.datasets[(c.a || 0)]?.id ?? out.datasets[0]?.id;
  return out;
}

// Defaults provider — imported lazily to avoid a store→exporters→store cycle
// at module init (store already imports nothing from here, but keep the
// pattern explicit and cheap).
function shareDefaults() {
  // A fresh blank slice carries every default we diff against.
  return {
    chartTitle: '', chartSubtitle: '',
    xLabel: 'X axis', yLabel: 'Y axis', xUnit: '', yUnit: '',
    xTickUnit: false, yTickUnit: false,
    xScaleType: 'linear', yScaleType: 'linear',
    xMin: null, xMax: null, yMin: null, yMax: null,
    xyAxisBreak: false,
    pointLabels: false,
    errorBars: 'auto',
    xStep: null, yStep: null,
    chartType: 'scatter',
    bar: { widthPct: 0.72, groupPct: 0.78, orientation: 'vertical', valueLabels: true, axisBreak: false, colorMode: 'category' },
    chartBgColor: '#ffffff', chartLineHex: '#e5e4df', chartAxisLabelHex: '#666663',
    chartGridThickness: 1,
    titleAlign: 'left', fontSizes: { ...DEFAULT_FONT_SIZES },
    legendPosition: 'bottom', legendExtras: [], viewMode: 'plot', markerStyle: 'outlined',
  };
}

export async function encodeShareUrl(state) {
  const packed = packState(state);
  const compact = compactState(packed, shareDefaults());
  const json = JSON.stringify(compact);
  const utf8 = new TextEncoder().encode(json);
  let payload;
  if (typeof CompressionStream !== 'undefined') {
    const stream = new Blob([utf8]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    payload = 'c.' + bytesToB64Url(bytes);
  } else {
    payload = 'j.' + bytesToB64Url(utf8); // raw JSON fallback (v1 shape ok too)
  }
  const base = `${location.origin}${location.pathname}${location.search}`;
  return `${base}#g=${payload}`;
}

export async function decodeShareHash(hash) {
  const m = /#g=([a-z])\.([A-Za-z0-9_-]+)/.exec(hash || '');
  if (!m) return null;
  try {
    const bytes = b64UrlToBytes(m[2]);
    let utf8;
    if (m[1] === 'c' || m[1] === 'd') {
      if (typeof DecompressionStream === 'undefined') return null;
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      utf8 = new Uint8Array(await new Response(stream).arrayBuffer());
    } else {
      utf8 = bytes;
    }
    const obj = JSON.parse(new TextDecoder().decode(utf8));
    // v2 compact payloads self-identify; everything else is legacy packed JSON.
    return (m[1] === 'c' || obj?.v === 2) ? expandCompact(obj) : obj;
  } catch {
    return null;
  }
}

// URLs beyond this get a "long link" warning — many chat apps and older
// servers mangle multi-thousand-char URLs even though browsers accept them.
export const SHARE_URL_SOFT_LIMIT = 8000;

// ── Static HTML export ───────────────────────────────────────────────────────
// One self-contained .html: card + tabs + a compact vanilla renderer.
// Everything expensive is PRECOMPUTED here at export time (fit curves
// sampled, bar model resolved, fit summaries written out) so the file
// carries chart-ready data, not our math library. Chart.js is inlined from
// jsDelivr when the export happens online; otherwise a CDN <script> tag.
// ── Export thinning ─────────────────────────────────────────────────────────
// The exported page is a fixed ~900x520 chart with no zoom, so it can never
// show more than about one point per 2px cell. We thin in data space against
// that grid before embedding: same picture, a fraction of the file size, and
// no lag on hover. Labelled points are always kept.
const EXPORT_COLS = 450, EXPORT_ROWS = 260;
const tf = (log) => (log ? (v => (v > 0 ? Math.log10(v) : NaN)) : (v => v));

function exportExtent(series, slice) {
  const fx = tf(slice.xScaleType === 'logarithmic'), fy = tf(slice.yScaleType === 'logarithmic');
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  series.forEach(pts => pts.forEach(p => {
    const x = fx(p.x), y = fy(p.y);
    if (isFinite(x)) { if (x < x0) x0 = x; if (x > x1) x1 = x; }
    if (isFinite(y)) { if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }));
  const pick = (v, f, d) => (v !== null && v !== '' && v !== undefined && isFinite(f(parseFloat(v))) ? f(parseFloat(v)) : d);
  return {
    fx, fy,
    x0: pick(slice.xMin, fx, x0), x1: pick(slice.xMax, fx, x1),
    y0: pick(slice.yMin, fy, y0), y1: pick(slice.yMax, fy, y1),
  };
}

/** Indices of points to keep: one per grid cell (+ every labelled point). */
function thinScatterIdx(pts, ext) {
  if (pts.length <= 1500) return pts.map((_, i) => i);
  const w = (ext.x1 - ext.x0) || 1, h = (ext.y1 - ext.y0) || 1;
  const seen = new Set(), keep = [];
  pts.forEach((p, i) => {
    const cx = Math.floor(((ext.fx(p.x) - ext.x0) / w) * EXPORT_COLS);
    const cy = Math.floor(((ext.fy(p.y) - ext.y0) / h) * EXPORT_ROWS);
    if (!isFinite(cx) || !isFinite(cy)) return;
    const key = cx * 100003 + cy;
    if (seen.has(key) && !p.label) return;
    seen.add(key); keep.push(i);
  });
  return keep;
}

/** x-sorted line -> first/min/max/last per half-cell column (keeps the shape). */
function thinLine(sorted, ext) {
  if (sorted.length <= 2000) return sorted;
  const w = (ext.x1 - ext.x0) || 1;
  const out = [];
  let col = null, bucket = [];
  const flush = () => {
    if (!bucket.length) return;
    let lo = bucket[0], hi = bucket[0];
    bucket.forEach(p => { if (p.y < lo.y) lo = p; if (p.y > hi.y) hi = p; });
    const set = new Set([bucket[0], lo, hi, bucket[bucket.length - 1]]);
    bucket.filter(p => set.has(p)).forEach(p => out.push(p));
    bucket = [];
  };
  sorted.forEach(p => {
    const c = Math.floor(((ext.fx(p.x) - ext.x0) / w) * EXPORT_COLS * 2);
    if (c !== col) { flush(); col = c; }
    bucket.push(p);
  });
  flush();
  return out;
}

// Same on-screen density rules as the live chart (math.js viewStyle),
// measured against the export's fixed plot area (~860×440px, no zoom).
const EXPORT_PLOT_W = 860, EXPORT_PLOT_H = 440;
function exportStyle(pts, ext, drawAs, errors, lineDrawnSeparately, maxR = 5) {
  const w = (ext.x1 - ext.x0) || 1, h = (ext.y1 - ext.y0) || 1;
  const PX = p => ((ext.fx(p.x) - ext.x0) / w) * EXPORT_PLOT_W;
  const PY = v => (1 - (ext.fy(v) - ext.y0) / h) * EXPORT_PLOT_H;
  const sorted = isXSorted(pts);
  let count = 0, xFirst = null, xLast = null;
  const halves = [];
  const stride = Math.max(1, Math.floor(pts.length / 400));
  pts.forEach((p, i) => {
    const x = PX(p), y = PY(p.y);
    if (!isFinite(x) || !isFinite(y)) return;
    count++;
    if (xFirst === null) xFirst = x;
    xLast = x;
    if (p.yerr && i % stride === 0) {
      const d = Math.abs(PY(p.y + p.yerr) - y);
      if (isFinite(d)) halves.push(d);
    }
  });
  halves.sort((a, b) => a - b);
  const spacing = count < 2 ? 99 : sorted ? Math.abs(xLast - xFirst) / (count - 1) : Math.sqrt((EXPORT_PLOT_W * EXPORT_PLOT_H) / count);
  return viewStyle({
    spacing, sorted, drawAs, errors, lineDrawnSeparately, maxR,
    hasErr: pts.some(p => p.yerr || p.xerr),
    bandPx: halves.length ? halves[Math.floor(halves.length * 0.75)] : 0,
  });
}

function buildRenderSpecs(packed, colors) {
  return packed.datasets.map(d => {
    const slice = d.snapshot;
    const fsz = { ...DEFAULT_FONT_SIZES, ...(packed.fontSizes || {}) };
    const spec = {
      name: d.name,
      title: slice.chartTitle || '',
      subtitle: slice.chartSubtitle || '',
      xLabel: slice.xLabel + (slice.xUnit ? ` (${slice.xUnit})` : ''),
      yLabel: slice.yLabel + (slice.yUnit ? ` (${slice.yUnit})` : ''),
      xTickU: slice.xTickUnit ? (slice.xUnit || '') : '',
      yTickU: slice.yTickUnit ? (slice.yUnit || '') : '',
      legend: [
        ...legendItemsFor(slice).map(it => ({ kind: it.dash ? 'dash' : 'dot', dash: it.dash, name: it.name, color: it.color })),
        ...(packed.legendExtras || []).map(ex => ex.kind === 'gradient'
          ? { kind: 'ramp', name: ex.label || 'range', from: ex.from, to: ex.to }
          : { kind: 'dot', name: ex.label || 'label', color: ex.color }),
      ],
      legendPosition: packed.legendPosition || 'bottom',
      titleAlign: packed.titleAlign || 'left',
      gridLines: packed.gridLines || { horizontal: true, vertical: true },
      fz: fsz,
      fits: fitSummariesFor(slice),
    };
    const outlined = slice.chartType !== 'bar' && (packed.markerStyle || 'outlined') === 'outlined';
    if (outlined) { const ik = chartInk(colors.chartBgColor); spec.ink = ik.marker; spec.labelInk = ik.label; }
    spec.legend.forEach(it => { if (it.kind === 'dot' && spec.ink) it.ring = spec.ink; });

    if (slice.chartType === 'code') {
      // drawn once into an image: the standalone page has no highlighter
      spec.kind = 'table';
      spec.legend = []; spec.fits = [];
      const cv = (slice.code?.text || '').trim()
        ? drawCodeCanvas(slice.code, codeColors(colors.chartBgColor, colors.chartAxisLabelHex, slice.code?.accent),
            { scale: 2, fontSize: codeFontSize(packed.fontSizes) })
        : null;
      spec.html = cv ? `<img src="${cv.toDataURL('image/png')}" style="width:${cv.width / 2}px;max-width:100%;display:block" alt="code">` : '';
      return spec;
    }
    if (slice.chartType === 'table') {
      spec.kind = 'table';
      spec.legend = []; spec.fits = [];
      spec.html = tableHTML(slice.table, tableColors(colors.chartBgColor, colors.chartAxisLabelHex, slice.table?.accent));
      return spec;
    }
    if (slice.chartType === 'bar') {
      const model = buildBarModel(slice.series, slice.bar, {
        standalone: STANDALONE_ACCENTS, shadesFor: shadesForFamily, shadesForParts,
      });
      spec.kind = 'bar';
      spec.labels = model.labels;
      spec.bar = slice.bar;
      spec.stacked = model.stacked;
      spec.yMin = slice.yMin; spec.yMax = slice.yMax;
      spec.axisBreak = !!slice.bar.axisBreak;
      spec.horizontal = slice.bar.orientation === 'horizontal';
      spec.datasets = model.datasets.map(ds => ({
        label: ds.label, data: ds.data, colors: ds.colors,
        errors: ds.errors, valueLabels: slice.bar.valueLabels
          ? ds.data.map(v => (v === null ? null : fmt(v, 2))) : null,
        stackId: ds.stackId,
      }));
      return spec;
    }

    spec.kind = 'xy';
    spec.xScaleType = slice.xScaleType; spec.yScaleType = slice.yScaleType;
    spec.xMin = slice.xMin; spec.xMax = slice.xMax;
    spec.yMin = slice.yMin; spec.yMax = slice.yMax;
    spec.xStep = parseFloat(slice.xStep) > 0 ? parseFloat(slice.xStep) : null;
    spec.yStep = parseFloat(slice.yStep) > 0 ? parseFloat(slice.yStep) : null;
    spec.axisBreak = false; // xy charts use the spine-style break below (plan.y)
    spec.datasets = [];
    // Same rule as the live chart: labels are opt-in and capped.
    const labelCount = slice.series.filter(s => s.visible !== false)
      .reduce((a, s) => a + s.rows.filter(r => r.label).length, 0);
    const showLabels = !!slice.pointLabels && labelCount <= POINT_LABEL_CAP;
    const fits = slice.series.filter(s => s.visible !== false).map(s => [s, computeFit(s.rows, s.fitType)]);
    const ext = exportExtent(fits.map(([, f]) => f.pts), slice);
    spec.plan = axisPlan(fits.map(([, f]) => f.pts), {
      xLog: slice.xScaleType === 'logarithmic', yLog: slice.yScaleType === 'logarithmic',
      xMin: slice.xMin, xMax: slice.xMax, yMin: slice.yMin, yMax: slice.yMax, breakOn: !!slice.xyAxisBreak, yStep: slice.yStep,
    });
    fits.forEach(([s, fit]) => {
      if (fit.n === 0) return;
      const drawAs = s.drawAs || 'auto';
      const lineChart = slice.chartType === 'line' && drawAs !== 'points';
      if (lineChart) {
        const sorted = [...fit.pts].sort((a, b) => a.x - b.x);
        spec.datasets.push({ t: 'line', color: s.color, dash: dashFor(s.lineStyle), top: !!s.onTop, step: s.lineShape === 'step', data: thinLine(sorted, ext).map(p => ({ x: p.x, y: p.y })) });
      }
      const keep = thinScatterIdx(fit.pts, ext).map(i => fit.pts[i]);
      const st = exportStyle(fit.pts, ext, drawAs, slice.errorBars || 'auto', lineChart, spec.ink ? 6 : 5);
      spec.datasets.push({
        t: 'scatter', color: s.color, shape: s.pointShape || 'circle',
        n: fit.pts.length, radius: st.radius, showLine: st.showLine, errMode: st.errMode,
        dash: dashFor(s.lineStyle), top: !!s.onTop, step: s.lineShape === 'step',
        data: keep.map(p => ({ x: p.x, y: p.y })),
        errors: keep.map(p => ({ xerr: p.xerr, yerr: p.yerr })),
        labels: showLabels ? keep.map(p => p.label) : null,
      });
      if (fit.valid && fit.predict && s.fitType !== 'none') {
        // Fit curves are baked as sampled polylines — the exported file
        // reproduces the plot exactly without shipping the fitting math.
        let lo = Infinity, hi = -Infinity;
        fit.pts.forEach(p => { if (p.x < lo) lo = p.x; if (p.x > hi) hi = p.x; });
        const pad = (hi - lo) * 0.08 || 1;
        let a = lo - pad, b = hi + pad;
        if (fit.requiresPositive && a <= 0) a = lo;
        if (fit.requiresNegative && b >= 0) b = hi;
        const curve = [];
        let prevX = a;
        for (let i = 0; i <= 60; i++) {
          const x = a + (b - a) * (i / 60);
          if (fit.breakAt !== undefined && i > 0 && (prevX - fit.breakAt) * (x - fit.breakAt) <= 0) {
            curve.push({ x: fit.breakAt, y: null });   // gap at the pole
          }
          prevX = x;
          if (fit.breakAt !== undefined && x === fit.breakAt) continue;
          const y = fit.predict(x);
          if (isFinite(y)) curve.push({ x, y });
        }
        spec.datasets.push({ t: 'fit', color: s.color, data: curve });
      }
    });
    return spec;
  });
}

async function tryFetchText(url) {
  try {
    const res = await fetch(url);
    return res.ok ? await res.text() : null;
  } catch { return null; }
}

export async function exportStandaloneHtml(state, theme = 'light') {
  const packed = packState(state);
  const colors = resolveChartColors(state, theme);
  const specs = buildRenderSpecs(packed, colors);

  const chartSrc = await tryFetchText('https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js');
  const libTag = chartSrc
    ? `<script>${chartSrc}</script>`
    : `<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js"></script>`;

  // The exported page derives every text color from the CARD's real
  // background (bug fix: the old template hard-coded near-black text, which
  // disappeared on dark-background exports — title and legend included).
  const ink = inkFor(colors.chartBgColor, colors.chartAxisLabelHex);
  const html = standaloneTemplate({
    title: state.chartTitle || 'Graph',
    specs: JSON.stringify(specs),
    colors: JSON.stringify(colors),
    cardBg: colors.chartBgColor || '#ffffff',
    pageBg: ink.dark ? '#0e0e0d' : '#f0f0eb',
    text: ink.text,
    muted: ink.muted,
    faint: ink.faint,
    borderC: ink.border,
    isleBg: ink.isleBg,
    grid: state.chartGridThickness || 1,
    libTag,
  });
  downloadBlob(new Blob([html], { type: 'text/html' }), baseName(state) + '.html');
  return true;
}

// The template is deliberately vanilla and compact. Known, accepted
// divergence from the app: point labels use simple above/below alternation
// (the full collision engine isn't worth shipping in every export), and
// zoom/pan is wheel/pinch-free (static file, tooltips still live).
function standaloneTemplate({ title, specs, colors, cardBg, pageBg, text, muted, faint, borderC, isleBg, grid, libTag }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title.replace(/</g, '&lt;')} — graphtool export</title>
${libTag}
<style>
  :root{--bg:${pageBg};--card:${cardBg};--text:${text};--muted:${muted};--faint:${faint};--border:${borderC};--isle:${isleBg}}
  *{box-sizing:border-box}body{margin:0;background:var(--bg);font-family:Inter,system-ui,-apple-system,sans-serif;color:var(--text);display:flex;flex-direction:column;align-items:center;padding:28px 16px;min-height:100vh}
  .tabs{display:flex;gap:8px;margin-bottom:14px}
  .tab{border:1px solid var(--border);background:var(--card);color:var(--muted);border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer}
  .tab.active{background:var(--text);color:var(--card);border-color:var(--text)}
  .card{background:var(--card);border:1px solid var(--border);border-radius:14px;box-shadow:0 1px 3px rgba(0,0,0,.10),0 12px 32px rgba(0,0,0,.10);padding:24px 26px;width:min(960px,100%)}
  h1{margin:0 0 2px;font-weight:700;color:var(--text)}
  .sub{font-family:'Source Serif 4',Georgia,'Times New Roman',serif;font-style:italic;color:var(--muted);margin:0 0 14px}
  .wrap{position:relative;height:520px}
  .legend{position:absolute;background:var(--card);border:1px solid var(--border);border-radius:8px;padding:9px 12px;font-size:12px;line-height:1.9;box-shadow:0 1px 3px rgba(0,0,0,.10);color:var(--muted)}
  .dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:7px;vertical-align:-1px}
  .ramp{display:inline-block;width:26px;height:8px;border-radius:4px;margin-right:7px;vertical-align:-1px}
  .dash{display:inline-block;width:22px;height:0;margin-right:7px;vertical-align:3px}
  .legend-row{display:flex;flex-wrap:wrap;justify-content:center;gap:8px 20px;margin-top:12px;font-size:13px;color:var(--muted)}
  .head{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:4px 24px;margin-bottom:14px}
  .head .tb{flex:1 0 auto;max-width:100%;min-width:0}.head .sub{margin:0}
  .head .legend-row{margin:0 0 2px auto;justify-content:flex-end;max-width:75%}
  .isles{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px;margin-top:12px}
  .isle{background:var(--isle);border:1px solid var(--border);border-radius:10px;padding:11px 13px}
  .isle-name{font-size:12px;font-weight:600;color:var(--text);display:flex;align-items:center;gap:7px;margin-bottom:5px}
  .isle-line{font-family:ui-monospace,'IBM Plex Mono',monospace;font-size:10.5px;color:var(--muted);letter-spacing:.03em;line-height:1.65;word-break:break-word}
  .isle-line.eq{color:var(--faint)}
  .footer{margin-top:14px;font-size:10.5px;letter-spacing:.08em;color:var(--faint);font-family:ui-monospace,monospace}
</style></head><body>
<div class="tabs" id="tabs"></div>
<div class="card">
  <div class="head" id="hd"><div class="tb"><h1 id="t"></h1><p class="sub" id="s"></p></div></div>
  <div class="wrap"><canvas id="c"></canvas><div class="legend" id="lg" style="display:none"></div></div>
  <div id="tb" style="display:none;overflow:auto"></div>
  <div class="legend-row" id="lr"></div>
  <div class="isles" id="fi"></div>
</div>
<div class="footer">exported from graphtool · data embedded in this file</div>
<script>
const SPECS=${specs};const COLORS=${colors};const GRID=${grid};const MUTED='${muted}';
let chart=null,active=0;
const esc=s=>String(s).replace(/</g,'&lt;');
const hexA=(h,a)=>{h=h.replace('#','');if(h.length===3)h=h.split('').map(c=>c+c).join('');return 'rgba('+parseInt(h.slice(0,2),16)+','+parseInt(h.slice(2,4),16)+','+parseInt(h.slice(4,6),16)+','+a+')'};
const PFX=new Set(['$','US$','C$','A$','NZ$','HK$','€','£','¥','₹','₩','₽','₪','฿','R$']);
const tickBase=v=>{if(v===0)return'0';const a=Math.abs(v);if(a<1e-3||a>=1e5)return v.toExponential(2);return parseFloat(v.toPrecision(6)).toString()};
const mkTick=u=>u?(PFX.has(u)?(v=>u+tickBase(v)):(v=>tickBase(v)+'\\u2009'+u)):tickBase;
const cOn=h=>{if(!h||h[0]!=='#')return'rgba(0,0,0,.62)';let x=h.replace('#','');if(x.length===3)x=x.split('').map(c=>c+c).join('');const lin=c=>{c/=255;return c<=.03928?c/12.92:Math.pow((c+.055)/1.055,2.4)};const L=.2126*lin(parseInt(x.slice(0,2),16))+.7152*lin(parseInt(x.slice(2,4),16))+.0722*lin(parseInt(x.slice(4,6),16));return L>.45?'rgba(0,0,0,.62)':'rgba(255,255,255,.88)'};
const errPlugin={id:'err',afterDatasetsDraw(ch){const{ctx,scales}=ch;ch.data.datasets.forEach((ds,di)=>{if(!ds._errors)return;const meta=ch.getDatasetMeta(di);if(!meta.visible)return;ctx.save();ctx.lineWidth=1.3;
if(ds.type==='bar'){ds._errPx=[];meta.data.forEach((el,i)=>{const e=ds._errors[i],v=ds.data[i];ds._errPx[i]=0;if(!e||!e.yerr||v==null)return;const hi=scales.y.getPixelForValue(v+e.yerr),lo=scales.y.getPixelForValue(v-e.yerr);const fill=Array.isArray(ds.backgroundColor)?ds.backgroundColor[i]:ds.backgroundColor;ctx.strokeStyle=cOn(fill);ctx.beginPath();ctx.moveTo(el.x,hi);ctx.lineTo(el.x,lo);ctx.moveTo(el.x-4,hi);ctx.lineTo(el.x+4,hi);ctx.moveTo(el.x-4,lo);ctx.lineTo(el.x+4,lo);ctx.stroke();ds._errPx[i]=Math.max(0,el.y-Math.min(hi,lo))})}
else if(ds._errMode&&ds._errMode!=='bars'){/* band (drawn by bandPlugin) or hidden */}
else{ctx.strokeStyle=ds._errColor||ds.borderColor||'#40403e';ds.data.forEach((p,i)=>{const e=ds._errors[i];if(!e)return;const px=scales.x.getPixelForValue(p.x),py=scales.y.getPixelForValue(p.y);ctx.beginPath();if(e.yerr){const t=scales.y.getPixelForValue(p.y+e.yerr),b=scales.y.getPixelForValue(p.y-e.yerr);ctx.moveTo(px,t);ctx.lineTo(px,b);ctx.moveTo(px-4,t);ctx.lineTo(px+4,t);ctx.moveTo(px-4,b);ctx.lineTo(px+4,b)}if(e.xerr){const l=scales.x.getPixelForValue(p.x-e.xerr),r=scales.x.getPixelForValue(p.x+e.xerr);ctx.moveTo(l,py);ctx.lineTo(r,py);ctx.moveTo(l,py-4);ctx.lineTo(l,py+4);ctx.moveTo(r,py-4);ctx.lineTo(r,py+4)}ctx.stroke()})}ctx.restore()})}};
const bandPlugin={id:'band',beforeDatasetsDraw(ch){const{ctx,scales,chartArea:A}=ch;ch.data.datasets.forEach((ds,di)=>{if(ds._errMode!=='band'||!ds._errors||!ch.getDatasetMeta(di).visible)return;const idx=ds.data.map((_,i)=>i).filter(i=>ds._errors[i]&&ds._errors[i].yerr);if(idx.length<2)return;idx.sort((a,b)=>ds.data[a].x-ds.data[b].x);const lg=scales.y.type==='logarithmic';const X=i=>scales.x.getPixelForValue(ds.data[i].x),Y=(i,s)=>{const v=ds.data[i].y+s*ds._errors[i].yerr,py=scales.y.getPixelForValue(ds.data[i].y),pe=scales.y.getPixelForValue(lg&&v<=0?scales.y.min:v);return Math.abs(pe-py)<2.5?py:pe};ctx.save();ctx.beginPath();ctx.rect(A.left,A.top,A.width,A.height);ctx.clip();ctx.beginPath();idx.forEach((i,k)=>k?ctx.lineTo(X(i),Y(i,1)):ctx.moveTo(X(i),Y(i,1)));for(let k=idx.length-1;k>=0;k--)ctx.lineTo(X(idx[k]),Y(idx[k],-1));ctx.closePath();ctx.fillStyle=hexA(ds.borderColor,.16);ctx.fill();ctx.restore()})}};
const spinePlugin={id:'spine',afterDatasetsDraw(ch,_a,o){if(!o||!o.breakAt)return;const{ctx,chartArea:A}=ch;const sy=ch.scales.y;const yb=(sy.getPixelForValue(sy.min)+sy.getPixelForValue(o.breakAt))/2,x=A.left,W=7,G=5,M=2.5;ctx.save();ctx.fillStyle=COLORS.chartBgColor;ctx.fillRect(x-W-1,yb-G/2-M,2*W+2,G+2*M);ctx.strokeStyle=COLORS.chartAxisLabelHex;ctx.lineWidth=Math.max(1,Math.min(2,GRID*1.4));ctx.lineJoin='round';ctx.lineCap='round';for(const off of[-G/2,G/2]){ctx.beginPath();ctx.moveTo(x-W,yb+off+M);ctx.lineTo(x-W/3,yb+off-M);ctx.lineTo(x+W/3,yb+off+M);ctx.lineTo(x+W,yb+off-M);ctx.stroke()}ctx.restore()}};
const vlPlugin={id:'vl',afterDatasetsDraw(ch){const{ctx}=ch;ch.data.datasets.forEach((ds,di)=>{if(ds.type!=='bar'||!ds._vl)return;const meta=ch.getDatasetMeta(di);ctx.save();ctx.font="600 11px Inter,sans-serif";ctx.fillStyle=COLORS.chartAxisLabelHex;ctx.textAlign='center';ctx.textBaseline='bottom';meta.data.forEach((el,i)=>{const t=ds._vl[i];if(t==null)return;ctx.fillText(t,el.x,el.y-((ds._errPx&&ds._errPx[i])||0)-5)});ctx.restore()})}};
const stPlugin={id:'st',afterDatasetsDraw(ch){const{ctx}=ch;const horiz=ch.options.indexAxis==='y';const byStack=new Map();ch.data.datasets.forEach((ds,di)=>{if(ds.type!=='bar'||!ds._stackId)return;if(!byStack.has(ds._stackId))byStack.set(ds._stackId,[]);byStack.get(ds._stackId).push(di)});if(!byStack.size)return;ctx.save();ctx.font="700 11px Inter,sans-serif";const n=ch.data.labels.length;byStack.forEach(idxs=>{ctx.fillStyle=COLORS.chartAxisLabelHex;for(let ci=0;ci<n;ci++){let sum=0,cross=null,edge=null,any=false;idxs.forEach(di=>{const ds=ch.data.datasets[di],meta=ch.getDatasetMeta(di),el=meta.data[ci],v=ds.data[ci];if(!meta.visible||v==null||!el)return;any=true;sum+=v;cross=horiz?el.y:el.x;const e=horiz?el.x:el.y;edge=edge===null?e:(horiz?Math.max(edge,e):Math.min(edge,e))});if(!any)continue;const text=String(Math.round(sum*100)/100);if(horiz){ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillText(text,edge+8,cross)}else{ctx.textAlign='center';ctx.textBaseline='bottom';ctx.fillText(text,cross,edge-6)}}});ctx.restore()}};
const plPlugin={id:'pl',afterDatasetsDraw(ch){const{ctx,scales}=ch;ch.data.datasets.forEach((ds,di)=>{if(ds.type!=='scatter'||!ds._labels)return;ctx.save();ctx.font="500 11px Inter,sans-serif";ctx.fillStyle=ds._labelInk||ds.borderColor;ctx.textAlign='center';ds.data.forEach((p,i)=>{const l=ds._labels[i];if(!l)return;const px=scales.x.getPixelForValue(p.x),py=scales.y.getPixelForValue(p.y),up=i%2===0;ctx.textBaseline=up?'bottom':'top';ctx.fillText(l,px,py+(up?-9:9))});ctx.restore()})}};
// Full-width zig-zag break band — same construction as the app's plugin.
const abPlugin={id:'ab',afterDatasetsDraw(ch,_a,o){if(!o||!o.enabled)return;const{ctx,chartArea}=ch;const vert=ch.options.indexAxis==='y';
const AMP=3,PER=12,GAP=7,INSET=16,OVER=8;const a0=vert?chartArea.top:chartArea.left-OVER,a1=vert?chartArea.bottom+OVER:chartArea.right;const cb=vert?chartArea.left+INSET:chartArea.bottom-INSET;
const steps=Math.max(2,Math.ceil((a1-a0)/(PER/2))),st=(a1-a0)/steps;ctx.save();ctx.lineJoin='round';ctx.lineCap='round';
ctx.beginPath();for(let i=0;i<=steps;i++){const a=a0+st*i,c=cb-GAP/2+(i%2===0?-AMP:AMP);const x=vert?c:a,y=vert?a:c;i===0?ctx.moveTo(x,y):ctx.lineTo(x,y)}
for(let i=steps;i>=0;i--){const a=a0+st*i,c=cb+GAP/2+(i%2===0?-AMP:AMP);ctx.lineTo(vert?c:a,vert?a:c)}ctx.closePath();ctx.fillStyle=o.bg;ctx.fill();
ctx.strokeStyle=o.color;ctx.lineWidth=Math.max(1,Math.min(2,o.lw||1.4));
for(const off of[-GAP/2,GAP/2]){ctx.beginPath();for(let i=0;i<=steps;i++){const a=a0+st*i,c=cb+off+(i%2===0?-AMP:AMP);const x=vert?c:a,y=vert?a:c;i===0?ctx.moveTo(x,y):ctx.lineTo(x,y)}ctx.stroke()}ctx.restore()}};
function render(i){active=i;const sp=SPECS[i];const fz=sp.fz||{};
const t=document.getElementById('t');t.textContent=sp.title;t.style.fontSize=(fz.title||21)+'px';t.style.textAlign=sp.titleAlign||'left';
const sub=document.getElementById('s');sub.textContent=sp.subtitle;sub.style.display=sp.subtitle?'':'none';sub.style.fontSize=(fz.subtitle||13)+'px';sub.style.textAlign=sp.titleAlign||'left';
document.querySelectorAll('.tab').forEach((b,bi)=>b.classList.toggle('active',bi===i));
const wrapE=document.querySelector('.wrap'),tbE=document.getElementById('tb');if(sp.kind==='table'){if(chart){chart.destroy();chart=null}wrapE.style.display='none';tbE.style.display='';tbE.innerHTML=sp.html;['lr','lg','fi'].forEach(id=>document.getElementById(id).style.display='none');return}wrapE.style.display='';tbE.style.display='none';
if(chart){chart.destroy()}
const axFont={family:'Inter,system-ui,-apple-system,sans-serif',size:(fz.axis||12)+1,weight:'500'},tkFont={family:'Inter,system-ui,sans-serif',size:(fz.tick||10)+1};
const gridC=hexA(COLORS.chartLineHex,.35),tickC=COLORS.chartAxisLabelHex;
const axis=(u)=>({grid:{color:gridC,lineWidth:GRID},border:{color:hexA(COLORS.chartAxisLabelHex,.75),width:GRID},ticks:{callback:mkTick(u),color:tickC,font:tkFont,includeBounds:false}});
const l125=sc=>{const lo=sc.min,hi=sc.max;if(!(lo>0)||Math.log10(hi/lo)<1.2)return;const o=[];for(let e=Math.floor(Math.log10(lo));e<=Math.ceil(Math.log10(hi));e++)for(const m of[1,2,5]){const v=parseFloat((m*Math.pow(10,e)).toPrecision(12));if(v>=lo*.999&&v<=hi*1.001)o.push({value:v})}if(o.length>=3)sc.ticks=o};
const abOpts={enabled:!!sp.axisBreak,bg:COLORS.chartBgColor,color:COLORS.chartAxisLabelHex,lw:GRID};
const gl=sp.gridLines||{horizontal:true,vertical:true};
let cfg;
if(sp.kind==='bar'){const horiz=!!sp.horizontal;const stacking=!!sp.stacked;
const stackSizes={};sp.datasets.forEach(d=>{stackSizes[d.stackId]=(stackSizes[d.stackId]||0)+1});
cfg={type:'bar',data:{labels:sp.labels,datasets:sp.datasets.map(d=>({type:'bar',label:d.label,data:d.data,backgroundColor:d.colors,borderRadius:6,borderSkipped:horiz?'left':'bottom',barPercentage:sp.bar.widthPct,categoryPercentage:sp.bar.groupPct,stack:d.stackId,_errors:d.errors,_vl:d.valueLabels,_stackId:stackSizes[d.stackId]>1?d.stackId:null}))},options:{responsive:true,maintainAspectRatio:false,layout:{padding:{top:horiz?22:(stacking&&sp.bar.valueLabels?38:22),right:horiz?(stacking&&sp.bar.valueLabels?60:44):18,bottom:12,left:4}},indexAxis:horiz?'y':'x',scales:(function(){const cat={grid:{display:false},border:{color:hexA(COLORS.chartLineHex,.45),width:GRID},ticks:{color:COLORS.chartAxisLabelHex,font:{family:'Inter',size:(fz.tick||10)+1,weight:'500'}},title:{display:!!sp.xLabel,text:sp.xLabel,color:COLORS.chartAxisLabelHex,font:axFont},stacked:stacking};const val={...axis(sp.yTickU),min:sp.yMin!=null&&sp.yMin!==''?parseFloat(sp.yMin):undefined,max:sp.yMax!=null&&sp.yMax!==''?parseFloat(sp.yMax):undefined,title:{display:!!sp.yLabel,text:sp.yLabel,color:COLORS.chartAxisLabelHex,font:axFont},stacked:stacking};const s=horiz?{x:val,y:cat}:{x:cat,y:val};s.x.grid={...s.x.grid,display:gl.vertical};s.y.grid={...s.y.grid,display:gl.horizontal};return s})(),plugins:{legend:{display:false},ab:abOpts}},plugins:[errPlugin,vlPlugin,stPlugin,abPlugin]}}
else{const dss=[];sp.datasets.forEach(d=>{if(d.t==='line')dss.push({type:'line',data:d.data,borderColor:hexA(d.color,d.top||sp.ink?1:.82),borderWidth:sp.ink?2.5:2,borderDash:d.dash||[],stepped:d.step?'before':false,order:d.top?5:10,pointRadius:0,fill:false,tension:0});else if(d.t==='fit')dss.push({type:'line',data:d.data,borderColor:d.color,borderWidth:1.5,borderDash:[5,4],order:10,pointRadius:0,fill:false,tension:0});else{const r=d.radius!=null?d.radius:5;if(d.showLine)dss.push({type:'line',_isLink:1,data:d.data,borderColor:d.color,borderWidth:sp.ink&&(d.n||0)<=1500?2.5:1.75,borderDash:d.dash||[],stepped:d.step?'before':false,order:d.top?5:10,pointRadius:0,pointHitRadius:0,fill:false,tension:0});dss.push({type:'scatter',data:d.data,clip:{left:9,top:9,right:9,bottom:9},backgroundColor:d.color,borderColor:d.color,order:d.top?-1:0,showLine:false,tension:0,pointStyle:d.shape,pointRadius:r,pointHoverRadius:r?r+2:4,pointBorderColor:sp.ink||d.color,pointBorderWidth:sp.ink&&r>=3?1.5:1,_labelInk:sp.labelInk,_errors:d.errors,_labels:d.labels,_errMode:d.errMode})}});
const P=sp.plan||{x:{},y:{}},BA=P.y.breakAt,yTk=mkTick(sp.yTickU);
const big=sp.datasets.reduce((a,d)=>a+(d.n||d.data.length),0)>1500;
cfg={type:'scatter',data:{datasets:dss},options:{responsive:true,maintainAspectRatio:false,animation:big?false:undefined,interaction:{mode:'nearest',intersect:false},scales:{x:{...axis(sp.xTickU),grid:{...axis(sp.xTickU).grid,display:gl.vertical},type:sp.xScaleType,ticks:{...axis(sp.xTickU).ticks,stepSize:sp.xScaleType!=='logarithmic'&&sp.xStep?sp.xStep:undefined},afterBuildTicks:sp.xScaleType==='logarithmic'?l125:undefined,min:sp.xMin!=null&&sp.xMin!==''?parseFloat(sp.xMin):undefined,max:P.x.max!=null?P.x.max:(sp.xMax!=null&&sp.xMax!==''?parseFloat(sp.xMax):undefined),title:{display:true,text:sp.xLabel,color:COLORS.chartAxisLabelHex,font:axFont}},y:{...axis(sp.yTickU),grid:{...axis(sp.yTickU).grid,display:gl.horizontal},type:sp.yScaleType,afterBuildTicks:sp.yScaleType==='logarithmic'?l125:BA?(sc=>{sc.ticks=[{value:sc.min},...sc.ticks.filter(t=>t.value>=BA-1e-9)]}):undefined,ticks:{...axis(sp.yTickU).ticks,stepSize:sp.yScaleType!=='logarithmic'&&sp.yStep?sp.yStep:P.y.stepSize,callback:BA?((v,i,t)=>i===0&&v<BA?'0':yTk(v,i,t)):yTk},min:BA?P.y.min:(sp.yMin!=null&&sp.yMin!==''?parseFloat(sp.yMin):undefined),max:sp.yMax!=null&&sp.yMax!==''?parseFloat(sp.yMax):P.y.max,title:{display:true,text:sp.yLabel,color:COLORS.chartAxisLabelHex,font:axFont}}},plugins:{legend:{display:false},tooltip:{filter:i=>!i.dataset._isLink},ab:abOpts,spine:{breakAt:BA}}},plugins:[bandPlugin,errPlugin,plPlugin,abPlugin,spinePlugin]}}
chart=new Chart(document.getElementById('c'),cfg);
const lg=document.getElementById('lg'),lr=document.getElementById('lr');const pos=sp.legendPosition||'bottom';
const fl=['top-right','top-left','bottom-right','bottom-left'].includes(pos);
const show=pos!=='hidden'&&sp.legend.length>0;
lg.style.display=fl&&show?'':'none';lr.style.display=!fl&&show?'':'none';
const wrapEl=document.querySelector('.wrap'),hd=document.getElementById('hd');if(pos==='top'&&sp.titleAlign!=='center'){hd.appendChild(lr);lr.style.justifyContent='';lr.style.margin='';lr.style.order=sp.titleAlign==='right'?'-1':'';lr.style.marginLeft=sp.titleAlign==='right'?'0':'';lr.style.marginRight=sp.titleAlign==='right'?'auto':''}else if(pos==='top'){wrapEl.parentNode.insertBefore(lr,wrapEl);lr.style.justifyContent='flex-end';lr.style.margin='0 0 10px'}else{wrapEl.parentNode.insertBefore(lr,wrapEl.nextSibling);lr.style.justifyContent='';lr.style.margin=''}
const chipHtml=it=>it.kind==='dash'?'<span class="dash" style="border-top:2px '+(it.dash==='dotted'?'dotted':'dashed')+' '+it.color+'"></span>':it.kind==='ramp'?'<span class="ramp" style="background:linear-gradient(90deg,'+it.from+','+it.to+')"></span>':'<span class="dot" style="background:'+it.color+(it.ring?';box-shadow:0 0 0 1.5px '+it.ring:'')+'"></span>';
if(fl&&show){lg.innerHTML=sp.legend.map(it=>'<div>'+chipHtml(it)+esc(it.name)+'</div>').join('');lg.style.top=pos.includes('top')?'14px':'';lg.style.bottom=pos.includes('bottom')?'14px':'';lg.style.left=pos.includes('left')?'14px':'';lg.style.right=pos.includes('right')?'14px':''}
else if(show){lr.innerHTML=sp.legend.map(it=>'<span>'+chipHtml(it)+esc(it.name)+'</span>').join('')}
const fi=document.getElementById('fi');
fi.innerHTML=(sp.fits||[]).map(f=>'<div class="isle"><div class="isle-name"><span class="dot" style="background:'+f.color+'"></span>'+esc(f.name)+'</div><div class="isle-line">'+esc(f.params)+'</div>'+(f.equation?'<div class="isle-line eq">'+esc(f.equation)+'</div>':'')+'</div>').join('');
fi.style.display=(sp.fits&&sp.fits.length)?'':'none'}
const tabs=document.getElementById('tabs');if(SPECS.length>1){SPECS.forEach((sp,i)=>{const b=document.createElement('button');b.className='tab';b.textContent=sp.name;b.onclick=()=>render(i);tabs.appendChild(b)})}else{tabs.style.display='none'}
render(0);
</script></body></html>`;
}