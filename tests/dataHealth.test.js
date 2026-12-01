import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import health from '../functions/dataHealth.cjs';

const base = () => ({
  employees: [{ id: 'e1', firstName: 'Ana', attendanceKey: 'Ana' }],
  staffRecords: [
    { _schedKey: 'schedule-e1', _isSchedule: true, empId: 'e1', weekStart: '2026-10-19' },
    { staff: 'Ana', inDate: '2026-10-20', inTime: '8:00 AM', outDate: '2026-10-20', outTime: '5:00 PM' },
  ],
  transactions: [{ id: 'sale-1', date: '20 Oct 2026', receiptNo: '100', total: 120, paymentType: 'Cash' }],
  lineItems: [{ txId: 'sale-1', item: 'Coffee', quantity: 1 }],
  stockItems: [{ id: 'beans', name: 'Beans', currentStock: 2 }],
  stockLogs: [{ id: 'stock-1', stockItemId: 'beans', type: 'in', quantity: 2 }],
  publishedPayslips: [{ id: 'pay-1', employeeId: 'e1', start: '2026-10-01', end: '2026-10-15' }],
  ledgerEntries: [{ id: 'ledger-1', date: '2026-10-20', type: 'expense', account: 'cash', amount: 25, payee: 'Market', description: 'Beans', category: 'COGS' }],
});

test('healthy data has linked records and no duplicate groups', () => {
  const report = health.analyzeDataHealth(base(), { staffRoles: [{ id: 'staff-user', role: 'staff', employeeId: 'e1' }] });
  assert.equal(report.status, 'healthy');
  assert.equal(report.errorCount, 0);
  assert.equal(report.reviewCount, 0);
  assert.deepEqual(report.issues, []);
  assert.equal(report.counts.transactions, 1);
});

test('health check finds missing references and likely duplicates without changing records', () => {
  const data = base();
  data.transactions.push({ ...data.transactions[0], id: 'sale-duplicate' });
  data.lineItems.push({ txId: 'missing-sale', item: 'Tea', quantity: 1 });
  data.staffRecords.push({ _schedKey: 'missing-schedule', _isSchedule: true, empId: 'missing', weekStart: '2026-10-19' });
  data.staffRecords.push({ staff: 'Former Person', inDate: '2026-10-20', inTime: '8:00 AM', outDate: '2026-10-20', outTime: '5:00 PM' });
  data.publishedPayslips.push({ id: 'missing-pay', employeeId: 'missing', start: '2026-10-01', end: '2026-10-15' });
  data.stockLogs.push({ id: 'missing-stock-log', stockItemId: 'missing', type: 'in', quantity: 1 });
  data.ledgerEntries.push({ ...data.ledgerEntries[0], id: 'ledger-duplicate' });
  const before = JSON.stringify(data);
  const report = health.analyzeDataHealth(data, { staffRoles: [{ id: 'bad-login', role: 'staff', employeeId: 'missing' }] });
  const codes = new Set(report.issues.map(item => item.code));
  assert.equal(report.status, 'attention');
  for (const code of ['orphan-sales-items', 'unknown-schedule-employees', 'unknown-attendance-employees', 'unknown-payslip-employees', 'unknown-stock-items', 'unknown-staff-account-employees', 'duplicate-sales', 'duplicate-ledger-entries']) assert.ok(codes.has(code), code);
  assert.ok(report.errorCount >= 4);
  const missingDetails = report.issues.find(item => item.code === 'sales-without-items');
  assert.equal(missingDetails.severity, 'review');
  assert.match(missingDetails.message, /totals and costs remain available/);
  assert.equal(JSON.stringify(data), before);
});

test('historical receipts without item rows remain review-only because financial totals are preserved', () => {
  const data = base();
  data.lineItems = [];
  const report = health.analyzeDataHealth(data);
  const missingDetails = report.issues.find(item => item.code === 'sales-without-items');
  assert.equal(missingDetails.count, 1);
  assert.equal(missingDetails.severity, 'review');
  assert.equal(report.errorCount, 0);
  assert.equal(report.reviewCount, 1);
});

