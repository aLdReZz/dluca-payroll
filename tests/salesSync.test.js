import test from 'node:test';
import assert from 'node:assert/strict';
import { readSalesSnapshot, salesManifestSignature, watchSalesSnapshots } from '../src/lib/salesSync.js';

const meta = (generation = 'g1', total = 1, chunkCount = total ? 1 : 0) => ({ ...(generation == null ? {} : { generation }), total, chunkCount, updatedAt: 1 });
const tick = () => new Promise(resolve => setTimeout(resolve, 5));
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
function database(generation = 'g1') {
  const store = new Map();
  const publish = (gen, receipts = [{ id: 'sale-1', total: 120, serviceAmount: 10 }], details = [{ txId: 'sale-1', qty: 2, price: 60 }]) => {
    for (const [key, rows] of [['transactions', receipts], ['lineItems', details]]) {
      store.set(`${key}__meta`, meta(gen, rows.length));
      if (rows.length) store.set(gen ? `${key}__g_${gen}__chunk_0` : `${key}__chunk_0`, { items: structuredClone(rows) });
    }
  };
  publish(generation);
  return { store, publish, read: async key => structuredClone(store.get(key) ?? null) };
}
function watcher(readSnapshot) {
  const callbacks = new Map(), values = [], errors = [];
  let loads = 0, closed = 0;
  const stop = watchSalesSnapshots({
    subscribeMeta: (key, change, fail) => { callbacks.set(key, { change, fail }); return () => { closed++; }; },
    readSnapshot, onData: value => values.push(value), onError: error => errors.push(error), onLoading: () => { loads++; }, delay: 0,
  });
  return { stop, values, errors, callbacks, changed: (key, m) => callbacks.get(key).change(m), pair: m => { callbacks.get('transactions').change(m); callbacks.get('lineItems').change(m); }, loads: () => loads, closed: () => closed };
}

test('verified sales read preserves receipt/detail order and full totals without writing', async () => {
  const db = database();
  db.publish('g2', [{ id: '2', total: 15.1 }, { id: '1', total: 29.2 }], [{ txId: '2', total: 15.1 }, { txId: '1', total: 29.2 }]);
  const before = JSON.stringify([...db.store]);
  const result = await readSalesSnapshot(db.read);
  assert.deepEqual(result.transactions.map(row => row.id), ['2', '1']);
  assert.equal(result.transactions.reduce((sum, row) => sum + row.total, 0), 44.3);
  assert.deepEqual(result.lineItems.map(row => row.txId), ['2', '1']);
  assert.equal(JSON.stringify([...db.store]), before);
});

test('empty verified sale/detail generations are valid and require no chunk reads', async () => {
  const db = database(); db.publish('empty', [], []); const seen = [];
  const result = await readSalesSnapshot(async key => { seen.push(key); return db.read(key); });
  assert.deepEqual(result.transactions, []); assert.deepEqual(result.lineItems, []);
  assert.equal(seen.length, 4); assert.ok(seen.every(key => key.endsWith('__meta')));
});

test('legacy manifests without generations remain readable with a matching before/after revision', async () => {
  const db = database(null); const result = await readSalesSnapshot(db.read);
  assert.equal(result.transactions[0].id, 'sale-1'); assert.equal(result.lineItems[0].txId, 'sale-1');
});

test('a publication straddling the initial two manifest requests retries to one matching generation', async () => {
  const db = database(); let first = true;
  const result = await readSalesSnapshot(async key => {
    const value = await db.read(key);
    if (first && key === 'transactions__meta') { first = false; db.publish('g2', [{ id: 'new' }], [{ txId: 'new' }]); }
    return key === 'lineItems__meta' && !first ? db.read(key) : value;
  });
  assert.equal(result.transactions[0].id, 'new'); assert.equal(result.lineItems[0].txId, 'new');
});

