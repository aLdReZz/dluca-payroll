import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProfitLoss, buildProfitLossHierarchy, validateManualEntry, affectedReconciliations } from '../src/lib/profitLoss.js';
import { isReconciled } from '../src/lib/accounting.js';
import { categoriesForTxType } from '../src/lib/accounts.js';

const accounts = [
  { name: 'Sales', type: 'Revenue' }, { name: 'Ingredients', type: 'Cost of Goods Sold' },
  { name: 'Rent', type: 'Operating Expense' }, { name: 'Interest', type: 'Other Income' },
  { name: 'Other costs', type: 'Other Expense' }, { name: 'Owner capital', type: 'Equity' },
  { name: 'Customer deposits', type: 'Liability' }, { name: 'Equipment', type: 'Asset' },
];
const entry = (id, type, category, amount, extras = {}) => ({ id, date: '2026-10-17', account: 'cash', type, category, amount, ...extras });
const period = { start: '2026-10-01', end: '2026-10-31' };
const ledger = [entry('sale','income','Sales',1000), entry('purchase','expense','Ingredients',400), entry('rent','expense','Rent',200), entry('interest','income','Interest',10), entry('cost','expense','Other costs',5)];

test('manual ledger is the sole P&L source and all totals reconcile in centavos', () => {
  const r = buildProfitLoss(ledger, accounts, period);
  assert.deepEqual([r.revenue,r.cogs,r.grossProfit,r.operatingExpenses,r.operatingProfit,r.profit],[100000,40000,60000,20000,40000,40500]);
  assert.equal(r.groups.reduce((s,g) => s + (['Revenue','Other Income'].includes(g.type) ? g.cents : -g.cents),0),r.profit);
});
test('refunds reverse expenses and sales refunds reduce income regardless of money direction', () => {
  const r = buildProfitLoss([...ledger,entry('supplier-refund','income','Ingredients',20),entry('sales-return','expense','Sales',50),entry('interest-reversal','expense','Interest',2)],accounts,period);
  assert.deepEqual([r.revenue,r.cogs,r.profit],[95000,38000,37300]);
});
test('transfers, assets, liabilities, equity and excluded rows never enter profit', () => {
  const extra = [entry('transfer','transfer','Internal Transfer',500,{toAccount:'rcbc'}),entry('owner','income','Owner capital',50000),entry('deposit','income','Customer deposits',30000),entry('asset','expense','Equipment',10000),entry('excluded','expense','Rent',99999,{excluded:true})];
  const r = buildProfitLoss([...ledger,...extra],accounts,period);
  assert.equal(r.profit,40500); assert.equal(r.nonPnl.length,4); assert.equal(r.lines.length,5);
});
test('unknown incoming funds stay outside profit and unclear payments are explicit provisional expenses', () => {
  const r = buildProfitLoss([entry('unknown-in','income','',500),entry('unknown-out','expense','Deleted account',50)],accounts,period);
  assert.equal(r.profit,-5000); assert.equal(r.review.length,2);
  assert.equal(r.lines[0].category,'Uncategorized expenses');
  assert.equal(r.groups.find(g=>g.type==='Revenue').cents,0);
});
test('period boundaries, invalid dates, invalid amounts and unsupported types stay visible or outside totals', () => {
  const r=buildProfitLoss([entry('start','income','Sales',1,{date:period.start}),entry('end','income','Sales',2,{date:period.end}),entry('before','income','Sales',50,{date:'2026-09-30'}),entry('after','income','Sales',50,{date:'2026-11-01'}),entry('bad','income','Sales',50,{date:'2026-02-30'}),entry('nan','expense','Rent','abc'),entry('type','something','Sales',50)],accounts,period);
  assert.equal(r.revenue,300); assert.equal(r.invalid.length,3); assert.equal(r.lines.length,2);
});
test('category drill-down lines sum to each category and reflect amount, date and category edits', () => {
  const original=buildProfitLoss(ledger,accounts,period);
  for(const g of original.groups) for(const c of g.categories) assert.equal(c.cents,c.lines.reduce((s,l)=>s+l.cents,0));
  const moved=ledger.map(e=>e.id==='purchase'?{...e,category:'Rent',amount:450}:e);
  const r=buildProfitLoss(moved,accounts,period);
  assert.equal(r.cogs,0);assert.equal(r.operatingExpenses,65000);assert.equal(r.profit,35500);
  assert.equal(buildProfitLoss(moved.map(e=>e.id==='purchase'?{...e,date:'2026-11-01'}:e),accounts,period).profit,80500);
  assert.equal(original.cogs,40000);
});
test('centavo arithmetic, numeric strings and empty reports remain exact', () => {
  const r=buildProfitLoss([entry('a','income','Sales','0.10'),entry('b','income','Sales','0.20')],accounts,period);
  assert.equal(r.revenue,30);assert.equal(buildProfitLoss([],accounts).profit,0);
});
test('manual entries reject non-positive, imprecise amounts, impossible dates, missing categories and same-account transfers', () => {
  for(const amount of [0,-1,'abc',Infinity,1.001]) assert.ok(validateManualEntry(entry('a','expense','Rent',amount),accounts));
  assert.ok(validateManualEntry(entry('a','expense','Rent',1,{date:'2026-02-30'}),accounts));
  assert.ok(validateManualEntry(entry('a','expense','Missing category',1),accounts));
  assert.ok(validateManualEntry(entry('a','transfer','',1,{toAccount:'cash'}),accounts));
  assert.equal(validateManualEntry(entry('a','expense','',1),accounts),'');
  assert.equal(validateManualEntry(entry('a','transfer','',1,{toAccount:'gcash'}),accounts),'');
  assert.equal(validateManualEntry(entry('a','income','Ingredients',1),accounts),'');
});
test('editing dates and transfer accounts checks both original and new reconciliations', () => {
  const recs=[{account:'cash',asOfDate:'2026-10-17'},{account:'rcbc',asOfDate:'2026-10-17'},{account:'gcash',asOfDate:'2026-10-17'}];
  assert.equal(affectedReconciliations(entry('a','transfer','',1,{toAccount:'rcbc'}),entry('a','income','Sales',1,{account:'gcash',date:'2026-10-18'}),recs).length,2);
  assert.equal(affectedReconciliations(null,entry('a','income','Sales',1,{date:'2026-10-18'}),recs).length,0);
  assert.equal(isReconciled({variance:0,invalidatedAt:'2026-10-19'}),false);
});
test('category options support refunds and balance-sheet purposes in both money directions', () => {
  for(const direction of ['income','expense']) for(const a of accounts) assert.ok(categoriesForTxType(accounts,direction).includes(a.name));
});

