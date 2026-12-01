import { firestoreDb } from './firebase';
import { collection, doc, onSnapshot, getDocFromServer, getDocsFromServer, runTransaction, serverTimestamp, query, where } from 'firebase/firestore';
import { assertWritesReady, captureWriteSession } from './writeSafety';
import { mergeEdit, sameValue } from './safeMerge';

export function subscribeCollection(name, onChange, opts = {}) {
  const base = collection(firestoreDb, name);
  const constraints = [];
  if (opts.window?.start) constraints.push(where(opts.dateField || 'date', '>=', opts.window.start));
  if (opts.window?.end) constraints.push(where(opts.dateField || 'date', '<=', opts.window.end));
  const source = constraints.length ? query(base, ...constraints) : base;
  return onSnapshot(source, { includeMetadataChanges: true }, snap => {
    if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
    const rows = snap.docs.map(d => ({ ...d.data(), id: d.id }));
    if (opts.sort) rows.sort(opts.sort);
    onChange(rows);
  }, error => opts.onError?.(error));
}
export async function readWriteLock(tx) {
  const lock = await tx.get(doc(firestoreDb, 'app_data', 'maintenance'));
  if (lock.exists() && lock.data().active) throw new Error('A backup restore is in progress. Reload when it finishes before editing.');
}
// Creates cannot replace an existing record. Edits include their original
// server baseline and merge only changed fields; deleted rows stay deleted.
export async function commitOps(ops) {
  const lease = captureWriteSession();
  if (!ops.length) return;
  if (new Set(ops.map(o => `${o.col}/${o.id ?? o.record?.id}`)).size !== ops.length) throw new Error('Duplicate operations in one save.');
  if (new TextEncoder().encode(JSON.stringify(ops)).length > 7000000) throw new Error('This save is too large for one safe transaction. Use smaller imports. No records were changed.');
  await runTransaction(firestoreDb, async tx => {
    assertWritesReady(lease);
    await readWriteLock(tx);
    const refs = ops.map(o => doc(firestoreDb, o.col, String(o.id ?? o.record?.id)));
    const snapshots = await Promise.all(refs.map(ref => tx.get(ref)));
    const prepared = ops.map((o, index) => {
      const snap = snapshots[index], current = snap.exists() ? snap.data() : undefined;
      if (o.op === 'delete') {
        if (o.expected && current && !sameValue(current, o.expected)) throw new Error('This record changed. Reload before deleting.');
        return null;
      }
      if (!o.record || o.record.id == null) throw new Error('A record ID is required.');
      if (o.expected) {
        if (!current) throw new Error('This record was deleted on another device. Reload before editing.');
        return mergeEdit(o.expected, o.record, current);
      }
      if (o.merge) return { ...current, ...o.record };
      if (current) {
        if (sameValue(current, o.record)) return current;
        throw new Error('This record already exists. Reload before retrying.');
      }
      return o.record;
    });
    assertWritesReady(lease);
    prepared.forEach((data, i) => data === null ? tx.delete(refs[i]) : tx.set(refs[i], { ...data, _writeAt: serverTimestamp(), _writeVersion: (snapshots[i].data()?._writeVersion || 0) + 1 }));
  });
}
export const putRecord = (name, record, expected) => commitOps([{ op: 'set', col: name, record, expected }]);
export async function readRecord(name, id) {
  const snapshot = await getDocFromServer(doc(firestoreDb, name, String(id)));
  return snapshot.exists() ? { ...snapshot.data(), id: snapshot.id } : null;
}
export const patchRecord = (name, original, updates) => putRecord(name, { ...original, ...updates, id: original.id }, original);
export const deleteRecord = (name, id, expected) => commitOps([{ op: 'delete', col: name, id, expected }]);
export const putById = (name, id, data) => commitOps([{ op: 'set', col: name, record: { ...data, id: String(id) }, merge: true }]);
export const putMany = (name, records) => commitOps(records.map(record => ({ op: 'set', col: name, record })));
export const deleteMany = (name, ids) => commitOps(ids.map(id => ({ op: 'delete', col: name, id })));
export async function ensureSeeded(name, defaults) {
  assertWritesReady();
  const snap = await getDocsFromServer(collection(firestoreDb, name));
  if (snap.empty && defaults?.length) await putMany(name, defaults);
}
export function keyToDocId(key) { return encodeURIComponent(String(key)).replace(/\./g, '%2E'); }

export async function changeStock(log, remove = false) {
  const lease = captureWriteSession();
  return runTransaction(firestoreDb, async tx => {
    assertWritesReady(lease); await readWriteLock(tx);
    const logRef = doc(firestoreDb, 'stockLogs', String(log.id));
    const logSnap = await tx.get(logRef);
    if (remove && !logSnap.exists()) return;
    if (!remove && logSnap.exists()) return; // Idempotent retry.
    const entry = remove ? logSnap.data() : log;
    const itemRef = doc(firestoreDb, 'stockItems', String(entry.stockItemId));
    const itemSnap = await tx.get(itemRef);
    if (!itemSnap.exists() || itemSnap.data().archived) throw new Error('This stock item is no longer active.');
    const item = itemSnap.data(), qty = Number(entry.quantity), before = Number(item.currentStock || 0);
    if (!Number.isFinite(qty) || qty < 0 || !['in', 'out', 'adjust'].includes(entry.type)) throw new Error('Enter a valid, non-negative stock quantity.');
    let after;
    if (remove) {
      // Historical absolute counts cannot be reversed after later movements.
      // Record a new adjustment instead, preserving the audit trail.
      if (entry.type === 'adjust' || entry.reversed) throw new Error('Use a new stock adjustment to correct this historical count.');
      after = before + (entry.type === 'in' ? -qty : qty);
    } else after = entry.type === 'adjust' ? qty : before + (entry.type === 'in' ? qty : -qty);
    if (!Number.isFinite(after) || after < 0) throw new Error('This change would make stock negative. Review the quantity or record a stock adjustment.');
    assertWritesReady(lease);
    tx.set(itemRef, { ...item, _writeAt: serverTimestamp(), _writeVersion: (item._writeVersion || 0) + 1, currentStock: after, updatedAt: new Date().toISOString() });
    if (remove) tx.set(logRef, { ...entry, _writeAt: serverTimestamp(), _writeVersion: (entry._writeVersion || 0) + 1, reversed: true, reversedAt: new Date().toISOString() });
    else tx.set(logRef, { ...entry, _writeAt: serverTimestamp(), _writeVersion: 1, stockBefore: before, stockAfter: after });
  });
}
