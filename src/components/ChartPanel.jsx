import { useEffect, useRef, useCallback, forwardRef, useImperativeHandle } from 'react';
import {
  Chart,
  ScatterController,
  LineController,
  BarController,
  LinearScale,
  LogarithmicScale,
  CategoryScale,
  PointElement,
  LineElement,
  BarElement,
  Tooltip,
  Filler,
  Decimation,
} from 'chart.js';
import zoomPlugin from 'chartjs-plugin-zoom';
import {
  computeFit, buildBarModel,
  errorBarPlugin, pointLabelPlugin, valueLabelPlugin, axisBreakPlugin, stackTotalPlugin,
  makeTickFormatter, hexToRgba, fmt, POINT_LABEL_CAP,
  LOD_MIN_POINTS, lodInitial, lodSubset, lodBounds, viewStyle, isXSorted, dashFor,
  chartInk, axisPlan, log125Ticks, breakTicks,
} from '../lib/math';
import { useTheme } from '../theme';
import { resolveChartColors, STANDALONE_ACCENTS, shadesForFamily, shadesForParts } from '../store';

Chart.register(
  ScatterController,
  LineController,
  BarController,
  LinearScale,
  LogarithmicScale,
  CategoryScale,
  PointElement,
  LineElement,
  BarElement,
  Tooltip,
  Filler,
  Decimation,
  zoomPlugin,
);

// Measure a series as it sits on screen: average pixel gap between visible
// raw points, and the median on-screen half-height of its ±y errors.
function measureView(src, sorted, scales, area) {
  const { x: sx, y: sy } = scales;
  // Spacing for x-sorted series is HORIZONTAL (noise that zig-zags up and
  // down doesn't spread points apart); unsorted ones use area per point.
  let count = 0, xFirst = null, xLast = null;
  const halves = [];
  const stride = Math.max(1, Math.floor(src.data.length / 400)); // even sample across the series
  for (let i = 0; i < src.data.length; i++) {
    const p = src.data[i];
    const px = sx.getPixelForValue(p.x), py = sy.getPixelForValue(p.y);
    if (!(px >= area.left && px <= area.right && py >= area.top && py <= area.bottom)) continue;
    count++;
    if (xFirst === null) xFirst = px;
    xLast = px;
    const e = src.errors[i]?.yerr;
    if (e && i % stride === 0) {
      const h = Math.abs(sy.getPixelForValue(p.y + e) - py);
      if (isFinite(h)) halves.push(h);
    }
  }
  const spacing = count < 2 ? 99
    : sorted ? Math.abs(xLast - xFirst) / (count - 1)
    : Math.sqrt((area.width * area.height) / count);
  halves.sort((a, b) => a - b);
  // 75th percentile: a band that is wide for a good part of the run counts.
  return { spacing, bandPx: halves.length ? halves[Math.floor(halves.length * 0.75)] : 0 };
}

// Re-pick visible points (dense series) and restyle every series for the
// current view: marker size, connect-the-dots, error bars/band/none.
function refreshLod(chart) {
  if (!chart?.chartArea || !chart.scales?.x) return;
  let changed = false;
  chart.data.datasets.forEach(ds => {
    if (!ds._src) return;
    if (ds._lod) {
      const sub = lodSubset(ds._src, chart.scales, chart.chartArea);
      ds.data = sub.data; ds._errors = sub.errors; ds._labels = sub.labels;
    }
    const v = measureView(ds._src, ds._sorted, chart.scales, chart.chartArea);
    const st = viewStyle({ ...ds._styleIn, spacing: v.spacing, bandPx: v.bandPx, sorted: ds._sorted });
    ds.pointRadius = st.radius;
    ds.pointHoverRadius = st.radius ? st.radius + 2 : 4;
    // Ink ring only where the marker is big enough for it to read as a ring.
    ds.pointBorderWidth = ds._ink && st.radius >= 3 ? 1.5 : 0;
    ds.showLine = false;
    if (ds._link) { ds._link.data = ds.data; ds._link.showLine = st.showLine; }
    ds._errMode = st.errMode;
    changed = true;
  });
  if (changed) chart.update('none');
}
// Coalesce bursts of wheel/drag events into one refresh per frame.
// A timer backs up the frame callback, which browsers pause in background
// or unpainted views; whichever fires first runs the refresh.
function scheduleLod(chart) {
  if (!chart || chart._lodPending) return;
  chart._lodPending = true;
  const run = () => {
    if (!chart._lodPending) return;
    chart._lodPending = false;
    cancelAnimationFrame(frame); clearTimeout(timer);
    if (chart.canvas) refreshLod(chart);
  };
  const frame = requestAnimationFrame(run);
  const timer = setTimeout(run, 60);
}

