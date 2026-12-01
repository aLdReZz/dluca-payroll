import test from 'node:test';
import assert from 'node:assert/strict';
import { accountMovement, buildAccountRegister, filterAccountRegister, computeAccountBalance, latestReconcile, isReconciled } from '../src/lib/accounting.js';

const entries = [
  { id: 'sale', date: '2026-10-01', type: 'income', account: 'cash', amount: 1000, payee: 'Lunch sales', status: 'cleared' },
  { id: 'deposit', date: '2026-10-02', type: 'transfer', account: 'cash', toAccount: 'rcbc', amount: 600, payee: 'Bank deposit', description: 'October settlement', status: 'cleared' },
  { id: 'supplier', date: '2026-10-03', type: 'expense', account: 'rcbc', amount: 150, payee: 'Produce supplier', category: 'Ingredients', status: 'uncleared' },
  { id: 'excluded', date: '2026-10-04', type: 'income', account: 'rcbc', amount: 9000, excluded: true },
  { id: 'wallet', date: '2026-10-05', type: 'transfer', account: 'rcbc', toAccount: 'gcash', amount: 50, status: 'cleared' },
];

test('incoming transfers appear in the destination register with correct balances', () => {
  const rows = buildAccountRegister(entries, 'rcbc', 100);
  assert.deepEqual(rows.map(r => [r.id, r.moneyIn, r.moneyOut, r.runningBalance]), [
    ['wallet', 0, 50, 500], ['excluded', 0, 0, 550], ['supplier', 0, 150, 550], ['deposit', 600, 0, 700],
  ]);
  assert.equal(rows[0].runningBalance, computeAccountBalance(entries, 'rcbc', '', 100));
});
test('source register debits transfers', () => {
  assert.equal(buildAccountRegister(entries, 'cash')[0].runningBalance, 400);
});
test('date, type and status filters preserve historical balances', () => {
  const rows = buildAccountRegister(entries, 'rcbc', 100);
  const filtered = filterAccountRegister(rows, { type: 'expense', status: 'uncleared', start: '2026-10-03', end: '2026-10-03' });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].runningBalance, 550);
});
test('search matches payee, memo and category case-insensitively', () => {
  const rows = buildAccountRegister(entries, 'rcbc', 100);
  for (const search of ['  PRODUCE ', 'ingredients']) assert.equal(filterAccountRegister(rows, { search })[0].id, 'supplier');
  assert.equal(filterAccountRegister(rows, { search: 'settlement' })[0].id, 'deposit');
  assert.equal(filterAccountRegister(rows, { search: 'no-match' }).length, 0);
});
test('excluded records never affect totals', () => {
  assert.deepEqual(accountMovement(entries[3], 'rcbc'), { moneyIn: 0, moneyOut: 0 });
  assert.equal(computeAccountBalance(entries, 'rcbc', '', 100), 500);
});
test('as-of date includes that date and skips future movement', () => {
  assert.equal(computeAccountBalance(entries, 'rcbc', '2026-10-02', 100), 700);
});
test('balances accept numeric strings without concatenating', () => {
  assert.equal(computeAccountBalance([{ type: 'income', account: 'cash', amount: '20' }], 'cash', '', '100'), 120);
});
test('stale destination on a non-transfer does not create a destination row', () => {
  const income = { id: 'stale', type: 'income', account: 'cash', toAccount: 'rcbc', amount: 10 };
  assert.deepEqual(buildAccountRegister([income], 'rcbc'), []);
  assert.equal(computeAccountBalance([income], 'rcbc'), 0);
});
test('transfers conserve combined balances', () => {
  const transfers = entries.filter(e => e.type === 'transfer');
  assert.equal(['cash', 'rcbc', 'gcash'].reduce((sum, id) => sum + computeAccountBalance(transfers, id), 0), 0);
});
test('same-account legacy transfer has no net effect', () => {
  assert.equal(computeAccountBalance([{ type: 'transfer', account: 'cash', toAccount: 'cash', amount: 10 }], 'cash'), 0);
});
test('building and filtering never mutate stored ledger records', () => {
  const frozen = Object.freeze(entries.map(e => Object.freeze({ ...e })));
  buildAccountRegister(frozen, 'rcbc');
  assert.equal('runningBalance' in frozen[1], false);
});
test('same-day ordering uses created time then id, independent of input order', () => {
  const sameDay = [{ id: 'b', date: '2026-10-01', type: 'income', account: 'cash', amount: 2 }, { id: 'a', date: '2026-10-01', type: 'income', account: 'cash', amount: 1 }];
  assert.deepEqual(buildAccountRegister(sameDay, 'cash'), buildAccountRegister([...sameDay].reverse(), 'cash'));
});
test('empty register keeps its opening balance in account total', () => {
  assert.deepEqual(buildAccountRegister([], 'cash', 123), []);
  assert.equal(computeAccountBalance([], 'cash', '', 123), 123);
});
test('latest reconciliation is selected per account and tolerance is respected', () => {
  const list = [{ account: 'rcbc', asOfDate: '2026-10-01', variance: 4 }, { account: 'rcbc', asOfDate: '2026-10-03', variance: 0.5 }, { account: 'cash', asOfDate: '2026-10-04', variance: 0 }];
  assert.equal(latestReconcile(list, 'rcbc').asOfDate, '2026-10-03');
  assert.equal(isReconciled(latestReconcile(list, 'rcbc')), true);
  assert.equal(isReconciled(list[0]), false);
  assert.equal(isReconciled(null), false);
});

test('newer reconciliation on the same date supersedes an invalidated one',()=>{
  const old={id:'old',account:'cash',asOfDate:'2026-09-30',createdAt:'2026-10-01',variance:0,invalidatedAt:'2026-10-02'};
  const next={id:'next',account:'cash',asOfDate:'2026-09-30',createdAt:'2026-10-03',variance:0};
  assert.equal(latestReconcile([old,next],'cash'),next);
  assert.equal(isReconciled(latestReconcile([next,old],'cash')),true);
});
test('missing or malformed variance never shows reconciled',()=>{
  for(const variance of [undefined,null,'',NaN,Infinity,'bad']) assert.equal(isReconciled({variance}),false);
});
test('balance math accumulates centavos exactly and rejects invalid amounts',()=>{
  const entries=[.1,.2,NaN,Infinity,-10].map(amount=>({type:'income',account:'cash',amount}));
  assert.equal(computeAccountBalance(entries,'cash'),.3);
});