test('a publication during chunk reads retries and never returns mixed or obsolete generations', async () => {
  const db = database(); let replaced = false;
  const result = await readSalesSnapshot(async key => {
    const value = await db.read(key);
    if (!replaced && key.includes('__chunk_')) { replaced = true; db.publish('g2', [{ id: 'new' }], [{ txId: 'new' }]); }
    return value;
  });
  assert.equal(result.transactions[0].id, 'new'); assert.equal(result.lineItems[0].txId, 'new');
});

test('legacy revision change during chunk reads retries to fresh rows', async () => {
  const db = database(null); let replaced = false;
  const result = await readSalesSnapshot(async key => {
    const value = await db.read(key);
    if (!replaced && key.includes('__chunk_')) { replaced = true; db.publish(null, [{ id: 'new' }], [{ txId: 'new' }]); for (const k of ['transactions__meta', 'lineItems__meta']) db.store.get(k).updatedAt = 2; }
    return value;
  });
  assert.equal(result.transactions[0].id, 'new'); assert.equal(result.lineItems[0].txId, 'new');
});

test('one missing generation and one present generation cannot be accepted as a pair', async () => {
  const db = database(); db.store.set('lineItems__meta', meta(null));
  await assert.rejects(readSalesSnapshot(db.read), /Sales changed/);
});

test('different generations and repeatedly changing manifests fail closed after bounded attempts', async () => {
  const db = database(); db.store.set('lineItems__meta', meta('other')); let reads = 0;
  await assert.rejects(readSalesSnapshot(async key => { reads++; return db.read(key); }), /Sales changed/);
  assert.equal(reads, 6);
});

test('missing, malformed and wrong-count chunks fail rather than replacing sales with empty arrays', async () => {
  for (const broken of [null, { items: {} }, { items: [] }, { items: [{ id: 'a' }, { id: 'b' }] }]) {
    const db = database(); db.store.set('transactions__g_g1__chunk_0', broken);
    await assert.rejects(readSalesSnapshot(db.read), /incomplete/);
  }
});

test('invalid or missing sales manifests are rejected before reading chunks', async () => {
  for (const broken of [null, {}, meta('g', -1), meta('g', 1, 0), meta('g', 0, 1), meta('g', 1, 2), meta('../g'), meta(''), meta(4), { ...meta(), chunkCount: 1.2 }]) {
    const db = database(); db.store.set('transactions__meta', broken); let chunks = 0;
    await assert.rejects(readSalesSnapshot(async key => { if (key.includes('__chunk_')) chunks++; return db.read(key); }), /invalid manifest/);
    assert.equal(chunks, 0);
  }
});

test('cancelled reads do not continue chunks or return an old account snapshot', async () => {
  const db = database(); let active = true, chunks = 0;
  const result = await readSalesSnapshot(async key => { const value = await db.read(key); if (key.endsWith('__meta')) active = false; else chunks++; return value; }, { isCurrent: () => active });
  assert.equal(result, null); assert.equal(chunks, 0);
});

test('chunk concurrency is bounded and source order survives uneven response timing', async () => {
  const db = database(); const amount = 22;
  db.store.set('transactions__meta', meta('g1', amount, amount));
  for (let i = 0; i < amount; i++) db.store.set(`transactions__g_g1__chunk_${i}`, { items: [{ id: i }] });
  let active = 0, max = 0;
  const result = await readSalesSnapshot(async key => {
    if (key.includes('__chunk_')) { active++; max = Math.max(max, active); await tick(); active--; }
    return db.read(key);
  });
  assert.deepEqual(result.transactions.map(row => row.id), Array.from({ length: amount }, (_, i) => i));
  assert.ok(max <= 16, `simultaneous responses: ${max}`);
});

test('live sales initially waits for both confirmed manifests and deduplicates reconnect metadata', async () => {
  const db = database(); let reads = 0;
  const w = watcher(options => { reads++; return readSalesSnapshot(db.read, options); });
  assert.equal(w.loads(), 1);
  w.changed('transactions', meta()); await tick(); assert.equal(reads, 0);
  w.changed('lineItems', meta()); await tick(); assert.equal(w.values.length, 1); assert.equal(reads, 1);
  w.pair({ ...meta() }); await tick(); assert.equal(reads, 1); assert.equal(w.loads(), 1);
  w.stop(); assert.equal(w.closed(), 2);
});

