import { useRef, useEffect, useState } from 'react';
import { gsap } from 'gsap';
import { useStore } from '../store';
import { ColorSwatch } from './ColorPicker';
import {
  computeFit, fmt, fmtPM, parseXYImportRows, parseBarImportRows,
  POINT_SHAPES, FIT_TYPES, DRAW_AS, LINE_STYLES, LINE_SHAPES, describeSeries,
} from '../lib/math';
import ImportDialog from './ImportDialog';
import { useRowLimit, RowLimitBar } from './RowLimit';
import { useContextMenu } from './ContextMenu';
import Papa from 'papaparse';

function ChevronIcon({ className }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}
function TrashIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6"/>
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
      <path d="M10 11v6"/><path d="M14 11v6"/>
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
    </svg>
  );
}
function PlusIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
    </svg>
  );
}
function CloseIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
    </svg>
  );
}
function UploadIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
      <polyline points="17 8 12 3 7 8"/>
      <line x1="12" y1="3" x2="12" y2="15"/>
    </svg>
  );
}
function DuplicateIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="9" width="13" height="13" rx="2"/>
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
    </svg>
  );
}
function EyeIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/>
      <circle cx="12" cy="12" r="3"/>
    </svg>
  );
}
function EyeOffIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-7 0-11-7-11-7a18.5 18.5 0 0 1 4.22-5.06"/>
      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 7 11 7a18.5 18.5 0 0 1-2.16 3.19"/>
      <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/>
      <line x1="1" y1="1" x2="23" y2="23"/>
    </svg>
  );
}
function SortAscIcon({ className }) {
  return (
    <svg className={className || 'i'} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 5h10"/><path d="M11 9h7"/><path d="M11 13h4"/>
      <path d="M3 17l3 3 3-3"/><path d="M6 18V4"/>
    </svg>
  );
}

