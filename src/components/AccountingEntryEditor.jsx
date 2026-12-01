import { useFormDraft } from '../lib/useFormDraft';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { format } from 'date-fns';
import { affectedReconciliations, MONEY_ACCOUNTS, validateManualEntry } from '../lib/profitLoss';
import './accounting.css';

export default function AccountingEntryEditor({ entry, accounts = [], reconciliations = [], onSave, onClose }) {
  const dialog = useRef(null);
  const [draft, setDraft] = useState(() => ({
    date: entry?.date || format(new Date(), 'yyyy-MM-dd'),
    type: entry?.type || 'expense', account: entry?.account || 'cash',
    toAccount: entry?.toAccount || '', category: accounts.find(a => entry?.categoryId && a.id === entry.categoryId)?.name || entry?.category || '',
    payee: entry?.payee || '', description: entry?.description || '',
    amount: entry?.amount == null ? '' : String(entry.amount),
    status: entry?.status || 'uncleared', excluded: !!entry?.excluded,
    reviewRequired: !!entry?.reviewRequired,
  }));
  const canDiscard = useFormDraft(draft, true, `ledger-draft:${entry?.id || 'new'}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [acknowledged, setAcknowledged] = useState('');
  const affected = affectedReconciliations(entry?.id ? entry : null, draft, reconciliations);
  const warningKey = JSON.stringify([draft.date, draft.amount, draft.type, draft.account, draft.toAccount, draft.category, draft.excluded]);
  const categoryAccount = accounts.find(a => a.name === draft.category);
  const isSales = categoryAccount?.type === 'Revenue' || categoryAccount?.reportTreatment === 'cash-sales-collection';
  const isSalary = categoryAccount?.reportTreatment === 'cash-payroll-payment' || categoryAccount?.id === 'acc-payroll' || /› Salaries and wages$/.test(categoryAccount?.name || '');
  const availableAccounts = accounts.filter(a => !a.archived || a.name === draft.category);
  const set = (key, value) => setDraft(previous => ({ ...previous, [key]: value }));
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  async function closeEditor() { if (!busy && await canDiscard()) onClose(); }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const next = {
      ...draft, amount: Number(draft.amount), payee: draft.payee.trim(), description: draft.description.trim(),
      category: draft.type === 'transfer' ? 'Internal Transfer' : draft.category,
      categoryId: draft.type === 'transfer' ? '' : accounts.find(a => a.name === draft.category)?.id || '',
      toAccount: draft.type === 'transfer' ? draft.toAccount : '',
    };
    const problem = validateManualEntry(next, accounts);
    if (problem) { setError(problem); return; }
    if (affected.length && acknowledged !== warningKey) { setError('Confirm that you will check the affected reconciliation again.'); return; }
    setBusy(true); setError('');
    try {
      const result = await onSave({ ...next, ...(entry?.id ? { id: entry.id } : {}) });
      if (result === false) throw new Error('The transaction could not be saved. Your entry is still here; check your connection and retry.');
      onClose();
    } catch (failure) {
      setError(failure.message || 'Could not save this transaction. Please retry.');
      setBusy(false);
    }
  }

  return createPortal(
    <dialog ref={dialog} className="accounting-dialog entry-editor" aria-labelledby="entry-title"
      onCancel={event => { event.preventDefault(); if (!busy) closeEditor(); }}>
      <div className="accounting-dialog-header">
        <div><h2 id="entry-title">{entry?.id ? 'Edit transaction' : 'New transaction'}</h2><p>Record money received, paid or moved between accounts.</p></div>
        <button type="button" className="accounting-icon-button" aria-label="Close transaction editor" disabled={busy} onClick={closeEditor}><X size={20} /></button>
      </div>
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="accounting-fields">
          <div className="accounting-type-options" aria-label="Transaction type">
            {[['income', 'Money in'], ['expense', 'Money out'], ['transfer', 'Transfer']].map(([type, label]) =>
              <button type="button" key={type} aria-pressed={draft.type === type} onClick={() => setDraft(previous => ({ ...previous, type, category: type === 'transfer' ? '' : previous.type === 'transfer' ? '' : previous.category }))}>{label}</button>)}
          </div>
          <div className="accounting-field-grid">
            <label>Date<input type="date" required value={draft.date} onChange={e => set('date', e.target.value)} /></label>
            <label>{draft.type === 'transfer' ? 'From account' : draft.type === 'income' ? 'Received into' : 'Paid from'}
              <select value={draft.account} onChange={e => set('account', e.target.value)}>{MONEY_ACCOUNTS.map(a => <option value={a.value} key={a.value}>{a.label}</option>)}</select>
            </label>
          </div>
          {draft.type === 'transfer' ? <label>To account<select required value={draft.toAccount} onChange={e => set('toAccount', e.target.value)}>
            <option value="">Choose destination</option>{MONEY_ACCOUNTS.filter(a => a.value !== draft.account).map(a => <option value={a.value} key={a.value}>{a.label}</option>)}
          </select><p className="accounting-help">Transfers change account balances and stay outside profit and loss.</p></label> : <label>Category
            <select value={draft.category} onChange={e => set('category', e.target.value)}>
              <option value="">Uncategorized — needs review</option>
              {draft.category && !categoryAccount && <option value={draft.category}>{draft.category} (category missing)</option>}
              {[...new Set(availableAccounts.map(a => a.type))].map(type => <optgroup key={type} label={type}>
                {availableAccounts.filter(a => a.type === type).sort((a, b) => a.name.localeCompare(b.name)).map(a => <option value={a.name} key={a.id || a.name}>{a.name}</option>)}
              </optgroup>)}
            </select>
            <span className="accounting-help">{isSales ? 'Enter the full amount received, including service charge. Salary payments already include employees’ service-charge shares; no separate deduction is made from sales.' : isSalary ? 'Enter the actual salary payment, including service charge, once. Payroll calculations do not automatically create accounting payments.' : categoryAccount?.description || 'Choose what the money was for. Leave unclear entries for review.'}</span>
            {categoryAccount?.reportTreatment === 'cash-sales-collection' ? <span className="accounting-help">Included once as sales collected in the cash-basis P&amp;L.</span>
              : categoryAccount?.reportTreatment === 'cash-payroll-payment' ? <span className="accounting-help">Included once as salary payments in the cash-basis P&amp;L.</span>
                : ['Asset', 'Liability', 'Equity'].includes(categoryAccount?.type) && <span className="accounting-help">{categoryAccount.type} entry: changes the account balance and stays outside the P&amp;L.</span>}
          </label>}
          <label>{draft.type === 'income' ? 'Received from' : 'Payee / description'}<input value={draft.payee} onChange={e => set('payee', e.target.value)} placeholder={draft.type === 'income' ? 'Daily sales, customer or other source' : 'Supplier or purpose'} /></label>
          <label>Memo / receipt reference<input value={draft.description} onChange={e => set('description', e.target.value)} placeholder="Details to help you check this entry later" /></label>
          <div className="accounting-field-grid">
            <label>Amount (PHP)<input type="number" min="0.01" step="0.01" required inputMode="decimal" value={draft.amount} onChange={e => set('amount', e.target.value)} /></label>
            <label>Bank / cash status<select value={draft.status} onChange={e => set('status', e.target.value)}>
              <option value="uncleared">Uncleared</option><option value="cleared">Cleared</option>
              {!['cleared', 'uncleared'].includes(draft.status) && <option value={draft.status}>{draft.status}</option>}
            </select></label>
          </div>
          <p className="accounting-help">Money in against an expense category reduces that expense (for example, a supplier refund). Money out against sales reduces sales.</p>
          {entry?.reviewRequired && <div className="accounting-warning"><p>{entry.classificationNote}</p><label className="accounting-check"><input type="checkbox" checked={draft.reviewRequired} onChange={e => set('reviewRequired', e.target.checked)} />Keep marked for review</label></div>}
          {entry?.excluded && <label className="accounting-check"><input type="checkbox" checked={draft.excluded} onChange={e => set('excluded', e.target.checked)} />Excluded from balances and reports</label>}
          {!!affected.length && <div className="accounting-warning" role="note">
            This entry affects an account reconciled through {affected.map(r => `${r.account.toUpperCase()} ${r.asOfDate}`).join(', ')}. Check that reconciliation again after saving.
            <label className="accounting-check"><input type="checkbox" checked={acknowledged === warningKey} onChange={e => setAcknowledged(e.target.checked ? warningKey : '')} />I will recheck the affected reconciliation.</label>
          </div>}
          {entry?.updatedBy && <p className="accounting-help">Last updated by {entry.updatedBy}{entry.updatedAt ? ` · ${entry.updatedAt.slice(0, 10)}` : ''}</p>}
          {entry?.sourceSpreadsheetId && <details className="accounting-help"><summary>Original spreadsheet record</summary>
            <p><a href={`https://docs.google.com/spreadsheets/d/${entry.sourceSpreadsheetId}/edit`} target="_blank" rel="noreferrer">{entry.sourceSheet}, row {entry.sourceRow}</a></p>
            <p>{entry.sourceCategoryPath?.join(' › ')} · {entry.department || 'Department not supplied'}</p>
            <p>{entry.classificationNote}</p>
          </details>}
        </fieldset>
        {error && <p role="alert" className="accounting-error">{error}</p>}
        <div className="accounting-dialog-actions"><button type="button" className="accounting-button" disabled={busy} onClick={closeEditor}>Cancel</button><button className="accounting-button primary" disabled={busy} type="submit">{busy ? 'Saving…' : entry?.id ? 'Save changes' : 'Add transaction'}</button></div>
      </form>
    </dialog>, document.body);
}
