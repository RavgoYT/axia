import { axiaDefaultStyle } from '../store';

// ── Style profile storage ────────────────────────────────────────────────────
// Profiles live in localStorage next to the library index so they follow you
// across every graph in this browser:
//   graphtool:styleProfiles → { profiles: [{ id, name, settings, updatedAt }],
//                                defaultId }   (defaultId = new graphs' look)
// "Axia default" is built in (never stored, can't be deleted or edited).

const KEY = 'graphtool:styleProfiles';
export const AXIA_ID = 'axia';

export function loadProfileStore() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    return {
      profiles: Array.isArray(raw?.profiles) ? raw.profiles : [],
      defaultId: raw?.defaultId || AXIA_ID,
    };
  } catch {
    return { profiles: [], defaultId: AXIA_ID };
  }
}

export function saveProfileStore(store) {
  try { localStorage.setItem(KEY, JSON.stringify(store)); return true; }
  catch { return false; }
}

export function allProfiles(store) {
  return [
    { id: AXIA_ID, name: 'Axia default', builtIn: true, settings: axiaDefaultStyle() },
    ...store.profiles,
  ];
}

/** The starred profile (what new graphs start with). */
export function defaultProfile() {
  const store = loadProfileStore();
  const list = allProfiles(store);
  return list.find(p => p.id === store.defaultId) || list[0];
}

export const newProfileId = () => 'sp_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

// Key-order-independent comparison (fontSizes etc. are objects).
const stable = (v) => (v && typeof v === 'object' && !Array.isArray(v)
  ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}'
  : JSON.stringify(v ?? null));

/** Does `current` match a profile's settings (only the keys the profile has)? */
export function matchesProfile(current, profile) {
  return Object.keys(profile.settings).every(k => stable(current[k]) === stable(profile.settings[k]));
}
