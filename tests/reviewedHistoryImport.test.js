import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {parseReviewedHistory,planReviewedHistoryImport,historyFingerprint} from '../src/lib/reviewedHistoryImport.js';
import {buildProfitLoss} from '../src/lib/profitLoss.js';
const header=['Date','Category','Sub Category','Sub-Sub Category','Type','Description','Amount','Department','Bank','Cash balance (row order)','Original Category','Original Sub Category','Original Sub-Sub Category','Classification note'];
const chart=[['Category','Sub Category','Sub-Sub Category','Report','When to use'],
 ['Income','Restaurant sales','Food sales','Profit & Loss','Food sales'],
 ['Expenses','Restaurant supplies','Small equipment','Profit & Loss','Owner approved expense'],
 ['Other Current Assets','Sales clearing','GCash sales collections','Balance Sheet','Match to POS'],
 ['Other Current Liabilities','Staff amounts payable','Net salary payments','Balance Sheet','Match payroll'],
 ['Other Current Assets','Cash transfers','Transfers between own accounts','Balance Sheet','Match transfers'],
 ['Equity','Owner funds','Owner contributions','Balance Sheet','Capital'],
];
const cash=[['2026-10-17','Income','Restaurant sales','Food sales','Income','Daily sales',1000,'Store','Cash',1000,'Sales','Old','Old detail','Reviewed'],
 ['2026-10-17','Expenses','Restaurant supplies','Small equipment','Expense','Microwave',200,'Kitchen','Cash',800,'Equipment','','','Owner says expense'],
 ['2026-10-17','Other Current Liabilities','Staff amounts payable','Net salary payments','Expense','Salary',300,'Store','Cash',500,'Payroll','','','Net wages'],
 ['2026-10-17','Equity','Owner funds','Owner contributions','Income','Owner funding',5000,'Store','Cash',5500,'Capital','','','Confirmed owner'],
 ['2026-10-18','','','','','','','','','','','','',''],
];
const gcash=[['2026-10-17','Other Current Assets','Sales clearing','GCash sales collections','Income','GCash receipts',600,'Store','Gcash',600,'Sales','','','Reviewed sales'],
 ['2026-10-17','Other Current Assets','Cash transfers','Transfers between own accounts','Income','Cash-in',100,'Store','Gcash',700,'Cash-in','','','Own accounts'],
 ['2026-10-18','Other Current Assets','Sales clearing','GCash sales collections','Income','No sales',0,'Store','Gcash',700,'Sales','','','Zero source'],
];
function file(c=cash,g=gcash,table=chart) {
 const w=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet([header,...c]),'Cash');
 const gHeader=[...header.slice(0,6),'Answer',...header.slice(6)];
 XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet([gHeader,...g.map(row=>[...row.slice(0,6),'',...row.slice(6)])]),'G-Cash ');
 XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet(table),'Chart of Accounts');
 return XLSX.write(w,{type:'buffer',bookType:'xlsx'});
}
test('reviewed importer reads G-Cash amount in H and whitespace sheet names, preserving all source classifications',()=>{
 const p=parseReviewedHistory(file());
 assert.equal(p.stats.count,7);assert.equal(p.stats.cashCount,4);assert.equal(p.stats.gcashCount,3);assert.equal(p.stats.zeroRows,1);
 assert.equal(p.stats.cashCents,550000);assert.equal(p.stats.gcashCents,70000);assert.equal(p.stats.profitCents,110000);
 assert.equal(p.entries[1].department,'Kitchen');assert.equal(p.entries[1].classificationNote,'Owner says expense');assert.equal(p.entries[1].sourceRow,3);
 assert.deepEqual(p.entries[1].sourceOriginalCategoryPath,['Equipment','','']);
 assert.equal(p.entries.find(e=>e.payee==='No sales').excluded,true);
 assert.ok(p.categories.some(a=>a.type==='Equity'));assert.equal(p.entries.find(e=>e.payee==='Cash-in').type,'income');
});
test('same-file retries skip all saved IDs and preserve subsequent manual edits',()=>{
 const p=parseReviewedHistory(file());const saved=p.entries.map(e=>({...e,amount:e.amount+1}));
 const plan=planReviewedHistoryImport(parseReviewedHistory(file()),saved,p.categories);
 assert.equal(plan.entriesToCreate.length,0);assert.equal(plan.alreadyImported,7);assert.equal(plan.accountsToCreate.length,0);
 assert.equal(saved[0].amount,1001);
});
test('identical legitimate repeated source payments are retained and row reordering preserves IDs',()=>{
 const payment=cash[1]; const a=parseReviewedHistory(file([payment,payment],[]));const b=parseReviewedHistory(file([payment,payment].reverse(),[]));
 assert.equal(a.entries.length,2);assert.equal(new Set(a.entries.map(e=>e.id)).size,2);assert.deepEqual(a.entries.map(e=>e.id),b.entries.map(e=>e.id));
 const c=parseReviewedHistory(file([cash[0],cash[1]],[]));const d=parseReviewedHistory(file([cash[1],cash[0]],[]));
 assert.deepEqual(c.entries.map(e=>e.id).sort(),d.entries.map(e=>e.id).sort());
});
test('possible legacy/manual duplicates are surfaced and used old categories are not archived',()=>{
 const p=parseReviewedHistory(file());const old={...p.entries[0],id:'manual',sourceSpreadsheetId:''};
 const oldAccount={id:'old',name:old.category,type:'Revenue'};
 const plan=planReviewedHistoryImport(p,[old],[oldAccount,{id:'unused',name:'Old misc',type:'Operating Expense'}]);
 assert.equal(plan.possibleDuplicates.length,1);assert.equal(plan.accountsToArchive.length,1);assert.equal(plan.accountsToArchive[0].id,'unused');
 assert.equal(historyFingerprint(old),historyFingerprint(p.entries[0]));
});
test('category conflicts are blocked and all unused chart definitions are imported',()=>{
 const extra=[...chart,['Expenses','Utilities','Water','Profit & Loss','Water costs']];
 const p=parseReviewedHistory(file(cash,gcash,extra));
 assert.equal(p.categories.length,7);assert.ok(p.categories.some(a=>a.categoryPath[2]==='Water'));
 const wrong={...p.categories[0],type:'Asset'};assert.equal(planReviewedHistoryImport(p,[],[wrong]).conflicts.length,1);
});
test('bad monetary rows and unreviewed workbooks fail instead of being guessed or silently skipped',()=>{
 for(const modification of [{6:-2},{6:1.111},{0:'2026-02-30'},{4:'Transfer'},{3:''}]) {
  const row=[...cash[0]];for(const [index,value] of Object.entries(modification))row[index]=value;
  assert.throws(()=>parseReviewedHistory(file([row],[])));
 }
 assert.throws(()=>parseReviewedHistory(file(cash,gcash,[chart[0],['Unknown type','Anything','Thing','P&L','']])));
});
test('cash-basis exceptions remain linked to category IDs through renames and refunds',()=>{
 const p=parseReviewedHistory(file());const definitions=p.categories.map(a=>({...a,name:`Renamed ${a.id}`}));
 assert.equal(buildProfitLoss(p.entries,definitions).profit,110000);
 const salary=p.entries.find(e=>e.payee==='Salary');
 assert.equal(buildProfitLoss([{...salary,type:'income'}],p.categories).profit,30000);
});
