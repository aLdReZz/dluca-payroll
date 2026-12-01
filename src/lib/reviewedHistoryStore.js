import { captureWriteSession, assertWritesReady } from './writeSafety';
import { readWriteLock } from './recordStore';
import { collection, doc, getDocs, runTransaction, serverTimestamp, setDoc, arrayUnion } from 'firebase/firestore';
import { firestoreDb } from './firebase';
import { historyHash, historyAccountTotals, planReviewedHistoryImport } from './reviewedHistoryImport';
import { buildProfitLoss, toCentavos } from './profitLoss';

const records = snapshot => snapshot.docs.map(d => ({ ...d.data(), id: d.id }));
const chunks = (items, size = 100) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

// Create-only writes: retries never overwrite existing transactions or later
// owner edits. Every batch reads all candidate ids before writing any records.
export async function importReviewedHistory(parsed, { byName, archiveUnused = true, onProgress = () => {} } = {}) {
  const lease = captureWriteSession();
  onProgress('Checking current records…');
  const [entrySnapshot, categorySnapshot, reconciliationSnapshot] = await Promise.all([
    getDocs(collection(firestoreDb,'ledgerEntries')), getDocs(collection(firestoreDb,'chartOfAccounts')), getDocs(collection(firestoreDb,'reconciliations')),
  ]);
  const existingEntries = records(entrySnapshot), existingAccounts = records(categorySnapshot);
  const plan = planReviewedHistoryImport(parsed,existingEntries,existingAccounts,archiveUnused);
  if (plan.conflicts.length) throw new Error(plan.conflicts.slice(0,5).join('\n'));
  if (plan.possibleDuplicates.length) throw new Error(`${plan.possibleDuplicates.length} possible matches to existing manual/legacy entries need review before importing. Nothing has been imported.`);
  const sourceIds = new Set(parsed.entries.map(e=>e.id));
  if (existingEntries.some(e=>e.sourceSpreadsheetId === parsed.sourceId && !sourceIds.has(e.id))) {
    throw new Error('Previously imported source rows have changed or disappeared. Review the changed records before importing a different history snapshot. Existing records have been kept.');
  }
  const now = new Date().toISOString();
  const importId = `reviewed-history-${historyHash(parsed.sourceId)}`;
  const manifest = doc(firestoreDb,'app_data',importId);
  await runTransaction(firestoreDb,async transaction => {
    assertWritesReady(lease); await readWriteLock(transaction);
    const current = await transaction.get(manifest);
    if (!current.exists()) transaction.set(manifest, {
      sourceSpreadsheetId: parsed.sourceId, startedAt: now, createdBy: byName || 'Owner',
      previousUnusedAccounts: plan.accountsToArchive, expectedSource: parsed.stats, createdEntryIds: [], createdCategoryIds: [], status: 'in progress',
    });
  });
  let createdCategories = 0, imported = 0;
  try {
    for (const batch of chunks(plan.accountsToCreate)) {
      const ids = await runTransaction(firestoreDb,async transaction => {
    assertWritesReady(lease); await readWriteLock(transaction);
        const references = batch.map(a=>doc(firestoreDb,'chartOfAccounts',a.id));
        const snapshots = await Promise.all(references.map(ref=>transaction.get(ref)));
        const created = [];
        snapshots.forEach((snapshot,i) => {
          if (!snapshot.exists()) { transaction.set(references[i],{...batch[i],createdAt:now,createdBy:byName || 'Owner',_writeAt:serverTimestamp(),_writeVersion:1}); created.push(batch[i].id); }
        });
        return created;
      });
      createdCategories += ids.length;
      if (ids.length) await setDoc(manifest,{createdCategoryIds:arrayUnion(...ids)},{merge:true});
    }
    for (const batch of chunks(plan.entriesToCreate)) {
      const ids = await runTransaction(firestoreDb,async transaction => {
    assertWritesReady(lease); await readWriteLock(transaction);
        const references = batch.map(e=>doc(firestoreDb,'ledgerEntries',e.id));
        const snapshots = await Promise.all(references.map(ref=>transaction.get(ref)));
        const created = [];
        snapshots.forEach((snapshot,i) => {
          if (!snapshot.exists()) { transaction.set(references[i],{...batch[i],importBatchId:importId,createdAt:now,updatedAt:now,createdBy:byName || 'Owner',updatedBy:byName || 'Owner',_writeAt:serverTimestamp(),_writeVersion:1}); created.push(batch[i].id); }
        });
        return created;
      });
      imported += ids.length;
      if (ids.length) await setDoc(manifest,{createdEntryIds:arrayUnion(...ids),status:'in progress'},{merge:true});
      onProgress(`Imported ${imported.toLocaleString()} of ${plan.entriesToCreate.length.toLocaleString()} new source rows…`);
    }
    for (const batch of chunks(plan.accountsToArchive)) {
      await runTransaction(firestoreDb,async transaction => {
    assertWritesReady(lease); await readWriteLock(transaction);
        const refs = batch.map(a=>doc(firestoreDb,'chartOfAccounts',a.id));
        const snapshots = await Promise.all(refs.map(ref=>transaction.get(ref)));
        snapshots.forEach((snapshot,i)=>{ if(snapshot.exists()) transaction.set(refs[i],{archived:true,archivedAt:now,archivedByImport:importId,_writeAt:serverTimestamp(),_writeVersion:(snapshot.data()._writeVersion||0)+1},{merge:true}); });
      });
    }
    // Importing old money movement requires existing reconciliations to be checked again.
    if (imported) for (const r of records(reconciliationSnapshot)) {
      if (parsed.entries.some(e=>!e.excluded && e.account===r.account && e.date<=r.asOfDate)) await runTransaction(firestoreDb, async transaction => { assertWritesReady(lease); await readWriteLock(transaction); const ref = doc(firestoreDb,'reconciliations',r.id), snap = await transaction.get(ref); if (snap.exists()) transaction.set(ref, { invalidatedAt:now, _writeAt:serverTimestamp(),_writeVersion:(snap.data()._writeVersion||0)+1 }, {merge:true}); });
    }
    onProgress('Verifying saved records and report totals…');
    const [savedEntrySnapshot,savedAccountSnapshot] = await Promise.all([getDocs(collection(firestoreDb,'ledgerEntries')),getDocs(collection(firestoreDb,'chartOfAccounts'))]);
    const saved = records(savedEntrySnapshot).filter(e=>sourceIds.has(e.id));
    const savedAccounts = records(savedAccountSnapshot);
    const report = buildProfitLoss(saved,savedAccounts);
    const cashCents = saved.filter(e=>e.account==='cash').reduce((s,e)=>s+toCentavos(e.amount)*(e.type==='income'?1:-1),0);
    const gcashCents = saved.filter(e=>e.account==='gcash').reduce((s,e)=>s+toCentavos(e.amount)*(e.type==='income'?1:-1),0);
    const totals = historyAccountTotals(saved);
    const matches = (actual, expected) => Object.keys({ ...actual, ...expected }).every(key => (actual[key] || 0) === (expected[key] || 0));
    const accountsMatch = parsed.stats.accountCents ? matches(totals.accountCents, parsed.stats.accountCents)
      : cashCents===parsed.stats.cashCents && gcashCents===parsed.stats.gcashCents;
    const monthsMatch = !parsed.stats.monthAccountCents || matches(totals.monthAccountCents, parsed.stats.monthAccountCents);
    const verified = saved.length===parsed.stats.count && accountsMatch && monthsMatch && report.profit===parsed.stats.profitCents;
    const result = { imported, alreadyImported: parsed.stats.count-imported, createdCategories, archivedCategories: plan.accountsToArchive.length,
      savedCount:saved.length, cashCents,gcashCents,rcbcCents:totals.accountCents.rcbc || 0, ...totals, monthsMatch, profitCents:report.profit,verified,importId };
    await setDoc(manifest,{status:verified?'complete':'review totals',lastCompletedAt:new Date().toISOString(),lastResult:result},{merge:true});
    return result;
  } catch (error) {
    await setDoc(manifest,{status:'incomplete; safe to retry',lastError:String(error.message).slice(0,500),lastAttemptAt:new Date().toISOString()},{merge:true}).catch(()=>{});
    throw new Error(`Import stopped: ${error.message}. Any saved rows have stable source IDs; retrying will skip them instead of duplicating them.`, { cause: error });
  }
}
