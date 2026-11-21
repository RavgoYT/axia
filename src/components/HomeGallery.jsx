import { useState, useEffect, useRef } from 'react';
import { useStore, rekeySeries } from '../store';
import {
  loadIndex, loadGraph, deleteGraph, migrateLegacyProject,
  exportLibraryBundle, importLibraryBundle,
} from '../lib/storage';

// ── /home gallery (roadmap item 3) ───────────────────────────────────────────
// The front door: a thumbnail grid over the storage INDEX only — no graph
// blob is parsed until a card is actually opened, so the gallery stays fast
// no matter how heavy individual graphs get. Backup/restore lives here too
// because localStorage is per-browser: exporting the library IS the backup.

function fmtRel(ts) {
  const d = Date.now() - ts;
  if (d < 60e3) return 'just now';
  if (d < 3600e3) return `${Math.floor(d / 60e3)}m ago`;
  if (d < 86400e3) return `${Math.floor(d / 3600e3)}h ago`;
  if (d < 7 * 86400e3) return `${Math.floor(d / 86400e3)}d ago`;
  return new Date(ts).toLocaleDateString();
}

function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function downloadJson(obj, filename) {
  const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  document.body.removeChild(a); URL.revokeObjectURL(url);
}

export default function HomeGallery({ onToast, actions }) {
  const { dispatch } = useStore();
  const [index, setIndex] = useState({ graphs: [] });
  const importRef = useRef(null);

  const refresh = () => setIndex(loadIndex());

  useEffect(() => {
    // Fold any pre-library single-slot save into the library exactly once,
    // then read the index. Order matters: migrate first so the old project
    // shows up on the very first gallery paint.
    refresh();
    migrateLegacyProject().then(migrated => {
      if (!migrated) return;
      onToast?.('Migrated your saved project into the library');
      refresh();
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const openGraph = async (g) => {
    const raw = await loadGraph(g.id);
    if (!raw) { onToast?.('Could not open — saved data is missing or invalid'); refresh(); return; }
    try {
      const st = rekeySeries(raw);
      // rekeySeries resets meta; re-attach the library id so autosave
      // targets this graph's slot.
      dispatch({ type: 'LOAD_STATE', state: { ...st, currentGraphId: g.id } });
    } catch {
      onToast?.('Could not open — saved data is invalid');
    }
  };

  const handleDelete = async (e, g) => {
    e.stopPropagation();
    if (!confirm(`Delete "${g.title}" from the library? This cannot be undone.`)) return;
    await deleteGraph(g.id);
    refresh();
    onToast?.('Graph deleted');
  };

  const handleExportBackup = async () => {
    const bundle = await exportLibraryBundle();
    const nP = bundle.styleProfiles.profiles.length;
    if (bundle.graphs.length === 0 && nP === 0) { onToast?.('Library is empty — nothing to back up'); return; }
    downloadJson(bundle, `graphtool-library-${new Date().toISOString().slice(0, 10)}.json`);
    const nG = bundle.graphs.length;
    onToast?.(`Backed up ${nG} graph${nG === 1 ? '' : 's'}${nP ? ` and ${nP} style profile${nP === 1 ? '' : 's'}` : ''}`);
  };

  const handleImportBackup = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await importLibraryBundle(JSON.parse(reader.result));
        refresh();
        if (!res) { onToast?.('Could not import — file is not a library backup'); return; }
        const parts = [];
        if (res.graphs) parts.push(`${res.graphs} graph${res.graphs === 1 ? '' : 's'}`);
        if (res.profiles) parts.push(`${res.profiles} style profile${res.profiles === 1 ? '' : 's'}`);
        onToast?.(parts.length ? `Restored ${parts.join(' and ')}` : 'Nothing new in that file — everything in it is already here');
      } catch {
        onToast?.('Could not import — file is not a library backup');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="home-screen">
      <div className="home-head">
        <div>
          <div className="home-title">Your graphs</div>
          <div className="home-sub">
            {index.graphs.length === 0
              ? 'Stored in this browser — create your first graph to get started'
              : `${index.graphs.length} graph${index.graphs.length === 1 ? '' : 's'} · stored in this browser · autosaved as you work`}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn primary" onClick={() => actions.openImport()}>import data</button>
          <button className="btn" onClick={handleExportBackup}>backup library</button>
          <button className="btn" onClick={() => importRef.current?.click()}>restore backup</button>
          <input ref={importRef} type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={handleImportBackup} />
        </div>
      </div>

      <div className="home-grid">
        {/* New-graph tile first — the gallery's primary call to action. */}
        <button className="home-card home-new" onClick={() => actions.newGraph()}>
          <div className="home-new-plus">+</div>
          <div className="home-new-label">New graph</div>
        </button>

        {index.graphs.map(g => (
          <div key={g.id} className="home-card" role="button" tabIndex={0}
            onClick={() => openGraph(g)}
            onKeyDown={e => { if (e.key === 'Enter') openGraph(g); }}>
            <div className="home-thumb">
              {g.thumbnail
                ? <img src={g.thumbnail} alt="" loading="lazy" />
                : <div className="home-thumb-empty">{(g.title || 'U').slice(0, 1).toUpperCase()}</div>}
            </div>
            <div className="home-card-body">
              <div className="home-card-title" title={g.title}>{g.title || 'Untitled graph'}</div>
              <div className="home-card-meta" title={new Date(g.updatedAt).toLocaleString()}>edited {fmtRel(g.updatedAt)}{g.bytes ? ` · ${fmtBytes(g.bytes)}` : ''}</div>
            </div>
            <button className="row-del home-card-del" title="delete graph" onClick={e => handleDelete(e, g)}>
              <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                <path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
              </svg>
            </button>
          </div>
        ))}
      </div>

      <div className="home-foot">
        graphs also autosave while you edit · use <span className="cmdk-kbd">⌘K</span> anywhere for commands
      </div>
    </div>
  );
}
