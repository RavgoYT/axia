import { useState, useRef, useEffect } from 'react';
import { gsap } from 'gsap';
import { useStore } from '../store';

// ── Header menu ──────────────────────────────────────────────────────────────
// All behavior lives in App's `actions` bundle (shared with the command
// palette and context menus, so the three surfaces can never drift). This
// component is purely presentational: sections, an expandable Export
// subgroup (roadmap §3), and the legacy single-slot items replaced by the
// library model (§5).

function FileIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/>
      <polyline points="14 2 14 8 20 8"/>
    </svg>
  );
}
function PlusFileIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/>
      <polyline points="14 2 14 8 20 8"/>
      <line x1="12" y1="12" x2="12" y2="18"/>
      <line x1="9" y1="15" x2="15" y2="15"/>
    </svg>
  );
}
function SaveIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
      <polyline points="17 21 17 13 7 13 7 21"/>
      <polyline points="7 3 7 8 15 8"/>
    </svg>
  );
}
function HomeIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
      <polyline points="9 22 9 12 15 12 15 22"/>
    </svg>
  );
}
function ForkIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><circle cx="12" cy="18" r="3"/>
      <path d="M6 9v2a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V9"/><path d="M12 13v2"/>
    </svg>
  );
}
function UploadCloudIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
      <polyline points="17 8 12 3 7 8"/>
      <line x1="12" y1="3" x2="12" y2="15"/>
    </svg>
  );
}
function DownloadCloudIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
      <polyline points="7 10 12 15 17 10"/>
      <line x1="12" y1="15" x2="12" y2="3"/>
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
function CodeIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="16 18 22 12 16 6"/>
      <polyline points="8 6 2 12 8 18"/>
    </svg>
  );
}
function MenuIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="4" y1="7" x2="20" y2="7"/>
      <line x1="4" y1="12" x2="20" y2="12"/>
      <line x1="4" y1="17" x2="20" y2="17"/>
    </svg>
  );
}
function ChevronIcon({ open }) {
  return (
    <svg className="i" style={{ marginLeft: 'auto', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }}
      viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

export default function HeaderMenu({ onToast, actions }) {
  const { state } = useStore();
  const [open, setOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const wrapRef = useRef(null);
  const dropdownRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    const el = dropdownRef.current;
    if (!el) return;
    if (open) {
      gsap.fromTo(el,
        { opacity: 0, scale: 0.96, y: -4 },
        { opacity: 1, scale: 1, y: 0, duration: 0.14, ease: 'power2.out' }
      );
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handler = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const close = () => { setOpen(false); setExportOpen(false); };
  // Wrap an action so choosing any menu item closes the menu first — actions
  // may open confirm() dialogs, which shouldn't stack under the dropdown.
  const via = (fn) => () => { close(); fn(); };

  const handleImportJson = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => actions.importProjectText(reader.result);
    reader.readAsText(file);
    e.target.value = '';
    close();
  };

  const inLibrary = !!state.currentGraphId;

  return (
    <div className="menu-wrap" ref={wrapRef}>
      <button className="btn icon-only" onClick={() => setOpen(o => !o)} title="Menu">
        <MenuIcon />
      </button>
      {open && (
        <div className="menu-dropdown" ref={dropdownRef}>
          <div className="menu-caption">file</div>
          <button className="menu-item" onClick={via(actions.newGraph)}>
            <PlusFileIcon /> New graph
          </button>
          <button className="menu-item" onClick={via(actions.goHome)}>
            <HomeIcon /> Home gallery
          </button>
          <button className="menu-item" onClick={via(actions.openImport)}>
            <UploadCloudIcon /> Import data (CSV / paste)…
          </button>
          <button className="menu-item" onClick={via(actions.loadSample)}>
            <FileIcon /> Load sample data
          </button>

          <div className="menu-divider" />
          <div className="menu-caption">library</div>
          <button className="menu-item" onClick={via(actions.saveNow)}>
            <SaveIcon /> {inLibrary ? 'Save now' : 'Save to library'}
          </button>
          <button className="menu-item" onClick={via(actions.saveAsCopy)}>
            <ForkIcon /> Save as new graph
          </button>
          {inLibrary && (
            <button className="menu-item danger" onClick={via(actions.deleteCurrent)}>
              <TrashIcon /> Delete from library
            </button>
          )}

          <div className="menu-divider" />
          <button className="menu-item" onClick={() => setExportOpen(o => !o)}>
            <DownloadCloudIcon /> Export &amp; share <ChevronIcon open={exportOpen} />
          </button>
          {exportOpen && (
            <div className="menu-sub">
              <button className="menu-item" onClick={via(actions.exportPng)}>PNG image</button>
              <button className="menu-item" onClick={via(actions.exportPdf)}>PDF document</button>
              <button className="menu-item" onClick={via(actions.copyImage)}>Copy image to clipboard</button>
              <button className="menu-item" onClick={via(actions.exportCsv)}>CSV data</button>
              <button className="menu-item" onClick={via(actions.exportXlsx)}>Excel (.xlsx) + fit results</button>
              <button className="menu-item" onClick={via(actions.exportHtml)}>Interactive HTML file</button>
              <button className="menu-item" onClick={via(actions.exportJson)}>Project file (.json)</button>
              <button className="menu-item" onClick={via(actions.shareLink)}>Copy shareable link</button>
            </div>
          )}
          <button className="menu-item" onClick={() => fileInputRef.current?.click()}>
            <UploadCloudIcon /> Import project file
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={handleImportJson}
          />

          <div className="menu-divider" />
          <div className="menu-caption">tools</div>
          <button className="menu-item" onClick={via(actions.openCode)} disabled={state.chartType === 'code'}>
            <CodeIcon /> Code mode (paste code → image)
          </button>
        </div>
      )}
    </div>
  );
}