test('archived employees and deleted stock items keep their historical records without false orphan alerts', () => {
  const data = base();
  data.staffRecords.push({ _schedKey: 'historical-schedule', _isSchedule: true, empId: 'former-e2', weekStart: '2026-05-18' });
  data.staffRecords.push({ staff: 'Former Person', inDate: '2026-05-18', inTime: '8:00 AM', outDate: '2026-05-18', outTime: '5:00 PM' });
  data.stockLogs.push({ id: 'historical-stock-log', stockItemId: 'deleted-beef', type: 'out', quantity: 1 });
  const report = health.analyzeDataHealth(data, {
    historicalEmployeeIds: ['former-e2'],
    historicalEmployeeNames: ['Former Person'],
    deletedStockItemIds: ['deleted-beef'],
  });
  assert.equal(report.status, 'healthy');
  assert.deepEqual(report.issues, []);
});

test('legacy attendance before employee audit history is preserved without an unresolvable name alert', () => {
  const data = base();
  data.staffRecords.push({ staff: 'Legacy Crew', inDate: '2026-03-01', inTime: '8:00 AM', outDate: '2026-03-01', outTime: '5:00 PM' });
  const report = health.analyzeDataHealth(data, { employeeHistoryStartedAt: '2026-05-19' });
  assert.equal(report.issues.some(item => item.code === 'unknown-attendance-employees'), false);
  data.staffRecords.push({ staff: 'Unlinked Current Crew', inDate: '2026-10-11', inTime: '8:00 AM', outDate: '2026-10-11', outTime: '5:00 PM' });
  const currentReport = health.analyzeDataHealth(data, { employeeHistoryStartedAt: '2026-05-19' });
  assert.equal(currentReport.issues.find(item => item.code === 'unknown-attendance-employees').count, 1);
});

test('separate reviewed spreadsheet rows are not treated as duplicate ledger entries', () => {
  const data = base();
  data.ledgerEntries = [
    { ...data.ledgerEntries[0], id: 'row-a', sourceSpreadsheetId: 'sheet-1', sourceSheet: 'Cash', sourceRow: 10 },
    { ...data.ledgerEntries[0], id: 'row-b', sourceSpreadsheetId: 'sheet-1', sourceSheet: 'Cash', sourceRow: 11 },
  ];
  const report = health.analyzeDataHealth(data);
  assert.equal(report.issues.some(item => item.code === 'duplicate-ledger-entries'), false);
  data.ledgerEntries[1].sourceRow = 10;
  const duplicatedSource = health.analyzeDataHealth(data);
  assert.equal(duplicatedSource.issues.find(item => item.code === 'duplicate-ledger-entries').count, 2);
});

test('count drops from the previous automatic backup are visible for owner review', () => {
  const report = health.analyzeDataHealth(base(), { priorCounts: { transactions: 4, employees: 1, ledgerEntries: 2 } });
  const decreases = report.issues.filter(item => item.code === 'record-count-decreased');
  assert.deepEqual(decreases.map(item => [item.section, item.count]), [['transactions', 3], ['ledgerEntries', 1]]);
  assert.equal(decreases[0].samples[0], '4 → 1');
});

test('issue examples are bounded so the status document stays small', () => {
  const data = base();
  data.lineItems = Array.from({ length: 20 }, (_, index) => ({ txId: `missing-${index}`, quantity: 1 }));
  const report = health.analyzeDataHealth(data);
  const issue = report.issues.find(item => item.code === 'orphan-sales-items');
  assert.equal(issue.count, 20);
  assert.equal(issue.samples.length, 5);
});

test('a stale health or failure run cannot replace a newer status', () => {
  assert.equal(health.shouldPublish('2026-10-22T08:01:00.000Z', '2026-10-22T08:00:00.000Z'), false);
  assert.equal(health.shouldPublish('2026-10-22T08:00:00.000Z', '2026-10-22T08:01:00.000Z'), true);
  assert.equal(health.shouldPublish('2026-10-22T08:00:00.000Z', '2026-10-22T08:00:00.000Z'), true);
});

test('scheduled and owner-triggered health paths are wired into the deployed functions source', async () => {
  const source = await readFile(new URL('../functions/index.js', import.meta.url), 'utf8');
  assert.match(source, /exports\.scheduledDailyBackup/);
  assert.match(source, /health\.runHealthCheck\(db, \{ backupId: backupResult\.backupId, mode: 'scheduled-backup' \}\)/);
  assert.match(source, /exports\.getDataHealth/);
  assert.match(source, /data\?\.refresh === true/);
  assert.match(source, /health\.recordRestore/);
});
