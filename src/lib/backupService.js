import { getFromFirestore, saveToFirestore } from './firestoreService';
import { firestoreDb } from './firebase';
import { doc, setDoc, getDoc, getDocs, deleteDoc, collection, query, orderBy, writeBatch } from 'firebase/firestore';

const BACKUP_KEYS = [
  'employees',
  'staffRecords',
  'transactions',
  'lineItems',
  'expenses',
  'incomeEntries',
  'otApprovals',
  'lateForgivenKeys',
  'pricelist',
  'stockItems',
  'stockLogs',
  'recipes',
  'holidays',
  'ledgerEntries',
  'chartOfAccounts',
];

// Wrap any promise with a timeout so it rejects instead of hanging forever
function withTimeout(promise, ms, label = 'operation') {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${ms / 1000}s`)), ms)
    ),
  ]);
}

// ─── Export: download all Firestore data as JSON ────────────────
export async function exportBackup() {
  const results = await Promise.allSettled(
    BACKUP_KEYS.map(key =>
      withTimeout(getFromFirestore(key), 20000, `read "${key}"`)
    )
  );

  const data = {};
  const errors = [];
  BACKUP_KEYS.forEach((key, i) => {
    const r = results[i];
    if (r.status === 'fulfilled') {
      data[key] = r.value;
    } else {
      errors.push(key);
      data[key] = null;
    }
  });

  const backup = {
    version: 1,
    appName: "D'Luca Bistro & Cafe",
    exportedAt: new Date().toISOString(),
    data,
  };

  const json = JSON.stringify(backup, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const date = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `dluca-backup-${date}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  return { success: true, errors };
}

// ─── Import: restore data from a JSON backup file ───────────────
export async function importBackup(file, onProgress) {
  const text = await file.text();
  let backup;
  try {
    backup = JSON.parse(text);
  } catch {
    throw new Error('Invalid file — not a valid JSON backup.');
  }

  if (!backup.data || typeof backup.data !== 'object') {
    throw new Error('Invalid backup file — missing data section.');
  }

  const keysToRestore = BACKUP_KEYS.filter(k => backup.data[k] != null);
  if (keysToRestore.length === 0) {
    throw new Error('Backup file contains no data to restore.');
  }

  let restored = 0;
  const total = keysToRestore.length;
  const errors = [];

  for (const key of keysToRestore) {
    try {
      await saveToFirestore(key, backup.data[key]);
      restored++;
      if (onProgress) onProgress(restored, total, key);
    } catch (e) {
      errors.push(key);
      if (onProgress) onProgress(restored, total, key, e.message);
    }
  }

  return { success: errors.length === 0, restored, total, errors };
}

// ─── Cloud Backup: save to Firestore ─────────────────────────────
const CLOUD_COLLECTION = 'backups';
const CHUNK_SIZE = 450; // items per chunk (under Firestore's 500 batch limit)

export async function saveBackupToCloud() {
  // Guard: wrap entire operation so the button can never get stuck forever
  return withTimeout(_saveBackupToCloudInner(), 90000, 'cloud backup');
}

async function _saveBackupToCloudInner() {
  // ── Step 1: Read all collections (each with its own timeout) ──
  const results = await Promise.allSettled(
    BACKUP_KEYS.map(key =>
      withTimeout(getFromFirestore(key), 20000, `read "${key}"`)
    )
  );

  const data = {};
  const errors = [];
  BACKUP_KEYS.forEach((key, i) => {
    const r = results[i];
    if (r.status === 'fulfilled') {
      data[key] = r.value;
    } else {
      console.warn(`[Backup] read failed for "${key}":`, r.reason?.message);
      errors.push(key);
      data[key] = null;
    }
  });

  const backupId = new Date().toISOString().replace(/[:.]/g, '-');
  const json = JSON.stringify(data);
  const sizeKB = Math.round(json.length / 1024);

  // ── Step 2: Write to Firestore (with timeout) ──
  if (json.length < 700000) {
    // Small enough for a single document
    await withTimeout(
      setDoc(doc(firestoreDb, CLOUD_COLLECTION, backupId), {
        version: 1,
        createdAt: new Date().toISOString(),
        sizeKB,
        data,
      }),
      30000,
      'write backup document'
    );
  } else {
    // Large backup: chunk the data (3 keys per chunk)
    const allKeys = Object.keys(data);
    const chunks = [];
    for (let i = 0; i < allKeys.length; i += 3) {
      const chunkData = {};
      for (let j = i; j < Math.min(i + 3, allKeys.length); j++) {
        chunkData[allKeys[j]] = data[allKeys[j]];
      }
      chunks.push(chunkData);
    }

    // Write chunks in batches
    let batch = writeBatch(firestoreDb);
    let ops = 0;
    for (let i = 0; i < chunks.length; i++) {
      batch.set(doc(firestoreDb, CLOUD_COLLECTION, `${backupId}__chunk_${i}`), { data: chunks[i] });
      ops++;
      if (ops >= 450) {
        await withTimeout(batch.commit(), 30000, 'write chunk batch');
        batch = writeBatch(firestoreDb);
        ops = 0;
      }
    }
    if (ops > 0) await withTimeout(batch.commit(), 30000, 'write final chunk batch');

    // Write metadata
    await withTimeout(
      setDoc(doc(firestoreDb, CLOUD_COLLECTION, backupId), {
        version: 1,
        createdAt: new Date().toISOString(),
        sizeKB,
        chunkCount: chunks.length,
        isChunked: true,
      }),
      15000,
      'write backup metadata'
    );
  }

  return { success: true, backupId, sizeKB, errors };
}

