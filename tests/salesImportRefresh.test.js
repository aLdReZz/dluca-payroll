import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileImportedSales } from '../src/lib/salesImportRefresh.js';
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const snapshot = { transactions: [{ id: 'new-sale', total: 200 }], lineItems: [{ txId: 'new-sale', quantity: 2 }] };
function scenario() {
  const read = deferred(), updates = [];
  let current = true, revision = 1;
  let consumer = { transactions: [{ id: 'original-sale' }], lineItems: [{ txId: 'original-sale' }] };
  const work = reconcileImportedSales({ read: () => read.promise, isCurrent: () => current,
    getRevision: () => revision, publish: (next, canApply) => updates.push(() => { if (canApply()) consumer = next; }) });
  return { read, updates, work, get consumer() { return consumer; }, event: () => { revision++; }, cancel: () => { current = false; } };
}
test('coherent final import refresh remains valid when state application is deferred after promise completion', async () => {
  const test = scenario(); test.read.resolve(snapshot); await test.work;
  assert.equal(test.updates.length, 1); assert.equal(test.consumer.transactions[0].id, 'original-sale');
  test.updates[0](); assert.deepEqual(test.consumer, snapshot);
});
test('a newer device sales event during final import read prevents publishing the obsolete result', async () => {
  const test = scenario(); test.event(); test.read.resolve(snapshot); await test.work;
  assert.equal(test.updates.length, 0); assert.equal(test.consumer.transactions[0].id, 'original-sale');
});
test('a live event after scheduling but before React applies state invalidates both obsolete arrays', async () => {
  const test = scenario(); test.read.resolve(snapshot); await test.work; test.event(); test.updates[0]();
  assert.equal(test.consumer.transactions[0].id, 'original-sale'); assert.equal(test.consumer.lineItems[0].txId, 'original-sale');
});
test('route/account cancellation during read leaves consumer state unchanged', async () => {
  const test = scenario(); test.cancel(); test.read.resolve(snapshot); await test.work;
  assert.equal(test.updates.length, 0);
});
test('route/account cancellation after scheduling cannot repopulate released history', async () => {
  const test = scenario(); test.read.resolve(snapshot); await test.work; test.cancel(); test.updates[0]();
  assert.equal(test.consumer.transactions[0].id, 'original-sale');
});
test('a cancelled read failure is ignored but a current failed verification rejects', async () => {
  const old = scenario(); old.cancel(); old.read.reject(Error('old session failure')); await old.work;
  const current = scenario(); current.read.reject(Error('current failure')); await assert.rejects(current.work, /current failure/);
});
test('no final history read starts for a cancelled account/route and a superseded null result is not published', async () => {
  let reads = 0;
  await reconcileImportedSales({ read: () => { reads++; }, isCurrent: () => false, getRevision: () => 1, publish: () => assert.fail() });
  assert.equal(reads, 0);
  await reconcileImportedSales({ read: async () => null, isCurrent: () => true, getRevision: () => 1, publish: () => assert.fail() });
});
