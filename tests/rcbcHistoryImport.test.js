import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { parseReviewedHistory, parseRcbcHistory, parseRcbcPaste, planReviewedHistoryImport, historyAccountTotals } from '../src/lib/reviewedHistoryImport.js';
import { buildProfitLoss } from '../src/lib/profitLoss.js';
import { computeAccountBalance } from '../src/lib/accounting.js';
const header = ['DATE', 'TRANSACTION', 'DEBIT ', 'CREDIT', 'BALANCE', 'REMARKS', 'NOTE'];
function workbook(rows) {
  const w = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet([header, ...rows]), 'RCBC');
  XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet([['Ignored'], ['Other cash tab']]), 'CASH 0126');
  return w;
}
const source = [
  ['2026-01-02', 'INITIAL CASH DEPOSIT', '', 1000, 1000, ''],
  ['2026-01-03', 'FUND TRANSFER/RCBC', '', 950, 1950, 'GHL'],
  ['2026-01-03', 'PESONET', '', 800, 2750, 'Grab'],
  ['2026-01-04', 'FUND TRANSFER/Instapay', 500, '', 2250, 'Sent to store G-cash for Salary'],
  ['2026-01-04', 'Service Charge/Instapay', 10, '', 2240, 'Service Charge'],
  ['2026-01-05', 'Salary Debit', 1000, '', 1240, 'Salary Jan 5'],
  ['2026-01-06', 'Payment to Merchant', 200, '', 1040, 'Payment for Meats (Kitchen)'],
];
test('RCBC reads only bank rows, counts net collections once and never synthesizes transfer legs', () => {
  const p = parseReviewedHistory(XLSX.write(workbook(source), { type: 'buffer', bookType: 'xlsx' }));
  assert.equal(p.stats.count, 7); assert.equal(p.stats.rcbcCents, 104000);
  assert.equal(p.stats.revenueCents, 175000); assert.equal(p.stats.profitCents, 54000);
  assert.equal(p.entries.every(e => e.account === 'rcbc' && e.status === 'uncleared'), true);
  assert.equal(computeAccountBalance(p.entries, 'gcash'), 0);
  assert.equal(computeAccountBalance(p.entries, 'rcbc'), 1040);
  assert.equal(p.entries[3].type, 'expense'); assert.match(p.entries[3].category, /Transfers between own accounts$/);
  assert.equal(p.entries[1].sourceRow, 3); assert.equal(p.entries[1].sourceCredit, 950);
  assert.deepEqual(p.stats.monthAccountCents, { '2026-01:rcbc': 104000 });
});
test('owner-confirmed date corrections match exact source records and leave other December years intact', () => {
  const rows = Array.from({ length: 59 }, () => []);
  rows[0] = ['2026-12-15', 'INITIAL CASH DEPOSIT', '', 1000, 1000, ''];
  rows[51] = ['2026-12-29', 'PESONET', '', 266.25, 1266.25, 'Grab'];
  const p = parseRcbcHistory(workbook(rows));
  assert.equal(p.entries[1].sourceRow, 53); assert.equal(p.entries[1].date, '2025-12-29');
  assert.equal(p.entries[1].sourceOriginalDate, '2026-12-29'); assert.equal(p.stats.correctedDates, 1);
  assert.equal(p.entries[0].date, '2026-12-15');
  rows[51][3] = 267.25; rows[51][4] = 1267.25;
  assert.equal(parseRcbcHistory(workbook(rows)).entries[1].date, '2026-12-29');
});
test('bad amounts, dates and bank balances block the whole import instead of dropping rows', () => {
  for (const changes of [{2:-10}, {2:1.001}, {2:'bad'}, {0:'2026-02-30'}, {4:1041}, {2:200,3:1}, {4:''}]) {
    const rows = source.map(row => [...row]); Object.assign(rows[6], changes);
    assert.throws(() => parseRcbcHistory(workbook(rows)));
  }
});
test('RCBC retries preserve edits, repeated legitimate payments remain distinct, existing categories retain their IDs', () => {
  const rows = [...source, ['2026-01-06','Payment to Merchant',200,'',840,'Payment for Meats (Kitchen)']];
  const p = parseRcbcHistory(workbook(rows));
  assert.equal(new Set(p.entries.map(e => e.id)).size, 8);
  const saved = p.entries.map(e => ({...e, amount:e.amount+1}));
  assert.equal(planReviewedHistoryImport(p, saved, p.categories, false).entriesToCreate.length, 0);
  const accounts = p.categories.map((a,i) => ({...a,id:`existing-${i}`}));
  const plan = planReviewedHistoryImport(p, [], accounts, false);
  assert.equal(plan.accountsToCreate.length, 0); assert.equal(plan.accountsToArchive.length, 0);
  assert.equal(plan.entriesToCreate[0].categoryId, accounts.find(a=>a.name===p.entries[0].category).id);
  assert.equal(planReviewedHistoryImport(p,[{...p.entries[0],id:'manual',sourceSpreadsheetId:''}],accounts,false).possibleDuplicates.length,1);
});
test('unresolved receipts and installments remain outside profit but stay visible for review', () => {
  const p = parseRcbcHistory(workbook([
    ['2026-01-01','INITIAL CASH DEPOSIT','',1000,1000,''],
    ['2026-01-02','Fund transfer',200,'',800,'1st Payment for Ice Maker 1/3'],
    ['2026-01-03','Payment to Merchant',10,'',790,'Unknown purchase'],
  ]));
  const report = buildProfitLoss(p.entries,p.categories);
  assert.equal(report.profit,-1000); assert.equal(report.review.length,3); assert.equal(report.nonPnl.length,2);
  assert.deepEqual(historyAccountTotals(p.entries).accountCents,{rcbc:79000});
  assert.equal(buildProfitLoss(p.entries.map(e=>({...e,reviewRequired:false})),p.categories).review.length,0);
});
test('pasted spreadsheet rows produce the same stable records and validation as an Excel import', () => {
  const pasted = XLSX.utils.sheet_to_csv(workbook(source).Sheets.RCBC, { FS: '\t' });
  assert.deepEqual(parseRcbcPaste(pasted), parseRcbcHistory(workbook(source)));
  assert.throws(() => parseRcbcPaste(''));
  assert.throws(() => parseRcbcPaste(pasted.replace('1040','1041')), /running balance/);
});
