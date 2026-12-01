const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { initializeTestEnvironment, assertFails } = require('/tmp/dluca-security-test/node_modules/@firebase/rules-unit-testing');
const sdk = require('/tmp/dluca-security-test/node_modules/firebase/firestore');
const admin = require('../../functions/node_modules/firebase-admin');
const safety = require('../../functions/dataSafety.cjs');
const codec = require('../../functions/backupCodec.cjs');
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8189') throw Error('Local emulator required.');
const projectId = 'demo-dluca-backup-size-fix';
admin.initializeApp({ projectId });
const db = admin.firestore();
const api = require('../../functions/index.js');
let env, service, store, writeSafety, saveStatus, calls = 0, failPiece = 0, piecesWritten = 0;
let pieceHook;
const generated = fs.mkdtempSync(path.join(os.tmpdir(), 'dluca-backup-size-'));
const results = [];
const entry = memo => ({ id: 'sample', date: '2026-10-22', type: 'expense', account: 'cash', amount: 123.45, memo });
const context = { auth: { uid: 'owner', token: { email: 'owner@example.test' } } };
const same = (a, b) => assert.equal(safety.signature(a), safety.signature(b));
async function reset() {
  await env.clearFirestore(); calls = 0; failPiece = 0; piecesWritten = 0;
  pieceHook = undefined;
  saveStatus.resetSaveStatus(); writeSafety.setWriteSession({ uid: 'owner', ready: true });
  for (const [path, value] of Object.entries({
    'user_roles/owner': { role: 'owner' }, 'user_roles/staff': { role: 'staff', employeeId: 'e1' },
    'app_data/employees': { items: [{ id: 'e1', firstName: 'Sample', attendanceKey: 'Sample', rate: 60 }] },
    'app_data/maintenance': { active: false },
    'app_data/staffRecords__meta': { total: 0, chunkCount: 0 },
    'app_data/transactions__meta': { total: 0, chunkCount: 0 },
    'app_data/lineItems__meta': { total: 0, chunkCount: 0 },
  })) await db.doc(path).set(value);
}
before(async () => {
  env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8189, rules: fs.readFileSync('firestore.rules', 'utf8') } });
  const compat = env.authenticatedContext('owner', { email: 'owner@example.test', email_verified: true }).firestore();
  global.__backupDb = compat._delegate || compat;
  global.__backupSdk = { ...sdk, setDoc: async (ref, value, ...rest) => {
    if (ref.path.startsWith('backups/') && value.payload !== undefined) {
      piecesWritten++;
      await pieceHook?.(piecesWritten);
      if (piecesWritten === failPiece) throw Error('isolated interrupted upload');
    }
    return sdk.setDoc(ref, value, ...rest);
  } };
  global.__backupCallable = (_functions, name) => async payload => {
    assert.equal(name, 'safeDataOperation'); calls++;
    return { data: await api.safeDataOperation.run(payload, context) };
  };
  global.FileList = class FileList {};
  const localImport = name => JSON.stringify(pathToFileURL(process.cwd() + '/src/lib/' + name + '.js').href);
  const serviceSource = fs.readFileSync('src/lib/backupService.js', 'utf8')
    .replace("import { firestoreDb, functions } from './firebase';", 'const firestoreDb=globalThis.__backupDb, functions={};')
    .replace("import { httpsCallable } from 'firebase/functions';", 'const httpsCallable=globalThis.__backupCallable;')
    .replace(/import \{ ([^}]+) \} from 'firebase\/firestore';/, 'const { $1 }=globalThis.__backupSdk;')
    .replace(/from '\.\/(saveStatus|backupSchema|backupCodec|writeSafety)'/g, (_match, name) => 'from ' + localImport(name));
  fs.writeFileSync(path.join(generated, 'backupService.mjs'), serviceSource);
  service = await import(pathToFileURL(path.join(generated, 'backupService.mjs')));
  const storeSource = fs.readFileSync('src/lib/recordStore.js', 'utf8')
    .replace("import { firestoreDb } from './firebase';", 'const firestoreDb=globalThis.__backupDb;')
    .replace(/import \{ ([^}]+) \} from 'firebase\/firestore';/, 'const { $1 }=globalThis.__backupSdk;')
    .replace(/from '\.\/(writeSafety|safeMerge)'/g, (_match, name) => 'from ' + localImport(name));
  fs.writeFileSync(path.join(generated, 'recordStore.mjs'), storeSource);
  store = await import(pathToFileURL(path.join(generated, 'recordStore.mjs')));
  writeSafety = await import(pathToFileURL(process.cwd() + '/src/lib/writeSafety.js'));
  saveStatus = await import(pathToFileURL(process.cwd() + '/src/lib/saveStatus.js'));
});
after(async () => {
  await env.cleanup(); await admin.app().delete();
  fs.rmSync(generated, { recursive: true, force: true });
  fs.mkdirSync('tests/emulator/results', { recursive: true });
  fs.writeFileSync('tests/emulator/results/backup-size.json', JSON.stringify({ projectId, productionWrites: 0, checks: results }, null, 2));
});
function check(name, fn, options = {}) {
  test(name, { timeout: 180000, ...options }, async () => { await reset(); await fn(); results.push({ name, passed: true }); });
}
async function cloudBackup() { return (await service.saveBackupToCloud()).backupId; }
async function documentData() { return (await db.doc('ledgerEntries/sample').get()).data(); }
async function sectionDocs(id, section) {
  const info = (await db.doc('backups/' + id).get()).data().sections[section];
  const refs = Array.from({ length: info.chunks }, (_, i) => db.doc(`backups/${id}__${section}__${i}`));
  return { info, refs, docs: await db.getAll(...refs) };
}

