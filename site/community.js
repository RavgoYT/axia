// ── Community settings for the landing page ──────────────────────────────────
// Everything about the "share yours" call to action and the featured carousel
// lives here, so adding a link or a featured graph never touches the layout.

export const LINKS = {
  // Discord invite, e.g. 'https://discord.gg/abc123'. The "Join the Discord"
  // button stays hidden until this is set.
  discord: '',
  // X handle without the @, e.g. 'axiagraphs'. Optional: adds "via @handle"
  // to the share post. The "Post on X" button works without it.
  xHandle: '',
  // Hashtag people use when they post their graphs.
  hashtag: 'MadeWithAxia',
};

// Graphs people made with Axia. Each entry becomes a card in the row under
// "Straight into the report"; once there's at least one, the row turns into a
// scrolling carousel (your three examples stay at the front).
// Put images in public/community/ (served as-is at /community/...).
//
// { src: '/community/jane-titration.webp', alt: 'Titration curve with fit',
//   by: '@jane', href: 'https://x.com/jane/status/...' }
export const FEATURED = [];
