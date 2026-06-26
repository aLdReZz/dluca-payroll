import { getFromFirestore, saveToFirestore } from './firestoreService';
import { firestoreDb } from './firebase';
import { doc, setDoc, getDoc, getDocs, deleteDoc, collection, query, orderBy } from 'firebase/firestore';

// Every collection we back up, paired with a friendly label so backups/files
// are named per "page" (section) rather than by raw key.
const BACKUP_SECTIONS = [
  { key: 'employees',        label: 'Employees' },
  { key: 'staffRecords',     label: 'Attendance Records' },
  { key: 'transactions',     label: 'Sales Transactions' },
  { key: 'lineItems',        label: 'Sales Line Items' },
  { key: 'expenses',         label: 'Expenses' },
  { key: 'incomeEntries',    label: 'Income Entries' },
  { key: 'otApprovals',      label: 'OT Approvals' },
  { key: 'lateForgivenKeys', label: 'Late Forgiveness' },
  { key: 'pricelist',        label: 'Pricelist' },
  { key: 'stockItems',       label: 'Stock Items' },
  { key: 'stockLogs',        label: 'Stock Logs' },
  { key: 'recipes',          label: 'Costing Recipes' },
  { key: 'holidays',         label: 'Holidays' },
  { key: 'ledgerEntries',    label: 'Bank Register' },
  { key: 'chartOfAccounts',  label: 'Chart of Accounts' },
];

const BACKUP_KEYS = BACKUP_SECTIONS.map(s => s.key);
const LABELS = Object.fromEntries(BACKUP_SECTIONS.map(s => [s.key, s.label]));

const CLOUD_COLLECTION = 'backups';
const CHUNK_SIZE = 900;   // ~900 array items per doc ≈ well under Firestore's 1MB limit

function chunkArray(arr, size) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) chunks.push(arr.slice(i, i + size));
  return chunks;
}

