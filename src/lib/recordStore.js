import { firestoreDb } from './firebase';
import { collection, doc, setDoc, deleteDoc, writeBatch, onSnapshot, getDoc, getDocs } from 'firebase/firestore';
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

// Write a document at an explicit id (for map-shaped collections whose key is
// not stored as a record.id field — e.g. otApprovals keyed by approval key).
export async function putById(name, docId, data) {
  await setDoc(doc(firestoreDb, name, String(docId)), data);
}

// Seed a collection with defaults ONLY if it is currently empty (used for
// chart-of-accounts on a brand-new account).
export async function ensureSeeded(name, defaults) {
  const snap = await getDocs(collection(firestoreDb, name));
  if (snap.empty && Array.isArray(defaults) && defaults.length) {
    await putMany(name, defaults);
  }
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
// app_data/migration_status short-circuits future runs. Never touches the legacy
// data — it only copies it forward. Safe to call on every owner login.
// NOTE: must NOT match Firestore's reserved __.*__ doc-id pattern (that's why
// this isn't literally "__migrations__" — that name is rejected outright).
const MIGRATION_MARKER = 'migration_status';

// Turn an arbitrary map key into a safe Firestore document id. Doc ids can't
// contain '/', be '.'/'..', or match __.*__ — encodeURIComponent handles '/'
// and we additionally escape '.' so a key like a date never trips the rules.
export function keyToDocId(key) {
  return encodeURIComponent(String(key)).replace(/\./g, '%2E');
}

async function markMigrated(key) {
  await setDoc(doc(firestoreDb, 'app_data', MIGRATION_MARKER), { [key]: true }, { merge: true });
}
async function isMigrated(key) {
  try {
    const snap = await getDoc(doc(firestoreDb, 'app_data', MIGRATION_MARKER));
    return snap.exists() ? !!snap.data()[key] : false;
  } catch { return false; }
}

// Migrate a legacy OBJECT map (app_data/{key}.data = { mapKey: value }) into a
// per-record collection. toDoc(mapKey, value) returns the document body.
export async function migrateMapCollection(key, toDoc) {
  if (await isMigrated(key)) return;
  const legacy = await getFromFirestore(key);
  if (legacy && typeof legacy === 'object' && !Array.isArray(legacy)) {
    const entries = Object.entries(legacy);
    const batchOps = entries.map(([k, v]) => ({ op: 'set', col: key, record: { __docId: keyToDocId(k), ...toDoc(k, v) } }));
    await commitOpsWithExplicitId(batchOps);
  }
  await markMigrated(key);
}

// Migrate a legacy ARRAY of string keys (app_data/{key}.items = [k1, k2]) into a
// per-record collection where each doc is { key }.
export async function migrateArrayKeys(key) {
  if (await isMigrated(key)) return;
  const legacy = await getFromFirestore(key);
  if (Array.isArray(legacy) && legacy.length) {
    const ops = legacy.map((k) => ({ op: 'set', col: key, record: { __docId: keyToDocId(k), key: k } }));
    await commitOpsWithExplicitId(ops);
  }
  await markMigrated(key);
}

// Like commitOps but each set carries an explicit __docId (stripped from body).
async function commitOpsWithExplicitId(ops) {
  let batch = writeBatch(firestoreDb);
  let n = 0;
  const commits = [];
  for (const o of ops) {
    const { __docId, ...body } = o.record;
    batch.set(doc(firestoreDb, o.col, String(__docId)), body);
    n++;
    if (n >= 450) { commits.push(batch.commit()); batch = writeBatch(firestoreDb); n = 0; }
  }
  if (n > 0) commits.push(batch.commit());
  await Promise.all(commits);
}

export async function migrateArrayCollection(key) {
  if (await isMigrated(key)) return;
  // Copy the legacy array (app_data/{key}.items) into the new collection.
  const legacy = await getFromFirestore(key);
  if (Array.isArray(legacy) && legacy.length > 0) {
    const withIds = legacy.map((r) => (r && r.id != null ? r : { ...r, id: uid() }));
    await putMany(key, withIds);
  }
  // Mark done only after a successful copy (or confirmed-empty legacy).
  await markMigrated(key);
}