export default function SeriesCard({ series: s }) {
  const { state, dispatch } = useStore();
  const fileInputRef = useRef(null);
  const cardRef = useRef(null);
  const bodyWrapRef = useRef(null);
  const isFirstRender = useRef(true);
  const menu = useContextMenu();

  // Bar mode reshapes this card: the x column is a free-text CATEGORY,
  // shapes/fits don't apply, and a "group with" select drives grouped bars.
  const isBar = state.chartType === 'bar';
  const otherSeries = state.series.filter(o => o.id !== s.id);
  const leader = s.pairWith !== null ? state.series.find(o => o.id === s.pairWith) : null;
  const followers = state.series.filter(o => o.pairWith === s.id);
  // Only root series (not already following someone) can be picked as a
  // leader — chaining follower-of-a-follower would break the render model,
  // which only resolves one level. The current selection stays visible even
  // if it's a legacy edge case, so an existing pairing never silently
  // disappears from the dropdown.
  const leaderChoices = otherSeries.filter(o => o.pairWith === null || o.id === s.pairWith);

  const update = (patch) => dispatch({ type: 'UPDATE_SERIES', id: s.id, patch });
  const updateRow = (rowIdx, key, value) =>
    dispatch({ type: 'UPDATE_ROW', seriesId: s.id, rowIdx, key, value });

  const [sortDir, setSortDir] = useState({ x: 'asc', y: 'asc' });
  const handleSort = (key) => {
    const dir = sortDir[key] === 'asc' ? 'desc' : 'asc';
    setSortDir(s2 => ({ ...s2, [key]: dir }));
    dispatch({ type: 'SORT_ROWS', id: s.id, key, dir });
  };

  // Fits/stats are numeric-x concepts — skip the computation entirely in
  // bar mode instead of showing "invalid fit" noise over category text.
  const fit = isBar ? null : computeFit(s.rows, s.fitType);
  const stats = isBar ? null : describeSeries(s.rows);

  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const tween = gsap.fromTo(el, { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.2, ease: 'power2.out' });
    return () => tween.kill();
  }, []);

  // Collapsed cards skip building their row inputs (the expensive part of
  // re-rendering the sidebar); rows stay mounted through the close animation.
  const [keepRows, setKeepRows] = useState(!!s.expanded);
  useEffect(() => {
    const el = bodyWrapRef.current;
    if (!el) return;
    if (isFirstRender.current) {
      isFirstRender.current = false;
      gsap.set(el, { height: s.expanded ? 'auto' : 0, opacity: s.expanded ? 1 : 0 });
      return;
    }
    gsap.killTweensOf(el);
    let tween;
    if (s.expanded) {
      gsap.set(el, { opacity: 0 });
      tween = gsap.to(el, { height: 'auto', opacity: 1, duration: 0.22, ease: 'power2.out', onComplete: () => setKeepRows(true) });
    } else {
      tween = gsap.to(el, { height: 0, opacity: 0, duration: 0.18, ease: 'power2.in', onComplete: () => setKeepRows(false) });
    }
    return () => tween?.kill();
  }, [s.expanded]);

  const handleImportFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    Papa.parse(file, {
      complete: (result) => {
        // Same file input, two shapes: bar mode reads (category, value, err)
        // with a text first column; scatter mode keeps the numeric parser.
        // Shared header/label-aware parser: a CSV with "X, X-err, Y, Y-err,
        // Label" (any order) or a trailing text column maps labels through.
        const rows = isBar
          ? parseBarImportRows(result.data)
          : parseXYImportRows(result.data);
        if (rows.length > 0) dispatch({ type: 'IMPORT_ROWS', id: s.id, rows });
      },
      skipEmptyLines: true,
    });
    e.target.value = '';
  };

  const [importOpen, setImportOpen] = useState(false);
  const [rowLimit, setRowLimit] = useRowLimit();
  const shownRows = s.expanded || keepRows ? rowLimit : 0;

  const contextItems = [
    { label: 'Duplicate series', onClick: () => dispatch({ type: 'DUPLICATE_SERIES', id: s.id }) },
    { label: s.visible === false ? 'Show series' : 'Hide series', onClick: () => update({ visible: s.visible === false }) },
    ...(isBar && s.pairWith !== null
      ? [{ label: 'Ungroup from bars', onClick: () => dispatch({ type: 'PAIR_SERIES', id: s.id, leaderId: null }) }]
      : []),
    { divider: true },
    { label: 'Delete series', danger: true, onClick: () => dispatch({ type: 'DELETE_SERIES', id: s.id }) },
  ];

  const barCols = ['x', 'y', 'yerr'];      // category | value | ± err
  const xyCols = ['x', 'xerr', 'y', 'yerr'];

  return (
    <div ref={cardRef} className={`series-card${s.expanded ? ' active' : ''}${s.visible === false ? ' hidden-series' : ''}`}>
      {menu.element}
      {/* Header — right-click for the quick actions menu */}
      <div
        className="series-head"
        onClick={() => update({ expanded: !s.expanded })}
        onContextMenu={e => menu.open(e, contextItems)}
      >
        <ColorSwatch
          color={s.color}
          small
          onChange={(hex) => update({ color: hex })}
        />
        <input
          className="series-name-input"
          type="text"
          value={s.name}
          placeholder="series name"
          onChange={e => update({ name: e.target.value })}
          onClick={e => e.stopPropagation()}
        />
        <span className="series-meta">
          {isBar && leader ? `↳ ${leader.name} · ` : ''}
          {isBar && followers.length > 0 ? `group of ${followers.length + 1} · ` : ''}
          {s.rows.length} pts
        </span>
        <div className="series-actions">
          <button
            className="row-del"
            title={s.visible === false ? 'show series' : 'hide series'}
            onClick={e => { e.stopPropagation(); update({ visible: s.visible === false }); }}
          >
            {s.visible === false ? <EyeOffIcon /> : <EyeIcon />}
          </button>
          <button
            className="row-del"
            title="duplicate series"
            onClick={e => { e.stopPropagation(); dispatch({ type: 'DUPLICATE_SERIES', id: s.id }); }}
          >
            <DuplicateIcon />
          </button>
          <button
            className="row-del"
            title="delete series"
            onClick={e => { e.stopPropagation(); dispatch({ type: 'DELETE_SERIES', id: s.id }); }}
          >
            <TrashIcon />
          </button>
          <ChevronIcon className="chevron" />
        </div>
      </div>

      {/* Body */}
      <div ref={bodyWrapRef} className="series-body-wrap">
        <div className="series-body">
          {/* Shape & fit only make sense on numeric plots; bar mode swaps
              this row for the pairing control. */}
          {!isBar ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div className="field-group">
                <label className="field-label">point shape</label>
                <select
                  value={s.pointShape || 'circle'}
                  onChange={e => update({ pointShape: e.target.value })}
                >
                  {POINT_SHAPES.map(ps => (
                    <option key={ps.value} value={ps.value}>{ps.label}</option>
                  ))}
                </select>
              </div>
              <div className="field-group">
                <label className="field-label">fit</label>
                <select
                  value={s.fitType || 'linear'}
                  onChange={e => update({ fitType: e.target.value })}
                >
                  {FIT_TYPES.map(ft => (
                    <option key={ft.value} value={ft.value}>{ft.label}</option>
                  ))}
                </select>
              </div>
              <div className="field-group">
                <label className="field-label" title="Auto: markers when points are spread out, a plain line once they crowd together on screen">draw as</label>
                <select
                  value={s.drawAs || 'auto'}
                  onChange={e => update({ drawAs: e.target.value })}
                >
                  {DRAW_AS.map(d => (
                    <option key={d.value} value={d.value}>{d.label}</option>
                  ))}
                </select>
              </div>
              <div className="field-group">
                <label className="field-label" title="Dashed or dotted lines stay readable where series overlap">line style</label>
                <select
                  value={s.lineStyle || 'solid'}
                  onChange={e => update({ lineStyle: e.target.value })}
                >
                  {LINE_STYLES.map(d => (
                    <option key={d.value} value={d.value}>{d.label}</option>
                  ))}
                </select>
              </div>
              <div className="field-group">
                <label className="field-label" title="Step: hold each value flat until the next point, then jump — for measurements taken at intervals">line shape</label>
                <select
                  value={s.lineShape || 'straight'}
                  onChange={e => update({ lineShape: e.target.value })}
                >
                  {LINE_SHAPES.map(d => (
                    <option key={d.value} value={d.value}>{d.label}</option>
                  ))}
                </select>
              </div>
              <label className="toggle-row" style={{ gridColumn: '1 / -1', cursor: 'pointer' }}
                title="Draw this series above the others — useful for a reference like Truth">
                <span className="toggle-label">draw on top</span>
                <input type="checkbox" checked={!!s.onTop} onChange={e => update({ onTop: e.target.checked })} />
              </label>
            </div>
          ) : (
            <div className="field-group">
              <label className="field-label">group with (paired bars)</label>
              <select
                value={s.pairWith ?? ''}
                disabled={followers.length > 0}
                title={followers.length > 0 ? 'This series leads a group — ungroup its members first' : undefined}
                onChange={e => dispatch({
                  type: 'PAIR_SERIES',
                  id: s.id,
                  leaderId: e.target.value === '' ? null : parseInt(e.target.value, 10),
                })}
              >
                <option value="">— standalone bars —</option>
                {leaderChoices.map(o => (
                  <option key={o.id} value={o.id}>group under “{o.name}”</option>
                ))}
              </select>
              <div style={{ fontFamily: 'IBM Plex Mono, monospace', fontSize: 8, color: 'var(--text-3)', letterSpacing: '0.06em', marginTop: 6 }}>
                {followers.length > 0
                  ? `leads a group of ${followers.length + 1} — dark→light shades per category`
                  : leader
                    ? `renders alongside “${leader.name}”’s group per category`
                    : 'grouping renders series side-by-side per category using dark→light shades of one hue'}
              </div>
              {followers.length > 0 && (
                <button
                  type="button"
                  className="btn"
                  style={{ marginTop: 8, alignSelf: 'flex-start' }}
                  onClick={() => dispatch({ type: 'ADD_GROUP_MEMBER', leaderId: s.id })}
                >
                  <PlusIcon /> add another to this group
                </button>
              )}
            </div>
          )}

          {/* Inline fit result */}
          {!isBar && fit.valid && s.fitType !== 'none' && (
            <div className="fit-line">
              <span>
                {fit.paramNames?.map((name, i) => {
                  const val = fit.params?.[i];
                  const err = fit.paramErrs?.[i];
                  if (val === undefined || val === null) return null;
                  return (
                    <span key={name}>
                      {i > 0 ? ' · ' : ''}{name}{' '}
                      <span className="val accentv">
                        {fmtPM(val, err)}
                      </span>
                    </span>
                  );
                })}
                {' · '}r² <span className="val">{fmt(fit.r2, 4)}</span>
                {fit.redChi2 !== null && fit.redChi2 !== undefined && (
                  <> {' · '}χ²ᵣ <span className="val">{fmt(fit.redChi2, 4)}</span></>
                )}
                {fit.weighted !== undefined && (
                  <> {' · '}<span style={{ opacity: 0.5 }}>{fit.weighted ? 'WLS' : 'OLS'}</span></>
                )}
              </span>
            </div>
          )}
          {!isBar && fit.valid && fit.note && (
            <div className="fit-line" style={{ color: 'var(--text-3)' }}><span>{fit.note}</span></div>
          )}
          {!isBar && !fit.valid && s.fitType !== 'none' && fit.requiresPositive && (
            <div className="fit-line" style={{ color: 'var(--text-3)' }}>
              <span>power fits require all x &gt; 0 and y &gt; 0</span>
            </div>
          )}
          {!isBar && !fit.valid && s.fitType !== 'none' && fit.requiresNonZeroX && (
            <div className="fit-line" style={{ color: 'var(--text-3)' }}>
              <span>inverse fits need every x ≠ 0 (there's no 1/x at 0)</span>
            </div>
          )}
          {!isBar && !fit.valid && s.fitType !== 'none' && fit.requiresPositiveY && (
            <div className="fit-line" style={{ color: 'var(--text-3)' }}>
              <span>exponential fits require all y &gt; 0</span>
            </div>
          )}

          {/* Descriptive statistics */}
          {!isBar && stats && (
            <div className="fit-line" style={{ color: 'var(--text-3)' }}>
              <span>x̄ <span className="val">{fmt(stats.x.mean)}</span></span>
              <span>σx <span className="val">{fmt(stats.x.std)}</span></span>
              <span>ȳ <span className="val">{fmt(stats.y.mean)}</span></span>
              <span>σy <span className="val">{fmt(stats.y.std)}</span></span>
              <span>SEMy <span className="val">{fmt(stats.y.sem)}</span></span>
            </div>
          )}

          {/* Data table — bar mode: category | value | ± err */}
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  {isBar ? (
                    <>
                      <th>category</th>
                      <th>
                        <button className="th-sort" onClick={() => handleSort('y')} title="sort by value">
                          value <SortAscIcon className={`sort-icon${sortDir.y === 'desc' ? ' desc' : ''}`} />
                        </button>
                      </th>
                      <th>± err</th>
                    </>
                  ) : (
                    <>
                      <th>
                        <button className="th-sort" onClick={() => handleSort('x')} title="sort by x">
                          x <SortAscIcon className={`sort-icon${sortDir.x === 'desc' ? ' desc' : ''}`} />
                        </button>
                      </th>
                      <th>± x err</th>
                      <th>
                        <button className="th-sort" onClick={() => handleSort('y')} title="sort by y">
                          y <SortAscIcon className={`sort-icon${sortDir.y === 'desc' ? ' desc' : ''}`} />
                        </button>
                      </th>
                      <th>± y err</th>
                      <th>label</th>
                    </>
                  )}
                  <th className="col-action"></th>
                </tr>
              </thead>
              <tbody>
                {s.rows.slice(0, shownRows).map((row, ri) => (
                  <tr key={ri} className="row-enter">
                    {(isBar ? barCols : xyCols).map(key => (
                      <td key={key}>
                        <input
                          type="text"
                          inputMode={isBar && key === 'x' ? 'text' : 'decimal'}
                          value={row[key]}
                          placeholder={isBar && key === 'x' ? 'name' : '0'}
                          onChange={e => updateRow(ri, key, e.target.value)}
                        />
                      </td>
                    ))}
                    {!isBar && (
                      <td>
                        <input
                          type="text"
                          value={row.label || ''}
                          placeholder="—"
                          title="Optional point name (e.g. low / med / high) — shown in line charts and tooltips"
                          onChange={e => updateRow(ri, 'label', e.target.value)}
                        />
                      </td>
                    )}
                    <td>
                      <button
                        className="row-del"
                        title="remove row"
                        onClick={() => dispatch({ type: 'DELETE_ROW', seriesId: s.id, rowIdx: ri })}
                      >
                        <CloseIcon />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {shownRows > 0 && <RowLimitBar total={s.rows.length} limit={rowLimit} setLimit={setRowLimit} />}
          </div>

          {/* Table footer buttons */}
          <div className="table-footer">
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn"
                onClick={() => { setRowLimit(l => Math.max(l, s.rows.length + 1)); dispatch({ type: 'ADD_ROW', id: s.id }); }}
              >
                <PlusIcon /> add row
              </button>
              <button className="btn" onClick={() => setImportOpen(true)}>
                <UploadIcon /> paste
              </button>
              <button className="btn" onClick={() => fileInputRef.current?.click()}>
                <UploadIcon /> csv
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.tsv,.txt"
                style={{ display: 'none' }}
                onChange={handleImportFile}
              />
            </div>
          </div>
        </div>
      </div>

      <ImportDialog
        open={importOpen}
        isBar={isBar}
        seriesName={s.name}
        onClose={() => setImportOpen(false)}
        onImport={rows => dispatch({ type: 'IMPORT_ROWS', id: s.id, rows })}
        onSplit={groups => dispatch({ type: 'SPLIT_IMPORT', id: s.id, groups })}
      />
    </div>
  );
}