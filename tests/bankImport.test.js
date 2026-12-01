import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBankCSV, parseBankDate } from '../src/lib/bankImport.js';
const csv = rows => 'DATE,TRANSACTION,DEBIT,CREDIT,REMARKS\n' + rows.join('\n');

test('general CSV preserves explicit years instead of applying old history corrections', () => {
  for (const [input, date] of [['12/29/2026','2026-12-29'], ['1/2/2027','2027-01-02'], ['2028-02-29','2028-02-29'], ['Dec 04 2027','2027-12-04']]) assert.equal(parseBankDate(input), date);
});
test('ambiguous yearless and impossible calendar dates are rejected', () => {
  for (const input of ['Dec 04', '2/30/2026', '2/29/2027', '13/1/2026', 'junk Dec 04 2026']) assert.equal(parseBankDate(input), null);
});
test('an invalid money row rejects the file rather than silently dropping money', () => {
  for (const row of ['12/29/2026,Unknown,-100,,', '2/30/2026,Unknown,100,,', 'Dec 04,Unknown,100,,', '12/29/2026,Unknown,100,20,', '12/29/2026,Unknown,bad,,']) {
    assert.throws(() => parseBankCSV(csv(['12/28/2026,Valid,,20,', row])), /Row 3/);
  }
});
test('PESONET is not presumed Grab revenue and categories are left for review', () => {
  const rows = parseBankCSV(csv(['12/29/2026,PESONET,,123.45,', '12/30/2026,GRAB,,100,Net deposit']));
  assert.deepEqual(rows.map(e=>[e.date,e.category,e.amount]), [['2026-12-29','',123.45],['2026-12-30','',100]]);
  assert.equal(rows.some(e=>e.platformPayout),false);
});
test('CSV requires headers and rejects broken rows', () => {
  assert.throws(()=>parseBankCSV('date,amount\n2026-01-01,100'), /Required columns/);
  assert.throws(()=>parseBankCSV(csv(['2026-01-01,extra,1,,memo,extra'])), /CSV format error/);
});
