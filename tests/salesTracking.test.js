import test from 'node:test';
import assert from 'node:assert/strict';
import { filterSales, getSalesPage, getPageLineItems, getUploadedSalesRange } from '../src/lib/salesTracking.js';
const transactions = Array.from({ length: 8793 }, (_, i) => ({ id: `sale-${i}`, receiptNo: String(i + 1), date: '20 Oct 2026', cashier: i % 2 ? 'Paola' : 'Sample', paymentType: i % 2 ? 'GCash' : 'Cash', type: i % 2 ? 'takeOut' : 'dineIn', total: 100, totalCost: 30, serviceAmount: 10 }));
const lineItems = transactions.map((tx, i) => ({ txId: tx.id, item: i === 8792 ? 'Unique last-page dish' : 'Coffee', quantity: 1 }));
test('8793 sales are bounded to50rows with disjoint pages and a partial final page', () => {
  const first = getSalesPage(transactions, 1, 50), second = getSalesPage(transactions, 2, 50), last = getSalesPage(transactions, 176, 50);
  assert.equal(first.items.length, 50); assert.equal(first.pageCount, 176);
  assert.equal(first.items[0].id, 'sale-0'); assert.equal(second.items[0].id, 'sale-50');
  assert(!first.items.some(a => second.items.includes(a))); assert.equal(last.items.length, 43);
  assert.deepEqual([last.from, last.to], [8751, 8793]);
});
test('page bounds stay valid after filtering to one or zero matches', () => {
  assert.deepEqual(getSalesPage([], 99, 50), { items: [], page: 1, pageCount: 1, from: 0, to: 0, total: 0 });
  assert.equal(getSalesPage(transactions.slice(0, 1), 176, 50).page, 1);
  assert.equal(getSalesPage(transactions, -4, 50).page, 1);
  assert.equal(getSalesPage(transactions, 1, 25).items.length, 25);
  assert.equal(getSalesPage(transactions, 1, 100).items.length, 100);
});
test('item and receipt searches find sales outside the rendered page', () => {
  assert.equal(filterSales(transactions, lineItems, { allDates: true, query: 'unique last-page' })[0].id, 'sale-8792');
  assert.equal(filterSales(transactions, lineItems, { allDates: true, query: '8793' })[0].id, 'sale-8792');
});
test('cashier, payment, order and date filters combine before pagination', () => {
  const result = filterSales(transactions, lineItems, { start: new Date(2026, 9, 1), end: new Date(2026, 9, 31), cashier: 'Paola', payment: 'GCash', type: 'takeOut' });
  assert.equal(result.length, 4396); assert.equal(getSalesPage(result, 1, 50).items.length, 50);
  assert.equal(filterSales(transactions, lineItems, { start: new Date(2026, 8, 1), end: new Date(2026, 8, 30) }).length, 0);
});
test('page details retain duplicate item lines only for visible sales', () => {
  const page = getSalesPage(transactions, 2, 50);
  const extra = { txId: 'sale-50', item: 'Coffee', quantity: 1 };
  const map = getPageLineItems([...lineItems, extra, extra], page.items);
  assert.equal(map.size, 50); assert.equal(map.get('sale-50').length, 3);
  assert(!map.has('sale-0')); assert(!map.has('sale-8792'));
});
test('full-range totals and source records are unaffected by pagination', () => {
  const all = filterSales(transactions, lineItems, { allDates: true });
  const total = () => all.reduce((sum, tx) => sum + tx.total, 0);
  assert.equal(total(), 879300); getSalesPage(all, 176, 50); assert.equal(total(), 879300);
  assert.equal(transactions.length, 8793); assert.equal(transactions[0].id, 'sale-0');
});
test('loaded date range finds endpoints without reordering source sales', () => {
  const dates = [{ date: '20 Oct 2026' }, { date: '1 Aug 2025' }, { date: '20 Oct 2026' }, { date: 'invalid' }, { date: 123 }];
  assert.deepEqual(getUploadedSalesRange(dates), { from: 'Aug 1, 2025', to: 'Oct 20, 2026', count: 5 });
  assert.equal(dates[0].date, '20 Oct 2026'); assert.equal(getUploadedSalesRange([]), null);
});
