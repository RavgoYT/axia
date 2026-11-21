// ── Graph library storage ────────────────────────────────────────────────────
// Two layers (roadmap §5):
//   1. INDEX  — localStorage graphtool:library:index → { graphs: [{id, title,
//      updatedAt, thumbnail, bytes}] }. Small and synchronous, so /home paints
//      instantly without touching any graph blob.
//   2. BLOBS  — IndexedDB "graphtool" / "graphs", keyed by id: the packed
//      project, rows compacted to arrays, then gzip-compressed. IndexedDB
//      quotas are a share of free disk (hundreds of MB+) instead of
//      localStorage's ~5MB, and it stores binary directly (no base64 tax).
//      Falls back to localStorage JSON where IndexedDB is unavailable.
//      Blobs written by older builds under graphtool:graph:<id> are read
//      transparently and moved into IndexedDB on first open.
//
// Blob functions are async; everything resolves to honest booleans/nulls
// instead of throwing mid-autosave.

import { loadProfileStore, saveProfileStore, newProfileId, AXIA_ID } from './profiles';

const INDEX_KEY = 'graphtool:library:index';
const BLOB_PREFIX = 'graphtool:graph:';
const LEGACY_KEY = 'graphtool:project'; // pre-library single save slot

// ── Compact on-disk rows ─────────────────────────────────────────────────────
// localStorage is ~5MB per origin. Rows as {x,xerr,y,yerr,label} objects
// repeat five key names per row, and packState also leaves the active
// dataset's series at the top level next to its snapshot copy. On disk we
// store rows as [x, xerr, y, yerr, label] arrays and drop the duplicate —
// roughly 3× smaller. loadGraph() always returns the normal shape.
const ROW_KEYS = ['x', 'xerr', 'y', 'yerr', 'label'];
const packRows = (rows) => (rows || []).map(r => {
  const a = ROW_KEYS.map(k => r[k] ?? '');
  while (a.length > 3 && a[a.length - 1] === '') a.pop();
  return a;
});
const unpackRows = (rows) => (rows || []).map(r => (Array.isArray(r)
  ? Object.fromEntries(ROW_KEYS.map((k, i) => [k, r[i] ?? '']))
  : r));
const mapSeriesRows = (list, fn) => (list || []).map(s => ({ ...s, rows: fn(s.rows) }));

function compactForDisk(packed) {
  const out = { ...packed, rowsFormat: 'array' };
  const activeHasSnapshot = (packed.datasets || []).some(d => d.id === packed.activeDatasetId && d.snapshot);
  if (activeHasSnapshot) delete out.series;
  else out.series = mapSeriesRows(packed.series, packRows);
  out.datasets = (packed.datasets || []).map(d => (d.snapshot
    ? { ...d, snapshot: { ...d.snapshot, series: mapSeriesRows(d.snapshot.series, packRows) } }
    : d));
  return out;
}

function expandFromDisk(raw) {
  if (!raw || raw.rowsFormat !== 'array') return raw;
  const out = { ...raw };
  delete out.rowsFormat;
  if (out.series) out.series = mapSeriesRows(out.series, unpackRows);
  out.datasets = (out.datasets || []).map(d => (d.snapshot
    ? { ...d, snapshot: { ...d.snapshot, series: mapSeriesRows(d.snapshot.series, unpackRows) } }
    : d));
  if (!out.series) {
    const active = out.datasets.find(d => d.id === out.activeDatasetId) || out.datasets[0];
    out.series = active?.snapshot?.series || [];
  }
  return out;
}

