import { Buffer } from 'node:buffer';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setWriteSession } from '../src/lib/writeSafety.js';
let state, writes, failRead, retire;
const sdk = {
 serverTimestamp: () => 'server-time',
 doc: (_db, col, id) => `${col}/${id}`,
 getDocFromServer: async path => snap(path),
 runTransaction: async (_db, work) => {
  const pending = [];
  const result = await work({ get: async path => { if (failRead) throw Error('server unavailable'); if (retire) setWriteSession({ uid: 'other', ready: false }); return snap(path); }, set: (path, value) => pending.push([path, value]) });
  for (const [path, value] of pending) { state.set(path, value); writes++; }
  return result;
 },
};
const snap = path => ({ exists: () => state.has(path), data: () => structuredClone(state.get(path)) });
globalThis.__dlucaSafetySdk = sdk;
const source = (await readFile(new URL('../src/lib/firestoreService.js', import.meta.url), 'utf8'))
 .replace("import { firestoreDb, functions } from './firebase';", 'const firestoreDb = {}, functions = {};')
 .replace("import { httpsCallable } from 'firebase/functions';", 'const httpsCallable = () => {};')
 .replace("import { readWriteLock } from './recordStore';", 'const readWriteLock = async tx => { const lock = await tx.get("app_data/maintenance"); if (lock.exists() && lock.data().active) throw Error("locked"); };')
 .replace("from './salesSync.js'", `from ${JSON.stringify(new URL('../src/lib/salesSync.js', import.meta.url).href)}`)
 .replace("from './historyWindows'", `from ${JSON.stringify(new URL('../src/lib/historyWindows.js', import.meta.url).href)}`)
 .replace("from './writeSafety'", `from ${JSON.stringify(new URL('../src/lib/writeSafety.js', import.meta.url).href)}`)
 .replace(/import \{ ([^}]+) \} from 'firebase\/firestore';/, 'const { $1 } = globalThis.__dlucaSafetySdk;');
const service = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
function reset() {
 state = new Map([
  ['app_data/employees', { items: [{ id:'e1',firstName:'Ada' }] }],
  ['app_data/staffRecords__meta', { chunkCount:1,total:2 }],
  ['app_data/staffRecords__chunk_0', { items:[{staff:'Ada',id:'mine',inDate:'2026-10-20',minutes:100},{staff:'Ben',id:'other',inDate:'2026-09-20',minutes:500}] }],
 ]); writes=0;failRead=false;retire=false;setWriteSession({uid:'owner',ready:true});
}
test('a failed attendance server read performs zero writes and preserves current data', async () => {
 reset();failRead=true;const before=JSON.stringify([...state]);
 await assert.rejects(service.updateSharedData('staffRecords',()=>[]),/unavailable/);
 assert.equal(writes,0);assert.equal(JSON.stringify([...state]),before);
});
test('attendance transaction publishes a complete new generation and preserves prior generation', async () => {
 reset();
 await service.updateSharedData('staffRecords',server=>server.map(row=>row.id==='mine'?{...row,minutes:480}:row));
 const meta=state.get('app_data/staffRecords__meta');assert.ok(meta.generation);
 assert.equal(state.get(`app_data/staffRecords__g_${meta.generation}__chunk_0`).items[0].minutes,480);
 assert.equal(state.get('app_data/staffRecords__chunk_0').items[0].minutes,100);
 assert.equal(state.get('app_data/attendance_e1').items[0].minutes,480);
 assert.equal((await service.getFromFirestore('staffRecords'))[1].minutes,500);
});
test('current attendance manifests bound later server reads to the selected period', async () => {
 reset();
 await service.updateSharedData('staffRecords', server => server);
 const meta = state.get('app_data/staffRecords__meta');
 assert.deepEqual(meta.chunkWindows, [{ count: 2, start: '2026-09-20', end: '2026-10-20' }]);
 const rows = await service.getFromFirestore('staffRecords', { window: { start: '2026-10-01', end: '2026-10-31' } });
 assert.deepEqual(rows.map(row => row.id), ['mine']);
});
test('in-flight transaction cancels after account/session changes without writing', async () => {
 reset();retire=true;await assert.rejects(service.updateSharedData('employees',()=>[]),/cancelled/);assert.equal(writes,0);
});
test('missing canonical attendance never becomes an empty replacement', async () => {
 reset();state.delete('app_data/staffRecords__chunk_0');
 await assert.rejects(service.updateSharedData('staffRecords',()=>[]),/incomplete/);assert.equal(writes,0);
 await assert.rejects(service.getFromFirestore('staffRecords'),/missing/);
});
