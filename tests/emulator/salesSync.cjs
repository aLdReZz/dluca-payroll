// Actual production sales read/listener wrappers and server import, local only.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { initializeTestEnvironment } = require('/tmp/dluca-security-test/node_modules/@firebase/rules-unit-testing');
const sdk = require('/tmp/dluca-security-test/node_modules/firebase/firestore');
const admin = require('../../functions/node_modules/firebase-admin');
const safety = require('../../functions/dataSafety.cjs');
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8189') throw Error('Local emulator required.');
const projectId = 'demo-dluca-sales-freshness';
const app = admin.initializeApp({ projectId }, 'sales-freshness-tests'), db = app.firestore();
let env, client, service, active = 0, writes = 0, sequence = 0;
const stops = new Set(), clients = new Set();
const sale = id => ({ id, total: 120, serviceAmount: 10, date: '20 Oct 2026' });
const detail = txId => ({ txId, quantity: 2, grossPrice: 60, item: 'Sample dish', date: '20 Oct 2026' });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check) { for (let i = 0; i < 100; i++) { if (check()) return; await pause(50); } throw Error('Expected listener state did not arrive.'); }
async function reset() {
  for (const stop of stops) stop(); stops.clear();
  await sdk.enableNetwork(client);
  await env.clearFirestore();
  for (const [path, value] of Object.entries({
    'user_roles/owner': { role: 'owner' }, 'user_roles/staff': { role: 'staff', employeeId: 'e1' },
    'app_data/transactions__meta': { total: 1, chunkCount: 1 },
    'app_data/transactions__chunk_0': { items: [sale('original')] },
    'app_data/lineItems__meta': { total: 1, chunkCount: 1 },
    'app_data/lineItems__chunk_0': { items: [detail('original')] },
  })) await db.doc(path).set(value);
  writes = 0;
}
async function loadService(ownerDb) {
  clients.add(ownerDb);
  global.__salesEmulatorDb = ownerDb;
  global.__salesEmulatorSdk = { ...sdk,
    setDoc: (...args) => { writes++; return sdk.setDoc(...args); },
    onSnapshot: (...args) => { active++; let open = true; const stop = sdk.onSnapshot(...args); return () => { if (open) { open = false; active--; stop(); } }; },
  };
  const source = fs.readFileSync('src/lib/firestoreService.js', 'utf8')
    .replace("import { firestoreDb, functions } from './firebase';", 'const firestoreDb = globalThis.__salesEmulatorDb, functions = {};')
    .replace("import { httpsCallable } from 'firebase/functions';", 'const httpsCallable = () => { throw new Error("No callable transport is used by these read-only wrappers"); };')
    .replace("import { readWriteLock } from './recordStore';", 'const readWriteLock = () => { throw new Error("No client writes are used by these wrappers"); };')
    .replace("from './writeSafety'", 'from ' + JSON.stringify(pathToFileURL(process.cwd() + '/src/lib/writeSafety.js').href))
    .replace("from './salesSync.js'", 'from ' + JSON.stringify(pathToFileURL(process.cwd() + '/src/lib/salesSync.js').href))
    .replace("from './historyWindows'", 'from ' + JSON.stringify(pathToFileURL(process.cwd() + '/src/lib/historyWindows.js').href))
    .replace(/import \{ ([^}]+) \} from 'firebase\/firestore';/, 'const { $1 } = globalThis.__salesEmulatorSdk;');
  return import('data:text/javascript;base64,' + Buffer.from(source + '\n// client ' + sequence++).toString('base64'));
}
function watch(current = service) {
  const values = [], errors = []; let loads = 0;
  const stop = current.subscribeVerifiedSales({ onData: value => values.push(value), onError: error => errors.push(error), onLoading: () => { loads++; } });
  stops.add(stop); return { values, errors, stop, loads: () => loads };
}
before(async () => {
  env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8189, rules: fs.readFileSync('firestore.rules', 'utf8') } });
  client = env.authenticatedContext('owner', { email: 'owner@example.test', email_verified: true }).firestore();
  service = await loadService(client);
});
after(async () => {
  for (const stop of stops) stop();
  await Promise.all([...clients].map(current => sdk.terminate(current._delegate || current)));
  await env?.cleanup();
  // Close the Admin SDK transport directly. Deleting its app after terminating
  // the same Firestore transport a second time can leave this test process open.
  await db.terminate();
  console.log("Sales SDK cleanup completed; active app listeners:", active);
});