// ── Content signature ────────────────────────────────────────────────────────
// "Edited" time should move only when the graph itself changes — not when it
// is merely opened (which rekeys series ids and triggers an autosave),
// switched between tabs, flipped to the data view, or has a card expanded.
// We hash the on-disk shape minus those view-only bits, with object keys
// sorted so key order never matters.
const stableStr = (v) => {
  if (Array.isArray(v)) return '[' + v.map(stableStr).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stableStr(v[k])).join(',') + '}';
  }
  return JSON.stringify(v ?? null);
};
function contentSig(compact) {
  const seriesOnly = (list) => (list || []).map(s => {
    const { id, expanded, ...rest } = s; // eslint-disable-line no-unused-vars
    if (rest.pairWith !== null && rest.pairWith !== undefined) rest.pairWith = (list || []).findIndex(x => x.id === s.pairWith);
    return rest;
  });
  const o = { ...compact };
  ['activeDatasetId', 'viewMode', 'screen', 'currentGraphId', 'rowsFormat'].forEach(k => { delete o[k]; });
  if (o.series) o.series = seriesOnly(o.series);
  o.datasets = (o.datasets || []).map(d => ({ ...d, snapshot: d.snapshot ? { ...d.snapshot, series: seriesOnly(d.snapshot.series) } : null }));
  // FNV-1a over the canonical string
  const str = stableStr(o);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + '.' + str.length.toString(36);
}

export function newGraphId() {
  return 'g_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

export function loadIndex() {
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    if (!raw) return { graphs: [] };
    const idx = JSON.parse(raw);
    return Array.isArray(idx.graphs) ? idx : { graphs: [] };
  } catch {
    return { graphs: [] };
  }
}

function writeIndex(idx) {
  try { localStorage.setItem(INDEX_KEY, JSON.stringify(idx)); return true; }
  catch { return false; }
}

// ── IndexedDB plumbing ───────────────────────────────────────────────────────
const DB_NAME = 'graphtool';
const STORE = 'graphs';
let dbPromise = null;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB unavailable')); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

function idb(mode, fn) {
  return openDb().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

// ── Compression ──────────────────────────────────────────────────────────────
// Numeric JSON compresses ~5–8× with gzip. Native CompressionStream is in
// every current browser; without it we store plain JSON.
async function encodeBlob(obj) {
  const json = JSON.stringify(obj);
  if (typeof CompressionStream === 'undefined') return { v: 2, fmt: 'json', data: json, rawBytes: json.length };
  const data = await new Response(
    new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))
  ).arrayBuffer();
  return { v: 2, fmt: 'gzip', data, rawBytes: json.length };
}

async function decodeBlob(rec) {
  if (rec.fmt === 'gzip') {
    const text = await new Response(
      new Blob([rec.data]).stream().pipeThrough(new DecompressionStream('gzip'))
    ).text();
    return JSON.parse(text);
  }
  return JSON.parse(rec.data);
}

const blobBytes = (rec) => (rec.fmt === 'gzip' ? rec.data.byteLength : rec.data.length * 2);

// Writes to one id run strictly in order, so a slow older autosave can never
// land on top of a newer one.
const writeQueues = new Map();
function enqueue(id, task) {
  const run = (writeQueues.get(id) || Promise.resolve()).then(task, task);
  writeQueues.set(id, run.catch(() => {}));
  return run;
}

let persistAsked = false;
function askPersistence() {
  // Ask the browser not to evict the library under storage pressure. Silent
  // and best-effort: browsers decide on their own heuristics.
  if (persistAsked) return;
  persistAsked = true;
  try { navigator.storage?.persist?.().catch(() => {}); } catch { /* unsupported */ }
}

/**
 * saveGraph — upsert a graph blob + its index entry.
 * @param {string} id
 * @param {Object} packedState  Output of store.packState (all datasets folded in).
 * @param {string|null} thumbnail  data:image/jpeg;base64 snapshot, or null to
 *        keep the previous thumbnail (e.g. saving from the data view where no
 *        chart canvas exists to capture).
 * @returns {Promise<boolean>} success
 */
