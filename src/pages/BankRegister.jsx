import React, { useState, useMemo, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Plus, Trash2, Pencil, X, ChevronDown, ChevronLeft, Check, ArrowDownLeft, ArrowUpRight, ArrowLeftRight } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { format, parseISO } from 'date-fns';
import DateRangePicker from '../components/DateRangePicker';
import { categoriesForTxType } from '../lib/accounts';
import { computeAccountBalance, latestReconcile, isReconciled } from '../lib/accounting';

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
  const cats = categoriesForTxType(accounts, type);
  return (
    <div style={{ position: 'relative' }}>
      <select value={value || ''} onChange={e => onChange(e.target.value)} style={{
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

// ─── Add / Edit Modal ─────────────────────────────────────────────
function EntryModal({ entry, accountId, onClose, onSave, accounts }) {
  const today = format(new Date(), 'yyyy-MM-dd');
  const isEdit = !!entry?.id;

  const [type,    setType]    = useState(entry?.type        || 'expense');
  const [date,    setDate]    = useState(entry?.date        || today);
  const [payee,   setPayee]   = useState(entry?.payee       || '');
  const [cat,     setCat]     = useState(entry?.category    || '');
  const [desc,    setDesc]    = useState(entry?.description || '');
  const [amount,  setAmount]  = useState(entry?.amount      ? String(entry.amount) : '');
  const [status,  setStatus]  = useState(entry?.status      || 'uncleared');
  const [toAcct,  setToAcct]  = useState(entry?.toAccount   || '');

  const otherAccounts = Object.entries(ACCOUNTS).filter(([k]) => k !== accountId);

  function handleTypeChange(t) { setType(t); setCat(''); }

  function handleSubmit(e) {
    e.preventDefault();
    if (!date || !amount || isNaN(parseFloat(amount))) return;
    onSave({
      ...(entry || {}),
      type,
      account: accountId,
      date,
      payee: payee.trim(),
      category: cat,
      description: desc.trim(),
      amount: parseFloat(amount),
      status,
      ...(type === 'transfer' ? { toAccount: toAcct } : {}),
    });
    onClose();
  }

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 300,
      background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(8px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
    }} onClick={e => e.target === e.currentTarget && onClose()}>
      <div style={{
        background: 'var(--surface)', border: '1px solid var(--border)',
        borderRadius: 20, padding: 28, width: '100%', maxWidth: 460,
        boxShadow: '0 32px 80px rgba(0,0,0,0.8)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 22 }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-1)' }}>{isEdit ? 'Edit Transaction' : 'New Transaction'}</div>
            <div style={{ fontSize: 12, color: ACCOUNTS[accountId]?.color, fontWeight: 600, marginTop: 2 }}>{ACCOUNTS[accountId]?.label}</div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', display: 'flex', padding: 4 }}><X size={18} /></button>
        </div>

        {/* Type tabs */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', background: 'var(--surface-2)', borderRadius: 10, padding: 3, marginBottom: 18, gap: 2 }}>
          {TYPES.map(t => (
            <button key={t.value} onClick={() => handleTypeChange(t.value)} style={{
              padding: '9px 0', borderRadius: 8, border: 'none', cursor: 'pointer',
              fontWeight: 600, fontSize: 12, transition: 'all 0.15s',
              background: type === t.value ? t.bg : 'transparent',
              color: type === t.value ? t.color : 'var(--text-3)',
            }}>{t.label}</button>
          ))}
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: 5 }}>Date</label>
              <input type="date" value={date} onChange={e => setDate(e.target.value)} required style={{
                width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)',
                borderRadius: 10, padding: '10px 12px', color: 'var(--text-1)', fontSize: 13,
                outline: 'none', boxSizing: 'border-box',
              }} />
            </div>
            <div>
              <label style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: 5 }}>Amount (₱)</label>
              <input type="number" value={amount} onChange={e => setAmount(e.target.value)}
                placeholder="0.00" min="0.01" step="0.01" required style={{
                  width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)',
                  borderRadius: 10, padding: '10px 12px', color: 'var(--text-1)', fontSize: 13,
                  outline: 'none', boxSizing: 'border-box',
                }} />
            </div>
          </div>

          <div>
            <label style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: 5 }}>Payee / From</label>
            <input type="text" value={payee} onChange={e => setPayee(e.target.value)}
              placeholder={type === 'income' ? 'e.g. GrabFood, GHL' : type === 'transfer' ? 'e.g. Own transfer' : 'e.g. SM Trece, SnR'}
              style={{ width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px', color: 'var(--text-1)', fontSize: 13, outline: 'none', boxSizing: 'border-box' }} />
          </div>

          <div>
            <label style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: 5 }}>Category</label>
            <div style={{ position: 'relative' }}>
              <select value={cat} onChange={e => setCat(e.target.value)} style={{
                width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)',
                borderRadius: 10, padding: '10px 32px 10px 12px', color: cat ? 'var(--text-1)' : 'var(--text-3)',
                fontSize: 13, outline: 'none', appearance: 'none', cursor: 'pointer', boxSizing: 'border-box',
              }}>
                <option value="">Uncategorized</option>
                {categoriesForTxType(accounts, type).map(c => <option key={c} value={c}>{c}</option>)}
              </select>
              <ChevronDown size={13} style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-3)', pointerEvents: 'none' }} />
            </div>
          </div>

          {type === 'transfer' && (
            <div>
              <label style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: 5 }}>Transfer To</label>
              <div style={{ position: 'relative' }}>
                <select value={toAcct} onChange={e => setToAcct(e.target.value)} style={{
                  width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)',
                  borderRadius: 10, padding: '10px 32px 10px 12px', color: toAcct ? 'var(--text-1)' : 'var(--text-3)',
                  fontSize: 13, outline: 'none', appearance: 'none', cursor: 'pointer', boxSizing: 'border-box',
                }}>
                  <option value="">Select account</option>
                  {otherAccounts.map(([k, a]) => <option key={k} value={k}>{a.label}</option>)}
                </select>
                <ChevronDown size={13} style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-3)', pointerEvents: 'none' }} />
              </div>
            </div>
          )}

          <div>
            <label style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: 5 }}>
              Memo <span style={{ fontWeight: 400, textTransform: 'none' }}>(optional)</span>
            </label>
            <input type="text" value={desc} onChange={e => setDesc(e.target.value)} placeholder="Additional notes"
              style={{ width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px', color: 'var(--text-1)', fontSize: 13, outline: 'none', boxSizing: 'border-box' }} />
          </div>

          {/* Status */}
          <div>
            <label style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: 5 }}>Status</label>
            <div style={{ display: 'flex', gap: 8 }}>
              {['cleared','uncleared'].map(s => (
                <button key={s} type="button" onClick={() => setStatus(s)} style={{
                  flex: 1, padding: '9px 0', borderRadius: 8, border: '1px solid',
                  borderColor: status === s ? 'var(--accent)' : 'var(--border)',
                  background: status === s ? 'rgba(232,124,58,0.12)' : 'transparent',
                  color: status === s ? 'var(--accent)' : 'var(--text-3)',
                  fontSize: 12, fontWeight: 600, cursor: 'pointer', textTransform: 'capitalize',
                }}>{s === 'cleared' ? '✓ Cleared' : 'Uncleared'}</button>
              ))}
            </div>
          </div>

          <button type="submit" style={{
            marginTop: 4, background: 'var(--accent)', color: '#fff', border: 'none',
            borderRadius: 10, padding: '13px 0', fontSize: 14, fontWeight: 700, cursor: 'pointer',
          }}>{isEdit ? 'Save Changes' : 'Add Transaction'}</button>
        </form>
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────
export default function BankRegister() {
  const { accountId } = useParams();
  const navigate = useNavigate();
  const { ledgerEntries, addLedgerEntry, updateLedgerEntry, deleteLedgerEntry, chartOfAccounts, loading, accountSettings, saveAccountSettings, reconciliations, addReconciliation } = useApp();

  const acct = ACCOUNTS[accountId];

  const [modal,    setModal]    = useState(null);
  const [delId,    setDelId]    = useState(null);
  const [dStart,   setDStart]   = useState('');
  const [dEnd,     setDEnd]     = useState('');
  const [fType,    setFType]    = useState('');
  const [fStatus,  setFStatus]  = useState('');

  // ── Reconciliation state ─────────────────────────────────────
  // Default as-of date to the last weekday — GHL settles Mon–Fri, so weekend
  // sales haven't landed in the bank yet and would look like a gap.
  const lastWeekday = (() => {
    const d = new Date();
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
    return format(d, 'yyyy-MM-dd');
  })();
  const [recDate,     setRecDate]     = useState(lastWeekday);
  const [recActual,   setRecActual]   = useState('');
  const [recNote,     setRecNote]     = useState('');
  const [recSaved,    setRecSaved]    = useState(false);
  const [showRecHist, setShowRecHist] = useState(false);
  const [startBal,    setStartBal]    = useState('');
  const [startDate,   setStartDate]   = useState('');
  const [savedBal,    setSavedBal]    = useState(0);

  const acctSettings = (accountSettings || []).find(s => s.account === accountId);
  const startingBalance = acctSettings?.startingBalance ?? 0;
  const recomputedBalance = useMemo(() =>
    computeAccountBalance(ledgerEntries, accountId, recDate, startingBalance),
    [ledgerEntries, accountId, recDate, startingBalance]
  );
  const accountRecs = useMemo(() =>
    (reconciliations || []).filter(r => r.account === accountId).sort((a, b) => (b.asOfDate || '').localeCompare(a.asOfDate || '')),
    [reconciliations, accountId]
  );
  const latest = latestReconcile(reconciliations, accountId);
  const variance = Number(recomputedBalance || 0) - Number(recActual || 0);
  const reconciled = Math.abs(variance) <= 1 && recActual !== '';

  useEffect(() => {
    if (acctSettings && savedBal === 0) {
      setStartBal(String(acctSettings.startingBalance ?? ''));
      setStartDate(acctSettings.startingBalanceDate || '');
      setSavedBal(1);
    }
  }, [acctSettings]);

  if (!acct) {
    navigate('/accounting/transactions');
    return null;
  }

  const allForAccount = useMemo(() =>
    [...(ledgerEntries || [])]
      .filter(e => e.account === accountId)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt?.localeCompare(a.createdAt || '') || 0),
    [ledgerEntries, accountId]
  );

  const filtered = useMemo(() => allForAccount.filter(e => {
    if (fType   && e.type   !== fType)   return false;
    if (fStatus && e.status !== fStatus) return false;
    if (dStart  && e.date < dStart)      return false;
    if (dEnd    && e.date > dEnd)        return false;
    return true;
  }), [allForAccount, fType, fStatus, dStart, dEnd]);

  // Running balance (most recent first → compute from bottom up) — treats
  // transfers as real movement and starts from the account's starting balance.
  const withBalance = useMemo(() => {
    const reversed = [...filtered].reverse();
    let running = startingBalance || 0;
    const result = reversed.map(e => {
      if (e.excluded) return { ...e, runningBalance: running };
      if (e.type === 'income')              running += e.amount;
      else if (e.type === 'expense')        running -= e.amount;
      else if (e.type === 'transfer')       running -= e.amount; // money left
      return { ...e, runningBalance: running };
    });
    return result.reverse();
  }, [filtered, startingBalance]);

  const totalIn  = allForAccount.filter(e => e.type === 'income').reduce((s, e)  => s + e.amount, 0);
  const totalOut = allForAccount.filter(e => e.type === 'expense').reduce((s, e) => s + e.amount, 0);
  const balance  = computeAccountBalance(allForAccount, accountId, '', startingBalance);

  function handleSave(entry) {
    if (entry.id) updateLedgerEntry(entry.id, entry);
    else addLedgerEntry(entry);
  }

  function handleCategorize(id, category) {
    updateLedgerEntry(id, { category });
  }

  function handleDelete(id) {
    deleteLedgerEntry(id);
    setDelId(null);
  }

  if (loading) return (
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
              Verify {acct.label} against the bank statement — mark cleared, spot platform fees, check the variance.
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
          {(fType || fStatus || dStart || dEnd) && (
            <button onClick={() => { setFType(''); setFStatus(''); setDStart(''); setDEnd(''); }} style={{ background: 'none', border: 'none', color: 'var(--text-3)', fontSize: 11, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}>
              <X size={11} /> Clear
            </button>
          )}
        </div>

        {/* Register table */}
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>
          {filtered.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '64px 24px' }}>
              <div style={{ fontSize: 36, marginBottom: 12 }}>🏦</div>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-1)', marginBottom: 6 }}>No transactions yet</div>
              <div style={{ fontSize: 13, color: 'var(--text-3)', marginBottom: 20 }}>Start adding transactions for {acct.label}.</div>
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
              {withBalance.map(entry => (
                <div key={entry.id} className="reg-row" style={{
                  display: 'grid', gridTemplateColumns: '100px 90px 1fr 180px 110px 110px 120px 72px',
                  padding: '11px 16px', borderBottom: '1px solid var(--border)',
                  gap: 8, alignItems: 'center',
                }}>
                  <div style={{ fontSize: 12, color: 'var(--text-2)', fontVariantNumeric: 'tabular-nums' }}>
                    {format(parseISO(entry.date), 'MMM d, yyyy')}
                  </div>
                  <div><TypeBadge type={entry.type} /></div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-1)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {entry.payee || <span style={{ color: 'var(--text-3)', fontStyle: 'italic' }}>No payee</span>}
                    </div>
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
                    {entry.type === 'expense' ? peso(entry.amount) : entry.type === 'transfer' ? <span style={{ color: 'var(--text-3)' }}>{peso(entry.amount)}</span> : ''}
                  </div>
                  {/* Money In */}
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#34d399', fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>
                    {entry.type === 'income' ? peso(entry.amount) : ''}
                  </div>
                  {/* Running balance */}
                  <div style={{ fontSize: 12, fontWeight: 700, color: entry.runningBalance >= 0 ? 'var(--text-2)' : '#f87171', fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>
                    {peso(entry.runningBalance)}
                  </div>
                  {/* Actions */}
                  <div style={{ display: 'flex', gap: 2, justifyContent: 'flex-end', alignItems: 'center' }}>
                    {/* Cleared toggle */}
                    <button onClick={() => updateLedgerEntry(entry.id, { status: entry.status === 'cleared' ? 'uncleared' : 'cleared' })}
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
                        <button onClick={() => setModal(entry)} className="reg-action" style={{ background: 'none', border: 'none', color: 'var(--text-3)', cursor: 'pointer', padding: 4, borderRadius: 6, display: 'flex' }} title="Edit"><Pencil size={12} /></button>
                        <button onClick={() => setDelId(entry.id)} className="reg-action" style={{ background: 'none', border: 'none', color: 'var(--text-3)', cursor: 'pointer', padding: 4, borderRadius: 6, display: 'flex' }} title="Delete"><Trash2 size={12} /></button>
                      </>
                    )}
                  </div>
                </div>
              ))}

              {/* Footer */}
              <div style={{
                display: 'grid', gridTemplateColumns: '100px 90px 1fr 180px 110px 110px 120px 72px',
                padding: '11px 16px', gap: 8, alignItems: 'center',
                background: 'var(--surface-2)', borderTop: '1px solid var(--border)',
              }}>
                <div style={{ gridColumn: '1 / 5', fontSize: 11, color: 'var(--text-3)' }}>{filtered.length} transaction{filtered.length !== 1 ? 's' : ''}</div>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#f87171', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                  {peso(filtered.filter(e=>e.type==='expense').reduce((s,e)=>s+e.amount,0))}
                </div>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#34d399', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                  {peso(filtered.filter(e=>e.type==='income').reduce((s,e)=>s+e.amount,0))}
                </div>
                <div style={{ fontSize: 13, fontWeight: 800, color: balance >= 0 ? acct.color : '#f87171', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                  {peso(balance)}
                </div>
                <div />
              </div>
            </>
          )}
        </div>
      </div>

      <style>{`
        .reg-row:hover { background: var(--surface-2) !important; }
        .reg-action:hover { color: var(--text-1) !important; background: var(--surface-3) !important; }
        @media (max-width: 900px) {
          .reg-header { display: none !important; }
          .reg-row { display: flex !important; flex-direction: column !important; gap: 8px !important; padding: 14px 16px !important; }
        }
      `}</style>

      {modal && (
        <EntryModal
          entry={modal === 'new' ? null : modal}
          accountId={accountId}
          accounts={chartOfAccounts}
          onClose={() => setModal(null)}
          onSave={handleSave}
        />
      )}
    </div>
  );
}
