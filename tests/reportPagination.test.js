import test from 'node:test';
import assert from 'node:assert/strict';
import { getListPage } from '../src/lib/listPagination.js';
import { selectReportLines, filterReportLines, sumReportCents } from '../src/lib/reportDetails.js';
import { buildProfitLoss, PNL_TYPES } from '../src/lib/profitLoss.js';
import { computeAccountBalance } from '../src/lib/accounting.js';
const accounts = [{ name: 'Sales', type: 'Revenue' }, { name: 'Ingredients', type: 'Cost of Goods Sold' }, { name: 'Rent', type: 'Operating Expense' }, { name: 'Capital', type: 'Equity' }];
const ledger = Array.from({length:127},(_,i)=>({ id:`entry-${String(i).padStart(3,'0')}`, date:'2026-10-01', type:i%3?'expense':'income', category:i%3?'Ingredients':'Sales', account:i%2?'cash':'gcash', amount:(i+1)/100, payee:`Supplier ${i}`, description:i===126?'Find the last receipt':'', status:i%2?'cleared':'uncleared' }));
ledger.push({ id:'refund',date:'2026-10-01',type:'income',category:'Ingredients',account:'cash',amount:0.3,status:'cleared' },{id:'transfer',date:'2026-10-01',type:'transfer',account:'cash',toAccount:'gcash',amount:1,status:'cleared'}, { id:'capital',date:'2026-10-01',type:'income',category:'Capital',account:'cash',amount:100 }, { id:'excluded',date:'2026-10-01',type:'income',category:'Sales',amount:999,account:'cash',excluded:true }, { id:'future',date:'2026-11-01',type:'income',category:'Sales',account:'cash',amount:1000 });
const period={start:'2026-10-01',end:'2026-10-31'};
test('every P&L page reconstructs full Net Income without including transfers, equity or excluded/future entries',()=>{
 const report=buildProfitLoss(ledger,accounts,period),before=JSON.stringify(report);
 const lines=filterReportLines(selectReportLines(report,{types:PNL_TYPES,profit:true}));
 assert.equal(sumReportCents(lines),report.profit);let cents=0;const ids=[];
 for(let i=1;i<=getListPage(lines).pageCount;i++){const page=getListPage(lines,i);assert.ok(page.rows.length<=50);cents+=sumReportCents(page.rows);ids.push(...page.rows.map(l=>l.entry.id));assert.equal(sumReportCents(lines),report.profit);}
 assert.equal(cents,report.profit);assert.equal(new Set(ids).size,128);assert.equal(JSON.stringify(report),before);
});
test('category drill-down and refund amounts match the report across page boundaries',()=>{
 const report=buildProfitLoss(ledger,accounts,period);
 for(const group of report.groups)for(const category of group.categories){const lines=selectReportLines(report,{category:category.category,types:[group.type]});assert.equal(sumReportCents(lines),category.cents);}
 const ingredients=selectReportLines(report,{categories:['Ingredients'],types:['Cost of Goods Sold']});assert.ok(ingredients.find(l=>l.entry.id==='refund').cents<0);
});
test('search covers records off the first page without changing report total',()=>{
 const lines=selectReportLines(buildProfitLoss(ledger,accounts,period),{profit:true});
 const total=sumReportCents(lines),filtered=filterReportLines(lines,' LAST receipt ');
 assert.deepEqual(filtered.map(l=>l.entry.id),['entry-126']);assert.equal(sumReportCents(lines),total);assert.equal(getListPage(filtered,999).page,1);
 assert.deepEqual(filterReportLines(lines,'nothing matches'),[]);
});
test('amount/date/category edits refresh full totals and clamp a now-shorter last page',()=>{
 const original=buildProfitLoss(ledger,accounts,period);
 const changed=ledger.map(e=>e.id==='entry-126'?{...e,amount:5.25,category:'Rent',type:'expense'}:e);
 const edited=buildProfitLoss(changed,accounts,period);assert.equal(edited.profit,original.profit-652);
 assert.equal(sumReportCents(selectReportLines(edited,{types:PNL_TYPES,profit:true})),edited.profit);
 const moved=buildProfitLoss(changed.map(e=>e.id==='entry-126'?{...e,date:'2026-11-01'}:e),accounts,period);
 assert.equal(moved.profit,edited.profit+525);
 const single=getListPage(selectReportLines(edited,{category:'Rent'}),3);assert.equal(single.page,1);assert.equal(single.rows.length,1);
});
test('closed details do not traverse report rows; invalid review amounts stay safe',()=>{
 assert.deepEqual(selectReportLines({get lines(){throw Error('closed list was read')}},null),[]);
 const review=selectReportLines({review:[{type:'transfer',amount:100}],invalid:[{type:'expense',amount:'invalid'}]},{kind:'review'});
 assert.equal(sumReportCents(review),0);
});
test('reconciliation balances cover cleared entries on all pages, including both transfer directions',()=>{
 const original=structuredClone(ledger),asOf='2026-10-31';
 for(const account of ['cash','gcash','rcbc']){
  const entries=ledger.filter(e=>!e.excluded&&(e.account===account||(e.type==='transfer'&&e.toAccount===account))&&e.date<=asOf);
  const cleared=entries.filter(e=>e.status==='cleared');const balance=computeAccountBalance(cleared,account,asOf,50.2);
  for(let p=1;p<=getListPage(entries).pageCount;p++){assert.ok(getListPage(entries,p).rows.length<=50);assert.equal(computeAccountBalance(cleared,account,asOf,50.2),balance);}
  const changed=entries.map((e,i)=>i===entries.length-1?{...e,status:e.status==='cleared'?'uncleared':'cleared'}:e);
  const total=computeAccountBalance(entries,account,asOf,50.2);assert.equal(computeAccountBalance(changed,account,asOf,50.2),total);
 }
 assert.deepEqual(ledger,original);
});
test('pagination handles empty, invalid pages, final partial page and a shrinking dataset',()=>{
 assert.deepEqual(getListPage([],100),{rows:[],page:1,pageCount:1,total:0,start:0,end:0});
 assert.equal(getListPage(ledger,-1).start,1);assert.equal(getListPage(ledger,NaN).page,1);
 const last=getListPage(ledger,999);assert.equal(last.end,ledger.length);assert.equal(last.rows.length,ledger.length%50);
 assert.equal(getListPage([ledger[0]],last.page).page,1);
});
