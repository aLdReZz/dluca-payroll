import test from 'node:test';
import assert from 'node:assert/strict';
import { ledgerPatch, reconciliationInvalidations, ledgerFingerprint } from '../src/lib/accountingWrites.js';
import { buildProfitLoss } from '../src/lib/profitLoss.js';
const accounts=[{id:'food',name:'Food',type:'Cost of Goods Sold'},{id:'rent',name:'Rent',type:'Operating Expense'}];
const original={id:'e',date:'2026-09-01',type:'expense',account:'cash',amount:100,category:'Food',categoryId:'food',status:'cleared'};
const recs=[{id:'cash',account:'cash',asOfDate:'2026-09-30'},{id:'bank',account:'rcbc',asOfDate:'2026-09-30'},{id:'earlier',account:'cash',asOfDate:'2026-08-31'}];
test('bulk category edits change the stable category ID and P&L section together',()=>{
  const next=ledgerPatch(original,{category:'Rent'},accounts);
  assert.equal(next.categoryId,'rent');
  const pnl=buildProfitLoss([next],accounts);
  assert.equal(pnl.cogs,0);
  assert.equal(pnl.operatingExpenses,10000);
  assert.equal(original.categoryId,'food');
});
test('adding, deleting, clearing and excluding backdated entries invalidate reconciliation',()=>{
  for(const change of [{before:null,after:original},{before:original,after:null},{before:original,after:{...original,status:'uncleared'}},{before:original,after:{...original,excluded:true}}]) {
    assert.deepEqual(reconciliationInvalidations([change],recs,'now').map(r=>r.id),['cash']);
  }
});
test('moving an entry between accounts invalidates both histories once',()=>{
  const changes=[{before:original,after:{...original,account:'rcbc'}},{before:original,after:null}];
  assert.deepEqual(reconciliationInvalidations(changes,recs,'now').map(r=>r.id),['cash','bank']);
  assert.equal(recs[0].invalidatedAt,undefined);
});
test('memo or category corrections do not invalidate unchanged bank balances',()=>{
  assert.deepEqual(reconciliationInvalidations([{before:original,after:{...original,category:'Rent',description:'corrected'}}],recs,'now'),[]);
});
test('central write validation blocks invalid values and transfers',()=>{
  assert.throws(()=>ledgerPatch(original,{amount:-1},accounts),/positive/);
  assert.throws(()=>ledgerPatch(original,{date:'2026-02-30'},accounts),/date/);
  assert.throws(()=>ledgerPatch(original,{type:'transfer',toAccount:'cash'},accounts),/different/);
});
test('repeat CSV matching normalizes text and numeric representations',()=>{
  assert.equal(ledgerFingerprint({...original,payee:' ABC ',description:'Memo'}),ledgerFingerprint({...original,payee:'abc',amount:'100.00',description:'memo'}));
});
