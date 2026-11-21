import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';

// ── Context menu (roadmap item 4) ────────────────────────────────────────────
// One generic, keyboard-dismissable menu component + a hook so call sites
// stay tiny:
//
//   const menu = useContextMenu();
//   <div onContextMenu={e => menu.open(e, [
//     { label: 'Duplicate', onClick: ... },
//     { divider: true },
//     { label: 'Delete', danger: true, onClick: ... },
//   ])} />
//   {menu.element}
//
// Rendered through a portal so ancestor overflow/transform styles can't clip
// it; position is clamped to the viewport after first paint using the menu's
// real measured size.
export function useContextMenu() {
  const [menu, setMenu] = useState(null); // { x, y, items } | null

  const open = useCallback((e, items) => {
    e.preventDefault();
    e.stopPropagation();
    if (!items || items.length === 0) return;
    setMenu({ x: e.clientX, y: e.clientY, items });
  }, []);

  const close = useCallback(() => setMenu(null), []);

  return {
    open,
    close,
    element: menu ? <ContextMenu {...menu} onClose={close} /> : null,
  };
}

export default function ContextMenu({ x, y, items, onClose }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ x, y });

  // Clamp to the viewport once we know the rendered size (an estimate-first
  // approach flickers; measuring after paint doesn't, because the menu is
  // painted at most one frame in the wrong spot and browsers batch it away).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      x: Math.min(x, window.innerWidth - r.width - 8),
      y: Math.min(y, window.innerHeight - r.height - 8),
    });
  }, [x, y]);

  useEffect(() => {
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    // Any scroll/resize invalidates the anchor point — just dismiss, like
    // native menus do.
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onClose, true);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onClose, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={ref}
      className="ctx-menu"
      style={{ left: pos.x, top: pos.y }}
      onContextMenu={e => e.preventDefault()}
      role="menu"
    >
      {items.map((it, i) => it.divider ? (
        <div key={i} className="ctx-divider" />
      ) : (
        <button
          key={i}
          role="menuitem"
          className={`ctx-item${it.danger ? ' danger' : ''}`}
          disabled={it.disabled}
          onClick={() => { onClose(); it.onClick?.(); }}
        >
          {it.label}
        </button>
      ))}
    </div>,
    document.body,
  );
}
