import { useState, useEffect, useRef, useMemo } from 'react';
import { gsap } from 'gsap';
import { useStore, packState, rekeySeries, createBlankState, createDefaultState, createStateFromImport, withStyle } from './store';
import { defaultProfile } from './lib/profiles';
import { useTheme } from './theme';
import ChartPanel from './components/ChartPanel';
import TablePanel from './components/TablePanel';
import FitCards from './components/FitCards';
import Sidebar from './components/Sidebar';
import HeaderMenu from './components/HeaderMenu';
import SettingsMenu from './components/SettingsMenu';
import ViewSwitch from './components/ViewSwitch';
import Toast from './components/Toast';
import DataView from './components/DataView';
import EditableTitle from './components/EditableTitle';
import DatasetTabs from './components/DatasetTabs';
import ChartLegend from './components/ChartLegend';
import HomeGallery from './components/HomeGallery';
import CommandPalette from './components/CommandPalette';
import GraphImportDialog from './components/GraphImportDialog';
import CodePanel from './components/CodePanel';
import { defaultCode } from './lib/codeImage';
import { useContextMenu } from './components/ContextMenu';
import {
  exportPng, exportPdf, exportCsv, exportXlsx, exportStandaloneHtml,
  copyChartImage, encodeShareUrl, decodeShareHash, SHARE_URL_SOFT_LIMIT,
  legendItemsFor,
} from './lib/exporters';
import {
  saveGraph, deleteGraph, newGraphId, captureThumbnail,
  estimateUsage,
} from './lib/storage';
import './global.css';

function DownloadIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
      <polyline points="7 10 12 15 17 10"/>
      <line x1="12" y1="15" x2="12" y2="3"/>
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function useDebounced(value, delay) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function downloadJson(obj, filename) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  document.body.removeChild(a); URL.revokeObjectURL(url);
}

