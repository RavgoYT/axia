import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { gsap } from 'gsap';
import { parseGraphText, summarizeImport } from '../lib/graphImport';
import { LLM_FORMAT_GUIDE } from '../lib/llmFormatGuide';
import LabelColumnSwitch from './LabelColumnSwitch';

// ── Whole-graph import dialog ────────────────────────────────────────────────
// Paste (or pick a file) once → datasets, series, titles and axes all filled
// in. Plain CSVs work too; the "#key: value" settings lines are optional.
// The format itself is documented in lib/llmFormatGuide.js, which the
// "copy LLM format guide" button puts on the clipboard.

const THIN_AT = 2000;

// Evenly keep `max` rows (always first + last) — for very long series.
function thinRows(rows, max) {
  if (rows.length <= max) return rows;
  const out = [];
  const step = (rows.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(rows[Math.round(i * step)]);
  return out;
}

export default function GraphImportDialog({ open, canAppend, onClose, onCreate, onAppend, onToast }) {
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileText, setFileText] = useState('');
  const [thin, setThin] = useState(false);
  const [labelAs, setLabelAs] = useState('labels'); // what the Label column means
  const boxRef = useRef(null);
  const taRef = useRef(null);
  const fileRef = useRef(null);

  // Parsing a multi-MB paste on every keystroke would stall typing; the
  // deferred value lets React parse in the background.
  const source = useDeferredValue(fileText || text);
  const parsed = useMemo(() => (source.trim() ? parseGraphText(source, { labelAs }) : null), [source, labelAs]);
  const summary = useMemo(() => (parsed ? summarizeImport(parsed) : []), [parsed]);
  const longest = summary.reduce((m, d) => Math.max(m, ...d.series.map(s => s.n)), 0);
  const totalRows = summary.reduce((m, d) => m + d.series.reduce((a, s) => a + s.n, 0), 0);

  // Mounted only while open (see App), so state starts fresh every time.
  useEffect(() => {
    if (!open) return;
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

  const ready = parsed && parsed.datasets.length > 0;
  const finalParsed = () => {
    if (!thin) return parsed;
    return {
      ...parsed,
      datasets: parsed.datasets.map(d => ({
        ...d, series: d.series.map(s => ({ ...s, rows: thinRows(s.rows, THIN_AT) })),
      })),
    };
  };
  const commit = (mode) => {
    if (!ready) return;
    (mode === 'append' ? onAppend : onCreate)(finalParsed());
    onClose();
  };

  const pickFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { setFileText(String(reader.result || '')); setFileName(file.name); };
    reader.readAsText(file);
  };

  const copyGuide = async () => {
    try {
      await navigator.clipboard.writeText(LLM_FORMAT_GUIDE);
      onToast?.('Format guide copied — paste it to your LLM along with your data');
    } catch {
      prompt('Copy this format guide:', LLM_FORMAT_GUIDE);
    }
  };

  return createPortal(
    <div className="cmdk-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={boxRef} className="import-dialog graph-import-dialog" role="dialog" aria-label="Import data">
        <div className="import-dialog-head" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
          <div>
            <div className="import-dialog-title">Import data</div>
            <div className="import-dialog-sub">
              {'one paste → datasets, series, titles and axes · plain CSV works too\n"#dataset: Name" splits tabs · a Series column splits series · "#title:", "#x: Time | s" … set the rest'}
            </div>
          </div>
          <button className="btn" onClick={copyGuide} title="Copy instructions that tell an LLM how to format data for this importer">
            copy LLM format guide
          </button>
        </div>

        {fileName ? (
          <div className="import-file-chip">
            <span>{fileName}</span>
            <span className="dim">{(fileText.length / 1024).toFixed(0)} KB</span>
            <button className="btn" onClick={() => { setFileName(''); setFileText(''); }}>remove</button>
          </div>
        ) : (
          <textarea
            ref={taRef}
            className="import-textarea"
            style={{ minHeight: 160 }}
            placeholder={'#dataset: Altitude\n#title: Altitude vs time\n#x: Time | s\n#y: Altitude | m\nX,Y,Y-err,Series\n0,0.17,0.72,All sensors\n1,0.21,0.15,All sensors'}
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') commit('new'); }}
            spellCheck={false}
          />
        )}

        <div className="import-status" aria-live="polite">
          {!parsed ? (
            <span className="import-status-idle">paste text, or <button className="link-btn" onClick={() => fileRef.current?.click()}>choose a .csv / .txt file</button></span>
          ) : !ready ? (
            <span className="import-status-bad">no (x, y) rows recognized yet</span>
          ) : (
            <span className="import-status-ok">
              {summary.length} dataset{summary.length === 1 ? '' : 's'} · {summary.reduce((a, d) => a + d.series.length, 0)} series · {totalRows.toLocaleString()} rows
            </span>
          )}
          <input ref={fileRef} type="file" accept=".csv,.tsv,.txt,text/plain,text/csv" style={{ display: 'none' }} onChange={pickFile} />
        </div>

        {ready && (
          <div className="import-preview graph-import-preview">
            {summary.map((d, i) => (
              <div key={i} className="gi-dataset">
                <div className="gi-dataset-head">
                  <span className="gi-name">{d.name}</span>
                  <span className="dim">{d.chartType} · {d.axes}</span>
                </div>
                {(d.title || d.subtitle) && (
                  <div className="gi-titles">
                    {d.title && <span>{d.title}</span>}
                    {d.subtitle && <span className="dim"> — {d.subtitle}</span>}
                  </div>
                )}
                <div className="gi-series">
                  {d.series.map((s, j) => (
                    <span key={j} className="import-chip on">{s.name} · {s.n}{s.hasErr ? ' ±' : ''}</span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {parsed?.labelColumn?.present && (
          <LabelColumnSwitch value={labelAs} onChange={setLabelAs} suggest={parsed.labelColumn.looksLikeGroups} />
        )}

        {parsed?.warnings?.length > 0 && (
          <div className="sidebar-hint" style={{ margin: 0 }}>
            {parsed.warnings.slice(0, 4).map((w, i) => <div key={i}>{w}</div>)}
            {parsed.warnings.length > 4 && <div>… {parsed.warnings.length - 4} more</div>}
          </div>
        )}

        {ready && longest > THIN_AT && (
          <label className="toggle-row" style={{ cursor: 'pointer' }}>
            <span className="toggle-label">
              thin each series to {THIN_AT.toLocaleString()} evenly spaced points (longest has {longest.toLocaleString()})
            </span>
            <input type="checkbox" checked={thin} onChange={e => setThin(e.target.checked)} />
          </label>
        )}

        <div className="import-dialog-foot">
          <span className="footer-hint" style={{ padding: 0 }}>⌘⏎ creates a new graph</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn" onClick={onClose}>cancel</button>
            {canAppend && (
              <button className="btn" disabled={!ready} onClick={() => commit('append')} title="Add the imported datasets as new tabs in the open graph">
                add to this graph
              </button>
            )}
            <button className="btn primary" disabled={!ready} onClick={() => commit('new')}>
              create graph
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