test('another device publication refreshes both arrays together and marks payroll loading first', async () => {
  const db = database(), events = [];
  const w = watcher(options => readSalesSnapshot(db.read, options));
  w.pair(meta()); await tick(); db.publish('g2', [{ id: 'next', total: 500 }], [{ txId: 'next', total: 500 }]);
  w.changed('transactions', meta('g2')); assert.equal(w.loads(), 2);
  events.push(w.values.at(-1).transactions[0].id);
  w.changed('lineItems', meta('g2')); await tick();
  assert.deepEqual(events, ['sale-1']); assert.equal(w.values.at(-1).transactions[0].id, 'next');
  assert.equal(w.values.at(-1).lineItems[0].txId, 'next'); assert.equal(w.errors.length, 0); w.stop();
});

test('a newer metadata event invalidates an older in-flight result before debounce finishes', async () => {
  const old = deferred(), fresh = deferred(); let reads = 0;
  const w = watcher(() => (++reads === 1 ? old.promise : fresh.promise));
  w.pair(meta('g1')); await tick(); w.pair(meta('g2'));
  old.resolve({ transactions: [{ id: 'old' }], lineItems: [], signature: 'old' }); await tick();
  assert.equal(w.values.length, 0);
  fresh.resolve({ transactions: [{ id: 'new' }], lineItems: [], signature: 'new' }); await tick();
  assert.equal(w.values.length, 1); assert.equal(w.values[0].transactions[0].id, 'new'); w.stop();
});

test('late failed reads cannot poison a newer generation or a disposed account/route', async () => {
  for (const dispose of [false, true]) {
    const old = deferred(), next = deferred(); let count = 0; const w = watcher(() => ++count === 1 ? old.promise : next.promise);
    w.pair(meta('g1')); await tick();
    if (dispose) w.stop(); else w.pair(meta('g2'));
    old.reject(Error('old network error')); await tick();
    assert.equal(w.errors.length, 0); assert.equal(w.values.length, 0); w.stop();
  }
});

test('subscription failure invalidates in-flight work and does not publish its data afterward', async () => {
  const old = deferred(); const w = watcher(() => old.promise);
  w.pair(meta()); await tick(); w.callbacks.get('transactions').fail(Error('offline'));
  old.resolve({ transactions: [{ id: 'old' }], lineItems: [], signature: 'old' }); await tick();
  assert.equal(w.errors.length, 1); assert.equal(w.errors[0].message, 'offline'); assert.equal(w.values.length, 0); w.stop();
});

test('disposing before debounce cancels the read and releases both listeners exactly once', async () => {
  let reads = 0; const w = watcher(async () => { reads++; return {}; });
  w.pair(meta()); w.stop(); w.stop(); await tick();
  assert.equal(reads, 0); assert.equal(w.closed(), 2); assert.equal(w.values.length, 0);
});

test('a verified read arriving before the second metadata listener is reused without another history read', async () => {
  const db = database(); let reads = 0;
  const w = watcher(options => { reads++; return readSalesSnapshot(db.read, options); });
  w.pair(meta()); await tick(); db.publish('g2');
  w.changed('transactions', meta('g2')); await tick(); assert.equal(reads, 2);
  w.changed('lineItems', meta('g2')); await tick(); assert.equal(reads, 2); assert.equal(w.loads(), 2); w.stop();
});

test('manifest key equality is stable for timestamp map field order', () => {
  assert.equal(salesManifestSignature({ ...meta(), _writeAt: { seconds: 1, nanoseconds: 2 } }), salesManifestSignature({ ...meta(), _writeAt: { nanoseconds: 2, seconds: 1 } }));
});
