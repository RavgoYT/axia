import { useRef, useState, useEffect } from 'react';
import { gsap } from 'gsap';
import { useStore, resolveChartColors } from '../store';
import { useTheme } from '../theme';
import { chartInk } from '../lib/math';
import { ColorSwatch } from './ColorPicker';

// ── Chart legend / color key ─────────────────────────────────────────────────
// The key now lives INSIDE the image (bottom row or a floating box over the
// plot) and is edited exactly where it's read:
//   · click a label → type the new name in place (renames the series)
//   · click a swatch → color picker
//   · the eye (revealed on hover) → toggle the series on/off
//   · "gradient" entries (e.g. blue→red "Temperature") come from the sidebar
//     key editor and render as a small ramp with an editable label.
// Every affordance mirrors into exports through the same legend model
// (legendItemsFor + legendExtras), so screen and PNG can never disagree.

function EyeIcon({ off }) {
  return off ? (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-7 0-11-7-11-7a18.5 18.5 0 0 1 4.22-5.06" />
      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 7 11 7a18.5 18.5 0 0 1-2.16 3.19" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  ) : (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

/** Auto-sizing inline label: renders as text, becomes an input on click. */
function InlineLabel({ value, placeholder, dim, onCommit }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef(null);

  useEffect(() => {
    if (editing) {
      setDraft(value);
      requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.select(); });
    }
  }, [editing]); // eslint-disable-line

  if (editing) {
    return (
      <input
        ref={inputRef}
        className="legend-label-input"
        value={draft}
        size={Math.max(3, draft.length + 1)}
        onChange={e => setDraft(e.target.value)}
        onBlur={() => { onCommit(draft.trim() || value); setEditing(false); }}
        onKeyDown={e => {
          if (e.key === 'Enter') { onCommit(draft.trim() || value); setEditing(false); }
          if (e.key === 'Escape') setEditing(false);
        }}
        onClick={e => e.stopPropagation()}
      />
    );
  }
  return (
    <button
      type="button"
      className="legend-label-btn"
      style={dim ? { opacity: 0.45, textDecoration: 'line-through' } : undefined}
      title="Click to rename"
      onClick={e => { e.stopPropagation(); setEditing(true); }}
    >
      {value || placeholder}
    </button>
  );
}

function SeriesEntry({ item, ring }) {
  const { state, dispatch } = useStore();
  const s = state.series.find(x => x.id === item.id);
  if (!s) return null;
  const visible = s.visible !== false;
  return (
    <div className="legend-entry" data-hidden={!visible || undefined}>
      {item.shadeChip
        // Paired-bar shade chips encode dark/light ROLE, not a pickable color.
        ? <span className="legend-dot" style={{ background: item.color }} />
        : <ColorSwatch small color={s.color} dash={item.dash} ring={ring}
            onChange={hex => dispatch({ type: 'UPDATE_SERIES', id: s.id, patch: { color: hex } })} />}
      <InlineLabel
        value={s.name}
        placeholder="series"
        dim={!visible}
        onCommit={name => dispatch({ type: 'UPDATE_SERIES', id: s.id, patch: { name } })}
      />
      <button
        type="button"
        className="legend-eye"
        title={visible ? 'Hide series' : 'Show series'}
        onClick={() => dispatch({ type: 'UPDATE_SERIES', id: s.id, patch: { visible: !visible } })}
      >
        <EyeIcon off={!visible} />
      </button>
    </div>
  );
}

function ExtraEntry({ extra }) {
  const { dispatch } = useStore();
  return (
    <div className="legend-entry">
      {extra.kind === 'gradient' ? (
        <span
          className="legend-ramp"
          title={`${extra.from} → ${extra.to}`}
          style={{ background: `linear-gradient(90deg, ${extra.from}, ${extra.to})` }}
        />
      ) : (
        <ColorSwatch small color={extra.color} onChange={hex => dispatch({ type: 'UPDATE_LEGEND_EXTRA', id: extra.id, patch: { color: hex } })} />
      )}
      <InlineLabel
        value={extra.label}
        placeholder={extra.kind === 'gradient' ? 'range' : 'label'}
        onCommit={label => dispatch({ type: 'UPDATE_LEGEND_EXTRA', id: extra.id, patch: { label } })}
      />
      <button
        type="button"
        className="legend-eye"
        title="Remove key entry"
        onClick={() => dispatch({ type: 'DELETE_LEGEND_EXTRA', id: extra.id })}
      >
        <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </div>
  );
}

/**
 * ChartLegend — one component, two placements.
 * @param items    output of legendItemsFor(state) (series entries)
 * @param extras   state.legendExtras (custom swatch/gradient key entries)
 * @param floating true → boxed overlay (position handled by parent class)
 */
export default function ChartLegend({ items, extras = [], floating = false, top = false }) {
  const wrapRef = useRef(null);
  const { state } = useStore();
  const { theme } = useTheme();
  // Outlined markers → key dots get the same ink ring (bar charts keep flat chips).
  const ring = state.chartType !== 'bar' && (state.markerStyle || 'outlined') === 'outlined'
    ? chartInk(resolveChartColors(state, theme).chartBgColor).marker : null;
  const count = items.length + extras.length;

  // Entry pop-in when the key gains a member (new series / new range).
  const prevCount = useRef(count);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || prevCount.current === count) { prevCount.current = count; return; }
    const grew = count > prevCount.current;
    prevCount.current = count;
    if (!grew) return;
    const last = el.querySelector('.legend-entry:last-child');
    if (!last) return;
    const tween = gsap.fromTo(last, { opacity: 0, scale: 0.8, y: 3 }, { opacity: 1, scale: 1, y: 0, duration: 0.22, ease: 'back.out(2)' });
    return () => tween.kill();
  }, [count]);

  if (count === 0) return null;
  return (
    <div ref={wrapRef} className={floating ? 'legend legend-floating-inner' : `legend legend-strip${top ? ' legend-top' : ''}`}>
      {items.map(it => <SeriesEntry key={it.id} item={it} ring={ring} />)}
      {extras.map(ex => <ExtraEntry key={ex.id} extra={ex} />)}
    </div>
  );
}