// ─── List cloud backups ──────────────────────────────────────────
export async function listCloudBackups() {
  const q = query(collection(firestoreDb, CLOUD_COLLECTION), orderBy('createdAt', 'desc'));
  const snap = await withTimeout(getDocs(q), 15000, 'list cloud backups');
  const backups = [];
  snap.forEach(docSnap => {
    const data = docSnap.data();
    // Skip chunk documents
    if (docSnap.id.includes('__chunk_')) return;
    backups.push({
      id: docSnap.id,
      createdAt: data.createdAt,
      sizeKB: data.sizeKB,
      isChunked: data.isChunked || false,
      chunkCount: data.chunkCount || 0,
    });
  });
  return backups;
}

// ─── Load a cloud backup ─────────────────────────────────────────
export async function loadCloudBackup(backupId) {
  const metaSnap = await withTimeout(
    getDoc(doc(firestoreDb, CLOUD_COLLECTION, backupId)),
    15000, 'load backup metadata'
  );
  if (!metaSnap.exists()) throw new Error('Backup not found.');

  const meta = metaSnap.data();
  if (meta.isChunked) {
    // Read all chunks (each with its own timeout)
    const data = {};
    const chunkSnaps = await Promise.all(
      Array.from({ length: meta.chunkCount }, (_, i) =>
        withTimeout(
          getDoc(doc(firestoreDb, CLOUD_COLLECTION, `${backupId}__chunk_${i}`)),
          15000, `load chunk ${i}`
        )
      )
    );
    for (const snap of chunkSnaps) {
      if (snap.exists()) Object.assign(data, snap.data().data);
    }
    return { version: meta.version, createdAt: meta.createdAt, data };
  }

  return { version: meta.version, createdAt: meta.createdAt, data: meta.data };
}

// ─── Restore from a cloud backup ─────────────────────────────────
export async function restoreFromCloudBackup(backupId, onProgress) {
  const backup = await loadCloudBackup(backupId);

  const keysToRestore = BACKUP_KEYS.filter(k => backup.data[k] != null);
  if (keysToRestore.length === 0) {
    throw new Error('Backup contains no data to restore.');
  }

  let restored = 0;
  const total = keysToRestore.length;
  const errors = [];

  for (const key of keysToRestore) {
    try {
      await withTimeout(saveToFirestore(key, backup.data[key]), 30000, `restore "${key}"`);
      restored++;
      if (onProgress) onProgress(restored, total, key);
    } catch (e) {
      errors.push(key);
      if (onProgress) onProgress(restored, total, key, e.message);
    }
  }

  return { success: errors.length === 0, restored, total, errors };
}

// ─── Delete a cloud backup ───────────────────────────────────────
export async function deleteCloudBackup(backupId) {
  const metaSnap = await withTimeout(
    getDoc(doc(firestoreDb, CLOUD_COLLECTION, backupId)),
    15000, 'load backup for deletion'
  );
  if (!metaSnap.exists()) return;

  const meta = metaSnap.data();
  // Delete chunks if any
  if (meta.isChunked && meta.chunkCount) {
    for (let i = 0; i < meta.chunkCount; i++) {
      await deleteDoc(doc(firestoreDb, CLOUD_COLLECTION, `${backupId}__chunk_${i}`)).catch(() => {});
    }
  }
  await deleteDoc(doc(firestoreDb, CLOUD_COLLECTION, backupId));
}
