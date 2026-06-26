import { firestoreDb } from './firebase';
import { collection, doc, setDoc, deleteDoc, writeBatch, onSnapshot, getDoc } from 'firebase/firestore';
import { getFromFirestore } from './firestoreService';
import { uid } from './utils';

// ════════════════════════════════════════════════════════════════════════
// Per-record store: each record is its OWN Firestore document in a real
// top-level collection (e.g. `expenses/{id}`), instead of one giant array
// document. This is what makes concurrent edits safe — two people editing
// two different records touch two different documents and can never overwrite
// each other. It also gives live multi-user sync for free via onSnapshot.
//
// SAFETY: this module only ever writes to the NEW collections. It never
// modifies or deletes the legacy `app_data/*` documents — those stay intact
// as a rollback safety net.
// ════════════════════════════════════════════════════════════════════════

// Live subscription to a whole collection. Fires onChange(array) on every
// change (including this client's own writes, optimistically via Firestore's
// local cache). Returns an unsubscribe function.
//   opts.sort — optional comparator to order the array (Firestore returns docs
//   in document-id order, so pass a sort to preserve e.g. newest-first).
export function subscribeCollection(name, onChange, opts = {}) {
  const { sort, onError } = opts;
  return onSnapshot(
    collection(firestoreDb, name),
    (snap) => {
      const items = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
      if (sort) items.sort(sort);
      onChange(items);
    },
    (err) => { if (onError) onError(err); }
  );
}

// Write a single record (create or full-overwrite of that one document).
export async function putRecord(name, record) {
  if (!record || record.id == null) throw new Error(`putRecord(${name}): record needs an id`);
  await setDoc(doc(firestoreDb, name, String(record.id)), record);
}

// Delete a single record document.
export async function deleteRecord(name, id) {
  await deleteDoc(doc(firestoreDb, name, String(id)));
}

// Write many records in batches (≤450 ops/batch, Firestore limit is 500).
export async function putMany(name, records) {
  let batch = writeBatch(firestoreDb);
  let ops = 0;
  const commits = [];
  for (const r of records) {
    if (!r || r.id == null) continue;
    batch.set(doc(firestoreDb, name, String(r.id)), r);
    ops++;
    if (ops >= 450) { commits.push(batch.commit()); batch = writeBatch(firestoreDb); ops = 0; }
  }
  if (ops > 0) commits.push(batch.commit());
  await Promise.all(commits);
}

// Delete many records by id in batches.
export async function deleteMany(name, ids) {
  let batch = writeBatch(firestoreDb);
  let ops = 0;
  const commits = [];
  for (const id of ids) {
    batch.delete(doc(firestoreDb, name, String(id)));
    ops++;
    if (ops >= 450) { commits.push(batch.commit()); batch = writeBatch(firestoreDb); ops = 0; }
  }
  if (ops > 0) commits.push(batch.commit());
  await Promise.all(commits);
}

// Commit a mix of set/delete operations. Operations that fit in one batch
// (≤450) are applied atomically — all-or-nothing — which is how we keep a
// stock log and its item's count change from ever drifting apart.
//   ops: [{ op: 'set', col, record } | { op: 'delete', col, id }]
export async function commitOps(ops) {
  let batch = writeBatch(firestoreDb);
  let n = 0;
  const commits = [];
  for (const o of ops) {
    if (o.op === 'set') {
      if (!o.record || o.record.id == null) continue;
      batch.set(doc(firestoreDb, o.col, String(o.record.id)), o.record);
    } else if (o.op === 'delete') {
      batch.delete(doc(firestoreDb, o.col, String(o.id)));
    }
    n++;
    if (n >= 450) { commits.push(batch.commit()); batch = writeBatch(firestoreDb); n = 0; }
  }
  if (n > 0) commits.push(batch.commit());
  await Promise.all(commits);
}

// ─── One-time migration: legacy array doc → per-record collection ────────
// Idempotent and marker-gated: once a collection is migrated, a marker in
// app_data/__migrations__ short-circuits future runs. Never touches the legacy
// data — it only copies it forward. Safe to call on every owner login.
const MIGRATION_MARKER = '__migrations__';

export async function migrateArrayCollection(key) {
  const markerRef = doc(firestoreDb, 'app_data', MIGRATION_MARKER);
  let alreadyDone = false;
  try {
    const markerSnap = await getDoc(markerRef);
    alreadyDone = markerSnap.exists() ? !!markerSnap.data()[key] : false;
  } catch {
    // If we can't read the marker, fall through and attempt (idempotent).
  }
  if (alreadyDone) return;

  // Copy the legacy array (app_data/{key}.items) into the new collection.
  const legacy = await getFromFirestore(key);
  if (Array.isArray(legacy) && legacy.length > 0) {
    const withIds = legacy.map((r) => (r && r.id != null ? r : { ...r, id: uid() }));
    await putMany(key, withIds);
  }
  // Mark done only after a successful copy (or confirmed-empty legacy).
  await setDoc(markerRef, { [key]: true }, { merge: true });
}
