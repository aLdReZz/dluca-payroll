import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { mergeEmployees, mergeChangedAttendance } from '../src/lib/sessionSafety.js';
import { mergeEdit } from '../src/lib/safeMerge.js';
import { validateBackupSections } from '../src/lib/backupSchema.js';
import { trackSave, getSaveStatus } from '../src/lib/saveStatus.js';

test('concurrent adjustment additions and different holiday edits both survive', () => {
  const base = [{ id: 'e', adjustments: [], holidayDays: {} }];
  const a = [{ id: 'e', adjustments: [{ id: 'A', amount: 10 }], holidayDays: { '2026-10-01': 'regular' } }];
  const b = [{ id: 'e', adjustments: [{ id: 'B', amount: 20 }], holidayDays: { '2026-10-02': 'special' } }];
  const saved = mergeEmployees(base, b, mergeEmployees(base, a, base))[0];
  assert.deepEqual(saved.adjustments.map(row => row.id).sort(), ['A', 'B']);
  assert.deepEqual(saved.holidayDays, { '2026-10-01': 'regular', '2026-10-02': 'special' });
});
test('unrelated profile edits keep newer rates and rate history', () => {
 const base = { id: 'e', mobile: 'old', rate: 50, rateHistory: [{ rate: 50, effectiveDate: '2026-01-01' }] };
 const server = { ...base, rate: 70, rateHistory: [...base.rateHistory, { rate: 70, effectiveDate: '2026-10-01' }] };
 assert.deepEqual(mergeEdit(base, { ...base, mobile: 'new' }, server), { ...server, mobile: 'new' });
});
test('same-field and attendance-day conflicts are explicit instead of last-write-wins', () => {
 assert.throws(() => mergeEdit({ rate: 50 }, { rate: 60 }, { rate: 70 }), /changed/);
 const key = row => row.staff + row.inDate;
 const original = [{ staff: 'Sample', inDate: '2026-10-01', paidMinutes: 100 }];
 const baseline = new Map([[key(original[0]), original]]);
 assert.throws(() => mergeChangedAttendance([{ ...original[0], paidMinutes: 200 }], [{ ...original[0], paidMinutes: 300 }], baseline.keys(), key, baseline), /changed/);
});
test('malformed money, dates, employees and missing sales references stop restore', () => {
 assert.throws(() => validateBackupSections(3, { employees: [null] }), /Invalid/);
 assert.throws(() => validateBackupSections(3, { ledgerEntries: [{ id: 'bad', amount: 'not money' }] }), /Invalid/);
 assert.throws(() => validateBackupSections(3, { transactions: [{ id: 'bad', total: 1, date: '2026-02-30' }] }), /Invalid/);
 assert.throws(() => validateBackupSections(3, { transactions: [], lineItems: [{ txId: 'missing', quantity: 1 }] }), /missing/);
});
test('front-end and server backup validation share the same schema', async () => {
 const browser = await readFile(new URL('../src/lib/backupSchema.js', import.meta.url), 'utf8');
 const server = await readFile(new URL('../functions/dataSchema.cjs', import.meta.url), 'utf8');
 assert.equal(browser.slice(browser.indexOf('const CORE_BACKUP_KEYS'), browser.indexOf('export {')), server.slice(0, server.indexOf('module.exports')));
});
test('a successful unrelated save cannot hide a different failed operation', async () => {
 await assert.rejects(trackSave(Promise.reject(Error('failed sample save'))), /failed sample/);
 await trackSave(Promise.resolve());
 assert.ok(getSaveStatus().errors.includes('failed sample save')); assert.equal(getSaveStatus().pending, false);
});
