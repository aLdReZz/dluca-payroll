// Runs exclusively against demo-dluca-all-fixes on the local emulator.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('/tmp/dluca-security-test/node_modules/@firebase/rules-unit-testing');
const sdk = require('/tmp/dluca-security-test/node_modules/firebase/firestore');
const admin = require('../../functions/node_modules/firebase-admin');
const safety = require('../../functions/dataSafety.cjs');
const projectId = 'demo-dluca-all-fixes';
if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIRESTORE_EMULATOR_HOST.startsWith('127.0.0.1:')) throw Error('Local emulator required.');
admin.initializeApp({ projectId });
const db = admin.firestore();
let env, client, store, setWriteSession;
const results = [];
async function seed(values) { for (const [path, data] of Object.entries(values)) await db.doc(path).set(data); }
async function reset() {
 await env.clearFirestore();
 await seed({ 'user_roles/owner': { role: 'owner' }, 'user_roles/staff': { role: 'staff', employeeId: 'e1' },
 'app_data/employees': { items: [{ id: 'e1', firstName: 'Sample Employee', mobile: 'old', rate: 50 }] },
 'app_data/staffRecords__meta': { chunkCount: 0, total: 0 },
 'app_data/transactions__meta': { chunkCount: 1, total: 1 },
 'app_data/transactions__chunk_0': { items: [{ id: 'original', total: 100, date: '2026-10-01' }] },
 'app_data/lineItems__meta': { chunkCount: 0, total: 0 },
 'stockItems/item': { id: 'item', name: 'Sample', currentStock: 10 },
 'ledgerEntries/entry': { id: 'entry', date: '2026-10-01', account: 'cash', type: 'income', amount: 200, description: 'old' } });
 setWriteSession({ uid: 'owner', ready: true });
}
async function staged(id, transactions, lineItems = []) {
 await seed({ [`import_staging/${id}__0`]: { uid: 'owner', section: 'transactions', items: transactions }, [`import_staging/${id}__1`]: { uid: 'owner', section: 'lineItems', items: lineItems } });
 return { importId: id, chunks: 2 };
}
const sale = id => ({ id, total: 25, date: '20 Oct 2026' });
const item = txId => ({ txId, quantity: 1, grossPrice: 25, item: 'Sample dish', date: '20 Oct 2026' });
before(async () => {
 env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8189, rules: fs.readFileSync('firestore.rules', 'utf8') } });
 client = env.authenticatedContext('owner', { email: 'owner@example.test', email_verified: true }).firestore();
 global.__safeSdk = sdk; global.__safeDb = client;
 const source = fs.readFileSync('src/lib/recordStore.js', 'utf8')
  .replace("import { firestoreDb } from './firebase';", 'const firestoreDb = globalThis.__safeDb;')
  .replace(/import \{ ([^}]+) \} from 'firebase\/firestore';/, 'const { $1 } = globalThis.__safeSdk;')
  .replace("from './writeSafety'", 'from ' + JSON.stringify(pathToFileURL(process.cwd() + '/src/lib/writeSafety.js').href))
  .replace("from './safeMerge'", 'from ' + JSON.stringify(pathToFileURL(process.cwd() + '/src/lib/safeMerge.js').href));
 store = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
 ({ setWriteSession } = await import(pathToFileURL(process.cwd() + '/src/lib/writeSafety.js')));
});
after(async () => { await env.cleanup(); await admin.app().delete(); fs.mkdirSync('tests/emulator/results', { recursive: true }); fs.writeFileSync('tests/emulator/results/summary.json', JSON.stringify({ projectId, productionWrites: 0, checks: results }, null, 2)); });
function check(name, fn) { test(name, { timeout: 120000 }, async () => { await reset(); await fn(); results.push({ name, passed: true }); }); }
check('anonymous and new-email sessions cannot read or replace restaurant data', async () => {
 const anonymous = env.unauthenticatedContext().firestore(), fresh = env.authenticatedContext('new-email', { email: 'new@example.test', email_verified: true }).firestore();
 for (const c of [anonymous, fresh]) { await assertFails(sdk.getDoc(sdk.doc(c, 'app_data/employees'))); await assertFails(sdk.setDoc(sdk.doc(c, 'ledgerEntries/entry'), { amount: 0 })); }
 await assertFails(sdk.setDoc(sdk.doc(fresh, 'user_roles/new-email'), { role: 'owner' }));
 assert.equal((await db.doc('ledgerEntries/entry').get()).data().amount, 200);
});
check('old-client full overwrites and legacy POS manifests are rejected', async () => {
 await assertFails(sdk.setDoc(sdk.doc(client, 'ledgerEntries/entry'), { id: 'entry', amount: 100 }));
 await assertFails(sdk.setDoc(sdk.doc(client, 'app_data/transactions__meta'), { total: 0, chunkCount: 0 }));
 await assertFails(sdk.setDoc(sdk.doc(client, 'app_data/transactions__chunk_0'), { items: [] }));
 await assertFails(sdk.setDoc(sdk.doc(client, 'app_data/employees'), { items: [] }));
});
check('concurrent imports preserve both sales and their line items', async () => {
 const a = await staged('import-concurrent-A', [sale('A')], [item('A')]), b = await staged('import-concurrent-B', [sale('B')], [item('B')]);
 await Promise.all([safety.importSales(db, 'owner', a), safety.importSales(db, 'owner', b)]);
 assert.deepEqual((await safety.readCore(db, 'transactions')).items.map(x => x.id).sort(), ['A', 'B', 'original']);
 assert.equal((await safety.readCore(db, 'lineItems')).items.length, 2);
});
check('failed import staging leaves canonical sales and line-item manifests untouched', async () => {
 const data = await staged('import-stage-failure', [sale('A')], [item('A')]);
 const before = (await db.doc('app_data/transactions__meta').get()).data();
 const broken = { ...db, doc: path => path.includes('lineItems__g_') ? { create: async () => { throw Error('injected staging failure'); } } : db.doc(path) };
 await assert.rejects(safety.importSales(broken, 'owner', data), /injected/);
 assert.deepEqual((await db.doc('app_data/transactions__meta').get()).data(), before);
 assert.equal((await safety.readCore(db, 'transactions')).items.length, 1);
});
check('retry repairs an older half-import and keeps legitimate duplicate detail lines', async () => {
 const incoming = await staged('import-repair-retry', [sale('original')], [item('original'), item('original')]);
 const first = await safety.importSales(db, 'owner', incoming); assert.equal(first.imported, 0); assert.equal(first.repairedLineItems, 2);
 const retry = await safety.importSales(db, 'owner', incoming); assert.equal(retry.repairedLineItems, 0); assert.equal((await safety.readCore(db, 'lineItems')).items.length, 2);
});
check('concurrent stock additions keep both logs and the correct count', async () => {
 await Promise.all([store.changeStock({ id: 'logA', stockItemId: 'item', quantity: 5, type: 'in' }), store.changeStock({ id: 'logB', stockItemId: 'item', quantity: 7, type: 'in' })]);
 assert.equal((await db.doc('stockItems/item').get()).data().currentStock, 22); assert.equal((await db.collection('stockLogs').get()).size, 2);
 await store.changeStock({ id: 'logA', stockItemId: 'item', quantity: 5, type: 'in' }); assert.equal((await db.doc('stockItems/item').get()).data().currentStock, 22);
});
check('invalid stock changes and double reversals cannot change quantities', async () => {
 await assert.rejects(store.changeStock({ id: 'bad', stockItemId: 'item', quantity: 50, type: 'out' }), /negative/);
 await store.changeStock({ id: 'valid', stockItemId: 'item', quantity: 5, type: 'in' });
 await store.changeStock({ id: 'valid' }, true); assert.equal((await db.doc('stockItems/item').get()).data().currentStock, 10);
 await assert.rejects(store.changeStock({ id: 'valid' }, true), /adjustment/);
 assert.equal((await db.doc('stockItems/item').get()).data().currentStock, 10);
 await store.changeStock({ id: 'absolute', stockItemId: 'item', quantity: 11, type: 'adjust' });
 await assert.rejects(store.changeStock({ id: 'absolute' }, true), /adjustment/);
});
check('memo-only edit preserves another device’s amount correction', async () => {
 const current = (await db.doc('ledgerEntries/entry').get()).data(), base = { ...current, amount: 100 };
 await store.patchRecord('ledgerEntries', base, { description: 'corrected memo' });
 const saved = (await db.doc('ledgerEntries/entry').get()).data(); assert.equal(saved.amount, 200); assert.equal(saved.description, 'corrected memo');
});
check('same-field conflict and edits to deleted records stop without replacement', async () => {
 const current = (await db.doc('ledgerEntries/entry').get()).data(), base = { ...current, amount: 100 };
 await assert.rejects(store.patchRecord('ledgerEntries', base, { amount: 300 }), /changed/);
 await db.doc('ledgerEntries/entry').delete();
 await assert.rejects(store.patchRecord('ledgerEntries', current, { description: 'try resurrection' }), /deleted/);
 assert.equal((await db.doc('ledgerEntries/entry').get()).exists, false);
});
check('manual SC minutes and payslip snapshots persist across independent reads', async () => {
 const minutes = { id: '2026-10-20', date: '2026-10-20', minutes: { 'Sample Employee': 480 } };
 await store.putRecord('scManualMinutes', minutes);
 await store.putRecord('publishedPayslips', { id: 'e1-period', employeeId: 'e1', start: '2026-10-01', end: '2026-10-15', ep: { emp: { id: 'e1' }, netSalary: 500, scTotal: 50 } });
 const staff = env.authenticatedContext('staff').firestore();
 assert.equal((await sdk.getDocFromServer(sdk.doc(staff, 'publishedPayslips/e1-period'))).data().ep.scTotal, 50);
 await assertFails(sdk.setDoc(sdk.doc(staff, 'publishedPayslips/e1-period'), { ep: { netSalary: 10000 }, _writeVersion: 2 }));
 await assertFails(sdk.getDoc(sdk.doc(staff, 'scManualMinutes/2026-10-20')));
 assert.equal((await db.doc('scManualMinutes/2026-10-20').get()).data().minutes['Sample Employee'], 480);
 const backupId = await safety.backupCurrent(db); const data = await safety.loadBackup(db, backupId); assert.equal(data.scManualMinutes.length, 1); assert.equal(data.publishedPayslips.length, 1);
});
check('restore lock blocks another owner and cannot be disabled by the client', async () => {
 await safety.lock(db, 'sample-lock', 'owner');
 await assert.rejects(store.putRecord('expenses', { id: 'blocked', amount: 10 }), /progress/);
 await assertFails(sdk.setDoc(sdk.doc(client, 'app_data/maintenance'), { active: false }));
 await safety.unlock(db, 'sample-lock', 'test finished');
 await store.putRecord('expenses', { id: 'allowed', amount: 10 });
});
check('malformed and incomplete backup restores cannot touch current data', async () => {
 await seed({ 'backups/malformed': { version: 3, sections: { ledgerEntries: { count: 1, chunks: 1 } } }, 'backups/malformed__ledgerEntries__0': { items: [{ id: 'bad', amount: 'not money' }] } });
 await assert.rejects(safety.restore(db, 'owner', 'malformed'), /Invalid/);
 assert.equal((await db.doc('ledgerEntries/entry').get()).data().amount, 200);
 await db.doc('backups/malformed__ledgerEntries__0').delete(); await assert.rejects(safety.restore(db, 'owner', 'malformed'), /Incomplete/);
 assert.equal((await db.doc('app_data/maintenance').get()).exists, false);
});
check('interrupted 401-row restore leaves every current row and creates a verified safety backup', async () => {
 const writer = db.bulkWriter(); for (let i = 0; i < 401; i++) writer.set(db.doc(`ledgerEntries/old-${i}`), { id: `old-${i}`, amount: 10, date: '2026-10-01', type: 'expense', account: 'cash' }); await writer.close();
 const backupId = await safety.backupCurrent(db);
 const before = safety.signature((await db.collection('ledgerEntries').get()).docs.map(d => d.data()));
 await assert.rejects(safety.restore(db, 'owner', backupId, { beforeCommit: () => { throw Error('injected final commit interruption'); } }), /injected/);
 assert.equal(safety.signature((await db.collection('ledgerEntries').get()).docs.map(d => d.data())), before);
 assert.equal((await db.doc('app_data/maintenance').get()).data().active, false);
});
check('atomic restore publishes more than 500 records and a coherent sales generation', async () => {
 const writer = db.bulkWriter(); for (let i = 0; i < 750; i++) writer.set(db.doc(`ledgerEntries/old-${i}`), { id: `old-${i}`, amount: 10, date: '2026-10-01', type: 'expense', account: 'cash' }); await writer.close();
 const backupId = await safety.backupCurrent(db);
 await db.doc('ledgerEntries/entry').update({ amount: 999 });
 const result = await safety.restore(db, 'owner', backupId); assert.equal(result.success, true); assert.ok(result.safetyBackupId);
 assert.equal((await db.collection('ledgerEntries').get()).size, 751); assert.equal((await db.doc('ledgerEntries/entry').get()).data().amount, 200);
 assert.equal((await safety.readCore(db, 'transactions')).items.length, 1);
 const safetyData = await safety.loadBackup(db, result.safetyBackupId); assert.equal(safetyData.ledgerEntries.find(row => row.id === 'entry').amount, 999);
});

