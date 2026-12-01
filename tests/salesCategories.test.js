import test from 'node:test';
import assert from 'node:assert/strict';
import { planSalesCategories, restaurantSalesName } from '../src/lib/salesCategories.js';
import { buildProfitLoss } from '../src/lib/profitLoss.js';
import { historyAccountTotals } from '../src/lib/reviewedHistoryImport.js';
const names=['Income › Restaurant sales › Food and beverage sales','Other Current Assets › Sales clearing › Cash sales collections','Other Current Assets › Sales clearing › Card sales settlements','Other Current Assets › Sales clearing › Grab sales settlements','Other Current Assets › Sales clearing › GCash sales collections'];
test('sales grouping merges cash categories, keeps balances and profit, and is safe to repeat',()=>{
 const accounts=names.map((name,i)=>({id:String(i),name,type:i?'Asset':'Revenue',reportTreatment:i?'cash-sales-collection':'standard'}));
 const entries=names.map((category,i)=>({id:'entry'+i,date:'2026-10-01',category,categoryId:String(i),type:'income',amount:100,account:i<2?'cash':i===4?'gcash':'rcbc'}));
 const before=buildProfitLoss(entries,accounts);const plan=planSalesCategories(entries,accounts);
 assert.equal(plan.categories.length,4);assert.equal(plan.archive.length,1);assert.equal(plan.updates.length,5);
 const changed=accounts.map(a=>[...plan.categories,...plan.archive].find(x=>x.id===a.id)||a);
 const updated=entries.map(e=>({...e,...plan.updates.find(x=>x.id===e.id)}));
 assert.equal(new Set(updated.map(e=>e.categoryId)).size,4);
 assert.equal(buildProfitLoss(updated,changed).profit,before.profit);
 assert.deepEqual(historyAccountTotals(updated),historyAccountTotals(entries));
 assert.equal(planSalesCategories(updated,changed).updates.length,0);
 assert.equal(planSalesCategories(updated,changed).categories.length,0);
 assert.equal(planSalesCategories(updated,changed).archive.length,0);
 assert.equal(updated[0].salesCategoryBefore.category,names[0]);
});
test('category aliases leave unrelated sales adjustments and other income unchanged',()=>{
 assert.equal(restaurantSalesName('Income › Sales adjustments › Discounts'),'Income › Sales adjustments › Discounts');
 assert.equal(restaurantSalesName(names[2]),'Income › Restaurant sales › RCBC sales');
});
