import { useState, useMemo, useEffect } from 'react';
import { useParams, useNavigate, Navigate } from 'react-router-dom';
import { Plus, Trash2, Pencil, X, ChevronDown, ChevronLeft, Check, ArrowDownLeft, ArrowUpRight, ArrowLeftRight } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { format, parseISO } from 'date-fns';
import DateRangePicker from '../components/DateRangePicker';
import AccountingEntryEditor from '../components/AccountingEntryEditor';
import { categoriesForTxType } from '../lib/accounts';
import { validEntryDate } from '../lib/profitLoss';
import { computeAccountBalance, buildAccountRegister, filterAccountRegister } from '../lib/accounting';

// ─── Constants ────────────────────────────────────────────────────
const ACCOUNTS = {
  rcbc:  { label: 'RCBC',  color: '#60a5fa', sub: 'Main Bank Account' },
  cash:  { label: 'Cash',  color: '#fbbf24', sub: 'Physical Cash Box' },
  gcash: { label: 'GCash', color: '#34d399', sub: 'GCash Wallet' },
};

const TYPES = [
  { value: 'income',   label: 'Money In',  icon: ArrowDownLeft,  color: '#34d399', bg: 'rgba(52,211,153,0.12)' },
  { value: 'expense',  label: 'Money Out', icon: ArrowUpRight,   color: '#f87171', bg: 'rgba(248,113,113,0.12)' },
  { value: 'transfer', label: 'Transfer',  icon: ArrowLeftRight, color: '#a78bfa', bg: 'rgba(167,139,250,0.12)' },
];

function peso(n) {
  return '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function TypeBadge({ type }) {
  const c = TYPES.find(t => t.value === type) || TYPES[1];
  const Icon = c.icon;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: c.bg, color: c.color, padding: '3px 8px', borderRadius: 6, fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap' }}>
      <Icon size={10} /> {c.label}
    </span>
  );
}

