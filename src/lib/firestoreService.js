import { firestoreDb } from './firebase';
import { doc, getDoc, setDoc, writeBatch } from 'firebase/firestore';

const COLLECTION   = 'app_data';
const CHUNK_SIZE   = 900;  // ~900 items per chunk ≈ 700-800KB — well within Firestore's 1MB doc limit
const CHUNKED_KEYS = new Set(['transactions', 'lineItems', 'staffRecords']);

function chunkArray(arr, size) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) chunks.push(arr.slice(i, i + size));
  return chunks;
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
    console.warn(`[Firestore] read failed for "${key}":`, err);
    return null;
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
      // We group up to 490 chunk-writes per batch, then commit all batches in parallel.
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

      // Write meta in the final batch
      batch.set(metaRef, { chunkCount: chunks.length, total: value.length, updatedAt: Date.now() });
      batchPromises.push(batch.commit());

      // Commit all batches in parallel instead of sequentially
      await Promise.all(batchPromises);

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

    batch.set(doc(firestoreDb, COLLECTION, `${key}__meta`), {
      chunkCount: totalChunks,
      total:      totalItems,
      updatedAt:  Date.now(),
    });
    batchPromises.push(batch.commit());

    await Promise.all(batchPromises);

    console.log(`[Firestore] Appended ${newItems.length} items to "${key}" — Firestore total now ${totalItems} in ${totalChunks} chunks`);
    return totalItems;
  } catch (err) {
    console.warn(`[Firestore] append failed for "${key}", falling back to full write:`, err);
    throw err;
  }
}
