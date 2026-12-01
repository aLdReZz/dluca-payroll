import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProfitLoss, validateManualEntry } from '../src/lib/profitLoss.js';
import { computeAccountBalance } from '../src/lib/accounting.js';
const accounts = [
  { id: 'sales', name: 'Income › Restaurant sales › Cash sales', type: 'Revenue' },
  { id: 'salary', name: 'Expenses › Payroll › Salaries and wages', type: 'Operating Expense' },
  { id: 'net-pay', name: 'Other Current Liabilities › Staff amounts payable › Net salary payments', type: 'Liability', reportTreatment: 'cash-payroll-payment' },
  { id: 'staff', name: 'Service charge payable', type: 'Liability' },
];
const sale = { id: 'sale', date: '2026-10-01', type: 'income', account: 'cash', category: accounts[0].name, categoryId: 'sales', amount: 1100 };
const salary = { ...sale, id: 'salary', type: 'expense', category: accounts[1].name, categoryId: 'salary', amount: 800 };
test('full collection less salary including service charge is counted once and agrees with cash', () => {
  const entries = [sale, salary];
  const report = buildProfitLoss(entries, accounts);
  assert.equal(report.revenue, 110000);
  assert.equal(report.operatingExpenses, 80000);
  assert.equal(report.profit, 30000);
  assert.equal(computeAccountBalance(entries, 'cash'), 300);
  assert.equal(validateManualEntry(sale, accounts), '');
});
test('historical cash-payroll treatment includes the whole salary payment in its editable drill-down', () => {
  const payment = { ...salary, category: accounts[2].name, categoryId: 'net-pay' };
  const report = buildProfitLoss([sale, payment], accounts);
  assert.equal(report.profit, 30000);
  const payroll = report.groups.find(g => g.type === 'Operating Expense').categories[0];
  assert.equal(payroll.cents, 80000);
  assert.equal(payroll.lines[0].entry.id, payment.id);
  assert.equal(payroll.lines.length, 1);
});
test('old allocation metadata cannot deduct staff charge again or create review flags', () => {
  const old = { ...sale, serviceChargeAmount: 100, serviceChargeNeedsReview: true, serviceChargeEvidence: 'Retained source evidence' };
  const snapshot = JSON.stringify(old);
  const report = buildProfitLoss([old, salary], accounts);
  assert.equal(report.profit, 30000);
  assert.equal(report.review.length, 0);
  assert.equal(report.lines[0].cents, 110000);
  assert.equal(JSON.stringify(old), snapshot);
});
test('refunds and net merchant settlements use actual amounts without inventing another charge', () => {
  const refund = { ...sale, id: 'refund', type: 'expense', amount: 110, serviceChargeAmount: 10 };
  assert.equal(buildProfitLoss([sale, refund], accounts).revenue, 99000);
  const net = { ...sale, account: 'rcbc', amount: 1060, serviceChargeAmount: 100 };
  assert.equal(buildProfitLoss([net], accounts).revenue, 106000);
  assert.equal(computeAccountBalance([net], 'rcbc'), 1060);
});
test('separate service-charge payable entries keep their reviewed classification pending payroll matching', () => {
  const separate = { ...sale, id: 'separate', type: 'expense', amount: 100, categoryId: 'staff', category: accounts[3].name };
  const report = buildProfitLoss([sale, salary, separate], accounts);
  assert.equal(report.profit, 30000);
  assert.equal(report.nonPnl[0].id, separate.id);
  assert.equal(computeAccountBalance([sale, salary, separate], 'cash'), 200);
});
