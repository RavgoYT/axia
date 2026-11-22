// Axia landing site: reveal-on-scroll, the floating header, and two small
// scroll-linked motions (hero tilt, export rail drift). Transforms only, one
// rAF per frame, nothing when the person prefers reduced motion.

// Share links made before the app moved to /app/ still point at "/#g=…".
if (location.hash.startsWith('#g=')) location.replace('/app/' + location.hash);

import { LINKS, FEATURED } from './community.js';

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ── Community: share buttons + featured carousel ─────────────────────────────
{
  const site = location.origin + '/';
  const text = `Made this graph in Axia${LINKS.xHandle ? ` via @${LINKS.xHandle}` : ''}`;
  const q = new URLSearchParams({ text, url: site });
  if (LINKS.hashtag) q.set('hashtags', LINKS.hashtag);
  document.getElementById('shareX').href = `https://x.com/intent/post?${q}`;
  const discord = document.getElementById('shareDiscord');
  if (LINKS.discord) { discord.href = LINKS.discord; discord.hidden = false; }

  const rail = document.getElementById('rail');
  if (FEATURED.length) {
    for (const f of FEATURED) {
      const fig = document.createElement('figure');
      fig.className = 'rail-item';
      const shot = document.createElement('div');
      shot.className = 'shot shot-flat';
      const img = new Image();
      img.src = f.src; img.alt = f.alt || ''; img.loading = 'lazy';
      shot.append(img);
      const cap = document.createElement('figcaption');
      const by = document.createElement(f.href ? 'a' : 'span');
      by.className = 'by'; by.textContent = f.by || '';
      if (f.href) { by.href = f.href; by.target = '_blank'; by.rel = 'noopener'; }
      cap.append(by);
      fig.append(shot, cap);
      rail.append(fig);
    }
    rail.classList.add('carousel');
    const nav = document.getElementById('railNav');
    nav.hidden = false;
    nav.addEventListener('click', (e) => {
      const btn = e.target.closest('.rail-btn');
      if (!btn) return;
      const step = rail.querySelector('.rail-item')?.getBoundingClientRect().width || 400;
      rail.scrollBy({ left: Number(btn.dataset.dir) * (step + 24), behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  }
}

// ── Reveal on scroll ──────────────────────────────────────────────────────────
const revealer = new IntersectionObserver((entries) => {
  entries.forEach(e => {
    if (!e.isIntersecting) return;
    e.target.classList.add('in');
    revealer.unobserve(e.target);
  });
}, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
document.querySelectorAll('.reveal').forEach(el => revealer.observe(el));

// ── Scroll-driven bits ────────────────────────────────────────────────────────
const nav = document.getElementById('nav');
const heroShot = document.getElementById('heroShot');
const rail = document.getElementById('rail');
const toned = [...document.querySelectorAll('[data-tone]')];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

let ticking = false;
function frame() {
  ticking = false;
  const y = scrollY, vh = innerHeight;

  // Header: plain row at the very top, floating pill once you scroll.
  nav.classList.toggle('lifted', y > 24);
  // Match the section under the header so the pill reads on dark backgrounds.
  const probe = 40;
  const under = toned.find(s => { const r = s.getBoundingClientRect(); return r.top <= probe && r.bottom > probe; });
  nav.classList.toggle('on-night', under?.dataset.tone === 'night');

  if (reduceMotion) return;

  // Hero screenshot lays flat over the first ~60% of a screen of scrolling.
  if (heroShot) {
    const p = clamp(y / (vh * 0.6));
    const ease = 1 - Math.pow(1 - p, 3);
    heroShot.style.setProperty('--tilt', `${16 * (1 - ease)}deg`);
    heroShot.style.setProperty('--zoom', `${0.94 + 0.06 * ease}`);
    heroShot.style.setProperty('--lift', `${-24 * ease}px`);
  }

  // Export rail drifts sideways while its section passes through the view.
  if (rail && innerWidth > 860 && !rail.classList.contains('carousel')) {
    const r = rail.getBoundingClientRect();
    const t = clamp((vh - r.top) / (vh + r.height));
    rail.style.setProperty('--rail', `${(0.5 - t) * 36}px`);
  }
}
const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(frame); } };
addEventListener('scroll', onScroll, { passive: true });
addEventListener('resize', onScroll);
frame();
