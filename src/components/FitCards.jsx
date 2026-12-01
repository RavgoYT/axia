import { useRef, useEffect } from 'react';
import { gsap } from 'gsap';
import { computeFit, fmt, fmtPM } from '../lib/math';

function FitCard({ s, xLabel, yLabel }) {
  const fit = computeFit(s.rows, s.fitType);
  const cardRef = useRef(null);
  const paramRefs = useRef([]);
  const r2Ref = useRef(null);
  const prevRef = useRef(null);

  // Entrance animation
  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const tween = gsap.fromTo(el,
      { opacity: 0, y: 8, scale: 0.97 },
      { opacity: 1, y: 0, scale: 1, duration: 0.22, ease: 'power2.out' }
    );
    return () => tween.kill();
  }, []);

  // Flash changed values
  useEffect(() => {
    if (!fit.valid) { prevRef.current = null; return; }
    const prevParams = prevRef.current?.params;
    const targets = [];
    if (prevParams) {
      fit.params?.forEach((p, i) => {
        if (prevParams[i] !== p && paramRefs.current[i]) targets.push(paramRefs.current[i]);
      });
      if (prevRef.current.r2 !== fit.r2 && r2Ref.current) targets.push(r2Ref.current);
    }
    // Always update ref before animating
    prevRef.current = { params: fit.params ? [...fit.params] : null, r2: fit.r2 };
    if (!targets.length) return;
    const tween = gsap.fromTo(targets,
      { opacity: 0, x: -4 },
      { opacity: 1, x: 0, duration: 0.2, ease: 'power2.out', stagger: 0.03 }
    );
    return () => tween.kill();
  }, [fit.valid, JSON.stringify(fit.params), fit.r2]); // eslint-disable-line

  return (
    <div ref={cardRef} className="fit-card">
      <div className="fit-card-head">
        <span className="legend-dot" style={{ background: s.color }} />
        <span className="fit-card-name">{s.name}</span>
      </div>
      {!fit.valid ? (
        <div className="fit-line"><span>need more valid points for this fit</span></div>
      ) : (
        <>
          <div className="fit-line">
            {fit.paramNames?.map((name, i) => {
              const val = fit.params?.[i];
              const err = fit.paramErrs?.[i];
              if (val === undefined || val === null) return null;
              return (
                <span key={name}>
                  {name}{' '}
                  <span ref={el => { paramRefs.current[i] = el; }} className="val accentv">
                    {fmtPM(val, err)}
                  </span>
                </span>
              );
            })}
            <span>r² <span ref={r2Ref} className="val">{fmt(fit.r2, 5)}</span></span>
            {fit.redChi2 !== null && fit.redChi2 !== undefined && (
              <span>χ²ᵣ <span className="val">{fmt(fit.redChi2, 4)}</span></span>
            )}
            <span>n = <span className="val">{fit.n}</span></span>
            {fit.weighted !== undefined && (
              <span style={{ color: fit.weighted ? 'var(--accent)' : 'var(--text-3)', fontSize: 8, letterSpacing: '0.1em' }}>
                {fit.weighted ? 'WLS' : 'OLS'}
              </span>
            )}
          </div>
          {fit.note && (
            <div className="fit-line" style={{ color: 'var(--text-3)' }}><span>{fit.note}</span></div>
          )}
          <div className="fit-line" style={{ color: 'var(--text-3)' }}>
            <span>{fit.equation ? fit.equation(xLabel, yLabel) : ''}</span>
          </div>
        </>
      )}
    </div>
  );
}

export default function FitCards({ series, xLabel, yLabel }) {
  // Islands exist only for series that actually HAVE a fit: hidden series
  // and fit:'none' series contribute nothing, so with every fit off the row
  // collapses to zero height — on screen and in every export.
  const visible = series.filter(s => s.visible !== false && s.fitType && s.fitType !== 'none');
  const rowRef = useRef(null);
  const prevCountRef = useRef(visible.length);

  // Animate the row fading when series count changes
  useEffect(() => {
    const el = rowRef.current;
    if (!el || prevCountRef.current === visible.length) {
      prevCountRef.current = visible.length;
      return;
    }
    prevCountRef.current = visible.length;
    // Brief fade-through so the grid reflow isn't a jarring jump
    const tween = gsap.fromTo(el,
      { opacity: 0.4 },
      { opacity: 1, duration: 0.25, ease: 'power1.out' }
    );
    return () => tween.kill();
  }, [visible.length]);

  if (!visible.length) return null;
  return (
    <div ref={rowRef} className="fit-cards-row">
      {visible.map(s => (
        <FitCard key={s.id} s={s} xLabel={xLabel} yLabel={yLabel} />
      ))}
    </div>
  );
}