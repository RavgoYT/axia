import React from 'react';
import ReactDOM from 'react-dom/client';
import { gsap } from 'gsap';

// The CSS reduced-motion query can't reach GSAP tweens, so collapse them to
// effectively-instant here. timeScale (not duration:0) keeps onComplete
// ordering identical to the animated path.
if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
  gsap.globalTimeline.timeScale(200);
}
import App from './App';
import { StoreProvider } from './store';
import { ThemeProvider } from './theme';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ThemeProvider>
      <StoreProvider>
        <App />
      </StoreProvider>
    </ThemeProvider>
  </React.StrictMode>
);
