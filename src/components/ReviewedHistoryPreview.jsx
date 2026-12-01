import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { planReviewedHistoryImport } from '../lib/reviewedHistoryImport';
import './accounting.css';
const peso = cents => '₱' + (cents/100).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
export default function ReviewedHistoryPreview({ parsed, entries, accounts, onImport, onClose, onViewReport }) {
  const dialog = useRef(null);
  const [archiveUnused,setArchiveUnused] = useState(!parsed.stats.rcbcCount);
  const [busy,setBusy] = useState(false), [progress,setProgress] = useState(''), [error,setError] = useState(''), [result,setResult] = useState(null);
  const plan = useMemo(()=>planReviewedHistoryImport(parsed,entries,accounts,archiveUnused),[parsed,entries,accounts,archiveUnused]);
  useEffect(()=>{const element=dialog.current;element.showModal();return()=>element.close();},[]);
  async function submit() {
    if(busy)return;
    setBusy(true);setError('');
    try { const saved=await onImport(parsed,{archiveUnused,onProgress:setProgress});setResult(saved);setProgress(''); }
    catch(failure){setError(failure.message);}
    finally{setBusy(false);}
  }
  return createPortal(<dialog className="accounting-dialog" ref={dialog} aria-labelledby="history-import-title" onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
    <div className="accounting-dialog-header"><div><h2 id="history-import-title">Import reviewed accounting history</h2><p>{parsed.sourceLabel || 'Cash and G-Cash'} · {parsed.stats.start} – {parsed.stats.end}</p></div><button className="accounting-icon-button" aria-label="Close history import" disabled={busy} onClick={onClose}><X size={20}/></button></div>
    <div className="accounting-fields">
      <div className="accounting-field-grid"><div><strong>{parsed.stats.count.toLocaleString()} source rows</strong><p>{parsed.stats.rcbcCount ? `RCBC: ${parsed.stats.rcbcCount.toLocaleString()}` : `Cash: ${parsed.stats.cashCount.toLocaleString()} · G-Cash: ${parsed.stats.gcashCount.toLocaleString()}`}</p><p>{parsed.categories.length} category paths</p></div><div><strong>Source cash-basis profit: {peso(parsed.stats.profitCents)}</strong>{parsed.stats.rcbcCount ? <p>RCBC net movement: {peso(parsed.stats.rcbcCents)}</p> : <><p>Cash net movement: {peso(parsed.stats.cashCents)}</p><p>G-Cash net movement: {peso(parsed.stats.gcashCents)}</p></>}</div></div>
      <p className="accounting-help">{parsed.stats.rcbcCount ? 'RCBC entries use description-based category rules and retain original dates, amounts, remarks and source rows. Other workbook tabs are not imported.' : 'Keep the spreadsheet’s category, subcategory, sub-subcategory, department and classification note.'} Sales collections and net salary payments follow the cash-basis P&amp;L. Transfers retain their recorded money direction in clearing; no other account is guessed.</p>
      {parsed.stats.netSettlements && <p className="accounting-warning">Grab/GHL deposits are net sales collections. UTAK gross sales are not added again; unknown merchant deductions are not invented. {parsed.stats.correctedDates} owner-confirmed December dates corrected to 2025. {parsed.stats.reviewCount} entries have classification notes requiring review; unclear receipts and equipment/installment allocations stay outside profit.</p>}
      <p className="accounting-help">{parsed.stats.zeroRows} zero-amount rows are retained as excluded source records. Imported entries start uncleared until checked against cash counts or statements.</p>
      {!result && <><p>{plan.entriesToCreate.length.toLocaleString()} new rows · {plan.alreadyImported.toLocaleString()} already imported · {plan.accountsToCreate.length} new categories</p><label className="accounting-check"><input type="checkbox" checked={archiveUnused} disabled={busy} onChange={e=>setArchiveUnused(e.target.checked)}/>Use reviewed categories for future entries: archive {plan.accountsToArchive.length} unused old categories. They can be restored in Chart of Accounts.</label></>}
      {!!plan.conflicts.length && <div className="accounting-warning">{plan.conflicts.slice(0,5).join('\n')}</div>}
      {!!plan.possibleDuplicates.length && <div className="accounting-warning">{plan.possibleDuplicates.length} potential matches to existing entries need review. Import is blocked to prevent duplicates.</div>}
      {busy && <p role="status">{progress || 'Preparing import…'} Keep this page open.</p>}
      {error && <p className="accounting-error" role="alert">{error}</p>}
      {result && <div role="status" className={result.verified?'pnl-report-note':'accounting-warning'}><strong>{result.verified?'Import verified against the source':'Saved; review totals'}</strong><p>{result.imported.toLocaleString()} rows added · {result.alreadyImported.toLocaleString()} already present · {result.savedCount.toLocaleString()} source rows saved</p><p>{parsed.stats.rcbcCount ? `RCBC ${peso(result.rcbcCents)}` : `Cash ${peso(result.cashCents)} · G-Cash ${peso(result.gcashCents)}`} · Profit {peso(result.profitCents)}</p><p>{result.createdCategories} categories added · {result.archivedCategories} unused old categories archived</p>{!result.verified && <p>Existing app edits were preserved; saved totals differ from this source snapshot.</p>}</div>}
    </div><div className="accounting-dialog-actions"><button className="accounting-button" disabled={busy} onClick={onClose}>{result?'Done':'Cancel'}</button>{result && onViewReport && <button className="accounting-button primary" onClick={onViewReport}>View historical P&amp;L</button>}{!result&&<button className="accounting-button primary" disabled={busy||!!plan.conflicts.length||!!plan.possibleDuplicates.length} onClick={submit}>{busy?'Importing…':`Import ${plan.entriesToCreate.length.toLocaleString()} rows and categories`}</button>}</div>
  </dialog>,document.body);
}
