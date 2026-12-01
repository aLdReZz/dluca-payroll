import { Buffer } from 'node:buffer';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolveRestaurantAccess, loadRestaurantSession, mergeChangedAttendance, acknowledgeVersions, mergeEmployees } from '../src/lib/sessionSafety.js';
import { setWriteSession, assertWritesReady, captureWriteSession } from '../src/lib/writeSafety.js';
import { validateBackupSections, RECORD_BACKUP_KEYS, chunkBackupItems } from '../src/lib/backupSchema.js';

test('new email has no access and never creates a restaurant or owner', async () => {
  const calls = [];
  assert.equal(await resolveRestaurantAccess({ uid: 'new', email: 'new@example.test' }, {
    readRole: async uid => { calls.push(['read', uid]); return null; },
    claimInvite: async () => { calls.push(['check invite']); return false; },
  }), null);
  assert.deepEqual(calls, [['read', 'new'], ['check invite']]);
});
test('offline role failure propagates without first-owner setup or invite writes', async () => {
  await assert.rejects(resolveRestaurantAccess({ uid: 'owner', email: 'owner@example.test' }, {
    readRole: async () => { throw Error('offline'); }, claimInvite: async () => { assert.fail('must not try setup'); },
  }), /offline/);
});
test('invited email is only accepted after server role verification', async () => {
  let reads = 0;
  const role = await resolveRestaurantAccess({ uid: 'staff', email: 'staff@example.test' }, {
    readRole: async () => ++reads === 1 ? null : { role: 'staff', employeeId: 'e1' }, claimInvite: async () => true,
  });
  assert.equal(role.role, 'staff'); assert.equal(reads, 2);
});
test('partial core load cannot arm writes or substitute empty defaults', async () => {
  await assert.rejects(loadRestaurantSession({ role: 'owner' }, async key => key === 'employees' ? [{ id: 'latest' }] : null), /incomplete/);
  await assert.rejects(loadRestaurantSession({ role: 'owner' }, async () => { throw Error('offline'); }), /offline/);
  await assert.rejects(loadRestaurantSession({ role: null }, () => assert.fail('must not read')), /Access/);
});
test('returning online loads latest records, not legacy defaults', async () => {
  const current = { employees: [{ id: 'current' }], staffRecords: [{ paidMinutes: 480 }], transactions: [{ amount: 200 }], lineItems: [{ amount: 200 }] };
  assert.deepEqual(await loadRestaurantSession({ role: 'owner' }, async key => structuredClone(current[key])), current);
});
test('staff login only reads roster and own attendance', async () => {
  const reads = [];
  const result = await loadRestaurantSession({ role: 'staff', employeeId: 'e1' }, async key => { reads.push(key); return key === 'employees' ? [{ id: 'e1' }] : []; });
  assert.deepEqual(reads, ['employees', 'attendance_e1']); assert.deepEqual(result.transactions, []);
});
test('attendance merge preserves other devices and deletions without resurrecting legacy rows', () => {
  const key = row => row.id;
  const server = [{ id: 'other', minutes: 500 }, { id: 'mine', minutes: 100 }];
  const local = [{ id: 'other', minutes: 200 }, { id: 'mine', minutes: 300 }, { id: 'obsolete', minutes: 100 }];
  assert.deepEqual(mergeChangedAttendance(server, local, ['mine'], key), [{ id: 'other', minutes: 500 }, { id: 'mine', minutes: 300 }]);
  assert.deepEqual(mergeChangedAttendance(server, [], ['mine'], key), [{ id: 'other', minutes: 500 }]);
  assert.throws(() => mergeChangedAttendance(null, local, ['mine'], key), /blocked/);
});
test('acknowledging a save cannot clear a newer edit to the same attendance row', () => {
  const dirty = new Set(['a', 'b']);
  acknowledgeVersions(new Map([['a', 1], ['b', 1]]), new Map([['a', 2], ['b', 1]]), dirty);
  assert.deepEqual([...dirty], ['a']);
});
test('write gate rejects failed loads, offline login and a retired login session', () => {
  setWriteSession({ uid: '', ready: false }); assert.throws(() => assertWritesReady(), /blocked/);
  setWriteSession({ uid: 'owner', ready: true }); const lease = captureWriteSession();
  setWriteSession({ uid: 'new', ready: false }); assert.throws(() => assertWritesReady(lease), /cancelled/);
  setWriteSession({ uid: 'owner', ready: true });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });
  assert.throws(() => assertWritesReady(), /offline/);
  delete globalThis.navigator; setWriteSession({ uid: '', ready: false });
});
test('current backup schema covers balances and reconciliations and blocks legacy restores', () => {
  assert.ok(RECORD_BACKUP_KEYS.includes('accountSettings')); assert.ok(RECORD_BACKUP_KEYS.includes('reconciliations'));
  assert.throws(() => validateBackupSections(2, { ledgerEntries: [] }), /reviewed migration/);
  assert.throws(() => validateBackupSections(3, { ledgerEntries: [{ id: 'a', amount: 1, date: '2026-10-01', type: 'income', account: 'cash' }, { id: 'a', amount: 1, date: '2026-10-01', type: 'income', account: 'cash' }] }), /duplicate/);
  assert.throws(() => validateBackupSections(3, { ledgerEntries: null }), /Invalid/);
  validateBackupSections(3, { ledgerEntries: [{ id: 'a', amount: 200, date: '2026-10-01', type: 'income', account: 'cash' }] });
});
test('ordinary login contains no migration, seeding or orphan-recovery calls; POS imports use one coordinated operation', async () => {
  const source = await readFile(new URL('../src/context/AppContext.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /migrateArrayCollection|migrateMapCollection|recoverOrphanedChunks|ensureSeeded|DEFAULT_EMPLOYEES/);
  const body = source.slice(source.indexOf('  async function importTransactions('), source.indexOf('  // ─── Import Legacy Attendance'));
  assert.match(body, /importSalesAtomically\(newTx, newItems\)/);
  assert.doesNotMatch(body, /appendToFirestore|if \(!freshTx.length\) return 0/);
});

test('employee merge preserves another manager’s changes and does not resurrect deleted employees', () => {
 const base=[{id:'a',rate:50,email:'old'}, {id:'b',rate:40}];
 const local=[{id:'a',rate:60,email:'old'}, {id:'b',rate:40}];
 const server=[{id:'a',rate:50,email:'current'}, {id:'new',rate:55}];
 assert.deepEqual(mergeEmployees(base,local,server),[{id:'a',rate:60,email:'current'},{id:'new',rate:55}]);
});

test('browser backup chunks count UTF-8 bytes and retain all detailed records', () => {
 const rows=Array.from({length:900},(_,id)=>({id,memo:'é'.repeat(500)}));
 const chunks=chunkBackupItems(rows);assert.ok(chunks.length>1);
 assert.deepEqual(chunks.flat(),rows);
 for(const chunk of chunks)assert.ok(Buffer.byteLength(JSON.stringify(chunk),'utf8')<=250000);
 assert.throws(()=>chunkBackupItems([{memo:'x'.repeat(300000)}]),/too large/);
});
