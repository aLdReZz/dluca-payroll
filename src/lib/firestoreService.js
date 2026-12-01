import { firestoreDb, functions } from './firebase';
import { readSalesSnapshot, watchSalesSnapshots } from './salesSync.js';
import { httpsCallable } from 'firebase/functions';
import { readWriteLock } from './recordStore';
import { attendanceInWindow, attendanceRecordWindow } from './historyWindows';
import { assertWritesReady, captureWriteSession } from './writeSafety';
import { doc, getDocFromServer, setDoc, onSnapshot, runTransaction, serverTimestamp } from 'firebase/firestore';

const COLLECTION   = 'app_data';
const CHUNK_SIZE   = 900;  // ~900 items per chunk ≈ 700-800KB — well within Firestore's 1MB doc limit
const CHUNKED_KEYS = new Set(['transactions', 'lineItems', 'staffRecords']);

function chunkArray(arr, size) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) chunks.push(arr.slice(i, i + size));
  return chunks;
}

// ─── Live subscription ─────────────────────────────────────────
// Watch a chunked collection's meta doc, which bumps `updatedAt` on every
// write. Fires `onChange(metaData)` on each change so the caller can refetch
// via getFromFirestore. Returns an unsubscribe function.
export function subscribeToChunkedMeta(key, onChange, onError) {
  const metaRef = doc(firestoreDb, COLLECTION, `${key}__meta`);
  return onSnapshot(
    metaRef, { includeMetadataChanges: true },
    (snap) => { if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) onChange(snap.exists() ? snap.data() : null); },
    (err) => { if (onError) onError(err); }
  );
}

// Watch a single (non-chunked) app_data document. Fires `onChange(items)` only
// for server-confirmed snapshots — this client's own optimistic local writes
// (hasPendingWrites) are skipped. Returns an unsubscribe function.
export function subscribeToDoc(key, onChange, onError) {
  return onSnapshot(
    doc(firestoreDb, COLLECTION, key), { includeMetadataChanges: true },
    (snap) => {
      if (snap.metadata.fromCache || snap.metadata.hasPendingWrites || !snap.exists()) return;
      const data = snap.data();
      onChange(data.items !== undefined ? data.items : data.data !== undefined ? data.data : data);
    },
    (err) => { if (onError) onError(err); }
  );
}

// ─── Read ─────────────────────────────────────────────────────
const windowsOverlap = (left, right) => (!right.end || left.start <= right.end) && (!right.start || left.end >= right.start);

export async function getFromFirestore(key, options = {}) {
  try {
    if (CHUNKED_KEYS.has(key)) {
      const metaSnap = await getDocFromServer(doc(firestoreDb, COLLECTION, `${key}__meta`));
      if (!metaSnap.exists()) return null;
      const { chunkCount, generation } = metaSnap.data();
      if (!Number.isInteger(chunkCount) || chunkCount < 0) throw new Error('Invalid shared data manifest.');
      if (!chunkCount) { if (metaSnap.data().total !== 0) throw new Error('Invalid empty data manifest.'); return []; }
      const window = key === 'staffRecords' && options.window ? options.window : null;
      const chunkWindows = Array.isArray(metaSnap.data().chunkWindows) && metaSnap.data().chunkWindows.length === chunkCount
        ? metaSnap.data().chunkWindows : null;
      const items = [];
      let verifiedTotal = 0;
      // Attendance manifests written by current clients include a window and
      // count for each immutable chunk. Those manifests let a selected pay
      // period skip unrelated chunks. Legacy manifests are still read safely,
      // one chunk at a time, and filtered before records enter React state.
      for (let i = 0; i < chunkCount; i++) {
        const indexed = chunkWindows?.[i];
        if (window && indexed && Number.isInteger(indexed.count) && indexed.count >= 0 && !windowsOverlap(indexed, window)) {
          verifiedTotal += indexed.count;
          continue;
        }
        const snap = await getDocFromServer(doc(firestoreDb, COLLECTION, chunkId(key, i, generation)));
        if (!snap.exists()) throw new Error('A shared data chunk is missing; reload or review a backup.');
        const chunkItems = snap.data().items || [];
        if (indexed && indexed.count !== chunkItems.length) throw new Error('Shared records are incomplete. Reload before saving.');
        verifiedTotal += chunkItems.length;
        if (window) items.push(...chunkItems.filter(row => attendanceInWindow(row, window)));
        else items.push(...chunkItems);
      }
      if (metaSnap.data().total !== verifiedTotal) throw new Error('Shared records are incomplete. Reload before saving.');
      return items;
    }
    const snap = await getDocFromServer(doc(firestoreDb, COLLECTION, key));
    if (!snap.exists()) return null;
    const data = snap.data();
    return key.endsWith('__meta') ? data : data.items !== undefined ? data.items : data.data;
  } catch (err) {
    console.error(`[Firestore] read failed for "${key}":`, err);
    throw err;
  }
}