// Wrap any promise with a timeout so it rejects instead of hanging forever
function withTimeout(promise, ms, label = 'operation') {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${ms / 1000}s`)), ms)
    ),
  ]);
}

// Run async task factories with a bounded number running at once
async function runWithConcurrency(taskFns, limit) {
  let i = 0;
  const results = [];
  async function worker() {
    while (i < taskFns.length) {
      const idx = i++;
      results[idx] = await taskFns[idx]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, taskFns.length) }, worker));
  return results;
}

function safeName(s) {
  return String(s).replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase();
}

function downloadJson(filename, obj) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ─── Read every section from Firestore (each with its own timeout) ──────
async function readAllSections() {
  const results = await Promise.allSettled(
    BACKUP_KEYS.map(key => withTimeout(getFromFirestore(key), 20000, `read "${key}"`))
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
  return { data, errors };
}

// ═══════════════════════════════════════════════════════════════════════
// LOCAL DOWNLOAD
// ═══════════════════════════════════════════════════════════════════════

// ─── Download everything as a single combined JSON file ────────────────
export async function exportBackup() {
  const { data, errors } = await readAllSections();
  const date = new Date().toISOString().slice(0, 10);
  downloadJson(`dluca-backup-${date}.json`, {
    version: 2,
    appName: "D'Luca Bistro & Cafe",
    exportedAt: new Date().toISOString(),
    data,
  });
  return { success: true, errors };
}

// ─── Download one separate JSON file per section (per "page") ───────────
// Files download sequentially with a small gap so the browser doesn't drop
// them. The browser may ask once to "allow multiple downloads" — that's
// expected.
export async function exportBackupPerSection(onProgress) {
  const { data, errors } = await readAllSections();
  const date = new Date().toISOString().slice(0, 10);

  // Only download sections that actually have data
  const sections = BACKUP_SECTIONS.filter(s => {
    const v = data[s.key];
    if (v == null) return false;
    if (Array.isArray(v)) return v.length > 0;
    if (typeof v === 'object') return Object.keys(v).length > 0;
    return true;
  });

  let done = 0;
  for (const s of sections) {
    downloadJson(`dluca-${safeName(s.label)}-${date}.json`, {
      version: 2,
      appName: "D'Luca Bistro & Cafe",
      exportedAt: new Date().toISOString(),
      section: s.key,
      label: s.label,
      data: { [s.key]: data[s.key] },
    });
    done++;
    if (onProgress) onProgress(done, sections.length, s.label);
    // Small gap between downloads so the browser queues them all
    await new Promise(r => setTimeout(r, 350));
  }

  return { success: true, files: done, errors };
}

// ═══════════════════════════════════════════════════════════════════════
// LOCAL RESTORE (accepts one OR many backup files)
// ═══════════════════════════════════════════════════════════════════════

// Pull a flat { key: value } map out of any supported backup file shape:
//   v2 combined        → { version, data: { key: value, ... } }
//   v2 per-section      → { version, section, data: { key: value } }
//   v1 legacy combined  → { version: 1, data: { ... } }
function extractSectionsFromFile(parsed) {
  if (parsed && parsed.data && typeof parsed.data === 'object') {
    return parsed.data;
  }
  throw new Error('Invalid backup file — missing data section.');
}

export async function importBackup(fileOrFiles, onProgress) {
  const files = fileOrFiles instanceof FileList || Array.isArray(fileOrFiles)
    ? Array.from(fileOrFiles)
    : [fileOrFiles];

  // Merge sections across all selected files (later files win on conflict)
  const merged = {};
  for (const file of files) {
    const text = await file.text();
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(`Invalid file (not valid JSON): ${file.name}`);
    }
    const sections = extractSectionsFromFile(parsed);
    for (const [k, v] of Object.entries(sections)) {
      if (BACKUP_KEYS.includes(k) && v != null) merged[k] = v;
    }
  }

  const keysToRestore = BACKUP_KEYS.filter(k => merged[k] != null);
  if (keysToRestore.length === 0) {
    throw new Error('Backup file(s) contain no recognizable data to restore.');
  }

  let restored = 0;
  const total = keysToRestore.length;
  const errors = [];
  for (const key of keysToRestore) {
    try {
      await withTimeout(saveToFirestore(key, merged[key]), 30000, `restore "${key}"`);
      restored++;
      if (onProgress) onProgress(restored, total, LABELS[key] || key);
    } catch (e) {
      errors.push(key);
      if (onProgress) onProgress(restored, total, LABELS[key] || key, e.message);
    }
  }
  return { success: errors.length === 0, restored, total, errors };
}

// ═══════════════════════════════════════════════════════════════════════
// CLOUD BACKUP — each section stored as its own chunked document.
// Layout:
//   backups/{id}                       → index { version, createdAt, sizeKB, sections }
//   backups/{id}__{key}__{n}           → { items: [...] }  (arrays, chunked)
//   backups/{id}__{key}__0             → { data: value }   (plain objects)
// This avoids the old "3 collections crammed into one document" 1MB crash.
// ═══════════════════════════════════════════════════════════════════════

export async function saveBackupToCloud() {
  return withTimeout(_saveBackupToCloudInner(), 180000, 'cloud backup');
}

async function _saveBackupToCloudInner() {
  const { data, errors } = await readAllSections();
  const backupId = new Date().toISOString().replace(/[:.]/g, '-');
  const sizeKB = Math.round(JSON.stringify(data).length / 1024);

  // Build one small write per chunk document. Each doc is ≤1MB and is written
  // on its own (not in a giant batch), so no single request is large enough to
  // time out — they just run a few at a time.
  const sections = {};   // key → { count, chunks, isObject }
  const writeFns = [];

  for (const key of BACKUP_KEYS) {
    const value = data[key];
    if (value == null) continue;

    if (Array.isArray(value)) {
      const chunks = chunkArray(value, CHUNK_SIZE);
      // Always write at least one doc so empty arrays restore as [] not missing
      const toWrite = chunks.length ? chunks : [[]];
      toWrite.forEach((chunk, i) => {
        const ref = doc(firestoreDb, CLOUD_COLLECTION, `${backupId}__${key}__${i}`);
        writeFns.push(() => withTimeout(setDoc(ref, { items: chunk }), 45000, `write ${key} #${i}`));
      });
      sections[key] = { count: value.length, chunks: toWrite.length, isObject: false };
    } else {
      const ref = doc(firestoreDb, CLOUD_COLLECTION, `${backupId}__${key}__0`);
      writeFns.push(() => withTimeout(setDoc(ref, { data: value }), 45000, `write ${key}`));
      sections[key] = { count: 1, chunks: 1, isObject: true };
    }
  }

  // Write all section docs (6 at a time). If any fails, this throws and the
  // index below is never written — so a half-written backup never appears.
  await runWithConcurrency(writeFns, 6);

  // Write the index doc LAST — it's the source of truth on read, so a partial
  // section failure never leaves a half-written backup looking complete.
  await withTimeout(
    setDoc(doc(firestoreDb, CLOUD_COLLECTION, backupId), {
      version: 2,
      createdAt: new Date().toISOString(),
      sizeKB,
      sections,
    }),
    15000,
    'write backup index'
  );

  return { success: true, backupId, sizeKB, errors };
}