check('normal 300 KB client save can back up, download and restore with its timestamp intact', async () => {
  await store.putRecord('ledgerEntries', entry('x'.repeat(300000)));
  const original = await documentData(), id = await cloudBackup();
  const backup = await service.loadCloudBackup(id);
  assert.equal(backup.version, 4); assert.equal(backup.data.ledgerEntries[0].memo, original.memo);
  assert.equal(backup.data.ledgerEntries[0]._writeAt.nanoseconds, original._writeAt.nanoseconds);
  await db.doc('ledgerEntries/sample').update({ amount: 999, memo: 'later edit' });
  const result = await service.restoreFromCloudBackup(id);
  same(await documentData(), original);
  assert.equal((await safety.loadBackup(db, result.safetyBackupId)).ledgerEntries[0].amount, 999);
});
check('near-limit record with JSON escapes spans pieces without changing any content', async () => {
  const memo = '"\\\n'.repeat(310000);
  await store.putRecord('ledgerEntries', entry(memo));
  const id = await cloudBackup(), { info, docs } = await sectionDocs(id, 'ledgerEntries');
  assert.ok(info.chunks > 4); assert.ok(docs.every(doc => Buffer.byteLength(doc.data().payload) <= 250000));
  assert.equal((await safety.loadBackup(db, id)).ledgerEntries[0].memo, memo);
  await service.restoreFromCloudBackup(id); assert.equal((await documentData()).memo, memo);
});
check('v4 file round-trip preserves nested Firestore timestamps, bytes, geopoints and references', async () => {
  await db.doc('ledgerEntries/sample').set({ ...entry('😀é漢字'.repeat(50000)), at: new admin.firestore.Timestamp(1792620000, 123456789), bytes: Buffer.from([0, 1, 255]), location: new admin.firestore.GeoPoint(14.6, 120.98), related: db.doc('stockItems/sample') });
  // Compare against the value actually stored by Firestore (microsecond precision).
  const original = await documentData();
  const id = await cloudBackup(), backup = await service.loadCloudBackup(id);
  const file = await service.createBackupFile(backup.data), text = JSON.stringify(file);
  await db.doc('ledgerEntries/sample').update({ memo: 'changed' });
  await service.importBackup([{ name: 'sample-v4.json', text: async () => text }]);
  const restored = await documentData();
  assert.equal(restored.memo, original.memo); assert.ok(restored.at.isEqual(original.at));
  assert.deepEqual(restored.bytes, original.bytes); assert.ok(restored.location.isEqual(original.location));
  assert.equal(restored.related.path, original.related.path);
});
check('missing piece blocks browser and server restore before any live record changes', async () => {
  await db.doc('ledgerEntries/sample').set(entry('x'.repeat(300000)));
  const original = await documentData(), id = await cloudBackup();
  const { refs } = await sectionDocs(id, 'ledgerEntries'); await refs[1].delete();
  await assert.rejects(service.loadCloudBackup(id), /incomplete/);
  await assert.rejects(service.restoreFromCloudBackup(id), /Incomplete/);
  same(await documentData(), original); assert.equal((await db.doc('app_data/maintenance').get()).data().active, false);
});
check('same-length corruption and unsupported encoding fail integrity checks before restore', async () => {
  await db.doc('ledgerEntries/sample').set(entry('x'.repeat(300000)));
  const original = await documentData(), id = await cloudBackup(), { docs, refs } = await sectionDocs(id, 'ledgerEntries');
  await refs[0].set({ payload: docs[0].data().payload.replace('xxxx', 'yyyy') });
  await assert.rejects(service.loadCloudBackup(id), /verification/);
  await assert.rejects(service.restoreFromCloudBackup(id), /verification/); same(await documentData(), original);
  const index = (await db.doc('backups/' + id).get()).data(); index.sections.ledgerEntries.encoding = 'future';
  await db.doc('backups/' + id).set(index);
  await assert.rejects(service.restoreFromCloudBackup(id), /manifest/); same(await documentData(), original);
});
check('tampered local file is rejected before staging or calling the restore function', async () => {
  await db.doc('ledgerEntries/sample').set(entry('original'));
  const file = await service.createBackupFile({ ledgerEntries: [entry('file data')] });
  file.payload[1][0][1][1][0][1].find(([key]) => key === 'memo')[1] = 'tampered';
  const before = await db.collection('backups').get();
  await assert.rejects(service.importBackup([{ name: 'bad.json', text: async () => JSON.stringify(file) }]), /verification/);
  assert.equal(calls, 0); assert.equal((await db.collection('backups').get()).size, before.size);
  assert.equal((await documentData()).memo, 'original');
});
check('interrupted file upload publishes no backup index, keeps live data, and can be retried', async () => {
  await db.doc('ledgerEntries/sample').set(entry('current'));
  const file = await service.createBackupFile({ ledgerEntries: [entry('x'.repeat(300000))] });
  const input = [{ name: 'large.json', text: async () => JSON.stringify(file) }]; failPiece = 2;
  await assert.rejects(service.importBackup(input), /interrupted upload/);
  assert.equal(calls, 0); assert.equal((await documentData()).memo, 'current');
  assert.ok((await db.collection('backups').get()).docs.every(doc => doc.id.includes('__')));
  failPiece = 0; await service.importBackup(input); assert.equal((await documentData()).memo.length, 300000);
});
check('v3 cloud backups and downloaded v3 files remain restorable', async () => {
  await db.doc('ledgerEntries/sample').set(entry('current'));
  const rows = [entry('legacy')];
  await db.doc('backups/legacy-v3__ledgerEntries__0').set({ items: rows });
  await db.doc('backups/legacy-v3').set({ version: 3, sections: { ledgerEntries: { chunks: 1, count: 1, hash: safety.signature(rows) } } });
  assert.equal((await service.loadCloudBackup('legacy-v3')).data.ledgerEntries[0].memo, 'legacy');
  await service.restoreFromCloudBackup('legacy-v3'); assert.equal((await documentData()).memo, 'legacy');
  const text = JSON.stringify({ version: 3, data: { ledgerEntries: [entry('legacy file')] } });
  await service.importBackup([{ name: 'v3.json', text: async () => text }]); assert.equal((await documentData()).memo, 'legacy file');
});
check('the entire file upload is pending and a changed login cannot publish its index or restore', async () => {
  await db.doc('ledgerEntries/sample').set(entry('current'));
  const file = await service.createBackupFile({ ledgerEntries: [entry('x'.repeat(300000))] });
  let started, release;
  const waiting = new Promise(resolve => { started = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  pieceHook = async count => { if (count === 1) { started(); await gate; } };
  const operation = service.importBackup([{ name: 'large.json', text: async () => JSON.stringify(file) }]);
  await waiting; assert.equal(saveStatus.getSaveStatus().pending, true);
  writeSafety.setWriteSession({ uid: 'other-owner', ready: true }); release();
  await assert.rejects(operation, /cancelled/);
  assert.equal(calls, 0); assert.equal((await documentData()).memo, 'current');
  assert.ok((await db.collection('backups').get()).docs.every(doc => doc.id.includes('__')));
  assert.equal(saveStatus.getSaveStatus().pending, false);
});
check('offline during file staging keeps current data and cannot publish a backup index', async () => {
  await db.doc('ledgerEntries/sample').set(entry('current'));
  const file = await service.createBackupFile({ ledgerEntries: [entry('x'.repeat(300000))] });
  const previousNavigator = Object.getOwnPropertyDescriptor(global, 'navigator');
  pieceHook = async count => { if (count === 1) Object.defineProperty(global, 'navigator', { configurable: true, value: { onLine: false } }); };
  try { await assert.rejects(service.importBackup([{ name: 'large.json', text: async () => JSON.stringify(file) }]), /offline/); }
  finally { if (previousNavigator) Object.defineProperty(global, 'navigator', previousNavigator); else delete global.navigator; }
  assert.equal(calls, 0); assert.equal((await documentData()).memo, 'current');
  assert.ok((await db.collection('backups').get()).docs.every(doc => doc.id.includes('__')));
});
check('failure before atomic commit retains current records and a readable v4 safety backup', async () => {
  await db.doc('ledgerEntries/sample').set(entry('x'.repeat(300000))); const id = await cloudBackup();
  await db.doc('ledgerEntries/sample').update({ amount: 999 }); const original = await documentData();
  await assert.rejects(safety.restore(db, 'owner', id, { beforeCommit: () => { throw Error('isolated interruption'); } }), /interruption/);
  same(await documentData(), original); assert.equal((await db.doc('app_data/maintenance').get()).data().active, false);
  const safetyIndexes = (await db.collection('backups').where('safety', '==', true).get()).docs;
  assert.ok(safetyIndexes.length); assert.equal((await safety.loadBackup(db, safetyIndexes[0].id)).ledgerEntries[0].amount, 999);
});
check('Firestore-oversized restore rejects atomically without replacing a valid record', async () => {
  await db.doc('ledgerEntries/sample').set(entry('current')); const original = await documentData();
  const file = await service.createBackupFile({ ledgerEntries: [entry('x'.repeat(1100000))] });
  await assert.rejects(service.importBackup([{ name: 'over-platform-limit.json', text: async () => JSON.stringify(file) }]));
  same(await documentData(), original); assert.equal((await db.doc('app_data/maintenance').get()).data().active, false);
});
check('large attendance row restores into a staged generation and its employee mirror', async () => {
  const row = { staff: 'Sample', inDate: '2026-10-22', inTime: '12:00 PM', outTime: '9:00 PM', note: 'x'.repeat(500000) };
  await db.doc('app_data/staffRecords__g_large__chunk_0').set({ items: [row] });
  await db.doc('app_data/staffRecords__meta').set({ total: 1, chunkCount: 1, generation: 'large' });
  const id = await cloudBackup(); await service.restoreFromCloudBackup(id);
  assert.deepEqual((await safety.readCore(db, 'staffRecords')).items, [row]);
  assert.deepEqual((await db.doc('app_data/attendance_e1').get()).data().items, [row]);
});
check('scheduled backup entry point also creates a complete readable v4 backup', async () => {
  await db.doc('ledgerEntries/sample').set(entry('x'.repeat(300000)));
  await api.scheduledDailyBackup.run({});
  const indexes = (await db.collection('backups').where('auto', '==', true).get()).docs;
  assert.equal(indexes.length, 1); assert.equal(indexes[0].data().version, 4);
  assert.equal(Object.keys((await safety.loadBackup(db, indexes[0].id))).length, 19);
  assert.equal((await db.doc('app_data/maintenance').get()).data().active, false);
});
check('failed scheduled backup keeps the last complete backup and releases its lock', async () => {
  await db.doc('ledgerEntries/sample').set(entry('current'));
  const previous = await cloudBackup();
  await db.doc('app_data/lineItems__meta').delete(); // Simulate an incomplete source, in this demo only.
  await assert.rejects(api.scheduledDailyBackup.run({}), /Missing current/);
  assert.ok((await db.doc('backups/' + previous).get()).exists);
  assert.equal((await safety.loadBackup(db, previous)).ledgerEntries[0].memo, 'current');
  assert.equal((await documentData()).memo, 'current');
  assert.equal((await db.doc('app_data/maintenance').get()).data().active, false);
  const indexes = (await db.collection('backups').get()).docs.filter(doc => !doc.id.includes('__'));
  assert.deepEqual(indexes.map(doc => doc.id), [previous]);
});
check('backup permissions and immutable pieces remain owner-only', async () => {
  await assert.rejects(api.safeDataOperation.run({ action: 'backup' }, {}), /Sign in/);
  for (const uid of ['staff', 'uninvited']) await assert.rejects(api.safeDataOperation.run({ action: 'backup' }, { auth: { uid } }), /Owner access/);
  const staff = env.authenticatedContext('staff').firestore();
  await assertFails(sdk.setDoc(sdk.doc(staff, 'backups/attempt'), { version: 4 }));
  await db.doc('ledgerEntries/sample').set(entry('current')); const id = await cloudBackup();
  await assertFails(sdk.setDoc(sdk.doc(global.__backupDb, `backups/${id}__ledgerEntries__0`), { payload: 'replacement' }));
});

check('fresh v4 backup of every current section uploads and restores with identical typed data', async () => {
  const file = JSON.parse(fs.readFileSync(process.env.DLUCA_BACKUP_V4_FIXTURE, 'utf8'));
  const expected = await service.extractSectionsFromFile(file);
  await service.importBackup([{ name: 'fresh-verified-v4.json', text: async () => JSON.stringify(file) }]);
  const id = await cloudBackup(), restored = await service.loadCloudBackup(id);
  const ordered = (key, rows) => ['employees', 'staffRecords', 'transactions', 'lineItems'].includes(key) ? rows : [...rows].sort((a, b) => a.id.localeCompare(b.id));
  for (const key of Object.keys(expected)) assert.equal(JSON.stringify(codec.encodeBackupValue(ordered(key, restored.data[key]), { Timestamp: sdk.Timestamp, GeoPoint: sdk.GeoPoint, Bytes: sdk.Bytes, DocumentReference: sdk.DocumentReference, referencePath: ref => ref.path })), JSON.stringify(codec.encodeBackupValue(ordered(key, expected[key]), { Timestamp: sdk.Timestamp, GeoPoint: sdk.GeoPoint, Bytes: sdk.Bytes, DocumentReference: sdk.DocumentReference, referencePath: ref => ref.path })), key);
  assert.equal(Object.keys(restored.data).length, 19);
}, { skip: !process.env.DLUCA_BACKUP_V4_FIXTURE });