// Read both sales manifests before and after their exact chunk generations.
// A failed/incomplete read never becomes an empty replacement on screen.
export function readVerifiedSalesSnapshot(options) {
  return readSalesSnapshot(async id => {
    const snap = await getDocFromServer(doc(firestoreDb, COLLECTION, id));
    return snap.exists() ? snap.data() : null;
  }, options);
}

export function subscribeVerifiedSales({ onData, onError, onLoading }) {
  return watchSalesSnapshots({ subscribeMeta: subscribeToChunkedMeta,
    readSnapshot: readVerifiedSalesSnapshot, onData, onError, onLoading });
}

// ─── Write ────────────────────────────────────────────────────
// Shared attendance uses immutable chunk generations and a transaction.
// The previous complete generation remains available if a new save fails.
const chunkId = (key, i, generation) => generation ? `${key}__g_${generation}__chunk_${i}` : `${key}__chunk_${i}`;

export async function updateSharedData(key, mutate) {
  const lease = captureWriteSession();
  if (!['employees', 'staffRecords'].includes(key)) throw new Error('Unsupported shared-data transaction.');
  const generation = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return runTransaction(firestoreDb, async tx => {
    assertWritesReady(lease);
    await readWriteLock(tx);
    const ref = doc(firestoreDb, COLLECTION, key === 'staffRecords' ? `${key}__meta` : key);
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('Shared records are missing. Saving is blocked; no defaults will replace them.');
    let current;
    let roster = [];
    if (key === 'staffRecords') {
      const rosterSnap = await tx.get(doc(firestoreDb, COLLECTION, 'employees'));
      if (!rosterSnap.exists() || !Array.isArray(rosterSnap.data().items)) throw new Error('Employee records must be verified before saving attendance.');
      roster = rosterSnap.data().items;
      const meta = snap.data();
      if (!Number.isInteger(meta.chunkCount) || meta.chunkCount < 0 || !Number.isInteger(meta.total) || meta.total < 0) throw new Error('Invalid attendance manifest. Saving is blocked.');
      const snapshots = await Promise.all(Array.from({ length: meta.chunkCount || 0 }, (_, i) => tx.get(doc(firestoreDb, COLLECTION, chunkId(key, i, meta.generation)))));
      current = snapshots.flatMap(part => {
        if (!part.exists()) throw new Error('Attendance data is incomplete. Saving is blocked.');
        return part.data().items || [];
      });
      if (current.length !== meta.total) throw new Error('Attendance records are incomplete. Saving is blocked.');
    } else current = snap.data().items;
    if (!Array.isArray(current)) throw new Error('Shared records have an invalid format. Saving is blocked.');
    const next = mutate(current);
    if (!Array.isArray(next)) throw new Error('Invalid shared-data update.');
    assertWritesReady(lease);
    if (key === 'staffRecords') {
      const chunks = chunkArray(next, CHUNK_SIZE);
      const chunkWindows = chunks.map(items => {
        const windows = items.map(attendanceRecordWindow).filter(Boolean);
        return { count: items.length,
          start: windows.length ? windows.reduce((value, item) => item.start < value ? item.start : value, windows[0].start) : '',
          end: windows.length ? windows.reduce((value, item) => item.end > value ? item.end : value, windows[0].end) : '' };
      });
      if (chunks.length + roster.length > 440) throw new Error('Attendance dataset is too large for a safe atomic save.');
      chunks.forEach((items, i) => tx.set(doc(firestoreDb, COLLECTION, chunkId(key, i, generation)), { items }));
      for (const employee of roster) {
        const name = employee.attendanceKey || employee.nickname || employee.firstName || employee.name || '';
        tx.set(doc(firestoreDb, COLLECTION, `attendance_${employee.id}`), { items: next.filter(record => record.staff === name || (record._isSchedule && String(record.empId) === String(employee.id))) });
      }
      tx.set(ref, { _writeAt: serverTimestamp(), _writeVersion: (snap.data()._writeVersion || 0) + 1, generation, chunkCount: chunks.length, chunkWindows, total: next.length, updatedAt: Date.now() });
    } else tx.set(ref, { items: next, _writeAt: serverTimestamp(), _writeVersion: (snap.data()._writeVersion || 0) + 1 });
    return next;
  });
}

export async function saveToFirestore(key, value) {
  assertWritesReady();
  if (key === 'staffRecords') return updateSharedData(key, () => value);
  throw new Error('Whole-dataset writes are disabled. Use the verified import or restore workflow.');
}