// ─── List cloud backups (index docs only) ──────────────────────────────
export async function listCloudBackups() {
  const q = query(collection(firestoreDb, CLOUD_COLLECTION), orderBy('createdAt', 'desc'));
  const snap = await withTimeout(getDocs(q), 15000, 'list cloud backups');
  const backups = [];
  snap.forEach(docSnap => {
    if (docSnap.id.includes('__')) return;   // skip per-section data docs
    const d = docSnap.data();
    backups.push({
      id: docSnap.id,
      createdAt: d.createdAt,
      sizeKB: d.sizeKB || 0,
      version: d.version || 1,
      sectionCount: d.sections ? Object.keys(d.sections).length : (d.isChunked ? d.chunkCount : 1),
    });
  });
  // Client-side sort as a safety net (createdAt is ISO → lexicographic = chronological)
  backups.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return backups;
}

// ─── Load a cloud backup into a flat { key: value } map ─────────────────
export async function loadCloudBackup(backupId) {
  const metaSnap = await withTimeout(
    getDoc(doc(firestoreDb, CLOUD_COLLECTION, backupId)), 15000, 'load backup index'
  );
  if (!metaSnap.exists()) throw new Error('Backup not found.');
  const meta = metaSnap.data();

  // ── v2: per-section chunked docs ──
  if (meta.version === 2 && meta.sections) {
    const data = {};
    const entries = Object.entries(meta.sections);
    await Promise.all(entries.map(async ([key, info]) => {
      const chunkSnaps = await Promise.all(
        Array.from({ length: info.chunks || 1 }, (_, i) =>
          withTimeout(getDoc(doc(firestoreDb, CLOUD_COLLECTION, `${backupId}__${key}__${i}`)), 15000, `load ${key} chunk ${i}`)
        )
      );
      if (info.isObject) {
        const s = chunkSnaps[0];
        data[key] = s.exists() ? s.data().data : null;
      } else {
        const items = [];
        for (const s of chunkSnaps) if (s.exists()) items.push(...(s.data().items || []));
        data[key] = items;
      }
    }));
    return { version: 2, createdAt: meta.createdAt, data };
  }

  // ── v1 legacy: single doc or 3-keys-per-chunk ──
  if (meta.isChunked) {
    const data = {};
    const chunkSnaps = await Promise.all(
      Array.from({ length: meta.chunkCount }, (_, i) =>
        withTimeout(getDoc(doc(firestoreDb, CLOUD_COLLECTION, `${backupId}__chunk_${i}`)), 15000, `load chunk ${i}`)
      )
    );
    for (const s of chunkSnaps) if (s.exists()) Object.assign(data, s.data().data);
    return { version: 1, createdAt: meta.createdAt, data };
  }
  return { version: 1, createdAt: meta.createdAt, data: meta.data || {} };
}

// ─── Restore from a cloud backup ────────────────────────────────────────
export async function restoreFromCloudBackup(backupId, onProgress) {
  const backup = await loadCloudBackup(backupId);
  const keysToRestore = BACKUP_KEYS.filter(k => backup.data[k] != null);
  if (keysToRestore.length === 0) throw new Error('Backup contains no data to restore.');

  let restored = 0;
  const total = keysToRestore.length;
  const errors = [];
  for (const key of keysToRestore) {
    try {
      await withTimeout(saveToFirestore(key, backup.data[key]), 30000, `restore "${key}"`);
      restored++;
      if (onProgress) onProgress(restored, total, LABELS[key] || key);
    } catch (e) {
      errors.push(key);
      if (onProgress) onProgress(restored, total, LABELS[key] || key, e.message);
    }
  }
  return { success: errors.length === 0, restored, total, errors };
}

// ─── Delete a cloud backup (index + all its section docs) ───────────────
export async function deleteCloudBackup(backupId) {
  const metaSnap = await withTimeout(
    getDoc(doc(firestoreDb, CLOUD_COLLECTION, backupId)), 15000, 'load backup for deletion'
  );
  if (!metaSnap.exists()) return;
  const meta = metaSnap.data();

  if (meta.version === 2 && meta.sections) {
    for (const [key, info] of Object.entries(meta.sections)) {
      for (let i = 0; i < (info.chunks || 1); i++) {
        await deleteDoc(doc(firestoreDb, CLOUD_COLLECTION, `${backupId}__${key}__${i}`)).catch(() => {});
      }
    }
  } else if (meta.isChunked && meta.chunkCount) {
    for (let i = 0; i < meta.chunkCount; i++) {
      await deleteDoc(doc(firestoreDb, CLOUD_COLLECTION, `${backupId}__chunk_${i}`)).catch(() => {});
    }
  }
  await deleteDoc(doc(firestoreDb, CLOUD_COLLECTION, backupId));
}
