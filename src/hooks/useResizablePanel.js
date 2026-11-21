import { useState, useRef, useCallback, useEffect } from 'react';

/**
 * useResizablePanel — drives a horizontally-resizable panel (e.g. the sidebar).
 *
 * @param {Object} opts
 * @param {string} opts.storageKey  localStorage key to persist the width under
 * @param {number} opts.defaultWidth
 * @param {number} opts.min
 * @param {number} opts.max
 * @param {'left'|'right'} opts.handleSide  which edge of the panel the handle
 *        sits on. 'left' means dragging left grows the panel (used for a
 *        sidebar docked on the right side of the screen).
 */
export function useResizablePanel({ storageKey, defaultWidth, min, max, handleSide = 'left' }) {
  const [width, setWidth] = useState(() => {
    try {
      const saved = parseFloat(localStorage.getItem(storageKey));
      if (!isNaN(saved)) return Math.min(max, Math.max(min, saved));
    } catch {}
    return defaultWidth;
  });
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef({ x: 0, width: 0 });

  const onMouseDown = useCallback((e) => {
    e.preventDefault();
    dragStart.current = { x: e.clientX, width };
    setDragging(true);
  }, [width]);

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e) => {
      const dx = e.clientX - dragStart.current.x;
      const delta = handleSide === 'left' ? -dx : dx;
      const next = Math.min(max, Math.max(min, dragStart.current.width + delta));
      setWidth(next);
    };
    const onUp = () => {
      setDragging(false);
      try { localStorage.setItem(storageKey, String(width)); } catch {}
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging, min, max, handleSide, storageKey]);

  // Persist whenever width settles (covers programmatic changes too)
  useEffect(() => {
    if (dragging) return;
    try { localStorage.setItem(storageKey, String(width)); } catch {}
  }, [width, dragging, storageKey]);

  return { width, setWidth, dragging, handleProps: { onMouseDown } };
}