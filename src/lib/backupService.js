import { firestoreDb, functions } from './firebase';
import { httpsCallable } from 'firebase/functions';
import { trackSave } from './saveStatus';
import { doc, setDoc, getDocFromServer, getDocsFromServer, deleteDoc, collection, query, orderBy, Timestamp, GeoPoint, DocumentReference, Bytes } from 'firebase/firestore';

import { validateBackupSections } from './backupSchema';
import { BACKUP_ENCODING, encodeBackupValue, decodeBackupValue, encodeBackupRows, decodeBackupRows, readBackupText, validateBackupManifest } from './backupCodec';
import { assertWritesReady, captureWriteSession } from './writeSafety';

// Every collection we back up, paired with a friendly label so backups/files
// are named per "page" (section) rather than by raw key.
const BACKUP_SECTIONS = [
  { key: 'scManualMinutes', label: 'Manual Service Charge Minutes' },
  { key: 'publishedPayslips', label: 'Published Payslips' },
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
  { key: 'accountSettings', label: 'Opening Balances' },
  { key: 'reconciliations', label: 'Reconciliations' },
];

const BACKUP_KEYS = BACKUP_SECTIONS.map(s => s.key);

const CLOUD_COLLECTION = 'backups';
const backupTypes = { Timestamp, GeoPoint, DocumentReference, Bytes,
  bytes: value => Bytes.fromUint8Array(value), reference: path => doc(firestoreDb, path),
  referencePath: ref => { if (ref.firestore !== firestoreDb) throw new Error('A backup reference belongs to another database.'); return ref.path; },
};
async function textHash(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function createBackupFile(data, metadata = {}) {
  const payload = encodeBackupValue(data, backupTypes);
  return { appName: "D'Luca Bistro & Cafe", exportedAt: new Date().toISOString(), ...metadata,
    version: 4, encoding: BACKUP_ENCODING, hash: await textHash(JSON.stringify(payload)), payload };
}
// Wrap any promise with a timeout so it rejects instead of hanging forever
function withTimeout(promise, ms, label = 'operation') {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      { timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms / 1000}s`)), ms); }
    ),
  ]).finally(() => clearTimeout(timer));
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
  const { backupId } = await saveBackupToCloud();
  const backup = await loadCloudBackup(backupId);
  if (BACKUP_KEYS.some(key => !Array.isArray(backup.data[key]))) throw new Error('Backup incomplete. Current records were not changed.');
  return { data: backup.data, errors: [] };
}

// ═══════════════════════════════════════════════════════════════════════
// LOCAL DOWNLOAD
// ═══════════════════════════════════════════════════════════════════════

// ─── Download everything as a single combined JSON file ────────────────
export async function exportBackup() {
  const { data, errors } = await readAllSections();
  const date = new Date().toISOString().slice(0, 10);
  downloadJson(`dluca-backup-${date}.json`, await createBackupFile(data));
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
    downloadJson(`dluca-${safeName(s.label)}-${date}.json`, await createBackupFile({ [s.key]: data[s.key] }, {
      section: s.key,
      label: s.label,
    }));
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

// V4 files carry a checksummed typed payload. V3 plain section files remain
// supported; schema validation below still blocks legacy v1/v2 restores.
export async function extractSectionsFromFile(parsed) {
  if (parsed?.version === 4) {
    if (parsed.encoding !== BACKUP_ENCODING || !/^[a-f0-9]{64}$/.test(parsed.hash || '') || await textHash(JSON.stringify(parsed.payload)) !== parsed.hash) throw new Error('Backup file verification failed. No records were changed.');
    return decodeBackupValue(parsed.payload, backupTypes);
  }
  if (parsed && parsed.data && typeof parsed.data === 'object') {
    return parsed.data;
  }
  throw new Error('Invalid backup file — missing data section.');
}

export function importBackup(fileOrFiles, onProgress) {
  const lease = captureWriteSession();
  return trackSave(importBackupFiles(fileOrFiles, onProgress, lease));
}

async function importBackupFiles(fileOrFiles, onProgress, lease) {
  assertWritesReady(lease);
  const files = fileOrFiles instanceof FileList || Array.isArray(fileOrFiles)
    ? Array.from(fileOrFiles)
    : [fileOrFiles];

  // Merge sections across all selected files (later files win on conflict)
  const merged = {};
  for (const file of files) {
    const text = await file.text();
    assertWritesReady(lease);
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(`Invalid file (not valid JSON): ${file.name}`);
    }
    const sections = await extractSectionsFromFile(parsed);
    validateBackupSections(parsed.version, sections);
    for (const [k, v] of Object.entries(sections)) {
      if (BACKUP_KEYS.includes(k) && v != null) merged[k] = v;
    }
  }

  const keysToRestore = BACKUP_KEYS.filter(k => merged[k] != null);
  if (keysToRestore.length === 0) {
    throw new Error('Backup file(s) contain no recognizable data to restore.');
  }

  const backupId = await stageRestore(merged, lease);
  assertWritesReady(lease);
  const result = await safeOperation({ action: 'restore', backupId });
  onProgress?.(result.restored, result.total, 'Restore complete — reload the app');
  return result;
}

// ═══════════════════════════════════════════════════════════════════════
// CLOUD BACKUP — each section stored as bounded immutable pieces.
// Layout:
//   backups/{id}                       → index { version, createdAt, sizeKB, sections }
//   backups/{id}__{key}__{n}           → { payload: "..." } (v4 UTF-8 stream)
// Readers retain compatibility with earlier items/data pieces. A single large
// record can span pieces; the index is published only when all pieces exist.
// ═══════════════════════════════════════════════════════════════════════

const safeOperation = data => trackSave(httpsCallable(functions, 'safeDataOperation', { timeout: 540000 })(data).then(result => result.data));
export async function saveBackupToCloud() {
  assertWritesReady();
  return safeOperation({ action: 'backup' });
}

export async function getDataHealth(refresh = false) {
  const callable = httpsCallable(functions, 'getDataHealth', { timeout: 300000 });
  const result = await callable({ refresh: refresh === true });
  return result.data;
}

// Uploaded files are staged in immutable backup documents; no live record is
// changed until the server validates and atomically commits every section.
async function stageRestore(data, lease) {
  assertWritesReady(lease); validateBackupSections(4, data);
  const backupId = `upload-${crypto.randomUUID()}`;
  const sections = {};
  for (const [key, rows] of Object.entries(data)) {
    const { text, parts, bytes } = encodeBackupRows(rows, backupTypes);
    for (let i = 0; i < parts.length; i++) {
      assertWritesReady(lease);
      await setDoc(doc(firestoreDb, CLOUD_COLLECTION, `${backupId}__${key}__${i}`), parts[i]);
    }
    sections[key] = { chunks: parts.length, count: rows.length, isObject: false, encoding: BACKUP_ENCODING, bytes, hash: await textHash(text) };
  }
  assertWritesReady(lease);
  await setDoc(doc(firestoreDb, CLOUD_COLLECTION, backupId), { version: 4, sections, uploaded: true, createdAt: new Date().toISOString(), sizeKB: Math.ceil(Object.values(sections).reduce((total, section) => total + section.bytes, 0) / 1024) });
  return backupId;
}

export async function listCloudBackups() {
  const q = query(collection(firestoreDb, CLOUD_COLLECTION), orderBy('createdAt', 'desc'));
  const snap = await withTimeout(getDocsFromServer(q), 15000, 'list cloud backups');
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
    getDocFromServer(doc(firestoreDb, CLOUD_COLLECTION, backupId)), 15000, 'load backup index'
  );
  if (!metaSnap.exists()) throw new Error('Backup not found.');
  const meta = metaSnap.data();

  // ── v2: per-section chunked docs ──
  if (meta.version >= 2 && meta.sections) {
    const data = {};
    const entries = Object.entries(meta.sections);
    await Promise.all(entries.map(async ([key, info]) => {
      if (!BACKUP_KEYS.includes(key)) throw new Error('Unknown backup section.');
      if (meta.version === 4) {
        validateBackupManifest(info, 4);
        const parts = [];
        for (let i = 0; i < info.chunks; i++) {
          const snapshot = await withTimeout(getDocFromServer(doc(firestoreDb, CLOUD_COLLECTION, `${backupId}__${key}__${i}`)), 15000, `load ${key} piece ${i}`);
          if (!snapshot.exists()) throw new Error(`Backup section ${key} is incomplete. Restore is blocked.`);
          parts.push(snapshot.data());
        }
        const text = readBackupText(parts, info);
        if (await textHash(text) !== info.hash) throw new Error(`Backup verification failed for ${key}.`);
        data[key] = decodeBackupRows(text, info, backupTypes);
        return;
      }
      if (![2, 3].includes(meta.version) || info.encoding) throw new Error('Unsupported backup format.');
      const chunkSnaps = await Promise.all(
        Array.from({ length: info.chunks || 1 }, (_, i) =>
          withTimeout(getDocFromServer(doc(firestoreDb, CLOUD_COLLECTION, `${backupId}__${key}__${i}`)), 15000, `load ${key} chunk ${i}`)
        )
      );
      if (chunkSnaps.some(snapshot => !snapshot.exists())) throw new Error(`Backup section ${key} is incomplete. Restore is blocked.`);
      if (info.isObject) {
        const s = chunkSnaps[0];
        data[key] = s.exists() ? s.data().data : null;
      } else {
        const items = [];
        for (const s of chunkSnaps) if (s.exists()) items.push(...(s.data().items || []));
        if (items.length !== info.count) throw new Error(`Backup section ${key} is incomplete.`);
        data[key] = items;
      }
    }));
    return { version: meta.version, createdAt: meta.createdAt, data };
  }

  // ── v1 legacy: single doc or 3-keys-per-chunk ──
  if (meta.isChunked) {
    const data = {};
    const chunkSnaps = await Promise.all(
      Array.from({ length: meta.chunkCount }, (_, i) =>
        withTimeout(getDocFromServer(doc(firestoreDb, CLOUD_COLLECTION, `${backupId}__chunk_${i}`)), 15000, `load chunk ${i}`)
      )
    );
    for (const s of chunkSnaps) if (s.exists()) Object.assign(data, s.data().data);
    return { version: 1, createdAt: meta.createdAt, data };
  }
  return { version: 1, createdAt: meta.createdAt, data: meta.data || {} };
}

// ─── Restore from a cloud backup ────────────────────────────────────────
export async function restoreFromCloudBackup(backupId, onProgress) {
  assertWritesReady();
  const result = await safeOperation({ action: 'restore', backupId });
  onProgress?.(result.restored, result.total, 'Restore complete — reload the app');
  return result;
}

// ─── Delete a cloud backup (index + all its section docs) ───────────────
export async function deleteCloudBackup(backupId) {
  assertWritesReady();
  const metaSnap = await withTimeout(
    getDocFromServer(doc(firestoreDb, CLOUD_COLLECTION, backupId)), 15000, 'load backup for deletion'
  );
  if (!metaSnap.exists()) return;
  const meta = metaSnap.data();

  if (meta.version >= 2 && meta.sections) {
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


export async function recoverInterruptedOperation() {
  // Available even when the normal write gate is locked; server owner checks
  // and the maximum worker timeout decide whether releasing the lock is safe.
  return safeOperation({ action: 'recoverInterrupted' });
}
