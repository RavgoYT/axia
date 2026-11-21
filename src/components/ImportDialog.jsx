import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { gsap } from 'gsap';
import { parseImportText, parseBarImportText } from '../lib/math';
import { parseGraphText } from '../lib/graphImport';
import LabelColumnSwitch from './LabelColumnSwitch';

// ── Paste-import dialog ──────────────────────────────────────────────────────
// Replaces the old window.prompt(): a real surface that PARSES AS YOU PASTE,
// shows exactly which columns were recognized (x / ±x / y / ±y / label), and
// previews the first rows — so nobody imports 40 rows of garbage before
// finding out the delimiter was wrong. Header rows like
// "X, X-err, Y, Y-err, Label" are matched by name in any column order;
// header-less data maps positionally with a trailing text cell as the label.

const XY_HINT = 'x, y   ·   x, y, ±y   ·   x, ±x, y, ±y   ·   any + trailing label\nheader row like "X, X-err, Y, Y-err, Label" maps columns by name';
const BAR_HINT = 'category, value   ·   category, value, ±err   ·   +trailing part name (same category + different part = stacked)';

export default function ImportDialog({ open, isBar, seriesName, onClose, onImport, onSplit }) {
  const [text, setText] = useState('');
  const [labelAs, setLabelAs] = useState('labels');
  const boxRef = useRef(null);
  const taRef = useRef(null);

  const rows = useMemo(() => {
    if (!text.trim()) return [];
    return isBar ? parseBarImportText(text) : parseImportText(text);
  }, [text, isBar]);

  // A Set/Series column (or a Label column switched to "split") means the
  // paste holds several series — offer to split instead of lumping them
  // into this one.
  const grouped = useMemo(() => {
    if (isBar || !onSplit || !text.trim()) return null;
    const p = parseGraphText(text, { labelAs });
    const series = p.datasets.flatMap(d => d.series);
    return { series, labelColumn: p.labelColumn };
  }, [text, isBar, onSplit, labelAs]);
  const splitting = grouped && grouped.series.length > 1;

  // Which optional columns actually carry data → drives the chip row.
  const cols = useMemo(() => ({
    x: rows.length > 0,
    xerr: rows.some(r => r.xerr !== ''),
    y: rows.length > 0,
    yerr: rows.some(r => r.yerr !== ''),
    label: rows.some(r => r.label !== ''),
  }), [rows]);

  useEffect(() => {
    if (!open) { setText(''); setLabelAs('labels'); return; }
    requestAnimationFrame(() => taRef.current?.focus());
    if (boxRef.current) {
      gsap.fromTo(boxRef.current,
        { opacity: 0, y: 10, scale: 0.98 },
        { opacity: 1, y: 0, scale: 1, duration: 0.18, ease: 'power2.out' });
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const commit = () => {
    if (splitting) { onSplit(grouped.series); onClose(); return; }
    if (rows.length > 0) { onImport(rows); onClose(); }
  };

  const chip = (key, label) => (
    <span key={key} className={`import-chip${cols[key] ? ' on' : ''}`}>{label}</span>
  );

  return createPortal(
    <div className="cmdk-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={boxRef} className="import-dialog" role="dialog" aria-label="Import data">
        <div className="import-dialog-head">
          <div>
            <div className="import-dialog-title">Paste data{seriesName ? <> into <em>{seriesName}</em></> : ''}</div>
            <div className="import-dialog-sub">{isBar ? BAR_HINT : XY_HINT}</div>
          </div>
        </div>

        <textarea
          ref={taRef}
          className="import-textarea"
          placeholder={isBar
            ? 'Q1\t42\t2\nQ2\t55\t3\nQ3\t61'
            : 'x\ty\tlabel\n1961\t4.7\tBerlin Crisis\n1969\t3.4\tMoon landing'}
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') commit(); }}
          spellCheck={false}
        />

        <div className="import-status" aria-live="polite">
          {text.trim() === '' ? (
            <span className="import-status-idle">paste from Excel, Sheets, or any CSV/TSV text</span>
          ) : rows.length === 0 ? (
            <span className="import-status-bad">no {isBar ? '(category, value)' : '(x, y)'} rows recognized yet</span>
          ) : (
            <>
              <span className="import-status-ok">{rows.length} row{rows.length === 1 ? '' : 's'}</span>
              <span className="import-chip-row">
                {isBar
                  ? [chip('x', 'category'), chip('y', 'value'), chip('yerr', '± err'), chip('label', 'part')]
                  : [chip('x', 'x'), chip('xerr', '± x'), chip('y', 'y'), chip('yerr', '± y'), chip('label', 'label')]}
              </span>
            </>
          )}
        </div>

        {grouped?.labelColumn?.present && (
          <LabelColumnSwitch value={labelAs} onChange={setLabelAs} suggest={grouped.labelColumn.looksLikeGroups} />
        )}

        {splitting && (
          <div className="split-note">
            <span className="import-status-ok">{grouped.series.length} sets found — they will become separate series:</span>
            <span className="gi-series">
              {grouped.series.map((g, i) => <span key={i} className="import-chip on">{g.name} · {g.rows.length}</span>)}
            </span>
          </div>
        )}

        {rows.length > 0 && !splitting && (
          <div className="import-preview table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{isBar ? 'category' : 'x'}</th>
                  {!isBar && <th>± x</th>}
                  <th>{isBar ? 'value' : 'y'}</th>
                  <th>± {isBar ? 'err' : 'y'}</th>
                  <th>{isBar ? 'part' : 'label'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 5).map((r, i) => (
                  <tr key={i}>
                    <td><span className="import-cell">{r.x}</span></td>
                    {!isBar && <td><span className="import-cell dim">{r.xerr || '—'}</span></td>}
                    <td><span className="import-cell">{r.y}</span></td>
                    <td><span className="import-cell dim">{r.yerr || '—'}</span></td>
                    <td><span className="import-cell dim">{r.label || '—'}</span></td>
                  </tr>
                ))}
                {rows.length > 5 && (
                  <tr><td colSpan={isBar ? 4 : 5}><span className="import-cell dim">… {rows.length - 5} more</span></td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <div className="import-dialog-foot">
          <span className="footer-hint" style={{ padding: 0 }}>
            {splitting ? '⌘⏎ to import · this series takes the first set, the rest are added after it' : '⌘⏎ to import · replaces this series’ rows'}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn" onClick={onClose}>cancel</button>
            <button className="btn primary" disabled={rows.length === 0 && !splitting} onClick={commit}>
              {splitting ? `split into ${grouped.series.length} series` : `import ${rows.length > 0 ? `${rows.length} rows` : ''}`}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}