check('staff can update only their own mobile and read only their own published payroll', async () => {
 const api = require('../../functions/index.js');
 const context = { auth: { uid: 'staff', token: { email: 'staff@example.test' } } };
 await assert.rejects(api.safeDataOperation.run({ action: 'backup' }, context), e => e.code === 'permission-denied');
 await assert.rejects(api.updateMyProfile.run({ mobile: '123', rate: 1000 }, context), e => e.code === 'invalid-argument');
 await api.updateMyProfile.run({ mobile: '123', originalMobile: 'old' }, context);
 const profile = await api.getMyProfile.run({ employeeId: 'someone-else' }, context);
 assert.equal(profile.employee.id, 'e1'); assert.equal(profile.employee.rate, 50); assert.equal(profile.employee.mobile, '123');
 await assert.rejects(api.updateMyProfile.run({ mobile: '456', originalMobile: 'old' }, context), /changed/);
 const staff = env.authenticatedContext('staff').firestore();
 await assertFails(sdk.getDoc(sdk.doc(staff, 'app_data/employees')));
 await seed({ 'publishedPayslips/other': { employeeId: 'e2', ep: { netSalary: 50 } } });
 await assertFails(sdk.getDoc(sdk.doc(staff, 'publishedPayslips/other')));
});
check('changed receipt details are rejected rather than duplicated', async () => {
 const first = await staged('import-original-details', [sale('A')], [item('A')]); await safety.importSales(db, 'owner', first);
 const changed = await staged('import-changed-details', [sale('A')], [{ ...item('A'), quantity: 2 }]);
 await assert.rejects(safety.importSales(db, 'owner', changed), /different detail/);
 assert.equal((await safety.readCore(db, 'lineItems')).items.length, 1);
});
check('current-size backup restores atomically without changing business data', async () => {
 const fs = require('node:fs');
 const fixtureFile = process.env.DLUCA_BACKUP_FIXTURE || "/Users/carlsanchez/Documents/Codex/2026-10-14/time-x20/outputs/data-integrity-backup/before-all-fixes-2026-10-20/app-backup.json";
 const data = JSON.parse(fs.readFileSync(fixtureFile, 'utf8')).data;
 const { CORE_BACKUP_KEYS, RECORD_BACKUP_KEYS, validateBackupSections } = require('../../functions/dataSchema.cjs');
 validateBackupSections(3, data);
 await env.clearFirestore(); await seed({ 'user_roles/owner': { role: 'owner' } });
 await db.doc('app_data/employees').set({ items: data.employees });
 for (const key of CORE_BACKUP_KEYS.filter(k => k !== 'employees')) {
  const meta = await safety.stageCore(db, key, data[key], 'current-size-fixture'); await db.doc(`app_data/${key}__meta`).set(meta);
 }
 const writer = db.bulkWriter(); for (const key of RECORD_BACKUP_KEYS) for (const row of data[key]) writer.set(db.doc(`${key}/${row.id}`), row); await writer.close();
 const backupId = await safety.backupCurrent(db);
 const result = await safety.restore(db, 'owner', backupId);
 assert.equal(result.success, true);
 const restored = await safety.loadBackup(db, await safety.backupCurrent(db));
 for (const key of Object.keys(data)) {
  const order = rows => [...rows].sort((a,b) => JSON.stringify(a.id ?? a).localeCompare(JSON.stringify(b.id ?? b)));
  assert.equal(safety.signature(order(restored[key])), safety.signature(order(data[key])), `Data mismatch in ${key}`);
 }
});
check('interrupted operations recover only after the worker timeout, without applying a backup', async () => {
 await safety.lock(db, 'recovery-sample', 'owner');
 await assert.rejects(safety.recoverInterrupted(db), /still be running/);
 await db.doc('app_data/maintenance').update({ startedAt: new Date(Date.now() - 13 * 60000).toISOString() });
 const before = (await db.doc('ledgerEntries/entry').get()).data();
 assert.equal((await safety.recoverInterrupted(db)).recovered, true);
 assert.deepEqual((await db.doc('ledgerEntries/entry').get()).data(), before);
 assert.equal((await db.doc('app_data/maintenance').get()).data().active, false);
});
