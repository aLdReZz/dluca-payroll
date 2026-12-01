import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { defaultAttendanceWindow, defaultPayrollWindow, defaultPnlWindow, defaultReconcileWindow,
  filterAttendanceWindow, filterTransactionsWindow, transactionIsoDate } from '../src/lib/historyWindows.js';

test('attendance defaults to the current Monday-through-Sunday window', () => {
  assert.deepEqual(defaultAttendanceWindow(new Date(2026, 9, 22)), { start: '2026-10-19', end: '2026-10-25' });
});

test('payroll defaults to the current semi-monthly period', () => {
  assert.deepEqual(defaultPayrollWindow(new Date(2026, 9, 15)), { start: '2026-10-01', end: '2026-10-15' });
  assert.deepEqual(defaultPayrollWindow(new Date(2026, 9, 22)), { start: '2026-10-16', end: '2026-10-31' });
});

test('P&L uses URL dates or the current calendar month', () => {
  assert.deepEqual(defaultPnlWindow('?start=2025-11-07&end=2026-10-17', new Date(2026, 9, 22)), { start: '2025-11-07', end: '2026-10-17' });
  assert.deepEqual(defaultPnlWindow('?start=bad&end=2026-10-17', new Date(2026, 9, 22)), { start: '2026-10-01', end: '2026-10-31' });
  assert.deepEqual(defaultPnlWindow('?all=1', new Date(2026, 9, 22)), { start: '', end: '' });
});

test('reconciliation begins at a verified opening balance and ends at the statement date', () => {
  const settings = [{ account: 'gcash', startingBalanceDate: '2026-01-01' }];
  assert.deepEqual(defaultReconcileWindow('?account=gcash&date=2026-09-30', settings), { account: 'gcash', start: '2026-01-01', end: '2026-09-30' });
  assert.deepEqual(defaultReconcileWindow('?account=rcbc&date=2026-09-30', settings), { account: 'rcbc', start: '', end: '2026-09-30' });
});

test('attendance window retains only selected clock rows and overlapping schedules', () => {
  const rows = [
    { id: 'before', staff: 'Ada', inDate: '2026-10-18' },
    { id: 'inside', staff: 'Ada', inDate: '2026-10-22' },
    { id: 'after', staff: 'Ada', inDate: '2026-10-26' },
    { id: 'schedule', _isSchedule: true, _schedKey: '__sched__e1__2026-10-19', weekStart: '2026-10-19' },
    { id: 'old-schedule', _isSchedule: true, _schedKey: '__sched__e1__2026-10-12', weekStart: '2026-10-12' },
  ];
  assert.deepEqual(filterAttendanceWindow(rows, { start: '2026-10-20', end: '2026-10-23' }).map(row => row.id), ['inside', 'schedule']);
});

test('payroll transaction filter understands UTAK dates and excludes unrelated history', () => {
  assert.equal(transactionIsoDate('7 Nov 2025'), '2025-11-07');
  assert.equal(transactionIsoDate('not a date'), '');
  const rows = [{ id: 1, date: '15 Oct 2026' }, { id: 2, date: '16 Oct 2026' }, { id: 3, date: '31 Oct 2026' }, { id: 4, date: '1 Nov 2026' }];
  assert.deepEqual(filterTransactionsWindow(rows, { start: '2026-10-16', end: '2026-10-31' }).map(row => row.id), [2, 3]);
});

test('range-aware sources preserve full-save safety while bounding report state', async () => {
  const [context, service, store, staff] = await Promise.all([
    readFile(new URL('../src/context/AppContext.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/lib/firestoreService.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/lib/recordStore.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/lib/staffService.js', import.meta.url), 'utf8'),
  ]);
  assert.match(context, /getFromFirestore\('staffRecords', \{ window: attendanceWindow \}\)/);
  assert.match(context, /filterTransactionsWindow\(snapshot\.transactions, attendanceWindow\)/);
  assert.match(service, /chunkWindows/);
  assert.match(service, /verifiedTotal/);
  assert.match(store, /where\(opts\.dateField \|\| 'date', '>=', opts\.window\.start\)/);
  assert.match(staff, /orderBy\('end', 'desc'\)/);
  assert.match(staff, /limit\(max \+ 1\)/);
});
