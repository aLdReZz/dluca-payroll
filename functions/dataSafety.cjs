const { randomUUID, createHash } = require('node:crypto');
const { CORE_BACKUP_KEYS, RECORD_BACKUP_KEYS, validateBackupSections, chunkBackupItems } = require('./dataSchema.cjs');
const { Timestamp, GeoPoint, DocumentReference } = require('firebase-admin/firestore');
const { BACKUP_ENCODING, iterateBackupParts, decodeBackupRows, validateBackupManifest, readBackupText, chunkRestoredItems } = require('./backupCodec.cjs');
const textHash = text => createHash('sha256').update(text).digest('hex');
const backupTypes = db => ({ Timestamp, GeoPoint, DocumentReference,
  bytes: value => Buffer.from(value), reference: path => db.doc(path),
  referencePath: ref => { if (ref.firestore !== db) throw new Error('A backup reference belongs to another database.'); return ref.path; },
});
const KEYS = [...CORE_BACKUP_KEYS, ...RECORD_BACKUP_KEYS];
const CHUNKED = ['staffRecords', 'transactions', 'lineItems'];
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const signature = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const chunkId = (key, i, gen) => gen ? `${key}__g_${gen}__chunk_${i}` : `${key}__chunk_${i}`;
async function readCore(db, key, reader = ref => ref.get()) {
  const ref = db.doc(`app_data/${CHUNKED.includes(key) ? key + '__meta' : key}`);
  const snap = await reader(ref);
  if (!snap.exists) throw new Error(`Missing current ${key}; operation blocked.`);
  if (!CHUNKED.includes(key)) {
    if (!Array.isArray(snap.data().items)) throw new Error(`Invalid ${key}`);
    return { items: snap.data().items, meta: snap.data(), ref };
  }
  const meta = snap.data();
  if (!Number.isInteger(meta.chunkCount) || meta.chunkCount < 0 || !Number.isInteger(meta.total) || meta.total < 0) throw new Error(`Invalid ${key} manifest.`);
  const parts = await Promise.all(Array.from({ length: meta.chunkCount }, (_, i) => reader(db.doc(`app_data/${chunkId(key, i, meta.generation)}`))));
  if (parts.some(p => !p.exists || !Array.isArray(p.data().items))) throw new Error(`Incomplete ${key}; operation blocked.`);
  const items = parts.flatMap(p => p.data().items);
  if (items.length !== meta.total) throw new Error(`Incomplete ${key}; operation blocked.`);
  return { items, meta, ref };
}
async function stageCore(db, key, items, generation) {
  const chunks = chunkBackupItems(items);
  for (let i = 0; i < chunks.length; i++) await db.doc(`app_data/${chunkId(key, i, generation)}`).create({ items: chunks[i] });
  return { generation, chunkCount: chunks.length, total: items.length, updatedAt: Date.now() };
}
async function stageRestoredCore(db, key, items, generation) {
  const chunks = chunkRestoredItems(items);
  for (let i = 0; i < chunks.length; i++) await db.doc(`app_data/${chunkId(key, i, generation)}`).create({ items: chunks[i] });
  return { generation, chunkCount: chunks.length, total: items.length, updatedAt: Date.now() };
}
async function assertUnlocked(db, transaction) {
  const snap = await transaction.get(db.doc('app_data/maintenance'));
  if (snap.exists && snap.data().active) throw new Error('A restore or verified backup is in progress. Retry when it finishes.');
}
async function lock(db, operationId, uid) {
  await db.runTransaction(async tx => {
    const ref = db.doc('app_data/maintenance'), snap = await tx.get(ref);
    if (snap.exists && snap.data().active) throw new Error('Another data operation is in progress. Do not retry until it finishes.');
    tx.set(ref, { active: true, operationId, uid, startedAt: new Date().toISOString() });
  });
}
async function unlock(db, operationId, status) {
  await db.runTransaction(async tx => {
    const ref = db.doc('app_data/maintenance'), snap = await tx.get(ref);
    if (!snap.exists || snap.data().operationId !== operationId) throw new Error('Data operation lock changed.');
    tx.set(ref, { ...snap.data(), active: false, status, finishedAt: new Date().toISOString() });
  });
}
async function recoverInterrupted(db) {
  return db.runTransaction(async tx => {
    const ref = db.doc('app_data/maintenance'), snap = await tx.get(ref);
    if (!snap.exists || !snap.data().active) return { recovered: false, message: 'No data operation is locked.' };
    // Longer than the maximum function execution time. Never unlock an active
    // restore while its worker could still publish a commit.
    const age = Date.now() - Date.parse(snap.data().startedAt);
    if (!Number.isFinite(age) || age < 12 * 60 * 1000) throw new Error('The data operation may still be running. Wait up to 12 minutes from its start, then check again.');
    tx.set(ref, { ...snap.data(), active: false, status: 'interrupted operation released; reload required', finishedAt: new Date().toISOString() });
    return { recovered: true, message: 'The interrupted operation was released. Reload to verify current records. No backup was applied.' };
  });
}
async function backupCurrent(db, label = 'safety') {
  const backupId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${label}-${randomUUID()}`;
  const sections = {}; let totalBytes = 0;
  for (const key of KEYS) {
    const rows = CORE_BACKUP_KEYS.includes(key) ? (await readCore(db, key)).items : (await db.collection(key).get()).docs.map(doc => ({ ...doc.data(), id: doc.id }));
    const hash = createHash('sha256'); let chunks = 0, bytes = 0;
    for (const part of iterateBackupParts(rows, backupTypes(db))) {
      await db.doc(`backups/${backupId}__${key}__${chunks}`).create(part);
      hash.update(part.payload); bytes += Buffer.byteLength(part.payload); chunks++;
    }
    sections[key] = { chunks, count: rows.length, isObject: false, encoding: BACKUP_ENCODING, bytes, hash: hash.digest('hex') };
    totalBytes += bytes;
  }
  await db.doc(`backups/${backupId}`).create({ version: 4, sections, createdAt: new Date().toISOString(), sizeKB: Math.ceil(totalBytes / 1024), auto: label === 'auto', safety: label === 'safety' });
  return backupId;
}
async function loadBackup(db, backupId) {
  if (typeof backupId !== 'string' || backupId.includes('/') || backupId.includes('__')) throw new Error('Invalid backup ID.');
  const index = await db.doc(`backups/${backupId}`).get();
  if (!index.exists || ![3, 4].includes(index.data().version)) throw new Error('A current complete backup is required.');
  const version = index.data().version;
  const data = {};
  for (const [key, info] of Object.entries(index.data().sections || {})) {
    if (!KEYS.includes(key)) throw new Error('Invalid backup section.');
    validateBackupManifest(info, version);
    const parts = [];
    for (let i = 0; i < info.chunks; i++) {
      const part = await db.doc(`backups/${backupId}__${key}__${i}`).get();
      if (!part.exists) throw new Error(`Incomplete backup ${key}.`);
      parts.push(part.data());
    }
    if (version === 4) {
      const text = readBackupText(parts, info);
      if (textHash(text) !== info.hash) throw new Error(`Backup verification failed for ${key}.`);
      data[key] = decodeBackupRows(text, info, backupTypes(db));
    } else {
      if (parts.some(part => !Array.isArray(part.items))) throw new Error(`Incomplete backup ${key}.`);
      const rows = parts.flatMap(part => part.items);
      if (rows.length !== info.count || (info.hash && signature(rows) !== info.hash)) throw new Error(`Backup verification failed for ${key}.`);
      data[key] = rows;
    }
  }
  validateBackupSections(version, data);
  // Paired data must never be replaced independently.
  for (const pair of [['transactions', 'lineItems'], ['employees', 'staffRecords'], ['stockItems', 'stockLogs']]) {
    if (pair.some(key => data[key]) && !pair.every(key => data[key])) throw new Error(`Restore ${pair.join(' and ')} together.`);
  }
  return data;
}
async function importSales(db, uid, { importId, chunks }) {
  if (!/^[\w-]{10,100}$/.test(importId) || !Number.isInteger(chunks) || chunks < 1 || chunks > 2000) throw new Error('Invalid import manifest.');
  const incoming = { transactions: [], lineItems: [] };
  for (let i = 0; i < chunks; i++) {
    const snap = await db.doc(`import_staging/${importId}__${i}`).get();
    if (!snap.exists || snap.data().uid !== uid || !incoming[snap.data().section] || !Array.isArray(snap.data().items)) throw new Error('Incomplete import; no sales have been changed.');
    incoming[snap.data().section].push(...snap.data().items);
  }
  validateBackupSections(3, incoming);
  for (let attempt = 0; attempt < 5; attempt++) {
    const [sales, details] = await Promise.all([readCore(db, 'transactions'), readCore(db, 'lineItems')]);
    const ids = new Set(sales.items.map(row => row.id));
    const fresh = incoming.transactions.filter(row => !ids.has(row.id));
    const allSales = [...sales.items, ...fresh];
    // Line items have no source ID. Match identical rows by occurrence, keeping
    // repeated legitimate items while repairing a previous half-import.
    const detailGroups = new Map();
    for (const row of details.items) {
      if (!detailGroups.has(row.txId)) detailGroups.set(row.txId, []);
      detailGroups.get(row.txId).push(signature(row));
    }
    for (const transaction of incoming.transactions) {
      const existingDetails = detailGroups.get(transaction.id);
      const incomingDetails = incoming.lineItems.filter(row => row.txId === transaction.id).map(signature);
      if (!incomingDetails.length) throw new Error('A sale is missing its detail lines. Review the CSV before importing.');
      if (existingDetails?.length && signature([...existingDetails].sort()) !== signature([...incomingDetails].sort())) {
        throw new Error('An existing receipt has different detail lines in this file. Current sales were kept. Review the changed receipt instead of importing it again.');
      }
    }
    const counts = new Map();
    for (const row of details.items) { const key = signature(row); counts.set(key, (counts.get(key) || 0) + 1); }
    const seen = new Map(), missing = [];
    for (const row of incoming.lineItems) {
      const key = signature(row), occurrence = (seen.get(key) || 0) + 1; seen.set(key, occurrence);
      if (occurrence > (counts.get(key) || 0)) missing.push(row);
    }
    if (!fresh.length && !missing.length) return { imported: 0, repairedLineItems: 0 };
    const generation = randomUUID();
    const [salesMeta, itemMeta] = await Promise.all([stageCore(db, 'transactions', allSales, generation), stageCore(db, 'lineItems', [...details.items, ...missing], generation)]);
    const published = await db.runTransaction(async tx => {
      await assertUnlocked(db, tx);
      const [s, d] = await Promise.all([tx.get(sales.ref), tx.get(details.ref)]);
      if (signature(s.data()) !== signature(sales.meta) || signature(d.data()) !== signature(details.meta)) return false;
      tx.set(sales.ref, salesMeta); tx.set(details.ref, itemMeta);
      return true;
    });
    if (published) return { imported: fresh.length, repairedLineItems: missing.length };
  }
  throw new Error('Other imports are active. Current sales were kept. Retry this file shortly.');
}
async function restore(db, uid, backupId, hooks = {}) {
  const data = await loadBackup(db, backupId); // Validate before locking or touching current records.
  const operationId = randomUUID();
  await lock(db, operationId, uid);
  try {
    const safetyBackupId = await backupCurrent(db);
    const staged = {};
    for (const key of CHUNKED) if (data[key]) staged[key] = await stageRestoredCore(db, key, data[key], operationId);
    const ops = [];
    for (const key of RECORD_BACKUP_KEYS) if (data[key]) {
      const existing = await db.collection(key).get(), desired = new Map(data[key].map(row => [row.id, row]));
      existing.docs.filter(doc => !desired.has(doc.id)).forEach(doc => ops.push({ ref: doc.ref, remove: true }));
      data[key].forEach(row => ops.push({ ref: db.doc(`${key}/${row.id}`), data: row }));
    }
    if (data.employees) ops.push({ ref: db.doc('app_data/employees'), data: { items: data.employees } });
    for (const [key, meta] of Object.entries(staged)) ops.push({ ref: db.doc(`app_data/${key}__meta`), data: meta });
    if (data.staffRecords) for (const emp of data.employees) {
      const name = emp.attendanceKey || emp.nickname || emp.firstName || emp.name || '';
      ops.push({ ref: db.doc(`app_data/attendance_${emp.id}`), data: { items: data.staffRecords.filter(row => row.staff === name || (row._isSchedule && String(row.empId) === String(emp.id))) } });
    }
    // Firestore enforces a 10 MiB transaction limit. Fail safely before publish
    // for oversized restores; no delete batches or partial fallback are allowed.
    const bytes = ops.reduce((n, op) => n + Buffer.byteLength(JSON.stringify(op.data || {})) + Buffer.byteLength(op.ref.path) + 150, 0);
    if (bytes > 7000000) throw new Error('This restore exceeds the safe atomic size. Current data and the safety backup were kept. Request a reviewed server migration.');
    await hooks.beforeCommit?.();
    await db.runTransaction(async tx => {
      const lockRef = db.doc('app_data/maintenance'), state = await tx.get(lockRef);
      if (!state.exists || !state.data().active || state.data().operationId !== operationId) throw new Error('Restore lock was lost.');
      ops.forEach(op => op.remove ? tx.delete(op.ref) : tx.set(op.ref, op.data));
      tx.set(lockRef, { ...state.data(), active: false, status: 'complete', backupId, safetyBackupId, finishedAt: new Date().toISOString() });
    });
    return { success: true, restored: Object.keys(data).length, total: Object.keys(data).length, errors: [], safetyBackupId };
  } catch (error) { await unlock(db, operationId, 'failed; current data kept').catch(() => {}); throw error; }
}
module.exports = { readCore, stageCore, assertUnlocked, lock, unlock, backupCurrent, recoverInterrupted, loadBackup, importSales, restore, signature };
