import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStore, resolveChartColors } from '../store';
import { useTheme } from '../theme';
import { parseLineSet } from '../lib/codeHighlight';
import {
  defaultCode, codeColors, drawCodeCanvas, ensureCodeFonts, codeFontSize, formatLineSet,
} from '../lib/codeImage';

// ── Code tab ─────────────────────────────────────────────────────────────────
// The card shows the exact canvas the PNG export uses. Click a line to
// highlight it, drag (or shift-click) for a range, click a highlighted line
// to clear it. Double-click, or "edit code", swaps in a plain editor. The
// title, subtitle, colors and type sizes are the graph's own, so a style
// profile styles code the same way it styles charts.

function CodeEditor({ value, onChange, onDone, onPaste, colors, fontSize, autoFocus }) {
  const ref = useRef(null);
  useEffect(() => { if (autoFocus) ref.current?.focus(); }, [autoFocus]);
  return (
    <textarea
      ref={ref}
      className="code-editor"
      style={{ background: colors.panel, color: colors.text, borderColor: colors.border, fontSize }}
      value={value}
      placeholder={'paste or type code here\n\nthe language is picked up automatically (or set it in the sidebar)'}
      spellCheck={false}
      onChange={e => onChange(e.target.value)}
      onPaste={onPaste}
      onKeyDown={e => {
        // Tab types an indent instead of leaving the box
        if (e.key === 'Tab' && !e.shiftKey) {
          e.preventDefault();
          const el = e.currentTarget, a = el.selectionStart, b = el.selectionEnd;
          onChange(el.value.slice(0, a) + '    ' + el.value.slice(b));
          requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = a + 4; });
        }
        if (onDone && (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && e.key === 'Enter'))) {
          e.preventDefault();
          onDone();
        }
      }}
    />
  );
}

export function CodeTextView() {
  // the data view: just the source, full size
  const { state, set } = useStore();
  const { theme } = useTheme();
  const code = { ...defaultCode(), ...(state.code || {}) };
  const { chartBgColor, chartAxisLabelHex } = resolveChartColors(state, theme);
  const C = codeColors(chartBgColor, chartAxisLabelHex, code.accent);
  return (
    <div className="code-data-view">
      <CodeEditor value={code.text} colors={C} fontSize={codeFontSize(state.fontSizes)}
        onChange={text => set('code', { ...code, text })} />
    </div>
  );
}

export default function CodePanel() {
  const { state, set } = useStore();
  const { theme } = useTheme();
  const code = useMemo(() => ({ ...defaultCode(), ...(state.code || {}) }), [state.code]);
  const { chartBgColor, chartAxisLabelHex } = resolveChartColors(state, theme);
  const C = useMemo(() => codeColors(chartBgColor, chartAxisLabelHex, code.accent),
    [chartBgColor, chartAxisLabelHex, code.accent]);
  const fontSize = codeFontSize(state.fontSizes);
  const update = (patch) => set('code', { ...code, ...patch });

  const [editing, setEditing] = useState(false);
  const [fontsReady, setFontsReady] = useState(false);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState(null);
  const [drag, setDrag] = useState(null);   // { from, to } while dragging over lines
  const anchorRef = useRef(null);           // last clicked line, for shift-click
  const wrapRef = useRef(null);
  const hostRef = useRef(null);
  const canvasRef = useRef(null);

  const empty = !code.text.trim();
  const showEditor = editing || empty;

  useEffect(() => {
    let alive = true;
    ensureCodeFonts(fontSize).then(() => { if (alive) setFontsReady(true); });
    return () => { alive = false; };
  }, [fontSize]);

  // the panel stretches to the card's width (longer code scrolls sideways)
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    // floor the real (fractional) width: at 125%/150% display scaling a
    // rounded-up width overflows by a fraction of a pixel and shows a scrollbar
    const measure = () => setWidth(Math.floor(el.getBoundingClientRect().width) - 1);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [showEditor]);

  // highlighted lines, with an in-progress drag shown as already highlighted
  const shown = useMemo(() => {
    if (!drag) return code.highlight;
    const set = parseLineSet(code.highlight);
    for (let n = Math.min(drag.from, drag.to); n <= Math.max(drag.from, drag.to); n++) set.add(n);
    return formatLineSet(set);
  }, [code.highlight, drag]);

  useEffect(() => {
    const host = hostRef.current;
    if (showEditor || !host || !fontsReady || !width) return;
    const scale = Math.max(2, window.devicePixelRatio || 1);
    const cv = drawCodeCanvas({ ...code, highlight: shown }, C, {
      scale, fontSize, minWidth: width, hoverLine: drag ? null : hover,
    });
    cv.style.width = `${cv.width / scale}px`;
    cv.style.height = `${cv.height / scale}px`;
    host.replaceChildren(cv);
    canvasRef.current = cv;
  }, [code, shown, C, fontSize, width, hover, drag, showEditor, fontsReady]);

  // mouse position → line number (null when between lines or off the code)
  const lineAt = (e) => {
    const cv = canvasRef.current;
    if (!cv?._layout) return null;
    const r = cv.getBoundingClientRect();
    const y = (e.clientY - r.top) * (cv.height / r.height);
    const { top, lineH, count, startLine } = cv._layout;
    const i = Math.floor((y - top) / lineH);
    return i >= 0 && i < count ? startLine + i : null;
  };

  const onDown = (e) => {
    if (e.button !== 0 || e.detail > 1) return;   // a double-click edits instead
    const n = lineAt(e);
    if (n === null) return;
    e.preventDefault();
    const from = e.shiftKey && anchorRef.current !== null ? anchorRef.current : n;
    setDrag({ from, to: n, shift: e.shiftKey });
  };
  const onMove = (e) => {
    const n = lineAt(e);
    if (drag && n !== null && n !== drag.to) setDrag({ ...drag, to: n });
    if (!drag && n !== hover) setHover(n);
  };
  useEffect(() => {
    if (!drag) return;
    const up = () => {
      const lines = parseLineSet(code.highlight);
      const a = Math.min(drag.from, drag.to), b = Math.max(drag.from, drag.to);
      if (a === b && !drag.shift && lines.has(a)) lines.delete(a);   // click a lit line: clear it
      else for (let n = a; n <= b; n++) lines.add(n);
      anchorRef.current = drag.to;
      update({ highlight: formatLineSet(lines) });
      setDrag(null);
    };
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  }); // re-bound each render so it sees the latest drag and code

  if (showEditor) {
    return (
      <div className="code-panel editing">
        <CodeEditor value={code.text} colors={C} fontSize={fontSize} autoFocus
          onChange={text => { if (!editing) setEditing(true); update({ text }); }}
          // pasting into an empty card shows the result right away
          onPaste={() => { if (empty) requestAnimationFrame(() => setEditing(false)); }}
          onDone={empty ? null : () => setEditing(false)} />
        {!empty && (
          <div className="code-panel-bar">
            <span className="code-panel-hint">esc or ⌘⏎ when you're done</span>
            <button className="btn primary" onClick={() => setEditing(false)}>done</button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="code-panel">
      <div className="code-panel-tools">
        {code.highlight && (
          <button className="btn subtle code-tool" onClick={() => update({ highlight: '' })}>clear highlights</button>
        )}
        <button className="btn subtle code-tool" onClick={() => setEditing(true)}>edit code</button>
      </div>
      <div ref={wrapRef} className="code-scroll" id="codeCanvasWrap"
        onMouseDown={onDown} onMouseMove={onMove} onMouseLeave={() => setHover(null)}
        onDoubleClick={() => setEditing(true)}>
        <div ref={hostRef} />
      </div>
    </div>
  );
}
