import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStore, resolveChartColors, DEFAULT_FONT_SIZES } from '../store';
import { useTheme } from '../theme';
import { useContextMenu } from './ContextMenu';
import {
  computeTable, tableColors, parseCellText, cellText, newTableId, defaultTable,
} from '../lib/table';

// ── Table tab ────────────────────────────────────────────────────────────────
// Click any text to edit it in place (Enter or click away to keep, Esc to
// cancel). A cell takes "value (note)": "67.7% (with tools)". Right-click a
// column or row header for highlight / move / delete. Best-in-row emphasis
// and the highlighted column's outline are computed, never hand-painted.

function Editable({ value, display, onCommit, placeholder, className, parse }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  if (editing) {
    const done = (keep) => { setEditing(false); if (keep && draft !== value) onCommit(parse ? parse(draft) : draft); };
    return (
      <input
        className={`tbl-input ${className || ''}`}
        autoFocus
        value={draft}
        placeholder={placeholder}
        onChange={e => setDraft(e.target.value)}
        onBlur={() => done(true)}
        onKeyDown={e => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); }}
        onFocus={e => e.target.select()}
      />
    );
  }
  return (
    <span className={`tbl-text ${className || ''}${value ? '' : ' empty'}`} tabIndex={0}
      onClick={() => { setDraft(value || ''); setEditing(true); }}
      onKeyDown={e => { if (e.key === 'Enter') { setDraft(value || ''); setEditing(true); } }}>
      {(display ?? value) || placeholder}
    </span>
  );
}

export default function TablePanel() {
  const { state, set } = useStore();
  const { theme } = useTheme();
  const menu = useContextMenu();
  const table = state.table || defaultTable();
  const model = useMemo(() => computeTable(table), [table]);
  const { chartBgColor, chartAxisLabelHex } = resolveChartColors(state, theme);
  const C = tableColors(chartBgColor, chartAxisLabelHex, table.accent);
  const fs = { ...DEFAULT_FONT_SIZES, ...(state.fontSizes || {}) };
  const base = (fs.axis || 12) + 3;

  const tableRef = useRef(null);
  const [hiBox, setHiBox] = useState(null);

  const update = (patch) => set('table', { ...table, ...patch });
  const setCell = (rowId, colId, cell) => update({
    rows: table.rows.map(r => (r.id === rowId ? { ...r, cells: { ...r.cells, [colId]: cell } } : r)),
  });
  const setRow = (rowId, patch) => update({ rows: table.rows.map(r => (r.id === rowId ? { ...r, ...patch } : r)) });
  const setCol = (colId, patch) => update({ columns: table.columns.map(c => (c.id === colId ? { ...c, ...patch } : c)) });
  const move = (list, i, d) => { const j = i + d; if (j < 0 || j >= list.length) return list; const out = [...list]; [out[i], out[j]] = [out[j], out[i]]; return out; };
  const addRow = () => update({ rows: [...table.rows, { id: newTableId('r'), title: 'New row', subtitle: '', cells: {} }] });
  const addCol = () => update({ columns: [...table.columns, { id: newTableId('c'), name: `Column ${table.columns.length + 1}` }] });

  const colMenu = (e, c, i) => { e.preventDefault(); menu.open(e, [
    { label: table.highlight === c.id ? 'Remove highlight' : 'Highlight this column', onClick: () => update({ highlight: table.highlight === c.id ? null : c.id }) },
    { divider: true },
    { label: 'Move left', disabled: i === 0, onClick: () => update({ columns: move(table.columns, i, -1) }) },
    { label: 'Move right', disabled: i === table.columns.length - 1, onClick: () => update({ columns: move(table.columns, i, 1) }) },
    { label: 'Delete column', danger: true, disabled: table.columns.length <= 1, onClick: () => update({ columns: table.columns.filter(x => x.id !== c.id), highlight: table.highlight === c.id ? null : table.highlight }) },
  ]); };
  const rowMenu = (e, r, i) => { e.preventDefault(); menu.open(e, [
    { label: 'Move up', disabled: i === 0, onClick: () => update({ rows: move(table.rows, i, -1) }) },
    { label: 'Move down', disabled: i === table.rows.length - 1, onClick: () => update({ rows: move(table.rows, i, 1) }) },
    { label: 'Delete row', danger: true, disabled: table.rows.length <= 1, onClick: () => update({ rows: table.rows.filter(x => x.id !== r.id) }) },
  ]); };

  // Outline the highlighted column as one box over the real column.
  useLayoutEffect(() => {
    const el = tableRef.current;
    if (!el || !table.highlight) { setHiBox(null); return; }
    const measure = () => {
      const th = el.querySelector(`th[data-col="${table.highlight}"]`);
      if (!th) { setHiBox(null); return; }
      setHiBox({ left: th.offsetLeft, width: th.offsetWidth, height: el.offsetHeight });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [table, base]);

  const vars = {
    '--tbl-bg': C.bg, '--tbl-ink': C.ink, '--tbl-muted': C.muted, '--tbl-rule': C.rule,
    '--tbl-accent': C.accent, '--tbl-accent-tint': C.accentTint, '--tbl-best-tint': C.bestTint,
    '--tbl-base': `${base}px`,
  };

  return (
    <div className="tbl-wrap" style={vars}>
      <div className="tbl-scroll">
        <div className="tbl-stage">
          <table ref={tableRef} className={`tbl grid-${table.grid || 'full'}`}>
            <thead>
              <tr>
                <th className="tbl-corner"><Editable value={table.corner} placeholder="" onCommit={v => update({ corner: v })} className="strong" /></th>
                {model.columns.map((c, i) => (
                  <th key={c.id} data-col={c.id} onContextMenu={e => colMenu(e, c, i)} title="Right-click: highlight, move or delete">
                    <Editable value={c.name} placeholder="Column" onCommit={v => setCol(c.id, { name: v })} className="strong" />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {model.rows.map((r, ri) => (
                <tr key={r.id}>
                  <th scope="row" onContextMenu={e => rowMenu(e, r, ri)} title="Right-click: move or delete">
                    <Editable value={r.title} placeholder="Row" onCommit={v => setRow(r.id, { title: v })} className="strong block" />
                    <Editable value={r.subtitle} placeholder="+ subtitle" onCommit={v => setRow(r.id, { subtitle: v })} className="muted block" />
                  </th>
                  {model.columns.map(c => {
                    const cell = r.cells?.[c.id] || { value: '', note: '' };
                    const best = r.best.has(c.id);
                    const tint = best ? (c.id === table.highlight ? 'tint-accent' : 'tint-best') : '';
                    return (
                      <td key={c.id} className={tint}>
                        <Editable
                          value={cellText(cell)}
                          display={cell.value}
                          placeholder="—"
                          parse={parseCellText}
                          onCommit={v => setCell(r.id, c.id, v)}
                          className={`block ${best ? 'strong' : ''} cell-value`}
                        />
                        {cell.note && <span className="tbl-note">{cell.note}</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {hiBox && <div className="tbl-hi" style={{ left: hiBox.left, width: hiBox.width, height: hiBox.height }} aria-hidden />}
          <button className="tbl-add tbl-add-col" onClick={addCol} title="Add a column">+</button>
        </div>
        <button className="tbl-add tbl-add-row" onClick={addRow}>+ row</button>
      </div>
      {menu.element}
    </div>
  );
}
