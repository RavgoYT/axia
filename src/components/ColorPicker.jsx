import { createPortal } from 'react-dom';
import { useEffect, useRef, useState, useCallback, useLayoutEffect, forwardRef, useImperativeHandle } from 'react';
import { gsap } from 'gsap';
import { BRAND_COLORS } from '../store';

// ── Color picker ─────────────────────────────────────────────────────────────
// Redesigned around three ideas from the brief:
//   1. PRESETS = the brand palette only (the same 8-color cycle series draw
//      from), plus a RECENTS row of the same length for symmetry — no more
//      random rainbow grid competing with the brand system.
//   2. The free-pick surface is a proper HSV *wheel* (angle = hue, radius =
//      saturation) with a separate brightness slider — more tactile and more
//      accurate for "a touch warmer / a touch grayer" adjustments than the
//      old square gradient.
//   3. Hex in/out stays, uppercase, 6-digit (chart colors are solid).
//
// Recents are committed when a color choice is *finished* (popover closes or
// a preset/recent is clicked), not on every drag frame — so scrubbing the
// wheel doesn't flood the row with intermediate hues.

const RECENTS_KEY = 'graphtool:recentColors';
const RECENT_SLOTS = BRAND_COLORS.length; // symmetry with the brand row

function loadRecents() {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENTS_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter(h => /^#[0-9a-f]{6}$/i.test(h)).slice(0, RECENT_SLOTS) : [];
  } catch { return []; }
}

function pushRecent(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return loadRecents();
  const brand = new Set(BRAND_COLORS.map(c => c.toLowerCase()));
  const h = hex.toLowerCase();
  if (brand.has(h)) return loadRecents(); // brand colors have their own row
  const next = [h, ...loadRecents().filter(r => r.toLowerCase() !== h)].slice(0, RECENT_SLOTS);
  try { localStorage.setItem(RECENTS_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  return next;
}

// ── HSV math ────────────────────────────────────────────────────────────────
function hsvToRgb(h, s, v) {
  const i = Math.floor(h / 60) % 6;
  const f = h / 60 - Math.floor(h / 60);
  const p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i].map(x => Math.round(x * 255));
}

function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  const s = max === 0 ? 0 : d / max, v = max;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + 6) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return { h, s, v };
}

function hexToHsv(hex) {
  hex = String(hex || '#aaaaaa').replace('#', '');
  if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
  const r = parseInt(hex.slice(0, 2), 16) || 0;
  const g = parseInt(hex.slice(2, 4), 16) || 0;
  const b = parseInt(hex.slice(4, 6), 16) || 0;
  return rgbToHsv(r, g, b);
}

const toHex2 = (n) => n.toString(16).padStart(2, '0').toUpperCase();
function hsvToHex(h, s, v) {
  const [r, g, b] = hsvToRgb(h, s, v);
  return '#' + toHex2(r) + toHex2(g) + toHex2(b);
}

