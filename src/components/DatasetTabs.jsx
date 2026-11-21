import { useState, useRef, useEffect } from 'react';
import { useStore } from '../store';

// ── Dataset tabs (roadmap item 5) ────────────────────────────────────────────
// Pill switcher above the chart card, mirroring the reference chart's
// "Agentic search / Agentic computer use" tabs. Rendered only when a graph
// holds more than one dataset — single-dataset graphs keep today's chrome.
// Click switches (an instant state-slice swap in the store); double-click
// renames inline. Add/delete live in the sidebar's datasets section so the
// tab row stays purely navigational.
export default function DatasetTabs() {
  const { state, dispatch } = useStore();
  const [editingId, setEditingId] = useState(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (editingId !== null) inputRef.current?.select();
  }, [editingId]);

  if (!state.datasets || state.datasets.length < 2) return null;

  const commitRename = (id, name) => {
    const trimmed = name.trim();
    if (trimmed) dispatch({ type: 'RENAME_DATASET', id, name: trimmed });
    setEditingId(null);
  };

  return (
    <div className="dataset-tabs" role="tablist" aria-label="Datasets">
      {state.datasets.map(d => {
        const active = d.id === state.activeDatasetId;
        if (editingId === d.id) {
          return (
            <input
              key={d.id}
              ref={inputRef}
              className="dataset-tab editing"
              defaultValue={d.name}
              onBlur={e => commitRename(d.id, e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') commitRename(d.id, e.target.value);
                if (e.key === 'Escape') setEditingId(null);
              }}
            />
          );
        }
        return (
          <button
            key={d.id}
            role="tab"
            aria-selected={active}
            className={`dataset-tab${active ? ' active' : ''}`}
            title="Click to switch · double-click to rename"
            onClick={() => !active && dispatch({ type: 'SWITCH_DATASET', id: d.id })}
            onDoubleClick={() => setEditingId(d.id)}
          >
            {d.name}
          </button>
        );
      })}
    </div>
  );
}
