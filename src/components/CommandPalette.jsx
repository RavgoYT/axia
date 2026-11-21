import { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { getCommands, filterCommands } from '../lib/commands';

// ── Command palette (roadmap item 4) ─────────────────────────────────────────
// ⌘K / Ctrl-K overlay over the command registry. All state is local and
// transient — the palette is a *lens* on lib/commands.js, never a second
// source of truth for what actions exist.
const SECTION_ORDER = ['navigate', 'graph', 'series', 'export', 'app'];
const SECTION_LABELS = {
  navigate: 'navigate', graph: 'graph', series: 'series',
  export: 'export & share', app: 'app',
};

export default function CommandPalette({ open, onClose, ctx }) {
  const [query, setQuery] = useState('');
  const [sel, setSel] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  // Commands are recomputed per keystroke against live state (cheap: ~30
  // items) so titles like "Axis break: on/off" always show the truth.
  const results = useMemo(() => {
    if (!open) return [];
    return filterCommands(getCommands(ctx), query);
  }, [open, query, ctx]);

  // Flat list in section order — keyboard selection indexes into this.
  const flat = useMemo(() => {
    const out = [];
    SECTION_ORDER.forEach(sec => {
      results.filter(c => c.section === sec).forEach(c => out.push(c));
    });
    return out;
  }, [results]);

  useEffect(() => { if (open) { setQuery(''); setSel(0); setTimeout(() => inputRef.current?.focus(), 0); } }, [open]);
  useEffect(() => { setSel(0); }, [query]);

  // Keep the selected row scrolled into view during arrow-key navigation.
  useEffect(() => {
    const el = listRef.current?.querySelector('.cmdk-item.selected');
    el?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  if (!open) return null;

  const run = (cmd) => {
    onClose();
    // Run after close so any confirm() dialog the action opens doesn't
    // stack under the palette overlay.
    setTimeout(() => cmd.run(ctx), 0);
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(s + 1, flat.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(s - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (flat[sel]) run(flat[sel]); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  };

  let flatIdx = -1;
  return createPortal(
    <div className="cmdk-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cmdk" role="dialog" aria-label="Command palette">
        <input
          ref={inputRef}
          className="cmdk-input"
          placeholder="Type a command… (export, save, bar, dataset…)"
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="cmdk-list" ref={listRef}>
          {flat.length === 0 && <div className="cmdk-empty">No matching commands</div>}
          {SECTION_ORDER.map(sec => {
            const group = results.filter(c => c.section === sec);
            if (group.length === 0) return null;
            return (
              <div key={sec}>
                <div className="cmdk-section">{SECTION_LABELS[sec]}</div>
                {group.map(cmd => {
                  flatIdx++;
                  const idx = flatIdx;
                  return (
                    <button
                      key={cmd.id}
                      className={`cmdk-item${idx === sel ? ' selected' : ''}`}
                      onMouseEnter={() => setSel(idx)}
                      onClick={() => run(cmd)}
                    >
                      {cmd._title}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
        <div className="cmdk-foot">
          <span><span className="cmdk-kbd">↑↓</span> navigate</span>
          <span><span className="cmdk-kbd">↵</span> run</span>
          <span><span className="cmdk-kbd">esc</span> close</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