// ── Popover ─────────────────────────────────────────────────────────────────
export const ColorPickerPopover = forwardRef(function ColorPickerPopover({ triggerRef, initialHex, onChange, onClose }, ref) {
  const [hue, setHue] = useState(0);
  const [sat, setSat] = useState(0);
  const [val, setVal] = useState(1);
  const [hexInput, setHexInput] = useState('');
  const [recents, setRecents] = useState(loadRecents);
  const [pos, setPos] = useState({ left: 0, top: 0, origin: 'top left' });
  const [closing, setClosing] = useState(false);

  const wheelRef = useRef(null);
  const valWrapRef = useRef(null);
  const popRef = useRef(null);
  const dragTarget = useRef(null);      // 'wheel' | 'val' | null
  const lastHexRef = useRef(initialHex); // committed into recents on close

  const POP_W = 236;

  // Position beside the trigger, flipped/clamped to stay on screen. Height
  // isn't a fixed guess — the wheel + two chip rows + brightness slider add
  // up to more than a round-number estimate, and a stale guess is exactly
  // what let the panel run off the bottom of the viewport. We measure the
  // popover's own rendered height (already in the DOM via the ref, just
  // positioned at the stale spot) and clamp against that instead. Width is
  // now clamped too — a trigger near the left edge could previously push
  // the panel off-screen to the left with no correction.
  useLayoutEffect(() => {
    if (triggerRef?.current && popRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const pw = POP_W;
      const ph = popRef.current.getBoundingClientRect().height || 420;
      let left = rect.right + 8;
      let originX = 'left';
      if (left + pw > window.innerWidth - 8) { left = rect.left - pw - 8; originX = 'right'; }
      left = Math.max(8, Math.min(left, window.innerWidth - pw - 8));
      const clampedTop = Math.max(8, Math.min(rect.top, window.innerHeight - ph - 8));
      const originY = clampedTop < rect.top ? 'bottom' : 'top';
      setPos({ left, top: clampedTop, origin: `${originY} ${originX}` });
    }
  }, [triggerRef]);

  // Init from the incoming hex.
  useEffect(() => {
    const { h, s, v } = hexToHsv(initialHex);
    setHue(h); setSat(s); setVal(v);
    setHexInput(hsvToHex(h, s, v));
    lastHexRef.current = hsvToHex(h, s, v);
  }, [initialHex]);

  // Entrance: pop the panel, then stagger the swatch rows in.
  useEffect(() => {
    if (!popRef.current) return;
    const q = gsap.utils.selector(popRef.current);
    const tl = gsap.timeline();
    tl.fromTo(popRef.current, { opacity: 0, scale: 0.95, y: -4 }, { opacity: 1, scale: 1, y: 0, duration: 0.16, ease: 'power2.out' });
    tl.fromTo(q('.cp-chip'), { opacity: 0, scale: 0.5 }, { opacity: 1, scale: 1, duration: 0.18, ease: 'back.out(2.2)', stagger: 0.012 }, '-=0.05');
    return () => tl.kill();
  }, []);

  useImperativeHandle(ref, () => ({ requestClose: () => setClosing(true) }));

  // Exit: commit the final color into recents, then animate out.
  useEffect(() => {
    if (!closing) return;
    pushRecent(lastHexRef.current);
    if (!popRef.current) { onClose?.(); return; }
    gsap.to(popRef.current, {
      opacity: 0, scale: 0.95, duration: 0.12, ease: 'power1.in',
      onComplete: () => onClose?.(),
    });
  }, [closing, onClose]);

  const fire = useCallback((h, s, v) => {
    const hex = hsvToHex(h, s, v);
    lastHexRef.current = hex;
    setHexInput(hex);
    onChange?.(hex);
  }, [onChange]);

  const getXY = (e) => {
    if (e.touches?.[0]) return { x: e.touches[0].clientX, y: e.touches[0].clientY };
    if (e.changedTouches?.[0]) return { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
    return { x: e.clientX, y: e.clientY };
  };

  // Wheel geometry: angle from 12 o'clock (matches conic-gradient default) →
  // hue; normalized radius → saturation. Value is the slider below.
  const updateFromWheel = useCallback((e) => {
    const el = wheelRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
    const { x, y } = getXY(e);
    const dx = x - cx, dy = y - cy;
    const r = Math.min(1, Math.hypot(dx, dy) / (rect.width / 2));
    let ang = Math.atan2(dx, -dy) * 180 / Math.PI; // 0° at top, clockwise
    if (ang < 0) ang += 360;
    setHue(ang); setSat(r);
    fire(ang, r, val);
  }, [val, fire]);

  const updateFromVal = useCallback((e) => {
    const el = valWrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const { x } = getXY(e);
    const v = Math.max(0, Math.min(1, (x - rect.left) / rect.width));
    setVal(v);
    fire(hue, sat, v);
  }, [hue, sat, fire]);

  useEffect(() => {
    const move = (e) => {
      if (!dragTarget.current) return;
      e.preventDefault();
      if (dragTarget.current === 'wheel') updateFromWheel(e);
      else if (dragTarget.current === 'val') updateFromVal(e);
    };
    const up = () => { dragTarget.current = null; };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    window.addEventListener('touchmove', move, { passive: false });
    window.addEventListener('touchend', up);
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', up);
    };
  }, [updateFromWheel, updateFromVal]);

  // Outside click closes (with commit); orphan-guard if the trigger unmounts.
  useEffect(() => {
    const handler = (e) => {
      if (!popRef.current || popRef.current.contains(e.target)) return;
      if (triggerRef?.current?.contains(e.target)) return;
      setClosing(true);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [triggerRef]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (!triggerRef?.current || !document.body.contains(triggerRef.current)) setClosing(true);
    }, 300);
    return () => clearInterval(interval);
  }, [triggerRef]);

  const applyHex = (hex, { commitRecent = false } = {}) => {
    const { h, s, v } = hexToHsv(hex);
    setHue(h); setSat(s); setVal(v);
    const clean = hsvToHex(h, s, v);
    setHexInput(clean);
    lastHexRef.current = clean;
    onChange?.(clean);
    if (commitRecent) setRecents(pushRecent(clean));
  };

  // EyeDropper is progressive enhancement — Chromium only, harmless absent.
  const canEyedrop = typeof window !== 'undefined' && 'EyeDropper' in window;
  const eyedrop = async () => {
    try {
      const res = await new window.EyeDropper().open();
      if (res?.sRGBHex) applyHex(res.sRGBHex);
    } catch { /* user dismissed */ }
  };

  // Thumb position on the wheel (polar → cartesian, 0° at top).
  const WHEEL = POP_W - 32; // wheel diameter within padding
  const thumbX = WHEEL / 2 + Math.sin(hue * Math.PI / 180) * sat * (WHEEL / 2);
  const thumbY = WHEEL / 2 - Math.cos(hue * Math.PI / 180) * sat * (WHEEL / 2);
  const fullHex = hsvToHex(hue, sat, 1); // slider gradient endpoint at V=1
  const currentHex = hsvToHex(hue, sat, val);

  const chip = (hex, key, extraClass = '') => (
    <button
      key={key}
      type="button"
      className={`cp-chip${extraClass}${hex.toLowerCase() === currentHex.toLowerCase() ? ' selected' : ''}`}
      style={{ background: hex }}
      title={hex.toUpperCase()}
      onClick={() => applyHex(hex, { commitRecent: true })}
    />
  );

  return createPortal(
    <div
      ref={popRef}
      className="cp-popover"
      style={{ left: pos.left, top: pos.top, width: POP_W, transformOrigin: pos.origin }}
    >
      {/* Brand palette — the same cycle new series draw from */}
      <div className="cp-row-label">brand</div>
      <div className="cp-chip-row">
        {BRAND_COLORS.map((hex, i) => chip(hex, 'b' + i))}
      </div>

      {/* Recents — same slot count as the brand row for symmetry */}
      <div className="cp-row-label">recent</div>
      <div className="cp-chip-row">
        {Array.from({ length: RECENT_SLOTS }, (_, i) =>
          recents[i]
            ? chip(recents[i], 'r' + i)
            : <span key={'r' + i} className="cp-chip empty" aria-hidden="true" />
        )}
      </div>

      {/* HSV wheel: conic hue ring + radial desaturation to center; a
          brightness veil dims the whole disc as V drops so the wheel always
          previews true output colors. */}
      <div
        ref={wheelRef}
        className="cp-wheel"
        style={{ width: WHEEL, height: WHEEL }}
        onMouseDown={e => { dragTarget.current = 'wheel'; updateFromWheel(e); }}
        onTouchStart={e => { dragTarget.current = 'wheel'; updateFromWheel(e); }}
      >
        <div className="cp-wheel-veil" style={{ opacity: 1 - val }} />
        <div
          className="cp-wheel-thumb"
          style={{ left: thumbX, top: thumbY, background: currentHex }}
        />
      </div>

      {/* Brightness */}
      <div
        ref={valWrapRef}
        className="cp-val-wrap"
        style={{ background: `linear-gradient(to right, #000, ${fullHex})` }}
        onMouseDown={e => { dragTarget.current = 'val'; updateFromVal(e); }}
        onTouchStart={e => { dragTarget.current = 'val'; updateFromVal(e); }}
      >
        <div className="cp-val-thumb" style={{ left: `${val * 100}%`, background: currentHex }} />
      </div>

      {/* Preview · hex · (eyedropper) */}
      <div className="cp-bottom">
        <div className="cp-preview"><div className="cp-preview-fill" style={{ background: currentHex }} /></div>
        <input
          className="cp-hex-input"
          type="text"
          maxLength={7}
          value={hexInput}
          spellCheck={false}
          onChange={e => {
            setHexInput(e.target.value.toUpperCase());
            const raw = e.target.value.trim();
            const clean = raw.startsWith('#') ? raw : '#' + raw;
            if (/^#[0-9A-Fa-f]{6}$/.test(clean)) applyHex(clean);
          }}
          onBlur={() => setHexInput(currentHex)}
        />
        {canEyedrop && (
          <button type="button" className="cp-eyedrop" title="Pick a color from the screen" onClick={eyedrop}>
            <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m2 22 1-1h3l9-9" /><path d="M3 21v-3l9-9" />
              <path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z" />
            </svg>
          </button>
        )}
      </div>
    </div>,
    document.body
  );
});

// ── Swatch trigger (public API unchanged) ────────────────────────────────────
export function ColorSwatch({ color, onChange, small = false, dash = null, ring = null }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const popoverRef = useRef(null);
  return (
    <>
      <button
        type="button"
        ref={ref}
        className={`cp-trigger${small ? ' sm' : ''}${dash ? ` dash-chip ${dash}` : ''}${ring && !dash ? ' ringed' : ''}`}
        style={dash ? { color } : ring ? { background: color, borderColor: ring } : { background: color }}
        aria-label="Change color"
        onClick={e => {
          e.stopPropagation();
          if (open) popoverRef.current?.requestClose();
          else setOpen(true);
        }}
      />
      {open && (
        <ColorPickerPopover
          ref={popoverRef}
          triggerRef={ref}
          initialHex={color}
          onChange={(hex) => onChange(hex)}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}