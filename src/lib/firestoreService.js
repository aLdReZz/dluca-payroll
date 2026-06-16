import { firestoreDb } from './firebase';
import { doc, getDoc, setDoc, writeBatch, onSnapshot } from 'firebase/firestore';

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
    metaRef,
    (snap) => onChange(snap.exists() ? snap.data() : null),
    (err) => { if (onError) onError(err); }
  );
}

// ─── Read ─────────────────────────────────────────────────────
export async function getFromFirestore(key) {
  try {
    if (CHUNKED_KEYS.has(key)) {
      const metaSnap = await getDoc(doc(firestoreDb, COLLECTION, `${key}__meta`));
      if (!metaSnap.exists()) return null;
      const { chunkCount } = metaSnap.data();
      if (!chunkCount) return [];
      const snaps = await Promise.all(
        Array.from({ length: chunkCount }, (_, i) =>
          getDoc(doc(firestoreDb, COLLECTION, `${key}__chunk_${i}`))
        )
      );
      const items = [];
      for (const s of snaps) if (s.exists()) items.push(...(s.data().items || []));
      return items;
    }
    const snap = await getDoc(doc(firestoreDb, COLLECTION, key));
    if (!snap.exists()) return null;
    const data = snap.data();
    return data.items !== undefined ? data.items : data.data;
  } catch (err) {
    console.error(`[Firestore] read failed for "${key}":`, err);
    throw err;
  }
}

// ─── Write ────────────────────────────────────────────────────
// Fast path: no blocking pre-reads. Write all chunks + meta directly.
// Stale chunks (from a previous larger dataset) are harmless — the meta
// chunkCount is the source of truth on read, so extra chunks are never read.
export async function saveToFirestore(key, value) {
  try {
    if (CHUNKED_KEYS.has(key) && Array.isArray(value)) {
      const chunks = chunkArray(value, CHUNK_SIZE);
      const metaRef = doc(firestoreDb, COLLECTION, `${key}__meta`);

      // Build batch groups. Firestore writeBatch max = 500 ops.
      // We group up to 490 chunk-writes per batch.
      const BATCH_LIMIT = 490;
      const batchPromises = [];
      let batch = writeBatch(firestoreDb);
      let ops = 0;

      for (let i = 0; i < chunks.length; i++) {
        batch.set(doc(firestoreDb, COLLECTION, `${key}__chunk_${i}`), { items: chunks[i] });
        ops++;
        if (ops >= BATCH_LIMIT) {
          batchPromises.push(batch.commit());
          batch = writeBatch(firestoreDb);
          ops = 0;
        }
      }
      if (ops > 0) batchPromises.push(batch.commit());

      // Write ALL chunks first; only then update meta. Meta (chunkCount/total) is
      // the source of truth on read, so writing it last means a partial chunk
      // failure never points meta at half-written data — the previous consistent
      // dataset stays readable and the new chunks are recoverable.
      await Promise.all(batchPromises);
      await setDoc(metaRef, { chunkCount: chunks.length, total: value.length, updatedAt: Date.now() });

      console.log(`[Firestore] Saved "${key}": ${value.length} items in ${chunks.length} chunks`);
      return;
    }

    // Small data — single document
    const payload = Array.isArray(value) ? { items: value } : { data: value };
    await setDoc(doc(firestoreDb, COLLECTION, key), payload);
  } catch (err) {
    console.warn(`[Firestore] write failed for "${key}":`, err);
    throw err;
  }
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
    const metaSnap = await getDoc(doc(firestoreDb, COLLECTION, `${key}__meta`));
    const declaredTotal = metaSnap.exists() ? (metaSnap.data().total || 0) : 0;

    // Scan chunks — allow gaps (up to 5 consecutive misses) in case
    // some chunks were deleted while others survived
    const MAX_SCAN = 100;
    const MAX_CONSECUTIVE_MISSES = 5;
    const orphanedItems = [];
    let orphanCount = 0;
    let consecutiveMisses = 0;
    for (let i = 0; i < MAX_SCAN; i++) {
      const snap = await getDoc(doc(firestoreDb, COLLECTION, `${key}__chunk_${i}`));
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

    console.log(
      `[Firestore] Found ${orphanedItems.length} orphaned items in ${orphanCount} chunks for "${key}" ` +
      `(meta declared ${declaredTotal}) — returning for caller-side merge…`
    );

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
        const snap = await getDoc(doc(firestoreDb, COLLECTION, `attendance_${id}`));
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
    console.log(
      `[Firestore] Recovered ${allRecords.length} records from per-employee copies: ${foundIds.map(id => `attendance_${id}`).join(', ')}`
    );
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
export async function appendToFirestore(key, _ignoredExistingCount, newItems) {
  if (!CHUNKED_KEYS.has(key) || !Array.isArray(newItems) || !newItems.length) return;

  try {
    // ── Read the REAL existing count from Firestore meta ──
    const metaSnap = await getDoc(doc(firestoreDb, COLLECTION, `${key}__meta`));
    const realExistingCount = metaSnap.exists() ? (metaSnap.data().total || 0) : 0;

    const firstAffectedChunk = Math.floor(realExistingCount / CHUNK_SIZE);
    const offsetInChunk      = realExistingCount % CHUNK_SIZE;

    // Read the partial last chunk (if Firestore has one) so we can append into it
    let partialChunkItems = [];
    if (offsetInChunk > 0) {
      const snap = await getDoc(doc(firestoreDb, COLLECTION, `${key}__chunk_${firstAffectedChunk}`));
      if (snap.exists()) {
        partialChunkItems = snap.data().items || [];
        // Defensive: trim to offsetInChunk in case the chunk had stale extra items
        if (partialChunkItems.length > offsetInChunk) {
          partialChunkItems = partialChunkItems.slice(0, offsetInChunk);
        }
      }
    }

    const dataToWrite = [...partialChunkItems, ...newItems];
    const newChunks   = chunkArray(dataToWrite, CHUNK_SIZE);

    const totalItems  = realExistingCount + newItems.length;
    const totalChunks = firstAffectedChunk + newChunks.length;

    const BATCH_LIMIT  = 490;
    const batchPromises = [];
    let batch = writeBatch(firestoreDb);
    let ops   = 0;

    for (let i = 0; i < newChunks.length; i++) {
      const chunkIndex = firstAffectedChunk + i;
      batch.set(doc(firestoreDb, COLLECTION, `${key}__chunk_${chunkIndex}`), { items: newChunks[i] });
      ops++;
      if (ops >= BATCH_LIMIT) {
        batchPromises.push(batch.commit());
        batch = writeBatch(firestoreDb);
        ops = 0;
      }
    }
    if (ops > 0) batchPromises.push(batch.commit());

    // Commit all chunk writes first, then bump meta last — a partial chunk
    // failure leaves meta (the read source of truth) pointing at the prior
    // consistent total rather than at half-written new chunks.
    await Promise.all(batchPromises);
    await setDoc(doc(firestoreDb, COLLECTION, `${key}__meta`), {
      chunkCount: totalChunks,
      total:      totalItems,
      updatedAt:  Date.now(),
    });

    console.log(`[Firestore] Appended ${newItems.length} items to "${key}" — Firestore total now ${totalItems} in ${totalChunks} chunks`);
    return totalItems;
  } catch (err) {
    console.warn(`[Firestore] append failed for "${key}", falling back to full write:`, err);
    throw err;
  }
}
