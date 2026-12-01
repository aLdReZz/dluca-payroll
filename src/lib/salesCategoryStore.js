import { captureWriteSession, assertWritesReady } from './writeSafety';
import { readWriteLock } from './recordStore';
import { collection, doc, getDocs, runTransaction, serverTimestamp, setDoc } from 'firebase/firestore';
import { firestoreDb } from './firebase';
import { planSalesCategories } from './salesCategories';
import { historyAccountTotals } from './reviewedHistoryImport';
import { buildProfitLoss } from './profitLoss';
const records = snapshot => snapshot.docs.map(d => ({ ...d.data(), id: d.id }));

export async function groupRestaurantSales(byName) {
  const lease = captureWriteSession();
  const [es, cs] = await Promise.all([getDocs(collection(firestoreDb,'ledgerEntries')), getDocs(collection(firestoreDb,'chartOfAccounts'))]);
  const entries = records(es), accounts = records(cs), plan = planSalesCategories(entries, accounts);
  const before = { balances: historyAccountTotals(entries).accountCents, profit: buildProfitLoss(entries,accounts).profit };
  const now = new Date().toISOString();
  const categories = [...plan.categories,...plan.archive];
  await runTransaction(firestoreDb, async transaction => {
    assertWritesReady(lease); await readWriteLock(transaction);
    const refs = categories.map(c => doc(firestoreDb,'chartOfAccounts',c.id));
    const current = await Promise.all(refs.map(ref=>transaction.get(ref)));
    current.forEach((s,i) => { const original=accounts.find(c=>c.id===categories[i].id); if (!s.exists() || ['name','type','reportTreatment','archived'].some(key=>s.data()[key]!==original[key])) throw new Error('Categories changed during setup. Please reopen the preview.'); });
    categories.forEach((c,i)=>transaction.set(refs[i],{...c,updatedAt:now,updatedBy:byName,_writeAt:serverTimestamp(),_writeVersion:(current[i].data()._writeVersion||0)+1},{merge:true}));
  });
  for(let offset=0;offset<plan.updates.length;offset+=100) {
    const batch=plan.updates.slice(offset,offset+100);
    await runTransaction(firestoreDb,async transaction=>{
      assertWritesReady(lease); await readWriteLock(transaction);
      const refs=batch.map(e=>doc(firestoreDb,'ledgerEntries',e.id));
      const current=await Promise.all(refs.map(ref=>transaction.get(ref)));
      current.forEach((s,i)=>{
        const original=entries.find(e=>e.id===batch[i].id),value=s.data();
        if(!s.exists()||value.category!==original.category||value.categoryId!==original.categoryId) throw new Error('An entry category changed during setup. Please retry; completed changes are safe to keep.');
      });
      batch.forEach((e,i)=>transaction.set(refs[i],{category:e.category,categoryId:e.categoryId,updatedAt:now,updatedBy:byName,_writeAt:serverTimestamp(),_writeVersion:(current[i].data()._writeVersion||0)+1},{merge:true}));
    });
  }
  const [savedEs,savedCs]=await Promise.all([getDocs(collection(firestoreDb,'ledgerEntries')),getDocs(collection(firestoreDb,'chartOfAccounts'))]);
  const afterEntries=records(savedEs),afterAccounts=records(savedCs);
  const after={balances:historyAccountTotals(afterEntries).accountCents,profit:buildProfitLoss(afterEntries,afterAccounts).profit};
  const verified=before.profit===after.profit&&['cash','gcash','rcbc'].every(key=>(before.balances[key]||0)===(after.balances[key]||0))&&planSalesCategories(afterEntries,afterAccounts).updates.length===0;
  const result={entriesUpdated:plan.updates.length,categoriesGrouped:plan.categories.length,verified,before,after,completedAt:now};
  await setDoc(doc(firestoreDb,'app_data','restaurant-sales-grouping-v1'),result,{merge:true});
  return result;
}
