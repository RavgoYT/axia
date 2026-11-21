import { useRef, useEffect, useState } from 'react';
import { gsap } from 'gsap';

function ChartIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="6" cy="18" r="1.5" fill="currentColor" stroke="none"/>
      <circle cx="12" cy="10" r="1.5" fill="currentColor" stroke="none"/>
      <circle cx="18" cy="14" r="1.5" fill="currentColor" stroke="none"/>
      <path d="M3 21h18"/>
      <path d="M3 3v18"/>
    </svg>
  );
}
function TableIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="1.5"/>
      <line x1="3" y1="10" x2="21" y2="10"/>
      <line x1="9" y1="4" x2="9" y2="20"/>
    </svg>
  );
}

const OPTIONS = [
  { value: 'plot', label: 'plot', icon: ChartIcon },
  { value: 'data', label: 'data', icon: TableIcon },
];

export default function ViewSwitch({ value, onChange }) {
  const wrapRef = useRef(null);
  const bgRef = useRef(null);
  const btnRefs = useRef({});

  const moveBg = (animate) => {
    const wrap = wrapRef.current;
    const bg = bgRef.current;
    const btn = btnRefs.current[value];
    if (!wrap || !bg || !btn) return;
    const wrapRect = wrap.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const left = btnRect.left - wrapRect.left;
    const width = btnRect.width;
    if (animate) {
      gsap.to(bg, { left, width, duration: 0.22, ease: 'power2.out' });
    } else {
      gsap.set(bg, { left, width });
    }
  };

  useEffect(() => { moveBg(false); }, []);
  useEffect(() => { moveBg(true); }, [value]);

  return (
    <div className="segmented" ref={wrapRef}>
      <div className="seg-bg" ref={bgRef} />
      {OPTIONS.map(opt => {
        const Icon = opt.icon;
        return (
          <button
            key={opt.value}
            ref={el => { btnRefs.current[opt.value] = el; }}
            className={value === opt.value ? 'active' : ''}
            onClick={() => onChange(opt.value)}
          >
            <span><Icon /> {opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}