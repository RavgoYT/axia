import { useRef, useState } from 'react';
import { useStore } from '../store';
import { ColorSwatch } from './ColorPicker';
import {
  computeFit, fmt, parseXYImportRows, parseBarImportRows,
  describeSeries,
} from '../lib/math';
import ImportDialog from './ImportDialog';
import TablePanel from './TablePanel';
import { CodeTextView } from './CodePanel';
import { useRowLimit, RowLimitBar } from './RowLimit';
import Papa from 'papaparse';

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

function SeriesTable({ s, isBar }) {
  const { dispatch } = useStore();
  const fileInputRef = useRef(null);
  // Fits/stats are numeric-x concepts — skipped entirely in bar mode.
  const fit = isBar ? null : computeFit(s.rows, s.fitType);
  const stats = isBar ? null : describeSeries(s.rows);
  const [sortDir, setSortDir] = useState({ x: 'asc', y: 'asc' });

  const update = (patch) => dispatch({ type: 'UPDATE_SERIES', id: s.id, patch });
  const updateRow = (rowIdx, key, value) =>
    dispatch({ type: 'UPDATE_ROW', seriesId: s.id, rowIdx, key, value });

  const handleSort = (key) => {
    const dir = sortDir[key] === 'asc' ? 'desc' : 'asc';
    setSortDir(s2 => ({ ...s2, [key]: dir }));
    dispatch({ type: 'SORT_ROWS', id: s.id, key, dir });
  };

  const handleImportFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    Papa.parse(file, {
      complete: (result) => {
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

  const visible = s.visible !== false;

  return (
    <div className={`fit-card${!visible ? ' hidden-series' : ''}`} style={{ gap: 10, minWidth: 280 }}>
      {/* Header */}
      <div className="fit-card-head" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <ColorSwatch color={s.color} small onChange={(hex) => update({ color: hex })} />
          <span className="fit-card-name">{s.name}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          <span className="series-meta">{s.rows.length} pts</span>
          <button className="row-del" title={visible ? 'hide series' : 'show series'}
            onClick={() => update({ visible: !visible })}>
            {visible ? <EyeIcon /> : <EyeOffIcon />}
          </button>
          <button className="row-del" title="duplicate series"
            onClick={() => dispatch({ type: 'DUPLICATE_SERIES', id: s.id })}>
            <DuplicateIcon />
          </button>
          <button className="row-del" title="delete series"
            onClick={() => dispatch({ type: 'DELETE_SERIES', id: s.id })}>
            <TrashIcon />
          </button>
        </div>
      </div>

      {/* Fit summary */}
      {!isBar && fit.valid && s.fitType !== 'none' && (
        <div className="fit-line">
          {fit.paramNames?.map((name, i) => {
            const val = fit.params?.[i];
            const err = fit.paramErrs?.[i];
            if (val === undefined || val === null) return null;
            return (
              <span key={name}>
                {i > 0 ? ' · ' : ''}{name}{' '}
                <span className="val accentv">
                  {err !== null && err !== undefined ? `${fmt(val)} ± ${fmt(err)}` : fmt(val)}
                </span>
              </span>
            );
          })}
          {' · '}r² <span className="val">{fmt(fit.r2, 4)}</span>
          {fit.redChi2 !== null && fit.redChi2 !== undefined && (
            <> · χ²ᵣ <span className="val">{fmt(fit.redChi2, 4)}</span></>
          )}
        </div>
      )}

      {/* Descriptive stats */}
      {!isBar && stats && (
        <div className="fit-line" style={{ color: 'var(--text-3)' }}>
          <span>x̄ <span className="val">{fmt(stats.x.mean)}</span></span>
          <span>σx <span className="val">{fmt(stats.x.std)}</span></span>
          <span>ȳ <span className="val">{fmt(stats.y.mean)}</span></span>
          <span>σy <span className="val">{fmt(stats.y.std)}</span></span>
          <span>SEMy <span className="val">{fmt(stats.y.sem)}</span></span>
        </div>
      )}

      {/* Data table */}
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
                  <th title="Give two or more rows the same category with different part names to stack them into one bar — leave blank for a plain single value per category">part</th>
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
            {s.rows.slice(0, rowLimit).map((row, ri) => (
              <tr key={ri} className="row-enter">
                {(isBar ? ['x', 'y', 'yerr'] : ['x', 'xerr', 'y', 'yerr']).map(key => (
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
                {isBar && (
                  <td>
                    <input
                      type="text"
                      value={row.label || ''}
                      placeholder="value"
                      title="Same category + different part name = stacked segments of one bar"
                      onChange={e => updateRow(ri, 'label', e.target.value)}
                    />
                  </td>
                )}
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
                  <button className="row-del" title="remove row"
                    onClick={() => dispatch({ type: 'DELETE_ROW', seriesId: s.id, rowIdx: ri })}>
                    <CloseIcon />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <RowLimitBar total={s.rows.length} limit={rowLimit} setLimit={setRowLimit} />
      </div>

      {/* Footer */}
      <div className="table-footer">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn" onClick={() => { setRowLimit(l => Math.max(l, s.rows.length + 1)); dispatch({ type: 'ADD_ROW', id: s.id }); }}>
            <PlusIcon /> add row
          </button>
          {isBar && s.rows.length > 0 && (
            <button className="btn" title="Adds a row with the same category as the last one — fill in a part name + value to stack it"
              onClick={() => { setRowLimit(l => Math.max(l, s.rows.length + 1)); dispatch({ type: 'ADD_PART_ROW', id: s.id }); }}>
              <PlusIcon /> add part to “{s.rows[s.rows.length - 1].x || '…'}”
            </button>
          )}
          <button className="btn" onClick={() => setImportOpen(true)}>
            <UploadIcon /> paste
          </button>
          <button className="btn" onClick={() => fileInputRef.current?.click()}>
            <UploadIcon /> csv
          </button>
          <input ref={fileInputRef} type="file" accept=".csv,.tsv,.txt"
            style={{ display: 'none' }} onChange={handleImportFile} />
        </div>
        {isBar && (
          <div className="sidebar-hint" style={{ marginTop: 8 }}>
            rows sharing a category with different part names always stack into one bar
          </div>
        )}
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

export default function DataView() {
  const { state } = useStore();
  const { series } = state;
  const isBar = state.chartType === 'bar';
  if (state.chartType === 'table') return <TablePanel />;
  if (state.chartType === 'code') return <CodeTextView />;

  return (
    <div style={{
      flex: 1,
      minHeight: 0,
      overflow: 'auto',
      display: 'flex',
      flexDirection: 'column',
      gap: 12,
    }}>
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
        gap: 12,
        alignItems: 'start',
      }}>
        {series.map(s => <SeriesTable key={s.id} s={s} isBar={isBar} />)}
      </div>
    </div>
  );
}