import { useState, useRef, useEffect } from 'react';
import { useStore } from '../store';

function TitleField({ value, onCommit, placeholder, style, editingStyle, title }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value || '');
  const inputRef = useRef(null);

  useEffect(() => {
    if (editing) {
      setDraft(value || '');
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [editing]); // eslint-disable-line

  const commit = () => {
    onCommit(draft.trim());
    setEditing(false);
  };
  const cancel = () => setEditing(false);

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="text"
        value={draft}
        placeholder={placeholder}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => {
          if (e.key === 'Enter') commit();
          else if (e.key === 'Escape') cancel();
        }}
        style={{
          ...style,
          ...editingStyle,
          width: '100%',
          background: 'var(--surface-3)',
          border: '1px solid var(--border-hover)',
          borderRadius: 'var(--radius-xs)',
          padding: '4px 10px',
        }}
      />
    );
  }

  return (
    <button
      onClick={() => setEditing(true)}
      title={title}
      style={{
        display: 'block',
        background: 'transparent',
        border: '1px solid transparent',
        borderRadius: 6,
        cursor: 'text',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        textAlign: 'left',
        padding: '4px 10px',
        margin: 0,
        maxWidth: '100%',
        minWidth: 0,
        transition: 'border-color 0.12s, color 0.12s, background 0.12s',
        ...style,
      }}
      onMouseEnter={e => {
        e.currentTarget.style.borderColor = 'var(--border)';
        e.currentTarget.style.background = 'var(--surface-3)';
      }}
      onMouseLeave={e => {
        e.currentTarget.style.borderColor = 'transparent';
        e.currentTarget.style.background = 'transparent';
      }}
    >
      {value || placeholder}
    </button>
  );
}

export default function EditableTitle() {
  const { state, set } = useStore();
  // Alignment + sizes are graph state, so what's on screen here is exactly
  // what the export composer will draw — same align, same px.
  const align = state.titleAlign || 'left';
  const fs = state.fontSizes || {};
  const alignItems = align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start';
  // Optical alignment: the 10px inner padding is cancelled on the flush edge
  // so the text sits exactly on the card's content edge.
  const edge = align === 'left' ? { marginLeft: -10 } : align === 'right' ? { marginRight: -10 } : {};
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems, flex: 1, minWidth: 0 }}>
      <TitleField
        value={state.chartTitle}
        onCommit={v => set('chartTitle', v)}
        placeholder="Untitled graph"
        title="Click to edit title"
        style={{ fontSize: fs.title || 21, fontWeight: 700, fontFamily: 'var(--font-body)', color: 'var(--text)', letterSpacing: '-0.01em', maxWidth: '100%', textAlign: align, ...edge }}
      />
      <TitleField
        value={state.chartSubtitle}
        onCommit={v => set('chartSubtitle', v)}
        placeholder="Add a subtitle"
        title="Click to edit subtitle"
        style={{ fontSize: fs.subtitle || 13, fontStyle: 'italic', fontFamily: 'var(--font-serif)', color: 'var(--text-3)', maxWidth: '100%', textAlign: align, ...edge }}
      />
    </div>
  );
}