// ─── Orphaned chunk recovery (READ-ONLY) ───────────────────────
// When saveToFirestore writes a smaller dataset (or empty array), old chunks
// are NOT deleted — the meta chunkCount is simply reduced. This function scans
// for chunks beyond (or instead of) the current meta and returns the data.
//
// IMPORTANT: this does NOT write back. It used to call saveToFirestore() here,
// but that wrote the *scanned* snapshot — which excludes any edit the user just
// made in the current session — straight to Firestore, racing (and sometimes
// clobbering) the live save. Persistence is now owned solely by the caller,
// which merges the returned items onto the CURRENT in-memory state and saves
// through the serialized write queue.
// Returns { items, orphanCount } or null if nothing to recover.
export async function recoverOrphanedChunks(key) {
  if (!CHUNKED_KEYS.has(key)) return null;
  try {
    const metaSnap = await getDocFromServer(doc(firestoreDb, COLLECTION, `${key}__meta`));
    const declaredTotal = metaSnap.exists() ? (metaSnap.data().total || 0) : 0;

    // Scan chunks — allow gaps (up to 5 consecutive misses) in case
    // some chunks were deleted while others survived
    const MAX_SCAN = 100;
    const MAX_CONSECUTIVE_MISSES = 5;
    const orphanedItems = [];
    let orphanCount = 0;
    let consecutiveMisses = 0;
    for (let i = 0; i < MAX_SCAN; i++) {
      const snap = await getDocFromServer(doc(firestoreDb, COLLECTION, `${key}__chunk_${i}`));
      if (!snap.exists()) {
        consecutiveMisses++;
        if (consecutiveMisses >= MAX_CONSECUTIVE_MISSES) break;
        continue;
      }
      consecutiveMisses = 0;
      const items = snap.data().items || [];
      if (items.length > 0) {
        orphanedItems.push(...items);
        orphanCount++;
      }
    }

    if (orphanedItems.length === 0) return null;
    // If the declared total matches what we found, data is already consistent
    if (orphanedItems.length === declaredTotal) return null;

    // Read-only: hand the recovered items back to the caller. The caller merges
    // them onto current state and persists via the serialized write path — we
    // must NOT write the stale scanned snapshot here (it would clobber edits).
    return { items: orphanedItems, orphanCount };
  } catch (err) {
    console.error(`[Firestore] Orphan recovery failed for "${key}":`, err);
    return null;
  }
}

// ─── Per-employee attendance recovery ──────────────────────────
// Each staff member's attendance is mirrored to attendance_{employeeId}.
// If the main staffRecords was wiped but a staff member hasn't logged in
// since, their per-employee copy may still hold the original data.
export async function recoverFromAttendanceCopies(employeeIds) {
  try {
    const allRecords = [];
    const foundIds = [];
    for (const id of employeeIds) {
      try {
        const snap = await getDocFromServer(doc(firestoreDb, COLLECTION, `attendance_${id}`));
        if (!snap.exists()) continue;
        const data = snap.data();
        const items = data?.items || [];
        if (items.length > 0) {
          allRecords.push(...items);
          foundIds.push(id);
        }
      } catch {
        // Skip IDs that don't have a document — expected for non-staff
      }
    }
    if (allRecords.length === 0) return null;
    return allRecords;
  } catch (err) {
    console.error('[Firestore] Per-employee recovery failed:', err);
    return null;
  }
}

// ─── Append-only write (for incremental imports) ──────────────
// CRITICAL: Reads Firestore's actual meta to find the true tail of the data.
// Never trusts the caller's existingCount — that's the client's view, which
// may differ from Firestore (other devices may have uploaded too).
//
// Algorithm:
//   1. Read meta to get the real total count in Firestore
//   2. Find the last partial chunk (if any), read it to merge with new items
//   3. Append new chunks starting AFTER the existing data
//   4. Update meta with the new total
// No split append API: a sale and its details are one import operation.
export async function importSalesAtomically(transactions, lineItems) {
  const lease = captureWriteSession();
  const importId = crypto.randomUUID();
  const { chunkBackupItems } = await import('./backupSchema');
  const parts = [...chunkBackupItems(transactions).map(items => ({ section: 'transactions', items })),
    ...chunkBackupItems(lineItems).map(items => ({ section: 'lineItems', items }))];
  for (let i = 0; i < parts.length; i++) {
    assertWritesReady(lease);
    await setDoc(doc(firestoreDb, 'import_staging', `${importId}__${i}`), { ...parts[i], uid: lease.uid });
  }
  assertWritesReady(lease);
  const response = await httpsCallable(functions, 'safeDataOperation', { timeout: 540000 })({ action: 'importSales', importId, chunks: parts.length });
  assertWritesReady(lease);
  return response.data;
}