const ChartPanel = forwardRef(function ChartPanel({ state }, ref) {
  const canvasRef   = useRef(null);
  const chartRef    = useRef(null);
  const wrapRef     = useRef(null);
  const { theme } = useTheme();

  const {
    series,
    xLabel, yLabel, xUnit, yUnit,
    xTickUnit, yTickUnit,
    chartGridThickness,
    gridLines,
    xScaleType, yScaleType,
    xMin, xMax, yMin, yMax,
    xyAxisBreak,
    xStep, yStep,
    chartType,
    bar,
    fontSizes,
    pointLabels,
    errorBars,
    markerStyle,
  } = state;

  // Zoom reset is the only imperative surface the outside world needs
  // (context menu + palette); everything else flows through the store.
  useImperativeHandle(ref, () => ({
    resetZoom: () => { chartRef.current?.resetZoom?.(); scheduleLod(chartRef.current); },
  }), []);

  // Resolved at render/build time (not via a store dispatch) so the chart
  // never lags a beat behind the rest of the UI when the theme is toggled.
  const { chartBgColor, chartLineHex, chartAxisLabelHex } = resolveChartColors(state, theme);

  const buildChart = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const xLabelFull = xLabel + (xUnit ? ` (${xUnit})` : '');
    const yLabelFull = yLabel + (yUnit ? ` (${yUnit})` : '');
    const thick      = chartGridThickness;
    const gridColor  = hexToRgba(chartLineHex, 0.35);
    const borderCol  = hexToRgba(chartLineHex, 0.45);
    const tickColor  = hexToRgba(chartLineHex, 0.7);

    const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const tooltipBg = cssVar('--surface-2') || '#1e1e1e';
    const tooltipBorder = cssVar('--border-hover') || 'rgba(255,255,255,0.08)';
    const tooltipTitleColor = cssVar('--text') || '#fff';
    const tooltipBodyColor = cssVar('--text-2') || '#ccc';

    wrapRef.current.style.background = chartBgColor;
    if (chartRef.current) { chartRef.current.destroy(); chartRef.current = null; }

    // Adjustable type scale (sidebar -> graph -> typography). Ticks and axis
    // headers are the two chart-side consumers; title/subtitle are drawn by
    // the card header / export composer from the same fontSizes object.
    const fs = fontSizes || {};
    const gl = gridLines || { horizontal: true, vertical: true };
    const tickSize  = fs.tick  || 10;
    const axisSize  = fs.axis  || 12;
    const xTicks = makeTickFormatter(xUnit, xTickUnit);
    const yTicks = makeTickFormatter(yUnit, yTickUnit);
    // Readable axes: sans-serif tick numbers in the label color (not faint
    // grid gray), and darker axis lines than the gridlines.
    const scaleBase = (unitFmt) => ({
      grid:   { color: gridColor, lineWidth: thick },
      border: { color: hexToRgba(chartAxisLabelHex, 0.75), width: thick },
      ticks:  { callback: unitFmt, color: chartAxisLabelHex, font: { family: 'Inter', size: tickSize + 1 } },
    });
    const axisTitle = (text) => ({
      display: true, text,
      color: chartAxisLabelHex,
      font: { family: 'Inter', size: axisSize + 1, weight: '500' },
    });
    const tooltipBase = {
      backgroundColor: tooltipBg,
      borderColor: tooltipBorder,
      borderWidth: 1,
      titleColor: tooltipTitleColor,
      bodyColor: tooltipBodyColor,
      titleFont: { family: 'Inter', size: 11 },
      bodyFont: { family: 'IBM Plex Mono', size: 10 },
      padding: 8,
      displayColors: true,
    };
    // Every custom plugin self-gates on dataset markers / options, so the
    // same array serves both chart modes.
    const inlinePlugins = [errorBarPlugin, pointLabelPlugin, valueLabelPlugin, axisBreakPlugin, stackTotalPlugin];

    // ── Bar branch (roadmap item 1) ─────────────────────────────────────────
    if (chartType === 'bar') {
      const model = buildBarModel(series, bar, {
        standalone: STANDALONE_ACCENTS,
        shadesFor: shadesForFamily,
        shadesForParts,
      });
      const horizontal = bar.orientation === 'horizontal';
      const stacking = model.stacked;
      // A stack id shared by only one dataset renders identically to no
      // stack — but the total-label plugin would still draw a redundant
      // duplicate of that one value, so it only gets _stackId when at least
      // one other dataset actually shares its stack.
      const stackSizes = {};
      model.datasets.forEach(d => { stackSizes[d.stackId] = (stackSizes[d.stackId] || 0) + 1; });

      const datasets = model.datasets.map(ds => ({
        type: 'bar',
        label: ds.label,
        data: ds.data,
        backgroundColor: ds.colors, // array (per-category mode) or single hex
        borderRadius: 6,
        borderSkipped: horizontal ? 'left' : 'bottom', // round only the free end
        barPercentage: bar.widthPct,
        categoryPercentage: bar.groupPct,
        // Stacking: parts (rows sharing a category within one series) are
        // always in their own series-scoped stack; cross-series groups only
        // share ONE stack when groupMode is 'stacked' (see buildBarModel).
        stack: ds.stackId,
        // Consumed by errorBarPlugin / valueLabelPlugin / stackTotalPlugin:
        _errors: ds.errors,
        _errColor: chartAxisLabelHex,
        _valueLabels: bar.valueLabels ? ds.data.map(v => (v === null ? null : fmt(v, 2))) : null,
        _valueLabelColor: chartAxisLabelHex,
        _stackId: stackSizes[ds.stackId] > 1 ? ds.stackId : null,
      }));

      // Category axis: gridlines off (the reference charts draw value-axis
      // gridlines only), no tick formatter (labels are the category strings).
      const catAxis = {
        grid: { display: false },
        border: { color: borderCol, width: thick },
        ticks: { color: chartAxisLabelHex, font: { family: 'Inter', size: Math.max(10, tickSize + 1), weight: '500' } },
        title: axisTitle(xLabel ? xLabelFull : ''),
        stacked: stacking,
      };
      if (!xLabel) catAxis.title.display = false;
      // Leave room for error bars (and the value label above them): the auto
      // range covers value + error, not just the bar tops. Stacked bars
      // already size to their totals.
      let barTop = -Infinity;
      if (!stacking) {
        model.datasets.forEach(ds => ds.data.forEach((v, i) => {
          if (v === null || v === undefined) return;
          const e = ds.errors?.[i]?.yerr || 0;
          if (v + e > barTop) barTop = v + e;
        }));
      }
      const valAxis = {
        ...scaleBase(yTicks),
        suggestedMax: isFinite(barTop) ? barTop * (bar.valueLabels ? 1.08 : 1.02) : undefined,
        min: yMin !== null && yMin !== '' ? parseFloat(yMin) : undefined,
        max: yMax !== null && yMax !== '' ? parseFloat(yMax) : undefined,
        title: axisTitle(yLabelFull),
        stacked: stacking,
      };

      chartRef.current = new Chart(canvas, {
        type: 'bar',
        data: { labels: model.labels, datasets },
        plugins: inlinePlugins,
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 200 },
          indexAxis: horizontal ? 'y' : 'x',
          layout: { padding: {
            top: horizontal ? 22 : (stacking && bar.valueLabels ? 38 : 22),
            right: horizontal ? (stacking && bar.valueLabels ? 60 : 44) : 18,
            bottom: 12, left: 4,
          } },
          scales: (() => {
            const s = horizontal ? { x: valAxis, y: catAxis } : { x: catAxis, y: valAxis };
            // Applied AFTER the orientation swap so "vertical"/"horizontal"
            // always mean physical screen direction — category vs. value
            // axis flips between x/y depending on orientation, but a
            // Chart.js x-scale always draws vertical lines and a y-scale
            // always draws horizontal ones, regardless of indexAxis.
            s.x.grid = { ...s.x.grid, display: gl.vertical };
            s.y.grid = { ...s.y.grid, display: gl.horizontal };
            return s;
          })(),
          plugins: {
            legend: { display: false },
            tooltip: {
              ...tooltipBase,
              callbacks: {
                label: ctx => {
                  const v = ctx.raw;
                  const err = ctx.dataset._errors?.[ctx.dataIndex]?.yerr;
                  return `${ctx.dataset.label}: ${fmt(v)}${err ? ` ± ${fmt(err)}` : ''}`;
                },
              },
            },
            // Category-axis zoom/pan is disorienting (bars slide off their
            // labels) — the reference charts are static, so bar mode is too.
            zoom: {
              zoom: { wheel: { enabled: false }, pinch: { enabled: false } },
              pan: { enabled: false },
            },
            axisBreak: {
              enabled: !!bar.axisBreak,
              bg: chartBgColor,
              color: chartAxisLabelHex,
              lineWidth: thick,
            },
          },
        },
      });
      return;
    }

    // ── Scatter / line branch (original behavior, plus fit tagging) ─────────
    const datasets = [];

    // Big-data mode: thousands of points make per-point animation, 5px
    // markers and label layout the bottleneck, so scale them down.
    const visibleSeries = series.filter(s => s.visible !== false);
    const totalPts = visibleSeries.reduce((a, s) => a + s.rows.length, 0);
    const bigData = totalPts > 1500;
    const labelCount = visibleSeries.reduce((a, s) => a + s.rows.filter(r => r.label).length, 0);
    const drawLabels = !!pointLabels && labelCount <= POINT_LABEL_CAP;
    const outlined = (markerStyle || 'outlined') === 'outlined';
    const ink = chartInk(chartBgColor);

    series.forEach(s => {
      if (s.visible === false) return;

      const fit = computeFit(s.rows, s.fitType);
      if (fit.n === 0) return;

      // Raw connecting line — independent of fitting. Drawn first so point
      // markers sit on top of it. A slight alpha (rather than full opacity)
      // means two crossing lines blend naturally at the intersection instead
      // of one flatly occluding the other.
      const drawAs = s.drawAs || 'auto';
      const lineChart = chartType === 'line' && drawAs !== 'points';
      // Layering: Chart.js paints higher `order` first. ALL lines (fits,
      // connecting lines) go down before ANY markers, so a line never crosses
      // over a point. "Draw on top" lifts a series within each layer.
      const order = s.onTop ? -1 : 0;          // point layer
      const lineOrder = s.onTop ? 5 : 10;      // line layer
      // Step: hold each value until the next point, then jump (Chart.js calls this 'before').
      const stepped = s.lineShape === 'step' ? 'before' : false;
      const dash = dashFor(s.lineStyle);
      if (lineChart) {
        const sorted = [...fit.pts].sort((a, b) => a.x - b.x);
        datasets.push({
          type: 'line',
          label: s.name + ' (line)',
          data: sorted.map(p => ({ x: p.x, y: p.y })),
          // Pre-parsed + sorted lets Chart.js decimate long lines (LTTB)
          // down to what the canvas can actually show.
          parsing: false,
          normalized: true,
          borderColor: hexToRgba(s.color, s.onTop || outlined ? 1 : 0.82),
          backgroundColor: 'transparent',
          borderWidth: bigData ? 1.5 : outlined ? 2.5 : 2,
          borderDash: dash,
          borderCapStyle: s.lineStyle === 'dotted' ? 'round' : 'butt',
          order: lineOrder,
          stepped,
          pointRadius: 0,
          fill: false,
          tension: 0,
        });
      }

      // Scatter points. Size, connect-the-dots and error style are set per
      // view by refreshLod() → viewStyle(); these are just first-draw values.
      const n = fit.pts.length;
      const radius = n > 1000 ? (lineChart ? 0 : 2) : n > 300 ? 3 : 5;
      const src = {
        data: fit.pts.map(p => ({ x: p.x, y: p.y })),
        errors: fit.pts.map(p => ({ xerr: p.xerr, yerr: p.yerr })),
        labels: fit.pts.map(p => p.label),
      };
      // Dense series start from a light subset; refreshLod() swaps in the
      // exact visible set once the chart has a layout.
      const dense = n > LOD_MIN_POINTS;
      const first = dense ? lodInitial(src) : src;
      const pointLayer = {
        type: 'scatter',
        label: s.name + ' (data)',
        data: first.data,
        _errors: first.errors,
        _labels: first.labels,
        _src: src,
        _lod: dense,
        _sorted: isXSorted(src.data),
        _styleIn: {
          drawAs,
          errors: errorBars || 'auto',
          hasErr: src.errors.some(e => e.yerr || e.xerr),
          lineDrawnSeparately: lineChart,
          maxR: outlined ? 6 : 5,
        },
        _ink: outlined,
        pointBorderColor: outlined ? ink.marker : s.color,
        pointHoverBorderColor: outlined ? ink.marker : s.color,
        _errMode: 'none',
        // Let markers on the plot edge (x = 0, x = max…) draw whole instead of
        // being cut in half; still clipped a few px out so zoomed views stay tidy.
        clip: { left: 9, top: 9, right: 9, bottom: 9 },
        backgroundColor: s.color,
        borderColor: s.color, // also the error bar/band and label ink
        borderWidth: bigData ? 1.5 : outlined ? 2.5 : 1.75, // connect-the-dots line (when shown)
        borderDash: dash,
        borderCapStyle: s.lineStyle === 'dotted' ? 'round' : 'butt',
        order,
        pointStyle: s.pointShape || 'circle',
        pointRadius: radius,
        pointHoverRadius: radius ? radius + 2 : 4,
        showLine: false,
        tension: 0,
      };
      // Connect-the-dots line for points/auto/both modes, as its own layer
      // (data kept in sync by refreshLod; drawn in data order, like showLine).
      if (!lineChart) {
        pointLayer._link = {
          type: 'line',
          label: s.name + ' (link)',
          _isLink: true,
          data: first.data,
          showLine: false,
          borderColor: s.color,
          backgroundColor: 'transparent',
          borderWidth: bigData ? 1.5 : outlined ? 2.5 : 1.75,
          borderDash: dash,
          borderCapStyle: s.lineStyle === 'dotted' ? 'round' : 'butt',
          pointRadius: 0,
          pointHitRadius: 0,
          fill: false,
          tension: 0,
          stepped,
          order: lineOrder,
        };
        datasets.push(pointLayer._link);
      }
      datasets.push(pointLayer);

      // Fit curve — sampled across the data range so curved fits render
      // smoothly. `_isFit` tells the label collision engine to IGNORE this
      // polyline as an obstacle (labels may sit over a faint dashed fit).
      if (fit.valid && fit.predict && s.fitType !== 'none') {
        // Loop, not Math.min(...xs): spreading 100k+ args overflows the stack.
        let minX = Infinity, maxX = -Infinity;
        fit.pts.forEach(p => { if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x; });
        const pad  = (maxX - minX) * 0.08 || 1;
        let lo = minX - pad, hi = maxX + pad;
        // power/exponential fits with a positivity requirement shouldn't
        // extend the curve into x <= 0 (undefined / non-physical region)
        if (fit.requiresPositive && lo <= 0) lo = minX;
        if (fit.requiresNegative && hi >= 0) hi = maxX;

        const SAMPLES = 60;
        const curve = [];
        let prevX = lo;
        for (let i = 0; i <= SAMPLES; i++) {
          const x = lo + (hi - lo) * (i / SAMPLES);
          // a curve with a pole (inverse fit) gets a gap there, not a
          // vertical line joining -infinity to +infinity
          if (fit.breakAt !== undefined && i > 0 && (prevX - fit.breakAt) * (x - fit.breakAt) <= 0) {
            curve.push({ x: fit.breakAt, y: null });
          }
          prevX = x;
          if (x === fit.breakAt) continue;
          const y = fit.predict(x);
          if (isFinite(y)) curve.push({ x, y });
        }

        datasets.push({
          type: 'line',
          label: s.name + ' (fit)',
          _isFit: true,
          order: lineOrder,
          data: curve,
          borderColor: s.color,
          borderWidth: 1.5,
          borderDash: [5, 4],
          pointRadius: 0,
          fill: false,
          tension: 0,
        });
      }
    });

    // Auto axis ranges must cover the FULL data, not the drawn subset.
    const lb = lodBounds(datasets.filter(d => d._src).map(d => d._src),
      xScaleType === 'logarithmic', yScaleType === 'logarithmic');
    const plan = axisPlan(datasets.filter(d => d._src).map(d => d._src.data), {
      xLog: xScaleType === 'logarithmic', yLog: yScaleType === 'logarithmic',
      xMin, xMax, yMin, yMax, breakOn: !!xyAxisBreak, yStep,
    });
    const breakAt = plan.y.breakAt;
    const xTickFn = xTicks, yTickFn = yTicks;

    chartRef.current = new Chart(canvas, {
      type: 'scatter',
      data: { datasets },
      plugins: inlinePlugins,
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: bigData ? false : { duration: 200 },
        onResize: (chart) => scheduleLod(chart),
        interaction: { mode: 'nearest', intersect: false },
        // bottom padding is back to normal: the fit read-outs now live in
        // their own islands BELOW the chart card, not overlaid on the plot.
        layout: { padding: { top: 14, right: 18, bottom: 10, left: 4 } },
        scales: (() => {
          const xBase = scaleBase(xTicks), yBase = scaleBase(yTicks);
          return {
            x: {
              ...xBase,
              grid: { ...xBase.grid, display: gl.vertical },
              type: xScaleType,
              position: 'bottom',
              suggestedMin: lb?.x0, suggestedMax: lb?.x1,
              min: xMin !== null && xMin !== '' ? parseFloat(xMin) : undefined,
              max: plan.x.max ?? (xMax !== null && xMax !== '' ? parseFloat(xMax) : undefined),
              ticks: { ...xBase.ticks, includeBounds: false, callback: xTickFn,
                stepSize: xScaleType !== 'logarithmic' && parseFloat(xStep) > 0 ? parseFloat(xStep) : undefined },
              afterBuildTicks: xScaleType === 'logarithmic' ? log125Ticks : undefined,
              title: axisTitle(xLabelFull),
            },
            y: {
              ...yBase,
              grid: { ...yBase.grid, display: gl.horizontal },
              type: yScaleType,
              suggestedMin: breakAt ? undefined : lb?.y0, suggestedMax: lb?.y1,
              min: breakAt ? plan.y.min : (yMin !== null && yMin !== '' ? parseFloat(yMin) : undefined),
              max: yMax !== null && yMax !== '' ? parseFloat(yMax) : plan.y.max,
              ticks: {
                ...yBase.ticks, includeBounds: false,
                stepSize: yScaleType !== 'logarithmic' && parseFloat(yStep) > 0 ? parseFloat(yStep) : plan.y.stepSize,
                // the baseline under a break is always labelled 0
                callback: breakAt ? (v, i, t) => (i === 0 && v < breakAt ? '0' : yTickFn(v, i, t)) : yTickFn,
              },
              afterBuildTicks: yScaleType === 'logarithmic' ? log125Ticks
                : breakAt ? (sc) => breakTicks(sc, breakAt) : undefined,
              title: axisTitle(yLabelFull),
            },
          };
        })(),
        plugins: {
          legend: { display: false },
          decimation: { enabled: true, algorithm: 'lttb', samples: 1000, threshold: 2000 },
          pointLabels: { enabled: drawLabels, color: outlined ? ink.label : null },
          tooltip: {
            filter: item => !item.dataset._isLink,
            ...tooltipBase,
            callbacks: {
              label: ctx => {
                const p = ctx.raw;
                const label = ctx.dataset._labels?.[ctx.dataIndex];
                return label
                  ? `${label} — ${xLabel}: ${p.x}   ${yLabel}: ${p.y}`
                  : `${xLabel}: ${p.x}   ${yLabel}: ${p.y}`;
              },
            },
          },
          zoom: {
            zoom: {
              wheel: { enabled: true },
              pinch: { enabled: true },
              mode: 'xy',
              onZoom: ({ chart }) => scheduleLod(chart),
              onZoomComplete: ({ chart }) => scheduleLod(chart),
            },
            pan: {
              enabled: true,
              mode: 'xy',
              onPan: ({ chart }) => scheduleLod(chart),
              onPanComplete: ({ chart }) => scheduleLod(chart),
            },
          },
          // The break only makes an honest claim when the baseline really is
          // truncated, so it needs BOTH the toggle and a y-min override.
          axisBreak: {
            enabled: !!breakAt,
            style: 'spine',
            breakAt,
            bg: chartBgColor,
            color: chartAxisLabelHex,
            lineWidth: thick,
          },
        },
      },
    });
    refreshLod(chartRef.current);
  }, [series, xLabel, yLabel, xUnit, yUnit, xTickUnit, yTickUnit, chartBgColor, chartLineHex, chartAxisLabelHex, chartGridThickness, gridLines, xScaleType, yScaleType, xMin, xMax, yMin, yMax, xyAxisBreak, xStep, yStep, chartType, bar, fontSizes, pointLabels, errorBars, markerStyle]);

  useEffect(() => {
    buildChart();
    return () => { if (chartRef.current) { chartRef.current.destroy(); chartRef.current = null; } };
  }, [buildChart]);

  // Reset zoom on double-click (no-op for bar mode where zoom is disabled)
  const handleDoubleClick = () => {
    if (chartRef.current) { chartRef.current.resetZoom(); scheduleLod(chartRef.current); }
  };

  return (
    <div
      ref={wrapRef}
      id="chartCanvasWrap"
      style={{
        flex: 1,
        minHeight: 0,
        position: 'relative',
        borderRadius: 'var(--radius-panel)',
        overflow: 'hidden',
        border: '1px solid var(--border)',
      }}
      onDoubleClick={handleDoubleClick}
    >
      <canvas
        ref={canvasRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
      />
    </div>
  );
});

export default ChartPanel;