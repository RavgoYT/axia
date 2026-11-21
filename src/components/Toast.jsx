import { useEffect, useRef } from 'react';
import { gsap } from 'gsap';

export default function Toast({ message, onDone }) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !message) return;

    gsap.killTweensOf(el);
    const tl = gsap.timeline({ onComplete: () => onDone?.() });
    tl.fromTo(el, { opacity: 0, y: 8, scale: 0.97 }, { opacity: 1, y: 0, scale: 1, duration: 0.18, ease: 'power2.out' });
    tl.to(el, { opacity: 0, y: 8, duration: 0.18, ease: 'power1.in', delay: 1.6 });

    return () => tl.kill();
  }, [message, onDone]);

  if (!message) return null;

  return (
    <div className="toast" ref={ref}>
      <span className="legend-dot" />
      {message}
    </div>
  );
}