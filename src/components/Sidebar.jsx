import { useStore, DEFAULT_FONT_SIZES, nextColorFor, STANDALONE_ACCENTS, shadesForFamily, shadesForParts } from '../store';
import { defaultTable, tableFromGrid, gridFromText, tableFromSlice } from '../lib/table';
import { defaultCode, codeLang } from '../lib/codeImage';
import { LANGUAGES, LANGUAGE_IDS } from '../lib/codeHighlight';
import { buildBarModel, POINT_LABEL_CAP, ERROR_DISPLAY } from '../lib/math';
import StyleProfiles from './StyleProfiles';
import { ColorSwatch } from './ColorPicker';
import SeriesCard from './SeriesCard';
import { useRef, useState, useEffect, useMemo } from 'react';
import { gsap } from 'gsap';
import { useResizablePanel } from '../hooks/useResizablePanel';

function ChevronSmIcon() {
  return (
    <svg className="chevron-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

function CollapsibleSection({ label, defaultOpen = true, hidden = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyRef = useRef(null);
  const isFirst = useRef(true);

  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    if (isFirst.current) {
      isFirst.current = false;
      gsap.set(el, { height: open ? 'auto' : 0, opacity: open ? 1 : 0 });
      return;
    }
    gsap.killTweensOf(el);
    let tween;
    if (open) {
      gsap.set(el, { opacity: 0 });
      tween = gsap.to(el, { height: 'auto', opacity: 1, duration: 0.22, ease: 'power2.out' });
    } else {
      tween = gsap.to(el, { height: 0, opacity: 0, duration: 0.18, ease: 'power2.in' });
    }
    return () => tween?.kill();
  }, [open]);

  if (hidden) return null;
  return (
    <div className="sidebar-section">
      <button className={`section-head divider${open ? '' : ' collapsed'}`} onClick={() => setOpen(o => !o)}>
        <span className="label">{label}</span>
        <div className="line" />
        <ChevronSmIcon />
      </button>
      <div className="section-body-wrap" ref={bodyRef}>
        <div className="section-body">{children}</div>
      </div>
    </div>
  );
}

function AlignIcon({ kind }) {
  // Three text-alignment glyphs; the long/short line pattern encodes the mode.
  const rows = kind === 'center'
    ? [[5, 19], [8, 16], [5, 19], [8, 16]]
    : kind === 'right'
      ? [[7, 21], [11, 21], [7, 21], [11, 21]]
      : [[3, 17], [3, 13], [3, 17], [3, 13]];
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      {rows.map(([x1, x2], i) => <line key={i} x1={x1} x2={x2} y1={5 + i * 4.6} y2={5 + i * 4.6} />)}
    </svg>
  );
}

/** Three-way alignment segmented control for the title/subtitle block. */
function AlignSeg({ value, onChange }) {
  return (
    <div className="align-seg" role="radiogroup" aria-label="Title alignment">
      {['left', 'center', 'right'].map(a => (
        <button
          key={a}
          type="button"
          role="radio"
          aria-checked={value === a}
          className={`align-seg-btn${value === a ? ' active' : ''}`}
          title={`Align ${a}`}
          onClick={() => onChange(a)}
        >
          <AlignIcon kind={a} />
        </button>
      ))}
    </div>
  );
}

function Toggle({ checked, onChange }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
      <div className="toggle-track" />
      <div className="toggle-thumb" />
    </label>
  );
}

function Stepper({ value, min, max, step, onChange }) {
  return (
    <div className="stepper-wrap">
      <button className="stepper-btn" onClick={() => onChange(Math.max(min, parseFloat((value - step).toFixed(2))))}>−</button>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={e => onChange(parseFloat(e.target.value))}
      />
      <button className="stepper-btn" onClick={() => onChange(Math.min(max, parseFloat((value + step).toFixed(2))))}>+</button>
    </div>
  );
}

