// ─── IndexedDB cache for large Firestore datasets ────────────
// Survives page refreshes unlike localStorage (no 5MB quota hit).
// Used as a "stale-while-revalidate" layer: serve cache instantly,
// then update from Firestore in the background.

const DB_NAME    = 'dluca_cache';
const DB_VERSION = 1;
const STORE      = 'kv';

let _db = null;

function openDB() {
  if (_db) return Promise.resolve(_db);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      e.target.result.createObjectStore(STORE);
    };
    req.onsuccess  = (e) => { _db = e.target.result; resolve(_db); };
    req.onerror    = (e) => reject(e.target.error);
  });
}

export async function cacheGet(key) {
  try {
    const db  = await openDB();
    return new Promise((resolve, reject) => {
      const tx  = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror   = () => reject(req.error);
    });
  } catch { return null; }
}

export async function cacheSet(key, value) {
  try {
    const db  = await openDB();
    return new Promise((resolve, reject) => {
      const tx  = db.transaction(STORE, 'readwrite');
      const req = tx.objectStore(STORE).put(value, key);
      req.onsuccess = () => resolve();
      req.onerror   = () => reject(req.error);
    });
  } catch { /* non-critical */ }
}

export async function cacheDel(key) {
  try {
    const db  = await openDB();
    return new Promise((resolve) => {
      const tx  = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = resolve;
    });
  } catch { /* non-critical */ }
}