export default function App() {
  const { state, set, dispatch } = useStore();
  const { theme, toggleTheme } = useTheme();
  const [pending, setPending] = useState(false);
  const [toast, setToast] = useState(null);
  const [saveStatus, setSaveStatus] = useState('');   // '' | 'saving' | 'saved' | 'error'
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [pngFlash, setPngFlash] = useState(false); // brief ✓ on the header export button
  const prevState = useRef(state);
  const dotRef = useRef(null);
  const pulseTween = useRef(null);
  const flashRef = useRef(null);
  const chartApiRef = useRef(null);
  const usageWarnedRef = useRef(false);
  const chartMenu = useContextMenu();

  const inEditor = state.screen === 'editor';
  const isBar = state.chartType === 'bar';
  const isTable = state.chartType === 'table';
  const isCode = state.chartType === 'code';
  const viewMode = state.viewMode || 'plot';

  useEffect(() => {
    if (prevState.current !== state) {
      setPending(true);
      const t = setTimeout(() => setPending(false), 700);
      prevState.current = state;
      return () => clearTimeout(t);
    }
  }, [state]);

  useEffect(() => {
    const el = dotRef.current;
    if (!el) return;
    if (pending) {
      gsap.killTweensOf(el);
      gsap.set(el, { opacity: 1 });
      pulseTween.current = gsap.to(el, {
        opacity: 0.25,
        duration: 0.5,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
      });
    } else {
      pulseTween.current?.kill();
      gsap.to(el, { opacity: 0, duration: 0.2, ease: 'power1.out' });
      const flash = flashRef.current;
      if (flash) {
        flash.classList.remove('flashing');
        requestAnimationFrame(() => flash.classList.add('flashing'));
      }
    }
    return () => pulseTween.current?.kill();
  }, [pending]);

  const debouncedState = useDebounced(state, 80);

  const isStale = debouncedState !== state;
  useEffect(() => {
    const canvas = document.querySelector('#chartCanvasWrap canvas');
    if (!canvas) return;
    if (isStale) canvas.classList.add('rebuilding');
    else canvas.classList.remove('rebuilding');
  }, [isStale]);

  // ── Persistence core ───────────────────────────────────────────────────────
  // One write path shared by autosave, explicit saves, and forks. Thumbnails
  // are only re-captured when the chart canvas is actually on screen; saving
  // from the data view keeps the previous thumbnail (storage.js handles the
  // null).
  // Async (IndexedDB + compression); the state snapshot and thumbnail are
  // captured synchronously at call time.
  const doSave = async (id, stateArg = state) => {
    const thumb = stateArg.screen === 'editor' && (stateArg.viewMode || 'plot') === 'plot'
      ? captureThumbnail(document.querySelector('#chartCanvasWrap canvas, #codeCanvasWrap canvas'))
      : null;
    const ok = await saveGraph(id, packState(stateArg), thumb);
    if (ok && !usageWarnedRef.current && (await estimateUsage()).nearlyFull) {
      usageWarnedRef.current = true;
      setToast('Browser storage is nearly full — consider a backup from the home screen');
    }
    return ok;
  };
  const saveSeq = useRef(0);

  // Autosave (roadmap §5): debounced against the SAME state snapshot the
  // effect saw, so a save can never mix fields from two edits. Only graphs
  // opened from / saved to the library autosave; scratch graphs stay scratch
  // until an explicit save gives them an id.
  useEffect(() => {
    if (!inEditor || !state.currentGraphId) { setSaveStatus(''); return; }
    setSaveStatus('saving');
    const t = setTimeout(async () => {
      const seq = ++saveSeq.current;
      const ok = await doSave(state.currentGraphId, state);
      if (seq === saveSeq.current) setSaveStatus(ok ? 'saved' : 'error'); // ignore stale saves
    }, 900);
    return () => clearTimeout(t);
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Share-link bootstrap (roadmap §6) ──────────────────────────────────────
  useEffect(() => {
    (async () => {
      if (!location.hash.startsWith('#g=')) return;
      const decoded = await decodeShareHash(location.hash);
      // Strip the hash either way — a broken link shouldn't re-fail on
      // every reload, and a good one shouldn't re-import on refresh after
      // the person has started editing.
      history.replaceState(null, '', location.pathname + location.search);
      if (!decoded) { setToast('Could not read that shared link'); return; }
      try {
        dispatch({ type: 'LOAD_STATE', state: { ...rekeySeries(decoded), currentGraphId: null } });
        setToast('Loaded shared graph — save it to keep a copy');
      } catch {
        setToast('Shared link contained invalid data');
      }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── ⌘K / Ctrl-K ────────────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(o => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ── Actions bundle ─────────────────────────────────────────────────────────
  // Single source of behavior for the header menu, command palette, and
  // context menus. Everything toasts its outcome so all three surfaces give
  // identical feedback.
  const requirePlot = (ok) => { if (!ok) setToast('Open the plot view first — nothing to capture'); return ok; };
  const actions = {
    toast: setToast,
    toggleTheme,
    goHome: async () => {
      if (state.currentGraphId) await doSave(state.currentGraphId); // flush pending edits before the gallery reads the index
      dispatch({ type: 'SET_MANY', patch: { screen: 'home' } });
    },
    newGraph: () => {
      if (inEditor && !state.currentGraphId &&
          !confirm('Start a new graph? The current scratch graph is not in the library and will be lost.')) return;
      // New graphs start with the starred style profile (Axia default unless changed).
      const dp = defaultProfile();
      const blank = withStyle(rekeySeries(createBlankState()), dp.settings, dp.id);
      const id = newGraphId();
      saveGraph(id, packState(blank), null);
      dispatch({ type: 'LOAD_STATE', state: { ...blank, currentGraphId: id } });
      setToast('New graph created');
    },
    loadSample: () => {
      if (!confirm('Load the sample dataset? It opens as a scratch graph (your library is untouched).')) return;
      dispatch({ type: 'LOAD_STATE', state: { ...rekeySeries(createDefaultState()), currentGraphId: null } });
      setToast('Sample data loaded');
    },
    saveNow: async () => {
      const id = state.currentGraphId || newGraphId();
      if (await doSave(id)) {
        if (!state.currentGraphId) set('currentGraphId', id);
        setToast('Saved to library');
      } else {
        setToast('Could not save — browser storage is full or unavailable');
      }
    },
    saveAsCopy: async () => {
      const id = newGraphId();
      if (await doSave(id)) {
        set('currentGraphId', id);
        setToast('Saved as a new graph — you are now editing the copy');
      } else {
        setToast('Could not save — browser storage is full or unavailable');
      }
    },
    deleteCurrent: async () => {
      if (!state.currentGraphId) return;
      if (!confirm('Delete this graph from the library? This cannot be undone.')) return;
      await deleteGraph(state.currentGraphId);
      dispatch({ type: 'SET_MANY', patch: { currentGraphId: null, screen: 'home' } });
      setToast('Graph deleted');
    },
    importProjectText: (text) => {
      try {
        dispatch({ type: 'LOAD_STATE', state: { ...rekeySeries(JSON.parse(text)), currentGraphId: null } });
        setToast('Project imported — save it to add it to your library');
      } catch {
        setToast('Could not import — file is not valid');
      }
    },
    exportPng: () => {
      if (requirePlot(exportPng(state, theme))) {
        setToast('PNG exported');
        setPngFlash(true);
        setTimeout(() => setPngFlash(false), 1400);
      }
    },
    exportPdf: async () => { if (requirePlot(await exportPdf(state, theme))) setToast('PDF exported'); },
    exportCsv: () => { exportCsv(state); setToast('CSV exported'); },
    exportXlsx: () => { exportXlsx(state); setToast('Excel workbook exported'); },
    exportJson: () => {
      downloadJson(packState(state), (state.chartTitle?.replace(/[^a-z0-9_-]/gi, '_') || 'graph') + '.json');
      setToast('Exported project file');
    },
    exportHtml: async () => {
      await exportStandaloneHtml(state, theme);
      setToast('Interactive HTML exported — open it anywhere');
    },
    copyImage: async () => {
      const ok = await copyChartImage(state, theme);
      setToast(ok ? 'Chart image copied to clipboard' : 'Copy failed — your browser may not allow image clipboard access');
    },
    shareLink: async () => {
      const url = await encodeShareUrl(state);
      try {
        await navigator.clipboard.writeText(url);
        setToast(url.length > SHARE_URL_SOFT_LIMIT
          ? 'Link copied — note: it is very long, some apps may truncate it'
          : 'Shareable link copied — the whole graph travels in the URL');
      } catch {
        prompt('Copy this link:', url);
      }
    },
    resetZoom: () => chartApiRef.current?.resetZoom(),
    openImport: () => setImportOpen(true),
    // Code mode: this tab becomes a code card (its data stays, switching the
    // chart type back brings it back). From the gallery, a fresh graph.
    openCode: () => {
      if (!inEditor) {
        const dp = defaultProfile();
        const blank = withStyle(rekeySeries(createBlankState()), dp.settings, dp.id);
        const st = { ...blank, chartType: 'code', code: defaultCode() };
        const id = newGraphId();
        saveGraph(id, packState(st), null);
        dispatch({ type: 'LOAD_STATE', state: { ...st, currentGraphId: id } });
        setToast('New code graph: paste your code into the card');
        return;
      }
      dispatch({ type: 'SET_MANY', patch: { chartType: 'code', code: state.code || defaultCode(), viewMode: 'plot' } });
    },
    // Whole-graph import → a NEW library graph (datasets, series, axes, titles).
    importGraph: async (parsed) => {
      if (inEditor && !state.currentGraphId &&
          !confirm('Replace the current scratch graph? It is not in the library and will be lost.')) return;
      // Starred profile first; anything the import sets explicitly (#legend, #labels…) wins.
      const dp = defaultProfile();
      const st = rekeySeries(createStateFromImport(parsed, dp.settings, dp.id));
      const id = newGraphId();
      const ok = await saveGraph(id, packState(st), null);
      dispatch({ type: 'LOAD_STATE', state: { ...st, currentGraphId: ok ? id : null } });
      const n = parsed.datasets.length;
      setToast(ok
        ? `Imported ${n} dataset${n === 1 ? '' : 's'} as a new graph`
        : 'Imported — but browser storage is full, so it is not saved to the library yet');
    },
    // …or as extra tabs in the open graph.
    appendImport: (parsed) => {
      dispatch({ type: 'APPEND_IMPORTED_DATASETS', parsed });
      const n = parsed.datasets.length;
      setToast(`Added ${n} dataset${n === 1 ? '' : 's'} to this graph`);
    },
  };

  const importDialog = importOpen && (
    <GraphImportDialog
      open={importOpen}
      canAppend={inEditor}
      onClose={() => setImportOpen(false)}
      onCreate={actions.importGraph}
      onAppend={actions.appendImport}
      onToast={setToast}
    />
  );

  const paletteCtx = useMemo(() => ({ state, dispatch, set, actions }),
    // actions closes over state AND theme; rebuilding on either keeps
    // palette command titles ("Axis break: on") and export colors truthful.
    [state, theme]); // eslint-disable-line react-hooks/exhaustive-deps

  const openChartMenu = (e) => chartMenu.open(e, [
    { label: 'Copy image to clipboard', onClick: actions.copyImage },
    { label: 'Export PNG', onClick: actions.exportPng },
    { label: 'Export PDF', onClick: actions.exportPdf },
    { label: 'Copy shareable link', onClick: actions.shareLink },
    { divider: true },
    { label: 'Reset zoom', disabled: isBar || isTable || isCode, onClick: actions.resetZoom },
  ]);

  // ── Legend ─────────────────────────────────────────────────────────────────
  // The key lives IN the image now: either a strip under the plot ('bottom')
  // or a floating box over it (four corners) — never in the card chrome, so
  // exports and screen always match. 'hidden' removes it entirely.
  const legendItems = legendItemsFor(state);
  const legendPos = state.legendPosition || 'bottom';
  const floatingLegend = ['top-right', 'top-left', 'bottom-right', 'bottom-left'].includes(legendPos);
  const legendExtras = state.legendExtras || [];
  const showLegend = !isCode && legendPos !== 'hidden' && (legendItems.length + legendExtras.length) > 0;
  // "Above plot" shares the header row with the title (no wasted strip);
  // a centered title keeps the key on its own row so the title stays centered.
  const keyBesideTitle = legendPos === 'top' && showLegend && (state.titleAlign || 'left') !== 'center';

  // ── HOME ───────────────────────────────────────────────────────────────────
  if (!inEditor) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden' }}>
        <div className="app-header">
          <div className="header-island">
            <div className="header-island-label">
              <h1 style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', letterSpacing: '0.01em', whiteSpace: 'nowrap' }}>
                Axia
              </h1>
              <span style={{ fontFamily: 'IBM Plex Mono, monospace', fontSize: 9, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-3)', whiteSpace: 'nowrap' }}>
                research &amp; lab graphing
              </span>
            </div>
          </div>
          <div className="header-island">
            <SettingsMenu />
          </div>
        </div>
        <HomeGallery onToast={setToast} actions={actions} />
        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} ctx={paletteCtx} />
        {importDialog}
        <Toast message={toast} onDone={() => setToast(null)} />
      </div>
    );
  }

  // ── EDITOR ─────────────────────────────────────────────────────────────────
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden' }}>
      <div className="app-header">
        <div className="header-island">
          <HeaderMenu onToast={setToast} actions={actions} />
          <div style={{ width: 1, height: 22, background: 'var(--border)' }} />
          <button className="header-island-label" onClick={actions.goHome} title="Back to your graphs"
            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }}>
            <h1 style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', letterSpacing: '0.01em', whiteSpace: 'nowrap' }}>
              Axia
            </h1>
            <span style={{ fontFamily: 'IBM Plex Mono, monospace', fontSize: 9, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-3)', whiteSpace: 'nowrap' }}>
              research &amp; lab graphing
            </span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexShrink: 0 }}>
          <div className="header-island">
            <ViewSwitch value={viewMode} onChange={v => set('viewMode', v)} />
          </div>
          <div className="header-island">
            <span className="save-indicator" title={state.currentGraphId ? 'Autosaving to your library' : 'Not in the library yet — save via menu or ⌘K'}>
              {state.currentGraphId
                ? (saveStatus === 'saving' ? 'saving…' : saveStatus === 'error' ? 'storage full' : 'saved')
                : 'scratch'}
            </span>
            <div className="pending-dot" ref={dotRef} title="Updating" style={{ marginLeft: 6 }} />
            <button className={`btn${pngFlash ? ' btn-flash-ok' : ''}`} onClick={actions.exportPng} title="Export as PNG">
              {pngFlash ? <CheckIcon /> : <DownloadIcon />} {pngFlash ? 'exported' : 'export png'}
            </button>
            <SettingsMenu />
          </div>
        </div>
      </div>

      <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden', gap: 'var(--space-4)', padding: '0 0 var(--space-4) var(--space-5)' }}>
        <div style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--space-2)',
          overflow: 'hidden',
        }}>
          {/* Dataset switcher pills — visible in both plot & data views once
              a graph holds 2+ datasets (roadmap item 5, reference image 3). */}
          <DatasetTabs />

          {viewMode === 'plot' ? (
            <>
              <div className="chart-card">
                <div className={`chart-card-header${keyBesideTitle ? ' with-key' : ''}${state.titleAlign === 'right' ? ' title-right' : ''}`}>
                  <EditableTitle />
                  {keyBesideTitle && (
                    <ChartLegend items={legendItems} extras={legendExtras} top />
                  )}
                </div>

                <div className="chart-card-body" onContextMenu={openChartMenu}>
                  {legendPos === 'top' && showLegend && !keyBesideTitle && (
                    <ChartLegend items={legendItems} extras={legendExtras} top />
                  )}
                  {isTable ? <TablePanel /> : isCode ? <CodePanel /> : (
                  <div className="chart-plot-region">
                    <ChartPanel ref={chartApiRef} state={debouncedState} />
                    {floatingLegend && showLegend && (
                      <div className={`floating-legend fl-${legendPos}`}>
                        <ChartLegend items={legendItems} extras={legendExtras} floating />
                      </div>
                    )}
                    <div className="chart-flash" ref={flashRef} />
                  </div>
                  )}
                  {legendPos === 'bottom' && showLegend && (
                    <ChartLegend items={legendItems} extras={legendExtras} />
                  )}
                </div>
              </div>

              {/* Fit read-outs: real islands UNDER the chart card (mirrored
                  as drawn islands in PNG/PDF/HTML exports). Series with fit
                  'none' contribute nothing, so the row costs no space when
                  fitting is off. */}
              {!isBar && !isTable && !isCode && (
                <FitCards series={state.series} xLabel={state.xLabel} yLabel={state.yLabel} />
              )}

              <div className="editor-foot-hint">
                {isCode
                  ? 'click a line to highlight it · drag or shift-click for a range · double-click to edit · right-click for export'
                  : isTable
                  ? 'click any text to edit · type "67.7% (with tools)" for a note · right-click a column or row for more · ⌘K for commands'
                  : isBar
                  ? 'right-click the chart for export options · ⌘K for commands'
                  : 'scroll to zoom · drag to pan · double-click to reset · right-click for more · ⌘K for commands'}
              </div>
            </>
          ) : (
            <DataView />
          )}
        </div>

        <Sidebar />
      </div>

      {chartMenu.element}
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} ctx={paletteCtx} />
      {importDialog}
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