// ─── Inline category select ───────────────────────────────────────
function CatSelect({ value, type, onChange, accounts }) {
  const [editing, setEditing] = useState(false);
  const cats = editing ? categoriesForTxType(accounts, type) : [];
  if (!editing) return <button className="btn btn-ghost btn-sm" onClick={() => setEditing(true)} style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 11, fontWeight: 400 }}>{value || 'Uncategorized'}</button>;
  return (
    <div style={{ position: 'relative' }}>
      <select value={value || ''} autoFocus onBlur={() => setEditing(false)} onChange={async e => { await onChange(e.target.value); setEditing(false); }} style={{
        background: value ? 'rgba(255,255,255,0.06)' : 'var(--surface-3)',
        border: '1px solid var(--border)', borderRadius: 7,
        padding: '5px 24px 5px 8px', color: value ? 'var(--text-1)' : 'var(--text-3)',
        fontSize: 11, outline: 'none', appearance: 'none', cursor: 'pointer',
        maxWidth: 180,
      }}>
        <option value="">Uncategorized</option>
        {cats.map(c => <option key={c} value={c}>{c}</option>)}
      </select>
      <ChevronDown size={11} style={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-3)', pointerEvents: 'none' }} />
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────
export default function BankRegister() {
  const { accountId } = useParams();
  const navigate = useNavigate();
  const { ledgerEntries, addLedgerEntry, updateLedgerEntry, deleteLedgerEntry, chartOfAccounts, loading, accountingLoading, accountingError, accountSettings, reconciliations } = useApp();

  const acct = ACCOUNTS[accountId];

  const [modal,    setModal]    = useState(null);
  const [delId,    setDelId]    = useState(null);
  const [dStart,   setDStart]   = useState('');
  const [dEnd,     setDEnd]     = useState('');
  const [fType,    setFType]    = useState('');
  const [fStatus,  setFStatus]  = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  useEffect(() => { setPage(0); }, [accountId, fType, fStatus, dStart, dEnd, search]);

  const acctSettings = (accountSettings || []).find(s => s.account === accountId);
  const startingBalance = acctSettings?.startingBalance ?? 0;

  const allForAccount = useMemo(() =>
    buildAccountRegister(ledgerEntries, accountId, startingBalance),
    [ledgerEntries, accountId, startingBalance]
  );

  const filtered = useMemo(() => filterAccountRegister(allForAccount, {
    type: fType, status: fStatus, start: dStart, end: dEnd, search,
  }), [allForAccount, fType, fStatus, dStart, dEnd, search]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / 50));
  const currentPage = Math.min(page, pageCount - 1);
  const visible = filtered.slice(currentPage * 50, (currentPage + 1) * 50);

  const totalIn = allForAccount.reduce((sum, e) => sum + e.moneyIn, 0);
  const totalOut = allForAccount.reduce((sum, e) => sum + e.moneyOut, 0);
  const balance = computeAccountBalance(ledgerEntries, accountId, '', startingBalance);

  if (!acct) return <Navigate to="/accounting/transactions" replace />;

  async function handleSave(entry) {
    if (entry.id) {
      const current = ledgerEntries.find(e => e.id === entry.id);
      if (!current || current.updatedAt !== modal.updatedAt) throw new Error('This entry changed. Close and reopen it to load the latest version.');
    }
    return entry.id ? updateLedgerEntry(entry.id, entry) : addLedgerEntry(entry);
  }
  async function handleCategorize(id, category) {
    try { if (await updateLedgerEntry(id, { category }) === false) throw new Error('Category was not saved. Please retry.'); }
    catch (error) { alert(error.message); }
  }
  async function handleDelete(id) {
    try { if (await deleteLedgerEntry(id) === false) throw new Error('Transaction was not deleted. Please retry.'); setDelId(null); }
    catch (error) { alert(error.message); }
  }

  if (accountingError) return <div className="page-body" role="alert">{accountingError}</div>;
  if (loading || accountingLoading) return (
    <div>
      <div className="page-header">
        <div>
          <div className="page-title">{acct.label}</div>
          <div className="page-subtitle">Loading…</div>
        </div>
      </div>
      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {[1,2,3].map(i => <div key={i} className="skeleton" style={{ height: 60, borderRadius: 'var(--radius)' }} />)}
      </div>
    </div>
  );

  return (
    <div>
      {/* Header */}
      <div className="page-header" style={{ alignItems: 'flex-start' }}>
        <div>
          <button onClick={() => navigate('/accounting/transactions')} style={{
            display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: 'none',
            color: 'var(--text-3)', fontSize: 12, cursor: 'pointer', padding: '0 0 8px 0', marginLeft: -2,
          }}>
            <ChevronLeft size={14} /> Back to Transactions
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 10, height: 10, borderRadius: '50%', background: acct.color }} />
            <div className="page-title">{acct.label}</div>
          </div>
          <div className="page-subtitle">{acct.sub}</div>
        </div>
        <button onClick={() => setModal('new')} style={{
          display: 'flex', alignItems: 'center', gap: 8,
          background: 'var(--accent)', color: '#fff', border: 'none',
          borderRadius: 10, padding: '10px 18px', fontSize: 13, fontWeight: 700, cursor: 'pointer',
        }}>
          <Plus size={16} /> Add Transaction
        </button>
      </div>

      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

        {/* Balance summary */}
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          {[
            { label: 'Balance', value: balance, color: balance >= 0 ? acct.color : '#f87171', main: true },
            { label: 'Total In',  value: totalIn,  color: '#34d399' },
            { label: 'Total Out', value: totalOut, color: '#f87171' },
          ].map(c => (
            <div key={c.label} style={{
              background: 'var(--surface)', border: `1px solid ${c.main ? acct.color + '40' : 'var(--border)'}`,
              borderRadius: 'var(--radius-lg)', padding: '14px 20px',
              flex: c.main ? 2 : 1, minWidth: 120,
            }}>
              <div style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 }}>{c.label}</div>
              <div style={{ fontSize: c.main ? 24 : 18, fontWeight: 800, color: c.color, letterSpacing: '-0.5px', fontVariantNumeric: 'tabular-nums' }}>{peso(c.value)}</div>
            </div>
          ))}
        </div>

        {/* Reconcile — full page */}
        <div style={{
          background: 'var(--surface)', border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)', padding: '14px 18px',
          display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap',
        }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-1)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Reconcile</div>
            <div style={{ fontSize: 11, color: 'var(--text-3)', lineHeight: 1.5 }}>
              Verify {acct.label} against the bank statement — mark cleared transactions and check the variance.
            </div>
          </div>
          <button onClick={() => navigate('/accounting/reconcile?account=' + accountId)} style={{
            background: 'var(--accent)', color: '#fff', border: 'none',
            borderRadius: 8, padding: '9px 18px', fontSize: 12, fontWeight: 700, cursor: 'pointer',
          }}>Open Reconcile</button>
        </div>

        {/* Filters */}
        <div style={{
          background: 'var(--surface)', border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)', padding: '11px 16px',
          display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center',
        }}>
          <input type="search" aria-label="Search transactions"
            placeholder="Search payee, memo or category" value={search} onChange={e => setSearch(e.target.value)}
            style={{ flex: '1 1 220px', minWidth: 0, padding: '8px 10px', borderRadius: 7,
              background: 'var(--surface-2)', border: '1px solid var(--border)', color: 'var(--text-1)' }} />
          {/* Type */}
          <div style={{ display: 'flex', gap: 5 }}>
            {[{ v: '', l: 'All' }, { v: 'income', l: 'Money In' }, { v: 'expense', l: 'Money Out' }, { v: 'transfer', l: 'Transfer' }].map(t => (
              <button key={t.v} onClick={() => setFType(t.v)} style={{
                padding: '5px 11px', borderRadius: 7, border: '1px solid',
                borderColor: fType === t.v ? 'var(--accent)' : 'var(--border)',
                background: fType === t.v ? 'rgba(232,124,58,0.12)' : 'transparent',
                color: fType === t.v ? 'var(--accent)' : 'var(--text-2)',
                fontSize: 11, fontWeight: 600, cursor: 'pointer',
              }}>{t.l}</button>
            ))}
          </div>
          {/* Status */}
          <div style={{ display: 'flex', gap: 5 }}>
            {[{ v: '', l: 'All Status' }, { v: 'cleared', l: '✓ Cleared' }, { v: 'uncleared', l: 'Uncleared' }].map(s => (
              <button key={s.v} onClick={() => setFStatus(s.v)} style={{
                padding: '5px 11px', borderRadius: 7, border: '1px solid',
                borderColor: fStatus === s.v ? 'var(--accent)' : 'var(--border)',
                background: fStatus === s.v ? 'rgba(232,124,58,0.12)' : 'transparent',
                color: fStatus === s.v ? 'var(--accent)' : 'var(--text-2)',
                fontSize: 11, fontWeight: 600, cursor: 'pointer',
              }}>{s.l}</button>
            ))}
          </div>
          <DateRangePicker start={dStart} end={dEnd} onApply={(s, e) => { setDStart(s); setDEnd(e); }} compact />
          {(fType || fStatus || dStart || dEnd || search) && (
            <button onClick={() => { setFType(''); setFStatus(''); setDStart(''); setDEnd(''); setSearch(''); }} style={{ background: 'none', border: 'none', color: 'var(--text-3)', fontSize: 11, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}>
              <X size={11} /> Clear
            </button>
          )}
        </div>

        {/* Register table */}
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>
          {filtered.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '64px 24px' }}>
              <div style={{ fontSize: 36, marginBottom: 12 }}>🏦</div>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-1)', marginBottom: 6 }}>{allForAccount.length ? 'No matching transactions' : 'No transactions yet'}</div>
              <div style={{ fontSize: 13, color: 'var(--text-3)', marginBottom: 20 }}>{allForAccount.length ? 'Try another search or clear your filters.' : `Start adding transactions for ${acct.label}.`}</div>
              <button onClick={() => setModal('new')} style={{
                background: 'var(--accent)', color: '#fff', border: 'none',
                borderRadius: 10, padding: '10px 20px', fontSize: 13, fontWeight: 700, cursor: 'pointer',
              }}>+ Add Transaction</button>
            </div>
          ) : (
            <>
              {/* Table header */}
              <div className="reg-header" style={{
                display: 'grid', gridTemplateColumns: '100px 90px 1fr 180px 110px 110px 120px 72px',
                padding: '9px 16px', borderBottom: '1px solid var(--border)', gap: 8,
              }}>
                {['Date','Type','Payee / Memo','Category','Money Out','Money In','Balance',''].map(h => (
                  <div key={h} style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{h}</div>
                ))}
              </div>

              {/* Rows */}
              {visible.map(entry => (
                <div key={entry.id} className="reg-row" style={{
                  display: 'grid', gridTemplateColumns: '100px 90px 1fr 180px 110px 110px 120px 72px',
                  padding: '11px 16px', borderBottom: '1px solid var(--border)',
                  gap: 8, alignItems: 'center',
                }}>
                  <div style={{ fontSize: 12, color: 'var(--text-2)', fontVariantNumeric: 'tabular-nums' }}>
                    {validEntryDate(entry.date) ? format(parseISO(entry.date), 'MMM d, yyyy') : 'Invalid date'}
                  </div>
                  <div><TypeBadge type={entry.type} />
                    {entry.excluded && <div style={{ fontSize: 10, color: 'var(--text-3)', marginTop: 4 }}>Excluded</div>}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-1)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {entry.payee || <span style={{ color: 'var(--text-3)', fontStyle: 'italic' }}>No payee</span>}
                    </div>
                    {entry.type === 'transfer' && (
                      <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 3 }}>
                        {ACCOUNTS[entry.account]?.label || entry.account} → {ACCOUNTS[entry.toAccount]?.label || entry.toAccount}
                      </div>
                    )}
                    {entry.description && (
                      <div style={{ fontSize: 11, color: 'var(--text-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 1 }}>{entry.description}</div>
                    )}
                  </div>
                  {/* Inline category select */}
                  <div>
                    <CatSelect
                      value={entry.category}
                      type={entry.type}
                      accounts={chartOfAccounts}
                      onChange={cat => handleCategorize(entry.id, cat)}
                    />
                  </div>
                  {/* Money Out */}
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#f87171', fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>
                    <span className="reg-money-label">Money out</span>{entry.moneyOut ? peso(entry.moneyOut) : '—'}
                  </div>
                  {/* Money In */}
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#34d399', fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>
                    <span className="reg-money-label">Money in</span>{entry.moneyIn ? peso(entry.moneyIn) : '—'}
                  </div>
                  {/* Running balance */}
                  <div style={{ fontSize: 12, fontWeight: 700, color: entry.runningBalance >= 0 ? 'var(--text-2)' : '#f87171', fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>
                    <span className="reg-money-label">Balance</span>{peso(entry.runningBalance)}
                  </div>
                  {/* Actions */}
                  <div style={{ display: 'flex', gap: 2, justifyContent: 'flex-end', alignItems: 'center' }}>
                    {/* Cleared toggle */}
                    <button onClick={async () => { try { if (await updateLedgerEntry(entry.id, { status: entry.status === 'cleared' ? 'uncleared' : 'cleared' }) === false) throw new Error('Cleared status was not saved. Please retry.'); } catch (error) { alert(error.message); } }}
                      title={entry.status === 'cleared' ? 'Mark uncleared' : 'Mark cleared'}
                      style={{
                        width: 26, height: 26, borderRadius: 6, border: '1px solid',
                        borderColor: entry.status === 'cleared' ? '#34d399' : 'var(--border)',
                        background: entry.status === 'cleared' ? 'rgba(52,211,153,0.15)' : 'transparent',
                        color: entry.status === 'cleared' ? '#34d399' : 'var(--text-3)',
                        cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                      }}>
                      <Check size={11} />
                    </button>
                    {delId === entry.id ? (
                      <>
                        <button onClick={() => handleDelete(entry.id)} style={{ background: 'rgba(248,113,113,0.15)', border: '1px solid rgba(248,113,113,0.3)', color: '#f87171', borderRadius: 6, padding: '4px 6px', fontSize: 10, fontWeight: 700, cursor: 'pointer' }}>Del</button>
                        <button onClick={() => setDelId(null)} style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', color: 'var(--text-2)', borderRadius: 6, padding: '4px 6px', fontSize: 10, cursor: 'pointer' }}>No</button>
                      </>
                    ) : (
                      <>
                        <button onClick={() => setModal(ledgerEntries.find(e => e.id === entry.id))} className="reg-action" style={{ background: 'none', border: 'none', color: 'var(--text-3)', cursor: 'pointer', padding: 4, borderRadius: 6, display: 'flex' }} title="Edit"><Pencil size={12} /></button>
                        <button onClick={() => setDelId(entry.id)} className="reg-action" style={{ background: 'none', border: 'none', color: 'var(--text-3)', cursor: 'pointer', padding: 4, borderRadius: 6, display: 'flex' }} title="Delete"><Trash2 size={12} /></button>
                      </>
                    )}
                  </div>
                </div>
              ))}

              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 16px', alignItems: 'center', fontSize: 12 }}>
                <span>{filtered.length ? currentPage * 50 + 1 : 0}–{Math.min((currentPage + 1) * 50, filtered.length)} of {filtered.length} transactions</span>
                <div style={{ display: 'flex', gap: 8 }}><button className="btn btn-ghost btn-sm" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Previous</button><button className="btn btn-ghost btn-sm" disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}>Next</button></div>
              </div>
              {/* Footer */}
              <div className="reg-footer" style={{
                display: 'grid', gridTemplateColumns: '100px 90px 1fr 180px 110px 110px 120px 72px',
                padding: '11px 16px', gap: 8, alignItems: 'center',
                background: 'var(--surface-2)', borderTop: '1px solid var(--border)',
              }}>
                <div className="reg-total-count" style={{ gridColumn: '1 / 5', fontSize: 11, color: 'var(--text-3)' }}>{filtered.length} transaction{filtered.length !== 1 ? 's' : ''}</div>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#f87171', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                  <span className="reg-money-label">Money out</span>{peso(filtered.reduce((s, e) => s + e.moneyOut, 0))}
                </div>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#34d399', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                  <span className="reg-money-label">Money in</span>{peso(filtered.reduce((s, e) => s + e.moneyIn, 0))}
                </div>
                <div style={{ fontSize: 13, fontWeight: 800, color: balance >= 0 ? acct.color : '#f87171', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                  <span className="reg-money-label">Account balance</span>{peso(balance)}
                </div>
                <div />
              </div>
            </>
          )}
        </div>
      </div>

      <style>{`
        .reg-money-label { display: none; }
        .reg-row:hover { background: var(--surface-2) !important; }
        .reg-action:hover { color: var(--text-1) !important; background: var(--surface-3) !important; }
        @media (max-width: 900px) {
          .reg-header { display: none !important; }
          .reg-money-label { display: block; font-size: 10px; font-weight: 500; color: var(--text-3); margin-bottom: 3px; }
          .reg-footer { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; }
          .reg-total-count { grid-column: 1 / -1 !important; }
          .reg-row { display: flex !important; flex-direction: column !important; gap: 8px !important; padding: 14px 16px !important; }
        }
      `}</style>

      {modal && (
        <AccountingEntryEditor
          entry={modal === 'new' ? { account: accountId } : modal}
          reconciliations={reconciliations}
          accounts={chartOfAccounts}
          onClose={() => setModal(null)}
          onSave={handleSave}
        />
      )}
    </div>
  );
}
