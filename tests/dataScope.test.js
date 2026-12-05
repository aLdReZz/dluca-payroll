import test from 'node:test';
import assert from 'node:assert/strict';
import { routeDataScope, requiredRecordsReady } from '../src/lib/dataScope.js';
import { loadRestaurantSession } from '../src/lib/sessionSafety.js';

const has = (scope, ...keys) => keys.every(key => scope.records.includes(key));
test('a shell-only owner session verifies roster without loading any history', async () => {
  const reads = [];
  const result = await loadRestaurantSession({ role: 'owner', shellOnly: true }, async key => { reads.push(key); return [{ id: 'current-owner-roster' }]; });
  assert.deepEqual(reads, ['employees']);
  assert.equal(result.employees.length, 1);
  assert.deepEqual([result.staffRecords, result.transactions, result.lineItems], [[], [], []]);
});
test('shell-only startup still rejects absent roster and offline failures', async () => {
  await assert.rejects(loadRestaurantSession({ role: 'owner', shellOnly: true }, async () => null), /could not be verified/);
  await assert.rejects(loadRestaurantSession({ role: 'owner', shellOnly: true }, async () => { throw Error('offline'); }), /offline/);
});
test('staff shell startup keeps its isolated own-attendance contract', async () => {
  const reads = [];
  await loadRestaurantSession({ role: 'staff', employeeId: 'me', shellOnly: true }, async key => { reads.push(key); return []; });
  assert.deepEqual(reads, ['employees', 'attendance_me']);
});
test('uninvited sessions request no history regardless of URL', () => {
  for (const path of ['/', '/payroll', '/accounting/pnl', '/inventory/stock']) {
    const scope = routeDataScope(null, path);
    assert.deepEqual(scope.records, []); assert.equal(scope.sales, false); assert.equal(scope.attendance, false);
  }
});
test('dashboard and sales need coherent POS history but no accounting or attendance histories', () => {
  for (const path of ['/', '/sales']) {
    const scope = routeDataScope('owner', path);
    assert.equal(scope.sales, true); assert.equal(scope.attendance, false); assert.deepEqual(scope.records, ['stockItems']);
  }
});
test('attendance avoids sales history while payroll retains only calculation inputs', () => {
  const attendance = routeDataScope('owner', '/attendance');
  assert.equal(attendance.sales, false); assert.equal(attendance.attendance, true);
  assert.ok(has(attendance, 'stockItems', 'holidays', 'otApprovals', 'lateForgivenKeys'));
  const payroll = routeDataScope('owner', '/payroll');
  assert.equal(payroll.sales, true); assert.equal(payroll.attendance, true);
  assert.ok(has(payroll, 'holidays', 'otApprovals', 'lateForgivenKeys', 'scManualMinutes'));
  assert.ok(!payroll.records.includes('publishedPayslips'));
});
test('accounting areas have complete balances/categories/reconciliation inputs without retaining POS', () => {
  for (const path of ['/accounting/transactions', '/accounting/pnl', '/accounting/reconcile', '/accounting/bank/rcbc', '/accounting/accounts']) {
    const scope = routeDataScope('owner', path);
    assert.ok(has(scope, 'ledgerEntries', 'chartOfAccounts', 'reconciliations'));
    assert.equal(scope.sales, false); assert.equal(scope.attendance, false);
  }
  assert.ok(has(routeDataScope('owner', '/accounting/transactions'), 'accountSettings', 'expenses', 'incomeEntries'));
  assert.deepEqual(routeDataScope('owner', '/accounting/pnl').records, ['ledgerEntries', 'reconciliations', 'chartOfAccounts']);
  assert.ok(has(routeDataScope('owner', '/accounting/reconcile'), 'accountSettings'));
});
test('stock and costing keep their full price dependencies, not unrelated histories', () => {
  const stock = routeDataScope('owner', '/inventory/stock');
  assert.ok(has(stock, 'stockItems', 'stockLogs', 'pricelist')); assert.equal(stock.sales, false);
  const costing = routeDataScope('owner', '/costing');
  assert.ok(has(costing, 'recipes', 'pricelist')); assert.ok(!costing.records.includes('stockLogs'));
  assert.deepEqual(routeDataScope('owner', '/inventory/pricelist').records, ['stockItems', 'pricelist']);
});
test('backup, user management and placeholders retain no owner history cache', () => {
  for (const path of ['/settings/backup', '/settings/users', '/inventory/purchases', '/login']) {
    const scope = routeDataScope('owner', path);
    assert.deepEqual(scope.records, ['stockItems']); assert.equal(scope.sales, false); assert.equal(scope.attendance, false);
  }
});
test('staff never loads owner histories; published snapshots only stay active on payslips', () => {
  for (const path of ['/my-attendance', '/my-profile', '/my-payslips', '/payroll']) {
    const scope = routeDataScope('staff', path);
    assert.deepEqual(scope.records, []); assert.equal(scope.sales, false); assert.equal(scope.attendance, false);
    assert.equal(scope.payslips, path === '/my-payslips');
  }
});
test('readiness cannot carry over from another account, prior area, or partial read', () => {
  const scope = routeDataScope('owner', '/accounting/pnl');
  const ready = { uid: 'owner', scope: scope.key, window: '2026-10-01:2026-10-31', ready: scope.records, error: '' };
  assert.equal(requiredRecordsReady(ready, 'owner', scope, ready.window), true);
  assert.equal(requiredRecordsReady(ready, 'other', scope, ready.window), false);
  assert.equal(requiredRecordsReady({ ...ready, scope: 'stock' }, 'owner', scope, ready.window), false);
  assert.equal(requiredRecordsReady({ ...ready, window: '2026-09-01:2026-09-30' }, 'owner', scope, ready.window), false);
  assert.equal(requiredRecordsReady({ ...ready, ready: ['ledgerEntries'] }, 'owner', scope, ready.window), false);
});

test('equivalent routes reuse immutable scope objects so active-area listeners do not restart', () => {
  for (const [a, b] of [['/', '/sales'], ['/accounting/transactions', '/accounting/bank/cash'], ['/settings/users', '/settings/backup']]) {
    const first = routeDataScope('owner', a), second = routeDataScope('owner', b);
    assert.strictEqual(first, second); assert.strictEqual(first.records, second.records);
    assert.ok(Object.isFrozen(first)); assert.ok(Object.isFrozen(first.records));
  }
});