export function saveGraph(id, packedState, thumbnail = null) {
  // Serialize NOW (synchronously) so later edits can't leak into this save.
  const compact = compactForDisk(packedState);
  const title = packedState.chartTitle || 'Untitled graph';
  const sig = contentSig(compact);
  return enqueue(id, async () => {
    const before = loadIndex().graphs.find(g => g.id === id);
    // Nothing changed since the last save: keep the blob and the edited time,
    // just refresh the thumbnail if a new one was captured.
    if (before && before.sig === sig) {
      if (!thumbnail) return true;
      const idx = loadIndex();
      return writeIndex({ graphs: idx.graphs.map(g => (g.id === id ? { ...g, thumbnail } : g)) });
    }
    let bytes;
    try {
      const rec = await encodeBlob(compact);
      await idb('readwrite', st => st.put(rec, id));
      bytes = blobBytes(rec);
      try { localStorage.removeItem(BLOB_PREFIX + id); } catch { /* old copy may not exist */ }
      askPersistence();
    } catch {
      // No IndexedDB (or it failed): fall back to the old localStorage slot.
      try {
        const json = JSON.stringify(compact);
        localStorage.setItem(BLOB_PREFIX + id, json);
        bytes = json.length * 2;
      } catch {
        return false; // quota — caller surfaces a "storage full" toast
      }
    }
    const idx = loadIndex();
    const existing = idx.graphs.find(g => g.id === id);
    const entry = {
      id,
      title,
      // A graph saved before signatures existed gets one now WITHOUT moving
      // its time (its first save after this update is usually just an open).
      updatedAt: existing && !existing.sig ? (existing.updatedAt || Date.now()) : Date.now(),
      thumbnail: thumbnail ?? existing?.thumbnail ?? null,
      bytes,
      sig,
    };
    const graphs = existing
      ? idx.graphs.map(g => (g.id === id ? entry : g))
      : [entry, ...idx.graphs];
    return writeIndex({ graphs });
  });
}

/** @returns {Promise<Object|null>} the packed project, or null if missing/invalid */
export async function loadGraph(id) {
  await (writeQueues.get(id) || Promise.resolve()); // read-your-writes
  try {
    const rec = await idb('readonly', st => st.get(id));
    if (rec) return expandFromDisk(await decodeBlob(rec));
  } catch { /* fall through to the legacy slot */ }
  try {
    const raw = localStorage.getItem(BLOB_PREFIX + id);
    if (!raw) return null;
    const packed = expandFromDisk(JSON.parse(raw));
    // Move it into IndexedDB (saveGraph drops the localStorage copy on success).
    await saveGraph(id, packed, null);
    return packed;
  } catch {
    return null;
  }
}

/** @returns {Promise<boolean>} */
export async function deleteGraph(id) {
  const idx = loadIndex();
  const ok = writeIndex({ graphs: idx.graphs.filter(g => g.id !== id) });
  await enqueue(id, async () => {
    try { await idb('readwrite', st => st.delete(id)); } catch { /* not stored there */ }
    try { localStorage.removeItem(BLOB_PREFIX + id); } catch { /* not stored there */ }
  });
  return ok;
}

// ── Thumbnails ───────────────────────────────────────────────────────────────
// Downscaled JPEG keeps index entries small: a 320px-wide JPEG at q=0.6 is
// ~8–15KB vs hundreds of KB for a raw PNG — the index must stay cheap to
// parse since it's read on every /home visit, and localStorage is only
// ~5–10MB total.
export function captureThumbnail(sourceCanvas, targetW = 320) {
  try {
    if (!sourceCanvas || !sourceCanvas.width) return null;
    const scale = targetW / sourceCanvas.width;
    const c = document.createElement('canvas');
    c.width = targetW;
    c.height = Math.max(1, Math.round(sourceCanvas.height * scale));
    const ctx = c.getContext('2d');
    // Thumbnails are always composited on white so dark-theme charts don't
    // read as black voids in the light /home grid (and vice versa the JPEG
    // format has no alpha anyway).
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(sourceCanvas, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.6);
  } catch {
    return null;
  }
}

// ── Legacy migration ─────────────────────────────────────────────────────────
// The pre-library build kept exactly one project under graphtool:project.
// On first run with the library present, fold it in as a normal graph so
// nobody's existing save silently disappears. Idempotent: the legacy key is
// removed after a successful migration.
export async function migrateLegacyProject() {
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    const id = newGraphId();
    if (await saveGraph(id, JSON.parse(raw), null)) {
      localStorage.removeItem(LEGACY_KEY);
      return id;
    }
  } catch { /* leave the legacy slot alone */ }
  return null;
}