// Percentage slider with a live mono readout — bar width/gap are continuous
// visual dials, so a slider beats a stepper here.
function Slider({ value, min, max, step, onChange }) {
  return (
    <div className="slider-row">
      <input
        type="range"
        className="gt-slider"
        min={min} max={max} step={step}
        value={value}
        onChange={e => onChange(parseFloat(e.target.value))}
      />
      <span className="slider-val">{Math.round(value * 100)}%</span>
    </div>
  );
}

export default function Sidebar() {
  const { state, set, dispatch } = useStore();
  const {
    xLabel, yLabel, xUnit, yUnit,
    xTickUnit, yTickUnit,
    chartBgColor, chartLineHex, chartAxisLabelHex, chartGridThickness, gridLines,
    chartType, bar, legendPosition, legendExtras,
    titleAlign, fontSizes,
    xScaleType, yScaleType,
    xMin, xMax, yMin, yMax, xStep, yStep,
    xyAxisBreak, pointLabels, errorBars, markerStyle,
    series, datasets, activeDatasetId,
  } = state;
  const labelCount = series.filter(s => s.visible !== false)
    .reduce((a, s) => a + s.rows.filter(r => r.label).length, 0);
  const fs = fontSizes || DEFAULT_FONT_SIZES;
  const setFont = (key, v) => set('fontSizes', { ...fs, [key]: v });
  const isBar = chartType === 'bar';
  const isTable = chartType === 'table';
  const isCode = chartType === 'code';
  const noAxes = isTable || isCode;   // card holds a table or code, not a plot
  const code = { ...defaultCode(), ...(state.code || {}) };
  const setCode = (patch) => set('code', { ...code, ...patch });
  const table = state.table || defaultTable();
  const setTable = (patch) => set('table', { ...table, ...patch });
  const [pasteText, setPasteText] = useState('');
  const [tableNote, setTableNote] = useState('');
  const hasTableData = (state.table?.rows || []).some(r => Object.values(r.cells || {}).some(c => c.value));
  const replaceTable = (next, what) => {
    if (!next) { setTableNote(`couldn't read that — ${what}`); return; }
    if (hasTableData && !confirm('Replace this table? Its current rows and columns will be overwritten.')) return;
    set('table', { ...next, accent: table.accent, grid: table.grid, best: table.best });
    setTableNote('');
  };
  const fillSources = (datasets || []).filter(d => d.snapshot && d.snapshot.chartType !== 'table' && (d.snapshot.series || []).length);
  const setBar = (patch) => dispatch({ type: 'SET_BAR', patch });
  const gl = gridLines || { horizontal: true, vertical: true };
  const setGridLines = (patch) => set('gridLines', { ...gl, ...patch });

  // Every currently-live category/part color slot, so the "colors" editor
  // below only ever shows swatches that actually correspond to something on
  // the chart right now — never stale entries for a category you deleted.
  const overridableColors = useMemo(() => {
    if (!isBar) return [];
    return buildBarModel(series, bar, {
      standalone: STANDALONE_ACCENTS, shadesFor: shadesForFamily, shadesForParts,
    }).overridable;
  }, [isBar, series, bar]);

  const { width, dragging, handleProps } = useResizablePanel({
    storageKey: 'graphtool:sidebarWidth',
    defaultWidth: 380,
    min: 300,
    max: 560,
    handleSide: 'left',
  });

  return (
    <div className="sidebar-shell" style={{ width }}>
      <div className={`resize-handle${dragging ? ' dragging' : ''}`} {...handleProps} title="Drag to resize" />
      <div className="sidebar">
      <div className="sidebar-inner">

        {/* ── STYLE PROFILE ── reusable look, applies to the whole graph */}
        <StyleProfiles />

        {/* ── GRAPH ── */}
        <CollapsibleSection label="graph">
          <div className="field-group">
            <label className="field-label">chart type</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                className={`btn${chartType === 'scatter' ? ' active' : ''}`}
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={() => set('chartType', 'scatter')}
              >
                points
              </button>
              <button
                className={`btn${chartType === 'line' ? ' active' : ''}`}
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={() => set('chartType', 'line')}
              >
                line
              </button>
              <button
                className={`btn${isBar ? ' active' : ''}`}
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={() => set('chartType', 'bar')}
              >
                bars
              </button>
              <button
                className={`btn${isTable ? ' active' : ''}`}
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={() => dispatch({ type: 'SET_MANY', patch: { chartType: 'table', table: state.table || defaultTable() } })}
              >
                table
              </button>
              <button
                className={`btn${isCode ? ' active' : ''}`}
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={() => dispatch({ type: 'SET_MANY', patch: { chartType: 'code', code: state.code || defaultCode() } })}
              >
                code
              </button>
            </div>
            <div className="sidebar-hint" style={{ marginTop: 6 }}>
              {isBar
                ? 'bar mode: the x column holds category names, y holds values'
                : 'fitting is independent — set per series below, including "none"'}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div className="field-group">
              <label className="field-label">background</label>
              <ColorSwatch color={chartBgColor} onChange={hex => set('chartBgColor', hex)} />
            </div>
            <div className="field-group">
              <label className="field-label">grid &amp; axes</label>
              <ColorSwatch color={chartLineHex} onChange={hex => set('chartLineHex', hex)} />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div className="field-group">
              <label className="field-label">label color</label>
              <ColorSwatch color={chartAxisLabelHex} onChange={hex => set('chartAxisLabelHex', hex)} />
            </div>
            <div className="field-group">
              <label className="field-label">grid thickness</label>
              <Stepper
                value={chartGridThickness}
                min={0.5} max={4} step={0.5}
                onChange={v => set('chartGridThickness', v)}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div className="field-group">
              <label className="field-label">horizontal lines</label>
              <Toggle checked={gl.horizontal} onChange={v => setGridLines({ horizontal: v })} />
            </div>
            <div className="field-group">
              <label className="field-label">vertical lines</label>
              <Toggle checked={gl.vertical} onChange={v => setGridLines({ vertical: v })} />
            </div>
          </div>
          <div className="sidebar-hint" style={{ marginTop: -6, marginBottom: 4 }}>
            {isBar ? 'horizontal = value-axis gridlines · vertical = category-axis gridlines' : 'in on-screen direction — flips with bar orientation, not axis name'}
          </div>

          <div className="field-group">
            <label className="field-label">title alignment</label>
            <AlignSeg value={titleAlign || 'left'} onChange={a => set('titleAlign', a)} />
          </div>

          <div className="field-group">
            <label className="field-label">type sizes <span className="field-label-hint">px</span></label>
            <div className="type-size-grid">
              <span className="type-size-name">title</span>
              <Stepper value={fs.title} min={12} max={44} step={1} onChange={v => setFont('title', v)} />
              <span className="type-size-name">subtitle</span>
              <Stepper value={fs.subtitle} min={9} max={28} step={1} onChange={v => setFont('subtitle', v)} />
              <span className="type-size-name">axis</span>
              <Stepper value={fs.axis} min={8} max={22} step={1} onChange={v => setFont('axis', v)} />
              <span className="type-size-name">ticks</span>
              <Stepper value={fs.tick} min={7} max={16} step={1} onChange={v => setFont('tick', v)} />
            </div>
            <button
              className="btn subtle"
              style={{ alignSelf: 'flex-start', marginTop: 6, height: 26, padding: '0 10px', fontSize: 11 }}
              onClick={() => set('fontSizes', { ...DEFAULT_FONT_SIZES })}
            >
              reset sizes
            </button>
          </div>
        </CollapsibleSection>

        {/* ── LEGEND / COLOR KEY ── */}
        <CollapsibleSection label="table" hidden={!isTable}>
          <div className="field-group">
            <label className="field-label" title="Bold the best value in each row and tint its cell">best in each row</label>
            <div className="seg-row">
              {[['max', 'higher'], ['min', 'lower'], ['off', 'off']].map(([v, l]) => (
                <button key={v} className={`btn${(table.best || 'max') === v ? ' active' : ''}`} onClick={() => setTable({ best: v })}>{l}</button>
              ))}
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, alignItems: 'end' }}>
            <div className="field-group">
              <label className="field-label">highlight column</label>
              <select value={table.highlight || ''} onChange={e => setTable({ highlight: e.target.value || null })}>
                <option value="">none</option>
                {table.columns.map(c => <option key={c.id} value={c.id}>{c.name || 'Column'}</option>)}
              </select>
            </div>
            <div className="field-group">
              <label className="field-label">accent</label>
              <ColorSwatch color={table.accent || '#db6e42'} onChange={hex => setTable({ accent: hex })} />
            </div>
          </div>
          <div className="field-group">
            <label className="field-label">lines</label>
            <div className="seg-row">
              {[['full', 'full grid'], ['rows', 'rows only']].map(([v, l]) => (
                <button key={v} className={`btn${(table.grid || 'full') === v ? ' active' : ''}`} onClick={() => setTable({ grid: v })}>{l}</button>
              ))}
            </div>
          </div>
          <div className="field-group">
            <label className="field-label" title="Copy cells in Excel or Google Sheets and paste them here. First row = column names, first column = row names; a second column called Subtitle (or Benchmark / Detail) becomes the gray line under each row name.">paste from Excel / Sheets / CSV</label>
            <textarea
              className="tbl-paste"
              rows={3}
              placeholder={'paste cells here\n(first row = columns, first column = rows)'}
              value={pasteText}
              onChange={e => setPasteText(e.target.value)}
              onPaste={e => {
                const text = e.clipboardData.getData('text');
                e.preventDefault();
                replaceTable(tableFromGrid(gridFromText(text)), 'paste at least a header row and one row of cells');
                setPasteText('');
              }}
            />
            <div className="sidebar-hint">cells can carry a note: <code>67.7% (with tools)</code></div>
          </div>
          {fillSources.length > 0 && (
            <div className="field-group">
              <label className="field-label" title="Categories (x) become rows, sets become columns, ± errors become notes">fill from another tab</label>
              <select value="" onChange={e => {
                const d = fillSources.find(x => x.id === e.target.value);
                if (d) replaceTable(tableFromSlice(d.snapshot), 'that tab has no data');
              }}>
                <option value="">choose a tab…</option>
                {fillSources.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
          )}
          {tableNote && <div className="sidebar-hint">{tableNote}</div>}
          <div className="sidebar-hint">click any text in the table to edit it · right-click a column or row for highlight, move and delete</div>
        </CollapsibleSection>

        <CollapsibleSection label="code" hidden={!isCode}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, alignItems: 'end' }}>
            <div className="field-group">
              <label className="field-label">language</label>
              <select value={code.lang || 'auto'} onChange={e => setCode({ lang: e.target.value })}>
                <option value="auto">Auto ({LANGUAGES[codeLang({ ...code, lang: 'auto' })].label})</option>
                {LANGUAGE_IDS.map(id => <option key={id} value={id}>{LANGUAGES[id].label}</option>)}
              </select>
            </div>
            <div className="field-group">
              <label className="field-label">accent</label>
              <ColorSwatch color={code.accent || '#db6e42'} onChange={hex => setCode({ accent: hex })} />
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div className="field-group">
              <label className="field-label" title="Lines to highlight. Or click lines in the card: drag or shift-click for a range, click a highlighted line to clear it">highlight lines</label>
              <input type="text" value={code.highlight} placeholder="e.g. 3-5, 9" onChange={e => setCode({ highlight: e.target.value })} />
            </div>
            <div className="field-group">
              <label className="field-label" title="Number of the first line, to match the real file">first line no.</label>
              <input type="number" min="0" value={code.startLine} onChange={e => setCode({ startLine: e.target.value === '' ? 1 : Number(e.target.value) })} />
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div className="field-group">
              <label className="field-label">line numbers</label>
              <Toggle checked={code.lineNumbers} onChange={v => setCode({ lineNumbers: v })} />
            </div>
            <div className="field-group">
              <label className="field-label" title="Dotted lines from each bracket to its partner (indent levels for Python)">bracket guides</label>
              <Toggle checked={code.guides} onChange={v => setCode({ guides: v })} />
            </div>
            <div className="field-group">
              <label className="field-label">colored brackets</label>
              <Toggle checked={code.bracketColors} onChange={v => setCode({ bracketColors: v })} />
            </div>
            <div className="field-group">
              <label className="field-label">language tag</label>
              <Toggle checked={code.showTag} onChange={v => setCode({ showTag: v })} />
            </div>
            <div className="field-group">
              <label className="field-label" title="Remove the indentation every line shares, for snippets copied from deep inside a function">trim shared indent</label>
              <Toggle checked={code.dedent} onChange={v => setCode({ dedent: v })} />
            </div>
          </div>
          <div className="sidebar-hint">click a line in the card to highlight it · drag or shift-click for a range · double-click to edit · the code size follows the "axis" type size</div>
        </CollapsibleSection>

        <CollapsibleSection label="color key" hidden={noAxes}>
          <div className="field-group">
            <label className="field-label">placement</label>
            <select value={legendPosition || 'bottom'} onChange={e => set('legendPosition', e.target.value)}>
              <option value="top">In image · above plot</option>
              <option value="bottom">In image · below plot</option>
              <option value="top-right">In image · top right box</option>
              <option value="bottom-right">In image · bottom right box</option>
              <option value="bottom-left">In image · bottom left box</option>
              <option value="top-left">In image · top left box</option>
              <option value="hidden">Hidden</option>
            </select>
          </div>

          {/* Custom key entries: series get chips automatically; these add
              free-standing swatches and gradient RANGES (e.g. blue→red =
              temperature) that also render into every export. */}
          {(legendExtras || []).length > 0 && (
            <div className="key-extra-list">
              {legendExtras.map(ex => (
                <div key={ex.id} className="key-extra-row">
                  {ex.kind === 'gradient' ? (
                    <div className="key-extra-swatches">
                      <ColorSwatch small color={ex.from} onChange={hex => dispatch({ type: 'UPDATE_LEGEND_EXTRA', id: ex.id, patch: { from: hex } })} />
                      <span
                        className="legend-ramp"
                        style={{ background: `linear-gradient(90deg, ${ex.from}, ${ex.to})` }}
                      />
                      <ColorSwatch small color={ex.to} onChange={hex => dispatch({ type: 'UPDATE_LEGEND_EXTRA', id: ex.id, patch: { to: hex } })} />
                    </div>
                  ) : (
                    <ColorSwatch small color={ex.color} onChange={hex => dispatch({ type: 'UPDATE_LEGEND_EXTRA', id: ex.id, patch: { color: hex } })} />
                  )}
                  <input
                    type="text"
                    value={ex.label}
                    placeholder={ex.kind === 'gradient' ? 'e.g. Temperature (cold → hot)' : 'label'}
                    onChange={e => dispatch({ type: 'UPDATE_LEGEND_EXTRA', id: ex.id, patch: { label: e.target.value } })}
                  />
                  <button className="row-del" title="remove key entry"
                    onClick={() => dispatch({ type: 'DELETE_LEGEND_EXTRA', id: ex.id })}>
                    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          )}
          <div style={{ display: 'flex', gap: 6 }}>
            <button className="btn" style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => dispatch({ type: 'ADD_LEGEND_EXTRA', kind: 'swatch' })}>
              + swatch entry
            </button>
            <button className="btn" style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => dispatch({ type: 'ADD_LEGEND_EXTRA', kind: 'gradient' })}>
              + gradient range
            </button>
          </div>
          <div className="sidebar-hint">
            series appear in the key automatically — click their name or
            swatch right on the chart to edit; entries added here cover
            ranges like “blue → red = temperature”
          </div>
        </CollapsibleSection>

        {/* ── BARS (only when the bar chart type is active) ── */}
        {isBar && (
          <CollapsibleSection label="bars">
            <div className="field-group">
              <label className="field-label">orientation</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  className={`btn${bar.orientation !== 'horizontal' ? ' active' : ''}`}
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => setBar({ orientation: 'vertical' })}
                >
                  vertical
                </button>
                <button
                  className={`btn${bar.orientation === 'horizontal' ? ' active' : ''}`}
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => setBar({ orientation: 'horizontal' })}
                >
                  horizontal
                </button>
              </div>
            </div>

            <div className="field-group">
              <label className="field-label">bar width</label>
              <Slider value={bar.widthPct} min={0.3} max={1} step={0.02} onChange={v => setBar({ widthPct: v })} />
            </div>
            <div className="field-group">
              <label className="field-label">group width</label>
              <Slider value={bar.groupPct} min={0.4} max={1} step={0.02} onChange={v => setBar({ groupPct: v })} />
            </div>

            <div className="field-group">
              <label className="field-label">grouped bars render</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  className={`btn${bar.groupMode !== 'stacked' ? ' active' : ''}`}
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => setBar({ groupMode: 'grouped' })}
                >
                  side by side
                </button>
                <button
                  className={`btn${bar.groupMode === 'stacked' ? ' active' : ''}`}
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => setBar({ groupMode: 'stacked' })}
                >
                  overlapping
                </button>
              </div>
              <div className="sidebar-hint" style={{ marginTop: 6 }}>
                overlapping stacks a group's members into one bar per
                category, dark→light — set a series to "group with" another
                to use this
              </div>
            </div>

            <div className="field-group">
              <label className="field-label">category order</label>
              <select value={bar.categorySort || 'none'} onChange={e => setBar({ categorySort: e.target.value })}>
                <option value="none">as entered</option>
                <option value="alpha">alphabetical</option>
                <option value="numeric">numeric</option>
              </select>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div className="field-group">
                <label className="field-label">value labels</label>
                <Toggle checked={!!bar.valueLabels} onChange={v => setBar({ valueLabels: v })} />
              </div>
              <div className="field-group">
                <label className="field-label">axis break</label>
                <Toggle checked={!!bar.axisBreak} onChange={v => setBar({ axisBreak: v })} />
              </div>
            </div>

            <div className="field-group">
              <label className="field-label">coloring</label>
              <select value={bar.colorMode} onChange={e => setBar({ colorMode: e.target.value })}>
                <option value="category">Per category (palette)</option>
                <option value="series">Per series (series color)</option>
              </select>
              <div className="sidebar-hint" style={{ marginTop: 6 }}>
                per category: each category gets its own hue — grouped series
                use dark→light shades of that hue
              </div>
            </div>

            {overridableColors.length > 0 && (
              <div className="field-group">
                <label className="field-label">colors</label>
                <div className="color-override-list">
                  {overridableColors.map(entry => {
                    const isOverridden = !!(bar.colorOverrides || {})[entry.key];
                    return (
                      <div key={entry.key} className="color-override-row">
                        <ColorSwatch
                          small
                          color={entry.color}
                          onChange={hex => dispatch({ type: 'SET_BAR_COLOR_OVERRIDE', key: entry.key, hex })}
                        />
                        <span className="color-override-label" title={entry.label}>{entry.label}</span>
                        {isOverridden && (
                          <button
                            type="button"
                            className="row-del"
                            title="Reset to automatic color"
                            onClick={() => dispatch({ type: 'SET_BAR_COLOR_OVERRIDE', key: entry.key, hex: null })}
                          >
                            <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                            </svg>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="sidebar-hint" style={{ marginTop: 6 }}>
                  click a swatch to pin that color — everything else stays automatic
                </div>
              </div>
            )}
          </CollapsibleSection>
        )}

        {/* ── AXES ── */}
        <CollapsibleSection label="axes" hidden={noAxes}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div className="field-group">
              <label className="field-label">{isBar ? 'category label' : 'x label'}</label>
              <input type="text" value={xLabel} onChange={e => set('xLabel', e.target.value)} />
            </div>
            <div className="field-group">
              <label className="field-label">{isBar ? 'value label' : 'y label'}</label>
              <input type="text" value={yLabel} onChange={e => set('yLabel', e.target.value)} />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div className="field-group">
              <label className="field-label">{isBar ? 'category unit' : 'x unit'}</label>
              <input type="text" value={xUnit} placeholder="e.g. $, mo, kg" onChange={e => set('xUnit', e.target.value)} />
            </div>
            <div className="field-group">
              <label className="field-label">{isBar ? 'value unit' : 'y unit'}</label>
              <input type="text" value={yUnit} placeholder="e.g. $, mo, kg" onChange={e => set('yUnit', e.target.value)} />
            </div>
          </div>

          {/* Unit-on-ticks: "$40 · $80" instead of a unit hiding in the axis
              title. Currencies prefix, everything else suffixes. */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {!isBar && (
              <div className="toggle-row">
                <span className="toggle-label">x unit on ticks</span>
                <Toggle checked={!!xTickUnit} onChange={v => set('xTickUnit', v)} />
              </div>
            )}
            <div className="toggle-row">
              <span className="toggle-label">{isBar ? 'unit on ticks' : 'y unit on ticks'}</span>
              <Toggle checked={!!yTickUnit} onChange={v => set('yTickUnit', v)} />
            </div>
          </div>

          {/* Scale type — a category axis has no linear/log notion, so in bar
              mode only the value axis controls remain. */}
          {!isBar && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div className="field-group">
                <label className="field-label">x scale</label>
                <select value={xScaleType} onChange={e => set('xScaleType', e.target.value)}>
                  <option value="linear">Linear</option>
                  <option value="logarithmic">Log</option>
                </select>
              </div>
              <div className="field-group">
                <label className="field-label">y scale</label>
                <select value={yScaleType} onChange={e => set('yScaleType', e.target.value)}>
                  <option value="linear">Linear</option>
                  <option value="logarithmic">Log</option>
                </select>
              </div>
            </div>
          )}

          {/* Axis range overrides */}
          {!isBar && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div className="field-group">
                <label className="field-label">x min</label>
                <input type="text" placeholder="auto" value={xMin ?? ''} onChange={e => set('xMin', e.target.value || null)} />
              </div>
              <div className="field-group">
                <label className="field-label">x max</label>
                <input type="text" placeholder="auto" value={xMax ?? ''} onChange={e => set('xMax', e.target.value || null)} />
              </div>
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div className="field-group">
              <label className="field-label">{isBar ? 'value min' : 'y min'}</label>
              <input type="text" placeholder="auto" value={yMin ?? ''} onChange={e => set('yMin', e.target.value || null)} />
            </div>
            <div className="field-group">
              <label className="field-label">{isBar ? 'value max' : 'y max'}</label>
              <input type="text" placeholder="auto" value={yMax ?? ''} onChange={e => set('yMax', e.target.value || null)} />
            </div>
          </div>
          {!isBar && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div className="field-group">
                <label className="field-label" title="Distance between x ticks, e.g. 6 for hours (ignored on log axes)">x tick step</label>
                <input type="text" placeholder="auto" value={xStep ?? ''} onChange={e => set('xStep', e.target.value || null)} />
              </div>
              <div className="field-group">
                <label className="field-label" title="Distance between y ticks (ignored on log axes)">y tick step</label>
                <input type="text" placeholder="auto" value={yStep ?? ''} onChange={e => set('yStep', e.target.value || null)} />
              </div>
            </div>
          )}
          {!isBar && (
            <div className="toggle-row">
              <span className="toggle-label" title="Shown when y min is above zero">axis break at baseline</span>
              <Toggle checked={!!xyAxisBreak} onChange={v => set('xyAxisBreak', v)} />
            </div>
          )}
          {!isBar && xyAxisBreak && (
            <div className="sidebar-hint">the y axis starts at the first round number under your data (or your y min) and a cut marks the skipped space down to 0</div>
          )}
          {!isBar && (
            <div className="field-group">
              <label className="field-label" title="Outlined: bigger markers with a dark ring; point labels and key dots use the same ink">markers</label>
              <select value={markerStyle || 'outlined'} onChange={e => set('markerStyle', e.target.value)}>
                <option value="outlined">Outlined</option>
                <option value="flat">Flat dots</option>
              </select>
            </div>
          )}
          {!isBar && (
            <div className="field-group">
              <label className="field-label" title="Auto: error bars once points are far enough apart to read them, a shaded band when dense (only if it is wider than a few pixels)">error bars</label>
              <select value={errorBars || 'auto'} onChange={e => set('errorBars', e.target.value)}>
                {ERROR_DISPLAY.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
          )}
          {!isBar && (
            <div className="toggle-row">
              <span className="toggle-label" title="Draw each point's label text on the chart (labels always show in tooltips)">point labels on chart</span>
              <Toggle checked={!!pointLabels} onChange={v => set('pointLabels', v)} />
            </div>
          )}
          {!isBar && pointLabels && labelCount === 0 && (
            <div className="sidebar-hint">no points have a label yet — fill the label column</div>
          )}
          {!isBar && pointLabels && labelCount > POINT_LABEL_CAP && (
            <div className="sidebar-hint">
              {labelCount.toLocaleString()} labelled points — labels stay hidden above {POINT_LABEL_CAP} so the chart stays responsive
            </div>
          )}
          {isBar && (
            <div className="sidebar-hint">
              tip: setting a non-zero value min? turn on the axis break so
              readers know the baseline is truncated
            </div>
          )}
        </CollapsibleSection>

        {/* ── DATASETS (roadmap item 5) ── */}
        <CollapsibleSection label="datasets" defaultOpen={datasets.length > 1}>
          <div className="dataset-list">
            {datasets.map(d => {
              const active = d.id === activeDatasetId;
              return (
                <div key={d.id} className={`dataset-row${active ? ' active' : ''}`}>
                  <button
                    className="dataset-row-dot"
                    title={active ? 'Active dataset' : 'Switch to this dataset'}
                    onClick={() => !active && dispatch({ type: 'SWITCH_DATASET', id: d.id })}
                  />
                  <input
                    className="dataset-row-name"
                    type="text"
                    value={d.name}
                    onChange={e => dispatch({ type: 'RENAME_DATASET', id: d.id, name: e.target.value })}
                    onFocus={() => !active && dispatch({ type: 'SWITCH_DATASET', id: d.id })}
                  />
                  <button
                    className="row-del"
                    title="delete dataset"
                    disabled={datasets.length <= 1}
                    onClick={() => {
                      if (datasets.length <= 1) return;
                      if (confirm(`Delete dataset "${d.name}"? Its series are removed with it.`)) {
                        dispatch({ type: 'DELETE_DATASET', id: d.id });
                      }
                    }}
                  >
                    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                    </svg>
                  </button>
                </div>
              );
            })}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn" style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => dispatch({ type: 'ADD_DATASET' })}>
              + duplicate current
            </button>
            <button className="btn" style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => dispatch({ type: 'ADD_DATASET', blank: true })}>
              + blank
            </button>
          </div>
          <div className="sidebar-hint">
            with 2+ datasets, switcher tabs appear above the chart — each tab
            is a full snapshot of series, titles &amp; axes
          </div>
        </CollapsibleSection>

        {/* ── DATA SERIES ── */}
        <CollapsibleSection label="data series" hidden={noAxes}>
          <div className="series-list">
            {series.map(s => <SeriesCard key={s.id} series={s} />)}
          </div>
          <button
            className="btn primary"
            style={{ justifyContent: 'center' }}
            title="New series takes the next brand color"
            onClick={() => dispatch({ type: 'ADD_SERIES' })}
          >
            <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            add series
            <span className="legend-dot next-color-dot" style={{ background: nextColorFor(series) }} />
          </button>
        </CollapsibleSection>

      </div>
      </div>
    </div>
  );
}