test('actual owner SDK reads matching legacy pair and client wrappers perform zero writes', { timeout: 15000 }, async () => {
  await reset();
  const result = await service.readVerifiedSalesSnapshot();
  assert.deepEqual(result.transactions, [sale('original')]); assert.deepEqual(result.lineItems, [detail('original')]);
  assert.equal(writes, 0);
});

test('actual metadata listeners refresh a second device after unchanged server import publishes both generations', { timeout: 15000 }, async () => {
  await reset(); const w = watch(); await until(() => w.values.length === 1);
  const id = 'cross-device-import-fixture';
  await db.doc(`import_staging/${id}__0`).set({ uid: 'owner', section: 'transactions', items: [sale('new')] });
  await db.doc(`import_staging/${id}__1`).set({ uid: 'owner', section: 'lineItems', items: [detail('new')] });
  const result = await safety.importSales(db, 'owner', { importId: id, chunks: 2 });
  assert.equal(result.imported, 1);
  await until(() => w.values.at(-1)?.transactions.length === 2);
  assert.deepEqual(w.values.at(-1).transactions.map(row => row.id), ['original', 'new']);
  assert.deepEqual(w.values.at(-1).lineItems.map(row => row.txId), ['original', 'new']);
  assert.equal(w.values.at(-1).transactions.reduce((sum, row) => sum + row.total, 0), 240);
  assert.equal(w.values.at(-1).transactions.reduce((sum, row) => sum + row.serviceAmount, 0), 20);
  const tx = (await db.doc('app_data/transactions__meta').get()).data(), li = (await db.doc('app_data/lineItems__meta').get()).data();
  assert.equal(tx.generation, li.generation); assert.ok(w.loads() >= 2); assert.equal(w.errors.length, 0); assert.equal(writes, 0);
  w.stop(); assert.equal(active, 0);
});

test('actual missing generation chunk surfaces failure without publishing an empty or partial replacement', { timeout: 15000 }, async () => {
  await reset(); const w = watch(); await until(() => w.values.length === 1);
  const batch = db.batch();
  for (const key of ['transactions', 'lineItems']) batch.set(db.doc(`app_data/${key}__meta`), { generation: 'incomplete', total: 1, chunkCount: 1 });
  batch.set(db.doc('app_data/transactions__g_incomplete__chunk_0'), { items: [sale('partial')] });
  await batch.commit(); await until(() => w.errors.length > 0);
  assert.equal(w.values.length, 1); assert.equal(w.values[0].transactions[0].id, 'original'); assert.equal(writes, 0);
  w.stop();
});

test('actual server-only reader rejects offline and unauthorized staff/new-email/no-login access', { timeout: 15000 }, async () => {
  await reset(); await sdk.disableNetwork(client);
  await assert.rejects(service.readVerifiedSalesSnapshot(), error => error.code === 'unavailable');
  await sdk.enableNetwork(client); assert.equal((await service.readVerifiedSalesSnapshot()).transactions.length, 1);
  for (const context of [env.authenticatedContext('staff'), env.authenticatedContext('new-email'), env.unauthenticatedContext()]) {
    const restricted = await loadService(context.firestore());
    await assert.rejects(restricted.readVerifiedSalesSnapshot(), error => error.code === 'permission-denied');
  }
  assert.equal(writes, 0);
});

test('actual listener activation/disposal cycles leave zero live handles and no callbacks after leaving', { timeout: 15000 }, async () => {
  await reset();
  for (let i = 0; i < 3; i++) {
    const w = watch(); await until(() => w.values.length === 1); assert.equal(active, 2); w.stop(); w.stop(); assert.equal(active, 0);
    const before = w.values.length;
    const batch = db.batch(); for (const key of ['transactions', 'lineItems']) batch.update(db.doc(`app_data/${key}__meta`), { updatedAt: i + 1 });
    await batch.commit(); await pause(300); assert.equal(w.values.length, before); assert.equal(w.errors.length, 0);
  }
  assert.equal(writes, 0);
});