test('hierarchy rolls up sibling accounts, refunds and parent postings without double counting', () => {
  const definitions = [
    { name: 'Expenses › Payroll', type: 'Operating Expense' },
    { name: 'Expenses › Payroll › Wages', type: 'Operating Expense' },
    { name: 'Expenses › Payroll › Benefits', type: 'Operating Expense' },
  ];
  const result = buildProfitLoss([
    entry('parent', 'expense', definitions[0].name, 10),
    entry('wages', 'expense', definitions[1].name, 200),
    entry('refund', 'income', definitions[1].name, 20),
    entry('benefits', 'expense', definitions[2].name, 30),
  ], definitions, period);
  const group = result.groups.find(g => g.type === 'Operating Expense');
  const before = JSON.stringify(group);
  const [payroll] = buildProfitLossHierarchy(group);
  assert.equal(payroll.label, 'Payroll');
  assert.equal(payroll.cents, group.cents);
  assert.equal(payroll.cents, 22000);
  assert.equal(payroll.ownCents, 1000);
  assert.equal(payroll.ownCents + payroll.children.reduce((sum, node) => sum + node.cents, 0), payroll.cents);
  const detail = result.lines.filter(line => payroll.categories.includes(line.category));
  assert.equal(detail.length, 4);
  assert.equal(detail.reduce((sum, line) => sum + line.cents, 0), payroll.cents);
  assert.equal(JSON.stringify(group), before);
});
test('hierarchy retains separate same-name leaves and custom paths with stable keys', () => {
  const group = { type: 'Operating Expense', categories: [
    { category: 'Expenses › Office › Supplies', cents: 100 },
    { category: 'Expenses › Kitchen › Supplies', cents: 200 },
    { category: 'Special projects › Opening › Supplies', cents: 300 },
    { category: 'Rent', cents: 400 },
  ] };
  const nodes = buildProfitLossHierarchy(group);
  assert.equal(nodes.reduce((sum, node) => sum + node.cents, 0), 1000);
  assert.equal(nodes.find(node => node.label === 'Special projects').children[0].children[0].cents, 300);
  assert.notEqual(nodes.find(node => node.label === 'Office').children[0].key, nodes.find(node => node.label === 'Kitchen').children[0].key);
  assert.deepEqual(buildProfitLossHierarchy({ ...group, categories: [...group.categories].reverse() }), nodes);
});
test('cash-basis clearing accounts group under their report section without changing source classifications', () => {
  const category = 'Other Current Assets › Sales clearing › GCash sales collections';
  const result = buildProfitLoss([entry('sale', 'income', category, 125)], [{ name: category, type: 'Asset', reportTreatment: 'cash-sales-collection' }]);
  const group = result.groups.find(g => g.type === 'Revenue');
  const [clearing] = buildProfitLossHierarchy(group);
  assert.equal(clearing.label, 'Sales clearing');
  assert.equal(clearing.children[0].label, 'GCash sales collections');
  assert.deepEqual(clearing.categories, [category]);
  assert.equal(clearing.cents, result.revenue);
});