// ── Usage estimation ─────────────────────────────────────────────────────────
// navigator.storage.estimate() covers IndexedDB + localStorage for this
// origin; warn when the library passes 80% of what the browser will grant.
export async function estimateUsage() {
  try {
    const { usage = 0, quota = 0 } = (await navigator.storage?.estimate?.()) || {};
    return { usage, quota, nearlyFull: quota > 0 && usage / quota > 0.8 };
  } catch {
    return { usage: 0, quota: 0, nearlyFull: false };
  }
}

// ── Whole-library backup / restore ───────────────────────────────────────────
// Browser storage is per-browser/per-device, so "export your library" IS the
// backup story (roadmap §5). The bundle is a single JSON: index metadata +
// every blob (uncompressed, normal row shape) + style profiles (v2), versioned
// for future changes. v1 files (graphs only) still restore.
export async function exportLibraryBundle() {
  const idx = loadIndex();
  const graphs = [];
  for (const g of idx.graphs) {
    const project = await loadGraph(g.id);
    if (project) graphs.push({ meta: g, project });
  }
  return {
    format: 'graphtool-library',
    version: 2,
    exportedAt: Date.now(),
    graphs,
    styleProfiles: loadProfileStore(), // { profiles, defaultId }
  };
}

// Merge profiles from a backup without ever overwriting the person's own:
// identical ones are skipped (so restoring twice adds nothing), same name but
// different settings comes in as "Name (restored)", id clashes get a new id.
function mergeStyleProfiles(incoming) {
  if (!incoming || !Array.isArray(incoming.profiles)) return 0;
  const store = loadProfileStore();
  // "Report (restored)" from an earlier restore counts as the same profile.
  const same = (mine, p) => (mine.name === p.name || mine.name === `${p.name} (restored)`)
    && JSON.stringify(mine.settings) === JSON.stringify(p.settings);
  const idMap = new Map();
  let added = 0;
  incoming.profiles.forEach(p => {
    if (!p || !p.settings || !p.name) return;
    const dup = store.profiles.find(x => same(x, p));
    if (dup) { idMap.set(p.id, dup.id); return; }
    const id = store.profiles.some(x => x.id === p.id) || p.id === AXIA_ID ? newProfileId() : p.id;
    const name = store.profiles.some(x => x.name === p.name) ? `${p.name} (restored)` : p.name;
    store.profiles.push({ ...p, id, name });
    idMap.set(p.id, id);
    added++;
  });
  // Take the backup's star only if the person hasn't picked one of their own.
  if (store.defaultId === AXIA_ID && incoming.defaultId && idMap.has(incoming.defaultId)) {
    store.defaultId = idMap.get(incoming.defaultId);
  }
  saveProfileStore(store);
  return added;
}

/**
 * importLibraryBundle — merge a bundle back in. Imported graphs always get
 * FRESH ids so restoring on top of an existing library never clobbers
 * same-id graphs (union semantics, not overwrite). Style profiles merge too.
 * @returns {Promise<{graphs: number, profiles: number} | null>} null = not a backup file
 */
export async function importLibraryBundle(bundle) {
  if (!bundle || bundle.format !== 'graphtool-library' || !Array.isArray(bundle.graphs)) return null;
  let graphs = 0;
  // Skip graphs whose content is already in the library (restoring twice adds nothing).
  const have = new Set(loadIndex().graphs.map(g => g.sig).filter(Boolean));
  for (const g of bundle.graphs) {
    if (!g.project) continue;
    const sig = contentSig(compactForDisk(g.project));
    if (have.has(sig)) continue;
    if (await saveGraph(newGraphId(), g.project, g.meta?.thumbnail ?? null)) { graphs++; have.add(sig); }
  }
  const profiles = mergeStyleProfiles(bundle.styleProfiles);
  return { graphs, profiles };
}
